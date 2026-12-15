import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Locale } from 'vkg-i18n';
import {
  api,
  getRuntimeBootstrapStatus,
  isBrowserRuntime,
  subscribeRuntimeBootstrap,
  type RuntimeBootstrapStatus,
} from './api';
import { AuditDrawer } from './components/AuditDrawer';
import { EvolutionPanel } from './components/EvolutionPanel';
import { KineticActionsPanel } from './components/KineticActionsPanel';
import {
  NetOpsStage,
  type ManualFlywheelState,
  type NetOpsStageHandle,
  type NetOpsTourActionDrivers,
} from './components/NetOpsStage';
import { VkgQueryPanel } from './components/VkgQueryPanel';
import { type LocalizedMessage, type NetOpsMessageKey, tNetOps } from './i18n/dict';
import {
  formatAuditModeBadge,
  formatBootstrapStatus,
  formatQueryModeBadge,
} from './i18n/domain';
import { resolveLocalizedMessage, useLocale } from './i18n/useLocale';
import type { ThemeMode } from './three/netopsScene';
import type {
  ActionResponse,
  AuditResponse,
  EvolutionStatus,
  OverviewData,
  VkgPreset,
  VkgQueryResult,
} from './types';
import { type NetOpsTourActionKey, type NetOpsWorkbenchTab } from './vkgAdapter';
import type {
  VkgFlywheelStage,
  VkgTourEnterContext,
  VkgTourStepRuntimePatch,
  VkgView,
} from 'vkg-3d-layers/vkgTypes';
import {
  persistExplicitDemoTheme,
  resolveInitialDemoTheme,
} from 'vkg-3d-layers/themePreference';

const TABS: readonly { key: NetOpsWorkbenchTab; labelKey: NetOpsMessageKey }[] = [
  { key: 'vkg', labelKey: 'drawer.tabVkg' },
  { key: 'kinetic', labelKey: 'drawer.tabKinetic' },
  { key: 'audit', labelKey: 'drawer.tabAudit' },
  { key: 'evolution', labelKey: 'drawer.tabEvolution' },
];

