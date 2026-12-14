/**
 * Deterministic Clos fabric topology, OpenTelemetry baseline/spike waveform generator,
 * 24-alarm cascade storm templates, and v1.1 RDMA RoCEv2 GPU slice seeds.
 *
 * Mirrors `demos/netops/backend/simulator.py` and `demos/netops/backend/evolution.py`.
 */

export const SIMULATION_SEED = 20260412;

export interface DeviceSeed {
  device_id: string;
  hostname: string;
  device_role: 'SpineSwitch' | 'LeafSwitch' | 'ComputeNode' | 'BorderGateway';
  vendor: string;
  model: string;
  rack_id: string;
  zone: string;
  operational_status: 'UP' | 'DEGRADED' | 'ISOLATED' | 'DOWN';
  admin_status: 'ENABLED' | 'MAINTENANCE' | 'ISOLATED';
  x_pos: number;
  y_pos: number;
  z_pos: number;
}

export interface LinkSeed {
  link_id: string;
  link_name: string;
  src_device_id: string;
  src_if: string;
  dst_device_id: string;
  dst_if: string;
  capacity_gbps: number;
  traffic_role: 'PRIMARY' | 'BACKUP' | 'STANDBY' | 'ISOLATED';
  utilization_pct: number;
  optical_rx_dbm: number;
  packet_loss_pct: number;
  latency_ms: number;
  redundancy_group: string;
  is_active_forwarding: boolean;
}

export interface ApplicationSeed {
  app_id: string;
  app_name: string;
  sla_tier: 'Tier-1' | 'Tier-2';
  min_active_uplinks: number;
  max_latency_sla_ms: number;
  owner_team: string;
  primary_leaf_id: string;
  backup_leaf_id: string;
  current_status: 'HEALTHY' | 'AT_RISK' | 'DEGRADED' | 'OUTAGE';
  x_pos: number;
  z_pos: number;
}

export interface AppLinkDepSeed {
  dep_id: string;
  app_id: string;
  link_id: string;
  dependency_role: 'ACTIVE_PATH' | 'BACKUP_PATH';
  traffic_share_pct: number;
}

export interface SreTeamSeed {
  team_id: string;
  team_name: string;
  on_call_engineer: string;
  pager_channel: string;
  domain: string;
}

export interface CascadeAlarmTemplate {
  event_id: string;
  resource_id: string;
  link_id: string;
  app_id: string | null;
  event_type: string;
  severity: 'CRITICAL' | 'MAJOR' | 'WARNING' | 'CLEARED';
  is_root_cause: boolean;
  message: string;
}

export interface RdmaSliceSeed {
  slice_id: string;
  slice_name: string;
  gpu_cluster_model: string;
  gpu_count: number;
  leaf_device_id: string;
  uplink_link_id: string;
  roce_version: string;
  ecn_drop_threshold_pct: number;
  current_ecn_drop_pct: number;
  pfc_pause_rate: number;
  slice_status: string;
  rack_x: number;
  rack_z: number;
}

/** Deterministic Mulberry32 PRNG for reproducible telemetry waveforms. */
export function createDeterministicRng(seed: number): {
  next: () => number;
  uniform: (min: number, max: number) => number;
} {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    uniform: (min: number, max: number) => min + (max - min) * next(),
  };
}

