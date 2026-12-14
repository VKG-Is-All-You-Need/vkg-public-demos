"""PostgreSQL connection helpers and PROV-O SHA-256 hash chain primitives."""

from __future__ import annotations

import hashlib
import json
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

import psycopg
from psycopg.rows import dict_row

from backend.config import PG_RO_DSN, PG_RW_DSN, semantic_version_dir

GENESIS_HASH = "0" * 64


@contextmanager
def get_rw_conn(*, autocommit: bool = False) -> Iterator[psycopg.Connection]:
    """Open a read-write psycopg connection as app_rw."""
    conn = psycopg.connect(PG_RW_DSN, row_factory=dict_row, autocommit=autocommit)
    try:
        yield conn
    finally:
        conn.close()


@contextmanager
def get_ro_conn() -> Iterator[psycopg.Connection]:
    """Open a strictly read-only psycopg connection as ontop_ro."""
    conn = psycopg.connect(PG_RO_DSN, row_factory=dict_row, autocommit=True)
    try:
        yield conn
    finally:
        conn.close()


def file_sha256(path: Path) -> str:
    """Compute SHA-256 hex digest of a file."""
    return hashlib.sha256(path.read_bytes()).hexdigest()


def canonical_json(data: Any) -> str:
    """Deterministic JSON serialization for cryptographic hashing."""
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)


def compute_op_hash(
    *,
    prev_hash: str,
    op_id: str,
    action_type: str,
    actor: str,
    semantic_version: str,
    target_entity: str,
    status: str,
    request_payload: dict[str, Any],
    before_snapshot: dict[str, Any],
    after_snapshot: dict[str, Any],
    created_at_iso: str,
) -> str:
    """Compute deterministic SHA-256 hash linking this PROV-O record to prev_hash."""
    payload = {
        "prev_hash": prev_hash,
        "op_id": op_id,
        "action_type": action_type,
        "actor": actor,
        "semantic_version": semantic_version,
        "target_entity": target_entity,
        "status": status,
        "request_payload": request_payload,
        "before_snapshot": before_snapshot,
        "after_snapshot": after_snapshot,
        "created_at": created_at_iso,
    }
    return hashlib.sha256(canonical_json(payload).encode("utf-8")).hexdigest()


def append_prov_operation(
    cur: psycopg.Cursor,
    *,
    op_id: str,
    action_type: str,
    actor: str,
    semantic_version: str,
    target_entity: str,
    request_payload: dict[str, Any],
    before_snapshot: dict[str, Any],
    after_snapshot: dict[str, Any],
    entity_versions_after: dict[str, Any],
    shacl_conforms: bool,
    shacl_report: dict[str, Any],
    status: str,
    undoes_op_id: str | None = None,
) -> dict[str, Any]:
    """Append a tamper-evident PROV-O record onto audit.prov_operations inside current tx."""
    cur.execute("LOCK TABLE audit.prov_operations IN SHARE ROW EXCLUSIVE MODE")
    cur.execute("SELECT op_hash FROM audit.prov_operations ORDER BY seq_id DESC LIMIT 1")
    row = cur.fetchone()
    prev_hash = row["op_hash"] if row else GENESIS_HASH

    created_at = datetime.now(timezone.utc).replace(microsecond=0)
    created_at_iso = created_at.isoformat()
    op_hash = compute_op_hash(
        prev_hash=prev_hash,
        op_id=op_id,
        action_type=action_type,
        actor=actor,
        semantic_version=semantic_version,
        target_entity=target_entity,
        status=status,
        request_payload=request_payload,
        before_snapshot=before_snapshot,
        after_snapshot=after_snapshot,
        created_at_iso=created_at_iso,
    )

    cur.execute(
        """
        INSERT INTO audit.prov_operations (
            op_id, action_type, actor, semantic_version, target_entity,
            request_payload, before_snapshot, after_snapshot, entity_versions_after,
            shacl_conforms, shacl_report, status, undoes_op_id,
            prev_hash, op_hash, created_at
        ) VALUES (
            %s, %s, %s, %s, %s,
            %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb,
            %s, %s::jsonb, %s, %s,
            %s, %s, %s
        )
        RETURNING seq_id, op_id, action_type, actor, semantic_version, target_entity,
                  status, shacl_conforms, undoes_op_id, prev_hash, op_hash, created_at
        """,
        (
            op_id,
            action_type,
            actor,
            semantic_version,
            target_entity,
            json.dumps(request_payload, ensure_ascii=False, default=str),
            json.dumps(before_snapshot, ensure_ascii=False, default=str),
            json.dumps(after_snapshot, ensure_ascii=False, default=str),
            json.dumps(entity_versions_after, ensure_ascii=False, default=str),
            shacl_conforms,
            json.dumps(shacl_report, ensure_ascii=False, default=str),
            status,
            undoes_op_id,
            prev_hash,
            op_hash,
            created_at,
        ),
    )
    return dict(cur.fetchone())


