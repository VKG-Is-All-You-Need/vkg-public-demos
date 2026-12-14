"""Real WNTR (EPANET 2.2) hydraulic simulation engine.

All EPANET temporary and output artifacts are strictly isolated inside
demos/water/.runtime/sim/ and cleaned up immediately after each run.
"""

from __future__ import annotations

import os
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

import wntr
from loguru import logger

from .config import CRITICAL_MIN_PRESSURE_M, SIM_DIR, ensure_runtime_dirs

NET1_INP_PATH = Path(wntr.__file__).resolve().parent / "library" / "networks" / "Net1.inp"

# Mapping from DB valve_id to exact WNTR pipe_id and which half of a split burst pipe it controls.
# When pipe P-21 is split into '21' (west half) and '21_B' (east half) around LEAK_21:
#   - V-ISO-21A controls west half ('A')
#   - V-ISO-21B controls east half ('B')
# Closing BOTH V-ISO-21A and V-ISO-21B completely isolates the burst leak!
VALVE_HYDRAULIC_MAP: dict[str, tuple[str, str]] = {
    "V-TRUNK-10": ("10", "whole"),
    "V-TRUNK-110": ("110", "whole"),
    "V-TRUNK-111": ("111", "whole"),
    "V-TRUNK-112": ("112", "whole"),
    "V-ISO-21A": ("21", "A"),
    "V-ISO-21B": ("21", "B"),
    "V-ISO-22": ("22", "whole"),
    "V-BYP-113": ("113", "whole"),
    "V-ISO-121": ("121", "whole"),
    "V-ISO-122": ("122", "whole"),
}


@dataclass
class NodeHydraulicState:
    node_id: str
    wntr_id: str
    pressure_m: float
    head_m: float
    demand_lps: float
    baseline_pressure_m: float
    pressure_drop_m: float
    alert_level: str


@dataclass
class PipeHydraulicState:
    pipe_id: str
    wntr_id: str
    flow_lps: float
    velocity_ms: float
    headloss_m: float
    pressure_gradient: float
    is_low_pressure_risk: bool


@dataclass
class HydraulicSimResult:
    scenario: str
    nodes: dict[str, NodeHydraulicState]
    pipes: dict[str, PipeHydraulicState]
    leak_flow_lps: float
    leak_isolated: bool
    min_junction_pressure_m: float
    pump_speed: float


_BASELINE_CACHE: dict[str, float] | None = None


def load_net1_model() -> wntr.network.WaterNetworkModel:
    """Load the official EPANET Net1.inp benchmark shipped with WNTR."""
    return wntr.network.WaterNetworkModel(str(NET1_INP_PATH))


def _cleanup_prefix(prefix: Path) -> None:
    """Remove EPANET .inp / .rpt / .bin artifacts generated under .runtime/sim/."""
    for ext in (".inp", ".rpt", ".bin", ".hyd"):
        p = Path(f"{prefix}{ext}")
        if p.exists():
            try:
                p.unlink()
            except OSError:
                pass