export const DEVICES: readonly DeviceSeed[] = [
  {
    device_id: 'GW-CORE-01',
    hostname: 'gw-core-01.dc1.netops',
    device_role: 'BorderGateway',
    vendor: 'Juniper',
    model: 'PTX10008-400G',
    rack_id: 'R-GW-01',
    zone: 'Core-Fabric',
    operational_status: 'UP',
    admin_status: 'ENABLED',
    x_pos: -95.0,
    y_pos: 0.0,
    z_pos: -132.0,
  },
  {
    device_id: 'GW-CORE-02',
    hostname: 'gw-core-02.dc1.netops',
    device_role: 'BorderGateway',
    vendor: 'Juniper',
    model: 'PTX10008-400G',
    rack_id: 'R-GW-02',
    zone: 'Core-Fabric',
    operational_status: 'UP',
    admin_status: 'ENABLED',
    x_pos: 95.0,
    y_pos: 0.0,
    z_pos: -132.0,
  },
  {
    device_id: 'SPINE-01',
    hostname: 'spine-01.dc1.netops',
    device_role: 'SpineSwitch',
    vendor: 'Arista',
    model: '7808R3-400G-OSFP',
    rack_id: 'R-SP-01',
    zone: 'Core-Fabric',
    operational_status: 'UP',
    admin_status: 'ENABLED',
    x_pos: -95.0,
    y_pos: 0.0,
    z_pos: -52.0,
  },
  {
    device_id: 'SPINE-02',
    hostname: 'spine-02.dc1.netops',
    device_role: 'SpineSwitch',
    vendor: 'Arista',
    model: '7808R3-400G-OSFP',
    rack_id: 'R-SP-02',
    zone: 'Core-Fabric',
    operational_status: 'UP',
    admin_status: 'ENABLED',
    x_pos: 95.0,
    y_pos: 0.0,
    z_pos: -52.0,
  },
  {
    device_id: 'LEAF-01',
    hostname: 'leaf-01.zone-a.netops',
    device_role: 'LeafSwitch',
    vendor: 'Arista',
    model: '7060DX5-64S',
    rack_id: 'R-LF-01',
    zone: 'Zone-A',
    operational_status: 'UP',
    admin_status: 'ENABLED',
    x_pos: -165.0,
    y_pos: 0.0,
    z_pos: 36.0,
  },
  {
    device_id: 'LEAF-02',
    hostname: 'leaf-02.zone-a.netops',
    device_role: 'LeafSwitch',
    vendor: 'Arista',
    model: '7060DX5-64S',
    rack_id: 'R-LF-02',
    zone: 'Zone-A',
    operational_status: 'UP',
    admin_status: 'ENABLED',
    x_pos: -55.0,
    y_pos: 0.0,
    z_pos: 36.0,
  },
  {
    device_id: 'LEAF-03',
    hostname: 'leaf-03.zone-b.netops',
    device_role: 'LeafSwitch',
    vendor: 'Arista',
    model: '7060DX5-64S',
    rack_id: 'R-LF-03',
    zone: 'Zone-B',
    operational_status: 'UP',
    admin_status: 'ENABLED',
    x_pos: 55.0,
    y_pos: 0.0,
    z_pos: 36.0,
  },
  {
    device_id: 'LEAF-04',
    hostname: 'leaf-04.zone-b.netops',
    device_role: 'LeafSwitch',
    vendor: 'Arista',
    model: '7060DX5-64S',
    rack_id: 'R-LF-04',
    zone: 'Zone-B',
    operational_status: 'UP',
    admin_status: 'ENABLED',
    x_pos: 165.0,
    y_pos: 0.0,
    z_pos: 36.0,
  },
  {
    device_id: 'K8S-NODE-01',
    hostname: 'k8s-pay-01.zone-a.netops',
    device_role: 'ComputeNode',
    vendor: 'NVIDIA/Dell',
    model: 'PowerEdge-XE9680',
    rack_id: 'R-SV-01',
    zone: 'Zone-A',
    operational_status: 'UP',
    admin_status: 'ENABLED',
    x_pos: -165.0,
    y_pos: 0.0,
    z_pos: 122.0,
  },
  {
    device_id: 'K8S-NODE-02',
    hostname: 'k8s-inf-02.zone-a.netops',
    device_role: 'ComputeNode',
    vendor: 'NVIDIA/Dell',
    model: 'PowerEdge-XE9680',
    rack_id: 'R-SV-02',
    zone: 'Zone-A',
    operational_status: 'UP',
    admin_status: 'ENABLED',
    x_pos: -55.0,
    y_pos: 0.0,
    z_pos: 122.0,
  },
  {
    device_id: 'K8S-NODE-03',
    hostname: 'k8s-5g-03.zone-b.netops',
    device_role: 'ComputeNode',
    vendor: 'HPE',
    model: 'ProLiant-DL380-Gen11',
    rack_id: 'R-SV-03',
    zone: 'Zone-B',
    operational_status: 'UP',
    admin_status: 'ENABLED',
    x_pos: 55.0,
    y_pos: 0.0,
    z_pos: 122.0,
  },
  {
    device_id: 'K8S-NODE-04',
    hostname: 'k8s-obs-04.zone-b.netops',
    device_role: 'ComputeNode',
    vendor: 'HPE',
    model: 'ProLiant-DL380-Gen11',
    rack_id: 'R-SV-04',
    zone: 'Zone-B',
    operational_status: 'UP',
    admin_status: 'ENABLED',
    x_pos: 165.0,
    y_pos: 0.0,
    z_pos: 122.0,
  },
];

