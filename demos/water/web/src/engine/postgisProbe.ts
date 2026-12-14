/**
 * Browser & Node PGlite + `@electric-sql/pglite-postgis` spatial engine probe and loader.
 *
 * Loads the authentic multi-schema `demo-water` PostGIS DDL (`gis`, `hydraulic`, `ops`,
 * `audit`, and `v1.1` `hydro.stormwater_drain_nodes` with both SRID 4326 and SRID 3857
 * geometries + GIST spatial indexes), seeds deterministic city GIS & hydraulic telemetry,
 * and executes all 5 verbatim Ontop-rewritten PostGIS SQL queries (`executedSql === ontopSql`).
 */

import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import {
  COMPILED_QUERY_BY_ID,
  COMPILED_WATER_QUERIES,
  detectPostgisFunctions,
  projectOntopRow,
  type CompiledWaterQuery,
} from './compiledQueries';
import {
  runWaterHydraulicSimulation,
  type WaterHydraulicSimResult,
} from './waterHydraulic';

/** Exact East China Urban Lifeline projection constants from `demos/water/backend/config.py`. */
export const SPATIAL_ORIGIN = {
  ORIGIN_LON: 120.15,
  ORIGIN_LAT: 30.25,
  CITY_CENTER_X: 660.0,
  CITY_CENTER_Y: 520.0,
  METERS_PER_DEG_LAT: 111320.0,
} as const;

const METERS_PER_DEG_LON =
  SPATIAL_ORIGIN.METERS_PER_DEG_LAT * Math.cos((SPATIAL_ORIGIN.ORIGIN_LAT * Math.PI) / 180);

function roundFixed(val: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(val * factor) / factor;
}

export function cityToWgs84(cityX: number, cityY: number): readonly [number, number] {
  const lon = SPATIAL_ORIGIN.ORIGIN_LON + (cityX - SPATIAL_ORIGIN.CITY_CENTER_X) / METERS_PER_DEG_LON;
  const lat =
    SPATIAL_ORIGIN.ORIGIN_LAT + (cityY - SPATIAL_ORIGIN.CITY_CENTER_Y) / SPATIAL_ORIGIN.METERS_PER_DEG_LAT;
  return [roundFixed(lon, 7), roundFixed(lat, 7)] as const;
}

export function wntrToCity(wntrX: number, wntrY: number): readonly [number, number] {
  return [roundFixed((wntrX - 10.0) * 18.0 + 120.0, 2), roundFixed((wntrY - 10.0) * 12.0 + 100.0, 2)] as const;
}

export function rectWkt4326(minX: number, minY: number, maxX: number, maxY: number): string {
  const p1 = cityToWgs84(minX, minY);
  const p2 = cityToWgs84(maxX, minY);
  const p3 = cityToWgs84(maxX, maxY);
  const p4 = cityToWgs84(minX, maxY);
  return `POLYGON((${p1[0]} ${p1[1]}, ${p2[0]} ${p2[1]}, ${p3[0]} ${p3[1]}, ${p4[0]} ${p4[1]}, ${p1[0]} ${p1[1]}))`;
}

/**
 * Full multi-schema PostGIS DDL faithful to `demos/water/db/init.sql` (excluding Docker-only
 * `CREATE ROLE`/`GRANT` statements since PGlite runs single-user embedded PostgreSQL) plus
 * `v1.1` `hydro.stormwater_drain_nodes` from `demos/water/backend/evolution.py`.
 */
