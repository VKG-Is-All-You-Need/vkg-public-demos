/**
 * VKG 四层 3D 引擎的只读数据契约与引擎句柄接口。
 * 各工业 Demo 仅需编写薄 Adapter，将业务领域数据映射为以下三份结构传入即可。
 */
import type * as THREE from 'three';

export type VkgMode = 'day' | 'night';
export type VkgView = 'physical' | 'layers';
export type VkgLayerKey = 'ontology' | 'graph' | 'mapping' | 'data';
export type VkgLocale = 'zh' | 'en';

export interface VkgLayerHeights {
  mapping: number;
  graph: number;
  ontology: number;
}

export interface VkgLayerBounds {
  /** 数据层 / 映射层 / 图谱层半宽（世界坐标 X 方向） */
  halfW: number;
  /** 数据层 / 映射层 / 图谱层半深（世界坐标 Z 方向） */
  halfD: number;
  /** 本体层窄平台半宽，默认 500 */
  ontologyHalfW?: number;
  /** 本体层窄平台半深，默认 210 */
  ontologyHalfD?: number;
  /** 各层世界高度，默认 { mapping: 190, graph: 380, ontology: 570 } */
  layerHeights?: VkgLayerHeights;
  /** 数据源三层叠盘柱体顶部连接高度，默认 40 */
  pillarTop?: number;
  /** 数据源柱体排布在 +halfD 前方的偏移距离，默认 70 */
  pillarZOffset?: number;
}

export interface VkgLayerLabel {
  title: string;
  note: string;
}

export interface VkgSourceSpec {
  id: string;
  catalog: string;
  label?: string;
  color: string;
  enabled: boolean;
  /** 动态本体演化（如 v1.1）新增数据源时设为 true，显示 NEW 徽章与脉冲发光 */
  isNew?: boolean;
  tables?: readonly string[];
}

export interface VkgClassSpec {
  id: string;
  label?: string;
  /** 父类排在后排 (z = -90)，子类排在前排 (z = +80)；若出现在 subclasses 父类位也会自动归入后排 */
  isParent?: boolean;
  /** 动态本体演化新增类时设为 true，高亮标识 */
  isNew?: boolean;
}

export interface VkgAmbientAnchor {
  id: string;
  x: number;
  z: number;
}

export interface VkgInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** 1. 静态场景与本体结构配置（支持通过 updateConfig 动态演化 v1.0 ↔ v1.1）。 */
export interface VkgLayerConfig {
  bounds: VkgLayerBounds;
  locale?: VkgLocale;
  layerLabels?: Partial<Record<VkgLayerKey, VkgLayerLabel>>;
  sources: readonly VkgSourceSpec[];
  classes: readonly VkgClassSpec[];
  subclasses: readonly [childClassId: string, parentClassId: string][];
  /** 图谱层背景暗点（InstancedMesh），表示全部未物化的潜在虚拟实体 */
  ambientAnchors?: readonly VkgAmbientAnchor[];
  /** 初始配色模式，默认 'night' */
  mode?: VkgMode;
  /** 初始视图模式，默认 'physical' */
  initialView?: VkgView;
  /** 浮层面板留白（像素），用于计算分层视图相机取景 */
  insets?: Partial<VkgInsets>;
  /** 是否由引擎按相机距离与 mix 自动调节 stage.fog.near/far，默认 true */
  manageFog?: boolean;
}

export interface VkgEntityAnchor {
  x: number;
  z: number;
  /** 数据层锚点高度，默认 0 */
  dataY?: number;
}

export interface VkgEntityOverlay {
  id: string;
  label: string;
  cls: string;
  classes?: readonly string[];
  /** 关联数据源 ID 列表；长度 > 1 时自动渲染跨多源融合外环与多色圆点 */
  sources: readonly string[];
  mapping: string;
  hit: boolean;
  anchor: VkgEntityAnchor;
  /** 显式覆盖是否展示实体标签；省略时对 hit=true 默认展示 */
  labeled?: boolean;
}

export interface VkgRelationOverlay {
  from: string;
  to: string;
  label: string;
  hit?: boolean;
  /** 显式覆盖是否展示关系谓词标签；省略时关系条数 <= 3 自动展示 */
  labeled?: boolean;
}

