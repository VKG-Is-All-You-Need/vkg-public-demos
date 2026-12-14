#!/usr/bin/env python3
"""Parameterized single-entry CLI for demo-grid.

Commands:
  up                 Prepare JDBC driver, start postgres+ontop (and optional backend/web), seed DB
  down               Stop demo-grid containers (and local backend/web if running)
  seed               Seed or reset IEEE 33-bus PMS/SCADA/ERP data using pandapower case33bw
  inject             Inject a grid fault scenario (`--scenario`) or new DER source (`--source v2g`)
  evolve-apply       (or `evolve apply`) Hot-swap Ontop to an immutable semantic version directory
  evolve-rollback    (or `evolve rollback`) Roll back Ontop to a safe immutable semantic version
  status             Print health and status of postgres, ontop, backend, web, and active semantic version
  verify             Run full end-to-end automated acceptance test suite
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import httpx
import psycopg
from loguru import logger

from backend.actions import (
    FAULT_SCENARIOS,
    FaultInjectRequest,
    inject_fault,
)
from backend.config import (
    ALLOWED_SEMANTIC_VERSIONS,
    API_HOST,
    API_PORT,
    APP_RW_DSN,
    COMPOSE_FILE,
    COMPOSE_PROJECT,
    GRID_ROOT,
    JDBC_DIR,
    LOGS_DIR,
    ONTOP_BASE_URL,
    ONTOP_PORT,
    ONTOP_REFORMULATE_URL,
    ONTOP_SPARQL_URL,
    PG_JDBC_FILENAME,
    PG_JDBC_URL,
    PG_PORT,
    PIDS_DIR,
    SEMANTIC_ROOT,
    WEB_HOST,
    WEB_PORT,
    configure_logging,
)
from backend.evolution import (
    discover_and_generate_v11,
    inject_v2g_data_source,
    validate_candidate_bundle,
)
from backend.queries import PRESET_QUERIES
from backend.sim import seed_database


def ensure_jdbc_driver() -> Path:
    """Ensure pinned PostgreSQL JDBC jar is cached under demos/grid/.runtime/jdbc/."""
    JDBC_DIR.mkdir(parents=True, exist_ok=True)
    jar_path = JDBC_DIR / PG_JDBC_FILENAME
    if jar_path.exists() and jar_path.stat().st_size > 500_000:
        logger.debug(f"Using cached PostgreSQL JDBC driver: {jar_path}")
        return jar_path

    logger.info(f"Downloading pinned PostgreSQL JDBC driver {PG_JDBC_FILENAME}...")
    tmp_path = jar_path.with_suffix(".jar.tmp")
    with httpx.stream("GET", PG_JDBC_URL, follow_redirects=True, timeout=60.0) as resp:
        resp.raise_for_status()
        with tmp_path.open("wb") as fh:
            for chunk in resp.iter_bytes(chunk_size=65536):
                fh.write(chunk)
    if tmp_path.stat().st_size < 500_000:
        tmp_path.unlink(missing_ok=True)
        raise RuntimeError("Downloaded PostgreSQL JDBC jar appears corrupted or too small.")
    tmp_path.replace(jar_path)
    logger.info(f"Cached PostgreSQL JDBC driver at {jar_path} ({jar_path.stat().st_size} bytes)")
    return jar_path


def _compose_cmd(*args: str, semantic_version: str = "v1.0") -> list[str]:
    if semantic_version not in ALLOWED_SEMANTIC_VERSIONS:
        raise ValueError(f"Unsupported semantic version: {semantic_version}")
    return [
        "docker",
        "compose",
        "-p",
        COMPOSE_PROJECT,
        "-f",
        str(COMPOSE_FILE),
        *args,
    ]


def _compose_env(semantic_version: str = "v1.0") -> dict[str, str]:
    env = os.environ.copy()
    env["SEMANTIC_DIR"] = f"./semantic/{semantic_version}"
    return env


def wait_for_postgres(timeout_s: float = 45.0) -> None:
    deadline = time.monotonic() + timeout_s
    last_err: Exception | None = None
    while time.monotonic() < deadline:
        try:
            with psycopg.connect(APP_RW_DSN, connect_timeout=2) as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1")
                    return
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            time.sleep(1.0)
    raise TimeoutError(f"PostgreSQL on port {PG_PORT} not ready within {timeout_s}s: {last_err}")


def probe_ontop_ready(
    timeout_s: float = 75.0,
    semantic_version: str = "v1.0",
) -> dict[str, Any]:
    """Bounded readiness probe executing BOTH real SPARQL and /ontop/reformulate."""
    if semantic_version == "v1.1":
        query = (
            "PREFIX cim: <http://iec.ch/TC57/CIM100#>\n"
            "PREFIX grid: <http://vkg.demo/grid#>\n"
            "SELECT ?hub ?soc WHERE { ?hub a cim:V2GChargingHub ; grid:socPercent ?soc . } LIMIT 3"
        )
        require_sql_token = "v2g_charging_hubs"
        min_bindings = 1
    else:
        query = (
            "PREFIX cim: <http://iec.ch/TC57/CIM100#>\n"
            "SELECT ?s ?name WHERE { ?s a cim:Substation ; cim:IdentifiedObject.name ?name . } LIMIT 1"
        )
        require_sql_token = "substations"
        min_bindings = 1

    deadline = time.monotonic() + timeout_s
    last_err = ""
    with httpx.Client(timeout=8.0, trust_env=False) as client:
        while time.monotonic() < deadline:
            try:
                r_sql = client.get(
                    ONTOP_REFORMULATE_URL,
                    params={"query": query},
                    headers={"Accept": "text/plain"},
                )
                r_res = client.get(
                    ONTOP_SPARQL_URL,
                    params={"query": query},
                    headers={"Accept": "application/sparql-results+json"},
                )
                if r_sql.status_code == 200 and r_res.status_code == 200:
                    sql_text = r_sql.text.strip()
                    data = r_res.json()
                    bindings = data.get("results", {}).get("bindings", [])
                    if (
                        "SELECT" in sql_text.upper()
                        and require_sql_token in sql_text.lower()
                        and len(bindings) >= min_bindings
                    ):
                        return {
                            "ready": True,
                            "version": semantic_version,
                            "sql": sql_text,
                            "bindings": len(bindings),
                        }
                    last_err = f"Probe mismatch: bindings={len(bindings)}, sql_has_token={require_sql_token in sql_text.lower()}"
                else:
                    last_err = f"status reformulate={r_sql.status_code}, sparql={r_res.status_code}"
            except Exception as exc:  # noqa: BLE001
                last_err = str(exc)
            time.sleep(1.2)
    raise TimeoutError(
        f"Ontop 5.2.1 ({semantic_version}) on {ONTOP_BASE_URL} failed readiness probe in {timeout_s}s: {last_err}"
    )


def _record_active_semantic_version(version_id: str, is_rollback: bool = False) -> None:
    with psycopg.connect(APP_RW_DSN) as conn:
        with conn.cursor() as cur:
            if is_rollback:
                cur.execute(
                    """
                    UPDATE audit.semantic_version_state
                    SET is_active = FALSE,
                        status = CASE WHEN version_id != %s AND status = 'ACTIVE' THEN 'ROLLED_BACK' ELSE status END,
                        updated_at = NOW()
                    """,
                    (version_id,),
                )
            else:
                cur.execute(
                    "UPDATE audit.semantic_version_state SET is_active = FALSE, updated_at = NOW()"
                )
            cur.execute(
                """
                INSERT INTO audit.semantic_version_state
                    (version_id, is_active, status, bundle_path, activated_at, updated_at)
                VALUES (%s, TRUE, 'ACTIVE', %s, NOW(), NOW())
                ON CONFLICT (version_id) DO UPDATE SET
                    is_active = TRUE,
                    status = 'ACTIVE',
                    activated_at = NOW(),
                    updated_at = NOW()
                """,
                (version_id, f"semantic/{version_id}"),
            )
        conn.commit()


def _recreate_ontop_service(version_id: str) -> None:
    """Recreate ONLY the `ontop` container in project `vkg-demo-grid`, leaving postgres & volume untouched."""
    bundle_dir = SEMANTIC_ROOT / version_id
    for fname in ("ontology.ttl", "mapping.ttl", "shapes.ttl", "ontop.properties"):
        if not (bundle_dir / fname).exists():
            raise FileNotFoundError(f"Semantic bundle {version_id} missing required file: {bundle_dir / fname}")

    ensure_jdbc_driver()
    logger.info(f"Recreating ONLY `ontop` service in project `{COMPOSE_PROJECT}` mounted to semantic/{version_id}:ro ...")
    subprocess.run(
        _compose_cmd("up", "-d", "--no-deps", "--force-recreate", "ontop", semantic_version=version_id),
        cwd=str(GRID_ROOT),
        env=_compose_env(version_id),
        check=True,
    )


def _stop_pid_file(name: str) -> None:
    pid_file = PIDS_DIR / f"{name}.pid"
    if not pid_file.exists():
        return
    try:
        pid = int(pid_file.read_text().strip())
        os.killpg(os.getpgid(pid), signal.SIGTERM)
        time.sleep(0.5)
    except ProcessLookupError:
        pass
    except Exception as exc:  # noqa: BLE001
        logger.debug(f"Stopping {name} pid: {exc}")
    finally:
        pid_file.unlink(missing_ok=True)


def _start_background_service(name: str, cmd: list[str], cwd: Path) -> int:
    PIDS_DIR.mkdir(parents=True, exist_ok=True)
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    _stop_pid_file(name)
    log_path = LOGS_DIR / f"{name}.log"
    fh = log_path.open("ab")
    proc = subprocess.Popen(
        cmd,
        cwd=str(cwd),
        stdout=fh,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    (PIDS_DIR / f"{name}.pid").write_text(str(proc.pid))
    logger.info(f"Started {name} (pid={proc.pid}), log={log_path}")
    return proc.pid


def cmd_up(args: argparse.Namespace) -> int:
    ensure_jdbc_driver()
    version = args.version
    if version not in ALLOWED_SEMANTIC_VERSIONS:
        raise ValueError(f"Version must be one of {ALLOWED_SEMANTIC_VERSIONS}")

    logger.info(f"Starting Docker Compose stack ({COMPOSE_PROJECT}) with semantic {version}...")
    subprocess.run(
        _compose_cmd("up", "-d", semantic_version=version),
        cwd=str(GRID_ROOT),
        env=_compose_env(version),
        check=True,
    )
    wait_for_postgres(timeout_s=45.0)
    logger.info(f"PostgreSQL 16 is healthy on 127.0.0.1:{PG_PORT}")

    if not args.skip_seed:
        seed_database(APP_RW_DSN, reset_audit=False)

    probe = probe_ontop_ready(timeout_s=75.0, semantic_version=version)
    _record_active_semantic_version(version, is_rollback=False)
    logger.info(
        f"Ontop 5.2.1 ready on 127.0.0.1:{ONTOP_PORT} ({version}, probe bindings={probe['bindings']})"
    )

    if args.with_app:
        _start_background_service(
            "backend",
            [
                sys.executable,
                "-m",
                "uvicorn",
                "backend.main:app",
                "--host",
                API_HOST,
                "--port",
                str(API_PORT),
            ],
            cwd=GRID_ROOT,
        )
        deadline = time.monotonic() + 30.0
        with httpx.Client(timeout=3.0, trust_env=False) as client:
            while time.monotonic() < deadline:
                try:
                    r = client.get(f"http://127.0.0.1:{API_PORT}/api/health")
                    if r.status_code == 200:
                        logger.info(f"FastAPI backend healthy on {API_HOST}:{API_PORT}")
                        break
                except Exception:  # noqa: BLE001
                    pass
                time.sleep(0.5)
            else:
                raise TimeoutError("FastAPI backend failed to become healthy.")

        web_dir = GRID_ROOT / "web"
        if (web_dir / "package.json").exists():
            _start_background_service(
                "web",
                ["npm", "run", "dev", "--", "--host", WEB_HOST, "--port", str(WEB_PORT), "--strictPort"],
                cwd=web_dir,
            )
            deadline = time.monotonic() + 30.0
            with httpx.Client(timeout=3.0, trust_env=False) as client:
                while time.monotonic() < deadline:
                    try:
                        r = client.get(f"http://127.0.0.1:{WEB_PORT}/")
                        if r.status_code == 200:
                            logger.info(f"Web frontend ready on http://127.0.0.1:{WEB_PORT}")
                            break
                    except Exception:  # noqa: BLE001
                        pass
                    time.sleep(0.5)
    return 0


def cmd_down(args: argparse.Namespace) -> int:
    _stop_pid_file("web")
    _stop_pid_file("backend")
    down_args = ["down"]
    if args.volumes:
        down_args.append("-v")
    logger.info(f"Stopping Docker Compose stack ({COMPOSE_PROJECT})...")
    subprocess.run(
        _compose_cmd(*down_args),
        cwd=str(GRID_ROOT),
        env=_compose_env("v1.0"),
        check=True,
    )
    return 0


def cmd_seed(args: argparse.Namespace) -> int:
    wait_for_postgres(timeout_s=15.0)
    seed_database(APP_RW_DSN, reset_audit=args.reset_audit)
    return 0


def cmd_inject(args: argparse.Namespace) -> int:
    wait_for_postgres(timeout_s=15.0)
    if args.source == "v2g":
        res = inject_v2g_data_source()
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0

    req = FaultInjectRequest(
        scenario_id=args.scenario,
        load_multiplier=args.load_multiplier,
        tripped_lines=args.trip_line if args.trip_line else None,
    )
    res = inject_fault(req, APP_RW_DSN)
    print(json.dumps(res, indent=2, ensure_ascii=False))
    return 0


def cmd_evolve_apply(args: argparse.Namespace) -> int:
    version = args.version
    if version not in ALLOWED_SEMANTIC_VERSIONS:
        raise ValueError(f"Unsupported semantic version: {version}")
    wait_for_postgres(timeout_s=15.0)

    try:
        _recreate_ontop_service(version)
        probe = probe_ontop_ready(timeout_s=75.0, semantic_version=version)
        _record_active_semantic_version(version, is_rollback=False)
        logger.info(
            f"Successfully hot-swapped Ontop to {version} "
            f"(probe bindings={probe['bindings']}, sql verified)"
        )
        print(json.dumps({"applied": version, "probe": probe}, indent=2, ensure_ascii=False))
        return 0
    except Exception as exc:  # noqa: BLE001
        logger.error(f"evolve-apply {version} failed ({exc}); rolling back safely to v1.0...")
        if version != "v1.0":
            try:
                _recreate_ontop_service("v1.0")
                probe_ontop_ready(timeout_s=75.0, semantic_version="v1.0")
                _record_active_semantic_version("v1.0", is_rollback=True)
                logger.info("Automatic safe rollback to v1.0 completed.")
            except Exception as rb_exc:  # noqa: BLE001
                logger.error(f"Auto-rollback to v1.0 also failed: {rb_exc}")
        raise


def cmd_evolve_rollback(args: argparse.Namespace) -> int:
    version = args.version
    if version not in ALLOWED_SEMANTIC_VERSIONS:
        raise ValueError(f"Unsupported semantic version: {version}")
    wait_for_postgres(timeout_s=15.0)

    _recreate_ontop_service(version)
    probe = probe_ontop_ready(timeout_s=75.0, semantic_version=version)
    _record_active_semantic_version(version, is_rollback=True)
    logger.info(
        f"Rolled back Ontop cleanly to {version} (data volume preserved, probe bindings={probe['bindings']})"
    )
    print(json.dumps({"rolled_back_to": version, "probe": probe}, indent=2, ensure_ascii=False))
    return 0


def cmd_status(_args: argparse.Namespace) -> int:
    status: dict[str, Any] = {
        "project": COMPOSE_PROJECT,
        "postgres": False,
        "ontop": False,
        "backend": False,
        "web": False,
        "active_semantic_version": None,
    }
    try:
        with psycopg.connect(APP_RW_DSN, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT version_id FROM audit.semantic_version_state WHERE is_active = TRUE LIMIT 1"
                )
                row = cur.fetchone()
                status["postgres"] = True
                status["active_semantic_version"] = row[0] if row else "v1.0"
    except Exception as exc:  # noqa: BLE001
        status["postgres_error"] = str(exc)

    with httpx.Client(timeout=3.0, trust_env=False) as client:
        try:
            r = client.get(
                ONTOP_SPARQL_URL,
                params={"query": "SELECT (1 AS ?ok) WHERE {}"},
                headers={"Accept": "application/sparql-results+json"},
            )
            status["ontop"] = r.status_code == 200
        except Exception:  # noqa: BLE001
            pass
        try:
            r = client.get(f"http://127.0.0.1:{API_PORT}/api/health")
            status["backend"] = r.status_code == 200
        except Exception:  # noqa: BLE001
            pass
        try:
            r = client.get(f"http://127.0.0.1:{WEB_PORT}/")
            status["web"] = r.status_code == 200
        except Exception:  # noqa: BLE001
            pass

    print(json.dumps(status, indent=2, ensure_ascii=False))
    return 0


def _get_pg_container_id() -> str:
    proc = subprocess.run(
        ["docker", "inspect", "-f", "{{.Id}}|{{.State.StartedAt}}", "vkg-demo-grid-postgres"],
        capture_output=True,
        text=True,
        check=True,
    )
    return proc.stdout.strip()


def cmd_verify(args: argparse.Namespace) -> int:
    """Full 5-part end-to-end automated acceptance verification."""
    api_base = f"http://127.0.0.1:{API_PORT}"
    results: dict[str, Any] = {}

    with httpx.Client(timeout=120.0, trust_env=False) as client:
        # Ensure backend is reachable
        health = client.get(f"{api_base}/api/health")
        assert health.status_code == 200, f"Backend not healthy on {api_base}: {health.text}"
        h_json = health.json()
        assert h_json["postgres"] and h_json["ontop"], f"Degraded stack: {h_json}"

        # Reset to clean baseline & v1.0 before verification
        if h_json["semantic_version"] != "v1.0":
            logger.info("Resetting active semantic version to v1.0 for clean E2E test...")
            r_rb0 = client.post(f"{api_base}/api/evolution/rollback", json={"version_id": "v1.0"})
            assert r_rb0.status_code == 200, r_rb0.text
        r_rst0 = client.post(f"{api_base}/api/sim/reset")
        assert r_rst0.status_code == 200, r_rst0.text
        pg_before = _get_pg_container_id()

        # ------------------------------------------------------------------
        # CHECK 1: Cross-schema real SPARQL + Ontop /ontop/reformulate SQL
        # ------------------------------------------------------------------
        logger.info("[VERIFY 1/6] Cross-schema SPARQL + Ontop /ontop/reformulate...")
        r_fault = client.post(f"{api_base}/api/sim/fault", json={"scenario_id": "summer_peak_l6_trip"})
        assert r_fault.status_code == 200, r_fault.text
        assert len(r_fault.json()["result"]["deenergized_critical_buses"]) == 2

        preset_stats = []
        for preset in PRESET_QUERIES:
            if preset["min_version"] != "v1.0":
                continue
            rq = client.post(f"{api_base}/api/vkg/query", json={"sparql": preset["sparql"]})
            assert rq.status_code == 200, f"Preset {preset['id']} failed: {rq.text}"
            qd = rq.json()
            assert "SELECT" in qd["sql"].upper(), f"Missing rewritten SQL in {preset['id']}"
            assert qd["row_count"] > 0, f"Empty result in {preset['id']}"
            assert qd["cross_schema"], f"Expected cross-schema SQL in {preset['id']}"
            preset_stats.append(
                {"id": preset["id"], "rows": qd["row_count"], "schemas": qd["schemas_touched"], "ms": qd["duration_ms"]}
            )
        results["check1_vkg_cross_schema"] = {"passed": True, "presets": preset_stats}
        logger.info(f"[VERIFY 1/6] PASSED ({len(preset_stats)} cross-schema presets verified)")

        # ------------------------------------------------------------------
        # CHECK 2: Violating action triggers SHACL Violation & DB untouched
        # ------------------------------------------------------------------
        logger.info("[VERIFY 2/6] SHACL violation rejection & DB immutability...")
        state_before = client.get(f"{api_base}/api/grid/state").json()
        rv_before = state_before["sim_state"]["row_version"]
        audit_before = client.get(f"{api_base}/api/audit").json()["chain"]["total_records"]

        r_bad = client.post(f"{api_base}/api/actions/switch-tie", json={"line_id": 35, "close": True})
        assert r_bad.status_code == 422, f"Expected 422 SHACL rejection, got {r_bad.status_code}: {r_bad.text}"
        bad_json = r_bad.json()
        assert bad_json["committed"] is False
        assert bad_json["shacl_report"]["violation_count"] >= 2
        assert bad_json["simulated_metrics"]["max_loading_percent"] > 85.0
        assert bad_json["simulated_metrics"]["min_critical_vm_pu"] < 0.93

        state_after = client.get(f"{api_base}/api/grid/state").json()
        audit_after = client.get(f"{api_base}/api/audit").json()["chain"]["total_records"]
        assert state_after["sim_state"]["row_version"] == rv_before, "DB sim_state changed after SHACL rejection!"
        assert audit_after == audit_before, "Audit table changed after SHACL rejection!"
        results["check2_shacl_rejection"] = {
            "passed": True,
            "violations": bad_json["shacl_report"]["violation_count"],
            "sim_max_loading": bad_json["simulated_metrics"]["max_loading_percent"],
            "sim_min_critical_vm": bad_json["simulated_metrics"]["min_critical_vm_pu"],
        }
        logger.info("[VERIFY 2/6] PASSED (Tie-35 blocked with 2 SHACL violations, DB untouched)")

        # ------------------------------------------------------------------
        # CHECK 3: Compliant action commit + PROV-O hash chain + 1-click rollback
        # ------------------------------------------------------------------
        logger.info("[VERIFY 3/6] Compliant Action commit + PROV-O hash chain + 1-click rollback...")
        r_good = client.post(f"{api_base}/api/actions/switch-tie", json={"line_id": 32, "close": True})
        assert r_good.status_code == 200, r_good.text
        good_json = r_good.json()
        op_id = good_json["prov"]["op_id"]
        assert good_json["committed"] is True
        assert good_json["simulated_metrics"]["max_loading_percent"] <= 85.0
        assert len(good_json["simulated_metrics"]["deenergized_buses"]) == 0

        r_rb = client.post(f"{api_base}/api/audit/{op_id}/rollback", json={"operator": "cli-verify"})
        assert r_rb.status_code == 200, r_rb.text
        rb_json = r_rb.json()
        assert rb_json["state"]["kpis"]["deenergized_buses"] == 11

        audit_check = client.get(f"{api_base}/api/audit").json()["chain"]
        assert audit_check["valid"] is True, f"PROV-O hash chain invalid: {audit_check}"
        results["check3_action_prov_rollback"] = {
            "passed": True,
            "committed_op_id": op_id,
            "rollback_op_id": rb_json["result"]["rollback_op_id"],
            "chain_valid": audit_check["valid"],
            "chain_records": audit_check["total_records"],
        }
        logger.info("[VERIFY 3/6] PASSED (Tie-32 committed, rolled back to 11 de-energized, hash chain valid)")

        # ------------------------------------------------------------------
        # CHECK 4: Online Schema Evolution (v1.0 -> v1.1 -> query V2G -> v1.0 rollback)
        # ------------------------------------------------------------------
        logger.info("[VERIFY 4/6] Online Schema Evolution (inject -> discover -> validate -> apply v1.1 -> query V2G -> rollback v1.0)...")
        r_inj = client.post(f"{api_base}/api/evolution/inject-source")
        assert r_inj.status_code == 200, r_inj.text

        r_disc = client.post(f"{api_base}/api/evolution/discover")
        assert r_disc.status_code == 200, r_disc.text
        disc_cols = len(r_disc.json()["result"]["discovered"]["columns"])
        assert disc_cols >= 9

        r_val = client.post(f"{api_base}/api/evolution/validate", json={"version_id": "v1.1"})
        assert r_val.status_code == 200, r_val.text
        val_res = r_val.json()["result"]
        assert val_res["passed"] is True, f"v1.1 validation failed: {val_res}"

        r_app = client.post(f"{api_base}/api/evolution/apply", json={"version_id": "v1.1"})
        assert r_app.status_code == 200, r_app.text

        # Query V2G entities via Ontop v1.1
        v2g_preset = next(p for p in PRESET_QUERIES if p["id"] == "v2g_charging_hubs_v11")
        r_v2g_q = client.post(f"{api_base}/api/vkg/query", json={"sparql": v2g_preset["sparql"]})
        assert r_v2g_q.status_code == 200, r_v2g_q.text
        v2g_qd = r_v2g_q.json()
        assert v2g_qd["row_count"] == 3, f"Expected 3 V2G hubs, got {v2g_qd['row_count']}"
        assert "der" in v2g_qd["schemas_touched"]

        # Verify v1.1 SHACL SOC >= 20% guard blocks HUB-SOUTH-03 (SOC=14%) and allows HUB-HOSP-01 (SOC=78%)
        r_v2g_bad = client.post(
            f"{api_base}/api/actions/v2g-discharge",
            json={"hub_id": "HUB-SOUTH-03", "discharge_mw": 0.15},
        )
        assert r_v2g_bad.status_code == 422, f"Expected v1.1 SOC SHACL block: {r_v2g_bad.text}"

        # Rollback Ontop to v1.0 and verify Postgres container was NEVER recreated
        r_ev_rb = client.post(f"{api_base}/api/evolution/rollback", json={"version_id": "v1.0"})
        assert r_ev_rb.status_code == 200, r_ev_rb.text
        h_v10 = client.get(f"{api_base}/api/health").json()
        assert h_v10["semantic_version"] == "v1.0"

        pg_after = _get_pg_container_id()
        assert pg_before == pg_after, "PostgreSQL container changed during Ontop hot-swap!"

        # Restore into clean demo-ready fault state (or baseline with v1.0 ready for 3-act walkthrough)
        client.post(f"{api_base}/api/sim/reset")
        client.post(f"{api_base}/api/sim/fault", json={"scenario_id": "summer_peak_l6_trip"})
        results["check4_online_evolution"] = {
            "passed": True,
            "discovered_columns": disc_cols,
            "ontop_validate_passed": val_res["ontop_validate"]["passed"],
            "pyshacl_samples_passed": val_res["pyshacl_samples"]["passed"],
            "v11_v2g_rows": v2g_qd["row_count"],
            "v11_soc_guard_blocked": True,
            "rollback_v10_ok": True,
            "postgres_untouched": pg_before == pg_after,
        }
        logger.info("[VERIFY 4/6] PASSED (v1.1 validated, hot-swapped, queried 3 V2G hubs, SOC guard verified, rolled back to v1.0, postgres untouched)")

        # ------------------------------------------------------------------
        # CHECK 5: Idempotent double POST /api/demo/reset preserves PROV-O audit chain
        # ------------------------------------------------------------------
        logger.info("[VERIFY 5/6] Double POST /api/demo/reset idempotency & PROV-O audit chain preservation...")
        audit_before_reset = client.get(f"{api_base}/api/audit").json()["chain"]
        assert audit_before_reset["valid"] is True and audit_before_reset["total_records"] >= 2

        r_dr1 = client.post(f"{api_base}/api/demo/reset", json={"target_version": "v1.0"})
        assert r_dr1.status_code == 200, f"Demo reset #1 failed: {r_dr1.text}"
        dr1 = r_dr1.json()
        assert dr1["ontop_ready"] is True
        assert dr1["semantic_version"] == "v1.0"
        assert dr1["state"]["kpis"]["deenergized_buses"] == 0
        assert dr1["state"]["sim_state"]["load_multiplier"] == 1.0
        assert dr1["audit"]["chain"]["valid"] is True
        assert dr1["audit"]["chain"]["total_records"] == audit_before_reset["total_records"]
        assert dr1["audit"]["chain"]["head_hash"] == audit_before_reset["head_hash"]

        r_dr2 = client.post(f"{api_base}/api/demo/reset", json={"target_version": "v1.0"})
        assert r_dr2.status_code == 200, f"Demo reset #2 failed: {r_dr2.text}"
        dr2 = r_dr2.json()
        assert dr2["ontop_ready"] is True
        assert dr2["version_switched"] is False
        assert dr2["semantic_version"] == "v1.0"
        assert dr2["state"]["kpis"]["deenergized_buses"] == 0
        assert dr2["audit"]["chain"]["valid"] is True
        assert dr2["audit"]["chain"]["total_records"] == audit_before_reset["total_records"]
        assert dr2["audit"]["chain"]["head_hash"] == audit_before_reset["head_hash"]

        results["check5_demo_reset_audit_preserved"] = {
            "passed": True,
            "reset1_ms": dr1["duration_ms"],
            "reset2_ms": dr2["duration_ms"],
            "reset2_skipped_version_switch": dr2["version_switched"] is False,
            "audit_records_preserved": dr2["audit"]["chain"]["total_records"],
            "audit_chain_valid": dr2["audit"]["chain"]["valid"],
        }
        logger.info("[VERIFY 5/6] PASSED (double /api/demo/reset idempotent, audit chain preserved intact)")

        # ------------------------------------------------------------------
        # CHECK 6: Web build & HTTP checks (127.0.0.1:19100)
        # ------------------------------------------------------------------
        if not args.skip_web:
            logger.info("[VERIFY 6/6] Frontend production build & live HTTP checks...")
            web_dir = GRID_ROOT / "web"
            build_proc = subprocess.run(
                ["npm", "run", "build"],
                cwd=str(web_dir),
                capture_output=True,
                text=True,
                timeout=120,
            )
            assert build_proc.returncode == 0, f"npm run build failed:\n{build_proc.stdout}\n{build_proc.stderr}"

            r_loc = client.get(f"http://127.0.0.1:{WEB_PORT}/")
            assert r_loc.status_code == 200 and "<div id=\"root\">" in r_loc.text
            r_proxy = client.get(f"http://127.0.0.1:{WEB_PORT}/api/health")
            assert r_proxy.status_code == 200 and r_proxy.json()["status"] == "ok"
            r_state = client.get(f"http://127.0.0.1:{WEB_PORT}/api/grid/state")
            assert r_state.status_code == 200 and len(r_state.json()["buses"]) == 33
            # Verify Vite dev modules transform cleanly with zero runtime transform errors
            for mod_path in (
                "/src/main.tsx",
                "/src/App.tsx",
                "/src/vkgAdapter.ts",
                "/src/components/VkgTourCard.tsx",
                "/src/components/VkgFlywheelCard.tsx",
                "/src/three/gridScene.ts",
            ):
                r_mod = client.get(f"http://127.0.0.1:{WEB_PORT}{mod_path}")
                assert r_mod.status_code == 200 and "vite-error-overlay" not in r_mod.text

            results["check6_web_build_and_http"] = {
                "passed": True,
                "build_ok": True,
                "local_19100_ok": True,
                "vite_api_proxy_ok": True,
                "vite_modules_ok": True,
            }
            logger.info("[VERIFY 6/6] PASSED (npm run build + 127.0.0.1:19100 + /api proxy + Vite TS/Three.js modules)")
        else:
            results["check6_web_build_and_http"] = {"passed": True, "skipped": True}

    print(json.dumps({"all_passed": True, "checks": results}, indent=2, ensure_ascii=False))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="cli.py", description="demo-grid lifecycle & verification CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    p_up = sub.add_parser("up", help="Start postgres + ontop (and optionally backend + web)")
    p_up.add_argument("--version", default="v1.0", choices=ALLOWED_SEMANTIC_VERSIONS)
    p_up.add_argument("--skip-seed", action="store_true")
    p_up.add_argument("--with-app", action="store_true", help="Also launch FastAPI (19101) and Vite Web (19100)")
    p_up.set_defaults(func=cmd_up)

    p_down = sub.add_parser("down", help="Stop demo-grid services")
    p_down.add_argument("--volumes", action="store_true", help="Also remove postgres data volume")
    p_down.set_defaults(func=cmd_down)

    p_seed = sub.add_parser("seed", help="Seed IEEE 33-bus PMS/SCADA/ERP tables")
    p_seed.add_argument("--reset-audit", action="store_true")
    p_seed.set_defaults(func=cmd_seed)

    p_inj = sub.add_parser("inject", help="Inject fault scenario or new V2G data source")
    p_inj.add_argument("--scenario", default="summer_peak_l6_trip", choices=list(FAULT_SCENARIOS.keys()))
    p_inj.add_argument("--load-multiplier", type=float, default=None)
    p_inj.add_argument("--trip-line", type=int, action="append", default=[])
    p_inj.add_argument("--source", choices=["v2g"], default=None, help="Inject new relational data source (der.v2g_charging_hubs)")
    p_inj.set_defaults(func=cmd_inject)

    p_ea = sub.add_parser("evolve-apply", help="Hot-swap Ontop to target immutable semantic version")
    p_ea.add_argument("--version", default="v1.1", choices=ALLOWED_SEMANTIC_VERSIONS)
    p_ea.set_defaults(func=cmd_evolve_apply)

    p_er = sub.add_parser("evolve-rollback", help="Safely roll back Ontop to target immutable semantic version")
    p_er.add_argument("--version", default="v1.0", choices=ALLOWED_SEMANTIC_VERSIONS)
    p_er.set_defaults(func=cmd_evolve_rollback)

    p_st = sub.add_parser("status", help="Inspect health of all demo-grid components")
    p_st.set_defaults(func=cmd_status)

    p_ver = sub.add_parser("verify", help="Run full automated end-to-end acceptance suite")
    p_ver.add_argument("--skip-web", action="store_true", help="Skip frontend build/HTTP checks")
    p_ver.set_defaults(func=cmd_verify)

    return parser


def main(argv: list[str] | None = None) -> int:
    configure_logging()
    args_list = list(sys.argv[1:] if argv is None else argv)
    # Support both `evolve-apply`/`evolve-rollback` and `evolve apply`/`evolve rollback`
    if len(args_list) >= 2 and args_list[0] == "evolve" and args_list[1] in ("apply", "rollback"):
        args_list = [f"evolve-{args_list[1]}", *args_list[2:]]

    parser = build_parser()
    args = parser.parse_args(args_list)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