export const WATER_POSTGIS_SCHEMA_SQL = `
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE SCHEMA IF NOT EXISTS gis;
CREATE SCHEMA IF NOT EXISTS hydraulic;
CREATE SCHEMA IF NOT EXISTS ops;
CREATE SCHEMA IF NOT EXISTS audit;
CREATE SCHEMA IF NOT EXISTS hydro;

CREATE TABLE IF NOT EXISTS gis.service_zones (
    zone_id       TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    district_type TEXT NOT NULL,
    geom          geometry(Polygon, 4326) NOT NULL,
    geom_3857     geometry(Polygon, 3857) NOT NULL
);

CREATE TABLE IF NOT EXISTS gis.water_nodes (
    node_id     TEXT PRIMARY KEY,
    wntr_id     TEXT UNIQUE NOT NULL,
    name        TEXT NOT NULL,
    node_type   TEXT NOT NULL CHECK (node_type IN ('junction', 'reservoir', 'tank')),
    elevation_m DOUBLE PRECISION NOT NULL,
    zone_id     TEXT NOT NULL REFERENCES gis.service_zones(zone_id),
    city_x      DOUBLE PRECISION NOT NULL,
    city_y      DOUBLE PRECISION NOT NULL,
    geom        geometry(Point, 4326) NOT NULL,
    geom_3857   geometry(Point, 3857) NOT NULL
);

CREATE TABLE IF NOT EXISTS gis.water_pipes (
    pipe_id      TEXT PRIMARY KEY,
    wntr_id      TEXT UNIQUE NOT NULL,
    name         TEXT NOT NULL,
    from_node_id TEXT NOT NULL REFERENCES gis.water_nodes(node_id),
    to_node_id   TEXT NOT NULL REFERENCES gis.water_nodes(node_id),
    diameter_mm  DOUBLE PRECISION NOT NULL,
    length_m     DOUBLE PRECISION NOT NULL,
    material     TEXT NOT NULL,
    pipe_class   TEXT NOT NULL CHECK (pipe_class IN ('trunk', 'distribution', 'bypass')),
    status       TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED', 'BURST')),
    row_version  INTEGER NOT NULL DEFAULT 1,
    geom         geometry(LineString, 4326) NOT NULL,
    geom_3857    geometry(LineString, 3857) NOT NULL
);

CREATE TABLE IF NOT EXISTS gis.valves (
    valve_id    TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    pipe_id     TEXT NOT NULL REFERENCES gis.water_pipes(pipe_id),
    valve_role  TEXT NOT NULL CHECK (valve_role IN ('trunk_main', 'isolation', 'bypass')),
    status      TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    crew_team   TEXT NOT NULL,
    zone_id     TEXT NOT NULL REFERENCES gis.service_zones(zone_id),
    city_x      DOUBLE PRECISION NOT NULL,
    city_y      DOUBLE PRECISION NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1,
    geom        geometry(Point, 4326) NOT NULL,
    geom_3857   geometry(Point, 3857) NOT NULL
);

CREATE TABLE IF NOT EXISTS gis.pumps (
    pump_id          TEXT PRIMARY KEY,
    wntr_id          TEXT UNIQUE NOT NULL,
    name             TEXT NOT NULL,
    from_node_id     TEXT NOT NULL REFERENCES gis.water_nodes(node_id),
    to_node_id       TEXT NOT NULL REFERENCES gis.water_nodes(node_id),
    status           TEXT NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING', 'BOOSTED', 'STOPPED')),
    speed_multiplier DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    max_speed        DOUBLE PRECISION NOT NULL DEFAULT 1.35,
    city_x           DOUBLE PRECISION NOT NULL,
    city_y           DOUBLE PRECISION NOT NULL,
    row_version      INTEGER NOT NULL DEFAULT 1,
    geom             geometry(Point, 4326) NOT NULL,
    geom_3857        geometry(Point, 3857) NOT NULL
);

CREATE TABLE IF NOT EXISTS gis.sensitive_facilities (
    facility_id       TEXT PRIMARY KEY,
    name              TEXT NOT NULL,
    facility_type     TEXT NOT NULL CHECK (facility_type IN ('hospital', 'school', 'fire_hydrant', 'residential', 'water_plant')),
    is_critical       BOOLEAN NOT NULL DEFAULT FALSE,
    min_pressure_m    DOUBLE PRECISION NOT NULL DEFAULT 15.0,
    height_m          DOUBLE PRECISION NOT NULL DEFAULT 18.0,
    population        INTEGER NOT NULL DEFAULT 200,
    served_by_node_id TEXT NOT NULL REFERENCES gis.water_nodes(node_id),
    zone_id           TEXT NOT NULL REFERENCES gis.service_zones(zone_id),
    city_x            DOUBLE PRECISION NOT NULL,
    city_y            DOUBLE PRECISION NOT NULL,
    width_m           DOUBLE PRECISION NOT NULL DEFAULT 42.0,
    depth_m           DOUBLE PRECISION NOT NULL DEFAULT 32.0,
    geom              geometry(Point, 4326) NOT NULL,
    geom_3857         geometry(Point, 3857) NOT NULL,
    footprint         geometry(Polygon, 4326) NOT NULL,
    footprint_3857    geometry(Polygon, 3857) NOT NULL
);

CREATE TABLE IF NOT EXISTS hydraulic.node_telemetry (
    node_id             TEXT PRIMARY KEY REFERENCES gis.water_nodes(node_id),
    pressure_m          DOUBLE PRECISION NOT NULL,
    head_m              DOUBLE PRECISION NOT NULL,
    demand_lps          DOUBLE PRECISION NOT NULL,
    baseline_pressure_m DOUBLE PRECISION NOT NULL,
    pressure_drop_m     DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    alert_level         TEXT NOT NULL DEFAULT 'NORMAL' CHECK (alert_level IN ('NORMAL', 'LOW_PRESSURE', 'CRITICAL')),
    sim_scenario        TEXT NOT NULL DEFAULT 'baseline',
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hydraulic.pipe_telemetry (
    pipe_id              TEXT PRIMARY KEY REFERENCES gis.water_pipes(pipe_id),
    flow_lps             DOUBLE PRECISION NOT NULL,
    velocity_ms          DOUBLE PRECISION NOT NULL,
    headloss_m           DOUBLE PRECISION NOT NULL,
    pressure_gradient    DOUBLE PRECISION NOT NULL,
    is_low_pressure_risk BOOLEAN NOT NULL DEFAULT FALSE,
    sim_scenario         TEXT NOT NULL DEFAULT 'baseline',
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hydraulic.leak_events (
    leak_id         TEXT PRIMARY KEY,
    pipe_id         TEXT NOT NULL REFERENCES gis.water_pipes(pipe_id),
    near_node_id    TEXT NOT NULL REFERENCES gis.water_nodes(node_id),
    leak_area_m2    DOUBLE PRECISION NOT NULL,
    leak_flow_lps   DOUBLE PRECISION NOT NULL,
    pressure_drop_m DOUBLE PRECISION NOT NULL,
    status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ISOLATED', 'RESOLVED')),
    severity        TEXT NOT NULL DEFAULT 'CRITICAL',
    city_x          DOUBLE PRECISION NOT NULL,
    city_y          DOUBLE PRECISION NOT NULL,
    detected_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    geom            geometry(Point, 4326) NOT NULL,
    geom_3857       geometry(Point, 3857) NOT NULL
);

CREATE TABLE IF NOT EXISTS ops.repair_crews (
    crew_id           TEXT PRIMARY KEY,
    name              TEXT NOT NULL,
    team_code         TEXT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'IDLE' CHECK (status IN ('IDLE', 'DISPATCHED', 'ON_SITE')),
    specialty         TEXT NOT NULL,
    assigned_order_id TEXT,
    city_x            DOUBLE PRECISION NOT NULL,
    city_y            DOUBLE PRECISION NOT NULL,
    row_version       INTEGER NOT NULL DEFAULT 1,
    geom              geometry(Point, 4326) NOT NULL,
    geom_3857         geometry(Point, 3857) NOT NULL
);

CREATE TABLE IF NOT EXISTS ops.work_orders (
    order_id    TEXT PRIMARY KEY,
    order_type  TEXT NOT NULL,
    target_id   TEXT NOT NULL,
    crew_id     TEXT REFERENCES ops.repair_crews(crew_id),
    status      TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'DISPATCHED', 'CANCELLED', 'COMPLETED')),
    summary     TEXT NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit.prov_operations (
    op_id           TEXT PRIMARY KEY,
    seq_no          BIGSERIAL UNIQUE NOT NULL,
    action_type     TEXT NOT NULL,
    actor           TEXT NOT NULL,
    target_entities JSONB NOT NULL,
    before_state    JSONB NOT NULL,
    after_state     JSONB NOT NULL,
    shacl_conforms  BOOLEAN NOT NULL,
    shacl_report    JSONB NOT NULL,
    rolled_back_of  TEXT,
    is_rolled_back  BOOLEAN NOT NULL DEFAULT FALSE,
    prev_hash       TEXT NOT NULL,
    op_hash         TEXT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit.semantic_state (
    id                INTEGER PRIMARY KEY CHECK (id = 1),
    active_version    TEXT NOT NULL,
    candidate_version TEXT,
    approved_version  TEXT,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit.evolution_proposals (
    proposal_id        TEXT PRIMARY KEY,
    target_version     TEXT NOT NULL,
    source_schema      TEXT NOT NULL,
    source_table       TEXT NOT NULL,
    discovered_columns JSONB NOT NULL,
    diff_summary       JSONB NOT NULL,
    status             TEXT NOT NULL,
    validation_report  JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hydro.stormwater_drain_nodes (
    drain_id                TEXT PRIMARY KEY,
    name                    TEXT NOT NULL,
    zone_id                 TEXT NOT NULL REFERENCES gis.service_zones(zone_id),
    water_level_cm          DOUBLE PRECISION NOT NULL,
    flood_risk_threshold_cm DOUBLE PRECISION NOT NULL DEFAULT 120.0,
    drain_status            TEXT NOT NULL,
    rainfall_mm_hr          DOUBLE PRECISION NOT NULL,
    city_x                  DOUBLE PRECISION NOT NULL,
    city_y                  DOUBLE PRECISION NOT NULL,
    geom                    geometry(Point, 4326) NOT NULL,
    geom_3857               geometry(Point, 3857) NOT NULL,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO audit.semantic_state (id, active_version, candidate_version, approved_version)
VALUES (1, 'v1.0', NULL, NULL)
ON CONFLICT (id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_zones_geom ON gis.service_zones USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_zones_geom_3857 ON gis.service_zones USING GIST (geom_3857);
CREATE INDEX IF NOT EXISTS idx_nodes_geom ON gis.water_nodes USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_nodes_geom_3857 ON gis.water_nodes USING GIST (geom_3857);
CREATE INDEX IF NOT EXISTS idx_pipes_geom ON gis.water_pipes USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_pipes_geom_3857 ON gis.water_pipes USING GIST (geom_3857);
CREATE INDEX IF NOT EXISTS idx_valves_geom ON gis.valves USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_valves_geom_3857 ON gis.valves USING GIST (geom_3857);
CREATE INDEX IF NOT EXISTS idx_pumps_geom ON gis.pumps USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_facilities_geom ON gis.sensitive_facilities USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_facilities_geom_3857 ON gis.sensitive_facilities USING GIST (geom_3857);
CREATE INDEX IF NOT EXISTS idx_facilities_fp ON gis.sensitive_facilities USING GIST (footprint);
CREATE INDEX IF NOT EXISTS idx_facilities_fp_3857 ON gis.sensitive_facilities USING GIST (footprint_3857);
CREATE INDEX IF NOT EXISTS idx_leaks_geom ON hydraulic.leak_events USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_leaks_geom_3857 ON hydraulic.leak_events USING GIST (geom_3857);
CREATE INDEX IF NOT EXISTS idx_crews_geom ON ops.repair_crews USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_crews_geom_3857 ON ops.repair_crews USING GIST (geom_3857);
CREATE INDEX IF NOT EXISTS idx_stormwater_geom ON hydro.stormwater_drain_nodes USING GIST (geom);
`;

