import { createBrowserDemoClient, type BrowserDemoClient } from './engine/browserClient';
import { createHttpDemoClient } from './engine/httpClient';
import type {
  ActionResponse,
  AuditResponse,
  EvolutionStatus,
  MetricSample,
  OverviewData,
  ShaclReport,
  ShaclViolation,
  VkgPreset,
  VkgQueryResult,
} from './types';

export type RuntimeMode = 'browser' | 'http';

function stripQualifier(raw: string | null | undefined): string {
  const s = String(raw ?? '').trim();
  const hashIdx = s.lastIndexOf('#');
  if (hashIdx >= 0) return s.slice(hashIdx + 1);
  const slashIdx = s.lastIndexOf('/');
  if (slashIdx >= 0) return s.slice(slashIdx + 1);
  const colonIdx = s.lastIndexOf(':');
  if (colonIdx >= 0) return s.slice(colonIdx + 1);
  return s;
}

function isBlankNodeToken(raw: string | null | undefined, clean: string): boolean {
  const s = String(raw ?? '').trim();
  return s.startsWith('_:') || /^n3-|^b\d+$/i.test(clean);
}

export function normalizeShaclViolation(v: ShaclViolation): ShaclViolation {
  if (v.rule_code) {
    return v;
  }
  const cleanShape = stripQualifier(v.source_shape);
  const cleanPath = stripQualifier(v.path);
  let ruleCode: string;

  switch (cleanPath) {
    case 'remainingHealthyActiveUplinks':
      ruleCode =
        v.focus_node?.includes('/rdma/') ||
        v.focus_node?.includes(':rdma:') ||
        cleanShape === 'RdmaZeroDropGuardShape'
          ? 'RdmaZeroDropGuardShape.remainingHealthyActiveUplinks'
          : 'Tier1RedundancyShape.remainingHealthyActiveUplinks';
      break;
    case 'projectedUtilizationPct':
      ruleCode = 'BackupCapacityThresholdShape.projectedUtilizationPct';
      break;
    case 'targetLinkStatus':
      ruleCode = 'BackupCapacityThresholdShape.targetLinkStatus';
      break;
    case 'opticalRxDbm':
      ruleCode = 'BackupCapacityThresholdShape.opticalRxDbm';
      break;
    case 'freezePolicySatisfied':
      ruleCode = 'ChangeFreezeGuardShape.freezePolicySatisfied';
      break;
    case 'rollbackReady':
      ruleCode = 'ChangeRollbackGuardShape.rollbackReady';
      break;
    case 'crStatus':
      ruleCode = 'ChangeRollbackGuardShape.crStatus';
      break;
    case 'projectedEcnDropPct':
      ruleCode = 'RdmaZeroDropGuardShape.projectedEcnDropPct';
      break;
    default:
      if (cleanShape && !isBlankNodeToken(v.source_shape, cleanShape)) {
        ruleCode = cleanPath ? `${cleanShape}.${cleanPath}` : cleanShape;
      } else {
        ruleCode = cleanPath || 'unknown';
      }
      break;
  }

  return {
    ...v,
    rule_code: ruleCode,
  };
}

export function normalizeShaclReport(report: ShaclReport): ShaclReport {
  return {
    ...report,
    violations: (report.violations ?? []).map(normalizeShaclViolation),
  };
}

