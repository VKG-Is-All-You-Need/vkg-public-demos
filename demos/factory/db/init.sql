-- Smart Factory Predictive Maintenance VKG Multi-Schema Initialization
-- Single PostgreSQL 16 instance with logical multi-schema data silos:
--   aas       : IEC 63278 Asset Administration Shell metadata & submodel elements (ingested via Eclipse BaSyx SDK)
--   telemetry : High-frequency sensor degradation time-series & latest RUL/health snapshot
--   mes       : Production lines, customer orders, deadlines & maintenance work orders
--   erp       : Spare parts inventory & certified maintenance technicians
--   audit     : PROV-O SHA-256 hash-chained operation log & semantic version registry
--   aas_ext   : Reserved extension schema for Act 3 Online Schema Evolution (energy_carbon_meters)

-- 1. Roles (least privilege separation: ontop_ro read-only, app_rw read-write)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ontop_ro') THEN
        CREATE ROLE ontop_ro LOGIN PASSWORD 'ontop_ro_pass';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_rw') THEN
        CREATE ROLE app_rw LOGIN PASSWORD 'app_rw_pass';
    END IF;
END
$$;

-- 2. Schemas
CREATE SCHEMA IF NOT EXISTS aas;
CREATE SCHEMA IF NOT EXISTS telemetry;
CREATE SCHEMA IF NOT EXISTS mes;
CREATE SCHEMA IF NOT EXISTS erp;
CREATE SCHEMA IF NOT EXISTS audit;
CREATE SCHEMA IF NOT EXISTS aas_ext AUTHORIZATION app_rw;

-- 3. MES Tables
CREATE TABLE IF NOT EXISTS mes.production_lines (
    line_id         TEXT PRIMARY KEY,
    line_name       TEXT NOT NULL,
    zone_code       TEXT NOT NULL,
    backup_line_id  TEXT,
    target_oee_pct  DOUBLE PRECISION NOT NULL DEFAULT 88.0
);

