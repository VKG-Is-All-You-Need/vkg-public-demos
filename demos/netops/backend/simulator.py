"""Deterministic Clos fabric seeder and cascade alarm fault injector (NORIA-O + OTel)."""

from __future__ import annotations

import random
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from loguru import logger

from backend.config import SIMULATION_SEED, get_active_semantic_version
from backend.db import append_prov_operation, get_rw_conn, register_semantic_version_record

# Deterministic Clos Data Center Topology
DEVICES: list[dict[str, Any]] = [
    # Border Gateways
    {
        "device_id": "GW-CORE-01",
        "hostname": "gw-core-01.dc1.netops",
        "device_role": "BorderGateway",
        "vendor": "Juniper",
        "model": "PTX10008-400G",
        "rack_id": "R-GW-01",
        "zone": "Core-Fabric",
        "operational_status": "UP",
        "admin_status": "ENABLED",
        "x_pos": -95.0,
        "y_pos": 0.0,
        "z_pos": -132.0,
    },
    {
        "device_id": "GW-CORE-02",
        "hostname": "gw-core-02.dc1.netops",
        "device_role": "BorderGateway",
        "vendor": "Juniper",
        "model": "PTX10008-400G",
        "rack_id": "R-GW-02",
        "zone": "Core-Fabric",
        "operational_status": "UP",
        "admin_status": "ENABLED",
        "x_pos": 95.0,
        "y_pos": 0.0,
        "z_pos": -132.0,
    },
    # Spine Core Switches
    {
        "device_id": "SPINE-01",
        "hostname": "spine-01.dc1.netops",
        "device_role": "SpineSwitch",
        "vendor": "Arista",
        "model": "7808R3-400G-OSFP",
        "rack_id": "R-SP-01",
        "zone": "Core-Fabric",
        "operational_status": "UP",
        "admin_status": "ENABLED",
        "x_pos": -95.0,
        "y_pos": 0.0,
        "z_pos": -52.0,
    },
    {
        "device_id": "SPINE-02",
        "hostname": "spine-02.dc1.netops",
        "device_role": "SpineSwitch",
        "vendor": "Arista",
        "model": "7808R3-400G-OSFP",
        "rack_id": "R-SP-02",
        "zone": "Core-Fabric",
        "operational_status": "UP",
        "admin_status": "ENABLED",
        "x_pos": 95.0,
        "y_pos": 0.0,
        "z_pos": -52.0,
    },
    # Leaf Aggregation Switches
    {
        "device_id": "LEAF-01",
        "hostname": "leaf-01.zone-a.netops",
        "device_role": "LeafSwitch",
        "vendor": "Arista",
        "model": "7060DX5-64S",
        "rack_id": "R-LF-01",
        "zone": "Zone-A",
        "operational_status": "UP",
        "admin_status": "ENABLED",
        "x_pos": -165.0,
        "y_pos": 0.0,
        "z_pos": 36.0,
    },
    {
        "device_id": "LEAF-02",
        "hostname": "leaf-02.zone-a.netops",
        "device_role": "LeafSwitch",
        "vendor": "Arista",
        "model": "7060DX5-64S",
        "rack_id": "R-LF-02",
        "zone": "Zone-A",
        "operational_status": "UP",
        "admin_status": "ENABLED",
        "x_pos": -55.0,
        "y_pos": 0.0,
        "z_pos": 36.0,
    },
    {
        "device_id": "LEAF-03",
        "hostname": "leaf-03.zone-b.netops",
        "device_role": "LeafSwitch",
        "vendor": "Arista",
        "model": "7060DX5-64S",
        "rack_id": "R-LF-03",
        "zone": "Zone-B",
        "operational_status": "UP",
        "admin_status": "ENABLED",
        "x_pos": 55.0,
        "y_pos": 0.0,
        "z_pos": 36.0,
    },
    {
        "device_id": "LEAF-04",
        "hostname": "leaf-04.zone-b.netops",
        "device_role": "LeafSwitch",
        "vendor": "Arista",
        "model": "7060DX5-64S",
        "rack_id": "R-LF-04",
        "zone": "Zone-B",
        "operational_status": "UP",
        "admin_status": "ENABLED",
        "x_pos": 165.0,
        "y_pos": 0.0,
        "z_pos": 36.0,
    },
    # K8s / Service Cluster Compute Nodes
    {
        "device_id": "K8S-NODE-01",
        "hostname": "k8s-pay-01.zone-a.netops",
        "device_role": "ComputeNode",
        "vendor": "NVIDIA/Dell",
        "model": "PowerEdge-XE9680",
        "rack_id": "R-SV-01",
        "zone": "Zone-A",
        "operational_status": "UP",
        "admin_status": "ENABLED",
        "x_pos": -165.0,
        "y_pos": 0.0,
        "z_pos": 122.0,
    },
    {
        "device_id": "K8S-NODE-02",
        "hostname": "k8s-inf-02.zone-a.netops",
        "device_role": "ComputeNode",
        "vendor": "NVIDIA/Dell",
        "model": "PowerEdge-XE9680",
        "rack_id": "R-SV-02",
        "zone": "Zone-A",
        "operational_status": "UP",
        "admin_status": "ENABLED",
        "x_pos": -55.0,
        "y_pos": 0.0,
        "z_pos": 122.0,
    },
    {
        "device_id": "K8S-NODE-03",
        "hostname": "k8s-5g-03.zone-b.netops",
        "device_role": "ComputeNode",
        "vendor": "HPE",
        "model": "ProLiant-DL380-Gen11",
        "rack_id": "R-SV-03",
        "zone": "Zone-B",
        "operational_status": "UP",
        "admin_status": "ENABLED",
        "x_pos": 55.0,
        "y_pos": 0.0,
        "z_pos": 122.0,
    },
    {
        "device_id": "K8S-NODE-04",
        "hostname": "k8s-obs-04.zone-b.netops",
        "device_role": "ComputeNode",
        "vendor": "HPE",
        "model": "ProLiant-DL380-Gen11",
        "rack_id": "R-SV-04",
        "zone": "Zone-B",
        "operational_status": "UP",
        "admin_status": "ENABLED",
        "x_pos": 165.0,
        "y_pos": 0.0,
        "z_pos": 122.0,
    },
]

