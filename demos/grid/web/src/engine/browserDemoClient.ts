/**
 * Browser-Native Zero-Backend Implementation of `DemoApiClient` for `demo-grid`.
 *
 * Orchestrates:
 * - In-browser PostgreSQL (`PGlite` via `../runtime/pgRuntime.ts`) with full `pms`/`scada`/`erp`/`audit`/`der` schemas
 * - IEEE 33-bus polar AC Newton-Raphson power flow solver (`./gridPowerFlow.ts`)
 * - Authentic Ontop 5.5.0 precompiled SQL catalog (`../runtime/semanticCatalog.ts` + `./compiledQueries.ts`)
 * - Real W3C SHACL in-transaction guardrail validation (`../runtime/shaclRuntime.ts`, `failOnWarning: true`)
 *   against raw repository `demos/grid/semantic/{v1.0,v1.1}/shapes.ttl`
 * - Deterministic SHA-256 PROV-O hash chain (`../runtime/provChain.ts`, `@noble/hashes` — safe on plain HTTP LAN IPs)
 */

import v10MappingTtl from '../../../semantic/v1.0/mapping.ttl?raw';
import v10OntologyTtl from '../../../semantic/v1.0/ontology.ttl?raw';
import v10ShapesTtl from '../../../semantic/v1.0/shapes.ttl?raw';
import v11MappingTtl from '../../../semantic/v1.1/mapping.ttl?raw';
import v11OntologyTtl from '../../../semantic/v1.1/ontology.ttl?raw';
import v11ShapesTtl from '../../../semantic/v1.1/shapes.ttl?raw';
import {
  GENESIS_HASH,
  type PgRuntime,
  type PgTransaction,
  type ProvAuditEntry,
  type ProvAuditStatus,
  type ShaclReport as RuntimeShaclReport,
  type SemanticCatalog,
  type SemanticVersionBundle,
  buildProvEntry,
  canonicalizeJson,
  createPgRuntime,
  createSemanticCatalog,
  runShaclSelfTest,
  sha256Hex,
  validateShaclTurtle,
  verifyProvChain,
} from 'vkg-browser-runtime';
import type {
  ActionResult,
  AuditChainStatus,
  AuditResponse,
  BusData,
  CrewData,
  DemoResetResponse,
  EvolutionStatus,
  GridEventData,
  GridSnapshot,
  LineData,
  PresetQuery,
  ProvRecord,
  GridRollbackState,
  SemanticVersionState,
  ShaclReport,
  ShaclViolation,
  SimStateData,
  SparePartData,
  SubstationData,
  V2GHubData,
  VkgQueryResult,
  WorkOrderData,
} from '../types';
import {
  COMPILED_QUERIES_V10,
  COMPILED_QUERIES_V11,
  type CompiledOntopQuery,
  ONTOP_CAPTURE_META,
  type SemanticVersion,
  findCompiledQueryBySparql,
  projectOntopSqlRows,
} from './compiledQueries';
import {
  GRID_BASE_DDL_SQL,
  INITIAL_V2G_HUBS,
  type SqlExecutor,
  injectV2gHubsToTx,
  persistSimResultToTx,
  seedGridBaselineToTx,
} from './gridPgliteSchema';
import { runAcPowerFlow } from './gridPowerFlow';

export type RuntimeMode = 'browser' | 'http';

export interface RuntimeInitProgress {
  ready: boolean;
  stage: string;
  label: string;
  error: string | null;
}

export interface DemoApiClient {
  readonly mode: RuntimeMode;
  health(signal?: AbortSignal): Promise<{
    status: string;
    postgres: boolean;
    ontop: boolean;
    semantic_version: string;
    runtime_mode?: RuntimeMode;
  }>;
  gridState(signal?: AbortSignal): Promise<GridSnapshot>;
  faultScenarios(signal?: AbortSignal): Promise<{
    scenarios: Array<{
      id: string;
      name: string;
      description: string;
      load_multiplier: number;
      tripped_lines: number[];
    }>;
  }>;
  injectFault(
    scenarioId: string,
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; state: GridSnapshot }>;
  resetSim(
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; state: GridSnapshot }>;
  demoReset(targetVersion?: string | null, signal?: AbortSignal): Promise<DemoResetResponse>;
  vkgPresets(signal?: AbortSignal): Promise<{ semantic_version: string; presets: PresetQuery[] }>;
  vkgQuery(sparql: string, signal?: AbortSignal): Promise<VkgQueryResult>;
  switchTieLine(
    payload: { line_id: number; close: boolean; operator?: string; reason?: string },
    signal?: AbortSignal,
  ): Promise<ActionResult>;
  shedLoad(
    payload: { bus_id: number; shed_mw: number; operator?: string; reason?: string },
    signal?: AbortSignal,
  ): Promise<ActionResult>;
  dispatchWorkOrder(
    payload: {
      target_line_id: number | null;
      target_bus_id: number | null;
      crew_id: string;
      part_id: string | null;
      part_qty: number;
      priority: 'P1' | 'P2' | 'P3';
      summary: string;
      operator?: string;
    },
    signal?: AbortSignal,
  ): Promise<ActionResult>;
  dispatchV2G(
    payload: { hub_id: string; discharge_mw: number; operator?: string; reason?: string },
    signal?: AbortSignal,
  ): Promise<ActionResult>;
  audit(limit?: number, signal?: AbortSignal): Promise<AuditResponse>;
  rollbackOp(
    opId: string,
    operator?: string,
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; state: GridSnapshot }>;
  evolutionStatus(signal?: AbortSignal): Promise<EvolutionStatus>;
  evolutionInjectSource(
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus; state: GridSnapshot }>;
  evolutionDiscover(
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus }>;
  evolutionValidate(
    versionId?: string,
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus }>;
  evolutionApply(
    versionId?: string,
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus; state: GridSnapshot }>;
  evolutionRollback(
    versionId?: string,
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus; state: GridSnapshot }>;
  close?(): Promise<void>;
}

const FAULT_SCENARIOS_LIST = [
  {
    id: 'summer_peak_l6_trip',
    name: '夏季高峰负荷 1.45× + 主干线 L06 (B06-B07) 故障跳闸',
    load_multiplier: 1.45,
    tripped_lines: [6],
    description:
      '迎峰度夏晚高峰（1.45× 负荷），主干馈线 L06 发生短路跳闸，导致下游 B07-B17 共 11 座母线失电（含市第一人民医院与轨交牵引站），南区支线进入高负载预警。',
  },
  {
    id: 'extreme_peak_l6_trip',
    name: '极端高温负荷 1.55× + 主干线 L06 跳闸',
    load_multiplier: 1.55,
    tripped_lines: [6],
    description:
      '极端高温冲击（1.55× 负荷）叠加 L06 跳闸，南区支线逼近过载，需组合切负荷/V2G 支撑与联络转供。',
  },
  {
    id: 'south_heavy_overload',
    name: '南区支线高峰过载 1.62×（无断线）',
    load_multiplier: 1.62,
    tripped_lines: [],
    description:
      '全网 1.62× 重载，南区支线 L24/L25 超过 85% 负载率告警，可通过有序切除三级非关键负荷或 V2G 反向放电缓解。',
  },
] as const;

const REQUIRED_V2G_COLUMNS = [
  'hub_id',
  'name',
  'connected_bus_id',
  'rated_capacity_mwh',
  'max_discharge_mw',
  'current_discharge_mw',
  'soc_percent',
  'charger_count',
  'hub_status',
] as const;

const STAGE_LABELS: Record<string, string> = {
  idle: '准备初始化本地运行环境…',
  'pglite:creating': '正在本地加载 PostgreSQL (PGlite WASM) 引擎…',
  'pglite:ready': 'PGlite WASM 就绪，正在创建多 Schema 业务表…',
  'pglite:executing-ddl': '正在初始化 pms / scada / erp / audit 关系表…',
  'grid:seeding': '正在求解 IEEE 33 节点交流潮流基态并写入遥测…',
  'pglite:initialized': '本地 PGlite + 浏览器潮流引擎已就绪',
  'grid:ready': '本地 PGlite + 浏览器潮流引擎已就绪',
};

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('The operation was aborted.');
    err.name = 'AbortError';
    throw err;
  }
}

function nowMs(): number {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function toIsoString(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string' && val.length > 0) return val;
  return new Date().toISOString();
}

function parseJsonValue<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

/**
 * Generates short hex IDs safely on plain HTTP LAN origins (where `crypto.randomUUID` is unavailable).
 */
function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteCount; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function generateOpId(prefix: string): string {
  const d = new Date();
  const ts = [
    d.getUTCFullYear(),
    String(d.getUTCMonth() + 1).padStart(2, '0'),
    String(d.getUTCDate()).padStart(2, '0'),
    String(d.getUTCHours()).padStart(2, '0'),
    String(d.getUTCMinutes()).padStart(2, '0'),
    String(d.getUTCSeconds()).padStart(2, '0'),
  ].join('');
  return `${prefix}-${ts}-${randomHex(3)}`;
}

function toDoubleLiteral(val: number): string {
  const num = Number.isFinite(val) ? val : 0;
  return `"${num}"^^xsd:double`;
}

function toIntegerLiteral(val: number): string {
  const num = Number.isFinite(val) ? Math.trunc(val) : 0;
  return `${num}`;
}

function toBooleanLiteral(val: boolean): string {
  return val ? 'true' : 'false';
}

function buildTieSwitchDataTurtle(params: {
  lineId: number;
  isTieSwitch: boolean;
  converged: boolean;
  maxLoadingPercent: number;
  minCriticalVmPu: number;
  deenergizedCriticalCount: number;
}): { turtle: string; valueByPath: Record<string, string> } {
  const turtle = [
    '@prefix grid: <http://vkg.demo/grid#> .',
    '@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .',
    `<http://vkg.demo/grid/eval/tie-switch/${params.lineId}> a grid:TieSwitchEvaluation ;`,
    `    grid:isTieSwitch ${toBooleanLiteral(params.isTieSwitch)} ;`,
    `    grid:powerFlowConverged ${toBooleanLiteral(params.converged)} ;`,
    `    grid:simulatedMaxLoadingPercent ${toDoubleLiteral(params.maxLoadingPercent)} ;`,
    `    grid:simulatedMinCriticalBusVmPu ${toDoubleLiteral(params.minCriticalVmPu)} ;`,
    `    grid:deenergizedCriticalBusCount ${toIntegerLiteral(params.deenergizedCriticalCount)} .`,
  ].join('\n');

  return {
    turtle,
    valueByPath: {
      isTieSwitch: String(params.isTieSwitch),
      powerFlowConverged: String(params.converged),
      simulatedMaxLoadingPercent: String(params.maxLoadingPercent),
      simulatedMinCriticalBusVmPu: String(params.minCriticalVmPu),
      deenergizedCriticalBusCount: String(params.deenergizedCriticalCount),
    },
  };
}

function buildLoadShedDataTurtle(params: {
  busId: number;
  loadTier: number;
  shedMw: number;
  exceedsCurtailable: boolean;
  converged: boolean;
}): { turtle: string; valueByPath: Record<string, string> } {
  const turtle = [
    '@prefix grid: <http://vkg.demo/grid#> .',
    '@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .',
    `<http://vkg.demo/grid/eval/load-shed/${params.busId}> a grid:LoadShedEvaluation ;`,
    `    grid:targetLoadTier ${toIntegerLiteral(params.loadTier)} ;`,
    `    grid:shedMw ${toDoubleLiteral(params.shedMw)} ;`,
    `    grid:exceedsCurtailable ${toBooleanLiteral(params.exceedsCurtailable)} ;`,
    `    grid:powerFlowConverged ${toBooleanLiteral(params.converged)} .`,
  ].join('\n');

  return {
    turtle,
    valueByPath: {
      targetLoadTier: String(params.loadTier),
      shedMw: String(params.shedMw),
      exceedsCurtailable: String(params.exceedsCurtailable),
      powerFlowConverged: String(params.converged),
    },
  };
}

function buildWorkOrderDataTurtle(params: {
  orderId: string;
  crewOnDuty: boolean;
  crewAvailable: boolean;
  sufficientSpareStock: boolean;
  partQty: number;
}): { turtle: string; valueByPath: Record<string, string> } {
  const safeId = encodeURIComponent(params.orderId);
  const turtle = [
    '@prefix grid: <http://vkg.demo/grid#> .',
    '@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .',
    `<http://vkg.demo/grid/eval/work-order/${safeId}> a grid:MaintenanceOrderEvaluation ;`,
    `    grid:crewOnDuty ${toBooleanLiteral(params.crewOnDuty)} ;`,
    `    grid:crewAvailable ${toBooleanLiteral(params.crewAvailable)} ;`,
    `    grid:sufficientSpareStock ${toBooleanLiteral(params.sufficientSpareStock)} ;`,
    `    grid:partQty ${toIntegerLiteral(params.partQty)} .`,
  ].join('\n');

  return {
    turtle,
    valueByPath: {
      crewOnDuty: String(params.crewOnDuty),
      crewAvailable: String(params.crewAvailable),
      sufficientSpareStock: String(params.sufficientSpareStock),
      partQty: String(params.partQty),
    },
  };
}

function buildV2GDischargeDataTurtle(params: {
  hubId: string;
  socPercent: number;
  exceedsMaxDischarge: boolean;
  hubOnline: boolean;
  converged: boolean;
}): { turtle: string; valueByPath: Record<string, string> } {
  const safeId = encodeURIComponent(params.hubId);
  const turtle = [
    '@prefix grid: <http://vkg.demo/grid#> .',
    '@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .',
    `<http://vkg.demo/grid/eval/v2g/${safeId}> a grid:V2GDischargeEvaluation ;`,
    `    grid:hubSocPercent ${toDoubleLiteral(params.socPercent)} ;`,
    `    grid:exceedsMaxDischarge ${toBooleanLiteral(params.exceedsMaxDischarge)} ;`,
    `    grid:hubOnline ${toBooleanLiteral(params.hubOnline)} ;`,
    `    grid:powerFlowConverged ${toBooleanLiteral(params.converged)} .`,
  ].join('\n');

  return {
    turtle,
    valueByPath: {
      hubSocPercent: String(params.socPercent),
      exceedsMaxDischarge: String(params.exceedsMaxDischarge),
      hubOnline: String(params.hubOnline),
      powerFlowConverged: String(params.converged),
    },
  };
}

function localNameFromIri(iri: string, fallback = ''): string {
  if (!iri || iri.startsWith('_:')) return fallback;
  const hashIdx = iri.lastIndexOf('#');
  if (hashIdx >= 0) return iri.slice(hashIdx + 1);
  const slashIdx = iri.lastIndexOf('/');
  if (slashIdx >= 0) return iri.slice(slashIdx + 1);
  return iri;
}

function convertRuntimeShaclReport(
  runtimeReport: RuntimeShaclReport,
  semanticVersion: SemanticVersion,
  defaultShapeName: string,
  valueByPath: Record<string, string>,
): ShaclReport {
  const violations: ShaclViolation[] = runtimeReport.results.map((item) => {
    const resultPath = localNameFromIri(item.path, item.path);
    return {
      focus_node: item.focusNode,
      result_path: resultPath,
      severity: item.severity,
      message: item.message,
      value: resultPath in valueByPath ? valueByPath[resultPath] : null,
      source_shape: localNameFromIri(item.sourceShape, defaultShapeName),
      constraint: localNameFromIri(item.sourceConstraintComponent, item.sourceConstraintComponent),
    };
  });

  // demo-grid strictly blocks on BOTH sh:Violation and sh:Warning (`failOnWarning: true`).
  const conforms = !runtimeReport.blocked && runtimeReport.conforms && violations.length === 0;
  const header = `Validation Report (shacl-engine@0.1.5, failOnWarning=true, ${runtimeReport.durationMs.toFixed(2)} ms)\nConforms: ${conforms}`;
  const details = violations
    .map(
      (v) =>
        `Constraint ${v.severity} in ${v.constraint} (path=grid:${v.result_path}, value=${v.value ?? 'n/a'}): ${v.message}`,
    )
    .join('\n');

  return {
    conforms,
    semantic_version: semanticVersion,
    shapes_file: `semantic/${semanticVersion}/shapes.ttl`,
    violation_count: violations.length,
    violations,
    report_text: details ? `${header}\n${details}` : header,
  };
}

/**
 * Computes a clean unified diff between `semantic/v1.0/<filename>` and `semantic/v1.1/<filename>`
 * directly from the raw imported Turtle bundles.
 */
function computeUnifiedDiff(oldText: string, newText: string, filename: string): string {
  const oldLines = oldText.replace(/\r\n/g, '\n').split('\n');
  const newLines = newText.replace(/\r\n/g, '\n').split('\n');

  // Trim shared prefix & suffix to keep diff concise and deterministic
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }

  let oldEnd = oldLines.length - 1;
  let newEnd = newLines.length - 1;
  while (oldEnd >= prefix && newEnd >= prefix && oldLines[oldEnd] === newLines[newEnd]) {
    oldEnd -= 1;
    newEnd -= 1;
  }

  if (prefix > oldEnd && prefix > newEnd) {
    return '';
  }

  const context = 3;
  const hunks: string[] = [
    `--- semantic/v1.0/${filename}`,
    `+++ semantic/v1.1/${filename}`,
  ];

  // Emit line-by-line changed hunks within the differing window
  const midOld = oldLines.slice(prefix, oldEnd + 1);
  const midNew = newLines.slice(prefix, newEnd + 1);

  // Simple LCS on middle slices (semantic TTL files are ~200-450 lines, fast O(N*M) on narrow diffs)
  const n = midOld.length;
  const m = midNew.length;
  const dp: Int32Array[] = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (midOld[i] === midNew[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  type Op = { kind: ' ' | '-' | '+'; text: string; oldLine: number; newLine: number };
  const ops: Op[] = [];
  for (let k = Math.max(0, prefix - context); k < prefix; k++) {
    ops.push({ kind: ' ', text: oldLines[k], oldLine: k + 1, newLine: k + 1 });
  }
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && midOld[i] === midNew[j]) {
      ops.push({ kind: ' ', text: midOld[i], oldLine: prefix + i + 1, newLine: prefix + j + 1 });
      i += 1;
      j += 1;
    } else if (i < n && (j === m || dp[i + 1][j] >= dp[i][j + 1])) {
      ops.push({ kind: '-', text: midOld[i], oldLine: prefix + i + 1, newLine: prefix + j + 1 });
      i += 1;
    } else {
      ops.push({ kind: '+', text: midNew[j], oldLine: prefix + i + 1, newLine: prefix + j + 1 });
      j += 1;
    }
  }
  const suffixEnd = Math.min(oldLines.length - 1, oldEnd + context);
  for (let k = oldEnd + 1; k <= suffixEnd; k++) {
    const newK = newEnd + (k - oldEnd);
    ops.push({ kind: ' ', text: oldLines[k], oldLine: k + 1, newLine: newK + 1 });
  }

  // Group adjacent changed regions with 3 lines of context
  let idx = 0;
  while (idx < ops.length) {
    if (ops[idx].kind === ' ') {
      idx += 1;
      continue;
    }
    const start = Math.max(0, idx - context);
    let end = idx;
    while (end < ops.length) {
      if (ops[end].kind !== ' ') {
        end += 1;
        continue;
      }
      let nextChange = end;
      while (nextChange < ops.length && ops[nextChange].kind === ' ') {
        nextChange += 1;
      }
      if (nextChange < ops.length && nextChange - end <= context * 2) {
        end = nextChange;
      } else {
        end = Math.min(ops.length, end + context);
        break;
      }
    }

    const slice = ops.slice(start, end);
    const oldStart = slice[0].oldLine;
    const newStart = slice[0].newLine;
    const oldCount = slice.filter((o) => o.kind !== '+').length;
    const newCount = slice.filter((o) => o.kind !== '-').length;
    hunks.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const op of slice) {
      hunks.push(`${op.kind}${op.text}`);
    }
    idx = end;
  }

  return `${hunks.join('\n')}\n`;
}

