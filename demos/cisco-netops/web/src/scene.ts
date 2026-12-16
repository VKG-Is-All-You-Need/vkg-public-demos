/**
 * “VKG × 思科双线网络与动态本体”三维四层交互舞台（支持无刷新中英文切换与柔和荧光夜视模式）。
 */
import * as THREE from 'three';
import type { Line2 } from 'three/addons/lines/Line2.js';
import { NET_LINKS, NET_NODES, nodeName, type NetLayerPlan } from './network';
import { tr } from './i18n';
import { createStage, type Pin } from './three/stage';
import { ACCENT, AMBER, PALETTE, type Mode } from './three/world';
import { clamp01, easeInOut, easeOut, escapeHtml, rectOutline } from './three/util';

export type { Mode } from './three/world';
export type View = 'layers' | 'topology';
export type TourFocus = 'overview' | 'backup-risk' | 'trad-breach' | 'onto-layers' | 'repaired' | null;

export interface PlanView {
  x: number;
  z: number;
  angle: number;
}

export interface NetopsSceneCallbacks {
  onSelect(id: string | null): void;
  onView(view: PlanView): void;
  onPhase(phase: number): void;
}

export interface NetopsQueryState {
  hits: { id: string; label: string; risk?: boolean }[];
  plan: NetLayerPlan;
  repaired: boolean;
}

export interface NetopsScene {
  showQuery(state: NetopsQueryState): void;
  select(id: string | null): void;
  setRepaired(repaired: boolean): void;
  setMode(mode: Mode): void;
  setView(view: View): void;
  setAutoRotate(enabled: boolean): void;
  focusTour(focus: TourFocus, marker?: string): void;
  refreshLocale(state?: NetopsQueryState, marker?: string): void;
  resetView(): void;
  dispose(): void;
}

const LAYER = { mapping: 135, graph: 270, ontology: 405 } as const;
const BOARD_HALF = { w: 430, d: 230 };

const CLASS_POS: Record<string, [number, number]> = {
  ':ExternalPartnerAS': [-305, -145],
  ':NetworkDevice': [-95, -175],
  ':SecurityBoundary': [-165, 55],
  ':CriticalDataAsset': [120, -145],
  ':DatabaseAsset': [305, -110],
  ':CacheAsset': [280, 45],
  ':Tier1CoreBusiness': [95, 155],
};

const STATIC_ONTOLOGY_EDGES: [string, string, boolean][] = [
  [':ExternalPartnerAS', ':SecurityBoundary', true],
  [':NetworkDevice', ':SecurityBoundary', false],
  [':DatabaseAsset', ':CriticalDataAsset', false],
  [':CacheAsset', ':CriticalDataAsset', false],
  [':Tier1CoreBusiness', ':CacheAsset', true],
];

const PHASES = [0, 0.85, 1.7, 2.5];
const CRIMSON = new THREE.Color('#e24c58');
const EMERALD = new THREE.Color('#2fb67c');
const PURPLE = new THREE.Color('#9a7ef5');

interface Tween {
  t0: number;
  t1: number;
  update(k: number): void;
}

interface Particle {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  start: number;
  duration: number;
}

