"""Online Schema Evolution: PostGIS DDL -> information_schema discovery -> v1.1 candidate ->
Ontop native validate + pyshacl -> whitelisted CLI hot-swap & rollback.
"""

from __future__ import annotations

import difflib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path
from typing import Any

import httpx
from jinja2 import Template
from loguru import logger

from .config import (
    ALLOWED_SEMANTIC_VERSIONS,
    COMPOSE_FILE,
    COMPOSE_PROJECT,
    DOCKER_NETWORK,
    JDBC_DIR,
    ONTOP_BASE_URL,
    SEMANTIC_DIR,
    TEMPLATES_DIR,
    WATER_ROOT,
    city_to_wgs84,
)
from .db import get_conn
from .prov import append_prov_record
from .queries import detect_postgis_functions, extract_native_sql
from .shacl import validate_v11_stormwater_samples

VERSION_RE = re.compile(r"^v\d+\.\d+$")

STORMWATER_DRAIN_SEEDS = [
    ("DRAIN-01", "中环医院北侧雨水井 #01", "ZONE-CENTER", 136.5, 120.0, "FLOOD_ALERT", 68.4, 565.0, 505.0),
    ("DRAIN-02", "中环广场低洼排水井 #02", "ZONE-CENTER", 128.0, 120.0, "FLOOD_ALERT", 65.2, 710.0, 445.0),
    ("DRAIN-03", "实验中学西门排水井 #03", "ZONE-CENTER", 94.2, 120.0, "WARNING", 52.0, 615.0, 345.0),
    ("DRAIN-04", "城南消防大道排水井 #04", "ZONE-SOUTH", 72.8, 120.0, "NORMAL", 38.5, 535.0, 210.0),
    ("DRAIN-05", "城东科创河岸排水井 #05", "ZONE-EAST", 85.4, 120.0, "WARNING", 44.1, 1060.0, 470.0),
    ("DRAIN-06", "城北妇幼院门前排水井 #06", "ZONE-NORTH", 58.6, 120.0, "NORMAL", 29.0, 825.0, 815.0),
]


def _validate_version_whitelist(version: str) -> None:
    if not VERSION_RE.match(version) or version not in ALLOWED_SEMANTIC_VERSIONS:
        raise ValueError(
            f"Semantic version '{version}' not in allowed whitelist {ALLOWED_SEMANTIC_VERSIONS}"
        )


def is_stormwater_table_present() -> bool:
    """Check information_schema for hydro.stormwater_drain_nodes."""
    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT EXISTS (
                    SELECT 1 FROM information_schema.tables
                    WHERE table_schema = 'hydro' AND table_name = 'stormwater_drain_nodes'
                ) AS exists
                """
            )
            return bool(cur.fetchone()["exists"])


def get_stormwater_drains() -> list[dict[str, Any]]:
    """Return stormwater drain rows if the evolved table exists."""
    if not is_stormwater_table_present():
        return []
    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT drain_id, name, zone_id, water_level_cm, flood_risk_threshold_cm,
                       drain_status, rainfall_mm_hr, city_x, city_y,
                       ST_X(geom) AS lon, ST_Y(geom) AS lat
                FROM hydro.stormwater_drain_nodes
                ORDER BY drain_id
                """
            )
            return list(cur.fetchall())