function buildGridSemanticCatalog(): SemanticCatalog {
  const buildQueryRecord = (
    list: readonly CompiledOntopQuery[],
  ): SemanticVersionBundle['queries'] => {
    const map: SemanticVersionBundle['queries'] = {};
    for (const q of list) {
      if (q.isEmptyPlan) continue;
      map[q.id] = {
        id: q.id,
        title: q.title,
        description: q.description,
        minVersion: q.minVersion,
        sparql: q.sparql,
        ontopSql: q.ontopSql,
        executedSql: q.ontopSql,
        columns: [...q.columns],
        decodeRow: (row) => projectOntopSqlRows([row], q)[0],
      };
    }
    return map;
  };

  const v10Bundle: SemanticVersionBundle = {
    version: 'v1.0',
    label: 'v1.0 — IEC CIM 配电网基线语义 (pms / scada / erp / audit)',
    ontologyTurtle: v10OntologyTtl,
    mappingTurtle: v10MappingTtl,
    shaclTurtle: v10ShapesTtl,
    ontologySha256: ONTOP_CAPTURE_META.semanticArtifacts['v1.0'].ontologySha256,
    mappingSha256: ONTOP_CAPTURE_META.semanticArtifacts['v1.0'].mappingSha256,
    ontopVersion: ONTOP_CAPTURE_META.capturedBy,
    validatedAt: ONTOP_CAPTURE_META.capturedAt,
    queries: buildQueryRecord(COMPILED_QUERIES_V10),
  };

  const v11Bundle: SemanticVersionBundle = {
    version: 'v1.1',
    label: 'v1.1 — IEC CIM + V2G 光储充动态演化语义 (+der)',
    ontologyTurtle: v11OntologyTtl,
    mappingTurtle: v11MappingTtl,
    shaclTurtle: v11ShapesTtl,
    ontologySha256: ONTOP_CAPTURE_META.semanticArtifacts['v1.1'].ontologySha256,
    mappingSha256: ONTOP_CAPTURE_META.semanticArtifacts['v1.1'].mappingSha256,
    ontopVersion: ONTOP_CAPTURE_META.capturedBy,
    validatedAt: ONTOP_CAPTURE_META.capturedAt,
    queries: buildQueryRecord(COMPILED_QUERIES_V11),
  };

  return createSemanticCatalog([v10Bundle, v11Bundle], 'v1.0');
}

interface InternalSimState {
  scenario_name: string;
  load_multiplier: number;
  tripped_lines: number[];
  closed_ties: number[];
  shed_loads: Record<number, number>;
  v2g_dispatch: Record<number, number>;
  total_load_mw: number;
  total_loss_mw: number;
  min_vm_pu: number;
  max_loading_percent: number;
  converged: boolean;
  row_version: number;
}

function toNumberRecord(raw: unknown): Record<number, number> {
  const obj = parseJsonValue<Record<string, unknown>>(raw, {});
  const out: Record<number, number> = {};
  for (const [k, v] of Object.entries(obj)) {
    const id = Number(k);
    const num = Number(v);
    if (Number.isInteger(id) && Number.isFinite(num)) {
      out[id] = num;
    }
  }
  return out;
}

function toStringKeyRecord(map: Record<number, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(map)) {
    out[String(k)] = Number(v);
  }
  return out;
}

const GRID_SIM_ACTION_TYPES = new Set([
  'switch_tie_line',
  'shed_noncritical_load',
  'dispatch_v2g_discharge',
]);

function simStateMatchesExpected(
  simNow: Pick<
    InternalSimState,
    'load_multiplier' | 'tripped_lines' | 'closed_ties' | 'shed_loads' | 'v2g_dispatch'
  >,
  expectedSimState:
    | {
        load_multiplier?: number;
        tripped_lines?: number[];
        closed_ties?: number[];
        shed_loads?: Record<string, number>;
        v2g_dispatch?: Record<string, number>;
      }
    | undefined,
): boolean {
  if (!expectedSimState) return false;
  return (
    Math.abs(simNow.load_multiplier - Number(expectedSimState.load_multiplier ?? -1)) < 1e-9 &&
    canonicalizeJson([...simNow.tripped_lines].sort((a, b) => a - b)) ===
      canonicalizeJson([...(expectedSimState.tripped_lines ?? [])].map(Number).sort((a, b) => a - b)) &&
    canonicalizeJson([...simNow.closed_ties].sort((a, b) => a - b)) ===
      canonicalizeJson([...(expectedSimState.closed_ties ?? [])].map(Number).sort((a, b) => a - b)) &&
    canonicalizeJson(toStringKeyRecord(simNow.shed_loads)) ===
      canonicalizeJson(toStringKeyRecord(toNumberRecord(expectedSimState.shed_loads))) &&
    canonicalizeJson(toStringKeyRecord(simNow.v2g_dispatch)) ===
      canonicalizeJson(toStringKeyRecord(toNumberRecord(expectedSimState.v2g_dispatch)))
  );
}

export interface BrowserDemoClientOptions {
  dataDir?: string;
  onProgress?: (progress: RuntimeInitProgress) => void;
}

export class BrowserDemoClient implements DemoApiClient {
  readonly mode: RuntimeMode = 'browser';

  private readonly pg: PgRuntime;
  private readonly catalog: SemanticCatalog;
  private readonly progressListeners = new Set<(progress: RuntimeInitProgress) => void>();
  private initPromise: Promise<void> | null = null;
  private seeded = false;
  private progressState: RuntimeInitProgress = {
    ready: false,
    stage: 'idle',
    label: STAGE_LABELS.idle,
    error: null,
  };
  private readonly cachedDiffs: Record<string, string>;

  constructor(options: BrowserDemoClientOptions = {}) {
    if (options.onProgress) {
      this.progressListeners.add(options.onProgress);
    }

    this.catalog = buildGridSemanticCatalog();
    this.cachedDiffs = {
      'ontology.ttl': computeUnifiedDiff(v10OntologyTtl, v11OntologyTtl, 'ontology.ttl'),
      'mapping.ttl': computeUnifiedDiff(v10MappingTtl, v11MappingTtl, 'mapping.ttl'),
      'shapes.ttl': computeUnifiedDiff(v10ShapesTtl, v11ShapesTtl, 'shapes.ttl'),
    };

    this.pg = createPgRuntime({
      dataDir: options.dataDir ?? 'memory://',
      ddlSql: GRID_BASE_DDL_SQL,
      onProgress: (stage) => {
        this.emitProgress(stage, false, null);
      },
    });
  }

  getProgress(): RuntimeInitProgress {
    return this.progressState;
  }

  subscribeProgress(listener: (progress: RuntimeInitProgress) => void): () => void {
    this.progressListeners.add(listener);
    listener(this.progressState);
    return () => {
      this.progressListeners.delete(listener);
    };
  }

  private emitProgress(stage: string, ready: boolean, error: string | null): void {
    this.progressState = {
      ready,
      stage,
      label: STAGE_LABELS[stage] ?? stage,
      error,
    };
    for (const listener of this.progressListeners) {
      listener(this.progressState);
    }
  }

