import { BrowserDemoClient } from './engine/browserDemoClient';
import type {
  ActionResponse,
  AuditResponse,
  DemoResetResponse,
  EvolutionStatus,
  PresetQuery,
  QueryExecutionResult,
  RuntimeInitProgress,
  RuntimeMode,
  ShaclReport,
  ShaclViolation,
  Snapshot,
} from './types';

function stripQualifier(raw: string): string {
  const s = String(raw ?? '').trim();
  const hashIdx = s.lastIndexOf('#');
  if (hashIdx >= 0) return s.slice(hashIdx + 1);
  const slashIdx = s.lastIndexOf('/');
  if (slashIdx >= 0) return s.slice(slashIdx + 1);
  const colonIdx = s.lastIndexOf(':');
  if (colonIdx >= 0) return s.slice(colonIdx + 1);
  return s;
}

const CANONICAL_SHAPE_TO_RULE_CODE: Readonly<Record<string, string>> = {
  CriticalFacilityMinPressureProp: 'CriticalFacilityMinPressureProp.simulatedPressureM',
  CriticalFacilityPressureShape: 'CriticalFacilityMinPressureProp.simulatedPressureM',
  PumpMaxSpeedProp: 'PumpMaxSpeedProp.speedMultiplier',
  PumpSpeedSafetyShape: 'PumpMaxSpeedProp.speedMultiplier',
  RepairCrewIdleProp: 'RepairCrewIdleProp.priorStatus',
  RepairCrewDispatchShape: 'RepairCrewIdleProp.priorStatus',
  JunctionMinPressureProp: 'JunctionMinPressureProp.simulatedPressureM',
  NodeHydraulicStabilityShape: 'JunctionMinPressureProp.simulatedPressureM',
  StormwaterMaxLevelProp: 'StormwaterMaxLevelProp.waterLevelCm',
  StormwaterDrainFloodGuardShape: 'StormwaterMaxLevelProp.waterLevelCm',
};

export function normalizeShaclViolation(v: ShaclViolation): ShaclViolation {
  const cleanShape = stripQualifier(v.source_shape);
  const cleanPath = stripQualifier(v.result_path);
  const mappedCode = CANONICAL_SHAPE_TO_RULE_CODE[cleanShape];
  return {
    ...v,
    rule_code: v.rule_code ?? mappedCode ?? `${cleanShape}.${cleanPath}`,
  };
}

export function normalizeShaclReport(report: ShaclReport): ShaclReport {
  return {
    ...report,
    violations: (report.violations ?? []).map(normalizeShaclViolation),
  };
}

export function normalizeActionResponse(
  res: ActionResponse,
  mode: RuntimeMode = 'browser',
): ActionResponse {
  const normalizedReport = normalizeShaclReport(res.shacl_report);
  const statusToken = res.accepted ? 'ACCEPTED' : 'REJECTED_SHACL';
  const receiptParams: Record<string, string | number | boolean> = {
    accepted: res.accepted,
    violation_count: normalizedReport.violations.length,
    leak_flow_lps: res.simulated_leak_flow_lps,
    min_pressure_m: res.simulated_min_junction_pressure_m,
    mode,
    ...(res.op_id ? { op_id: res.op_id } : {}),
    ...(res.receipt_params ?? {}),
  };

  return {
    ...res,
    shacl_report: normalizedReport,
    receipt_code: res.receipt_code ?? `${res.action_type}.${statusToken}`,
    receipt_params: receiptParams,
  };
}

export function normalizeQueryExecutionResult(
  res: QueryExecutionResult,
  _mode: RuntimeMode = 'browser',
): QueryExecutionResult {
  const stableId =
    typeof res.query_id === 'string' && res.query_id.trim().length > 0
      ? res.query_id.trim()
      : 'custom';
  return {
    ...res,
    query_id: stableId,
    schemas_touched: Array.isArray(res.schemas_touched) ? res.schemas_touched : [],
    postgis_functions: Array.isArray(res.postgis_functions) ? res.postgis_functions : [],
  };
}

