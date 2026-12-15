/**
 * Smart Factory 3D Digital Twin Shopfloor mounted together with the native
 * reusable 4-layer VKG engine (`src/vkg/vkgLayers.ts` from VKG-Is-All-You-Need @ 9b4614b).
 *
 * Physical layout is engineered to the native VKG world coordinate scale:
 *   X ∈ [-480, 480], Z ∈ [-340, 340], halfW = 510, halfD = 370, machine heights ≈ 32–74.
 */
import * as THREE from 'three';
import type { Locale } from 'vkg-i18n';
import { formatLineName } from '../i18n/domain';
import type { CarbonMeter, FactoryAsset, ProductionOrder, SparePart } from '../types';
import {
  ASSET_WORLD_POS,
  TECH_BAY_WORLD_POS,
  WAREHOUSE_ASSET_ID,
  WAREHOUSE_WORLD_POS,
  buildFactoryVkgConfig,
  buildSelectionChain,
} from '../vkgAdapter';
import { createStage, type Pin, type Stage } from 'vkg-3d-layers/stage';
import { createBeamTexture, damp, escapeHtml, rectOutline } from 'vkg-3d-layers/util';
import { PALETTE, VKG_FLAT_SCALE, createVkgLayerEngine } from 'vkg-3d-layers/vkgLayers';
import type {
  VkgCameraPose,
  VkgInfoTarget,
  VkgInsets,
  VkgLayerEngine,
  VkgMode,
  VkgQueryOverlay,
  VkgSetViewOptions,
  VkgTourCameraStep,
  VkgView,
} from 'vkg-3d-layers/vkgTypes';

export type ThemeMode = 'dark' | 'light';

export interface FactorySceneCallbacks {
  initialLocale?: Locale;
  initialTheme?: ThemeMode;
  onSelectAsset: (assetId: string) => void;
  onSelectWarehouse?: () => void;
  onPhase?: (phase: number) => void;
  onInfo?: (target: VkgInfoTarget) => void;
}

export interface FactorySceneController {
  setTheme(mode: ThemeMode): void;
  setLocale(
    locale: Locale,
    livePatch?: {
      overlayLabelMaps?: {
        entityLabels: Record<string, string>;
        relationLabels: Record<string, string>;
      };
      tourMarker?: string | null;
    },
  ): void;
  getView(): VkgView;
  setView(view: VkgView, options?: VkgSetViewOptions): void;
  setInsets(insets: Partial<VkgInsets>): void;
  tour(step: VkgTourCameraStep | null): void;
  getPhysicalHomePose(): VkgCameraPose;
  setSemanticVersion(version: string): void;
  syncData(
    assets: FactoryAsset[],
    orders: ProductionOrder[],
    parts: SparePart[],
    hitAssets: string[],
    carbonMeters?: CarbonMeter[],
  ): void;
  showQuery(overlay: VkgQueryOverlay | null, replay?: boolean): void;
  replayQuery(): void;
  selectAsset(assetId: string | null, fly?: boolean): void;
  resetView(): void;
  dispose(): void;
}

const MACHINE_SCALE = 1.38;

const FLOOR_SCHEMES = {
  night: {
    ground: 0x090d13,
    gridMinor: 0x162230,
    gridMajor: 0x243b53,
    pad: 0x0f1620,
    metal: 0x2a3b4f,
    metalLight: 0x526b87,
    casing: 0x49bbdd,
    casingOpacity: 0.2,
    conveyor: 0x172230,
    hemiIntensity: 1.05,
    sunIntensity: 0.95,
    bloomStrength: 0.72,
    bloomThreshold: 0.78,
  },
  day: {
    ground: 0xc9d0d2,
    gridMinor: 0xb1b9bc,
    gridMajor: 0x8e999e,
    pad: 0xefede7,
    metal: 0x4b5c6e,
    metalLight: 0x7d90a3,
    casing: 0x1689ad,
    casingOpacity: 0.16,
    conveyor: 0xc5ccd1,
    hemiIntensity: 1.45,
    sunIntensity: 2.8,
    bloomStrength: 0.1,
    bloomThreshold: 0.88,
  },
} as const;

const SIGNAL_COLORS: Record<
  VkgMode,
  {
    healthy: THREE.Color;
    healthyHex: number;
    warning: THREE.Color;
    warningHex: number;
    critical: THREE.Color;
    mitigated: THREE.Color;
    mitigatedHex: number;
    carbon: THREE.Color;
  }
> = {
  night: {
    healthy: new THREE.Color('#49bbdd'),
    healthyHex: 0x49bbdd,
    warning: new THREE.Color('#e3bd73'),
    warningHex: 0xe3bd73,
    critical: new THREE.Color('#f05d5e'),
    mitigated: new THREE.Color('#2dd4bf'),
    mitigatedHex: 0x2dd4bf,
    carbon: new THREE.Color('#34d399'),
  },
  day: {
    healthy: new THREE.Color('#0e7490'),
    healthyHex: 0x0e7490,
    warning: new THREE.Color('#b45309'),
    warningHex: 0xb45309,
    critical: new THREE.Color('#c82333'),
    mitigated: new THREE.Color('#0f766e'),
    mitigatedHex: 0x0f766e,
    carbon: new THREE.Color('#15803d'),
  },
};

function toVkgMode(theme: ThemeMode): VkgMode {
  return theme === 'light' ? 'day' : 'night';
}

function riskColor(risk: string, status: string, mode: VkgMode): THREE.Color {
  const sig = SIGNAL_COLORS[mode];
  if (status === 'MAINTENANCE_SCHEDULED' || risk === 'MITIGATED') return sig.mitigated;
  if (risk === 'CRITICAL') return sig.critical;
  if (risk === 'WARNING') return sig.warning;
  return sig.healthy;
}

interface MachineRig {
  assetId: string;
  root: THREE.Group;
  pickTarget: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  beaconMat: THREE.MeshStandardMaterial;
  carbonRing: THREE.Mesh;
  carbonBeam: THREE.Mesh;
  mitigatedRing: THREE.Mesh;
  pin: Pin;
  basePos: THREE.Vector3;
  risk: string;
  status: string;
  hit: boolean;
  // Animated internal parts
  spindle?: THREE.Object3D;
  gantryBridge?: THREE.Object3D;
  pressRam?: THREE.Object3D;
  pressFlywheel?: THREE.Object3D;
  turbineRotor?: THREE.Object3D;
  weldTurret?: THREE.Object3D;
  weldArm?: THREE.Object3D;
  weldSpark?: THREE.Mesh;
  furnaceCore?: THREE.MeshStandardMaterial;
  agvLidar?: THREE.Object3D;
}

