export interface NetworkDevice {
  device_id: string;
  hostname: string;
  device_role: 'SpineSwitch' | 'LeafSwitch' | 'ComputeNode' | 'BorderGateway';
  vendor: string;
  model: string;
  rack_id: string;
  zone: string;
  operational_status: 'UP' | 'DEGRADED' | 'ISOLATED' | 'DOWN';
  admin_status: string;
  x_pos: number;
  y_pos: number;
  z_pos: number;
  row_version: number;
}

export interface NetworkLink {
  link_id: string;
  link_name: string;
  src_device_id: string;
  src_interface_id: string;
  dst_device_id: string;
  dst_interface_id: string;
  capacity_gbps: number;
  traffic_role: 'PRIMARY' | 'BACKUP' | 'STANDBY' | 'ISOLATED';
  link_status: 'HEALTHY' | 'DEGRADED' | 'FAILED' | 'ISOLATED';
  utilization_pct: number;
  optical_rx_dbm: number;
  packet_loss_pct: number;
  latency_ms: number;
  redundancy_group: string;
  is_active_forwarding: boolean;
  row_version: number;
}

export interface ApplicationSlice {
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
  row_version: number;
}

export interface AppLinkDep {
  dep_id: string;
  app_id: string;
  link_id: string;
  dependency_role: 'ACTIVE_PATH' | 'BACKUP_PATH';
  traffic_share_pct: number;
}

export interface AlarmEvent {
  event_id: string;
  resource_id: string;
  link_id: string | null;
  app_id: string | null;
  event_type: string;
  severity: 'CRITICAL' | 'MAJOR' | 'WARNING' | 'CLEARED';
  is_root_cause: boolean;
  root_cause_link_id: string | null;
  correlated_change_id: string | null;
  otel_trace_id: string;
  message: string;
  detected_at: string;
  cleared_at: string | null;
  status: 'ACTIVE' | 'SUPPRESSED' | 'RESOLVED';
}

export interface ChangeRequest {
  cr_id: string;
  title: string;
  target_device_id: string;
  target_link_id: string | null;
  change_type: string;
  risk_level: string;
  status: string;
  executed_by: string;
  executed_at: string;
  rollback_ready: boolean;
  description: string;
}

export interface TroubleTicket {
  ticket_id: string;
  title: string;
  severity: string;
  status: string;
  primary_app_id: string;
  root_cause_link_id: string | null;
  suspected_cr_id: string | null;
  assigned_team_id: string;
  team_name: string;
  on_call_engineer: string;
  created_at: string;
  updated_at: string;
  summary: string;
}

export interface RdmaGpuSlice {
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

export interface MaintenanceWindow {
  window_id: string;
  zone: string;
  window_type: string;
  is_active: boolean;
  reason: string;
}

export interface OverviewData {
  active_semantic_version: string;
  query_mode_badge: string;
  rdma_table_exists: boolean;
  rdma_semantic_active: boolean;
  kpis: {
    tier1_total: number;
    tier1_healthy: number;
    tier1_degraded: number;
    active_alarm_count: number;
    total_alarm_count: number;
    open_p1_tickets: number;
    worst_optical_dbm: number;
    max_latency_ms: number;
    degraded_link_ids: string[];
    rdma_gpu_count: number;
    prov_chain_valid: boolean;
    prov_record_count: number;
  };
  devices: NetworkDevice[];
  links: NetworkLink[];
  applications: ApplicationSlice[];
  app_link_deps: AppLinkDep[];
  maintenance_windows: MaintenanceWindow[];
  alarms: AlarmEvent[];
  change_requests: ChangeRequest[];
  trouble_tickets: TroubleTicket[];
  rdma_slices: RdmaGpuSlice[];
}

export interface MetricSample {
  sample_id: number;
  device_id: string | null;
  link_id: string | null;
  optical_rx_dbm: number;
  packet_loss_pct: number;
  p99_latency_ms: number;
  utilization_pct: number;
  recorded_at: string;
}

export interface VkgPreset {
  id: string;
  title: string;
  subtitle: string;
  schemas: string[];
  min_version: string;
  description: string;
  sparql: string;
  available: boolean;
}

export interface VkgQueryResult {
  semantic_version: string;
  sparql: string;
  reformulated_sql: string;
  reformulated_iq: string;
  variables: string[];
  rows: Record<string, string | null>[];
  row_count: number;
  elapsed_ms: number;
  query_mode: string;
}

export interface ShaclViolation {
  focus_node: string | null;
  path: string | null;
  value: string | null;
  source_shape: string | null;
  severity: string;
  message: string;
  rule_code?: string;
}

export interface ShaclReport {
  semantic_version: string;
  conforms: boolean;
  violation_count: number;
  violations: ShaclViolation[];
  report_text: string;
}

export interface ActionResponse {
  executed: boolean;
  tx_rolled_back: boolean;
  action_type: string;
  target_entity: string;
  projected_utilization_pct?: number;
  shacl: ShaclReport;
  audit: ProvOperation;
  message: string;
  receipt_code?: string;
  receipt_params?: Record<string, string | number | boolean>;
}

export type NetOpsUndoState =
  | 'ready'
  | 'blocked_by_newer'
  | 'superseded'
  | 'undone'
  | 'not_undoable';

export interface ProvOperation {
  seq_id: number;
  op_id: string;
  action_type: string;
  actor: string;
  semantic_version: string;
  target_entity: string;
  request_payload?: Record<string, unknown>;
  before_snapshot?: Record<string, unknown>;
  after_snapshot?: Record<string, unknown>;
  shacl_conforms: boolean;
  shacl_report?: Record<string, unknown>;
  status: 'COMMITTED' | 'REJECTED_SHACL' | 'UNDONE';
  undoes_op_id: string | null;
  prev_hash: string;
  op_hash: string;
  created_at: string;
  is_undone?: boolean;
  can_undo?: boolean;
  undo_state?: NetOpsUndoState;
}

export interface AuditResponse {
  chain_verification: {
    valid: boolean;
    checked_records: number;
    head_hash?: string;
    broken_at_op_id: string | null;
    reason: string;
  };
  operations: ProvOperation[];
}

export interface EvolutionStatus {
  active_version: string;
  rdma_table_exists: boolean;
  v11_candidate_generated: boolean;
  versions: Array<{
    version_id: string;
    status: string;
    ontology_sha256: string;
    mapping_sha256: string;
    shapes_sha256: string;
    approved_by: string | null;
    activated_at: string | null;
    notes: string;
  }>;
  discovery: {
    rdma_discovered: boolean;
    target_schema: string;
    target_table: string;
    primary_key: string | null;
    columns: Array<{ column_name: string; data_type: string; is_nullable: string }>;
    foreign_keys: Array<{
      column_name: string;
      foreign_schema: string;
      foreign_table: string;
      foreign_column: string;
    }>;
  };
  rdma_slices: RdmaGpuSlice[];
  diffs: Record<string, string>;
}

export interface SelectedEntity {
  kind: 'device' | 'link' | 'app' | 'rdma' | 'alarm' | 'cr' | 'ticket';
  id: string;
  label: string;
  layer: 'Structural' | 'Functional' | 'Dynamic' | 'Procedural';
  metricEntityId?: string;
  properties: Record<string, string | number | boolean | null | undefined>;
}
