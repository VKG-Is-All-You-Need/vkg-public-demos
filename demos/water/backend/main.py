"""FastAPI backend for Urban Lifeline Smart Water Network VKG + GeoSPARQL + Dynamic Ontology."""

from __future__ import annotations

import threading
import time
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from loguru import logger

from .config import CITY_HEIGHT_M, CITY_WIDTH_M, CRITICAL_MIN_PRESSURE_M
from .db import check_db_health, get_conn
from .evolution import (
    discover_and_generate_v11,
    get_evolution_status,
    get_stormwater_drains,
    probe_ontop_readiness,
    provision_stormwater_source,
    trigger_whitelisted_cli_evolution,
    validate_and_approve_v11,
)
from .prov import (
    execute_kinetic_action,
    list_prov_operations,
    rollback_operation,
    verify_prov_hash_chain,
)
from .queries import (
    PRESET_BY_ID,
    check_ontop_health,
    execute_geosparql_query,
    get_active_semantic_version,
    list_preset_queries,
)
from .schemas import (
    BurstInjectRequest,
    CloseValvesActionRequest,
    DemoResetRequest,
    DispatchCrewActionRequest,
    EmergencyBundleActionRequest,
    EvolveVersionRequest,
    GeoSparqlQueryRequest,
    PumpBoostActionRequest,
    RollbackRequest,
)
from .seed import inject_burst, reset_business_state_preserve_audit, seed_database

# Process-local lock preventing overlapping Ontop container recreations during evolution/reset
ONTOP_SWITCH_LOCK = threading.Lock()

