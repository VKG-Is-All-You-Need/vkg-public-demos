/**
 * Pure-browser zero-backend engine for `demo-factory`.
 *
 * Runs real multi-schema PostgreSQL (PGlite 0.6.1 WASM), parses canonical
 * IEC 63278 AAS v3 JSON files, executes authentic precompiled Ontop SQL live
 * against PGlite, enforces W3C SHACL guardrails via `shacl-engine@0.1.5` with
 * `failOnWarning: false` (matching `backend/kinetic.py:85` `allow_warnings=True`),
 * signs tamper-evident PROV-O SHA-256 audit chains via `@noble/hashes`, and
 * performs real millisecond online schema evolution (`v1.0 <-> v1.1`) using
 * `introspectSchema('aas_ext')` and `runShaclSelfTest`.
 */

import {
  createPgRuntime,
  createSingleFlightLock,
  type IntrospectedForeignKey,
  type PgRuntime,
  type PgTransaction,
} from 'vkg-browser-runtime/pgRuntime';
import {
  GENESIS_HASH,
  buildProvEntry,
  canonicalizeJson,
  sha256Hex,
  verifyProvChain,
  type ProvAuditEntry,
  type ProvAuditPayload,
  type ProvAuditStatus,
} from 'vkg-browser-runtime/provChain';
import { SemanticCatalogError, type SemanticCatalog } from 'vkg-browser-runtime/semanticCatalog';
import {
  runShaclSelfTest,
  validateShaclTurtle,
  type ShaclReport,
} from 'vkg-browser-runtime/shaclRuntime';
import type {
  AssetTelemetryResponse,
  AuditChainStatus,
  CarbonMeter,
  DemoResetResponse,
  DiscoveryResult,
  EvolutionStatus,
  EvolutionSwitchResponse,
  FactoryAsset,
  FactoryRollbackState,
  KineticActionResult,
  MaintenanceWorkOrder,
  OverviewResponse,
  ProductionLine,
  ProductionOrder,
  ProvOperation,
  SemanticVersionRow,
  ShaclViolation,
  SparePart,
  SubmodelElementItem,
  Technician,
  TelemetryPoint,
  ValidationResult,
  VkgPreset,
  VkgQueryResult,
} from '../types';
import {
  ASSET_DEGRADATION_SPECS,
  ENERGY_CARBON_SEED_ROWS,
  PRODUCTION_LINES,
  PRODUCTION_ORDERS,
  SPARE_PARTS,
  TECHNICIANS,
  classifyRisk,
  parseAllAasSamples,
  simulateDegradationSeries,
} from './aasParser';
import {
  COMPILED_IQ_PLANS,
  EXPECTED_CAPTURED_DIGESTS,
  FACTORY_PRESETS,
  ONTOP_V11_VALIDATE_OUTPUT,
  SEMANTIC_DIGESTS,
  createFactorySemanticCatalog,
  resolvePresetQueryId,
} from './compiledQueries';
import { RAW_SEMANTIC_FILES, adaptInitSqlForPglite } from './rawAssets';

export const STATIC_QUERY_MODE_LABEL = '预编译改写 + 本地多 Schema 实时查询（PGlite WASM）';
export const STATIC_AUDIT_MODE_LABEL = '本地可校验审计（SHA-256 PROV-O）';
export const ROLLBACKABLE_OP_TYPES = new Set([
  'SCHEDULE_PREVENTIVE_MAINTENANCE',
  'REROUTE_PRODUCTION_ORDER',
  'RESERVE_SPARE_PART',
]);

function collectFactoryEntityKeys(afterSnap: Record<string, any> | undefined): Set<string> {
  const keys = new Set<string>();
  if (!afterSnap) return keys;
  if (afterSnap.order?.order_id) keys.add(`order:${String(afterSnap.order.order_id)}`);
  if (afterSnap.spare_part?.part_sku) keys.add(`part:${String(afterSnap.spare_part.part_sku)}`);
  if (afterSnap.asset?.asset_id) keys.add(`asset:${String(afterSnap.asset.asset_id)}`);
  if (afterSnap.health?.asset_id) keys.add(`health:${String(afterSnap.health.asset_id)}`);
  if (afterSnap.maintenance_window_created) {
    keys.add(`wo:${String(afterSnap.maintenance_window_created)}`);
  }
  return keys;
}

const KNOWN_ASSET_IDS = ['CNC-02', 'PRESS-01', 'TURB-01', 'WELD-01', 'FURN-01', 'AGV-01'] as const;
const ALLOWED_VERSIONS = new Set(['v1.0', 'v1.1']);

export interface BrowserEngineInitState {
  stage: string;
  label: string;
  ready: boolean;
  error: string | null;
}

export type InitProgressListener = (state: BrowserEngineInitState) => void;

export interface FactoryBrowserEngineOptions {
  dataDir?: string;
  onInitProgress?: InitProgressListener;
}

export interface FactoryBrowserEngine {
  init(): Promise<void>;
  close(): Promise<void>;
  getInitState(): BrowserEngineInitState;
  subscribeInitProgress(listener: InitProgressListener): () => void;
  getPgRuntime(): PgRuntime;
  getSemanticCatalog(): SemanticCatalog;
  health(): Promise<Record<string, unknown>>;
  overview(): Promise<OverviewResponse>;
  assetTelemetry(assetId: string): Promise<AssetTelemetryResponse>;
  vkgPresets(): Promise<{ active_version: string; presets: VkgPreset[] }>;
  runVkgQuery(sparql: string): Promise<VkgQueryResult>;
  injectShock(assetId?: string): Promise<Record<string, unknown>>;
  resetScenario(): Promise<Record<string, unknown>>;
  demoReset(targetVersion?: string): Promise<DemoResetResponse>;
  runKineticAction(
    endpoint: 'schedule-maintenance' | 'reroute-order' | 'reserve-part',
    body: Record<string, unknown>,
  ): Promise<KineticActionResult>;
  auditOperations(limit?: number): Promise<{ operations: ProvOperation[]; chain: AuditChainStatus }>;
  verifyAuditChain(): Promise<AuditChainStatus>;
  rollbackOperation(opId: string, actor?: string): Promise<Record<string, unknown>>;
  injectCarbonSource(): Promise<Record<string, unknown>>;
  discoverV11(): Promise<DiscoveryResult & { discovered_foreign_keys?: IntrospectedForeignKey[] }>;
  validateV11(): Promise<ValidationResult>;
  applyEvolution(version?: string): Promise<EvolutionSwitchResponse>;
  rollbackEvolution(version?: string): Promise<EvolutionSwitchResponse>;
}

const STAGE_LABELS: Record<string, string> = {
  idle: '准备初始化浏览器本地数据库…',
  'pglite:creating': '正在加载 PostgreSQL WASM 内核（PGlite 0.6.1）…',
  'pglite:ready': 'PostgreSQL WASM 内核已就绪，准备建表…',
  'pglite:executing-ddl': '正在初始化 6 套业务 Schema（aas / telemetry / mes / erp / audit / aas_ext）…',
  'aas:seeding': '正在解析 6 台装备 IEC 63278 AAS v3 JSON 并生成退化时序…',
  'pglite:initialized': '本地 PGlite 多 Schema 库与 SHACL 护栏已就绪',
};

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function makeHttpLikeError(message: string, status: number): Error & { status: number } {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

function randomHex(len: number): string {
  const bytes = new Uint8Array(Math.ceil(len / 2));
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, len)
    .toUpperCase();
}

function toIsoString(val: unknown): string {
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (typeof val === 'string') {
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? val : parsed.toISOString();
  }
  return new Date().toISOString();
}

function extractSchemasFromSql(sql: string): string[] {
  const found: string[] = [];
  for (const candidate of ['aas_ext', 'aas', 'telemetry', 'mes', 'erp', 'audit']) {
    const re = new RegExp(`\\b"?${candidate}"?\\.`, 'i');
    if (re.test(sql)) {
      found.push(candidate);
    }
  }
  return found;
}

function extractHitAssets(rows: readonly Record<string, string | null>[]): string[] {
  const found: string[] = [];
  for (const row of rows) {
    for (const val of Object.values(row)) {
      const s = val ?? '';
      for (const assetId of KNOWN_ASSET_IDS) {
        if (s.includes(assetId) && !found.includes(assetId)) {
          found.push(assetId);
        }
      }
    }
  }
  return found;
}

function formatXsdDouble(val: number): string {
  const num = Number(val);
  const str = Number.isFinite(num) ? String(num) : '0.0';
  return str.includes('.') || str.includes('e') || str.includes('E') ? str : `${str}.0`;
}

function mapShaclViolations(report: ShaclReport): ShaclViolation[] {
  return report.results.map((item) => {
    const path = item.path.includes('#')
      ? item.path.slice(item.path.indexOf('#') + 1)
      : item.path;
    const constraint = item.sourceConstraintComponent.includes('#')
      ? item.sourceConstraintComponent.slice(item.sourceConstraintComponent.indexOf('#') + 1)
      : item.sourceConstraintComponent;
    return {
      focus_node: item.focusNode,
      path,
      severity: item.severity,
      constraint,
      value: '',
      message: item.message,
    };
  });
}

function renderTemplate(template: string, ctx: Record<string, string>): string {
  // Matches Python str.format(**ctx) including `{{` / `}}` literal braces used in R2RML templates
  return template
    .replace(/\{\{/g, '\u0000LBRACE\u0000')
    .replace(/\}\}/g, '\u0000RBRACE\u0000')
    .replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) => {
      if (!(key in ctx)) {
        throw new Error(`Missing template variable: ${key}`);
      }
      return ctx[key];
    })
    .replace(/\u0000LBRACE\u0000/g, '{')
    .replace(/\u0000RBRACE\u0000/g, '}');
}

function buildUnifiedDiff(
  oldText: string,
  newText: string,
  fromFile: string,
  toFile: string,
  contextLines = 2,
): string {
  const a = oldText.replace(/\r\n/g, '\n').split('\n');
  const b = newText.replace(/\r\n/g, '\n').split('\n');

  // Lightweight LCS diff for small TTL files (~100-500 lines)
  const m = a.length;
  const n = b.length;
  const dp: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  type DiffOp = { type: ' ' | '-' | '+'; line: string; oldLine: number; newLine: number };
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      ops.push({ type: ' ', line: a[i], oldLine: i + 1, newLine: j + 1 });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: '-', line: a[i], oldLine: i + 1, newLine: j + 1 });
      i += 1;
    } else {
      ops.push({ type: '+', line: b[j], oldLine: i + 1, newLine: j + 1 });
      j += 1;
    }
  }
  while (i < m) {
    ops.push({ type: '-', line: a[i], oldLine: i + 1, newLine: j + 1 });
    i += 1;
  }
  while (j < n) {
    ops.push({ type: '+', line: b[j], oldLine: i + 1, newLine: j + 1 });
    j += 1;
  }

  const changeIndices: number[] = [];
  ops.forEach((op, idx) => {
    if (op.type !== ' ') changeIndices.push(idx);
  });
  if (changeIndices.length === 0) return '';

  const hunks: Array<[number, number]> = [];
  for (const idx of changeIndices) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(ops.length - 1, idx + contextLines);
    const prev = hunks[hunks.length - 1];
    if (prev && start <= prev[1] + 1) {
      prev[1] = Math.max(prev[1], end);
    } else {
      hunks.push([start, end]);
    }
  }

  const out: string[] = [`--- ${fromFile}`, `+++ ${toFile}`];
  for (const [start, end] of hunks) {
    const slice = ops.slice(start, end + 1);
    const oldStart = slice[0].oldLine;
    const newStart = slice[0].newLine;
    const oldCount = slice.filter((x) => x.type !== '+').length;
    const newCount = slice.filter((x) => x.type !== '-').length;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const item of slice) {
      out.push(`${item.type}${item.line}`);
    }
  }
  return `${out.join('\n')}\n`;
}

interface PersistedProvMeta {
  status: ProvAuditStatus;
  timestamp: string;
  semanticVersion: string;
  shaclReport?: ShaclReport | null;
}

interface RawProvRow {
  op_id: string;
  seq_no: number | string;
  op_type: string;
  actor: string;
  target_entity: string;
  summary: string;
  request_payload_json: string;
  before_snapshot_json: string;
  after_snapshot_json: string;
  shacl_conforms: boolean;
  shacl_report_json: string;
  rolled_back: boolean;
  rollback_of_op_id: string | null;
  created_at: Date | string;
  prev_hash: string;
  op_hash: string;
}

function reconstructProvEntryFromRow(row: RawProvRow): ProvAuditEntry {
  const reportObj = JSON.parse(row.shacl_report_json) as Record<string, unknown>;
  const provMeta = (reportObj._prov ?? {}) as Partial<PersistedProvMeta>;
  const requestPayload = JSON.parse(row.request_payload_json) as Record<string, unknown>;
  const beforeState = JSON.parse(row.before_snapshot_json) as unknown;
  const afterState = JSON.parse(row.after_snapshot_json) as unknown;

  const entry: ProvAuditEntry = {
    id: String(row.op_id),
    seq: Number(row.seq_no),
    timestamp: provMeta.timestamp ?? toIsoString(row.created_at),
    actionType: String(row.op_type),
    actor: String(row.actor),
    status: provMeta.status ?? 'committed',
    summary: String(row.summary),
    beforeState,
    afterState,
    ...(provMeta.shaclReport ? { shaclReport: provMeta.shaclReport } : {}),
    semanticVersion: provMeta.semanticVersion ?? 'v1.0',
    prevHash: String(row.prev_hash),
    entryHash: String(row.op_hash),
    ...(row.rollback_of_op_id ? { rolledBackEntryId: String(row.rollback_of_op_id) } : {}),
    metadata: {
      target_entity: String(row.target_entity),
      request_payload: requestPayload,
    },
  };
  return entry;
}

/**
 * Create a self-contained browser-native VKG + Dynamic Ontology engine for `demo-factory`.
 */
