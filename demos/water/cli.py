#!/usr/bin/env python3
"""Single parameterized CLI for Urban Lifeline Smart Water Network VKG Demo.

Commands:
  up              Prepare JDBC driver, start PostGIS + Ontop (+ optional API/Web), seed baseline
  down            Stop managed API/Web processes and vkg-demo-water Docker services
  seed            Deterministically seed GIS + WNTR Net1.inp baseline hydraulics
  inject          Inject real WNTR pipe burst leak on trunk main (default: P-21)
  evolve-apply    Hot-swap Ontop to whitelisted immutable semantic version (e.g. v1.1)
  evolve-rollback Roll back Ontop to whitelisted immutable semantic version (e.g. v1.0)
  evolve apply    Alias for evolve-apply
  evolve rollback Alias for evolve-rollback
  status          Show live health of PostGIS, Ontop, Backend, Web, PROV-O chain & version
  verify          Run full end-to-end automated acceptance suite
"""

from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import httpx
import typer
from loguru import logger

WATER_ROOT = Path(__file__).resolve().parent
if str(WATER_ROOT) not in sys.path:
    sys.path.insert(0, str(WATER_ROOT))

from backend.config import (  # noqa: E402
    API_PORT,
    COMPOSE_FILE,
    COMPOSE_PROJECT,
    JDBC_DIR,
    JDBC_JAR_NAME,
    JDBC_JAR_URL,
    LOGS_DIR,
    ONTOP_BASE_URL,
    PIDS_DIR,
    SEMANTIC_DIR,
    WEB_PORT,
    ensure_runtime_dirs,
)
from backend.db import check_db_health, get_conn  # noqa: E402
from backend.evolution import (  # noqa: E402
    discover_and_generate_v11,
    probe_ontop_readiness,
    provision_stormwater_source,
    switch_ontop_semantic_version,
    validate_and_approve_v11,
)
from backend.prov import (  # noqa: E402
    execute_kinetic_action,
    rollback_operation,
    verify_prov_hash_chain,
)
from backend.queries import (  # noqa: E402
    PRESET_BY_ID,
    check_ontop_health,
    execute_geosparql_query,
    get_active_semantic_version,
)
from backend.seed import inject_burst, seed_database  # noqa: E402

app = typer.Typer(help="Urban Lifeline Smart Water Network VKG + GeoSPARQL + Dynamic Ontology CLI")
evolve_app = typer.Typer(help="Online semantic version evolution hot-swap commands")
app.add_typer(evolve_app, name="evolve")


def _ensure_jdbc_driver() -> Path:
    ensure_runtime_dirs()
    jar_path = JDBC_DIR / JDBC_JAR_NAME
    if jar_path.exists() and jar_path.stat().st_size > 100_000:
        return jar_path
    logger.info("Downloading PostgreSQL JDBC driver {} -> {}", JDBC_JAR_URL, jar_path)
    with httpx.Client(timeout=60.0, follow_redirects=True) as client:
        resp = client.get(JDBC_JAR_URL)
        resp.raise_for_status()
        jar_path.write_bytes(resp.content)
    logger.success("Downloaded {} ({} bytes)", jar_path.name, jar_path.stat().st_size)
    return jar_path


def _pid_file(name: str) -> Path:
    return PIDS_DIR / f"{name}.pid"


def _is_pid_running(pid: int) -> bool:
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _stop_managed_process(name: str) -> bool:
    pf = _pid_file(name)
    if not pf.exists():
        return False
    try:
        pid = int(pf.read_text().strip())
    except ValueError:
        pf.unlink(missing_ok=True)
        return False
    stopped = False
    if _is_pid_running(pid):
        try:
            os.killpg(os.getpgid(pid), signal.SIGTERM)
        except OSError:
            try:
                os.kill(pid, signal.SIGTERM)
            except OSError:
                pass
        for _ in range(20):
            if not _is_pid_running(pid):
                break
            time.sleep(0.2)
        if _is_pid_running(pid):
            try:
                os.killpg(os.getpgid(pid), signal.SIGKILL)
            except OSError:
                pass
        stopped = True
    pf.unlink(missing_ok=True)
    return stopped


