"""FastAPI Backend for Smart Factory AAS Predictive Maintenance VKG + Dynamic Ontology Demo."""

from __future__ import annotations

import time
from datetime import datetime, timezone
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from loguru import logger
from pydantic import BaseModel, Field

from backend.aas_seed import inject_bearing_shock, reset_business_state, seed_database
from backend.config import ALLOWED_SEMANTIC_VERSIONS
from backend.db import check_db_ready, get_ro_conn, get_rw_conn
from backend.evolution import (
    EVOLUTION_LOCK,
    discover_and_generate_v11,
    get_evolution_status,
    inject_energy_carbon_source,
    trigger_cli_evolution,
    validate_v11_candidate,
)
from backend.kinetic import (
    RerouteOrderRequest,
    ReserveSparePartRequest,
    ScheduleMaintenanceRequest,
    execute_reroute_order,
    execute_reserve_spare_part,
    execute_schedule_maintenance,
    list_prov_operations,
    rollback_operation,
    verify_prov_hash_chain,
)
from backend.vkg import (
    PRESET_QUERIES,
    check_ontop_ready,
    execute_vkg_query,
    get_active_semantic_version,
)

app = FastAPI(
    title="Smart Factory AAS VKG + Dynamic Ontology API",
    version="1.0.0",
    description="IEC 63278 AAS + SOSA + Brick + Ontop 5.2.1 VKG + SHACL Kinetic Actions + Online Schema Evolution",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class SparqlQueryRequest(BaseModel):
    sparql: str = Field(..., min_length=10)


class ShockRequest(BaseModel):
    asset_id: str = Field(default="CNC-02")


class RollbackRequest(BaseModel):
    actor: str = Field(default="plant-ops-director")


class EvolutionSwitchRequest(BaseModel):
    version: str = Field(default="v1.1")


class DemoResetRequest(BaseModel):
    target_version: str | None = Field(default=None)


@app.get("/api/health")
def api_health() -> dict[str, Any]:
    db_ok = check_db_ready()
    ontop_ok, ontop_msg = check_ontop_ready()
    active_ver = get_active_semantic_version()
    return {
        "status": "ok" if (db_ok and ontop_ok) else "degraded",
        "postgres_ready": db_ok,
        "ontop_ready": ontop_ok,
        "ontop_detail": ontop_msg,
        "semantic_version": active_ver,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/overview")
def api_overview() -> dict[str, Any]:
    """Return full shopfloor snapshot: KPIs, lines, assets, orders, spare parts, technicians, work orders, ESG meters."""
    active_ver = get_active_semantic_version()
    with get_ro_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM mes.production_lines ORDER BY line_id")
            lines = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT a.*, h.spindle_vib_rms_mms, h.stator_temp_c, h.load_pct,
                       h.health_index, h.rul_hours, h.risk_level, h.degradation_rate,
                       h.shock_active, h.updated_at AS telemetry_updated_at,
                       b.component_id, b.component_name, b.part_sku AS critical_part_sku,
                       b.criticality AS component_criticality, b.install_hours, b.rated_life_hours
                FROM aas.asset_shells a
                JOIN telemetry.asset_health_latest h ON h.asset_id = a.asset_id
                LEFT JOIN aas.components_bom b ON b.asset_id = a.asset_id
                ORDER BY a.line_id, a.station_code
                """
            )
            assets = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT * FROM mes.production_orders
                ORDER BY CASE priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 ELSE 3 END, due_in_hours ASC
                """
            )
            orders = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT *, (stock_qty - reserved_qty) AS available_qty
                FROM erp.spare_parts
                ORDER BY part_sku
                """
            )
            spare_parts = [dict(r) for r in cur.fetchall()]

            cur.execute("SELECT * FROM erp.technicians ORDER BY technician_id")
            technicians = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT w.*, t.full_name AS technician_name, p.part_name
                FROM mes.maintenance_windows w
                JOIN erp.technicians t ON t.technician_id = w.technician_id
                JOIN erp.spare_parts p ON p.part_sku = w.part_sku
                ORDER BY w.created_at DESC
                """
            )
            work_orders = [dict(r) for r in cur.fetchall()]

            # Optional v1.1 ESG energy/carbon table if injected
            carbon_meters: list[dict[str, Any]] = []
            cur.execute(
                """
                SELECT 1 FROM information_schema.tables
                WHERE table_schema = 'aas_ext' AND table_name = 'energy_carbon_meters'
                """
            )
            if cur.fetchone():
                cur.execute("SELECT * FROM aas_ext.energy_carbon_meters ORDER BY meter_id")
                carbon_meters = [dict(r) for r in cur.fetchall()]

    for a in assets:
        if isinstance(a.get("telemetry_updated_at"), datetime):
            a["telemetry_updated_at"] = a["telemetry_updated_at"].astimezone(timezone.utc).isoformat()
    for w in work_orders:
        if isinstance(w.get("created_at"), datetime):
            w["created_at"] = w["created_at"].astimezone(timezone.utc).isoformat()
    for m in carbon_meters:
        if isinstance(m.get("measured_at"), datetime):
            m["measured_at"] = m["measured_at"].astimezone(timezone.utc).isoformat()

    asset_by_id = {a["asset_id"]: a for a in assets}
    min_rul = min((float(a["rul_hours"]) for a in assets), default=0.0)
    avg_health = sum(float(a["health_index"]) for a in assets) / max(1, len(assets))
    critical_assets = sum(1 for a in assets if a["risk_level"] == "CRITICAL")

    orders_at_risk = []
    for o in orders:
        host = asset_by_id.get(o["assigned_asset_id"])
        if host and (
            float(host["rul_hours"]) < float(o["due_in_hours"])
            or host["risk_level"] == "CRITICAL"
        ) and host["status"] != "MAINTENANCE_SCHEDULED":
            orders_at_risk.append(o["order_id"])

    zero_stock_parts = sum(1 for p in spare_parts if int(p["available_qty"]) <= 0)
    # Realistic OEE formula impacted by critical machines & health index
    oee_pct = round(max(42.0, min(94.5, 62.0 + avg_health * 0.31 - critical_assets * 9.5)), 1)

    return {
        "semantic_version": active_ver,
        "query_mode_label": "跨 Schema 虚拟查询 (Single PostgreSQL · 5+1 Schemas)",
        "kpis": {
            "oee_pct": oee_pct,
            "min_rul_hours": round(min_rul, 1),
            "avg_health_index": round(avg_health, 1),
            "critical_assets": critical_assets,
            "orders_at_risk_count": len(orders_at_risk),
            "orders_at_risk_ids": orders_at_risk,
            "zero_stock_parts": zero_stock_parts,
            "active_work_orders": len(work_orders),
        },
        "lines": lines,
        "assets": assets,
        "orders": orders,
        "spare_parts": spare_parts,
        "technicians": technicians,
        "work_orders": work_orders,
        "carbon_meters": carbon_meters,
        "evolution": get_evolution_status(),
    }


