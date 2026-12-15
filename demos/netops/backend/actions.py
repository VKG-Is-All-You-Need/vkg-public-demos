"""Kinetic Dynamic Ontology Engine:
- Single psycopg transaction with SELECT ... FOR UPDATE locks
- In-process rdflib + pyshacl guardrail evaluation against active shapes.ttl
- Strict rollback on SHACL Violation with structured violation report
- Append-only PROV-O SHA-256 hash chain + row-version verified one-click undo
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from loguru import logger
from pyshacl import validate as pyshacl_validate
from rdflib import Graph, Literal, Namespace, RDF, URIRef
from rdflib.namespace import SH, XSD

from backend.config import (
    NORIA_NS,
    ONTOLOGY_NS,
    OTEL_NS,
    RESOURCE_NS,
    get_active_semantic_version,
    semantic_version_dir,
)
from backend.db import append_prov_operation, get_rw_conn

NETOPS = Namespace(ONTOLOGY_NS)
RES = Namespace(RESOURCE_NS)
NORIA = Namespace(NORIA_NS)
OTEL = Namespace(OTEL_NS)


class ActionError(Exception):
    """Domain error with HTTP status code and optional structured detail."""

    def __init__(self, message: str, status_code: int = 400, detail: dict[str, Any] | None = None):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.detail = detail or {}


def load_active_shapes_graph(semantic_version: str | None = None) -> tuple[str, Graph]:
    ver = semantic_version or get_active_semantic_version()
    shapes_path = semantic_version_dir(ver) / "shapes.ttl"
    g = Graph()
    g.parse(shapes_path, format="turtle")
    return ver, g


def evaluate_shacl(data_graph: Graph, semantic_version: str | None = None) -> dict[str, Any]:
    """Run pyshacl in-process against the active version's shapes.ttl."""
    ver, shapes_graph = load_active_shapes_graph(semantic_version)
    conforms, results_graph, results_text = pyshacl_validate(
        data_graph,
        shacl_graph=shapes_graph,
        inference="none",
        abort_on_first=False,
        meta_shacl=False,
        advanced=False,
    )

    violations: list[dict[str, Any]] = []
    for result_node in results_graph.subjects(RDF.type, SH.ValidationResult):
        focus = results_graph.value(result_node, SH.focusNode)
        path = results_graph.value(result_node, SH.resultPath)
        value = results_graph.value(result_node, SH.value)
        source_shape = results_graph.value(result_node, SH.sourceShape)
        severity = results_graph.value(result_node, SH.resultSeverity)
        message = results_graph.value(result_node, SH.resultMessage)
        violations.append(
            {
                "focus_node": str(focus) if focus else None,
                "path": str(path) if path else None,
                "value": str(value) if value is not None else None,
                "source_shape": str(source_shape) if source_shape else None,
                "severity": str(severity).split("#")[-1] if severity else "Violation",
                "message": str(message) if message else "SHACL constraint violated",
            }
        )

    return {
        "semantic_version": ver,
        "conforms": bool(conforms),
        "violation_count": len(violations),
        "violations": violations,
        "report_text": results_text.strip(),
    }


def _record_shacl_rejection(
    *,
    action_type: str,
    actor: str,
    semantic_version: str,
    target_entity: str,
    request_payload: dict[str, Any],
    snapshot: dict[str, Any],
    shacl_report: dict[str, Any],
) -> dict[str, Any]:
    """Record a REJECTED_SHACL audit entry in a separate audit-only tx after operational rollback."""
    op_id = f"OP-REJ-{uuid.uuid4().hex[:8].upper()}"
    with get_rw_conn() as audit_conn:
        with audit_conn.cursor() as cur:
            prov = append_prov_operation(
                cur,
                op_id=op_id,
                action_type=action_type,
                actor=actor,
                semantic_version=semantic_version,
                target_entity=target_entity,
                request_payload=request_payload,
                before_snapshot=snapshot,
                after_snapshot=snapshot,
                entity_versions_after={},
                shacl_conforms=False,
                shacl_report=shacl_report,
                status="REJECTED_SHACL",
            )
        audit_conn.commit()
    return prov


def _check_change_freeze(cur, zone: str) -> tuple[bool, bool, bool]:
    """Return (in_freeze, has_p1_ticket, freeze_policy_satisfied)."""
    cur.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM cmdb.maintenance_windows
        WHERE zone = %s AND window_type = 'CHANGE_FREEZE' AND is_active = TRUE
        """,
        (zone,),
    )
    in_freeze = cur.fetchone()["cnt"] > 0
    cur.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM itsm.trouble_tickets
        WHERE severity = 'P1' AND status IN ('OPEN', 'MITIGATED')
        """
    )
    has_p1 = cur.fetchone()["cnt"] > 0
    satisfied = (not in_freeze) or has_p1
    return in_freeze, has_p1, satisfied


def _has_ai_fabric_table(cur) -> bool:
    cur.execute(
        """
        SELECT EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'ai_fabric' AND table_name = 'rdma_gpu_slices'
        ) AS exists_flag
        """
    )
    return bool(cur.fetchone()["exists_flag"])