export function wrapWithNormalization(inner: DemoApiClient): DemoApiClient {
  return {
    mode: inner.mode,
    supportsCustomSparql: inner.supportsCustomSparql,
    getInitProgress: () => inner.getInitProgress(),
    onInitProgress: (listener) => inner.onInitProgress(listener),
    health: (signal) => inner.health(signal),
    snapshot: (signal) => inner.snapshot(signal),
    demoReset: (target_version, signal) => inner.demoReset(target_version, signal),
    resetBaseline: (signal) => inner.resetBaseline(signal),
    injectBurst: (pipe_id, leak_emitter, signal) =>
      inner.injectBurst(pipe_id, leak_emitter, signal),
    presets: (signal) => inner.presets(signal),
    executeQuery: async (query_id, sparql, signal) =>
      normalizeQueryExecutionResult(
        await inner.executeQuery(query_id, sparql, signal),
        inner.mode,
      ),
    closeValves: async (valve_ids, target_status, signal) =>
      normalizeActionResponse(
        await inner.closeValves(valve_ids, target_status, signal),
        inner.mode,
      ),
    adjustPump: async (pump_id, speed_multiplier, signal) =>
      normalizeActionResponse(
        await inner.adjustPump(pump_id, speed_multiplier, signal),
        inner.mode,
      ),
    dispatchCrew: async (crew_id, summary, signal) =>
      normalizeActionResponse(await inner.dispatchCrew(crew_id, summary, signal), inner.mode),
    emergencyBundle: async (payload, signal) =>
      normalizeActionResponse(await inner.emergencyBundle(payload, signal), inner.mode),
    // PROV-O audit records are immutable signed entries; never mutate them.
    auditOperations: (signal) => inner.auditOperations(signal),
    rollbackOp: (op_id, signal) => inner.rollbackOp(op_id, signal),
    evolutionStatus: (signal) => inner.evolutionStatus(signal),
    evolutionProvision: (signal) => inner.evolutionProvision(signal),
    evolutionDiscover: (signal) => inner.evolutionDiscover(signal),
    evolutionValidateApprove: (signal) => inner.evolutionValidateApprove(signal),
    evolutionApply: (version, signal) => inner.evolutionApply(version, signal),
    evolutionRollback: (version, signal) => inner.evolutionRollback(version, signal),
  };
}