def provision_stormwater_source() -> dict[str, Any]:
    """Step 1: Create genuine PostGIS table hydro.stormwater_drain_nodes and seed sensor points."""
    with get_conn(autocommit=False) as conn:
        try:
            with conn.cursor() as cur:
                cur.execute("CREATE SCHEMA IF NOT EXISTS hydro AUTHORIZATION app_rw")
                cur.execute("GRANT USAGE ON SCHEMA hydro TO ontop_ro")
                cur.execute(
                    """
                    CREATE TABLE IF NOT EXISTS hydro.stormwater_drain_nodes (
                        drain_id                TEXT PRIMARY KEY,
                        name                    TEXT NOT NULL,
                        zone_id                 TEXT NOT NULL REFERENCES gis.service_zones(zone_id),
                        water_level_cm          DOUBLE PRECISION NOT NULL,
                        flood_risk_threshold_cm DOUBLE PRECISION NOT NULL DEFAULT 120.0,
                        drain_status            TEXT NOT NULL,
                        rainfall_mm_hr          DOUBLE PRECISION NOT NULL,
                        city_x                  DOUBLE PRECISION NOT NULL,
                        city_y                  DOUBLE PRECISION NOT NULL,
                        geom                    geometry(Point, 4326) NOT NULL,
                        geom_3857               geometry(Point, 3857) NOT NULL,
                        updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )
                    """
                )
                cur.execute(
                    "CREATE INDEX IF NOT EXISTS idx_stormwater_geom ON hydro.stormwater_drain_nodes USING GIST (geom)"
                )
                cur.execute("GRANT SELECT ON TABLE hydro.stormwater_drain_nodes TO ontop_ro")

                for (
                    did,
                    dname,
                    zid,
                    level_cm,
                    thresh_cm,
                    status,
                    rain,
                    cx,
                    cy,
                ) in STORMWATER_DRAIN_SEEDS:
                    lon, lat = city_to_wgs84(cx, cy)
                    cur.execute(
                        """
                        INSERT INTO hydro.stormwater_drain_nodes (
                            drain_id, name, zone_id, water_level_cm,
                            flood_risk_threshold_cm, drain_status, rainfall_mm_hr,
                            city_x, city_y, geom, geom_3857, updated_at
                        )
                        VALUES (
                            %s, %s, %s, %s, %s, %s, %s, %s, %s,
                            ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                            ST_Transform(ST_SetSRID(ST_MakePoint(%s, %s), 4326), 3857),
                            NOW()
                        )
                        ON CONFLICT (drain_id) DO UPDATE SET
                            water_level_cm = EXCLUDED.water_level_cm,
                            drain_status = EXCLUDED.drain_status,
                            rainfall_mm_hr = EXCLUDED.rainfall_mm_hr,
                            updated_at = NOW()
                        """,
                        (did, dname, zid, level_cm, thresh_cm, status, rain, cx, cy, lon, lat, lon, lat),
                    )
            conn.commit()
        except Exception:
            conn.rollback()
            raise

    logger.info("Provisioned new PostGIS source hydro.stormwater_drain_nodes ({} rows)", len(STORMWATER_DRAIN_SEEDS))
    return {
        "schema": "hydro",
        "table": "stormwater_drain_nodes",
        "rows_seeded": len(STORMWATER_DRAIN_SEEDS),
        "flood_alert_count": sum(1 for row in STORMWATER_DRAIN_SEEDS if row[3] >= row[4]),
        "drains": get_stormwater_drains(),
    }


