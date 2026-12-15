export interface WorldMeta {
  width_m: number;
  height_m: number;
  critical_min_pressure_m: number;
}

export interface Kpis {
  min_critical_pressure_m: number;
  critical_compliant: boolean;
  active_leak_count: number;
  total_leak_flow_lps: number;
  closed_valves_count: number;
  dispatched_crews_count: number;
  pump_speed_multiplier: number;
  stormwater_drain_count: number;
  prov_chain_valid: boolean;
  prov_chain_length: number;
}

export interface WaterNode {
  node_id: string;
  wntr_id: string;
  name: string;
  node_type: 'junction' | 'reservoir' | 'tank';
  elevation_m: number;
  zone_id: string;
  city_x: number;
  city_y: number;
  lon: number;
  lat: number;
  pressure_m: number;
  head_m: number;
  demand_lps: number;
  baseline_pressure_m: number;
  pressure_drop_m: number;
  alert_level: 'NORMAL' | 'LOW_PRESSURE' | 'CRITICAL';
  sim_scenario: string;
}

export interface WaterPipe {
  pipe_id: string;
  wntr_id: string;
  name: string;
  from_node_id: string;
  to_node_id: string;
  diameter_mm: number;
  length_m: number;
  material: string;
  pipe_class: 'trunk' | 'distribution' | 'bypass';
  status: 'OPEN' | 'CLOSED' | 'BURST';
  row_version: number;
  from_x: number;
  from_y: number;
  to_x: number;
  to_y: number;
  flow_lps: number;
  velocity_ms: number;
  headloss_m: number;
  pressure_gradient: number;
  is_low_pressure_risk: boolean;
}

export interface Valve {
  valve_id: string;
  name: string;
  pipe_id: string;
  valve_role: 'trunk_main' | 'isolation' | 'bypass';
  status: 'OPEN' | 'CLOSED';
  crew_team: string;
  zone_id: string;
  city_x: number;
  city_y: number;
  row_version: number;
  lon: number;
  lat: number;
}

export interface Pump {
  pump_id: string;
  wntr_id: string;
  name: string;
  from_node_id: string;
  to_node_id: string;
  status: 'RUNNING' | 'BOOSTED' | 'STOPPED';
  speed_multiplier: number;
  max_speed: number;
  city_x: number;
  city_y: number;
  row_version: number;
}

export interface SensitiveFacility {
  facility_id: string;
  name: string;
  facility_type: 'hospital' | 'school' | 'fire_hydrant' | 'residential' | 'water_plant';
  is_critical: boolean;
  min_pressure_m: number;
  height_m: number;
  population: number;
  served_by_node_id: string;
  zone_id: string;
  city_x: number;
  city_y: number;
  width_m: number;
  depth_m: number;
  lon: number;
  lat: number;
  pressure_m: number;
  pressure_drop_m: number;
  alert_level: string;
}

export interface LeakEvent {
  leak_id: string;
  pipe_id: string;
  near_node_id: string;
  leak_area_m2: number;
  leak_flow_lps: number;
  pressure_drop_m: number;
  status: 'ACTIVE' | 'ISOLATED' | 'RESOLVED';
  severity: string;
  city_x: number;
  city_y: number;
  lon: number;
  lat: number;
  detected_at: string;
}

export interface RepairCrew {
  crew_id: string;
  name: string;
  team_code: string;
  status: 'IDLE' | 'DISPATCHED' | 'ON_SITE';
  specialty: string;
  assigned_order_id: string | null;
  city_x: number;
  city_y: number;
  row_version: number;
  lon: number;
  lat: number;
}

export interface WorkOrder {
  order_id: string;
  order_type: string;
  target_id: string;
  crew_id: string;
  status: string;
  summary: string;
  row_version: number;
  created_at: string;
}

export interface StormwaterDrain {
  drain_id: string;
  name: string;
  zone_id: string;
  water_level_cm: number;
  flood_risk_threshold_cm: number;
  drain_status: string;
  rainfall_mm_hr: number;
  city_x: number;
  city_y: number;
  lon: number;
  lat: number;
}

export interface Snapshot {
  world: WorldMeta;
  semantic_version: string;
  query_mode_label: string;
  kpis: Kpis;
  zones: Array<{ zone_id: string; name: string; district_type: string }>;
  nodes: WaterNode[];
  pipes: WaterPipe[];
  valves: Valve[];
  pumps: Pump[];
  facilities: SensitiveFacility[];
  leaks: LeakEvent[];
  crews: RepairCrew[];
  work_orders: WorkOrder[];
  drains: StormwaterDrain[];
}

export interface PresetQuery {
  query_id: string;
  title: string;
  subtitle: string;
  min_version: string;
  available: boolean;
  schemas_touched: string[];
  expected_postgis_fns: string[];
  spatial_focus: { type: string; radius_m?: number } | null;
  sparql: string;
}