const SERVICE_ZONES = [
  ['ZONE-NORTH', '城北水厂与科教片区', 'utility_education', 40.0, 640.0, 1280.0, 1100.0],
  ['ZONE-CENTER', '城中核心医疗商业片区', 'medical_commercial', 300.0, 260.0, 960.0, 640.0],
  ['ZONE-EAST', '城东滨河科创片区', 'innovation_residential', 960.0, 260.0, 1280.0, 640.0],
  ['ZONE-SOUTH', '城南安居与消防保障片区', 'residential_fire', 300.0, 20.0, 1020.0, 260.0],
] as const;

const WATER_NODES = [
  ['9', '西郊原水取水库', 'reservoir', 210.0, 'ZONE-NORTH', 10.0, 70.0],
  ['2', '北山高位调蓄水塔', 'tank', 259.08, 'ZONE-NORTH', 50.0, 90.0],
  ['10', '水厂加压出厂节点 J10', 'junction', 216.41, 'ZONE-NORTH', 20.0, 70.0],
  ['11', '城北西路节点 J11', 'junction', 216.41, 'ZONE-NORTH', 30.0, 70.0],
  ['12', '城北中轴节点 J12', 'junction', 213.36, 'ZONE-NORTH', 50.0, 70.0],
  ['13', '城北东湖节点 J13', 'junction', 211.84, 'ZONE-NORTH', 70.0, 70.0],
  ['21', '市医院中心节点 J21', 'junction', 213.36, 'ZONE-CENTER', 30.0, 40.0],
  ['22', '中环广场核心节点 J22', 'junction', 211.84, 'ZONE-CENTER', 50.0, 40.0],
  ['23', '城东科创节点 J23', 'junction', 210.31, 'ZONE-EAST', 70.0, 40.0],
  ['31', '城南消防节点 J31', 'junction', 213.36, 'ZONE-SOUTH', 30.0, 10.0],
  ['32', '南岸社区节点 J32', 'junction', 216.41, 'ZONE-SOUTH', 50.0, 10.0],
] as const;

