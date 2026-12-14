#!/usr/bin/env python3
"""Single-entry CLI for Smart Factory AAS Predictive Maintenance VKG + Dynamic Ontology Demo.

Subcommands:
    up               Prepare JDBC driver, start Postgres+Ontop, seed BaSyx AAS data, start API & Web
    down             Stop API & Web processes and tear down vkg-demo-factory compose stack
    seed             Generate/parse Eclipse BaSyx AAS v3 samples and seed PostgreSQL
    inject           Inject Act 2 bearing degradation shock or Act 3 energy/carbon table
    evolve-apply     Hot-swap Ontop container to whitelisted immutable semantic version (e.g. v1.1)
    evolve-rollback  Roll back Ontop container to immutable semantic version (e.g. v1.0)
    evolve           Alias accepting `evolve apply --version ...` or `evolve rollback --version ...`
    status           Display live health of Postgres, Ontop, Backend API, and Web UI
    verify           Run full end-to-end automated acceptance suite (all 5 gates)
"""

from __future__ import annotations

import argparse
import os
import signal
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import httpx
from loguru import logger

# Ensure `demos/factory` is on sys.path even when invoked from repo root
DEMO_ROOT = Path(__file__).resolve().parent
if str(DEMO_ROOT) not in sys.path:
    sys.path.insert(0, str(DEMO_ROOT))

from backend.aas_seed import inject_bearing_shock, parse_aasx_samples, seed_database
from backend.config import (
    ACTIVE_VERSION_FILE,
    ALLOWED_SEMANTIC_VERSIONS,
    API_HOST,
    API_PORT,
    COMPOSE_FILE,
    COMPOSE_PROJECT,
    JDBC_DIR,
    JDBC_JAR_PATH,
    JDBC_JAR_URL,
    ONTOP_BASE_URL,
    ONTOP_REFORMULATE_URL,
    ONTOP_SPARQL_URL,
    PG_PORT,
    RUNTIME_DIR,
    SEMANTIC_DIR,
    WEB_DIR,
    WEB_HOST,
    WEB_PORT,
)
from backend.db import check_db_ready, get_ro_conn, get_rw_conn
from backend.vkg import check_ontop_ready, get_active_semantic_version

BACKEND_PID_FILE = RUNTIME_DIR / "backend.pid"
WEB_PID_FILE = RUNTIME_DIR / "web.pid"
BACKEND_LOG_FILE = RUNTIME_DIR / "backend.log"
WEB_LOG_FILE = RUNTIME_DIR / "web.log"


# ─── Infrastructure Helpers ───────────────────────────────────────────────────


def ensure_jdbc_driver() -> Path:
    """Download pinned PostgreSQL JDBC driver (`postgresql-42.7.5.jar`) into `.runtime/jdbc/`."""
    JDBC_DIR.mkdir(parents=True, exist_ok=True)
    if JDBC_JAR_PATH.exists() and JDBC_JAR_PATH.stat().st_size > 500_000:
        logger.info("PostgreSQL JDBC driver ready: {}", JDBC_JAR_PATH)
        return JDBC_JAR_PATH

    logger.info("Downloading pinned JDBC driver from {}", JDBC_JAR_URL)
    tmp_path = JDBC_JAR_PATH.with_suffix(".jar.tmp")
    with httpx.Client(timeout=60.0, follow_redirects=True) as client:
        with client.stream("GET", JDBC_JAR_URL) as resp:
            resp.raise_for_status()
            with tmp_path.open("wb") as fh:
                for chunk in resp.iter_bytes(chunk_size=65536):
                    fh.write(chunk)
    tmp_path.replace(JDBC_JAR_PATH)
    logger.success("Downloaded {} ({} bytes)", JDBC_JAR_PATH.name, JDBC_JAR_PATH.stat().st_size)
    return JDBC_JAR_PATH


