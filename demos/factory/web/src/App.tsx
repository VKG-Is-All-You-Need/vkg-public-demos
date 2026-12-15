import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IS_STATIC_BROWSER_MODE,
  RUNTIME_MODE,
  api,
  subscribeRuntimeInitProgress,
  type BrowserEngineInitState,
} from './api';
import type { Locale } from 'vkg-i18n';
import {
  tFactory,
  type FactoryMessageKey,
  type LocalizedMessage,
} from './i18n/dict';
import {
  formatDuration,
  formatQueryModeLabel,
  formatRuntimeError,
} from './i18n/domain';
import { useLocale } from './i18n/useLocale';
import { ROLLBACKABLE_OP_TYPES } from './engine/browserEngine';
import { AssetInspector } from './components/AssetInspector';
import { AuditDrawer } from './components/AuditDrawer';
import { EvolutionPanel } from './components/EvolutionPanel';
import { FactoryStage } from './components/FactoryStage';
import { KineticActionPanel } from './components/KineticActionPanel';
import { VkgQueryPanel } from './components/VkgQueryPanel';
import type { FactorySceneController, ThemeMode } from './three/factoryScene';
import type {
  AssetTelemetryResponse,
  AuditChainStatus,
  DiscoveryResult,
  KineticActionResult,
  OverviewResponse,
  ProvOperation,
  ValidationResult,
  VkgPreset,
  VkgQueryResult,
} from './types';
import { VKG_FLYWHEEL_STAGE_ORDER, createTourController } from 'vkg-3d-layers/vkgTour';
import type {
  VkgFlywheelStage,
  VkgInfoTarget,
  VkgTourController,
  VkgTourState,
  VkgTourStepRuntimePatch,
  VkgView,
} from 'vkg-3d-layers/vkgTypes';
import {
  persistExplicitDemoTheme,
  resolveInitialDemoTheme,
} from 'vkg-3d-layers/themePreference';
import {
  FACTORY_TOUR_STORAGE_KEY,
  buildFactoryTourScenarios,
  buildQueryOverlay,
  type DrawerTab,
  type FactoryTourHooks,
} from './vkgAdapter';

const INITIAL_TOUR_STATE: VkgTourState = {
  active: false,
  index: -1,
  total: 6,
  step: null,
  paused: false,
  progress: 0,
  seen: false,
  status: 'idle',
  errorMessage: null,
  loadingText: null,
  measuredMs: null,
  runtimeBanner: null,
  runtimeMetrics: null,
  activeScenarioId: 'flywheel-closed-loop',
  scenarios: [],
  flywheelStage: null,
  completedLoops: 0,
  autoDemo: false,
  actionState: 'idle',
  actionError: null,
  actionBusy: false,
  timerDurationMs: 0,
};

const RECKLESS_STOP_PAYLOAD: Record<string, unknown> = {
  asset_id: 'CNC-02',
  technician_id: 'TECH-03',
  part_sku: 'SEAL-VITON-90',
  part_qty: 1,
  window_start_h: 1,
  window_duration_h: 6,
  action_type: 'RECKLESS_DIRECT_STOP_TEST',
};

const RUNTIME_STAGE_KEYS: Record<string, FactoryMessageKey> = {
  idle: 'runtime.idle',
  'pglite:creating': 'runtime.pgliteCreating',
  'pglite:ready': 'runtime.pgliteReady',
  'pglite:executing-ddl': 'runtime.pgliteExecutingDdl',
  'aas:seeding': 'runtime.aasSeeding',
  'pglite:initialized': 'runtime.pgliteInitialized',
  'http:ready': 'runtime.httpReady',
};

type ToastNotice = LocalizedMessage & {
  elapsedSeconds?: number;
  opSummary?: string;
  opSummaryFallback?: boolean;
};

function renderToastNotice(notice: ToastNotice, loc: Locale): string {
  const params = {
    ...notice.params,
    ...(notice.rawError
      ? { error: formatRuntimeError(notice.rawError, loc) ?? notice.rawError }
      : {}),
    ...(notice.elapsedSeconds !== undefined
      ? { elapsed: formatDuration(notice.elapsedSeconds, loc) }
      : {}),
    ...(notice.opSummary !== undefined
      ? { opSummary: notice.opSummary }
      : notice.opSummaryFallback
        ? { opSummary: tFactory(loc, 'tour.exec.compliantReadyFallback') }
        : {}),
  };
  return tFactory(loc, notice.key, params);
}

function makeAbortError(): Error {
  return new DOMException('Aborted', 'AbortError');
}