app = FastAPI(
    title="Urban Lifeline Smart Water Network VKG + GeoSPARQL API",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def api_health() -> dict[str, Any]:
    db_status = check_db_health()
    ontop_status = check_ontop_health()
    chain = verify_prov_hash_chain()
    return {
        "ok": db_status["ok"] and ontop_status["ok"],
        "db": db_status,
        "ontop": ontop_status,
        "prov_chain": chain,
        "active_version": db_status["active_version"],
    }


@app.get("/api/snapshot")
def api_snapshot() -> dict[str, Any]:
    """Return full real-time city GIS, WNTR hydraulics, ops crews, leaks, and KPIs for the 3D stage."""
    active_version = get_active_semantic_version()
    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT zone_id, name, district_type,
                       ST_AsGeoJSON(geom)::json AS geojson
                FROM gis.service_zones
                ORDER BY zone_id
                """
            )
            zones = list(cur.fetchall())

            cur.execute(
                """
                SELECT n.node_id, n.wntr_id, n.name, n.node_type, n.elevation_m, n.zone_id,
                       n.city_x, n.city_y, ST_X(n.geom) AS lon, ST_Y(n.geom) AS lat,
                       t.pressure_m, t.head_m, t.demand_lps,
                       t.baseline_pressure_m, t.pressure_drop_m, t.alert_level, t.sim_scenario
                FROM gis.water_nodes n
                JOIN hydraulic.node_telemetry t ON n.node_id = t.node_id
                ORDER BY n.node_id
                """
            )
            nodes = list(cur.fetchall())

            cur.execute(
                """
                SELECT p.pipe_id, p.wntr_id, p.name, p.from_node_id, p.to_node_id,
                       p.diameter_mm, p.length_m, p.material, p.pipe_class, p.status, p.row_version,
                       nf.city_x AS from_x, nf.city_y AS from_y,
                       nt.city_x AS to_x, nt.city_y AS to_y,
                       t.flow_lps, t.velocity_ms, t.headloss_m, t.pressure_gradient,
                       t.is_low_pressure_risk
                FROM gis.water_pipes p
                JOIN gis.water_nodes nf ON p.from_node_id = nf.node_id
                JOIN gis.water_nodes nt ON p.to_node_id = nt.node_id
                JOIN hydraulic.pipe_telemetry t ON p.pipe_id = t.pipe_id
                ORDER BY p.pipe_id
                """
            )
            pipes = list(cur.fetchall())

            cur.execute(
                """
                SELECT valve_id, name, pipe_id, valve_role, status, crew_team,
                       zone_id, city_x, city_y, row_version,
                       ST_X(geom) AS lon, ST_Y(geom) AS lat
                FROM gis.valves
                ORDER BY valve_id
                """
            )
            valves = list(cur.fetchall())

            cur.execute(
                """
                SELECT pump_id, wntr_id, name, from_node_id, to_node_id,
                       status, speed_multiplier, max_speed, city_x, city_y, row_version
                FROM gis.pumps
                ORDER BY pump_id
                """
            )
            pumps = list(cur.fetchall())

            cur.execute(
                """
                SELECT f.facility_id, f.name, f.facility_type, f.is_critical,
                       f.min_pressure_m, f.height_m, f.population,
                       f.served_by_node_id, f.zone_id,
                       f.city_x, f.city_y, f.width_m, f.depth_m,
                       ST_X(f.geom) AS lon, ST_Y(f.geom) AS lat,
                       t.pressure_m, t.pressure_drop_m, t.alert_level
                FROM gis.sensitive_facilities f
                JOIN hydraulic.node_telemetry t ON f.served_by_node_id = t.node_id
                ORDER BY f.facility_id
                """
            )
            facilities = list(cur.fetchall())

            cur.execute(
                """
                SELECT leak_id, pipe_id, near_node_id, leak_area_m2,
                       leak_flow_lps, pressure_drop_m, status, severity,
                       city_x, city_y, ST_X(geom) AS lon, ST_Y(geom) AS lat,
                       detected_at
                FROM hydraulic.leak_events
                ORDER BY detected_at DESC
                """
            )
            leaks = []
            for r in cur.fetchall():
                item = dict(r)
                item["detected_at"] = item["detected_at"].isoformat()
                leaks.append(item)

            cur.execute(
                """
                SELECT crew_id, name, team_code, status, specialty,
                       assigned_order_id, city_x, city_y, row_version,
                       ST_X(geom) AS lon, ST_Y(geom) AS lat
                FROM ops.repair_crews
                ORDER BY crew_id
                """
            )
            crews = list(cur.fetchall())

            cur.execute(
                """
                SELECT order_id, order_type, target_id, crew_id, status, summary,
                       row_version, created_at
                FROM ops.work_orders
                ORDER BY created_at DESC
                LIMIT 10
                """
            )
            work_orders = []
            for r in cur.fetchall():
                item = dict(r)
                item["created_at"] = item["created_at"].isoformat()
                work_orders.append(item)

    # Only surface stormwater drains in 3D when semantic v1.1 is active (or show evolution state separately)
    drains = get_stormwater_drains() if active_version == "v1.1" else []

    critical_pressures = [f["pressure_m"] for f in facilities if f["is_critical"]]
    min_critical_p = round(min(critical_pressures), 2) if critical_pressures else 0.0
    active_leaks = [lk for lk in leaks if lk["status"] == "ACTIVE"]
    total_leak_flow = round(sum(lk["leak_flow_lps"] for lk in active_leaks), 2)
    closed_valves_count = sum(1 for v in valves if v["status"] == "CLOSED")
    chain = verify_prov_hash_chain()

    return {
        "world": {
            "width_m": CITY_WIDTH_M,
            "height_m": CITY_HEIGHT_M,
            "critical_min_pressure_m": CRITICAL_MIN_PRESSURE_M,
        },
        "semantic_version": active_version,
        "query_mode_label": "跨 Schema 空间虚拟查询（单一 PostGIS 多 Schema）",
        "kpis": {
            "min_critical_pressure_m": min_critical_p,
            "critical_compliant": min_critical_p >= CRITICAL_MIN_PRESSURE_M,
            "active_leak_count": len(active_leaks),
            "total_leak_flow_lps": total_leak_flow,
            "closed_valves_count": closed_valves_count,
            "dispatched_crews_count": sum(1 for c in crews if c["status"] == "DISPATCHED"),
            "pump_speed_multiplier": pumps[0]["speed_multiplier"] if pumps else 1.0,
            "stormwater_drain_count": len(drains),
            "prov_chain_valid": chain["valid"],
            "prov_chain_length": chain["length"],
        },
        "zones": zones,
        "nodes": nodes,
        "pipes": pipes,
        "valves": valves,
        "pumps": pumps,
        "facilities": facilities,
        "leaks": leaks,
        "crews": crews,
        "work_orders": work_orders,
        "drains": drains,
    }


@app.post("/api/demo/reset")
def api_demo_reset(req: DemoResetRequest | None = None) -> dict[str, Any]:
    """Idempotent demo replay reset: resets gis/hydraulic/ops business state while preserving audit & PROV-O hash chain.
    Only switches Ontop semantic version when requested target_version differs from active_version (serialized via lock).
    """
    t0 = time.perf_counter()
    target_version = req.target_version if req is not None else "v1.0"
    actor = req.actor if req is not None else "operator:demo_reset"
    try:
        with ONTOP_SWITCH_LOCK:
            previous_version = get_active_semantic_version()
            switched_version = False
            if target_version and target_version != previous_version:
                cli_action = "evolve-rollback" if target_version == "v1.0" else "evolve-apply"
                trigger_whitelisted_cli_evolution(cli_action, target_version)
                switched_version = True

            reset_info = reset_business_state_preserve_audit(actor=actor)
            active_version = get_active_semantic_version()
            ontop_probe = probe_ontop_readiness(active_version, timeout_s=25.0)
            audit_chain = verify_prov_hash_chain()
            snapshot_payload = api_snapshot()

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "ok": True,
            "previous_version": previous_version,
            "active_version": active_version,
            "switched_version": switched_version,
            "reset": reset_info,
            "ontop_probe": ontop_probe,
            "audit_chain": audit_chain,
            "snapshot": snapshot_payload,
            "latency_ms": elapsed_ms,
        }
    except Exception as exc:
        logger.exception("Demo replay reset failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/scenario/reset")
def api_scenario_reset() -> dict[str, Any]:
    try:
        return seed_database(preserve_semantic_version=True)
    except Exception as exc:
        logger.exception("Failed to reset baseline scenario")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/scenario/inject-burst")
def api_inject_burst(req: BurstInjectRequest) -> dict[str, Any]:
    try:
        return inject_burst(pipe_id=req.pipe_id, leak_emitter=req.leak_emitter, actor=req.actor)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Failed to inject burst")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/queries/presets")
def api_query_presets() -> dict[str, Any]:
    return {
        "semantic_version": get_active_semantic_version(),
        "query_mode": "跨 Schema 空间虚拟查询（单一 PostGIS 多 Schema）",
        "presets": list_preset_queries(),
    }


@app.post("/api/queries/execute")
def api_execute_query(req: GeoSparqlQueryRequest) -> dict[str, Any]:
    sparql = req.sparql
    if req.query_id and not sparql:
        preset = PRESET_BY_ID.get(req.query_id)
        if not preset:
            raise HTTPException(status_code=404, detail=f"Unknown preset query_id: {req.query_id}")
        sparql = preset.sparql
    if not sparql or not sparql.strip():
        raise HTTPException(status_code=400, detail="Either query_id or sparql must be provided")
    try:
        return execute_geosparql_query(sparql=sparql, query_id=req.query_id)
    except Exception as exc:
        logger.error("GeoSPARQL query execution failed: {}", exc)
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/actions/close-valves")
def api_action_close_valves(req: CloseValvesActionRequest) -> dict[str, Any]:
    try:
        return execute_kinetic_action(
            action_type="close_valves",
            actor=req.actor,
            valve_ids=req.valve_ids,
            valve_target_status=req.target_status,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("close_valves failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/actions/adjust-pump-boost")
def api_action_pump_boost(req: PumpBoostActionRequest) -> dict[str, Any]:
    try:
        return execute_kinetic_action(
            action_type="adjust_pump_boost",
            actor=req.actor,
            pump_id=req.pump_id,
            pump_speed_multiplier=req.speed_multiplier,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("adjust_pump_boost failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/actions/dispatch-crew")
def api_action_dispatch_crew(req: DispatchCrewActionRequest) -> dict[str, Any]:
    try:
        return execute_kinetic_action(
            action_type="dispatch_repair_crew",
            actor=req.actor,
            crew_id=req.crew_id,
            work_order_summary=req.summary,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("dispatch_repair_crew failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/actions/emergency-bundle")
def api_action_emergency_bundle(req: EmergencyBundleActionRequest) -> dict[str, Any]:
    try:
        return execute_kinetic_action(
            action_type="emergency_bundle",
            actor=req.actor,
            valve_ids=req.valve_ids,
            valve_target_status=req.valve_target_status,
            pump_id=req.pump_id,
            pump_speed_multiplier=req.pump_speed_multiplier,
            crew_id=req.crew_id,
            work_order_summary=req.work_order_summary,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("emergency_bundle failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/audit/operations")
def api_audit_operations(limit: int = 30) -> dict[str, Any]:
    return list_prov_operations(limit=limit)


@app.post("/api/audit/rollback/{op_id}")
def api_audit_rollback(op_id: str, req: RollbackRequest | None = None) -> dict[str, Any]:
    try:
        actor = req.actor if req else "operator:rollback"
        return rollback_operation(op_id=op_id, actor=actor)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Rollback failed for {}", op_id)
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/evolution/status")
def api_evolution_status() -> dict[str, Any]:
    return get_evolution_status()


@app.post("/api/evolution/provision-source")
def api_evolution_provision() -> dict[str, Any]:
    try:
        return provision_stormwater_source()
    except Exception as exc:
        logger.exception("Provision stormwater source failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/evolution/discover")
def api_evolution_discover() -> dict[str, Any]:
    try:
        return discover_and_generate_v11()
    except Exception as exc:
        logger.exception("Schema discovery failed")
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/evolution/validate-approve")
def api_evolution_validate_approve() -> dict[str, Any]:
    try:
        return validate_and_approve_v11()
    except Exception as exc:
        logger.exception("v1.1 validation/approval failed")
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/evolution/apply")
def api_evolution_apply(req: EvolveVersionRequest) -> dict[str, Any]:
    try:
        with ONTOP_SWITCH_LOCK:
            return trigger_whitelisted_cli_evolution("evolve-apply", req.version)
    except Exception as exc:
        logger.exception("evolve-apply failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/evolution/rollback")
def api_evolution_rollback(req: EvolveVersionRequest) -> dict[str, Any]:
    try:
        with ONTOP_SWITCH_LOCK:
            return trigger_whitelisted_cli_evolution("evolve-rollback", req.version)
    except Exception as exc:
        logger.exception("evolve-rollback failed")
        raise HTTPException(status_code=500, detail=str(exc)) from exc
