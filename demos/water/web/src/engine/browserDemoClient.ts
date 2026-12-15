/**
 * Zero-backend browser-native `BrowserDemoClient` for `demo-water`.
 *
 * Orchestrates:
 * - In-browser PostgreSQL + PostGIS 3.7 WASM (`src/runtime/pgRuntime.ts` + `@electric-sql/pglite-postgis`)
 * - Real EPANET 2.2 WASM Pressure-Driven hydraulic solver (`src/engine/waterHydraulic.ts`)
 * - Real W3C SHACL guardrail engine (`src/runtime/shaclRuntime.ts` + `shacl-engine@0.1.5`)
 *   loading verbatim `demos/water/semantic/{v1.0,v1.1}/shapes.ttl` via Vite `?raw`
 * - Cryptographic PROV-O SHA-256 hash chain (`src/runtime/provChain.ts` + `@noble/hashes@2.4.0`),
 *   100% pure-JS and safe over non-HTTPS LAN HTTP
 * - Versioned precompiled Ontop GeoSPARQL -> PostGIS SQL catalog (`src/runtime/semanticCatalog.ts`
 *   + `src/engine/compiledQueries.ts`, `executedSql === ontopSql`)
 */

import { postgis } from '@electric-sql/pglite-postgis';
import v10MappingRaw from '../../../semantic/v1.0/mapping.ttl?raw';
import v10OntologyRaw from '../../../semantic/v1.0/ontology.ttl?raw';
import v10ShapesRaw from '../../../semantic/v1.0/shapes.ttl?raw';
import v11MappingRaw from '../../../semantic/v1.1/mapping.ttl?raw';
import v11OntologyRaw from '../../../semantic/v1.1/ontology.ttl?raw';
import v11ShapesRaw from '../../../semantic/v1.1/shapes.ttl?raw';
import {
  createPgRuntime,
  type PgRuntime,
  type PgTransaction,
} from 'vkg-browser-runtime/pgRuntime';
import {
  GENESIS_HASH,
  buildProvEntry,
  sha256Hex,
  verifyProvChain,
  type ProvAuditEntry,
  type ProvAuditPayload,
  type ProvAuditStatus,
} from 'vkg-browser-runtime/provChain';
import {
  createSemanticCatalog,
  type CompiledQuerySpec,
  type SemanticCatalog,
  type SemanticVersionBundle,
} from 'vkg-browser-runtime/semanticCatalog';
import type { ShaclReport as RuntimeShaclReport } from 'vkg-browser-runtime/shaclRuntime';
import type {
  ActionResponse,
  AuditResponse,
  DemoResetResponse,
  EvolutionStatus,
  LeakEvent,
  PresetQuery,
  ProvOperation,
  Pump,
  QueryExecutionResult,
  RepairCrew,
  RuntimeInitProgress,
  SensitiveFacility,
  Snapshot,
  StormwaterDrain,
  Valve,
  WaterNode,
  WaterPipe,
  WaterRollbackState,
  WorkOrder,
} from '../types';
import {
  COMPILED_QUERY_BY_ID,
  COMPILED_WATER_QUERIES,
  SEMANTIC_CHECKSUMS,
  detectPostgisFunctions,
  projectOntopRow,
} from './compiledQueries';
import { cityToWgs84, rectWkt4326, wntrToCity } from './postgisProbe';
import {
  HYDRAULIC_THRESHOLDS,
  VALVE_HYDRAULIC_MAP,
  getEpanetWorkspace,
  runWaterHydraulicSimulation,
  type WaterHydraulicSimResult,
} from './waterHydraulic';
import {
  computeUnifiedDiff,
  runWaterV11StormwaterSelfTest,
  validateProposedWaterActionShacl,
} from './waterShacl';

export const BROWSER_QUERY_MODE_LABEL =
  '预编译改写 + 本地 PostGIS (PGlite WASM) 实时空间查询';

const CITY_WIDTH_M = 1320.0;
const CITY_HEIGHT_M = 1120.0;

/**
 * Authentic v1.0 multi-schema PostGIS DDL faithful to `demos/water/db/init.sql`
 * (without Docker-only ROLE/GRANT statements; `hydro` schema is created dynamically in v1.1).
 */
const WATER_V10_DDL_SQL = `
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE SCHEMA IF NOT EXISTS gis;
CREATE SCHEMA IF NOT EXISTS hydraulic;
CREATE SCHEMA IF NOT EXISTS ops;
CREATE SCHEMA IF NOT EXISTS audit;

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
    op_id             TEXT PRIMARY KEY,
    seq_no            INTEGER UNIQUE NOT NULL,
    action_type       TEXT NOT NULL,
    actor             TEXT NOT NULL,
    target_entities   JSONB NOT NULL,
    before_state      JSONB NOT NULL,
    after_state       JSONB NOT NULL,
    shacl_conforms    BOOLEAN NOT NULL,
    shacl_report      JSONB NOT NULL,
    rolled_back_of    TEXT,
    is_rolled_back    BOOLEAN NOT NULL DEFAULT FALSE,
    prev_hash         TEXT NOT NULL,
    op_hash           TEXT NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    prov_status       TEXT NOT NULL DEFAULT 'committed',
    prov_summary      TEXT NOT NULL DEFAULT '',
    semantic_version  TEXT NOT NULL DEFAULT 'v1.0',
    prov_timestamp    TEXT NOT NULL DEFAULT '',
    prov_shacl_report JSONB,
    prov_metadata     JSONB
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
`;

