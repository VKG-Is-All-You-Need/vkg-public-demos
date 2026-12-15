import {
  BrowserDemoClient,
  type DemoApiClient,
  type RuntimeInitProgress,
  type RuntimeMode,
  createBrowserDemoClient,
} from './engine/browserDemoClient';
import type {
  ActionResult,
  AuditResponse,
  DemoResetResponse,
  EvolutionStatus,
  GridSnapshot,
  PresetQuery,
  ShaclReport,
  ShaclViolation,
  VkgQueryResult,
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

export function normalizeShaclViolation(v: ShaclViolation): ShaclViolation {
  const cleanShape = stripQualifier(v.source_shape);
  const cleanPath = stripQualifier(v.result_path);
  return {
    ...v,
    rule_code: v.rule_code ?? `${cleanShape}.${cleanPath}`,
  };
}

export function normalizeShaclReport(report: ShaclReport): ShaclReport {
  return {
    ...report,
    violations: (report.violations ?? []).map(normalizeShaclViolation),
  };
}

export function normalizeActionResult(
  result: ActionResult,
  _mode: RuntimeMode = 'browser',
): ActionResult {
  const payload = result.prov?.payload ?? {};
  const after = result.prov?.after_state ?? {};
  const metrics = result.simulated_metrics ?? {};
  const receiptParams: Record<string, string | number | boolean> = {
    ...(result.receipt_params ?? {}),
  };

  if (result.action_type === 'switch_tie_line') {
    if (receiptParams.line_id === undefined) {
      const pLine = payload.line_id ?? after.line_id;
      if (pLine !== undefined) {
        receiptParams.line_id = Number(pLine);
      } else {
        const m = result.target.match(/\bTIE[-_]?(\d+)\b/i);
        if (m) receiptParams.line_id = Number(m[1]);
      }
    }
    if (receiptParams.close === undefined) {
      if (payload.close !== undefined) {
        receiptParams.close = Boolean(payload.close);
      } else if (after.is_closed !== undefined) {
        receiptParams.close = Boolean(after.is_closed);
      } else {
        receiptParams.close = !/分闸|断开|open/i.test(result.message);
      }
    }
  } else if (result.action_type === 'shed_noncritical_load') {
    if (receiptParams.bus_id === undefined) {
      const pBus = payload.bus_id ?? after.bus_id;
      if (pBus !== undefined) {
        receiptParams.bus_id = Number(pBus);
      } else {
        const m = result.target.match(/\bB(\d{2})\b/i);
        if (m) receiptParams.bus_id = Number(m[1]);
      }
    }
    if (receiptParams.shed_mw === undefined) {
      if (payload.shed_mw !== undefined) {
        receiptParams.shed_mw = Number(payload.shed_mw);
      } else {
        const m = result.message.match(/([0-9]+(?:\.[0-9]+)?)\s*MW/i);
        if (m) receiptParams.shed_mw = Number(m[1]);
      }
    }
  } else if (result.action_type === 'dispatch_maintenance_order') {
    const orderId = metrics.order_id ?? after.order_id ?? result.prov?.entity_uri?.split('/').pop();
    const crewId = metrics.crew_id ?? payload.crew_id;
    const crewName = metrics.crew_name;
    const partId = metrics.part_id ?? payload.part_id;
    if (orderId !== undefined) receiptParams.order_id = String(orderId);
    if (crewId !== undefined) receiptParams.crew_id = String(crewId);
    if (crewName !== undefined) receiptParams.crew_name = String(crewName);
    if (partId !== undefined && partId !== null) receiptParams.part_id = String(partId);
  } else if (result.action_type === 'dispatch_v2g_discharge') {
    const hubId = metrics.hub_id ?? payload.hub_id;
    const busId = metrics.connected_bus_id;
    const soc = metrics.soc_percent;
    const mw = metrics.requested_discharge_mw ?? payload.discharge_mw;
    const vmAfter = metrics.bus_vm_pu_after;
    if (hubId !== undefined) receiptParams.hub_id = String(hubId);
    if (busId !== undefined) receiptParams.bus_id = Number(busId);
    if (soc !== undefined) receiptParams.soc_percent = Number(soc);
    if (mw !== undefined) receiptParams.discharge_mw = Number(mw);
    if (vmAfter !== undefined) receiptParams.bus_vm_pu_after = Number(vmAfter);
  }

  return {
    ...result,
    shacl_report: normalizeShaclReport(result.shacl_report),
    receipt_code: result.receipt_code ?? `${result.action_type}.${result.status}`,
    receipt_params: receiptParams,
  };
}

export {
  BrowserDemoClient,
  createBrowserDemoClient,
  type DemoApiClient,
  type RuntimeInitProgress,
  type RuntimeMode,
};

async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  if (!res.ok) {
    const detail =
      (data as { detail?: string; message?: string })?.detail ??
      (data as { message?: string })?.message ??
      `HTTP ${res.status}`;
    throw new Error(detail);
  }
  return data as T;
}