export function createFactoryScene(
  container: HTMLElement,
  pinLayer: HTMLElement,
  callbacks: FactorySceneCallbacks,
): FactorySceneController {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stage: Stage = createStage(container, pinLayer, {
    reducedMotion,
    target: new THREE.Vector3(0, 32, 10),
  });

  const { scene, camera, controls } = stage;
  let currentMode: VkgMode = toVkgMode(callbacks.initialTheme ?? 'light');
  let currentLocale: Locale = callbacks.initialLocale ?? 'zh';
  let currentView: VkgView = 'physical';
  let currentInsets: VkgInsets = { left: 24, right: 24, top: 64, bottom: 24 };
  let semanticVersion = 'v1.0';
  let selectedTargetId: string | null = 'CNC-02';
  let latestAssets: FactoryAsset[] = [];
  let latestOrders: ProductionOrder[] = [];
  let latestParts: SparePart[] = [];
  let latestCarbonMeters = new Map<string, CarbonMeter>();
  let latestHitAssets = new Set<string>();
  let latestOverlay: VkgQueryOverlay | null = null;
  let lastInfoEventAt = 0;

  const beamTex = createBeamTexture();
  const metalMats: THREE.MeshStandardMaterial[] = [];
  const metalLightMats: THREE.MeshStandardMaterial[] = [];
  const casingMats: THREE.MeshPhysicalMaterial[] = [];
  const padMats: THREE.MeshStandardMaterial[] = [];
  const conveyorMats: THREE.MeshStandardMaterial[] = [];

  const makeMetalMat = (roughness = 0.42, metalness = 0.65) => {
    const m = new THREE.MeshStandardMaterial({
      color: FLOOR_SCHEMES[currentMode].metal,
      roughness,
      metalness,
    });
    metalMats.push(m);
    return m;
  };
  const makeMetalLightMat = () => {
    const m = new THREE.MeshStandardMaterial({
      color: FLOOR_SCHEMES[currentMode].metalLight,
      roughness: 0.32,
      metalness: 0.78,
    });
    metalLightMats.push(m);
    return m;
  };
  const makeCasingMat = () => {
    const m = new THREE.MeshPhysicalMaterial({
      color: FLOOR_SCHEMES[currentMode].casing,
      transparent: true,
      opacity: FLOOR_SCHEMES[currentMode].casingOpacity,
      roughness: 0.15,
      metalness: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    casingMats.push(m);
    return m;
  };

  // ── 1. Ground, Grid & Dual Flexible Production Line Pads (halfW=510, halfD=370) ──
  const groundMat = new THREE.MeshStandardMaterial({
    color: FLOOR_SCHEMES[currentMode].ground,
    roughness: 0.94,
    metalness: 0.08,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(5800, 5800), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.8;
  ground.receiveShadow = true;
  scene.add(ground);

  let floorGrid: THREE.GridHelper | null = null;
  function rebuildFloorGrid(mode: VkgMode) {
    if (floorGrid) {
      scene.remove(floorGrid);
      floorGrid.geometry.dispose();
      const mat = floorGrid.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => m.dispose());
      } else {
        mat.dispose();
      }
      floorGrid = null;
    }
    const f = FLOOR_SCHEMES[mode];
    const nextGrid = new THREE.GridHelper(2000, 40, f.gridMajor, f.gridMinor);
    const gridMaterials = Array.isArray(nextGrid.material)
      ? nextGrid.material
      : [nextGrid.material];
    for (const gm of gridMaterials) {
      gm.transparent = true;
      gm.opacity = mode === 'day' ? 0.5 : 0.4;
    }
    nextGrid.position.y = -0.4;
    scene.add(nextGrid);
    floorGrid = nextGrid;
  }

  const padConfigs: Array<{ id: string; z: number; tone: 'healthy' | 'warning' }> = [
    { id: 'L1', z: -185, tone: 'healthy' },
    { id: 'L2', z: 185, tone: 'warning' },
  ];

  const linePinHtml = (id: string) =>
    `<span class="pin-line-tag">${escapeHtml(id)}</span><span>${escapeHtml(formatLineName(id, currentLocale))}</span>`;

  const rackPinHtml = () =>
    currentLocale === 'en'
      ? `<span class="pin-rack-tag">ERP</span><span>Spare Parts AS/RS</span>`
      : `<span class="pin-rack-tag">ERP</span><span>备件立库 AS/RS</span>`;

  const techBayPinHtml = () =>
    currentLocale === 'en'
      ? `<span class="pin-rack-tag">ERP</span><span>Certified Tech Bay</span>`
      : `<span class="pin-rack-tag">ERP</span><span>持证技师调度位</span>`;

  const linePins: Array<{ id: string; pin: Pin }> = [];
  const lineCarbonRings: THREE.Mesh[] = [];
  const padOutlines: Array<{
    tone: 'healthy' | 'warning';
    line: ReturnType<Stage['makeLine']>;
  }> = [];
  const beltGlows: Array<{
    tone: 'healthy' | 'warning';
    line: ReturnType<Stage['makeLine']>;
  }> = [];

  for (const cfg of padConfigs) {
    const sigColor =
      cfg.tone === 'healthy'
        ? SIGNAL_COLORS[currentMode].healthyHex
        : SIGNAL_COLORS[currentMode].warningHex;
    const pMat = new THREE.MeshStandardMaterial({
      color: FLOOR_SCHEMES[currentMode].pad,
      roughness: 0.86,
      metalness: 0.14,
    });
    padMats.push(pMat);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(690, 2.8, 168), pMat);
    pad.position.set(-100, 0.6, cfg.z);
    pad.receiveShadow = true;
    scene.add(pad);

    const outline = stage.makeLine(
      rectOutline(346, 85).map((p) => new THREE.Vector3(p.x - 100, 2.5, p.z + cfg.z)),
      sigColor,
      2.0,
      currentMode === 'day' ? 0.78 : 0.7,
    );
    scene.add(outline);
    padOutlines.push({ tone: cfg.tone, line: outline });

    // Conveyor belt connecting the 3 stations on each line
    const convMat = new THREE.MeshStandardMaterial({
      color: FLOOR_SCHEMES[currentMode].conveyor,
      roughness: 0.72,
      metalness: 0.35,
    });
    conveyorMats.push(convMat);
    const beltZ = cfg.z + (cfg.z < 0 ? 58 : -58);
    const belt = new THREE.Mesh(new THREE.BoxGeometry(560, 3.2, 18), convMat);
    belt.position.set(-100, 3.2, beltZ);
    scene.add(belt);

    const beltGlow = stage.makeLine(
      [new THREE.Vector3(-375, 5.2, beltZ), new THREE.Vector3(175, 5.2, beltZ)],
      sigColor,
      2.0,
      currentMode === 'day' ? 0.72 : 0.62,
      true,
    );
    scene.add(beltGlow);
    beltGlows.push({ tone: cfg.tone, line: beltGlow });

    // Line-level ESG Carbon Monitoring Perimeter (visible in v1.1)
    const lRing = new THREE.Mesh(
      new THREE.RingGeometry(352, 360, 72),
      new THREE.MeshBasicMaterial({
        color: SIGNAL_COLORS[currentMode].carbon,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    lRing.rotation.x = -Math.PI / 2;
    lRing.scale.set(1.0, 0.255, 1.0);
    lRing.position.set(-100, 3.0, cfg.z);
    scene.add(lRing);
    lineCarbonRings.push(lRing);

    const linePin = stage.addPin(
      linePinHtml(cfg.id),
      new THREE.Vector3(-425, 10, cfg.z - 76),
      'pin-line',
      'physical',
    );
    linePins.push({ id: cfg.id, pin: linePin });
  }

  // Central AGV Illuminated Guide Rail Loop connecting Line 1, Line 2 & AS/RS Loading Bay
  const agvWaypoints = [
    new THREE.Vector3(140, 2.4, 185),
    new THREE.Vector3(282, 2.4, 185),
    new THREE.Vector3(282, 2.4, -20),
    new THREE.Vector3(282, 2.4, -185),
    new THREE.Vector3(220, 2.4, -28),
    new THREE.Vector3(-390, 2.4, -28),
    new THREE.Vector3(-390, 2.4, 34),
    new THREE.Vector3(140, 2.4, 34),
    new THREE.Vector3(140, 2.4, 185),
  ];
  const agvCurve = new THREE.CatmullRomCurve3(agvWaypoints, true, 'catmullrom', 0.14);
  const agvTrackLine = stage.makeLine(
    agvCurve.getPoints(112),
    SIGNAL_COLORS[currentMode].healthyHex,
    2.0,
    currentMode === 'day' ? 0.68 : 0.55,
    true,
  );
  scene.add(agvTrackLine);

  // ── 2. ERP Automated Spare Parts AS/RS Storage Rack (Pickable!) ────────────
  const rackGroup = new THREE.Group();
  rackGroup.position.set(WAREHOUSE_WORLD_POS.x, 0, WAREHOUSE_WORLD_POS.z);
  scene.add(rackGroup);

  const rackFrameMat = makeMetalMat(0.48, 0.62);
  const rackBase = new THREE.Mesh(new THREE.BoxGeometry(102, 4, 340), rackFrameMat);
  rackBase.position.y = 2;
  rackBase.receiveShadow = true;
  rackGroup.add(rackBase);

  const rackOutline = stage.makeLine(
    rectOutline(54, 173).map(
      (p) => new THREE.Vector3(p.x + WAREHOUSE_WORLD_POS.x, 2.6, p.z + WAREHOUSE_WORLD_POS.z),
    ),
    0xa78bfa,
    1.8,
    0.65,
  );
  scene.add(rackOutline);

  for (const xOff of [-42, 0, 42]) {
    for (const zOff of [-155, -52, 52, 155]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(4.2, 70, 4.2), rackFrameMat);
      col.position.set(xOff, 37, zOff);
      col.castShadow = true;
      rackGroup.add(col);
    }
  }
  for (const yOff of [18, 36, 54, 71]) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(90, 2.2, 320), rackFrameMat);
    shelf.position.set(0, yOff, 0);
    rackGroup.add(shelf);
  }

  const partBinMeshes = new Map<string, THREE.MeshStandardMaterial>();
  const binLayout = [
    { sku: 'BRG-7014C-P4', pos: [0, 27, -112] },
    { sku: 'SEAL-VITON-90', pos: [0, 27, 0] },
    { sku: 'IMP-TI-320', pos: [0, 27, 112] },
    { sku: 'NOZ-LASER-4K', pos: [0, 45, -112] },
    { sku: 'HTR-MOLY-12', pos: [0, 45, 0] },
    { sku: 'BAT-LFP-48V', pos: [0, 45, 112] },
  ];
  for (const b of binLayout) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x49bbdd,
      emissive: 0x49bbdd,
      emissiveIntensity: 0.45,
      roughness: 0.3,
      metalness: 0.2,
    });
    partBinMeshes.set(b.sku, mat);
    const crate = new THREE.Mesh(new THREE.BoxGeometry(58, 13, 66), mat);
    crate.position.set(b.pos[0], b.pos[1], b.pos[2]);
    crate.castShadow = true;
    rackGroup.add(crate);
  }

  const pickables: THREE.Object3D[] = [];
  const rackHitbox = new THREE.Mesh(
    new THREE.BoxGeometry(108, 76, 348),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  rackHitbox.position.y = 38;
  rackHitbox.userData.assetId = WAREHOUSE_ASSET_ID;
  rackGroup.add(rackHitbox);
  pickables.push(rackHitbox);

  const rackPin = stage.addPin(
    rackPinHtml(),
    new THREE.Vector3(WAREHOUSE_WORLD_POS.x, 82, WAREHOUSE_WORLD_POS.z),
    'pin-rack',
    'physical',
  );

  // ── 3. Certified Maintenance Technician Dispatch Bay ───────────────────────
  const techBayGroup = new THREE.Group();
  techBayGroup.position.set(TECH_BAY_WORLD_POS.x, 0, TECH_BAY_WORLD_POS.z);
  scene.add(techBayGroup);

  const techPadMat = new THREE.MeshStandardMaterial({
    color: FLOOR_SCHEMES[currentMode].pad,
    roughness: 0.85,
    metalness: 0.15,
  });
  padMats.push(techPadMat);
  const techPad = new THREE.Mesh(new THREE.BoxGeometry(104, 3, 96), techPadMat);
  techPad.position.y = 1.5;
  techPad.receiveShadow = true;
  techBayGroup.add(techPad);

  const techConsole = new THREE.Mesh(new THREE.BoxGeometry(52, 24, 24), makeMetalLightMat());
  techConsole.position.set(0, 14, -18);
  techConsole.castShadow = true;
  techBayGroup.add(techConsole);

  const techScreen = new THREE.Mesh(
    new THREE.BoxGeometry(44, 14, 2.5),
    new THREE.MeshStandardMaterial({
      color: 0xa78bfa,
      emissive: 0xa78bfa,
      emissiveIntensity: 0.75,
      roughness: 0.2,
    }),
  );
  techScreen.position.set(0, 26, -10);
  techScreen.rotation.x = -0.22;
  techBayGroup.add(techScreen);

  const techOutline = stage.makeLine(
    rectOutline(54, 50).map(
      (p) => new THREE.Vector3(p.x + TECH_BAY_WORLD_POS.x, 2.6, p.z + TECH_BAY_WORLD_POS.z),
    ),
    0xa78bfa,
    1.6,
    0.55,
    true,
  );
  scene.add(techOutline);

  const techBayPin = stage.addPin(
    techBayPinHtml(),
    new THREE.Vector3(TECH_BAY_WORLD_POS.x, 42, TECH_BAY_WORLD_POS.z),
    'pin-rack',
    'physical',
  );

  // Cross-line Reroute Arc Group (visible when ORD-2026-8801 rerouted from CNC-02 to WELD-01)
  const rerouteArcGroup = new THREE.Group();
  scene.add(rerouteArcGroup);

  // ── 4. Build the 6 Bespoke Industrial 3D Machine Rigs (Scaled to World) ────
  const rigs = new Map<string, MachineRig>();

  function buildMachineRig(assetId: string): MachineRig {
    const pos = ASSET_WORLD_POS[assetId];
    const basePos = new THREE.Vector3(pos.x, 0, pos.z);
    const root = new THREE.Group();
    root.position.copy(basePos);
    scene.add(root);

    // Uniform horizontal + vertical scaling container rooted at y = 0 (heights ≈ 34–72)
    const body = new THREE.Group();
    body.scale.setScalar(MACHINE_SCALE);
    root.add(body);

    const metal = makeMetalMat();
    const metalLight = makeMetalLightMat();
    const casing = makeCasingMat();

    // Heavy industrial skid plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(56, 4.5, 42), metal);
    plinth.position.y = 2.6;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    body.add(plinth);

    // Health breathing halo ring on floor around machine
    const sig = SIGNAL_COLORS[currentMode];
    const haloMat = new THREE.MeshBasicMaterial({
      color: sig.healthy,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(30, 33.8, 48), haloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 2.1;
    body.add(halo);

    // Mitigated / Maintenance scheduled rotating orbit ring
    const mitigatedRing = new THREE.Mesh(
      new THREE.TorusGeometry(35.5, 1.0, 10, 48),
      new THREE.MeshBasicMaterial({
        color: sig.mitigated,
        transparent: true,
        opacity: 0,
      }),
    );
    mitigatedRing.rotation.x = Math.PI / 2;
    mitigatedRing.position.y = 14;
    body.add(mitigatedRing);

    // v1.1 CarbonFootprintSubmodel monitoring ring + vertical light beam
    const carbonRing = new THREE.Mesh(
      new THREE.RingGeometry(37, 40, 48),
      new THREE.MeshBasicMaterial({
        color: sig.carbon,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    carbonRing.rotation.x = -Math.PI / 2;
    carbonRing.position.y = 2.4;
    body.add(carbonRing);

    const carbonBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(28, 37, 54, 32, 1, true),
      new THREE.MeshBasicMaterial({
        color: sig.carbon,
        alphaMap: beamTex,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    carbonBeam.position.y = 29;
    body.add(carbonBeam);

    // Status beacon tower
    const beaconMat = new THREE.MeshStandardMaterial({
      color: sig.healthy,
      emissive: sig.healthy,
      emissiveIntensity: currentMode === 'day' ? 0.5 : 1.3,
      roughness: 0.2,
    });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 12, 10), metalLight);
    pole.position.set(22, 41, -16);
    body.add(pole);
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 5.5, 14), beaconMat);
    beacon.position.set(22, 48, -16);
    body.add(beacon);

    // Generous raycast hitbox
    const pickTarget = new THREE.Mesh(
      new THREE.BoxGeometry(62, 56, 48),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    pickTarget.position.y = 28;
    pickTarget.userData.assetId = assetId;
    body.add(pickTarget);
    pickables.push(pickTarget);

    let spindle: THREE.Object3D | undefined;
    let gantryBridge: THREE.Object3D | undefined;
    let pressRam: THREE.Object3D | undefined;
    let pressFlywheel: THREE.Object3D | undefined;
    let turbineRotor: THREE.Object3D | undefined;
    let weldTurret: THREE.Object3D | undefined;
    let weldArm: THREE.Object3D | undefined;
    let weldSpark: THREE.Mesh | undefined;
    let furnaceCore: THREE.MeshStandardMaterial | undefined;
    let agvLidar: THREE.Object3D | undefined;

    if (assetId === 'CNC-02') {
      // 5-Axis CNC Machining Center
      for (const x of [-21, 21]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(6, 36, 12), metal);
        pillar.position.set(x, 22, -4);
        pillar.castShadow = true;
        body.add(pillar);
      }
      gantryBridge = new THREE.Group();
      gantryBridge.position.set(0, 35, -4);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(46, 6, 10), metalLight);
      gantryBridge.add(beam);

      spindle = new THREE.Group();
      spindle.position.set(0, -10, 2);
      const housing = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 3.6, 14, 18), metalLight);
      const chuck = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 1.4, 7, 16), metal);
      chuck.position.y = -9;
      const toolBit = new THREE.Mesh(
        new THREE.ConeGeometry(1.1, 5, 8),
        new THREE.MeshStandardMaterial({
          color: 0xe3bd73,
          emissive: 0xe3bd73,
          emissiveIntensity: 0.45,
          metalness: 0.85,
          roughness: 0.2,
        }),
      );
      toolBit.rotation.x = Math.PI;
      toolBit.position.y = -14;
      spindle.add(housing, chuck, toolBit);
      gantryBridge.add(spindle);
      body.add(gantryBridge);

      const table = new THREE.Mesh(new THREE.CylinderGeometry(11, 13, 4.5, 24), metalLight);
      table.position.set(0, 8, 1);
      body.add(table);

      const hood = new THREE.Mesh(new THREE.BoxGeometry(52, 38, 38), casing);
      hood.position.set(0, 24, 0);
      body.add(hood);
    } else if (assetId === 'PRESS-01') {
      // High-Speed 4-Column Servo Stamping Press
      for (const x of [-17, 17]) {
        for (const z of [-12, 12]) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 38, 14), metalLight);
          col.position.set(x, 23, z);
          col.castShadow = true;
          body.add(col);
        }
      }
      const crown = new THREE.Mesh(new THREE.BoxGeometry(44, 10, 32), metal);
      crown.position.set(0, 43, 0);
      crown.castShadow = true;
      body.add(crown);

      pressFlywheel = new THREE.Mesh(new THREE.TorusGeometry(8, 2.4, 12, 24), metalLight);
      pressFlywheel.position.set(22, 43, 0);
      pressFlywheel.rotation.y = Math.PI / 2;
      body.add(pressFlywheel);

      pressRam = new THREE.Mesh(new THREE.BoxGeometry(28, 9, 20), metalLight);
      pressRam.position.set(0, 25, 0);
      body.add(pressRam);

      const bolster = new THREE.Mesh(new THREE.BoxGeometry(30, 5, 22), metal);
      bolster.position.set(0, 8, 0);
      body.add(bolster);

      const guard = new THREE.Mesh(new THREE.BoxGeometry(40, 26, 28), casing);
      guard.position.set(0, 21, 0);
      body.add(guard);
    } else if (assetId === 'TURB-01') {
      // Centrifugal Compressor Turbine
      const intake = new THREE.Mesh(new THREE.CylinderGeometry(11, 13, 10, 24), metal);
      intake.rotation.z = Math.PI / 2;
      intake.position.set(-18, 20, 0);
      body.add(intake);

      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(12, 10, 10, 24), metal);
      exhaust.rotation.z = Math.PI / 2;
      exhaust.position.set(18, 20, 0);
      body.add(exhaust);

      const shroud = new THREE.Mesh(new THREE.CylinderGeometry(12.5, 11.2, 28, 28, 1, true), casing);
      shroud.rotation.z = Math.PI / 2;
      shroud.position.set(0, 20, 0);
      body.add(shroud);

      turbineRotor = new THREE.Group();
      turbineRotor.position.set(0, 20, 0);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 32, 16), metalLight);
      shaft.rotation.z = Math.PI / 2;
      turbineRotor.add(shaft);
      for (const stageX of [-8, 0, 8]) {
        for (let b = 0; b < 8; b++) {
          const blade = new THREE.Mesh(
            new THREE.BoxGeometry(2.2, 9.2, 0.9),
            new THREE.MeshStandardMaterial({
              color: 0x7fd3ec,
              emissive: 0x164a66,
              emissiveIntensity: 0.4,
              metalness: 0.85,
              roughness: 0.2,
            }),
          );
          const ang = (b / 8) * Math.PI * 2;
          blade.position.set(stageX, Math.cos(ang) * 5.2, Math.sin(ang) * 5.2);
          blade.rotation.x = ang;
          blade.rotation.y = 0.25;
          turbineRotor.add(blade);
        }
      }
      body.add(turbineRotor);
    } else if (assetId === 'WELD-01') {
      // 6-Axis Laser Hybrid Welding/Milling Robotic Cell
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 10.5, 9, 20), metal);
      ped.position.set(-8, 9.5, 0);
      body.add(ped);

      weldTurret = new THREE.Group();
      weldTurret.position.set(-8, 14.5, 0);
      const waist = new THREE.Mesh(new THREE.CylinderGeometry(6, 7, 8, 18), metalLight);
      weldTurret.add(waist);

      const lowerArm = new THREE.Mesh(new THREE.BoxGeometry(5, 22, 5.5), metalLight);
      lowerArm.position.set(3, 12, 0);
      lowerArm.rotation.z = -0.32;
      weldTurret.add(lowerArm);

      weldArm = new THREE.Group();
      weldArm.position.set(8, 22, 0);
      const upperArm = new THREE.Mesh(new THREE.BoxGeometry(20, 4.2, 4.2), metalLight);
      upperArm.position.set(9, 0, 0);
      weldArm.add(upperArm);

      const laserHead = new THREE.Mesh(new THREE.ConeGeometry(2.6, 8, 12), metal);
      laserHead.rotation.x = Math.PI;
      laserHead.position.set(18, -5, 0);
      weldArm.add(laserHead);

      weldSpark = new THREE.Mesh(
        new THREE.SphereGeometry(2.1, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0x7fd3ec }),
      );
      weldSpark.position.set(18, -10.5, 0);
      weldArm.add(weldSpark);

      weldTurret.add(weldArm);
      body.add(weldTurret);

      const workTable = new THREE.Mesh(new THREE.BoxGeometry(20, 7, 22), metal);
      workTable.position.set(12, 8.5, 0);
      body.add(workTable);

      const cellEnclosure = new THREE.Mesh(new THREE.BoxGeometry(52, 34, 38), casing);
      cellEnclosure.position.set(0, 21.5, 0);
      body.add(cellEnclosure);
    } else if (assetId === 'FURN-01') {
      // Vacuum Heat-Treatment Furnace
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 38, 28), metal);
      drum.rotation.z = Math.PI / 2;
      drum.position.set(0, 21, 0);
      drum.castShadow = true;
      body.add(drum);

      for (const x of [-19.5, 19.5]) {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(15.2, 15.2, 3, 28), metalLight);
        cap.rotation.z = Math.PI / 2;
        cap.position.set(x, 21, 0);
        body.add(cap);
      }

      furnaceCore = new THREE.MeshStandardMaterial({
        color: 0xff8a3c,
        emissive: 0xff7020,
        emissiveIntensity: 1.15,
        roughness: 0.35,
      });
      const viewport = new THREE.Mesh(new THREE.BoxGeometry(16, 8, 29.2), furnaceCore);
      viewport.position.set(0, 21, 0);
      body.add(viewport);

      const manifold = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 20, 16), metalLight);
      manifold.position.set(-14, 33, -10);
      body.add(manifold);
    } else {
      // AGV-01 Autonomous Smart Feeder
      plinth.scale.set(0.68, 0.7, 0.72);
      const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(32, 8, 22), metalLight);
      bodyMesh.position.set(0, 8.5, 0);
      bodyMesh.castShadow = true;
      body.add(bodyMesh);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(24, 4, 18), metal);
      deck.position.set(0, 14.5, 0);
      body.add(deck);

      const cargo = new THREE.Mesh(new THREE.BoxGeometry(16, 9, 13), casing);
      cargo.position.set(0, 21, 0);
      body.add(cargo);

      agvLidar = new THREE.Mesh(
        new THREE.CylinderGeometry(3.2, 3.6, 4.2, 16),
        new THREE.MeshStandardMaterial({
          color: 0x49bbdd,
          emissive: 0x49bbdd,
          emissiveIntensity: 0.9,
        }),
      );
      agvLidar.position.set(12, 14.5, 0);
      body.add(agvLidar);
    }

    const pin = stage.addPin(
      `<b class="pin-dot"></b><span class="pin-id">${escapeHtml(assetId)}</span><span class="pin-meta">...</span>`,
      new THREE.Vector3(basePos.x, 78, basePos.z),
      'pin-machine',
      'physical',
    );

    return {
      assetId,
      root,
      pickTarget,
      haloMat,
      beaconMat,
      carbonRing,
      carbonBeam,
      mitigatedRing,
      pin,
      basePos,
      risk: 'HEALTHY',
      status: 'RUNNING',
      hit: false,
      spindle,
      gantryBridge,
      pressRam,
      pressFlywheel,
      turbineRotor,
      weldTurret,
      weldArm,
      weldSpark,
      furnaceCore,
      agvLidar,
    };
  }

  for (const id of Object.keys(ASSET_WORLD_POS)) {
    rigs.set(id, buildMachineRig(id));
  }

  // ── 5. Mount Native Reusable 4-Layer VKG Engine (`vkgLayers.ts`) ───────────
  const engine: VkgLayerEngine = createVkgLayerEngine(
    stage,
    buildFactoryVkgConfig(semanticVersion, currentMode, currentView, currentLocale),
    {
      onPhase: (phase) => callbacks.onPhase?.(phase),
      onInfo: (target) => {
        lastInfoEventAt = performance.now();
        callbacks.onInfo?.(target);
      },
      onMixChange: (mix) => {
        const scaleY = 1 - (1 - VKG_FLAT_SCALE) * mix; // 1.0 → 0.3
        for (const rig of rigs.values()) {
          rig.root.scale.y = scaleY;
        }
        rackGroup.scale.y = scaleY;
        techBayGroup.scale.y = scaleY;
        rerouteArcGroup.scale.y = scaleY;
      },
    },
  );

  // ── 6. Theme Synchronization (PALETTE + Physical Materials) ────────────────
  function applyTheme(theme: ThemeMode) {
    currentMode = toVkgMode(theme);
    const p = PALETTE[currentMode];
    const f = FLOOR_SCHEMES[currentMode];
    const sig = SIGNAL_COLORS[currentMode];

    scene.background = new THREE.Color(p.background);
    stage.fog.color.setHex(p.background);
    stage.hemi.color.setHex(p.hemiSky);
    stage.hemi.groundColor.setHex(p.hemiGround);
    stage.hemi.intensity = f.hemiIntensity;
    stage.sun.color.setHex(p.sun);
    stage.sun.intensity = f.sunIntensity;
    stage.renderer.toneMappingExposure = p.exposure;
    stage.bloom.strength = f.bloomStrength;
    stage.bloom.threshold = f.bloomThreshold;

    groundMat.color.setHex(f.ground);
    rebuildFloorGrid(currentMode);
    metalMats.forEach((m) => m.color.setHex(f.metal));
    metalLightMats.forEach((m) => m.color.setHex(f.metalLight));
    casingMats.forEach((m) => {
      m.color.setHex(f.casing);
      m.opacity = f.casingOpacity;
    });
    padMats.forEach((m) => m.color.setHex(f.pad));
    conveyorMats.forEach((m) => m.color.setHex(f.conveyor));

    padOutlines.forEach(({ tone, line }) => {
      line.material.color.setHex(tone === 'healthy' ? sig.healthyHex : sig.warningHex);
      line.material.opacity = currentMode === 'day' ? 0.78 : 0.7;
    });
    beltGlows.forEach(({ tone, line }) => {
      line.material.color.setHex(tone === 'healthy' ? sig.healthyHex : sig.warningHex);
      line.material.opacity = currentMode === 'day' ? 0.72 : 0.62;
    });
    agvTrackLine.material.color.setHex(sig.healthyHex);
    agvTrackLine.material.opacity = currentMode === 'day' ? 0.68 : 0.55;
    lineCarbonRings.forEach((r) => {
      (r.material as THREE.MeshBasicMaterial).color.copy(sig.carbon);
    });
    rigs.forEach((rig) => {
      const col = riskColor(rig.risk, rig.status, currentMode);
      rig.haloMat.color.copy(col);
      rig.beaconMat.color.copy(col);
      rig.beaconMat.emissive.copy(col);
      rig.beaconMat.emissiveIntensity = currentMode === 'day' ? 0.5 : 1.3;
      (rig.mitigatedRing.material as THREE.MeshBasicMaterial).color.copy(sig.mitigated);
      (rig.carbonRing.material as THREE.MeshBasicMaterial).color.copy(sig.carbon);
      (rig.carbonBeam.material as THREE.MeshBasicMaterial).color.copy(sig.carbon);
    });
    for (const part of latestParts) {
      const mat = partBinMeshes.get(part.part_sku);
      if (!mat) continue;
      const avail = part.stock_qty - part.reserved_qty;
      const col = avail <= 0 ? sig.critical : part.reserved_qty > 0 ? sig.warning : sig.healthy;
      mat.color.copy(col);
      mat.emissive.copy(col);
      mat.emissiveIntensity = currentMode === 'day' ? 0.25 : 0.6;
    }

    rebuildRerouteArc();
    engine.setMode(currentMode);
  }

  // ── 7. Data Sync (Assets, Reroute Arc, AS/RS Inventory Bins, Selection) ────
  function rebuildRerouteArc() {
    stage.disposeGroup(rerouteArcGroup);
    rerouteArcGroup.scale.y = 1 - (1 - VKG_FLAT_SCALE) * stage.mix;
    for (const order of latestOrders) {
      if (order.order_id === 'ORD-2026-8801' && order.assigned_asset_id !== 'CNC-02') {
        const from = ASSET_WORLD_POS['CNC-02'];
        const to = ASSET_WORLD_POS[order.assigned_asset_id];
        if (!from || !to) continue;
        const fromPos = new THREE.Vector3(from.x, 56, from.z);
        const toPos = new THREE.Vector3(to.x, 56, to.z);
        const mid = fromPos.clone().add(toPos).multiplyScalar(0.5);
        mid.y = 128;
        const curve = new THREE.QuadraticBezierCurve3(fromPos, mid, toPos);
        const arcLine = stage.makeLine(
          curve.getPoints(32),
          SIGNAL_COLORS[currentMode].mitigatedHex,
          3.0,
          0.92,
          true,
        );
        rerouteArcGroup.add(arcLine);
      }
    }
  }

  function updatePinContent(rig: MachineRig, asset: FactoryAsset) {
    const isMitigated =
      asset.status === 'MAINTENANCE_SCHEDULED' || asset.risk_level === 'MITIGATED';
    const hasReroutedOrder = latestOrders.some(
      (o) => o.assigned_asset_id === asset.asset_id && o.status === 'REROUTED_ACTIVE',
    );

    const cls = ['geo-pin', 'pin-machine'];
    if (isMitigated) cls.push('pin-mitigated');
    else if (asset.risk_level === 'CRITICAL') cls.push('pin-critical');
    else if (asset.risk_level === 'WARNING') cls.push('pin-warning');
    else if (hasReroutedOrder) cls.push('pin-mitigated');
    if (rig.hit) cls.push('pin-hit');
    if (selectedTargetId === asset.asset_id) cls.push('pin-selected');

    rig.pin.element.className = cls.join(' ');
    const rulTxt = `${Number(asset.rul_hours).toFixed(1)}h`;
    const vibTxt = `${Number(asset.spindle_vib_rms_mms).toFixed(1)}mm/s`;
    const cm = semanticVersion === 'v1.1' ? latestCarbonMeters.get(asset.asset_id) : undefined;
    const carbonSuffix = cm ? ` · ${Number(cm.live_power_kw).toFixed(0)}kW` : '';
    const statusTag = isMitigated
      ? currentLocale === 'en'
        ? 'Maint. Scheduled'
        : '已排维护'
      : asset.risk_level === 'CRITICAL'
        ? currentLocale === 'en'
          ? 'Critical'
          : '高危'
        : hasReroutedOrder
          ? currentLocale === 'en'
            ? 'Rerouted'
            : '承接转产'
          : asset.backup_capable
            ? currentLocale === 'en'
              ? 'L2 Backup'
              : 'L2备用'
            : '';

    rig.pin.element.innerHTML =
      `<b class="pin-dot"></b>` +
      `<span class="pin-id">${escapeHtml(asset.asset_id)}</span>` +
      `<span class="pin-meta">RUL ${escapeHtml(rulTxt)} · ${escapeHtml(vibTxt)}${escapeHtml(carbonSuffix)}</span>` +
      (statusTag ? `<em class="pin-status-badge">${escapeHtml(statusTag)}</em>` : '');
  }

  function refreshSelectionChain() {
    if (!selectedTargetId) {
      engine.select(null);
      return;
    }
    const rig = rigs.get(selectedTargetId);
    const livePos = rig
      ? { x: rig.root.position.x, z: rig.root.position.z }
      : undefined;
    const chain = buildSelectionChain(
      selectedTargetId,
      latestAssets,
      latestOrders,
      latestParts,
      semanticVersion,
      livePos,
      currentLocale,
    );
    engine.select(chain);
  }

  function syncData(
    assets: FactoryAsset[],
    orders: ProductionOrder[],
    parts: SparePart[],
    hitAssets: string[],
    carbonMeters?: CarbonMeter[],
  ) {
    latestAssets = assets;
    latestOrders = orders;
    latestParts = parts;
    latestHitAssets = new Set(hitAssets);
    if (carbonMeters) {
      latestCarbonMeters = new Map(carbonMeters.map((m) => [m.asset_id, m]));
    }

    for (const asset of assets) {
      const rig = rigs.get(asset.asset_id);
      if (!rig) continue;
      rig.risk = asset.risk_level;
      rig.status = asset.status;
      rig.hit = latestHitAssets.has(asset.asset_id);

      const isMit = asset.status === 'MAINTENANCE_SCHEDULED' || asset.risk_level === 'MITIGATED';
      const col = riskColor(asset.risk_level, asset.status, currentMode);
      rig.haloMat.color.copy(col);
      rig.beaconMat.color.copy(col);
      rig.beaconMat.emissive.copy(col);
      (rig.mitigatedRing.material as THREE.MeshBasicMaterial).opacity = isMit ? 0.78 : 0;
      updatePinContent(rig, asset);
    }

    const sig = SIGNAL_COLORS[currentMode];
    for (const part of parts) {
      const mat = partBinMeshes.get(part.part_sku);
      if (!mat) continue;
      const avail = part.stock_qty - part.reserved_qty;
      const col = avail <= 0 ? sig.critical : part.reserved_qty > 0 ? sig.warning : sig.healthy;
      mat.color.copy(col);
      mat.emissive.copy(col);
    }

    rebuildRerouteArc();
    refreshSelectionChain();
  }

  // ── 8. Camera Poses & Interaction ──────────────────────────────────────────
  function getPhysicalHomePose(): VkgCameraPose {
    const availW = Math.max(1, container.clientWidth - currentInsets.left - currentInsets.right);
    const availH = Math.max(1, container.clientHeight - currentInsets.top - currentInsets.bottom);
    const scale =
      container.clientWidth > 0 && container.clientHeight > 0
        ? THREE.MathUtils.clamp(1.4 / (availW / availH), 1, 2.2)
        : stage.framingScale(1.4, 2.2);
    const shiftX = currentInsets.right > 160 ? 115 : 10;
    return {
      position: new THREE.Vector3((-155 + shiftX) * scale, 560 * scale, 960 * scale),
      target: new THREE.Vector3(shiftX, 26, 18),
    };
  }

  function resetView() {
    if (currentView === 'layers') {
      const pose = engine.getLayersCameraPose();
      stage.flyToPose(pose.position, pose.target, 1150);
    } else {
      const pose = getPhysicalHomePose();
      stage.flyToPose(pose.position, pose.target, 1150);
    }
  }

  function selectAsset(assetId: string | null, fly = true) {
    selectedTargetId = assetId;
    for (const asset of latestAssets) {
      const rig = rigs.get(asset.asset_id);
      if (rig) updatePinContent(rig, asset);
    }
    refreshSelectionChain();

    if (assetId && fly && currentView === 'physical') {
      if (assetId === WAREHOUSE_ASSET_ID) {
        const focus = new THREE.Vector3(WAREHOUSE_WORLD_POS.x, 36, WAREHOUSE_WORLD_POS.z);
        stage.flyToPose(focus.clone().add(new THREE.Vector3(-180, 220, 340)), focus, 950);
      } else {
        const rig = rigs.get(assetId);
        if (rig) {
          const focus = rig.root.position.clone().add(new THREE.Vector3(0, 36, 0));
          const camPos = focus.clone().add(new THREE.Vector3(-75, 195, 320));
          stage.flyToPose(camPos, focus, 950);
        }
      }
    }
  }

  const offClick = stage.onClick((event) => {
    // If the VKG engine just handled a click on a schema pillar or ontology class, defer to it
    if (performance.now() - lastInfoEventAt < 60) return;
    const hit = stage.pick(event, pickables);
    if (!hit) return;
    const assetId = hit.object.userData.assetId as string | undefined;
    if (!assetId) return;
    selectAsset(assetId, true);
    if (assetId === WAREHOUSE_ASSET_ID) {
      callbacks.onSelectWarehouse?.();
    } else {
      callbacks.onSelectAsset(assetId);
    }
  });

  let cursorOwned = false;
  const offHover = stage.onHover((event) => {
    const hit = stage.pick(event, pickables);
    if (hit) {
      stage.canvas.style.cursor = 'pointer';
      cursorOwned = true;
    } else if (cursorOwned) {
      stage.canvas.style.cursor = '';
      cursorOwned = false;
    }
  });

  // ── 9. Per-Frame Physical Machine Animation Loop ───────────────────────────
  let agvT = 0;
  let carbonAlpha = 0;

  const offFrame = stage.onFrame((now, dt) => {
    const t = now * 0.001;
    const mix = stage.mix;
    const floorCarbonFade = 1 - 0.45 * mix;

    // Smooth ESG Carbon Ring alpha when v1.1 active
    const targetCarbon = semanticVersion === 'v1.1' ? 1 : 0;
    carbonAlpha += (targetCarbon - carbonAlpha) * damp(4.0, dt);
    for (const lr of lineCarbonRings) {
      (lr.material as THREE.MeshBasicMaterial).opacity =
        carbonAlpha * floorCarbonFade * (0.35 + 0.2 * Math.sin(t * 2.0));
    }

    // Patrol AGV-01 along central illuminated guide corridor
    if (!stage.reduced) {
      agvT = (agvT + dt * 0.028) % 1;
    }
    const agvRig = rigs.get('AGV-01');
    if (agvRig) {
      const p = agvCurve.getPointAt(agvT);
      const nextP = agvCurve.getPointAt((agvT + 0.01) % 1);
      agvRig.root.position.set(p.x, 0, p.z);
      agvRig.root.rotation.y = Math.atan2(nextP.x - p.x, nextP.z - p.z) - Math.PI / 2;
      agvRig.pin.anchor.set(p.x, 62, p.z);
    }

    for (const rig of rigs.values()) {
      const isCrit = rig.risk === 'CRITICAL' && rig.status !== 'MAINTENANCE_SCHEDULED';
      const isMit = rig.status === 'MAINTENANCE_SCHEDULED' || rig.risk === 'MITIGATED';
      const pulseSpeed = isCrit ? 6.5 : rig.risk === 'WARNING' ? 2.8 : 1.5;
      const pulse = 0.55 + 0.45 * Math.sin(t * pulseSpeed);

      rig.haloMat.opacity =
        (isCrit ? 0.55 + pulse * 0.45 : 0.35 + pulse * 0.35) * (rig.hit ? 1.15 : 1);
      rig.beaconMat.emissiveIntensity = isCrit ? 1.2 + pulse * 1.8 : 0.7 + pulse * 0.5;

      (rig.mitigatedRing.material as THREE.MeshBasicMaterial).opacity = isMit ? 0.78 : 0;
      if (isMit) rig.mitigatedRing.rotation.z = t * 1.4;

      (rig.carbonRing.material as THREE.MeshBasicMaterial).opacity =
        carbonAlpha * floorCarbonFade * (0.45 + 0.3 * Math.sin(t * 2.5 + rig.basePos.x * 0.015));
      (rig.carbonBeam.material as THREE.MeshBasicMaterial).opacity =
        carbonAlpha * (1 - 0.7 * mix) * (0.14 + 0.08 * Math.sin(t * 2.2));
      rig.carbonRing.rotation.z = t * 0.35;

      if (stage.reduced) continue;

      if (rig.spindle && rig.gantryBridge) {
        rig.spindle.rotation.y += dt * (isMit ? 0.6 : isCrit ? 22 : 11);
        rig.gantryBridge.position.x =
          Math.sin(t * 0.9) * 5.5 + (isCrit ? Math.sin(t * 42) * 0.9 : 0);
      }
      if (rig.pressRam && rig.pressFlywheel) {
        rig.pressFlywheel.rotation.x += dt * 4.2;
        rig.pressRam.position.y = 24 + Math.sin(t * 3.8) * 6.5;
      }
      if (rig.turbineRotor) {
        rig.turbineRotor.rotation.x += dt * 9.5;
      }
      if (rig.weldTurret && rig.weldArm && rig.weldSpark) {
        rig.weldTurret.rotation.y = Math.sin(t * 0.75) * 0.48;
        rig.weldArm.rotation.z = Math.sin(t * 1.5) * 0.14;
        const sparkScale = 0.7 + 0.6 * Math.abs(Math.sin(t * 18));
        rig.weldSpark.scale.setScalar(sparkScale);
      }
      if (rig.furnaceCore) {
        rig.furnaceCore.emissiveIntensity = 0.85 + 0.45 * Math.sin(t * 2.1);
      }
      if (rig.agvLidar) {
        rig.agvLidar.rotation.y += dt * 4.5;
      }
    }
  });

  // Initial pose & theme
  applyTheme(callbacks.initialTheme ?? 'light');
  const initPose = getPhysicalHomePose();
  camera.position.copy(initPose.position);
  controls.target.copy(initPose.target);

  return {
    setTheme: applyTheme,

    setLocale(nextLocale: Locale, livePatch) {
      if (nextLocale === currentLocale && !livePatch) return;
      currentLocale = nextLocale;
      for (const lp of linePins) {
        lp.pin.element.innerHTML = linePinHtml(lp.id);
      }
      rackPin.element.innerHTML = rackPinHtml();
      techBayPin.element.innerHTML = techBayPinHtml();
      for (const asset of latestAssets) {
        const rig = rigs.get(asset.asset_id);
        if (rig) updatePinContent(rig, asset);
      }

      const cfg = buildFactoryVkgConfig(semanticVersion, currentMode, currentView, currentLocale);
      const rig = selectedTargetId ? rigs.get(selectedTargetId) : undefined;
      const livePos = rig
        ? { x: rig.root.position.x, z: rig.root.position.z }
        : undefined;
      const chain = buildSelectionChain(
        selectedTargetId,
        latestAssets,
        latestOrders,
        latestParts,
        semanticVersion,
        livePos,
        currentLocale,
      );

      engine.refreshLabels({
        locale: currentLocale,
        layerLabels: cfg.layerLabels,
        sources: cfg.sources,
        classes: cfg.classes,
        entityLabels: livePatch?.overlayLabelMaps?.entityLabels,
        relationLabels: livePatch?.overlayLabelMaps?.relationLabels,
        selectionLabel: chain?.label,
        tourMarker: livePatch?.tourMarker,
      });
    },

    getView() {
      return currentView;
    },

    setView(next: VkgView, options?: VkgSetViewOptions) {
      const changed = next !== currentView;
      currentView = next;
      const shouldFly = options?.flyCamera !== false;
      if (next === 'layers') {
        engine.setView('layers', options ?? { flyCamera: true });
      } else {
        engine.setView('physical', { flyCamera: false });
        if (changed && shouldFly) {
          const pose = getPhysicalHomePose();
          stage.flyToPose(pose.position, pose.target, 1200);
        }
      }
    },

    setInsets(insets: Partial<VkgInsets>) {
      currentInsets = { ...currentInsets, ...insets };
      engine.setInsets(insets);
    },

    tour(step: VkgTourCameraStep | null) {
      engine.tour(step);
    },

    getPhysicalHomePose,

    setSemanticVersion(version: string) {
      if (version === semanticVersion) return;
      semanticVersion = version;
      const nextCfg = buildFactoryVkgConfig(
        semanticVersion,
        currentMode,
        currentView,
        currentLocale,
      );
      // Incremental config update preserves currentInsets & planes while animating new v1.1 pillars/classes
      engine.updateConfig({
        locale: nextCfg.locale,
        layerLabels: nextCfg.layerLabels,
        sources: nextCfg.sources,
        classes: nextCfg.classes,
        subclasses: nextCfg.subclasses,
      });
      if (stage.reduced) {
        carbonAlpha = semanticVersion === 'v1.1' ? 1 : 0;
      }
      for (const asset of latestAssets) {
        const rig = rigs.get(asset.asset_id);
        if (rig) updatePinContent(rig, asset);
      }
      refreshSelectionChain();
    },

    syncData,

    showQuery(overlay: VkgQueryOverlay | null, replay = true) {
      latestOverlay = overlay;
      engine.showQuery(overlay, { replay });
    },

    replayQuery() {
      if (latestOverlay) {
        engine.showQuery(latestOverlay, { replay: true });
      }
    },

    selectAsset,
    resetView,

    dispose() {
      offClick();
      offHover();
      offFrame();
      // Strict disposal order required by vkg-3d-layers: engine FIRST, then stage
      engine.dispose();
      beamTex.dispose();
      stage.dispose();
    },
  };
}
