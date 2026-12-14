-- =============================================================================
-- demo-netops: Multi-Schema Database Initialization (CMDB / Telemetry / ITSM / Audit)
-- Isolation: Single PostgreSQL 16 instance, separated by schemas with strict RBAC:
--   - ontop_ro : Strictly read-only role used exclusively by Ontop 5.2.1 VKG
--   - app_rw   : Read/write role used by FastAPI backend & CLI seeder/evolver
-- =============================================================================

-- 1. Create dedicated roles
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'ontop_ro') THEN
        CREATE ROLE ontop_ro LOGIN PASSWORD 'ontop_ro_dev_pass';
    END IF;
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'app_rw') THEN
        CREATE ROLE app_rw LOGIN PASSWORD 'app_rw_dev_pass';
    END IF;
END
$$;

GRANT CONNECT ON DATABASE netops TO ontop_ro;
GRANT CONNECT, CREATE ON DATABASE netops TO app_rw;

-- 2. Create multi-schema silos
CREATE SCHEMA IF NOT EXISTS cmdb AUTHORIZATION app_rw;
CREATE SCHEMA IF NOT EXISTS telemetry AUTHORIZATION app_rw;
CREATE SCHEMA IF NOT EXISTS itsm AUTHORIZATION app_rw;
CREATE SCHEMA IF NOT EXISTS audit AUTHORIZATION app_rw;