async function postAction(
  url: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<ActionResult> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = (await res.json()) as ActionResult | { detail?: string };
  if (res.status === 200 || res.status === 422) {
    return data as ActionResult;
  }
  throw new Error((data as { detail?: string }).detail || `HTTP ${res.status}`);
}

export class HttpDemoClient implements DemoApiClient {
  readonly mode: RuntimeMode = 'http';

  async health(
    signal?: AbortSignal,
  ): Promise<{
    status: string;
    postgres: boolean;
    ontop: boolean;
    semantic_version: string;
    runtime_mode?: RuntimeMode;
  }> {
    const res = await parseJson<{
      status: string;
      postgres: boolean;
      ontop: boolean;
      semantic_version: string;
    }>(await fetch('/api/health', { signal }));
    return { ...res, runtime_mode: 'http' };
  }

  async gridState(signal?: AbortSignal): Promise<GridSnapshot> {
    return parseJson(await fetch('/api/grid/state', { signal }));
  }

  async faultScenarios(
    signal?: AbortSignal,
  ): Promise<{
    scenarios: Array<{
      id: string;
      name: string;
      description: string;
      load_multiplier: number;
      tripped_lines: number[];
    }>;
  }> {
    return parseJson(await fetch('/api/grid/fault-scenarios', { signal }));
  }

