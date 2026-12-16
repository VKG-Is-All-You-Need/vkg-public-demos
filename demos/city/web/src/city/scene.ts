import {layerMask,type SoloLayer} from './layerFocus';
import {sourceCatalog} from '../lib/city/sourceCatalog';
/**
 * Ported baseline from VKG-Is-All-You-Need (35eae67b) src/scripts/city/scene.ts
 * Interactive 3D scene for VKG × Urban Data Fusion (City view + 4-layer VKG view).
 */
import * as THREE from 'three';
import type { Line2 } from 'three/addons/lines/Line2.js';
import {
  ACCENT,
  AMBER,
  PALETTE,
  clamp01,
  createStage,
  damp,
  easeOut,
  escapeHtml,
  rectOutline,
  type Pin,
} from 'vkg-3d-layers';
import { MODEL_CATALOG } from '../render/modelCatalog';
import { loadCatalogModels } from '../render/glbLoader';
import { installCityEnvironment } from '../render/environment';
import { PickRegistry } from '../render/instancedBatch';
import type { RcaNode, RcaResult } from '../engine/cityRca';
import type { MapFocus } from '../engine/exploration';
import { parseEntityKey, type WikiSelection } from '../engine/cityWiki';
import type { ActionProposal, ActionExecutionResult } from '../engine/cityActions';
import { tr } from '../i18n/runtime';
import { term } from '../lib/geo/names';
import { CITY, GRID, city, type Building } from '../lib/geo/city';
import { pointInPolygon, rectCenter, seededRandom, type Point } from '../lib/geo/spatial';
import { shopById, shops, type Shop } from '../lib/city/commerce';
import { hasItinerary, itinerary, isRide, pedestriansAt, personAt, type Pedestrian } from '../lib/city/mobility';
import { dayRoutes, entrance, lane } from '../lib/city/itineraryRoute';
import { urbanPositions, lampSpots, brightnessAt, type UrbanSelection } from '../lib/city/urban';
import { platformOf } from '../lib/city/plans';
import { companies, companyById, events, personById, personas } from '../lib/city/people';
import { busLoad, presence } from '../lib/city/records';
import type { CityResult, FusionEntity, FusionRelation, Highlight } from '../lib/city/queries';
import {
  BUS_LOOP,
  edgeById,
  nodeById,
  previousStop,
  roads,
  signalState,
  type Axis,
  type SignalState,
} from '../lib/city/roads';
import { SOURCES, sourceById, type DataSource, type SourceId } from '../lib/city/sources';
import { ENV_SENSORS, STATION, readingAt, sensorById } from '../lib/city/sensors';
import { at, dayOf, hours, formatTime } from '../lib/city/time';
import { queuesAt, statesAt, tripsOf, vehicleFix, type VehicleState } from '../lib/city/traffic';
import { vehicles, vehicleById, type Vehicle } from '../lib/city/vehicles';
import { crosswalks } from '../lib/city/walk';
import { cloudAt, fogAt, observationAt, rainAt, stormAt, windAt } from '../lib/city/weather';
import type { OperationalSnapshotOverlay } from '../engine/cityQueriesPg';
import { BLOCK_HEIGHT, createWorld, heightOf, toWorld, type Mode } from './world';

export type { Mode } from './world';
export type View = 'city' | 'layers';

export type Selection = WikiSelection;

export interface SelectionInfo {
  selection: Selection;
  label: string;
  cls: string;
  sources: SourceId[];
}

export type FocusTarget = Selection | { type: 'persona'; id: string } | { type: 'point'; at: Point };

export type InfoTarget =
  | { type: 'source'; id: SourceId }
  | { type: 'layer'; id: LayerKey }
  | { type: 'class'; name: string };

export type LayerKey = 'data' | 'mapping' | 'graph' | 'ontology';

export interface CityTourStep {
  focus?: FocusTarget;
  layer?: LayerKey | 'overview';
  marker?: string;
}

export interface SceneCallbacks {
  onSelect(selection: Selection | null): void;
  onInfo(target: InfoTarget): void;
}

export interface SceneMetrics {
  rcaObjects: number;
  rcaPulses: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  modelsLoaded: boolean;
  pedestrianCount: number;
  activeVehicleCount: number;
  frameTimeMs: number;
  rainVisible: boolean;
  poolScale?: number;
  ambulancePosition?: number[];
}

export interface CityScene {
  setTime(t: number, playing: boolean, speed: number): void;
  setSources(sources: ReadonlySet<SourceId>): void;
  setDetail(detail: boolean): void;
  setNightView(night: boolean): void;
  showRca(result: RcaResult | null, fly?: boolean): void;
  showCopilot(focus: MapFocus | null, fly?: boolean): void;
  showAction(proposal: ActionProposal | null, status?: ActionExecutionResult['status'], fly?: boolean): void;
  setOperationalOverlay(overlay: OperationalSnapshotOverlay): void;
  showResult(result: CityResult, fresh: boolean): void;
  select(info: SelectionInfo | null): void;
  focus(target: FocusTarget): void;
  setView(view: View): void;
  setSoloLayer(id:SoloLayer):void;
  getSoloLayer():SoloLayer;
  setPaused(value:boolean):void;
  resetView(): void;
  tour(step: CityTourStep | null): void;
  updateTourMarker(marker: string | null): void;
  refreshLocale(): void;
  setInsets(insets: Insets): void;
  setCameraPose(pos: [number, number, number], target: [number, number, number]): void;
  getCameraPose(): { position: [number, number, number]; target: [number, number, number] };
  getPickScreenPoint(sel: Selection): { x: number; y: number } | null;
  getMetrics(): SceneMetrics;
  getFrameCount():number;
  dispose(): void;
}

export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const LAYER = { mapping: 190, graph: 380, ontology: 570 } as const;
const FLAT = 0.3;
const ONTOLOGY_HALF = { w: 500, d: 210 };
const PILLAR_TOP = 40;
const HALF_W = CITY.width / 2 + 30;
const HALF_D = CITY.height / 2 + 30;
const GRAPH_LIMIT = { x: HALF_W - 24, z: HALF_D - 24 };

const SOURCE_COLOR = Object.fromEntries(
  SOURCES.map((source) => [source.id, new THREE.Color(source.color)]),
) as Record<SourceId, THREE.Color>;
const SIGNAL_COLOR: Record<SignalState, THREE.Color> = {
  green: new THREE.Color(0.15, 1, 0.45),
  yellow: new THREE.Color(1, 0.7, 0.1),
  red: new THREE.Color(1, 0.12, 0.08),
};
const SIGNAL_UNKNOWN = new THREE.Color(0.3, 0.33, 0.36);
const SIGNAL_BLUR = new THREE.Color(0.6, 0.52, 0.3);
const TAIL = new THREE.Color(1, 0.1, 0.07);
const BRAKE = new THREE.Color(2.2, 0.16, 0.1);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const OVERCAST_NIGHT = new THREE.Color(0x161b21);
const FLASH = new THREE.Color(0xdfe6ff);
const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const VEHICLE_TINTS = [0xffffff, 0xf2f7ff, 0xfff5f5, 0xfcfce8, 0xeef5f0, 0xf1f5f9];
const WALKER_TINTS = [0xffffff, 0xf6f8fa, 0xfff3f1, 0xf0f7ff, 0xfef8ea, 0xf1faf3];
const UMBRELLA_COLORS = ['#2f3640', '#9a3b3b', '#2d5d8a', '#c8a64b', '#4c7a5a'];

function selectVehicleModel(v: Vehicle): string {
  if (v.kind === 'bus') return 'bus';
  if (v.kind === 'van') return 'van';
  if (v.kind === 'taxi') return 'taxi';
  let h = 0;
  for (let i = 0; i < v.id.length; i++) h = (h * 31 + v.id.charCodeAt(i)) | 0;
  return Math.abs(h) % 3 === 0 ? 'suv' : 'sedan';
}

function pedHeading(p: Pedestrian): number {
  const path = p.leg.path;
  if (!path || path.length < 2) return 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 0.01) continue;
    const tSeg = clamp01(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2);
    const px = a.x + tSeg * dx;
    const py = a.y + tSeg * dy;
    if ((p.x - px) ** 2 + (p.y - py) ** 2 < 2.5) {
      return Math.atan2(dy, dx);
    }
  }
  const first = path[0];
  const last = path[path.length - 1];
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  return dx * dx + dy * dy > 0.01 ? Math.atan2(dy, dx) : 0;
}

const smoothstep = (a: number, b: number, x: number) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const nightAt = (t: number) => {
  const s = ((t % 86400) + 86400) % 86400;
  return Math.max(
    1 - smoothstep(hours(5, 30), hours(7, 15), s),
    smoothstep(hours(17, 40), hours(19, 30), s),
  );
};
const wetnessAt = (t: number) => {
  let wet = 0;
  for (let k = 0; k <= 24; k++) {
    wet = Math.max(wet, rainAt(t - k * 600) * Math.exp(-(k * 600) / 2700));
  }
  return Math.min(1, wet * 1.4);
};
const TEMPERATURE_STOPS: [number, THREE.Color][] = [
  [0, new THREE.Color('#3b6fd8')],
  [10, new THREE.Color('#3fb6d8')],
  [18, new THREE.Color('#5fd38a')],
  [24, new THREE.Color('#e8d36a')],
  [30, new THREE.Color('#ff7a3d')],
  [36, new THREE.Color('#e8364a')],
];
function temperatureColor(celsius: number, out: THREE.Color): THREE.Color {
  const stops = TEMPERATURE_STOPS;
  if (celsius <= stops[0][0]) return out.copy(stops[0][1]);
  for (let i = 1; i < stops.length; i++) {
    if (celsius <= stops[i][0]) {
      const k = (celsius - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
      return out.copy(stops[i - 1][1]).lerp(stops[i][1], k);
    }
  }
  return out.copy(stops.at(-1)![1]);
}
const speedColor = (kmh: number) =>
  new THREE.Color(kmh < 15 ? '#ff5f57' : kmh < 20 ? '#ffa24c' : kmh < 28 ? '#e8d36a' : '#5fd38a');
const planOf = (v: THREE.Vector3): Point => ({ x: v.x + CITY.width / 2, y: CITY.height / 2 - v.z });

const labelHtml = (label: string) => {
  const [head, ...rest] = label.split(' · ');
  return `<b>${escapeHtml(head)}</b>${rest.length ? `<span>${escapeHtml(rest.join(' · '))}</span>` : ''}`;
};
const sourceDots = (ids: SourceId[]) =>
  `<span class="dots">${ids.map((id) => `<i style="--c:${sourceById.get(id)!.color}"></i>`).join('')}</span>`;
const sourcePin = (source: DataSource, on: boolean) =>
  `<b>${escapeHtml(source.catalog)}</b><span>${sourceCatalog[source.id].badge}</span>${on ? '' : `<span>${tr('未接入', 'not connected')}</span>`}`;

function flatRing(inner: number, outer: number, color: THREE.ColorRepresentation, opacity: number) {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 64),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 2;
  return mesh;
}

