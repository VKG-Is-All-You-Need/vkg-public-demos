import React, { useEffect, useRef, useState } from 'react';
import {
  formatCrewName,
  formatCrewSpecialty,
  formatDrainName,
  formatFacilityName,
  formatFacilityType,
  formatNodeName,
  formatNodeType,
  formatPipeClass,
  formatPipeMaterial,
  formatPipeName,
  formatRuntimeError,
  formatStatusLabel,
  formatValveName,
  formatValveRole,
  formatValveTeam,
} from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type {
  PlanView,
  QueryExecutionResult,
  SelectedEntity,
  Snapshot,
} from '../types';
import {
  createWaterScene,
  type ThemeMode,
  type ViewMode,
  type WaterSceneController,
} from '../three/waterScene';
import type {
  VkgFlywheelStage,
  VkgInfoTarget,
  VkgTourController,
  VkgTourState,
} from 'vkg-3d-layers/vkgTypes';
import { describeVkgInfoTarget } from '../vkgAdapter';
import { Minimap } from './Minimap';
import { VkgFlywheelCard } from './VkgFlywheelCard';
import { VkgTourCard } from './VkgTourCard';

interface Props {
  snapshot: Snapshot | null;
  activeQuery: QueryExecutionResult | null;
  theme: ThemeMode;
  viewMode: ViewMode;
  selected: SelectedEntity | null;
  onSelect: (entity: SelectedEntity | null) => void;
  vkgInfo: VkgInfoTarget | null;
  onVkgInfoChange: (target: VkgInfoTarget | null) => void;
  drawerOpen: boolean;
  tourCtrl: VkgTourController | null;
  tourState: VkgTourState;
  isAutoTouring: boolean;
  reducedMotion?: boolean;
  guideSyncKey?: string;
  flywheelStage: VkgFlywheelStage | null;
  flywheelLoops: number;
  flywheelBlocked: boolean;
  onSelectFlywheelStage: (stage: VkgFlywheelStage) => void;
  onControllerReady: (ctrl: WaterSceneController | null) => void;
  onQuickCloseValve?: (valveId: string) => void;
  busy?: boolean;
  rightDrawer?: React.ReactNode;
}