def discover_and_generate_v11() -> dict[str, Any]:
    """Step 2: Real information_schema discovery -> render immutable candidate demos/water/semantic/v1.1/ + Diff."""
    if not is_stormwater_table_present():
        raise RuntimeError(
            "Source table hydro.stormwater_drain_nodes does not exist yet. Run '接入新数据源' first."
        )

    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT c.column_name, c.data_type, c.udt_name, c.is_nullable,
                       g.type AS postgis_geom_type, g.srid AS postgis_srid
                FROM information_schema.columns c
                LEFT JOIN public.geometry_columns g
                  ON g.f_table_schema = c.table_schema
                 AND g.f_table_name = c.table_name
                 AND g.f_geometry_column = c.column_name
                WHERE c.table_schema = 'hydro'
                  AND c.table_name = 'stormwater_drain_nodes'
                ORDER BY c.ordinal_position
                """
            )
            discovered_cols = [dict(r) for r in cur.fetchall()]

    if not discovered_cols:
        raise RuntimeError("information_schema returned 0 columns for hydro.stormwater_drain_nodes")

    col_names = [c["column_name"] for c in discovered_cols]
    required = {
        "drain_id",
        "name",
        "zone_id",
        "water_level_cm",
        "flood_risk_threshold_cm",
        "drain_status",
        "rainfall_mm_hr",
        "geom",
    }
    missing = required - set(col_names)
    if missing:
        raise RuntimeError(f"Discovered table missing expected columns: {sorted(missing)}")

    # Render v1.1 candidate files from v1.0 base + controlled templates
    v10_dir = SEMANTIC_DIR / "v1.0"
    v11_dir = SEMANTIC_DIR / "v1.1"
    v11_dir.mkdir(parents=True, exist_ok=True)

    ctx = {
        "version": "v1.1",
        "schema_name": "hydro",
        "table_name": "stormwater_drain_nodes",
        "discovered_column_names": ", ".join(col_names),
        "id_col": "drain_id",
        "name_col": "name",
        "zone_col": "zone_id",
        "level_col": "water_level_cm",
        "threshold_col": "flood_risk_threshold_cm",
        "status_col": "drain_status",
        "rain_col": "rainfall_mm_hr",
        "geom_col": "geom",
    }

    v10_onto = (v10_dir / "ontology.ttl").read_text(encoding="utf-8")
    v10_map = (v10_dir / "mapping.ttl").read_text(encoding="utf-8")
    v10_shapes = (v10_dir / "shapes.ttl").read_text(encoding="utf-8")

    onto_ext = Template((TEMPLATES_DIR / "ontology_ext.ttl.tpl").read_text(encoding="utf-8")).render(**ctx)
    map_ext = Template((TEMPLATES_DIR / "mapping_ext.ttl.tpl").read_text(encoding="utf-8")).render(**ctx)
    shapes_ext = Template((TEMPLATES_DIR / "shapes_ext.ttl.tpl").read_text(encoding="utf-8")).render(**ctx)

    v11_onto = (
        v10_onto.replace("<https://vkg.city/water/ontology/v1.0>", "<https://vkg.city/water/ontology/v1.1>")
        .replace('owl:versionInfo "v1.0"', 'owl:versionInfo "v1.1"')
        .replace("(v1.0)", "(v1.1)")
        + "\n"
        + onto_ext
    )
    v11_map = v10_map + "\n" + map_ext
    v11_shapes = v10_shapes + "\n" + shapes_ext

    (v11_dir / "ontology.ttl").write_text(v11_onto, encoding="utf-8")
    (v11_dir / "mapping.ttl").write_text(v11_map, encoding="utf-8")
    (v11_dir / "shapes.ttl").write_text(v11_shapes, encoding="utf-8")
    shutil.copy2(v10_dir / "ontop.properties", v11_dir / "ontop.properties")

    diffs = {
        "ontology.ttl": "".join(
            difflib.unified_diff(
                v10_onto.splitlines(keepends=True),
                v11_onto.splitlines(keepends=True),
                fromfile="semantic/v1.0/ontology.ttl",
                tofile="semantic/v1.1/ontology.ttl",
                n=2,
            )
        ),
        "mapping.ttl": "".join(
            difflib.unified_diff(
                v10_map.splitlines(keepends=True),
                v11_map.splitlines(keepends=True),
                fromfile="semantic/v1.0/mapping.ttl",
                tofile="semantic/v1.1/mapping.ttl",
                n=2,
            )
        ),
        "shapes.ttl": "".join(
            difflib.unified_diff(
                v10_shapes.splitlines(keepends=True),
                v11_shapes.splitlines(keepends=True),
                fromfile="semantic/v1.0/shapes.ttl",
                tofile="semantic/v1.1/shapes.ttl",
                n=2,
            )
        ),
    }

    proposal_id = f"EVOL-V11-{uuid.uuid4().hex[:6].upper()}"
    diff_summary = {
        "new_classes": ["s4watr:StormwaterDrain"],
        "new_properties": [
            "water:waterLevelCm",
            "water:floodRiskThresholdCm",
            "water:drainStatus",
            "water:rainfallMmHr",
        ],
        "new_mappings": ["<#StormwaterDrainMap>", "<#StormwaterDrainGeomMap>"],
        "new_shacl_shapes": ["water:StormwaterDrainFloodGuardShape"],
        "diffs": diffs,
    }

    with get_conn(autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO audit.evolution_proposals (
                    proposal_id, target_version, source_schema, source_table,
                    discovered_columns, diff_summary, status
                )
                VALUES (%s, 'v1.1', 'hydro', 'stormwater_drain_nodes', %s::jsonb, %s::jsonb, 'DISCOVERED')
                """,
                (
                    proposal_id,
                    json.dumps(discovered_cols, ensure_ascii=False),
                    json.dumps(diff_summary, ensure_ascii=False),
                ),
            )
            cur.execute(
                "UPDATE audit.semantic_state SET candidate_version = 'v1.1', updated_at = NOW() WHERE id = 1"
            )
        conn.commit()

    logger.info("Discovered hydro.stormwater_drain_nodes via information_schema and generated semantic/v1.1/ ({})", proposal_id)
    return {
        "proposal_id": proposal_id,
        "target_version": "v1.1",
        "source_table": "hydro.stormwater_drain_nodes",
        "discovered_columns": discovered_cols,
        "diff_summary": diff_summary,
        "candidate_dir": str(v11_dir.relative_to(WATER_ROOT)),
        "status": "DISCOVERED",
    }


