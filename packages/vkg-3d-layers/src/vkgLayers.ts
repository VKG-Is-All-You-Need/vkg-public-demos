/**
 * 源自 VKG-Is-All-You-Need (vkg-is-all-you-need.github.io @ 9b4614b)
 * 忠实提炼并泛化自 src/scripts/three/world.ts、src/scripts/city/scene.ts (L1157–1795, L2313–2445)
 * 与 src/scripts/geo/scene.ts (L45–96, L139–295, L458–680, L769–885)。
 *
 * 复用外部 Stage，不重复创建 WebGLRenderer，完整保留：
 * - 四层水平平台（Y=0 数据源、Y=190 映射、Y=380 虚拟知识图谱、Y=570 本体窄平台）与左侧角标
 * - 三层叠盘数据库柱体（CylinderGeometry(16, 16, 9, 40) + PILLAR_TOP=40）与 .pin-source
 * - 两行本体类布局（子类 z=+80、父类 z=-90）与静态/动态 rdfs:subClassOf 连线
 * - 图谱层背景暗点（InstancedMesh）与动态演化 updateConfig（v1.0 ↔ v1.1）
 * - 10-pass 排斥防重叠布局（带标签 180×220、无标签 26，钳位在 GRAPH_LIMIT 内）
 * - 跨多源融合外环（haloGeometry）+ 拱形关系曲线（QuadraticBezierCurve3, mid.y += 14 + dist * 0.08）
 * - 四阶段查询动画（PHASES = [0, 0.9, 1.8, 2.6]）+ 240 粒子 InstancedMesh 持续回流
 * - 点选资产对应链（buildSelection）
 * - 防压扁 Y 轴反向缩放补偿（inverse = 1 / Math.max(mix, 0.05)）与雾距随 mix 动态调节
 */
import * as THREE from 'three';
import type { Line2 } from 'three/addons/lines/Line2.js';
import type { Pin, PinView, Stage } from './stage';
import { clamp01, damp, easeInOut, easeOut, escapeHtml, rectOutline } from './util';
import type {
  VkgCameraPose,
  VkgClassSpec,
  VkgInsets,
  VkgLayerCallbacks,
  VkgLayerConfig,
  VkgLayerEngine,
  VkgLayerHeights,
  VkgLayerKey,
  VkgLayerLabel,
  VkgLocale,
  VkgLocaleRefreshPatch,
  VkgMode,
  VkgQueryOverlay,
  VkgSelectionChain,
  VkgSetViewOptions,
  VkgShowQueryOptions,
  VkgSourceSpec,
  VkgTourCameraStep,
  VkgView,
} from './vkgTypes';

export const ACCENT = new THREE.Color('#49bbdd');
export const AMBER = new THREE.Color('#e6c07b');
const DAY_ACCENT = new THREE.Color('#0e7490');
const DAY_AMBER = new THREE.Color('#b4690e');

/** 源自 src/scripts/three/world.ts @ 9b4614b 的昼夜配色表，供分层引擎与各 Demo 物理场景共用。 */
export const PALETTE = {
  day: {
    background: 0xe3e8e9,
    ground: 0xb7bfc1,
    block: 0xeceae3,
    park: 0xaacb93,
    water: 0x6aa9bf,
    grid: 0xa9b2b3,
    marking: 0xf4f4ef,
    foliage: 0x77a463,
    hemiSky: 0xdcebf8,
    hemiGround: 0xa9a291,
    hemi: 1.35,
    sun: 0xfff0d8,
    sunIntensity: 3.1,
    exposure: 0.95,
    windows: 0,
    bloom: 0.1,
    dim: 0.42,
    plane: 0x2b5f74,
    planeOpacity: 0.14,
    outlineOpacity: 0.95,
    ink: 0x24303a,
    neutral: 0x8d979f,
  },
  night: {
    background: 0x05070a,
    ground: 0x0b0f14,
    block: 0x141920,
    park: 0x12241a,
    water: 0x0c2f3c,
    grid: 0x16202b,
    marking: 0x2a3440,
    foliage: 0x2f5c40,
    hemiSky: 0x30476a,
    hemiGround: 0x06080b,
    hemi: 0.7,
    sun: 0xa9bfff,
    sunIntensity: 0.55,
    exposure: 1.1,
    windows: 1.5,
    bloom: 0.9,
    dim: 0.7,
    plane: 0x49bbdd,
    planeOpacity: 0.045,
    outlineOpacity: 0.55,
    ink: 0xe8eef2,
    neutral: 0x55606b,
  },
} as const;

export type VkgPalette = (typeof PALETTE)[VkgMode];

export const VKG_DEFAULT_LAYER_HEIGHTS: Readonly<VkgLayerHeights> = {
  mapping: 190,
  graph: 380,
  ontology: 570,
};
export const VKG_DEFAULT_ONTOLOGY_HALF = { w: 500, d: 210 } as const;
export const VKG_DEFAULT_PILLAR_TOP = 40;
export const VKG_DEFAULT_PILLAR_Z_OFFSET = 70;
export const VKG_FLAT_SCALE = 0.3;
export const VKG_PHASES = [0, 0.9, 1.8, 2.6] as const;
export const VKG_FLOW_PARTICLES = 240;

export const DEFAULT_LAYER_LABELS_BY_LOCALE: Readonly<
  Record<VkgLocale, Readonly<Record<VkgLayerKey, VkgLayerLabel>>>
> = {
  zh: {
    ontology: { title: '领域本体层', note: 'TBox：类与类之间的关系' },
    graph: { title: '虚拟知识图谱层', note: '实体按需生成，同一 IRI 跨源融合' },
    mapping: { title: 'R2RML 映射层', note: 'R2RML / OBDA：源表结果 → RDF 三元组' },
    data: { title: '源数据库层', note: '多源异构数据库，查询时联邦访问' },
  },
  en: {
    ontology: { title: 'Ontology', note: 'TBox: domain classes & subclass relations' },
    graph: { title: 'Virtual Knowledge Graph', note: 'On-demand entities fused by shared IRI' },
    mapping: { title: 'R2RML Mapping', note: 'R2RML / OBDA: SQL rows → RDF triples' },
    data: { title: 'Source Databases', note: 'Heterogeneous databases queried live' },
  },
};

export function getDefaultLayerLabels(
  locale: VkgLocale = 'zh',
): Readonly<Record<VkgLayerKey, VkgLayerLabel>> {
  return DEFAULT_LAYER_LABELS_BY_LOCALE[locale] ?? DEFAULT_LAYER_LABELS_BY_LOCALE.zh;
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const SAFE_COLOR_RE = /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|hsl)a?\([0-9.,%\s/+-]+\)|[a-zA-Z]{3,24})$/;
const REF_HALF_W = 530;
const REF_PILLAR_Z = 460;
const REF_ONTOLOGY_Y = 570;

function safeCssColor(value: string | undefined): string {
  const trimmed = value?.trim() ?? '';
  return SAFE_COLOR_RE.test(trimmed) ? trimmed : '#49bbdd';
}

function parseThreeColor(value: string | undefined, fallback: THREE.Color): THREE.Color {
  const css = safeCssColor(value);
  try {
    return new THREE.Color(css);
  } catch {
    return fallback.clone();
  }
}

interface ResolvedBounds {
  halfW: number;
  halfD: number;
  ontologyHalfW: number;
  ontologyHalfD: number;
  heights: VkgLayerHeights;
  pillarTop: number;
  pillarZOffset: number;
  graphLimitX: number;
  graphLimitZ: number;
}

function resolveBounds(bounds: VkgLayerConfig['bounds']): ResolvedBounds {
  const halfW = Math.max(80, bounds.halfW);
  const halfD = Math.max(80, bounds.halfD);
  const ontologyHalfW = Math.max(80, bounds.ontologyHalfW ?? VKG_DEFAULT_ONTOLOGY_HALF.w);
  const ontologyHalfD = Math.max(60, bounds.ontologyHalfD ?? VKG_DEFAULT_ONTOLOGY_HALF.d);
  const heights: VkgLayerHeights = {
    mapping: bounds.layerHeights?.mapping ?? VKG_DEFAULT_LAYER_HEIGHTS.mapping,
    graph: bounds.layerHeights?.graph ?? VKG_DEFAULT_LAYER_HEIGHTS.graph,
    ontology: bounds.layerHeights?.ontology ?? VKG_DEFAULT_LAYER_HEIGHTS.ontology,
  };
  const pillarTop = bounds.pillarTop ?? VKG_DEFAULT_PILLAR_TOP;
  const pillarZOffset = bounds.pillarZOffset ?? VKG_DEFAULT_PILLAR_Z_OFFSET;
  return {
    halfW,
    halfD,
    ontologyHalfW,
    ontologyHalfD,
    heights,
    pillarTop,
    pillarZOffset,
    graphLimitX: Math.max(24, halfW - 24),
    graphLimitZ: Math.max(24, halfD - 24),
  };
}

interface Tween {
  t0: number;
  t1: number;
  update(k: number): void;
}

interface PhaseParticle {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  start: number;
  duration: number;
}