export function App() {
  const { locale, toggleLocale, t, toggleMeta, portalHref } = useLocale();
  const localeRef = useRef<Locale>(locale);
  localeRef.current = locale;

  const stageRef = useRef<NetOpsStageHandle | null>(null);

  const [theme, setTheme] = useState<ThemeMode>(() => resolveInitialDemoTheme());
  const [runtimeBootstrap, setRuntimeBootstrap] = useState<RuntimeBootstrapStatus>(() =>
    getRuntimeBootstrapStatus(),
  );
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [stageView, setStageView] = useState<VkgView>('physical');
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<NetOpsWorkbenchTab>('vkg');
  const [tourStatus, setTourStatus] = useState<{ active: boolean; hideDrawer: boolean }>({
    active: false,
    hideDrawer: false,
  });

  // Free-exploration 5-ring flywheel state (synced with real user actions outside Tour)
  const [manualFlywheel, setManualFlywheel] = useState<ManualFlywheelState>({
    stage: null,
    blocked: false,
    completedLoops: 0,
  });

  // Lifted Ontop VKG query state
  const [presets, setPresets] = useState<VkgPreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>('alarm-storm-root-cause');
  const [sparql, setSparql] = useState<string>('');
  const [lastQuery, setLastQuery] = useState<{
    result: VkgQueryResult;
    presetId: string | null;
  } | null>(null);
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [querySeq, setQuerySeq] = useState(0);
  const [highlightLinks, setHighlightLinks] = useState<Set<string>>(new Set());

  // Lifted side-channel state (refreshed independently via Promise.allSettled — never blocks 3D sync)
  const [auditData, setAuditData] = useState<AuditResponse | null>(null);
  const [auditNotice, setAuditNotice] = useState<{
    kind: 'ok' | 'danger';
    message: LocalizedMessage;
  } | null>(null);
  const [busyUndoOpId, setBusyUndoOpId] = useState<string | null>(null);

  const [evolutionStatus, setEvolutionStatus] = useState<EvolutionStatus | null>(null);
  const [evolutionBanner, setEvolutionBanner] = useState<{
    kind: 'ok' | 'danger';
    message: LocalizedMessage;
  } | null>(null);
  const [evolutionValidationBadges, setEvolutionValidationBadges] = useState<{
    ontopValid: boolean;
    shaclPassed: boolean;
  } | null>(null);
  const [lastEvolutionSwitchSec, setLastEvolutionSwitchSec] = useState<number | null>(null);

  const [lastKineticResult, setLastKineticResult] = useState<ActionResponse | null>(null);
  const [kineticError, setKineticError] = useState<string | null>(null);

  // Strict shared single-flight action lock (protects drawer buttons, Tour CTA, and autoDemo)
  const actionLockRef = useRef<boolean>(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'danger'; message: LocalizedMessage } | null>(
    null,
  );

  // Spotlight guide DOM re-sync tick (re-locks overlay whenever drawer/tab/side-panel updates)
  const [guideSyncKey, setGuideSyncKey] = useState(0);

  // Monotonic sequence counters to prevent out-of-order stale snapshots
  const overviewSeqRef = useRef(0);
  const sideSeqRef = useRef(0);

  const overviewRef = useRef<OverviewData | null>(overview);
  overviewRef.current = overview;
  const presetsRef = useRef<VkgPreset[]>(presets);
  presetsRef.current = presets;
  const sparqlRef = useRef<string>(sparql);
  sparqlRef.current = sparql;
  const selectedPresetRef = useRef<string | null>(selectedPresetId);
  selectedPresetRef.current = selectedPresetId;
  const auditDataRef = useRef<AuditResponse | null>(auditData);
  auditDataRef.current = auditData;
  const evolutionStatusRef = useRef<EvolutionStatus | null>(evolutionStatus);
  evolutionStatusRef.current = evolutionStatus;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((cur) => {
      const next: ThemeMode = cur === 'dark' ? 'light' : 'dark';
      persistExplicitDemoTheme(next);
      return next;
    });
  };

  useEffect(() => subscribeRuntimeBootstrap(setRuntimeBootstrap), []);

  useEffect(() => {
    setGuideSyncKey((k) => k + 1);
  }, [
    drawerOpen,
    activeTab,
    auditData,
    evolutionStatus,
    presets,
    tourStatus.active,
    tourStatus.hideDrawer,
  ]);

  const isExternalActionBusy = useCallback(() => actionLockRef.current, []);

  // =========================================================================
  // 1. Authoritative Snapshot Pipeline (STRICTLY DECOUPLED from side channels)
  // =========================================================================
  const commitAuthoritativeOverview = useCallback(
    (nextOverview: OverviewData, seq: number, clearHighlights?: boolean): OverviewData | null => {
      if (seq < overviewSeqRef.current) {
        return null;
      }
      overviewSeqRef.current = seq;
      overviewRef.current = nextOverview;
      let nextHighlights: Set<string> | undefined;
      if (clearHighlights) {
        nextHighlights = new Set<string>();
        setHighlightLinks(nextHighlights);
      }
      setOverview(nextOverview);
      // Push synchronously into Three.js NetOpsPhysicalScene + VkgLayerEngine BEFORE side refreshes
      stageRef.current?.applyAuthoritativeOverview(nextOverview, nextHighlights);
      return nextOverview;
    },
    [],
  );

  const syncAuthoritativeOverview = useCallback(
    async (options?: {
      signal?: AbortSignal;
      preloaded?: OverviewData;
      clearHighlights?: boolean;
    }): Promise<OverviewData | null> => {
      const seq = ++overviewSeqRef.current;
      if (options?.preloaded) {
        return commitAuthoritativeOverview(options.preloaded, seq, options.clearHighlights);
      }
      try {
        const data = await api.getOverview(options?.signal);
        if (options?.signal?.aborted) return null;
        return commitAuthoritativeOverview(data, seq, options?.clearHighlights);
      } catch (e) {
        if (options?.signal?.aborted || (e instanceof Error && e.name === 'AbortError')) {
          throw e;
        }
        setToast({
          kind: 'danger',
          message: {
            key: 'toast.overviewLoadError',
            params: { error: e instanceof Error ? e.message : String(e) },
          },
        });
        return null;
      }
    },
    [commitAuthoritativeOverview],
  );

  // =========================================================================
  // 2. VKG Query Execution
  // =========================================================================
  const executeVkgQuery = useCallback(
    async (
      queryText: string,
      presetId: string | null,
      switchToLayers: boolean,
      signal?: AbortSignal,
    ): Promise<VkgQueryResult | null> => {
      setQueryLoading(true);
      setQueryError(null);
      try {
        const data = await api.runVkgQuery(queryText, signal);
        if (signal?.aborted) return null;
        setLastQuery({ result: data, presetId });
        setQuerySeq((n) => n + 1);

        const ids = new Set<string>();
        for (const row of data.rows) {
          for (const val of Object.values(row)) {
            if (typeof val === 'string' && val.startsWith('LNK-')) ids.add(val);
          }
        }
        setHighlightLinks(ids);

        if (switchToLayers) {
          setStageView('layers');
          setManualFlywheel((prev) => ({ ...prev, stage: 'reason', blocked: false }));
        }
        return data;
      } catch (e) {
        if (signal?.aborted || (e instanceof Error && e.name === 'AbortError')) {
          throw e;
        }
        setQueryError(e instanceof Error ? e.message : String(e));
        throw e;
      } finally {
        if (!signal?.aborted) setQueryLoading(false);
      }
    },
    [],
  );

  // =========================================================================
  // 3. Decoupled Side-Channel Refresh via Promise.allSettled
  // =========================================================================
  const refreshSideChannels = useCallback(
    async (options?: { rerunActivePreset?: boolean; signal?: AbortSignal }) => {
      const seq = ++sideSeqRef.current;
      const signal = options?.signal;
      const [auditRes, evoRes, presetsRes] = await Promise.allSettled([
        api.getAuditOperations(signal),
        api.getEvolutionStatus(signal),
        api.getVkgPresets(signal),
      ]);
      if (signal?.aborted || seq < sideSeqRef.current) return;

      if (auditRes.status === 'fulfilled') {
        auditDataRef.current = auditRes.value;
        setAuditData(auditRes.value);
      }
      if (evoRes.status === 'fulfilled') {
        evolutionStatusRef.current = evoRes.value;
        setEvolutionStatus(evoRes.value);
      }
      if (presetsRes.status === 'fulfilled') {
        const list = presetsRes.value.presets;
        presetsRef.current = list;
        setPresets(list);
        const current =
          list.find((p) => p.id === selectedPresetRef.current && p.available) ??
          list.find((p) => p.available);
        if (current) {
          const currentText = sparqlRef.current;
          const matchesKnown =
            !currentText || presetsRef.current.some((p) => p.sparql === currentText);
          if (!currentText || matchesKnown) {
            setSelectedPresetId(current.id);
            setSparql(current.sparql);
            if (options?.rerunActivePreset) {
              void executeVkgQuery(current.sparql, current.id, false).catch(() => {});
            }
          }
        }
      }
    },
    [executeVkgQuery],
  );

  // Initial mount: authoritative overview FIRST (independent), then side channels via Promise.allSettled
  useEffect(() => {
    let mounted = true;
    void syncAuthoritativeOverview().then(() => {
      if (mounted) {
        void refreshSideChannels({ rerunActivePreset: true });
      }
    });
    return () => {
      mounted = false;
    };
  }, [syncAuthoritativeOverview, refreshSideChannels]);

  // Refresh side panels lazily when user opens audit or evolution tab
  useEffect(() => {
    if (drawerOpen && (activeTab === 'audit' || activeTab === 'evolution')) {
      void refreshSideChannels();
    }
  }, [drawerOpen, activeTab, refreshSideChannels]);

  const handleRunPresetQueryById = useCallback(
    async (presetId: string, signal?: AbortSignal): Promise<VkgQueryResult | null> => {
      let list = presetsRef.current;
      if (list.length === 0 || !list.some((p) => p.id === presetId && p.available)) {
        const res = await api.getVkgPresets(signal);
        if (signal?.aborted) return null;
        list = res.presets;
        presetsRef.current = list;
        setPresets(list);
      }
      const target =
        list.find((p) => p.id === presetId && p.available) ?? list.find((p) => p.available);
      if (!target) return null;
      setSelectedPresetId(target.id);
      setSparql(target.sparql);
      return executeVkgQuery(target.sparql, target.id, false, signal);
    },
    [executeVkgQuery],
  );

  // =========================================================================
  // 4. Unified Single-Flight Action Hub (shared by Drawer, CTA & autoDemo)
  // =========================================================================
  const runSingleFlight = useCallback(
    async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
      if (actionLockRef.current) {
        return undefined;
      }
      actionLockRef.current = true;
      setBusyAction(key);
      try {
        return await fn();
      } finally {
        actionLockRef.current = false;
        setBusyAction(null);
      }
    },
    [],
  );

  const runOrDelegateToTour = useCallback(
    async (actionKey: NetOpsTourActionKey, fallbackRun: () => Promise<void>) => {
      if (actionLockRef.current) return;
      const handledByTour = await stageRef.current?.tryTriggerMatchingTourAction(actionKey);
      if (handledByTour) return;
      await fallbackRun();
    },
    [],
  );

  // ── Action: Danger Isolate (SHACL Redline A) ──
  const executeDangerIsolateCore = useCallback(
    async (_ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      setKineticError(null);
      const t0 = performance.now();
      const res = await api.actionIsolate('LNK-SP1-LF1');
      setLastKineticResult(res);
      setManualFlywheel((prev) => ({
        ...prev,
        stage: res.executed ? 'act' : 'guard',
        blocked: !res.executed,
      }));
      // Authoritative 3D snapshot sync FIRST, completely decoupled from side channels
      await syncAuthoritativeOverview();
      void refreshSideChannels();

      const measuredMs = Math.round(performance.now() - t0);
      const projectForLocale = (loc: Locale): VkgTourStepRuntimePatch => ({
        agentBanner: {
          status: res.executed ? 'executed' : 'blocked',
          text: tNetOps(
            loc,
            res.executed
              ? 'tourPatch.dangerIsolate.executed'
              : 'tourPatch.dangerIsolate.blocked',
          ),
        },
        metrics: [
          {
            label: tNetOps(loc, 'tourPatch.dangerIsolate.metricVerdict'),
            value: tNetOps(
              loc,
              res.executed
                ? 'tourPatch.dangerIsolate.verdictPass'
                : 'tourPatch.dangerIsolate.verdictBlock',
            ),
            tone: res.executed ? 'ok' : 'danger',
          },
          {
            label: tNetOps(loc, 'tourPatch.dangerIsolate.metricRisk'),
            value: tNetOps(loc, 'tourPatch.dangerIsolate.riskSinglePoint'),
            tone: 'danger',
          },
          {
            label: tNetOps(loc, 'tourPatch.dangerIsolate.metricDbRows'),
            value: tNetOps(
              loc,
              res.tx_rolled_back
                ? 'tourPatch.dangerIsolate.dbZeroRows'
                : 'tourPatch.dangerIsolate.dbApplied',
            ),
            tone: 'ok',
          },
        ],
      });

      return {
        measuredMs,
        ...projectForLocale(localeRef.current),
        projectForLocale,
      };
    },
    [syncAuthoritativeOverview, refreshSideChannels],
  );

  const executeDangerIsolate = useCallback(
    async (ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      const out = await runSingleFlight('danger-isolate', () => executeDangerIsolateCore(ctx));
      if (out) return out;
      const busyPatch = (loc: Locale): VkgTourStepRuntimePatch => ({
        agentBanner: { status: 'info', text: tNetOps(loc, 'error.actionBusy') },
      });
      return {
        ...busyPatch(localeRef.current),
        projectForLocale: busyPatch,
      };
    },
    [runSingleFlight, executeDangerIsolateCore],
  );

  // ── Action: Danger Overload Reroute (SHACL Redline B) ──
  const executeDangerRerouteCore = useCallback(
    async (_ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      setKineticError(null);
      const t0 = performance.now();
      const res = await api.actionReroute('LNK-SP1-LF1', 'LNK-SP2-LF2');
      setLastKineticResult(res);
      setManualFlywheel((prev) => ({
        ...prev,
        stage: res.executed ? 'act' : 'guard',
        blocked: !res.executed,
      }));
      await syncAuthoritativeOverview();
      void refreshSideChannels();
      const proj = res.projected_utilization_pct ?? 101.8;
      const measuredMs = Math.round(performance.now() - t0);

      const projectForLocale = (loc: Locale): VkgTourStepRuntimePatch => ({
        agentBanner: {
          status: res.executed ? 'executed' : 'blocked',
          text: tNetOps(
            loc,
            res.executed ? 'tourPatch.dangerReroute.executed' : 'tourPatch.dangerReroute.blocked',
            { proj },
          ),
        },
        metrics: [
          {
            label: tNetOps(loc, 'tourPatch.dangerReroute.metricProjected'),
            value: `${proj}%`,
            tone: 'danger',
          },
          {
            label: tNetOps(loc, 'tourPatch.dangerReroute.metricRedline'),
            value: '≤ 85.0%',
            tone: 'warn',
          },
          {
            label: tNetOps(loc, 'tourPatch.dangerReroute.metricRollback'),
            value: tNetOps(loc, res.tx_rolled_back ? 'tourPatch.yesRolledBack' : 'tourPatch.no'),
            tone: 'ok',
          },
        ],
      });

      return {
        measuredMs,
        ...projectForLocale(localeRef.current),
        projectForLocale,
      };
    },
    [syncAuthoritativeOverview, refreshSideChannels],
  );

  const executeDangerReroute = useCallback(
    async (ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      const out = await runSingleFlight('danger-reroute', () => executeDangerRerouteCore(ctx));
      if (out) return out;
      const busyPatch = (loc: Locale): VkgTourStepRuntimePatch => ({
        agentBanner: { status: 'info', text: tNetOps(loc, 'error.actionBusy') },
      });
      return {
        ...busyPatch(localeRef.current),
        projectForLocale: busyPatch,
      };
    },
    [runSingleFlight, executeDangerRerouteCore],
  );

  // ── Action: Compliant 3-Step Self-Healing (1. Reroute -> 2. Isolate -> 3. Rollback CR) ──
  const executeHealAllCore = useCallback(
    async (ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      setKineticError(null);
      const t0 = performance.now();

      let currentOv = overviewRef.current ?? (await syncAuthoritativeOverview());
      const findLink = (ov: OverviewData | null, id: string) =>
        ov?.links.find((l) => l.link_id === id);

      const srcInit = findLink(currentOv, 'LNK-SP1-LF1');
      const bkpInit = findLink(currentOv, 'LNK-SP2-LF1');

      // If starting from healthy baseline (e.g. jumped straight to step 4), inject fault first
      if (
        srcInit?.link_status === 'HEALTHY' &&
        (currentOv?.kpis.open_p1_tickets ?? 0) === 0 &&
        bkpInit?.traffic_role !== 'PRIMARY'
      ) {
        await api.injectFault();
        currentOv = await syncAuthoritativeOverview({ clearHighlights: true });
      }

      if (ctx?.signal.aborted) {
        void refreshSideChannels();
        return {};
      }

      // Step 1: Safe reroute LNK-SP1-LF1 -> LNK-SP2-LF1
      const src1 = findLink(currentOv, 'LNK-SP1-LF1');
      const bkp1 = findLink(currentOv, 'LNK-SP2-LF1');
      if (
        src1 &&
        src1.link_status !== 'ISOLATED' &&
        (src1.is_active_forwarding || bkp1?.traffic_role !== 'PRIMARY')
      ) {
        const r1 = await api.actionReroute('LNK-SP1-LF1', 'LNK-SP2-LF1');
        setLastKineticResult(r1);
        currentOv = await syncAuthoritativeOverview({ clearHighlights: true });
        if (!r1.executed) {
          setManualFlywheel((prev) => ({ ...prev, stage: 'guard', blocked: true }));
          void refreshSideChannels();
          throw new Error(r1.message);
        }
      }

      if (ctx?.signal.aborted) {
        void refreshSideChannels();
        return {};
      }

      // Step 2: Safely isolate degraded LNK-SP1-LF1
      const src2 = findLink(currentOv, 'LNK-SP1-LF1');
      if (src2 && src2.link_status !== 'ISOLATED') {
        const r2 = await api.actionIsolate('LNK-SP1-LF1');
        setLastKineticResult(r2);
        currentOv = await syncAuthoritativeOverview({ clearHighlights: true });
        if (!r2.executed) {
          setManualFlywheel((prev) => ({ ...prev, stage: 'guard', blocked: true }));
          void refreshSideChannels();
          throw new Error(r2.message);
        }
      }

      if (ctx?.signal.aborted) {
        void refreshSideChannels();
        return {};
      }

      // Step 3: Rollback suspected mis-change CHG-2026-0412
      const cr = currentOv?.change_requests.find((c) => c.cr_id === 'CHG-2026-0412');
      if (cr && cr.rollback_ready && cr.status !== 'ROLLED_BACK') {
        const r3 = await api.actionRollbackChange('CHG-2026-0412');
        setLastKineticResult(r3);
        currentOv = await syncAuthoritativeOverview({ clearHighlights: true });
        if (!r3.executed) {
          setManualFlywheel((prev) => ({ ...prev, stage: 'guard', blocked: true }));
          void refreshSideChannels();
          throw new Error(r3.message);
        }
      }

      setManualFlywheel((prev) => ({
        stage: 'act',
        blocked: false,
        completedLoops: prev.completedLoops + 1,
      }));
      // Decoupled Promise.allSettled refresh so AuditDrawer immediately has latest undoable op
      await refreshSideChannels();

      const activeAlarms = currentOv?.kpis.active_alarm_count ?? 0;
      const t1Healthy = currentOv?.kpis.tier1_healthy ?? 3;
      const t1Total = currentOv?.kpis.tier1_total ?? 3;
      const bkpFinal = findLink(currentOv, 'LNK-SP2-LF1');
      const bkpUtil = bkpFinal ? `${bkpFinal.utilization_pct}%` : '61.5%';
      const measuredMs = Math.round(performance.now() - t0);

      const projectForLocale = (loc: Locale): VkgTourStepRuntimePatch => ({
        agentBanner: {
          status: 'executed',
          text: tNetOps(loc, 'tourPatch.healAll.executed', { bkpUtil }),
        },
        metrics: [
          {
            label: tNetOps(loc, 'tourPatch.healAll.metricAlarms'),
            value: tNetOps(loc, 'tourPatch.countItems', { count: activeAlarms }),
            tone: activeAlarms === 0 ? 'ok' : 'warn',
          },
          {
            label: tNetOps(loc, 'tourPatch.healAll.metricTier1'),
            value: `${t1Healthy}/${t1Total}`,
            tone: 'ok',
          },
          {
            label: tNetOps(loc, 'tourPatch.healAll.metricBackupLoad'),
            value: `${bkpUtil} ≤ 85%`,
            tone: 'ok',
          },
        ],
      });

      return {
        measuredMs,
        ...projectForLocale(localeRef.current),
        projectForLocale,
      };
    },
    [syncAuthoritativeOverview, refreshSideChannels],
  );

  const executeHealAll = useCallback(
    async (ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      const out = await runSingleFlight('heal-all', () => executeHealAllCore(ctx));
      if (out) return out;
      const busyPatch = (loc: Locale): VkgTourStepRuntimePatch => ({
        agentBanner: { status: 'info', text: tNetOps(loc, 'error.actionBusy') },
      });
      return {
        ...busyPatch(localeRef.current),
        projectForLocale: busyPatch,
      };
    },
    [runSingleFlight, executeHealAllCore],
  );

  // ── Action: Undo Specific or Latest PROV-O Operation ──
  const executeUndoCore = useCallback(
    async (explicitOpId?: string): Promise<VkgTourStepRuntimePatch> => {
      setAuditNotice(null);
      const t0 = performance.now();

      let targetOpId = explicitOpId ?? auditDataRef.current?.operations.find((o) => o.can_undo)?.op_id;
      if (!targetOpId) {
        try {
          const freshAudit = await api.getAuditOperations();
          auditDataRef.current = freshAudit;
          setAuditData(freshAudit);
          targetOpId = freshAudit.operations.find((o) => o.can_undo)?.op_id;
        } catch {
          // handled gracefully below
        }
      }

      if (!targetOpId) {
        const checkedEmpty = auditDataRef.current?.chain_verification.checked_records ?? 0;
        const emptyPatch = (loc: Locale): VkgTourStepRuntimePatch => ({
          agentBanner: {
            status: 'info',
            text: tNetOps(loc, 'tourPatch.undo.empty'),
          },
          metrics: [
            {
              label: tNetOps(loc, 'tourPatch.undo.metricChain'),
              value: tNetOps(loc, 'tourPatch.verifiedCount', { count: checkedEmpty }),
              tone: 'ok',
            },
          ],
        });
        return {
          ...emptyPatch(localeRef.current),
          keepActionable: true,
          projectForLocale: emptyPatch,
        };
      }

      setBusyUndoOpId(targetOpId);
      try {
        const res = await api.actionUndo(targetOpId);
        setAuditNotice({
          kind: 'ok',
          message: {
            key: 'receipt.undo_operation.COMMITTED',
            params: { opId: targetOpId, undoOpId: res.undo_op_id },
          },
        });
        // Authoritative 3D overview update FIRST (decoupled from audit panel reload)
        const ov = await syncAuthoritativeOverview({ clearHighlights: true });
        await refreshSideChannels();
        setManualFlywheel((prev) => ({ ...prev, stage: 'evolve', blocked: false }));

        const checked =
          auditDataRef.current?.chain_verification.checked_records ??
          ov?.kpis.prov_record_count ??
          0;
        const alarmCount = ov?.kpis.active_alarm_count ?? 0;
        const measuredMs = Math.round(performance.now() - t0);

        const projectForLocale = (loc: Locale): VkgTourStepRuntimePatch => ({
          agentBanner: {
            status: 'evolved',
            text: tNetOps(loc, 'tourPatch.undo.executed', {
              opId: targetOpId,
              undoOpId: res.undo_op_id,
            }),
          },
          metrics: [
            { label: tNetOps(loc, 'tourPatch.undo.metricNewOp'), value: res.undo_op_id, tone: 'ok' },
            {
              label: tNetOps(loc, 'tourPatch.undo.metricIntegrity'),
              value: tNetOps(loc, 'tourPatch.verifiedCount', { count: checked }),
              tone: 'ok',
            },
            {
              label: tNetOps(loc, 'tourPatch.healAll.metricAlarms'),
              value: tNetOps(loc, 'tourPatch.countItems', { count: alarmCount }),
              tone: alarmCount > 0 ? 'warn' : 'ok',
            },
          ],
        });

        return {
          measuredMs,
          ...projectForLocale(localeRef.current),
          projectForLocale,
        };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setAuditNotice({ kind: 'danger', message: { rawError: msg } });
        throw e;
      } finally {
        setBusyUndoOpId(null);
      }
    },
    [syncAuthoritativeOverview, refreshSideChannels],
  );

  const executeUndoLatest = useCallback(
    async (_ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      const out = await runSingleFlight('undo-latest', () => executeUndoCore());
      if (out) return out;
      const busyPatch = (loc: Locale): VkgTourStepRuntimePatch => ({
        agentBanner: { status: 'info', text: tNetOps(loc, 'error.actionBusy') },
      });
      return {
        ...busyPatch(localeRef.current),
        projectForLocale: busyPatch,
      };
    },
    [runSingleFlight, executeUndoCore],
  );

  // ── Action: Online Evolution Hot-Switch to v1.1 ──
  const executeEvolveApplyV11Core = useCallback(
    async (_ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      setEvolutionBanner(null);
      const t0 = performance.now();

      if (overviewRef.current?.active_semantic_version === 'v1.1') {
        const ov = await syncAuthoritativeOverview({ clearHighlights: true });
        await refreshSideChannels();
        const totalGpus = ov?.kpis.rdma_gpu_count ?? 512;
        const measuredMs = Math.round(performance.now() - t0);
        const alreadyPatch = (loc: Locale): VkgTourStepRuntimePatch => ({
          agentBanner: {
            status: 'evolved',
            text: tNetOps(loc, 'tourPatch.evolve.alreadyV11', { totalGpus }),
          },
          metrics: [
            { label: tNetOps(loc, 'tourPatch.evolve.metricVersion'), value: 'v1.1', tone: 'ok' },
            {
              label: tNetOps(loc, 'tourPatch.evolve.metricGpus'),
              value: `${totalGpus} × H200`,
              tone: 'ok',
            },
          ],
        });
        return {
          measuredMs,
          ...alreadyPatch(localeRef.current),
          projectForLocale: alreadyPatch,
        };
      }

      // Ensure candidate v1.1 exists before applying
      if (!evolutionStatusRef.current?.v11_candidate_generated) {
        await api.evolutionOnboardSource();
        const disc = await api.evolutionDiscover();
        setEvolutionValidationBadges({
          ontopValid: disc.ontop_validate.valid,
          shaclPassed: disc.pyshacl_sample_validate.passed,
        });
      }

      await api.evolutionApply('v1.1');
      const elapsedMs = Math.max(1, Math.round(performance.now() - t0));
      const sec = Number((elapsedMs / 1000).toFixed(3));
      const elapsedLabel = elapsedMs < 1000 ? `${elapsedMs} ms` : `${(elapsedMs / 1000).toFixed(1)}s`;
      setLastEvolutionSwitchSec(sec);

      // Authoritative 3D snapshot sync FIRST -> East-Bay RDMA GPU racks & purple pillar materialize immediately!
      const ov = await syncAuthoritativeOverview({ clearHighlights: true });
      await refreshSideChannels();

      setManualFlywheel((prev) => ({
        stage: 'evolve',
        blocked: false,
        completedLoops: prev.completedLoops + 1,
      }));
      setEvolutionBanner({
        kind: 'ok',
        message: {
          key: 'evo.msgAppliedV11',
          params: { elapsed: elapsedLabel },
        },
      });

      const totalGpus = ov?.kpis.rdma_gpu_count ?? 512;
      const versionStr = ov?.active_semantic_version ?? 'v1.1';
      const projectForLocale = (loc: Locale): VkgTourStepRuntimePatch => ({
        agentBanner: {
          status: 'evolved',
          text: tNetOps(loc, 'tourPatch.evolve.applied', {
            elapsed: elapsedLabel,
            totalGpus,
          }),
        },
        metrics: [
          {
            label: tNetOps(loc, 'tourPatch.evolve.metricVersion'),
            value: versionStr,
            tone: 'ok',
          },
          {
            label: tNetOps(loc, 'tourPatch.evolve.metricElapsed'),
            value: elapsedLabel,
            tone: 'ok',
          },
          {
            label: tNetOps(loc, 'tourPatch.evolve.metricGpus'),
            value: `${totalGpus} × H200`,
            tone: 'ok',
          },
        ],
      });

      return {
        measuredMs: elapsedMs,
        ...projectForLocale(localeRef.current),
        projectForLocale,
      };
    },
    [syncAuthoritativeOverview, refreshSideChannels],
  );

  const executeEvolveApplyV11 = useCallback(
    async (ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      const out = await runSingleFlight('evolve-apply-v11', async () => {
        try {
          return await executeEvolveApplyV11Core(ctx);
        } catch (e) {
          setEvolutionBanner({
            kind: 'danger',
            message: { rawError: e instanceof Error ? e.message : String(e) },
          });
          throw e;
        }
      });
      if (out) return out;
      const busyPatch = (loc: Locale): VkgTourStepRuntimePatch => ({
        agentBanner: { status: 'info', text: tNetOps(loc, 'error.actionBusy') },
      });
      return {
        ...busyPatch(localeRef.current),
        projectForLocale: busyPatch,
      };
    },
    [runSingleFlight, executeEvolveApplyV11Core],
  );

  // ── Action: Run v1.1 RDMA Cross-Schema Query ──
  const executeQueryRdma = useCallback(
    async (ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      const out = await runSingleFlight('query-rdma', async () => {
        const t0 = performance.now();
        const ov = (await syncAuthoritativeOverview({ signal: ctx?.signal })) ?? overviewRef.current;
        if (!ov?.rdma_semantic_active) {
          const activeVer = ov?.active_semantic_version ?? 'v1.0';
          const needPatch = (loc: Locale): VkgTourStepRuntimePatch => ({
            agentBanner: {
              status: 'info',
              text: tNetOps(loc, 'tourPatch.rdma.needV11'),
            },
            metrics: [
              {
                label: tNetOps(loc, 'tourPatch.rdma.metricCurrentOntology'),
                value: activeVer,
                tone: 'warn',
              },
              {
                label: tNetOps(loc, 'tourPatch.rdma.metricPendingGpus'),
                value: '512 × H200',
                tone: 'neutral',
              },
            ],
          });
          return {
            ...needPatch(localeRef.current),
            projectForLocale: needPatch,
          };
        }
        const res = await handleRunPresetQueryById('v11-rdma-gpu-slices', ctx?.signal);
        const sliceCnt = res?.row_count ?? ov.rdma_slices.length;
        const totalGpus = ov.kpis.rdma_gpu_count || 512;
        const measuredMs = Math.round(performance.now() - t0);
        const projectForLocale = (loc: Locale): VkgTourStepRuntimePatch => ({
          agentBanner: {
            status: 'executed',
            text: tNetOps(loc, 'tourPatch.rdma.executed', { sliceCnt, totalGpus }),
          },
          metrics: [
            {
              label: tNetOps(loc, 'tourPatch.evolve.metricGpus'),
              value: `${totalGpus} × H200`,
              tone: 'ok',
            },
            {
              label: tNetOps(loc, 'tourPatch.rdma.metricZeroDrop'),
              value: tNetOps(loc, 'tourPatch.rdma.zeroDropOk'),
              tone: 'ok',
            },
            {
              label: tNetOps(loc, 'tourPatch.rdma.metricLatency'),
              value: res ? `${res.elapsed_ms} ms` : tNetOps(loc, 'tourPatch.realtime'),
              tone: 'ok',
            },
          ],
        });
        return {
          measuredMs,
          ...projectForLocale(localeRef.current),
          projectForLocale,
        };
      });
      return out ?? {};
    },
    [runSingleFlight, syncAuthoritativeOverview, handleRunPresetQueryById],
  );

  // ── Action: Run Tier-1 SLA Blast Radius Query (Scenario 4 Finale) ──
  const executeQuerySlaBlast = useCallback(
    async (ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      const out = await runSingleFlight('query-sla-blast', async () => {
        const t0 = performance.now();
        const res = await handleRunPresetQueryById('tier1-sla-blast-radius', ctx?.signal);
        const count = res?.row_count ?? 0;
        const measuredMs = Math.round(performance.now() - t0);
        const projectForLocale = (loc: Locale): VkgTourStepRuntimePatch => ({
          agentBanner: {
            status: 'evolved',
            text: tNetOps(loc, 'tourPatch.slaBlast.executed', { count }),
          },
          metrics: [
            {
              label: tNetOps(loc, 'tourPatch.slaBlast.metricHits'),
              value: tNetOps(loc, 'tourPatch.countItems', { count }),
              tone: 'ok',
            },
            {
              label: tNetOps(loc, 'tourPatch.slaBlast.metricElapsed'),
              value: res ? `${res.elapsed_ms} ms` : tNetOps(loc, 'tourPatch.realtime'),
              tone: 'ok',
            },
            {
              label: tNetOps(loc, 'tourPatch.slaBlast.metricEtl'),
              value: '0 ETL',
              tone: 'ok',
            },
          ],
        });
        return {
          measuredMs,
          ...projectForLocale(localeRef.current),
          projectForLocale,
        };
      });
      return out ?? {};
    },
    [runSingleFlight, handleRunPresetQueryById],
  );

  // ── Helper: Ensure Fault Scene Ready for Direct Step Jumps ──
  const ensureFaultReady = useCallback(
    async (signal?: AbortSignal): Promise<OverviewData | null> => {
      let ov = overviewRef.current ?? (await syncAuthoritativeOverview({ signal }));
      if (signal?.aborted) return null;
      const src = ov?.links.find((l) => l.link_id === 'LNK-SP1-LF1');
      const bkp = ov?.links.find((l) => l.link_id === 'LNK-SP2-LF1');
      if (
        src?.link_status === 'HEALTHY' &&
        (ov?.kpis.open_p1_tickets ?? 0) === 0 &&
        bkp?.traffic_role !== 'PRIMARY'
      ) {
        await api.injectFault(signal);
        if (signal?.aborted) return null;
        ov = await syncAuthoritativeOverview({ signal, clearHighlights: true });
        void refreshSideChannels();
      }
      return ov;
    },
    [syncAuthoritativeOverview, refreshSideChannels],
  );

  const ensureV11CandidateReady = useCallback(
    async (signal?: AbortSignal): Promise<void> => {
      await refreshSideChannels({ signal });
      if (signal?.aborted) return;
      if (!evolutionStatusRef.current?.v11_candidate_generated) {
        await api.evolutionOnboardSource(signal);
        if (signal?.aborted) return;
        const disc = await api.evolutionDiscover(signal);
        if (signal?.aborted) return;
        setEvolutionValidationBadges({
          ontopValid: disc.ontop_validate.valid,
          shaclPassed: disc.pyshacl_sample_validate.passed,
        });
        await syncAuthoritativeOverview({ signal });
        await refreshSideChannels({ signal });
      }
    },
    [syncAuthoritativeOverview, refreshSideChannels],
  );

  const resetToV10AndInjectFault = useCallback(
    async (actor: string, signal?: AbortSignal) => {
      const resetRes = await api.demoReset({ target_version: 'v1.0', actor, signal });
      if (signal?.aborted) {
        return { overview: null, ticketId: 'INC-2026-8801', alarmsGenerated: 24 };
      }
      await syncAuthoritativeOverview({
        signal,
        preloaded: resetRes.overview,
        clearHighlights: true,
      });
      const inj = await api.injectFault(signal);
      if (signal?.aborted) {
        return { overview: null, ticketId: inj.ticket_id, alarmsGenerated: inj.alarms_generated };
      }
      const ov = await syncAuthoritativeOverview({ signal, clearHighlights: true });
      void refreshSideChannels();
      return { overview: ov, ticketId: inj.ticket_id, alarmsGenerated: inj.alarms_generated };
    },
    [syncAuthoritativeOverview, refreshSideChannels],
  );

  const resetToV10Baseline = useCallback(
    async (actor: string, signal?: AbortSignal) => {
      const resetRes = await api.demoReset({ target_version: 'v1.0', actor, signal });
      if (signal?.aborted) return null;
      const ov = await syncAuthoritativeOverview({
        signal,
        preloaded: resetRes.overview,
        clearHighlights: true,
      });
      void refreshSideChannels();
      return ov;
    },
    [syncAuthoritativeOverview, refreshSideChannels],
  );

  const reconcileAfterTourExit = useCallback(() => {
    void syncAuthoritativeOverview().then(() => refreshSideChannels());
  }, [syncAuthoritativeOverview, refreshSideChannels]);

  // =========================================================================
  // 5. Right-Drawer & Topbar Standalone / Delegated Button Handlers
  // =========================================================================
  const handleInjectFault = useCallback(async () => {
    await runSingleFlight('inject', async () => {
      setToast(null);
      setKineticError(null);
      try {
        await api.injectFault();
        await syncAuthoritativeOverview({ clearHighlights: true });
        void refreshSideChannels();
        setManualFlywheel((prev) => ({ ...prev, stage: 'sense', blocked: false }));
        setToast({
          kind: 'danger',
          message: { key: 'toast.faultInjected' },
        });
      } catch (e) {
        setToast({
          kind: 'danger',
          message: { rawError: e instanceof Error ? e.message : String(e) },
        });
      }
    });
  }, [runSingleFlight, syncAuthoritativeOverview, refreshSideChannels]);

  const handleDemoReset = useCallback(async () => {
    await runSingleFlight('reset', async () => {
      setToast(null);
      setKineticError(null);
      try {
        const res = await api.demoReset({ target_version: 'v1.0', actor: 'exec-console@netops' });
        await syncAuthoritativeOverview({ preloaded: res.overview, clearHighlights: true });
        void refreshSideChannels();
        setManualFlywheel((prev) => ({ ...prev, stage: null, blocked: false }));
        setToast({
          kind: 'ok',
          message: {
            key: 'toast.demoResetOk',
            params: {
              version: res.active_semantic_version,
              ms: res.elapsed_ms,
              count: res.audit_chain.checked_records,
            },
          },
        });
      } catch (e) {
        setToast({
          kind: 'danger',
          message: { rawError: e instanceof Error ? e.message : String(e) },
        });
      }
    });
  }, [runSingleFlight, syncAuthoritativeOverview, refreshSideChannels]);

  const runStandaloneKineticAction = useCallback(
    async (
      key: string,
      fn: () => Promise<ActionResponse>,
      options?: { completesLoop?: boolean },
    ) => {
      await runSingleFlight(key, async () => {
        setKineticError(null);
        try {
          const res = await fn();
          setLastKineticResult(res);
          if (!res.shacl.conforms || !res.executed) {
            setManualFlywheel((prev) => ({ ...prev, stage: 'guard', blocked: true }));
          } else {
            setManualFlywheel((prev) => ({
              stage: 'act',
              blocked: false,
              completedLoops: prev.completedLoops + (options?.completesLoop ? 1 : 0),
            }));
          }
          await syncAuthoritativeOverview({ clearHighlights: res.executed });
          void refreshSideChannels();
        } catch (e) {
          setKineticError(e instanceof Error ? e.message : String(e));
        }
      });
    },
    [runSingleFlight, syncAuthoritativeOverview, refreshSideChannels],
  );

  const handleDangerIsolateBtn = useCallback(async () => {
    await runOrDelegateToTour('danger-isolate', async () => {
      try {
        await executeDangerIsolate();
      } catch (e) {
        setKineticError(e instanceof Error ? e.message : String(e));
      }
    });
  }, [runOrDelegateToTour, executeDangerIsolate]);

  const handleDangerRerouteBtn = useCallback(async () => {
    await runOrDelegateToTour('danger-reroute', async () => {
      try {
        await executeDangerReroute();
      } catch (e) {
        setKineticError(e instanceof Error ? e.message : String(e));
      }
    });
  }, [runOrDelegateToTour, executeDangerReroute]);

  const handleHealAllBtn = useCallback(async () => {
    await runOrDelegateToTour('heal-all', async () => {
      try {
        await executeHealAll();
      } catch (e) {
        setKineticError(e instanceof Error ? e.message : String(e));
      }
    });
  }, [runOrDelegateToTour, executeHealAll]);

  const handleUndoBtn = useCallback(
    async (opId: string) => {
      const firstUndoable = auditDataRef.current?.operations.find((o) => o.can_undo)?.op_id;
      if (opId === firstUndoable) {
        await runOrDelegateToTour('undo-latest', async () => {
          try {
            await executeUndoLatest();
          } catch {
            // notice already set inside executeUndoCore
          }
        });
        return;
      }
      await runSingleFlight(`undo-${opId}`, async () => {
        try {
          await executeUndoCore(opId);
        } catch {
          // notice already set inside executeUndoCore
        }
      });
    },
    [runOrDelegateToTour, executeUndoLatest, runSingleFlight, executeUndoCore],
  );

  const handleEvolveOnboardBtn = useCallback(async () => {
    await runSingleFlight('evolve-onboard', async () => {
      setEvolutionBanner(null);
      try {
        await api.evolutionOnboardSource();
        await syncAuthoritativeOverview();
        await refreshSideChannels();
        setEvolutionBanner({
          kind: 'ok',
          message: { key: 'evo.msgOnboarded' },
        });
      } catch (e) {
        setEvolutionBanner({
          kind: 'danger',
          message: { rawError: e instanceof Error ? e.message : String(e) },
        });
      }
    });
  }, [runSingleFlight, syncAuthoritativeOverview, refreshSideChannels]);

  const handleEvolveDiscoverBtn = useCallback(async () => {
    await runSingleFlight('evolve-discover', async () => {
      setEvolutionBanner(null);
      try {
        const res = await api.evolutionDiscover();
        setEvolutionValidationBadges({
          ontopValid: res.ontop_validate.valid,
          shaclPassed: res.pyshacl_sample_validate.passed,
        });
        await syncAuthoritativeOverview();
        await refreshSideChannels();
        setEvolutionBanner({
          kind: res.ready_for_approval ? 'ok' : 'danger',
          message: res.ready_for_approval
            ? { key: 'evo.msgDiscovered', params: { cols: res.discovery.columns.length } }
            : { key: 'evo.msgDiscoverFailed' },
        });
      } catch (e) {
        setEvolutionBanner({
          kind: 'danger',
          message: { rawError: e instanceof Error ? e.message : String(e) },
        });
      }
    });
  }, [runSingleFlight, syncAuthoritativeOverview, refreshSideChannels]);

  const handleEvolveApplyV11Btn = useCallback(async () => {
    await runOrDelegateToTour('evolve-apply-v11', async () => {
      try {
        await executeEvolveApplyV11();
      } catch {
        // banner already set
      }
    });
  }, [runOrDelegateToTour, executeEvolveApplyV11]);

  const handleEvolveRollbackV10Btn = useCallback(async () => {
    await runSingleFlight('evolve-rollback-v10', async () => {
      setEvolutionBanner(null);
      const t0 = performance.now();
      try {
        await api.evolutionRollback('v1.0');
        const elapsedMs = Math.max(1, Math.round(performance.now() - t0));
        const sec = Number((elapsedMs / 1000).toFixed(3));
        const elapsedLabel =
          elapsedMs < 1000 ? `${elapsedMs} ms` : `${(elapsedMs / 1000).toFixed(1)}s`;
        setLastEvolutionSwitchSec(sec);
        await syncAuthoritativeOverview({ clearHighlights: true });
        await refreshSideChannels();
        setManualFlywheel((prev) => ({ ...prev, stage: 'evolve', blocked: false }));
        setEvolutionBanner({
          kind: 'ok',
          message: {
            key: 'evo.msgRolledBackV10',
            params: { elapsed: elapsedLabel },
          },
        });
      } catch (e) {
        setEvolutionBanner({
          kind: 'danger',
          message: { rawError: e instanceof Error ? e.message : String(e) },
        });
      }
    });
  }, [runSingleFlight, syncAuthoritativeOverview, refreshSideChannels]);

  const handleSelectPreset = useCallback(
    (preset: VkgPreset) => {
      if (preset.id === 'v11-rdma-gpu-slices') {
        void runOrDelegateToTour('query-rdma', async () => {
          setSelectedPresetId(preset.id);
          setSparql(preset.sparql);
          await executeVkgQuery(preset.sparql, preset.id, true).catch(() => {});
        });
        return;
      }
      if (preset.id === 'tier1-sla-blast-radius') {
        void runOrDelegateToTour('query-sla-blast', async () => {
          setSelectedPresetId(preset.id);
          setSparql(preset.sparql);
          await executeVkgQuery(preset.sparql, preset.id, true).catch(() => {});
        });
        return;
      }
      setSelectedPresetId(preset.id);
      setSparql(preset.sparql);
      void executeVkgQuery(preset.sparql, preset.id, true).catch(() => {});
    },
    [runOrDelegateToTour, executeVkgQuery],
  );

  const handleRunCustomSparql = useCallback(() => {
    const matched = presetsRef.current.find((p) => p.sparql.trim() === sparqlRef.current.trim());
    if (isBrowserRuntime && !matched) {
      return;
    }
    void executeVkgQuery(sparqlRef.current, matched?.id ?? null, true).catch(() => {});
  }, [executeVkgQuery]);

  const handleOpenDrawerTab = useCallback((tab: NetOpsWorkbenchTab) => {
    setActiveTab(tab);
    setDrawerOpen(true);
  }, []);

  const handleRestoreAfterTour = useCallback((view: VkgView, prevDrawerOpen: boolean) => {
    setStageView(view);
    setDrawerOpen(prevDrawerOpen);
  }, []);

  const handleTourActiveChange = useCallback((active: boolean, hideDrawer: boolean) => {
    setTourStatus({ active, hideDrawer });
  }, []);

  const handleFlywheelClickOutsideTour = useCallback((stage: VkgFlywheelStage) => {
    setManualFlywheel((prev) => ({ ...prev, stage, blocked: false }));
    setDrawerOpen(true);
    if (stage === 'reason') {
      setActiveTab('vkg');
      setStageView('layers');
    } else if (stage === 'sense' || stage === 'guard' || stage === 'act') {
      setActiveTab('kinetic');
      setStageView('physical');
    } else {
      setActiveTab('evolution');
      setStageView('layers');
    }
  }, []);

  const tourActions = useMemo<NetOpsTourActionDrivers>(
    () => ({
      isExternalActionBusy,
      refreshOverview: syncAuthoritativeOverview,
      refreshSideChannels,
      runPresetQuery: handleRunPresetQueryById,
      executeDangerIsolate,
      executeDangerReroute,
      executeHealAll,
      executeUndoLatest,
      executeEvolveApplyV11,
      executeQueryRdma,
      executeQuerySlaBlast,
      ensureFaultReady,
      ensureV11CandidateReady,
      resetToV10AndInjectFault,
      resetToV10Baseline,
      reconcileAfterTourExit,
    }),
    [
      isExternalActionBusy,
      syncAuthoritativeOverview,
      refreshSideChannels,
      handleRunPresetQueryById,
      executeDangerIsolate,
      executeDangerReroute,
      executeHealAll,
      executeUndoLatest,
      executeEvolveApplyV11,
      executeQueryRdma,
      executeQuerySlaBlast,
      ensureFaultReady,
      ensureV11CandidateReady,
      resetToV10AndInjectFault,
      resetToV10Baseline,
      reconcileAfterTourExit,
    ],
  );

  const activeVer = overview?.active_semantic_version ?? 'v1.0';
  const kpis = overview?.kpis;
  const drawerVisible = drawerOpen && !tourStatus.hideDrawer;
  const toastText = toast ? resolveLocalizedMessage(toast.message, locale) : null;
  const bootstrapMessage = formatBootstrapStatus(runtimeBootstrap, locale);

  return (
    <div
      className={`app-shell vkg-xp ${drawerVisible ? 'has-drawer' : ''}`}
      data-view={stageView}
    >
      {/* Compact Single-Row Executive Topbar */}
      <header className="topbar">
        <div className="brand-group">
          <a
            className="btn btn-sm portal-back-link"
            href={portalHref}
            title={t('common.portalBackTitle')}
          >
            {t('common.portalBackLabel')}
          </a>
          <div className="brand-mark">VKG</div>
          <h1 className="brand-title">{t('topbar.heading')}</h1>
          <div className="topbar-kpis" aria-label={t('topbar.kpisAria')}>
            <span className={`pill ${(kpis?.active_alarm_count ?? 0) > 0 ? 'danger' : 'ok'}`}>
              {t('topbar.kpiAlarms', { count: kpis?.active_alarm_count ?? 0 })}
            </span>
            <span className={`pill ${(kpis?.tier1_degraded ?? 0) > 0 ? 'danger' : 'ok'}`}>
              {t('topbar.kpiTier1', {
                value: kpis ? `${kpis.tier1_degraded}/${kpis.tier1_total}` : '—',
              })}
            </span>
            <span className={`pill ${activeVer === 'v1.1' ? 'rdma' : 'accent'}`}>
              {t('topbar.kpiOntology', { version: activeVer })}
            </span>
          </div>
        </div>

        <div className="topbar-controls">
          <button
            type="button"
            className="btn btn-sm tour-button"
            onClick={() => stageRef.current?.startTour()}
          >
            {tourStatus.active ? t('topbar.tourReplayBtn') : t('topbar.tourBtn')}
          </button>

          <div className="view-switch" role="group" aria-label={t('topbar.viewAria')}>
            <button
              type="button"
              className={`btn btn-sm ${stageView === 'physical' ? 'btn-primary' : ''}`}
              onClick={() => setStageView('physical')}
            >
              {t('topbar.viewPhysical')}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${stageView === 'layers' ? 'btn-primary' : ''}`}
              onClick={() => setStageView('layers')}
            >
              {t('topbar.viewLayers')}
            </button>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            disabled={busyAction !== null}
            title={t('topbar.resetTitle')}
            onClick={() => void handleDemoReset()}
          >
            {busyAction === 'reset' ? t('topbar.resettingBtn') : t('topbar.resetBtn')}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            data-theme-toggle=""
            title={t('topbar.themeToggleTitle')}
            aria-label={t('topbar.themeToggleTitle')}
            aria-pressed={theme === 'dark'}
            onClick={handleToggleTheme}
          >
            {theme === 'dark' ? t('topbar.themeLight') : t('topbar.themeDark')}
          </button>

          <button
            type="button"
            className="btn btn-sm lang-toggle-btn"
            data-lang-toggle
            onClick={toggleLocale}
            aria-label={toggleMeta.ariaLabel}
            aria-pressed={toggleMeta.ariaPressed}
          >
            {toggleMeta.label}
          </button>

          <button
            type="button"
            className={`btn btn-sm ${drawerOpen ? 'btn-primary' : ''}`}
            onClick={() => setDrawerOpen((v) => !v)}
          >
            {drawerOpen ? t('topbar.drawerCollapse') : t('topbar.drawerExpand')}
          </button>
        </div>
      </header>

      {/* Main Full-Viewport 3D Stage (≥ 70% Desktop Primary Viewport) + Flywheel + Single Right Drawer */}
      <main className="stage-shell">
        {isBrowserRuntime && runtimeBootstrap.phase === 'loading' && (
          <div className="runtime-bootstrap-pill hud-glass" role="status" aria-live="polite">
            <span className="runtime-spinner" aria-hidden="true" />
            <span>{bootstrapMessage}</span>
          </div>
        )}
        {isBrowserRuntime && runtimeBootstrap.phase === 'error' && (
          <div className="runtime-bootstrap-pill runtime-bootstrap-error hud-glass" role="alert">
            <span>{bootstrapMessage}</span>
          </div>
        )}
        <NetOpsStage
          ref={stageRef}
          overview={overview}
          theme={theme}
          view={stageView}
          drawerOpen={drawerOpen}
          externalBusy={busyAction !== null}
          guideSyncKey={guideSyncKey}
          manualFlywheel={manualFlywheel}
          tourActions={tourActions}
          onViewChange={setStageView}
          onOpenDrawerTab={handleOpenDrawerTab}
          onRestoreAfterTour={handleRestoreAfterTour}
          onTourActiveChange={handleTourActiveChange}
          onFlywheelClickOutsideTour={handleFlywheelClickOutsideTour}
          lastQuery={lastQuery}
          querySeq={querySeq}
          highlightIds={highlightLinks}
          drawerSlot={
            <aside
              className="workbench-drawer"
              data-tour-hide=""
              hidden={!drawerOpen}
              aria-label={t('drawer.ariaLabel')}
            >
              <div className="drawer-header">
                <div className="drawer-tabs" role="tablist" aria-label={t('drawer.tabsAria')}>
                  {TABS.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === tab.key}
                      className={`drawer-tab ${activeTab === tab.key ? 'active' : ''}`}
                      onClick={() => setActiveTab(tab.key)}
                    >
                      {t(tab.labelKey)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn-xs drawer-close"
                  title={t('drawer.closeTitle')}
                  aria-label={t('drawer.closeTitle')}
                  onClick={() => setDrawerOpen(false)}
                >
                  ✕
                </button>
              </div>

              {toast && toastText && (
                <div className={`toast-banner drawer-toast ${toast.kind}`}>
                  <span>{toastText}</span>
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => setToast(null)}
                  >
                    {t('common.close')}
                  </button>
                </div>
              )}

              <div className="drawer-body">
                <div hidden={activeTab !== 'vkg'}>
                  <VkgQueryPanel
                    overview={overview}
                    activeVersion={activeVer}
                    presets={presets}
                    selectedPresetId={selectedPresetId}
                    sparql={sparql}
                    result={lastQuery?.result ?? null}
                    loading={queryLoading}
                    busyAction={busyAction}
                    error={queryError}
                    onSelectPreset={handleSelectPreset}
                    onSparqlChange={setSparql}
                    onRunCustom={handleRunCustomSparql}
                  />
                </div>

                <div hidden={activeTab !== 'kinetic'}>
                  <KineticActionsPanel
                    overview={overview}
                    busyAction={busyAction}
                    lastResult={lastKineticResult}
                    error={kineticError}
                    onInjectFault={handleInjectFault}
                    onDemoReset={handleDemoReset}
                    onDangerIsolate={handleDangerIsolateBtn}
                    onDangerReroute={handleDangerRerouteBtn}
                    onHealAll={handleHealAllBtn}
                    onHealReroute={() =>
                      runStandaloneKineticAction('ok-rrt', () =>
                        api.actionReroute('LNK-SP1-LF1', 'LNK-SP2-LF1'),
                      )
                    }
                    onHealIsolate={() =>
                      runStandaloneKineticAction('ok-iso', () => api.actionIsolate('LNK-SP1-LF1'))
                    }
                    onHealRollback={() =>
                      runStandaloneKineticAction(
                        'ok-crb',
                        () => api.actionRollbackChange('CHG-2026-0412'),
                        { completesLoop: true },
                      )
                    }
                    onCustomReroute={(src, bkp) =>
                      runStandaloneKineticAction('cust-rrt', () => api.actionReroute(src, bkp))
                    }
                    onCustomRollback={(crId) =>
                      runStandaloneKineticAction('cust-crb', () => api.actionRollbackChange(crId))
                    }
                    onOpenAudit={() => setActiveTab('audit')}
                  />
                </div>

                <div hidden={activeTab !== 'audit'}>
                  <AuditDrawer
                    audit={auditData}
                    overview={overview}
                    busyAction={busyAction}
                    busyUndoOpId={busyUndoOpId}
                    notice={auditNotice}
                    onUndo={handleUndoBtn}
                  />
                </div>

                <div hidden={activeTab !== 'evolution'}>
                  <EvolutionPanel
                    status={evolutionStatus}
                    busyAction={busyAction}
                    lastSwitchSec={lastEvolutionSwitchSec}
                    validationBadges={evolutionValidationBadges}
                    banner={evolutionBanner}
                    onOnboard={handleEvolveOnboardBtn}
                    onDiscover={handleEvolveDiscoverBtn}
                    onApplyV11={handleEvolveApplyV11Btn}
                    onRollbackV10={handleEvolveRollbackV10Btn}
                  />
                </div>
              </div>

              <footer className="drawer-status-bar" aria-label={t('drawer.statusBarAria')}>
                <span>
                  {formatQueryModeBadge(overview?.query_mode_badge, isBrowserRuntime, locale)}
                </span>
                <span>
                  {formatAuditModeBadge(
                    isBrowserRuntime,
                    kpis?.prov_record_count ?? 0,
                    locale,
                  )}
                </span>
              </footer>
            </aside>
          }
        />
      </main>
    </div>
  );
}