def compose_cmd(args: list[str], semantic_version: str = "v1.0") -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    env["SEMANTIC_VERSION"] = semantic_version
    cmd = [
        "docker",
        "compose",
        "-p",
        COMPOSE_PROJECT,
        "-f",
        str(COMPOSE_FILE),
        *args,
    ]
    logger.debug("Running: SEMANTIC_VERSION={} {}", semantic_version, " ".join(cmd))
    return subprocess.run(cmd, cwd=str(DEMO_ROOT), env=env, capture_output=True, text=True)


def wait_for_postgres(timeout_s: int = 60) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        if check_db_ready():
            logger.success("PostgreSQL 16 ready on 127.0.0.1:{}", PG_PORT)
            return
        time.sleep(1.0)
    raise TimeoutError(f"PostgreSQL on 127.0.0.1:{PG_PORT} did not become ready within {timeout_s}s")


def wait_for_ontop(timeout_s: int = 75, expected_version: str | None = None) -> None:
    deadline = time.monotonic() + timeout_s
    last_err = "not checked"
    while time.monotonic() < deadline:
        ok, detail = check_ontop_ready()
        if ok:
            if expected_version == "v1.1":
                probe_v11 = (
                    "PREFIX aas: <https://admin-shell.io/aas/3/0/> "
                    "PREFIX fact: <https://vkg-demo.industrial/factory#> "
                    "SELECT ?cf ?kw WHERE { ?cf a aas:CarbonFootprintSubmodel ; fact:livePowerKw ?kw . } LIMIT 1"
                )
                try:
                    with httpx.Client(timeout=5.0, trust_env=False) as client:
                        r1 = client.get(ONTOP_REFORMULATE_URL, params={"query": probe_v11})
                        r2 = client.post(
                            ONTOP_SPARQL_URL,
                            data={"query": probe_v11},
                            headers={"Accept": "application/sparql-results+json"},
                        )
                        if (
                            r1.status_code == 200
                            and "energy_carbon_meters" in r1.text.lower()
                            and r2.status_code == 200
                        ):
                            logger.success("Ontop 5.2.1 ready on {} (verified v1.1 CarbonFootprintSubmodel)", ONTOP_BASE_URL)
                            return
                        last_err = f"v1.1 probe reformulate={r1.status_code} sparql={r2.status_code}"
                except Exception as exc:
                    last_err = str(exc)
            else:
                logger.success("Ontop 5.2.1 ready on {} (SPARQL + /ontop/reformulate verified)", ONTOP_BASE_URL)
                return
        else:
            last_err = detail
        time.sleep(1.5)
    raise TimeoutError(f"Ontop 5.2.1 readiness probe failed after {timeout_s}s: {last_err}")


def _pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _stop_pid_file(pid_file: Path, label: str) -> None:
    if not pid_file.exists():
        return
    try:
        pid = int(pid_file.read_text(encoding="utf-8").strip())
    except ValueError:
        pid_file.unlink(missing_ok=True)
        return
    if _pid_alive(pid):
        logger.info("Stopping {} (pid={})", label, pid)
        try:
            os.killpg(os.getpgid(pid), signal.SIGTERM)
        except Exception:
            try:
                os.kill(pid, signal.SIGTERM)
            except OSError:
                pass
        for _ in range(20):
            if not _pid_alive(pid):
                break
            time.sleep(0.25)
        if _pid_alive(pid):
            try:
                os.killpg(os.getpgid(pid), signal.SIGKILL)
            except Exception:
                pass
    pid_file.unlink(missing_ok=True)


def _http_ok(url: str, timeout: float = 3.0) -> bool:
    try:
        with httpx.Client(timeout=timeout, trust_env=False) as client:
            r = client.get(url)
            return r.status_code == 200
    except Exception:
        return False