-- =============================================================================
-- SCHEMA: cmdb (NORIA-O Structural & Functional topology assets)
-- =============================================================================
CREATE TABLE IF NOT EXISTS cmdb.network_devices (
    device_id          TEXT PRIMARY KEY,
    hostname           TEXT NOT NULL UNIQUE,
    device_role        TEXT NOT NULL CHECK (device_role IN ('SpineSwitch', 'LeafSwitch', 'ComputeNode', 'BorderGateway')),
    vendor             TEXT NOT NULL,
    model              TEXT NOT NULL,
    rack_id            TEXT NOT NULL,
    zone               TEXT NOT NULL,
    operational_status TEXT NOT NULL CHECK (operational_status IN ('UP', 'DEGRADED', 'ISOLATED', 'DOWN')),
    admin_status       TEXT NOT NULL CHECK (admin_status IN ('ENABLED', 'MAINTENANCE', 'ISOLATED')),
    x_pos              DOUBLE PRECISION NOT NULL,
    y_pos              DOUBLE PRECISION NOT NULL,
    z_pos              DOUBLE PRECISION NOT NULL,
    row_version        INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS cmdb.network_interfaces (
    interface_id          TEXT PRIMARY KEY,
    device_id             TEXT NOT NULL REFERENCES cmdb.network_devices(device_id),
    if_name               TEXT NOT NULL,
    speed_gbps            INTEGER NOT NULL,
    optical_module_serial TEXT NOT NULL,
    admin_status          TEXT NOT NULL CHECK (admin_status IN ('UP', 'DOWN', 'ISOLATED')),
    operational_status    TEXT NOT NULL CHECK (operational_status IN ('UP', 'DEGRADED', 'DOWN')),
    row_version           INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS cmdb.network_links (
    link_id              TEXT PRIMARY KEY,
    link_name            TEXT NOT NULL,
    src_device_id        TEXT NOT NULL REFERENCES cmdb.network_devices(device_id),
    src_interface_id     TEXT NOT NULL REFERENCES cmdb.network_interfaces(interface_id),
    dst_device_id        TEXT NOT NULL REFERENCES cmdb.network_devices(device_id),
    dst_interface_id     TEXT NOT NULL REFERENCES cmdb.network_interfaces(interface_id),
    capacity_gbps        INTEGER NOT NULL,
    traffic_role         TEXT NOT NULL CHECK (traffic_role IN ('PRIMARY', 'BACKUP', 'STANDBY', 'ISOLATED')),
    link_status          TEXT NOT NULL CHECK (link_status IN ('HEALTHY', 'DEGRADED', 'FAILED', 'ISOLATED')),
    utilization_pct      DOUBLE PRECISION NOT NULL,
    optical_rx_dbm       DOUBLE PRECISION NOT NULL,
    packet_loss_pct      DOUBLE PRECISION NOT NULL,
    latency_ms           DOUBLE PRECISION NOT NULL,
    redundancy_group     TEXT NOT NULL,
    is_active_forwarding BOOLEAN NOT NULL DEFAULT TRUE,
    row_version          INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS cmdb.applications (
    app_id             TEXT PRIMARY KEY,
    app_name           TEXT NOT NULL,
    sla_tier           TEXT NOT NULL CHECK (sla_tier IN ('Tier-1', 'Tier-2')),
    min_active_uplinks INTEGER NOT NULL DEFAULT 1,
    max_latency_sla_ms DOUBLE PRECISION NOT NULL,
    owner_team         TEXT NOT NULL,
    primary_leaf_id    TEXT NOT NULL REFERENCES cmdb.network_devices(device_id),
    backup_leaf_id     TEXT NOT NULL REFERENCES cmdb.network_devices(device_id),
    current_status     TEXT NOT NULL CHECK (current_status IN ('HEALTHY', 'AT_RISK', 'DEGRADED', 'OUTAGE')),
    x_pos              DOUBLE PRECISION NOT NULL,
    z_pos              DOUBLE PRECISION NOT NULL,
    row_version        INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS cmdb.application_link_deps (
    dep_id            TEXT PRIMARY KEY,
    app_id            TEXT NOT NULL REFERENCES cmdb.applications(app_id),
    link_id           TEXT NOT NULL REFERENCES cmdb.network_links(link_id),
    dependency_role   TEXT NOT NULL CHECK (dependency_role IN ('ACTIVE_PATH', 'BACKUP_PATH')),
    traffic_share_pct DOUBLE PRECISION NOT NULL,
    row_version       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS cmdb.maintenance_windows (
    window_id   TEXT PRIMARY KEY,
    zone        TEXT NOT NULL,
    window_type TEXT NOT NULL CHECK (window_type IN ('CHANGE_FREEZE', 'MAINTENANCE_OPEN')),
    starts_at   TIMESTAMPTZ NOT NULL,
    ends_at     TIMESTAMPTZ NOT NULL,
    is_active   BOOLEAN NOT NULL DEFAULT FALSE,
    reason      TEXT NOT NULL
);

-- =============================================================================
-- SCHEMA: telemetry (NORIA-O Dynamic + OpenTelemetry Metrics & Cascade Alarms)
-- =============================================================================
CREATE TABLE IF NOT EXISTS telemetry.metric_samples (
    sample_id         BIGSERIAL PRIMARY KEY,
    otel_service_name TEXT NOT NULL,
    device_id         TEXT REFERENCES cmdb.network_devices(device_id),
    link_id           TEXT REFERENCES cmdb.network_links(link_id),
    optical_rx_dbm    DOUBLE PRECISION NOT NULL,
    packet_loss_pct   DOUBLE PRECISION NOT NULL,
    p99_latency_ms    DOUBLE PRECISION NOT NULL,
    utilization_pct   DOUBLE PRECISION NOT NULL,
    recorded_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_metric_samples_link_time ON telemetry.metric_samples (link_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_metric_samples_device_time ON telemetry.metric_samples (device_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS telemetry.event_records (
    event_id             TEXT PRIMARY KEY,
    resource_id          TEXT NOT NULL,
    link_id              TEXT REFERENCES cmdb.network_links(link_id),
    app_id               TEXT REFERENCES cmdb.applications(app_id),
    event_type           TEXT NOT NULL,
    severity             TEXT NOT NULL CHECK (severity IN ('CRITICAL', 'MAJOR', 'WARNING', 'CLEARED')),
    is_root_cause        BOOLEAN NOT NULL DEFAULT FALSE,
    root_cause_link_id   TEXT REFERENCES cmdb.network_links(link_id),
    correlated_change_id TEXT,
    otel_trace_id        TEXT NOT NULL,
    message              TEXT NOT NULL,
    detected_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    cleared_at           TIMESTAMPTZ,
    status               TEXT NOT NULL CHECK (status IN ('ACTIVE', 'SUPPRESSED', 'RESOLVED')),
    row_version          INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_event_records_status ON telemetry.event_records (status, severity);

-- =============================================================================
-- SCHEMA: itsm (NORIA-O Procedural: Change Requests, Trouble Tickets, SRE Teams)
-- =============================================================================
CREATE TABLE IF NOT EXISTS itsm.sre_teams (
    team_id          TEXT PRIMARY KEY,
    team_name        TEXT NOT NULL,
    on_call_engineer TEXT NOT NULL,
    pager_channel    TEXT NOT NULL,
    domain           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS itsm.change_requests (
    cr_id            TEXT PRIMARY KEY,
    title            TEXT NOT NULL,
    target_device_id TEXT NOT NULL REFERENCES cmdb.network_devices(device_id),
    target_link_id   TEXT REFERENCES cmdb.network_links(link_id),
    change_type      TEXT NOT NULL,
    risk_level       TEXT NOT NULL CHECK (risk_level IN ('HIGH', 'MEDIUM', 'LOW')),
    status           TEXT NOT NULL CHECK (status IN ('DEPLOYED', 'SUSPECTED_ROOT_CAUSE', 'ROLLED_BACK', 'COMPLETED')),
    executed_by      TEXT NOT NULL,
    executed_at      TIMESTAMPTZ NOT NULL,
    rollback_ready   BOOLEAN NOT NULL DEFAULT TRUE,
    description      TEXT NOT NULL,
    row_version      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS itsm.trouble_tickets (
    ticket_id          TEXT PRIMARY KEY,
    title              TEXT NOT NULL,
    severity           TEXT NOT NULL CHECK (severity IN ('P1', 'P2', 'P3')),
    status             TEXT NOT NULL CHECK (status IN ('OPEN', 'MITIGATED', 'RESOLVED')),
    primary_app_id     TEXT NOT NULL REFERENCES cmdb.applications(app_id),
    root_cause_link_id TEXT REFERENCES cmdb.network_links(link_id),
    suspected_cr_id    TEXT REFERENCES itsm.change_requests(cr_id),
    assigned_team_id   TEXT NOT NULL REFERENCES itsm.sre_teams(team_id),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    summary            TEXT NOT NULL,
    row_version        INTEGER NOT NULL DEFAULT 1
);

-- =============================================================================
-- SCHEMA: audit (PROV-O SHA-256 Hash Chain + Semantic Version Registry)
-- =============================================================================
CREATE TABLE IF NOT EXISTS audit.prov_operations (
    seq_id                BIGSERIAL UNIQUE,
    op_id                 TEXT PRIMARY KEY,
    action_type           TEXT NOT NULL,
    actor                 TEXT NOT NULL,
    semantic_version      TEXT NOT NULL,
    target_entity         TEXT NOT NULL,
    request_payload       JSONB NOT NULL,
    before_snapshot       JSONB NOT NULL,
    after_snapshot        JSONB NOT NULL,
    entity_versions_after JSONB NOT NULL,
    shacl_conforms        BOOLEAN NOT NULL,
    shacl_report          JSONB NOT NULL,
    status                TEXT NOT NULL CHECK (status IN ('COMMITTED', 'REJECTED_SHACL', 'UNDONE')),
    undoes_op_id          TEXT REFERENCES audit.prov_operations(op_id),
    prev_hash             TEXT NOT NULL,
    op_hash               TEXT NOT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit.semantic_versions (
    version_id      TEXT PRIMARY KEY,
    status          TEXT NOT NULL CHECK (status IN ('ACTIVE', 'CANDIDATE', 'INACTIVE', 'ROLLED_BACK')),
    ontology_sha256 TEXT NOT NULL,
    mapping_sha256  TEXT NOT NULL,
    shapes_sha256   TEXT NOT NULL,
    approved_by     TEXT,
    activated_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    notes           TEXT NOT NULL DEFAULT ''
);

-- =============================================================================
-- Privileges: app_rw owns & writes; ontop_ro strictly SELECT-only
-- =============================================================================
ALTER TABLE cmdb.network_devices OWNER TO app_rw;
ALTER TABLE cmdb.network_interfaces OWNER TO app_rw;
ALTER TABLE cmdb.network_links OWNER TO app_rw;
ALTER TABLE cmdb.applications OWNER TO app_rw;
ALTER TABLE cmdb.application_link_deps OWNER TO app_rw;
ALTER TABLE cmdb.maintenance_windows OWNER TO app_rw;
ALTER TABLE telemetry.metric_samples OWNER TO app_rw;
ALTER TABLE telemetry.event_records OWNER TO app_rw;
ALTER TABLE telemetry.metric_samples_sample_id_seq OWNER TO app_rw;
ALTER TABLE itsm.sre_teams OWNER TO app_rw;
ALTER TABLE itsm.change_requests OWNER TO app_rw;
ALTER TABLE itsm.trouble_tickets OWNER TO app_rw;
ALTER TABLE audit.prov_operations OWNER TO app_rw;
ALTER TABLE audit.prov_operations_seq_id_seq OWNER TO app_rw;
ALTER TABLE audit.semantic_versions OWNER TO app_rw;

GRANT USAGE ON SCHEMA cmdb, telemetry, itsm, audit TO ontop_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA cmdb, telemetry, itsm, audit TO ontop_ro;

ALTER DEFAULT PRIVILEGES FOR ROLE app_rw IN SCHEMA cmdb GRANT SELECT ON TABLES TO ontop_ro;
ALTER DEFAULT PRIVILEGES FOR ROLE app_rw IN SCHEMA telemetry GRANT SELECT ON TABLES TO ontop_ro;
ALTER DEFAULT PRIVILEGES FOR ROLE app_rw IN SCHEMA itsm GRANT SELECT ON TABLES TO ontop_ro;
ALTER DEFAULT PRIVILEGES FOR ROLE app_rw IN SCHEMA audit GRANT SELECT ON TABLES TO ontop_ro;

REVOKE CREATE ON SCHEMA cmdb, telemetry, itsm, audit FROM ontop_ro;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA cmdb, telemetry, itsm, audit FROM ontop_ro;
