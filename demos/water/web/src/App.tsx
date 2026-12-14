import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IS_STATIC_MODE, api } from './api';
import { AuditDrawer } from './components/AuditDrawer';
import { EvolutionPanel } from './components/EvolutionPanel';
import { KineticPanel } from './components/KineticPanel';
import { QueryPanel } from './components/QueryPanel';
import { WaterStage3D } from './components/WaterStage3D';
import type { ThemeMode, ViewMode, WaterSceneController } from './three/waterScene';
import type {
  ActionResponse,
  AuditResponse,
  EvolutionStatus,
  PresetQuery,
  QueryExecutionResult,
  RuntimeInitProgress,
  SelectedEntity,
  Snapshot,
} from './types';
import { createTourController } from 'vkg-3d-layers/vkgTour';
import type {
  VkgFlywheelStage,
  VkgInfoTarget,
  VkgTourController,
  VkgTourState,
  VkgTourStepRuntimePatch,
} from 'vkg-3d-layers/vkgTypes';
import {
  WATER_TOUR_STORAGE_KEY,
  buildWaterTourScenarios,
  type WaterTourTabKey,
} from './vkgAdapter';

type TabKey = WaterTourTabKey;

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
  activeScenarioId: 'water-flywheel-loop',
  scenarios: [],
  flywheelStage: null,
  completedLoops: 0,
  autoDemo: false,
  actionState: 'idle',
  actionError: null,
  actionBusy: false,
  timerDurationMs: 0,
};

const DRAWER_TABS: ReadonlyArray<{ key: TabKey; label: string }> = [
  { key: 'query', label: '业务洞察' },
  { key: 'kinetic', label: 'AI 处置与红线' },
  { key: 'audit', label: '操作追溯' },
  { key: 'evolution', label: '动态扩展' },
];

const FLYWHEEL_TO_SCENARIO1_STEP: Record<VkgFlywheelStage, number> = {
  sense: 0,
  reason: 1,
  guard: 2,
  act: 3,
  evolve: 4,
};

const FLYWHEEL_TO_TAB: Record<VkgFlywheelStage, TabKey> = {
  sense: 'query',
  reason: 'query',
  guard: 'kinetic',
  act: 'kinetic',
  evolve: 'audit',
};

function rebindSelectedEntity(
  prev: SelectedEntity | null,
  snap: Snapshot,
): SelectedEntity | null {
  if (!prev) return null;
  switch (prev.kind) {
    case 'facility': {
      const f = snap.facilities.find((item) => item.facility_id === prev.data.facility_id);
      return f ? { kind: 'facility', data: f } : null;
    }
    case 'valve': {
      const v = snap.valves.find((item) => item.valve_id === prev.data.valve_id);
      return v ? { kind: 'valve', data: v } : null;
    }
    case 'pipe': {
      const p = snap.pipes.find((item) => item.pipe_id === prev.data.pipe_id);
      return p ? { kind: 'pipe', data: p } : null;
    }
    case 'node': {
      const n = snap.nodes.find((item) => item.node_id === prev.data.node_id);
      return n ? { kind: 'node', data: n } : null;
    }
    case 'crew': {
      const c = snap.crews.find((item) => item.crew_id === prev.data.crew_id);
      return c ? { kind: 'crew', data: c } : null;
    }
    case 'drain': {
      const d = snap.drains.find((item) => item.drain_id === prev.data.drain_id);
      return d ? { kind: 'drain', data: d } : null;
    }
    case 'leak': {
      const l = snap.leaks.find((item) => item.leak_id === prev.data.leak_id);
      return l ? { kind: 'leak', data: l } : null;
    }
  }
}

