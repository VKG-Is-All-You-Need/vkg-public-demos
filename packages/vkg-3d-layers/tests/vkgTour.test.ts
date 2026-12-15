import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  VKG_FLYWHEEL_NODES,
  VKG_FLYWHEEL_STAGE_ORDER,
  createTourController,
  getVkgFlywheelNodes,
  type VkgLocale,
  type VkgTourScenario,
  type VkgTourState,
  type VkgTourStep,
  type VkgTourStepRuntimePatch,
} from '../src/vkgTour';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

function createMockDocument() {
  const listeners = new Map<string, Set<(event: KeyboardEvent) => void>>();
  return {
    addEventListener(type: string, fn: (event: KeyboardEvent) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (event: KeyboardEvent) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatchKey(key: string) {
      let prevented = false;
      const event = {
        key,
        preventDefault() {
          prevented = true;
        },
      } as unknown as KeyboardEvent;
      for (const fn of [...(listeners.get('keydown') ?? [])]) fn(event);
      return prevented;
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

describe('createTourController', () => {
  let storage: ReturnType<typeof createMemoryStorage>;
  let mockDoc: ReturnType<typeof createMockDocument>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T00:00:00Z'));
    storage = createMemoryStorage();
    mockDoc = createMockDocument();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('document', mockDoc);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const makeSteps = (enterLog: string[]): VkgTourStep[] => [
    {
      id: 's1',
      title: 'Step 1',
      text: 'Auto 10s',
      duration: 10,
      badge: '物理',
      enter: () => {
        enterLog.push('s1');
      },
    },
    {
      id: 's2',
      title: 'Step 2',
      text: 'Manual interactive',
      duration: 0,
      badge: '手动',
      enter: () => {
        enterLog.push('s2');
      },
    },
    {
      id: 's3',
      title: 'Step 3',
      text: 'Auto 5s',
      duration: 5,
      enter: () => {
        enterLog.push('s3');
      },
    },
  ];

  it('supports start, next, prev, goTo, auto-advance, and marks localStorage on completion', () => {
    const enterLog: string[] = [];
    const stepEvents: [string, number][] = [];
    const exitReasons: string[] = [];
    const states: VkgTourState[] = [];

    const ctrl = createTourController({
      storageKey: 'test-tour-seen',
      steps: makeSteps(enterLog),
      initialAutoDemo: true,
      onStep: (step, idx) => stepEvents.push([step.id, idx]),
      onExit: (reason) => exitReasons.push(reason),
      onChange: (state) => states.push(state),
    });

    expect(ctrl.isSeen()).toBe(false);
    expect(ctrl.getState()).toMatchObject({
      active: false,
      index: -1,
      total: 3,
      step: null,
      paused: false,
      progress: 0,
      seen: false,
    });

    ctrl.start();
    expect(enterLog).toEqual(['s1']);
    expect(stepEvents).toEqual([['s1', 0]]);
    expect(ctrl.getState()).toMatchObject({ active: true, index: 0, progress: 0 });

    // Auto-advance after 10s to manual step s2
    vi.advanceTimersByTime(10000);
    expect(enterLog).toEqual(['s1', 's2']);
    expect(ctrl.getState()).toMatchObject({ active: true, index: 1 });

    // Manual step (duration: 0) must NOT auto-advance even after 60s
    vi.advanceTimersByTime(60000);
    expect(ctrl.getState().index).toBe(1);
    expect(enterLog).toEqual(['s1', 's2']);

    // prev() goes back to s1; prev() at 0 is no-op
    ctrl.prev();
    expect(ctrl.getState().index).toBe(0);
    ctrl.prev();
    expect(ctrl.getState().index).toBe(0);

    // goTo jumps directly to s3 (clamping out-of-range indices)
    ctrl.goTo(99);
    expect(ctrl.getState().index).toBe(2);

    // next() on last step completes tour & marks seen in localStorage
    ctrl.next();
    expect(ctrl.getState().active).toBe(false);
    expect(exitReasons).toEqual(['complete']);
    expect(ctrl.isSeen()).toBe(true);
    expect(storage.getItem('test-tour-seen')).toBe('1');
    expect(states.at(-1)?.seen).toBe(true);

    // resetSeen clears persistence
    ctrl.resetSeen();
    expect(ctrl.isSeen()).toBe(false);
    expect(storage.getItem('test-tour-seen')).toBeNull();

    ctrl.dispose();
  });

  it('freezes remaining duration & progress on pause() and continues cleanly on resume()', () => {
    const enterLog: string[] = [];
    const ctrl = createTourController({
      storageKey: 'pause-tour',
      steps: makeSteps(enterLog),
      initialAutoDemo: true,
    });

    ctrl.start(0); // 10s step
    vi.advanceTimersByTime(4000);
    expect(ctrl.getState().progress).toBeCloseTo(0.4, 3);

    ctrl.pause();
    expect(ctrl.getState().paused).toBe(true);
    expect(ctrl.getState().progress).toBeCloseTo(0.4, 3);

    // Advancing 30s while paused must not advance step or progress
    vi.advanceTimersByTime(30000);
    expect(ctrl.getState().index).toBe(0);
    expect(ctrl.getState().progress).toBeCloseTo(0.4, 3);

    // Resume should advance in the remaining 6000ms (not reset to 10000ms)
    ctrl.togglePause();
    expect(ctrl.getState().paused).toBe(false);
    vi.advanceTimersByTime(5999);
    expect(ctrl.getState().index).toBe(0);
    expect(ctrl.getState().progress).toBeCloseTo(0.9999, 3);

    vi.advanceTimersByTime(1);
    expect(ctrl.getState().index).toBe(1);

    ctrl.dispose();
  });

  it('disables auto-advance when reducedMotion is true', () => {
    const enterLog: string[] = [];
    const ctrl = createTourController({
      storageKey: 'reduced-tour',
      steps: makeSteps(enterLog),
      reducedMotion: true,
    });

    ctrl.start(0);
    vi.advanceTimersByTime(60000);
    expect(ctrl.getState().index).toBe(0);
    ctrl.next();
    expect(ctrl.getState().index).toBe(1);

    ctrl.dispose();
  });

  it('handles Escape key exit when active and respects listenEscape: false', () => {
    const reasons: string[] = [];
    const ctrl = createTourController({
      storageKey: 'esc-tour',
      steps: makeSteps([]),
      onExit: (r) => reasons.push(r),
    });

    expect(mockDoc.listenerCount('keydown')).toBe(1);

    // Escape while inactive does nothing
    expect(mockDoc.dispatchKey('Escape')).toBe(false);
    expect(reasons).toEqual([]);

    // Escape while active exits with 'escape' and marks seen
    ctrl.start(0);
    expect(mockDoc.dispatchKey('Escape')).toBe(true);
    expect(ctrl.getState().active).toBe(false);
    expect(reasons).toEqual(['escape']);
    expect(ctrl.isSeen()).toBe(true);

    ctrl.dispose();
    expect(mockDoc.listenerCount('keydown')).toBe(0);

    // listenEscape: false attaches no listener
    const ctrlNoEsc = createTourController({
      storageKey: 'no-esc-tour',
      steps: makeSteps([]),
      listenEscape: false,
      onExit: (r) => reasons.push(r),
    });
    expect(mockDoc.listenerCount('keydown')).toBe(0);
    ctrlNoEsc.start(0);
    expect(mockDoc.dispatchKey('Escape')).toBe(false);
    expect(ctrlNoEsc.getState().active).toBe(true);
    ctrlNoEsc.dispose();
  });

  it('gracefully handles throwing localStorage (privacy mode) without throwing', () => {
    vi.stubGlobal('localStorage', {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
      removeItem() {
        throw new Error('SecurityError');
      },
    });

    const reasons: string[] = [];
    const ctrl = createTourController({
      storageKey: 'private-tour',
      steps: makeSteps([]),
      onExit: (r) => reasons.push(r),
    });

    expect(ctrl.isSeen()).toBe(false);
    ctrl.start(0);
    expect(() => ctrl.skip()).not.toThrow();
    expect(reasons).toEqual(['skip']);
    // Session memory fallback remembers seen even when localStorage throws
    expect(ctrl.isSeen()).toBe(true);
    expect(() => ctrl.resetSeen()).not.toThrow();
    expect(ctrl.isSeen()).toBe(false);

    ctrl.dispose();
  });

  it('supports dynamic setSteps and idempotent dispose() that clears timers and listeners', () => {
    const enterLog: string[] = [];
    const reasons: string[] = [];
    const ctrl = createTourController({
      storageKey: 'dispose-tour',
      steps: makeSteps(enterLog),
      onExit: (r) => reasons.push(r),
    });

    ctrl.start(0);
    ctrl.setSteps([
      {
        id: 'only',
        title: 'Only',
        text: 'One step',
        duration: 8,
        enter: () => {
          enterLog.push('only');
        },
      },
    ]);
    expect(ctrl.getState().total).toBe(1);
    expect(ctrl.getState().index).toBe(0);

    // Dispose while active clears timer, removes listener, fires onExit('dispose'), does not mark seen
    ctrl.dispose();
    expect(mockDoc.listenerCount('keydown')).toBe(0);
    expect(reasons).toEqual(['dispose']);
    expect(ctrl.isSeen()).toBe(false);

    // Advancing timers after dispose must not trigger anything
    vi.advanceTimersByTime(60000);
    expect(enterLog).toEqual(['s1']);

    // Idempotent second dispose & subsequent operations are safe no-ops
    expect(() => {
      ctrl.dispose();
      ctrl.start(0);
      ctrl.next();
      ctrl.prev();
      ctrl.pause();
      ctrl.resume();
      ctrl.skip();
      ctrl.retry();
      ctrl.switchScenario('none');
      ctrl.setScenarios([]);
      ctrl.markLoopCompleted();
      ctrl.setSteps([]);
      ctrl.setAutoDemo(true);
      ctrl.toggleAutoDemo();
      void ctrl.triggerStepAction();
    }).not.toThrow();
    expect(reasons).toEqual(['dispose']);
  });

  // ── Item #117 新增：异步防竞态、等待中暂停、失败重试、多剧本与 5 环飞轮 ──

  it('waits in loading without starting countdown until async enter() resolves, then merges runtime patch', async () => {
    let resolveStep!: (patch: VkgTourStepRuntimePatch) => void;
    const step1Promise = new Promise<VkgTourStepRuntimePatch>((resolve) => {
      resolveStep = resolve;
    });

    const onStepCalls: string[] = [];
    const ctrl = createTourController({
      storageKey: 'async-tour',
      initialAutoDemo: true,
      steps: [
        {
          id: 'async-1',
          title: '热切中',
          text: '初始描述',
          duration: 6,
          flywheelStage: 'reason',
          loadingText: '原业务库继续服务，查询层正在切换…',
          agentBanner: { status: 'info', text: '静态占位' },
          enter: () => step1Promise,
        },
        {
          id: 'sync-2',
          title: '下一步',
          text: '完成',
          duration: 0,
          flywheelStage: 'act',
        },
      ],
      onStep: (step) => onStepCalls.push(step.id),
    });

    ctrl.start(0);
    expect(ctrl.getState()).toMatchObject({
      active: true,
      index: 0,
      status: 'loading',
      loadingText: '原业务库继续服务，查询层正在切换…',
      progress: 0,
      measuredMs: null,
      flywheelStage: 'reason',
    });
    expect(onStepCalls).toEqual([]);

    // 即使等待 20s（远超 duration=6s），在 loading 期间绝不自动跳步，progress 保持 0
    vi.advanceTimersByTime(20000);
    expect(ctrl.getState().index).toBe(0);
    expect(ctrl.getState().status).toBe('loading');
    expect(ctrl.getState().progress).toBe(0);

    // 异步回执到达：置 ready、合并动态 banner/metrics/text，并从零启动 6s 倒计时
    resolveStep({
      agentBanner: { status: 'executed', text: '实时联邦查询完成' },
      metrics: [{ label: '耗时', value: '142 ms', tone: 'ok' }],
      text: '实时更新后的业务结论',
      measuredMs: 142,
    });
    await Promise.resolve();

    expect(ctrl.getState()).toMatchObject({
      index: 0,
      status: 'ready',
      loadingText: null,
      measuredMs: 142,
      progress: 0,
      runtimeBanner: { status: 'executed', text: '实时联邦查询完成' },
      runtimeMetrics: [{ label: '耗时', value: '142 ms', tone: 'ok' }],
    });
    expect(ctrl.getState().step?.text).toBe('实时更新后的业务结论');
    expect(onStepCalls).toEqual(['async-1']);

    // 从零计时 5999ms 仍停留在第 0 步，满 6000ms 后推进至第 1 步
    vi.advanceTimersByTime(5999);
    expect(ctrl.getState().index).toBe(0);
    vi.advanceTimersByTime(1);
    expect(ctrl.getState().index).toBe(1);
    expect(ctrl.getState().status).toBe('ready');

    ctrl.dispose();
  });

  it('aborts in-flight async enter() and discards stale late responses on next(), switchScenario(), and Escape', async () => {
    let resolveA!: (patch: VkgTourStepRuntimePatch) => void;
    let signalA!: AbortSignal;
    let resolveEsc!: (patch: VkgTourStepRuntimePatch) => void;
    let signalEsc!: AbortSignal;

    const scenarios: VkgTourScenario[] = [
      {
        id: 'sc-a',
        label: '剧本 A',
        summary: 'A',
        steps: [
          {
            id: 'a1',
            title: 'A1',
            text: 'A1',
            duration: 5,
            enter: ({ signal }) => {
              signalA = signal;
              return new Promise<VkgTourStepRuntimePatch>((r) => {
                resolveA = r;
              });
            },
          },
          {
            id: 'a2',
            title: 'A2',
            text: 'A2',
            duration: 5,
            enter: ({ signal }) => {
              signalEsc = signal;
              return new Promise<VkgTourStepRuntimePatch>((r) => {
                resolveEsc = r;
              });
            },
          },
        ],
      },
      {
        id: 'sc-b',
        label: '剧本 B',
        summary: 'B',
        steps: [
          {
            id: 'b1',
            title: 'B1',
            text: 'B1 正常内容',
            duration: 0,
            agentBanner: { status: 'info', text: 'B1 横幅' },
          },
        ],
      },
    ];

    const ctrl = createTourController({
      storageKey: 'race-tour',
      scenarios,
      initialScenarioId: 'sc-a',
    });

    // 1. A1 仍在 loading 时切换剧本至 sc-b
    ctrl.start(0);
    expect(signalA.aborted).toBe(false);
    ctrl.switchScenario('sc-b', 0);
    expect(signalA.aborted).toBe(true);
    expect(ctrl.getState()).toMatchObject({
      activeScenarioId: 'sc-b',
      index: 0,
      status: 'ready',
      runtimeBanner: { status: 'info', text: 'B1 横幅' },
    });

    // 迟到的 A1 回执 resolve 后必须被静默丢弃，绝不污染 sc-b 状态
    resolveA({
      agentBanner: { status: 'blocked', text: '陈旧的 A1 回执' },
      text: '被污染',
    });
    await Promise.resolve();
    expect(ctrl.getState()).toMatchObject({
      activeScenarioId: 'sc-b',
      status: 'ready',
      runtimeBanner: { status: 'info', text: 'B1 横幅' },
    });
    expect(ctrl.getState().step?.text).toBe('B1 正常内容');

    // 2. 在 sc-a 的 a1 loading 时直接点 next() 跳至 a2，a1 收到 abort 且迟到 reject 不污染 a2
    let rejectStale!: (reason?: unknown) => void;
    let signalNext!: AbortSignal;
    const nextRaceCtrl = createTourController({
      storageKey: 'race-next-tour',
      steps: [
        {
          id: 'step-a',
          title: 'A',
          text: 'A',
          duration: 5,
          enter: ({ signal }) => {
            signalNext = signal;
            return new Promise<VkgTourStepRuntimePatch>((_resolve, reject) => {
              rejectStale = reject;
            });
          },
        },
        {
          id: 'step-b',
          title: 'B',
          text: 'B 正常',
          duration: 0,
          agentBanner: { status: 'executed', text: 'B 就绪' },
        },
      ],
    });
    nextRaceCtrl.start(0);
    expect(signalNext.aborted).toBe(false);
    nextRaceCtrl.next();
    expect(signalNext.aborted).toBe(true);
    expect(nextRaceCtrl.getState()).toMatchObject({
      index: 1,
      status: 'ready',
      runtimeBanner: { status: 'executed', text: 'B 就绪' },
    });
    rejectStale(new Error('迟到的网络超时'));
    await Promise.resolve();
    expect(nextRaceCtrl.getState()).toMatchObject({
      index: 1,
      status: 'ready',
      errorMessage: null,
      runtimeBanner: { status: 'executed', text: 'B 就绪' },
    });
    nextRaceCtrl.dispose();

    // 3. 切回 sc-a 进入 a2，在 a2 pending 时按 Escape 退出，迟到回执同样必须被丢弃
    ctrl.switchScenario('sc-a', 1);
    expect(ctrl.getState().status).toBe('loading');
    expect(signalEsc.aborted).toBe(false);
    mockDoc.dispatchKey('Escape');
    expect(signalEsc.aborted).toBe(true);
    expect(ctrl.getState().active).toBe(false);

    resolveEsc({ agentBanner: { status: 'executed', text: '退出后迟到回执' } });
    await Promise.resolve();
    expect(ctrl.getState()).toMatchObject({
      active: false,
      status: 'idle',
      runtimeBanner: null,
    });

    ctrl.dispose();
  });

  it('preserves paused=true when pause() is called during loading, and starts full duration only after resume()', async () => {
    let resolveLoad!: (patch: VkgTourStepRuntimePatch) => void;
    const ctrl = createTourController({
      storageKey: 'pause-loading-tour',
      initialAutoDemo: true,
      steps: [
        {
          id: 'p1',
          title: '异步步',
          text: '等待中暂停',
          duration: 8,
          enter: () =>
            new Promise<VkgTourStepRuntimePatch>((r) => {
              resolveLoad = r;
            }),
        },
        { id: 'p2', title: '下一步', text: 'done', duration: 0 },
      ],
    });

    ctrl.start(0);
    expect(ctrl.getState().status).toBe('loading');
    ctrl.pause();
    expect(ctrl.getState().paused).toBe(true);

    resolveLoad({ agentBanner: { status: 'executed', text: '已就绪' } });
    await Promise.resolve();

    // 进入 ready 后仍保持暂停，绝不自动推进
    expect(ctrl.getState()).toMatchObject({
      index: 0,
      status: 'ready',
      paused: true,
      progress: 0,
      runtimeBanner: { status: 'executed', text: '已就绪' },
    });
    vi.advanceTimersByTime(30000);
    expect(ctrl.getState().index).toBe(0);
    expect(ctrl.getState().progress).toBe(0);

    // 调用 resume() 后按完整 8s 倒计时推进
    ctrl.resume();
    expect(ctrl.getState().paused).toBe(false);
    vi.advanceTimersByTime(7999);
    expect(ctrl.getState().index).toBe(0);
    vi.advanceTimersByTime(1);
    expect(ctrl.getState().index).toBe(1);

    ctrl.dispose();
  });

  it('stops on status=error when async enter() rejects and succeeds on retry() with fresh epoch', async () => {
    let attempts = 0;
    const seenEpochs: number[] = [];

    const ctrl = createTourController({
      storageKey: 'retry-tour',
      initialAutoDemo: true,
      steps: [
        {
          id: 'flaky',
          title: '后端写入',
          text: '模拟一次失败后重试成功',
          duration: 5,
          enter: async ({ epoch }) => {
            attempts++;
            seenEpochs.push(epoch);
            if (attempts === 1) throw new Error('Ontop 端点暂时不可达');
            return {
              agentBanner: { status: 'executed', text: '重试成功，写回已落库' },
              measuredMs: 95,
            };
          },
        },
        { id: 'after', title: '完成', text: 'ok', duration: 0 },
      ],
    });

    ctrl.start(0);
    await Promise.resolve();
    await Promise.resolve();

    expect(ctrl.getState()).toMatchObject({
      active: true,
      index: 0,
      status: 'error',
      errorMessage: 'Ontop 端点暂时不可达',
    });

    // 错误态下绝不自动跳步
    vi.advanceTimersByTime(20000);
    expect(ctrl.getState().index).toBe(0);
    expect(ctrl.getState().status).toBe('error');

    // retry() 重新执行，epoch 递增并成功进入 ready
    ctrl.retry();
    await Promise.resolve();
    await Promise.resolve();

    expect(attempts).toBe(2);
    expect(seenEpochs[1]).toBeGreaterThan(seenEpochs[0]);
    expect(ctrl.getState()).toMatchObject({
      index: 0,
      status: 'ready',
      errorMessage: null,
      measuredMs: 95,
      runtimeBanner: { status: 'executed', text: '重试成功，写回已落库' },
    });

    // 恢复正常自动推进
    vi.advanceTimersByTime(5000);
    expect(ctrl.getState().index).toBe(1);

    ctrl.dispose();
  });

  it('tracks multi-scenario summaries, flywheel completedLoops without double-counting, and exports 5 flywheel nodes', () => {
    expect(VKG_FLYWHEEL_STAGE_ORDER).toEqual(['sense', 'reason', 'guard', 'act', 'evolve']);
    expect(VKG_FLYWHEEL_NODES).toHaveLength(5);
    expect(VKG_FLYWHEEL_NODES.map((n) => n.id)).toEqual(VKG_FLYWHEEL_STAGE_ORDER);
    expect(VKG_FLYWHEEL_NODES.map((n) => n.index)).toEqual([1, 2, 3, 4, 5]);
    // 5 个节点角度按 72° 均匀分布
    for (let i = 1; i < VKG_FLYWHEEL_NODES.length; i++) {
      expect(VKG_FLYWHEEL_NODES[i].angleDeg - VKG_FLYWHEEL_NODES[i - 1].angleDeg).toBe(72);
    }

    const scenarios: VkgTourScenario[] = [
      {
        id: 'loop-1',
        label: '闭环剧本',
        tag: '5 环',
        summary: '完整闭环',
        steps: [
          { id: 's1', title: '感知', text: '1', duration: 0, flywheelStage: 'sense' },
          { id: 's2', title: '反哺', text: '2', duration: 0, flywheelStage: 'evolve' },
        ],
      },
      {
        id: 'loop-2',
        label: '热切剧本',
        summary: '中段含 evolve',
        steps: [
          { id: 'e1', title: '热切', text: '1', duration: 0, flywheelStage: 'evolve' },
          { id: 'e2', title: '收尾', text: '2', duration: 0, flywheelStage: 'act' },
        ],
      },
    ];

    const ctrl = createTourController({
      storageKey: 'flywheel-tour',
      scenarios,
      initialScenarioId: 'loop-1',
    });

    expect(ctrl.getState().scenarios).toEqual([
      { id: 'loop-1', label: '闭环剧本', tag: '5 环', summary: '完整闭环', stepCount: 2 },
      { id: 'loop-2', label: '热切剧本', tag: undefined, summary: '中段含 evolve', stepCount: 2 },
    ]);
    expect(ctrl.getState().completedLoops).toBe(0);

    ctrl.start(0);
    expect(ctrl.getState().flywheelStage).toBe('sense');
    expect(ctrl.getState().completedLoops).toBe(0);

    // 走到最后一步且 flywheelStage==='evolve' 进入 ready 时自动 +1
    ctrl.next();
    expect(ctrl.getState().flywheelStage).toBe('evolve');
    expect(ctrl.getState().completedLoops).toBe(1);

    // 结束整套剧本不应重复 +1
    ctrl.next();
    expect(ctrl.getState().active).toBe(false);
    expect(ctrl.getState().completedLoops).toBe(1);

    // 切换至剧本 2（evolve 在第 1 步，收尾在第 2 步）：走完剧本后自动 +1 -> 2
    ctrl.switchScenario('loop-2', 0);
    expect(ctrl.getState().completedLoops).toBe(1);
    ctrl.next();
    expect(ctrl.getState().completedLoops).toBe(1);
    ctrl.next(); // complete
    expect(ctrl.getState().completedLoops).toBe(2);

    // 手动 markLoopCompleted() 再 +1 -> 3
    ctrl.markLoopCompleted();
    expect(ctrl.getState().completedLoops).toBe(3);

    // setScenarios 动态替换剧本列表
    ctrl.setScenarios([scenarios[0]]);
    expect(ctrl.getState().scenarios).toHaveLength(1);
    expect(ctrl.getState().activeScenarioId).toBe('loop-1');

    ctrl.dispose();
  });

  // ── Item #120 新增：单飞锁防重入、自动模拟演播 (autoDemo) 与切步竞态保护 ──

  it('enforces single-flight lock across overlapping CTA/button triggers and persists lock across step/scenario switches until settlement', async () => {
    let step1Calls = 0;
    let step2Calls = 0;
    let resolveStep1!: (patch: VkgTourStepRuntimePatch) => void;
    let resolveStep2!: (patch: VkgTourStepRuntimePatch) => void;

    const scenarios: VkgTourScenario[] = [
      {
        id: 'sc-main',
        label: '主剧本',
        summary: '单飞锁测试',
        steps: [
          {
            id: 'act-1',
            title: '合规写回 TIE-32',
            text: '手动模式下不自动执行，等待点击原按钮或 CTA',
            duration: 10, // 即便给了 duration，手动模式交互步也不得自动跳步
            targetSelector: '[data-tour-target="action-tie32"]',
            ctaLabel: '立即执行：合规转供 TIE-32',
            agentBanner: { status: 'info', text: '步骤 1 待执行' },
            autoAction: () => {
              step1Calls += 1;
              return new Promise<VkgTourStepRuntimePatch>((r) => {
                resolveStep1 = r;
              });
            },
          },
          {
            id: 'act-2',
            title: '第二动作',
            text: '步骤 2 初始描述',
            duration: 0,
            targetSelector: '[data-tour-target="action-v11"]',
            ctaLabel: '热切 v1.1',
            agentBanner: { status: 'info', text: '步骤 2 待执行' },
            autoAction: () => {
              step2Calls += 1;
              return new Promise<VkgTourStepRuntimePatch>((r) => {
                resolveStep2 = r;
              });
            },
          },
        ],
      },
      {
        id: 'sc-alt',
        label: '备用剧本',
        summary: '切剧本锁保持',
        steps: [
          {
            id: 'alt-1',
            title: '备用动作',
            text: '备用',
            duration: 0,
            autoAction: async () => {
              step2Calls += 10;
            },
          },
        ],
      },
    ];

    const ctrl = createTourController({
      storageKey: 'single-flight-tour',
      scenarios,
      initialScenarioId: 'sc-main',
    });

    ctrl.start(0);
    // 手动模式：进入 ready + guiding，不自动执行、不自动跳步
    expect(ctrl.getState()).toMatchObject({
      active: true,
      index: 0,
      status: 'ready',
      autoDemo: false,
      actionState: 'guiding',
      actionBusy: false,
      actionError: null,
    });
    vi.advanceTimersByTime(60000);
    expect(ctrl.getState().index).toBe(0);
    expect(step1Calls).toBe(0);

    // 模拟原业务按钮与卡片 CTA 并发重叠触发：只写一次！
    const pCta = ctrl.triggerStepAction();
    const pOrigBtn = ctrl.triggerStepAction();
    expect(step1Calls).toBe(1);
    expect(ctrl.getState()).toMatchObject({
      actionState: 'running',
      actionBusy: true,
    });

    // 执行中途切步到 act-2：单飞锁必须持续持有（actionBusy 仍为 true），拒绝重入！
    ctrl.next();
    expect(ctrl.getState()).toMatchObject({
      index: 1,
      status: 'ready',
      actionState: 'guiding',
      actionBusy: true,
      runtimeBanner: { status: 'info', text: '步骤 2 待执行' },
    });
    await ctrl.triggerStepAction();
    expect(step2Calls).toBe(0);

    // 切剧本也必须继续持有单飞锁
    ctrl.switchScenario('sc-alt', 0);
    expect(ctrl.getState().actionBusy).toBe(true);
    await ctrl.triggerStepAction();
    expect(step2Calls).toBe(0);

    // 切回 sc-main 的第 1 步（act-2），结算旧的 step1 Promise：锁释放且过期回执绝不污染 act-2
    ctrl.switchScenario('sc-main', 1);
    resolveStep1({
      agentBanner: { status: 'executed', text: '旧步骤 1 过期回执' },
      text: '被污染的文案',
    });
    await Promise.all([pCta, pOrigBtn]);

    expect(ctrl.getState()).toMatchObject({
      activeScenarioId: 'sc-main',
      index: 1,
      actionState: 'guiding',
      actionBusy: false,
      runtimeBanner: { status: 'info', text: '步骤 2 待执行' },
    });
    expect(ctrl.getState().step?.text).toBe('步骤 2 初始描述');

    // 锁释放后，现在触发 act-2 可正常执行一次；完成后再次点击不重复写
    const p2 = ctrl.triggerStepAction();
    expect(step2Calls).toBe(1);
    expect(ctrl.getState()).toMatchObject({ actionState: 'running', actionBusy: true });
    resolveStep2({
      agentBanner: { status: 'evolved', text: 'v1.1 热切完成' },
      metrics: [{ label: '停服', value: '0 ms', tone: 'ok' }],
      measuredMs: 120,
    });
    await p2;

    expect(ctrl.getState()).toMatchObject({
      actionState: 'done',
      actionBusy: false,
      measuredMs: 120,
      runtimeBanner: { status: 'evolved', text: 'v1.1 热切完成' },
      runtimeMetrics: [{ label: '停服', value: '0 ms', tone: 'ok' }],
    });
    // 手动模式 done 后不自动跳步，重复触发也不重复写
    await ctrl.triggerStepAction();
    expect(step2Calls).toBe(1);
    vi.advanceTimersByTime(60000);
    expect(ctrl.getState().index).toBe(1);

    ctrl.dispose();
  });

  it('runs full autoDemo lifecycle (guiding -> clicking -> running -> done + postActionHold progress -> next) and respects pause', async () => {
    let actionCalls = 0;
    let resolveAction!: (patch: VkgTourStepRuntimePatch) => void;
    const actionStates: string[] = [];

    const ctrl = createTourController({
      storageKey: 'autodemo-lifecycle-tour',
      steps: [
        {
          id: 'auto-step-1',
          title: '自动演播交互步',
          text: '等待引导与自动点击',
          duration: 0,
          targetSelector: '[data-tour-target="action-tie32"]',
          ctaLabel: '合规转供 TIE-32',
          autoAction: () => {
            actionCalls += 1;
            return new Promise<VkgTourStepRuntimePatch>((r) => {
              resolveAction = r;
            });
          },
        },
        {
          id: 'final-step',
          title: '闭环完成',
          text: '已进入下一步',
          duration: 0,
        },
      ],
      onChange: (st) => {
        if (st.active && st.index === 0) {
          actionStates.push(st.actionState);
        }
      },
    });

    ctrl.setAutoDemo(true);
    expect(ctrl.getState().autoDemo).toBe(true);

    ctrl.start(0);
    expect(ctrl.getState()).toMatchObject({
      index: 0,
      status: 'ready',
      actionState: 'guiding',
      actionBusy: false,
      timerDurationMs: 0,
      progress: 0,
    });

    // 1. guiding 等待默认 autoActionDelayMs = 1800ms
    vi.advanceTimersByTime(1799);
    expect(ctrl.getState().actionState).toBe('guiding');
    expect(actionCalls).toBe(0);

    vi.advanceTimersByTime(1);
    expect(ctrl.getState().actionState).toBe('clicking');
    expect(actionCalls).toBe(0);

    // 2. clicking 等待默认 clickAnimMs = 450ms
    vi.advanceTimersByTime(449);
    expect(ctrl.getState().actionState).toBe('clicking');
    expect(actionCalls).toBe(0);

    vi.advanceTimersByTime(1);
    expect(ctrl.getState()).toMatchObject({
      actionState: 'running',
      actionBusy: true,
      timerDurationMs: 0,
      progress: 0,
    });
    expect(actionCalls).toBe(1);

    // 3. 等待 autoAction 回执期间绝不提前跳步
    vi.advanceTimersByTime(20000);
    expect(ctrl.getState().index).toBe(0);
    expect(ctrl.getState().actionState).toBe('running');

    // 4. autoAction 结算 -> 合并 patch，置 done，启动默认 postActionHoldMs = 4200ms 停留进度计时
    resolveAction({
      agentBanner: { status: 'executed', text: 'TIE-32 转供完成' },
      metrics: [{ label: '负载', value: '76%', tone: 'ok' }],
      measuredMs: 310,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(ctrl.getState()).toMatchObject({
      index: 0,
      actionState: 'done',
      actionBusy: false,
      timerDurationMs: 4200,
      progress: 0,
      runtimeBanner: { status: 'executed', text: 'TIE-32 转供完成' },
    });

    // 停留过半（2100ms）：进度条同步反映 50% 停留进度
    vi.advanceTimersByTime(2100);
    expect(ctrl.getState().progress).toBeCloseTo(0.5, 2);
    expect(ctrl.getState().index).toBe(0);

    // 停留期间暂停：绝不自动跳步，进度冻结
    ctrl.pause();
    expect(ctrl.getState().paused).toBe(true);
    vi.advanceTimersByTime(30000);
    expect(ctrl.getState().index).toBe(0);
    expect(ctrl.getState().progress).toBeCloseTo(0.5, 2);

    // 续播后继续剩余 2100ms 并推进至下一步
    ctrl.resume();
    vi.advanceTimersByTime(2099);
    expect(ctrl.getState().index).toBe(0);
    vi.advanceTimersByTime(1);
    expect(ctrl.getState().index).toBe(1);
    expect(ctrl.getState().step?.id).toBe('final-step');

    expect(actionStates).toContain('guiding');
    expect(actionStates).toContain('clicking');
    expect(actionStates).toContain('running');
    expect(actionStates).toContain('done');

    ctrl.dispose();
  });

  it('halts on actionState=error on failure without auto-advancing, supports live autoDemo toggling and reducedMotion 0ms click', async () => {
    let attempts = 0;
    const ctrl = createTourController({
      storageKey: 'autodemo-error-tour',
      initialAutoDemo: true,
      steps: [
        {
          id: 'flaky-action',
          title: '动作容错',
          text: '首次失败后可重试',
          duration: 0,
          autoActionDelayMs: 500,
          clickAnimMs: 200,
          postActionHoldMs: 1000,
          autoAction: async () => {
            attempts += 1;
            if (attempts === 1) throw new Error('SCADA 写回超时');
            return { agentBanner: { status: 'executed', text: '重试成功' } };
          },
        },
        { id: 'next-step', title: '下一步', text: 'ok', duration: 0 },
      ],
    });

    ctrl.start(0);
    vi.advanceTimersByTime(700); // 500 guiding + 200 clicking -> running -> rejects
    await Promise.resolve();
    await Promise.resolve();

    expect(attempts).toBe(1);
    expect(ctrl.getState()).toMatchObject({
      index: 0,
      status: 'ready',
      actionState: 'error',
      actionError: 'SCADA 写回超时',
      actionBusy: false,
      timerDurationMs: 0,
    });

    // 失败后绝不自动跳步
    vi.advanceTimersByTime(60000);
    expect(ctrl.getState().index).toBe(0);
    expect(ctrl.getState().actionState).toBe('error');

    // 手动重试成功后恢复自动演播停留并推进
    await ctrl.triggerStepAction();
    expect(attempts).toBe(2);
    expect(ctrl.getState()).toMatchObject({
      index: 0,
      actionState: 'done',
      actionError: null,
      timerDurationMs: 1000,
      runtimeBanner: { status: 'executed', text: '重试成功' },
    });
    vi.advanceTimersByTime(1000);
    expect(ctrl.getState().index).toBe(1);
    ctrl.dispose();

    // 验证从手动平滑切到 autoDemo=true 以及切回 autoDemo=false 立即中止计时器 + reducedMotion 0ms click
    let liveCalls = 0;
    const liveCtrl = createTourController({
      storageKey: 'autodemo-live-toggle',
      reducedMotion: true,
      steps: [
        {
          id: 'live-1',
          title: '实时切换',
          text: '测试',
          duration: 0,
          autoActionDelayMs: 1000,
          clickAnimMs: 450,
          postActionHoldMs: 800,
          autoAction: async () => {
            liveCalls += 1;
          },
        },
        { id: 'live-2', title: '完成', text: 'done', duration: 0 },
      ],
    });

    liveCtrl.start(0);
    expect(liveCtrl.getState()).toMatchObject({ autoDemo: false, actionState: 'guiding' });

    // 手动模式切到 autoDemo=true，平滑启动 1000ms 延迟
    liveCtrl.toggleAutoDemo();
    expect(liveCtrl.getState().autoDemo).toBe(true);
    vi.advanceTimersByTime(500);
    expect(liveCalls).toBe(0);

    // 切回手动模式：立即中止待触发计时器，即使再过 10s 也不触发
    liveCtrl.toggleAutoDemo();
    expect(liveCtrl.getState().autoDemo).toBe(false);
    vi.advanceTimersByTime(10000);
    expect(liveCalls).toBe(0);

    // 再次开启 autoDemo=true：reducedMotion=true 时 clickAnimMs 缩短为 0ms，1000ms 到达即刻触发！
    liveCtrl.setAutoDemo(true);
    vi.advanceTimersByTime(1000);
    await Promise.resolve();
    await Promise.resolve();
    expect(liveCalls).toBe(1);
    expect(liveCtrl.getState().actionState).toBe('done');
    vi.advanceTimersByTime(800);
    expect(liveCtrl.getState().index).toBe(1);

    liveCtrl.dispose();
  });

  it('cancels pending autoDemo timers and discards stale in-flight action responses on step switch and Escape', async () => {
    let step1Calls = 0;
    let step1Signal!: AbortSignal;
    let rejectStep1!: (err: unknown) => void;
    let step2Calls = 0;

    const ctrl = createTourController({
      storageKey: 'autodemo-race-tour',
      initialAutoDemo: true,
      steps: [
        {
          id: 'r1',
          title: 'R1',
          text: 'R1',
          duration: 0,
          autoActionDelayMs: 1000,
          clickAnimMs: 400,
          autoAction: ({ signal }) => {
            step1Calls += 1;
            step1Signal = signal;
            return new Promise<VkgTourStepRuntimePatch>((_r, reject) => {
              rejectStep1 = reject;
            });
          },
        },
        {
          id: 'r2',
          title: 'R2',
          text: 'R2 正常文案',
          duration: 0,
          autoActionDelayMs: 1200,
          clickAnimMs: 300,
          agentBanner: { status: 'info', text: 'R2 正常横幅' },
          autoAction: async () => {
            step2Calls += 1;
          },
        },
      ],
    });

    // 1. 在 guiding 阶段直接按 Escape：待发计时器取消，永不触发 R1 动作
    ctrl.start(0);
    vi.advanceTimersByTime(500);
    mockDoc.dispatchKey('Escape');
    expect(ctrl.getState().active).toBe(false);
    vi.advanceTimersByTime(10000);
    expect(step1Calls).toBe(0);

    // 2. 重新启动，等待 R1 进入 running（已发出请求），再切步到 R2
    ctrl.start(0);
    vi.advanceTimersByTime(1400);
    expect(step1Calls).toBe(1);
    expect(step1Signal.aborted).toBe(false);
    expect(ctrl.getState()).toMatchObject({ actionState: 'running', actionBusy: true });

    ctrl.next();
    expect(step1Signal.aborted).toBe(true);
    expect(ctrl.getState()).toMatchObject({
      index: 1,
      actionState: 'guiding',
      actionBusy: true,
      runtimeBanner: { status: 'info', text: 'R2 正常横幅' },
    });

    // R1 过期 reject 到达：释放单飞锁但绝不把 R2 置为 error 或覆盖横幅
    rejectStep1(new Error('R1 迟到网络错误'));
    await Promise.resolve();
    await Promise.resolve();

    expect(ctrl.getState()).toMatchObject({
      index: 1,
      actionState: 'guiding',
      actionError: null,
      actionBusy: false,
      runtimeBanner: { status: 'info', text: 'R2 正常横幅' },
    });

    // 在 R2 进入 clicking 期间按 Escape 退出，R2 动作不应执行
    vi.advanceTimersByTime(1250);
    expect(ctrl.getState().actionState).toBe('clicking');
    mockDoc.dispatchKey('Escape');
    expect(ctrl.getState().active).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(step2Calls).toBe(0);

    ctrl.dispose();
  });

  it('waits for async enter() before starting autoDemo guiding delay and respects pause during clicking and running', async () => {
    let resolveEnter!: () => void;
    let resolveAction!: (patch: VkgTourStepRuntimePatch) => void;
    let actionCalls = 0;

    const ctrl = createTourController({
      storageKey: 'autodemo-async-enter-pause',
      initialAutoDemo: true,
      steps: [
        {
          id: 'async-guided',
          title: '异步进入 + 自动动作',
          text: '先等 enter 就绪，再走 guiding -> clicking -> running -> done',
          duration: 0,
          autoActionDelayMs: 1000,
          clickAnimMs: 300,
          postActionHoldMs: 2000,
          enter: () =>
            new Promise<void>((r) => {
              resolveEnter = r;
            }),
          autoAction: () => {
            actionCalls += 1;
            return new Promise<VkgTourStepRuntimePatch>((r) => {
              resolveAction = r;
            });
          },
        },
        { id: 'done-step', title: '完成', text: 'ok', duration: 0 },
      ],
    });

    ctrl.start(0);
    expect(ctrl.getState()).toMatchObject({ status: 'loading', actionState: 'idle' });

    // enter 尚未就绪前绝不启动 autoActionDelayMs
    vi.advanceTimersByTime(10000);
    expect(actionCalls).toBe(0);
    expect(ctrl.getState().status).toBe('loading');

    // enter 就绪后才进入 guiding 并从零等待 1000ms
    resolveEnter();
    await Promise.resolve();
    await Promise.resolve();
    expect(ctrl.getState()).toMatchObject({ status: 'ready', actionState: 'guiding' });

    vi.advanceTimersByTime(1000);
    expect(ctrl.getState().actionState).toBe('clicking');

    // clicking 期间暂停：立即取消点击计时并回退到 guiding，绝不触发 autoAction
    ctrl.pause();
    expect(ctrl.getState()).toMatchObject({ paused: true, actionState: 'guiding' });
    vi.advanceTimersByTime(10000);
    expect(actionCalls).toBe(0);

    // 续播后重新走完 guiding(1000) + clicking(300) -> running
    ctrl.resume();
    vi.advanceTimersByTime(1300);
    expect(actionCalls).toBe(1);
    expect(ctrl.getState()).toMatchObject({ actionState: 'running', actionBusy: true });

    // running 期间暂停，并在暂停态下回执到达：置 done 但绝不自动跳步
    ctrl.pause();
    resolveAction({ agentBanner: { status: 'executed', text: '暂停态回执已合并' } });
    await Promise.resolve();
    await Promise.resolve();
    expect(ctrl.getState()).toMatchObject({
      index: 0,
      paused: true,
      actionState: 'done',
      actionBusy: false,
      timerDurationMs: 2000,
      progress: 0,
      runtimeBanner: { status: 'executed', text: '暂停态回执已合并' },
    });
    vi.advanceTimersByTime(30000);
    expect(ctrl.getState().index).toBe(0);

    // 续播后完整停留 2000ms 才推进至下一步
    ctrl.resume();
    vi.advanceTimersByTime(1999);
    expect(ctrl.getState().index).toBe(0);
    vi.advanceTimersByTime(1);
    expect(ctrl.getState().index).toBe(1);

    ctrl.dispose();
  });

  it('supports live setLocale() mid-tour preserving countdown, pause, loading state, and runtime patches without re-firing enter() or autoAction()', async () => {
    const zhFlywheel = getVkgFlywheelNodes('zh');
    const enFlywheel = getVkgFlywheelNodes('en');
    expect(zhFlywheel.map((n) => n.label)).toEqual([
      '感知触发',
      '语义认知',
      '红线决策',
      '受控执行',
      '数据反哺',
    ]);
    expect(enFlywheel.map((n) => n.label)).toEqual([
      'Sense',
      'Reason',
      'Guard',
      'Act',
      'Evolve',
    ]);

    let enter1Calls = 0;
    let action2Calls = 0;
    let resolveLoad!: (patch: VkgTourStepRuntimePatch) => void;

    const makeScenarios = (loc: VkgLocale): VkgTourScenario[] => [
      {
        id: 'main',
        label: loc === 'en' ? 'Main Loop' : '主闭环',
        summary: loc === 'en' ? 'Summary EN' : '中文简介',
        steps: [
          {
            id: 'step-countdown',
            title: loc === 'en' ? 'Step 1 EN' : '第 1 步 中文',
            text: loc === 'en' ? 'Auto 10s EN' : '自动 10 秒 中文',
            duration: 10,
            flywheelStage: 'sense',
            enter: () => {
              enter1Calls += 1;
              return {
                agentBanner: {
                  status: 'triggered',
                  text: loc === 'en' ? 'Initial EN' : '初始中文',
                },
                projectForLocale: (targetLoc) => ({
                  agentBanner: {
                    status: 'triggered',
                    text: targetLoc === 'en' ? 'Projected EN' : '投影中文',
                  },
                  metrics: [
                    {
                      label: targetLoc === 'en' ? 'Outage' : '失电',
                      value: targetLoc === 'en' ? '11 buses' : '11 处',
                      tone: 'danger',
                    },
                  ],
                }),
              };
            },
          },
          {
            id: 'step-guided',
            title: loc === 'en' ? 'Step 2 EN' : '第 2 步 中文',
            text: loc === 'en' ? 'Guided EN' : '引导 中文',
            duration: 0,
            flywheelStage: 'act',
            targetSelector: '[data-tour-target="action-tie32"]',
            targetHint: loc === 'en' ? 'Click TIE-32 EN' : '点击 TIE-32 中文',
            ctaLabel: loc === 'en' ? 'Execute TIE-32' : '执行 TIE-32',
            autoAction: async () => {
              action2Calls += 1;
              return {
                agentBanner: { status: 'executed', text: 'Done ZH' },
                projectForLocale: (targetLoc) => ({
                  agentBanner: {
                    status: 'executed',
                    text: targetLoc === 'en' ? 'Action Done EN' : '动作完成 中文',
                  },
                }),
              };
            },
          },
          {
            id: 'step-loading',
            title: loc === 'en' ? 'Step 3 EN' : '第 3 步 中文',
            text: loc === 'en' ? 'Loading EN' : '加载 中文',
            duration: 5,
            loadingText: loc === 'en' ? 'Loading EN...' : '正在加载 中文...',
            enter: () =>
              new Promise<VkgTourStepRuntimePatch>((r) => {
                resolveLoad = r;
              }),
          },
        ],
      },
    ];

    const ctrl = createTourController({
      storageKey: 'locale-mid-tour',
      locale: 'zh',
      initialAutoDemo: true,
      scenarios: makeScenarios('zh'),
    });

    ctrl.start(0);
    expect(enter1Calls).toBe(1);
    expect(ctrl.getState().locale).toBe('zh');
    expect(ctrl.getState().runtimeBanner?.text).toBe('投影中文');

    // Advance 4s into 10s countdown, then switch locale to 'en'
    vi.advanceTimersByTime(4000);
    ctrl.setLocale('en', makeScenarios('en'));
    expect(enter1Calls).toBe(1); // MUST NOT re-fire enter()
    expect(ctrl.getState()).toMatchObject({
      locale: 'en',
      index: 0,
      status: 'ready',
      paused: false,
      runtimeBanner: { status: 'triggered', text: 'Projected EN' },
      runtimeMetrics: [{ label: 'Outage', value: '11 buses', tone: 'danger' }],
    });
    expect(ctrl.getState().step?.title).toBe('Step 1 EN');
    expect(ctrl.getState().progress).toBeCloseTo(0.4, 2);

    // Pause, switch back to 'zh' and back to 'en' — countdown must stay paused
    ctrl.pause();
    ctrl.setLocale('zh', makeScenarios('zh'));
    expect(ctrl.getState().paused).toBe(true);
    expect(ctrl.getState().runtimeBanner?.text).toBe('投影中文');
    ctrl.setLocale('en', makeScenarios('en'));
    expect(ctrl.getState().paused).toBe(true);
    expect(ctrl.getState().runtimeBanner?.text).toBe('Projected EN');

    // Resume and confirm remaining 6000ms advances to step 2
    ctrl.resume();
    vi.advanceTimersByTime(5999);
    expect(ctrl.getState().index).toBe(0);
    vi.advanceTimersByTime(1);
    expect(ctrl.getState().index).toBe(1);

    // Step 2: execute autoAction, then switch locale zh -> en -> zh without re-firing autoAction!
    await ctrl.triggerStepAction();
    expect(action2Calls).toBe(1);
    expect(ctrl.getState().actionState).toBe('done');
    expect(ctrl.getState().runtimeBanner?.text).toBe('Action Done EN');

    ctrl.setLocale('zh', makeScenarios('zh'));
    expect(action2Calls).toBe(1);
    expect(ctrl.getState().actionState).toBe('done');
    expect(ctrl.getState().runtimeBanner?.text).toBe('动作完成 中文');
    expect(ctrl.getState().step?.ctaLabel).toBe('执行 TIE-32');

    // Step 3: switch locale while status === 'loading' updates loadingText without aborting
    ctrl.next();
    expect(ctrl.getState().status).toBe('loading');
    expect(ctrl.getState().loadingText).toBe('正在加载 中文...');
    ctrl.setLocale('en', makeScenarios('en'));
    expect(ctrl.getState().status).toBe('loading');
    expect(ctrl.getState().loadingText).toBe('Loading EN...');

    resolveLoad({
      projectForLocale: (targetLoc) => ({
        agentBanner: {
          status: 'info',
          text: targetLoc === 'en' ? 'Loaded EN' : '加载完成 中文',
        },
      }),
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(ctrl.getState().status).toBe('ready');
    expect(ctrl.getState().runtimeBanner?.text).toBe('Loaded EN');

    ctrl.dispose();
  });

  it('defaults to Manual mode (autoDemo=false), never auto-advances timed steps by default, and resets to Manual on switchScenario/exit', async () => {
    const scenarios: VkgTourScenario[] = [
      {
        id: 'sc-1',
        label: 'Scenario 1',
        summary: 'First',
        steps: [
          { id: 'a1', title: 'A1', text: 'Timed 5s', duration: 5 },
          { id: 'a2', title: 'A2', text: 'Timed 5s', duration: 5 },
        ],
      },
      {
        id: 'sc-2',
        label: 'Scenario 2',
        summary: 'Second',
        steps: [{ id: 'b1', title: 'B1', text: 'Timed 5s', duration: 5 }],
      },
    ];

    const ctrl = createTourController({
      storageKey: 'manual-default-tour',
      locale: 'zh',
      scenarios,
      listenEscape: false,
    });

    expect(ctrl.getState().autoDemo).toBe(false);
    ctrl.start(0);
    expect(ctrl.getState()).toMatchObject({
      active: true,
      autoDemo: false,
      index: 0,
      timerDurationMs: 0,
      progress: 0,
    });

    // Advancing 30s must NOT auto-advance when autoDemo is false
    await vi.advanceTimersByTimeAsync(30000);
    expect(ctrl.getState().index).toBe(0);
    expect(ctrl.getState().autoDemo).toBe(false);

    // Manual navigation works cleanly
    ctrl.next();
    expect(ctrl.getState().index).toBe(1);
    ctrl.prev();
    expect(ctrl.getState().index).toBe(0);
    ctrl.goTo(1);
    expect(ctrl.getState().index).toBe(1);

    // Opting into Auto Play activates timed countdown
    ctrl.setAutoDemo(true);
    expect(ctrl.getState().autoDemo).toBe(true);
    expect(ctrl.getState().timerDurationMs).toBe(5000);

    // Switching scenarios resets autoDemo back to Manual default
    ctrl.switchScenario('sc-2', 0);
    expect(ctrl.getState().autoDemo).toBe(false);
    expect(ctrl.getState().timerDurationMs).toBe(0);

    // Enabling Auto Play again then exiting/reopening resets back to Manual default
    ctrl.setAutoDemo(true);
    expect(ctrl.getState().autoDemo).toBe(true);
    ctrl.skip();
    expect(ctrl.getState().active).toBe(false);
    expect(ctrl.getState().autoDemo).toBe(false);
    ctrl.start(0);
    expect(ctrl.getState().autoDemo).toBe(false);

    ctrl.dispose();
  });

  it('keeps manual guided step actionable when autoAction returns keepActionable=true, while autoDemo still completes', async () => {
    let calls = 0;
    const ctrl = createTourController({
      storageKey: 'keep-actionable-tour',
      initialAutoDemo: false,
      reducedMotion: true,
      listenEscape: false,
      steps: [
        {
          id: 'step-undo',
          title: 'Undo Step',
          text: 'Needs prerequisite',
          duration: 0,
          targetSelector: '[data-tour-target="undo"]',
          postActionHoldMs: 500,
          autoAction: async () => {
            calls += 1;
            if (calls === 1) {
              return {
                keepActionable: true,
                agentBanner: { status: 'info', text: 'Prerequisite missing' },
              };
            }
            return {
              agentBanner: { status: 'executed', text: 'Rollback completed' },
            };
          },
        },
        { id: 'step-end', title: 'Done', text: 'Done', duration: 0 },
      ],
    });

    ctrl.start(0);
    expect(ctrl.getState().actionState).toBe('guiding');

    // First manual trigger returns keepActionable=true -> stays 'guiding'
    await ctrl.triggerStepAction();
    expect(calls).toBe(1);
    expect(ctrl.getState().actionState).toBe('guiding');
    expect(ctrl.getState().runtimeBanner?.text).toBe('Prerequisite missing');

    // Second manual trigger completes normally -> moves to 'done'
    await ctrl.triggerStepAction();
    expect(calls).toBe(2);
    expect(ctrl.getState().actionState).toBe('done');
    expect(ctrl.getState().runtimeBanner?.text).toBe('Rollback completed');

    // In autoDemo mode, keepActionable still marks 'done' and schedules postActionHoldMs advance
    calls = 0;
    ctrl.goTo(0);
    ctrl.setAutoDemo(true);
    await vi.advanceTimersByTimeAsync(1800);
    await Promise.resolve();
    expect(calls).toBe(1);
    expect(ctrl.getState().actionState).toBe('done');
    await vi.advanceTimersByTimeAsync(500);
    expect(ctrl.getState().index).toBe(1);

    ctrl.dispose();
  });
});