export const LINK_SPECS: readonly LinkSeed[] = [
  {
    link_id: 'LNK-GW1-SP1',
    link_name: 'Core-Edge GW1 <-> Spine-01',
    src_device_id: 'GW-CORE-01',
    src_if: 'et-0/0/1',
    dst_device_id: 'SPINE-01',
    dst_if: 'et-0/0/31',
    capacity_gbps: 400,
    traffic_role: 'PRIMARY',
    utilization_pct: 46.5,
    optical_rx_dbm: -2.8,
    packet_loss_pct: 0.002,
    latency_ms: 0.9,
    redundancy_group: 'RG-CORE-EDGE',
    is_active_forwarding: true,
  },
  {
    link_id: 'LNK-GW2-SP2',
    link_name: 'Core-Edge GW2 <-> Spine-02',
    src_device_id: 'GW-CORE-02',
    src_if: 'et-0/0/1',
    dst_device_id: 'SPINE-02',
    dst_if: 'et-0/0/31',
    capacity_gbps: 400,
    traffic_role: 'PRIMARY',
    utilization_pct: 41.2,
    optical_rx_dbm: -2.7,
    packet_loss_pct: 0.002,
    latency_ms: 0.9,
    redundancy_group: 'RG-CORE-EDGE',
    is_active_forwarding: true,
  },
  {
    link_id: 'LNK-SP1-SP2-ISL',
    link_name: 'Inter-Spine MLAG Peer Link',
    src_device_id: 'SPINE-01',
    src_if: 'et-0/0/32',
    dst_device_id: 'SPINE-02',
    dst_if: 'et-0/0/32',
    capacity_gbps: 400,
    traffic_role: 'PRIMARY',
    utilization_pct: 28.4,
    optical_rx_dbm: -2.4,
    packet_loss_pct: 0.001,
    latency_ms: 0.5,
    redundancy_group: 'RG-SPINE-ISL',
    is_active_forwarding: true,
  },
  {
    link_id: 'LNK-SP1-LF1',
    link_name: '400G Optical Spine-01 -> Leaf-01 [Primary]',
    src_device_id: 'SPINE-01',
    src_if: 'et-0/0/1',
    dst_device_id: 'LEAF-01',
    dst_if: 'et-0/0/49',
    capacity_gbps: 400,
    traffic_role: 'PRIMARY',
    utilization_pct: 43.2,
    optical_rx_dbm: -3.1,
    packet_loss_pct: 0.004,
    latency_ms: 1.4,
    redundancy_group: 'RG-LEAF01-UPLINK',
    is_active_forwarding: true,
  },
  {
    link_id: 'LNK-SP2-LF1',
    link_name: '400G Optical Spine-02 -> Leaf-01 [Backup]',
    src_device_id: 'SPINE-02',
    src_if: 'et-0/0/1',
    dst_device_id: 'LEAF-01',
    dst_if: 'et-0/0/50',
    capacity_gbps: 400,
    traffic_role: 'BACKUP',
    utilization_pct: 18.3,
    optical_rx_dbm: -2.9,
    packet_loss_pct: 0.002,
    latency_ms: 1.5,
    redundancy_group: 'RG-LEAF01-UPLINK',
    is_active_forwarding: false,
  },
  {
    link_id: 'LNK-SP1-LF2',
    link_name: '400G Optical Spine-01 -> Leaf-02 [Primary]',
    src_device_id: 'SPINE-01',
    src_if: 'et-0/0/2',
    dst_device_id: 'LEAF-02',
    dst_if: 'et-0/0/49',
    capacity_gbps: 400,
    traffic_role: 'PRIMARY',
    utilization_pct: 52.0,
    optical_rx_dbm: -3.4,
    packet_loss_pct: 0.005,
    latency_ms: 1.6,
    redundancy_group: 'RG-LEAF02-UPLINK',
    is_active_forwarding: true,
  },
  {
    link_id: 'LNK-SP2-LF2',
    link_name: '400G Optical Spine-02 -> Leaf-02 [HighLoad Backup]',
    src_device_id: 'SPINE-02',
    src_if: 'et-0/0/2',
    dst_device_id: 'LEAF-02',
    dst_if: 'et-0/0/50',
    capacity_gbps: 400,
    traffic_role: 'BACKUP',
    utilization_pct: 58.6,
    optical_rx_dbm: -3.6,
    packet_loss_pct: 0.006,
    latency_ms: 1.8,
    redundancy_group: 'RG-LEAF02-UPLINK',
    is_active_forwarding: true,
  },
  {
    link_id: 'LNK-SP1-LF3',
    link_name: '400G Optical Spine-01 -> Leaf-03 [Backup]',
    src_device_id: 'SPINE-01',
    src_if: 'et-0/0/3',
    dst_device_id: 'LEAF-03',
    dst_if: 'et-0/0/49',
    capacity_gbps: 400,
    traffic_role: 'BACKUP',
    utilization_pct: 21.4,
    optical_rx_dbm: -3.2,
    packet_loss_pct: 0.003,
    latency_ms: 1.4,
    redundancy_group: 'RG-LEAF03-UPLINK',
    is_active_forwarding: false,
  },
  {
    link_id: 'LNK-SP2-LF3',
    link_name: '400G Optical Spine-02 -> Leaf-03 [Primary]',
    src_device_id: 'SPINE-02',
    src_if: 'et-0/0/3',
    dst_device_id: 'LEAF-03',
    dst_if: 'et-0/0/50',
    capacity_gbps: 400,
    traffic_role: 'PRIMARY',
    utilization_pct: 47.8,
    optical_rx_dbm: -3.0,
    packet_loss_pct: 0.003,
    latency_ms: 1.3,
    redundancy_group: 'RG-LEAF03-UPLINK',
    is_active_forwarding: true,
  },
  {
    link_id: 'LNK-SP1-LF4',
    link_name: '400G Optical Spine-01 -> Leaf-04 [Backup]',
    src_device_id: 'SPINE-01',
    src_if: 'et-0/0/4',
    dst_device_id: 'LEAF-04',
    dst_if: 'et-0/0/49',
    capacity_gbps: 400,
    traffic_role: 'BACKUP',
    utilization_pct: 16.2,
    optical_rx_dbm: -3.3,
    packet_loss_pct: 0.002,
    latency_ms: 1.5,
    redundancy_group: 'RG-LEAF04-UPLINK',
    is_active_forwarding: false,
  },
  {
    link_id: 'LNK-SP2-LF4',
    link_name: '400G Optical Spine-02 -> Leaf-04 [Primary]',
    src_device_id: 'SPINE-02',
    src_if: 'et-0/0/4',
    dst_device_id: 'LEAF-04',
    dst_if: 'et-0/0/50',
    capacity_gbps: 400,
    traffic_role: 'PRIMARY',
    utilization_pct: 38.6,
    optical_rx_dbm: -3.1,
    packet_loss_pct: 0.003,
    latency_ms: 1.4,
    redundancy_group: 'RG-LEAF04-UPLINK',
    is_active_forwarding: true,
  },
  {
    link_id: 'LNK-LF1-K8S1',
    link_name: '100G Access Leaf-01 -> K8s-Pay-01',
    src_device_id: 'LEAF-01',
    src_if: 'et-0/0/1',
    dst_device_id: 'K8S-NODE-01',
    dst_if: 'ens1f0',
    capacity_gbps: 100,
    traffic_role: 'PRIMARY',
    utilization_pct: 49.0,
    optical_rx_dbm: -2.5,
    packet_loss_pct: 0.002,
    latency_ms: 0.6,
    redundancy_group: 'RG-ACCESS-01',
    is_active_forwarding: true,
  },
  {
    link_id: 'LNK-LF2-K8S2',
    link_name: '100G Access Leaf-02 -> K8s-Inf-02',
    src_device_id: 'LEAF-02',
    src_if: 'et-0/0/1',
    dst_device_id: 'K8S-NODE-02',
    dst_if: 'ens1f0',
    capacity_gbps: 100,
    traffic_role: 'PRIMARY',
    utilization_pct: 54.5,
    optical_rx_dbm: -2.6,
    packet_loss_pct: 0.003,
    latency_ms: 0.7,
    redundancy_group: 'RG-ACCESS-02',
    is_active_forwarding: true,
  },
  {
    link_id: 'LNK-LF3-K8S3',
    link_name: '100G Access Leaf-03 -> K8s-5G-03',
    src_device_id: 'LEAF-03',
    src_if: 'et-0/0/1',
    dst_device_id: 'K8S-NODE-03',
    dst_if: 'ens1f0',
    capacity_gbps: 100,
    traffic_role: 'PRIMARY',
    utilization_pct: 44.2,
    optical_rx_dbm: -2.4,
    packet_loss_pct: 0.002,
    latency_ms: 0.6,
    redundancy_group: 'RG-ACCESS-03',
    is_active_forwarding: true,
  },
  {
    link_id: 'LNK-LF4-K8S4',
    link_name: '100G Access Leaf-04 -> K8s-Obs-04',
    src_device_id: 'LEAF-04',
    src_if: 'et-0/0/1',
    dst_device_id: 'K8S-NODE-04',
    dst_if: 'ens1f0',
    capacity_gbps: 100,
    traffic_role: 'PRIMARY',
    utilization_pct: 36.8,
    optical_rx_dbm: -2.5,
    packet_loss_pct: 0.002,
    latency_ms: 0.7,
    redundancy_group: 'RG-ACCESS-04',
    is_active_forwarding: true,
  },
];

