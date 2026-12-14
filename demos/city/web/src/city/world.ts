/**
 * Upgraded VKG City world builder: static city geometry (ground, blocks, road markings,
 * park & lake) paired with instanced CC0 GLB architecture, nature, and transit shelters.
 */
import * as THREE from 'three';
import { ACCENT, AMBER, PALETTE, type Stage } from 'vkg-3d-layers';
import {
  CITY,
  FLOOR_HEIGHT,
  GRID,
  type Building,
  type BuildingKind,
  type City,
} from '../lib/geo/city';
import { pointInPolygon, rectCenter, seededRandom, type Point, type Rect } from '../lib/geo/spatial';
import type { LoadedGlbAsset } from '../render/glbLoader';

export type Mode = 'day' | 'night';
export { ACCENT, AMBER, PALETTE };
export const BLOCK_HEIGHT = 1.2;
const PLINTH_HEIGHT = 0.34;

const KIND_TINT: Record<BuildingKind, string> = {
  住宅: '#fbf7ef',
  办公: '#eff5fb',
  商店: '#fcf3e8',
  商场: '#fbf0e4',
  咖啡馆: '#f9ece0',
  学校: '#eff7ea',
  医院: '#f4f9fc',
  图书馆: '#f4effa',
  博物馆: '#faf3e4',
  茶室: '#f8eee0',
  游客中心: '#f5f2eb',
};
const NIGHT_BUILDING_TINT = new THREE.Color('#2d3542');
const DAY_PLINTH = new THREE.Color('#d2d8de');
const NIGHT_PLINTH = new THREE.Color('#232a34');

export const toWorld = ({ x, y }: Point, height = 0) =>
  new THREE.Vector3(x - CITY.width / 2, height, CITY.height / 2 - y);

export const heightOf = (building: Building) => Math.max(4.8, building.floors * FLOOR_HEIGHT);

function selectBuildingModel(building: Building): string {
  const { kind, floors, id } = building;
  switch (kind) {
    case '医院':
      return 'hospital-n';
    case '商场':
    case '博物馆':
      return 'market-k';
    case '学校':
    case '图书馆':
      return floors >= 5 ? 'apt-l' : 'market-k';
    case '茶室':
      return 'pavilion-m';
    case '游客中心':
      return 'villa-b';
    case '咖啡馆':
      return id % 2 === 0 ? 'cafe-c' : 'clinic-e';
    case '商店':
      return ['shop-a', 'cafe-c', 'clinic-e'][id % 3];
    case '办公':
      if (floors >= 22) return 'skyscraper-b';
      if (floors >= 16) return 'skyscraper-a';
      if (floors >= 11) return 'tower-m';
      return 'apt-l';
    case '住宅':
    default:
      if (floors <= 5) return 'villa-b';
      if (floors <= 8) return id % 2 === 0 ? 'clinic-e' : 'shop-a';
      if (floors <= 12) return 'apt-l';
      if (floors <= 16) return 'tower-m';
      return 'skyscraper-a';
  }
}

function buildingYaw(
  building: Building,
  size: THREE.Vector3,
  blocks: readonly Rect[],
): { rotY: number; swappedXZ: boolean } {
  const f = building.footprint;
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const block =
    blocks.find((b) => cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) ?? {
      x: Math.floor(cx / GRID.width) * GRID.width + GRID.street / 2,
      y: Math.floor(cy / GRID.height) * GRID.height + GRID.street / 2,
      w: GRID.width - GRID.street,
      h: GRID.height - GRID.street,
    };

  const dNorth = Math.abs(cy - block.y);
  const dSouth = Math.abs(block.y + block.h - cy);
  const dWest = Math.abs(cx - block.x);
  const dEast = Math.abs(block.x + block.w - cx);

  const nsYaw = dNorth <= dSouth ? 0 : Math.PI;
  const ewYaw = dEast <= dWest ? Math.PI / 2 : -Math.PI / 2;

  const modelAspect = size.x / Math.max(0.05, size.z);
  const footAspect = f.w / Math.max(0.05, f.h);
  const nsErr = Math.abs(footAspect - modelAspect);
  const ewErr = Math.abs(footAspect - 1 / modelAspect);

  const swappedXZ =
    Math.abs(nsErr - ewErr) > 0.35
      ? ewErr < nsErr
      : Math.min(dWest, dEast) < Math.min(dNorth, dSouth);

  return { rotY: swappedXZ ? ewYaw : nsYaw, swappedXZ };
}