# Link specification: (link_id, link_name, src_dev, src_if, dst_dev, dst_if, cap_gbps, role, util, rx_dbm, loss, lat, rg, active)
LINK_SPECS: list[tuple[Any, ...]] = [
    ("LNK-GW1-SP1", "Core-Edge GW1 <-> Spine-01", "GW-CORE-01", "et-0/0/1", "SPINE-01", "et-0/0/31", 400, "PRIMARY", 46.5, -2.8, 0.002, 0.9, "RG-CORE-EDGE", True),
    ("LNK-GW2-SP2", "Core-Edge GW2 <-> Spine-02", "GW-CORE-02", "et-0/0/1", "SPINE-02", "et-0/0/31", 400, "PRIMARY", 41.2, -2.7, 0.002, 0.9, "RG-CORE-EDGE", True),
    ("LNK-SP1-SP2-ISL", "Inter-Spine MLAG Peer Link", "SPINE-01", "et-0/0/32", "SPINE-02", "et-0/0/32", 400, "PRIMARY", 28.4, -2.4, 0.001, 0.5, "RG-SPINE-ISL", True),
    # Zone-A Leaf-01 dual uplinks (Target of Act 1 & Act 2)
    ("LNK-SP1-LF1", "400G Optical Spine-01 -> Leaf-01 [Primary]", "SPINE-01", "et-0/0/1", "LEAF-01", "et-0/0/49", 400, "PRIMARY", 43.2, -3.1, 0.004, 1.4, "RG-LEAF01-UPLINK", True),
    ("LNK-SP2-LF1", "400G Optical Spine-02 -> Leaf-01 [Backup]", "SPINE-02", "et-0/0/1", "LEAF-01", "et-0/0/50", 400, "BACKUP", 18.3, -2.9, 0.002, 1.5, "RG-LEAF01-UPLINK", False),
    # Zone-A Leaf-02 dual uplinks (Backup intentionally heavily loaded -> triggers >85% SHACL if abused)
    ("LNK-SP1-LF2", "400G Optical Spine-01 -> Leaf-02 [Primary]", "SPINE-01", "et-0/0/2", "LEAF-02", "et-0/0/49", 400, "PRIMARY", 52.0, -3.4, 0.005, 1.6, "RG-LEAF02-UPLINK", True),
    ("LNK-SP2-LF2", "400G Optical Spine-02 -> Leaf-02 [HighLoad Backup]", "SPINE-02", "et-0/0/2", "LEAF-02", "et-0/0/50", 400, "BACKUP", 58.6, -3.6, 0.006, 1.8, "RG-LEAF02-UPLINK", True),
    # Zone-B Leaf-03 dual uplinks
    ("LNK-SP1-LF3", "400G Optical Spine-01 -> Leaf-03 [Backup]", "SPINE-01", "et-0/0/3", "LEAF-03", "et-0/0/49", 400, "BACKUP", 21.4, -3.2, 0.003, 1.4, "RG-LEAF03-UPLINK", False),
    ("LNK-SP2-LF3", "400G Optical Spine-02 -> Leaf-03 [Primary]", "SPINE-02", "et-0/0/3", "LEAF-03", "et-0/0/50", 400, "PRIMARY", 47.8, -3.0, 0.003, 1.3, "RG-LEAF03-UPLINK", True),
    # Zone-B Leaf-04 dual uplinks
    ("LNK-SP1-LF4", "400G Optical Spine-01 -> Leaf-04 [Backup]", "SPINE-01", "et-0/0/4", "LEAF-04", "et-0/0/49", 400, "BACKUP", 16.2, -3.3, 0.002, 1.5, "RG-LEAF04-UPLINK", False),
    ("LNK-SP2-LF4", "400G Optical Spine-02 -> Leaf-04 [Primary]", "SPINE-02", "et-0/0/4", "LEAF-04", "et-0/0/50", 400, "PRIMARY", 38.6, -3.1, 0.003, 1.4, "RG-LEAF04-UPLINK", True),
    # Leaf -> Compute Node 100G access links
    ("LNK-LF1-K8S1", "100G Access Leaf-01 -> K8s-Pay-01", "LEAF-01", "et-0/0/1", "K8S-NODE-01", "ens1f0", 100, "PRIMARY", 49.0, -2.5, 0.002, 0.6, "RG-ACCESS-01", True),
    ("LNK-LF2-K8S2", "100G Access Leaf-02 -> K8s-Inf-02", "LEAF-02", "et-0/0/1", "K8S-NODE-02", "ens1f0", 100, "PRIMARY", 54.5, -2.6, 0.003, 0.7, "RG-ACCESS-02", True),
    ("LNK-LF3-K8S3", "100G Access Leaf-03 -> K8s-5G-03", "LEAF-03", "et-0/0/1", "K8S-NODE-03", "ens1f0", 100, "PRIMARY", 44.2, -2.4, 0.002, 0.6, "RG-ACCESS-03", True),
    ("LNK-LF4-K8S4", "100G Access Leaf-04 -> K8s-Obs-04", "LEAF-04", "et-0/0/1", "K8S-NODE-04", "ens1f0", 100, "PRIMARY", 36.8, -2.5, 0.002, 0.7, "RG-ACCESS-04", True),
]

