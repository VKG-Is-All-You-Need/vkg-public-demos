"""Online Schema Evolution Engine:
1. Onboard real PostgreSQL schema/table `ai_fabric.rdma_gpu_slices`
2. Live `information_schema` introspection (tables, columns, PK, FKs)
3. Template-driven immutable candidate package generation (`semantic/v1.1/`) + unified diffs
4. Ontop native `validate` + `pyshacl` sample positive/negative checks
5. Controlled invocation of whitelisted local `cli.py evolve apply/rollback` (zero docker.sock in containers)
"""

from __future__ import annotations

import difflib
import json
import subprocess
import sys
import threading
import uuid
from pathlib import Path
from typing import Any

from loguru import logger
from rdflib import Graph, Literal, Namespace, RDF
from rdflib.namespace import XSD

from backend.actions import evaluate_shacl
from backend.config import (
    ALLOWED_SEMANTIC_VERSIONS,
    BASE_DIR,
    NORIA_NS,
    ONTOLOGY_NS,
    RESOURCE_NS,
    TEMPLATES_DIR,
    get_active_semantic_version,
    semantic_version_dir,
)
from backend.db import append_prov_operation, get_rw_conn, register_semantic_version_record

NETOPS = Namespace(ONTOLOGY_NS)
NORIA = Namespace(NORIA_NS)
RES = Namespace(RESOURCE_NS)

# Process-wide re-entrant lock preventing concurrent Ontop recreation / demo reset races
SEMANTIC_SWITCH_LOCK = threading.RLock()

RDMA_SLICES_SEED: list[tuple[Any, ...]] = [
    (
        "RDMA-GPU-01",
        "智算万卡训练切片 A · H200×256",
        "NVIDIA HGX H200-800G",
        256,
        "LEAF-02",
        "LNK-SP1-LF2",
        "RoCEv2",
        0.010,
        0.002,
        0.35,
        "TRAINING_ACTIVE",
        252.0,
        -48.0,
    ),
    (
        "RDMA-GPU-02",
        "多模态预训练切片 B · H200×128",
        "NVIDIA HGX H200-800G",
        128,
        "LEAF-03",
        "LNK-SP2-LF3",
        "RoCEv2",
        0.010,
        0.003,
        0.48,
        "TRAINING_ACTIVE",
        252.0,
        24.0,
    ),
    (
        "RDMA-GPU-03",
        "在线微调与强化学习切片 C · H200×128",
        "NVIDIA HGX H200-800G",
        128,
        "LEAF-04",
        "LNK-SP2-LF4",
        "RoCEv2",
        0.010,
        0.001,
        0.22,
        "TRAINING_ACTIVE",
        252.0,
        96.0,
    ),
]