/** 2. 单次查询在分层视图中的四阶段动态叠加（融合 geo 四阶段动画与 city 多源融合粒子流）。 */
export interface VkgQueryOverlay {
  classes: readonly string[];
  subclass: readonly [child: string, parent: string][];
  entities: readonly VkgEntityOverlay[];
  relations: readonly VkgRelationOverlay[];
}

/** 3. 点选底层物理资产时在分层视图中拉出的整条 VKG 对应链。 */
export interface VkgSelectionChain {
  assetId: string;
  label: string;
  anchor: VkgEntityAnchor;
  classes: readonly string[];
  sources: readonly string[];
  mapping?: string;
}

export type VkgInfoTarget =
  | { type: 'source'; id: string }
  | { type: 'layer'; id: VkgLayerKey }
  | { type: 'class'; id: string; name: string };

export interface VkgLayerCallbacks {
  /** 查询动画进入新阶段：0 本体推理、1 映射改写、2 联邦 SQL/数据源访问、3 返回结果与持续回流 */
  onPhase?: (phase: number) => void;
  /** 点击分层视图中的数据源柱体/标签、层角标或本体类节点/标签 */
  onInfo?: (target: VkgInfoTarget) => void;
  /** 分层展开系数 mix (0 ↔ 1) 变化时触发，便于物理场景联动压缩底层资产高度 */
  onMixChange?: (mix: number) => void;
}

export interface VkgCameraPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

export interface VkgSetViewOptions {
  /** 切换至 layers 时是否自动飞行相机，默认 true */
  flyCamera?: boolean;
  /** 自定义目标构图（覆盖默认 getLayersCameraPose） */
  customLayersPose?: VkgCameraPose;
}

export interface VkgShowQueryOptions {
  /** 是否从 Phase 0 重新播放四阶段动画，默认 true */
  replay?: boolean;
  /** 是否保留当前已展开的时间轴进度 */
  preserveTimeline?: boolean;
}

export interface VkgLocaleRefreshPatch {
  locale?: VkgLocale;
  layerLabels?: Partial<Record<VkgLayerKey, VkgLayerLabel>>;
  sources?: readonly VkgSourceSpec[];
  classes?: readonly VkgClassSpec[];
  entityLabels?: Readonly<Record<string, string>>;
  relationLabels?: Readonly<Record<string, string>>;
  selectionLabel?: string;
  tourMarker?: string | null;
}

/** 导览步骤中的物理场景聚焦目标（由领域 Adapter 换算为舞台世界坐标）。 */
export interface VkgTourFocus {
  x: number;
  y: number;
  z: number;
  /** 聚焦距离，默认 360 */
  distance?: number;
  /** 提示点锚点高度偏移，默认在 y + 12 */
  markerY?: number;
}

/** 传给 engine.tour() 的三维镜头飞行与脉动提示点配置。 */
export interface VkgTourCameraStep {
  /** 飞向物理场景某资产/故障点（领域 Adapter 已换算为舞台世界坐标） */
  focus?: VkgTourFocus;
  /** 飞向 VKG 分层某层特写或总览（直接沿用 city/scene.ts L2673–2708 原 poses 构图与 1800ms 飞行） */
  layer?: VkgLayerKey | 'overview';
  /** 3D 脉动提示点文本（经 escapeHtml 安全转义，渲染为 `<i></i><span>...</span>` + class `pin-marker`） */
  marker?: string;
  /** 当 layer==='overview' 且处于物理视图时可选的自定义物理总览位姿 */
  overviewPose?: VkgCameraPose;
}

export type VkgTourExitReason = 'complete' | 'skip' | 'escape' | 'dispose';

/** 数据飞轮 5 环标准环节枚举：感知触发 → 语义认知 → 红线决策 → 受控执行 → 数据反哺。 */
export type VkgFlywheelStage = 'sense' | 'reason' | 'guard' | 'act' | 'evolve';

export interface VkgFlywheelNodeMeta {
  id: VkgFlywheelStage;
  /** 1..5 */
  index: number;
  label: string;
  shortNote: string;
  /** 均匀分布 5 环坐标角度（单位：度，-90° 位于正上方 12 点方向），供四套 Demo 统一绘制 SVG 环形飞轮 */
  angleDeg: number;
}

export interface VkgTourMetric {
  label: string;
  value: string;
  tone?: 'neutral' | 'warn' | 'danger' | 'ok';
}

export interface VkgTourAgentBanner {
  status: 'triggered' | 'blocked' | 'executed' | 'evolved' | 'info';
  text: string;
}

