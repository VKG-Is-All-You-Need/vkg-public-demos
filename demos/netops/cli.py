#!/usr/bin/env python3
"""Single parameterized CLI entrypoint for demo-netops.

Commands:
  up                Start postgres + ontop (+ backend & web unless --infra-only)
  down              Stop web, backend, and vkg-demo-netops docker compose services
  seed              Deterministically reset and seed cmdb/telemetry/itsm/audit schemas
  inject            Inject Act 1 fault (Spine-01 optical attenuation + 24 cascade alarms)
  evolve-apply      Recreate only Ontop with read-only candidate semantic version
  evolve-rollback   Roll Ontop back to an immutable semantic version (e.g. v1.0)
  evolve            Subcommand alias: `evolve apply --version ...` / `evolve rollback --version ...`
  validate-semantic Run Ontop native `validate` on a semantic version directory
  status            Report status of containers, active semantic version, backend, and web
  verify            Run full automated end-to-end verification suite
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any

import httpx
from loguru import logger

# Ensure demos/netops is on sys.path regardless of invocation cwd
BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from backend.config import (
    ALLOWED_SEMANTIC_VERSIONS,
    BACKEND_BASE_URL,
    BACKEND_HOST,
    BACKEND_PORT,
    COMPOSE_FILE,
    COMPOSE_PROJECT,
    JDBC_DIR,
    JDBC_FILENAME,
    JDBC_URL,
    ONTOP_BASE_URL,
    RUNTIME_DIR,
    WEB_DIR,
    WEB_HOST,
    WEB_PORT,
    get_active_semantic_version,
    semantic_version_dir,
    set_active_semantic_version,
)
from backend.db import get_rw_conn, register_semantic_version_record
from backend.ontop_client import execute_vkg_query, probe_ontop_ready
from backend.simulator import inject_fault, seed_database

BACKEND_PID_FILE = RUNTIME_DIR / "backend.pid"
WEB_PID_FILE = RUNTIME_DIR / "web.pid"
BACKEND_LOG_FILE = RUNTIME_DIR / "backend.log"
WEB_LOG_FILE = RUNTIME_DIR / "web.log"


def configure_logging() -> None:
    logger.remove()
    logger.add(
        sys.stderr,
        format="<green>{time:HH:mm:ss}</green> | <level>{level:<7}</level> | {message}",
        level="INFO",
    )


def ensure_jdbc_driver() -> Path:
    """Download and cache fixed PostgreSQL JDBC driver into .runtime/jdbc/."""
    JDBC_DIR.mkdir(parents=True, exist_ok=True)
    jar_path = JDBC_DIR / JDBC_FILENAME
    if jar_path.exists() and jar_path.stat().st_size > 500_000:
        logger.info("JDBC driver cached: {}", jar_path)
        return jar_path

    tmp_path = jar_path.with_suffix(".jar.tmp")
    logger.info("Downloading PostgreSQL JDBC driver {} -> {}", JDBC_URL, jar_path)
    urllib.request.urlretrieve(JDBC_URL, tmp_path)
    size = tmp_path.stat().st_size
    if size < 500_000:
        tmp_path.unlink(missing_ok=True)
        raise RuntimeError(f"Downloaded JDBC jar looks truncated ({size} bytes)")
    tmp_path.replace(jar_path)
    logger.info("Cached PostgreSQL JDBC driver ({} bytes)", size)
    return jar_path


def run_compose(
    args: list[str],
    *,
    semantic_version: str | None = None,
    check: bool = True,
) -> subprocess.CompletedProcess[str]:
    """Execute docker compose strictly scoped to vkg-demo-netops."""
    env = os.environ.copy()
    env["NETOPS_SEMANTIC_VERSION"] = semantic_version or get_active_semantic_version()
    cmd = [
        "docker",
        "compose",
        "-p",
        COMPOSE_PROJECT,
        "-f",
        str(COMPOSE_FILE),
        *args,
    ]
    logger.info("Running: {}", " ".join(cmd))
    return subprocess.run(cmd, cwd=BASE_DIR, env=env, text=True, capture_output=True, check=check)


def wait_for_postgres(timeout_seconds: float = 40.0) -> None:
    deadline = time.monotonic() + timeout_seconds
    last_err = ""
    while time.monotonic() < deadline:
        try:
            with get_rw_conn(autocommit=True) as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1 AS ok")
                    if cur.fetchone()["ok"] == 1:
                        return
        except Exception as exc:
            last_err = str(exc)
        time.sleep(1.0)
    raise TimeoutError(f"PostgreSQL 16 (127.0.0.1:19203) not ready in {timeout_seconds}s: {last_err}")


def is_pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def stop_pid_file(pid_file: Path, label: str) -> None:
    if not pid_file.exists():
        return
    try:
        pid = int(pid_file.read_text(encoding="utf-8").strip())
    except ValueError:
        pid_file.unlink(missing_ok=True)
        return

    if is_pid_alive(pid):
        logger.info("Stopping {} (PID {})", label, pid)
        try:
            os.killpg(os.getpgid(pid), signal.SIGTERM)
        except ProcessLookupError:
            pass
        for _ in range(20):
            if not is_pid_alive(pid):
                break
            time.sleep(0.25)
        if is_pid_alive(pid):
            try:
                os.killpg(os.getpgid(pid), signal.SIGKILL)
            except ProcessLookupError:
                pass
    pid_file.unlink(missing_ok=True)


def _local_http_get(url: str, timeout: float = 2.0) -> httpx.Response:
    with httpx.Client(timeout=timeout, trust_env=False) as client:
        return client.get(url)


def start_backend() -> None:
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    if BACKEND_PID_FILE.exists():
        try:
            old_pid = int(BACKEND_PID_FILE.read_text().strip())
            if is_pid_alive(old_pid):
                try:
                    resp = _local_http_get(f"{BACKEND_BASE_URL}/api/health", timeout=2.0)
                    if resp.status_code == 200:
                        logger.info("FastAPI backend already running (PID {})", old_pid)
                        return
                except Exception:
                    pass
                stop_pid_file(BACKEND_PID_FILE, "FastAPI backend")
        except ValueError:
            BACKEND_PID_FILE.unlink(missing_ok=True)

    log_fp = open(BACKEND_LOG_FILE, "ab")
    cmd = [
        sys.executable,
        "-m",
        "uvicorn",
        "backend.app:app",
        "--host",
        BACKEND_HOST,
        "--port",
        str(BACKEND_PORT),
    ]
    proc = subprocess.Popen(
        cmd,
        cwd=BASE_DIR,
        stdout=log_fp,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    BACKEND_PID_FILE.write_text(f"{proc.pid}\n", encoding="utf-8")

    deadline = time.monotonic() + 25.0
    while time.monotonic() < deadline:
        try:
            resp = _local_http_get(f"{BACKEND_BASE_URL}/api/health", timeout=2.0)
            if resp.status_code == 200:
                logger.info("FastAPI backend ready at http://{}:{} (PID {})", BACKEND_HOST, BACKEND_PORT, proc.pid)
                return
        except Exception:
            pass
        if proc.poll() is not None:
            raise RuntimeError(f"FastAPI backend exited early (rc={proc.returncode}); check {BACKEND_LOG_FILE}")
        time.sleep(0.5)
    raise TimeoutError(f"FastAPI backend failed to become healthy on port {BACKEND_PORT}")


def start_web(*, build_if_needed: bool = True) -> None:
    if not (WEB_DIR / "package.json").exists():
        logger.warning("Web directory not yet initialized ({}); skipping web startup", WEB_DIR)
        return
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    if WEB_PID_FILE.exists():
        try:
            old_pid = int(WEB_PID_FILE.read_text().strip())
            if is_pid_alive(old_pid):
                try:
                    resp = _local_http_get(f"http://127.0.0.1:{WEB_PORT}/", timeout=2.0)
                    if resp.status_code == 200:
                        logger.info("Web frontend already running (PID {})", old_pid)
                        return
                except Exception:
                    pass
                stop_pid_file(WEB_PID_FILE, "Web frontend")
        except ValueError:
            WEB_PID_FILE.unlink(missing_ok=True)

    if build_if_needed and not (WEB_DIR / "dist" / "index.html").exists():
        logger.info("Building web frontend bundle (npm run build)...")
        subprocess.run(["npm", "run", "build"], cwd=WEB_DIR, check=True)

    log_fp = open(WEB_LOG_FILE, "ab")
    cmd = [
        "npx",
        "vite",
        "preview",
        "--host",
        WEB_HOST,
        "--port",
        str(WEB_PORT),
        "--strictPort",
    ]
    proc = subprocess.Popen(
        cmd,
        cwd=WEB_DIR,
        stdout=log_fp,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    WEB_PID_FILE.write_text(f"{proc.pid}\n", encoding="utf-8")

    deadline = time.monotonic() + 25.0
    while time.monotonic() < deadline:
        try:
            resp = _local_http_get(f"http://127.0.0.1:{WEB_PORT}/", timeout=2.0)
            if resp.status_code == 200:
                logger.info(
                    "Web frontend ready at http://{}:{} (local: http://127.0.0.1:{}, PID {})",
                    WEB_HOST,
                    WEB_PORT,
                    WEB_PORT,
                    proc.pid,
                )
                return
        except Exception:
            pass
        if proc.poll() is not None:
            raise RuntimeError(f"Web frontend exited early (rc={proc.returncode}); check {WEB_LOG_FILE}")
        time.sleep(0.5)
    raise TimeoutError(f"Web frontend failed to become healthy on port {WEB_PORT}")


def validate_semantic_package(version: str) -> dict[str, Any]:
    """Run Ontop 5.2.1 native `ontop validate` in ephemeral container against vkg-demo-netops-net."""
    vdir = semantic_version_dir(version)
    for req_file in ("ontology.ttl", "mapping.ttl", "shapes.ttl", "ontop.properties"):
        if not (vdir / req_file).is_file():
            raise FileNotFoundError(f"Missing semantic artifact: {vdir / req_file}")

    ensure_jdbc_driver()
    cmd = [
        "docker",
        "run",
        "--rm",
        "--network",
        f"{COMPOSE_PROJECT}-net",
        "-v",
        f"{vdir}:/opt/ontop/input:ro",
        "-v",
        f"{JDBC_DIR}:/opt/ontop/jdbc:ro",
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
    logger.info("Running Ontop native validate for semantic version {}", version)
    res = subprocess.run(cmd, cwd=BASE_DIR, text=True, capture_output=True)
    ok = res.returncode == 0
    if not ok:
        logger.error("Ontop validate FAILED for {}:\nSTDOUT:\n{}\nSTDERR:\n{}", version, res.stdout, res.stderr)
    else:
        logger.info("Ontop native validate PASSED for {}", version)
    return {
        "version": version,
        "valid": ok,
        "returncode": res.returncode,
        "stdout": res.stdout.strip(),
        "stderr": res.stderr.strip(),
    }


def switch_ontop_semantic_version(version: str, *, mode: str = "apply", actor: str = "cli@netops") -> dict[str, Any]:
    """
    Safely switch ONLY the vkg-demo-netops Ontop service to read-only mount `./semantic/<version>`.
    Validates allowlist, runs Ontop native validate, recreates only `ontop`, and confirms readiness
    via bounded `/sparql` + `/ontop/reformulate` probe before persisting active state.
    """
    if version not in ALLOWED_SEMANTIC_VERSIONS:
        raise ValueError(f"Version '{version}' is not in allowed whitelist {ALLOWED_SEMANTIC_VERSIONS}")

    vdir = semantic_version_dir(version)
    if not vdir.is_dir():
        raise FileNotFoundError(f"Immutable semantic version directory does not exist: {vdir}")

    previous_version = get_active_semantic_version()
    ensure_jdbc_driver()

    val_res = validate_semantic_package(version)
    if not val_res["valid"]:
        raise RuntimeError(f"Ontop native validate failed for {version}: {val_res['stderr'] or val_res['stdout']}")

    # Recreate ONLY the ontop container in vkg-demo-netops
    proc = run_compose(
        ["up", "-d", "--force-recreate", "--no-deps", "ontop"],
        semantic_version=version,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Failed to recreate Ontop for {version}: {proc.stderr}")

    probe_sparql = (
        "PREFIX noria: <https://w3id.org/noria/ontology/> "
        "SELECT ?s WHERE { ?s a noria:RdmaGpuSlice } LIMIT 1"
        if version == "v1.1"
        else None
    )

    try:
        probe = probe_ontop_ready(timeout_seconds=50.0, probe_sparql=probe_sparql)
    except Exception as exc:
        logger.error("Readiness probe failed for {} ({}); attempting fallback to {}", version, exc, previous_version)
        if previous_version != version:
            run_compose(
                ["up", "-d", "--force-recreate", "--no-deps", "ontop"],
                semantic_version=previous_version,
                check=False,
            )
            probe_ontop_ready(timeout_seconds=45.0)
        raise

    set_active_semantic_version(version)
    with get_rw_conn() as conn:
        register_semantic_version_record(
            conn,
            version,
            status="ACTIVE",
            approved_by=actor,
            notes=f"Switched via cli.py evolve {mode} ({previous_version} -> {version})",
        )
        if mode == "rollback" and previous_version != version:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE audit.semantic_versions SET status = 'ROLLED_BACK' WHERE version_id = %s",
                    (previous_version,),
                )
            conn.commit()

    logger.info("Semantic version hot-switch complete: {} -> {} (probe attempts={})", previous_version, version, probe["attempts"])
    return {
        "mode": mode,
        "previous_version": previous_version,
        "active_version": version,
        "ontop_validate": val_res,
        "readiness_probe": probe,
    }


def cmd_up(args: argparse.Namespace) -> None:
    ensure_jdbc_driver()
    active_ver = args.version or get_active_semantic_version()
    set_active_semantic_version(active_ver)

    proc = run_compose(["up", "-d"], semantic_version=active_ver, check=False)
    if proc.returncode != 0:
        logger.error("docker compose up failed:\n{}\n{}", proc.stdout, proc.stderr)
        sys.exit(proc.returncode)

    logger.info("Waiting for PostgreSQL 16 on 127.0.0.1:19203...")
    wait_for_postgres()

    # Auto-seed if network_devices is empty
    with get_rw_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS cnt FROM cmdb.network_devices")
            cnt = cur.fetchone()["cnt"]
    if cnt == 0 or args.reseed:
        seed_database()

    logger.info("Waiting for Ontop 5.2.1 readiness probe (/sparql + /ontop/reformulate)...")
    probe = probe_ontop_ready(timeout_seconds=60.0)
    logger.info("Ontop 5.2.1 ready ({} attempts, {} ms)", probe["attempts"], probe["elapsed_ms"])

    if not args.infra_only:
        if (BASE_DIR / "backend" / "app.py").exists():
            start_backend()
        if (WEB_DIR / "package.json").exists():
            start_web(build_if_needed=not args.skip_build)


def cmd_down(args: argparse.Namespace) -> None:
    stop_pid_file(WEB_PID_FILE, "Web frontend")
    stop_pid_file(BACKEND_PID_FILE, "FastAPI backend")
    down_args = ["down"]
    if args.volumes:
        down_args.append("-v")
    proc = run_compose(down_args, check=False)
    if proc.returncode != 0:
        logger.error("docker compose down error: {}", proc.stderr)
        sys.exit(proc.returncode)
    logger.info("Stopped all demo-netops services cleanly.")


def cmd_seed(args: argparse.Namespace) -> None:
    wait_for_postgres()
    res = seed_database(drop_ai_fabric=args.drop_ai_fabric)
    print(json.dumps(res, ensure_ascii=False, indent=2))


def cmd_inject(_args: argparse.Namespace) -> None:
    wait_for_postgres()
    res = inject_fault()
    print(json.dumps(res, ensure_ascii=False, indent=2))


def cmd_evolve_apply(args: argparse.Namespace) -> None:
    res = switch_ontop_semantic_version(args.version, mode="apply", actor=args.actor)
    print(json.dumps(res, ensure_ascii=False, indent=2))


def cmd_evolve_rollback(args: argparse.Namespace) -> None:
    res = switch_ontop_semantic_version(args.version, mode="rollback", actor=args.actor)
    print(json.dumps(res, ensure_ascii=False, indent=2))


def cmd_validate_semantic(args: argparse.Namespace) -> None:
    res = validate_semantic_package(args.version)
    print(json.dumps(res, ensure_ascii=False, indent=2))
    if not res["valid"]:
        sys.exit(1)


def cmd_status(_args: argparse.Namespace) -> None:
    status: dict[str, Any] = {
        "project": COMPOSE_PROJECT,
        "active_semantic_version": get_active_semantic_version(),
        "ports": {
            "web": f"0.0.0.0:{WEB_PORT}",
            "local_url": f"http://127.0.0.1:{WEB_PORT}",
            "backend": f"0.0.0.0:{BACKEND_PORT}",
            "ontop": f"127.0.0.1:19202",
            "postgres": f"127.0.0.1:19203",
        },
        "postgres": "down",
        "ontop": "down",
        "backend": "down",
        "web": "down",
    }

    try:
        with get_rw_conn(autocommit=True) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT COUNT(*) AS devices FROM cmdb.network_devices")
                devs = cur.fetchone()["devices"]
                cur.execute("SELECT COUNT(*) AS alarms FROM telemetry.event_records WHERE status = 'ACTIVE'")
                alarms = cur.fetchone()["alarms"]
                cur.execute("SELECT COUNT(*) AS ops FROM audit.prov_operations")
                ops = cur.fetchone()["ops"]
                status["postgres"] = {"state": "healthy", "devices": devs, "active_alarms": alarms, "prov_ops": ops}
    except Exception as exc:
        status["postgres"] = {"state": "down", "error": str(exc)}

    try:
        res = execute_vkg_query(
            "PREFIX noria: <https://w3id.org/noria/ontology/> SELECT (COUNT(?d) AS ?cnt) WHERE { ?d a noria:Resource }",
            timeout=5.0,
        )
        status["ontop"] = {
            "state": "healthy",
            "elapsed_ms": res["elapsed_ms"],
            "resource_count": res["rows"][0]["cnt"] if res["rows"] else "0",
        }
    except Exception as exc:
        status["ontop"] = {"state": "down", "error": str(exc)}

    with httpx.Client(timeout=3.0, trust_env=False) as local_http:
        try:
            r = local_http.get(f"{BACKEND_BASE_URL}/api/health")
            status["backend"] = {"state": "healthy" if r.status_code == 200 else f"http_{r.status_code}", "data": r.json()}
        except Exception as exc:
            status["backend"] = {"state": "down", "error": str(exc)}

        try:
            r = local_http.get(f"http://127.0.0.1:{WEB_PORT}/")
            status["web"] = {"state": "healthy" if r.status_code == 200 else f"http_{r.status_code}"}
        except Exception as exc:
            status["web"] = {"state": "down", "error": str(exc)}

    print(json.dumps(status, ensure_ascii=False, indent=2))


def cmd_verify(args: argparse.Namespace) -> None:
    from backend.verifier import run_end_to_end_verification

    report = run_end_to_end_verification(check_web=not args.skip_web)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if not report["all_passed"]:
        sys.exit(1)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="cli.py", description="demo-netops unified CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    p_up = sub.add_parser("up", help="Start demo-netops services")
    p_up.add_argument("--infra-only", action="store_true", help="Only start postgres + ontop containers")
    p_up.add_argument("--reseed", action="store_true", help="Force deterministic DB re-seed")
    p_up.add_argument("--skip-build", action="store_true", help="Skip frontend build check")
    p_up.add_argument("--version", default=None, help="Semantic version to mount (default: active version)")
    p_up.set_defaults(func=cmd_up)

    p_down = sub.add_parser("down", help="Stop demo-netops services")
    p_down.add_argument("--volumes", action="store_true", help="Also remove isolated pgdata volume")
    p_down.set_defaults(func=cmd_down)

    p_seed = sub.add_parser("seed", help="Reset and deterministically seed database")
    p_seed.add_argument("--drop-ai-fabric", action="store_true", help="Also drop ai_fabric evolution schema")
    p_seed.set_defaults(func=cmd_seed)

    p_inj = sub.add_parser("inject", help="Inject Act 1 fault scenario")
    p_inj.set_defaults(func=cmd_inject)

    p_ea = sub.add_parser("evolve-apply", help="Hot-switch Ontop to candidate semantic version")
    p_ea.add_argument("--version", required=True, help="Target version (e.g. v1.1)")
    p_ea.add_argument("--actor", default="cli@netops")
    p_ea.set_defaults(func=cmd_evolve_apply)

    p_er = sub.add_parser("evolve-rollback", help="Roll Ontop back to immutable semantic version")
    p_er.add_argument("--version", default="v1.0", help="Rollback version (default: v1.0)")
    p_er.add_argument("--actor", default="cli@netops")
    p_er.set_defaults(func=cmd_evolve_rollback)

    # Support `cli.py evolve apply --version v1.1` and `cli.py evolve rollback --version v1.0`
    p_ev = sub.add_parser("evolve", help="Online ontology evolution commands (apply/rollback)")
    ev_sub = p_ev.add_subparsers(dest="evolve_action", required=True)
    p_ev_a = ev_sub.add_parser("apply", help="Apply semantic version to Ontop")
    p_ev_a.add_argument("--version", required=True)
    p_ev_a.add_argument("--actor", default="cli@netops")
    p_ev_a.set_defaults(func=cmd_evolve_apply)
    p_ev_r = ev_sub.add_parser("rollback", help="Rollback semantic version in Ontop")
    p_ev_r.add_argument("--version", default="v1.0")
    p_ev_r.add_argument("--actor", default="cli@netops")
    p_ev_r.set_defaults(func=cmd_evolve_rollback)

    p_val = sub.add_parser("validate-semantic", help="Run Ontop native validate on a version")
    p_val.add_argument("--version", required=True)
    p_val.set_defaults(func=cmd_validate_semantic)

    p_st = sub.add_parser("status", help="Inspect service health and counts")
    p_st.set_defaults(func=cmd_status)

    p_vf = sub.add_parser("verify", help="Run full automated end-to-end acceptance suite")
    p_vf.add_argument("--skip-web", action="store_true", help="Skip web HTTP check (for pre-UI testing)")
    p_vf.set_defaults(func=cmd_verify)

    return parser


def main() -> None:
    configure_logging()
    parser = build_parser()
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