export const WaterStage3D: React.FC<Props> = ({
  snapshot,
  activeQuery,
  theme,
  viewMode,
  selected,
  onSelect,
  vkgInfo,
  onVkgInfoChange,
  drawerOpen,
  tourCtrl,
  tourState,
  isAutoTouring,
  reducedMotion = false,
  guideSyncKey,
  flywheelStage,
  flywheelLoops,
  flywheelBlocked,
  onSelectFlywheelStage,
  onControllerReady,
  onQuickCloseValve,
  busy,
  rightDrawer,
}) => {
  const { locale, t } = useLocale();
  const localeRef = useRef(locale);
  localeRef.current = locale;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pinsRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<WaterSceneController | null>(null);
  const onSelectRef = useRef(onSelect);
  const onVkgInfoRef = useRef(onVkgInfoChange);
  const onReadyRef = useRef(onControllerReady);
  onSelectRef.current = onSelect;
  onVkgInfoRef.current = onVkgInfoChange;
  onReadyRef.current = onControllerReady;

  const [planView, setPlanView] = useState<PlanView | null>(null);
  const [autoRotate, setAutoRotate] = useState<boolean>(true);
  const [minimapOpen, setMinimapOpen] = useState<boolean>(false);
  const [phase, setPhase] = useState<number>(-1);
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    const container = viewportRef.current;
    const pinLayer = pinsRef.current;
    if (!container || !pinLayer) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let ctrl: WaterSceneController | null = null;
    try {
      ctrl = createWaterScene(
        container,
        pinLayer,
        {
          onSelect: (ent) => {
            if (ent) {
              onVkgInfoRef.current(null);
              setMinimapOpen(false);
            }
            onSelectRef.current(ent);
          },
          onView: (v) => setPlanView(v),
          onPhase: (nextPhase) => setPhase(nextPhase),
          onInfo: (target) => {
            onSelectRef.current(null);
            setMinimapOpen(false);
            onVkgInfoRef.current(target);
          },
        },
        {
          theme,
          view: viewMode,
          reducedMotion,
          insets: { right: drawerOpen ? 410 : 24, top: 64, bottom: 24 },
          locale: localeRef.current,
        },
      );
      controllerRef.current = ctrl;
      setWebglError(null);
      onReadyRef.current(ctrl);
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WEBGL_INIT_FAILED');
    }

    return () => {
      onReadyRef.current(null);
      ctrl?.dispose();
      controllerRef.current = null;
    };
    // Mount once; theme/view/data/insets sync via dedicated effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (snapshot && controllerRef.current) {
      controllerRef.current.updateData(snapshot);
    }
  }, [snapshot]);

  useEffect(() => {
    controllerRef.current?.highlightQuery(activeQuery);
  }, [activeQuery]);

  useEffect(() => {
    controllerRef.current?.setSelected(selected);
  }, [selected]);

  useEffect(() => {
    controllerRef.current?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    controllerRef.current?.setView(viewMode);
    if (viewMode === 'physical') {
      onVkgInfoRef.current(null);
    }
  }, [viewMode]);

  useEffect(() => {
    controllerRef.current?.setAutoRotate(autoRotate);
  }, [autoRotate]);

  const vkgInfoDetails = vkgInfo ? describeVkgInfoTarget(vkgInfo, snapshot, locale) : null;
  const querySteps = [
    t('stage.step1'),
    t('stage.step2'),
    t('stage.step3'),
    t('stage.step4'),
  ] as const;
  const hasVisibleDrawer = drawerOpen && !isAutoTouring;
  const stageClassName = [
    'stage',
    webglError ? '' : 'is-ready',
    isAutoTouring ? 'is-touring' : '',
    tourState.active ? 'is-tour-active' : '',
    hasVisibleDrawer ? 'has-open-drawer' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section className="stage-host">
      <div className={stageClassName}>
        <div className="viewport" ref={viewportRef}>
          <div className="pins" ref={pinsRef} />
          {webglError && (
            <div className="stage-fallback">
              <span>
                {t('stage.webglFallback', {
                    error:
                    webglError === 'WEBGL_INIT_FAILED'
                      ? locale === 'en'
                        ? 'WebGL initialization failed'
                        : 'WebGL 初始化失败'
                      : formatRuntimeError(webglError, locale) ?? webglError,
                })}
              </span>
            </div>
          )}
        </div>

        {/* Native VKG 4-Stage Query Timeline Pill Bar (auto-hidden in physical view) */}
        <ol className="steps" aria-label={t('stage.stepsAria')}>
          {querySteps.map((label, i) => (
            <li
              key={i}
              className={i === phase ? 'is-current' : i < phase ? 'is-done' : undefined}
            >
              <span>{i + 1}</span>
              {label}
            </li>
          ))}
        </ol>

        {/* Top-Left Collapsible 2D Minimap + Micro Stage Controls (data-tour-hide: zero overlap with bottom-left Flywheel!) */}
        <div className="stage-top-left" data-tour-hide="">
          <div className="stage-toolbar">
            <button
              type="button"
              className={minimapOpen ? 'is-pressed' : ''}
              onClick={() => {
                setMinimapOpen((v) => !v);
                if (!minimapOpen) {
                  onSelect(null);
                  onVkgInfoChange(null);
                }
              }}
              title={t('stage.minimapToggleTitle')}
            >
              {t('stage.minimapBtn', { arrow: minimapOpen ? '▴' : '▾' })}
            </button>
            <button
              type="button"
              className={autoRotate ? 'is-pressed' : ''}
              onClick={() => setAutoRotate((v) => !v)}
              title={t('stage.autoRotateTitle')}
            >
              {autoRotate ? t('stage.autoRotatePause') : t('stage.autoRotatePlay')}
            </button>
            <button
              type="button"
              onClick={() => controllerRef.current?.resetView()}
              title={t('stage.resetViewTitle')}
            >
              {t('stage.resetView')}
            </button>
            {viewMode === 'layers' && activeQuery && (
              <button
                type="button"
                onClick={() => controllerRef.current?.replayQuery()}
                title={t('stage.replayQueryTitle')}
              >
                {t('stage.replayQuery')}
              </button>
            )}
          </div>

          {minimapOpen && !selected && !vkgInfoDetails && (
            <Minimap
              snapshot={snapshot}
              planView={planView}
              activeQuery={activeQuery}
              theme={theme}
              onFocusPoint={(x, y) => controllerRef.current?.focusCityPoint(x, y, 360)}
            />
          )}

          {/* Lightweight Top-Left Floating Inspector Card (Physical Entity or VKG onInfo) */}
          {selected && (
            <aside className="inspector-card">
              <div className="inspector-head">
                <span className="tag tag-accent">{t(`inspector.kind.${selected.kind}`)}</span>
                <button
                  type="button"
                  className="icon-close"
                  aria-label={t('common.close')}
                  onClick={() => onSelect(null)}
                >
                  ✕
                </button>
              </div>
              {selected.kind === 'facility' && (
                <>
                  <h4>{formatFacilityName(selected.data, locale)}</h4>
                  <dl className="kv-grid">
                    <dt>{t('inspector.facilityId')}</dt><dd>{selected.data.facility_id}</dd>
                    <dt>{t('inspector.type')}</dt>
                    <dd>
                      {formatFacilityType(selected.data.facility_type, locale)}
                      {selected.data.is_critical ? ` · ${t('inspector.criticalBadge')}` : ''}
                    </dd>
                    <dt>{t('inspector.servedByNode')}</dt><dd>{selected.data.served_by_node_id}</dd>
                    <dt>{t('inspector.pressure')}</dt>
                    <dd className={selected.data.pressure_m < selected.data.min_pressure_m ? 'text-danger' : 'text-ok'}>
                      {selected.data.pressure_m.toFixed(2)} mH₂O ({t('inspector.redlineSuffix', { min: selected.data.min_pressure_m })})
                    </dd>
                    <dt>{t('inspector.pressureDrop')}</dt><dd>-{selected.data.pressure_drop_m.toFixed(2)} mH₂O</dd>
                  </dl>
                </>
              )}
              {selected.kind === 'valve' && (
                <>
                  <h4>{formatValveName(selected.data, locale)}</h4>
                  <dl className="kv-grid">
                    <dt>{t('inspector.valveId')}</dt><dd>{selected.data.valve_id}</dd>
                    <dt>{t('inspector.role')}</dt><dd>{formatValveRole(selected.data.valve_role, locale)}</dd>
                    <dt>{t('inspector.status')}</dt>
                    <dd className={selected.data.status === 'CLOSED' ? 'text-danger' : 'text-ok'}>
                      {formatStatusLabel(selected.data.status, locale)} (v{selected.data.row_version})
                    </dd>
                    <dt>{t('inspector.pipeId')}</dt><dd>{selected.data.pipe_id}</dd>
                    <dt>{t('inspector.crewTeam')}</dt><dd>{formatValveTeam(selected.data.crew_team, locale)}</dd>
                  </dl>
                  {onQuickCloseValve && selected.data.status === 'OPEN' && (
                    <button
                      type="button"
                      className="btn btn-sm btn-warn"
                      disabled={busy}
                      onClick={() => onQuickCloseValve(selected.data.valve_id)}
                    >
                      {t('inspector.quickCloseValve')}
                    </button>
                  )}
                </>
              )}
              {selected.kind === 'pipe' && (
                <>
                  <h4>{formatPipeName(selected.data, locale)}</h4>
                  <dl className="kv-grid">
                    <dt>{t('inspector.segmentId')}</dt>
                    <dd>{selected.data.pipe_id} ({formatPipeClass(selected.data.pipe_class, locale)})</dd>
                    <dt>{t('inspector.endpoints')}</dt><dd>{selected.data.from_node_id} → {selected.data.to_node_id}</dd>
                    <dt>{t('inspector.specMaterial')}</dt>
                    <dd>DN{selected.data.diameter_mm} · {formatPipeMaterial(selected.data.material, locale)}</dd>
                    <dt>{t('inspector.flow')}</dt><dd>{selected.data.flow_lps.toFixed(2)} L/s ({selected.data.velocity_ms.toFixed(2)} m/s)</dd>
                    <dt>{t('inspector.status')}</dt><dd>{formatStatusLabel(selected.data.status, locale)}</dd>
                  </dl>
                </>
              )}
              {selected.kind === 'node' && (
                <>
                  <h4>{formatNodeName(selected.data, locale)}</h4>
                  <dl className="kv-grid">
                    <dt>{t('inspector.nodeId')}</dt>
                    <dd>{selected.data.node_id} ({formatNodeType(selected.data.node_type, locale)})</dd>
                    <dt>{t('inspector.pressure')}</dt>
                    <dd className={selected.data.alert_level === 'CRITICAL' ? 'text-danger' : 'text-ok'}>
                      {selected.data.pressure_m.toFixed(2)} mH₂O
                    </dd>
                    <dt>{t('inspector.pressureDrop')}</dt><dd>-{selected.data.pressure_drop_m.toFixed(2)} mH₂O</dd>
                    <dt>{t('inspector.alertLevel')}</dt><dd>{formatStatusLabel(selected.data.alert_level, locale)}</dd>
                  </dl>
                </>
              )}
              {selected.kind === 'crew' && (
                <>
                  <h4>{formatCrewName(selected.data, locale)}</h4>
                  <dl className="kv-grid">
                    <dt>{t('inspector.crewId')}</dt><dd>{selected.data.crew_id} ({selected.data.team_code})</dd>
                    <dt>{t('inspector.status')}</dt><dd>{formatStatusLabel(selected.data.status, locale)}</dd>
                    <dt>{t('inspector.specialty')}</dt><dd>{formatCrewSpecialty(selected.data, locale)}</dd>
                    <dt>{t('inspector.workOrder')}</dt><dd>{selected.data.assigned_order_id ?? t('inspector.standby')}</dd>
                  </dl>
                </>
              )}
              {selected.kind === 'drain' && (
                <>
                  <h4>{formatDrainName(selected.data, locale)}</h4>
                  <dl className="kv-grid">
                    <dt>{t('inspector.drainId')}</dt><dd>{selected.data.drain_id} (v1.1)</dd>
                    <dt>{t('inspector.waterLevel')}</dt>
                    <dd className={selected.data.water_level_cm >= selected.data.flood_risk_threshold_cm ? 'text-danger' : 'text-storm'}>
                      {selected.data.water_level_cm.toFixed(1)} cm / {t('inspector.threshold', { threshold: selected.data.flood_risk_threshold_cm })}
                    </dd>
                    <dt>{t('inspector.rainfall')}</dt><dd>{selected.data.rainfall_mm_hr} mm/hr</dd>
                    <dt>{t('inspector.status')}</dt><dd>{formatStatusLabel(selected.data.drain_status, locale)}</dd>
                  </dl>
                </>
              )}
              {selected.kind === 'leak' && (
                <>
                  <h4>{t('inspector.leakHeading', { leakId: selected.data.leak_id })}</h4>
                  <dl className="kv-grid">
                    <dt>{t('inspector.burstPipe')}</dt><dd>{selected.data.pipe_id}</dd>
                    <dt>{t('inspector.status')}</dt>
                    <dd className={selected.data.status === 'ACTIVE' ? 'text-danger' : 'text-ok'}>
                      {formatStatusLabel(selected.data.status, locale)}
                    </dd>
                    <dt>{t('inspector.leakFlow')}</dt><dd>{selected.data.leak_flow_lps.toFixed(2)} L/s</dd>
                    <dt>{t('inspector.maxDrop')}</dt><dd>-{selected.data.pressure_drop_m.toFixed(2)} mH₂O</dd>
                  </dl>
                </>
              )}
            </aside>
          )}

          {!selected && vkgInfoDetails && (
            <aside className="inspector-card">
              <div className="inspector-head">
                <span className="tag tag-warn">{vkgInfoDetails.badge}</span>
                <button
                  type="button"
                  className="icon-close"
                  aria-label={t('common.close')}
                  onClick={() => onVkgInfoChange(null)}
                >
                  ✕
                </button>
              </div>
              <h4>{vkgInfoDetails.title}</h4>
              <p className="muted-sm">{vkgInfoDetails.subtitle}</p>
              <dl className="kv-grid">
                {vkgInfoDetails.rows.map((row) => (
                  <React.Fragment key={row.label}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </aside>
          )}
        </div>

        {/* 5-Ring Data Flywheel Card (bottom-left, stays crisp and visible during .is-touring) */}
        <VkgFlywheelCard
          stage={flywheelStage}
          completedLoops={flywheelLoops}
          blocked={flywheelBlocked}
          onSelectStage={onSelectFlywheelStage}
        />

        {/* Multi-Scenario Executive Guided Tour Card (.tour) */}
        {tourCtrl && (
          <VkgTourCard
            ctrl={tourCtrl}
            state={tourState}
            reducedMotion={reducedMotion}
            guideSyncKey={guideSyncKey}
          />
        )}

        {/* Single Collapsible Right-Hand Workbench Drawer */}
        {rightDrawer}
      </div>
    </section>
  );
};
