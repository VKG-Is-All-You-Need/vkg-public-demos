import {
  STATIC_AUDIT_MODE_LABEL,
  STATIC_QUERY_MODE_LABEL,
  createFactoryBrowserEngine,
  type BrowserEngineInitState,
  type FactoryBrowserEngine,
  type InitProgressListener,
} from './engine/browserEngine';
import type {
  AssetTelemetryResponse,
  AuditChainStatus,
  DemoResetResponse,
  DiscoveryResult,
  EvolutionSwitchResponse,
  KineticActionResult,
  OverviewResponse,
  ProvOperation,
  ValidationResult,
  VkgPreset,
  VkgQueryResult,
} from './types';

export type DemoRuntimeMode = 'browser' | 'http';

export const RUNTIME_MODE: DemoRuntimeMode =
  import.meta.env.VITE_RUNTIME_MODE === 'http' ? 'http' : 'browser';

export const IS_STATIC_BROWSER_MODE = RUNTIME_MODE === 'browser';

export { STATIC_AUDIT_MODE_LABEL, STATIC_QUERY_MODE_LABEL };
export type { BrowserEngineInitState, InitProgressListener };

export interface DemoApiClient {
  health(signal?: AbortSignal): Promise<Record<string, unknown>>;
  overview(signal?: AbortSignal): Promise<OverviewResponse>;
  assetTelemetry(assetId: string, signal?: AbortSignal): Promise<AssetTelemetryResponse>;
  vkgPresets(signal?: AbortSignal): Promise<{ active_version: string; presets: VkgPreset[] }>;
  runVkgQuery(sparql: string, signal?: AbortSignal): Promise<VkgQueryResult>;
  injectShock(asset_id?: string, signal?: AbortSignal): Promise<Record<string, unknown>>;
  resetScenario(signal?: AbortSignal): Promise<Record<string, unknown>>;
  /** Audit-preserving replay reset for guided demos & executive walkthroughs */
  demoReset(targetVersion?: string, signal?: AbortSignal): Promise<DemoResetResponse>;
  /** Kinetic actions return structured SHACL payloads even on HTTP 422 / SHACL block */
  runKineticAction(
    endpoint: 'schedule-maintenance' | 'reroute-order' | 'reserve-part',
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<KineticActionResult>;
  auditOperations(
    signal?: AbortSignal,
  ): Promise<{ operations: ProvOperation[]; chain: AuditChainStatus }>;
  verifyAuditChain(signal?: AbortSignal): Promise<AuditChainStatus>;
  rollbackOperation(opId: string, signal?: AbortSignal): Promise<Record<string, unknown>>;
  injectCarbonSource(signal?: AbortSignal): Promise<Record<string, unknown>>;
  discoverV11(signal?: AbortSignal): Promise<DiscoveryResult>;
  validateV11(signal?: AbortSignal): Promise<ValidationResult>;
  applyEvolution(version?: string, signal?: AbortSignal): Promise<EvolutionSwitchResponse>;
  rollbackEvolution(version?: string, signal?: AbortSignal): Promise<EvolutionSwitchResponse>;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
}

async function withAbortCheck<T>(
  fn: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  assertNotAborted(signal);
  const res = await fn();
  assertNotAborted(signal);
  return res;
}

async function jsonReq<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg =
      typeof data?.detail === 'string'
        ? data.detail
        : typeof data?.message === 'string'
          ? data.message
          : `HTTP ${resp.status}`;
    const err = new Error(msg) as Error & { status?: number; payload?: unknown };
    err.status = resp.status;
    err.payload = data;
    throw err;
  }
  return data as T;
}

export class HttpDemoClient implements DemoApiClient {
  health(signal?: AbortSignal): Promise<Record<string, unknown>> {
    return jsonReq<Record<string, unknown>>('/api/health', { signal });
  }

  overview(signal?: AbortSignal): Promise<OverviewResponse> {
    return jsonReq<OverviewResponse>('/api/overview', { signal });
  }

