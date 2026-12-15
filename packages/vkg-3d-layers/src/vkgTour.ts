/**
 * 源自 VKG-Is-All-You-Need (vkg-is-all-you-need.github.io @ 9b4614b)
 * src/scripts/city/controller.ts (L1560–1816, L1895)
 * 框架无关的多剧本异步防竞态 Tour 导视讲解状态机 & 5 环数据飞轮元数据：
 * - 单调递增 epoch + AbortController 严防异步迟到回执污染新步骤
 * - 异步 enter() 执行期间保持 status='loading' 且不启倒计时，就绪后才从零计时并合并实时回执
 * - 等待期间暂停可保持 paused=true，就绪后不自动跳步直至 resume()
 * - 异常时停在 status='error' 保留错误信息，支持 retry() 重试
 * - 单定时器自动推进、暂停/续播保留剩余进度、manual 交互步 (duration: 0)、
 *   多剧本切换、数据飞轮 completedLoops 闭环计数、localStorage 首访记忆（隐私模式兜底）、
 *   Esc 退出与幂等 dispose()。
 */
import { clamp01 } from './util';
import type {
  VkgFlywheelNodeMeta,
  VkgFlywheelStage,
  VkgLocale,
  VkgTourActionState,
  VkgTourAgentBanner,
  VkgTourController,
  VkgTourEnterContext,
  VkgTourExitReason,
  VkgTourMetric,
  VkgTourOptions,
  VkgTourScenario,
  VkgTourScenarioSummary,
  VkgTourState,
  VkgTourStep,
  VkgTourStepRuntimePatch,
  VkgTourStepStatus,
} from './vkgTypes';

export type {
  VkgFlywheelNodeMeta,
  VkgFlywheelStage,
  VkgLocale,
  VkgTourActionState,
  VkgTourAgentBanner,
  VkgTourController,
  VkgTourEnterContext,
  VkgTourExitReason,
  VkgTourMetric,
  VkgTourOptions,
  VkgTourScenario,
  VkgTourScenarioSummary,
  VkgTourState,
  VkgTourStep,
  VkgTourStepRuntimePatch,
  VkgTourStepStatus,
} from './vkgTypes';

const DEFAULT_AUTO_ACTION_DELAY_MS = 1800;
const DEFAULT_CLICK_ANIM_MS = 450;
const DEFAULT_POST_ACTION_HOLD_MS = 4200;

export const VKG_FLYWHEEL_STAGE_ORDER: readonly VkgFlywheelStage[] = [
  'sense',
  'reason',
  'guard',
  'act',
  'evolve',
] as const;

export const VKG_FLYWHEEL_NODES_BY_LOCALE: Readonly<
  Record<VkgLocale, readonly VkgFlywheelNodeMeta[]>
> = {
  zh: [
    {
      id: 'sense',
      index: 1,
      label: '感知触发',
      shortNote: '异常事件与实时工况捕获',
      angleDeg: -90,
    },
    {
      id: 'reason',
      index: 2,
      label: '语义认知',
      shortNote: 'VKG 跨源推理与根因定位',
      angleDeg: -18,
    },
    {
      id: 'guard',
      index: 3,
      label: '红线决策',
      shortNote: 'SHACL 规则校验与安全拦截',
      angleDeg: 54,
    },
    {
      id: 'act',
      index: 4,
      label: '受控执行',
      shortNote: '合规写回与业务闭环处置',
      angleDeg: 126,
    },
    {
      id: 'evolve',
      index: 5,
      label: '数据反哺',
      shortNote: '新事实回流与本体热演化',
      angleDeg: 198,
    },
  ],
  en: [
    {
      id: 'sense',
      index: 1,
      label: 'Sense',
      shortNote: 'Capture anomalies & live telemetry',
      angleDeg: -90,
    },
    {
      id: 'reason',
      index: 2,
      label: 'Reason',
      shortNote: 'Cross-source VKG root-cause inference',
      angleDeg: -18,
    },
    {
      id: 'guard',
      index: 3,
      label: 'Guard',
      shortNote: 'SHACL safety rules & hard blocking',
      angleDeg: 54,
    },
    {
      id: 'act',
      index: 4,
      label: 'Act',
      shortNote: 'Compliant write-back & closed-loop ops',
      angleDeg: 126,
    },
    {
      id: 'evolve',
      index: 5,
      label: 'Evolve',
      shortNote: 'Fact feedback & live ontology evolution',
      angleDeg: 198,
    },
  ],
} as const;