APPLICATIONS: list[dict[str, Any]] = [
    {
        "app_id": "APP-PAY-GW",
        "app_name": "核心支付网关切片",
        "sla_tier": "Tier-1",
        "min_active_uplinks": 1,
        "max_latency_sla_ms": 15.0,
        "owner_team": "TEAM-PAY-SRE",
        "primary_leaf_id": "LEAF-01",
        "backup_leaf_id": "LEAF-02",
        "current_status": "HEALTHY",
        "x_pos": -155.0,
        "z_pos": 78.0,
    },
    {
        "app_id": "APP-LLM-INF",
        "app_name": "在线大模型推理切片",
        "sla_tier": "Tier-1",
        "min_active_uplinks": 1,
        "max_latency_sla_ms": 25.0,
        "owner_team": "TEAM-AI-FABRIC",
        "primary_leaf_id": "LEAF-01",
        "backup_leaf_id": "LEAF-02",
        "current_status": "HEALTHY",
        "x_pos": -52.0,
        "z_pos": 78.0,
    },
    {
        "app_id": "APP-TELCO-5G",
        "app_name": "5G 核心网 UPF 切片",
        "sla_tier": "Tier-1",
        "min_active_uplinks": 1,
        "max_latency_sla_ms": 12.0,
        "owner_team": "TEAM-CORE-NET",
        "primary_leaf_id": "LEAF-03",
        "backup_leaf_id": "LEAF-04",
        "current_status": "HEALTHY",
        "x_pos": 52.0,
        "z_pos": 78.0,
    },
    {
        "app_id": "APP-OBS-LAKE",
        "app_name": "全栈遥测与日志数据湖",
        "sla_tier": "Tier-2",
        "min_active_uplinks": 1,
        "max_latency_sla_ms": 80.0,
        "owner_team": "TEAM-CORE-NET",
        "primary_leaf_id": "LEAF-04",
        "backup_leaf_id": "LEAF-03",
        "current_status": "HEALTHY",
        "x_pos": 155.0,
        "z_pos": 78.0,
    },
]

APP_LINK_DEPS: list[tuple[str, str, str, str, float]] = [
    ("DEP-PAY-PRI", "APP-PAY-GW", "LNK-SP1-LF1", "ACTIVE_PATH", 100.0),
    ("DEP-PAY-BKP", "APP-PAY-GW", "LNK-SP2-LF1", "BACKUP_PATH", 0.0),
    ("DEP-LLM-PRI", "APP-LLM-INF", "LNK-SP1-LF1", "ACTIVE_PATH", 65.0),
    ("DEP-LLM-SEC", "APP-LLM-INF", "LNK-SP1-LF2", "ACTIVE_PATH", 35.0),
    ("DEP-LLM-BKP", "APP-LLM-INF", "LNK-SP2-LF1", "BACKUP_PATH", 0.0),
    ("DEP-5G-PRI", "APP-TELCO-5G", "LNK-SP2-LF3", "ACTIVE_PATH", 100.0),
    ("DEP-5G-BKP", "APP-TELCO-5G", "LNK-SP1-LF3", "BACKUP_PATH", 0.0),
    ("DEP-OBS-PRI", "APP-OBS-LAKE", "LNK-SP2-LF4", "ACTIVE_PATH", 100.0),
    ("DEP-OBS-BKP", "APP-OBS-LAKE", "LNK-SP1-LF4", "BACKUP_PATH", 0.0),
]

SRE_TEAMS: list[tuple[str, str, str, str, str]] = [
    ("TEAM-CORE-NET", "核心光网与 Clos 架构组", "林致远 (SRE Lead)", "#netops-core-p1", "Spine/Leaf Optical Fabric"),
    ("TEAM-AI-FABRIC", "智算网络与推理加速组", "陈星河 (AI NetOps)", "#ai-fabric-roce", "LLM & RDMA RoCEv2"),
    ("TEAM-PAY-SRE", "金融支付网关稳定性组", "苏明月 (Tier-1 SRE)", "#pay-tier1-oncall", "Tier-1 Payment SLA"),
]


