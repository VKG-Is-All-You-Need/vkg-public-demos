import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { describe, expect, it, vi } from 'vitest';
import type { Pin, PinView, Stage } from '../src/stage';
import {
  PALETTE,
  VKG_FLOW_PARTICLES,
  computeRepelledLayout,
  createVkgLayerEngine,
  getDefaultLayerLabels,
} from '../src/vkgLayers';
import type {
  VkgInfoTarget,
  VkgLayerConfig,
  VkgQueryOverlay,
  VkgSelectionChain,
} from '../src/vkgTypes';

class FakeClassList {
  private set = new Set<string>();
  constructor(initial = '') {
    for (const token of initial.split(/\s+/).filter(Boolean)) this.set.add(token);
  }
  add(...tokens: string[]) {
    for (const t of tokens) this.set.add(t);
  }
  remove(...tokens: string[]) {
    for (const t of tokens) this.set.delete(t);
  }
  toggle(token: string, force?: boolean) {
    const next = force ?? !this.set.has(token);
    if (next) this.set.add(token);
    else this.set.delete(token);
    return next;
  }
  contains(token: string) {
    return this.set.has(token);
  }
  toArray() {
    return [...this.set];
  }
}

class FakeStyle {
  private props = new Map<string, string>();
  cursor = '';
  display = '';
  transform = '';
  zIndex = '';
  setProperty(key: string, value: string) {
    this.props.set(key, value);
  }
  getPropertyValue(key: string) {
    return this.props.get(key) ?? '';
  }
}

class FakeElement {
  classList: FakeClassList;
  style = new FakeStyle();
  dataset: Record<string, string> = {};
  innerHTML = '';
  clientWidth = 1280;
  clientHeight = 720;
  removed = false;
  children: FakeElement[] = [];
  private listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(className = '') {
    this.classList = new FakeClassList(className);
  }
  append(child: FakeElement) {
    this.children.push(child);
  }
  remove() {
    this.removed = true;
  }
  addEventListener(type: string, fn: (event: unknown) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: (event: unknown) => void) {
    this.listeners.get(type)?.delete(fn);
  }
  dispatch(type: string, event: unknown) {
    for (const fn of this.listeners.get(type) ?? []) fn(event);
  }
  closest(selector: string): FakeElement | null {
    const classes = selector
      .split(',')
      .map((s) => s.trim().replace(/^\./, ''))
      .filter(Boolean);
    return classes.some((cls) => this.classList.contains(cls)) ? this : null;
  }
}

interface MockStageContext {
  stage: Stage;
  pins: Pin[];
  frameCallbacks: ((now: number, dt: number) => void)[];
  clickCallbacks: ((event: PointerEvent) => void)[];
  hoverCallbacks: ((event: PointerEvent) => void)[];
  pinLayerEl: FakeElement;
  containerEl: FakeElement;
  canvasEl: FakeElement;
  sharedGeometries: Set<THREE.BufferGeometry>;
  flyCalls: { position: THREE.Vector3; target: THREE.Vector3; duration?: number }[];
  flyToCalls: { target: THREE.Vector3; distance: number }[];
  cancelFlightCount: () => number;
  step(now: number, dt?: number): void;
  setNextPick(intersection: THREE.Intersection | null): void;
}