def verify_prov_hash_chain(conn: psycopg.Connection) -> dict[str, Any]:
    """Verify full SHA-256 chain integrity across audit.prov_operations."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT seq_id, op_id, action_type, actor, semantic_version, target_entity,
                   request_payload, before_snapshot, after_snapshot, status,
                   prev_hash, op_hash, created_at
            FROM audit.prov_operations
            ORDER BY seq_id ASC
            """
        )
        rows = cur.fetchall()

    expected_prev = GENESIS_HASH
    checked = 0
    for r in rows:
        created_at = r["created_at"]
        if isinstance(created_at, datetime):
            created_at_iso = created_at.astimezone(timezone.utc).replace(microsecond=0).isoformat()
        else:
            created_at_iso = str(created_at)

        if r["prev_hash"] != expected_prev:
            return {
                "valid": False,
                "checked_records": checked,
                "broken_at_op_id": r["op_id"],
                "reason": "prev_hash mismatch",
            }
        recomputed = compute_op_hash(
            prev_hash=r["prev_hash"],
            op_id=r["op_id"],
            action_type=r["action_type"],
            actor=r["actor"],
            semantic_version=r["semantic_version"],
            target_entity=r["target_entity"],
            status=r["status"],
            request_payload=r["request_payload"],
            before_snapshot=r["before_snapshot"],
            after_snapshot=r["after_snapshot"],
            created_at_iso=created_at_iso,
        )
        if recomputed != r["op_hash"]:
            return {
                "valid": False,
                "checked_records": checked,
                "broken_at_op_id": r["op_id"],
                "reason": "op_hash recomputation mismatch",
            }
        expected_prev = r["op_hash"]
        checked += 1

    return {
        "valid": True,
        "checked_records": checked,
        "head_hash": expected_prev,
        "broken_at_op_id": None,
        "reason": "OK",
    }


def register_semantic_version_record(
    conn: psycopg.Connection,
    version_id: str,
    status: str,
    approved_by: str | None = None,
    notes: str = "",
) -> None:
    """Upsert semantic version checksums and activation status into audit.semantic_versions."""
    vdir = semantic_version_dir(version_id)
    ont_sha = file_sha256(vdir / "ontology.ttl")
    map_sha = file_sha256(vdir / "mapping.ttl")
    shp_sha = file_sha256(vdir / "shapes.ttl")
    activated_at = datetime.now(timezone.utc) if status == "ACTIVE" else None

    with conn.cursor() as cur:
        if status == "ACTIVE":
            cur.execute(
                "UPDATE audit.semantic_versions SET status = 'INACTIVE' WHERE status = 'ACTIVE' AND version_id <> %s",
                (version_id,),
            )
        cur.execute(
            """
            INSERT INTO audit.semantic_versions (
                version_id, status, ontology_sha256, mapping_sha256, shapes_sha256,
                approved_by, activated_at, notes
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (version_id) DO UPDATE SET
                status = EXCLUDED.status,
                ontology_sha256 = EXCLUDED.ontology_sha256,
                mapping_sha256 = EXCLUDED.mapping_sha256,
                shapes_sha256 = EXCLUDED.shapes_sha256,
                approved_by = COALESCE(EXCLUDED.approved_by, audit.semantic_versions.approved_by),
                activated_at = COALESCE(EXCLUDED.activated_at, audit.semantic_versions.activated_at),
                notes = CASE WHEN EXCLUDED.notes <> '' THEN EXCLUDED.notes ELSE audit.semantic_versions.notes END
            """,
            (version_id, status, ont_sha, map_sha, shp_sha, approved_by, activated_at, notes),
        )
    conn.commit()
