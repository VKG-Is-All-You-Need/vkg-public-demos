"""Kinetic Dynamic Ontology Engine: Transactional SHACL Guardrail + PROV-O SHA-256 Audit & Rollback.

CRITICAL ARCHITECTURAL INVARIANT:
- Every write-back action opens a SINGLE `psycopg` transaction as `app_rw`.
- Acquires `SELECT ... FOR UPDATE` row locks on every affected asset, order, spare part, and technician.
- Evaluates post-change invariants by assembling a compact in-memory `rdflib.Graph` inside the same
  transaction and running `pyshacl.validate` against the active semantic version's `shapes.ttl`.
- NEVER calls Ontop HTTP during transaction validation (no separate read session, zero TOCTOU race).
- On SHACL Violation: immediately rolls back the transaction (DB unchanged) and returns structured
  violation details.
- On SHACL Pass: commits DB mutation, bumps `row_version`, and appends a SHA-256 hash-chained
  PROV-O provenance entry (`prev_hash` -> `op_hash`) supporting strict row-version one-click rollback.
"""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pyshacl
from loguru import logger
from pydantic import BaseModel, Field
from rdflib import Graph, Literal, Namespace, RDF, URIRef, XSD

from backend.config import SEMANTIC_DIR
from backend.db import get_rw_conn
from backend.vkg import get_active_semantic_version

FACT = Namespace("https://vkg-demo.industrial/factory#")
SH = Namespace("http://www.w3.org/ns/shacl#")
GENESIS_HASH = "0" * 64
AUDIT_ADVISORY_LOCK_KEY = 19401001
ROLLBACKABLE_OP_TYPES = {
    "SCHEDULE_PREVENTIVE_MAINTENANCE",
    "REROUTE_PRODUCTION_ORDER",
    "RESERVE_SPARE_PART",
}


def _collect_factory_entity_keys(after_snap: dict[str, Any] | None) -> set[str]:
    keys: set[str] = set()
    s = after_snap or {}
    if isinstance(s.get("order"), dict) and s["order"].get("order_id"):
        keys.add(f"order:{s['order']['order_id']}")
    if isinstance(s.get("spare_part"), dict) and s["spare_part"].get("part_sku"):
        keys.add(f"part:{s['spare_part']['part_sku']}")
    if isinstance(s.get("asset"), dict) and s["asset"].get("asset_id"):
        keys.add(f"asset:{s['asset']['asset_id']}")
    if isinstance(s.get("health"), dict) and s["health"].get("asset_id"):
        keys.add(f"health:{s['health']['asset_id']}")
    if s.get("maintenance_window_created"):
        keys.add(f"wo:{s['maintenance_window_created']}")
    return keys


# ─── Strongly Typed Kinetic Action Schemas ────────────────────────────────────


class ScheduleMaintenanceRequest(BaseModel):
    asset_id: str = Field(..., min_length=2, max_length=32)
    technician_id: str = Field(..., min_length=2, max_length=32)
    part_sku: str = Field(..., min_length=2, max_length=64)
    part_qty: int = Field(default=1, ge=1, le=20)
    window_start_h: float = Field(default=2.0, ge=0.0, le=168.0)
    window_duration_h: float = Field(default=6.0, ge=0.5, le=72.0)
    action_type: str = Field(default="SPINDLE_BEARING_REPLACEMENT", max_length=64)
    actor: str = Field(default="plant-ops-director", max_length=64)


class RerouteOrderRequest(BaseModel):
    order_id: str = Field(..., min_length=2, max_length=64)
    target_asset_id: str = Field(..., min_length=2, max_length=32)
    actor: str = Field(default="mes-production-planner", max_length=64)


class ReserveSparePartRequest(BaseModel):
    part_sku: str = Field(..., min_length=2, max_length=64)
    qty: int = Field(default=1, ge=0, le=50)
    reason: str = Field(default="PREVENTIVE_MAINTENANCE_HOLD", max_length=128)
    actor: str = Field(default="erp-warehouse-lead", max_length=64)


# ─── SHACL Helper (In-Memory rdflib + pyshacl, Zero Ontop HTTP) ───────────────


def _load_active_shapes_graph() -> tuple[Graph, str]:
    version = get_active_semantic_version()
    shapes_path: Path = SEMANTIC_DIR / version / "shapes.ttl"
    if not shapes_path.exists():
        shapes_path = SEMANTIC_DIR / "v1.0" / "shapes.ttl"
        version = "v1.0"
    g = Graph()
    g.parse(str(shapes_path), format="turtle")
    return g, version


def _run_pyshacl(data_graph: Graph) -> tuple[bool, list[dict[str, Any]], str, str]:
    shapes_graph, version = _load_active_shapes_graph()
    conforms, results_graph, results_text = pyshacl.validate(
        data_graph=data_graph,
        shacl_graph=shapes_graph,
        inference="none",
        abort_on_first=False,
        allow_infos=True,
        allow_warnings=True,
    )
    violations: list[dict[str, Any]] = []
    for res in results_graph.subjects(RDF.type, SH.ValidationResult):
        focus = results_graph.value(res, SH.focusNode)
        path = results_graph.value(res, SH.resultPath)
        sev = results_graph.value(res, SH.resultSeverity)
        msg = results_graph.value(res, SH.resultMessage)
        val = results_graph.value(res, SH.value)
        constraint = results_graph.value(res, SH.sourceConstraintComponent)
        violations.append(
            {
                "focus_node": str(focus) if focus else "",
                "path": str(path).split("#")[-1] if path else "",
                "severity": str(sev).split("#")[-1] if sev else "Violation",
                "constraint": str(constraint).split("#")[-1] if constraint else "",
                "value": str(val) if val is not None else "",
                "message": str(msg) if msg else "SHACL constraint violated",
            }
        )
    return bool(conforms), violations, results_text, version