export const APPLICATIONS: readonly ApplicationSeed[] = [
  {
    app_id: 'APP-PAY-GW',
    app_name: '核心支付网关切片',
    sla_tier: 'Tier-1',
    min_active_uplinks: 1,
    max_latency_sla_ms: 15.0,
    owner_team: 'TEAM-PAY-SRE',
    primary_leaf_id: 'LEAF-01',
    backup_leaf_id: 'LEAF-02',
    current_status: 'HEALTHY',
    x_pos: -155.0,
    z_pos: 78.0,
  },
  {
    app_id: 'APP-LLM-INF',
    app_name: '在线大模型推理切片',
    sla_tier: 'Tier-1',
    min_active_uplinks: 1,
    max_latency_sla_ms: 25.0,
    owner_team: 'TEAM-AI-FABRIC',
    primary_leaf_id: 'LEAF-01',
    backup_leaf_id: 'LEAF-02',
    current_status: 'HEALTHY',
    x_pos: -52.0,
    z_pos: 78.0,
  },
  {
    app_id: 'APP-TELCO-5G',
    app_name: '5G 核心网 UPF 切片',
    sla_tier: 'Tier-1',
    min_active_uplinks: 1,
    max_latency_sla_ms: 12.0,
    owner_team: 'TEAM-CORE-NET',
    primary_leaf_id: 'LEAF-03',
    backup_leaf_id: 'LEAF-04',
    current_status: 'HEALTHY',
    x_pos: 52.0,
    z_pos: 78.0,
  },
  {
    app_id: 'APP-OBS-LAKE',
    app_name: '全栈遥测与日志数据湖',
    sla_tier: 'Tier-2',
    min_active_uplinks: 1,
    max_latency_sla_ms: 80.0,
    owner_team: 'TEAM-CORE-NET',
    primary_leaf_id: 'LEAF-04',
    backup_leaf_id: 'LEAF-03',
    current_status: 'HEALTHY',
    x_pos: 155.0,
    z_pos: 78.0,
  },
];

