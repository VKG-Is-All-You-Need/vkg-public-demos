import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  BROWSER_AUDIT_MODE_LABEL,
  BROWSER_QUERY_MODE_LABEL,
} from './engine/browserClient';
import type { ThemeMode } from './three/netopsScene';
import type {
  ActionResponse,
  AuditResponse,
  EvolutionStatus,
  OverviewData,
  VkgPreset,
  VkgQueryResult,
} from './types';
import {
  buildQueryOverlayFromResult,
  type NetOpsTourActionKey,
  type NetOpsWorkbenchTab,
} from './vkgAdapter';
import type {
  VkgFlywheelStage,
  VkgTourEnterContext,
  VkgTourStepRuntimePatch,
  VkgView,
} from 'vkg-3d-layers/vkgTypes';

const TABS: readonly { key: NetOpsWorkbenchTab; label: string }[] = [
  { key: 'vkg', label: '业务洞察' },
  { key: 'kinetic', label: 'AI 处置与红线' },
  { key: 'audit', label: '操作追溯' },
  { key: 'evolution', label: '动态扩展' },
];

export function App() {
  const stageRef = useRef<NetOpsStageHandle | null>(null);

  const [theme, setTheme] = useState<ThemeMode>('dark');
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
  const [auditNotice, setAuditNotice] = useState<{ kind: 'ok' | 'danger'; text: string } | null>(
    null,
  );
  const [busyUndoOpId, setBusyUndoOpId] = useState<string | null>(null);

  const [evolutionStatus, setEvolutionStatus] = useState<EvolutionStatus | null>(null);
  const [evolutionBanner, setEvolutionBanner] = useState<{
    kind: 'ok' | 'danger';
    text: string;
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
  const [toast, setToast] = useState<{ kind: 'ok' | 'danger'; text: string } | null>(null);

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
          text: `权威拓扑快照加载失败: ${e instanceof Error ? e.message : String(e)}`,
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

      return {
        measuredMs: Math.round(performance.now() - t0),
        agentBanner: {
          status: res.executed ? 'executed' : 'blocked',
          text: res.executed
            ? '链路已存在健康备链冗余保护，本次隔离校验通过并已执行'
            : '安全红线已当场拦截！核心支付切片将失去唯一活路，数据库事务已严格回滚',
        },
        metrics: [
          {
            label: '红线判定',
            value: res.executed ? '放行执行' : '拦截回滚',
            tone: res.executed ? 'ok' : 'danger',
          },
          { label: '阻断风险', value: '支付单点中断', tone: 'danger' },
          { label: '业务表改动', value: res.tx_rolled_back ? '0 行（零中断）' : '已生效', tone: 'ok' },
        ],
      };
    },
    [syncAuthoritativeOverview, refreshSideChannels],
  );

  const executeDangerIsolate = useCallback(
    async (ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      const out = await runSingleFlight('danger-isolate', () => executeDangerIsolateCore(ctx));
      return (
        out ?? {
          agentBanner: { status: 'info', text: '已有操作正在执行中，请稍候…' },
        }
      );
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

      return {
        measuredMs: Math.round(performance.now() - t0),
        agentBanner: {
          status: res.executed ? 'executed' : 'blocked',
          text: res.executed
            ? `备链负载 ${proj}% 满足红线，已执行切流`
            : `容量红线触发拦截：目标备链预计负载 ${proj}% 超过 85% 安全阈值，严防次生雪崩`,
        },
        metrics: [
          { label: '预计负载', value: `${proj}%`, tone: 'danger' },
          { label: '安全红线', value: '≤ 85.0%', tone: 'warn' },
          { label: '事务回滚', value: res.tx_rolled_back ? '已回滚 ✓' : '否', tone: 'ok' },
        ],
      };
    },
    [syncAuthoritativeOverview, refreshSideChannels],
  );

  const executeDangerReroute = useCallback(
    async (ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      const out = await runSingleFlight('danger-reroute', () => executeDangerRerouteCore(ctx));
      return (
        out ?? {
          agentBanner: { status: 'info', text: '已有操作正在执行中，请稍候…' },
        }
      );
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

      return {
        measuredMs: Math.round(performance.now() - t0),
        agentBanner: {
          status: 'executed',
          text: `合规三步自愈全部通过红线！流量已切至 LNK-SP2-LF1 (${bkpUtil})，故障链已安全隔离，3D 告警红灯已消除`,
        },
        metrics: [
          { label: '活跃告警', value: `${activeAlarms} 条`, tone: activeAlarms === 0 ? 'ok' : 'warn' },
          { label: '核心业务健康', value: `${t1Healthy}/${t1Total}`, tone: 'ok' },
          { label: '安全接管负载', value: `${bkpUtil} ≤ 85%`, tone: 'ok' },
        ],
      };
    },
    [syncAuthoritativeOverview, refreshSideChannels],
  );

  const executeHealAll = useCallback(
    async (ctx?: VkgTourEnterContext): Promise<VkgTourStepRuntimePatch> => {
      const out = await runSingleFlight('heal-all', () => executeHealAllCore(ctx));
      return (
        out ?? {
          agentBanner: { status: 'info', text: '已有操作正在执行中，请稍候…' },
        }
      );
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
        return {
          agentBanner: {
            status: 'info',
            text: '当前暂无可撤回的已提交自愈记录；请先在上一步执行合规自愈后再体验一键撤回',
          },
          metrics: [
            {
              label: '防篡改链',
              value: `${auditDataRef.current?.chain_verification.checked_records ?? 0} 条 ✓`,
              tone: 'ok',
            },
          ],
        };
      }

      setBusyUndoOpId(targetOpId);
      try {
        const res = await api.actionUndo(targetOpId);
        setAuditNotice({ kind: 'ok', text: res.message });
        // Authoritative 3D overview update FIRST (decoupled from audit panel reload)
        const ov = await syncAuthoritativeOverview({ clearHighlights: true });
        await refreshSideChannels();
        setManualFlywheel((prev) => ({ ...prev, stage: 'evolve', blocked: false }));

        const checked = auditDataRef.current?.chain_verification.checked_records ?? ov?.kpis.prov_record_count ?? 0;
        return {
          measuredMs: Math.round(performance.now() - t0),
          agentBanner: {
            status: 'evolved',
            text: `已无损撤回 ${targetOpId}，并追加新溯源记录 ${res.undo_op_id}（3D 现场已实时对账）`,
          },
          metrics: [
            { label: '新溯源记录', value: res.undo_op_id, tone: 'ok' },
            { label: '哈希链完整', value: `${checked} 条 ✓`, tone: 'ok' },
            {
              label: '当前活跃告警',
              value: `${ov?.kpis.active_alarm_count ?? 0} 条`,
              tone: (ov?.kpis.active_alarm_count ?? 0) > 0 ? 'warn' : 'ok',
            },
          ],
        };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setAuditNotice({ kind: 'danger', text: msg });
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
      return (
        out ?? {
          agentBanner: { status: 'info', text: '已有操作正在执行中，请稍候…' },
        }
      );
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
        return {
          measuredMs: Math.round(performance.now() - t0),
          agentBanner: {
            status: 'evolved',
            text: `当前已运行于 v1.1！紫色智算数据源柱体与东侧 ${totalGpus}×H200 GPU 机柜阵列已在 3D 舞台显现`,
          },
          metrics: [
            { label: '本体版本', value: 'v1.1', tone: 'ok' },
            { label: '纳管算力', value: `${totalGpus} × H200`, tone: 'ok' },
          ],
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
        text: `查询层已热切至 v1.1（本次实测耗时 ${elapsedLabel}，原业务库全程继续服务零中断）！3D 舞台已浮现紫色智算数据源柱体与东侧 H200 机柜。`,
      });

      const totalGpus = ov?.kpis.rdma_gpu_count ?? 512;
      return {
        measuredMs: elapsedMs,
        agentBanner: {
          status: 'evolved',
          text: `热切 v1.1 成功（实测 ${elapsedLabel}，原业务库零中断）！3D 已浮现紫色智算数据源与东侧 ${totalGpus}×H200 机柜`,
        },
        metrics: [
          { label: '本体版本', value: ov?.active_semantic_version ?? 'v1.1', tone: 'ok' },
          { label: '实测热切', value: elapsedLabel, tone: 'ok' },
          { label: '纳管算力', value: `${totalGpus} × H200`, tone: 'ok' },
        ],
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
          setEvolutionBanner({ kind: 'danger', text: e instanceof Error ? e.message : String(e) });
          throw e;
        }
      });
      return (
        out ?? {
          agentBanner: { status: 'info', text: '已有操作正在执行中，请稍候…' },
        }
      );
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
          return {
            agentBanner: {
              status: 'info' as const,
              text: '当前仍为 v1.0：请先返回上一步批准上线 v1.1，再实跑智算 RDMA 跨库联查',
            },
            metrics: [
              { label: '当前本体', value: ov?.active_semantic_version ?? 'v1.0', tone: 'warn' as const },
              { label: '待上线算力', value: '512 × H200', tone: 'neutral' as const },
            ],
          };
        }
        const res = await handleRunPresetQueryById('v11-rdma-gpu-slices', ctx?.signal);
        const sliceCnt = res?.row_count ?? ov.rdma_slices.length;
        const totalGpus = ov.kpis.rdma_gpu_count || 512;
        return {
          measuredMs: Math.round(performance.now() - t0),
          agentBanner: {
            status: 'executed' as const,
            text: `v1.1 智算跨库联查完成！${sliceCnt} 个 H200 训练切片（${totalGpus}×H200）已与光纤拓扑实时融合`,
          },
          metrics: [
            { label: '纳管算力', value: `${totalGpus} × H200`, tone: 'ok' as const },
            { label: '零丢包红线', value: '≤ 0.010% 达标', tone: 'ok' as const },
            { label: '联查耗时', value: res ? `${res.elapsed_ms} ms` : '实时', tone: 'ok' as const },
          ],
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
        return {
          measuredMs: Math.round(performance.now() - t0),
          agentBanner: {
            status: 'evolved' as const,
            text: `跨库业务影响面实时返回 ${res?.row_count ?? 0} 条关联路径，四层粒子流已完整回溯原库`,
          },
          metrics: [
            { label: '命中路径', value: `${res?.row_count ?? 0} 条`, tone: 'ok' as const },
            { label: '跨库耗时', value: res ? `${res.elapsed_ms} ms` : '实时', tone: 'ok' as const },
            { label: '数据搬家', value: '0 ETL', tone: 'ok' as const },
          ],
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
          text: '已注入光衰告警风暴（24 条级联告警 + 核心支付/推理切片受损）。',
        });
      } catch (e) {
        setToast({ kind: 'danger', text: e instanceof Error ? e.message : String(e) });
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
          text: `业务基线已复位至 ${res.active_semantic_version}（${res.elapsed_ms} ms），操作追溯链完整保留（${res.audit_chain.checked_records} 条 ✓）。`,
        });
      } catch (e) {
        setToast({ kind: 'danger', text: e instanceof Error ? e.message : String(e) });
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
          text: '已接入智算 RDMA GPU 新业务表（3 个 H200 训练切片，共 512 张卡），原有核心业务零改动。',
        });
      } catch (e) {
        setEvolutionBanner({ kind: 'danger', text: e instanceof Error ? e.message : String(e) });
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
          text: res.ready_for_approval
            ? `AI 自动发现 ${res.discovery.columns.length} 个新业务字段并生成 v1.1 规则包，语义与 0.010% 零丢包红线双重验证通过！`
            : '候选规则包校验未通过，请展开下方技术证据排查。',
        });
      } catch (e) {
        setEvolutionBanner({ kind: 'danger', text: e instanceof Error ? e.message : String(e) });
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
          text: `查询层已无损切回基线 v1.0（本次实测耗时 ${elapsedLabel}，原业务库全程继续服务）。`,
        });
      } catch (e) {
        setEvolutionBanner({ kind: 'danger', text: e instanceof Error ? e.message : String(e) });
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

  const queryOverlay = useMemo(
    () =>
      buildQueryOverlayFromResult(
        lastQuery?.result ?? null,
        overview,
        lastQuery?.presetId ?? null,
      ),
    [lastQuery, overview],
  );

  const activeVer = overview?.active_semantic_version ?? 'v1.0';
  const kpis = overview?.kpis;
  const drawerVisible = drawerOpen && !tourStatus.hideDrawer;

  return (
    <div
      className={`app-shell vkg-xp ${drawerVisible ? 'has-drawer' : ''}`}
      data-view={stageView}
    >
      {/* Compact Single-Row Executive Topbar */}
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark">VKG</div>
          <h1 className="brand-title">智算与通信网络 · 动态本体 AI 运维台</h1>
          <div className="topbar-kpis" aria-label="核心业务状态">
            <span className={`pill ${(kpis?.active_alarm_count ?? 0) > 0 ? 'danger' : 'ok'}`}>
              活跃告警 {kpis?.active_alarm_count ?? 0}
            </span>
            <span className={`pill ${(kpis?.tier1_degraded ?? 0) > 0 ? 'danger' : 'ok'}`}>
              受影响核心业务 {kpis ? `${kpis.tier1_degraded}/${kpis.tier1_total}` : '—'}
            </span>
            <span className={`pill ${activeVer === 'v1.1' ? 'rdma' : 'accent'}`}>
              本体 {activeVer}
            </span>
          </div>
        </div>

        <div className="topbar-controls">
          <button
            type="button"
            className="btn btn-sm tour-button"
            onClick={() => stageRef.current?.startTour()}
          >
            {tourStatus.active ? '重播剧本 (4)' : '导览剧本 (4)'}
          </button>

          <div className="view-switch" role="group" aria-label="3D 视图切换">
            <button
              type="button"
              className={`btn btn-sm ${stageView === 'physical' ? 'btn-primary' : ''}`}
              onClick={() => setStageView('physical')}
            >
              3D 机房
            </button>
            <button
              type="button"
              className={`btn btn-sm ${stageView === 'layers' ? 'btn-primary' : ''}`}
              onClick={() => setStageView('layers')}
            >
              架构分层
            </button>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            disabled={busyAction !== null}
            title="复位业务基线并完整保留操作追溯记录"
            onClick={() => void handleDemoReset()}
          >
            {busyAction === 'reset' ? '复位中...' : '复位演练'}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? '浅色' : '深色'}
          </button>

          <button
            type="button"
            className={`btn btn-sm ${drawerOpen ? 'btn-primary' : ''}`}
            onClick={() => setDrawerOpen((v) => !v)}
          >
            {drawerOpen ? '收起工作台' : '展开工作台'}
          </button>
        </div>
      </header>

      {/* Main Full-Viewport 3D Stage (≥ 70% Desktop Primary Viewport) + Flywheel + Single Right Drawer */}
      <main className="stage-shell">
        {isBrowserRuntime && runtimeBootstrap.phase === 'loading' && (
          <div className="runtime-bootstrap-pill hud-glass" role="status" aria-live="polite">
            <span className="runtime-spinner" aria-hidden="true" />
            <span>{runtimeBootstrap.message}</span>
          </div>
        )}
        {isBrowserRuntime && runtimeBootstrap.phase === 'error' && (
          <div className="runtime-bootstrap-pill runtime-bootstrap-error hud-glass" role="alert">
            <span>{runtimeBootstrap.message}</span>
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
          queryOverlay={queryOverlay}
          querySeq={querySeq}
          highlightIds={highlightLinks}
          drawerSlot={
            <aside
              className="workbench-drawer"
              data-tour-hide=""
              hidden={!drawerOpen}
              aria-label="AI 运维工作台"
            >
              <div className="drawer-header">
                <div className="drawer-tabs" role="tablist" aria-label="工作台业务标签">
                  {TABS.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === t.key}
                      className={`drawer-tab ${activeTab === t.key ? 'active' : ''}`}
                      onClick={() => setActiveTab(t.key)}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btn-xs drawer-close"
                  title="收起工作台"
                  aria-label="收起工作台"
                  onClick={() => setDrawerOpen(false)}
                >
                  ✕
                </button>
              </div>

              {toast && (
                <div className={`toast-banner drawer-toast ${toast.kind}`}>
                  <span>{toast.text}</span>
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => setToast(null)}
                  >
                    关闭
                  </button>
                </div>
              )}

              <div className="drawer-body">
                <div hidden={activeTab !== 'vkg'}>
                  <VkgQueryPanel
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

              <footer className="drawer-status-bar" aria-label="引擎执行口径">
                <span>
                  {isBrowserRuntime
                    ? BROWSER_QUERY_MODE_LABEL
                    : (overview?.query_mode_badge ?? 'HTTP 后端对照模式 (Ontop 5.2.1)')}
                </span>
                <span>
                  {isBrowserRuntime
                    ? BROWSER_AUDIT_MODE_LABEL
                    : `审计链 (${kpis?.prov_record_count ?? 0})`}
                </span>
              </footer>
            </aside>
          }
        />
      </main>
    </div>
  );
}