function createMockStage(reduced = false): MockStageContext {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 16 / 9, 5, 12000);
  camera.position.set(500, 700, 1740);
  const fog = new THREE.Fog(0x05070a, 1300, 3200);
  scene.fog = fog;

  const containerEl = new FakeElement();
  const pinLayerEl = new FakeElement();
  const canvasEl = new FakeElement();
  const pins: Pin[] = [];
  const sharedGeometries = new Set<THREE.BufferGeometry>();
  const frameCallbacks: ((now: number, dt: number) => void)[] = [];
  const clickCallbacks: ((event: PointerEvent) => void)[] = [];
  const hoverCallbacks: ((event: PointerEvent) => void)[] = [];
  const flyCalls: { position: THREE.Vector3; target: THREE.Vector3; duration?: number }[] = [];
  const flyToCalls: { target: THREE.Vector3; distance: number }[] = [];
  let cancelCount = 0;
  let nextPick: THREE.Intersection | null = null;

  const subscribe = <T>(list: T[], cb: T) => {
    list.push(cb);
    return () => {
      const i = list.indexOf(cb);
      if (i !== -1) list.splice(i, 1);
    };
  };

  const stage = {
    container: containerEl as unknown as HTMLElement,
    pinLayer: pinLayerEl as unknown as HTMLElement,
    scene,
    camera,
    controls: { target: new THREE.Vector3(20, 250, 80) } as unknown as Stage['controls'],
    fog,
    canvas: canvasEl as unknown as HTMLCanvasElement,
    reduced,
    mix: 0,
    addPin(
      html: string,
      anchor: THREE.Vector3,
      className: string,
      view: PinView = 'both',
      shown = true,
    ): Pin {
      const element = new FakeElement(`geo-pin ${className}`);
      element.innerHTML = html;
      pinLayerEl.append(element);
      const pin: Pin = {
        element: element as unknown as HTMLElement,
        anchor,
        view,
        shown,
      };
      pins.push(pin);
      return pin;
    },
    removePins(className: string) {
      for (let i = pins.length - 1; i >= 0; i--) {
        if ((pins[i].element as unknown as FakeElement).classList.contains(className)) {
          pins[i].element.remove();
          pins.splice(i, 1);
        }
      }
    },
    makeLine(
      points: THREE.Vector3[],
      color: THREE.ColorRepresentation,
      width: number,
      opacity = 1,
      dashed = false,
    ): Line2 {
      const geometry = new LineGeometry();
      geometry.setPositions(points.flatMap((p) => [p.x, p.y, p.z]));
      const material = new LineMaterial({
        color,
        linewidth: width,
        transparent: true,
        opacity,
        dashed,
        dashSize: 6,
        gapSize: 5,
        depthWrite: false,
      });
      material.resolution.set(1280, 720);
      const line = new Line2(geometry, material);
      line.computeLineDistances();
      line.userData.baseOpacity = opacity;
      return line;
    },
    setSegment(line: Line2, a: THREE.Vector3, b: THREE.Vector3) {
      const attr = line.geometry.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute;
      attr.data.array.set([a.x, a.y, a.z, b.x, b.y, b.z]);
      attr.data.needsUpdate = true;
    },
    setPath(line: Line2, points: THREE.Vector3[]) {
      const attr = line.geometry.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute;
      const arr = attr.data.array as Float32Array;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        arr.set([a.x, a.y, a.z, b.x, b.y, b.z], (i - 1) * 6);
      }
      attr.data.needsUpdate = true;
    },
    disposeGroup(group: THREE.Object3D) {
      group.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof Line2) {
          if (!sharedGeometries.has(object.geometry)) object.geometry.dispose();
          const material = object.material as THREE.Material | THREE.Material[];
          (Array.isArray(material) ? material : [material]).forEach((m) => m.dispose());
        }
      });
      group.clear();
    },
    markShared(geometry: THREE.BufferGeometry) {
      sharedGeometries.add(geometry);
    },
    flyToPose(position: THREE.Vector3, target: THREE.Vector3, duration?: number) {
      flyCalls.push({ position: position.clone(), target: target.clone(), duration });
    },
    flyTo(target: THREE.Vector3, distance: number) {
      flyToCalls.push({ target: target.clone(), distance });
    },
    cancelFlight() {
      cancelCount++;
    },
    framingScale(reference: number, max: number) {
      return THREE.MathUtils.clamp(reference / (camera.aspect || reference), 1, max);
    },
    pick() {
      return nextPick;
    },
    onFrame: (cb: (now: number, dt: number) => void) => subscribe(frameCallbacks, cb),
    onClick: (cb: (event: PointerEvent) => void) => subscribe(clickCallbacks, cb),
    onHover: (cb: (event: PointerEvent) => void) => subscribe(hoverCallbacks, cb),
    dispose: vi.fn(),
  } as unknown as Stage;

  return {
    stage,
    pins,
    frameCallbacks,
    clickCallbacks,
    hoverCallbacks,
    pinLayerEl,
    containerEl,
    canvasEl,
    sharedGeometries,
    flyCalls,
    flyToCalls,
    cancelFlightCount: () => cancelCount,
    step(now: number, dt = 1 / 60) {
      for (const cb of [...frameCallbacks]) cb(now, dt);
    },
    setNextPick(intersection: THREE.Intersection | null) {
      nextPick = intersection;
    },
  };
}

const BASE_CONFIG: VkgLayerConfig = {
  bounds: { halfW: 530, halfD: 390 },
  sources: [
    { id: 'scada', catalog: 'scada_ts', color: '#49bbdd', enabled: true },
    { id: 'cmms', catalog: 'cmms_db', color: '#e6c07b', enabled: true },
    { id: 'gis', catalog: 'grid_gis', color: '#6fd08c', enabled: true },
  ],
  classes: [
    { id: ':GridAsset', isParent: true },
    { id: ':Transformer' },
    { id: ':Feeder' },
  ],
  subclasses: [
    [':Transformer', ':GridAsset'],
    [':Feeder', ':GridAsset'],
  ],
  ambientAnchors: [
    { id: 'a1', x: -120, z: 40 },
    { id: 'a2', x: 80, z: -60 },
  ],
  mode: 'night',
  initialView: 'layers',
};