@app.get("/api/assets/{asset_id}/telemetry")
def api_asset_telemetry(asset_id: str) -> dict[str, Any]:
    """Return full degradation curve + BaSyx AAS submodel elements for a single asset."""
    with get_ro_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM aas.asset_shells WHERE asset_id = %s", (asset_id,))
            asset = cur.fetchone()
            if not asset:
                raise HTTPException(status_code=404, detail=f"Asset {asset_id} not found")

            cur.execute("SELECT * FROM telemetry.asset_health_latest WHERE asset_id = %s", (asset_id,))
            latest = cur.fetchone()

            cur.execute(
                """
                SELECT step_index, recorded_at, spindle_vib_rms_mms, stator_temp_c,
                       load_pct, health_index, rul_hours, anomaly_flag
                FROM telemetry.sensor_readings
                WHERE asset_id = %s
                ORDER BY step_index ASC
                """,
                (asset_id,),
            )
            series = []
            for r in cur.fetchall():
                item = dict(r)
                if isinstance(item["recorded_at"], datetime):
                    item["recorded_at"] = item["recorded_at"].astimezone(timezone.utc).isoformat()
                series.append(item)

            cur.execute(
                """
                SELECT element_id, submodel_id_short, submodel_semantic_id,
                       id_short, value_type, element_value, unit, description
                FROM aas.submodel_elements
                WHERE asset_id = %s
                ORDER BY submodel_id_short, id_short
                """,
                (asset_id,),
            )
            submodels: dict[str, list[dict[str, Any]]] = {}
            for elem in cur.fetchall():
                submodels.setdefault(elem["submodel_id_short"], []).append(dict(elem))

            # Append CarbonFootprintSubmodel dynamically when v1.1 is active and table exists
            carbon = None
            if get_active_semantic_version() == "v1.1":
                cur.execute(
                    """
                    SELECT 1 FROM information_schema.tables
                    WHERE table_schema = 'aas_ext' AND table_name = 'energy_carbon_meters'
                    """
                )
                if cur.fetchone():
                    cur.execute(
                        "SELECT * FROM aas_ext.energy_carbon_meters WHERE asset_id = %s",
                        (asset_id,),
                    )
                    c_row = cur.fetchone()
                    if c_row:
                        carbon = dict(c_row)
                        if isinstance(carbon.get("measured_at"), datetime):
                            carbon["measured_at"] = carbon["measured_at"].astimezone(timezone.utc).isoformat()
                        submodels["CarbonFootprintSubmodel"] = [
                            {
                                "id_short": "LivePowerKW",
                                "element_value": str(carbon["live_power_kw"]),
                                "unit": "kW",
                                "value_type": "Double",
                                "description": "Live Metered Power (aas_ext)",
                            },
                            {
                                "id_short": "ShiftPeakPowerKW",
                                "element_value": str(carbon["shift_peak_power_kw"]),
                                "unit": "kW",
                                "value_type": "Double",
                                "description": "Shift Peak Power Cap <= 120 kW",
                            },
                            {
                                "id_short": "CarbonFactor",
                                "element_value": str(carbon["carbon_factor_kg_per_kwh"]),
                                "unit": "kgCO2e/kWh",
                                "value_type": "Double",
                                "description": "Grid Emission Factor",
                            },
                            {
                                "id_short": "UnitCarbonIntensity",
                                "element_value": str(carbon["unit_carbon_kg_co2e"]),
                                "unit": "kgCO2e/unit",
                                "value_type": "Double",
                                "description": "Unit Carbon Cap <= 0.85",
                            },
                        ]

    return {
        "asset": dict(asset),
        "latest": dict(latest) if latest else None,
        "series": series,
        "submodels": submodels,
        "carbon_meter": carbon,
        "semantic_version": get_active_semantic_version(),
    }


