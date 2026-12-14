"""FastAPI backend for Smart Distribution Grid VKG + Dynamic Ontology Demo."""

from __future__ import annotations

from contextlib import asynccontextmanager
import time
from typing import Any

import httpx
import psycopg
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from loguru import logger
from pydantic import BaseModel, Field

from backend.actions import (
    FAULT_SCENARIOS,
    ActionConflictError,
    DispatchWorkOrderRequest,
    FaultInjectRequest,
    ShedLoadRequest,
    SwitchTieLineRequest,
    V2GDischargeRequest,
    execute_dispatch_work_order,
    execute_shed_load,
    execute_switch_tie_line,
    execute_v2g_discharge,
    get_grid_snapshot,
    inject_fault,
    reset_grid_to_baseline,
    rollback_operation,
)
from backend.audit import list_prov_operations, verify_prov_hash_chain
from backend.config import ALLOWED_SEMANTIC_VERSIONS, APP_RW_DSN, ONTOP_BASE_URL, ONTOP_SPARQL_URL, configure_logging
from backend.evolution import (
    ONTOLOGY_SWITCH_LOCK,
    discover_and_generate_v11,
    get_evolution_status,
    inject_v2g_data_source,
    invoke_cli_evolution,
    validate_candidate_bundle,
)
from backend.ontop_client import execute_vkg_query
from backend.queries import PRESET_QUERIES


class SparqlQueryRequest(BaseModel):
    sparql: str = Field(..., min_length=6)


class RollbackRequest(BaseModel):
    operator: str = Field(default="dispatcher-01", min_length=1, max_length=64)


class EvolutionVersionRequest(BaseModel):
    version_id: str = Field(default="v1.1")


class DemoResetRequest(BaseModel):
    target_version: str | None = Field(default=None)


def _wait_ontop_queryable(timeout_s: float = 15.0) -> bool:
    deadline = time.monotonic() + timeout_s
    with httpx.Client(timeout=4.0, trust_env=False) as client:
        while time.monotonic() < deadline:
            try:
                r = client.get(
                    ONTOP_SPARQL_URL,
                    params={"query": "SELECT (1 AS ?ok) WHERE {}"},
                    headers={"Accept": "application/sparql-results+json"},
                )
                if r.status_code == 200:
                    return True
            except Exception:  # noqa: BLE001
                pass
            time.sleep(0.5)
    return False


def _get_active_version() -> str:
    with psycopg.connect(APP_RW_DSN, connect_timeout=3) as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT version_id FROM audit.semantic_version_state WHERE is_active = TRUE LIMIT 1"
            )
            row = cur.fetchone()
            return str(row[0]) if row else "v1.0"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    configure_logging()
    logger.info("demo-grid FastAPI backend starting up...")
    yield
    logger.info("demo-grid FastAPI backend shutting down...")


