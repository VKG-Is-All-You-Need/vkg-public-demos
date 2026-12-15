"""FastAPI Backend for demo-netops (VKG Query + Kinetic SHACL Actions + PROV-O + Online Evolution)."""

from __future__ import annotations

import sys
import time
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from loguru import logger
from pydantic import BaseModel, Field

from backend.actions import (
    ActionError,
    evaluate_undo_eligibility,
    execute_isolate_network_link,
    execute_reroute_traffic_backup,
    execute_rollback_change_request,
    execute_undo_operation,
)
from backend.config import ALLOWED_SEMANTIC_VERSIONS, get_active_semantic_version
from backend.db import get_rw_conn, verify_prov_hash_chain
from backend.evolution import (
    SEMANTIC_SWITCH_LOCK,
    discover_and_generate_candidate_v11,
    get_evolution_status,
    invoke_whitelisted_cli_switch,
    onboard_rdma_datasource,
)
from backend.ontop_client import PRESET_QUERIES, execute_vkg_query, probe_ontop_ready
from backend.simulator import inject_fault, reset_business_state, seed_database

logger.remove()
logger.add(
    sys.stderr,
    format="<green>{time:HH:mm:ss}</green> | <level>{level:<7}</level> | <cyan>{name}</cyan> | {message}",
    level="INFO",
)

