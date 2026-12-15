"""Kinetic Ontology Actions, Fault Injection, State Reader, and PROV-O Rollback.

Every mutating action executes inside ONE PostgreSQL transaction (using role `app_rw`):
  1. `SELECT ... FOR UPDATE` locks all affected rows.
  2. `pandapower` pre-simulates candidate post-action AC power flow (when grid state changes).
  3. `rdflib` builds an in-memory evaluation graph validated in-process by `pyshacl`
     against the currently active semantic version's `shapes.ttl` (NEVER via Ontop HTTP).
  4. On ANY SHACL Violation: immediate `conn.rollback()`, zero DB writes, returns structured violations.
  5. On full conformance: applies DB updates, appends SHA-256 hash-chained PROV-O audit row, commits.
"""

from __future__ import annotations

import uuid
from typing import Any

import psycopg
from loguru import logger
from pydantic import BaseModel, Field

from backend.audit import append_prov_record, generate_op_id
from backend.config import APP_RW_DSN
from backend.shacl_guard import (
    build_load_shed_graph,
    build_tie_switch_graph,
    build_v2g_discharge_graph,
    build_work_order_graph,
    validate_data_graph,
)
from backend.sim import (
    BUS_METADATA,
    CRITICAL_BUS_IDS,
    persist_sim_result,
    run_ac_power_flow,
    seed_database,
)

# -----------------------------------------------------------------------------
# Predefined Fault Scenarios
# -----------------------------------------------------------------------------
FAULT_SCENARIOS: dict[str, dict[str, Any]] = {
    "summer_peak_l6_trip": {
        "name": "夏季高峰负荷 1.45× + 主干线 L06 (B06-B07) 故障跳闸",
        "load_multiplier": 1.45,
        "tripped_lines": [6],
        "description": "迎峰度夏晚高峰（1.45× 负荷），主干馈线 L06 发生短路跳闸，导致下游 B07-B17 共 11 座母线失电（含市第一人民医院与轨交牵引站），南区支线进入高负载预警。",
    },
    "extreme_peak_l6_trip": {
        "name": "极端高温负荷 1.55× + 主干线 L06 跳闸",
        "load_multiplier": 1.55,
        "tripped_lines": [6],
        "description": "极端高温冲击（1.55× 负荷）叠加 L06 跳闸，南区支线逼近过载，需组合切负荷/V2G 支撑与联络转供。",
    },
    "south_heavy_overload": {
        "name": "南区支线高峰过载 1.62×（无断线）",
        "load_multiplier": 1.62,
        "tripped_lines": [],
        "description": "全网 1.62× 重载，南区支线 L24/L25 超过 85% 负载率告警，可通过有序切除三级非关键负荷或 V2G 反向放电缓解。",
    },
}


# -----------------------------------------------------------------------------
# Strongly Typed Pydantic Action Schemas
# -----------------------------------------------------------------------------
class FaultInjectRequest(BaseModel):
    scenario_id: str = Field(default="summer_peak_l6_trip")
    load_multiplier: float | None = Field(default=None, ge=0.5, le=2.2)
    tripped_lines: list[int] | None = None


class SwitchTieLineRequest(BaseModel):
    line_id: int = Field(..., ge=0, le=36)
    close: bool = True
    operator: str = Field(default="dispatcher-01", min_length=1, max_length=64)
    reason: str = Field(default="", max_length=240)


class ShedLoadRequest(BaseModel):
    bus_id: int = Field(..., ge=0, le=32)
    shed_mw: float = Field(..., gt=0.0, le=2.0)
    operator: str = Field(default="dispatcher-01", min_length=1, max_length=64)
    reason: str = Field(default="", max_length=240)


class DispatchWorkOrderRequest(BaseModel):
    target_line_id: int | None = Field(default=6, ge=0, le=36)
    target_bus_id: int | None = Field(default=8, ge=0, le=32)
    crew_id: str = Field(..., min_length=1, max_length=32)
    part_id: str | None = Field(default="PART-CB10", max_length=32)
    part_qty: int = Field(default=1, ge=0, le=20)
    priority: str = Field(default="P1", pattern="^(P1|P2|P3)$")
    summary: str = Field(default="主干线 L06 跳闸紧急抢修", min_length=1, max_length=240)
    operator: str = Field(default="dispatcher-01", min_length=1, max_length=64)


class V2GDischargeRequest(BaseModel):
    hub_id: str = Field(..., min_length=1, max_length=32)
    discharge_mw: float = Field(..., gt=0.0, le=2.0)
    operator: str = Field(default="dispatcher-01", min_length=1, max_length=64)
    reason: str = Field(default="", max_length=240)


class ActionConflictError(Exception):
    """Raised when rollback row_version verification detects concurrent or newer modifications."""


# -----------------------------------------------------------------------------
# Internal Helpers
# -----------------------------------------------------------------------------
def _get_active_version(conn: psycopg.Connection) -> str:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT version_id FROM audit.semantic_version_state WHERE is_active = TRUE LIMIT 1"
        )
        row = cur.fetchone()
        return str(row[0]) if row else "v1.0"


def _table_exists(conn: psycopg.Connection, schema: str, table: str) -> bool:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT EXISTS (
                SELECT 1 FROM information_schema.tables
                WHERE table_schema = %s AND table_name = %s
            )
            """,
            (schema, table),
        )
        return bool(cur.fetchone()[0])


def _lock_sim_state(conn: psycopg.Connection) -> dict[str, Any]:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT scenario_name, load_multiplier, tripped_lines_json, closed_ties_json,
                   shed_loads_json, v2g_dispatch_json, total_load_mw, total_loss_mw,
                   min_vm_pu, max_loading_percent, converged, row_version
            FROM scada.sim_state
            WHERE state_id = 1
            FOR UPDATE
            """
        )
        row = cur.fetchone()
        if not row:
            raise RuntimeError("scada.sim_state not seeded; run `cli.py seed` first.")
        return {
            "scenario_name": row[0],
            "load_multiplier": float(row[1]),
            "tripped_lines": [int(x) for x in (row[2] or [])],
            "closed_ties": [int(x) for x in (row[3] or [])],
            "shed_loads": {int(k): float(v) for k, v in (row[4] or {}).items()},
            "v2g_dispatch": {int(k): float(v) for k, v in (row[5] or {}).items()},
            "total_load_mw": float(row[6]),
            "total_loss_mw": float(row[7]),
            "min_vm_pu": float(row[8]),
            "max_loading_percent": float(row[9]),
            "converged": bool(row[10]),
            "row_version": int(row[11]),
        }


def _get_sim_state_row_version(conn: psycopg.Connection) -> int:
    with conn.cursor() as cur:
        cur.execute("SELECT row_version FROM scada.sim_state WHERE state_id = 1")
        return int(cur.fetchone()[0])