def _run_epanet_raw(
    closed_valve_ids: Iterable[str] = (),
    burst_wntr_pipe: str | None = None,
    leak_emitter: float = 0.04,
    pump_speed: float = 1.0,
) -> tuple[dict[str, dict[str, float]], dict[str, dict[str, float]], float, bool]:
    """Execute genuine WNTR/EPANET PDD simulation and return raw node/pipe dicts."""
    ensure_runtime_dirs()
    wn = load_net1_model()
    wn.options.time.duration = 3600
    wn.options.time.hydraulic_timestep = 3600
    wn.options.hydraulic.demand_model = "PDD"
    wn.options.hydraulic.required_pressure = 20.0
    wn.options.hydraulic.minimum_pressure = 0.0

    # Set pump speed multiplier on Pump '9'
    pump = wn.get_link("9")
    pump.base_speed = float(pump_speed)

    closed_set = set(closed_valve_ids)

    # Determine which WNTR links should be closed
    closed_whole_pipes: set[str] = set()
    closed_split_halves: dict[str, set[str]] = {}
    for vid in closed_set:
        if vid not in VALVE_HYDRAULIC_MAP:
            continue
        wntr_pipe, role = VALVE_HYDRAULIC_MAP[vid]
        if role == "whole":
            closed_whole_pipes.add(wntr_pipe)
        else:
            closed_split_halves.setdefault(wntr_pipe, set()).add(role)

    leak_node_name: str | None = None
    leak_isolated = False

    if burst_wntr_pipe:
        split_b = f"{burst_wntr_pipe}_B"
        leak_node_name = f"LEAK_{burst_wntr_pipe}"
        wn = wntr.morph.split_pipe(wn, burst_wntr_pipe, split_b, leak_node_name)

        halves_closed = closed_split_halves.get(burst_wntr_pipe, set())
        if burst_wntr_pipe in closed_whole_pipes or {"A", "B"}.issubset(halves_closed):
            # Both sides isolated -> close both split halves, leak fully stopped
            wn.get_link(burst_wntr_pipe).initial_status = wntr.network.LinkStatus.Closed
            wn.get_link(split_b).initial_status = wntr.network.LinkStatus.Closed
            leak_isolated = True
        else:
            # Active leak orifice on the split node
            wn.get_node(leak_node_name).emitter_coefficient = float(leak_emitter)
            if "A" in halves_closed:
                wn.get_link(burst_wntr_pipe).initial_status = wntr.network.LinkStatus.Closed
            if "B" in halves_closed:
                wn.get_link(split_b).initial_status = wntr.network.LinkStatus.Closed

    for cp in closed_whole_pipes:
        if cp != burst_wntr_pipe and cp in wn.pipe_name_list:
            wn.get_link(cp).initial_status = wntr.network.LinkStatus.Closed

    # Also handle closing a single split-role valve when pipe is NOT burst
    for sp, halves in closed_split_halves.items():
        if sp != burst_wntr_pipe and halves and sp in wn.pipe_name_list:
            wn.get_link(sp).initial_status = wntr.network.LinkStatus.Closed

    run_id = f"sim_{uuid.uuid4().hex[:10]}"
    prefix = SIM_DIR / run_id
    try:
        sim = wntr.sim.EpanetSimulator(wn)
        results = sim.run_sim(file_prefix=str(prefix))
    finally:
        _cleanup_prefix(prefix)

    p_series = results.node["pressure"].iloc[0]
    h_series = results.node["head"].iloc[0]
    d_series = results.node["demand"].iloc[0]
    q_series = results.link["flowrate"].iloc[0]
    v_series = results.link["velocity"].iloc[0]
    hl_series = results.link["headloss"].iloc[0]

    # Collect original Net1 nodes
    orig_wn = load_net1_model()
    node_out: dict[str, dict[str, float]] = {}
    for wntr_id in orig_wn.node_name_list:
        pressure = float(p_series.get(wntr_id, 0.0))
        head = float(h_series.get(wntr_id, 0.0))
        demand = float(d_series.get(wntr_id, 0.0)) * 1000.0  # m3/s -> L/s
        node_out[wntr_id] = {
            "pressure_m": round(pressure, 3),
            "head_m": round(head, 3),
            "demand_lps": round(demand, 3),
        }

    pipe_out: dict[str, dict[str, float]] = {}
    for wntr_pipe in orig_wn.pipe_name_list:
        pipe_obj = orig_wn.get_link(wntr_pipe)
        length_km = max(float(pipe_obj.length) / 1000.0, 0.001)
        if wntr_pipe == burst_wntr_pipe:
            flow_a = abs(float(q_series.get(wntr_pipe, 0.0))) * 1000.0
            flow_b = abs(float(q_series.get(f"{wntr_pipe}_B", 0.0))) * 1000.0
            vel_a = abs(float(v_series.get(wntr_pipe, 0.0)))
            vel_b = abs(float(v_series.get(f"{wntr_pipe}_B", 0.0)))
            hl_a = abs(float(hl_series.get(wntr_pipe, 0.0)))
            hl_b = abs(float(hl_series.get(f"{wntr_pipe}_B", 0.0)))
            flow_lps = max(flow_a, flow_b)
            velocity_ms = max(vel_a, vel_b)
            headloss_m = (hl_a + hl_b) * length_km * 0.5
        else:
            flow_lps = abs(float(q_series.get(wntr_pipe, 0.0))) * 1000.0
            velocity_ms = abs(float(v_series.get(wntr_pipe, 0.0)))
            headloss_m = abs(float(hl_series.get(wntr_pipe, 0.0))) * length_km
        h_start = node_out[pipe_obj.start_node_name]["head_m"]
        h_end = node_out[pipe_obj.end_node_name]["head_m"]
        gradient = abs(h_start - h_end) / length_km
        pipe_out[wntr_pipe] = {
            "flow_lps": round(flow_lps, 3),
            "velocity_ms": round(velocity_ms, 3),
            "headloss_m": round(headloss_m, 3),
            "pressure_gradient": round(gradient, 3),
        }

    leak_flow_lps = 0.0
    if leak_node_name and not leak_isolated:
        leak_flow_lps = max(0.0, float(d_series.get(leak_node_name, 0.0)) * 1000.0)

    return node_out, pipe_out, round(leak_flow_lps, 2), leak_isolated