app = FastAPI(
    title="demo-netops · AIOps VKG + Dynamic Ontology Backend",
    version="1.0.0",
    description="NORIA-O + OpenTelemetry + Ontop 5.2.1 VKG + SHACL Guardrails + PROV-O Hash Chain + Online Schema Evolution",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# =============================================================================
# Strongly-Typed Pydantic Request Models
# =============================================================================
class SparqlQueryRequest(BaseModel):
    sparql: str = Field(..., min_length=10, description="Read-only SELECT SPARQL query")


class RerouteActionRequest(BaseModel):
    source_link_id: str = Field(default="LNK-SP1-LF1", min_length=2, max_length=64)
    backup_link_id: str = Field(default="LNK-SP2-LF1", min_length=2, max_length=64)
    actor: str = Field(default="sre-copilot@netops", min_length=2, max_length=64)


class IsolateActionRequest(BaseModel):
    link_id: str = Field(default="LNK-SP1-LF1", min_length=2, max_length=64)
    actor: str = Field(default="sre-copilot@netops", min_length=2, max_length=64)


class RollbackChangeActionRequest(BaseModel):
    cr_id: str = Field(default="CHG-2026-0412", min_length=2, max_length=64)
    actor: str = Field(default="sre-copilot@netops", min_length=2, max_length=64)


class UndoActionRequest(BaseModel):
    op_id: str = Field(..., min_length=4, max_length=64)
    actor: str = Field(default="sre-copilot@netops", min_length=2, max_length=64)


class SeedRequest(BaseModel):
    drop_ai_fabric: bool = Field(default=False)


class DemoResetRequest(BaseModel):
    target_version: str | None = Field(default=None, pattern=r"^v\d+\.\d+$")
    actor: str = Field(default="demo-presenter@netops", min_length=2, max_length=64)


class EvolutionSwitchRequest(BaseModel):
    version: str = Field(..., pattern=r"^v\d+\.\d+$")
    actor: str = Field(default="ontology-steward@netops", min_length=2, max_length=64)


# =============================================================================
# Health & Digital Twin Overview
# =============================================================================
@app.get("/api/health")
def health() -> dict[str, Any]:
    active_ver = get_active_semantic_version()
    pg_ok = False
    ontop_ok = False
    chain_ok = False
    ontop_ms: float | None = None

    try:
        with get_rw_conn(autocommit=True) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1 AS ok")
                pg_ok = cur.fetchone()["ok"] == 1
            chain_ok = verify_prov_hash_chain(conn)["valid"]
    except Exception as exc:
        logger.error("Health check postgres error: {}", exc)

    try:
        res = execute_vkg_query(
            "PREFIX noria: <https://w3id.org/noria/ontology/> SELECT ?d WHERE { ?d a noria:Resource } LIMIT 1",
            timeout=5.0,
        )
        ontop_ok = bool(res["reformulated_sql"])
        ontop_ms = res["elapsed_ms"]
    except Exception as exc:
        logger.error("Health check ontop error: {}", exc)

    return {
        "status": "healthy" if (pg_ok and ontop_ok) else "degraded",
        "active_semantic_version": active_ver,
        "postgres": pg_ok,
        "ontop": ontop_ok,
        "ontop_probe_ms": ontop_ms,
        "prov_chain_valid": chain_ok,
    }


@app.get("/api/overview")
def overview() -> dict[str, Any]:
    active_ver = get_active_semantic_version()
    with get_rw_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM cmdb.network_devices ORDER BY device_id")
            devices = [dict(r) for r in cur.fetchall()]

            cur.execute("SELECT * FROM cmdb.network_interfaces ORDER BY interface_id")
            interfaces = [dict(r) for r in cur.fetchall()]

            cur.execute("SELECT * FROM cmdb.network_links ORDER BY link_id")
            links = [dict(r) for r in cur.fetchall()]

            cur.execute("SELECT * FROM cmdb.applications ORDER BY sla_tier, app_id")
            applications = [dict(r) for r in cur.fetchall()]

            cur.execute("SELECT * FROM cmdb.application_link_deps ORDER BY dep_id")
            app_link_deps = [dict(r) for r in cur.fetchall()]

            cur.execute("SELECT * FROM cmdb.maintenance_windows ORDER BY window_id")
            maintenance_windows = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT * FROM telemetry.event_records
                ORDER BY
                    CASE status WHEN 'ACTIVE' THEN 0 WHEN 'SUPPRESSED' THEN 1 ELSE 2 END,
                    is_root_cause DESC,
                    detected_at DESC
                """
            )
            alarms = [dict(r) for r in cur.fetchall()]

            cur.execute("SELECT * FROM itsm.change_requests ORDER BY executed_at DESC")
            change_requests = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT t.*, s.team_name, s.on_call_engineer
                FROM itsm.trouble_tickets t
                JOIN itsm.sre_teams s ON s.team_id = t.assigned_team_id
                ORDER BY t.created_at DESC
                """
            )
            trouble_tickets = [dict(r) for r in cur.fetchall()]

            cur.execute("SELECT * FROM itsm.sre_teams ORDER BY team_id")
            sre_teams = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT EXISTS (
                    SELECT 1 FROM information_schema.tables
                    WHERE table_schema = 'ai_fabric' AND table_name = 'rdma_gpu_slices'
                ) AS exists_flag
                """
            )
            rdma_table_exists = bool(cur.fetchone()["exists_flag"])
            rdma_slices: list[dict[str, Any]] = []
            if rdma_table_exists:
                cur.execute("SELECT * FROM ai_fabric.rdma_gpu_slices ORDER BY slice_id")
                rdma_slices = [dict(r) for r in cur.fetchall()]

        chain = verify_prov_hash_chain(conn)

    active_alarms = [a for a in alarms if a["status"] == "ACTIVE"]
    tier1_apps = [a for a in applications if a["sla_tier"] == "Tier-1"]
    tier1_degraded = [a for a in tier1_apps if a["current_status"] != "HEALTHY"]
    open_p1 = [t for t in trouble_tickets if t["severity"] == "P1" and t["status"] != "RESOLVED"]
    worst_optical = min((float(l["optical_rx_dbm"]) for l in links), default=-3.0)
    max_latency = max((float(l["latency_ms"]) for l in links), default=1.0)
    degraded_links = [l["link_id"] for l in links if l["link_status"] in ("DEGRADED", "FAILED")]
    rdma_gpu_total = sum(int(s["gpu_count"]) for s in rdma_slices) if active_ver == "v1.1" else 0

    return {
        "active_semantic_version": active_ver,
        "query_mode_badge": "跨 Schema 虚拟查询 · PostgreSQL 16 (cmdb / telemetry / itsm / audit) + Ontop 5.2.1",
        "rdma_table_exists": rdma_table_exists,
        "rdma_semantic_active": active_ver == "v1.1" and rdma_table_exists,
        "kpis": {
            "tier1_total": len(tier1_apps),
            "tier1_healthy": len(tier1_apps) - len(tier1_degraded),
            "tier1_degraded": len(tier1_degraded),
            "active_alarm_count": len(active_alarms),
            "total_alarm_count": len(alarms),
            "open_p1_tickets": len(open_p1),
            "worst_optical_dbm": round(worst_optical, 2),
            "max_latency_ms": round(max_latency, 2),
            "degraded_link_ids": degraded_links,
            "rdma_gpu_count": rdma_gpu_total,
            "prov_chain_valid": chain["valid"],
            "prov_record_count": chain["checked_records"],
        },
        "devices": devices,
        "interfaces": interfaces,
        "links": links,
        "applications": applications,
        "app_link_deps": app_link_deps,
        "maintenance_windows": maintenance_windows,
        "alarms": alarms,
        "change_requests": change_requests,
        "trouble_tickets": trouble_tickets,
        "sre_teams": sre_teams,
        "rdma_slices": rdma_slices,
    }


@app.get("/api/metrics/{entity_id}")
def entity_metrics(entity_id: str) -> dict[str, Any]:
    """Return recent OpenTelemetry time-series metric samples for a link or device."""
    with get_rw_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT sample_id, device_id, link_id, optical_rx_dbm, packet_loss_pct,
                       p99_latency_ms, utilization_pct, recorded_at
                FROM telemetry.metric_samples
                WHERE link_id = %s OR device_id = %s
                ORDER BY recorded_at DESC
                LIMIT 36
                """,
                (entity_id, entity_id),
            )
            rows = [dict(r) for r in reversed(cur.fetchall())]
    return {"entity_id": entity_id, "samples": rows}