# -----------------------------------------------------------------------------
# Live Grid Snapshot (for 3D Stage + Dashboard KPIs + Inspector)
# -----------------------------------------------------------------------------
def get_grid_snapshot(dsn: str = APP_RW_DSN) -> dict[str, Any]:
    """Read complete multi-schema snapshot (pms + scada + erp + audit + optional der)."""
    with psycopg.connect(dsn) as conn:
        active_version = _get_active_version(conn)
        has_v2g = _table_exists(conn, "der", "v2g_charging_hubs")

        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT substation_id, name, nominal_kv, rated_mva, region, x_pos, z_pos
                FROM pms.substations
                LIMIT 1
                """
            )
            sub_row = cur.fetchone()
            substation = (
                {
                    "substation_id": sub_row[0],
                    "name": sub_row[1],
                    "nominal_kv": float(sub_row[2]),
                    "rated_mva": float(sub_row[3]),
                    "region": sub_row[4],
                    "x_pos": float(sub_row[5]),
                    "z_pos": float(sub_row[6]),
                }
                if sub_row
                else None
            )

            cur.execute(
                """
                SELECT b.bus_id, b.cim_mrid, b.name, b.feeder_zone, b.nominal_kv,
                       b.load_tier, b.customer_name, b.customer_type, b.base_p_mw,
                       b.curtailable_mw, b.x_pos, b.z_pos,
                       t.vm_pu, t.va_degree, t.p_mw, t.q_mvar, t.voltage_status,
                       t.is_energized, t.row_version
                FROM pms.buses b
                JOIN scada.bus_telemetry t ON t.bus_id = b.bus_id
                ORDER BY b.bus_id ASC
                """
            )
            buses = [
                {
                    "bus_id": int(r[0]),
                    "cim_mrid": r[1],
                    "name": r[2],
                    "feeder_zone": r[3],
                    "nominal_kv": float(r[4]),
                    "load_tier": int(r[5]),
                    "customer_name": r[6],
                    "customer_type": r[7],
                    "base_p_mw": float(r[8]),
                    "curtailable_mw": float(r[9]),
                    "x_pos": float(r[10]),
                    "z_pos": float(r[11]),
                    "vm_pu": float(r[12]),
                    "va_degree": float(r[13]),
                    "p_mw": float(r[14]),
                    "q_mvar": float(r[15]),
                    "voltage_status": r[16],
                    "is_energized": bool(r[17]),
                    "row_version": int(r[18]),
                }
                for r in cur.fetchall()
            ]

            cur.execute(
                """
                SELECT l.line_id, l.cim_mrid, l.name, l.from_bus_id, l.to_bus_id,
                       l.length_km, l.max_i_ka, l.is_tie_switch, l.normal_closed,
                       t.is_closed, t.loading_percent, t.i_from_ka, t.p_from_mw,
                       t.q_from_mvar, t.pl_mw, t.line_status, t.row_version
                FROM pms.lines l
                JOIN scada.line_telemetry t ON t.line_id = l.line_id
                ORDER BY l.line_id ASC
                """
            )
            lines = [
                {
                    "line_id": int(r[0]),
                    "cim_mrid": r[1],
                    "name": r[2],
                    "from_bus_id": int(r[3]),
                    "to_bus_id": int(r[4]),
                    "length_km": float(r[5]),
                    "max_i_ka": float(r[6]),
                    "is_tie_switch": bool(r[7]),
                    "normal_closed": bool(r[8]),
                    "is_closed": bool(r[9]),
                    "loading_percent": float(r[10]),
                    "i_from_ka": float(r[11]),
                    "p_from_mw": float(r[12]),
                    "q_from_mvar": float(r[13]),
                    "pl_mw": float(r[14]),
                    "line_status": r[15],
                    "row_version": int(r[16]),
                }
                for r in cur.fetchall()
            ]

            cur.execute(
                """
                SELECT scenario_name, load_multiplier, tripped_lines_json, closed_ties_json,
                       shed_loads_json, v2g_dispatch_json, total_load_mw, total_loss_mw,
                       min_vm_pu, max_loading_percent, converged, updated_at, row_version
                FROM scada.sim_state
                WHERE state_id = 1
                """
            )
            sr = cur.fetchone()
            sim_state = (
                {
                    "scenario_name": sr[0],
                    "load_multiplier": float(sr[1]),
                    "tripped_lines": sr[2] or [],
                    "closed_ties": sr[3] or [],
                    "shed_loads": sr[4] or {},
                    "v2g_dispatch": sr[5] or {},
                    "total_load_mw": float(sr[6]),
                    "total_loss_mw": float(sr[7]),
                    "min_vm_pu": float(sr[8]),
                    "max_loading_percent": float(sr[9]),
                    "converged": bool(sr[10]),
                    "updated_at": sr[11].isoformat(),
                    "row_version": int(sr[12]),
                }
                if sr
                else None
            )

            cur.execute(
                """
                SELECT event_id, event_code, severity, target_type, target_id,
                       description, metric_value, created_at
                FROM scada.grid_events
                ORDER BY event_id DESC
                LIMIT 30
                """
            )
            events = [
                {
                    "event_id": int(r[0]),
                    "event_code": r[1],
                    "severity": r[2],
                    "target_type": r[3],
                    "target_id": r[4],
                    "description": r[5],
                    "metric_value": float(r[6]) if r[6] is not None else None,
                    "created_at": r[7].isoformat(),
                }
                for r in cur.fetchall()
            ]

            cur.execute(
                """
                SELECT crew_id, name, qualification, station_zone, on_duty, available, eta_minutes, row_version
                FROM erp.crews
                ORDER BY crew_id ASC
                """
            )
            crews = [
                {
                    "crew_id": r[0],
                    "name": r[1],
                    "qualification": r[2],
                    "station_zone": r[3],
                    "on_duty": bool(r[4]),
                    "available": bool(r[5]),
                    "eta_minutes": int(r[6]),
                    "row_version": int(r[7]),
                }
                for r in cur.fetchall()
            ]

            cur.execute(
                """
                SELECT part_id, name, part_type, warehouse, stock_qty, unit_cost_cny, row_version
                FROM erp.spare_parts
                ORDER BY part_id ASC
                """
            )
            spare_parts = [
                {
                    "part_id": r[0],
                    "name": r[1],
                    "part_type": r[2],
                    "warehouse": r[3],
                    "stock_qty": int(r[4]),
                    "unit_cost_cny": float(r[5]),
                    "row_version": int(r[6]),
                }
                for r in cur.fetchall()
            ]

            cur.execute(
                """
                SELECT order_id, target_line_id, target_bus_id, crew_id, part_id, part_qty,
                       priority, status, summary, created_at, row_version
                FROM erp.work_orders
                ORDER BY created_at DESC
                LIMIT 20
                """
            )
            work_orders = [
                {
                    "order_id": r[0],
                    "target_line_id": r[1],
                    "target_bus_id": r[2],
                    "crew_id": r[3],
                    "part_id": r[4],
                    "part_qty": int(r[5]),
                    "priority": r[6],
                    "status": r[7],
                    "summary": r[8],
                    "created_at": r[9].isoformat(),
                    "row_version": int(r[10]),
                }
                for r in cur.fetchall()
            ]

            v2g_hubs: list[dict[str, Any]] = []
            if has_v2g:
                cur.execute(
                    """
                    SELECT h.hub_id, h.name, h.connected_bus_id, h.rated_capacity_mwh,
                           h.max_discharge_mw, h.current_discharge_mw, h.soc_percent,
                           h.charger_count, h.hub_status, h.row_version,
                           b.x_pos, b.z_pos, b.customer_name
                    FROM der.v2g_charging_hubs h
                    JOIN pms.buses b ON b.bus_id = h.connected_bus_id
                    ORDER BY h.hub_id ASC
                    """
                )
                v2g_hubs = [
                    {
                        "hub_id": r[0],
                        "name": r[1],
                        "connected_bus_id": int(r[2]),
                        "rated_capacity_mwh": float(r[3]),
                        "max_discharge_mw": float(r[4]),
                        "current_discharge_mw": float(r[5]),
                        "soc_percent": float(r[6]),
                        "charger_count": int(r[7]),
                        "hub_status": r[8],
                        "row_version": int(r[9]),
                        "x_pos": float(r[10]),
                        "z_pos": float(r[11]),
                        "customer_name": r[12],
                    }
                    for r in cur.fetchall()
                ]

        deenergized_count = sum(1 for b in buses if not b["is_energized"])
        critical_deenergized = sum(
            1 for b in buses if b["load_tier"] == 1 and not b["is_energized"]
        )
        overloaded_count = sum(1 for l in lines if l["line_status"] == "OVERLOAD")
        warning_count = sum(1 for l in lines if l["line_status"] == "WARNING")
        tripped_count = sum(1 for l in lines if l["line_status"] == "FAULT_TRIP")
        critical_vms = [b["vm_pu"] for b in buses if b["load_tier"] == 1 and b["is_energized"]]
        min_critical_vm = 0.0 if critical_deenergized > 0 else (min(critical_vms) if critical_vms else 1.0)

        return {
            "semantic_version": active_version,
            "has_v2g_table": has_v2g,
            "v2g_visible_in_vkg": has_v2g and active_version == "v1.1",
            "substation": substation,
            "sim_state": sim_state,
            "kpis": {
                "total_load_mw": sim_state["total_load_mw"] if sim_state else 0.0,
                "total_loss_mw": sim_state["total_loss_mw"] if sim_state else 0.0,
                "min_vm_pu": sim_state["min_vm_pu"] if sim_state else 1.0,
                "min_critical_vm_pu": round(min_critical_vm, 4),
                "max_loading_percent": sim_state["max_loading_percent"] if sim_state else 0.0,
                "deenergized_buses": deenergized_count,
                "deenergized_critical_buses": critical_deenergized,
                "overloaded_lines": overloaded_count,
                "warning_lines": warning_count,
                "tripped_lines": tripped_count,
                "v2g_hub_count": len(v2g_hubs),
            },
            "buses": buses,
            "lines": lines,
            "events": events,
            "crews": crews,
            "spare_parts": spare_parts,
            "work_orders": work_orders,
            "v2g_hubs": v2g_hubs,
        }


# -----------------------------------------------------------------------------
# Fault Injection & Baseline Reset
# -----------------------------------------------------------------------------
def inject_fault(req: FaultInjectRequest, dsn: str = APP_RW_DSN) -> dict[str, Any]:
    """Inject a distribution grid fault, recompute AC power flow via pandapower, and persist to scada."""
    preset = FAULT_SCENARIOS.get(req.scenario_id)
    if preset:
        load_mult = req.load_multiplier if req.load_multiplier is not None else preset["load_multiplier"]
        tripped = req.tripped_lines if req.tripped_lines is not None else list(preset["tripped_lines"])
        scenario_name = preset["name"]
    else:
        load_mult = req.load_multiplier if req.load_multiplier is not None else 1.45
        tripped = req.tripped_lines if req.tripped_lines is not None else [6]
        scenario_name = f"自定义故障场景 ({load_mult:.2f}× 负荷, 跳闸线路 {tripped})"

    sim = run_ac_power_flow(
        load_multiplier=load_mult,
        tripped_lines=tripped,
        closed_ties=[],
        shed_loads={},
        v2g_dispatch={},
    )
    if not sim.converged:
        raise RuntimeError("故障场景潮流计算未收敛，请调整负荷倍率。")

    with psycopg.connect(dsn) as conn:
        # Reset any active V2G dispatch values if der table exists
        if _table_exists(conn, "der", "v2g_charging_hubs"):
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE der.v2g_charging_hubs SET current_discharge_mw = 0.0, row_version = row_version + 1"
                )
        persist_sim_result(
            conn=conn,
            sim=sim,
            scenario_name=scenario_name,
            load_multiplier=load_mult,
            tripped_lines=tripped,
            closed_ties=[],
            shed_loads={},
            v2g_dispatch={},
            replace_events=True,
        )
        conn.commit()

    logger.info(
        f"Injected fault '{scenario_name}': max_loading={sim.max_loading_percent}%, "
        f"deenergized={len(sim.deenergized_buses)} (critical={len(sim.deenergized_critical_buses)})"
    )
    return {
        "scenario_name": scenario_name,
        "load_multiplier": load_mult,
        "tripped_lines": tripped,
        "max_loading_percent": sim.max_loading_percent,
        "min_vm_pu": sim.min_vm_pu,
        "deenergized_buses": sim.deenergized_buses,
        "deenergized_critical_buses": sim.deenergized_critical_buses,
        "events_count": len(sim.events),
    }


def reset_grid_to_baseline(dsn: str = APP_RW_DSN) -> dict[str, Any]:
    """Reset PMS/SCADA/ERP to healthy 1.0x baseline (preserving audit chain & V2G table if present)."""
    sim = seed_database(dsn, reset_audit=False)
    with psycopg.connect(dsn) as conn:
        if _table_exists(conn, "der", "v2g_charging_hubs"):
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE der.v2g_charging_hubs SET current_discharge_mw = 0.0, row_version = row_version + 1"
                )
            conn.commit()
    return {
        "status": "reset",
        "total_load_mw": sim.total_load_mw,
        "min_vm_pu": sim.min_vm_pu,
        "max_loading_percent": sim.max_loading_percent,
    }


# -----------------------------------------------------------------------------
# Kinetic Action 1: Tie-Switch Transfer (switch_tie_line)
# -----------------------------------------------------------------------------
def execute_switch_tie_line(req: SwitchTieLineRequest, dsn: str = APP_RW_DSN) -> dict[str, Any]:
    """Atomically pre-simulate tie-switch transfer, enforce SHACL guardrails, commit & log PROV-O."""
    with psycopg.connect(dsn) as conn:
        active_version = _get_active_version(conn)
        sim_before = _lock_sim_state(conn)

        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT l.line_id, l.name, l.is_tie_switch, t.is_closed, t.row_version
                FROM pms.lines l
                JOIN scada.line_telemetry t ON t.line_id = l.line_id
                WHERE l.line_id = %s
                FOR UPDATE OF t
                """,
                (req.line_id,),
            )
            line_row = cur.fetchone()
            if not line_row:
                conn.rollback()
                raise ValueError(f"Line {req.line_id} does not exist.")
            _, line_name, is_tie, currently_closed, line_rv_before = line_row

        candidate_ties = set(sim_before["closed_ties"])
        if req.close:
            candidate_ties.add(req.line_id)
        else:
            candidate_ties.discard(req.line_id)

        # Pre-simulate post-action AC power flow using pandapower BEFORE touching DB
        sim_preview = run_ac_power_flow(
            load_multiplier=sim_before["load_multiplier"],
            tripped_lines=sim_before["tripped_lines"],
            closed_ties=sorted(candidate_ties),
            shed_loads=sim_before["shed_loads"],
            v2g_dispatch=sim_before["v2g_dispatch"],
        )

        # Assemble temporary RDF graph and run pyshacl strictly in-transaction
        eval_graph = build_tie_switch_graph(
            line_id=req.line_id,
            is_tie_switch=bool(is_tie),
            converged=sim_preview.converged,
            max_loading_percent=sim_preview.max_loading_percent,
            min_critical_vm_pu=sim_preview.min_critical_vm_pu,
            deenergized_critical_count=len(sim_preview.deenergized_critical_buses),
        )
        shacl_report = validate_data_graph(eval_graph, active_version)

        simulated_metrics = {
            "converged": sim_preview.converged,
            "max_loading_percent": sim_preview.max_loading_percent,
            "min_vm_pu": sim_preview.min_vm_pu,
            "min_critical_vm_pu": sim_preview.min_critical_vm_pu,
            "deenergized_buses": sim_preview.deenergized_buses,
            "deenergized_critical_buses": sim_preview.deenergized_critical_buses,
            "overloaded_lines": sim_preview.overloaded_lines,
        }

        if not shacl_report["conforms"]:
            # STRICT GATE: immediately rollback transaction, ZERO DB mutations!
            conn.rollback()
            logger.warning(
                f"SHACL REJECTED switch_tie_line(line={req.line_id}): "
                f"{[v['message'] for v in shacl_report['violations']]}"
            )
            return {
                "committed": False,
                "status": "REJECTED_SHACL",
                "action_type": "switch_tie_line",
                "semantic_version": active_version,
                "target": line_name,
                "simulated_metrics": simulated_metrics,
                "shacl_report": shacl_report,
                "prov": None,
                "message": "SHACL 安全护栏拦截：已立即回滚事务，数据库零写入。",
            }

        # All SHACL rules passed -> persist pandapower results + append PROV-O audit record
        op_id = generate_op_id("TIE")
        new_scenario = f"{sim_before['scenario_name']} → 合环转供 {line_name}" if req.close else f"{sim_before['scenario_name']} → 断开联络 {line_name}"
        persist_sim_result(
            conn=conn,
            sim=sim_preview,
            scenario_name=new_scenario,
            load_multiplier=sim_before["load_multiplier"],
            tripped_lines=sim_before["tripped_lines"],
            closed_ties=sorted(candidate_ties),
            shed_loads=sim_before["shed_loads"],
            v2g_dispatch=sim_before["v2g_dispatch"],
            replace_events=True,
        )

        sim_rv_after = _get_sim_state_row_version(conn)
        with conn.cursor() as cur:
            cur.execute("SELECT row_version FROM scada.line_telemetry WHERE line_id = %s", (req.line_id,))
            line_rv_after = int(cur.fetchone()[0])

        before_state = {
            "sim_state": {
                "scenario_name": sim_before["scenario_name"],
                "load_multiplier": sim_before["load_multiplier"],
                "tripped_lines": sim_before["tripped_lines"],
                "closed_ties": sim_before["closed_ties"],
                "shed_loads": {str(k): v for k, v in sim_before["shed_loads"].items()},
                "v2g_dispatch": {str(k): v for k, v in sim_before["v2g_dispatch"].items()},
            },
            "line_id": req.line_id,
            "is_closed": bool(currently_closed),
            "row_versions": {
                "sim_state": sim_before["row_version"],
                f"line_telemetry_{req.line_id}": int(line_rv_before),
            },
        }
        after_state = {
            "sim_state": {
                "scenario_name": new_scenario,
                "load_multiplier": sim_before["load_multiplier"],
                "tripped_lines": sim_before["tripped_lines"],
                "closed_ties": sorted(candidate_ties),
                "shed_loads": {str(k): v for k, v in sim_before["shed_loads"].items()},
                "v2g_dispatch": {str(k): v for k, v in sim_before["v2g_dispatch"].items()},
            },
            "line_id": req.line_id,
            "is_closed": bool(req.close),
            "simulated_metrics": simulated_metrics,
            "row_versions": {
                "sim_state": sim_rv_after,
                f"line_telemetry_{req.line_id}": line_rv_after,
            },
        }

        prov = append_prov_record(
            conn,
            op_id=op_id,
            action_type="switch_tie_line",
            status="COMMITTED",
            semantic_version=active_version,
            operator=req.operator,
            entity_uri=f"http://vkg.demo/grid/line/{req.line_id}",
            payload=req.model_dump(),
            before_state=before_state,
            after_state=after_state,
            shacl_report=shacl_report,
        )
        conn.commit()
        logger.info(f"COMMITTED switch_tie_line(line={req.line_id}) op_id={op_id}")
        return {
            "committed": True,
            "status": "COMMITTED",
            "action_type": "switch_tie_line",
            "semantic_version": active_version,
            "target": line_name,
            "simulated_metrics": simulated_metrics,
            "shacl_report": shacl_report,
            "prov": prov,
            "message": f"SHACL 护栏全量通过，已完成 {line_name} 转供合闸并写入 PROV-O 审计链。",
        }


