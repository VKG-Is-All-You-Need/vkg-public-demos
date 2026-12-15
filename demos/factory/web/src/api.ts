import {
  STATIC_AUDIT_MODE_LABEL,
  STATIC_QUERY_MODE_LABEL,
  createFactoryBrowserEngine,
  type BrowserEngineInitState,
  type FactoryBrowserEngine,
  type InitProgressListener,
} from './engine/browserEngine';
import { resolvePresetQueryId } from './engine/compiledQueries';
import type {
  AssetTelemetryResponse,
  AuditChainStatus,
  DemoResetResponse,
  DiscoveryResult,
  EvolutionSwitchResponse,
  KineticActionResult,
  OverviewResponse,
  ProvOperation,
  ShaclViolation,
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

  async runVkgQuery(sparql: string, signal?: AbortSignal): Promise<VkgQueryResult> {
    return normalizeVkgQueryResult(
      await withAbortCheck(() => this.engine.runVkgQuery(sparql), signal),
    );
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

  async runKineticAction(
    endpoint: 'schedule-maintenance' | 'reroute-order' | 'reserve-part',
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<KineticActionResult> {
    return normalizeKineticActionResult(
      await withAbortCheck(() => this.engine.runKineticAction(endpoint, body), signal),
      body,
    );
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

const PATH_TO_RULE_CODE: Readonly<Record<string, string>> = {
  blockingUrgentOrderCount: 'ORDER-DEADLINE',
  technicianCertified: 'TECH-CERT',
  technicianAvailable: 'TECH-SHIFT',
  partCompatible: 'PART-COMPAT',
  windowDurationHours: 'WINDOW-BOUNDS',
  targetAssetHealthy: 'TARGET-RUL',
  targetAssetBackupCapable: 'TARGET-BACKUP',
  sameAssetReroute: 'SAME-ASSET',
  reserveQty: 'RESERVE-QTY',
  shiftPeakPowerKw: 'ESG-PEAK-POWER',
  unitCarbonKgCo2e: 'ESG-CARBON-CAP',
};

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

export function normalizeShaclViolation(
  v: ShaclViolation,
  action?: string,
): ShaclViolation {
  if (v.rule_code) return v;
  const tagMatch = v.message?.match(/\[([A-Z0-9-]+)\]/);
  let ruleCode = tagMatch?.[1];
  const cleanPath = stripQualifier(v.path);
  if (!ruleCode) {
    if (cleanPath === 'postReservePartStock') {
      ruleCode =
        action === 'reserve_spare_part' ? 'SPARE-STOCK-RESERVE' : 'SPARE-STOCK-MAINT';
    } else {
      ruleCode = PATH_TO_RULE_CODE[cleanPath] ?? cleanPath;
    }
  } else if (ruleCode === 'SPARE-STOCK') {
    ruleCode =
      action === 'reserve_spare_part' ? 'SPARE-STOCK-RESERVE' : 'SPARE-STOCK-MAINT';
  }
  return {
    ...v,
    rule_code: ruleCode,
  };
}

export function normalizeKineticActionResult(
  result: KineticActionResult,
  requestBody?: Record<string, unknown>,
): KineticActionResult {
  const facts = result.evaluated_facts ?? {};
  const receiptParams: Record<string, string | number | boolean> = {
    ...(result.receipt_params ?? {}),
  };

  if (result.action === 'schedule_preventive_maintenance') {
    const assetId = facts.asset_id ?? requestBody?.asset_id;
    const workOrderId = result.work_order_id ?? result.summary?.match(/\b(MWO-[A-Z0-9]+)\b/)?.[1];
    const techId = facts.technician_id ?? requestBody?.technician_id;
    const partSku = facts.part_sku ?? requestBody?.part_sku;
    const qtyMatch = result.summary?.match(/×(\d+)/);
    const partQty = requestBody?.part_qty ?? (qtyMatch ? Number(qtyMatch[1]) : 1);
    if (assetId !== undefined) receiptParams.asset_id = String(assetId);
    if (workOrderId !== undefined) receiptParams.work_order_id = String(workOrderId);
    if (techId !== undefined) receiptParams.technician_id = String(techId);
    if (partSku !== undefined) receiptParams.part_sku = String(partSku);
    if (partQty !== undefined) receiptParams.part_qty = Number(partQty);
  } else if (result.action === 'reroute_production_order') {
    const orderId = facts.order_id ?? requestBody?.order_id;
    const sourceAssetId = facts.source_asset_id;
    const targetAssetId = facts.target_asset_id ?? requestBody?.target_asset_id;
    const targetLineId = facts.target_line_id;
    if (orderId !== undefined) receiptParams.order_id = String(orderId);
    if (sourceAssetId !== undefined) receiptParams.source_asset_id = String(sourceAssetId);
    if (targetAssetId !== undefined) receiptParams.target_asset_id = String(targetAssetId);
    if (targetLineId !== undefined) receiptParams.target_line_id = String(targetLineId);
  } else if (result.action === 'reserve_spare_part') {
    const partSku = facts.part_sku ?? requestBody?.part_sku;
    const qtyMatch = result.summary?.match(/\+(\d+)/);
    const qty = facts.requested_qty ?? requestBody?.qty ?? (qtyMatch ? Number(qtyMatch[1]) : 1);
    if (partSku !== undefined) receiptParams.part_sku = String(partSku);
    if (qty !== undefined) receiptParams.qty = Number(qty);
  }

  return {
    ...result,
    violations: (result.violations ?? []).map((v) =>
      normalizeShaclViolation(v, result.action),
    ),
    receipt_code:
      result.receipt_code ??
      `${result.action}.${result.committed ? 'COMMITTED' : 'REJECTED_SHACL'}`,
    receipt_params: receiptParams,
  };
}

export function normalizeVkgQueryResult(result: VkgQueryResult): VkgQueryResult {
  return {
    ...result,
    query_id: result.query_id ?? resolvePresetQueryId(result.sparql),
  };
}

function wrapWithNormalization(inner: DemoApiClient): DemoApiClient {
  return {
    health: (signal) => inner.health(signal),
    overview: (signal) => inner.overview(signal),
    assetTelemetry: (assetId, signal) => inner.assetTelemetry(assetId, signal),
    vkgPresets: (signal) => inner.vkgPresets(signal),
    runVkgQuery: async (sparql, signal) =>
      normalizeVkgQueryResult(await inner.runVkgQuery(sparql, signal)),
    injectShock: (asset_id, signal) => inner.injectShock(asset_id, signal),
    resetScenario: (signal) => inner.resetScenario(signal),
    demoReset: (targetVersion, signal) => inner.demoReset(targetVersion, signal),
    runKineticAction: async (endpoint, body, signal) =>
      normalizeKineticActionResult(
        await inner.runKineticAction(endpoint, body, signal),
        body,
      ),
    auditOperations: (signal) => inner.auditOperations(signal),
    verifyAuditChain: (signal) => inner.verifyAuditChain(signal),
    rollbackOperation: (opId, signal) => inner.rollbackOperation(opId, signal),
    injectCarbonSource: (signal) => inner.injectCarbonSource(signal),
    discoverV11: (signal) => inner.discoverV11(signal),
    validateV11: (signal) => inner.validateV11(signal),
    applyEvolution: (version, signal) => inner.applyEvolution(version, signal),
    rollbackEvolution: (version, signal) => inner.rollbackEvolution(version, signal),
  };
}

let defaultBrowserClient: BrowserDemoClient | null = null;

function createActiveClient(): DemoApiClient {
  if (RUNTIME_MODE === 'http') {
    return wrapWithNormalization(new HttpDemoClient());
  }
  defaultBrowserClient = new BrowserDemoClient();
  return wrapWithNormalization(defaultBrowserClient);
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
