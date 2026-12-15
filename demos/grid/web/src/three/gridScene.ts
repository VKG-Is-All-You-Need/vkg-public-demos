/**
 * Three.js 3D Smart Distribution Grid Physical Sandbox (IEEE 33-Bus + pandapower AC Power Flow).
 *
 * 严格对齐原生 `vkg-3d-layers` 世界坐标尺度（X ∈ [-480, 480], Z ∈ [-340, 340],
 * halfW = 510, halfD = 370，建筑/母线高度 18–65），与挂载在同一 Stage 上的
 * `createVkgLayerEngine` 通过 `setLayerMix(mix)` 平滑联动压缩（1.0 → VKG_FLAT_SCALE）。
 */
import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import type { Stage } from 'vkg-3d-layers/stage';
import { escapeHtml, rectOutline } from 'vkg-3d-layers/util';
import { PALETTE, VKG_FLAT_SCALE } from 'vkg-3d-layers/vkgLayers';
import type { VkgCameraPose } from 'vkg-3d-layers/vkgTypes';
import type { Locale } from 'vkg-i18n';
import type { BusData, GridSnapshot, LineData, SelectedAsset, ThemeMode } from '../types';
import { formatCustomerName, formatLineName } from '../i18n/domain';
import {
  GRID_WORLD_BOUNDS,
  getBusLandmarkHeight,
  getV2GWorldPos,
  themeToVkgMode,
  toWorldPos,
} from '../vkgAdapter';

const SIGNAL_PALETTE = {
  night: {
    cyan: 0x49bbdd,
    cyanBright: 0x7fd3ec,
    amber: 0xe6c07b,
    red: 0xef5350,
    emerald: 0x34d399,
    muted: 0x55606b,
    gridMajor: 0x1e2c3a,
    gridMinor: 0x111922,
  },
  day: {
    cyan: 0x0e7490,
    cyanBright: 0x0284c7,
    amber: 0xb4690e,
    red: 0xc62828,
    emerald: 0x0f8a5f,
    muted: 0x64748b,
    gridMajor: 0x9aa6ab,
    gridMinor: 0xc2cbce,
  },
} as const;

const PHYSICAL_PALETTE = {
  night: {
    plinth: 0x131922,
    building: 0x1c2531,
    hospital: 0x263445,
    substation: 0x1e2b38,
    pillar: 0x24303c,
  },
  day: {
    plinth: 0xd9dfdf,
    building: 0xe6e4dc,
    hospital: 0xf4f7f9,
    substation: 0xcbd4da,
    pillar: 0x7a8996,
  },
} as const;

interface PulseDot {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  curve?: THREE.QuadraticBezierCurve3;
  t: number;
  speed: number;
  active: boolean;
}

interface BusVisual {
  busId: number;
  pillar: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>;
  ring: THREE.Mesh<THREE.TorusGeometry, THREE.MeshStandardMaterial>;
  beacon?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  buildingGroup?: THREE.Group;
  position: THREE.Vector3;
}

interface LineVisual {
  lineId: number;
  line: Line2;
  hitbox: THREE.Mesh;
  faultMarker?: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshStandardMaterial>;
  isTie: boolean;
  isClosed: boolean;
  status: string;
  loading: number;
}

export interface GridSceneOptions {
  shouldIgnoreClick?: (event: PointerEvent) => boolean;
  initialLocale?: Locale;
}

export interface GridSceneController {
  updateSnapshot(snapshot: GridSnapshot): void;
  setTheme(theme: ThemeMode): void;
  setLocale(locale: Locale): void;
  setLayerMix(mix: number): void;
  flashGuardrail(status: 'pass' | 'reject'): void;
  getPhysicalCameraPose(): VkgCameraPose;
  focusAsset(asset: SelectedAsset): void;
  dispose(): void;
}