# ─── VKG SPARQL + Ontop SQL Reformulation Endpoints ───────────────────────────


@app.get("/api/vkg/presets")
def api_vkg_presets() -> dict[str, Any]:
    return {
        "active_version": get_active_semantic_version(),
        "presets": PRESET_QUERIES,
    }


@app.post("/api/vkg/query")
async def api_vkg_query(req: SparqlQueryRequest) -> dict[str, Any]:
    try:
        return await execute_vkg_query(req.sparql)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.error("VKG query failed: {}", exc)
        raise HTTPException(status_code=502, detail=str(exc)) from exc


# ─── Scenario Controls (Shock Injection & Clean Reset) ────────────────────────


@app.post("/api/scenarios/inject-shock")
def api_inject_shock(req: ShockRequest) -> dict[str, Any]:
    try:
        return inject_bearing_shock(req.asset_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/scenarios/reset")
def api_reset_scenario() -> dict[str, Any]:
    summary = seed_database(regenerate_aas=False)
    return {"ok": True, "summary": summary}


@app.post("/api/demo/reset")
def api_demo_reset(req: DemoResetRequest | None = None) -> dict[str, Any]:
    """Audit-preserving, idempotent replay reset for executive demos & guided tours.

    Resets only business tables (aas/telemetry/mes/erp) while keeping `audit.prov_operations`
    and its SHA-256 PROV-O hash chain intact. Switches Ontop semantic version ONLY if
    `target_version` differs from the active version, serialized under `EVOLUTION_LOCK`.
    """
    target_version = req.target_version if req else None
    if target_version is not None and target_version not in ALLOWED_SEMANTIC_VERSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"非法目标语义版本 {target_version}，仅允许 {ALLOWED_SEMANTIC_VERSIONS}",
        )

    t0 = time.perf_counter()
    switched_version = False
    with EVOLUTION_LOCK:
        summary = reset_business_state()
        current_version = get_active_semantic_version()
        if target_version is not None and target_version != current_version:
            action = "evolve-rollback" if target_version == "v1.0" else "evolve-apply"
            try:
                trigger_cli_evolution(action, target_version, _already_locked=True)
                switched_version = True
            except Exception as exc:
                logger.error("Demo reset semantic switch failed: {}", exc)
                raise HTTPException(status_code=500, detail=str(exc)) from exc

        ontop_ok, ontop_detail = check_ontop_ready()
        if not ontop_ok:
            raise HTTPException(
                status_code=503,
                detail=f"复位后 Ontop 查询探针未就绪: {ontop_detail}",
            )

        active_version = get_active_semantic_version()
        overview = api_overview()
        audit_chain = verify_prov_hash_chain()

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    logger.info(
        "Demo reset ok (audit preserved, switched_version={}, active={}, elapsed={}ms, audit_ops={})",
        switched_version,
        active_version,
        elapsed_ms,
        audit_chain.get("checked_count", 0),
    )
    return {
        "ok": True,
        "switched_version": switched_version,
        "active_version": active_version,
        "elapsed_ms": elapsed_ms,
        "ontop_ready": ontop_ok,
        "ontop_detail": ontop_detail,
        "summary": summary,
        "overview": overview,
        "audit_chain": audit_chain,
    }


