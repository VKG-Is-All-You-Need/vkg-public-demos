/**
 * 3D Physical Industrial Data Center Clos Fabric + East-Bay AI RDMA GPU Array.
 * Built directly on the shared `vkg-3d-layers` Stage (`web/src/vkg/stage.ts`) and scaled
 * to the reference engineering coordinate system (X ∈ [-480, 480], Z ∈ [-340, 340],
 * halfW = 510, halfD = 370, rack heights 46–74) so the native `createVkgLayerEngine`
 * 4-layer VKG stack aligns seamlessly on top.
 */
import * as THREE from 'three';
import type { Locale } from 'vkg-i18n';
import { formatRdmaSliceName } from '../i18n/domain';
import type { OverviewData, SelectedEntity } from '../types';
import {
  getDeviceRackHeight,
  NETOPS_VKG_BOUNDS,
  RDMA_RACK_HEIGHT,
  toWorldXZ,
} from '../vkgAdapter';
import type { Stage } from 'vkg-3d-layers/stage';
import { damp, escapeHtml, rectOutline } from 'vkg-3d-layers/util';
import { PALETTE, VKG_FLAT_SCALE } from 'vkg-3d-layers/vkgLayers';
import type { VkgCameraPose, VkgMode } from 'vkg-3d-layers/vkgTypes';

export type ThemeMode = 'dark' | 'light';

export function themeToVkgMode(theme: ThemeMode): VkgMode {
  return theme === 'light' ? 'day' : 'night';
}

const PHYSICAL_ACCENT = {
  night: {
    floorSlab: 0x0d121a,
    floorEdge: 0x264458,
    chassis: 0x18222e,
    rdmaChassis: 0x1e1938,
    idleLink: 0x4b6a7a,
  },
  day: {
    floorSlab: 0xd4d9dc,
    floorEdge: 0x5c7c8c,
    chassis: 0x3b4856,
    rdmaChassis: 0x453b6e,
    idleLink: 0x678392,
  },
} as const;

const SIGNAL_COLORS: Record<
  VkgMode,
  {
    cyan: number;
    cyanBright: number;
    amber: number;
    danger: number;
    ok: number;
    muted: number;
    rdma: number;
    rdmaGlow: number;
  }
> = {
  night: {
    cyan: 0x49bbdd,
    cyanBright: 0x7fd3ec,
    amber: 0xe3bd73,
    danger: 0xf05a5b,
    ok: 0x3ec88f,
    muted: 0x5a6573,
    rdma: 0xa78bfa,
    rdmaGlow: 0x7dd3fc,
  },
  day: {
    cyan: 0x0e7490,
    cyanBright: 0x0284c7,
    amber: 0xb45309,
    danger: 0xc82333,
    ok: 0x15803d,
    muted: 0x64748b,
    rdma: 0x6d28d9,
    rdmaGlow: 0x7c3aed,
  },
};

type ZoneColorKey = 'cyan' | 'amber' | 'ok' | 'rdma';

interface PulseItem {
  mesh: THREE.Mesh;
  path: THREE.Vector3[];
  speed: number;
  phase: number;
}

interface RippleItem {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  phase: number;
}

export interface NetOpsSceneOptions {
  initialLocale?: Locale;
  initialMode?: VkgMode;
}

export interface NetOpsPhysicalScene {
  setMode(mode: VkgMode): void;
  setLocale(locale: Locale): void;
  applyMix(mix: number): void;
  setAutoRotate(enabled: boolean): void;
  updateData(overview: OverviewData, highlightIds?: Set<string>): void;
  getEntityById(id: string): SelectedEntity | null;
  getOverviewPose(): VkgCameraPose;
  focusOverview(): void;
  focusFaultLink(): void;
  focusRdmaBay(): void;
  selectById(id: string): SelectedEntity | null;
  dispose(): void;
}

function makeCurvedFiberPoints(
  a: THREE.Vector3,
  b: THREE.Vector3,
  lift: number,
  segments = 16,
): THREE.Vector3[] {
  const mid = a.clone().lerp(b, 0.5);
  mid.y += lift;
  const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
  return curve.getPoints(segments);
}

