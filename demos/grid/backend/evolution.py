"""Dynamic Ontology Online Schema Evolution (v1.0 -> v1.1 V2G DER Onboarding).

Pipeline:
  1. Inject new relational data source (`der.v2g_charging_hubs`) with least-privilege grants.
  2. Discover new table/columns dynamically via `information_schema.tables` & `information_schema.columns`.
  3. Render controlled semantic templates into immutable candidate bundle `demos/grid/semantic/v1.1/`
     and generate unified diffs for human approval.
  4. Gate with Ontop 5.2.1 native `ontop validate` + `pyshacl` positive/negative test graphs.
  5. Delegate Ontop container hot-swap / rollback exclusively to whitelisted host `cli.py`.
"""

from __future__ import annotations

import difflib
import json
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

import psycopg
from loguru import logger

# 进程内可重入并发守卫：严防两次语义切版或复位演练并发交叉重建 Ontop 容器
ONTOLOGY_SWITCH_LOCK = threading.RLock()

from backend.config import (
    ADMIN_DSN,
    ALLOWED_SEMANTIC_VERSIONS,
    APP_RW_DSN,
    DOCKER_NETWORK,
    GRID_ROOT,
    JDBC_DIR,
    PG_JDBC_FILENAME,
    SEMANTIC_ROOT,
    TEMPLATES_DIR,
)
from backend.shacl_guard import build_v2g_discharge_graph, validate_data_graph

REQUIRED_V2G_COLUMNS = {
    "hub_id",
    "name",
    "connected_bus_id",
    "rated_capacity_mwh",
    "max_discharge_mw",
    "current_discharge_mw",
    "soc_percent",
    "charger_count",
    "hub_status",
}


