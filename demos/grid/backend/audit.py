"""PROV-O operational provenance with deterministic SHA-256 hash chaining."""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import datetime, timezone
from typing import Any

import psycopg

GENESIS_HASH = "0" * 64
AUDIT_LOCK_KEY = 1910119103


def canonical_json(obj: Any) -> str:
    """Deterministic UTF-8 canonical JSON serialization for reproducible hashing."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def compute_op_hash(
    prev_hash: str,
    op_id: str,
    activity_uri: str,
    agent_uri: str,
    entity_uri: str,
    action_type: str,
    status: str,
    semantic_version: str,
    payload: dict[str, Any],
    before_state: dict[str, Any],
    after_state: dict[str, Any],
) -> str:
    canonical_record = {
        "prev_hash": prev_hash,
        "op_id": op_id,
        "activity_uri": activity_uri,
        "agent_uri": agent_uri,
        "entity_uri": entity_uri,
        "action_type": action_type,
        "status": status,
        "semantic_version": semantic_version,
        "payload": payload,
        "before_state": before_state,
        "after_state": after_state,
    }
    raw = canonical_json(canonical_record).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def generate_op_id(prefix: str = "OP") -> str:
    ts = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    short = uuid.uuid4().hex[:6].upper()
    return f"{prefix}-{ts}-{short}"


def append_prov_record(
    conn: psycopg.Connection,
    *,
    op_id: str,
    action_type: str,
    status: str,
    semantic_version: str,
    operator: str,
    entity_uri: str,
    payload: dict[str, Any],
    before_state: dict[str, Any],
    after_state: dict[str, Any],
    shacl_report: dict[str, Any],
    parent_op_id: str | None = None,
) -> dict[str, Any]:
    """Append a hash-chained PROV-O record inside the caller's active DB transaction."""
    activity_uri = f"http://vkg.demo/grid/activity/{op_id}"
    agent_uri = f"http://vkg.demo/grid/agent/{operator}"

    with conn.cursor() as cur:
        # Serialize audit chain appends across concurrent transactions
        cur.execute("SELECT pg_advisory_xact_lock(%s)", (AUDIT_LOCK_KEY,))
        cur.execute(
            "SELECT op_hash FROM audit.prov_operations ORDER BY seq_id DESC LIMIT 1"
        )
        row = cur.fetchone()
        prev_hash = str(row[0]) if row else GENESIS_HASH

        op_hash = compute_op_hash(
            prev_hash=prev_hash,
            op_id=op_id,
            activity_uri=activity_uri,
            agent_uri=agent_uri,
            entity_uri=entity_uri,
            action_type=action_type,
            status=status,
            semantic_version=semantic_version,
            payload=payload,
            before_state=before_state,
            after_state=after_state,
        )

        cur.execute(
            """
            INSERT INTO audit.prov_operations (
                op_id, activity_uri, agent_uri, entity_uri, action_type, status,
                semantic_version, parent_op_id, rolled_back,
                payload_json, before_state_json, after_state_json, shacl_report_json,
                prev_hash, op_hash
            ) VALUES (
                %s, %s, %s, %s, %s, %s,
                %s, %s, FALSE,
                %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb,
                %s, %s
            )
            RETURNING seq_id, created_at
            """,
            (
                op_id,
                activity_uri,
                agent_uri,
                entity_uri,
                action_type,
                status,
                semantic_version,
                parent_op_id,
                canonical_json(payload),
                canonical_json(before_state),
                canonical_json(after_state),
                canonical_json(shacl_report),
                prev_hash,
                op_hash,
            ),
        )
        seq_id, created_at = cur.fetchone()

    return {
        "seq_id": int(seq_id),
        "op_id": op_id,
        "activity_uri": activity_uri,
        "agent_uri": agent_uri,
        "entity_uri": entity_uri,
        "action_type": action_type,
        "status": status,
        "semantic_version": semantic_version,
        "parent_op_id": parent_op_id,
        "prev_hash": prev_hash,
        "op_hash": op_hash,
        "created_at": created_at.isoformat(),
    }


def verify_prov_hash_chain(conn: psycopg.Connection) -> dict[str, Any]:
    """Recompute and verify every link in the PROV-O SHA-256 hash chain."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT seq_id, op_id, activity_uri, agent_uri, entity_uri, action_type,
                   status, semantic_version, payload_json, before_state_json,
                   after_state_json, prev_hash, op_hash
            FROM audit.prov_operations
            ORDER BY seq_id ASC
            """
        )
        rows = cur.fetchall()

    expected_prev = GENESIS_HASH
    for r in rows:
        (
            seq_id,
            op_id,
            activity_uri,
            agent_uri,
            entity_uri,
            action_type,
            status,
            semantic_version,
            payload_json,
            before_state_json,
            after_state_json,
            prev_hash,
            op_hash,
        ) = r

        if prev_hash != expected_prev:
            return {
                "valid": False,
                "total_records": len(rows),
                "broken_at": op_id,
                "reason": f"prev_hash mismatch at seq_id={seq_id}",
                "head_hash": expected_prev,
            }

        recomputed = compute_op_hash(
            prev_hash=prev_hash,
            op_id=op_id,
            activity_uri=activity_uri,
            agent_uri=agent_uri,
            entity_uri=entity_uri,
            action_type=action_type,
            status=status,
            semantic_version=semantic_version,
            payload=payload_json,
            before_state=before_state_json,
            after_state=after_state_json,
        )
        if recomputed != op_hash:
            return {
                "valid": False,
                "total_records": len(rows),
                "broken_at": op_id,
                "reason": f"op_hash mismatch at seq_id={seq_id}",
                "head_hash": prev_hash,
            }
        expected_prev = op_hash

    return {
        "valid": True,
        "total_records": len(rows),
        "broken_at": None,
        "reason": "All PROV-O hash chain links verified via SHA-256.",
        "head_hash": expected_prev,
    }