const WATER_PIPES = [
  ['10', '西线输水主干管 P10', '10', '11', 457.2, 3209.5, '球墨铸铁 DN450', 'trunk'],
  ['110', '水塔调蓄连接管 P110', '2', '12', 457.2, 61.0, '钢管 DN450', 'trunk'],
  ['11', '北环主干西段 P11', '11', '12', 355.6, 1609.3, '球墨铸铁 DN350', 'trunk'],
  ['12', '北环主干东段 P12', '12', '13', 254.0, 1609.3, '球墨铸铁 DN250', 'distribution'],
  ['111', '城西纵贯主干管 P111', '11', '21', 254.0, 1609.3, '球墨铸铁 DN250', 'trunk'],
  ['112', '中轴纵贯主干管 P112', '12', '22', 304.8, 1609.3, '球墨铸铁 DN300', 'trunk'],
  ['113', '城东环网联络管 P113', '13', '23', 203.2, 1609.3, '球墨铸铁 DN200', 'bypass'],
  ['21', '中环核心配水主干 P21', '21', '22', 254.0, 1609.3, '球墨铸铁 DN250', 'trunk'],
  ['22', '东环配水主干 P22', '22', '23', 304.8, 1609.3, '球墨铸铁 DN300', 'distribution'],
  ['121', '城南西线配水管 P121', '21', '31', 203.2, 1609.3, '球墨铸铁 DN200', 'distribution'],
  ['122', '城南东线配水管 P122', '22', '32', 152.4, 1609.3, 'PE100 DN150', 'distribution'],
  ['31', '南环联络配水管 P31', '31', '32', 152.4, 1609.3, 'PE100 DN150', 'bypass'],
] as const;

const VALVE_DEFS = [
  ['V-TRUNK-10', '西线主干总阀 V10', 'P-10', 'trunk_main', '水厂调度一班', 'ZONE-NORTH', 0.5],
  ['V-TRUNK-110', '水塔出流总阀 V110', 'P-110', 'trunk_main', '水厂调度一班', 'ZONE-NORTH', 0.5],
  ['V-TRUNK-111', '城西主干进水总阀 V111', 'P-111', 'trunk_main', '主干管网运维班', 'ZONE-NORTH', 0.35],
  ['V-TRUNK-112', '中轴主干进水总阀 V112', 'P-112', 'trunk_main', '主干管网运维班', 'ZONE-NORTH', 0.35],
  ['V-ISO-21A', '中环主干西侧隔离阀 V21A', 'P-21', 'isolation', '城中阀门精控班', 'ZONE-CENTER', 0.22],
  ['V-ISO-21B', '中环主干东侧隔离阀 V21B', 'P-21', 'isolation', '城中阀门精控班', 'ZONE-CENTER', 0.78],
  ['V-ISO-22', '东环联络隔离阀 V22', 'P-22', 'isolation', '城东阀门运维班', 'ZONE-EAST', 0.5],
  ['V-BYP-113', '城东环网保压旁路阀 V113', 'P-113', 'bypass', '城东阀门运维班', 'ZONE-EAST', 0.5],
  ['V-ISO-121', '城南西线隔离阀 V121', 'P-121', 'isolation', '城南应急运维班', 'ZONE-SOUTH', 0.45],
  ['V-ISO-122', '城南东线隔离阀 V122', 'P-122', 'isolation', '城南应急运维班', 'ZONE-SOUTH', 0.45],
] as const;

const FACILITY_DEFS = [
  ['FAC-HOSP-01', '市中心三甲医院', 'hospital', true, 15.0, 44.0, 3200, 'N-21', 'ZONE-CENTER', 530.0, 520.0, 74.0, 54.0],
  ['FAC-HYD-01', '中环广场消防栓 #01', 'fire_hydrant', true, 15.0, 6.0, 0, 'N-22', 'ZONE-CENTER', 790.0, 495.0, 14.0, 14.0],
  ['FAC-SCH-01', '市实验第一中学', 'school', false, 15.0, 24.0, 2600, 'N-22', 'ZONE-CENTER', 660.0, 325.0, 78.0, 48.0],
  ['FAC-RES-01', '翠湖花园小区', 'residential', false, 15.0, 36.0, 4200, 'N-21', 'ZONE-CENTER', 430.0, 350.0, 66.0, 52.0],
  ['FAC-HYD-02', '城南大道消防栓 #02', 'fire_hydrant', true, 15.0, 6.0, 0, 'N-31', 'ZONE-SOUTH', 500.0, 165.0, 14.0, 14.0],
  ['FAC-RES-02', '南岸安居苑', 'residential', false, 15.0, 34.0, 3800, 'N-32', 'ZONE-SOUTH', 815.0, 155.0, 72.0, 50.0],
  ['FAC-SCH-02', '城东科创小学', 'school', false, 15.0, 22.0, 1500, 'N-23', 'ZONE-EAST', 1110.0, 495.0, 68.0, 46.0],
  ['FAC-HYD-03', '东环园区消防栓 #03', 'fire_hydrant', true, 15.0, 6.0, 0, 'N-23', 'ZONE-EAST', 1145.0, 395.0, 14.0, 14.0],
  ['FAC-HOSP-02', '城北妇幼保健院', 'hospital', true, 15.0, 32.0, 1400, 'N-12', 'ZONE-NORTH', 855.0, 865.0, 64.0, 46.0],
  ['FAC-RES-03', '东湖康养社区', 'residential', false, 15.0, 30.0, 2100, 'N-13', 'ZONE-NORTH', 1155.0, 855.0, 68.0, 52.0],
  ['FAC-RES-04', '文昌雅苑小区', 'residential', false, 15.0, 28.0, 2900, 'N-11', 'ZONE-NORTH', 490.0, 855.0, 66.0, 48.0],
  ['FAC-PLANT-01', '西郊中心净水厂', 'water_plant', true, 15.0, 20.0, 180, 'N-10', 'ZONE-NORTH', 215.0, 820.0, 82.0, 58.0],
] as const;