# ─── PROV-O Hash Chain Helpers ────────────────────────────────────────────────


def compute_op_hash(
    op_id: str,
    op_type: str,
    actor: str,
    target_entity: str,
    request_payload_json: str,
    before_snapshot_json: str,
    after_snapshot_json: str,
    prev_hash: str,
) -> str:
    material = "|".join(
        [
            op_id,
            op_type,
            actor,
            target_entity,
            request_payload_json,
            before_snapshot_json,
            after_snapshot_json,
            prev_hash,
        ]
    )
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def _canonical_json(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, default=str)


def _append_prov_record(
    cur: Any,
    *,
    op_id: str,
    op_type: str,
    actor: str,
    target_entity: str,
    summary: str,
    request_payload: dict[str, Any],
    before_snapshot: dict[str, Any],
    after_snapshot: dict[str, Any],
    shacl_conforms: bool,
    shacl_report: dict[str, Any],
    rollback_of_op_id: str | None = None,
) -> tuple[str, str]:
    cur.execute("SELECT pg_advisory_xact_lock(%s)", (AUDIT_ADVISORY_LOCK_KEY,))
    cur.execute(
        "SELECT op_hash FROM audit.prov_operations ORDER BY seq_no DESC LIMIT 1"
    )
    prev_row = cur.fetchone()
    prev_hash = prev_row["op_hash"] if prev_row else GENESIS_HASH

    req_json = _canonical_json(request_payload)
    before_json = _canonical_json(before_snapshot)
    after_json = _canonical_json(after_snapshot)
    report_json = _canonical_json(shacl_report)

    op_hash = compute_op_hash(
        op_id=op_id,
        op_type=op_type,
        actor=actor,
        target_entity=target_entity,
        request_payload_json=req_json,
        before_snapshot_json=before_json,
        after_snapshot_json=after_json,
        prev_hash=prev_hash,
    )
    cur.execute(
        """
        INSERT INTO audit.prov_operations (
            op_id, op_type, actor, target_entity, summary,
            request_payload_json, before_snapshot_json, after_snapshot_json,
            shacl_conforms, shacl_report_json, rolled_back, rollback_of_op_id,
            prev_hash, op_hash
        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, FALSE, %s, %s, %s)
        """,
        (
            op_id,
            op_type,
            actor,
            target_entity,
            summary,
            req_json,
            before_json,
            after_json,
            shacl_conforms,
            report_json,
            rollback_of_op_id,
            prev_hash,
            op_hash,
        ),
    )
    return prev_hash, op_hash


# ─── Action 1: Schedule Preventive Maintenance ────────────────────────────────


