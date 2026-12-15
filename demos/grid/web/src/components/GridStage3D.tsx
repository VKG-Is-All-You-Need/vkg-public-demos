import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Expand, Layers, LocateFixed, Minimize2, Play, X } from 'lucide-react';
import { createStage, type Stage } from 'vkg-3d-layers/stage';
import { createVkgLayerEngine } from 'vkg-3d-layers/vkgLayers';
import { createTourController, VKG_FLYWHEEL_STAGE_ORDER } from 'vkg-3d-layers/vkgTour';
import type {
  VkgFlywheelStage,
  VkgInfoTarget,
  VkgLayerEngine,
  VkgTourController,
  VkgTourState,
  VkgView,
} from 'vkg-3d-layers/vkgTypes';
import { createGridScene, type GridSceneController } from '../three/gridScene';
import {
  formatBusName,
  formatCustomerName,
  formatLineName,
  formatV2GHubName,
} from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import {
  GRID_TOUR_STORAGE_KEY,
  buildGridTourScenarios,
  buildQueryOverlay,
  buildQueryOverlayLabelMaps,
  buildSelectionChain,
  buildVkgLayerConfig,
  describeVkgInfoTarget,
  getGridTourCameraMarker,
  themeToVkgMode,
  type GridRollbackExecutionResult,
  type GridTieSwitchExecutionResult,
  type GridTourDrawerTab,
  type GridTourScenarioActions,
  type GridV11ApplyExecutionResult,
} from '../vkgAdapter';
import type {
  AuditResponse,
  DemoResetResponse,
  EvolutionStatus,
  GridSnapshot,
  SelectedAsset,
  ThemeMode,
  VkgQueryResult,
} from '../types';
import { VkgFlywheelCard } from './VkgFlywheelCard';
import { VkgTourCard } from './VkgTourCard';

const PHASE_STEP_KEYS = ['stage.step1', 'stage.step2', 'stage.step3', 'stage.step4'] as const;

const INITIAL_TOUR_STATE: VkgTourState = {
  active: false,
  index: -1,
  total: 0,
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
  activeScenarioId: null,
  scenarios: [],
  locale: 'zh',
  flywheelStage: null,
  completedLoops: 0,
  autoDemo: false,
  actionState: 'idle',
  actionError: null,
  actionBusy: false,
  timerDurationMs: 0,
};

export interface TourBackendBridge {
  isActionBusy: () => boolean;
  demoReset: (targetVersion: string | null, signal?: AbortSignal) => Promise<DemoResetResponse>;
  injectPeakFault: (signal?: AbortSignal) => Promise<GridSnapshot>;
  runPresetQueryById: (presetId: string, signal?: AbortSignal) => Promise<VkgQueryResult>;
  executeTieSwitch: (
    lineId: number,
    close: boolean,
    signal?: AbortSignal,
  ) => Promise<GridTieSwitchExecutionResult>;
  refreshAudit: (signal?: AbortSignal) => Promise<AuditResponse>;
  rollbackLatestOp: (signal?: AbortSignal) => Promise<GridRollbackExecutionResult>;
  prepareV2GCandidate: (
    signal?: AbortSignal,
  ) => Promise<{ discoveredColumns: number; evolution: EvolutionStatus; snapshot: GridSnapshot }>;
  applyV11Evolution: (signal?: AbortSignal) => Promise<GridV11ApplyExecutionResult>;
  getLiveSnapshot: () => GridSnapshot | null;
  getLiveAudit: () => AuditResponse | null;
}

interface Props {
  snapshot: GridSnapshot | null;
  theme: ThemeMode;
  view: VkgView;
  onViewChange: (view: VkgView) => void;
  drawerOpen: boolean;
  activeTab: GridTourDrawerTab;
  guideSyncKey?: string;
  onDrawerStateChange: (open: boolean, tab?: GridTourDrawerTab) => void;
  tourStartNonce: number;
  manualLoopNonce: number;
  manualFlywheelStage: VkgFlywheelStage | null;
  manualFlywheelBlocked: boolean;
  onManualFlywheelSelect: (stage: VkgFlywheelStage) => void;
  onTourActiveChange?: (active: boolean) => void;
  onRegisterSceneSync?: (syncFn: ((snapshot: GridSnapshot) => void) | null) => void;
  onRegisterTourActionTrigger?: (triggerFn: ((targetKey: string) => Promise<boolean>) | null) => void;
  tourBridge: TourBackendBridge;
  vkgResult: VkgQueryResult | null;
  queryReplayNonce: number;
  guardrailPulse: { mode: 'pass' | 'reject'; nonce: number } | null;
  selectedAsset: SelectedAsset;
  onSelectAsset: (asset: SelectedAsset) => void;
  onQuickActionTie?: (lineId: number, close: boolean) => void;
  rightDrawer?: ReactNode;
}

