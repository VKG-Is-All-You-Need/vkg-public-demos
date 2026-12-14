import '../src/tokens.css';
import '../src/vkgLayers.css';
import './harness.css';

import * as THREE from 'three';
import { createStage } from '../src/stage';
import { createTourGuideOverlay } from '../src/vkgGuide';
import { ACCENT, PALETTE, VKG_FLAT_SCALE, createVkgLayerEngine } from '../src/vkgLayers';
import {
  VKG_FLYWHEEL_NODES,
  VKG_FLYWHEEL_STAGE_ORDER,
  createTourController,
} from '../src/vkgTour';
import type {
  VkgClassSpec,
  VkgLayerConfig,
  VkgLayerEngine,
  VkgMode,
  VkgQueryOverlay,
  VkgSelectionChain,
  VkgSourceSpec,
  VkgTourEnterContext,
  VkgTourScenario,
  VkgTourState,
  VkgTourStepRuntimePatch,
  VkgView,
} from '../src/vkgTypes';

const BASE_SOURCES: VkgSourceSpec[] = [
  { id: 'scada', catalog: 'scada_ts', label: '实时遥测', color: '#49bbdd', enabled: true },
  { id: 'cmms', catalog: 'cmms_db', label: '工单台账', color: '#e6c07b', enabled: true },
  { id: 'gis', catalog: 'grid_gis', label: '空间拓扑', color: '#6fd08c', enabled: true },
];

const EVOLVED_SOURCE: VkgSourceSpec = {
  id: 'v2g_der',
  catalog: 'v2g_der_api',
  label: 'V2G 并网',
  color: '#f28cb1',
  enabled: true,
  isNew: true,
};

const BASE_CLASSES: VkgClassSpec[] = [
  { id: ':GridAsset', label: ':GridAsset', isParent: true },
  { id: ':Substation', label: ':Substation' },
  { id: ':Transformer', label: ':Transformer' },
  { id: ':Feeder', label: ':Feeder' },
  { id: ':FaultEvent', label: ':FaultEvent' },
];

const EVOLVED_CLASSES: VkgClassSpec[] = [
  ...BASE_CLASSES,
  { id: ':DERAsset', label: ':DERAsset', isParent: true, isNew: true },
  { id: ':V2GStation', label: ':V2GStation', isNew: true },
];

const BASE_SUBCLASSES: [string, string][] = [
  [':Substation', ':GridAsset'],
  [':Transformer', ':GridAsset'],
  [':Feeder', ':GridAsset'],
];

const EVOLVED_SUBCLASSES: [string, string][] = [
  ...BASE_SUBCLASSES,
  [':V2GStation', ':DERAsset'],
];

interface AssetSpec {
  id: string;
  label: string;
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  color: number;
  classes: string[];
  sources: string[];
  mapping: string;
}

const ASSETS: AssetSpec[] = [
  {
    id: 'sub-01',
    label: '城北 110kV 变电站',
    x: -240,
    z: -80,
    w: 76,
    h: 46,
    d: 58,
    color: 0x3a4a58,
    classes: [':Substation', ':GridAsset'],
    sources: ['gis', 'scada'],
    mapping: 'substation_map',
  },
  {
    id: 'tx-01',
    label: '主变 #T-01',
    x: -40,
    z: 40,
    w: 44,
    h: 54,
    d: 44,
    color: 0x456072,
    classes: [':Transformer', ':GridAsset'],
    sources: ['scada', 'cmms', 'gis'],
    mapping: 'transformer_map',
  },
  {
    id: 'fdr-07',
    label: '10kV 馈线 #F-07',
    x: 150,
    z: 90,
    w: 96,
    h: 24,
    d: 20,
    color: 0x4d626e,
    classes: [':Feeder', ':GridAsset'],
    sources: ['scada', 'gis'],
    mapping: 'feeder_map',
  },
  {
    id: 'ev-01',
    label: '光储充 V2G 站 #EV-01',
    x: 270,
    z: -40,
    w: 58,
    h: 34,
    d: 48,
    color: 0x6b4b63,
    classes: [':V2GStation', ':DERAsset'],
    sources: ['v2g_der', 'scada'],
    mapping: 'v2g_station_map',
  },
];

const QUERY_1: VkgQueryOverlay = {
  classes: [':GridAsset', ':Transformer', ':Substation', ':Feeder'],
  subclass: [
    [':Transformer', ':GridAsset'],
    [':Substation', ':GridAsset'],
  ],
  entities: [
    {
      id: 'sub-01',
      label: '城北 110kV 变电站',
      cls: ':Substation',
      classes: [':Substation', ':GridAsset'],
      sources: ['gis', 'scada'],
      mapping: 'substation_map',
      hit: true,
      anchor: { x: -240, z: -80, dataY: 16 },
    },
    {
      id: 'tx-01',
      label: '主变 #T-01 · 过载告警',
      cls: ':Transformer',
      classes: [':Transformer', ':GridAsset'],
      sources: ['scada', 'cmms', 'gis'],
      mapping: 'transformer_map',
      hit: true,
      anchor: { x: -40, z: 40, dataY: 18 },
    },
    {
      id: 'fdr-07',
      label: '10kV 馈线 #F-07',
      cls: ':Feeder',
      classes: [':Feeder', ':GridAsset'],
      sources: ['scada', 'gis'],
      mapping: 'feeder_map',
      hit: true,
      anchor: { x: 150, z: 90, dataY: 10 },
    },
  ],
  relations: [
    { from: 'sub-01', to: 'tx-01', label: ':feeds', hit: true },
    { from: 'tx-01', to: 'fdr-07', label: ':supplies', hit: true },
  ],
};

