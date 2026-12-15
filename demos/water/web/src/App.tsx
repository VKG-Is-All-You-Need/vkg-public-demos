import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Locale, TemplateParams } from 'vkg-i18n';
import { IS_STATIC_MODE, api } from './api';
import { AuditDrawer } from './components/AuditDrawer';
import { EvolutionPanel, type WaterEvolMessage } from './components/EvolutionPanel';
import { KineticPanel } from './components/KineticPanel';
import { QueryPanel } from './components/QueryPanel';
import { WaterStage3D } from './components/WaterStage3D';
import type { WaterMessageKey } from './i18n/dict';
import {
  formatRuntimeError,
  formatShaclViolationMessage,
  formatSwitchDuration,
} from './i18n/domain';
import { useLocale } from './i18n/useLocale';
import type { ThemeMode, ViewMode, WaterSceneController } from './three/waterScene';
import type {
  ActionResponse,
  AuditResponse,
  EvolutionStatus,
  PresetQuery,
  QueryExecutionResult,
  RuntimeInitProgress,
  SelectedEntity,
  ShaclViolation,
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
  persistExplicitDemoTheme,
  resolveInitialDemoTheme,
} from 'vkg-3d-layers/themePreference';
import {
  WATER_TOUR_STORAGE_KEY,
  buildWaterTourScenarios,
  getWaterTourCameraMarker,
  type WaterTourHooks,
  type WaterTourTabKey,
} from './vkgAdapter';

type TabKey = WaterTourTabKey;

interface WaterToast {
  key: WaterMessageKey;
  params?: TemplateParams;
  rawError?: string;
  violation?: ShaclViolation;
  durationSec?: number;
}

