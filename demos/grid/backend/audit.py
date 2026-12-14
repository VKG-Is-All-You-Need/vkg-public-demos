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


def list_prov_operations(conn: psycopg.Connection, limit: int = 50) -> list[dict[str, Any]]:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT seq_id, op_id, activity_uri, agent_uri, entity_uri, action_type,
                   status, semantic_version, parent_op_id, rolled_back,
                   payload_json, before_state_json, after_state_json, shacl_report_json,
                   prev_hash, op_hash, created_at
            FROM audit.prov_operations
            ORDER BY seq_id DESC
            LIMIT %s
            """,
            (limit,),
        )
        rows = cur.fetchall()

    out: list[dict[str, Any]] = []
    for r in rows:
        out.append(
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
    return out