# =============================================================================
# Deterministic Scenario Simulation Endpoints
# =============================================================================
@app.post("/api/scenario/seed")
def api_seed(req: SeedRequest | None = None) -> dict[str, Any]:
    drop_ai = req.drop_ai_fabric if req else False
    return seed_database(drop_ai_fabric=drop_ai)


@app.post("/api/scenario/inject-fault")
def api_inject_fault() -> dict[str, Any]:
    return inject_fault()


@app.post("/api/demo/reset")
def api_demo_reset(req: DemoResetRequest | None = None) -> dict[str, Any]:
    """
    Idempotent executive-demo replay reset:
    - Resets ONLY business schemas (`cmdb` / `telemetry` / `itsm`), preserving `audit` & PROV-O hash chain.
    - Guarded by `SEMANTIC_SWITCH_LOCK` so concurrent resets or evolution switches never race Ontop.
    - Only switches Ontop if `target_version` is requested AND differs from the current active version.
    - Probes Ontop query readiness and returns fresh overview snapshot + verified audit chain.
    """
    t0 = time.perf_counter()
    target_ver = req.target_version if req else None
    actor = req.actor if req else "demo-presenter@netops"

    if target_ver is not None and target_ver not in ALLOWED_SEMANTIC_VERSIONS:
        raise HTTPException(status_code=400, detail=f"Version {target_ver} not allowed")

    with SEMANTIC_SWITCH_LOCK:
        previous_ver = get_active_semantic_version()
        switched = False

        if target_ver is not None and target_ver != previous_ver:
            action = "rollback" if target_ver == "v1.0" else "apply"
            try:
                invoke_whitelisted_cli_switch(target_ver, action=action, actor=actor)
                switched = True
            except FileNotFoundError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            except Exception as exc:
                logger.error("Demo reset semantic switch error: {}", exc)
                raise HTTPException(status_code=500, detail=str(exc)) from exc

        reset_info = reset_business_state(actor=actor)

        try:
            probe = probe_ontop_ready(timeout_seconds=20.0)
        except Exception as exc:
            logger.error("Demo reset Ontop readiness probe error: {}", exc)
            raise HTTPException(status_code=502, detail=f"Ontop readiness probe failed: {exc}") from exc

        with get_rw_conn(autocommit=True) as conn:
            audit_chain = verify_prov_hash_chain(conn)

        snapshot = overview()
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return {
        "reset": True,
        "switched_version": switched,
        "previous_version": previous_ver,
        "active_semantic_version": snapshot["active_semantic_version"],
        "ontop_ready": True,
        "ontop_probe_ms": probe["elapsed_ms"],
        "elapsed_ms": elapsed_ms,
        "audit_op_id": reset_info["audit_op_id"],
        "audit_chain": audit_chain,
        "overview": snapshot,
    }


# =============================================================================
# VKG SPARQL + Ontop SQL Reformulation Endpoints
# =============================================================================
@app.get("/api/vkg/presets")
def api_vkg_presets() -> dict[str, Any]:
    active_ver = get_active_semantic_version()
    presets = []
    for q in PRESET_QUERIES:
        available = q["min_version"] == "v1.0" or active_ver == q["min_version"]
        presets.append({**q, "available": available})
    return {"active_semantic_version": active_ver, "presets": presets}


@app.post("/api/vkg/query")
def api_vkg_query(req: SparqlQueryRequest) -> dict[str, Any]:
    try:
        return execute_vkg_query(req.sparql)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.error("VKG SPARQL execution error: {}", exc)
        raise HTTPException(status_code=502, detail=str(exc)) from exc