  async injectFault(
    scenarioId: string,
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; state: GridSnapshot }> {
    return parseJson(
      await fetch('/api/sim/fault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario_id: scenarioId }),
        signal,
      }),
    );
  }

  async resetSim(
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; state: GridSnapshot }> {
    return parseJson(await fetch('/api/sim/reset', { method: 'POST', signal }));
  }

  async demoReset(
    targetVersion?: string | null,
    signal?: AbortSignal,
  ): Promise<DemoResetResponse> {
    const body = targetVersion ? { target_version: targetVersion } : {};
    return parseJson(
      await fetch('/api/demo/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      }),
    );
  }

  async vkgPresets(
    signal?: AbortSignal,
  ): Promise<{ semantic_version: string; presets: PresetQuery[] }> {
    return parseJson(await fetch('/api/vkg/presets', { signal }));
  }

  async vkgQuery(sparql: string, signal?: AbortSignal): Promise<VkgQueryResult> {
    return parseJson(
      await fetch('/api/vkg/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sparql }),
        signal,
      }),
    );
  }

  switchTieLine(
    payload: { line_id: number; close: boolean; operator?: string; reason?: string },
    signal?: AbortSignal,
  ): Promise<ActionResult> {
    return postAction('/api/actions/switch-tie', payload, signal);
  }

  shedLoad(
    payload: { bus_id: number; shed_mw: number; operator?: string; reason?: string },
    signal?: AbortSignal,
  ): Promise<ActionResult> {
    return postAction('/api/actions/shed-load', payload, signal);
  }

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
  ): Promise<ActionResult> {
    return postAction('/api/actions/dispatch-order', payload, signal);
  }

  dispatchV2G(
    payload: { hub_id: string; discharge_mw: number; operator?: string; reason?: string },
    signal?: AbortSignal,
  ): Promise<ActionResult> {
    return postAction('/api/actions/v2g-discharge', payload, signal);
  }

  async audit(limit = 50, signal?: AbortSignal): Promise<AuditResponse> {
    return parseJson(await fetch(`/api/audit?limit=${limit}`, { signal }));
  }

  async rollbackOp(
    opId: string,
    operator = 'dispatcher-01',
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; state: GridSnapshot }> {
    return parseJson(
      await fetch(`/api/audit/${encodeURIComponent(opId)}/rollback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operator }),
        signal,
      }),
    );
  }

  async evolutionStatus(signal?: AbortSignal): Promise<EvolutionStatus> {
    return parseJson(await fetch('/api/evolution/status', { signal }));
  }

  async evolutionInjectSource(
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus; state: GridSnapshot }> {
    return parseJson(await fetch('/api/evolution/inject-source', { method: 'POST', signal }));
  }

  async evolutionDiscover(
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus }> {
    return parseJson(await fetch('/api/evolution/discover', { method: 'POST', signal }));
  }

  async evolutionValidate(
    versionId = 'v1.1',
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus }> {
    return parseJson(
      await fetch('/api/evolution/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version_id: versionId }),
        signal,
      }),
    );
  }

  async evolutionApply(
    versionId = 'v1.1',
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus; state: GridSnapshot }> {
    return parseJson(
      await fetch('/api/evolution/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version_id: versionId }),
        signal,
      }),
    );
  }

  async evolutionRollback(
    versionId = 'v1.0',
    signal?: AbortSignal,
  ): Promise<{ result: Record<string, unknown>; evolution: EvolutionStatus; state: GridSnapshot }> {
    return parseJson(
      await fetch('/api/evolution/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version_id: versionId }),
        signal,
      }),
    );
  }
}

function wrapWithNormalization(inner: DemoApiClient): DemoApiClient {
  return {
    mode: inner.mode,
    health: (signal) => inner.health(signal),
    gridState: (signal) => inner.gridState(signal),
    faultScenarios: (signal) => inner.faultScenarios(signal),
    injectFault: (scenarioId, signal) => inner.injectFault(scenarioId, signal),
    resetSim: (signal) => inner.resetSim(signal),
    demoReset: (targetVersion, signal) => inner.demoReset(targetVersion, signal),
    vkgPresets: (signal) => inner.vkgPresets(signal),
    vkgQuery: (sparql, signal) => inner.vkgQuery(sparql, signal),
    switchTieLine: async (payload, signal) =>
      normalizeActionResult(await inner.switchTieLine(payload, signal), inner.mode),
    shedLoad: async (payload, signal) =>
      normalizeActionResult(await inner.shedLoad(payload, signal), inner.mode),
    dispatchWorkOrder: async (payload, signal) =>
      normalizeActionResult(await inner.dispatchWorkOrder(payload, signal), inner.mode),
    dispatchV2G: async (payload, signal) =>
      normalizeActionResult(await inner.dispatchV2G(payload, signal), inner.mode),
    audit: (limit, signal) => inner.audit(limit, signal),
    rollbackOp: (opId, operator, signal) => inner.rollbackOp(opId, operator, signal),
    evolutionStatus: (signal) => inner.evolutionStatus(signal),
    evolutionInjectSource: (signal) => inner.evolutionInjectSource(signal),
    evolutionDiscover: (signal) => inner.evolutionDiscover(signal),
    evolutionValidate: (versionId, signal) => inner.evolutionValidate(versionId, signal),
    evolutionApply: (versionId, signal) => inner.evolutionApply(versionId, signal),
    evolutionRollback: (versionId, signal) => inner.evolutionRollback(versionId, signal),
    close: inner.close ? () => inner.close!() : undefined,
  };
}

const USE_HTTP_BACKEND = import.meta.env.VITE_RUNTIME_MODE === 'http';

const rawClient: BrowserDemoClient | HttpDemoClient = USE_HTTP_BACKEND
  ? new HttpDemoClient()
  : createBrowserDemoClient();

const activeClient: DemoApiClient = wrapWithNormalization(rawClient);

export function getRuntimeMode(): RuntimeMode {
  return activeClient.mode;
}

export function getRuntimeProgress(): RuntimeInitProgress {
  if (rawClient instanceof BrowserDemoClient) {
    return rawClient.getProgress();
  }
  return {
    ready: true,
    stage: 'http:ready',
    label: 'HTTP 后端模式已连接',
    error: null,
  };
}

export function subscribeRuntimeProgress(
  listener: (progress: RuntimeInitProgress) => void,
): () => void {
  if (rawClient instanceof BrowserDemoClient) {
    return rawClient.subscribeProgress(listener);
  }
  listener(getRuntimeProgress());
  return () => {};
}

export const api: DemoApiClient = activeClient;