export const APP_LINK_DEPS: readonly AppLinkDepSeed[] = [
  { dep_id: 'DEP-PAY-PRI', app_id: 'APP-PAY-GW', link_id: 'LNK-SP1-LF1', dependency_role: 'ACTIVE_PATH', traffic_share_pct: 100.0 },
  { dep_id: 'DEP-PAY-BKP', app_id: 'APP-PAY-GW', link_id: 'LNK-SP2-LF1', dependency_role: 'BACKUP_PATH', traffic_share_pct: 0.0 },
  { dep_id: 'DEP-LLM-PRI', app_id: 'APP-LLM-INF', link_id: 'LNK-SP1-LF1', dependency_role: 'ACTIVE_PATH', traffic_share_pct: 65.0 },
  { dep_id: 'DEP-LLM-SEC', app_id: 'APP-LLM-INF', link_id: 'LNK-SP1-LF2', dependency_role: 'ACTIVE_PATH', traffic_share_pct: 35.0 },
  { dep_id: 'DEP-LLM-BKP', app_id: 'APP-LLM-INF', link_id: 'LNK-SP2-LF1', dependency_role: 'BACKUP_PATH', traffic_share_pct: 0.0 },
  { dep_id: 'DEP-5G-PRI', app_id: 'APP-TELCO-5G', link_id: 'LNK-SP2-LF3', dependency_role: 'ACTIVE_PATH', traffic_share_pct: 100.0 },
  { dep_id: 'DEP-5G-BKP', app_id: 'APP-TELCO-5G', link_id: 'LNK-SP1-LF3', dependency_role: 'BACKUP_PATH', traffic_share_pct: 0.0 },
  { dep_id: 'DEP-OBS-PRI', app_id: 'APP-OBS-LAKE', link_id: 'LNK-SP2-LF4', dependency_role: 'ACTIVE_PATH', traffic_share_pct: 100.0 },
  { dep_id: 'DEP-OBS-BKP', app_id: 'APP-OBS-LAKE', link_id: 'LNK-SP1-LF4', dependency_role: 'BACKUP_PATH', traffic_share_pct: 0.0 },
];