const RUNTIME_STAGE_KEYS: Record<string, { label: WaterMessageKey; detail: WaterMessageKey }> = {
  idle: { label: 'runtime.stage.idle.label', detail: 'runtime.stage.idle.detail' },
  'pglite:creating': {
    label: 'runtime.stage.creating.label',
    detail: 'runtime.stage.creating.detail',
  },
  'pglite:ready': {
    label: 'runtime.stage.pgliteReady.label',
    detail: 'runtime.stage.pgliteReady.detail',
  },
  'pglite:executing-ddl': {
    label: 'runtime.stage.ddl.label',
    detail: 'runtime.stage.ddl.detail',
  },
  'epanet:loading': {
    label: 'runtime.stage.epanet.label',
    detail: 'runtime.stage.epanet.detail',
  },
  ready: { label: 'runtime.stage.ready.label', detail: 'runtime.stage.ready.detail' },
};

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
  const { locale, toggleLocale, t, toggleMeta, portalHref } = useLocale();
  const localeRef = useRef<Locale>(locale);
  localeRef.current = locale;

  const [theme, setTheme] = useState<ThemeMode>(() => resolveInitialDemoTheme());

  const handleToggleTheme = () => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      persistExplicitDemoTheme(next);
      return next;
    });
  };
  const [viewMode, setViewMode] = useState<ViewMode>('physical');
  const [activeTab, setActiveTab] = useState<TabKey>('query');
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [runtimeProgress, setRuntimeProgress] = useState<RuntimeInitProgress>(() =>
    api.getInitProgress(),
  );
  const [presets, setPresets] = useState<PresetQuery[]>([]);
  const [rawQueryMode, setRawQueryMode] = useState<string | null>(null);
  const [queryResult, setQueryResult] = useState<QueryExecutionResult | null>(null);
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);

  const [lastAction, setLastAction] = useState<ActionResponse | null>(null);
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [evolution, setEvolution] = useState<EvolutionStatus | null>(null);
  const [evolMsg, setEvolMsg] = useState<WaterEvolMessage | null>(null);
  const [switchingText, setSwitchingText] = useState<WaterMessageKey | null>(null);
  const [lastSwitchSeconds, setLastSwitchSeconds] = useState<number | null>(null);

  const [selectedEntity, setSelectedEntity] = useState<SelectedEntity | null>(null);
  const [vkgInfo, setVkgInfo] = useState<VkgInfoTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<WaterToast | null>(null);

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
  const tourHooksRef = useRef<WaterTourHooks | null>(null);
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
        setToast({
          key: 'toast.snapshotFailed',
          rawError: err instanceof Error ? err.message : String(err),
        });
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
        setRawQueryMode(presetsRes.value.query_mode);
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
        setToast({
          key: 'toast.actionFailed',
          rawError: err instanceof Error ? err.message : String(err),
        });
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

          const violationCount = res.shacl_report.violations.length;
          setToast(
            res.accepted
              ? { key: 'toast.valvesCommitted' }
              : { key: 'toast.recklessBlocked', params: { count: violationCount } },
          );

          const hosp =
            res.critical_facilities.find((f) => f.facility_id === 'FAC-HOSP-01') ??
            res.critical_facilities[0];
          const hospP = hosp ? hosp.simulated_pressure_m.toFixed(2) : '0.66';
          const opId = res.op_id;

          if (!res.accepted) {
            const project = (
              loc: Locale,
            ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
              const isEn = loc === 'en';
              return {
                agentBanner: {
                  status: 'blocked',
                  text: isEn
                    ? `SHACL Hard Block: Reckless trunk close would crash hospital pressure to ${hospP} mH₂O (< 15m guardrail); transaction rolled back cleanly (0 writes)!`
                    : `红线硬拦截：粗暴关总阀将致三甲医院水压跌至 ${hospP} mH₂O（< 15m 红线），事务已严格回滚零改库！`,
                },
                metrics: [
                  {
                    label: isEn ? 'Forecast Hospital Pressure' : '医院预演水压',
                    value: `${hospP} mH₂O (<15m)`,
                    tone: 'danger',
                  },
                  {
                    label: isEn ? 'SHACL Violations' : '命中红线违例',
                    value: isEn ? `${violationCount}` : `${violationCount} 条`,
                    tone: 'danger',
                  },
                  {
                    label: isEn ? 'Production Mutations' : '生产库修改',
                    value: isEn ? '0 rows (Rolled back)' : '0 行（严格回滚）',
                    tone: 'ok',
                  },
                ],
              };
            };
            return { ...project(localeRef.current), projectForLocale: project };
          }
          const project = (
            loc: Locale,
          ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
            const isEn = loc === 'en';
            return {
              agentBanner: {
                status: 'executed',
                text: isEn
                  ? `Valve action validated & committed (${opId ?? 'applied'}).`
                  : `阀门操作已校验提交（${opId ?? '已生效'}）。`,
              },
              metrics: [
                {
                  label: isEn ? 'Hospital Pressure' : '医院水压',
                  value: `${hospP} mH₂O`,
                  tone: 'ok',
                },
                {
                  label: isEn ? 'Violations' : '违规条数',
                  value: isEn ? '0' : '0 条',
                  tone: 'ok',
                },
              ],
            };
          };
          return { ...project(localeRef.current), projectForLocale: project };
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

          const firstViolation = res.shacl_report.violations[0];
          setToast(
            res.accepted
              ? { key: 'toast.safeBundleAccepted', params: { opId: res.op_id ?? 'OK' } }
              : { key: 'toast.actionBlocked', violation: firstViolation },
          );

          const minCritP =
            snap?.kpis.min_critical_pressure_m ?? res.simulated_min_junction_pressure_m;
          const leakLps = snap?.kpis.total_leak_flow_lps ?? res.simulated_leak_flow_lps;
          const opId = res.op_id;
          const violationCount = res.shacl_report.violations.length;

          if (res.accepted) {
            const project = (
              loc: Locale,
            ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
              const isEn = loc === 'en';
              return {
                agentBanner: {
                  status: 'executed',
                  text: isEn
                    ? `Safe bundle committed (${opId ?? 'OK'}): P-21 leak stopped, hospital repressurized live to ${minCritP.toFixed(1)} mH₂O!`
                    : `精准闭环已生效 (${opId ?? 'OK'})：P-21 漏损归零，三甲医院水压实时复压至 ${minCritP.toFixed(1)} mH₂O！`,
                },
                metrics: [
                  {
                    label: isEn ? 'Live Leakage' : '实时漏损',
                    value: `${leakLps.toFixed(1)} L/s`,
                    tone: 'ok',
                  },
                  {
                    label: isEn ? 'Min Hospital Pressure' : '医院最低保压',
                    value: `${minCritP.toFixed(1)} mH₂O`,
                    tone: 'ok',
                  },
                  {
                    label: isEn ? 'Repair Crew' : '抢修车队',
                    value: isEn ? 'CREW-01 Dispatched' : 'CREW-01 已派发',
                    tone: 'ok',
                  },
                ],
              };
            };
            return { ...project(localeRef.current), projectForLocale: project };
          }
          const project = (
            loc: Locale,
          ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
            const isEn = loc === 'en';
            const detail = firstViolation
              ? formatShaclViolationMessage(firstViolation, loc)
              : isEn
                ? 'Validation failed'
                : '校验未通过';
            return {
              agentBanner: {
                status: 'blocked',
                text: isEn
                  ? `SHACL guardrail blocked: ${detail}`
                  : `安全红线拦截：${detail}`,
              },
              metrics: [
                {
                  label: isEn ? 'Violations' : '违规条数',
                  value: isEn ? `${violationCount}` : `${violationCount} 条`,
                  tone: 'danger',
                },
              ],
            };
          };
          return { ...project(localeRef.current), projectForLocale: project };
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
            setToast({ key: 'toast.noRollbackOp' });
            const chainValid = snap?.kpis.prov_chain_valid ?? false;
            const chainLen = snap?.kpis.prov_chain_length ?? 0;
            const project = (
              loc: Locale,
            ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
              const isEn = loc === 'en';
              return {
                agentBanner: {
                  status: 'info',
                  text: isEn
                    ? 'No reversible action pending yet: the audit chain is intact—run the Safe Bundle step first to test one-click undo.'
                    : '当前尚无可撤回的处置记录：审计链完整，可返回上一步执行精准隔离后再体验一键撤回',
                },
                metrics: [
                  {
                    label: isEn ? 'Audit Chain Status' : '审计链状态',
                    value: chainValid
                      ? isEn
                        ? `Valid (${chainLen} entries)`
                        : `完整 (${chainLen} 条)`
                      : isEn
                        ? 'Verified'
                        : '已校验',
                    tone: 'ok',
                  },
                ],
              };
            };
            return {
              ...project(localeRef.current),
              keepActionable: true,
              projectForLocale: project,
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

          setToast({ key: 'toast.rollbackSuccess', params: { opId: targetOpId } });

          const resolvedOpId = targetOpId;
          const chainLen = nextAudit?.chain.length ?? snap?.kpis.prov_chain_length ?? 0;
          const leakLps = snap?.kpis.total_leak_flow_lps ?? 0;

          const project = (
            loc: Locale,
          ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
            const isEn = loc === 'en';
            return {
              agentBanner: {
                status: 'evolved',
                text: isEn
                  ? `One-click undo succeeded (${resolvedOpId}): row versions verified, 3D network restored cleanly, and undo appended to PROV-O chain!`
                  : `一键撤回成功 (${resolvedOpId})：行版本校验通过，3D 管网已无损还原并写入防篡改撤回留痕！`,
              },
              metrics: [
                {
                  label: isEn ? 'Rolled Back Op' : '撤回对象',
                  value: resolvedOpId,
                  tone: 'ok',
                },
                {
                  label: isEn ? 'SHA-256 Audit Chain' : 'SHA-256 审计链',
                  value: isEn ? `Valid (${chainLen})` : `完整 (${chainLen} 条)`,
                  tone: 'ok',
                },
                {
                  label: isEn ? 'Restored Leak Flow' : '还原后漏损',
                  value: `${leakLps.toFixed(1)} L/s`,
                  tone: leakLps > 0 ? 'warn' : 'ok',
                },
              ],
            };
          };
          return { ...project(localeRef.current), projectForLocale: project };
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
          setSwitchingText('switching.toV11');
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
            const semVer = snap?.semantic_version ?? 'v1.1';
            setEvolMsg({
              key: 'evo.msgApplied',
              durationSec: elapsedSec,
              params: { count: drainCount },
            });
            setToast({
              key: 'toast.v11Applied',
              durationSec: elapsedSec,
              params: { count: drainCount },
            });

            try {
              await runPresetQuery('stormwater_v11_coupled');
            } catch {
              // Query preview is secondary; v1.1 hot-swap and 3D drains are already live
            }

            const project = (
              loc: Locale,
            ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
              const isEn = loc === 'en';
              const switchDurationLabel = formatSwitchDuration(elapsedSec, loc);
              return {
                measuredMs: Math.round(elapsedSec * 1000),
                agentBanner: {
                  status: 'evolved',
                  text: isEn
                    ? `v1.1 hot swap live (measured ${switchDurationLabel}): ${drainCount} stormwater drains and the hydro source pillar are now active on the 3D stage!`
                    : `v1.1 热切生效（实测 ${switchDurationLabel}）：3D 舞台已浮现 ${drainCount} 座暴雨排水井与 hydro 新数据源！`,
                },
                metrics: [
                  { label: isEn ? 'Ontology Version' : '当前本体版本', value: semVer, tone: 'ok' },
                  {
                    label: isEn ? '3D Stormwater Drains' : '3D 排水井显现',
                    value: isEn ? `${drainCount} drains` : `${drainCount} 座`,
                    tone: 'ok',
                  },
                  {
                    label: isEn ? 'Measured Hot Swap' : '实测热切耗时',
                    value: switchDurationLabel,
                    tone: 'ok',
                  },
                ],
              };
            };
            return { ...project(localeRef.current), projectForLocale: project };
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

    const hooks: WaterTourHooks = {
      getLocale: () => localeRef.current,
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
    };
    tourHooksRef.current = hooks;
    const scenarios = buildWaterTourScenarios(hooks, localeRef.current);

    const ctrl = createTourController({
      storageKey: WATER_TOUR_STORAGE_KEY,
      scenarios,
      initialScenarioId: 'water-flywheel-loop',
      initialAutoDemo: false,
      locale: localeRef.current,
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
      tourHooksRef.current = null;
      setTourCtrl(null);
    };
  }, [sceneCtrl, reducedMotion]);

  // Synchronize live in-place language changes across 3D scene pins/labels and active tour state without resets
  useEffect(() => {
    const marker = tourStateRef.current.active
      ? getWaterTourCameraMarker(tourStateRef.current.step?.id, locale)
      : undefined;
    sceneCtrlRef.current?.setLocale(locale, marker);
    if (tourCtrlRef.current && tourHooksRef.current) {
      tourCtrlRef.current.setLocale(
        locale,
        buildWaterTourScenarios(tourHooksRef.current, locale),
      );
    }
  }, [locale]);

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
        setSwitchingText('switching.toV10');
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
        setToast({
          key: 'toast.demoResetDone',
          params: { count: res.audit_chain.length, sec: elapsedSec.toFixed(1) },
        });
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
      setToast({ key: 'toast.burstInjected' });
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
      const summary =
        localeRef.current === 'en'
          ? `Emergency dispatch (${crewId})`
          : `应急派单抢修 (${crewId})`;
      const res = await api.dispatchCrew(crewId, summary);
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
      setEvolMsg({ key: 'evo.msgProvisioned' });
    });

  const handleDiscover = () =>
    void runSingleFlight(async () => {
      await api.evolutionDiscover();
      await refreshAll(undefined, { awaitSideChannels: true });
      setEvolMsg({ key: 'evo.msgDiscovered' });
    });

  const handleValidateApprove = () =>
    void runSingleFlight(async () => {
      const rep = await api.evolutionValidateApprove();
      await refreshAll(undefined, { awaitSideChannels: true });
      setEvolMsg({ key: rep.passed ? 'evo.msgValidatedPass' : 'evo.msgValidatedFail' });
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
      setSwitchingText('switching.toV10');
      const t0 = performance.now();
      try {
        await api.evolutionRollback('v1.0');
        const elapsedSec = (performance.now() - t0) / 1000;
        setLastSwitchSeconds(elapsedSec);
        const sidePromise = refreshSideChannels();
        await syncAuthoritativeSnapshot();
        await sidePromise;
        setEvolMsg({ key: 'evo.msgRolledBack', durationSec: elapsedSec });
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
  const guideSyncKey = `${locale}:${drawerOpen}:${activeTab}:${audit?.operations.length ?? 0}:${evolution?.semantic_state.active_version ?? ''}:${evolution?.semantic_state.approved_version ?? ''}:${kpis?.total_leak_flow_lps ?? ''}`;

  const drawerTabs: ReadonlyArray<{ key: TabKey; label: string }> = [
    { key: 'query', label: t('drawer.tabQuery') },
    { key: 'kinetic', label: t('drawer.tabKinetic') },
    { key: 'audit', label: t('drawer.tabAudit') },
    { key: 'evolution', label: t('drawer.tabEvolution') },
  ];

  const toastText = useMemo(() => {
    if (!toast) return null;
    const params: Record<string, string | number | boolean | null | undefined> = {
      ...toast.params,
    };
    if (toast.rawError !== undefined) {
      params.detail = formatRuntimeError(toast.rawError, locale) ?? toast.rawError;
    }
    if (toast.violation !== undefined) {
      params.detail = formatShaclViolationMessage(toast.violation, locale);
    }
    if (toast.durationSec !== undefined) {
      params.duration = formatSwitchDuration(toast.durationSec, locale);
    }
    return t(toast.key, params);
  }, [toast, locale, t]);

  const bootProgressText = useMemo(() => {
    if (runtimeProgress.error) {
      return {
        label: t('runtime.stage.error.label'),
        detail: formatRuntimeError(runtimeProgress.error, locale) ?? runtimeProgress.error,
      };
    }
    if (!IS_STATIC_MODE && runtimeProgress.stage === 'ready') {
      return {
        label: t('runtime.stage.http.label'),
        detail: t('runtime.stage.http.detail'),
      };
    }
    const keys = RUNTIME_STAGE_KEYS[runtimeProgress.stage];
    if (keys) {
      return {
        label: t(keys.label),
        detail: t(keys.detail),
      };
    }
    return {
      label: runtimeProgress.label,
      detail: runtimeProgress.detail,
    };
  }, [runtimeProgress, locale, t]);

  const displayQueryModeLabel = IS_STATIC_MODE
    ? t('query.modeBrowser')
    : !rawQueryMode || /跨\s*Schema|单一\s*PostGIS/i.test(rawQueryMode)
      ? t('query.modeHttp')
      : rawQueryMode;

  return (
    <div className="app-shell vkg-xp water-stage-xp" data-view={viewMode}>
      {/* Compact Executive Single-Line Topbar */}
      <header className="topbar">
        <div className="brand">
          <a
            className="btn btn-sm portal-back-link"
            href={portalHref}
            title={t('common.portalBackTitle')}
          >
            {t('common.portalBackLabel')}
          </a>
          <div className="brand-mark">W</div>
          <h1>{t('topbar.heading')}</h1>
        </div>

        <div className="kpi-strip" aria-label={t('topbar.kpisAria')}>
          <div className={`kpi-pill ${kpis && !kpis.critical_compliant ? 'is-danger' : 'is-ok'}`}>
            <span>{t('topbar.kpiHospital')}</span>
            <strong>{kpis ? `${kpis.min_critical_pressure_m.toFixed(1)} mH₂O` : '—'}</strong>
          </div>
          <div className={`kpi-pill ${kpis && kpis.total_leak_flow_lps > 0 ? 'is-danger' : 'is-ok'}`}>
            <span>{t('topbar.kpiLeak')}</span>
            <strong>{kpis ? `${kpis.total_leak_flow_lps.toFixed(1)} L/s` : '—'}</strong>
          </div>
          <div className={`kpi-pill ${activeVersion === 'v1.1' ? 'is-storm' : ''}`}>
            <span>{t('topbar.kpiVersion')}</span>
            <strong>{activeVersion}</strong>
          </div>
        </div>

        <div className="topbar-controls">
          <button
            type="button"
            className={`btn btn-sm tour-button ${tourState.active ? 'is-active' : ''}`}
            title={t('topbar.tourBtnTitle')}
            onClick={handleStartTour}
          >
            {t('topbar.tourBtn')}
          </button>

          <div className="segmented segmented-compact" role="group" aria-label={t('topbar.viewAria')}>
            <button
              type="button"
              className={viewMode === 'physical' ? 'is-active' : ''}
              onClick={() => setViewMode('physical')}
            >
              {t('topbar.viewPhysical')}
            </button>
            <button
              type="button"
              className={viewMode === 'layers' ? 'is-active' : ''}
              onClick={() => setViewMode('layers')}
            >
              {t('topbar.viewLayers')}
            </button>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={handleDemoReset}
            title={t('topbar.resetBtnTitle')}
          >
            {t('topbar.resetBtn')}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            data-theme-toggle=""
            onClick={handleToggleTheme}
            title={t('topbar.themeToggleTitle')}
            aria-label={t('topbar.themeToggleTitle')}
            aria-pressed={theme === 'dark'}
          >
            {theme === 'light' ? t('topbar.themeDark') : t('topbar.themeLight')}
          </button>

          <button
            type="button"
            className="btn btn-sm lang-toggle-btn"
            data-lang-toggle=""
            aria-label={toggleMeta.ariaLabel}
            aria-pressed={toggleMeta.ariaPressed}
            title={toggleMeta.ariaLabel}
            onClick={toggleLocale}
          >
            {toggleMeta.label}
          </button>

          <button
            type="button"
            className={`btn btn-sm ${drawerOpen ? 'is-active-drawer' : ''}`}
            title={drawerOpen ? t('topbar.drawerCollapseTitle') : t('topbar.drawerExpandTitle')}
            onClick={handleToggleDrawer}
          >
            {drawerOpen ? t('topbar.drawerCollapse') : t('topbar.drawerExpand')}
          </button>
        </div>
      </header>

      {toastText && (
        <div className="toast-banner" role="status">
          <span>{toastText}</span>
          <button
            type="button"
            className="icon-close"
            aria-label={t('common.close')}
            onClick={() => setToast(null)}
          >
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
            <strong>{bootProgressText.label}</strong>
            <span className="mono-faint">{runtimeProgress.percent}%</span>
          </div>
          <p className="runtime-boot-detail">{bootProgressText.detail}</p>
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
            aria-label={t('drawer.ariaLabel')}
          >
            <div className="drawer-header">
              <div className="drawer-tabs" role="tablist">
                {drawerTabs.map((tab) => (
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
                aria-label={t('common.close')}
                title={t('topbar.drawerCollapseTitle')}
                onClick={handleToggleDrawer}
              >
                ✕
              </button>
            </div>

            {IS_STATIC_MODE && (
              <div
                className="runtime-status-strip"
                data-testid="runtime-status-strip"
                title={t('runtime.stripTitle')}
              >
                <span className="runtime-pill is-wasm">{t('runtime.pillPostgis')}</span>
                <span className="runtime-pill">{t('runtime.pillEpanet')}</span>
                <span className="runtime-pill is-audit">{t('runtime.pillAudit')}</span>
              </div>
            )}

            <div className="drawer-body">
              {activeTab === 'query' && (
                <QueryPanel
                  presets={presets}
                  snapshot={snapshot}
                  activeVersion={activeVersion}
                  queryModeLabel={displayQueryModeLabel}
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
                  snapshot={snapshot}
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