const QUERY_2_V11: VkgQueryOverlay = {
  classes: [':DERAsset', ':V2GStation', ':Transformer', ':GridAsset'],
  subclass: [
    [':V2GStation', ':DERAsset'],
    [':Transformer', ':GridAsset'],
  ],
  entities: [
    {
      id: 'tx-01',
      label: '主变 #T-01',
      cls: ':Transformer',
      classes: [':Transformer', ':GridAsset'],
      sources: ['scada', 'cmms'],
      mapping: 'transformer_map',
      hit: true,
      anchor: { x: -40, z: 40, dataY: 18 },
    },
    {
      id: 'ev-01',
      label: 'V2G 站 #EV-01 · 反向放电 320kW',
      cls: ':V2GStation',
      classes: [':V2GStation', ':DERAsset'],
      sources: ['v2g_der', 'scada', 'gis'],
      mapping: 'v2g_station_map',
      hit: true,
      anchor: { x: 270, z: -40, dataY: 12 },
    },
  ],
  relations: [{ from: 'ev-01', to: 'tx-01', label: ':relievesLoadOn', hit: true }],
};

// ── 初始化 Stage 与极简物理底盘 ──
const xpRoot = document.getElementById('xp-root')!;
const stageRoot = document.getElementById('stage-root')!;
const viewport = document.getElementById('viewport')!;
const pinLayer = document.getElementById('pin-layer')!;
const mixReadout = document.getElementById('mix-readout')!;
const infoReadout = document.getElementById('info-readout')!;
const tourSeenReadout = document.getElementById('tour-seen-readout')!;
const tourBox = document.getElementById('tour-box')!;
const tourBar = document.getElementById('tour-bar')!;
const tourScenariosEl = document.getElementById('tour-scenarios')!;
const tourStepEl = document.getElementById('tour-step')!;
const tourTitleEl = document.getElementById('tour-title')!;
const tourTextEl = document.getElementById('tour-text')!;
const tourBannerEl = document.getElementById('tour-banner')!;
const tourMetricsEl = document.getElementById('tour-metrics')!;
const tourStatusEl = document.getElementById('tour-status')!;
const tourModeToggleBtn = document.getElementById('tour-mode-toggle') as HTMLButtonElement;
const tourCtaRowEl = document.getElementById('tour-cta-row')!;
const tourCtaBtn = document.getElementById('tour-cta') as HTMLButtonElement;
const tourSkipBtn = document.getElementById('tour-skip') as HTMLButtonElement;
const tourPrevBtn = document.getElementById('tour-prev') as HTMLButtonElement;
const tourPauseBtn = document.getElementById('tour-pause') as HTMLButtonElement;
const tourNextBtn = document.getElementById('tour-next') as HTMLButtonElement;
const btnThemeQuick = document.getElementById('btn-theme-quick') as HTMLButtonElement;
const btnActionShacl = document.getElementById('btn-action-shacl') as HTMLButtonElement;
const btnActionTie32 = document.getElementById('btn-action-tie32') as HTMLButtonElement;
const btnActionV11 = document.getElementById('btn-action-v11') as HTMLButtonElement;
const flywheelLoopsEl = document.getElementById('flywheel-loops')!;
const flywheelSvgEl = document.getElementById('flywheel-svg')!;
const flywheelCaptionEl = document.getElementById('flywheel-caption')!;
const phaseList = Array.from(document.querySelectorAll<HTMLLIElement>('#phase-steps li'));

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const stage = createStage(viewport, pinLayer, { reducedMotion });

const physicalGroup = new THREE.Group();
stage.scene.add(physicalGroup);

const groundMat = new THREE.MeshStandardMaterial({ roughness: 1 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
physicalGroup.add(ground);

const grid = new THREE.GridHelper(1400, 28);
const gridMat = grid.material as THREE.LineBasicMaterial;
gridMat.transparent = true;
gridMat.opacity = 0.45;
grid.position.y = 0.1;
physicalGroup.add(grid);

const assetMeshes: { spec: AssetSpec; mesh: THREE.Mesh }[] = [];
for (const spec of ASSETS) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(spec.w, spec.h, spec.d),
    new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.72, metalness: 0.1 }),
  );
  mesh.position.set(spec.x, spec.h / 2, spec.z);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.assetId = spec.id;
  physicalGroup.add(mesh);
  assetMeshes.push({ spec, mesh });
}

let mode: VkgMode = 'night';
let view: VkgView = 'layers';
let evolved = false;
let sourcesState: VkgSourceSpec[] = BASE_SOURCES.map((s) => ({ ...s }));
let engine: VkgLayerEngine | null = null;

const applyPhysicalMode = (nextMode: VkgMode) => {
  const p = PALETTE[nextMode];
  stage.scene.background = new THREE.Color(p.background);
  stage.fog.color.set(p.background);
  groundMat.color.set(p.ground);
  gridMat.color.set(p.grid);
  stage.hemi.color.set(p.hemiSky);
  stage.hemi.groundColor.set(p.hemiGround);
  stage.hemi.intensity = p.hemi;
  stage.sun.color.set(p.sun);
  stage.sun.intensity = p.sunIntensity;
  stage.renderer.toneMappingExposure = p.exposure;
  stage.bloom.strength = p.bloom * 0.7;
  document.documentElement.dataset.theme = nextMode === 'day' ? 'light' : 'dark';
  btnThemeQuick.textContent = nextMode === 'day' ? '🌙 深色主题' : '☀ 浅色主题';
};