interface FlowLink {
  entityId: string;
  sourceId: string | null;
  from: THREE.Vector3;
  gate: THREE.Vector3;
  to: THREE.Vector3;
  color: THREE.Color;
  nextEmit: number;
}

interface FlowParticle {
  link: FlowLink;
  start: number;
  duration: number;
}

interface PillarEntry {
  spec: VkgSourceSpec;
  color: THREE.Color;
  material: THREE.MeshStandardMaterial;
  discs: THREE.Mesh[];
  top: THREE.Vector3;
  pin: Pin;
}

interface ClassNodeEntry {
  spec: VkgClassSpec;
  mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>;
  position: THREE.Vector3;
  pin: Pin;
  active: boolean;
}

interface LayoutNode {
  id: string;
  labeled: boolean;
  position: THREE.Vector3;
}

/**
 * 10-pass 防标签重叠排斥布局（忠实移植自 city/scene.ts L1618–1656）。
 * 带标签节点水平分离 180 / 纵深 220，无标签节点保持 26 间距，并钳位在平面边缘内。
 */
export function computeRepelledLayout(
  items: readonly { id: string; x: number; z: number; labeled: boolean }[],
  graphY: number,
  limitX: number,
  limitZ: number,
): Map<string, THREE.Vector3> {
  const keepInside = (p: THREE.Vector3) => {
    p.x = Math.min(limitX, Math.max(-limitX, p.x));
    p.z = Math.min(limitZ, Math.max(-limitZ, p.z));
  };

  const nodes: LayoutNode[] = items.map((item) => {
    const position = new THREE.Vector3(item.x, graphY, item.z);
    keepInside(position);
    return { id: item.id, labeled: item.labeled, position };
  });

  for (let pass = 0; pass < 10; pass++) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i].position;
        const b = nodes[j].position;
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        if (nodes[i].labeled && nodes[j].labeled) {
          if (Math.abs(dx) >= 180 || Math.abs(dz) >= 220) continue;
          const push = ((180 - Math.abs(dx)) / 2) * (dx < 0 ? -1 : 1);
          a.x -= push;
          b.x += push;
          keepInside(a);
          keepInside(b);
          continue;
        }
        let distance = Math.hypot(dx, dz);
        if (distance >= 26) continue;
        if (distance < 0.01) {
          dx = 1;
          dz = 0.4;
          distance = Math.hypot(dx, dz);
        }
        const push = (26 - distance) / 2 / distance;
        a.x -= dx * push;
        a.z -= dz * push;
        b.x += dx * push;
        b.z += dz * push;
        keepInside(a);
        keepInside(b);
      }
    }
  }

  return new Map(nodes.map((n) => [n.id, n.position]));
}