const SAMPLE_QUERY: VkgQueryOverlay = {
  classes: [':GridAsset', ':Transformer', ':Feeder'],
  subclass: [[':Transformer', ':GridAsset']],
  entities: [
    {
      id: 'tx-1',
      label: '主变 #T-01',
      cls: ':Transformer',
      classes: [':Transformer', ':GridAsset'],
      sources: ['scada', 'cmms', 'gis'],
      mapping: 'transformer_map',
      hit: true,
      anchor: { x: -40, z: 30, dataY: 12 },
    },
    {
      id: 'fdr-1',
      label: '馈线 #F-01',
      cls: ':Feeder',
      sources: ['scada'],
      mapping: 'feeder_map',
      hit: true,
      anchor: { x: -20, z: 35, dataY: 8 },
    },
  ],
  relations: [{ from: 'tx-1', to: 'fdr-1', label: 'supplies', hit: true }],
};

describe('computeRepelledLayout', () => {
  it('separates labeled nodes by >=180 horizontally when within z<220 and clamps inside bounds', () => {
    const out = computeRepelledLayout(
      [
        { id: 'a', x: 0, z: 0, labeled: true },
        { id: 'b', x: 10, z: 5, labeled: true },
        { id: 'c', x: 9999, z: -9999, labeled: false },
        { id: 'd', x: 9999, z: -9999, labeled: false },
      ],
      380,
      506,
      366,
    );
    const a = out.get('a')!;
    const b = out.get('b')!;
    const c = out.get('c')!;
    const d = out.get('d')!;
    expect(Math.abs(b.x - a.x)).toBeGreaterThanOrEqual(179.9);
    expect(a.y).toBe(380);
    expect(Math.hypot(d.x - c.x, d.z - c.z)).toBeGreaterThanOrEqual(25.9);
    for (const p of out.values()) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(506);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(366);
    }
  });
});

