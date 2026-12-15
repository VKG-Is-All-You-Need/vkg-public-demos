import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import {
  createFactoryScene,
  type FactorySceneController,
  type ThemeMode,
} from '../three/factoryScene';
import { useLocale } from '../i18n/useLocale';
import type {
  CarbonMeter,
  FactoryAsset,
  ProductionOrder,
  SparePart,
  VkgQueryResult,
} from '../types';
import {
  WAREHOUSE_ASSET_ID,
  buildQueryOverlay,
  buildQueryOverlayLabelMaps,
  describeVkgInfoTarget,
  getFactoryTourCameraMarker,
} from '../vkgAdapter';
import type {
  VkgFlywheelStage,
  VkgInfoTarget,
  VkgQueryOverlay,
  VkgTourController,
  VkgTourState,
  VkgView,
} from 'vkg-3d-layers/vkgTypes';
import { VkgFlywheelCard } from './VkgFlywheelCard';
import { VkgTourCard } from './VkgTourCard';

const PHASE_STEP_KEYS = ['stage.step1', 'stage.step2', 'stage.step3', 'stage.step4'] as const;

interface Props {
  sceneRef: MutableRefObject<FactorySceneController | null>;
  theme: ThemeMode;
  view: VkgView;
  semanticVersion: string;
  assets: FactoryAsset[];
  orders: ProductionOrder[];
  parts: SparePart[];
  carbonMeters: CarbonMeter[];
  vkgResult: VkgQueryResult | null;
  queryOverlay: VkgQueryOverlay | null;
  queryReplayKey: number;
  hitAssets: string[];
  selectedAssetId: string | null;
  drawerOpen: boolean;
  reducedMotion: boolean;
  guideSyncKey?: string | number;
  tourCtrl: VkgTourController | null;
  tourState: VkgTourState;
  flywheelStage: VkgFlywheelStage | null;
  flywheelLoops: number;
  flywheelBlocked: boolean;
  onSelectFlywheelStage: (stage: VkgFlywheelStage) => void;
  infoTarget: VkgInfoTarget | null;
  onInfoTargetChange: (target: VkgInfoTarget | null) => void;
  onSelectAsset: (assetId: string) => void;
  detailOverlay?: ReactNode;
  drawerOverlay?: ReactNode;
}

