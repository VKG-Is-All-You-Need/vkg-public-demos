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
  VkgQueryResult,
} from './types';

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

const USE_HTTP_BACKEND = import.meta.env.VITE_RUNTIME_MODE === 'http';

const activeClient: DemoApiClient = USE_HTTP_BACKEND
  ? new HttpDemoClient()
  : createBrowserDemoClient();

export function getRuntimeMode(): RuntimeMode {
  return activeClient.mode;
}

export function getRuntimeProgress(): RuntimeInitProgress {
  if (activeClient instanceof BrowserDemoClient) {
    return activeClient.getProgress();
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
  if (activeClient instanceof BrowserDemoClient) {
    return activeClient.subscribeProgress(listener);
  }
  listener(getRuntimeProgress());
  return () => {};
}

export const api: DemoApiClient = activeClient;
