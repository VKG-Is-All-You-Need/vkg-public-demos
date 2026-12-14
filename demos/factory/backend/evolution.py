"""Online Schema Evolution Engine (v1.0 -> v1.1 CarbonFootprintSubmodel & Rollback).

Pipeline:
1. Inject new industrial ESG data source table `aas_ext.energy_carbon_meters` into PostgreSQL.
2. Live inspect PostgreSQL `information_schema.columns` for `aas_ext.energy_carbon_meters`.
3. Render controlled templates from `semantic/templates/` into immutable candidate `semantic/v1.1/`
   and generate reviewable unified diffs against `v1.0`.
4. Run TWO real validation gates:
   - Ontop 5.2.1 native `ontop validate` (ephemeral container on `vkg-demo-factory-net`, NO docker.sock inside containers)
   - `pyshacl` validation of compliant & violating ESG carbon footprint RDF samples against `v1.1/shapes.ttl`
5. Controlled host-side call to whitelisted `cli.py evolve-apply --version v1.1` / `evolve-rollback --version v1.0`.
"""

from __future__ import annotations

import difflib
import hashlib
import shutil
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Process-wide lock serializing Ontop semantic switch & demo reset operations
EVOLUTION_LOCK = threading.Lock()

import pyshacl
from loguru import logger
from rdflib import Graph, Literal, Namespace, RDF, URIRef, XSD

from backend.config import (
    ALLOWED_SEMANTIC_VERSIONS,
    DEMO_ROOT,
    JDBC_DIR,
    SEMANTIC_DIR,
    TEMPLATES_DIR,
)
from backend.db import get_rw_conn
from backend.vkg import get_active_semantic_version

AAS = Namespace("https://admin-shell.io/aas/3/0/")
FACT = Namespace("https://vkg-demo.industrial/factory#")
SH = Namespace("http://www.w3.org/ns/shacl#")

ENERGY_CARBON_SEED_ROWS = [
    ("ECM-CNC02", "CNC-02", "L1-POWER-FEED-A", 41.8, 52.4, 0.542, 0.42),
    ("ECM-PRESS01", "PRESS-01", "L1-POWER-FEED-A", 63.5, 81.2, 0.542, 0.58),
    ("ECM-TURB01", "TURB-01", "L1-UTILITY-BUS", 78.4, 96.0, 0.542, 0.64),
    ("ECM-WELD01", "WELD-01", "L2-HYBRID-CELL", 29.6, 38.5, 0.415, 0.31),
    ("ECM-FURN01", "FURN-01", "L2-THERMAL-BUS", 94.2, 114.8, 0.585, 0.78),
    ("ECM-AGV01", "AGV-01", "L2-CHARGE-DOCK", 8.4, 14.2, 0.380, 0.12),
]


def _sha16(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def _table_exists(schema: str, table: str) -> bool:
    with get_rw_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT 1
                FROM information_schema.tables
                WHERE table_schema = %s AND table_name = %s
                """,
                (schema, table),
            )
            return cur.fetchone() is not None


def get_evolution_status() -> dict[str, Any]:
    active_version = get_active_semantic_version()
    source_injected = _table_exists("aas_ext", "energy_carbon_meters")
    v11_dir = SEMANTIC_DIR / "v1.1"
    v11_generated = all(
        (v11_dir / fname).exists()
        for fname in ("ontology.ttl", "mapping.ttl", "shapes.ttl", "ontop.properties")
    )

    versions: list[dict[str, Any]] = []
    with get_rw_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT version_id, status, ontology_hash, mapping_hash, shapes_hash,
                       description, activated_at, created_at
                FROM audit.semantic_versions
                ORDER BY version_id ASC
                """
            )
            for row in cur.fetchall():
                item = dict(row)
                for k in ("activated_at", "created_at"):
                    if isinstance(item[k], datetime):
                        item[k] = item[k].astimezone(timezone.utc).isoformat()
                versions.append(item)

    v11_row = next((v for v in versions if v["version_id"] == "v1.1"), None)
    return {
        "active_version": active_version,
        "source_table": "aas_ext.energy_carbon_meters",
        "source_injected": source_injected,
        "v11_generated": v11_generated,
        "v11_status": v11_row["status"] if v11_row else ("NOT_GENERATED" if not v11_generated else "CANDIDATE"),
        "versions": versions,
    }