# =============================================================================
# Kinetic Dynamic Ontology Actions (SHACL Guardrails + FOR UPDATE + PROV-O)
# =============================================================================
@app.post("/api/actions/reroute")
def api_action_reroute(req: RerouteActionRequest) -> dict[str, Any]:
    try:
        return execute_reroute_traffic_backup(
            source_link_id=req.source_link_id,
            backup_link_id=req.backup_link_id,
            actor=req.actor,
        )
    except ActionError as exc:
        raise HTTPException(status_code=exc.status_code, detail={"message": exc.message, **exc.detail}) from exc


@app.post("/api/actions/isolate")
def api_action_isolate(req: IsolateActionRequest) -> dict[str, Any]:
    try:
        return execute_isolate_network_link(link_id=req.link_id, actor=req.actor)
    except ActionError as exc:
        raise HTTPException(status_code=exc.status_code, detail={"message": exc.message, **exc.detail}) from exc


@app.post("/api/actions/rollback-change")
def api_action_rollback_change(req: RollbackChangeActionRequest) -> dict[str, Any]:
    try:
        return execute_rollback_change_request(cr_id=req.cr_id, actor=req.actor)
    except ActionError as exc:
        raise HTTPException(status_code=exc.status_code, detail={"message": exc.message, **exc.detail}) from exc


@app.post("/api/actions/undo")
def api_action_undo(req: UndoActionRequest) -> dict[str, Any]:
    try:
        return execute_undo_operation(op_id=req.op_id, actor=req.actor)
    except ActionError as exc:
        raise HTTPException(status_code=exc.status_code, detail={"message": exc.message, **exc.detail}) from exc


# =============================================================================
# PROV-O Audit Chain Endpoint
# =============================================================================
@app.get("/api/audit/operations")
def api_audit_operations() -> dict[str, Any]:
    with get_rw_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT seq_id, op_id, action_type, actor, semantic_version, target_entity,
                       request_payload, before_snapshot, after_snapshot,
                       entity_versions_after, shacl_conforms, shacl_report, status, undoes_op_id,
                       prev_hash, op_hash, created_at
                FROM audit.prov_operations
                ORDER BY seq_id ASC
                """
            )
            all_rows = [dict(r) for r in cur.fetchall()]
            eligibility = evaluate_undo_eligibility(conn, all_rows)
            ops = []
            for o in reversed(all_rows):
                meta = eligibility.get(str(o["op_id"]), {"is_undone": False, "can_undo": False, "undo_state": "not_undoable"})
                o_clean = {k: v for k, v in o.items() if k != "entity_versions_after"}
                o_clean["is_undone"] = meta["is_undone"]
                o_clean["can_undo"] = meta["can_undo"]
                o_clean["undo_state"] = meta["undo_state"]
                ops.append(o_clean)
                if len(ops) >= 100:
                    break
        chain = verify_prov_hash_chain(conn)

    return {"chain_verification": chain, "operations": ops}


# =============================================================================
# Online Schema Evolution Endpoints (v1.0 -> v1.1 -> v1.0)
# =============================================================================
@app.get("/api/evolution/status")
def api_evolution_status() -> dict[str, Any]:
    return get_evolution_status()


@app.post("/api/evolution/onboard-source")
def api_evolution_onboard() -> dict[str, Any]:
    return onboard_rdma_datasource()


@app.post("/api/evolution/discover")
def api_evolution_discover() -> dict[str, Any]:
    try:
        return discover_and_generate_candidate_v11()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.error("Evolution discovery error: {}", exc)
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/evolution/apply")
def api_evolution_apply(req: EvolutionSwitchRequest) -> dict[str, Any]:
    if req.version not in ALLOWED_SEMANTIC_VERSIONS:
        raise HTTPException(status_code=400, detail=f"Version {req.version} not allowed")
    try:
        return invoke_whitelisted_cli_switch(req.version, action="apply", actor=req.actor)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.error("Evolution apply error: {}", exc)
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/evolution/rollback")
def api_evolution_rollback(req: EvolutionSwitchRequest) -> dict[str, Any]:
    if req.version not in ALLOWED_SEMANTIC_VERSIONS:
        raise HTTPException(status_code=400, detail=f"Version {req.version} not allowed")
    try:
        return invoke_whitelisted_cli_switch(req.version, action="rollback", actor=req.actor)
    except Exception as exc:
        logger.error("Evolution rollback error: {}", exc)
        raise HTTPException(status_code=500, detail=str(exc)) from exc