def get_baseline_pressures() -> dict[str, float]:
    """Compute and cache baseline node pressures (no burst, all valves open, 1.0x pump)."""
    global _BASELINE_CACHE
    if _BASELINE_CACHE is None:
        raw_nodes, _, _, _ = _run_epanet_raw()
        _BASELINE_CACHE = {k: v["pressure_m"] for k, v in raw_nodes.items()}
    return _BASELINE_CACHE


def run_hydraulic_simulation(
    closed_valve_ids: Iterable[str] = (),
    burst_pipe_id: str | None = None,
    leak_emitter: float = 0.04,
    pump_speed: float = 1.0,
    scenario: str = "baseline",
) -> HydraulicSimResult:
    """Run full hydraulic simulation and produce DB-ready Node & Pipe states."""
    burst_wntr_pipe = burst_pipe_id.removeprefix("P-") if burst_pipe_id else None
    baseline = get_baseline_pressures()
    raw_nodes, raw_pipes, leak_flow_lps, leak_isolated = _run_epanet_raw(
        closed_valve_ids=closed_valve_ids,
        burst_wntr_pipe=burst_wntr_pipe,
        leak_emitter=leak_emitter,
        pump_speed=pump_speed,
    )

    orig_wn = load_net1_model()
    nodes: dict[str, NodeHydraulicState] = {}
    junction_pressures: list[float] = []

    for wntr_id, vals in raw_nodes.items():
        node_id = f"N-{wntr_id}"
        base_p = baseline[wntr_id]
        pressure = vals["pressure_m"]
        drop = round(max(0.0, base_p - pressure), 3)
        node_obj = orig_wn.get_node(wntr_id)
        is_junction = node_obj.node_type == "Junction"
        if is_junction:
            junction_pressures.append(pressure)
        if is_junction and (pressure < CRITICAL_MIN_PRESSURE_M or drop >= 25.0):
            alert = "CRITICAL"
        elif is_junction and (pressure < 55.0 or drop >= 10.0):
            alert = "LOW_PRESSURE"
        else:
            alert = "NORMAL"
        nodes[node_id] = NodeHydraulicState(
            node_id=node_id,
            wntr_id=wntr_id,
            pressure_m=pressure,
            head_m=vals["head_m"],
            demand_lps=vals["demand_lps"],
            baseline_pressure_m=base_p,
            pressure_drop_m=drop,
            alert_level=alert,
        )

    pipes: dict[str, PipeHydraulicState] = {}
    for wntr_pipe, vals in raw_pipes.items():
        pipe_id = f"P-{wntr_pipe}"
        pipe_obj = orig_wn.get_link(wntr_pipe)
        n_from = nodes[f"N-{pipe_obj.start_node_name}"]
        n_to = nodes[f"N-{pipe_obj.end_node_name}"]
        is_risk = (
            (pipe_id == burst_pipe_id and not leak_isolated)
            or n_from.alert_level != "NORMAL"
            or n_to.alert_level != "NORMAL"
        )
        pipes[pipe_id] = PipeHydraulicState(
            pipe_id=pipe_id,
            wntr_id=wntr_pipe,
            flow_lps=vals["flow_lps"],
            velocity_ms=vals["velocity_ms"],
            headloss_m=vals["headloss_m"],
            pressure_gradient=vals["pressure_gradient"],
            is_low_pressure_risk=is_risk,
        )

    min_junc = round(min(junction_pressures) if junction_pressures else 0.0, 3)
    logger.info(
        "WNTR EpanetSimulator scenario={} burst={} closed={} pump={}x -> leak={} L/s, min_junc_P={} mH2O",
        scenario,
        burst_pipe_id,
        list(closed_valve_ids),
        pump_speed,
        leak_flow_lps,
        min_junc,
    )
    return HydraulicSimResult(
        scenario=scenario,
        nodes=nodes,
        pipes=pipes,
        leak_flow_lps=leak_flow_lps,
        leak_isolated=leak_isolated,
        min_junction_pressure_m=min_junc,
        pump_speed=pump_speed,
    )