const updatePhaseSteps = (phase: number) => {
  for (const li of phaseList) {
    const idx = Number(li.dataset.phase);
    li.classList.toggle('is-current', idx === phase);
    li.classList.toggle('is-done', idx < phase);
  }
};

const buildConfig = (): VkgLayerConfig => ({
  bounds: {
    halfW: 530,
    halfD: 390,
  },
  sources: sourcesState,
  classes: evolved ? EVOLVED_CLASSES : BASE_CLASSES,
  subclasses: evolved ? EVOLVED_SUBCLASSES : BASE_SUBCLASSES,
  ambientAnchors: Array.from({ length: 48 }, (_, i) => ({
    id: `amb-${i}`,
    x: ((i % 8) - 3.5) * 120 + ((i * 37) % 40) - 20,
    z: (Math.floor(i / 8) - 2.5) * 110 + ((i * 23) % 30) - 15,
  })),
  mode,
  initialView: view,
  insets: { left: 300, right: 280, top: 64, bottom: 20 },
});

const mountEngine = () => {
  if (engine) engine.dispose();
  engine = createVkgLayerEngine(stage, buildConfig(), {
    onPhase: (phase) => {
      updatePhaseSteps(phase);
      infoReadout.textContent = `onPhase(${phase}) — 进入第 ${phase + 1} 阶段`;
    },
    onInfo: (target) => {
      infoReadout.textContent = `onInfo:\n${JSON.stringify(target, null, 2)}`;
    },
    onMixChange: (mix) => {
      mixReadout.textContent = mix.toFixed(2);
      const scale = 1 - (1 - VKG_FLAT_SCALE) * mix;
      for (const { spec, mesh } of assetMeshes) {
        mesh.scale.y = scale;
        mesh.position.y = (spec.h * scale) / 2;
      }
    },
  });
  const pose = engine.getLayersCameraPose();
  stage.camera.position.copy(pose.position);
  stage.controls.target.copy(pose.target);
};

// 点选物理资产直接拉出 VKG 对应链
stage.onClick((event) => {
  if (!engine || engine.getMix() > 0.5) return;
  const hit = stage.pick(
    event,
    assetMeshes.map((a) => a.mesh),
  );
  const id = hit?.object.userData.assetId as string | undefined;
  const found = ASSETS.find((a) => a.id === id);
  if (!found) return;
  const chain: VkgSelectionChain = {
    assetId: found.id,
    label: found.label,
    anchor: { x: found.x, z: found.z, dataY: found.h * VKG_FLAT_SCALE },
    classes: found.classes,
    sources: found.sources,
    mapping: found.mapping,
  };
  engine.select(chain);
  infoReadout.textContent = `物理拾取 → select(${found.id})`;
});

// ── 控件绑定 ──
const renderSourceToggles = () => {
  const host = document.getElementById('source-toggles')!;
  host.innerHTML = '';
  for (const src of sourcesState) {
    const label = document.createElement('label');
    label.className = 'harness-source-item';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = src.enabled;
    cb.addEventListener('change', () => {
      sourcesState = sourcesState.map((s) =>
        s.id === src.id ? { ...s, enabled: cb.checked } : s,
      );
      engine?.updateConfig({ sources: sourcesState });
    });
    const dot = document.createElement('i');
    dot.className = 'harness-source-dot';
    dot.style.background = src.color;
    const text = document.createElement('span');
    text.textContent = `${src.catalog}${src.isNew ? ' (v1.1 NEW)' : ''}`;
    label.append(cb, dot, text);
    host.append(label);
  }
};

const btnView = document.getElementById('btn-view')!;
const syncViewUi = (nextView: VkgView) => {
  view = nextView;
  xpRoot.dataset.view = view;
  btnView.textContent = view === 'layers' ? '分层视图 (mix=1)' : '物理视图 (mix=0)';
  btnView.classList.toggle('is-active', view === 'layers');
};

btnView.addEventListener('click', () => {
  const nextView: VkgView = view === 'layers' ? 'physical' : 'layers';
  syncViewUi(nextView);
  if (nextView === 'physical') {
    engine?.setView('physical');
    stage.flyToPose(new THREE.Vector3(380, 460, 740), new THREE.Vector3(0, 0, 0));
  } else {
    engine?.setView('layers');
  }
});

const toggleThemeMode = () => {
  mode = mode === 'night' ? 'day' : 'night';
  applyPhysicalMode(mode);
  engine?.setMode(mode);
};

document.getElementById('btn-mode')!.addEventListener('click', toggleThemeMode);
btnThemeQuick.addEventListener('click', toggleThemeMode);