# ─── Kinetic Dynamic Ontology Actions (SHACL Guardrail + PROV-O) ──────────────


@app.post("/api/actions/schedule-maintenance")
def api_schedule_maintenance(req: ScheduleMaintenanceRequest) -> Any:
    try:
        res = execute_schedule_maintenance(req)
        if not res["ok"]:
            return JSONResponse(status_code=422, content=res)
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/reroute-order")
def api_reroute_order(req: RerouteOrderRequest) -> Any:
    try:
        res = execute_reroute_order(req)
        if not res["ok"]:
            return JSONResponse(status_code=422, content=res)
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/actions/reserve-part")
def api_reserve_part(req: ReserveSparePartRequest) -> Any:
    try:
        res = execute_reserve_spare_part(req)
        if not res["ok"]:
            return JSONResponse(status_code=422, content=res)
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ─── PROV-O Audit Log, Hash-Chain Verify & One-Click Rollback ─────────────────


@app.get("/api/audit/operations")
def api_audit_operations(limit: int = 50) -> dict[str, Any]:
    return {
        "operations": list_prov_operations(limit=limit),
        "chain": verify_prov_hash_chain(),
    }


@app.get("/api/audit/verify-chain")
def api_audit_verify_chain() -> dict[str, Any]:
    return verify_prov_hash_chain()


@app.post("/api/audit/rollback/{op_id}")
def api_audit_rollback(op_id: str, req: RollbackRequest | None = None) -> dict[str, Any]:
    actor = req.actor if req else "plant-ops-director"
    try:
        return rollback_operation(op_id=op_id, actor=actor)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


# ─── Online Schema Evolution (v1.0 <-> v1.1) ──────────────────────────────────


@app.get("/api/evolution/status")
def api_evolution_status() -> dict[str, Any]:
    return get_evolution_status()


@app.post("/api/evolution/inject-source")
def api_evolution_inject_source() -> dict[str, Any]:
    return inject_energy_carbon_source()


@app.post("/api/evolution/discover")
def api_evolution_discover() -> dict[str, Any]:
    try:
        return discover_and_generate_v11()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/evolution/validate")
def api_evolution_validate() -> dict[str, Any]:
    try:
        return validate_v11_candidate()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/evolution/apply")
def api_evolution_apply(req: EvolutionSwitchRequest | None = None) -> dict[str, Any]:
    version = req.version if req else "v1.1"
    try:
        return trigger_cli_evolution("evolve-apply", version)
    except Exception as exc:
        logger.error("Evolution apply failed: {}", exc)
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/evolution/rollback")
def api_evolution_rollback(req: EvolutionSwitchRequest | None = None) -> dict[str, Any]:
    version = req.version if req else "v1.0"
    try:
        return trigger_cli_evolution("evolve-rollback", version)
    except Exception as exc:
        logger.error("Evolution rollback failed: {}", exc)
        raise HTTPException(status_code=400, detail=str(exc)) from exc