def onboard_rdma_datasource(actor: str = "data-architect@netops") -> dict[str, Any]:
    """Create real PostgreSQL schema `ai_fabric` and table `ai_fabric.rdma_gpu_slices`, grant ontop_ro SELECT."""
    sem_ver = get_active_semantic_version()
    with get_rw_conn(autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute("CREATE SCHEMA IF NOT EXISTS ai_fabric")
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS ai_fabric.rdma_gpu_slices (
                    slice_id               TEXT PRIMARY KEY,
                    slice_name             TEXT NOT NULL,
                    gpu_cluster_model      TEXT NOT NULL,
                    gpu_count              INTEGER NOT NULL,
                    leaf_device_id         TEXT NOT NULL REFERENCES cmdb.network_devices(device_id),
                    uplink_link_id         TEXT NOT NULL REFERENCES cmdb.network_links(link_id),
                    roce_version           TEXT NOT NULL DEFAULT 'RoCEv2',
                    ecn_drop_threshold_pct DOUBLE PRECISION NOT NULL DEFAULT 0.010,
                    current_ecn_drop_pct   DOUBLE PRECISION NOT NULL DEFAULT 0.002,
                    pfc_pause_rate         DOUBLE PRECISION NOT NULL DEFAULT 0.40,
                    slice_status           TEXT NOT NULL DEFAULT 'TRAINING_ACTIVE',
                    rack_x                 DOUBLE PRECISION NOT NULL,
                    rack_z                 DOUBLE PRECISION NOT NULL,
                    row_version            INTEGER NOT NULL DEFAULT 1
                )
                """
            )
            cur.execute("GRANT USAGE ON SCHEMA ai_fabric TO ontop_ro")
            cur.execute("GRANT SELECT ON ALL TABLES IN SCHEMA ai_fabric TO ontop_ro")

            for row in RDMA_SLICES_SEED:
                cur.execute(
                    """
                    INSERT INTO ai_fabric.rdma_gpu_slices (
                        slice_id, slice_name, gpu_cluster_model, gpu_count,
                        leaf_device_id, uplink_link_id, roce_version,
                        ecn_drop_threshold_pct, current_ecn_drop_pct, pfc_pause_rate,
                        slice_status, rack_x, rack_z, row_version
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 1)
                    ON CONFLICT (slice_id) DO UPDATE SET
                        slice_name = EXCLUDED.slice_name,
                        gpu_count = EXCLUDED.gpu_count,
                        current_ecn_drop_pct = EXCLUDED.current_ecn_drop_pct,
                        slice_status = EXCLUDED.slice_status
                    """,
                    row,
                )

            cur.execute("SELECT * FROM ai_fabric.rdma_gpu_slices ORDER BY slice_id")
            slices = [dict(r) for r in cur.fetchall()]

            op_id = f"OP-SRC-{uuid.uuid4().hex[:8].upper()}"
            prov = append_prov_operation(
                cur,
                op_id=op_id,
                action_type="onboard_datasource",
                actor=actor,
                semantic_version=sem_ver,
                target_entity="ai_fabric.rdma_gpu_slices",
                request_payload={"schema": "ai_fabric", "table": "rdma_gpu_slices"},
                before_snapshot={},
                after_snapshot={"table": "ai_fabric.rdma_gpu_slices", "row_count": len(slices)},
                entity_versions_after={},
                shacl_conforms=True,
                shacl_report={"note": "New PostgreSQL schema ai_fabric.rdma_gpu_slices onboarded"},
                status="COMMITTED",
            )
        conn.commit()

    logger.info("Onboarded ai_fabric.rdma_gpu_slices ({} GPU slices)", len(slices))
    return {
        "onboarded": True,
        "schema": "ai_fabric",
        "table": "rdma_gpu_slices",
        "slices": slices,
        "audit": prov,
    }


def introspect_information_schema() -> dict[str, Any]:
    """Live query PostgreSQL information_schema to discover unmapped schemas/tables (ai_fabric.rdma_gpu_slices)."""
    with get_rw_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT table_schema, table_name, table_type
                FROM information_schema.tables
                WHERE table_schema NOT IN ('pg_catalog', 'information_schema', 'public')
                ORDER BY table_schema, table_name
                """
            )
            all_tables = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT column_name, data_type, is_nullable, ordinal_position
                FROM information_schema.columns
                WHERE table_schema = 'ai_fabric' AND table_name = 'rdma_gpu_slices'
                ORDER BY ordinal_position
                """
            )
            rdma_columns = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT kcu.column_name
                FROM information_schema.table_constraints tc
                JOIN information_schema.key_column_usage kcu
                  ON tc.constraint_name = kcu.constraint_name
                 AND tc.table_schema = kcu.table_schema
                WHERE tc.table_schema = 'ai_fabric'
                  AND tc.table_name = 'rdma_gpu_slices'
                  AND tc.constraint_type = 'PRIMARY KEY'
                """
            )
            pk_rows = cur.fetchall()
            pk_col = pk_rows[0]["column_name"] if pk_rows else None

            cur.execute(
                """
                SELECT kcu.column_name,
                       ccu.table_schema AS foreign_schema,
                       ccu.table_name   AS foreign_table,
                       ccu.column_name  AS foreign_column
                FROM information_schema.table_constraints tc
                JOIN information_schema.key_column_usage kcu
                  ON tc.constraint_name = kcu.constraint_name
                 AND tc.table_schema = kcu.table_schema
                JOIN information_schema.constraint_column_usage ccu
                  ON ccu.constraint_name = tc.constraint_name
                WHERE tc.table_schema = 'ai_fabric'
                  AND tc.table_name = 'rdma_gpu_slices'
                  AND tc.constraint_type = 'FOREIGN KEY'
                ORDER BY kcu.column_name
                """
            )
            fks = [dict(r) for r in cur.fetchall()]

    return {
        "all_tables": all_tables,
        "rdma_discovered": len(rdma_columns) > 0,
        "target_schema": "ai_fabric",
        "target_table": "rdma_gpu_slices",
        "primary_key": pk_col,
        "columns": rdma_columns,
        "foreign_keys": fks,
    }