const btnEvolve = document.getElementById('btn-evolve')!;
const setEvolvedState = (nextEvolved: boolean) => {
  if (nextEvolved === evolved) return;
  evolved = nextEvolved;
  sourcesState = evolved
    ? [...BASE_SOURCES.map((s) => ({ ...s })), { ...EVOLVED_SOURCE }]
    : BASE_SOURCES.map((s) => ({ ...s }));
  btnEvolve.textContent = evolved
    ? '回退本体 v1.1 → v1.0'
    : '切换演化 v1.0 → v1.1 (+V2G)';
  btnEvolve.classList.toggle('is-active', evolved);
  renderSourceToggles();
  engine?.updateConfig({
    sources: sourcesState,
    classes: evolved ? EVOLVED_CLASSES : BASE_CLASSES,
    subclasses: evolved ? EVOLVED_SUBCLASSES : BASE_SUBCLASSES,
  });
};

btnEvolve.addEventListener('click', () => {
  setEvolvedState(!evolved);
  infoReadout.textContent = evolved
    ? '已演化至 v1.1：新增 v2g_der_api 柱体与 :DERAsset / :V2GStation 本体类'
    : '已回退至 v1.0 基础本体';
});

// ── Tour 多剧本导视讲解 + 聚光引导 + 自动模拟演播 + 5 环数据飞轮联动 ──
const DEFAULT_INSETS = { left: 300, right: 280, top: 64, bottom: 20 };
const TOURING_INSETS = { left: 268, right: 268, top: 64, bottom: 240 };

const guideOverlay = createTourGuideOverlay();

const waitWithSignal = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

// 与原业务按钮、卡片 CTA 及自动模拟演播共享同一业务动作入口
const runShaclGuardAction = async (
  ctx?: VkgTourEnterContext,
): Promise<VkgTourStepRuntimePatch> => {
  await waitWithSignal(600, ctx?.signal);
  infoReadout.textContent = 'SHACL 红线校验完成：直接拉闸违反 N-1 供电约束，已被安全护栏硬拦截。';
  return {
    agentBanner: { status: 'blocked', text: 'SHACL 红线已拦截：直接拉闸违反 N-1 供电约束' },
    metrics: [
      { label: '违规约束', value: 'N-1 备供红线', tone: 'danger' },
      { label: '拦截动作', value: '已阻断', tone: 'warn' },
    ],
    measuredMs: 46,
  };
};

const runTie32WritebackAction = async (
  ctx?: VkgTourEnterContext,
): Promise<VkgTourStepRuntimePatch> => {
  await waitWithSignal(650, ctx?.signal);
  engine?.showQuery(QUERY_1, { replay: true });
  infoReadout.textContent = '合规转供写回 (TIE-32) 已落库，3D 快照已刷新，主变负载降至 76%。';
  return {
    agentBanner: { status: 'executed', text: '合规转供 TIE-32 已执行：主变负载降至 76%' },
    metrics: [
      { label: '处置后负载', value: '76%', tone: 'ok' },
      { label: '全链路恢复', value: '1.8 s', tone: 'ok' },
    ],
    measuredMs: 84,
  };
};

const runV11HotswapAction = async (
  ctx?: VkgTourEnterContext,
): Promise<VkgTourStepRuntimePatch> => {
  await waitWithSignal(750, ctx?.signal);
  setEvolvedState(true);
  engine?.showQuery(QUERY_2_V11, { replay: true });
  engine?.tour({ layer: 'overview' });
  infoReadout.textContent = '已在线热切至 v1.1：接入 v2g_der_api 与 :V2GStation 本体类。';
  return {
    agentBanner: { status: 'evolved', text: 'v1.1 热切完成：已接入 v2g_der_api 与 :V2GStation' },
    metrics: [
      { label: 'V2G 削峰功率', value: '320 kW', tone: 'ok' },
      { label: '旧库停服', value: '0 ms', tone: 'ok' },
    ],
    measuredMs: 750,
  };
};

