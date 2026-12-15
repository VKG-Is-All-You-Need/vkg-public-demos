/**
 * Urban Lifeline Smart Water Network 3D Stage (Three.js).
 * Physical urban water infrastructure (surface sensitive buildings + translucent ground
 * + underground WNTR pipe network + emergency crews + v1.1 stormwater drains)
 * mounted with the verbatim vkg-3d-layers engine (originating from VKG-Is-All-You-Need @ 9b4614b).
 */
import * as THREE from 'three';
import type { Locale } from 'vkg-i18n';
import type {
  PlanView,
  QueryExecutionResult,
  SelectedEntity,
  Snapshot,
} from '../types';
import {
  formatCrewName,
  formatDrainName,
  formatFacilityName,
  formatPumpName,
  formatStatusLabel,
  formatValveRole,
} from '../i18n/domain';
import { createStage } from 'vkg-3d-layers/stage';
import { createBeamTexture, escapeHtml } from 'vkg-3d-layers/util';
import {
  ACCENT,
  AMBER,
  PALETTE,
  VKG_FLAT_SCALE,
  createVkgLayerEngine,
} from 'vkg-3d-layers/vkgLayers';
import type {
  VkgCameraPose,
  VkgInfoTarget,
  VkgInsets,
  VkgLayerEngine,
  VkgMode,
  VkgSetViewOptions,
  VkgTourCameraStep,
  VkgView,
} from 'vkg-3d-layers/vkgTypes';
import {
  BUILDING_HEIGHT_SCALE,
  UNDERGROUND_Y,
  WORLD_HALF_D,
  WORLD_HALF_W,
  WORLD_SCALE_X,
  WORLD_SCALE_Z,
  buildWaterLayerConfig,
  buildWaterQueryOverlay,
  buildWaterQueryOverlayLabelMaps,
  buildWaterSelectionChain,
  cityToWorld,
  worldToCity,
} from '../vkgAdapter';

export type ThemeMode = 'dark' | 'light';
export type ViewMode = VkgView;

export interface WaterSceneCallbacks {
  onSelect(entity: SelectedEntity | null): void;
  onView(view: PlanView): void;
  onPhase?(phase: number): void;
  onInfo?(target: VkgInfoTarget): void;
}

export interface WaterSceneController {
  updateData(snapshot: Snapshot): void;
  highlightQuery(result: QueryExecutionResult | null): void;
  setSelected(entity: SelectedEntity | null): void;
  replayQuery(): void;
  setTheme(theme: ThemeMode): void;
  setLocale(locale: Locale, tourMarker?: string | null): void;
  setView(view: ViewMode, options?: VkgSetViewOptions): void;
  setInsets(insets: Partial<VkgInsets>): void;
  tour(step: VkgTourCameraStep | null): void;
  setAutoRotate(enabled: boolean): void;
  resetView(): void;
  focusCityPoint(cityX: number, cityY: number, distance?: number): void;
  focusEntity(entity: SelectedEntity): void;
  dispose(): void;
}

const SIGNAL_COLORS: Record<
  ThemeMode,
  {
    accent: THREE.Color;
    amber: THREE.Color;
    danger: THREE.Color;
    ok: THREE.Color;
    storm: THREE.Color;
    flood: THREE.Color;
    steel: THREE.Color;
  }
> = {
  dark: {
    accent: ACCENT,
    amber: AMBER,
    danger: new THREE.Color('#f05252'),
    ok: new THREE.Color('#38c985'),
    storm: new THREE.Color('#8b7cf6'),
    flood: new THREE.Color('#a855f7'),
    steel: new THREE.Color('#64748b'),
  },
  light: {
    accent: new THREE.Color('#0e7490'),
    amber: new THREE.Color('#b45309'),
    danger: new THREE.Color('#c82333'),
    ok: new THREE.Color('#15803d'),
    storm: new THREE.Color('#6d28d9'),
    flood: new THREE.Color('#7e22ce'),
    steel: new THREE.Color('#64748b'),
  },
};

const FACILITY_COLORS: Record<string, { dark: string; light: string }> = {
  hospital: { dark: '#38bdf8', light: '#0284c7' },
  school: { dark: '#4ade80', light: '#15803d' },
  fire_hydrant: { dark: '#fb923c', light: '#ea580c' },
  residential: { dark: '#64748b', light: '#94a3b8' },
  water_plant: { dark: '#e3bd73', light: '#b47d19' },
};

const toVkgMode = (theme: ThemeMode): VkgMode => (theme === 'dark' ? 'night' : 'day');

function seededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createWindowTexture(): THREE.CanvasTexture {
  const size = 256;
  const cells = 8;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  const rand = seededRandom(17);
  const cell = size / cells;
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      if (rand() > 0.44) continue;
      const warm = 185 + Math.round(rand() * 65);
      ctx.fillStyle = `rgb(255, ${warm}, ${Math.round(warm * 0.62)})`;
      ctx.fillRect(c * cell + cell * 0.22, r * cell + cell * 0.2, cell * 0.56, cell * 0.48);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildWaterPinHtml(title: string, metric: string | null, badge?: string): string {
  const badgeHtml = badge ? `<em class="pin-water-badge">${escapeHtml(badge)}</em>` : '';
  const metricHtml = metric ? `<span>${escapeHtml(metric)}</span>` : '';
  return `${badgeHtml}<b>${escapeHtml(title)}</b>${metricHtml}`;
}

function rebindSelectedEntity(
  selected: SelectedEntity | null,
  snap: Snapshot,
): SelectedEntity | null {
  if (!selected) return null;
  switch (selected.kind) {
    case 'facility': {
      const f = snap.facilities.find((item) => item.facility_id === selected.data.facility_id);
      return f ? { kind: 'facility', data: f } : null;
    }
    case 'valve': {
      const v = snap.valves.find((item) => item.valve_id === selected.data.valve_id);
      return v ? { kind: 'valve', data: v } : null;
    }
    case 'pipe': {
      const p = snap.pipes.find((item) => item.pipe_id === selected.data.pipe_id);
      return p ? { kind: 'pipe', data: p } : null;
    }
    case 'node': {
      const n = snap.nodes.find((item) => item.node_id === selected.data.node_id);
      return n ? { kind: 'node', data: n } : null;
    }
    case 'crew': {
      const c = snap.crews.find((item) => item.crew_id === selected.data.crew_id);
      return c ? { kind: 'crew', data: c } : null;
    }
    case 'drain': {
      const d = snap.drains.find((item) => item.drain_id === selected.data.drain_id);
      return d ? { kind: 'drain', data: d } : null;
    }
    case 'leak': {
      const l = snap.leaks.find((item) => item.leak_id === selected.data.leak_id);
      return l ? { kind: 'leak', data: l } : null;
    }
  }
}

interface FlowBead {
  from: THREE.Vector3;
  to: THREE.Vector3;
  phase: number;
  speed: number;
}

export function createWaterScene(
  container: HTMLElement,
  pinLayer: HTMLElement,
  callbacks: WaterSceneCallbacks,
  options: {
    theme: ThemeMode;
    view: ViewMode;
    reducedMotion: boolean;
    insets?: Partial<VkgInsets>;
    locale?: Locale;
  },
): WaterSceneController {
  const stage = createStage(container, pinLayer, { reducedMotion: options.reducedMotion });
  const { scene, camera, controls } = stage;

  let theme: ThemeMode = options.theme;
  let view: ViewMode = options.view;
  let currentLocale: Locale = options.locale ?? 'zh';
  let currentSnapshot: Snapshot | null = null;
  let currentQuery: QueryExecutionResult | null = null;
  let currentSelected: SelectedEntity | null = null;
  let vkgInfoHandled = false;
  let touring = false;
  let currentInsets: VkgInsets = {
    left: options.insets?.left ?? 0,
    right: options.insets?.right ?? 24,
    top: options.insets?.top ?? 64,
    bottom: options.insets?.bottom ?? 24,
  };

  const windowTex = createWindowTexture();
  const beamTex = createBeamTexture();

  // ── Ground & Translucent Urban Grid (allows seeing underground pipe network at y = -14) ──
  const groundMat = new THREE.MeshStandardMaterial({
    transparent: true,
    opacity: 0.46,
    roughness: 0.92,
    depthWrite: false,
  });
  const groundPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD_HALF_W * 2 + 420, WORLD_HALF_D * 2 + 420),
    groundMat,
  );
  groundPlane.rotation.x = -Math.PI / 2;
  groundPlane.position.y = -0.35;
  groundPlane.receiveShadow = true;
  groundPlane.renderOrder = 0;
  scene.add(groundPlane);

  let grid: THREE.GridHelper | null = null;
  const rebuildGrid = (gridColor: number, isLight: boolean) => {
    if (grid) {
      scene.remove(grid);
      grid.geometry.dispose();
      const mat = grid.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => m.dispose());
      } else {
        mat.dispose();
      }
      grid = null;
    }
    const nextGrid = new THREE.GridHelper(WORLD_HALF_W * 2, 20, gridColor, gridColor);
    nextGrid.scale.set(1, 1, WORLD_HALF_D / WORLD_HALF_W);
    const nextMat = nextGrid.material as THREE.LineBasicMaterial;
    nextMat.transparent = true;
    nextMat.opacity = isLight ? 0.52 : 0.42;
    nextGrid.position.y = 0.05;
    scene.add(nextGrid);
    grid = nextGrid;
  };

  // Subtle decorative context city blocks (heights 18-36, smoothly compressed with mix)
  const contextGroup = new THREE.Group();
  const contextMat = new THREE.MeshStandardMaterial({
    roughness: 0.88,
    metalness: 0.05,
    transparent: true,
    opacity: 0.56,
  });
  const ctxRand = seededRandom(2026);
  const contextSpots: Array<[number, number, number, number, number]> = [
    [160, 480, 52, 42, 20],
    [260, 310, 60, 44, 24],
    [250, 610, 48, 38, 19],
    [340, 180, 56, 40, 22],
    [350, 740, 58, 42, 26],
    [680, 710, 54, 38, 24],
    [980, 710, 56, 44, 28],
    [1010, 210, 62, 46, 22],
    [1180, 240, 48, 42, 20],
    [660, 960, 64, 38, 18],
    [320, 960, 52, 36, 18],
    [980, 960, 54, 40, 19],
  ];
  for (const [cx, cy, w, d, h] of contextSpots) {
    const hVar = h + ctxRand() * 12;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w * WORLD_SCALE_X, hVar, d * WORLD_SCALE_Z),
      contextMat,
    );
    mesh.position.copy(cityToWorld(cx, cy, hVar / 2));
    mesh.receiveShadow = true;
    mesh.userData.origHeight = hVar;
    contextGroup.add(mesh);
  }
  scene.add(contextGroup);

  // ── Dynamic Physical Scene Groups (Layer 0 urban infrastructure) ──
  const facilitiesGroup = new THREE.Group();
  const hydraulicGroup = new THREE.Group();
  hydraulicGroup.position.y = UNDERGROUND_Y;
  const opsGroup = new THREE.Group();
  const queryOverlayGroup = new THREE.Group();
  scene.add(facilitiesGroup, hydraulicGroup, opsGroup, queryOverlayGroup);

  const pickables: THREE.Object3D[] = [];
  const facilityMeshes: Array<{ mesh: THREE.Mesh; height: number; id: string }> = [];
  const leakBeams: Array<{ mesh: THREE.Mesh; height: number; baseOpacity: number }> = [];
  const pulseRings: Array<{ mesh: THREE.Mesh; baseRadius: number; phase: number }> = [];
  const flowBeads: FlowBead[] = [];
  let beadInstanced: THREE.InstancedMesh | null = null;
  let pumpSpinner: THREE.Object3D | null = null;

  // Shared geometries
  const beadGeo = new THREE.SphereGeometry(2.8, 10, 8);
  const valveGeo = new THREE.CylinderGeometry(7.5, 8.5, 6.5, 8);
  const hydrantGeo = new THREE.CylinderGeometry(2.8, 3.6, 12, 10);
  const drainGeo = new THREE.CylinderGeometry(6.5, 6.5, 16, 16);
  const junctionGeo = new THREE.SphereGeometry(6.2, 16, 12);
  const tankGeo = new THREE.CylinderGeometry(14, 16, 20, 24);
  stage.markShared(beadGeo);
  stage.markShared(valveGeo);
  stage.markShared(hydrantGeo);
  stage.markShared(drainGeo);
  stage.markShared(junctionGeo);
  stage.markShared(tankGeo);

  const applyPhysicalCompression = (mix: number) => {
    const scale = 1 - (1 - VKG_FLAT_SCALE) * mix; // 1.0 -> 0.3
    for (const item of facilityMeshes) {
      item.mesh.scale.y = scale;
      item.mesh.position.y = (item.height * scale) / 2;
    }
    for (const child of contextGroup.children) {
      const origH = (child.userData.origHeight as number) || 20;
      child.scale.y = scale;
      child.position.y = (origH * scale) / 2;
    }
    for (const beam of leakBeams) {
      const beamScale = 1 - 0.78 * mix;
      beam.mesh.scale.y = beamScale;
      beam.mesh.position.y = (beam.height * beamScale) / 2 + 1;
      (beam.mesh.material as THREE.MeshBasicMaterial).opacity =
        beam.baseOpacity * (1 - 0.55 * mix);
    }
  };

  // ── Mount Verbatim VKG 4-Layer Engine onto Shared Stage ──
  const engine: VkgLayerEngine = createVkgLayerEngine(
    stage,
    {
      ...buildWaterLayerConfig(null, toVkgMode(theme), view, currentLocale),
      insets: { ...currentInsets },
    },
    {
      onPhase: (phase) => callbacks.onPhase?.(phase),
      onInfo: (target) => {
        vkgInfoHandled = true;
        queueMicrotask(() => {
          vkgInfoHandled = false;
        });
        callbacks.onInfo?.(target);
      },
      onMixChange: (mix) => {
        applyPhysicalCompression(mix);
      },
    },
  );

  // ── Physical Label Pins Builder (supports instant in-place locale refresh) ──
  const rebuildPhysicalPins = (snap: Snapshot) => {
    stage.removePins('pin-dynamic');
    const isEn = currentLocale === 'en';

    for (const fac of snap.facilities) {
      const isAlert = fac.is_critical && fac.pressure_m < snap.world.critical_min_pressure_m;
      const isWarn =
        !isAlert &&
        fac.is_critical &&
        (fac.alert_level === 'LOW_PRESSURE' || fac.pressure_drop_m >= 10);
      const facName = formatFacilityName(fac, currentLocale);

      if (fac.facility_type === 'fire_hydrant') {
        stage.addPin(
          buildWaterPinHtml(
            facName,
            isWarn
              ? `${fac.pressure_m.toFixed(1)}m (-${fac.pressure_drop_m.toFixed(0)}m)`
              : `${fac.pressure_m.toFixed(1)}m`,
            isEn ? 'FH' : '消',
          ),
          cityToWorld(fac.city_x, fac.city_y, 16),
          isAlert
            ? 'pin-dynamic pin-alert'
            : isWarn
              ? 'pin-dynamic pin-warn'
              : 'pin-dynamic pin-hydrant',
          'physical',
          true,
        );
      } else if (fac.is_critical || fac.facility_type === 'school') {
        const h = Math.max(18, Math.min(75, fac.height_m * BUILDING_HEIGHT_SCALE));
        const badge =
          fac.facility_type === 'hospital'
            ? isEn
              ? 'H'
              : '医'
            : fac.facility_type === 'water_plant'
              ? isEn
                ? 'WP'
                : '厂'
              : isEn
                ? 'SCH'
                : '校';
        const metricLabel = isWarn
          ? `${fac.pressure_m.toFixed(1)} mH₂O (-${fac.pressure_drop_m.toFixed(0)}m)`
          : `${fac.pressure_m.toFixed(1)} mH₂O`;
        stage.addPin(
          buildWaterPinHtml(facName, metricLabel, badge),
          cityToWorld(fac.city_x, fac.city_y, h + 12),
          isAlert
            ? 'pin-dynamic pin-alert'
            : isWarn
              ? 'pin-dynamic pin-warn'
              : fac.facility_type === 'hospital'
                ? 'pin-dynamic pin-hospital'
                : 'pin-dynamic pin-facility',
          'physical',
          true,
        );
      }
    }

    for (const valve of snap.valves) {
      const isClosed = valve.status === 'CLOSED';
      if (
        valve.valve_id.startsWith('V-ISO-21') ||
        valve.valve_id.startsWith('V-TRUNK-11') ||
        isClosed
      ) {
        stage.addPin(
          buildWaterPinHtml(
            valve.valve_id,
            isClosed
              ? formatStatusLabel('CLOSED', currentLocale)
              : formatValveRole(valve.valve_role, currentLocale),
            isEn ? 'VLV' : '阀',
          ),
          cityToWorld(valve.city_x, valve.city_y, 10),
          isClosed ? 'pin-dynamic pin-alert' : 'pin-dynamic pin-valve',
          'physical',
          true,
        );
      }
    }

    for (const pump of snap.pumps) {
      stage.addPin(
        buildWaterPinHtml(
          formatPumpName(pump, currentLocale),
          `${pump.speed_multiplier.toFixed(2)}x`,
          isEn ? 'PMP' : '泵',
        ),
        cityToWorld(pump.city_x, pump.city_y, 18),
        'pin-dynamic pin-pump',
        'physical',
        true,
      );
    }

    for (const leak of snap.leaks) {
      const isLive = leak.status === 'ACTIVE';
      stage.addPin(
        buildWaterPinHtml(
          isEn
            ? isLive
              ? `Burst · ${leak.pipe_id}`
              : `Isolated · ${leak.pipe_id}`
            : isLive
              ? `爆管告警 · ${leak.pipe_id}`
              : `爆管已隔离 · ${leak.pipe_id}`,
          isLive ? `${leak.leak_flow_lps.toFixed(1)} L/s` : '0.0 L/s',
          isLive ? '!' : '✓',
        ),
        cityToWorld(leak.city_x, leak.city_y, 58),
        isLive ? 'pin-dynamic pin-burst' : 'pin-dynamic pin-ok',
        'physical',
        true,
      );
    }

    for (const crew of snap.crews) {
      stage.addPin(
        buildWaterPinHtml(
          formatCrewName(crew, currentLocale),
          formatStatusLabel(crew.status, currentLocale),
          crew.team_code,
        ),
        cityToWorld(crew.city_x, crew.city_y, 18),
        crew.status === 'DISPATCHED' ? 'pin-dynamic pin-dispatched' : 'pin-dynamic pin-crew',
        'physical',
        true,
      );
    }

    for (const drain of snap.drains) {
      const isFlood = drain.water_level_cm >= drain.flood_risk_threshold_cm;
      stage.addPin(
        buildWaterPinHtml(
          formatDrainName(drain, currentLocale),
          `${drain.water_level_cm.toFixed(1)}cm`,
          isEn ? 'DRN' : '涝',
        ),
        cityToWorld(drain.city_x, drain.city_y, 24),
        isFlood ? 'pin-dynamic pin-storm-alert' : 'pin-dynamic pin-storm',
        'physical',
        true,
      );
    }
  };

  // ── Physical Scene Builder ──
  const rebuildPhysicalScene = (snap: Snapshot) => {
    facilitiesGroup.traverse((obj) => {
      if (obj instanceof THREE.LineSegments) {
        obj.geometry.dispose();
        const mat = obj.material as THREE.Material | THREE.Material[];
        (Array.isArray(mat) ? mat : [mat]).forEach((m) => m.dispose());
      }
    });
    stage.disposeGroup(facilitiesGroup);
    stage.disposeGroup(hydraulicGroup);
    stage.disposeGroup(opsGroup);
    pickables.length = 0;
    facilityMeshes.length = 0;
    leakBeams.length = 0;
    pulseRings.length = 0;
    flowBeads.length = 0;
    beadInstanced = null;
    pumpSpinner = null;

    const pal = PALETTE[toVkgMode(theme)];

    const sig = SIGNAL_COLORS[theme];

    // 1. Sensitive Surface Facilities (Layer 0)
    for (const fac of snap.facilities) {
      const paletteColor = FACILITY_COLORS[fac.facility_type] ?? FACILITY_COLORS.residential;
      const baseColor = new THREE.Color(theme === 'dark' ? paletteColor.dark : paletteColor.light);
      const isAlert = fac.is_critical && fac.pressure_m < snap.world.critical_min_pressure_m;
      const isWarn =
        !isAlert &&
        fac.is_critical &&
        (fac.alert_level === 'LOW_PRESSURE' || fac.pressure_drop_m >= 10);

      if (fac.facility_type === 'fire_hydrant') {
        const mat = new THREE.MeshStandardMaterial({
          color: isAlert ? sig.danger : isWarn ? sig.amber : baseColor,
          emissive: isAlert ? sig.danger : isWarn ? sig.amber : baseColor,
          emissiveIntensity: theme === 'dark' ? 0.85 : 0.32,
          roughness: 0.35,
        });
        const mesh = new THREE.Mesh(hydrantGeo, mat);
        mesh.position.copy(cityToWorld(fac.city_x, fac.city_y, 6));
        mesh.userData.entity = { kind: 'facility', data: fac } satisfies SelectedEntity;
        facilitiesGroup.add(mesh);
        pickables.push(mesh);
        facilityMeshes.push({ mesh, height: 12, id: fac.facility_id });
      } else {
        const h = Math.max(18, Math.min(75, fac.height_m * BUILDING_HEIGHT_SCALE));
        const mat = new THREE.MeshStandardMaterial({
          color: isAlert ? sig.danger : baseColor,
          emissive:
            fac.facility_type === 'hospital' || fac.facility_type === 'water_plant'
              ? isAlert
                ? sig.danger
                : isWarn
                  ? sig.amber
                  : baseColor
              : 0xffffff,
          emissiveMap:
            fac.facility_type === 'residential' || fac.facility_type === 'school'
              ? windowTex
              : null,
          emissiveIntensity:
            fac.facility_type === 'hospital'
              ? theme === 'dark'
                ? 0.42
                : 0.1
              : fac.facility_type === 'water_plant'
                ? theme === 'dark'
                  ? 0.34
                  : 0.08
                : pal.windows,
          roughness: 0.65,
          metalness: 0.12,
        });
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(fac.width_m * WORLD_SCALE_X, h, fac.depth_m * WORLD_SCALE_Z),
          mat,
        );
        mesh.position.copy(cityToWorld(fac.city_x, fac.city_y, h / 2));
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.entity = { kind: 'facility', data: fac } satisfies SelectedEntity;
        facilitiesGroup.add(mesh);
        pickables.push(mesh);
        facilityMeshes.push({ mesh, height: h, id: fac.facility_id });

        if (fac.is_critical) {
          const edgeLines = new THREE.LineSegments(
            new THREE.EdgesGeometry(mesh.geometry),
            new THREE.LineBasicMaterial({
              color: isAlert ? sig.danger : isWarn ? sig.amber : baseColor,
              transparent: true,
              opacity: theme === 'dark' ? 0.72 : 0.45,
            }),
          );
          mesh.add(edgeLines);
        }

        if (fac.facility_type === 'hospital') {
          const crossMat = new THREE.MeshBasicMaterial({
            color: isAlert ? sig.danger : 0xf43f5e,
          });
          const barA = new THREE.Mesh(new THREE.BoxGeometry(14, 2.2, 4.5), crossMat);
          const barB = new THREE.Mesh(new THREE.BoxGeometry(4.5, 2.2, 14), crossMat);
          barA.position.y = h / 2 + 1.4;
          barB.position.y = h / 2 + 1.4;
          mesh.add(barA, barB);
        }
      }
    }

    // 2. Underground Pipe Network, Nodes, Valves & Pump (y = -14)
    for (const node of snap.nodes) {
      const pos = cityToWorld(node.city_x, node.city_y, 0);
      const isTankOrRes = node.node_type !== 'junction';
      const nodeColor =
        node.alert_level === 'CRITICAL'
          ? sig.danger
          : node.alert_level === 'LOW_PRESSURE'
            ? sig.amber
            : isTankOrRes
              ? sig.amber
              : sig.accent;
      const mesh = new THREE.Mesh(
        isTankOrRes ? tankGeo : junctionGeo,
        new THREE.MeshStandardMaterial({
          color: nodeColor,
          emissive: nodeColor,
          emissiveIntensity: theme === 'dark' ? 0.65 : 0.25,
          roughness: 0.4,
        }),
      );
      mesh.position.copy(pos);
      if (isTankOrRes) mesh.position.y = 10;
      mesh.userData.entity = { kind: 'node', data: node } satisfies SelectedEntity;
      hydraulicGroup.add(mesh);
      pickables.push(mesh);
    }

    for (const pipe of snap.pipes) {
      const a = cityToWorld(pipe.from_x, pipe.from_y, 0);
      const b = cityToWorld(pipe.to_x, pipe.to_y, 0);
      const color =
        pipe.status === 'BURST'
          ? sig.danger
          : pipe.status === 'CLOSED'
            ? sig.steel
            : pipe.is_low_pressure_risk
              ? sig.amber
              : sig.accent;
      const width = pipe.pipe_class === 'trunk' ? 4.8 : 3.2;
      const line = stage.makeLine(
        [a, b],
        color,
        width,
        pipe.status === 'CLOSED' ? 0.55 : 0.96,
        pipe.status === 'CLOSED',
      );
      hydraulicGroup.add(line);

      const dir = b.clone().sub(a);
      const len = dir.length();
      if (len > 0.01) {
        const collider = new THREE.Mesh(
          new THREE.CylinderGeometry(7, 7, len, 6),
          new THREE.MeshBasicMaterial({ visible: false }),
        );
        collider.position.copy(a).add(b).multiplyScalar(0.5);
        collider.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        collider.userData.entity = { kind: 'pipe', data: pipe } satisfies SelectedEntity;
        hydraulicGroup.add(collider);
        pickables.push(collider);
      }

      if (pipe.status !== 'CLOSED' && pipe.flow_lps > 1.0) {
        const count = pipe.pipe_class === 'trunk' ? 3 : 2;
        const speed = THREE.MathUtils.clamp(0.14 + pipe.velocity_ms * 0.16, 0.15, 0.65);
        for (let k = 0; k < count; k++) {
          flowBeads.push({ from: a, to: b, phase: k / count, speed });
        }
      }
    }

    if (flowBeads.length > 0) {
      const beadMat = new THREE.MeshBasicMaterial({
        color: theme === 'dark' ? 0x9be7ff : 0x0c6683,
      });
      beadInstanced = new THREE.InstancedMesh(beadGeo, beadMat, flowBeads.length);
      beadInstanced.frustumCulled = false;
      hydraulicGroup.add(beadInstanced);
    }

    // Valves (at world y = -11)
    for (const valve of snap.valves) {
      const pos = cityToWorld(valve.city_x, valve.city_y, 3);
      const isClosed = valve.status === 'CLOSED';
      const vColor = isClosed
        ? sig.danger
        : valve.valve_role === 'trunk_main'
          ? sig.amber
          : sig.ok;
      const mesh = new THREE.Mesh(
        valveGeo,
        new THREE.MeshStandardMaterial({
          color: vColor,
          emissive: vColor,
          emissiveIntensity: theme === 'dark' ? 0.8 : 0.3,
          roughness: 0.35,
          metalness: 0.3,
        }),
      );
      mesh.position.copy(pos);
      mesh.userData.entity = { kind: 'valve', data: valve } satisfies SelectedEntity;
      hydraulicGroup.add(mesh);
      pickables.push(mesh);

      if (valve.valve_role === 'trunk_main' || isClosed) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(9.5, 12.2, 24),
          new THREE.MeshBasicMaterial({
            color: vColor,
            transparent: true,
            opacity: 0.85,
            side: THREE.DoubleSide,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(pos.x, pos.y + 0.5, pos.z);
        hydraulicGroup.add(ring);
      }
    }

    // Booster Pump (at world y = -10)
    for (const pump of snap.pumps) {
      const pos = cityToWorld(pump.city_x, pump.city_y, 4);
      const pColor = pump.status === 'BOOSTED' ? sig.ok : sig.amber;
      const housing = new THREE.Mesh(
        new THREE.CylinderGeometry(11, 13, 11, 16),
        new THREE.MeshStandardMaterial({
          color: pColor,
          emissive: pColor,
          emissiveIntensity: theme === 'dark' ? 0.75 : 0.28,
          roughness: 0.3,
        }),
      );
      housing.position.copy(pos);
      const blades = new THREE.Group();
      blades.position.copy(pos).setY(pos.y + 7);
      const bladeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      for (let i = 0; i < 3; i++) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(16, 1.4, 2.2), bladeMat);
        arm.rotation.y = (i * Math.PI) / 3;
        blades.add(arm);
      }
      pumpSpinner = blades;
      hydraulicGroup.add(housing, blades);
    }

    // 3. Burst Leaks, Repair Crews & v1.1 Stormwater Drains (surface Layer 0)
    const activeLeak = snap.leaks.find((l) => l.status === 'ACTIVE');
    for (const leak of snap.leaks) {
      const pos = cityToWorld(leak.city_x, leak.city_y, 1.5);
      const isLive = leak.status === 'ACTIVE';
      const lColor = isLive ? sig.danger : sig.ok;
      const beamHeight = 140;
      const baseOpacity = isLive ? (theme === 'dark' ? 0.82 : 0.58) : 0.22;

      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(4, 10, beamHeight, 20, 1, true),
        new THREE.MeshBasicMaterial({
          color: lColor,
          alphaMap: beamTex,
          transparent: true,
          opacity: baseOpacity,
          depthWrite: false,
          blending: theme === 'dark' ? THREE.AdditiveBlending : THREE.NormalBlending,
          side: THREE.DoubleSide,
        }),
      );
      beam.position.copy(pos).setY(beamHeight / 2 + 1);
      beam.userData.entity = { kind: 'leak', data: leak } satisfies SelectedEntity;
      opsGroup.add(beam);
      pickables.push(beam);
      leakBeams.push({ mesh: beam, height: beamHeight, baseOpacity });

      if (isLive) {
        for (let i = 0; i < 3; i++) {
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(0.84, 1.0, 64),
            new THREE.MeshBasicMaterial({
              color: sig.danger,
              transparent: true,
              opacity: 0.9,
              depthWrite: false,
              side: THREE.DoubleSide,
            }),
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.copy(pos).setY(2.0);
          opsGroup.add(ring);
          pulseRings.push({ mesh: ring, baseRadius: 68, phase: i / 3 });
        }
      }
    }

    // Municipal Repair Crews
    for (const crew of snap.crews) {
      const pos = cityToWorld(crew.city_x, crew.city_y, 0);
      const cColor =
        crew.status === 'DISPATCHED' ? sig.amber : crew.status === 'IDLE' ? sig.ok : sig.steel;
      const truck = new THREE.Group();
      truck.position.copy(pos);

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(14, 7.5, 8.2),
        new THREE.MeshStandardMaterial({
          color: cColor,
          emissive: cColor,
          emissiveIntensity: theme === 'dark' ? 0.5 : 0.18,
          roughness: 0.4,
        }),
      );
      body.position.set(-1.8, 4.5, 0);
      const cab = new THREE.Mesh(
        new THREE.BoxGeometry(6.5, 5.5, 7.8),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 }),
      );
      cab.position.set(7.6, 3.6, 0);
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(2.2, 12, 10),
        new THREE.MeshBasicMaterial({ color: cColor }),
      );
      beacon.position.set(0, 10, 0);

      truck.add(body, cab, beacon);
      truck.traverse((child) => {
        child.userData.entity = { kind: 'crew', data: crew } satisfies SelectedEntity;
      });
      opsGroup.add(truck);
      pickables.push(body, cab);

      if (crew.status === 'DISPATCHED' && snap.leaks.length > 0) {
        const targetLeak = activeLeak ?? snap.leaks[0];
        const a = pos.clone().setY(5);
        const b = cityToWorld(targetLeak.city_x, targetLeak.city_y, 5);
        const mid = a.clone().add(b).multiplyScalar(0.5).setY(44);
        const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
        opsGroup.add(stage.makeLine(curve.getPoints(28), sig.amber, 3.0, 0.95, true));
      }
    }

    // Evolved v1.1 Stormwater Drain Nodes
    for (const drain of snap.drains) {
      const pos = cityToWorld(drain.city_x, drain.city_y, 8);
      const isFlood = drain.water_level_cm >= drain.flood_risk_threshold_cm;
      const dColor = isFlood ? sig.flood : sig.storm;

      const pillar = new THREE.Mesh(
        drainGeo,
        new THREE.MeshStandardMaterial({
          color: dColor,
          emissive: dColor,
          emissiveIntensity: theme === 'dark' ? 0.95 : 0.4,
          roughness: 0.3,
        }),
      );
      pillar.position.copy(pos);
      pillar.userData.entity = { kind: 'drain', data: drain } satisfies SelectedEntity;
      opsGroup.add(pillar);
      pickables.push(pillar);

      const halo = new THREE.Mesh(
        new THREE.RingGeometry(10, 13.5, 32),
        new THREE.MeshBasicMaterial({
          color: isFlood ? sig.danger : sig.storm,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.set(pos.x, 1.5, pos.z);
      opsGroup.add(halo);
      if (isFlood) {
        pulseRings.push({ mesh: halo, baseRadius: 2.0, phase: 0.35 });
      }
    }

    rebuildPhysicalPins(snap);
    applyPhysicalCompression(engine.getMix());
    rebuildSurfaceQueryRing();
  };

  // ── Surface GeoSPARQL Search Radius Overlay (Physical Ground) ──
  const rebuildSurfaceQueryRing = () => {
    stage.disposeGroup(queryOverlayGroup);
    if (!currentSnapshot) return;

    const leak =
      currentSnapshot.leaks.find((l) => l.status === 'ACTIVE') ?? currentSnapshot.leaks[0];
    const focus = currentQuery?.spatial_focus;
    if (!leak || !focus || !focus.radius_m) return;

    const center = cityToWorld(leak.city_x, leak.city_y, 1.2);
    const r = focus.radius_m;
    const sig = SIGNAL_COLORS[theme];
    const ringColor = focus.type === 'stormwater_overlay' ? sig.storm : sig.accent;

    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(r, 96),
      new THREE.MeshBasicMaterial({
        color: ringColor,
        transparent: true,
        opacity: theme === 'dark' ? 0.065 : 0.11,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    fill.rotation.x = -Math.PI / 2;
    fill.scale.set(WORLD_SCALE_X, WORLD_SCALE_Z, 1);
    fill.position.copy(center);

    const edge = new THREE.Mesh(
      new THREE.RingGeometry(r - 3.5, r, 128),
      new THREE.MeshBasicMaterial({
        color: ringColor,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    edge.rotation.x = -Math.PI / 2;
    edge.scale.set(WORLD_SCALE_X, WORLD_SCALE_Z, 1);
    edge.position.copy(center).setY(1.6);
    queryOverlayGroup.add(fill, edge);
  };

  // ── Theme & Palette Sync (shared PALETTE from vkgLayers.ts) ──
  const applyTheme = () => {
    const mode = toVkgMode(theme);
    const pal = PALETTE[mode];
    scene.background = new THREE.Color(pal.background);
    stage.fog.color.set(pal.background);
    groundMat.color.set(pal.ground);
    groundMat.opacity = theme === 'dark' ? 0.48 : 0.44;
    rebuildGrid(pal.grid, theme === 'light');
    contextMat.color.set(pal.block);
    stage.hemi.color.set(pal.hemiSky);
    stage.hemi.groundColor.set(pal.hemiGround);
    stage.hemi.intensity = pal.hemi;
    stage.sun.color.set(pal.sun);
    stage.sun.intensity = pal.sunIntensity;
    stage.renderer.toneMappingExposure = pal.exposure;
    stage.bloom.strength = theme === 'light' ? pal.bloom * 0.65 : pal.bloom;
    engine.setMode(mode);
  };

  // ── Camera Home Poses (aware of right drawer insets) ──
  const getPhysicalHomePose = (): VkgCameraPose => {
    const w = stage.container.clientWidth;
    const h = stage.container.clientHeight;
    const availW = Math.max(1, w - currentInsets.left - currentInsets.right);
    const availH = Math.max(1, h - currentInsets.top - currentInsets.bottom);
    const s =
      w > 0 && h > 0
        ? THREE.MathUtils.clamp(1.55 / (availW / availH), 1, 2.4)
        : stage.framingScale(1.55, 2.2);
    // Shift target gently along camera-right (+0.87, 0, -0.48) so city centers left of open drawer
    const rightShift =
      w > 0 ? Math.max(0, currentInsets.right - currentInsets.left - 24) * (520 / w) : 0;
    const target = new THREE.Vector3(rightShift * 0.87, 0, 15 - rightShift * 0.48);
    return {
      position: target.clone().add(new THREE.Vector3(410, 520, 740).multiplyScalar(s)),
      target,
    };
  };

  const startPose = view === 'layers' ? engine.getLayersCameraPose() : getPhysicalHomePose();
  camera.position.copy(startPose.position);
  controls.target.copy(startPose.target);

  let autoRotate = !options.reducedMotion;
  controls.autoRotate = autoRotate && view === 'physical' && !touring;
  let idleTimer = 0;
  const onControlsStart = () => {
    controls.autoRotate = false;
    window.clearTimeout(idleTimer);
  };
  const onControlsEnd = () => {
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => {
      controls.autoRotate = autoRotate && view === 'physical' && !touring;
    }, 10000);
  };
  controls.addEventListener('start', onControlsStart);
  controls.addEventListener('end', onControlsEnd);

  // ── Picking & Hover (coordinated with VkgLayerEngine) ──
  const focusCityPoint = (cityX: number, cityY: number, distance = 360) => {
    const y = view === 'layers' ? 190 : 10;
    stage.flyTo(cityToWorld(cityX, cityY, y), distance);
  };

  const focusEntity = (entity: SelectedEntity) => {
    if (entity.kind === 'pipe') {
      const mx = (entity.data.from_x + entity.data.to_x) * 0.5;
      const my = (entity.data.from_y + entity.data.to_y) * 0.5;
      focusCityPoint(mx, my, 340);
    } else {
      focusCityPoint(entity.data.city_x, entity.data.city_y, 300);
    }
  };

  const offClick = stage.onClick((event) => {
    if (vkgInfoHandled) {
      vkgInfoHandled = false;
      return;
    }
    const hit = stage.pick(event, pickables);
    const entity = (hit?.object.userData.entity as SelectedEntity | undefined) ?? null;
    if (entity) {
      currentSelected = entity;
      callbacks.onSelect(entity);
      engine.select(buildWaterSelectionChain(entity, currentSnapshot, currentLocale));
      if (view === 'physical') {
        focusEntity(entity);
      }
    } else if (view === 'physical') {
      currentSelected = null;
      callbacks.onSelect(null);
      engine.select(null);
    }
  });

  let physicalCursorOwned = false;
  const offHover = stage.onHover((event) => {
    const hit = stage.pick(event, pickables);
    if (hit) {
      stage.canvas.style.cursor = 'pointer';
      physicalCursorOwned = true;
    } else if (physicalCursorOwned) {
      stage.canvas.style.cursor = '';
      physicalCursorOwned = false;
    }
  });

  // ── Per-frame Physical Animation Loop (VKG engine drives mix, fog, particles) ──
  const tmpMatrix = new THREE.Matrix4();
  const tmpVec = new THREE.Vector3();
  let lastViewKey = '';

  const offFrame = stage.onFrame((now, dt) => {
    // Animate water flow beads along underground open pipes
    if (beadInstanced && flowBeads.length > 0) {
      const tSec = now * 0.001;
      for (let i = 0; i < flowBeads.length; i++) {
        const fb = flowBeads[i];
        const u = (fb.phase + tSec * fb.speed) % 1;
        tmpVec.lerpVectors(fb.from, fb.to, u);
        tmpMatrix.makeTranslation(tmpVec.x, tmpVec.y, tmpVec.z);
        beadInstanced.setMatrixAt(i, tmpMatrix);
      }
      beadInstanced.instanceMatrix.needsUpdate = true;
    }

    // Spin pump impeller
    if (pumpSpinner) {
      const boost = currentSnapshot?.kpis.pump_speed_multiplier ?? 1.0;
      pumpSpinner.rotation.y += dt * 2.6 * boost;
    }

    // Animate burst shockwave ripples & flood alert pulses
    const tSec = now * 0.001;
    for (const p of pulseRings) {
      const u = (tSec * 0.55 + p.phase) % 1;
      const s = 1 + u * p.baseRadius;
      p.mesh.scale.set(s, s, 1);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - u) * 0.85;
    }

    // Report camera position & heading back to 2D minimap in city metric coordinates
    const forward = controls.target.clone().sub(camera.position);
    const { cityX, cityY } = worldToCity(camera.position.x, camera.position.z);
    const plan: PlanView = {
      x: cityX,
      y: cityY,
      angle: Math.atan2(forward.x, -forward.z),
    };
    const key = `${plan.x.toFixed(0)},${plan.y.toFixed(0)},${plan.angle.toFixed(2)}`;
    if (key !== lastViewKey) {
      lastViewKey = key;
      callbacks.onView(plan);
    }
  });

  applyTheme();

  return {
    updateData(snapshot: Snapshot) {
      if (snapshot === currentSnapshot) return;
      currentSnapshot = snapshot;
      rebuildPhysicalScene(snapshot);
      engine.updateConfig(buildWaterLayerConfig(snapshot, toVkgMode(theme), view, currentLocale));
      if (currentQuery) {
        engine.showQuery(buildWaterQueryOverlay(currentQuery, snapshot, currentLocale), {
          replay: false,
        });
      }
      if (currentSelected) {
        currentSelected = rebindSelectedEntity(currentSelected, snapshot);
        engine.select(buildWaterSelectionChain(currentSelected, snapshot, currentLocale));
      }
    },
    highlightQuery(result: QueryExecutionResult | null) {
      currentQuery = result;
      rebuildSurfaceQueryRing();
      const overlay = buildWaterQueryOverlay(result, currentSnapshot, currentLocale);
      engine.showQuery(overlay, { replay: true });
      if (!overlay) callbacks.onPhase?.(-1);
    },
    setSelected(entity: SelectedEntity | null) {
      currentSelected = entity;
      engine.select(buildWaterSelectionChain(entity, currentSnapshot, currentLocale));
    },
    replayQuery() {
      if (!currentQuery) return;
      engine.showQuery(buildWaterQueryOverlay(currentQuery, currentSnapshot, currentLocale), {
        replay: true,
      });
    },
    setTheme(nextTheme: ThemeMode) {
      if (nextTheme === theme) return;
      theme = nextTheme;
      applyTheme();
      if (currentQuery) rebuildSurfaceQueryRing();
      if (currentSnapshot) rebuildPhysicalScene(currentSnapshot);
    },
    setLocale(nextLocale: Locale, tourMarker?: string | null) {
      currentLocale = nextLocale;
      if (currentSnapshot) {
        rebuildPhysicalPins(currentSnapshot);
      }
      const nextConfig = buildWaterLayerConfig(
        currentSnapshot,
        toVkgMode(theme),
        view,
        currentLocale,
      );
      const nextOverlay = currentQuery
        ? buildWaterQueryOverlay(currentQuery, currentSnapshot, currentLocale)
        : null;
      const { entityLabels, relationLabels } = buildWaterQueryOverlayLabelMaps(nextOverlay);
      const nextChain = currentSelected
        ? buildWaterSelectionChain(currentSelected, currentSnapshot, currentLocale)
        : null;
      engine.refreshLabels({
        locale: currentLocale,
        layerLabels: nextConfig.layerLabels,
        sources: nextConfig.sources,
        classes: nextConfig.classes,
        entityLabels,
        relationLabels,
        selectionLabel: nextChain?.label,
        tourMarker,
      });
    },
    setView(nextView: ViewMode, viewOptions?: VkgSetViewOptions) {
      if (nextView === view) return;
      view = nextView;
      controls.autoRotate = autoRotate && view === 'physical' && !touring;
      const shouldFly = viewOptions?.flyCamera !== false;
      if (view === 'layers') {
        engine.setView('layers', {
          flyCamera: shouldFly,
          customLayersPose: viewOptions?.customLayersPose,
        });
      } else {
        engine.setView('physical', {
          flyCamera: shouldFly,
          customLayersPose: shouldFly
            ? (viewOptions?.customLayersPose ?? getPhysicalHomePose())
            : undefined,
        });
      }
    },
    setInsets(insets: Partial<VkgInsets>) {
      currentInsets = { ...currentInsets, ...insets };
      engine.setInsets(insets);
    },
    tour(step: VkgTourCameraStep | null) {
      touring = step !== null;
      controls.autoRotate = autoRotate && view === 'physical' && !touring;
      if (!step) {
        engine.tour(null);
        return;
      }
      if (step.layer === 'overview' && view === 'physical' && !step.overviewPose) {
        engine.tour({ ...step, overviewPose: getPhysicalHomePose() });
        return;
      }
      engine.tour(step);
    },
    setAutoRotate(enabled: boolean) {
      autoRotate = enabled;
      controls.autoRotate = autoRotate && view === 'physical' && !touring;
    },
    resetView() {
      const pose = view === 'layers' ? engine.getLayersCameraPose() : getPhysicalHomePose();
      stage.flyToPose(pose.position, pose.target);
    },
    focusCityPoint,
    focusEntity,
    dispose() {
      window.clearTimeout(idleTimer);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('end', onControlsEnd);
      offClick();
      offHover();
      offFrame();
      // Strict disposal order: VKG layer engine FIRST, then shared Stage
      engine.dispose();
      windowTex.dispose();
      beamTex.dispose();
      stage.dispose();
    },
  };
}