function samplePath(points: THREE.Vector3[], t: number, out: THREE.Vector3): THREE.Vector3 {
  const n = points.length - 1;
  const scaled = Math.max(0, Math.min(n - 0.0001, t * n));
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  return out.lerpVectors(points[idx], points[idx + 1], frac);
}

export function createNetOpsPhysicalScene(
  stage: Stage,
  onSelect: (entity: SelectedEntity | null) => void,
  options?: NetOpsSceneOptions,
): NetOpsPhysicalScene {
  let mode: VkgMode = options?.initialMode ?? 'night';
  let currentLocale: Locale = options?.initialLocale ?? 'zh';
  let currentOverview: OverviewData | null = null;
  let selectedId: string | null = null;
  let rdmaReveal = 0;

  const rootGroup = new THREE.Group();
  rootGroup.name = 'netops-physical-root';
  stage.scene.add(rootGroup);

  // Static floor plane + raised DC room slab + architectural zone frames
  const staticFloorGroup = new THREE.Group();
  // Everything with height (racks, fibers, RDMA cabinets) compresses smoothly via onMixChange(mix)
  const physicalContentGroup = new THREE.Group();
  const dynamicStructural = new THREE.Group();
  const rdmaGroup = new THREE.Group();
  physicalContentGroup.add(dynamicStructural, rdmaGroup);
  rootGroup.add(staticFloorGroup, physicalContentGroup);

  const groundMat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0.05 });
  const groundPlane = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200), groundMat);
  groundPlane.rotation.x = -Math.PI / 2;
  groundPlane.position.y = -3.2;
  groundPlane.receiveShadow = true;
  staticFloorGroup.add(groundPlane);

  const floorSlabMat = new THREE.MeshStandardMaterial({
    color: PHYSICAL_ACCENT[mode].floorSlab,
    roughness: 0.86,
    metalness: 0.14,
  });
  const floorSlab = new THREE.Mesh(
    new THREE.BoxGeometry(NETOPS_VKG_BOUNDS.halfW * 2, 3, NETOPS_VKG_BOUNDS.halfD * 2),
    floorSlabMat,
  );
  floorSlab.position.set(0, -1.6, 0);
  floorSlab.receiveShadow = true;
  staticFloorGroup.add(floorSlab);

  const slabBorder = stage.makeLine(
    rectOutline(NETOPS_VKG_BOUNDS.halfW, NETOPS_VKG_BOUNDS.halfD),
    PHYSICAL_ACCENT[mode].floorEdge,
    1.5,
    0.55,
    false,
  );
  slabBorder.position.y = 0.25;
  staticFloorGroup.add(slabBorder);

  let floorGrid: THREE.GridHelper | null = null;
  function rebuildFloorGrid(nextMode: VkgMode) {
    if (floorGrid) {
      staticFloorGroup.remove(floorGrid);
      floorGrid.geometry.dispose();
      const mat = floorGrid.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => m.dispose());
      } else {
        mat.dispose();
      }
      floorGrid = null;
    }
    const gridColor = PALETTE[nextMode].grid;
    const grid = new THREE.GridHelper(1100, 22, gridColor, gridColor);
    const gridMat = grid.material as THREE.LineBasicMaterial;
    gridMat.transparent = true;
    gridMat.opacity = nextMode === 'day' ? 0.52 : 0.35;
    grid.position.set(0, 0.15, 0);
    staticFloorGroup.add(grid);
    floorGrid = grid;
  }

  // Architectural DC Floor Zone Outlines aligned with transformed device coordinates
  const coreCenter = toWorldXZ(0, -92);
  const zoneACenter = toWorldXZ(-110, 78);
  const zoneBCenter = toWorldXZ(110, 78);
  const rdmaCenter = toWorldXZ(252, 24);
  const zoneFrames: Array<{
    x: number;
    z: number;
    hw: number;
    hd: number;
    colorKey: ZoneColorKey;
    label: { zh: string; en: string };
  }> = [
    {
      x: coreCenter.x,
      z: coreCenter.z,
      hw: 300,
      hd: 138,
      colorKey: 'cyan',
      label: {
        zh: '核心汇聚区 · 边界与 400G Spine',
        en: 'Core-Fabric · Border & 400G Spine',
      },
    },
    {
      x: zoneACenter.x,
      z: zoneACenter.z,
      hw: 185,
      hd: 150,
      colorKey: 'amber',
      label: {
        zh: 'Zone-A · 核心支付与推理区',
        en: 'Zone-A · Tier-1 Pay & LLM',
      },
    },
    {
      x: zoneBCenter.x,
      z: zoneBCenter.z,
      hw: 185,
      hd: 150,
      colorKey: 'ok',
      label: {
        zh: 'Zone-B · 5G UPF 与遥测区',
        en: 'Zone-B · 5G UPF & Telemetry',
      },
    },
    {
      x: rdmaCenter.x,
      z: rdmaCenter.z,
      hw: 66,
      hd: 218,
      colorKey: 'rdma',
      label: {
        zh: '智算专区 · RDMA RoCEv2 集群',
        en: 'AI-Fabric · RDMA RoCEv2 Bay',
      },
    },
  ];

  const zoneBorders = zoneFrames.map((zf) => {
    const border = stage.makeLine(
      rectOutline(zf.hw, zf.hd),
      SIGNAL_COLORS[mode][zf.colorKey],
      1.4,
      mode === 'day' ? 0.52 : 0.36,
      true,
    );
    border.position.set(zf.x, 0.4, zf.z);
    staticFloorGroup.add(border);
    return { key: zf.colorKey, line: border };
  });

  function rebuildZonePins() {
    stage.removePins('pin-zone');
    zoneFrames.forEach((zf) => {
      stage.addPin(
        `<span>${escapeHtml(zf.label[currentLocale])}</span>`,
        new THREE.Vector3(zf.x, 3, zf.z - zf.hd + 10),
        'pin-zone',
        'physical',
        true,
      );
    });
  }

  rebuildZonePins();

  // Dynamic interactive state arrays
  let pickables: THREE.Object3D[] = [];
  let entityMap = new Map<string, { entity: SelectedEntity; pos: THREE.Vector3 }>();
  let flowPulses: PulseItem[] = [];
  let faultRipples: RippleItem[] = [];

  const applyMode = (nextMode: VkgMode) => {
    mode = nextMode;
    const p = PALETTE[nextMode];
    const phys = PHYSICAL_ACCENT[nextMode];
    const sig = SIGNAL_COLORS[nextMode];
    stage.scene.background = new THREE.Color(p.background);
    stage.fog.color.set(p.background);
    groundMat.color.set(p.ground);
    floorSlabMat.color.set(phys.floorSlab);
    slabBorder.material.color.set(phys.floorEdge);
    rebuildFloorGrid(nextMode);
    zoneBorders.forEach(({ key, line }) => {
      line.material.color.setHex(sig[key]);
      line.material.opacity = nextMode === 'day' ? 0.52 : 0.36;
    });
    stage.hemi.color.set(p.hemiSky);
    stage.hemi.groundColor.set(p.hemiGround);
    stage.hemi.intensity = p.hemi;
    stage.sun.color.set(p.sun);
    stage.sun.intensity = p.sunIntensity;
    stage.renderer.toneMappingExposure = p.exposure;
    stage.bloom.strength = p.bloom * (nextMode === 'day' ? 0.45 : 0.72);
    if (currentOverview) {
      rebuildPhysicalAssets(currentOverview);
    }
  };

  // Physical camera presets matching the scaled 1020 × 740 data center room
  const getOverviewPose = () => {
    const scale = stage.framingScale(1.45, 1.85);
    return {
      position: new THREE.Vector3(-420 * scale, 470 * scale, 820 * scale),
      target: new THREE.Vector3(0, 26, 20),
    };
  };

  const focusOverview = () => {
    const { position, target } = getOverviewPose();
    stage.flyToPose(position, target, 1150);
  };

  const focusFaultLink = () => {
    const sp1 = toWorldXZ(-95, -52);
    const lf1 = toWorldXZ(-165, 36);
    const midX = (sp1.x + lf1.x) / 2;
    const midZ = (sp1.z + lf1.z) / 2;
    stage.flyToPose(
      new THREE.Vector3(midX - 240, 220, midZ + 320),
      new THREE.Vector3(midX, 28, midZ),
      1000,
    );
  };

  const focusRdmaBay = () => {
    const bay = toWorldXZ(252, 24);
    stage.flyToPose(
      new THREE.Vector3(bay.x - 310, 250, bay.z + 390),
      new THREE.Vector3(bay.x, 38, bay.z),
      1000,
    );
  };

  // Initialize starting camera pose
  const initPose = getOverviewPose();
  stage.camera.position.copy(initPose.position);
  stage.controls.target.copy(initPose.target);
  stage.controls.update();

  function makeChassisRack(
    role: 'SpineSwitch' | 'LeafSwitch' | 'ComputeNode' | 'BorderGateway',
    status: string,
    isSelected: boolean,
  ): { group: THREE.Group; hitMesh: THREE.Mesh; height: number } {
    const group = new THREE.Group();
    const phys = PHYSICAL_ACCENT[mode];
    const sig = SIGNAL_COLORS[mode];
    const dims =
      role === 'SpineSwitch'
        ? { w: 58, h: getDeviceRackHeight(role), d: 46 }
        : role === 'BorderGateway'
          ? { w: 70, h: getDeviceRackHeight(role), d: 38 }
          : role === 'LeafSwitch'
            ? { w: 50, h: getDeviceRackHeight(role), d: 42 }
            : { w: 54, h: getDeviceRackHeight(role), d: 46 };

    const accentHex =
      status === 'DEGRADED' || status === 'DOWN'
        ? sig.danger
        : status === 'ISOLATED'
          ? sig.muted
          : role === 'SpineSwitch'
            ? sig.cyan
            : role === 'BorderGateway'
              ? sig.amber
              : sig.ok;

    const bodyMat = new THREE.MeshStandardMaterial({
      color: phys.chassis,
      roughness: mode === 'day' ? 0.48 : 0.44,
      metalness: mode === 'day' ? 0.36 : 0.56,
      emissive: new THREE.Color(accentHex),
      emissiveIntensity:
        status === 'DEGRADED'
          ? mode === 'day'
            ? 0.24
            : 0.36
          : isSelected
            ? mode === 'day'
              ? 0.2
              : 0.3
            : mode === 'day'
              ? 0.04
              : 0.08,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(dims.w, dims.h, dims.d), bodyMat);
    body.position.y = dims.h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Top luminous status bezel
    const bezel = new THREE.Mesh(
      new THREE.BoxGeometry(dims.w + 1.4, 3.6, dims.d + 1.4),
      new THREE.MeshBasicMaterial({ color: accentHex }),
    );
    bezel.position.y = dims.h - 2.4;
    group.add(bezel);

    // Front optical port LED rows
    const stripCount = role === 'ComputeNode' ? 4 : 3;
    for (let i = 0; i < stripCount; i++) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(dims.w * 0.72, 2.2, 1.4),
        new THREE.MeshBasicMaterial({
          color: status === 'DEGRADED' ? sig.danger : sig.cyanBright,
        }),
      );
      strip.position.set(0, 12 + i * ((dims.h - 22) / stripCount), dims.d / 2 + 0.4);
      group.add(strip);
    }

    // Crimson fault ripple halo if degraded
    if (status === 'DEGRADED' || status === 'DOWN') {
      const ringMat = new THREE.MeshBasicMaterial({
        color: sig.danger,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(32, 38, 36), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 1.8;
      group.add(ring);
      faultRipples.push({ mesh: ring, phase: Math.random() });
    }

    return { group, hitMesh: body, height: dims.h };
  }

  let lastHighlightIds: Set<string> | undefined;

  function rebuildDynamicPins(overview: OverviewData) {
    stage.removePins('pin-dyn');

    overview.devices.forEach((dev) => {
      const isSel = selectedId === dev.device_id;
      const world = toWorldXZ(dev.x_pos, dev.z_pos);
      const height = getDeviceRackHeight(dev.device_role);
      const pinClass =
        dev.operational_status === 'DEGRADED'
          ? 'pin-dyn pin-fault'
          : isSel
            ? 'pin-dyn pin-selected'
            : 'pin-dyn';
      stage.addPin(
        `<b>${escapeHtml(dev.device_id)}</b>`,
        new THREE.Vector3(world.x, height + 10, world.z),
        pinClass,
        'physical',
        true,
      );
    });

    overview.links.forEach((lnk) => {
      const item = entityMap.get(lnk.link_id);
      if (!item) return;
      const mid = item.pos;
      const isFault = lnk.link_status === 'DEGRADED' || lnk.link_status === 'FAILED';
      const isIsolated = lnk.link_status === 'ISOLATED';
      const isPromotedBackup =
        !isFault &&
        !isIsolated &&
        lnk.link_id === 'LNK-SP2-LF1' &&
        lnk.traffic_role === 'PRIMARY' &&
        lnk.is_active_forwarding;

      if (isFault) {
        stage.addPin(
          `<span>⚠ ${escapeHtml(lnk.link_id)} · ${escapeHtml(String(lnk.optical_rx_dbm))} dBm</span>`,
          new THREE.Vector3(mid.x, mid.y + 18, mid.z),
          'pin-dyn pin-fault',
          'physical',
          true,
        );
      } else if (isPromotedBackup) {
        const suffix = currentLocale === 'en' ? 'Safe Takeover' : '安全承载';
        stage.addPin(
          `<span>✓ ${escapeHtml(lnk.link_id)} · ${escapeHtml(String(lnk.utilization_pct))}% ${suffix}</span>`,
          new THREE.Vector3(mid.x, mid.y + 18, mid.z),
          'pin-dyn pin-healthy',
          'physical',
          true,
        );
      } else if (isIsolated) {
        const suffix = currentLocale === 'en' ? 'Safely Isolated' : '已安全隔离';
        stage.addPin(
          `<span>⏸ ${escapeHtml(lnk.link_id)} · ${suffix}</span>`,
          new THREE.Vector3(mid.x, mid.y + 16, mid.z),
          'pin-dyn pin-isolated',
          'physical',
          true,
        );
      }
    });

    if (overview.rdma_semantic_active && overview.rdma_slices.length > 0) {
      overview.rdma_slices.forEach((sl) => {
        const world = toWorldXZ(sl.rack_x, sl.rack_z);
        stage.addPin(
          `<span>⚡ ${escapeHtml(sl.slice_id)} · ${escapeHtml(String(sl.gpu_count))}×H200</span>`,
          new THREE.Vector3(world.x, RDMA_RACK_HEIGHT + 12, world.z),
          'pin-dyn pin-rdma',
          'physical',
          true,
        );
      });
    }
  }

  function rebuildPhysicalAssets(overview: OverviewData, highlightIds?: Set<string>) {
    currentOverview = overview;
    if (highlightIds !== undefined) lastHighlightIds = highlightIds;
    const activeHighlights = highlightIds ?? lastHighlightIds;

    stage.disposeGroup(dynamicStructural);
    stage.disposeGroup(rdmaGroup);
    stage.removePins('pin-dyn');

    pickables = [];
    entityMap = new Map();
    flowPulses = [];
    faultRipples = [];

    const devPosMap = new Map<string, THREE.Vector3>();
    const phys = PHYSICAL_ACCENT[mode];
    const sig = SIGNAL_COLORS[mode];

    // 1. Clos Network Devices (Border Gateways, 400G Spines, Leafs, Compute Nodes)
    overview.devices.forEach((dev) => {
      const isSel = selectedId === dev.device_id;
      const world = toWorldXZ(dev.x_pos, dev.z_pos);
      const { group, hitMesh, height } = makeChassisRack(
        dev.device_role,
        dev.operational_status,
        isSel,
      );
      group.position.set(world.x, 0, world.z);
      dynamicStructural.add(group);

      const pos = new THREE.Vector3(world.x, height * 0.56, world.z);
      devPosMap.set(dev.device_id, pos);

      const entity: SelectedEntity = {
        kind: 'device',
        id: dev.device_id,
        label: `${dev.device_id} (${dev.device_role})`,
        layer: 'Structural',
        metricEntityId: dev.device_id,
        properties: {
          hostname: dev.hostname,
          role: dev.device_role,
          vendor_model: `${dev.vendor} ${dev.model}`,
          rack_id: dev.rack_id,
          zone: dev.zone,
          operational_status: dev.operational_status,
          admin_status: dev.admin_status,
        },
      };
      hitMesh.userData.entity = entity;
      pickables.push(hitMesh);
      entityMap.set(dev.device_id, {
        entity,
        pos: new THREE.Vector3(world.x, height, world.z),
      });
    });

    // 2. Curved 400G / 100G Optical Fiber Links + Flowing Packet Pulses
    overview.links.forEach((lnk) => {
      const src = devPosMap.get(lnk.src_device_id);
      const dst = devPosMap.get(lnk.dst_device_id);
      if (!src || !dst) return;

      const isFault = lnk.link_status === 'DEGRADED' || lnk.link_status === 'FAILED';
      const isIsolated = lnk.link_status === 'ISOLATED';
      const isHighlight = (activeHighlights?.has(lnk.link_id) ?? false) && !isFault && !isIsolated;
      const isHighLoad =
        !isFault &&
        !isIsolated &&
        ((lnk.traffic_role === 'BACKUP' && lnk.utilization_pct >= 55) || lnk.utilization_pct >= 75);
      const isPromotedBackup =
        !isFault &&
        !isIsolated &&
        lnk.link_id === 'LNK-SP2-LF1' &&
        lnk.traffic_role === 'PRIMARY' &&
        lnk.is_active_forwarding;

      const color = isFault
        ? sig.danger
        : isIsolated
          ? sig.muted
          : isPromotedBackup
            ? sig.ok
            : isHighlight
              ? sig.amber
              : isHighLoad
                ? sig.amber
                : lnk.is_active_forwarding
                  ? sig.cyan
                  : phys.idleLink;

      const width = isFault
        ? 4.4
        : isPromotedBackup
          ? 3.8
          : isHighlight
            ? 3.6
            : lnk.is_active_forwarding
              ? 2.9
              : 1.7;
      const opacity = isFault
        ? 0.98
        : isIsolated
          ? 0.38
          : isPromotedBackup
            ? 0.96
            : lnk.is_active_forwarding
              ? 0.92
              : 0.45;
      const dashed = isIsolated || (!lnk.is_active_forwarding && !isFault);
      const lift = lnk.redundancy_group.includes('ISL') ? 45 : lnk.capacity_gbps >= 400 ? 36 : 22;

      const pts = makeCurvedFiberPoints(src, dst, lift);
      const line = stage.makeLine(pts, color, width, opacity, dashed);
      dynamicStructural.add(line);

      const mid = pts[Math.floor(pts.length / 2)].clone();

      // Clickable midpoint optical transceiver orb
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(
          isFault ? 9 : isPromotedBackup ? 7.2 : lnk.is_active_forwarding ? 6 : 4.5,
          16,
          14,
        ),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: isIsolated ? 0.45 : 0.95,
        }),
      );
      orb.position.copy(mid);
      dynamicStructural.add(orb);

      const entity: SelectedEntity = {
        kind: 'link',
        id: lnk.link_id,
        label: lnk.link_name,
        layer: 'Structural',
        metricEntityId: lnk.link_id,
        properties: {
          link_id: lnk.link_id,
          path: `${lnk.src_device_id} -> ${lnk.dst_device_id}`,
          status: lnk.link_status,
          traffic_role: lnk.traffic_role,
          active_forwarding: lnk.is_active_forwarding ? 'YES' : 'STANDBY',
          utilization_pct: `${lnk.utilization_pct}%`,
          optical_rx_dbm: `${lnk.optical_rx_dbm} dBm`,
          packet_loss_pct: `${lnk.packet_loss_pct}%`,
          latency_ms: `${lnk.latency_ms} ms`,
          redundancy_group: lnk.redundancy_group,
        },
      };
      orb.userData.entity = entity;
      pickables.push(orb);
      entityMap.set(lnk.link_id, { entity, pos: mid.clone() });

      if (lnk.is_active_forwarding && !isIsolated) {
        const pulseCount = isFault ? 1 : isPromotedBackup ? 3 : 2;
        for (let k = 0; k < pulseCount; k++) {
          const pMesh = new THREE.Mesh(
            new THREE.SphereGeometry(isFault ? 6 : isPromotedBackup ? 4.8 : 4.2, 10, 10),
            new THREE.MeshBasicMaterial({
              color: isFault ? sig.danger : isPromotedBackup ? sig.ok : sig.cyanBright,
            }),
          );
          dynamicStructural.add(pMesh);
          flowPulses.push({
            mesh: pMesh,
            path: pts,
            speed: isFault ? 0.18 : 0.4 + lnk.utilization_pct / 160,
            phase: k / pulseCount + Math.random() * 0.2,
          });
        }
      }

      if (isFault) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(20, 26, 36),
          new THREE.MeshBasicMaterial({
            color: sig.danger,
            transparent: true,
            opacity: 0.9,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(mid.x, 4, mid.z);
        dynamicStructural.add(ring);
        faultRipples.push({ mesh: ring, phase: 0.25 });
      }
    });

    // 3. v1.1 AI Fabric RDMA RoCEv2 GPU Rack Array (East Bay — emerges when v1.1 is active!)
    if (overview.rdma_semantic_active && overview.rdma_slices.length > 0) {
      overview.rdma_slices.forEach((sl, idx) => {
        const world = toWorldXZ(sl.rack_x, sl.rack_z);
        const rackGrp = new THREE.Group();
        const body = new THREE.Mesh(
          new THREE.BoxGeometry(64, RDMA_RACK_HEIGHT, 50),
          new THREE.MeshStandardMaterial({
            color: phys.rdmaChassis,
            roughness: 0.34,
            metalness: mode === 'day' ? 0.42 : 0.68,
            emissive: new THREE.Color(sig.rdma),
            emissiveIntensity: mode === 'night' ? 0.38 : 0.14,
          }),
        );
        body.position.y = RDMA_RACK_HEIGHT / 2;
        body.castShadow = true;
        body.receiveShadow = true;
        rackGrp.add(body);

        // Glowing holographic vertical rails
        for (const sx of [-32.6, 32.6]) {
          const rail = new THREE.Mesh(
            new THREE.BoxGeometry(2.0, RDMA_RACK_HEIGHT - 4, 3.0),
            new THREE.MeshBasicMaterial({ color: sig.rdmaGlow }),
          );
          rail.position.set(sx, RDMA_RACK_HEIGHT / 2, 25.2);
          rackGrp.add(rail);
        }

        // Top violet crown
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(66, 4.0, 52),
          new THREE.MeshBasicMaterial({ color: sig.rdma }),
        );
        cap.position.y = RDMA_RACK_HEIGHT;
        rackGrp.add(cap);

        rackGrp.position.set(world.x, 0, world.z);
        rdmaGroup.add(rackGrp);

        // RoCEv2 optical fiber from Leaf switch to RDMA GPU rack
        const leafPos = devPosMap.get(sl.leaf_device_id);
        if (leafPos) {
          const dst = new THREE.Vector3(world.x - 30, 38, world.z);
          const pts = makeCurvedFiberPoints(leafPos, dst, 48);
          const rLine = stage.makeLine(pts, sig.rdma, 3.2, 0.92, false);
          rdmaGroup.add(rLine);

          const pulse = new THREE.Mesh(
            new THREE.SphereGeometry(5.0, 10, 10),
            new THREE.MeshBasicMaterial({ color: sig.rdmaGlow }),
          );
          rdmaGroup.add(pulse);
          flowPulses.push({ mesh: pulse, path: pts, speed: 0.5, phase: idx * 0.31 });
        }

        const entity: SelectedEntity = {
          kind: 'rdma',
          id: sl.slice_id,
          label: formatRdmaSliceName(sl, currentLocale),
          layer: 'Functional',
          metricEntityId: sl.uplink_link_id,
          properties: {
            slice_id: sl.slice_id,
            ontology_class: 'noria:RdmaGpuSlice (v1.1)',
            gpu_model: sl.gpu_cluster_model,
            gpu_count: `${sl.gpu_count} GPUs`,
            roce_version: sl.roce_version,
            attached_leaf: sl.leaf_device_id,
            uplink: sl.uplink_link_id,
            ecn_drop_pct: `${sl.current_ecn_drop_pct}% / <= ${sl.ecn_drop_threshold_pct}%`,
            pfc_pause_rate: sl.pfc_pause_rate,
            status: sl.slice_status,
          },
        };
        body.userData.entity = entity;
        pickables.push(body);
        entityMap.set(sl.slice_id, {
          entity,
          pos: new THREE.Vector3(world.x, RDMA_RACK_HEIGHT, world.z),
        });
      });
      if (stage.reduced) {
        rdmaReveal = 1;
        rdmaGroup.position.y = 0;
      } else {
        rdmaGroup.position.y = (1 - rdmaReveal) * -80;
      }
    } else {
      rdmaReveal = 0;
      rdmaGroup.position.y = 0;
    }

    rebuildDynamicPins(overview);
  }

  // Click & Hover interactions on physical assets
  const offClick = stage.onClick((event) => {
    const hit = stage.pick(event, pickables);
    if (!hit) {
      // Only clear selection on empty click in physical mode so clicks on VKG pillars/classes aren't cleared
      if (stage.mix < 0.5) {
        selectedId = null;
        onSelect(null);
      }
      return;
    }
    const entity = hit.object.userData.entity as SelectedEntity | undefined;
    if (!entity) return;
    selectedId = entity.id;
    onSelect(entity);

    // Only fly camera closely when in physical view; in layers view keep the full 4-layer stack framed
    if (stage.mix < 0.5) {
      const worldPos = new THREE.Vector3();
      hit.object.getWorldPosition(worldPos);
      stage.flyTo(worldPos, 320);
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

  // Per-frame physical animations (packet pulses, fault ripples, RDMA bay emergence)
  const pulsePos = new THREE.Vector3();
  const offFrame = stage.onFrame((now, dt) => {
    const sec = now * 0.001;

    if (!stage.reduced) {
      flowPulses.forEach((fp) => {
        const t = (sec * fp.speed + fp.phase) % 1;
        samplePath(fp.path, t, pulsePos);
        fp.mesh.position.copy(pulsePos);
      });

      faultRipples.forEach((fr) => {
        const t = (sec * 0.75 + fr.phase) % 1;
        const s = 1 + t * 2.1;
        fr.mesh.scale.set(s, s, 1);
        fr.mesh.material.opacity = (1 - t) * 0.85;
      });
    }

    if (currentOverview?.rdma_semantic_active) {
      rdmaReveal = stage.reduced ? 1 : rdmaReveal + (1 - rdmaReveal) * damp(3.5, dt);
      rdmaGroup.position.y = (1 - rdmaReveal) * -80;
    }
  });

  applyMode(mode);

  return {
    setMode: applyMode,
    setLocale(locale: Locale) {
      if (locale === currentLocale) return;
      currentLocale = locale;
      if (currentOverview) {
        for (const sl of currentOverview.rdma_slices) {
          const item = entityMap.get(sl.slice_id);
          if (item) {
            item.entity.label = formatRdmaSliceName(sl, currentLocale);
          }
        }
        rebuildDynamicPins(currentOverview);
      }
      rebuildZonePins();
    },
    applyMix(mix: number) {
      const scale = 1 - (1 - VKG_FLAT_SCALE) * mix;
      physicalContentGroup.scale.y = scale;
    },
    setAutoRotate(enabled: boolean) {
      stage.controls.autoRotate = enabled;
    },
    updateData(overview: OverviewData, highlightIds?: Set<string>) {
      rebuildPhysicalAssets(overview, highlightIds);
    },
    getEntityById(id: string): SelectedEntity | null {
      return entityMap.get(id)?.entity ?? null;
    },
    getOverviewPose,
    focusOverview,
    focusFaultLink,
    focusRdmaBay,
    selectById(id: string): SelectedEntity | null {
      const item = entityMap.get(id);
      if (!item) return null;
      selectedId = id;
      onSelect(item.entity);
      if (stage.mix < 0.5) {
        stage.flyTo(item.pos.clone(), 320);
      }
      return item.entity;
    },
    dispose() {
      offClick();
      offHover();
      offFrame();
      if (cursorOwned) {
        stage.canvas.style.cursor = '';
        cursorOwned = false;
      }
      stage.disposeGroup(dynamicStructural);
      stage.disposeGroup(rdmaGroup);
      stage.disposeGroup(staticFloorGroup);
      rootGroup.removeFromParent();
      stage.removePins('pin-dyn');
      stage.removePins('pin-zone');
    },
  };
}
