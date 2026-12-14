import { createBrowserDemoClient, type BrowserDemoClient } from './engine/browserClient';
import { createHttpDemoClient } from './engine/httpClient';
import type {
  ActionResponse,
  AuditResponse,
  EvolutionStatus,
  MetricSample,
  OverviewData,
  VkgPreset,
  VkgQueryResult,
} from './types';

export type RuntimeMode = 'browser' | 'http';

export interface RuntimeBootstrapStatus {
  phase: 'idle' | 'loading' | 'ready' | 'error';
  stage: string;
  message: string;
}

export interface DemoResetResponse {
  reset: boolean;
  switched_version: boolean;
  previous_version: string;
  active_semantic_version: string;
  ontop_ready: boolean;
  ontop_probe_ms: number;
  elapsed_ms: number;
  audit_op_id: string;
  audit_chain: {
    valid: boolean;
    checked_records: number;
    head_hash?: string;
    broken_at_op_id: string | null;
    reason: string;
  };
  overview: OverviewData;
}

export interface FaultInjectResponse {
  injected: boolean;
  alarms_generated: number;
  root_cause_link_id: string;
  suspected_cr_id: string;
  ticket_id: string;
}

export interface EvolutionDiscoverResponse {
  candidate_version: string;
  ready_for_approval: boolean;
  discovery: EvolutionStatus['discovery'];
  diffs: Record<string, string>;
  ontop_validate: { valid: boolean; stdout: string; stderr: string };
  pyshacl_sample_validate: {
    passed: boolean;
    positive_sample_conforms: boolean;
    negative_sample_blocked: boolean;
  };
}

export interface DemoApiClient {
  readonly mode: RuntimeMode;
  getOverview: (signal?: AbortSignal) => Promise<OverviewData>;
  getMetrics: (
    entityId: string,
    signal?: AbortSignal,
  ) => Promise<{ entity_id: string; samples: MetricSample[] }>;
  demoReset: (options?: {
    target_version?: string;
    actor?: string;
    signal?: AbortSignal;
  }) => Promise<DemoResetResponse>;
  seedDatabase: (dropAiFabric?: boolean, signal?: AbortSignal) => Promise<unknown>;
  injectFault: (signal?: AbortSignal) => Promise<FaultInjectResponse>;
  getVkgPresets: (
    signal?: AbortSignal,
  ) => Promise<{ active_semantic_version: string; presets: VkgPreset[] }>;
  runVkgQuery: (sparql: string, signal?: AbortSignal) => Promise<VkgQueryResult>;
  actionReroute: (
    source_link_id: string,
    backup_link_id: string,
    signal?: AbortSignal,
  ) => Promise<ActionResponse>;
  actionIsolate: (link_id: string, signal?: AbortSignal) => Promise<ActionResponse>;
  actionRollbackChange: (cr_id: string, signal?: AbortSignal) => Promise<ActionResponse>;
  actionUndo: (
    op_id: string,
    signal?: AbortSignal,
  ) => Promise<{ undone: boolean; message: string; undo_op_id: string }>;
  getAuditOperations: (signal?: AbortSignal) => Promise<AuditResponse>;
  getEvolutionStatus: (signal?: AbortSignal) => Promise<EvolutionStatus>;
  evolutionOnboardSource: (
    signal?: AbortSignal,
  ) => Promise<{ onboarded: boolean; schema: string; table: string; slice_count?: number }>;
  evolutionDiscover: (signal?: AbortSignal) => Promise<EvolutionDiscoverResponse>;
  evolutionApply: (version: string, signal?: AbortSignal) => Promise<unknown>;
  evolutionRollback: (version?: string, signal?: AbortSignal) => Promise<unknown>;
}

export const RUNTIME_MODE: RuntimeMode =
  import.meta.env.VITE_RUNTIME_MODE === 'http' ? 'http' : 'browser';

export const isBrowserRuntime = import.meta.env.VITE_RUNTIME_MODE !== 'http';

const browserClient: BrowserDemoClient | null =
  import.meta.env.VITE_RUNTIME_MODE === 'http' ? null : createBrowserDemoClient();

const activeClient: DemoApiClient =
  import.meta.env.VITE_RUNTIME_MODE === 'http'
    ? createHttpDemoClient()
    : (browserClient as BrowserDemoClient);

export function getRuntimeBootstrapStatus(): RuntimeBootstrapStatus {
  if (!browserClient) {
    return {
      phase: 'ready',
      stage: 'http',
      message: 'HTTP 后端对照模式',
    };
  }
  return browserClient.getBootstrapStatus();
}

export function subscribeRuntimeBootstrap(
  listener: (status: RuntimeBootstrapStatus) => void,
): () => void {
  if (!browserClient) {
    return () => {};
  }
  return browserClient.subscribeBootstrap(listener);
}

export const api: DemoApiClient = activeClient;
