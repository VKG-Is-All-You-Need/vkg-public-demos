-- =============================================================================
-- Urban Lifeline Smart Water Network VKG + GeoSPARQL Database Initialization
-- Single PostGIS 16 instance with multi-schema isolation:
--   gis       : Spatial water pipes, nodes, valves, pumps, sensitive buildings & zones
--   hydraulic : Live WNTR/EPANET simulation results & leak events
--   ops       : Municipal repair crews & emergency work orders
--   audit     : PROV-O SHA-256 hash-chained audit trail & semantic version state
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;

-- Create isolated database roles
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'ontop_ro') THEN
        CREATE ROLE ontop_ro LOGIN PASSWORD 'ontop_ro_pass';
    END IF;
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'app_rw') THEN
        CREATE ROLE app_rw LOGIN PASSWORD 'app_rw_pass';
    END IF;
END
$$;

-- Allow app_rw to create schemas (needed for online schema evolution e.g. hydro.*)
GRANT CREATE, CONNECT ON DATABASE water_vkg TO app_rw;
GRANT CONNECT ON DATABASE water_vkg TO ontop_ro;

-- Create multi-schema silos owned by app_rw
CREATE SCHEMA IF NOT EXISTS gis AUTHORIZATION app_rw;
CREATE SCHEMA IF NOT EXISTS hydraulic AUTHORIZATION app_rw;
CREATE SCHEMA IF NOT EXISTS ops AUTHORIZATION app_rw;
CREATE SCHEMA IF NOT EXISTS audit AUTHORIZATION app_rw;

-- =============================================================================
-- Schema: gis
-- =============================================================================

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

-- =============================================================================
-- Schema: hydraulic
-- =============================================================================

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

-- =============================================================================
-- Schema: ops
-- =============================================================================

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

-- =============================================================================
-- Schema: audit
-- =============================================================================

CREATE TABLE IF NOT EXISTS audit.prov_operations (
    op_id          TEXT PRIMARY KEY,
    seq_no         BIGSERIAL UNIQUE NOT NULL,
    action_type    TEXT NOT NULL,
    actor          TEXT NOT NULL,
    target_entities JSONB NOT NULL,
    before_state   JSONB NOT NULL,
    after_state    JSONB NOT NULL,
    shacl_conforms BOOLEAN NOT NULL,
    shacl_report   JSONB NOT NULL,
    rolled_back_of TEXT,
    is_rolled_back BOOLEAN NOT NULL DEFAULT FALSE,
    prev_hash      TEXT NOT NULL,
    op_hash        TEXT NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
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

-- Spatial indexes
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

-- Ownership and strict RBAC privileges
ALTER TABLE gis.service_zones OWNER TO app_rw;
ALTER TABLE gis.water_nodes OWNER TO app_rw;
ALTER TABLE gis.water_pipes OWNER TO app_rw;
ALTER TABLE gis.valves OWNER TO app_rw;
ALTER TABLE gis.pumps OWNER TO app_rw;
ALTER TABLE gis.sensitive_facilities OWNER TO app_rw;
ALTER TABLE hydraulic.node_telemetry OWNER TO app_rw;
ALTER TABLE hydraulic.pipe_telemetry OWNER TO app_rw;
ALTER TABLE hydraulic.leak_events OWNER TO app_rw;
ALTER TABLE ops.repair_crews OWNER TO app_rw;
ALTER TABLE ops.work_orders OWNER TO app_rw;
ALTER TABLE audit.prov_operations OWNER TO app_rw;
ALTER TABLE audit.semantic_state OWNER TO app_rw;
ALTER TABLE audit.evolution_proposals OWNER TO app_rw;

GRANT ALL PRIVILEGES ON SCHEMA gis, hydraulic, ops, audit TO app_rw;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA gis, hydraulic, ops, audit TO app_rw;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA gis, hydraulic, ops, audit TO app_rw;

-- Ontop read-only account: STRICTLY SELECT ONLY
GRANT USAGE ON SCHEMA gis, hydraulic, ops, audit, public TO ontop_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA gis, hydraulic, ops, audit TO ontop_ro;
GRANT SELECT ON public.spatial_ref_sys TO ontop_ro;
ALTER DEFAULT PRIVILEGES FOR ROLE app_rw IN SCHEMA gis, hydraulic, ops, audit
    GRANT SELECT ON TABLES TO ontop_ro;