export const App: React.FC = () => {
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [viewMode, setViewMode] = useState<ViewMode>('physical');
  const [activeTab, setActiveTab] = useState<TabKey>('query');
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [runtimeProgress, setRuntimeProgress] = useState<RuntimeInitProgress>(() =>
    api.getInitProgress(),
  );
  const [presets, setPresets] = useState<PresetQuery[]>([]);
  const [queryModeLabel, setQueryModeLabel] = useState<string>(
    IS_STATIC_MODE
      ? '预编译改写 + 本地 PostGIS (PGlite WASM) 实时空间查询'
      : '跨 Schema 空间虚拟查询（单一 PostGIS 多 Schema）',
  );
  const [queryResult, setQueryResult] = useState<QueryExecutionResult | null>(null);
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);

  const [lastAction, setLastAction] = useState<ActionResponse | null>(null);
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [evolution, setEvolution] = useState<EvolutionStatus | null>(null);
  const [evolMsg, setEvolMsg] = useState<string | null>(null);
  const [switchingText, setSwitchingText] = useState<string | null>(null);
  const [lastSwitchSeconds, setLastSwitchSeconds] = useState<number | null>(null);

  const [selectedEntity, setSelectedEntity] = useState<SelectedEntity | null>(null);
  const [vkgInfo, setVkgInfo] = useState<VkgInfoTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [sceneCtrl, setSceneCtrl] = useState<WaterSceneController | null>(null);
  const [tourCtrl, setTourCtrl] = useState<VkgTourController | null>(null);
  const [tourState, setTourState] = useState<VkgTourState>(INITIAL_TOUR_STATE);
  const [manualFlywheelStage, setManualFlywheelStage] = useState<VkgFlywheelStage | null>(null);
  const [manualFlywheelBlocked, setManualFlywheelBlocked] = useState<boolean>(false);

  const reducedMotion = useMemo(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    [],
  );

  // Shared single-flight lock + monotonic authoritative snapshot sequence
  const actionLockRef = useRef<boolean>(false);
  const snapshotSeqRef = useRef<number>(0);
  const lastSnapshotSyncedAtRef = useRef<number>(0);

  // Latest refs for async tour hooks without tearing down controller
  const snapshotRef = useRef<Snapshot | null>(null);
  const auditRef = useRef<AuditResponse | null>(null);
  const evolutionRef = useRef<EvolutionStatus | null>(null);
  const sceneCtrlRef = useRef<WaterSceneController | null>(null);
  const tourCtrlRef = useRef<VkgTourController | null>(null);
  const tourStateRef = useRef<VkgTourState>(tourState);
  const viewModeRef = useRef<ViewMode>(viewMode);
  const drawerOpenRef = useRef<boolean>(drawerOpen);
  const activeTabRef = useRef<TabKey>(activeTab);
  const manualStageRef = useRef<VkgFlywheelStage | null>(manualFlywheelStage);
  const preTourRef = useRef<{ viewMode: ViewMode; drawerOpen: boolean; activeTab: TabKey } | null>(
    null,
  );

  snapshotRef.current = snapshot;
  auditRef.current = audit;
  evolutionRef.current = evolution;
  sceneCtrlRef.current = sceneCtrl;
  tourCtrlRef.current = tourCtrl;
  tourStateRef.current = tourState;
  viewModeRef.current = viewMode;
  drawerOpenRef.current = drawerOpen;
  activeTabRef.current = activeTab;
  manualStageRef.current = manualFlywheelStage;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // ── Decoupled Authoritative 3D Snapshot Sync (NEVER blocked by side-channel endpoints) ──
  const applyAuthoritativeSnapshot = useCallback((snap: Snapshot, seq?: number) => {
    if (seq !== undefined && seq < snapshotSeqRef.current) {
      return;
    }
    if (seq !== undefined) {
      snapshotSeqRef.current = seq;
    }
    snapshotRef.current = snap;
    lastSnapshotSyncedAtRef.current = Date.now();
    // Apply immediately to Three.js stage so pipes, red burst ripples, valves, hospital pins & v1.1 drains refresh with zero lag
    sceneCtrlRef.current?.updateData(snap);
    setSnapshot(snap);
    setSelectedEntity((prev) => rebindSelectedEntity(prev, snap));
  }, []);

  const syncAuthoritativeSnapshot = useCallback(
    async (signal?: AbortSignal): Promise<Snapshot | null> => {
      const seq = ++snapshotSeqRef.current;
      try {
        const snap = await api.snapshot(signal);
        if (signal?.aborted) return null;
        applyAuthoritativeSnapshot(snap, seq);
        return snap;
      } catch (err) {
        if (signal?.aborted) return null;
        setToast(`管网权威快照刷新失败：${err instanceof Error ? err.message : String(err)}`);
        return null;
      }
    },
    [applyAuthoritativeSnapshot],
  );

  // Side-channel metadata refresh via Promise.allSettled — failures NEVER cancel or delay 3D snapshot updates
  const refreshSideChannels = useCallback(
    async (
      signal?: AbortSignal,
    ): Promise<{ audit: AuditResponse | null; evolution: EvolutionStatus | null }> => {
      const [presetsRes, auditRes, evolRes] = await Promise.allSettled([
        api.presets(signal),
        api.auditOperations(signal),
        api.evolutionStatus(signal),
      ]);
      if (signal?.aborted) {
        return { audit: auditRef.current, evolution: evolutionRef.current };
      }
      if (presetsRes.status === 'fulfilled') {
        setPresets(presetsRes.value.presets);
        setQueryModeLabel(presetsRes.value.query_mode);
      }
      let nextAudit = auditRef.current;
      if (auditRes.status === 'fulfilled') {
        nextAudit = auditRes.value;
        auditRef.current = nextAudit;
        setAudit(nextAudit);
      }
      let nextEvol = evolutionRef.current;
      if (evolRes.status === 'fulfilled') {
        nextEvol = evolRes.value;
        evolutionRef.current = nextEvol;
        setEvolution(nextEvol);
      }
      return { audit: nextAudit, evolution: nextEvol };
    },
    [],
  );

  const refreshAll = useCallback(
    async (
      signal?: AbortSignal,
      options?: { awaitSideChannels?: boolean },
    ): Promise<Snapshot | null> => {
      const sidePromise = refreshSideChannels(signal);
      const snap = await syncAuthoritativeSnapshot(signal);
      if (options?.awaitSideChannels && !signal?.aborted) {
        await sidePromise;
      }
      return snap;
    },
    [refreshSideChannels, syncAuthoritativeSnapshot],
  );

  const reconcileAuthoritativeState = useCallback(async (): Promise<Snapshot | null> => {
    const sidePromise = refreshSideChannels();
    const snap = await syncAuthoritativeSnapshot();
    void sidePromise;
    return snap;
  }, [refreshSideChannels, syncAuthoritativeSnapshot]);

  const runPresetQuery = useCallback(
    async (queryId: string, signal?: AbortSignal): Promise<QueryExecutionResult> => {
      setQueryLoading(true);
      setQueryError(null);
      try {
        const res = await api.executeQuery(queryId, undefined, signal);
        if (!signal?.aborted) {
          setQueryResult(res);
          setManualFlywheelStage('reason');
          setManualFlywheelBlocked(false);
        }
        return res;
      } catch (err) {
        if (!signal?.aborted) {
          setQueryError(err instanceof Error ? err.message : String(err));
        }
        throw err;
      } finally {
        if (!signal?.aborted) {
          setQueryLoading(false);
        }
      }
    },
    [],
  );

  const runCustomQuery = useCallback(async (sparql: string) => {
    setQueryLoading(true);
    setQueryError(null);
    try {
      const res = await api.executeQuery(null, sparql);
      setQueryResult(res);
      setManualFlywheelStage('reason');
      setManualFlywheelBlocked(false);
    } catch (err) {
      setQueryError(err instanceof Error ? err.message : String(err));
    } finally {
      setQueryLoading(false);
    }
  }, []);

  // ── Shared Single-Flight Action Lock (protects right-drawer buttons, .tour-cta, and autoDemo) ──
  const runSingleFlight = useCallback(
    async <T,>(
      fn: () => Promise<T>,
      options?: { rethrow?: boolean },
    ): Promise<T | null> => {
      if (actionLockRef.current) return null;
      actionLockRef.current = true;
      setBusy(true);
      setToast(null);
      try {
        return await fn();
      } catch (err) {
        setToast(`操作失败：${err instanceof Error ? err.message : String(err)}`);
        if (options?.rethrow) throw err;
        return null;
      } finally {
        actionLockRef.current = false;
        setBusy(false);
      }
    },
    [],
  );

  // ── Canonical Locked Business Action Executors (shared by UI buttons + Tour CTA + autoDemo) ──
  const executeRecklessCloseAction = useCallback(
    async (rethrow = false): Promise<VkgTourStepRuntimePatch> => {
      const patch = await runSingleFlight(
        async (): Promise<VkgTourStepRuntimePatch> => {
          const res = await api.closeValves(['V-TRUNK-111', 'V-TRUNK-112'], 'CLOSED');
          setLastAction(res);
          setManualFlywheelStage('guard');
          setManualFlywheelBlocked(!res.accepted);

          const sidePromise = refreshSideChannels();
          await syncAuthoritativeSnapshot();
          await sidePromise;

          setToast(
            res.accepted
              ? '阀门操作已提交。'
              : `安全红线拦截：检测到 ${res.shacl_report.violations.length} 条医院/消防栓失压违例，事务已严格回滚！`,
          );

          const hosp =
            res.critical_facilities.find((f) => f.facility_id === 'FAC-HOSP-01') ??
            res.critical_facilities[0];
          const hospP = hosp ? hosp.simulated_pressure_m.toFixed(2) : '0.66';

          if (!res.accepted) {
            return {
              agentBanner: {
                status: 'blocked',
                text: `红线硬拦截：粗暴关总阀将致三甲医院水压跌至 ${hospP} mH₂O（< 15m 红线），事务已严格回滚零改库！`,
              },
              metrics: [
                { label: '医院预演水压', value: `${hospP} mH₂O (<15m)`, tone: 'danger' },
                {
                  label: '命中红线违例',
                  value: `${res.shacl_report.violations.length} 条`,
                  tone: 'danger',
                },
                { label: '生产库修改', value: '0 行（严格回滚）', tone: 'ok' },
              ],
            };
          }
          return {
            agentBanner: {
              status: 'executed',
              text: `阀门操作已校验提交（${res.op_id ?? '已生效'}）。`,
            },
            metrics: [
              { label: '医院水压', value: `${hospP} mH₂O`, tone: 'ok' },
              { label: '违规条数', value: '0 条', tone: 'ok' },
            ],
          };
        },
        { rethrow },
      );
      return patch ?? {};
    },
    [refreshSideChannels, runSingleFlight, syncAuthoritativeSnapshot],
  );

  const executeSafeBundleAction = useCallback(
    async (rethrow = false): Promise<VkgTourStepRuntimePatch> => {
      const patch = await runSingleFlight(
        async (): Promise<VkgTourStepRuntimePatch> => {
          const res = await api.emergencyBundle({
            valve_ids: ['V-ISO-21A', 'V-ISO-21B'],
            valve_target_status: 'CLOSED',
            pump_id: 'PUMP-9',
            pump_speed_multiplier: 1.15,
            crew_id: 'CREW-01',
            work_order_summary: '精准隔离 P-21 爆管段 + 主泵 1.15x 保压 + 派最近车队 CREW-01',
          });
          setLastAction(res);
          if (res.accepted) {
            setManualFlywheelStage('act');
            setManualFlywheelBlocked(false);
          } else {
            setManualFlywheelStage('guard');
            setManualFlywheelBlocked(true);
          }

          // Immediately sync authoritative 3D snapshot (pipes, ripples, valves, hospital pins) decoupled from side channels
          const sidePromise = refreshSideChannels();
          const snap = await syncAuthoritativeSnapshot();
          await sidePromise;

          setToast(
            res.accepted
              ? `合规方案已生效 (${res.op_id})！漏损归零，医院与消防栓保压恢复正常。`
              : `操作被安全红线拦截：${res.shacl_report.violations[0]?.message ?? ''}`,
          );

          const minCritP =
            snap?.kpis.min_critical_pressure_m ?? res.simulated_min_junction_pressure_m;
          const leakLps = snap?.kpis.total_leak_flow_lps ?? res.simulated_leak_flow_lps;

          if (res.accepted) {
            return {
              agentBanner: {
                status: 'executed',
                text: `精准闭环已生效 (${res.op_id ?? 'OK'})：P-21 漏损归零，三甲医院水压实时复压至 ${minCritP.toFixed(1)} mH₂O！`,
              },
              metrics: [
                { label: '实时漏损', value: `${leakLps.toFixed(1)} L/s`, tone: 'ok' },
                { label: '医院最低保压', value: `${minCritP.toFixed(1)} mH₂O`, tone: 'ok' },
                { label: '抢修车队', value: 'CREW-01 已派发', tone: 'ok' },
              ],
            };
          }
          return {
            agentBanner: {
              status: 'blocked',
              text: `安全红线拦截：${res.shacl_report.violations[0]?.message ?? '校验未通过'}`,
            },
            metrics: [
              {
                label: '违规条数',
                value: `${res.shacl_report.violations.length} 条`,
                tone: 'danger',
              },
            ],
          };
        },
        { rethrow },
      );
      return patch ?? {};
    },
    [refreshSideChannels, runSingleFlight, syncAuthoritativeSnapshot],
  );

  const executeRollbackOpAction = useCallback(
    async (explicitOpId?: string, rethrow = false): Promise<VkgTourStepRuntimePatch> => {
      const patch = await runSingleFlight(
        async (): Promise<VkgTourStepRuntimePatch> => {
          let targetOpId = explicitOpId;
          if (!targetOpId) {
            const latestAudit =
              auditRef.current ?? (await refreshSideChannels()).audit;
            targetOpId = latestAudit?.operations.find((op) => op.reversible)?.op_id;
            if (!targetOpId) {
              const refreshed = await refreshSideChannels();
              targetOpId = refreshed.audit?.operations.find((op) => op.reversible)?.op_id;
            }
          }

          if (!targetOpId) {
            const snap = await syncAuthoritativeSnapshot();
            setToast('当前暂无可撤回的处置记录（可先执行安全闭环方案后再体验撤回）。');
            return {
              agentBanner: {
                status: 'info',
                text: '当前尚无可撤回的处置记录：审计链完整，可返回上一步执行精准隔离后再体验一键撤回',
              },
              metrics: [
                {
                  label: '审计链状态',
                  value: snap?.kpis.prov_chain_valid
                    ? `完整 (${snap.kpis.prov_chain_length} 条)`
                    : '已校验',
                  tone: 'ok',
                },
              ],
            };
          }

          const wasAct = manualStageRef.current === 'act';
          await api.rollbackOp(targetOpId);
          setLastAction(null);
          setManualFlywheelStage('evolve');
          setManualFlywheelBlocked(false);
          if (wasAct && !tourStateRef.current.active) {
            tourCtrlRef.current?.markLoopCompleted();
          }

          // Immediately sync authoritative 3D snapshot (restoring burst pipe, open valves, idle crew)
          const sidePromise = refreshSideChannels();
          const snap = await syncAuthoritativeSnapshot();
          const { audit: nextAudit } = await sidePromise;

          setToast(`已完成行版本校验并一键撤回 ${targetOpId}，管网工况已无损恢复，撤回留痕已入链。`);

          const chainLen = nextAudit?.chain.length ?? snap?.kpis.prov_chain_length ?? 0;
          const leakLps = snap?.kpis.total_leak_flow_lps ?? 0;

          return {
            agentBanner: {
              status: 'evolved',
              text: `一键撤回成功 (${targetOpId})：行版本校验通过，3D 管网已无损还原并写入防篡改撤回留痕！`,
            },
            metrics: [
              { label: '撤回对象', value: targetOpId, tone: 'ok' },
              { label: 'SHA-256 审计链', value: `完整 (${chainLen} 条)`, tone: 'ok' },
              {
                label: '还原后漏损',
                value: `${leakLps.toFixed(1)} L/s`,
                tone: leakLps > 0 ? 'warn' : 'ok',
              },
            ],
          };
        },
        { rethrow },
      );
      return patch ?? {};
    },
    [refreshSideChannels, runSingleFlight, syncAuthoritativeSnapshot],
  );

  const executeApplyV11Action = useCallback(
    async (rethrow = false): Promise<VkgTourStepRuntimePatch> => {
      const patch = await runSingleFlight(
        async (): Promise<VkgTourStepRuntimePatch> => {
          setSwitchingText('原业务库继续服务，查询层正在切换至 v1.1…');
          const t0 = performance.now();
          try {
            // Ensure candidate v1.1 is provisioned, discovered, and approved before hot-swap
            if (evolutionRef.current?.semantic_state.approved_version !== 'v1.1') {
              await api.evolutionProvision();
              await api.evolutionDiscover();
              await api.evolutionValidateApprove();
            }
            await api.evolutionApply('v1.1');
            const elapsedSec = (performance.now() - t0) / 1000;
            setLastSwitchSeconds(elapsedSec);

            // Immediately sync authoritative 3D snapshot so 6 purple stormwater drains & hydro source pillar appear now!
            const sidePromise = refreshSideChannels();
            const snap = await syncAuthoritativeSnapshot();
            await sidePromise;

            setManualFlywheelStage('evolve');
            setManualFlywheelBlocked(false);
            if (!tourStateRef.current.active) tourCtrlRef.current?.markLoopCompleted();

            const drainCount = snap?.drains.length ?? snap?.kpis.stormwater_drain_count ?? 6;
            const switchDurationLabel =
              elapsedSec < 1
                ? `${Math.max(1, Math.round(elapsedSec * 1000))} ms`
                : `${elapsedSec.toFixed(1)} 秒`;
            setEvolMsg(
              `步骤 4 完成：v1.1 已热切上线（本次实测 ${switchDurationLabel}），3D 舞台已长出 ${drainCount} 座蓝紫色暴雨排水井与新数据源柱体！`,
            );
            setToast(
              `本体已热切至 v1.1（实测 ${switchDurationLabel}），${drainCount} 座暴雨排水井空间节点已在 3D 舞台显现。`,
            );

            try {
              await runPresetQuery('stormwater_v11_coupled');
            } catch {
              // Query preview is secondary; v1.1 hot-swap and 3D drains are already live
            }

            return {
              measuredMs: Math.round(elapsedSec * 1000),
              agentBanner: {
                status: 'evolved',
                text: `v1.1 热切生效（实测 ${switchDurationLabel}）：3D 舞台已浮现 ${drainCount} 座暴雨排水井与 hydro 新数据源！`,
              },
              metrics: [
                { label: '当前本体版本', value: snap?.semantic_version ?? 'v1.1', tone: 'ok' },
                { label: '3D 排水井显现', value: `${drainCount} 座`, tone: 'ok' },
                { label: '实测热切耗时', value: switchDurationLabel, tone: 'ok' },
              ],
            };
          } finally {
            setSwitchingText(null);
          }
        },
        { rethrow },
      );
      return patch ?? {};
    },
    [refreshSideChannels, runPresetQuery, runSingleFlight, syncAuthoritativeSnapshot],
  );

  // Refs for Tour controller setup without tearing down on render
  const syncSnapshotRef = useRef(syncAuthoritativeSnapshot);
  const refreshAllRef = useRef(refreshAll);
  const refreshSideChannelsRef = useRef(refreshSideChannels);
  const reconcileRef = useRef(reconcileAuthoritativeState);
  const applySnapshotRef = useRef(applyAuthoritativeSnapshot);
  const runPresetQueryRef = useRef(runPresetQuery);
  const execRecklessRef = useRef(executeRecklessCloseAction);
  const execSafeBundleRef = useRef(executeSafeBundleAction);
  const execRollbackRef = useRef(executeRollbackOpAction);
  const execApplyV11Ref = useRef(executeApplyV11Action);

  syncSnapshotRef.current = syncAuthoritativeSnapshot;
  refreshAllRef.current = refreshAll;
  refreshSideChannelsRef.current = refreshSideChannels;
  reconcileRef.current = reconcileAuthoritativeState;
  applySnapshotRef.current = applyAuthoritativeSnapshot;
  runPresetQueryRef.current = runPresetQuery;
  execRecklessRef.current = executeRecklessCloseAction;
  execSafeBundleRef.current = executeSafeBundleAction;
  execRollbackRef.current = executeRollbackOpAction;
  execApplyV11Ref.current = executeApplyV11Action;

  useEffect(() => api.onInitProgress(setRuntimeProgress), []);

  useEffect(() => {
    void (async () => {
      await refreshAll();
      try {
        await runPresetQuery('leak_affected_facilities');
      } catch {
        // ignore initial query error if DB is resetting
      }
    })();
  }, [refreshAll, runPresetQuery]);

  // Keep engine insets synced whenever right drawer opens/closes outside active tour
  useEffect(() => {
    if (!sceneCtrl || tourState.active) return;
    sceneCtrl.setInsets({ right: drawerOpen ? 410 : 24, top: 64, bottom: 24 });
  }, [sceneCtrl, drawerOpen, tourState.active]);

  // Mount multi-scenario async race-safe VKG Tour controller once 3D stage is ready
  useEffect(() => {
    if (!sceneCtrl) {
      setTourCtrl(null);
      return;
    }

    const scenarios = buildWaterTourScenarios({
      getSnapshot: () => snapshotRef.current,
      isV11Approved: () => evolutionRef.current?.semantic_state.approved_version === 'v1.1',
      setViewNoFly: (nextView) => {
        sceneCtrlRef.current?.setView(nextView, { flyCamera: false });
        setViewMode(nextView);
      },
      setInsets: (insets) => {
        sceneCtrlRef.current?.setInsets(insets);
      },
      tourCamera: (step) => {
        sceneCtrlRef.current?.tour(step);
      },
      setDrawerState: (open, tab) => {
        setDrawerOpen(open);
        if (tab) setActiveTab(tab);
      },
      clearInspector: () => {
        setSelectedEntity(null);
        setVkgInfo(null);
      },
      demoReset: async (targetVersion, signal) => {
        const res = await api.demoReset(targetVersion, signal);
        if (!signal.aborted) {
          applySnapshotRef.current(res.snapshot, ++snapshotSeqRef.current);
          setLastAction(null);
          void refreshSideChannelsRef.current(signal);
        }
        return res;
      },
      injectBurst: async (signal) => {
        const res = await api.injectBurst('P-21', 0.04, signal);
        if (!signal.aborted) setLastAction(null);
        return res;
      },
      syncSnapshot: (signal) => syncSnapshotRef.current(signal),
      refreshAll: (signal, opts) => refreshAllRef.current(signal, opts),
      executePresetQuery: (queryId, signal) => runPresetQueryRef.current(queryId, signal),
      prepareV11Candidate: async (signal) => {
        const prov = await api.evolutionProvision(signal);
        if (signal.aborted) {
          return { rowsSeeded: 6, discoveredColumns: 12, validatedPassed: false };
        }
        const disc = await api.evolutionDiscover(signal);
        if (signal.aborted) {
          return { rowsSeeded: prov.rows_seeded ?? 6, discoveredColumns: 12, validatedPassed: false };
        }
        const val = await api.evolutionValidateApprove(signal);
        if (!signal.aborted) {
          await refreshAllRef.current(signal, { awaitSideChannels: true });
        }
        return {
          rowsSeeded: prov.rows_seeded ?? 6,
          discoveredColumns: Array.isArray(disc.discovered_columns)
            ? disc.discovered_columns.length
            : 12,
          validatedPassed: Boolean(val.passed),
        };
      },
      runRecklessCloseAction: () => execRecklessRef.current(true),
      runSafeBundleAction: () => execSafeBundleRef.current(true),
      runRollbackLatestAction: () => execRollbackRef.current(undefined, true),
      runApplyV11Action: () => execApplyV11Ref.current(true),
    });

    const ctrl = createTourController({
      storageKey: WATER_TOUR_STORAGE_KEY,
      scenarios,
      initialScenarioId: 'water-flywheel-loop',
      initialAutoDemo: false,
      isExternalActionBusy: () => actionLockRef.current,
      reducedMotion,
      onChange: (nextState) => setTourState(nextState),
      onStep: () => {
        // Reconcile 3D authoritative snapshot when switching steps if not freshly synced
        if (Date.now() - lastSnapshotSyncedAtRef.current > 400) {
          void reconcileRef.current();
        }
      },
      onExit: (reason) => {
        if (reason === 'dispose') return;
        const sc = sceneCtrlRef.current;
        sc?.tour(null);
        const saved = preTourRef.current;
        preTourRef.current = null;
        if (saved) {
          const targetInsets = { right: saved.drawerOpen ? 410 : 24, top: 64, bottom: 24 };
          sc?.setInsets(targetInsets);
          setDrawerOpen(saved.drawerOpen);
          setActiveTab(saved.activeTab);
          sc?.setView(saved.viewMode, { flyCamera: false });
          setViewMode(saved.viewMode);
          sc?.resetView();
        }
        // Always reconcile authoritative snapshot & side channels on Esc / skip / complete
        void reconcileRef.current();
      },
    });

    setTourCtrl(ctrl);
    setTourState(ctrl.getState());

    return () => {
      ctrl.dispose();
      setTourCtrl(null);
    };
  }, [sceneCtrl, reducedMotion]);

  // Launch first-visit guided tour only after browser WASM runtime is ready (avoids racing cold-start init)
  const tourAutoStartedRef = useRef(false);
  useEffect(() => {
    if (!tourCtrl || !runtimeProgress.ready || tourAutoStartedRef.current) return;
    tourAutoStartedRef.current = true;
    if (!tourCtrl.isSeen()) {
      preTourRef.current = {
        viewMode: viewModeRef.current,
        drawerOpen: drawerOpenRef.current,
        activeTab: activeTabRef.current,
      };
      tourCtrl.start(0);
    }
  }, [tourCtrl, runtimeProgress.ready]);

  const handleStartTour = () => {
    if (!tourCtrl) return;
    if (!tourState.active) {
      preTourRef.current = {
        viewMode,
        drawerOpen,
        activeTab,
      };
    }
    tourCtrl.switchScenario('water-flywheel-loop', 0);
  };

  const handleSelectFlywheelStage = (stage: VkgFlywheelStage) => {
    if (tourCtrl && tourState.active) {
      tourCtrl.switchScenario('water-flywheel-loop', FLYWHEEL_TO_SCENARIO1_STEP[stage]);
      return;
    }
    setManualFlywheelStage(stage);
    setManualFlywheelBlocked(false);
    setDrawerOpen(true);
    setActiveTab(FLYWHEEL_TO_TAB[stage]);
    if (stage === 'reason') {
      setViewMode('layers');
    } else if (stage === 'sense' || stage === 'guard' || stage === 'act') {
      setViewMode('physical');
    }
  };

  const handleToggleDrawer = () => {
    const next = !drawerOpen;
    setDrawerOpen(next);
    if (sceneCtrl && !tourState.active) {
      sceneCtrl.setInsets({ right: next ? 410 : 24, top: 64, bottom: 24 });
      sceneCtrl.resetView();
    }
  };

  // Delegate right-drawer clicks through Tour controller when on the matching guided step
  // so card CTA, right-drawer button, and autoDemo all share the exact same single-flight lock & step state
  const shouldDelegateToTour = (targetSelector: string): boolean => {
    const st = tourStateRef.current;
    return Boolean(
      tourCtrlRef.current &&
        st.active &&
        st.status === 'ready' &&
        st.step?.targetSelector === targetSelector &&
        st.actionState !== 'done' &&
        st.actionState !== 'running',
    );
  };

  const handleDemoReset = () =>
    void runSingleFlight(async () => {
      const currentVer = snapshotRef.current?.semantic_version ?? 'v1.0';
      if (currentVer !== 'v1.0') {
        setSwitchingText('原业务库继续服务，查询层正在切回 v1.0…');
      }
      const t0 = performance.now();
      try {
        const res = await api.demoReset('v1.0');
        const elapsedSec = (performance.now() - t0) / 1000;
        if (res.switched_version) setLastSwitchSeconds(elapsedSec);
        setLastAction(null);
        setSelectedEntity(null);
        setManualFlywheelStage(null);
        setManualFlywheelBlocked(false);
        // Apply authoritative reset snapshot directly to 3D stage immediately
        applyAuthoritativeSnapshot(res.snapshot, ++snapshotSeqRef.current);
        void refreshSideChannels();
        setToast(
          `演练已复位至 v1.0 基准工况（完整保留 ${res.audit_chain.length} 条防篡改操作追溯，耗时 ${elapsedSec.toFixed(1)}s）。`,
        );
      } finally {
        setSwitchingText(null);
      }
    });

  const handleInjectBurst = () =>
    void runSingleFlight(async () => {
      await api.injectBurst('P-21', 0.04);
      setLastAction(null);
      setManualFlywheelStage('sense');
      setManualFlywheelBlocked(false);
      const sidePromise = refreshSideChannels();
      await syncAuthoritativeSnapshot();
      void sidePromise;
      try {
        await runPresetQuery('leak_affected_facilities');
      } catch {
        // 3D burst snapshot is already live even if Ontop query transiently fails
      }
      setToast('已注入中环主干 P-21 爆管险情（3D 水力与爆管涟漪已实时同步）。');
    });

  const handleRecklessClose = () => {
    if (shouldDelegateToTour('[data-tour-target="action-reckless-close"]')) {
      void tourCtrlRef.current?.triggerStepAction();
      return;
    }
    void executeRecklessCloseAction(false);
  };

  const handleSafeBundle = () => {
    if (shouldDelegateToTour('[data-tour-target="action-safe-bundle"]')) {
      void tourCtrlRef.current?.triggerStepAction();
      return;
    }
    void executeSafeBundleAction(false);
  };

  const handleCustomValves = (valveIds: string[], status: 'CLOSED' | 'OPEN') =>
    void runSingleFlight(async () => {
      const res = await api.closeValves(valveIds, status);
      setLastAction(res);
      setManualFlywheelStage(res.accepted ? 'act' : 'guard');
      setManualFlywheelBlocked(!res.accepted);
      const sidePromise = refreshSideChannels();
      await syncAuthoritativeSnapshot();
      void sidePromise;
    });

  const handleCustomPump = (speed: number) =>
    void runSingleFlight(async () => {
      const res = await api.adjustPump('PUMP-9', speed);
      setLastAction(res);
      setManualFlywheelStage(res.accepted ? 'act' : 'guard');
      setManualFlywheelBlocked(!res.accepted);
      const sidePromise = refreshSideChannels();
      await syncAuthoritativeSnapshot();
      void sidePromise;
    });

  const handleCustomCrew = (crewId: string) =>
    void runSingleFlight(async () => {
      const res = await api.dispatchCrew(crewId, `应急派单抢修 (${crewId})`);
      setLastAction(res);
      setManualFlywheelStage(res.accepted ? 'act' : 'guard');
      setManualFlywheelBlocked(!res.accepted);
      const sidePromise = refreshSideChannels();
      await syncAuthoritativeSnapshot();
      void sidePromise;
    });

  const handleRollbackOp = (opId: string) => {
    if (shouldDelegateToTour('[data-tour-target="action-rollback-latest"]')) {
      void tourCtrlRef.current?.triggerStepAction(() => executeRollbackOpAction(opId, true));
      return;
    }
    void executeRollbackOpAction(opId, false);
  };

  const handleProvision = () =>
    void runSingleFlight(async () => {
      await api.evolutionProvision();
      await refreshAll(undefined, { awaitSideChannels: true });
      setEvolMsg('步骤 1 完成：已写入 6 座暴雨内涝排水井监测点（含 2 座超 120cm 高液位告警井）。');
    });

  const handleDiscover = () =>
    void runSingleFlight(async () => {
      await api.evolutionDiscover();
      await refreshAll(undefined, { awaitSideChannels: true });
      setEvolMsg('步骤 2 完成：已自动识别新表空间结构并生成 v1.1 扩展方案（可在下方展开技术 Diff）。');
    });

  const handleValidateApprove = () =>
    void runSingleFlight(async () => {
      const rep = await api.evolutionValidateApprove();
      await refreshAll(undefined, { awaitSideChannels: true });
      setEvolMsg(
        rep.passed
          ? '步骤 3 完成：语义一致性与 120cm 内涝红线校验全部通过，已批准绑定 v1.1。'
          : '校验未通过，请展开下方技术证据排查。',
      );
    });

  const handleApplyV11 = () => {
    if (shouldDelegateToTour('[data-tour-target="action-apply-v11"]')) {
      void tourCtrlRef.current?.triggerStepAction();
      return;
    }
    void executeApplyV11Action(false);
  };

  const handleRollbackV10 = () =>
    void runSingleFlight(async () => {
      setSwitchingText('原业务库继续服务，查询层正在切回 v1.0…');
      const t0 = performance.now();
      try {
        await api.evolutionRollback('v1.0');
        const elapsedSec = (performance.now() - t0) / 1000;
        setLastSwitchSeconds(elapsedSec);
        const sidePromise = refreshSideChannels();
        await syncAuthoritativeSnapshot();
        await sidePromise;
        setEvolMsg(
          `已无损切回 v1.0（本次实测 ${elapsedSec < 1 ? `${Math.max(1, Math.round(elapsedSec * 1000))} ms` : `${elapsedSec.toFixed(1)} 秒`}）。`,
        );
        try {
          await runPresetQuery('leak_affected_facilities');
        } catch {
          // 3D v1.0 state is already refreshed
        }
      } finally {
        setSwitchingText(null);
      }
    });

  const kpis = snapshot?.kpis;
  const activeVersion = snapshot?.semantic_version ?? 'v1.0';
  const isGuidedTourStep = Boolean(
    tourState.active && (tourState.step?.targetSelector || tourState.step?.autoAction),
  );
  const isAutoTouring =
    tourState.active && !isGuidedTourStep && (tourState.step?.duration ?? 0) > 0;
  const flywheelStage = tourState.active ? tourState.flywheelStage : manualFlywheelStage;
  const flywheelBlocked = tourState.active
    ? tourState.runtimeBanner?.status === 'blocked'
    : manualFlywheelBlocked;
  const guideSyncKey = `${drawerOpen}:${activeTab}:${audit?.operations.length ?? 0}:${evolution?.semantic_state.active_version ?? ''}:${evolution?.semantic_state.approved_version ?? ''}:${kpis?.total_leak_flow_lps ?? ''}`;

  return (
    <div className="app-shell vkg-xp water-stage-xp" data-view={viewMode}>
      {/* Compact Executive Single-Line Topbar */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">W</div>
          <h1>城市供水生命线 · 动态本体 AI 应急台</h1>
        </div>

        <div className="kpi-strip">
          <div className={`kpi-pill ${kpis && !kpis.critical_compliant ? 'is-danger' : 'is-ok'}`}>
            <span>医院供水保压</span>
            <strong>{kpis ? `${kpis.min_critical_pressure_m.toFixed(1)} mH₂O` : '—'}</strong>
          </div>
          <div className={`kpi-pill ${kpis && kpis.total_leak_flow_lps > 0 ? 'is-danger' : 'is-ok'}`}>
            <span>当前漏损量</span>
            <strong>{kpis ? `${kpis.total_leak_flow_lps.toFixed(1)} L/s` : '—'}</strong>
          </div>
          <div className={`kpi-pill ${activeVersion === 'v1.1' ? 'is-storm' : ''}`}>
            <span>本体版本</span>
            <strong>{activeVersion}</strong>
          </div>
        </div>

        <div className="topbar-controls">
          <button
            type="button"
            className={`btn btn-sm tour-button ${tourState.active ? 'is-active' : ''}`}
            onClick={handleStartTour}
          >
            ✦ 导览剧本 (4)
          </button>

          <div className="segmented segmented-compact" role="group" aria-label="视图切换">
            <button
              type="button"
              className={viewMode === 'physical' ? 'is-active' : ''}
              onClick={() => setViewMode('physical')}
            >
              3D 管网
            </button>
            <button
              type="button"
              className={viewMode === 'layers' ? 'is-active' : ''}
              onClick={() => setViewMode('layers')}
            >
              架构分层
            </button>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={handleDemoReset}
            title="复位业务工况至 v1.0 基准，完整保留操作追溯与审计链"
          >
            ↺ 复位演练
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            title="切换昼夜主题"
          >
            {theme === 'dark' ? '☀ 浅色' : '☾ 深色'}
          </button>

          <button
            type="button"
            className={`btn btn-sm ${drawerOpen ? 'is-active-drawer' : ''}`}
            onClick={handleToggleDrawer}
          >
            {drawerOpen ? '收起工作台 ⟩' : '⟨ 展开工作台'}
          </button>
        </div>
      </header>

      {toast && (
        <div className="toast-banner" role="status">
          <span>{toast}</span>
          <button type="button" className="icon-close" onClick={() => setToast(null)}>
            ✕
          </button>
        </div>
      )}

      {/* Non-blocking cold-start progress indicator for PostGIS 3.7 WASM + EPANET 2.2 WASM */}
      {IS_STATIC_MODE && !runtimeProgress.ready && (
        <div
          className={`runtime-boot-banner ${runtimeProgress.error ? 'is-error' : ''}`}
          role="status"
          aria-live="polite"
          data-testid="runtime-boot-banner"
        >
          <div className="runtime-boot-head">
            <span className="runtime-boot-dot" aria-hidden="true" />
            <strong>{runtimeProgress.label}</strong>
            <span className="mono-faint">{runtimeProgress.percent}%</span>
          </div>
          <p className="runtime-boot-detail">{runtimeProgress.detail}</p>
          <div className="runtime-boot-track" aria-hidden="true">
            <div
              className="runtime-boot-fill"
              style={{ width: `${Math.max(8, runtimeProgress.percent)}%` }}
            />
          </div>
        </div>
      )}

      {/* Full-Viewport 3D Urban Water Stage + 5-Ring Data Flywheel + 4-Scenario Tour + Single Right Drawer */}
      <WaterStage3D
        snapshot={snapshot}
        activeQuery={queryResult}
        theme={theme}
        viewMode={viewMode}
        selected={selectedEntity}
        onSelect={setSelectedEntity}
        vkgInfo={vkgInfo}
        onVkgInfoChange={setVkgInfo}
        drawerOpen={drawerOpen}
        tourCtrl={tourCtrl}
        tourState={tourState}
        isAutoTouring={isAutoTouring}
        reducedMotion={reducedMotion}
        guideSyncKey={guideSyncKey}
        flywheelStage={flywheelStage}
        flywheelLoops={tourState.completedLoops}
        flywheelBlocked={flywheelBlocked}
        onSelectFlywheelStage={handleSelectFlywheelStage}
        onControllerReady={setSceneCtrl}
        onQuickCloseValve={(vid) => {
          setDrawerOpen(true);
          setActiveTab('kinetic');
          void handleCustomValves([vid], 'CLOSED');
        }}
        busy={busy}
        rightDrawer={
          <aside
            className={`workbench-drawer ${drawerOpen ? 'is-open' : 'is-collapsed'}`}
            data-tour-hide={isAutoTouring ? '' : undefined}
            aria-label="供水应急工作台抽屉"
          >
            <div className="drawer-header">
              <div className="drawer-tabs" role="tablist">
                {DRAWER_TABS.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.key}
                    className={`drawer-tab ${activeTab === tab.key ? 'is-active' : ''}`}
                    onClick={() => setActiveTab(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="icon-close"
                title="收起工作台"
                onClick={handleToggleDrawer}
              >
                ✕
              </button>
            </div>

            {IS_STATIC_MODE && (
              <div
                className="runtime-status-strip"
                data-testid="runtime-status-strip"
                title="预编译改写 + 本地 PostGIS (PGlite WASM) 实时空间查询 · EPANET 2.2 WASM 实时水力仿真 · 本地可校验审计（SHA-256 PROV-O）"
              >
                <span className="runtime-pill is-wasm">本地 PostGIS (PGlite WASM)</span>
                <span className="runtime-pill">EPANET 2.2 WASM 实时水力仿真</span>
                <span className="runtime-pill is-audit">本地可校验审计 (SHA-256 PROV-O)</span>
              </div>
            )}

            <div className="drawer-body">
              {activeTab === 'query' && (
                <QueryPanel
                  presets={presets}
                  activeVersion={activeVersion}
                  queryModeLabel={queryModeLabel}
                  isStaticMode={IS_STATIC_MODE}
                  supportsCustomSparql={api.supportsCustomSparql}
                  result={queryResult}
                  loading={queryLoading}
                  error={queryError}
                  onRunPreset={(qid) => void runPresetQuery(qid)}
                  onRunCustom={runCustomQuery}
                />
              )}

              {activeTab === 'kinetic' && (
                <KineticPanel
                  snapshot={snapshot}
                  lastAction={lastAction}
                  busy={busy}
                  isStaticMode={IS_STATIC_MODE}
                  onInjectBurst={handleInjectBurst}
                  onResetBaseline={handleDemoReset}
                  onRunRecklessClose={handleRecklessClose}
                  onRunSafeBundle={handleSafeBundle}
                  onRunCustomValves={handleCustomValves}
                  onRunCustomPump={handleCustomPump}
                  onRunCustomCrew={handleCustomCrew}
                />
              )}

              {activeTab === 'audit' && (
                <AuditDrawer
                  audit={audit}
                  busy={busy}
                  isStaticMode={IS_STATIC_MODE}
                  onRefresh={() => void refreshAll(undefined, { awaitSideChannels: true })}
                  onRollback={handleRollbackOp}
                />
              )}

              {activeTab === 'evolution' && (
                <EvolutionPanel
                  evolution={evolution}
                  busy={busy}
                  isStaticMode={IS_STATIC_MODE}
                  statusMsg={evolMsg}
                  switchingText={switchingText}
                  lastSwitchSeconds={lastSwitchSeconds}
                  onProvision={handleProvision}
                  onDiscover={handleDiscover}
                  onValidateApprove={handleValidateApprove}
                  onApplyV11={handleApplyV11}
                  onRollbackV10={handleRollbackV10}
                  onJumpToV11Query={() => {
                    setActiveTab('query');
                    setViewMode('layers');
                    void runPresetQuery('stormwater_v11_coupled');
                  }}
                />
              )}
            </div>
          </aside>
        }
      />
    </div>
  );
};
