import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Database,
  GitBranch,
  History,
  Layers,
  Loader2,
  Moon,
  Network,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  ShieldCheck,
  Sun,
  Zap,
} from 'lucide-react';
import {
  api,
  getRuntimeMode,
  getRuntimeProgress,
  subscribeRuntimeProgress,
  type RuntimeInitProgress,
} from './api';
import { AuditDrawer } from './components/AuditDrawer';
import { EvolutionPanel } from './components/EvolutionPanel';
import { GridStage3D, type TourBackendBridge } from './components/GridStage3D';
import { KineticActionPanel } from './components/KineticActionPanel';
import { VkgQueryPanel } from './components/VkgQueryPanel';
import type { GridMessageKey, LocalizedMessage } from './i18n/dict';
import { formatRuntimeError } from './i18n/domain';
import { useLocale } from './i18n/useLocale';
import type {
  GridRollbackExecutionResult,
  GridTieSwitchExecutionResult,
  GridTourDrawerTab,
  GridV11ApplyExecutionResult,
} from './vkgAdapter';
import type { VkgFlywheelStage, VkgView } from 'vkg-3d-layers/vkgTypes';
import {
  persistExplicitDemoTheme,
  resolveInitialDemoTheme,
} from 'vkg-3d-layers/themePreference';
import type {
  ActionResult,
  AuditResponse,
  DemoResetResponse,
  EvolutionStatus,
  GridSnapshot,
  PresetQuery,
  ProvRecord,
  SelectedAsset,
  ThemeMode,
  VkgQueryResult,
} from './types';

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function waitTwoAnimationFrames(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      resolve();
      return;
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

function findPrimaryRollbackOp(
  audit: AuditResponse | null,
  snapshot: GridSnapshot | null,
): ProvRecord | null {
  const ops = audit?.operations ?? [];
  if (ops.some((op) => typeof op.can_rollback === 'boolean')) {
    return ops.find((op) => op.can_rollback === true) ?? null;
  }
  let lastResetSeq = 0;
  for (const op of ops) {
    if ((op.status === 'RESET' || op.action_type === 'demo_reset') && op.seq_id > lastResetSeq) {
      lastResetSeq = op.seq_id;
    }
  }
  const curSimRv = snapshot?.sim_state?.row_version ?? null;
  for (const op of ops) {
    if (op.seq_id <= lastResetSeq) continue;
    if (op.status !== 'COMMITTED' || op.rolled_back) continue;
    if (op.action_type === 'dispatch_maintenance_order') {
      const orderId = (op.after_state as { order_id?: string } | undefined)?.order_id;
      const liveWo = orderId
        ? snapshot?.work_orders.find((w) => w.order_id === orderId)
        : undefined;
      if (liveWo && liveWo.status === 'DISPATCHED') return op;
      continue;
    }
    const afterRv = (
      op.after_state as { row_versions?: { sim_state?: number } } | undefined
    )?.row_versions?.sim_state;
    if (curSimRv !== null && afterRv === curSimRv) {
      return op;
    }
  }
  return null;
}

const RUNTIME_STAGE_KEYS: Record<string, GridMessageKey> = {
  idle: 'runtime.idle',
  'pglite:creating': 'runtime.pgliteCreating',
  'pglite:ready': 'runtime.pgliteReady',
  'pglite:executing-ddl': 'runtime.pgliteExecutingDdl',
  'grid:seeding': 'runtime.gridSeeding',
  'pglite:initialized': 'runtime.gridReady',
  'grid:ready': 'runtime.gridReady',
  'http:ready': 'runtime.httpReady',
};

function formatRuntimeProgressLabel(
  progress: RuntimeInitProgress,
  t: (key: GridMessageKey) => string,
): string {
  const key = RUNTIME_STAGE_KEYS[progress.stage];
  return key ? t(key) : progress.label;
}

export function App() {
  const { locale, toggleLocale, t, toggleMeta, portalHref } = useLocale();
  const [theme, setTheme] = useState<ThemeMode>(() => resolveInitialDemoTheme());
  const [view, setView] = useState<VkgView>('physical');
  const [drawerOpen, setDrawerOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1180 : true,
  );
  const [activeTab, setActiveTab] = useState<GridTourDrawerTab>('vkg');
  const [tourStartNonce, setTourStartNonce] = useState(0);
  const [tourActive, setTourActive] = useState(false);
  const tourActiveRef = useRef(false);
  tourActiveRef.current = tourActive;

  const [manualFlywheelStage, setManualFlywheelStage] = useState<VkgFlywheelStage | null>(null);
  const [manualFlywheelBlocked, setManualFlywheelBlocked] = useState(false);
  const [manualLoopNonce, setManualLoopNonce] = useState(0);

  const [health, setHealth] = useState<{
    status: string;
    postgres: boolean;
    ontop: boolean;
    semantic_version: string;
  } | null>(null);
  const [snapshot, setSnapshot] = useState<GridSnapshot | null>(null);
  const snapshotRef = useRef<GridSnapshot | null>(null);
  snapshotRef.current = snapshot;

  const [presets, setPresets] = useState<PresetQuery[]>([]);
  const presetsRef = useRef<PresetQuery[]>([]);
  presetsRef.current = presets;

  const [faultScenarios, setFaultScenarios] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedFault, setSelectedFault] = useState('summer_peak_l6_trip');

  const [sparql, setSparql] = useState('');
  const sparqlRef = useRef('');
  sparqlRef.current = sparql;
  const [vkgResult, setVkgResult] = useState<VkgQueryResult | null>(null);
  const [queryReplayNonce, setQueryReplayNonce] = useState(0);
  const [vkgLoading, setVkgLoading] = useState(false);
  const [vkgError, setVkgError] = useState<string | null>(null);

  const [actionBusy, setActionBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetNotice, setResetNotice] = useState<LocalizedMessage | null>(null);
  const [lastActionResult, setLastActionResult] = useState<ActionResult | null>(null);
  const [guardrailPulse, setGuardrailPulse] = useState<{
    mode: 'pass' | 'reject';
    nonce: number;
  } | null>(null);

  const [auditData, setAuditData] = useState<AuditResponse | null>(null);
  const auditRef = useRef<AuditResponse | null>(null);
  auditRef.current = auditData;
  const [auditError, setAuditError] = useState<string | null>(null);

  const [evolution, setEvolution] = useState<EvolutionStatus | null>(null);
  const evolutionRef = useRef<EvolutionStatus | null>(null);
  evolutionRef.current = evolution;
  const [evoBusy, setEvoBusy] = useState(false);
  const [switchingTarget, setSwitchingTarget] = useState<string | null>(null);
  const [lastSwitchSeconds, setLastSwitchSeconds] = useState<number | null>(null);
  const [evoMessage, setEvoMessage] = useState<LocalizedMessage | null>(null);
  const [evoError, setEvoError] = useState<string | null>(null);

  const [selectedAsset, setSelectedAsset] = useState<SelectedAsset>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const runtimeMode = getRuntimeMode();
  const [runtimeProgress, setRuntimeProgress] = useState(() => getRuntimeProgress());

  useEffect(() => subscribeRuntimeProgress(setRuntimeProgress), []);

  // ── 3D 场景直推句柄 & 导览动作联动触发器 & 共享严格单飞锁 ──
  const sceneSyncRef = useRef<((snap: GridSnapshot) => void) | null>(null);
  const tourActionTriggerRef = useRef<((targetKey: string) => Promise<boolean>) | null>(null);
  const snapshotPublishSeqRef = useRef(0);
  const singleFlightLockRef = useRef(false);
  const inFlightPromiseRef = useRef<Promise<unknown> | null>(null);
  const resetNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleRegisterSceneSync = useCallback(
    (syncFn: ((snap: GridSnapshot) => void) | null) => {
      sceneSyncRef.current = syncFn;
    },
    [],
  );

  const handleRegisterTourActionTrigger = useCallback(
    (triggerFn: ((targetKey: string) => Promise<boolean>) | null) => {
      tourActionTriggerRef.current = triggerFn;
    },
    [],
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      persistExplicitDemoTheme(next);
      return next;
    });
  };

  useEffect(() => {
    return () => {
      if (resetNoticeTimerRef.current !== null) {
        clearTimeout(resetNoticeTimerRef.current);
      }
    };
  }, []);

  /**
   * 唯一权威 3D 快照核心发布函数：
   * 仅聚焦拉取/应用权威 gridState 快照并第一时间直推 3D 场景 updateSnapshot(snapshot)，
   * 绝不与 health / audit / evolution 旁路请求耦合阻塞。
   */
  const publishGridSnapshot = useCallback(
    async (opts?: {
      snapshot?: GridSnapshot | null;
      awaitFrame?: boolean;
    }): Promise<GridSnapshot> => {
      const seq = ++snapshotPublishSeqRef.current;
      const authoritative = opts?.snapshot ?? (await api.gridState());
      if (seq < snapshotPublishSeqRef.current && snapshotRef.current) {
        return snapshotRef.current;
      }

      snapshotRef.current = authoritative;
      // 1. 优先同步直推 Three.js 3D 舞台与 VKG 四层配置（零 React 调度延迟）
      sceneSyncRef.current?.(authoritative);
      // 2. 同步刷新 React 顶栏 KPI、面板与当前选中资产属性卡
      setSnapshot(authoritative);
      setSelectedAsset((prev) => {
        if (!prev) return null;
        if (prev.kind === 'bus') {
          const next = authoritative.buses.find((b) => b.bus_id === prev.data.bus_id);
          return next ? { kind: 'bus', data: next } : null;
        }
        if (prev.kind === 'line') {
          const next = authoritative.lines.find((l) => l.line_id === prev.data.line_id);
          return next ? { kind: 'line', data: next } : null;
        }
        if (prev.kind === 'v2g') {
          const next = authoritative.v2g_hubs.find((h) => h.hub_id === prev.data.hub_id);
          return next ? { kind: 'v2g', data: next } : null;
        }
        return prev;
      });
      setGlobalError(null);

      if (opts?.awaitFrame) {
        await waitTwoAnimationFrames();
      }
      return authoritative;
    },
    [],
  );

  /**
   * 旁路数据独立异步刷新（Promise.allSettled）：
   * 任何旁路接口慢或报错绝不阻塞、绝不打断 publishGridSnapshot 的 3D 刷新！
   */
  const refreshSideData = useCallback(
    async (opts?: { health?: boolean; audit?: boolean; evolution?: boolean }) => {
      const wantHealth = opts?.health ?? true;
      const wantAudit = opts?.audit ?? true;
      const wantEvolution = opts?.evolution ?? true;
      const tasks: Promise<unknown>[] = [];

      if (wantHealth) {
        tasks.push(
          api.health().then((h) => {
            setHealth(h);
            return h;
          }),
        );
      }
      if (wantAudit) {
        tasks.push(
          api.audit(50).then((aud) => {
            auditRef.current = aud;
            setAuditData(aud);
            return aud;
          }),
        );
      }
      if (wantEvolution) {
        tasks.push(
          api.evolutionStatus().then((evo) => {
            evolutionRef.current = evo;
            setEvolution(evo);
            return evo;
          }),
        );
      }

      if (tasks.length > 0) {
        await Promise.allSettled(tasks);
      }
    },
    [],
  );

  /**
   * 严格单飞执行器（所有交互动作按钮、Tour CTA、autoDemo 共享同一把单飞锁）：
   * - 发 HTTP 请求前同步抢锁，并发重触发直接拦截（绝不发二次写请求）
   * - 即使切步或按 Esc，也持续持有锁直至服务端请求与权威快照对账结算
   */
  const runExclusiveSingleFlight = useCallback(
    async <T,>(
      fn: () => Promise<T>,
      opts?: { setEvo?: boolean; setReset?: boolean },
    ): Promise<{ executed: true; value: T } | { executed: false }> => {
      if (singleFlightLockRef.current) {
        return { executed: false };
      }
      singleFlightLockRef.current = true;
      setActionBusy(true);
      if (opts?.setEvo) setEvoBusy(true);
      if (opts?.setReset) setResetBusy(true);

      const p = (async () => {
        try {
          const value = await fn();
          return { executed: true as const, value };
        } finally {
          singleFlightLockRef.current = false;
          inFlightPromiseRef.current = null;
          setActionBusy(false);
          if (opts?.setEvo) setEvoBusy(false);
          if (opts?.setReset) setResetBusy(false);
        }
      })();
      inFlightPromiseRef.current = p;
      return p;
    },
    [],
  );

  /**
   * 供导览剧本 enter() 初始化步骤使用的顺序单飞执行器：
   * 若上一步或快速切剧本时仍有服务端写回在途，先安全等待其对账结算（响应 signal 取消），再抢锁执行。
   */
  const runQueuedSingleFlight = useCallback(
    async <T,>(
      fn: () => Promise<T>,
      signal?: AbortSignal,
      opts?: { setEvo?: boolean; setReset?: boolean },
    ): Promise<T> => {
      while (singleFlightLockRef.current && inFlightPromiseRef.current) {
        if (signal?.aborted) throw createAbortError();
        await inFlightPromiseRef.current.catch(() => undefined);
      }
      if (signal?.aborted) throw createAbortError();
      const res = await runExclusiveSingleFlight(fn, opts);
      if (!res.executed) {
        if (signal?.aborted) throw createAbortError();
        throw new Error('已有操作正在执行，请稍候重试');
      }
      return res.value;
    },
    [runExclusiveSingleFlight],
  );

  const runVkgQuery = useCallback(async (queryOverride?: string) => {
    const q = (queryOverride ?? sparqlRef.current).trim();
    if (!q) return;
    setVkgLoading(true);
    setVkgError(null);
    try {
      const res = await api.vkgQuery(q);
      setVkgResult(res);
      setQueryReplayNonce((n) => n + 1);
      setManualFlywheelStage('reason');
      setManualFlywheelBlocked(false);
    } catch (err) {
      setVkgError(err instanceof Error ? err.message : String(err));
    } finally {
      setVkgLoading(false);
    }
  }, []);

  const handleDrawerStateChange = useCallback((open: boolean, tab?: GridTourDrawerTab) => {
    setDrawerOpen(open);
    if (tab) setActiveTab(tab);
  }, []);

  const handleManualFlywheelSelect = useCallback((stage: VkgFlywheelStage) => {
    setManualFlywheelStage(stage);
    setManualFlywheelBlocked(false);
    setDrawerOpen(true);
    if (stage === 'reason') {
      setActiveTab('vkg');
      setView('layers');
    } else if (stage === 'sense' || stage === 'guard' || stage === 'act') {
      setActiveTab('actions');
    } else if (stage === 'evolve') {
      setActiveTab('evolution');
    }
  }, []);

  // 首屏加载：优先拉取并发布权威 3D 快照，旁路数据独立 Promise.allSettled 并发加载
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await publishGridSnapshot();
      } catch (err) {
        if (active) setGlobalError(err instanceof Error ? err.message : String(err));
      }
      void refreshSideData({ health: true, audit: true, evolution: true });
      try {
        const [pRes, fRes] = await Promise.all([api.vkgPresets(), api.faultScenarios()]);
        if (!active) return;
        setPresets(pRes.presets);
        setFaultScenarios(fRes.scenarios);
        if (pRes.presets.length > 0) {
          const first = pRes.presets[0].sparql;
          setSparql(first);
          const qRes = await api.vkgQuery(first);
          if (active) {
            setVkgResult(qRes);
            setQueryReplayNonce((n) => n + 1);
          }
        }
      } catch (err) {
        if (active) setGlobalError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      active = false;
    };
  }, [publishGridSnapshot, refreshSideData]);

  // ===========================================================================
  // 统一核心业务动作入口（右侧按钮 / Tour 卡片 CTA / autoDemo 自动演播全部共用）
  // ===========================================================================

  /** 1. 统一联络开关合环 / 分闸入口（单飞 + 权威 3D 快照优先直推 + 旁路独立刷新） */
  const executeSwitchTieCore = useCallback(
    async (lineId: number, close: boolean): Promise<GridTieSwitchExecutionResult> => {
      setGlobalError(null);
      try {
        const res = await api.switchTieLine({ line_id: lineId, close });
        setLastActionResult(res);
        setGuardrailPulse({ mode: res.committed ? 'pass' : 'reject', nonce: Date.now() });
        if (res.committed) {
          setManualFlywheelStage('act');
          setManualFlywheelBlocked(false);
        } else {
          setManualFlywheelStage('guard');
          setManualFlywheelBlocked(true);
        }
        // 核心优先路径：拉取权威 /api/grid/state 并直推 3D 场景 + 等待新帧渲染完成
        const st = await publishGridSnapshot({ awaitFrame: true });
        // 旁路异步刷新（绝不阻塞或打断 3D 更新）
        void refreshSideData({ health: false, audit: true, evolution: false });
        return { actionResult: res, snapshot: st };
      } catch (err) {
        // 即便异常也按权威后端快照对账一次
        void publishGridSnapshot().catch(() => undefined);
        throw err;
      }
    },
    [publishGridSnapshot, refreshSideData],
  );

  const unifiedSwitchTie = useCallback(
    async (
      lineId: number,
      close: boolean,
      signal?: AbortSignal,
    ): Promise<GridTieSwitchExecutionResult | null> => {
      if (signal?.aborted) throw createAbortError();
      const locked = await runExclusiveSingleFlight(() => executeSwitchTieCore(lineId, close));
      if (!locked.executed) return null;
      return locked.value;
    },
    [executeSwitchTieCore, runExclusiveSingleFlight],
  );

  /** 2. 统一其他 Kinetic Action（切负荷 / 派工单 / V2G 放电） */
  const unifiedKineticAction = useCallback(
    async (fn: () => Promise<ActionResult>): Promise<void> => {
      try {
        await runExclusiveSingleFlight(async () => {
          setGlobalError(null);
          try {
            const res = await fn();
            setLastActionResult(res);
            setGuardrailPulse({ mode: res.committed ? 'pass' : 'reject', nonce: Date.now() });
            if (res.committed) {
              setManualFlywheelStage('act');
              setManualFlywheelBlocked(false);
            } else {
              setManualFlywheelStage('guard');
              setManualFlywheelBlocked(true);
            }
            await publishGridSnapshot({ awaitFrame: true });
            void refreshSideData({ health: false, audit: true, evolution: false });
          } catch (err) {
            void publishGridSnapshot().catch(() => undefined);
            throw err;
          }
        });
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : String(err));
      }
    },
    [publishGridSnapshot, refreshSideData, runExclusiveSingleFlight],
  );

  /** 3. 统一 PROV-O 行版本核对与一键撤回入口 */
  const executeRollbackCore = useCallback(
    async (opId: string): Promise<GridRollbackExecutionResult> => {
      setAuditError(null);
      try {
        const res = await api.rollbackOp(opId);
        // 优先使用服务端事务提交后返回的权威 state 立即刷新 3D 场景
        const st = await publishGridSnapshot({ snapshot: res.state, awaitFrame: true });
        setManualFlywheelStage('evolve');
        setManualFlywheelBlocked(false);
        if (!tourActiveRef.current) setManualLoopNonce((n) => n + 1);

        let latestAudit: AuditResponse | null = auditRef.current;
        const [audSettled] = await Promise.allSettled([api.audit(50)]);
        if (audSettled.status === 'fulfilled') {
          latestAudit = audSettled.value;
          auditRef.current = audSettled.value;
          setAuditData(audSettled.value);
        }
        void refreshSideData({ health: false, audit: false, evolution: false });

        const rbOpId =
          typeof res.result?.rollback_op_id === 'string' ? res.result.rollback_op_id : null;
        const msg =
          typeof res.result?.message === 'string'
            ? res.result.message
            : `已完成行版本核对并撤回操作 ${opId}`;
        return {
          rolledBack: true,
          targetOpId: opId,
          rollbackOpId: rbOpId,
          snapshot: st,
          audit: latestAudit,
          message: msg,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setAuditError(msg);
        void publishGridSnapshot().catch(() => undefined);
        void refreshSideData({ health: false, audit: true, evolution: false });
        throw err;
      }
    },
    [publishGridSnapshot, refreshSideData],
  );

  const unifiedRollbackOp = useCallback(
    async (opId: string): Promise<GridRollbackExecutionResult | null> => {
      const locked = await runExclusiveSingleFlight(() => executeRollbackCore(opId));
      return locked.executed ? locked.value : null;
    },
    [executeRollbackCore, runExclusiveSingleFlight],
  );

  const unifiedRollbackLatestOp = useCallback(
    async (signal?: AbortSignal): Promise<GridRollbackExecutionResult> => {
      if (signal?.aborted) throw createAbortError();
      const locked = await runExclusiveSingleFlight(async () => {
        let curSnap = snapshotRef.current ?? (await publishGridSnapshot());
        let curAudit = auditRef.current;
        let targetOp = findPrimaryRollbackOp(curAudit, curSnap);
        if (!targetOp) {
          const [audRes, snapRes] = await Promise.allSettled([
            api.audit(50),
            publishGridSnapshot(),
          ]);
          if (audRes.status === 'fulfilled') {
            curAudit = audRes.value;
            auditRef.current = audRes.value;
            setAuditData(audRes.value);
          }
          if (snapRes.status === 'fulfilled') {
            curSnap = snapRes.value;
          }
          targetOp = findPrimaryRollbackOp(curAudit, curSnap);
        }
        if (!targetOp) {
          return {
            rolledBack: false,
            targetOpId: null,
            rollbackOpId: null,
            snapshot: curSnap,
            audit: curAudit,
            message:
              '当前暂无与最新工况匹配的已生效操作可撤回，可先返回上一步执行合规合环 TIE-32 后再体验一键撤回。',
          };
        }
        return executeRollbackCore(targetOp.op_id);
      });
      if (!locked.executed) {
        throw new Error('撤回操作正在进行中，请稍候');
      }
      return locked.value;
    },
    [executeRollbackCore, publishGridSnapshot, runExclusiveSingleFlight],
  );

  /** 4. 统一在线本体演化热切 v1.1 入口 */
  const executeApplyV11Core = useCallback(async (): Promise<GridV11ApplyExecutionResult> => {
    setEvoError(null);
    setEvoMessage(null);
    setLastSwitchSeconds(null);

    let currentEvo = evolutionRef.current;
    if (!currentEvo) {
      const [evoRes] = await Promise.allSettled([api.evolutionStatus()]);
      if (evoRes.status === 'fulfilled') {
        currentEvo = evoRes.value;
        evolutionRef.current = evoRes.value;
        setEvolution(evoRes.value);
      }
    }

    if (currentEvo?.active_version === 'v1.1' || snapshotRef.current?.semantic_version === 'v1.1') {
      const st = await publishGridSnapshot({ awaitFrame: true });
      const msg = '当前本体版本已是 v1.1 生效中，3D 架构已呈现绿色 V2G 源柱与新概念！';
      setEvoMessage({ key: 'evo.msgAlreadyV11' });
      return {
        switched: false,
        elapsedSec: 0,
        evolution: currentEvo ?? (await api.evolutionStatus()),
        snapshot: st,
        message: msg,
      };
    }

    setSwitchingTarget('v1.1');
    const t0 = performance.now();
    try {
      // 若直接跳至本步且尚未完成前置发现/门禁预检，自动补齐以保证无缝演示
      const v11Validated =
        currentEvo?.versions.find((v) => v.version_id === 'v1.1')?.validation?.passed === true;
      if (!v11Validated) {
        const inj = await api.evolutionInjectSource();
        evolutionRef.current = inj.evolution;
        setEvolution(inj.evolution);
        const disc = await api.evolutionDiscover();
        evolutionRef.current = disc.evolution;
        setEvolution(disc.evolution);
        const val = await api.evolutionValidate('v1.1');
        evolutionRef.current = val.evolution;
        setEvolution(val.evolution);
      }

      const res = await api.evolutionApply('v1.1');
      const sec = (performance.now() - t0) / 1000;
      evolutionRef.current = res.evolution;
      setEvolution(res.evolution);
      setLastSwitchSeconds(sec);
      setManualFlywheelStage('evolve');
      setManualFlywheelBlocked(false);
      if (!tourActiveRef.current) {
        setManualLoopNonce((n) => n + 1);
      }
      const msg =
        '已完成热上线至 v1.1（原有业务库零重启），3D 架构已实时点亮绿色 V2G 源柱与新概念！';
      setEvoMessage({ key: 'evo.msgApplied' });

      // 优先同步直推权威 3D 快照 + 四层源柱并等待新帧绘制
      const st = await publishGridSnapshot({ snapshot: res.state, awaitFrame: true });
      void refreshSideData({ health: true, audit: true, evolution: false });
      return {
        switched: true,
        elapsedSec: sec,
        evolution: res.evolution,
        snapshot: st,
        message: msg,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setEvoError(msg);
      void publishGridSnapshot().catch(() => undefined);
      void refreshSideData({ health: true, audit: false, evolution: true });
      throw err;
    } finally {
      setSwitchingTarget(null);
    }
  }, [publishGridSnapshot, refreshSideData]);

  const unifiedApplyV11 = useCallback(
    async (signal?: AbortSignal): Promise<GridV11ApplyExecutionResult | null> => {
      if (signal?.aborted) throw createAbortError();
      const locked = await runExclusiveSingleFlight(() => executeApplyV11Core(), { setEvo: true });
      return locked.executed ? locked.value : null;
    },
    [executeApplyV11Core, runExclusiveSingleFlight],
  );

  /** 5. 统一其余演化操作（写入源表 / 自动发现 / 门禁预检 / 安全切回 v1.0） */
  const runEvoStep = useCallback(
    async (
      fn: () => Promise<{ message: LocalizedMessage; nextState?: GridSnapshot | null }>,
      switchTarget?: string,
    ) => {
      try {
        await runExclusiveSingleFlight(
          async () => {
            setEvoError(null);
            setEvoMessage(null);
            setLastSwitchSeconds(null);
            if (switchTarget) setSwitchingTarget(switchTarget);
            const t0 = performance.now();
            try {
              const out = await fn();
              if (switchTarget) {
                setLastSwitchSeconds((performance.now() - t0) / 1000);
                setManualFlywheelStage('evolve');
                setManualFlywheelBlocked(false);
              }
              setEvoMessage(out.message);
              await publishGridSnapshot({ snapshot: out.nextState ?? null, awaitFrame: true });
              void refreshSideData({ health: true, audit: Boolean(switchTarget), evolution: false });
            } catch (err) {
              void publishGridSnapshot().catch(() => undefined);
              throw err;
            } finally {
              setSwitchingTarget(null);
            }
          },
          { setEvo: true },
        );
      } catch (err) {
        setEvoError(err instanceof Error ? err.message : String(err));
      }
    },
    [publishGridSnapshot, refreshSideData, runExclusiveSingleFlight],
  );

  /** 6. 统一故障注入入口 */
  const executeInjectFaultCore = useCallback(
    async (scenarioId: string, refreshQuery: boolean): Promise<GridSnapshot> => {
      setGlobalError(null);
      try {
        const res = await api.injectFault(scenarioId);
        const st = await publishGridSnapshot({ snapshot: res.state, awaitFrame: true });
        setSelectedAsset(null);
        setManualFlywheelStage('sense');
        setManualFlywheelBlocked(false);
        void refreshSideData({ health: false, audit: true, evolution: false });
        if (refreshQuery && sparqlRef.current) {
          void runVkgQuery();
        }
        return st;
      } catch (err) {
        void publishGridSnapshot().catch(() => undefined);
        throw err;
      }
    },
    [publishGridSnapshot, refreshSideData, runVkgQuery],
  );

  const handleInjectFault = async () => {
    try {
      await runExclusiveSingleFlight(() => executeInjectFaultCore(selectedFault, true));
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : String(err));
    }
  };

  /** 7. 统一演练复位入口（保留审计链） */
  const executeDemoResetCore = useCallback(
    async (targetVersion: string | null, showNotice: boolean): Promise<DemoResetResponse> => {
      const currentVer = snapshotRef.current?.semantic_version ?? health?.semantic_version ?? 'v1.0';
      const needSwitch = Boolean(targetVersion && currentVer !== targetVersion);
      setGlobalError(null);
      if (showNotice) {
        if (resetNoticeTimerRef.current !== null) clearTimeout(resetNoticeTimerRef.current);
        if (needSwitch && targetVersion) {
          setSwitchingTarget(targetVersion);
          setResetNotice({ key: 'toast.switchingVersion', params: { version: targetVersion } });
        } else {
          setResetNotice({ key: 'toast.resetting' });
        }
      }
      const t0 = performance.now();
      try {
        const res = await api.demoReset(targetVersion);
        const sec = (performance.now() - t0) / 1000;
        // 优先同步直推权威 3D 快照
        await publishGridSnapshot({ snapshot: res.state, awaitFrame: true });
        evolutionRef.current = res.evolution;
        setEvolution(res.evolution);
        auditRef.current = res.audit;
        setAuditData(res.audit);
        setHealth((prev) =>
          prev
            ? { ...prev, status: 'ok', ontop: res.ontop_ready, semantic_version: res.semantic_version }
            : prev,
        );
        setLastActionResult(null);
        setSelectedAsset(null);
        setManualFlywheelStage('sense');
        setManualFlywheelBlocked(false);
        if (res.version_switched) {
          setLastSwitchSeconds(sec);
        }
        if (showNotice) {
          setResetNotice(
            res.version_switched
              ? {
                  key: 'toast.resetSwitched',
                  params: { version: res.semantic_version, sec: sec.toFixed(1) },
                }
              : {
                  key: 'toast.resetDone',
                  params: {
                    sec: (res.duration_ms / 1000).toFixed(2),
                    count: res.audit.chain.total_records,
                  },
                },
          );
          resetNoticeTimerRef.current = setTimeout(() => setResetNotice(null), 4500);
        }
        return res;
      } catch (err) {
        if (showNotice) setResetNotice(null);
        void publishGridSnapshot().catch(() => undefined);
        throw err;
      } finally {
        if (showNotice) setSwitchingTarget(null);
      }
    },
    [health?.semantic_version, publishGridSnapshot],
  );

  const handleDemoReset = async () => {
    try {
      await runExclusiveSingleFlight(() => executeDemoResetCore('v1.0', true), { setReset: true });
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleResetBaseline = async () => {
    try {
      const res = await runExclusiveSingleFlight(() => executeDemoResetCore(null, false), {
        setReset: true,
      });
      if (res.executed && sparqlRef.current) {
        void runVkgQuery();
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : String(err));
    }
  };

  // 右侧抽屉按钮入口：若与当前导览步高亮目标一致，优先经 triggerStepAction 同步驱动导览状态 + 业务动作单飞
  const handleDrawerSwitchTie = useCallback(
    async (lineId: number, close: boolean) => {
      if (singleFlightLockRef.current) return;
      const targetKey =
        close && lineId === 32 ? 'action-tie32' : close && lineId === 35 ? 'action-tie35' : null;
      if (targetKey && (await tourActionTriggerRef.current?.(targetKey))) {
        return;
      }
      try {
        await unifiedSwitchTie(lineId, close);
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : String(err));
      }
    },
    [unifiedSwitchTie],
  );

  const primaryRollbackOp = useMemo(
    () => findPrimaryRollbackOp(auditData, snapshot),
    [auditData, snapshot],
  );
  const primaryRollbackOpId = primaryRollbackOp?.op_id ?? null;

  const handleDrawerRollbackOp = useCallback(
    async (opId: string) => {
      if (singleFlightLockRef.current) return;
      if (opId === primaryRollbackOpId && (await tourActionTriggerRef.current?.('audit-rollback'))) {
        return;
      }
      try {
        await unifiedRollbackOp(opId);
      } catch {
        // auditError 已在 executeRollbackCore 内写入
      }
    },
    [primaryRollbackOpId, unifiedRollbackOp],
  );

  const handleDrawerApplyV11 = useCallback(async () => {
    if (singleFlightLockRef.current) return;
    if (await tourActionTriggerRef.current?.('evolve-apply-v11')) {
      return;
    }
    try {
      await unifiedApplyV11();
    } catch {
      // evoError 已在 executeApplyV11Core 内写入
    }
  }, [unifiedApplyV11]);

  // 提供给 4 套导览剧本的真实后端异步桥接（全部与右侧原按钮共用同一套单飞动作入口与 3D 快照直推）
  const tourBridge = useMemo<TourBackendBridge>(
    () => ({
      isActionBusy: () => singleFlightLockRef.current,
      demoReset(targetVersion, signal) {
        return runQueuedSingleFlight(
          () => executeDemoResetCore(targetVersion, false),
          signal,
          { setReset: true },
        );
      },
      injectPeakFault(signal) {
        return runQueuedSingleFlight(
          () => executeInjectFaultCore('summer_peak_l6_trip', false),
          signal,
        );
      },
      async runPresetQueryById(presetId, signal) {
        let list = presetsRef.current;
        if (list.length === 0) {
          const loaded = await api.vkgPresets(signal);
          list = loaded.presets;
          if (!signal?.aborted) setPresets(list);
        }
        const target = list.find((p) => p.id === presetId) ?? list[0];
        if (!target) throw new Error('未找到预置查询');
        const qRes = await api.vkgQuery(target.sparql, signal);
        if (!signal?.aborted) {
          setSparql(target.sparql);
          setVkgResult(qRes);
          setQueryReplayNonce((n) => n + 1);
          setManualFlywheelStage('reason');
          setManualFlywheelBlocked(false);
        }
        return qRes;
      },
      async executeTieSwitch(lineId, close, signal) {
        if (signal?.aborted) throw createAbortError();
        // 对导览交互步 autoAction 与 enter() 统一走单飞逻辑
        const res = await runQueuedSingleFlight(
          () => executeSwitchTieCore(lineId, close),
          signal,
        );
        return res;
      },
      async refreshAudit(signal) {
        const aud = await api.audit(50, signal);
        if (!signal?.aborted) {
          auditRef.current = aud;
          setAuditData(aud);
        }
        return aud;
      },
      rollbackLatestOp(signal) {
        return unifiedRollbackLatestOp(signal);
      },
      prepareV2GCandidate(signal) {
        return runQueuedSingleFlight(
          async () => {
            const inj = await api.evolutionInjectSource();
            const disc = await api.evolutionDiscover();
            const val = await api.evolutionValidate('v1.1');
            evolutionRef.current = val.evolution;
            setEvolution(val.evolution);
            const st = await publishGridSnapshot({ awaitFrame: true });
            const cols =
              disc.evolution.discovered.columns.length || inj.evolution.discovered.columns.length;
            return {
              discoveredColumns: cols,
              evolution: val.evolution,
              snapshot: st,
            };
          },
          signal,
          { setEvo: true },
        );
      },
      async applyV11Evolution(signal) {
        const res = await unifiedApplyV11(signal);
        if (!res) throw new Error('版本热切正在进行中，请稍候');
        return res;
      },
      getLiveSnapshot: () => snapshotRef.current,
      getLiveAudit: () => auditRef.current,
    }),
    [
      executeDemoResetCore,
      executeInjectFaultCore,
      executeSwitchTieCore,
      publishGridSnapshot,
      runQueuedSingleFlight,
      unifiedApplyV11,
      unifiedRollbackLatestOp,
    ],
  );

  const kpis = snapshot?.kpis;
  const activeVersion = snapshot?.semantic_version ?? health?.semantic_version ?? 'v1.0';
  const maxLoad = kpis?.max_loading_percent ?? 0;
  const critOutage = kpis?.deenergized_critical_buses ?? 0;
  const lowVolt = (kpis?.min_critical_vm_pu ?? 1) < 0.93;

  const guideSyncKey = `${auditData?.chain.total_records ?? 0}:${primaryRollbackOpId ?? 'none'}:${activeVersion}:${evolution?.versions.find((v) => v.version_id === 'v1.1')?.validation?.passed ? 'v11ok' : 'v11pending'}`;

  const displayGlobalError = formatRuntimeError(globalError, locale);

  const rightDrawerNode = (
    <aside
      className={`side-drawer ${drawerOpen ? 'is-open' : 'is-collapsed'}`}
      data-tour-hide=""
      aria-label={t('drawer.ariaLabel')}
    >
      <div className="drawer-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'vkg'}
          className={`drawer-tab ${activeTab === 'vkg' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('vkg')}
        >
          <Database size={13} />
          <span>{t('drawer.tabVkg')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'actions'}
          className={`drawer-tab ${activeTab === 'actions' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('actions')}
        >
          <ShieldCheck size={13} />
          <span>{t('drawer.tabActions')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'audit'}
          className={`drawer-tab ${activeTab === 'audit' ? 'is-active' : ''}`}
          onClick={() => {
            setActiveTab('audit');
            void publishGridSnapshot();
            void refreshSideData({ health: false, audit: true, evolution: false });
          }}
        >
          <History size={13} />
          <span>{t('drawer.tabAudit')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'evolution'}
          className={`drawer-tab ${activeTab === 'evolution' ? 'is-active' : ''}`}
          onClick={() => {
            setActiveTab('evolution');
            void refreshSideData({ health: false, audit: false, evolution: true });
          }}
        >
          <GitBranch size={13} />
          <span>{t('drawer.tabEvolution')}</span>
        </button>
      </div>

      <div className="drawer-scroll">
        {displayGlobalError && <div className="alert-banner alert-danger">{displayGlobalError}</div>}

        {activeTab === 'vkg' && (
          <VkgQueryPanel
            presets={presets}
            activeVersion={activeVersion}
            runtimeMode={runtimeMode}
            sparql={sparql}
            onSparqlChange={setSparql}
            result={vkgResult}
            loading={vkgLoading}
            error={vkgError}
            onExecute={(q) => void runVkgQuery(q)}
          />
        )}

        {activeTab === 'actions' && (
          <KineticActionPanel
            snapshot={snapshot}
            runtimeMode={runtimeMode}
            busy={actionBusy || resetBusy || evoBusy}
            lastResult={lastActionResult}
            faultScenarios={faultScenarios}
            selectedFault={selectedFault}
            onSelectedFaultChange={setSelectedFault}
            onInjectFault={() => void handleInjectFault()}
            onResetBaseline={() => void handleResetBaseline()}
            onSwitchTie={(lineId, close) => void handleDrawerSwitchTie(lineId, close)}
            onShedLoad={(busId, shedMw) =>
              void unifiedKineticAction(() => api.shedLoad({ bus_id: busId, shed_mw: shedMw }))
            }
            onDispatchOrder={(payload) =>
              void unifiedKineticAction(() => api.dispatchWorkOrder(payload))
            }
            onV2GDischarge={(hubId, mw) =>
              void unifiedKineticAction(() =>
                api.dispatchV2G({ hub_id: hubId, discharge_mw: mw }),
              )
            }
          />
        )}

        {activeTab === 'audit' && (
          <AuditDrawer
            audit={auditData}
            snapshot={snapshot}
            runtimeMode={runtimeMode}
            primaryRollbackOpId={primaryRollbackOpId}
            busy={actionBusy || resetBusy || evoBusy}
            error={auditError}
            onRollback={(opId) => void handleDrawerRollbackOp(opId)}
            onRefresh={() => {
              void publishGridSnapshot();
              void refreshSideData({ health: true, audit: true, evolution: false });
            }}
          />
        )}

        {activeTab === 'evolution' && (
          <EvolutionPanel
            evolution={evolution}
            runtimeMode={runtimeMode}
            busy={evoBusy || resetBusy || actionBusy}
            switchingTarget={switchingTarget}
            lastSwitchSeconds={lastSwitchSeconds}
            message={evoMessage}
            error={evoError}
            onInjectSource={() =>
              void runEvoStep(async () => {
                const res = await api.evolutionInjectSource();
                evolutionRef.current = res.evolution;
                setEvolution(res.evolution);
                return {
                  message: { key: 'evo.msgInjected' },
                  nextState: res.state,
                };
              })
            }
            onDiscover={() =>
              void runEvoStep(async () => {
                const res = await api.evolutionDiscover();
                evolutionRef.current = res.evolution;
                setEvolution(res.evolution);
                return { message: { key: 'evo.msgDiscovered' } };
              })
            }
            onValidate={() =>
              void runEvoStep(async () => {
                const res = await api.evolutionValidate('v1.1');
                evolutionRef.current = res.evolution;
                setEvolution(res.evolution);
                return { message: { key: 'evo.msgValidated' } };
              })
            }
            onApplyV11={() => void handleDrawerApplyV11()}
            onRollbackV10={() =>
              void runEvoStep(async () => {
                const res = await api.evolutionRollback('v1.0');
                evolutionRef.current = res.evolution;
                setEvolution(res.evolution);
                return {
                  message: { key: 'evo.msgRolledBackV10' },
                  nextState: res.state,
                };
              }, 'v1.0')
            }
            onJumpToV2GQuery={() => {
              const v2gPreset = presets.find((p) => p.id === 'v2g_charging_hubs_v11');
              if (v2gPreset) {
                setSparql(v2gPreset.sparql);
                setActiveTab('vkg');
                setView('layers');
                void runVkgQuery(v2gPreset.sparql);
              }
            }}
          />
        )}
      </div>
    </aside>
  );

  return (
    <div className="app-shell">
      {/* 单行紧凑顶栏（业务决策视角） */}
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand-mark">
            <Zap size={16} />
          </div>
          <a
            className="btn-ghost btn-sm portal-back-link"
            href={portalHref}
            title={t('common.portalBackTitle')}
          >
            {t('common.portalBackLabel')}
          </a>
          <h1 className="topbar-heading">{t('topbar.heading')}</h1>

          {/* 3 个大白话业务 KPI 胶囊 */}
          <div className="topbar-kpis" aria-label={t('topbar.kpisAria')}>
            <span
              className={`kpi-pill ${critOutage > 0 || lowVolt ? 'is-danger' : 'is-ok'}`}
              title={t('topbar.kpiCriticalTitle')}
            >
              <em>{t('topbar.kpiCriticalLabel')}</em>
              <strong>
                {kpis
                  ? critOutage > 0
                    ? t('topbar.kpiCriticalOutage', { count: critOutage })
                    : lowVolt
                      ? t('topbar.kpiCriticalLowVolt')
                      : t('topbar.kpiCriticalSafe')
                  : '—'}
              </strong>
            </span>

            <span
              className={`kpi-pill ${
                maxLoad > 85 ? 'is-danger' : maxLoad >= 70 ? 'is-warn' : ''
              }`}
              title={t('topbar.kpiLoadTitle')}
            >
              <em>{t('topbar.kpiLoadLabel')}</em>
              <strong>{kpis ? `${maxLoad.toFixed(1)}%` : '—'}</strong>
            </span>

            <span
              className={`kpi-pill ${activeVersion === 'v1.1' ? 'is-v11' : ''}`}
              title={
                runtimeMode === 'browser'
                  ? t('topbar.kpiVersionBrowserTitle')
                  : t('topbar.kpiVersionHttpTitle')
              }
            >
              <i className={`health-dot ${health?.status === 'ok' ? '' : 'is-bad'}`} />
              <em>
                {runtimeMode === 'browser'
                  ? t('topbar.kpiVersionBrowser')
                  : t('topbar.kpiVersionHttp')}
              </em>
              <strong>{activeVersion}</strong>
            </span>
          </div>
        </div>

        <div className="topbar-controls">
          {/* 醒目导览剧本入口按钮 (.tour-button) */}
          <button
            type="button"
            className={`btn-ghost btn-sm tour-button ${tourActive ? 'is-active' : ''}`}
            onClick={() => setTourStartNonce((n) => n + 1)}
            title={t('topbar.tourBtnTitle')}
          >
            <Compass size={14} />
            <span>{t('topbar.tourBtn')}</span>
          </button>

          {/* 3D 现场 / 架构分层切换 */}
          <div className="mode-pill-group" role="group" aria-label={t('topbar.viewAria')}>
            <button
              type="button"
              className={`mode-pill ${view === 'physical' ? 'is-active' : ''}`}
              onClick={() => setView('physical')}
            >
              <Network size={13} />
              <span>{t('topbar.viewPhysical')}</span>
            </button>
            <button
              type="button"
              className={`mode-pill ${view === 'layers' ? 'is-active' : ''}`}
              onClick={() => setView('layers')}
            >
              <Layers size={13} />
              <span>{t('topbar.viewLayers')}</span>
            </button>
          </div>

          {/* 复位演练（保留审计链） */}
          <button
            type="button"
            className="btn-ghost btn-sm"
            disabled={resetBusy || evoBusy || actionBusy}
            onClick={() => void handleDemoReset()}
            title={t('topbar.resetBtnTitle')}
          >
            {resetBusy ? <Loader2 size={13} className="spin-icon" /> : <RotateCcw size={13} />}
            <span>{resetBusy ? t('topbar.resettingBtn') : t('topbar.resetBtn')}</span>
          </button>

          {/* 中英文原地切换 */}
          <button
            type="button"
            className="btn-ghost btn-sm lang-toggle-btn"
            data-lang-toggle
            onClick={toggleLocale}
            aria-label={toggleMeta.ariaLabel}
            aria-pressed={toggleMeta.ariaPressed}
          >
            {toggleMeta.label}
          </button>

          {/* 昼夜切换 */}
          <button
            type="button"
            className="btn-ghost btn-sm"
            data-theme-toggle=""
            onClick={handleToggleTheme}
            aria-label={t('topbar.themeToggleTitle')}
            aria-pressed={theme === 'dark'}
            title={t('topbar.themeToggleTitle')}
          >
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            <span className="hide-sm">
              {theme === 'dark' ? t('topbar.themeLight') : t('topbar.themeDark')}
            </span>
          </button>

          {/* 工作台展开 / 收起 */}
          <button
            type="button"
            className={`btn-ghost btn-sm ${drawerOpen ? 'is-drawer-btn-open' : ''}`}
            onClick={() => setDrawerOpen((v) => !v)}
            title={drawerOpen ? t('topbar.drawerCollapseTitle') : t('topbar.drawerExpandTitle')}
          >
            {drawerOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
            <span className="hide-sm">
              {drawerOpen ? t('topbar.drawerCollapse') : t('topbar.drawerExpand')}
            </span>
          </button>
        </div>
      </header>

      {/* 冷启动 PGlite WASM 轻量非阻塞提示 / 复位切版诚实进度轻浮提示 */}
      {resetNotice ? (
        <div className="top-toast" role="status" aria-live="polite">
          {resetBusy && <Loader2 size={13} className="spin-icon" />}
          <span>{t(resetNotice.key, resetNotice.params)}</span>
        </div>
      ) : runtimeMode === 'browser' && !runtimeProgress.ready && !runtimeProgress.error ? (
        <div className="top-toast" role="status" aria-live="polite" data-testid="pglite-cold-start">
          <Loader2 size={13} className="spin-icon" />
          <span>{formatRuntimeProgressLabel(runtimeProgress, t)}</span>
        </div>
      ) : null}

      {/* 主视野：全视口 3D 舞台 + 左下 5 环飞轮 + 多剧本导视卡 + 单右抽屉 */}
      <main className="stage-workspace">
        <GridStage3D
          snapshot={snapshot}
          theme={theme}
          view={view}
          onViewChange={setView}
          drawerOpen={drawerOpen}
          activeTab={activeTab}
          guideSyncKey={guideSyncKey}
          onDrawerStateChange={handleDrawerStateChange}
          tourStartNonce={tourStartNonce}
          manualLoopNonce={manualLoopNonce}
          manualFlywheelStage={manualFlywheelStage}
          manualFlywheelBlocked={manualFlywheelBlocked}
          onManualFlywheelSelect={handleManualFlywheelSelect}
          onTourActiveChange={setTourActive}
          onRegisterSceneSync={handleRegisterSceneSync}
          onRegisterTourActionTrigger={handleRegisterTourActionTrigger}
          tourBridge={tourBridge}
          vkgResult={vkgResult}
          queryReplayNonce={queryReplayNonce}
          guardrailPulse={guardrailPulse}
          selectedAsset={selectedAsset}
          onSelectAsset={setSelectedAsset}
          onQuickActionTie={(lineId, close) => {
            setDrawerOpen(true);
            setActiveTab('actions');
            void handleDrawerSwitchTie(lineId, close);
          }}
          rightDrawer={rightDrawerNode}
        />
      </main>
    </div>
  );
}