const TOUR_SCENARIOS: VkgTourScenario[] = [
  {
    id: 'fault-closed-loop',
    label: '剧本 1 · 故障自愈闭环',
    tag: '5 环闭环',
    summary: '从异常触发到 VKG 溯源、SHACL 红线拦截、合规写回与数据反哺的完整闭环。',
    steps: [
      {
        id: 'sense-fault',
        badge: '① 感知触发',
        flywheelStage: 'sense',
        title: '主变 #T-01 过载告警触发',
        text: '物理监控捕获主变 #T-01 负载率越限。设备实时遥测、检修工单与接线拓扑分别存放在 3 套独立业务库中，无需提前做 ETL 同步。',
        duration: 8,
        agentBanner: { status: 'triggered', text: '告警事件已捕获：主变 #T-01 负载 114%' },
        metrics: [
          { label: '负载率', value: '114%', tone: 'danger' },
          { label: '跨源库', value: '3 套', tone: 'neutral' },
        ],
        enter() {
          setEvolvedState(false);
          syncViewUi('physical');
          engine?.setView('physical', { flyCamera: false });
          engine?.tour({
            focus: { x: -40, y: 27, z: 40, distance: 340, markerY: 64 },
            marker: '主变 #T-01 · 过载告警',
          });
        },
      },
      {
        id: 'reason-vkg',
        badge: '② 语义认知',
        flywheelStage: 'reason',
        title: 'VKG 四层联邦推理定位根因',
        text: '展开 VKG 四层视图：查询按统一本体推理出所有受影响的供电资产，并通过映射门把 3 套异构库的记录实时融合为同一实体。',
        duration: 9,
        loadingText: '正在联邦下推 SQL 至 SCADA / CMMS / GIS 三库，请稍候…',
        async enter({ signal }) {
          syncViewUi('layers');
          engine?.setView('layers', { flyCamera: false });
          engine?.tour({ layer: 'graph', marker: '同一 IRI 跨源融合' });
          await waitWithSignal(650, signal);
          engine?.showQuery(QUERY_1, { replay: true });
          return {
            agentBanner: { status: 'info', text: '联邦查询完成：已锁定下游受影响馈线 #F-07' },
            metrics: [
              { label: '联邦耗时', value: '128 ms', tone: 'ok' },
              { label: '融合实体', value: '3 个', tone: 'ok' },
            ],
            measuredMs: 128,
          };
        },
      },
      {
        id: 'guard-shacl',
        badge: '③ 红线决策',
        flywheelStage: 'guard',
        title: 'SHACL 安全红线拦截越权操作',
        text: '在执行负荷转供前，系统先用 SHACL 红线规则试探校验。请点击右侧高亮按钮或下方快捷按钮试探直接拉闸，观察安全红线硬拦截。',
        duration: 0,
        targetSelector: '[data-tour-target="action-shacl-guard"]',
        targetHint: '点击试探 SHACL 红线拦截（也可点导览卡快捷按钮）',
        ctaLabel: '立即试探：SHACL 红线校验',
        autoActionDelayMs: 1800,
        clickAnimMs: 450,
        postActionHoldMs: 4200,
        agentBanner: { status: 'info', text: '待试探：请触发越权拉闸校验 SHACL 安全红线' },
        enter() {
          engine?.tour({ layer: 'ontology', marker: 'SHACL 红线规则层' });
        },
        autoAction: runShaclGuardAction,
      },
      {
        id: 'act-writeback',
        badge: '④ 受控执行',
        flywheelStage: 'act',
        title: '切换合规方案并受控写回 (TIE-32)',
        text: 'Agent 改选合规的 TIE-32 负荷转供策略，通过校验后受控写回调度工单并同步刷新 3D 拓扑，主变负载迅速回落至安全区间。',
        duration: 0,
        targetSelector: '[data-tour-target="action-tie32"]',
        targetHint: '点击执行合规负荷转供 TIE-32',
        ctaLabel: '立即执行：合规转供 TIE-32',
        autoActionDelayMs: 1800,
        clickAnimMs: 450,
        postActionHoldMs: 4200,
        agentBanner: { status: 'info', text: '待执行：通过 SHACL 校验后写回 TIE-32 转供工单' },
        enter() {
          engine?.tour({ layer: 'mapping', marker: '合规写回映射门' });
        },
        autoAction: runTie32WritebackAction,
      },
      {
        id: 'evolve-feedback',
        badge: '⑤ 数据反哺',
        flywheelStage: 'evolve',
        title: '新事实反哺与数据飞轮闭环',
        text: '处置结果写回原业务库后立刻成为下一次 VKG 查询的新事实，形成“感知→认知→红线→执行→反哺”的持续复利飞轮。',
        duration: 8,
        agentBanner: { status: 'evolved', text: '本轮处置经验已反哺入库，飞轮完成 1 轮闭环' },
        metrics: [
          { label: '数据复制', value: '0 冗余', tone: 'ok' },
          { label: '闭环状态', value: '已反哺', tone: 'ok' },
        ],
        enter() {
          engine?.tour({ layer: 'overview' });
        },
      },
    ],
  },
  {
    id: 'v2g-evolution',
    label: '剧本 2 · v1.1 热演化并网',
    tag: '在线热切',
    summary: '演示不中断现有业务库、在线热扩展新数据源与新本体类的敏捷演化能力。',
    steps: [
      {
        id: 'v10-baseline',
        badge: 'v1.0 基线',
        flywheelStage: 'sense',
        title: '现有 v1.0 三库稳定运行',
        text: '当前配电网仅接入 SCADA、CMMS 与 GIS 三套传统系统；新建光储充 V2G 站点尚未纳入统一语义视图。',
        duration: 7,
        agentBanner: { status: 'info', text: '当前运行版本：v1.0（3 个数据源 / 5 个本体类）' },
        metrics: [
          { label: '在线数据源', value: '3 个', tone: 'neutral' },
          { label: '停机时间', value: '0 s', tone: 'ok' },
        ],
        enter() {
          setEvolvedState(false);
          syncViewUi('layers');
          engine?.setView('layers', { flyCamera: false });
          engine?.showQuery(QUERY_1, { replay: true });
          engine?.tour({ layer: 'data', marker: 'v1.0 现有三库' });
        },
      },
      {
        id: 'v11-hotswap',
        badge: '热切演化',
        flywheelStage: 'evolve',
        title: '在线热切 v1.1 接入 V2G 并网源',
        text: '无需改造旧数据库或停机重跑 ETL，只需热加载新本体类与映射规则，即可即时融合 V2G 站反向放电能力为过载主变削峰。',
        duration: 0,
        targetSelector: '[data-tour-target="action-v11-hotswap"]',
        targetHint: '点击热切 v1.1 本体并接入 V2G 并网源',
        ctaLabel: '立即执行：在线热切 v1.1 (+V2G)',
        autoActionDelayMs: 1800,
        clickAnimMs: 450,
        postActionHoldMs: 4200,
        agentBanner: { status: 'info', text: '原业务库持续在线服务，等待触发 v1.1 热切…' },
        enter() {
          engine?.tour({ layer: 'ontology', marker: '准备热切 v1.1 本体层' });
        },
        autoAction: runV11HotswapAction,
      },
      {
        id: 'v11-manual',
        badge: '手动交互步',
        flywheelStage: 'act',
        title: '自由探索 v1.1 融合视图（手动控制）',
        text: '本步 duration=0 暂停自动倒计时：您可以自由拖拽视角、点击带 NEW 徽章的数据源柱体或本体类节点，确认后点击“开始探索”退出导览。',
        duration: 0,
        agentBanner: { status: 'executed', text: '手动控制模式：可自由点击 3D 场景元素交互验证' },
        enter() {
          engine?.tour({ layer: 'ontology', marker: 'v1.1 新增本体类' });
        },
      },
    ],
  },
];