export const VKG_FLYWHEEL_NODES: readonly VkgFlywheelNodeMeta[] =
  VKG_FLYWHEEL_NODES_BY_LOCALE.zh;

export function getVkgFlywheelNodes(
  locale: VkgLocale = 'zh',
): readonly VkgFlywheelNodeMeta[] {
  return VKG_FLYWHEEL_NODES_BY_LOCALE[locale] ?? VKG_FLYWHEEL_NODES_BY_LOCALE.zh;
}

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: unknown }).name;
  return name === 'AbortError';
}

function formatError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return String(err ?? 'Unknown error');
}

function summarizeScenarios(scenarios: readonly VkgTourScenario[]): VkgTourScenarioSummary[] {
  return scenarios.map((s) => ({
    id: s.id,
    label: s.label,
    tag: s.tag,
    summary: s.summary,
    stepCount: s.steps.length,
  }));
}

export function createTourController(options: VkgTourOptions): VkgTourController {
  const { storageKey } = options;
  const reducedMotion = Boolean(options.reducedMotion);
  const listenEscape = options.listenEscape !== false;
  let locale: VkgLocale = options.locale ?? 'zh';

  let scenarios: VkgTourScenario[] = options.scenarios
    ? options.scenarios.map((s) => ({ ...s, steps: [...s.steps] }))
    : [];
  let activeScenarioId: string | null = null;
  let steps: VkgTourStep[] = [];

  if (scenarios.length > 0) {
    const initial =
      (options.initialScenarioId
        ? scenarios.find((s) => s.id === options.initialScenarioId)
        : undefined) ?? scenarios[0];
    activeScenarioId = initial.id;
    steps = [...initial.steps];
  } else if (options.steps) {
    steps = [...options.steps];
  }

  let active = false;
  let index = -1;
  let paused = false;
  let disposed = false;
  let seenMemory = false;

  let status: VkgTourStepStatus = 'idle';
  let errorMessage: string | null = null;
  let loadingText: string | null = null;
  let measuredMs: number | null = null;
  let runtimePatches: VkgTourStepRuntimePatch[] = [];
  let completedLoops = 0;
  let loopCountedForCurrentRun = false;

  let autoDemo = Boolean(options.initialAutoDemo);
  let actionState: VkgTourActionState = 'idle';
  let actionError: string | null = null;
  // 全局动作单飞锁：即使中途切步/切剧本/退出，也持续持有直至在途 Promise 结算
  let actionInFlight = false;
  let actionRunSeq = 0;
  let autoWaitForLock = false;

  let epoch = 0;
  let currentAbort: AbortController | null = null;
  let advanceTimer: ReturnType<typeof setTimeout> | null = null;
  let actionPhaseTimer: ReturnType<typeof setTimeout> | null = null;
  let stepDurationMs = 0;
  let remainingMs = 0;
  let segmentStartMs = 0;

  const isGuidedStep = (step: VkgTourStep | null): boolean =>
    Boolean(step && (step.targetSelector || step.autoAction));

  const isActionBusy = (): boolean =>
    actionInFlight || Boolean(options.isExternalActionBusy?.());

  const clearTimer = () => {
    if (advanceTimer !== null) {
      clearTimeout(advanceTimer);
      advanceTimer = null;
    }
  };

  const clearActionPhaseTimer = () => {
    if (actionPhaseTimer !== null) {
      clearTimeout(actionPhaseTimer);
      actionPhaseTimer = null;
    }
    autoWaitForLock = false;
  };

  const clearAllTimers = () => {
    clearTimer();
    clearActionPhaseTimer();
  };

  const abortCurrent = () => {
    if (currentAbort) {
      const prev = currentAbort;
      currentAbort = null;
      prev.abort();
    }
  };

  const isSeen = (): boolean => {
    try {
      if (typeof localStorage !== 'undefined') {
        const stored = localStorage.getItem(storageKey);
        if (stored === '1') return true;
        return seenMemory;
      }
    } catch {
      // 隐私模式下 localStorage 可能不可用，回退到会话内存状态。
    }
    return seenMemory;
  };

  const markSeen = () => {
    seenMemory = true;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(storageKey, '1');
      }
    } catch {
      // 隐私模式下忽略存储异常。
    }
  };

  const resolveEffectiveRuntimePatch = (): VkgTourStepRuntimePatch | null => {
    if (runtimePatches.length === 0) return null;
    const merged: VkgTourStepRuntimePatch = {};
    for (const patch of runtimePatches) {
      if (patch.text !== undefined) merged.text = patch.text;
      if (patch.agentBanner !== undefined) merged.agentBanner = patch.agentBanner;
      if (patch.metrics !== undefined) merged.metrics = patch.metrics;
      if (patch.measuredMs !== undefined) merged.measuredMs = patch.measuredMs;
      if (typeof patch.projectForLocale === 'function') {
        const projected = patch.projectForLocale(locale);
        if (projected.text !== undefined) merged.text = projected.text;
        if (projected.agentBanner !== undefined) merged.agentBanner = projected.agentBanner;
        if (projected.metrics !== undefined) merged.metrics = projected.metrics;
        if (projected.measuredMs !== undefined) merged.measuredMs = projected.measuredMs;
      }
    }
    return merged;
  };

  const getEffectiveStep = (effPatch = resolveEffectiveRuntimePatch()): VkgTourStep | null => {
    if (!active || index < 0) return null;
    const raw = steps[index];
    if (!raw) return null;
    if (!effPatch) return raw;
    return {
      ...raw,
      text: effPatch.text ?? raw.text,
      agentBanner: effPatch.agentBanner ?? raw.agentBanner,
      metrics: effPatch.metrics ?? raw.metrics,
    };
  };

  const hasActiveCountdown = (): boolean =>
    active &&
    status === 'ready' &&
    autoDemo &&
    stepDurationMs > 0;

  const computeProgress = (): number => {
    if (!active || index < 0 || !steps[index]) return 0;
    if (status !== 'ready') return 0;
    if (!hasActiveCountdown()) {
      if (
        index === steps.length - 1 &&
        (actionState === 'idle' || actionState === 'done')
      ) {
        return 1;
      }
      return 0;
    }
    if (paused) {
      return clamp01(1 - remainingMs / stepDurationMs);
    }
    const elapsed = Math.max(0, Date.now() - segmentStartMs);
    const currentRemaining = Math.max(0, remainingMs - elapsed);
    return clamp01(1 - currentRemaining / stepDurationMs);
  };

  const getState = (): VkgTourState => {
    const effPatch = resolveEffectiveRuntimePatch();
    const eff = getEffectiveStep(effPatch);
    const runtimeBanner: VkgTourAgentBanner | null = eff
      ? (effPatch?.agentBanner ?? eff.agentBanner ?? null)
      : null;
    const runtimeMetrics: readonly VkgTourMetric[] | null = eff
      ? (effPatch?.metrics ?? eff.metrics ?? null)
      : null;

    return {
      active,
      locale,
      index,
      total: steps.length,
      step: eff,
      paused,
      progress: computeProgress(),
      seen: isSeen(),
      status,
      errorMessage,
      loadingText,
      measuredMs,
      runtimeBanner,
      runtimeMetrics,
      activeScenarioId,
      scenarios: summarizeScenarios(scenarios),
      flywheelStage: eff?.flywheelStage ?? null,
      completedLoops,
      autoDemo,
      actionState,
      actionError,
      actionBusy: isActionBusy(),
      timerDurationMs: hasActiveCountdown() ? stepDurationMs : 0,
    };
  };

  const emitChange = () => {
    options.onChange?.(getState());
  };

  const scheduleTimer = (delayMs: number) => {
    clearTimer();
    if (delayMs <= 0 || !autoDemo) return;
    segmentStartMs = Date.now();
    advanceTimer = setTimeout(() => {
      advanceTimer = null;
      remainingMs = 0;
      next();
    }, delayMs);
  };

  const beginPostActionHold = (step: VkgTourStep, stepEpoch: number) => {
    if (disposed || !active || epoch !== stepEpoch || !autoDemo) return;
    const holdMs = Math.max(0, step.postActionHoldMs ?? DEFAULT_POST_ACTION_HOLD_MS);
    if (holdMs <= 0) {
      stepDurationMs = 0;
      remainingMs = 0;
      if (!paused) {
        clearTimer();
        advanceTimer = setTimeout(() => {
          advanceTimer = null;
          if (disposed || !active || epoch !== stepEpoch || paused || !autoDemo) return;
          next();
        }, 0);
      }
      return;
    }
    stepDurationMs = holdMs;
    remainingMs = holdMs;
    segmentStartMs = Date.now();
    if (!paused) {
      scheduleTimer(remainingMs);
    }
  };

  const executeStepAction = (
    actionFn: (ctx: VkgTourEnterContext) => Promise<void | VkgTourStepRuntimePatch>,
    actionEpoch: number,
  ): Promise<void> => {
    if (disposed || !active || status !== 'ready' || epoch !== actionEpoch) {
      return Promise.resolve();
    }
    if (isActionBusy() || actionState === 'done') {
      return Promise.resolve();
    }
    const step = steps[index];
    if (!step) return Promise.resolve();

    clearActionPhaseTimer();
    clearTimer();
    stepDurationMs = 0;
    remainingMs = 0;

    actionInFlight = true;
    actionRunSeq += 1;
    const runSeq = actionRunSeq;
    actionState = 'running';
    actionError = null;
    const actionStartMs = Date.now();

    if (!currentAbort || currentAbort.signal.aborted) {
      currentAbort = new AbortController();
    }
    const { signal } = currentAbort;

    emitChange();

    if (disposed || !active || epoch !== actionEpoch || signal.aborted) {
      if (runSeq === actionRunSeq) {
        actionInFlight = false;
      }
      return Promise.resolve();
    }

    let actionPromise: Promise<void | VkgTourStepRuntimePatch>;
    try {
      actionPromise = Promise.resolve(actionFn({ signal, epoch: actionEpoch }));
    } catch (syncErr) {
      actionPromise = Promise.reject(syncErr);
    }

    const resumeWaitingAutoAction = () => {
      if (
        !disposed &&
        active &&
        autoDemo &&
        !paused &&
        status === 'ready' &&
        autoWaitForLock
      ) {
        autoWaitForLock = false;
        const currentStep = steps[index];
        if (currentStep?.autoAction && actionState === 'guiding') {
          beginClickPhase(currentStep, epoch);
        }
      }
    };

    return actionPromise.then(
      (patch) => {
        const releasedLock = runSeq === actionRunSeq;
        if (releasedLock) {
          actionInFlight = false;
        }

        if (disposed) return;
        if (!active || epoch !== actionEpoch || signal.aborted) {
          emitChange();
          if (releasedLock) resumeWaitingAutoAction();
          return;
        }

        let keepActionable = false;
        if (patch && typeof patch === 'object') {
          runtimePatches = [...runtimePatches, patch];
          const resolved = resolveEffectiveRuntimePatch();
          measuredMs = resolved?.measuredMs ?? patch.measuredMs ?? Date.now() - actionStartMs;
          keepActionable = Boolean(patch.keepActionable);
        } else {
          measuredMs = Date.now() - actionStartMs;
        }

        if (keepActionable && !autoDemo) {
          actionState = isGuidedStep(step) ? 'guiding' : 'idle';
          actionError = null;
        } else {
          actionState = 'done';
          actionError = null;
        }

        if (autoDemo) {
          beginPostActionHold(step, actionEpoch);
        }

        emitChange();
      },
      (err) => {
        const releasedLock = runSeq === actionRunSeq;
        if (releasedLock) {
          actionInFlight = false;
        }

        if (disposed) return;
        if (!active || epoch !== actionEpoch || signal.aborted || isAbortError(err)) {
          emitChange();
          if (releasedLock) resumeWaitingAutoAction();
          return;
        }

        actionState = 'error';
        actionError = formatError(err);
        measuredMs = Date.now() - actionStartMs;
        emitChange();
      },
    );
  };

  const beginClickPhase = (step: VkgTourStep, stepEpoch: number) => {
    if (
      disposed ||
      !active ||
      epoch !== stepEpoch ||
      paused ||
      !autoDemo ||
      status !== 'ready' ||
      actionState !== 'guiding' ||
      !step.autoAction
    ) {
      return;
    }

    if (isActionBusy()) {
      autoWaitForLock = true;
      return;
    }

    const clickMs = reducedMotion ? 0 : Math.max(0, step.clickAnimMs ?? DEFAULT_CLICK_ANIM_MS);
    actionState = 'clicking';
    emitChange();

    if (disposed || !active || epoch !== stepEpoch || paused || !autoDemo) {
      return;
    }

    if (clickMs <= 0) {
      void executeStepAction(step.autoAction, stepEpoch);
      return;
    }

    actionPhaseTimer = setTimeout(() => {
      actionPhaseTimer = null;
      if (
        disposed ||
        !active ||
        epoch !== stepEpoch ||
        paused ||
        !autoDemo ||
        status !== 'ready' ||
        actionState !== 'clicking'
      ) {
        return;
      }
      const latestStep = steps[index] ?? step;
      if (!latestStep.autoAction) return;
      void executeStepAction(latestStep.autoAction, stepEpoch);
    }, clickMs);
  };

  const startAutoActionSequence = (step: VkgTourStep, stepEpoch: number) => {
    clearActionPhaseTimer();
    if (
      disposed ||
      !active ||
      epoch !== stepEpoch ||
      paused ||
      !autoDemo ||
      status !== 'ready' ||
      actionState !== 'guiding' ||
      !step.autoAction
    ) {
      return;
    }

    const delayMs = Math.max(0, step.autoActionDelayMs ?? DEFAULT_AUTO_ACTION_DELAY_MS);
    if (delayMs <= 0) {
      beginClickPhase(step, stepEpoch);
      return;
    }

    actionPhaseTimer = setTimeout(() => {
      actionPhaseTimer = null;
      const latestStep = steps[index] ?? step;
      beginClickPhase(latestStep, stepEpoch);
    }, delayMs);
  };

  const scenarioHasEvolveStage = () => steps.some((s) => s.flywheelStage === 'evolve');

  const exit = (reason: VkgTourExitReason = 'skip') => {
    if (!active) return;
    clearAllTimers();
    abortCurrent();
    epoch += 1;

    if (reason === 'complete' && !loopCountedForCurrentRun && scenarioHasEvolveStage()) {
      completedLoops += 1;
      loopCountedForCurrentRun = true;
    }

    active = false;
    index = -1;
    paused = false;
    autoDemo = Boolean(options.initialAutoDemo);
    status = 'idle';
    errorMessage = null;
    loadingText = null;
    measuredMs = null;
    runtimePatches = [];
    actionState = 'idle';
    actionError = null;
    stepDurationMs = 0;
    remainingMs = 0;

    if (reason !== 'dispose') {
      markSeen();
    }
    emitChange();
    options.onExit?.(reason);
  };

  const completeStepReady = (
    rawStep: VkgTourStep,
    stepIndex: number,
    stepEpoch: number,
    patch: void | VkgTourStepRuntimePatch,
    elapsedMs: number | null,
  ) => {
    if (disposed || !active || epoch !== stepEpoch) return;

    runtimePatches = patch && typeof patch === 'object' ? [patch] : [];
    const resolved = resolveEffectiveRuntimePatch();
    status = 'ready';
    loadingText = null;
    errorMessage = null;
    actionError = null;
    measuredMs = resolved?.measuredMs ?? elapsedMs;

    const guided = isGuidedStep(rawStep);
    actionState = guided ? 'guiding' : 'idle';
    if (guided) {
      // 交互引导步在手动模式下绝不自动跳步；自动演播且无 autoAction 但有 duration 时可按 duration 推进
      stepDurationMs = !rawStep.autoAction && autoDemo && rawStep.duration > 0 ? rawStep.duration * 1000 : 0;
    } else {
      stepDurationMs = autoDemo && rawStep.duration > 0 ? rawStep.duration * 1000 : 0;
    }
    remainingMs = stepDurationMs;
    segmentStartMs = Date.now();

    if (
      stepIndex === steps.length - 1 &&
      rawStep.flywheelStage === 'evolve' &&
      !loopCountedForCurrentRun
    ) {
      completedLoops += 1;
      loopCountedForCurrentRun = true;
    }

    const eff = getEffectiveStep() ?? rawStep;
    options.onStep?.(eff, stepIndex);
    // 防止 onStep() 同步调用了 exit()/goTo()/switchScenario()/dispose()
    if (disposed || !active || epoch !== stepEpoch) return;

    // 从零启动本步自动倒计时；若在 loading 期间用户点了 pause()，保持暂停不启计时
    if (!paused && autoDemo && stepDurationMs > 0) {
      scheduleTimer(remainingMs);
    }

    emitChange();

    if (
      !disposed &&
      active &&
      epoch === stepEpoch &&
      autoDemo &&
      !paused &&
      actionState === 'guiding' &&
      rawStep.autoAction &&
      actionPhaseTimer === null
    ) {
      startAutoActionSequence(rawStep, stepEpoch);
    }
  };

  const enterStep = (targetIndex: number) => {
    if (disposed || steps.length === 0) return;
    const clamped = Math.max(0, Math.min(steps.length - 1, Math.trunc(targetIndex)));
    const step = steps[clamped];
    if (!step) return;

    clearAllTimers();
    abortCurrent();
    epoch += 1;
    const stepEpoch = epoch;
    const controller = new AbortController();
    currentAbort = controller;
    const { signal } = controller;

    active = true;
    index = clamped;
    paused = false;
    errorMessage = null;
    measuredMs = null;
    runtimePatches = [];
    actionState = 'idle';
    actionError = null;
    stepDurationMs = autoDemo && !isGuidedStep(step) && step.duration > 0 ? step.duration * 1000 : 0;
    remainingMs = stepDurationMs;
    segmentStartMs = Date.now();

    if (!step.enter) {
      completeStepReady(step, clamped, stepEpoch, undefined, null);
      return;
    }

    status = 'loading';
    loadingText = step.loadingText ?? null;
    const enterStartMs = Date.now();

    let result: void | VkgTourStepRuntimePatch | Promise<void | VkgTourStepRuntimePatch>;
    try {
      result = step.enter({ signal, epoch: stepEpoch });
    } catch (err) {
      if (disposed || !active || epoch !== stepEpoch || signal.aborted || isAbortError(err)) {
        return;
      }
      status = 'error';
      errorMessage = formatError(err);
      loadingText = null;
      measuredMs = Date.now() - enterStartMs;
      emitChange();
      return;
    }

    if (disposed || !active || epoch !== stepEpoch || signal.aborted) {
      return;
    }

    if (isPromiseLike<void | VkgTourStepRuntimePatch>(result)) {
      // 异步步骤：立刻派发 loading 状态，此时绝不启动倒计时
      emitChange();
      Promise.resolve(result).then(
        (patch) => {
          if (disposed || !active || epoch !== stepEpoch || signal.aborted) return;
          completeStepReady(step, clamped, stepEpoch, patch, Date.now() - enterStartMs);
        },
        (err) => {
          if (disposed || !active || epoch !== stepEpoch || signal.aborted || isAbortError(err)) {
            return;
          }
          status = 'error';
          errorMessage = formatError(err);
          loadingText = null;
          measuredMs = Date.now() - enterStartMs;
          emitChange();
        },
      );
      return;
    }

    // 同步步骤：立即完成就绪并按配置启计时，零微任务延迟，100% 向后兼容
    completeStepReady(step, clamped, stepEpoch, result, Date.now() - enterStartMs);
  };

  const start = (startIndex = 0) => {
    if (disposed || steps.length === 0) return;
    loopCountedForCurrentRun = false;
    enterStep(startIndex);
  };

  const next = () => {
    if (disposed || !active) return;
    if (index >= steps.length - 1) {
      exit('complete');
      return;
    }
    enterStep(index + 1);
  };

  const prev = () => {
    if (disposed || !active || index <= 0) return;
    enterStep(index - 1);
  };

  const goTo = (targetIndex: number) => {
    if (disposed || steps.length === 0) return;
    enterStep(targetIndex);
  };

  const retry = () => {
    if (disposed || !active || index < 0 || index >= steps.length) return;
    enterStep(index);
  };

  const pause = () => {
    if (disposed || !active || paused) return;
    if (status === 'ready' && autoDemo && stepDurationMs > 0) {
      const elapsed = Math.max(0, Date.now() - segmentStartMs);
      remainingMs = Math.max(0, remainingMs - elapsed);
      clearTimer();
    }
    if (actionPhaseTimer !== null || autoWaitForLock) {
      clearActionPhaseTimer();
      if (actionState === 'clicking') {
        actionState = 'guiding';
      }
    }
    paused = true;
    emitChange();
  };

  const resume = () => {
    if (disposed || !active || !paused) return;
    paused = false;
    const currentStep = index >= 0 ? (steps[index] ?? null) : null;
    if (status === 'ready' && currentStep) {
      if (autoDemo && stepDurationMs > 0) {
        if (remainingMs <= 0) {
          next();
          return;
        }
        scheduleTimer(remainingMs);
      } else if (autoDemo && currentStep.autoAction && actionState === 'guiding') {
        emitChange();
        startAutoActionSequence(currentStep, epoch);
        return;
      } else if (autoDemo && currentStep.autoAction && actionState === 'done') {
        beginPostActionHold(currentStep, epoch);
      }
    }
    emitChange();
  };

  const togglePause = () => {
    if (paused) resume();
    else pause();
  };

  const setAutoDemo = (enabled: boolean) => {
    if (disposed) return;
    const nextVal = Boolean(enabled);
    if (nextVal === autoDemo) return;
    autoDemo = nextVal;

    const currentStep = active && index >= 0 ? (steps[index] ?? null) : null;

    if (!autoDemo) {
      // 切回手动引导：立刻中止所有待触发的自动演播计时器
      clearAllTimers();
      stepDurationMs = 0;
      remainingMs = 0;
      paused = false;
      if (actionState === 'clicking') {
        actionState = 'guiding';
      }
      emitChange();
      return;
    }

    // 从手动切到自动演播
    if (active && status === 'ready' && currentStep) {
      paused = false;
      if (currentStep.autoAction && actionState === 'guiding') {
        emitChange();
        startAutoActionSequence(currentStep, epoch);
        return;
      }
      if (currentStep.autoAction && actionState === 'done') {
        beginPostActionHold(currentStep, epoch);
        emitChange();
        return;
      }
      if (!currentStep.autoAction && currentStep.duration > 0 && advanceTimer === null) {
        stepDurationMs = currentStep.duration * 1000;
        remainingMs = stepDurationMs;
        scheduleTimer(remainingMs);
      }
    }
    emitChange();
  };

  const toggleAutoDemo = () => {
    setAutoDemo(!autoDemo);
  };

  const triggerStepAction = (
    overrideAction?: (ctx: VkgTourEnterContext) => Promise<void | VkgTourStepRuntimePatch>,
  ): Promise<void> => {
    if (disposed || !active || status !== 'ready') return Promise.resolve();
    const step = steps[index];
    if (!step) return Promise.resolve();
    const fn = overrideAction ?? step.autoAction;
    if (!fn) return Promise.resolve();
    return executeStepAction(fn, epoch);
  };

  const skip = () => {
    if (disposed) return;
    exit('skip');
  };

  const resetSeen = () => {
    if (disposed) return;
    seenMemory = false;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(storageKey);
      }
    } catch {
      // 隐私模式下忽略存储异常。
    }
    emitChange();
  };

  const setSteps = (nextSteps: readonly VkgTourStep[]) => {
    if (disposed) return;
    steps = [...nextSteps];
    if (active) {
      if (steps.length === 0) {
        exit('complete');
        return;
      }
      if (index >= steps.length) {
        enterStep(steps.length - 1);
        return;
      }
    }
    emitChange();
  };

  const switchScenario = (scenarioId: string, startStep = 0) => {
    if (disposed) return;
    const target = scenarios.find((s) => s.id === scenarioId);
    if (!target) return;

    activeScenarioId = target.id;
    steps = [...target.steps];
    loopCountedForCurrentRun = false;
    autoDemo = Boolean(options.initialAutoDemo);

    if (steps.length === 0) {
      clearAllTimers();
      abortCurrent();
      epoch += 1;
      active = false;
      index = -1;
      paused = false;
      status = 'idle';
      errorMessage = null;
      loadingText = null;
      measuredMs = null;
      runtimePatches = [];
      actionState = 'idle';
      actionError = null;
      stepDurationMs = 0;
      remainingMs = 0;
      emitChange();
      return;
    }

    enterStep(startStep);
  };

  const syncScenariosPreservingPosition = (nextScenarios: readonly VkgTourScenario[]) => {
    const prevStepId = active && index >= 0 ? (steps[index]?.id ?? null) : null;
    scenarios = nextScenarios.map((s) => ({ ...s, steps: [...s.steps] }));
    const matched =
      (activeScenarioId ? scenarios.find((s) => s.id === activeScenarioId) : undefined) ??
      scenarios[0];
    if (matched) {
      activeScenarioId = matched.id;
      steps = [...matched.steps];
    } else {
      activeScenarioId = null;
      steps = [];
    }

    if (active) {
      if (steps.length === 0) {
        exit('complete');
        return false;
      }
      if (prevStepId) {
        const matchedIdx = steps.findIndex((s) => s.id === prevStepId);
        if (matchedIdx >= 0) {
          index = matchedIdx;
        } else if (index >= steps.length) {
          index = steps.length - 1;
        }
      } else if (index >= steps.length) {
        index = steps.length - 1;
      }
      if (status === 'loading') {
        loadingText = steps[index]?.loadingText ?? loadingText;
      }
    }
    return true;
  };

  const setScenarios = (nextScenarios: readonly VkgTourScenario[]) => {
    if (disposed) return;
    if (!syncScenariosPreservingPosition(nextScenarios)) return;
    emitChange();
  };

  const setLocale = (nextLocale: VkgLocale, nextScenarios?: readonly VkgTourScenario[]) => {
    if (disposed) return;
    locale = nextLocale;
    if (nextScenarios) {
      if (!syncScenariosPreservingPosition(nextScenarios)) return;
    }
    emitChange();
  };

  const getLocale = (): VkgLocale => locale;

  const markLoopCompleted = () => {
    if (disposed) return;
    completedLoops += 1;
    emitChange();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (disposed || !active || !listenEscape) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      exit('escape');
    }
  };

  const hasDocListener = listenEscape && typeof document !== 'undefined';
  if (hasDocListener) {
    document.addEventListener('keydown', onKeyDown);
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearAllTimers();
    abortCurrent();
    epoch += 1;
    if (hasDocListener && typeof document !== 'undefined') {
      document.removeEventListener('keydown', onKeyDown);
    }
    if (active) {
      active = false;
      index = -1;
      paused = false;
      status = 'idle';
      errorMessage = null;
      loadingText = null;
      measuredMs = null;
      runtimePatches = [];
      actionState = 'idle';
      actionError = null;
      stepDurationMs = 0;
      remainingMs = 0;
      options.onExit?.('dispose');
    }
  };

  return {
    start,
    next,
    prev,
    goTo,
    pause,
    resume,
    togglePause,
    skip,
    exit,
    isSeen,
    resetSeen,
    getState,
    getLocale,
    setLocale,
    setSteps,
    switchScenario,
    retry,
    setScenarios,
    markLoopCompleted,
    setAutoDemo,
    toggleAutoDemo,
    triggerStepAction,
    dispose,
  };
}