def _unified_diff(old_text: str, new_text: str, filename: str) -> str:
    lines = difflib.unified_diff(
        old_text.splitlines(keepends=True),
        new_text.splitlines(keepends=True),
        fromfile=f"semantic/v1.0/{filename}",
        tofile=f"semantic/v1.1/{filename}",
        n=2,
    )
    return "".join(lines)


def _run_v11_shacl_sample_checks() -> dict[str, Any]:
    """Validate v1.1 shapes.ttl using positive (compliant) and negative (violating) RDMA graphs."""
    # Positive sample: ECN drop 0.002% <= 0.010%, 1 healthy uplink
    g_ok = Graph()
    g_ok.bind("noria", NORIA)
    g_ok.bind("netops", NETOPS)
    s_ok = RES["rdma/SAMPLE-OK"]
    g_ok.add((s_ok, RDF.type, NORIA.RdmaGpuSlice))
    g_ok.add((s_ok, NETOPS.projectedEcnDropPct, Literal(0.002, datatype=XSD.double)))
    g_ok.add((s_ok, NETOPS.remainingHealthyActiveUplinks, Literal(1, datatype=XSD.integer)))
    res_ok = evaluate_shacl(g_ok, semantic_version="v1.1")

    # Negative sample: ECN drop 0.045% > 0.010%, 0 healthy uplinks -> MUST fail
    g_bad = Graph()
    g_bad.bind("noria", NORIA)
    g_bad.bind("netops", NETOPS)
    s_bad = RES["rdma/SAMPLE-VIOLATION"]
    g_bad.add((s_bad, RDF.type, NORIA.RdmaGpuSlice))
    g_bad.add((s_bad, NETOPS.projectedEcnDropPct, Literal(0.045, datatype=XSD.double)))
    g_bad.add((s_bad, NETOPS.remainingHealthyActiveUplinks, Literal(0, datatype=XSD.integer)))
    res_bad = evaluate_shacl(g_bad, semantic_version="v1.1")

    passed = bool(res_ok["conforms"]) and (not bool(res_bad["conforms"])) and res_bad["violation_count"] >= 2
    return {
        "passed": passed,
        "positive_sample_conforms": res_ok["conforms"],
        "negative_sample_blocked": not res_bad["conforms"],
        "negative_sample_violations": res_bad["violations"],
    }


def _run_cli_validate(version: str) -> dict[str, Any]:
    cmd = [sys.executable, str(BASE_DIR / "cli.py"), "validate-semantic", "--version", version]
    proc = subprocess.run(cmd, cwd=BASE_DIR, text=True, capture_output=True)
    # Extract JSON block from stdout
    stdout = proc.stdout.strip()
    try:
        parsed = json.loads(stdout)
    except json.JSONDecodeError:
        parsed = {
            "version": version,
            "valid": proc.returncode == 0,
            "returncode": proc.returncode,
            "stdout": stdout,
            "stderr": proc.stderr.strip(),
        }
    return parsed