export async function createCityScene(
  container: HTMLElement,
  pinLayer: HTMLElement,
  callbacks: SceneCallbacks,
  options: {
    view: View;
    reducedMotion: boolean;
    t: number;
    sources: ReadonlySet<SourceId>;
    detail: boolean;
    nightView: boolean;
  },
): Promise<CityScene> {
  const assets = await loadCatalogModels(MODEL_CATALOG);
  const stage = createStage(container, pinLayer, { reducedMotion: options.reducedMotion });
  const { scene, camera, controls, reduced } = stage;
  const cityEnv = installCityEnvironment(stage.renderer, scene);
  controls.minDistance = 80;
  const world = createWorld(stage, city, assets);
  const { entries } = world;
  const park = city.parks[0];
  const pickRegistry = new PickRegistry();
  for (const obj of world.buildingPickObjects) {
    pickRegistry.register(obj, (instanceId) => {
      if (instanceId === undefined) return null;
      const ids = obj.userData.buildingIds as number[] | undefined;
      const id = ids?.[instanceId];
      return id === undefined ? null : { type: 'building', id };
    });
  }

  for (const [obj, items] of world.urbanPicks) {
    pickRegistry.register(obj, (i) => items[i ?? 0] ?? null);
  }
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scaleVector = new THREE.Vector3();
  const scratch = new THREE.Vector3();
  const color = new THREE.Color();

  let nightView = options.nightView;
  const darkness = (t: number) => (nightView ? 0.92 : nightAt(t));
  let mode: Mode = darkness(options.t) > 0.5 ? 'night' : 'day';
  let view: View = options.view;
  let solo: SoloLayer = null;
  let visibleLayers = layerMask(null);
  let frameCount = 0;
  stage.mix = view === 'layers' ? 1 : 0;
  let simT = options.t;
  let playing = false;
  let speed = 1;
  let detail = options.detail;
  let enabled = new Set(options.sources);
  const fade = Object.fromEntries(
    SOURCES.map((source) => [source.id, enabled.has(source.id) ? 1 : 0]),
  ) as Record<SourceId, number>;
  let blend = -1;
  const lighting = { sun: 1, hemi: 1, bloom: 0, background: new THREE.Color() };
  const lightning = { flash: 0, echo: 0, next: 0 };
  let wet = -1;
  let rainVisual = 0;
  let buildingScale = 1;
  let lastFrameMs = 0;

  const buildingOf = (id: number) => entries.get(id)!.building;
  const centerOf = (id: number) => rectCenter(buildingOf(id).footprint);
  const roofOf = (building: Building) => BLOCK_HEIGHT + heightOf(building) * buildingScale;
  const buildingAt = (p: Point) =>
    city.buildings.find(
      ({ footprint: f }) => p.x >= f.x && p.x <= f.x + f.w && p.y >= f.y && p.y <= f.y + f.h,
    );

  const makeInstanced = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    count: number,
  ) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2000);
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, HIDDEN);
      mesh.setColorAt(i, color.set(0xffffff));
    }
    return mesh;
  };

  // Base city pins & street lamps
  const basePinEntries = [
    ...city.stations.map((station) => ({
      pin: stage.addPin(
        `<b>M</b>${escapeHtml(term(station.name))}`,
        toWorld(station.location, 34),
        'pin-station',
        'city',
      ),
      render: () => `<b>M</b>${escapeHtml(term(station.name))}`,
    })),
    {
      pin: stage.addPin(
        escapeHtml(term(park.name)),
        toWorld({ x: 800, y: 470 }, 14),
        'pin-park',
        'city',
      ),
      render: () => escapeHtml(term(park.name)),
    },
  ];
  const basePins = basePinEntries.map((entry) => entry.pin);

  const lampMaterial = new THREE.MeshBasicMaterial({ transparent: true });
  const lamps = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.68, 8, 6),
    lampMaterial,
    lampSpots.length,
  );
  const lampAsset = assets.get('street-lamp')!;
  const poleMaterial = lampAsset.material;
  const lampHeight = 8.4;
  const lampScale = lampHeight / Math.max(0.05, lampAsset.size.y);
  const armOverhang = 0.185 * lampScale;
  const lampPoles = new THREE.InstancedMesh(lampAsset.geometry, poleMaterial, lampSpots.length);
  lampPoles.castShadow = true;
  lampSpots.forEach(({ p, inX, inZ }, i) => {
    const pos = toWorld(p, BLOCK_HEIGHT);
    const yaw = Math.atan2(-inX, -inZ);
    quaternion.setFromAxisAngle(UP, yaw);
    matrix.compose(pos, quaternion, scaleVector.set(lampScale, lampScale, lampScale));
    lampPoles.setMatrixAt(i, matrix);
    lamps.setMatrixAt(
      i,
      matrix.makeTranslation(
        pos.x + inX * armOverhang,
        BLOCK_HEIGHT + lampHeight - 0.3,
        pos.z + inZ * armOverhang,
      ),
    );
  });
  scene.add(lamps, lampPoles);
  for (const mesh of [lamps, lampPoles]) {
    pickRegistry.register(mesh, (i) => i === undefined ? null : { type: 'lamp', id: lampSpots[i].id });
  }

  // Signals
  const CORNERS: [number, number, Axis][] = [
    [-1, 1, 'ns'],
    [1, -1, 'ns'],
    [1, 1, 'ew'],
    [-1, -1, 'ew'],
  ];
  const signalHeads: { node: number; axis: Axis }[] = [];
  const signalCount = roads.nodes.length * CORNERS.length;
  const signalMaterial = new THREE.MeshBasicMaterial({ transparent: true });
  const stopMaterial = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
  const signalLamps = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.85, 10, 8),
    signalMaterial,
    signalCount,
  );
  const tlAsset = assets.get('traffic-light')!;
  const tlScale = 7.2 / Math.max(0.05, tlAsset.size.y);
  const signalPoles = new THREE.InstancedMesh(tlAsset.geometry, tlAsset.material, signalCount);
  const stopBars = new THREE.InstancedMesh(
    new THREE.BoxGeometry(10, 0.2, 1.4),
    stopMaterial,
    signalCount,
  );
  for (const node of roads.nodes) {
    for (const [dx, dy, axis] of CORNERS) {
      const i = signalHeads.length;
      signalHeads.push({ node: node.id, axis });
      const corner = toWorld({ x: node.x + dx * 13, y: node.y + dy * 13 }, BLOCK_HEIGHT);
      const yaw = Math.atan2(-dx, dy);
      quaternion.setFromAxisAngle(UP, yaw);
      matrix.compose(corner, quaternion, scaleVector.set(tlScale, tlScale, tlScale));
      signalPoles.setMatrixAt(i, matrix);
      signalLamps.setMatrixAt(i, matrix.makeTranslation(corner.x, BLOCK_HEIGHT + 7.8, corner.z));
      const bar =
        axis === 'ns'
          ? toWorld({ x: node.x + dx * 6, y: node.y + dy * 21 }, 0.15)
          : toWorld({ x: node.x + dx * 21, y: node.y + dy * 6 }, 0.15);
      stopBars.setMatrixAt(
        i,
        matrix.makeRotationY(axis === 'ns' ? 0 : Math.PI / 2).setPosition(bar),
      );
      signalLamps.setColorAt(i, SIGNAL_UNKNOWN);
      stopBars.setColorAt(i, SIGNAL_UNKNOWN);
    }
  }
  scene.add(signalLamps, signalPoles, stopBars);
  for (const mesh of [signalLamps, signalPoles, stopBars]) {
    pickRegistry.register(mesh, (i) => i === undefined ? null : { type: 'node', id: signalHeads[i].node });
  }

  // Commerce, IoT counters, HR & Community markers
  const signMaterial = new THREE.MeshStandardMaterial({
    color: SOURCE_COLOR.commerce,
    emissive: SOURCE_COLOR.commerce,
    roughness: 0.5,
    transparent: true,
  });
  const signs = makeInstanced(new THREE.BoxGeometry(1, 2.6, 1.2), signMaterial, shops.length);
  const sensorMaterial = new THREE.MeshBasicMaterial({ transparent: true });
  const sensors = makeInstanced(
    new THREE.CylinderGeometry(1.5, 1.5, 0.7, 16),
    sensorMaterial,
    shops.length,
  );
  shops.forEach((shop, i) => {
    const f = buildingOf(shop.buildingId).footprint;
    const p = toWorld({ x: f.x + f.w / 2, y: f.y - 3.5 }, BLOCK_HEIGHT + 0.4);
    sensors.setMatrixAt(i, matrix.makeTranslation(p.x, p.y, p.z));
  });
  scene.add(signs, sensors);
  for (const mesh of [signs, sensors]) {
    pickRegistry.register(mesh, (i) => i === undefined ? null : { type: 'building', id: shops[i].buildingId });
  }

  const offices = companies
    .filter((company) => company.buildingId)
    .map((company) => {
      const building = buildingOf(company.buildingId);
      const center = toWorld(rectCenter(building.footprint), BLOCK_HEIGHT + 0.5);
      const line = stage.makeLine(
        rectOutline(building.footprint.w / 2 + 5, building.footprint.h / 2 + 5).map((p) =>
          p.add(center),
        ),
        SOURCE_COLOR.hr,
        2.6,
        0.9,
      );
      scene.add(line);
      let peak = 1;
      for (let h = 6; h < 24; h++) peak = Math.max(peak, presence(company.id, at(0, h, 30)));
      return { company, line, peak };
    });

  const eventPinHtml = (event: (typeof events)[number]) =>
    `<b>${escapeHtml(term(event.title))}</b><span>${tr(`${event.attendees.length} 人报名`, `${event.attendees.length} signed up`)}</span>`;

  const eventMarks = events.map((event) => {
    const atPark = event.venue.kind === 'park';
    const eventAt = atPark ? park.lake.center : centerOf(event.venue.id);
    const ring = flatRing(0.9, 1, SOURCE_COLOR.community, 0);
    ring.position.copy(toWorld(eventAt, BLOCK_HEIGHT + 0.6));
    if (atPark) ring.scale.set(park.lake.rx + 30, park.lake.ry + 30, 1);
    else {
      const f = buildingOf(event.venue.id).footprint;
      ring.scale.setScalar(Math.max(f.w, f.h) / 2 + 14);
    }
    scene.add(ring);
    const roof = atPark ? BLOCK_HEIGHT : roofOf(buildingOf(event.venue.id));
    const pin = stage.addPin(
      eventPinHtml(event),
      toWorld(eventAt, roof + 16),
      'pin-event',
      'city',
      false,
    );
    return { event, ring, pin };
  });

  // IoT Sensors & Weather Station
  const POLE_HEIGHT: Record<string, number> = { 路灯杆: 9, 屋顶: 4, 公园: 3.5 };
  const envPoleMaterial = new THREE.MeshStandardMaterial({
    color: 0x8a949c,
    roughness: 0.5,
    transparent: true,
  });
  const envHeadMaterial = new THREE.MeshBasicMaterial({ transparent: true });
  const envPoles = makeInstanced(
    new THREE.CylinderGeometry(0.5, 0.5, 1, 6).translate(0, 0.5, 0),
    envPoleMaterial,
    ENV_SENSORS.length,
  );
  const envHeads = makeInstanced(
    new THREE.SphereGeometry(3, 16, 12),
    envHeadMaterial,
    ENV_SENSORS.length,
  );
  scene.add(envPoles, envHeads);
  const sensorHeads = new Map(ENV_SENSORS.map((sensor) => [sensor.id, new THREE.Vector3()]));
  const sensorBase = (sensor: (typeof ENV_SENSORS)[number]) =>
    sensor.buildingId ? roofOf(buildingOf(sensor.buildingId)) : BLOCK_HEIGHT;
  let readings = new Map<string, ReturnType<typeof readingAt>>();
  let readingMinute = Number.NaN;

  const stationMaterial = new THREE.MeshStandardMaterial({
    color: 0xf2f4f5,
    roughness: 0.5,
    transparent: true,
  });
  const stationGroup = new THREE.Group();
  stationGroup.position.copy(toWorld(STATION.at, BLOCK_HEIGHT));
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 24, 8), stationMaterial);
  mast.position.y = 12;
  const shelter = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, 3.2), stationMaterial);
  shelter.position.y = 6;
  const cups = new THREE.Group();
  cups.position.y = 24.5;
  for (const angle of [0, Math.PI / 2]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(7, 0.3, 0.3), stationMaterial);
    arm.rotation.y = angle;
    cups.add(arm);
  }
  stationGroup.add(mast, shelter, cups);
  const solarAsset = assets.get('solar-panel');
  if (solarAsset) {
    const solar = new THREE.Mesh(solarAsset.geometry, solarAsset.material);
    const s = 5.5 / Math.max(0.05, solarAsset.size.y);
    solar.scale.setScalar(s);
    solar.position.set(5, 0, 2);
    solar.rotation.y = Math.PI / 6;
    solar.castShadow = true;
    stationGroup.add(solar);
  }
  mast.castShadow = shelter.castShadow = true;
  scene.add(stationGroup);
  const weatherMeshes: THREE.Mesh[] = [];
  stationGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    weatherMeshes.push(obj);
    pickRegistry.register(obj, () => ({ type: 'weather', id: STATION.id }));
  });
  for (const mesh of [envPoles, envHeads]) pickRegistry.register(mesh, (instanceId) => {
    const sensor = instanceId === undefined ? undefined : ENV_SENSORS[instanceId];
    return sensor ? { type: 'sensor', id: sensor.id } : null;
  });
  const stationPinHtml = () =>
    `<b>${tr('气象站', 'Weather station')}</b><span>${escapeHtml(STATION.id)}</span>`;
  const stationPin = stage.addPin(
    stationPinHtml(),
    toWorld(STATION.at, BLOCK_HEIGHT + 34),
    'pin-weather',
    'city',
  );

  // Heat map
  const HEAT_W = 96;
  const HEAT_H = 72;
  const heatCanvas = document.createElement('canvas');
  heatCanvas.width = HEAT_W;
  heatCanvas.height = HEAT_H;
  const heatContext = heatCanvas.getContext('2d')!;
  const heatImage = heatContext.createImageData(HEAT_W, HEAT_H);
  const heatTexture = new THREE.CanvasTexture(heatCanvas);
  heatTexture.colorSpace = THREE.SRGBColorSpace;
  const heatMaterial = new THREE.MeshBasicMaterial({
    map: heatTexture,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const heatPlane = new THREE.Mesh(new THREE.PlaneGeometry(CITY.width, CITY.height), heatMaterial);
  heatPlane.rotation.x = -Math.PI / 2;
  heatPlane.position.y = BLOCK_HEIGHT + 0.9;
  heatPlane.renderOrder = 2;
  heatPlane.visible = false;
  scene.add(heatPlane);
  let heatOn = false;
  let heatMinute = Number.NaN;
  const HOT = new THREE.Color('#ff5a2e');
  const COOL = new THREE.Color('#3f8fff');

  const drawHeat = () => {
    const points = ENV_SENSORS.flatMap((sensor) => {
      const reading = readings.get(sensor.id);
      return reading ? [{ x: sensor.at.x, y: sensor.at.y, v: reading.temperature }] : [];
    });
    if (!points.length) return;
    const sorted = points.map((p) => p.v).sort((a, b) => a - b);
    const reference =
      fade.weather > 0.5 ? observationAt(simT).temperature : sorted[sorted.length >> 1];
    const data = heatImage.data;
    for (let j = 0; j < HEAT_H; j++) {
      const y = CITY.height - ((j + 0.5) / HEAT_H) * CITY.height;
      for (let i = 0; i < HEAT_W; i++) {
        const x = ((i + 0.5) / HEAT_W) * CITY.width;
        let sum = 0;
        let weight = 0;
        for (const p of points) {
          const w = 1 / ((p.x - x) ** 2 + (p.y - y) ** 2 + 900);
          sum += w * p.v;
          weight += w;
        }
        const diff = sum / weight - reference;
        const tint = diff >= 0 ? HOT : COOL;
        const alpha =
          diff >= 0 ? Math.min(0.62, (diff / 3.5) * 0.62) : Math.min(0.5, (-diff / 2) * 0.5);
        const o = (j * HEAT_W + i) * 4;
        data[o] = tint.r * 255;
        data[o + 1] = tint.g * 255;
        data[o + 2] = tint.b * 255;
        data[o + 3] = alpha * 255;
      }
    }
    heatContext.putImageData(heatImage, 0, 0);
    heatTexture.needsUpdate = true;
  };

  // Vehicles (InstancedMesh GLB batches with packed active instance counts)
  interface VehicleBatch {
    mesh: THREE.InstancedMesh;
    activeCount: number;
    activeIds: string[];
  }
  interface VehicleView {
    vehicle: Vehicle;
    batch: VehicleBatch;
    half: number;
    lightY: number;
    scale: THREE.Vector3;
    base: THREE.Color;
    position: THREE.Vector3;
    direction: THREE.Vector3;
    active: boolean;
    stretch: number;
  }

  const vehiclesByModel = new Map<string, Vehicle[]>();
  for (const v of vehicles) {
    const modelId = selectVehicleModel(v);
    const list = vehiclesByModel.get(modelId) ?? [];
    list.push(v);
    vehiclesByModel.set(modelId, list);
  }

  const vehicleBatches = new Map<string, VehicleBatch>();
  const vehicleMaterials: THREE.MeshStandardMaterial[] = [];

  for (const [modelId, list] of vehiclesByModel) {
    const asset = assets.get(modelId)!;
    const mesh = makeInstanced(asset.geometry, asset.material, list.length);
    mesh.count = 0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    const batch: VehicleBatch = {
      mesh,
      activeCount: 0,
      activeIds: new Array(list.length),
    };
    vehicleBatches.set(modelId, batch);
    vehicleMaterials.push(asset.material);
    pickRegistry.register(mesh, (instanceId) => {
      if (instanceId === undefined || instanceId >= batch.activeCount) return null;
      const id = batch.activeIds[instanceId];
      return id ? { type: 'vehicle', id } : null;
    });
  }

  const lightGeometry = new THREE.BoxGeometry(0.55, 0.55, 2.7);
  const headMaterial = new THREE.MeshBasicMaterial({ transparent: true });
  const tailMaterial = new THREE.MeshBasicMaterial({ transparent: true });
  const headLights = makeInstanced(lightGeometry, headMaterial, vehicles.length);
  const tailLights = makeInstanced(lightGeometry, tailMaterial, vehicles.length);
  headLights.count = 0;
  tailLights.count = 0;
  scene.add(headLights, tailLights);

  const vehicleViews: VehicleView[] = vehicles.map((vehicle) => {
    const modelId = selectVehicleModel(vehicle);
    const asset = assets.get(modelId)!;
    const batch = vehicleBatches.get(modelId)!;
    const len = vehicle.kind === 'bus' ? 10.6 : vehicle.kind === 'van' ? 7.6 : 6.7;
    const sx = len / Math.max(0.05, asset.size.x);
    const sy =
      vehicle.kind === 'bus' ? 4.1 / Math.max(0.05, asset.size.y) : sx;
    const sz =
      vehicle.kind === 'bus' ? 3.7 / Math.max(0.05, asset.size.z) : sx;

    let h = 0;
    for (let i = 0; i < vehicle.id.length; i++) h = (h * 33 + vehicle.id.charCodeAt(i)) | 0;
    const tintHex =
      vehicle.kind === 'taxi' || vehicle.kind === 'bus' || vehicle.kind === 'van'
        ? 0xffffff
        : VEHICLE_TINTS[Math.abs(h) % VEHICLE_TINTS.length];

    return {
      vehicle,
      batch,
      half: len / 2,
      lightY: vehicle.kind === 'bus' ? 1.55 : 1.25,
      scale: new THREE.Vector3(sx, sy, sz),
      base: new THREE.Color(tintHex),
      position: new THREE.Vector3(),
      direction: new THREE.Vector3(1, 0, 0),
      active: false,
      stretch: 0,
    };
  });
  const vehicleViewById = new Map(vehicleViews.map((v) => [v.vehicle.id, v]));
  let states = new Map<string, VehicleState>();
  let statesAtT = Number.NaN;

  // Pedestrians (3 GLB stylized character batches + rain umbrellas)
  const PEDESTRIANS = 1600;
  const PED_MODEL_IDS = ['pedestrian-a', 'pedestrian-b', 'pedestrian-c'] as const;
  const PED_BATCH_CAP = Math.ceil(PEDESTRIANS / PED_MODEL_IDS.length) + 80;
  const pedestrianBatches = PED_MODEL_IDS.map((id) => {
    const asset = assets.get(id)!;
    const mesh = makeInstanced(asset.geometry, asset.material, PED_BATCH_CAP);
    mesh.count = 0;
    mesh.castShadow = true;
    scene.add(mesh);
    return {
      id,
      mesh,
      scale: 3.6 / Math.max(0.05, asset.size.y),
      material: asset.material,
      activeCount: 0,
    };
  });
  const umbrellaMaterial = new THREE.MeshStandardMaterial({
    roughness: 0.6,
    side: THREE.DoubleSide,
  });
  const umbrellas = makeInstanced(
    new THREE.ConeGeometry(2.1, 0.9, 10, 1, true).translate(0, 4.3, 0),
    umbrellaMaterial,
    PEDESTRIANS,
  );
  umbrellas.count = 0;
  scene.add(umbrellas);

  interface Traits {
    color: THREE.Color;
    umbrellaColor: THREE.Color;
    dx: number;
    dy: number;
    umbrella: number;
    variant: number;
  }
  const traits = new Map<string, Traits>();
  const traitsOf = (id: string): Traits => {
    let entry = traits.get(id);
    if (!entry) {
      let h = 2166136261;
      for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
      const random = seededRandom(h >>> 0);
      const angle = random() * Math.PI * 2;
      const radius = Math.sqrt(random());
      entry = {
        color: new THREE.Color(WALKER_TINTS[Math.floor(random() * WALKER_TINTS.length)]),
        umbrellaColor: new THREE.Color(
          UMBRELLA_COLORS[Math.floor(random() * UMBRELLA_COLORS.length)],
        ),
        dx: Math.cos(angle) * radius,
        dy: Math.sin(angle) * radius,
        umbrella: random(),
        variant: (h >>> 0) % PED_MODEL_IDS.length,
      };
      traits.set(id, entry);
    }
    return entry;
  };
  const groundAt = (p: Point) => {
    const lx = p.x - Math.floor(p.x / GRID.width) * GRID.width;
    const ly = p.y - Math.floor(p.y / GRID.height) * GRID.height;
    const inset = GRID.street / 2;
    const onBlock =
      lx >= inset && lx <= GRID.width - inset && ly >= inset && ly <= GRID.height - inset;
    return onBlock || pointInPolygon(p, park.area) ? BLOCK_HEIGHT : 0.05;
  };
  const shownPeople: { id: string; position: THREE.Vector3 }[] = [];
  let shownCount = 0;
  const avatarShown = new Set<string>();

  // Crosswalks
  const stripeMatrices: THREE.Matrix4[] = [];
  for (const { a, b } of crosswalks) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (Math.abs(dx) > 0.5 && Math.abs(dy) > 0.5) continue;
    const length = Math.hypot(dx, dy);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const along = Math.abs(dx) > Math.abs(dy);
    for (let k = -GRID.street / 2 + 1.5; k <= GRID.street / 2 - 1.5; k += 2) {
      const p = { x: mid.x + (dx / length) * k, y: mid.y + (dy / length) * k };
      stripeMatrices.push(
        new THREE.Matrix4().compose(
          toWorld(p, 0.06),
          new THREE.Quaternion(),
          along ? new THREE.Vector3(1, 1, 4) : new THREE.Vector3(4, 1, 1),
        ),
      );
    }
  }
  const stripeMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    depthWrite: false,
  });
  const stripes = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 0.04, 1),
    stripeMaterial,
    stripeMatrices.length,
  );
  stripeMatrices.forEach((m, i) => stripes.setMatrixAt(i, m));
  stripes.renderOrder = 1;
  scene.add(stripes);

  // Bus stops
  const stopSignMaterial = new THREE.MeshStandardMaterial({
    color: SOURCE_COLOR.mobility,
    emissive: SOURCE_COLOR.mobility,
    emissiveIntensity: 0.3,
    transparent: true,
  });
  const stopSigns = new THREE.Group();
  const busShelterAsset = assets.get('transit-shelter');
  const stopPoleMaterial = new THREE.MeshStandardMaterial({
    color: 0x59636c,
    roughness: 0.6,
    transparent: true,
  });
  for (const stop of BUS_LOOP) {
    const p = platformOf(stop);
    const base = toWorld(p, BLOCK_HEIGHT);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 5, 6), stopPoleMaterial);
    pole.position.copy(base).setY(BLOCK_HEIGHT + 2.5);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 0.3), stopSignMaterial);
    sign.position.copy(base).setY(BLOCK_HEIGHT + 5.2);
    const from = nodeById.get(previousStop(stop))!;
    const to = nodeById.get(stop)!;
    const yaw = Math.atan2(to.y - from.y, to.x - from.x);
    sign.rotation.y = yaw;
    if (busShelterAsset) {
      const shelter = new THREE.Mesh(busShelterAsset.geometry, busShelterAsset.material);
      const sx = 6.4 / Math.max(0.05, busShelterAsset.size.x);
      const sy = 3.8 / Math.max(0.05, busShelterAsset.size.y);
      shelter.scale.set(sx, sy, sx * 1.15);
      shelter.position.copy(base).setY(BLOCK_HEIGHT);
      shelter.rotation.y = yaw;
      stopSigns.add(shelter);
      pickRegistry.register(shelter, () => ({ type: 'stop', id: stop }));
    }
    stopSigns.add(pole, sign);
    for (const mesh of [pole, sign]) pickRegistry.register(mesh, () => ({ type: 'stop', id: stop }));
  }
  scene.add(stopSigns);

  // Named personas
  const avatarBody = new THREE.CapsuleGeometry(1.5, 3.2, 3, 10).translate(0, 3.2, 0);
  stage.markShared(avatarBody);
  const avatars = personas
    .filter((person) => hasItinerary(person.id))
    .map((person) => {
      const tint = new THREE.Color(person.color);
      const body = new THREE.Mesh(
        avatarBody,
        new THREE.MeshStandardMaterial({ color: tint, emissive: tint, emissiveIntensity: 0.6 }),
      );
      const ring = flatRing(4.5, 6, tint, 0.9);
      scene.add(body, ring);
      const pin = stage.addPin('', new THREE.Vector3(), 'pin-persona', 'city', false);
      pin.element.style.setProperty('--c', person.color!);
      return { person, body, ring, pin, label: '' };
    });

  const busPins = vehicles
    .filter((vehicle) => vehicle.kind === 'bus')
    .map((vehicle) => ({
      vehicle,
      pin: stage.addPin('', new THREE.Vector3(), 'pin-bus', 'city', false),
      text: '',
    }));

  // Rain
  const RAIN = 4200;
  const rainPositions = new Float32Array(RAIN * 6);
  const rainTips = new Float32Array(RAIN * 2);
  const rainRandom = seededRandom(3);
  for (let i = 0; i < RAIN; i++) {
    const x = rainRandom() * 1600 - 800;
    const y = rainRandom() * 420;
    const z = rainRandom() * 1400 - 700;
    rainPositions.set([x, y, z, x, y, z], i * 6);
    rainTips.set([0, 1], i * 2);
  }
  const rainGeometry = new THREE.BufferGeometry();
  rainGeometry.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  rainGeometry.setAttribute('tip', new THREE.BufferAttribute(rainTips, 1));
  const rainMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uWind: { value: 0 },
      uSpread: { value: 1 },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color() },
      uCenter: { value: new THREE.Vector3() },
    },
    vertexShader: /* glsl */ `
      attribute float tip;
      uniform float uTime;
      uniform float uWind;
      uniform float uSpread;
      uniform vec3 uCenter;
      varying float vTip;
      void main() {
        vec3 p = position;
        p.y = mod(position.y - uTime * 240.0, 420.0) + tip * 13.0;
        p.x = uCenter.x + mod(position.x - uCenter.x + 800.0, 1600.0) - 800.0
            + (420.0 - p.y) * (0.04 + uWind * 0.03);
        p.z = uCenter.z + mod(position.z - uCenter.z + 700.0, 1400.0) - 700.0;
        p.xz = uCenter.xz + (p.xz - uCenter.xz) * uSpread;
        vTip = tip;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vTip;
      void main() {
        gl_FragColor = vec4(uColor, uOpacity * (1.0 - 0.75 * vTip));
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const rain = new THREE.LineSegments(rainGeometry, rainMaterial);
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);

  // Query highlights
  interface Mark {
    highlight: Highlight;
    signature: string;
    group: THREE.Group;
    pins: Pin[];
    pinClass: string;
    born: number;
    pulse?: THREE.Mesh;
    halo?: THREE.Mesh;
    trail?: Line2;
    bars?: { today: THREE.Mesh; baseline: THREE.Mesh; shop: Shop; target: [number, number] };
  }
  const markRoot = new THREE.Group();
  scene.add(markRoot);
  const marks = new Map<string, Mark>();
  let pinSerial = 0;
  const BAR_HEIGHT = 36;
  const emphasis = new Map<number, { color: THREE.Color; amount: number }>();
  const markedVehicles = new Set<string>();
  const markedPersonas = new Set<string>();

  const markKey = (h: Highlight) => {
    switch (h.type) {
      case 'node':
      case 'vehicle':
      case 'edge':
      case 'shop':
      case 'persona':
        return `${h.type}:${h.id}`;
      case 'place':
        return `place:${h.at.x},${h.at.y}`;
      case 'buffer':
        return `buffer:${h.center.x},${h.center.y}`;
      case 'sensor':
        return `sensor:${h.id}`;
      case 'flood_sensor':
        return `flood_sensor:${h.id}`;
      case 'station':
      case 'heat':
        return h.type;
    }
  };
  const markSignature = (h: Highlight) => {
    switch (h.type) {
      case 'node':
      case 'place':
        return h.label;
      case 'vehicle':
        return `${Boolean(h.trail)}`;
      case 'edge':
        return `${Math.round(h.kmh)}|${h.hit}`;
      case 'shop':
        return `${h.hit}`;
      case 'persona':
        return `${h.path.length}`;
      case 'buffer':
        return `${h.radius}`;
      case 'sensor':
      case 'flood_sensor':
        return `${h.hit}`;
      case 'station':
      case 'heat':
        return '';
    }
  };
  const addMarkPin = (mark: Mark, html: string, anchor: THREE.Vector3, className: string) => {
    const pin = stage.addPin(html, anchor, `${className} ${mark.pinClass}`, 'city');
    mark.pins.push(pin);
    return pin;
  };

  const buildMark = (h: Highlight, born: number): Mark => {
    const mark: Mark = {
      highlight: h,
      signature: markSignature(h),
      group: new THREE.Group(),
      pins: [],
      pinClass: `pin-mark-${++pinSerial}`,
      born,
    };
    switch (h.type) {
      case 'node': {
        const node = nodeById.get(h.id)!;
        const p = toWorld(node, 0.4);
        const ring = flatRing(14, 17.5, ACCENT, 0.95);
        const pulse = flatRing(16, 17.5, ACCENT, 0.6);
        ring.position.copy(p);
        pulse.position.copy(p);
        mark.group.add(ring, pulse);
        mark.pulse = pulse;
        addMarkPin(mark, labelHtml(h.label), p.clone().setY(24), 'pin-hit');
        break;
      }
      case 'vehicle': {
        const halo = flatRing(6.5, 8, ACCENT, 0.95);
        mark.group.add(halo);
        mark.halo = halo;
        if (h.trail && h.trail.length > 1) {
          mark.trail = stage.makeLine(
            h.trail.map((p) => toWorld(p, 1.2)),
            ACCENT,
            3,
            0.85,
          );
          mark.group.add(mark.trail);
        }
        if (h.label) addMarkPin(mark, labelHtml(h.label), new THREE.Vector3(), 'pin-hit');
        markedVehicles.add(h.id);
        break;
      }
      case 'edge': {
        const edge = edgeById.get(h.id)!;
        const a = nodeById.get(edge.a)!;
        const b = nodeById.get(edge.b)!;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        const ux = (b.x - a.x) / length;
        const uy = (b.y - a.y) / length;
        const line = stage.makeLine(
          [
            toWorld({ x: a.x + ux * 13, y: a.y + uy * 13 }, 0.6),
            toWorld({ x: b.x - ux * 13, y: b.y - uy * 13 }, 0.6),
          ],
          speedColor(h.kmh),
          h.hit ? 7 : 3.5,
          h.hit ? 0.95 : 0.6,
        );
        mark.group.add(line);
        if (h.hit) {
          addMarkPin(
            mark,
            `<b>${escapeHtml(h.label)}</b>`,
            toWorld({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 16),
            'pin-hit pin-speed',
          );
        }
        break;
      }
      case 'shop': {
        const shop = shopById.get(h.id)!;
        const bar = (tint: THREE.ColorRepresentation, opacity: number) => {
          const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(5, 1, 5).translate(0, 0.5, 0),
            new THREE.MeshStandardMaterial({
              color: tint,
              emissive: tint,
              emissiveIntensity: 0.35,
              transparent: true,
              opacity,
            }),
          );
          mesh.scale.y = 0.001;
          mark.group.add(mesh);
          return mesh;
        };
        mark.bars = {
          today: bar(h.hit ? ACCENT : 0xb9c4cc, 0.95),
          baseline: bar(0x6c7680, 0.7),
          shop,
          target: [h.today, h.baseline],
        };
        addMarkPin(mark, labelHtml(h.label), new THREE.Vector3(), h.hit ? 'pin-hit' : 'pin-shop');
        if (h.hit) emphasis.set(shop.buildingId, { color: ACCENT, amount: 0.4 });
        break;
      }
      case 'persona': {
        if (h.path.length > 1) {
          const person = personById.get(h.id)!;
          mark.group.add(
            stage.makeLine(
              h.path.map((p) => toWorld(p, 0.8)),
              person.color ?? ACCENT,
              2.6,
              0.85,
              true,
            ),
          );
        }
        markedPersonas.add(h.id);
        break;
      }
      case 'place': {
        const building = buildingAt(h.at);
        const anchor = toWorld(h.at, building ? roofOf(building) + 14 : 20);
        addMarkPin(mark, labelHtml(h.label), anchor, 'pin-place');
        if (building) emphasis.set(building.id, { color: SOURCE_COLOR.hr, amount: 0.45 });
        break;
      }
      case 'buffer': {
        const p = toWorld(h.center, BLOCK_HEIGHT + 0.6);
        const fill = new THREE.Mesh(
          new THREE.CircleGeometry(h.radius, 96),
          new THREE.MeshBasicMaterial({
            color: ACCENT,
            transparent: true,
            opacity: 0.1,
            depthWrite: false,
          }),
        );
        fill.rotation.x = -Math.PI / 2;
        fill.renderOrder = 2;
        const edge = flatRing(h.radius - 2, h.radius, ACCENT, 0.9);
        const pulse = flatRing(h.radius - 1.2, h.radius, ACCENT, 0.6);
        for (const mesh of [fill, edge, pulse]) mesh.position.copy(p);
        mark.group.add(fill, edge, pulse);
        mark.pulse = pulse;
        break;
      }
      case 'sensor': {
        const sensor = sensorById.get(h.id)!;
        const ring = flatRing(6, 8, ACCENT, 0.95);
        const pulse = flatRing(7, 8, ACCENT, 0.6);
        const p = toWorld(sensor.at, sensorBase(sensor) + 0.4);
        ring.position.copy(p);
        pulse.position.copy(p);
        mark.group.add(ring, pulse);
        mark.pulse = pulse;
        addMarkPin(mark, labelHtml(h.label), new THREE.Vector3(), h.hit ? 'pin-hit' : 'pin-shop');
        break;
      }
      case 'flood_sensor': {
        const fs = operationalOverlay?.floodSensors.find((item) => item.id === h.id);
        const atPt = fs ? { x: fs.x, y: fs.y } : { x: 320, y: 265 };
        const tint = h.hit ? 0xef4444 : 0x38bdf8;
        const ring = flatRing(7, 9.5, tint, 0.95);
        const pulse = flatRing(8, 9.8, tint, 0.65);
        const p = toWorld(atPt, BLOCK_HEIGHT + 0.6);
        ring.position.copy(p);
        pulse.position.copy(p);
        mark.group.add(ring, pulse);
        mark.pulse = pulse;
        addMarkPin(mark, labelHtml(h.label), p.clone().setY(16), h.hit ? 'pin-hit' : 'pin-shop');
        break;
      }
      case 'station': {
        const ring = flatRing(9, 11, SOURCE_COLOR.weather, 0.9);
        ring.position.copy(toWorld(STATION.at, BLOCK_HEIGHT + 0.5));
        mark.group.add(ring);
        addMarkPin(mark, labelHtml(h.label), toWorld(STATION.at, BLOCK_HEIGHT + 36), 'pin-weather');
        break;
      }
      case 'heat':
        break;
    }
    markRoot.add(mark.group);
    return mark;
  };

  const removeMark = (key: string) => {
    const mark = marks.get(key)!;
    stage.disposeGroup(mark.group);
    mark.group.removeFromParent();
    stage.removePins(mark.pinClass);
    marks.delete(key);
  };

  const syncMarks = (highlights: Highlight[], fresh: boolean, now: number) => {
    emphasis.clear();
    markedVehicles.clear();
    markedPersonas.clear();
    const keep = new Set<string>();
    for (const h of highlights) {
      const key = markKey(h);
      keep.add(key);
      const existing = marks.get(key);
      if (existing && existing.signature === markSignature(h) && !fresh) {
        existing.highlight = h;
        if (h.type === 'vehicle') {
          markedVehicles.add(h.id);
          if (existing.trail && h.trail && h.trail.length > 1) {
            existing.trail.geometry.setPositions(
              h.trail.flatMap((p) => [p.x - CITY.width / 2, 1.2, CITY.height / 2 - p.y]),
            );
          }
        }
        if (h.type === 'shop' && existing.bars) {
          existing.bars.target = [h.today, h.baseline];
          if (h.hit) emphasis.set(existing.bars.shop.buildingId, { color: ACCENT, amount: 0.4 });
        }
        if (h.type === 'persona') markedPersonas.add(h.id);
        if (h.type === 'place') {
          const building = buildingAt(h.at);
          if (building) emphasis.set(building.id, { color: SOURCE_COLOR.hr, amount: 0.45 });
        }
        if ('label' in h && h.label && existing.pins[0]) {
          const html = h.type === 'edge' ? `<b>${escapeHtml(h.label)}</b>` : labelHtml(h.label);
          if (existing.pins[0].element.innerHTML !== html)
            existing.pins[0].element.innerHTML = html;
        }
        continue;
      }
      if (existing) removeMark(key);
      marks.set(key, buildMark(h, fresh ? now : now - 10000));
    }
    for (const key of [...marks.keys()]) if (!keep.has(key)) removeMark(key);
    heatOn = highlights.some((h) => h.type === 'heat');
    heatMinute = Number.NaN;
  };

  // Layered view
  const layerRoot = new THREE.Group();
  scene.add(layerRoot);
  const sheets: THREE.Object3D[][]=[];
  const planeMaterials: THREE.MeshBasicMaterial[] = [];
  const outlineLines: Line2[] = [];
  const makePlane = (y: number, halfW: number, halfD: number, tint: THREE.Color) => {
    const material = new THREE.MeshBasicMaterial({
      color: tint,
      transparent: true,
      opacity: 0.05,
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
      1.4,
      0.55,
    );
    outlineLines.push(outline);
    sheets.push([plane,outline]);
    layerRoot.add(plane, outline);
  };
  makePlane(LAYER.mapping, HALF_W, HALF_D, ACCENT);
  makePlane(LAYER.graph, HALF_W, HALF_D, new THREE.Color(0xffffff));
  makePlane(LAYER.ontology, ONTOLOGY_HALF.w, ONTOLOGY_HALF.d, AMBER);

  const layerLabel = (title: string, note: string) => `<b>${title}</b><span>${note}</span>`;
  const layerPinDefs: Array<{
    pos: THREE.Vector3;
    className: string;
    layer: LayerKey;
    render: () => string;
  }> = [
    {
      pos: new THREE.Vector3(-ONTOLOGY_HALF.w, LAYER.ontology, ONTOLOGY_HALF.d),
      className: 'pin-layer pin-layer-onto',
      layer: 'ontology',
      render: () =>
        layerLabel(
          tr('智能体与动作', 'Agents & actions'),
          tr('SHACL 校验与执行审计','SHACL validation and provenance'),
        ),
    },
    {
      pos: new THREE.Vector3(-HALF_W, LAYER.graph, HALF_D),
      className: 'pin-layer pin-layer-graph',
      layer: 'graph',
      render: () =>
        layerLabel(
          tr('动态本体图谱', 'Dynamic ontology'),
          tr('同一 IRI 的记录汇合为一个实体', 'Records with the same IRI merge into one entity'),
        ),
    },
    {
      pos: new THREE.Vector3(-HALF_W, LAYER.mapping, HALF_D),
      className: 'pin-layer pin-layer-map',
      layer: 'mapping',
      render: () =>
        layerLabel(
          tr('虚拟映射', 'Virtual mappings'),
          tr('每个数据源各有一组映射', 'One set of mappings per source'),
        ),
    },
    {
      pos: new THREE.Vector3(-HALF_W, 0, HALF_D),
      className: 'pin-layer pin-layer-data',
      layer: 'data',
      render: () =>
        layerLabel(
          tr('异构数据源','Heterogeneous sources'),
          tr('九个独立系统，查询时访问', 'Nine independent systems, accessed at query time'),
        ),
    },
  ];
  const layerPins = layerPinDefs.map((def) => {
    const pin = stage.addPin(def.render(), def.pos.clone(), def.className, 'layers');
    pin.element.dataset.layer = def.layer;
    return { pin, render: def.render };
  });

  interface Pillar {
    source: DataSource;
    material: THREE.MeshStandardMaterial;
    top: THREE.Vector3;
    pin: Pin;
  }
  const pillars = new Map<SourceId, Pillar>();
  const infoMeshes: THREE.Object3D[] = [];
  const discGeometry = new THREE.CylinderGeometry(16, 16, 9, 40);
  stage.markShared(discGeometry);
  SOURCES.forEach((source, i) => {
    const base = new THREE.Vector3((i - (SOURCES.length - 1) / 2) * 143, 0, HALF_D + 70);
    const material = new THREE.MeshStandardMaterial({
      color: SOURCE_COLOR[source.id],
      emissive: SOURCE_COLOR[source.id],
      emissiveIntensity: 0.35,
      roughness: 0.45,
      transparent: true,
    });
    const format = sourceCatalog[source.id].badge;
    for (let k = 0; k < (format === 'SQL' || format === 'TSDB' ? 3 : 1); k++) {
      const disc = new THREE.Mesh(
        format === 'SQL' || format === 'TSDB'
          ? discGeometry
          : format === 'MQTT'
            ? new THREE.OctahedronGeometry(21)
            : format === 'REST'
              ? new THREE.SphereGeometry(16)
              : new THREE.BoxGeometry(30, 34, 8),
        material,
      );
      disc.position.copy(base).setY(6 + k * 12);
      disc.userData.source = source.id;
      infoMeshes.push(disc);
      layerRoot.add(disc);
    }
    const pin = stage.addPin(
      sourcePin(source, true),
      base.clone().setZ(base.z + 20),
      'pin-source',
      'layers',
    );
    pin.element.style.setProperty('--source', source.color);
    pin.element.dataset.source = source.id;
    pillars.set(source.id, { source, material, top: base.clone().setY(PILLAR_TOP), pin });
  });

  const syncPillars = () => {
    const night = mode === 'night';
    for (const [id, pillar] of pillars) {
      const on = enabled.has(id);
      pillar.material.color.copy(on ? SOURCE_COLOR[id] : color.set(0x5d666f));
      pillar.material.emissive.copy(on ? SOURCE_COLOR[id] : color.set(0x000000));
      pillar.material.emissiveIntensity = on ? (night ? 0.55 : 0.25) : 0;
      pillar.material.opacity = on ? 1 : 0.4;
      pillar.pin.element.classList.toggle('is-off', !on);
      pillar.pin.element.innerHTML = sourcePin(pillar.source, on);
    }
  };

  // Capability nodes and mapping labels stay on their own horizontal planes.
  const actionsGroup=new THREE.Group();
  layerRoot.add(actionsGroup);
  const actionPins=['adjust_signal_timing','activate_emergency_corridor','dispatch_drainage_pump','close_road_corridor'].map((key,i)=>{
    const pos=new THREE.Vector3((i%2-.5)*490,LAYER.ontology,(Math.floor(i/2)-.5)*190);
    const mesh=new THREE.Mesh(new THREE.OctahedronGeometry(15),new THREE.MeshBasicMaterial({color:AMBER}));
    mesh.position.copy(pos);
    actionsGroup.add(mesh);
    const pin=stage.addPin(key,pos.clone().setY(pos.y+22),'pin-class pin-capability','layers');
    pin.element.dataset.cls=':ActionType';
    return pin;
  });
  const mappingPins=SOURCES.map((src,i)=>stage.addPin(
    sourceCatalog[src.id].relations[0]+' → '+sourceCatalog[src.id].classes[0],
    new THREE.Vector3((i%3-1)*410,LAYER.mapping,(Math.floor(i/3)-1)*235),'pin-mapping','layers',false));
  interface ClassNode {
    mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>;
    position: THREE.Vector3;
  }
  const classGroup = new THREE.Group();
  layerRoot.add(classGroup);
  const classNodes = new Map<string, ClassNode>();
  let classSignature = '';
  const syncClasses = (classes: string[], subclass: [string, string][]) => {
    const signature = `${classes.join(',')}|${subclass.map((pair) => pair.join('<')).join(',')}`;
    if (signature === classSignature) return false;
    classSignature = signature;
    stage.disposeGroup(classGroup);
    stage.removePins('pin-query-class');
    classNodes.clear();
    classes=[...new Set([...classes,':TimeWindow',':IncidentEvent',':RootCauseEvent',':Document',':ActionType',':ActionExecution'])];
    const parents = new Set(subclass.map(([, parent]) => parent));
    const rows = [{ list: classes.filter((c) => parents.has(c)), z: -265 }];
    const leaves = classes.filter((c) => !parents.has(c));
    for (let i = 0; i < leaves.length; i += 4)
      rows.push({ list: leaves.slice(i, i + 4), z: -160 + Math.floor(i / 4) * 155 });
    for (const { list, z } of rows) {
      const spacing = Math.min(285, 1140 / Math.max(1, list.length));
      list.forEach((name, i) => {
        const position = new THREE.Vector3(
          (i - (list.length - 1) / 2) * spacing,
          LAYER.graph,
          z,
        );
        const mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(9, 9, 3, 32),
          new THREE.MeshStandardMaterial({
            color: AMBER,
            emissive: AMBER,
            emissiveIntensity: mode === 'night' ? 1.2 : 0.6,
            roughness: 0.5,
          }),
        );
        mesh.position.copy(position);
        mesh.userData.cls = name;
        classGroup.add(mesh);
        stage.addPin(
          escapeHtml(name),
          position.clone().setY(LAYER.graph + 14),
          'pin-class pin-query-class',
          'layers',
        ).element.dataset.cls = name;
        classNodes.set(name, { mesh, position });
      });
    }
    const relations: [string, string][] = [
      [':IncidentEvent', ':TimeWindow'],
      [':RootCauseEvent', ':IncidentEvent'],
      [':Document', ':IncidentEvent'],
      [':ActionType', ':ActionExecution'],
      [':ActionExecution', ':TimeWindow'],
    ];
    for (const [child, parent] of [...subclass, ...relations]) {
      const a = classNodes.get(child);
      const b = classNodes.get(parent);
      if (a && b) classGroup.add(stage.makeLine([a.position, b.position], AMBER, 2.2, 0.9));
    }
    return true;
  };

  interface GraphNode {
    entity: FusionEntity;
    group: THREE.Group;
    mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
    halo: THREE.Mesh | null;
    gate: THREE.Mesh;
    drop: Line2;
    links: { source: SourceId; line: Line2; next: number }[];
    typeLine: Line2 | null;
    pinClass: string | null;
    pin: Pin | null;
    position: THREE.Vector3;
    target: THREE.Vector3;
    gatePosition: THREE.Vector3;
    born: number;
    visible: boolean;
  }
  const graphRoot = new THREE.Group();
  layerRoot.add(graphRoot);
  const graphNodes = new Map<string, GraphNode>();
  const graphSignatures = new Map<string, string>();
  const nodeGeometry = new THREE.SphereGeometry(6, 20, 14);
  const gateGeometry = new THREE.RingGeometry(4.5, 7, 28);
  const haloGeometry = new THREE.RingGeometry(9.5, 11, 40);
  for (const geometry of [nodeGeometry, gateGeometry, haloGeometry]) stage.markShared(geometry);
  let graphSerial = 0;

  const entityPoint = (entity: FusionEntity): Point | null => {
    switch (entity.kind) {
      case 'tree':
      case 'shrub':
      case 'park':
      case 'lake':
      case 'lamp':
        return urbanPositions.get(entity.kind + ':' + entity.ref)?.p ?? null;
      case 'intersection':
        return nodeById.get(entity.ref as number)!;
      case 'vehicle': {
        const v = vehicleViewById.get(entity.ref as string);
        return v?.active ? planOf(v.position) : null;
      }
      case 'station':
        return city.stations.find((s) => s.id === entity.ref)!.location;
      case 'shop':
        return centerOf(shopById.get(entity.ref as number)!.buildingId);
      case 'weather':
        return STATION.at;
      case 'sensor': {
        const shop = shops.find(s => s.sensor === entity.ref);
        return shop ? centerOf(shop.buildingId) : sensorById.get(entity.ref as string)!.at;
      }
      case 'road': {
        const edge = edgeById.get(entity.ref as number)!;
        const a = nodeById.get(edge.a)!;
        const b = nodeById.get(edge.b)!;
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      }
      case 'person': {
        const state = personAt(entity.ref as string, simT);
        if (state) return state;
        const person = personById.get(entity.ref as string);
        return person?.homeId ? centerOf(person.homeId) : null;
      }
      case 'company': {
        const company = companyById.get(entity.ref as number)!;
        return company.buildingId ? centerOf(company.buildingId) : { x: 80, y: 120 };
      }
      case 'event': {
        const event = events.find((e) => e.id === entity.ref)!;
        return event.venue.kind === 'park' ? park.lake.center : centerOf(event.venue.id);
      }
      case 'building':
        return centerOf(entity.ref as number);
      case 'order': {
        const trip = tripsOf(dayOf(simT)).find((t) => t.id === entity.ref);
        return trip ? trip.from : null;
      }
      case 'stop':
        return nodeById.get(entity.ref as number)!;
      case 'pump': {
        const p = operationalOverlay?.drainagePumps.find((x) => x.id === entity.ref);
        return p ? { x: p.x, y: p.y } : { x: 328, y: 290 };
      }
      case 'emergency': {
        const e = operationalOverlay?.emergencyVehicles.find((x) => x.id === entity.ref);
        return e ? { x: e.x, y: e.y } : { x: 355, y: 245 };
      }
      case 'flood_sensor': {
        const fs = operationalOverlay?.floodSensors.find((x) => x.id === entity.ref);
        return fs ? { x: fs.x, y: fs.y } : { x: 320, y: 265 };
      }
    }
  };

  const entityPinHtml = (entity: FusionEntity) =>
    `<b>${escapeHtml(entity.label)}</b>${sourceDots(entity.sources)}`;

  const createGraphNode = (entity: FusionEntity, born: number, labeled: boolean): GraphNode => {
    const palette = PALETTE[mode];
    const group = new THREE.Group();
    const tint = entity.hit ? ACCENT : new THREE.Color(palette.neutral);
    const mesh = new THREE.Mesh(
      nodeGeometry,
      new THREE.MeshStandardMaterial({
        color: tint,
        emissive: tint,
        emissiveIntensity: entity.hit ? (mode === 'night' ? 1.3 : 0.5) : 0.3,
      }),
    );
    group.add(mesh);
    let halo: THREE.Mesh | null = null;
    if (entity.sources.length > 1) {
      halo = new THREE.Mesh(
        haloGeometry,
        new THREE.MeshBasicMaterial({
          color: palette.ink,
          transparent: true,
          opacity: 0.75,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      halo.rotation.x = -Math.PI / 2;
      group.add(halo);
    }
    const gate = new THREE.Mesh(
      gateGeometry,
      new THREE.MeshBasicMaterial({
        color: ACCENT,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    gate.rotation.x = -Math.PI / 2;
    group.add(gate);
    const origin = new THREE.Vector3();
    const drop = stage.makeLine([origin, origin], palette.ink, 1.3, 0.5);
    group.add(drop);
    const links = entity.sources.map((source, i) => {
      const line = stage.makeLine([origin, origin], SOURCE_COLOR[source], 1.8, 0.85);
      group.add(line);
      return { source, line, next: born + 600 + i * 260 + (graphSerial % 7) * 180 };
    });
    let typeLine: Line2 | null = null;
    if (classNodes.has(entity.cls)) {
      typeLine = stage.makeLine([origin, origin], AMBER, 1.1, 0.55);
      group.add(typeLine);
    }
    let pin: Pin | null = null;
    let pinClass: string | null = null;
    if (labeled) {
      pinClass = `pin-gn-${++graphSerial}`;
      const extra = entity.key === 'sel' ? ' pin-selected-graph' : '';
      pin = stage.addPin(
        entityPinHtml(entity),
        new THREE.Vector3(),
        `pin-entity ${pinClass}${extra}`,
        'layers',
      );
    } else {
      graphSerial++;
    }
    graphRoot.add(group);
    return {
      entity,
      group,
      mesh,
      halo,
      gate,
      drop,
      links,
      typeLine,
      pinClass,
      pin,
      position: new THREE.Vector3(Number.NaN, LAYER.graph, 0),
      target: new THREE.Vector3(0, LAYER.graph, 0),
      gatePosition: new THREE.Vector3(),
      born,
      visible: false,
    };
  };

  const removeGraphNode = (key: string) => {
    const node = graphNodes.get(key)!;
    stage.disposeGroup(node.group);
    node.group.removeFromParent();
    if (node.pinClass) stage.removePins(node.pinClass);
    graphNodes.delete(key);
    graphSignatures.delete(key);
  };
  const clearGraph = () => {
    for (const key of [...graphNodes.keys()]) removeGraphNode(key);
  };
  const entitySignature = (entity: FusionEntity, labeled: boolean) =>
    `${entity.sources.join(',')}|${entity.cls}|${entity.hit}|${entity.label}|${labeled}`;

  interface RelationLine {
    relation: FusionRelation;
    line: Line2;
    pin: Pin | null;
    pinClass: string | null;
    points: THREE.Vector3[];
  }
  const relationRoot = new THREE.Group();
  layerRoot.add(relationRoot);
  const relationLines = new Map<string, RelationLine>();
  const CURVE_POINTS = 13;

  let currentEntities: FusionEntity[] = [];
  let currentRelations: FusionRelation[] = [];
  let selectionEntity: FusionEntity | null = null;

  const syncGraph = (fresh: boolean, now: number) => {
    const list = selectionEntity ? [...currentEntities, selectionEntity] : currentEntities;
    const vehicleCount = list.filter((e) => e.kind === 'vehicle').length;
    const crowded = vehicleCount > 6 || list.some((e) => e.kind === 'intersection');
    const keep = new Set<string>();
    for (const entity of list) {
      const labeled = entity.kind !== 'vehicle' || !crowded || entity.key === 'sel';
      const signature = entitySignature(entity, labeled);
      keep.add(entity.key);
      const existing = graphNodes.get(entity.key);
      if (existing && graphSignatures.get(entity.key) === signature && !fresh) {
        existing.entity = entity;
        continue;
      }
      if (existing) removeGraphNode(entity.key);
      graphNodes.set(entity.key, createGraphNode(entity, fresh ? now : now - 10000, labeled));
      graphSignatures.set(entity.key, signature);
    }
    for (const key of [...graphNodes.keys()]) if (!keep.has(key)) removeGraphNode(key);

    const relationKeep = new Set<string>();
    const labelRelations = currentRelations.length <= 3;
    for (const relation of currentRelations) {
      const key = `${relation.from}|${relation.to}|${relation.label}`;
      relationKeep.add(key);
      if (relationLines.has(key)) continue;
      const points = Array.from({ length: CURVE_POINTS }, () => new THREE.Vector3());
      const line = stage.makeLine(points, PALETTE[mode].ink, 1.4, 0.6);
      relationRoot.add(line);
      let pin: Pin | null = null;
      let pinClass: string | null = null;
      if (labelRelations) {
        pinClass = `pin-rel-${++graphSerial}`;
        pin = stage.addPin(
          `<code>:${escapeHtml(relation.label)}</code>`,
          new THREE.Vector3(),
          `pin-relation ${pinClass}`,
          'layers',
        );
      }
      relationLines.set(key, { relation, line, pin, pinClass, points });
    }
    for (const [key, entry] of relationLines) {
      if (relationKeep.has(key)) continue;
      entry.line.geometry.dispose();
      entry.line.material.dispose();
      entry.line.removeFromParent();
      if (entry.pinClass) stage.removePins(entry.pinClass);
      relationLines.delete(key);
    }
  };

  const PARTICLES = 240;
  const particleMaterial = new THREE.MeshBasicMaterial();
  const particleMesh = makeInstanced(
    new THREE.SphereGeometry(2.4, 10, 8),
    particleMaterial,
    PARTICLES,
  );
  layerRoot.add(particleMesh);
  interface Particle {
    node: string;
    source: SourceId;
    start: number;
    duration: number;
  }
  const particles: Particle[] = [];

  const updateGraph = (now: number, dt: number) => {
    const mix = Math.max(stage.mix, 0.05);
    const inverse = 1 / mix;
    const nodes = [...graphNodes.values()];
    for (const node of nodes) {
      const point = entityPoint(node.entity);
      node.visible = point !== null;
      if (point) node.target.copy(toWorld(point, LAYER.graph));
    }
    const keepInside = (p: THREE.Vector3) => {
      p.x = Math.min(GRAPH_LIMIT.x, Math.max(-GRAPH_LIMIT.x, p.x));
      p.z = Math.min(GRAPH_LIMIT.z, Math.max(-GRAPH_LIMIT.z, p.z));
    };
    for (let pass = 0; pass < 10; pass++) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i].target;
          const b = nodes[j].target;
          let dx = b.x - a.x;
          let dz = b.z - a.z;
          if (nodes[i].pin && nodes[j].pin) {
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

    const k = reduced ? 1 : damp(10, dt);
    for (const node of nodes) {
      if (Number.isNaN(node.position.x)) node.position.copy(node.target);
      else node.position.lerp(node.target, k);
      node.group.visible = node.visible && (visibleLayers.graph || visibleLayers.mapping);
      node.mesh.visible = visibleLayers.graph;
      if (node.halo) node.halo.visible = visibleLayers.graph;
      node.gate.visible = visibleLayers.mapping;
      node.drop.visible = visibleLayers.connectors;
      if (node.typeLine) node.typeLine.visible = visibleLayers.graph;
      for (const link of node.links) link.line.visible = visibleLayers.connectors;
      const appear = reduced ? 1 : easeOut(clamp01((now - node.born) / 600));
      const p = node.position;
      node.mesh.position.copy(p);
      const s = Math.max(appear, 0.001);
      node.mesh.scale.set(s, s * inverse, s);
      if (node.halo) {
        node.halo.position.copy(p);
        node.halo.scale.setScalar(s);
      }
      node.gatePosition.set(p.x, LAYER.mapping, p.z);
      node.gate.position.copy(node.gatePosition);
      const gateEnd = scratch.copy(p).lerp(node.gatePosition, appear);
      stage.setSegment(node.drop, p, gateEnd);
      for (const link of node.links) {
        const top = pillars.get(link.source)!.top;
        const grow = reduced ? 1 : easeOut(clamp01((now - node.born - 350) / 700));
        stage.setSegment(
          link.line,
          node.gatePosition,
          scratch.copy(node.gatePosition).lerp(top, grow),
        );
      }
      if (node.typeLine) {
        const cls = classNodes.get(node.entity.cls);
        if (cls)
          stage.setSegment(node.typeLine, cls.position, scratch.copy(cls.position).lerp(p, appear));
      }
      if (node.pin) {
        node.pin.anchor.set(p.x, LAYER.graph + (solo === 3 ? 96 : 16), p.z);
        node.pin.shown = visibleLayers.graph && node.visible && appear > 0.6;
      }
    }

    for (const entry of relationLines.values()) {
      const a = graphNodes.get(entry.relation.from);
      const b = graphNodes.get(entry.relation.to);
      const shown = visibleLayers.graph && Boolean(a?.visible && b?.visible);
      entry.line.visible = shown;
      if (entry.pin) entry.pin.shown = shown;
      if (!a || !b || !shown) continue;
      const mid = scratch.copy(a.position).add(b.position).multiplyScalar(0.5);
      mid.y += 14 + a.position.distanceTo(b.position) * 0.08;
      entry.points.forEach((point, i) => {
        const t = i / (CURVE_POINTS - 1);
        const u = 1 - t;
        point
          .copy(a.position)
          .multiplyScalar(u * u)
          .addScaledVector(mid, 2 * u * t)
          .addScaledVector(b.position, t * t);
      });
      stage.setPath(entry.line, entry.points);
      if (entry.pin) entry.pin.anchor.copy(entry.points[(CURVE_POINTS - 1) / 2]);
    }

    if (!reduced && stage.mix > 0.6) {
      for (const [key, node] of graphNodes) {
        if (!node.visible) continue;
        for (const link of node.links) {
          if (now < link.next) continue;
          link.next = now + 1900 + ((link.source.length * 97 + key.length * 53) % 700);
          if (particles.length < PARTICLES) {
            particles.push({ node: key, source: link.source, start: now, duration: 1300 });
          }
        }
      }
    }
    let slot = 0;
    for (let i = particles.length - 1; i >= 0; i--) {
      const particle = particles[i];
      const node = graphNodes.get(particle.node);
      const t = (now - particle.start) / particle.duration;
      if (!node || t >= 1) {
        particles.splice(i, 1);
        continue;
      }
      const top = pillars.get(particle.source)!.top;
      const e = t * t * (3 - 2 * t);
      if (e < 0.55) scratch.copy(top).lerp(node.gatePosition, e / 0.55);
      else scratch.copy(node.gatePosition).lerp(node.position, (e - 0.55) / 0.45);
      matrix.compose(scratch, quaternion.identity(), scaleVector.set(1, inverse, 1));
      particleMesh.setMatrixAt(slot, matrix);
      particleMesh.setColorAt(slot, SOURCE_COLOR[particle.source]);
      slot++;
    }
    for (let i = slot; i < PARTICLES; i++) particleMesh.setMatrixAt(i, HIDDEN);
    particleMesh.instanceMatrix.needsUpdate = true;
    if (particleMesh.instanceColor) particleMesh.instanceColor.needsUpdate = true;

    for (const node of classNodes.values()) node.mesh.scale.y = inverse;
  };

  // Selection
  let selection: Selection | null = null;
  let hovered: number | null = null;
  let follow: { type: 'vehicle' | 'person'; id: string } | null = null;
  const selectedHalo = flatRing(8.5, 10, 0xffffff, 0.95);
  selectedHalo.visible = false;
  scene.add(selectedHalo);

  const updateTargets = () => {
    const selectedBuilding = selection?.type === 'building' ? selection.id : null;
    for (const entry of entries.values()) {
      const id = entry.building.id;
      entry.target.copy(entry.base);
      const emphasized = emphasis.get(id);
      if (selectedBuilding === id) entry.target.lerp(ACCENT, mode === 'night' ? 0.55 : 0.7);
      else if (emphasized) entry.target.lerp(emphasized.color, emphasized.amount);
      else if (hovered === id) entry.target.lerp(ACCENT, 0.25);
    }
  };

  // Camera
  let insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
  const frame = (reference: number, max: number) => {
    const width = Math.max(1, container.clientWidth - insets.left - insets.right);
    const height = Math.max(1, container.clientHeight - insets.top - insets.bottom);
    return THREE.MathUtils.clamp(reference / (width / height), 1, max);
  };
  const near = (distance: number) => distance * frame(1.4, 2.2);

  const urbanAt = (target: Selection | FocusTarget | null) => {
    if (!target || !('id' in target)) return;
    if (target.type === 'company') {
      const org = companies.find(c => c.slug === target.id);
      if (!org) return;
      if (!org.buildingId) return { p: personAt('P05', simT) ?? { x: 80, y: 120 }, height: 4 };
      return { p: centerOf(org.buildingId), height: heightOf(buildingOf(org.buildingId)) };
    }
    if (target.type === 'merchant' || target.type === 'sensor') {
      const shop = shops.find(s => target.type === 'merchant' ? s.slug === target.id : s.sensor === target.id);
      if (!shop) return;
      const b = buildingOf(shop.buildingId);
      const p = centerOf(b.id);
      if (target.type === 'sensor') return { p: { x: p.x, y: b.footprint.y - 1 }, height: 3 };
      return { p, height: heightOf(b) };
    }
    return urbanPositions.get(target.type + ':' + target.id);
  };
  const focusUrban = (target: Selection | FocusTarget) => {
    const asset = urbanAt(target);
    if (!asset) return false;
    follow = null;
    const distance = target.type === 'company' ? 330 : target.type === 'merchant' ? 215 :
      target.type === 'sensor' ? 160 : target.type === 'park' ? 425 : target.type === 'lake' ? 295 : 102;
    const center = toWorld(asset.p, BLOCK_HEIGHT + asset.height * 0.35);
    // A steeper approach keeps street furniture visible beside tall buildings.
    const direction = camera.position.clone().sub(controls.target).setY(0).normalize();
    direction.y = target.type === 'park' ? 1.45 : 1.1;
    stage.flyToPose(center.clone().addScaledVector(direction.normalize(), near(distance)), center, 950);
    return true;
  };

  const homes = {
    city: () => {
      const s = frame(1.6, 2.6);
      return {
        position: new THREE.Vector3(240, 560, 800).multiplyScalar(s),
        target: new THREE.Vector3(10, 0, 40),
      };
    },
    layers: () => {
      const s = frame(1.4, 2.8);
      const target = new THREE.Vector3(20, 250, 80);
      return {
        position: target.clone().add(new THREE.Vector3(480, 640, 1780).multiplyScalar(s)),
        target,
      };
    },
  };
  const goHome = () => {
    follow = null;
    if (solo) {
      const y = [0, 0, LAYER.mapping, LAYER.graph, LAYER.ontology][solo];
      const target = new THREE.Vector3(0, y, solo === 1 ? HALF_D + 65 : 0);
      const distance = solo === 4 ? 860 : solo === 1 ? 1620 : 1490;
      stage.flyToPose(
        target.clone().add(new THREE.Vector3(0, 0.84, 0.57).multiplyScalar(distance * frame(1.35, 2.6))),
        target,
      );
      return;
    }
    const pose = homes[view]();
    stage.flyToPose(pose.position, pose.target);
  };
  const start = homes[view]();
  camera.position.copy(start.position);
  controls.target.copy(start.target);

  const followPoint = (): THREE.Vector3 | null => {
    if (!follow) return null;
    if (follow.type === 'vehicle') {
      const v = vehicleViewById.get(follow.id);
      return v?.active ? v.position.clone().setY(0) : null;
    }
    const p = personPoint(follow.id);
    return p ? p.setY(0) : null;
  };

  const personPoint = (id: string): THREE.Vector3 | null => {
    const state = personAt(id, simT);
    if (!state) return null;
    if (state.leg.vehicle && isRide(state.leg.mode)) {
      const v = vehicleViewById.get(state.leg.vehicle);
      if (v?.active) return v.position.clone();
    }
    const shown = shownPeople.find((p) => p.id === id);
    return shown ? shown.position.clone() : toWorld(state, groundAt(state));
  };

  const focusResult = (highlights: Highlight[]) => {
    const points: Point[] = [];
    for (const h of highlights) {
      if (h.type === 'node') points.push(nodeById.get(h.id)!);
      else if (h.type === 'vehicle') {
        const v = vehicleViewById.get(h.id);
        if (v?.active) points.push(planOf(v.position));
        if (h.trail) points.push(...h.trail);
      } else if (h.type === 'edge' && h.hit) {
        const edge = edgeById.get(h.id)!;
        points.push(nodeById.get(edge.a)!, nodeById.get(edge.b)!);
      } else if (h.type === 'shop' && h.hit) points.push(centerOf(shopById.get(h.id)!.buildingId));
      else if (h.type === 'persona') points.push(...h.path);
      else if (h.type === 'place') points.push(h.at);
      else if (h.type === 'sensor' && h.hit) points.push(sensorById.get(h.id)!.at);
      else if (h.type === 'station') points.push(STATION.at);
      else if (h.type === 'buffer') {
        points.push(
          { x: h.center.x - h.radius, y: h.center.y - h.radius },
          { x: h.center.x + h.radius, y: h.center.y + h.radius },
        );
      }
    }
    if (!points.length) return;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const center = {
      x: (Math.min(...xs) + Math.max(...xs)) / 2,
      y: (Math.min(...ys) + Math.max(...ys)) / 2,
    };
    const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    stage.flyTo(toWorld(center), near(THREE.MathUtils.clamp(extent * 1.4, 380, 1000)));
  };

  // Dynamic Ontology Operational Overlays (Emergency Ambulances, Drainage Pumps,
  // v1.1 Flood Sensors, Green-Wave Corridors, Guardrail Flash, Signal Overrides)
  let operationalOverlay: OperationalSnapshotOverlay | null = null;
  const opsGroup = new THREE.Group();
  scene.add(opsGroup);

  const opsEmergencyPickables: THREE.Object3D[] = [];
  const opsPumpPickables: THREE.Object3D[] = [];
  const opsFloodPickables: THREE.Object3D[] = [];

  const opsEmergencyViews = new Map<
    string,
    { group: THREE.Group; mesh: THREE.Mesh; beacon: THREE.Mesh; ring: THREE.Mesh; pin: Pin; x: number; y: number }
  >();
  const opsPumpViews = new Map<
    string,
    { group: THREE.Group; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; ring: THREE.Mesh; pin: Pin; x: number; y: number }
  >();
  const opsFloodViews = new Map<
    string,
    { group: THREE.Group; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; ring: THREE.Mesh; pin: Pin; x: number; y: number }
  >();
  const opsCorridorLines: Line2[] = [];
  const opsGuardrailLines: Line2[] = [];
  const opsSignalHalos: THREE.Mesh[] = [];
  let opsVersionPin: Pin | null = null;

  const vanAsset = assets.get('van');
  const ambBodyGeom = vanAsset ? vanAsset.geometry : new THREE.BoxGeometry(7.2, 3.2, 3.2);
  const ambScale = vanAsset ? 7.6 / Math.max(0.05, vanAsset.size.x) : 1;
  const pumpGeom = new THREE.CylinderGeometry(3.2, 3.8, 4.4, 16);
  const floodSensorGeom = new THREE.SphereGeometry(2.8, 16, 12);
  stage.markShared(pumpGeom);
  stage.markShared(floodSensorGeom);

  // A chat result is independent of the query marks and the approved-action overlay.
  const copilotGroup = new THREE.Group();
  opsGroup.add(copilotGroup);
  let copilotFocus: MapFocus | null = null;
  const routeLines: Line2[] = [];
  const showCopilot = (focus: MapFocus | null, fly = true) => {
    copilotFocus = focus;
    routeLines.length = 0;
    stage.removePins('pin-copilot');
    stage.disposeGroup(copilotGroup);
    delete container.dataset.highlight;
    if (focus && activeRca) showRca(null);
    markRoot.visible = !focus && !container.dataset.action && !activeRca;
    if (!focus) return;
    container.dataset.highlight = focus.tone;
    const color = { traffic:0xff4528, route:0x00dbff, green:0x00ea92, water:0x378fff }[focus.tone];
    const points: Point[] = [];
    const line = (path: Point[], width: number, tint: number, dashed = false) => {
      const l = stage.makeLine(path.map(p => toWorld(p, 4)), tint, width, 0.96, dashed);
      l.material.depthTest = false;
      l.material.fog = false;
      l.material.toneMapped = false;
      l.renderOrder = 20 + (dashed ? 2 : width < 10 ? 1 : 0);
      copilotGroup.add(l);
      return l;
    };
    const day = dayOf(focus.time);
    if (focus.person) {
      for (const path of dayRoutes(focus.person, day)) {
        const route = lane(path, 4);
        points.push(...route);
        line(route, 8, 0x003f62).renderOrder = 20;
        line(route, 5, color);
        routeLines.push(line(route, 1.6, 0xffffff, true));
      }
    }
    const people = focus.people ?? [];
    const starts: (Point & { color: number; name: string; key: string })[] = [];
    people.forEach((who, index) => {
      const id = who.key.split(':')[1];
      const tint = new THREE.Color(who.color).getHex();
      const offset = (((index * 7) % people.length) / people.length) * 18 - 9;
      const routes = dayRoutes(id, day);
      for (const path of routes) {
        const route = lane(path, offset);
        points.push(...route);
        line(route, 4.4, 0x07334a).renderOrder = 20;
        line(route, 2.6, tint);
      }
      const start = routes[0]?.[0] ?? personAt(id, focus.time);
      if (start) {
        const dot = flatRing(0, 7, tint, 1);
        dot.position.copy(toWorld(start, 5));
        dot.material.depthTest = false;
        dot.renderOrder = 24;
        copilotGroup.add(dot);
        points.push(start);
        starts.push({ ...start, color: tint, name: tr(who.zh, who.en), key: who.key });
      }
    });
    let labels = 0;
    const pinned: Point[] = [];
    for (const item of focus.items) {
      const target = parseEntityKey(item.key);
      let fixTime='';
      let p: Point | undefined = urbanAt(target)?.p;
      if (target.type === 'building') p = focus.tone === 'route' ? entrance(target.id) : centerOf(target.id);
      if (target.type === 'node') p = nodeById.get(target.id);
      if (target.type === 'edge') {
        const road = edgeById.get(target.id);
        if (!road) continue;
        const a = nodeById.get(road.a)!, b = nodeById.get(road.b)!;
        line([a,b], 10, color);
        points.push(a,b);
        p = {x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      }
      if (target.type === 'person') p = personAt(target.id, focus.time) ?? undefined;
      if (target.type === 'vehicle') {
        const vehicle = vehicleById.get(target.id);
        const fix=vehicle && vehicleFix(vehicle,focus.time);
        p=fix?.point;
        if(fix&&!fix.live)fixTime=' · '+formatTime(fix.time);
      }
      if (target.type === 'sensor') p ??= sensorById.get(target.id)?.at;
      if (target.type === 'pump') p = operationalOverlay?.drainagePumps.find(v => v.id === target.id);
      if (target.type === 'emergency') p = operationalOverlay?.emergencyVehicles.find(v => v.id === target.id);
      if (target.type === 'flood_sensor') p = operationalOverlay?.floodSensors.find(v => v.id === target.id);
      if (!p) continue;
      points.push(p);
      const radius = focus.tone === 'traffic' ? 22 : 12;
      for (const [inner, outer, tint, opacity] of [[0, radius, color, 0.35], [radius-3,radius+2,0x002c42,1],[radius-2,radius+1,color,1]]) {
        const halo = flatRing(inner,outer,tint,opacity);
        halo.position.copy(toWorld(p,4));
        halo.material.depthTest = false;
        halo.renderOrder = 24 + (tint === color ? 1 : 0);
        copilotGroup.add(halo);
      }
      if (labels >= (focus.tone === 'green' ? 12 : 5) || pinned.some(q => Math.hypot(q.x-p!.x,q.y-p!.y) < 84)) continue;
      pinned.push(p);
      const name = focus.label && !labels ? focus.label : tr(item.zh,item.en)+fixTime;
      const pin = stage.addPin(`<b>${++labels}</b>${escapeHtml(name)}`, toWorld(p, 30), 'pin-copilot', 'city');
      pin.element.dataset.entity = item.key;
    }
    for (const start of starts) {
      if (pinned.length >= 6 || pinned.some(q => Math.hypot(q.x-start.x,q.y-start.y) < 175)) continue;
      pinned.push(start);
      const pin = stage.addPin(escapeHtml(start.name), toWorld(start, 16), 'pin-copilot', 'city');
      pin.element.dataset.entity = start.key;
      pin.element.style.borderColor = '#' + start.color.toString(16).padStart(6,'0');
      pin.element.style.borderWidth = '2px';
    }
    for (const pin of pinLayer.querySelectorAll<HTMLElement>('.pin-copilot[data-entity]')) {
      pin.tabIndex = 0;
      pin.setAttribute('role', 'button');
    }
    if (!fly || !points.length) return;
    follow = null;
    const box = new THREE.Box2().setFromPoints(points.map(p => new THREE.Vector2(p.x,p.y)));
    const middle = box.getCenter(new THREE.Vector2());
    const span = box.getSize(new THREE.Vector2());
    const distance = Math.max(455, Math.max(span.x,span.y) * (focus.tone==='green' && focus.items.length>4 ? 2.55 : people.length ? 2.35 : 2.18) + 150) * frame(1,1.6);
    const center = toWorld(middle,4);
    stage.flyToPose(center.clone().add(new THREE.Vector3(0.16,0.94,0.52).normalize().multiplyScalar(distance)),center,850);
  };


  const rcaGroup = new THREE.Group();
  opsGroup.add(rcaGroup);
  let activeRca: RcaResult | null = null;
  const pulses: ((now: number) => void)[] = [];
  const rcaPoint = (key: string) => {
    const target = parseEntityKey(key);
    if (target.type === 'building') return centerOf(target.id);
    if (target.type === 'node') return nodeById.get(target.id);
    if (target.type === 'edge') {
      const road = edgeById.get(target.id);
      if (!road) return;
      const a = nodeById.get(road.a)!, b = nodeById.get(road.b)!;
      return { x: (a.x+b.x)/2, y: (a.y+b.y)/2 };
    }
    if (target.type === 'sensor') return sensorById.get(target.id)?.at ?? urbanAt(target)?.p;
    if (target.type === 'pump') return operationalOverlay?.drainagePumps.find(v => v.id === target.id);
    if (target.type === 'emergency') return operationalOverlay?.emergencyVehicles.find(v => v.id === target.id);
    if (target.type === 'flood_sensor') return operationalOverlay?.floodSensors.find(v => v.id === target.id);
    return urbanAt(target)?.p;
  };
  const rcaColor = (node: RcaNode) =>
    node.branchStatus === 'mitigated' ? 0x15803d :
    node.branchStatus !== 'confirmed' ? 0x64748b :
    node.role === 'root_cause' ? 0xdc2626 : node.role === 'propagation' ? 0xd97706 : 0x0284c7;
  const showRca = (result: RcaResult | null, fly = true) => {
    stage.removePins('pin-rca');
    stage.disposeGroup(rcaGroup);
    pulses.length = 0;
    activeRca = result;
    container.toggleAttribute('data-rca', !!result);
    markRoot.visible = !result && !copilotFocus && !container.dataset.action;
    if (!result) return;
    const anchors = new Map<string, THREE.Vector3>();
    const line = (points: THREE.Vector3[], tint: number, width: number, dashed = false) => {
      const link = stage.makeLine(points, tint, width, 0.98, dashed);
      link.material.depthTest = false;
      link.renderOrder = 30 - width;
      rcaGroup.add(link);
    };
    for (const n of result.nodes) {
      if (!n.entityKey) continue;
      const p = rcaPoint(n.entityKey);
      if (!p) continue;
      const tint = rcaColor(n);
      const base = toWorld(p, 5);
      const anchor = toWorld(p, 54);
      // Separate the gauge, pump and culvert clustered on the same road.
      if (result.caseId === 'culvert_flooding') {
        if (n.id === 'road') anchor.x -= 60;
        if (n.id === 'depth') { anchor.x -= 22; anchor.z -= 110; }
        if (n.id === 'pump') { anchor.x += 44; anchor.z += 96; }
      }
      if (result.caseId === 'footfall_surge') {
        // Counter and till share a storefront. Leader lines end at the actual anchors.
        if (n.id === 'pos') { anchor.x -= 35; anchor.z += 125; }
        if (n.id === 'entries') { anchor.x += 118; anchor.z -= 25; }
        if (n.id === 'arrivals') { anchor.x -= 42; anchor.y += 55; }
      }
      if (result.caseId === 'sensor_anomaly') {
        if (n.id === 'trees') anchor.z += 85;
        if (n.id === 'neighbors') anchor.z -= 110;
        if (n.id === 'target') anchor.x += 60;
      }
      anchors.set(n.id, anchor);
      line([base, anchor], tint, 1.8);
      const pin = stage.addPin('', anchor, 'pin-rca', 'city');
      const button = document.createElement('button');
      button.dataset.wikiJump = n.entityKey;
      const order = document.createElement('b');
      order.textContent = String(n.step);
      button.append(order, tr(n.name.zh,n.name.en));
      pin.element.append(button);
      pin.element.style.setProperty('--rca-color', '#' + new THREE.Color(tint).getHexString());
    }
    for (const e of result.edges) {
      const from = anchors.get(e.fromNodeId), to = anchors.get(e.toNodeId);
      if (!from || !to) continue;
      const muted = e.status === 'source_missing' || e.status === 'inconclusive';
      const tint = muted ? 0x64748b : e.status === 'mitigated' ? 0x15803d :
        rcaColor(result.nodes.find(n => n.id === e.fromNodeId)!);
      const mid = from.clone().lerp(to,0.5);
      mid.y += Math.min(96, from.distanceTo(to)*0.46);
      const arc = new THREE.QuadraticBezierCurve3(from, mid, to);
      const points = arc.getPoints(36);
      line(points, 0xffffff, 6, muted);
      line(points, tint, 3.5, muted);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(5,15,12),
        new THREE.MeshBasicMaterial({color:tint,depthTest:false,depthWrite:false,transparent:true}));
      arrow.renderOrder = 32;
      rcaGroup.add(arrow);
      const scale = result.caseId === 'er_congestion' ? 1 : 1.65;
      arrow.scale.setScalar(scale);
      arc.getPointAt(0.55, arrow.position);
      arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), arc.getTangentAt(0.55));
      if (!reduced && !muted) {
        const pulse = new THREE.Mesh(new THREE.SphereGeometry(3.4 * scale, 12, 8),
          new THREE.MeshBasicMaterial({color: tint, depthTest: false, depthWrite: false, transparent: true}));
        pulse.renderOrder = 33;
        rcaGroup.add(pulse);
        pulses.push(now => arc.getPointAt((now / 1850) % 1, pulse.position));
      }
    }
    if (!fly || !anchors.size) return;
    follow = null;
    const box = new THREE.Box3().setFromPoints([...anchors.values()]);
    const center = box.getCenter(new THREE.Vector3());
    const span = box.getSize(new THREE.Vector3());
    const distance = Math.max(340, Math.max(span.x, span.z)*2.35+120)*frame(1.12,2.6);
    const offset = new THREE.Vector3(0.21,0.95,0.55).normalize().multiplyScalar(distance);
    // Place the midpoint between the two drawers, accounting for the wider RCA pane.
    const right = new THREE.Vector3(offset.z, 0, -offset.x).normalize();
    const unitsPerPixel = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1,container.clientHeight);
    center.addScaledVector(right, (insets.right - insets.left) * 0.5 * unitsPerPixel);
    stage.flyToPose(center.clone().add(offset), center, 650);
  };

  // Preview geometry lives separately from the committed PGlite overlay.
  const actionGroup = new THREE.Group();
  opsGroup.add(actionGroup);
  const actionFrames: ((seconds: number) => void)[] = [];
  let resetVehicle: (() => void) | undefined;
  let actionStart = 0;
  let activeSignal: number | undefined;
  let waterPool: THREE.Mesh | undefined;
  let movingVehicle: THREE.Group | undefined;
  const showAction: CityScene['showAction'] = (proposal, status, fly = true) => {
    resetVehicle?.();
    resetVehicle = movingVehicle = waterPool = activeSignal = undefined;
    actionFrames.length = 0;
    stage.removePins('pin-action');
    stage.disposeGroup(actionGroup);
    if (proposal && activeRca) showRca(null);
    markRoot.visible = !proposal && !copilotFocus && !activeRca;
    delete container.dataset.action;
    if (!proposal) return;
    if (fly) actionStart = performance.now();
    const effect = proposal.visualEffect;
    container.dataset.action = effect.kind;
    const applied = status === 'committed';
    const protectedRoad = status === 'rejected';
    const green = 0x00ff95, danger = 0xff2947, blue = 0x008cff;
    const pin = (point: Point, name: string, detail: string, height: number, tone = 'preview') =>
      stage.addPin(`<b>${escapeHtml(name)}</b><span>${escapeHtml(detail)}</span>`,
        toWorld(point, height), 'pin-action is-' + tone, 'city');
    const ring = (point: Point, radius: number, tint: number, fill = false) => {
      const halo = flatRing(fill ? 0 : radius * 0.9, radius, tint, fill ? 0.45 : 0.98);
      halo.position.copy(toWorld(point, 2));
      halo.material.depthTest = false;
      halo.renderOrder = fill ? 16 : 18;
      actionGroup.add(halo);
      return halo;
    };
    const pulse = (point: Point, radius: number, tint: number) => {
      const wave = ring(point, radius, tint);
      actionFrames.push(s => {
        const phase = s % 1.45 / 1.45;
        wave.scale.setScalar(1 + phase * 0.6);
        wave.material.opacity = 1 - phase;
      });
    };
    const line = (points: Point[], tint: number, width: number, dashed = false) => {
      const path = stage.makeLine(points.map(p => toWorld(p, 2)), tint, width, 0.95, dashed);
      path.material.depthTest = false;
      path.renderOrder = 17;
      actionGroup.add(path);
      return path;
    };
    const hospital = centerOf(10);
    let center: Point = hospital;
    let distance = 345;
    if (effect.kind !== 'pump_active') {
      pin(hospital, tr('市立医院', 'City Hospital'), '', roofOf(buildingOf(10)) + (effect.kind === 'green_wave' ? 35 : 17), 'hospital');
    }
    switch (effect.kind) {
      case 'signal_optimized': {
        const node = nodeById.get(effect.nodeId)!;
        center = { x: (node.x + hospital.x) / 2, y: (node.y + hospital.y) / 2 };
        const tint = applied ? green : danger;
        if (applied) activeSignal = node.id;
        const glow = ring(node, 23, tint, true);
        if (applied) ring(node, 26, 0x006d48);
        ring(node, 24, tint);
        pulse(node, 24, applied ? green : 0xff9300);
        actionFrames.push(s => { glow.material.opacity = 0.35 + 0.18 * Math.sin(s * 5); });
        if (!applied) {
          line(Array.from({ length: 97 }, (_, i) => ({
            x: node.x + 34 * Math.cos(Math.PI * i / 48), y: node.y + 34 * Math.sin(Math.PI * i / 48),
          })), 0x00deff, 4, true);
        }
        const queue = applied ? proposal.afterState.queue : proposal.beforeState.queue;
        pin(node, queue == null ? term(node.name) : tr(`排队 ${queue} 辆`, `Queue · ${queue} cars`),
          '', 42, applied ? 'success' : 'danger');
        break;
      }
      case 'green_wave': {
        const ev = operationalOverlay?.emergencyVehicles.find(item => item.id === effect.vehicleId);
        const entry = opsEmergencyViews.get(effect.vehicleId);
        if (!ev || !entry) return;
        const junctions = new Set<number>();
        for (const id of effect.roadIds) {
          const edge = edgeById.get(id)!;
          junctions.add(edge.a).add(edge.b);
          const segment = [nodeById.get(edge.a)!, nodeById.get(edge.b)!];
          if (applied) {
            const glow = line(segment, 0x00b65a, 32);
            actionFrames.push(s => { glow.material.opacity = 0.32 + 0.14 * Math.sin(s * 4); });
            line(segment, 0x004025, 19).renderOrder = 18;
            line(segment, 0x00db74, 12).renderOrder = 19;
          }
          const dashes = line(segment, applied ? 0xf0fff2 : green, applied ? 4 : 8, true);
          dashes.renderOrder = 20;
          actionFrames.push(s => { dashes.material.dashOffset = s * (id === 14 ? -24 : 24); });
        }
        const nodes = [...junctions].map(id => nodeById.get(id)!);
        const bounds = new THREE.Box2().setFromPoints([ev, hospital, ...nodes].map(p => new THREE.Vector2(p.x, p.y)));
        center = bounds.getCenter(new THREE.Vector2());
        distance = Math.max(460, bounds.getSize(new THREE.Vector2()).length() * 2.35);
        const vehicle = (applied ? proposal.afterState : proposal.beforeState).emergencyVehicle as { eta_minutes: number };
        const tag = pin(ev, effect.vehicleId, `ETA ${vehicle.eta_minutes} min`, 30, applied ? 'success' : 'danger');
        if (!applied) {
          if (ev.id === 'AMB-01') {
            const jam = line([ev, { x: ev.x, y: ev.y + 52 }], danger, 15);
            actionFrames.push(s => { jam.material.opacity = 0.75 + 0.24 * Math.sin(5 * s); });
          }
          ring(ev, 17, danger, true);
          pulse(ev, 17, danger);
          break;
        }
        for (const node of nodes) {
          ring(node, 11, green);
          pulse(node, 14, green);
          const beacon = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8),
            new THREE.MeshBasicMaterial({ color: green, depthTest: false, transparent: true }));
          beacon.position.copy(toWorld(node, 6));
          beacon.renderOrder = 21;
          actionGroup.add(beacon);
        }
        // AMB-01 turns west from Central Ave, then north along Parasol to the ER entrance.
        if (ev.id !== 'AMB-01' || !effect.roadIds.includes(2) || !effect.roadIds.includes(14)) break;
        const turn = nodeById.get(2)!;
        const route = new THREE.CurvePath<THREE.Vector3>();
        const start = toWorld(ev, 1);
        const inTurn = toWorld({ x: turn.x + 11, y: turn.y }, 1);
        const outTurn = toWorld({ x: turn.x, y: turn.y + 11 }, 1);
        route.add(new THREE.LineCurve3(start, inTurn));
        route.add(new THREE.QuadraticBezierCurve3(inTurn, toWorld(turn, 1), outTurn));
        route.add(new THREE.LineCurve3(outTurn, toWorld({ x: turn.x, y: hospital.y }, 1)));
        const { group, mesh, beacon } = entry;
        movingVehicle = group;
        group.scale.setScalar(2);
        const materials = [mesh.material, beacon.material] as THREE.Material[];
        for (const mat of materials) { mat.transparent = true; mat.depthTest = false; mat.depthWrite = false; }
        mesh.renderOrder = 23;
        beacon.renderOrder = 24;
        const lamp = beacon.material as THREE.MeshBasicMaterial;
        const marker = ring(ev, 15, 0x004436);
        marker.renderOrder = 22;
        actionFrames.push(s => {
          const progress = reduced ? 1 : Math.min(1, s / 10);
          const pos = route.getPoint(progress);
          const heading = route.getTangent(progress);
          group.position.copy(pos);
          group.rotation.y = Math.atan2(-heading.z, heading.x) - Math.PI / 2;
          marker.position.copy(pos);
          tag.anchor.copy(pos).setY(32);
          beacon.scale.setScalar(0.85 + 0.18 * Math.sin(10 * s));
          lamp.color.setHex(Math.sin(7 * s) > 0 ? 0xff183a : 0x006aff);
        });
        resetVehicle = () => {
          group.position.copy(toWorld(ev, 0.35));
          group.rotation.y = 0;
          group.scale.setScalar(1);
          beacon.scale.setScalar(1);
          lamp.color.setHex(0x10b981);
          mesh.renderOrder = beacon.renderOrder = 0;
          for (const mat of materials) { mat.transparent = false; mat.depthTest = true; mat.depthWrite = true; }
        };
        break;
      }
      case 'pump_active': {
        const pump = operationalOverlay?.drainagePumps.find(item => item.id === effect.pumpId);
        if (!pump) return;
        const sensor = operationalOverlay?.floodSensors.find(item => item.id === effect.sensorId);
        const water = sensor ?? { x: pump.x - 8, y: pump.y - 25 };
        center = { x: water.x, y: water.y + 12 };
        distance = 265;
        const depth = (state: ActionProposal['beforeState']) => (state.sensors as {id: string; latest_depth_cm: number}[] | undefined)
          ?.find(s => s.id === effect.sensorId)?.latest_depth_cm ?? state.depth;
        const before = depth(proposal.beforeState), after = depth(proposal.afterState);
        const pool = ring(water, 35, blue, true);
        waterPool = pool;
        const rim = ring(water, 35, 0x38d9ff);
        const ripple = ring(water, 33, blue);
        actionFrames.push(s => {
          const phase = s % 1.6 / 1.6;
          const ratio = Number(before) > 0 ? Math.max(0.33, Number(after) / Number(before)) : 1;
          const scale = applied ? 1 - (1 - ratio) * (reduced ? 1 : Math.min(1, s / 3)) : 1;
          pool.scale.setScalar(scale);
          rim.scale.setScalar(scale);
          pool.material.opacity = 0.56 + 0.11 * Math.sin(s * 4);
          ripple.scale.setScalar(scale * (1 + phase * 0.45));
          ripple.material.opacity = 1 - phase;
        });
        ring(pump, 10, applied ? green : 0x00deff);
        if (applied) pulse(pump, 14, green);
        const level = applied ? after : before;
        const power = (applied ? proposal.afterState : proposal.beforeState).pump as { power_pct: number };
        pin(pump, pump.id, `${power.power_pct}%` + (level == null ? '' : ` · ${level} cm`),
          37, applied ? 'success' : 'water');
        break;
      }
      case 'guardrail_blocked': {
        const road = edgeById.get(effect.roadId)!;
        const a = nodeById.get(road.a)!;
        const b = nodeById.get(road.b)!;
        center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const tint = protectedRoad ? green : danger;
        const glow = line([a, b], tint, 28);
        line([a, b], tint, 11);
        actionFrames.push(s => { glow.material.opacity = 0.35 + 0.22 * Math.sin(s * 5); });
        pulse(center, 20, tint);
        ring(center, 16, tint);
        if (effect.roadId === 14 && !proposal.conforms) {
          pin(center, tr('SHACL 拦截', 'SHACL block'),
            protectedRoad ? tr('急救通道开放', 'ER route open') : tr('唯一急救通道', 'Sole ER route'),
            30, protectedRoad ? 'success' : 'danger');
        } else {
          pin(center, term(road.name), applied ? tr('已封闭', 'Closed') : tr('拟封路', 'Proposed closure'), 25);
        }
        distance = 395;
        break;
      }
    }
    if (fly) {
      follow = null;
      const target = toWorld(center, 4);
      const offset = new THREE.Vector3(-0.46, 0.87, 0.56).normalize().multiplyScalar(distance * frame(1, 2));
      stage.flyToPose(target.clone().add(offset), target, 710);
    }
  };

  const syncOperationalMeshes = (overlay: OperationalSnapshotOverlay) => {
    // Clear dynamic corridor/guardrail lines & signal halos
    for (const line of opsCorridorLines) {
      stage.disposeGroup(line);
      line.removeFromParent();
    }
    opsCorridorLines.length = 0;
    for (const line of opsGuardrailLines) {
      stage.disposeGroup(line);
      line.removeFromParent();
    }
    opsGuardrailLines.length = 0;
    for (const h of opsSignalHalos) {
      h.geometry.dispose();
      (h.material as THREE.Material).dispose();
      h.removeFromParent();
    }
    opsSignalHalos.length = 0;

    // 1. Emergency vehicles
    for (const ev of overlay.emergencyVehicles) {
      let entry = opsEmergencyViews.get(ev.id);
      if (!entry) {
        const group = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: vanAsset?.material.map ?? null,
          emissive: new THREE.Color(0x0ea5e9),
          emissiveIntensity: 0.35,
          roughness: 0.4,
        });
        const mesh = new THREE.Mesh(ambBodyGeom, mat);
        mesh.scale.setScalar(ambScale);
        mesh.rotation.y = Math.PI / 2;
        mesh.castShadow = true;
        mesh.userData.emergencyId = ev.id;
        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(1.1, 10, 8),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
        );
        beacon.position.y = 4.4;
        const ring = flatRing(5.5, 7.2, 0x38bdf8, 0.85);
        ring.position.y = 0.5;
        group.add(mesh, beacon, ring);
        opsGroup.add(group);
        opsEmergencyPickables.push(mesh);
        pickRegistry.register(mesh, () => ({ type: 'emergency', id: ev.id }));
        const pin = stage.addPin('', toWorld({ x: ev.x, y: ev.y }, 10), 'pin-hit', 'city');
        if (ev.id === 'AMB-01') pin.element.classList.add('pin-agent-asset');
        entry = { group, mesh, beacon, ring, pin, x: ev.x, y: ev.y };
        opsEmergencyViews.set(ev.id, entry);
      }
      entry.x = ev.x;
      entry.y = ev.y;
      const worldPos = toWorld({ x: ev.x, y: ev.y }, 0.35);
      entry.group.position.copy(worldPos);
      const isEnRoute = ev.status === 'en_route';
      (entry.beacon.material as THREE.MeshBasicMaterial).color.setHex(isEnRoute ? 0x10b981 : 0x38bdf8);
      (entry.ring.material as THREE.MeshBasicMaterial).color.setHex(isEnRoute ? 0x10b981 : 0x38bdf8);
      entry.pin.anchor.copy(worldPos).setY(10);
      entry.pin.element.innerHTML = `<b>${escapeHtml(ev.id)}</b><span>${escapeHtml(isEnRoute ? `ETA ${ev.etaMinutes}m` : tr('待命', 'standby'))}</span>`;
      entry.pin.shown = stage.mix < 0.5;
    }

    // 2. Drainage pumps
    for (const pump of overlay.drainagePumps) {
      let entry = opsPumpViews.get(pump.id);
      if (!entry) {
        const group = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0284c7,
          emissiveIntensity: 0.4,
          roughness: 0.45,
        });
        const mesh = new THREE.Mesh(pumpGeom, mat);
        mesh.position.y = 2.2;
        mesh.castShadow = true;
        mesh.userData.pumpId = pump.id;
        const ring = flatRing(4.8, 6.4, 0x38bdf8, 0.85);
        ring.position.y = 0.4;
        group.add(mesh, ring);
        opsGroup.add(group);
        opsPumpPickables.push(mesh);
        pickRegistry.register(mesh, () => ({ type: 'pump', id: pump.id }));
        const pin = stage.addPin('', toWorld({ x: pump.x, y: pump.y }, 11), 'pin-shop', 'city');
        if (pump.id === 'PUMP-01') pin.element.classList.add('pin-agent-asset');
        entry = { group, mesh, ring, pin, x: pump.x, y: pump.y };
        opsPumpViews.set(pump.id, entry);
      }
      entry.x = pump.x;
      entry.y = pump.y;
      const worldPos = toWorld({ x: pump.x, y: pump.y }, BLOCK_HEIGHT);
      entry.group.position.copy(worldPos);
      const active = pump.status === 'active';
      entry.mesh.material.color.setHex(active ? 0x10b981 : 0x38bdf8);
      entry.mesh.material.emissive.setHex(active ? 0x059669 : 0x0284c7);
      (entry.ring.material as THREE.MeshBasicMaterial).color.setHex(active ? 0x10b981 : 0x38bdf8);
      entry.pin.anchor.copy(worldPos).setY(BLOCK_HEIGHT + 9);
      entry.pin.element.innerHTML = `<b>${escapeHtml(pump.id)}</b><span>${pump.powerPct}%</span>`;
      entry.pin.shown = stage.mix < 0.5;
    }

    // 3. v1.1 Flood Sensors (visible ONLY when activeVersion === 'v1.1')
    const showV11 = overlay.activeVersion === 'v1.1';
    for (const fs of overlay.floodSensors) {
      let entry = opsFloodViews.get(fs.id);
      if (!entry) {
        const group = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({
          color: 0x06b6d4,
          emissive: 0x0891b2,
          emissiveIntensity: 0.8,
          roughness: 0.35,
        });
        const mesh = new THREE.Mesh(floodSensorGeom, mat);
        mesh.position.y = 7.5;
        mesh.userData.floodSensorId = fs.id;
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.45, 0.55, 7.5, 8).translate(0, 3.75, 0),
          new THREE.MeshStandardMaterial({ color: 0x94a3b8 }),
        );
        const ring = flatRing(5.5, 7.8, 0x06b6d4, 0.9);
        ring.position.y = 0.4;
        group.add(pole, mesh, ring);
        opsGroup.add(group);
        opsFloodPickables.push(mesh);
        pickRegistry.register(mesh, () => ({ type: 'flood_sensor', id: fs.id }));
        const pin = stage.addPin('', toWorld({ x: fs.x, y: fs.y }, 14), 'pin-hit', 'city');
        entry = { group, mesh, ring, pin, x: fs.x, y: fs.y };
        opsFloodViews.set(fs.id, entry);
      }
      entry.x = fs.x;
      entry.y = fs.y;
      const worldPos = toWorld({ x: fs.x, y: fs.y }, BLOCK_HEIGHT);
      entry.group.position.copy(worldPos);
      entry.group.visible = showV11 && stage.mix < 0.5;
      const isAlert = fs.latestDepthCm >= fs.alertThresholdCm;
      entry.mesh.material.color.setHex(isAlert ? 0xf43f5e : 0x06b6d4);
      entry.mesh.material.emissive.setHex(isAlert ? 0xe11d48 : 0x0891b2);
      (entry.ring.material as THREE.MeshBasicMaterial).color.setHex(isAlert ? 0xf43f5e : 0x06b6d4);
      entry.pin.anchor.copy(worldPos).setY(BLOCK_HEIGHT + 13);
      entry.pin.element.innerHTML = `<b>${escapeHtml(fs.id)}</b><span>${fs.latestDepthCm.toFixed(1)}cm</span>`;
      entry.pin.shown = showV11 && stage.mix < 0.5;
    }
    if (!showV11) {
      for (const entry of opsFloodViews.values()) {
        entry.group.visible = false;
        entry.pin.shown = false;
      }
    }

    // 4. Green-Wave Emergency Corridor lines
    for (const rid of overlay.activeCorridorRoads) {
      if (rid === overlay.guardrailFlashRoadId) continue;
      const edge = edgeById.get(rid);
      if (!edge) continue;
      const a = nodeById.get(edge.a)!;
      const b = nodeById.get(edge.b)!;
      const line = stage.makeLine([toWorld(a, 1.5), toWorld(b, 1.5)], 0x13ff91, 11, 0.98);
      opsGroup.add(line);
      opsCorridorLines.push(line);
    }

    // 5. Guardrail Protected Corridor Flash (e.g. edge:14 Hospital Lifeline)
    if (overlay.guardrailFlashRoadId !== null) {
      const edge = edgeById.get(overlay.guardrailFlashRoadId);
      if (edge) {
        const a = nodeById.get(edge.a)!;
        const b = nodeById.get(edge.b)!;
        const line = stage.makeLine([toWorld(a, 2.2), toWorld(b, 2.2)], 0xff1235, 12, 0.95);
        opsGroup.add(line);
        line.renderOrder = 15;
        line.material.depthTest = false;
        opsGuardrailLines.push(line);
      }
    }

    // 6. Optimized Signal Intersection Halos
    for (const sig of overlay.signalOverrides) {
      const node = nodeById.get(sig.intersectionId);
      if (!node) continue;
      const halo = flatRing(13, 16, 0x10b981, 0.9);
      halo.position.copy(toWorld(node, 0.45));
      opsGroup.add(halo);
      opsSignalHalos.push(halo);
    }

    // 7. 4-layer VKG stack v1.1 indicator pin
    if (opsVersionPin) {
      stage.removePins('pin-v11-layer');
      opsVersionPin = null;
    }
    if (showV11) {
      opsVersionPin = stage.addPin(
        `<b>hydro_ext (v1.1)</b><span>4 ${tr('内涝节点', 'flood sensors')}</span>`,
        new THREE.Vector3(0, LAYER.graph + 18, HALF_D * 0.78),
        'pin-entity pin-v11-layer',
        'layers',
      );
    }
  };

  // Road surfaces between blocks have no dedicated visible mesh.
  const segments = [...edgeById.values()];
  const roadSurface = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.1, 1), new THREE.MeshBasicMaterial(), segments.length);
  segments.forEach((edge, i) => {
    const a = nodeById.get(edge.a)!;
    const b = nodeById.get(edge.b)!;
    matrix.makeScale(edge.axis === 'ew' ? edge.length : GRID.street, 1, edge.axis === 'ns' ? edge.length : GRID.street);
    roadSurface.setMatrixAt(i, matrix.setPosition(toWorld({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })));
  });
  roadSurface.visible = false;
  scene.add(roadSurface);
  pickRegistry.register(roadSurface, (i) => i === undefined ? null : { type: 'edge', id: segments[i].id });

  // Picking
  const pickPerson = (event: PointerEvent): { id: string; distance: number } | null => {
    if (stage.mix >= 0.5) return null;
    const rect = stage.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    let best: { id: string; distance: number } | null = null;
    let bestPixels = 14;
    for (const person of shownPeople) {
      scratch.copy(person.position).setY(person.position.y + 2);
      const distance = scratch.distanceTo(camera.position);
      scratch.project(camera);
      if (scratch.z > 1) continue;
      const px = ((scratch.x + 1) / 2) * rect.width;
      const py = ((1 - scratch.y) / 2) * rect.height;
      const pixels = Math.hypot(px - x, py - y);
      if (pixels < bestPixels) {
        bestPixels = pixels;
        best = { id: person.id, distance };
      }
    }
    return best;
  };

  const pickAt = (event: PointerEvent): Selection | null => {
    const targets: THREE.Object3D[] = [
      ...world.buildingPickObjects,
      ...opsEmergencyPickables,
      ...opsPumpPickables,
      ...(operationalOverlay?.activeVersion === 'v1.1' ? opsFloodPickables : []),
    ];
    if (fade.traffic > 0.5 && stage.mix < 0.5) {
      for (const batch of vehicleBatches.values()) targets.push(batch.mesh);
    }
    if (stage.mix < 0.5) {
      if (fade.gis > 0.5) targets.push(...world.urbanPicks.keys(), lamps, lampPoles, signalPoles, roadSurface);
      if (fade.traffic > 0.5) targets.push(signalLamps, stopBars);
      if (fade.iot > 0.5) targets.push(envHeads, envPoles, sensors);
      if (fade.commerce > 0.5) targets.push(signs);
      if (fade.weather > 0.5) targets.push(...weatherMeshes);
      targets.push(...stopSigns.children);
    }
    const hit = stage.pick(event, targets);
    const person = pickPerson(event);
    if (person && (!hit || person.distance < hit.distance + 4)) {
      return { type: 'person', id: person.id };
    }
    return pickRegistry.resolve(hit);
  };
  const pickInfo = (event: PointerEvent): InfoTarget | null => {
    if (stage.mix < 0.5) return null;
    const hit = stage.pick(event, [...(visibleLayers.data?infoMeshes:[]), ...(visibleLayers.graph?classGroup.children:[])]);
    if (hit?.object.userData.source) return { type: 'source', id: hit.object.userData.source };
    if (hit?.object.userData.cls) return { type: 'class', name: hit.object.userData.cls };
    return null;
  };
  stage.onClick((event) => {
    const info = pickInfo(event);
    if (info) callbacks.onInfo(info);
    else callbacks.onSelect(pickAt(event));
  });
  const onPinPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const el = (event.target as HTMLElement).closest<HTMLElement>(
      '.pin-source, .pin-layer, .pin-class',
    );
    if (!el) return;
    if (el.dataset.source) callbacks.onInfo({ type: 'source', id: el.dataset.source as SourceId });
    else if (el.dataset.layer)
      callbacks.onInfo({ type: 'layer', id: el.dataset.layer as LayerKey });
    else if (el.dataset.cls) callbacks.onInfo({ type: 'class', name: el.dataset.cls });
  };
  pinLayer.addEventListener('pointerdown', onPinPointerDown);
  stage.onHover((event) => {
    const picked = pickAt(event);
    stage.canvas.style.cursor = picked || pickInfo(event) ? 'pointer' : '';
    const id = picked?.type === 'building' ? picked.id : null;
    if (id !== hovered) {
      hovered = id;
      updateTargets();
    }
  });

  // Per-frame updates
  const updateVehicles = () => {
    if (statesAtT !== simT) {
      states = statesAt(simT);
      queuesAt(simT, states);
      statesAtT = simT;
    }
    for (const batch of vehicleBatches.values()) {
      batch.activeCount = 0;
    }
    let activeLights = 0;
    const center = new THREE.Vector3();
    for (const vView of vehicleViews) {
      const state = states.get(vView.vehicle.id);
      if (!state) {
        vView.active = false;
        continue;
      }
      const direction = vView.direction.set(Math.cos(state.heading), 0, -Math.sin(state.heading));
      const position = toWorld(state);
      if (state.waiting && state.queueIndex) {
        position.addScaledVector(direction, -state.queueIndex * (vView.half * 2 + 2.6));
      }
      const moved = vView.active ? position.distanceTo(vView.position) : 0;
      vView.active = true;
      vView.position.copy(position);
      const stretchTarget = playing && moved < 240 ? Math.min(44, Math.max(0, moved - 3)) : 0;
      vView.stretch += (stretchTarget - vView.stretch) * 0.35;
      quaternion.setFromAxisAngle(UP, state.heading);
      center.copy(position).addScaledVector(direction, -vView.stretch / 2);
      matrix.compose(
        center,
        quaternion,
        scaleVector.set(
          vView.scale.x * (1 + vView.stretch / (vView.half * 2)),
          vView.scale.y,
          vView.scale.z,
        ),
      );
      const idx = vView.batch.activeCount++;
      vView.batch.activeIds[idx] = vView.vehicle.id;
      vView.batch.mesh.setMatrixAt(idx, matrix);
      const highlighted =
        markedVehicles.has(vView.vehicle.id) ||
        (selection?.type === 'vehicle' && selection.id === vView.vehicle.id);
      color.copy(vView.base);
      if (highlighted) color.lerp(ACCENT, 0.8);
      vView.batch.mesh.setColorAt(idx, color);

      const lightIdx = activeLights++;
      const lightY = vView.lightY;
      center
        .copy(position)
        .addScaledVector(direction, vView.half + 0.1)
        .setY(lightY);
      headLights.setMatrixAt(lightIdx, matrix.compose(center, quaternion, ONE));
      center
        .copy(position)
        .addScaledVector(direction, -(vView.half + vView.stretch) - 0.1)
        .setY(lightY);
      tailLights.setMatrixAt(lightIdx, matrix.compose(center, quaternion, ONE));
      tailLights.setColorAt(lightIdx, state.waiting ? BRAKE : TAIL);
    }
    for (const batch of vehicleBatches.values()) {
      batch.mesh.count = batch.activeCount;
      batch.mesh.instanceMatrix.needsUpdate = true;
      if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
    }
    headLights.count = activeLights;
    tailLights.count = activeLights;
    headLights.instanceMatrix.needsUpdate = true;
    tailLights.instanceMatrix.needsUpdate = true;
    if (tailLights.instanceColor) tailLights.instanceColor.needsUpdate = true;
    const traffic = fade.traffic;
    const vTransparent = traffic < 0.99;
    for (const mat of vehicleMaterials) {
      mat.transparent = vTransparent;
      mat.opacity = 0.07 + 0.93 * traffic;
      mat.depthWrite = traffic > 0.5;
    }
    headMaterial.opacity = tailMaterial.opacity = traffic;
    headMaterial.color.setRGB(0.9, 0.9, 0.85).lerp(color.setRGB(3, 2.7, 2.1), blend);
    tailMaterial.color.setScalar(0.75 + 1.1 * blend);
  };

  const updateSignals = () => {
    const traffic = fade.traffic;
    const blurred = playing && speed > 30;
    const glow = 1 + 1.8 * blend;
    const overrides = new Map(
      (operationalOverlay?.signalOverrides ?? []).map((s) => [s.intersectionId, s]),
    );
    signalHeads.forEach((head, i) => {
      if (activeSignal === head.node) {
        if (head.axis === 'ns') color.setRGB(0, 4, 1.4);
        else color.copy(SIGNAL_COLOR.red);
      }
      else if (traffic < 0.5) color.copy(SIGNAL_UNKNOWN);
      else if (blurred) color.copy(SIGNAL_BLUR);
      else {
        const ov = overrides.get(head.node);
        if (ov && head.axis === 'ns') {
          const phase = (((simT + (nodeById.get(head.node)!.x / 160) * 13) % 60) + 60) % 60;
          const st: SignalState = phase < ov.greenNsSec ? 'green' : phase < ov.greenNsSec + 3 ? 'yellow' : 'red';
          color.copy(SIGNAL_COLOR[st]).multiplyScalar(glow);
        } else {
          color.copy(SIGNAL_COLOR[signalState(head.node, head.axis, simT)]).multiplyScalar(glow);
        }
      }
      signalLamps.setColorAt(i, color);
      stopBars.setColorAt(i, color);
    });
    signalLamps.instanceColor!.needsUpdate = true;
    stopBars.instanceColor!.needsUpdate = true;
    stopMaterial.opacity = blurred ? 0 : 0.85 * traffic;
  };

  const updateDecor = (now: number) => {
    const gis = fade.gis;
    const gisTransparent = gis < 0.99;
    lampMaterial.color.setRGB(0.55, 0.55, 0.52).lerp(color.setRGB(4.2, 2.7, 1.1), brightnessAt(simT) / 100);
    lampMaterial.opacity = gis;
    poleMaterial.transparent = gisTransparent;
    poleMaterial.opacity = gis;
    stopPoleMaterial.opacity = gis;
    tlAsset.material.transparent = gisTransparent;
    tlAsset.material.opacity = gis;
    lamps.visible = lampPoles.visible = signalPoles.visible = gis > 0.01;
    stripeMaterial.opacity = (mode === 'night' ? 0.22 : 0.5) * gis;
    stripes.visible = gis > 0.01 && stage.mix < 0.5;
    stopSignMaterial.opacity = 0.15 + 0.85 * fade.mobility;
    stopSignMaterial.emissiveIntensity = 0.3 + 0.9 * blend;
    stopSigns.visible = stage.mix < 0.5;
    basePins.forEach((pin, i) => {
      const selected = i === city.stations.length ? selection?.type === 'park'
        : selection?.type === 'station' && selection.id === city.stations[i].id;
      pin.shown = gis > 0.5 && !selected;
    });

    const commerce = fade.commerce;
    signMaterial.opacity = commerce;
    signMaterial.emissiveIntensity = 0.25 + 1.2 * blend;
    signs.visible = commerce > 0.01;
    shops.forEach((shop, i) => {
      const building = buildingOf(shop.buildingId);
      const f = building.footprint;
      const p = toWorld({ x: f.x + f.w / 2, y: f.y + 0.6 }, roofOf(building) + 1.3);
      matrix.compose(p, quaternion.identity(), scaleVector.set(f.w * 0.7, 1, 1));
      signs.setMatrixAt(i, matrix);
    });
    signs.instanceMatrix.needsUpdate = true;

    const footfall = fade.iot;
    sensorMaterial.color.copy(SOURCE_COLOR.iot).multiplyScalar(1 + 1.4 * blend);
    sensorMaterial.opacity = footfall;
    sensors.visible = footfall > 0.01;

    for (const office of offices) {
      const ratio = presence(office.company.id, simT) / office.peak;
      office.line.material.opacity = fade.hr * (0.12 + 0.88 * ratio) * (1 - stage.mix * 0.6);
      office.line.visible = fade.hr > 0.01;
    }

    const pulse = reduced ? 0.8 : 0.65 + 0.3 * Math.sin(now / 420);
    for (const mark of eventMarks) {
      const active = simT >= mark.event.start - 600 && simT <= mark.event.end;
      const material = mark.ring.material as THREE.MeshBasicMaterial;
      material.opacity = active ? fade.community * pulse : 0;
      mark.ring.visible = active && fade.community > 0.01;
      mark.pin.shown = active && fade.community > 0.5;
    }
  };

  const updateSensors = (now: number, dt: number) => {
    const minute = Math.floor(simT / 60);
    if (minute !== readingMinute) {
      readingMinute = minute;
      readings = new Map(ENV_SENSORS.map((sensor) => [sensor.id, readingAt(sensor, simT)]));
    }
    const iot = fade.iot;
    const glow = 1 + 1.4 * blend;
    ENV_SENSORS.forEach((sensor, i) => {
      const base = sensorBase(sensor);
      const height = POLE_HEIGHT[sensor.mount];
      const p = toWorld(sensor.at, base);
      envPoles.setMatrixAt(
        i,
        matrix.compose(p, quaternion.identity(), scaleVector.set(1, height, 1)),
      );
      const head = sensorHeads
        .get(sensor.id)!
        .copy(p)
        .setY(base + height + 1.6);
      envHeads.setMatrixAt(i, matrix.makeTranslation(head.x, head.y, head.z));
      const reading = readings.get(sensor.id);
      if (reading && iot > 0.5) temperatureColor(reading.temperature, color).multiplyScalar(glow);
      else color.setRGB(0.35, 0.37, 0.4);
      envHeads.setColorAt(i, color);
    });
    envPoles.instanceMatrix.needsUpdate = true;
    envHeads.instanceMatrix.needsUpdate = true;
    envHeads.instanceColor!.needsUpdate = true;
    envPoleMaterial.opacity = envHeadMaterial.opacity = 0.12 + 0.88 * iot;
    envPoleMaterial.depthWrite = envHeadMaterial.depthWrite = iot > 0.5;
    envPoles.visible = envHeads.visible = stage.mix < 0.98;

    const weather = fade.weather;
    stationMaterial.opacity = 0.12 + 0.88 * weather;
    stationMaterial.depthWrite = weather > 0.5;
    stationPin.shown = selection?.type !== 'weather' && weather > 0.5 && !marks.has('station');
    if (!reduced) cups.rotation.y += windAt(simT) * weather * dt * 0.8;

    const heatTarget = heatOn && iot > 0.5 ? 1 - stage.mix : 0;
    heatMaterial.opacity += (heatTarget - heatMaterial.opacity) * (reduced ? 1 : damp(4, dt));
    heatPlane.visible = heatMaterial.opacity > 0.01;
    if (heatPlane.visible && minute !== heatMinute) {
      heatMinute = minute;
      drawHeat();
    }
    void now;
  };

  const updatePedestrians = () => {
    const visible = stage.mix < 0.5;
    for (const batch of pedestrianBatches) batch.mesh.visible = visible;
    umbrellas.visible = visible;
    if (!visible) return;
    const umbrellaShare = rainVisual * 0.9;
    const selectedPerson = selection?.type === 'person' ? selection.id : null;
    shownPeople.length = 0;
    for (const batch of pedestrianBatches) batch.activeCount = 0;

    let n = 0;
    let umbrellaCount = 0;
    for (const p of pedestriansAt(simT)) {
      if (n >= PEDESTRIANS) break;
      if (avatarShown.has(p.person)) continue;
      const trait = traitsOf(p.person);
      const batch = pedestrianBatches[trait.variant];
      if (batch.activeCount >= PED_BATCH_CAP) continue;

      const spread = p.leg.mode === 'wait' ? 2.6 : 1.2;
      const atPos = { x: p.x + trait.dx * spread, y: p.y + trait.dy * spread };
      const bob =
        p.leg.mode === 'walk' || p.leg.mode === 'run' || p.leg.mode === 'stroll'
          ? Math.abs(Math.sin(simT * 4.2 + trait.umbrella * 6.28)) * 0.18
          : 0;
      const position = toWorld(atPos, groundAt(atPos) + bob);
      const heading = pedHeading(p);
      quaternion.setFromAxisAngle(UP, heading);
      scaleVector.setScalar(batch.scale);
      matrix.compose(position, quaternion, scaleVector);

      const idx = batch.activeCount++;
      batch.mesh.setMatrixAt(idx, matrix);
      batch.mesh.setColorAt(idx, p.person === selectedPerson ? ACCENT : trait.color);

      if (trait.umbrella < umbrellaShare) {
        umbrellas.setMatrixAt(umbrellaCount, matrix.makeTranslation(position.x, position.y, position.z));
        umbrellas.setColorAt(umbrellaCount, trait.umbrellaColor);
        umbrellaCount++;
      }
      shownPeople.push({ id: p.person, position });
      n++;
    }
    for (const batch of pedestrianBatches) {
      batch.mesh.count = batch.activeCount;
      batch.material.emissive.setScalar(0.18 * blend);
      batch.mesh.instanceMatrix.needsUpdate = true;
      if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
    }
    shownCount = n;
    umbrellas.count = umbrellaCount;
    umbrellaMaterial.emissive.setScalar(0.18 * blend);
    umbrellas.instanceMatrix.needsUpdate = true;
    umbrellas.instanceColor!.needsUpdate = true;
  };

  const updateAvatars = () => {
    const known = Math.max(fade.hr, fade.community);
    const groups = new Map<string, { members: typeof avatars; building?: Building }>();
    avatarShown.clear();
    for (const avatar of avatars) {
      avatar.pin.shown = false;
      const state = personAt(avatar.person.id, simT);
      const showing = detail && known > 0.5 && state !== null && state.leg.mode !== 'home';
      if (showing) avatarShown.add(avatar.person.id);
      const riding = showing && isRide(state!.leg.mode);
      avatar.body.visible = showing && state!.leg.mode !== 'metro' && !riding;
      avatar.ring.visible = showing && state!.leg.mode !== 'metro';
      if (!showing || !state) continue;
      const building = riding ? undefined : buildingAt(state);
      const height = building
        ? roofOf(building)
        : !riding && pointInPolygon(state, park.area)
          ? BLOCK_HEIGHT
          : 0.2;
      const p = toWorld(state, height);
      avatar.body.position.copy(p);
      avatar.ring.position.copy(p).setY(height + 0.3);
      avatar.ring.scale.setScalar(
        (markedPersonas.has(avatar.person.id) ? 1.6 : 1) * (riding ? 1.9 : 1),
      );
      avatar.pin.anchor.copy(p).setY(height + (riding ? 18 : 14));
      const key = building
        ? `b${building.id}`
        : `${Math.round(state.x / 12)},${Math.round(state.y / 12)}`;
      const group = groups.get(key) ?? { members: [], building };
      group.members.push(avatar);
      groups.set(key, group);
    }
    for (const { members, building } of groups.values()) {
      const lead = members[0];
      lead.pin.shown = true;
      const hosting = eventMarks.some(
        (mark) =>
          mark.ring.visible &&
          mark.event.venue.kind === 'building' &&
          mark.event.venue.id === building?.id,
      );
      lead.pin.element.classList.toggle('is-stacked', hosting);
      lead.pin.element.classList.toggle(
        'is-hit',
        members.some((member) => markedPersonas.has(member.person.id)),
      );
      const leg = personAt(lead.person.id, simT)!.leg;
      const plate =
        leg.vehicle && isRide(leg.mode) && fade.traffic > 0.5
          ? tr(
              `（${vehicleViewById.get(leg.vehicle)!.vehicle.plate}）`,
              ` (${term(vehicleViewById.get(leg.vehicle)!.vehicle.plate)})`,
            )
          : '';
      const activity = `${leg.label}${plate}`;
      const label = `${members.map((m) => `<i style="--c:${m.person.color}"></i>`).join('')}<b>${members
        .map((m) => escapeHtml(term(m.person.name!)))
        .join(tr('、', ', '))}</b><span>${escapeHtml(activity)}</span>`;
      if (label !== lead.label) {
        lead.label = label;
        lead.pin.element.innerHTML = label;
      }
    }
  };

  const updateBusPins = () => {
    const show = fade.mobility > 0.5 && fade.traffic > 0.5 && stage.mix < 0.4;
    for (const entry of busPins) {
      const vView = vehicleViewById.get(entry.vehicle.id)!;
      entry.pin.shown = show && vView.active;
      if (!entry.pin.shown) continue;
      entry.pin.anchor.copy(vView.position).setY(14);
      const load = busLoad(entry.vehicle.id, simT);
      const text = `<b>${escapeHtml(term(entry.vehicle.plate))}</b><span>${tr(`${load} 人`, `${load} on board`)}</span>`;
      if (text !== entry.text) {
        entry.text = text;
        entry.pin.element.innerHTML = text;
      }
    }
  };

  const updateMarks = (now: number) => {
    for (const mark of marks.values()) {
      const appear = reduced ? 1 : easeOut(clamp01((now - mark.born) / 700));
      const h = mark.highlight;
      if (mark.pulse) {
        const p = reduced ? 0.5 : (now / 2200) % 1;
        mark.pulse.scale.setScalar(h.type === 'buffer' ? 0.15 + p * 0.85 : 1 + p * 0.9);
        (mark.pulse.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - p);
      }
      if (h.type === 'node' || h.type === 'buffer') {
        mark.group.children.forEach((child) => {
          if (child !== mark.pulse) child.scale.setScalar(Math.max(appear, 0.001));
        });
      }
      if (h.type === 'vehicle' && mark.halo) {
        const v = vehicleViewById.get(h.id);
        mark.halo.visible = Boolean(v?.active);
        if (v?.active) {
          mark.halo.position.copy(v.position).setY(0.4);
          if (mark.pins[0]) mark.pins[0].anchor.copy(v.position).setY(18);
        }
        if (mark.pins[0]) mark.pins[0].shown = Boolean(v?.active);
      }
      if (h.type === 'sensor') {
        const head = sensorHeads.get(h.id)!;
        if (mark.pins[0]) mark.pins[0].anchor.copy(head).setY(head.y + 8);
        const base = sensorBase(sensorById.get(h.id)!) + 0.4;
        for (const child of mark.group.children) child.position.y = base;
      }
      if (h.type === 'shop' && mark.bars) {
        const building = buildingOf(mark.bars.shop.buildingId);
        const roof = roofOf(building);
        const center = toWorld(rectCenter(building.footprint), roof);
        const [today, baseline] = mark.bars.target;
        const k = reduced ? 1 : 0.12;
        const unit = BAR_HEIGHT / Math.max(1, today, baseline);
        for (const [mesh, value, dx] of [
          [mark.bars.today, today, 3.2],
          [mark.bars.baseline, baseline, -3.2],
        ] as const) {
          const height = Math.max(0.001, value * unit * appear);
          mesh.scale.y += (height - mesh.scale.y) * k;
          mesh.position.set(center.x + dx, roof + 0.2, center.z);
        }
        if (mark.pins[0]) {
          mark.pins[0].anchor.set(center.x, roof + BAR_HEIGHT + 10, center.z);
        }
      }
    }
  };

  const applyLayerPalette = () => {
    const palette = PALETTE[mode];
    planeMaterials[1].color.set(mode === 'night' ? 0xffffff : 0x24303a);
    outlineLines[1].material.color.set(mode === 'night' ? 0xffffff : 0x24303a);
    for (const line of outlineLines) {
      line.material.opacity = palette.outlineOpacity;
      line.material.linewidth = mode === 'night' ? 1.4 : 1.8;
    }
    for (const node of classNodes.values()) {
      node.mesh.material.emissiveIntensity = mode === 'night' ? 1.2 : 0.6;
    }
    for (const entry of relationLines.values()) entry.line.material.color.set(palette.ink);
    syncPillars();
  };

  const setPalette = (next: Mode) => {
    mode = next;
    applyLayerPalette();
    clearGraph();
    syncGraph(false, performance.now() - 10000);
  };

  const wikiCard = container.querySelector<HTMLElement>('[data-city-card]')!;
  const wideScreen = window.matchMedia('(min-width: 1450px)');
  let selectedPersonPin: Pin | undefined;
  const physicalRoot = new THREE.Group();
  for (const child of [...scene.children]) {
    if (child !== layerRoot && !(child instanceof THREE.Light) && child !== camera) physicalRoot.add(child);
  }
  scene.add(physicalRoot);
  const isolate = (id: SoloLayer) => {
    solo = id;
    visibleLayers = layerMask(id);
    container.dataset.solo = String(id ?? '');
    physicalRoot.visible = !id;
    sheets.forEach((sheet, i) => sheet.forEach((mesh) => (mesh.visible = !id || id === i + 2)));
    infoMeshes.forEach((mesh) => (mesh.visible = visibleLayers.data));
    pillars.forEach((p) => (p.pin.shown = visibleLayers.data));
    classGroup.visible = relationRoot.visible = visibleLayers.graph;
    actionsGroup.visible = visibleLayers.ontology;
    particleMesh.visible = visibleLayers.connectors;
    actionPins.forEach((pin) => (pin.shown = visibleLayers.ontology));
    mappingPins.forEach((pin) => (pin.shown = id === 2));
    layerPins.forEach(({ pin }, i) => {
      pin.shown = visibleLayers[pin.element.dataset.layer as LayerKey];
      pin.anchor.copy(layerPinDefs[i].pos);
      if (id === 3) pin.anchor.set(-330, LAYER.graph, -HALF_D + 35);
    });
  };
  stage.onFrame((now, dt) => {
    frameCount++;
    // Match the space reserved by the docked dossier. The projection is
    // shared by WebGL, screen picking and the DOM labels.
    if (!reduced) for (const route of routeLines) route.material.dashOffset = -now / 52;
    const consoleOpen = container.parentElement!.classList.contains('copilot-on') && window.innerWidth > 1080;
    const docked = !consoleOpen && view === 'city' && wideScreen.matches &&
      wikiCard.matches('.is-linked-wiki:not([hidden], .is-dragged, .is-collapsed)');
    if (docked || consoleOpen) {
      const w = container.clientWidth, h = container.clientHeight;
      const top = selection?.type === 'building' || selection?.type === 'person' ? -70 : 0;
      const left = consoleOpen ? 68 : -244;
      if (w && h && (!camera.view?.enabled || camera.view.width !== w || camera.view.height !== h || camera.view.offsetY !== top || camera.view.offsetX !== left)) {
        camera.setViewOffset(w, h, left, top, w, h);
      }
    } else if (camera.view?.enabled) camera.clearViewOffset();
    const t0 = performance.now();
    controls.target.x = THREE.MathUtils.clamp(controls.target.x, -560, 560);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, -440, 520);
    controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0, solo?650:320);

    const targetMix = view === 'layers' ? 1 : 0;
    if (stage.mix !== targetMix) {
      stage.mix = reduced ? targetMix : stage.mix + (targetMix - stage.mix) * damp(5, dt);
      if (Math.abs(stage.mix - targetMix) < 0.002) stage.mix = targetMix;
    }
    const mix = stage.mix;
    layerRoot.visible = view==='layers' && mix > 0.01;
    layerRoot.scale.y = Math.max(mix, 0.001);
    for (const material of planeMaterials) material.opacity = PALETTE[mode].planeOpacity * mix;
    buildingScale = 1 - (1 - FLAT) * mix;
    world.setBuildingScale(buildingScale);

    const k = reduced ? 1 : damp(5, dt);
    for (const source of SOURCES) {
      const goal = enabled.has(source.id) ? 1 : 0;
      fade[source.id] += (goal - fade[source.id]) * k;
      if (Math.abs(goal - fade[source.id]) < 0.002) fade[source.id] = goal;
    }
    world.setOpacity(0.1 + 0.9 * fade.gis);

    const weatherOn = fade.weather;
    rainVisual = rainAt(simT) * weatherOn;
    const storm = stormAt(simT) * weatherOn;
    const fog = fogAt(simT) * weatherOn;
    const cloud = cloudAt(simT) * weatherOn;
    const wetness = wetnessAt(simT) * fade.weather;
    if (Math.abs(wetness - wet) > 0.002) {
      wet = wetness;
      world.setWetness(wet);
    }
    const nextBlend = clamp01(darkness(simT) + 0.3 * rainVisual + 0.15 * storm);
    if (Math.abs(nextBlend - blend) > 0.003) {
      blend = nextBlend;
      world.applyBlend(blend);
      cityEnv.setIntensity(0.22 - 0.12 * blend);
      stage.bloom.strength *= 0.5;
      lighting.sun = stage.sun.intensity;
      lighting.hemi = stage.hemi.intensity;
      lighting.bloom = stage.bloom.strength;
      lighting.background.copy(scene.background as THREE.Color);
      updateTargets();
      const nextMode: Mode = blend > 0.5 ? 'night' : 'day';
      if (nextMode !== mode) setPalette(nextMode);
    }

    if (storm > 0.5 && !reduced && mix < 0.5 && now > lightning.next) {
      lightning.flash = 1;
      lightning.echo = now + 140;
      lightning.next = now + 1800 + Math.random() * 4200;
    }
    if (lightning.echo && now > lightning.echo) {
      lightning.flash = Math.max(lightning.flash, 0.7);
      lightning.echo = 0;
    }
    lightning.flash *= Math.exp(-dt * 9);
    const flash = lightning.flash;
    const dim = 1 - mix;
    stage.sun.intensity = lighting.sun * (1 - 0.7 * cloud * dim) * (1 - 0.5 * fog * dim);
    stage.hemi.intensity = lighting.hemi * (1 - 0.15 * cloud * dim) + 2.6 * flash;
    stage.bloom.strength = lighting.bloom + 0.5 * flash;
    const background = scene.background as THREE.Color;
    background
      .copy(lighting.background)
      .lerp(color.set(0xa9b2b9).lerp(OVERCAST_NIGHT, blend), (0.45 * cloud + 0.6 * fog) * dim)
      .lerp(FLASH, 0.45 * flash);
    stage.fog.color.copy(background);
    const distance = camera.position.distanceTo(controls.target);
    const haze = rainVisual * dim;
    const density = fog * dim;
    stage.fog.near = Math.max(
      10,
      (distance + 250 + 500 * mix) * (1 - 0.45 * haze) - density * (distance + 100),
    );
    stage.fog.far = Math.max(
      stage.fog.near + 200,
      (distance + 2200 + 1200 * mix) * (1 - 0.3 * haze) - density * 1900,
    );

    rain.visible = rainVisual > 0.01 && mix < 0.5;
    if (rain.visible) {
      rainMaterial.uniforms.uTime.value = reduced ? 0 : now / 1000;
      rainMaterial.uniforms.uOpacity.value =
        rainVisual * (0.55 - 0.15 * blend + 0.25 * storm) * (1 - mix * 2);
      rainMaterial.uniforms.uSpread.value = waterPool ? 0.35 : 1;
      rainMaterial.uniforms.uWind.value = windAt(simT);
      (rainMaterial.uniforms.uColor.value as THREE.Color)
        .setRGB(0.42, 0.5, 0.6)
        .lerp(color.setRGB(0.65, 0.75, 0.95), blend);
      (rainMaterial.uniforms.uCenter.value as THREE.Vector3).copy(controls.target);
    }

    updateDecor(now);
    updateSensors(now, dt);
    updateSignals();
    updateVehicles();
    updateAvatars();
    updatePedestrians();
    updateBusPins();
    updateMarks(now);
    opsGroup.visible = stage.mix < 0.5;
    const elapsed = reduced ? 0.4 : Math.max(0, now - actionStart) / 1000;
    for (const pulse of pulses) pulse(now);
    for (const update of actionFrames) update(elapsed);
    if (!reduced && opsGroup.visible) {
      const pulse = 1 + 0.16 * Math.sin(now / 260);
      for (const entry of opsEmergencyViews.values()) entry.ring.scale.setScalar(pulse);
      for (const entry of opsPumpViews.values()) entry.ring.scale.setScalar(pulse);
      for (const entry of opsFloodViews.values()) {
        if (entry.group.visible) entry.ring.scale.setScalar(pulse);
      }
      for (const line of opsGuardrailLines) {
        line.material.opacity = 0.74 + 0.26 * Math.abs(Math.sin(now / 180));
      }
    }
    if (layerRoot.visible) updateGraph(now, dt);

    const asset = urbanAt(selection);
    if (asset && mix < 0.5) {
      const lake = selection?.type === 'lake';
      const radius = selection?.type === 'park' ? 21 : Math.max(4.5, asset.height * 0.58);
      selectedHalo.visible = true;
      selectedHalo.position.copy(toWorld(asset.p, BLOCK_HEIGHT + 0.26));
      selectedHalo.scale.set(lake ? park.lake.rx / 9.5 : radius / 10, lake ? park.lake.ry / 9.5 : radius / 10, 1);
      selectedHalo.material.color.set(blend > 0.5 ? 0x69faff : 0x0068c9);
    } else if (selection?.type === 'vehicle') {
      const v = vehicleViewById.get(selection.id);
      selectedHalo.visible = Boolean(v?.active) && fade.traffic > 0.5;
      if (v?.active) selectedHalo.position.copy(v.position).setY(0.5);
      selectedHalo.scale.setScalar(1);
      (selectedHalo.material as THREE.MeshBasicMaterial).color.set(PALETTE[mode].ink);
    } else if (selection?.type === 'person' && mix < 0.5) {
      const p = personPoint(selection.id);
      const state = personAt(selection.id, simT);
      const riding = Boolean(state?.leg.vehicle && isRide(state.leg.mode));
      const indoor = state?.leg.building !== undefined && !riding;
      if (selectedPersonPin) {
        selectedPersonPin.shown = !!p;
        if (p) selectedPersonPin.anchor.copy(p).setY(indoor ? roofOf(buildingOf(state!.leg.building!)) + 10 : p.y + 9);
      }
      selectedHalo.visible = Boolean(p) && !indoor;
      if (p) selectedHalo.position.copy(p).setY(p.y + 0.4);
      selectedHalo.scale.setScalar(riding ? 1 : 0.45);
      (selectedHalo.material as THREE.MeshBasicMaterial).color.set(PALETTE[mode].ink);
    } else {
      selectedHalo.visible = false;
    }

    const followed = view === 'city' ? followPoint() : null;
    if (followed) {
      const delta = followed
        .sub(controls.target)
        .setY(0)
        .multiplyScalar(reduced ? 1 : damp(2.5, dt));
      controls.target.add(delta);
      camera.position.add(delta);
    }

    world.update();
    lastFrameMs = performance.now() - t0;
  });

  world.applyMode(mode);
  syncPillars();
  applyLayerPalette();
  container.dataset.view = view;

  let selectionInfo: SelectionInfo | null = null;
  let queryClasses: string[] = [];
  let querySubclass: [string, string][] = [];
  const syncSelectionClass = () => {
    const cls = selectionInfo?.cls;
    const classes = cls && !queryClasses.includes(cls) ? [...queryClasses, cls] : queryClasses;
    if (syncClasses(classes, querySubclass)) clearGraph();
  };

  const refreshSelectionEntity = () => {
    const selected = selectionInfo?.selection;
    const shop = selected?.type === 'merchant' ? shops.find(s => s.slug === selected.id) : undefined;
    const company = selected?.type === 'company' ? companies.find(c => c.slug === selected.id) : undefined;
    if(selected && ['event','time','doc','action-type','action'].includes(selected.type)){selectionEntity=null;return;}
    selectionEntity = selectionInfo
      ? {
          key: 'sel',
          kind:
            selectionInfo.selection.type === 'merchant' ? 'shop' :
            selectionInfo.selection.type === 'node'
              ? 'intersection'
              : selectionInfo.selection.type === 'edge'
                ? 'road'
                : selectionInfo.selection.type as FusionEntity["kind"],
          ref: shop?.id ?? company?.id ?? selectionInfo.selection.id,
          label: selectionInfo.label,
          cls: selectionInfo.cls,
          sources: selectionInfo.sources,
          hit: true,
        }
      : null;
  };

  let activeTourMarkerPin: Pin | null = null;

  const scene3d: CityScene = {
    setTime(t, isPlaying, nextSpeed) {
      simT = t;
      playing = isPlaying;
      speed = nextSpeed;
    },
    setSources(sources) {
      enabled = new Set(sources);
      syncPillars();
    },
    setDetail(value) {
      detail = value;
    },
    setNightView(value) {
      nightView = value;
    },
    showAction,
    showRca,
    showCopilot,
    setOperationalOverlay(overlay) {
      const changed = operationalOverlay?.activeVersion !== overlay.activeVersion || !operationalOverlay;
      operationalOverlay = overlay;
      syncOperationalMeshes(overlay);
      if (changed && activeRca) showRca(activeRca, false);
    },
    showResult(result, fresh) {
      const now = performance.now();
      currentEntities = result.entities;
      currentRelations = result.relations;
      syncMarks(result.highlights, fresh, now);
      queryClasses = result.classes;
      querySubclass = result.subclass;
      syncSelectionClass();
      syncGraph(fresh, now);
      if (fresh && view === 'city' && !activeRca) {
        follow = null;
        focusResult(result.highlights);
      }
      updateTargets();
    },
    select(info) {
      const chatting = container.parentElement!.classList.contains('copilot-on');
      const prevSelection = selection;
      const selectionChanged =
        Boolean(info) &&
        (!prevSelection ||
          prevSelection.type !== info!.selection.type ||
          prevSelection.id !== info!.selection.id);
      selectionInfo = info;
      syncSelectionClass();
      selection = info?.selection ?? null;
      stage.removePins('pin-selected');
      selectedPersonPin = undefined;
      const asset = urbanAt(selection);
      if (info && asset) {
        stage.addPin(escapeHtml(info.label), toWorld(asset.p, BLOCK_HEIGHT + asset.height + 9), 'pin-selected', 'city');
        if (selectionChanged && view === 'city') focusUrban(info.selection);
      } else if (info?.selection.type === 'building') {
        const building = buildingOf(info.selection.id);
        if (chatting || !emphasis.has(building.id) || wikiCard.classList.contains('is-linked-wiki')) {
          stage.addPin(
            escapeHtml(info.label),
            toWorld(rectCenter(building.footprint), roofOf(building) + 10),
            'pin-selected',
            'city',
          );
        }
        if (selectionChanged && view === 'city') {
          follow = null;
          stage.flyTo(toWorld(rectCenter(building.footprint)), near(400));
        }
      } else if (info?.selection.type === 'sensor') {
        const sensor = sensorById.get(info.selection.id)!;
        stage.addPin(
          escapeHtml(info.label),
          sensorHeads
            .get(sensor.id)!
            .clone()
            .setY(sensorHeads.get(sensor.id)!.y + 8),
          'pin-selected',
          'city',
        );
        if (selectionChanged && view === 'city') {
          follow = null;
          stage.flyTo(toWorld(sensor.at), near(320));
        }
      } else if (info?.selection.type === 'node' || info?.selection.type === 'edge') {
        const p =
          info.selection.type === 'node'
            ? nodeById.get(info.selection.id)!
            : (() => {
                const edge = edgeById.get(info.selection.id)!;
                const a = nodeById.get(edge.a)!;
                const b = nodeById.get(edge.b)!;
                return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
              })();
        if (chatting || !marks.has(`${info.selection.type}:${info.selection.id}`)) {
          stage.addPin(escapeHtml(info.label), toWorld(p, 16), 'pin-selected', 'city');
        }
        if (selectionChanged && view === 'city') {
          follow = null;
          stage.flyTo(toWorld(p), near(340));
        }
      } else if (info?.selection.type === 'vehicle' && view === 'city') {
        follow = { type: 'vehicle', id: info.selection.id };
        const v = vehicleViewById.get(info.selection.id);
        if (selectionChanged && v?.active) stage.flyTo(v.position.clone().setY(0), near(300));
      } else if (info?.selection.type === 'person' && view === 'city') {
        selectedPersonPin = stage.addPin(escapeHtml(info.label), new THREE.Vector3(), 'pin-selected', 'city', false);
        const changed = follow?.type !== 'person' || follow.id !== info.selection.id;
        follow = { type: 'person', id: info.selection.id };
        const p = followPoint();
        if (selectionChanged && p && changed && camera.position.distanceTo(controls.target) > 420) {
          stage.flyTo(p, near(260));
        }
      } else if (info?.selection.type === 'pump' && view === 'city') {
        const pump = operationalOverlay?.drainagePumps.find((p) => p.id === info.selection.id);
        if (chatting && pump) stage.addPin(escapeHtml(info.label), toWorld(pump, 15), 'pin-selected', 'city');
        if (selectionChanged && pump) {
          follow = null;
          stage.flyTo(toWorld({ x: pump.x, y: pump.y }), near(320));
        }
      } else if (info?.selection.type === 'emergency' && view === 'city') {
        const ev = operationalOverlay?.emergencyVehicles.find((e) => e.id === info.selection.id);
        if (chatting && ev) stage.addPin(escapeHtml(info.label), toWorld(ev, 15), 'pin-selected', 'city');
        if (selectionChanged && ev) {
          follow = null;
          stage.flyTo(toWorld({ x: ev.x, y: ev.y }), near(320));
        }
      } else if (info?.selection.type === 'flood_sensor' && view === 'city') {
        const fs = operationalOverlay?.floodSensors.find((f) => f.id === info.selection.id);
        if (chatting && fs) stage.addPin(escapeHtml(info.label), toWorld(fs, 15), 'pin-selected', 'city');
        if (selectionChanged && fs) {
          follow = null;
          stage.flyTo(toWorld({ x: fs.x, y: fs.y }), near(320));
        }
      } else if (!info) {
        follow = null;
      }
      refreshSelectionEntity();
      if (graphNodes.has('sel')) removeGraphNode('sel');
      syncGraph(false, performance.now() - (reduced ? 10000 : 0));
      updateTargets();
    },
    focus(target) {
      follow = null;
      if (view !== 'city') return;
      if (focusUrban(target)) return;
      switch (target.type) {
        case 'node':
          stage.flyTo(toWorld(nodeById.get(target.id)!), near(340));
          break;
        case 'edge': {
          const edge = edgeById.get(target.id)!;
          const a = nodeById.get(edge.a)!;
          const b = nodeById.get(edge.b)!;
          stage.flyTo(toWorld({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), near(400));
          break;
        }
        case 'building':
          stage.flyTo(toWorld(centerOf(target.id)), near(380));
          break;
        case 'point':
          stage.flyTo(toWorld(target.at), near(420));
          break;
        case 'sensor':
          stage.flyTo(toWorld(sensorById.get(target.id)!.at), near(340));
          break;
        case 'pump': {
          const p = operationalOverlay?.drainagePumps.find((x) => x.id === target.id);
          if (p) stage.flyTo(toWorld({ x: p.x, y: p.y }), near(320));
          break;
        }
        case 'emergency': {
          const e = operationalOverlay?.emergencyVehicles.find((x) => x.id === target.id);
          if (e) stage.flyTo(toWorld({ x: e.x, y: e.y }), near(320));
          break;
        }
        case 'flood_sensor': {
          const fs = operationalOverlay?.floodSensors.find((x) => x.id === target.id);
          if (fs) stage.flyTo(toWorld({ x: fs.x, y: fs.y }), near(320));
          break;
        }
        case 'vehicle':
        case 'person':
        case 'persona': {
          follow = { type: target.type === 'vehicle' ? 'vehicle' : 'person', id: target.id };
          const p = followPoint();
          if (p) stage.flyTo(p, near(300));
          else if (target.type === 'person') {
            const last = itinerary(target.id, dayOf(simT)).filter(l => l.start <= simT && l.building).at(-1);
            if (last?.building) stage.flyTo(toWorld(centerOf(last.building)), near(320));
          }
          break;
        }
      }
    },
    getSoloLayer:()=>solo,
    setSoloLayer(id) { isolate(view==='layers'?id:null); goHome(); },
    setPaused(value) {
      if (value) stage.cancelFlight();
      stage.setPaused(value);
      if (!value) stage.resize();
    },
    setView(next) {
      if (next === view) return;
      isolate(null);
      view = next;
      container.dataset.view = view;
      goHome();
      if (view === 'layers') {
        clearGraph();
        syncGraph(true, performance.now());
      }
    },
    resetView: goHome,
    tour(step) {
      stage.removePins('pin-marker');
      activeTourMarkerPin = null;
      if (!step) return;
      let anchor: THREE.Vector3 | null = null;
      if (step.focus) {
        scene3d.focus(step.focus);
        const f = step.focus;
        anchor =
          f.type === 'node'
            ? toWorld(nodeById.get(f.id)!, 12)
            : f.type === 'building'
              ? toWorld(centerOf(f.id), heightOf(buildingOf(f.id)) + 8)
              : f.type === 'sensor'
                ? toWorld(sensorById.get(f.id)!.at, 20)
                : f.type === 'point'
                  ? toWorld(f.at, 10)
                  : null;
      } else if (step.layer) {
        follow = null;
        const s = frame(1.4, 2.8);
        const poses: Record<
          LayerKey,
          { target: THREE.Vector3; offset: THREE.Vector3; mark: THREE.Vector3 }
        > = {
          data: {
            target: new THREE.Vector3(0, 20, HALF_D + 70),
            offset: new THREE.Vector3(160, 300, 760),
            mark: new THREE.Vector3(0, PILLAR_TOP, HALF_D + 70),
          },
          mapping: {
            target: new THREE.Vector3(0, LAYER.mapping - 40, 60),
            offset: new THREE.Vector3(320, 260, 1500),
            mark: new THREE.Vector3(-HALF_W * 0.55, LAYER.mapping, HALF_D),
          },
          graph: {
            target: new THREE.Vector3(0, LAYER.graph - 40, 60),
            offset: new THREE.Vector3(260, 380, 1050),
            mark: new THREE.Vector3(-HALF_W * 0.55, LAYER.graph, HALF_D),
          },
          ontology: {
            target: new THREE.Vector3(0, LAYER.ontology - 30, 0),
            offset: new THREE.Vector3(200, 300, 860),
            mark: new THREE.Vector3(-ONTOLOGY_HALF.w * 0.6, LAYER.ontology, ONTOLOGY_HALF.d),
          },
        };
        if (step.layer === 'overview') {
          goHome();
        } else {
          const pose = poses[step.layer];
          stage.flyToPose(
            pose.target.clone().add(pose.offset.clone().multiplyScalar(s)),
            pose.target,
            1800,
          );
          anchor = pose.mark;
        }
      }
      if (anchor && step.marker) {
        activeTourMarkerPin = stage.addPin(
          `<i></i><span>${escapeHtml(step.marker)}</span>`,
          anchor,
          'pin-marker',
        );
      }
    },
    updateTourMarker(marker) {
      if (!marker) {
        stage.removePins('pin-marker');
        activeTourMarkerPin = null;
        return;
      }
      if (activeTourMarkerPin) {
        activeTourMarkerPin.element.innerHTML = `<i></i><span>${escapeHtml(marker)}</span>`;
      }
    },
    refreshLocale() {
      if (copilotFocus) showCopilot(copilotFocus, false);
      if (activeRca) showRca(activeRca, false);
      for (const entry of basePinEntries) {
        entry.pin.element.innerHTML = entry.render();
      }
      for (const mark of eventMarks) {
        mark.pin.element.innerHTML = eventPinHtml(mark.event);
      }
      stationPin.element.innerHTML = stationPinHtml();
      for (const entry of layerPins) {
        entry.pin.element.innerHTML = entry.render();
      }
      syncPillars();
      if (operationalOverlay) {
        for (const ev of operationalOverlay.emergencyVehicles) {
          const entry = opsEmergencyViews.get(ev.id);
          if (entry) {
            const isEnRoute = ev.status === 'en_route';
            entry.pin.element.innerHTML = `<b>${escapeHtml(ev.id)}</b><span>${escapeHtml(isEnRoute ? `ETA ${ev.etaMinutes}m` : tr('待命', 'standby'))}</span>`;
          }
        }
      }
      if (opsVersionPin && operationalOverlay?.activeVersion === 'v1.1') {
        opsVersionPin.element.innerHTML = `<b>hydro_ext (v1.1)</b><span>4 ${tr('内涝节点', 'flood sensors')}</span>`;
      }
      for (const avatar of avatars) {
        avatar.label = '';
      }
      updateAvatars();
      for (const entry of busPins) {
        entry.text = '';
      }
      updateBusPins();
    },
    setInsets(next) {
      insets = next;
    },
    setCameraPose(pos, target) {
      follow = null;
      stage.cancelFlight();
      camera.position.set(pos[0], pos[1], pos[2]);
      controls.target.set(target[0], target[1], target[2]);
      controls.update();
    },
    getCameraPose() {
      return {
        position: [
          Math.round(camera.position.x * 100) / 100,
          Math.round(camera.position.y * 100) / 100,
          Math.round(camera.position.z * 100) / 100,
        ],
        target: [
          Math.round(controls.target.x * 100) / 100,
          Math.round(controls.target.y * 100) / 100,
          Math.round(controls.target.z * 100) / 100,
        ],
      };
    },
    getPickScreenPoint(sel) {
      let worldPoint: THREE.Vector3 | null = null;
      const asset = urbanAt(sel);
      if (asset) {
        worldPoint = toWorld(asset.p, BLOCK_HEIGHT + asset.height * 0.63);
        if (sel.type === 'lamp') {
          lamps.getMatrixAt(sel.id - 1, matrix);
          worldPoint.setFromMatrixPosition(matrix);
        }
      } else if (sel.type === 'building') {
        const b = buildingOf(sel.id);
        worldPoint = toWorld(rectCenter(b.footprint), BLOCK_HEIGHT + heightOf(b) * 0.5);
      } else if (sel.type === 'sensor') {
        worldPoint = sensorHeads.get(sel.id)?.clone() ?? null;
      } else if (sel.type === 'vehicle') {
        const v = vehicleViewById.get(sel.id);
        if (v?.active) worldPoint = v.position.clone().setY(2);
      } else if (sel.type === 'person') {
        const p = personPoint(sel.id);
        if (p) worldPoint = p.clone().setY(p.y + 2);
      } else if (sel.type === 'node') {
        const n = nodeById.get(sel.id);
        if (n) worldPoint = toWorld(n, 2);
      } else if (sel.type === 'edge') {
        const e = edgeById.get(sel.id);
        if (e) {
          const a = nodeById.get(e.a)!;
          const b = nodeById.get(e.b)!;
          worldPoint = toWorld({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 2);
        }
      } else if (sel.type === 'pump') {
        const p = operationalOverlay?.drainagePumps.find((x) => x.id === sel.id);
        if (p) worldPoint = toWorld({ x: p.x, y: p.y }, BLOCK_HEIGHT + 2);
      } else if (sel.type === 'emergency') {
        const ev = operationalOverlay?.emergencyVehicles.find((x) => x.id === sel.id);
        if (ev) worldPoint = toWorld({ x: ev.x, y: ev.y }, 2);
      } else if (sel.type === 'flood_sensor') {
        const fs = operationalOverlay?.floodSensors.find((x) => x.id === sel.id);
        if (fs) worldPoint = toWorld({ x: fs.x, y: fs.y }, BLOCK_HEIGHT + 6);
      }
      if (!worldPoint) return null;
      const rect = stage.canvas.getBoundingClientRect();
      scratch.copy(worldPoint).project(camera);
      if (scratch.z > 1) return null;
      return {
        x: rect.left + ((scratch.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - scratch.y) / 2) * rect.height,
      };
    },
    getFrameCount:()=>frameCount,
    getMetrics() {
      const { renderer } = stage;
      const prevTarget = renderer.getRenderTarget();
      const probe = new THREE.WebGLRenderTarget(4, 4);
      renderer.setRenderTarget(probe);
      renderer.info.reset();
      renderer.render(scene, camera);
      const { calls, triangles } = renderer.info.render;
      renderer.setRenderTarget(prevTarget);
      probe.dispose();
      return {
        rcaObjects: rcaGroup.children.length,
        rcaPulses: pulses.length,
        drawCalls: calls,
        triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        modelsLoaded: true,
        pedestrianCount: shownCount,
        activeVehicleCount: vehicleViews.filter((v) => v.active).length,
        rainVisible: rain.visible,
        poolScale: waterPool?.scale.x,
        ambulancePosition: movingVehicle?.position.toArray(),
        frameTimeMs: Math.round(lastFrameMs * 100) / 100,
      };
    },
    dispose() {
      pinLayer.removeEventListener('pointerdown', onPinPointerDown);
      cityEnv.dispose();
      for (const asset of assets.values()) asset.dispose();
      stage.dispose();
    },
  };
  return scene3d;
}
