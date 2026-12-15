export type ThemeMode = 'dark' | 'light';

export interface SubstationData {
  substation_id: string;
  name: string;
  nominal_kv: number;
  rated_mva: number;
  region: string;
  x_pos: number;
  z_pos: number;
}

export interface BusData {
  bus_id: number;
  cim_mrid: string;
  name: string;
  feeder_zone: string;
  nominal_kv: number;
  load_tier: number;
  customer_name: string;
  customer_type: string;
  base_p_mw: number;
  curtailable_mw: number;
  x_pos: number;
  z_pos: number;
  vm_pu: number;
  va_degree: number;
  p_mw: number;
  q_mvar: number;
  voltage_status: string;
  is_energized: boolean;
  row_version: number;
}

export interface LineData {
  line_id: number;
  cim_mrid: string;
  name: string;
  from_bus_id: number;
  to_bus_id: number;
  length_km: number;
  max_i_ka: number;
  is_tie_switch: boolean;
  normal_closed: boolean;
  is_closed: boolean;
  loading_percent: number;
  i_from_ka: number;
  p_from_mw: number;
  q_from_mvar: number;
  pl_mw: number;
  line_status: string;
  row_version: number;
}

export interface GridEventData {
  event_id: number;
  event_code: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  target_type: string;
  target_id: string;
  description: string;
  metric_value: number | null;
  created_at: string;
}

export interface CrewData {
  crew_id: string;
  name: string;
  qualification: string;
  station_zone: string;
  on_duty: boolean;
  available: boolean;
  eta_minutes: number;
  row_version: number;
}

export interface SparePartData {
  part_id: string;
  name: string;
  part_type: string;
  warehouse: string;
  stock_qty: number;
  unit_cost_cny: number;
  row_version: number;
}

export interface WorkOrderData {
  order_id: string;
  target_line_id: number | null;
  target_bus_id: number | null;
  crew_id: string;
  part_id: string | null;
  part_qty: number;
  priority: string;
  status: string;
  summary: string;
  created_at: string;
  row_version: number;
}

export interface V2GHubData {
  hub_id: string;
  name: string;
  connected_bus_id: number;
  rated_capacity_mwh: number;
  max_discharge_mw: number;
  current_discharge_mw: number;
  soc_percent: number;
  charger_count: number;
  hub_status: string;
  row_version: number;
  x_pos: number;
  z_pos: number;
  customer_name: string;
}

export interface SimStateData {
  scenario_name: string;
  load_multiplier: number;
  tripped_lines: number[];
  closed_ties: number[];
  shed_loads: Record<string, number>;
  v2g_dispatch: Record<string, number>;
  total_load_mw: number;
  total_loss_mw: number;
  min_vm_pu: number;
  max_loading_percent: number;
  converged: boolean;
  updated_at: string;
  row_version: number;
}

export interface GridKpis {
  total_load_mw: number;
  total_loss_mw: number;
  min_vm_pu: number;
  min_critical_vm_pu: number;
  max_loading_percent: number;
  deenergized_buses: number;
  deenergized_critical_buses: number;
  overloaded_lines: number;
  warning_lines: number;
  tripped_lines: number;
  v2g_hub_count: number;
}

export interface GridSnapshot {
  semantic_version: string;
  has_v2g_table: boolean;
  v2g_visible_in_vkg: boolean;
  substation: SubstationData | null;
  sim_state: SimStateData | null;
  kpis: GridKpis;
  buses: BusData[];
  lines: LineData[];
  events: GridEventData[];
  crews: CrewData[];
  spare_parts: SparePartData[];
  work_orders: WorkOrderData[];
  v2g_hubs: V2GHubData[];
}

export interface PresetQuery {
  id: string;
  title: string;
  subtitle: string;
  min_version: string;
  act: number;
  sparql: string;
}

export interface VkgQueryResult {
  sparql: string;
  sql: string;
  iq_plan: string;
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  duration_ms: number;
  semantic_version: string;
  schemas_touched: string[];
  tables_touched: string[];
  cross_schema: boolean;
}

export interface ShaclViolation {
  focus_node: string;
  result_path: string;
  severity: string;
  message: string;
  value: string | null;
  source_shape: string;
  constraint: string;
  rule_code?: string;
}

export interface ShaclReport {
  conforms: boolean;
  semantic_version: string;
  shapes_file: string;
  violation_count: number;
  violations: ShaclViolation[];
  report_text: string;
}

export type GridRollbackState =
  | 'ready'
  | 'blocked_by_newer'
  | 'superseded'
  | 'rolled_back'
  | 'not_rollbackable';

export interface ProvRecord {
  seq_id: number;
  op_id: string;
  activity_uri: string;
  agent_uri: string;
  entity_uri: string;
  action_type: string;
  status: string;
  semantic_version: string;
  parent_op_id: string | null;
  rolled_back?: boolean;
  can_rollback?: boolean;
  rollback_state?: GridRollbackState;
  payload?: Record<string, unknown>;
  before_state?: Record<string, unknown>;
  after_state?: Record<string, unknown>;
  shacl_report?: Record<string, unknown>;
  prev_hash: string;
  op_hash: string;
  created_at: string;
}

export interface ActionResult {
  committed: boolean;
  status: 'COMMITTED' | 'REJECTED_SHACL';
  action_type: string;
  semantic_version: string;
  target: string;
  simulated_metrics: Record<string, unknown>;
  shacl_report: ShaclReport;
  prov: ProvRecord | null;
  message: string;
  receipt_code?: string;
  receipt_params?: Record<string, string | number | boolean>;
}

export interface AuditChainStatus {
  valid: boolean;
  total_records: number;
  broken_at: string | null;
  reason: string;
  head_hash: string;
}

export interface AuditResponse {
  chain: AuditChainStatus;
  operations: ProvRecord[];
}

export interface DiscoveredColumn {
  column_name: string;
  data_type: string;
  is_nullable: string;
  ordinal_position: number;
}

export interface SemanticVersionState {
  version_id: string;
  is_active: boolean;
  status: string;
  bundle_path: string;
  diff_summary: string | null;
  validation: {
    version_id: string;
    passed: boolean;
    ontop_validate: {
      passed: boolean;
      exit_code: number;
      output: string;
    };
    pyshacl_samples: {
      passed: boolean;
      valid_sample_conforms: boolean;
      low_soc_sample_rejected: boolean;
      low_soc_violations: ShaclViolation[];
    };
  } | null;
  activated_at: string | null;
  updated_at: string | null;
}

export interface EvolutionStatus {
  active_version: string;
  source_injected: boolean;
  discovered: {
    discovered: boolean;
    table: { table_schema: string; table_name: string; table_type: string } | null;
    columns: DiscoveredColumn[];
  };
  candidate_v11_generated: boolean;
  diffs: Record<string, string>;
  versions: SemanticVersionState[];
}

export interface DemoResetResponse {
  status: string;
  version_switched: boolean;
  semantic_version: string;
  ontop_ready: boolean;
  duration_ms: number;
  result: Record<string, unknown>;
  state: GridSnapshot;
  evolution: EvolutionStatus;
  audit: AuditResponse;
}

export type SelectedAsset =
  | { kind: 'bus'; data: BusData }
  | { kind: 'line'; data: LineData }
  | { kind: 'v2g'; data: V2GHubData }
  | null;