export function FactoryStage({
  sceneRef,
  theme,
  view,
  semanticVersion,
  assets,
  orders,
  parts,
  carbonMeters,
  vkgResult,
  queryOverlay,
  queryReplayKey,
  hitAssets,
  selectedAssetId,
  drawerOpen,
  reducedMotion,
  guideSyncKey,
  tourCtrl,
  tourState,
  flywheelStage,
  flywheelLoops,
  flywheelBlocked,
  onSelectFlywheelStage,
  infoTarget,
  onInfoTargetChange,
  onSelectAsset,
  detailOverlay,
  drawerOverlay,
}: Props) {
  const { locale, t } = useLocale();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const prevLocaleRef = useRef(locale);

  const viewportRef = useRef<HTMLDivElement>(null);
  const pinLayerRef = useRef<HTMLDivElement>(null);
  const lastReplayKeyRef = useRef<number>(-1);

  const [phase, setPhase] = useState<number>(-1);
  const [warehouseSelected, setWarehouseSelected] = useState<boolean>(false);

  const onSelectRef = useRef(onSelectAsset);
  onSelectRef.current = onSelectAsset;
  const onInfoRef = useRef(onInfoTargetChange);
  onInfoRef.current = onInfoTargetChange;

  const vkgResultRef = useRef(vkgResult);
  vkgResultRef.current = vkgResult;
  const assetsRef = useRef(assets);
  assetsRef.current = assets;
  const ordersRef = useRef(orders);
  ordersRef.current = orders;
  const partsRef = useRef(parts);
  partsRef.current = parts;
  const semanticVersionRef = useRef(semanticVersion);
  semanticVersionRef.current = semanticVersion;
  const tourStateRef = useRef(tourState);
  tourStateRef.current = tourState;

  useEffect(() => {
    const viewport = viewportRef.current;
    const pinLayer = pinLayerRef.current;
    if (!viewport || !pinLayer) return;

    const ctrl = createFactoryScene(viewport, pinLayer, {
      initialLocale: localeRef.current,
      initialTheme: themeRef.current,
      onSelectAsset: (id) => {
        setWarehouseSelected(false);
        onInfoRef.current(null);
        onSelectRef.current(id);
      },
      onSelectWarehouse: () => {
        setWarehouseSelected(true);
        onInfoRef.current({ type: 'source', id: 'erp' });
      },
      onPhase: (nextPhase) => setPhase(nextPhase),
      onInfo: (target) => onInfoRef.current(target),
    });
    sceneRef.current = ctrl;

    return () => {
      ctrl.dispose();
      sceneRef.current = null;
    };
  }, [sceneRef]);

  useEffect(() => {
    sceneRef.current?.setTheme(theme);
  }, [theme, sceneRef]);

  // In-place live locale refresh without touching camera, query replay, or animations
  useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;

    const overlay = buildQueryOverlay(
      vkgResultRef.current,
      assetsRef.current,
      ordersRef.current,
      partsRef.current,
      semanticVersionRef.current,
      locale,
    );
    const overlayLabelMaps = buildQueryOverlayLabelMaps(overlay);
    const ts = tourStateRef.current;
    const tourMarker =
      ts.active && ts.step?.id
        ? (getFactoryTourCameraMarker(ts.activeScenarioId, ts.step.id, locale) ?? undefined)
        : undefined;

    sceneRef.current?.setLocale(locale, {
      overlayLabelMaps,
      tourMarker,
    });
  }, [locale, sceneRef]);

  // Only fly camera on user-driven view changes; Tour calls setView(..., { flyCamera: false }) directly
  useEffect(() => {
    if (sceneRef.current && sceneRef.current.getView() !== view) {
      sceneRef.current.setView(view);
    }
    if (view === 'physical') {
      onInfoRef.current(null);
    }
  }, [view, sceneRef]);

  useEffect(() => {
    sceneRef.current?.setSemanticVersion(semanticVersion);
  }, [semanticVersion, sceneRef]);

  useEffect(() => {
    sceneRef.current?.syncData(assets, orders, parts, hitAssets, carbonMeters);
  }, [assets, orders, parts, hitAssets, carbonMeters, sceneRef]);

  useEffect(() => {
    const shouldReplay = queryReplayKey !== lastReplayKeyRef.current;
    lastReplayKeyRef.current = queryReplayKey;
    sceneRef.current?.showQuery(queryOverlay, shouldReplay);
    if (!queryOverlay) setPhase(-1);
  }, [queryOverlay, queryReplayKey, sceneRef]);

  useEffect(() => {
    if (!warehouseSelected) {
      sceneRef.current?.selectAsset(selectedAssetId, false);
    }
  }, [selectedAssetId, warehouseSelected, sceneRef]);

  const handlePickAsset = (assetId: string) => {
    setWarehouseSelected(false);
    onInfoTargetChange(null);
    onSelectAsset(assetId);
    sceneRef.current?.selectAsset(assetId, true);
  };

  const handlePickWarehouse = () => {
    setWarehouseSelected(true);
    sceneRef.current?.selectAsset(WAREHOUSE_ASSET_ID, true);
    onInfoTargetChange({ type: 'source', id: 'erp' });
  };

  // Auto-advancing non-guided tour steps fade out [data-tour-hide] panels while keeping
  // .vkg-flywheel and .tour crystal clear; guided/interactive steps keep right drawer active for spotlighting.
  const isGuidedStep = Boolean(
    tourState.active && (tourState.step?.targetSelector || tourState.step?.autoAction),
  );
  const isAutoTouring =
    tourState.active && !isGuidedStep && (tourState.step?.duration ?? 0) > 0;
  const stageClassName = [
    'stage',
    'is-ready',
    isAutoTouring ? 'is-touring' : '',
    drawerOpen && !isAutoTouring ? 'has-drawer' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const infoContent = infoTarget
    ? describeVkgInfoTarget(infoTarget, semanticVersion, locale)
    : null;

  return (
    <div className={stageClassName}>
      <div className="viewport" ref={viewportRef}>
        <div className="pins" ref={pinLayerRef} />
      </div>

      {/* Native 4-phase VKG query execution capsule bar (auto-hidden in physical view) */}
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

      {/* Lightweight Dismissible Floating Detail Card (Top-Left: VKG Info OR Machine Telemetry) */}
      {infoContent ? (
        <aside className="vkg-info-card" data-tour-hide="" role="status">
          <div className="vkg-info-head">
            <span className="vkg-info-kicker">{infoContent.kicker}</span>
            <button
              type="button"
              className="detail-close-btn"
              onClick={() => onInfoTargetChange(null)}
              aria-label={t('stage.closeInfoAria')}
            >
              ×
            </button>
          </div>
          <h4>{infoContent.title}</h4>
          <p>{infoContent.description}</p>
          <div className="vkg-info-tags">
            {infoContent.tags.map((tag) => (
              <code key={tag}>{tag}</code>
            ))}
          </div>
        </aside>
      ) : (
        detailOverlay
      )}

      {/* Single Collapsible Right Workbench Drawer (4 Single-Row Business Tabs) */}
      {drawerOverlay}

      {/* 5-Ring Data Flywheel Card (Bottom-Left; stays visible & live during .is-touring) */}
      <VkgFlywheelCard
        stage={flywheelStage}
        completedLoops={flywheelLoops}
        blocked={flywheelBlocked}
        onSelectStage={onSelectFlywheelStage}
      />

      {/* Native Multi-Scenario Async Tour Card */}
      <VkgTourCard
        ctrl={tourCtrl}
        state={tourState}
        reducedMotion={reducedMotion}
        guideSyncKey={guideSyncKey}
      />

      {/* Compact Bottom Quick-Focus Asset Strip (shifted right of .vkg-flywheel) */}
      <div className="stage-hud-bottom" data-tour-hide="">
        <div className="asset-pills">
          {assets.map((a) => {
            const riskCls =
              a.status === 'MAINTENANCE_SCHEDULED'
                ? 'mitigated'
                : a.risk_level.toLowerCase();
            const isSelected = !warehouseSelected && selectedAssetId === a.asset_id;
            return (
              <button
                key={a.asset_id}
                type="button"
                className={`asset-pill ${isSelected ? 'is-selected' : ''} risk-${riskCls}`}
                onClick={() => handlePickAsset(a.asset_id)}
              >
                <span className="pill-dot" />
                <span>{a.asset_id}</span>
                <span className="pill-rul">{a.rul_hours.toFixed(0)}h</span>
              </button>
            );
          })}
          <button
            type="button"
            className={`asset-pill ${warehouseSelected ? 'is-selected' : ''}`}
            onClick={handlePickWarehouse}
            title={t('stage.warehouseTitle')}
          >
            <span className="pill-dot warehouse" />
            <span>{t('stage.warehousePill')}</span>
          </button>
          <span className="hud-sep" aria-hidden="true" />
          {view === 'layers' && queryOverlay && (
            <button
              type="button"
              className="asset-pill hud-mini-act"
              onClick={() => sceneRef.current?.replayQuery()}
              title={t('stage.replayQueryTitle')}
            >
              {t('stage.replayQuery')}
            </button>
          )}
          <button
            type="button"
            className="asset-pill hud-mini-act"
            onClick={() => sceneRef.current?.resetView()}
          >
            {t('stage.overviewBtn')}
          </button>
        </div>
      </div>
    </div>
  );
}