export type RuntimeMode = 'browser' | 'http';

export interface RuntimeInitProgress {
  stage: string;
  label: string;
  detail: string;
  percent: number;
  ready: boolean;
  error: string | null;
  elapsedMs: number | null;
}

export interface QueryExecutionResult {
  query_id: string;
  title: string;
  subtitle: string;
  schemas_touched: string[];
  spatial_focus: { type: string; radius_m?: number } | null;
  semantic_version: string;
  query_mode: string;
  sparql: string;
  rewritten_sql: string;
  postgis_functions: string[];
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  latency_ms: number;
  execution_mode?: string;
  ontology_sha256?: string;
  mapping_sha256?: string;
}

export interface ShaclViolation {
  focus_node: string;
  entity_id: string;
  entity_name: string;
  result_path: string;
  value: unknown;
  severity: string;
  message: string;
  source_shape: string;
  rule_code?: string;
}

export interface ShaclReport {
  conforms: boolean;
  violations: ShaclViolation[];
  summary_text: string;
  graph_triples: number;
  shapes_file: string;
  active_version: string;
}

export interface ActionResponse {
  accepted: boolean;
  rolled_back_tx: boolean;
  op_id: string | null;
  action_type: string;
  shacl_report: ShaclReport;
  simulated_leak_flow_lps: number;
  simulated_min_junction_pressure_m: number;
  critical_facilities: Array<{
    facility_id: string;
    name: string;
    facility_type: string;
    served_by_node_id: string;
    simulated_pressure_m: number;
    min_pressure_m: number;
    compliant: boolean;
  }>;
  message: string;
  receipt_code?: string;
  receipt_params?: Record<string, string | number | boolean>;
  prov?: {
    op_id: string;
    seq_no: number;
    prev_hash: string;
    op_hash: string;
    created_at: string;
  };
}

export type WaterRollbackState =
  | 'ready'
  | 'blocked_by_newer'
  | 'superseded'
  | 'rolled_back'
  | 'not_rollbackable';

export interface ProvOperation {
  op_id: string;
  seq_no: number;
  action_type: string;
  actor: string;
  target_entities: Record<string, unknown>;
  before_state: Record<string, unknown>;
  after_state: Record<string, unknown>;
  shacl_conforms: boolean;
  shacl_report: Record<string, unknown>;
  rolled_back_of: string | null;
  is_rolled_back: boolean;
  prev_hash: string;
  op_hash: string;
  created_at: string;
  reversible: boolean;
  rollback_state?: WaterRollbackState;
}

export interface AuditResponse {
  chain: {
    valid: boolean;
    length: number;
    broken_at: string | null;
    head_hash: string | null;
  };
  operations: ProvOperation[];
}

export interface EvolutionStatus {
  semantic_state: {
    active_version: string;
    candidate_version: string | null;
    approved_version: string | null;
    updated_at: string;
  };
  stormwater_table_exists: boolean;
  v11_files_ready: boolean;
  latest_proposal: {
    proposal_id: string;
    target_version: string;
    source_schema: string;
    source_table: string;
    discovered_columns: Array<{
      column_name: string;
      data_type: string;
      udt_name: string;
      postgis_geom_type: string | null;
      postgis_srid: number | null;
    }>;
    diff_summary: {
      new_classes: string[];
      new_properties: string[];
      new_mappings: string[];
      new_shacl_shapes: string[];
      diffs: Record<string, string>;
    };
    status: string;
    validation_report: {
      passed?: boolean;
      ontop_validate?: { passed: boolean; returncode: number; latency_ms: number; output: string };
      pyshacl_samples?: {
        passed: boolean;
        normal_sample_conforms: boolean;
        flood_sample_rejected: boolean;
        flood_violation_messages: string[];
      };
    };
    created_at: string;
    updated_at: string;
  } | null;
  drains: StormwaterDrain[];
}

export type SelectedEntity =
  | { kind: 'facility'; data: SensitiveFacility }
  | { kind: 'valve'; data: Valve }
  | { kind: 'pipe'; data: WaterPipe }
  | { kind: 'node'; data: WaterNode }
  | { kind: 'crew'; data: RepairCrew }
  | { kind: 'drain'; data: StormwaterDrain }
  | { kind: 'leak'; data: LeakEvent };

export interface PlanView {
  x: number;
  y: number;
  angle: number;
}

export interface DemoResetResponse {
  ok: boolean;
  previous_version: string;
  active_version: string;
  switched_version: boolean;
  ontop_probe: {
    ready: boolean;
    version: string;
    sample_bindings: number;
    postgis_functions: string[];
  };
  audit_chain: {
    valid: boolean;
    length: number;
    broken_at: string | null;
    head_hash: string | null;
  };
  snapshot: Snapshot;
  latency_ms: number;
}