export function createGridScene(
  stage: Stage,
  initialTheme: ThemeMode,
  onSelectAsset: (asset: SelectedAsset) => void,
  options?: GridSceneOptions,
): GridSceneController {
  const { scene } = stage;

  let currentTheme: ThemeMode = initialTheme;
  let currentLocale: Locale = options?.initialLocale ?? 'zh';
  let currentSnapshot: GridSnapshot | null = null;
  let guardrailFlash: { mode: 'pass' | 'reject'; until: number } | null = null;
  let cursorOwned = false;
  const getSig = () => SIGNAL_PALETTE[themeToVkgMode(currentTheme)];

  const pickables: THREE.Object3D[] = [];
  const busVisuals = new Map<number, BusVisual>();
  const lineVisuals = new Map<number, LineVisual>();
  const pulseDots: PulseDot[] = [];

  const pulseGeom = new THREE.SphereGeometry(3.2, 10, 10);
  stage.markShared(pulseGeom);

  const { halfW, halfD } = GRID_WORLD_BOUNDS;

  // ── 静态物理地面、工程网格与沙盘底座（严格对齐 halfW=510, halfD=370）──
  const groundMat = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0.04 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6800, 6800), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.6;
  ground.receiveShadow = true;
  scene.add(ground);

  let gridHelper: THREE.GridHelper | null = null;
  function rebuildGridHelper(mode: 'day' | 'night') {
    if (gridHelper) {
      scene.remove(gridHelper);
      gridHelper.geometry.dispose();
      const oldMats = Array.isArray(gridHelper.material)
        ? gridHelper.material
        : [gridHelper.material];
      oldMats.forEach((m) => m.dispose());
    }
    const sig = SIGNAL_PALETTE[mode];
    gridHelper = new THREE.GridHelper(2400, 48, sig.gridMajor, sig.gridMinor);
    gridHelper.position.y = 0.05;
    const gridMats = Array.isArray(gridHelper.material)
      ? gridHelper.material
      : [gridHelper.material];
    gridMats.forEach((m) => {
      m.transparent = true;
      m.opacity = mode === 'night' ? 0.42 : 0.58;
    });
    scene.add(gridHelper);
  }
  rebuildGridHelper(themeToVkgMode(initialTheme));

  const boardMat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.08 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 2.0, halfD * 2), boardMat);
  board.position.set(0, 1.0, 0);
  board.receiveShadow = true;
  scene.add(board);

  const boardOutline = stage.makeLine(rectOutline(halfW, halfD), getSig().cyan, 1.6, 0.45);
  boardOutline.position.set(0, 2.2, 0);
  scene.add(boardOutline);

  // 关键地标片区台座（与 BUS_METADATA 变换后世界坐标严格重合）
  const plinthMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.12 });
  const zoneRawSpecs = [
    { rawX: -340, rawZ: 0, w: 94, d: 92 },    // 城东 110kV 主变电站 (B00)
    { rawX: 30, rawZ: 0, w: 108, d: 86 },     // 市第一人民医院 (B08)
    { rawX: -40, rawZ: -135, w: 112, d: 76 }, // 区域智算数据中心 (B20)
    { rawX: -215, rawZ: 145, w: 112, d: 80 }, // 精密芯片制造园 (B23)
    { rawX: 90, rawZ: 175, w: 96, d: 74 },    // 滨江金融清算中心 (B29)
  ];
  for (const zp of zoneRawSpecs) {
    const pos = toWorldPos(zp.rawX, zp.rawZ);
    const p = new THREE.Mesh(new THREE.BoxGeometry(zp.w, 1.6, zp.d), plinthMat);
    p.position.set(pos.x, 2.8, pos.z);
    p.receiveShadow = true;
    scene.add(p);
  }

  // 所有垂直物理资产挂在根组下，随 VKG 分层展开按 1 - (1 - VKG_FLAT_SCALE) * mix 平滑压平
  const physicalAssetsRoot = new THREE.Group();
  physicalAssetsRoot.name = 'grid-physical-assets-root';
  scene.add(physicalAssetsRoot);

  const l1NetworkGroup = new THREE.Group();
  const l1LinesGroup = new THREE.Group();
  const l1V2GGroup = new THREE.Group();
  const l1PulsesGroup = new THREE.Group();
  const l1BuildingsGroup = new THREE.Group();
  physicalAssetsRoot.add(
    l1NetworkGroup,
    l1LinesGroup,
    l1V2GGroup,
    l1PulsesGroup,
    l1BuildingsGroup,
  );

  // ── 地标建筑体块（高度 20–64，与原生 VKG 尺度视觉协调）──
  function createLandmarkBuilding(
    bus: BusData,
  ): { group: THREE.Group; beacon?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> } | null {
    const mode = themeToVkgMode(currentTheme);
    const pal = PHYSICAL_PALETTE[mode];
    const sig = SIGNAL_PALETTE[mode];
    const pos = toWorldPos(bus.x_pos, bus.z_pos);
    const g = new THREE.Group();
    g.position.set(pos.x, 2.8, pos.z);

    if (bus.customer_type === 'substation') {
      const bodyMat = new THREE.MeshStandardMaterial({
        color: pal.substation,
        roughness: 0.48,
        metalness: 0.42,
      });
      const tank1 = new THREE.Mesh(new THREE.BoxGeometry(30, 26, 22), bodyMat);
      tank1.position.set(-16, 13, -18);
      tank1.castShadow = true;
      tank1.receiveShadow = true;
      const tank2 = new THREE.Mesh(new THREE.BoxGeometry(30, 26, 22), bodyMat);
      tank2.position.set(-16, 13, 18);
      tank2.castShadow = true;
      tank2.receiveShadow = true;

      const crownMat = new THREE.MeshStandardMaterial({
        color: sig.cyan,
        emissive: new THREE.Color(sig.cyan),
        emissiveIntensity: mode === 'night' ? 0.85 : 0.35,
        roughness: 0.2,
      });
      const crown = new THREE.Mesh(new THREE.BoxGeometry(10, 3.2, 60), crownMat);
      crown.position.set(-16, 35, 0);

      const bushMat = new THREE.MeshStandardMaterial({
        color: 0x9aa9b8,
        roughness: 0.3,
        metalness: 0.6,
      });
      for (const zOff of [-24, -13, 13, 24]) {
        const bMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.0, 12, 8), bushMat);
        bMesh.position.set(-16, 29, zOff);
        g.add(bMesh);
      }

      g.add(tank1, tank2, crown);
      [tank1, tank2, crown].forEach((m) => {
        m.userData = { assetKind: 'bus', busId: bus.bus_id };
        pickables.push(m);
      });
      return { group: g, beacon: crown };
    }

    if (bus.customer_type === 'hospital') {
      const hMat = new THREE.MeshStandardMaterial({
        color: pal.hospital,
        roughness: 0.55,
        metalness: 0.12,
      });
      const mainWing = new THREE.Mesh(new THREE.BoxGeometry(52, 44, 28), hMat);
      mainWing.position.set(0, 22, -26);
      mainWing.castShadow = true;
      mainWing.receiveShadow = true;
      const sideWing = new THREE.Mesh(new THREE.BoxGeometry(24, 32, 24), hMat);
      sideWing.position.set(28, 16, -26);
      sideWing.castShadow = true;

      const beaconMat = new THREE.MeshStandardMaterial({
        color: sig.cyanBright,
        emissive: new THREE.Color(sig.cyan),
        emissiveIntensity: mode === 'night' ? 1.1 : 0.4,
        roughness: 0.2,
      });
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(16, 2.8, 4.5), beaconMat);
      crossH.position.set(0, 46, -26);
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(4.5, 2.8, 16), beaconMat);
      crossV.position.set(0, 46, -26);

      g.add(mainWing, sideWing, crossH, crossV);
      [mainWing, sideWing, crossH, crossV].forEach((m) => {
        m.userData = { assetKind: 'bus', busId: bus.bus_id };
        pickables.push(m);
      });
      return { group: g, beacon: crossH };
    }

    if (bus.customer_type === 'datacenter') {
      const isFinance = bus.bus_id === 29;
      const dMat = new THREE.MeshStandardMaterial({
        color: pal.building,
        roughness: 0.45,
        metalness: 0.35,
      });
      const towerH = isFinance ? 62 : 36;
      const tower = new THREE.Mesh(
        isFinance ? new THREE.BoxGeometry(36, towerH, 32) : new THREE.BoxGeometry(58, towerH, 32),
        dMat,
      );
      tower.position.set(0, towerH / 2, isFinance ? 26 : -26);
      tower.castShadow = true;

      const stripMat = new THREE.MeshStandardMaterial({
        color: sig.cyan,
        emissive: new THREE.Color(sig.cyan),
        emissiveIntensity: mode === 'night' ? 1.0 : 0.38,
        roughness: 0.2,
      });
      const strip = new THREE.Mesh(
        isFinance ? new THREE.BoxGeometry(37.5, 3.0, 33.5) : new THREE.BoxGeometry(59.5, 3.2, 33.5),
        stripMat,
      );
      strip.position.set(0, isFinance ? 56 : 31, isFinance ? 26 : -26);

      g.add(tower, strip);
      [tower, strip].forEach((m) => {
        m.userData = { assetKind: 'bus', busId: bus.bus_id };
        pickables.push(m);
      });
      return { group: g, beacon: strip };
    }

    if (bus.customer_type === 'metro') {
      const mMat = new THREE.MeshStandardMaterial({
        color: pal.building,
        roughness: 0.5,
        metalness: 0.28,
      });
      const hall = new THREE.Mesh(new THREE.BoxGeometry(44, 24, 24), mMat);
      hall.position.set(0, 12, -24);
      hall.castShadow = true;
      const stripMat = new THREE.MeshStandardMaterial({
        color: sig.amber,
        emissive: new THREE.Color(sig.amber),
        emissiveIntensity: mode === 'night' ? 0.9 : 0.35,
      });
      const strip = new THREE.Mesh(new THREE.BoxGeometry(45.5, 2.6, 25.5), stripMat);
      strip.position.set(0, 25.5, -24);
      g.add(hall, strip);
      [hall, strip].forEach((m) => {
        m.userData = { assetKind: 'bus', busId: bus.bus_id };
        pickables.push(m);
      });
      return { group: g, beacon: strip };
    }

    if (bus.bus_id === 23) {
      const iMat = new THREE.MeshStandardMaterial({
        color: pal.building,
        roughness: 0.55,
        metalness: 0.25,
      });
      const fab1 = new THREE.Mesh(new THREE.BoxGeometry(54, 30, 30), iMat);
      fab1.position.set(-18, 15, 26);
      fab1.castShadow = true;
      const beaconMat = new THREE.MeshStandardMaterial({
        color: sig.cyan,
        emissive: new THREE.Color(sig.cyan),
        emissiveIntensity: mode === 'night' ? 0.85 : 0.35,
      });
      const roofBar = new THREE.Mesh(new THREE.BoxGeometry(50, 2.6, 5.5), beaconMat);
      roofBar.position.set(-18, 31.8, 26);
      g.add(fab1, roofBar);
      [fab1, roofBar].forEach((m) => {
        m.userData = { assetKind: 'bus', busId: bus.bus_id };
        pickables.push(m);
      });
      return { group: g, beacon: roofBar };
    }

    if ([3, 14, 19, 24, 30, 31].includes(bus.bus_id)) {
      const cMat = new THREE.MeshStandardMaterial({
        color: pal.building,
        roughness: 0.72,
        metalness: 0.1,
      });
      const h = bus.bus_id === 24 || bus.bus_id === 31 ? 20 : 25;
      const box = new THREE.Mesh(new THREE.BoxGeometry(28, h, 20), cMat);
      const zOff = pos.z >= 0 ? 22 : -22;
      box.position.set(0, h / 2, zOff);
      box.castShadow = true;
      box.userData = { assetKind: 'bus', busId: bus.bus_id };
      pickables.push(box);
      g.add(box);
      return { group: g };
    }

    return null;
  }

  function colorForBus(bus: BusData): number {
    const sig = getSig();
    if (!bus.is_energized || bus.voltage_status === 'UNDERVOLTAGE') return sig.red;
    if (bus.voltage_status === 'LOW_WARNING') return sig.amber;
    if (bus.load_tier === 1) return sig.emerald;
    return sig.cyan;
  }

  function colorForLine(line: LineData): {
    color: number;
    width: number;
    opacity: number;
    dashed: boolean;
  } {
    const sig = getSig();
    if (line.line_status === 'FAULT_TRIP') {
      return { color: sig.red, width: 3.6, opacity: 0.95, dashed: true };
    }
    if (!line.is_closed) {
      return {
        color: line.is_tie_switch ? sig.amber : sig.muted,
        width: 2.2,
        opacity: 0.72,
        dashed: true,
      };
    }
    if (line.loading_percent > 85) {
      return { color: sig.red, width: 4.5, opacity: 1.0, dashed: false };
    }
    if (line.is_tie_switch) {
      // 合环转供中的合规联络开关（负载 ≤ 85%）始终显示醒目绿色实线
      return { color: sig.emerald, width: 4.2, opacity: 1.0, dashed: false };
    }
    if (line.loading_percent >= 70) {
      return { color: sig.amber, width: 3.5, opacity: 0.95, dashed: false };
    }
    return { color: sig.cyan, width: 2.9, opacity: 0.92, dashed: false };
  }

  function buildInitialNetwork(snapshot: GridSnapshot) {
    stage.disposeGroup(l1NetworkGroup);
    stage.disposeGroup(l1BuildingsGroup);
    busVisuals.clear();
    for (let i = pickables.length - 1; i >= 0; i--) {
      if (pickables[i].userData?.assetKind === 'bus') pickables.splice(i, 1);
    }

    const pal = PHYSICAL_PALETTE[themeToVkgMode(currentTheme)];

    for (const bus of snapshot.buses) {
      const pos = toWorldPos(bus.x_pos, bus.z_pos);
      const h = bus.load_tier === 0 ? 26 : bus.load_tier === 1 ? 22 : 18;
      const r = bus.load_tier === 0 ? 10.5 : bus.load_tier === 1 ? 7.8 : 5.8;

      const pillarMat = new THREE.MeshStandardMaterial({
        color: pal.pillar,
        roughness: 0.45,
        metalness: 0.35,
      });
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.84, r, h, 14), pillarMat);
      pillar.position.set(pos.x, 2.0 + h / 2, pos.z);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      pillar.userData = { assetKind: 'bus', busId: bus.bus_id };
      l1NetworkGroup.add(pillar);
      pickables.push(pillar);

      const ringColor = colorForBus(bus);
      const ringMat = new THREE.MeshStandardMaterial({
        color: ringColor,
        emissive: new THREE.Color(ringColor),
        emissiveIntensity: 0.95,
        roughness: 0.2,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.14, 1.3, 8, 22), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(pos.x, 2.5 + h, pos.z);
      l1NetworkGroup.add(ring);

      const landmark = createLandmarkBuilding(bus);
      if (landmark) l1BuildingsGroup.add(landmark.group);

      busVisuals.set(bus.bus_id, {
        busId: bus.bus_id,
        pillar,
        ring,
        beacon: landmark?.beacon,
        buildingGroup: landmark?.group,
        position: new THREE.Vector3(pos.x, 2.5 + h, pos.z),
      });
    }
  }

  function rebuildLinesAndPulses(snapshot: GridSnapshot) {
    stage.disposeGroup(l1LinesGroup);
    stage.disposeGroup(l1PulsesGroup);
    lineVisuals.clear();
    pulseDots.length = 0;

    for (let i = pickables.length - 1; i >= 0; i--) {
      if (pickables[i].userData?.assetKind === 'line') pickables.splice(i, 1);
    }

    const busMap = new Map(snapshot.buses.map((b) => [b.bus_id, b]));

    for (const ln of snapshot.lines) {
      const fb = busMap.get(ln.from_bus_id);
      const tb = busMap.get(ln.to_bus_id);
      if (!fb || !tb) continue;

      const fPos = toWorldPos(fb.x_pos, fb.z_pos);
      const tPos = toWorldPos(tb.x_pos, tb.z_pos);
      const yBase = 12;
      const pA = new THREE.Vector3(fPos.x, yBase, fPos.z);
      const pB = new THREE.Vector3(tPos.x, yBase, tPos.z);

      const pts: THREE.Vector3[] = [];
      let tieCurve: THREE.QuadraticBezierCurve3 | undefined;
      if (ln.is_tie_switch) {
        const mid = pA.clone().lerp(pB, 0.5);
        mid.y = yBase + 26;
        tieCurve = new THREE.QuadraticBezierCurve3(pA, mid, pB);
        pts.push(...tieCurve.getPoints(18));
      } else {
        pts.push(pA, pB);
      }

      const style = colorForLine(ln);
      const line2 = stage.makeLine(pts, style.color, style.width, style.opacity, style.dashed);
      l1LinesGroup.add(line2);

      const dir = pB.clone().sub(pA);
      const len = Math.max(6, dir.length());
      const hitbox = new THREE.Mesh(
        new THREE.CylinderGeometry(4.5, 4.5, len, 6),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hitbox.position.copy(pA).lerp(pB, 0.5);
      hitbox.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      hitbox.userData = { assetKind: 'line', lineId: ln.line_id };
      l1LinesGroup.add(hitbox);
      pickables.push(hitbox);

      let faultMarker: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshStandardMaterial> | undefined;
      if (ln.line_status === 'FAULT_TRIP') {
        const sig = getSig();
        const fMat = new THREE.MeshStandardMaterial({
          color: sig.red,
          emissive: new THREE.Color(sig.red),
          emissiveIntensity: currentTheme === 'dark' ? 1.5 : 0.55,
          roughness: 0.2,
        });
        faultMarker = new THREE.Mesh(new THREE.OctahedronGeometry(10.5, 0), fMat);
        faultMarker.position.copy(pA).lerp(pB, 0.5);
        faultMarker.position.y = 30;
        faultMarker.userData = { assetKind: 'line', lineId: ln.line_id };
        l1LinesGroup.add(faultMarker);
        pickables.push(faultMarker);
      }

      if (ln.is_closed && ln.loading_percent > 0.5) {
        const dotMat = new THREE.MeshBasicMaterial({ color: style.color });
        const dot = new THREE.Mesh(pulseGeom, dotMat);
        dot.position.copy(pA);
        l1PulsesGroup.add(dot);
        pulseDots.push({
          mesh: dot,
          from: pA,
          to: pB,
          curve: tieCurve,
          t: (ln.line_id * 0.19) % 1,
          speed: 0.22 + (ln.loading_percent / 100) * 0.65,
          active: true,
        });
      }

      lineVisuals.set(ln.line_id, {
        lineId: ln.line_id,
        line: line2,
        hitbox,
        faultMarker,
        isTie: ln.is_tie_switch,
        isClosed: ln.is_closed,
        status: ln.line_status,
        loading: ln.loading_percent,
      });
    }
  }

  function rebuildV2GHubs(snapshot: GridSnapshot) {
    stage.disposeGroup(l1V2GGroup);
    for (let i = pickables.length - 1; i >= 0; i--) {
      if (pickables[i].userData?.assetKind === 'v2g') pickables.splice(i, 1);
    }

    if (!snapshot.v2g_hubs.length) return;
    const activeInVkg = snapshot.v2g_visible_in_vkg;
    const sig = getSig();

    for (const hub of snapshot.v2g_hubs) {
      const busPos = toWorldPos(hub.x_pos, hub.z_pos);
      const hubPos = getV2GWorldPos(hub);
      const lowSoc = hub.soc_percent < 20;
      const mainColor = !activeInVkg ? sig.muted : lowSoc ? sig.amber : sig.emerald;

      const hubGroup = new THREE.Group();
      hubGroup.position.set(hubPos.x, 2.6, hubPos.z);

      const bodyMat = new THREE.MeshStandardMaterial({
        color: mainColor,
        emissive: new THREE.Color(mainColor),
        emissiveIntensity: activeInVkg
          ? hub.current_discharge_mw > 0
            ? currentTheme === 'dark'
              ? 1.25
              : 0.45
            : currentTheme === 'dark'
              ? 0.6
              : 0.22
          : 0.14,
        roughness: 0.25,
        metalness: 0.35,
        transparent: !activeInVkg,
        opacity: activeInVkg ? 1.0 : 0.65,
      });
      const tower = new THREE.Mesh(new THREE.BoxGeometry(20, 28, 18), bodyMat);
      tower.position.y = 14;
      tower.castShadow = true;
      tower.userData = { assetKind: 'v2g', hubId: hub.hub_id };
      hubGroup.add(tower);
      pickables.push(tower);

      const canopyMat = new THREE.MeshStandardMaterial({
        color: currentTheme === 'dark' ? 0x0f2c3f : 0x1e3a4c,
        emissive: new THREE.Color(activeInVkg ? sig.emerald : sig.cyan),
        emissiveIntensity: activeInVkg ? (currentTheme === 'dark' ? 0.35 : 0.15) : 0.08,
        roughness: 0.2,
        metalness: 0.65,
      });
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(32, 2.0, 22), canopyMat);
      canopy.position.y = 31.5;
      canopy.rotation.z = 0.16;
      canopy.userData = { assetKind: 'v2g', hubId: hub.hub_id };
      hubGroup.add(canopy);
      pickables.push(canopy);

      const haloMat = new THREE.MeshStandardMaterial({
        color: mainColor,
        emissive: new THREE.Color(mainColor),
        emissiveIntensity: activeInVkg ? 1.0 : 0.2,
      });
      const halo = new THREE.Mesh(new THREE.TorusGeometry(16, 1.4, 8, 24), haloMat);
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 2.0;
      hubGroup.add(halo);

      l1V2GGroup.add(hubGroup);

      const tether = stage.makeLine(
        [new THREE.Vector3(hubPos.x, 12, hubPos.z), new THREE.Vector3(busPos.x, 12, busPos.z)],
        mainColor,
        hub.current_discharge_mw > 0 ? 4.0 : 2.4,
        activeInVkg ? 0.95 : 0.45,
        !activeInVkg || hub.current_discharge_mw <= 0,
      );
      l1V2GGroup.add(tether);
    }
  }

  function rebuildDynamicPins(snapshot: GridSnapshot) {
    stage.removePins('pin-dynamic');
    // 兜底清除可能残留的 DOM 动态引脚，杜绝旧状态标签叠加
    stage.pinLayer.querySelectorAll('.pin-dynamic').forEach((el) => el.remove());

    for (const bus of snapshot.buses) {
      if (bus.load_tier > 1) continue;
      const pos = toWorldPos(bus.x_pos, bus.z_pos);
      const isOutage = !bus.is_energized;
      const isUnderVolt = bus.is_energized && bus.voltage_status === 'UNDERVOLTAGE';
      const isWarn = bus.is_energized && bus.voltage_status === 'LOW_WARNING';
      const isEn = currentLocale === 'en';
      const vmText = isOutage
        ? isEn
          ? 'OUTAGE'
          : '失电 OUTAGE'
        : isUnderVolt
          ? `${isEn ? 'UNDERVOLT' : '欠压'} ${bus.vm_pu.toFixed(3)} pu`
          : isWarn
            ? `${isEn ? 'LOW' : '偏低'} ${bus.vm_pu.toFixed(3)} pu`
            : bus.load_tier === 1
              ? `${isEn ? 'NORMAL' : '正常供电'} ${bus.vm_pu.toFixed(3)} pu`
              : `${bus.vm_pu.toFixed(3)} pu`;
      const tag = bus.load_tier === 0 ? 'SUB' : `T1-B${String(bus.bus_id).padStart(2, '0')}`;
      const customerLabel = formatCustomerName(bus, currentLocale);
      const stateCls =
        isOutage || isUnderVolt
          ? 'pin-grid-alert'
          : isWarn
            ? 'pin-grid-warn'
            : bus.load_tier === 0
              ? 'pin-grid-station'
              : 'pin-grid-ok';
      const yAnchor = getBusLandmarkHeight(bus) + 12;
      stage.addPin(
        `<b>${escapeHtml(tag)}</b> <span>${escapeHtml(customerLabel)}</span> <code>${escapeHtml(vmText)}</code>`,
        new THREE.Vector3(pos.x, yAnchor, pos.z),
        `pin-dynamic ${stateCls} pin-bus-${bus.bus_id}`,
        'physical',
      );
    }

    const isEn = currentLocale === 'en';
    const busMap = new Map(snapshot.buses.map((b) => [b.bus_id, b]));
    for (const ln of snapshot.lines) {
      if (
        ln.line_status !== 'FAULT_TRIP' &&
        !(ln.is_tie_switch && (ln.is_closed || ln.line_id === 32 || ln.line_id === 35))
      ) {
        continue;
      }
      const fb = busMap.get(ln.from_bus_id);
      const tb = busMap.get(ln.to_bus_id);
      if (!fb || !tb) continue;
      const a = toWorldPos(fb.x_pos, fb.z_pos);
      const b = toWorldPos(tb.x_pos, tb.z_pos);
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      if (ln.line_status === 'FAULT_TRIP') {
        const lineName = formatLineName(ln, currentLocale);
        stage.addPin(
          `<b>⚡</b> <span>${escapeHtml(lineName)} ${isEn ? 'TRIP' : '跳闸'}</span>`,
          new THREE.Vector3(mx, 44, mz),
          `pin-dynamic pin-grid-alert pin-line-${ln.line_id}`,
          'physical',
        );
      } else if (ln.is_tie_switch) {
        const badge = ln.is_closed
          ? `${isEn ? 'Closed' : '已合环转供'} ${ln.loading_percent.toFixed(0)}%`
          : isEn
            ? 'Open Tie'
            : '常开联络';
        const cls = ln.is_closed
          ? `pin-dynamic pin-grid-v2g pin-tie-${ln.line_id}`
          : `pin-dynamic pin-grid-tie pin-tie-${ln.line_id}`;
        stage.addPin(
          `<b>TIE-${ln.line_id}</b> <span>${escapeHtml(badge)}</span>`,
          new THREE.Vector3(mx, 40, mz),
          cls,
          'physical',
        );
      }
    }

    for (const hub of snapshot.v2g_hubs) {
      const hubPos = getV2GWorldPos(hub);
      const statusTxt = snapshot.v2g_visible_in_vkg
        ? `SOC ${hub.soc_percent.toFixed(0)}%${hub.current_discharge_mw > 0 ? ` · +${hub.current_discharge_mw.toFixed(2)}MW` : ''}`
        : isEn
          ? 'DB Ready · Pending v1.1'
          : 'DB已接入·待演化v1.1';
      const cls = !snapshot.v2g_visible_in_vkg
        ? 'pin-dynamic pin-grid-tie'
        : hub.soc_percent < 20
          ? 'pin-dynamic pin-grid-warn'
          : 'pin-dynamic pin-grid-v2g';
      stage.addPin(
        `<b>V2G</b> <span>${escapeHtml(hub.hub_id)}</span> <code>${escapeHtml(statusTxt)}</code>`,
        new THREE.Vector3(hubPos.x, 42, hubPos.z),
        `${cls} pin-v2g-${hub.hub_id}`,
        'physical',
      );
    }
  }

  function updateBusColors(snapshot: GridSnapshot) {
    const sig = getSig();
    const isDark = currentTheme === 'dark';
    for (const bus of snapshot.buses) {
      const vis = busVisuals.get(bus.bus_id);
      if (!vis) continue;
      const col = colorForBus(bus);
      const isAlert = !bus.is_energized || bus.voltage_status === 'UNDERVOLTAGE';
      vis.ring.material.color.setHex(col);
      vis.ring.material.emissive.setHex(col);
      vis.ring.material.emissiveIntensity = isAlert ? (isDark ? 1.3 : 0.55) : isDark ? 0.95 : 0.35;
      if (vis.beacon) {
        const bCol = isAlert ? sig.red : col;
        vis.beacon.material.color.setHex(bCol);
        vis.beacon.material.emissive.setHex(bCol);
        vis.beacon.material.emissiveIntensity = isAlert ? (isDark ? 1.4 : 0.55) : isDark ? 1.0 : 0.35;
      }
    }
  }

  function applyTheme(theme: ThemeMode) {
    currentTheme = theme;
    const mode = themeToVkgMode(theme);
    const vkgPal = PALETTE[mode];
    const physPal = PHYSICAL_PALETTE[mode];

    scene.background = new THREE.Color(vkgPal.background);
    stage.fog.color.setHex(vkgPal.background);
    stage.hemi.color.setHex(vkgPal.hemiSky);
    stage.hemi.groundColor.setHex(vkgPal.hemiGround);
    stage.hemi.intensity = vkgPal.hemi;
    stage.sun.color.setHex(vkgPal.sun);
    stage.sun.intensity = vkgPal.sunIntensity;
    stage.renderer.toneMappingExposure = vkgPal.exposure;
    stage.bloom.strength = vkgPal.bloom;

    groundMat.color.setHex(vkgPal.ground);
    boardMat.color.setHex(physPal.plinth);
    plinthMat.color.setHex(physPal.plinth);
    rebuildGridHelper(mode);

    if (currentSnapshot) {
      buildInitialNetwork(currentSnapshot);
      updateBusColors(currentSnapshot);
      rebuildLinesAndPulses(currentSnapshot);
      rebuildV2GHubs(currentSnapshot);
    }
  }

  function getPhysicalCameraPose(): VkgCameraPose {
    const scale = stage.framingScale(1.4, 2.2);
    return {
      position: new THREE.Vector3(-45 * scale, 620 * scale, 820 * scale),
      target: new THREE.Vector3(0, 12, 10),
    };
  }

  // ── 拾取与悬停（与 VKG 引擎协同：分层视图点击源柱/类节点时不抢占）──
  const offHover = stage.onHover((event) => {
    if (stage.mix >= 0.5) {
      if (cursorOwned) {
        stage.canvas.style.cursor = '';
        cursorOwned = false;
      }
      return;
    }
    const hit = stage.pick(event, pickables);
    if (hit) {
      stage.canvas.style.cursor = 'pointer';
      cursorOwned = true;
    } else if (cursorOwned) {
      stage.canvas.style.cursor = '';
      cursorOwned = false;
    }
  });

  const offClick = stage.onClick((event) => {
    if (!currentSnapshot) return;
    if (options?.shouldIgnoreClick?.(event)) return;

    const hit = stage.pick(event, pickables);
    if (!hit) {
      if (stage.mix < 0.5) onSelectAsset(null);
      return;
    }

    const inPhysicalView = stage.mix < 0.5;
    const meta = hit.object.userData as {
      assetKind?: string;
      busId?: number;
      lineId?: number;
      hubId?: string;
    };

    if (meta.assetKind === 'bus' && meta.busId !== undefined) {
      const bus = currentSnapshot.buses.find((b) => b.bus_id === meta.busId);
      if (bus) {
        onSelectAsset({ kind: 'bus', data: bus });
        if (inPhysicalView) {
          const pos = toWorldPos(bus.x_pos, bus.z_pos);
          const target = new THREE.Vector3(pos.x, 22, pos.z);
          stage.flyToPose(target.clone().add(new THREE.Vector3(120, 175, 210)), target, 950);
        }
      }
    } else if (meta.assetKind === 'line' && meta.lineId !== undefined) {
      const ln = currentSnapshot.lines.find((l) => l.line_id === meta.lineId);
      if (ln) {
        onSelectAsset({ kind: 'line', data: ln });
        if (inPhysicalView) {
          const fb = currentSnapshot.buses.find((b) => b.bus_id === ln.from_bus_id);
          const tb = currentSnapshot.buses.find((b) => b.bus_id === ln.to_bus_id);
          if (fb && tb) {
            const a = toWorldPos(fb.x_pos, fb.z_pos);
            const b = toWorldPos(tb.x_pos, tb.z_pos);
            const mid = new THREE.Vector3((a.x + b.x) / 2, 16, (a.z + b.z) / 2);
            stage.flyToPose(mid.clone().add(new THREE.Vector3(105, 185, 220)), mid, 950);
          }
        }
      }
    } else if (meta.assetKind === 'v2g' && meta.hubId) {
      const hub = currentSnapshot.v2g_hubs.find((h) => h.hub_id === meta.hubId);
      if (hub) {
        onSelectAsset({ kind: 'v2g', data: hub });
        if (inPhysicalView) {
          const hubPos = getV2GWorldPos(hub);
          const target = new THREE.Vector3(hubPos.x, 20, hubPos.z);
          stage.flyToPose(target.clone().add(new THREE.Vector3(110, 155, 190)), target, 950);
        }
      }
    }
  });

  // ── 帧循环：仅负责物理潮流脉动、故障信标与 SHACL 护栏边框反馈 ──
  const offFrame = stage.onFrame((now, dt) => {
    const tSec = now * 0.001;
    const pulse = 0.5 + 0.5 * Math.sin(tSec * 5.2);

    for (const lv of lineVisuals.values()) {
      if (lv.faultMarker) {
        lv.faultMarker.rotation.y = tSec * 1.8;
        lv.faultMarker.position.y = 28 + Math.sin(tSec * 4.0) * 4.5;
        lv.faultMarker.material.emissiveIntensity = 0.8 + pulse * 1.4;
      }
      if (lv.status === 'OVERLOAD' || lv.status === 'FAULT_TRIP') {
        const lm = lv.line.material as LineMaterial;
        lm.opacity = 0.55 + pulse * 0.45;
      }
    }

    if (currentSnapshot) {
      for (const bus of currentSnapshot.buses) {
        if (!bus.is_energized || bus.voltage_status === 'UNDERVOLTAGE') {
          const vis = busVisuals.get(bus.bus_id);
          if (vis) {
            vis.ring.material.emissiveIntensity = 0.5 + pulse * 1.5;
            if (vis.beacon) vis.beacon.material.emissiveIntensity = 0.4 + pulse * 1.8;
          }
        }
      }
    }

    if (!stage.reduced) {
      for (const dot of pulseDots) {
        if (!dot.active) continue;
        dot.t = (dot.t + dt * dot.speed) % 1;
        if (dot.curve) {
          dot.curve.getPoint(dot.t, dot.mesh.position);
        } else {
          dot.mesh.position.lerpVectors(dot.from, dot.to, dot.t);
        }
      }
    }

    // SHACL 护栏执行反馈脉冲（沙盘边界高亮）
    const sig = getSig();
    const borderMat = boardOutline.material as LineMaterial;
    if (guardrailFlash && now < guardrailFlash.until) {
      borderMat.color.setHex(guardrailFlash.mode === 'reject' ? sig.red : sig.emerald);
      borderMat.opacity = 0.65 + pulse * 0.35;
      borderMat.linewidth = 3.0;
    } else {
      guardrailFlash = null;
      borderMat.color.setHex(sig.cyan);
      borderMat.opacity = currentTheme === 'dark' ? 0.45 : 0.62;
      borderMat.linewidth = 1.6;
    }
  });

  // 初始化主题与默认俯视构图
  applyTheme(initialTheme);
  const initPose = getPhysicalCameraPose();
  stage.camera.position.copy(initPose.position);
  stage.controls.target.copy(initPose.target);
  stage.controls.update();

  return {
    updateSnapshot(snapshot: GridSnapshot) {
      const firstBuild = currentSnapshot === null || busVisuals.size === 0;
      currentSnapshot = snapshot;
      if (firstBuild) buildInitialNetwork(snapshot);
      updateBusColors(snapshot);
      rebuildLinesAndPulses(snapshot);
      rebuildV2GHubs(snapshot);
      rebuildDynamicPins(snapshot);
    },
    setTheme(theme: ThemeMode) {
      applyTheme(theme);
    },
    setLocale(locale: Locale) {
      if (locale === currentLocale) return;
      currentLocale = locale;
      if (currentSnapshot) {
        rebuildDynamicPins(currentSnapshot);
      }
    },
    setLayerMix(mix: number) {
      const scale = 1 - (1 - VKG_FLAT_SCALE) * mix;
      physicalAssetsRoot.scale.y = scale;
    },
    flashGuardrail(status: 'pass' | 'reject') {
      guardrailFlash = { mode: status, until: performance.now() + 2600 };
    },
    getPhysicalCameraPose,
    focusAsset(asset: SelectedAsset) {
      if (!asset) return;
      if (asset.kind === 'bus') {
        const pos = toWorldPos(asset.data.x_pos, asset.data.z_pos);
        const target = new THREE.Vector3(pos.x, 22, pos.z);
        stage.flyToPose(target.clone().add(new THREE.Vector3(120, 175, 210)), target, 950);
      } else if (asset.kind === 'v2g') {
        const hubPos = getV2GWorldPos(asset.data);
        const target = new THREE.Vector3(hubPos.x, 20, hubPos.z);
        stage.flyToPose(target.clone().add(new THREE.Vector3(110, 155, 190)), target, 950);
      }
    },
    dispose() {
      offFrame();
      offClick();
      offHover();
      if (cursorOwned) {
        stage.canvas.style.cursor = '';
        cursorOwned = false;
      }
      stage.removePins('pin-dynamic');
      pulseGeom.dispose();
    },
  };
}