def start_backend_process() -> None:
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    if _http_ok(f"http://127.0.0.1:{API_PORT}/api/health"):
        logger.info("FastAPI backend already running on http://{}:{}", API_HOST, API_PORT)
        return

    _stop_pid_file(BACKEND_PID_FILE, "FastAPI backend")
    log_fh = BACKEND_LOG_FILE.open("ab")
    cmd = [
        sys.executable,
        "-m",
        "uvicorn",
        "backend.main:app",
        "--host",
        API_HOST,
        "--port",
        str(API_PORT),
    ]
    proc = subprocess.Popen(
        cmd,
        cwd=str(DEMO_ROOT),
        stdout=log_fh,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    BACKEND_PID_FILE.write_text(str(proc.pid), encoding="utf-8")

    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        if _http_ok(f"http://127.0.0.1:{API_PORT}/api/health"):
            logger.success("FastAPI backend ready on http://{}:{} (pid={})", API_HOST, API_PORT, proc.pid)
            return
        time.sleep(0.5)
    raise TimeoutError(f"FastAPI backend failed to start on port {API_PORT}; check {BACKEND_LOG_FILE}")


def start_web_process() -> None:
    if not (WEB_DIR / "package.json").exists():
        logger.warning("Web frontend directory {} not yet initialized; skipping web startup", WEB_DIR)
        return
    if _http_ok(f"http://127.0.0.1:{WEB_PORT}/"):
        logger.info("Web frontend already running on http://{}:{}", WEB_HOST, WEB_PORT)
        return

    _stop_pid_file(WEB_PID_FILE, "Web frontend")
    log_fh = WEB_LOG_FILE.open("ab")
    cmd = [
        "npm",
        "run",
        "dev",
        "--",
        "--host",
        WEB_HOST,
        "--port",
        str(WEB_PORT),
        "--strictPort",
    ]
    proc = subprocess.Popen(
        cmd,
        cwd=str(WEB_DIR),
        stdout=log_fh,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    WEB_PID_FILE.write_text(str(proc.pid), encoding="utf-8")

    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if _http_ok(f"http://127.0.0.1:{WEB_PORT}/"):
            logger.success("Web frontend ready on http://{}:{} (pid={})", WEB_HOST, WEB_PORT, proc.pid)
            return
        time.sleep(0.5)
    raise TimeoutError(f"Web frontend failed to start on port {WEB_PORT}; check {WEB_LOG_FILE}")


def _db_asset_count() -> int:
    with get_ro_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS cnt FROM aas.asset_shells")
            return int(cur.fetchone()["cnt"])


# ─── Subcommand Handlers ──────────────────────────────────────────────────────


def cmd_up(args: argparse.Namespace) -> int:
    ensure_jdbc_driver()
    version = args.version or (
        ACTIVE_VERSION_FILE.read_text(encoding="utf-8").strip()
        if ACTIVE_VERSION_FILE.exists()
        else "v1.0"
    )
    if version not in ALLOWED_SEMANTIC_VERSIONS or not (SEMANTIC_DIR / version / "mapping.ttl").exists():
        version = "v1.0"

    res = compose_cmd(["up", "-d"], semantic_version=version)
    if res.returncode != 0:
        logger.error("docker compose up failed:\n{}", res.stderr)
        return 1

    wait_for_postgres()
    if _db_asset_count() == 0 or args.reseed:
        seed_database(regenerate_aas=False)
    wait_for_ontop(expected_version=version if version == "v1.1" else None)

    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    ACTIVE_VERSION_FILE.write_text(version, encoding="utf-8")

    if not args.infra_only:
        start_backend_process()
        start_web_process()

    logger.success(
        "Smart Factory VKG Demo UP! Web=http://127.0.0.1:{} API=http://127.0.0.1:{} Ontop={} PG=127.0.0.1:{}",
        WEB_PORT,
        API_PORT,
        ONTOP_BASE_URL,
        PG_PORT,
    )
    return 0


def cmd_down(args: argparse.Namespace) -> int:
    _stop_pid_file(WEB_PID_FILE, "Web frontend")
    _stop_pid_file(BACKEND_PID_FILE, "FastAPI backend")
    down_args = ["down"]
    if args.volumes:
        down_args.append("-v")
    res = compose_cmd(down_args)
    if res.returncode != 0:
        logger.error("docker compose down failed:\n{}", res.stderr)
        return 1
    logger.success("Stopped vkg-demo-factory cleanly.")
    return 0


def cmd_seed(args: argparse.Namespace) -> int:
    wait_for_postgres(timeout_s=15)
    summary = seed_database(regenerate_aas=args.regenerate)
    print(summary)
    return 0


def cmd_inject(args: argparse.Namespace) -> int:
    if args.kind == "shock":
        res = inject_bearing_shock(args.asset_id)
        print(res)
        return 0
    if args.kind == "energy-carbon":
        from backend.evolution import inject_energy_carbon_source

        res = inject_energy_carbon_source()
        print(res)
        return 0
    logger.error("Unknown inject kind: {}", args.kind)
    return 1


def _switch_semantic_version(version: str, mode_label: str) -> int:
    if version not in ALLOWED_SEMANTIC_VERSIONS:
        logger.error("Rejected non-whitelisted semantic version: {}", version)
        return 2
    target_dir = SEMANTIC_DIR / version
    for required in ("ontology.ttl", "mapping.ttl", "shapes.ttl", "ontop.properties"):
        if not (target_dir / required).exists():
            logger.error("Missing required file {} in {}", required, target_dir)
            return 2

    prev_version = get_active_semantic_version()
    ensure_jdbc_driver()
    logger.info(
        "[{}] Recreating ONLY Ontop container of {} with immutable mount semantic/{}:ro",
        mode_label,
        COMPOSE_PROJECT,
        version,
    )
    res = compose_cmd(["up", "-d", "--force-recreate", "--no-deps", "ontop"], semantic_version=version)
    if res.returncode != 0:
        logger.error("Ontop container recreation failed:\n{}", res.stderr)
        return 1

    try:
        wait_for_ontop(timeout_s=75, expected_version=version)
    except Exception as exc:
        logger.error("Readiness probe FAILED for {}: {} — rolling back to {}", version, exc, prev_version)
        if prev_version != version:
            compose_cmd(["up", "-d", "--force-recreate", "--no-deps", "ontop"], semantic_version=prev_version)
            wait_for_ontop(timeout_s=60)
        return 1

    # Flip active registry ONLY after readiness probe succeeds
    with get_rw_conn(autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE audit.semantic_versions
                SET status = 'INACTIVE'
                WHERE status = 'ACTIVE' AND version_id <> %s
                """,
                (version,),
            )
            cur.execute(
                """
                UPDATE audit.semantic_versions
                SET status = 'ACTIVE', activated_at = NOW()
                WHERE version_id = %s
                """,
                (version,),
            )
        conn.commit()

    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    ACTIVE_VERSION_FILE.write_text(version, encoding="utf-8")
    logger.success("[{}] Semantic version switched cleanly: {} -> {}", mode_label, prev_version, version)
    print(f"ACTIVE_SEMANTIC_VERSION={version}")
    return 0


def cmd_evolve_apply(args: argparse.Namespace) -> int:
    return _switch_semantic_version(args.version, "EVOLVE-APPLY")


def cmd_evolve_rollback(args: argparse.Namespace) -> int:
    return _switch_semantic_version(args.version, "EVOLVE-ROLLBACK")


def cmd_status(_args: argparse.Namespace) -> int:
    db_ok = check_db_ready()
    ontop_ok, ontop_msg = check_ontop_ready()
    api_ok = _http_ok(f"http://127.0.0.1:{API_PORT}/api/health")
    web_ok = _http_ok(f"http://127.0.0.1:{WEB_PORT}/")
    ver = get_active_semantic_version() if db_ok else "unknown"
    assets = _db_asset_count() if db_ok else 0

    print("=== Smart Factory VKG Demo Status ===")
    print(f"  Compose Project  : {COMPOSE_PROJECT}")
    print(f"  PostgreSQL 16    : {'UP' if db_ok else 'DOWN'} (127.0.0.1:{PG_PORT}, assets={assets})")
    print(f"  Ontop 5.2.1      : {'UP' if ontop_ok else 'DOWN'} ({ONTOP_BASE_URL}, detail={ontop_msg})")
    print(f"  Semantic Version : {ver}")
    print(f"  FastAPI Backend  : {'UP' if api_ok else 'DOWN'} (http://127.0.0.1:{API_PORT})")
    print(f"  Web Frontend     : {'UP' if web_ok else 'DOWN'} (http://127.0.0.1:{WEB_PORT})")
    return 0 if (db_ok and ontop_ok) else 1


def cmd_verify(_args: argparse.Namespace) -> int:
    """Automated end-to-end verification across all 5 acceptance gates."""
    api = f"http://127.0.0.1:{API_PORT}"
    logger.info("=== Starting End-to-End Verification for demo-factory ===")

    with httpx.Client(base_url=api, timeout=90.0, trust_env=False) as client:
        # Ensure clean v1.0 baseline first
        if get_active_semantic_version() != "v1.0":
            rc = _switch_semantic_version("v1.0", "VERIFY-RESET")
            assert rc == 0, "Failed to reset semantic version to v1.0"
        r = client.post("/api/scenarios/reset")
        assert r.status_code == 200, f"Reset failed: {r.text}"

        # ── GATE 1: BaSyx AAS parsing + Real Cross-Schema VKG SPARQL + Ontop SQL Reformulate ──
        logger.info("[Gate 1/5] Verifying BaSyx AAS parsing + Cross-Schema VKG SPARQL + Ontop SQL reformulation...")
        parsed = parse_aasx_samples()
        assert len(parsed) == 6, f"Expected 6 AAS shells parsed from .aasx, got {len(parsed)}"
        presets = client.get("/api/vkg/presets").json()["presets"]
        for preset in presets:
            if preset["requires_version"] != "v1.0":
                continue
            qr = client.post("/api/vkg/query", json={"sparql": preset["sparql"]})
            assert qr.status_code == 200, f"Preset {preset['id']} failed: {qr.text}"
            qdata = qr.json()
            assert "SELECT" in qdata["rewritten_sql"].upper(), f"No SQL reformulation for {preset['id']}"
            assert qdata["row_count"] >= 1, f"Preset {preset['id']} returned 0 rows"
            assert len(qdata["involved_schemas"]) >= 2, f"Expected multi-schema SQL for {preset['id']}, got {qdata['involved_schemas']}"
            logger.success(
                "  Preset {} OK: rows={} schemas={} reformulate={}ms sparql={}ms",
                preset["id"],
                qdata["row_count"],
                qdata["involved_schemas"],
                qdata["reformulate_ms"],
                qdata["sparql_ms"],
            )

        # ── GATE 2: Bearing Shock + SHACL Violation Blocking (DB Unchanged) ──
        logger.info("[Gate 2/5] Injecting CNC-02 bearing shock and testing SHACL Guardrail Violation blocking...")
        shock = client.post("/api/scenarios/inject-shock", json={"asset_id": "CNC-02"}).json()
        assert shock["rul_hours"] < 18.0 and shock["spindle_vib_rms_mms"] > 8.0, f"Shock failed: {shock}"

        ov_before = client.get("/api/overview").json()
        cnc_before = next(a for a in ov_before["assets"] if a["asset_id"] == "CNC-02")
        brg_before = next(p for p in ov_before["spare_parts"] if p["part_sku"] == "BRG-7014C-P4")

        # Attempt reckless maintenance: blocking urgent order + uncertified TECH-03 + zero-stock SEAL-VITON-90
        bad_resp = client.post(
            "/api/actions/schedule-maintenance",
            json={
                "asset_id": "CNC-02",
                "technician_id": "TECH-03",
                "part_sku": "SEAL-VITON-90",
                "part_qty": 1,
                "window_start_h": 1.0,
                "window_duration_h": 6.0,
            },
        )
        assert bad_resp.status_code == 422, f"Expected 422 SHACL block, got {bad_resp.status_code}"
        bad_data = bad_resp.json()
        assert bad_data["blocked_by_shacl"] is True and len(bad_data["violations"]) >= 3, f"Expected >=3 SHACL violations: {bad_data}"

        # Confirm DB strictly unchanged after rollback
        ov_after_bad = client.get("/api/overview").json()
        cnc_after_bad = next(a for a in ov_after_bad["assets"] if a["asset_id"] == "CNC-02")
        brg_after_bad = next(p for p in ov_after_bad["spare_parts"] if p["part_sku"] == "BRG-7014C-P4")
        assert cnc_after_bad["status"] == cnc_before["status"]
        assert brg_after_bad["reserved_qty"] == brg_before["reserved_qty"]
        assert len(ov_after_bad["work_orders"]) == 0
        logger.success("  SHACL blocked {} violations and rolled back cleanly (DB untouched).", len(bad_data["violations"]))

        # ── GATE 3: Compliant Reroute + Maintenance Commit + PROV-O Hash Chain + One-Click Rollback ──
        logger.info("[Gate 3/5] Executing compliant reroute + maintenance + PROV-O hash chain + rollback...")
        reroute = client.post(
            "/api/actions/reroute-order",
            json={"order_id": "ORD-2026-8801", "target_asset_id": "WELD-01"},
        )
        assert reroute.status_code == 200, f"Compliant reroute failed: {reroute.text}"
        reroute_op_id = reroute.json()["op_id"]

        maint = client.post(
            "/api/actions/schedule-maintenance",
            json={
                "asset_id": "CNC-02",
                "technician_id": "TECH-01",
                "part_sku": "BRG-7014C-P4",
                "part_qty": 1,
                "window_start_h": 2.0,
                "window_duration_h": 6.0,
            },
        )
        assert maint.status_code == 200, f"Compliant maintenance failed: {maint.text}"
        maint_op_id = maint.json()["op_id"]

        chain1 = client.get("/api/audit/verify-chain").json()
        assert chain1["valid"] is True and chain1["checked_count"] == 2, f"Invalid chain: {chain1}"

        # Roll back maintenance op first, then reroute op (LIFO verifying row_version integrity)
        rb1 = client.post(f"/api/audit/rollback/{maint_op_id}")
        assert rb1.status_code == 200, f"Rollback maint failed: {rb1.text}"
        rb2 = client.post(f"/api/audit/rollback/{reroute_op_id}")
        assert rb2.status_code == 200, f"Rollback reroute failed: {rb2.text}"

        chain2 = client.get("/api/audit/verify-chain").json()
        assert chain2["valid"] is True and chain2["checked_count"] == 4, f"Post-rollback chain invalid: {chain2}"

        ov_restored = client.get("/api/overview").json()
        ord_restored = next(o for o in ov_restored["orders"] if o["order_id"] == "ORD-2026-8801")
        brg_restored = next(p for p in ov_restored["spare_parts"] if p["part_sku"] == "BRG-7014C-P4")
        assert ord_restored["assigned_asset_id"] == "CNC-02", "Order not restored after rollback!"
        assert brg_restored["reserved_qty"] == 0, "Spare part reservation not restored after rollback!"
        assert len(ov_restored["work_orders"]) == 0, "Maintenance window not deleted on rollback!"
        logger.success("  Compliant write-back, SHA-256 PROV-O hash chain (4 entries), and rollback all VERIFIED.")

        # ── GATE 3b: Consecutive Audit-Preserving `POST /api/demo/reset` Idempotency ──
        logger.info("[Gate 3b/5] Verifying consecutive POST /api/demo/reset restores baseline while preserving audit & PROV-O chain...")
        client.post("/api/scenarios/inject-shock", json={"asset_id": "CNC-02"}).raise_for_status()
        for attempt in (1, 2):
            dr = client.post("/api/demo/reset", json={"target_version": "v1.0"})
            assert dr.status_code == 200, f"Demo reset attempt {attempt} failed: {dr.text}"
            dr_data = dr.json()
            assert dr_data["ok"] is True and dr_data["ontop_ready"] is True
            assert dr_data["active_version"] == "v1.0"
            assert dr_data["audit_chain"]["valid"] is True and dr_data["audit_chain"]["checked_count"] == 4, (
                f"Audit chain lost or corrupted on reset #{attempt}: {dr_data['audit_chain']}"
            )
            cnc_reset = next(a for a in dr_data["overview"]["assets"] if a["asset_id"] == "CNC-02")
            assert cnc_reset["shock_active"] is False and cnc_reset["rul_hours"] > 40.0, (
                f"CNC-02 not restored to baseline on reset #{attempt}: {cnc_reset}"
            )
            ops_after = client.get("/api/audit/operations").json()
            assert len(ops_after["operations"]) == 4 and ops_after["chain"]["valid"] is True
        logger.success("  Consecutive POST /api/demo/reset (2x) VERIFIED: baseline restored & 4-entry PROV-O audit chain intact!")

        # ── GATE 4: Online Schema Evolution (Inject -> Discover -> Validate -> Apply v1.1 -> Query -> Rollback v1.0) ──
        logger.info("[Gate 4/5] Verifying Online Schema Evolution (aas_ext.energy_carbon_meters -> v1.1 -> rollback v1.0)...")
        inj = client.post("/api/evolution/inject-source")
        assert inj.status_code == 200 and inj.json()["rows_upserted"] == 6, f"Inject source failed: {inj.text}"

        disc = client.post("/api/evolution/discover")
        assert disc.status_code == 200, f"Discover failed: {disc.text}"
        disc_data = disc.json()
        assert len(disc_data["discovered_columns"]) == 8, f"Unexpected columns: {disc_data['discovered_columns']}"
        assert "CarbonFootprintSubmodel" in disc_data["diffs"]["ontology.ttl"]

        val = client.post("/api/evolution/validate")
        assert val.status_code == 200, f"Validate failed: {val.text}"
        val_data = val.json()
        assert val_data["ok"] is True, f"v1.1 validation failed: {val_data}"
        assert val_data["ontop_validate"]["passed"] is True
        assert val_data["pyshacl_validate"]["passed"] is True

        ap = client.post("/api/evolution/apply", json={"version": "v1.1"})
        assert ap.status_code == 200 and ap.json()["active_version"] == "v1.1", f"Apply v1.1 failed: {ap.text}"

        # Query v1.1 CarbonFootprintSubmodel via real Ontop!
        q5 = next(p for p in presets if p["id"] == "q5_v11_carbon_footprint")
        q5_resp = client.post("/api/vkg/query", json={"sparql": q5["sparql"]})
        assert q5_resp.status_code == 200, f"v1.1 query failed: {q5_resp.text}"
        q5_data = q5_resp.json()
        assert q5_data["row_count"] == 6, f"Expected 6 CarbonFootprintSubmodel rows, got {q5_data['row_count']}"
        assert "energy_carbon_meters" in q5_data["rewritten_sql"].lower()
        logger.success("  v1.1 live query returned {} CarbonFootprintSubmodel entities with real SQL rewrite!", q5_data["row_count"])

        # Rollback back to v1.0
        rb_ver = client.post("/api/evolution/rollback", json={"version": "v1.0"})
        assert rb_ver.status_code == 200 and rb_ver.json()["active_version"] == "v1.0", f"Rollback v1.0 failed: {rb_ver.text}"
        logger.success("  Evolution rollback to v1.0 verified cleanly.")

        # ── GATE 5: Frontend & Backend Health Checks ──
        logger.info("[Gate 5/5] Verifying Web Frontend (127.0.0.1) & Backend Health...")
        h = client.get("/api/health").json()
        assert h["status"] == "ok" and h["postgres_ready"] and h["ontop_ready"], f"Unhealthy API: {h}"

        for url in (
            f"http://127.0.0.1:{WEB_PORT}/",
            f"http://127.0.0.1:{WEB_PORT}/api/health",
        ):
            with httpx.Client(timeout=8.0, trust_env=False) as direct:
                r_web = direct.get(url)
            assert r_web.status_code == 200, f"Endpoint {url} returned HTTP {r_web.status_code}"
        logger.success("  Frontend (127.0.0.1) and Vite /api proxy VERIFIED.")

        # Restore clean demo-ready v1.0 state
        client.post("/api/scenarios/reset")

    logger.success("ALL 5 END-TO-END ACCEPTANCE GATES PASSED!")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="cli.py",
        description="Smart Factory AAS Predictive Maintenance VKG + Dynamic Ontology CLI",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_up = sub.add_parser("up", help="Start PostgreSQL, Ontop, FastAPI backend, and Web UI")
    p_up.add_argument("--version", choices=ALLOWED_SEMANTIC_VERSIONS, default=None)
    p_up.add_argument("--infra-only", action="store_true", help="Start only Docker Postgres + Ontop")
    p_up.add_argument("--reseed", action="store_true", help="Force re-seed DB from BaSyx AAS samples")
    p_up.set_defaults(func=cmd_up)

    p_down = sub.add_parser("down", help="Stop Web, API, and vkg-demo-factory containers")
    p_down.add_argument("--volumes", action="store_true", help="Also remove named Postgres volume")
    p_down.set_defaults(func=cmd_down)

    p_seed = sub.add_parser("seed", help="Seed PostgreSQL from Eclipse BaSyx AAS v3 files")
    p_seed.add_argument("--regenerate", action="store_true", help="Regenerate .aasx/.aas.json before seeding")
    p_seed.set_defaults(func=cmd_seed)

    p_inj = sub.add_parser("inject", help="Inject Act 2 bearing shock or Act 3 energy/carbon table")
    p_inj.add_argument("--kind", choices=("shock", "energy-carbon"), default="shock")
    p_inj.add_argument("--asset-id", default="CNC-02")
    p_inj.set_defaults(func=cmd_inject)

    p_ea = sub.add_parser("evolve-apply", help="Hot-swap Ontop to whitelisted semantic version")
    p_ea.add_argument("--version", choices=ALLOWED_SEMANTIC_VERSIONS, default="v1.1")
    p_ea.set_defaults(func=cmd_evolve_apply)

    p_er = sub.add_parser("evolve-rollback", help="Roll back Ontop to whitelisted semantic version")
    p_er.add_argument("--version", choices=ALLOWED_SEMANTIC_VERSIONS, default="v1.0")
    p_er.set_defaults(func=cmd_evolve_rollback)

    p_ev = sub.add_parser("evolve", help="Alias for `evolve apply` / `evolve rollback`")
    ev_sub = p_ev.add_subparsers(dest="ev_action", required=True)
    p_ev_a = ev_sub.add_parser("apply")
    p_ev_a.add_argument("--version", choices=ALLOWED_SEMANTIC_VERSIONS, default="v1.1")
    p_ev_a.set_defaults(func=cmd_evolve_apply)
    p_ev_r = ev_sub.add_parser("rollback")
    p_ev_r.add_argument("--version", choices=ALLOWED_SEMANTIC_VERSIONS, default="v1.0")
    p_ev_r.set_defaults(func=cmd_evolve_rollback)

    p_st = sub.add_parser("status", help="Show live status of all demo-factory services")
    p_st.set_defaults(func=cmd_status)

    p_vf = sub.add_parser("verify", help="Run full 5-gate automated E2E verification")
    p_vf.set_defaults(func=cmd_verify)

    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