def execute_schedule_maintenance(req: ScheduleMaintenanceRequest) -> dict[str, Any]:
    """Transactionally validate & commit preventive maintenance + spare part lock."""
    op_id = f"OP-{uuid.uuid4().hex[:10].upper()}"
    work_order_id = f"MWO-{uuid.uuid4().hex[:8].upper()}"

    with get_rw_conn(autocommit=False) as conn:
        try:
            with conn.cursor() as cur:
                # 1. Lock all involved rows inside ONE transaction
                cur.execute(
                    "SELECT * FROM aas.asset_shells WHERE asset_id = %s FOR UPDATE",
                    (req.asset_id,),
                )
                asset = cur.fetchone()
                if not asset:
                    conn.rollback()
                    raise ValueError(f"未找到设备 {req.asset_id}")

                cur.execute(
                    "SELECT * FROM telemetry.asset_health_latest WHERE asset_id = %s FOR UPDATE",
                    (req.asset_id,),
                )
                health = cur.fetchone()

                cur.execute(
                    "SELECT * FROM erp.spare_parts WHERE part_sku = %s FOR UPDATE",
                    (req.part_sku,),
                )
                part = cur.fetchone()
                if not part:
                    conn.rollback()
                    raise ValueError(f"未找到备件 {req.part_sku}")

                cur.execute(
                    "SELECT * FROM erp.technicians WHERE technician_id = %s FOR UPDATE",
                    (req.technician_id,),
                )
                tech = cur.fetchone()
                if not tech:
                    conn.rollback()
                    raise ValueError(f"未找到维修技师 {req.technician_id}")

                cur.execute(
                    """
                    SELECT * FROM mes.production_orders
                    WHERE assigned_asset_id = %s AND status IN ('IN_PROGRESS', 'SCHEDULED')
                    ORDER BY order_id
                    FOR UPDATE
                    """,
                    (req.asset_id,),
                )
                active_orders = cur.fetchall()

                # 2. Compute post-change factual attributes inside the locked transaction
                blocking_orders = [
                    o
                    for o in active_orders
                    if o["priority"] == "URGENT"
                    or float(o["due_in_hours"]) <= (req.window_start_h + req.window_duration_h + 24.0)
                ]
                cert_types = [c.strip() for c in str(tech["certified_asset_types"]).split(",")]
                tech_certified = str(asset["asset_type"]) in cert_types
                tech_available = bool(tech["available"])
                part_compatible = str(part["compatible_asset_type"]) == str(asset["asset_type"])
                post_reserve_stock = int(part["stock_qty"]) - (int(part["reserved_qty"]) + req.part_qty)

                # 3. Build compact rdflib graph & run pyshacl (NO Ontop HTTP call!)
                g = Graph()
                node = URIRef(f"https://vkg-demo.industrial/factory/proposed-action/{op_id}")
                g.add((node, RDF.type, FACT.ProposedMaintenanceAction))
                g.add((node, FACT.blockingUrgentOrderCount, Literal(len(blocking_orders), datatype=XSD.integer)))
                g.add((node, FACT.technicianCertified, Literal(tech_certified, datatype=XSD.boolean)))
                g.add((node, FACT.technicianAvailable, Literal(tech_available, datatype=XSD.boolean)))
                g.add((node, FACT.postReservePartStock, Literal(post_reserve_stock, datatype=XSD.integer)))
                g.add((node, FACT.partCompatible, Literal(part_compatible, datatype=XSD.boolean)))
                g.add((node, FACT.windowDurationHours, Literal(float(req.window_duration_h), datatype=XSD.double)))

                conforms, violations, report_text, sem_version = _run_pyshacl(g)
                evaluated_facts = {
                    "asset_id": req.asset_id,
                    "asset_type": asset["asset_type"],
                    "blocking_urgent_orders": [o["order_id"] for o in blocking_orders],
                    "blocking_urgent_order_count": len(blocking_orders),
                    "technician_id": req.technician_id,
                    "technician_certified": tech_certified,
                    "technician_available": tech_available,
                    "part_sku": req.part_sku,
                    "part_compatible": part_compatible,
                    "current_available_stock": int(part["stock_qty"]) - int(part["reserved_qty"]),
                    "post_reserve_part_stock": post_reserve_stock,
                    "window_duration_hours": req.window_duration_h,
                }

                if not conforms:
                    conn.rollback()
                    logger.warning(
                        "SHACL guardrail BLOCKED schedule_preventive_maintenance on {} ({} violations); transaction rolled back",
                        req.asset_id,
                        len(violations),
                    )
                    return {
                        "ok": False,
                        "committed": False,
                        "blocked_by_shacl": True,
                        "action": "schedule_preventive_maintenance",
                        "semantic_version": sem_version,
                        "shacl_conforms": False,
                        "violations": violations,
                        "evaluated_facts": evaluated_facts,
                        "report_text": report_text,
                    }

                # 4. Compliant -> capture before snapshot, apply writes, bump row_version
                before_snapshot = {
                    "asset": {
                        "asset_id": asset["asset_id"],
                        "status": asset["status"],
                        "row_version": int(asset["row_version"]),
                    },
                    "health": {
                        "asset_id": health["asset_id"],
                        "risk_level": health["risk_level"],
                        "shock_active": bool(health["shock_active"]),
                        "row_version": int(health["row_version"]),
                    }
                    if health
                    else None,
                    "spare_part": {
                        "part_sku": part["part_sku"],
                        "stock_qty": int(part["stock_qty"]),
                        "reserved_qty": int(part["reserved_qty"]),
                        "row_version": int(part["row_version"]),
                    },
                    "maintenance_window_created": None,
                }

                cur.execute(
                    """
                    UPDATE erp.spare_parts
                    SET reserved_qty = reserved_qty + %s,
                        row_version = row_version + 1
                    WHERE part_sku = %s
                    RETURNING stock_qty, reserved_qty, row_version
                    """,
                    (req.part_qty, req.part_sku),
                )
                part_after = cur.fetchone()

                cur.execute(
                    """
                    UPDATE aas.asset_shells
                    SET status = 'MAINTENANCE_SCHEDULED',
                        row_version = row_version + 1
                    WHERE asset_id = %s
                    RETURNING status, row_version
                    """,
                    (req.asset_id,),
                )
                asset_after = cur.fetchone()

                health_after = None
                if health:
                    cur.execute(
                        """
                        UPDATE telemetry.asset_health_latest
                        SET risk_level = 'MITIGATED',
                            row_version = row_version + 1
                        WHERE asset_id = %s
                        RETURNING risk_level, shock_active, row_version
                        """,
                        (req.asset_id,),
                    )
                    health_after = cur.fetchone()

                cur.execute(
                    """
                    INSERT INTO mes.maintenance_windows (
                        work_order_id, asset_id, window_start_h, window_duration_h,
                        action_type, technician_id, part_sku, part_qty,
                        status, created_by_op_id, row_version
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'SCHEDULED', %s, 1)
                    """,
                    (
                        work_order_id,
                        req.asset_id,
                        req.window_start_h,
                        req.window_duration_h,
                        req.action_type,
                        req.technician_id,
                        req.part_sku,
                        req.part_qty,
                        op_id,
                    ),
                )

                after_snapshot = {
                    "asset": {
                        "asset_id": req.asset_id,
                        "status": asset_after["status"],
                        "row_version": int(asset_after["row_version"]),
                    },
                    "health": {
                        "asset_id": req.asset_id,
                        "risk_level": health_after["risk_level"],
                        "shock_active": bool(health_after["shock_active"]),
                        "row_version": int(health_after["row_version"]),
                    }
                    if health_after
                    else None,
                    "spare_part": {
                        "part_sku": req.part_sku,
                        "stock_qty": int(part_after["stock_qty"]),
                        "reserved_qty": int(part_after["reserved_qty"]),
                        "row_version": int(part_after["row_version"]),
                    },
                    "maintenance_window_created": work_order_id,
                }

                summary = (
                    f"排定 {req.asset_id} 预防性维护单 {work_order_id}："
                    f"技师 {tech['full_name']}({req.technician_id})，锁定备件 {req.part_sku} ×{req.part_qty}"
                )
                prev_hash, op_hash = _append_prov_record(
                    cur,
                    op_id=op_id,
                    op_type="SCHEDULE_PREVENTIVE_MAINTENANCE",
                    actor=req.actor,
                    target_entity=req.asset_id,
                    summary=summary,
                    request_payload=req.model_dump(),
                    before_snapshot=before_snapshot,
                    after_snapshot=after_snapshot,
                    shacl_conforms=True,
                    shacl_report={"semantic_version": sem_version, "violations": [], "evaluated_facts": evaluated_facts},
                )

            conn.commit()
            logger.success(
                "Committed schedule_preventive_maintenance op_id={} work_order={} hash={}",
                op_id,
                work_order_id,
                op_hash[:12],
            )
            return {
                "ok": True,
                "committed": True,
                "blocked_by_shacl": False,
                "action": "schedule_preventive_maintenance",
                "op_id": op_id,
                "work_order_id": work_order_id,
                "summary": summary,
                "semantic_version": sem_version,
                "shacl_conforms": True,
                "violations": [],
                "evaluated_facts": evaluated_facts,
                "prev_hash": prev_hash,
                "op_hash": op_hash,
            }
        except Exception:
            conn.rollback()
            raise


