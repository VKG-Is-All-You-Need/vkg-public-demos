"""IEEE 33-Bus Smart Distribution Grid Simulation Engine (pandapower case33bw).

Provides:
- Authoritative IEEE 33-bus (Baran & Wu 1989) network construction via `pandapower.networks.case33bw()`
- Realistic 12.66 kV conductor thermal ratings & substation voltage regulation
- AC power flow computation (`pp.runpp`) supporting load scaling, line trips, tie-switch closures,
  load shedding, and V2G distributed energy injection
- Deterministic database seeding for `pms`, `scada`, and `erp` schemas
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from typing import Any

import pandapower as pp
import pandapower.networks as pn
import psycopg
from loguru import logger

# -----------------------------------------------------------------------------
# Engineering Topology Metadata (33 Buses + Landmark Critical Customers)
# Coordinates live on a [-380, +380] x [-200, +220] engineering sandbox plane.
# -----------------------------------------------------------------------------
BUS_METADATA: dict[int, dict[str, Any]] = {
    0:  {"name": "B00 主变10kV母线", "zone": "主干馈线", "tier": 0, "customer": "城东110kV主变电站", "type": "substation", "curtail": 0.0, "x": -340, "z": 0},
    1:  {"name": "B01 经开首端母线", "zone": "主干馈线", "tier": 3, "customer": "城东配电房-1", "type": "commercial", "curtail": 0.04, "x": -295, "z": 0},
    2:  {"name": "B02 中心环网柜", "zone": "主干馈线", "tier": 3, "customer": "中心商务区A", "type": "commercial", "curtail": 0.04, "x": -250, "z": 0},
    3:  {"name": "B03 政务大道节点", "zone": "主干馈线", "tier": 2, "customer": "政务服务中心", "type": "commercial", "curtail": 0.04, "x": -205, "z": 0},
    4:  {"name": "B04 科技路开闭所", "zone": "主干馈线", "tier": 3, "customer": "科技路商业街", "type": "commercial", "curtail": 0.03, "x": -160, "z": 0},
    5:  {"name": "B05 中枢分段节点", "zone": "主干馈线", "tier": 2, "customer": "中枢环网箱变", "type": "commercial", "curtail": 0.02, "x": -115, "z": 0},
    6:  {"name": "B06 康宁路开关站", "zone": "主干馈线", "tier": 2, "customer": "康宁社区卫生中心", "type": "commercial", "curtail": 0.06, "x": -70, "z": 0},
    7:  {"name": "B07 医院前级母线", "zone": "主干馈线", "tier": 2, "customer": "医疗配套综合楼", "type": "commercial", "curtail": 0.05, "x": -20, "z": 0},
    8:  {"name": "B08 医院专线母线", "zone": "主干馈线", "tier": 1, "customer": "市第一人民医院（三甲）", "type": "hospital", "curtail": 0.0, "x": 30, "z": 0},
    9:  {"name": "B09 杏林住宅节点", "zone": "主干馈线", "tier": 3, "customer": "杏林花园社区", "type": "residential", "curtail": 0.02, "x": 75, "z": -10},
    10: {"name": "B10 东湖环网节点", "zone": "主干馈线", "tier": 3, "customer": "东湖文创园", "type": "commercial", "curtail": 0.02, "x": 120, "z": -15},
    11: {"name": "B11 轨交牵引母线", "zone": "主干馈线", "tier": 1, "customer": "轨道交通2号线牵引站", "type": "metro", "curtail": 0.0, "x": 165, "z": -15},
    12: {"name": "B12 东城配电节点", "zone": "主干馈线", "tier": 3, "customer": "东城新苑", "type": "residential", "curtail": 0.03, "x": 210, "z": -10},
    13: {"name": "B13 智造孵化器", "zone": "主干馈线", "tier": 2, "customer": "智能硬件孵化基地", "type": "industrial", "curtail": 0.05, "x": 250, "z": 0},
    14: {"name": "B14 软件园节点", "zone": "主干馈线", "tier": 2, "customer": "高新软件产业园", "type": "commercial", "curtail": 0.03, "x": 290, "z": 15},
    15: {"name": "B15 东郊箱变A", "zone": "主干馈线", "tier": 3, "customer": "东郊人才公寓", "type": "residential", "curtail": 0.03, "x": 325, "z": 35},
    16: {"name": "B16 东郊箱变B", "zone": "主干馈线", "tier": 3, "customer": "东郊生态公园配套", "type": "residential", "curtail": 0.03, "x": 350, "z": 65},
    17: {"name": "B17 主干末端母线", "zone": "主干馈线", "tier": 3, "customer": "东区物流分拨站", "type": "industrial", "curtail": 0.05, "x": 350, "z": 105},
    # North / East Lateral 1 (B1 -> B18 -> B19 -> B20 -> B21)
    18: {"name": "B18 北区首端节点", "zone": "东区支线", "tier": 3, "customer": "北苑生活区", "type": "residential", "curtail": 0.04, "x": -280, "z": -85},
    19: {"name": "B19 科教园节点", "zone": "东区支线", "tier": 2, "customer": "大学城科研楼群", "type": "commercial", "curtail": 0.04, "x": -200, "z": -135},
    20: {"name": "B20 智算中心母线", "zone": "东区支线", "tier": 1, "customer": "区域智算数据中心", "type": "datacenter", "curtail": 0.0, "x": -40, "z": -135},
    21: {"name": "B21 北环联络母线", "zone": "东区支线", "tier": 3, "customer": "北环科创广场", "type": "commercial", "curtail": 0.05, "x": 150, "z": -135},
    # High-Tech Industrial Lateral 2 (B2 -> B22 -> B23 -> B24)
    22: {"name": "B22 高新入口节点", "zone": "高新支线", "tier": 2, "customer": "高新区管委会", "type": "commercial", "curtail": 0.04, "x": -245, "z": 80},
    23: {"name": "B23 芯片工业园母线", "zone": "高新支线", "tier": 1, "customer": "精密芯片制造园", "type": "industrial", "curtail": 0.0, "x": -215, "z": 145},
    24: {"name": "B24 冷链物流母线", "zone": "高新支线", "tier": 3, "customer": "大型冷链物流港", "type": "industrial", "curtail": 0.45, "x": -145, "z": 185},
    # South Commercial/Industrial Lateral 3 (B5 -> B25..B32)
    25: {"name": "B25 南区首端节点", "zone": "南区支线", "tier": 3, "customer": "南城综合市场", "type": "commercial", "curtail": 0.03, "x": -105, "z": 75},
    26: {"name": "B26 锦绣社区节点", "zone": "南区支线", "tier": 3, "customer": "锦绣嘉园", "type": "residential", "curtail": 0.03, "x": -70, "z": 120},
    27: {"name": "B27 南区环网柜", "zone": "南区支线", "tier": 3, "customer": "南区文体中心", "type": "commercial", "curtail": 0.03, "x": -30, "z": 155},
    28: {"name": "B28 滨江联络节点", "zone": "南区支线", "tier": 3, "customer": "滨江商业广场", "type": "commercial", "curtail": 0.08, "x": 25, "z": 175},
    29: {"name": "B29 金融中心母线", "zone": "南区支线", "tier": 1, "customer": "滨江金融清算中心", "type": "datacenter", "curtail": 0.0, "x": 90, "z": 175},
    30: {"name": "B30 商业综合体", "zone": "南区支线", "tier": 3, "customer": "南区万象商业综合体", "type": "commercial", "curtail": 0.14, "x": 160, "z": 175},
    31: {"name": "B31 新能源制造基地", "zone": "南区支线", "tier": 3, "customer": "新能源装备制造厂", "type": "industrial", "curtail": 0.22, "x": 235, "z": 165},
    32: {"name": "B32 南区末端母线", "zone": "南区支线", "tier": 3, "customer": "南区仓储园区", "type": "industrial", "curtail": 0.04, "x": 305, "z": 150},
}

CRITICAL_BUS_IDS = sorted([bid for bid, meta in BUS_METADATA.items() if meta["tier"] == 1])
TIE_SWITCH_LINE_IDS = [32, 33, 34, 35, 36]

TIE_LINE_LABELS = {
    32: "TIE-32 北环主力联络 (B20-B07)",
    33: "TIE-33 主干中段联络 (B08-B14)",
    34: "TIE-34 东区备用联络 (B11-B21)",
    35: "TIE-35 南环末端联络 (B17-B32)",
    36: "TIE-36 高新南区联络 (B24-B28)",
}

# Realistic 12.66 kV XLPE conductor ampacity ratings (kA)
# Calibrated on IEEE case33bw so baseline loading stays < 60%,
# 1.45x peak + L6 trip causes South Lateral warning (~80%) & 11 de-energized buses,
# aggressive Tie-35 closure causes overload (155%) & Hospital low voltage (0.77 pu),
# while optimal Tie-32 closure safely restores all loads (~82.4%, Hospital 0.965 pu).
def _line_max_i_ka(line_id: int) -> float:
    if line_id in (0, 1):
        return 0.360
    if line_id in (2, 3, 4):
        return 0.260
    if line_id in (24, 25, 26, 27, 28):
        return 0.115
    if line_id in (5, 6, 7, 17, 18, 19, 20, 21, 22, 23):
        return 0.145
    if line_id in (32, 33, 34, 36):
        return 0.140
    if line_id == 35:
        return 0.095
    return 0.105


@dataclass
class SimResult:
    converged: bool
    buses: list[dict[str, Any]]
    lines: list[dict[str, Any]]
    events: list[dict[str, Any]]
    total_load_mw: float
    total_loss_mw: float
    min_vm_pu: float
    max_loading_percent: float
    min_critical_vm_pu: float
    deenergized_buses: list[int]
    deenergized_critical_buses: list[int]
    overloaded_lines: list[int]


def build_case33bw_network(
    load_multiplier: float = 1.0,
    tripped_lines: list[int] | None = None,
    closed_ties: list[int] | None = None,
    shed_loads: dict[int, float] | None = None,
    v2g_dispatch: dict[int, float] | None = None,
) -> pp.pandapowerNet:
    """Build and configure an official pandapower `case33bw()` network instance."""
    net = pn.case33bw()
    # Standard distribution substation busbar tap boost (+3.5%)
    net.ext_grid.loc[0, "vm_pu"] = 1.035

    for idx in net.line.index:
        net.line.loc[idx, "max_i_ka"] = _line_max_i_ka(int(idx))

    # Scale active and reactive loads uniformly
    net.load["p_mw"] = net.load["p_mw"] * float(load_multiplier)
    net.load["q_mvar"] = net.load["q_mvar"] * float(load_multiplier)

    # Apply non-critical load shedding (keep power factor constant)
    for bus_id, shed_mw in (shed_loads or {}).items():
        if shed_mw <= 0:
            continue
        mask = net.load["bus"] == int(bus_id)
        if mask.any():
            old_p = float(net.load.loc[mask, "p_mw"].iloc[0])
            new_p = max(0.0, old_p - float(shed_mw))
            ratio = (new_p / old_p) if old_p > 1e-9 else 0.0
            net.load.loc[mask, "p_mw"] = new_p
            net.load.loc[mask, "q_mvar"] = float(net.load.loc[mask, "q_mvar"].iloc[0]) * ratio

    # Apply V2G reverse discharge as distributed static generators (sgen)
    for bus_id, discharge_mw in (v2g_dispatch or {}).items():
        if discharge_mw > 0:
            pp.create_sgen(
                net,
                bus=int(bus_id),
                p_mw=float(discharge_mw),
                q_mvar=float(discharge_mw) * 0.2,
                name=f"V2G_BUS_{bus_id}",
            )

    # Open fault-tripped lines
    for line_id in tripped_lines or []:
        if int(line_id) in net.line.index:
            net.line.loc[int(line_id), "in_service"] = False

    # Close energized tie-switch lines
    for tie_id in closed_ties or []:
        if int(tie_id) in net.line.index:
            net.line.loc[int(tie_id), "in_service"] = True

    return net


def run_ac_power_flow(
    load_multiplier: float = 1.0,
    tripped_lines: list[int] | None = None,
    closed_ties: list[int] | None = None,
    shed_loads: dict[int, float] | None = None,
    v2g_dispatch: dict[int, float] | None = None,
) -> SimResult:
    """Execute authentic AC Newton-Raphson power flow using pandapower."""
    tripped_set = {int(x) for x in (tripped_lines or [])}
    closed_ties_set = {int(x) for x in (closed_ties or [])}
    net = build_case33bw_network(
        load_multiplier=load_multiplier,
        tripped_lines=sorted(tripped_set),
        closed_ties=sorted(closed_ties_set),
        shed_loads=shed_loads,
        v2g_dispatch=v2g_dispatch,
    )

    try:
        pp.runpp(net, numba=False, enforce_q_lims=False)
        converged = bool(net.converged)
    except Exception as exc:  # noqa: BLE001
        logger.warning(f"pandapower runpp failed to converge: {exc}")
        converged = False

    if not converged:
        return SimResult(
            converged=False,
            buses=[],
            lines=[],
            events=[
                {
                    "event_code": "PF_NON_CONVERGENCE",
                    "severity": "CRITICAL",
                    "target_type": "SYSTEM",
                    "target_id": "GRID-33",
                    "description": "pandapower 交流潮流计算未收敛，系统处于电压崩溃边缘。",
                    "metric_value": 0.0,
                }
            ],
            total_load_mw=0.0,
            total_loss_mw=0.0,
            min_vm_pu=0.0,
            max_loading_percent=999.0,
            min_critical_vm_pu=0.0,
            deenergized_buses=list(range(1, 33)),
            deenergized_critical_buses=list(CRITICAL_BUS_IDS),
            overloaded_lines=[],
        )

    buses_out: list[dict[str, Any]] = []
    deenergized_buses: list[int] = []
    deenergized_critical: list[int] = []
    events: list[dict[str, Any]] = []
    energized_vms: list[float] = []
    critical_vms: list[float] = []

    for bus_id in range(len(net.bus)):
        row = net.res_bus.loc[bus_id]
        raw_vm = float(row["vm_pu"])
        is_energized = not math.isnan(raw_vm)
        if not is_energized:
            vm_pu = 0.0
            va_deg = 0.0
            p_mw = 0.0
            q_mvar = 0.0
            v_status = "DEENERGIZED"
            deenergized_buses.append(bus_id)
            if bus_id in CRITICAL_BUS_IDS:
                deenergized_critical.append(bus_id)
                events.append(
                    {
                        "event_code": "CRITICAL_BUS_OUTAGE",
                        "severity": "CRITICAL",
                        "target_type": "BUS",
                        "target_id": f"BUS-{bus_id:02d}",
                        "description": f"一级关键负荷母线失电：{BUS_METADATA[bus_id]['customer']} ({BUS_METADATA[bus_id]['name']})",
                        "metric_value": 0.0,
                    }
                )
        else:
            vm_pu = round(raw_vm, 5)
            va_deg = round(float(row["va_degree"]), 4)
            p_mw = round(float(row["p_mw"]), 5)
            q_mvar = round(float(row["q_mvar"]), 5)
            energized_vms.append(vm_pu)
            if bus_id in CRITICAL_BUS_IDS:
                critical_vms.append(vm_pu)
            if vm_pu < 0.93:
                v_status = "UNDERVOLTAGE"
                events.append(
                    {
                        "event_code": "BUS_UNDERVOLTAGE",
                        "severity": "CRITICAL" if bus_id in CRITICAL_BUS_IDS else "WARNING",
                        "target_type": "BUS",
                        "target_id": f"BUS-{bus_id:02d}",
                        "description": f"母线低电压越限 ({vm_pu:.4f} p.u. < 0.93): {BUS_METADATA[bus_id]['customer']}",
                        "metric_value": vm_pu,
                    }
                )
            elif vm_pu < 0.95:
                v_status = "LOW_WARNING"
            elif vm_pu > 1.07:
                v_status = "OVERVOLTAGE"
            else:
                v_status = "NORMAL"

        buses_out.append(
            {
                "bus_id": bus_id,
                "vm_pu": vm_pu,
                "va_degree": va_deg,
                "p_mw": p_mw,
                "q_mvar": q_mvar,
                "voltage_status": v_status,
                "is_energized": is_energized,
            }
        )

    lines_out: list[dict[str, Any]] = []
    overloaded_lines: list[int] = []
    max_loading = 0.0
    total_loss = 0.0

    for line_id in range(len(net.line)):
        in_service = bool(net.line.loc[line_id, "in_service"])
        res = net.res_line.loc[line_id]
        raw_loading = float(res["loading_percent"])
        if not in_service or math.isnan(raw_loading):
            loading = 0.0
            i_from = 0.0
            p_from = 0.0
            q_from = 0.0
            pl_mw = 0.0
            if line_id in tripped_set:
                l_status = "FAULT_TRIP"
                events.append(
                    {
                        "event_code": "LINE_FAULT_TRIP",
                        "severity": "CRITICAL",
                        "target_type": "LINE",
                        "target_id": f"LINE-{line_id:02d}",
                        "description": f"主干线路故障跳闸：LINE-{line_id:02d} (B{int(net.line.loc[line_id, 'from_bus']):02d}-B{int(net.line.loc[line_id, 'to_bus']):02d})",
                        "metric_value": 0.0,
                    }
                )
            else:
                l_status = "OPEN"
        else:
            loading = round(raw_loading, 2)
            i_from = round(float(res["i_from_ka"]), 5)
            p_from = round(float(res["p_from_mw"]), 5)
            q_from = round(float(res["q_from_mvar"]), 5)
            pl_mw = round(float(res["pl_mw"]), 5)
            max_loading = max(max_loading, loading)
            total_loss += max(0.0, pl_mw)

            if loading > 85.0:
                l_status = "OVERLOAD"
                overloaded_lines.append(line_id)
                events.append(
                    {
                        "event_code": "LINE_OVERLOAD",
                        "severity": "CRITICAL",
                        "target_type": "LINE",
                        "target_id": f"LINE-{line_id:02d}",
                        "description": f"线路过载越限 ({loading:.1f}% > 85%)：LINE-{line_id:02d}",
                        "metric_value": loading,
                    }
                )
            elif loading >= 70.0:
                l_status = "WARNING"
                events.append(
                    {
                        "event_code": "LINE_HIGH_LOADING",
                        "severity": "WARNING",
                        "target_type": "LINE",
                        "target_id": f"LINE-{line_id:02d}",
                        "description": f"线路高负载预警 ({loading:.1f}%)：LINE-{line_id:02d}",
                        "metric_value": loading,
                    }
                )
            else:
                l_status = "NORMAL"

        lines_out.append(
            {
                "line_id": line_id,
                "is_closed": in_service,
                "loading_percent": loading,
                "i_from_ka": i_from,
                "p_from_mw": p_from,
                "q_from_mvar": q_from,
                "pl_mw": pl_mw,
                "line_status": l_status,
            }
        )

    total_load_mw = round(float(net.res_load["p_mw"].fillna(0.0).sum()), 4)
    min_vm_pu = min(energized_vms) if energized_vms else 0.0
    if deenergized_critical:
        min_crit_vm = 0.0
    else:
        min_crit_vm = min(critical_vms) if critical_vms else min_vm_pu

    return SimResult(
        converged=True,
        buses=buses_out,
        lines=lines_out,
        events=events,
        total_load_mw=total_load_mw,
        total_loss_mw=round(total_loss, 4),
        min_vm_pu=round(min_vm_pu, 5),
        max_loading_percent=round(max_loading, 2),
        min_critical_vm_pu=round(min_crit_vm, 5),
        deenergized_buses=deenergized_buses,
        deenergized_critical_buses=deenergized_critical,
        overloaded_lines=overloaded_lines,
    )


def persist_sim_result(
    conn: psycopg.Connection,
    sim: SimResult,
    scenario_name: str,
    load_multiplier: float,
    tripped_lines: list[int],
    closed_ties: list[int],
    shed_loads: dict[int, float],
    v2g_dispatch: dict[int, float],
    replace_events: bool = True,
) -> None:
    """Persist pandapower simulation output into the `scada` schema within an open transaction."""
    with conn.cursor() as cur:
        for b in sim.buses:
            cur.execute(
                """
                INSERT INTO scada.bus_telemetry
                    (bus_id, vm_pu, va_degree, p_mw, q_mvar, voltage_status, is_energized, updated_at, row_version)
                VALUES (%s, %s, %s, %s, %s, %s, %s, NOW(), 1)
                ON CONFLICT (bus_id) DO UPDATE SET
                    vm_pu = EXCLUDED.vm_pu,
                    va_degree = EXCLUDED.va_degree,
                    p_mw = EXCLUDED.p_mw,
                    q_mvar = EXCLUDED.q_mvar,
                    voltage_status = EXCLUDED.voltage_status,
                    is_energized = EXCLUDED.is_energized,
                    updated_at = NOW(),
                    row_version = scada.bus_telemetry.row_version + 1
                """,
                (
                    b["bus_id"],
                    b["vm_pu"],
                    b["va_degree"],
                    b["p_mw"],
                    b["q_mvar"],
                    b["voltage_status"],
                    b["is_energized"],
                ),
            )

        for l in sim.lines:
            cur.execute(
                """
                INSERT INTO scada.line_telemetry
                    (line_id, is_closed, loading_percent, i_from_ka, p_from_mw, q_from_mvar, pl_mw, line_status, updated_at, row_version)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, NOW(), 1)
                ON CONFLICT (line_id) DO UPDATE SET
                    is_closed = EXCLUDED.is_closed,
                    loading_percent = EXCLUDED.loading_percent,
                    i_from_ka = EXCLUDED.i_from_ka,
                    p_from_mw = EXCLUDED.p_from_mw,
                    q_from_mvar = EXCLUDED.q_from_mvar,
                    pl_mw = EXCLUDED.pl_mw,
                    line_status = EXCLUDED.line_status,
                    updated_at = NOW(),
                    row_version = scada.line_telemetry.row_version + 1
                """,
                (
                    l["line_id"],
                    l["is_closed"],
                    l["loading_percent"],
                    l["i_from_ka"],
                    l["p_from_mw"],
                    l["q_from_mvar"],
                    l["pl_mw"],
                    l["line_status"],
                ),
            )

        if replace_events:
            cur.execute("DELETE FROM scada.grid_events")
        for ev in sim.events:
            cur.execute(
                """
                INSERT INTO scada.grid_events
                    (event_code, severity, target_type, target_id, description, metric_value)
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (
                    ev["event_code"],
                    ev["severity"],
                    ev["target_type"],
                    ev["target_id"],
                    ev["description"],
                    ev["metric_value"],
                ),
            )

        cur.execute(
            """
            INSERT INTO scada.sim_state
                (state_id, scenario_name, load_multiplier, tripped_lines_json, closed_ties_json,
                 shed_loads_json, v2g_dispatch_json, total_load_mw, total_loss_mw,
                 min_vm_pu, max_loading_percent, converged, updated_at, row_version)
            VALUES (1, %s, %s, %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb, %s, %s, %s, %s, %s, NOW(), 1)
            ON CONFLICT (state_id) DO UPDATE SET
                scenario_name = EXCLUDED.scenario_name,
                load_multiplier = EXCLUDED.load_multiplier,
                tripped_lines_json = EXCLUDED.tripped_lines_json,
                closed_ties_json = EXCLUDED.closed_ties_json,
                shed_loads_json = EXCLUDED.shed_loads_json,
                v2g_dispatch_json = EXCLUDED.v2g_dispatch_json,
                total_load_mw = EXCLUDED.total_load_mw,
                total_loss_mw = EXCLUDED.total_loss_mw,
                min_vm_pu = EXCLUDED.min_vm_pu,
                max_loading_percent = EXCLUDED.max_loading_percent,
                converged = EXCLUDED.converged,
                updated_at = NOW(),
                row_version = scada.sim_state.row_version + 1
            """,
            (
                scenario_name,
                float(load_multiplier),
                json.dumps(sorted(int(x) for x in tripped_lines)),
                json.dumps(sorted(int(x) for x in closed_ties)),
                json.dumps({str(k): float(v) for k, v in shed_loads.items()}),
                json.dumps({str(k): float(v) for k, v in v2g_dispatch.items()}),
                sim.total_load_mw,
                sim.total_loss_mw,
                sim.min_vm_pu,
                sim.max_loading_percent,
                sim.converged,
            ),
        )