def inject_v2g_data_source(admin_dsn: str = ADMIN_DSN) -> dict[str, Any]:
    """Create `der.v2g_charging_hubs`, grant least-privilege roles, and seed initial V2G hubs."""
    ddl = """
    CREATE SCHEMA IF NOT EXISTS der;

    CREATE TABLE IF NOT EXISTS der.v2g_charging_hubs (
        hub_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        connected_bus_id INTEGER NOT NULL REFERENCES pms.buses(bus_id),
        rated_capacity_mwh DOUBLE PRECISION NOT NULL,
        max_discharge_mw DOUBLE PRECISION NOT NULL,
        current_discharge_mw DOUBLE PRECISION NOT NULL DEFAULT 0.0,
        soc_percent DOUBLE PRECISION NOT NULL,
        charger_count INTEGER NOT NULL,
        hub_status TEXT NOT NULL CHECK (hub_status IN ('ONLINE', 'STANDBY', 'MAINTENANCE')),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        row_version INTEGER NOT NULL DEFAULT 1
    );

    GRANT USAGE ON SCHEMA der TO ontop_ro, app_rw;
    GRANT SELECT ON ALL TABLES IN SCHEMA der TO ontop_ro;
    ALTER DEFAULT PRIVILEGES IN SCHEMA der GRANT SELECT ON TABLES TO ontop_ro;

    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA der TO app_rw;
    ALTER DEFAULT PRIVILEGES IN SCHEMA der GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_rw;
    """

    seed_hubs = [
        ("HUB-HOSP-01", "市第一医院光储充 V2G 站", 8, 2.4, 0.40, 0.0, 78.0, 24, "ONLINE"),
        ("HUB-SOFT-02", "高新软件园超充 V2G 站", 14, 1.8, 0.30, 0.0, 64.0, 18, "ONLINE"),
        ("HUB-SOUTH-03", "南区万象低电量 V2G 站", 30, 1.5, 0.25, 0.0, 14.0, 16, "ONLINE"),
    ]

    with psycopg.connect(admin_dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(ddl)
            for h in seed_hubs:
                cur.execute(
                    """
                    INSERT INTO der.v2g_charging_hubs (
                        hub_id, name, connected_bus_id, rated_capacity_mwh,
                        max_discharge_mw, current_discharge_mw, soc_percent,
                        charger_count, hub_status, row_version
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 1)
                    ON CONFLICT (hub_id) DO UPDATE SET
                        name = EXCLUDED.name,
                        connected_bus_id = EXCLUDED.connected_bus_id,
                        rated_capacity_mwh = EXCLUDED.rated_capacity_mwh,
                        max_discharge_mw = EXCLUDED.max_discharge_mw,
                        current_discharge_mw = EXCLUDED.current_discharge_mw,
                        soc_percent = EXCLUDED.soc_percent,
                        charger_count = EXCLUDED.charger_count,
                        hub_status = EXCLUDED.hub_status,
                        updated_at = NOW(),
                        row_version = der.v2g_charging_hubs.row_version + 1
                    """,
                    h,
                )
        conn.commit()

    logger.info("Injected new relational source der.v2g_charging_hubs with 3 V2G hubs.")
    return {
        "schema": "der",
        "table": "v2g_charging_hubs",
        "rows_seeded": len(seed_hubs),
        "hubs": [
            {
                "hub_id": h[0],
                "name": h[1],
                "connected_bus_id": h[2],
                "max_discharge_mw": h[4],
                "soc_percent": h[6],
                "hub_status": h[8],
            }
            for h in seed_hubs
        ],
    }


def inspect_information_schema_v2g(dsn: str = APP_RW_DSN) -> dict[str, Any]:
    """Query PostgreSQL information_schema.tables and information_schema.columns live."""
    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT table_schema, table_name, table_type
                FROM information_schema.tables
                WHERE table_schema = 'der' AND table_name = 'v2g_charging_hubs'
                """
            )
            tbl = cur.fetchone()
            if not tbl:
                return {"discovered": False, "table": None, "columns": []}

            cur.execute(
                """
                SELECT column_name, data_type, is_nullable, ordinal_position
                FROM information_schema.columns
                WHERE table_schema = 'der' AND table_name = 'v2g_charging_hubs'
                ORDER BY ordinal_position ASC
                """
            )
            cols = [
                {
                    "column_name": r[0],
                    "data_type": r[1],
                    "is_nullable": r[2],
                    "ordinal_position": int(r[3]),
                }
                for r in cur.fetchall()
            ]
    return {
        "discovered": True,
        "table": {
            "table_schema": tbl[0],
            "table_name": tbl[1],
            "table_type": tbl[2],
        },
        "columns": cols,
    }


def _unified_diff(old_text: str, new_text: str, filename: str) -> str:
    diff_lines = difflib.unified_diff(
        old_text.splitlines(keepends=True),
        new_text.splitlines(keepends=True),
        fromfile=f"semantic/v1.0/{filename}",
        tofile=f"semantic/v1.1/{filename}",
        n=3,
    )
    return "".join(diff_lines)


def _compute_bundle_diffs(v10_dir: Path, v11_dir: Path) -> dict[str, str]:
    diffs: dict[str, str] = {}
    for fname in ("ontology.ttl", "mapping.ttl", "shapes.ttl", "ontop.properties"):
        p10 = v10_dir / fname
        p11 = v11_dir / fname
        if p10.exists() and p11.exists():
            diffs[fname] = _unified_diff(p10.read_text("utf-8"), p11.read_text("utf-8"), fname)
    return diffs


def discover_and_generate_v11(dsn: str = APP_RW_DSN) -> dict[str, Any]:
    """Discover `der.v2g_charging_hubs` via information_schema and build immutable candidate `semantic/v1.1/`."""
    discovered = inspect_information_schema_v2g(dsn)
    if not discovered["discovered"]:
        raise ValueError("尚未发现新数据源表 `der.v2g_charging_hubs`，请先执行「接入新数据源」。")

    col_names = {c["column_name"] for c in discovered["columns"]}
    missing = sorted(REQUIRED_V2G_COLUMNS - col_names)
    if missing:
        raise ValueError(f"表 `der.v2g_charging_hubs` 缺少必要字段：{missing}")

    v10_dir = SEMANTIC_ROOT / "v1.0"
    v11_dir = SEMANTIC_ROOT / "v1.1"
    v11_dir.mkdir(parents=True, exist_ok=True)

    tpl_vars = {
        "version_id": "v1.1",
        "table_schema": discovered["table"]["table_schema"],
        "table_name": discovered["table"]["table_name"],
        "col_pk": "hub_id",
        "col_name": "name",
        "col_bus": "connected_bus_id",
        "col_capacity": "rated_capacity_mwh",
        "col_max_discharge": "max_discharge_mw",
        "col_cur_discharge": "current_discharge_mw",
        "col_soc": "soc_percent",
        "col_chargers": "charger_count",
        "col_status": "hub_status",
    }

    # 1. ontology.ttl (bump owl:versionInfo + ontology URI + controlled V2G addon)
    base_ont = (v10_dir / "ontology.ttl").read_text("utf-8")
    v11_ont_base = (
        base_ont.replace("<http://vkg.demo/grid/ontology/v1.0>", "<http://vkg.demo/grid/ontology/v1.1>")
        .replace("(v1.0)", "(v1.1)")
        .replace('owl:versionInfo "v1.0"', 'owl:versionInfo "v1.1"')
    )
    addon_ont = (TEMPLATES_DIR / "v2g_ontology_addon.ttl.tpl").read_text("utf-8").format(**tpl_vars)
    v11_ont = v11_ont_base.rstrip() + "\n" + addon_ont.lstrip() + "\n"

    # 2. mapping.ttl
    base_map = (v10_dir / "mapping.ttl").read_text("utf-8")
    addon_map = (TEMPLATES_DIR / "v2g_mapping_addon.ttl.tpl").read_text("utf-8").format(**tpl_vars)
    v11_map = base_map.rstrip() + "\n" + addon_map.lstrip() + "\n"

    # 3. shapes.ttl
    base_shapes = (v10_dir / "shapes.ttl").read_text("utf-8")
    v11_shapes_base = base_shapes.replace("(v1.0)", "(v1.1)")
    addon_shapes = (TEMPLATES_DIR / "v2g_shapes_addon.ttl.tpl").read_text("utf-8").format(**tpl_vars)
    v11_shapes = v11_shapes_base.rstrip() + "\n" + addon_shapes.lstrip() + "\n"

    # 4. ontop.properties (identical read-only ontop_ro connection)
    base_props = (v10_dir / "ontop.properties").read_text("utf-8")

    (v11_dir / "ontology.ttl").write_text(v11_ont, encoding="utf-8")
    (v11_dir / "mapping.ttl").write_text(v11_map, encoding="utf-8")
    (v11_dir / "shapes.ttl").write_text(v11_shapes, encoding="utf-8")
    (v11_dir / "ontop.properties").write_text(base_props, encoding="utf-8")

    diffs = _compute_bundle_diffs(v10_dir, v11_dir)
    diff_summary = (
        f"Discovered {discovered['table']['table_schema']}.{discovered['table']['table_name']} "
        f"({len(discovered['columns'])} cols) -> +cim:V2GChargingHub, +map:V2GChargingHubMap, "
        f"+grid:V2GDischargeActionShape (SOC >= 20%)"
    )

    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO audit.semantic_version_state
                    (version_id, is_active, status, bundle_path, diff_summary, validation_json, updated_at)
                VALUES ('v1.1', FALSE, 'CANDIDATE', 'semantic/v1.1', %s, NULL, NOW())
                ON CONFLICT (version_id) DO UPDATE SET
                    status = CASE WHEN audit.semantic_version_state.is_active THEN 'ACTIVE' ELSE 'CANDIDATE' END,
                    bundle_path = EXCLUDED.bundle_path,
                    diff_summary = EXCLUDED.diff_summary,
                    updated_at = NOW()
                """,
                (diff_summary,),
            )
        conn.commit()

    logger.info(f"Generated candidate semantic bundle v1.1 at {v11_dir}")
    return {
        "candidate_version": "v1.1",
        "bundle_path": "semantic/v1.1",
        "discovered": discovered,
        "diff_summary": diff_summary,
        "diffs": diffs,
    }