  async ensureReady(): Promise<void> {
    if (this.seeded && this.pg.isReady()) {
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      try {
        await this.pg.init();
        if (!this.seeded) {
          this.emitProgress('grid:seeding', false, null);
          await this.pg.runTransaction(async (tx) => {
            await seedGridBaselineToTx(tx);
          });
          this.seeded = true;
        }
        this.emitProgress('grid:ready', true, null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.emitProgress('grid:error', false, msg);
        throw err;
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  async close(): Promise<void> {
    this.seeded = false;
    await this.pg.close();
  }

  private async getActiveVersion(exec: SqlExecutor): Promise<SemanticVersion> {
    const res = await exec.query<{ version_id: string }>(
      `SELECT version_id FROM audit.semantic_version_state WHERE is_active = TRUE LIMIT 1`,
    );
    const ver = res.rows[0]?.version_id;
    return ver === 'v1.1' ? 'v1.1' : 'v1.0';
  }

  private getShapesTurtle(version: SemanticVersion): string {
    return version === 'v1.1' ? v11ShapesTtl : v10ShapesTtl;
  }

  private async tableExists(exec: SqlExecutor, schema: string, table: string): Promise<boolean> {
    const res = await exec.query<{ exists: boolean }>(
      `
      SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = $1 AND table_name = $2
      ) AS exists
      `,
      [schema, table],
    );
    return Boolean(res.rows[0]?.exists);
  }

  private async lockSimState(tx: PgTransaction): Promise<InternalSimState> {
    const res = await tx.query<{
      scenario_name: string;
      load_multiplier: number;
      tripped_lines_json: unknown;
      closed_ties_json: unknown;
      shed_loads_json: unknown;
      v2g_dispatch_json: unknown;
      total_load_mw: number;
      total_loss_mw: number;
      min_vm_pu: number;
      max_loading_percent: number;
      converged: boolean;
      row_version: number;
    }>(
      `
      SELECT scenario_name, load_multiplier, tripped_lines_json, closed_ties_json,
             shed_loads_json, v2g_dispatch_json, total_load_mw, total_loss_mw,
             min_vm_pu, max_loading_percent, converged, row_version
      FROM scada.sim_state
      WHERE state_id = 1
      FOR UPDATE
      `,
    );
    const r = res.rows[0];
    if (!r) {
      throw new Error('scada.sim_state 未初始化。');
    }
    return {
      scenario_name: String(r.scenario_name),
      load_multiplier: Number(r.load_multiplier),
      tripped_lines: parseJsonValue<number[]>(r.tripped_lines_json, []).map(Number),
      closed_ties: parseJsonValue<number[]>(r.closed_ties_json, []).map(Number),
      shed_loads: toNumberRecord(r.shed_loads_json),
      v2g_dispatch: toNumberRecord(r.v2g_dispatch_json),
      total_load_mw: Number(r.total_load_mw),
      total_loss_mw: Number(r.total_loss_mw),
      min_vm_pu: Number(r.min_vm_pu),
      max_loading_percent: Number(r.max_loading_percent),
      converged: Boolean(r.converged),
      row_version: Number(r.row_version),
    };
  }

  private async getSimStateRowVersion(exec: SqlExecutor): Promise<number> {
    const res = await exec.query<{ row_version: number }>(
      `SELECT row_version FROM scada.sim_state WHERE state_id = 1`,
    );
    return Number(res.rows[0]?.row_version ?? 1);
  }

  /**
   * Appends a tamper-evident SHA-256 PROV-O entry via `buildProvEntry` (`@noble/hashes`)
   * inside the caller's active PostgreSQL transaction.
   */
  private async appendProvRecordInTx(
    tx: PgTransaction,
    params: {
      opId: string;
      actionType: string;
      dbStatus: 'COMMITTED' | 'REJECTED_SHACL' | 'ROLLED_BACK' | 'EVOLVED' | 'RESET';
      provStatus: ProvAuditStatus;
      semanticVersion: SemanticVersion;
      operator: string;
      entityUri: string;
      summary: string;
      payload: Record<string, unknown>;
      beforeState: Record<string, unknown>;
      afterState: Record<string, unknown>;
      shaclReport: Record<string, unknown>;
      runtimeShaclReport?: RuntimeShaclReport;
      parentOpId?: string | null;
    },
  ): Promise<ProvRecord> {
    const lastRes = await tx.query<{ seq_id: number | bigint; op_hash: string }>(
      `SELECT seq_id, op_hash FROM audit.prov_operations ORDER BY seq_id DESC LIMIT 1`,
    );
    const lastRow = lastRes.rows[0];
    const prevHash = lastRow ? String(lastRow.op_hash) : GENESIS_HASH;
    const nextSeq = lastRow ? Number(lastRow.seq_id) + 1 : 1;
    const timestamp = new Date().toISOString();
    const activityUri = `http://vkg.demo/grid/activity/${params.opId}`;
    const agentUri = `http://vkg.demo/grid/agent/${params.operator}`;

    const entry = buildProvEntry(prevHash, {
      id: params.opId,
      seq: nextSeq,
      timestamp,
      actionType: params.actionType,
      actor: params.operator,
      status: params.provStatus,
      summary: params.summary,
      beforeState: params.beforeState,
      afterState: params.afterState,
      ...(params.runtimeShaclReport ? { shaclReport: params.runtimeShaclReport } : {}),
      semanticVersion: params.semanticVersion,
      ...(params.parentOpId ? { rolledBackEntryId: params.parentOpId } : {}),
      metadata: {
        activity_uri: activityUri,
        agent_uri: agentUri,
        entity_uri: params.entityUri,
        db_status: params.dbStatus,
        payload: params.payload,
      },
    });

    const insertRes = await tx.query<{ seq_id: number | bigint; created_at: Date | string }>(
      `
      INSERT INTO audit.prov_operations (
          seq_id, op_id, activity_uri, agent_uri, entity_uri, action_type, status,
          semantic_version, parent_op_id, rolled_back,
          payload_json, before_state_json, after_state_json, shacl_report_json,
          prov_entry_json, prev_hash, op_hash, created_at
      ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, FALSE,
          $10::jsonb, $11::jsonb, $12::jsonb, $13::jsonb,
          $14::jsonb, $15, $16, $17::timestamptz
      )
      RETURNING seq_id, created_at
      `,
      [
        nextSeq,
        params.opId,
        activityUri,
        agentUri,
        params.entityUri,
        params.actionType,
        params.dbStatus,
        params.semanticVersion,
        params.parentOpId ?? null,
        canonicalizeJson(params.payload),
        canonicalizeJson(params.beforeState),
        canonicalizeJson(params.afterState),
        canonicalizeJson(params.shaclReport),
        canonicalizeJson(entry),
        entry.prevHash,
        entry.entryHash,
        timestamp,
      ],
    );

    const inserted = insertRes.rows[0];
    return {
      seq_id: Number(inserted.seq_id),
      op_id: params.opId,
      activity_uri: activityUri,
      agent_uri: agentUri,
      entity_uri: params.entityUri,
      action_type: params.actionType,
      status: params.dbStatus,
      semantic_version: params.semanticVersion,
      parent_op_id: params.parentOpId ?? null,
      rolled_back: false,
      payload: params.payload,
      before_state: params.beforeState,
      after_state: params.afterState,
      shacl_report: params.shaclReport,
      prev_hash: entry.prevHash,
      op_hash: entry.entryHash,
      created_at: toIsoString(inserted.created_at),
    };
  }

  private async readGridSnapshotFrom(exec: SqlExecutor): Promise<GridSnapshot> {
    const activeVersion = await this.getActiveVersion(exec);
    const hasV2g = await this.tableExists(exec, 'der', 'v2g_charging_hubs');

    const subRes = await exec.query<{
      substation_id: string;
      name: string;
      nominal_kv: number;
      rated_mva: number;
      region: string;
      x_pos: number;
      z_pos: number;
    }>(
      `SELECT substation_id, name, nominal_kv, rated_mva, region, x_pos, z_pos FROM pms.substations LIMIT 1`,
    );
    const subRow = subRes.rows[0];
    const substation: SubstationData | null = subRow
      ? {
          substation_id: subRow.substation_id,
          name: subRow.name,
          nominal_kv: Number(subRow.nominal_kv),
          rated_mva: Number(subRow.rated_mva),
          region: subRow.region,
          x_pos: Number(subRow.x_pos),
          z_pos: Number(subRow.z_pos),
        }
      : null;

    const busRes = await exec.query<{
      bus_id: number;
      cim_mrid: string;
      name: string;
      feeder_zone: string;
      nominal_kv: number;
      load_tier: number;
      customer_name: string;
      customer_type: string;
      base_p_mw: number;
      curtailable_mw: number;
      x_pos: number;
      z_pos: number;
      vm_pu: number;
      va_degree: number;
      p_mw: number;
      q_mvar: number;
      voltage_status: string;
      is_energized: boolean;
      row_version: number;
    }>(
      `
      SELECT b.bus_id, b.cim_mrid, b.name, b.feeder_zone, b.nominal_kv,
             b.load_tier, b.customer_name, b.customer_type, b.base_p_mw,
             b.curtailable_mw, b.x_pos, b.z_pos,
             t.vm_pu, t.va_degree, t.p_mw, t.q_mvar, t.voltage_status,
             t.is_energized, t.row_version
      FROM pms.buses b
      JOIN scada.bus_telemetry t ON t.bus_id = b.bus_id
      ORDER BY b.bus_id ASC
      `,
    );
    const buses: BusData[] = busRes.rows.map((r) => ({
      bus_id: Number(r.bus_id),
      cim_mrid: r.cim_mrid,
      name: r.name,
      feeder_zone: r.feeder_zone,
      nominal_kv: Number(r.nominal_kv),
      load_tier: Number(r.load_tier),
      customer_name: r.customer_name,
      customer_type: r.customer_type,
      base_p_mw: Number(r.base_p_mw),
      curtailable_mw: Number(r.curtailable_mw),
      x_pos: Number(r.x_pos),
      z_pos: Number(r.z_pos),
      vm_pu: Number(r.vm_pu),
      va_degree: Number(r.va_degree),
      p_mw: Number(r.p_mw),
      q_mvar: Number(r.q_mvar),
      voltage_status: r.voltage_status,
      is_energized: Boolean(r.is_energized),
      row_version: Number(r.row_version),
    }));

    const lineRes = await exec.query<{
      line_id: number;
      cim_mrid: string;
      name: string;
      from_bus_id: number;
      to_bus_id: number;
      length_km: number;
      max_i_ka: number;
      is_tie_switch: boolean;
      normal_closed: boolean;
      is_closed: boolean;
      loading_percent: number;
      i_from_ka: number;
      p_from_mw: number;
      q_from_mvar: number;
      pl_mw: number;
      line_status: string;
      row_version: number;
    }>(
      `
      SELECT l.line_id, l.cim_mrid, l.name, l.from_bus_id, l.to_bus_id,
             l.length_km, l.max_i_ka, l.is_tie_switch, l.normal_closed,
             t.is_closed, t.loading_percent, t.i_from_ka, t.p_from_mw,
             t.q_from_mvar, t.pl_mw, t.line_status, t.row_version
      FROM pms.lines l
      JOIN scada.line_telemetry t ON t.line_id = l.line_id
      ORDER BY l.line_id ASC
      `,
    );
    const lines: LineData[] = lineRes.rows.map((r) => ({
      line_id: Number(r.line_id),
      cim_mrid: r.cim_mrid,
      name: r.name,
      from_bus_id: Number(r.from_bus_id),
      to_bus_id: Number(r.to_bus_id),
      length_km: Number(r.length_km),
      max_i_ka: Number(r.max_i_ka),
      is_tie_switch: Boolean(r.is_tie_switch),
      normal_closed: Boolean(r.normal_closed),
      is_closed: Boolean(r.is_closed),
      loading_percent: Number(r.loading_percent),
      i_from_ka: Number(r.i_from_ka),
      p_from_mw: Number(r.p_from_mw),
      q_from_mvar: Number(r.q_from_mvar),
      pl_mw: Number(r.pl_mw),
      line_status: r.line_status,
      row_version: Number(r.row_version),
    }));

    const simRes = await exec.query<{
      scenario_name: string;
      load_multiplier: number;
      tripped_lines_json: unknown;
      closed_ties_json: unknown;
      shed_loads_json: unknown;
      v2g_dispatch_json: unknown;
      total_load_mw: number;
      total_loss_mw: number;
      min_vm_pu: number;
      max_loading_percent: number;
      converged: boolean;
      updated_at: Date | string;
      row_version: number;
    }>(
      `
      SELECT scenario_name, load_multiplier, tripped_lines_json, closed_ties_json,
             shed_loads_json, v2g_dispatch_json, total_load_mw, total_loss_mw,
             min_vm_pu, max_loading_percent, converged, updated_at, row_version
      FROM scada.sim_state
      WHERE state_id = 1
      `,
    );
    const sr = simRes.rows[0];
    const sim_state: SimStateData | null = sr
      ? {
          scenario_name: sr.scenario_name,
          load_multiplier: Number(sr.load_multiplier),
          tripped_lines: parseJsonValue<number[]>(sr.tripped_lines_json, []).map(Number),
          closed_ties: parseJsonValue<number[]>(sr.closed_ties_json, []).map(Number),
          shed_loads: parseJsonValue<Record<string, number>>(sr.shed_loads_json, {}),
          v2g_dispatch: parseJsonValue<Record<string, number>>(sr.v2g_dispatch_json, {}),
          total_load_mw: Number(sr.total_load_mw),
          total_loss_mw: Number(sr.total_loss_mw),
          min_vm_pu: Number(sr.min_vm_pu),
          max_loading_percent: Number(sr.max_loading_percent),
          converged: Boolean(sr.converged),
          updated_at: toIsoString(sr.updated_at),
          row_version: Number(sr.row_version),
        }
      : null;

    const evRes = await exec.query<{
      event_id: number;
      event_code: string;
      severity: 'INFO' | 'WARNING' | 'CRITICAL';
      target_type: string;
      target_id: string;
      description: string;
      metric_value: number | null;
      created_at: Date | string;
    }>(
      `
      SELECT event_id, event_code, severity, target_type, target_id,
             description, metric_value, created_at
      FROM scada.grid_events
      ORDER BY event_id DESC
      LIMIT 30
      `,
    );
    const events: GridEventData[] = evRes.rows.map((r) => ({
      event_id: Number(r.event_id),
      event_code: r.event_code,
      severity: r.severity,
      target_type: r.target_type,
      target_id: r.target_id,
      description: r.description,
      metric_value: r.metric_value === null ? null : Number(r.metric_value),
      created_at: toIsoString(r.created_at),
    }));

    const crewRes = await exec.query<{
      crew_id: string;
      name: string;
      qualification: string;
      station_zone: string;
      on_duty: boolean;
      available: boolean;
      eta_minutes: number;
      row_version: number;
    }>(
      `SELECT crew_id, name, qualification, station_zone, on_duty, available, eta_minutes, row_version FROM erp.crews ORDER BY crew_id ASC`,
    );
    const crews: CrewData[] = crewRes.rows.map((r) => ({
      crew_id: r.crew_id,
      name: r.name,
      qualification: r.qualification,
      station_zone: r.station_zone,
      on_duty: Boolean(r.on_duty),
      available: Boolean(r.available),
      eta_minutes: Number(r.eta_minutes),
      row_version: Number(r.row_version),
    }));

    const partRes = await exec.query<{
      part_id: string;
      name: string;
      part_type: string;
      warehouse: string;
      stock_qty: number;
      unit_cost_cny: number;
      row_version: number;
    }>(
      `SELECT part_id, name, part_type, warehouse, stock_qty, unit_cost_cny, row_version FROM erp.spare_parts ORDER BY part_id ASC`,
    );
    const spare_parts: SparePartData[] = partRes.rows.map((r) => ({
      part_id: r.part_id,
      name: r.name,
      part_type: r.part_type,
      warehouse: r.warehouse,
      stock_qty: Number(r.stock_qty),
      unit_cost_cny: Number(r.unit_cost_cny),
      row_version: Number(r.row_version),
    }));

    const woRes = await exec.query<{
      order_id: string;
      target_line_id: number | null;
      target_bus_id: number | null;
      crew_id: string;
      part_id: string | null;
      part_qty: number;
      priority: string;
      status: string;
      summary: string;
      created_at: Date | string;
      row_version: number;
    }>(
      `
      SELECT order_id, target_line_id, target_bus_id, crew_id, part_id, part_qty,
             priority, status, summary, created_at, row_version
      FROM erp.work_orders
      ORDER BY created_at DESC
      LIMIT 20
      `,
    );
    const work_orders: WorkOrderData[] = woRes.rows.map((r) => ({
      order_id: r.order_id,
      target_line_id: r.target_line_id === null ? null : Number(r.target_line_id),
      target_bus_id: r.target_bus_id === null ? null : Number(r.target_bus_id),
      crew_id: r.crew_id,
      part_id: r.part_id,
      part_qty: Number(r.part_qty),
      priority: r.priority,
      status: r.status,
      summary: r.summary,
      created_at: toIsoString(r.created_at),
      row_version: Number(r.row_version),
    }));

    let v2g_hubs: V2GHubData[] = [];
    if (hasV2g) {
      const v2gRes = await exec.query<{
        hub_id: string;
        name: string;
        connected_bus_id: number;
        rated_capacity_mwh: number;
        max_discharge_mw: number;
        current_discharge_mw: number;
        soc_percent: number;
        charger_count: number;
        hub_status: string;
        row_version: number;
        x_pos: number;
        z_pos: number;
        customer_name: string;
      }>(
        `
        SELECT h.hub_id, h.name, h.connected_bus_id, h.rated_capacity_mwh,
               h.max_discharge_mw, h.current_discharge_mw, h.soc_percent,
               h.charger_count, h.hub_status, h.row_version,
               b.x_pos, b.z_pos, b.customer_name
        FROM der.v2g_charging_hubs h
        JOIN pms.buses b ON b.bus_id = h.connected_bus_id
        ORDER BY h.hub_id ASC
        `,
      );
      v2g_hubs = v2gRes.rows.map((r) => ({
        hub_id: r.hub_id,
        name: r.name,
        connected_bus_id: Number(r.connected_bus_id),
        rated_capacity_mwh: Number(r.rated_capacity_mwh),
        max_discharge_mw: Number(r.max_discharge_mw),
        current_discharge_mw: Number(r.current_discharge_mw),
        soc_percent: Number(r.soc_percent),
        charger_count: Number(r.charger_count),
        hub_status: r.hub_status,
        row_version: Number(r.row_version),
        x_pos: Number(r.x_pos),
        z_pos: Number(r.z_pos),
        customer_name: r.customer_name,
      }));
    }

    const deenergizedCount = buses.filter((b) => !b.is_energized).length;
    const criticalDeenergized = buses.filter((b) => b.load_tier === 1 && !b.is_energized).length;
    const overloadedCount = lines.filter((l) => l.line_status === 'OVERLOAD').length;
    const warningCount = lines.filter((l) => l.line_status === 'WARNING').length;
    const trippedCount = lines.filter((l) => l.line_status === 'FAULT_TRIP').length;
    const criticalVms = buses.filter((b) => b.load_tier === 1 && b.is_energized).map((b) => b.vm_pu);
    const minCriticalVm =
      criticalDeenergized > 0 ? 0.0 : criticalVms.length > 0 ? Math.min(...criticalVms) : 1.0;

    return {
      semantic_version: activeVersion,
      has_v2g_table: hasV2g,
      v2g_visible_in_vkg: hasV2g && activeVersion === 'v1.1',
      substation,
      sim_state,
      kpis: {
        total_load_mw: sim_state?.total_load_mw ?? 0.0,
        total_loss_mw: sim_state?.total_loss_mw ?? 0.0,
        min_vm_pu: sim_state?.min_vm_pu ?? 1.0,
        min_critical_vm_pu: Math.round(minCriticalVm * 1e4) / 1e4,
        max_loading_percent: sim_state?.max_loading_percent ?? 0.0,
        deenergized_buses: deenergizedCount,
        deenergized_critical_buses: criticalDeenergized,
        overloaded_lines: overloadedCount,
        warning_lines: warningCount,
        tripped_lines: trippedCount,
        v2g_hub_count: v2g_hubs.length,
      },
      buses,
      lines,
      events,
      crews,
      spare_parts,
      work_orders,
      v2g_hubs,
    };
  }

  private async readAuditFrom(exec: SqlExecutor, limit = 50): Promise<AuditResponse> {
    const allRes = await exec.query<{
      seq_id: number | bigint;
      op_id: string;
      activity_uri: string;
      agent_uri: string;
      entity_uri: string;
      action_type: string;
      status: string;
      semantic_version: string;
      parent_op_id: string | null;
      rolled_back: boolean;
      payload_json: unknown;
      before_state_json: unknown;
      after_state_json: unknown;
      shacl_report_json: unknown;
      prov_entry_json: unknown;
      prev_hash: string;
      op_hash: string;
      created_at: Date | string;
    }>(
      `
      SELECT seq_id, op_id, activity_uri, agent_uri, entity_uri, action_type,
             status, semantic_version, parent_op_id, rolled_back,
             payload_json, before_state_json, after_state_json, shacl_report_json,
             prov_entry_json, prev_hash, op_hash, created_at
      FROM audit.prov_operations
      ORDER BY seq_id ASC
      `,
    );

    const entries: ProvAuditEntry[] = [];
    let sqlColumnTampered: { opId: string; reason: string } | null = null;

    for (const r of allRes.rows) {
      const entry = parseJsonValue<ProvAuditEntry | null>(r.prov_entry_json, null);
      if (!entry || !entry.entryHash) {
        sqlColumnTampered = {
          opId: r.op_id,
          reason: `Missing canonical PROV-O entry JSON at seq_id=${String(r.seq_id)}`,
        };
        break;
      }
      if (
        entry.id !== r.op_id ||
        entry.seq !== Number(r.seq_id) ||
        entry.prevHash !== r.prev_hash ||
        entry.entryHash !== r.op_hash
      ) {
        sqlColumnTampered = {
          opId: r.op_id,
          reason: `SQL column / PROV-O entry mismatch at seq_id=${String(r.seq_id)}`,
        };
        break;
      }
      entries.push(entry);
    }

    let chain: AuditChainStatus;
    if (sqlColumnTampered) {
      chain = {
        valid: false,
        total_records: allRes.rows.length,
        broken_at: sqlColumnTampered.opId,
        reason: sqlColumnTampered.reason,
        head_hash: allRes.rows[allRes.rows.length - 1]?.op_hash ?? GENESIS_HASH,
      };
    } else {
      const verified = verifyProvChain(entries, GENESIS_HASH);
      chain = {
        valid: verified.valid,
        total_records: verified.length,
        broken_at:
          verified.brokenAt !== null ? (entries[verified.brokenAt]?.id ?? String(verified.brokenAt)) : null,
        reason:
          verified.reason ??
          '全部 PROV-O 哈希链记录已通过本地 @noble/hashes SHA-256 逐条核验。',
        head_hash: verified.headHash,
      };
    }

    const rollbackStates = await this.computeGridAuditRollbackStates(
      exec,
      allRes.rows.map((r) => ({
        seq_id: Number(r.seq_id),
        op_id: r.op_id,
        action_type: r.action_type,
        status: r.status,
        rolled_back: Boolean(r.rolled_back),
        payload: parseJsonValue<Record<string, unknown>>(r.payload_json, {}),
        before_state: parseJsonValue<Record<string, unknown>>(r.before_state_json, {}),
        after_state: parseJsonValue<Record<string, unknown>>(r.after_state_json, {}),
      })),
    );

    const operations: ProvRecord[] = [...allRes.rows]
      .reverse()
      .slice(0, limit)
      .map((r) => {
        const rbMeta = rollbackStates.get(r.op_id) ?? {
          can_rollback: false,
          rollback_state: 'not_rollbackable' as GridRollbackState,
        };
        return {
          seq_id: Number(r.seq_id),
          op_id: r.op_id,
          activity_uri: r.activity_uri,
          agent_uri: r.agent_uri,
          entity_uri: r.entity_uri,
          action_type: r.action_type,
          status: r.status,
          semantic_version: r.semantic_version,
          parent_op_id: r.parent_op_id,
          rolled_back: Boolean(r.rolled_back),
          can_rollback: rbMeta.can_rollback,
          rollback_state: rbMeta.rollback_state,
          payload: parseJsonValue<Record<string, unknown>>(r.payload_json, {}),
          before_state: parseJsonValue<Record<string, unknown>>(r.before_state_json, {}),
          after_state: parseJsonValue<Record<string, unknown>>(r.after_state_json, {}),
          shacl_report: parseJsonValue<Record<string, unknown>>(r.shacl_report_json, {}),
          prev_hash: r.prev_hash,
          op_hash: r.op_hash,
          created_at: toIsoString(r.created_at),
        };
      });

    return { chain, operations };
  }

  private async computeGridAuditRollbackStates(
    exec: SqlExecutor,
    rows: ReadonlyArray<{
      seq_id: number;
      op_id: string;
      action_type: string;
      status: string;
      rolled_back: boolean;
      payload: Record<string, unknown>;
      before_state: Record<string, unknown>;
      after_state: Record<string, unknown>;
    }>,
  ): Promise<Map<string, { can_rollback: boolean; rollback_state: GridRollbackState }>> {
    const result = new Map<string, { can_rollback: boolean; rollback_state: GridRollbackState }>();
    if (rows.length === 0) return result;

    let lastResetSeq = 0;
    for (const r of rows) {
      if ((r.status === 'RESET' || r.action_type === 'demo_reset') && r.seq_id > lastResetSeq) {
        lastResetSeq = r.seq_id;
      }
    }

    const simRes = await exec.query<{
      scenario_name: string;
      load_multiplier: number;
      tripped_lines_json: unknown;
      closed_ties_json: unknown;
      shed_loads_json: unknown;
      v2g_dispatch_json: unknown;
      row_version: number;
    }>(
      `
      SELECT scenario_name, load_multiplier, tripped_lines_json, closed_ties_json,
             shed_loads_json, v2g_dispatch_json, row_version
      FROM scada.sim_state
      WHERE state_id = 1
      `,
    );
    const simRow = simRes.rows[0];
    const simNow: InternalSimState | null = simRow
      ? {
          scenario_name: simRow.scenario_name,
          load_multiplier: Number(simRow.load_multiplier),
          tripped_lines: parseJsonValue<number[]>(simRow.tripped_lines_json, []).map(Number),
          closed_ties: parseJsonValue<number[]>(simRow.closed_ties_json, []).map(Number),
          shed_loads: toNumberRecord(simRow.shed_loads_json),
          v2g_dispatch: toNumberRecord(simRow.v2g_dispatch_json),
          total_load_mw: 0,
          total_loss_mw: 0,
          min_vm_pu: 1,
          max_loading_percent: 0,
          converged: true,
          row_version: Number(simRow.row_version),
        }
      : null;

    const [lineRvRes, busRvRes, woRes, crewRes, partRes] = await Promise.all([
      exec.query<{ line_id: number; row_version: number }>(`SELECT line_id, row_version FROM scada.line_telemetry`),
      exec.query<{ bus_id: number; row_version: number }>(`SELECT bus_id, row_version FROM scada.bus_telemetry`),
      exec.query<{ order_id: string; status: string; row_version: number }>(
        `SELECT order_id, status, row_version FROM erp.work_orders`,
      ),
      exec.query<{ crew_id: string; available: boolean; row_version: number }>(
        `SELECT crew_id, available, row_version FROM erp.crews`,
      ),
      exec.query<{ part_id: string; stock_qty: number; row_version: number }>(
        `SELECT part_id, stock_qty, row_version FROM erp.spare_parts`,
      ),
    ]);

    const lineRvMap = new Map<number, number>(lineRvRes.rows.map((x) => [Number(x.line_id), Number(x.row_version)]));
    const busRvMap = new Map<number, number>(busRvRes.rows.map((x) => [Number(x.bus_id), Number(x.row_version)]));
    const woMap = new Map(woRes.rows.map((x) => [x.order_id, { status: x.status, row_version: Number(x.row_version) }]));
    const crewMap = new Map(
      crewRes.rows.map((x) => [x.crew_id, { available: Boolean(x.available), row_version: Number(x.row_version) }]),
    );
    const partMap = new Map(
      partRes.rows.map((x) => [x.part_id, { stock_qty: Number(x.stock_qty), row_version: Number(x.row_version) }]),
    );

    const v2gMap = new Map<string, { current_discharge_mw: number; row_version: number }>();
    if (await this.tableExists(exec, 'der', 'v2g_charging_hubs')) {
      const v2gRes = await exec.query<{ hub_id: string; current_discharge_mw: number; row_version: number }>(
        `SELECT hub_id, current_discharge_mw, row_version FROM der.v2g_charging_hubs`,
      );
      for (const h of v2gRes.rows) {
        v2gMap.set(h.hub_id, {
          current_discharge_mw: Number(h.current_discharge_mw),
          row_version: Number(h.row_version),
        });
      }
    }

    const activeGridSimSeqs: number[] = [];
    const activeWorkOrders: Array<{ seq_id: number; crew_id: string; part_id: string | null }> = [];
    let latestSimRollbackRv: { seq_id: number; sim_state_rv: number } | null = null;

    for (const r of rows) {
      if (r.seq_id <= lastResetSeq) continue;
      if (r.status === 'COMMITTED' && !r.rolled_back) {
        if (GRID_SIM_ACTION_TYPES.has(r.action_type)) {
          activeGridSimSeqs.push(r.seq_id);
        } else if (r.action_type === 'dispatch_maintenance_order') {
          activeWorkOrders.push({
            seq_id: r.seq_id,
            crew_id: String(r.before_state.crew_id ?? ''),
            part_id: r.before_state.part_id ? String(r.before_state.part_id) : null,
          });
        }
      } else if (
        r.status === 'ROLLED_BACK' &&
        r.action_type === 'rollback' &&
        GRID_SIM_ACTION_TYPES.has(String(r.payload.original_action_type ?? ''))
      ) {
        const rbSimRv = (r.after_state.row_versions as { sim_state?: number } | undefined)?.sim_state;
        if (typeof rbSimRv === 'number') {
          latestSimRollbackRv = { seq_id: r.seq_id, sim_state_rv: rbSimRv };
        }
      }
    }

    for (const r of rows) {
      if (r.status !== 'COMMITTED') {
        result.set(r.op_id, { can_rollback: false, rollback_state: 'not_rollbackable' });
        continue;
      }
      if (r.rolled_back) {
        result.set(r.op_id, { can_rollback: false, rollback_state: 'rolled_back' });
        continue;
      }
      if (r.seq_id <= lastResetSeq) {
        result.set(r.op_id, { can_rollback: false, rollback_state: 'superseded' });
        continue;
      }

      const expectedRv = (r.after_state.row_versions ?? {}) as Record<string, number>;

      if (GRID_SIM_ACTION_TYPES.has(r.action_type)) {
        const hasNewerGridSim = activeGridSimSeqs.some((seq) => seq > r.seq_id);
        if (hasNewerGridSim) {
          result.set(r.op_id, { can_rollback: false, rollback_state: 'blocked_by_newer' });
          continue;
        }
        if (!simNow) {
          result.set(r.op_id, { can_rollback: false, rollback_state: 'superseded' });
          continue;
        }

        const expectedSimState = r.after_state.sim_state as
          | {
              load_multiplier?: number;
              tripped_lines?: number[];
              closed_ties?: number[];
              shed_loads?: Record<string, number>;
              v2g_dispatch?: Record<string, number>;
            }
          | undefined;

        let secondaryOk = true;
        let v2gHubOk = true;
        if (r.action_type === 'switch_tie_line') {
          const lineId = Number(r.before_state.line_id);
          secondaryOk = lineRvMap.get(lineId) === expectedRv[`line_telemetry_${lineId}`];
        } else if (r.action_type === 'shed_noncritical_load') {
          const busId = Number(r.before_state.bus_id);
          secondaryOk = busRvMap.get(busId) === expectedRv[`bus_telemetry_${busId}`];
        } else if (r.action_type === 'dispatch_v2g_discharge') {
          const hubId = String(r.before_state.hub_id ?? '');
          const hubRow = v2gMap.get(hubId);
          secondaryOk = Boolean(hubRow && hubRow.row_version === expectedRv.v2g_hub);
          v2gHubOk = Boolean(
            hubRow &&
              Math.abs(hubRow.current_discharge_mw - Number(r.after_state.current_discharge_mw ?? 0)) < 1e-6,
          );
        }

        const exactMatch = simNow.row_version === expectedRv.sim_state && secondaryOk;
        const chainedMatch =
          latestSimRollbackRv !== null &&
          latestSimRollbackRv.seq_id > r.seq_id &&
          simNow.row_version === latestSimRollbackRv.sim_state_rv &&
          simStateMatchesExpected(simNow, expectedSimState) &&
          v2gHubOk;

        if (exactMatch || chainedMatch) {
          result.set(r.op_id, { can_rollback: true, rollback_state: 'ready' });
        } else {
          result.set(r.op_id, { can_rollback: false, rollback_state: 'superseded' });
        }
      } else if (r.action_type === 'dispatch_maintenance_order') {
        const orderId = String(r.before_state.order_id ?? '');
        const crewId = String(r.before_state.crew_id ?? '');
        const partId = r.before_state.part_id ? String(r.before_state.part_id) : null;
        const partQty = Number(r.before_state.part_qty ?? 0);

        const newerWoOverlap = activeWorkOrders.some(
          (w) =>
            w.seq_id > r.seq_id &&
            (w.crew_id === crewId || (partId !== null && partQty > 0 && w.part_id === partId)),
        );
        if (newerWoOverlap) {
          result.set(r.op_id, { can_rollback: false, rollback_state: 'blocked_by_newer' });
          continue;
        }

        const woRow = woMap.get(orderId);
        const crewRow = crewMap.get(crewId);
        if (
          !woRow ||
          woRow.status !== 'DISPATCHED' ||
          woRow.row_version !== expectedRv.work_order ||
          !crewRow
        ) {
          result.set(r.op_id, { can_rollback: false, rollback_state: 'superseded' });
          continue;
        }
        const crewOk =
          crewRow.row_version === expectedRv.crew || crewRow.available === false;
        let partOk = true;
        if (partId && partQty > 0) {
          const partRow = partMap.get(partId);
          partOk = Boolean(
            partRow &&
              (partRow.row_version === expectedRv.part ||
                partRow.stock_qty === Number(r.after_state.stock_qty ?? -1)),
          );
        }
        result.set(r.op_id, {
          can_rollback: crewOk && partOk,
          rollback_state: crewOk && partOk ? 'ready' : 'superseded',
        });
      } else {
        result.set(r.op_id, { can_rollback: false, rollback_state: 'not_rollbackable' });
      }
    }

    return result;
  }

  private async readEvolutionStatusFrom(exec: SqlExecutor): Promise<EvolutionStatus> {
    const schemaInfo = await this.pg.introspectSchema('der');
    const v2gTable = schemaInfo.tables.find((t) => t.name === 'v2g_charging_hubs');

    const discovered = v2gTable
      ? {
          discovered: true,
          table: {
            table_schema: v2gTable.schema,
            table_name: v2gTable.name,
            table_type: v2gTable.tableType,
          },
          columns: v2gTable.columns.map((c) => ({
            column_name: c.name,
            data_type: c.dataType,
            is_nullable: c.nullable ? 'YES' : 'NO',
            ordinal_position: c.ordinalPosition,
          })),
        }
      : { discovered: false, table: null, columns: [] };

    const verRes = await exec.query<{
      version_id: string;
      is_active: boolean;
      status: string;
      bundle_path: string;
      diff_summary: string | null;
      validation_json: unknown;
      activated_at: Date | string | null;
      updated_at: Date | string | null;
    }>(
      `
      SELECT version_id, is_active, status, bundle_path, diff_summary,
             validation_json, activated_at, updated_at
      FROM audit.semantic_version_state
      ORDER BY version_id ASC
      `,
    );

    const versions: SemanticVersionState[] = verRes.rows.map((r) => ({
      version_id: r.version_id,
      is_active: Boolean(r.is_active),
      status: r.status,
      bundle_path: r.bundle_path,
      diff_summary: r.diff_summary,
      validation: parseJsonValue<SemanticVersionState['validation']>(r.validation_json, null),
      activated_at: r.activated_at ? toIsoString(r.activated_at) : null,
      updated_at: r.updated_at ? toIsoString(r.updated_at) : null,
    }));

    const activeVersion = versions.find((v) => v.is_active)?.version_id ?? 'v1.0';
    const v11Generated = versions.some((v) => v.version_id === 'v1.1');

    return {
      active_version: activeVersion,
      source_injected: discovered.discovered,
      discovered,
      candidate_v11_generated: v11Generated,
      diffs: v11Generated ? { ...this.cachedDiffs } : {},
      versions,
    };
  }

  // ===========================================================================
  // Public DemoApiClient Methods
  // ===========================================================================

  async health(signal?: AbortSignal) {
    throwIfAborted(signal);
    await this.ensureReady();
    const ver = await this.getActiveVersion(this.pg.getRawDb());
    return {
      status: 'ok',
      postgres: this.pg.isReady(),
      ontop: true,
      semantic_version: ver,
      runtime_mode: 'browser' as const,
    };
  }

  async gridState(signal?: AbortSignal): Promise<GridSnapshot> {
    throwIfAborted(signal);
    await this.ensureReady();
    return this.readGridSnapshotFrom(this.pg.getRawDb());
  }

  async faultScenarios(signal?: AbortSignal) {
    throwIfAborted(signal);
    return {
      scenarios: FAULT_SCENARIOS_LIST.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        load_multiplier: s.load_multiplier,
        tripped_lines: [...s.tripped_lines],
      })),
    };
  }

  async injectFault(
    scenarioId: string,
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; state: GridSnapshot }> {
    throwIfAborted(signal);
    await this.ensureReady();

    const preset = FAULT_SCENARIOS_LIST.find((s) => s.id === scenarioId) ?? FAULT_SCENARIOS_LIST[0];
    const sim = runAcPowerFlow({
      loadMultiplier: preset.load_multiplier,
      trippedLines: [...preset.tripped_lines],
      closedTies: [],
      shedLoads: {},
      v2gDispatch: {},
    });
    if (!sim.converged) {
      throw new Error('故障场景交流潮流计算未收敛，请调整负荷倍率。');
    }

    const state = await this.pg.runTransaction(async (tx) => {
      if (await this.tableExists(tx, 'der', 'v2g_charging_hubs')) {
        await tx.query(
          `UPDATE der.v2g_charging_hubs SET current_discharge_mw = 0.0, row_version = row_version + 1`,
        );
      }
      await persistSimResultToTx(tx, sim, {
        scenarioName: preset.name,
        loadMultiplier: preset.load_multiplier,
        trippedLines: [...preset.tripped_lines],
        closedTies: [],
        shedLoads: {},
        v2gDispatch: {},
        replaceEvents: true,
      });
      return this.readGridSnapshotFrom(tx);
    });

    return {
      result: {
        scenario_name: preset.name,
        load_multiplier: preset.load_multiplier,
        tripped_lines: [...preset.tripped_lines],
        max_loading_percent: sim.max_loading_percent,
        min_vm_pu: sim.min_vm_pu,
        deenergized_buses: sim.deenergized_buses,
        deenergized_critical_buses: sim.deenergized_critical_buses,
        events_count: sim.events.length,
      },
      state,
    };
  }

  async resetSim(
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; state: GridSnapshot }> {
    throwIfAborted(signal);
    await this.ensureReady();

    const { sim, state } = await this.pg.runTransaction(async (tx) => {
      const baselineSim = await seedGridBaselineToTx(tx);
      if (await this.tableExists(tx, 'der', 'v2g_charging_hubs')) {
        await tx.query(
          `UPDATE der.v2g_charging_hubs SET current_discharge_mw = 0.0, row_version = row_version + 1`,
        );
      }
      const nextState = await this.readGridSnapshotFrom(tx);
      return { sim: baselineSim, state: nextState };
    });

    return {
      result: {
        status: 'reset',
        total_load_mw: sim.total_load_mw,
        min_vm_pu: sim.min_vm_pu,
        max_loading_percent: sim.max_loading_percent,
      },
      state,
    };
  }

  async demoReset(
    targetVersion?: string | null,
    signal?: AbortSignal,
  ): Promise<DemoResetResponse> {
    throwIfAborted(signal);
    await this.ensureReady();

    if (targetVersion && targetVersion !== 'v1.0' && targetVersion !== 'v1.1') {
      throw new Error(`Unsupported target_version: ${targetVersion}`);
    }

    const t0 = nowMs();

    const out = await this.pg.runTransaction(async (tx) => {
      const currentVersion = await this.getActiveVersion(tx);
      const simBefore = await this.lockSimState(tx);
      const nextVersion: SemanticVersion =
        targetVersion === 'v1.0' || targetVersion === 'v1.1' ? targetVersion : currentVersion;
      const versionSwitched = nextVersion !== currentVersion;

      if (versionSwitched) {
        await tx.query(
          `
          UPDATE audit.semantic_version_state
          SET is_active = (version_id = $1),
              status = CASE
                  WHEN version_id = $1 THEN 'ACTIVE'
                  WHEN is_active THEN 'ROLLED_BACK'
                  ELSE status
              END,
              activated_at = CASE WHEN version_id = $1 THEN NOW() ELSE activated_at END,
              updated_at = NOW()
          `,
          [nextVersion],
        );
        this.catalog.switchVersion(nextVersion);
      }

      const baselineSim = await seedGridBaselineToTx(tx);
      if (await this.tableExists(tx, 'der', 'v2g_charging_hubs')) {
        await tx.query(
          `UPDATE der.v2g_charging_hubs SET current_discharge_mw = 0.0, row_version = row_version + 1`,
        );
      }

      const simRvAfter = await this.getSimStateRowVersion(tx);
      const opId = generateOpId('RST');
      await this.appendProvRecordInTx(tx, {
        opId,
        actionType: 'demo_reset',
        dbStatus: 'RESET',
        provStatus: 'reset',
        semanticVersion: nextVersion,
        operator: 'dispatcher-01',
        entityUri: 'http://vkg.demo/grid/system/ieee33',
        summary: versionSwitched
          ? `演练复位至健康基态并切回语义版本 ${nextVersion}（保留全部审计链）`
          : '演练复位至健康基态（保留全部审计链）',
        payload: { target_version: targetVersion ?? null },
        beforeState: {
          semantic_version: currentVersion,
          scenario_name: simBefore.scenario_name,
          row_versions: { sim_state: simBefore.row_version },
        },
        afterState: {
          semantic_version: nextVersion,
          scenario_name: '正常稳态运行 (1.00x 基准负荷)',
          row_versions: { sim_state: simRvAfter },
        },
        shaclReport: {
          conforms: true,
          note: 'Demo reset preserved append-only SHA-256 PROV-O audit chain.',
        },
      });

      const state = await this.readGridSnapshotFrom(tx);
      const audit = await this.readAuditFrom(tx, 50);

      return {
        versionSwitched,
        nextVersion,
        baselineSim,
        state,
        audit,
      };
    });

    const evolution = await this.readEvolutionStatusFrom(this.pg.getRawDb());
    const durationMs = Math.max(0, Math.round((nowMs() - t0) * 100) / 100);

    return {
      status: 'ok',
      version_switched: out.versionSwitched,
      semantic_version: out.nextVersion,
      ontop_ready: true,
      duration_ms: durationMs,
      result: {
        status: 'reset',
        total_load_mw: out.baselineSim.total_load_mw,
        min_vm_pu: out.baselineSim.min_vm_pu,
        max_loading_percent: out.baselineSim.max_loading_percent,
      },
      state: out.state,
      evolution,
      audit: out.audit,
    };
  }

  async vkgPresets(
    signal?: AbortSignal,
  ): Promise<{ semantic_version: string; presets: PresetQuery[] }> {
    throwIfAborted(signal);
    await this.ensureReady();
    const activeVersion = await this.getActiveVersion(this.pg.getRawDb());
    const presets: PresetQuery[] = COMPILED_QUERIES_V11.map((q) => ({
      id: q.id,
      title: q.title,
      subtitle: q.description,
      min_version: q.minVersion,
      act: q.act,
      sparql: q.sparql,
    }));
    return { semantic_version: activeVersion, presets };
  }

  async vkgQuery(sparql: string, signal?: AbortSignal): Promise<VkgQueryResult> {
    throwIfAborted(signal);
    await this.ensureReady();

    const activeVersion = await this.getActiveVersion(this.pg.getRawDb());
    if (this.catalog.getActiveVersion() !== activeVersion) {
      this.catalog.switchVersion(activeVersion);
    }

    const compiled = findCompiledQueryBySparql(sparql, activeVersion);
    if (!compiled) {
      throw new Error(
        '当前为纯前端静态模式（Ontop 5.5.0 预编译改写 + 本地 PGlite 实时查询），仅支持执行左侧/上方预置业务 SPARQL 查询；自由编写任意 SPARQL 实时改写仅限 HTTP 后端模式（VITE_RUNTIME_MODE=http）。',
      );
    }

    if (compiled.isEmptyPlan) {
      return {
        sparql: compiled.sparql,
        sql: `-- [${activeVersion}] Ontop 5.5.0 改写为空查询 (EMPTY)：当前版本本体未映射该类，请升级至 v1.1 后重试。\n${compiled.iqPlan}`,
        iq_plan: compiled.iqPlan,
        columns: [...compiled.columns],
        rows: [],
        row_count: 0,
        duration_ms: 0.2,
        semantic_version: activeVersion,
        schemas_touched: [],
        tables_touched: [],
        cross_schema: false,
      };
    }

    const execRes = await this.catalog.executePresetQuery(this.pg, compiled.id);
    return {
      sparql: execRes.sparql,
      sql: execRes.ontopSql,
      iq_plan: compiled.iqPlan,
      columns: execRes.columns,
      rows: execRes.rows,
      row_count: execRes.rowCount,
      duration_ms: execRes.durationMs,
      semantic_version: execRes.semanticVersion,
      schemas_touched: [...compiled.schemasTouched],
      tables_touched: [...compiled.tablesTouched],
      cross_schema: compiled.schemasTouched.length > 1,
    };
  }

  async switchTieLine(
    payload: { line_id: number; close: boolean; operator?: string; reason?: string },
    signal?: AbortSignal,
  ): Promise<ActionResult> {
    throwIfAborted(signal);
    await this.ensureReady();
    const operator = payload.operator ?? 'dispatcher-01';

    return this.pg.runTransaction(async (tx) => {
      const activeVersion = await this.getActiveVersion(tx);
      const simBefore = await this.lockSimState(tx);

      const lineRes = await tx.query<{
        line_id: number;
        name: string;
        is_tie_switch: boolean;
        is_closed: boolean;
        row_version: number;
      }>(
        `
        SELECT l.line_id, l.name, l.is_tie_switch, t.is_closed, t.row_version
        FROM pms.lines l
        JOIN scada.line_telemetry t ON t.line_id = l.line_id
        WHERE l.line_id = $1
        FOR UPDATE OF t
        `,
        [payload.line_id],
      );
      const lineRow = lineRes.rows[0];
      if (!lineRow) {
        await tx.rollback();
        throw new Error(`Line ${payload.line_id} does not exist.`);
      }

      const candidateTies = new Set<number>(simBefore.closed_ties);
      if (payload.close) {
        candidateTies.add(payload.line_id);
      } else {
        candidateTies.delete(payload.line_id);
      }
      const sortedCandidateTies = [...candidateTies].sort((a, b) => a - b);

      const simPreview = runAcPowerFlow({
        loadMultiplier: simBefore.load_multiplier,
        trippedLines: simBefore.tripped_lines,
        closedTies: sortedCandidateTies,
        shedLoads: simBefore.shed_loads,
        v2gDispatch: simBefore.v2g_dispatch,
      });

      const { turtle, valueByPath } = buildTieSwitchDataTurtle({
        lineId: payload.line_id,
        isTieSwitch: Boolean(lineRow.is_tie_switch),
        converged: simPreview.converged,
        maxLoadingPercent: simPreview.max_loading_percent,
        minCriticalVmPu: simPreview.min_critical_vm_pu,
        deenergizedCriticalCount: simPreview.deenergized_critical_buses.length,
      });

      const runtimeShacl = await validateShaclTurtle({
        shapesTurtle: this.getShapesTurtle(activeVersion),
        dataTurtle: turtle,
        failOnWarning: true,
      });
      const shaclReport = convertRuntimeShaclReport(
        runtimeShacl,
        activeVersion,
        'TieSwitchActionShape',
        valueByPath,
      );

      const simulatedMetrics: Record<string, unknown> = {
        converged: simPreview.converged,
        max_loading_percent: simPreview.max_loading_percent,
        min_vm_pu: simPreview.min_vm_pu,
        min_critical_vm_pu: simPreview.min_critical_vm_pu,
        deenergized_buses: simPreview.deenergized_buses,
        deenergized_critical_buses: simPreview.deenergized_critical_buses,
        overloaded_lines: simPreview.overloaded_lines,
      };

      if (!shaclReport.conforms) {
        await tx.rollback();
        return {
          committed: false,
          status: 'REJECTED_SHACL',
          action_type: 'switch_tie_line',
          semantic_version: activeVersion,
          target: lineRow.name,
          simulated_metrics: simulatedMetrics,
          shacl_report: shaclReport,
          prov: null,
          message: 'SHACL 安全护栏拦截：已立即回滚 PGlite 事务，数据库零写入。',
        };
      }

      const opId = generateOpId('TIE');
      const newScenario = payload.close
        ? `${simBefore.scenario_name} → 合环转供 ${lineRow.name}`
        : `${simBefore.scenario_name} → 断开联络 ${lineRow.name}`;

      await persistSimResultToTx(tx, simPreview, {
        scenarioName: newScenario,
        loadMultiplier: simBefore.load_multiplier,
        trippedLines: simBefore.tripped_lines,
        closedTies: sortedCandidateTies,
        shedLoads: simBefore.shed_loads,
        v2gDispatch: simBefore.v2g_dispatch,
        replaceEvents: true,
      });

      const simRvAfter = await this.getSimStateRowVersion(tx);
      const lineRvRes = await tx.query<{ row_version: number }>(
        `SELECT row_version FROM scada.line_telemetry WHERE line_id = $1`,
        [payload.line_id],
      );
      const lineRvAfter = Number(lineRvRes.rows[0]?.row_version ?? 1);

      const beforeState: Record<string, unknown> = {
        sim_state: {
          scenario_name: simBefore.scenario_name,
          load_multiplier: simBefore.load_multiplier,
          tripped_lines: simBefore.tripped_lines,
          closed_ties: simBefore.closed_ties,
          shed_loads: toStringKeyRecord(simBefore.shed_loads),
          v2g_dispatch: toStringKeyRecord(simBefore.v2g_dispatch),
        },
        line_id: payload.line_id,
        is_closed: Boolean(lineRow.is_closed),
        row_versions: {
          sim_state: simBefore.row_version,
          [`line_telemetry_${payload.line_id}`]: Number(lineRow.row_version),
        },
      };

      const afterState: Record<string, unknown> = {
        sim_state: {
          scenario_name: newScenario,
          load_multiplier: simBefore.load_multiplier,
          tripped_lines: simBefore.tripped_lines,
          closed_ties: sortedCandidateTies,
          shed_loads: toStringKeyRecord(simBefore.shed_loads),
          v2g_dispatch: toStringKeyRecord(simBefore.v2g_dispatch),
        },
        line_id: payload.line_id,
        is_closed: Boolean(payload.close),
        simulated_metrics: simulatedMetrics,
        row_versions: {
          sim_state: simRvAfter,
          [`line_telemetry_${payload.line_id}`]: lineRvAfter,
        },
      };

      const prov = await this.appendProvRecordInTx(tx, {
        opId,
        actionType: 'switch_tie_line',
        dbStatus: 'COMMITTED',
        provStatus: 'committed',
        semanticVersion: activeVersion,
        operator,
        entityUri: `http://vkg.demo/grid/line/${payload.line_id}`,
        summary: payload.close
          ? `合环转供 ${lineRow.name}（最高负载 ${simPreview.max_loading_percent.toFixed(2)}%）`
          : `断开联络开关 ${lineRow.name}`,
        payload: {
          line_id: payload.line_id,
          close: payload.close,
          operator,
          reason: payload.reason ?? '',
        },
        beforeState,
        afterState,
        shaclReport: shaclReport as unknown as Record<string, unknown>,
        runtimeShaclReport: runtimeShacl,
      });

      return {
        committed: true,
        status: 'COMMITTED',
        action_type: 'switch_tie_line',
        semantic_version: activeVersion,
        target: lineRow.name,
        simulated_metrics: simulatedMetrics,
        shacl_report: shaclReport,
        prov,
        message: `SHACL 护栏全量通过，已完成 ${lineRow.name} ${payload.close ? '转供合闸' : '分闸'}并写入本地 SHA-256 PROV-O 审计链。`,
      };
    });
  }

  async shedLoad(
    payload: { bus_id: number; shed_mw: number; operator?: string; reason?: string },
    signal?: AbortSignal,
  ): Promise<ActionResult> {
    throwIfAborted(signal);
    await this.ensureReady();
    const operator = payload.operator ?? 'dispatcher-01';

    return this.pg.runTransaction(async (tx) => {
      const activeVersion = await this.getActiveVersion(tx);
      const simBefore = await this.lockSimState(tx);

      const busRes = await tx.query<{
        bus_id: number;
        name: string;
        customer_name: string;
        load_tier: number;
        curtailable_mw: number;
        row_version: number;
      }>(
        `
        SELECT b.bus_id, b.name, b.customer_name, b.load_tier, b.curtailable_mw, t.row_version
        FROM pms.buses b
        JOIN scada.bus_telemetry t ON t.bus_id = b.bus_id
        WHERE b.bus_id = $1
        FOR UPDATE OF t
        `,
        [payload.bus_id],
      );
      const busRow = busRes.rows[0];
      if (!busRow) {
        await tx.rollback();
        throw new Error(`Bus ${payload.bus_id} does not exist.`);
      }

      const candidateShed: Record<number, number> = { ...simBefore.shed_loads };
      const newBusShed = Math.round(((candidateShed[payload.bus_id] ?? 0) + payload.shed_mw) * 1e4) / 1e4;
      const exceedsCurtailable = newBusShed > Number(busRow.curtailable_mw) + 1e-6;
      candidateShed[payload.bus_id] = newBusShed;

      const simPreview = runAcPowerFlow({
        loadMultiplier: simBefore.load_multiplier,
        trippedLines: simBefore.tripped_lines,
        closedTies: simBefore.closed_ties,
        shedLoads: candidateShed,
        v2gDispatch: simBefore.v2g_dispatch,
      });

      const { turtle, valueByPath } = buildLoadShedDataTurtle({
        busId: payload.bus_id,
        loadTier: Number(busRow.load_tier),
        shedMw: payload.shed_mw,
        exceedsCurtailable,
        converged: simPreview.converged,
      });

      const runtimeShacl = await validateShaclTurtle({
        shapesTurtle: this.getShapesTurtle(activeVersion),
        dataTurtle: turtle,
        failOnWarning: true,
      });
      const shaclReport = convertRuntimeShaclReport(
        runtimeShacl,
        activeVersion,
        'LoadShedActionShape',
        valueByPath,
      );

      const simulatedMetrics: Record<string, unknown> = {
        converged: simPreview.converged,
        max_loading_percent: simPreview.max_loading_percent,
        min_vm_pu: simPreview.min_vm_pu,
        min_critical_vm_pu: simPreview.min_critical_vm_pu,
        total_load_mw: simPreview.total_load_mw,
        curtailable_limit_mw: Number(busRow.curtailable_mw),
        target_load_tier: Number(busRow.load_tier),
      };

      if (!shaclReport.conforms) {
        await tx.rollback();
        return {
          committed: false,
          status: 'REJECTED_SHACL',
          action_type: 'shed_noncritical_load',
          semantic_version: activeVersion,
          target: `${busRow.name} (${busRow.customer_name})`,
          simulated_metrics: simulatedMetrics,
          shacl_report: shaclReport,
          prov: null,
          message: 'SHACL 护栏拦截切负荷请求：已回滚 PGlite 事务，数据库零写入。',
        };
      }

      const opId = generateOpId('SHED');
      const newScenario = `${simBefore.scenario_name} → 有序切负荷 B${String(payload.bus_id).padStart(2, '0')} (-${payload.shed_mw.toFixed(2)}MW)`;

      await persistSimResultToTx(tx, simPreview, {
        scenarioName: newScenario,
        loadMultiplier: simBefore.load_multiplier,
        trippedLines: simBefore.tripped_lines,
        closedTies: simBefore.closed_ties,
        shedLoads: candidateShed,
        v2gDispatch: simBefore.v2g_dispatch,
        replaceEvents: true,
      });

      const simRvAfter = await this.getSimStateRowVersion(tx);
      const busRvRes = await tx.query<{ row_version: number }>(
        `SELECT row_version FROM scada.bus_telemetry WHERE bus_id = $1`,
        [payload.bus_id],
      );
      const busRvAfter = Number(busRvRes.rows[0]?.row_version ?? 1);

      const beforeState: Record<string, unknown> = {
        sim_state: {
          scenario_name: simBefore.scenario_name,
          load_multiplier: simBefore.load_multiplier,
          tripped_lines: simBefore.tripped_lines,
          closed_ties: simBefore.closed_ties,
          shed_loads: toStringKeyRecord(simBefore.shed_loads),
          v2g_dispatch: toStringKeyRecord(simBefore.v2g_dispatch),
        },
        bus_id: payload.bus_id,
        row_versions: {
          sim_state: simBefore.row_version,
          [`bus_telemetry_${payload.bus_id}`]: Number(busRow.row_version),
        },
      };

      const afterState: Record<string, unknown> = {
        sim_state: {
          scenario_name: newScenario,
          load_multiplier: simBefore.load_multiplier,
          tripped_lines: simBefore.tripped_lines,
          closed_ties: simBefore.closed_ties,
          shed_loads: toStringKeyRecord(candidateShed),
          v2g_dispatch: toStringKeyRecord(simBefore.v2g_dispatch),
        },
        bus_id: payload.bus_id,
        simulated_metrics: simulatedMetrics,
        row_versions: {
          sim_state: simRvAfter,
          [`bus_telemetry_${payload.bus_id}`]: busRvAfter,
        },
      };

      const prov = await this.appendProvRecordInTx(tx, {
        opId,
        actionType: 'shed_noncritical_load',
        dbStatus: 'COMMITTED',
        provStatus: 'committed',
        semanticVersion: activeVersion,
        operator,
        entityUri: `http://vkg.demo/grid/bus/${payload.bus_id}`,
        summary: `有序削峰 ${busRow.customer_name} -${payload.shed_mw.toFixed(2)} MW`,
        payload: {
          bus_id: payload.bus_id,
          shed_mw: payload.shed_mw,
          operator,
          reason: payload.reason ?? '',
        },
        beforeState,
        afterState,
        shaclReport: shaclReport as unknown as Record<string, unknown>,
        runtimeShaclReport: runtimeShacl,
      });

      return {
        committed: true,
        status: 'COMMITTED',
        action_type: 'shed_noncritical_load',
        semantic_version: activeVersion,
        target: `${busRow.name} (${busRow.customer_name})`,
        simulated_metrics: simulatedMetrics,
        shacl_report: shaclReport,
        prov,
        message: `已完成非关键负荷 ${busRow.customer_name} 切除 ${payload.shed_mw.toFixed(2)} MW，并记录本地 SHA-256 PROV-O 审计链。`,
      };
    });
  }

  async dispatchWorkOrder(
    payload: {
      target_line_id: number | null;
      target_bus_id: number | null;
      crew_id: string;
      part_id: string | null;
      part_qty: number;
      priority: 'P1' | 'P2' | 'P3';
      summary: string;
      operator?: string;
    },
    signal?: AbortSignal,
  ): Promise<ActionResult> {
    throwIfAborted(signal);
    await this.ensureReady();
    const operator = payload.operator ?? 'dispatcher-01';
    const orderId = `WO-${randomHex(4)}`;

    return this.pg.runTransaction(async (tx) => {
      const activeVersion = await this.getActiveVersion(tx);

      const crewRes = await tx.query<{
        crew_id: string;
        name: string;
        on_duty: boolean;
        available: boolean;
        row_version: number;
      }>(
        `SELECT crew_id, name, on_duty, available, row_version FROM erp.crews WHERE crew_id = $1 FOR UPDATE`,
        [payload.crew_id],
      );
      const crewRow = crewRes.rows[0];
      if (!crewRow) {
        await tx.rollback();
        throw new Error(`Crew ${payload.crew_id} does not exist.`);
      }

      let partName: string | null = null;
      let stockBefore = 0;
      let partRvBefore = 0;
      let sufficientStock = true;
      if (payload.part_id) {
        const partRes = await tx.query<{
          part_id: string;
          name: string;
          stock_qty: number;
          row_version: number;
        }>(
          `SELECT part_id, name, stock_qty, row_version FROM erp.spare_parts WHERE part_id = $1 FOR UPDATE`,
          [payload.part_id],
        );
        const partRow = partRes.rows[0];
        if (!partRow) {
          await tx.rollback();
          throw new Error(`Spare part ${payload.part_id} does not exist.`);
        }
        partName = partRow.name;
        stockBefore = Number(partRow.stock_qty);
        partRvBefore = Number(partRow.row_version);
        sufficientStock = stockBefore >= payload.part_qty;
      }

      const { turtle, valueByPath } = buildWorkOrderDataTurtle({
        orderId,
        crewOnDuty: Boolean(crewRow.on_duty),
        crewAvailable: Boolean(crewRow.available),
        sufficientSpareStock: sufficientStock,
        partQty: payload.part_qty,
      });

      const runtimeShacl = await validateShaclTurtle({
        shapesTurtle: this.getShapesTurtle(activeVersion),
        dataTurtle: turtle,
        failOnWarning: true,
      });
      const shaclReport = convertRuntimeShaclReport(
        runtimeShacl,
        activeVersion,
        'MaintenanceOrderActionShape',
        valueByPath,
      );

      const simulatedMetrics: Record<string, unknown> = {
        crew_id: payload.crew_id,
        crew_name: crewRow.name,
        crew_on_duty: Boolean(crewRow.on_duty),
        crew_available: Boolean(crewRow.available),
        part_id: payload.part_id,
        part_name: partName,
        stock_before: stockBefore,
        requested_qty: payload.part_qty,
      };

      if (!shaclReport.conforms) {
        await tx.rollback();
        return {
          committed: false,
          status: 'REJECTED_SHACL',
          action_type: 'dispatch_maintenance_order',
          semantic_version: activeVersion,
          target: `${crewRow.name} / ${partName ?? '无备件'}`,
          simulated_metrics: simulatedMetrics,
          shacl_report: shaclReport,
          prov: null,
          message: 'SHACL 护栏拦截检修派单：已回滚 PGlite 事务，数据库零写入。',
        };
      }

      const opId = generateOpId('WO');
      await tx.query(
        `
        INSERT INTO erp.work_orders
            (order_id, target_line_id, target_bus_id, crew_id, part_id, part_qty,
             priority, status, summary, row_version)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'DISPATCHED', $8, 1)
        `,
        [
          orderId,
          payload.target_line_id,
          payload.target_bus_id,
          payload.crew_id,
          payload.part_id,
          payload.part_qty,
          payload.priority,
          payload.summary,
        ],
      );

      const crewUpd = await tx.query<{ row_version: number }>(
        `UPDATE erp.crews SET available = FALSE, row_version = row_version + 1 WHERE crew_id = $1 RETURNING row_version`,
        [payload.crew_id],
      );
      const crewRvAfter = Number(crewUpd.rows[0]?.row_version ?? 1);

      let partRvAfter = partRvBefore;
      let stockAfter = stockBefore;
      if (payload.part_id && payload.part_qty > 0) {
        const partUpd = await tx.query<{ stock_qty: number; row_version: number }>(
          `
          UPDATE erp.spare_parts
          SET stock_qty = stock_qty - $1, row_version = row_version + 1
          WHERE part_id = $2
          RETURNING stock_qty, row_version
          `,
          [payload.part_qty, payload.part_id],
        );
        stockAfter = Number(partUpd.rows[0]?.stock_qty ?? stockBefore);
        partRvAfter = Number(partUpd.rows[0]?.row_version ?? partRvBefore);
      }

      const beforeState: Record<string, unknown> = {
        order_id: orderId,
        crew_id: payload.crew_id,
        crew_available: Boolean(crewRow.available),
        part_id: payload.part_id,
        part_qty: payload.part_qty,
        stock_qty: stockBefore,
        row_versions: {
          crew: Number(crewRow.row_version),
          part: partRvBefore,
        },
      };

      const afterState: Record<string, unknown> = {
        order_id: orderId,
        crew_id: payload.crew_id,
        crew_available: false,
        part_id: payload.part_id,
        part_qty: payload.part_qty,
        stock_qty: stockAfter,
        row_versions: {
          work_order: 1,
          crew: crewRvAfter,
          part: partRvAfter,
        },
      };

      const prov = await this.appendProvRecordInTx(tx, {
        opId,
        actionType: 'dispatch_maintenance_order',
        dbStatus: 'COMMITTED',
        provStatus: 'committed',
        semanticVersion: activeVersion,
        operator,
        entityUri: `http://vkg.demo/grid/workorder/${orderId}`,
        summary: `派发抢修工单 ${orderId} 至 ${crewRow.name}`,
        payload: { ...payload, operator },
        beforeState,
        afterState,
        shaclReport: shaclReport as unknown as Record<string, unknown>,
        runtimeShaclReport: runtimeShacl,
      });

      return {
        committed: true,
        status: 'COMMITTED',
        action_type: 'dispatch_maintenance_order',
        semantic_version: activeVersion,
        target: `${orderId} (${crewRow.name})`,
        simulated_metrics: { ...simulatedMetrics, stock_after: stockAfter, order_id: orderId },
        shacl_report: shaclReport,
        prov,
        message: `已派发抢修工单 ${orderId} 至 ${crewRow.name} 并扣减备件库存，本地 SHA-256 PROV-O 已存证。`,
      };
    });
  }

  async dispatchV2G(
    payload: { hub_id: string; discharge_mw: number; operator?: string; reason?: string },
    signal?: AbortSignal,
  ): Promise<ActionResult> {
    throwIfAborted(signal);
    await this.ensureReady();
    const operator = payload.operator ?? 'dispatcher-01';

    return this.pg.runTransaction(async (tx) => {
      const activeVersion = await this.getActiveVersion(tx);
      if (activeVersion !== 'v1.1') {
        await tx.rollback();
        throw new Error('V2G 反向放电动作要求当前语义版本为 v1.1（请先完成动态本体在线演化）。');
      }
      if (!(await this.tableExists(tx, 'der', 'v2g_charging_hubs'))) {
        await tx.rollback();
        throw new Error('数据源表 der.v2g_charging_hubs 尚未接入。');
      }

      const simBefore = await this.lockSimState(tx);
      const hubRes = await tx.query<{
        hub_id: string;
        name: string;
        connected_bus_id: number;
        max_discharge_mw: number;
        current_discharge_mw: number;
        soc_percent: number;
        hub_status: string;
        row_version: number;
      }>(
        `
        SELECT hub_id, name, connected_bus_id, max_discharge_mw, current_discharge_mw,
               soc_percent, hub_status, row_version
        FROM der.v2g_charging_hubs
        WHERE hub_id = $1
        FOR UPDATE
        `,
        [payload.hub_id],
      );
      const hubRow = hubRes.rows[0];
      if (!hubRow) {
        await tx.rollback();
        throw new Error(`V2G Hub ${payload.hub_id} does not exist.`);
      }

      const busId = Number(hubRow.connected_bus_id);
      const maxMw = Number(hubRow.max_discharge_mw);
      const curMw = Number(hubRow.current_discharge_mw);
      const socPct = Number(hubRow.soc_percent);
      const exceedsMax = payload.discharge_mw > maxMw + 1e-6;
      const hubOnline = String(hubRow.hub_status).toUpperCase() === 'ONLINE';

      const candidateV2g: Record<number, number> = { ...simBefore.v2g_dispatch };
      candidateV2g[busId] = Math.round(payload.discharge_mw * 1e4) / 1e4;

      const simPreview = runAcPowerFlow({
        loadMultiplier: simBefore.load_multiplier,
        trippedLines: simBefore.tripped_lines,
        closedTies: simBefore.closed_ties,
        shedLoads: simBefore.shed_loads,
        v2gDispatch: candidateV2g,
      });

      const { turtle, valueByPath } = buildV2GDischargeDataTurtle({
        hubId: payload.hub_id,
        socPercent: socPct,
        exceedsMaxDischarge: exceedsMax,
        hubOnline,
        converged: simPreview.converged,
      });

      const runtimeShacl = await validateShaclTurtle({
        shapesTurtle: this.getShapesTurtle(activeVersion),
        dataTurtle: turtle,
        failOnWarning: true,
      });
      const shaclReport = convertRuntimeShaclReport(
        runtimeShacl,
        activeVersion,
        'V2GDischargeActionShape',
        valueByPath,
      );

      const busVmAfter = simPreview.buses.find((b) => b.bus_id === busId)?.vm_pu ?? 0.0;
      const simulatedMetrics: Record<string, unknown> = {
        hub_id: payload.hub_id,
        hub_name: hubRow.name,
        connected_bus_id: busId,
        soc_percent: socPct,
        max_discharge_mw: maxMw,
        requested_discharge_mw: payload.discharge_mw,
        bus_vm_pu_after: busVmAfter,
        max_loading_percent: simPreview.max_loading_percent,
        min_critical_vm_pu: simPreview.min_critical_vm_pu,
      };

      if (!shaclReport.conforms) {
        await tx.rollback();
        return {
          committed: false,
          status: 'REJECTED_SHACL',
          action_type: 'dispatch_v2g_discharge',
          semantic_version: activeVersion,
          target: `${hubRow.name} (SOC ${socPct.toFixed(1)}%)`,
          simulated_metrics: simulatedMetrics,
          shacl_report: shaclReport,
          prov: null,
          message: 'v1.1 SHACL 护栏拦截 V2G 反向放电：已回滚 PGlite 事务，数据库零写入。',
        };
      }

      const opId = generateOpId('V2G');
      const hubUpd = await tx.query<{ row_version: number }>(
        `
        UPDATE der.v2g_charging_hubs
        SET current_discharge_mw = $1, row_version = row_version + 1
        WHERE hub_id = $2
        RETURNING row_version
        `,
        [payload.discharge_mw, payload.hub_id],
      );
      const hubRvAfter = Number(hubUpd.rows[0]?.row_version ?? 1);

      const newScenario = `${simBefore.scenario_name} → V2G反向支撑 ${hubRow.name} (+${payload.discharge_mw.toFixed(2)}MW)`;
      await persistSimResultToTx(tx, simPreview, {
        scenarioName: newScenario,
        loadMultiplier: simBefore.load_multiplier,
        trippedLines: simBefore.tripped_lines,
        closedTies: simBefore.closed_ties,
        shedLoads: simBefore.shed_loads,
        v2gDispatch: candidateV2g,
        replaceEvents: true,
      });
      const simRvAfter = await this.getSimStateRowVersion(tx);

      const beforeState: Record<string, unknown> = {
        sim_state: {
          scenario_name: simBefore.scenario_name,
          load_multiplier: simBefore.load_multiplier,
          tripped_lines: simBefore.tripped_lines,
          closed_ties: simBefore.closed_ties,
          shed_loads: toStringKeyRecord(simBefore.shed_loads),
          v2g_dispatch: toStringKeyRecord(simBefore.v2g_dispatch),
        },
        hub_id: payload.hub_id,
        current_discharge_mw: curMw,
        row_versions: {
          sim_state: simBefore.row_version,
          v2g_hub: Number(hubRow.row_version),
        },
      };

      const afterState: Record<string, unknown> = {
        sim_state: {
          scenario_name: newScenario,
          load_multiplier: simBefore.load_multiplier,
          tripped_lines: simBefore.tripped_lines,
          closed_ties: simBefore.closed_ties,
          shed_loads: toStringKeyRecord(simBefore.shed_loads),
          v2g_dispatch: toStringKeyRecord(candidateV2g),
        },
        hub_id: payload.hub_id,
        current_discharge_mw: payload.discharge_mw,
        row_versions: {
          sim_state: simRvAfter,
          v2g_hub: hubRvAfter,
        },
      };

      const prov = await this.appendProvRecordInTx(tx, {
        opId,
        actionType: 'dispatch_v2g_discharge',
        dbStatus: 'COMMITTED',
        provStatus: 'committed',
        semanticVersion: activeVersion,
        operator,
        entityUri: `http://vkg.demo/grid/v2g/${payload.hub_id}`,
        summary: `V2G 反向放电 ${hubRow.name} +${payload.discharge_mw.toFixed(2)} MW (B${String(busId).padStart(2, '0')} → ${busVmAfter.toFixed(4)} pu)`,
        payload: {
          hub_id: payload.hub_id,
          discharge_mw: payload.discharge_mw,
          operator,
          reason: payload.reason ?? '',
        },
        beforeState,
        afterState,
        shaclReport: shaclReport as unknown as Record<string, unknown>,
        runtimeShaclReport: runtimeShacl,
      });

      return {
        committed: true,
        status: 'COMMITTED',
        action_type: 'dispatch_v2g_discharge',
        semantic_version: activeVersion,
        target: `${hubRow.name} (B${String(busId).padStart(2, '0')})`,
        simulated_metrics: simulatedMetrics,
        shacl_report: shaclReport,
        prov,
        message: `v1.1 SHACL 护栏通过：${hubRow.name} 已启动 ${payload.discharge_mw.toFixed(2)} MW 反向放电并抬升母线电压至 ${busVmAfter.toFixed(4)} p.u.。`,
      };
    });
  }

  async audit(limit = 50, signal?: AbortSignal): Promise<AuditResponse> {
    throwIfAborted(signal);
    await this.ensureReady();
    return this.readAuditFrom(this.pg.getRawDb(), limit);
  }

  async rollbackOp(
    opId: string,
    operator = 'dispatcher-01',
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; state: GridSnapshot }> {
    throwIfAborted(signal);
    await this.ensureReady();

    return this.pg.runTransaction(async (tx) => {
      const activeVersion = await this.getActiveVersion(tx);
      const opRes = await tx.query<{
        seq_id: number | bigint;
        op_id: string;
        action_type: string;
        status: string;
        rolled_back: boolean;
        entity_uri: string;
        before_state_json: unknown;
        after_state_json: unknown;
      }>(
        `
        SELECT seq_id, op_id, action_type, status, rolled_back, entity_uri,
               before_state_json, after_state_json
        FROM audit.prov_operations
        WHERE op_id = $1
        FOR UPDATE
        `,
        [opId],
      );
      const opRow = opRes.rows[0];
      if (!opRow) {
        await tx.rollback();
        throw new Error(`Operation ${opId} not found.`);
      }
      if (opRow.status !== 'COMMITTED') {
        await tx.rollback();
        throw new Error(`操作 ${opId} 状态为 ${opRow.status}，不可撤回。`);
      }
      if (opRow.rolled_back) {
        await tx.rollback();
        throw new Error(`操作 ${opId} 已经被撤回过，无法重复撤回。`);
      }

      const resetRes = await tx.query<{ max_seq: number | string | null }>(
        `SELECT MAX(seq_id) AS max_seq FROM audit.prov_operations WHERE status = 'RESET' OR action_type = 'demo_reset'`,
      );
      const lastResetSeq = Number(resetRes.rows[0]?.max_seq ?? 0);
      if (Number(opRow.seq_id) <= lastResetSeq) {
        await tx.rollback();
        throw new Error(`操作 ${opId} 发生在演练复位之前，已被复位基线覆盖，无法撤回。`);
      }

      const beforeState = parseJsonValue<Record<string, unknown>>(opRow.before_state_json, {});
      const afterState = parseJsonValue<Record<string, unknown>>(opRow.after_state_json, {});
      const expectedRv = (afterState.row_versions ?? {}) as Record<string, number>;
      let restoredAfter: Record<string, unknown>;

      if (
        opRow.action_type === 'switch_tie_line' ||
        opRow.action_type === 'shed_noncritical_load' ||
        opRow.action_type === 'dispatch_v2g_discharge'
      ) {
        const simNow = await this.lockSimState(tx);
        const expectedSimState = afterState.sim_state as
          | {
              load_multiplier?: number;
              tripped_lines?: number[];
              closed_ties?: number[];
              shed_loads?: Record<string, number>;
              v2g_dispatch?: Record<string, number>;
            }
          | undefined;

        let versionMatches = simNow.row_version === expectedRv.sim_state;
        let matchedByChainedRollback = false;
        if (!versionMatches && expectedSimState) {
          // Allow strict reverse-order chained rollback if no newer active grid op remains
          // and live sim_state still matches both the latest sim rollback version and this op's after_state.
          const newerActive = await tx.query<{ cnt: number | string }>(
            `
            SELECT COUNT(*) AS cnt
            FROM audit.prov_operations
            WHERE seq_id > $1
              AND seq_id > $2
              AND status = 'COMMITTED'
              AND rolled_back = FALSE
              AND action_type IN ('switch_tie_line', 'shed_noncritical_load', 'dispatch_v2g_discharge')
            `,
            [Number(opRow.seq_id), lastResetSeq],
          );
          const rbRes = await tx.query<{ after_state_json: unknown }>(
            `
            SELECT after_state_json
            FROM audit.prov_operations
            WHERE seq_id > $1
              AND status = 'ROLLED_BACK'
              AND action_type = 'rollback'
              AND payload_json->>'original_action_type' IN ('switch_tie_line', 'shed_noncritical_load', 'dispatch_v2g_discharge')
            ORDER BY seq_id DESC
            LIMIT 1
            `,
            [Number(opRow.seq_id)],
          );
          const rbAfter = parseJsonValue<Record<string, unknown>>(rbRes.rows[0]?.after_state_json, {});
          const rbSimRv = (rbAfter.row_versions as { sim_state?: number } | undefined)?.sim_state;
          const sameState = simStateMatchesExpected(simNow, expectedSimState);
          if (
            Number(newerActive.rows[0]?.cnt ?? 1) === 0 &&
            typeof rbSimRv === 'number' &&
            simNow.row_version === rbSimRv &&
            sameState
          ) {
            versionMatches = true;
            matchedByChainedRollback = true;
          }
        }

        if (!versionMatches) {
          await tx.rollback();
          throw new Error(
            `行版本冲突：scada.sim_state 当前版本 ${simNow.row_version} ≠ 记录版本 ${expectedRv.sim_state}。已有更新操作生效，请先按逆序撤回最新操作。`,
          );
        }

        if (opRow.action_type === 'switch_tie_line') {
          const lineId = Number(beforeState.line_id);
          const curRes = await tx.query<{ row_version: number }>(
            `SELECT row_version FROM scada.line_telemetry WHERE line_id = $1 FOR UPDATE`,
            [lineId],
          );
          const curRv = Number(curRes.rows[0]?.row_version ?? -1);
          if (!matchedByChainedRollback && curRv !== expectedRv[`line_telemetry_${lineId}`]) {
            await tx.rollback();
            throw new Error(
              `行版本冲突：scada.line_telemetry(${lineId}) 当前版本 ${curRv} ≠ ${expectedRv[`line_telemetry_${lineId}`]}。`,
            );
          }
        } else if (opRow.action_type === 'shed_noncritical_load') {
          const busId = Number(beforeState.bus_id);
          const curRes = await tx.query<{ row_version: number }>(
            `SELECT row_version FROM scada.bus_telemetry WHERE bus_id = $1 FOR UPDATE`,
            [busId],
          );
          const curRv = Number(curRes.rows[0]?.row_version ?? -1);
          if (!matchedByChainedRollback && curRv !== expectedRv[`bus_telemetry_${busId}`]) {
            await tx.rollback();
            throw new Error(
              `行版本冲突：scada.bus_telemetry(${busId}) 当前版本 ${curRv} ≠ ${expectedRv[`bus_telemetry_${busId}`]}。`,
            );
          }
        } else if (opRow.action_type === 'dispatch_v2g_discharge') {
          const hubId = String(beforeState.hub_id);
          const curRes = await tx.query<{ current_discharge_mw: number; row_version: number }>(
            `SELECT current_discharge_mw, row_version FROM der.v2g_charging_hubs WHERE hub_id = $1 FOR UPDATE`,
            [hubId],
          );
          const hubRow = curRes.rows[0];
          const curRv = Number(hubRow?.row_version ?? -1);
          if (!hubRow) {
            await tx.rollback();
            throw new Error(`行版本冲突：der.v2g_charging_hubs(${hubId}) 不存在。`);
          }
          if (!matchedByChainedRollback && curRv !== expectedRv.v2g_hub) {
            await tx.rollback();
            throw new Error(
              `行版本冲突：der.v2g_charging_hubs(${hubId}) 当前版本 ${curRv} ≠ ${expectedRv.v2g_hub}。`,
            );
          }
          if (
            matchedByChainedRollback &&
            Math.abs(Number(hubRow.current_discharge_mw) - Number(afterState.current_discharge_mw ?? 0)) >= 1e-6
          ) {
            await tx.rollback();
            throw new Error(
              `行版本冲突：der.v2g_charging_hubs(${hubId}) 当前放电功率已被后续操作修改。`,
            );
          }
          await tx.query(
            `UPDATE der.v2g_charging_hubs SET current_discharge_mw = $1, row_version = row_version + 1 WHERE hub_id = $2`,
            [Number(beforeState.current_discharge_mw ?? 0), hubId],
          );
        }

        const prevSim = beforeState.sim_state as {
          scenario_name: string;
          load_multiplier: number;
          tripped_lines: number[];
          closed_ties: number[];
          shed_loads: Record<string, number>;
          v2g_dispatch: Record<string, number>;
        };
        const restoredSim = runAcPowerFlow({
          loadMultiplier: Number(prevSim.load_multiplier),
          trippedLines: prevSim.tripped_lines.map(Number),
          closedTies: prevSim.closed_ties.map(Number),
          shedLoads: toNumberRecord(prevSim.shed_loads),
          v2gDispatch: toNumberRecord(prevSim.v2g_dispatch),
        });
        await persistSimResultToTx(tx, restoredSim, {
          scenarioName: String(prevSim.scenario_name),
          loadMultiplier: Number(prevSim.load_multiplier),
          trippedLines: prevSim.tripped_lines.map(Number),
          closedTies: prevSim.closed_ties.map(Number),
          shedLoads: toNumberRecord(prevSim.shed_loads),
          v2gDispatch: toNumberRecord(prevSim.v2g_dispatch),
          replaceEvents: true,
        });
        restoredAfter = {
          restored_from: opId,
          sim_state: prevSim,
          row_versions: { sim_state: await this.getSimStateRowVersion(tx) },
        };
      } else if (opRow.action_type === 'dispatch_maintenance_order') {
        const orderId = String(beforeState.order_id);
        const crewId = String(beforeState.crew_id);
        const partId = beforeState.part_id ? String(beforeState.part_id) : null;
        const partQty = Number(beforeState.part_qty ?? 0);

        const newerWoRes = await tx.query<{ cnt: number | string }>(
          `
          SELECT COUNT(*) AS cnt
          FROM audit.prov_operations
          WHERE seq_id > $1
            AND seq_id > $2
            AND status = 'COMMITTED'
            AND rolled_back = FALSE
            AND action_type = 'dispatch_maintenance_order'
            AND (
              before_state_json->>'crew_id' = $3
              OR ($4::text IS NOT NULL AND $5::int > 0 AND before_state_json->>'part_id' = $4)
            )
          `,
          [Number(opRow.seq_id), lastResetSeq, crewId, partId, partQty],
        );
        const noNewerWoOverlap = Number(newerWoRes.rows[0]?.cnt ?? 0) === 0;

        const woRes = await tx.query<{ status: string; row_version: number }>(
          `SELECT status, row_version FROM erp.work_orders WHERE order_id = $1 FOR UPDATE`,
          [orderId],
        );
        const woRow = woRes.rows[0];
        if (!woRow || woRow.status !== 'DISPATCHED' || Number(woRow.row_version) !== expectedRv.work_order) {
          await tx.rollback();
          throw new Error(`行版本冲突：erp.work_orders(${orderId}) 已被修改。`);
        }

        const crewRes = await tx.query<{ available: boolean; row_version: number }>(
          `SELECT available, row_version FROM erp.crews WHERE crew_id = $1 FOR UPDATE`,
          [crewId],
        );
        const crewRow = crewRes.rows[0];
        const crewMatches = Boolean(
          crewRow &&
            (Number(crewRow.row_version) === expectedRv.crew ||
              (noNewerWoOverlap && crewRow.available === false)),
        );
        if (!crewMatches) {
          await tx.rollback();
          throw new Error(`行版本冲突：erp.crews(${crewId}) 已被后续操作修改。`);
        }

        if (partId && partQty > 0) {
          const partRes = await tx.query<{ stock_qty: number; row_version: number }>(
            `SELECT stock_qty, row_version FROM erp.spare_parts WHERE part_id = $1 FOR UPDATE`,
            [partId],
          );
          const partRow = partRes.rows[0];
          const partMatches = Boolean(
            partRow &&
              (Number(partRow.row_version) === expectedRv.part ||
                (noNewerWoOverlap && Number(partRow.stock_qty) === Number(afterState.stock_qty ?? -1))),
          );
          if (!partMatches) {
            await tx.rollback();
            throw new Error(`行版本冲突：erp.spare_parts(${partId}) 库存已被后续操作修改。`);
          }
        }

        await tx.query(
          `UPDATE erp.work_orders SET status = 'CANCELLED', updated_at = NOW(), row_version = row_version + 1 WHERE order_id = $1`,
          [orderId],
        );
        await tx.query(
          `UPDATE erp.crews SET available = $1, row_version = row_version + 1 WHERE crew_id = $2`,
          [Boolean(beforeState.crew_available), crewId],
        );
        if (partId && partQty > 0) {
          await tx.query(
            `UPDATE erp.spare_parts SET stock_qty = stock_qty + $1, row_version = row_version + 1 WHERE part_id = $2`,
            [partQty, partId],
          );
        }

        restoredAfter = {
          restored_from: opId,
          order_id: orderId,
          order_status: 'CANCELLED',
          crew_available: Boolean(beforeState.crew_available),
          restored_part_qty: partQty,
        };
      } else {
        await tx.rollback();
        throw new Error(`不支持撤回的操作类型：${opRow.action_type}`);
      }

      await tx.query(`UPDATE audit.prov_operations SET rolled_back = TRUE WHERE op_id = $1`, [
        opId,
      ]);

      const rbOpId = generateOpId('RB');
      const prov = await this.appendProvRecordInTx(tx, {
        opId: rbOpId,
        actionType: 'rollback',
        dbStatus: 'ROLLED_BACK',
        provStatus: 'rolled_back',
        semanticVersion: activeVersion,
        operator,
        entityUri: opRow.entity_uri,
        summary: `核对行版本并撤回操作 ${opId}（${opRow.action_type}）`,
        payload: { rollback_target_op_id: opId, original_action_type: opRow.action_type },
        beforeState: afterState,
        afterState: restoredAfter,
        shaclReport: { conforms: true, note: 'Row version verified; state restored atomically in PGlite.' },
        parentOpId: opId,
      });

      const state = await this.readGridSnapshotFrom(tx);
      return {
        result: {
          rolled_back: true,
          target_op_id: opId,
          rollback_op_id: rbOpId,
          prov,
          message: `已完成行版本核对并撤回操作 ${opId}，追加撤回溯源记录 ${rbOpId}。`,
        },
        state,
      };
    });
  }

  async evolutionStatus(signal?: AbortSignal): Promise<EvolutionStatus> {
    throwIfAborted(signal);
    await this.ensureReady();
    return this.readEvolutionStatusFrom(this.pg.getRawDb());
  }

  async evolutionInjectSource(
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus; state: GridSnapshot }> {
    throwIfAborted(signal);
    await this.ensureReady();

    const state = await this.pg.runTransaction(async (tx) => {
      await injectV2gHubsToTx(tx);
      return this.readGridSnapshotFrom(tx);
    });
    const evolution = await this.readEvolutionStatusFrom(this.pg.getRawDb());

    return {
      result: {
        schema: 'der',
        table: 'v2g_charging_hubs',
        rows_seeded: INITIAL_V2G_HUBS.length,
        hubs: INITIAL_V2G_HUBS.map((h) => ({
          hub_id: h[0],
          name: h[1],
          connected_bus_id: h[2],
          max_discharge_mw: h[4],
          soc_percent: h[6],
          hub_status: h[8],
        })),
      },
      evolution,
      state,
    };
  }

  async evolutionDiscover(
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus }> {
    throwIfAborted(signal);
    await this.ensureReady();

    const schemaInfo = await this.pg.introspectSchema('der');
    const v2gTable = schemaInfo.tables.find((t) => t.name === 'v2g_charging_hubs');
    if (!v2gTable) {
      throw new Error('尚未发现新数据源表 `der.v2g_charging_hubs`，请先执行「写入 V2G 新业务数据」。');
    }

    const colSet = new Set(v2gTable.columns.map((c) => c.name));
    const missing = REQUIRED_V2G_COLUMNS.filter((c) => !colSet.has(c));
    if (missing.length > 0) {
      throw new Error(`表 \`der.v2g_charging_hubs\` 缺少必要字段：${missing.join(', ')}`);
    }

    const diffSummary =
      `Discovered ${v2gTable.schema}.${v2gTable.name} (${v2gTable.columns.length} cols) ` +
      `-> +cim:V2GChargingHub, +map:V2GChargingHubMap, +grid:V2GDischargeActionShape (SOC >= 20%)`;

    await this.pg.runTransaction(async (tx) => {
      await tx.query(
        `
        INSERT INTO audit.semantic_version_state
            (version_id, is_active, status, bundle_path, diff_summary, validation_json, updated_at)
        VALUES ('v1.1', FALSE, 'CANDIDATE', 'semantic/v1.1', $1, NULL, NOW())
        ON CONFLICT (version_id) DO UPDATE SET
            status = CASE WHEN audit.semantic_version_state.is_active THEN 'ACTIVE' ELSE 'CANDIDATE' END,
            bundle_path = EXCLUDED.bundle_path,
            diff_summary = EXCLUDED.diff_summary,
            updated_at = NOW()
        `,
        [diffSummary],
      );
    });

    const evolution = await this.readEvolutionStatusFrom(this.pg.getRawDb());
    return {
      result: {
        candidate_version: 'v1.1',
        bundle_path: 'semantic/v1.1',
        discovered: evolution.discovered,
        diff_summary: diffSummary,
        diffs: evolution.diffs,
      },
      evolution,
    };
  }

  async evolutionValidate(
    versionId = 'v1.1',
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus }> {
    throwIfAborted(signal);
    await this.ensureReady();

    if (versionId !== 'v1.0' && versionId !== 'v1.1') {
      throw new Error(`Unsupported version: ${versionId}`);
    }

    const targetBundle = this.catalog.getBundle(versionId);
    if (!targetBundle) {
      throw new Error(`Semantic bundle ${versionId} not registered in SemanticCatalog.`);
    }

    // 1. Verify raw semantic artifact SHA-256 digests + live PGlite SQL execution probe
    const liveOntologyHash = sha256Hex(targetBundle.ontologyTurtle);
    const liveMappingHash = sha256Hex(targetBundle.mappingTurtle);
    const hashMatched =
      liveOntologyHash === targetBundle.ontologySha256 &&
      liveMappingHash === targetBundle.mappingSha256;

    let sqlProbeOk = false;
    let sqlProbeRows = 0;
    let sqlProbeNote = '';
    try {
      const probeQuery =
        versionId === 'v1.1'
          ? targetBundle.queries.v2g_charging_hubs_v11
          : targetBundle.queries.critical_line_impact;
      const probeRes = await this.pg.query(probeQuery.executedSql);
      sqlProbeRows = probeRes.rows.length;
      sqlProbeOk = versionId === 'v1.1' ? sqlProbeRows > 0 : true;
      sqlProbeNote = `PGlite live probe (${probeQuery.id}) returned ${sqlProbeRows} rows`;
    } catch (err) {
      sqlProbeOk = false;
      sqlProbeNote = err instanceof Error ? err.message : String(err);
    }

    const ontopOk = hashMatched && sqlProbeOk;
    const ontopOutput = [
      `Precompiled Ontop artifact check (${targetBundle.ontopVersion}): ${hashMatched ? 'SHA-256 VERIFIED' : 'HASH MISMATCH'}`,
      `ontology.ttl sha256=${liveOntologyHash.slice(0, 16)}…`,
      `mapping.ttl sha256=${liveMappingHash.slice(0, 16)}…`,
      sqlProbeNote,
      ontopOk ? 'Validation completed' : 'Validation failed',
    ].join('\n');

    // 2. Real shacl-engine@0.1.5 positive/negative self-test (`failOnWarning: true`)
    const posData = buildV2GDischargeDataTurtle({
      hubId: 'HUB-HOSP-01',
      socPercent: 78.0,
      exceedsMaxDischarge: false,
      hubOnline: true,
      converged: true,
    });
    const negData = buildV2GDischargeDataTurtle({
      hubId: 'HUB-SOUTH-03',
      socPercent: 14.0,
      exceedsMaxDischarge: false,
      hubOnline: true,
      converged: true,
    });

    const selfTest = await runShaclSelfTest({
      shapesTurtle: targetBundle.shaclTurtle,
      positiveTurtle: posData.turtle,
      negativeTurtle: negData.turtle,
      failOnWarning: true,
    });

    const shaclOk = versionId === 'v1.1' ? selfTest.passed : selfTest.positivePassed;
    const negConverted = convertRuntimeShaclReport(
      selfTest.negativeReport,
      versionId,
      'V2GDischargeActionShape',
      negData.valueByPath,
    );

    const passed = ontopOk && shaclOk;
    const validationResult = {
      version_id: versionId,
      passed,
      ontop_validate: {
        passed: ontopOk,
        exit_code: ontopOk ? 0 : 1,
        output: ontopOutput,
      },
      pyshacl_samples: {
        passed: shaclOk,
        valid_sample_conforms: selfTest.positivePassed,
        low_soc_sample_rejected: selfTest.negativeCaught,
        low_soc_violations: negConverted.violations,
      },
    };

    await this.pg.runTransaction(async (tx) => {
      await tx.query(
        `
        UPDATE audit.semantic_version_state
        SET status = CASE
                WHEN is_active THEN 'ACTIVE'
                WHEN $1 THEN 'VALIDATED'
                ELSE 'CANDIDATE'
            END,
            validation_json = $2::jsonb,
            updated_at = NOW()
        WHERE version_id = $3
        `,
        [passed, canonicalizeJson(validationResult), versionId],
      );
    });

    const evolution = await this.readEvolutionStatusFrom(this.pg.getRawDb());
    return { result: validationResult, evolution };
  }

  private async switchSemanticVersion(
    targetVersion: SemanticVersion,
    actionLabel: 'evolve-apply' | 'evolve-rollback',
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus; state: GridSnapshot }> {
    const t0 = nowMs();

    const state = await this.pg.runTransaction(async (tx) => {
      const prevVersion = await this.getActiveVersion(tx);

      if (actionLabel === 'evolve-apply' && targetVersion === 'v1.1') {
        const verRes = await tx.query<{ validation_json: unknown }>(
          `SELECT validation_json FROM audit.semantic_version_state WHERE version_id = 'v1.1'`,
        );
        const valJson = parseJsonValue<{ passed?: boolean } | null>(
          verRes.rows[0]?.validation_json,
          null,
        );
        if (!valJson || valJson.passed !== true) {
          await tx.rollback();
          throw new Error('候选版本 v1.1 尚未通过 Ontop 预编译核验 + shacl-engine 双样例门禁校验，禁止热切。');
        }
      }

      await tx.query(
        `
        UPDATE audit.semantic_version_state
        SET is_active = (version_id = $1),
            status = CASE
                WHEN version_id = $1 THEN 'ACTIVE'
                WHEN is_active THEN 'ROLLED_BACK'
                ELSE status
            END,
            activated_at = CASE WHEN version_id = $1 THEN NOW() ELSE activated_at END,
            updated_at = NOW()
        `,
        [targetVersion],
      );

      this.catalog.switchVersion(targetVersion);

      const opId = generateOpId('EVO');
      await this.appendProvRecordInTx(tx, {
        opId,
        actionType: 'evolve_ontology',
        dbStatus: 'EVOLVED',
        provStatus: 'evolved',
        semanticVersion: targetVersion,
        operator: 'dispatcher-01',
        entityUri: `http://vkg.demo/grid/ontology/${targetVersion}`,
        summary: `语义本体在线原子切换：${prevVersion} → ${targetVersion}`,
        payload: { action: actionLabel, from_version: prevVersion, to_version: targetVersion },
        beforeState: { semantic_version: prevVersion },
        afterState: { semantic_version: targetVersion },
        shaclReport: {
          conforms: true,
          note: `SemanticCatalog switched atomically from ${prevVersion} to ${targetVersion}.`,
        },
      });

      return this.readGridSnapshotFrom(tx);
    });

    const evolution = await this.readEvolutionStatusFrom(this.pg.getRawDb());
    const durationMs = Math.max(0, Math.round((nowMs() - t0) * 100) / 100);

    return {
      result: {
        action: actionLabel,
        version_id: targetVersion,
        success: true,
        duration_ms: durationMs,
        output: `Atomic SemanticCatalog hot-switch to ${targetVersion} completed in ${durationMs.toFixed(2)} ms.`,
      },
      evolution,
      state,
    };
  }

  async evolutionApply(
    versionId = 'v1.1',
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus; state: GridSnapshot }> {
    throwIfAborted(signal);
    await this.ensureReady();
    if (versionId !== 'v1.0' && versionId !== 'v1.1') {
      throw new Error(`Disallowed semantic version: ${versionId}`);
    }
    return this.switchSemanticVersion(versionId, 'evolve-apply');
  }

  async evolutionRollback(
    versionId = 'v1.0',
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus; state: GridSnapshot }> {
    throwIfAborted(signal);
    await this.ensureReady();
    if (versionId !== 'v1.0' && versionId !== 'v1.1') {
      throw new Error(`Disallowed semantic version: ${versionId}`);
    }
    return this.switchSemanticVersion(versionId, 'evolve-rollback');
  }
}

export function createBrowserDemoClient(options?: BrowserDemoClientOptions): BrowserDemoClient {
  return new BrowserDemoClient(options);
}