export function createNetopsScene(
  container: HTMLElement,
  pinLayer: HTMLElement,
  callbacks: NetopsSceneCallbacks,
  options: { mode: Mode; view: View; repaired: boolean; reducedMotion: boolean },
): NetopsScene {
  const stage = createStage(container, pinLayer, { reducedMotion: options.reducedMotion });
  const { scene, camera, controls, reduced } = stage;

  let currentMode: Mode = options.mode;
  let currentView: View = options.view;
  let currentRepaired = options.repaired;
  let selectedId: string | null = null;
  let currentQuery: NetopsQueryState | null = null;
  let currentFocus: TourFocus = null;

  stage.mix = currentView === 'layers' ? 1 : 0;
  let mixTarget = stage.mix;
  let animElapsed = 0;
  let animPlaying = false;
  let lastPhase = -1;
  let tweens: Tween[] = [];
  let particles: Particle[] = [];

  const nodeById = new Map(NET_NODES.map((n) => [n.id, n]));

  // ── 1. 底层物理设备平台（Data Source Layer: y = 0） ──
  const floorGroup = new THREE.Group();
  scene.add(floorGroup);

  const floorGeo = new THREE.BoxGeometry(BOARD_HALF.w * 2, 10, BOARD_HALF.d * 2);
  const floorMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.1 });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = -5;
  floorMesh.receiveShadow = true;
  floorGroup.add(floorMesh);

  const gridHelper = new THREE.GridHelper(920, 24, 0x263442, 0x16202b);
  gridHelper.position.y = 0.6;
  (gridHelper.material as THREE.Material).transparent = true;
  (gridHelper.material as THREE.Material).opacity = 0.35;
  floorGroup.add(gridHelper);

  const partnerZone = stage.makeLine(rectOutline(100, 72.5), 0x49bbdd, 1.2, 0.35, true);
  partnerZone.position.set(-245, 1.5, -62);
  const dcZone = stage.makeLine(rectOutline(100, 105), 0x49bbdd, 1.2, 0.35, true);
  dcZone.position.set(245, 1.5, 15);
  floorGroup.add(partnerZone, dcZone);

  const pickables: THREE.Object3D[] = [];
  const nodeVisuals = new Map<
    string,
    {
      group: THREE.Group;
      bodyMat: THREE.MeshStandardMaterial;
      edgeMat: THREE.LineBasicMaterial;
      ledMat: THREE.MeshStandardMaterial;
      ringMat: THREE.MeshBasicMaterial;
      baseColor: THREE.Color;
      glowColor: THREE.Color;
      pin: Pin;
    }
  >();

  for (const node of NET_NODES) {
    const g = new THREE.Group();
    g.position.set(node.pos[0], 0, node.pos[1]);
    floorGroup.add(g);

    const isAsset = node.role === 'asset';
    const isGw = node.role === 'gateway';
    const isCriticalAsset = node.id === 'db' || node.id === 'redis';
    const baseColor =
      node.role === 'backup'
        ? currentRepaired
          ? EMERALD.clone()
          : CRIMSON.clone()
        : isGw
          ? new THREE.Color('#2d6da3')
          : isCriticalAsset
            ? new THREE.Color('#3b4e63')
            : isAsset
              ? new THREE.Color('#344c61')
              : new THREE.Color('#3c5268');

    const glowColor =
      node.role === 'backup'
        ? currentRepaired
          ? EMERALD.clone()
          : CRIMSON.clone()
        : isCriticalAsset
          ? AMBER.clone()
          : isGw
            ? new THREE.Color('#57c7ff')
            : ACCENT.clone();

    const bodyMat = new THREE.MeshStandardMaterial({
      color: baseColor.clone(),
      roughness: 0.4,
      metalness: 0.32,
      emissive: baseColor.clone(),
      emissiveIntensity: node.role === 'backup' ? 0.3 : 0.14,
    });

    const w = isAsset ? 66 : isGw ? 78 : 74;
    const h = isAsset ? 56 : isGw ? 42 : 28;
    const d = isAsset ? 46 : isGw ? 66 : 48;
    const boxGeo = new THREE.BoxGeometry(w, h, d);
    const body = new THREE.Mesh(boxGeo, bodyMat);
    body.position.y = h / 2 + 2;
    body.castShadow = true;
    body.receiveShadow = true;
    body.userData.nodeId = node.id;
    g.add(body);
    pickables.push(body);

    const edgeMat = new THREE.LineBasicMaterial({
      color: glowColor.clone(),
      transparent: true,
      opacity: currentMode === 'night' ? 0.58 : 0.32,
    });
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), edgeMat);
    edges.position.copy(body.position);
    edges.scale.setScalar(1.01);
    g.add(edges);

    const ledMat = new THREE.MeshStandardMaterial({
      color: glowColor.clone(),
      emissive: glowColor.clone(),
      emissiveIntensity: currentMode === 'night' ? 0.72 : 0.52,
      roughness: 0.28,
    });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w - 16, 2.8, 3.2), ledMat);
    strip.position.set(0, h - 4, d / 2 + 0.6);
    g.add(strip);

    if (isAsset) {
      const slotMat = new THREE.MeshStandardMaterial({
        color: 0x26384a,
        emissive: glowColor.clone(),
        emissiveIntensity: 0.16,
        roughness: 0.6,
      });
      for (let slot = 0; slot < 3; slot++) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(w - 18, 3.4, 1.5), slotMat);
        bar.position.set(0, 13 + slot * 13, d / 2 + 0.6);
        g.add(bar);
      }
    }

    const ringMat = new THREE.MeshBasicMaterial({
      color: glowColor.clone(),
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(44, 51, 32), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 1.6;
    g.add(ring);

    const pin = stage.addPin(
      `<span>${escapeHtml(nodeName(node))}</span>`,
      new THREE.Vector3(node.pos[0], h + 16, node.pos[1]),
      node.role === 'backup' ? 'pin-hit' : 'pin-device',
      'both',
      true,
    );

    nodeVisuals.set(node.id, {
      group: g,
      bodyMat,
      edgeMat,
      ledMat,
      ringMat,
      baseColor,
      glowColor,
      pin,
    });
  }

  // 物理光纤连线
  const linkLines: { line: Line2; kind: string }[] = [];
  for (const link of NET_LINKS) {
    const a = nodeById.get(link.from)!;
    const b = nodeById.get(link.to)!;
    const midX = (a.pos[0] + b.pos[0]) / 2;
    const pts = [
      new THREE.Vector3(a.pos[0], 12, a.pos[1]),
      new THREE.Vector3(midX, 12, a.pos[1]),
      new THREE.Vector3(midX, 12, b.pos[1]),
      new THREE.Vector3(b.pos[0], 12, b.pos[1]),
    ];
    const isBackup = link.kind === 'backup';
    const color = isBackup
      ? currentRepaired
        ? EMERALD
        : CRIMSON
      : link.kind === 'primary'
        ? ACCENT
        : 0x60788f;
    const line = stage.makeLine(pts, color, isBackup ? 2.8 : 1.8, isBackup ? 0.92 : 0.68, isBackup);
    floorGroup.add(line);
    linkLines.push({ line, kind: link.kind });
  }

  // ── 2. 四层 VKG 架构（Mapping / VKG / Ontology） ──
  const layersGroup = new THREE.Group();
  scene.add(layersGroup);

  const planeMats: THREE.MeshBasicMaterial[] = [];
  const layerPinEntries: { pin: Pin; zh: string; en: string }[] = [];

  const layerDefs: [number, string, string, number][] = [
    [LAYER.mapping, '映射层 · OBDA Mappings', 'OBDA Mappings', 0x3ba8c9],
    [LAYER.graph, '虚拟知识图谱 · VKG', 'Virtual Knowledge Graph', 0x49bbdd],
    [LAYER.ontology, '顶层本体 · OWL 2 RL', 'Dynamic Ontology (OWL 2 RL)', 0x8b6fe8],
  ];

  for (const [y, zh, en, hex] of layerDefs) {
    const pMat = new THREE.MeshBasicMaterial({
      color: hex,
      transparent: true,
      opacity: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    planeMats.push(pMat);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_HALF.w * 2, BOARD_HALF.d * 2), pMat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = y;
    layersGroup.add(plane);

    const outline = stage.makeLine(
      rectOutline(BOARD_HALF.w, BOARD_HALF.d),
      hex,
      1.3,
      0.55,
      false,
    );
    outline.position.y = y;
    layersGroup.add(outline);

    const pin = stage.addPin(
      `<b>${escapeHtml(tr(zh, en))}</b>`,
      new THREE.Vector3(BOARD_HALF.w - 25, y + 8, -BOARD_HALF.d + 22),
      'pin-layer',
      'layers',
      true,
    );
    layerPinEntries.push({ pin, zh, en });
  }

  const classNodes = new Map<
    string,
    { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; pin: Pin; pos: THREE.Vector3 }
  >();
  const classGeo = new THREE.CylinderGeometry(20, 20, 10, 20);
  stage.markShared(classGeo);

  for (const [cname, [x, z]] of Object.entries(CLASS_POS)) {
    const mat = new THREE.MeshStandardMaterial({
      color: PURPLE.clone(),
      emissive: PURPLE.clone(),
      emissiveIntensity: 0.25,
      roughness: 0.35,
    });
    const mesh = new THREE.Mesh(classGeo, mat);
    const pos = new THREE.Vector3(x, LAYER.ontology + 8, z);
    mesh.position.copy(pos);
    layersGroup.add(mesh);

    const pin = stage.addPin(
      `<span>${escapeHtml(cname)}</span>`,
      new THREE.Vector3(x, LAYER.ontology + 26, z),
      'pin-class',
      'layers',
      true,
    );
    classNodes.set(cname, { mesh, mat, pin, pos });
  }

  for (const [fromC, toC, dashed] of STATIC_ONTOLOGY_EDGES) {
    const a = classNodes.get(fromC)!.pos;
    const b = classNodes.get(toC)!.pos;
    layersGroup.add(stage.makeLine([a, b], 0x9a7ef5, 1.4, 0.45, dashed));
  }

  const vkgNodes = new Map<
    string,
    { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; pillar: Line2; pos: THREE.Vector3 }
  >();
  const sphereGeo = new THREE.SphereGeometry(13, 18, 16);
  stage.markShared(sphereGeo);

  for (const node of NET_NODES) {
    const mat = new THREE.MeshStandardMaterial({
      color: ACCENT.clone(),
      emissive: ACCENT.clone(),
      emissiveIntensity: 0.25,
      roughness: 0.3,
    });
    const pos = new THREE.Vector3(node.pos[0], LAYER.graph + 10, node.pos[1]);
    const mesh = new THREE.Mesh(sphereGeo, mat);
    mesh.position.copy(pos);
    mesh.userData.nodeId = node.id;
    layersGroup.add(mesh);
    pickables.push(mesh);

    const pillar = stage.makeLine(
      [new THREE.Vector3(node.pos[0], 24, node.pos[1]), pos],
      0x49bbdd,
      1.2,
      0.26,
      true,
    );
    layersGroup.add(pillar);

    vkgNodes.set(node.id, { mesh, mat, pillar, pos });
  }

  const fxGroup = new THREE.Group();
  layersGroup.add(fxGroup);

  const floorFxGroup = new THREE.Group();
  floorGroup.add(floorFxGroup);

  interface BreachFlow {
    mesh: THREE.Mesh;
    pts: THREE.Vector3[];
    offset: number;
    speed: number;
  }
  let breachFlows: BreachFlow[] = [];

  const particleGeo = new THREE.SphereGeometry(6, 12, 10);
  stage.markShared(particleGeo);

  function clearFx(): void {
    stage.disposeGroup(fxGroup);
    tweens = [];
    particles = [];
    lastPhase = -1;
  }

  function clearBreachFlows(): void {
    stage.disposeGroup(floorFxGroup);
    breachFlows = [];
  }

  function startBreachFlows(): void {
    clearBreachFlows();
    const nPartner = nodeById.get('partner');
    const nBackup = nodeById.get('wan');
    const nDc = nodeById.get('dcgw');
    const nDb = nodeById.get('db');
    const nRedis = nodeById.get('redis');
    if (!nPartner || !nBackup || !nDc || !nDb || !nRedis) return;
    const y = 22;
    const pathDb = [
      new THREE.Vector3(nPartner.pos[0], y, nPartner.pos[1]),
      new THREE.Vector3(nBackup.pos[0], y, nBackup.pos[1]),
      new THREE.Vector3(nDc.pos[0], y, nDc.pos[1]),
      new THREE.Vector3(nDb.pos[0], y, nDb.pos[1]),
    ];
    const pathRedis = [
      new THREE.Vector3(nPartner.pos[0], y, nPartner.pos[1]),
      new THREE.Vector3(nBackup.pos[0], y, nBackup.pos[1]),
      new THREE.Vector3(nDc.pos[0], y, nDc.pos[1]),
      new THREE.Vector3(nRedis.pos[0], y, nRedis.pos[1]),
    ];
    floorFxGroup.add(stage.makeLine(pathDb, CRIMSON, 3.2, 0.9, false));
    floorFxGroup.add(stage.makeLine(pathRedis, CRIMSON, 2.2, 0.65, true));
    for (const [pts, count] of [
      [pathDb, 3],
      [pathRedis, 2],
    ] as [THREE.Vector3[], number][]) {
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(particleGeo, new THREE.MeshBasicMaterial({ color: CRIMSON }));
        mesh.scale.setScalar(1.25);
        floorFxGroup.add(mesh);
        breachFlows.push({ mesh, pts, offset: i / count, speed: 0.34 });
      }
    }
  }

  function addBeam(
    from: THREE.Vector3,
    to: THREE.Vector3,
    color: THREE.ColorRepresentation,
    t0: number,
    t1: number,
  ): void {
    const line = stage.makeLine([from.clone(), from.clone()], color, 2.8, 0.95, false);
    fxGroup.add(line);
    tweens.push({
      t0,
      t1,
      update(k) {
        const cur = new THREE.Vector3().lerpVectors(from, to, easeOut(k));
        stage.setSegment(line, from, cur);
      },
    });

    const pMat = new THREE.MeshBasicMaterial({ color });
    const pm = new THREE.Mesh(particleGeo, pMat);
    pm.position.copy(from);
    pm.visible = false;
    fxGroup.add(pm);
    particles.push({
      mesh: pm,
      from: from.clone(),
      to: to.clone(),
      start: t0,
      duration: Math.max(0.45, t1 - t0),
    });
  }

  function syncVisualState(): void {
    const hitMap = new Map((currentQuery?.hits ?? []).map((h) => [h.id, h]));
    const activeClasses = new Set(currentQuery?.plan.classes ?? []);
    const activeEntities = new Set(currentQuery?.plan.entities ?? []);

    for (const item of layerPinEntries) {
      item.pin.element.innerHTML = `<b>${escapeHtml(tr(item.zh, item.en))}</b>`;
    }

    for (const node of NET_NODES) {
      const vis = nodeVisuals.get(node.id)!;
      const vn = vkgNodes.get(node.id)!;
      const hit = hitMap.get(node.id);
      const isSelected = node.id === selectedId;
      const isBackup = node.role === 'backup';
      const isNight = currentMode === 'night';

      const base = isBackup ? (currentRepaired ? EMERALD : CRIMSON) : vis.baseColor;
      const glow = isBackup ? (currentRepaired ? EMERALD : CRIMSON) : vis.glowColor;
      vis.bodyMat.color.copy(base);
      vis.bodyMat.emissive.copy(hit?.risk ? CRIMSON : hit ? ACCENT : isNight ? glow : base);
      vis.bodyMat.emissiveIntensity = isSelected
        ? 0.42
        : hit
          ? 0.3
          : isBackup
            ? 0.3
            : isNight
              ? 0.14
              : 0.06;
      vis.edgeMat.color.copy(isSelected ? AMBER : hit?.risk ? CRIMSON : glow);
      vis.edgeMat.opacity = isNight ? (isSelected || hit ? 0.8 : 0.54) : isSelected ? 0.78 : 0.32;
      vis.ledMat.color.copy(glow);
      vis.ledMat.emissive.copy(glow);
      vis.ledMat.emissiveIntensity = isNight ? 0.72 : 0.52;

      vis.ringMat.color.copy(hit?.risk ? CRIMSON : isSelected ? AMBER : glow);
      vis.ringMat.opacity = isSelected ? 0.88 : hit ? 0.65 : isNight ? 0.14 : 0.0;

      const pinClass = hit?.risk
        ? 'pin-risk'
        : isBackup && currentRepaired
          ? 'pin-safe'
          : isSelected
            ? 'pin-selected'
            : hit
              ? 'pin-hit'
              : 'pin-device';
      vis.pin.element.className = `geo-pin ${pinClass}`;
      const subText = hit
        ? `<span>${escapeHtml(hit.label)}</span>`
        : isBackup
          ? `<span>${escapeHtml(currentRepaired ? tr('已补齐拦截', 'Hardened') : tr('漏设拦截', 'Missing ACL'))}</span>`
          : '';
      vis.pin.element.innerHTML = `<b>${escapeHtml(nodeName(node))}</b>${subText ? ` ${subText}` : ''}`;

      const vColor = hit?.risk ? CRIMSON : activeEntities.has(node.id) ? ACCENT : 0x4b6378;
      vn.mat.color.set(vColor);
      vn.mat.emissive.set(vColor);
      vn.mat.emissiveIntensity = activeEntities.has(node.id) ? 0.65 : 0.12;
      vn.mesh.scale.setScalar(activeEntities.has(node.id) ? 1.25 : 0.85);
    }

    for (const item of linkLines) {
      if (item.kind === 'backup') {
        item.line.material.color.copy(currentRepaired ? EMERALD : CRIMSON);
      }
    }

    for (const [cname, c] of classNodes.entries()) {
      const on = activeClasses.has(cname);
      c.mat.color.copy(on ? ACCENT : PURPLE);
      c.mat.emissive.copy(on ? ACCENT : PURPLE);
      c.mat.emissiveIntensity = on ? 0.7 : 0.16;
      c.mesh.scale.setScalar(on ? 1.22 : 0.9);
      c.pin.element.className = `geo-pin ${on ? 'pin-hit' : 'pin-class'}`;
    }
  }

  function playQueryAnimation(q: NetopsQueryState): void {
    clearFx();
    const hitColor = q.hits.some((h) => h.risk) ? CRIMSON : ACCENT;

    for (const [fromC, toC] of q.plan.axioms) {
      const a = classNodes.get(fromC)?.pos;
      const b = classNodes.get(toC)?.pos;
      if (a && b) addBeam(a, b, hitColor, 0.05, 0.78);
    }

    const primaryClass =
      classNodes.get(q.plan.classes[0])?.pos ?? new THREE.Vector3(0, LAYER.ontology, 0);
    for (const eid of q.plan.entities) {
      const vpos = vkgNodes.get(eid)?.pos;
      if (vpos) addBeam(primaryClass, vpos, AMBER, 0.88, 1.62);
    }

    for (const eid of q.plan.entities) {
      const vpos = vkgNodes.get(eid)?.pos;
      const n = nodeById.get(eid);
      if (vpos && n) {
        addBeam(vpos, new THREE.Vector3(n.pos[0], 26, n.pos[1]), hitColor, 1.72, 2.4);
      }
    }

    for (const [e1, e2] of q.plan.entityEdges) {
      const p1 = vkgNodes.get(e1)?.pos;
      const p2 = vkgNodes.get(e2)?.pos;
      if (p1 && p2) addBeam(p1, p2, currentRepaired ? EMERALD : hitColor, 2.48, 3.05);
    }

    animElapsed = reduced ? 3.2 : 0;
    animPlaying = true;
    lastPhase = -1;
  }

  function applyTheme(mode: Mode): void {
    const p = PALETTE[mode];
    scene.background = new THREE.Color(p.background);
    stage.fog.color.setHex(p.background);
    stage.hemi.color.setHex(p.hemiSky);
    stage.hemi.groundColor.setHex(p.hemiGround);
    stage.hemi.intensity = p.hemi;
    stage.sun.color.setHex(p.sun);
    stage.sun.intensity = p.sunIntensity;
    stage.renderer.toneMappingExposure = p.exposure;
    stage.bloom.strength = mode === 'night' ? Math.min(p.bloom, 0.35) : p.bloom;
    floorMat.color.setHex(mode === 'day' ? 0xdbe2e6 : 0x101824);
    for (const pm of planeMats) pm.opacity = mode === 'day' ? 0.11 : 0.14;
    syncVisualState();
  }

  function flyToDefault(instant = false): void {
    const scale = stage.framingScale(1.35, 1.75);
    const pos =
      currentView === 'layers'
        ? new THREE.Vector3(165 * scale, 635 * scale, 1420 * scale)
        : new THREE.Vector3(0, 620 * scale, 840 * scale);
    const target =
      currentView === 'layers' ? new THREE.Vector3(0, 200, 0) : new THREE.Vector3(0, 15, 0);
    if (instant || reduced) {
      camera.position.copy(pos);
      controls.target.copy(target);
      controls.update();
    } else {
      stage.flyToPose(pos, target, 950);
    }
  }

  function placeFocusMarker(focus: TourFocus, marker?: string): void {
    stage.removePins('pin-marker');
    if (!focus || !marker) return;
    if (focus === 'overview') {
      stage.addPin(
        `<i></i>${escapeHtml(marker)}`,
        new THREE.Vector3(295, 68, 5),
        'pin-marker',
        'both',
        true,
      );
    } else if (focus === 'backup-risk') {
      stage.addPin(
        `<i></i>${escapeHtml(marker)}`,
        new THREE.Vector3(-120, 62, 10),
        'pin-marker pin-marker-risk',
        'both',
        true,
      );
    } else if (focus === 'trad-breach') {
      stage.addPin(
        `<i></i>${escapeHtml(marker)}`,
        new THREE.Vector3(45, 58, 12),
        'pin-marker pin-marker-risk',
        'both',
        true,
      );
    } else if (focus === 'onto-layers') {
      stage.addPin(
        `<i></i>${escapeHtml(marker)}`,
        new THREE.Vector3(-165, LAYER.ontology + 38, 55),
        'pin-marker',
        'layers',
        true,
      );
    } else if (focus === 'repaired') {
      stage.addPin(
        `<i></i>${escapeHtml(marker)}`,
        new THREE.Vector3(-120, 62, 10),
        'pin-marker pin-marker-ok',
        'both',
        true,
      );
    }
  }

  applyTheme(currentMode);
  flyToDefault(true);

  stage.onClick((event) => {
    const hit = stage.pick(event, pickables);
    const id = (hit?.object.userData.nodeId as string | undefined) ?? null;
    selectedId = id;
    syncVisualState();
    callbacks.onSelect(id);
  });

  stage.onFrame((now, dt) => {
    if (Math.abs(stage.mix - mixTarget) > 0.002) {
      const step = reduced ? 1 : Math.min(1, dt * 3.4);
      stage.mix += (mixTarget - stage.mix) * step;
      if (Math.abs(stage.mix - mixTarget) < 0.003) stage.mix = mixTarget;
    }
    layersGroup.visible = stage.mix > 0.02;
    layersGroup.scale.y = Math.max(0.01, easeInOut(stage.mix));

    if (animPlaying) {
      animElapsed += dt;
      for (const tw of tweens) {
        const k = clamp01((animElapsed - tw.t0) / Math.max(0.01, tw.t1 - tw.t0));
        tw.update(k);
      }
      for (const pt of particles) {
        const local = animElapsed - pt.start;
        if (local >= 0 && local <= pt.duration) {
          pt.mesh.visible = true;
          pt.mesh.position.lerpVectors(pt.from, pt.to, easeInOut(local / pt.duration));
        } else {
          pt.mesh.visible = false;
        }
      }
      let phase = 0;
      for (let i = 0; i < PHASES.length; i++) {
        if (animElapsed >= PHASES[i]) phase = i;
      }
      if (phase !== lastPhase) {
        lastPhase = phase;
        callbacks.onPhase(phase);
      }
      if (animElapsed > 3.4) animPlaying = false;
    }

    if (breachFlows.length > 0) {
      const tSec = now * 0.001;
      for (const f of breachFlows) {
        const u = (tSec * f.speed + f.offset) % 1;
        const segs = f.pts.length - 1;
        const scaled = u * segs;
        const idx = Math.min(segs - 1, Math.floor(scaled));
        const local = scaled - idx;
        f.mesh.position.lerpVectors(f.pts[idx], f.pts[idx + 1], local);
      }
    }

    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    callbacks.onView({
      x: controls.target.x,
      z: controls.target.z,
      angle: Math.atan2(dir.x, -dir.z),
    });
  });

  return {
    showQuery(state) {
      currentQuery = state;
      currentRepaired = state.repaired;
      syncVisualState();
      playQueryAnimation(state);
    },
    select(id) {
      selectedId = id;
      syncVisualState();
      const node = id ? nodeById.get(id) : null;
      if (node) {
        stage.flyTo(
          new THREE.Vector3(node.pos[0], currentView === 'layers' ? 180 : 25, node.pos[1]),
          currentView === 'layers' ? 760 : 520,
        );
      }
    },
    setRepaired(repaired) {
      currentRepaired = repaired;
      if (repaired) clearBreachFlows();
      if (currentQuery) currentQuery = { ...currentQuery, repaired };
      syncVisualState();
    },
    setMode(mode) {
      currentMode = mode;
      applyTheme(mode);
    },
    setView(view) {
      currentView = view;
      mixTarget = view === 'layers' ? 1 : 0;
      flyToDefault(false);
    },
    setAutoRotate(enabled) {
      controls.autoRotate = enabled;
    },
    focusTour(focus, marker) {
      currentFocus = focus;
      clearBreachFlows();
      placeFocusMarker(focus, marker);
      if (!focus) return;
      const scale = stage.framingScale(1.35, 1.75);
      if (focus === 'overview') {
        currentView = 'topology';
        mixTarget = 0;
        stage.flyToPose(
          new THREE.Vector3(30 * scale, 560 * scale, 780 * scale),
          new THREE.Vector3(0, 12, 10),
          1050,
        );
      } else if (focus === 'backup-risk') {
        currentView = 'topology';
        mixTarget = 0;
        stage.flyToPose(
          new THREE.Vector3(-195 * scale, 290 * scale, 415 * scale),
          new THREE.Vector3(-135, 16, -8),
          1150,
        );
      } else if (focus === 'trad-breach') {
        currentView = 'topology';
        mixTarget = 0;
        if (!currentRepaired) startBreachFlows();
        stage.flyToPose(
          new THREE.Vector3(-10 * scale, 370 * scale, 575 * scale),
          new THREE.Vector3(45, 16, 15),
          1150,
        );
      } else if (focus === 'onto-layers') {
        currentView = 'layers';
        mixTarget = 1;
        stage.flyToPose(
          new THREE.Vector3(165 * scale, 560 * scale, 1340 * scale),
          new THREE.Vector3(-15, 215, 0),
          1200,
        );
      } else if (focus === 'repaired') {
        currentView = 'layers';
        mixTarget = 1;
        stage.flyToPose(
          new THREE.Vector3(150 * scale, 615 * scale, 1410 * scale),
          new THREE.Vector3(0, 200, 0),
          1100,
        );
      }
    },
    refreshLocale(state, marker) {
      if (state) currentQuery = state;
      syncVisualState();
      if (marker !== undefined) placeFocusMarker(currentFocus, marker);
    },
    resetView() {
      currentFocus = null;
      stage.removePins('pin-marker');
      flyToDefault(false);
    },
    dispose() {
      stage.dispose();
    },
  };
}