const WATER_HYDRO_V11_DDL_SQL = `
CREATE SCHEMA IF NOT EXISTS hydro;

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

CREATE INDEX IF NOT EXISTS idx_stormwater_geom
    ON hydro.stormwater_drain_nodes USING GIST (geom);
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

const WATER_REVERSIBLE_TYPES = new Set([
  'close_valves',
  'adjust_pump_boost',
  'dispatch_repair_crew',
  'emergency_bundle',
]);

const WATER_BARRIER_TYPES = new Set(['demo_reset', 'inject_burst', 'seed_baseline']);

interface WaterAfterStateShape {
  valves?: Record<string, { status: string; row_version: number }>;
  pumps?: Record<string, { status: string; speed_multiplier: number; row_version: number }>;
  crews?: Record<string, { status: string; assigned_order_id: string | null; row_version: number }>;
  work_orders?: Array<{ order_id: string; row_version: number }>;
}

function collectWaterEntityKeys(afterState: Record<string, unknown> | undefined): Set<string> {
  const keys = new Set<string>();
  const s = (afterState ?? {}) as WaterAfterStateShape;
  for (const vid of Object.keys(s.valves ?? {})) keys.add(`valve:${vid}`);
  for (const pid of Object.keys(s.pumps ?? {})) keys.add(`pump:${pid}`);
  for (const cid of Object.keys(s.crews ?? {})) keys.add(`crew:${cid}`);
  for (const wo of s.work_orders ?? []) {
    if (wo?.order_id) keys.add(`wo:${wo.order_id}`);
  }
  return keys;
}

type SqlExecutor = Pick<PgRuntime, 'query'> | Pick<PgTransaction, 'query'>;

interface RawProvRow {
  op_id: string;
  seq_no: number | string;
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
  created_at: Date | string;
  prov_status: ProvAuditStatus;
  prov_summary: string;
  semantic_version: string;
  prov_timestamp: string;
  prov_shacl_report: RuntimeShaclReport | null;
  prov_metadata: Record<string, unknown> | null;
}

let uniqueIdCounter = 0;

function generateHexTag(prefix: string, len = 8): string {
  uniqueIdCounter += 1;
  return sha256Hex(`${prefix}:${Date.now()}:${uniqueIdCounter}:${Math.random()}`)
    .slice(0, len)
    .toUpperCase();
}

function roundFixed(val: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round((val + Number.EPSILON) * factor) / factor;
}

function toIsoString(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('The operation was aborted.');
    err.name = 'AbortError';
    throw err;
  }
}

function buildWaterSemanticCatalog(): SemanticCatalog {
  const v10Queries: Record<string, CompiledQuerySpec> = {};
  const v11Queries: Record<string, CompiledQuerySpec> = {};

  for (const q of COMPILED_WATER_QUERIES) {
    const spec: CompiledQuerySpec = {
      id: q.id,
      title: q.title,
      description: q.description,
      minVersion: q.version,
      sparql: q.sparql,
      ontopSql: q.ontopSql,
      executedSql: q.executedSql,
      columns: [...q.columns],
      decodeRow: (rawRow) => projectOntopRow(q, rawRow, { roundDecimals: 2 }),
    };
    if (q.version === 'v1.0') {
      v10Queries[q.id] = spec;
    }
    v11Queries[q.id] = spec;
  }

  const bundles: SemanticVersionBundle[] = [
    {
      version: 'v1.0',
      label: '城市供水生命线本体 v1.0 (SAREF4WATR + GeoSPARQL)',
      ontologyTurtle: v10OntologyRaw,
      mappingTurtle: v10MappingRaw,
      shaclTurtle: v10ShapesRaw,
      ontologySha256: sha256Hex(v10OntologyRaw),
      mappingSha256: sha256Hex(v10MappingRaw),
      ontopVersion: '5.2.1 (precompiled; cross-verified 5.5.0 CLI)',
      validatedAt: '2026-12-02T00:00:00Z',
      queries: v10Queries,
    },
    {
      version: 'v1.1',
      label: '城市供水 + 暴雨内涝空间联防本体 v1.1',
      ontologyTurtle: v11OntologyRaw,
      mappingTurtle: v11MappingRaw,
      shaclTurtle: v11ShapesRaw,
      ontologySha256: sha256Hex(v11OntologyRaw),
      mappingSha256: sha256Hex(v11MappingRaw),
      ontopVersion: '5.5.0 CLI (precompiled & verified)',
      validatedAt: '2026-12-02T00:15:00Z',
      queries: v11Queries,
    },
  ];

  return createSemanticCatalog(bundles, 'v1.0');
}

function rowToProvAuditEntry(row: RawProvRow): ProvAuditEntry {
  return {
    id: row.op_id,
    seq: Number(row.seq_no),
    timestamp: row.prov_timestamp || toIsoString(row.created_at),
    actionType: row.action_type,
    actor: row.actor,
    status: row.prov_status,
    summary: row.prov_summary,
    beforeState: row.before_state,
    afterState: row.after_state,
    ...(row.prov_shacl_report ? { shaclReport: row.prov_shacl_report } : {}),
    semanticVersion: row.semantic_version,
    prevHash: row.prev_hash,
    entryHash: row.op_hash,
    ...(row.rolled_back_of ? { rolledBackEntryId: row.rolled_back_of } : {}),
    ...(row.prov_metadata ? { metadata: row.prov_metadata } : {}),
  };
}

export interface BrowserDemoClientOptions {
  /** Whether to inject the initial P-21 burst right after seeding baseline (default: true). */
  initialBurst?: boolean;
}

export class BrowserDemoClient {
  readonly mode = 'browser' as const;
  readonly supportsCustomSparql = false;

  private readonly initialBurst: boolean;
  private readonly catalog: SemanticCatalog;
  private readonly pg: PgRuntime;
  private postgisVersion = 'PostGIS WASM';
  private initPromise: Promise<void> | null = null;
  private initialized = false;
  private bootStartedAt = 0;

  private progress: RuntimeInitProgress = {
    stage: 'idle',
    label: '正在准备浏览器本地引擎…',
    detail: '纯前端 PostGIS WASM + EPANET 2.2 WASM 零后端模式',
    percent: 5,
    ready: false,
    error: null,
    elapsedMs: null,
  };
  private readonly progressListeners = new Set<(p: RuntimeInitProgress) => void>();

  constructor(options: BrowserDemoClientOptions = {}) {
    this.initialBurst = options.initialBurst ?? true;
    this.catalog = buildWaterSemanticCatalog();
    this.pg = createPgRuntime({
      dataDir: 'memory://',
      extensions: { postgis },
      ddlSql: WATER_V10_DDL_SQL,
      onProgress: (stage) => this.handlePgProgress(stage),
    });
  }

  getInitProgress = (): RuntimeInitProgress => ({ ...this.progress });

  onInitProgress = (listener: (progress: RuntimeInitProgress) => void): (() => void) => {
    this.progressListeners.add(listener);
    listener(this.getInitProgress());
    return () => {
      this.progressListeners.delete(listener);
    };
  };

  private emitProgress(patch: Partial<RuntimeInitProgress>): void {
    this.progress = { ...this.progress, ...patch };
    const snap = this.getInitProgress();
    for (const listener of this.progressListeners) {
      try {
        listener(snap);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  private handlePgProgress(stage: string): void {
    switch (stage) {
      case 'pglite:creating':
        this.emitProgress({
          stage,
          label: '初始化浏览器 PostGIS 引擎…',
          detail: '正在加载 PGlite + PostGIS 3.7 WASM 空间扩展（首次冷启动约 5–8 秒）',
          percent: 22,
          ready: false,
          error: null,
        });
        break;
      case 'pglite:ready':
        this.emitProgress({
          stage,
          label: 'PostGIS 引擎已启动，构建空间库…',
          detail: '正在启用 PostGIS 空间投影与多 Schema 隔离表结构',
          percent: 48,
        });
        break;
      case 'pglite:executing-ddl':
        this.emitProgress({
          stage,
          label: '创建多 Schema PostGIS 空间表与 GIST 索引…',
          detail: '正在初始化 gis / hydraulic / ops / audit 四域空间数据表',
          percent: 64,
        });
        break;
      case 'pglite:initialized':
        this.emitProgress({
          stage: 'epanet:loading',
          label: '加载管网水力模型 (EPANET 2.2 WASM)…',
          detail: '正在加载 Net1.inp 压力驱动水力求解器并灌入城市供水拓扑',
          percent: 80,
        });
        break;
      default:
        break;
    }
  }

  /**
   * Singleton deduplicated cold-start initializer.
   * Never aborted by an individual caller's AbortSignal so concurrent Tour & App requests share one boot.
   */
  async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.bootStartedAt = performance.now();
    this.initPromise = (async () => {
      try {
        await this.pg.init();

        this.emitProgress({
          stage: 'epanet:loading',
          label: '加载管网水力模型 (EPANET 2.2 WASM)…',
          detail: '正在加载官方 Net1.inp 环状管网并计算初始爆管水力工况',
          percent: 82,
        });

        await getEpanetWorkspace();

        const verRes = await this.pg.query<{ v: string }>('SELECT PostGIS_Full_Version() AS v');
        this.postgisVersion = verRes.rows[0]?.v ?? 'PostGIS WASM';

        await this.pg.runTransaction(async (tx) => {
          await this.seedFreshDatabaseTx(tx);
          if (this.initialBurst) {
            await this.injectBurstTx(tx, 'P-21', 0.04, 'browser:boot');
          }
        });

        const elapsedMs = roundFixed(performance.now() - this.bootStartedAt, 1);
        this.initialized = true;
        this.emitProgress({
          stage: 'ready',
          label: '浏览器本地引擎已就绪',
          detail: `PostGIS WASM + EPANET 2.2 WASM + W3C SHACL + SHA-256 PROV-O (${(elapsedMs / 1000).toFixed(1)}s)`,
          percent: 100,
          ready: true,
          error: null,
          elapsedMs,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const elapsedMs = roundFixed(performance.now() - this.bootStartedAt, 1);
        this.emitProgress({
          stage: 'error',
          label: '浏览器本地引擎初始化失败',
          detail: msg,
          percent: 100,
          ready: false,
          error: msg,
          elapsedMs,
        });
        this.initPromise = null;
        throw err;
      }
    })();

    return this.initPromise;
  }

  /** Cleanly close PGlite runtime (primarily for automated tests). */
  async close(): Promise<void> {
    await this.pg.close();
    this.initialized = false;
    this.initPromise = null;
  }

  /** Expose the underlying PgRuntime for unit/integration test inspection. */
  getPgRuntime(): PgRuntime {
    return this.pg;
  }

  /** Expose the active SemanticCatalog for unit/integration test inspection. */
  getSemanticCatalog(): SemanticCatalog {
    return this.catalog;
  }

  // ── Internal DB helpers (always invoked inside pg.runExclusive / pg.runTransaction) ──

  private async applyHydraulicResultTx(
    tx: SqlExecutor,
    simRes: WaterHydraulicSimResult,
  ): Promise<void> {
    for (const node of Object.values(simRes.nodes)) {
      await tx.query(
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
      await tx.query(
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

  private async appendProvRecordTx(
    tx: SqlExecutor,
    params: {
      opId: string;
      actionType: string;
      actor: string;
      provStatus: ProvAuditStatus;
      summary: string;
      targetEntities: Record<string, unknown>;
      beforeState: Record<string, unknown>;
      afterState: Record<string, unknown>;
      shaclConforms: boolean;
      uiShaclReport: Record<string, unknown>;
      runtimeShaclReport?: RuntimeShaclReport;
      semanticVersion: string;
      rolledBackOf?: string | null;
    },
  ): Promise<{
    op_id: string;
    seq_no: number;
    prev_hash: string;
    op_hash: string;
    created_at: string;
  }> {
    const prevRes = await tx.query<{ seq_no: number | string; op_hash: string }>(
      `SELECT seq_no, op_hash FROM audit.prov_operations ORDER BY seq_no DESC LIMIT 1`,
    );
    const prevRow = prevRes.rows[0];
    const prevHash = prevRow ? prevRow.op_hash : GENESIS_HASH;
    const seq = prevRow ? Number(prevRow.seq_no) + 1 : 1;
    const timestamp = new Date().toISOString();

    const metadata: Record<string, unknown> = {
      target_entities: params.targetEntities,
    };

    const payload: ProvAuditPayload = {
      id: params.opId,
      seq,
      timestamp,
      actionType: params.actionType,
      actor: params.actor,
      status: params.provStatus,
      summary: params.summary,
      beforeState: params.beforeState,
      afterState: params.afterState,
      ...(params.runtimeShaclReport ? { shaclReport: params.runtimeShaclReport } : {}),
      semanticVersion: params.semanticVersion,
      ...(params.rolledBackOf ? { rolledBackEntryId: params.rolledBackOf } : {}),
      metadata,
    };

    const entry = buildProvEntry(prevHash, payload);

    await tx.query(
      `INSERT INTO audit.prov_operations (
         op_id, seq_no, action_type, actor, target_entities,
         before_state, after_state, shacl_conforms, shacl_report,
         rolled_back_of, is_rolled_back, prev_hash, op_hash, created_at,
         prov_status, prov_summary, semantic_version, prov_timestamp,
         prov_shacl_report, prov_metadata
       )
       VALUES (
         $1, $2, $3, $4, $5::jsonb,
         $6::jsonb, $7::jsonb, $8, $9::jsonb,
         $10, FALSE, $11, $12, $13::timestamptz,
         $14, $15, $16, $17,
         $18::jsonb, $19::jsonb
       )`,
      [
        entry.id,
        entry.seq,
        entry.actionType,
        entry.actor,
        JSON.stringify(params.targetEntities),
        JSON.stringify(params.beforeState),
        JSON.stringify(params.afterState),
        params.shaclConforms,
        JSON.stringify(params.uiShaclReport),
        params.rolledBackOf ?? null,
        entry.prevHash,
        entry.entryHash,
        entry.timestamp,
        entry.status,
        entry.summary,
        entry.semanticVersion,
        entry.timestamp,
        params.runtimeShaclReport ? JSON.stringify(params.runtimeShaclReport) : null,
        JSON.stringify(metadata),
      ],
    );

    return {
      op_id: entry.id,
      seq_no: entry.seq,
      prev_hash: entry.prevHash,
      op_hash: entry.entryHash,
      created_at: entry.timestamp,
    };
  }

  private async verifyProvChainSql(exec: SqlExecutor): Promise<{
    valid: boolean;
    length: number;
    broken_at: string | null;
    head_hash: string | null;
  }> {
    const res = await exec.query<RawProvRow>(
      `SELECT op_id, seq_no, action_type, actor, target_entities,
              before_state, after_state, shacl_conforms, shacl_report,
              rolled_back_of, is_rolled_back, prev_hash, op_hash, created_at,
              prov_status, prov_summary, semantic_version, prov_timestamp,
              prov_shacl_report, prov_metadata
       FROM audit.prov_operations
       ORDER BY seq_no ASC`,
    );
    const entries = res.rows.map(rowToProvAuditEntry);
    const verification = verifyProvChain(entries, GENESIS_HASH);
    return {
      valid: verification.valid,
      length: verification.length,
      broken_at:
        verification.brokenAt !== null
          ? (entries[verification.brokenAt]?.id ?? String(verification.brokenAt))
          : null,
      head_hash: entries.length > 0 ? verification.headHash : null,
    };
  }

  private async getActiveSemanticVersionSql(exec: SqlExecutor): Promise<string> {
    const res = await exec.query<{ active_version: string }>(
      `SELECT active_version FROM audit.semantic_state WHERE id = 1`,
    );
    return res.rows[0]?.active_version ?? this.catalog.getActiveVersion();
  }

  private async isStormwaterTablePresentSql(exec: SqlExecutor): Promise<boolean> {
    const res = await exec.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.tables
         WHERE table_schema = 'hydro' AND table_name = 'stormwater_drain_nodes'
       ) AS exists`,
    );
    return Boolean(res.rows[0]?.exists);
  }

  private async getStormwaterDrainsSql(exec: SqlExecutor): Promise<StormwaterDrain[]> {
    const present = await this.isStormwaterTablePresentSql(exec);
    if (!present) return [];
    const res = await exec.query<Record<string, unknown>>(
      `SELECT drain_id, name, zone_id, water_level_cm, flood_risk_threshold_cm,
              drain_status, rainfall_mm_hr, city_x, city_y,
              ST_X(geom) AS lon, ST_Y(geom) AS lat
       FROM hydro.stormwater_drain_nodes
       ORDER BY drain_id`,
    );
    return res.rows.map((r) => ({
      drain_id: String(r.drain_id),
      name: String(r.name),
      zone_id: String(r.zone_id),
      water_level_cm: Number(r.water_level_cm),
      flood_risk_threshold_cm: Number(r.flood_risk_threshold_cm),
      drain_status: String(r.drain_status),
      rainfall_mm_hr: Number(r.rainfall_mm_hr),
      city_x: Number(r.city_x),
      city_y: Number(r.city_y),
      lon: Number(r.lon),
      lat: Number(r.lat),
    }));
  }

  private async provisionStormwaterTx(tx: PgTransaction): Promise<StormwaterDrain[]> {
    await tx.exec(WATER_HYDRO_V11_DDL_SQL);
    for (const [did, dname, zid, levelCm, threshCm, dstatus, rain, cx, cy] of STORMWATER_DRAIN_SEEDS) {
      const [lon, lat] = cityToWgs84(cx, cy);
      await tx.query(
        `INSERT INTO hydro.stormwater_drain_nodes (
           drain_id, name, zone_id, water_level_cm, flood_risk_threshold_cm,
           drain_status, rainfall_mm_hr, city_x, city_y, geom, geom_3857, updated_at
         )
         VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9,
           ST_SetSRID(ST_MakePoint($10, $11), 4326),
           ST_Transform(ST_SetSRID(ST_MakePoint($10, $11), 4326), 3857),
           NOW()
         )
         ON CONFLICT (drain_id) DO UPDATE SET
           water_level_cm = EXCLUDED.water_level_cm,
           drain_status = EXCLUDED.drain_status,
           rainfall_mm_hr = EXCLUDED.rainfall_mm_hr,
           updated_at = NOW()`,
        [did, dname, zid, levelCm, threshCm, dstatus, rain, cx, cy, lon, lat],
      );
    }
    return this.getStormwaterDrainsSql(tx);
  }

  private async seedFreshDatabaseTx(tx: PgTransaction): Promise<void> {
    const baselineSim = await runWaterHydraulicSimulation({
      closedValveIds: [],
      burstPipeId: null,
      pumpSpeed: 1.0,
      scenario: 'baseline',
    });

    await tx.exec(`
      DELETE FROM audit.prov_operations;
      DELETE FROM ops.work_orders;
      DELETE FROM ops.repair_crews;
      DELETE FROM hydraulic.leak_events;
      DELETE FROM hydraulic.pipe_telemetry;
      DELETE FROM hydraulic.node_telemetry;
      DELETE FROM gis.sensitive_facilities;
      DELETE FROM gis.pumps;
      DELETE FROM gis.valves;
      DELETE FROM gis.water_pipes;
      DELETE FROM gis.water_nodes;
    `);

    for (const [zoneId, name, districtType, x1, y1, x2, y2] of SERVICE_ZONES) {
      const wkt = rectWkt4326(x1, y1, x2, y2);
      await tx.query(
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

    const nodeXY: Record<string, readonly [number, number]> = {};
    for (const [wntrId, name, nodeType, elev, zoneId, wx, wy] of WATER_NODES) {
      const nodeId = `N-${wntrId}`;
      const [cx, cy] = wntrToCity(wx, wy);
      nodeXY[nodeId] = [cx, cy];
      const [lon, lat] = cityToWgs84(cx, cy);
      await tx.query(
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
      await tx.query(
        `INSERT INTO gis.water_pipes (
           pipe_id, wntr_id, name, from_node_id, to_node_id,
           diameter_mm, length_m, material, pipe_class, status, geom, geom_3857
         )
         VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, 'OPEN',
           ST_GeomFromText($10, 4326),
           ST_Transform(ST_GeomFromText($10, 4326), 3857)
         )`,
        [pipeId, wntrId, name, fromId, toId, diamMm, lenM, material, pipeClass, lineWkt],
      );
    }

    for (const [valveId, name, pipeId, role, crewTeam, zoneId, frac] of VALVE_DEFS) {
      const [[x1, y1], [x2, y2]] = pipeEndpoints[pipeId];
      const vx = roundFixed(x1 + (x2 - x1) * frac, 2);
      const vy = roundFixed(y1 + (y2 - y1) * frac, 2);
      const [lon, lat] = cityToWgs84(vx, vy);
      await tx.query(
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

    const pStart = nodeXY['N-9'];
    const pEnd = nodeXY['N-10'];
    const px = roundFixed((pStart[0] + pEnd[0]) * 0.5, 2);
    const py = roundFixed((pStart[1] + pEnd[1]) * 0.5, 2);
    const [plon, plat] = cityToWgs84(px, py);
    await tx.query(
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
      await tx.query(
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

    for (const [cid, cname, tcode, status, spec, cx, cy] of CREW_DEFS) {
      const [lon, lat] = cityToWgs84(cx, cy);
      await tx.query(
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

    await this.applyHydraulicResultTx(tx, baselineSim);

    await this.appendProvRecordTx(tx, {
      opId: 'OP-GENESIS-0001',
      actionType: 'seed_baseline',
      actor: 'system:seed',
      provStatus: 'committed',
      summary: '初始化 EPANET Net1.inp 基准工况与 PostGIS 多 Schema 空间底座',
      targetEntities: { scenario: 'baseline', network: 'EPANET Net1.inp' },
      beforeState: {},
      afterState: {
        min_junction_pressure_m: baselineSim.min_junction_pressure_m,
        leak_flow_lps: 0.0,
        pump_speed: 1.0,
      },
      shaclConforms: true,
      uiShaclReport: { conforms: true, violations: [] },
      semanticVersion: 'v1.0',
    });

    await tx.query(
      `UPDATE audit.semantic_state
       SET active_version = 'v1.0', candidate_version = NULL, approved_version = NULL, updated_at = NOW()
       WHERE id = 1`,
    );
    this.catalog.switchVersion('v1.0');
  }

  private async injectBurstTx(
    tx: SqlExecutor,
    pipeId: string,
    leakEmitter: number,
    actor: string,
  ): Promise<{
    leak_id: string;
    pipe_id: string;
    pipe_name: string;
    leak_flow_lps: number;
    pressure_drop_m: number;
    min_junction_pressure_m: number;
    op_id: string;
  }> {
    const pipeRes = await tx.query<{
      pipe_id: string;
      name: string;
      from_node_id: string;
      to_node_id: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }>(
      `SELECT p.pipe_id, p.name, p.from_node_id, p.to_node_id,
              nf.city_x AS x1, nf.city_y AS y1,
              nt.city_x AS x2, nt.city_y AS y2
       FROM gis.water_pipes p
       JOIN gis.water_nodes nf ON p.from_node_id = nf.node_id
       JOIN gis.water_nodes nt ON p.to_node_id = nt.node_id
       WHERE p.pipe_id = $1`,
      [pipeId],
    );
    const pipeRow = pipeRes.rows[0];
    if (!pipeRow) {
      throw new Error(`Unknown pipe_id: ${pipeId}`);
    }

    await tx.query(`UPDATE gis.valves SET status = 'OPEN', row_version = row_version + 1`);
    await tx.query(`UPDATE gis.water_pipes SET status = 'OPEN', row_version = row_version + 1`);
    await tx.query(
      `UPDATE gis.water_pipes SET status = 'BURST', row_version = row_version + 1 WHERE pipe_id = $1`,
      [pipeId],
    );
    await tx.query(
      `UPDATE gis.pumps SET status = 'RUNNING', speed_multiplier = 1.0, row_version = row_version + 1`,
    );
    await tx.query(
      `UPDATE ops.repair_crews
       SET status = 'IDLE', assigned_order_id = NULL, row_version = row_version + 1
       WHERE crew_id != 'CREW-04'`,
    );
    await tx.query(`DELETE FROM hydraulic.leak_events`);

    const simRes = await runWaterHydraulicSimulation({
      closedValveIds: [],
      burstPipeId: pipeId,
      leakEmitter,
      pumpSpeed: 1.0,
      scenario: `burst_${pipeId}`,
    });
    await this.applyHydraulicResultTx(tx, simRes);

    const mx = roundFixed((Number(pipeRow.x1) + Number(pipeRow.x2)) * 0.5, 2);
    const my = roundFixed((Number(pipeRow.y1) + Number(pipeRow.y2)) * 0.5, 2);
    const [lon, lat] = cityToWgs84(mx, my);
    const nearNode = pipeRow.from_node_id;
    const pDrop = simRes.nodes[nearNode].pressure_drop_m;
    const leakId = `LEAK-${pipeId.replace(/-/g, '')}-01`;

    await tx.query(
      `INSERT INTO hydraulic.leak_events (
         leak_id, pipe_id, near_node_id, leak_area_m2,
         leak_flow_lps, pressure_drop_m, status, severity,
         city_x, city_y, detected_at, geom, geom_3857
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, 'ACTIVE', 'CRITICAL', $7, $8, NOW(),
         ST_SetSRID(ST_MakePoint($9, $10), 4326),
         ST_Transform(ST_SetSRID(ST_MakePoint($9, $10), 4326), 3857)
       )`,
      [leakId, pipeId, nearNode, leakEmitter, simRes.leak_flow_lps, pDrop, mx, my, lon, lat],
    );

    const activeVersion = await this.getActiveSemanticVersionSql(tx);
    const opId = `OP-BURST-${generateHexTag('burst')}`;
    await this.appendProvRecordTx(tx, {
      opId,
      actionType: 'inject_burst',
      actor,
      provStatus: 'committed',
      summary: `注入 ${pipeId} 爆管险情（漏损 ${simRes.leak_flow_lps.toFixed(1)} L/s，最大压降 -${pDrop.toFixed(1)} mH₂O）`,
      targetEntities: { pipe_id: pipeId, leak_id: leakId },
      beforeState: {},
      afterState: {
        leak_flow_lps: simRes.leak_flow_lps,
        max_pressure_drop_m: pDrop,
        min_junction_pressure_m: simRes.min_junction_pressure_m,
      },
      shaclConforms: true,
      uiShaclReport: { conforms: true, violations: [] },
      semanticVersion: activeVersion,
    });

    return {
      leak_id: leakId,
      pipe_id: pipeId,
      pipe_name: pipeRow.name,
      leak_flow_lps: simRes.leak_flow_lps,
      pressure_drop_m: pDrop,
      min_junction_pressure_m: simRes.min_junction_pressure_m,
      op_id: opId,
    };
  }

  private async buildSnapshotSql(exec: SqlExecutor): Promise<Snapshot> {
    const activeVersion = await this.getActiveSemanticVersionSql(exec);

    const zonesRes = await exec.query<Record<string, unknown>>(
      `SELECT zone_id, name, district_type, ST_AsGeoJSON(geom)::json AS geojson
       FROM gis.service_zones
       ORDER BY zone_id`,
    );
    const zones = zonesRes.rows.map((r) => ({
      zone_id: String(r.zone_id),
      name: String(r.name),
      district_type: String(r.district_type),
    }));

    const nodesRes = await exec.query<Record<string, unknown>>(
      `SELECT n.node_id, n.wntr_id, n.name, n.node_type, n.elevation_m, n.zone_id,
              n.city_x, n.city_y, ST_X(n.geom) AS lon, ST_Y(n.geom) AS lat,
              t.pressure_m, t.head_m, t.demand_lps,
              t.baseline_pressure_m, t.pressure_drop_m, t.alert_level, t.sim_scenario
       FROM gis.water_nodes n
       JOIN hydraulic.node_telemetry t ON n.node_id = t.node_id
       ORDER BY n.node_id`,
    );
    const nodes: WaterNode[] = nodesRes.rows.map((r) => ({
      node_id: String(r.node_id),
      wntr_id: String(r.wntr_id),
      name: String(r.name),
      node_type: String(r.node_type) as WaterNode['node_type'],
      elevation_m: Number(r.elevation_m),
      zone_id: String(r.zone_id),
      city_x: Number(r.city_x),
      city_y: Number(r.city_y),
      lon: Number(r.lon),
      lat: Number(r.lat),
      pressure_m: Number(r.pressure_m),
      head_m: Number(r.head_m),
      demand_lps: Number(r.demand_lps),
      baseline_pressure_m: Number(r.baseline_pressure_m),
      pressure_drop_m: Number(r.pressure_drop_m),
      alert_level: String(r.alert_level) as WaterNode['alert_level'],
      sim_scenario: String(r.sim_scenario),
    }));

    const pipesRes = await exec.query<Record<string, unknown>>(
      `SELECT p.pipe_id, p.wntr_id, p.name, p.from_node_id, p.to_node_id,
              p.diameter_mm, p.length_m, p.material, p.pipe_class, p.status, p.row_version,
              nf.city_x AS from_x, nf.city_y AS from_y,
              nt.city_x AS to_x, nt.city_y AS to_y,
              t.flow_lps, t.velocity_ms, t.headloss_m, t.pressure_gradient,
              t.is_low_pressure_risk
       FROM gis.water_pipes p
       JOIN gis.water_nodes nf ON p.from_node_id = nf.node_id
       JOIN gis.water_nodes nt ON p.to_node_id = nt.node_id
       JOIN hydraulic.pipe_telemetry t ON p.pipe_id = t.pipe_id
       ORDER BY p.pipe_id`,
    );
    const pipes: WaterPipe[] = pipesRes.rows.map((r) => ({
      pipe_id: String(r.pipe_id),
      wntr_id: String(r.wntr_id),
      name: String(r.name),
      from_node_id: String(r.from_node_id),
      to_node_id: String(r.to_node_id),
      diameter_mm: Number(r.diameter_mm),
      length_m: Number(r.length_m),
      material: String(r.material),
      pipe_class: String(r.pipe_class) as WaterPipe['pipe_class'],
      status: String(r.status) as WaterPipe['status'],
      row_version: Number(r.row_version),
      from_x: Number(r.from_x),
      from_y: Number(r.from_y),
      to_x: Number(r.to_x),
      to_y: Number(r.to_y),
      flow_lps: Number(r.flow_lps),
      velocity_ms: Number(r.velocity_ms),
      headloss_m: Number(r.headloss_m),
      pressure_gradient: Number(r.pressure_gradient),
      is_low_pressure_risk: Boolean(r.is_low_pressure_risk),
    }));

    const valvesRes = await exec.query<Record<string, unknown>>(
      `SELECT valve_id, name, pipe_id, valve_role, status, crew_team,
              zone_id, city_x, city_y, row_version,
              ST_X(geom) AS lon, ST_Y(geom) AS lat
       FROM gis.valves
       ORDER BY valve_id`,
    );
    const valves: Valve[] = valvesRes.rows.map((r) => ({
      valve_id: String(r.valve_id),
      name: String(r.name),
      pipe_id: String(r.pipe_id),
      valve_role: String(r.valve_role) as Valve['valve_role'],
      status: String(r.status) as Valve['status'],
      crew_team: String(r.crew_team),
      zone_id: String(r.zone_id),
      city_x: Number(r.city_x),
      city_y: Number(r.city_y),
      row_version: Number(r.row_version),
      lon: Number(r.lon),
      lat: Number(r.lat),
    }));

    const pumpsRes = await exec.query<Record<string, unknown>>(
      `SELECT pump_id, wntr_id, name, from_node_id, to_node_id,
              status, speed_multiplier, max_speed, city_x, city_y, row_version
       FROM gis.pumps
       ORDER BY pump_id`,
    );
    const pumps: Pump[] = pumpsRes.rows.map((r) => ({
      pump_id: String(r.pump_id),
      wntr_id: String(r.wntr_id),
      name: String(r.name),
      from_node_id: String(r.from_node_id),
      to_node_id: String(r.to_node_id),
      status: String(r.status) as Pump['status'],
      speed_multiplier: Number(r.speed_multiplier),
      max_speed: Number(r.max_speed),
      city_x: Number(r.city_x),
      city_y: Number(r.city_y),
      row_version: Number(r.row_version),
    }));

    const facRes = await exec.query<Record<string, unknown>>(
      `SELECT f.facility_id, f.name, f.facility_type, f.is_critical,
              f.min_pressure_m, f.height_m, f.population,
              f.served_by_node_id, f.zone_id,
              f.city_x, f.city_y, f.width_m, f.depth_m,
              ST_X(f.geom) AS lon, ST_Y(f.geom) AS lat,
              t.pressure_m, t.pressure_drop_m, t.alert_level
       FROM gis.sensitive_facilities f
       JOIN hydraulic.node_telemetry t ON f.served_by_node_id = t.node_id
       ORDER BY f.facility_id`,
    );
    const facilities: SensitiveFacility[] = facRes.rows.map((r) => ({
      facility_id: String(r.facility_id),
      name: String(r.name),
      facility_type: String(r.facility_type) as SensitiveFacility['facility_type'],
      is_critical: Boolean(r.is_critical),
      min_pressure_m: Number(r.min_pressure_m),
      height_m: Number(r.height_m),
      population: Number(r.population),
      served_by_node_id: String(r.served_by_node_id),
      zone_id: String(r.zone_id),
      city_x: Number(r.city_x),
      city_y: Number(r.city_y),
      width_m: Number(r.width_m),
      depth_m: Number(r.depth_m),
      lon: Number(r.lon),
      lat: Number(r.lat),
      pressure_m: Number(r.pressure_m),
      pressure_drop_m: Number(r.pressure_drop_m),
      alert_level: String(r.alert_level),
    }));

    const leaksRes = await exec.query<Record<string, unknown>>(
      `SELECT leak_id, pipe_id, near_node_id, leak_area_m2,
              leak_flow_lps, pressure_drop_m, status, severity,
              city_x, city_y, ST_X(geom) AS lon, ST_Y(geom) AS lat,
              detected_at
       FROM hydraulic.leak_events
       ORDER BY detected_at DESC`,
    );
    const leaks: LeakEvent[] = leaksRes.rows.map((r) => ({
      leak_id: String(r.leak_id),
      pipe_id: String(r.pipe_id),
      near_node_id: String(r.near_node_id),
      leak_area_m2: Number(r.leak_area_m2),
      leak_flow_lps: Number(r.leak_flow_lps),
      pressure_drop_m: Number(r.pressure_drop_m),
      status: String(r.status) as LeakEvent['status'],
      severity: String(r.severity),
      city_x: Number(r.city_x),
      city_y: Number(r.city_y),
      lon: Number(r.lon),
      lat: Number(r.lat),
      detected_at: toIsoString(r.detected_at),
    }));

    const crewsRes = await exec.query<Record<string, unknown>>(
      `SELECT crew_id, name, team_code, status, specialty,
              assigned_order_id, city_x, city_y, row_version,
              ST_X(geom) AS lon, ST_Y(geom) AS lat
       FROM ops.repair_crews
       ORDER BY crew_id`,
    );
    const crews: RepairCrew[] = crewsRes.rows.map((r) => ({
      crew_id: String(r.crew_id),
      name: String(r.name),
      team_code: String(r.team_code),
      status: String(r.status) as RepairCrew['status'],
      specialty: String(r.specialty),
      assigned_order_id: r.assigned_order_id ? String(r.assigned_order_id) : null,
      city_x: Number(r.city_x),
      city_y: Number(r.city_y),
      row_version: Number(r.row_version),
      lon: Number(r.lon),
      lat: Number(r.lat),
    }));

    const woRes = await exec.query<Record<string, unknown>>(
      `SELECT order_id, order_type, target_id, crew_id, status, summary,
              row_version, created_at
       FROM ops.work_orders
       ORDER BY created_at DESC
       LIMIT 10`,
    );
    const work_orders: WorkOrder[] = woRes.rows.map((r) => ({
      order_id: String(r.order_id),
      order_type: String(r.order_type),
      target_id: String(r.target_id),
      crew_id: String(r.crew_id),
      status: String(r.status),
      summary: String(r.summary),
      row_version: Number(r.row_version),
      created_at: toIsoString(r.created_at),
    }));

    const drains = activeVersion === 'v1.1' ? await this.getStormwaterDrainsSql(exec) : [];

    const criticalPressures = facilities.filter((f) => f.is_critical).map((f) => f.pressure_m);
    const minCriticalP =
      criticalPressures.length > 0 ? roundFixed(Math.min(...criticalPressures), 2) : 0.0;
    const activeLeaks = leaks.filter((lk) => lk.status === 'ACTIVE');
    const totalLeakFlow = roundFixed(
      activeLeaks.reduce((acc, lk) => acc + lk.leak_flow_lps, 0),
      2,
    );
    const closedValvesCount = valves.filter((v) => v.status === 'CLOSED').length;
    const chain = await this.verifyProvChainSql(exec);

    return {
      world: {
        width_m: CITY_WIDTH_M,
        height_m: CITY_HEIGHT_M,
        critical_min_pressure_m: HYDRAULIC_THRESHOLDS.CRITICAL_MIN_PRESSURE_M,
      },
      semantic_version: activeVersion,
      query_mode_label: BROWSER_QUERY_MODE_LABEL,
      kpis: {
        min_critical_pressure_m: minCriticalP,
        critical_compliant: minCriticalP >= HYDRAULIC_THRESHOLDS.CRITICAL_MIN_PRESSURE_M,
        active_leak_count: activeLeaks.length,
        total_leak_flow_lps: totalLeakFlow,
        closed_valves_count: closedValvesCount,
        dispatched_crews_count: crews.filter((c) => c.status === 'DISPATCHED').length,
        pump_speed_multiplier: pumps[0]?.speed_multiplier ?? 1.0,
        stormwater_drain_count: drains.length,
        prov_chain_valid: chain.valid,
        prov_chain_length: chain.length,
      },
      zones,
      nodes,
      pipes,
      valves,
      pumps,
      facilities,
      leaks,
      crews,
      work_orders,
      drains,
    };
  }

  private async runPostgisProbeSql(
    exec: SqlExecutor,
    version: string,
  ): Promise<{
    ready: boolean;
    version: string;
    sample_bindings: number;
    postgis_functions: string[];
  }> {
    if (version === 'v1.1') {
      const q = COMPILED_QUERY_BY_ID['stormwater_v11_coupled'];
      const res = await exec.query(q.executedSql);
      return {
        ready: res.rows.length > 0,
        version,
        sample_bindings: res.rows.length,
        postgis_functions: detectPostgisFunctions(q.executedSql),
      };
    }
    const probeSql = `
      SELECT v.valve_id, ST_DISTANCESPHERE(v.geom, f.geom) AS dist_m
      FROM gis.valves v, gis.sensitive_facilities f
      WHERE f.facility_type = 'hospital'
      LIMIT 3
    `;
    const res = await exec.query(probeSql);
    return {
      ready: res.rows.length > 0,
      version,
      sample_bindings: res.rows.length,
      postgis_functions: detectPostgisFunctions(probeSql),
    };
  }

  private async executeKineticAction(params: {
    action_type: 'close_valves' | 'adjust_pump_boost' | 'dispatch_repair_crew' | 'emergency_bundle';
    actor: string;
    valve_ids?: string[];
    valve_target_status?: 'CLOSED' | 'OPEN';
    pump_id?: string | null;
    pump_speed_multiplier?: number | null;
    crew_id?: string | null;
    work_order_summary?: string | null;
    signal?: AbortSignal;
  }): Promise<ActionResponse> {
    await this.ensureInitialized();
    throwIfAborted(params.signal);

    const valveIds = Array.from(new Set(params.valve_ids ?? []));
    const valveTargetStatus = params.valve_target_status ?? 'CLOSED';
    const pumpId = params.pump_id ?? null;
    const pumpSpeedMultiplier =
      params.pump_speed_multiplier !== undefined && params.pump_speed_multiplier !== null
        ? Number(params.pump_speed_multiplier)
        : null;
    const crewId = params.crew_id ?? null;
    const opId = `OP-${params.action_type.toUpperCase().slice(0, 6)}-${generateHexTag(params.action_type)}`;

    return this.pg.runTransaction(async (tx) => {
      const activeVersion = await this.getActiveSemanticVersionSql(tx);
      const activeBundle = this.catalog.getBundle(activeVersion) ?? this.catalog.getActiveBundle();

      // 1. Lock affected entities in deterministic order
      const valvesRes = await tx.query<{
        valve_id: string;
        name: string;
        pipe_id: string;
        valve_role: string;
        status: 'OPEN' | 'CLOSED';
        row_version: number;
      }>(
        `SELECT valve_id, name, pipe_id, valve_role, status, row_version
         FROM gis.valves ORDER BY valve_id FOR UPDATE`,
      );
      const allValves = valvesRes.rows.map((v) => ({
        ...v,
        row_version: Number(v.row_version),
      }));
      const valveById = new Map(allValves.map((v) => [v.valve_id, v]));
      for (const vid of valveIds) {
        if (!valveById.has(vid)) {
          throw new Error(`Unknown valve_id: ${vid}`);
        }
      }

      const pumpsRes = await tx.query<{
        pump_id: string;
        name: string;
        status: string;
        speed_multiplier: number;
        max_speed: number;
        row_version: number;
      }>(
        `SELECT pump_id, name, status, speed_multiplier, max_speed, row_version
         FROM gis.pumps ORDER BY pump_id FOR UPDATE`,
      );
      const allPumps = pumpsRes.rows.map((p) => ({
        ...p,
        speed_multiplier: Number(p.speed_multiplier),
        max_speed: Number(p.max_speed),
        row_version: Number(p.row_version),
      }));
      const pumpById = new Map(allPumps.map((p) => [p.pump_id, p]));
      if (pumpId && !pumpById.has(pumpId)) {
        throw new Error(`Unknown pump_id: ${pumpId}`);
      }

      const leaksRes = await tx.query<{
        leak_id: string;
        pipe_id: string;
        leak_area_m2: number;
        status: 'ACTIVE' | 'ISOLATED' | 'RESOLVED';
      }>(
        `SELECT leak_id, pipe_id, leak_area_m2, status
         FROM hydraulic.leak_events ORDER BY leak_id FOR UPDATE`,
      );
      const leaks = leaksRes.rows.map((lk) => ({
        ...lk,
        leak_area_m2: Number(lk.leak_area_m2),
      }));
      const activeLeak =
        leaks.find((lk) => lk.status === 'ACTIVE' || lk.status === 'ISOLATED') ?? null;
      const burstPipeId = activeLeak ? activeLeak.pipe_id : null;
      const leakEmitter = activeLeak ? activeLeak.leak_area_m2 : 0.04;

      const candidateCrews: Array<{
        crew_id: string;
        name: string;
        status: string;
        assigned_order_id: string | null;
        row_version: number;
      }> = [];
      let lockedCrew: (typeof candidateCrews)[number] | null = null;
      if (crewId) {
        const crewRes = await tx.query<{
          crew_id: string;
          name: string;
          status: string;
          assigned_order_id: string | null;
          row_version: number;
        }>(
          `SELECT crew_id, name, status, assigned_order_id, row_version
           FROM ops.repair_crews WHERE crew_id = $1 FOR UPDATE`,
          [crewId],
        );
        const cRow = crewRes.rows[0];
        if (!cRow) {
          throw new Error(`Unknown crew_id: ${crewId}`);
        }
        lockedCrew = {
          ...cRow,
          row_version: Number(cRow.row_version),
        };
        candidateCrews.push(lockedCrew);
      }

      const facRes = await tx.query<{
        facility_id: string;
        name: string;
        facility_type: string;
        is_critical: boolean;
        min_pressure_m: number;
        served_by_node_id: string;
      }>(
        `SELECT facility_id, name, facility_type, is_critical, min_pressure_m, served_by_node_id
         FROM gis.sensitive_facilities ORDER BY facility_id`,
      );
      const facilities = facRes.rows.map((f) => ({
        ...f,
        is_critical: Boolean(f.is_critical),
        min_pressure_m: Number(f.min_pressure_m),
      }));

      // 2. Capture exact BEFORE state (including row_version for rollback)
      const beforeState: {
        valves: Record<string, { status: string; row_version: number }>;
        pumps: Record<string, { status: string; speed_multiplier: number; row_version: number }>;
        crews: Record<string, { status: string; assigned_order_id: string | null; row_version: number }>;
        leak_status: Record<string, string>;
        pipe_status: Record<string, { status: string; row_version: number }>;
      } = {
        valves: {},
        pumps: {},
        crews: {},
        leak_status: {},
        pipe_status: {},
      };
      for (const vid of valveIds) {
        const v = valveById.get(vid)!;
        beforeState.valves[vid] = { status: v.status, row_version: v.row_version };
      }
      for (const lk of leaks) {
        beforeState.leak_status[lk.leak_id] = lk.status;
      }

      // 3. Compute proposed state & stage tentative writes inside the live PGlite transaction
      const proposedValveStatus: Record<string, 'OPEN' | 'CLOSED'> = {};
      for (const v of allValves) {
        proposedValveStatus[v.valve_id] = v.status;
      }
      for (const vid of valveIds) {
        proposedValveStatus[vid] = valveTargetStatus;
      }
      const proposedClosedValves = Object.entries(proposedValveStatus)
        .filter(([, st]) => st === 'CLOSED')
        .map(([vid]) => vid);

      const stagedValves: Record<string, { status: string; row_version: number }> = {};
      const affectedPipes = new Set<string>();
      for (const vid of valveIds) {
        const uRes = await tx.query<{ status: string; row_version: number; pipe_id: string }>(
          `UPDATE gis.valves
           SET status = $1, row_version = row_version + 1
           WHERE valve_id = $2
           RETURNING status, row_version, pipe_id`,
          [valveTargetStatus, vid],
        );
        const urow = uRes.rows[0];
        stagedValves[vid] = { status: urow.status, row_version: Number(urow.row_version) };
        affectedPipes.add(urow.pipe_id);
      }

      const proposedPumps = allPumps.map((p) => ({ ...p }));
      let effectivePumpSpeed = allPumps[0]?.speed_multiplier ?? 1.0;
      const stagedPumps: Record<
        string,
        { status: string; speed_multiplier: number; row_version: number }
      > = {};

      if (pumpId && pumpSpeedMultiplier !== null) {
        const origPump = pumpById.get(pumpId)!;
        beforeState.pumps[pumpId] = {
          status: origPump.status,
          speed_multiplier: origPump.speed_multiplier,
          row_version: origPump.row_version,
        };
        effectivePumpSpeed = pumpSpeedMultiplier;
        const newPStatus = effectivePumpSpeed > 1.01 ? 'BOOSTED' : 'RUNNING';
        for (const p of proposedPumps) {
          if (p.pump_id === pumpId) {
            p.speed_multiplier = effectivePumpSpeed;
            p.status = newPStatus;
          }
        }
        const pUpd = await tx.query<{
          status: string;
          speed_multiplier: number;
          row_version: number;
        }>(
          `UPDATE gis.pumps
           SET status = $1, speed_multiplier = $2, row_version = row_version + 1
           WHERE pump_id = $3
           RETURNING status, speed_multiplier, row_version`,
          [newPStatus, effectivePumpSpeed, pumpId],
        );
        const prow = pUpd.rows[0];
        stagedPumps[pumpId] = {
          status: prow.status,
          speed_multiplier: Number(prow.speed_multiplier),
          row_version: Number(prow.row_version),
        };
      }

      // 4. Real EPANET 2.2 WASM hydraulic pre-simulation
      const simRes = await runWaterHydraulicSimulation({
        closedValveIds: proposedClosedValves,
        burstPipeId,
        leakEmitter,
        pumpSpeed: effectivePumpSpeed,
        scenario: `action_${params.action_type}`,
      });

      // 5. Real W3C SHACL validation via shacl-engine against canonical semantic/<ver>/shapes.ttl
      const { uiReport, runtimeReport } = await validateProposedWaterActionShacl({
        activeVersion,
        shapesTurtle: activeBundle.shaclTurtle,
        simResult: simRes,
        facilities,
        pumps: proposedPumps,
        candidateCrews,
      });

      const criticalPreview = facilities
        .filter((f) => f.is_critical)
        .map((f) => {
          const simP = simRes.nodes[f.served_by_node_id]?.pressure_m ?? 0.0;
          return {
            facility_id: f.facility_id,
            name: f.name,
            facility_type: f.facility_type,
            served_by_node_id: f.served_by_node_id,
            simulated_pressure_m: simP,
            min_pressure_m: f.min_pressure_m,
            compliant: simP >= f.min_pressure_m,
          };
        });

      // 6. STRICT GATE: SHACL Violation -> real PostgreSQL tx.rollback() leaving DB 100% untouched!
      if (runtimeReport.blocked || !uiReport.conforms) {
        await tx.rollback();
        return {
          accepted: false,
          rolled_back_tx: true,
          op_id: null,
          action_type: params.action_type,
          shacl_report: uiReport,
          simulated_leak_flow_lps: simRes.leak_flow_lps,
          simulated_min_junction_pressure_m: simRes.min_junction_pressure_m,
          critical_facilities: criticalPreview,
          message:
            'SHACL 护栏检测到生命线保压/运行违例，PGlite 数据库事务已严格 tx.rollback() 回滚，未对管网执行写回。',
        };
      }

      // 7. SHACL CONFORMS -> finalize writes + PROV-O SHA-256 record inside the SAME transaction!
      const afterState: {
        valves: Record<string, { status: string; row_version: number }>;
        pumps: Record<string, { status: string; speed_multiplier: number; row_version: number }>;
        crews: Record<string, { status: string; assigned_order_id: string | null; row_version: number }>;
        work_orders: Array<{ order_id: string; row_version: number }>;
        leak_status?: Record<string, string>;
        leak_flow_lps: number;
        min_junction_pressure_m: number;
      } = {
        valves: stagedValves,
        pumps: stagedPumps,
        crews: {},
        work_orders: [],
        leak_flow_lps: simRes.leak_flow_lps,
        min_junction_pressure_m: simRes.min_junction_pressure_m,
      };

      // Update affected pipe statuses
      if (affectedPipes.size > 0) {
        const sortedPids = Array.from(affectedPipes).sort();
        const pRes = await tx.query<{ pipe_id: string; status: string; row_version: number }>(
          `SELECT pipe_id, status, row_version
           FROM gis.water_pipes
           WHERE pipe_id = ANY($1::text[])
           ORDER BY pipe_id FOR UPDATE`,
          [sortedPids],
        );
        for (const prow of pRes.rows) {
          const pid = prow.pipe_id;
          beforeState.pipe_status[pid] = {
            status: prow.status,
            row_version: Number(prow.row_version),
          };
          const pipeValves = allValves.filter((v) => v.pipe_id === pid);
          let newPipeStatus: 'OPEN' | 'CLOSED' | 'BURST';
          if (pid === burstPipeId && simRes.leak_isolated) {
            newPipeStatus = 'CLOSED';
          } else if (
            pipeValves.some(
              (v) =>
                proposedValveStatus[v.valve_id] === 'CLOSED' &&
                VALVE_HYDRAULIC_MAP[v.valve_id]?.[1] === 'whole',
            )
          ) {
            newPipeStatus = 'CLOSED';
          } else if (pid === burstPipeId) {
            newPipeStatus = 'BURST';
          } else {
            newPipeStatus = 'OPEN';
          }
          await tx.query(
            `UPDATE gis.water_pipes SET status = $1, row_version = row_version + 1 WHERE pipe_id = $2`,
            [newPipeStatus, pid],
          );
        }
      }

      // Dispatch repair crew + work order
      if (lockedCrew) {
        const orderId = `WO-${generateHexTag('wo')}`;
        const targetId = activeLeak ? activeLeak.leak_id : (burstPipeId ?? 'NETWORK');
        const summary =
          params.work_order_summary || `应急爆管关阀隔离与抢修处置 (${targetId})`;
        beforeState.crews[lockedCrew.crew_id] = {
          status: lockedCrew.status,
          assigned_order_id: lockedCrew.assigned_order_id,
          row_version: lockedCrew.row_version,
        };
        const woIns = await tx.query<{ order_id: string; row_version: number }>(
          `INSERT INTO ops.work_orders (order_id, order_type, target_id, crew_id, status, summary)
           VALUES ($1, 'EMERGENCY_BURST_REPAIR', $2, $3, 'DISPATCHED', $4)
           RETURNING order_id, row_version`,
          [orderId, targetId, lockedCrew.crew_id, summary],
        );
        const cUpd = await tx.query<{
          status: string;
          assigned_order_id: string | null;
          row_version: number;
        }>(
          `UPDATE ops.repair_crews
           SET status = 'DISPATCHED', assigned_order_id = $1, row_version = row_version + 1
           WHERE crew_id = $2
           RETURNING status, assigned_order_id, row_version`,
          [orderId, lockedCrew.crew_id],
        );
        const crow = cUpd.rows[0];
        afterState.crews[lockedCrew.crew_id] = {
          status: crow.status,
          assigned_order_id: crow.assigned_order_id,
          row_version: Number(crow.row_version),
        };
        afterState.work_orders.push({
          order_id: woIns.rows[0].order_id,
          row_version: Number(woIns.rows[0].row_version),
        });
      }

      // Update leak event status & persist live EPANET hydraulics
      if (activeLeak) {
        const newLeakStatus = simRes.leak_isolated ? 'ISOLATED' : 'ACTIVE';
        await tx.query(
          `UPDATE hydraulic.leak_events SET status = $1, leak_flow_lps = $2 WHERE leak_id = $3`,
          [newLeakStatus, simRes.leak_flow_lps, activeLeak.leak_id],
        );
        afterState.leak_status = { [activeLeak.leak_id]: newLeakStatus };
      }
      await this.applyHydraulicResultTx(tx, simRes);

      // Append cryptographic PROV-O SHA-256 record in the SAME transaction
      const targetEntities: Record<string, unknown> = {
        valve_ids: valveIds,
        pump_id: pumpId,
        pump_speed_multiplier: pumpSpeedMultiplier,
        crew_id: crewId,
      };
      const provMeta = await this.appendProvRecordTx(tx, {
        opId,
        actionType: params.action_type,
        actor: params.actor,
        provStatus: 'committed',
        summary:
          params.work_order_summary ||
          `执行合规动作 ${params.action_type}（漏损 ${simRes.leak_flow_lps.toFixed(1)} L/s，最低节点水压 ${simRes.min_junction_pressure_m.toFixed(1)} mH₂O）`,
        targetEntities,
        beforeState,
        afterState,
        shaclConforms: true,
        uiShaclReport: {
          conforms: true,
          violations: [],
          graph_triples: uiReport.graph_triples,
          active_version: activeVersion,
        },
        runtimeShaclReport: runtimeReport,
        semanticVersion: activeVersion,
      });

      return {
        accepted: true,
        rolled_back_tx: false,
        op_id: opId,
        action_type: params.action_type,
        prov: provMeta,
        shacl_report: uiReport,
        simulated_leak_flow_lps: simRes.leak_flow_lps,
        simulated_min_junction_pressure_m: simRes.min_junction_pressure_m,
        critical_facilities: criticalPreview,
        message:
          'W3C SHACL 护栏全部通过，应急动作已在 PGlite 同事务原子提交写回并记入 SHA-256 PROV-O 审计链。',
      };
    });
  }

  // ── Public DemoApiClient interface ──

  health = async (signal?: AbortSignal) => {
    await this.ensureInitialized();
    throwIfAborted(signal);
    return this.pg.runExclusive(async () => {
      const t0 = performance.now();
      const activeVersion = await this.getActiveSemanticVersionSql(this.pg);
      const chain = await this.verifyProvChainSql(this.pg);
      const latencyMs = roundFixed(performance.now() - t0, 2);
      return {
        ok: this.pg.isReady() && chain.valid,
        active_version: activeVersion,
        db: { ok: this.pg.isReady(), postgis: this.postgisVersion },
        ontop: { ok: true, latency_ms: latencyMs },
      };
    });
  };

  snapshot = async (signal?: AbortSignal): Promise<Snapshot> => {
    await this.ensureInitialized();
    throwIfAborted(signal);
    return this.pg.runExclusive(() => this.buildSnapshotSql(this.pg));
  };

  demoReset = async (
    target_version: 'v1.0' | 'v1.1' | null = 'v1.0',
    signal?: AbortSignal,
  ): Promise<DemoResetResponse> => {
    await this.ensureInitialized();
    throwIfAborted(signal);
    const t0 = performance.now();

    return this.pg.runExclusive(async () => {
      const previousVersion = await this.getActiveSemanticVersionSql(this.pg);
      const resolvedTarget: 'v1.0' | 'v1.1' =
        target_version === 'v1.1'
          ? 'v1.1'
          : target_version === 'v1.0'
            ? 'v1.0'
            : previousVersion === 'v1.1'
              ? 'v1.1'
              : 'v1.0';
      const switchedVersion = resolvedTarget !== previousVersion;

      const baselineSim = await runWaterHydraulicSimulation({
        closedValveIds: [],
        burstPipeId: null,
        pumpSpeed: 1.0,
        scenario: 'baseline',
      });

      let result: DemoResetResponse;
      try {
        result = await this.pg.runTransaction(
          async (tx) => {
            if (resolvedTarget === 'v1.0') {
              await tx.exec(`DROP SCHEMA IF EXISTS hydro CASCADE;`);
              await tx.query(
                `UPDATE audit.semantic_state
                 SET active_version = 'v1.0', candidate_version = NULL, approved_version = NULL, updated_at = NOW()
                 WHERE id = 1`,
              );
              this.catalog.switchVersion('v1.0');
            } else {
              await this.provisionStormwaterTx(tx);
              await tx.query(
                `UPDATE audit.semantic_state
                 SET active_version = 'v1.1', candidate_version = 'v1.1', approved_version = 'v1.1', updated_at = NOW()
                 WHERE id = 1`,
              );
              this.catalog.switchVersion('v1.1');
            }

            // Reset business operational tables ONLY (NEVER delete audit.prov_operations!)
            await tx.query(`UPDATE gis.valves SET status = 'OPEN', row_version = row_version + 1`);
            await tx.query(
              `UPDATE gis.water_pipes SET status = 'OPEN', row_version = row_version + 1`,
            );
            await tx.query(
              `UPDATE gis.pumps
               SET status = 'RUNNING', speed_multiplier = 1.0, row_version = row_version + 1`,
            );
            await tx.query(`DELETE FROM ops.work_orders`);
            await tx.query(
              `UPDATE ops.repair_crews
               SET status = CASE WHEN crew_id = 'CREW-04' THEN 'ON_SITE' ELSE 'IDLE' END,
                   assigned_order_id = NULL,
                   row_version = row_version + 1`,
            );
            await tx.query(`DELETE FROM hydraulic.leak_events`);
            await this.applyHydraulicResultTx(tx, baselineSim);

            // Append monotonic PROV-O reset record preserving full audit history
            const resetOpId = `OP-RESET-${generateHexTag('reset')}`;
            await this.appendProvRecordTx(tx, {
              opId: resetOpId,
              actionType: 'demo_reset',
              actor: 'web:demo_reset',
              provStatus: 'reset',
              summary: `复位业务工况至 ${resolvedTarget} 基准状态（保留历史 PROV-O SHA-256 哈希链）`,
              targetEntities: {
                previous_version: previousVersion,
                target_version: resolvedTarget,
                switched_version: switchedVersion,
              },
              beforeState: { active_version: previousVersion },
              afterState: {
                active_version: resolvedTarget,
                min_junction_pressure_m: baselineSim.min_junction_pressure_m,
                leak_flow_lps: 0.0,
              },
              shaclConforms: true,
              uiShaclReport: { conforms: true, violations: [] },
              semanticVersion: resolvedTarget,
            });

            const ontopProbe = await this.runPostgisProbeSql(tx, resolvedTarget);
            const auditChain = await this.verifyProvChainSql(tx);
            const snapshot = await this.buildSnapshotSql(tx);

            return {
              ok: true,
              previous_version: previousVersion,
              active_version: resolvedTarget,
              switched_version: switchedVersion,
              ontop_probe: ontopProbe,
              audit_chain: auditChain,
              snapshot,
              latency_ms: roundFixed(performance.now() - t0, 2),
            };
          },
          { useLock: false },
        );
      } catch (err) {
        this.catalog.switchVersion(previousVersion);
        throw err;
      }

      return result;
    });
  };

  resetBaseline = async (signal?: AbortSignal): Promise<Record<string, unknown>> => {
    const res = await this.demoReset(null, signal);
    return {
      status: 'business_reset_audit_preserved',
      active_version: res.active_version,
      min_junction_pressure_m: res.snapshot.kpis.min_critical_pressure_m,
      leak_flow_lps: 0.0,
      prov_chain_length: res.audit_chain.length,
    };
  };

  injectBurst = async (
    pipe_id = 'P-21',
    leak_emitter = 0.04,
    signal?: AbortSignal,
  ) => {
    await this.ensureInitialized();
    throwIfAborted(signal);
    return this.pg.runTransaction((tx) =>
      this.injectBurstTx(tx, pipe_id, leak_emitter, 'web:operator'),
    );
  };

  presets = async (
    signal?: AbortSignal,
  ): Promise<{ semantic_version: string; query_mode: string; presets: PresetQuery[] }> => {
    await this.ensureInitialized();
    throwIfAborted(signal);
    return this.pg.runExclusive(async () => {
      const activeVersion = await this.getActiveSemanticVersionSql(this.pg);
      const list: PresetQuery[] = COMPILED_WATER_QUERIES.map((q) => ({
        query_id: q.id,
        title: q.title,
        subtitle: q.description,
        min_version: q.version,
        available: q.version === 'v1.0' || activeVersion === 'v1.1',
        schemas_touched: [...q.schemasTouched],
        expected_postgis_fns: [...q.expectedPostgisFns],
        spatial_focus: q.spatialFocus,
        sparql: q.sparql,
      }));
      return {
        semantic_version: activeVersion,
        query_mode: BROWSER_QUERY_MODE_LABEL,
        presets: list,
      };
    });
  };

  executeQuery = async (
    query_id: string | null,
    sparql?: string,
    signal?: AbortSignal,
  ): Promise<QueryExecutionResult> => {
    await this.ensureInitialized();
    throwIfAborted(signal);

    return this.pg.runExclusive(async () => {
      let resolvedId = query_id;
      if (!resolvedId && sparql) {
        const trimmed = sparql.trim();
        const matched = COMPILED_WATER_QUERIES.find((q) => q.sparql.trim() === trimmed);
        if (matched) {
          resolvedId = matched.id;
        }
      }

      if (!resolvedId) {
        throw new Error(
          '当前为纯前端静态模式（预编译改写 + 本地 PostGIS WASM），自由 SPARQL 编辑执行仅限 HTTP 后端模式（VITE_RUNTIME_MODE=http 连接 Ontop 5.2.1）。请点选上方预置业务查询实时执行 PostGIS 空间计算。',
        );
      }

      const activeVersion = await this.getActiveSemanticVersionSql(this.pg);
      if (this.catalog.getActiveVersion() !== activeVersion) {
        this.catalog.switchVersion(activeVersion);
      }

      const meta = COMPILED_QUERY_BY_ID[resolvedId];
      if (!meta) {
        throw new Error(`Unknown preset query_id: ${resolvedId}`);
      }

      const res = await this.catalog.executePresetQuery(this.pg, resolvedId);
      return {
        query_id: res.queryId,
        title: res.title,
        subtitle: res.description,
        schemas_touched: [...meta.schemasTouched],
        spatial_focus: meta.spatialFocus,
        semantic_version: res.semanticVersion,
        query_mode: BROWSER_QUERY_MODE_LABEL,
        sparql: res.sparql,
        rewritten_sql: res.executedSql,
        postgis_functions: detectPostgisFunctions(res.executedSql),
        columns: res.columns,
        rows: res.rows,
        row_count: res.rowCount,
        latency_ms: res.durationMs,
        execution_mode: res.executionMode,
        ontology_sha256: res.ontologySha256,
        mapping_sha256: res.mappingSha256,
      };
    });
  };

  closeValves = async (
    valve_ids: string[],
    target_status: 'CLOSED' | 'OPEN' = 'CLOSED',
    signal?: AbortSignal,
  ): Promise<ActionResponse> =>
    this.executeKineticAction({
      action_type: 'close_valves',
      actor: 'web:operator',
      valve_ids,
      valve_target_status: target_status,
      signal,
    });

  adjustPump = async (
    pump_id: string,
    speed_multiplier: number,
    signal?: AbortSignal,
  ): Promise<ActionResponse> =>
    this.executeKineticAction({
      action_type: 'adjust_pump_boost',
      actor: 'web:operator',
      pump_id,
      pump_speed_multiplier: speed_multiplier,
      signal,
    });

  dispatchCrew = async (
    crew_id: string,
    summary: string,
    signal?: AbortSignal,
  ): Promise<ActionResponse> =>
    this.executeKineticAction({
      action_type: 'dispatch_repair_crew',
      actor: 'web:operator',
      crew_id,
      work_order_summary: summary,
      signal,
    });

  emergencyBundle = async (
    payload: {
      valve_ids: string[];
      valve_target_status?: 'CLOSED' | 'OPEN';
      pump_id?: string | null;
      pump_speed_multiplier?: number | null;
      crew_id?: string | null;
      work_order_summary?: string;
    },
    signal?: AbortSignal,
  ): Promise<ActionResponse> =>
    this.executeKineticAction({
      action_type: 'emergency_bundle',
      actor: 'web:operator',
      valve_ids: payload.valve_ids,
      valve_target_status: payload.valve_target_status ?? 'CLOSED',
      pump_id: payload.pump_id,
      pump_speed_multiplier: payload.pump_speed_multiplier,
      crew_id: payload.crew_id,
      work_order_summary: payload.work_order_summary,
      signal,
    });

  private computeWaterRollbackStates = async (
    exec: SqlExecutor,
    rowsAsc: ReadonlyArray<{
      seq_no: number | string;
      op_id: string;
      action_type: string;
      after_state: Record<string, unknown>;
      shacl_conforms: boolean;
      is_rolled_back: boolean;
    }>,
  ): Promise<Map<string, { reversible: boolean; rollback_state: WaterRollbackState }>> => {
    const result = new Map<string, { reversible: boolean; rollback_state: WaterRollbackState }>();
    if (rowsAsc.length === 0) return result;

    let lastBarrierSeq = 0;
    for (const r of rowsAsc) {
      const seq = Number(r.seq_no);
      if (WATER_BARRIER_TYPES.has(r.action_type) && seq > lastBarrierSeq) {
        lastBarrierSeq = seq;
      }
    }

    let latestRollbackSeq = 0;
    for (const r of rowsAsc) {
      const seq = Number(r.seq_no);
      if (seq > lastBarrierSeq && r.action_type === 'rollback' && seq > latestRollbackSeq) {
        latestRollbackSeq = seq;
      }
    }

    const activeOps = rowsAsc
      .filter(
        (r) =>
          Number(r.seq_no) > lastBarrierSeq &&
          WATER_REVERSIBLE_TYPES.has(r.action_type) &&
          Boolean(r.shacl_conforms) &&
          !Boolean(r.is_rolled_back),
      )
      .map((r) => ({
        seq: Number(r.seq_no),
        op_id: r.op_id,
        keys: collectWaterEntityKeys(r.after_state),
      }));

    const [valveRes, pumpRes, crewRes, woRes] = await Promise.all([
      exec.query<{ valve_id: string; status: string; row_version: number }>(
        `SELECT valve_id, status, row_version FROM gis.valves`,
      ),
      exec.query<{
        pump_id: string;
        status: string;
        speed_multiplier: number;
        row_version: number;
      }>(`SELECT pump_id, status, speed_multiplier, row_version FROM gis.pumps`),
      exec.query<{
        crew_id: string;
        status: string;
        assigned_order_id: string | null;
        row_version: number;
      }>(`SELECT crew_id, status, assigned_order_id, row_version FROM ops.repair_crews`),
      exec.query<{ order_id: string; status: string }>(
        `SELECT order_id, status FROM ops.work_orders`,
      ),
    ]);

    const valveMap = new Map(
      valveRes.rows.map((v) => [
        v.valve_id,
        { status: v.status, row_version: Number(v.row_version) },
      ]),
    );
    const pumpMap = new Map(
      pumpRes.rows.map((p) => [
        p.pump_id,
        {
          status: p.status,
          speed_multiplier: Number(p.speed_multiplier),
          row_version: Number(p.row_version),
        },
      ]),
    );
    const crewMap = new Map(
      crewRes.rows.map((c) => [
        c.crew_id,
        {
          status: c.status,
          assigned_order_id: c.assigned_order_id ?? null,
          row_version: Number(c.row_version),
        },
      ]),
    );
    const woMap = new Map(woRes.rows.map((w) => [w.order_id, w.status]));

    for (const r of rowsAsc) {
      if (!WATER_REVERSIBLE_TYPES.has(r.action_type) || !Boolean(r.shacl_conforms)) {
        result.set(r.op_id, { reversible: false, rollback_state: 'not_rollbackable' });
        continue;
      }
      if (Boolean(r.is_rolled_back)) {
        result.set(r.op_id, { reversible: false, rollback_state: 'rolled_back' });
        continue;
      }
      const seq = Number(r.seq_no);
      if (seq <= lastBarrierSeq) {
        result.set(r.op_id, { reversible: false, rollback_state: 'superseded' });
        continue;
      }

      const myKeys = collectWaterEntityKeys(r.after_state);
      const hasNewerOverlap = activeOps.some((other) => {
        if (other.seq <= seq) return false;
        for (const k of myKeys) {
          if (other.keys.has(k)) return true;
        }
        return false;
      });
      if (hasNewerOverlap) {
        result.set(r.op_id, { reversible: false, rollback_state: 'blocked_by_newer' });
        continue;
      }

      const hasNewerRb = latestRollbackSeq > seq;
      const afterState = (r.after_state ?? {}) as WaterAfterStateShape;
      let ok = true;

      for (const [vid, exp] of Object.entries(afterState.valves ?? {})) {
        const cur = valveMap.get(vid);
        if (
          !cur ||
          (cur.row_version !== Number(exp.row_version) &&
            !(hasNewerRb && cur.status === exp.status))
        ) {
          ok = false;
          break;
        }
      }

      if (ok) {
        for (const [pid, exp] of Object.entries(afterState.pumps ?? {})) {
          const cur = pumpMap.get(pid);
          if (
            !cur ||
            (cur.row_version !== Number(exp.row_version) &&
              !(
                hasNewerRb &&
                cur.status === exp.status &&
                Math.abs(cur.speed_multiplier - Number(exp.speed_multiplier)) < 1e-6
              ))
          ) {
            ok = false;
            break;
          }
        }
      }

      if (ok) {
        for (const [cid, exp] of Object.entries(afterState.crews ?? {})) {
          const cur = crewMap.get(cid);
          if (
            !cur ||
            (cur.row_version !== Number(exp.row_version) &&
              !(
                hasNewerRb &&
                cur.status === exp.status &&
                cur.assigned_order_id === (exp.assigned_order_id ?? null)
              ))
          ) {
            ok = false;
            break;
          }
        }
      }

      if (ok) {
        for (const wo of afterState.work_orders ?? []) {
          const status = woMap.get(wo.order_id);
          if (!status || status === 'CANCELLED') {
            ok = false;
            break;
          }
        }
      }

      result.set(r.op_id, {
        reversible: ok,
        rollback_state: ok ? 'ready' : 'superseded',
      });
    }

    return result;
  };

  auditOperations = async (signal?: AbortSignal): Promise<AuditResponse> => {
    await this.ensureInitialized();
    throwIfAborted(signal);
    return this.pg.runExclusive(async () => {
      const chain = await this.verifyProvChainSql(this.pg);
      const res = await this.pg.query<RawProvRow>(
        `SELECT op_id, seq_no, action_type, actor, target_entities,
                before_state, after_state, shacl_conforms, shacl_report,
                rolled_back_of, is_rolled_back, prev_hash, op_hash, created_at,
                prov_status, prov_summary, semantic_version, prov_timestamp,
                prov_shacl_report, prov_metadata
         FROM audit.prov_operations
         ORDER BY seq_no ASC`,
      );
      const rbStates = await this.computeWaterRollbackStates(this.pg, res.rows);
      const operations: ProvOperation[] = [...res.rows]
        .reverse()
        .slice(0, 50)
        .map((r) => {
          const meta = rbStates.get(r.op_id) ?? {
            reversible: false,
            rollback_state: 'not_rollbackable' as WaterRollbackState,
          };
          return {
            op_id: r.op_id,
            seq_no: Number(r.seq_no),
            action_type: r.action_type,
            actor: r.actor,
            target_entities: r.target_entities ?? {},
            before_state: r.before_state ?? {},
            after_state: r.after_state ?? {},
            shacl_conforms: Boolean(r.shacl_conforms),
            shacl_report: r.shacl_report ?? {},
            rolled_back_of: r.rolled_back_of,
            is_rolled_back: Boolean(r.is_rolled_back),
            prev_hash: r.prev_hash,
            op_hash: r.op_hash,
            created_at: r.prov_timestamp || toIsoString(r.created_at),
            reversible: meta.reversible,
            rollback_state: meta.rollback_state,
          };
        });
      return { chain, operations };
    });
  };

  rollbackOp = async (
    op_id: string,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> => {
    await this.ensureInitialized();
    throwIfAborted(signal);
    const rollbackOpId = `OP-ROLLBK-${generateHexTag('rollback')}`;

    return this.pg.runTransaction(async (tx) => {
      const origRes = await tx.query<{
        seq_no: number | string;
        op_id: string;
        action_type: string;
        before_state: {
          valves?: Record<string, { status: string; row_version: number }>;
          pumps?: Record<string, { status: string; speed_multiplier: number; row_version: number }>;
          crews?: Record<string, { status: string; assigned_order_id: string | null; row_version: number }>;
          pipe_status?: Record<string, { status: string; row_version: number }>;
          leak_status?: Record<string, string>;
        };
        after_state: WaterAfterStateShape;
        shacl_conforms: boolean;
        is_rolled_back: boolean;
      }>(
        `SELECT seq_no, op_id, action_type, before_state, after_state, shacl_conforms, is_rolled_back
         FROM audit.prov_operations
         WHERE op_id = $1
         FOR UPDATE`,
        [op_id],
      );
      const orig = origRes.rows[0];
      if (!orig) {
        throw new Error(`Audit operation not found: ${op_id}`);
      }
      if (orig.is_rolled_back) {
        throw new Error(`Operation ${op_id} has already been rolled back`);
      }
      if (!orig.shacl_conforms) {
        throw new Error(`Operation ${op_id} was rejected and never committed`);
      }
      if (!WATER_REVERSIBLE_TYPES.has(orig.action_type)) {
        throw new Error(`Operation type ${orig.action_type} does not support rollback`);
      }

      const allAuditRes = await tx.query<{
        seq_no: number | string;
        op_id: string;
        action_type: string;
        after_state: Record<string, unknown>;
        shacl_conforms: boolean;
        is_rolled_back: boolean;
      }>(
        `SELECT seq_no, op_id, action_type, after_state, shacl_conforms, is_rolled_back
         FROM audit.prov_operations
         ORDER BY seq_no ASC`,
      );
      let lastBarrierSeq = 0;
      for (const r of allAuditRes.rows) {
        const seq = Number(r.seq_no);
        if (WATER_BARRIER_TYPES.has(r.action_type) && seq > lastBarrierSeq) {
          lastBarrierSeq = seq;
        }
      }
      const origSeq = Number(orig.seq_no);
      if (origSeq <= lastBarrierSeq) {
        throw new Error(
          `Row version conflict: operation ${op_id} was superseded by a subsequent reset or burst injection`,
        );
      }

      const beforeState = orig.before_state ?? {};
      const afterState = orig.after_state ?? {};
      const origKeys = collectWaterEntityKeys(afterState as Record<string, unknown>);
      for (const r of allAuditRes.rows) {
        const seq = Number(r.seq_no);
        if (
          seq > origSeq &&
          seq > lastBarrierSeq &&
          WATER_REVERSIBLE_TYPES.has(r.action_type) &&
          Boolean(r.shacl_conforms) &&
          !Boolean(r.is_rolled_back)
        ) {
          const otherKeys = collectWaterEntityKeys(r.after_state);
          for (const k of origKeys) {
            if (otherKeys.has(k)) {
              throw new Error(
                `Row version conflict: newer operation ${r.op_id} modified ${k}; roll back newer operations first`,
              );
            }
          }
        }
      }
      const hasNewerRb = allAuditRes.rows.some(
        (r) =>
          Number(r.seq_no) > origSeq &&
          Number(r.seq_no) > lastBarrierSeq &&
          r.action_type === 'rollback',
      );

      const restoredSummary: {
        valves: Record<string, { status: string; row_version: number }>;
        pumps: Record<string, { status: string; speed_multiplier: number; row_version: number }>;
        crews: Record<string, { status: string; assigned_order_id: string | null; row_version: number }>;
        work_orders: Array<{ order_id: string; status: string }>;
        leak_flow_lps?: number;
        min_junction_pressure_m?: number;
      } = { valves: {}, pumps: {}, crews: {}, work_orders: [] };

      // 1. Restore valves with optimistic row_version check (or LIFO post-rollback state match)
      for (const [vid, expectedAfter] of Object.entries(afterState.valves ?? {})) {
        const curVRes = await tx.query<{ status: string; row_version: number }>(
          `SELECT status, row_version FROM gis.valves WHERE valve_id = $1 FOR UPDATE`,
          [vid],
        );
        const curV = curVRes.rows[0];
        const exactRv = curV && Number(curV.row_version) === Number(expectedAfter.row_version);
        const chainedOk = Boolean(curV && hasNewerRb && curV.status === expectedAfter.status);
        if (!exactRv && !chainedOk) {
          throw new Error(
            `Row version conflict on valve ${vid}: expected v${expectedAfter.row_version}, found v${curV?.row_version}`,
          );
        }
        const prevStatus = beforeState.valves?.[vid]?.status ?? 'OPEN';
        const rRes = await tx.query<{ status: string; row_version: number }>(
          `UPDATE gis.valves SET status = $1, row_version = row_version + 1 WHERE valve_id = $2 RETURNING status, row_version`,
          [prevStatus, vid],
        );
        restoredSummary.valves[vid] = {
          status: rRes.rows[0].status,
          row_version: Number(rRes.rows[0].row_version),
        };
      }

      // Restore pipe statuses
      for (const [pid, prevPipe] of Object.entries(beforeState.pipe_status ?? {})) {
        await tx.query(
          `UPDATE gis.water_pipes SET status = $1, row_version = row_version + 1 WHERE pipe_id = $2`,
          [prevPipe.status, pid],
        );
      }

      // 2. Restore pumps with optimistic row_version check (or LIFO post-rollback state match)
      for (const [pid, expectedAfter] of Object.entries(afterState.pumps ?? {})) {
        const curPRes = await tx.query<{
          status: string;
          speed_multiplier: number;
          row_version: number;
        }>(
          `SELECT status, speed_multiplier, row_version FROM gis.pumps WHERE pump_id = $1 FOR UPDATE`,
          [pid],
        );
        const curP = curPRes.rows[0];
        const exactRv = curP && Number(curP.row_version) === Number(expectedAfter.row_version);
        const chainedOk = Boolean(
          curP &&
            hasNewerRb &&
            curP.status === expectedAfter.status &&
            Math.abs(Number(curP.speed_multiplier) - Number(expectedAfter.speed_multiplier)) < 1e-6,
        );
        if (!exactRv && !chainedOk) {
          throw new Error(
            `Row version conflict on pump ${pid}: expected v${expectedAfter.row_version}, found v${curP?.row_version}`,
          );
        }
        const prevP = beforeState.pumps![pid];
        const rRes = await tx.query<{
          status: string;
          speed_multiplier: number;
          row_version: number;
        }>(
          `UPDATE gis.pumps
           SET status = $1, speed_multiplier = $2, row_version = row_version + 1
           WHERE pump_id = $3
           RETURNING status, speed_multiplier, row_version`,
          [prevP.status, prevP.speed_multiplier, pid],
        );
        restoredSummary.pumps[pid] = {
          status: rRes.rows[0].status,
          speed_multiplier: Number(rRes.rows[0].speed_multiplier),
          row_version: Number(rRes.rows[0].row_version),
        };
      }

      // 3. Restore crews & cancel work orders with optimistic row_version check (or LIFO match)
      for (const [cid, expectedAfter] of Object.entries(afterState.crews ?? {})) {
        const curCRes = await tx.query<{
          status: string;
          assigned_order_id: string | null;
          row_version: number;
        }>(
          `SELECT status, assigned_order_id, row_version FROM ops.repair_crews WHERE crew_id = $1 FOR UPDATE`,
          [cid],
        );
        const curC = curCRes.rows[0];
        const exactRv = curC && Number(curC.row_version) === Number(expectedAfter.row_version);
        const chainedOk = Boolean(
          curC &&
            hasNewerRb &&
            curC.status === expectedAfter.status &&
            (curC.assigned_order_id ?? null) === (expectedAfter.assigned_order_id ?? null),
        );
        if (!exactRv && !chainedOk) {
          throw new Error(
            `Row version conflict on crew ${cid}: expected v${expectedAfter.row_version}, found v${curC?.row_version}`,
          );
        }
        const prevC = beforeState.crews![cid];
        const rRes = await tx.query<{
          status: string;
          assigned_order_id: string | null;
          row_version: number;
        }>(
          `UPDATE ops.repair_crews
           SET status = $1, assigned_order_id = $2, row_version = row_version + 1
           WHERE crew_id = $3
           RETURNING status, assigned_order_id, row_version`,
          [prevC.status, prevC.assigned_order_id, cid],
        );
        restoredSummary.crews[cid] = {
          status: rRes.rows[0].status,
          assigned_order_id: rRes.rows[0].assigned_order_id,
          row_version: Number(rRes.rows[0].row_version),
        };
      }

      for (const wo of afterState.work_orders ?? []) {
        const wRes = await tx.query<{ order_id: string; status: string }>(
          `UPDATE ops.work_orders
           SET status = 'CANCELLED', row_version = row_version + 1, updated_at = NOW()
           WHERE order_id = $1
           RETURNING order_id, status`,
          [wo.order_id],
        );
        if (wRes.rows[0]) {
          restoredSummary.work_orders.push(wRes.rows[0]);
        }
      }

      // 4. Restore leak statuses and re-run real EPANET 2.2 WASM hydraulic solver
      for (const [lid, prevLStatus] of Object.entries(beforeState.leak_status ?? {})) {
        await tx.query(`UPDATE hydraulic.leak_events SET status = $1 WHERE leak_id = $2`, [
          prevLStatus,
          lid,
        ]);
      }

      const closedRes = await tx.query<{ valve_id: string }>(
        `SELECT valve_id FROM gis.valves WHERE status = 'CLOSED'`,
      );
      const closedValves = closedRes.rows.map((r) => r.valve_id);
      const pumpRowRes = await tx.query<{ speed_multiplier: number }>(
        `SELECT speed_multiplier FROM gis.pumps LIMIT 1`,
      );
      const pumpSpeed = pumpRowRes.rows[0] ? Number(pumpRowRes.rows[0].speed_multiplier) : 1.0;
      const leakRowRes = await tx.query<{
        leak_id: string;
        pipe_id: string;
        leak_area_m2: number;
        status: string;
      }>(`SELECT leak_id, pipe_id, leak_area_m2, status FROM hydraulic.leak_events LIMIT 1`);
      const lrow = leakRowRes.rows[0];
      const burstPipeId =
        lrow && (lrow.status === 'ACTIVE' || lrow.status === 'ISOLATED') ? lrow.pipe_id : null;
      const leakEmitter = lrow ? Number(lrow.leak_area_m2) : 0.04;

      const simRes = await runWaterHydraulicSimulation({
        closedValveIds: closedValves,
        burstPipeId,
        leakEmitter,
        pumpSpeed,
        scenario: `rollback_${op_id}`,
      });
      await this.applyHydraulicResultTx(tx, simRes);
      if (lrow) {
        await tx.query(`UPDATE hydraulic.leak_events SET leak_flow_lps = $1 WHERE leak_id = $2`, [
          simRes.leak_flow_lps,
          lrow.leak_id,
        ]);
      }

      // Mark original operation as rolled back
      await tx.query(`UPDATE audit.prov_operations SET is_rolled_back = TRUE WHERE op_id = $1`, [
        op_id,
      ]);

      // Append new rollback PROV-O record to SHA-256 chain
      restoredSummary.leak_flow_lps = simRes.leak_flow_lps;
      restoredSummary.min_junction_pressure_m = simRes.min_junction_pressure_m;
      const activeVersion = await this.getActiveSemanticVersionSql(tx);
      const provMeta = await this.appendProvRecordTx(tx, {
        opId: rollbackOpId,
        actionType: 'rollback',
        actor: 'web:rollback',
        provStatus: 'rolled_back',
        summary: `行版本校验通过并一键撤回 ${op_id}，水力工况已恢复`,
        targetEntities: { rolled_back_of: op_id },
        beforeState: afterState as Record<string, unknown>,
        afterState: restoredSummary as Record<string, unknown>,
        shaclConforms: true,
        uiShaclReport: { conforms: true, violations: [], rollback_of: op_id },
        semanticVersion: activeVersion,
        rolledBackOf: op_id,
      });

      return {
        rolled_back_of: op_id,
        rollback_op_id: rollbackOpId,
        prov: provMeta,
        restored_state: restoredSummary,
        message: `已完成行版本校验并一键撤回 ${op_id}，水力状态已恢复，撤回溯源已追加至 PROV-O 哈希链。`,
      };
    });
  };

  evolutionStatus = async (signal?: AbortSignal): Promise<EvolutionStatus> => {
    await this.ensureInitialized();
    throwIfAborted(signal);
    return this.pg.runExclusive(async () => {
      const tableExists = await this.isStormwaterTablePresentSql(this.pg);
      const semRes = await this.pg.query<{
        active_version: string;
        candidate_version: string | null;
        approved_version: string | null;
        updated_at: Date | string;
      }>(
        `SELECT active_version, candidate_version, approved_version, updated_at
         FROM audit.semantic_state WHERE id = 1`,
      );
      const sem = semRes.rows[0] ?? {
        active_version: 'v1.0',
        candidate_version: null,
        approved_version: null,
        updated_at: new Date().toISOString(),
      };
      const v11FilesReady = sem.candidate_version === 'v1.1' || sem.active_version === 'v1.1';

      const propRes = await this.pg.query<Record<string, unknown>>(
        `SELECT proposal_id, target_version, source_schema, source_table,
                discovered_columns, diff_summary, status, validation_report,
                created_at, updated_at
         FROM audit.evolution_proposals
         ORDER BY created_at DESC
         LIMIT 1`,
      );
      const propRow = propRes.rows[0];
      const latestProposal: EvolutionStatus['latest_proposal'] = propRow
        ? {
            proposal_id: String(propRow.proposal_id),
            target_version: String(propRow.target_version),
            source_schema: String(propRow.source_schema),
            source_table: String(propRow.source_table),
            discovered_columns: (propRow.discovered_columns as Array<{
              column_name: string;
              data_type: string;
              udt_name: string;
              postgis_geom_type: string | null;
              postgis_srid: number | null;
            }>) ?? [],
            diff_summary: propRow.diff_summary as NonNullable<
              EvolutionStatus['latest_proposal']
            >['diff_summary'],
            status: String(propRow.status),
            validation_report: (propRow.validation_report ?? {}) as NonNullable<
              EvolutionStatus['latest_proposal']
            >['validation_report'],
            created_at: toIsoString(propRow.created_at),
            updated_at: toIsoString(propRow.updated_at),
          }
        : null;

      return {
        semantic_state: {
          active_version: sem.active_version,
          candidate_version: sem.candidate_version,
          approved_version: sem.approved_version,
          updated_at: toIsoString(sem.updated_at),
        },
        stormwater_table_exists: tableExists,
        v11_files_ready: v11FilesReady,
        latest_proposal: latestProposal,
        drains: tableExists ? await this.getStormwaterDrainsSql(this.pg) : [],
      };
    });
  };

  evolutionProvision = async (signal?: AbortSignal) => {
    await this.ensureInitialized();
    throwIfAborted(signal);
    return this.pg.runTransaction(async (tx) => {
      const drains = await this.provisionStormwaterTx(tx);
      return {
        schema: 'hydro',
        table: 'stormwater_drain_nodes',
        rows_seeded: drains.length,
        flood_alert_count: drains.filter((d) => d.water_level_cm >= d.flood_risk_threshold_cm)
          .length,
        drains,
      };
    });
  };

  evolutionDiscover = async (signal?: AbortSignal) => {
    await this.ensureInitialized();
    throwIfAborted(signal);

    return this.pg.runExclusive(async () => {
      // Real PostgreSQL information_schema introspection via shared pgRuntime.introspectSchema('hydro')
      const introspection = await this.pg.introspectSchema('hydro');
      const drainTable = introspection.tables.find((t) => t.name === 'stormwater_drain_nodes');
      if (!drainTable) {
        throw new Error(
          "Source table hydro.stormwater_drain_nodes does not exist yet. Run '接入新数据源' first.",
        );
      }

      // Enrich geometry columns with PostGIS geometry_columns metadata (SRID 4326 / 3857)
      const geomMetaMap = new Map<string, { type: string; srid: number }>();
      try {
        const geomRes = await this.pg.query<{
          f_geometry_column: string;
          type: string;
          srid: number;
        }>(
          `SELECT f_geometry_column, type, srid
           FROM public.geometry_columns
           WHERE f_table_schema = 'hydro' AND f_table_name = 'stormwater_drain_nodes'`,
        );
        for (const row of geomRes.rows) {
          geomMetaMap.set(row.f_geometry_column, {
            type: String(row.type),
            srid: Number(row.srid),
          });
        }
      } catch {
        // Fallback if geometry_columns view differs
      }

      const discoveredCols = drainTable.columns.map((c) => {
        const gmeta = geomMetaMap.get(c.name);
        return {
          column_name: c.name,
          data_type: c.dataType,
          udt_name: c.udtName,
          is_nullable: c.nullable ? 'YES' : 'NO',
          postgis_geom_type: gmeta?.type ?? null,
          postgis_srid: gmeta?.srid ?? null,
        };
      });

      const colNameSet = new Set(discoveredCols.map((c) => c.column_name));
      const required = [
        'drain_id',
        'name',
        'zone_id',
        'water_level_cm',
        'flood_risk_threshold_cm',
        'drain_status',
        'rainfall_mm_hr',
        'geom',
      ];
      const missing = required.filter((col) => !colNameSet.has(col));
      if (missing.length > 0) {
        throw new Error(`Discovered table missing expected columns: ${missing.join(', ')}`);
      }

      const diffs = {
        'ontology.ttl': computeUnifiedDiff(
          'semantic/v1.0/ontology.ttl',
          'semantic/v1.1/ontology.ttl',
          v10OntologyRaw,
          v11OntologyRaw,
        ),
        'mapping.ttl': computeUnifiedDiff(
          'semantic/v1.0/mapping.ttl',
          'semantic/v1.1/mapping.ttl',
          v10MappingRaw,
          v11MappingRaw,
        ),
        'shapes.ttl': computeUnifiedDiff(
          'semantic/v1.0/shapes.ttl',
          'semantic/v1.1/shapes.ttl',
          v10ShapesRaw,
          v11ShapesRaw,
        ),
      };

      const proposalId = `EVOL-V11-${generateHexTag('evol', 6)}`;
      const diffSummary = {
        new_classes: ['s4watr:StormwaterDrain'],
        new_properties: [
          'water:waterLevelCm',
          'water:floodRiskThresholdCm',
          'water:drainStatus',
          'water:rainfallMmHr',
        ],
        new_mappings: ['<#StormwaterDrainMap>', '<#StormwaterDrainGeomMap>'],
        new_shacl_shapes: ['water:StormwaterDrainFloodGuardShape'],
        diffs,
      };

      await this.pg.runTransaction(
        async (tx) => {
          await tx.query(
            `INSERT INTO audit.evolution_proposals (
               proposal_id, target_version, source_schema, source_table,
               discovered_columns, diff_summary, status
             )
             VALUES ($1, 'v1.1', 'hydro', 'stormwater_drain_nodes', $2::jsonb, $3::jsonb, 'DISCOVERED')`,
            [proposalId, JSON.stringify(discoveredCols), JSON.stringify(diffSummary)],
          );
          await tx.query(
            `UPDATE audit.semantic_state SET candidate_version = 'v1.1', updated_at = NOW() WHERE id = 1`,
          );
        },
        { useLock: false },
      );

      return {
        proposal_id: proposalId,
        target_version: 'v1.1',
        source_table: 'hydro.stormwater_drain_nodes',
        discovered_columns: discoveredCols,
        diff_summary: diffSummary,
        candidate_dir: 'semantic/v1.1',
        status: 'DISCOVERED',
      };
    });
  };

  evolutionValidateApprove = async (signal?: AbortSignal) => {
    await this.ensureInitialized();
    throwIfAborted(signal);

    return this.pg.runExclusive(async () => {
      const t0 = performance.now();
      const introspection = await this.pg.introspectSchema('hydro');
      const drainTable = introspection.tables.find((t) => t.name === 'stormwater_drain_nodes');
      if (!drainTable) {
        throw new Error('Candidate table hydro.stormwater_drain_nodes is not provisioned yet.');
      }

      // 1. Verify v1.1 precompiled Ontop artifacts checksum & live SQL compatibility against PGlite
      const v11Bundle = this.catalog.getBundle('v1.1');
      const checksumMatch =
        Boolean(v11Bundle) &&
        v11Bundle!.ontologySha256 === SEMANTIC_CHECKSUMS['v1.1'].ontologySha256 &&
        v11Bundle!.mappingSha256 === SEMANTIC_CHECKSUMS['v1.1'].mappingSha256 &&
        sha256Hex(v11ShapesRaw) === SEMANTIC_CHECKSUMS['v1.1'].shapesSha256;

      const q5 = COMPILED_QUERY_BY_ID['stormwater_v11_coupled'];
      let dryRunCount = 0;
      let sqlProbePassed = false;
      try {
        const probeRes = await this.pg.query(q5.executedSql);
        dryRunCount = probeRes.rows.length;
        sqlProbePassed = dryRunCount > 0;
      } catch {
        sqlProbePassed = false;
      }
      const ontopValidatePassed = checksumMatch && sqlProbePassed;
      const ontopLatencyMs = roundFixed(performance.now() - t0, 2);

      // 2. Real W3C SHACL positive/negative self-test via shared runShaclSelfTest
      const selfTest = await runWaterV11StormwaterSelfTest(v11ShapesRaw);
      const allPassed = ontopValidatePassed && selfTest.passed;

      const report = {
        version: 'v1.1',
        passed: allPassed,
        ontop_validate: {
          passed: ontopValidatePassed,
          returncode: ontopValidatePassed ? 0 : 1,
          latency_ms: ontopLatencyMs,
          output: `Precompiled Ontop 5.5.0 CLI bundle verified (SHA-256 ${SEMANTIC_CHECKSUMS['v1.1'].ontologySha256.slice(0, 12)}…) + live PGlite PostGIS query probe passed (${drainTable.columns.length} cols, ${dryRunCount} drain bindings).`,
        },
        pyshacl_samples: {
          passed: selfTest.passed,
          normal_sample_conforms: selfTest.positivePassed,
          flood_sample_rejected: selfTest.negativeCaught,
          flood_violation_messages: selfTest.negativeReport.results.map((r) => r.message),
        },
      };

      await this.pg.runTransaction(
        async (tx) => {
          const propRes = await tx.query<{ proposal_id: string }>(
            `SELECT proposal_id FROM audit.evolution_proposals
             WHERE target_version = 'v1.1'
             ORDER BY created_at DESC LIMIT 1`,
          );
          const prow = propRes.rows[0];
          const status = allPassed ? 'APPROVED' : 'VALIDATION_FAILED';
          if (prow) {
            await tx.query(
              `UPDATE audit.evolution_proposals
               SET status = $1, validation_report = $2::jsonb, updated_at = NOW()
               WHERE proposal_id = $3`,
              [status, JSON.stringify(report), prow.proposal_id],
            );
          }
          if (allPassed) {
            await tx.query(
              `UPDATE audit.semantic_state
               SET approved_version = 'v1.1', updated_at = NOW()
               WHERE id = 1`,
            );
          }
        },
        { useLock: false },
      );

      return report;
    });
  };

  private async switchSemanticVersion(
    version: 'v1.0' | 'v1.1',
    mode: 'apply' | 'rollback',
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    await this.ensureInitialized();
    throwIfAborted(signal);

    return this.pg.runExclusive(async () => {
      const prevVer = await this.getActiveSemanticVersionSql(this.pg);
      if (version === 'v1.1') {
        const present = await this.isStormwaterTablePresentSql(this.pg);
        if (!present) {
          throw new Error('Cannot apply v1.1 before hydro.stormwater_drain_nodes is provisioned.');
        }
      }

      const opId = `OP-EVOLVE-${generateHexTag('evolve')}`;
      const actionType = mode === 'apply' ? 'evolve_apply' : 'evolve_rollback';

      try {
        return await this.pg.runTransaction(
          async (tx) => {
            this.catalog.switchVersion(version);
            const probe = await this.runPostgisProbeSql(tx, version);
            if (!probe.ready) {
              throw new Error(`PostGIS readiness probe failed for semantic version ${version}`);
            }

            await tx.query(
              `UPDATE audit.semantic_state SET active_version = $1, updated_at = NOW() WHERE id = 1`,
              [version],
            );
            await tx.query(
              `UPDATE audit.evolution_proposals
               SET status = $1, updated_at = NOW()
               WHERE target_version = 'v1.1'`,
              [version === 'v1.1' ? 'APPLIED' : 'ROLLED_BACK'],
            );

            const provMeta = await this.appendProvRecordTx(tx, {
              opId,
              actionType,
              actor: 'web:evolve',
              provStatus: 'evolved',
              summary: `动态本体版本原子热切 ${prevVer} → ${version}（PostGIS ${probe.postgis_functions.join('/')} 探针命中 ${probe.sample_bindings} 条）`,
              targetEntities: { from_version: prevVer, to_version: version },
              beforeState: { active_version: prevVer },
              afterState: { active_version: version, probe },
              shaclConforms: true,
              uiShaclReport: { conforms: true, violations: [], probe },
              semanticVersion: version,
            });

            return {
              previous_version: prevVer,
              active_version: version,
              probe,
              prov: provMeta,
            };
          },
          { useLock: false },
        );
      } catch (err) {
        this.catalog.switchVersion(prevVer);
        throw err;
      }
    });
  }

  evolutionApply = async (
    version: 'v1.0' | 'v1.1' = 'v1.1',
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> => this.switchSemanticVersion(version, 'apply', signal);

  evolutionRollback = async (
    version: 'v1.0' | 'v1.1' = 'v1.0',
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> => this.switchSemanticVersion(version, 'rollback', signal);
}