def _populate_business_tables(cur: Any, rng: random.Random, now: datetime) -> None:
    """Insert deterministic Clos topology, metrics, apps, maintenance windows, and ITSM baseline."""
    # 1. Devices
    for d in DEVICES:
        cur.execute(
            """
            INSERT INTO cmdb.network_devices (
                device_id, hostname, device_role, vendor, model,
                rack_id, zone, operational_status, admin_status,
                x_pos, y_pos, z_pos, row_version
            ) VALUES (
                %(device_id)s, %(hostname)s, %(device_role)s, %(vendor)s, %(model)s,
                %(rack_id)s, %(zone)s, %(operational_status)s, %(admin_status)s,
                %(x_pos)s, %(y_pos)s, %(z_pos)s, 1
            )
            """,
            d,
        )

    # 2. Interfaces & Links
    seen_ifaces: set[str] = set()
    serial_counter = 1001
    for spec in LINK_SPECS:
        (
            link_id,
            link_name,
            src_dev,
            src_if,
            dst_dev,
            dst_if,
            cap,
            role,
            util,
            rx_dbm,
            loss,
            lat,
            rg,
            active,
        ) = spec
        src_if_id = f"{src_dev}:{src_if}"
        dst_if_id = f"{dst_dev}:{dst_if}"
        for iface_id, dev_id, if_name in (
            (src_if_id, src_dev, src_if),
            (dst_if_id, dst_dev, dst_if),
        ):
            if iface_id not in seen_ifaces:
                seen_ifaces.add(iface_id)
                cur.execute(
                    """
                    INSERT INTO cmdb.network_interfaces (
                        interface_id, device_id, if_name, speed_gbps,
                        optical_module_serial, admin_status, operational_status, row_version
                    ) VALUES (%s, %s, %s, %s, %s, 'UP', 'UP', 1)
                    """,
                    (iface_id, dev_id, if_name, cap, f"OSFP-400G-{serial_counter:04d}"),
                )
                serial_counter += 1

        cur.execute(
            """
            INSERT INTO cmdb.network_links (
                link_id, link_name, src_device_id, src_interface_id,
                dst_device_id, dst_interface_id, capacity_gbps, traffic_role,
                link_status, utilization_pct, optical_rx_dbm, packet_loss_pct,
                latency_ms, redundancy_group, is_active_forwarding, row_version
            ) VALUES (
                %s, %s, %s, %s,
                %s, %s, %s, %s,
                'HEALTHY', %s, %s, %s,
                %s, %s, %s, 1
            )
            """,
            (
                link_id,
                link_name,
                src_dev,
                src_if_id,
                dst_dev,
                dst_if_id,
                cap,
                role,
                util,
                rx_dbm,
                loss,
                lat,
                rg,
                active,
            ),
        )

        # Deterministic 20-point baseline OpenTelemetry time series per link
        for idx in range(20):
            ts = now - timedelta(minutes=(20 - idx) * 2)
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
                    src_dev,
                    link_id,
                    round(rx_dbm + rng.uniform(-0.18, 0.18), 2),
                    round(max(0.001, loss + rng.uniform(-0.001, 0.002)), 3),
                    round(max(0.3, lat + rng.uniform(-0.12, 0.15)), 2),
                    round(max(5.0, util + rng.uniform(-1.8, 1.8)), 2),
                    ts,
                ),
            )

    # 3. Applications & link dependencies
    for app in APPLICATIONS:
        cur.execute(
            """
            INSERT INTO cmdb.applications (
                app_id, app_name, sla_tier, min_active_uplinks, max_latency_sla_ms,
                owner_team, primary_leaf_id, backup_leaf_id, current_status,
                x_pos, z_pos, row_version
            ) VALUES (
                %(app_id)s, %(app_name)s, %(sla_tier)s, %(min_active_uplinks)s, %(max_latency_sla_ms)s,
                %(owner_team)s, %(primary_leaf_id)s, %(backup_leaf_id)s, %(current_status)s,
                %(x_pos)s, %(z_pos)s, 1
            )
            """,
            app,
        )

    for dep in APP_LINK_DEPS:
        cur.execute(
            """
            INSERT INTO cmdb.application_link_deps (
                dep_id, app_id, link_id, dependency_role, traffic_share_pct, row_version
            ) VALUES (%s, %s, %s, %s, %s, 1)
            """,
            dep,
        )

    # 4. Maintenance windows
    cur.execute(
        """
        INSERT INTO cmdb.maintenance_windows (
            window_id, zone, window_type, starts_at, ends_at, is_active, reason
        ) VALUES
            ('MW-ZONEA-PEAK', 'Zone-A', 'CHANGE_FREEZE', %s, %s, TRUE,
             '核心支付与推理业务高峰期变更冻结窗口（仅允许关联 P1 故障工单的应急自愈）'),
            ('MW-ZONEB-STD', 'Zone-B', 'MAINTENANCE_OPEN', %s, %s, FALSE,
             'Zone-B 夜间常规维护窗口（当前未激活）')
        """,
        (
            now - timedelta(hours=2),
            now + timedelta(hours=6),
            now + timedelta(hours=8),
            now + timedelta(hours=12),
        ),
    )

    # 5. SRE Teams & Change Requests
    for team in SRE_TEAMS:
        cur.execute(
            """
            INSERT INTO itsm.sre_teams (
                team_id, team_name, on_call_engineer, pager_channel, domain
            ) VALUES (%s, %s, %s, %s, %s)
            """,
            team,
        )

    cur.execute(
        """
        INSERT INTO itsm.change_requests (
            cr_id, title, target_device_id, target_link_id, change_type,
            risk_level, status, executed_by, executed_at, rollback_ready, description, row_version
        ) VALUES
            ('CHG-2026-0412', 'Spine-01 400G 光模块 FEC 调优与 BGP MED 路由权重发布',
             'SPINE-01', 'LNK-SP1-LF1', 'OPTICAL_BGP_TUNING', 'HIGH', 'DEPLOYED',
             'netops-ci-bot@dc1', %s, TRUE,
             '在 Spine-01 et-0/0/1 下发非标准 RS-FEC 参数与 BGP MED 权重调整，覆盖 LNK-SP1-LF1 主用上联。', 1),
            ('CHG-2026-0408', 'Leaf-03 EOS 固件安全补丁例行升级',
             'LEAF-03', 'LNK-SP2-LF3', 'FIRMWARE_PATCH', 'LOW', 'COMPLETED',
             'lin.zhiyuan@dc1', %s, FALSE,
             'Zone-B 例行微码升级，已验收关闭，不可重复回滚。', 1)
        """,
        (now - timedelta(minutes=18), now - timedelta(days=2)),
    )