def _start_backend_process() -> int:
    ensure_runtime_dirs()
    pf = _pid_file("backend")
    if pf.exists():
        try:
            old_pid = int(pf.read_text().strip())
            if _is_pid_running(old_pid):
                return old_pid
        except ValueError:
            pass
    log_path = LOGS_DIR / "backend.log"
    log_fp = open(log_path, "ab")
    cmd = [
        sys.executable,
        "-m",
        "uvicorn",
        "backend.main:app",
        "--host",
        "0.0.0.0",
        "--port",
        str(API_PORT),
    ]
    proc = subprocess.Popen(
        cmd,
        cwd=str(WATER_ROOT),
        stdout=log_fp,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    pf.write_text(str(proc.pid))
    # Wait for FastAPI health endpoint
    deadline = time.monotonic() + 20.0
    while time.monotonic() < deadline:
        try:
            r = httpx.get(f"http://127.0.0.1:{API_PORT}/api/health", timeout=2.0)
            if r.status_code == 200:
                logger.success("FastAPI backend running on 0.0.0.0:{} (pid={})", API_PORT, proc.pid)
                return proc.pid
        except Exception:
            time.sleep(0.4)
    raise RuntimeError(f"FastAPI backend did not become ready on port {API_PORT}; inspect {log_path}")


def _start_web_process() -> int:
    ensure_runtime_dirs()
    web_dir = WATER_ROOT / "web"
    if not (web_dir / "package.json").exists():
        raise FileNotFoundError(f"Web directory missing: {web_dir}")
    pf = _pid_file("web")
    if pf.exists():
        try:
            old_pid = int(pf.read_text().strip())
            if _is_pid_running(old_pid):
                return old_pid
        except ValueError:
            pass
    log_path = LOGS_DIR / "web.log"
    log_fp = open(log_path, "ab")
    cmd = ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", str(WEB_PORT), "--strictPort"]
    proc = subprocess.Popen(
        cmd,
        cwd=str(web_dir),
        stdout=log_fp,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    pf.write_text(str(proc.pid))
    deadline = time.monotonic() + 25.0
    while time.monotonic() < deadline:
        try:
            r = httpx.get(f"http://127.0.0.1:{WEB_PORT}/", timeout=2.0)
            if r.status_code == 200:
                logger.success("Vite web frontend running on 0.0.0.0:{} (pid={})", WEB_PORT, proc.pid)
                return proc.pid
        except Exception:
            time.sleep(0.5)
    raise RuntimeError(f"Vite web server did not become ready on port {WEB_PORT}; inspect {log_path}")


def _wait_for_postgis(timeout_s: float = 45.0) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            info = check_db_health()
            if info["ok"]:
                return
        except Exception:
            time.sleep(1.0)
    raise TimeoutError("PostGIS did not become healthy in time")


@app.command()
def up(
    version: str = typer.Option("v1.0", help="Semantic version to mount into Ontop (v1.0 or v1.1)"),
    with_app: bool = typer.Option(True, "--with-app/--infra-only", help="Also start FastAPI (19301) and Vite Web (19300)"),
    seed_burst: bool = typer.Option(True, "--seed-burst/--baseline-only", help="Inject P-21 burst after seeding if DB is empty"),
) -> None:
    """Start PostGIS + Ontop 5.2.1 stack, seed WNTR baseline, and optionally start API & Web."""
    _ensure_jdbc_driver()
    if not (SEMANTIC_DIR / version).exists():
        raise typer.BadParameter(f"Semantic directory not found: semantic/{version}")

    env = os.environ.copy()
    env["SEMANTIC_VERSION"] = version
    cmd = ["docker", "compose", "-p", COMPOSE_PROJECT, "-f", str(COMPOSE_FILE), "up", "-d"]
    subprocess.run(cmd, env=env, cwd=str(WATER_ROOT), check=True)
    _wait_for_postgis()

    # Seed if database has no water_nodes yet
    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS cnt FROM gis.water_nodes")
            cnt = cur.fetchone()["cnt"]
    if cnt == 0:
        seed_database(preserve_semantic_version=False)
        if seed_burst:
            inject_burst(pipe_id="P-21", leak_emitter=0.04, actor="cli:up")

    probe = probe_ontop_readiness(version, timeout_s=45.0)
    logger.success("Ontop 5.2.1 ready on {} ({})", ONTOP_BASE_URL, probe)

    if with_app:
        _start_backend_process()
        if (WATER_ROOT / "web" / "package.json").exists():
            _start_web_process()

    typer.echo(
        json.dumps(
            {
                "status": "up",
                "semantic_version": version,
                "ports": {"web": WEB_PORT, "api": API_PORT, "ontop": 19302, "postgis": 19303},
            },
            ensure_ascii=False,
        )
    )


@app.command()
def down(
    volumes: bool = typer.Option(False, "--volumes", help="Also remove PostGIS volume vkg-demo-water_pgdata"),
) -> None:
    """Stop managed Web/API processes and vkg-demo-water Docker containers."""
    _stop_managed_process("web")
    _stop_managed_process("backend")
    cmd = ["docker", "compose", "-p", COMPOSE_PROJECT, "-f", str(COMPOSE_FILE), "down"]
    if volumes:
        cmd.append("-v")
    subprocess.run(cmd, cwd=str(WATER_ROOT), check=True)
    typer.echo(json.dumps({"status": "down", "volumes_removed": volumes}))


@app.command()
def seed(
    reset_version: bool = typer.Option(False, "--reset-version", help="Reset semantic_state active_version to v1.0"),
) -> None:
    """Deterministically seed GIS + WNTR Net1.inp baseline hydraulic telemetry."""
    res = seed_database(preserve_semantic_version=not reset_version)
    typer.echo(json.dumps(res, ensure_ascii=False, indent=2))


@app.command()
def inject(
    pipe: str = typer.Option("P-21", help="Pipe ID for burst injection"),
    emitter: float = typer.Option(0.04, help="EPANET orifice emitter coefficient"),
) -> None:
    """Inject a real pipe burst leak and recompute WNTR hydraulics."""
    res = inject_burst(pipe_id=pipe, leak_emitter=emitter, actor="cli:inject")
    typer.echo(json.dumps(res, ensure_ascii=False, indent=2))


def _do_evolve_apply(version: str, as_json: bool) -> None:
    res = switch_ontop_semantic_version(version=version, mode="apply", actor="cli:evolve-apply")
    if as_json:
        typer.echo(json.dumps(res, ensure_ascii=False))
    else:
        typer.echo(json.dumps(res, ensure_ascii=False, indent=2))


def _do_evolve_rollback(version: str, as_json: bool) -> None:
    res = switch_ontop_semantic_version(version=version, mode="rollback", actor="cli:evolve-rollback")
    if as_json:
        typer.echo(json.dumps(res, ensure_ascii=False))
    else:
        typer.echo(json.dumps(res, ensure_ascii=False, indent=2))


@app.command("evolve-apply")
def evolve_apply_cmd(
    version: str = typer.Option("v1.1", "--version", help="Whitelisted immutable semantic version to apply"),
    as_json: bool = typer.Option(False, "--json", help="Emit single-line JSON"),
) -> None:
    """Hot-swap vkg-demo-water Ontop to an approved immutable semantic version."""
    _do_evolve_apply(version, as_json)


@app.command("evolve-rollback")
def evolve_rollback_cmd(
    version: str = typer.Option("v1.0", "--version", help="Whitelisted immutable semantic version to roll back to"),
    as_json: bool = typer.Option(False, "--json", help="Emit single-line JSON"),
) -> None:
    """Roll back vkg-demo-water Ontop to a previous immutable semantic version."""
    _do_evolve_rollback(version, as_json)


@evolve_app.command("apply")
def evolve_sub_apply(
    version: str = typer.Option("v1.1", "--version", help="Whitelisted immutable semantic version to apply"),
    as_json: bool = typer.Option(False, "--json", help="Emit single-line JSON"),
) -> None:
    """Hot-swap vkg-demo-water Ontop to an approved immutable semantic version."""
    _do_evolve_apply(version, as_json)


@evolve_app.command("rollback")
def evolve_sub_rollback(
    version: str = typer.Option("v1.0", "--version", help="Whitelisted immutable semantic version to roll back to"),
    as_json: bool = typer.Option(False, "--json", help="Emit single-line JSON"),
) -> None:
    """Roll back vkg-demo-water Ontop to a previous immutable semantic version."""
    _do_evolve_rollback(version, as_json)


@app.command()
def status() -> None:
    """Inspect live health of PostGIS, Ontop, FastAPI, Web UI, and PROV-O hash chain."""
    out: dict[str, Any] = {}
    try:
        out["postgis"] = check_db_health()
    except Exception as exc:
        out["postgis"] = {"ok": False, "error": str(exc)}
    out["ontop"] = check_ontop_health()
    try:
        out["prov_chain"] = verify_prov_hash_chain()
    except Exception as exc:
        out["prov_chain"] = {"valid": False, "error": str(exc)}
    try:
        r_api = httpx.get(f"http://127.0.0.1:{API_PORT}/api/health", timeout=3.0)
        out["backend_api"] = {"ok": r_api.status_code == 200, "port": API_PORT}
    except Exception as exc:
        out["backend_api"] = {"ok": False, "port": API_PORT, "error": str(exc)}
    try:
        r_web = httpx.get(f"http://127.0.0.1:{WEB_PORT}/", timeout=3.0)
        out["web_frontend"] = {"ok": r_web.status_code == 200, "port": WEB_PORT}
    except Exception as exc:
        out["web_frontend"] = {"ok": False, "port": WEB_PORT, "error": str(exc)}
    typer.echo(json.dumps(out, ensure_ascii=False, indent=2))


@app.command()
def verify(
    check_web: bool = typer.Option(False, "--check-web", help="Also verify live FastAPI (19301) and Web (19300) endpoints"),
) -> None:
    """Execute full end-to-end automated acceptance verification across all 3 acts."""
    report: dict[str, Any] = {"checks": []}

    def record(name: str, passed: bool, details: dict[str, Any]) -> None:
        report["checks"].append({"name": name, "passed": passed, "details": details})
        mark = "PASS" if passed else "FAIL"
        logger.info("[{}] {} -> {}", mark, name, details)
        if not passed:
            typer.echo(json.dumps(report, ensure_ascii=False, indent=2))
            raise typer.Exit(code=1)

    # Ensure clean v1.0 baseline + active burst on P-21
    if get_active_semantic_version() != "v1.0":
        switch_ontop_semantic_version("v1.0", mode="rollback", actor="cli:verify-prep")
    seed_database(preserve_semantic_version=False)
    burst = inject_burst(pipe_id="P-21", leak_emitter=0.04, actor="cli:verify")
    record(
        "0. Seed WNTR Net1.inp & Inject P-21 Burst",
        burst["leak_flow_lps"] > 100.0 and burst["pressure_drop_m"] > 20.0,
        burst,
    )

    # ── Acceptance 1: All 4 GeoSPARQL queries + PostGIS ST_* reformulation ──
    for qid in (
        "leak_affected_facilities",
        "nearby_isolation_valves",
        "nearest_idle_crew",
        "low_pressure_zone_overlay",
    ):
        preset = PRESET_BY_ID[qid]
        res = execute_geosparql_query(preset.sparql, query_id=qid)
        fns_upper = {fn.upper() for fn in res["postgis_functions"]}
        expected_ok = all(exp in fns_upper for exp in preset.expected_postgis_fns)
        record(
            f"1. GeoSPARQL + PostGIS Rewrite ({qid})",
            res["row_count"] > 0 and expected_ok and any(f.startswith("ST_") for f in fns_upper),
            {
                "rows": res["row_count"],
                "postgis_functions": res["postgis_functions"],
                "expected": list(preset.expected_postgis_fns),
                "latency_ms": res["latency_ms"],
                "version": res["semantic_version"],
            },
        )

    # ── Acceptance 2: Reckless coarse valve closure triggers SHACL Violation & DB unchanged ──
    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT valve_id, status, row_version FROM gis.valves ORDER BY valve_id")
            valves_before = list(cur.fetchall())
            cur.execute("SELECT COUNT(*) AS cnt FROM audit.prov_operations")
            prov_before_cnt = cur.fetchone()["cnt"]

    reckless = execute_kinetic_action(
        action_type="close_valves",
        actor="cli:verify-reckless",
        valve_ids=["V-TRUNK-111", "V-TRUNK-112"],
        valve_target_status="CLOSED",
    )

    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT valve_id, status, row_version FROM gis.valves ORDER BY valve_id")
            valves_after_reckless = list(cur.fetchall())
            cur.execute("SELECT COUNT(*) AS cnt FROM audit.prov_operations")
            prov_after_reckless_cnt = cur.fetchone()["cnt"]

    record(
        "2. Reckless Upstream Trunk Closure Blocked by SHACL (DB Unchanged)",
        (not reckless["accepted"])
        and reckless["rolled_back_tx"]
        and (not reckless["shacl_report"]["conforms"])
        and len(reckless["shacl_report"]["violations"]) >= 2
        and valves_before == valves_after_reckless
        and prov_before_cnt == prov_after_reckless_cnt,
        {
            "accepted": reckless["accepted"],
            "violations_count": len(reckless["shacl_report"]["violations"]),
            "sample_violation": reckless["shacl_report"]["violations"][0] if reckless["shacl_report"]["violations"] else None,
            "db_unchanged": valves_before == valves_after_reckless,
        },
    )

    # ── Acceptance 3: Safe Precision Isolation + Pump Boost + Dispatch Crew + PROV-O + Rollback ──
    safe = execute_kinetic_action(
        action_type="emergency_bundle",
        actor="cli:verify-safe",
        valve_ids=["V-ISO-21A", "V-ISO-21B"],
        valve_target_status="CLOSED",
        pump_id="PUMP-9",
        pump_speed_multiplier=1.15,
        crew_id="CREW-01",
        work_order_summary="自动化验收：精准隔离 P-21 爆管段 + 增压保压 + 派 CREW-01 抢修",
    )
    chain_after_safe = verify_prov_hash_chain()
    record(
        "3a. Safe Precision Isolation + Pump Boost + Dispatch Crew Committed",
        safe["accepted"]
        and safe["shacl_report"]["conforms"]
        and safe["simulated_leak_flow_lps"] == 0.0
        and safe["simulated_min_junction_pressure_m"] >= 15.0
        and chain_after_safe["valid"],
        {
            "op_id": safe["op_id"],
            "leak_flow_lps": safe["simulated_leak_flow_lps"],
            "min_pressure_m": safe["simulated_min_junction_pressure_m"],
            "prov_chain_valid": chain_after_safe["valid"],
            "prov_chain_length": chain_after_safe["length"],
        },
    )

    rb = rollback_operation(safe["op_id"], actor="cli:verify-rollback")
    chain_after_rb = verify_prov_hash_chain()
    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT status FROM gis.valves WHERE valve_id IN ('V-ISO-21A', 'V-ISO-21B')")
            v_statuses = [r["status"] for r in cur.fetchall()]
            cur.execute("SELECT status FROM ops.repair_crews WHERE crew_id = 'CREW-01'")
            crew_status = cur.fetchone()["status"]
            cur.execute("SELECT status, leak_flow_lps FROM hydraulic.leak_events LIMIT 1")
            leak_after_rb = cur.fetchone()

    record(
        "3b. One-Click Rollback Restored Exact State & Appended PROV-O Chain",
        all(s == "OPEN" for s in v_statuses)
        and crew_status == "IDLE"
        and leak_after_rb["status"] == "ACTIVE"
        and leak_after_rb["leak_flow_lps"] > 100.0
        and chain_after_rb["valid"]
        and chain_after_rb["length"] == chain_after_safe["length"] + 1,
        {
            "rollback_op_id": rb["rollback_op_id"],
            "valves_restored": v_statuses,
            "crew_restored": crew_status,
            "leak_restored_lps": leak_after_rb["leak_flow_lps"],
            "prov_chain_valid": chain_after_rb["valid"],
            "prov_chain_length": chain_after_rb["length"],
        },
    )

    # ── Acceptance 4: Online Schema Evolution v1.0 -> v1.1 -> Query -> Rollback v1.0 ──
    prov_src = provision_stormwater_source()
    disc = discover_and_generate_v11()
    val_rep = validate_and_approve_v11()
    record(
        "4a. Provision hydro.stormwater_drain_nodes + Discover + Ontop Validate & pyshacl",
        prov_src["rows_seeded"] >= 6
        and len(disc["discovered_columns"]) >= 10
        and val_rep["passed"]
        and val_rep["ontop_validate"]["passed"]
        and val_rep["pyshacl_samples"]["passed"],
        {
            "rows_seeded": prov_src["rows_seeded"],
            "discovered_columns": len(disc["discovered_columns"]),
            "ontop_validate_passed": val_rep["ontop_validate"]["passed"],
            "pyshacl_samples_passed": val_rep["pyshacl_samples"]["passed"],
        },
    )

    sw_v11 = switch_ontop_semantic_version("v1.1", mode="apply", actor="cli:verify-evolve")
    q5 = execute_geosparql_query(PRESET_BY_ID["stormwater_v11_coupled"].sparql, query_id="stormwater_v11_coupled")
    record(
        "4b. Hot-Swap v1.1 & GeoSPARQL Query s4watr:StormwaterDrain with PostGIS ST_Distance*",
        sw_v11["active_version"] == "v1.1"
        and q5["row_count"] >= 6
        and any(fn.startswith("ST_DISTANCE") for fn in q5["postgis_functions"]),
        {
            "active_version": sw_v11["active_version"],
            "drain_rows": q5["row_count"],
            "postgis_functions": q5["postgis_functions"],
            "sample_drain": q5["rows"][0] if q5["rows"] else None,
        },
    )

    sw_v10 = switch_ontop_semantic_version("v1.0", mode="rollback", actor="cli:verify-evolve-rb")
    q1_post_rb = execute_geosparql_query(
        PRESET_BY_ID["leak_affected_facilities"].sparql, query_id="leak_affected_facilities"
    )
    chain_final = verify_prov_hash_chain()
    record(
        "4c. Rollback v1.1 -> v1.0 Cleanly Restores Base VKG & Hash Chain Intact",
        sw_v10["active_version"] == "v1.0"
        and q1_post_rb["row_count"] > 0
        and any(fn.startswith("ST_DISTANCE") for fn in q1_post_rb["postgis_functions"])
        and chain_final["valid"],
        {
            "active_version": sw_v10["active_version"],
            "q1_rows": q1_post_rb["row_count"],
            "prov_chain_valid": chain_final["valid"],
            "prov_chain_length": chain_final["length"],
        },
    )

    # ── Acceptance 4d: Consecutive double POST /api/demo/reset preserves audit & PROV-O hash chain ──
    if check_web:
        r_rst1 = httpx.post(
            f"http://127.0.0.1:{API_PORT}/api/demo/reset",
            json={"target_version": "v1.0", "actor": "cli:verify-demo-reset-1"},
            timeout=30.0,
        )
        r_rst2 = httpx.post(
            f"http://127.0.0.1:{API_PORT}/api/demo/reset",
            json={"target_version": "v1.0", "actor": "cli:verify-demo-reset-2"},
            timeout=30.0,
        )
        rst1_ok = r_rst1.status_code == 200
        rst2_ok = r_rst2.status_code == 200
        rst1 = r_rst1.json() if rst1_ok else {}
        rst2 = r_rst2.json() if rst2_ok else {}
    else:
        from backend.main import api_demo_reset
        from backend.schemas import DemoResetRequest

        rst1 = api_demo_reset(DemoResetRequest(target_version="v1.0", actor="cli:verify-demo-reset-1"))
        rst2 = api_demo_reset(DemoResetRequest(target_version="v1.0", actor="cli:verify-demo-reset-2"))
        rst1_ok = True
        rst2_ok = True

    chain_after_double_reset = verify_prov_hash_chain()
    record(
        "4d. Double POST /api/demo/reset Idempotent & Preserves Audit + PROV-O Hash Chain",
        rst1_ok
        and rst2_ok
        and rst1.get("ok") is True
        and rst2.get("ok") is True
        and rst1.get("active_version") == "v1.0"
        and rst2.get("active_version") == "v1.0"
        and rst2.get("switched_version") is False
        and rst2.get("ontop_probe", {}).get("ready") is True
        and rst2.get("snapshot", {}).get("kpis", {}).get("total_leak_flow_lps") == 0.0
        and rst2.get("snapshot", {}).get("kpis", {}).get("closed_valves_count") == 0
        and rst1.get("audit_chain", {}).get("valid") is True
        and rst2.get("audit_chain", {}).get("valid") is True
        and chain_after_double_reset["valid"]
        and rst2.get("audit_chain", {}).get("length", 0) >= rst1.get("audit_chain", {}).get("length", 0)
        and chain_after_double_reset["length"] >= chain_final["length"],
        {
            "reset1_latency_ms": rst1.get("latency_ms"),
            "reset2_latency_ms": rst2.get("latency_ms"),
            "active_version": rst2.get("active_version"),
            "ontop_probe_ready": rst2.get("ontop_probe", {}).get("ready"),
            "leak_after_reset": rst2.get("snapshot", {}).get("kpis", {}).get("total_leak_flow_lps"),
            "prov_chain_before": chain_final["length"],
            "prov_chain_after_double_reset": chain_after_double_reset["length"],
            "prov_chain_valid": chain_after_double_reset["valid"],
        },
    )

    # Restore clean demonstrable state: v1.0 with active P-21 burst ready for 3-act walkthrough
    seed_database(preserve_semantic_version=False)
    inject_burst(pipe_id="P-21", leak_emitter=0.04, actor="cli:verify-restore")

    # ── Acceptance 5: Optional live HTTP checks for FastAPI & Web Frontend ──
    if check_web:
        r_api = httpx.get(f"http://127.0.0.1:{API_PORT}/api/health", timeout=5.0)
        r_snap = httpx.get(f"http://127.0.0.1:{API_PORT}/api/snapshot", timeout=5.0)
        r_web = httpx.get(f"http://127.0.0.1:{WEB_PORT}/", timeout=5.0)
        r_proxy = httpx.get(f"http://127.0.0.1:{WEB_PORT}/api/health", timeout=5.0)
        record(
            "5. Live Backend (19301) & Web Frontend + Proxy (19300) Healthy",
            r_api.status_code == 200
            and r_api.json().get("ok") is True
            and r_snap.status_code == 200
            and r_web.status_code == 200
            and r_proxy.status_code == 200
            and r_proxy.json().get("ok") is True,
            {
                "api_health": r_api.status_code,
                "snapshot_pipes": len(r_snap.json().get("pipes", [])),
                "web_status": r_web.status_code,
                "web_api_proxy_ok": r_proxy.json().get("ok"),
            },
        )

    report["all_passed"] = True
    typer.echo(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    app()