def discover_and_generate_candidate_v11(actor: str = "ontology-steward@netops") -> dict[str, Any]:
    """
    1) Query PostgreSQL information_schema for `ai_fabric.rdma_gpu_slices`
    2) Render immutable candidate package `semantic/v1.1/` from `v1.0` + `semantic/templates/`
    3) Compute diffs vs `v1.0`
    4) Validate `v1.1` with Ontop native `validate` + `pyshacl` sample checks
    """
    discovery = introspect_information_schema()
    if not discovery["rdma_discovered"]:
        raise ValueError(
            "未在 information_schema 中发现 ai_fabric.rdma_gpu_slices 表，请先执行「接入新数据源」。"
        )

    v10_dir = semantic_version_dir("v1.0")
    v11_dir = semantic_version_dir("v1.1")
    v11_dir.mkdir(parents=True, exist_ok=True)

    col_names = [c["column_name"] for c in discovery["columns"]]
    pk_col = discovery["primary_key"] or "slice_id"
    tpl_ctx = {
        "target_version": "v1.1",
        "schema_name": discovery["target_schema"],
        "table_name": discovery["target_table"],
        "pk_column": pk_col,
        "discovered_columns_csv": ", ".join(col_names),
    }

    base_ont = (v10_dir / "ontology.ttl").read_text(encoding="utf-8")
    base_map = (v10_dir / "mapping.ttl").read_text(encoding="utf-8")
    base_shp = (v10_dir / "shapes.ttl").read_text(encoding="utf-8")
    base_prop = (v10_dir / "ontop.properties").read_text(encoding="utf-8")

    ext_ont = (TEMPLATES_DIR / "rdma_ontology_extension.ttl.tmpl").read_text(encoding="utf-8").format(**tpl_ctx)
    ext_map = (TEMPLATES_DIR / "rdma_mapping_extension.ttl.tmpl").read_text(encoding="utf-8").format(**tpl_ctx)
    ext_shp = (TEMPLATES_DIR / "rdma_shapes_extension.ttl.tmpl").read_text(encoding="utf-8").format(**tpl_ctx)

    new_ont = base_ont.rstrip() + "\n" + ext_ont
    new_map = base_map.rstrip() + "\n" + ext_map
    new_shp = base_shp.rstrip() + "\n" + ext_shp

    # Write candidate files only if not already ACTIVE (immutability protection!)
    active_ver = get_active_semantic_version()
    if active_ver != "v1.1" or not (v11_dir / "ontology.ttl").exists():
        (v11_dir / "ontology.ttl").write_text(new_ont, encoding="utf-8")
        (v11_dir / "mapping.ttl").write_text(new_map, encoding="utf-8")
        (v11_dir / "shapes.ttl").write_text(new_shp, encoding="utf-8")
        (v11_dir / "ontop.properties").write_text(base_prop, encoding="utf-8")
    else:
        new_ont = (v11_dir / "ontology.ttl").read_text(encoding="utf-8")
        new_map = (v11_dir / "mapping.ttl").read_text(encoding="utf-8")
        new_shp = (v11_dir / "shapes.ttl").read_text(encoding="utf-8")

    diffs = {
        "ontology.ttl": _unified_diff(base_ont, new_ont, "ontology.ttl"),
        "mapping.ttl": _unified_diff(base_map, new_map, "mapping.ttl"),
        "shapes.ttl": _unified_diff(base_shp, new_shp, "shapes.ttl"),
    }

    ontop_val = _run_cli_validate("v1.1")
    shacl_val = _run_v11_shacl_sample_checks()

    with get_rw_conn() as conn:
        register_semantic_version_record(
            conn,
            "v1.1",
            status="ACTIVE" if active_ver == "v1.1" else "CANDIDATE",
            approved_by=actor if active_ver == "v1.1" else None,
            notes="Generated via information_schema discovery of ai_fabric.rdma_gpu_slices",
        )

    logger.info(
        "Generated candidate v1.1 (ontop_validate={}, pyshacl_sample={})",
        ontop_val.get("valid"),
        shacl_val.get("passed"),
    )
    return {
        "candidate_version": "v1.1",
        "active_version": active_ver,
        "ready_for_approval": bool(ontop_val.get("valid")) and bool(shacl_val.get("passed")),
        "discovery": discovery,
        "diffs": diffs,
        "ontop_validate": ontop_val,
        "pyshacl_sample_validate": shacl_val,
    }