export interface VkgTourEnterContext {
  signal: AbortSignal;
  epoch: number;
}

export interface VkgTourStepRuntimePatch {
  agentBanner?: VkgTourAgentBanner;
  metrics?: readonly VkgTourMetric[];
  text?: string;
  measuredMs?: number;
  /** When true in manual mode, keeps guided step in `'guiding'` instead of falsely marking `'done'` when a prerequisite wasn't met. */
  keepActionable?: boolean;
  projectForLocale?: (locale: VkgLocale) => Omit<VkgTourStepRuntimePatch, 'projectForLocale'>;
}

/** 框架无关导览状态机的单步定义（支持同步与异步 enter，兼容业务决策视角指标与飞轮联动）。 */
export interface VkgTourStep {
  id: string;
  title: string;
  /** 通俗直观的业务结论（2-3 句） */
  text: string;
  /** 自动推进秒数；为 0 表示手动/交互步骤（如 SHACL 护栏、写回、撤回、演化），暂停自动倒计时把控制权留给 UI */
  duration: number;
  /** 所属视图提示，仅供 UI 徽章或调用方参考 */
  badge?: string;
  /** 可选：本步对应的飞轮环节，自动驱动数据飞轮高亮转动 */
  flywheelStage?: VkgFlywheelStage;
  /** 可选：Agent 实况横幅（支持静态初始值，也支持 enter() 执行完后动态返回覆盖真实回执） */
  agentBanner?: VkgTourAgentBanner;
  /** 可选：真实业务指标胶囊（支持静态初始值或 enter() 返回实时快照覆盖） */
  metrics?: readonly VkgTourMetric[];
  /** 异步 enter() 执行期间显示的诚实等待提示（例如“原业务库继续服务，查询层正在切换…”） */
  loadingText?: string;
  /**
   * 异步或同步进入本步：可真实调后端 API（故障注入/红线试探/合规写回/热切），
   * 返回可选的实时回执覆写（agentBanner / metrics / text / measuredMs）供卡片真实展示。
   */
  enter?: (
    ctx: VkgTourEnterContext,
  ) => void | VkgTourStepRuntimePatch | Promise<void | VkgTourStepRuntimePatch>;
  /** 当前舞台/抽屉内固定引导目标选择器（如 '[data-tour-target="action-tie32"]'） */
  targetSelector?: string;
  /** 贴靠目标按钮的引导气泡文案 */
  targetHint?: string;
  /** 导览卡内快捷主操作按钮文案；当页面找不到 targetSelector 时仍作为可靠降级操作入口 */
  ctaLabel?: string;
  /**
   * 交互步统一业务动作入口（与原业务按钮、卡片 CTA、自动模拟演播共享单飞锁）；
   * 脚本预期的 SHACL 拦截作为正常展示结果返回 VkgTourStepRuntimePatch，仅意外异常才 reject。
   */
  autoAction?: (ctx: VkgTourEnterContext) => Promise<void | VkgTourStepRuntimePatch>;
  /** 自动演播模式下进入 ready 后等待触发点击动画的延迟（毫秒），默认 1800 */
  autoActionDelayMs?: number;
  /** 自动演播模式下虚拟光标滑向目标并打出点击波纹的时长（毫秒），默认 450（reducedMotion 时缩短为 0） */
  clickAnimMs?: number;
  /** 自动演播模式下动作完成后停留展示结果的时长（毫秒），默认 4200 */
  postActionHoldMs?: number;
}

export interface VkgTourScenario {
  id: string;
  label: string;
  tag?: string;
  summary: string;
  steps: readonly VkgTourStep[];
}

export interface VkgTourScenarioSummary {
  id: string;
  label: string;
  tag?: string;
  summary: string;
  stepCount: number;
}

export type VkgTourStepStatus = 'idle' | 'loading' | 'ready' | 'error';

export type VkgTourActionState = 'idle' | 'guiding' | 'clicking' | 'running' | 'done' | 'error';

export interface VkgGuideTargetOptions {
  targetSelector: string;
  /** 起点元素选择器，默认 '.tour' */
  sourceSelector?: string;
  hint?: string;
  /** 当前动作阶段：'guiding' 展示聚光+虚线箭头+气泡；'clicking' 沿箭头滑出动画光标并在按钮中心打出波纹；'running'/'done' 保持轻高亮 */
  phase?: VkgTourActionState;
  reducedMotion?: boolean;
}