const CREW_DEFS = [
  ['CREW-01', '城中突击抢修一队', 'T-01', 'IDLE', 'DN300+主干爆管抢修', 610.0, 610.0],
  ['CREW-02', '城南应急保障三队', 'T-03', 'IDLE', '消防与医院保压', 590.0, 180.0],
  ['CREW-03', '城北管网巡检二队', 'T-02', 'IDLE', '主干阀门机电维护', 890.0, 790.0],
  ['CREW-04', '城东综合抢修四队', 'T-04', 'ON_SITE', '常规管网测漏巡检', 1130.0, 560.0],
] as const;

const STORMWATER_DRAIN_SEEDS = [
  ['DRAIN-01', '中环医院北侧雨水井 #01', 'ZONE-CENTER', 136.5, 120.0, 'FLOOD_ALERT', 68.4, 565.0, 505.0],
  ['DRAIN-02', '中环广场低洼排水井 #02', 'ZONE-CENTER', 128.0, 120.0, 'FLOOD_ALERT', 65.2, 710.0, 445.0],
  ['DRAIN-03', '实验中学西门排水井 #03', 'ZONE-CENTER', 94.2, 120.0, 'WARNING', 52.0, 615.0, 345.0],
  ['DRAIN-04', '城南消防大道排水井 #04', 'ZONE-SOUTH', 72.8, 120.0, 'NORMAL', 38.5, 535.0, 210.0],
  ['DRAIN-05', '城东科创河岸排水井 #05', 'ZONE-EAST', 85.4, 120.0, 'WARNING', 44.1, 1060.0, 470.0],
  ['DRAIN-06', '城北妇幼院门前排水井 #06', 'ZONE-NORTH', 58.6, 120.0, 'NORMAL', 29.0, 825.0, 815.0],
] as const;

export interface WaterPostgisDbHandle {
  db: PGlite;
  pgliteInitMs: number;
  postgisExtensionMs: number;
  postgisVersion: string;
}

export interface CompiledQueryRunResult {
  queryId: string;
  version: string;
  executedSql: string;
  ontopSql: string;
  sqlAdapted: boolean;
  postgisFunctions: string[];
  columns: readonly string[];
  rows: Array<Record<string, string | number | boolean | null>>;
  rowCount: number;
  latencyMs: number;
}

export interface PostgisProbeQueryAudit {
  queryId: string;
  version: string;
  postgisFunctions: string[];
  pgliteRowCount: number;
  baselineRowCount: number;
  rowCountMatches: boolean;
  maxNumericDelta: number;
  exactParity: boolean;
  latencyMs: number;
}

export interface PostgisCompatibilityReport {
  ok: boolean;
  pgliteInitMs: number;
  postgisExtensionMs: number;
  seedMs: number;
  postgisVersion: string;
  srid4326And3857Supported: boolean;
  sample3857Wkt: string;
  queries: PostgisProbeQueryAudit[];
  mutationChecks: {
    crewDispatchReducedIdleCount: boolean;
    leakIsolationClearedAffectedFacilities: boolean;
  };
}

/**
 * Create an in-memory PGlite database with `@electric-sql/pglite-postgis` enabled and
 * apply the full multi-schema Water DDL (SRID 4326 + 3857 + GIST indexes).
 */
export async function createWaterPostgisDb(): Promise<WaterPostgisDbHandle> {
  const t0 = performance.now();
  const db = await PGlite.create({
    extensions: { postgis },
  });
  const pgliteInitMs = roundFixed(performance.now() - t0, 2);

  const tExt0 = performance.now();
  await db.exec(WATER_POSTGIS_SCHEMA_SQL);
  const postgisExtensionMs = roundFixed(performance.now() - tExt0, 2);

  const verRes = await db.query<{ v: string }>('SELECT PostGIS_Full_Version() AS v');
  const postgisVersion = verRes.rows[0]?.v ?? 'unknown';

  return {
    db,
    pgliteInitMs,
    postgisExtensionMs,
    postgisVersion,
  };
}

/** Persist a `WaterHydraulicSimResult` into `hydraulic.node_telemetry` and `pipe_telemetry`. */
export async function applyHydraulicResultToPglite(
  db: PGlite,
  simRes: WaterHydraulicSimResult,
): Promise<void> {
  for (const node of Object.values(simRes.nodes)) {
    await db.query(
      `INSERT INTO hydraulic.node_telemetry (
         node_id, pressure_m, head_m, demand_lps,
         baseline_pressure_m, pressure_drop_m, alert_level, sim_scenario, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
       ON CONFLICT (node_id) DO UPDATE SET
         pressure_m = EXCLUDED.pressure_m,
         head_m = EXCLUDED.head_m,
         demand_lps = EXCLUDED.demand_lps,
         baseline_pressure_m = EXCLUDED.baseline_pressure_m,
         pressure_drop_m = EXCLUDED.pressure_drop_m,
         alert_level = EXCLUDED.alert_level,
         sim_scenario = EXCLUDED.sim_scenario,
         updated_at = NOW()`,
      [
        node.node_id,
        node.pressure_m,
        node.head_m,
        node.demand_lps,
        node.baseline_pressure_m,
        node.pressure_drop_m,
        node.alert_level,
        simRes.scenario,
      ],
    );
  }

  for (const pipe of Object.values(simRes.pipes)) {
    await db.query(
      `INSERT INTO hydraulic.pipe_telemetry (
         pipe_id, flow_lps, velocity_ms, headloss_m,
         pressure_gradient, is_low_pressure_risk, sim_scenario, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
       ON CONFLICT (pipe_id) DO UPDATE SET
         flow_lps = EXCLUDED.flow_lps,
         velocity_ms = EXCLUDED.velocity_ms,
         headloss_m = EXCLUDED.headloss_m,
         pressure_gradient = EXCLUDED.pressure_gradient,
         is_low_pressure_risk = EXCLUDED.is_low_pressure_risk,
         sim_scenario = EXCLUDED.sim_scenario,
         updated_at = NOW()`,
      [
        pipe.pipe_id,
        pipe.flow_lps,
        pipe.velocity_ms,
        pipe.headloss_m,
        pipe.pressure_gradient,
        pipe.is_low_pressure_risk,
        simRes.scenario,
      ],
    );
  }
}

