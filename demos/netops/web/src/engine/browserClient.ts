/**
 * Zero-backend pure-browser `DemoApiClient` for `demo-netops`.
 *
 * Orchestrates the 4 shared `vkg-browser-runtime` primitives (`web/src/runtime/`):
 * 1. `pgRuntime`       — live multi-schema PostgreSQL in WASM (PGlite) + single-flight lock + `information_schema`
 * 2. `semanticCatalog` — versioned precompiled Ontop SQL (`v1.0` / `v1.1`) executed live on PGlite
 * 3. `shaclRuntime`    — W3C SHACL guardrails (`shacl-engine`) evaluating real `.ttl` shapes before commit
 * 4. `provChain`       — tamper-evident SHA-256 PROV-O hash chain (`@noble/hashes`, non-HTTPS LAN safe)
 */
import type {
  DemoApiClient,
  DemoResetResponse,
  EvolutionDiscoverResponse,
  FaultInjectResponse,
  RuntimeBootstrapStatus,
} from '../api';
import {
  GENESIS_HASH,
  SemanticCatalogError,
  buildProvEntry,
  createPgRuntime,
  runShaclSelfTest,
  validateShaclTurtle,
  verifyProvChain,
  type PgRuntime,
  type PgTransaction,
  type ProvAuditEntry,
  type ProvAuditPayload,
  type ProvAuditStatus,
  type SemanticCatalog,
  type ShaclReport as RuntimeShaclReport,
} from 'vkg-browser-runtime';
import type {
  ActionResponse,
  AlarmEvent,
  AppLinkDep,
  ApplicationSlice,
  AuditResponse,
  ChangeRequest,
  EvolutionStatus,
  MaintenanceWindow,
  MetricSample,
  NetworkDevice,
  NetworkLink,
  OverviewData,
  NetOpsUndoState,
  ProvOperation,
  RdmaGpuSlice,
  ShaclReport as NetOpsShaclReport,
  TroubleTicket,
  VkgPreset,
  VkgQueryResult,
} from '../types';
import {
  NETOPS_COMPILED_QUERIES,
  NETOPS_PRESET_ORDER,
  V10_SEMANTIC_DIGESTS,
  V11_SEMANTIC_DIGESTS,
  buildV11SemanticDiffs,
  createNetOpsSemanticCatalog,
  findCompiledQueryIdBySparql,
} from './compiledQueries';
import { AI_FABRIC_DDL_SQL, NETOPS_PGLITE_DDL_SQL } from './netopsPgliteSchema';
import {
  APPLICATIONS,
  APP_LINK_DEPS,
  CASCADE_ALARM_TEMPLATES,
  DEVICES,
  LINK_SPECS,
  RDMA_SLICES_SEED,
  SIMULATION_SEED,
  SRE_TEAMS,
  createDeterministicRng,
} from './netopsSeedData';
import {
  buildIsolateDataGraph,
  buildRerouteDataGraph,
  buildRollbackChangeDataGraph,
  buildV11RdmaSelfTestGraphs,
  toNetOpsShaclReport,
} from './netopsShacl';

export const BROWSER_QUERY_MODE_LABEL = '预编译改写 + 本地多 Schema 实时查询（PGlite WASM）';
export const BROWSER_AUDIT_MODE_LABEL = '本地可校验审计（SHA-256 PROV-O）';
export const BROWSER_CUSTOM_SPARQL_NOTICE =
  '自由编辑仅限 HTTP 后端模式，静态演示模式支持全部预置 Ontop 预编译查询';

const ALLOWED_SEMANTIC_VERSIONS = new Set(['v1.0', 'v1.1']);

const TABLE_PK_MAP: Record<string, string> = {
  'cmdb.network_links': 'link_id',
  'cmdb.network_interfaces': 'interface_id',
  'cmdb.network_devices': 'device_id',
  'cmdb.applications': 'app_id',
  'cmdb.application_link_deps': 'dep_id',
  'itsm.change_requests': 'cr_id',
  'itsm.trouble_tickets': 'ticket_id',
  'telemetry.event_records': 'event_id',
};

const TABLE_RESTORE_COLS: Record<string, readonly string[]> = {
  'cmdb.network_links': [
    'traffic_role',
    'link_status',
    'utilization_pct',
    'optical_rx_dbm',
    'packet_loss_pct',
    'latency_ms',
    'is_active_forwarding',
  ],
  'cmdb.network_interfaces': ['admin_status', 'operational_status'],
  'cmdb.network_devices': ['operational_status', 'admin_status'],
  'cmdb.applications': ['current_status'],
  'cmdb.application_link_deps': ['dependency_role', 'traffic_share_pct'],
  'itsm.change_requests': ['status', 'rollback_ready'],
  'itsm.trouble_tickets': ['status', 'updated_at'],
  'telemetry.event_records': ['status', 'cleared_at'],
};

const NETOPS_UNDOABLE_TYPES = new Set([
  'reroute_traffic_backup',
  'isolate_network_link',
  'rollback_change_request',
]);

const NETOPS_BARRIER_TYPES = new Set(['demo_reset', 'inject_fault']);

const NETOPS_TIMESTAMP_COLS = new Set(['updated_at', 'cleared_at']);
const NETOPS_NUMERIC_COLS = new Set([
  'utilization_pct',
  'optical_rx_dbm',
  'packet_loss_pct',
  'latency_ms',
  'traffic_share_pct',
]);

function collectTrackedEntityKeys(row: RawProvRow): Set<string> {
  const keys = new Set<string>();
  const versions = row.entity_versions_after ?? {};
  for (const [tableName, items] of Object.entries(versions)) {
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (item && item.pk !== undefined) {
        keys.add(`${tableName}:${String(item.pk)}`);
      }
    }
  }
  const afterSnap = (row.after_snapshot ?? {}) as Record<string, unknown>;
  for (const [tableName, snapRows] of Object.entries(afterSnap)) {
    const pkCol = TABLE_PK_MAP[tableName];
    if (!pkCol || !Array.isArray(snapRows)) continue;
    for (const r of snapRows) {
      if (r && typeof r === 'object' && pkCol in r) {
        keys.add(`${tableName}:${String((r as Record<string, unknown>)[pkCol])}`);
      }
    }
  }
  return keys;
}

function colValueMatches(col: string, liveVal: unknown, expectedVal: unknown): boolean {
  if (
    (liveVal === null || liveVal === undefined) &&
    (expectedVal === null || expectedVal === undefined)
  ) {
    return true;
  }
  if (liveVal === null || liveVal === undefined || expectedVal === null || expectedVal === undefined) {
    return false;
  }
  if (NETOPS_TIMESTAMP_COLS.has(col)) {
    const liveIso = liveVal instanceof Date ? liveVal.toISOString() : String(liveVal);
    const liveMs = Date.parse(liveIso);
    const expMs = Date.parse(String(expectedVal));
    if (!Number.isNaN(liveMs) && !Number.isNaN(expMs)) {
      return liveMs === expMs;
    }
    return String(liveVal) === String(expectedVal);
  }
  if (typeof expectedVal === 'boolean') {
    return Boolean(liveVal) === expectedVal;
  }
  if (NETOPS_NUMERIC_COLS.has(col) || typeof expectedVal === 'number') {
    const a = Number(liveVal);
    const b = Number(expectedVal);
    if (!Number.isNaN(a) && !Number.isNaN(b)) {
      return Math.abs(a - b) < 1e-6;
    }
  }
  return String(liveVal) === String(expectedVal);
}

function rowMatchesAfterSnapshot(
  tableName: string,
  liveRow: Record<string, unknown>,
  afterSnapRow: Record<string, unknown> | undefined,
): boolean {
  if (!afterSnapRow) return false;
  const cols = TABLE_RESTORE_COLS[tableName];
  if (!cols || cols.length === 0) return false;
  for (const col of cols) {
    if (!colValueMatches(col, liveRow[col], afterSnapRow[col])) {
      return false;
    }
  }
  return true;
}

function findAfterSnapshotRow(
  row: RawProvRow,
  tableName: string,
  pkVal: string,
): Record<string, unknown> | undefined {
  const pkCol = TABLE_PK_MAP[tableName];
  if (!pkCol) return undefined;
  const snapRows = (row.after_snapshot?.[tableName] ?? []) as Array<Record<string, unknown>>;
  if (!Array.isArray(snapRows)) return undefined;
  return snapRows.find((r) => String(r[pkCol]) === String(pkVal));
}

const PGLITE_STAGE_LABELS: Record<string, string> = {
  'pglite:creating': '正在启动浏览器内 PostgreSQL (PGlite WASM)…',
  'pglite:ready': '正在构建多 Schema 拓扑与遥测表结构…',
  'pglite:executing-ddl': '正在创建 cmdb / telemetry / itsm / audit 表结构…',
  'pglite:seeding': '正在注入 Clos 拓扑基线与 24 条级联告警演练现场…',
  'pglite:initialized': '本地多 Schema 数据库已就绪',
};

function nowMs(): number {
  if (typeof globalThis.performance !== 'undefined' && typeof globalThis.performance.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function nowIsoSeconds(offsetMs = 0): string {
  const secMs = Math.floor((Date.now() + offsetMs) / 1000) * 1000;
  return new Date(secMs).toISOString();
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('The operation was aborted.');
    err.name = 'AbortError';
    throw err;
  }
}

function normalizeJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function toIsoString(val: unknown): string {
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (typeof val === 'string') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? val : d.toISOString();
  }
  return new Date().toISOString();
}

function toNullableIsoString(val: unknown): string | null {
  if (val === null || val === undefined) {
    return null;
  }
  return toIsoString(val);
}

function inPlaceholders(count: number, startIdx = 1): string {
  const parts: string[] = [];
  for (let i = 0; i < count; i += 1) {
    parts.push(`$${startIdx + i}`);
  }
  return parts.join(', ');
}

function shortId(prefix: string, counter: number): string {
  const hex = ((Date.now() & 0xfffff) * 4096 + (counter & 0xfff)).toString(16).toUpperCase().padStart(8, '0');
  return `${prefix}-${hex.slice(-8)}`;
}

interface RawProvRow {
  seq_id: number | string;
  op_id: string;
  action_type: string;
  actor: string;
  semantic_version: string;
  target_entity: string;
  request_payload: Record<string, unknown>;
  before_snapshot: Record<string, unknown>;
  after_snapshot: Record<string, unknown>;
  entity_versions_after: Record<string, Array<{ pk: string; row_version: number }>>;
  shacl_conforms: boolean;
  shacl_report: Record<string, unknown>;
  status: 'COMMITTED' | 'REJECTED_SHACL' | 'UNDONE';
  undoes_op_id: string | null;
  prev_hash: string;
  op_hash: string;
  created_at: Date | string;
}

interface StoredProvMeta {
  status?: ProvAuditStatus;
  summary?: string;
  runtimeShaclReport?: RuntimeShaclReport;
}

function rowToProvAuditEntry(row: RawProvRow): ProvAuditEntry {
  const shaclObj = (row.shacl_report ?? {}) as Record<string, unknown>;
  const provMeta = (shaclObj._prov ?? {}) as StoredProvMeta;
  const timestamp = toIsoString(row.created_at);

  return {
    id: row.op_id,
    seq: Number(row.seq_id),
    timestamp,
    actionType: row.action_type,
    actor: row.actor,
    status: provMeta.status ?? (row.status === 'REJECTED_SHACL' ? 'rejected' : 'committed'),
    summary: provMeta.summary ?? `${row.action_type}:${row.target_entity}`,
    beforeState: row.before_snapshot,
    afterState: row.after_snapshot,
    ...(provMeta.runtimeShaclReport ? { shaclReport: provMeta.runtimeShaclReport } : {}),
    semanticVersion: row.semantic_version,
    prevHash: row.prev_hash,
    entryHash: row.op_hash,
    ...(row.undoes_op_id ? { rolledBackEntryId: row.undoes_op_id } : {}),
    metadata: {
      targetEntity: row.target_entity,
      requestPayload: row.request_payload,
    },
  };
}

function rowToProvOperation(
  row: RawProvRow,
  extra?: { is_undone?: boolean; can_undo?: boolean; undo_state?: NetOpsUndoState },
): ProvOperation {
  return {
    seq_id: Number(row.seq_id),
    op_id: row.op_id,
    action_type: row.action_type,
    actor: row.actor,
    semantic_version: row.semantic_version,
    target_entity: row.target_entity,
    request_payload: row.request_payload,
    before_snapshot: row.before_snapshot,
    after_snapshot: row.after_snapshot,
    shacl_conforms: Boolean(row.shacl_conforms),
    shacl_report: row.shacl_report,
    status: row.status,
    undoes_op_id: row.undoes_op_id ?? null,
    prev_hash: row.prev_hash,
    op_hash: row.op_hash,
    created_at: toIsoString(row.created_at),
    ...(extra ?? {}),
  };
}

export interface BrowserDemoClient extends DemoApiClient {
  init(): Promise<void>;
  dispose(): Promise<void>;
  getBootstrapStatus(): RuntimeBootstrapStatus;
  subscribeBootstrap(listener: (status: RuntimeBootstrapStatus) => void): () => void;
  getPgRuntime(): PgRuntime;
  getSemanticCatalog(): SemanticCatalog;
}

export interface CreateBrowserDemoClientOptions {
  /** Whether cold start automatically injects the 24-alarm Act 1 fault storm (default: true). */
  injectInitialFault?: boolean;
}