-- 4. AAS Tables (populated by parsing Eclipse BaSyx SDK IEC 63278 AAS v3 files)
CREATE TABLE IF NOT EXISTS aas.asset_shells (
    asset_id            TEXT PRIMARY KEY,
    aas_id              TEXT NOT NULL UNIQUE,
    id_short            TEXT NOT NULL,
    global_asset_id     TEXT NOT NULL,
    asset_name          TEXT NOT NULL,
    asset_type          TEXT NOT NULL,
    line_id             TEXT NOT NULL REFERENCES mes.production_lines(line_id),
    station_code        TEXT NOT NULL,
    manufacturer        TEXT NOT NULL,
    serial_number       TEXT NOT NULL,
    rated_power_kw      DOUBLE PRECISION NOT NULL,
    commissioned_year   INTEGER NOT NULL,
    backup_capable      BOOLEAN NOT NULL DEFAULT FALSE,
    aas_file_name       TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'RUNNING',
    row_version         INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS aas.submodel_elements (
    element_id              TEXT PRIMARY KEY,
    asset_id                TEXT NOT NULL REFERENCES aas.asset_shells(asset_id) ON DELETE CASCADE,
    submodel_id_short       TEXT NOT NULL,
    submodel_semantic_id    TEXT NOT NULL,
    id_short                TEXT NOT NULL,
    value_type              TEXT NOT NULL,
    element_value           TEXT NOT NULL,
    unit                    TEXT NOT NULL DEFAULT '',
    description             TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS aas.components_bom (
    component_id        TEXT PRIMARY KEY,
    asset_id            TEXT NOT NULL REFERENCES aas.asset_shells(asset_id) ON DELETE CASCADE,
    component_name      TEXT NOT NULL,
    part_sku            TEXT NOT NULL,
    criticality         TEXT NOT NULL,
    install_hours       DOUBLE PRECISION NOT NULL,
    rated_life_hours    DOUBLE PRECISION NOT NULL
);

-- 5. Telemetry Tables (C-MAPSS / AI4I style deterministic degradation series)
CREATE TABLE IF NOT EXISTS telemetry.sensor_readings (
    reading_id          BIGSERIAL PRIMARY KEY,
    asset_id            TEXT NOT NULL REFERENCES aas.asset_shells(asset_id) ON DELETE CASCADE,
    recorded_at         TIMESTAMPTZ NOT NULL,
    step_index          INTEGER NOT NULL,
    spindle_vib_rms_mms DOUBLE PRECISION NOT NULL,
    stator_temp_c       DOUBLE PRECISION NOT NULL,
    load_pct            DOUBLE PRECISION NOT NULL,
    health_index        DOUBLE PRECISION NOT NULL,
    rul_hours           DOUBLE PRECISION NOT NULL,
    anomaly_flag        BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_telemetry_asset_step
    ON telemetry.sensor_readings (asset_id, step_index);

CREATE TABLE IF NOT EXISTS telemetry.asset_health_latest (
    asset_id            TEXT PRIMARY KEY REFERENCES aas.asset_shells(asset_id) ON DELETE CASCADE,
    updated_at          TIMESTAMPTZ NOT NULL,
    spindle_vib_rms_mms DOUBLE PRECISION NOT NULL,
    stator_temp_c       DOUBLE PRECISION NOT NULL,
    load_pct            DOUBLE PRECISION NOT NULL,
    health_index        DOUBLE PRECISION NOT NULL,
    rul_hours           DOUBLE PRECISION NOT NULL,
    risk_level          TEXT NOT NULL,
    degradation_rate    DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    shock_active        BOOLEAN NOT NULL DEFAULT FALSE,
    row_version         INTEGER NOT NULL DEFAULT 1
);

-- 6. ERP Tables (Spare parts stock & certified technicians)
CREATE TABLE IF NOT EXISTS erp.spare_parts (
    part_sku                TEXT PRIMARY KEY,
    part_name               TEXT NOT NULL,
    compatible_asset_type   TEXT NOT NULL,
    warehouse_bin           TEXT NOT NULL,
    stock_qty               INTEGER NOT NULL CHECK (stock_qty >= 0),
    reserved_qty            INTEGER NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
    unit_cost_usd           DOUBLE PRECISION NOT NULL,
    lead_time_days          INTEGER NOT NULL,
    row_version             INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS erp.technicians (
    technician_id           TEXT PRIMARY KEY,
    full_name               TEXT NOT NULL,
    certification_code      TEXT NOT NULL,
    certified_asset_types   TEXT NOT NULL,
    shift_status            TEXT NOT NULL,
    available               BOOLEAN NOT NULL DEFAULT TRUE,
    row_version             INTEGER NOT NULL DEFAULT 1
);

-- 7. MES Orders & Maintenance Windows
CREATE TABLE IF NOT EXISTS mes.production_orders (
    order_id            TEXT PRIMARY KEY,
    customer_name       TEXT NOT NULL,
    product_sku         TEXT NOT NULL,
    assigned_asset_id   TEXT NOT NULL REFERENCES aas.asset_shells(asset_id),
    line_id             TEXT NOT NULL REFERENCES mes.production_lines(line_id),
    priority            TEXT NOT NULL,
    due_in_hours        DOUBLE PRECISION NOT NULL,
    order_value_kusd    DOUBLE PRECISION NOT NULL,
    status              TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    row_version         INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS mes.maintenance_windows (
    work_order_id       TEXT PRIMARY KEY,
    asset_id            TEXT NOT NULL REFERENCES aas.asset_shells(asset_id),
    window_start_h      DOUBLE PRECISION NOT NULL,
    window_duration_h   DOUBLE PRECISION NOT NULL,
    action_type         TEXT NOT NULL,
    technician_id       TEXT NOT NULL REFERENCES erp.technicians(technician_id),
    part_sku            TEXT NOT NULL REFERENCES erp.spare_parts(part_sku),
    part_qty            INTEGER NOT NULL DEFAULT 1,
    status              TEXT NOT NULL DEFAULT 'SCHEDULED',
    created_by_op_id    TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    row_version         INTEGER NOT NULL DEFAULT 1
);

-- 8. Audit Tables (PROV-O SHA-256 Hash Chain + Semantic Version Registry)
CREATE TABLE IF NOT EXISTS audit.prov_operations (
    op_id                   TEXT PRIMARY KEY,
    seq_no                  BIGSERIAL UNIQUE,
    op_type                 TEXT NOT NULL,
    actor                   TEXT NOT NULL,
    target_entity           TEXT NOT NULL,
    summary                 TEXT NOT NULL,
    request_payload_json    TEXT NOT NULL,
    before_snapshot_json    TEXT NOT NULL,
    after_snapshot_json     TEXT NOT NULL,
    shacl_conforms          BOOLEAN NOT NULL,
    shacl_report_json       TEXT NOT NULL,
    rolled_back             BOOLEAN NOT NULL DEFAULT FALSE,
    rollback_of_op_id       TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    prev_hash               TEXT NOT NULL,
    op_hash                 TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit.semantic_versions (
    version_id      TEXT PRIMARY KEY,
    status          TEXT NOT NULL,
    ontology_hash   TEXT NOT NULL,
    mapping_hash    TEXT NOT NULL,
    shapes_hash     TEXT NOT NULL,
    description     TEXT NOT NULL,
    activated_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Permissions
GRANT CONNECT ON DATABASE factory_vkg TO ontop_ro, app_rw;

GRANT USAGE ON SCHEMA aas, telemetry, mes, erp, audit, aas_ext TO ontop_ro, app_rw;

GRANT SELECT ON ALL TABLES IN SCHEMA aas, telemetry, mes, erp, audit, aas_ext TO ontop_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA aas, telemetry, mes, erp, audit, aas_ext
    GRANT SELECT ON TABLES TO ontop_ro;
ALTER DEFAULT PRIVILEGES FOR ROLE app_rw IN SCHEMA aas_ext
    GRANT SELECT ON TABLES TO ontop_ro;

GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA aas, telemetry, mes, erp, audit TO app_rw;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA aas, telemetry, mes, erp, audit TO app_rw;
GRANT ALL PRIVILEGES ON SCHEMA aas_ext TO app_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA aas, telemetry, mes, erp, audit, aas_ext
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA aas, telemetry, mes, erp, audit, aas_ext
    GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO app_rw;
