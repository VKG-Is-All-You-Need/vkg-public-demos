-- =============================================================================
-- Smart Distribution Grid VKG Multi-Schema Initialization
-- Schemas: pms (Asset/Topology), scada (pandapower AC Flow), erp (O&M), audit (PROV-O)
-- Roles:
--   ontop_ro : strictly read-only role used by Ontop 5.2.1 VKG endpoint
--   app_rw   : operational read/write role used by FastAPI backend transactions
-- =============================================================================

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

CREATE SCHEMA IF NOT EXISTS pms;
CREATE SCHEMA IF NOT EXISTS scada;
CREATE SCHEMA IF NOT EXISTS erp;
CREATE SCHEMA IF NOT EXISTS audit;

-- -----------------------------------------------------------------------------
-- 1. PMS Schema: Asset Registry & IEEE 33-Bus Distribution Topology (IEC CIM)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pms.substations (
    substation_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    nominal_kv DOUBLE PRECISION NOT NULL,
    rated_mva DOUBLE PRECISION NOT NULL,
    region TEXT NOT NULL,
    x_pos DOUBLE PRECISION NOT NULL,
    z_pos DOUBLE PRECISION NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS pms.buses (
    bus_id INTEGER PRIMARY KEY,
    cim_mrid TEXT NOT NULL UNIQUE,
    substation_id TEXT NOT NULL REFERENCES pms.substations(substation_id),
    name TEXT NOT NULL,
    feeder_zone TEXT NOT NULL,
    nominal_kv DOUBLE PRECISION NOT NULL,
    load_tier INTEGER NOT NULL CHECK (load_tier IN (0, 1, 2, 3)),
    customer_name TEXT NOT NULL,
    customer_type TEXT NOT NULL,
    base_p_mw DOUBLE PRECISION NOT NULL,
    base_q_mvar DOUBLE PRECISION NOT NULL,
    curtailable_mw DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    x_pos DOUBLE PRECISION NOT NULL,
    z_pos DOUBLE PRECISION NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS pms.lines (
    line_id INTEGER PRIMARY KEY,
    cim_mrid TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    from_bus_id INTEGER NOT NULL REFERENCES pms.buses(bus_id),
    to_bus_id INTEGER NOT NULL REFERENCES pms.buses(bus_id),
    length_km DOUBLE PRECISION NOT NULL,
    r_ohm_per_km DOUBLE PRECISION NOT NULL,
    x_ohm_per_km DOUBLE PRECISION NOT NULL,
    max_i_ka DOUBLE PRECISION NOT NULL,
    is_tie_switch BOOLEAN NOT NULL DEFAULT FALSE,
    normal_closed BOOLEAN NOT NULL DEFAULT TRUE,
    row_version INTEGER NOT NULL DEFAULT 1
);

-- -----------------------------------------------------------------------------
-- 2. SCADA Schema: Real-Time AC Power Flow Telemetry (pandapower case33bw)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS scada.bus_telemetry (
    bus_id INTEGER PRIMARY KEY REFERENCES pms.buses(bus_id),
    vm_pu DOUBLE PRECISION NOT NULL,
    va_degree DOUBLE PRECISION NOT NULL,
    p_mw DOUBLE PRECISION NOT NULL,
    q_mvar DOUBLE PRECISION NOT NULL,
    voltage_status TEXT NOT NULL,
    is_energized BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS scada.line_telemetry (
    line_id INTEGER PRIMARY KEY REFERENCES pms.lines(line_id),
    is_closed BOOLEAN NOT NULL,
    loading_percent DOUBLE PRECISION NOT NULL,
    i_from_ka DOUBLE PRECISION NOT NULL,
    p_from_mw DOUBLE PRECISION NOT NULL,
    q_from_mvar DOUBLE PRECISION NOT NULL,
    pl_mw DOUBLE PRECISION NOT NULL,
    line_status TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS scada.grid_events (
    event_id SERIAL PRIMARY KEY,
    event_code TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')),
    target_type TEXT NOT NULL CHECK (target_type IN ('BUS', 'LINE', 'SYSTEM', 'V2G')),
    target_id TEXT NOT NULL,
    description TEXT NOT NULL,
    metric_value DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scada.sim_state (
    state_id INTEGER PRIMARY KEY CHECK (state_id = 1),
    scenario_name TEXT NOT NULL,
    load_multiplier DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    tripped_lines_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    closed_ties_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    shed_loads_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    v2g_dispatch_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    total_load_mw DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    total_loss_mw DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    min_vm_pu DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    max_loading_percent DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    converged BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    row_version INTEGER NOT NULL DEFAULT 1
);

-- -----------------------------------------------------------------------------
-- 3. ERP Schema: Field Crews, Spare Parts Inventory & Maintenance Work Orders
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS erp.crews (
    crew_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    qualification TEXT NOT NULL,
    station_zone TEXT NOT NULL,
    on_duty BOOLEAN NOT NULL DEFAULT TRUE,
    available BOOLEAN NOT NULL DEFAULT TRUE,
    eta_minutes INTEGER NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS erp.spare_parts (
    part_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    part_type TEXT NOT NULL,
    warehouse TEXT NOT NULL,
    stock_qty INTEGER NOT NULL CHECK (stock_qty >= 0),
    unit_cost_cny DOUBLE PRECISION NOT NULL,
    row_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS erp.work_orders (
    order_id TEXT PRIMARY KEY,
    target_line_id INTEGER REFERENCES pms.lines(line_id),
    target_bus_id INTEGER REFERENCES pms.buses(bus_id),
    crew_id TEXT NOT NULL REFERENCES erp.crews(crew_id),
    part_id TEXT REFERENCES erp.spare_parts(part_id),
    part_qty INTEGER NOT NULL DEFAULT 0 CHECK (part_qty >= 0),
    priority TEXT NOT NULL CHECK (priority IN ('P1', 'P2', 'P3')),
    status TEXT NOT NULL CHECK (status IN ('OPEN', 'DISPATCHED', 'COMPLETED', 'CANCELLED')),
    summary TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    row_version INTEGER NOT NULL DEFAULT 1
);

-- -----------------------------------------------------------------------------
-- 4. AUDIT Schema: PROV-O Hash Chain & Semantic Version Activation Registry
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit.prov_operations (
    seq_id BIGSERIAL UNIQUE NOT NULL,
    op_id TEXT PRIMARY KEY,
    activity_uri TEXT NOT NULL,
    agent_uri TEXT NOT NULL,
    entity_uri TEXT NOT NULL,
    action_type TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('COMMITTED', 'REJECTED_SHACL', 'ROLLED_BACK')),
    semantic_version TEXT NOT NULL,
    parent_op_id TEXT REFERENCES audit.prov_operations(op_id),
    rolled_back BOOLEAN NOT NULL DEFAULT FALSE,
    payload_json JSONB NOT NULL,
    before_state_json JSONB NOT NULL,
    after_state_json JSONB NOT NULL,
    shacl_report_json JSONB NOT NULL,
    prev_hash TEXT NOT NULL,
    op_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit.semantic_version_state (
    version_id TEXT PRIMARY KEY,
    is_active BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'CANDIDATE', 'VALIDATED', 'ROLLED_BACK')),
    bundle_path TEXT NOT NULL,
    diff_summary TEXT,
    validation_json JSONB,
    activated_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO audit.semantic_version_state (
    version_id, is_active, status, bundle_path, diff_summary, activated_at
) VALUES (
    'v1.0', TRUE, 'ACTIVE', 'semantic/v1.0', 'Baseline IEC CIM distribution grid VKG (pms/scada/erp/audit)', NOW()
) ON CONFLICT (version_id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 5. Least-Privilege Role Grants
-- -----------------------------------------------------------------------------
GRANT CONNECT ON DATABASE grid_vkg TO ontop_ro, app_rw;

GRANT USAGE ON SCHEMA pms, scada, erp, audit TO ontop_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA pms, scada, erp, audit TO ontop_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA pms, scada, erp, audit GRANT SELECT ON TABLES TO ontop_ro;

GRANT USAGE ON SCHEMA pms, scada, erp, audit TO app_rw;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA pms, scada, erp, audit TO app_rw;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA pms, scada, erp, audit TO app_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA pms, scada, erp, audit GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA pms, scada, erp, audit GRANT USAGE, SELECT ON SEQUENCES TO app_rw;

-- Explicitly enforce read-only default transaction mode for ontop_ro
ALTER ROLE ontop_ro SET default_transaction_read_only = on;
