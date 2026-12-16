import {graphDDL} from './cityGraphSchema';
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
  depression_m REAL NOT NULL DEFAULT 0,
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
-- Calibrated spare capacity per second of green for each 30-minute window.
CREATE TABLE IF NOT EXISTS traffic.departure_corridors (
  company_slug TEXT PRIMARY KEY,
  road_id INTEGER NOT NULL REFERENCES gis.roads,
  intersection_id INTEGER NOT NULL REFERENCES gis.intersections,
  exits_per_green_second REAL NOT NULL CHECK (exits_per_green_second > 0),
  peak_green_sec INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS iot.devices (
  status TEXT NOT NULL DEFAULT 'online',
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
-- Includes non-resident regulars and pseudonymous pass holders.
CREATE TABLE IF NOT EXISTS community.people (
  id TEXT PRIMARY KEY,
  name_zh TEXT, name_en TEXT,
  role_zh TEXT, role_en TEXT
);
CREATE TABLE IF NOT EXISTS commerce.shops (
  slug TEXT UNIQUE NOT NULL,
  owner_id TEXT NOT NULL REFERENCES community.people,
  staff_id TEXT NOT NULL REFERENCES community.people,
  id INTEGER PRIMARY KEY,
  building_id INTEGER NOT NULL,
  sensor_id TEXT NOT NULL UNIQUE REFERENCES iot.devices,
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
  slug TEXT UNIQUE NOT NULL,
  id INTEGER PRIMARY KEY,
  name_zh TEXT NOT NULL,
  name_en TEXT NOT NULL,
  building_id INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS hr.employment (
  person_id TEXT PRIMARY KEY REFERENCES community.people,
  company_id INTEGER NOT NULL REFERENCES hr.companies
);

CREATE TABLE IF NOT EXISTS hr.work_sessions (
  id SERIAL PRIMARY KEY,
  day_idx INTEGER NOT NULL,
  person_id TEXT NOT NULL REFERENCES hr.employment,
  company_id INTEGER NOT NULL REFERENCES hr.companies,
  start_time DOUBLE PRECISION NOT NULL,
  end_time DOUBLE PRECISION NOT NULL,
  UNIQUE(day_idx, person_id, start_time)
);
CREATE OR REPLACE VIEW hr.access_events AS
  SELECT 'A-' || id || '-in' AS event_id, day_idx, person_id, company_id, start_time AS sim_time, 'in' AS kind FROM hr.work_sessions
  UNION ALL SELECT 'A-' || id || '-out', day_idx, person_id, company_id, end_time, 'out' FROM hr.work_sessions;
CREATE INDEX IF NOT EXISTS idx_hr_sessions_day ON hr.work_sessions (day_idx, company_id, start_time, end_time);

-- A single interval per realized visit. Instantaneous taps have end_time = sim_time.
CREATE TABLE IF NOT EXISTS mobility.visits (
  visit_id TEXT PRIMARY KEY,
  day_idx INTEGER NOT NULL,
  person_id TEXT NOT NULL REFERENCES community.people,
  venue_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  sim_time DOUBLE PRECISION NOT NULL,
  end_time DOUBLE PRECISION NOT NULL,
  shop_id INTEGER REFERENCES commerce.shops,
  CHECK (end_time >= sim_time)
);
CREATE INDEX IF NOT EXISTS idx_visits_venue ON mobility.visits (day_idx, venue_key, sim_time);
CREATE INDEX IF NOT EXISTS idx_visits_person ON mobility.visits (person_id, day_idx, sim_time);
CREATE INDEX IF NOT EXISTS idx_visits_shop ON mobility.visits (day_idx, shop_id, sim_time) WHERE shop_id IS NOT NULL;
CREATE OR REPLACE VIEW iot.footfall_events AS
  SELECT visit_id, sensor_id, shop_id AS venue_id, building_id, day_idx, person_id,
         sim_time, floor(sim_time / 60)::int AS sim_minute, end_time
  FROM mobility.visits v JOIN commerce.shops s ON s.id = v.shop_id WHERE v.kind IN ('shop', 'event');
CREATE OR REPLACE VIEW iot.footfall_hourly AS
  SELECT venue_id AS shop_id, building_id, day_idx, floor(sim_time / 3600)::int % 24 AS hour_idx,
         count(*)::int AS visitors FROM iot.footfall_events GROUP BY 1,2,3,4;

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

CREATE TABLE IF NOT EXISTS weather.stations (
  id TEXT PRIMARY KEY, name_zh TEXT NOT NULL, name_en TEXT NOT NULL,
  x REAL NOT NULL, y REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS gis.park_context (
  slug TEXT PRIMARY KEY, park_id INTEGER UNIQUE REFERENCES gis.parks,
  station_id INTEGER NOT NULL REFERENCES gis.stations,
  weather_id TEXT NOT NULL REFERENCES weather.stations,
  pump_id TEXT NOT NULL REFERENCES ops.drainage_pumps
);

CREATE TABLE IF NOT EXISTS gis.water_bodies (
  id TEXT PRIMARY KEY, park_slug TEXT NOT NULL REFERENCES gis.park_context,
  name_zh TEXT NOT NULL, name_en TEXT NOT NULL, area_m2 INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS gis.plantings (
  kind TEXT CHECK (kind IN ('tree', 'shrub')), id INTEGER,
  x REAL NOT NULL, y REAL NOT NULL,
  species_zh TEXT NOT NULL, species_en TEXT NOT NULL, role_zh TEXT NOT NULL, role_en TEXT NOT NULL,
  dbh_cm INTEGER NOT NULL, height_m REAL NOT NULL, radius_m REAL NOT NULL, planted INTEGER NOT NULL,
  healthy BOOLEAN NOT NULL, drip BOOLEAN NOT NULL,
  road_id INTEGER REFERENCES gis.roads, park_slug TEXT REFERENCES gis.park_context,
  weather_id TEXT NOT NULL REFERENCES weather.stations, sensor_id TEXT NOT NULL REFERENCES iot.devices,
  PRIMARY KEY (kind, id), CHECK ((road_id IS NULL) <> (park_slug IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_plantings_road ON gis.plantings (road_id);

CREATE TABLE IF NOT EXISTS gis.street_lights (
  id INTEGER PRIMARY KEY, x REAL NOT NULL, y REAL NOT NULL,
  road_id INTEGER NOT NULL REFERENCES gis.roads, sensor_id TEXT NOT NULL REFERENCES iot.devices,
  rated_watts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS iot.lamp_schedule (
  second_of_day INTEGER PRIMARY KEY, brightness_pct INTEGER NOT NULL CHECK (brightness_pct BETWEEN 0 AND 100)
);
CREATE OR REPLACE VIEW iot.lamp_readings AS
  SELECT l.id AS lamp_id, s.second_of_day, s.brightness_pct,
    l.rated_watts * s.brightness_pct / 100.0 AS power_w
  FROM gis.street_lights l CROSS JOIN iot.lamp_schedule s;

CREATE TABLE IF NOT EXISTS gis.bus_stops (
  id INTEGER PRIMARY KEY REFERENCES gis.intersections, x REAL NOT NULL, y REAL NOT NULL
);

-- Bilingual titles used by search, dossiers and both ends of Wiki links.
CREATE OR REPLACE VIEW gis.urban_index AS
  SELECT kind || ':' || id AS key, species_zh || ' · ' || role_zh || ' ' || id AS zh,
    species_en || ' · ' || role_en || ' ' || id AS en,
    CASE WHEN kind = 'tree' THEN ':UrbanTree' ELSE ':UrbanShrub' END AS cls
    FROM gis.plantings
  UNION ALL SELECT 'lamp:' || id, '智慧路灯 ' || id, 'Smart streetlamp ' || id, ':StreetLight' FROM gis.street_lights
  UNION ALL SELECT 'park:' || c.slug, p.name_zh, p.name_en, ':Park' FROM gis.parks p JOIN gis.park_context c ON p.id = c.park_id
  UNION ALL SELECT 'lake:' || id, name_zh, name_en, ':WaterBody' FROM gis.water_bodies
  UNION ALL SELECT 'station:' || id, name_zh, name_en, ':Station' FROM gis.stations
  UNION ALL SELECT 'weather:' || id, name_zh || ' ' || id, name_en || ' ' || id, ':WeatherStation' FROM weather.stations
  UNION ALL SELECT 'stop:' || id, '公交站 ' || id, 'Bus stop ' || id, ':BusStop' FROM gis.bus_stops;
-- Edges are derived from foreign keys so reverse lookups cannot go stale.
CREATE OR REPLACE VIEW gis.urban_links AS
  WITH sites AS (
    SELECT 'park:' || slug AS key, station_id, weather_id, pump_id FROM gis.park_context
    UNION ALL SELECT 'lake:' || w.id, c.station_id, c.weather_id, c.pump_id
      FROM gis.water_bodies w JOIN gis.park_context c ON c.slug = w.park_slug
  )
  SELECT kind || ':' || id AS src, COALESCE('edge:' || road_id, 'park:' || park_slug) AS dst FROM gis.plantings
  UNION ALL SELECT kind || ':' || id, 'sensor:' || sensor_id FROM gis.plantings
  UNION ALL SELECT kind || ':' || id, 'weather:' || weather_id FROM gis.plantings
  UNION ALL SELECT 'lamp:' || id, 'edge:' || road_id FROM gis.street_lights
  UNION ALL SELECT 'lamp:' || id, 'sensor:' || sensor_id FROM gis.street_lights
  UNION ALL SELECT 'stop:' || id, 'node:' || id FROM gis.bus_stops
  UNION ALL SELECT 'lake:' || id, 'park:' || park_slug FROM gis.water_bodies
  UNION ALL SELECT 'lake:' || w.id, p.kind || ':' || p.id FROM gis.water_bodies w
    JOIN gis.park_context c ON w.park_slug = c.slug JOIN gis.parks g ON g.id = c.park_id
    JOIN gis.plantings p ON p.park_slug = c.slug
    WHERE ((p.x - g.lake_x) / 90)^2 + ((p.y - g.lake_y) / 75)^2 < 1
  UNION ALL SELECT key, 'station:' || station_id FROM sites
  UNION ALL SELECT key, 'weather:' || weather_id FROM sites
  UNION ALL SELECT key, 'pump:' || pump_id FROM sites;

CREATE TABLE IF NOT EXISTS audit.runtime_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Read-only mobility projections use the same identities and timed vehicle
-- intervals as the Wiki. One trip here means one person's ride, including drivers.
CREATE OR REPLACE VIEW mobility.people AS SELECT * FROM community.people;
CREATE OR REPLACE VIEW mobility.vehicles AS SELECT * FROM traffic.vehicles;
CREATE OR REPLACE VIEW mobility.trips AS
  SELECT visit_id AS id, day_idx, person_id, split_part(venue_key, ':', 2) AS vehicle_id,
    kind, sim_time AS start_time, end_time
  FROM mobility.visits WHERE venue_key LIKE 'vehicle:%';

-- The chat SQL tool runs as a non-owner without access to proposal/audit payloads.
CREATE ROLE city_public_reader NOLOGIN;
CREATE ROLE city_detail_reader NOLOGIN;
GRANT city_public_reader TO city_detail_reader;
GRANT USAGE ON SCHEMA gis, traffic, iot, weather, commerce, hr, ops, audit TO city_public_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA gis, weather TO city_public_reader;
GRANT SELECT ON iot.env_readings, iot.devices, iot.footfall_hourly, iot.lamp_schedule, iot.lamp_readings,
  traffic.signal_phases, hr.companies, ops.drainage_pumps, ops.emergency_vehicles, ops.entity_observations_ts,
  audit.runtime_meta, audit.semantic_versions TO city_public_reader;
GRANT USAGE ON SCHEMA community, mobility TO city_detail_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA community, mobility, commerce, hr, traffic, iot TO city_detail_reader;
${graphDDL}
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
GRANT USAGE ON SCHEMA hydro_ext TO city_public_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA hydro_ext TO city_public_reader;
`;
