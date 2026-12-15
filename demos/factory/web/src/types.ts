export interface ProductionLine {
  line_id: string;
  line_name: string;
  zone_code: string;
  backup_line_id: string | null;
  target_oee_pct: number;
}

export interface FactoryAsset {
  asset_id: string;
  aas_id: string;
  id_short: string;
  global_asset_id: string;
  asset_name: string;
  asset_type: string;
  line_id: string;
  station_code: string;
  manufacturer: string;
  serial_number: string;
  rated_power_kw: number;
  commissioned_year: number;
  backup_capable: boolean;
  aas_file_name: string;
  status: string;
  row_version: number;
  spindle_vib_rms_mms: number;
  stator_temp_c: number;
  load_pct: number;
  health_index: number;
  rul_hours: number;
  risk_level: 'HEALTHY' | 'WARNING' | 'CRITICAL' | 'MITIGATED' | string;
  degradation_rate: number;
  shock_active: boolean;
  telemetry_updated_at: string;
  component_id: string | null;
  component_name: string | null;
  critical_part_sku: string | null;
  component_criticality: string | null;
  install_hours: number | null;
  rated_life_hours: number | null;
}

export interface ProductionOrder {
  order_id: string;
  customer_name: string;
  product_sku: string;
  assigned_asset_id: string;
  line_id: string;
  priority: 'URGENT' | 'HIGH' | 'NORMAL' | string;
  due_in_hours: number;
  order_value_kusd: number;
  status: string;
  row_version: number;
}

export interface SparePart {
  part_sku: string;
  part_name: string;
  compatible_asset_type: string;
  warehouse_bin: string;
  stock_qty: number;
  reserved_qty: number;
  available_qty: number;
  unit_cost_usd: number;
  lead_time_days: number;
  row_version: number;
}

export interface Technician {
  technician_id: string;
  full_name: string;
  certification_code: string;
  certified_asset_types: string;
  shift_status: string;
  available: boolean;
  row_version: number;
}

export interface MaintenanceWorkOrder {
  work_order_id: string;
  asset_id: string;
  window_start_h: number;
  window_duration_h: number;
  action_type: string;
  technician_id: string;
  technician_name: string;
  part_sku: string;
  part_name: string;
  part_qty: number;
  status: string;
  created_by_op_id: string | null;
  created_at: string;
}

export interface CarbonMeter {
  meter_id: string;
  asset_id: string;
  meter_zone: string;
  live_power_kw: number;
  shift_peak_power_kw: number;
  carbon_factor_kg_per_kwh: number;
  unit_carbon_kg_co2e: number;
  measured_at: string;
}

export interface SemanticVersionRow {
  version_id: string;
  status: string;
  ontology_hash: string;
  mapping_hash: string;
  shapes_hash: string;
  description: string;
  activated_at: string | null;
  created_at: string;
}

export interface EvolutionStatus {
  active_version: string;
  source_table: string;
  source_injected: boolean;
  v11_generated: boolean;
  v11_status: string;
  versions: SemanticVersionRow[];
}

export interface OverviewResponse {
  semantic_version: string;
  query_mode_label: string;
  kpis: {
    oee_pct: number;
    min_rul_hours: number;
    avg_health_index: number;
    critical_assets: number;
    orders_at_risk_count: number;
    orders_at_risk_ids: string[];
    zero_stock_parts: number;
    active_work_orders: number;
  };
  lines: ProductionLine[];
  assets: FactoryAsset[];
  orders: ProductionOrder[];
  spare_parts: SparePart[];
  technicians: Technician[];
  work_orders: MaintenanceWorkOrder[];
  carbon_meters: CarbonMeter[];
  evolution: EvolutionStatus;
}

export interface TelemetryPoint {
  step_index: number;
  recorded_at: string;
  spindle_vib_rms_mms: number;
  stator_temp_c: number;
  load_pct: number;
  health_index: number;
  rul_hours: number;
  anomaly_flag: boolean;
}