  assetTelemetry(assetId: string, signal?: AbortSignal): Promise<AssetTelemetryResponse> {
    return jsonReq<AssetTelemetryResponse>(
      `/api/assets/${encodeURIComponent(assetId)}/telemetry`,
      { signal },
    );
  }

  vkgPresets(signal?: AbortSignal): Promise<{ active_version: string; presets: VkgPreset[] }> {
    return jsonReq<{ active_version: string; presets: VkgPreset[] }>('/api/vkg/presets', {
      signal,
    });
  }

  runVkgQuery(sparql: string, signal?: AbortSignal): Promise<VkgQueryResult> {
    return jsonReq<VkgQueryResult>('/api/vkg/query', {
      method: 'POST',
      body: JSON.stringify({ sparql }),
      signal,
    });
  }

  injectShock(asset_id = 'CNC-02', signal?: AbortSignal): Promise<Record<string, unknown>> {
    return jsonReq<Record<string, unknown>>('/api/scenarios/inject-shock', {
      method: 'POST',
      body: JSON.stringify({ asset_id }),
      signal,
    });
  }

  resetScenario(signal?: AbortSignal): Promise<Record<string, unknown>> {
    return jsonReq<Record<string, unknown>>('/api/scenarios/reset', {
      method: 'POST',
      signal,
    });
  }

  demoReset(targetVersion?: string, signal?: AbortSignal): Promise<DemoResetResponse> {
    return jsonReq<DemoResetResponse>('/api/demo/reset', {
      method: 'POST',
      body: JSON.stringify(targetVersion ? { target_version: targetVersion } : {}),
      signal,
    });
  }