GRID_SIM_ACTION_TYPES = (
    "switch_tie_line",
    "shed_noncritical_load",
    "dispatch_v2g_discharge",
)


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


def compute_grid_audit_rollback_states(
    conn: psycopg.Connection, rows_asc: list[dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    if not rows_asc:
        return result

    last_reset_seq = 0
    for r in rows_asc:
        if (r["status"] == "RESET" or r["action_type"] == "demo_reset") and int(r["seq_id"]) > last_reset_seq:
            last_reset_seq = int(r["seq_id"])

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT load_multiplier, tripped_lines_json, closed_ties_json,
                   shed_loads_json, v2g_dispatch_json, row_version
            FROM scada.sim_state WHERE state_id = 1
            """
        )
        srow = cur.fetchone()
        sim_now = (
            {
                "load_multiplier": float(srow[0]),
                "tripped_lines": [int(x) for x in (srow[1] or [])],
                "closed_ties": [int(x) for x in (srow[2] or [])],
                "shed_loads": {str(k): float(v) for k, v in (srow[3] or {}).items()},
                "v2g_dispatch": {str(k): float(v) for k, v in (srow[4] or {}).items()},
                "row_version": int(srow[5]),
            }
            if srow
            else None
        )

        cur.execute("SELECT line_id, row_version FROM scada.line_telemetry")
        line_rv_map = {int(r[0]): int(r[1]) for r in cur.fetchall()}
        cur.execute("SELECT bus_id, row_version FROM scada.bus_telemetry")
        bus_rv_map = {int(r[0]): int(r[1]) for r in cur.fetchall()}
        cur.execute("SELECT order_id, status, row_version FROM erp.work_orders")
        wo_map = {str(r[0]): {"status": str(r[1]), "row_version": int(r[2])} for r in cur.fetchall()}
        cur.execute("SELECT crew_id, available, row_version FROM erp.crews")
        crew_map = {str(r[0]): {"available": bool(r[1]), "row_version": int(r[2])} for r in cur.fetchall()}
        cur.execute("SELECT part_id, stock_qty, row_version FROM erp.spare_parts")
        part_map = {str(r[0]): {"stock_qty": int(r[1]), "row_version": int(r[2])} for r in cur.fetchall()}
        cur.execute(
            """
            SELECT EXISTS (
                SELECT 1 FROM information_schema.tables
                WHERE table_schema = 'der' AND table_name = 'v2g_charging_hubs'
            )
            """
        )
        v2g_map: dict[str, dict[str, Any]] = {}
        if bool(cur.fetchone()[0]):
            cur.execute("SELECT hub_id, current_discharge_mw, row_version FROM der.v2g_charging_hubs")
            v2g_map = {
                str(r[0]): {"current_discharge_mw": float(r[1]), "row_version": int(r[2])}
                for r in cur.fetchall()
            }

    active_grid_sim_seqs: list[int] = []
    active_wos: list[dict[str, Any]] = []
    latest_sim_rb_rv: tuple[int, int] | None = None

    for r in rows_asc:
        seq = int(r["seq_id"])
        if seq <= last_reset_seq:
            continue
        if r["status"] == "COMMITTED" and not r["rolled_back"]:
            if r["action_type"] in GRID_SIM_ACTION_TYPES:
                active_grid_sim_seqs.append(seq)
            elif r["action_type"] == "dispatch_maintenance_order":
                bs = r["before_state"] or {}
                active_wos.append(
                    {
                        "seq_id": seq,
                        "crew_id": str(bs.get("crew_id") or ""),
                        "part_id": str(bs["part_id"]) if bs.get("part_id") else None,
                    }
                )
        elif (
            r["status"] == "ROLLED_BACK"
            and r["action_type"] == "rollback"
            and str((r["payload"] or {}).get("original_action_type") or "") in GRID_SIM_ACTION_TYPES
        ):
            rb_rv = ((r["after_state"] or {}).get("row_versions") or {}).get("sim_state")
            if isinstance(rb_rv, int):
                latest_sim_rb_rv = (seq, rb_rv)

    for r in rows_asc:
        op_id = str(r["op_id"])
        seq = int(r["seq_id"])
        if r["status"] != "COMMITTED":
            result[op_id] = {"can_rollback": False, "rollback_state": "not_rollbackable"}
            continue
        if r["rolled_back"]:
            result[op_id] = {"can_rollback": False, "rollback_state": "rolled_back"}
            continue
        if seq <= last_reset_seq:
            result[op_id] = {"can_rollback": False, "rollback_state": "superseded"}
            continue
        bs = r["before_state"] or {}
        afs = r["after_state"] or {}
        exp_rv = afs.get("row_versions") or {}

        if r["action_type"] in GRID_SIM_ACTION_TYPES:
            if any(s > seq for s in active_grid_sim_seqs):
                result[op_id] = {"can_rollback": False, "rollback_state": "blocked_by_newer"}
                continue
            if not sim_now:
                result[op_id] = {"can_rollback": False, "rollback_state": "superseded"}
                continue
            sec_ok = True
            v2g_ok = True
            if r["action_type"] == "switch_tie_line":
                lid = int(bs["line_id"])
                sec_ok = line_rv_map.get(lid) == exp_rv.get(f"line_telemetry_{lid}")
            elif r["action_type"] == "shed_noncritical_load":
                bid = int(bs["bus_id"])
                sec_ok = bus_rv_map.get(bid) == exp_rv.get(f"bus_telemetry_{bid}")
            elif r["action_type"] == "dispatch_v2g_discharge":
                hid = str(bs.get("hub_id") or "")
                hrow = v2g_map.get(hid)
                sec_ok = bool(hrow and hrow["row_version"] == exp_rv.get("v2g_hub"))
                v2g_ok = bool(
                    hrow
                    and abs(hrow["current_discharge_mw"] - float(afs.get("current_discharge_mw", 0))) < 1e-6
                )
            exact_match = sim_now["row_version"] == exp_rv.get("sim_state") and sec_ok
            chained_match = (
                latest_sim_rb_rv is not None
                and latest_sim_rb_rv[0] > seq
                and sim_now["row_version"] == latest_sim_rb_rv[1]
                and _sim_state_matches_expected(sim_now, afs.get("sim_state"))
                and v2g_ok
            )
            ok = bool(exact_match or chained_match)
            result[op_id] = {"can_rollback": ok, "rollback_state": "ready" if ok else "superseded"}
        elif r["action_type"] == "dispatch_maintenance_order":
            cid = str(bs.get("crew_id") or "")
            pid = str(bs["part_id"]) if bs.get("part_id") else None
            pqty = int(bs.get("part_qty") or 0)
            if any(
                w["seq_id"] > seq and (w["crew_id"] == cid or (pid and pqty > 0 and w["part_id"] == pid))
                for w in active_wos
            ):
                result[op_id] = {"can_rollback": False, "rollback_state": "blocked_by_newer"}
                continue
            wo_row = wo_map.get(str(bs.get("order_id") or ""))
            crew_row = crew_map.get(cid)
            if not wo_row or wo_row["status"] != "DISPATCHED" or wo_row["row_version"] != exp_rv.get("work_order") or not crew_row:
                result[op_id] = {"can_rollback": False, "rollback_state": "superseded"}
                continue
            crew_ok = crew_row["row_version"] == exp_rv.get("crew") or (crew_row["available"] is False)
            part_ok = True
            if pid and pqty > 0:
                prow = part_map.get(pid)
                part_ok = bool(
                    prow and (prow["row_version"] == exp_rv.get("part") or prow["stock_qty"] == int(afs.get("stock_qty", -1)))
                )
            ok = bool(crew_ok and part_ok)
            result[op_id] = {"can_rollback": ok, "rollback_state": "ready" if ok else "superseded"}
        else:
            result[op_id] = {"can_rollback": False, "rollback_state": "not_rollbackable"}

    return result


def list_prov_operations(conn: psycopg.Connection, limit: int = 50) -> list[dict[str, Any]]:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT seq_id, op_id, activity_uri, agent_uri, entity_uri, action_type,
                   status, semantic_version, parent_op_id, rolled_back,
                   payload_json, before_state_json, after_state_json, shacl_report_json,
                   prev_hash, op_hash, created_at
            FROM audit.prov_operations
            ORDER BY seq_id ASC
            """
        )
        rows = cur.fetchall()

    parsed_asc: list[dict[str, Any]] = []
    for r in rows:
        parsed_asc.append(
            {
                "seq_id": int(r[0]),
                "op_id": r[1],
                "activity_uri": r[2],
                "agent_uri": r[3],
                "entity_uri": r[4],
                "action_type": r[5],
                "status": r[6],
                "semantic_version": r[7],
                "parent_op_id": r[8],
                "rolled_back": bool(r[9]),
                "payload": r[10],
                "before_state": r[11],
                "after_state": r[12],
                "shacl_report": r[13],
                "prev_hash": r[14],
                "op_hash": r[15],
                "created_at": r[16].isoformat(),
            }
        )

    states = compute_grid_audit_rollback_states(conn, parsed_asc)
    out: list[dict[str, Any]] = []
    for item in list(reversed(parsed_asc))[:limit]:
        meta = states.get(str(item["op_id"]), {"can_rollback": False, "rollback_state": "not_rollbackable"})
        item["can_rollback"] = meta["can_rollback"]
        item["rollback_state"] = meta["rollback_state"]
        out.append(item)
    return out