describe('createVkgLayerEngine', () => {
  it('builds 4-layer static scene, pillars, two-row classes, ambient dots and layer pins', () => {
    const ctx = createMockStage();
    const engine = createVkgLayerEngine(ctx.stage, BASE_CONFIG);

    expect(ctx.stage.scene.children.some((c) => c.name === 'vkg-layer-root')).toBe(true);
    expect(
      ctx.pins.filter((p) => (p.element as unknown as FakeElement).classList.contains('pin-layer')),
    ).toHaveLength(4);
    expect(
      ctx.pins.filter((p) => (p.element as unknown as FakeElement).classList.contains('pin-source')),
    ).toHaveLength(3);
    expect(
      ctx.pins.filter((p) => (p.element as unknown as FakeElement).classList.contains('pin-class')),
    ).toHaveLength(3);

    const parentPin = ctx.pins.find((p) => p.element.dataset.cls === ':GridAsset')!;
    const childPin = ctx.pins.find((p) => p.element.dataset.cls === ':Transformer')!;
    expect(parentPin.anchor.z).toBe(-90);
    expect(childPin.anchor.z).toBe(80);

    engine.dispose();
  });

  it('supports dynamic ontology evolution via updateConfig (v1.0 -> v1.1 -> v1.0) and source toggling', () => {
    const ctx = createMockStage();
    const engine = createVkgLayerEngine(ctx.stage, BASE_CONFIG);

    // Evolve to v1.1: add new source & class + disable cmms
    engine.updateConfig({
      sources: [
        { id: 'scada', catalog: 'scada_ts', color: '#49bbdd', enabled: true },
        { id: 'cmms', catalog: 'cmms_db', color: '#e6c07b', enabled: false },
        { id: 'gis', catalog: 'grid_gis', color: '#6fd08c', enabled: true },
        { id: 'v2g', catalog: 'v2g_der', color: '#f28cb1', enabled: true, isNew: true },
      ],
      classes: [
        ...BASE_CONFIG.classes,
        { id: ':DERAsset', isParent: true, isNew: true },
        { id: ':V2GStation', isNew: true },
      ],
      subclasses: [...BASE_CONFIG.subclasses, [':V2GStation', ':DERAsset']],
    });

    const sourcePins = ctx.pins.filter((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-source'),
    );
    expect(sourcePins).toHaveLength(4);
    const cmmsPin = sourcePins.find((p) => p.element.dataset.source === 'cmms')!;
    const v2gPin = sourcePins.find((p) => p.element.dataset.source === 'v2g')!;
    expect((cmmsPin.element as unknown as FakeElement).classList.contains('is-off')).toBe(true);
    expect(cmmsPin.element.innerHTML).toContain('未接入');
    expect((v2gPin.element as unknown as FakeElement).classList.contains('is-new')).toBe(true);
    expect(v2gPin.element.innerHTML).toContain('NEW');

    const classPins = ctx.pins.filter((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-class'),
    );
    expect(classPins).toHaveLength(5);
    const v2gClassPin = classPins.find((p) => p.element.dataset.cls === ':V2GStation')!;
    expect((v2gClassPin.element as unknown as FakeElement).classList.contains('is-new')).toBe(true);

    // Roll back to v1.0
    engine.updateConfig({
      sources: BASE_CONFIG.sources,
      classes: BASE_CONFIG.classes,
      subclasses: BASE_CONFIG.subclasses,
    });
    expect(
      ctx.pins.filter((p) => (p.element as unknown as FakeElement).classList.contains('pin-source')),
    ).toHaveLength(3);
    expect(
      ctx.pins.filter((p) => (p.element as unknown as FakeElement).classList.contains('pin-class')),
    ).toHaveLength(3);

    engine.dispose();
  });

  it('drives 4-phase query animation, fusion halo, 240-particle reflow, and cleans up on showQuery(null)', () => {
    const nowSpy = vi.spyOn(performance, 'now');
    let clock = 1000;
    nowSpy.mockImplementation(() => clock);

    const phases: number[] = [];
    const ctx = createMockStage();
    const engine = createVkgLayerEngine(ctx.stage, BASE_CONFIG, {
      onPhase: (p) => phases.push(p),
    });

    engine.showQuery(SAMPLE_QUERY, { replay: true });
    expect(phases).toEqual([0]);

    clock = 1950; // +0.95s -> Phase 1
    ctx.step(clock);
    expect(phases).toEqual([0, 1]);

    clock = 2850; // +1.85s -> Phase 2
    ctx.step(clock);
    expect(phases).toEqual([0, 1, 2]);

    clock = 3650; // +2.65s -> Phase 3
    ctx.step(clock);
    expect(phases).toEqual([0, 1, 2, 3]);

    // Advance into Phase 3 so entity/relation pins become shown and flow particles spawn
    clock = 4300;
    ctx.step(clock);

    const entityPins = ctx.pins.filter((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-entity'),
    );
    const gatePins = ctx.pins.filter((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-gate'),
    );
    const relPins = ctx.pins.filter((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-relation'),
    );
    expect(entityPins).toHaveLength(2);
    expect(entityPins.every((p) => p.shown)).toBe(true);
    expect(entityPins[0].element.innerHTML).toContain('class="dots"');
    expect(gatePins).toHaveLength(2);
    expect(gatePins.every((p) => p.shown)).toBe(true);
    expect(relPins).toHaveLength(1);
    expect(relPins[0].shown).toBe(true);
    expect(relPins[0].element.innerHTML).toContain(':supplies');

    // Verify 240-instance flow mesh exists and spawns moving particles in Phase 3
    const layerRoot = ctx.stage.scene.children.find((c) => c.name === 'vkg-layer-root')!;
    const flowMeshes: THREE.InstancedMesh[] = [];
    layerRoot.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh && obj.count === VKG_FLOW_PARTICLES) {
        flowMeshes.push(obj);
      }
    });
    expect(flowMeshes).toHaveLength(1);
    // Step slightly further so spawned particles are mid-flight along pillar -> gate -> entity
    clock = 4650;
    ctx.step(clock);
    const m = new THREE.Matrix4();
    let activeParticleCount = 0;
    for (let i = 0; i < VKG_FLOW_PARTICLES; i++) {
      flowMeshes[0].getMatrixAt(i, m);
      // HIDDEN matrix uses makeScale(0, 0, 0) so elements[0] === 0; active particles have elements[0] === 1
      if (m.elements[0] > 0.5) {
        activeParticleCount++;
        const py = m.elements[13];
        expect(py).toBeGreaterThanOrEqual(40);
        expect(py).toBeLessThanOrEqual(380);
      }
    }
    expect(activeParticleCount).toBeGreaterThan(0);

    // Mode change preserves timeline without spuriously re-firing onPhase
    const phaseCountBeforeMode = phases.length;
    engine.setMode('day');
    expect(phases).toHaveLength(phaseCountBeforeMode);

    // Switching physical -> layers replays the active query from Phase 0
    engine.setView('physical');
    engine.setView('layers');
    expect(phases.at(-1)).toBe(0);

    // Clear query
    engine.showQuery(null);
    expect(
      ctx.pins.filter((p) =>
        (p.element as unknown as FakeElement).classList.contains('pin-vkg-chain'),
      ),
    ).toHaveLength(0);

    engine.dispose();
    nowSpy.mockRestore();
  });

  it('rebuilds ambient anchors InstancedMesh when updated via updateConfig', () => {
    const ctx = createMockStage();
    const engine = createVkgLayerEngine(ctx.stage, BASE_CONFIG);
    const layerRoot = ctx.stage.scene.children.find((c) => c.name === 'vkg-layer-root')!;

    const countAmbientDots = () => {
      let count = 0;
      layerRoot.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh && obj.count !== VKG_FLOW_PARTICLES) {
          count = obj.count;
        }
      });
      return count;
    };

    expect(countAmbientDots()).toBe(2);
    engine.updateConfig({
      ambientAnchors: [
        { id: 'n1', x: -100, z: -100 },
        { id: 'n2', x: 0, z: 0 },
        { id: 'n3', x: 100, z: 100 },
        { id: 'n4', x: 200, z: -50 },
      ],
    });
    expect(countAmbientDots()).toBe(4);
    engine.updateConfig({ ambientAnchors: [] });
    expect(countAmbientDots()).toBe(0);

    engine.dispose();
  });

  it('builds and clears selection correspondence chain with multi-source links', () => {
    const ctx = createMockStage();
    const engine = createVkgLayerEngine(ctx.stage, BASE_CONFIG);

    const chain: VkgSelectionChain = {
      assetId: 'tx-1',
      label: '主变 #T-01',
      anchor: { x: -40, z: 30, dataY: 14 },
      classes: [':Transformer', ':GridAsset'],
      sources: ['scada', 'cmms'],
      mapping: 'transformer_map',
    };

    engine.select(chain);
    const selectedPins = ctx.pins.filter((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-vkg-selected'),
    );
    expect(selectedPins).toHaveLength(2); // entity selected pin + mapping gate pin
    expect(
      selectedPins.some((p) =>
        (p.element as unknown as FakeElement).classList.contains('pin-selected-graph'),
      ),
    ).toBe(true);

    engine.select(null);
    expect(
      ctx.pins.filter((p) =>
        (p.element as unknown as FakeElement).classList.contains('pin-vkg-selected'),
      ),
    ).toHaveLength(0);

    engine.dispose();
  });

  it('compensates Y-axis inverse scaling, updates fog & mix smoothly, and syncs day/night palette', () => {
    const mixHistory: number[] = [];
    const ctx = createMockStage();
    const engine = createVkgLayerEngine(
      ctx.stage,
      { ...BASE_CONFIG, initialView: 'physical' },
      { onMixChange: (m) => mixHistory.push(m) },
    );
    expect(engine.getView()).toBe('physical');
    expect(engine.getMix()).toBe(0);

    engine.setView('layers');
    expect(ctx.flyCalls).toHaveLength(1);
    ctx.step(100, 0.1);
    const midMix = engine.getMix();
    expect(midMix).toBeGreaterThan(0.1);
    expect(midMix).toBeLessThan(0.9);
    expect(mixHistory.length).toBeGreaterThanOrEqual(2);

    // Check inverse Y compensation on class cylinders
    const layerRoot = ctx.stage.scene.children.find((c) => c.name === 'vkg-layer-root')!;
    expect(layerRoot.scale.y).toBeCloseTo(midMix, 4);
    const expectedInverse = 1 / Math.max(midMix, 0.05);
    const classCylinders: THREE.Mesh[] = [];
    layerRoot.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.userData.vkgClass) classCylinders.push(obj);
    });
    expect(classCylinders.length).toBe(3);
    expect(classCylinders[0].scale.y).toBeCloseTo(expectedInverse, 3);

    // Check fog adjusted dynamically with camera distance and mix
    const dist = ctx.stage.camera.position.distanceTo(ctx.stage.controls.target);
    expect(ctx.stage.fog.near).toBeCloseTo(dist + 250 + 500 * midMix, 2);
    expect(ctx.stage.fog.far).toBeCloseTo(dist + 2200 + 1200 * midMix, 2);

    // Switch day/night mode
    engine.setMode('day');
    expect(ctx.containerEl.dataset.mode).toBe('day');
    const outlines: Line2[] = [];
    layerRoot.traverse((obj) => {
      if (obj instanceof Line2) outlines.push(obj);
    });
    expect(outlines.some((l) => l.material.opacity === PALETTE.day.outlineOpacity)).toBe(true);

    engine.dispose();
  });

  it('escapes HTML payloads and sanitizes CSS color strings in all pins', () => {
    const ctx = createMockStage();
    const engine = createVkgLayerEngine(ctx.stage, {
      ...BASE_CONFIG,
      layerLabels: {
        ontology: { title: '<script>alert(1)</script>', note: 'a"b<c>' },
      },
      sources: [
        {
          id: 'evil',
          catalog: '<img src=x onerror=alert(1)>',
          color: 'red;background:url(javascript:alert(1))',
          enabled: true,
        },
      ],
      classes: [{ id: ':<svg/onload=1>' }],
      subclasses: [],
    });

    engine.showQuery(
      {
        classes: [':<svg/onload=1>'],
        subclass: [],
        entities: [
          {
            id: 'e1',
            label: '<b>xss</b>',
            cls: ':<svg/onload=1>',
            sources: ['evil'],
            mapping: '<script>m</script>',
            hit: true,
            anchor: { x: 0, z: 0 },
          },
        ],
        relations: [],
      },
      { replay: false },
    );

    for (const pin of ctx.pins) {
      expect(pin.element.innerHTML).not.toContain('<script>');
      expect(pin.element.innerHTML).not.toContain('<img');
      expect(pin.element.innerHTML).not.toContain('<svg');
      expect(pin.element.innerHTML).not.toContain('javascript:');
    }
    const srcPin = ctx.pins.find((p) => p.element.dataset.source === 'evil')!;
    expect((srcPin.element as unknown as FakeElement).style.getPropertyValue('--source')).toBe(
      '#49bbdd',
    );

    engine.dispose();
  });

  it('fires onInfo for pin clicks and 3D picks, and dispose() is idempotent', () => {
    const infos: VkgInfoTarget[] = [];
    const ctx = createMockStage();
    const engine = createVkgLayerEngine(ctx.stage, BASE_CONFIG, {
      onInfo: (t) => infos.push(t),
    });

    const ontoPin = ctx.pins.find((p) => p.element.dataset.layer === 'ontology')!;
    ctx.pinLayerEl.dispatch('pointerdown', { button: 0, target: ontoPin.element });
    expect(infos).toEqual([{ type: 'layer', id: 'ontology' }]);

    const fakeObj = new THREE.Object3D();
    fakeObj.userData.vkgSource = 'scada';
    ctx.setNextPick({ object: fakeObj } as THREE.Intersection);
    ctx.clickCallbacks.forEach((cb) => cb({} as PointerEvent));
    expect(infos).toEqual([
      { type: 'layer', id: 'ontology' },
      { type: 'source', id: 'scada' },
    ]);

    expect(ctx.frameCallbacks).toHaveLength(1);
    expect(ctx.clickCallbacks).toHaveLength(1);
    expect(ctx.hoverCallbacks).toHaveLength(1);

    engine.dispose();
    expect(ctx.frameCallbacks).toHaveLength(0);
    expect(ctx.clickCallbacks).toHaveLength(0);
    expect(ctx.hoverCallbacks).toHaveLength(0);
    expect(ctx.pins).toHaveLength(0);
    expect(ctx.stage.scene.children.some((c) => c.name === 'vkg-layer-root')).toBe(false);

    // Calling dispose() a second time & calling engine methods afterward must be safe no-ops
    expect(() => {
      engine.dispose();
      engine.setMode('day');
      engine.setView('physical');
      engine.updateConfig({ sources: [] });
      engine.showQuery(SAMPLE_QUERY);
      engine.select(null);
      engine.setInsets({ left: 100 });
      engine.tour({ layer: 'data', marker: 'noop' });
      engine.tour(null);
    }).not.toThrow();
  });

  it('drives engine.tour() across focus, 4 layer close-ups, overview, XSS-safe pin-marker, setInsets, and cleanup', () => {
    const ctx = createMockStage();
    const engine = createVkgLayerEngine(ctx.stage, BASE_CONFIG);

    // 1. Physical focus + custom markerY + XSS-escaped marker
    engine.tour({
      focus: { x: -40, y: 20, z: 30, distance: 320, markerY: 48 },
      marker: '<img src=x onerror=alert(1)> 主变',
    });
    expect(ctx.flyToCalls).toHaveLength(1);
    expect(ctx.flyToCalls[0].target).toEqual(new THREE.Vector3(-40, 20, 30));
    expect(ctx.flyToCalls[0].distance).toBe(320);
    let markers = ctx.pins.filter((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-marker'),
    );
    expect(markers).toHaveLength(1);
    expect(markers[0].view).toBe('both');
    expect(markers[0].anchor).toEqual(new THREE.Vector3(-40, 48, 30));
    expect(markers[0].element.innerHTML).toContain('<i></i><span>');
    expect(markers[0].element.innerHTML).not.toContain('<img');

    // Focus default distance (360) and default markerY (y + 12)
    engine.tour({ focus: { x: 10, y: 5, z: 20 }, marker: '默认偏移' });
    expect(ctx.flyToCalls[1].distance).toBe(360);
    markers = ctx.pins.filter((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-marker'),
    );
    expect(markers).toHaveLength(1);
    expect(markers[0].anchor).toEqual(new THREE.Vector3(10, 17, 20));

    // 2. Four layer close-ups (1800ms flight + exact anchor positions from city/scene.ts)
    const layerExpectations: {
      layer: 'data' | 'mapping' | 'graph' | 'ontology';
      expectedTarget: THREE.Vector3;
      expectedMark: THREE.Vector3;
    }[] = [
      {
        layer: 'data',
        expectedTarget: new THREE.Vector3(0, 20, 460),
        expectedMark: new THREE.Vector3(0, 40, 460),
      },
      {
        layer: 'mapping',
        expectedTarget: new THREE.Vector3(0, 150, 60),
        expectedMark: new THREE.Vector3(-530 * 0.55, 190, 390),
      },
      {
        layer: 'graph',
        expectedTarget: new THREE.Vector3(0, 340, 60),
        expectedMark: new THREE.Vector3(-530 * 0.55, 380, 390),
      },
      {
        layer: 'ontology',
        expectedTarget: new THREE.Vector3(0, 540, 0),
        expectedMark: new THREE.Vector3(-500 * 0.6, 570, 210),
      },
    ];

    for (const item of layerExpectations) {
      const before = ctx.flyCalls.length;
      engine.tour({ layer: item.layer, marker: `层:${item.layer}` });
      expect(ctx.flyCalls).toHaveLength(before + 1);
      const call = ctx.flyCalls.at(-1)!;
      expect(call.duration).toBe(1800);
      expect(call.target.x).toBeCloseTo(item.expectedTarget.x, 4);
      expect(call.target.y).toBeCloseTo(item.expectedTarget.y, 4);
      expect(call.target.z).toBeCloseTo(item.expectedTarget.z, 4);

      markers = ctx.pins.filter((p) =>
        (p.element as unknown as FakeElement).classList.contains('pin-marker'),
      );
      expect(markers).toHaveLength(1);
      expect(markers[0].view).toBe('layers');
      expect(markers[0].anchor.x).toBeCloseTo(item.expectedMark.x, 4);
      expect(markers[0].anchor.y).toBeCloseTo(item.expectedMark.y, 4);
      expect(markers[0].anchor.z).toBeCloseTo(item.expectedMark.z, 4);
    }

    // 3. setInsets updates framing distance for layers pose & tour close-ups
    const poseWide = engine.getLayersCameraPose();
    engine.setInsets({ left: 320, right: 320, top: 64, bottom: 20 });
    const poseNarrow = engine.getLayersCameraPose();
    expect(poseNarrow.position.distanceTo(poseNarrow.target)).toBeGreaterThan(
      poseWide.position.distanceTo(poseWide.target),
    );

    // 4. Overview (layers default + physical custom overviewPose)
    const beforeOverview = ctx.flyCalls.length;
    engine.tour({ layer: 'overview' });
    expect(ctx.flyCalls).toHaveLength(beforeOverview + 1);
    expect(
      ctx.pins.filter((p) =>
        (p.element as unknown as FakeElement).classList.contains('pin-marker'),
      ),
    ).toHaveLength(0);

    const customPose = {
      position: new THREE.Vector3(300, 400, 600),
      target: new THREE.Vector3(10, 0, 20),
    };
    engine.setView('physical', { flyCamera: false });
    engine.tour({ layer: 'overview', overviewPose: customPose });
    expect(ctx.flyCalls.at(-1)!.position).toEqual(customPose.position);
    expect(ctx.flyCalls.at(-1)!.target).toEqual(customPose.target);

    // 5. tour(null) cancels flight and clears pin-marker
    engine.tour({ layer: 'graph', marker: '待清理' });
    expect(
      ctx.pins.filter((p) =>
        (p.element as unknown as FakeElement).classList.contains('pin-marker'),
      ),
    ).toHaveLength(1);
    const cancelsBefore = ctx.cancelFlightCount();
    engine.tour(null);
    expect(ctx.cancelFlightCount()).toBe(cancelsBefore + 1);
    expect(
      ctx.pins.filter((p) =>
        (p.element as unknown as FakeElement).classList.contains('pin-marker'),
      ),
    ).toHaveLength(0);

    // 6. dispose() cancels active flight and removes any remaining pin-marker
    engine.tour({ layer: 'ontology', marker: '退出前清理' });
    const cancelsBeforeDispose = ctx.cancelFlightCount();
    engine.dispose();
    expect(ctx.cancelFlightCount()).toBe(cancelsBeforeDispose + 1);
    expect(
      ctx.pins.filter((p) =>
        (p.element as unknown as FakeElement).classList.contains('pin-marker'),
      ),
    ).toHaveLength(0);
  });

  it('supports live in-place bilingual refreshLabels() & setLocale() across layers, sources, classes, query pins, selection, and tour marker without resetting camera or phases', () => {
    const zhDefaults = getDefaultLayerLabels('zh');
    const enDefaults = getDefaultLayerLabels('en');
    expect(zhDefaults.ontology.title).toBe('领域本体层');
    expect(enDefaults.ontology.title).toBe('Ontology');
    expect(enDefaults.data.title).toBe('Source Databases');

    const phases: number[] = [];
    const ctx = createMockStage(true);
    const engine = createVkgLayerEngine(
      ctx.stage,
      {
        ...BASE_CONFIG,
        sources: [
          { id: 'scada', catalog: 'scada_ts', label: '实时遥测', color: '#49bbdd', enabled: true },
          { id: 'cmms', catalog: 'cmms_db', label: '工单台账', color: '#e6c07b', enabled: false },
          { id: 'gis', catalog: 'grid_gis', label: '空间拓扑', color: '#6fd08c', enabled: true },
        ],
        classes: [
          { id: ':GridAsset', label: '电网资产', isParent: true },
          { id: ':Transformer', label: '主变压器' },
          { id: ':Feeder', label: '配电馈线' },
        ],
      },
      { onPhase: (p) => phases.push(p) },
    );

    engine.showQuery(SAMPLE_QUERY, { replay: false });
    engine.select({
      assetId: 'tx-1',
      label: '主变 #T-01',
      anchor: { x: -40, z: 30, dataY: 14 },
      classes: [':Transformer', ':GridAsset'],
      sources: ['scada', 'cmms'],
      mapping: 'transformer_map',
    });
    engine.tour({ focus: { x: -40, y: 20, z: 30 }, marker: '聚焦主变' });

    const flyBefore = ctx.flyCalls.length;
    const flyToBefore = ctx.flyToCalls.length;
    const phasesBefore = phases.length;

    // Switch to English in-place
    engine.refreshLabels({
      locale: 'en',
      layerLabels: enDefaults,
      sources: [
        { id: 'scada', catalog: 'scada_ts', label: 'Live Telemetry', color: '#49bbdd', enabled: true },
        { id: 'cmms', catalog: 'cmms_db', label: 'Work Orders', color: '#e6c07b', enabled: false },
        { id: 'gis', catalog: 'grid_gis', label: 'Spatial Topology', color: '#6fd08c', enabled: true },
      ],
      classes: [
        { id: ':GridAsset', label: 'Grid Asset', isParent: true },
        { id: ':Transformer', label: 'Power Transformer' },
        { id: ':Feeder', label: 'Feeder Line' },
      ],
      entityLabels: {
        'tx-1': 'Transformer #T-01',
        'fdr-1': 'Feeder #F-01',
      },
      relationLabels: {
        'tx-1|fdr-1': ':feeds',
      },
      selectionLabel: 'Transformer #T-01',
      tourMarker: 'Focus Transformer',
    });

    expect(engine.getLocale()).toBe('en');
    expect(ctx.flyCalls).toHaveLength(flyBefore);
    expect(ctx.flyToCalls).toHaveLength(flyToBefore);
    expect(phases).toHaveLength(phasesBefore);

    const ontoPin = ctx.pins.find((p) => p.element.dataset.layer === 'ontology')!;
    expect(ontoPin.element.innerHTML).toContain('Ontology');
    const cmmsPin = ctx.pins.find((p) => p.element.dataset.source === 'cmms')!;
    expect(cmmsPin.element.innerHTML).toContain('Disconnected');
    const scadaPin = ctx.pins.find((p) => p.element.dataset.source === 'scada')!;
    expect(scadaPin.element.innerHTML).toContain('Live Telemetry');
    const txClassPin = ctx.pins.find((p) => p.element.dataset.cls === ':Transformer')!;
    expect(txClassPin.element.innerHTML).toContain('Power Transformer');

    const gatePins = ctx.pins.filter((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-gate'),
    );
    expect(gatePins.every((p) => p.element.innerHTML.includes('mapping'))).toBe(true);

    const entityPins = ctx.pins.filter((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-entity'),
    );
    expect(entityPins.some((p) => p.element.innerHTML.includes('Transformer #T-01'))).toBe(true);

    const relPin = ctx.pins.find((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-relation'),
    )!;
    expect(relPin.element.innerHTML).toContain(':feeds');

    const selectedPin = ctx.pins.find((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-selected-graph'),
    )!;
    expect(selectedPin.element.innerHTML).toContain('Transformer #T-01');

    const markerPin = ctx.pins.find((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-marker'),
    )!;
    expect(markerPin.element.innerHTML).toContain('Focus Transformer');

    // Mode change after refreshLabels keeps updated English labels intact
    engine.setMode('day');
    const entityPinAfterMode = ctx.pins.find(
      (p) =>
        (p.element as unknown as FakeElement).classList.contains('pin-entity') &&
        p.element.innerHTML.includes('Transformer #T-01'),
    );
    expect(entityPinAfterMode).toBeDefined();

    // Switching back via setLocale('zh') restores default disconnected & gate wording
    engine.setLocale('zh');
    expect(engine.getLocale()).toBe('zh');
    expect(cmmsPin.element.innerHTML).toContain('未接入');
    const gatePinsZh = ctx.pins.filter((p) =>
      (p.element as unknown as FakeElement).classList.contains('pin-gate'),
    );
    expect(gatePinsZh.every((p) => p.element.innerHTML.includes('映射'))).toBe(true);

    engine.dispose();
  });
});