# ─── Action 2: Reroute Production Order ───────────────────────────────────────


def execute_reroute_order(req: RerouteOrderRequest) -> dict[str, Any]:
    """Transactionally validate & reroute an urgent MES order to a healthy Line 2 backup machine."""
    op_id = f"OP-{uuid.uuid4().hex[:10].upper()}"

    with get_rw_conn(autocommit=False) as conn:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT * FROM mes.production_orders WHERE order_id = %s FOR UPDATE",
                    (req.order_id,),
                )
                order = cur.fetchone()
                if not order:
                    conn.rollback()
                    raise ValueError(f"未找到生产订单 {req.order_id}")

                cur.execute(
                    "SELECT * FROM aas.asset_shells WHERE asset_id = %s FOR UPDATE",
                    (req.target_asset_id,),
                )
                target_asset = cur.fetchone()
                if not target_asset:
                    conn.rollback()
                    raise ValueError(f"未找到目标机台 {req.target_asset_id}")

                cur.execute(
                    "SELECT * FROM telemetry.asset_health_latest WHERE asset_id = %s FOR UPDATE",
                    (req.target_asset_id,),
                )
                target_health = cur.fetchone()

                target_rul = float(target_health["rul_hours"]) if target_health else 0.0
                target_healthy = target_rul >= 48.0 and str(target_asset["status"]) == "RUNNING"
                target_backup = bool(target_asset["backup_capable"])
                same_asset = str(order["assigned_asset_id"]) == str(req.target_asset_id)

                g = Graph()
                node = URIRef(f"https://vkg-demo.industrial/factory/proposed-action/{op_id}")
                g.add((node, RDF.type, FACT.ProposedOrderRerouteAction))
                g.add((node, FACT.targetAssetHealthy, Literal(target_healthy, datatype=XSD.boolean)))
                g.add((node, FACT.targetAssetBackupCapable, Literal(target_backup, datatype=XSD.boolean)))
                g.add((node, FACT.sameAssetReroute, Literal(same_asset, datatype=XSD.boolean)))

                conforms, violations, report_text, sem_version = _run_pyshacl(g)
                evaluated_facts = {
                    "order_id": req.order_id,
                    "source_asset_id": order["assigned_asset_id"],
                    "target_asset_id": req.target_asset_id,
                    "target_line_id": target_asset["line_id"],
                    "target_rul_hours": target_rul,
                    "target_asset_healthy": target_healthy,
                    "target_asset_backup_capable": target_backup,
                    "same_asset_reroute": same_asset,
                }

                if not conforms:
                    conn.rollback()
                    logger.warning(
                        "SHACL guardrail BLOCKED reroute_production_order {} -> {}",
                        req.order_id,
                        req.target_asset_id,
                    )
                    return {
                        "ok": False,
                        "committed": False,
                        "blocked_by_shacl": True,
                        "action": "reroute_production_order",
                        "semantic_version": sem_version,
                        "shacl_conforms": False,
                        "violations": violations,
                        "evaluated_facts": evaluated_facts,
                        "report_text": report_text,
                    }

                before_snapshot = {
                    "order": {
                        "order_id": order["order_id"],
                        "assigned_asset_id": order["assigned_asset_id"],
                        "line_id": order["line_id"],
                        "status": order["status"],
                        "row_version": int(order["row_version"]),
                    }
                }

                cur.execute(
                    """
                    UPDATE mes.production_orders
                    SET assigned_asset_id = %s,
                        line_id = %s,
                        status = 'REROUTED_ACTIVE',
                        row_version = row_version + 1
                    WHERE order_id = %s
                    RETURNING assigned_asset_id, line_id, status, row_version
                    """,
                    (req.target_asset_id, target_asset["line_id"], req.order_id),
                )
                order_after = cur.fetchone()

                after_snapshot = {
                    "order": {
                        "order_id": req.order_id,
                        "assigned_asset_id": order_after["assigned_asset_id"],
                        "line_id": order_after["line_id"],
                        "status": order_after["status"],
                        "row_version": int(order_after["row_version"]),
                    }
                }

                summary = (
                    f"将高优订单 {req.order_id}（{order['customer_name']}）"
                    f"从 {order['assigned_asset_id']} 改派至产线 {target_asset['line_id']} 备用机台 {req.target_asset_id}"
                )
                prev_hash, op_hash = _append_prov_record(
                    cur,
                    op_id=op_id,
                    op_type="REROUTE_PRODUCTION_ORDER",
                    actor=req.actor,
                    target_entity=req.order_id,
                    summary=summary,
                    request_payload=req.model_dump(),
                    before_snapshot=before_snapshot,
                    after_snapshot=after_snapshot,
                    shacl_conforms=True,
                    shacl_report={"semantic_version": sem_version, "violations": [], "evaluated_facts": evaluated_facts},
                )

            conn.commit()
            logger.success("Committed reroute_production_order op_id={} hash={}", op_id, op_hash[:12])
            return {
                "ok": True,
                "committed": True,
                "blocked_by_shacl": False,
                "action": "reroute_production_order",
                "op_id": op_id,
                "summary": summary,
                "semantic_version": sem_version,
                "shacl_conforms": True,
                "violations": [],
                "evaluated_facts": evaluated_facts,
                "prev_hash": prev_hash,
                "op_hash": op_hash,
            }
        except Exception:
            conn.rollback()
            raise