export function App() {
  const { locale, toggleLocale, t, toggleMeta, portalHref } = useLocale();
  const localeRef = useRef<Locale>(locale);
  localeRef.current = locale;
  const prevLocaleRef = useRef<Locale>(locale);

  const reducedMotion = useMemo(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const [theme, setTheme] = useState<ThemeMode>(() => resolveInitialDemoTheme());

  const handleToggleTheme = () => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      persistExplicitDemoTheme(next);
      return next;
    });
  };
  const [view, setView] = useState<VkgView>('physical');
  const [drawerOpen, setDrawerOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1340 : true,
  );
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('query');

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [runtimeInit, setRuntimeInit] = useState<BrowserEngineInitState>({
    stage: IS_STATIC_BROWSER_MODE ? 'idle' : 'http:ready',
    label: '',
    ready: !IS_STATIC_BROWSER_MODE,
    error: null,
  });
  const [selectedAssetId, setSelectedAssetId] = useState<string>('CNC-02');
  const [detailOpen, setDetailOpen] = useState<boolean>(false);
  const [infoTarget, setInfoTarget] = useState<VkgInfoTarget | null>(null);
  const [assetTelemetry, setAssetTelemetry] = useState<AssetTelemetryResponse | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState(false);

  const [presets, setPresets] = useState<VkgPreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [sparql, setSparql] = useState<string>('');
  const [vkgResult, setVkgResult] = useState<VkgQueryResult | null>(null);
  const [queryReplayKey, setQueryReplayKey] = useState<number>(0);
  const [vkgLoading, setVkgLoading] = useState(false);
  const [vkgError, setVkgError] = useState<string | null>(null);

  const [actionLocked, setActionLocked] = useState(false);
  const [kineticBusy, setKineticBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [lastKineticResult, setLastKineticResult] = useState<KineticActionResult | null>(null);

  const [auditOps, setAuditOps] = useState<ProvOperation[]>([]);
  const [auditChain, setAuditChain] = useState<AuditChainStatus | null>(null);

  const [evoBusy, setEvoBusy] = useState(false);
  const [evoSwitching, setEvoSwitching] = useState(false);
  const [lastSwitchSeconds, setLastSwitchSeconds] = useState<number | null>(null);
  const [evoDiscovery, setEvoDiscovery] = useState<DiscoveryResult | null>(null);
  const [evoValidation, setEvoValidation] = useState<ValidationResult | null>(null);
  const [evoMessage, setEvoMessage] = useState<LocalizedMessage | null>(null);

  // Live manual flywheel tracking (merged cleanly with Tour flywheel state)
  const [manualFlywheelStage, setManualFlywheelStage] = useState<VkgFlywheelStage | null>(null);
  const [flywheelBlocked, setFlywheelBlocked] = useState<boolean>(false);

  const [toast, setToast] = useState<ToastNotice | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Scene controller ref & Multi-Scenario Async Tour Controller
  const sceneRef = useRef<FactorySceneController | null>(null);
  const tourCtrlRef = useRef<VkgTourController | null>(null);
  const [tourCtrl, setTourCtrl] = useState<VkgTourController | null>(null);
  const [tourState, setTourState] = useState<VkgTourState>(INITIAL_TOUR_STATE);
  const preTourSnapshotRef = useRef<{ view: VkgView; drawerOpen: boolean }>({
    view: 'physical',
    drawerOpen: typeof window !== 'undefined' ? window.innerWidth >= 1340 : true,
  });

  // Shared single-flight action lock (acquired synchronously BEFORE any write request, held until settled)
  const sharedActionLockRef = useRef<boolean>(false);

  // Monotonic sequence counters protecting authoritative overview + 3D scene from stale responses
  const overviewSeqRef = useRef<number>(0);
  const appliedOverviewSeqRef = useRef<number>(0);
  const overviewRef = useRef<OverviewResponse | null>(null);
  const hitAssetsRef = useRef<string[]>([]);
  hitAssetsRef.current = vkgResult?.hit_assets ?? [];

  const viewRef = useRef(view);
  viewRef.current = view;
  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;
  const presetsRef = useRef(presets);
  presetsRef.current = presets;
  const selectedAssetIdRef = useRef(selectedAssetId);
  selectedAssetIdRef.current = selectedAssetId;
  const sparqlRef = useRef(sparql);
  sparqlRef.current = sparql;
  const auditOpsRef = useRef(auditOps);
  auditOpsRef.current = auditOps;
  const evoValidationRef = useRef(evoValidation);
  evoValidationRef.current = evoValidation;
  const tourActiveRef = useRef(tourState.active);
  tourActiveRef.current = tourState.active;

  const showToast = useCallback((next: ToastNotice) => {
    setToast(next);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast((prev) => (prev === next ? null : prev));
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    return subscribeRuntimeInitProgress((nextState) => {
      setRuntimeInit(nextState);
    });
  }, []);

  // Keep engine insets synced whenever right drawer opens/closes outside full-screen auto-touring
  useEffect(() => {
    const isGuidedStep = Boolean(
      tourState.active && (tourState.step?.targetSelector || tourState.step?.autoAction),
    );
    const isAutoTouring =
      tourState.active && !isGuidedStep && (tourState.step?.duration ?? 0) > 0;
    if (isAutoTouring) return;
    sceneRef.current?.setInsets({
      left: 24,
      right: drawerOpen ? 410 : 24,
      top: 64,
      bottom: 24,
    });
  }, [drawerOpen, tourState.active, tourState.step]);

  // ── Shared Single-Flight Lock Helper ────────────────────────────────────────
  const runWithSingleFlightLock = useCallback(
    async <T,>(task: () => Promise<T>): Promise<{ skipped: true } | { skipped: false; value: T }> => {
      if (sharedActionLockRef.current) {
        return { skipped: true };
      }
      sharedActionLockRef.current = true;
      setActionLocked(true);
      try {
        const value = await task();
        return { skipped: false, value };
      } finally {
        sharedActionLockRef.current = false;
        setActionLocked(false);
      }
    },
    [],
  );

  // ── Authoritative Shopfloor Snapshot -> Immediate 3D + React Sync (Decoupled) ──
  const applyAuthoritativeOverview = useCallback((data: OverviewResponse, seq?: number) => {
    const effectiveSeq = seq ?? ++overviewSeqRef.current;
    if (effectiveSeq < appliedOverviewSeqRef.current) {
      return false;
    }
    appliedOverviewSeqRef.current = effectiveSeq;
    overviewRef.current = data;
    setOverview(data);

    // Imperatively push authoritative snapshot straight into the 3D scene immediately
    // (guarantees 3D machine colors, spindle anims, reroute arcs, v1.1 carbon halos & Pin labels
    // are 100% up-to-date before autoDemo post-action hold timers start)
    const scene = sceneRef.current;
    if (scene) {
      scene.setSemanticVersion(data.semantic_version);
      scene.syncData(
        data.assets,
        data.orders,
        data.spare_parts,
        hitAssetsRef.current,
        data.carbon_meters,
      );
    }
    return true;
  }, []);

  const refreshAuthoritativeSnapshot = useCallback(
    async (signal?: AbortSignal): Promise<OverviewResponse> => {
      const seq = ++overviewSeqRef.current;
      const data = await api.overview(signal);
      if (!signal?.aborted) {
        applyAuthoritativeOverview(data, seq);
      }
      return data;
    },
    [applyAuthoritativeOverview],
  );

  const loadAudit = useCallback(async (signal?: AbortSignal) => {
    const data = await api.auditOperations(signal);
    if (!signal?.aborted) {
      setAuditOps(data.operations);
      setAuditChain(data.chain);
    }
    return data;
  }, []);

  const loadAssetTelemetry = useCallback(async (assetId: string, signal?: AbortSignal) => {
    setTelemetryLoading(true);
    try {
      const data = await api.assetTelemetry(assetId, signal);
      if (!signal?.aborted) {
        setAssetTelemetry(data);
      }
      return data;
    } finally {
      setTelemetryLoading(false);
    }
  }, []);

  const runVkgQuery = useCallback(async (queryText: string, signal?: AbortSignal) => {
    setVkgLoading(true);
    setVkgError(null);
    try {
      const res = await api.runVkgQuery(queryText, signal);
      if (!signal?.aborted) {
        hitAssetsRef.current = res.hit_assets;
        setVkgResult(res);
        setQueryReplayKey((k) => k + 1);
        setManualFlywheelStage('reason');
        setFlywheelBlocked(false);
      }
      return res;
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') throw err;
      setVkgError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setVkgLoading(false);
    }
  }, []);

  // Side-channel async refresh strictly decoupled from authoritative 3D snapshot via Promise.allSettled
  const refreshSideChannelsAsync = useCallback(
    (opts?: {
      assetId?: string;
      includeAudit?: boolean;
      includeTelemetry?: boolean;
      rerunSparql?: boolean;
    }) => {
      const sideTasks: Promise<unknown>[] = [];
      if (opts?.includeAudit !== false) {
        sideTasks.push(loadAudit());
      }
      if (opts?.includeTelemetry !== false) {
        sideTasks.push(loadAssetTelemetry(opts?.assetId ?? selectedAssetIdRef.current));
      }
      if (opts?.rerunSparql && sparqlRef.current) {
        sideTasks.push(runVkgQuery(sparqlRef.current));
      }
      if (sideTasks.length > 0) {
        void Promise.allSettled(sideTasks);
      }
    },
    [loadAudit, loadAssetTelemetry, runVkgQuery],
  );

  // Initial bootstrap: authoritative overview loads independently; side channels settle asynchronously
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await refreshAuthoritativeSnapshot();
      } catch (err) {
        if (active) {
          showToast({
            key: 'toast.overviewLoadFailed',
            rawError: err instanceof Error ? err.message : String(err),
          });
        }
      }

      const [presetRes] = await Promise.allSettled([
        api.vkgPresets(),
        loadAudit(),
        loadAssetTelemetry('CNC-02'),
      ]);
      if (!active) return;

      if (presetRes.status === 'fulfilled') {
        const list = presetRes.value.presets;
        setPresets(list);
        if (list.length > 0) {
          const first = list[0];
          setSelectedPresetId(first.id);
          setSparql(first.sparql);
          void runVkgQuery(first.sparql);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshAuthoritativeSnapshot, loadAudit, loadAssetTelemetry, runVkgQuery, showToast]);

  // ── Unified Single-Flight-Locked Action Executors ──────────────────────────
  // Shared identically by Tour `.tour-cta`, right workbench drawer buttons, and `autoDemo`.

  const executeRecklessStopUnified = useCallback(
    async (signal?: AbortSignal): Promise<VkgTourStepRuntimePatch> => {
      if (signal?.aborted) throw makeAbortError();
      const locked = await runWithSingleFlightLock(async () => {
        setKineticBusy(true);
        try {
          const res = await api.runKineticAction('schedule-maintenance', RECKLESS_STOP_PAYLOAD);
          setLastKineticResult(res);
          // Reconcile authoritative snapshot independently (confirming DB & 3D untouched)
          await refreshAuthoritativeSnapshot();
          refreshSideChannelsAsync({ assetId: 'CNC-02', includeAudit: true, includeTelemetry: true });

          const violCount = res.violations.length || 4;
          if (!res.ok) {
            setManualFlywheelStage('guard');
            setFlywheelBlocked(true);
            showToast({ key: 'toast.shaclBlocked', params: { count: violCount } });
            const project = (loc: Locale): VkgTourStepRuntimePatch => ({
              agentBanner: {
                status: 'blocked',
                text: tFactory(loc, 'tour.exec.recklessBanner', { count: violCount }),
              },
              metrics: [
                {
                  label: tFactory(loc, 'tour.exec.recklessMetricRuleLabel'),
                  value: tFactory(loc, 'tour.exec.recklessMetricRuleValue', { count: violCount }),
                  tone: 'danger',
                },
                {
                  label: tFactory(loc, 'tour.exec.recklessMetricDeadlineLabel'),
                  value: tFactory(loc, 'tour.exec.recklessMetricDeadlineValue'),
                  tone: 'warn',
                },
                {
                  label: tFactory(loc, 'tour.exec.recklessMetricDbLabel'),
                  value: tFactory(loc, 'tour.exec.recklessMetricDbValue'),
                  tone: 'ok',
                },
              ],
            });
            return {
              ...project(localeRef.current),
              projectForLocale: project,
            };
          }

          setManualFlywheelStage('act');
          setFlywheelBlocked(false);
          const opId = res.op_id ?? '';
          showToast({ key: 'toast.shaclPassed', params: { opId } });
          const projectAllowed = (loc: Locale): VkgTourStepRuntimePatch => ({
            agentBanner: {
              status: 'executed',
              text: tFactory(loc, 'tour.exec.allowedBanner', { opId }),
            },
          });
          return {
            ...projectAllowed(localeRef.current),
            projectForLocale: projectAllowed,
          };
        } finally {
          setKineticBusy(false);
        }
      });

      if (locked.skipped) {
        return {};
      }
      return locked.value;
    },
    [runWithSingleFlightLock, refreshAuthoritativeSnapshot, refreshSideChannelsAsync, showToast],
  );

  const executeCompliantClosedLoopUnified = useCallback(
    async (signal?: AbortSignal): Promise<VkgTourStepRuntimePatch> => {
      if (signal?.aborted) throw makeAbortError();
      const locked = await runWithSingleFlightLock(async () => {
        setKineticBusy(true);
        try {
          const currentOv = await refreshAuthoritativeSnapshot();
          if (signal?.aborted) throw makeAbortError();

          let rerouteOpId: string | undefined;
          let maintOpId: string | undefined;
          let lastRes: KineticActionResult | null = null;

          // Step 1: Reroute urgent order ORD-2026-8801 -> Line 2 certified backup WELD-01 (if still on CNC-02)
          const urgentOrder = currentOv.orders.find((o) => o.order_id === 'ORD-2026-8801');
          if (!urgentOrder || urgentOrder.assigned_asset_id === 'CNC-02') {
            const rerouteRes = await api.runKineticAction('reroute-order', {
              order_id: 'ORD-2026-8801',
              target_asset_id: 'WELD-01',
            });
            lastRes = rerouteRes;
            setLastKineticResult(rerouteRes);
            if (!rerouteRes.ok) {
              setManualFlywheelStage('guard');
              setFlywheelBlocked(true);
              await refreshAuthoritativeSnapshot();
              throw new Error(
                rerouteRes.violations[0]?.message ?? '合规转产未通过安全红线校验',
              );
            }
            rerouteOpId = rerouteRes.op_id;
          }

          // If user switched step or hit Esc mid-way, stop before step 2 and reconcile authoritative 3D snapshot!
          if (signal?.aborted) {
            await refreshAuthoritativeSnapshot();
            refreshSideChannelsAsync({ assetId: 'CNC-02', includeAudit: true, includeTelemetry: true });
            throw makeAbortError();
          }

          // Step 2: Assign certified technician TECH-01 + reserve bearing BRG-7014C-P4 & schedule maintenance on CNC-02
          const cncAsset = currentOv.assets.find((a) => a.asset_id === 'CNC-02');
          if (!cncAsset || cncAsset.status !== 'MAINTENANCE_SCHEDULED') {
            const maintRes = await api.runKineticAction('schedule-maintenance', {
              asset_id: 'CNC-02',
              technician_id: 'TECH-01',
              part_sku: 'BRG-7014C-P4',
              part_qty: 1,
              window_start_h: 2,
              window_duration_h: 6,
              action_type: 'SPINDLE_BEARING_REPLACEMENT',
            });
            lastRes = maintRes;
            setLastKineticResult(maintRes);
            if (!maintRes.ok) {
              setManualFlywheelStage('guard');
              setFlywheelBlocked(true);
              await refreshAuthoritativeSnapshot();
              throw new Error(
                maintRes.violations[0]?.message ?? '合规排单未通过安全红线校验',
              );
            }
            maintOpId = maintRes.op_id;
          }

          // CRITICAL: Always await authoritative snapshot & apply synchronously to 3D BEFORE resolving!
          const freshOv = await refreshAuthoritativeSnapshot();
          setManualFlywheelStage('act');
          setFlywheelBlocked(false);
          refreshSideChannelsAsync({
            assetId: 'CNC-02',
            includeAudit: true,
            includeTelemetry: true,
            rerunSparql: true,
          });

          const cncAfter = freshOv.assets.find((a) => a.asset_id === 'CNC-02');
          const ordAfter = freshOv.orders.find((o) => o.order_id === 'ORD-2026-8801');
          const targetAsset = ordAfter?.assigned_asset_id ?? 'WELD-01';
          const resolvedOpId = maintOpId ?? rerouteOpId ?? lastRes?.op_id;
          const riskCount = freshOv.kpis.orders_at_risk_count;
          const cncScheduled = cncAfter?.status === 'MAINTENANCE_SCHEDULED';
          showToast({
            key: 'toast.compliantDone',
            params: { targetAsset },
            ...(resolvedOpId ? { opSummary: resolvedOpId } : { opSummaryFallback: true }),
          });

          const project = (loc: Locale): VkgTourStepRuntimePatch => {
            const opSummary = resolvedOpId ?? tFactory(loc, 'tour.exec.compliantReadyFallback');
            return {
              agentBanner: {
                status: 'executed',
                text: tFactory(loc, 'tour.exec.compliantBanner', {
                  targetAsset,
                  opSummary,
                }),
              },
              metrics: [
                {
                  label: tFactory(loc, 'tour.exec.compliantMetricHostLabel'),
                  value: targetAsset,
                  tone: 'ok',
                },
                {
                  label: tFactory(loc, 'tour.exec.compliantMetricCncLabel'),
                  value: cncScheduled
                    ? tFactory(loc, 'tour.exec.compliantMetricCncScheduled')
                    : (cncAfter?.status ??
                      tFactory(loc, 'tour.exec.compliantMetricCncControlled')),
                  tone: 'ok',
                },
                {
                  label: tFactory(loc, 'tour.exec.compliantMetricRiskLabel'),
                  value:
                    riskCount === 0
                      ? tFactory(loc, 'tour.exec.compliantMetricRiskSafe')
                      : tFactory(loc, 'tour.exec.compliantMetricRiskCount', { count: riskCount }),
                  tone: riskCount === 0 ? 'ok' : 'warn',
                },
              ],
            };
          };
          return {
            ...project(localeRef.current),
            projectForLocale: project,
          };
        } finally {
          setKineticBusy(false);
        }
      });

      if (locked.skipped) {
        return {};
      }
      return locked.value;
    },
    [runWithSingleFlightLock, refreshAuthoritativeSnapshot, refreshSideChannelsAsync, showToast],
  );

  const executeRollbackUnified = useCallback(
    async (explicitOpId?: string, signal?: AbortSignal): Promise<VkgTourStepRuntimePatch> => {
      if (signal?.aborted) throw makeAbortError();
      const locked = await runWithSingleFlightLock(async () => {
        setKineticBusy(true);
        try {
          const auditBefore = await loadAudit().catch(() => ({
            operations: auditOpsRef.current,
            chain: null,
          }));
          if (signal?.aborted) throw makeAbortError();

          const isOpRollbackable = (op: (typeof auditBefore.operations)[number]): boolean =>
            typeof op.can_rollback === 'boolean'
              ? op.can_rollback
              : !op.rolled_back && op.shacl_conforms && ROLLBACKABLE_OP_TYPES.has(op.op_type);
          const targetOp = explicitOpId
            ? auditBefore.operations.find((op) => op.op_id === explicitOpId)
            : auditBefore.operations.find(isOpRollbackable);

          if (!targetOp) {
            await refreshAuthoritativeSnapshot();
            const count = auditBefore.chain?.checked_count ?? auditBefore.operations.length;
            showToast({ key: 'toast.noRollbackTarget', params: { count } });
            const projectNone = (loc: Locale): VkgTourStepRuntimePatch => ({
              agentBanner: {
                status: 'evolved',
                text: tFactory(loc, 'tour.exec.rollbackNoneBanner', { count }),
              },
              metrics: [
                {
                  label: tFactory(loc, 'tour.exec.rollbackNoneMetricCheckLabel'),
                  value: tFactory(loc, 'tour.exec.rollbackNoneMetricCheckValue'),
                  tone: 'ok',
                },
                {
                  label: tFactory(loc, 'tour.exec.rollbackMetricCountLabel'),
                  value: tFactory(loc, 'tour.exec.rollbackMetricCountValue', { count }),
                  tone: 'neutral',
                },
              ],
            });
            return {
              ...projectNone(localeRef.current),
              keepActionable: true,
              projectForLocale: projectNone,
            };
          }

          try {
            await api.rollbackOperation(targetOp.op_id);
          } catch (err) {
            const status = (err as { status?: number })?.status;
            // If guided/autoDemo encountered a stale pre-reset op (HTTP 409 row_version conflict),
            // reconcile gracefully and surface the row-version protection receipt
            if (!explicitOpId && status === 409) {
              await refreshAuthoritativeSnapshot();
              const auditAfter = await loadAudit().catch(() => auditBefore);
              const count = auditAfter.chain?.checked_count ?? auditAfter.operations.length;
              const projectConflict = (loc: Locale): VkgTourStepRuntimePatch => ({
                agentBanner: {
                  status: 'info',
                  text: tFactory(loc, 'tour.exec.rollbackConflictBanner', {
                    opId: targetOp.op_id,
                    count,
                  }),
                },
                metrics: [
                  {
                    label: tFactory(loc, 'tour.exec.rollbackConflictMetricLabel'),
                    value: tFactory(loc, 'tour.exec.rollbackConflictMetricValue'),
                    tone: 'warn',
                  },
                  {
                    label: tFactory(loc, 'tour.exec.rollbackMetricChainLabel'),
                    value: tFactory(loc, 'tour.exec.rollbackMetricCountValue', { count }),
                    tone: 'ok',
                  },
                ],
              });
              return {
                ...projectConflict(localeRef.current),
                projectForLocale: projectConflict,
              };
            }
            throw err;
          }

          // CRITICAL: Refresh authoritative 3D snapshot FIRST & synchronously before resolving!
          const freshOv = await refreshAuthoritativeSnapshot();
          const auditAfter = await loadAudit().catch(() => null);
          refreshSideChannelsAsync({
            assetId: selectedAssetIdRef.current,
            includeAudit: false,
            includeTelemetry: true,
            rerunSparql: true,
          });

          setManualFlywheelStage('evolve');
          setFlywheelBlocked(false);
          showToast({ key: 'toast.rollbackDone', params: { opId: targetOp.op_id } });

          const cncAfter = freshOv.assets.find((a) => a.asset_id === 'CNC-02');
          const chainCount = auditAfter?.chain?.checked_count ?? (auditBefore.chain?.checked_count ?? 0) + 1;
          const cncScheduled = cncAfter?.status === 'MAINTENANCE_SCHEDULED';
          const projectDone = (loc: Locale): VkgTourStepRuntimePatch => ({
            agentBanner: {
              status: 'executed',
              text: tFactory(loc, 'tour.exec.rollbackDoneBanner', {
                opId: targetOp.op_id,
                count: chainCount,
              }),
            },
            metrics: [
              {
                label: tFactory(loc, 'tour.exec.rollbackMetricOpLabel'),
                value: targetOp.op_id,
                tone: 'ok',
              },
              {
                label: tFactory(loc, 'tour.exec.compliantMetricCncLabel'),
                value: cncScheduled
                  ? tFactory(loc, 'tour.exec.compliantMetricCncScheduled')
                  : tFactory(loc, 'tour.exec.rollbackMetricCncRestored'),
                tone: cncAfter?.risk_level === 'CRITICAL' ? 'warn' : 'ok',
              },
              {
                label: tFactory(loc, 'tour.exec.rollbackMetricChainLabel'),
                value: tFactory(loc, 'tour.exec.rollbackMetricChainIntact', { count: chainCount }),
                tone: 'ok',
              },
            ],
          });
          return {
            ...projectDone(localeRef.current),
            projectForLocale: projectDone,
          };
        } finally {
          setKineticBusy(false);
        }
      });

      if (locked.skipped) {
        return {};
      }
      return locked.value;
    },
    [runWithSingleFlightLock, loadAudit, refreshAuthoritativeSnapshot, refreshSideChannelsAsync, showToast],
  );

  const executeValidateAndApplyV11Unified = useCallback(
    async (signal?: AbortSignal): Promise<VkgTourStepRuntimePatch> => {
      if (signal?.aborted) throw makeAbortError();
      const locked = await runWithSingleFlightLock(async () => {
        setEvoBusy(true);
        setEvoSwitching(true);
        setLastSwitchSeconds(null);
        setEvoMessage({ key: 'evo.msg.switching' });
        const t0 = performance.now();
        try {
          let currentOv = await refreshAuthoritativeSnapshot();
          if (signal?.aborted) throw makeAbortError();

          if (currentOv.semantic_version === 'v1.1') {
            setManualFlywheelStage('evolve');
            setFlywheelBlocked(false);
            setEvoMessage({ key: 'evo.msg.alreadyV11' });
            const projectAlready = (loc: Locale): VkgTourStepRuntimePatch => ({
              agentBanner: {
                status: 'evolved',
                text: tFactory(loc, 'tour.exec.evoAlreadyBanner'),
              },
              metrics: [
                {
                  label: tFactory(loc, 'tour.exec.evoAlreadyMetricVerLabel'),
                  value: 'v1.1',
                  tone: 'ok',
                },
                {
                  label: tFactory(loc, 'tour.exec.evoAlreadyMetricDowntimeLabel'),
                  value: tFactory(loc, 'tour.exec.evoAlreadyMetricDowntimeValue'),
                  tone: 'ok',
                },
              ],
            });
            return {
              ...projectAlready(localeRef.current),
              projectForLocale: projectAlready,
            };
          }

          if (!currentOv.evolution.source_injected) {
            await api.injectCarbonSource();
            if (signal?.aborted) {
              await refreshAuthoritativeSnapshot();
              throw makeAbortError();
            }
          }

          if (!currentOv.evolution.v11_generated) {
            const disc = await api.discoverV11();
            setEvoDiscovery(disc);
            currentOv = await refreshAuthoritativeSnapshot();
            if (signal?.aborted) throw makeAbortError();
          }

          if (currentOv.evolution.v11_status !== 'VALIDATED' && !evoValidationRef.current?.ok) {
            const val = await api.validateV11();
            setEvoValidation(val);
            if (!val.ok) {
              setManualFlywheelStage('guard');
              setFlywheelBlocked(true);
              setEvoMessage({ key: 'evo.msg.validateFailed' });
              throw new Error('v1.1 双门禁安全体检未通过');
            }
            if (signal?.aborted) {
              await refreshAuthoritativeSnapshot();
              throw makeAbortError();
            }
          }

          setEvoMessage({ key: 'evo.msg.switchingLayer' });
          const res = await api.applyEvolution('v1.1');
          const sec = res.elapsed_s ?? (performance.now() - t0) / 1000;
          const elapsedCompact =
            sec < 0.1 ? `${Math.max(1, Math.round(sec * 1000))}ms` : `${sec.toFixed(1)}s`;
          setLastSwitchSeconds(sec);

          // CRITICAL: Immediately refresh authoritative snapshot & push v1.1 + carbon rings to 3D!
          const freshOv = await refreshAuthoritativeSnapshot();
          refreshSideChannelsAsync({
            assetId: selectedAssetIdRef.current,
            includeAudit: true,
            includeTelemetry: true,
          });

          setManualFlywheelStage('evolve');
          setFlywheelBlocked(false);
          if (!tourActiveRef.current) {
            tourCtrlRef.current?.markLoopCompleted();
          }
          setEvoMessage({ key: 'evo.msg.applied' });
          showToast({ key: 'toast.evoApplied', elapsedSeconds: sec });

          const meterCount = freshOv.carbon_meters.length || 6;
          const measuredMs = Math.max(1, Math.round(sec * 1000));
          const projectApplied = (loc: Locale): VkgTourStepRuntimePatch => ({
            agentBanner: {
              status: 'evolved',
              text: tFactory(loc, 'tour.exec.evoAppliedBanner', {
                version: freshOv.semantic_version,
                elapsed: formatDuration(sec, loc),
              }),
            },
            metrics: [
              {
                label: tFactory(loc, 'tour.exec.evoMetricVerLabel'),
                value: freshOv.semantic_version,
                tone: 'ok',
              },
              {
                label: tFactory(loc, 'tour.exec.evoMetricElapsedLabel'),
                value: elapsedCompact,
                tone: 'ok',
              },
              {
                label: tFactory(loc, 'tour.exec.evoMetricMetersLabel'),
                value: tFactory(loc, 'tour.exec.evoMetricMetersValue', { count: meterCount }),
                tone: 'ok',
              },
            ],
          });
          return {
            measuredMs,
            ...projectApplied(localeRef.current),
            projectForLocale: projectApplied,
          };
        } catch (err) {
          if ((err as { name?: string })?.name !== 'AbortError') {
            setEvoMessage({
              key: 'evo.msg.applyFailed',
              rawError: err instanceof Error ? err.message : String(err),
            });
          }
          throw err;
        } finally {
          setEvoSwitching(false);
          setEvoBusy(false);
        }
      });

      if (locked.skipped) {
        return {};
      }
      return locked.value;
    },
    [runWithSingleFlightLock, refreshAuthoritativeSnapshot, refreshSideChannelsAsync, showToast],
  );

  // Route right-drawer button clicks through Tour controller when currently on matching guided step
  const dispatchGuidedOrDirect = useCallback(
    async (expectedTargetSelector: string, directRunner: () => Promise<unknown>) => {
      const ctrl = tourCtrlRef.current;
      const st = ctrl?.getState();
      if (
        ctrl &&
        st &&
        st.active &&
        st.status === 'ready' &&
        st.step?.targetSelector === expectedTargetSelector &&
        st.step.autoAction &&
        (st.actionState === 'guiding' ||
          st.actionState === 'clicking' ||
          st.actionState === 'error')
      ) {
        await ctrl.triggerStepAction();
        return;
      }
      try {
        await directRunner();
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        showToast({
          key: 'toast.opFailed',
          rawError: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [showToast],
  );

  // Always-fresh async hooks consumed by the 4 executive Tour scenarios
  const tourHooksRef = useRef<FactoryTourHooks>({
    setViewSilent: () => {},
    setInsets: () => {},
    flyTour: () => {},
    getPhysicalOverviewPose: () => undefined,
    selectAssetSilent: () => {},
    closeDetailCard: () => {},
    setDrawer: () => {},
    setFlywheelBlocked: () => {},
    demoReset: async () => {
      throw new Error('not mounted');
    },
    injectShock: async () => ({}),
    refreshOverview: async () => {
      throw new Error('not mounted');
    },
    refreshAudit: async () => {
      throw new Error('not mounted');
    },
    runPresetQuery: async () => null,
    injectAndDiscoverEsg: async () => {
      throw new Error('not mounted');
    },
    ensureV11Generated: async () => {},
    executeRecklessStop: async () => ({}),
    executeCompliantClosedLoop: async () => ({}),
    executeRollbackLatest: async () => ({}),
    executeValidateAndApplyV11: async () => ({}),
  });

  tourHooksRef.current = {
    setViewSilent: (nextView) => {
      sceneRef.current?.setView(nextView, { flyCamera: false });
      setView(nextView);
    },
    setInsets: (insets) => {
      sceneRef.current?.setInsets(insets);
    },
    flyTour: (step) => {
      sceneRef.current?.tour(step);
    },
    getPhysicalOverviewPose: () => sceneRef.current?.getPhysicalHomePose(),
    selectAssetSilent: (assetId) => {
      setSelectedAssetId(assetId);
      sceneRef.current?.selectAsset(assetId, false);
      void loadAssetTelemetry(assetId).catch(() => {});
    },
    closeDetailCard: () => {
      setDetailOpen(false);
      setInfoTarget(null);
    },
    setDrawer: (open, tab) => {
      setDrawerOpen(open);
      if (tab) setDrawerTab(tab);
    },
    setFlywheelBlocked: (blocked) => setFlywheelBlocked(blocked),
    demoReset: async (targetVersion, signal) => {
      const res = await api.demoReset(targetVersion, signal);
      if (!signal.aborted) {
        applyAuthoritativeOverview(res.overview);
        setAuditChain(res.audit_chain);
        setLastKineticResult(null);
        refreshSideChannelsAsync({ assetId: 'CNC-02', includeAudit: true, includeTelemetry: true });
      }
      return res;
    },
    injectShock: async (assetId, signal) => {
      const res = await api.injectShock(assetId, signal);
      if (!signal.aborted) {
        refreshSideChannelsAsync({ assetId, includeAudit: false, includeTelemetry: true });
      }
      return res;
    },
    refreshOverview: async (signal) => {
      const ov = await refreshAuthoritativeSnapshot(signal);
      if (!signal.aborted) {
        refreshSideChannelsAsync({ includeAudit: true, includeTelemetry: false });
      }
      return ov;
    },
    refreshAudit: async (signal) => loadAudit(signal),
    runPresetQuery: async (presetId, signal) => {
      let list = presetsRef.current;
      if (list.length === 0) {
        const payload = await api.vkgPresets(signal);
        list = payload.presets;
        if (!signal.aborted) setPresets(list);
      }
      const target = list.find((p) => p.id === presetId) ?? list[0];
      if (!target) return null;
      if (!signal.aborted) {
        setSelectedPresetId(target.id);
        setSparql(target.sparql);
      }
      return runVkgQuery(target.sparql, signal);
    },
    injectAndDiscoverEsg: async (signal) => {
      await api.injectCarbonSource(signal);
      if (signal.aborted) throw makeAbortError();
      const disc = await api.discoverV11(signal);
      if (!signal.aborted) {
        setEvoDiscovery(disc);
      }
      return disc;
    },
    ensureV11Generated: async (signal) => {
      const ov = await refreshAuthoritativeSnapshot(signal);
      if (signal.aborted) return;
      if (!ov.evolution.source_injected) {
        await api.injectCarbonSource(signal);
        if (signal.aborted) return;
      }
      if (!ov.evolution.v11_generated) {
        const disc = await api.discoverV11(signal);
        if (!signal.aborted) setEvoDiscovery(disc);
        await refreshAuthoritativeSnapshot(signal);
      }
    },
    executeRecklessStop: (signal) => executeRecklessStopUnified(signal),
    executeCompliantClosedLoop: (signal) => executeCompliantClosedLoopUnified(signal),
    executeRollbackLatest: (signal) => executeRollbackUnified(undefined, signal),
    executeValidateAndApplyV11: (signal) => executeValidateAndApplyV11Unified(signal),
  };

  const tourHooksProxyRef = useRef<FactoryTourHooks>({
    setViewSilent: (v) => tourHooksRef.current.setViewSilent(v),
    setInsets: (ins) => tourHooksRef.current.setInsets(ins),
    flyTour: (s) => tourHooksRef.current.flyTour(s),
    getPhysicalOverviewPose: () => tourHooksRef.current.getPhysicalOverviewPose(),
    selectAssetSilent: (id) => tourHooksRef.current.selectAssetSilent(id),
    closeDetailCard: () => tourHooksRef.current.closeDetailCard(),
    setDrawer: (open, tab) => tourHooksRef.current.setDrawer(open, tab),
    setFlywheelBlocked: (b) => tourHooksRef.current.setFlywheelBlocked(b),
    demoReset: (ver, sig) => tourHooksRef.current.demoReset(ver, sig),
    injectShock: (id, sig) => tourHooksRef.current.injectShock(id, sig),
    refreshOverview: (sig) => tourHooksRef.current.refreshOverview(sig),
    refreshAudit: (sig) => tourHooksRef.current.refreshAudit(sig),
    runPresetQuery: (pid, sig) => tourHooksRef.current.runPresetQuery(pid, sig),
    injectAndDiscoverEsg: (sig) => tourHooksRef.current.injectAndDiscoverEsg(sig),
    ensureV11Generated: (sig) => tourHooksRef.current.ensureV11Generated(sig),
    executeRecklessStop: (sig) => tourHooksRef.current.executeRecklessStop(sig),
    executeCompliantClosedLoop: (sig) => tourHooksRef.current.executeCompliantClosedLoop(sig),
    executeRollbackLatest: (sig) => tourHooksRef.current.executeRollbackLatest(sig),
    executeValidateAndApplyV11: (sig) => tourHooksRef.current.executeValidateAndApplyV11(sig),
  });

  // Mount native multi-scenario async `createTourController` (autoDemo defaults to false)
  useEffect(() => {
    let cancelled = false;
    const activeLocale = localeRef.current;
    const scenarios = buildFactoryTourScenarios(tourHooksProxyRef.current, activeLocale);

    const ctrl = createTourController({
      storageKey: FACTORY_TOUR_STORAGE_KEY,
      scenarios,
      initialScenarioId: 'flywheel-closed-loop',
      initialAutoDemo: false,
      locale: activeLocale,
      isExternalActionBusy: () => sharedActionLockRef.current,
      reducedMotion,
      listenEscape: true,
      onStep: () => {
        // Reconcile 3D scene with authoritative backend state after any step switch
        if (!cancelled) {
          void refreshAuthoritativeSnapshot().catch(() => {});
        }
      },
      onChange: (nextState) => {
        if (!cancelled) setTourState(nextState);
      },
      onExit: (reason) => {
        sceneRef.current?.tour(null);
        if (reason === 'dispose' || cancelled) return;
        const snap = preTourSnapshotRef.current;
        setFlywheelBlocked(false);
        sceneRef.current?.setInsets({
          left: 24,
          right: snap.drawerOpen ? 410 : 24,
          top: 64,
          bottom: 24,
        });
        setDrawerOpen(snap.drawerOpen);
        setView(snap.view);
        sceneRef.current?.setView(snap.view, { flyCamera: false });
        sceneRef.current?.resetView();
        // Always reconcile with authoritative snapshot on Esc / skip / complete
        void refreshAuthoritativeSnapshot().catch(() => {});
        refreshSideChannelsAsync({ includeAudit: true, includeTelemetry: true });
      },
    });

    tourCtrlRef.current = ctrl;
    setTourCtrl(ctrl);
    setTourState(ctrl.getState());

    let autoStartTimer: number | null = null;
    if (!ctrl.isSeen()) {
      autoStartTimer = window.setTimeout(() => {
        if (cancelled || !sceneRef.current) return;
        preTourSnapshotRef.current = {
          view: viewRef.current,
          drawerOpen: drawerOpenRef.current,
        };
        ctrl.start(0);
      }, 450);
    }

    return () => {
      cancelled = true;
      if (autoStartTimer !== null) window.clearTimeout(autoStartTimer);
      tourCtrlRef.current = null;
      ctrl.dispose();
    };
  }, [reducedMotion, refreshAuthoritativeSnapshot, refreshSideChannelsAsync]);

  // Re-project tour scenarios and active step banners/metrics in place on locale toggle (never restarts/re-runs autoAction)
  useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;
    tourCtrlRef.current?.setLocale(
      locale,
      buildFactoryTourScenarios(tourHooksProxyRef.current, locale),
    );
  }, [locale]);

  const handleToggleTour = useCallback(() => {
    if (!tourCtrl) return;
    if (tourState.active) {
      tourCtrl.skip();
    } else {
      preTourSnapshotRef.current = {
        view: viewRef.current,
        drawerOpen: drawerOpenRef.current,
      };
      tourCtrl.switchScenario(tourState.activeScenarioId ?? 'flywheel-closed-loop', 0);
    }
  }, [tourCtrl, tourState.active, tourState.activeScenarioId]);

  const handleSelectFlywheelStage = useCallback(
    (stage: VkgFlywheelStage) => {
      const idx = VKG_FLYWHEEL_STAGE_ORDER.indexOf(stage);
      if (idx < 0) return;
      if (tourCtrl) {
        if (!tourState.active) {
          preTourSnapshotRef.current = {
            view: viewRef.current,
            drawerOpen: drawerOpenRef.current,
          };
        }
        tourCtrl.switchScenario('flywheel-closed-loop', idx);
        return;
      }
      // Fallback mapping outside tour
      setManualFlywheelStage(stage);
      setDrawerOpen(true);
      if (stage === 'reason') setDrawerTab('query');
      else if (stage === 'guard' || stage === 'act') setDrawerTab('kinetic');
      else if (stage === 'evolve') setDrawerTab('evolution');
    },
    [tourCtrl, tourState.active],
  );

  const handleUserViewChange = useCallback(
    (next: VkgView) => {
      if (tourState.active) {
        sceneRef.current?.tour(null);
      }
      setView(next);
    },
    [tourState.active],
  );

  const handleToggleDrawer = useCallback(() => {
    setDrawerOpen((prev) => {
      const next = !prev;
      sceneRef.current?.setInsets({
        left: 24,
        right: next ? 410 : 24,
        top: 64,
        bottom: 24,
      });
      if (!tourState.active) {
        window.requestAnimationFrame(() => sceneRef.current?.resetView());
      }
      return next;
    });
  }, [tourState.active]);

  const handleSelectAsset = useCallback(
    (assetId: string) => {
      setSelectedAssetId(assetId);
      setInfoTarget(null);
      setDetailOpen(true);
      void loadAssetTelemetry(assetId).catch(() => {});
    },
    [loadAssetTelemetry],
  );

  const handleSelectPreset = useCallback(
    (preset: VkgPreset) => {
      setSelectedPresetId(preset.id);
      setSparql(preset.sparql);
      void runVkgQuery(preset.sparql);
    },
    [runVkgQuery],
  );

  const handleInjectShock = useCallback(async () => {
    await runWithSingleFlightLock(async () => {
      setKineticBusy(true);
      try {
        await api.injectShock('CNC-02');
        await refreshAuthoritativeSnapshot();
        setSelectedAssetId('CNC-02');
        setManualFlywheelStage('sense');
        setFlywheelBlocked(false);
        showToast({ key: 'toast.shockInjected' });
        refreshSideChannelsAsync({
          assetId: 'CNC-02',
          includeAudit: false,
          includeTelemetry: true,
          rerunSparql: true,
        });
      } catch (err) {
        showToast({
          key: 'toast.shockFailed',
          rawError: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setKineticBusy(false);
      }
    });
  }, [runWithSingleFlightLock, refreshAuthoritativeSnapshot, refreshSideChannelsAsync, showToast]);

  const handleRecklessStopClick = useCallback(() => {
    void dispatchGuidedOrDirect('[data-tour-target="action-reckless-stop"]', () =>
      executeRecklessStopUnified(),
    );
  }, [dispatchGuidedOrDirect, executeRecklessStopUnified]);

  const handleCompliantClosedLoopClick = useCallback(() => {
    void dispatchGuidedOrDirect('[data-tour-target="action-compliant-closed-loop"]', () =>
      executeCompliantClosedLoopUnified(),
    );
  }, [dispatchGuidedOrDirect, executeCompliantClosedLoopUnified]);

  const handleRunKineticAction = useCallback(
    async (
      endpoint: 'schedule-maintenance' | 'reroute-order' | 'reserve-part',
      payload: Record<string, unknown>,
    ) => {
      await runWithSingleFlightLock(async () => {
        setKineticBusy(true);
        try {
          const res = await api.runKineticAction(endpoint, payload);
          setLastKineticResult(res);
          await refreshAuthoritativeSnapshot();
          refreshSideChannelsAsync({
            assetId: selectedAssetIdRef.current,
            includeAudit: true,
            includeTelemetry: true,
            rerunSparql: res.ok,
          });
          if (res.ok) {
            setManualFlywheelStage('act');
            setFlywheelBlocked(false);
            showToast({ key: 'toast.actionCommitted', params: { opId: res.op_id ?? '' } });
          } else {
            setManualFlywheelStage('guard');
            setFlywheelBlocked(true);
            showToast({ key: 'toast.shaclBlocked', params: { count: res.violations.length } });
          }
        } catch (err) {
          showToast({
            key: 'toast.actionFailed',
            rawError: err instanceof Error ? err.message : String(err),
          });
        } finally {
          setKineticBusy(false);
        }
      });
    },
    [runWithSingleFlightLock, refreshAuthoritativeSnapshot, refreshSideChannelsAsync, showToast],
  );

  const handleRollbackOp = useCallback(
    (opId: string) => {
      const latestRollbackableId =
        auditOpsRef.current.find((op) =>
          typeof op.can_rollback === 'boolean'
            ? op.can_rollback
            : !op.rolled_back && op.shacl_conforms && ROLLBACKABLE_OP_TYPES.has(op.op_type),
        )?.op_id ?? null;
      if (opId === latestRollbackableId) {
        void dispatchGuidedOrDirect('[data-tour-target="action-rollback-latest"]', () =>
          executeRollbackUnified(opId),
        );
        return;
      }
      void executeRollbackUnified(opId).catch((err) => {
        if ((err as { name?: string })?.name === 'AbortError') return;
        showToast({
          key: 'toast.rollbackFailed',
          rawError: err instanceof Error ? err.message : String(err),
        });
      });
    },
    [dispatchGuidedOrDirect, executeRollbackUnified, showToast],
  );

  // Audit-preserving executive replay reset (`POST /api/demo/reset`)
  const handleDemoReset = useCallback(async () => {
    await runWithSingleFlightLock(async () => {
      setResetBusy(true);
      try {
        const res = await api.demoReset('v1.0');
        applyAuthoritativeOverview(res.overview);
        setAuditChain(res.audit_chain);
        setLastKineticResult(null);
        setFlywheelBlocked(false);
        setManualFlywheelStage(null);
        refreshSideChannelsAsync({
          assetId: selectedAssetIdRef.current,
          includeAudit: true,
          includeTelemetry: true,
        });
        const firstPreset = presetsRef.current[0];
        if (firstPreset) {
          setSelectedPresetId(firstPreset.id);
          setSparql(firstPreset.sparql);
          void runVkgQuery(firstPreset.sparql);
        }
        showToast({
          key: 'toast.demoResetDone',
          params: {
            version: res.active_version,
            count: res.audit_chain.checked_count,
          },
        });
      } catch (err) {
        showToast({
          key: 'toast.demoResetFailed',
          rawError: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setResetBusy(false);
      }
    });
  }, [
    runWithSingleFlightLock,
    applyAuthoritativeOverview,
    refreshSideChannelsAsync,
    runVkgQuery,
    showToast,
  ]);

  // Dynamic Extension (Online Schema Evolution v1.0 <-> v1.1)
  const handleInjectCarbonSource = useCallback(async () => {
    await runWithSingleFlightLock(async () => {
      setEvoBusy(true);
      setEvoMessage(null);
      try {
        await api.injectCarbonSource();
        await refreshAuthoritativeSnapshot();
        setManualFlywheelStage('sense');
        setEvoMessage({ key: 'evo.msg.injected' });
      } catch (err) {
        setEvoMessage({
          key: 'evo.msg.injectFailed',
          rawError: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setEvoBusy(false);
      }
    });
  }, [runWithSingleFlightLock, refreshAuthoritativeSnapshot]);

  const handleDiscoverV11 = useCallback(async () => {
    await runWithSingleFlightLock(async () => {
      setEvoBusy(true);
      setEvoMessage(null);
      try {
        const res = await api.discoverV11();
        setEvoDiscovery(res);
        await refreshAuthoritativeSnapshot();
        setManualFlywheelStage('reason');
        setEvoMessage({
          key: 'evo.msg.discovered',
          params: { count: res.discovered_columns.length },
        });
      } catch (err) {
        setEvoMessage({
          key: 'evo.msg.discoverFailed',
          rawError: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setEvoBusy(false);
      }
    });
  }, [runWithSingleFlightLock, refreshAuthoritativeSnapshot]);

  const handleValidateV11 = useCallback(async () => {
    await runWithSingleFlightLock(async () => {
      setEvoBusy(true);
      setEvoMessage(null);
      try {
        const res = await api.validateV11();
        setEvoValidation(res);
        await refreshAuthoritativeSnapshot();
        setManualFlywheelStage('guard');
        setFlywheelBlocked(!res.ok);
        setEvoMessage({
          key: res.ok ? 'evo.msg.validatedPass' : 'evo.msg.validateFailed',
        });
      } catch (err) {
        setEvoMessage({
          key: 'evo.msg.validateError',
          rawError: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setEvoBusy(false);
      }
    });
  }, [runWithSingleFlightLock, refreshAuthoritativeSnapshot]);

  const handleApplyV11Click = useCallback(() => {
    void dispatchGuidedOrDirect('[data-tour-target="action-evo-apply-v11"]', () =>
      executeValidateAndApplyV11Unified(),
    );
  }, [dispatchGuidedOrDirect, executeValidateAndApplyV11Unified]);

  const handleRollbackV10 = useCallback(async () => {
    await runWithSingleFlightLock(async () => {
      setEvoBusy(true);
      setEvoSwitching(true);
      setLastSwitchSeconds(null);
      setEvoMessage({ key: 'evo.msg.switchingLayer' });
      const t0 = performance.now();
      try {
        const res = await api.rollbackEvolution('v1.0');
        const sec = res.elapsed_s ?? (performance.now() - t0) / 1000;
        setLastSwitchSeconds(sec);
        await refreshAuthoritativeSnapshot();
        refreshSideChannelsAsync({
          assetId: selectedAssetIdRef.current,
          includeAudit: true,
          includeTelemetry: true,
        });
        setEvoMessage({ key: 'evo.msg.rolledBackV10' });
        showToast({ key: 'toast.evoRolledBack', elapsedSeconds: sec });
      } catch (err) {
        setEvoMessage({
          key: 'evo.msg.rollbackFailed',
          rawError: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setEvoSwitching(false);
        setEvoBusy(false);
      }
    });
  }, [runWithSingleFlightLock, refreshAuthoritativeSnapshot, refreshSideChannelsAsync, showToast]);

  const handleJumpCarbonQuery = useCallback(() => {
    const q5 = presets.find((p) => p.id === 'q5_v11_carbon_footprint');
    if (q5) {
      setDrawerTab('query');
      setView('layers');
      handleSelectPreset(q5);
    }
  }, [presets, handleSelectPreset]);

  const anyActionBusy = actionLocked || kineticBusy || resetBusy || evoBusy;

  const selectedAsset =
    overview?.assets.find((a) => a.asset_id === selectedAssetId) ?? overview?.assets[0] ?? null;
  const activeVersion = overview?.semantic_version ?? 'v1.0';
  const activeFlywheelStage = tourState.active
    ? tourState.flywheelStage
    : manualFlywheelStage;

  const guideSyncKey = `${locale}:${drawerOpen ? 1 : 0}:${drawerTab}:${auditOps.length}:${activeVersion}:${overview?.evolution.v11_generated ? 1 : 0}`;

  // Pass localeRef.current without listing `locale` in deps so locale toggles update 3D labels via FactoryStage.setLocale without re-triggering query replay
  const queryOverlay = useMemo(
    () =>
      buildQueryOverlay(
        vkgResult,
        overview?.assets ?? [],
        overview?.orders ?? [],
        overview?.spare_parts ?? [],
        activeVersion,
        localeRef.current,
      ),
    [vkgResult, overview?.assets, overview?.orders, overview?.spare_parts, activeVersion],
  );

  const detailOverlay =
    detailOpen && selectedAsset ? (
      <AssetInspector
        asset={selectedAsset}
        telemetry={assetTelemetry}
        theme={theme}
        loading={telemetryLoading}
        onClose={() => setDetailOpen(false)}
      />
    ) : null;

  const drawerOverlay = drawerOpen ? (
    <aside className="workbench-drawer" data-tour-hide="" aria-label={t('drawer.ariaLabel')}>
      <div className="drawer-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={drawerTab === 'query'}
          className={`drawer-tab ${drawerTab === 'query' ? 'is-active' : ''}`}
          onClick={() => setDrawerTab('query')}
        >
          {t('drawer.tabQuery')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={drawerTab === 'kinetic'}
          className={`drawer-tab ${drawerTab === 'kinetic' ? 'is-active' : ''}`}
          onClick={() => setDrawerTab('kinetic')}
        >
          {t('drawer.tabKinetic')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={drawerTab === 'audit'}
          className={`drawer-tab ${drawerTab === 'audit' ? 'is-active' : ''}`}
          onClick={() => setDrawerTab('audit')}
        >
          {t('drawer.tabAudit')}
          {auditOps.length > 0 && <span className="tab-count">{auditOps.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={drawerTab === 'evolution'}
          className={`drawer-tab ${drawerTab === 'evolution' ? 'is-active' : ''}`}
          onClick={() => setDrawerTab('evolution')}
        >
          {t('drawer.tabEvolution')}
        </button>
      </div>

      <div className="drawer-scroll">
        {drawerTab === 'query' && (
          <VkgQueryPanel
            presets={presets}
            activeVersion={activeVersion}
            sparql={sparql}
            selectedPresetId={selectedPresetId}
            result={vkgResult}
            loading={vkgLoading}
            error={vkgError}
            onSelectPreset={handleSelectPreset}
            onSparqlChange={setSparql}
            onExecute={(q) => void runVkgQuery(q ?? sparql)}
            onFocusAsset={(aid) => {
              handleSelectAsset(aid);
              sceneRef.current?.selectAsset(aid, true);
            }}
          />
        )}

        {drawerTab === 'kinetic' && (
          <KineticActionPanel
            assets={overview?.assets ?? []}
            orders={overview?.orders ?? []}
            parts={overview?.spare_parts ?? []}
            technicians={overview?.technicians ?? []}
            workOrders={overview?.work_orders ?? []}
            busy={anyActionBusy}
            lastResult={lastKineticResult}
            onInjectShock={handleInjectShock}
            onRecklessStop={handleRecklessStopClick}
            onCompliantClosedLoop={handleCompliantClosedLoopClick}
            onRunAction={handleRunKineticAction}
            onOpenAudit={() => setDrawerTab('audit')}
          />
        )}

        {drawerTab === 'audit' && (
          <AuditDrawer
            operations={auditOps}
            chain={auditChain}
            busy={anyActionBusy}
            onRefresh={() => void loadAudit().catch(() => {})}
            onRollback={handleRollbackOp}
          />
        )}

        {drawerTab === 'evolution' && overview && (
          <EvolutionPanel
            status={overview.evolution}
            discovery={evoDiscovery}
            validation={evoValidation}
            busy={anyActionBusy}
            switching={evoSwitching}
            lastSwitchSeconds={lastSwitchSeconds}
            message={evoMessage}
            onInjectSource={handleInjectCarbonSource}
            onDiscover={handleDiscoverV11}
            onValidate={handleValidateV11}
            onApply={handleApplyV11Click}
            onRollback={handleRollbackV10}
            onQueryCarbon={handleJumpCarbonQuery}
          />
        )}
      </div>

      <div className="drawer-footer">
        <span className="drawer-foot-note">
          {IS_STATIC_BROWSER_MODE
            ? formatQueryModeLabel(RUNTIME_MODE, locale)
            : t('drawer.footModeHttp')}
        </span>
        <button
          type="button"
          className="btn-ghost btn-xs"
          disabled={anyActionBusy}
          onClick={handleDemoReset}
          title={t('drawer.resetTitle')}
        >
          {resetBusy ? t('topbar.resettingBtn') : t('topbar.resetBtn')}
        </button>
      </div>
    </aside>
  ) : null;

  const scenarioCount = tourState.scenarios.length || 4;

  return (
    <div className="vkg-xp factory-xp" data-view={view}>
      {/* Compact Executive Single-Row Top Bar */}
      <header className="compact-topbar">
        <div className="topbar-left">
          <a
            className="topbar-btn portal-back-link"
            href={portalHref}
            title={t('common.portalBackTitle')}
          >
            {t('common.portalBackLabel')}
          </a>
          <h1 className="topbar-title">{t('topbar.title')}</h1>
          <div className="topbar-kpis">
            <span
              className={`kpi-pill ${(overview?.kpis.min_rul_hours ?? 99) < 24 ? 'is-danger' : 'is-warn'}`}
              title={t('topbar.kpiMinRulTitle')}
            >
              {t('topbar.kpiMinRulLabel')}{' '}
              <b>{overview ? `${overview.kpis.min_rul_hours.toFixed(1)}h` : '—'}</b>
            </span>
            <span
              className={`kpi-pill ${(overview?.kpis.orders_at_risk_count ?? 0) > 0 ? 'is-danger' : 'is-ok'}`}
              title={t('topbar.kpiAtRiskTitle')}
            >
              {t('topbar.kpiAtRiskLabel')}{' '}
              <b>
                {overview
                  ? overview.kpis.orders_at_risk_count > 0
                    ? t('topbar.kpiAtRiskCount', { count: overview.kpis.orders_at_risk_count })
                    : t('topbar.kpiAtRiskSafe')
                  : '—'}
              </b>
            </span>
            <span
              className={`kpi-pill ver-pill ${activeVersion === 'v1.1' ? 'is-v11' : ''}`}
              title={t('topbar.kpiVersionTitle')}
            >
              {t('topbar.kpiVersionLabel')} <b>{activeVersion}</b>
            </span>
          </div>
        </div>

        <div className="topbar-controls">
          <button
            type="button"
            className={`topbar-btn tour-button ${tourState.active ? 'is-active' : ''}`}
            onClick={handleToggleTour}
          >
            {tourState.active
              ? t('topbar.tourExit')
              : t('topbar.tourCount', { count: scenarioCount })}
          </button>

          <div className="view-seg" role="tablist" aria-label={t('topbar.viewAria')}>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'physical'}
              className={`seg-btn ${view === 'physical' ? 'is-active' : ''}`}
              onClick={() => handleUserViewChange('physical')}
            >
              {t('topbar.viewPhysical')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'layers'}
              className={`seg-btn ${view === 'layers' ? 'is-active' : ''}`}
              onClick={() => handleUserViewChange('layers')}
            >
              {t('topbar.viewLayers')}
            </button>
          </div>

          <button
            type="button"
            className="topbar-btn"
            disabled={anyActionBusy}
            onClick={handleDemoReset}
            title={t('topbar.resetBtnTitle')}
          >
            {resetBusy ? t('topbar.resettingBtn') : t('topbar.resetBtn')}
          </button>

          <button
            type="button"
            className="topbar-btn lang-toggle-btn"
            data-lang-toggle
            onClick={toggleLocale}
            aria-label={toggleMeta.ariaLabel}
            aria-pressed={toggleMeta.ariaPressed}
          >
            {toggleMeta.label}
          </button>

          <button
            type="button"
            className="topbar-btn"
            data-theme-toggle=""
            title={t('topbar.themeToggleTitle')}
            aria-label={t('topbar.themeToggleTitle')}
            aria-pressed={theme === 'dark'}
            onClick={handleToggleTheme}
          >
            {theme === 'light' ? t('topbar.themeDark') : t('topbar.themeLight')}
          </button>

          <button
            type="button"
            className={`topbar-btn ${drawerOpen ? 'is-active' : ''}`}
            onClick={handleToggleDrawer}
          >
            {drawerOpen ? t('topbar.drawerCollapse') : t('topbar.drawerExpand')}
          </button>
        </div>
      </header>

      {/* Main Full-Viewport 3D Stage (>= 72% desktop area even with drawer open) */}
      <main className="stage-host">
        <FactoryStage
          sceneRef={sceneRef}
          theme={theme}
          view={view}
          semanticVersion={activeVersion}
          assets={overview?.assets ?? []}
          orders={overview?.orders ?? []}
          parts={overview?.spare_parts ?? []}
          carbonMeters={overview?.carbon_meters ?? []}
          vkgResult={vkgResult}
          queryOverlay={queryOverlay}
          queryReplayKey={queryReplayKey}
          hitAssets={vkgResult?.hit_assets ?? []}
          selectedAssetId={selectedAssetId}
          drawerOpen={drawerOpen}
          reducedMotion={reducedMotion}
          guideSyncKey={guideSyncKey}
          tourCtrl={tourCtrl}
          tourState={tourState}
          flywheelStage={activeFlywheelStage}
          flywheelLoops={tourState.completedLoops}
          flywheelBlocked={flywheelBlocked}
          onSelectFlywheelStage={handleSelectFlywheelStage}
          infoTarget={infoTarget}
          onInfoTargetChange={setInfoTarget}
          onSelectAsset={handleSelectAsset}
          detailOverlay={detailOverlay}
          drawerOverlay={drawerOverlay}
        />
      </main>

      {IS_STATIC_BROWSER_MODE && (!runtimeInit.ready || !overview) && (
        <div
          className={`runtime-boot-pill ${runtimeInit.error ? 'is-error' : ''}`}
          role="status"
          aria-live="polite"
        >
          {!runtimeInit.error && <span className="boot-spinner" aria-hidden="true" />}
          <span>
            {runtimeInit.error
              ? t('runtime.bootInitError', {
                  error: formatRuntimeError(runtimeInit.error, locale) ?? runtimeInit.error,
                })
              : t(RUNTIME_STAGE_KEYS[runtimeInit.stage] ?? 'runtime.idle')}
          </span>
        </div>
      )}

      {toast && <div className="toast-banner">{renderToastNotice(toast, locale)}</div>}
    </div>
  );
}

export default App;