export const SRE_TEAMS: readonly SreTeamSeed[] = [
  {
    team_id: 'TEAM-CORE-NET',
    team_name: '核心光网与 Clos 架构组',
    on_call_engineer: '林致远 (SRE Lead)',
    pager_channel: '#netops-core-p1',
    domain: 'Spine/Leaf Optical Fabric',
  },
  {
    team_id: 'TEAM-AI-FABRIC',
    team_name: '智算网络与推理加速组',
    on_call_engineer: '陈星河 (AI NetOps)',
    pager_channel: '#ai-fabric-roce',
    domain: 'LLM & RDMA RoCEv2',
  },
  {
    team_id: 'TEAM-PAY-SRE',
    team_name: '金融支付网关稳定性组',
    on_call_engineer: '苏明月 (Tier-1 SRE)',
    pager_channel: '#pay-tier1-oncall',
    domain: 'Tier-1 Payment SLA',
  },
];

export const CASCADE_ALARM_TEMPLATES: readonly CascadeAlarmTemplate[] = [
  {
    event_id: 'EVT-RC-0001',
    resource_id: 'SPINE-01:et-0/0/1',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-PAY-GW',
    event_type: 'OPTICAL_ATTENUATION',
    severity: 'CRITICAL',
    is_root_cause: true,
    message:
      '[ROOT CAUSE] Spine-01 et-0/0/1 光模块 OSFP-400G-1007 接收光功率骤降至 -16.8 dBm，RS-FEC 不可纠错帧激增，时间窗口高度关联 CHG-2026-0412',
  },
  {
    event_id: 'EVT-CS-0002',
    resource_id: 'LEAF-01:et-0/0/49',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-PAY-GW',
    event_type: 'OPTICAL_ATTENUATION',
    severity: 'CRITICAL',
    is_root_cause: false,
    message: 'Leaf-01 上联口 et-0/0/49 对端光衰告警 (-16.5 dBm)，链路进入劣化状态',
  },
  {
    event_id: 'EVT-CS-0003',
    resource_id: 'SPINE-01',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-PAY-GW',
    event_type: 'BGP_FLAP',
    severity: 'CRITICAL',
    is_root_cause: false,
    message: 'Spine-01 <-> Leaf-01 eBGP 会话连续抖动 (6 flaps/min)，MED 路由权重异常震荡',
  },
  {
    event_id: 'EVT-CS-0004',
    resource_id: 'LEAF-01',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-PAY-GW',
    event_type: 'BGP_FLAP',
    severity: 'CRITICAL',
    is_root_cause: false,
    message: 'Leaf-01 ECMP 下一跳收敛震荡，主用路径指向劣化链路 LNK-SP1-LF1',
  },
  {
    event_id: 'EVT-CS-0005',
    resource_id: 'LNK-SP1-LF1',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-PAY-GW',
    event_type: 'PACKET_LOSS_SPIKE',
    severity: 'CRITICAL',
    is_root_cause: false,
    message: 'LNK-SP1-LF1 400G 主干链路丢包率飙升至 14.6%（基线 0.004%）',
  },
  {
    event_id: 'EVT-CS-0006',
    resource_id: 'LNK-SP1-LF1',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-LLM-INF',
    event_type: 'PACKET_LOSS_SPIKE',
    severity: 'CRITICAL',
    is_root_cause: false,
    message: 'LNK-SP1-LF1 尾部丢包导致在线推理 KV-Cache 传输重传率突破 12.8%',
  },
  {
    event_id: 'EVT-CS-0007',
    resource_id: 'APP-PAY-GW',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-PAY-GW',
    event_type: 'LATENCY_SLA_BREACH',
    severity: 'CRITICAL',
    is_root_cause: false,
    message: 'Tier-1 核心支付网关切片 P99 时延飙升至 188.4 ms（SLA 上限 15.0 ms）',
  },
  {
    event_id: 'EVT-CS-0008',
    resource_id: 'APP-LLM-INF',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-LLM-INF',
    event_type: 'LATENCY_SLA_BREACH',
    severity: 'CRITICAL',
    is_root_cause: false,
    message: 'Tier-1 在线大模型推理切片 TTFT 首字时延突破 164.2 ms（SLA 上限 25.0 ms）',
  },
  {
    event_id: 'EVT-CS-0009',
    resource_id: 'K8S-NODE-01',
    link_id: 'LNK-LF1-K8S1',
    app_id: 'APP-PAY-GW',
    event_type: 'HEALTHCHECK_FAIL',
    severity: 'MAJOR',
    is_root_cause: false,
    message: 'k8s-pay-01 支付清结算 Pod 连续 3 次上游 RPC 探活超时',
  },
  {
    event_id: 'EVT-CS-0010',
    resource_id: 'K8S-NODE-01',
    link_id: 'LNK-LF1-K8S1',
    app_id: 'APP-PAY-GW',
    event_type: 'QUEUE_CONGESTION',
    severity: 'MAJOR',
    is_root_cause: false,
    message: 'Leaf-01 -> K8s-Pay-01 出口 VoQ 队列水位突破 82%，TCP 重传排队积压',
  },
  {
    event_id: 'EVT-CS-0011',
    resource_id: 'K8S-NODE-02',
    link_id: 'LNK-LF2-K8S2',
    app_id: 'APP-LLM-INF',
    event_type: 'QUEUE_CONGESTION',
    severity: 'MAJOR',
    is_root_cause: false,
    message: '在线推理集群网关节点跨 Leaf 同步响应超时，队列深度异常',
  },
  {
    event_id: 'EVT-CS-0012',
    resource_id: 'GW-CORE-01',
    link_id: 'LNK-GW1-SP1',
    app_id: 'APP-PAY-GW',
    event_type: 'LATENCY_SLA_BREACH',
    severity: 'MAJOR',
    is_root_cause: false,
    message: 'Border Gateway GW-CORE-01 入站支付流量转发 P99 时延异常抬升至 142 ms',
  },
  {
    event_id: 'EVT-CS-0013',
    resource_id: 'SPINE-01',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-PAY-GW',
    event_type: 'QUEUE_CONGESTION',
    severity: 'MAJOR',
    is_root_cause: false,
    message: 'Spine-01 线卡 Slot-1 缓存微突发丢弃计数超阈值',
  },
  {
    event_id: 'EVT-CS-0014',
    resource_id: 'LEAF-01',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-PAY-GW',
    event_type: 'PACKET_LOSS_SPIKE',
    severity: 'MAJOR',
    is_root_cause: false,
    message: 'Leaf-01 CRC 错包速率飙升至 4,820 pps',
  },
  {
    event_id: 'EVT-CS-0015',
    resource_id: 'APP-PAY-GW',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-PAY-GW',
    event_type: 'HEALTHCHECK_FAIL',
    severity: 'CRITICAL',
    is_root_cause: false,
    message: '支付网关风控鉴权接口错误率升至 8.9%，触发 Tier-1 熔断预警',
  },
  {
    event_id: 'EVT-CS-0016',
    resource_id: 'APP-PAY-GW',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-PAY-GW',
    event_type: 'HEALTHCHECK_FAIL',
    severity: 'MAJOR',
    is_root_cause: false,
    message: '支付网关账务同步事务超时数 1 分钟内超过 340 笔',
  },
  {
    event_id: 'EVT-CS-0017',
    resource_id: 'APP-LLM-INF',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-LLM-INF',
    event_type: 'HEALTHCHECK_FAIL',
    severity: 'MAJOR',
    is_root_cause: false,
    message: 'LLM 推理路由代理上游连接池耗尽（87% 等待上游回包）',
  },
  {
    event_id: 'EVT-CS-0018',
    resource_id: 'APP-LLM-INF',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-LLM-INF',
    event_type: 'QUEUE_CONGESTION',
    severity: 'WARNING',
    is_root_cause: false,
    message: '在线推理 Batch 调度等待时间增加 4.7x',
  },
  {
    event_id: 'EVT-CS-0019',
    resource_id: 'LNK-SP1-SP2-ISL',
    link_id: 'LNK-SP1-SP2-ISL',
    app_id: 'APP-PAY-GW',
    event_type: 'QUEUE_CONGESTION',
    severity: 'WARNING',
    is_root_cause: false,
    message: 'Spine-01 <-> Spine-02 ISL 东西向绕行探测报文激增',
  },
  {
    event_id: 'EVT-CS-0020',
    resource_id: 'LNK-GW1-SP1',
    link_id: 'LNK-GW1-SP1',
    app_id: 'APP-PAY-GW',
    event_type: 'PACKET_LOSS_SPIKE',
    severity: 'WARNING',
    is_root_cause: false,
    message: '核心边界出口重传流量占比上升至 6.4%',
  },
  {
    event_id: 'EVT-CS-0021',
    resource_id: 'K8S-NODE-01',
    link_id: 'LNK-LF1-K8S1',
    app_id: 'APP-PAY-GW',
    event_type: 'LATENCY_SLA_BREACH',
    severity: 'MAJOR',
    is_root_cause: false,
    message: 'Ingress Envoy 网关上报上游 504 Gateway Timeout 激增',
  },
  {
    event_id: 'EVT-CS-0022',
    resource_id: 'K8S-NODE-01',
    link_id: 'LNK-LF1-K8S1',
    app_id: 'APP-LLM-INF',
    event_type: 'LATENCY_SLA_BREACH',
    severity: 'WARNING',
    is_root_cause: false,
    message: 'OpenTelemetry Trace Span 采样检测到 91% 慢请求滞留于 SPINE-01 -> LEAF-01 段',
  },
  {
    event_id: 'EVT-CS-0023',
    resource_id: 'LEAF-01',
    link_id: 'LNK-LF1-K8S1',
    app_id: 'APP-PAY-GW',
    event_type: 'BGP_FLAP',
    severity: 'WARNING',
    is_root_cause: false,
    message: 'Leaf-01 EVPN Type-2 MAC/IP 路由撤销通告频繁刷新',
  },
  {
    event_id: 'EVT-CS-0024',
    resource_id: 'SPINE-01',
    link_id: 'LNK-SP1-LF1',
    app_id: 'APP-LLM-INF',
    event_type: 'OPTICAL_ATTENUATION',
    severity: 'MAJOR',
    is_root_cause: false,
    message: 'Spine-01 光模块温度与偏置电流越界，DOM 诊断标记 RX_LOS_WARN',
  },
];