export function createFactoryBrowserEngine(
  options: FactoryBrowserEngineOptions = {},
): FactoryBrowserEngine {
  const lock = createSingleFlightLock();
  const catalog: SemanticCatalog = createFactorySemanticCatalog('v1.0');
  const listeners = new Set<InitProgressListener>();
  if (options.onInitProgress) {
    listeners.add(options.onInitProgress);
  }

  let initState: BrowserEngineInitState = {
    stage: 'idle',
    label: STAGE_LABELS.idle,
    ready: false,
    error: null,
  };

  function emitInit(stage: string, ready = false, error: string | null = null): void {
    initState = {
      stage,
      label: STAGE_LABELS[stage] ?? stage,
      ready,
      error,
    };
    for (const listener of listeners) {
      listener(initState);
    }
  }

  const pg: PgRuntime = createPgRuntime({
    dataDir: options.dataDir ?? 'memory://',
    ddlSql: adaptInitSqlForPglite(),
    lock,
    onProgress: (stage) => {
      if (stage !== 'pglite:initialized') {
        emitInit(stage, false, null);
      }
    },
  });

  let readyPromise: Promise<void> | null = null;
  let seeded = false;

  async function appendProvRecordInTx(
    tx: PgTransaction,
    params: {
      opId: string;
      opType: string;
      actor: string;
      targetEntity: string;
      status: ProvAuditStatus;
      summary: string;
      requestPayload: Record<string, unknown>;
      beforeSnapshot: Record<string, unknown>;
      afterSnapshot: Record<string, unknown>;
      shaclConforms: boolean;
      shaclReportMeta: Record<string, unknown>;
      shaclReport?: ShaclReport;
      semanticVersion?: string;
      rollbackOfOpId?: string | null;
    },
  ): Promise<ProvAuditEntry> {
    const prevRes = await tx.query<{ seq_no: number | string; op_hash: string }>(
      'SELECT seq_no, op_hash FROM audit.prov_operations ORDER BY seq_no DESC LIMIT 1',
    );
    const prevRow = prevRes.rows[0];
    const prevHash = prevRow ? String(prevRow.op_hash) : GENESIS_HASH;
    const nextSeq = prevRow ? Number(prevRow.seq_no) + 1 : 1;
    const timestamp = new Date().toISOString();
    const semVer = params.semanticVersion ?? catalog.getActiveVersion();

    const provPayload: ProvAuditPayload = {
      id: params.opId,
      seq: nextSeq,
      timestamp,
      actionType: params.opType,
      actor: params.actor,
      status: params.status,
      summary: params.summary,
      beforeState: params.beforeSnapshot,
      afterState: params.afterSnapshot,
      ...(params.shaclReport ? { shaclReport: params.shaclReport } : {}),
      semanticVersion: semVer,
      ...(params.rollbackOfOpId ? { rolledBackEntryId: params.rollbackOfOpId } : {}),
      metadata: {
        target_entity: params.targetEntity,
        request_payload: params.requestPayload,
      },
    };

    const entry = buildProvEntry(prevHash, provPayload);
    const reqJson = canonicalizeJson(params.requestPayload);
    const beforeJson = canonicalizeJson(params.beforeSnapshot);
    const afterJson = canonicalizeJson(params.afterSnapshot);
    const storedReportJson = canonicalizeJson({
      ...params.shaclReportMeta,
      _prov: {
        status: params.status,
        timestamp,
        semanticVersion: semVer,
        ...(params.shaclReport ? { shaclReport: params.shaclReport } : {}),
      } satisfies PersistedProvMeta,
    });

    await tx.query(
      `
      INSERT INTO audit.prov_operations (
        op_id, seq_no, op_type, actor, target_entity, summary,
        request_payload_json, before_snapshot_json, after_snapshot_json,
        shacl_conforms, shacl_report_json, rolled_back, rollback_of_op_id,
        created_at, prev_hash, op_hash
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9,
        $10, $11, FALSE, $12,
        $13::timestamptz, $14, $15
      )
      `,
      [
        params.opId,
        nextSeq,
        params.opType,
        params.actor,
        params.targetEntity,
        params.summary,
        reqJson,
        beforeJson,
        afterJson,
        params.shaclConforms,
        storedReportJson,
        params.rollbackOfOpId ?? null,
        timestamp,
        entry.prevHash,
        entry.entryHash,
      ],
    );

    return entry;
  }

  async function tableExistsInTx(
    queryable: { query: PgRuntime['query'] },
    schema: string,
    table: string,
  ): Promise<boolean> {
    const res = await queryable.query<{ exists_flag: number }>(
      `
      SELECT 1 AS exists_flag
      FROM information_schema.tables
      WHERE table_schema = $1 AND table_name = $2
      `,
      [schema, table],
    );
    return res.rows.length > 0;
  }

  async function seedBusinessTablesInTx(
    tx: PgTransaction,
    opts: {
      preserveAudit: boolean;
      dropExtensionTable: boolean;
      resetVersionToV10: boolean;
    },
  ): Promise<Record<string, unknown>> {
    const parsedAssets = parseAllAasSamples();
    const specById = new Map(ASSET_DEGRADATION_SPECS.map((s) => [s.asset_id, s]));
    const parsedById = new Map(parsedAssets.map((a) => [a.asset_id, a]));

    const hadCarbonTable = await tableExistsInTx(tx, 'aas_ext', 'energy_carbon_meters');
    if (opts.dropExtensionTable && hadCarbonTable) {
      await tx.query('DROP TABLE IF EXISTS aas_ext.energy_carbon_meters');
    }

    const tablesToClear = [
      'mes.maintenance_windows',
      'mes.production_orders',
      'telemetry.sensor_readings',
      'telemetry.asset_health_latest',
      'aas.components_bom',
      'aas.submodel_elements',
      'aas.asset_shells',
      'mes.production_lines',
      'erp.spare_parts',
      'erp.technicians',
    ];
    if (!opts.preserveAudit) {
      tablesToClear.push('audit.prov_operations');
    }
    for (const tbl of tablesToClear) {
      await tx.query(`DELETE FROM ${tbl}`);
    }

    for (const line of PRODUCTION_LINES) {
      await tx.query(
        `
        INSERT INTO mes.production_lines (line_id, line_name, zone_code, backup_line_id, target_oee_pct)
        VALUES ($1, $2, $3, $4, $5)
        `,
        [line.line_id, line.line_name, line.zone_code, line.backup_line_id, line.target_oee_pct],
      );
    }

    let totalElements = 0;
    for (const asset of parsedAssets) {
      await tx.query(
        `
        INSERT INTO aas.asset_shells (
          asset_id, aas_id, id_short, global_asset_id, asset_name, asset_type,
          line_id, station_code, manufacturer, serial_number, rated_power_kw,
          commissioned_year, backup_capable, aas_file_name, status, row_version
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10, $11,
          $12, $13, $14, 'RUNNING', 1
        )
        `,
        [
          asset.asset_id,
          asset.aas_id,
          asset.id_short,
          asset.global_asset_id,
          asset.asset_name,
          asset.asset_type,
          asset.line_id,
          asset.station_code,
          asset.manufacturer,
          asset.serial_number,
          asset.rated_power_kw,
          asset.commissioned_year,
          asset.backup_capable,
          asset.aas_file_name,
        ],
      );

      for (const elem of asset.elements) {
        await tx.query(
          `
          INSERT INTO aas.submodel_elements (
            element_id, asset_id, submodel_id_short, submodel_semantic_id,
            id_short, value_type, element_value, unit, description
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          `,
          [
            elem.element_id,
            elem.asset_id,
            elem.submodel_id_short,
            elem.submodel_semantic_id,
            elem.id_short,
            elem.value_type,
            elem.element_value,
            elem.unit,
            elem.description,
          ],
        );
        totalElements += 1;
      }

      const spec = specById.get(asset.asset_id);
      if (spec) {
        await tx.query(
          `
          INSERT INTO aas.components_bom (
            component_id, asset_id, component_name, part_sku,
            criticality, install_hours, rated_life_hours
          ) VALUES ($1, $2, $3, $4, $5, $6, $7)
          `,
          [
            spec.component_id,
            spec.asset_id,
            spec.component_name,
            spec.critical_part_sku,
            spec.component_criticality,
            spec.install_hours,
            spec.rated_life_hours,
          ],
        );
      }
    }

    let totalReadings = 0;
    for (const spec of ASSET_DEGRADATION_SPECS) {
      const parsed = parsedById.get(spec.asset_id);
      if (!parsed) continue;
      const series = simulateDegradationSeries(spec, parsed.operational, 48);
      for (const row of series) {
        await tx.query(
          `
          INSERT INTO telemetry.sensor_readings (
            asset_id, recorded_at, step_index, spindle_vib_rms_mms,
            stator_temp_c, load_pct, health_index, rul_hours, anomaly_flag
          ) VALUES ($1, $2::timestamptz, $3, $4, $5, $6, $7, $8, $9)
          `,
          [
            row.asset_id,
            row.recorded_at,
            row.step_index,
            row.spindle_vib_rms_mms,
            row.stator_temp_c,
            row.load_pct,
            row.health_index,
            row.rul_hours,
            row.anomaly_flag,
          ],
        );
        totalReadings += 1;
      }

      const last = series[series.length - 1];
      await tx.query(
        `
        INSERT INTO telemetry.asset_health_latest (
          asset_id, updated_at, spindle_vib_rms_mms, stator_temp_c,
          load_pct, health_index, rul_hours, risk_level,
          degradation_rate, shock_active, row_version
        ) VALUES ($1, $2::timestamptz, $3, $4, $5, $6, $7, $8, $9, FALSE, 1)
        `,
        [
          last.asset_id,
          last.recorded_at,
          last.spindle_vib_rms_mms,
          last.stator_temp_c,
          last.load_pct,
          last.health_index,
          last.rul_hours,
          classifyRisk(last.rul_hours, last.spindle_vib_rms_mms, last.stator_temp_c),
          1.0,
        ],
      );
    }

    for (const part of SPARE_PARTS) {
      await tx.query(
        `
        INSERT INTO erp.spare_parts (
          part_sku, part_name, compatible_asset_type, warehouse_bin,
          stock_qty, reserved_qty, unit_cost_usd, lead_time_days, row_version
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1)
        `,
        [
          part.part_sku,
          part.part_name,
          part.compatible_asset_type,
          part.warehouse_bin,
          part.stock_qty,
          part.reserved_qty,
          part.unit_cost_usd,
          part.lead_time_days,
        ],
      );
    }

    for (const tech of TECHNICIANS) {
      await tx.query(
        `
        INSERT INTO erp.technicians (
          technician_id, full_name, certification_code, certified_asset_types,
          shift_status, available, row_version
        ) VALUES ($1, $2, $3, $4, $5, $6, 1)
        `,
        [
          tech.technician_id,
          tech.full_name,
          tech.certification_code,
          tech.certified_asset_types,
          tech.shift_status,
          tech.available,
        ],
      );
    }

    for (const order of PRODUCTION_ORDERS) {
      await tx.query(
        `
        INSERT INTO mes.production_orders (
          order_id, customer_name, product_sku, assigned_asset_id,
          line_id, priority, due_in_hours, order_value_kusd, status, row_version
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1)
        `,
        [
          order.order_id,
          order.customer_name,
          order.product_sku,
          order.assigned_asset_id,
          order.line_id,
          order.priority,
          order.due_in_hours,
          order.order_value_kusd,
          order.status,
        ],
      );
    }

    // Re-populate carbon meters if table was kept alive while staying on v1.1
    if (!opts.dropExtensionTable && hadCarbonTable) {
      const nowIso = new Date().toISOString();
      for (const m of ENERGY_CARBON_SEED_ROWS) {
        await tx.query(
          `
          INSERT INTO aas_ext.energy_carbon_meters (
            meter_id, asset_id, meter_zone, live_power_kw,
            shift_peak_power_kw, carbon_factor_kg_per_kwh,
            unit_carbon_kg_co2e, measured_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz)
          ON CONFLICT (meter_id) DO UPDATE SET
            live_power_kw = EXCLUDED.live_power_kw,
            shift_peak_power_kw = EXCLUDED.shift_peak_power_kw,
            carbon_factor_kg_per_kwh = EXCLUDED.carbon_factor_kg_per_kwh,
            unit_carbon_kg_co2e = EXCLUDED.unit_carbon_kg_co2e,
            measured_at = EXCLUDED.measured_at
          `,
          [
            m.meter_id,
            m.asset_id,
            m.meter_zone,
            m.live_power_kw,
            m.shift_peak_power_kw,
            m.carbon_factor_kg_per_kwh,
            m.unit_carbon_kg_co2e,
            nowIso,
          ],
        );
      }
    }

    if (opts.resetVersionToV10) {
      await tx.query("DELETE FROM audit.semantic_versions WHERE version_id <> 'v1.0'");
      await tx.query(
        `
        INSERT INTO audit.semantic_versions (
          version_id, status, ontology_hash, mapping_hash, shapes_hash,
          description, activated_at
        ) VALUES ('v1.0', 'ACTIVE', $1, $2, $3, $4, NOW())
        ON CONFLICT (version_id) DO UPDATE SET
          status = 'ACTIVE',
          ontology_hash = EXCLUDED.ontology_hash,
          mapping_hash = EXCLUDED.mapping_hash,
          shapes_hash = EXCLUDED.shapes_hash,
          activated_at = NOW()
        `,
        [
          SEMANTIC_DIGESTS.v10.ontologySha256,
          SEMANTIC_DIGESTS.v10.mappingSha256,
          SEMANTIC_DIGESTS.v10.shapesSha256,
          'Initial IEC 63278 AAS + SOSA + Brick + MES/ERP + PROV-O baseline ontology',
        ],
      );
    } else {
      await tx.query(
        `
        INSERT INTO audit.semantic_versions (
          version_id, status, ontology_hash, mapping_hash, shapes_hash,
          description, activated_at
        ) VALUES ('v1.0', 'ACTIVE', $1, $2, $3, $4, NOW())
        ON CONFLICT (version_id) DO NOTHING
        `,
        [
          SEMANTIC_DIGESTS.v10.ontologySha256,
          SEMANTIC_DIGESTS.v10.mappingSha256,
          SEMANTIC_DIGESTS.v10.shapesSha256,
          'Initial IEC 63278 AAS + SOSA + Brick + MES/ERP + PROV-O baseline ontology',
        ],
      );
    }

    return {
      assets_seeded: parsedAssets.length,
      submodel_elements_seeded: totalElements,
      telemetry_readings_seeded: totalReadings,
      orders_seeded: PRODUCTION_ORDERS.length,
      spare_parts_seeded: SPARE_PARTS.length,
      technicians_seeded: TECHNICIANS.length,
      audit_preserved: opts.preserveAudit,
    };
  }

  async function init(): Promise<void> {
    if (seeded && pg.isReady()) {
      return;
    }
    if (readyPromise) {
      return readyPromise;
    }

    readyPromise = (async () => {
      try {
        await pg.init();
        emitInit('aas:seeding', false, null);
        await pg.runTransaction(async (tx) => {
          await seedBusinessTablesInTx(tx, {
            preserveAudit: false,
            dropExtensionTable: true,
            resetVersionToV10: true,
          });
        });
        catalog.switchVersion('v1.0');
        seeded = true;
        emitInit('pglite:initialized', true, null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        emitInit('error', false, msg);
        throw err;
      } finally {
        readyPromise = null;
      }
    })();

    return readyPromise;
  }

  async function ensureReady(): Promise<void> {
    if (!seeded || !pg.isReady()) {
      await init();
    }
  }

  async function readEvolutionStatus(): Promise<EvolutionStatus> {
    const activeVersion = catalog.getActiveVersion();
    const sourceInjected = await tableExistsInTx(pg, 'aas_ext', 'energy_carbon_meters');
    const verRes = await pg.query<{
      version_id: string;
      status: string;
      ontology_hash: string;
      mapping_hash: string;
      shapes_hash: string;
      description: string;
      activated_at: Date | string | null;
      created_at: Date | string;
    }>(
      `
      SELECT version_id, status, ontology_hash, mapping_hash, shapes_hash,
             description, activated_at, created_at
      FROM audit.semantic_versions
      ORDER BY version_id ASC
      `,
    );

    const versions: SemanticVersionRow[] = verRes.rows.map((r) => ({
      version_id: String(r.version_id),
      status: String(r.status),
      ontology_hash: String(r.ontology_hash),
      mapping_hash: String(r.mapping_hash),
      shapes_hash: String(r.shapes_hash),
      description: String(r.description),
      activated_at: r.activated_at ? toIsoString(r.activated_at) : null,
      created_at: toIsoString(r.created_at),
    }));

    const v11Row = versions.find((v) => v.version_id === 'v1.1');
    const v11Generated = Boolean(v11Row);

    return {
      active_version: activeVersion,
      source_table: 'aas_ext.energy_carbon_meters',
      source_injected: sourceInjected,
      v11_generated: v11Generated,
      v11_status: v11Row ? v11Row.status : 'NOT_GENERATED',
      versions,
    };
  }

  async function readOverviewSnapshot(): Promise<OverviewResponse> {
    const activeVer = catalog.getActiveVersion();

    const [linesRes, assetsRes, ordersRes, partsRes, techsRes, woRes, hasCarbon] =
      await Promise.all([
        pg.query<ProductionLine>('SELECT * FROM mes.production_lines ORDER BY line_id'),
        pg.query<Record<string, unknown>>(`
          SELECT a.*, h.spindle_vib_rms_mms, h.stator_temp_c, h.load_pct,
                 h.health_index, h.rul_hours, h.risk_level, h.degradation_rate,
                 h.shock_active, h.updated_at AS telemetry_updated_at,
                 b.component_id, b.component_name, b.part_sku AS critical_part_sku,
                 b.criticality AS component_criticality, b.install_hours, b.rated_life_hours
          FROM aas.asset_shells a
          JOIN telemetry.asset_health_latest h ON h.asset_id = a.asset_id
          LEFT JOIN aas.components_bom b ON b.asset_id = a.asset_id
          ORDER BY a.line_id, a.station_code
        `),
        pg.query<ProductionOrder>(`
          SELECT * FROM mes.production_orders
          ORDER BY CASE priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 ELSE 3 END, due_in_hours ASC
        `),
        pg.query<SparePart>(`
          SELECT *, (stock_qty - reserved_qty) AS available_qty
          FROM erp.spare_parts
          ORDER BY part_sku
        `),
        pg.query<Technician>('SELECT * FROM erp.technicians ORDER BY technician_id'),
        pg.query<Record<string, unknown>>(`
          SELECT w.*, t.full_name AS technician_name, p.part_name
          FROM mes.maintenance_windows w
          JOIN erp.technicians t ON t.technician_id = w.technician_id
          JOIN erp.spare_parts p ON p.part_sku = w.part_sku
          ORDER BY w.created_at DESC
        `),
        tableExistsInTx(pg, 'aas_ext', 'energy_carbon_meters'),
      ]);

    const assets: FactoryAsset[] = assetsRes.rows.map((r) => ({
      asset_id: String(r.asset_id),
      aas_id: String(r.aas_id),
      id_short: String(r.id_short),
      global_asset_id: String(r.global_asset_id),
      asset_name: String(r.asset_name),
      asset_type: String(r.asset_type),
      line_id: String(r.line_id),
      station_code: String(r.station_code),
      manufacturer: String(r.manufacturer),
      serial_number: String(r.serial_number),
      rated_power_kw: Number(r.rated_power_kw),
      commissioned_year: Number(r.commissioned_year),
      backup_capable: Boolean(r.backup_capable),
      aas_file_name: String(r.aas_file_name),
      status: String(r.status),
      row_version: Number(r.row_version),
      spindle_vib_rms_mms: Number(r.spindle_vib_rms_mms),
      stator_temp_c: Number(r.stator_temp_c),
      load_pct: Number(r.load_pct),
      health_index: Number(r.health_index),
      rul_hours: Number(r.rul_hours),
      risk_level: String(r.risk_level),
      degradation_rate: Number(r.degradation_rate),
      shock_active: Boolean(r.shock_active),
      telemetry_updated_at: toIsoString(r.telemetry_updated_at),
      component_id: r.component_id ? String(r.component_id) : null,
      component_name: r.component_name ? String(r.component_name) : null,
      critical_part_sku: r.critical_part_sku ? String(r.critical_part_sku) : null,
      component_criticality: r.component_criticality ? String(r.component_criticality) : null,
      install_hours: r.install_hours !== null && r.install_hours !== undefined ? Number(r.install_hours) : null,
      rated_life_hours:
        r.rated_life_hours !== null && r.rated_life_hours !== undefined
          ? Number(r.rated_life_hours)
          : null,
    }));

    const lines: ProductionLine[] = linesRes.rows.map((l) => ({
      line_id: String(l.line_id),
      line_name: String(l.line_name),
      zone_code: String(l.zone_code),
      backup_line_id: l.backup_line_id ? String(l.backup_line_id) : null,
      target_oee_pct: Number(l.target_oee_pct),
    }));

    const orders: ProductionOrder[] = ordersRes.rows.map((o) => ({
      order_id: String(o.order_id),
      customer_name: String(o.customer_name),
      product_sku: String(o.product_sku),
      assigned_asset_id: String(o.assigned_asset_id),
      line_id: String(o.line_id),
      priority: String(o.priority),
      due_in_hours: Number(o.due_in_hours),
      order_value_kusd: Number(o.order_value_kusd),
      status: String(o.status),
      row_version: Number(o.row_version),
    }));

    const spareParts: SparePart[] = partsRes.rows.map((p) => ({
      part_sku: String(p.part_sku),
      part_name: String(p.part_name),
      compatible_asset_type: String(p.compatible_asset_type),
      warehouse_bin: String(p.warehouse_bin),
      stock_qty: Number(p.stock_qty),
      reserved_qty: Number(p.reserved_qty),
      available_qty: Number(p.available_qty),
      unit_cost_usd: Number(p.unit_cost_usd),
      lead_time_days: Number(p.lead_time_days),
      row_version: Number(p.row_version),
    }));

    const technicians: Technician[] = techsRes.rows.map((t) => ({
      technician_id: String(t.technician_id),
      full_name: String(t.full_name),
      certification_code: String(t.certification_code),
      certified_asset_types: String(t.certified_asset_types),
      shift_status: String(t.shift_status),
      available: Boolean(t.available),
      row_version: Number(t.row_version),
    }));

    const workOrders: MaintenanceWorkOrder[] = woRes.rows.map((w) => ({
      work_order_id: String(w.work_order_id),
      asset_id: String(w.asset_id),
      window_start_h: Number(w.window_start_h),
      window_duration_h: Number(w.window_duration_h),
      action_type: String(w.action_type),
      technician_id: String(w.technician_id),
      technician_name: String(w.technician_name),
      part_sku: String(w.part_sku),
      part_name: String(w.part_name),
      part_qty: Number(w.part_qty),
      status: String(w.status),
      created_by_op_id: w.created_by_op_id ? String(w.created_by_op_id) : null,
      created_at: toIsoString(w.created_at),
    }));

    let carbonMeters: CarbonMeter[] = [];
    if (hasCarbon) {
      const mRes = await pg.query<Record<string, unknown>>(
        'SELECT * FROM aas_ext.energy_carbon_meters ORDER BY meter_id',
      );
      carbonMeters = mRes.rows.map((m) => ({
        meter_id: String(m.meter_id),
        asset_id: String(m.asset_id),
        meter_zone: String(m.meter_zone),
        live_power_kw: Number(m.live_power_kw),
        shift_peak_power_kw: Number(m.shift_peak_power_kw),
        carbon_factor_kg_per_kwh: Number(m.carbon_factor_kg_per_kwh),
        unit_carbon_kg_co2e: Number(m.unit_carbon_kg_co2e),
        measured_at: toIsoString(m.measured_at),
      }));
    }

    const assetById = new Map(assets.map((a) => [a.asset_id, a]));
    const minRul = assets.length > 0 ? Math.min(...assets.map((a) => a.rul_hours)) : 0.0;
    const avgHealth =
      assets.reduce((acc, a) => acc + a.health_index, 0) / Math.max(1, assets.length);
    const criticalAssets = assets.filter((a) => a.risk_level === 'CRITICAL').length;

    const ordersAtRisk: string[] = [];
    for (const o of orders) {
      const host = assetById.get(o.assigned_asset_id);
      if (
        host &&
        (host.rul_hours < o.due_in_hours || host.risk_level === 'CRITICAL') &&
        host.status !== 'MAINTENANCE_SCHEDULED'
      ) {
        ordersAtRisk.push(o.order_id);
      }
    }

    const zeroStockParts = spareParts.filter((p) => p.available_qty <= 0).length;
    const oeePct = Math.round(Math.max(42.0, Math.min(94.5, 62.0 + avgHealth * 0.31 - criticalAssets * 9.5)) * 10) / 10;

    const evolution = await readEvolutionStatus();

    return {
      semantic_version: activeVer,
      query_mode_label: STATIC_QUERY_MODE_LABEL,
      kpis: {
        oee_pct: oeePct,
        min_rul_hours: Math.round(minRul * 10) / 10,
        avg_health_index: Math.round(avgHealth * 10) / 10,
        critical_assets: criticalAssets,
        orders_at_risk_count: ordersAtRisk.length,
        orders_at_risk_ids: ordersAtRisk,
        zero_stock_parts: zeroStockParts,
        active_work_orders: workOrders.length,
      },
      lines,
      assets,
      orders,
      spare_parts: spareParts,
      technicians,
      work_orders: workOrders,
      carbon_meters: carbonMeters,
      evolution,
    };
  }

  async function verifyAuditChainInternal(): Promise<AuditChainStatus> {
    const res = await pg.query<RawProvRow>(
      `
      SELECT op_id, seq_no, op_type, actor, target_entity, summary,
             request_payload_json, before_snapshot_json, after_snapshot_json,
             shacl_conforms, shacl_report_json, rolled_back, rollback_of_op_id,
             created_at, prev_hash, op_hash
      FROM audit.prov_operations
      ORDER BY seq_no ASC
      `,
    );

    const entries = res.rows.map(reconstructProvEntryFromRow);
    const verification = verifyProvChain(entries, GENESIS_HASH);
    return {
      valid: verification.valid,
      checked_count: verification.length,
      broken_at:
        verification.brokenAt !== null
          ? (entries[verification.brokenAt]?.id ?? String(verification.brokenAt))
          : null,
      reason: verification.valid
        ? `${STATIC_AUDIT_MODE_LABEL} · 全部 SHA-256 哈希链校验通过`
        : (verification.reason ?? 'PROV-O 哈希链校验失败'),
      head_hash: verification.headHash,
    };
  }

  async function computeFactoryRollbackStates(
    rowsAsc: ReadonlyArray<{
      op_id: string;
      seq_no: number;
      op_type: string;
      shacl_conforms: boolean;
      rolled_back: boolean;
      after_snapshot: Record<string, any>;
    }>,
  ): Promise<Map<string, { can_rollback: boolean; rollback_state: FactoryRollbackState }>> {
    const result = new Map<string, { can_rollback: boolean; rollback_state: FactoryRollbackState }>();
    if (rowsAsc.length === 0) return result;

    let lastResetSeq = 0;
    for (const r of rowsAsc) {
      if (r.op_type === 'DEMO_RESET' && r.seq_no > lastResetSeq) {
        lastResetSeq = r.seq_no;
      }
    }

    let latestRollbackSeq = 0;
    for (const r of rowsAsc) {
      if (r.seq_no > lastResetSeq && r.op_type === 'ROLLBACK' && r.seq_no > latestRollbackSeq) {
        latestRollbackSeq = r.seq_no;
      }
    }

    const activeOps = rowsAsc
      .filter(
        (r) =>
          r.seq_no > lastResetSeq &&
          ROLLBACKABLE_OP_TYPES.has(r.op_type) &&
          r.shacl_conforms &&
          !r.rolled_back,
      )
      .map((r) => ({
        op_id: r.op_id,
        seq_no: r.seq_no,
        keys: collectFactoryEntityKeys(r.after_snapshot),
      }));

    const [orderRes, partRes, assetRes, healthRes, mwRes] = await Promise.all([
      pg.query<{
        order_id: string;
        assigned_asset_id: string;
        line_id: string;
        status: string;
        row_version: number;
      }>(`SELECT order_id, assigned_asset_id, line_id, status, row_version FROM mes.production_orders`),
      pg.query<{
        part_sku: string;
        stock_qty: number;
        reserved_qty: number;
        row_version: number;
      }>(`SELECT part_sku, stock_qty, reserved_qty, row_version FROM erp.spare_parts`),
      pg.query<{ asset_id: string; status: string; row_version: number }>(
        `SELECT asset_id, status, row_version FROM aas.asset_shells`,
      ),
      pg.query<{
        asset_id: string;
        risk_level: string;
        shock_active: boolean;
        row_version: number;
      }>(`SELECT asset_id, risk_level, shock_active, row_version FROM telemetry.asset_health_latest`),
      pg.query<{ work_order_id: string }>(`SELECT work_order_id FROM mes.maintenance_windows`),
    ]);

    const orderMap = new Map(
      orderRes.rows.map((o) => [
        o.order_id,
        {
          assigned_asset_id: o.assigned_asset_id,
          line_id: o.line_id,
          status: o.status,
          row_version: Number(o.row_version),
        },
      ]),
    );
    const partMap = new Map(
      partRes.rows.map((p) => [
        p.part_sku,
        {
          stock_qty: Number(p.stock_qty),
          reserved_qty: Number(p.reserved_qty),
          row_version: Number(p.row_version),
        },
      ]),
    );
    const assetMap = new Map(
      assetRes.rows.map((a) => [
        a.asset_id,
        { status: a.status, row_version: Number(a.row_version) },
      ]),
    );
    const healthMap = new Map(
      healthRes.rows.map((h) => [
        h.asset_id,
        {
          risk_level: h.risk_level,
          shock_active: Boolean(h.shock_active),
          row_version: Number(h.row_version),
        },
      ]),
    );
    const mwSet = new Set(mwRes.rows.map((m) => m.work_order_id));

    for (const r of rowsAsc) {
      if (!ROLLBACKABLE_OP_TYPES.has(r.op_type) || !r.shacl_conforms) {
        result.set(r.op_id, { can_rollback: false, rollback_state: 'not_rollbackable' });
        continue;
      }
      if (r.rolled_back) {
        result.set(r.op_id, { can_rollback: false, rollback_state: 'rolled_back' });
        continue;
      }
      if (r.seq_no <= lastResetSeq) {
        result.set(r.op_id, { can_rollback: false, rollback_state: 'superseded' });
        continue;
      }

      const myKeys = collectFactoryEntityKeys(r.after_snapshot);
      const blockedByNewer = activeOps.some((other) => {
        if (other.seq_no <= r.seq_no) return false;
        for (const k of myKeys) {
          if (other.keys.has(k)) return true;
        }
        return false;
      });
      if (blockedByNewer) {
        result.set(r.op_id, { can_rollback: false, rollback_state: 'blocked_by_newer' });
        continue;
      }

      const hasNewerRb = latestRollbackSeq > r.seq_no;
      const snap = r.after_snapshot ?? {};
      let ok = true;

      if (ok && snap.order) {
        const oAfter = snap.order;
        const cur = orderMap.get(String(oAfter.order_id));
        const exactRv = cur && cur.row_version === Number(oAfter.row_version);
        const chainedOk = Boolean(
          cur &&
            hasNewerRb &&
            cur.assigned_asset_id === String(oAfter.assigned_asset_id) &&
            cur.line_id === String(oAfter.line_id) &&
            cur.status === String(oAfter.status),
        );
        if (!exactRv && !chainedOk) ok = false;
      }

      if (ok && snap.spare_part) {
        const pAfter = snap.spare_part;
        const cur = partMap.get(String(pAfter.part_sku));
        const exactRv = cur && cur.row_version === Number(pAfter.row_version);
        const chainedOk = Boolean(
          cur &&
            hasNewerRb &&
            cur.stock_qty === Number(pAfter.stock_qty) &&
            cur.reserved_qty === Number(pAfter.reserved_qty),
        );
        if (!exactRv && !chainedOk) ok = false;
      }

      if (ok && snap.asset) {
        const aAfter = snap.asset;
        const cur = assetMap.get(String(aAfter.asset_id));
        const exactRv = cur && cur.row_version === Number(aAfter.row_version);
        const chainedOk = Boolean(cur && hasNewerRb && cur.status === String(aAfter.status));
        if (!exactRv && !chainedOk) ok = false;
      }

      if (ok && snap.health) {
        const hAfter = snap.health;
        const cur = healthMap.get(String(hAfter.asset_id));
        const exactRv = cur && cur.row_version === Number(hAfter.row_version);
        const chainedOk = Boolean(
          cur &&
            hasNewerRb &&
            cur.risk_level === String(hAfter.risk_level) &&
            cur.shock_active === Boolean(hAfter.shock_active),
        );
        if (!exactRv && !chainedOk) ok = false;
      }

      if (ok && snap.maintenance_window_created) {
        if (!mwSet.has(String(snap.maintenance_window_created))) ok = false;
      }

      result.set(r.op_id, {
        can_rollback: ok,
        rollback_state: ok ? 'ready' : 'superseded',
      });
    }

    return result;
  }

  async function listAuditOperationsInternal(limit = 50): Promise<ProvOperation[]> {
    const res = await pg.query<RawProvRow>(
      `
      SELECT op_id, seq_no, op_type, actor, target_entity, summary,
             request_payload_json, before_snapshot_json, after_snapshot_json,
             shacl_conforms, shacl_report_json, rolled_back, rollback_of_op_id,
             created_at, prev_hash, op_hash
      FROM audit.prov_operations
      ORDER BY seq_no ASC
      `,
    );

    const parsedAsc = res.rows.map((row) => ({
      op_id: String(row.op_id),
      seq_no: Number(row.seq_no),
      op_type: String(row.op_type),
      actor: String(row.actor),
      target_entity: String(row.target_entity),
      summary: String(row.summary),
      request_payload: JSON.parse(row.request_payload_json) as Record<string, unknown>,
      before_snapshot: JSON.parse(row.before_snapshot_json) as Record<string, unknown>,
      after_snapshot: JSON.parse(row.after_snapshot_json) as Record<string, unknown>,
      shacl_conforms: Boolean(row.shacl_conforms),
      shacl_report: JSON.parse(row.shacl_report_json) as Record<string, unknown>,
      rolled_back: Boolean(row.rolled_back),
      rollback_of_op_id: row.rollback_of_op_id ? String(row.rollback_of_op_id) : null,
      created_at: toIsoString(row.created_at),
      prev_hash: String(row.prev_hash),
      op_hash: String(row.op_hash),
    }));

    const states = await computeFactoryRollbackStates(parsedAsc);

    return parsedAsc
      .reverse()
      .slice(0, limit)
      .map((op) => {
        const meta = states.get(op.op_id) ?? {
          can_rollback: false,
          rollback_state: 'not_rollbackable' as FactoryRollbackState,
        };
        return {
          ...op,
          can_rollback: meta.can_rollback,
          rollback_state: meta.rollback_state,
        };
      });
  }

  // ─── Kinetic Actions (Transactional SHACL with failOnWarning: false) ────────

  async function runScheduleMaintenance(body: Record<string, unknown>): Promise<KineticActionResult> {
    const assetId = String(body.asset_id ?? '');
    const technicianId = String(body.technician_id ?? '');
    const partSku = String(body.part_sku ?? '');
    const partQty = Number(body.part_qty ?? 1);
    const windowStartH = Number(body.window_start_h ?? 2.0);
    const windowDurationH = Number(body.window_duration_h ?? 6.0);
    const actionType = String(body.action_type ?? 'SPINDLE_BEARING_REPLACEMENT');
    const actor = String(body.actor ?? 'plant-ops-director');

    const opId = `OP-${randomHex(10)}`;
    const workOrderId = `MWO-${randomHex(8)}`;

    return pg.runTransaction(async (tx) => {
      const assetRes = await tx.query<Record<string, unknown>>(
        'SELECT * FROM aas.asset_shells WHERE asset_id = $1 FOR UPDATE',
        [assetId],
      );
      const asset = assetRes.rows[0];
      if (!asset) {
        await tx.rollback();
        throw makeHttpLikeError(`未找到设备 ${assetId}`, 400);
      }

      const healthRes = await tx.query<Record<string, unknown>>(
        'SELECT * FROM telemetry.asset_health_latest WHERE asset_id = $1 FOR UPDATE',
        [assetId],
      );
      const health = healthRes.rows[0] ?? null;

      const partRes = await tx.query<Record<string, unknown>>(
        'SELECT * FROM erp.spare_parts WHERE part_sku = $1 FOR UPDATE',
        [partSku],
      );
      const part = partRes.rows[0];
      if (!part) {
        await tx.rollback();
        throw makeHttpLikeError(`未找到备件 ${partSku}`, 400);
      }

      const techRes = await tx.query<Record<string, unknown>>(
        'SELECT * FROM erp.technicians WHERE technician_id = $1 FOR UPDATE',
        [technicianId],
      );
      const tech = techRes.rows[0];
      if (!tech) {
        await tx.rollback();
        throw makeHttpLikeError(`未找到维修技师 ${technicianId}`, 400);
      }

      const ordersRes = await tx.query<Record<string, unknown>>(
        `
        SELECT * FROM mes.production_orders
        WHERE assigned_asset_id = $1 AND status IN ('IN_PROGRESS', 'SCHEDULED')
        ORDER BY order_id
        FOR UPDATE
        `,
        [assetId],
      );
      const activeOrders = ordersRes.rows;

      const blockingOrders = activeOrders.filter(
        (o) =>
          String(o.priority) === 'URGENT' ||
          Number(o.due_in_hours) <= windowStartH + windowDurationH + 24.0,
      );
      const certTypes = String(tech.certified_asset_types)
        .split(',')
        .map((c) => c.trim());
      const techCertified = certTypes.includes(String(asset.asset_type));
      const techAvailable = Boolean(tech.available);
      const partCompatible = String(part.compatible_asset_type) === String(asset.asset_type);
      const postReserveStock = Number(part.stock_qty) - (Number(part.reserved_qty) + partQty);

      const activeBundle = catalog.getActiveBundle();
      const dataTurtle = `
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
@prefix fact: <https://vkg-demo.industrial/factory#> .

<https://vkg-demo.industrial/factory/proposed-action/${opId}>
  a fact:ProposedMaintenanceAction ;
  fact:blockingUrgentOrderCount "${blockingOrders.length}"^^xsd:integer ;
  fact:technicianCertified "${techCertified ? 'true' : 'false'}"^^xsd:boolean ;
  fact:technicianAvailable "${techAvailable ? 'true' : 'false'}"^^xsd:boolean ;
  fact:postReservePartStock "${postReserveStock}"^^xsd:integer ;
  fact:partCompatible "${partCompatible ? 'true' : 'false'}"^^xsd:boolean ;
  fact:windowDurationHours "${formatXsdDouble(windowDurationH)}"^^xsd:double .
`;

      // CRITICAL: demo-factory allows sh:Warning (matches backend/kinetic.py:85 allow_warnings=True)
      const shaclReport = await validateShaclTurtle({
        shapesTurtle: activeBundle.shaclTurtle,
        dataTurtle,
        failOnWarning: false,
      });

      const violations = mapShaclViolations(shaclReport);
      const evaluatedFacts = {
        asset_id: assetId,
        asset_type: String(asset.asset_type),
        blocking_urgent_orders: blockingOrders.map((o) => String(o.order_id)),
        blocking_urgent_order_count: blockingOrders.length,
        technician_id: technicianId,
        technician_certified: techCertified,
        technician_available: techAvailable,
        part_sku: partSku,
        part_compatible: partCompatible,
        current_available_stock: Number(part.stock_qty) - Number(part.reserved_qty),
        post_reserve_part_stock: postReserveStock,
        window_duration_hours: windowDurationH,
      };

      if (shaclReport.blocked) {
        await tx.rollback();
        return {
          ok: false,
          committed: false,
          blocked_by_shacl: true,
          action: 'schedule_preventive_maintenance',
          semantic_version: activeBundle.version,
          shacl_conforms: false,
          violations,
          evaluated_facts: evaluatedFacts,
        };
      }

      const beforeSnapshot = {
        asset: {
          asset_id: String(asset.asset_id),
          status: String(asset.status),
          row_version: Number(asset.row_version),
        },
        health: health
          ? {
              asset_id: String(health.asset_id),
              risk_level: String(health.risk_level),
              shock_active: Boolean(health.shock_active),
              row_version: Number(health.row_version),
            }
          : null,
        spare_part: {
          part_sku: String(part.part_sku),
          stock_qty: Number(part.stock_qty),
          reserved_qty: Number(part.reserved_qty),
          row_version: Number(part.row_version),
        },
        maintenance_window_created: null,
      };

      const partAfterRes = await tx.query<Record<string, unknown>>(
        `
        UPDATE erp.spare_parts
        SET reserved_qty = reserved_qty + $1,
            row_version = row_version + 1
        WHERE part_sku = $2
        RETURNING stock_qty, reserved_qty, row_version
        `,
        [partQty, partSku],
      );
      const partAfter = partAfterRes.rows[0];

      const assetAfterRes = await tx.query<Record<string, unknown>>(
        `
        UPDATE aas.asset_shells
        SET status = 'MAINTENANCE_SCHEDULED',
            row_version = row_version + 1
        WHERE asset_id = $1
        RETURNING status, row_version
        `,
        [assetId],
      );
      const assetAfter = assetAfterRes.rows[0];

      let healthAfter: Record<string, unknown> | null = null;
      if (health) {
        const healthAfterRes = await tx.query<Record<string, unknown>>(
          `
          UPDATE telemetry.asset_health_latest
          SET risk_level = 'MITIGATED',
              row_version = row_version + 1
          WHERE asset_id = $1
          RETURNING risk_level, shock_active, row_version
          `,
          [assetId],
        );
        healthAfter = healthAfterRes.rows[0] ?? null;
      }

      await tx.query(
        `
        INSERT INTO mes.maintenance_windows (
          work_order_id, asset_id, window_start_h, window_duration_h,
          action_type, technician_id, part_sku, part_qty,
          status, created_by_op_id, row_version
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'SCHEDULED', $9, 1)
        `,
        [
          workOrderId,
          assetId,
          windowStartH,
          windowDurationH,
          actionType,
          technicianId,
          partSku,
          partQty,
          opId,
        ],
      );

      const afterSnapshot = {
        asset: {
          asset_id: assetId,
          status: String(assetAfter.status),
          row_version: Number(assetAfter.row_version),
        },
        health: healthAfter
          ? {
              asset_id: assetId,
              risk_level: String(healthAfter.risk_level),
              shock_active: Boolean(healthAfter.shock_active),
              row_version: Number(healthAfter.row_version),
            }
          : null,
        spare_part: {
          part_sku: partSku,
          stock_qty: Number(partAfter.stock_qty),
          reserved_qty: Number(partAfter.reserved_qty),
          row_version: Number(partAfter.row_version),
        },
        maintenance_window_created: workOrderId,
      };

      const summary = `排定 ${assetId} 预防性维护单 ${workOrderId}：技师 ${String(tech.full_name)}(${technicianId})，锁定备件 ${partSku} ×${partQty}`;
      const provEntry = await appendProvRecordInTx(tx, {
        opId,
        opType: 'SCHEDULE_PREVENTIVE_MAINTENANCE',
        actor,
        targetEntity: assetId,
        status: 'committed',
        summary,
        requestPayload: {
          asset_id: assetId,
          technician_id: technicianId,
          part_sku: partSku,
          part_qty: partQty,
          window_start_h: windowStartH,
          window_duration_h: windowDurationH,
          action_type: actionType,
          actor,
        },
        beforeSnapshot,
        afterSnapshot,
        shaclConforms: true,
        shaclReportMeta: {
          semantic_version: activeBundle.version,
          violations,
          evaluated_facts: evaluatedFacts,
        },
        shaclReport,
      });

      return {
        ok: true,
        committed: true,
        blocked_by_shacl: false,
        action: 'schedule_preventive_maintenance',
        op_id: opId,
        work_order_id: workOrderId,
        summary,
        semantic_version: activeBundle.version,
        shacl_conforms: true,
        violations,
        evaluated_facts: evaluatedFacts,
        prev_hash: provEntry.prevHash,
        op_hash: provEntry.entryHash,
      };
    });
  }

  async function runRerouteOrder(body: Record<string, unknown>): Promise<KineticActionResult> {
    const orderId = String(body.order_id ?? '');
    const targetAssetId = String(body.target_asset_id ?? '');
    const actor = String(body.actor ?? 'mes-production-planner');
    const opId = `OP-${randomHex(10)}`;

    return pg.runTransaction(async (tx) => {
      const orderRes = await tx.query<Record<string, unknown>>(
        'SELECT * FROM mes.production_orders WHERE order_id = $1 FOR UPDATE',
        [orderId],
      );
      const order = orderRes.rows[0];
      if (!order) {
        await tx.rollback();
        throw makeHttpLikeError(`未找到生产订单 ${orderId}`, 400);
      }

      const targetAssetRes = await tx.query<Record<string, unknown>>(
        'SELECT * FROM aas.asset_shells WHERE asset_id = $1 FOR UPDATE',
        [targetAssetId],
      );
      const targetAsset = targetAssetRes.rows[0];
      if (!targetAsset) {
        await tx.rollback();
        throw makeHttpLikeError(`未找到目标机台 ${targetAssetId}`, 400);
      }

      const targetHealthRes = await tx.query<Record<string, unknown>>(
        'SELECT * FROM telemetry.asset_health_latest WHERE asset_id = $1 FOR UPDATE',
        [targetAssetId],
      );
      const targetHealth = targetHealthRes.rows[0] ?? null;

      const targetRul = targetHealth ? Number(targetHealth.rul_hours) : 0.0;
      const targetHealthy = targetRul >= 48.0 && String(targetAsset.status) === 'RUNNING';
      const targetBackup = Boolean(targetAsset.backup_capable);
      const sameAsset = String(order.assigned_asset_id) === targetAssetId;

      const activeBundle = catalog.getActiveBundle();
      const dataTurtle = `
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
@prefix fact: <https://vkg-demo.industrial/factory#> .

<https://vkg-demo.industrial/factory/proposed-action/${opId}>
  a fact:ProposedOrderRerouteAction ;
  fact:targetAssetHealthy "${targetHealthy ? 'true' : 'false'}"^^xsd:boolean ;
  fact:targetAssetBackupCapable "${targetBackup ? 'true' : 'false'}"^^xsd:boolean ;
  fact:sameAssetReroute "${sameAsset ? 'true' : 'false'}"^^xsd:boolean .
`;

      const shaclReport = await validateShaclTurtle({
        shapesTurtle: activeBundle.shaclTurtle,
        dataTurtle,
        failOnWarning: false,
      });

      const violations = mapShaclViolations(shaclReport);
      const evaluatedFacts = {
        order_id: orderId,
        source_asset_id: String(order.assigned_asset_id),
        target_asset_id: targetAssetId,
        target_line_id: String(targetAsset.line_id),
        target_rul_hours: targetRul,
        target_asset_healthy: targetHealthy,
        target_asset_backup_capable: targetBackup,
        same_asset_reroute: sameAsset,
      };

      if (shaclReport.blocked) {
        await tx.rollback();
        return {
          ok: false,
          committed: false,
          blocked_by_shacl: true,
          action: 'reroute_production_order',
          semantic_version: activeBundle.version,
          shacl_conforms: false,
          violations,
          evaluated_facts: evaluatedFacts,
        };
      }

      const beforeSnapshot = {
        order: {
          order_id: String(order.order_id),
          assigned_asset_id: String(order.assigned_asset_id),
          line_id: String(order.line_id),
          status: String(order.status),
          row_version: Number(order.row_version),
        },
      };

      const orderAfterRes = await tx.query<Record<string, unknown>>(
        `
        UPDATE mes.production_orders
        SET assigned_asset_id = $1,
            line_id = $2,
            status = 'REROUTED_ACTIVE',
            row_version = row_version + 1
        WHERE order_id = $3
        RETURNING assigned_asset_id, line_id, status, row_version
        `,
        [targetAssetId, String(targetAsset.line_id), orderId],
      );
      const orderAfter = orderAfterRes.rows[0];

      const afterSnapshot = {
        order: {
          order_id: orderId,
          assigned_asset_id: String(orderAfter.assigned_asset_id),
          line_id: String(orderAfter.line_id),
          status: String(orderAfter.status),
          row_version: Number(orderAfter.row_version),
        },
      };

      const summary = `将高优订单 ${orderId}（${String(order.customer_name)}）从 ${String(order.assigned_asset_id)} 改派至产线 ${String(targetAsset.line_id)} 备用机台 ${targetAssetId}`;
      const provEntry = await appendProvRecordInTx(tx, {
        opId,
        opType: 'REROUTE_PRODUCTION_ORDER',
        actor,
        targetEntity: orderId,
        status: 'committed',
        summary,
        requestPayload: {
          order_id: orderId,
          target_asset_id: targetAssetId,
          actor,
        },
        beforeSnapshot,
        afterSnapshot,
        shaclConforms: true,
        shaclReportMeta: {
          semantic_version: activeBundle.version,
          violations,
          evaluated_facts: evaluatedFacts,
        },
        shaclReport,
      });

      return {
        ok: true,
        committed: true,
        blocked_by_shacl: false,
        action: 'reroute_production_order',
        op_id: opId,
        summary,
        semantic_version: activeBundle.version,
        shacl_conforms: true,
        violations,
        evaluated_facts: evaluatedFacts,
        prev_hash: provEntry.prevHash,
        op_hash: provEntry.entryHash,
      };
    });
  }

  async function runReservePart(body: Record<string, unknown>): Promise<KineticActionResult> {
    const partSku = String(body.part_sku ?? '');
    const qty = Number(body.qty ?? 1);
    const reason = String(body.reason ?? 'PREVENTIVE_MAINTENANCE_HOLD');
    const actor = String(body.actor ?? 'erp-warehouse-lead');
    const opId = `OP-${randomHex(10)}`;

    return pg.runTransaction(async (tx) => {
      const partRes = await tx.query<Record<string, unknown>>(
        'SELECT * FROM erp.spare_parts WHERE part_sku = $1 FOR UPDATE',
        [partSku],
      );
      const part = partRes.rows[0];
      if (!part) {
        await tx.rollback();
        throw makeHttpLikeError(`未找到备件 ${partSku}`, 400);
      }

      const postReserveStock = Number(part.stock_qty) - (Number(part.reserved_qty) + qty);
      const activeBundle = catalog.getActiveBundle();

      const dataTurtle = `
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
@prefix fact: <https://vkg-demo.industrial/factory#> .

<https://vkg-demo.industrial/factory/proposed-action/${opId}>
  a fact:ProposedSparePartReserveAction ;
  fact:postReservePartStock "${postReserveStock}"^^xsd:integer ;
  fact:reserveQty "${qty}"^^xsd:integer .
`;

      const shaclReport = await validateShaclTurtle({
        shapesTurtle: activeBundle.shaclTurtle,
        dataTurtle,
        failOnWarning: false,
      });

      const violations = mapShaclViolations(shaclReport);
      const evaluatedFacts = {
        part_sku: partSku,
        stock_qty: Number(part.stock_qty),
        reserved_qty: Number(part.reserved_qty),
        requested_qty: qty,
        post_reserve_part_stock: postReserveStock,
      };

      if (shaclReport.blocked) {
        await tx.rollback();
        return {
          ok: false,
          committed: false,
          blocked_by_shacl: true,
          action: 'reserve_spare_part',
          semantic_version: activeBundle.version,
          shacl_conforms: false,
          violations,
          evaluated_facts: evaluatedFacts,
        };
      }

      const beforeSnapshot = {
        spare_part: {
          part_sku: String(part.part_sku),
          stock_qty: Number(part.stock_qty),
          reserved_qty: Number(part.reserved_qty),
          row_version: Number(part.row_version),
        },
      };

      const partAfterRes = await tx.query<Record<string, unknown>>(
        `
        UPDATE erp.spare_parts
        SET reserved_qty = reserved_qty + $1,
            row_version = row_version + 1
        WHERE part_sku = $2
        RETURNING stock_qty, reserved_qty, row_version
        `,
        [qty, partSku],
      );
      const partAfter = partAfterRes.rows[0];

      const afterSnapshot = {
        spare_part: {
          part_sku: partSku,
          stock_qty: Number(partAfter.stock_qty),
          reserved_qty: Number(partAfter.reserved_qty),
          row_version: Number(partAfter.row_version),
        },
      };

      const summary = `ERP 备件锁定：${String(part.part_name)}(${partSku}) 预留 +${qty} 件`;
      const provEntry = await appendProvRecordInTx(tx, {
        opId,
        opType: 'RESERVE_SPARE_PART',
        actor,
        targetEntity: partSku,
        status: 'committed',
        summary,
        requestPayload: {
          part_sku: partSku,
          qty,
          reason,
          actor,
        },
        beforeSnapshot,
        afterSnapshot,
        shaclConforms: true,
        shaclReportMeta: {
          semantic_version: activeBundle.version,
          violations,
          evaluated_facts: evaluatedFacts,
        },
        shaclReport,
      });

      return {
        ok: true,
        committed: true,
        blocked_by_shacl: false,
        action: 'reserve_spare_part',
        op_id: opId,
        summary,
        semantic_version: activeBundle.version,
        shacl_conforms: true,
        violations,
        evaluated_facts: evaluatedFacts,
        prev_hash: provEntry.prevHash,
        op_hash: provEntry.entryHash,
      };
    });
  }

  // ─── Public Engine Methods ──────────────────────────────────────────────────

  return {
    init,
    async close() {
      seeded = false;
      await pg.close();
    },
    getInitState: () => initState,
    subscribeInitProgress(listener: InitProgressListener) {
      listeners.add(listener);
      listener(initState);
      return () => {
        listeners.delete(listener);
      };
    },
    getPgRuntime: () => pg,
    getSemanticCatalog: () => catalog,

    async health() {
      await ensureReady();
      return {
        status: 'ok',
        runtime_mode: 'browser-static',
        postgres_ready: pg.isReady(),
        ontop_ready: true,
        ontop_detail: STATIC_QUERY_MODE_LABEL,
        semantic_version: catalog.getActiveVersion(),
        timestamp: new Date().toISOString(),
      };
    },

    async overview() {
      await ensureReady();
      return readOverviewSnapshot();
    },

    async assetTelemetry(assetId: string) {
      await ensureReady();
      const assetRes = await pg.query<Record<string, unknown>>(
        `
        SELECT a.*, h.spindle_vib_rms_mms, h.stator_temp_c, h.load_pct,
               h.health_index, h.rul_hours, h.risk_level, h.degradation_rate,
               h.shock_active, h.updated_at AS telemetry_updated_at,
               b.component_id, b.component_name, b.part_sku AS critical_part_sku,
               b.criticality AS component_criticality, b.install_hours, b.rated_life_hours
        FROM aas.asset_shells a
        JOIN telemetry.asset_health_latest h ON h.asset_id = a.asset_id
        LEFT JOIN aas.components_bom b ON b.asset_id = a.asset_id
        WHERE a.asset_id = $1
        `,
        [assetId],
      );
      const aRow = assetRes.rows[0];
      if (!aRow) {
        throw makeHttpLikeError(`Asset ${assetId} not found`, 404);
      }

      const [latestRes, seriesRes, smRes] = await Promise.all([
        pg.query<Record<string, unknown>>(
          'SELECT * FROM telemetry.asset_health_latest WHERE asset_id = $1',
          [assetId],
        ),
        pg.query<Record<string, unknown>>(
          `
          SELECT step_index, recorded_at, spindle_vib_rms_mms, stator_temp_c,
                 load_pct, health_index, rul_hours, anomaly_flag
          FROM telemetry.sensor_readings
          WHERE asset_id = $1
          ORDER BY step_index ASC
          `,
          [assetId],
        ),
        pg.query<Record<string, unknown>>(
          `
          SELECT element_id, submodel_id_short, submodel_semantic_id,
                 id_short, value_type, element_value, unit, description
          FROM aas.submodel_elements
          WHERE asset_id = $1
          ORDER BY submodel_id_short, id_short
          `,
          [assetId],
        ),
      ]);

      const series: TelemetryPoint[] = seriesRes.rows.map((r) => ({
        step_index: Number(r.step_index),
        recorded_at: toIsoString(r.recorded_at),
        spindle_vib_rms_mms: Number(r.spindle_vib_rms_mms),
        stator_temp_c: Number(r.stator_temp_c),
        load_pct: Number(r.load_pct),
        health_index: Number(r.health_index),
        rul_hours: Number(r.rul_hours),
        anomaly_flag: Boolean(r.anomaly_flag),
      }));

      const submodels: Record<string, SubmodelElementItem[]> = {};
      for (const elem of smRes.rows) {
        const key = String(elem.submodel_id_short);
        if (!submodels[key]) submodels[key] = [];
        submodels[key].push({
          element_id: String(elem.element_id),
          submodel_id_short: key,
          submodel_semantic_id: String(elem.submodel_semantic_id),
          id_short: String(elem.id_short),
          value_type: String(elem.value_type),
          element_value: String(elem.element_value),
          unit: String(elem.unit),
          description: String(elem.description),
        });
      }

      let carbon: CarbonMeter | null = null;
      const activeVersion = catalog.getActiveVersion();
      if (activeVersion === 'v1.1' && (await tableExistsInTx(pg, 'aas_ext', 'energy_carbon_meters'))) {
        const cRes = await pg.query<Record<string, unknown>>(
          'SELECT * FROM aas_ext.energy_carbon_meters WHERE asset_id = $1',
          [assetId],
        );
        const cRow = cRes.rows[0];
        if (cRow) {
          carbon = {
            meter_id: String(cRow.meter_id),
            asset_id: String(cRow.asset_id),
            meter_zone: String(cRow.meter_zone),
            live_power_kw: Number(cRow.live_power_kw),
            shift_peak_power_kw: Number(cRow.shift_peak_power_kw),
            carbon_factor_kg_per_kwh: Number(cRow.carbon_factor_kg_per_kwh),
            unit_carbon_kg_co2e: Number(cRow.unit_carbon_kg_co2e),
            measured_at: toIsoString(cRow.measured_at),
          };
          submodels.CarbonFootprintSubmodel = [
            {
              id_short: 'LivePowerKW',
              element_value: String(carbon.live_power_kw),
              unit: 'kW',
              value_type: 'Double',
              description: 'Live Metered Power (aas_ext)',
            },
            {
              id_short: 'ShiftPeakPowerKW',
              element_value: String(carbon.shift_peak_power_kw),
              unit: 'kW',
              value_type: 'Double',
              description: 'Shift Peak Power Cap <= 120 kW',
            },
            {
              id_short: 'CarbonFactor',
              element_value: String(carbon.carbon_factor_kg_per_kwh),
              unit: 'kgCO2e/kWh',
              value_type: 'Double',
              description: 'Grid Emission Factor',
            },
            {
              id_short: 'UnitCarbonIntensity',
              element_value: String(carbon.unit_carbon_kg_co2e),
              unit: 'kgCO2e/unit',
              value_type: 'Double',
              description: 'Unit Carbon Cap <= 0.85',
            },
          ];
        }
      }

      const asset: FactoryAsset = {
        asset_id: String(aRow.asset_id),
        aas_id: String(aRow.aas_id),
        id_short: String(aRow.id_short),
        global_asset_id: String(aRow.global_asset_id),
        asset_name: String(aRow.asset_name),
        asset_type: String(aRow.asset_type),
        line_id: String(aRow.line_id),
        station_code: String(aRow.station_code),
        manufacturer: String(aRow.manufacturer),
        serial_number: String(aRow.serial_number),
        rated_power_kw: Number(aRow.rated_power_kw),
        commissioned_year: Number(aRow.commissioned_year),
        backup_capable: Boolean(aRow.backup_capable),
        aas_file_name: String(aRow.aas_file_name),
        status: String(aRow.status),
        row_version: Number(aRow.row_version),
        spindle_vib_rms_mms: Number(aRow.spindle_vib_rms_mms),
        stator_temp_c: Number(aRow.stator_temp_c),
        load_pct: Number(aRow.load_pct),
        health_index: Number(aRow.health_index),
        rul_hours: Number(aRow.rul_hours),
        risk_level: String(aRow.risk_level),
        degradation_rate: Number(aRow.degradation_rate),
        shock_active: Boolean(aRow.shock_active),
        telemetry_updated_at: toIsoString(aRow.telemetry_updated_at),
        component_id: aRow.component_id ? String(aRow.component_id) : null,
        component_name: aRow.component_name ? String(aRow.component_name) : null,
        critical_part_sku: aRow.critical_part_sku ? String(aRow.critical_part_sku) : null,
        component_criticality: aRow.component_criticality
          ? String(aRow.component_criticality)
          : null,
        install_hours:
          aRow.install_hours !== null && aRow.install_hours !== undefined
            ? Number(aRow.install_hours)
            : null,
        rated_life_hours:
          aRow.rated_life_hours !== null && aRow.rated_life_hours !== undefined
            ? Number(aRow.rated_life_hours)
            : null,
      };

      return {
        asset,
        latest: latestRes.rows[0] ?? null,
        series,
        submodels,
        carbon_meter: carbon,
        semantic_version: activeVersion,
      };
    },

    async vkgPresets() {
      await ensureReady();
      return {
        active_version: catalog.getActiveVersion(),
        presets: FACTORY_PRESETS.map((p) => ({ ...p, schemas: [...p.schemas] })),
      };
    },

    async runVkgQuery(sparql: string): Promise<VkgQueryResult> {
      await ensureReady();
      const queryId = resolvePresetQueryId(sparql);
      if (!queryId) {
        throw makeHttpLikeError(
          '当前为纯前端零后端静态模式（预编译改写 + 本地多 Schema 实时查询 PGlite WASM），仅支持运行 5 条预置 Ontop SPARQL 查询；自由编辑自定义 SPARQL 仅限 HTTP 后端模式（VITE_RUNTIME_MODE=http）。',
          400,
        );
      }

      try {
        const res = await catalog.executePresetQuery<Record<string, string | null>>(pg, queryId);
        const schemas = extractSchemasFromSql(res.executedSql);
        const hitAssets = extractHitAssets(res.rows);
        const iqPlan = COMPILED_IQ_PLANS[res.semanticVersion]?.[queryId];

        return {
          semantic_version: res.semanticVersion,
          sparql: res.sparql,
          rewritten_sql: res.ontopSql,
          ...(iqPlan ? { ontop_iq_plan: iqPlan } : {}),
          columns: res.columns,
          rows: res.rows,
          row_count: res.rowCount,
          reformulate_ms: 0,
          sparql_ms: res.durationMs,
          elapsed_ms: res.durationMs,
          involved_schemas: schemas,
          hit_assets: hitAssets,
          query_mode_label: STATIC_QUERY_MODE_LABEL,
        };
      } catch (err) {
        if (err instanceof SemanticCatalogError && err.code === 'QUERY_NOT_IN_VERSION') {
          throw makeHttpLikeError(
            `当前本体版本为 ${err.activeVersion}，查询 ${queryId} 需要先在「动态扩展」热切上线 v1.1 碳足迹子模型。`,
            400,
          );
        }
        throw err;
      }
    },

    async injectShock(assetId = 'CNC-02') {
      await ensureReady();
      const shockSteps: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
        [48, 5.8, 76.4, 84.0, 46.2, 34.0],
        [49, 7.6, 86.8, 86.5, 31.5, 22.0],
        [50, 9.4, 96.2, 88.0, 18.4, 14.5],
      ];
      const now = Date.now();

      return pg.runTransaction(async (tx) => {
        const existsRes = await tx.query<{ asset_id: string }>(
          'SELECT asset_id FROM aas.asset_shells WHERE asset_id = $1 FOR UPDATE',
          [assetId],
        );
        if (existsRes.rows.length === 0) {
          await tx.rollback();
          throw makeHttpLikeError(`Unknown asset_id: ${assetId}`, 404);
        }

        await tx.query(
          'DELETE FROM telemetry.sensor_readings WHERE asset_id = $1 AND step_index >= 48',
          [assetId],
        );

        for (const [idx, vib, temp, load, health, rul] of shockSteps) {
          const tsIso = new Date(now - (50 - idx) * 20 * 60 * 1000).toISOString();
          await tx.query(
            `
            INSERT INTO telemetry.sensor_readings (
              asset_id, recorded_at, step_index, spindle_vib_rms_mms,
              stator_temp_c, load_pct, health_index, rul_hours, anomaly_flag
            ) VALUES ($1, $2::timestamptz, $3, $4, $5, $6, $7, $8, TRUE)
            `,
            [assetId, tsIso, idx, vib, temp, load, health, rul],
          );
        }

        const [, vib, temp, load, health, rul] = shockSteps[shockSteps.length - 1];
        const nowIso = new Date(now).toISOString();
        await tx.query(
          `
          UPDATE telemetry.asset_health_latest
          SET updated_at = $1::timestamptz,
              spindle_vib_rms_mms = $2,
              stator_temp_c = $3,
              load_pct = $4,
              health_index = $5,
              rul_hours = $6,
              risk_level = 'CRITICAL',
              degradation_rate = 4.6,
              shock_active = TRUE,
              row_version = row_version + 1
          WHERE asset_id = $7
          `,
          [nowIso, vib, temp, load, health, rul, assetId],
        );

        await tx.query(
          `
          UPDATE aas.asset_shells
          SET status = 'DEGRADED_CRITICAL',
              row_version = row_version + 1
          WHERE asset_id = $1
          `,
          [assetId],
        );

        for (const [idShort, val] of [
          ['CurrentHealthIndex', String(health)],
          ['EstimatedRULHours', String(rul)],
          ['VibrationRMS_mms', String(vib)],
          ['StatorTempC', String(temp)],
        ] as const) {
          await tx.query(
            `
            UPDATE aas.submodel_elements
            SET element_value = $1
            WHERE asset_id = $2 AND submodel_id_short = 'OperationalData' AND id_short = $3
            `,
            [val, assetId, idShort],
          );
        }

        return {
          asset_id: assetId,
          rul_hours: rul,
          spindle_vib_rms_mms: vib,
          stator_temp_c: temp,
          health_index: health,
          risk_level: 'CRITICAL',
          shock_active: true,
          threatened_order: 'ORD-2026-8801',
        };
      });
    },

    async resetScenario() {
      await ensureReady();
      const summary = await pg.runTransaction(async (tx) => {
        const res = await seedBusinessTablesInTx(tx, {
          preserveAudit: false,
          dropExtensionTable: true,
          resetVersionToV10: true,
        });
        catalog.switchVersion('v1.0');
        return res;
      });
      return { ok: true, summary };
    },

    async demoReset(targetVersion?: string): Promise<DemoResetResponse> {
      await ensureReady();
      if (targetVersion !== undefined && !ALLOWED_VERSIONS.has(targetVersion)) {
        throw makeHttpLikeError(`非法目标语义版本 ${targetVersion}，仅允许 v1.0 / v1.1`, 400);
      }

      const t0 = nowMs();
      return pg.runExclusive(async () => {
        const previousVersion = catalog.getActiveVersion();
        const effectiveTarget = targetVersion ?? previousVersion;
        const resetToV10 = effectiveTarget === 'v1.0';
        const switchedVersion = previousVersion !== effectiveTarget;

        const summary = await pg.runTransaction(
          async (tx) => {
            const seedSummary = await seedBusinessTablesInTx(tx, {
              preserveAudit: true,
              dropExtensionTable: resetToV10,
              resetVersionToV10: resetToV10,
            });

            if (switchedVersion) {
              catalog.switchVersion(effectiveTarget);
            }

            const opId = `RST-${randomHex(10)}`;
            await appendProvRecordInTx(tx, {
              opId,
              opType: 'DEMO_RESET',
              actor: 'demo-orchestrator',
              targetEntity: `semantic:${effectiveTarget}`,
              status: 'reset',
              summary: `保留审计链复位业务状态至 ${effectiveTarget} 基线（原版本 ${previousVersion}，PROV-O 链只增不减）`,
              requestPayload: {
                target_version: effectiveTarget,
                previous_version: previousVersion,
              },
              beforeSnapshot: { semantic_version: previousVersion },
              afterSnapshot: {
                semantic_version: effectiveTarget,
                business_baseline_restored: true,
                audit_preserved: true,
              },
              shaclConforms: true,
              shaclReportMeta: { reset_preserved_audit: true },
              semanticVersion: effectiveTarget,
            });

            return seedSummary;
          },
          { useLock: false },
        );

        const [overview, auditChain] = await Promise.all([
          readOverviewSnapshot(),
          verifyAuditChainInternal(),
        ]);

        const elapsedMs = Math.max(0.1, Math.round((nowMs() - t0) * 10) / 10);
        return {
          ok: true,
          switched_version: switchedVersion,
          active_version: catalog.getActiveVersion(),
          elapsed_ms: elapsedMs,
          ontop_ready: true,
          ontop_detail: STATIC_QUERY_MODE_LABEL,
          summary,
          overview,
          audit_chain: auditChain,
        };
      });
    },

    async runKineticAction(endpoint, body) {
      await ensureReady();
      if (endpoint === 'schedule-maintenance') {
        return runScheduleMaintenance(body);
      }
      if (endpoint === 'reroute-order') {
        return runRerouteOrder(body);
      }
      if (endpoint === 'reserve-part') {
        return runReservePart(body);
      }
      throw makeHttpLikeError(`Unsupported kinetic action endpoint: ${String(endpoint)}`, 400);
    },

    async auditOperations(limit = 50) {
      await ensureReady();
      const [operations, chain] = await Promise.all([
        listAuditOperationsInternal(limit),
        verifyAuditChainInternal(),
      ]);
      return { operations, chain };
    },

    async verifyAuditChain() {
      await ensureReady();
      return verifyAuditChainInternal();
    },

    async rollbackOperation(opId: string, actor = 'plant-ops-director') {
      await ensureReady();
      const rollbackOpId = `RBK-${randomHex(10)}`;

      return pg.runTransaction(async (tx) => {
        const opRes = await tx.query<RawProvRow>(
          'SELECT * FROM audit.prov_operations WHERE op_id = $1 FOR UPDATE',
          [opId],
        );
        const opRow = opRes.rows[0];
        if (!opRow) {
          await tx.rollback();
          throw makeHttpLikeError(`未找到审计操作记录 ${opId}`, 409);
        }
        if (opRow.rolled_back) {
          await tx.rollback();
          throw makeHttpLikeError(`操作 ${opId} 已被撤回，不可重复撤回`, 409);
        }
        if (!ROLLBACKABLE_OP_TYPES.has(String(opRow.op_type))) {
          await tx.rollback();
          throw makeHttpLikeError(`操作类型 ${String(opRow.op_type)} 为不可逆溯源节点，不可撤回`, 409);
        }

        const beforeSnap = JSON.parse(opRow.before_snapshot_json) as Record<string, any>;
        const afterSnap = JSON.parse(opRow.after_snapshot_json) as Record<string, any>;
        const allAuditRes = await tx.query<{
          op_id: string;
          seq_no: number | string;
          op_type: string;
          after_snapshot_json: string;
          shacl_conforms: boolean;
          rolled_back: boolean;
        }>(
          `SELECT op_id, seq_no, op_type, after_snapshot_json, shacl_conforms, rolled_back
           FROM audit.prov_operations
           ORDER BY seq_no ASC`,
        );
        let lastResetSeq = 0;
        for (const r of allAuditRes.rows) {
          const seq = Number(r.seq_no);
          if (String(r.op_type) === 'DEMO_RESET' && seq > lastResetSeq) {
            lastResetSeq = seq;
          }
        }
        const origSeq = Number(opRow.seq_no);
        if (origSeq <= lastResetSeq) {
          await tx.rollback();
          throw makeHttpLikeError(
            `操作 ${opId} 发生在上一次演练复位之前，已被归档，无法直接撤回`,
            409,
          );
        }
        const origKeys = collectFactoryEntityKeys(afterSnap);
        for (const r of allAuditRes.rows) {
          const seq = Number(r.seq_no);
          if (
            seq > origSeq &&
            seq > lastResetSeq &&
            ROLLBACKABLE_OP_TYPES.has(String(r.op_type)) &&
            Boolean(r.shacl_conforms) &&
            !Boolean(r.rolled_back)
          ) {
            const otherAfter = JSON.parse(r.after_snapshot_json) as Record<string, any>;
            const otherKeys = collectFactoryEntityKeys(otherAfter);
            for (const k of origKeys) {
              if (otherKeys.has(k)) {
                await tx.rollback();
                throw makeHttpLikeError(
                  `行版本冲突：存在更新的未撤回操作 ${r.op_id} 修改了 ${k}，请先按倒序撤回`,
                  409,
                );
              }
            }
          }
        }
        const hasNewerRollback = allAuditRes.rows.some(
          (r) =>
            Number(r.seq_no) > origSeq &&
            Number(r.seq_no) > lastResetSeq &&
            String(r.op_type) === 'ROLLBACK',
        );

        const restoredState: Record<string, unknown> = {};

        if (afterSnap.order) {
          const oAfter = afterSnap.order;
          const oBefore = beforeSnap.order;
          const curRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM mes.production_orders WHERE order_id = $1 FOR UPDATE',
            [oAfter.order_id],
          );
          const current = curRes.rows[0];
          const exactRv = current && Number(current.row_version) === Number(oAfter.row_version);
          const chainedOk = Boolean(
            current &&
              hasNewerRollback &&
              String(current.assigned_asset_id) === String(oAfter.assigned_asset_id) &&
              String(current.line_id) === String(oAfter.line_id) &&
              String(current.status) === String(oAfter.status),
          );
          if (!exactRv && !chainedOk) {
            await tx.rollback();
            throw makeHttpLikeError(
              `订单 ${oAfter.order_id} 行版本冲突（期望 v${oAfter.row_version}，当前 v${current ? current.row_version : 'N/A'}），请先撤回后续依赖操作`,
              409,
            );
          }
          const upd = await tx.query<Record<string, unknown>>(
            `
            UPDATE mes.production_orders
            SET assigned_asset_id = $1,
                line_id = $2,
                status = $3,
                row_version = row_version + 1
            WHERE order_id = $4
            RETURNING assigned_asset_id, line_id, status, row_version
            `,
            [oBefore.assigned_asset_id, oBefore.line_id, oBefore.status, oBefore.order_id],
          );
          restoredState.order = upd.rows[0];
        }

        if (afterSnap.spare_part) {
          const pAfter = afterSnap.spare_part;
          const pBefore = beforeSnap.spare_part;
          const curRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM erp.spare_parts WHERE part_sku = $1 FOR UPDATE',
            [pAfter.part_sku],
          );
          const current = curRes.rows[0];
          const exactRv = current && Number(current.row_version) === Number(pAfter.row_version);
          const chainedOk = Boolean(
            current &&
              hasNewerRollback &&
              Number(current.stock_qty) === Number(pAfter.stock_qty) &&
              Number(current.reserved_qty) === Number(pAfter.reserved_qty),
          );
          if (!exactRv && !chainedOk) {
            await tx.rollback();
            throw makeHttpLikeError(
              `备件 ${pAfter.part_sku} 行版本冲突（期望 v${pAfter.row_version}，当前 v${current ? current.row_version : 'N/A'}），请按倒序撤回`,
              409,
            );
          }
          const upd = await tx.query<Record<string, unknown>>(
            `
            UPDATE erp.spare_parts
            SET stock_qty = $1,
                reserved_qty = $2,
                row_version = row_version + 1
            WHERE part_sku = $3
            RETURNING part_sku, stock_qty, reserved_qty, row_version
            `,
            [pBefore.stock_qty, pBefore.reserved_qty, pBefore.part_sku],
          );
          restoredState.spare_part = upd.rows[0];
        }

        if (afterSnap.asset) {
          const aAfter = afterSnap.asset;
          const aBefore = beforeSnap.asset;
          const curRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM aas.asset_shells WHERE asset_id = $1 FOR UPDATE',
            [aAfter.asset_id],
          );
          const current = curRes.rows[0];
          const exactRv = current && Number(current.row_version) === Number(aAfter.row_version);
          const chainedOk = Boolean(
            current && hasNewerRollback && String(current.status) === String(aAfter.status),
          );
          if (!exactRv && !chainedOk) {
            await tx.rollback();
            throw makeHttpLikeError(
              `设备 ${aAfter.asset_id} 行版本冲突（期望 v${aAfter.row_version}，当前 v${current ? current.row_version : 'N/A'}）`,
              409,
            );
          }
          const upd = await tx.query<Record<string, unknown>>(
            `
            UPDATE aas.asset_shells
            SET status = $1,
                row_version = row_version + 1
            WHERE asset_id = $2
            RETURNING asset_id, status, row_version
            `,
            [aBefore.status, aBefore.asset_id],
          );
          restoredState.asset = upd.rows[0];
        }

        if (afterSnap.health) {
          const hAfter = afterSnap.health;
          const hBefore = beforeSnap.health;
          const curRes = await tx.query<Record<string, unknown>>(
            'SELECT * FROM telemetry.asset_health_latest WHERE asset_id = $1 FOR UPDATE',
            [hAfter.asset_id],
          );
          const current = curRes.rows[0];
          const exactRv = current && Number(current.row_version) === Number(hAfter.row_version);
          const chainedOk = Boolean(
            current &&
              hasNewerRollback &&
              String(current.risk_level) === String(hAfter.risk_level) &&
              Boolean(current.shock_active) === Boolean(hAfter.shock_active),
          );
          if (!exactRv && !chainedOk) {
            await tx.rollback();
            throw makeHttpLikeError(
              `遥测状态 ${hAfter.asset_id} 行版本冲突（期望 v${hAfter.row_version}，当前 v${current ? current.row_version : 'N/A'}）`,
              409,
            );
          }
          const upd = await tx.query<Record<string, unknown>>(
            `
            UPDATE telemetry.asset_health_latest
            SET risk_level = $1,
                shock_active = $2,
                row_version = row_version + 1
            WHERE asset_id = $3
            RETURNING asset_id, risk_level, shock_active, row_version
            `,
            [hBefore.risk_level, hBefore.shock_active, hBefore.asset_id],
          );
          restoredState.health = upd.rows[0];
        }

        const woId = afterSnap.maintenance_window_created;
        if (woId) {
          await tx.query('DELETE FROM mes.maintenance_windows WHERE work_order_id = $1', [woId]);
          restoredState.deleted_work_order_id = woId;
        }

        await tx.query('UPDATE audit.prov_operations SET rolled_back = TRUE WHERE op_id = $1', [
          opId,
        ]);

        const summary = `按行版本校验撤回操作 ${opId}（原类型：${String(opRow.op_type)}），状态已无损恢复`;
        const provEntry = await appendProvRecordInTx(tx, {
          opId: rollbackOpId,
          opType: 'ROLLBACK',
          actor,
          targetEntity: String(opRow.target_entity),
          status: 'rolled_back',
          summary,
          requestPayload: { rollback_of_op_id: opId, actor },
          beforeSnapshot: afterSnap,
          afterSnapshot: restoredState,
          shaclConforms: true,
          shaclReportMeta: { rollback_verified: true, target_op_id: opId },
          rollbackOfOpId: opId,
        });

        return {
          ok: true,
          rolled_back_op_id: opId,
          rollback_op_id: rollbackOpId,
          summary,
          restored_state: restoredState,
          prev_hash: provEntry.prevHash,
          op_hash: provEntry.entryHash,
        };
      });
    },

    // ─── Online Schema Evolution (v1.0 <-> v1.1) ─────────────────────────────

    async injectCarbonSource() {
      await ensureReady();
      const nowIso = new Date().toISOString();

      await pg.runTransaction(async (tx) => {
        await tx.query(`
          CREATE TABLE IF NOT EXISTS aas_ext.energy_carbon_meters (
            meter_id                 TEXT PRIMARY KEY,
            asset_id                 TEXT NOT NULL REFERENCES aas.asset_shells(asset_id) ON DELETE CASCADE,
            meter_zone               TEXT NOT NULL,
            live_power_kw            DOUBLE PRECISION NOT NULL,
            shift_peak_power_kw      DOUBLE PRECISION NOT NULL,
            carbon_factor_kg_per_kwh DOUBLE PRECISION NOT NULL,
            unit_carbon_kg_co2e      DOUBLE PRECISION NOT NULL,
            measured_at              TIMESTAMPTZ NOT NULL
          )
        `);

        for (const m of ENERGY_CARBON_SEED_ROWS) {
          await tx.query(
            `
            INSERT INTO aas_ext.energy_carbon_meters (
              meter_id, asset_id, meter_zone, live_power_kw,
              shift_peak_power_kw, carbon_factor_kg_per_kwh,
              unit_carbon_kg_co2e, measured_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz)
            ON CONFLICT (meter_id) DO UPDATE SET
              live_power_kw = EXCLUDED.live_power_kw,
              shift_peak_power_kw = EXCLUDED.shift_peak_power_kw,
              carbon_factor_kg_per_kwh = EXCLUDED.carbon_factor_kg_per_kwh,
              unit_carbon_kg_co2e = EXCLUDED.unit_carbon_kg_co2e,
              measured_at = EXCLUDED.measured_at
            `,
            [
              m.meter_id,
              m.asset_id,
              m.meter_zone,
              m.live_power_kw,
              m.shift_peak_power_kw,
              m.carbon_factor_kg_per_kwh,
              m.unit_carbon_kg_co2e,
              nowIso,
            ],
          );
        }
      });

      return {
        ok: true,
        schema: 'aas_ext',
        table: 'energy_carbon_meters',
        rows_upserted: ENERGY_CARBON_SEED_ROWS.length,
        granted_to: 'browser-pglite',
      };
    },

    async discoverV11() {
      await ensureReady();
      const introspection = await pg.introspectSchema('aas_ext');
      const table = introspection.tables.find((t) => t.name === 'energy_carbon_meters');
      if (!table || table.columns.length === 0) {
        throw makeHttpLikeError(
          '未在 information_schema 中发现新表 aas_ext.energy_carbon_meters，请先执行「接入新数据源」。',
          400,
        );
      }

      const requiredCols = [
        'meter_id',
        'asset_id',
        'meter_zone',
        'live_power_kw',
        'shift_peak_power_kw',
        'carbon_factor_kg_per_kwh',
        'unit_carbon_kg_co2e',
        'measured_at',
      ];
      const presentSet = new Set(table.columns.map((c) => c.name));
      const missing = requiredCols.filter((c) => !presentSet.has(c));
      if (missing.length > 0) {
        throw makeHttpLikeError(`新表缺少必需字段: ${missing.join(', ')}`, 400);
      }

      const ctx: Record<string, string> = {
        schema_name: 'aas_ext',
        table_name: 'energy_carbon_meters',
        columns_summary: table.columns.map((c) => `${c.name}:${c.dataType}`).join(', '),
        pk_col: table.primaryKeyColumns[0] ?? 'meter_id',
        asset_col: 'asset_id',
        zone_col: 'meter_zone',
        live_power_col: 'live_power_kw',
        peak_power_col: 'shift_peak_power_kw',
        carbon_factor_col: 'carbon_factor_kg_per_kwh',
        unit_carbon_col: 'unit_carbon_kg_co2e',
        ts_col: 'measured_at',
      };

      const ontV10 = RAW_SEMANTIC_FILES.v10.ontology;
      const mapV10 = RAW_SEMANTIC_FILES.v10.mapping;
      const shpV10 = RAW_SEMANTIC_FILES.v10.shapes;

      const ontPatch = renderTemplate(RAW_SEMANTIC_FILES.templates.ontologyPatch, ctx);
      const mapPatch = renderTemplate(RAW_SEMANTIC_FILES.templates.mappingPatch, ctx);
      const shpPatch = renderTemplate(RAW_SEMANTIC_FILES.templates.shapesPatch, ctx);

      const ontCandidate = `${ontV10
        .replace('ontology/v1.0', 'ontology/v1.1')
        .replace('owl:versionInfo "v1.0"', 'owl:versionInfo "v1.1"')
        .replace('Subset) v1.0', 'Subset + ESG CarbonFootprint) v1.1')}\n\n${ontPatch}`;
      const mapCandidate = `${mapV10}\n\n${mapPatch}`;
      const shpCandidate = `@prefix aas:  <https://admin-shell.io/aas/3/0/> .\n${shpV10}\n\n${shpPatch}`;

      const ontHash = sha256Hex(ontCandidate);
      const mapHash = sha256Hex(mapCandidate);
      const shpHash = sha256Hex(shpCandidate);

      await pg.runTransaction(async (tx) => {
        await tx.query(
          `
          INSERT INTO audit.semantic_versions (
            version_id, status, ontology_hash, mapping_hash, shapes_hash, description
          ) VALUES ('v1.1', 'CANDIDATE', $1, $2, $3, $4)
          ON CONFLICT (version_id) DO UPDATE SET
            status = CASE WHEN audit.semantic_versions.status = 'ACTIVE' THEN 'ACTIVE' ELSE 'CANDIDATE' END,
            ontology_hash = EXCLUDED.ontology_hash,
            mapping_hash = EXCLUDED.mapping_hash,
            shapes_hash = EXCLUDED.shapes_hash,
            description = EXCLUDED.description
          `,
          [
            ontHash,
            mapHash,
            shpHash,
            'Discovered aas_ext.energy_carbon_meters -> aas:CarbonFootprintSubmodel + ESG SHACL caps',
          ],
        );
      });

      const discoveredColumns = table.columns.map((c) => ({
        table_schema: table.schema,
        table_name: table.name,
        column_name: c.name,
        data_type: c.dataType,
        is_nullable: c.nullable ? 'YES' : 'NO',
        ordinal_position: c.ordinalPosition,
      }));

      return {
        ok: true,
        candidate_version: 'v1.1',
        discovered_table: 'aas_ext.energy_carbon_meters',
        discovered_columns: discoveredColumns,
        discovered_foreign_keys: table.foreignKeys,
        candidate_dir: 'semantic/v1.1 (browser-catalog)',
        hashes: {
          ontology: ontHash.slice(0, 16),
          mapping: mapHash.slice(0, 16),
          shapes: shpHash.slice(0, 16),
        },
        diffs: {
          'ontology.ttl': buildUnifiedDiff(
            ontV10,
            ontCandidate,
            'semantic/v1.0/ontology.ttl',
            'semantic/v1.1/ontology.ttl',
          ),
          'mapping.ttl': buildUnifiedDiff(
            mapV10,
            mapCandidate,
            'semantic/v1.0/mapping.ttl',
            'semantic/v1.1/mapping.ttl',
          ),
          'shapes.ttl': buildUnifiedDiff(
            shpV10,
            shpCandidate,
            'semantic/v1.0/shapes.ttl',
            'semantic/v1.1/shapes.ttl',
          ),
        },
      };
    },

    async validateV11(): Promise<ValidationResult> {
      await ensureReady();
      const v11Bundle = catalog.getBundle('v1.1');
      if (!v11Bundle) {
        throw makeHttpLikeError('未找到 v1.1 预编译语义包。', 400);
      }

      const tableReady = await tableExistsInTx(pg, 'aas_ext', 'energy_carbon_meters');
      if (!tableReady) {
        throw makeHttpLikeError('请先接入 aas_ext.energy_carbon_meters 数据表。', 400);
      }

      // Gate 1: Verify precompiled Ontop v5.5.0 SHA-256 digests + live PGlite dry-run against aas_ext
      const digestMatch =
        v11Bundle.ontologySha256 === EXPECTED_CAPTURED_DIGESTS.v11.ontologySha256 &&
        v11Bundle.mappingSha256 === EXPECTED_CAPTURED_DIGESTS.v11.mappingSha256;

      let dryRunCount = 0;
      let dryRunError: string | null = null;
      try {
        const q5 = v11Bundle.queries.q5_v11_carbon_footprint;
        const res = await pg.query(q5.executedSql);
        dryRunCount = res.rows.length;
      } catch (err) {
        dryRunError = err instanceof Error ? err.message : String(err);
      }
      const ontopOk = digestMatch && dryRunError === null && dryRunCount > 0;

      // Gate 2: Real in-browser W3C SHACL dual self-test (compliant vs over-cap ESG samples)
      const positiveTurtle = `
@prefix aas:  <https://admin-shell.io/aas/3/0/> .
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
@prefix fact: <https://vkg-demo.industrial/factory#> .

<https://vkg-demo.industrial/factory/carbon-submodel/SAMPLE-OK>
  a aas:CarbonFootprintSubmodel ;
  fact:shiftPeakPowerKw "96.0"^^xsd:double ;
  fact:unitCarbonKgCo2e "0.64"^^xsd:double .
`;

      const negativeTurtle = `
@prefix aas:  <https://admin-shell.io/aas/3/0/> .
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
@prefix fact: <https://vkg-demo.industrial/factory#> .

<https://vkg-demo.industrial/factory/carbon-submodel/SAMPLE-OVER-CAP>
  a aas:CarbonFootprintSubmodel ;
  fact:shiftPeakPowerKw "142.5"^^xsd:double ;
  fact:unitCarbonKgCo2e "1.12"^^xsd:double .
`;

      const selfTest = await runShaclSelfTest({
        shapesTurtle: v11Bundle.shaclTurtle,
        positiveTurtle,
        negativeTurtle,
        failOnWarning: false,
      });

      const overcapViolations = selfTest.negativeReport.results.map((r) => r.message);
      const shaclOk = selfTest.passed && overcapViolations.length >= 2;
      const allPassed = ontopOk && shaclOk;

      if (allPassed) {
        await pg.runTransaction(async (tx) => {
          await tx.query(`
            UPDATE audit.semantic_versions
            SET status = CASE WHEN status = 'ACTIVE' THEN 'ACTIVE' ELSE 'VALIDATED' END
            WHERE version_id = 'v1.1'
          `);
        });
      }

      return {
        ok: allPassed,
        candidate_version: 'v1.1',
        ontop_validate: {
          passed: ontopOk,
          returncode: ontopOk ? 0 : 1,
          output: ontopOk
            ? `${ONTOP_V11_VALIDATE_OUTPUT} Live PGlite dry-run hit ${dryRunCount} meter rows.`
            : `Validation failed: ${dryRunError ?? 'SHA-256 digest mismatch'}`,
        },
        pyshacl_validate: {
          passed: shaclOk,
          compliant_sample_conforms: selfTest.positivePassed,
          overcap_sample_blocked: selfTest.negativeCaught,
          overcap_violations: overcapViolations,
        },
      };
    },

    async applyEvolution(version = 'v1.1'): Promise<EvolutionSwitchResponse> {
      await ensureReady();
      if (!ALLOWED_VERSIONS.has(version)) {
        throw makeHttpLikeError(`非法语义版本 ${version}，仅允许 v1.0 / v1.1`, 400);
      }

      const t0 = nowMs();
      await pg.runTransaction(async (tx) => {
        if (version === 'v1.1') {
          const tableReady = await tableExistsInTx(tx, 'aas_ext', 'energy_carbon_meters');
          if (!tableReady) {
            await tx.rollback();
            throw makeHttpLikeError('请先接入 aas_ext.energy_carbon_meters 数据表。', 400);
          }
          await tx.query(
            `
            INSERT INTO audit.semantic_versions (
              version_id, status, ontology_hash, mapping_hash, shapes_hash, description, activated_at
            ) VALUES ('v1.1', 'ACTIVE', $1, $2, $3, $4, NOW())
            ON CONFLICT (version_id) DO UPDATE SET
              status = 'ACTIVE',
              ontology_hash = EXCLUDED.ontology_hash,
              mapping_hash = EXCLUDED.mapping_hash,
              shapes_hash = EXCLUDED.shapes_hash,
              activated_at = NOW()
            `,
            [
              SEMANTIC_DIGESTS.v11.ontologySha256,
              SEMANTIC_DIGESTS.v11.mappingSha256,
              SEMANTIC_DIGESTS.v11.shapesSha256,
              'Discovered aas_ext.energy_carbon_meters -> aas:CarbonFootprintSubmodel + ESG SHACL caps',
            ],
          );
          await tx.query("UPDATE audit.semantic_versions SET status = 'ARCHIVED' WHERE version_id = 'v1.0'");
        } else {
          await tx.query(
            "UPDATE audit.semantic_versions SET status = 'ACTIVE', activated_at = NOW() WHERE version_id = 'v1.0'",
          );
          await tx.query(
            "UPDATE audit.semantic_versions SET status = 'VALIDATED' WHERE version_id = 'v1.1'",
          );
        }

        const prevVersion = catalog.getActiveVersion();
        catalog.switchVersion(version);

        const opId = `EVO-${randomHex(10)}`;
        await appendProvRecordInTx(tx, {
          opId,
          opType: 'EVOLVE_SEMANTIC_VERSION',
          actor: 'ontology-architect',
          targetEntity: `semantic:${version}`,
          status: 'evolved',
          summary: `动态本体热演化切换：${prevVersion} → ${version}（PGlite 业务库零中断，${version === 'v1.1' ? '启用 aas_ext.energy_carbon_meters 碳足迹子模型' : '恢复 v1.0 基线'}）`,
          requestPayload: { from_version: prevVersion, to_version: version, action: 'evolve-apply' },
          beforeSnapshot: { active_version: prevVersion },
          afterSnapshot: { active_version: version },
          shaclConforms: true,
          shaclReportMeta: { evolution_switch: true, to_version: version },
          semanticVersion: version,
        });
      });

      const elapsedMs = Math.max(0.1, Math.round((nowMs() - t0) * 10) / 10);
      return {
        ok: true,
        action: 'evolve-apply',
        active_version: catalog.getActiveVersion(),
        elapsed_ms: elapsedMs,
        elapsed_s: Math.round((elapsedMs / 1000) * 1000) / 1000,
        cli_output: `Atomic in-browser SemanticCatalog hot-switch to ${version} completed in ${elapsedMs.toFixed(1)}ms.`,
      };
    },

    async rollbackEvolution(version = 'v1.0'): Promise<EvolutionSwitchResponse> {
      await ensureReady();
      if (!ALLOWED_VERSIONS.has(version)) {
        throw makeHttpLikeError(`非法语义版本 ${version}，仅允许 v1.0 / v1.1`, 400);
      }

      const t0 = nowMs();
      await pg.runTransaction(async (tx) => {
        const prevVersion = catalog.getActiveVersion();
        await tx.query(
          "UPDATE audit.semantic_versions SET status = 'ACTIVE', activated_at = NOW() WHERE version_id = 'v1.0'",
        );
        await tx.query(
          "UPDATE audit.semantic_versions SET status = 'VALIDATED' WHERE version_id = 'v1.1'",
        );

        catalog.switchVersion(version);

        const opId = `EVO-${randomHex(10)}`;
        await appendProvRecordInTx(tx, {
          opId,
          opType: 'EVOLVE_SEMANTIC_VERSION',
          actor: 'ontology-architect',
          targetEntity: `semantic:${version}`,
          status: 'evolved',
          summary: `动态本体无损回滚：${prevVersion} → ${version}（原业务库全程零中断）`,
          requestPayload: { from_version: prevVersion, to_version: version, action: 'evolve-rollback' },
          beforeSnapshot: { active_version: prevVersion },
          afterSnapshot: { active_version: version },
          shaclConforms: true,
          shaclReportMeta: { evolution_rollback: true, to_version: version },
          semanticVersion: version,
        });
      });

      const elapsedMs = Math.max(0.1, Math.round((nowMs() - t0) * 10) / 10);
      return {
        ok: true,
        action: 'evolve-rollback',
        active_version: catalog.getActiveVersion(),
        elapsed_ms: elapsedMs,
        elapsed_s: Math.round((elapsedMs / 1000) * 1000) / 1000,
        cli_output: `Atomic in-browser SemanticCatalog rollback to ${version} completed in ${elapsedMs.toFixed(1)}ms.`,
      };
    },
  };
}