export function normalizeActionResponse(
  result: ActionResponse,
  _mode: RuntimeMode = 'browser',
): ActionResponse {
  const payload = result.audit?.request_payload ?? {};
  const after = result.audit?.after_snapshot ?? {};
  const receiptParams: Record<string, string | number | boolean> = {
    ...(result.receipt_params ?? {}),
  };

  const statusToken = result.executed ? 'COMMITTED' : 'REJECTED_SHACL';

  if (result.action_type === 'isolate_network_link') {
    if (receiptParams.link_id === undefined) {
      receiptParams.link_id = String(payload.link_id ?? result.target_entity ?? '');
    }
    if (receiptParams.suppressed_alarms === undefined) {
      const evs = after['telemetry.event_records'];
      if (Array.isArray(evs)) {
        receiptParams.suppressed_alarms = evs.length;
      }
    }
  } else if (result.action_type === 'reroute_traffic_backup') {
    const parts = String(result.target_entity ?? '').split('->');
    if (receiptParams.source_link_id === undefined) {
      receiptParams.source_link_id = String(
        payload.source_link_id ?? (parts[0] ? parts[0].trim() : ''),
      );
    }
    if (receiptParams.backup_link_id === undefined) {
      receiptParams.backup_link_id = String(
        payload.backup_link_id ?? (parts[1] ? parts[1].trim() : ''),
      );
    }
    if (receiptParams.projected_utilization_pct === undefined) {
      if (result.projected_utilization_pct !== undefined) {
        receiptParams.projected_utilization_pct = Number(result.projected_utilization_pct);
      } else if (typeof after.projected_utilization_pct === 'number') {
        receiptParams.projected_utilization_pct = after.projected_utilization_pct;
      } else {
        const m = String(result.message ?? '').match(/([0-9]+(?:\.[0-9]+)?)\s*%/);
        if (m) {
          receiptParams.projected_utilization_pct = Number(m[1]);
        }
      }
    }
    if (receiptParams.resolved_symptoms === undefined) {
      const evs = after['telemetry.event_records'];
      const extraCount = (result as ActionResponse & { resolved_symptom_alarms?: number })
        .resolved_symptom_alarms;
      if (typeof extraCount === 'number') {
        receiptParams.resolved_symptoms = extraCount;
      } else if (Array.isArray(evs)) {
        receiptParams.resolved_symptoms = evs.length;
      } else {
        const m = String(result.message ?? '').match(/收敛\s*(\d+)\s*条/);
        if (m) {
          receiptParams.resolved_symptoms = Number(m[1]);
        }
      }
    }
  } else if (result.action_type === 'rollback_change_request') {
    if (receiptParams.cr_id === undefined) {
      receiptParams.cr_id = String(payload.cr_id ?? result.target_entity ?? '');
    }
  }

  return {
    ...result,
    shacl: normalizeShaclReport(result.shacl),
    receipt_code: result.receipt_code ?? `${result.action_type}.${statusToken}`,
    receipt_params: receiptParams,
  };
}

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

function wrapWithNormalization(inner: DemoApiClient): DemoApiClient {
  return {
    mode: inner.mode,
    getOverview: (signal) => inner.getOverview(signal),
    getMetrics: (entityId, signal) => inner.getMetrics(entityId, signal),
    demoReset: (options) => inner.demoReset(options),
    seedDatabase: (dropAiFabric, signal) => inner.seedDatabase(dropAiFabric, signal),
    injectFault: (signal) => inner.injectFault(signal),
    getVkgPresets: (signal) => inner.getVkgPresets(signal),
    runVkgQuery: (sparql, signal) => inner.runVkgQuery(sparql, signal),
    actionReroute: async (sourceLinkId, backupLinkId, signal) =>
      normalizeActionResponse(
        await inner.actionReroute(sourceLinkId, backupLinkId, signal),
        inner.mode,
      ),
    actionIsolate: async (linkId, signal) =>
      normalizeActionResponse(await inner.actionIsolate(linkId, signal), inner.mode),
    actionRollbackChange: async (crId, signal) =>
      normalizeActionResponse(await inner.actionRollbackChange(crId, signal), inner.mode),
    actionUndo: (opId, signal) => inner.actionUndo(opId, signal),
    getAuditOperations: (signal) => inner.getAuditOperations(signal),
    getEvolutionStatus: (signal) => inner.getEvolutionStatus(signal),
    evolutionOnboardSource: (signal) => inner.evolutionOnboardSource(signal),
    evolutionDiscover: (signal) => inner.evolutionDiscover(signal),
    evolutionApply: (version, signal) => inner.evolutionApply(version, signal),
    evolutionRollback: (version, signal) => inner.evolutionRollback(version, signal),
  };
}

export const RUNTIME_MODE: RuntimeMode =
  import.meta.env.VITE_RUNTIME_MODE === 'http' ? 'http' : 'browser';

export const isBrowserRuntime = import.meta.env.VITE_RUNTIME_MODE !== 'http';

const browserClient: BrowserDemoClient | null =
  import.meta.env.VITE_RUNTIME_MODE === 'http' ? null : createBrowserDemoClient();

const rawClient: DemoApiClient =
  import.meta.env.VITE_RUNTIME_MODE === 'http'
    ? createHttpDemoClient()
    : (browserClient as BrowserDemoClient);

const activeClient: DemoApiClient = wrapWithNormalization(rawClient);

export function getRuntimeMode(): RuntimeMode {
  return activeClient.mode;
}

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