def seed_database(dsn: str, reset_audit: bool = False) -> SimResult:
    """Seed pms (33 buses, 37 lines), erp (crews, spare parts, work orders), and baseline scada."""
    net = build_case33bw_network(load_multiplier=1.0)
    base_loads: dict[int, tuple[float, float]] = {}
    for _, row in net.load.iterrows():
        base_loads[int(row["bus"])] = (round(float(row["p_mw"]), 5), round(float(row["q_mvar"]), 5))

    sim = run_ac_power_flow(load_multiplier=1.0)
    assert sim.converged, "Baseline case33bw power flow failed to converge!"

    with psycopg.connect(dsn) as conn:
        with conn.cursor() as cur:
            # 1. PMS Substation
            cur.execute(
                """
                INSERT INTO pms.substations
                    (substation_id, name, nominal_kv, rated_mva, region, x_pos, z_pos, row_version)
                VALUES ('SUB-01', '城东110/12.66kV智能变电站', 12.66, 25.0, '城东核心示范区', -340, 0, 1)
                ON CONFLICT (substation_id) DO UPDATE SET
                    name = EXCLUDED.name,
                    nominal_kv = EXCLUDED.nominal_kv,
                    rated_mva = EXCLUDED.rated_mva,
                    region = EXCLUDED.region,
                    x_pos = EXCLUDED.x_pos,
                    z_pos = EXCLUDED.z_pos
                """
            )

            # 2. PMS 33 Buses
            for bus_id in range(len(net.bus)):
                meta = BUS_METADATA[bus_id]
                p_mw, q_mvar = base_loads.get(bus_id, (0.0, 0.0))
                cur.execute(
                    """
                    INSERT INTO pms.buses
                        (bus_id, cim_mrid, substation_id, name, feeder_zone, nominal_kv, load_tier,
                         customer_name, customer_type, base_p_mw, base_q_mvar, curtailable_mw,
                         x_pos, z_pos, row_version)
                    VALUES (%s, %s, 'SUB-01', %s, %s, 12.66, %s, %s, %s, %s, %s, %s, %s, %s, 1)
                    ON CONFLICT (bus_id) DO UPDATE SET
                        name = EXCLUDED.name,
                        feeder_zone = EXCLUDED.feeder_zone,
                        load_tier = EXCLUDED.load_tier,
                        customer_name = EXCLUDED.customer_name,
                        customer_type = EXCLUDED.customer_type,
                        base_p_mw = EXCLUDED.base_p_mw,
                        base_q_mvar = EXCLUDED.base_q_mvar,
                        curtailable_mw = EXCLUDED.curtailable_mw,
                        x_pos = EXCLUDED.x_pos,
                        z_pos = EXCLUDED.z_pos
                    """,
                    (
                        bus_id,
                        f"BUS-{bus_id:02d}",
                        meta["name"],
                        meta["zone"],
                        meta["tier"],
                        meta["customer"],
                        meta["type"],
                        p_mw,
                        q_mvar,
                        meta["curtail"],
                        meta["x"],
                        meta["z"],
                    ),
                )

            # 3. PMS 37 Lines (32 normally closed + 5 normally open tie switches)
            for line_id in range(len(net.line)):
                row = net.line.loc[line_id]
                fb = int(row["from_bus"])
                tb = int(row["to_bus"])
                is_tie = line_id in TIE_SWITCH_LINE_IDS
                lname = TIE_LINE_LABELS.get(line_id, f"L{line_id:02d} (B{fb:02d}-B{tb:02d})")
                cur.execute(
                    """
                    INSERT INTO pms.lines
                        (line_id, cim_mrid, name, from_bus_id, to_bus_id, length_km,
                         r_ohm_per_km, x_ohm_per_km, max_i_ka, is_tie_switch, normal_closed, row_version)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 1)
                    ON CONFLICT (line_id) DO UPDATE SET
                        name = EXCLUDED.name,
                        from_bus_id = EXCLUDED.from_bus_id,
                        to_bus_id = EXCLUDED.to_bus_id,
                        length_km = EXCLUDED.length_km,
                        r_ohm_per_km = EXCLUDED.r_ohm_per_km,
                        x_ohm_per_km = EXCLUDED.x_ohm_per_km,
                        max_i_ka = EXCLUDED.max_i_ka,
                        is_tie_switch = EXCLUDED.is_tie_switch,
                        normal_closed = EXCLUDED.normal_closed
                    """,
                    (
                        line_id,
                        f"LINE-{line_id:02d}",
                        lname,
                        fb,
                        tb,
                        round(float(row["length_km"]), 4),
                        round(float(row["r_ohm_per_km"]), 5),
                        round(float(row["x_ohm_per_km"]), 5),
                        round(float(row["max_i_ka"]), 4),
                        is_tie,
                        not is_tie,
                    ),
                )

            # 4. ERP Crews (including one off-duty crew for SHACL guardrail testing)
            crews = [
                ("CREW-A1", "城东带电抢修一班", "10kV带电作业甲级", "主干馈线", True, True, 12),
                ("CREW-B2", "高新电缆应急二班", "高压电缆故障定位甲级", "高新支线", True, True, 18),
                ("CREW-C3", "南区配电特勤三班", "配网自动化开关检修乙级", "南区支线", True, True, 20),
                ("CREW-D4", "夜班轮休待命四班", "10kV配电检修乙级", "东区支线", False, False, 45),
            ]
            for c in crews:
                cur.execute(
                    """
                    INSERT INTO erp.crews
                        (crew_id, name, qualification, station_zone, on_duty, available, eta_minutes, row_version)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, 1)
                    ON CONFLICT (crew_id) DO UPDATE SET
                        name = EXCLUDED.name,
                        qualification = EXCLUDED.qualification,
                        station_zone = EXCLUDED.station_zone,
                        on_duty = EXCLUDED.on_duty,
                        available = EXCLUDED.available,
                        eta_minutes = EXCLUDED.eta_minutes
                    """,
                    c,
                )

            # 5. ERP Spare Parts (including a 0-stock part for SHACL guardrail testing)
            parts = [
                ("PART-CB10", "12kV真空断路器本体", "breaker", "城东中心库", 6, 38500.0),
                ("PART-CJ240", "10kV 240mm²冷缩电缆中间接头", "cable_joint", "城东中心库", 14, 2400.0),
                ("PART-TIE-ACT", "智能联络开关电动操动机构", "tie_switch_actuator", "高新前置库", 4, 15200.0),
                ("PART-BUSH-00", "特种进口充气柜套管（缺货）", "transformer_bushing", "南区备品库", 0, 52000.0),
            ]
            for p in parts:
                cur.execute(
                    """
                    INSERT INTO erp.spare_parts
                        (part_id, name, part_type, warehouse, stock_qty, unit_cost_cny, row_version)
                    VALUES (%s, %s, %s, %s, %s, %s, 1)
                    ON CONFLICT (part_id) DO UPDATE SET
                        name = EXCLUDED.name,
                        part_type = EXCLUDED.part_type,
                        warehouse = EXCLUDED.warehouse,
                        stock_qty = EXCLUDED.stock_qty,
                        unit_cost_cny = EXCLUDED.unit_cost_cny
                    """,
                    p,
                )

            # Reset transient work orders to a clean baseline patrol order
            cur.execute("DELETE FROM erp.work_orders")
            cur.execute(
                """
                INSERT INTO erp.work_orders
                    (order_id, target_line_id, target_bus_id, crew_id, part_id, part_qty,
                     priority, status, summary, row_version)
                VALUES
                    ('WO-BASE-001', 24, 29, 'CREW-C3', 'PART-CJ240', 0, 'P3', 'COMPLETED',
                     '迎峰度夏前南区支线 L24 红外测温巡检已完成', 1)
                """
            )

            if reset_audit:
                cur.execute("DELETE FROM audit.prov_operations")

        # 6. SCADA baseline AC power flow
        persist_sim_result(
            conn=conn,
            sim=sim,
            scenario_name="正常稳态运行 (1.00x 基准负荷)",
            load_multiplier=1.0,
            tripped_lines=[],
            closed_ties=[],
            shed_loads={},
            v2g_dispatch={},
            replace_events=True,
        )
        conn.commit()

    logger.info(
        f"Seeded IEEE 33-bus DB: load={sim.total_load_mw:.3f} MW, "
        f"loss={sim.total_loss_mw:.4f} MW, min_vm={sim.min_vm_pu:.4f} pu, "
        f"max_loading={sim.max_loading_percent:.2f}%"
    )
    return sim