/**
 * Seed PGlite + PostGIS with the complete deterministic `demo-water` GIS topology,
 * optional active `P-21` burst computed live via `epanet-js`, and optional `v1.1`
 * stormwater drains in `hydro.stormwater_drain_nodes`.
 */
export async function seedWaterPostgisDb(
  db: PGlite,
  options: { withBurstP21?: boolean; withStormwaterV11?: boolean } = {},
): Promise<WaterHydraulicSimResult> {
  const withBurstP21 = options.withBurstP21 ?? true;
  const withStormwaterV11 = options.withStormwaterV11 ?? true;

  await db.exec(`
    DELETE FROM audit.prov_operations;
    DELETE FROM ops.work_orders;
    DELETE FROM ops.repair_crews;
    DELETE FROM hydraulic.leak_events;
    DELETE FROM hydraulic.pipe_telemetry;
    DELETE FROM hydraulic.node_telemetry;
    DELETE FROM hydro.stormwater_drain_nodes;
    DELETE FROM gis.sensitive_facilities;
    DELETE FROM gis.pumps;
    DELETE FROM gis.valves;
    DELETE FROM gis.water_pipes;
    DELETE FROM gis.water_nodes;
  `);

  // 1. Service Zones
  for (const [zoneId, name, districtType, x1, y1, x2, y2] of SERVICE_ZONES) {
    const wkt = rectWkt4326(x1, y1, x2, y2);
    await db.query(
      `INSERT INTO gis.service_zones (zone_id, name, district_type, geom, geom_3857)
       VALUES ($1, $2, $3, ST_GeomFromText($4, 4326), ST_Transform(ST_GeomFromText($4, 4326), 3857))
       ON CONFLICT (zone_id) DO UPDATE SET
         name = EXCLUDED.name,
         district_type = EXCLUDED.district_type,
         geom = EXCLUDED.geom,
         geom_3857 = EXCLUDED.geom_3857`,
      [zoneId, name, districtType, wkt],
    );
  }

  // 2. Water Nodes
  const nodeXY: Record<string, readonly [number, number]> = {};
  for (const [wntrId, name, nodeType, elev, zoneId, wx, wy] of WATER_NODES) {
    const nodeId = `N-${wntrId}`;
    const [cx, cy] = wntrToCity(wx, wy);
    nodeXY[nodeId] = [cx, cy];
    const [lon, lat] = cityToWgs84(cx, cy);
    await db.query(
      `INSERT INTO gis.water_nodes (
         node_id, wntr_id, name, node_type, elevation_m, zone_id,
         city_x, city_y, geom, geom_3857
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8,
         ST_SetSRID(ST_MakePoint($9, $10), 4326),
         ST_Transform(ST_SetSRID(ST_MakePoint($9, $10), 4326), 3857)
       )`,
      [nodeId, wntrId, name, nodeType, elev, zoneId, cx, cy, lon, lat],
    );
  }

  // 3. Water Pipes
  const pipeEndpoints: Record<string, readonly [readonly [number, number], readonly [number, number]]> = {};
  for (const [wntrId, name, fromWntr, toWntr, diamMm, lenM, material, pipeClass] of WATER_PIPES) {
    const pipeId = `P-${wntrId}`;
    const fromId = `N-${fromWntr}`;
    const toId = `N-${toWntr}`;
    const p1 = nodeXY[fromId];
    const p2 = nodeXY[toId];
    pipeEndpoints[pipeId] = [p1, p2];
    const [lon1, lat1] = cityToWgs84(p1[0], p1[1]);
    const [lon2, lat2] = cityToWgs84(p2[0], p2[1]);
    const lineWkt = `LINESTRING(${lon1} ${lat1}, ${lon2} ${lat2})`;
    const status = withBurstP21 && pipeId === 'P-21' ? 'BURST' : 'OPEN';
    await db.query(
      `INSERT INTO gis.water_pipes (
         pipe_id, wntr_id, name, from_node_id, to_node_id,
         diameter_mm, length_m, material, pipe_class, status, geom, geom_3857
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
         ST_GeomFromText($11, 4326),
         ST_Transform(ST_GeomFromText($11, 4326), 3857)
       )`,
      [pipeId, wntrId, name, fromId, toId, diamMm, lenM, material, pipeClass, status, lineWkt],
    );
  }

  // 4. Valves
  for (const [valveId, name, pipeId, role, crewTeam, zoneId, frac] of VALVE_DEFS) {
    const [[x1, y1], [x2, y2]] = pipeEndpoints[pipeId];
    const vx = roundFixed(x1 + (x2 - x1) * frac, 2);
    const vy = roundFixed(y1 + (y2 - y1) * frac, 2);
    const [lon, lat] = cityToWgs84(vx, vy);
    await db.query(
      `INSERT INTO gis.valves (
         valve_id, name, pipe_id, valve_role, status, crew_team,
         zone_id, city_x, city_y, geom, geom_3857
       )
       VALUES (
         $1, $2, $3, $4, 'OPEN', $5, $6, $7, $8,
         ST_SetSRID(ST_MakePoint($9, $10), 4326),
         ST_Transform(ST_SetSRID(ST_MakePoint($9, $10), 4326), 3857)
       )`,
      [valveId, name, pipeId, role, crewTeam, zoneId, vx, vy, lon, lat],
    );
  }

  // 5. Booster Pump
  const pStart = nodeXY['N-9'];
  const pEnd = nodeXY['N-10'];
  const px = roundFixed((pStart[0] + pEnd[0]) * 0.5, 2);
  const py = roundFixed((pStart[1] + pEnd[1]) * 0.5, 2);
  const [plon, plat] = cityToWgs84(px, py);
  await db.query(
    `INSERT INTO gis.pumps (
       pump_id, wntr_id, name, from_node_id, to_node_id,
       status, speed_multiplier, max_speed, city_x, city_y, geom, geom_3857
     )
     VALUES (
       'PUMP-9', '9', '西郊加压主泵站 #1', 'N-9', 'N-10',
       'RUNNING', 1.0, 1.35, $1, $2,
       ST_SetSRID(ST_MakePoint($3, $4), 4326),
       ST_Transform(ST_SetSRID(ST_MakePoint($3, $4), 4326), 3857)
     )`,
    [px, py, plon, plat],
  );

  // 6. Sensitive Surface Facilities (Point + Polygon footprint in 4326 & 3857)
  for (const [
    fid,
    fname,
    ftype,
    isCrit,
    minP,
    heightM,
    pop,
    nodeId,
    zoneId,
    fx,
    fy,
    fw,
    fd,
  ] of FACILITY_DEFS) {
    const [lon, lat] = cityToWgs84(fx, fy);
    const fpWkt = rectWkt4326(fx - fw / 2, fy - fd / 2, fx + fw / 2, fy + fd / 2);
    await db.query(
      `INSERT INTO gis.sensitive_facilities (
         facility_id, name, facility_type, is_critical, min_pressure_m,
         height_m, population, served_by_node_id, zone_id,
         city_x, city_y, width_m, depth_m,
         geom, geom_3857, footprint, footprint_3857
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
         ST_SetSRID(ST_MakePoint($14, $15), 4326),
         ST_Transform(ST_SetSRID(ST_MakePoint($14, $15), 4326), 3857),
         ST_GeomFromText($16, 4326),
         ST_Transform(ST_GeomFromText($16, 4326), 3857)
       )`,
      [fid, fname, ftype, isCrit, minP, heightM, pop, nodeId, zoneId, fx, fy, fw, fd, lon, lat, fpWkt],
    );
  }

  // 7. Repair Crews
  for (const [cid, cname, tcode, status, spec, cx, cy] of CREW_DEFS) {
    const [lon, lat] = cityToWgs84(cx, cy);
    await db.query(
      `INSERT INTO ops.repair_crews (
         crew_id, name, team_code, status, specialty,
         city_x, city_y, geom, geom_3857
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         ST_SetSRID(ST_MakePoint($8, $9), 4326),
         ST_Transform(ST_SetSRID(ST_MakePoint($8, $9), 4326), 3857)
       )`,
      [cid, cname, tcode, status, spec, cx, cy, lon, lat],
    );
  }

  // 8. Real epanet-js Hydraulic Simulation + optional P-21 burst leak event
  const simRes = await runWaterHydraulicSimulation(
    withBurstP21
      ? { burstPipeId: 'P-21', leakEmitter: 0.04, pumpSpeed: 1.0, scenario: 'burst_P-21' }
      : { burstPipeId: null, pumpSpeed: 1.0, scenario: 'baseline' },
  );
  await applyHydraulicResultToPglite(db, simRes);

  if (withBurstP21) {
    const [[x1, y1], [x2, y2]] = pipeEndpoints['P-21'];
    const mx = roundFixed((x1 + x2) * 0.5, 2);
    const my = roundFixed((y1 + y2) * 0.5, 2);
    const [llon, llat] = cityToWgs84(mx, my);
    await db.query(
      `INSERT INTO hydraulic.leak_events (
         leak_id, pipe_id, near_node_id, leak_area_m2,
         leak_flow_lps, pressure_drop_m, status, severity,
         city_x, city_y, detected_at, geom, geom_3857
       )
       VALUES (
         'LEAK-P21-01', 'P-21', 'N-21', 0.04, $1, $2, 'ACTIVE', 'CRITICAL', $3, $4, NOW(),
         ST_SetSRID(ST_MakePoint($5, $6), 4326),
         ST_Transform(ST_SetSRID(ST_MakePoint($5, $6), 4326), 3857)
       )`,
      [simRes.leak_flow_lps, simRes.nodes['N-21'].pressure_drop_m, mx, my, llon, llat],
    );
  }

  // 9. v1.1 Stormwater Drains
  if (withStormwaterV11) {
    for (const [did, dname, zid, levelCm, threshCm, dstatus, rain, cx, cy] of STORMWATER_DRAIN_SEEDS) {
      const [lon, lat] = cityToWgs84(cx, cy);
      await db.query(
        `INSERT INTO hydro.stormwater_drain_nodes (
           drain_id, name, zone_id, water_level_cm, flood_risk_threshold_cm,
           drain_status, rainfall_mm_hr, city_x, city_y, geom, geom_3857, updated_at
         )
         VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9,
           ST_SetSRID(ST_MakePoint($10, $11), 4326),
           ST_Transform(ST_SetSRID(ST_MakePoint($10, $11), 4326), 3857),
           NOW()
         )`,
        [did, dname, zid, levelCm, threshCm, dstatus, rain, cx, cy, lon, lat],
      );
    }
  }

  return simRes;
}