# ─── Action 3: Reserve Spare Part ─────────────────────────────────────────────


def execute_reserve_spare_part(req: ReserveSparePartRequest) -> dict[str, Any]:
    """Transactionally validate & reserve ERP spare parts."""
    op_id = f"OP-{uuid.uuid4().hex[:10].upper()}"

    with get_rw_conn(autocommit=False) as conn:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT * FROM erp.spare_parts WHERE part_sku = %s FOR UPDATE",
                    (req.part_sku,),
                )
                part = cur.fetchone()
                if not part:
                    conn.rollback()
                    raise ValueError(f"未找到备件 {req.part_sku}")

                post_reserve_stock = int(part["stock_qty"]) - (int(part["reserved_qty"]) + req.qty)

                g = Graph()
                node = URIRef(f"https://vkg-demo.industrial/factory/proposed-action/{op_id}")
                g.add((node, RDF.type, FACT.ProposedSparePartReserveAction))
                g.add((node, FACT.postReservePartStock, Literal(post_reserve_stock, datatype=XSD.integer)))
                g.add((node, FACT.reserveQty, Literal(req.qty, datatype=XSD.integer)))

                conforms, violations, report_text, sem_version = _run_pyshacl(g)
                evaluated_facts = {
                    "part_sku": req.part_sku,
                    "stock_qty": int(part["stock_qty"]),
                    "reserved_qty": int(part["reserved_qty"]),
                    "requested_qty": req.qty,
                    "post_reserve_part_stock": post_reserve_stock,
                }

                if not conforms:
                    conn.rollback()
                    logger.warning("SHACL guardrail BLOCKED reserve_spare_part {}", req.part_sku)
                    return {
                        "ok": False,
                        "committed": False,
                        "blocked_by_shacl": True,
                        "action": "reserve_spare_part",
                        "semantic_version": sem_version,
                        "shacl_conforms": False,
                        "violations": violations,
                        "evaluated_facts": evaluated_facts,
                        "report_text": report_text,
                    }

                before_snapshot = {
                    "spare_part": {
                        "part_sku": part["part_sku"],
                        "stock_qty": int(part["stock_qty"]),
                        "reserved_qty": int(part["reserved_qty"]),
                        "row_version": int(part["row_version"]),
                    }
                }

                cur.execute(
                    """
                    UPDATE erp.spare_parts
                    SET reserved_qty = reserved_qty + %s,
                        row_version = row_version + 1
                    WHERE part_sku = %s
                    RETURNING stock_qty, reserved_qty, row_version
                    """,
                    (req.qty, req.part_sku),
                )
                part_after = cur.fetchone()
                after_snapshot = {
                    "spare_part": {
                        "part_sku": req.part_sku,
                        "stock_qty": int(part_after["stock_qty"]),
                        "reserved_qty": int(part_after["reserved_qty"]),
                        "row_version": int(part_after["row_version"]),
                    }
                }

                summary = f"ERP 备件锁定：{part['part_name']}({req.part_sku}) 预留 +{req.qty} 件"
                prev_hash, op_hash = _append_prov_record(
                    cur,
                    op_id=op_id,
                    op_type="RESERVE_SPARE_PART",
                    actor=req.actor,
                    target_entity=req.part_sku,
                    summary=summary,
                    request_payload=req.model_dump(),
                    before_snapshot=before_snapshot,
                    after_snapshot=after_snapshot,
                    shacl_conforms=True,
                    shacl_report={"semantic_version": sem_version, "violations": [], "evaluated_facts": evaluated_facts},
                )

            conn.commit()
            return {
                "ok": True,
                "committed": True,
                "blocked_by_shacl": False,
                "action": "reserve_spare_part",
                "op_id": op_id,
                "summary": summary,
                "semantic_version": sem_version,
                "shacl_conforms": True,
                "violations": [],
                "evaluated_facts": evaluated_facts,
                "prev_hash": prev_hash,
                "op_hash": op_hash,
            }
        except Exception:
            conn.rollback()
            raise


# ─── PROV-O One-Click Rollback with Row-Version Verification ──────────────────