def invoke_whitelisted_cli_switch(
    version: str,
    *,
    action: str,
    actor: str = "ontology-steward@netops",
) -> dict[str, Any]:
    """
    Host-side FastAPI safely invokes whitelisted `cli.py evolve apply|rollback --version <v>`.
    No container mounts /var/run/docker.sock; strict version & subcommand allowlist enforced.
    """
    if action not in ("apply", "rollback"):
        raise ValueError(f"Unsupported evolution action: {action}")
    if version not in ALLOWED_SEMANTIC_VERSIONS:
        raise ValueError(f"Version '{version}' not in allowed whitelist {ALLOWED_SEMANTIC_VERSIONS}")

    vdir = semantic_version_dir(version)
    if not (vdir / "mapping.ttl").exists():
        raise FileNotFoundError(f"Semantic candidate package '{version}' has not been generated yet.")

    with SEMANTIC_SWITCH_LOCK:
        previous_ver = get_active_semantic_version()
        cmd = [
            sys.executable,
            str(BASE_DIR / "cli.py"),
            "evolve",
            action,
            "--version",
            version,
            "--actor",
            actor,
        ]
        logger.info("Invoking whitelisted local CLI: {}", " ".join(cmd))
        proc = subprocess.run(cmd, cwd=BASE_DIR, text=True, capture_output=True)
        if proc.returncode != 0:
            raise RuntimeError(
                f"cli.py evolve {action} --version {version} failed: {proc.stderr or proc.stdout}"
            )

        cli_result = json.loads(proc.stdout.strip())

        # Append PROV-O governance record for the evolution switch
        with get_rw_conn() as conn:
            with conn.cursor() as cur:
                op_id = f"OP-EVO-{uuid.uuid4().hex[:8].upper()}"
                prov = append_prov_operation(
                    cur,
                    op_id=op_id,
                    action_type=f"evolve_{action}",
                    actor=actor,
                    semantic_version=version,
                    target_entity=f"semantic/{version}",
                    request_payload={"action": action, "from_version": previous_ver, "to_version": version},
                    before_snapshot={"active_semantic_version": previous_ver},
                    after_snapshot={"active_semantic_version": version},
                    entity_versions_after={},
                    shacl_conforms=True,
                    shacl_report={"ontop_validate": cli_result.get("ontop_validate", {})},
                    status="COMMITTED",
                )
            conn.commit()

        return {
            **cli_result,
            "audit": prov,
        }


def get_evolution_status() -> dict[str, Any]:
    """Return full status of online schema evolution (active version, discovered table, v1.1 readiness, diffs)."""
    active_ver = get_active_semantic_version()
    discovery = introspect_information_schema()
    v11_dir = semantic_version_dir("v1.1")
    v11_exists = (v11_dir / "mapping.ttl").is_file()

    diffs: dict[str, str] = {}
    if v11_exists:
        v10_dir = semantic_version_dir("v1.0")
        for fname in ("ontology.ttl", "mapping.ttl", "shapes.ttl"):
            diffs[fname] = _unified_diff(
                (v10_dir / fname).read_text(encoding="utf-8"),
                (v11_dir / fname).read_text(encoding="utf-8"),
                fname,
            )

    with get_rw_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM audit.semantic_versions ORDER BY created_at ASC")
            versions = [dict(r) for r in cur.fetchall()]
            rdma_slices: list[dict[str, Any]] = []
            if discovery["rdma_discovered"]:
                cur.execute("SELECT * FROM ai_fabric.rdma_gpu_slices ORDER BY slice_id")
                rdma_slices = [dict(r) for r in cur.fetchall()]

    return {
        "active_version": active_ver,
        "rdma_table_exists": discovery["rdma_discovered"],
        "v11_candidate_generated": v11_exists,
        "versions": versions,
        "discovery": discovery,
        "rdma_slices": rdma_slices,
        "diffs": diffs,
    }