/**
 * Execute one of the 5 offline-compiled Ontop queries directly in PGlite + PostGIS
 * using its verbatim `executedSql` (`=== ontopSql`).
 */
export async function executeCompiledWaterQuery(
  db: PGlite,
  queryId: string,
  options: { roundDecimals?: number | null } = {},
): Promise<CompiledQueryRunResult> {
  const query: CompiledWaterQuery | undefined = COMPILED_QUERY_BY_ID[queryId];
  if (!query) {
    throw new Error(`Unknown compiled water query: ${queryId}`);
  }
  const t0 = performance.now();
  const res = await db.query<Record<string, unknown>>(query.executedSql);
  const latencyMs = roundFixed(performance.now() - t0, 2);

  const rows = res.rows.map((rawRow) => projectOntopRow(query, rawRow, options));
  return {
    queryId: query.id,
    version: query.version,
    executedSql: query.executedSql,
    ontopSql: query.ontopSql,
    sqlAdapted: query.sqlAdapted,
    postgisFunctions: detectPostgisFunctions(query.executedSql),
    columns: query.columns,
    rows,
    rowCount: rows.length,
    latencyMs,
  };
}

/** Compare actual PGlite rows against the real PostGIS 16 baseline rows. */
export function compareAgainstPostgisBaseline(
  query: CompiledWaterQuery,
  actualRows: ReadonlyArray<Record<string, string | number | boolean | null>>,
  numericTol = 1e-4,
): { rowCountMatches: boolean; maxNumericDelta: number; exactParity: boolean } {
  const expected = query.postgisBaselineRows;
  const rowCountMatches = actualRows.length === expected.length;
  if (!rowCountMatches) {
    return { rowCountMatches: false, maxNumericDelta: Number.POSITIVE_INFINITY, exactParity: false };
  }

  // Sort deterministically when tie-breaking on equal sort keys (e.g. equal distances or same pressure+pipe)
  const sortKey = (r: Record<string, string | number | boolean | null>) =>
    query.columns
      .map((c) => {
        const v = r[c];
        return typeof v === 'number' ? v.toFixed(4).padStart(14, '0') : String(v ?? '');
      })
      .join('|');

  const sortedActual = [...actualRows].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const sortedExpected = [...expected].sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

  let maxDelta = 0;
  let allMatch = true;

  for (let i = 0; i < sortedExpected.length; i++) {
    const a = sortedActual[i];
    const e = sortedExpected[i];
    for (const col of query.columns) {
      const av = a[col];
      const ev = e[col];
      if (typeof ev === 'number' && typeof av === 'number') {
        const delta = Math.abs(av - ev);
        if (delta > maxDelta) maxDelta = delta;
        if (delta > numericTol) allMatch = false;
      } else if (av !== ev) {
        allMatch = false;
      }
    }
  }

  return {
    rowCountMatches,
    maxNumericDelta: Number(maxDelta.toPrecision(6)),
    exactParity: allMatch,
  };
}