def rollback_operation(op_id: str, actor: str = "plant-ops-director") -> dict[str, Any]:
    """Revert a committed PROV-O operation after verifying row_version integrity."""
    rollback_op_id = f"RBK-{uuid.uuid4().hex[:10].upper()}"

    with get_rw_conn(autocommit=False) as conn:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT * FROM audit.prov_operations WHERE op_id = %s FOR UPDATE",
                    (op_id,),
                )
                op_row = cur.fetchone()
                if not op_row:
                    conn.rollback()
                    raise ValueError(f"未找到审计操作记录 {op_id}")
                if op_row["rolled_back"]:
                    conn.rollback()
                    raise ValueError(f"操作 {op_id} 已被撤回，不可重复撤回")
                if op_row["op_type"] == "ROLLBACK":
                    conn.rollback()
                    raise ValueError("不可对撤回溯源记录本身再次执行撤回")

                before_snap = json.loads(op_row["before_snapshot_json"])
                after_snap = json.loads(op_row["after_snapshot_json"])
                cur.execute(
                    """
                    SELECT op_id, seq_no, op_type, after_snapshot_json, shacl_conforms, rolled_back
                    FROM audit.prov_operations
                    ORDER BY seq_no ASC
                    """
                )
                all_rows = [dict(r) for r in cur.fetchall()]
                last_reset_seq = 0
                for r in all_rows:
                    seq = int(r["seq_no"])
                    if r["op_type"] == "DEMO_RESET" and seq > last_reset_seq:
                        last_reset_seq = seq
                orig_seq = int(op_row["seq_no"])
                if orig_seq <= last_reset_seq:
                    conn.rollback()
                    raise ValueError(f"操作 {op_id} 发生在上一次演练复位之前，已被归档，无法直接撤回")
                orig_keys = _collect_factory_entity_keys(after_snap)
                for r in all_rows:
                    seq = int(r["seq_no"])
                    if (
                        seq > orig_seq
                        and seq > last_reset_seq
                        and r["op_type"] in ROLLBACKABLE_OP_TYPES
                        and r["shacl_conforms"]
                        and not r["rolled_back"]
                    ):
                        other_after = json.loads(r["after_snapshot_json"])
                        overlap = orig_keys & _collect_factory_entity_keys(other_after)
                        if overlap:
                            conn.rollback()
                            raise ValueError(
                                f"行版本冲突：存在更新的未撤回操作 {r['op_id']} 修改了 {next(iter(overlap))}，请先按倒序撤回"
                            )
                has_newer_rollback = any(
                    int(r["seq_no"]) > orig_seq and int(r["seq_no"]) > last_reset_seq and r["op_type"] == "ROLLBACK"
                    for r in all_rows
                )
                restored_state: dict[str, Any] = {}

                # Check row_version (or LIFO post-rollback match) for every touched entity and restore pre-image
                if "order" in after_snap and after_snap["order"]:
                    o_after = after_snap["order"]
                    o_before = before_snap["order"]
                    cur.execute(
                        "SELECT * FROM mes.production_orders WHERE order_id = %s FOR UPDATE",
                        (o_after["order_id"],),
                    )
                    current = cur.fetchone()
                    exact_rv = current and int(current["row_version"]) == int(o_after["row_version"])
                    chained_ok = bool(
                        current
                        and has_newer_rollback
                        and str(current["assigned_asset_id"]) == str(o_after["assigned_asset_id"])
                        and str(current["line_id"]) == str(o_after["line_id"])
                        and str(current["status"]) == str(o_after["status"])
                    )
                    if not exact_rv and not chained_ok:
                        conn.rollback()
                        raise ValueError(
                            f"订单 {o_after['order_id']} 行版本冲突（期望 v{o_after['row_version']}，当前 v{current['row_version'] if current else 'N/A'}），请先撤回后续依赖操作"
                        )
                    cur.execute(
                        """
                        UPDATE mes.production_orders
                        SET assigned_asset_id = %s,
                            line_id = %s,
                            status = %s,
                            row_version = row_version + 1
                        WHERE order_id = %s
                        RETURNING assigned_asset_id, line_id, status, row_version
                        """,
                        (
                            o_before["assigned_asset_id"],
                            o_before["line_id"],
                            o_before["status"],
                            o_before["order_id"],
                        ),
                    )
                    restored_state["order"] = dict(cur.fetchone())

                if "spare_part" in after_snap and after_snap["spare_part"]:
                    p_after = after_snap["spare_part"]
                    p_before = before_snap["spare_part"]
                    cur.execute(
                        "SELECT * FROM erp.spare_parts WHERE part_sku = %s FOR UPDATE",
                        (p_after["part_sku"],),
                    )
                    current = cur.fetchone()
                    exact_rv = current and int(current["row_version"]) == int(p_after["row_version"])
                    chained_ok = bool(
                        current
                        and has_newer_rollback
                        and int(current["stock_qty"]) == int(p_after["stock_qty"])
                        and int(current["reserved_qty"]) == int(p_after["reserved_qty"])
                    )
                    if not exact_rv and not chained_ok:
                        conn.rollback()
                        raise ValueError(
                            f"备件 {p_after['part_sku']} 行版本冲突（期望 v{p_after['row_version']}，当前 v{current['row_version'] if current else 'N/A'}），请按倒序撤回"
                        )
                    cur.execute(
                        """
                        UPDATE erp.spare_parts
                        SET stock_qty = %s,
                            reserved_qty = %s,
                            row_version = row_version + 1
                        WHERE part_sku = %s
                        RETURNING part_sku, stock_qty, reserved_qty, row_version
                        """,
                        (p_before["stock_qty"], p_before["reserved_qty"], p_before["part_sku"]),
                    )
                    restored_state["spare_part"] = dict(cur.fetchone())

                if "asset" in after_snap and after_snap["asset"]:
                    a_after = after_snap["asset"]
                    a_before = before_snap["asset"]
                    cur.execute(
                        "SELECT * FROM aas.asset_shells WHERE asset_id = %s FOR UPDATE",
                        (a_after["asset_id"],),
                    )
                    current = cur.fetchone()
                    exact_rv = current and int(current["row_version"]) == int(a_after["row_version"])
                    chained_ok = bool(
                        current and has_newer_rollback and str(current["status"]) == str(a_after["status"])
                    )
                    if not exact_rv and not chained_ok:
                        conn.rollback()
                        raise ValueError(
                            f"设备 {a_after['asset_id']} 行版本冲突（期望 v{a_after['row_version']}，当前 v{current['row_version'] if current else 'N/A'}）"
                        )
                    cur.execute(
                        """
                        UPDATE aas.asset_shells
                        SET status = %s,
                            row_version = row_version + 1
                        WHERE asset_id = %s
                        RETURNING asset_id, status, row_version
                        """,
                        (a_before["status"], a_before["asset_id"]),
                    )
                    restored_state["asset"] = dict(cur.fetchone())

                if "health" in after_snap and after_snap["health"]:
                    h_after = after_snap["health"]
                    h_before = before_snap["health"]
                    cur.execute(
                        "SELECT * FROM telemetry.asset_health_latest WHERE asset_id = %s FOR UPDATE",
                        (h_after["asset_id"],),
                    )
                    current = cur.fetchone()
                    exact_rv = current and int(current["row_version"]) == int(h_after["row_version"])
                    chained_ok = bool(
                        current
                        and has_newer_rollback
                        and str(current["risk_level"]) == str(h_after["risk_level"])
                        and bool(current["shock_active"]) == bool(h_after["shock_active"])
                    )
                    if not exact_rv and not chained_ok:
                        conn.rollback()
                        raise ValueError(
                            f"遥测状态 {h_after['asset_id']} 行版本冲突（期望 v{h_after['row_version']}，当前 v{current['row_version'] if current else 'N/A'}）"
                        )
                    cur.execute(
                        """
                        UPDATE telemetry.asset_health_latest
                        SET risk_level = %s,
                            shock_active = %s,
                            row_version = row_version + 1
                        WHERE asset_id = %s
                        RETURNING asset_id, risk_level, shock_active, row_version
                        """,
                        (h_before["risk_level"], h_before["shock_active"], h_before["asset_id"]),
                    )
                    restored_state["health"] = dict(cur.fetchone())

                wo_id = after_snap.get("maintenance_window_created")
                if wo_id:
                    cur.execute(
                        "DELETE FROM mes.maintenance_windows WHERE work_order_id = %s",
                        (wo_id,),
                    )
                    restored_state["deleted_work_order_id"] = wo_id

                cur.execute(
                    "UPDATE audit.prov_operations SET rolled_back = TRUE WHERE op_id = %s",
                    (op_id,),
                )

                summary = f"按行版本校验撤回操作 {op_id}（原类型：{op_row['op_type']}），状态已无损恢复"
                prev_hash, op_hash = _append_prov_record(
                    cur,
                    op_id=rollback_op_id,
                    op_type="ROLLBACK",
                    actor=actor,
                    target_entity=str(op_row["target_entity"]),
                    summary=summary,
                    request_payload={"rollback_of_op_id": op_id, "actor": actor},
                    before_snapshot=after_snap,
                    after_snapshot=restored_state,
                    shacl_conforms=True,
                    shacl_report={"rollback_verified": True, "target_op_id": op_id},
                    rollback_of_op_id=op_id,
                )

            conn.commit()
            logger.success("Rolled back op_id={} via rollback_op_id={}", op_id, rollback_op_id)
            return {
                "ok": True,
                "rolled_back_op_id": op_id,
                "rollback_op_id": rollback_op_id,
                "summary": summary,
                "restored_state": restored_state,
                "prev_hash": prev_hash,
                "op_hash": op_hash,
            }
        except Exception:
            conn.rollback()
            raise