def execute_isolate_network_link(
    link_id: str,
    actor: str = "sre-copilot@netops",
) -> dict[str, Any]:
    """
    Kinetic Action: isolate_network_link
    Locks link, interfaces, redundancy peers, dependent apps & maintenance windows with FOR UPDATE,
    evaluates Tier1RedundancyShape + ChangeFreezeGuardShape (+ RdmaZeroDropGuardShape in v1.1) via pyshacl.
    Strictly rolls back DB tx on Violation.
    """
    sem_ver = get_active_semantic_version()
    req_payload = {"link_id": link_id, "actor": actor}

    with get_rw_conn(autocommit=False) as conn:
        with conn.cursor() as cur:
            # 1. Lock target link
            cur.execute("SELECT * FROM cmdb.network_links WHERE link_id = %s FOR UPDATE", (link_id,))
            link_row = cur.fetchone()
            if not link_row:
                conn.rollback()
                raise ActionError(f"Link '{link_id}' not found", status_code=404)
            link_before = dict(link_row)

            # 2. Lock peer links in same redundancy group
            cur.execute(
                "SELECT * FROM cmdb.network_links WHERE redundancy_group = %s ORDER BY link_id FOR UPDATE",
                (link_before["redundancy_group"],),
            )
            peer_links = [dict(r) for r in cur.fetchall()]

            # 3. Lock interfaces & endpoints
            cur.execute(
                "SELECT * FROM cmdb.network_interfaces WHERE interface_id IN (%s, %s) ORDER BY interface_id FOR UPDATE",
                (link_before["src_interface_id"], link_before["dst_interface_id"]),
            )
            ifaces_before = [dict(r) for r in cur.fetchall()]

            cur.execute(
                "SELECT * FROM cmdb.network_devices WHERE device_id IN (%s, %s) ORDER BY device_id FOR UPDATE",
                (link_before["src_device_id"], link_before["dst_device_id"]),
            )
            devices_before = [dict(r) for r in cur.fetchall()]
            dst_zone = next(
                (d["zone"] for d in devices_before if d["device_id"] == link_before["dst_device_id"]),
                "Zone-A",
            )

            # 4. Lock dependent applications & their dependencies
            cur.execute(
                """
                SELECT DISTINCT app_id
                FROM cmdb.application_link_deps
                WHERE link_id = %s
                ORDER BY app_id
                """,
                (link_id,),
            )
            app_ids = [r["app_id"] for r in cur.fetchall()]

            apps_before: list[dict[str, Any]] = []
            if app_ids:
                cur.execute(
                    "SELECT * FROM cmdb.applications WHERE app_id = ANY(%s) ORDER BY app_id FOR UPDATE",
                    (app_ids,),
                )
                apps_before = [dict(r) for r in cur.fetchall()]

            # 5. Build in-memory temporary RDF graph for pyshacl
            g = Graph()
            g.bind("netops", NETOPS)
            g.bind("noria", NORIA)
            g.bind("otel", OTEL)
            g.bind("res", RES)

            # Evaluate Tier-1 redundancy projection per affected Tier-1 app
            for app in apps_before:
                if app["sla_tier"] != "Tier-1":
                    continue
                cur.execute(
                    """
                    SELECT COUNT(*) AS healthy_active
                    FROM cmdb.application_link_deps d
                    JOIN cmdb.network_links l ON l.link_id = d.link_id
                    WHERE d.app_id = %s
                      AND d.link_id <> %s
                      AND d.dependency_role = 'ACTIVE_PATH'
                      AND l.link_status = 'HEALTHY'
                      AND l.is_active_forwarding = TRUE
                    """,
                    (app["app_id"], link_id),
                )
                remaining_uplinks = int(cur.fetchone()["healthy_active"])
                node = RES[f"impact/{app['app_id']}"]
                g.add((node, RDF.type, NETOPS.Tier1ImpactProjection))
                g.add((node, NETOPS.appId, Literal(app["app_id"])))
                g.add(
                    (
                        node,
                        NETOPS.remainingHealthyActiveUplinks,
                        Literal(remaining_uplinks, datatype=XSD.integer),
                    )
                )

            # Change freeze governance check
            in_freeze, has_p1, freeze_ok = _check_change_freeze(cur, dst_zone)
            gov_node = RES[f"governance/isolate-{link_id}"]
            g.add((gov_node, RDF.type, NETOPS.ProposedActionGovernance))
            g.add((gov_node, NETOPS.freezePolicySatisfied, Literal(freeze_ok, datatype=XSD.boolean)))

            # v1.1 RDMA zero-drop check if ai_fabric.rdma_gpu_slices exists
            if sem_ver == "v1.1" and _has_ai_fabric_table(cur):
                cur.execute(
                    "SELECT * FROM ai_fabric.rdma_gpu_slices WHERE uplink_link_id = %s FOR UPDATE",
                    (link_id,),
                )
                for sl in cur.fetchall():
                    s_node = RES[f"rdma/{sl['slice_id']}"]
                    g.add((s_node, RDF.type, NORIA.RdmaGpuSlice))
                    g.add((s_node, NETOPS.sliceId, Literal(sl["slice_id"])))
                    # Isolating a slice's direct uplink would spike ECN drops & remove healthy uplinks
                    healthy_peers = sum(
                        1
                        for p in peer_links
                        if p["link_id"] != link_id
                        and p["link_status"] == "HEALTHY"
                        and p["is_active_forwarding"]
                    )
                    proj_ecn = float(sl["current_ecn_drop_pct"]) if healthy_peers > 0 else 0.250
                    g.add((s_node, NETOPS.projectedEcnDropPct, Literal(proj_ecn, datatype=XSD.double)))
                    g.add(
                        (
                            s_node,
                            NETOPS.remainingHealthyActiveUplinks,
                            Literal(healthy_peers, datatype=XSD.integer),
                        )
                    )

            # 6. Execute in-process pyshacl validation
            shacl_report = evaluate_shacl(g, sem_ver)
            if not shacl_report["conforms"]:
                logger.warning(
                    "SHACL VIOLATION blocked isolate_network_link({}): {}",
                    link_id,
                    [v["message"] for v in shacl_report["violations"]],
                )
                conn.rollback()
                prov = _record_shacl_rejection(
                    action_type="isolate_network_link",
                    actor=actor,
                    semantic_version=sem_ver,
                    target_entity=link_id,
                    request_payload=req_payload,
                    snapshot={"link": link_before, "in_freeze": in_freeze, "has_p1": has_p1},
                    shacl_report=shacl_report,
                )
                return {
                    "executed": False,
                    "tx_rolled_back": True,
                    "action_type": "isolate_network_link",
                    "target_entity": link_id,
                    "shacl": shacl_report,
                    "audit": prov,
                    "message": "SHACL 护栏校验未通过，数据库事务已严格回滚，业务拓扑未发生任何修改。",
                }

            # 7. SHACL passed -> commit operational mutations within same FOR UPDATE tx
            cur.execute(
                """
                SELECT event_id, status, cleared_at, row_version
                FROM telemetry.event_records
                WHERE link_id = %s AND status = 'ACTIVE'
                ORDER BY event_id FOR UPDATE
                """,
                (link_id,),
            )
            events_before = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                UPDATE cmdb.network_links
                SET link_status = 'ISOLATED',
                    traffic_role = 'ISOLATED',
                    is_active_forwarding = FALSE,
                    utilization_pct = 0.0,
                    row_version = row_version + 1
                WHERE link_id = %s
                RETURNING *
                """,
                (link_id,),
            )
            link_after = dict(cur.fetchone())

            cur.execute(
                """
                UPDATE cmdb.network_interfaces
                SET admin_status = 'ISOLATED',
                    operational_status = 'DOWN',
                    row_version = row_version + 1
                WHERE interface_id IN (%s, %s)
                RETURNING *
                """,
                (link_before["src_interface_id"], link_before["dst_interface_id"]),
            )
            ifaces_after = [dict(r) for r in cur.fetchall()]

            # Update endpoints to UP if no other DEGRADED/FAILED links remain on them
            devices_after: list[dict[str, Any]] = []
            for dev in devices_before:
                cur.execute(
                    """
                    SELECT COUNT(*) AS bad
                    FROM cmdb.network_links
                    WHERE (src_device_id = %s OR dst_device_id = %s)
                      AND link_status IN ('DEGRADED', 'FAILED')
                    """,
                    (dev["device_id"], dev["device_id"]),
                )
                new_state = "UP" if cur.fetchone()["bad"] == 0 else dev["operational_status"]
                cur.execute(
                    """
                    UPDATE cmdb.network_devices
                    SET operational_status = %s, row_version = row_version + 1
                    WHERE device_id = %s
                    RETURNING *
                    """,
                    (new_state, dev["device_id"]),
                )
                devices_after.append(dict(cur.fetchone()))

            now = datetime.now(timezone.utc).replace(microsecond=0)
            events_after: list[dict[str, Any]] = []
            if events_before:
                ev_ids = [e["event_id"] for e in events_before]
                cur.execute(
                    """
                    UPDATE telemetry.event_records
                    SET status = 'SUPPRESSED', cleared_at = %s, row_version = row_version + 1
                    WHERE event_id = ANY(%s)
                    RETURNING event_id, status, cleared_at, row_version
                    """,
                    (now, ev_ids),
                )
                events_after = [dict(r) for r in cur.fetchall()]

            before_snapshot = {
                "cmdb.network_links": [link_before],
                "cmdb.network_interfaces": ifaces_before,
                "cmdb.network_devices": devices_before,
                "telemetry.event_records": events_before,
            }
            after_snapshot = {
                "cmdb.network_links": [link_after],
                "cmdb.network_interfaces": ifaces_after,
                "cmdb.network_devices": devices_after,
                "telemetry.event_records": events_after,
            }
            entity_versions_after = {
                "cmdb.network_links": [{"pk": link_after["link_id"], "row_version": link_after["row_version"]}],
                "cmdb.network_interfaces": [
                    {"pk": i["interface_id"], "row_version": i["row_version"]} for i in ifaces_after
                ],
                "cmdb.network_devices": [
                    {"pk": d["device_id"], "row_version": d["row_version"]} for d in devices_after
                ],
            }

            op_id = f"OP-ISO-{uuid.uuid4().hex[:8].upper()}"
            prov = append_prov_operation(
                cur,
                op_id=op_id,
                action_type="isolate_network_link",
                actor=actor,
                semantic_version=sem_ver,
                target_entity=link_id,
                request_payload=req_payload,
                before_snapshot=before_snapshot,
                after_snapshot=after_snapshot,
                entity_versions_after=entity_versions_after,
                shacl_conforms=True,
                shacl_report=shacl_report,
                status="COMMITTED",
            )
        conn.commit()

    logger.info("Committed isolate_network_link({}) -> op_id={}", link_id, op_id)
    return {
        "executed": True,
        "tx_rolled_back": False,
        "action_type": "isolate_network_link",
        "target_entity": link_id,
        "shacl": shacl_report,
        "audit": prov,
        "message": f"SHACL 护栏校验通过，已安全隔离故障链路 {link_id} 并抑制关联告警。",
    }


def execute_reroute_traffic_backup(
    source_link_id: str,
    backup_link_id: str,
    actor: str = "sre-copilot@netops",
) -> dict[str, Any]:
    """
    Kinetic Action: reroute_traffic_backup
    Shifts active application traffic from degraded source_link_id to backup_link_id.
    Evaluates BackupCapacityThresholdShape (<=85%, HEALTHY, optical >= -12 dBm) + ChangeFreezeGuardShape.
    """
    if source_link_id == backup_link_id:
        raise ActionError("source_link_id and backup_link_id must be different", status_code=400)

    sem_ver = get_active_semantic_version()
    req_payload = {
        "source_link_id": source_link_id,
        "backup_link_id": backup_link_id,
        "actor": actor,
    }

    with get_rw_conn(autocommit=False) as conn:
        with conn.cursor() as cur:
            # Lock links in deterministic order to avoid deadlocks
            ordered_ids = sorted([source_link_id, backup_link_id])
            cur.execute(
                "SELECT * FROM cmdb.network_links WHERE link_id = ANY(%s) ORDER BY link_id FOR UPDATE",
                (ordered_ids,),
            )
            found = {r["link_id"]: dict(r) for r in cur.fetchall()}
            if source_link_id not in found or backup_link_id not in found:
                conn.rollback()
                raise ActionError(
                    f"Link not found: source={source_link_id}, backup={backup_link_id}", status_code=404
                )
            src_before = found[source_link_id]
            bkp_before = found[backup_link_id]

            cur.execute(
                "SELECT * FROM cmdb.network_devices WHERE device_id = %s FOR UPDATE",
                (bkp_before["dst_device_id"],),
            )
            dst_dev = dict(cur.fetchone())

            # Lock affected application dependencies
            cur.execute(
                """
                SELECT * FROM cmdb.application_link_deps
                WHERE link_id IN (%s, %s)
                ORDER BY dep_id FOR UPDATE
                """,
                (source_link_id, backup_link_id),
            )
            deps_before = [dict(r) for r in cur.fetchall()]
            app_ids = sorted({d["app_id"] for d in deps_before if d["link_id"] == source_link_id})

            apps_before: list[dict[str, Any]] = []
            if app_ids:
                cur.execute(
                    "SELECT * FROM cmdb.applications WHERE app_id = ANY(%s) ORDER BY app_id FOR UPDATE",
                    (app_ids,),
                )
                apps_before = [dict(r) for r in cur.fetchall()]

            # Compute projected utilization on backup link
            shifted_load = src_before["utilization_pct"] if src_before["utilization_pct"] > 0 else 43.2
            projected_util = round(float(bkp_before["utilization_pct"]) + float(shifted_load), 2)
            in_freeze, has_p1, freeze_ok = _check_change_freeze(cur, dst_dev["zone"])

            # Build temporary RDF graph for pyshacl
            g = Graph()
            g.bind("netops", NETOPS)
            g.bind("otel", OTEL)
            g.bind("res", RES)

            prop_node = RES[f"reroute/{source_link_id}-to-{backup_link_id}"]
            g.add((prop_node, RDF.type, NETOPS.ProposedTrafficReroute))
            g.add((prop_node, NETOPS.projectedUtilizationPct, Literal(projected_util, datatype=XSD.double)))
            g.add((prop_node, NETOPS.targetLinkStatus, Literal(bkp_before["link_status"])))
            g.add((prop_node, OTEL.opticalRxDbm, Literal(float(bkp_before["optical_rx_dbm"]), datatype=XSD.double)))

            gov_node = RES[f"governance/reroute-{source_link_id}"]
            g.add((gov_node, RDF.type, NETOPS.ProposedActionGovernance))
            g.add((gov_node, NETOPS.freezePolicySatisfied, Literal(freeze_ok, datatype=XSD.boolean)))

            shacl_report = evaluate_shacl(g, sem_ver)
            if not shacl_report["conforms"]:
                logger.warning(
                    "SHACL VIOLATION blocked reroute_traffic_backup({} -> {}): projected_util={}%",
                    source_link_id,
                    backup_link_id,
                    projected_util,
                )
                conn.rollback()
                prov = _record_shacl_rejection(
                    action_type="reroute_traffic_backup",
                    actor=actor,
                    semantic_version=sem_ver,
                    target_entity=f"{source_link_id}->{backup_link_id}",
                    request_payload=req_payload,
                    snapshot={
                        "source_link": src_before,
                        "backup_link": bkp_before,
                        "projected_utilization_pct": projected_util,
                    },
                    shacl_report=shacl_report,
                )
                return {
                    "executed": False,
                    "tx_rolled_back": True,
                    "action_type": "reroute_traffic_backup",
                    "target_entity": f"{source_link_id}->{backup_link_id}",
                    "projected_utilization_pct": projected_util,
                    "shacl": shacl_report,
                    "audit": prov,
                    "message": f"SHACL 容量/光衰护栏拦截切流（目标链路 {backup_link_id} 预计负载 {projected_util}%），事务已回滚。",
                }

            # Lock related tickets and symptom alarms
            cur.execute(
                """
                SELECT * FROM itsm.trouble_tickets
                WHERE root_cause_link_id = %s AND status = 'OPEN'
                ORDER BY ticket_id FOR UPDATE
                """,
                (source_link_id,),
            )
            tickets_before = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT event_id, status, cleared_at, row_version
                FROM telemetry.event_records
                WHERE status = 'ACTIVE'
                  AND event_type IN ('LATENCY_SLA_BREACH', 'QUEUE_CONGESTION', 'HEALTHCHECK_FAIL', 'PACKET_LOSS_SPIKE')
                ORDER BY event_id FOR UPDATE
                """
            )
            events_before = [dict(r) for r in cur.fetchall()]

            # Apply traffic reroute mutations
            cur.execute(
                """
                UPDATE cmdb.network_links
                SET traffic_role = 'PRIMARY',
                    is_active_forwarding = TRUE,
                    utilization_pct = %s,
                    latency_ms = %s,
                    row_version = row_version + 1
                WHERE link_id = %s
                RETURNING *
                """,
                (projected_util, round(float(bkp_before["latency_ms"]) + 0.4, 2), backup_link_id),
            )
            bkp_after = dict(cur.fetchone())

            cur.execute(
                """
                UPDATE cmdb.network_links
                SET utilization_pct = 0.0,
                    is_active_forwarding = FALSE,
                    row_version = row_version + 1
                WHERE link_id = %s
                RETURNING *
                """,
                (source_link_id,),
            )
            src_after = dict(cur.fetchone())

            deps_after: list[dict[str, Any]] = []
            for dep in deps_before:
                if dep["link_id"] == source_link_id and dep["dependency_role"] == "ACTIVE_PATH":
                    cur.execute(
                        """
                        UPDATE cmdb.application_link_deps
                        SET dependency_role = 'BACKUP_PATH', traffic_share_pct = 0.0, row_version = row_version + 1
                        WHERE dep_id = %s RETURNING *
                        """,
                        (dep["dep_id"],),
                    )
                    deps_after.append(dict(cur.fetchone()))
                elif dep["link_id"] == backup_link_id and dep["app_id"] in app_ids:
                    share = 100.0 if dep["app_id"] == "APP-PAY-GW" else 65.0
                    cur.execute(
                        """
                        UPDATE cmdb.application_link_deps
                        SET dependency_role = 'ACTIVE_PATH', traffic_share_pct = %s, row_version = row_version + 1
                        WHERE dep_id = %s RETURNING *
                        """,
                        (share, dep["dep_id"]),
                    )
                    deps_after.append(dict(cur.fetchone()))

            apps_after: list[dict[str, Any]] = []
            if app_ids:
                cur.execute(
                    """
                    UPDATE cmdb.applications
                    SET current_status = 'HEALTHY', row_version = row_version + 1
                    WHERE app_id = ANY(%s)
                    RETURNING *
                    """,
                    (app_ids,),
                )
                apps_after = [dict(r) for r in cur.fetchall()]

            now = datetime.now(timezone.utc).replace(microsecond=0)
            tickets_after: list[dict[str, Any]] = []
            if tickets_before:
                t_ids = [t["ticket_id"] for t in tickets_before]
                cur.execute(
                    """
                    UPDATE itsm.trouble_tickets
                    SET status = 'MITIGATED', updated_at = %s, row_version = row_version + 1
                    WHERE ticket_id = ANY(%s)
                    RETURNING *
                    """,
                    (now, t_ids),
                )
                tickets_after = [dict(r) for r in cur.fetchall()]

            events_after: list[dict[str, Any]] = []
            if events_before:
                ev_ids = [e["event_id"] for e in events_before]
                cur.execute(
                    """
                    UPDATE telemetry.event_records
                    SET status = 'RESOLVED', cleared_at = %s, row_version = row_version + 1
                    WHERE event_id = ANY(%s)
                    RETURNING event_id, status, cleared_at, row_version
                    """,
                    (now, ev_ids),
                )
                events_after = [dict(r) for r in cur.fetchall()]

            # Append OpenTelemetry recovery metric sample on backup link
            cur.execute(
                """
                INSERT INTO telemetry.metric_samples (
                    otel_service_name, device_id, link_id,
                    optical_rx_dbm, packet_loss_pct, p99_latency_ms,
                    utilization_pct, recorded_at
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    "otel-netops-collector",
                    bkp_after["src_device_id"],
                    backup_link_id,
                    bkp_after["optical_rx_dbm"],
                    bkp_after["packet_loss_pct"],
                    bkp_after["latency_ms"],
                    bkp_after["utilization_pct"],
                    now,
                ),
            )

            before_snapshot = {
                "cmdb.network_links": [src_before, bkp_before],
                "cmdb.application_link_deps": deps_before,
                "cmdb.applications": apps_before,
                "itsm.trouble_tickets": tickets_before,
                "telemetry.event_records": events_before,
            }
            after_snapshot = {
                "cmdb.network_links": [src_after, bkp_after],
                "cmdb.application_link_deps": deps_after,
                "cmdb.applications": apps_after,
                "itsm.trouble_tickets": tickets_after,
                "telemetry.event_records": events_after,
            }
            entity_versions_after = {
                "cmdb.network_links": [
                    {"pk": src_after["link_id"], "row_version": src_after["row_version"]},
                    {"pk": bkp_after["link_id"], "row_version": bkp_after["row_version"]},
                ],
                "cmdb.application_link_deps": [
                    {"pk": d["dep_id"], "row_version": d["row_version"]} for d in deps_after
                ],
                "cmdb.applications": [
                    {"pk": a["app_id"], "row_version": a["row_version"]} for a in apps_after
                ],
                "itsm.trouble_tickets": [
                    {"pk": t["ticket_id"], "row_version": t["row_version"]} for t in tickets_after
                ],
            }

            op_id = f"OP-RRT-{uuid.uuid4().hex[:8].upper()}"
            prov = append_prov_operation(
                cur,
                op_id=op_id,
                action_type="reroute_traffic_backup",
                actor=actor,
                semantic_version=sem_ver,
                target_entity=f"{source_link_id}->{backup_link_id}",
                request_payload=req_payload,
                before_snapshot=before_snapshot,
                after_snapshot=after_snapshot,
                entity_versions_after=entity_versions_after,
                shacl_conforms=True,
                shacl_report=shacl_report,
                status="COMMITTED",
            )
        conn.commit()

    logger.info(
        "Committed reroute_traffic_backup({} -> {}, projected={}%), op_id={}",
        source_link_id,
        backup_link_id,
        projected_util,
        op_id,
    )
    return {
        "executed": True,
        "tx_rolled_back": False,
        "action_type": "reroute_traffic_backup",
        "target_entity": f"{source_link_id}->{backup_link_id}",
        "projected_utilization_pct": projected_util,
        "resolved_symptom_alarms": len(events_after),
        "shacl": shacl_report,
        "audit": prov,
        "message": f"SHACL 护栏校验通过（切换后负载 {projected_util}% <= 85%），核心业务流量已无缝切至 {backup_link_id}，收敛 {len(events_after)} 条级联告警。",
    }


def execute_rollback_change_request(
    cr_id: str,
    actor: str = "sre-copilot@netops",
) -> dict[str, Any]:
    """
    Kinetic Action: rollback_change_request
    Validates ChangeRollbackGuardShape via pyshacl, rolls back root-cause change,
    restores optical/BGP baseline, resolves all correlated alarms & tickets.
    """
    sem_ver = get_active_semantic_version()
    req_payload = {"cr_id": cr_id, "actor": actor}

    with get_rw_conn(autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM itsm.change_requests WHERE cr_id = %s FOR UPDATE", (cr_id,))
            cr_row = cur.fetchone()
            if not cr_row:
                conn.rollback()
                raise ActionError(f"ChangeRequest '{cr_id}' not found", status_code=404)
            cr_before = dict(cr_row)

            # Build temporary RDF graph for pyshacl
            g = Graph()
            g.bind("netops", NETOPS)
            g.bind("res", RES)
            node = RES[f"rollback/{cr_id}"]
            g.add((node, RDF.type, NETOPS.ProposedChangeRollback))
            g.add((node, NETOPS.rollbackReady, Literal(bool(cr_before["rollback_ready"]), datatype=XSD.boolean)))
            g.add((node, NETOPS.crStatus, Literal(cr_before["status"])))

            shacl_report = evaluate_shacl(g, sem_ver)
            if not shacl_report["conforms"]:
                conn.rollback()
                prov = _record_shacl_rejection(
                    action_type="rollback_change_request",
                    actor=actor,
                    semantic_version=sem_ver,
                    target_entity=cr_id,
                    request_payload=req_payload,
                    snapshot={"change_request": cr_before},
                    shacl_report=shacl_report,
                )
                return {
                    "executed": False,
                    "tx_rolled_back": True,
                    "action_type": "rollback_change_request",
                    "target_entity": cr_id,
                    "shacl": shacl_report,
                    "audit": prov,
                    "message": f"SHACL 护栏拦截变更回滚 {cr_id}，事务已回滚。",
                }

            # Lock related link, devices, tickets, alarms
            links_before: list[dict[str, Any]] = []
            if cr_before["target_link_id"]:
                cur.execute(
                    "SELECT * FROM cmdb.network_links WHERE link_id = %s FOR UPDATE",
                    (cr_before["target_link_id"],),
                )
                lr = cur.fetchone()
                if lr:
                    links_before = [dict(lr)]

            cur.execute(
                "SELECT * FROM cmdb.network_devices WHERE device_id = %s FOR UPDATE",
                (cr_before["target_device_id"],),
            )
            devices_before = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT * FROM itsm.trouble_tickets
                WHERE suspected_cr_id = %s AND status <> 'RESOLVED'
                ORDER BY ticket_id FOR UPDATE
                """,
                (cr_id,),
            )
            tickets_before = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT event_id, status, cleared_at, row_version
                FROM telemetry.event_records
                WHERE correlated_change_id = %s AND status <> 'RESOLVED'
                ORDER BY event_id FOR UPDATE
                """,
                (cr_id,),
            )
            events_before = [dict(r) for r in cur.fetchall()]

            now = datetime.now(timezone.utc).replace(microsecond=0)

            cur.execute(
                """
                UPDATE itsm.change_requests
                SET status = 'ROLLED_BACK', rollback_ready = FALSE, row_version = row_version + 1
                WHERE cr_id = %s RETURNING *
                """,
                (cr_id,),
            )
            cr_after = dict(cur.fetchone())

            links_after: list[dict[str, Any]] = []
            for lb in links_before:
                next_status = lb["link_status"] if lb["link_status"] == "ISOLATED" else "HEALTHY"
                cur.execute(
                    """
                    UPDATE cmdb.network_links
                    SET link_status = %s,
                        optical_rx_dbm = -3.0,
                        packet_loss_pct = 0.003,
                        latency_ms = 1.4,
                        row_version = row_version + 1
                    WHERE link_id = %s RETURNING *
                    """,
                    (next_status, lb["link_id"]),
                )
                links_after.append(dict(cur.fetchone()))
                cur.execute(
                    """
                    INSERT INTO telemetry.metric_samples (
                        otel_service_name, device_id, link_id,
                        optical_rx_dbm, packet_loss_pct, p99_latency_ms,
                        utilization_pct, recorded_at
                    ) VALUES (%s, %s, %s, -3.0, 0.003, 1.4, %s, %s)
                    """,
                    ("otel-netops-collector", lb["src_device_id"], lb["link_id"], lb["utilization_pct"], now),
                )

            cur.execute(
                """
                UPDATE cmdb.network_devices
                SET operational_status = 'UP', row_version = row_version + 1
                WHERE device_id = %s RETURNING *
                """,
                (cr_before["target_device_id"],),
            )
            devices_after = [dict(r) for r in cur.fetchall()]

            tickets_after: list[dict[str, Any]] = []
            if tickets_before:
                t_ids = [t["ticket_id"] for t in tickets_before]
                cur.execute(
                    """
                    UPDATE itsm.trouble_tickets
                    SET status = 'RESOLVED', updated_at = %s, row_version = row_version + 1
                    WHERE ticket_id = ANY(%s) RETURNING *
                    """,
                    (now, t_ids),
                )
                tickets_after = [dict(r) for r in cur.fetchall()]

            events_after: list[dict[str, Any]] = []
            if events_before:
                ev_ids = [e["event_id"] for e in events_before]
                cur.execute(
                    """
                    UPDATE telemetry.event_records
                    SET status = 'RESOLVED', cleared_at = %s, row_version = row_version + 1
                    WHERE event_id = ANY(%s)
                    RETURNING event_id, status, cleared_at, row_version
                    """,
                    (now, ev_ids),
                )
                events_after = [dict(r) for r in cur.fetchall()]

            before_snapshot = {
                "itsm.change_requests": [cr_before],
                "cmdb.network_links": links_before,
                "cmdb.network_devices": devices_before,
                "itsm.trouble_tickets": tickets_before,
                "telemetry.event_records": events_before,
            }
            after_snapshot = {
                "itsm.change_requests": [cr_after],
                "cmdb.network_links": links_after,
                "cmdb.network_devices": devices_after,
                "itsm.trouble_tickets": tickets_after,
                "telemetry.event_records": events_after,
            }
            entity_versions_after = {
                "itsm.change_requests": [{"pk": cr_after["cr_id"], "row_version": cr_after["row_version"]}],
                "cmdb.network_links": [{"pk": l["link_id"], "row_version": l["row_version"]} for l in links_after],
                "cmdb.network_devices": [
                    {"pk": d["device_id"], "row_version": d["row_version"]} for d in devices_after
                ],
                "itsm.trouble_tickets": [
                    {"pk": t["ticket_id"], "row_version": t["row_version"]} for t in tickets_after
                ],
            }

            op_id = f"OP-CRB-{uuid.uuid4().hex[:8].upper()}"
            prov = append_prov_operation(
                cur,
                op_id=op_id,
                action_type="rollback_change_request",
                actor=actor,
                semantic_version=sem_ver,
                target_entity=cr_id,
                request_payload=req_payload,
                before_snapshot=before_snapshot,
                after_snapshot=after_snapshot,
                entity_versions_after=entity_versions_after,
                shacl_conforms=True,
                shacl_report=shacl_report,
                status="COMMITTED",
            )
        conn.commit()

    logger.info("Committed rollback_change_request({}) -> op_id={}", cr_id, op_id)
    return {
        "executed": True,
        "tx_rolled_back": False,
        "action_type": "rollback_change_request",
        "target_entity": cr_id,
        "resolved_alarms": len(events_after),
        "resolved_tickets": [t["ticket_id"] for t in tickets_after],
        "shacl": shacl_report,
        "audit": prov,
        "message": f"变更单 {cr_id} 已通过 SHACL 校验并回滚完成，光衰与 BGP 故障已清除，全部剩余告警与工单收敛。",
    }


TABLE_PK_MAP: dict[str, str] = {
    "cmdb.network_links": "link_id",
    "cmdb.network_interfaces": "interface_id",
    "cmdb.network_devices": "device_id",
    "cmdb.applications": "app_id",
    "cmdb.application_link_deps": "dep_id",
    "itsm.change_requests": "cr_id",
    "itsm.trouble_tickets": "ticket_id",
    "telemetry.event_records": "event_id",
}

TABLE_RESTORE_COLS: dict[str, list[str]] = {
    "cmdb.network_links": [
        "traffic_role",
        "link_status",
        "utilization_pct",
        "optical_rx_dbm",
        "packet_loss_pct",
        "latency_ms",
        "is_active_forwarding",
    ],
    "cmdb.network_interfaces": ["admin_status", "operational_status"],
    "cmdb.network_devices": ["operational_status", "admin_status"],
    "cmdb.applications": ["current_status"],
    "cmdb.application_link_deps": ["dependency_role", "traffic_share_pct"],
    "itsm.change_requests": ["status", "rollback_ready"],
    "itsm.trouble_tickets": ["status", "updated_at"],
    "telemetry.event_records": ["status", "cleared_at"],
}

NETOPS_UNDOABLE_TYPES = {
    "reroute_traffic_backup",
    "isolate_network_link",
    "rollback_change_request",
}
NETOPS_BARRIER_TYPES = {"demo_reset", "inject_fault"}
_NETOPS_TIMESTAMP_COLS = {"updated_at", "cleared_at"}
_NETOPS_NUMERIC_COLS = {
    "utilization_pct",
    "optical_rx_dbm",
    "packet_loss_pct",
    "latency_ms",
    "traffic_share_pct",
}


def _collect_tracked_entity_keys(row: dict[str, Any]) -> set[str]:
    keys: set[str] = set()
    versions = row.get("entity_versions_after") or {}
    if isinstance(versions, dict):
        for table_name, items in versions.items():
            if not isinstance(items, list):
                continue
            for item in items:
                if isinstance(item, dict) and item.get("pk") is not None:
                    keys.add(f"{table_name}:{item['pk']}")
    after_snap = row.get("after_snapshot") or {}
    if isinstance(after_snap, dict):
        for table_name, snap_rows in after_snap.items():
            pk_col = TABLE_PK_MAP.get(table_name)
            if not pk_col or not isinstance(snap_rows, list):
                continue
            for snap_row in snap_rows:
                if isinstance(snap_row, dict) and pk_col in snap_row:
                    keys.add(f"{table_name}:{snap_row[pk_col]}")
    return keys


def _parse_iso_dt(val: Any) -> datetime | None:
    if isinstance(val, datetime):
        return val if val.tzinfo else val.replace(tzinfo=timezone.utc)
    if isinstance(val, str):
        try:
            dt = datetime.fromisoformat(val.replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


def _col_value_matches(col: str, live_val: Any, expected_val: Any) -> bool:
    if live_val is None and expected_val is None:
        return True
    if live_val is None or expected_val is None:
        return False
    if col in _NETOPS_TIMESTAMP_COLS:
        dt_live = _parse_iso_dt(live_val)
        dt_exp = _parse_iso_dt(expected_val)
        if dt_live is not None and dt_exp is not None:
            return abs((dt_live - dt_exp).total_seconds()) < 1e-3
        return str(live_val) == str(expected_val)
    if isinstance(expected_val, bool):
        return bool(live_val) == expected_val
    if col in _NETOPS_NUMERIC_COLS or isinstance(expected_val, (int, float)):
        try:
            return abs(float(live_val) - float(expected_val)) < 1e-6
        except (TypeError, ValueError):
            pass
    return str(live_val) == str(expected_val)


def _row_matches_after_snapshot(
    table_name: str, live_row: dict[str, Any], after_snap_row: dict[str, Any] | None
) -> bool:
    if not after_snap_row:
        return False
    cols = TABLE_RESTORE_COLS.get(table_name)
    if not cols:
        return False
    for col in cols:
        if not _col_value_matches(col, live_row.get(col), after_snap_row.get(col)):
            return False
    return True


def _find_after_snapshot_row(row: dict[str, Any], table_name: str, pk_val: Any) -> dict[str, Any] | None:
    pk_col = TABLE_PK_MAP.get(table_name)
    if not pk_col:
        return None
    snap_rows = (row.get("after_snapshot") or {}).get(table_name) or []
    if not isinstance(snap_rows, list):
        return None
    for sr in snap_rows:
        if isinstance(sr, dict) and str(sr.get(pk_col)) == str(pk_val):
            return sr
    return None


def evaluate_undo_eligibility(
    conn: Any, raw_rows_asc: list[dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    """Compute is_undone, can_undo, undo_state for every PROV-O row respecting LIFO & barriers."""
    result: dict[str, dict[str, Any]] = {}
    if not raw_rows_asc:
        return result

    last_barrier_seq = 0
    latest_undo_seq = 0
    undone_targets: set[str] = set()
    for row in raw_rows_asc:
        seq = int(row["seq_id"])
        if row.get("status") == "COMMITTED" and row.get("undoes_op_id"):
            undone_targets.add(str(row["undoes_op_id"]))
        if row.get("status") == "COMMITTED" and row.get("action_type") in NETOPS_BARRIER_TYPES and seq > last_barrier_seq:
            last_barrier_seq = seq
    for row in raw_rows_asc:
        seq = int(row["seq_id"])
        if (
            seq > last_barrier_seq
            and row.get("status") == "COMMITTED"
            and row.get("action_type") == "undo_operation"
            and seq > latest_undo_seq
        ):
            latest_undo_seq = seq

    active_undoables = [
        {
            "row": r,
            "seq": int(r["seq_id"]),
            "keys": _collect_tracked_entity_keys(r),
        }
        for r in raw_rows_asc
        if int(r["seq_id"]) > last_barrier_seq
        and r.get("status") == "COMMITTED"
        and r.get("action_type") in NETOPS_UNDOABLE_TYPES
        and str(r["op_id"]) not in undone_targets
    ]

    tables_to_fetch: set[str] = set()
    for item in active_undoables:
        has_newer_overlap = any(
            other["seq"] > item["seq"] and bool(item["keys"] & other["keys"])
            for other in active_undoables
        )
        if not has_newer_overlap:
            for table_name in (item["row"].get("entity_versions_after") or {}).keys():
                if table_name in TABLE_PK_MAP:
                    tables_to_fetch.add(table_name)

    live_tables: dict[str, dict[str, dict[str, Any]]] = {}
    with conn.cursor() as cur:
        for table_name in tables_to_fetch:
            pk_col = TABLE_PK_MAP[table_name]
            cur.execute(f"SELECT * FROM {table_name}")
            live_tables[table_name] = {str(r[pk_col]): dict(r) for r in cur.fetchall()}

    for row in raw_rows_asc:
        op_id = str(row["op_id"])
        is_undone = op_id in undone_targets
        if row.get("status") != "COMMITTED" or row.get("action_type") not in NETOPS_UNDOABLE_TYPES:
            result[op_id] = {"is_undone": is_undone, "can_undo": False, "undo_state": "not_undoable"}
            continue
        if is_undone:
            result[op_id] = {"is_undone": True, "can_undo": False, "undo_state": "undone"}
            continue
        seq = int(row["seq_id"])
        if seq <= last_barrier_seq:
            result[op_id] = {"is_undone": False, "can_undo": False, "undo_state": "superseded"}
            continue

        my_keys = _collect_tracked_entity_keys(row)
        if any(other["seq"] > seq and bool(my_keys & other["keys"]) for other in active_undoables):
            result[op_id] = {"is_undone": False, "can_undo": False, "undo_state": "blocked_by_newer"}
            continue

        has_newer_undo = latest_undo_seq > seq
        all_match = True
        for table_name, items in (row.get("entity_versions_after") or {}).items():
            if table_name not in TABLE_PK_MAP or not isinstance(items, list):
                continue
            tbl_map = live_tables.get(table_name, {})
            for item in items:
                live_row = tbl_map.get(str(item["pk"]))
                if not live_row:
                    all_match = False
                    break
                exact_rv = int(live_row["row_version"]) == int(item["row_version"])
                chained_ok = (
                    not exact_rv
                    and has_newer_undo
                    and _row_matches_after_snapshot(
                        table_name,
                        live_row,
                        _find_after_snapshot_row(row, table_name, item["pk"]),
                    )
                )
                if not exact_rv and not chained_ok:
                    all_match = False
                    break
            if not all_match:
                break

        result[op_id] = {
            "is_undone": False,
            "can_undo": all_match,
            "undo_state": "ready" if all_match else "superseded",
        }
    return result


def execute_undo_operation(op_id: str, actor: str = "sre-copilot@netops") -> dict[str, Any]:
    """
    One-click PROV-O undo:
    1. Locks target audit record & verifies it is undoable and not already undone
    2. Locks every modified entity row with FOR UPDATE and verifies optimistic row_version match
    3. Restores exact before_snapshot values (incrementing row_version)
    4. Appends a NEW immutable PROV-O undo_operation record referencing undoes_op_id
    """
    sem_ver = get_active_semantic_version()
    with get_rw_conn(autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM audit.prov_operations WHERE op_id = %s FOR UPDATE", (op_id,))
            orig = cur.fetchone()
            if not orig:
                conn.rollback()
                raise ActionError(f"Operation '{op_id}' not found", status_code=404)
            orig = dict(orig)

            if orig["status"] != "COMMITTED":
                conn.rollback()
                raise ActionError(f"Operation '{op_id}' has status '{orig['status']}' and cannot be undone", status_code=409)
            if orig["action_type"] not in (
                "reroute_traffic_backup",
                "isolate_network_link",
                "rollback_change_request",
            ):
                conn.rollback()
                raise ActionError(f"Operation type '{orig['action_type']}' is not undoable", status_code=400)

            cur.execute(
                "SELECT op_id FROM audit.prov_operations WHERE undoes_op_id = %s AND status = 'COMMITTED'",
                (op_id,),
            )
            existing_undo = cur.fetchone()
            if existing_undo:
                conn.rollback()
                raise ActionError(
                    f"Operation '{op_id}' was already undone by '{existing_undo['op_id']}'",
                    status_code=409,
                )

            cur.execute(
                """
                SELECT seq_id, op_id, action_type, status, undoes_op_id, entity_versions_after, after_snapshot
                FROM audit.prov_operations
                ORDER BY seq_id ASC
                """
            )
            all_rows = [dict(r) for r in cur.fetchall()]
            last_barrier_seq = 0
            undone_targets_tx: set[str] = set()
            for r in all_rows:
                seq = int(r["seq_id"])
                if r["status"] == "COMMITTED" and r["action_type"] in NETOPS_BARRIER_TYPES and seq > last_barrier_seq:
                    last_barrier_seq = seq
                if r["status"] == "COMMITTED" and r.get("undoes_op_id"):
                    undone_targets_tx.add(str(r["undoes_op_id"]))

            orig_seq = int(orig["seq_id"])
            if orig_seq <= last_barrier_seq:
                conn.rollback()
                raise ActionError(
                    f"行版本冲突：操作 {op_id} 发生在上一次故障注入或演练复位之前，已被归档，无法直接撤回。",
                    status_code=409,
                )

            orig_keys = _collect_tracked_entity_keys(orig)
            for r in all_rows:
                seq = int(r["seq_id"])
                if (
                    seq > orig_seq
                    and seq > last_barrier_seq
                    and r["status"] == "COMMITTED"
                    and r["action_type"] in NETOPS_UNDOABLE_TYPES
                    and str(r["op_id"]) not in undone_targets_tx
                ):
                    overlap = orig_keys & _collect_tracked_entity_keys(r)
                    if overlap:
                        tbl, pk = next(iter(overlap)).split(":", 1)
                        conn.rollback()
                        raise ActionError(
                            f"行版本冲突：{tbl}({pk}) 存在更新的未撤回操作 {r['op_id']}，请先撤回更新的后续操作。",
                            status_code=409,
                        )

            has_newer_undo = any(
                int(r["seq_id"]) > orig_seq
                and int(r["seq_id"]) > last_barrier_seq
                and r["status"] == "COMMITTED"
                and r["action_type"] == "undo_operation"
                for r in all_rows
            )

            # Verify row_version (or LIFO post-undo restored state match) for every tracked entity before modifying anything
            versions_expected: dict[str, list[dict[str, Any]]] = orig["entity_versions_after"] or {}
            for table_name, items in versions_expected.items():
                pk_col = TABLE_PK_MAP.get(table_name)
                if not pk_col:
                    continue
                for item in items:
                    cur.execute(
                        f"SELECT * FROM {table_name} WHERE {pk_col} = %s FOR UPDATE",
                        (item["pk"],),
                    )
                    cur_row = cur.fetchone()
                    if not cur_row:
                        conn.rollback()
                        raise ActionError(
                            f"Entity {table_name}({item['pk']}) missing during undo", status_code=409
                        )
                    cur_dict = dict(cur_row)
                    if int(cur_dict["row_version"]) != int(item["row_version"]):
                        chained_ok = has_newer_undo and _row_matches_after_snapshot(
                            table_name,
                            cur_dict,
                            _find_after_snapshot_row(orig, table_name, item["pk"]),
                        )
                        if not chained_ok:
                            conn.rollback()
                            raise ActionError(
                                f"行版本冲突：{table_name}({item['pk']}) 当前版本 v{cur_dict['row_version']} 与操作提交后版本 v{item['row_version']} 不一致，请先撤回更新的后续操作。",
                                status_code=409,
                                detail={
                                    "table": table_name,
                                    "pk": item["pk"],
                                    "expected_version": item["row_version"],
                                    "actual_version": cur_dict["row_version"],
                                },
                            )

            # Restore every entity from before_snapshot
            before_snap: dict[str, list[dict[str, Any]]] = orig["before_snapshot"] or {}
            restored_counts: dict[str, int] = {}
            for table_name, rows in before_snap.items():
                pk_col = TABLE_PK_MAP.get(table_name)
                cols = TABLE_RESTORE_COLS.get(table_name)
                if not pk_col or not cols or not rows:
                    continue
                set_clause = ", ".join(f"{c} = %s" for c in cols) + ", row_version = row_version + 1"
                restored = 0
                for row in rows:
                    vals = [row.get(c) for c in cols]
                    vals.append(row[pk_col])
                    cur.execute(
                        f"UPDATE {table_name} SET {set_clause} WHERE {pk_col} = %s",
                        vals,
                    )
                    restored += cur.rowcount
                restored_counts[table_name] = restored

            # Append immutable PROV-O undo record (never mutating history!)
            undo_op_id = f"OP-UND-{uuid.uuid4().hex[:8].upper()}"
            prov = append_prov_operation(
                cur,
                op_id=undo_op_id,
                action_type="undo_operation",
                actor=actor,
                semantic_version=sem_ver,
                target_entity=orig["target_entity"],
                request_payload={"undoes_op_id": op_id, "actor": actor},
                before_snapshot=orig["after_snapshot"],
                after_snapshot=orig["before_snapshot"],
                entity_versions_after={},
                shacl_conforms=True,
                shacl_report={"note": f"Verified row versions and rolled back {op_id}"},
                status="COMMITTED",
                undoes_op_id=op_id,
            )
        conn.commit()

    logger.info("Undid operation {} via new PROV-O record {} (restored={})", op_id, undo_op_id, restored_counts)
    return {
        "undone": True,
        "original_op_id": op_id,
        "undo_op_id": undo_op_id,
        "restored_counts": restored_counts,
        "audit": prov,
        "message": f"已完成行版本一致性校验并撤回操作 {op_id}，已追加新的 PROV-O 撤回溯源记录 {undo_op_id}。",
    }