export function GridStage3D({
  snapshot,
  theme,
  view,
  onViewChange,
  drawerOpen,
  activeTab,
  guideSyncKey,
  onDrawerStateChange,
  tourStartNonce,
  manualLoopNonce,
  manualFlywheelStage,
  manualFlywheelBlocked,
  onManualFlywheelSelect,
  onTourActiveChange,
  onRegisterSceneSync,
  onRegisterTourActionTrigger,
  tourBridge,
  vkgResult,
  queryReplayNonce,
  guardrailPulse,
  selectedAsset,
  onSelectAsset,
  onQuickActionTie,
  rightDrawer,
}: Props) {
  const { locale, t } = useLocale();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const prevLocaleRef = useRef(locale);

  const xpRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pinsRef = useRef<HTMLDivElement | null>(null);

  const stageRef = useRef<Stage | null>(null);
  const engineRef = useRef<VkgLayerEngine | null>(null);
  const gridSceneRef = useRef<GridSceneController | null>(null);
  const tourCtrlRef = useRef<VkgTourController | null>(null);
  const tourActionsRef = useRef<GridTourScenarioActions | null>(null);

  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const vkgResultRef = useRef(vkgResult);
  vkgResultRef.current = vkgResult;
  const selectedAssetRef = useRef(selectedAsset);
  selectedAssetRef.current = selectedAsset;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const viewRef = useRef(view);
  viewRef.current = view;
  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;
  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;
  const onDrawerStateChangeRef = useRef(onDrawerStateChange);
  onDrawerStateChangeRef.current = onDrawerStateChange;
  const onSelectAssetRef = useRef(onSelectAsset);
  onSelectAssetRef.current = onSelectAsset;
  const onTourActiveChangeRef = useRef(onTourActiveChange);
  onTourActiveChangeRef.current = onTourActiveChange;
  const onRegisterSceneSyncRef = useRef(onRegisterSceneSync);
  onRegisterSceneSyncRef.current = onRegisterSceneSync;
  const onRegisterTourActionTriggerRef = useRef(onRegisterTourActionTrigger);
  onRegisterTourActionTriggerRef.current = onRegisterTourActionTrigger;
  const tourBridgeRef = useRef(tourBridge);
  tourBridgeRef.current = tourBridge;

  const vkgInfoClickStampRef = useRef(0);
  const hasInitializedViewRef = useRef(false);
  const hasInitializedDrawerRef = useRef(false);
  const suppressNextViewFlyRef = useRef(false);
  const preTourSnapshotRef = useRef<{ view: VkgView; drawerOpen: boolean } | null>(null);
  const lastResultRef = useRef<VkgQueryResult | null>(null);
  const lastReplayNonceRef = useRef(-1);
  const lastTourNonceRef = useRef(tourStartNonce);
  const lastManualLoopNonceRef = useRef(manualLoopNonce);
  const lastAppliedSnapshotRef = useRef<GridSnapshot | null>(null);
  const lastVkgStructSigRef = useRef<string | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
      : false,
  );
  const [phase, setPhase] = useState(-1);
  const [vkgInfoTarget, setVkgInfoTarget] = useState<VkgInfoTarget | null>(null);
  const [tourState, setTourState] = useState<VkgTourState>(INITIAL_TOUR_STATE);
  const tourStateRef = useRef(tourState);
  tourStateRef.current = tourState;

  const queryOverlay = useMemo(
    () => buildQueryOverlay(vkgResult, snapshot, localeRef.current),
    [vkgResult, snapshot],
  );
  const queryOverlayRef = useRef(queryOverlay);
  queryOverlayRef.current = queryOverlay;

  const vkgInfoDetails = useMemo(
    () =>
      vkgInfoTarget ? describeVkgInfoTarget(vkgInfoTarget, snapshot, vkgResult, locale) : null,
    [vkgInfoTarget, snapshot, vkgResult, locale],
  );

  /**
   * 唯一 3D 快照应用入口：由 App.tsx 的 publishGridSnapshot() 同步直推（也作 mount/prop 兜底），
   * 每次权威快照到达均立即刷新物理母线/线路/联络开关与全部动态 Pin，绝不被旁路请求阻塞。
   */
  const applySnapshotTo3D = useCallback((nextSnap: GridSnapshot) => {
    if (!gridSceneRef.current && !engineRef.current) return;
    if (lastAppliedSnapshotRef.current === nextSnap) return;
    lastAppliedSnapshotRef.current = nextSnap;

    gridSceneRef.current?.updateSnapshot(nextSnap);

    const structSig = `${nextSnap.semantic_version}:${nextSnap.v2g_visible_in_vkg ? 1 : 0}:${nextSnap.buses.length}:${nextSnap.v2g_hubs.length}`;
    if (lastVkgStructSigRef.current !== structSig) {
      lastVkgStructSigRef.current = structSig;
      const nextCfg = buildVkgLayerConfig(
        nextSnap,
        themeRef.current,
        viewRef.current,
        localeRef.current,
      );
      engineRef.current?.updateConfig({
        bounds: nextCfg.bounds,
        locale: nextCfg.locale,
        layerLabels: nextCfg.layerLabels,
        sources: nextCfg.sources,
        classes: nextCfg.classes,
        subclasses: nextCfg.subclasses,
        ambientAnchors: nextCfg.ambientAnchors,
      });
    }
  }, []);

  const startExecutiveTour = (scenarioId = 'flywheel-loop', stepIndex = 0) => {
    const ctrl = tourCtrlRef.current;
    if (!ctrl) return;
    if (!ctrl.getState().active) {
      preTourSnapshotRef.current = {
        view: viewRef.current,
        drawerOpen: drawerOpenRef.current,
      };
    }
    setVkgInfoTarget(null);
    ctrl.switchScenario(scenarioId, stepIndex);
  };

  // 挂载 Three.js Stage + 原生 VkgLayerEngine + 物理沙盘 + 4 剧本异步防竞态 Tour 控制器
  // 卸载严格按序：tourCtrl.dispose() -> engine.dispose() -> gridScene.dispose() -> stage.dispose()
  useEffect(() => {
    const viewport = viewportRef.current;
    const pinLayer = pinsRef.current;
    if (!viewport || !pinLayer) return;

    const prefersReduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    setReducedMotion(prefersReduced);

    const stage = createStage(viewport, pinLayer, { reducedMotion: prefersReduced });
    const initialConfig = {
      ...buildVkgLayerConfig(
        snapshotRef.current,
        themeRef.current,
        viewRef.current,
        localeRef.current,
      ),
      insets: { left: 268, right: drawerOpenRef.current ? 410 : 24, top: 64, bottom: 24 },
    };

    const engine = createVkgLayerEngine(stage, initialConfig, {
      onPhase: (nextPhase) => setPhase(nextPhase),
      onInfo: (target) => {
        vkgInfoClickStampRef.current = performance.now();
        setVkgInfoTarget(target);
      },
      onMixChange: (mix) => {
        gridSceneRef.current?.setLayerMix(mix);
      },
    });

    const gridScene = createGridScene(
      stage,
      themeRef.current,
      (asset) => {
        setVkgInfoTarget(null);
        onSelectAssetRef.current(asset);
      },
      {
        shouldIgnoreClick: () => performance.now() - vkgInfoClickStampRef.current < 40,
        initialLocale: localeRef.current,
      },
    );

    stageRef.current = stage;
    engineRef.current = engine;
    gridSceneRef.current = gridScene;
    lastAppliedSnapshotRef.current = null;
    lastVkgStructSigRef.current = null;

    gridScene.setLayerMix(engine.getMix());
    if (snapshotRef.current) {
      applySnapshotTo3D(snapshotRef.current);
    }
    if (viewRef.current === 'layers') {
      const pose = engine.getLayersCameraPose();
      stage.camera.position.copy(pose.position);
      stage.controls.target.copy(pose.target);
      stage.controls.update();
    }

    onRegisterSceneSyncRef.current?.(applySnapshotTo3D);

    const tourActions: GridTourScenarioActions = {
      setViewNoFly(nextView) {
        if (viewRef.current !== nextView) {
          suppressNextViewFlyRef.current = true;
          onViewChangeRef.current(nextView);
        }
        engine.setView(nextView, { flyCamera: false });
      },
      setDrawerTab(open, tab) {
        onDrawerStateChangeRef.current(open, tab);
      },
      setTourInsets(interactive) {
        engine.setInsets(
          interactive
            ? { left: 268, right: 410, top: 64, bottom: 210 }
            : { left: 268, right: 24, top: 64, bottom: 220 },
        );
      },
      getPhysicalOverviewPose() {
        return gridScene.getPhysicalCameraPose();
      },
      getLiveSnapshot() {
        return tourBridgeRef.current.getLiveSnapshot();
      },
      getLiveAudit() {
        return tourBridgeRef.current.getLiveAudit();
      },
      tourCamera(cameraStep) {
        engine.tour(cameraStep);
      },
      demoReset(targetVersion, signal) {
        return tourBridgeRef.current.demoReset(targetVersion, signal);
      },
      injectPeakFault(signal) {
        return tourBridgeRef.current.injectPeakFault(signal);
      },
      runPresetQueryById(presetId, signal) {
        return tourBridgeRef.current.runPresetQueryById(presetId, signal);
      },
      executeTieSwitch(lineId, close, signal) {
        return tourBridgeRef.current.executeTieSwitch(lineId, close, signal);
      },
      refreshAudit(signal) {
        return tourBridgeRef.current.refreshAudit(signal);
      },
      rollbackLatestOp(signal) {
        return tourBridgeRef.current.rollbackLatestOp(signal);
      },
      prepareV2GCandidate(signal) {
        return tourBridgeRef.current.prepareV2GCandidate(signal);
      },
      applyV11Evolution(signal) {
        return tourBridgeRef.current.applyV11Evolution(signal);
      },
      markLoopCompleted() {
        tourCtrlRef.current?.markLoopCompleted();
      },
    };
    tourActionsRef.current = tourActions;

    const scenarios = buildGridTourScenarios(tourActions, localeRef.current);

    const tourCtrl = createTourController({
      storageKey: GRID_TOUR_STORAGE_KEY,
      scenarios,
      locale: localeRef.current,
      initialScenarioId: 'flywheel-loop',
      initialAutoDemo: false,
      isExternalActionBusy: () => tourBridgeRef.current.isActionBusy(),
      reducedMotion: prefersReduced,
      onChange: (nextState) => {
        setTourState(nextState);
        onTourActiveChangeRef.current?.(nextState.active);
      },
      onExit: (reason) => {
        if (reason === 'dispose') return;
        engine.tour(null);
        const saved = preTourSnapshotRef.current;
        preTourSnapshotRef.current = null;

        const restoreDrawer = saved ? saved.drawerOpen : drawerOpenRef.current;
        const restoreView = saved ? saved.view : viewRef.current;

        onDrawerStateChangeRef.current(restoreDrawer);
        engine.setInsets({
          left: 268,
          right: restoreDrawer ? 410 : 24,
          top: 64,
          bottom: 24,
        });

        if (viewRef.current !== restoreView) {
          suppressNextViewFlyRef.current = true;
          onViewChangeRef.current(restoreView);
        }
        if (restoreView === 'layers') {
          engine.setView('layers', { flyCamera: true });
        } else {
          engine.setView('physical', {
            flyCamera: true,
            customLayersPose: gridScene.getPhysicalCameraPose(),
          });
        }
      },
    });

    tourCtrlRef.current = tourCtrl;
    setTourState(tourCtrl.getState());

    // 当用户在手动引导模式下直接点击右侧高亮原业务按钮时，路由至当前导览步 triggerStepAction，
    // 确保业务动作单飞执行且卡片状态/指标/聚光环同步收敛。
    const tryTriggerActiveTourTarget = async (targetKey: string): Promise<boolean> => {
      const ctrl = tourCtrlRef.current;
      if (!ctrl) return false;
      const st = ctrl.getState();
      if (!st.active || st.status !== 'ready' || !st.step?.autoAction) return false;
      if (st.actionState === 'done' || st.actionState === 'running' || st.actionBusy) {
        return false;
      }
      if (st.step.targetSelector !== `[data-tour-target="${targetKey}"]`) return false;
      await ctrl.triggerStepAction();
      return true;
    };
    onRegisterTourActionTriggerRef.current?.(tryTriggerActiveTourTarget);

    // 独立首访键自动开启剧本 1（延迟 360ms 兼容 React StrictMode 双挂载）
    let autoStartTimer: ReturnType<typeof setTimeout> | null = null;
    if (!tourCtrl.isSeen()) {
      autoStartTimer = setTimeout(() => {
        autoStartTimer = null;
        preTourSnapshotRef.current = {
          view: viewRef.current,
          drawerOpen: drawerOpenRef.current,
        };
        setVkgInfoTarget(null);
        tourCtrl.start(0);
      }, 360);
    }

    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);

    return () => {
      if (autoStartTimer !== null) clearTimeout(autoStartTimer);
      document.removeEventListener('fullscreenchange', onFsChange);
      onRegisterTourActionTriggerRef.current?.(null);
      onRegisterSceneSyncRef.current?.(null);
      tourCtrl.dispose();
      engine.dispose();
      gridScene.dispose();
      stage.dispose();
      tourCtrlRef.current = null;
      tourActionsRef.current = null;
      engineRef.current = null;
      gridSceneRef.current = null;
      stageRef.current = null;
      lastAppliedSnapshotRef.current = null;
      lastVkgStructSigRef.current = null;
      hasInitializedViewRef.current = false;
      hasInitializedDrawerRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applySnapshotTo3D]);

  // 顶栏点击「导览剧本 (4)」重播/开启导览
  useEffect(() => {
    if (tourStartNonce !== lastTourNonceRef.current) {
      lastTourNonceRef.current = tourStartNonce;
      if (tourStartNonce > 0) {
        startExecutiveTour('flywheel-loop', 0);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourStartNonce]);

  // 外部手动完成一轮业务闭环时推进飞轮轮次
  useEffect(() => {
    if (manualLoopNonce !== lastManualLoopNonceRef.current) {
      lastManualLoopNonceRef.current = manualLoopNonce;
      if (manualLoopNonce > 0) {
        tourCtrlRef.current?.markLoopCompleted();
      }
    }
  }, [manualLoopNonce]);

  // 兜底同步配电网快照（publishGridSnapshot 直推路径已处理绝大多数实时更新，此处去重兜底）
  useEffect(() => {
    if (!snapshot) return;
    applySnapshotTo3D(snapshot);
  }, [snapshot, applySnapshotTo3D]);

  // 昼夜主题联动（深曜石 night ↔ 暖纸白 day）
  useEffect(() => {
    gridSceneRef.current?.setTheme(theme);
    engineRef.current?.setMode(themeToVkgMode(theme));
  }, [theme]);

  // 语言实时原地切换（绝不重置相机、查询动画、计时器或重触发导览 autoAction）
  useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;

    gridSceneRef.current?.setLocale(locale);

    const engine = engineRef.current;
    if (engine) {
      const cfg = buildVkgLayerConfig(snapshotRef.current, themeRef.current, viewRef.current, locale);
      const overlay = buildQueryOverlay(vkgResultRef.current, snapshotRef.current, locale);
      const labelMaps = buildQueryOverlayLabelMaps(overlay);
      const chain = buildSelectionChain(selectedAssetRef.current, snapshotRef.current, locale);
      const ts = tourStateRef.current;
      const tourMarker =
        ts.active && ts.step?.id
          ? getGridTourCameraMarker(ts.activeScenarioId, ts.step.id, locale)
          : undefined;
      engine.refreshLabels({
        locale,
        layerLabels: cfg.layerLabels,
        sources: cfg.sources,
        classes: cfg.classes,
        entityLabels: labelMaps.entityLabels,
        relationLabels: labelMaps.relationLabels,
        selectionLabel: chain?.label,
        tourMarker,
      });
    }

    const tourCtrl = tourCtrlRef.current;
    const tourActions = tourActionsRef.current;
    if (tourCtrl && tourActions) {
      tourCtrl.setLocale(locale, buildGridTourScenarios(tourActions, locale));
    }
  }, [locale]);

  // 右侧抽屉展开/收起时同步 engine.setInsets，始终居中避让侧栏与左下角飞轮
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    if (!hasInitializedDrawerRef.current) {
      hasInitializedDrawerRef.current = true;
      engine.setInsets({ left: 268, right: drawerOpen ? 410 : 24, top: 64, bottom: 24 });
      return;
    }

    const ts = tourStateRef.current;
    const isCurrentGuided = Boolean(ts.step && (ts.step.targetSelector || ts.step.autoAction));
    if (ts.active && !isCurrentGuided && (ts.step?.duration ?? 0) > 0) return;

    const bottom = ts.active ? 210 : 24;
    engine.setInsets({ left: 268, right: drawerOpen ? 410 : 24, top: 64, bottom });

    if (!ts.active && engine.getView() === 'layers' && stageRef.current) {
      const pose = engine.getLayersCameraPose();
      stageRef.current.flyToPose(pose.position, pose.target, 650);
    }
  }, [drawerOpen]);

  // physical ↔ layers 视图切换（Tour 触发时跳过默认飞行以免覆盖 Tour 镜头）
  useEffect(() => {
    const engine = engineRef.current;
    const gridScene = gridSceneRef.current;
    if (!engine || !gridScene) return;

    if (!hasInitializedViewRef.current) {
      hasInitializedViewRef.current = true;
      return;
    }

    if (suppressNextViewFlyRef.current) {
      suppressNextViewFlyRef.current = false;
      return;
    }

    if (view === 'layers') {
      if (queryOverlayRef.current) setPhase(-1);
      engine.setView('layers', { flyCamera: true });
    } else {
      setVkgInfoTarget(null);
      engine.setView('physical', {
        flyCamera: true,
        customLayersPose: gridScene.getPhysicalCameraPose(),
      });
    }
  }, [view]);

  // 真实 Ontop SPARQL 查询结果 → 四阶段查询动画叠加
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    const isNewExecution =
      vkgResult !== lastResultRef.current || queryReplayNonce !== lastReplayNonceRef.current;
    lastResultRef.current = vkgResult;
    lastReplayNonceRef.current = queryReplayNonce;

    if (!queryOverlay) {
      setPhase(-1);
      engine.showQuery(null);
      return;
    }
    if (isNewExecution) {
      setPhase(-1);
    }
    engine.showQuery(queryOverlay, { replay: isNewExecution });
  }, [queryOverlay, vkgResult, queryReplayNonce]);

  // 点选物理资产 → 拉出四层 VKG 对应链
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const chain = buildSelectionChain(selectedAsset, snapshot, localeRef.current);
    engine.select(chain);
  }, [selectedAsset, snapshot]);

  // SHACL 护栏执行脉冲反馈
  useEffect(() => {
    if (guardrailPulse) {
      gridSceneRef.current?.flashGuardrail(guardrailPulse.mode);
    }
  }, [guardrailPulse]);

  const handleResetCamera = () => {
    const stage = stageRef.current;
    const engine = engineRef.current;
    const gridScene = gridSceneRef.current;
    if (!stage || !engine || !gridScene) return;
    const pose = view === 'layers' ? engine.getLayersCameraPose() : gridScene.getPhysicalCameraPose();
    stage.flyToPose(pose.position, pose.target);
  };

  const handleReplayQuery = () => {
    const overlay = buildQueryOverlay(vkgResultRef.current, snapshotRef.current, localeRef.current);
    if (!overlay || !engineRef.current) return;
    setPhase(-1);
    engineRef.current.showQuery(overlay, { replay: true });
  };

  const handleSelectFlywheelStage = (stageKey: VkgFlywheelStage) => {
    const stageIdx = VKG_FLYWHEEL_STAGE_ORDER.indexOf(stageKey);
    if (tourStateRef.current.active && stageIdx >= 0) {
      startExecutiveTour('flywheel-loop', stageIdx);
      return;
    }
    onManualFlywheelSelect(stageKey);
  };

  const toggleFullscreen = async () => {
    const el = xpRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      await el.requestFullscreen?.();
    } else {
      await document.exitFullscreen?.();
    }
  };

  // 纯讲解自动推进步 (非交互引导步且 duration > 0) 在 .stage 挂 .is-touring 淡出周边侧栏；
  // 交互引导步 (targetSelector / autoAction / duration === 0) 始终保持右侧工作台抽屉清晰可见可点击！
  const isGuidedStep = Boolean(
    tourState.step && (tourState.step.targetSelector || tourState.step.autoAction),
  );
  const isAutoTouring =
    tourState.active && !isGuidedStep && Boolean(tourState.step && tourState.step.duration > 0);
  const stageClassName = isAutoTouring ? 'stage is-ready is-touring' : 'stage is-ready';

  const activeFlywheelStage: VkgFlywheelStage | null = tourState.active
    ? (tourState.flywheelStage ?? manualFlywheelStage)
    : manualFlywheelStage;
  const flywheelBlocked =
    tourState.runtimeBanner?.status === 'blocked' ||
    (activeFlywheelStage === 'guard' && manualFlywheelBlocked);

  const combinedGuideSyncKey = `${drawerOpen ? '1' : '0'}:${activeTab}:${guideSyncKey ?? ''}`;

  return (
    <div
      ref={xpRef}
      className={`vkg-xp grid-vkg-xp ${drawerOpen ? 'is-drawer-open' : ''} ${
        isFullscreen ? 'is-fullscreen' : ''
      }`}
      data-view={view}
    >
      <div className={stageClassName}>
        <div className="viewport" ref={viewportRef}>
          <div className="pins" ref={pinsRef} />
        </div>

        {/* 原版 4 阶段查询时间轴进度条（仅在 data-view="layers" 下显示） */}
        <ol className="steps" aria-label={t('stage.stepsAria')}>
          {PHASE_STEP_KEYS.map((key, i) => (
            <li
              key={key}
              className={i === phase ? 'is-current' : i < phase ? 'is-done' : undefined}
            >
              <span>{i + 1}</span>
              {t(key)}
            </li>
          ))}
        </ol>

        {/* 左上角极简舞台工具 */}
        <div className="stage-hud-top-left" data-tour-hide="">
          <button
            type="button"
            className="icon-btn btn-xs"
            title={t('stage.resetCameraTitle')}
            onClick={handleResetCamera}
          >
            <LocateFixed size={13} />
            <span>{t('stage.resetCamera')}</span>
          </button>
          {view === 'layers' && queryOverlay && (
            <button
              type="button"
              className="icon-btn btn-xs"
              title={t('stage.replayQueryTitle')}
              onClick={handleReplayQuery}
            >
              <Play size={12} />
              <span>{t('stage.replayQuery')}</span>
            </button>
          )}
          <button
            type="button"
            className="icon-btn btn-xs"
            title={isFullscreen ? t('stage.fullscreenExitTitle') : t('stage.fullscreenEnterTitle')}
            onClick={toggleFullscreen}
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Expand size={13} />}
            <span>{isFullscreen ? t('stage.fullscreenExit') : t('stage.fullscreenEnter')}</span>
          </button>
        </div>

        {/* 左下角紧邻飞轮右侧的极简图例 */}
        <div className="stage-legend" data-tour-hide="">
          {view === 'physical' ? (
            <>
              <span className="legend-item">
                <i className="dot dot-cyan" /> {t('stage.legendNormal')}
              </span>
              <span className="legend-item">
                <i className="dot dot-amber" /> {t('stage.legendWarn')}
              </span>
              <span className="legend-item">
                <i className="dot dot-red" /> {t('stage.legendOverload')}
              </span>
              <span className="legend-item">
                <i className="dot dot-emerald" /> {t('stage.legendV2g')}
              </span>
            </>
          ) : (
            <>
              <span className="legend-item">
                <i className="swatch swatch-onto" /> {t('stage.legendOnto')}
              </span>
              <span className="legend-item">
                <i className="swatch swatch-graph" /> {t('stage.legendGraph')}
              </span>
              <span className="legend-item">
                <i className="swatch swatch-map" /> {t('stage.legendMap')}
              </span>
            </>
          )}
        </div>

        {/* 左上偏下轻巧信息浮卡（完全避让左下角飞轮与右侧抽屉） */}
        {vkgInfoDetails ? (
          <aside className="asset-inspector-card vkg-info-card" data-tour-hide="">
            <div className="inspector-head">
              <div>
                <div className="inspector-tag-row">
                  <span className="inspector-tag">{vkgInfoDetails.tag}</span>
                  {vkgInfoDetails.badge && (
                    <span className="pill-accent">{vkgInfoDetails.badge}</span>
                  )}
                </div>
                <h4>{vkgInfoDetails.title}</h4>
              </div>
              <button
                type="button"
                className="close-btn"
                onClick={() => setVkgInfoTarget(null)}
                aria-label={t('stage.closeInfoAria')}
              >
                <X size={14} />
              </button>
            </div>
            <p className="vkg-info-summary">{vkgInfoDetails.summary}</p>
            {vkgInfoDetails.rows.length > 0 && (
              <dl className="inspector-kv">
                {vkgInfoDetails.rows.map((r) => (
                  <div key={r.label}>
                    <dt>{r.label}</dt>
                    <dd className={r.mono ? 'txt-cyan' : undefined}>{r.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </aside>
        ) : (
          selectedAsset && (
            <aside className="asset-inspector-card" data-tour-hide="">
              <div className="inspector-head">
                <div>
                  <span className="inspector-tag">
                    {selectedAsset.kind === 'bus'
                      ? t('stage.assetBusTag', { mrid: selectedAsset.data.cim_mrid })
                      : selectedAsset.kind === 'line'
                        ? t('stage.assetLineTag', { mrid: selectedAsset.data.cim_mrid })
                        : t('stage.assetV2gTag', { hubId: selectedAsset.data.hub_id })}
                  </span>
                  <h4>
                    {selectedAsset.kind === 'bus'
                      ? formatBusName(selectedAsset.data, locale)
                      : selectedAsset.kind === 'line'
                        ? formatLineName(selectedAsset.data, locale)
                        : formatV2GHubName(selectedAsset.data, locale)}
                  </h4>
                </div>
                <button
                  type="button"
                  className="close-btn"
                  onClick={() => onSelectAsset(null)}
                  aria-label={t('stage.closeAssetAria')}
                >
                  <X size={14} />
                </button>
              </div>

              {selectedAsset.kind === 'bus' && (
                <dl className="inspector-kv">
                  <div>
                    <dt>{t('stage.assetCustomer')}</dt>
                    <dd>{formatCustomerName(selectedAsset.data, locale)}</dd>
                  </div>
                  <div>
                    <dt>{t('stage.assetTier')}</dt>
                    <dd>
                      {selectedAsset.data.load_tier === 0
                        ? t('stage.assetTierSubstation')
                        : selectedAsset.data.load_tier === 1
                          ? t('stage.assetTier1')
                          : t('stage.assetTierN', { tier: selectedAsset.data.load_tier })}
                    </dd>
                  </div>
                  <div>
                    <dt>{t('stage.assetVoltage')}</dt>
                    <dd className={selectedAsset.data.vm_pu < 0.93 ? 'txt-red' : 'txt-emerald'}>
                      {selectedAsset.data.is_energized
                        ? `${selectedAsset.data.vm_pu.toFixed(4)} p.u.`
                        : t('stage.assetOutage')}
                    </dd>
                  </div>
                </dl>
              )}

              {selectedAsset.kind === 'line' && (
                <>
                  <dl className="inspector-kv">
                    <div>
                      <dt>{t('stage.assetEndpoints')}</dt>
                      <dd>
                        B{String(selectedAsset.data.from_bus_id).padStart(2, '0')} ↔ B
                        {String(selectedAsset.data.to_bus_id).padStart(2, '0')}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('stage.assetStatus')}</dt>
                      <dd
                        className={
                          selectedAsset.data.line_status === 'FAULT_TRIP' ||
                          selectedAsset.data.line_status === 'OVERLOAD'
                            ? 'txt-red'
                            : selectedAsset.data.line_status === 'WARNING'
                              ? 'txt-amber'
                              : selectedAsset.data.is_tie_switch && selectedAsset.data.is_closed
                                ? 'txt-emerald'
                                : 'txt-cyan'
                        }
                      >
                        {selectedAsset.data.line_status} (
                        {selectedAsset.data.is_closed
                          ? t('stage.assetClosed')
                          : t('stage.assetOpen')}
                        )
                      </dd>
                    </div>
                    <div>
                      <dt>{t('stage.assetLoading')}</dt>
                      <dd>{selectedAsset.data.loading_percent.toFixed(2)}%</dd>
                    </div>
                  </dl>
                  {selectedAsset.data.is_tie_switch && onQuickActionTie && (
                    <button
                      type="button"
                      className="btn-primary btn-xs full-w"
                      onClick={() =>
                        onQuickActionTie(selectedAsset.data.line_id, !selectedAsset.data.is_closed)
                      }
                    >
                      {selectedAsset.data.is_closed
                        ? t('stage.tieOpenAction')
                        : t('stage.tieCloseAction')}
                    </button>
                  )}
                </>
              )}

              {selectedAsset.kind === 'v2g' && (
                <dl className="inspector-kv">
                  <div>
                    <dt>{t('stage.v2gBus')}</dt>
                    <dd>
                      B{String(selectedAsset.data.connected_bus_id).padStart(2, '0')} (
                      {formatCustomerName(
                        {
                          bus_id: selectedAsset.data.connected_bus_id,
                          customer_name: selectedAsset.data.customer_name,
                        },
                        locale,
                      )}
                      )
                    </dd>
                  </div>
                  <div>
                    <dt>{t('stage.v2gSoc')}</dt>
                    <dd className={selectedAsset.data.soc_percent < 20 ? 'txt-red' : 'txt-emerald'}>
                      {selectedAsset.data.soc_percent.toFixed(1)}%
                    </dd>
                  </div>
                  <div>
                    <dt>{t('stage.v2gDischarge')}</dt>
                    <dd>
                      {selectedAsset.data.current_discharge_mw.toFixed(2)} /{' '}
                      {selectedAsset.data.max_discharge_mw.toFixed(2)} MW
                    </dd>
                  </div>
                </dl>
              )}

              {view === 'physical' && (
                <button
                  type="button"
                  className="btn-ghost btn-xs full-w"
                  onClick={() => onViewChange('layers')}
                >
                  <Layers size={12} />
                  <span>{t('stage.expandLayers')}</span>
                </button>
              )}
            </aside>
          )
        )}

        {/* 左下角 5 环「数据飞轮 · 业务闭环」浮卡（导览期间保持清晰可见） */}
        <VkgFlywheelCard
          stage={activeFlywheelStage}
          completedLoops={tourState.completedLoops}
          blocked={flywheelBlocked}
          onSelectStage={handleSelectFlywheelStage}
        />

        {/* 原生多剧本异步 Tour 导视讲解卡片（含聚光引导浮层与自动模拟模式） */}
        {tourCtrlRef.current && (
          <VkgTourCard
            ctrl={tourCtrlRef.current}
            state={tourState}
            reducedMotion={reducedMotion}
            guideSyncKey={combinedGuideSyncKey}
          />
        )}

        {/* 收敛后的单一右侧可折叠工作台抽屉 */}
        {rightDrawer}
      </div>
    </div>
  );
}