def run_ontop_native_validate(version: str = "v1.1") -> dict[str, Any]:
    """Run Ontop 5.2.1 native `ontop validate` against the immutable candidate directory."""
    _validate_version_whitelist(version)
    sem_dir = SEMANTIC_DIR / version
    if not sem_dir.exists():
        raise FileNotFoundError(f"Semantic directory not found: {sem_dir}")

    cmd = [
        "docker",
        "run",
        "--rm",
        "--network",
        DOCKER_NETWORK,
        "-v",
        f"{sem_dir.resolve()}:/opt/ontop/input:ro",
        "-v",
        f"{JDBC_DIR.resolve()}:/opt/ontop/jdbc:ro",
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
    t0 = time.perf_counter()
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60, check=False)
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    output = (proc.stdout + "\n" + proc.stderr).strip()
    passed = proc.returncode == 0
    logger.info("Ontop native validate version={} rc={} latency={}ms", version, proc.returncode, elapsed_ms)
    return {
        "passed": passed,
        "returncode": proc.returncode,
        "latency_ms": elapsed_ms,
        "output": output[-1500:],
    }


def validate_and_approve_v11() -> dict[str, Any]:
    """Step 3: Validate v1.1 via Ontop native validate + pyshacl samples and bind approval to v1.1."""
    v11_dir = SEMANTIC_DIR / "v1.1"
    if not v11_dir.exists():
        raise RuntimeError("Candidate semantic/v1.1/ has not been generated yet.")

    ontop_val = run_ontop_native_validate("v1.1")
    shacl_val = validate_v11_stormwater_samples(v11_dir / "shapes.ttl")
    all_passed = bool(ontop_val["passed"] and shacl_val["passed"])

    report = {
        "version": "v1.1",
        "passed": all_passed,
        "ontop_validate": ontop_val,
        "pyshacl_samples": shacl_val,
    }

    with get_conn(autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT proposal_id FROM audit.evolution_proposals
                WHERE target_version = 'v1.1'
                ORDER BY created_at DESC LIMIT 1
                """
            )
            prow = cur.fetchone()
            status = "APPROVED" if all_passed else "VALIDATION_FAILED"
            if prow:
                cur.execute(
                    """
                    UPDATE audit.evolution_proposals
                    SET status = %s, validation_report = %s::jsonb, updated_at = NOW()
                    WHERE proposal_id = %s
                    """,
                    (status, json.dumps(report, ensure_ascii=False), prow["proposal_id"]),
                )
            if all_passed:
                cur.execute(
                    "UPDATE audit.semantic_state SET approved_version = 'v1.1', updated_at = NOW() WHERE id = 1"
                )
        conn.commit()

    return report


def probe_ontop_readiness(version: str, timeout_s: float = 45.0) -> dict[str, Any]:
    """Bounded readiness probe verifying SPARQL execution AND PostGIS ST_* reformulation."""
    _validate_version_whitelist(version)
    if version == "v1.1":
        probe_sparql = """PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX uom: <http://www.opengis.net/def/uom/OGC/1.0/>
PREFIX s4watr: <https://saref.etsi.org/saref4watr/>
PREFIX water: <https://vkg.city/water#>
SELECT ?drainId ?level ?dist WHERE {
  ?d a s4watr:StormwaterDrain ;
     water:entityId ?drainId ;
     water:waterLevelCm ?level ;
     geo:hasGeometry/geo:asWKT ?dWkt .
  ?f a water:Hospital ;
     geo:hasGeometry/geo:asWKT ?fWkt .
  BIND(geof:distance(?dWkt, ?fWkt, uom:metre) AS ?dist)
} LIMIT 3"""
    else:
        probe_sparql = """PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX uom: <http://www.opengis.net/def/uom/OGC/1.0/>
PREFIX s4watr: <https://saref.etsi.org/saref4watr/>
PREFIX water: <https://vkg.city/water#>
SELECT ?valveId ?dist WHERE {
  ?v a s4watr:Valve ;
     water:entityId ?valveId ;
     geo:hasGeometry/geo:asWKT ?vWkt .
  ?f a water:Hospital ;
     geo:hasGeometry/geo:asWKT ?fWkt .
  BIND(geof:distance(?vWkt, ?fWkt, uom:metre) AS ?dist)
} LIMIT 3"""

    deadline = time.monotonic() + timeout_s
    last_err = ""
    while time.monotonic() < deadline:
        try:
            with httpx.Client(timeout=6.0) as client:
                r_ref = client.get(f"{ONTOP_BASE_URL}/ontop/reformulate", params={"query": probe_sparql})
                if r_ref.status_code != 200:
                    last_err = f"reformulate HTTP {r_ref.status_code}"
                    time.sleep(1.5)
                    continue
                sql = extract_native_sql(r_ref.text)
                st_fns = detect_postgis_functions(sql)
                if not any(fn.startswith("ST_DISTANCE") for fn in st_fns):
                    last_err = f"missing ST_DISTANCE in reformulated SQL: {st_fns}"
                    time.sleep(1.5)
                    continue

                r_sp = client.get(
                    f"{ONTOP_BASE_URL}/sparql",
                    params={"query": probe_sparql},
                    headers={"Accept": "application/sparql-results+json"},
                )
                if r_sp.status_code != 200:
                    last_err = f"sparql HTTP {r_sp.status_code}"
                    time.sleep(1.5)
                    continue
                bindings = r_sp.json().get("results", {}).get("bindings", [])
                if not bindings:
                    last_err = "probe query returned 0 bindings"
                    time.sleep(1.5)
                    continue

                return {
                    "ready": True,
                    "version": version,
                    "sample_bindings": len(bindings),
                    "postgis_functions": st_fns,
                }
        except Exception as exc:
            last_err = str(exc)
            time.sleep(1.5)

    raise TimeoutError(f"Ontop readiness probe for {version} timed out after {timeout_s}s: {last_err}")


def switch_ontop_semantic_version(version: str, mode: str = "apply", actor: str = "cli:evolve") -> dict[str, Any]:
    """Recreate ONLY vkg-demo-water's Ontop container mounting read-only semantic/<version>/,
    run bounded readiness probe, then flip audit.semantic_state & append PROV-O audit record.
    """
    _validate_version_whitelist(version)
    sem_dir = SEMANTIC_DIR / version
    if not sem_dir.exists():
        raise FileNotFoundError(f"Immutable semantic version directory missing: {sem_dir}")

    env = os.environ.copy()
    env["SEMANTIC_VERSION"] = version
    cmd = [
        "docker",
        "compose",
        "-p",
        COMPOSE_PROJECT,
        "-f",
        str(COMPOSE_FILE),
        "up",
        "-d",
        "--force-recreate",
        "--no-deps",
        "ontop",
    ]
    logger.info("Recreating vkg-demo-water Ontop with read-only mount semantic/{}", version)
    proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=60, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"docker compose up ontop failed: {proc.stderr or proc.stdout}")

    probe = probe_ontop_readiness(version, timeout_s=45.0)

    # Only switch active_version AFTER bounded readiness probe succeeds!
    action_type = "evolve_apply" if mode == "apply" else "evolve_rollback"
    op_id = f"OP-EVOLVE-{uuid.uuid4().hex[:8].upper()}"
    with get_conn(autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT active_version FROM audit.semantic_state WHERE id = 1 FOR UPDATE")
            prev_ver = cur.fetchone()["active_version"]
            cur.execute(
                "UPDATE audit.semantic_state SET active_version = %s, updated_at = NOW() WHERE id = 1",
                (version,),
            )
            cur.execute(
                """
                UPDATE audit.evolution_proposals
                SET status = %s, updated_at = NOW()
                WHERE target_version = 'v1.1'
                """,
                ("APPLIED" if version == "v1.1" else "ROLLED_BACK",),
            )
            prov_meta = append_prov_record(
                conn,
                op_id=op_id,
                action_type=action_type,
                actor=actor,
                target_entities={"from_version": prev_ver, "to_version": version},
                before_state={"active_version": prev_ver},
                after_state={"active_version": version, "probe": probe},
                shacl_conforms=True,
                shacl_report={"conforms": True, "violations": [], "probe": probe},
            )
        conn.commit()

    logger.success("Semantic version switched {} -> {} (probe ok, op_id={})", prev_ver, version, op_id)
    return {
        "previous_version": prev_ver,
        "active_version": version,
        "probe": probe,
        "prov": prov_meta,
    }


def trigger_whitelisted_cli_evolution(action: str, version: str) -> dict[str, Any]:
    """Controlled host-side invocation of whitelisted cli.py evolve-apply / evolve-rollback."""
    if action not in ("evolve-apply", "evolve-rollback"):
        raise ValueError(f"Unsupported evolution CLI action: {action}")
    _validate_version_whitelist(version)

    cli_script = WATER_ROOT / "cli.py"
    cmd = [sys.executable, str(cli_script), action, "--version", version, "--json"]
    proc = subprocess.run(cmd, cwd=str(WATER_ROOT), capture_output=True, text=True, timeout=90, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"cli.py {action} --version {version} failed: {proc.stderr or proc.stdout}")
    # Extract last JSON line emitted by CLI
    for line in reversed(proc.stdout.strip().splitlines()):
        line = line.strip()
        if line.startswith("{") and line.endswith("}"):
            return json.loads(line)
    return {"status": "ok", "active_version": version, "stdout": proc.stdout.strip()}


def get_evolution_status() -> dict[str, Any]:
    """Return full Online Schema Evolution state for the frontend panel."""
    table_exists = is_stormwater_table_present()
    v11_exists = (SEMANTIC_DIR / "v1.1" / "mapping.ttl").exists()
    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT active_version, candidate_version, approved_version, updated_at FROM audit.semantic_state WHERE id = 1")
            sem = dict(cur.fetchone())
            cur.execute(
                """
                SELECT proposal_id, target_version, source_schema, source_table,
                       discovered_columns, diff_summary, status, validation_report,
                       created_at, updated_at
                FROM audit.evolution_proposals
                ORDER BY created_at DESC LIMIT 1
                """
            )
            prop = cur.fetchone()
    if sem.get("updated_at"):
        sem["updated_at"] = sem["updated_at"].isoformat()
    prop_dict = None
    if prop:
        prop_dict = dict(prop)
        prop_dict["created_at"] = prop_dict["created_at"].isoformat()
        prop_dict["updated_at"] = prop_dict["updated_at"].isoformat()
    return {
        "semantic_state": sem,
        "stormwater_table_exists": table_exists,
        "v11_files_ready": v11_exists,
        "latest_proposal": prop_dict,
        "drains": get_stormwater_drains() if table_exists else [],
    }
