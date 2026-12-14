/**
 * PostgreSQL / PGlite WASM multi-schema DDL for `demos/city`.
 *
 * Maps all 8 independent urban data sources (`gis`, `traffic`, `mobility`, `iot`,
 * `weather`, `commerce`, `hr`, `community`) to dedicated schemas, plus `ops`
 * (operational state, time-series, proposals, Wiki notes) and `audit` (PROV-O
 * hash chain & semantic version catalog).
 */

export const CITY_DOMAIN_SCHEMAS = [
  'gis',
  'traffic',
  'mobility',
  'iot',
  'weather',
  'commerce',
  'hr',
  'community',
] as const;

export const CITY_V10_DDL_SQL = `
CREATE SCHEMA IF NOT EXISTS gis;
CREATE SCHEMA IF NOT EXISTS traffic;
CREATE SCHEMA IF NOT EXISTS mobility;
CREATE SCHEMA IF NOT EXISTS iot;
CREATE SCHEMA IF NOT EXISTS weather;
CREATE SCHEMA IF NOT EXISTS commerce;
CREATE SCHEMA IF NOT EXISTS hr;
CREATE SCHEMA IF NOT EXISTS community;
CREATE SCHEMA IF NOT EXISTS ops;
CREATE SCHEMA IF NOT EXISTS audit;

-- 1. gis (Base city data)
CREATE TABLE IF NOT EXISTS gis.buildings (
  id INTEGER PRIMARY KEY,
  name_zh TEXT NOT NULL,
  name_en TEXT NOT NULL,
  kind TEXT NOT NULL,
  floors INTEGER NOT NULL,
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL,
  w DOUBLE PRECISION NOT NULL,
  h DOUBLE PRECISION NOT NULL,
  is_critical BOOLEAN NOT NULL DEFAULT FALSE,
  min_ambulance_routes INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS gis.intersections (
  id INTEGER PRIMARY KEY,
  name_zh TEXT NOT NULL,
  name_en TEXT NOT NULL,
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL,
  is_gate BOOLEAN NOT NULL DEFAULT FALSE,
  green_ns_sec INTEGER NOT NULL DEFAULT 25,
  green_ew_sec INTEGER NOT NULL DEFAULT 25,
  cycle_sec INTEGER NOT NULL DEFAULT 60,
  pedestrian_clearance_sec INTEGER NOT NULL DEFAULT 10,
  signal_mode TEXT NOT NULL DEFAULT 'normal'
);

CREATE TABLE IF NOT EXISTS gis.roads (
  id INTEGER PRIMARY KEY,
  name_zh TEXT NOT NULL,
  name_en TEXT NOT NULL,
  node_a INTEGER NOT NULL,
  node_b INTEGER NOT NULL,
  axis TEXT NOT NULL,
  length_m DOUBLE PRECISION NOT NULL,
  base_factor DOUBLE PRECISION NOT NULL,
  capacity_factor DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  status TEXT NOT NULL DEFAULT 'open',
  is_hospital_lifeline BOOLEAN NOT NULL DEFAULT FALSE,
  emergency_priority BOOLEAN NOT NULL DEFAULT FALSE,
  flood_depth_cm DOUBLE PRECISION NOT NULL DEFAULT 0.0
);

CREATE TABLE IF NOT EXISTS gis.stations (
  id INTEGER PRIMARY KEY,
  name_zh TEXT NOT NULL,
  name_en TEXT NOT NULL,
  line_zh TEXT NOT NULL,
  line_en TEXT NOT NULL,
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS gis.parks (
  id INTEGER PRIMARY KEY,
  name_zh TEXT NOT NULL,
  name_en TEXT NOT NULL,
  lake_x DOUBLE PRECISION NOT NULL,
  lake_y DOUBLE PRECISION NOT NULL
);

-- 2. traffic (Traffic time series)
CREATE TABLE IF NOT EXISTS traffic.vehicles (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  role TEXT NOT NULL,
  plate_zh TEXT NOT NULL,
  plate_en TEXT NOT NULL,
  driver_id TEXT,
  owner_id TEXT
);

CREATE TABLE IF NOT EXISTS traffic.signal_phases (
  intersection_id INTEGER PRIMARY KEY,
  cycle_sec INTEGER NOT NULL,
  ns_green_sec INTEGER NOT NULL,
  ew_green_sec INTEGER NOT NULL,
  phase_offset_sec DOUBLE PRECISION NOT NULL,
  signal_mode TEXT NOT NULL DEFAULT 'normal'
);

-- 3. mobility (Mobility service)
CREATE TABLE IF NOT EXISTS mobility.transit_taps (
  id SERIAL PRIMARY KEY,
  day_idx INTEGER NOT NULL,
  card_id TEXT NOT NULL,
  bus_id TEXT NOT NULL,
  node_id INTEGER NOT NULL,
  tap_time INTEGER NOT NULL,
  kind TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mobility_taps_day_time ON mobility.transit_taps (day_idx, tap_time);

CREATE TABLE IF NOT EXISTS mobility.ride_orders (
  id TEXT PRIMARY KEY,
  day_idx INTEGER NOT NULL,
  passenger_id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  request_time INTEGER NOT NULL,
  pickup_time INTEGER NOT NULL,
  arrive_time INTEGER NOT NULL,
  from_x DOUBLE PRECISION NOT NULL,
  from_y DOUBLE PRECISION NOT NULL,
  to_x DOUBLE PRECISION NOT NULL,
  to_y DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mobility_orders_day_time ON mobility.ride_orders (day_idx, request_time);

-- 4. iot (IoT platform)
CREATE TABLE IF NOT EXISTS iot.devices (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  building_id INTEGER,
  mount_zh TEXT NOT NULL,
  mount_en TEXT NOT NULL,
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS iot.env_readings (
  device_id TEXT NOT NULL,
  sim_time INTEGER NOT NULL,
  temp_c DOUBLE PRECISION,
  humidity INTEGER,
  fault_kind TEXT,
  PRIMARY KEY (device_id, sim_time)
);
CREATE INDEX IF NOT EXISTS idx_iot_env_lookup ON iot.env_readings (device_id, sim_time);

CREATE TABLE IF NOT EXISTS iot.footfall_hourly (
  shop_id INTEGER NOT NULL,
  building_id INTEGER NOT NULL,
  day_idx INTEGER NOT NULL,
  hour_idx INTEGER NOT NULL,
  visitors INTEGER NOT NULL,
  PRIMARY KEY (shop_id, day_idx, hour_idx)
);

-- 5. weather (Weather observations)
CREATE TABLE IF NOT EXISTS weather.observations (
  sim_time INTEGER PRIMARY KEY,
  day_idx INTEGER NOT NULL,
  temperature DOUBLE PRECISION NOT NULL,
  humidity INTEGER NOT NULL,
  precipitation DOUBLE PRECISION NOT NULL,
  visibility INTEGER NOT NULL,
  wind DOUBLE PRECISION NOT NULL,
  condition_zh TEXT NOT NULL,
  condition_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_weather_day ON weather.observations (day_idx, sim_time);

-- 6. commerce (Merchant system)
CREATE TABLE IF NOT EXISTS commerce.shops (
  id INTEGER PRIMARY KEY,
  building_id INTEGER NOT NULL,
  sensor_id TEXT NOT NULL,
  name_zh TEXT NOT NULL,
  name_en TEXT NOT NULL,
  category_zh TEXT NOT NULL,
  category_en TEXT NOT NULL,
  open_sec INTEGER NOT NULL,
  close_sec INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS commerce.member_purchases (
  id SERIAL PRIMARY KEY,
  day_idx INTEGER NOT NULL,
  member_id TEXT NOT NULL,
  shop_id INTEGER NOT NULL,
  building_id INTEGER NOT NULL,
  purchase_time INTEGER NOT NULL,
  amount INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_commerce_purchases_day_time ON commerce.member_purchases (day_idx, purchase_time);

-- 7. hr (Companies & access control)
CREATE TABLE IF NOT EXISTS hr.companies (
  id INTEGER PRIMARY KEY,
  name_zh TEXT NOT NULL,
  name_en TEXT NOT NULL,
  building_id INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS hr.employment (
  person_id TEXT PRIMARY KEY,
  company_id INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS hr.work_sessions (
  id SERIAL PRIMARY KEY,
  day_idx INTEGER NOT NULL,
  person_id TEXT NOT NULL,
  company_id INTEGER NOT NULL,
  start_time INTEGER NOT NULL,
  end_time INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hr_sessions_day ON hr.work_sessions (day_idx, company_id, start_time, end_time);

CREATE TABLE IF NOT EXISTS hr.parking_permits (
  person_id TEXT PRIMARY KEY,
  company_id INTEGER NOT NULL,
  plate_zh TEXT NOT NULL,
  vehicle_id TEXT NOT NULL
);

-- 8. community (Community app)
CREATE TABLE IF NOT EXISTS community.residents (
  id TEXT PRIMARY KEY,
  name_zh TEXT,
  name_en TEXT,
  role_zh TEXT,
  role_en TEXT,
  home_building_id INTEGER,
  is_persona BOOLEAN NOT NULL DEFAULT FALSE,
  card_id TEXT NOT NULL,
  member_id TEXT
);

CREATE TABLE IF NOT EXISTS community.events (
  id INTEGER PRIMARY KEY,
  title_zh TEXT NOT NULL,
  title_en TEXT NOT NULL,
  venue_kind TEXT NOT NULL,
  venue_id INTEGER NOT NULL,
  start_time INTEGER NOT NULL,
  end_time INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS community.event_attendance (
  event_id INTEGER NOT NULL,
  person_id TEXT NOT NULL,
  PRIMARY KEY (event_id, person_id)
);

-- 9. ops (Operational kinetic state, indexed time-series, proposals, Wiki notes)
CREATE TABLE IF NOT EXISTS ops.emergency_vehicles (
  id TEXT PRIMARY KEY,
  callsign TEXT NOT NULL,
  plate_zh TEXT NOT NULL,
  plate_en TEXT NOT NULL,
  home_building_id INTEGER NOT NULL,
  assigned_road_id INTEGER NOT NULL,
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'standby',
  eta_minutes DOUBLE PRECISION NOT NULL DEFAULT 6.8,
  corridor_roads_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS ops.drainage_pumps (
  id TEXT PRIMARY KEY,
  name_zh TEXT NOT NULL,
  name_en TEXT NOT NULL,
  target_road_id INTEGER NOT NULL,
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'standby',
  power_pct INTEGER NOT NULL DEFAULT 25,
  max_power_pct INTEGER NOT NULL DEFAULT 100,
  grid_headroom_ok BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS ops.entity_observations_ts (
  entity_id TEXT NOT NULL,
  metric TEXT NOT NULL,
  unit TEXT NOT NULL,
  sim_time INTEGER NOT NULL,
  value DOUBLE PRECISION NOT NULL,
  threshold DOUBLE PRECISION,
  PRIMARY KEY (entity_id, metric, sim_time)
);
CREATE INDEX IF NOT EXISTS idx_entity_obs_lookup ON ops.entity_observations_ts (entity_id, metric, sim_time);

CREATE TABLE IF NOT EXISTS ops.action_proposals (
  proposal_id TEXT PRIMARY KEY,
  tool_id TEXT NOT NULL,
  canonical_args_json TEXT NOT NULL,
  sim_time INTEGER NOT NULL,
  semantic_version TEXT NOT NULL,
  state_revision INTEGER NOT NULL,
  status TEXT NOT NULL,
  dry_run_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  consumed_at TEXT
);

CREATE TABLE IF NOT EXISTS ops.entity_notes (
  note_id TEXT PRIMARY KEY,
  entity_key TEXT NOT NULL,
  author_type TEXT NOT NULL,
  author_label TEXT NOT NULL,
  sim_time INTEGER NOT NULL,
  semantic_version TEXT NOT NULL,
  audit_id TEXT,
  status TEXT NOT NULL,
  title_zh TEXT NOT NULL,
  title_en TEXT NOT NULL,
  body_zh TEXT NOT NULL,
  body_en TEXT NOT NULL,
  delta_summary_zh TEXT NOT NULL DEFAULT '',
  delta_summary_en TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_entity_notes_key ON ops.entity_notes (entity_key, created_at);

-- 10. audit (PROV-O hash chain & semantic version governance)
CREATE TABLE IF NOT EXISTS audit.prov_operations (
  seq_id INTEGER PRIMARY KEY,
  op_id TEXT UNIQUE NOT NULL,
  action_type TEXT NOT NULL,
  actor TEXT NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL,
  sim_time INTEGER NOT NULL,
  semantic_version TEXT NOT NULL,
  target_entity TEXT NOT NULL,
  request_payload_json TEXT NOT NULL,
  before_state_json TEXT NOT NULL,
  after_state_json TEXT NOT NULL,
  shacl_conforms BOOLEAN NOT NULL,
  shacl_report_json TEXT NOT NULL,
  executed_sql TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit.semantic_versions (
  version TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  active BOOLEAN NOT NULL,
  ontology_sha256 TEXT NOT NULL,
  mapping_sha256 TEXT NOT NULL,
  evolved_at TEXT
);

CREATE TABLE IF NOT EXISTS audit.runtime_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export const CITY_V11_HYDRO_EXT_DDL_SQL = `
CREATE SCHEMA IF NOT EXISTS hydro_ext;

CREATE TABLE IF NOT EXISTS hydro_ext.flood_sensors (
  id TEXT PRIMARY KEY,
  name_zh TEXT NOT NULL,
  name_en TEXT NOT NULL,
  road_id INTEGER NOT NULL,
  building_id INTEGER NOT NULL,
  linked_pump_id TEXT NOT NULL,
  x DOUBLE PRECISION NOT NULL,
  y DOUBLE PRECISION NOT NULL,
  alert_threshold_cm DOUBLE PRECISION NOT NULL,
  latest_depth_cm DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'online',
  updated_sim_time INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS hydro_ext.flood_readings (
  sensor_id TEXT NOT NULL REFERENCES hydro_ext.flood_sensors(id),
  sim_time INTEGER NOT NULL,
  depth_cm DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (sensor_id, sim_time)
);
CREATE INDEX IF NOT EXISTS idx_flood_readings_lookup ON hydro_ext.flood_readings (sensor_id, sim_time);
`;