// ── 5 环 SVG 数据飞轮渲染与交互 ──
const SVG_NS = 'http://www.w3.org/2000/svg';
const FW_CX = 100;
const FW_CY = 92;
const FW_R = 62;

const renderFlywheel = (state: VkgTourState) => {
  flywheelLoopsEl.textContent = `已完成 ${state.completedLoops} 轮`;
  const activeStage = state.flywheelStage;
  const activeIdx = activeStage ? VKG_FLYWHEEL_STAGE_ORDER.indexOf(activeStage) : -1;
  const isBlocked = state.runtimeBanner?.status === 'blocked';

  flywheelSvgEl.innerHTML = '';

  const track = document.createElementNS(SVG_NS, 'circle');
  track.setAttribute('class', 'vkg-flywheel-track');
  track.setAttribute('cx', String(FW_CX));
  track.setAttribute('cy', String(FW_CY));
  track.setAttribute('r', String(FW_R));
  flywheelSvgEl.append(track);

  const flow = document.createElementNS(SVG_NS, 'circle');
  flow.setAttribute('class', 'vkg-flywheel-track-flow');
  flow.setAttribute('cx', String(FW_CX));
  flow.setAttribute('cy', String(FW_CY));
  flow.setAttribute('r', String(FW_R));
  flywheelSvgEl.append(flow);

  const centerText = document.createElementNS(SVG_NS, 'text');
  centerText.setAttribute('class', 'vkg-flywheel-center');
  centerText.setAttribute('x', String(FW_CX));
  centerText.setAttribute('y', String(FW_CY + 3));
  centerText.textContent = activeStage ? `STEP ${activeIdx + 1}/5` : 'VKG LOOP';
  flywheelSvgEl.append(centerText);

  for (const node of VKG_FLYWHEEL_NODES) {
    const rad = (node.angleDeg * Math.PI) / 180;
    const x = FW_CX + FW_R * Math.cos(rad);
    const y = FW_CY + FW_R * Math.sin(rad);
    const nodeIdx = node.index - 1;

    const g = document.createElementNS(SVG_NS, 'g');
    const cls = ['vkg-flywheel-node'];
    if (node.id === activeStage) {
      cls.push(isBlocked && node.id === 'guard' ? 'is-blocked' : 'is-active');
    } else if (activeIdx > nodeIdx || state.completedLoops > 0) {
      cls.push('is-done');
    }
    g.setAttribute('class', cls.join(' '));
    g.addEventListener('click', () => {
      const scenario = TOUR_SCENARIOS.find((s) => s.id === state.activeScenarioId) ?? TOUR_SCENARIOS[0];
      const stepIdx = scenario.steps.findIndex((st) => st.flywheelStage === node.id);
      if (stepIdx >= 0) {
        engine?.setInsets(TOURING_INSETS);
        tourCtrl.goTo(stepIdx);
      }
    });

    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', x.toFixed(1));
    circle.setAttribute('cy', y.toFixed(1));
    circle.setAttribute('r', '13');

    const idxText = document.createElementNS(SVG_NS, 'text');
    idxText.setAttribute('class', 'vkg-fw-idx');
    idxText.setAttribute('x', x.toFixed(1));
    idxText.setAttribute('y', y.toFixed(1));
    idxText.textContent = String(node.index);

    const labelY = y < FW_CY ? y - 18 : y + 23;
    const labelText = document.createElementNS(SVG_NS, 'text');
    labelText.setAttribute('class', 'vkg-fw-label');
    labelText.setAttribute('x', x.toFixed(1));
    labelText.setAttribute('y', labelY.toFixed(1));
    labelText.textContent = node.label;

    g.append(circle, idxText, labelText);
    flywheelSvgEl.append(g);
  }

  const activeNode = VKG_FLYWHEEL_NODES.find((n) => n.id === activeStage);
  if (activeNode) {
    flywheelCaptionEl.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = `${activeNode.index}. ${activeNode.label}`;
    flywheelCaptionEl.append(b, document.createTextNode(activeNode.shortNote));
  } else {
    flywheelCaptionEl.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = '就绪';
    flywheelCaptionEl.append(b, document.createTextNode('点击导览或飞轮节点查看 5 环闭环。'));
  }
};

