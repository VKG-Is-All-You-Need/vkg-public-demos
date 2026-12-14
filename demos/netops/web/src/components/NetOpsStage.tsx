import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api } from '../api';
import {
  createNetOpsPhysicalScene,
  themeToVkgMode,
  type NetOpsPhysicalScene,
  type ThemeMode,
} from '../three/netopsScene';
import type { MetricSample, OverviewData, SelectedEntity, VkgQueryResult } from '../types';
import {
  buildNetOpsVkgConfig,
  buildSelectionChainForEntity,
  createNetOpsTourScenarios,
  describeVkgInfoTarget,
  FLYWHEEL_STAGE_TO_SCENARIO1_STEP,
  getNetOpsStageInsets,
  NETOPS_TOUR_STORAGE_KEY,
  TOUR_STEP_ACTION_MAP,
  type NetOpsTourActionKey,
  type NetOpsWorkbenchTab,
  type VkgInfoDetail,
} from '../vkgAdapter';
import { createStage, type Stage } from 'vkg-3d-layers/stage';
import { createVkgLayerEngine } from 'vkg-3d-layers/vkgLayers';
import { createTourController } from 'vkg-3d-layers/vkgTour';
import type {
  VkgFlywheelStage,
  VkgLayerEngine,
  VkgQueryOverlay,
  VkgTourController,
  VkgTourEnterContext,
  VkgTourState,
  VkgTourStepRuntimePatch,
  VkgView,
} from 'vkg-3d-layers/vkgTypes';
import { MetricWaveform } from './MetricWaveform';
import { VkgFlywheelCard } from './VkgFlywheelCard';
import { VkgTourCard } from './VkgTourCard';

const PHASE_STEPS = ['规则推理', '语义翻译', '跨库查询', '业务融合'] as const;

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
  activeScenarioId: 'flywheel-loop',
  scenarios: [],
  flywheelStage: null,
  completedLoops: 0,
  autoDemo: false,
  actionState: 'idle',
  actionError: null,
  actionBusy: false,
  timerDurationMs: 0,
};

export interface ManualFlywheelState {
  stage: VkgFlywheelStage | null;
  blocked: boolean;
  completedLoops: number;
}

export interface NetOpsTourActionDrivers {
  isExternalActionBusy: () => boolean;
  refreshOverview: (options?: {
    signal?: AbortSignal;
    preloaded?: OverviewData;
    clearHighlights?: boolean;
  }) => Promise<OverviewData | null>;
  refreshSideChannels: (options?: { signal?: AbortSignal }) => Promise<void>;
  runPresetQuery: (presetId: string, signal?: AbortSignal) => Promise<VkgQueryResult | null>;
  executeDangerIsolate: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  executeDangerReroute: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  executeHealAll: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  executeUndoLatest: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  executeEvolveApplyV11: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  executeQueryRdma: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  executeQuerySlaBlast: (ctx: VkgTourEnterContext) => Promise<VkgTourStepRuntimePatch>;
  ensureFaultReady: (signal?: AbortSignal) => Promise<OverviewData | null>;
  ensureV11CandidateReady: (signal?: AbortSignal) => Promise<void>;
  resetToV10AndInjectFault: (
    actor: string,
    signal?: AbortSignal,
  ) => Promise<{
    overview: OverviewData | null;
    ticketId: string;
    alarmsGenerated: number;
  }>;
  resetToV10Baseline: (actor: string, signal?: AbortSignal) => Promise<OverviewData | null>;
  reconcileAfterTourExit: () => void;
}

export interface NetOpsStageHandle {
  startTour: (scenarioId?: string, startStep?: number) => void;
  markLoopCompleted: () => void;
  applyAuthoritativeOverview: (nextOverview: OverviewData, nextHighlightIds?: Set<string>) => void;
  tryTriggerMatchingTourAction: (actionKey: NetOpsTourActionKey) => Promise<boolean>;
}