export const RDMA_SLICES_SEED: readonly RdmaSliceSeed[] = [
  {
    slice_id: 'RDMA-GPU-01',
    slice_name: '智算万卡训练切片 A · H200×256',
    gpu_cluster_model: 'NVIDIA HGX H200-800G',
    gpu_count: 256,
    leaf_device_id: 'LEAF-02',
    uplink_link_id: 'LNK-SP1-LF2',
    roce_version: 'RoCEv2',
    ecn_drop_threshold_pct: 0.01,
    current_ecn_drop_pct: 0.002,
    pfc_pause_rate: 0.35,
    slice_status: 'TRAINING_ACTIVE',
    rack_x: 252.0,
    rack_z: -48.0,
  },
  {
    slice_id: 'RDMA-GPU-02',
    slice_name: '多模态预训练切片 B · H200×128',
    gpu_cluster_model: 'NVIDIA HGX H200-800G',
    gpu_count: 128,
    leaf_device_id: 'LEAF-03',
    uplink_link_id: 'LNK-SP2-LF3',
    roce_version: 'RoCEv2',
    ecn_drop_threshold_pct: 0.01,
    current_ecn_drop_pct: 0.003,
    pfc_pause_rate: 0.48,
    slice_status: 'TRAINING_ACTIVE',
    rack_x: 252.0,
    rack_z: 24.0,
  },
  {
    slice_id: 'RDMA-GPU-03',
    slice_name: '在线微调与强化学习切片 C · H200×128',
    gpu_cluster_model: 'NVIDIA HGX H200-800G',
    gpu_count: 128,
    leaf_device_id: 'LEAF-04',
    uplink_link_id: 'LNK-SP2-LF4',
    roce_version: 'RoCEv2',
    ecn_drop_threshold_pct: 0.01,
    current_ecn_drop_pct: 0.001,
    pfc_pause_rate: 0.22,
    slice_status: 'TRAINING_ACTIVE',
    rack_x: 252.0,
    rack_z: 96.0,
  },
];