# -----------------------------------------------------------------------------
# Kinetic Action 2: Non-Critical Load Shedding (shed_noncritical_load)
# -----------------------------------------------------------------------------
def execute_shed_load(req: ShedLoadRequest, dsn: str = APP_RW_DSN) -> dict[str, Any]:
    """Atomically evaluate and execute non-critical load shedding under SHACL Tier-1 protection."""
    with psycopg.connect(dsn) as conn:
        active_version = _get_active_version(conn)
        sim_before = _lock_sim_state(conn)

        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT b.bus_id, b.name, b.customer_name, b.load_tier, b.curtailable_mw, t.row_version
                FROM pms.buses b
                JOIN scada.bus_telemetry t ON t.bus_id = b.bus_id
                WHERE b.bus_id = %s
                FOR UPDATE OF t
                """,
                (req.bus_id,),
            )
            bus_row = cur.fetchone()
            if not bus_row:
                conn.rollback()
                raise ValueError(f"Bus {req.bus_id} does not exist.")
            _, bus_name, customer_name, load_tier, curtailable_mw, bus_rv_before = bus_row

        candidate_shed = dict(sim_before["shed_loads"])
        new_bus_shed = round(candidate_shed.get(req.bus_id, 0.0) + req.shed_mw, 4)
        exceeds_curtailable = new_bus_shed > float(curtailable_mw) + 1e-6
        candidate_shed[req.bus_id] = new_bus_shed

        sim_preview = run_ac_power_flow(
            load_multiplier=sim_before["load_multiplier"],
            tripped_lines=sim_before["tripped_lines"],
            closed_ties=sim_before["closed_ties"],
            shed_loads=candidate_shed,
            v2g_dispatch=sim_before["v2g_dispatch"],
        )

        eval_graph = build_load_shed_graph(
            bus_id=req.bus_id,
            load_tier=int(load_tier),
            shed_mw=req.shed_mw,
            exceeds_curtailable=exceeds_curtailable,
            converged=sim_preview.converged,
        )
        shacl_report = validate_data_graph(eval_graph, active_version)

        simulated_metrics = {
            "converged": sim_preview.converged,
            "max_loading_percent": sim_preview.max_loading_percent,
            "min_vm_pu": sim_preview.min_vm_pu,
            "min_critical_vm_pu": sim_preview.min_critical_vm_pu,
            "total_load_mw": sim_preview.total_load_mw,
            "curtailable_limit_mw": float(curtailable_mw),
            "target_load_tier": int(load_tier),
        }

        if not shacl_report["conforms"]:
            conn.rollback()
            logger.warning(f"SHACL REJECTED shed_noncritical_load(bus={req.bus_id}): {shacl_report['violations']}")
            return {
                "committed": False,
                "status": "REJECTED_SHACL",
                "action_type": "shed_noncritical_load",
                "semantic_version": active_version,
                "target": f"{bus_name} ({customer_name})",
                "simulated_metrics": simulated_metrics,
                "shacl_report": shacl_report,
                "prov": None,
                "message": "SHACL 护栏拦截切负荷请求：已回滚事务，数据库零写入。",
            }

        op_id = generate_op_id("SHED")
        new_scenario = f"{sim_before['scenario_name']} → 有序切负荷 B{req.bus_id:02d} (-{req.shed_mw:.2f}MW)"
        persist_sim_result(
            conn=conn,
            sim=sim_preview,
            scenario_name=new_scenario,
            load_multiplier=sim_before["load_multiplier"],
            tripped_lines=sim_before["tripped_lines"],
            closed_ties=sim_before["closed_ties"],
            shed_loads=candidate_shed,
            v2g_dispatch=sim_before["v2g_dispatch"],
            replace_events=True,
        )

        sim_rv_after = _get_sim_state_row_version(conn)
        with conn.cursor() as cur:
            cur.execute("SELECT row_version FROM scada.bus_telemetry WHERE bus_id = %s", (req.bus_id,))
            bus_rv_after = int(cur.fetchone()[0])

        before_state = {
            "sim_state": {
                "scenario_name": sim_before["scenario_name"],
                "load_multiplier": sim_before["load_multiplier"],
                "tripped_lines": sim_before["tripped_lines"],
                "closed_ties": sim_before["closed_ties"],
                "shed_loads": {str(k): v for k, v in sim_before["shed_loads"].items()},
                "v2g_dispatch": {str(k): v for k, v in sim_before["v2g_dispatch"].items()},
            },
            "bus_id": req.bus_id,
            "row_versions": {
                "sim_state": sim_before["row_version"],
                f"bus_telemetry_{req.bus_id}": int(bus_rv_before),
            },
        }
        after_state = {
            "sim_state": {
                "scenario_name": new_scenario,
                "load_multiplier": sim_before["load_multiplier"],
                "tripped_lines": sim_before["tripped_lines"],
                "closed_ties": sim_before["closed_ties"],
                "shed_loads": {str(k): v for k, v in candidate_shed.items()},
                "v2g_dispatch": {str(k): v for k, v in sim_before["v2g_dispatch"].items()},
            },
            "bus_id": req.bus_id,
            "simulated_metrics": simulated_metrics,
            "row_versions": {
                "sim_state": sim_rv_after,
                f"bus_telemetry_{req.bus_id}": bus_rv_after,
            },
        }

        prov = append_prov_record(
            conn,
            op_id=op_id,
            action_type="shed_noncritical_load",
            status="COMMITTED",
            semantic_version=active_version,
            operator=req.operator,
            entity_uri=f"http://vkg.demo/grid/bus/{req.bus_id}",
            payload=req.model_dump(),
            before_state=before_state,
            after_state=after_state,
            shacl_report=shacl_report,
        )
        conn.commit()
        logger.info(f"COMMITTED shed_noncritical_load(bus={req.bus_id}, mw={req.shed_mw}) op_id={op_id}")
        return {
            "committed": True,
            "status": "COMMITTED",
            "action_type": "shed_noncritical_load",
            "semantic_version": active_version,
            "target": f"{bus_name} ({customer_name})",
            "simulated_metrics": simulated_metrics,
            "shacl_report": shacl_report,
            "prov": prov,
            "message": f"已完成非关键负荷 {customer_name} 切除 {req.shed_mw:.2f} MW，并记录 PROV-O 审计链。",
        }


# -----------------------------------------------------------------------------
# Kinetic Action 3: Dispatch Maintenance Work Order (dispatch_maintenance_order)
# -----------------------------------------------------------------------------
def execute_dispatch_work_order(req: DispatchWorkOrderRequest, dsn: str = APP_RW_DSN) -> dict[str, Any]:
    """Atomically lock ERP crew & spare parts, enforce SHACL resource guardrails, commit & log PROV-O."""
    order_id = f"WO-{uuid.uuid4().hex[:8].upper()}"
    with psycopg.connect(dsn) as conn:
        active_version = _get_active_version(conn)

        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT crew_id, name, on_duty, available, row_version
                FROM erp.crews
                WHERE crew_id = %s
                FOR UPDATE
                """,
                (req.crew_id,),
            )
            crew_row = cur.fetchone()
            if not crew_row:
                conn.rollback()
                raise ValueError(f"Crew {req.crew_id} does not exist.")
            _, crew_name, crew_on_duty, crew_available, crew_rv_before = crew_row

            part_name = None
            stock_before = 0
            part_rv_before = 0
            sufficient_stock = True
            if req.part_id:
                cur.execute(
                    """
                    SELECT part_id, name, stock_qty, row_version
                    FROM erp.spare_parts
                    WHERE part_id = %s
                    FOR UPDATE
                    """,
                    (req.part_id,),
                )
                part_row = cur.fetchone()
                if not part_row:
                    conn.rollback()
                    raise ValueError(f"Spare part {req.part_id} does not exist.")
                _, part_name, stock_before, part_rv_before = part_row
                sufficient_stock = int(stock_before) >= int(req.part_qty)

        eval_graph = build_work_order_graph(
            order_id=order_id,
            crew_on_duty=bool(crew_on_duty),
            crew_available=bool(crew_available),
            sufficient_spare_stock=bool(sufficient_stock),
            part_qty=int(req.part_qty),
        )
        shacl_report = validate_data_graph(eval_graph, active_version)

        simulated_metrics = {
            "crew_id": req.crew_id,
            "crew_name": crew_name,
            "crew_on_duty": bool(crew_on_duty),
            "crew_available": bool(crew_available),
            "part_id": req.part_id,
            "part_name": part_name,
            "stock_before": int(stock_before),
            "requested_qty": int(req.part_qty),
        }

        if not shacl_report["conforms"]:
            conn.rollback()
            logger.warning(f"SHACL REJECTED dispatch_maintenance_order(crew={req.crew_id}): {shacl_report['violations']}")
            return {
                "committed": False,
                "status": "REJECTED_SHACL",
                "action_type": "dispatch_maintenance_order",
                "semantic_version": active_version,
                "target": f"{crew_name} / {part_name or '无备件'}",
                "simulated_metrics": simulated_metrics,
                "shacl_report": shacl_report,
                "prov": None,
                "message": "SHACL 护栏拦截检修派单：已回滚事务，数据库零写入。",
            }

        op_id = generate_op_id("WO")
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO erp.work_orders
                    (order_id, target_line_id, target_bus_id, crew_id, part_id, part_qty,
                     priority, status, summary, row_version)
                VALUES (%s, %s, %s, %s, %s, %s, %s, 'DISPATCHED', %s, 1)
                """,
                (
                    order_id,
                    req.target_line_id,
                    req.target_bus_id,
                    req.crew_id,
                    req.part_id,
                    req.part_qty,
                    req.priority,
                    req.summary,
                ),
            )
            cur.execute(
                """
                UPDATE erp.crews
                SET available = FALSE, row_version = row_version + 1
                WHERE crew_id = %s
                RETURNING row_version
                """,
                (req.crew_id,),
            )
            crew_rv_after = int(cur.fetchone()[0])

            part_rv_after = part_rv_before
            stock_after = stock_before
            if req.part_id and req.part_qty > 0:
                cur.execute(
                    """
                    UPDATE erp.spare_parts
                    SET stock_qty = stock_qty - %s, row_version = row_version + 1
                    WHERE part_id = %s
                    RETURNING stock_qty, row_version
                    """,
                    (req.part_qty, req.part_id),
                )
                stock_after, part_rv_after = cur.fetchone()
                stock_after = int(stock_after)
                part_rv_after = int(part_rv_after)

        before_state = {
            "order_id": order_id,
            "crew_id": req.crew_id,
            "crew_available": bool(crew_available),
            "part_id": req.part_id,
            "part_qty": int(req.part_qty),
            "stock_qty": int(stock_before),
            "row_versions": {
                "crew": int(crew_rv_before),
                "part": int(part_rv_before),
            },
        }
        after_state = {
            "order_id": order_id,
            "crew_id": req.crew_id,
            "crew_available": False,
            "part_id": req.part_id,
            "part_qty": int(req.part_qty),
            "stock_qty": int(stock_after),
            "row_versions": {
                "work_order": 1,
                "crew": crew_rv_after,
                "part": part_rv_after,
            },
        }

        prov = append_prov_record(
            conn,
            op_id=op_id,
            action_type="dispatch_maintenance_order",
            status="COMMITTED",
            semantic_version=active_version,
            operator=req.operator,
            entity_uri=f"http://vkg.demo/grid/workorder/{order_id}",
            payload=req.model_dump(),
            before_state=before_state,
            after_state=after_state,
            shacl_report=shacl_report,
        )
        conn.commit()
        logger.info(f"COMMITTED dispatch_maintenance_order({order_id}) op_id={op_id}")
        return {
            "committed": True,
            "status": "COMMITTED",
            "action_type": "dispatch_maintenance_order",
            "semantic_version": active_version,
            "target": f"{order_id} ({crew_name})",
            "simulated_metrics": {**simulated_metrics, "stock_after": stock_after, "order_id": order_id},
            "shacl_report": shacl_report,
            "prov": prov,
            "message": f"已派发抢修工单 {order_id} 至 {crew_name} 并扣减备件库存，PROV-O 已存证。",
        }


# -----------------------------------------------------------------------------
# Kinetic Action 4 (v1.1 Evolved): V2G Reverse Discharge (dispatch_v2g_discharge)
# -----------------------------------------------------------------------------
def execute_v2g_discharge(req: V2GDischargeRequest, dsn: str = APP_RW_DSN) -> dict[str, Any]:
    """Execute V2G reverse discharge guarded by evolved v1.1 SHACL rule (SOC >= 20%)."""
    with psycopg.connect(dsn) as conn:
        active_version = _get_active_version(conn)
        if active_version != "v1.1":
            conn.rollback()
            raise ValueError("V2G 反向放电动作要求当前语义版本为 v1.1（请先完成动态本体在线演化）。")
        if not _table_exists(conn, "der", "v2g_charging_hubs"):
            conn.rollback()
            raise ValueError("数据源表 der.v2g_charging_hubs 尚未接入。")

        sim_before = _lock_sim_state(conn)
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT hub_id, name, connected_bus_id, max_discharge_mw, current_discharge_mw,
                       soc_percent, hub_status, row_version
                FROM der.v2g_charging_hubs
                WHERE hub_id = %s
                FOR UPDATE
                """,
                (req.hub_id,),
            )
            row = cur.fetchone()
            if not row:
                conn.rollback()
                raise ValueError(f"V2G Hub {req.hub_id} does not exist.")
            _, hub_name, bus_id, max_mw, cur_mw, soc_pct, hub_status, hub_rv_before = row

        exceeds_max = float(req.discharge_mw) > float(max_mw) + 1e-6
        hub_online = str(hub_status).upper() == "ONLINE"

        candidate_v2g = dict(sim_before["v2g_dispatch"])
        candidate_v2g[int(bus_id)] = round(float(req.discharge_mw), 4)

        sim_preview = run_ac_power_flow(
            load_multiplier=sim_before["load_multiplier"],
            tripped_lines=sim_before["tripped_lines"],
            closed_ties=sim_before["closed_ties"],
            shed_loads=sim_before["shed_loads"],
            v2g_dispatch=candidate_v2g,
        )

        eval_graph = build_v2g_discharge_graph(
            hub_id=req.hub_id,
            soc_percent=float(soc_pct),
            exceeds_max_discharge=exceeds_max,
            hub_online=hub_online,
            converged=sim_preview.converged,
        )
        shacl_report = validate_data_graph(eval_graph, active_version)

        bus_vm_after = next((b["vm_pu"] for b in sim_preview.buses if b["bus_id"] == int(bus_id)), 0.0)
        simulated_metrics = {
            "hub_id": req.hub_id,
            "hub_name": hub_name,
            "connected_bus_id": int(bus_id),
            "soc_percent": float(soc_pct),
            "max_discharge_mw": float(max_mw),
            "requested_discharge_mw": float(req.discharge_mw),
            "bus_vm_pu_after": bus_vm_after,
            "max_loading_percent": sim_preview.max_loading_percent,
            "min_critical_vm_pu": sim_preview.min_critical_vm_pu,
        }

        if not shacl_report["conforms"]:
            conn.rollback()
            logger.warning(f"SHACL v1.1 REJECTED dispatch_v2g_discharge({req.hub_id}): {shacl_report['violations']}")
            return {
                "committed": False,
                "status": "REJECTED_SHACL",
                "action_type": "dispatch_v2g_discharge",
                "semantic_version": active_version,
                "target": f"{hub_name} (SOC {soc_pct:.1f}%)",
                "simulated_metrics": simulated_metrics,
                "shacl_report": shacl_report,
                "prov": None,
                "message": "v1.1 SHACL 护栏拦截 V2G 反向放电：已回滚事务，数据库零写入。",
            }

        op_id = generate_op_id("V2G")
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE der.v2g_charging_hubs
                SET current_discharge_mw = %s, row_version = row_version + 1
                WHERE hub_id = %s
                RETURNING row_version
                """,
                (req.discharge_mw, req.hub_id),
            )
            hub_rv_after = int(cur.fetchone()[0])

        new_scenario = f"{sim_before['scenario_name']} → V2G反向支撑 {hub_name} (+{req.discharge_mw:.2f}MW)"
        persist_sim_result(
            conn=conn,
            sim=sim_preview,
            scenario_name=new_scenario,
            load_multiplier=sim_before["load_multiplier"],
            tripped_lines=sim_before["tripped_lines"],
            closed_ties=sim_before["closed_ties"],
            shed_loads=sim_before["shed_loads"],
            v2g_dispatch=candidate_v2g,
            replace_events=True,
        )
        sim_rv_after = _get_sim_state_row_version(conn)

        before_state = {
            "sim_state": {
                "scenario_name": sim_before["scenario_name"],
                "load_multiplier": sim_before["load_multiplier"],
                "tripped_lines": sim_before["tripped_lines"],
                "closed_ties": sim_before["closed_ties"],
                "shed_loads": {str(k): v for k, v in sim_before["shed_loads"].items()},
                "v2g_dispatch": {str(k): v for k, v in sim_before["v2g_dispatch"].items()},
            },
            "hub_id": req.hub_id,
            "current_discharge_mw": float(cur_mw),
            "row_versions": {
                "sim_state": sim_before["row_version"],
                "v2g_hub": int(hub_rv_before),
            },
        }
        after_state = {
            "sim_state": {
                "scenario_name": new_scenario,
                "load_multiplier": sim_before["load_multiplier"],
                "tripped_lines": sim_before["tripped_lines"],
                "closed_ties": sim_before["closed_ties"],
                "shed_loads": {str(k): v for k, v in sim_before["shed_loads"].items()},
                "v2g_dispatch": {str(k): v for k, v in candidate_v2g.items()},
            },
            "hub_id": req.hub_id,
            "current_discharge_mw": float(req.discharge_mw),
            "row_versions": {
                "sim_state": sim_rv_after,
                "v2g_hub": hub_rv_after,
            },
        }

        prov = append_prov_record(
            conn,
            op_id=op_id,
            action_type="dispatch_v2g_discharge",
            status="COMMITTED",
            semantic_version=active_version,
            operator=req.operator,
            entity_uri=f"http://vkg.demo/grid/v2g/{req.hub_id}",
            payload=req.model_dump(),
            before_state=before_state,
            after_state=after_state,
            shacl_report=shacl_report,
        )
        conn.commit()
        logger.info(f"COMMITTED dispatch_v2g_discharge({req.hub_id}, {req.discharge_mw} MW) op_id={op_id}")
        return {
            "committed": True,
            "status": "COMMITTED",
            "action_type": "dispatch_v2g_discharge",
            "semantic_version": active_version,
            "target": f"{hub_name} (B{int(bus_id):02d})",
            "simulated_metrics": simulated_metrics,
            "shacl_report": shacl_report,
            "prov": prov,
            "message": f"v1.1 SHACL 护栏通过：{hub_name} 已启动 {req.discharge_mw:.2f} MW 反向放电并抬升母线电压至 {bus_vm_after:.4f} p.u.。",
        }


# -----------------------------------------------------------------------------
# One-Click PROV-O Rollback (with row_version conflict verification)
# -----------------------------------------------------------------------------
def _sim_state_matches_expected(sim_now: dict[str, Any], expected: dict[str, Any] | None) -> bool:
    if not expected:
        return False
    return (
        abs(float(sim_now["load_multiplier"]) - float(expected.get("load_multiplier", -1))) < 1e-9
        and sorted(int(x) for x in sim_now["tripped_lines"])
        == sorted(int(x) for x in (expected.get("tripped_lines") or []))
        and sorted(int(x) for x in sim_now["closed_ties"])
        == sorted(int(x) for x in (expected.get("closed_ties") or []))
        and {str(k): float(v) for k, v in (sim_now["shed_loads"] or {}).items()}
        == {str(k): float(v) for k, v in (expected.get("shed_loads") or {}).items()}
        and {str(k): float(v) for k, v in (sim_now["v2g_dispatch"] or {}).items()}
        == {str(k): float(v) for k, v in (expected.get("v2g_dispatch") or {}).items()}
    )


def rollback_operation(op_id: str, operator: str = "dispatcher-01", dsn: str = APP_RW_DSN) -> dict[str, Any]:
    """Verify current DB row_versions (or LIFO chained state) against recorded op_id after_state, restore before_state, append rollback PROV-O."""
    with psycopg.connect(dsn) as conn:
        active_version = _get_active_version(conn)
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT seq_id, op_id, action_type, status, rolled_back, entity_uri,
                       before_state_json, after_state_json
                FROM audit.prov_operations
                WHERE op_id = %s
                FOR UPDATE
                """,
                (op_id,),
            )
            op_row = cur.fetchone()
            if not op_row:
                conn.rollback()
                raise ValueError(f"Operation {op_id} not found.")
            op_seq, _, action_type, status, rolled_back, entity_uri, before_state, after_state = op_row
            op_seq = int(op_seq)

            cur.execute("SELECT COALESCE(MAX(seq_id), 0) FROM audit.prov_operations WHERE status = 'RESET' OR action_type = 'demo_reset'")
            last_reset_seq = int(cur.fetchone()[0] or 0)

        if status != "COMMITTED":
            conn.rollback()
            raise ActionConflictError(f"操作 {op_id} 状态为 {status}，不可撤回。")
        if rolled_back:
            conn.rollback()
            raise ActionConflictError(f"操作 {op_id} 已经被撤回过，无法重复撤回。")
        if op_seq <= last_reset_seq:
            conn.rollback()
            raise ActionConflictError(f"操作 {op_id} 发生在上一次复位之前，已被归档，无法直接撤回。")

        expected_rv = after_state.get("row_versions", {})

        if action_type in ("switch_tie_line", "shed_noncritical_load", "dispatch_v2g_discharge"):
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT op_id FROM audit.prov_operations
                    WHERE seq_id > %s AND seq_id > %s
                      AND status = 'COMMITTED' AND rolled_back = FALSE
                      AND action_type IN ('switch_tie_line', 'shed_noncritical_load', 'dispatch_v2g_discharge')
                    ORDER BY seq_id DESC LIMIT 1
                    """,
                    (op_seq, last_reset_seq),
                )
                newer_sim_row = cur.fetchone()
                if newer_sim_row:
                    conn.rollback()
                    raise ActionConflictError(
                        f"存在更晚提交的未撤回电网拓扑操作 {newer_sim_row[0]}，请先按倒序撤回最新操作。"
                    )
                cur.execute(
                    """
                    SELECT after_state_json FROM audit.prov_operations
                    WHERE seq_id > %s AND seq_id > %s
                      AND status = 'ROLLED_BACK' AND action_type = 'rollback'
                      AND payload_json->>'original_action_type' IN ('switch_tie_line', 'shed_noncritical_load', 'dispatch_v2g_discharge')
                    ORDER BY seq_id DESC LIMIT 1
                    """,
                    (op_seq, last_reset_seq),
                )
                latest_rb_row = cur.fetchone()
                latest_sim_rb_rv = (
                    ((latest_rb_row[0] or {}).get("row_versions") or {}).get("sim_state")
                    if latest_rb_row
                    else None
                )

            sim_now = _lock_sim_state(conn)
            exact_sim_match = sim_now["row_version"] == expected_rv.get("sim_state")
            chained_sim_match = (
                isinstance(latest_sim_rb_rv, int)
                and sim_now["row_version"] == latest_sim_rb_rv
                and _sim_state_matches_expected(sim_now, after_state.get("sim_state"))
            )
            if not exact_sim_match and not chained_sim_match:
                conn.rollback()
                raise ActionConflictError(
                    f"行版本冲突：scada.sim_state 当前版本 {sim_now['row_version']} ≠ 记录版本 {expected_rv.get('sim_state')}。"
                    "已有更新操作生效，请先按逆序撤回最新操作。"
                )

            if action_type == "switch_tie_line":
                line_id = int(before_state["line_id"])
                with conn.cursor() as cur:
                    cur.execute("SELECT row_version FROM scada.line_telemetry WHERE line_id = %s FOR UPDATE", (line_id,))
                    cur_rv = int(cur.fetchone()[0])
                if not chained_sim_match and cur_rv != expected_rv.get(f"line_telemetry_{line_id}"):
                    conn.rollback()
                    raise ActionConflictError(
                        f"行版本冲突：scada.line_telemetry({line_id}) 当前版本 {cur_rv} ≠ {expected_rv.get(f'line_telemetry_{line_id}')}。"
                    )
            elif action_type == "shed_noncritical_load":
                bus_id = int(before_state["bus_id"])
                with conn.cursor() as cur:
                    cur.execute("SELECT row_version FROM scada.bus_telemetry WHERE bus_id = %s FOR UPDATE", (bus_id,))
                    cur_rv = int(cur.fetchone()[0])
                if not chained_sim_match and cur_rv != expected_rv.get(f"bus_telemetry_{bus_id}"):
                    conn.rollback()
                    raise ActionConflictError(
                        f"行版本冲突：scada.bus_telemetry({bus_id}) 当前版本 {cur_rv} ≠ {expected_rv.get(f'bus_telemetry_{bus_id}')}。"
                    )
            elif action_type == "dispatch_v2g_discharge":
                hub_id = str(before_state["hub_id"])
                with conn.cursor() as cur:
                    cur.execute("SELECT current_discharge_mw, row_version FROM der.v2g_charging_hubs WHERE hub_id = %s FOR UPDATE", (hub_id,))
                    hub_row = cur.fetchone()
                if not hub_row:
                    conn.rollback()
                    raise ActionConflictError(f"行版本冲突：der.v2g_charging_hubs({hub_id}) 不存在。")
                cur_mw, cur_rv = float(hub_row[0]), int(hub_row[1])
                if not chained_sim_match and cur_rv != expected_rv.get("v2g_hub"):
                    conn.rollback()
                    raise ActionConflictError(
                        f"行版本冲突：der.v2g_charging_hubs({hub_id}) 当前版本 {cur_rv} ≠ {expected_rv.get('v2g_hub')}。"
                    )
                if chained_sim_match and abs(cur_mw - float(after_state.get("current_discharge_mw", 0))) >= 1e-6:
                    conn.rollback()
                    raise ActionConflictError(
                        f"行版本冲突：der.v2g_charging_hubs({hub_id}) 当前放电功率已被后续操作修改。"
                    )
                with conn.cursor() as cur:
                    cur.execute(
                        "UPDATE der.v2g_charging_hubs SET current_discharge_mw = %s, row_version = row_version + 1 WHERE hub_id = %s",
                        (float(before_state["current_discharge_mw"]), hub_id),
                    )

            prev_sim = before_state["sim_state"]
            restored_sim = run_ac_power_flow(
                load_multiplier=float(prev_sim["load_multiplier"]),
                tripped_lines=[int(x) for x in prev_sim["tripped_lines"]],
                closed_ties=[int(x) for x in prev_sim["closed_ties"]],
                shed_loads={int(k): float(v) for k, v in prev_sim["shed_loads"].items()},
                v2g_dispatch={int(k): float(v) for k, v in prev_sim["v2g_dispatch"].items()},
            )
            persist_sim_result(
                conn=conn,
                sim=restored_sim,
                scenario_name=str(prev_sim["scenario_name"]),
                load_multiplier=float(prev_sim["load_multiplier"]),
                tripped_lines=[int(x) for x in prev_sim["tripped_lines"]],
                closed_ties=[int(x) for x in prev_sim["closed_ties"]],
                shed_loads={int(k): float(v) for k, v in prev_sim["shed_loads"].items()},
                v2g_dispatch={int(k): float(v) for k, v in prev_sim["v2g_dispatch"].items()},
                replace_events=True,
            )
            restored_after = {
                "restored_from": op_id,
                "sim_state": prev_sim,
                "row_versions": {"sim_state": _get_sim_state_row_version(conn)},
            }

        elif action_type == "dispatch_maintenance_order":
            order_id = str(before_state["order_id"])
            crew_id = str(before_state["crew_id"])
            part_id = before_state.get("part_id")
            part_qty = int(before_state.get("part_qty", 0))

            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT COUNT(*) FROM audit.prov_operations
                    WHERE seq_id > %s AND seq_id > %s
                      AND status = 'COMMITTED' AND rolled_back = FALSE
                      AND action_type = 'dispatch_maintenance_order'
                      AND (
                        before_state_json->>'crew_id' = %s
                        OR (%s::text IS NOT NULL AND %s::int > 0 AND before_state_json->>'part_id' = %s)
                      )
                    """,
                    (op_seq, last_reset_seq, crew_id, part_id, part_qty, part_id),
                )
                no_newer_wo_overlap = int(cur.fetchone()[0] or 0) == 0

                cur.execute("SELECT status, row_version FROM erp.work_orders WHERE order_id = %s FOR UPDATE", (order_id,))
                wo_row = cur.fetchone()
                if not wo_row or str(wo_row[0]) != "DISPATCHED" or int(wo_row[1]) != expected_rv.get("work_order"):
                    conn.rollback()
                    raise ActionConflictError(f"行版本冲突：erp.work_orders({order_id}) 已被修改。")

                cur.execute("SELECT available, row_version FROM erp.crews WHERE crew_id = %s FOR UPDATE", (crew_id,))
                crew_row = cur.fetchone()
                if not crew_row or (int(crew_row[1]) != expected_rv.get("crew") and not (no_newer_wo_overlap and not bool(crew_row[0]))):
                    conn.rollback()
                    raise ActionConflictError(f"行版本冲突：erp.crews({crew_id}) 已被后续操作修改。")

                if part_id and part_qty > 0:
                    cur.execute("SELECT stock_qty, row_version FROM erp.spare_parts WHERE part_id = %s FOR UPDATE", (part_id,))
                    part_row = cur.fetchone()
                    if not part_row or (int(part_row[1]) != expected_rv.get("part") and not (no_newer_wo_overlap and int(part_row[0]) == int(after_state.get("stock_qty", -1)))):
                        conn.rollback()
                        raise ActionConflictError(f"行版本冲突：erp.spare_parts({part_id}) 库存已被后续操作修改。")

                cur.execute(
                    "UPDATE erp.work_orders SET status = 'CANCELLED', updated_at = NOW(), row_version = row_version + 1 WHERE order_id = %s",
                    (order_id,),
                )
                cur.execute(
                    "UPDATE erp.crews SET available = %s, row_version = row_version + 1 WHERE crew_id = %s",
                    (bool(before_state["crew_available"]), crew_id),
                )
                if part_id and part_qty > 0:
                    cur.execute(
                        "UPDATE erp.spare_parts SET stock_qty = stock_qty + %s, row_version = row_version + 1 WHERE part_id = %s",
                        (part_qty, part_id),
                    )
            restored_after = {
                "restored_from": op_id,
                "order_id": order_id,
                "order_status": "CANCELLED",
                "crew_available": bool(before_state["crew_available"]),
                "restored_part_qty": part_qty,
            }
        else:
            conn.rollback()
            raise ActionConflictError(f"不支持撤回的操作类型：{action_type}")

        # Mark original operation as rolled_back and append new PROV-O rollback record
        with conn.cursor() as cur:
            cur.execute("UPDATE audit.prov_operations SET rolled_back = TRUE WHERE op_id = %s", (op_id,))

        rb_op_id = generate_op_id("RB")
        prov = append_prov_record(
            conn,
            op_id=rb_op_id,
            action_type="rollback",
            status="ROLLED_BACK",
            semantic_version=active_version,
            operator=operator,
            entity_uri=entity_uri,
            payload={"rollback_target_op_id": op_id, "original_action_type": action_type},
            before_state=after_state,
            after_state=restored_after,
            shacl_report={"conforms": True, "note": "Row version verified; state restored atomically."},
            parent_op_id=op_id,
        )
        conn.commit()
        logger.info(f"ROLLED BACK {op_id} via rollback record {rb_op_id}")
        return {
            "rolled_back": True,
            "target_op_id": op_id,
            "rollback_op_id": rb_op_id,
            "prov": prov,
            "message": f"已完成行版本核对并撤回操作 {op_id}，追加撤回溯源记录 {rb_op_id}。",
        }
