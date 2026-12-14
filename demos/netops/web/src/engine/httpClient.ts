import type { DemoApiClient, DemoResetResponse, EvolutionDiscoverResponse, FaultInjectResponse } from '../api';
import type {
  ActionResponse,
  AuditResponse,
  EvolutionStatus,
  MetricSample,
  OverviewData,
  VkgPreset,
  VkgQueryResult,
} from '../types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!resp.ok) {
    let errText = `${resp.status} ${resp.statusText}`;
    try {
      const body = await resp.json();
      if (typeof body?.detail === 'string') errText = body.detail;
      else if (body?.detail?.message) errText = body.detail.message;
    } catch {
      // fallback to status text
    }
    throw new Error(errText);
  }
  return (await resp.json()) as T;
}

export function createHttpDemoClient(): DemoApiClient {
  return {
    mode: 'http',
    getOverview: (signal?: AbortSignal) => request<OverviewData>('/api/overview', { signal }),
    getMetrics: (entityId: string, signal?: AbortSignal) =>
      request<{ entity_id: string; samples: MetricSample[] }>(
        `/api/metrics/${encodeURIComponent(entityId)}`,
        { signal },
      ),
    demoReset: (options?: { target_version?: string; actor?: string; signal?: AbortSignal }) =>
      request<DemoResetResponse>('/api/demo/reset', {
        method: 'POST',
        signal: options?.signal,
        body: JSON.stringify({
          ...(options?.target_version ? { target_version: options.target_version } : {}),
          ...(options?.actor ? { actor: options.actor } : {}),
        }),
      }),
    seedDatabase: (dropAiFabric = false, signal?: AbortSignal) =>
      request('/api/scenario/seed', {
        method: 'POST',
        signal,
        body: JSON.stringify({ drop_ai_fabric: dropAiFabric }),
      }),
    injectFault: (signal?: AbortSignal) =>
      request<FaultInjectResponse>('/api/scenario/inject-fault', { method: 'POST', signal }),
    getVkgPresets: (signal?: AbortSignal) =>
      request<{ active_semantic_version: string; presets: VkgPreset[] }>('/api/vkg/presets', {
        signal,
      }),
    runVkgQuery: (sparql: string, signal?: AbortSignal) =>
      request<VkgQueryResult>('/api/vkg/query', {
        method: 'POST',
        signal,
        body: JSON.stringify({ sparql }),
      }),
    actionReroute: (source_link_id: string, backup_link_id: string, signal?: AbortSignal) =>
      request<ActionResponse>('/api/actions/reroute', {
        method: 'POST',
        signal,
        body: JSON.stringify({ source_link_id, backup_link_id }),
      }),
    actionIsolate: (link_id: string, signal?: AbortSignal) =>
      request<ActionResponse>('/api/actions/isolate', {
        method: 'POST',
        signal,
        body: JSON.stringify({ link_id }),
      }),
    actionRollbackChange: (cr_id: string, signal?: AbortSignal) =>
      request<ActionResponse>('/api/actions/rollback-change', {
        method: 'POST',
        signal,
        body: JSON.stringify({ cr_id }),
      }),
    actionUndo: (op_id: string, signal?: AbortSignal) =>
      request<{ undone: boolean; message: string; undo_op_id: string }>('/api/actions/undo', {
        method: 'POST',
        signal,
        body: JSON.stringify({ op_id }),
      }),
    getAuditOperations: (signal?: AbortSignal) =>
      request<AuditResponse>('/api/audit/operations', { signal }),
    getEvolutionStatus: (signal?: AbortSignal) =>
      request<EvolutionStatus>('/api/evolution/status', { signal }),
    evolutionOnboardSource: (signal?: AbortSignal) =>
      request<{ onboarded: boolean; schema: string; table: string; slice_count?: number }>(
        '/api/evolution/onboard-source',
        { method: 'POST', signal },
      ),
    evolutionDiscover: (signal?: AbortSignal) =>
      request<EvolutionDiscoverResponse>('/api/evolution/discover', { method: 'POST', signal }),
    evolutionApply: (version: string, signal?: AbortSignal) =>
      request('/api/evolution/apply', {
        method: 'POST',
        signal,
        body: JSON.stringify({ version }),
      }),
    evolutionRollback: (version = 'v1.0', signal?: AbortSignal) =>
      request('/api/evolution/rollback', {
        method: 'POST',
        signal,
        body: JSON.stringify({ version }),
      }),
  };
}