export interface BuildingEntry {
  building: Building;
  plinthIndex: number;
  batchMesh: THREE.InstancedMesh;
  instanceIndex: number;
  center: THREE.Vector3;
  rotY: number;
  scaleX: number;
  scaleZ: number;
  baseScaleY: number;
  base: THREE.Color;
  target: THREE.Color;
  current: THREE.Color;
}

export interface World {
  entries: Map<number, BuildingEntry>;
  buildingGroup: THREE.Group;
  buildingPickObjects: THREE.Object3D[];
  parkShape: THREE.Shape;
  stationMaterial: THREE.MeshStandardMaterial;
  groundMaterial: THREE.MeshStandardMaterial;
  resolveBuildingHit(hit: THREE.Intersection | null): number | null;
  applyMode(mode: Mode): void;
  applyBlend(night: number): void;
  setWetness(wetness: number): void;
  setBuildingScale(scale: number): void;
  setOpacity(opacity: number): void;
  update(): void;
}

export function createWorld(
  stage: Stage,
  city: City,
  assets: Map<string, LoadedGlbAsset>,
): World {
  const { scene } = stage;
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const posVec = new THREE.Vector3();
  const scaleVec = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);

  // Ground, grid & city blocks
  const groundMaterial = new THREE.MeshStandardMaterial({ roughness: 1 });
  const groundColor = new THREE.Color();
  let wet = 0;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const grid = new THREE.GridHelper(3200, 40);
  const gridMaterial = grid.material as THREE.LineBasicMaterial;
  gridMaterial.transparent = true;
  gridMaterial.opacity = 0.55;
  grid.position.y = 0.05;
  scene.add(grid);

  const blockMaterial = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  const blocks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, BLOCK_HEIGHT, 1),
    blockMaterial,
    city.blocks.length,
  );
  city.blocks.forEach((block, i) => {
    const center = toWorld(rectCenter(block), BLOCK_HEIGHT / 2);
    matrix.compose(center, quat.identity(), scaleVec.set(block.w, 1, block.h));
    blocks.setMatrixAt(i, matrix);
  });
  blocks.receiveShadow = true;
  scene.add(blocks);

  // Road dashes
  const dashes: THREE.Matrix4[] = [];
  const inPark = (x: number, y: number) => x > 640 && y > 360;
  for (let k = 1; k < GRID.cols; k++) {
    for (let y = 6; y < CITY.height; y += 14) {
      if (!inPark(k * GRID.width, y)) {
        dashes.push(new THREE.Matrix4().makeTranslation(toWorld({ x: k * GRID.width, y }, 0.08)));
      }
    }
  }
  for (let k = 1; k < GRID.rows; k++) {
    for (let x = 6; x < CITY.width; x += 14) {
      if (!inPark(x, k * GRID.height)) {
        dashes.push(
          new THREE.Matrix4()
            .makeRotationY(Math.PI / 2)
            .setPosition(toWorld({ x, y: k * GRID.height }, 0.08)),
        );
      }
    }
  }
  const markingMaterial = new THREE.MeshBasicMaterial();
  const markings = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.6, 0.06, 6),
    markingMaterial,
    dashes.length,
  );
  dashes.forEach((m, i) => markings.setMatrixAt(i, m));
  scene.add(markings);

  // Park & lake
  const park = city.parks[0];
  const parkShape = new THREE.Shape(
    park.area.map((p) => new THREE.Vector2(p.x - CITY.width / 2, p.y - CITY.height / 2)),
  );
  const parkMaterial = new THREE.MeshStandardMaterial({ roughness: 1 });
  const parkMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(parkShape, { depth: BLOCK_HEIGHT, bevelEnabled: false }),
    parkMaterial,
  );
  parkMesh.rotation.x = -Math.PI / 2;
  parkMesh.receiveShadow = true;
  scene.add(parkMesh);

  const lakeShape = new THREE.Shape();
  lakeShape.absellipse(
    park.lake.center.x - CITY.width / 2,
    park.lake.center.y - CITY.height / 2,
    park.lake.rx,
    park.lake.ry,
    0,
    Math.PI * 2,
    false,
    0,
  );
  const waterMaterial = new THREE.MeshStandardMaterial({ roughness: 0.14, metalness: 0.35 });
  const lake = new THREE.Mesh(new THREE.ShapeGeometry(lakeShape, 64), waterMaterial);
  lake.rotation.x = -Math.PI / 2;
  lake.position.y = BLOCK_HEIGHT + 0.08;
  scene.add(lake);

  // Nature (GLB InstancedMeshes for trees and lakeside shrubs)
  const treeRandom = seededRandom(42);
  const treeSpots: { p: Point; height: number; modelId: string; rot: number; tint: number }[] = [];
  const nearBuilding = (p: Point, gap: number) =>
    city.buildings.some(
      ({ footprint: f }) =>
        p.x > f.x - gap && p.x < f.x + f.w + gap && p.y > f.y - gap && p.y < f.y + f.h + gap,
    );

  const parkTreeIds = ['tree-oak', 'tree-pine'];
  let parkCount = 0;
  while (parkCount < 90) {
    const p = { x: 652 + treeRandom() * 296, y: 372 + treeRandom() * 336 };
    const lakeDistance =
      ((p.x - park.lake.center.x) / (park.lake.rx + 10)) ** 2 +
      ((p.y - park.lake.center.y) / (park.lake.ry + 10)) ** 2;
    if (!pointInPolygon(p, park.area) || lakeDistance < 1 || nearBuilding(p, 8)) continue;
    const s = 4 + treeRandom() * 3;
    treeSpots.push({
      p,
      height: s * 2.1,
      modelId: parkTreeIds[parkCount % parkTreeIds.length],
      rot: treeRandom() * Math.PI * 2,
      tint: 0.9 + treeRandom() * 0.14,
    });
    parkCount++;
  }

  // Lakeside ornamental shrubs
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + treeRandom() * 0.15;
    const rFactor = 1.07 + treeRandom() * 0.09;
    const p = {
      x: park.lake.center.x + Math.cos(a) * park.lake.rx * rFactor,
      y: park.lake.center.y + Math.sin(a) * park.lake.ry * rFactor,
    };
    if (!pointInPolygon(p, park.area) || nearBuilding(p, 6)) continue;
    treeSpots.push({
      p,
      height: 2.2 + treeRandom() * 1.1,
      modelId: 'bush-large',
      rot: treeRandom() * Math.PI * 2,
      tint: 0.92 + treeRandom() * 0.12,
    });
  }

  // Street trees along city blocks
  let streetIdx = 0;
  for (const block of city.blocks) {
    for (let x = block.x + 10; x < block.x + block.w - 6; x += 22) {
      for (const y of [block.y + 3, block.y + block.h - 3]) {
        if (!nearBuilding({ x, y }, 3)) {
          const s = 2.6 + treeRandom() * 1.2;
          treeSpots.push({
            p: { x, y },
            height: s * 2.15,
            modelId: streetIdx % 3 === 0 ? 'tree-pine' : 'tree-oak',
            rot: treeRandom() * Math.PI * 2,
            tint: 0.92 + treeRandom() * 0.12,
          });
          streetIdx++;
        }
      }
    }
  }

  const natureGroups = new Map<string, typeof treeSpots>();
  for (const spot of treeSpots) {
    const bucket = natureGroups.get(spot.modelId) ?? [];
    bucket.push(spot);
    natureGroups.set(spot.modelId, bucket);
  }
  const natureBatches: { mesh: THREE.InstancedMesh; material: THREE.MeshStandardMaterial }[] = [];
  const tempColor = new THREE.Color();
  for (const [modelId, items] of natureGroups) {
    const asset = assets.get(modelId);
    if (!asset || items.length === 0) continue;
    const inst = new THREE.InstancedMesh(asset.geometry, asset.material, items.length);
    items.forEach((spot, i) => {
      const s = spot.height / Math.max(0.05, asset.size.y);
      posVec.copy(toWorld(spot.p, BLOCK_HEIGHT));
      quat.setFromAxisAngle(upAxis, spot.rot);
      scaleVec.set(s, s, s);
      matrix.compose(posVec, quat, scaleVec);
      inst.setMatrixAt(i, matrix);
      tempColor.setRGB(spot.tint, spot.tint, spot.tint);
      inst.setColorAt(i, tempColor);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.castShadow = true;
    inst.receiveShadow = true;
    scene.add(inst);
    natureBatches.push({ mesh: inst, material: asset.material });
  }

  // Buildings (plinth InstancedMesh + batched GLB InstancedMeshes + wireframe ghosts)
  const buildingGroup = new THREE.Group();
  const entries = new Map<number, BuildingEntry>();
  const plinthMaterial = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.04 });
  const plinths = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, PLINTH_HEIGHT, 1).translate(0, PLINTH_HEIGHT / 2, 0),
    plinthMaterial,
    city.buildings.length,
  );
  plinths.receiveShadow = true;
  plinths.userData.buildingIds = city.buildings.map((b) => b.id);
  buildingGroup.add(plinths);

  const buildingsByModel = new Map<string, Building[]>();
  for (const building of city.buildings) {
    const modelId = selectBuildingModel(building);
    const list = buildingsByModel.get(modelId) ?? [];
    list.push(building);
    buildingsByModel.set(modelId, list);
  }

  const buildingMaterials: THREE.MeshStandardMaterial[] = [plinthMaterial];
  const buildingPickObjects: THREE.Object3D[] = [plinths];
  const buildingBatches: THREE.InstancedMesh[] = [];
  const ghostMaterial = new THREE.LineBasicMaterial({
    color: ACCENT,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const ghostGroup = new THREE.Group();
  ghostGroup.visible = false;
  scene.add(ghostGroup);

  const plinthIndexByBuilding = new Map<number, number>();
  city.buildings.forEach((b, idx) => {
    plinthIndexByBuilding.set(b.id, idx);
    const c = toWorld(rectCenter(b.footprint), BLOCK_HEIGHT);
    matrix.compose(c, quat.identity(), scaleVec.set(b.footprint.w, 1, b.footprint.h));
    plinths.setMatrixAt(idx, matrix);
    plinths.setColorAt(idx, tempColor.copy(DAY_PLINTH));
  });
  plinths.instanceMatrix.needsUpdate = true;
  if (plinths.instanceColor) plinths.instanceColor.needsUpdate = true;

  const boxTemplate = new THREE.BoxGeometry(1, 1, 1);
  const edgeTemplate = new THREE.EdgesGeometry(boxTemplate);
  boxTemplate.dispose();

  for (const [modelId, list] of buildingsByModel) {
    const asset = assets.get(modelId);
    if (!asset || list.length === 0) continue;
    const batch = new THREE.InstancedMesh(asset.geometry, asset.material, list.length);
    batch.castShadow = true;
    batch.receiveShadow = true;
    batch.userData.buildingIds = list.map((b) => b.id);
    buildingGroup.add(batch);
    buildingBatches.push(batch);
    buildingMaterials.push(asset.material);
    buildingPickObjects.push(batch);

    list.forEach((building, instanceIndex) => {
      const { w: footW, h: footD } = building.footprint;
      const center = toWorld(rectCenter(building.footprint), BLOCK_HEIGHT + PLINTH_HEIGHT - 0.02);
      const { rotY, swappedXZ } = buildingYaw(building, asset.size, city.blocks);
      const modelW = swappedXZ ? asset.size.z : asset.size.x;
      const modelD = swappedXZ ? asset.size.x : asset.size.z;
      const targetH = heightOf(building);
      const baseScaleY = targetH / Math.max(0.05, asset.size.y);

      const maxScaleW = (footW * 0.9) / Math.max(0.05, modelW);
      const maxScaleD = (footD * 0.9) / Math.max(0.05, modelD);
      const maxUniform = Math.min(maxScaleW, maxScaleD);
      const capAspect = Math.min(maxUniform, baseScaleY * 2.15);
      const scaleX = Math.min(maxScaleW, capAspect * 1.24);
      const scaleZ = Math.min(maxScaleD, capAspect * 1.24);

      quat.setFromAxisAngle(upAxis, rotY);
      matrix.compose(center, quat, scaleVec.set(scaleX, baseScaleY, scaleZ));
      batch.setMatrixAt(instanceIndex, matrix);

      const initialColor = new THREE.Color('#ffffff');
      batch.setColorAt(instanceIndex, initialColor);

      const ghost = new THREE.LineSegments(edgeTemplate, ghostMaterial);
      ghost.position.set(center.x, BLOCK_HEIGHT + targetH / 2, center.z);
      ghost.scale.set(footW, targetH, footD);
      ghostGroup.add(ghost);

      entries.set(building.id, {
        building,
        plinthIndex: plinthIndexByBuilding.get(building.id)!,
        batchMesh: batch,
        instanceIndex,
        center: center.clone(),
        rotY,
        scaleX,
        scaleZ,
        baseScaleY,
        base: new THREE.Color('#ffffff'),
        target: new THREE.Color('#ffffff'),
        current: new THREE.Color('#ffffff'),
      });
    });

    batch.instanceMatrix.needsUpdate = true;
    if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
  }
  scene.add(buildingGroup);

  // Metro stations (platform base + beacon + GLB shelters)
  const stationMaterial = new THREE.MeshStandardMaterial({
    color: AMBER,
    emissive: AMBER,
    emissiveIntensity: 0.6,
    roughness: 0.4,
  });
  const stationTop = new THREE.MeshBasicMaterial({ color: AMBER });
  const stationMeshes: THREE.Mesh[] = [];
  const shelterAsset = assets.get('transit-shelter');
  const stationShelters = shelterAsset
    ? new THREE.InstancedMesh(
        shelterAsset.geometry,
        shelterAsset.material,
        city.stations.length,
      )
    : null;
  if (stationShelters) {
    stationShelters.castShadow = true;
    stationShelters.receiveShadow = true;
    scene.add(stationShelters);
  }

  city.stations.forEach((station, idx) => {
    const position = toWorld(station.location);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(9, 10, 2, 32), stationMaterial);
    base.position.copy(position).setY(1);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 22, 12), stationMaterial);
    pillar.position.copy(position).setY(12);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(3.6, 24, 16), stationTop);
    beacon.position.copy(position).setY(25);
    base.castShadow = pillar.castShadow = true;
    scene.add(base, pillar, beacon);
    stationMeshes.push(base, pillar);

    if (stationShelters && shelterAsset) {
      const s = 14 / Math.max(0.05, shelterAsset.size.x);
      posVec.set(position.x + 8, 2, position.z);
      matrix.compose(posVec, quat.identity(), scaleVec.set(s, s, s * 1.4));
      stationShelters.setMatrixAt(idx, matrix);
      stationShelters.setColorAt(idx, tempColor.set(0xffffff));
    }
  });
  if (stationShelters) {
    stationShelters.instanceMatrix.needsUpdate = true;
    if (stationShelters.instanceColor) stationShelters.instanceColor.needsUpdate = true;
  }

  const fadable: THREE.Material[] = [
    ...buildingMaterials,
    ...natureBatches.map((b) => b.material),
    ...(shelterAsset ? [shelterAsset.material] : []),
    blockMaterial,
    parkMaterial,
    waterMaterial,
    markingMaterial,
    stationMaterial,
    stationTop,
  ];
  const shadowCasters: THREE.Object3D[] = [
    ...buildingBatches,
    ...natureBatches.map((b) => b.mesh),
    ...(stationShelters ? [stationShelters] : []),
    ...stationMeshes,
  ];
  let opacity = 1;
  let lastBuildingScale = 1;

  return {
    entries,
    buildingGroup,
    buildingPickObjects,
    parkShape,
    stationMaterial,
    groundMaterial,
    resolveBuildingHit(hit) {
      if (!hit || hit.instanceId === undefined) return null;
      const ids = hit.object.userData.buildingIds as number[] | undefined;
      return ids?.[hit.instanceId] ?? null;
    },
    applyMode(mode) {
      this.applyBlend(mode === 'night' ? 1 : 0);
    },
    applyBlend(night) {
      const day = PALETTE.day;
      const dark = PALETTE.night;
      const color = (a: number, b: number) => new THREE.Color(a).lerp(new THREE.Color(b), night);
      const mix = (a: number, b: number) => a + (b - a) * night;
      scene.background = color(day.background, dark.background);
      stage.fog.color.copy(scene.background as THREE.Color);
      groundColor.copy(color(day.ground, dark.ground));
      groundMaterial.color.copy(groundColor).multiplyScalar(1 - 0.35 * wet);
      blockMaterial.color.copy(color(day.block, dark.block));
      parkMaterial.color.copy(color(day.park, dark.park));
      waterMaterial.color.copy(color(day.water, dark.water));
      waterMaterial.emissive.copy(color(0x000000, 0x0a3546));
      gridMaterial.color.copy(color(day.grid, dark.grid));
      markingMaterial.color.copy(color(day.marking, dark.marking));

      for (const { material } of natureBatches) {
        material.color.set(0xffffff).lerp(tempColor.set(0x889990), 0.55 * night);
        material.emissive.copy(color(0x000000, 0x091c12));
      }

      stage.hemi.color.copy(color(day.hemiSky, dark.hemiSky));
      stage.hemi.groundColor.copy(color(day.hemiGround, dark.hemiGround));
      stage.hemi.intensity = mix(day.hemi, dark.hemi);
      stage.sun.color.copy(color(day.sun, dark.sun));
      stage.sun.intensity = mix(day.sunIntensity, dark.sunIntensity);
      stage.renderer.toneMappingExposure = mix(day.exposure, dark.exposure);
      stage.bloom.strength = mix(day.bloom, dark.bloom);
      stationMaterial.emissiveIntensity = mix(0.35, 1.4);

      plinthMaterial.color.copy(DAY_PLINTH).lerp(NIGHT_PLINTH, night);
      for (const batch of buildingBatches) {
        const mat = batch.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = mix(0.0, 1.45);
      }
      for (const entry of entries.values()) {
        entry.base
          .set('#ffffff')
          .lerp(tempColor.set(KIND_TINT[entry.building.kind]), 0.22)
          .lerp(NIGHT_BUILDING_TINT, 0.76 * night);
      }
    },
    setWetness(wetness) {
      wet = wetness;
      groundMaterial.color.copy(groundColor).multiplyScalar(1 - 0.35 * wet);
      groundMaterial.roughness = 1 - 0.65 * wet;
      groundMaterial.metalness = 0.25 * wet;
      blockMaterial.roughness = 0.95 - 0.5 * wet;
    },
    setOpacity(next) {
      if (Math.abs(next - opacity) < 0.001) return;
      opacity = next;
      const transparent = opacity < 0.999;
      for (const material of fadable) {
        if (material.transparent !== transparent) {
          material.transparent = transparent;
          material.depthWrite = !transparent;
          material.needsUpdate = true;
        }
        material.opacity = opacity;
      }
      for (const object of shadowCasters) object.castShadow = opacity > 0.6;
      markings.visible = opacity > 0.05;
      ghostMaterial.opacity = (1 - opacity) * 0.55;
      ghostGroup.visible = transparent;
    },
    setBuildingScale(scale) {
      if (Math.abs(scale - lastBuildingScale) < 0.0005) return;
      lastBuildingScale = scale;
      for (const entry of entries.values()) {
        quat.setFromAxisAngle(upAxis, entry.rotY);
        matrix.compose(
          entry.center,
          quat,
          scaleVec.set(entry.scaleX, entry.baseScaleY * scale, entry.scaleZ),
        );
        entry.batchMesh.setMatrixAt(entry.instanceIndex, matrix);
      }
      for (const batch of buildingBatches) {
        batch.instanceMatrix.needsUpdate = true;
      }
      let gIdx = 0;
      for (const entry of entries.values()) {
        const g = ghostGroup.children[gIdx++] as THREE.LineSegments | undefined;
        if (!g) break;
        const h = heightOf(entry.building) * scale;
        g.scale.y = h;
        g.position.y = BLOCK_HEIGHT + h / 2;
      }
    },
    update() {
      const dirtyBatches = new Set<THREE.InstancedMesh>();
      let plinthDirty = false;
      for (const entry of entries.values()) {
        const dr = entry.target.r - entry.current.r;
        const dg = entry.target.g - entry.current.g;
        const db = entry.target.b - entry.current.b;
        if (Math.abs(dr) + Math.abs(dg) + Math.abs(db) < 0.0015) continue;
        entry.current.lerp(entry.target, 0.14);
        entry.batchMesh.setColorAt(entry.instanceIndex, entry.current);
        dirtyBatches.add(entry.batchMesh);
        plinths.setColorAt(entry.plinthIndex, entry.current);
        plinthDirty = true;
      }
      for (const batch of dirtyBatches) {
        if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
      }
      if (plinthDirty && plinths.instanceColor) {
        plinths.instanceColor.needsUpdate = true;
      }
    },
  };
}
