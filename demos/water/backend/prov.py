"""PROV-O SHA-256 hash-chained audit trail, transactional writeback, and row-version rollback."""

from __future__ import annotations

import hashlib
import json
import uuid
from typing import Any

from loguru import logger

from .db import get_conn
from .seed import apply_hydraulic_result_to_db
from .shacl import validate_proposed_action
from .sim import VALVE_HYDRAULIC_MAP, run_hydraulic_simulation

WATER_REVERSIBLE_TYPES = {
    "close_valves",
    "adjust_pump_boost",
    "dispatch_repair_crew",
    "emergency_bundle",
}
WATER_BARRIER_TYPES = {"demo_reset", "inject_burst", "seed_baseline"}


def _collect_water_entity_keys(after_state: dict[str, Any] | None) -> set[str]:
    keys: set[str] = set()
    s = after_state or {}
    for vid in (s.get("valves") or {}).keys():
        keys.add(f"valve:{vid}")
    for pid in (s.get("pumps") or {}).keys():
        keys.add(f"pump:{pid}")
    for cid in (s.get("crews") or {}).keys():
        keys.add(f"crew:{cid}")
    for wo in s.get("work_orders") or []:
        if isinstance(wo, dict) and wo.get("order_id"):
            keys.add(f"wo:{wo['order_id']}")
    return keys