def inject_energy_carbon_source() -> dict[str, Any]:
    """Create and populate `aas_ext.energy_carbon_meters` in PostgreSQL and grant SELECT to `ontop_ro`."""
    now = datetime.now(timezone.utc)
    with get_rw_conn(autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS aas_ext.energy_carbon_meters (
                    meter_id                 TEXT PRIMARY KEY,
                    asset_id                 TEXT NOT NULL,
                    meter_zone               TEXT NOT NULL,
                    live_power_kw            DOUBLE PRECISION NOT NULL,
                    shift_peak_power_kw      DOUBLE PRECISION NOT NULL,
                    carbon_factor_kg_per_kwh DOUBLE PRECISION NOT NULL,
                    unit_carbon_kg_co2e      DOUBLE PRECISION NOT NULL,
                    measured_at              TIMESTAMPTZ NOT NULL
                )
                """
            )
            cur.execute("GRANT SELECT ON TABLE aas_ext.energy_carbon_meters TO ontop_ro")

            for meter_id, asset_id, zone, live_kw, peak_kw, factor, unit_co2 in ENERGY_CARBON_SEED_ROWS:
                cur.execute(
                    """
                    INSERT INTO aas_ext.energy_carbon_meters (
                        meter_id, asset_id, meter_zone, live_power_kw,
                        shift_peak_power_kw, carbon_factor_kg_per_kwh,
                        unit_carbon_kg_co2e, measured_at
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (meter_id) DO UPDATE SET
                        live_power_kw = EXCLUDED.live_power_kw,
                        shift_peak_power_kw = EXCLUDED.shift_peak_power_kw,
                        carbon_factor_kg_per_kwh = EXCLUDED.carbon_factor_kg_per_kwh,
                        unit_carbon_kg_co2e = EXCLUDED.unit_carbon_kg_co2e,
                        measured_at = EXCLUDED.measured_at
                    """,
                    (meter_id, asset_id, zone, live_kw, peak_kw, factor, unit_co2, now),
                )
        conn.commit()

    logger.success("Injected new ESG data source table aas_ext.energy_carbon_meters ({} meters)", len(ENERGY_CARBON_SEED_ROWS))
    return {
        "ok": True,
        "schema": "aas_ext",
        "table": "energy_carbon_meters",
        "rows_upserted": len(ENERGY_CARBON_SEED_ROWS),
        "granted_to": "ontop_ro",
    }


def discover_and_generate_v11() -> dict[str, Any]:
    """Query PostgreSQL `information_schema` and materialize immutable candidate `semantic/v1.1/`."""
    with get_rw_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT table_schema, table_name, column_name, data_type, is_nullable, ordinal_position
                FROM information_schema.columns
                WHERE table_schema = 'aas_ext' AND table_name = 'energy_carbon_meters'
                ORDER BY ordinal_position ASC
                """
            )
            columns = [dict(r) for r in cur.fetchall()]

    if not columns:
        raise ValueError("未在 information_schema 中发现新表 aas_ext.energy_carbon_meters，请先执行「接入新数据源」。")

    col_names = [c["column_name"] for c in columns]
    required = {
        "meter_id",
        "asset_id",
        "meter_zone",
        "live_power_kw",
        "shift_peak_power_kw",
        "carbon_factor_kg_per_kwh",
        "unit_carbon_kg_co2e",
        "measured_at",
    }
    missing = sorted(required - set(col_names))
    if missing:
        raise ValueError(f"新表缺少必需字段: {', '.join(missing)}")

    ctx = {
        "schema_name": "aas_ext",
        "table_name": "energy_carbon_meters",
        "columns_summary": ", ".join(f"{c['column_name']}:{c['data_type']}" for c in columns),
        "pk_col": "meter_id",
        "asset_col": "asset_id",
        "zone_col": "meter_zone",
        "live_power_col": "live_power_kw",
        "peak_power_col": "shift_peak_power_kw",
        "carbon_factor_col": "carbon_factor_kg_per_kwh",
        "unit_carbon_col": "unit_carbon_kg_co2e",
        "ts_col": "measured_at",
    }

    v10_dir = SEMANTIC_DIR / "v1.0"
    v11_dir = SEMANTIC_DIR / "v1.1"
    v11_dir.mkdir(parents=True, exist_ok=True)

    ont_v10 = (v10_dir / "ontology.ttl").read_text(encoding="utf-8")
    map_v10 = (v10_dir / "mapping.ttl").read_text(encoding="utf-8")
    shp_v10 = (v10_dir / "shapes.ttl").read_text(encoding="utf-8")

    ont_patch = (TEMPLATES_DIR / "v1.1_ontology_patch.ttl.tmpl").read_text(encoding="utf-8").format(**ctx)
    map_patch = (TEMPLATES_DIR / "v1.1_mapping_patch.ttl.tmpl").read_text(encoding="utf-8").format(**ctx)
    shp_patch = (TEMPLATES_DIR / "v1.1_shapes_patch.ttl.tmpl").read_text(encoding="utf-8").format(**ctx)

    ont_v11 = (
        ont_v10.replace("ontology/v1.0", "ontology/v1.1")
        .replace('owl:versionInfo "v1.0"', 'owl:versionInfo "v1.1"')
        .replace("Subset) v1.0", "Subset + ESG CarbonFootprint) v1.1")
        + "\n\n"
        + ont_patch
    )
    map_v11 = map_v10 + "\n\n" + map_patch
    shp_v11 = (
        "@prefix aas:  <https://admin-shell.io/aas/3/0/> .\n"
        + shp_v10
        + "\n\n"
        + shp_patch
    )

    # Write candidate immutable bundle (if not currently mounted active)
    if get_active_semantic_version() != "v1.1" or not (v11_dir / "ontology.ttl").exists():
        (v11_dir / "ontology.ttl").write_text(ont_v11, encoding="utf-8")
        (v11_dir / "mapping.ttl").write_text(map_v11, encoding="utf-8")
        (v11_dir / "shapes.ttl").write_text(shp_v11, encoding="utf-8")
        shutil.copy2(v10_dir / "ontop.properties", v11_dir / "ontop.properties")

    ont_final = (v11_dir / "ontology.ttl").read_text(encoding="utf-8")
    map_final = (v11_dir / "mapping.ttl").read_text(encoding="utf-8")
    shp_final = (v11_dir / "shapes.ttl").read_text(encoding="utf-8")

    diffs = {
        "ontology.ttl": "".join(
            difflib.unified_diff(
                ont_v10.splitlines(keepends=True),
                ont_final.splitlines(keepends=True),
                fromfile="semantic/v1.0/ontology.ttl",
                tofile="semantic/v1.1/ontology.ttl",
                n=2,
            )
        ),
        "mapping.ttl": "".join(
            difflib.unified_diff(
                map_v10.splitlines(keepends=True),
                map_final.splitlines(keepends=True),
                fromfile="semantic/v1.0/mapping.ttl",
                tofile="semantic/v1.1/mapping.ttl",
                n=2,
            )
        ),
        "shapes.ttl": "".join(
            difflib.unified_diff(
                shp_v10.splitlines(keepends=True),
                shp_final.splitlines(keepends=True),
                fromfile="semantic/v1.0/shapes.ttl",
                tofile="semantic/v1.1/shapes.ttl",
                n=2,
            )
        ),
    }

    with get_rw_conn(autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO audit.semantic_versions (
                    version_id, status, ontology_hash, mapping_hash, shapes_hash, description
                ) VALUES ('v1.1', 'CANDIDATE', %s, %s, %s, %s)
                ON CONFLICT (version_id) DO UPDATE SET
                    status = CASE WHEN audit.semantic_versions.status = 'ACTIVE' THEN 'ACTIVE' ELSE 'CANDIDATE' END,
                    ontology_hash = EXCLUDED.ontology_hash,
                    mapping_hash = EXCLUDED.mapping_hash,
                    shapes_hash = EXCLUDED.shapes_hash,
                    description = EXCLUDED.description
                """,
                (
                    _sha16(v11_dir / "ontology.ttl"),
                    _sha16(v11_dir / "mapping.ttl"),
                    _sha16(v11_dir / "shapes.ttl"),
                    "Discovered aas_ext.energy_carbon_meters -> aas:CarbonFootprintSubmodel + ESG SHACL caps",
                ),
            )
        conn.commit()

    logger.info("Discovered {} columns in aas_ext.energy_carbon_meters and generated candidate semantic/v1.1", len(columns))
    return {
        "ok": True,
        "candidate_version": "v1.1",
        "discovered_table": "aas_ext.energy_carbon_meters",
        "discovered_columns": columns,
        "candidate_dir": str(v11_dir),
        "hashes": {
            "ontology": _sha16(v11_dir / "ontology.ttl"),
            "mapping": _sha16(v11_dir / "mapping.ttl"),
            "shapes": _sha16(v11_dir / "shapes.ttl"),
        },
        "diffs": diffs,
    }


def validate_v11_candidate() -> dict[str, Any]:
    """Run Ontop native `validate` + pySHACL sample verification against `semantic/v1.1/`."""
    v11_dir = SEMANTIC_DIR / "v1.1"
    if not (v11_dir / "mapping.ttl").exists():
        raise ValueError("尚未生成 semantic/v1.1 候选版本包，请先执行信息模式发现。")

    # Gate 1: Real Ontop 5.2.1 native `ontop validate` (no docker.sock inside any container!)
    cmd = [
        "docker",
        "run",
        "--rm",
        "--network",
        "vkg-demo-factory-net",
        "-v",
        f"{JDBC_DIR.resolve()}:/opt/ontop/jdbc:ro",
        "-v",
        f"{v11_dir.resolve()}:/opt/ontop/input:ro",
        "ontop/ontop:5.2.1",
        "ontop",
        "validate",
        "-m",
        "/opt/ontop/input/mapping.ttl",
        "-t",
        "/opt/ontop/input/ontology.ttl",
        "-p",
        "/opt/ontop/input/ontop.properties",
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    ontop_ok = proc.returncode == 0
    ontop_output = (proc.stdout + "\n" + proc.stderr).strip()

    # Gate 2: Real pySHACL validation on compliant & over-cap ESG samples
    shapes_g = Graph()
    shapes_g.parse(str(v11_dir / "shapes.ttl"), format="turtle")

    good_g = Graph()
    n_good = URIRef("https://vkg-demo.industrial/factory/carbon-submodel/SAMPLE-OK")
    good_g.add((n_good, RDF.type, AAS.CarbonFootprintSubmodel))
    good_g.add((n_good, FACT.shiftPeakPowerKw, Literal(96.0, datatype=XSD.double)))
    good_g.add((n_good, FACT.unitCarbonKgCo2e, Literal(0.64, datatype=XSD.double)))
    good_conforms, _, _ = pyshacl.validate(good_g, shacl_graph=shapes_g, inference="none")

    bad_g = Graph()
    n_bad = URIRef("https://vkg-demo.industrial/factory/carbon-submodel/SAMPLE-OVER-CAP")
    bad_g.add((n_bad, RDF.type, AAS.CarbonFootprintSubmodel))
    bad_g.add((n_bad, FACT.shiftPeakPowerKw, Literal(142.5, datatype=XSD.double)))
    bad_g.add((n_bad, FACT.unitCarbonKgCo2e, Literal(1.12, datatype=XSD.double)))
    bad_conforms, bad_res_g, _ = pyshacl.validate(bad_g, shacl_graph=shapes_g, inference="none")
    bad_violations = [
        str(bad_res_g.value(r, SH.resultMessage))
        for r in bad_res_g.subjects(RDF.type, SH.ValidationResult)
    ]

    pyshacl_ok = bool(good_conforms) and (not bool(bad_conforms)) and len(bad_violations) >= 2
    all_passed = ontop_ok and pyshacl_ok

    if all_passed:
        with get_rw_conn(autocommit=False) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE audit.semantic_versions
                    SET status = CASE WHEN status = 'ACTIVE' THEN 'ACTIVE' ELSE 'VALIDATED' END
                    WHERE version_id = 'v1.1'
                    """
                )
            conn.commit()

    logger.info(
        "Validated semantic/v1.1 candidate: ontop_validate={}, pyshacl_sample={}",
        ontop_ok,
        pyshacl_ok,
    )
    return {
        "ok": all_passed,
        "candidate_version": "v1.1",
        "ontop_validate": {
            "passed": ontop_ok,
            "returncode": proc.returncode,
            "output": ontop_output[-1500:],
        },
        "pyshacl_validate": {
            "passed": pyshacl_ok,
            "compliant_sample_conforms": bool(good_conforms),
            "overcap_sample_blocked": not bool(bad_conforms),
            "overcap_violations": bad_violations,
        },
    }


def _run_cli_evolution_unlocked(action: str, version: str) -> dict[str, Any]:
    if version not in ALLOWED_SEMANTIC_VERSIONS:
        raise ValueError(f"非法语义版本 {version}，仅允许白名单版本 {ALLOWED_SEMANTIC_VERSIONS}")
    if action not in ("evolve-apply", "evolve-rollback"):
        raise ValueError(f"不支持的演化命令: {action}")

    cli_path = DEMO_ROOT / "cli.py"
    cmd = [sys.executable, str(cli_path), action, "--version", version]
    logger.info("Executing host-side semantic switch via CLI: {}", " ".join(cmd))
    t0 = time.perf_counter()
    proc = subprocess.run(cmd, cwd=str(DEMO_ROOT), capture_output=True, text=True, timeout=120)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout).strip()[-1000:]
        raise RuntimeError(f"CLI {action} --version {version} 失败: {err}")

    return {
        "ok": True,
        "action": action,
        "active_version": get_active_semantic_version(),
        "elapsed_ms": elapsed_ms,
        "elapsed_s": round(elapsed_ms / 1000.0, 2),
        "cli_output": proc.stdout.strip()[-1200:],
    }


def trigger_cli_evolution(action: str, version: str, *, _already_locked: bool = False) -> dict[str, Any]:
    """Host-side controlled invocation of whitelisted `cli.py evolve-apply / evolve-rollback`."""
    if _already_locked:
        return _run_cli_evolution_unlocked(action, version)
    with EVOLUTION_LOCK:
        return _run_cli_evolution_unlocked(action, version)
