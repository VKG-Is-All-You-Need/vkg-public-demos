import React, { useEffect, useRef, useState } from 'react';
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

const QUERY_STEPS = ['规则推理', '语义翻译', '原地查询', '融合结果'] as const;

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
        },
      );
      controllerRef.current = ctrl;
      setWebglError(null);
      onReadyRef.current(ctrl);
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL 初始化失败');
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

  const vkgInfoDetails = vkgInfo ? describeVkgInfoTarget(vkgInfo, snapshot) : null;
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
              <span>3D WebGL 降级提示：{webglError}（可使用左上角 2D 平面图与右侧工作台）</span>
            </div>
          )}
        </div>

        {/* Native VKG 4-Stage Query Timeline Pill Bar (auto-hidden in physical view) */}
        <ol className="steps" aria-label="跨系统查询四阶段进度">
          {QUERY_STEPS.map((label, i) => (
            <li
              key={label}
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
              title="展开/收起 2D 管网平面图"
            >
              🗺 平面图 {minimapOpen ? '▴' : '▾'}
            </button>
            <button
              type="button"
              className={autoRotate ? 'is-pressed' : ''}
              onClick={() => setAutoRotate((v) => !v)}
              title="切换自动环绕"
            >
              {autoRotate ? '⏸ 环绕' : '▶ 环绕'}
            </button>
            <button
              type="button"
              onClick={() => controllerRef.current?.resetView()}
              title="重置相机视角"
            >
              ↺ 归位
            </button>
            {viewMode === 'layers' && activeQuery && (
              <button
                type="button"
                onClick={() => controllerRef.current?.replayQuery()}
                title="重播跨库粒子查询流"
              >
                ▶ 重播流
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
                <span className="tag tag-accent">{selected.kind.toUpperCase()}</span>
                <button type="button" className="icon-close" onClick={() => onSelect(null)}>
                  ✕
                </button>
              </div>
              {selected.kind === 'facility' && (
                <>
                  <h4>{selected.data.name}</h4>
                  <dl className="kv-grid">
                    <dt>对象编号</dt><dd>{selected.data.facility_id}</dd>
                    <dt>类型</dt><dd>{selected.data.facility_type}{selected.data.is_critical ? ' · 关键保压' : ''}</dd>
                    <dt>供水节点</dt><dd>{selected.data.served_by_node_id}</dd>
                    <dt>实时水压</dt>
                    <dd className={selected.data.pressure_m < selected.data.min_pressure_m ? 'text-danger' : 'text-ok'}>
                      {selected.data.pressure_m.toFixed(2)} mH₂O (红线 {selected.data.min_pressure_m}m)
                    </dd>
                    <dt>压降幅值</dt><dd>-{selected.data.pressure_drop_m.toFixed(2)} mH₂O</dd>
                  </dl>
                </>
              )}
              {selected.kind === 'valve' && (
                <>
                  <h4>{selected.data.name}</h4>
                  <dl className="kv-grid">
                    <dt>阀门编号</dt><dd>{selected.data.valve_id}</dd>
                    <dt>角色</dt><dd>{selected.data.valve_role}</dd>
                    <dt>状态</dt>
                    <dd className={selected.data.status === 'CLOSED' ? 'text-danger' : 'text-ok'}>
                      {selected.data.status} (v{selected.data.row_version})
                    </dd>
                    <dt>控制管段</dt><dd>{selected.data.pipe_id}</dd>
                    <dt>运维班组</dt><dd>{selected.data.crew_team}</dd>
                  </dl>
                  {onQuickCloseValve && selected.data.status === 'OPEN' && (
                    <button
                      type="button"
                      className="btn btn-sm btn-warn"
                      disabled={busy}
                      onClick={() => onQuickCloseValve(selected.data.valve_id)}
                    >
                      试关此阀（触发保压红线校验）
                    </button>
                  )}
                </>
              )}
              {selected.kind === 'pipe' && (
                <>
                  <h4>{selected.data.name}</h4>
                  <dl className="kv-grid">
                    <dt>管段编号</dt><dd>{selected.data.pipe_id} ({selected.data.pipe_class})</dd>
                    <dt>起止节点</dt><dd>{selected.data.from_node_id} → {selected.data.to_node_id}</dd>
                    <dt>管径材质</dt><dd>DN{selected.data.diameter_mm} · {selected.data.material}</dd>
                    <dt>实时流量</dt><dd>{selected.data.flow_lps.toFixed(2)} L/s ({selected.data.velocity_ms.toFixed(2)} m/s)</dd>
                    <dt>状态</dt><dd>{selected.data.status}</dd>
                  </dl>
                </>
              )}
              {selected.kind === 'node' && (
                <>
                  <h4>{selected.data.name}</h4>
                  <dl className="kv-grid">
                    <dt>节点编号</dt><dd>{selected.data.node_id} ({selected.data.node_type})</dd>
                    <dt>实时水压</dt>
                    <dd className={selected.data.alert_level === 'CRITICAL' ? 'text-danger' : 'text-ok'}>
                      {selected.data.pressure_m.toFixed(2)} mH₂O
                    </dd>
                    <dt>压降幅值</dt><dd>-{selected.data.pressure_drop_m.toFixed(2)} mH₂O</dd>
                    <dt>告警级别</dt><dd>{selected.data.alert_level}</dd>
                  </dl>
                </>
              )}
              {selected.kind === 'crew' && (
                <>
                  <h4>{selected.data.name}</h4>
                  <dl className="kv-grid">
                    <dt>车队编号</dt><dd>{selected.data.crew_id} ({selected.data.team_code})</dd>
                    <dt>状态</dt><dd>{selected.data.status}</dd>
                    <dt>专长</dt><dd>{selected.data.specialty}</dd>
                    <dt>工单号</dt><dd>{selected.data.assigned_order_id ?? '空闲待命'}</dd>
                  </dl>
                </>
              )}
              {selected.kind === 'drain' && (
                <>
                  <h4>{selected.data.name}</h4>
                  <dl className="kv-grid">
                    <dt>排水井</dt><dd>{selected.data.drain_id} (v1.1)</dd>
                    <dt>当前液位</dt>
                    <dd className={selected.data.water_level_cm >= selected.data.flood_risk_threshold_cm ? 'text-danger' : 'text-storm'}>
                      {selected.data.water_level_cm.toFixed(1)} cm / 警戒 {selected.data.flood_risk_threshold_cm} cm
                    </dd>
                    <dt>降雨强度</dt><dd>{selected.data.rainfall_mm_hr} mm/hr</dd>
                    <dt>状态</dt><dd>{selected.data.drain_status}</dd>
                  </dl>
                </>
              )}
              {selected.kind === 'leak' && (
                <>
                  <h4>爆管告警 · {selected.data.leak_id}</h4>
                  <dl className="kv-grid">
                    <dt>爆管管段</dt><dd>{selected.data.pipe_id}</dd>
                    <dt>状态</dt><dd className={selected.data.status === 'ACTIVE' ? 'text-danger' : 'text-ok'}>{selected.data.status}</dd>
                    <dt>漏损流量</dt><dd>{selected.data.leak_flow_lps.toFixed(2)} L/s</dd>
                    <dt>最大压降</dt><dd>-{selected.data.pressure_drop_m.toFixed(2)} mH₂O</dd>
                  </dl>
                </>
              )}
            </aside>
          )}

          {!selected && vkgInfoDetails && (
            <aside className="inspector-card">
              <div className="inspector-head">
                <span className="tag tag-warn">{vkgInfoDetails.badge}</span>
                <button type="button" className="icon-close" onClick={() => onVkgInfoChange(null)}>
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
