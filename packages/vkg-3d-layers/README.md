# `vkg-3d-layers` — 可复用 3D VKG 四层引擎

本包从参考项目 [`VKG-Is-All-You-Need`](https://github.com/VKG-Is-All-You-Need/vkg-is-all-you-need.github.io)（固定 commit **`9b4614b`**）忠实提炼并泛化而来，作为 npm workspace 共享包供工业 Demo（`grid` / `netops` / `water` / `factory` 及未来新增 Demo）直接导入复用，各 Demo 仅需编写极薄的业务 Adapter。

## 源码对照与出处（commit `9b4614b`）

| 本包文件 | 源自 `vkg-is-all-you-need.github.io @ 9b4614b` | 保留的核心能力 |
| :--- | :--- | :--- |
| `src/tokens.css` | `src/styles/tokens.css` | 深曜石 `#07080a` / 暖纸白 `#f6f5f1`、冰川青 `#49bbdd`、琥珀金 `#e6c07b` 全套设计变量 |
| `src/util.ts` | `src/scripts/three/util.ts` | `clamp01`、`easeInOut`、`easeOut`、`damp`、`escapeHtml`、`rectOutline`、`createBeamTexture` |
| `src/stage.ts` | `src/scripts/three/stage.ts` | `EffectComposer` + `UnrealBloomPass` + `Line2` + HTML 3D Pins + 相机飞行 + 拾取 + 按可见性启停循环（最小向后兼容扩展：暴露 `pinLayer`、`PinView` 支持 `'physical'`、订阅返回取消函数） |
| `src/vkgTypes.ts` | 泛化自 `geo/scene.ts` & `city/scene.ts` | 三份只读数据契约（`VkgLayerConfig` / `VkgQueryOverlay` / `VkgSelectionChain`）、多剧本异步与动作引导 Tour 契约（`VkgTourScenario` / `VkgTourStep` / `VkgTourActionState` / `VkgTourEnterContext` / `VkgTourStepRuntimePatch` / `VkgTourState`）、DOM 聚光引导契约（`VkgGuideTargetOptions` / `VkgTourGuideOverlay`）、5 环数据飞轮契约（`VkgFlywheelStage` / `VkgFlywheelNodeMeta`）与 `VkgLayerEngine` 句柄 |
| `src/vkgLayers.ts` | `three/world.ts` + `city/scene.ts` (L1157–1795, L2313–2445, L2653–2716) + `geo/scene.ts` (L45–96, L139–295, L458–680, L769–885) | 四层平台与角标、三层叠盘数据库柱体、两行本体类布局、背景暗点 `InstancedMesh`、10-pass 排斥布局、跨源融合外环 `haloGeometry`、拱形关系曲线、四阶段查询时间轴 `[0, 0.9, 1.8, 2.6]` + `240` 粒子持续回流、点选对应链、防压扁 Y 轴反向缩放补偿、雾距随 `mix` 调节、`updateConfig` 动态演化、`tour()` 逐层/定点 1800ms 镜头飞行 + `.pin-marker` 与 `setInsets()` |
| `src/vkgTour.ts` | `src/scripts/city/controller.ts` (L1560–1816, L1895) | 框架无关多剧本异步防竞态 Tour 状态机与交互动作调度（`epoch` + `AbortSignal` 丢弃迟到回执、异步 `loading` 等就绪后再从零计时、手动引导 / `autoDemo` 自动模拟演播切换、`guiding → clicking → running → done(postActionHoldMs) → next()` 全周期、跨切步持久单飞锁 `actionBusy` 防重入、`triggerStepAction()`、`retry()`、`VKG_FLYWHEEL_NODES` 5 环飞轮与 `completedLoops` 闭环计数、`localStorage` 首访兜底、`Esc` 退出与幂等 `dispose()`） |
| `src/vkgGuide.ts` | 新增独立 DOM 聚光引导模块 | 框架无关纯 TS/DOM 聚光与动画引导浮层 `createTourGuideOverlay()`（`position: fixed; inset: 0; pointer-events: none; z-index: 90`、首次切换 `scrollIntoView`、`resize`/`scroll`(capture)/`ResizeObserver` 实时跟踪、脉冲高亮框 `.vkg-guide-ring`、XSS 安全自动避边气泡 `.vkg-guide-tip`、SVG 贝塞尔虚线箭头 `.vkg-guide-arrow`、`clicking` 阶段虚拟光标滑行 `.vkg-guide-cursor` 与点击波纹 `.vkg-guide-ripple`、`reducedMotion` 静态降级、缺目标安全返回 `false`、幂等 `clear()`/`dispose()`） |
| `src/vkgLayers.css` | `src/styles/explorer.css` + `src/components/city/CityExplorer.astro` (L1253–1330, L1508–1520, L1699–1870) | 去除 Astro `:global()`，限定在 `:is(.vkg-xp, .xp)` 容器内（含高权重暗/浅双主题 `.tour-actions button.tour-*` 高对比度按钮、`.tour-mode-toggle`、`.tour-cta`、多剧本卡片 `.tour-scenarios` / `.tour-banner` / `.tour-metrics` / `.tour-status` / `.tour-retry`、加宽防裁切 `.vkg-flywheel` 5 环飞轮浮卡、`.is-touring` 周边柔淡与 `.pin-marker` 脉动光环）以及全局 `.vkg-guide-*` 聚光引导双主题与静态降级样式 |

## Workspace 导出清单（`vkg-3d-layers`）

各 Demo 在 `package.json` 中声明 `"vkg-3d-layers": "1.0.0"`，即可由 Vite 直接消费以下 TS 源码与 CSS 样式入口（切勿在各 Demo 内复制或分叉核心几何与导览状态机）：

```text
packages/vkg-3d-layers/src/
├── index.ts         # 统一聚合导出
├── tokens.css       # 设计令牌 ('vkg-3d-layers/tokens.css')
├── stage.ts         # Three.js 舞台 ('vkg-3d-layers/stage')
├── util.ts          # 数学与光束工具 ('vkg-3d-layers/util')
├── vkgTypes.ts      # 类型契约 ('vkg-3d-layers/vkgTypes')
├── vkgLayers.ts     # 四层引擎 ('vkg-3d-layers/vkgLayers')
├── vkgTour.ts       # 多剧本导览与 5 环飞轮 ('vkg-3d-layers/vkgTour')
├── vkgGuide.ts      # DOM 聚光引导浮层 ('vkg-3d-layers/vkgGuide')
└── vkgLayers.css    # 导览与飞轮样式 ('vkg-3d-layers/vkgLayers.css')
```

对应的 Three.js 锁定版本：`"three": "0.186.1"`、`"@types/three": "0.186.0"`。

## React + 物理场景极简接入示例

`createVkgLayerEngine` 挂载在现有 `Stage` 上，不重复创建 `WebGLRenderer`，通过 `onMixChange` 与底层物理资产无缝联动（例如随分层展开将物理设备高度压缩至 `0.3` 倍）：

```tsx
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import 'vkg-3d-layers/tokens.css';
import 'vkg-3d-layers/vkgLayers.css';
import { createStage } from 'vkg-3d-layers/stage';
import { PALETTE, VKG_FLAT_SCALE, createVkgLayerEngine } from 'vkg-3d-layers/vkgLayers';
import type { VkgLayerConfig, VkgLayerEngine, VkgQueryOverlay, VkgView } from 'vkg-3d-layers/vkgTypes';

export function IndustrialVkgViewport({
  config,
  query,
  view,
  mode,
}: {
  config: VkgLayerConfig;
  query: VkgQueryOverlay | null;
  view: VkgView;
  mode: 'day' | 'night';
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const pinLayerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<VkgLayerEngine | null>(null);
  const [phase, setPhase] = useState(-1);

  useEffect(() => {
    const viewport = viewportRef.current!;
    const pinLayer = pinLayerRef.current!;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const stage = createStage(viewport, pinLayer, { reducedMotion });

    // 1. 搭建业务物理场景（示例：厂区设备网格）
    const assets: { mesh: THREE.Mesh; height: number }[] = [];
    const device = new THREE.Mesh(
      new THREE.BoxGeometry(40, 50, 40),
      new THREE.MeshStandardMaterial({ color: 0x456072 }),
    );
    device.position.set(0, 25, 0);
    stage.scene.add(device);
    assets.push({ mesh: device, height: 50 });

    // 2. 挂载 VKG 四层引擎，联动压缩物理资产高度
    const engine = createVkgLayerEngine(stage, config, {
      onPhase: setPhase,
      onInfo: (target) => console.info('Clicked VKG element:', target),
      onMixChange: (mix) => {
        const scale = 1 - (1 - VKG_FLAT_SCALE) * mix; // 1.0 → 0.3
        for (const item of assets) {
          item.mesh.scale.y = scale;
          item.mesh.position.y = (item.height * scale) / 2;
        }
      },
    });
    engineRef.current = engine;

    // 同步物理背景与光照
    const palette = PALETTE[mode];
    stage.scene.background = new THREE.Color(palette.background);
    stage.fog.color.set(palette.background);
    stage.hemi.color.set(palette.hemiSky);
    stage.hemi.groundColor.set(palette.hemiGround);
    stage.hemi.intensity = palette.hemi;
    stage.sun.color.set(palette.sun);
    stage.sun.intensity = palette.sunIntensity;

    return () => {
      engine.dispose();
      engineRef.current = null;
      stage.dispose();
    };
  }, []);

  // 动态本体演化（v1.0 ↔ v1.1）与数据源开关同步
  useEffect(() => {
    engineRef.current?.updateConfig(config);
  }, [config]);

  // 视图切换与查询叠加
  useEffect(() => {
    engineRef.current?.setView(view);
  }, [view]);

  useEffect(() => {
    engineRef.current?.setMode(mode);
  }, [mode]);

  useEffect(() => {
    engineRef.current?.showQuery(query, { replay: true });
  }, [query]);

  return (
    <div className="vkg-xp" data-view={view}>
      <div className="stage is-ready">
        <div className="viewport" ref={viewportRef}>
          <div className="pins" ref={pinLayerRef} />
        </div>
        <ol className="steps">
          {['本体推理', '映射改写', '联邦 SQL', '返回结果'].map((label, i) => (
            <li
              key={label}
              className={i === phase ? 'is-current' : i < phase ? 'is-done' : undefined}
            >
              <span>{i + 1}</span>
              {label}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
```

## React 端 `.tour` 多剧本卡片、聚光引导 (`createTourGuideOverlay`) 与 `.vkg-flywheel` 5 环飞轮薄绑定示例（兼容 React 18 & 19）

在页面外层 `.stage` 挂 `className={tour.active ? 'stage is-ready is-touring' : 'stage is-ready'}`，周边可淡出侧栏加 `data-tour-hide`，交互按钮挂固定 `data-tour-target="..."`；导览期间 `.tour` 与 `.vkg-flywheel` 自动保持清晰可见，且当目标抽屉被收起时卡片内 `.tour-cta` 快捷主按钮仍可兜底执行：

```tsx
import { useEffect, useRef } from 'react';
import { createTourGuideOverlay } from 'vkg-3d-layers/vkgGuide';
import { VKG_FLYWHEEL_NODES, VKG_FLYWHEEL_STAGE_ORDER } from 'vkg-3d-layers/vkgTour';
import type {
  VkgFlywheelStage,
  VkgTourController,
  VkgTourGuideOverlay,
  VkgTourState,
} from 'vkg-3d-layers/vkgTypes';

export function VkgTourCard({
  ctrl,
  state,
  reducedMotion = false,
}: {
  ctrl: VkgTourController;
  state: VkgTourState;
  reducedMotion?: boolean;
}) {
  const barRef = useRef<HTMLSpanElement>(null);
  const guideRef = useRef<VkgTourGuideOverlay | null>(null);

  // 独立 DOM 聚光引导浮层生命周期绑定（绝不混入状态机）
  useEffect(() => {
    const overlay = createTourGuideOverlay();
    guideRef.current = overlay;
    return () => {
      overlay.dispose();
      guideRef.current = null;
    };
  }, []);

  useEffect(() => {
    const overlay = guideRef.current;
    if (!overlay) return;
    if (state.active && state.status === 'ready' && state.step?.targetSelector) {
      overlay.update({
        targetSelector: state.step.targetSelector,
        sourceSelector: '.tour',
        hint: state.step.targetHint,
        phase: state.actionState,
        reducedMotion,
      });
    } else {
      overlay.clear();
    }
  }, [state.active, state.status, state.step, state.actionState, reducedMotion]);

  // 顶部进度条：同步反映普通步 duration 与自动演播动作完成后 postActionHoldMs 停留进度
  useEffect(() => {
    const el = barRef.current;
    if (!el || !state.active || !state.step) return;
    const isLast = state.index === state.total - 1;
    el.style.transition = 'none';
    if (state.status !== 'ready') {
      el.style.width = '0%';
      return;
    }
    if (state.timerDurationMs <= 0) {
      el.style.width =
        isLast && (state.actionState === 'idle' || state.actionState === 'done') ? '100%' : '0%';
      return;
    }
    el.style.width = `${state.progress * 100}%`;
    if (!state.paused) {
      const remainingSec = Math.max(0, (state.timerDurationMs / 1000) * (1 - state.progress));
      void el.offsetWidth;
      el.style.transition = `width ${remainingSec.toFixed(3)}s linear`;
      el.style.width = '100%';
    }
  }, [
    state.active,
    state.actionState,
    state.index,
    state.paused,
    state.progress,
    state.status,
    state.step,
    state.timerDurationMs,
    state.total,
  ]);

  if (!state.active || !state.step) return null;

  const isLast = state.index === state.total - 1;
  const hasCta = Boolean(state.step.ctaLabel || state.step.autoAction);
  const baseCtaLabel = state.step.ctaLabel ?? '执行本步操作';
  const ctaText =
    state.actionState === 'running'
      ? `正在执行：${baseCtaLabel}…`
      : state.actionState === 'done'
        ? `✓ 已完成 · ${baseCtaLabel}`
        : state.actionState === 'error'
          ? `重试：${baseCtaLabel}`
          : baseCtaLabel;

  const canPause =
    state.status !== 'error' &&
    (state.status === 'loading' ||
      state.timerDurationMs > 0 ||
      Boolean(
        state.autoDemo &&
          state.step.autoAction &&
          (state.actionState === 'guiding' ||
            state.actionState === 'clicking' ||
            state.actionState === 'running'),
      ));

  return (
    <section className="tour" aria-live="polite">
      <div className="tour-progress" aria-hidden="true"><span ref={barRef} /></div>
      {state.scenarios.length > 1 && (
        <div className="tour-scenarios">
          {state.scenarios.map((sc) => (
            <button
              key={sc.id}
              type="button"
              className="tour-scenario-pill"
              aria-pressed={sc.id === state.activeScenarioId}
              onClick={() => ctrl.switchScenario(sc.id, 0)}
            >
              {sc.label}
              {sc.tag && <span className="tour-scenario-tag">{sc.tag}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="tour-head">
        <p className="tour-step">
          {state.index + 1} / {state.total}
          {state.step.badge && <span className="tour-badge">{state.step.badge}</span>}
        </p>
        <button
          type="button"
          className="tour-mode-toggle"
          aria-pressed={state.autoDemo}
          onClick={() => ctrl.toggleAutoDemo()}
        >
          {state.autoDemo ? '🎬 自动模拟' : '👆 手动引导'}
        </button>
      </div>
      <h3 className="tour-title">{state.step.title}</h3>
      <p className="tour-text">{state.step.text}</p>
      {state.runtimeBanner && (
        <div className="tour-banner" data-status={state.runtimeBanner.status}>
          {state.runtimeBanner.text}
        </div>
      )}
      {state.runtimeMetrics && state.runtimeMetrics.length > 0 && (
        <div className="tour-metrics">
          {state.runtimeMetrics.map((m) => (
            <span key={m.label} className="tour-metric" data-tone={m.tone ?? 'neutral'}>
              {m.label}
              <b>{m.value}</b>
            </span>
          ))}
        </div>
      )}
      {state.status === 'loading' && (
        <div className="tour-status" data-state="loading">
          {state.loadingText ?? '正在执行实时请求…'}
        </div>
      )}
      {state.status === 'error' && (
        <div className="tour-status" data-state="error">
          <span>{state.errorMessage}</span>
          <button type="button" className="tour-retry" onClick={() => ctrl.retry()}>重试</button>
        </div>
      )}
      {state.status === 'ready' && state.actionState === 'error' && (
        <div className="tour-status" data-state="error">
          <span>{state.actionError}</span>
          <button
            type="button"
            className="tour-retry"
            onClick={() => void ctrl.triggerStepAction()}
          >
            重试动作
          </button>
        </div>
      )}
      {hasCta && state.status === 'ready' && (
        <div className="tour-cta-row">
          <button
            type="button"
            className="tour-cta"
            data-state={state.actionState}
            disabled={
              state.actionBusy || state.actionState === 'running' || state.actionState === 'done'
            }
            onClick={() => void ctrl.triggerStepAction()}
          >
            {ctaText}
          </button>
        </div>
      )}
      <div className="tour-actions">
        <button type="button" className="tour-skip" onClick={() => ctrl.skip()}>跳过 (Esc)</button>
        <button type="button" className="tour-prev" disabled={state.index === 0} onClick={() => ctrl.prev()}>上一步</button>
        <button type="button" className="tour-pause" disabled={!canPause} aria-pressed={state.paused} onClick={() => ctrl.togglePause()}>{state.paused ? '继续' : '暂停'}</button>
        <button type="button" className="tour-next" onClick={() => ctrl.next()}>{isLast ? '开始探索' : '下一步'}</button>
      </div>
    </section>
  );
}

export function VkgFlywheelCard({
  stage,
  completedLoops,
  blocked,
  onSelectStage,
}: {
  stage: VkgFlywheelStage | null;
  completedLoops: number;
  blocked?: boolean;
  onSelectStage?: (stage: VkgFlywheelStage) => void;
}) {
  const activeIdx = stage ? VKG_FLYWHEEL_STAGE_ORDER.indexOf(stage) : -1;
  const activeNode = VKG_FLYWHEEL_NODES.find((n) => n.id === stage);
  return (
    <aside className="vkg-flywheel" aria-label="数据飞轮与业务闭环">
      <div className="vkg-flywheel-head">
        <span className="vkg-flywheel-title">数据飞轮 · 业务闭环</span>
        <span className="vkg-flywheel-loops">已完成 {completedLoops} 轮</span>
      </div>
      <svg className="vkg-flywheel-svg" viewBox="-22 -8 244 202">
        <circle className="vkg-flywheel-track" cx={100} cy={92} r={62} />
        <circle className="vkg-flywheel-track-flow" cx={100} cy={92} r={62} />
        <text className="vkg-flywheel-center" x={100} y={95}>
          {stage ? `STEP ${activeIdx + 1}/5` : 'VKG LOOP'}
        </text>
        {VKG_FLYWHEEL_NODES.map((node) => {
          const rad = (node.angleDeg * Math.PI) / 180;
          const x = 100 + 62 * Math.cos(rad);
          const y = 92 + 62 * Math.sin(rad);
          const stateCls =
            node.id === stage
              ? blocked && node.id === 'guard'
                ? 'is-blocked'
                : 'is-active'
              : activeIdx > node.index - 1 || completedLoops > 0
                ? 'is-done'
                : '';
          return (
            <g key={node.id} className={`vkg-flywheel-node ${stateCls}`} onClick={() => onSelectStage?.(node.id)}>
              <circle cx={x} cy={y} r={13} />
              <text className="vkg-fw-idx" x={x} y={y}>{node.index}</text>
              <text className="vkg-fw-label" x={x} y={y < 92 ? y - 18 : y + 23}>{node.label}</text>
            </g>
          );
        })}
      </svg>
      <p className="vkg-flywheel-caption">
        <b>{activeNode ? `${activeNode.index}. ${activeNode.label}` : '就绪'}</b>
        {activeNode ? activeNode.shortNote : '点击导览或飞轮节点查看 5 环闭环。'}
      </p>
    </aside>
  );
}
```

## 独立校验与运行

在 `packages/vkg-3d-layers/` 目录下执行：

```bash
npm install
npx tsc --noEmit    # 严格 TypeScript 类型检查
npm test            # Vitest 单元测试（四层引擎 / 动态演化 / 多剧本异步防竞态 Tour / 单飞动作锁 / 自动演播 / 聚光引导浮层 / 5 环飞轮 / XSS / dispose 幂等）
npm run build       # Vite 构建 harness 独立校验页
npm run dev         # 启动本地交互式校验台 (http://localhost:19090)
```