const syncTourDom = (state: VkgTourState) => {
  tourSeenReadout.textContent = String(state.seen);
  stageRoot.classList.toggle('is-touring', state.active);
  tourBox.hidden = !state.active;
  renderFlywheel(state);

  btnActionShacl.disabled = state.actionBusy;
  btnActionTie32.disabled = state.actionBusy;
  btnActionV11.disabled = state.actionBusy;

  if (!state.active || !state.step) {
    guideOverlay.clear();
    return;
  }

  // 多剧本切换胶囊
  tourScenariosEl.innerHTML = '';
  for (const sc of state.scenarios) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tour-scenario-pill';
    btn.setAttribute('aria-pressed', String(sc.id === state.activeScenarioId));
    btn.textContent = sc.label;
    if (sc.tag) {
      const tag = document.createElement('span');
      tag.className = 'tour-scenario-tag';
      tag.textContent = sc.tag;
      btn.append(tag);
    }
    btn.addEventListener('click', () => tourCtrl.switchScenario(sc.id, 0));
    tourScenariosEl.append(btn);
  }

  // 顶部自动模拟 / 手动引导开关胶囊
  tourModeToggleBtn.setAttribute('aria-pressed', String(state.autoDemo));
  tourModeToggleBtn.textContent = state.autoDemo ? '🎬 自动模拟' : '👆 手动引导';

  const isLast = state.index === state.total - 1;
  const canPauseAutoAction = Boolean(
    state.autoDemo &&
      state.step.autoAction &&
      (state.actionState === 'guiding' ||
        state.actionState === 'clicking' ||
        state.actionState === 'running'),
  );
  const canPause =
    state.status !== 'error' &&
    (state.status === 'loading' || state.timerDurationMs > 0 || canPauseAutoAction);

  tourStepEl.textContent = `${state.index + 1} / ${state.total}`;
  if (state.step.badge) {
    const badgeEl = document.createElement('span');
    badgeEl.className = 'tour-badge';
    badgeEl.textContent = state.step.badge;
    tourStepEl.append(badgeEl);
  }
  tourTitleEl.textContent = state.step.title;
  tourTextEl.textContent = state.step.text;

  // Agent 实况横幅
  if (state.runtimeBanner) {
    tourBannerEl.hidden = false;
    tourBannerEl.dataset.status = state.runtimeBanner.status;
    tourBannerEl.textContent = state.runtimeBanner.text;
  } else {
    tourBannerEl.hidden = true;
  }

  // 量化业务指标胶囊
  if (state.runtimeMetrics && state.runtimeMetrics.length > 0) {
    tourMetricsEl.hidden = false;
    tourMetricsEl.innerHTML = '';
    for (const metric of state.runtimeMetrics) {
      const chip = document.createElement('span');
      chip.className = 'tour-metric';
      chip.dataset.tone = metric.tone ?? 'neutral';
      const val = document.createElement('b');
      val.textContent = metric.value;
      chip.append(document.createTextNode(metric.label), val);
      tourMetricsEl.append(chip);
    }
  } else {
    tourMetricsEl.hidden = true;
  }

  // 异步等待或错误重试条
  if (state.status === 'loading') {
    tourStatusEl.hidden = false;
    tourStatusEl.dataset.state = 'loading';
    tourStatusEl.textContent = state.loadingText ?? '正在实时执行后端请求，请稍候…';
  } else if (state.status === 'error') {
    tourStatusEl.hidden = false;
    tourStatusEl.dataset.state = 'error';
    tourStatusEl.textContent = `执行失败：${state.errorMessage ?? '未知错误'}`;
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'tour-retry';
    retryBtn.textContent = '重试本步';
    retryBtn.addEventListener('click', () => tourCtrl.retry());
    tourStatusEl.append(retryBtn);
  } else if (state.actionState === 'error') {
    tourStatusEl.hidden = false;
    tourStatusEl.dataset.state = 'error';
    tourStatusEl.textContent = `动作失败：${state.actionError ?? '未知错误'}`;
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'tour-retry';
    retryBtn.textContent = '重试动作';
    retryBtn.addEventListener('click', () => void tourCtrl.triggerStepAction());
    tourStatusEl.append(retryBtn);
  } else {
    tourStatusEl.hidden = true;
  }

  // 导览卡内快捷主操作 CTA（当目标按钮不可见时也是可靠降级入口）
  const hasCta = Boolean(state.step.ctaLabel || state.step.autoAction);
  if (hasCta && state.status === 'ready') {
    tourCtaRowEl.hidden = false;
    tourCtaBtn.hidden = false;
    tourCtaBtn.dataset.state = state.actionState;
    const baseLabel = state.step.ctaLabel ?? '执行本步操作';
    if (state.actionState === 'running') {
      tourCtaBtn.textContent = `正在执行：${baseLabel}…`;
    } else if (state.actionState === 'done') {
      tourCtaBtn.textContent = `✓ 已完成 · ${baseLabel}`;
    } else if (state.actionState === 'error') {
      tourCtaBtn.textContent = `重试：${baseLabel}`;
    } else {
      tourCtaBtn.textContent = baseLabel;
    }
    tourCtaBtn.disabled =
      state.actionBusy || state.actionState === 'running' || state.actionState === 'done';
  } else {
    tourCtaRowEl.hidden = true;
    tourCtaBtn.hidden = true;
  }

  tourPrevBtn.disabled = state.index === 0;
  tourPauseBtn.disabled = !canPause;
  tourPauseBtn.setAttribute('aria-pressed', String(state.paused));
  tourPauseBtn.textContent = state.paused ? '继续' : '暂停';
  tourNextBtn.textContent = isLast ? '开始探索' : '下一步';

  // DOM 聚光引导浮层更新（纯外部叠加，缺失目标时安全返回 false 并由卡片 CTA 兜底）
  if (state.status === 'ready' && state.step.targetSelector) {
    guideOverlay.update({
      targetSelector: state.step.targetSelector,
      sourceSelector: '.tour',
      hint: state.step.targetHint,
      phase: state.actionState,
      reducedMotion,
    });
  } else {
    guideOverlay.clear();
  }

  // 顶部进度条：同步反映普通步 duration 或自动演播 postActionHoldMs 停留进度
  tourBar.style.transition = 'none';
  if (state.status !== 'ready') {
    tourBar.style.width = '0%';
    return;
  }
  if (state.timerDurationMs <= 0) {
    tourBar.style.width =
      isLast && (state.actionState === 'idle' || state.actionState === 'done') ? '100%' : '0%';
    return;
  }
  const pct = Math.round(state.progress * 1000) / 10;
  tourBar.style.width = `${pct}%`;
  if (!state.paused) {
    const remainingSec = Math.max(0, (state.timerDurationMs / 1000) * (1 - state.progress));
    void tourBar.offsetWidth;
    tourBar.style.transition = `width ${remainingSec.toFixed(3)}s linear`;
    tourBar.style.width = '100%';
  }
};

