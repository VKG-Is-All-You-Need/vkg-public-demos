/**
 * PGlite-compatible DDL derived directly from `demos/netops/db/init.sql` via Vite `?raw` import.
 *
 * Source provenance:
 * - File: `demos/netops/db/init.sql`
 * - Expected SHA-256: `1db9deba99be3aac148b2871f461b068f694b49d72fe3cae1e8cfc835bdca198`
 *
 * Differences from server PostgreSQL `init.sql`:
 * - Strips server role creation (`DO $$ CREATE ROLE ontop_ro / app_rw $$`) and database-level
 *   `GRANT CONNECT ON DATABASE netops` (PGlite runs single-user embedded WASM Postgres).
 * - Strips `AUTHORIZATION app_rw` clauses on `CREATE SCHEMA` and trailing `ALTER TABLE ... OWNER TO`,
 *   `GRANT`, `ALTER DEFAULT PRIVILEGES`, and `REVOKE` privilege statements.
 * - All schemas (`cmdb`, `telemetry`, `itsm`, `audit`), tables, columns, CHECK constraints,
 *   foreign keys, defaults, and indexes are preserved verbatim from `db/init.sql`.
 */
import initSqlRaw from '../../../db/init.sql?raw';
import { sha256Hex } from 'vkg-browser-runtime/provChain';

export const INIT_SQL_SOURCE_PATH = 'demos/netops/db/init.sql';
export const INIT_SQL_EXPECTED_SHA256 =
  '1db9deba99be3aac148b2871f461b068f694b49d72fe3cae1e8cfc835bdca198';

export const INIT_SQL_RAW = initSqlRaw;
export const INIT_SQL_SHA256 = sha256Hex(initSqlRaw);

export function buildPgliteDdlFromInitSql(sourceSql: string): string {
  // 1. Strip DO $$ ... $$; role bootstrap block
  let cleaned = sourceSql.replace(/DO\s+\$\$[\s\S]*?\$\$;\s*/gi, '');

  // 2. Drop trailing server RBAC/ownership section cleanly
  const privilegesMarker = '-- Privileges:';
  const markerIdx = cleaned.indexOf(privilegesMarker);
  if (markerIdx !== -1) {
    cleaned = cleaned.slice(0, markerIdx);
  }

  // 3. Remove any standalone GRANT/REVOKE/ALTER OWNER lines and AUTHORIZATION clauses
  cleaned = cleaned
    .replace(/^\s*(GRANT|REVOKE|ALTER\s+DEFAULT\s+PRIVILEGES|ALTER\s+TABLE\s+\S+\s+OWNER\s+TO)\b[^;]*;\s*$/gim, '')
    .replace(/\s+AUTHORIZATION\s+[a-zA-Z_][a-zA-Z0-9_]*/gi, '');

  return cleaned.trim();
}

export const NETOPS_PGLITE_DDL_SQL = buildPgliteDdlFromInitSql(initSqlRaw);

/**
 * Online evolution DDL for `ai_fabric.rdma_gpu_slices`, matching `demos/netops/backend/evolution.py`
 * (`onboard_rdma_datasource`) verbatim without server-side `GRANT ... TO ontop_ro`.
 */
export const AI_FABRIC_DDL_SQL = `
CREATE SCHEMA IF NOT EXISTS ai_fabric;

CREATE TABLE IF NOT EXISTS ai_fabric.rdma_gpu_slices (
    slice_id               TEXT PRIMARY KEY,
    slice_name             TEXT NOT NULL,
    gpu_cluster_model      TEXT NOT NULL,
    gpu_count              INTEGER NOT NULL,
    leaf_device_id         TEXT NOT NULL REFERENCES cmdb.network_devices(device_id),
    uplink_link_id         TEXT NOT NULL REFERENCES cmdb.network_links(link_id),
    roce_version           TEXT NOT NULL DEFAULT 'RoCEv2',
    ecn_drop_threshold_pct DOUBLE PRECISION NOT NULL DEFAULT 0.010,
    current_ecn_drop_pct   DOUBLE PRECISION NOT NULL DEFAULT 0.002,
    pfc_pause_rate         DOUBLE PRECISION NOT NULL DEFAULT 0.40,
    slice_status           TEXT NOT NULL DEFAULT 'TRAINING_ACTIVE',
    rack_x                 DOUBLE PRECISION NOT NULL,
    rack_z                 DOUBLE PRECISION NOT NULL,
    row_version            INTEGER NOT NULL DEFAULT 1
);
`.trim();