  async runKineticAction(
    endpoint: 'schedule-maintenance' | 'reroute-order' | 'reserve-part',
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<KineticActionResult> {
    const resp = await fetch(`/api/actions/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    const data = await resp.json();
    if (resp.status === 200 || resp.status === 422) {
      return data as KineticActionResult;
    }
    throw new Error(data?.detail || `HTTP ${resp.status}`);
  }

  auditOperations(
    signal?: AbortSignal,
  ): Promise<{ operations: ProvOperation[]; chain: AuditChainStatus }> {
    return jsonReq<{ operations: ProvOperation[]; chain: AuditChainStatus }>(
      '/api/audit/operations',
      { signal },
    );
  }

  verifyAuditChain(signal?: AbortSignal): Promise<AuditChainStatus> {
    return jsonReq<AuditChainStatus>('/api/audit/verify-chain', { signal });
  }

  rollbackOperation(opId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    return jsonReq<Record<string, unknown>>(
      `/api/audit/rollback/${encodeURIComponent(opId)}`,
      {
        method: 'POST',
        body: JSON.stringify({ actor: 'plant-ops-director' }),
        signal,
      },
    );
  }

  injectCarbonSource(signal?: AbortSignal): Promise<Record<string, unknown>> {
    return jsonReq<Record<string, unknown>>('/api/evolution/inject-source', {
      method: 'POST',
      signal,
    });
  }

  discoverV11(signal?: AbortSignal): Promise<DiscoveryResult> {
    return jsonReq<DiscoveryResult>('/api/evolution/discover', { method: 'POST', signal });
  }

  validateV11(signal?: AbortSignal): Promise<ValidationResult> {
    return jsonReq<ValidationResult>('/api/evolution/validate', { method: 'POST', signal });
  }

  applyEvolution(version = 'v1.1', signal?: AbortSignal): Promise<EvolutionSwitchResponse> {
    return jsonReq<EvolutionSwitchResponse>('/api/evolution/apply', {
      method: 'POST',
      body: JSON.stringify({ version }),
      signal,
    });
  }

  rollbackEvolution(version = 'v1.0', signal?: AbortSignal): Promise<EvolutionSwitchResponse> {
    return jsonReq<EvolutionSwitchResponse>('/api/evolution/rollback', {
      method: 'POST',
      body: JSON.stringify({ version }),
      signal,
    });
  }
}

export class BrowserDemoClient implements DemoApiClient {
  readonly engine: FactoryBrowserEngine;

  constructor(engine: FactoryBrowserEngine = createFactoryBrowserEngine()) {
    this.engine = engine;
  }

  health(signal?: AbortSignal): Promise<Record<string, unknown>> {
    return withAbortCheck(() => this.engine.health(), signal);
  }

  overview(signal?: AbortSignal): Promise<OverviewResponse> {
    return withAbortCheck(() => this.engine.overview(), signal);
  }

  assetTelemetry(assetId: string, signal?: AbortSignal): Promise<AssetTelemetryResponse> {
    return withAbortCheck(() => this.engine.assetTelemetry(assetId), signal);
  }

  vkgPresets(signal?: AbortSignal): Promise<{ active_version: string; presets: VkgPreset[] }> {
    return withAbortCheck(() => this.engine.vkgPresets(), signal);
  }

  runVkgQuery(sparql: string, signal?: AbortSignal): Promise<VkgQueryResult> {
    return withAbortCheck(() => this.engine.runVkgQuery(sparql), signal);
  }

  injectShock(asset_id = 'CNC-02', signal?: AbortSignal): Promise<Record<string, unknown>> {
    return withAbortCheck(() => this.engine.injectShock(asset_id), signal);
  }

  resetScenario(signal?: AbortSignal): Promise<Record<string, unknown>> {
    return withAbortCheck(() => this.engine.resetScenario(), signal);
  }

  demoReset(targetVersion?: string, signal?: AbortSignal): Promise<DemoResetResponse> {
    return withAbortCheck(() => this.engine.demoReset(targetVersion), signal);
  }

  runKineticAction(
    endpoint: 'schedule-maintenance' | 'reroute-order' | 'reserve-part',
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<KineticActionResult> {
    return withAbortCheck(() => this.engine.runKineticAction(endpoint, body), signal);
  }

  auditOperations(
    signal?: AbortSignal,
  ): Promise<{ operations: ProvOperation[]; chain: AuditChainStatus }> {
    return withAbortCheck(() => this.engine.auditOperations(), signal);
  }

  verifyAuditChain(signal?: AbortSignal): Promise<AuditChainStatus> {
    return withAbortCheck(() => this.engine.verifyAuditChain(), signal);
  }

  rollbackOperation(opId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
    return withAbortCheck(() => this.engine.rollbackOperation(opId, 'plant-ops-director'), signal);
  }

  injectCarbonSource(signal?: AbortSignal): Promise<Record<string, unknown>> {
    return withAbortCheck(() => this.engine.injectCarbonSource(), signal);
  }

  discoverV11(signal?: AbortSignal): Promise<DiscoveryResult> {
    return withAbortCheck(() => this.engine.discoverV11(), signal);
  }

  validateV11(signal?: AbortSignal): Promise<ValidationResult> {
    return withAbortCheck(() => this.engine.validateV11(), signal);
  }

  applyEvolution(version = 'v1.1', signal?: AbortSignal): Promise<EvolutionSwitchResponse> {
    return withAbortCheck(() => this.engine.applyEvolution(version), signal);
  }

  rollbackEvolution(version = 'v1.0', signal?: AbortSignal): Promise<EvolutionSwitchResponse> {
    return withAbortCheck(() => this.engine.rollbackEvolution(version), signal);
  }
}

let defaultBrowserClient: BrowserDemoClient | null = null;

function createActiveClient(): DemoApiClient {
  if (RUNTIME_MODE === 'http') {
    return new HttpDemoClient();
  }
  defaultBrowserClient = new BrowserDemoClient();
  return defaultBrowserClient;
}

export const api: DemoApiClient = createActiveClient();

export function subscribeRuntimeInitProgress(listener: InitProgressListener): () => void {
  if (defaultBrowserClient) {
    return defaultBrowserClient.engine.subscribeInitProgress(listener);
  }
  listener({
    stage: 'http:ready',
    label: 'HTTP 后端模式就绪',
    ready: true,
    error: null,
  });
  return () => {};
}