def seed_database(*, drop_ai_fabric: bool = False) -> dict[str, Any]:
    """Deterministically reset & seed all 4 schemas (cmdb/telemetry/itsm/audit)."""
    rng = random.Random(SIMULATION_SEED)
    now = datetime.now(timezone.utc).replace(microsecond=0)

    with get_rw_conn() as conn:
        with conn.cursor() as cur:
            if drop_ai_fabric:
                cur.execute("DROP SCHEMA IF EXISTS ai_fabric CASCADE")

            # Clean all tables in dependency order
            cur.execute(
                """
                TRUNCATE TABLE
                    audit.prov_operations,
                    itsm.trouble_tickets,
                    itsm.change_requests,
                    itsm.sre_teams,
                    telemetry.event_records,
                    telemetry.metric_samples,
                    cmdb.maintenance_windows,
                    cmdb.application_link_deps,
                    cmdb.applications,
                    cmdb.network_links,
                    cmdb.network_interfaces,
                    cmdb.network_devices
                RESTART IDENTITY CASCADE
                """
            )

            _populate_business_tables(cur, rng, now)

            # 6. Register baseline semantic version in audit.semantic_versions
            cur.execute("DELETE FROM audit.semantic_versions")

        conn.commit()
        active_ver = get_active_semantic_version()
        register_semantic_version_record(
            conn,
            "v1.0",
            status="ACTIVE" if active_ver == "v1.0" else "INACTIVE",
            approved_by="system-bootstrap",
            notes="Initial NORIA-O v1.0 baseline (CMDB + Telemetry + ITSM + Audit)",
        )
        if active_ver != "v1.0":
            register_semantic_version_record(
                conn,
                active_ver,
                status="ACTIVE",
                approved_by="system-bootstrap",
                notes=f"Active evolved semantic version {active_ver}",
            )

    logger.info(
        "Seeded demo-netops database deterministically (seed={}, devices={}, links={}, apps={})",
        SIMULATION_SEED,
        len(DEVICES),
        len(LINK_SPECS),
        len(APPLICATIONS),
    )
    return {
        "seed": SIMULATION_SEED,
        "devices": len(DEVICES),
        "links": len(LINK_SPECS),
        "applications": len(APPLICATIONS),
        "baseline_samples": len(LINK_SPECS) * 20,
    }