app = FastAPI(
    title="Smart Distribution Grid VKG + Dynamic Ontology API",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict[str, Any]:
    pg_ok = False
    ontop_ok = False
    active_version = "v1.0"
    try:
        with psycopg.connect(APP_RW_DSN, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT version_id FROM audit.semantic_version_state WHERE is_active = TRUE LIMIT 1"
                )
                row = cur.fetchone()
                if row:
                    active_version = str(row[0])
                pg_ok = True
    except Exception as exc:  # noqa: BLE001
        logger.warning(f"Healthcheck postgres error: {exc}")

    try:
        with httpx.Client(timeout=3.0, trust_env=False) as client:
            r = client.get(
                ONTOP_SPARQL_URL,
                params={"query": "SELECT (1 AS ?ok) WHERE {}"},
                headers={"Accept": "application/sparql-results+json"},
            )
            ontop_ok = r.status_code == 200
    except Exception as exc:  # noqa: BLE001
        logger.warning(f"Healthcheck ontop error: {exc}")

    return {
        "status": "ok" if (pg_ok and ontop_ok) else "degraded",
        "postgres": pg_ok,
        "ontop": ontop_ok,
        "ontop_url": ONTOP_BASE_URL,
        "semantic_version": active_version,
    }


@app.get("/api/grid/state")
def api_grid_state() -> dict[str, Any]:
    try:
        return get_grid_snapshot(APP_RW_DSN)
    except Exception as exc:  # noqa: BLE001
        logger.exception("Failed to fetch grid snapshot")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/grid/fault-scenarios")
def api_fault_scenarios() -> dict[str, Any]:
    return {
        "scenarios": [
            {"id": sid, **meta}
            for sid, meta in FAULT_SCENARIOS.items()
        ]
    }


@app.post("/api/sim/fault")
def api_inject_fault(req: FaultInjectRequest) -> dict[str, Any]:
    try:
        res = inject_fault(req, APP_RW_DSN)
        return {"result": res, "state": get_grid_snapshot(APP_RW_DSN)}
    except Exception as exc:  # noqa: BLE001
        logger.exception("Fault injection failed")
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/sim/reset")
def api_reset_sim() -> dict[str, Any]:
    try:
        res = reset_grid_to_baseline(APP_RW_DSN)
        return {"result": res, "state": get_grid_snapshot(APP_RW_DSN)}
    except Exception as exc:  # noqa: BLE001
        logger.exception("Grid reset failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/demo/reset")
def api_demo_reset(req: DemoResetRequest | None = None) -> dict[str, Any]:
    """演练复位：恢复配电网负荷/潮流/开关/工单至健康基态（严格保留 audit 与 PROV-O 哈希链），
    按需在进程内锁保护下回退目标语义版本并确认 Ontop 查询可用，重复提交幂等安全。
    """
    target_version = req.target_version if req else None
    if target_version is not None and target_version not in ALLOWED_SEMANTIC_VERSIONS:
        raise HTTPException(status_code=400, detail=f"Unsupported target_version: {target_version}")

    t0 = time.monotonic()
    version_switched = False
    try:
        with ONTOLOGY_SWITCH_LOCK:
            current_version = _get_active_version()
            if target_version is not None and current_version != target_version:
                action = "evolve-rollback" if target_version == "v1.0" else "evolve-apply"
                invoke_cli_evolution(action, target_version)
                version_switched = True

            reset_res = reset_grid_to_baseline(APP_RW_DSN)
            ontop_ready = _wait_ontop_queryable(timeout_s=15.0)
            if not ontop_ready:
                raise RuntimeError("Ontop SPARQL endpoint not ready after demo reset")

            active_version = _get_active_version()
            snapshot = get_grid_snapshot(APP_RW_DSN)
            evolution = get_evolution_status(APP_RW_DSN)
            with psycopg.connect(APP_RW_DSN) as conn:
                ops = list_prov_operations(conn, limit=50)
                chain = verify_prov_hash_chain(conn)

        elapsed_ms = round((time.monotonic() - t0) * 1000.0, 2)
        return {
            "status": "ok",
            "version_switched": version_switched,
            "semantic_version": active_version,
            "ontop_ready": ontop_ready,
            "duration_ms": elapsed_ms,
            "result": reset_res,
            "state": snapshot,
            "evolution": evolution,
            "audit": {"chain": chain, "operations": ops},
        }
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.exception("Demo reset failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/vkg/presets")
def api_vkg_presets() -> dict[str, Any]:
    return {"semantic_version": _get_active_version(), "presets": PRESET_QUERIES}


@app.post("/api/vkg/query")
def api_vkg_query(req: SparqlQueryRequest) -> dict[str, Any]:
    try:
        active_version = _get_active_version()
        return execute_vkg_query(req.sparql, active_version)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception("VKG SPARQL query failed")
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/actions/switch-tie")
def api_switch_tie(req: SwitchTieLineRequest):
    try:
        result = execute_switch_tie_line(req, APP_RW_DSN)
        code = 200 if result["committed"] else 422
        return JSONResponse(status_code=code, content=result)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception("switch_tie_line failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/actions/shed-load")
def api_shed_load(req: ShedLoadRequest):
    try:
        result = execute_shed_load(req, APP_RW_DSN)
        code = 200 if result["committed"] else 422
        return JSONResponse(status_code=code, content=result)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception("shed_noncritical_load failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/actions/dispatch-order")
def api_dispatch_order(req: DispatchWorkOrderRequest):
    try:
        result = execute_dispatch_work_order(req, APP_RW_DSN)
        code = 200 if result["committed"] else 422
        return JSONResponse(status_code=code, content=result)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception("dispatch_maintenance_order failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/actions/v2g-discharge")
def api_v2g_discharge(req: V2GDischargeRequest):
    try:
        result = execute_v2g_discharge(req, APP_RW_DSN)
        code = 200 if result["committed"] else 422
        return JSONResponse(status_code=code, content=result)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception("dispatch_v2g_discharge failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/audit")
def api_audit(limit: int = 50) -> dict[str, Any]:
    with psycopg.connect(APP_RW_DSN) as conn:
        ops = list_prov_operations(conn, limit=limit)
        chain = verify_prov_hash_chain(conn)
    return {"chain": chain, "operations": ops}


@app.post("/api/audit/{op_id}/rollback")
def api_rollback(op_id: str, req: RollbackRequest | None = None) -> dict[str, Any]:
    operator = req.operator if req else "dispatcher-01"
    try:
        res = rollback_operation(op_id, operator=operator, dsn=APP_RW_DSN)
        return {"result": res, "state": get_grid_snapshot(APP_RW_DSN)}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ActionConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception(f"Rollback failed for {op_id}")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


# -----------------------------------------------------------------------------
# Online Schema Evolution Endpoints (v1.0 <-> v1.1)
# -----------------------------------------------------------------------------
@app.get("/api/evolution/status")
def api_evolution_status() -> dict[str, Any]:
    try:
        return get_evolution_status(APP_RW_DSN)
    except Exception as exc:  # noqa: BLE001
        logger.exception("Failed to read evolution status")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/evolution/inject-source")
def api_evolution_inject_source() -> dict[str, Any]:
    try:
        res = inject_v2g_data_source()
        return {
            "result": res,
            "evolution": get_evolution_status(APP_RW_DSN),
            "state": get_grid_snapshot(APP_RW_DSN),
        }
    except Exception as exc:  # noqa: BLE001
        logger.exception("Failed to inject V2G source")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/evolution/discover")
def api_evolution_discover() -> dict[str, Any]:
    try:
        res = discover_and_generate_v11(APP_RW_DSN)
        return {"result": res, "evolution": get_evolution_status(APP_RW_DSN)}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception("Failed to discover schema & build v1.1")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/evolution/validate")
def api_evolution_validate(req: EvolutionVersionRequest | None = None) -> dict[str, Any]:
    version_id = req.version_id if req else "v1.1"
    if version_id not in ALLOWED_SEMANTIC_VERSIONS:
        raise HTTPException(status_code=400, detail=f"Unsupported version: {version_id}")
    try:
        res = validate_candidate_bundle(version_id, APP_RW_DSN)
        return {"result": res, "evolution": get_evolution_status(APP_RW_DSN)}
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception(f"Validation failed for {version_id}")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/evolution/apply")
def api_evolution_apply(req: EvolutionVersionRequest | None = None) -> dict[str, Any]:
    version_id = req.version_id if req else "v1.1"
    if version_id not in ALLOWED_SEMANTIC_VERSIONS:
        raise HTTPException(status_code=400, detail=f"Unsupported version: {version_id}")
    try:
        res = invoke_cli_evolution("evolve-apply", version_id)
        return {
            "result": res,
            "evolution": get_evolution_status(APP_RW_DSN),
            "state": get_grid_snapshot(APP_RW_DSN),
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception(f"Evolution apply failed for {version_id}")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/evolution/rollback")
def api_evolution_rollback(req: EvolutionVersionRequest | None = None) -> dict[str, Any]:
    version_id = req.version_id if req else "v1.0"
    if version_id not in ALLOWED_SEMANTIC_VERSIONS:
        raise HTTPException(status_code=400, detail=f"Unsupported version: {version_id}")
    try:
        res = invoke_cli_evolution("evolve-rollback", version_id)
        return {
            "result": res,
            "evolution": get_evolution_status(APP_RW_DSN),
            "state": get_grid_snapshot(APP_RW_DSN),
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        logger.exception(f"Evolution rollback failed for {version_id}")
        raise HTTPException(status_code=500, detail=str(exc)) from exc