export interface VkgTourGuideOverlay {
  update(opts: VkgGuideTargetOptions | null): boolean;
  clear(): void;
  dispose(): void;
}

export interface VkgTourState {
  active: boolean;
  locale?: VkgLocale;
  index: number;
  total: number;
  step: VkgTourStep | null;
  paused: boolean;
  progress: number;
  seen: boolean;
  status: VkgTourStepStatus;
  errorMessage: string | null;
  loadingText: string | null;
  measuredMs: number | null;
  runtimeBanner: VkgTourAgentBanner | null;
  runtimeMetrics: readonly VkgTourMetric[] | null;
  activeScenarioId: string | null;
  scenarios: readonly VkgTourScenarioSummary[];
  flywheelStage: VkgFlywheelStage | null;
  completedLoops: number;
  autoDemo: boolean;
  actionState: VkgTourActionState;
  actionError: string | null;
  actionBusy: boolean;
  /** 当前自动推进倒计时总时长（毫秒）：普通步为 duration*1000，自动演播动作完成后为 postActionHoldMs，无倒计时为 0 */
  timerDurationMs: number;
}

export interface VkgTourOptions {
  storageKey: string;
  locale?: VkgLocale;
  /** 单剧本步骤列表（向后兼容；若同时传入 scenarios，以 scenarios 为主） */
  steps?: readonly VkgTourStep[];
  /** 多剧本定义列表 */
  scenarios?: readonly VkgTourScenario[];
  /** 初始激活剧本 ID（默认取 scenarios[0].id） */
  initialScenarioId?: string;
  /** 初始是否开启自动模拟演播，默认 false */
  initialAutoDemo?: boolean;
  /** 可选：与外部单飞锁协作，返回 true 时阻止并发触发步内动作 */
  isExternalActionBusy?: () => boolean;
  reducedMotion?: boolean;
  listenEscape?: boolean;
  onStep?: (step: VkgTourStep, index: number) => void;
  onExit?: (reason: VkgTourExitReason) => void;
  onChange?: (state: VkgTourState) => void;
}

export interface VkgTourController {
  start(index?: number): void;
  next(): void;
  prev(): void;
  goTo(index: number): void;
  pause(): void;
  resume(): void;
  togglePause(): void;
  skip(): void;
  exit(reason?: VkgTourExitReason): void;
  isSeen(): boolean;
  resetSeen(): void;
  getState(): VkgTourState;
  getLocale(): VkgLocale;
  setLocale(locale: VkgLocale, nextScenarios?: readonly VkgTourScenario[]): void;
  setSteps(steps: readonly VkgTourStep[]): void;
  switchScenario(scenarioId: string, startStep?: number): void;
  retry(): void;
  setScenarios(scenarios: readonly VkgTourScenario[]): void;
  markLoopCompleted(): void;
  setAutoDemo(enabled: boolean): void;
  toggleAutoDemo(): void;
  triggerStepAction(
    overrideAction?: (ctx: VkgTourEnterContext) => Promise<void | VkgTourStepRuntimePatch>,
  ): Promise<void>;
  dispose(): void;
}

/** 4. 挂载在外部 Stage 上的可复用 VKG 四层 3D 引擎句柄。 */
export interface VkgLayerEngine {
  setMode(mode: VkgMode): void;
  setLocale(locale: VkgLocale): void;
  getLocale(): VkgLocale;
  refreshLabels(patch: VkgLocaleRefreshPatch): void;
  setView(view: VkgView, options?: VkgSetViewOptions): void;
  getView(): VkgView;
  getMix(): number;
  updateConfig(next: Partial<VkgLayerConfig>): void;
  showQuery(overlay: VkgQueryOverlay | null, options?: VkgShowQueryOptions): void;
  select(chain: VkgSelectionChain | null): void;
  getLayersCameraPose(): VkgCameraPose;
  /** 动态更新舞台四周浮层面板留白（像素），供分层取景与 Tour 镜头避让侧栏 */
  setInsets(insets: Partial<VkgInsets>): void;
  /** 驱动 Tour 导视镜头飞行（物理聚焦或四层特写）并挂接 3D 脉动 .pin-marker；传 null 清理并取消飞行 */
  tour(step: VkgTourCameraStep | null): void;
  dispose(): void;
}