export function createVkgLayerEngine(
  stage: Stage,
  initialConfig: VkgLayerConfig,
  callbacks?: VkgLayerCallbacks,
): VkgLayerEngine {
  let disposed = false;
  let config: VkgLayerConfig = {
    ...initialConfig,
    bounds: {
      ...initialConfig.bounds,
      layerHeights: initialConfig.bounds.layerHeights
        ? { ...initialConfig.bounds.layerHeights }
        : undefined,
    },
    layerLabels: initialConfig.layerLabels ? { ...initialConfig.layerLabels } : undefined,
    sources: [...initialConfig.sources],
    classes: [...initialConfig.classes],
    subclasses: [...initialConfig.subclasses],
    ambientAnchors: initialConfig.ambientAnchors ? [...initialConfig.ambientAnchors] : undefined,
    insets: initialConfig.insets ? { ...initialConfig.insets } : undefined,
  };
  let bounds = resolveBounds(config.bounds);
  let locale: VkgLocale = config.locale ?? 'zh';
  let mode: VkgMode = config.mode ?? 'night';
  let view: VkgView = config.initialView ?? 'physical';
  const manageFog = () => config.manageFog !== false;
  const activeAccent = () => (mode === 'day' ? DAY_ACCENT : ACCENT);
  const activeAmber = () => (mode === 'day' ? DAY_AMBER : AMBER);

  stage.mix = view === 'layers' ? 1 : 0;
  stage.container.dataset.mode = mode;
  stage.container.dataset.view = view;

  // ── 根容器与复用几何体 ──
  const layerRoot = new THREE.Group();
  layerRoot.name = 'vkg-layer-root';
  stage.scene.add(layerRoot);

  const planeGroup = new THREE.Group();
  const pillarGroup = new THREE.Group();
  const classGroup = new THREE.Group();
  const dotsGroup = new THREE.Group();
  const chainGroup = new THREE.Group();
  const selectionGroup = new THREE.Group();
  const phaseParticleGroup = new THREE.Group();
  layerRoot.add(
    planeGroup,
    pillarGroup,
    classGroup,
    dotsGroup,
    chainGroup,
    selectionGroup,
    phaseParticleGroup,
  );

  const discGeometry = new THREE.CylinderGeometry(16, 16, 9, 40);
  const classGeometry = new THREE.CylinderGeometry(9, 9, 3, 32);
  const dotGeometry = new THREE.SphereGeometry(1.8, 10, 8);
  const nodeGeometry = new THREE.SphereGeometry(6, 20, 14);
  const selectionNodeGeometry = new THREE.SphereGeometry(6.5, 20, 14);
  const gateGeometry = new THREE.RingGeometry(4.5, 7, 28);
  const haloGeometry = new THREE.RingGeometry(9.5, 11, 40);
  const phaseParticleGeometry = new THREE.SphereGeometry(2.6, 10, 8);
  const flowParticleGeometry = new THREE.SphereGeometry(2.4, 10, 8);
  const sharedGeometries: THREE.BufferGeometry[] = [
    discGeometry,
    classGeometry,
    dotGeometry,
    nodeGeometry,
    selectionNodeGeometry,
    gateGeometry,
    haloGeometry,
    phaseParticleGeometry,
    flowParticleGeometry,
  ];
  for (const geometry of sharedGeometries) stage.markShared(geometry);

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scaleVector = new THREE.Vector3();
  const scratch = new THREE.Vector3();
  const scratch2 = new THREE.Vector3();
  const tempColor = new THREE.Color();

  // ── 240 粒子持续回流 InstancedMesh（移植自 city/scene.ts L1591–1598）──
  const flowParticleMaterial = new THREE.MeshBasicMaterial();
  const flowParticleMesh = new THREE.InstancedMesh(
    flowParticleGeometry,
    flowParticleMaterial,
    VKG_FLOW_PARTICLES,
  );
  flowParticleMesh.frustumCulled = false;
  flowParticleMesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2500);
  for (let i = 0; i < VKG_FLOW_PARTICLES; i++) {
    flowParticleMesh.setMatrixAt(i, HIDDEN);
    flowParticleMesh.setColorAt(i, tempColor.set(0xffffff));
  }
  flowParticleMesh.instanceMatrix.needsUpdate = true;
  if (flowParticleMesh.instanceColor) flowParticleMesh.instanceColor.needsUpdate = true;
  layerRoot.add(flowParticleMesh);

  // ── 四层平面与边框 ──
  let planeMaterials: THREE.MeshBasicMaterial[] = [];
  let outlineLines: Line2[] = [];
  const layerPins = new Map<VkgLayerKey, Pin>();

  const layerLabelHtml = (key: VkgLayerKey) => {
    const defaults = getDefaultLayerLabels(locale);
    const label = config.layerLabels?.[key] ?? defaults[key];
    return `<b>${escapeHtml(label.title)}</b><span>${escapeHtml(label.note)}</span>`;
  };

  const buildPlanesAndLayerPins = () => {
    stage.disposeGroup(planeGroup);
    stage.removePins('pin-vkg-layer');
    layerPins.clear();
    planeMaterials = [];
    outlineLines = [];

    const palette = PALETTE[mode];
    const graphTint = new THREE.Color(mode === 'night' ? 0xffffff : 0x24303a);
    const makePlane = (y: number, halfW: number, halfD: number, tint: THREE.Color) => {
      const material = new THREE.MeshBasicMaterial({
        color: tint,
        transparent: true,
        opacity: palette.planeOpacity * stage.mix,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      planeMaterials.push(material);
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, halfD * 2), material);
      plane.rotation.x = -Math.PI / 2;
      plane.position.y = y;
      plane.renderOrder = 1;
      const outline = stage.makeLine(
        rectOutline(halfW, halfD).map((p) => p.setY(y)),
        tint,
        mode === 'night' ? 1.4 : 1.8,
        palette.outlineOpacity,
      );
      outlineLines.push(outline);
      planeGroup.add(plane, outline);
    };

    makePlane(bounds.heights.mapping, bounds.halfW, bounds.halfD, activeAccent());
    makePlane(bounds.heights.graph, bounds.halfW, bounds.halfD, graphTint);
    makePlane(bounds.heights.ontology, bounds.ontologyHalfW, bounds.ontologyHalfD, activeAmber());

    const specs: [VkgLayerKey, THREE.Vector3, string][] = [
      [
        'ontology',
        new THREE.Vector3(-bounds.ontologyHalfW, bounds.heights.ontology, bounds.ontologyHalfD),
        'pin-layer pin-layer-onto pin-vkg-layer',
      ],
      [
        'graph',
        new THREE.Vector3(-bounds.halfW, bounds.heights.graph, bounds.halfD),
        'pin-layer pin-layer-graph pin-vkg-layer',
      ],
      [
        'mapping',
        new THREE.Vector3(-bounds.halfW, bounds.heights.mapping, bounds.halfD),
        'pin-layer pin-layer-map pin-vkg-layer',
      ],
      [
        'data',
        new THREE.Vector3(-bounds.halfW, 0, bounds.halfD),
        'pin-layer pin-layer-data pin-vkg-layer',
      ],
    ];
    for (const [key, anchor, className] of specs) {
      const pin = stage.addPin(layerLabelHtml(key), anchor, className, 'layers');
      pin.element.dataset.layer = key;
      layerPins.set(key, pin);
    }
  };

  const refreshLayerLabelPins = () => {
    for (const [key, pin] of layerPins) {
      pin.element.innerHTML = layerLabelHtml(key);
    }
  };

  // ── 图谱层背景暗点（InstancedMesh）──
  let ambientDotMaterial: THREE.MeshBasicMaterial | null = null;
  let ambientDotMesh: THREE.InstancedMesh | null = null;
  let ambientPositions: THREE.Vector3[] = [];
  let lastDotInverse = -1;

  const updateAmbientDotMatrices = (inverse: number) => {
    if (!ambientDotMesh || Math.abs(inverse - lastDotInverse) < 0.004) return;
    lastDotInverse = inverse;
    scaleVector.set(1, inverse, 1);
    quaternion.identity();
    for (let i = 0; i < ambientPositions.length; i++) {
      matrix.compose(ambientPositions[i], quaternion, scaleVector);
      ambientDotMesh.setMatrixAt(i, matrix);
    }
    ambientDotMesh.instanceMatrix.needsUpdate = true;
  };

  const buildAmbientDots = () => {
    stage.disposeGroup(dotsGroup);
    ambientDotMaterial = null;
    ambientDotMesh = null;
    ambientPositions = [];
    lastDotInverse = -1;

    const anchors = config.ambientAnchors;
    if (!anchors || anchors.length === 0) return;

    ambientDotMaterial = new THREE.MeshBasicMaterial({
      color: PALETTE[mode].neutral,
      transparent: true,
      opacity: 0.45,
    });
    ambientDotMesh = new THREE.InstancedMesh(dotGeometry, ambientDotMaterial, anchors.length);
    ambientPositions = anchors.map(
      (a) =>
        new THREE.Vector3(
          THREE.MathUtils.clamp(a.x, -bounds.graphLimitX, bounds.graphLimitX),
          bounds.heights.graph,
          THREE.MathUtils.clamp(a.z, -bounds.graphLimitZ, bounds.graphLimitZ),
        ),
    );
    dotsGroup.add(ambientDotMesh);
    updateAmbientDotMatrices(1 / Math.max(stage.mix, 0.05));
  };

  // ── 数据源三层叠盘柱体（移植自 city/scene.ts L1228–1277）──
  const pillars = new Map<string, PillarEntry>();
  let pillarMeshes: THREE.Object3D[] = [];
  let pillarSignature = '';

  const sourcePinHtml = (source: VkgSourceSpec) => {
    const badge = source.isNew ? '<em class="pin-badge">NEW</em>' : '';
    const offText = locale === 'en' ? 'Disconnected' : '未接入';
    const sub = !source.enabled
      ? `<span>${offText}</span>`
      : source.label && source.label !== source.catalog
        ? `<span>${escapeHtml(source.label)}</span>`
        : '';
    return `<b>${escapeHtml(source.catalog)}${badge}</b>${sub}`;
  };

  const gatePinHtml = (mapping: string) =>
    locale === 'en'
      ? `<code>${escapeHtml(mapping)}</code> mapping`
      : `<code>${escapeHtml(mapping)}</code> 映射`;

  const entityPinHtml = (label: string, sourceIds: readonly string[]) =>
    `<b>${escapeHtml(label)}</b>${sourceDotsHtml(sourceIds)}`;

  const relationPinHtml = (label: string) => {
    const formatted = label.includes(':') ? label : `:${label}`;
    return `<code>${escapeHtml(formatted)}</code>`;
  };

  const sourceDotsHtml = (sourceIds: readonly string[]) => {
    if (!sourceIds.length) return '';
    const items = sourceIds.map((id) => {
      const spec = pillars.get(id)?.spec;
      const css = safeCssColor(spec?.color);
      return `<i style="--c:${escapeHtml(css)}"></i>`;
    });
    return `<span class="dots">${items.join('')}</span>`;
  };

  const syncPillarsVisual = () => {
    const night = mode === 'night';
    for (const pillar of pillars.values()) {
      const { spec, material, pin } = pillar;
      const on = spec.enabled;
      const css = safeCssColor(spec.color);
      pillar.color.copy(parseThreeColor(css, ACCENT));
      material.color.copy(on ? pillar.color : tempColor.set(0x5d666f));
      material.emissive.copy(on ? pillar.color : tempColor.set(0x000000));
      material.emissiveIntensity = on ? (night ? 0.55 : 0.25) : 0;
      material.opacity = on ? 1 : 0.4;
      pin.element.style.setProperty('--source', css);
      pin.element.classList.toggle('is-off', !on);
      pin.element.classList.toggle('is-new', Boolean(spec.isNew && on));
      pin.element.innerHTML = sourcePinHtml(spec);
    }
  };

  const buildPillars = (force = false) => {
    const nextSig = `${bounds.halfW}|${bounds.halfD}|${bounds.pillarTop}|${bounds.pillarZOffset}|${config.sources.map((s) => s.id).join(',')}`;
    if (!force && nextSig === pillarSignature) {
      for (const spec of config.sources) {
        const entry = pillars.get(spec.id);
        if (entry) entry.spec = spec;
      }
      syncPillarsVisual();
      return false;
    }

    pillarSignature = nextSig;
    stage.disposeGroup(pillarGroup);
    stage.removePins('pin-vkg-source');
    pillars.clear();
    pillarMeshes = [];

    const sources = config.sources;
    const count = sources.length;
    const maxSpan = Math.max(bounds.halfW * 2 - 80, 360);
    const spacing = count > 1 ? Math.min(165, maxSpan / (count - 1)) : 0;
    const pillarZ = bounds.halfD + bounds.pillarZOffset;

    sources.forEach((source, i) => {
      const x = (i - (count - 1) / 2) * spacing;
      const base = new THREE.Vector3(x, 0, pillarZ);
      const css = safeCssColor(source.color);
      const parsedColor = parseThreeColor(css, ACCENT);
      const material = new THREE.MeshStandardMaterial({
        color: parsedColor,
        emissive: parsedColor,
        emissiveIntensity: 0.35,
        roughness: 0.45,
        transparent: true,
      });
      const discs: THREE.Mesh[] = [];
      for (let k = 0; k < 3; k++) {
        const disc = new THREE.Mesh(discGeometry, material);
        disc.position.copy(base).setY(6 + k * 12);
        disc.userData.vkgSource = source.id;
        discs.push(disc);
        pillarMeshes.push(disc);
        pillarGroup.add(disc);
      }
      const pin = stage.addPin(
        sourcePinHtml(source),
        base.clone().setZ(base.z + 20),
        'pin-source pin-vkg-source',
        'layers',
      );
      pin.element.style.setProperty('--source', css);
      pin.element.dataset.source = source.id;
      pillars.set(source.id, {
        spec: source,
        color: parsedColor,
        material,
        discs,
        top: base.clone().setY(bounds.pillarTop),
        pin,
      });
    });

    syncPillarsVisual();
    return true;
  };

  // ── 本体类节点（两行布局：子类 z=+80、父类 z=-90，移植自 city/scene.ts L1289–1336 + geo/scene.ts L217–248）──
  const classNodes = new Map<string, ClassNodeEntry>();
  let classMeshes: THREE.Object3D[] = [];
  let subclassLines: Line2[] = [];
  let classSignature = '';

  const classPinHtml = (spec: VkgClassSpec) => {
    const text = escapeHtml(spec.label ?? spec.id);
    const badge = spec.isNew ? '<em class="pin-badge">NEW</em>' : '';
    return `${text}${badge}`;
  };

  const syncClassesVisual = () => {
    for (const spec of config.classes) {
      const entry = classNodes.get(spec.id);
      if (!entry) continue;
      entry.spec = spec;
      const displayName = spec.label ?? spec.id;
      entry.mesh.userData.vkgClassName = displayName;
      entry.pin.element.dataset.clsName = displayName;
      entry.pin.element.classList.toggle('is-new', Boolean(spec.isNew));
      entry.pin.element.innerHTML = classPinHtml(spec);
    }
  };

  const buildClasses = (force = false) => {
    const nextSig = `${bounds.ontologyHalfW}|${bounds.heights.ontology}|${config.classes.map((c) => `${c.id}:${c.isParent ? 1 : 0}`).join(',')}|${config.subclasses.map((pair) => pair.join('<')).join(',')}`;
    if (!force && nextSig === classSignature) {
      syncClassesVisual();
      return false;
    }

    classSignature = nextSig;
    stage.disposeGroup(classGroup);
    stage.removePins('pin-vkg-class');
    classNodes.clear();
    classMeshes = [];
    subclassLines = [];

    const parentIds = new Set<string>(config.subclasses.map(([, parent]) => parent));
    for (const c of config.classes) {
      if (c.isParent) parentIds.add(c.id);
    }

    const rows: { list: VkgClassSpec[]; z: number }[] = [
      { list: config.classes.filter((c) => !parentIds.has(c.id)), z: 80 },
      { list: config.classes.filter((c) => parentIds.has(c.id)), z: -90 },
    ];
    const maxRowWidth = Math.max(240, bounds.ontologyHalfW * 2 - 120);

    for (const { list, z } of rows) {
      const spacing = Math.min(210, maxRowWidth / Math.max(1, list.length));
      list.forEach((spec, i) => {
        const position = new THREE.Vector3(
          (i - (list.length - 1) / 2) * spacing,
          bounds.heights.ontology,
          z,
        );
        const clsTone = activeAmber();
        const mesh = new THREE.Mesh(
          classGeometry,
          new THREE.MeshStandardMaterial({
            color: clsTone,
            emissive: clsTone,
            emissiveIntensity: spec.isNew ? (mode === 'night' ? 1.2 : 0.7) : 0.3,
            roughness: 0.5,
          }),
        );
        mesh.position.copy(position);
        mesh.userData.vkgClass = spec.id;
        mesh.userData.vkgClassName = spec.label ?? spec.id;
        classGroup.add(mesh);
        classMeshes.push(mesh);

        const pin = stage.addPin(
          classPinHtml(spec),
          position.clone().setY(bounds.heights.ontology + 14),
          `pin-class pin-vkg-class${spec.isNew ? ' is-new' : ''}`,
          'layers',
        );
        pin.element.dataset.cls = spec.id;
        pin.element.dataset.clsName = spec.label ?? spec.id;
        classNodes.set(spec.id, { spec, mesh, position, pin, active: false });
      });
    }

    for (const [child, parent] of config.subclasses) {
      const a = classNodes.get(child);
      const b = classNodes.get(parent);
      if (a && b) {
        const subLine = stage.makeLine([a.position, b.position], activeAmber(), 1.2, 0.35, true);
        subclassLines.push(subLine);
        classGroup.add(subLine);
      }
    }
    return true;
  };

  // ── 查询四阶段动画 + 多源融合连线 + 240 粒子持续回流 ──
  const tweens: Tween[] = [];
  const phaseParticles: PhaseParticle[] = [];
  const flowLinks: FlowLink[] = [];
  const flowParticles: FlowParticle[] = [];
  const querySphereMeshes: THREE.Mesh[] = [];
  let selectionSphereMesh: THREE.Mesh | null = null;
  const queryGatePins: Array<{ pin: Pin; mapping: string }> = [];
  const queryEntityPins = new Map<string, { pin: Pin; sources: readonly string[] }>();
  const queryRelationPins = new Map<string, Pin>();
  let selectionLabelPin: { pin: Pin; sources: readonly string[] } | null = null;
  let selectionGatePin: { pin: Pin; mapping: string } | null = null;
  let currentTourMarkerPin: Pin | null = null;
  let currentOverlay: VkgQueryOverlay | null = null;
  let currentSelection: VkgSelectionChain | null = null;
  let queryActive = false;
  let queryStart = 0;
  let lastPhase = -1;

  const spawnPhaseParticle = (
    from: THREE.Vector3,
    to: THREE.Vector3,
    color: THREE.Color,
    delayMs = 0,
    durationMs = 700,
  ) => {
    if (stage.reduced) return;
    const mesh = new THREE.Mesh(
      phaseParticleGeometry,
      new THREE.MeshBasicMaterial({ color, transparent: true }),
    );
    mesh.visible = false;
    phaseParticleGroup.add(mesh);
    phaseParticles.push({
      mesh,
      from: from.clone(),
      to: to.clone(),
      start: performance.now() + delayMs,
      duration: durationMs,
    });
  };

  const resetFlowParticles = () => {
    flowParticles.length = 0;
    for (let i = 0; i < VKG_FLOW_PARTICLES; i++) {
      flowParticleMesh.setMatrixAt(i, HIDDEN);
    }
    flowParticleMesh.instanceMatrix.needsUpdate = true;
  };

  const clearQueryVisuals = () => {
    stage.disposeGroup(chainGroup);
    for (const p of phaseParticles.splice(0)) {
      (p.mesh.material as THREE.Material).dispose();
      p.mesh.removeFromParent();
    }
    stage.disposeGroup(phaseParticleGroup);
    tweens.length = 0;
    flowLinks.length = 0;
    querySphereMeshes.length = 0;
    queryGatePins.length = 0;
    queryEntityPins.clear();
    queryRelationPins.clear();
    resetFlowParticles();
    stage.removePins('pin-vkg-chain');
    for (const node of classNodes.values()) {
      node.active = false;
      node.pin.shown = true;
      node.pin.element.classList.remove('is-dim');
    }
  };

  const evaluateTimeline = (now: number, notifyPhase = true) => {
    if (!queryActive) return;
    const elapsed = stage.reduced ? 99 : (now - queryStart) / 1000;
    for (const tween of tweens) {
      const span = tween.t1 - tween.t0;
      const k = span <= 0 ? (elapsed >= tween.t0 ? 1 : 0) : clamp01((elapsed - tween.t0) / span);
      tween.update(k);
    }
    if (notifyPhase) {
      const phase = VKG_PHASES.filter((t) => elapsed >= t).length - 1;
      if (phase >= 0 && phase !== lastPhase) {
        lastPhase = phase;
        callbacks?.onPhase?.(phase);
      }
    }
  };

  const buildQueryChain = (
    overlay: VkgQueryOverlay,
    replay: boolean,
    preserveTimeline = false,
  ) => {
    clearQueryVisuals();
    const palette = PALETTE[mode];
    const accentTone = activeAccent();
    const amberTone = activeAmber();
    const now = performance.now();
    const effectiveReplay = preserveTimeline ? false : replay;

    const relevant = new Set(overlay.classes);
    for (const [id, node] of classNodes) {
      node.active = relevant.has(id);
      node.pin.element.classList.toggle('is-dim', relevant.size > 0 && !node.active);
    }

    // Phase 0 (0.0s–0.9s): 本体推理 — 父类向子类生长动画
    for (const [child, parent] of overlay.subclass) {
      const parentNode = classNodes.get(parent);
      const childNode = classNodes.get(child);
      if (!parentNode || !childNode) continue;
      const from = parentNode.position;
      const to = childNode.position;
      const line = stage.makeLine([from, from], amberTone, 3, 0.95);
      chainGroup.add(line);
      tweens.push({
        t0: 0.15,
        t1: 0.85,
        update: (k) => stage.setSegment(line, from, scratch.copy(from).lerp(to, easeOut(k))),
      });
      if (effectiveReplay) spawnPhaseParticle(from, to, amberTone, 150, 700);
    }

    // 10-pass 排斥防重叠布局
    const layoutInput = overlay.entities.map((entity) => ({
      id: entity.id,
      x: entity.anchor.x,
      z: entity.anchor.z,
      labeled: entity.labeled ?? entity.hit,
    }));
    const layoutMap = computeRepelledLayout(
      layoutInput,
      bounds.heights.graph,
      bounds.graphLimitX,
      bounds.graphLimitZ,
    );

    const gatesShown = new Set<string>();
    const entityPosById = new Map<string, THREE.Vector3>();

    overlay.entities.forEach((entity, i) => {
      const graphPos = layoutMap.get(entity.id)!.clone();
      entityPosById.set(entity.id, graphPos);
      const gatePos = new THREE.Vector3(graphPos.x, bounds.heights.mapping, graphPos.z);
      const dataPos = new THREE.Vector3(graphPos.x, entity.anchor.dataY ?? 0, graphPos.z);
      const jitter = (i % 6) * 0.05;

      // Phase 1 (0.9s–1.8s): 映射改写 — 本体类 → 实体 (rdf:type)
      const uniqueClasses = Array.from(new Set([entity.cls, ...(entity.classes ?? [])]));
      if (entity.hit) {
        for (const clsId of uniqueClasses) {
          const clsNode = classNodes.get(clsId);
          if (!clsNode) continue;
          const from = clsNode.position;
          const typeLine = stage.makeLine([from, from], amberTone, 1.6, 0.75);
          chainGroup.add(typeLine);
          tweens.push({
            t0: 0.9 + jitter,
            t1: 1.35 + jitter,
            update: (k) =>
              stage.setSegment(typeLine, from, scratch.copy(from).lerp(graphPos, easeOut(k))),
          });
        }
      }

      // 实体球（命中半径 6 / scale=1，非命中半径 4.5 / scale=0.75）
      const baseScale = entity.hit ? 1 : 0.75;
      const sphereMat = new THREE.MeshStandardMaterial({
        color: palette.neutral,
        emissive: palette.neutral,
        emissiveIntensity: 0.3,
      });
      const sphere = new THREE.Mesh(nodeGeometry, sphereMat);
      sphere.position.copy(graphPos);
      sphere.scale.setScalar(0.001);
      sphere.userData.scale = 0.001;
      chainGroup.add(sphere);
      querySphereMeshes.push(sphere);
      tweens.push({
        t0: 1.05 + jitter,
        t1: 1.4 + jitter,
        update: (k) => {
          sphere.userData.scale = Math.max(0.001, baseScale * easeOut(k));
        },
      });

      // 跨多源融合外环（sources.length > 1 自动套 haloGeometry）
      if (entity.sources.length > 1) {
        const halo = new THREE.Mesh(
          haloGeometry,
          new THREE.MeshBasicMaterial({
            color: palette.ink,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        halo.rotation.x = -Math.PI / 2;
        halo.position.copy(graphPos);
        halo.scale.setScalar(0.001);
        chainGroup.add(halo);
        tweens.push({
          t0: 1.05 + jitter,
          t1: 1.45 + jitter,
          update: (k) => {
            const e = easeOut(k);
            halo.scale.setScalar(Math.max(0.001, e));
            (halo.material as THREE.MeshBasicMaterial).opacity = 0.75 * e;
          },
        });
      }

      // 垂直 drop（graphPos → gatePos）
      const dropLine = stage.makeLine(
        [graphPos, graphPos],
        entity.sources.length > 0 ? palette.ink : accentTone,
        entity.hit ? 1.8 : 1.2,
        entity.hit ? 0.85 : 0.4,
      );
      chainGroup.add(dropLine);
      tweens.push({
        t0: 1.3 + jitter,
        t1: 1.7 + jitter,
        update: (k) =>
          stage.setSegment(dropLine, graphPos, scratch.copy(graphPos).lerp(gatePos, easeOut(k))),
      });

      // 映射门圆环（Y=190）
      const gate = new THREE.Mesh(
        gateGeometry,
        new THREE.MeshBasicMaterial({
          color: accentTone,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      gate.rotation.x = -Math.PI / 2;
      gate.position.copy(gatePos);
      chainGroup.add(gate);
      tweens.push({
        t0: 1.45 + jitter,
        t1: 1.75 + jitter,
        update: (k) => {
          (gate.material as THREE.MeshBasicMaterial).opacity = (entity.hit ? 0.95 : 0.5) * k;
        },
      });

      if (entity.mapping && !gatesShown.has(entity.mapping)) {
        gatesShown.add(entity.mapping);
        const gatePin = stage.addPin(
          gatePinHtml(entity.mapping),
          gatePos.clone().setY(bounds.heights.mapping + 10),
          'pin-gate pin-vkg-chain',
          'layers',
          false,
        );
        queryGatePins.push({ pin: gatePin, mapping: entity.mapping });
        tweens.push({
          t0: 1.5,
          t1: 1.6,
          update: (k) => {
            gatePin.shown = k > 0;
          },
        });
      }

      // Phase 2 (1.8s–2.6s): 映射到数据源柱体斜线（按源着色）+ 向下查询粒子
      let connectedAnyPillar = false;
      entity.sources.forEach((sourceId, sIdx) => {
        const pillar = pillars.get(sourceId);
        if (!pillar) return;
        connectedAnyPillar = true;
        const on = pillar.spec.enabled;
        const srcLine = stage.makeLine(
          [gatePos, gatePos],
          pillar.color,
          entity.hit ? 2.0 : 1.3,
          on ? (entity.hit ? 0.9 : 0.5) : 0.25,
          !on,
        );
        chainGroup.add(srcLine);
        tweens.push({
          t0: 1.8 + jitter,
          t1: 2.35 + jitter,
          update: (k) =>
            stage.setSegment(srcLine, gatePos, scratch.copy(gatePos).lerp(pillar.top, easeOut(k))),
        });
        if (effectiveReplay && on) {
          spawnPhaseParticle(
            gatePos,
            pillar.top,
            pillar.color,
            (1.8 + jitter) * 1000 + sIdx * 60,
            600,
          );
        }
        if (on) {
          flowLinks.push({
            entityId: entity.id,
            sourceId,
            from: pillar.top.clone(),
            gate: gatePos.clone(),
            to: graphPos.clone(),
            color: pillar.color.clone(),
            nextEmit:
              now +
              (effectiveReplay ? VKG_PHASES[3] * 1000 : 0) +
              (i % 7) * 160 +
              sIdx * 240,
          });
        }
      });

      // 若实体未绑定多源柱体（纯空间/单库模式），向下直连到数据层锚点
      if (!connectedAnyPillar) {
        const dataBeam = stage.makeLine(
          [gatePos, gatePos],
          accentTone,
          entity.hit ? 2.2 : 1.2,
          entity.hit ? 0.95 : 0.4,
        );
        chainGroup.add(dataBeam);
        tweens.push({
          t0: 1.8 + jitter,
          t1: 2.35 + jitter,
          update: (k) =>
            stage.setSegment(dataBeam, gatePos, scratch.copy(gatePos).lerp(dataPos, easeOut(k))),
        });
        if (effectiveReplay)
          spawnPhaseParticle(gatePos, dataPos, accentTone, (1.8 + jitter) * 1000, 600);
        if (entity.hit) {
          flowLinks.push({
            entityId: entity.id,
            sourceId: null,
            from: dataPos.clone(),
            gate: gatePos.clone(),
            to: graphPos.clone(),
            color: accentTone.clone(),
            nextEmit: now + (effectiveReplay ? VKG_PHASES[3] * 1000 : 0) + (i % 7) * 160,
          });
        }
      }

      // Phase 3 (2.6s+): 命中实体点亮为冰川青 + 实体标签浮现
      if (entity.hit) {
        tweens.push({
          t0: 2.6,
          t1: 3.0,
          update: (k) => {
            sphereMat.color.set(palette.neutral).lerp(accentTone, k);
            sphereMat.emissive.set(palette.neutral).lerp(accentTone, k);
            sphereMat.emissiveIntensity = 0.3 + k * (mode === 'night' ? 1.4 : 0.5);
          },
        });
      }

      const showEntityPin = entity.labeled ?? entity.hit;
      if (showEntityPin) {
        const entityPin = stage.addPin(
          entityPinHtml(entity.label, entity.sources),
          graphPos.clone().setY(bounds.heights.graph + 16),
          'pin-entity pin-vkg-chain',
          'layers',
          false,
        );
        queryEntityPins.set(entity.id, { pin: entityPin, sources: entity.sources });
        tweens.push({
          t0: 2.9,
          t1: 3.0,
          update: (k) => {
            entityPin.shown = k > 0;
          },
        });
      }
    });

    // Phase 3 (2.7s–3.2s): 拱形关系曲线（QuadraticBezierCurve3, mid.y += 14 + dist * 0.08）
    const defaultLabelRelations = overlay.relations.length <= 3;
    overlay.relations.forEach((relation, relIdx) => {
      const a = entityPosById.get(relation.from);
      const b = entityPosById.get(relation.to);
      if (!a || !b) return;
      const mid = a.clone().add(b).multiplyScalar(0.5);
      mid.y += 14 + a.distanceTo(b) * 0.08;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const isHit = relation.hit;
      const relColor =
        isHit === true ? accentTone : isHit === false ? palette.neutral : palette.ink;
      const relWidth = isHit === true ? 2.2 : isHit === false ? 1 : 1.5;
      const relOpacity = isHit === true ? 0.95 : isHit === false ? 0.45 : 0.7;
      const relLine = stage.makeLine(
        curve.getPoints(24),
        relColor,
        relWidth,
        relOpacity,
        isHit === false,
      );
      relLine.material.opacity = 0;
      chainGroup.add(relLine);
      tweens.push({
        t0: 2.7,
        t1: 3.2,
        update: (k) => {
          relLine.material.opacity = relOpacity * k;
        },
      });

      if ((relation.labeled ?? defaultLabelRelations) && relation.label) {
        const relPin = stage.addPin(
          relationPinHtml(relation.label),
          curve.getPoint(0.5),
          'pin-relation pin-vkg-chain',
          'layers',
          false,
        );
        queryRelationPins.set(`${relation.from}|${relation.to}|${relIdx}`, relPin);
        if (!queryRelationPins.has(`${relation.from}|${relation.to}`)) {
          queryRelationPins.set(`${relation.from}|${relation.to}`, relPin);
        }
        tweens.push({
          t0: 2.9,
          t1: 3.0,
          update: (k) => {
            relPin.shown = k > 0;
          },
        });
      }
    });

    queryActive = true;
    if (!preserveTimeline) {
      queryStart = replay ? now : now - 10000;
      lastPhase = -1;
    }
    evaluateTimeline(now, !preserveTimeline);
  };

  // ── 点选资产对应链（忠实移植自 geo/scene.ts L645–680 + 多源连线）──
  const buildSelection = (chain: VkgSelectionChain | null) => {
    stage.disposeGroup(selectionGroup);
    stage.removePins('pin-vkg-selected');
    selectionSphereMesh = null;
    selectionLabelPin = null;
    selectionGatePin = null;
    if (!chain) return;

    const ink = PALETTE[mode].ink;
    const x = THREE.MathUtils.clamp(chain.anchor.x, -bounds.graphLimitX, bounds.graphLimitX);
    const z = THREE.MathUtils.clamp(chain.anchor.z, -bounds.graphLimitZ, bounds.graphLimitZ);
    const dataPos = new THREE.Vector3(x, chain.anchor.dataY ?? 0, z);
    const gatePos = new THREE.Vector3(x, bounds.heights.mapping, z);
    const graphPos = new THREE.Vector3(x, bounds.heights.graph, z);

    // 底层资产 → 图谱实体垂直对应线
    selectionGroup.add(stage.makeLine([dataPos, graphPos], ink, 2, 0.9));

    // 映射门圆环
    const gate = new THREE.Mesh(
      gateGeometry,
      new THREE.MeshBasicMaterial({
        color: activeAccent(),
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    gate.rotation.x = -Math.PI / 2;
    gate.position.copy(gatePos);
    selectionGroup.add(gate);

    if (chain.mapping) {
      const sGatePin = stage.addPin(
        gatePinHtml(chain.mapping),
        gatePos.clone().setY(bounds.heights.mapping + 10),
        'pin-gate pin-vkg-selected',
        'layers',
      );
      selectionGatePin = { pin: sGatePin, mapping: chain.mapping };
    }

    // 映射门 → 关联数据源柱体连线
    for (const sourceId of chain.sources) {
      const pillar = pillars.get(sourceId);
      if (!pillar) continue;
      selectionGroup.add(
        stage.makeLine(
          [gatePos, pillar.top],
          pillar.color,
          1.8,
          pillar.spec.enabled ? 0.85 : 0.3,
          !pillar.spec.enabled,
        ),
      );
    }

    // 图谱实体球
    const node = new THREE.Mesh(
      selectionNodeGeometry,
      new THREE.MeshBasicMaterial({ color: ink }),
    );
    node.position.copy(graphPos);
    node.userData.scale = 1;
    selectionGroup.add(node);
    selectionSphereMesh = node;

    // 多源融合外环
    if (chain.sources.length > 1) {
      const halo = new THREE.Mesh(
        haloGeometry,
        new THREE.MeshBasicMaterial({
          color: ink,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.copy(graphPos);
      selectionGroup.add(halo);
    }

    // 图谱实体 → 本体类 (rdf:type 虚线)
    for (const clsId of chain.classes) {
      const clsNode = classNodes.get(clsId);
      if (!clsNode) continue;
      selectionGroup.add(stage.makeLine([graphPos, clsNode.position], ink, 1.6, 0.8, true));
    }

    const sLabelPin = stage.addPin(
      entityPinHtml(chain.label, chain.sources),
      graphPos.clone().setY(bounds.heights.graph + 16),
      'pin-selected pin-selected-graph pin-vkg-selected',
      'layers',
    );
    selectionLabelPin = { pin: sLabelPin, sources: chain.sources };
  };

  // ── 相机分层构图计算（复刻 city/scene.ts L1781–1804 & geo/scene.ts L691–698）──
  const frameScale = (reference: number, max: number) => {
    const insets: VkgInsets = {
      left: config.insets?.left ?? 0,
      right: config.insets?.right ?? 0,
      top: config.insets?.top ?? 0,
      bottom: config.insets?.bottom ?? 0,
    };
    const hasInsets = insets.left || insets.right || insets.top || insets.bottom;
    if (hasInsets && stage.container.clientWidth > 0 && stage.container.clientHeight > 0) {
      const width = Math.max(1, stage.container.clientWidth - insets.left - insets.right);
      const height = Math.max(1, stage.container.clientHeight - insets.top - insets.bottom);
      return THREE.MathUtils.clamp(reference / (width / height), 1, max);
    }
    return stage.framingScale(reference, max);
  };

  const layerSizeScale = () =>
    Math.max(
      bounds.halfW / REF_HALF_W,
      (bounds.halfD + bounds.pillarZOffset) / REF_PILLAR_Z,
      bounds.heights.ontology / REF_ONTOLOGY_Y,
      0.5,
    );

  const getLayersCameraPose = (): VkgCameraPose => {
    const aspectScale = frameScale(1.4, 2.8);
    const sizeScale = layerSizeScale();
    const target = new THREE.Vector3(
      20 * sizeScale,
      bounds.heights.ontology * (250 / REF_ONTOLOGY_Y),
      80 * sizeScale,
    );
    const position = target
      .clone()
      .add(new THREE.Vector3(480, 640, 1780).multiplyScalar(sizeScale * aspectScale));
    return { position, target };
  };

  const getPhysicalOverviewPose = (): VkgCameraPose => {
    const aspectScale = frameScale(1.6, 2.6);
    const sizeScale = Math.max(bounds.halfW / REF_HALF_W, bounds.halfD / 390, 0.5);
    return {
      position: new THREE.Vector3(240, 560, 800).multiplyScalar(sizeScale * aspectScale),
      target: new THREE.Vector3(10 * sizeScale, 0, 40 * sizeScale),
    };
  };

  // ── Tour 导视镜头飞行与 3D 脉动提示点（忠实移植自 city/scene.ts L2653–2713）──
  const tour = (step: VkgTourCameraStep | null) => {
    if (disposed) return;
    stage.removePins('pin-marker');
    currentTourMarkerPin = null;
    if (!step) {
      stage.cancelFlight();
      return;
    }

    let anchor: THREE.Vector3 | null = null;
    let pinView: PinView = 'both';

    if (step.focus) {
      const f = step.focus;
      stage.flyTo(new THREE.Vector3(f.x, f.y, f.z), f.distance ?? 360);
      anchor = new THREE.Vector3(f.x, f.markerY ?? f.y + 12, f.z);
      pinView = 'both';
    } else if (step.layer) {
      if (step.layer === 'overview') {
        const pose =
          step.overviewPose ??
          (view === 'layers' ? getLayersCameraPose() : getPhysicalOverviewPose());
        stage.flyToPose(pose.position, pose.target);
      } else {
        const s = frameScale(1.4, 2.8) * layerSizeScale();
        const pillarZ = bounds.halfD + bounds.pillarZOffset;
        const poses: Record<
          VkgLayerKey,
          { target: THREE.Vector3; offset: THREE.Vector3; mark: THREE.Vector3 }
        > = {
          data: {
            target: new THREE.Vector3(0, 20, pillarZ),
            offset: new THREE.Vector3(160, 300, 760),
            mark: new THREE.Vector3(0, bounds.pillarTop, pillarZ),
          },
          mapping: {
            target: new THREE.Vector3(0, bounds.heights.mapping - 40, 60),
            offset: new THREE.Vector3(320, 260, 1500),
            mark: new THREE.Vector3(-bounds.halfW * 0.55, bounds.heights.mapping, bounds.halfD),
          },
          graph: {
            target: new THREE.Vector3(0, bounds.heights.graph - 40, 60),
            offset: new THREE.Vector3(260, 380, 1050),
            mark: new THREE.Vector3(-bounds.halfW * 0.55, bounds.heights.graph, bounds.halfD),
          },
          ontology: {
            target: new THREE.Vector3(0, bounds.heights.ontology - 30, 0),
            offset: new THREE.Vector3(200, 300, 860),
            mark: new THREE.Vector3(
              -bounds.ontologyHalfW * 0.6,
              bounds.heights.ontology,
              bounds.ontologyHalfD,
            ),
          },
        };
        const pose = poses[step.layer];
        stage.flyToPose(
          pose.target.clone().add(pose.offset.clone().multiplyScalar(s)),
          pose.target,
          1800,
        );
        anchor = pose.mark;
        pinView = 'layers';
      }
    }

    if (anchor && step.marker) {
      currentTourMarkerPin = stage.addPin(
        `<i></i><span>${escapeHtml(step.marker)}</span>`,
        anchor,
        'pin-marker',
        pinView,
      );
    }
  };

  // ── 防压扁反向缩放补偿 & 雾距动态调节（忠实移植自 geo/scene.ts L769–797 & city/scene.ts L2344–2360）──
  let lastReportedMix = -1;
  const applyMix = () => {
    const mix = stage.mix;
    layerRoot.visible = mix > 0.01;
    layerRoot.scale.y = Math.max(mix, 0.001);
    const planeOpacity = PALETTE[mode].planeOpacity * mix;
    for (const material of planeMaterials) material.opacity = planeOpacity;

    if (manageFog()) {
      const distance = stage.camera.position.distanceTo(stage.controls.target);
      stage.fog.near = distance + 250 + 500 * mix;
      stage.fog.far = distance + 2200 + 1200 * mix;
    }

    const inverse = 1 / Math.max(mix, 0.05);
    for (const node of classNodes.values()) {
      node.mesh.scale.y = inverse;
    }
    for (const sphere of querySphereMeshes) {
      const s = (sphere.userData.scale as number | undefined) ?? 1;
      sphere.scale.set(s, s * inverse, s);
    }
    if (selectionSphereMesh) {
      const s = (selectionSphereMesh.userData.scale as number | undefined) ?? 1;
      selectionSphereMesh.scale.set(s, s * inverse, s);
    }
    updateAmbientDotMatrices(inverse);

    if (Math.abs(mix - lastReportedMix) > 1e-6) {
      lastReportedMix = mix;
      callbacks?.onMixChange?.(mix);
    }
  };

  const applyModePalette = () => {
    const palette = PALETTE[mode];
    const accentTone = activeAccent();
    const amberTone = activeAmber();
    const graphTintHex = mode === 'night' ? 0xffffff : 0x24303a;
    if (ambientDotMaterial) ambientDotMaterial.color.set(palette.neutral);
    if (planeMaterials[0]) planeMaterials[0].color.copy(accentTone);
    if (planeMaterials[1]) planeMaterials[1].color.set(graphTintHex);
    if (planeMaterials[2]) planeMaterials[2].color.copy(amberTone);
    if (outlineLines[0]) outlineLines[0].material.color.copy(accentTone);
    if (outlineLines[1]) outlineLines[1].material.color.set(graphTintHex);
    if (outlineLines[2]) outlineLines[2].material.color.copy(amberTone);
    for (const line of outlineLines) {
      line.material.opacity = palette.outlineOpacity;
      line.material.linewidth = mode === 'night' ? 1.4 : 1.8;
    }
    for (const subLine of subclassLines) {
      subLine.material.color.copy(amberTone);
    }
    for (const node of classNodes.values()) {
      node.mesh.material.color.copy(amberTone);
      node.mesh.material.emissive.copy(amberTone);
      node.mesh.material.emissiveIntensity = node.active
        ? mode === 'night'
          ? 1.6
          : 0.8
        : queryActive
          ? 0.08
          : 0.3;
    }
    syncPillarsVisual();
    stage.container.dataset.mode = mode;
  };

  // ── 拾取与点击标签交互 ──
  const pickInfo = (event: PointerEvent) => {
    if (stage.mix < 0.5) return null;
    const hit = stage.pick(event, [...pillarMeshes, ...classMeshes]);
    if (!hit) return null;
    const sourceId = hit.object.userData.vkgSource as string | undefined;
    if (sourceId) return { type: 'source' as const, id: sourceId };
    const clsId = hit.object.userData.vkgClass as string | undefined;
    if (clsId) {
      return {
        type: 'class' as const,
        id: clsId,
        name: (hit.object.userData.vkgClassName as string | undefined) ?? clsId,
      };
    }
    return null;
  };

  const offClick = stage.onClick((event) => {
    if (disposed) return;
    const info = pickInfo(event);
    if (info) callbacks?.onInfo?.(info);
  });

  let cursorOwned = false;
  const offHover = stage.onHover((event) => {
    if (disposed) return;
    const info = pickInfo(event);
    if (info) {
      stage.canvas.style.cursor = 'pointer';
      cursorOwned = true;
    } else if (cursorOwned) {
      stage.canvas.style.cursor = '';
      cursorOwned = false;
    }
  });

  const onPinPointerDown = (event: PointerEvent) => {
    if (disposed || event.button !== 0 || stage.mix < 0.5) return;
    const target = event.target as HTMLElement | null;
    const el = target?.closest<HTMLElement>('.pin-source, .pin-layer, .pin-class');
    if (!el) return;
    if (el.dataset.source) {
      callbacks?.onInfo?.({ type: 'source', id: el.dataset.source });
    } else if (el.dataset.layer) {
      callbacks?.onInfo?.({ type: 'layer', id: el.dataset.layer as VkgLayerKey });
    } else if (el.dataset.cls) {
      callbacks?.onInfo?.({
        type: 'class',
        id: el.dataset.cls,
        name: el.dataset.clsName ?? el.dataset.cls,
      });
    }
  };
  stage.pinLayer?.addEventListener('pointerdown', onPinPointerDown);

  // ── 帧循环（mix 过渡、四阶段查询推进、相粒子 + 240 回流粒子、本体类/新增源脉冲）──
  const offFrame = stage.onFrame((now, dt) => {
    if (disposed) return;

    const targetMix = view === 'layers' ? 1 : 0;
    if (stage.mix !== targetMix) {
      stage.mix = stage.reduced ? targetMix : stage.mix + (targetMix - stage.mix) * damp(5, dt);
      if (Math.abs(stage.mix - targetMix) < 0.002) stage.mix = targetMix;
    }

    if (queryActive) {
      evaluateTimeline(now, true);
    }

    applyMix();

    const inverse = 1 / Math.max(stage.mix, 0.05);

    // 阶段脉冲粒子（Phase 0 子类推理 & Phase 2 向下查询）
    for (let i = phaseParticles.length - 1; i >= 0; i--) {
      const p = phaseParticles[i];
      const t = (now - p.start) / p.duration;
      if (t < 0) continue;
      if (t >= 1) {
        (p.mesh.material as THREE.Material).dispose();
        p.mesh.removeFromParent();
        phaseParticles.splice(i, 1);
        continue;
      }
      p.mesh.visible = stage.mix > 0.01;
      p.mesh.position.lerpVectors(p.from, p.to, easeInOut(t));
      p.mesh.scale.set(1, inverse, 1);
    }

    // 240 粒子 InstancedMesh 持续回流（Phase 3: pillar.top → gatePosition → entity.position）
    const elapsed = stage.reduced ? 99 : (now - queryStart) / 1000;
    if (queryActive && !stage.reduced && stage.mix > 0.6 && elapsed >= VKG_PHASES[3]) {
      for (const link of flowLinks) {
        if (now < link.nextEmit) continue;
        const srcLen = link.sourceId?.length ?? 4;
        link.nextEmit = now + 1900 + ((srcLen * 97 + link.entityId.length * 53) % 700);
        if (flowParticles.length < VKG_FLOW_PARTICLES) {
          flowParticles.push({ link, start: now, duration: 1300 });
        }
      }
    }

    let slot = 0;
    if (flowParticles.length > 0 && stage.mix > 0.01) {
      quaternion.identity();
      scaleVector.set(1, inverse, 1);
      for (let i = flowParticles.length - 1; i >= 0; i--) {
        const fp = flowParticles[i];
        const t = (now - fp.start) / fp.duration;
        if (t >= 1) {
          flowParticles.splice(i, 1);
          continue;
        }
        if (t < 0) continue;
        const e = t * t * (3 - 2 * t);
        if (e < 0.55) {
          scratch2.copy(fp.link.from).lerp(fp.link.gate, e / 0.55);
        } else {
          scratch2.copy(fp.link.gate).lerp(fp.link.to, (e - 0.55) / 0.45);
        }
        matrix.compose(scratch2, quaternion, scaleVector);
        flowParticleMesh.setMatrixAt(slot, matrix);
        flowParticleMesh.setColorAt(slot, fp.link.color);
        slot++;
      }
      for (let i = slot; i < VKG_FLOW_PARTICLES; i++) flowParticleMesh.setMatrixAt(i, HIDDEN);
      flowParticleMesh.instanceMatrix.needsUpdate = true;
      if (flowParticleMesh.instanceColor) flowParticleMesh.instanceColor.needsUpdate = true;
    } else if (slot === 0 && flowParticles.length === 0 && flowParticleMesh.userData.hadActive) {
      for (let i = 0; i < VKG_FLOW_PARTICLES; i++) flowParticleMesh.setMatrixAt(i, HIDDEN);
      flowParticleMesh.instanceMatrix.needsUpdate = true;
    }
    flowParticleMesh.userData.hadActive = slot > 0;

    // 本体类发光渐变 + 动态演化新增类/新增源轻微脉冲
    const pulse = stage.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now * 0.004);
    for (const node of classNodes.values()) {
      const material = node.mesh.material;
      let targetIntensity = node.active
        ? mode === 'night'
          ? 1.6
          : 0.8
        : queryActive
          ? 0.08
          : 0.3;
      if (node.spec.isNew && (!queryActive || node.active)) {
        targetIntensity += (mode === 'night' ? 0.55 : 0.3) * pulse;
      }
      material.emissiveIntensity += (targetIntensity - material.emissiveIntensity) * 0.1;
    }

    const pillarBase = mode === 'night' ? 0.55 : 0.25;
    for (const pillar of pillars.values()) {
      if (!pillar.spec.enabled || !pillar.spec.isNew) continue;
      pillar.material.emissiveIntensity = pillarBase + (mode === 'night' ? 0.45 : 0.25) * pulse;
    }
  });

  // ── 初始化静态层结构 ──
  buildPlanesAndLayerPins();
  buildAmbientDots();
  buildPillars(true);
  buildClasses(true);
  applyModePalette();
  applyMix();

  const refreshLabels = (patch: VkgLocaleRefreshPatch) => {
    if (disposed) return;
    if (patch.locale) {
      locale = patch.locale;
      config = { ...config, locale };
    }
    if (patch.layerLabels !== undefined) {
      config = {
        ...config,
        layerLabels: { ...config.layerLabels, ...patch.layerLabels },
      };
    }
    refreshLayerLabelPins();

    if (patch.sources) {
      const nextSourcesById = new Map(patch.sources.map((s) => [s.id, s]));
      config = {
        ...config,
        sources: config.sources.map((existing) => nextSourcesById.get(existing.id) ?? existing),
      };
      for (const spec of patch.sources) {
        const entry = pillars.get(spec.id);
        if (entry) entry.spec = spec;
      }
    }
    syncPillarsVisual();

    if (patch.classes) {
      const nextClassesById = new Map(patch.classes.map((c) => [c.id, c]));
      config = {
        ...config,
        classes: config.classes.map((existing) => nextClassesById.get(existing.id) ?? existing),
      };
      syncClassesVisual();
    }

    for (const gate of queryGatePins) {
      gate.pin.element.innerHTML = gatePinHtml(gate.mapping);
    }

    if (patch.entityLabels && currentOverlay) {
      const entityLabels = patch.entityLabels;
      currentOverlay = {
        ...currentOverlay,
        entities: currentOverlay.entities.map((e) => {
          const nextLabel = entityLabels[e.id];
          return nextLabel !== undefined ? { ...e, label: nextLabel } : e;
        }),
      };
      for (const [id, entry] of queryEntityPins) {
        const nextLabel = entityLabels[id];
        if (nextLabel !== undefined) {
          entry.pin.element.innerHTML = entityPinHtml(nextLabel, entry.sources);
        }
      }
    }

    if (patch.relationLabels && currentOverlay) {
      const relLabels = patch.relationLabels;
      currentOverlay = {
        ...currentOverlay,
        relations: currentOverlay.relations.map((rel, idx) => {
          const nextLabel =
            relLabels[`${rel.from}|${rel.to}|${idx}`] ?? relLabels[`${rel.from}|${rel.to}`];
          return nextLabel !== undefined ? { ...rel, label: nextLabel } : rel;
        }),
      };
      currentOverlay.relations.forEach((rel, idx) => {
        const pin =
          queryRelationPins.get(`${rel.from}|${rel.to}|${idx}`) ??
          queryRelationPins.get(`${rel.from}|${rel.to}`);
        if (pin && rel.label) {
          pin.element.innerHTML = relationPinHtml(rel.label);
        }
      });
    }

    if (selectionGatePin) {
      selectionGatePin.pin.element.innerHTML = gatePinHtml(selectionGatePin.mapping);
    }
    if (patch.selectionLabel !== undefined && currentSelection) {
      currentSelection = { ...currentSelection, label: patch.selectionLabel };
      if (selectionLabelPin) {
        selectionLabelPin.pin.element.innerHTML = entityPinHtml(
          patch.selectionLabel,
          selectionLabelPin.sources,
        );
      }
    }

    if (patch.tourMarker !== undefined && currentTourMarkerPin) {
      if (patch.tourMarker === null || patch.tourMarker === '') {
        currentTourMarkerPin.shown = false;
      } else {
        currentTourMarkerPin.shown = true;
        currentTourMarkerPin.element.innerHTML = `<i></i><span>${escapeHtml(patch.tourMarker)}</span>`;
      }
    }
  };

  // ── 引擎句柄方法 ──
  return {
    setMode(next) {
      if (disposed || next === mode) return;
      mode = next;
      applyModePalette();
      if (currentOverlay) buildQueryChain(currentOverlay, false, true);
      if (currentSelection) buildSelection(currentSelection);
      applyMix();
    },

    setLocale(next) {
      if (disposed || next === locale) return;
      refreshLabels({ locale: next });
    },

    getLocale() {
      return locale;
    },

    refreshLabels,

    setView(next, options?: VkgSetViewOptions) {
      if (disposed) return;
      const changed = next !== view;
      view = next;
      stage.container.dataset.view = view;
      if (view === 'layers') {
        if (options?.flyCamera !== false) {
          const pose = options?.customLayersPose ?? getLayersCameraPose();
          stage.flyToPose(pose.position, pose.target);
        }
        if (changed && currentOverlay) {
          buildQueryChain(currentOverlay, true, false);
          applyMix();
        }
      } else if (options?.flyCamera === true && options.customLayersPose) {
        stage.flyToPose(options.customLayersPose.position, options.customLayersPose.target);
      }
    },

    getView() {
      return view;
    },

    getMix() {
      return stage.mix;
    },

    updateConfig(next) {
      if (disposed) return;
      const boundsChanged = next.bounds !== undefined;
      const localeChanged = next.locale !== undefined && next.locale !== locale;
      const labelsChanged = next.layerLabels !== undefined || localeChanged;
      const sourcesChanged = next.sources !== undefined;
      const classesChanged = next.classes !== undefined || next.subclasses !== undefined;
      const ambientChanged = next.ambientAnchors !== undefined;

      config = {
        ...config,
        ...next,
        bounds: next.bounds
          ? {
              ...config.bounds,
              ...next.bounds,
              layerHeights: next.bounds.layerHeights
                ? { ...next.bounds.layerHeights }
                : config.bounds.layerHeights,
            }
          : config.bounds,
        layerLabels: next.layerLabels
          ? { ...config.layerLabels, ...next.layerLabels }
          : config.layerLabels,
        sources: next.sources ? [...next.sources] : config.sources,
        classes: next.classes ? [...next.classes] : config.classes,
        subclasses: next.subclasses ? [...next.subclasses] : config.subclasses,
        ambientAnchors:
          next.ambientAnchors !== undefined ? [...next.ambientAnchors] : config.ambientAnchors,
        insets: next.insets ? { ...config.insets, ...next.insets } : config.insets,
      };

      if (next.locale) {
        locale = next.locale;
      }

      if (next.mode && next.mode !== mode) {
        mode = next.mode;
      }

      let sourcesRebuilt = false;
      let classesRebuilt = false;

      if (boundsChanged) {
        bounds = resolveBounds(config.bounds);
        buildPlanesAndLayerPins();
        buildAmbientDots();
        buildPillars(true);
        buildClasses(true);
        sourcesRebuilt = true;
        classesRebuilt = true;
      } else {
        if (labelsChanged) refreshLayerLabelPins();
        if (ambientChanged) buildAmbientDots();
        if (sourcesChanged) sourcesRebuilt = buildPillars(false);
        else if (localeChanged) syncPillarsVisual();
        if (classesChanged) classesRebuilt = buildClasses(false);
      }

      applyModePalette();

      if (boundsChanged || sourcesChanged || classesRebuilt) {
        if (currentOverlay) buildQueryChain(currentOverlay, false, true);
        if (currentSelection) buildSelection(currentSelection);
      } else if (localeChanged) {
        refreshLabels({ locale });
      }
      void sourcesRebuilt;
      applyMix();
    },

    showQuery(overlay, options?: VkgShowQueryOptions) {
      if (disposed) return;
      currentOverlay = overlay;
      if (!overlay) {
        clearQueryVisuals();
        queryActive = false;
        lastPhase = -1;
        applyMix();
        return;
      }
      const preserveTimeline = options?.preserveTimeline === true;
      const replay = preserveTimeline ? false : options?.replay !== false;
      buildQueryChain(overlay, replay, preserveTimeline);
      applyMix();
    },

    select(chain) {
      if (disposed) return;
      currentSelection = chain;
      buildSelection(chain);
      applyMix();
    },

    getLayersCameraPose,

    setInsets(insets) {
      if (disposed) return;
      config = {
        ...config,
        insets: { ...config.insets, ...insets },
      };
    },

    tour,

    dispose() {
      if (disposed) return;
      disposed = true;
      stage.cancelFlight();
      offFrame();
      offClick();
      offHover();
      stage.pinLayer?.removeEventListener('pointerdown', onPinPointerDown);
      if (cursorOwned) {
        stage.canvas.style.cursor = '';
        cursorOwned = false;
      }

      clearQueryVisuals();
      stage.disposeGroup(selectionGroup);
      stage.disposeGroup(layerRoot);
      layerRoot.removeFromParent();

      for (const geometry of sharedGeometries) geometry.dispose();
      flowParticleMaterial.dispose();

      stage.removePins('pin-vkg-layer');
      stage.removePins('pin-vkg-source');
      stage.removePins('pin-vkg-class');
      stage.removePins('pin-vkg-chain');
      stage.removePins('pin-vkg-selected');
      stage.removePins('pin-marker');

      pillars.clear();
      classNodes.clear();
      layerPins.clear();
      queryGatePins.length = 0;
      queryEntityPins.clear();
      queryRelationPins.clear();
      selectionLabelPin = null;
      selectionGatePin = null;
      currentTourMarkerPin = null;
      pillarMeshes = [];
      classMeshes = [];
      subclassLines = [];
      currentOverlay = null;
      currentSelection = null;
      queryActive = false;
    },
  };
}