/**
 * End-to-end compatibility probe runnable in both Vitest (Node) and browser (`dist/probe.html`).
 */
export async function runPostgisCompatibilityProbe(): Promise<PostgisCompatibilityReport> {
  const handle = await createWaterPostgisDb();
  const { db, pgliteInitMs, postgisExtensionMs, postgisVersion } = handle;
  try {
    const tSeed0 = performance.now();
    await seedWaterPostgisDb(db, { withBurstP21: true, withStormwaterV11: true });
    const seedMs = roundFixed(performance.now() - tSeed0, 2);

    // Verify SRID 4326 -> 3857 persisted geometries
    const sridCheck = await db.query<{ srid_4326: number; srid_3857: number; wkt_3857: string }>(`
      SELECT ST_SRID(geom) AS srid_4326,
             ST_SRID(geom_3857) AS srid_3857,
             ST_AsText(geom_3857) AS wkt_3857
      FROM gis.service_zones
      WHERE zone_id = 'ZONE-CENTER'
    `);
    const sridRow = sridCheck.rows[0];
    const srid4326And3857Supported =
      sridRow?.srid_4326 === 4326 &&
      sridRow?.srid_3857 === 3857 &&
      typeof sridRow?.wkt_3857 === 'string' &&
      sridRow.wkt_3857.startsWith('POLYGON((');

    const queries: PostgisProbeQueryAudit[] = [];
    for (const q of COMPILED_WATER_QUERIES) {
      const res = await executeCompiledWaterQuery(db, q.id);
      const cmp = compareAgainstPostgisBaseline(q, res.rows);
      queries.push({
        queryId: q.id,
        version: q.version,
        postgisFunctions: res.postgisFunctions,
        pgliteRowCount: res.rowCount,
        baselineRowCount: q.postgisBaselineRows.length,
        rowCountMatches: cmp.rowCountMatches,
        maxNumericDelta: cmp.maxNumericDelta,
        exactParity: cmp.exactParity,
        latencyMs: res.latencyMs,
      });
    }

    // Live DB mutation checks: prove queries truly read dynamic PGlite tables
    await db.query("UPDATE ops.repair_crews SET status = 'DISPATCHED' WHERE crew_id = 'CREW-01'");
    const crewAfter = await executeCompiledWaterQuery(db, 'nearest_idle_crew');
    const crewDispatchReducedIdleCount =
      crewAfter.rowCount === 2 && crewAfter.rows[0]?.crewId === 'CREW-02';

    await db.query("UPDATE hydraulic.leak_events SET status = 'ISOLATED' WHERE leak_id = 'LEAK-P21-01'");
    const facAfter = await executeCompiledWaterQuery(db, 'leak_affected_facilities');
    const leakIsolationClearedAffectedFacilities = facAfter.rowCount === 0;

    const ok =
      srid4326And3857Supported &&
      queries.every((q) => q.exactParity) &&
      crewDispatchReducedIdleCount &&
      leakIsolationClearedAffectedFacilities;

    return {
      ok,
      pgliteInitMs,
      postgisExtensionMs,
      seedMs,
      postgisVersion,
      srid4326And3857Supported,
      sample3857Wkt: sridRow?.wkt_3857 ?? '',
      queries,
      mutationChecks: {
        crewDispatchReducedIdleCount,
        leakIsolationClearedAffectedFacilities,
      },
    };
  } finally {
    await db.close();
  }
}