def _compute_factory_rollback_states(
    conn: Any, parsed_asc: list[dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    if not parsed_asc:
        return result

    last_reset_seq = 0
    latest_rollback_seq = 0
    for r in parsed_asc:
        seq = int(r["seq_no"])
        if r["op_type"] == "DEMO_RESET" and seq > last_reset_seq:
            last_reset_seq = seq
    for r in parsed_asc:
        seq = int(r["seq_no"])
        if seq > last_reset_seq and r["op_type"] == "ROLLBACK" and seq > latest_rollback_seq:
            latest_rollback_seq = seq

    active_ops = [
        {
            "seq_no": int(r["seq_no"]),
            "op_id": r["op_id"],
            "keys": _collect_factory_entity_keys(r.get("after_snapshot")),
        }
        for r in parsed_asc
        if int(r["seq_no"]) > last_reset_seq
        and r["op_type"] in ROLLBACKABLE_OP_TYPES
        and r["shacl_conforms"]
        and not r["rolled_back"]
    ]

    with conn.cursor() as cur:
        cur.execute("SELECT order_id, assigned_asset_id, line_id, status, row_version FROM mes.production_orders")
        order_map = {r["order_id"]: dict(r) for r in cur.fetchall()}
        cur.execute("SELECT part_sku, stock_qty, reserved_qty, row_version FROM erp.spare_parts")
        part_map = {r["part_sku"]: dict(r) for r in cur.fetchall()}
        cur.execute("SELECT asset_id, status, row_version FROM aas.asset_shells")
        asset_map = {r["asset_id"]: dict(r) for r in cur.fetchall()}
        cur.execute("SELECT asset_id, risk_level, shock_active, row_version FROM telemetry.asset_health_latest")
        health_map = {r["asset_id"]: dict(r) for r in cur.fetchall()}
        cur.execute("SELECT work_order_id FROM mes.maintenance_windows")
        mw_set = {r["work_order_id"] for r in cur.fetchall()}

    for r in parsed_asc:
        op_id = str(r["op_id"])
        if r["op_type"] not in ROLLBACKABLE_OP_TYPES or not r["shacl_conforms"]:
            result[op_id] = {"can_rollback": False, "rollback_state": "not_rollbackable"}
            continue
        if r["rolled_back"]:
            result[op_id] = {"can_rollback": False, "rollback_state": "rolled_back"}
            continue
        seq = int(r["seq_no"])
        if seq <= last_reset_seq:
            result[op_id] = {"can_rollback": False, "rollback_state": "superseded"}
            continue
        my_keys = _collect_factory_entity_keys(r.get("after_snapshot"))
        if any(other["seq_no"] > seq and bool(my_keys & other["keys"]) for other in active_ops):
            result[op_id] = {"can_rollback": False, "rollback_state": "blocked_by_newer"}
            continue

        has_newer_rb = latest_rollback_seq > seq
        snap = r.get("after_snapshot") or {}
        ok = True
        if ok and snap.get("order"):
            oa = snap["order"]
            cur_o = order_map.get(oa["order_id"])
            exact_rv = cur_o and int(cur_o["row_version"]) == int(oa["row_version"])
            chained_ok = bool(
                cur_o
                and has_newer_rb
                and str(cur_o["assigned_asset_id"]) == str(oa["assigned_asset_id"])
                and str(cur_o["line_id"]) == str(oa["line_id"])
                and str(cur_o["status"]) == str(oa["status"])
            )
            if not exact_rv and not chained_ok:
                ok = False
        if ok and snap.get("spare_part"):
            pa = snap["spare_part"]
            cur_p = part_map.get(pa["part_sku"])
            exact_rv = cur_p and int(cur_p["row_version"]) == int(pa["row_version"])
            chained_ok = bool(
                cur_p
                and has_newer_rb
                and int(cur_p["stock_qty"]) == int(pa["stock_qty"])
                and int(cur_p["reserved_qty"]) == int(pa["reserved_qty"])
            )
            if not exact_rv and not chained_ok:
                ok = False
        if ok and snap.get("asset"):
            aa = snap["asset"]
            cur_a = asset_map.get(aa["asset_id"])
            exact_rv = cur_a and int(cur_a["row_version"]) == int(aa["row_version"])
            chained_ok = bool(cur_a and has_newer_rb and str(cur_a["status"]) == str(aa["status"]))
            if not exact_rv and not chained_ok:
                ok = False
        if ok and snap.get("health"):
            ha = snap["health"]
            cur_h = health_map.get(ha["asset_id"])
            exact_rv = cur_h and int(cur_h["row_version"]) == int(ha["row_version"])
            chained_ok = bool(
                cur_h
                and has_newer_rb
                and str(cur_h["risk_level"]) == str(ha["risk_level"])
                and bool(cur_h["shock_active"]) == bool(ha["shock_active"])
            )
            if not exact_rv and not chained_ok:
                ok = False
        if ok and snap.get("maintenance_window_created"):
            if snap["maintenance_window_created"] not in mw_set:
                ok = False

        result[op_id] = {"can_rollback": ok, "rollback_state": "ready" if ok else "superseded"}
    return result


def list_prov_operations(limit: int = 50) -> list[dict[str, Any]]:
    with get_rw_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT op_id, seq_no, op_type, actor, target_entity, summary,
                       request_payload_json, before_snapshot_json, after_snapshot_json,
                       shacl_conforms, shacl_report_json, rolled_back, rollback_of_op_id,
                       created_at, prev_hash, op_hash
                FROM audit.prov_operations
                ORDER BY seq_no ASC
                """
            )
            rows = cur.fetchall()
        parsed_asc = []
        for row in rows:
            item = dict(row)
            item["request_payload"] = json.loads(item.pop("request_payload_json"))
            item["before_snapshot"] = json.loads(item.pop("before_snapshot_json"))
            item["after_snapshot"] = json.loads(item.pop("after_snapshot_json"))
            item["shacl_report"] = json.loads(item.pop("shacl_report_json"))
            if isinstance(item["created_at"], datetime):
                item["created_at"] = item["created_at"].astimezone(timezone.utc).isoformat()
            parsed_asc.append(item)
        states = _compute_factory_rollback_states(conn, parsed_asc)
    result = []
    for item in list(reversed(parsed_asc))[:limit]:
        meta = states.get(str(item["op_id"]), {"can_rollback": False, "rollback_state": "not_rollbackable"})
        item["can_rollback"] = meta["can_rollback"]
        item["rollback_state"] = meta["rollback_state"]
        result.append(item)
    return result


def verify_prov_hash_chain() -> dict[str, Any]:
    """Cryptographically recompute every SHA-256 link in `audit.prov_operations`."""
    with get_rw_conn(autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT op_id, seq_no, op_type, actor, target_entity,
                       request_payload_json, before_snapshot_json, after_snapshot_json,
                       prev_hash, op_hash
                FROM audit.prov_operations
                ORDER BY seq_no ASC
                """
            )
            rows = cur.fetchall()

    expected_prev = GENESIS_HASH
    for row in rows:
        if row["prev_hash"] != expected_prev:
            return {
                "valid": False,
                "checked_count": len(rows),
                "broken_at": row["op_id"],
                "reason": "prev_hash linkage mismatch",
                "head_hash": expected_prev,
            }
        recomputed = compute_op_hash(
            op_id=row["op_id"],
            op_type=row["op_type"],
            actor=row["actor"],
            target_entity=row["target_entity"],
            request_payload_json=row["request_payload_json"],
            before_snapshot_json=row["before_snapshot_json"],
            after_snapshot_json=row["after_snapshot_json"],
            prev_hash=row["prev_hash"],
        )
        if recomputed != row["op_hash"]:
            return {
                "valid": False,
                "checked_count": len(rows),
                "broken_at": row["op_id"],
                "reason": "op_hash SHA-256 digest mismatch",
                "head_hash": expected_prev,
            }
        expected_prev = row["op_hash"]

    return {
        "valid": True,
        "checked_count": len(rows),
        "broken_at": None,
        "reason": "All PROV-O audit chain SHA-256 digests verified",
        "head_hash": expected_prev,
    }