export function createBrowserDemoClient(
  options: CreateBrowserDemoClientOptions = {},
): BrowserDemoClient {
  const injectInitialFault = options.injectInitialFault ?? true;

  let bootstrapStatus: RuntimeBootstrapStatus = {
    phase: 'idle',
    stage: 'idle',
    message: '等待初始化本地多 Schema 数据库…',
  };
  const listeners = new Set<(status: RuntimeBootstrapStatus) => void>();

  function emitBootstrap(next: RuntimeBootstrapStatus): void {
    bootstrapStatus = next;
    for (const fn of listeners) {
      try {
        fn(next);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  const pg = createPgRuntime({
    dataDir: 'memory://',
    ddlSql: NETOPS_PGLITE_DDL_SQL,
    onProgress: (stage) => {
      if (bootstrapStatus.phase === 'ready') return;
      emitBootstrap({
        phase: 'loading',
        stage,
        message: PGLITE_STAGE_LABELS[stage] ?? '正在初始化浏览器 VKG 运行时…',
      });
    },
  });

  const catalog = createNetOpsSemanticCatalog('v1.0');
  let initPromise: Promise<void> | null = null;
  let ready = false;
  let v11CandidateGenerated = false;
  let opSeqNonce = 1;

  function nextOpId(prefix: string): string {
    opSeqNonce += 1;
    return shortId(prefix, opSeqNonce);
  }

  // ---------------------------------------------------------------------------
  // Internal SQL & PROV-O Helpers (run inside an active PgTransaction)
  // ---------------------------------------------------------------------------
  async function appendProvOpTx(
    tx: PgTransaction,
    params: {
      opId: string;
      actionType: string;
      actor: string;
      semanticVersion: string;
      targetEntity: string;
      requestPayload: Record<string, unknown>;
      beforeSnapshot: Record<string, unknown>;
      afterSnapshot: Record<string, unknown>;
      entityVersionsAfter: Record<string, Array<{ pk: string; row_version: number }>>;
      shaclConforms: boolean;
      shaclReport: Record<string, unknown>;
      runtimeShaclReport?: RuntimeShaclReport;
      dbStatus: 'COMMITTED' | 'REJECTED_SHACL' | 'UNDONE';
      provStatus: ProvAuditStatus;
      summary: string;
      undoesOpId?: string | null;
    },
  ): Promise<ProvOperation> {
    const seqRes = await tx.query<{ next_seq: number | string }>(
      `SELECT nextval('audit.prov_operations_seq_id_seq') AS next_seq`,
    );
    const seq = Number(seqRes.rows[0].next_seq);

    const prevRes = await tx.query<{ op_hash: string }>(
      `SELECT op_hash FROM audit.prov_operations ORDER BY seq_id DESC LIMIT 1`,
    );
    const prevHash = prevRes.rows[0]?.op_hash ?? GENESIS_HASH;
    const timestamp = nowIsoSeconds();

    const cleanReq = normalizeJson(params.requestPayload);
    const cleanBefore = normalizeJson(params.beforeSnapshot);
    const cleanAfter = normalizeJson(params.afterSnapshot);
    const cleanVersions = normalizeJson(params.entityVersionsAfter);
    const cleanRuntimeReport = params.runtimeShaclReport
      ? normalizeJson(params.runtimeShaclReport)
      : undefined;

    const provPayload: ProvAuditPayload = {
      id: params.opId,
      seq,
      timestamp,
      actionType: params.actionType,
      actor: params.actor,
      status: params.provStatus,
      summary: params.summary,
      beforeState: cleanBefore,
      afterState: cleanAfter,
      ...(cleanRuntimeReport ? { shaclReport: cleanRuntimeReport } : {}),
      semanticVersion: params.semanticVersion,
      ...(params.undoesOpId ? { rolledBackEntryId: params.undoesOpId } : {}),
      metadata: {
        targetEntity: params.targetEntity,
        requestPayload: cleanReq,
      },
    };

    const provEntry = buildProvEntry(prevHash, provPayload);

    const storedShaclReport: Record<string, unknown> = {
      ...normalizeJson(params.shaclReport),
      _prov: {
        status: params.provStatus,
        summary: params.summary,
        ...(cleanRuntimeReport ? { runtimeShaclReport: cleanRuntimeReport } : {}),
      } satisfies StoredProvMeta,
    };

    const inserted = await tx.query<RawProvRow>(
      `
        INSERT INTO audit.prov_operations (
          seq_id, op_id, action_type, actor, semantic_version, target_entity,
          request_payload, before_snapshot, after_snapshot, entity_versions_after,
          shacl_conforms, shacl_report, status, undoes_op_id,
          prev_hash, op_hash, created_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb,
          $11, $12::jsonb, $13, $14,
          $15, $16, $17::timestamptz
        )
        RETURNING *
      `,
      [
        seq,
        params.opId,
        params.actionType,
        params.actor,
        params.semanticVersion,
        params.targetEntity,
        JSON.stringify(cleanReq),
        JSON.stringify(cleanBefore),
        JSON.stringify(cleanAfter),
        JSON.stringify(cleanVersions),
        params.shaclConforms,
        JSON.stringify(storedShaclReport),
        params.dbStatus,
        params.undoesOpId ?? null,
        provEntry.prevHash,
        provEntry.entryHash,
        timestamp,
      ],
    );

    return rowToProvOperation(inserted.rows[0]);
  }

  async function upsertSemanticVersionTx(
    tx: PgTransaction,
    versionId: 'v1.0' | 'v1.1',
    status: 'ACTIVE' | 'CANDIDATE' | 'INACTIVE' | 'ROLLED_BACK',
    approvedBy: string | null,
    notes: string,
  ): Promise<void> {
    const digests = versionId === 'v1.0' ? V10_SEMANTIC_DIGESTS : V11_SEMANTIC_DIGESTS;
    const activatedAt = status === 'ACTIVE' ? nowIsoSeconds() : null;

    if (status === 'ACTIVE') {
      await tx.query(
        `UPDATE audit.semantic_versions SET status = 'INACTIVE' WHERE status = 'ACTIVE' AND version_id <> $1`,
        [versionId],
      );
    }

    await tx.query(
      `
        INSERT INTO audit.semantic_versions (
          version_id, status, ontology_sha256, mapping_sha256, shapes_sha256,
          approved_by, activated_at, notes
        ) VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8)
        ON CONFLICT (version_id) DO UPDATE SET
          status = EXCLUDED.status,
          ontology_sha256 = EXCLUDED.ontology_sha256,
          mapping_sha256 = EXCLUDED.mapping_sha256,
          shapes_sha256 = EXCLUDED.shapes_sha256,
          approved_by = COALESCE(EXCLUDED.approved_by, audit.semantic_versions.approved_by),
          activated_at = COALESCE(EXCLUDED.activated_at, audit.semantic_versions.activated_at),
          notes = CASE WHEN EXCLUDED.notes <> '' THEN EXCLUDED.notes ELSE audit.semantic_versions.notes END
      `,
      [
        versionId,
        status,
        digests.ontologySha256,
        digests.mappingSha256,
        digests.shapesSha256,
        approvedBy,
        activatedAt,
        notes,
      ],
    );
  }

  async function populateBusinessTablesTx(tx: PgTransaction): Promise<void> {
    const rng = createDeterministicRng(SIMULATION_SEED);
    const nowMsVal = Math.floor(Date.now() / 1000) * 1000;

    // 1. Devices (batch insert)
    {
      const vals: unknown[] = [];
      const tuples: string[] = [];
      DEVICES.forEach((d, idx) => {
        const base = idx * 12;
        tuples.push(
          `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, 1)`,
        );
        vals.push(
          d.device_id,
          d.hostname,
          d.device_role,
          d.vendor,
          d.model,
          d.rack_id,
          d.zone,
          d.operational_status,
          d.admin_status,
          d.x_pos,
          d.y_pos,
          d.z_pos,
        );
      });
      await tx.query(
        `INSERT INTO cmdb.network_devices (
          device_id, hostname, device_role, vendor, model,
          rack_id, zone, operational_status, admin_status,
          x_pos, y_pos, z_pos, row_version
        ) VALUES ${tuples.join(', ')}`,
        vals,
      );
    }

    // 2. Interfaces, Links, and 20-point deterministic OTel metric waveforms
    {
      const seenIfaces = new Set<string>();
      const ifaceRows: Array<[string, string, string, number, string]> = [];
      const linkRows: Array<unknown[]> = [];
      const metricRows: Array<unknown[]> = [];
      let serialCounter = 1001;

      for (const spec of LINK_SPECS) {
        const srcIfId = `${spec.src_device_id}:${spec.src_if}`;
        const dstIfId = `${spec.dst_device_id}:${spec.dst_if}`;
        for (const [ifaceId, devId, ifName] of [
          [srcIfId, spec.src_device_id, spec.src_if],
          [dstIfId, spec.dst_device_id, spec.dst_if],
        ] as const) {
          if (!seenIfaces.has(ifaceId)) {
            seenIfaces.add(ifaceId);
            ifaceRows.push([
              ifaceId,
              devId,
              ifName,
              spec.capacity_gbps,
              `OSFP-400G-${String(serialCounter).padStart(4, '0')}`,
            ]);
            serialCounter += 1;
          }
        }

        linkRows.push([
          spec.link_id,
          spec.link_name,
          spec.src_device_id,
          srcIfId,
          spec.dst_device_id,
          dstIfId,
          spec.capacity_gbps,
          spec.traffic_role,
          spec.utilization_pct,
          spec.optical_rx_dbm,
          spec.packet_loss_pct,
          spec.latency_ms,
          spec.redundancy_group,
          spec.is_active_forwarding,
        ]);

        for (let idx = 0; idx < 20; idx += 1) {
          const ts = new Date(nowMsVal - (20 - idx) * 2 * 60_000).toISOString();
          metricRows.push([
            'otel-netops-collector',
            spec.src_device_id,
            spec.link_id,
            round2(spec.optical_rx_dbm + rng.uniform(-0.18, 0.18)),
            round3(Math.max(0.001, spec.packet_loss_pct + rng.uniform(-0.001, 0.002))),
            round2(Math.max(0.3, spec.latency_ms + rng.uniform(-0.12, 0.15))),
            round2(Math.max(5.0, spec.utilization_pct + rng.uniform(-1.8, 1.8))),
            ts,
          ]);
        }
      }

      // Batch insert interfaces
      const ifVals: unknown[] = [];
      const ifTuples = ifaceRows.map((r, idx) => {
        const b = idx * 5;
        ifVals.push(...r);
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, 'UP', 'UP', 1)`;
      });
      await tx.query(
        `INSERT INTO cmdb.network_interfaces (
          interface_id, device_id, if_name, speed_gbps,
          optical_module_serial, admin_status, operational_status, row_version
        ) VALUES ${ifTuples.join(', ')}`,
        ifVals,
      );

      // Batch insert links
      const lnkVals: unknown[] = [];
      const lnkTuples = linkRows.map((r, idx) => {
        const b = idx * 14;
        lnkVals.push(...r);
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, 'HEALTHY', $${b + 9}, $${b + 10}, $${b + 11}, $${b + 12}, $${b + 13}, $${b + 14}, 1)`;
      });
      await tx.query(
        `INSERT INTO cmdb.network_links (
          link_id, link_name, src_device_id, src_interface_id,
          dst_device_id, dst_interface_id, capacity_gbps, traffic_role,
          link_status, utilization_pct, optical_rx_dbm, packet_loss_pct,
          latency_ms, redundancy_group, is_active_forwarding, row_version
        ) VALUES ${lnkTuples.join(', ')}`,
        lnkVals,
      );

      // Batch insert 300 baseline metric samples in chunks of 100
      for (let start = 0; start < metricRows.length; start += 100) {
        const chunk = metricRows.slice(start, start + 100);
        const mVals: unknown[] = [];
        const mTuples = chunk.map((r, idx) => {
          const b = idx * 8;
          mVals.push(...r);
          return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}::timestamptz)`;
        });
        await tx.query(
          `INSERT INTO telemetry.metric_samples (
            otel_service_name, device_id, link_id,
            optical_rx_dbm, packet_loss_pct, p99_latency_ms,
            utilization_pct, recorded_at
          ) VALUES ${mTuples.join(', ')}`,
          mVals,
        );
      }
    }

    // 3. Applications & link dependencies
    {
      const appVals: unknown[] = [];
      const appTuples = APPLICATIONS.map((a, idx) => {
        const b = idx * 11;
        appVals.push(
          a.app_id,
          a.app_name,
          a.sla_tier,
          a.min_active_uplinks,
          a.max_latency_sla_ms,
          a.owner_team,
          a.primary_leaf_id,
          a.backup_leaf_id,
          a.current_status,
          a.x_pos,
          a.z_pos,
        );
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, $${b + 10}, $${b + 11}, 1)`;
      });
      await tx.query(
        `INSERT INTO cmdb.applications (
          app_id, app_name, sla_tier, min_active_uplinks, max_latency_sla_ms,
          owner_team, primary_leaf_id, backup_leaf_id, current_status,
          x_pos, z_pos, row_version
        ) VALUES ${appTuples.join(', ')}`,
        appVals,
      );

      const depVals: unknown[] = [];
      const depTuples = APP_LINK_DEPS.map((d, idx) => {
        const b = idx * 5;
        depVals.push(d.dep_id, d.app_id, d.link_id, d.dependency_role, d.traffic_share_pct);
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, 1)`;
      });
      await tx.query(
        `INSERT INTO cmdb.application_link_deps (
          dep_id, app_id, link_id, dependency_role, traffic_share_pct, row_version
        ) VALUES ${depTuples.join(', ')}`,
        depVals,
      );
    }

    // 4. Maintenance windows
    await tx.query(
      `
        INSERT INTO cmdb.maintenance_windows (
          window_id, zone, window_type, starts_at, ends_at, is_active, reason
        ) VALUES
          ('MW-ZONEA-PEAK', 'Zone-A', 'CHANGE_FREEZE', $1::timestamptz, $2::timestamptz, TRUE,
           '核心支付与推理业务高峰期变更冻结窗口（仅允许关联 P1 故障工单的应急自愈）'),
          ('MW-ZONEB-STD', 'Zone-B', 'MAINTENANCE_OPEN', $3::timestamptz, $4::timestamptz, FALSE,
           'Zone-B 夜间常规维护窗口（当前未激活）')
      `,
      [
        new Date(nowMsVal - 2 * 3600_000).toISOString(),
        new Date(nowMsVal + 6 * 3600_000).toISOString(),
        new Date(nowMsVal + 8 * 3600_000).toISOString(),
        new Date(nowMsVal + 12 * 3600_000).toISOString(),
      ],
    );

    // 5. SRE teams & change requests
    {
      const teamVals: unknown[] = [];
      const teamTuples = SRE_TEAMS.map((t, idx) => {
        const b = idx * 5;
        teamVals.push(t.team_id, t.team_name, t.on_call_engineer, t.pager_channel, t.domain);
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5})`;
      });
      await tx.query(
        `INSERT INTO itsm.sre_teams (
          team_id, team_name, on_call_engineer, pager_channel, domain
        ) VALUES ${teamTuples.join(', ')}`,
        teamVals,
      );
    }

    await tx.query(
      `
        INSERT INTO itsm.change_requests (
          cr_id, title, target_device_id, target_link_id, change_type,
          risk_level, status, executed_by, executed_at, rollback_ready, description, row_version
        ) VALUES
          ('CHG-2026-0412', 'Spine-01 400G 光模块 FEC 调优与 BGP MED 路由权重发布',
           'SPINE-01', 'LNK-SP1-LF1', 'OPTICAL_BGP_TUNING', 'HIGH', 'DEPLOYED',
           'netops-ci-bot@dc1', $1::timestamptz, TRUE,
           '在 Spine-01 et-0/0/1 下发非标准 RS-FEC 参数与 BGP MED 权重调整，覆盖 LNK-SP1-LF1 主用上联。', 1),
          ('CHG-2026-0408', 'Leaf-03 EOS 固件安全补丁例行升级',
           'LEAF-03', 'LNK-SP2-LF3', 'FIRMWARE_PATCH', 'LOW', 'COMPLETED',
           'lin.zhiyuan@dc1', $2::timestamptz, FALSE,
           'Zone-B 例行微码升级，已验收关闭，不可重复回滚。', 1)
      `,
      [
        new Date(nowMsVal - 18 * 60_000).toISOString(),
        new Date(nowMsVal - 48 * 3600_000).toISOString(),
      ],
    );
  }

  async function injectFaultTx(
    tx: PgTransaction,
    actor = 'fault-simulator@netops',
  ): Promise<FaultInjectResponse> {
    const rng = createDeterministicRng(SIMULATION_SEED + 101);
    const nowMsVal = Math.floor(Date.now() / 1000) * 1000;
    const nowIso = new Date(nowMsVal).toISOString();
    const semVer = catalog.getActiveVersion();

    const beforeRes = await tx.query<Record<string, unknown>>(
      `SELECT link_id, link_status, optical_rx_dbm, packet_loss_pct, latency_ms, row_version
       FROM cmdb.network_links WHERE link_id = 'LNK-SP1-LF1' FOR UPDATE`,
    );
    const beforeLink = beforeRes.rows[0] ?? {};

    await tx.query(`
      UPDATE cmdb.network_links
      SET link_status = 'DEGRADED',
          optical_rx_dbm = -16.8,
          packet_loss_pct = 14.6,
          latency_ms = 188.4,
          utilization_pct = 43.2,
          traffic_role = 'PRIMARY',
          is_active_forwarding = TRUE,
          row_version = row_version + 1
      WHERE link_id = 'LNK-SP1-LF1'
    `);

    await tx.query(`
      UPDATE cmdb.network_links
      SET link_status = 'HEALTHY',
          traffic_role = 'BACKUP',
          utilization_pct = 18.3,
          optical_rx_dbm = -2.9,
          packet_loss_pct = 0.002,
          latency_ms = 1.5,
          is_active_forwarding = FALSE,
          row_version = row_version + 1
      WHERE link_id = 'LNK-SP2-LF1'
    `);

    await tx.query(`
      UPDATE cmdb.application_link_deps
      SET dependency_role = CASE
            WHEN dep_id IN ('DEP-PAY-PRI', 'DEP-LLM-PRI') THEN 'ACTIVE_PATH'
            WHEN dep_id IN ('DEP-PAY-BKP', 'DEP-LLM-BKP') THEN 'BACKUP_PATH'
            ELSE dependency_role
          END,
          traffic_share_pct = CASE
            WHEN dep_id = 'DEP-PAY-PRI' THEN 100.0
            WHEN dep_id = 'DEP-PAY-BKP' THEN 0.0
            WHEN dep_id = 'DEP-LLM-PRI' THEN 65.0
            WHEN dep_id = 'DEP-LLM-BKP' THEN 0.0
            ELSE traffic_share_pct
          END,
          row_version = row_version + 1
      WHERE dep_id IN ('DEP-PAY-PRI', 'DEP-PAY-BKP', 'DEP-LLM-PRI', 'DEP-LLM-BKP')
    `);

    await tx.query(`
      UPDATE cmdb.network_devices
      SET operational_status = 'DEGRADED', row_version = row_version + 1
      WHERE device_id IN ('SPINE-01', 'LEAF-01')
    `);

    await tx.query(`
      UPDATE cmdb.network_interfaces
      SET operational_status = 'DEGRADED', admin_status = 'UP', row_version = row_version + 1
      WHERE interface_id IN ('SPINE-01:et-0/0/1', 'LEAF-01:et-0/0/49')
    `);

    await tx.query(`
      UPDATE cmdb.applications
      SET current_status = 'DEGRADED', row_version = row_version + 1
      WHERE app_id IN ('APP-PAY-GW', 'APP-LLM-INF')
    `);

    await tx.query(`
      UPDATE itsm.change_requests
      SET status = 'SUSPECTED_ROOT_CAUSE', rollback_ready = TRUE, row_version = row_version + 1
      WHERE cr_id = 'CHG-2026-0412'
    `);

    await tx.query(
      `
        INSERT INTO itsm.trouble_tickets (
          ticket_id, title, severity, status, primary_app_id,
          root_cause_link_id, suspected_cr_id, assigned_team_id,
          created_at, updated_at, summary, row_version
        ) VALUES (
          'INC-2026-8801',
          '[P1] 核心支付网关与在线推理 SLA 劣化 — Spine-01->Leaf-01 光衰及告警风暴',
          'P1', 'OPEN', 'APP-PAY-GW',
          'LNK-SP1-LF1', 'CHG-2026-0412', 'TEAM-CORE-NET',
          $1::timestamptz, $2::timestamptz,
          '24 条级联告警指向 LNK-SP1-LF1 光功率衰减 (-16.8 dBm) 与近期发布变更 CHG-2026-0412，需先切流至健康备用链路 LNK-SP2-LF1 再隔离故障口并回滚变更。',
          1
        )
        ON CONFLICT (ticket_id) DO UPDATE SET
          status = 'OPEN',
          updated_at = EXCLUDED.updated_at,
          summary = EXCLUDED.summary,
          row_version = itsm.trouble_tickets.row_version + 1
      `,
      [nowIso, nowIso],
    );

    await tx.query('DELETE FROM telemetry.event_records');

    // Batch insert 24 cascade alarms
    {
      const evVals: unknown[] = [];
      const evTuples = CASCADE_ALARM_TEMPLATES.map((tpl, idx) => {
        const traceId = `4bf92f3577b34da6a3ce929d0e${(idx + 1).toString(16).padStart(6, '0')}`;
        const detectedAt = new Date(
          nowMsVal - (CASCADE_ALARM_TEMPLATES.length - idx) * 2_000,
        ).toISOString();
        const b = idx * 10;
        evVals.push(
          tpl.event_id,
          tpl.resource_id,
          tpl.link_id,
          tpl.app_id,
          tpl.event_type,
          tpl.severity,
          tpl.is_root_cause,
          traceId,
          tpl.message,
          detectedAt,
        );
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, 'LNK-SP1-LF1', 'CHG-2026-0412', $${b + 8}, $${b + 9}, $${b + 10}::timestamptz, NULL, 'ACTIVE', 1)`;
      });
      await tx.query(
        `INSERT INTO telemetry.event_records (
          event_id, resource_id, link_id, app_id, event_type, severity,
          is_root_cause, root_cause_link_id, correlated_change_id,
          otel_trace_id, message, detected_at, cleared_at, status, row_version
        ) VALUES ${evTuples.join(', ')}`,
        evVals,
      );
    }

    // Batch insert 5 spike metric samples
    {
      const spVals: unknown[] = [];
      const spTuples: string[] = [];
      for (let step = 0; step < 5; step += 1) {
        const ts = new Date(nowMsVal + step * 15_000).toISOString();
        const frac = (step + 1) / 5.0;
        const b = step * 8;
        spVals.push(
          'otel-netops-collector',
          'SPINE-01',
          'LNK-SP1-LF1',
          round2(-3.1 - 13.7 * frac + rng.uniform(-0.2, 0.2)),
          round3(14.6 * frac + rng.uniform(-0.3, 0.3)),
          round2(1.4 + 187.0 * frac + rng.uniform(-2.0, 2.0)),
          round2(43.2 + rng.uniform(-1.0, 1.0)),
          ts,
        );
        spTuples.push(
          `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}::timestamptz)`,
        );
      }
      await tx.query(
        `INSERT INTO telemetry.metric_samples (
          otel_service_name, device_id, link_id,
          optical_rx_dbm, packet_loss_pct, p99_latency_ms,
          utilization_pct, recorded_at
        ) VALUES ${spTuples.join(', ')}`,
        spVals,
      );
    }

    await appendProvOpTx(tx, {
      opId: nextOpId('OP-INJ'),
      actionType: 'inject_fault',
      actor,
      semanticVersion: semVer,
      targetEntity: 'LNK-SP1-LF1',
      requestPayload: { scenario: 'spine01_optical_attenuation_bgp_misconfig' },
      beforeSnapshot: { link: beforeLink },
      afterSnapshot: {
        link_id: 'LNK-SP1-LF1',
        link_status: 'DEGRADED',
        optical_rx_dbm: -16.8,
        packet_loss_pct: 14.6,
        latency_ms: 188.4,
        active_alarms: CASCADE_ALARM_TEMPLATES.length,
        ticket_id: 'INC-2026-8801',
      },
      entityVersionsAfter: {},
      shaclConforms: true,
      shaclReport: { note: 'Fault injection simulator event' },
      dbStatus: 'COMMITTED',
      provStatus: 'committed',
      summary: '注入核心光路光衰告警风暴 (24 条级联告警 + P1 工单 INC-2026-8801)',
    });

    return {
      injected: true,
      alarms_generated: CASCADE_ALARM_TEMPLATES.length,
      root_cause_link_id: 'LNK-SP1-LF1',
      suspected_cr_id: 'CHG-2026-0412',
      ticket_id: 'INC-2026-8801',
    };
  }

  async function verifyProvChainFromDb(): Promise<{
    valid: boolean;
    checked_records: number;
    head_hash: string;
    broken_at_op_id: string | null;
    reason: string;
    entries: ProvAuditEntry[];
    rawRows: RawProvRow[];
  }> {
    const res = await pg.query<RawProvRow>(
      `SELECT * FROM audit.prov_operations ORDER BY seq_id ASC`,
    );
    const entries = res.rows.map(rowToProvAuditEntry);
    const check = verifyProvChain(entries, GENESIS_HASH);
    const brokenOpId =
      check.brokenAt !== null && check.brokenAt >= 0 && check.brokenAt < entries.length
        ? entries[check.brokenAt].id
        : null;

    return {
      valid: check.valid,
      checked_records: check.length,
      head_hash: check.headHash,
      broken_at_op_id: brokenOpId,
      reason: check.valid ? 'OK' : (check.reason ?? 'Hash chain verification failed'),
      entries,
      rawRows: res.rows,
    };
  }

  async function checkChangeFreezeTx(
    tx: PgTransaction,
    zone: string,
  ): Promise<{ inFreeze: boolean; hasP1: boolean; satisfied: boolean }> {
    const freezeRes = await tx.query<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM cmdb.maintenance_windows
       WHERE zone = $1 AND window_type = 'CHANGE_FREEZE' AND is_active = TRUE`,
      [zone],
    );
    const inFreeze = Number(freezeRes.rows[0]?.cnt ?? 0) > 0;

    const p1Res = await tx.query<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM itsm.trouble_tickets
       WHERE severity = 'P1' AND status IN ('OPEN', 'MITIGATED')`,
    );
    const hasP1 = Number(p1Res.rows[0]?.cnt ?? 0) > 0;
    return { inFreeze, hasP1, satisfied: !inFreeze || hasP1 };
  }

  async function hasAiFabricTableTx(tx: PgTransaction): Promise<boolean> {
    const res = await tx.query<{ exists_flag: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.tables
         WHERE table_schema = 'ai_fabric' AND table_name = 'rdma_gpu_slices'
       ) AS exists_flag`,
    );
    return Boolean(res.rows[0]?.exists_flag);
  }

  async function buildOverviewInternal(): Promise<OverviewData> {
    const activeVer = catalog.getActiveVersion();

    const [
      devicesRes,
      linksRes,
      appsRes,
      depsRes,
      mwRes,
      alarmsRes,
      crsRes,
      ticketsRes,
      rdmaExistsRes,
      chainCheck,
    ] = await Promise.all([
      pg.query<NetworkDevice>('SELECT * FROM cmdb.network_devices ORDER BY device_id'),
      pg.query<NetworkLink>('SELECT * FROM cmdb.network_links ORDER BY link_id'),
      pg.query<ApplicationSlice>('SELECT * FROM cmdb.applications ORDER BY sla_tier, app_id'),
      pg.query<AppLinkDep>('SELECT * FROM cmdb.application_link_deps ORDER BY dep_id'),
      pg.query<MaintenanceWindow>('SELECT * FROM cmdb.maintenance_windows ORDER BY window_id'),
      pg.query<Record<string, unknown>>(`
        SELECT * FROM telemetry.event_records
        ORDER BY
          CASE status WHEN 'ACTIVE' THEN 0 WHEN 'SUPPRESSED' THEN 1 ELSE 2 END,
          is_root_cause DESC,
          detected_at DESC
      `),
      pg.query<Record<string, unknown>>(
        'SELECT * FROM itsm.change_requests ORDER BY executed_at DESC',
      ),
      pg.query<Record<string, unknown>>(`
        SELECT t.*, s.team_name, s.on_call_engineer
        FROM itsm.trouble_tickets t
        JOIN itsm.sre_teams s ON s.team_id = t.assigned_team_id
        ORDER BY t.created_at DESC
      `),
      pg.query<{ exists_flag: boolean }>(`
        SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'ai_fabric' AND table_name = 'rdma_gpu_slices'
        ) AS exists_flag
      `),
      verifyProvChainFromDb(),
    ]);

    const rdmaTableExists = Boolean(rdmaExistsRes.rows[0]?.exists_flag);
    let rdmaSlices: RdmaGpuSlice[] = [];
    if (rdmaTableExists) {
      const rdmaRes = await pg.query<RdmaGpuSlice>(
        'SELECT * FROM ai_fabric.rdma_gpu_slices ORDER BY slice_id',
      );
      rdmaSlices = rdmaRes.rows.map((r) => ({
        ...r,
        gpu_count: Number(r.gpu_count),
        ecn_drop_threshold_pct: Number(r.ecn_drop_threshold_pct),
        current_ecn_drop_pct: Number(r.current_ecn_drop_pct),
        pfc_pause_rate: Number(r.pfc_pause_rate),
        rack_x: Number(r.rack_x),
        rack_z: Number(r.rack_z),
      }));
    }

    const devices: NetworkDevice[] = devicesRes.rows.map((d) => ({
      ...d,
      x_pos: Number(d.x_pos),
      y_pos: Number(d.y_pos),
      z_pos: Number(d.z_pos),
      row_version: Number(d.row_version),
    }));

    const links: NetworkLink[] = linksRes.rows.map((l) => ({
      ...l,
      capacity_gbps: Number(l.capacity_gbps),
      utilization_pct: Number(l.utilization_pct),
      optical_rx_dbm: Number(l.optical_rx_dbm),
      packet_loss_pct: Number(l.packet_loss_pct),
      latency_ms: Number(l.latency_ms),
      is_active_forwarding: Boolean(l.is_active_forwarding),
      row_version: Number(l.row_version),
    }));

    const applications: ApplicationSlice[] = appsRes.rows.map((a) => ({
      ...a,
      min_active_uplinks: Number(a.min_active_uplinks),
      max_latency_sla_ms: Number(a.max_latency_sla_ms),
      x_pos: Number(a.x_pos),
      z_pos: Number(a.z_pos),
      row_version: Number(a.row_version),
    }));

    const appLinkDeps: AppLinkDep[] = depsRes.rows.map((d) => ({
      ...d,
      traffic_share_pct: Number(d.traffic_share_pct),
    }));

    const alarms: AlarmEvent[] = alarmsRes.rows.map((a) => ({
      event_id: String(a.event_id),
      resource_id: String(a.resource_id),
      link_id: a.link_id ? String(a.link_id) : null,
      app_id: a.app_id ? String(a.app_id) : null,
      event_type: String(a.event_type),
      severity: a.severity as AlarmEvent['severity'],
      is_root_cause: Boolean(a.is_root_cause),
      root_cause_link_id: a.root_cause_link_id ? String(a.root_cause_link_id) : null,
      correlated_change_id: a.correlated_change_id ? String(a.correlated_change_id) : null,
      otel_trace_id: String(a.otel_trace_id),
      message: String(a.message),
      detected_at: toIsoString(a.detected_at),
      cleared_at: toNullableIsoString(a.cleared_at),
      status: a.status as AlarmEvent['status'],
    }));

    const changeRequests: ChangeRequest[] = crsRes.rows.map((c) => ({
      cr_id: String(c.cr_id),
      title: String(c.title),
      target_device_id: String(c.target_device_id),
      target_link_id: c.target_link_id ? String(c.target_link_id) : null,
      change_type: String(c.change_type),
      risk_level: String(c.risk_level),
      status: String(c.status),
      executed_by: String(c.executed_by),
      executed_at: toIsoString(c.executed_at),
      rollback_ready: Boolean(c.rollback_ready),
      description: String(c.description),
    }));

    const troubleTickets: TroubleTicket[] = ticketsRes.rows.map((t) => ({
      ticket_id: String(t.ticket_id),
      title: String(t.title),
      severity: String(t.severity),
      status: String(t.status),
      primary_app_id: String(t.primary_app_id),
      root_cause_link_id: t.root_cause_link_id ? String(t.root_cause_link_id) : null,
      suspected_cr_id: t.suspected_cr_id ? String(t.suspected_cr_id) : null,
      assigned_team_id: String(t.assigned_team_id),
      team_name: String(t.team_name),
      on_call_engineer: String(t.on_call_engineer),
      created_at: toIsoString(t.created_at),
      updated_at: toIsoString(t.updated_at),
      summary: String(t.summary),
    }));

    const activeAlarms = alarms.filter((a) => a.status === 'ACTIVE');
    const tier1Apps = applications.filter((a) => a.sla_tier === 'Tier-1');
    const tier1Degraded = tier1Apps.filter((a) => a.current_status !== 'HEALTHY');
    const openP1 = troubleTickets.filter((t) => t.severity === 'P1' && t.status !== 'RESOLVED');
    const worstOptical =
      links.length > 0 ? Math.min(...links.map((l) => l.optical_rx_dbm)) : -3.0;
    const maxLatency = links.length > 0 ? Math.max(...links.map((l) => l.latency_ms)) : 1.0;
    const degradedLinkIds = links
      .filter((l) => l.link_status === 'DEGRADED' || l.link_status === 'FAILED')
      .map((l) => l.link_id);
    const rdmaGpuCount =
      activeVer === 'v1.1' ? rdmaSlices.reduce((sum, s) => sum + s.gpu_count, 0) : 0;

    return {
      active_semantic_version: activeVer,
      query_mode_badge: BROWSER_QUERY_MODE_LABEL,
      rdma_table_exists: rdmaTableExists,
      rdma_semantic_active: activeVer === 'v1.1' && rdmaTableExists,
      kpis: {
        tier1_total: tier1Apps.length,
        tier1_healthy: tier1Apps.length - tier1Degraded.length,
        tier1_degraded: tier1Degraded.length,
        active_alarm_count: activeAlarms.length,
        total_alarm_count: alarms.length,
        open_p1_tickets: openP1.length,
        worst_optical_dbm: round2(worstOptical),
        max_latency_ms: round2(maxLatency),
        degraded_link_ids: degradedLinkIds,
        rdma_gpu_count: rdmaGpuCount,
        prov_chain_valid: chainCheck.valid,
        prov_record_count: chainCheck.checked_records,
      },
      devices,
      links,
      applications,
      app_link_deps: appLinkDeps,
      maintenance_windows: mwRes.rows.map((m) => ({
        ...m,
        is_active: Boolean(m.is_active),
      })),
      alarms,
      change_requests: changeRequests,
      trouble_tickets: troubleTickets,
      rdma_slices: rdmaSlices,
    };
  }

  async function buildDiscoveryFromIntrospection(): Promise<EvolutionStatus['discovery']> {
    const schemaInfo = await pg.introspectSchema('ai_fabric');
    const rdmaTable = schemaInfo.tables.find((t) => t.name === 'rdma_gpu_slices');
    if (!rdmaTable) {
      return {
        rdma_discovered: false,
        target_schema: 'ai_fabric',
        target_table: 'rdma_gpu_slices',
        primary_key: null,
        columns: [],
        foreign_keys: [],
      };
    }

    return {
      rdma_discovered: rdmaTable.columns.length > 0,
      target_schema: 'ai_fabric',
      target_table: 'rdma_gpu_slices',
      primary_key: rdmaTable.primaryKeyColumns[0] ?? null,
      columns: rdmaTable.columns.map((c) => ({
        column_name: c.name,
        data_type: c.dataType,
        is_nullable: c.nullable ? 'YES' : 'NO',
      })),
      foreign_keys: rdmaTable.foreignKeys.map((fk) => ({
        column_name: fk.columnName,
        foreign_schema: fk.referencedSchema,
        foreign_table: fk.referencedTable,
        foreign_column: fk.referencedColumn,
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // Lifecycle: Cold Start Initialization
  // ---------------------------------------------------------------------------
  async function init(): Promise<void> {
    if (ready && pg.isReady()) {
      return;
    }
    if (initPromise) {
      return initPromise;
    }

    initPromise = (async () => {
      emitBootstrap({
        phase: 'loading',
        stage: 'pglite:creating',
        message: PGLITE_STAGE_LABELS['pglite:creating'],
      });

      try {
        await pg.init();
        emitBootstrap({
          phase: 'loading',
          stage: 'pglite:seeding',
          message: PGLITE_STAGE_LABELS['pglite:seeding'],
        });

        await pg.runTransaction(async (tx) => {
          await populateBusinessTablesTx(tx);
          await upsertSemanticVersionTx(
            tx,
            'v1.0',
            'ACTIVE',
            'system-bootstrap',
            'Initial NORIA-O v1.0 baseline (CMDB + Telemetry + ITSM + Audit)',
          );
          if (injectInitialFault) {
            await injectFaultTx(tx, 'system-bootstrap@netops');
          }
        });

        ready = true;
        emitBootstrap({
          phase: 'ready',
          stage: 'pglite:initialized',
          message: PGLITE_STAGE_LABELS['pglite:initialized'],
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        emitBootstrap({
          phase: 'error',
          stage: 'pglite:error',
          message: `浏览器 VKG 数据库初始化失败: ${msg}`,
        });
        throw err;
      } finally {
        initPromise = null;
      }
    })();

    return initPromise;
  }

  async function ensureReady(signal?: AbortSignal): Promise<void> {
    throwIfAborted(signal);
    if (!ready || !pg.isReady()) {
      await init();
    }
    throwIfAborted(signal);
  }

  async function dispose(): Promise<void> {
    ready = false;
    await pg.close();
  }

  // ---------------------------------------------------------------------------
  // DemoApiClient Implementation
  // ---------------------------------------------------------------------------
  async function getOverview(signal?: AbortSignal): Promise<OverviewData> {
    await ensureReady(signal);
    const data = await buildOverviewInternal();
    throwIfAborted(signal);
    return data;
  }

  async function getMetrics(
    entityId: string,
    signal?: AbortSignal,
  ): Promise<{ entity_id: string; samples: MetricSample[] }> {
    await ensureReady(signal);
    const res = await pg.query<Record<string, unknown>>(
      `
        SELECT sample_id, device_id, link_id, optical_rx_dbm, packet_loss_pct,
               p99_latency_ms, utilization_pct, recorded_at
        FROM telemetry.metric_samples
        WHERE link_id = $1 OR device_id = $2
        ORDER BY recorded_at DESC
        LIMIT 36
      `,
      [entityId, entityId],
    );
    throwIfAborted(signal);

    const samples: MetricSample[] = res.rows.reverse().map((r) => ({
      sample_id: Number(r.sample_id),
      device_id: r.device_id ? String(r.device_id) : null,
      link_id: r.link_id ? String(r.link_id) : null,
      optical_rx_dbm: Number(r.optical_rx_dbm),
      packet_loss_pct: Number(r.packet_loss_pct),
      p99_latency_ms: Number(r.p99_latency_ms),
      utilization_pct: Number(r.utilization_pct),
      recorded_at: toIsoString(r.recorded_at),
    }));

    return { entity_id: entityId, samples };
  }

  async function seedDatabase(dropAiFabric = false, signal?: AbortSignal): Promise<unknown> {
    await ensureReady(signal);
    return pg.runExclusive(async () => {
      throwIfAborted(signal);
      await pg.runTransaction(
        async (tx) => {
          if (dropAiFabric) {
            await tx.exec('DROP SCHEMA IF EXISTS ai_fabric CASCADE');
            v11CandidateGenerated = false;
          }

          await tx.exec(`
            TRUNCATE TABLE
              audit.prov_operations,
              itsm.trouble_tickets,
              itsm.change_requests,
              itsm.sre_teams,
              telemetry.event_records,
              telemetry.metric_samples,
              cmdb.maintenance_windows,
              cmdb.application_link_deps,
              cmdb.applications,
              cmdb.network_links,
              cmdb.network_interfaces,
              cmdb.network_devices
            RESTART IDENTITY CASCADE
          `);

          await populateBusinessTablesTx(tx);
          await tx.query('DELETE FROM audit.semantic_versions');

          const activeVer = catalog.getActiveVersion() as 'v1.0' | 'v1.1';
          if (dropAiFabric && activeVer !== 'v1.0') {
            catalog.switchVersion('v1.0');
          }
          const finalVer = catalog.getActiveVersion() as 'v1.0' | 'v1.1';
          await upsertSemanticVersionTx(
            tx,
            'v1.0',
            finalVer === 'v1.0' ? 'ACTIVE' : 'INACTIVE',
            'system-bootstrap',
            'Initial NORIA-O v1.0 baseline (CMDB + Telemetry + ITSM + Audit)',
          );
          if (finalVer === 'v1.1') {
            await upsertSemanticVersionTx(
              tx,
              'v1.1',
              'ACTIVE',
              'system-bootstrap',
              'Active evolved semantic version v1.1',
            );
          }
        },
        { useLock: false },
      );

      return {
        seed: SIMULATION_SEED,
        devices: DEVICES.length,
        links: LINK_SPECS.length,
        applications: APPLICATIONS.length,
        baseline_samples: LINK_SPECS.length * 20,
      };
    });
  }

  async function injectFault(signal?: AbortSignal): Promise<FaultInjectResponse> {
    await ensureReady(signal);
    return pg.runTransaction(async (tx) => {
      throwIfAborted(signal);
      return injectFaultTx(tx, 'fault-simulator@netops');
    });
  }

  async function demoReset(options?: {
    target_version?: string;
    actor?: string;
    signal?: AbortSignal;
  }): Promise<DemoResetResponse> {
    await ensureReady(options?.signal);
    const t0 = nowMs();
    const targetVer = (options?.target_version ?? 'v1.0') as 'v1.0' | 'v1.1';
    const actor = options?.actor ?? 'demo-presenter@netops';

    if (!ALLOWED_SEMANTIC_VERSIONS.has(targetVer)) {
      throw new Error(`Version ${targetVer} not allowed`);
    }

    return pg.runExclusive(async () => {
      throwIfAborted(options?.signal);
      const previousVer = catalog.getActiveVersion() as 'v1.0' | 'v1.1';
      let switched = false;
      let resetAuditOpId = '';

      await pg.runTransaction(
        async (tx) => {
          try {
            // Preserve ai_fabric.rdma_gpu_slices across FK-cascading CMDB truncate
            const rdmaExists = await hasAiFabricTableTx(tx);
            let savedRdmaRows: Array<Record<string, unknown>> = [];
            if (rdmaExists) {
              const r = await tx.query<Record<string, unknown>>(
                'SELECT * FROM ai_fabric.rdma_gpu_slices ORDER BY slice_id',
              );
              savedRdmaRows = r.rows;
            }

            if (targetVer !== previousVer) {
              if (targetVer === 'v1.1' && !rdmaExists) {
                throw new Error('Semantic v1.1 requires ai_fabric.rdma_gpu_slices to be onboarded first.');
              }
              catalog.switchVersion(targetVer);
              switched = true;
              const switchAction = targetVer === 'v1.0' ? 'evolve_rollback' : 'evolve_apply';
              await upsertSemanticVersionTx(
                tx,
                targetVer,
                'ACTIVE',
                actor,
                `Reset switched semantic version ${previousVer} -> ${targetVer}`,
              );
              await appendProvOpTx(tx, {
                opId: nextOpId('OP-EVO'),
                actionType: switchAction,
                actor,
                semanticVersion: targetVer,
                targetEntity: `semantic/${targetVer}`,
                requestPayload: {
                  action: targetVer === 'v1.0' ? 'rollback' : 'apply',
                  from_version: previousVer,
                  to_version: targetVer,
                },
                beforeSnapshot: { active_semantic_version: previousVer },
                afterSnapshot: { active_semantic_version: targetVer },
                entityVersionsAfter: {},
                shaclConforms: true,
                shaclReport: { note: `Switched semantic catalog to ${targetVer} during demo reset` },
                dbStatus: 'COMMITTED',
                provStatus: 'evolved',
                summary: `演练复位切换语义版本 ${previousVer} → ${targetVer}`,
              });
            }

            await tx.exec(`
              TRUNCATE TABLE
                itsm.trouble_tickets,
                itsm.change_requests,
                itsm.sre_teams,
                telemetry.event_records,
                telemetry.metric_samples,
                cmdb.maintenance_windows,
                cmdb.application_link_deps,
                cmdb.applications,
                cmdb.network_links,
                cmdb.network_interfaces,
                cmdb.network_devices
              RESTART IDENTITY CASCADE
            `);

            await populateBusinessTablesTx(tx);

            if (rdmaExists && savedRdmaRows.length > 0) {
              for (const row of savedRdmaRows) {
                await tx.query(
                  `
                    INSERT INTO ai_fabric.rdma_gpu_slices (
                      slice_id, slice_name, gpu_cluster_model, gpu_count,
                      leaf_device_id, uplink_link_id, roce_version,
                      ecn_drop_threshold_pct, current_ecn_drop_pct, pfc_pause_rate,
                      slice_status, rack_x, rack_z, row_version
                    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
                  `,
                  [
                    row.slice_id,
                    row.slice_name,
                    row.gpu_cluster_model,
                    Number(row.gpu_count),
                    row.leaf_device_id,
                    row.uplink_link_id,
                    row.roce_version,
                    Number(row.ecn_drop_threshold_pct),
                    Number(row.current_ecn_drop_pct),
                    Number(row.pfc_pause_rate),
                    row.slice_status,
                    Number(row.rack_x),
                    Number(row.rack_z),
                    Number(row.row_version ?? 1),
                  ],
                );
              }
            }

            const semVerNow = catalog.getActiveVersion();
            const resetProv = await appendProvOpTx(tx, {
              opId: nextOpId('OP-RST'),
              actionType: 'demo_reset',
              actor,
              semanticVersion: semVerNow,
              targetEntity: 'cmdb/telemetry/itsm',
              requestPayload: { preserve_audit: true, semantic_version: semVerNow },
              beforeSnapshot: {},
              afterSnapshot: {
                seed: SIMULATION_SEED,
                devices: DEVICES.length,
                links: LINK_SPECS.length,
                active_alarms: 0,
              },
              entityVersionsAfter: {},
              shaclConforms: true,
              shaclReport: { note: 'Deterministic demo business state reset with audit preserved' },
              dbStatus: 'COMMITTED',
              provStatus: 'reset',
              summary: `复位业务基线至 ${semVerNow}（完整保留防篡改审计链）`,
            });
            resetAuditOpId = resetProv.op_id;
          } catch (err) {
            if (switched) {
              catalog.switchVersion(previousVer);
            }
            throw err;
          }
        },
        { useLock: false },
      );

      // Quick readiness probe against active catalog
      const probeT0 = nowMs();
      await pg.query('SELECT 1 AS ok');
      const probeMs = round2(nowMs() - probeT0);

      const chain = await verifyProvChainFromDb();
      const snapshot = await buildOverviewInternal();
      const elapsedMs = round2(nowMs() - t0);

      return {
        reset: true,
        switched_version: switched,
        previous_version: previousVer,
        active_semantic_version: snapshot.active_semantic_version,
        ontop_ready: true,
        ontop_probe_ms: probeMs,
        elapsed_ms: elapsedMs,
        audit_op_id: resetAuditOpId,
        audit_chain: {
          valid: chain.valid,
          checked_records: chain.checked_records,
          head_hash: chain.head_hash,
          broken_at_op_id: chain.broken_at_op_id,
          reason: chain.reason,
        },
        overview: snapshot,
      };
    });
  }

  async function getVkgPresets(
    signal?: AbortSignal,
  ): Promise<{ active_semantic_version: string; presets: VkgPreset[] }> {
    await ensureReady(signal);
    const activeVer = catalog.getActiveVersion();
    const presets: VkgPreset[] = NETOPS_PRESET_ORDER.map((id) => {
      const spec = NETOPS_COMPILED_QUERIES[id];
      const available = spec.minVersion === 'v1.0' || activeVer === spec.minVersion;
      return {
        id: spec.id,
        title: spec.title,
        subtitle: spec.subtitle,
        schemas: [...spec.schemas],
        min_version: spec.minVersion,
        description: spec.description,
        sparql: spec.sparql,
        available,
      };
    });
    return { active_semantic_version: activeVer, presets };
  }

  async function runVkgQuery(sparql: string, signal?: AbortSignal): Promise<VkgQueryResult> {
    await ensureReady(signal);
    const matchedId = findCompiledQueryIdBySparql(sparql);
    if (!matchedId) {
      throw new Error(BROWSER_CUSTOM_SPARQL_NOTICE);
    }

    try {
      const execRes = await catalog.executePresetQuery<Record<string, string | null>>(
        pg,
        matchedId,
      );
      throwIfAborted(signal);
      const spec = NETOPS_COMPILED_QUERIES[matchedId];
      return {
        semantic_version: execRes.semanticVersion,
        sparql: execRes.sparql,
        reformulated_sql: execRes.ontopSql,
        reformulated_iq: spec.ontopIq,
        variables: execRes.columns,
        rows: execRes.rows,
        row_count: execRes.rowCount,
        elapsed_ms: execRes.durationMs,
        query_mode: BROWSER_QUERY_MODE_LABEL,
      };
    } catch (err) {
      if (err instanceof SemanticCatalogError && err.code === 'QUERY_NOT_IN_VERSION') {
        throw new Error(
          `当前语义版本为 ${err.activeVersion}，查询「${matchedId}」需先上线 v1.1 动态本体后方可执行。`,
        );
      }
      throw err;
    }
  }

  // ---------------------------------------------------------------------------
  // Kinetic Dynamic Ontology Actions (SHACL Guardrails + Tx Rollback + PROV-O)
  // ---------------------------------------------------------------------------
  async function actionIsolate(
    linkId: string,
    signal?: AbortSignal,
    actor = 'sre-copilot@netops',
  ): Promise<ActionResponse> {
    await ensureReady(signal);
    const semVer = catalog.getActiveVersion();
    const shapesTurtle = catalog.getActiveBundle().shaclTurtle;
    const reqPayload = { link_id: linkId, actor };

    return pg.runExclusive(async () => {
      throwIfAborted(signal);

      type IsolateOutcome =
        | {
            rejected: true;
            shacl: NetOpsShaclReport;
            runtimeReport: RuntimeShaclReport;
            snapshot: Record<string, unknown>;
          }
        | {
            rejected: false;
            shacl: NetOpsShaclReport;
            audit: ProvOperation;
          };

      const outcome = await pg.runTransaction<IsolateOutcome>(
        async (tx) => {
          const linkRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM cmdb.network_links WHERE link_id = $1 FOR UPDATE',
            [linkId],
          );
          if (linkRes.rows.length === 0) {
            await tx.rollback();
            throw new Error(`Link '${linkId}' not found`);
          }
          const linkBefore = linkRes.rows[0];

          const peersRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM cmdb.network_links WHERE redundancy_group = $1 ORDER BY link_id FOR UPDATE',
            [linkBefore.redundancy_group],
          );
          const peerLinks = peersRes.rows;

          const ifacesRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM cmdb.network_interfaces WHERE interface_id IN ($1, $2) ORDER BY interface_id FOR UPDATE',
            [linkBefore.src_interface_id, linkBefore.dst_interface_id],
          );
          const ifacesBefore = ifacesRes.rows;

          const devsRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM cmdb.network_devices WHERE device_id IN ($1, $2) ORDER BY device_id FOR UPDATE',
            [linkBefore.src_device_id, linkBefore.dst_device_id],
          );
          const devicesBefore = devsRes.rows;
          const dstZone =
            String(
              devicesBefore.find((d) => d.device_id === linkBefore.dst_device_id)?.zone ?? 'Zone-A',
            );

          const appIdRes = await tx.query<{ app_id: string }>(
            'SELECT DISTINCT app_id FROM cmdb.application_link_deps WHERE link_id = $1 ORDER BY app_id',
            [linkId],
          );
          const appIds = appIdRes.rows.map((r) => r.app_id);

          let appsBefore: Array<Record<string, unknown>> = [];
          if (appIds.length > 0) {
            const appsRes = await tx.query<Record<string, unknown>>(
              `SELECT * FROM cmdb.applications WHERE app_id IN (${inPlaceholders(appIds.length)}) ORDER BY app_id FOR UPDATE`,
              appIds,
            );
            appsBefore = appsRes.rows;
          }

          // Compute Tier-1 impact projections
          const tier1Impacts: Array<{ appId: string; remainingHealthyActiveUplinks: number }> = [];
          for (const app of appsBefore) {
            if (app.sla_tier !== 'Tier-1') continue;
            const remRes = await tx.query<{ healthy_active: number | string }>(
              `
                SELECT COUNT(*) AS healthy_active
                FROM cmdb.application_link_deps d
                JOIN cmdb.network_links l ON l.link_id = d.link_id
                WHERE d.app_id = $1
                  AND d.link_id <> $2
                  AND d.dependency_role = 'ACTIVE_PATH'
                  AND l.link_status = 'HEALTHY'
                  AND l.is_active_forwarding = TRUE
              `,
              [app.app_id, linkId],
            );
            tier1Impacts.push({
              appId: String(app.app_id),
              remainingHealthyActiveUplinks: Number(remRes.rows[0]?.healthy_active ?? 0),
            });
          }

          const { inFreeze, hasP1, satisfied: freezeOk } = await checkChangeFreezeTx(tx, dstZone);

          // v1.1 RDMA zero-drop impact check
          const rdmaImpacts: Array<{
            sliceId: string;
            projectedEcnDropPct: number;
            remainingHealthyActiveUplinks: number;
          }> = [];
          if (semVer === 'v1.1' && (await hasAiFabricTableTx(tx))) {
            const rdmaRes = await tx.query<Record<string, unknown>>(
              'SELECT * FROM ai_fabric.rdma_gpu_slices WHERE uplink_link_id = $1 FOR UPDATE',
              [linkId],
            );
            for (const sl of rdmaRes.rows) {
              const healthyPeers = peerLinks.filter(
                (p) =>
                  p.link_id !== linkId &&
                  p.link_status === 'HEALTHY' &&
                  Boolean(p.is_active_forwarding),
              ).length;
              const projEcn = healthyPeers > 0 ? Number(sl.current_ecn_drop_pct) : 0.25;
              rdmaImpacts.push({
                sliceId: String(sl.slice_id),
                projectedEcnDropPct: projEcn,
                remainingHealthyActiveUplinks: healthyPeers,
              });
            }
          }

          // Evaluate real W3C SHACL shapes via shacl-engine
          const { dataTurtle, valueLookup } = buildIsolateDataGraph({
            linkId,
            tier1Impacts,
            freezePolicySatisfied: freezeOk,
            rdmaImpacts,
          });
          const runtimeReport = await validateShaclTurtle({ shapesTurtle, dataTurtle });
          const shaclReport = toNetOpsShaclReport(runtimeReport, semVer, valueLookup);

          if (runtimeReport.blocked || !shaclReport.conforms) {
            await tx.rollback();
            return {
              rejected: true,
              shacl: shaclReport,
              runtimeReport,
              snapshot: { link: linkBefore, in_freeze: inFreeze, has_p1: hasP1 },
            };
          }

          // SHACL passed -> execute operational updates & PROV-O audit in SAME tx
          const evBeforeRes = await tx.query<Record<string, unknown>>(
            `SELECT event_id, status, cleared_at, row_version
             FROM telemetry.event_records
             WHERE link_id = $1 AND status = 'ACTIVE'
             ORDER BY event_id FOR UPDATE`,
            [linkId],
          );
          const eventsBefore = evBeforeRes.rows;

          const linkAfterRes = await tx.query<Record<string, unknown>>(
            `
              UPDATE cmdb.network_links
              SET link_status = 'ISOLATED',
                  traffic_role = 'ISOLATED',
                  is_active_forwarding = FALSE,
                  utilization_pct = 0.0,
                  row_version = row_version + 1
              WHERE link_id = $1
              RETURNING *
            `,
            [linkId],
          );
          const linkAfter = linkAfterRes.rows[0];

          const ifAfterRes = await tx.query<Record<string, unknown>>(
            `
              UPDATE cmdb.network_interfaces
              SET admin_status = 'ISOLATED',
                  operational_status = 'DOWN',
                  row_version = row_version + 1
              WHERE interface_id IN ($1, $2)
              RETURNING *
            `,
            [linkBefore.src_interface_id, linkBefore.dst_interface_id],
          );
          const ifacesAfter = ifAfterRes.rows;

          const devicesAfter: Array<Record<string, unknown>> = [];
          for (const dev of devicesBefore) {
            const badRes = await tx.query<{ bad: number | string }>(
              `SELECT COUNT(*) AS bad FROM cmdb.network_links
               WHERE (src_device_id = $1 OR dst_device_id = $2)
                 AND link_status IN ('DEGRADED', 'FAILED')`,
              [dev.device_id, dev.device_id],
            );
            const newState =
              Number(badRes.rows[0]?.bad ?? 0) === 0 ? 'UP' : String(dev.operational_status);
            const updatedDev = await tx.query<Record<string, unknown>>(
              `UPDATE cmdb.network_devices
               SET operational_status = $1, row_version = row_version + 1
               WHERE device_id = $2
               RETURNING *`,
              [newState, dev.device_id],
            );
            devicesAfter.push(updatedDev.rows[0]);
          }

          const nowIso = nowIsoSeconds();
          let eventsAfter: Array<Record<string, unknown>> = [];
          if (eventsBefore.length > 0) {
            const evIds = eventsBefore.map((e) => String(e.event_id));
            const evAfterRes = await tx.query<Record<string, unknown>>(
              `UPDATE telemetry.event_records
               SET status = 'SUPPRESSED', cleared_at = $1::timestamptz, row_version = row_version + 1
               WHERE event_id IN (${inPlaceholders(evIds.length, 2)})
               RETURNING event_id, status, cleared_at, row_version`,
              [nowIso, ...evIds],
            );
            eventsAfter = evAfterRes.rows;
          }

          const beforeSnapshot = {
            'cmdb.network_links': [linkBefore],
            'cmdb.network_interfaces': ifacesBefore,
            'cmdb.network_devices': devicesBefore,
            'telemetry.event_records': eventsBefore,
          };
          const afterSnapshot = {
            'cmdb.network_links': [linkAfter],
            'cmdb.network_interfaces': ifacesAfter,
            'cmdb.network_devices': devicesAfter,
            'telemetry.event_records': eventsAfter,
          };
          const entityVersionsAfter = {
            'cmdb.network_links': [
              { pk: String(linkAfter.link_id), row_version: Number(linkAfter.row_version) },
            ],
            'cmdb.network_interfaces': ifacesAfter.map((i) => ({
              pk: String(i.interface_id),
              row_version: Number(i.row_version),
            })),
            'cmdb.network_devices': devicesAfter.map((d) => ({
              pk: String(d.device_id),
              row_version: Number(d.row_version),
            })),
          };

          const audit = await appendProvOpTx(tx, {
            opId: nextOpId('OP-ISO'),
            actionType: 'isolate_network_link',
            actor,
            semanticVersion: semVer,
            targetEntity: linkId,
            requestPayload: reqPayload,
            beforeSnapshot,
            afterSnapshot,
            entityVersionsAfter,
            shaclConforms: true,
            shaclReport: shaclReport as unknown as Record<string, unknown>,
            runtimeShaclReport: runtimeReport,
            dbStatus: 'COMMITTED',
            provStatus: 'committed',
            summary: `安全隔离劣化故障链路 ${linkId} 并抑制 ${eventsAfter.length} 条关联告警`,
          });

          return { rejected: false, shacl: shaclReport, audit };
        },
        { useLock: false },
      );

      if (outcome.rejected) {
        const audit = await pg.runTransaction(
          async (auditTx) =>
            appendProvOpTx(auditTx, {
              opId: nextOpId('OP-REJ'),
              actionType: 'isolate_network_link',
              actor,
              semanticVersion: semVer,
              targetEntity: linkId,
              requestPayload: reqPayload,
              beforeSnapshot: outcome.snapshot,
              afterSnapshot: outcome.snapshot,
              entityVersionsAfter: {},
              shaclConforms: false,
              shaclReport: outcome.shacl as unknown as Record<string, unknown>,
              runtimeShaclReport: outcome.runtimeReport,
              dbStatus: 'REJECTED_SHACL',
              provStatus: 'rejected',
              summary: `SHACL 护栏拦截违规隔离 ${linkId}，业务事务已严格回滚`,
            }),
          { useLock: false },
        );

        return {
          executed: false,
          tx_rolled_back: true,
          action_type: 'isolate_network_link',
          target_entity: linkId,
          shacl: outcome.shacl,
          audit,
          message: 'SHACL 护栏校验未通过，数据库事务已严格回滚，业务拓扑未发生任何修改。',
        };
      }

      return {
        executed: true,
        tx_rolled_back: false,
        action_type: 'isolate_network_link',
        target_entity: linkId,
        shacl: outcome.shacl,
        audit: outcome.audit,
        message: `SHACL 护栏校验通过，已安全隔离故障链路 ${linkId} 并抑制关联告警。`,
      };
    });
  }

  async function actionReroute(
    sourceLinkId: string,
    backupLinkId: string,
    signal?: AbortSignal,
    actor = 'sre-copilot@netops',
  ): Promise<ActionResponse> {
    if (sourceLinkId === backupLinkId) {
      throw new Error('source_link_id and backup_link_id must be different');
    }
    await ensureReady(signal);
    const semVer = catalog.getActiveVersion();
    const shapesTurtle = catalog.getActiveBundle().shaclTurtle;
    const reqPayload = {
      source_link_id: sourceLinkId,
      backup_link_id: backupLinkId,
      actor,
    };

    return pg.runExclusive(async () => {
      throwIfAborted(signal);

      type RerouteOutcome =
        | {
            rejected: true;
            projectedUtil: number;
            shacl: NetOpsShaclReport;
            runtimeReport: RuntimeShaclReport;
            snapshot: Record<string, unknown>;
          }
        | {
            rejected: false;
            projectedUtil: number;
            resolvedSymptoms: number;
            shacl: NetOpsShaclReport;
            audit: ProvOperation;
          };

      const outcome = await pg.runTransaction<RerouteOutcome>(
        async (tx) => {
          const orderedIds = [sourceLinkId, backupLinkId].sort();
          const linksRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM cmdb.network_links WHERE link_id IN ($1, $2) ORDER BY link_id FOR UPDATE',
            orderedIds,
          );
          const found = new Map(linksRes.rows.map((r) => [String(r.link_id), r]));
          const srcBefore = found.get(sourceLinkId);
          const bkpBefore = found.get(backupLinkId);
          if (!srcBefore || !bkpBefore) {
            await tx.rollback();
            throw new Error(`Link not found: source=${sourceLinkId}, backup=${backupLinkId}`);
          }

          const dstDevRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM cmdb.network_devices WHERE device_id = $1 FOR UPDATE',
            [bkpBefore.dst_device_id],
          );
          const dstDev = dstDevRes.rows[0];

          const depsRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM cmdb.application_link_deps WHERE link_id IN ($1, $2) ORDER BY dep_id FOR UPDATE',
            [sourceLinkId, backupLinkId],
          );
          const depsBefore = depsRes.rows;
          const appIds = Array.from(
            new Set(
              depsBefore.filter((d) => d.link_id === sourceLinkId).map((d) => String(d.app_id)),
            ),
          ).sort();

          let appsBefore: Array<Record<string, unknown>> = [];
          if (appIds.length > 0) {
            const appsRes = await tx.query<Record<string, unknown>>(
              `SELECT * FROM cmdb.applications WHERE app_id IN (${inPlaceholders(appIds.length)}) ORDER BY app_id FOR UPDATE`,
              appIds,
            );
            appsBefore = appsRes.rows;
          }

          const srcUtil = Number(srcBefore.utilization_pct);
          const shiftedLoad = srcUtil > 0 ? srcUtil : 43.2;
          const projectedUtil = round2(Number(bkpBefore.utilization_pct) + shiftedLoad);
          const { satisfied: freezeOk } = await checkChangeFreezeTx(
            tx,
            String(dstDev?.zone ?? 'Zone-A'),
          );

          // Evaluate real W3C SHACL shapes via shacl-engine
          const { dataTurtle, valueLookup } = buildRerouteDataGraph({
            sourceLinkId,
            backupLinkId,
            projectedUtilizationPct: projectedUtil,
            targetLinkStatus: String(bkpBefore.link_status),
            opticalRxDbm: Number(bkpBefore.optical_rx_dbm),
            freezePolicySatisfied: freezeOk,
          });
          const runtimeReport = await validateShaclTurtle({ shapesTurtle, dataTurtle });
          const shaclReport = toNetOpsShaclReport(runtimeReport, semVer, valueLookup);

          if (runtimeReport.blocked || !shaclReport.conforms) {
            await tx.rollback();
            return {
              rejected: true,
              projectedUtil,
              shacl: shaclReport,
              runtimeReport,
              snapshot: {
                source_link: srcBefore,
                backup_link: bkpBefore,
                projected_utilization_pct: projectedUtil,
              },
            };
          }

          const ticketsRes = await tx.query<Record<string, unknown>>(
            `SELECT * FROM itsm.trouble_tickets
             WHERE root_cause_link_id = $1 AND status = 'OPEN'
             ORDER BY ticket_id FOR UPDATE`,
            [sourceLinkId],
          );
          const ticketsBefore = ticketsRes.rows;

          const eventsRes = await tx.query<Record<string, unknown>>(
            `SELECT event_id, status, cleared_at, row_version
             FROM telemetry.event_records
             WHERE status = 'ACTIVE'
               AND event_type IN ('LATENCY_SLA_BREACH', 'QUEUE_CONGESTION', 'HEALTHCHECK_FAIL', 'PACKET_LOSS_SPIKE')
             ORDER BY event_id FOR UPDATE`,
          );
          const eventsBefore = eventsRes.rows;

          const bkpAfterRes = await tx.query<Record<string, unknown>>(
            `
              UPDATE cmdb.network_links
              SET traffic_role = 'PRIMARY',
                  is_active_forwarding = TRUE,
                  utilization_pct = $1,
                  latency_ms = $2,
                  row_version = row_version + 1
              WHERE link_id = $3
              RETURNING *
            `,
            [projectedUtil, round2(Number(bkpBefore.latency_ms) + 0.4), backupLinkId],
          );
          const bkpAfter = bkpAfterRes.rows[0];

          const srcAfterRes = await tx.query<Record<string, unknown>>(
            `
              UPDATE cmdb.network_links
              SET utilization_pct = 0.0,
                  is_active_forwarding = FALSE,
                  row_version = row_version + 1
              WHERE link_id = $1
              RETURNING *
            `,
            [sourceLinkId],
          );
          const srcAfter = srcAfterRes.rows[0];

          const depsAfter: Array<Record<string, unknown>> = [];
          const appIdSet = new Set(appIds);
          for (const dep of depsBefore) {
            if (dep.link_id === sourceLinkId && dep.dependency_role === 'ACTIVE_PATH') {
              const r = await tx.query<Record<string, unknown>>(
                `UPDATE cmdb.application_link_deps
                 SET dependency_role = 'BACKUP_PATH', traffic_share_pct = 0.0, row_version = row_version + 1
                 WHERE dep_id = $1 RETURNING *`,
                [dep.dep_id],
              );
              depsAfter.push(r.rows[0]);
            } else if (dep.link_id === backupLinkId && appIdSet.has(String(dep.app_id))) {
              const share = dep.app_id === 'APP-PAY-GW' ? 100.0 : 65.0;
              const r = await tx.query<Record<string, unknown>>(
                `UPDATE cmdb.application_link_deps
                 SET dependency_role = 'ACTIVE_PATH', traffic_share_pct = $1, row_version = row_version + 1
                 WHERE dep_id = $2 RETURNING *`,
                [share, dep.dep_id],
              );
              depsAfter.push(r.rows[0]);
            }
          }

          let appsAfter: Array<Record<string, unknown>> = [];
          if (appIds.length > 0) {
            const appsAfterRes = await tx.query<Record<string, unknown>>(
              `UPDATE cmdb.applications
               SET current_status = 'HEALTHY', row_version = row_version + 1
               WHERE app_id IN (${inPlaceholders(appIds.length)})
               RETURNING *`,
              appIds,
            );
            appsAfter = appsAfterRes.rows;
          }

          const nowIso = nowIsoSeconds();
          let ticketsAfter: Array<Record<string, unknown>> = [];
          if (ticketsBefore.length > 0) {
            const tIds = ticketsBefore.map((t) => String(t.ticket_id));
            const tAfterRes = await tx.query<Record<string, unknown>>(
              `UPDATE itsm.trouble_tickets
               SET status = 'MITIGATED', updated_at = $1::timestamptz, row_version = row_version + 1
               WHERE ticket_id IN (${inPlaceholders(tIds.length, 2)})
               RETURNING *`,
              [nowIso, ...tIds],
            );
            ticketsAfter = tAfterRes.rows;
          }

          let eventsAfter: Array<Record<string, unknown>> = [];
          if (eventsBefore.length > 0) {
            const evIds = eventsBefore.map((e) => String(e.event_id));
            const evAfterRes = await tx.query<Record<string, unknown>>(
              `UPDATE telemetry.event_records
               SET status = 'RESOLVED', cleared_at = $1::timestamptz, row_version = row_version + 1
               WHERE event_id IN (${inPlaceholders(evIds.length, 2)})
               RETURNING event_id, status, cleared_at, row_version`,
              [nowIso, ...evIds],
            );
            eventsAfter = evAfterRes.rows;
          }

          await tx.query(
            `
              INSERT INTO telemetry.metric_samples (
                otel_service_name, device_id, link_id,
                optical_rx_dbm, packet_loss_pct, p99_latency_ms,
                utilization_pct, recorded_at
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz)
            `,
            [
              'otel-netops-collector',
              bkpAfter.src_device_id,
              backupLinkId,
              Number(bkpAfter.optical_rx_dbm),
              Number(bkpAfter.packet_loss_pct),
              Number(bkpAfter.latency_ms),
              Number(bkpAfter.utilization_pct),
              nowIso,
            ],
          );

          const beforeSnapshot = {
            'cmdb.network_links': [srcBefore, bkpBefore],
            'cmdb.application_link_deps': depsBefore,
            'cmdb.applications': appsBefore,
            'itsm.trouble_tickets': ticketsBefore,
            'telemetry.event_records': eventsBefore,
          };
          const afterSnapshot = {
            'cmdb.network_links': [srcAfter, bkpAfter],
            'cmdb.application_link_deps': depsAfter,
            'cmdb.applications': appsAfter,
            'itsm.trouble_tickets': ticketsAfter,
            'telemetry.event_records': eventsAfter,
          };
          const entityVersionsAfter = {
            'cmdb.network_links': [
              { pk: String(srcAfter.link_id), row_version: Number(srcAfter.row_version) },
              { pk: String(bkpAfter.link_id), row_version: Number(bkpAfter.row_version) },
            ],
            'cmdb.application_link_deps': depsAfter.map((d) => ({
              pk: String(d.dep_id),
              row_version: Number(d.row_version),
            })),
            'cmdb.applications': appsAfter.map((a) => ({
              pk: String(a.app_id),
              row_version: Number(a.row_version),
            })),
            'itsm.trouble_tickets': ticketsAfter.map((t) => ({
              pk: String(t.ticket_id),
              row_version: Number(t.row_version),
            })),
          };

          const audit = await appendProvOpTx(tx, {
            opId: nextOpId('OP-RRT'),
            actionType: 'reroute_traffic_backup',
            actor,
            semanticVersion: semVer,
            targetEntity: `${sourceLinkId}->${backupLinkId}`,
            requestPayload: reqPayload,
            beforeSnapshot,
            afterSnapshot,
            entityVersionsAfter,
            shaclConforms: true,
            shaclReport: shaclReport as unknown as Record<string, unknown>,
            runtimeShaclReport: runtimeReport,
            dbStatus: 'COMMITTED',
            provStatus: 'committed',
            summary: `安全切流 ${sourceLinkId} → ${backupLinkId}（预计负载 ${projectedUtil}% ≤ 85%），收敛 ${eventsAfter.length} 条级联告警`,
          });

          return {
            rejected: false,
            projectedUtil,
            resolvedSymptoms: eventsAfter.length,
            shacl: shaclReport,
            audit,
          };
        },
        { useLock: false },
      );

      if (outcome.rejected) {
        const audit = await pg.runTransaction(
          async (auditTx) =>
            appendProvOpTx(auditTx, {
              opId: nextOpId('OP-REJ'),
              actionType: 'reroute_traffic_backup',
              actor,
              semanticVersion: semVer,
              targetEntity: `${sourceLinkId}->${backupLinkId}`,
              requestPayload: reqPayload,
              beforeSnapshot: outcome.snapshot,
              afterSnapshot: outcome.snapshot,
              entityVersionsAfter: {},
              shaclConforms: false,
              shaclReport: outcome.shacl as unknown as Record<string, unknown>,
              runtimeShaclReport: outcome.runtimeReport,
              dbStatus: 'REJECTED_SHACL',
              provStatus: 'rejected',
              summary: `SHACL 容量红线拦截切流 ${sourceLinkId} → ${backupLinkId}（预计负载 ${outcome.projectedUtil}%），事务已回滚`,
            }),
          { useLock: false },
        );

        return {
          executed: false,
          tx_rolled_back: true,
          action_type: 'reroute_traffic_backup',
          target_entity: `${sourceLinkId}->${backupLinkId}`,
          projected_utilization_pct: outcome.projectedUtil,
          shacl: outcome.shacl,
          audit,
          message: `SHACL 容量/光衰护栏拦截切流（目标链路 ${backupLinkId} 预计负载 ${outcome.projectedUtil}%），事务已回滚。`,
        };
      }

      return {
        executed: true,
        tx_rolled_back: false,
        action_type: 'reroute_traffic_backup',
        target_entity: `${sourceLinkId}->${backupLinkId}`,
        projected_utilization_pct: outcome.projectedUtil,
        shacl: outcome.shacl,
        audit: outcome.audit,
        message: `SHACL 护栏校验通过（切换后负载 ${outcome.projectedUtil}% <= 85%），核心业务流量已无缝切至 ${backupLinkId}，收敛 ${outcome.resolvedSymptoms} 条级联告警。`,
      };
    });
  }

  async function actionRollbackChange(
    crId: string,
    signal?: AbortSignal,
    actor = 'sre-copilot@netops',
  ): Promise<ActionResponse> {
    await ensureReady(signal);
    const semVer = catalog.getActiveVersion();
    const shapesTurtle = catalog.getActiveBundle().shaclTurtle;
    const reqPayload = { cr_id: crId, actor };

    return pg.runExclusive(async () => {
      throwIfAborted(signal);

      type CrRollbackOutcome =
        | {
            rejected: true;
            shacl: NetOpsShaclReport;
            runtimeReport: RuntimeShaclReport;
            snapshot: Record<string, unknown>;
          }
        | {
            rejected: false;
            shacl: NetOpsShaclReport;
            audit: ProvOperation;
          };

      const outcome = await pg.runTransaction<CrRollbackOutcome>(
        async (tx) => {
          const crRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM itsm.change_requests WHERE cr_id = $1 FOR UPDATE',
            [crId],
          );
          if (crRes.rows.length === 0) {
            await tx.rollback();
            throw new Error(`ChangeRequest '${crId}' not found`);
          }
          const crBefore = crRes.rows[0];

          const { dataTurtle, valueLookup } = buildRollbackChangeDataGraph({
            crId,
            rollbackReady: Boolean(crBefore.rollback_ready),
            crStatus: String(crBefore.status),
          });
          const runtimeReport = await validateShaclTurtle({ shapesTurtle, dataTurtle });
          const shaclReport = toNetOpsShaclReport(runtimeReport, semVer, valueLookup);

          if (runtimeReport.blocked || !shaclReport.conforms) {
            await tx.rollback();
            return {
              rejected: true,
              shacl: shaclReport,
              runtimeReport,
              snapshot: { change_request: crBefore },
            };
          }

          let linksBefore: Array<Record<string, unknown>> = [];
          if (crBefore.target_link_id) {
            const lr = await tx.query<Record<string, unknown>>(
              'SELECT * FROM cmdb.network_links WHERE link_id = $1 FOR UPDATE',
              [crBefore.target_link_id],
            );
            linksBefore = lr.rows;
          }

          const devsRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM cmdb.network_devices WHERE device_id = $1 FOR UPDATE',
            [crBefore.target_device_id],
          );
          const devicesBefore = devsRes.rows;

          const ticketsRes = await tx.query<Record<string, unknown>>(
            `SELECT * FROM itsm.trouble_tickets
             WHERE suspected_cr_id = $1 AND status <> 'RESOLVED'
             ORDER BY ticket_id FOR UPDATE`,
            [crId],
          );
          const ticketsBefore = ticketsRes.rows;

          const eventsRes = await tx.query<Record<string, unknown>>(
            `SELECT event_id, status, cleared_at, row_version
             FROM telemetry.event_records
             WHERE correlated_change_id = $1 AND status <> 'RESOLVED'
             ORDER BY event_id FOR UPDATE`,
            [crId],
          );
          const eventsBefore = eventsRes.rows;

          const nowIso = nowIsoSeconds();

          const crAfterRes = await tx.query<Record<string, unknown>>(
            `UPDATE itsm.change_requests
             SET status = 'ROLLED_BACK', rollback_ready = FALSE, row_version = row_version + 1
             WHERE cr_id = $1 RETURNING *`,
            [crId],
          );
          const crAfter = crAfterRes.rows[0];

          const linksAfter: Array<Record<string, unknown>> = [];
          for (const lb of linksBefore) {
            const nextStatus = lb.link_status === 'ISOLATED' ? 'ISOLATED' : 'HEALTHY';
            const laRes = await tx.query<Record<string, unknown>>(
              `UPDATE cmdb.network_links
               SET link_status = $1,
                   optical_rx_dbm = -3.0,
                   packet_loss_pct = 0.003,
                   latency_ms = 1.4,
                   row_version = row_version + 1
               WHERE link_id = $2 RETURNING *`,
              [nextStatus, lb.link_id],
            );
            linksAfter.push(laRes.rows[0]);

            await tx.query(
              `INSERT INTO telemetry.metric_samples (
                 otel_service_name, device_id, link_id,
                 optical_rx_dbm, packet_loss_pct, p99_latency_ms,
                 utilization_pct, recorded_at
               ) VALUES ($1, $2, $3, -3.0, 0.003, 1.4, $4, $5::timestamptz)`,
              [
                'otel-netops-collector',
                lb.src_device_id,
                lb.link_id,
                Number(lb.utilization_pct),
                nowIso,
              ],
            );
          }

          const devsAfterRes = await tx.query<Record<string, unknown>>(
            `UPDATE cmdb.network_devices
             SET operational_status = 'UP', row_version = row_version + 1
             WHERE device_id = $1 RETURNING *`,
            [crBefore.target_device_id],
          );
          const devicesAfter = devsAfterRes.rows;

          let ticketsAfter: Array<Record<string, unknown>> = [];
          if (ticketsBefore.length > 0) {
            const tIds = ticketsBefore.map((t) => String(t.ticket_id));
            const tAfterRes = await tx.query<Record<string, unknown>>(
              `UPDATE itsm.trouble_tickets
               SET status = 'RESOLVED', updated_at = $1::timestamptz, row_version = row_version + 1
               WHERE ticket_id IN (${inPlaceholders(tIds.length, 2)}) RETURNING *`,
              [nowIso, ...tIds],
            );
            ticketsAfter = tAfterRes.rows;
          }

          let eventsAfter: Array<Record<string, unknown>> = [];
          if (eventsBefore.length > 0) {
            const evIds = eventsBefore.map((e) => String(e.event_id));
            const evAfterRes = await tx.query<Record<string, unknown>>(
              `UPDATE telemetry.event_records
               SET status = 'RESOLVED', cleared_at = $1::timestamptz, row_version = row_version + 1
               WHERE event_id IN (${inPlaceholders(evIds.length, 2)})
               RETURNING event_id, status, cleared_at, row_version`,
              [nowIso, ...evIds],
            );
            eventsAfter = evAfterRes.rows;
          }

          const beforeSnapshot = {
            'itsm.change_requests': [crBefore],
            'cmdb.network_links': linksBefore,
            'cmdb.network_devices': devicesBefore,
            'itsm.trouble_tickets': ticketsBefore,
            'telemetry.event_records': eventsBefore,
          };
          const afterSnapshot = {
            'itsm.change_requests': [crAfter],
            'cmdb.network_links': linksAfter,
            'cmdb.network_devices': devicesAfter,
            'itsm.trouble_tickets': ticketsAfter,
            'telemetry.event_records': eventsAfter,
          };
          const entityVersionsAfter = {
            'itsm.change_requests': [
              { pk: String(crAfter.cr_id), row_version: Number(crAfter.row_version) },
            ],
            'cmdb.network_links': linksAfter.map((l) => ({
              pk: String(l.link_id),
              row_version: Number(l.row_version),
            })),
            'cmdb.network_devices': devicesAfter.map((d) => ({
              pk: String(d.device_id),
              row_version: Number(d.row_version),
            })),
            'itsm.trouble_tickets': ticketsAfter.map((t) => ({
              pk: String(t.ticket_id),
              row_version: Number(t.row_version),
            })),
          };

          const audit = await appendProvOpTx(tx, {
            opId: nextOpId('OP-CRB'),
            actionType: 'rollback_change_request',
            actor,
            semanticVersion: semVer,
            targetEntity: crId,
            requestPayload: reqPayload,
            beforeSnapshot,
            afterSnapshot,
            entityVersionsAfter,
            shaclConforms: true,
            shaclReport: shaclReport as unknown as Record<string, unknown>,
            runtimeShaclReport: runtimeReport,
            dbStatus: 'COMMITTED',
            provStatus: 'committed',
            summary: `回滚疑似误变更 ${crId}，清除剩余告警并关闭工单`,
          });

          return { rejected: false, shacl: shaclReport, audit };
        },
        { useLock: false },
      );

      if (outcome.rejected) {
        const audit = await pg.runTransaction(
          async (auditTx) =>
            appendProvOpTx(auditTx, {
              opId: nextOpId('OP-REJ'),
              actionType: 'rollback_change_request',
              actor,
              semanticVersion: semVer,
              targetEntity: crId,
              requestPayload: reqPayload,
              beforeSnapshot: outcome.snapshot,
              afterSnapshot: outcome.snapshot,
              entityVersionsAfter: {},
              shaclConforms: false,
              shaclReport: outcome.shacl as unknown as Record<string, unknown>,
              runtimeShaclReport: outcome.runtimeReport,
              dbStatus: 'REJECTED_SHACL',
              provStatus: 'rejected',
              summary: `SHACL 护栏拦截变更回滚 ${crId}，事务已回滚`,
            }),
          { useLock: false },
        );

        return {
          executed: false,
          tx_rolled_back: true,
          action_type: 'rollback_change_request',
          target_entity: crId,
          shacl: outcome.shacl,
          audit,
          message: `SHACL 护栏拦截变更回滚 ${crId}，事务已回滚。`,
        };
      }

      return {
        executed: true,
        tx_rolled_back: false,
        action_type: 'rollback_change_request',
        target_entity: crId,
        shacl: outcome.shacl,
        audit: outcome.audit,
        message: `变更单 ${crId} 已通过 SHACL 校验并回滚完成，光衰与 BGP 故障已清除，全部剩余告警与工单收敛。`,
      };
    });
  }

  async function actionUndo(
    opId: string,
    signal?: AbortSignal,
    actor = 'sre-copilot@netops',
  ): Promise<{ undone: boolean; message: string; undo_op_id: string }> {
    await ensureReady(signal);
    const semVer = catalog.getActiveVersion();

    return pg.runTransaction(async (tx) => {
      throwIfAborted(signal);

      const origRes = await tx.query<RawProvRow>(
        'SELECT * FROM audit.prov_operations WHERE op_id = $1 FOR UPDATE',
        [opId],
      );
      if (origRes.rows.length === 0) {
        await tx.rollback();
        throw new Error(`Operation '${opId}' not found`);
      }
      const orig = origRes.rows[0];

      if (orig.status !== 'COMMITTED') {
        await tx.rollback();
        throw new Error(`Operation '${opId}' has status '${orig.status}' and cannot be undone`);
      }

      if (
        orig.action_type !== 'reroute_traffic_backup' &&
        orig.action_type !== 'isolate_network_link' &&
        orig.action_type !== 'rollback_change_request'
      ) {
        await tx.rollback();
        throw new Error(`Operation type '${orig.action_type}' is not undoable`);
      }

      const existingUndo = await tx.query<{ op_id: string }>(
        `SELECT op_id FROM audit.prov_operations WHERE undoes_op_id = $1 AND status = 'COMMITTED'`,
        [opId],
      );
      if (existingUndo.rows.length > 0) {
        await tx.rollback();
        throw new Error(
          `Operation '${opId}' was already undone by '${existingUndo.rows[0].op_id}'`,
        );
      }

      const allAuditRes = await tx.query<RawProvRow>(
        `SELECT seq_id, op_id, action_type, status, undoes_op_id, entity_versions_after, after_snapshot
         FROM audit.prov_operations
         ORDER BY seq_id ASC`,
      );
      let lastBarrierSeq = 0;
      const undoneTargetsTx = new Set<string>();
      for (const r of allAuditRes.rows) {
        const seq = Number(r.seq_id);
        if (r.status === 'COMMITTED' && NETOPS_BARRIER_TYPES.has(r.action_type) && seq > lastBarrierSeq) {
          lastBarrierSeq = seq;
        }
        if (r.status === 'COMMITTED' && r.undoes_op_id) {
          undoneTargetsTx.add(r.undoes_op_id);
        }
      }
      const origSeq = Number(orig.seq_id);
      if (origSeq <= lastBarrierSeq) {
        await tx.rollback();
        throw new Error(
          `行版本冲突：操作 ${opId} 发生在上一次故障注入或演练复位之前，已被归档，无法直接撤回。`,
        );
      }
      const origKeys = collectTrackedEntityKeys(orig);
      for (const r of allAuditRes.rows) {
        const seq = Number(r.seq_id);
        if (
          seq > origSeq &&
          seq > lastBarrierSeq &&
          r.status === 'COMMITTED' &&
          NETOPS_UNDOABLE_TYPES.has(r.action_type) &&
          !undoneTargetsTx.has(r.op_id)
        ) {
          const otherKeys = collectTrackedEntityKeys(r);
          for (const k of origKeys) {
            if (otherKeys.has(k)) {
              const [tbl, pk] = k.split(':');
              await tx.rollback();
              throw new Error(
                `行版本冲突：${tbl}(${pk}) 存在更新的未撤回操作 ${r.op_id}，请先撤回更新的后续操作。`,
              );
            }
          }
        }
      }
      const hasNewerUndoOp = allAuditRes.rows.some(
        (r) =>
          Number(r.seq_id) > origSeq &&
          Number(r.seq_id) > lastBarrierSeq &&
          r.status === 'COMMITTED' &&
          r.action_type === 'undo_operation',
      );

      // Verify optimistic row_version consistency (or LIFO post-undo restored state match) across all modified entities
      const versionsExpected = orig.entity_versions_after ?? {};
      for (const [tableName, items] of Object.entries(versionsExpected)) {
        const pkCol = TABLE_PK_MAP[tableName];
        if (!pkCol || !Array.isArray(items)) continue;
        for (const item of items) {
          const curRes = await tx.query<Record<string, unknown>>(
            `SELECT * FROM ${tableName} WHERE ${pkCol} = $1 FOR UPDATE`,
            [item.pk],
          );
          if (curRes.rows.length === 0) {
            await tx.rollback();
            throw new Error(`Entity ${tableName}(${item.pk}) missing during undo`);
          }
          const curRow = curRes.rows[0];
          const actualVer = Number(curRow.row_version);
          if (actualVer !== Number(item.row_version)) {
            const chainedOk =
              hasNewerUndoOp &&
              rowMatchesAfterSnapshot(
                tableName,
                curRow,
                findAfterSnapshotRow(orig, tableName, item.pk),
              );
            if (!chainedOk) {
              await tx.rollback();
              throw new Error(
                `行版本冲突：${tableName}(${item.pk}) 当前版本 v${actualVer} 与操作提交后版本 v${item.row_version} 不一致，请先撤回更新的后续操作。`,
              );
            }
          }
        }
      }

      // Restore exact before_snapshot rows
      const beforeSnap = (orig.before_snapshot ?? {}) as Record<
        string,
        Array<Record<string, unknown>>
      >;
      for (const [tableName, rows] of Object.entries(beforeSnap)) {
        const pkCol = TABLE_PK_MAP[tableName];
        const cols = TABLE_RESTORE_COLS[tableName];
        if (!pkCol || !cols || !Array.isArray(rows) || rows.length === 0) continue;

        const setClause =
          cols.map((c, idx) => `${c} = $${idx + 1}`).join(', ') + ', row_version = row_version + 1';
        const pkPlaceholder = `$${cols.length + 1}`;
        for (const row of rows) {
          const vals: unknown[] = cols.map((c) => (row[c] === undefined ? null : row[c]));
          vals.push(row[pkCol] ?? null);
          await tx.query(
            `UPDATE ${tableName} SET ${setClause} WHERE ${pkCol} = ${pkPlaceholder}`,
            vals,
          );
        }
      }

      const undoOpId = nextOpId('OP-UND');
      await appendProvOpTx(tx, {
        opId: undoOpId,
        actionType: 'undo_operation',
        actor,
        semanticVersion: semVer,
        targetEntity: orig.target_entity,
        requestPayload: { undoes_op_id: opId, actor },
        beforeSnapshot: orig.after_snapshot ?? {},
        afterSnapshot: orig.before_snapshot ?? {},
        entityVersionsAfter: {},
        shaclConforms: true,
        shaclReport: { note: `Verified row versions and rolled back ${opId}` },
        dbStatus: 'COMMITTED',
        provStatus: 'rolled_back',
        summary: `无损撤回操作 ${opId} 并追加防篡改溯源记录 ${undoOpId}`,
        undoesOpId: opId,
      });

      return {
        undone: true,
        undo_op_id: undoOpId,
        message: `已完成行版本一致性校验并撤回操作 ${opId}，已追加新的 PROV-O 撤回溯源记录 ${undoOpId}。`,
      };
    });
  }

  async function evaluateUndoEligibilityForRows(
    rawRows: ReadonlyArray<RawProvRow>,
  ): Promise<Map<string, { is_undone: boolean; can_undo: boolean; undo_state: NetOpsUndoState }>> {
    const result = new Map<
      string,
      { is_undone: boolean; can_undo: boolean; undo_state: NetOpsUndoState }
    >();
    if (rawRows.length === 0) return result;

    let lastBarrierSeq = 0;
    let latestUndoSeq = 0;
    const undoneTargets = new Set<string>();

    for (const row of rawRows) {
      const seq = Number(row.seq_id);
      if (row.status === 'COMMITTED' && row.undoes_op_id) {
        undoneTargets.add(row.undoes_op_id);
      }
      if (row.status === 'COMMITTED' && NETOPS_BARRIER_TYPES.has(row.action_type) && seq > lastBarrierSeq) {
        lastBarrierSeq = seq;
      }
    }
    for (const row of rawRows) {
      const seq = Number(row.seq_id);
      if (
        seq > lastBarrierSeq &&
        row.status === 'COMMITTED' &&
        row.action_type === 'undo_operation' &&
        seq > latestUndoSeq
      ) {
        latestUndoSeq = seq;
      }
    }

    const activeUndoables = rawRows
      .filter(
        (r) =>
          Number(r.seq_id) > lastBarrierSeq &&
          r.status === 'COMMITTED' &&
          NETOPS_UNDOABLE_TYPES.has(r.action_type) &&
          !undoneTargets.has(r.op_id),
      )
      .map((r) => ({ row: r, seq: Number(r.seq_id), keys: collectTrackedEntityKeys(r) }));

    const liveTables = new Map<string, Map<string, Record<string, unknown>>>();
    const tablesToFetch = new Set<string>();
    for (const item of activeUndoables) {
      const hasNewerOverlap = activeUndoables.some((other) => {
        if (other.seq <= item.seq) return false;
        for (const k of item.keys) {
          if (other.keys.has(k)) return true;
        }
        return false;
      });
      if (!hasNewerOverlap) {
        for (const tableName of Object.keys(item.row.entity_versions_after ?? {})) {
          if (TABLE_PK_MAP[tableName]) tablesToFetch.add(tableName);
        }
      }
    }

    await Promise.all(
      Array.from(tablesToFetch).map(async (tableName) => {
        const pkCol = TABLE_PK_MAP[tableName];
        if (!pkCol) return;
        const res = await pg.query<Record<string, unknown>>(`SELECT * FROM ${tableName}`);
        const byPk = new Map<string, Record<string, unknown>>();
        for (const r of res.rows) {
          byPk.set(String(r[pkCol]), r);
        }
        liveTables.set(tableName, byPk);
      }),
    );

    for (const row of rawRows) {
      const isUndone = undoneTargets.has(row.op_id);
      if (row.status !== 'COMMITTED' || !NETOPS_UNDOABLE_TYPES.has(row.action_type)) {
        result.set(row.op_id, { is_undone: isUndone, can_undo: false, undo_state: 'not_undoable' });
        continue;
      }
      if (isUndone) {
        result.set(row.op_id, { is_undone: true, can_undo: false, undo_state: 'undone' });
        continue;
      }
      const seq = Number(row.seq_id);
      if (seq <= lastBarrierSeq) {
        result.set(row.op_id, { is_undone: false, can_undo: false, undo_state: 'superseded' });
        continue;
      }

      const myKeys = collectTrackedEntityKeys(row);
      const blockedByNewer = activeUndoables.some((other) => {
        if (other.seq <= seq) return false;
        for (const k of myKeys) {
          if (other.keys.has(k)) return true;
        }
        return false;
      });
      if (blockedByNewer) {
        result.set(row.op_id, {
          is_undone: false,
          can_undo: false,
          undo_state: 'blocked_by_newer',
        });
        continue;
      }

      const hasNewerUndoOp = latestUndoSeq > seq;
      let allMatch = true;
      for (const [tableName, items] of Object.entries(row.entity_versions_after ?? {})) {
        if (!Array.isArray(items) || !TABLE_PK_MAP[tableName]) continue;
        const tableMap = liveTables.get(tableName);
        for (const item of items) {
          const liveRow = tableMap?.get(String(item.pk));
          if (!liveRow) {
            allMatch = false;
            break;
          }
          const exactRv = Number(liveRow.row_version) === Number(item.row_version);
          const chainedMatch =
            !exactRv &&
            hasNewerUndoOp &&
            rowMatchesAfterSnapshot(
              tableName,
              liveRow,
              findAfterSnapshotRow(row, tableName, item.pk),
            );
          if (!exactRv && !chainedMatch) {
            allMatch = false;
            break;
          }
        }
        if (!allMatch) break;
      }

      result.set(row.op_id, {
        is_undone: false,
        can_undo: allMatch,
        undo_state: allMatch ? 'ready' : 'superseded',
      });
    }

    return result;
  }

  // ---------------------------------------------------------------------------
  // PROV-O Audit Chain Query
  // ---------------------------------------------------------------------------
  async function getAuditOperations(signal?: AbortSignal): Promise<AuditResponse> {
    await ensureReady(signal);
    const chain = await verifyProvChainFromDb();
    throwIfAborted(signal);

    const eligibility = await evaluateUndoEligibilityForRows(chain.rawRows);
    throwIfAborted(signal);

    const operations: ProvOperation[] = [...chain.rawRows]
      .reverse()
      .slice(0, 100)
      .map((row) => {
        const meta = eligibility.get(row.op_id) ?? {
          is_undone: false,
          can_undo: false,
          undo_state: 'not_undoable' as NetOpsUndoState,
        };
        return rowToProvOperation(row, meta);
      });

    return {
      chain_verification: {
        valid: chain.valid,
        checked_records: chain.checked_records,
        head_hash: chain.head_hash,
        broken_at_op_id: chain.broken_at_op_id,
        reason: chain.reason,
      },
      operations,
    };
  }

  // ---------------------------------------------------------------------------
  // Online Dynamic Ontology Evolution (v1.0 -> v1.1 -> v1.0, < 300ms)
  // ---------------------------------------------------------------------------
  async function getEvolutionStatus(signal?: AbortSignal): Promise<EvolutionStatus> {
    await ensureReady(signal);
    const activeVer = catalog.getActiveVersion();
    const discovery = await buildDiscoveryFromIntrospection();

    const versionsRes = await pg.query<Record<string, unknown>>(
      'SELECT * FROM audit.semantic_versions ORDER BY created_at ASC',
    );
    let rdmaSlices: RdmaGpuSlice[] = [];
    if (discovery.rdma_discovered) {
      const sRes = await pg.query<RdmaGpuSlice>(
        'SELECT * FROM ai_fabric.rdma_gpu_slices ORDER BY slice_id',
      );
      rdmaSlices = sRes.rows.map((r) => ({
        ...r,
        gpu_count: Number(r.gpu_count),
        ecn_drop_threshold_pct: Number(r.ecn_drop_threshold_pct),
        current_ecn_drop_pct: Number(r.current_ecn_drop_pct),
        pfc_pause_rate: Number(r.pfc_pause_rate),
        rack_x: Number(r.rack_x),
        rack_z: Number(r.rack_z),
      }));
    }

    throwIfAborted(signal);

    const candidateReady = v11CandidateGenerated || activeVer === 'v1.1';
    const diffs = candidateReady ? buildV11SemanticDiffs() : {};

    return {
      active_version: activeVer,
      rdma_table_exists: discovery.rdma_discovered,
      v11_candidate_generated: candidateReady,
      versions: versionsRes.rows.map((v) => ({
        version_id: String(v.version_id),
        status: String(v.status),
        ontology_sha256: String(v.ontology_sha256),
        mapping_sha256: String(v.mapping_sha256),
        shapes_sha256: String(v.shapes_sha256),
        approved_by: v.approved_by ? String(v.approved_by) : null,
        activated_at: toNullableIsoString(v.activated_at),
        notes: String(v.notes ?? ''),
      })),
      discovery,
      rdma_slices: rdmaSlices,
      diffs,
    };
  }

  async function evolutionOnboardSource(
    signal?: AbortSignal,
    actor = 'data-architect@netops',
  ): Promise<{ onboarded: boolean; schema: string; table: string; slice_count?: number }> {
    await ensureReady(signal);
    const semVer = catalog.getActiveVersion();

    return pg.runTransaction(async (tx) => {
      throwIfAborted(signal);
      await tx.exec(AI_FABRIC_DDL_SQL);

      for (const s of RDMA_SLICES_SEED) {
        await tx.query(
          `
            INSERT INTO ai_fabric.rdma_gpu_slices (
              slice_id, slice_name, gpu_cluster_model, gpu_count,
              leaf_device_id, uplink_link_id, roce_version,
              ecn_drop_threshold_pct, current_ecn_drop_pct, pfc_pause_rate,
              slice_status, rack_x, rack_z, row_version
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,1)
            ON CONFLICT (slice_id) DO UPDATE SET
              slice_name = EXCLUDED.slice_name,
              gpu_count = EXCLUDED.gpu_count,
              current_ecn_drop_pct = EXCLUDED.current_ecn_drop_pct,
              slice_status = EXCLUDED.slice_status
          `,
          [
            s.slice_id,
            s.slice_name,
            s.gpu_cluster_model,
            s.gpu_count,
            s.leaf_device_id,
            s.uplink_link_id,
            s.roce_version,
            s.ecn_drop_threshold_pct,
            s.current_ecn_drop_pct,
            s.pfc_pause_rate,
            s.slice_status,
            s.rack_x,
            s.rack_z,
          ],
        );
      }

      const countRes = await tx.query<{ cnt: number | string }>(
        'SELECT COUNT(*) AS cnt FROM ai_fabric.rdma_gpu_slices',
      );
      const sliceCount = Number(countRes.rows[0]?.cnt ?? RDMA_SLICES_SEED.length);

      await appendProvOpTx(tx, {
        opId: nextOpId('OP-SRC'),
        actionType: 'onboard_datasource',
        actor,
        semanticVersion: semVer,
        targetEntity: 'ai_fabric.rdma_gpu_slices',
        requestPayload: { schema: 'ai_fabric', table: 'rdma_gpu_slices' },
        beforeSnapshot: {},
        afterSnapshot: { table: 'ai_fabric.rdma_gpu_slices', row_count: sliceCount },
        entityVersionsAfter: {},
        shaclConforms: true,
        shaclReport: { note: 'New PostgreSQL schema ai_fabric.rdma_gpu_slices onboarded in PGlite' },
        dbStatus: 'COMMITTED',
        provStatus: 'committed',
        summary: `在本地多 Schema 数据库新建 ai_fabric.rdma_gpu_slices（${sliceCount} 个 H200 切片）`,
      });

      return {
        onboarded: true,
        schema: 'ai_fabric',
        table: 'rdma_gpu_slices',
        slice_count: sliceCount,
      };
    });
  }

  async function evolutionDiscover(
    signal?: AbortSignal,
    actor = 'ontology-steward@netops',
  ): Promise<EvolutionDiscoverResponse> {
    await ensureReady(signal);

    return pg.runExclusive(async () => {
      throwIfAborted(signal);
      const discovery = await buildDiscoveryFromIntrospection();
      if (!discovery.rdma_discovered) {
        throw new Error(
          '未在 information_schema 中发现 ai_fabric.rdma_gpu_slices 表，请先执行「接入新数据源」。',
        );
      }

      const v11Bundle = catalog.getBundle('v1.1');
      if (!v11Bundle) {
        throw new Error('Semantic catalog missing v1.1 bundle');
      }

      const diffs = buildV11SemanticDiffs();

      // 1. Validate v1.1 precompiled SQL against live PGlite schema (EXPLAIN dry-run + digest match)
      const rdmaQuerySpec = NETOPS_COMPILED_QUERIES['v11-rdma-gpu-slices'];
      let ontopValid = false;
      let ontopStdout = '';
      let ontopStderr = '';
      try {
        const explainRes = await pg.query(`EXPLAIN ${rdmaQuerySpec.executedSql}`);
        const digestsOk =
          v11Bundle.ontologySha256 === V11_SEMANTIC_DIGESTS.expectedOntologySha256 &&
          v11Bundle.mappingSha256 === V11_SEMANTIC_DIGESTS.expectedMappingSha256;
        ontopValid = explainRes.rows.length > 0 && digestsOk;
        ontopStdout = [
          `Verified v1.1 semantic bundle (${v11Bundle.ontopVersion}, validated ${v11Bundle.validatedAt})`,
          `ontology.ttl sha256: ${v11Bundle.ontologySha256.slice(0, 16)}…`,
          `mapping.ttl  sha256: ${v11Bundle.mappingSha256.slice(0, 16)}…`,
          `PGlite EXPLAIN plan verified (${explainRes.rows.length} plan lines) on ai_fabric.rdma_gpu_slices`,
        ].join('\n');
      } catch (err) {
        ontopValid = false;
        ontopStderr = err instanceof Error ? err.message : String(err);
      }

      // 2. Execute real W3C SHACL dual positive/negative self-test via shacl-engine
      const { positiveTurtle, negativeTurtle } = buildV11RdmaSelfTestGraphs();
      const selfTest = await runShaclSelfTest({
        shapesTurtle: v11Bundle.shaclTurtle,
        positiveTurtle,
        negativeTurtle,
      });
      const shaclPassed =
        selfTest.passed && selfTest.negativeReport.violationCount >= 2;

      const activeVer = catalog.getActiveVersion();
      await pg.runTransaction(
        async (tx) => {
          await upsertSemanticVersionTx(
            tx,
            'v1.1',
            activeVer === 'v1.1' ? 'ACTIVE' : 'CANDIDATE',
            activeVer === 'v1.1' ? actor : null,
            'Discovered via PGlite information_schema introspection of ai_fabric.rdma_gpu_slices',
          );
        },
        { useLock: false },
      );

      v11CandidateGenerated = true;

      return {
        candidate_version: 'v1.1',
        ready_for_approval: ontopValid && shaclPassed,
        discovery,
        diffs,
        ontop_validate: {
          valid: ontopValid,
          stdout: ontopStdout,
          stderr: ontopStderr,
        },
        pyshacl_sample_validate: {
          passed: shaclPassed,
          positive_sample_conforms: selfTest.positivePassed,
          negative_sample_blocked: selfTest.negativeCaught,
        },
      };
    });
  }

  async function switchSemanticVersion(
    version: string,
    action: 'apply' | 'rollback',
    signal?: AbortSignal,
    actor = 'ontology-steward@netops',
  ): Promise<Record<string, unknown>> {
    await ensureReady(signal);
    if (!ALLOWED_SEMANTIC_VERSIONS.has(version)) {
      throw new Error(`Version ${version} not allowed`);
    }
    const targetVer = version as 'v1.0' | 'v1.1';
    const t0 = nowMs();

    return pg.runExclusive(async () => {
      throwIfAborted(signal);
      const previousVer = catalog.getActiveVersion() as 'v1.0' | 'v1.1';

      if (targetVer === 'v1.1') {
        const discovery = await buildDiscoveryFromIntrospection();
        if (!discovery.rdma_discovered) {
          throw new Error('Semantic v1.1 requires ai_fabric.rdma_gpu_slices to be onboarded first.');
        }
        v11CandidateGenerated = true;
      }

      const audit = await pg.runTransaction(
        async (tx) => {
          try {
            catalog.switchVersion(targetVer);
            await upsertSemanticVersionTx(
              tx,
              targetVer,
              'ACTIVE',
              actor,
              action === 'apply'
                ? `Hot-switched in-browser semantic catalog ${previousVer} -> ${targetVer}`
                : `Rolled back in-browser semantic catalog ${previousVer} -> ${targetVer}`,
            );

            return await appendProvOpTx(tx, {
              opId: nextOpId('OP-EVO'),
              actionType: `evolve_${action}`,
              actor,
              semanticVersion: targetVer,
              targetEntity: `semantic/${targetVer}`,
              requestPayload: {
                action,
                from_version: previousVer,
                to_version: targetVer,
              },
              beforeSnapshot: { active_semantic_version: previousVer },
              afterSnapshot: { active_semantic_version: targetVer },
              entityVersionsAfter: {},
              shaclConforms: true,
              shaclReport: {
                ontop_validate: {
                  valid: true,
                  mode: 'browser-pglite-precompiled-ontop',
                },
              },
              dbStatus: 'COMMITTED',
              provStatus: 'evolved',
              summary:
                action === 'apply'
                  ? `热切激活本体版本 ${targetVer}（原业务表零中断）`
                  : `无损切回基线本体版本 ${targetVer}`,
            });
          } catch (err) {
            catalog.switchVersion(previousVer);
            throw err;
          }
        },
        { useLock: false },
      );

      return {
        switched: true,
        action,
        previous_version: previousVer,
        active_version: catalog.getActiveVersion(),
        elapsed_ms: round2(nowMs() - t0),
        audit,
      };
    });
  }

  return {
    mode: 'browser',
    init,
    dispose,
    getBootstrapStatus: () => bootstrapStatus,
    subscribeBootstrap: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getPgRuntime: () => pg,
    getSemanticCatalog: () => catalog,
    getOverview,
    getMetrics,
    demoReset,
    seedDatabase,
    injectFault,
    getVkgPresets,
    runVkgQuery,
    actionReroute: (src, bkp, signal) => actionReroute(src, bkp, signal),
    actionIsolate: (linkId, signal) => actionIsolate(linkId, signal),
    actionRollbackChange: (crId, signal) => actionRollbackChange(crId, signal),
    actionUndo: (opId, signal) => actionUndo(opId, signal),
    getAuditOperations,
    getEvolutionStatus,
    evolutionOnboardSource: (signal) => evolutionOnboardSource(signal),
    evolutionDiscover: (signal) => evolutionDiscover(signal),
    evolutionApply: (version, signal) => switchSemanticVersion(version, 'apply', signal),
    evolutionRollback: (version = 'v1.0', signal) =>
      switchSemanticVersion(version, 'rollback', signal),
  };
}