export interface SubmodelElementItem {
  element_id?: string;
  submodel_id_short?: string;
  submodel_semantic_id?: string;
  id_short: string;
  value_type: string;
  element_value: string;
  unit: string;
  description: string;
}

export interface AssetTelemetryResponse {
  asset: FactoryAsset;
  latest: Record<string, unknown> | null;
  series: TelemetryPoint[];
  submodels: Record<string, SubmodelElementItem[]>;
  carbon_meter: CarbonMeter | null;
  semantic_version: string;
}

export interface VkgPreset {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  requires_version: string;
  schemas: string[];
  sparql: string;
}

export interface VkgQueryResult {
  semantic_version: string;
  sparql: string;
  rewritten_sql: string;
  ontop_iq_plan?: string;
  columns: string[];
  rows: Record<string, string | null>[];
  row_count: number;
  reformulate_ms: number;
  sparql_ms: number;
  elapsed_ms: number;
  involved_schemas: string[];
  hit_assets: string[];
  query_mode_label: string;
  query_id?: string | null;
}

export interface ShaclViolation {
  focus_node: string;
  path: string;
  severity: string;
  constraint: string;
  value: string;
  message: string;
  rule_code?: string;
}

export interface KineticActionResult {
  ok: boolean;
  committed: boolean;
  blocked_by_shacl: boolean;
  action: string;
  op_id?: string;
  work_order_id?: string;
  summary?: string;
  semantic_version: string;
  shacl_conforms: boolean;
  violations: ShaclViolation[];
  evaluated_facts: Record<string, unknown>;
  prev_hash?: string;
  op_hash?: string;
  receipt_code?: string;
  receipt_params?: Record<string, string | number | boolean>;
}

export type FactoryRollbackState =
  | 'ready'
  | 'blocked_by_newer'
  | 'superseded'
  | 'rolled_back'
  | 'not_rollbackable';

export interface ProvOperation {
  op_id: string;
  seq_no: number;
  op_type: string;
  actor: string;
  target_entity: string;
  summary: string;
  request_payload: Record<string, unknown>;
  before_snapshot: Record<string, unknown>;
  after_snapshot: Record<string, unknown>;
  shacl_conforms: boolean;
  shacl_report: Record<string, unknown>;
  rolled_back: boolean;
  rollback_of_op_id: string | null;
  created_at: string;
  prev_hash: string;
  op_hash: string;
  can_rollback?: boolean;
  rollback_state?: FactoryRollbackState;
}

export interface AuditChainStatus {
  valid: boolean;
  checked_count: number;
  broken_at: string | null;
  reason: string;
  head_hash: string;
}

export interface DiscoveryResult {
  ok: boolean;
  candidate_version: string;
  discovered_table: string;
  discovered_columns: Array<{
    table_schema: string;
    table_name: string;
    column_name: string;
    data_type: string;
    is_nullable: string;
    ordinal_position: number;
  }>;
  candidate_dir: string;
  hashes: Record<string, string>;
  diffs: Record<string, string>;
}

export interface ValidationResult {
  ok: boolean;
  candidate_version: string;
  ontop_validate: {
    passed: boolean;
    returncode: number;
    output: string;
  };
  pyshacl_validate: {
    passed: boolean;
    compliant_sample_conforms: boolean;
    overcap_sample_blocked: boolean;
    overcap_violations: string[];
  };
}

export interface EvolutionSwitchResponse {
  ok: boolean;
  action: string;
  active_version: string;
  elapsed_ms?: number;
  elapsed_s?: number;
  cli_output?: string;
}

export interface DemoResetResponse {
  ok: boolean;
  switched_version: boolean;
  active_version: string;
  elapsed_ms: number;
  ontop_ready: boolean;
  ontop_detail: string;
  summary: Record<string, unknown>;
  overview: OverviewResponse;
  audit_chain: AuditChainStatus;
}