export interface DemoApiClient {
  readonly mode: RuntimeMode;
  readonly supportsCustomSparql: boolean;
  getInitProgress(): RuntimeInitProgress;
  onInitProgress(listener: (progress: RuntimeInitProgress) => void): () => void;
  health(signal?: AbortSignal): Promise<{
    ok: boolean;
    active_version: string;
    db: { ok: boolean; postgis?: string };
    ontop: { ok: boolean; latency_ms?: number };
  }>;
  snapshot(signal?: AbortSignal): Promise<Snapshot>;
  demoReset(
    target_version?: 'v1.0' | 'v1.1' | null,
    signal?: AbortSignal,
  ): Promise<DemoResetResponse>;
  resetBaseline(signal?: AbortSignal): Promise<Record<string, unknown>>;
  injectBurst(
    pipe_id?: string,
    leak_emitter?: number,
    signal?: AbortSignal,
  ): Promise<{
    leak_id: string;
    pipe_id: string;
    pipe_name: string;
    leak_flow_lps: number;
    pressure_drop_m: number;
    min_junction_pressure_m: number;
    op_id: string;
  }>;
  presets(signal?: AbortSignal): Promise<{
    semantic_version: string;
    query_mode: string;
    presets: PresetQuery[];
  }>;
  executeQuery(
    query_id: string | null,
    sparql?: string,
    signal?: AbortSignal,
  ): Promise<QueryExecutionResult>;
  closeValves(
    valve_ids: string[],
    target_status?: 'CLOSED' | 'OPEN',
    signal?: AbortSignal,
  ): Promise<ActionResponse>;
  adjustPump(
    pump_id: string,
    speed_multiplier: number,
    signal?: AbortSignal,
  ): Promise<ActionResponse>;
  dispatchCrew(
    crew_id: string,
    summary: string,
    signal?: AbortSignal,
  ): Promise<ActionResponse>;
  emergencyBundle(
    payload: {
      valve_ids: string[];
      valve_target_status?: 'CLOSED' | 'OPEN';
      pump_id?: string | null;
      pump_speed_multiplier?: number | null;
      crew_id?: string | null;
      work_order_summary?: string;
    },
    signal?: AbortSignal,
  ): Promise<ActionResponse>;
  auditOperations(signal?: AbortSignal): Promise<AuditResponse>;
  rollbackOp(op_id: string, signal?: AbortSignal): Promise<Record<string, unknown>>;
  evolutionStatus(signal?: AbortSignal): Promise<EvolutionStatus>;
  evolutionProvision(signal?: AbortSignal): Promise<{ rows_seeded?: number }>;
  evolutionDiscover(signal?: AbortSignal): Promise<{
    discovered_columns?: unknown[];
    proposal_id?: string;
  }>;
  evolutionValidateApprove(signal?: AbortSignal): Promise<{ passed?: boolean }>;
  evolutionApply(
    version?: 'v1.0' | 'v1.1',
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>>;
  evolutionRollback(
    version?: 'v1.0' | 'v1.1',
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>>;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) {
        detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
      }
    } catch {
      // ignore json parse errors
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

const HTTP_READY_PROGRESS: RuntimeInitProgress = {
  stage: 'ready',
  label: 'HTTP 后端已连接',
  detail: 'FastAPI + PostGIS 16 + Ontop 5.2.1',
  percent: 100,
  ready: true,
  error: null,
  elapsedMs: 0,
};

export class HttpDemoClient implements DemoApiClient {
  readonly mode = 'http' as const;
  readonly supportsCustomSparql = true;

  getInitProgress = (): RuntimeInitProgress => ({ ...HTTP_READY_PROGRESS });

  onInitProgress = (listener: (progress: RuntimeInitProgress) => void): (() => void) => {
    listener(this.getInitProgress());
    return () => {};
  };

  health = (signal?: AbortSignal) =>
    request<{
      ok: boolean;
      active_version: string;
      db: { ok: boolean; postgis?: string };
      ontop: { ok: boolean; latency_ms?: number };
    }>('/api/health', { signal });

  snapshot = (signal?: AbortSignal) => request<Snapshot>('/api/snapshot', { signal });

  demoReset = (
    target_version: 'v1.0' | 'v1.1' | null = 'v1.0',
    signal?: AbortSignal,
  ) =>
    request<DemoResetResponse>('/api/demo/reset', {
      method: 'POST',
      body: JSON.stringify({ target_version, actor: 'web:demo_reset' }),
      signal,
    });

  resetBaseline = (signal?: AbortSignal) =>
    request<Record<string, unknown>>('/api/scenario/reset', { method: 'POST', signal });

  injectBurst = (pipe_id = 'P-21', leak_emitter = 0.04, signal?: AbortSignal) =>
    request<{
      leak_id: string;
      pipe_id: string;
      pipe_name: string;
      leak_flow_lps: number;
      pressure_drop_m: number;
      min_junction_pressure_m: number;
      op_id: string;
    }>('/api/scenario/inject-burst', {
      method: 'POST',
      body: JSON.stringify({ pipe_id, leak_emitter, actor: 'web:operator' }),
      signal,
    });

  presets = (signal?: AbortSignal) =>
    request<{ semantic_version: string; query_mode: string; presets: PresetQuery[] }>(
      '/api/queries/presets',
      { signal },
    );

  executeQuery = (query_id: string | null, sparql?: string, signal?: AbortSignal) =>
    request<QueryExecutionResult>('/api/queries/execute', {
      method: 'POST',
      body: JSON.stringify({ query_id, sparql }),
      signal,
    });

  closeValves = (
    valve_ids: string[],
    target_status: 'CLOSED' | 'OPEN' = 'CLOSED',
    signal?: AbortSignal,
  ) =>
    request<ActionResponse>('/api/actions/close-valves', {
      method: 'POST',
      body: JSON.stringify({ valve_ids, target_status, actor: 'web:operator' }),
      signal,
    });

  adjustPump = (pump_id: string, speed_multiplier: number, signal?: AbortSignal) =>
    request<ActionResponse>('/api/actions/adjust-pump-boost', {
      method: 'POST',
      body: JSON.stringify({ pump_id, speed_multiplier, actor: 'web:operator' }),
      signal,
    });

  dispatchCrew = (crew_id: string, summary: string, signal?: AbortSignal) =>
    request<ActionResponse>('/api/actions/dispatch-crew', {
      method: 'POST',
      body: JSON.stringify({ crew_id, summary, actor: 'web:operator' }),
      signal,
    });

  emergencyBundle = (
    payload: {
      valve_ids: string[];
      valve_target_status?: 'CLOSED' | 'OPEN';
      pump_id?: string | null;
      pump_speed_multiplier?: number | null;
      crew_id?: string | null;
      work_order_summary?: string;
    },
    signal?: AbortSignal,
  ) =>
    request<ActionResponse>('/api/actions/emergency-bundle', {
      method: 'POST',
      body: JSON.stringify({ ...payload, actor: 'web:operator' }),
      signal,
    });

  auditOperations = (signal?: AbortSignal) =>
    request<AuditResponse>('/api/audit/operations', { signal });

  rollbackOp = (op_id: string, signal?: AbortSignal) =>
    request<Record<string, unknown>>(`/api/audit/rollback/${encodeURIComponent(op_id)}`, {
      method: 'POST',
      body: JSON.stringify({ actor: 'web:rollback' }),
      signal,
    });

  evolutionStatus = (signal?: AbortSignal) =>
    request<EvolutionStatus>('/api/evolution/status', { signal });

  evolutionProvision = (signal?: AbortSignal) =>
    request<{ rows_seeded?: number }>('/api/evolution/provision-source', {
      method: 'POST',
      signal,
    });

  evolutionDiscover = (signal?: AbortSignal) =>
    request<{ discovered_columns?: unknown[]; proposal_id?: string }>('/api/evolution/discover', {
      method: 'POST',
      signal,
    });

  evolutionValidateApprove = (signal?: AbortSignal) =>
    request<{ passed?: boolean }>('/api/evolution/validate-approve', {
      method: 'POST',
      signal,
    });

  evolutionApply = (version: 'v1.0' | 'v1.1' = 'v1.1', signal?: AbortSignal) =>
    request<Record<string, unknown>>('/api/evolution/apply', {
      method: 'POST',
      body: JSON.stringify({ version }),
      signal,
    });

  evolutionRollback = (version: 'v1.0' | 'v1.1' = 'v1.0', signal?: AbortSignal) =>
    request<Record<string, unknown>>('/api/evolution/rollback', {
      method: 'POST',
      body: JSON.stringify({ version }),
      signal,
    });
}

export { BrowserDemoClient };

export const RUNTIME_MODE: RuntimeMode =
  import.meta.env?.VITE_RUNTIME_MODE === 'http' ? 'http' : 'browser';

export const IS_STATIC_MODE: boolean = RUNTIME_MODE === 'browser';

export function createDemoClient(mode: RuntimeMode = RUNTIME_MODE): DemoApiClient {
  const inner = mode === 'http' ? new HttpDemoClient() : new BrowserDemoClient();
  return wrapWithNormalization(inner);
}

export const api: DemoApiClient = createDemoClient(RUNTIME_MODE);