def validate_candidate_bundle(version_id: str = "v1.1", dsn: str = APP_RW_DSN) -> dict[str, Any]:
    """Run native Ontop 5.2.1 `ontop validate` + `pyshacl` sample checks on candidate bundle."""
    if version_id not in ALLOWED_SEMANTIC_VERSIONS:
        raise ValueError(f"Unsupported version: {version_id}")

    bundle_dir = SEMANTIC_ROOT / version_id
    required_files = ("ontology.ttl", "mapping.ttl", "shapes.ttl", "ontop.properties")
    for fname in required_files:
        if not (bundle_dir / fname).exists():
            raise FileNotFoundError(f"Candidate bundle {version_id} missing {fname}; run discover first.")

    jar_path = JDBC_DIR / PG_JDBC_FILENAME
    if not jar_path.exists():
        raise FileNotFoundError(f"JDBC driver missing at {jar_path}; run `cli.py up` first.")

    # 1. Native Ontop 5.2.1 `ontop validate` via Docker (no docker.sock in any container!)
    cmd = [
        "docker",
        "run",
        "--rm",
        "--network",
        DOCKER_NETWORK,
        "-v",
        f"{JDBC_DIR.resolve()}:/opt/ontop/jdbc:ro",
        "-v",
        f"{bundle_dir.resolve()}:/opt/ontop/input:ro",
        "ontop/ontop:5.2.1",
        "ontop",
        "validate",
        "-t",
        "/opt/ontop/input/ontology.ttl",
        "-m",
        "/opt/ontop/input/mapping.ttl",
        "-p",
        "/opt/ontop/input/ontop.properties",
    ]
    logger.info(f"Running native Ontop 5.2.1 validation for {version_id}...")
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    ontop_output = (proc.stdout + "\n" + proc.stderr).strip()
    ontop_ok = proc.returncode == 0 and "Validation completed" in ontop_output

    # 2. pyshacl sample verification (valid SOC=78% MUST conform; low SOC=14% MUST violate!)
    pos_graph = build_v2g_discharge_graph(
        hub_id="HUB-HOSP-01",
        soc_percent=78.0,
        exceeds_max_discharge=False,
        hub_online=True,
        converged=True,
    )
    neg_graph = build_v2g_discharge_graph(
        hub_id="HUB-SOUTH-03",
        soc_percent=14.0,
        exceeds_max_discharge=False,
        hub_online=True,
        converged=True,
    )
    pos_report = validate_data_graph(pos_graph, version_id)
    neg_report = validate_data_graph(neg_graph, version_id)

    if version_id == "v1.1":
        pyshacl_ok = bool(pos_report["conforms"]) and (not bool(neg_report["conforms"]))
    else:
        pyshacl_ok = bool(pos_report["conforms"])

    passed = ontop_ok and pyshacl_ok
    validation_result = {
        "version_id": version_id,
        "passed": passed,
        "ontop_validate": {
            "passed": ontop_ok,
            "exit_code": proc.returncode,
            "output": ontop_output,
        },
        "pyshacl_samples": {
            "passed": pyshacl_ok,
            "valid_sample_conforms": pos_report["conforms"],
            "low_soc_sample_rejected": not neg_report["conforms"],
            "low_soc_violations": neg_report["violations"],
        },
    }

    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE audit.semantic_version_state
                SET status = CASE
                        WHEN is_active THEN 'ACTIVE'
                        WHEN %s THEN 'VALIDATED'
                        ELSE 'CANDIDATE'
                    END,
                    validation_json = %s::jsonb,
                    updated_at = NOW()
                WHERE version_id = %s
                """,
                (passed, json.dumps(validation_result, ensure_ascii=False), version_id),
            )
        conn.commit()

    logger.info(f"Validation gate for {version_id}: passed={passed} (ontop={ontop_ok}, pyshacl={pyshacl_ok})")
    return validation_result


def invoke_cli_evolution(action: str, version_id: str) -> dict[str, Any]:
    """Controlled host-side invocation of whitelisted `cli.py evolve-apply / evolve-rollback`."""
    if action not in ("evolve-apply", "evolve-rollback"):
        raise ValueError(f"Disallowed CLI action: {action}")
    if version_id not in ALLOWED_SEMANTIC_VERSIONS:
        raise ValueError(f"Disallowed semantic version: {version_id}")

    if action == "evolve-apply" and version_id == "v1.1":
        # Enforce validation gate before applying v1.1
        with psycopg.connect(APP_RW_DSN) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT status, validation_json FROM audit.semantic_version_state WHERE version_id = 'v1.1'"
                )
                row = cur.fetchone()
        if not row or not (row[1] and row[1].get("passed") is True):
            raise ValueError("候选版本 v1.1 尚未通过 Ontop validate + pyshacl 门禁校验，禁止热切。")

    with ONTOLOGY_SWITCH_LOCK:
        t0 = time.monotonic()
        cmd = [sys.executable, str(GRID_ROOT / "cli.py"), action, "--version", version_id]
        logger.info(f"Invoking controlled CLI evolution: {' '.join(cmd)}")
        proc = subprocess.run(cmd, cwd=str(GRID_ROOT), capture_output=True, text=True, timeout=120)
        elapsed_ms = round((time.monotonic() - t0) * 1000.0, 2)
        output = (proc.stdout + "\n" + proc.stderr).strip()
        if proc.returncode != 0:
            raise RuntimeError(
                f"CLI {action} --version {version_id} 失败 (code={proc.returncode}): {output[-600:]}"
            )
        return {
            "action": action,
            "version_id": version_id,
            "success": True,
            "duration_ms": elapsed_ms,
            "output": output,
        }


def get_evolution_status(dsn: str = APP_RW_DSN) -> dict[str, Any]:
    """Aggregate complete evolution state for the UI & verification."""
    discovered = inspect_information_schema_v2g(dsn)
    v10_dir = SEMANTIC_ROOT / "v1.0"
    v11_dir = SEMANTIC_ROOT / "v1.1"
    v11_exists = (v11_dir / "ontology.ttl").exists() and (v11_dir / "mapping.ttl").exists()
    diffs = _compute_bundle_diffs(v10_dir, v11_dir) if v11_exists else {}

    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT version_id, is_active, status, bundle_path, diff_summary,
                       validation_json, activated_at, updated_at
                FROM audit.semantic_version_state
                ORDER BY version_id ASC
                """
            )
            versions = [
                {
                    "version_id": r[0],
                    "is_active": bool(r[1]),
                    "status": r[2],
                    "bundle_path": r[3],
                    "diff_summary": r[4],
                    "validation": r[5],
                    "activated_at": r[6].isoformat() if r[6] else None,
                    "updated_at": r[7].isoformat() if r[7] else None,
                }
                for r in cur.fetchall()
            ]

    active_version = next((v["version_id"] for v in versions if v["is_active"]), "v1.0")
    return {
        "active_version": active_version,
        "source_injected": discovered["discovered"],
        "discovered": discovered,
        "candidate_v11_generated": v11_exists,
        "diffs": diffs,
        "versions": versions,
    }