def reset_business_state(*, actor: str = "demo-presenter@netops") -> dict[str, Any]:
    """
    Reset ONLY business schemas (`cmdb` / `telemetry` / `itsm`) back to deterministic baseline
    while strictly preserving `audit.prov_operations`, `audit.semantic_versions`, and the
    PROV-O SHA-256 hash chain. If `ai_fabric.rdma_gpu_slices` exists, its rows are preserved
    across the FK-cascaded CMDB refresh so v1.1 slices remain intact.
    """
    rng = random.Random(SIMULATION_SEED)
    now = datetime.now(timezone.utc).replace(microsecond=0)
    sem_ver = get_active_semantic_version()

    with get_rw_conn() as conn:
        with conn.cursor() as cur:
            # Preserve existing ai_fabric.rdma_gpu_slices rows before FK-cascading TRUNCATE
            cur.execute(
                """
                SELECT EXISTS (
                    SELECT 1 FROM information_schema.tables
                    WHERE table_schema = 'ai_fabric' AND table_name = 'rdma_gpu_slices'
                ) AS exists_flag
                """
            )
            rdma_exists = bool(cur.fetchone()["exists_flag"])
            saved_rdma_rows: list[dict[str, Any]] = []
            if rdma_exists:
                cur.execute("SELECT * FROM ai_fabric.rdma_gpu_slices ORDER BY slice_id")
                saved_rdma_rows = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                TRUNCATE TABLE
                    itsm.trouble_tickets,
                    itsm.change_requests,
                    itsm.sre_teams,
                    telemetry.event_records,
                    telemetry.metric_samples,
                    cmdb.maintenance_windows,
                    cmdb.application_link_deps,
                    cmdb.applications,
                    cmdb.network_links,
                    cmdb.network_interfaces,
                    cmdb.network_devices
                RESTART IDENTITY CASCADE
                """
            )

            _populate_business_tables(cur, rng, now)

            if rdma_exists and saved_rdma_rows:
                for row in saved_rdma_rows:
                    cur.execute(
                        """
                        INSERT INTO ai_fabric.rdma_gpu_slices (
                            slice_id, slice_name, gpu_cluster_model, gpu_count,
                            leaf_device_id, uplink_link_id, roce_version,
                            ecn_drop_threshold_pct, current_ecn_drop_pct, pfc_pause_rate,
                            slice_status, rack_x, rack_z, row_version
                        ) VALUES (
                            %(slice_id)s, %(slice_name)s, %(gpu_cluster_model)s, %(gpu_count)s,
                            %(leaf_device_id)s, %(uplink_link_id)s, %(roce_version)s,
                            %(ecn_drop_threshold_pct)s, %(current_ecn_drop_pct)s, %(pfc_pause_rate)s,
                            %(slice_status)s, %(rack_x)s, %(rack_z)s, %(row_version)s
                        )
                        """,
                        row,
                    )

            op_id = f"OP-RST-{uuid.uuid4().hex[:8].upper()}"
            prov = append_prov_operation(
                cur,
                op_id=op_id,
                action_type="demo_reset",
                actor=actor,
                semantic_version=sem_ver,
                target_entity="cmdb/telemetry/itsm",
                request_payload={"preserve_audit": True, "semantic_version": sem_ver},
                before_snapshot={},
                after_snapshot={
                    "seed": SIMULATION_SEED,
                    "devices": len(DEVICES),
                    "links": len(LINK_SPECS),
                    "active_alarms": 0,
                },
                entity_versions_after={},
                shacl_conforms=True,
                shacl_report={"note": "Deterministic demo business state reset with audit preserved"},
                status="COMMITTED",
            )
        conn.commit()

    logger.info(
        "Reset demo-netops business state (seed={}, audit preserved, op_id={})",
        SIMULATION_SEED,
        prov["op_id"],
    )
    return {
        "seed": SIMULATION_SEED,
        "devices": len(DEVICES),
        "links": len(LINK_SPECS),
        "applications": len(APPLICATIONS),
        "audit_preserved": True,
        "audit_op_id": prov["op_id"],
    }


def inject_fault(actor: str = "fault-simulator@netops") -> dict[str, Any]:
    """
    Inject deterministic Act 1 fault:
      - Spine-01 optical module attenuation on LNK-SP1-LF1 (-3.1 -> -16.8 dBm)
      - Misconfigured BGP MED / RS-FEC change CHG-2026-0412 flagged SUSPECTED_ROOT_CAUSE
      - 24 correlated cascade alarms in telemetry.event_records
      - Tier-1 apps APP-PAY-GW & APP-LLM-INF degraded + P1 TroubleTicket INC-2026-8801 opened
    """
    rng = random.Random(SIMULATION_SEED + 101)
    now = datetime.now(timezone.utc).replace(microsecond=0)
    sem_ver = get_active_semantic_version()

    cascade_templates: list[tuple[str, str, str, str | None, str, str, bool, str]] = [
        # (event_id, resource_id, link_id, app_id, event_type, severity, is_root_cause, message)
        ("EVT-RC-0001", "SPINE-01:et-0/0/1", "LNK-SP1-LF1", "APP-PAY-GW", "OPTICAL_ATTENUATION", "CRITICAL", True,
         "[ROOT CAUSE] Spine-01 et-0/0/1 光模块 OSFP-400G-1007 接收光功率骤降至 -16.8 dBm，RS-FEC 不可纠错帧激增，时间窗口高度关联 CHG-2026-0412"),
        ("EVT-CS-0002", "LEAF-01:et-0/0/49", "LNK-SP1-LF1", "APP-PAY-GW", "OPTICAL_ATTENUATION", "CRITICAL", False,
         "Leaf-01 上联口 et-0/0/49 对端光衰告警 (-16.5 dBm)，链路进入劣化状态"),
        ("EVT-CS-0003", "SPINE-01", "LNK-SP1-LF1", "APP-PAY-GW", "BGP_FLAP", "CRITICAL", False,
         "Spine-01 <-> Leaf-01 eBGP 会话连续抖动 (6 flaps/min)，MED 路由权重异常震荡"),
        ("EVT-CS-0004", "LEAF-01", "LNK-SP1-LF1", "APP-PAY-GW", "BGP_FLAP", "CRITICAL", False,
         "Leaf-01 ECMP 下一跳收敛震荡，主用路径指向劣化链路 LNK-SP1-LF1"),
        ("EVT-CS-0005", "LNK-SP1-LF1", "LNK-SP1-LF1", "APP-PAY-GW", "PACKET_LOSS_SPIKE", "CRITICAL", False,
         "LNK-SP1-LF1 400G 主干链路丢包率飙升至 14.6%（基线 0.004%）"),
        ("EVT-CS-0006", "LNK-SP1-LF1", "LNK-SP1-LF1", "APP-LLM-INF", "PACKET_LOSS_SPIKE", "CRITICAL", False,
         "LNK-SP1-LF1 尾部丢包导致在线推理 KV-Cache 传输重传率突破 12.8%"),
        ("EVT-CS-0007", "APP-PAY-GW", "LNK-SP1-LF1", "APP-PAY-GW", "LATENCY_SLA_BREACH", "CRITICAL", False,
         "Tier-1 核心支付网关切片 P99 时延飙升至 188.4 ms（SLA 上限 15.0 ms）"),
        ("EVT-CS-0008", "APP-LLM-INF", "LNK-SP1-LF1", "APP-LLM-INF", "LATENCY_SLA_BREACH", "CRITICAL", False,
         "Tier-1 在线大模型推理切片 TTFT 首字时延突破 164.2 ms（SLA 上限 25.0 ms）"),
        ("EVT-CS-0009", "K8S-NODE-01", "LNK-LF1-K8S1", "APP-PAY-GW", "HEALTHCHECK_FAIL", "MAJOR", False,
         "k8s-pay-01 支付清结算 Pod 连续 3 次上游 RPC 探活超时"),
        ("EVT-CS-0010", "K8S-NODE-01", "LNK-LF1-K8S1", "APP-PAY-GW", "QUEUE_CONGESTION", "MAJOR", False,
         "Leaf-01 -> K8s-Pay-01 出口 VoQ 队列水位突破 82%，TCP 重传排队积压"),
        ("EVT-CS-0011", "K8S-NODE-02", "LNK-LF2-K8S2", "APP-LLM-INF", "QUEUE_CONGESTION", "MAJOR", False,
         "在线推理集群网关节点跨 Leaf 同步响应超时，队列深度异常"),
        ("EVT-CS-0012", "GW-CORE-01", "LNK-GW1-SP1", "APP-PAY-GW", "LATENCY_SLA_BREACH", "MAJOR", False,
         "Border Gateway GW-CORE-01 入站支付流量转发 P99 时延异常抬升至 142 ms"),
        ("EVT-CS-0013", "SPINE-01", "LNK-SP1-LF1", "APP-PAY-GW", "QUEUE_CONGESTION", "MAJOR", False,
         "Spine-01 线卡 Slot-1 缓存微突发丢弃计数超阈值"),
        ("EVT-CS-0014", "LEAF-01", "LNK-SP1-LF1", "APP-PAY-GW", "PACKET_LOSS_SPIKE", "MAJOR", False,
         "Leaf-01 CRC 错包速率飙升至 4,820 pps"),
        ("EVT-CS-0015", "APP-PAY-GW", "LNK-SP1-LF1", "APP-PAY-GW", "HEALTHCHECK_FAIL", "CRITICAL", False,
         "支付网关风控鉴权接口错误率升至 8.9%，触发 Tier-1 熔断预警"),
        ("EVT-CS-0016", "APP-PAY-GW", "LNK-SP1-LF1", "APP-PAY-GW", "HEALTHCHECK_FAIL", "MAJOR", False,
         "支付网关账务同步事务超时数 1 分钟内超过 340 笔"),
        ("EVT-CS-0017", "APP-LLM-INF", "LNK-SP1-LF1", "APP-LLM-INF", "HEALTHCHECK_FAIL", "MAJOR", False,
         "LLM 推理路由代理上游连接池耗尽（87% 等待上游回包）"),
        ("EVT-CS-0018", "APP-LLM-INF", "LNK-SP1-LF1", "APP-LLM-INF", "QUEUE_CONGESTION", "WARNING", False,
         "在线推理 Batch 调度等待时间增加 4.7x"),
        ("EVT-CS-0019", "LNK-SP1-SP2-ISL", "LNK-SP1-SP2-ISL", "APP-PAY-GW", "QUEUE_CONGESTION", "WARNING", False,
         "Spine-01 <-> Spine-02 ISL 东西向绕行探测报文激增"),
        ("EVT-CS-0020", "LNK-GW1-SP1", "LNK-GW1-SP1", "APP-PAY-GW", "PACKET_LOSS_SPIKE", "WARNING", False,
         "核心边界出口重传流量占比上升至 6.4%"),
        ("EVT-CS-0021", "K8S-NODE-01", "LNK-LF1-K8S1", "APP-PAY-GW", "LATENCY_SLA_BREACH", "MAJOR", False,
         "Ingress Envoy 网关上报上游 504 Gateway Timeout 激增"),
        ("EVT-CS-0022", "K8S-NODE-01", "LNK-LF1-K8S1", "APP-LLM-INF", "LATENCY_SLA_BREACH", "WARNING", False,
         "OpenTelemetry Trace Span 采样检测到 91% 慢请求滞留于 SPINE-01 -> LEAF-01 段"),
        ("EVT-CS-0023", "LEAF-01", "LNK-LF1-K8S1", "APP-PAY-GW", "BGP_FLAP", "WARNING", False,
         "Leaf-01 EVPN Type-2 MAC/IP 路由撤销通告频繁刷新"),
        ("EVT-CS-0024", "SPINE-01", "LNK-SP1-LF1", "APP-LLM-INF", "OPTICAL_ATTENUATION", "MAJOR", False,
         "Spine-01 光模块温度与偏置电流越界，DOM 诊断标记 RX_LOS_WARN"),
    ]

    with get_rw_conn() as conn:
        with conn.cursor() as cur:
            # Lock target entities before fault state write
            cur.execute(
                "SELECT link_id, link_status, optical_rx_dbm, packet_loss_pct, latency_ms, row_version "
                "FROM cmdb.network_links WHERE link_id = 'LNK-SP1-LF1' FOR UPDATE"
            )
            before_link = dict(cur.fetchone())

            # Degrade root cause link LNK-SP1-LF1
            cur.execute(
                """
                UPDATE cmdb.network_links
                SET link_status = 'DEGRADED',
                    optical_rx_dbm = -16.8,
                    packet_loss_pct = 14.6,
                    latency_ms = 188.4,
                    utilization_pct = 43.2,
                    traffic_role = 'PRIMARY',
                    is_active_forwarding = TRUE,
                    row_version = row_version + 1
                WHERE link_id = 'LNK-SP1-LF1'
                """
            )
            # Ensure backup link LNK-SP2-LF1 is clean standby ready for self-healing
            cur.execute(
                """
                UPDATE cmdb.network_links
                SET link_status = 'HEALTHY',
                    traffic_role = 'BACKUP',
                    utilization_pct = 18.3,
                    optical_rx_dbm = -2.9,
                    packet_loss_pct = 0.002,
                    latency_ms = 1.5,
                    is_active_forwarding = FALSE,
                    row_version = row_version + 1
                WHERE link_id = 'LNK-SP2-LF1'
                """
            )
            # Restore app_link_deps so APP-PAY-GW & APP-LLM-INF depend actively on LNK-SP1-LF1
            cur.execute(
                """
                UPDATE cmdb.application_link_deps
                SET dependency_role = CASE
                        WHEN dep_id IN ('DEP-PAY-PRI', 'DEP-LLM-PRI') THEN 'ACTIVE_PATH'
                        WHEN dep_id IN ('DEP-PAY-BKP', 'DEP-LLM-BKP') THEN 'BACKUP_PATH'
                        ELSE dependency_role
                    END,
                    traffic_share_pct = CASE
                        WHEN dep_id = 'DEP-PAY-PRI' THEN 100.0
                        WHEN dep_id = 'DEP-PAY-BKP' THEN 0.0
                        WHEN dep_id = 'DEP-LLM-PRI' THEN 65.0
                        WHEN dep_id = 'DEP-LLM-BKP' THEN 0.0
                        ELSE traffic_share_pct
                    END,
                    row_version = row_version + 1
                WHERE dep_id IN ('DEP-PAY-PRI', 'DEP-PAY-BKP', 'DEP-LLM-PRI', 'DEP-LLM-BKP')
                """
            )

            # Degrade Spine-01, Leaf-01 & their optical interfaces
            cur.execute(
                """
                UPDATE cmdb.network_devices
                SET operational_status = 'DEGRADED', row_version = row_version + 1
                WHERE device_id IN ('SPINE-01', 'LEAF-01')
                """
            )
            cur.execute(
                """
                UPDATE cmdb.network_interfaces
                SET operational_status = 'DEGRADED', admin_status = 'UP', row_version = row_version + 1
                WHERE interface_id IN ('SPINE-01:et-0/0/1', 'LEAF-01:et-0/0/49')
                """
            )

            # Degrade affected Tier-1 apps
            cur.execute(
                """
                UPDATE cmdb.applications
                SET current_status = 'DEGRADED', row_version = row_version + 1
                WHERE app_id IN ('APP-PAY-GW', 'APP-LLM-INF')
                """
            )

            # Flag CHG-2026-0412 as SUSPECTED_ROOT_CAUSE
            cur.execute(
                """
                UPDATE itsm.change_requests
                SET status = 'SUSPECTED_ROOT_CAUSE', rollback_ready = TRUE, row_version = row_version + 1
                WHERE cr_id = 'CHG-2026-0412'
                """
            )

            # Upsert P1 TroubleTicket INC-2026-8801
            cur.execute(
                """
                INSERT INTO itsm.trouble_tickets (
                    ticket_id, title, severity, status, primary_app_id,
                    root_cause_link_id, suspected_cr_id, assigned_team_id,
                    created_at, updated_at, summary, row_version
                ) VALUES (
                    'INC-2026-8801',
                    '[P1] 核心支付网关与在线推理 SLA 劣化 — Spine-01->Leaf-01 光衰及告警风暴',
                    'P1', 'OPEN', 'APP-PAY-GW',
                    'LNK-SP1-LF1', 'CHG-2026-0412', 'TEAM-CORE-NET',
                    %s, %s,
                    '24 条级联告警指向 LNK-SP1-LF1 光功率衰减 (-16.8 dBm) 与近期发布变更 CHG-2026-0412，需先切流至健康备用链路 LNK-SP2-LF1 再隔离故障口并回滚变更。',
                    1
                )
                ON CONFLICT (ticket_id) DO UPDATE SET
                    status = 'OPEN',
                    updated_at = EXCLUDED.updated_at,
                    summary = EXCLUDED.summary,
                    row_version = itsm.trouble_tickets.row_version + 1
                """,
                (now, now),
            )

            # Replace active cascade alarms deterministically
            cur.execute("DELETE FROM telemetry.event_records")
            for idx, (ev_id, res_id, lnk_id, app_id, ev_type, sev, is_rc, msg) in enumerate(cascade_templates):
                trace_id = f"4bf92f3577b34da6a3ce929d0e{idx + 1:06x}"
                detected_at = now - timedelta(seconds=(len(cascade_templates) - idx) * 2)
                cur.execute(
                    """
                    INSERT INTO telemetry.event_records (
                        event_id, resource_id, link_id, app_id, event_type, severity,
                        is_root_cause, root_cause_link_id, correlated_change_id,
                        otel_trace_id, message, detected_at, cleared_at, status, row_version
                    ) VALUES (
                        %s, %s, %s, %s, %s, %s,
                        %s, 'LNK-SP1-LF1', 'CHG-2026-0412',
                        %s, %s, %s, NULL, 'ACTIVE', 1
                    )
                    """,
                    (ev_id, res_id, lnk_id, app_id, ev_type, sev, is_rc, trace_id, msg, detected_at),
                )

            # Append spike telemetry samples for visual waveform
            for step in range(5):
                ts = now + timedelta(seconds=step * 15)
                frac = (step + 1) / 5.0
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
                        "SPINE-01",
                        "LNK-SP1-LF1",
                        round(-3.1 - 13.7 * frac + rng.uniform(-0.2, 0.2), 2),
                        round(14.6 * frac + rng.uniform(-0.3, 0.3), 3),
                        round(1.4 + 187.0 * frac + rng.uniform(-2.0, 2.0), 2),
                        round(43.2 + rng.uniform(-1.0, 1.0), 2),
                        ts,
                    ),
                )

            # Audit log injection event
            op_id = f"OP-INJ-{uuid.uuid4().hex[:8].upper()}"
            append_prov_operation(
                cur,
                op_id=op_id,
                action_type="inject_fault",
                actor=actor,
                semantic_version=sem_ver,
                target_entity="LNK-SP1-LF1",
                request_payload={"scenario": "spine01_optical_attenuation_bgp_misconfig"},
                before_snapshot={"link": before_link},
                after_snapshot={
                    "link_id": "LNK-SP1-LF1",
                    "link_status": "DEGRADED",
                    "optical_rx_dbm": -16.8,
                    "packet_loss_pct": 14.6,
                    "latency_ms": 188.4,
                    "active_alarms": len(cascade_templates),
                    "ticket_id": "INC-2026-8801",
                },
                entity_versions_after={},
                shacl_conforms=True,
                shacl_report={"note": "Fault injection simulator event"},
                status="COMMITTED",
            )
        conn.commit()

    logger.warning(
        "Injected fault scenario: LNK-SP1-LF1 optical attenuation (-16.8 dBm) + {} cascade alarms + INC-2026-8801",
        len(cascade_templates),
    )
    return {
        "injected": True,
        "root_cause_link_id": "LNK-SP1-LF1",
        "suspected_cr_id": "CHG-2026-0412",
        "ticket_id": "INC-2026-8801",
        "alarms_generated": len(cascade_templates),
        "affected_apps": ["APP-PAY-GW", "APP-LLM-INF"],
    }