const tourCtrl = createTourController({
  storageKey: 'vkg-3d-layers-harness-tour-seen',
  scenarios: TOUR_SCENARIOS,
  initialScenarioId: 'fault-closed-loop',
  reducedMotion,
  onStep: (step, index) => {
    engine?.setInsets(TOURING_INSETS);
    infoReadout.textContent = `Tour 第 ${index + 1} 步：${step.title}`;
  },
  onExit: (reason) => {
    guideOverlay.clear();
    engine?.tour(null);
    engine?.setInsets(DEFAULT_INSETS);
    infoReadout.textContent = `Tour 退出 (${reason})`;
  },
  onChange: syncTourDom,
});

tourModeToggleBtn.addEventListener('click', () => tourCtrl.toggleAutoDemo());
tourCtaBtn.addEventListener('click', () => void tourCtrl.triggerStepAction());
tourSkipBtn.addEventListener('click', () => tourCtrl.skip());
tourPrevBtn.addEventListener('click', () => tourCtrl.prev());
tourPauseBtn.addEventListener('click', () => tourCtrl.togglePause());
tourNextBtn.addEventListener('click', () => tourCtrl.next());

// 原业务按钮与 Tour CTA / 自动演播共享同一入口与单飞锁
let standaloneBusy = false;
const bindDemoActionButton = (
  btn: HTMLButtonElement,
  stepId: string,
  action: (ctx?: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>,
) => {
  btn.addEventListener('click', () => {
    const st = tourCtrl.getState();
    if (st.active && st.step?.id === stepId && st.status === 'ready') {
      void tourCtrl.triggerStepAction();
      return;
    }
    if (standaloneBusy || st.actionBusy) return;
    standaloneBusy = true;
    void action().finally(() => {
      standaloneBusy = false;
    });
  });
};

bindDemoActionButton(btnActionShacl, 'guard-shacl', runShaclGuardAction);
bindDemoActionButton(btnActionTie32, 'act-writeback', runTie32WritebackAction);
bindDemoActionButton(btnActionV11, 'v11-hotswap', runV11HotswapAction);
document.getElementById('btn-tour-start')!.addEventListener('click', () => {
  engine?.setInsets(TOURING_INSETS);
  tourCtrl.start(0);
});
document.getElementById('btn-tour-reset-seen')!.addEventListener('click', () => {
  tourCtrl.resetSeen();
  infoReadout.textContent = '已清除 localStorage 首访标记';
});

document.getElementById('btn-q1')!.addEventListener('click', () => {
  engine?.showQuery(QUERY_1, { replay: true });
});

document.getElementById('btn-q2')!.addEventListener('click', () => {
  if (!evolved) btnEvolve.click();
  engine?.showQuery(QUERY_2_V11, { replay: true });
});

document.getElementById('btn-q-clear')!.addEventListener('click', () => {
  engine?.showQuery(null);
  updatePhaseSteps(-1);
});

const selectAssetById = (id: string) => {
  const found = ASSETS.find((a) => a.id === id);
  if (!found) return;
  if (id === 'ev-01' && !evolved) btnEvolve.click();
  engine?.select({
    assetId: found.id,
    label: found.label,
    anchor: { x: found.x, z: found.z, dataY: found.h * VKG_FLAT_SCALE },
    classes: found.classes,
    sources: found.sources,
    mapping: found.mapping,
  });
};

document.getElementById('btn-sel-tx')!.addEventListener('click', () => selectAssetById('tx-01'));
document.getElementById('btn-sel-ev')!.addEventListener('click', () => selectAssetById('ev-01'));
document.getElementById('btn-sel-clear')!.addEventListener('click', () => engine?.select(null));

document.getElementById('btn-dispose')!.addEventListener('click', () => {
  engine?.dispose();
  infoReadout.textContent = 'engine.dispose() 已执行（可再次点击验证幂等或点击重新挂载）';
});

document.getElementById('btn-remount')!.addEventListener('click', () => {
  mountEngine();
  engine?.showQuery(QUERY_1, { replay: true });
  infoReadout.textContent = '已重新挂载 VkgLayerEngine';
});

// ── 启动 ──
applyPhysicalMode(mode);
renderSourceToggles();
mountEngine();
engine!.showQuery(QUERY_1, { replay: true });
syncTourDom(tourCtrl.getState());
// 避免未使用的 ACCENT 警告同时验证导出可用
void ACCENT;