def _compute_water_rollback_states(conn: Any, rows_asc: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    if not rows_asc:
        return result

    last_barrier_seq = 0
    latest_rollback_seq = 0
    for r in rows_asc:
        seq = int(r["seq_no"])
        if r["action_type"] in WATER_BARRIER_TYPES and seq > last_barrier_seq:
            last_barrier_seq = seq
    for r in rows_asc:
        seq = int(r["seq_no"])
        if seq > last_barrier_seq and r["action_type"] == "rollback" and seq > latest_rollback_seq:
            latest_rollback_seq = seq

    active_ops = [
        {"seq": int(r["seq_no"]), "op_id": r["op_id"], "keys": _collect_water_entity_keys(r.get("after_state"))}
        for r in rows_asc
        if int(r["seq_no"]) > last_barrier_seq
        and r["action_type"] in WATER_REVERSIBLE_TYPES
        and r["shacl_conforms"]
        and not r["is_rolled_back"]
    ]

    with conn.cursor() as cur:
        cur.execute("SELECT valve_id, status, row_version FROM gis.valves")
        valve_map = {r["valve_id"]: dict(r) for r in cur.fetchall()}
        cur.execute("SELECT pump_id, status, speed_multiplier, row_version FROM gis.pumps")
        pump_map = {r["pump_id"]: dict(r) for r in cur.fetchall()}
        cur.execute("SELECT crew_id, status, assigned_order_id, row_version FROM ops.repair_crews")
        crew_map = {r["crew_id"]: dict(r) for r in cur.fetchall()}
        cur.execute("SELECT order_id, status FROM ops.work_orders")
        wo_map = {r["order_id"]: r["status"] for r in cur.fetchall()}

    for r in rows_asc:
        op_id = r["op_id"]
        if r["action_type"] not in WATER_REVERSIBLE_TYPES or not r["shacl_conforms"]:
            result[op_id] = {"reversible": False, "rollback_state": "not_rollbackable"}
            continue
        if r["is_rolled_back"]:
            result[op_id] = {"reversible": False, "rollback_state": "rolled_back"}
            continue
        seq = int(r["seq_no"])
        if seq <= last_barrier_seq:
            result[op_id] = {"reversible": False, "rollback_state": "superseded"}
            continue
        my_keys = _collect_water_entity_keys(r.get("after_state"))
        if any(other["seq"] > seq and bool(my_keys & other["keys"]) for other in active_ops):
            result[op_id] = {"reversible": False, "rollback_state": "blocked_by_newer"}
            continue

        has_newer_rb = latest_rollback_seq > seq
        after_state = r.get("after_state") or {}
        ok = True
        for vid, exp in (after_state.get("valves") or {}).items():
            cur_v = valve_map.get(vid)
            if not cur_v or (
                int(cur_v["row_version"]) != int(exp["row_version"])
                and not (has_newer_rb and cur_v["status"] == exp["status"])
            ):
                ok = False
                break
        if ok:
            for pid, exp in (after_state.get("pumps") or {}).items():
                cur_p = pump_map.get(pid)
                if not cur_p or (
                    int(cur_p["row_version"]) != int(exp["row_version"])
                    and not (
                        has_newer_rb
                        and cur_p["status"] == exp["status"]
                        and abs(float(cur_p["speed_multiplier"]) - float(exp["speed_multiplier"])) < 1e-6
                    )
                ):
                    ok = False
                    break
        if ok:
            for cid, exp in (after_state.get("crews") or {}).items():
                cur_c = crew_map.get(cid)
                if not cur_c or (
                    int(cur_c["row_version"]) != int(exp["row_version"])
                    and not (
                        has_newer_rb
                        and cur_c["status"] == exp["status"]
                        and cur_c.get("assigned_order_id") == exp.get("assigned_order_id")
                    )
                ):
                    ok = False
                    break
        if ok:
            for wo in after_state.get("work_orders") or []:
                status = wo_map.get(wo["order_id"])
                if not status or status == "CANCELLED":
                    ok = False
                    break

        result[op_id] = {"reversible": ok, "rollback_state": "ready" if ok else "superseded"}
    return result


def compute_op_hash(
    prev_hash: str,
    op_id: str,
    action_type: str,
    actor: str,
    target_entities: Any,
    after_state: Any,
    shacl_conforms: bool,
) -> str:
    """Compute deterministic SHA-256 digest linking each PROV-O operation to its predecessor."""
    payload = "|".join(
        [
            prev_hash,
            op_id,
            action_type,
            actor,
            json.dumps(target_entities, sort_keys=True, ensure_ascii=False),
            json.dumps(after_state, sort_keys=True, ensure_ascii=False),
            "true" if shacl_conforms else "false",
        ]
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def append_prov_record(
    conn: Any,
    *,
    op_id: str,
    action_type: str,
    actor: str,
    target_entities: dict[str, Any],
    before_state: dict[str, Any],
    after_state: dict[str, Any],
    shacl_conforms: bool,
    shacl_report: dict[str, Any],
    rolled_back_of: str | None = None,
) -> dict[str, Any]:
    """Append a hash-chained PROV-O record inside an existing DB transaction."""
    with conn.cursor() as cur:
        cur.execute("SELECT op_hash FROM audit.prov_operations ORDER BY seq_no DESC LIMIT 1 FOR UPDATE")
        prev = cur.fetchone()
        prev_hash = prev["op_hash"] if prev else ("0" * 64)
        op_hash = compute_op_hash(
            prev_hash, op_id, action_type, actor, target_entities, after_state, shacl_conforms
        )
        cur.execute(
            """
            INSERT INTO audit.prov_operations (
                op_id, action_type, actor, target_entities,
                before_state, after_state, shacl_conforms, shacl_report,
                rolled_back_of, prev_hash, op_hash
            )
            VALUES (%s, %s, %s, %s::jsonb, %s::jsonb, %s::jsonb, %s, %s::jsonb, %s, %s, %s)
            RETURNING seq_no, created_at
            """,
            (
                op_id,
                action_type,
                actor,
                json.dumps(target_entities, ensure_ascii=False),
                json.dumps(before_state, ensure_ascii=False),
                json.dumps(after_state, ensure_ascii=False),
                shacl_conforms,
                json.dumps(shacl_report, ensure_ascii=False),
                rolled_back_of,
                prev_hash,
                op_hash,
            ),
        )
        row = cur.fetchone()
    return {
        "op_id": op_id,
        "seq_no": row["seq_no"],
        "prev_hash": prev_hash,
        "op_hash": op_hash,
        "created_at": row["created_at"].isoformat(),
    }


def verify_prov_hash_chain() -> dict[str, Any]:
    """Walk the entire audit.prov_operations chain and verify every SHA-256 link."""
    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT op_id, seq_no, action_type, actor, target_entities,
                       after_state, shacl_conforms, prev_hash, op_hash
                FROM audit.prov_operations
                ORDER BY seq_no ASC
                """
            )
            rows = cur.fetchall()

    expected_prev = "0" * 64
    for row in rows:
        if row["prev_hash"] != expected_prev:
            return {
                "valid": False,
                "length": len(rows),
                "broken_at": row["op_id"],
                "reason": "prev_hash mismatch",
                "head_hash": rows[-1]["op_hash"] if rows else None,
            }
        recomputed = compute_op_hash(
            row["prev_hash"],
            row["op_id"],
            row["action_type"],
            row["actor"],
            row["target_entities"],
            row["after_state"],
            bool(row["shacl_conforms"]),
        )
        if recomputed != row["op_hash"]:
            return {
                "valid": False,
                "length": len(rows),
                "broken_at": row["op_id"],
                "reason": "op_hash digest mismatch",
                "head_hash": rows[-1]["op_hash"] if rows else None,
            }
        expected_prev = row["op_hash"]

    return {
        "valid": True,
        "length": len(rows),
        "broken_at": None,
        "head_hash": rows[-1]["op_hash"] if rows else None,
    }


def list_prov_operations(limit: int = 30) -> dict[str, Any]:
    """List recent PROV-O operations alongside live chain verification status."""
    chain_status = verify_prov_hash_chain()
    with get_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT op_id, seq_no, action_type, actor, target_entities,
                       before_state, after_state, shacl_conforms, shacl_report,
                       rolled_back_of, is_rolled_back, prev_hash, op_hash, created_at
                FROM audit.prov_operations
                ORDER BY seq_no ASC
                """
            )
            rows_asc = [dict(r) for r in cur.fetchall()]
        states = _compute_water_rollback_states(conn, rows_asc)

    ops = []
    for r in list(reversed(rows_asc))[:limit]:
        meta = states.get(r["op_id"], {"reversible": False, "rollback_state": "not_rollbackable"})
        ops.append(
            {
                **r,
                "created_at": r["created_at"].isoformat(),
                "reversible": meta["reversible"],
                "rollback_state": meta["rollback_state"],
            }
        )
    return {"chain": chain_status, "operations": ops}


def execute_kinetic_action(
    *,
    action_type: str,
    actor: str = "operator:dispatch",
    valve_ids: list[str] | None = None,
    valve_target_status: str = "CLOSED",
    pump_id: str | None = None,
    pump_speed_multiplier: float | None = None,
    crew_id: str | None = None,
    work_order_summary: str | None = None,
) -> dict[str, Any]:
    """Execute a SHACL-guarded transactional kinetic action inside ONE psycopg transaction.

    Flow inside a single PostgreSQL transaction (app_rw):
      1. SELECT ... FOR UPDATE locks affected valves, pumps, crews, active leaks, and semantic_state.
      2. Compute proposed closed-valve set and pump speed.
      3. Run real WNTR/EPANET hydraulic pre-simulation of the proposed state.
      4. Build temporary rdflib Graph and validate locally via pyshacl (NO Ontop HTTP call).
      5. If SHACL Violation -> explicit ROLLBACK, return HTTP-friendly rejection with violation report.
      6. If SHACL Conforms -> write updated valves/pumps/pipes/crews/work_orders/hydraulics,
         increment row_version, append PROV-O SHA-256 record, and COMMIT.
    """
    valve_ids = list(dict.fromkeys(valve_ids or []))
    op_id = f"OP-{action_type.upper()[:6]}-{uuid.uuid4().hex[:8].upper()}"

    with get_conn(autocommit=False) as conn:
        try:
            with conn.cursor() as cur:
                # Read active semantic version
                cur.execute("SELECT active_version FROM audit.semantic_state WHERE id = 1")
                sem_row = cur.fetchone()
                active_version = sem_row["active_version"] if sem_row else "v1.0"

                # Lock all valves & pumps & active leak events in deterministic order to avoid deadlocks
                cur.execute(
                    "SELECT valve_id, name, pipe_id, valve_role, status, row_version "
                    "FROM gis.valves ORDER BY valve_id FOR UPDATE"
                )
                all_valves = cur.fetchall()
                valve_by_id = {v["valve_id"]: v for v in all_valves}
                for vid in valve_ids:
                    if vid not in valve_by_id:
                        raise ValueError(f"Unknown valve_id: {vid}")

                cur.execute(
                    "SELECT pump_id, name, status, speed_multiplier, max_speed, row_version "
                    "FROM gis.pumps ORDER BY pump_id FOR UPDATE"
                )
                all_pumps = cur.fetchall()
                pump_by_id = {p["pump_id"]: p for p in all_pumps}
                if pump_id and pump_id not in pump_by_id:
                    raise ValueError(f"Unknown pump_id: {pump_id}")

                cur.execute(
                    "SELECT leak_id, pipe_id, leak_area_m2, status "
                    "FROM hydraulic.leak_events ORDER BY leak_id FOR UPDATE"
                )
                leaks = cur.fetchall()
                active_leak = next((lk for lk in leaks if lk["status"] in ("ACTIVE", "ISOLATED")), None)
                burst_pipe_id = active_leak["pipe_id"] if active_leak else None
                leak_emitter = float(active_leak["leak_area_m2"]) if active_leak else 0.04

                candidate_crews: list[dict[str, Any]] = []
                locked_crew: dict[str, Any] | None = None
                if crew_id:
                    cur.execute(
                        "SELECT crew_id, name, status, assigned_order_id, row_version "
                        "FROM ops.repair_crews WHERE crew_id = %s FOR UPDATE",
                        (crew_id,),
                    )
                    locked_crew = cur.fetchone()
                    if not locked_crew:
                        raise ValueError(f"Unknown crew_id: {crew_id}")
                    candidate_crews.append(dict(locked_crew))

                cur.execute(
                    "SELECT facility_id, name, facility_type, is_critical, min_pressure_m, served_by_node_id "
                    "FROM gis.sensitive_facilities ORDER BY facility_id"
                )
                facilities = cur.fetchall()

                # Capture exact BEFORE state (including row_version for safe rollback)
                before_state: dict[str, Any] = {
                    "valves": {
                        vid: {
                            "status": valve_by_id[vid]["status"],
                            "row_version": valve_by_id[vid]["row_version"],
                        }
                        for vid in valve_ids
                    },
                    "pumps": {},
                    "crews": {},
                    "leak_status": {lk["leak_id"]: lk["status"] for lk in leaks},
                    "pipe_status": {},
                }

                # Build proposed valve states
                proposed_valve_status = {v["valve_id"]: v["status"] for v in all_valves}
                for vid in valve_ids:
                    proposed_valve_status[vid] = valve_target_status
                proposed_closed_valves = [vid for vid, st in proposed_valve_status.items() if st == "CLOSED"]

                # Build proposed pump states
                proposed_pumps = [dict(p) for p in all_pumps]
                effective_pump_speed = float(all_pumps[0]["speed_multiplier"]) if all_pumps else 1.0
                if pump_id and pump_speed_multiplier is not None:
                    before_state["pumps"][pump_id] = {
                        "status": pump_by_id[pump_id]["status"],
                        "speed_multiplier": float(pump_by_id[pump_id]["speed_multiplier"]),
                        "row_version": pump_by_id[pump_id]["row_version"],
                    }
                    effective_pump_speed = float(pump_speed_multiplier)
                    for p in proposed_pumps:
                        if p["pump_id"] == pump_id:
                            p["speed_multiplier"] = effective_pump_speed
                            p["status"] = "BOOSTED" if effective_pump_speed > 1.01 else "RUNNING"

                # Pre-simulate proposed action with REAL WNTR/EPANET engine
                sim_res = run_hydraulic_simulation(
                    closed_valve_ids=proposed_closed_valves,
                    burst_pipe_id=burst_pipe_id,
                    leak_emitter=leak_emitter,
                    pump_speed=effective_pump_speed,
                    scenario=f"action_{action_type}",
                )

                # In-transaction local rdflib + pyshacl guardrail validation
                shacl_report = validate_proposed_action(
                    active_version=active_version,
                    sim_result=sim_res,
                    facilities=facilities,
                    pumps=proposed_pumps,
                    candidate_crews=candidate_crews,
                )

                critical_preview = [
                    {
                        "facility_id": f["facility_id"],
                        "name": f["name"],
                        "facility_type": f["facility_type"],
                        "served_by_node_id": f["served_by_node_id"],
                        "simulated_pressure_m": sim_res.nodes[f["served_by_node_id"]].pressure_m,
                        "min_pressure_m": f["min_pressure_m"],
                        "compliant": sim_res.nodes[f["served_by_node_id"]].pressure_m >= f["min_pressure_m"],
                    }
                    for f in facilities
                    if f["is_critical"]
                ]

                # STRICT GATE: if SHACL violation -> ROLLBACK transaction, DB untouched!
                if not shacl_report["conforms"]:
                    conn.rollback()
                    logger.warning(
                        "SHACL GUARDRAIL REJECTED action={} valves={} pump={}x violations={}",
                        action_type,
                        valve_ids,
                        effective_pump_speed,
                        len(shacl_report["violations"]),
                    )
                    return {
                        "accepted": False,
                        "rolled_back_tx": True,
                        "op_id": None,
                        "action_type": action_type,
                        "shacl_report": shacl_report,
                        "simulated_leak_flow_lps": sim_res.leak_flow_lps,
                        "simulated_min_junction_pressure_m": sim_res.min_junction_pressure_m,
                        "critical_facilities": critical_preview,
                        "message": "SHACL 护栏检测到生命线保压/运行违例，数据库事务已严格回滚，未对管网执行写回。",
                    }

                # SHACL CONFORMS -> commit updates in the same locked transaction!
                after_state: dict[str, Any] = {
                    "valves": {},
                    "pumps": {},
                    "crews": {},
                    "work_orders": [],
                    "leak_flow_lps": sim_res.leak_flow_lps,
                    "min_junction_pressure_m": sim_res.min_junction_pressure_m,
                }

                # 1. Update valves
                affected_pipes: set[str] = set()
                for vid in valve_ids:
                    cur.execute(
                        """
                        UPDATE gis.valves
                        SET status = %s, row_version = row_version + 1
                        WHERE valve_id = %s
                        RETURNING status, row_version, pipe_id
                        """,
                        (valve_target_status, vid),
                    )
                    urow = cur.fetchone()
                    after_state["valves"][vid] = {
                        "status": urow["status"],
                        "row_version": urow["row_version"],
                    }
                    affected_pipes.add(urow["pipe_id"])

                # Update affected pipe statuses cleanly
                if affected_pipes:
                    cur.execute(
                        "SELECT pipe_id, status, row_version FROM gis.water_pipes WHERE pipe_id = ANY(%s) FOR UPDATE",
                        (sorted(affected_pipes),),
                    )
                    for prow in cur.fetchall():
                        pid = prow["pipe_id"]
                        before_state["pipe_status"][pid] = {
                            "status": prow["status"],
                            "row_version": prow["row_version"],
                        }
                        # Determine whether all valves controlling this pipe are closed
                        pipe_valves = [v for v in all_valves if v["pipe_id"] == pid]
                        if pid == burst_pipe_id and sim_res.leak_isolated:
                            new_pstatus = "CLOSED"
                        elif any(proposed_valve_status[v["valve_id"]] == "CLOSED" and VALVE_HYDRAULIC_MAP.get(v["valve_id"], ("", ""))[1] == "whole" for v in pipe_valves):
                            new_pstatus = "CLOSED"
                        elif pid == burst_pipe_id:
                            new_pstatus = "BURST"
                        else:
                            new_pstatus = "OPEN"
                        cur.execute(
                            "UPDATE gis.water_pipes SET status = %s, row_version = row_version + 1 WHERE pipe_id = %s",
                            (new_pstatus, pid),
                        )

                # 2. Update pump
                if pump_id and pump_speed_multiplier is not None:
                    new_pstatus = "BOOSTED" if effective_pump_speed > 1.01 else "RUNNING"
                    cur.execute(
                        """
                        UPDATE gis.pumps
                        SET status = %s, speed_multiplier = %s, row_version = row_version + 1
                        WHERE pump_id = %s
                        RETURNING status, speed_multiplier, row_version
                        """,
                        (new_pstatus, effective_pump_speed, pump_id),
                    )
                    prow = cur.fetchone()
                    after_state["pumps"][pump_id] = {
                        "status": prow["status"],
                        "speed_multiplier": float(prow["speed_multiplier"]),
                        "row_version": prow["row_version"],
                    }

                # 3. Dispatch repair crew + create work order
                if locked_crew:
                    order_id = f"WO-{uuid.uuid4().hex[:8].upper()}"
                    target_id = active_leak["leak_id"] if active_leak else (burst_pipe_id or "NETWORK")
                    summary = work_order_summary or f"应急爆管关阀隔离与抢修处置 ({target_id})"
                    before_state["crews"][locked_crew["crew_id"]] = {
                        "status": locked_crew["status"],
                        "assigned_order_id": locked_crew["assigned_order_id"],
                        "row_version": locked_crew["row_version"],
                    }
                    cur.execute(
                        """
                        INSERT INTO ops.work_orders (order_id, order_type, target_id, crew_id, status, summary)
                        VALUES (%s, 'EMERGENCY_BURST_REPAIR', %s, %s, 'DISPATCHED', %s)
                        RETURNING order_id, row_version
                        """,
                        (order_id, target_id, locked_crew["crew_id"], summary),
                    )
                    wo_row = cur.fetchone()
                    cur.execute(
                        """
                        UPDATE ops.repair_crews
                        SET status = 'DISPATCHED', assigned_order_id = %s, row_version = row_version + 1
                        WHERE crew_id = %s
                        RETURNING status, assigned_order_id, row_version
                        """,
                        (order_id, locked_crew["crew_id"]),
                    )
                    crow = cur.fetchone()
                    after_state["crews"][locked_crew["crew_id"]] = {
                        "status": crow["status"],
                        "assigned_order_id": crow["assigned_order_id"],
                        "row_version": crow["row_version"],
                    }
                    after_state["work_orders"].append(
                        {"order_id": wo_row["order_id"], "row_version": wo_row["row_version"]}
                    )

                # 4. Update leak event status & persisted WNTR hydraulics
                if active_leak:
                    new_leak_status = "ISOLATED" if sim_res.leak_isolated else "ACTIVE"
                    cur.execute(
                        """
                        UPDATE hydraulic.leak_events
                        SET status = %s, leak_flow_lps = %s
                        WHERE leak_id = %s
                        """,
                        (new_leak_status, sim_res.leak_flow_lps, active_leak["leak_id"]),
                    )
                    after_state["leak_status"] = {active_leak["leak_id"]: new_leak_status}

                apply_hydraulic_result_to_db(conn, sim_res)

                # 5. Append PROV-O SHA-256 hash-chained audit record
                target_entities = {
                    "valve_ids": valve_ids,
                    "pump_id": pump_id,
                    "pump_speed_multiplier": pump_speed_multiplier,
                    "crew_id": crew_id,
                }
                prov_meta = append_prov_record(
                    conn,
                    op_id=op_id,
                    action_type=action_type,
                    actor=actor,
                    target_entities=target_entities,
                    before_state=before_state,
                    after_state=after_state,
                    shacl_conforms=True,
                    shacl_report={
                        "conforms": True,
                        "violations": [],
                        "graph_triples": shacl_report["graph_triples"],
                        "active_version": active_version,
                    },
                )

            conn.commit()
        except Exception:
            conn.rollback()
            raise

    logger.success(
        "Committed kinetic action op_id={} type={} leak={} L/s min_P={} mH2O",
        op_id,
        action_type,
        sim_res.leak_flow_lps,
        sim_res.min_junction_pressure_m,
    )
    return {
        "accepted": True,
        "rolled_back_tx": False,
        "op_id": op_id,
        "action_type": action_type,
        "prov": prov_meta,
        "shacl_report": shacl_report,
        "simulated_leak_flow_lps": sim_res.leak_flow_lps,
        "simulated_min_junction_pressure_m": sim_res.min_junction_pressure_m,
        "critical_facilities": critical_preview,
        "after_state": after_state,
        "message": "SHACL 护栏全部通过，应急动作已提交写回并记入 PROV-O SHA-256 哈希审计链。",
    }


def rollback_operation(op_id: str, actor: str = "operator:rollback") -> dict[str, Any]:
    """One-click version-checked rollback of a committed PROV-O kinetic action."""
    rollback_op_id = f"OP-ROLLBK-{uuid.uuid4().hex[:8].upper()}"

    with get_conn(autocommit=False) as conn:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT op_id, action_type, before_state, after_state,
                           shacl_conforms, is_rolled_back
                    FROM audit.prov_operations
                    WHERE op_id = %s
                    FOR UPDATE
                    """,
                    (op_id,),
                )
                orig = cur.fetchone()
                if not orig:
                    raise ValueError(f"Audit operation not found: {op_id}")
                if orig["is_rolled_back"]:
                    raise RuntimeError(f"Operation {op_id} has already been rolled back")
                if not orig["shacl_conforms"]:
                    raise RuntimeError(f"Operation {op_id} was rejected and never committed")
                if orig["action_type"] not in (
                    "close_valves",
                    "adjust_pump_boost",
                    "dispatch_repair_crew",
                    "emergency_bundle",
                ):
                    raise RuntimeError(f"Operation type {orig['action_type']} does not support rollback")

                before_state = orig["before_state"]
                after_state = orig["after_state"]

                cur.execute(
                    """
                    SELECT seq_no, op_id, action_type, after_state, shacl_conforms, is_rolled_back
                    FROM audit.prov_operations
                    ORDER BY seq_no ASC
                    """
                )
                all_rows = [dict(r) for r in cur.fetchall()]
                last_barrier_seq = 0
                for r in all_rows:
                    seq = int(r["seq_no"])
                    if r["action_type"] in WATER_BARRIER_TYPES and seq > last_barrier_seq:
                        last_barrier_seq = seq
                orig_seq = int(orig["seq_no"])
                if orig_seq <= last_barrier_seq:
                    raise RuntimeError(f"Operation {op_id} was superseded by a subsequent reset or burst injection")
                orig_keys = _collect_water_entity_keys(after_state)
                for r in all_rows:
                    seq = int(r["seq_no"])
                    if (
                        seq > orig_seq
                        and seq > last_barrier_seq
                        and r["action_type"] in WATER_REVERSIBLE_TYPES
                        and r["shacl_conforms"]
                        and not r["is_rolled_back"]
                    ):
                        overlap = orig_keys & _collect_water_entity_keys(r.get("after_state"))
                        if overlap:
                            raise RuntimeError(
                                f"Row version conflict: newer operation {r['op_id']} modified {next(iter(overlap))}"
                            )
                has_newer_rb = any(
                    int(r["seq_no"]) > orig_seq
                    and int(r["seq_no"]) > last_barrier_seq
                    and r["action_type"] == "rollback"
                    for r in all_rows
                )

                # Optimistic row-version checks & restorations
                restored_summary: dict[str, Any] = {"valves": {}, "pumps": {}, "crews": {}, "work_orders": []}

                # 1. Restore valves with optimistic row_version check (or LIFO post-rollback match)
                for vid, expected_after in after_state.get("valves", {}).items():
                    cur.execute(
                        "SELECT status, row_version FROM gis.valves WHERE valve_id = %s FOR UPDATE",
                        (vid,),
                    )
                    cur_v = cur.fetchone()
                    exact_rv = cur_v and int(cur_v["row_version"]) == int(expected_after["row_version"])
                    chained_ok = bool(cur_v and has_newer_rb and cur_v["status"] == expected_after["status"])
                    if not exact_rv and not chained_ok:
                        raise RuntimeError(
                            f"Row version conflict on valve {vid}: expected v{expected_after['row_version']}, "
                            f"found v{cur_v['row_version']}"
                        )
                    prev_status = before_state["valves"][vid]["status"]
                    cur.execute(
                        "UPDATE gis.valves SET status = %s, row_version = row_version + 1 WHERE valve_id = %s RETURNING status, row_version",
                        (prev_status, vid),
                    )
                    rrow = cur.fetchone()
                    restored_summary["valves"][vid] = {"status": rrow["status"], "row_version": rrow["row_version"]}

                # Restore pipe statuses
                for pid, prev_pipe in before_state.get("pipe_status", {}).items():
                    cur.execute(
                        "UPDATE gis.water_pipes SET status = %s, row_version = row_version + 1 WHERE pipe_id = %s",
                        (prev_pipe["status"], pid),
                    )

                # 2. Restore pumps with optimistic row_version check (or LIFO post-rollback match)
                for pid, expected_after in after_state.get("pumps", {}).items():
                    cur.execute(
                        "SELECT status, speed_multiplier, row_version FROM gis.pumps WHERE pump_id = %s FOR UPDATE",
                        (pid,),
                    )
                    cur_p = cur.fetchone()
                    exact_rv = cur_p and int(cur_p["row_version"]) == int(expected_after["row_version"])
                    chained_ok = bool(
                        cur_p
                        and has_newer_rb
                        and cur_p["status"] == expected_after["status"]
                        and abs(float(cur_p["speed_multiplier"]) - float(expected_after["speed_multiplier"])) < 1e-6
                    )
                    if not exact_rv and not chained_ok:
                        raise RuntimeError(
                            f"Row version conflict on pump {pid}: expected v{expected_after['row_version']}, "
                            f"found v{cur_p['row_version']}"
                        )
                    prev_p = before_state["pumps"][pid]
                    cur.execute(
                        """
                        UPDATE gis.pumps
                        SET status = %s, speed_multiplier = %s, row_version = row_version + 1
                        WHERE pump_id = %s
                        RETURNING status, speed_multiplier, row_version
                        """,
                        (prev_p["status"], prev_p["speed_multiplier"], pid),
                    )
                    rrow = cur.fetchone()
                    restored_summary["pumps"][pid] = {
                        "status": rrow["status"],
                        "speed_multiplier": float(rrow["speed_multiplier"]),
                        "row_version": rrow["row_version"],
                    }

                # 3. Restore crews & cancel work orders with optimistic row_version check (or LIFO match)
                for cid, expected_after in after_state.get("crews", {}).items():
                    cur.execute(
                        "SELECT status, assigned_order_id, row_version FROM ops.repair_crews WHERE crew_id = %s FOR UPDATE",
                        (cid,),
                    )
                    cur_c = cur.fetchone()
                    exact_rv = cur_c and int(cur_c["row_version"]) == int(expected_after["row_version"])
                    chained_ok = bool(
                        cur_c
                        and has_newer_rb
                        and cur_c["status"] == expected_after["status"]
                        and cur_c.get("assigned_order_id") == expected_after.get("assigned_order_id")
                    )
                    if not exact_rv and not chained_ok:
                        raise RuntimeError(
                            f"Row version conflict on crew {cid}: expected v{expected_after['row_version']}, "
                            f"found v{cur_c['row_version']}"
                        )
                    prev_c = before_state["crews"][cid]
                    cur.execute(
                        """
                        UPDATE ops.repair_crews
                        SET status = %s, assigned_order_id = %s, row_version = row_version + 1
                        WHERE crew_id = %s
                        RETURNING status, assigned_order_id, row_version
                        """,
                        (prev_c["status"], prev_c["assigned_order_id"], cid),
                    )
                    rrow = cur.fetchone()
                    restored_summary["crews"][cid] = {
                        "status": rrow["status"],
                        "assigned_order_id": rrow["assigned_order_id"],
                        "row_version": rrow["row_version"],
                    }

                for wo in after_state.get("work_orders", []):
                    cur.execute(
                        """
                        UPDATE ops.work_orders
                        SET status = 'CANCELLED', row_version = row_version + 1, updated_at = NOW()
                        WHERE order_id = %s
                        RETURNING order_id, status
                        """,
                        (wo["order_id"],),
                    )
                    wrow = cur.fetchone()
                    if wrow:
                        restored_summary["work_orders"].append(dict(wrow))

                # 4. Restore leak statuses and re-run real WNTR hydraulic simulation
                for lid, prev_lstatus in before_state.get("leak_status", {}).items():
                    cur.execute(
                        "UPDATE hydraulic.leak_events SET status = %s WHERE leak_id = %s",
                        (prev_lstatus, lid),
                    )

                cur.execute("SELECT valve_id FROM gis.valves WHERE status = 'CLOSED'")
                closed_valves = [r["valve_id"] for r in cur.fetchall()]
                cur.execute("SELECT speed_multiplier FROM gis.pumps LIMIT 1")
                prow = cur.fetchone()
                pump_speed = float(prow["speed_multiplier"]) if prow else 1.0
                cur.execute("SELECT leak_id, pipe_id, leak_area_m2, status FROM hydraulic.leak_events LIMIT 1")
                lrow = cur.fetchone()
                burst_pipe_id = lrow["pipe_id"] if lrow and lrow["status"] in ("ACTIVE", "ISOLATED") else None
                leak_emitter = float(lrow["leak_area_m2"]) if lrow else 0.04

                sim_res = run_hydraulic_simulation(
                    closed_valve_ids=closed_valves,
                    burst_pipe_id=burst_pipe_id,
                    leak_emitter=leak_emitter,
                    pump_speed=pump_speed,
                    scenario=f"rollback_{op_id}",
                )
                apply_hydraulic_result_to_db(conn, sim_res)
                if lrow:
                    cur.execute(
                        "UPDATE hydraulic.leak_events SET leak_flow_lps = %s WHERE leak_id = %s",
                        (sim_res.leak_flow_lps, lrow["leak_id"]),
                    )

                # Mark original operation as rolled back
                cur.execute(
                    "UPDATE audit.prov_operations SET is_rolled_back = TRUE WHERE op_id = %s",
                    (op_id,),
                )

                # Append rollback PROV-O record to SHA-256 chain
                restored_summary["leak_flow_lps"] = sim_res.leak_flow_lps
                restored_summary["min_junction_pressure_m"] = sim_res.min_junction_pressure_m
                prov_meta = append_prov_record(
                    conn,
                    op_id=rollback_op_id,
                    action_type="rollback",
                    actor=actor,
                    target_entities={"rolled_back_of": op_id},
                    before_state=after_state,
                    after_state=restored_summary,
                    shacl_conforms=True,
                    shacl_report={"conforms": True, "violations": [], "rollback_of": op_id},
                    rolled_back_of=op_id,
                )

            conn.commit()
        except Exception:
            conn.rollback()
            raise

    logger.info("Rolled back {} -> new PROV-O record {}", op_id, rollback_op_id)
    return {
        "rolled_back_of": op_id,
        "rollback_op_id": rollback_op_id,
        "prov": prov_meta,
        "restored_state": restored_summary,
        "message": f"已完成行版本校验并一键撤回 {op_id}，水力状态已恢复，撤回溯源已追加至 PROV-O 哈希链。",
    }