interface Props {
  overview: OverviewData | null;
  theme: ThemeMode;
  view: VkgView;
  drawerOpen: boolean;
  externalBusy: boolean;
  guideSyncKey: number;
  manualFlywheel: ManualFlywheelState;
  tourActions: NetOpsTourActionDrivers;
  onViewChange: (view: VkgView) => void;
  onOpenDrawerTab: (tab: NetOpsWorkbenchTab) => void;
  onRestoreAfterTour: (view: VkgView, drawerOpen: boolean) => void;
  onTourActiveChange?: (active: boolean, hideDrawer: boolean) => void;
  onFlywheelClickOutsideTour?: (stage: VkgFlywheelStage) => void;
  queryOverlay: VkgQueryOverlay | null;
  querySeq: number;
  highlightIds?: Set<string>;
  drawerSlot?: ReactNode;
}

export const NetOpsStage = forwardRef<NetOpsStageHandle, Props>(function NetOpsStage(
  {
    overview,
    theme,
    view,
    drawerOpen,
    externalBusy,
    guideSyncKey,
    manualFlywheel,
    tourActions,
    onViewChange,
    onOpenDrawerTab,
    onRestoreAfterTour,
    onTourActiveChange,
    onFlywheelClickOutsideTour,
    queryOverlay,
    querySeq,
    highlightIds,
    drawerSlot,
  },
  ref,
) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pinLayerRef = useRef<HTMLDivElement | null>(null);

  const stageRef = useRef<Stage | null>(null);
  const sceneRef = useRef<NetOpsPhysicalScene | null>(null);
  const engineRef = useRef<VkgLayerEngine | null>(null);
  const tourCtrlRef = useRef<VkgTourController | null>(null);

  const overviewRef = useRef<OverviewData | null>(overview);
  overviewRef.current = overview;
  const themeRef = useRef<ThemeMode>(theme);
  themeRef.current = theme;
  const viewRef = useRef<VkgView>(view);
  viewRef.current = view;
  const drawerOpenRef = useRef<boolean>(drawerOpen);
  drawerOpenRef.current = drawerOpen;
  const highlightIdsRef = useRef<Set<string> | undefined>(highlightIds);
  highlightIdsRef.current = highlightIds;

  const tourActionsRef = useRef<NetOpsTourActionDrivers>(tourActions);
  tourActionsRef.current = tourActions;
  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;
  const onOpenDrawerTabRef = useRef(onOpenDrawerTab);
  onOpenDrawerTabRef.current = onOpenDrawerTab;
  const onRestoreAfterTourRef = useRef(onRestoreAfterTour);
  onRestoreAfterTourRef.current = onRestoreAfterTour;
  const onTourActiveChangeRef = useRef(onTourActiveChange);
  onTourActiveChangeRef.current = onTourActiveChange;

  const prevViewRef = useRef<VkgView>(view);
  const skipNextViewFlyRef = useRef<boolean>(false);
  const preTourSnapshotRef = useRef<{ view: VkgView; drawerOpen: boolean } | null>(null);
  const lastAppliedSnapshotRef = useRef<{
    overview: OverviewData | null;
    highlightIds: Set<string> | undefined;
  }>({ overview: null, highlightIds: undefined });

  const [selected, setSelected] = useState<SelectedEntity | null>(null);
  const selectedRef = useRef<SelectedEntity | null>(selected);
  selectedRef.current = selected;

  const [vkgInfo, setVkgInfo] = useState<VkgInfoDetail | null>(null);
  const [phase, setPhase] = useState<number>(-1);
  const [samples, setSamples] = useState<MetricSample[]>([]);
  const [autoRotate, setAutoRotate] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [tourState, setTourState] = useState<VkgTourState>(INITIAL_TOUR_STATE);

  const tourStateRef = useRef<VkgTourState>(tourState);
  tourStateRef.current = tourState;

  // Authoritative 3D scene + VKG layer engine synchronization helper
  const applyOverviewTo3D = useCallback(
    (nextOverview: OverviewData, nextHighlightIds?: Set<string>) => {
      const resolvedHighlights = nextHighlightIds ?? highlightIdsRef.current;
      overviewRef.current = nextOverview;
      if (nextHighlightIds !== undefined) {
        highlightIdsRef.current = nextHighlightIds;
      }
      lastAppliedSnapshotRef.current = {
        overview: nextOverview,
        highlightIds: resolvedHighlights,
      };

      const scene = sceneRef.current;
      if (scene) {
        scene.updateData(nextOverview, resolvedHighlights);
      }

      const engine = engineRef.current;
      if (engine) {
        const nextCfg = buildNetOpsVkgConfig(nextOverview, {
          mode: themeToVkgMode(themeRef.current),
          initialView: viewRef.current,
          drawerOpen: drawerOpenRef.current,
        });
        engine.updateConfig({
          layerLabels: nextCfg.layerLabels,
          sources: nextCfg.sources,
          classes: nextCfg.classes,
          subclasses: nextCfg.subclasses,
          ambientAnchors: nextCfg.ambientAnchors,
        });
      }

      const curSelected = selectedRef.current;
      if (curSelected) {
        const refreshed = scene?.getEntityById(curSelected.id) ?? null;
        if (refreshed) {
          setSelected(refreshed);
          engine?.select(buildSelectionChainForEntity(refreshed, nextOverview));
        } else {
          setSelected(null);
          engine?.select(null);
        }
      }
    },
    [],
  );

  const startTourInternal = (scenarioId?: string, startStep = 0) => {
    const ctrl = tourCtrlRef.current;
    if (!ctrl) return;
    if (!tourStateRef.current.active) {
      preTourSnapshotRef.current = {
        view: viewRef.current,
        drawerOpen: drawerOpenRef.current,
      };
    }
    setVkgInfo(null);
    setSelected(null);
    if (scenarioId) {
      ctrl.switchScenario(scenarioId, startStep);
    } else {
      ctrl.start(startStep);
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      startTour: startTourInternal,
      markLoopCompleted: () => {
        tourCtrlRef.current?.markLoopCompleted();
      },
      applyAuthoritativeOverview: applyOverviewTo3D,
      async tryTriggerMatchingTourAction(actionKey: NetOpsTourActionKey): Promise<boolean> {
        const ctrl = tourCtrlRef.current;
        if (!ctrl) return false;
        const st = ctrl.getState();
        if (!st.active || st.status !== 'ready' || !st.step) return false;
        if (TOUR_STEP_ACTION_MAP[st.step.id] !== actionKey) return false;
        if (
          st.actionState !== 'guiding' &&
          st.actionState !== 'clicking' &&
          st.actionState !== 'error'
        ) {
          return false;
        }
        await ctrl.triggerStepAction();
        return true;
      },
    }),
    [applyOverviewTo3D],
  );

  // Mount Three.js Stage + Physical Clos Fabric + Native VkgLayerEngine + Multi-Scenario TourController once.
  // Strict unmount order: ctrl.dispose() -> engine.dispose() -> scene.dispose() -> stage.dispose().
  useEffect(() => {
    const container = viewportRef.current;
    const pinLayer = pinLayerRef.current;
    if (!container || !pinLayer) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setReducedMotion(prefersReduced);

    const initialMode = themeToVkgMode(themeRef.current);
    const stage = createStage(container, pinLayer, { reducedMotion: prefersReduced });

    const scene = createNetOpsPhysicalScene(stage, (entity) => {
      setVkgInfo(null);
      setSelected(entity);
      engineRef.current?.select(buildSelectionChainForEntity(entity, overviewRef.current));
    });
    scene.setMode(initialMode);

    const engine = createVkgLayerEngine(
      stage,
      buildNetOpsVkgConfig(overviewRef.current, {
        mode: initialMode,
        initialView: viewRef.current,
        drawerOpen: drawerOpenRef.current,
      }),
      {
        onPhase: (nextPhase) => {
          setPhase(nextPhase);
        },
        onInfo: (target) => {
          setSelected(null);
          setVkgInfo(describeVkgInfoTarget(target, overviewRef.current));
        },
        onMixChange: (mix) => {
          scene.applyMix(mix);
        },
      },
    );

    const scenarios = createNetOpsTourScenarios({
      setViewWithoutFly(nextView) {
        skipNextViewFlyRef.current = true;
        engine.setView(nextView, { flyCamera: false });
        onViewChangeRef.current(nextView);
      },
      setInsets(insets) {
        engine.setInsets(insets);
      },
      tourCamera(step) {
        engine.tour(step);
      },
      getPhysicalOverviewPose() {
        return scene.getOverviewPose();
      },
      getCurrentOverview() {
        return overviewRef.current;
      },
      refreshOverview(options) {
        return tourActionsRef.current.refreshOverview(options);
      },
      refreshSideChannels(options) {
        return tourActionsRef.current.refreshSideChannels(options);
      },
      runPresetQuery(presetId, signal) {
        return tourActionsRef.current.runPresetQuery(presetId, signal);
      },
      openDrawerToTab(tab) {
        onOpenDrawerTabRef.current(tab);
      },
      executeDangerIsolate(ctx) {
        return tourActionsRef.current.executeDangerIsolate(ctx);
      },
      executeDangerReroute(ctx) {
        return tourActionsRef.current.executeDangerReroute(ctx);
      },
      executeHealAll(ctx) {
        return tourActionsRef.current.executeHealAll(ctx);
      },
      executeUndoLatest(ctx) {
        return tourActionsRef.current.executeUndoLatest(ctx);
      },
      executeEvolveApplyV11(ctx) {
        return tourActionsRef.current.executeEvolveApplyV11(ctx);
      },
      executeQueryRdma(ctx) {
        return tourActionsRef.current.executeQueryRdma(ctx);
      },
      executeQuerySlaBlast(ctx) {
        return tourActionsRef.current.executeQuerySlaBlast(ctx);
      },
      ensureFaultReady(signal) {
        return tourActionsRef.current.ensureFaultReady(signal);
      },
      ensureV11CandidateReady(signal) {
        return tourActionsRef.current.ensureV11CandidateReady(signal);
      },
      resetToV10AndInjectFault(actor, signal) {
        return tourActionsRef.current.resetToV10AndInjectFault(actor, signal);
      },
      resetToV10Baseline(actor, signal) {
        return tourActionsRef.current.resetToV10Baseline(actor, signal);
      },
    });

    const ctrl = createTourController({
      storageKey: NETOPS_TOUR_STORAGE_KEY,
      scenarios,
      initialScenarioId: 'flywheel-loop',
      initialAutoDemo: false,
      isExternalActionBusy: () => tourActionsRef.current.isExternalActionBusy(),
      reducedMotion: prefersReduced,
      onChange(nextState) {
        tourStateRef.current = nextState;
        setTourState(nextState);
        const stepGuided = Boolean(nextState.step?.targetSelector || nextState.step?.autoAction);
        const hideDrawer = nextState.active && !stepGuided && (nextState.step?.duration ?? 0) > 0;
        onTourActiveChangeRef.current?.(nextState.active, hideDrawer);
      },
      onExit(reason) {
        engine.tour(null);
        if (reason === 'dispose') return;
        const saved = preTourSnapshotRef.current ?? { view: 'physical', drawerOpen: true };
        preTourSnapshotRef.current = null;

        engine.setInsets(getNetOpsStageInsets(saved.drawerOpen));
        onRestoreAfterTourRef.current(saved.view, saved.drawerOpen);

        if (saved.view === viewRef.current) {
          if (saved.view === 'layers') {
            const pose = engine.getLayersCameraPose();
            stage.flyToPose(pose.position, pose.target);
          } else {
            scene.focusOverview();
          }
        }

        // Reconcile 3D + UI state against authoritative backend snapshot after Esc / skip / complete
        tourActionsRef.current.reconcileAfterTourExit();
      },
    });

    stageRef.current = stage;
    sceneRef.current = scene;
    engineRef.current = engine;
    tourCtrlRef.current = ctrl;
    setTourState(ctrl.getState());

    // If overview already arrived before mount finished, apply immediately
    if (overviewRef.current) {
      applyOverviewTo3D(overviewRef.current, highlightIdsRef.current);
    }

    if (viewRef.current === 'layers') {
      const pose = engine.getLayersCameraPose();
      stage.camera.position.copy(pose.position);
      stage.controls.target.copy(pose.target);
      stage.controls.update();
    }

    // First-visit auto-start Scenario 1 (safe under React 19 StrictMode: dispose() does not markSeen)
    let autoStartTimer: ReturnType<typeof setTimeout> | null = null;
    if (!ctrl.isSeen()) {
      autoStartTimer = setTimeout(() => {
        if (!ctrl.isSeen() && !ctrl.getState().active) {
          preTourSnapshotRef.current = {
            view: viewRef.current,
            drawerOpen: drawerOpenRef.current,
          };
          ctrl.start(0);
        }
      }, 240);
    }

    return () => {
      if (autoStartTimer !== null) clearTimeout(autoStartTimer);
      ctrl.dispose();
      tourCtrlRef.current = null;
      engine.dispose();
      engineRef.current = null;
      scene.dispose();
      sceneRef.current = null;
      stageRef.current = null;
      stage.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync Day/Night theme across physical scene & VKG layer engine
  useEffect(() => {
    const mode = themeToVkgMode(theme);
    sceneRef.current?.setMode(mode);
    engineRef.current?.setMode(mode);
  }, [theme]);

  // Sync physical <-> layers view & smooth camera flight (respecting Tour flyCamera:false)
  useEffect(() => {
    const engine = engineRef.current;
    const scene = sceneRef.current;
    if (!engine || !scene) return;
    const prev = prevViewRef.current;
    prevViewRef.current = view;

    if (skipNextViewFlyRef.current) {
      skipNextViewFlyRef.current = false;
      return;
    }

    if (view === 'layers') {
      engine.setView('layers');
    } else {
      engine.setView('physical');
      if (prev !== 'physical') {
        scene.focusOverview();
      }
    }
  }, [view]);

  // Sync right workbench drawer insets so 3D framing automatically avoids the side drawer
  const prevDrawerRef = useRef<boolean>(drawerOpen);
  useEffect(() => {
    const engine = engineRef.current;
    const stage = stageRef.current;
    if (!engine || !stage) return;
    const changed = prevDrawerRef.current !== drawerOpen;
    prevDrawerRef.current = drawerOpen;

    if (tourStateRef.current.active) return;

    engine.setInsets(getNetOpsStageInsets(drawerOpen));
    if (changed && viewRef.current === 'layers') {
      const pose = engine.getLayersCameraPose();
      stage.flyToPose(pose.position, pose.target, 700);
    }
  }, [drawerOpen]);

  // Sync auto-rotate
  useEffect(() => {
    sceneRef.current?.setAutoRotate(autoRotate);
  }, [autoRotate]);

  // Sync live topology, telemetry, highlight links, and v1.0 <-> v1.1 dynamic ontology evolution
  useEffect(() => {
    if (!overview) return;
    if (
      lastAppliedSnapshotRef.current.overview === overview &&
      lastAppliedSnapshotRef.current.highlightIds === highlightIds
    ) {
      return;
    }
    applyOverviewTo3D(overview, highlightIds);
  }, [overview, highlightIds, applyOverviewTo3D]);

  // Sync real Ontop SPARQL query overlay & trigger 4-phase animated timeline
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (!queryOverlay) {
      setPhase(-1);
      engine.showQuery(null);
      return;
    }
    setPhase(0);
    engine.showQuery(queryOverlay, { replay: true });
  }, [queryOverlay, querySeq]);

  // Fetch OTel time-series waveform when a physical entity popover is opened
  const metricTarget = selected?.metricEntityId;
  useEffect(() => {
    if (!metricTarget) return;
    const ac = new AbortController();
    api
      .getMetrics(metricTarget, ac.signal)
      .then((res) => setSamples(res.samples))
      .catch(() => {
        if (!ac.signal.aborted) setSamples([]);
      });
    return () => ac.abort();
  }, [metricTarget, overview?.kpis.prov_record_count, overview?.kpis.active_alarm_count]);

  const handleResetCamera = () => {
    if (view === 'layers') {
      const engine = engineRef.current;
      const stage = stageRef.current;
      if (engine && stage) {
        const pose = engine.getLayersCameraPose();
        stage.flyToPose(pose.position, pose.target);
      }
    } else {
      sceneRef.current?.focusOverview();
    }
  };

  const handleReplayQuery = () => {
    if (!queryOverlay || !engineRef.current) return;
    setPhase(0);
    engineRef.current.showQuery(queryOverlay, { replay: true });
  };

  const handleClosePopover = () => {
    setVkgInfo(null);
    setSelected(null);
    engineRef.current?.select(null);
  };

  const handleSelectFlywheelStage = (stage: VkgFlywheelStage) => {
    if (tourState.active) {
      startTourInternal('flywheel-loop', FLYWHEEL_STAGE_TO_SCENARIO1_STEP[stage]);
      return;
    }
    onFlywheelClickOutsideTour?.(stage);
  };

  // Non-guided auto-advancing tour steps add .is-touring to fade out [data-tour-hide] chrome;
  // guided interactive steps (with targetSelector or autoAction) ALWAYS keep the right drawer visible & spotlight-ready.
  const isGuidedStep = Boolean(tourState.step?.targetSelector || tourState.step?.autoAction);
  const isAutoTouring = tourState.active && !isGuidedStep && (tourState.step?.duration ?? 0) > 0;
  const stageClassName = isAutoTouring ? 'stage is-ready is-touring' : 'stage is-ready';

  const effectiveFlywheelStage = tourState.active
    ? tourState.flywheelStage
    : manualFlywheel.stage;
  const effectiveFlywheelBlocked = tourState.active
    ? tourState.runtimeBanner?.status === 'blocked'
    : manualFlywheel.blocked;
  const effectiveCompletedLoops = tourState.completedLoops + manualFlywheel.completedLoops;

  return (
    <div className={stageClassName} aria-label="3D 智算与通信网络动态本体舞台">
      <div className="viewport" ref={viewportRef}>
        <div className="pins" ref={pinLayerRef} />
      </div>

      {/* Native VKG 4-Phase Query Execution Pill Bar (visible in layers view) */}
      <ol className="steps" aria-label="跨系统语义查询四阶段">
        {PHASE_STEPS.map((label, i) => (
          <li
            key={label}
            className={i === phase ? 'is-current' : i < phase ? 'is-done' : undefined}
          >
            <span>{i + 1}</span>
            {label}
          </li>
        ))}
      </ol>

      {/* Lightweight Closable Floating Info / Telemetry Card (Top-Left, only when clicked) */}
      {(vkgInfo || selected) && (
        <aside className="stage-info-card hud-glass" data-tour-hide="">
          <div className="info-card-head">
            <div style={{ minWidth: 0 }}>
              <div className="info-card-badge">
                {vkgInfo ? vkgInfo.badge : `资产详情 · ${selected!.layer}`}
              </div>
              <div className="info-card-title">{vkgInfo ? vkgInfo.title : selected!.label}</div>
            </div>
            <button
              type="button"
              className="btn btn-xs"
              aria-label="关闭信息浮卡"
              onClick={handleClosePopover}
            >
              ✕
            </button>
          </div>

          {vkgInfo ? (
            <div className="info-card-body">
              <p className="muted-note">{vkgInfo.description}</p>
              <div className="inspector-kv">
                {Object.entries(vkgInfo.properties).map(([k, v]) => (
                  <div key={k} style={{ display: 'contents' }}>
                    <span className="inspector-k">{k}</span>
                    <span className="inspector-v">{v}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            selected && (
              <div className="info-card-body">
                <MetricWaveform
                  samples={samples}
                  title={`实时遥测 · ${selected.metricEntityId ?? selected.id}`}
                />
                <div className="inspector-kv">
                  {Object.entries(selected.properties).map(([k, v]) => (
                    <div key={k} style={{ display: 'contents' }}>
                      <span className="inspector-k">{k}</span>
                      <span className="inspector-v">{v == null ? '—' : String(v)}</span>
                    </div>
                  ))}
                </div>
                {view === 'physical' && (
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() => onViewChange('layers')}
                  >
                    在架构分层查看对应关系
                  </button>
                )}
              </div>
            )
          )}
        </aside>
      )}

      {/* 5-Ring Data Flywheel Card (docked bottom-left, stays visible during .is-touring) */}
      <VkgFlywheelCard
        stage={effectiveFlywheelStage}
        completedLoops={effectiveCompletedLoops}
        blocked={effectiveFlywheelBlocked}
        onSelectStage={handleSelectFlywheelStage}
      />

      {/* Compact Camera Controls + Legend (placed right of Flywheel, hidden during any active Tour) */}
      <div className="stage-hud-bl" data-tour-hide="" hidden={tourState.active}>
        <div className="hud-mini-actions">
          <button type="button" className="btn btn-xs" onClick={handleResetCamera}>
            全景复位
          </button>
          <button
            type="button"
            className="btn btn-danger btn-xs"
            onClick={() => {
              onViewChange('physical');
              sceneRef.current?.focusFaultLink();
            }}
          >
            聚焦故障光路
          </button>
          {overview?.rdma_semantic_active && (
            <button
              type="button"
              className="btn btn-rdma btn-xs"
              onClick={() => {
                onViewChange('physical');
                sceneRef.current?.focusRdmaBay();
              }}
            >
              聚焦智算 GPU
            </button>
          )}
          {view === 'layers' && queryOverlay && (
            <button type="button" className="btn btn-primary btn-xs" onClick={handleReplayQuery}>
              重播流向
            </button>
          )}
          <button
            type="button"
            className={`btn btn-xs ${autoRotate ? 'btn-primary' : ''}`}
            onClick={() => setAutoRotate((v) => !v)}
          >
            {autoRotate ? '停转' : '环绕'}
          </button>
        </div>

        <div className="hud-mini-legend">
          {view === 'layers' ? (
            <>
              <span>
                <i className="legend-dot" style={{ background: '#49bbdd' }} />
                资产库
              </span>
              <span>
                <i className="legend-dot" style={{ background: '#f05a5b' }} />
                监控库
              </span>
              <span>
                <i className="legend-dot" style={{ background: '#e6c07b' }} />
                工单 / 规则
              </span>
              {overview?.rdma_semantic_active && (
                <span>
                  <i className="legend-dot" style={{ background: '#a78bfa' }} />
                  智算 GPU (v1.1)
                </span>
              )}
              <span>◎ 跨库融合实体</span>
            </>
          ) : (
            <>
              <span>
                <i className="legend-dot" style={{ background: '#49bbdd' }} />
                主用光路
              </span>
              <span>
                <i className="legend-dot" style={{ background: '#3ec88f' }} />
                安全接管
              </span>
              <span>
                <i className="legend-dot" style={{ background: '#e3bd73' }} />
                高载预警
              </span>
              <span>
                <i className="legend-dot" style={{ background: '#f05a5b' }} />
                光衰故障
              </span>
              <span>
                <i className="legend-dot" style={{ background: '#a78bfa' }} />
                v1.1 智算 GPU
              </span>
            </>
          )}
        </div>
      </div>

      {/* Multi-Scenario Tour Narration Card (.tour) + Spotlight Guide Overlay */}
      <VkgTourCard
        ctrl={tourCtrlRef.current}
        state={tourState}
        reducedMotion={reducedMotion}
        guideSyncKey={guideSyncKey}
        externalBusy={externalBusy}
      />

      {/* Single Collapsible Right Workbench Drawer */}
      {drawerSlot}
    </div>
  );
});
