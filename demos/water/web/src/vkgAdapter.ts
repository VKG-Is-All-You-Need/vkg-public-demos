/**
 * Thin business adapter bridging demo-water (PostGIS multi-schema + Ontop GeoSPARQL + WNTR)
 * onto the verbatim vkg-3d-layers engine contracts (VkgLayerConfig / VkgQueryOverlay / VkgSelectionChain).
 */
import * as THREE from 'three';
import type { Locale } from 'vkg-i18n';
import { IS_STATIC_MODE } from './api';
import {
  formatCrewName,
  formatDrainName,
  formatFacilityName,
  formatNodeName,
  formatPipeName,
  formatStatusLabel,
  formatValveName,
} from './i18n/domain';
import type {
  DemoResetResponse,
  QueryExecutionResult,
  SelectedEntity,
  Snapshot,
} from './types';
import { VKG_FLAT_SCALE } from 'vkg-3d-layers/vkgLayers';
import type {
  VkgAmbientAnchor,
  VkgClassSpec,
  VkgEntityOverlay,
  VkgInfoTarget,
  VkgInsets,
  VkgLayerConfig,
  VkgLayerKey,
  VkgMode,
  VkgQueryOverlay,
  VkgRelationOverlay,
  VkgSelectionChain,
  VkgSourceSpec,
  VkgTourCameraStep,
  VkgTourFocus,
  VkgTourScenario,
  VkgTourStepRuntimePatch,
  VkgView,
} from 'vkg-3d-layers/vkgTypes';

// ── World Coordinate Alignment with vkg-3d-layers reference urban engineering scale ──
// City metric coordinates (city_x ∈ [120, 1200], city_y ∈ [100, 1060]) map cleanly to:
//   X ∈ [-453.6, +453.6] (inside [-480, 480], halfW = 510)
//   Z ∈ [-326.4, +326.4] (inside [-340, 340], halfD = 370)
// Matches LAYER = { mapping: 190, graph: 380, ontology: 570 }, PILLAR_TOP = 40, ONTOLOGY_HALF = { w: 500, d: 210 }.
export const WORLD_CENTER_X = 660;
export const WORLD_CENTER_Y = 580;
export const WORLD_SCALE_X = 0.84;
export const WORLD_SCALE_Z = 0.68;
export const WORLD_HALF_W = 510;
export const WORLD_HALF_D = 370;
export const BUILDING_HEIGHT_SCALE = 1.55;
export const UNDERGROUND_Y = -14;

export function cityToWorld(cityX: number, cityY: number, y = 0): THREE.Vector3 {
  return new THREE.Vector3(
    (cityX - WORLD_CENTER_X) * WORLD_SCALE_X,
    y,
    (WORLD_CENTER_Y - cityY) * WORLD_SCALE_Z,
  );
}

export function cityToWorldXZ(cityX: number, cityY: number): { x: number; z: number } {
  return {
    x: (cityX - WORLD_CENTER_X) * WORLD_SCALE_X,
    z: (WORLD_CENTER_Y - cityY) * WORLD_SCALE_Z,
  };
}

export function worldToCity(worldX: number, worldZ: number): { cityX: number; cityY: number } {
  return {
    cityX: worldX / WORLD_SCALE_X + WORLD_CENTER_X,
    cityY: WORLD_CENTER_Y - worldZ / WORLD_SCALE_Z,
  };
}

export interface VkgInfoDetails {
  badge: string;
  title: string;
  subtitle: string;
  rows: Array<{ label: string; value: string }>;
}

interface SourceMeta {
  catalog: string;
  label: string;
  color: string;
  role: string;
  tables: readonly string[];
}

function getSourceMetadata(locale: Locale): Record<string, SourceMeta> {
  const isEn = locale === 'en';
  return {
    gis: {
      catalog: 'gis',
      label: isEn ? 'Surface Assets & Pipe Geometry' : '地表建筑 · 管网空间几何',
      color: '#49bbdd',
      role: isEn ? 'PostGIS spatial basemap (SRID 4326/3857)' : 'PostGIS 空间底图（SRID 4326/3857）',
      tables: [
        'gis.sensitive_facilities',
        'gis.water_pipes',
        'gis.water_nodes',
        'gis.valves',
        'gis.pumps',
        'gis.service_zones',
      ],
    },
    hydraulic: {
      catalog: 'hydraulic',
      label: isEn
        ? IS_STATIC_MODE
          ? 'EPANET WASM Hydraulics · Leaks'
          : 'WNTR Hydraulics · Leak Telemetry'
        : IS_STATIC_MODE
          ? 'EPANET WASM 水力 · 爆管传感'
          : 'WNTR 水力压力 · 爆管传感',
      color: '#e3bd73',
      role: isEn
        ? IS_STATIC_MODE
          ? 'EPANET 2.2 WASM live hydraulic simulation'
          : 'EPANET 2.2 / WNTR live hydraulic simulation'
        : IS_STATIC_MODE
          ? 'EPANET 2.2 WASM 实时水力仿真遥测'
          : 'EPANET 2.2 / WNTR 实时水力仿真遥测',
      tables: ['hydraulic.node_telemetry', 'hydraulic.pipe_telemetry', 'hydraulic.leak_events'],
    },
    ops: {
      catalog: 'ops',
      label: isEn ? 'Repair Crews · Work Orders' : '抢修车队 · 应急工单',
      color: '#38c985',
      role: isEn
        ? 'Municipal emergency dispatch & PROV-O orders'
        : '市政应急调度与 PROV-O 派单状态',
      tables: ['ops.repair_crews', 'ops.work_orders'],
    },
    hydro: {
      catalog: 'hydro',
      label: isEn ? 'Stormwater Drains (v1.1)' : '暴雨内涝排水井 (v1.1)',
      color: '#8b7cf6',
      role: isEn
        ? 'Dynamically discovered via v1.1 online evolution'
        : '在线本体演化 v1.1 动态发现接入',
      tables: ['hydro.stormwater_drain_nodes'],
    },
  };
}

interface ClassMeta {
  iri: string;
  standard: string;
  parent: string;
  mapping: string;
  description: string;
}

function getClassMetadata(locale: Locale): Record<string, ClassMeta> {
  const isEn = locale === 'en';
  return {
    ':WaterAsset': {
      iri: 's4watr:WaterAsset / s4watr:WaterInfrastructure',
      standard: 'ETSI SAREF4WATR',
      parent: 'geo:Feature',
      mapping: '#PipeMap / #ValveMap / #NodeMap',
      description: isEn
        ? 'Top-level water infrastructure class covering pipes, valves, junctions, and v1.1 stormwater drains.'
        : '供水管网资产顶层父类，涵盖管段、阀门、节点及 v1.1 排水井。',
    },
    ':GeoFeature': {
      iri: 'geo:Feature (OGC GeoSPARQL) + ngsi-ld:Entity',
      standard: 'OGC GeoSPARQL / NGSI-LD',
      parent: 'geo:SpatialObject',
      mapping: 'ST_AsText(geom) ^^ geo:wktLiteral',
      description: isEn
        ? 'Spatial feature superclass supporting geof:distance, sfWithin, and sfIntersects reasoning.'
        : '支持 geof:distance / sfWithin / sfIntersects 空间推理的要素父类。',
    },
    ':PipeSegment': {
      iri: 's4watr:Pipe',
      standard: 'ETSI SAREF4WATR',
      parent: ':WaterAsset',
      mapping: 'gis.water_pipes ⋈ hydraulic.pipe_telemetry',
      description: isEn
        ? 'Underground water pipe segments combining diameter/material geometry with flow, velocity, and low-pressure risk.'
        : '地下供水管段，聚合管径材质几何与 WNTR 流量/流速/低压风险。',
    },
    ':Valve': {
      iri: 's4watr:Valve',
      standard: 'ETSI SAREF4WATR',
      parent: ':WaterAsset',
      mapping: 'gis.valves',
      description: isEn
        ? 'Trunk gate, precision isolation, and bypass valves linked to pipes via water:controlsPipe.'
        : '主干总阀、精准隔离阀与保压旁路阀，通过 water:controlsPipe 关联管段。',
    },
    ':Junction': {
      iri: 's4watr:Junction (s4watr:WaterAsset)',
      standard: 'ETSI SAREF4WATR',
      parent: ':WaterAsset',
      mapping: 'gis.water_nodes ⋈ hydraulic.node_telemetry',
      description: isEn
        ? 'Network junctions, reservoirs, and water towers carrying live pressure (mH₂O) and head-drop telemetry.'
        : '管网节点/水库/调蓄水塔，携带实时水压 mH₂O 与压降梯度。',
    },
    ':LeakEvent': {
      iri: 'water:LeakEvent',
      standard: 'GeoSPARQL + NGSI-LD',
      parent: ':GeoFeature',
      mapping: 'hydraulic.leak_events',
      description: isEn
        ? 'Pipe burst alert point driving 500 m / 650 m spatial proximity and affected-facility queries.'
        : '爆管漏损告警事件点，驱动 500m/650m 空间邻近度与受影响设施计算。',
    },
    ':SensitiveFacility': {
      iri: 'water:SensitiveFacility (Hospital / School / FireHydrant / WaterPlant)',
      standard: 'OWL 2 QL + NGSI-LD + GeoSPARQL',
      parent: ':GeoFeature',
      mapping: 'gis.sensitive_facilities ⋈ hydraulic.node_telemetry',
      description: isEn
        ? 'Critical surface assets (hospitals, schools, hydrants, plants) protected by the SHACL ≥ 15 mH₂O guardrail.'
        : '地表医院、学校、消防栓、水厂等关键保压对象（SHACL ≥ 15 mH₂O 护栏）。',
    },
    ':RepairCrew': {
      iri: 'water:RepairCrew (prov:Agent)',
      standard: 'W3C PROV-O + GeoSPARQL',
      parent: ':GeoFeature',
      mapping: 'ops.repair_crews',
      description: isEn
        ? 'Municipal emergency repair crews supporting geof:distance lookup for nearest idle teams.'
        : '市政应急抢修车队，支持基于 geof:distance 的最近空闲班组检索。',
    },
    ':StormwaterDrain': {
      iri: isEn ? 's4watr:StormwaterDrain (Added in v1.1)' : 's4watr:StormwaterDrain (v1.1 演化新增)',
      standard: 'ETSI SAREF4WATR + GeoSPARQL',
      parent: ':WaterAsset, :GeoFeature',
      mapping: 'hydro.stormwater_drain_nodes',
      description: isEn
        ? 'Stormwater drain monitoring nodes auto-discovered from PostGIS and hot-activated in v1.1 evolution.'
        : '第三幕在线演化从 PostGIS 自动发现并热切上线的暴雨内涝监测排水井。',
    },
  };
}

export function buildWaterLayerConfig(
  snapshot: Snapshot | null,
  mode: VkgMode = 'night',
  initialView: VkgView = 'physical',
  locale: Locale = 'zh',
): VkgLayerConfig {
  const isV11 = snapshot?.semantic_version === 'v1.1';
  const isEn = locale === 'en';
  const sourceMeta = getSourceMetadata(locale);

  const sources: VkgSourceSpec[] = [
    {
      id: 'gis',
      catalog: sourceMeta.gis.catalog,
      label: sourceMeta.gis.label,
      color: sourceMeta.gis.color,
      enabled: true,
      tables: sourceMeta.gis.tables,
    },
    {
      id: 'hydraulic',
      catalog: sourceMeta.hydraulic.catalog,
      label: sourceMeta.hydraulic.label,
      color: sourceMeta.hydraulic.color,
      enabled: true,
      tables: sourceMeta.hydraulic.tables,
    },
    {
      id: 'ops',
      catalog: sourceMeta.ops.catalog,
      label: sourceMeta.ops.label,
      color: sourceMeta.ops.color,
      enabled: true,
      tables: sourceMeta.ops.tables,
    },
  ];

  if (isV11) {
    sources.push({
      id: 'hydro',
      catalog: sourceMeta.hydro.catalog,
      label: sourceMeta.hydro.label,
      color: sourceMeta.hydro.color,
      enabled: true,
      isNew: true,
      tables: sourceMeta.hydro.tables,
    });
  }

  // Ordered left-to-right so left subclasses connect cleanly to :WaterAsset
  // and right subclasses connect cleanly to :GeoFeature (with :StormwaterDrain centered in v1.1)
  const classes: VkgClassSpec[] = [
    { id: ':WaterAsset', label: ':WaterAsset', isParent: true },
    { id: ':GeoFeature', label: ':GeoFeature', isParent: true },
    { id: ':PipeSegment', label: ':PipeSegment' },
    { id: ':Valve', label: ':Valve' },
    { id: ':Junction', label: ':Junction' },
    ...(isV11 ? [{ id: ':StormwaterDrain', label: ':StormwaterDrain', isNew: true }] : []),
    { id: ':LeakEvent', label: ':LeakEvent' },
    { id: ':SensitiveFacility', label: ':SensitiveFacility' },
    { id: ':RepairCrew', label: ':RepairCrew' },
  ];

  const subclasses: [string, string][] = [
    [':PipeSegment', ':WaterAsset'],
    [':Valve', ':WaterAsset'],
    [':Junction', ':WaterAsset'],
    ...(isV11
      ? ([
          [':StormwaterDrain', ':WaterAsset'],
          [':StormwaterDrain', ':GeoFeature'],
        ] as [string, string][])
      : []),
    [':LeakEvent', ':GeoFeature'],
    [':SensitiveFacility', ':GeoFeature'],
    [':RepairCrew', ':GeoFeature'],
  ];

  const ambientAnchors: VkgAmbientAnchor[] = [];
  if (snapshot) {
    for (const node of snapshot.nodes) {
      const { x, z } = cityToWorldXZ(node.city_x, node.city_y);
      ambientAnchors.push({ id: node.node_id, x, z });
    }
    for (const valve of snapshot.valves) {
      const { x, z } = cityToWorldXZ(valve.city_x, valve.city_y);
      ambientAnchors.push({ id: valve.valve_id, x, z });
    }
    for (const fac of snapshot.facilities) {
      const { x, z } = cityToWorldXZ(fac.city_x, fac.city_y);
      ambientAnchors.push({ id: fac.facility_id, x, z });
    }
    for (const pump of snapshot.pumps) {
      const { x, z } = cityToWorldXZ(pump.city_x, pump.city_y);
      ambientAnchors.push({ id: pump.pump_id, x, z });
    }
    for (const crew of snapshot.crews) {
      const { x, z } = cityToWorldXZ(crew.city_x, crew.city_y);
      ambientAnchors.push({ id: crew.crew_id, x, z });
    }
    if (isV11) {
      for (const drain of snapshot.drains) {
        const { x, z } = cityToWorldXZ(drain.city_x, drain.city_y);
        ambientAnchors.push({ id: drain.drain_id, x, z });
      }
    }
  }

  return {
    bounds: {
      halfW: WORLD_HALF_W,
      halfD: WORLD_HALF_D,
      ontologyHalfW: 500,
      ontologyHalfD: 210,
      layerHeights: { mapping: 190, graph: 380, ontology: 570 },
      pillarTop: 40,
      pillarZOffset: 70,
    },
    layerLabels: isEn
      ? {
          ontology: {
            title: 'Domain Ontology & Rules',
            note: isV11
              ? 'Water Pressure + Stormwater Joint Rules (v1.1)'
              : 'Hospital Guardrails & Asset Ontology',
          },
          graph: {
            title: 'Unified Virtual Graph',
            note: 'On-Demand Cross-System Fusion · Zero Materialization',
          },
          mapping: {
            title: 'Spatial Semantic Mapping',
            note: 'Live Distance & Network Translation · Zero ETL',
          },
          data: {
            title: 'Legacy Systems · Zero Migration',
            note: isV11
              ? 'GIS · Hydraulics · Crews · Drains (v1.1)'
              : 'GIS · Hydraulics · Crews Running In Place',
          },
        }
      : {
          ontology: {
            title: '业务规则与概念',
            note: isV11 ? '供水保压 + 暴雨内涝联合规则 (v1.1)' : '医院保压红线与管网资产统一概念',
          },
          graph: {
            title: '虚拟业务一张图',
            note: '按需跨系统汇聚 · 同一对象实时融合',
          },
          mapping: {
            title: '空间语义翻译',
            note: '地理距离与管网关系实时翻译 · 零搬迁',
          },
          data: {
            title: '原有市政系统 · 数据不搬家',
            note: isV11 ? 'GIS · 水力 · 抢修 · 排水井 (v1.1)' : 'GIS · 水力 · 抢修 三系统原地运行',
          },
        },
    sources,
    classes,
    subclasses,
    ambientAnchors,
    mode,
    initialView,
    manageFog: true,
    locale,
  };
}

function formatNum(val: unknown, suffix: string, digits = 1): string {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return '';
  return `${n.toFixed(digits)}${suffix}`;
}

export function buildWaterQueryOverlay(
  result: QueryExecutionResult | null,
  snapshot: Snapshot | null,
  locale: Locale = 'zh',
): VkgQueryOverlay | null {
  if (!result || !snapshot) return null;

  const isEn = locale === 'en';
  const isV11 = snapshot.semantic_version === 'v1.1';
  const activeLeak =
    snapshot.leaks.find((l) => l.status === 'ACTIVE') ?? snapshot.leaks[0] ?? null;
  const facById = new Map(snapshot.facilities.map((f) => [f.facility_id, f]));
  const valveById = new Map(snapshot.valves.map((v) => [v.valve_id, v]));
  const pipeById = new Map(snapshot.pipes.map((p) => [p.pipe_id, p]));
  const nodeById = new Map(snapshot.nodes.map((n) => [n.node_id, n]));
  const crewById = new Map(snapshot.crews.map((c) => [c.crew_id, c]));
  const drainById = new Map(snapshot.drains.map((d) => [d.drain_id, d]));

  const entitiesMap = new Map<string, VkgEntityOverlay>();
  const relations: VkgRelationOverlay[] = [];
  const relationDedup = new Set<string>();

  const addEntity = (ent: VkgEntityOverlay) => {
    const existing = entitiesMap.get(ent.id);
    if (!existing) {
      entitiesMap.set(ent.id, ent);
      return;
    }
    const mergedSources = Array.from(new Set([...existing.sources, ...ent.sources]));
    entitiesMap.set(ent.id, {
      ...existing,
      hit: existing.hit || ent.hit,
      labeled: existing.labeled || ent.labeled,
      sources: mergedSources,
    });
  };

  const addRelation = (rel: VkgRelationOverlay) => {
    if (rel.from === rel.to) return;
    const key = `${rel.from}->${rel.to}|${rel.label}`;
    if (relationDedup.has(key)) return;
    relationDedup.add(key);
    relations.push(rel);
  };

  const addLeakAnchor = (labeled = true) => {
    if (!activeLeak) return null;
    const xz = cityToWorldXZ(activeLeak.city_x, activeLeak.city_y);
    addEntity({
      id: activeLeak.leak_id,
      label: isEn
        ? `Burst ${activeLeak.pipe_id} (${activeLeak.leak_flow_lps.toFixed(0)} L/s)`
        : `爆管 ${activeLeak.pipe_id} (${activeLeak.leak_flow_lps.toFixed(0)} L/s)`,
      cls: ':LeakEvent',
      sources: ['hydraulic', 'gis'],
      mapping: 'hydraulic.leak_events',
      hit: true,
      anchor: { x: xz.x, z: xz.z, dataY: 4 },
      labeled,
    });
    return activeLeak;
  };

  // ── Q1: 爆管 500m 内受压降影响的敏感建筑 (geof:distance) ──
  if (result.query_id === 'leak_affected_facilities') {
    if (result.rows.length === 0) return null;
    const leak = addLeakAnchor(true);
    result.rows.forEach((row, idx) => {
      const fid = String(row.facilityId ?? '');
      const fac = facById.get(fid);
      if (!fac) return;
      const xz = cityToWorldXZ(fac.city_x, fac.city_y);
      const pTxt = formatNum(row.pressureM ?? fac.pressure_m, 'm');
      const dTxt = formatNum(row.distMeters, 'm', 0);
      const facName = formatFacilityName(fac, locale);
      addEntity({
        id: fac.facility_id,
        label: dTxt ? `${facName} · ${pTxt} (${dTxt})` : `${facName} · ${pTxt}`,
        cls: ':SensitiveFacility',
        sources: ['gis', 'hydraulic'],
        mapping: 'gis.sensitive_facilities ⋈ hydraulic',
        hit: true,
        anchor: { x: xz.x, z: xz.z, dataY: 6 },
        labeled: idx < 4,
      });
      if (leak) {
        addRelation({
          from: leak.leak_id,
          to: fac.facility_id,
          label: 'geof:distance',
          hit: true,
          labeled: idx < 2,
        });
      }
      // Link top critical facility to its serving hydraulic junction
      if (idx === 0) {
        const junc = nodeById.get(fac.served_by_node_id);
        if (junc) {
          const jxz = cityToWorldXZ(junc.city_x, junc.city_y);
          addEntity({
            id: junc.node_id,
            label: `${junc.node_id} (${junc.pressure_m.toFixed(1)}m)`,
            cls: ':Junction',
            sources: ['gis', 'hydraulic'],
            mapping: 'hydraulic.node_telemetry',
            hit: false,
            anchor: { x: jxz.x, z: jxz.z, dataY: 0 },
            labeled: false,
          });
          addRelation({
            from: fac.facility_id,
            to: junc.node_id,
            label: 'water:servedByNode',
            hit: true,
            labeled: true,
          });
        }
      }
    });
    return {
      classes: [':GeoFeature', ':WaterAsset', ':LeakEvent', ':SensitiveFacility', ':Junction'],
      subclass: [
        [':LeakEvent', ':GeoFeature'],
        [':SensitiveFacility', ':GeoFeature'],
        [':Junction', ':WaterAsset'],
      ],
      entities: Array.from(entitiesMap.values()),
      relations,
    };
  }

  // ── Q2: 爆管点 650m 内可用隔离阀门空间定位 (geof:distance + s4watr:isolates) ──
  if (result.query_id === 'nearby_isolation_valves') {
    if (result.rows.length === 0) return null;
    const leak = addLeakAnchor(true);
    const burstPipe = leak ? pipeById.get(leak.pipe_id) ?? null : null;
    if (burstPipe) {
      const pxz = cityToWorldXZ(
        (burstPipe.from_x + burstPipe.to_x) * 0.5,
        (burstPipe.from_y + burstPipe.to_y) * 0.5,
      );
      addEntity({
        id: burstPipe.pipe_id,
        label: isEn ? `${burstPipe.pipe_id} Burst` : `${burstPipe.pipe_id} 爆管段`,
        cls: ':PipeSegment',
        sources: ['gis', 'hydraulic'],
        mapping: 'gis.water_pipes',
        hit: true,
        anchor: { x: pxz.x, z: pxz.z, dataY: 0 },
        labeled: false,
      });
    }
    result.rows.forEach((row, idx) => {
      const vid = String(row.valveId ?? '');
      const valve = valveById.get(vid);
      if (!valve) return;
      const xz = cityToWorldXZ(valve.city_x, valve.city_y);
      const dTxt = formatNum(row.distMeters, 'm', 0);
      addEntity({
        id: valve.valve_id,
        label: dTxt ? `${valve.valve_id} (${dTxt})` : valve.valve_id,
        cls: ':Valve',
        sources: ['gis', 'hydraulic'],
        mapping: 'gis.valves',
        hit: true,
        anchor: { x: xz.x, z: xz.z, dataY: 0 },
        labeled: idx < 4,
      });
      if (leak) {
        addRelation({
          from: leak.leak_id,
          to: valve.valve_id,
          label: 'geof:distance',
          hit: true,
          labeled: idx === 0,
        });
      }
      if (burstPipe && valve.pipe_id === burstPipe.pipe_id) {
        addRelation({
          from: valve.valve_id,
          to: burstPipe.pipe_id,
          label: 's4watr:isolates',
          hit: true,
          labeled: idx < 2,
        });
      }
    });
    return {
      classes: [':GeoFeature', ':WaterAsset', ':LeakEvent', ':Valve', ':PipeSegment'],
      subclass: [
        [':LeakEvent', ':GeoFeature'],
        [':Valve', ':WaterAsset'],
        [':PipeSegment', ':WaterAsset'],
      ],
      entities: Array.from(entitiesMap.values()),
      relations,
    };
  }

  // ── Q3: 距离漏点最近的空闲抢修车队空间检索 (hydraulic ⋈ ops) ──
  if (result.query_id === 'nearest_idle_crew') {
    if (result.rows.length === 0) return null;
    const leak = addLeakAnchor(true);
    result.rows.forEach((row, idx) => {
      const cid = String(row.crewId ?? '');
      const crew = crewById.get(cid);
      if (!crew) return;
      const xz = cityToWorldXZ(crew.city_x, crew.city_y);
      const dTxt = formatNum(row.distMeters, 'm', 0);
      const crewName = formatCrewName(crew, locale);
      addEntity({
        id: crew.crew_id,
        label: dTxt ? `${crewName} (${dTxt})` : crewName,
        cls: ':RepairCrew',
        sources: ['ops', 'hydraulic'],
        mapping: 'ops.repair_crews',
        hit: true,
        anchor: { x: xz.x, z: xz.z, dataY: 4 },
        labeled: idx < 4,
      });
      if (leak) {
        addRelation({
          from: crew.crew_id,
          to: leak.leak_id,
          label: 'geof:distance',
          hit: true,
          labeled: idx === 0,
        });
      }
    });
    return {
      classes: [':GeoFeature', ':LeakEvent', ':RepairCrew'],
      subclass: [
        [':LeakEvent', ':GeoFeature'],
        [':RepairCrew', ':GeoFeature'],
      ],
      entities: Array.from(entitiesMap.values()),
      relations,
    };
  }

  // ── Q4: 低压越限管段与敏感建筑片区空间叠加 (geof:sfIntersects + geof:sfWithin) ──
  if (result.query_id === 'low_pressure_zone_overlay') {
    if (result.rows.length === 0) return null;
    let labeledPipes = 0;
    let labeledFacs = 0;
    let relIdx = 0;
    for (const row of result.rows) {
      const pid = String(row.pipeId ?? '');
      const fid = String(row.facilityId ?? '');
      const pipe = pipeById.get(pid);
      const fac = facById.get(fid);
      if (pipe && !entitiesMap.has(pipe.pipe_id)) {
        const pxz = cityToWorldXZ((pipe.from_x + pipe.to_x) * 0.5, (pipe.from_y + pipe.to_y) * 0.5);
        addEntity({
          id: pipe.pipe_id,
          label: `${pipe.pipe_id} (${pipe.velocity_ms.toFixed(2)} m/s)`,
          cls: ':PipeSegment',
          sources: ['gis', 'hydraulic'],
          mapping: 'gis.water_pipes ⋈ hydraulic',
          hit: true,
          anchor: { x: pxz.x, z: pxz.z, dataY: 0 },
          labeled: labeledPipes++ < 3,
        });
      }
      if (fac && !entitiesMap.has(fac.facility_id)) {
        const fxz = cityToWorldXZ(fac.city_x, fac.city_y);
        addEntity({
          id: fac.facility_id,
          label: `${formatFacilityName(fac, locale)} · ${formatNum(row.pressureM ?? fac.pressure_m, 'm')}`,
          cls: ':SensitiveFacility',
          sources: ['gis', 'hydraulic'],
          mapping: 'gis.sensitive_facilities',
          hit: true,
          anchor: { x: fxz.x, z: fxz.z, dataY: 6 },
          labeled: labeledFacs++ < 3,
        });
      }
      if (pipe && fac) {
        addRelation({
          from: pipe.pipe_id,
          to: fac.facility_id,
          label: relIdx % 2 === 0 ? 'geof:sfWithin' : 'geof:sfIntersects',
          hit: true,
          labeled: relIdx < 2,
        });
        relIdx++;
      }
    }
    return {
      classes: [':WaterAsset', ':GeoFeature', ':PipeSegment', ':SensitiveFacility'],
      subclass: [
        [':PipeSegment', ':WaterAsset'],
        [':SensitiveFacility', ':GeoFeature'],
      ],
      entities: Array.from(entitiesMap.values()),
      relations,
    };
  }

  // ── Q5 (v1.1): 暴雨内涝排水井与供水爆管空间联防 (hydro + hydraulic + gis) ──
  if (result.query_id === 'stormwater_v11_coupled') {
    if (result.rows.length === 0) return null;
    const leak = addLeakAnchor(true);
    const drainSources = isV11 ? ['hydro', 'gis', 'hydraulic'] : ['gis', 'hydraulic'];
    result.rows.forEach((row, idx) => {
      const did = String(row.drainId ?? '');
      const drain = drainById.get(did);
      if (!drain) return;
      const xz = cityToWorldXZ(drain.city_x, drain.city_y);
      const lvl = formatNum(row.waterLevelCm ?? drain.water_level_cm, 'cm', 0);
      addEntity({
        id: drain.drain_id,
        label: `${formatDrainName(drain, locale)} (${lvl})`,
        cls: isV11 ? ':StormwaterDrain' : ':Junction',
        sources: drainSources,
        mapping: 'hydro.stormwater_drain_nodes',
        hit: true,
        anchor: { x: xz.x, z: xz.z, dataY: 6 },
        labeled: idx < 4,
      });
      if (leak) {
        addRelation({
          from: drain.drain_id,
          to: leak.leak_id,
          label: 'geof:distance',
          hit: true,
          labeled: idx < 2,
        });
      }
    });
    if (!leak && entitiesMap.size > 1) {
      const drainIds = Array.from(entitiesMap.keys());
      for (let i = 1; i < Math.min(drainIds.length, 4); i++) {
        addRelation({
          from: drainIds[0],
          to: drainIds[i],
          label: 'geof:sfWithin',
          hit: true,
          labeled: i === 1,
        });
      }
    }
    return {
      classes: isV11
        ? [':WaterAsset', ':GeoFeature', ':StormwaterDrain', ':LeakEvent']
        : [':WaterAsset', ':GeoFeature', ':Junction', ':LeakEvent'],
      subclass: isV11
        ? [
            [':StormwaterDrain', ':WaterAsset'],
            [':StormwaterDrain', ':GeoFeature'],
            [':LeakEvent', ':GeoFeature'],
          ]
        : [
            [':Junction', ':WaterAsset'],
            [':LeakEvent', ':GeoFeature'],
          ],
      entities: Array.from(entitiesMap.values()),
      relations,
    };
  }

  // ── Generic Custom GeoSPARQL Query Mapper ──
  if (result.rows.length === 0) return null;
  const touchedClasses = new Set<string>();
  const touchedSubclasses = new Map<string, [string, string]>();
  const recordClass = (cls: string, parent: string) => {
    touchedClasses.add(cls);
    touchedClasses.add(parent);
    touchedSubclasses.set(`${cls}->${parent}`, [cls, parent]);
  };

  let labelBudget = 5;
  const rowEntityIds: string[][] = [];
  for (const row of result.rows) {
    const idsInRow: string[] = [];
    for (const val of Object.values(row)) {
      if (val === null || val === undefined) continue;
      const key = String(val);
      const fac = facById.get(key);
      if (fac) {
        const xz = cityToWorldXZ(fac.city_x, fac.city_y);
        recordClass(':SensitiveFacility', ':GeoFeature');
        addEntity({
          id: fac.facility_id,
          label: formatFacilityName(fac, locale),
          cls: ':SensitiveFacility',
          sources: ['gis', 'hydraulic'],
          mapping: 'gis.sensitive_facilities',
          hit: true,
          anchor: { x: xz.x, z: xz.z, dataY: 6 },
          labeled: !entitiesMap.has(fac.facility_id) && labelBudget-- > 0,
        });
        idsInRow.push(fac.facility_id);
        continue;
      }
      const valve = valveById.get(key);
      if (valve) {
        const xz = cityToWorldXZ(valve.city_x, valve.city_y);
        recordClass(':Valve', ':WaterAsset');
        addEntity({
          id: valve.valve_id,
          label: valve.valve_id,
          cls: ':Valve',
          sources: ['gis', 'hydraulic'],
          mapping: 'gis.valves',
          hit: true,
          anchor: { x: xz.x, z: xz.z, dataY: 0 },
          labeled: !entitiesMap.has(valve.valve_id) && labelBudget-- > 0,
        });
        idsInRow.push(valve.valve_id);
        continue;
      }
      const pipe = pipeById.get(key);
      if (pipe) {
        const pxz = cityToWorldXZ((pipe.from_x + pipe.to_x) * 0.5, (pipe.from_y + pipe.to_y) * 0.5);
        recordClass(':PipeSegment', ':WaterAsset');
        addEntity({
          id: pipe.pipe_id,
          label: pipe.pipe_id,
          cls: ':PipeSegment',
          sources: ['gis', 'hydraulic'],
          mapping: 'gis.water_pipes',
          hit: true,
          anchor: { x: pxz.x, z: pxz.z, dataY: 0 },
          labeled: !entitiesMap.has(pipe.pipe_id) && labelBudget-- > 0,
        });
        idsInRow.push(pipe.pipe_id);
        continue;
      }
      const node = nodeById.get(key);
      if (node) {
        const xz = cityToWorldXZ(node.city_x, node.city_y);
        recordClass(':Junction', ':WaterAsset');
        addEntity({
          id: node.node_id,
          label: formatNodeName(node, locale),
          cls: ':Junction',
          sources: ['gis', 'hydraulic'],
          mapping: 'gis.water_nodes',
          hit: true,
          anchor: { x: xz.x, z: xz.z, dataY: 0 },
          labeled: !entitiesMap.has(node.node_id) && labelBudget-- > 0,
        });
        idsInRow.push(node.node_id);
        continue;
      }
      const crew = crewById.get(key);
      if (crew) {
        const xz = cityToWorldXZ(crew.city_x, crew.city_y);
        recordClass(':RepairCrew', ':GeoFeature');
        addEntity({
          id: crew.crew_id,
          label: formatCrewName(crew, locale),
          cls: ':RepairCrew',
          sources: ['ops', 'hydraulic'],
          mapping: 'ops.repair_crews',
          hit: true,
          anchor: { x: xz.x, z: xz.z, dataY: 4 },
          labeled: !entitiesMap.has(crew.crew_id) && labelBudget-- > 0,
        });
        idsInRow.push(crew.crew_id);
        continue;
      }
      const drain = drainById.get(key);
      if (drain && isV11) {
        const xz = cityToWorldXZ(drain.city_x, drain.city_y);
        recordClass(':StormwaterDrain', ':WaterAsset');
        recordClass(':StormwaterDrain', ':GeoFeature');
        addEntity({
          id: drain.drain_id,
          label: formatDrainName(drain, locale),
          cls: ':StormwaterDrain',
          sources: ['hydro', 'gis', 'hydraulic'],
          mapping: 'hydro.stormwater_drain_nodes',
          hit: true,
          anchor: { x: xz.x, z: xz.z, dataY: 6 },
          labeled: !entitiesMap.has(drain.drain_id) && labelBudget-- > 0,
        });
        idsInRow.push(drain.drain_id);
      }
    }
    if (idsInRow.length > 0) rowEntityIds.push(idsInRow);
  }

  if (entitiesMap.size === 0) return null;

  const pred = /geof:distance/i.test(result.sparql)
    ? 'geof:distance'
    : /geof:sfWithin/i.test(result.sparql)
      ? 'geof:sfWithin'
      : /geof:sfIntersects/i.test(result.sparql)
        ? 'geof:sfIntersects'
        : 'geo:spatialRel';

  if (/LeakEvent/i.test(result.sparql) && activeLeak) {
    recordClass(':LeakEvent', ':GeoFeature');
    addLeakAnchor(true);
    for (const id of entitiesMap.keys()) {
      if (id !== activeLeak.leak_id) {
        addRelation({ from: activeLeak.leak_id, to: id, label: pred, hit: true });
      }
    }
  } else {
    for (const ids of rowEntityIds) {
      if (ids.length >= 2) {
        addRelation({ from: ids[0], to: ids[1], label: pred, hit: true });
      }
    }
  }

  return {
    classes: Array.from(touchedClasses),
    subclass: Array.from(touchedSubclasses.values()),
    entities: Array.from(entitiesMap.values()),
    relations,
  };
}

export function buildWaterQueryOverlayLabelMaps(overlay: VkgQueryOverlay | null): {
  entityLabels: Record<string, string>;
  relationLabels: Record<string, string>;
} {
  const entityLabels: Record<string, string> = {};
  const relationLabels: Record<string, string> = {};
  if (!overlay) return { entityLabels, relationLabels };

  for (const e of overlay.entities) {
    entityLabels[e.id] = e.label;
  }
  overlay.relations.forEach((rel, idx) => {
    relationLabels[`${rel.from}|${rel.to}|${idx}`] = rel.label;
    if (!(`${rel.from}|${rel.to}` in relationLabels)) {
      relationLabels[`${rel.from}|${rel.to}`] = rel.label;
    }
  });
  return { entityLabels, relationLabels };
}

export function buildWaterSelectionChain(
  selected: SelectedEntity | null,
  snapshot: Snapshot | null,
  locale: Locale = 'zh',
): VkgSelectionChain | null {
  if (!selected) return null;
  const isV11 = snapshot?.semantic_version === 'v1.1';
  const isEn = locale === 'en';

  switch (selected.kind) {
    case 'facility': {
      const f = selected.data;
      const xz = cityToWorldXZ(f.city_x, f.city_y);
      const scaledTop =
        f.facility_type === 'fire_hydrant'
          ? 12 * VKG_FLAT_SCALE
          : f.height_m * BUILDING_HEIGHT_SCALE * VKG_FLAT_SCALE;
      return {
        assetId: f.facility_id,
        label: `${formatFacilityName(f, locale)} (${f.pressure_m.toFixed(1)} mH₂O)`,
        anchor: { x: xz.x, z: xz.z, dataY: scaledTop },
        classes: [':SensitiveFacility', ':GeoFeature'],
        sources: ['gis', 'hydraulic'],
        mapping: 'gis.sensitive_facilities',
      };
    }
    case 'valve': {
      const v = selected.data;
      const xz = cityToWorldXZ(v.city_x, v.city_y);
      return {
        assetId: v.valve_id,
        label: `${formatValveName(v, locale)} (${formatStatusLabel(v.status, locale)})`,
        anchor: { x: xz.x, z: xz.z, dataY: 0 },
        classes: [':Valve', ':WaterAsset'],
        sources: ['gis', 'hydraulic'],
        mapping: 'gis.valves',
      };
    }
    case 'pipe': {
      const p = selected.data;
      const xz = cityToWorldXZ((p.from_x + p.to_x) * 0.5, (p.from_y + p.to_y) * 0.5);
      return {
        assetId: p.pipe_id,
        label: `${formatPipeName(p, locale)} (${p.flow_lps.toFixed(1)} L/s)`,
        anchor: { x: xz.x, z: xz.z, dataY: 0 },
        classes: [':PipeSegment', ':WaterAsset'],
        sources: ['gis', 'hydraulic'],
        mapping: 'gis.water_pipes ⋈ hydraulic',
      };
    }
    case 'node': {
      const n = selected.data;
      const xz = cityToWorldXZ(n.city_x, n.city_y);
      return {
        assetId: n.node_id,
        label: `${formatNodeName(n, locale)} (${n.pressure_m.toFixed(1)} mH₂O)`,
        anchor: { x: xz.x, z: xz.z, dataY: 0 },
        classes: [':Junction', ':WaterAsset'],
        sources: ['gis', 'hydraulic'],
        mapping: 'gis.water_nodes ⋈ hydraulic',
      };
    }
    case 'crew': {
      const c = selected.data;
      const xz = cityToWorldXZ(c.city_x, c.city_y);
      return {
        assetId: c.crew_id,
        label: `${formatCrewName(c, locale)} (${formatStatusLabel(c.status, locale)})`,
        anchor: { x: xz.x, z: xz.z, dataY: 4 },
        classes: [':RepairCrew', ':GeoFeature'],
        sources: ['ops'],
        mapping: 'ops.repair_crews',
      };
    }
    case 'leak': {
      const l = selected.data;
      const xz = cityToWorldXZ(l.city_x, l.city_y);
      return {
        assetId: l.leak_id,
        label: isEn
          ? `Burst ${l.pipe_id} (${l.leak_flow_lps.toFixed(1)} L/s)`
          : `爆管事件 ${l.pipe_id} (${l.leak_flow_lps.toFixed(1)} L/s)`,
        anchor: { x: xz.x, z: xz.z, dataY: 4 },
        classes: [':LeakEvent', ':GeoFeature'],
        sources: ['hydraulic', 'gis'],
        mapping: 'hydraulic.leak_events',
      };
    }
    case 'drain': {
      const d = selected.data;
      const xz = cityToWorldXZ(d.city_x, d.city_y);
      return {
        assetId: d.drain_id,
        label: `${formatDrainName(d, locale)} (${d.water_level_cm.toFixed(1)} cm)`,
        anchor: { x: xz.x, z: xz.z, dataY: 6 },
        classes: isV11 ? [':StormwaterDrain', ':WaterAsset', ':GeoFeature'] : [':Junction', ':WaterAsset'],
        sources: isV11 ? ['hydro', 'gis'] : ['gis'],
        mapping: 'hydro.stormwater_drain_nodes',
      };
    }
  }
}

export function describeVkgInfoTarget(
  target: VkgInfoTarget,
  snapshot: Snapshot | null,
  locale: Locale = 'zh',
): VkgInfoDetails {
  const version = snapshot?.semantic_version ?? 'v1.0';
  const isEn = locale === 'en';
  const sourceMetadata = getSourceMetadata(locale);
  const classMetadata = getClassMetadata(locale);

  if (target.type === 'source') {
    const meta = sourceMetadata[target.id];
    if (meta) {
      return {
        badge: 'POSTGIS SCHEMA',
        title: `Schema · ${meta.catalog}`,
        subtitle: meta.label,
        rows: [
          { label: isEn ? 'Role' : '角色定位', value: meta.role },
          { label: isEn ? 'Mapped Tables' : '映射数据表', value: meta.tables.join(', ') },
          {
            label: isEn ? 'Query Engine' : '查询方式',
            value: isEn
              ? IS_STATIC_MODE
                ? 'Precompiled Reformulation + Local PostGIS (PGlite WASM) Live Spatial Query'
                : 'Ontop 5.2.1 Read-Only Account ontop_ro'
              : IS_STATIC_MODE
                ? '预编译改写 + 本地 PostGIS (PGlite WASM) 实时空间查询'
                : 'Ontop 5.2.1 只读账号 ontop_ro',
          },
          { label: isEn ? 'Ontology Version' : '语义版本', value: version },
        ],
      };
    }
    return {
      badge: 'DATA SOURCE',
      title: target.id,
      subtitle: isEn ? 'PostGIS Schema Source' : 'PostGIS Schema 数据源',
      rows: [{ label: isEn ? 'Ontology Version' : '语义版本', value: version }],
    };
  }

  if (target.type === 'class') {
    const meta = classMetadata[target.id];
    if (meta) {
      return {
        badge: 'OWL 2 QL CLASS',
        title: target.name,
        subtitle: meta.iri,
        rows: [
          { label: isEn ? 'Standards' : '标准规范', value: meta.standard },
          { label: 'rdfs:subClassOf', value: meta.parent },
          { label: isEn ? 'R2RML Mapping' : 'R2RML 映射', value: meta.mapping },
          { label: isEn ? 'Semantics' : '语义说明', value: meta.description },
        ],
      };
    }
    return {
      badge: 'OWL 2 QL CLASS',
      title: target.name,
      subtitle: target.id,
      rows: [{ label: isEn ? 'Ontology Version' : '语义版本', value: version }],
    };
  }

  const layerDescriptions: Record<VkgLayerKey, VkgInfoDetails> = isEn
    ? {
        ontology: {
          badge: 'LAYER 3 · ONTOLOGY',
          title: 'Ontology Layer (SAREF4WATR / GeoSPARQL)',
          subtitle: `Ontop 5.2.1 TBox · Semantic Version ${version}`,
          rows: [
            { label: 'Standards Profile', value: 'ETSI SAREF4WATR · NGSI-LD · OGC GeoSPARQL · W3C PROV-O' },
            { label: 'Reasoning', value: 'Query-time OWL 2 QL subclass expansion (zero pre-materialization)' },
            {
              label: 'Online Evolution',
              value:
                version === 'v1.1'
                  ? 'v1.1 Active (:StormwaterDrain enabled)'
                  : 'v1.0 Baseline (ready to hot-upgrade to v1.1)',
            },
          ],
        },
        graph: {
          badge: 'LAYER 2 · VIRTUAL KG',
          title: 'Virtual Knowledge Graph Layer (VKG)',
          subtitle: 'On-demand urban water spatial entities & cross-schema fusion',
          rows: [
            { label: 'Cross-Source Join', value: 'Same IRI merges gis geometry + hydraulic telemetry + ops orders' },
            {
              label: 'Fusion Indicator',
              value: 'Outer rings and multi-color dots indicate entities spanning multiple PostGIS schemas',
            },
            { label: 'Spatial Predicates', value: 'geof:distance / geof:sfWithin / geof:sfIntersects / s4watr:isolates' },
          ],
        },
        mapping: {
          badge: 'LAYER 1 · R2RML',
          title: 'R2RML Spatial Mapping Layer',
          subtitle: IS_STATIC_MODE
            ? 'Precompiled Reformulation + Local PostGIS (PGlite WASM) Spatial Pushdown'
            : 'Ontop /ontop/reformulate live translation to PostGIS ST_* SQL',
          rows: [
            {
              label: 'Mapping File',
              value: `semantic/${version}/mapping.ttl (${IS_STATIC_MODE ? 'Same-Origin Verified' : 'Read-Only Mount'})`,
            },
            { label: 'Spatial Pushdown', value: 'ST_DistanceSphere · ST_Intersects · ST_Within · ST_AsText' },
            {
              label: 'Zero Migration',
              value: IS_STATIC_MODE
                ? 'All precompiled Ontop SQL executes live inside browser PostGIS 3.7 WASM (executedSql === ontopSql)'
                : 'Queries push down to PostGIS 16 directly without copying business tables',
            },
          ],
        },
        data: {
          badge: 'LAYER 0 · DATA SOURCES',
          title: 'Data Source Layer · Multi-Schema PostGIS',
          subtitle: IS_STATIC_MODE
            ? 'Surface Critical Assets + Subsurface EPANET 2.2 WASM Pipe Network + Local PGlite PostGIS'
            : 'Surface Critical Assets + Subsurface WNTR Pipe Network + Multi-Schema Pillars',
          rows: [
            { label: 'Active Schemas', value: version === 'v1.1' ? 'gis · hydraulic · ops · hydro' : 'gis · hydraulic · ops' },
            {
              label: 'Hydraulic Engine',
              value: IS_STATIC_MODE
                ? 'EPANET 2.2 WASM live hydraulic simulation (Net1.inp PDD)'
                : 'EPANET 2.2 / WNTR Net1.inp pressure-driven simulation (PDD)',
            },
            {
              label: 'Safety Guardrail',
              value: IS_STATIC_MODE
                ? 'PGlite Transaction + Local W3C SHACL (shacl-engine) + Auditable SHA-256 PROV-O Chain'
                : 'psycopg Transaction + pySHACL Validation + SHA-256 PROV-O Chain',
            },
          ],
        },
      }
    : {
        ontology: {
          badge: 'LAYER 3 · ONTOLOGY',
          title: '本体层 (SAREF4WATR / GeoSPARQL)',
          subtitle: `Ontop 5.2.1 TBox · 语义版本 ${version}`,
          rows: [
            { label: '标准子集', value: 'ETSI SAREF4WATR · NGSI-LD · OGC GeoSPARQL · W3C PROV-O' },
            { label: '推理机制', value: '查询时 OWL 2 QL 子类展开（零提前物化）' },
            { label: '动态演化', value: version === 'v1.1' ? '已激活 v1.1（含 :StormwaterDrain）' : 'v1.0 基线（可热切 v1.1）' },
          ],
        },
        graph: {
          badge: 'LAYER 2 · VIRTUAL KG',
          title: '虚拟知识图谱层 (VKG)',
          subtitle: '按需生成的城市供水空间实体与跨 Schema 融合',
          rows: [
            { label: '跨源融合', value: '同一 IRI 自动合并 gis 几何 + hydraulic 水力 + ops 工单' },
            { label: '融合标记', value: '带外环与多色圆点的实体表示一次查询跨多个 PostGIS Schema' },
            { label: '空间关系', value: 'geof:distance / geof:sfWithin / geof:sfIntersects / s4watr:isolates' },
          ],
        },
        mapping: {
          badge: 'LAYER 1 · R2RML',
          title: 'R2RML 空间映射层',
          subtitle: IS_STATIC_MODE
            ? '预编译改写 + 本地 PostGIS (PGlite WASM) 实时空间查询'
            : 'Ontop /ontop/reformulate 实时改写至 PostGIS ST_* SQL',
          rows: [
            { label: '映射文件', value: `semantic/${version}/mapping.ttl (${IS_STATIC_MODE ? '同源内置校验' : '只读挂载'})` },
            { label: '空间函数下推', value: 'ST_DistanceSphere · ST_Intersects · ST_Within · ST_AsText' },
            {
              label: '零数据搬迁',
              value: IS_STATIC_MODE
                ? '所有预编译 Ontop SQL 在浏览器 PostGIS 3.7 WASM 原样实时执行 (executedSql === ontopSql)'
                : '所有查询实时下推 PostGIS 16 执行，不复制业务表',
            },
          ],
        },
        data: {
          badge: 'LAYER 0 · DATA SOURCES',
          title: '数据源层 · PostGIS 多 Schema',
          subtitle: IS_STATIC_MODE
            ? '地上敏感建筑 + 地下 EPANET 2.2 WASM 管网 + 本地 PGlite PostGIS'
            : '地上敏感建筑 + 地下 WNTR 管网 + 多 Schema 柱体',
          rows: [
            { label: '在线 Schema', value: version === 'v1.1' ? 'gis · hydraulic · ops · hydro' : 'gis · hydraulic · ops' },
            {
              label: '水力底座',
              value: IS_STATIC_MODE
                ? 'EPANET 2.2 WASM 实时水力仿真 (Net1.inp PDD)'
                : 'EPANET 2.2 / WNTR Net1.inp 压力驱动仿真 (PDD)',
            },
            {
              label: '安全护栏',
              value: IS_STATIC_MODE
                ? 'PGlite 事务 + 本地 W3C SHACL (shacl-engine) + 本地可校验审计（SHA-256 PROV-O）'
                : '写回经 psycopg 事务 + 本地 pySHACL 校验 + PROV-O 哈希链',
            },
          ],
        },
      };

  return layerDescriptions[target.id];
}

// ── 4 Executive Guided Tour Scenarios (Data Flywheel + Hot Evolution + Safety Guardrail + Zero-ETL Value) ──
export const WATER_TOUR_STORAGE_KEY = 'vkg-exec-tour-seen-water';

export type WaterTourTabKey = 'query' | 'kinetic' | 'audit' | 'evolution';

export interface WaterTourHooks {
  getLocale?: () => Locale;
  getSnapshot: () => Snapshot | null;
  isV11Approved: () => boolean;
  setViewNoFly: (view: VkgView) => void;
  setInsets: (insets: Partial<VkgInsets>) => void;
  tourCamera: (step: VkgTourCameraStep | null) => void;
  setDrawerState: (open: boolean, tab?: WaterTourTabKey) => void;
  clearInspector: () => void;
  // Real async backend setup / read actions (honor AbortSignal)
  demoReset: (
    targetVersion: 'v1.0' | 'v1.1' | null,
    signal: AbortSignal,
  ) => Promise<DemoResetResponse>;
  injectBurst: (signal: AbortSignal) => Promise<{
    leak_flow_lps: number;
    pressure_drop_m: number;
    min_junction_pressure_m: number;
  }>;
  syncSnapshot: (signal?: AbortSignal) => Promise<Snapshot | null>;
  refreshAll: (
    signal?: AbortSignal,
    options?: { awaitSideChannels?: boolean },
  ) => Promise<Snapshot | null>;
  executePresetQuery: (
    queryId: string,
    signal: AbortSignal,
  ) => Promise<QueryExecutionResult>;
  prepareV11Candidate: (signal: AbortSignal) => Promise<{
    rowsSeeded: number;
    discoveredColumns: number;
    validatedPassed: boolean;
  }>;
  // Shared single-flight locked business actions (shared by right drawer, .tour-cta, and autoDemo)
  runRecklessCloseAction: () => Promise<VkgTourStepRuntimePatch>;
  runSafeBundleAction: () => Promise<VkgTourStepRuntimePatch>;
  runRollbackLatestAction: () => Promise<VkgTourStepRuntimePatch>;
  runApplyV11Action: () => Promise<VkgTourStepRuntimePatch>;
}

export const WATER_TOUR_MARKERS: Record<string, { zh: string; en: string }> = {
  'fw-sense': {
    zh: '主干爆管点与三甲医院',
    en: 'Trunk Burst & General Hospital',
  },
  'fw-guard': {
    zh: '安全红线拦截：医院不断水底线',
    en: 'Guardrail Intercept: Keep Hospital Pressurized',
  },
  'fw-act': {
    zh: '精准隔离阀与医院保压',
    en: 'Precision Isolation Valves & Hospital Pressure',
  },
  'fw-evolve': {
    zh: '全链路防篡改追溯与一键可逆撤回',
    en: 'Tamper-Evident Provenance & Reversible Undo',
  },
  'evo-reason': {
    zh: '已发现并批准 v1.1 候选（hydro.stormwater_drain_nodes）',
    en: 'v1.1 Candidate Discovered & Approved (hydro.stormwater_drain_nodes)',
  },
  'evo-apply': {
    zh: '请点右侧「▶ 热切生效 v1.1」',
    en: 'Click "▶ Apply v1.1" on the Right',
  },
  'evo-act': {
    zh: 'v1.1 供水 + 内涝空间联防',
    en: 'v1.1 Water Supply + Stormwater Joint Defense',
  },
  'safe-sense': {
    zh: '医院生命线保压红线 ≥ 15 mH₂O',
    en: 'Hospital Lifeline Guardrail ≥ 15 mH₂O',
  },
  'safe-block': {
    zh: '第一道防线：医院不断水红线拦截',
    en: '1st Defense: Pre-Commit SHACL Brake',
  },
  'safe-act': {
    zh: '第二道防线：合规精准隔离方案',
    en: '2nd Defense: Compliant Precision Isolation',
  },
  'safe-undo': {
    zh: '第三道防线：全链路防篡改一键撤回',
    en: '3rd Defense: Tamper-Evident One-Click Undo',
  },
  'val-data': {
    zh: '原有市政系统 · 数据不搬家',
    en: 'Legacy Municipal Systems · Zero Migration',
  },
  'val-mapping': {
    zh: '空间语义翻译层',
    en: 'Spatial Semantic Translation Layer',
  },
  'val-graph': {
    zh: '虚拟业务一张图',
    en: 'Unified Virtual Knowledge Graph',
  },
  'val-ontology': {
    zh: '业务规则与概念大脑',
    en: 'Domain Ontology & Rules Brain',
  },
};

export function getWaterTourCameraMarker(
  stepId: string | undefined,
  locale: Locale,
): string | undefined {
  if (!stepId) return undefined;
  const entry = WATER_TOUR_MARKERS[stepId];
  return entry ? entry[locale] : undefined;
}

export function getBurstHospitalFocus(snapshot: Snapshot | null): VkgTourFocus {
  const leak = snapshot?.leaks.find((l) => l.status === 'ACTIVE') ?? snapshot?.leaks[0];
  const hospital =
    snapshot?.facilities.find((f) => f.facility_id === 'FAC-HOSP-01') ??
    snapshot?.facilities.find((f) => f.facility_type === 'hospital');
  const lx = leak?.city_x ?? 660;
  const ly = leak?.city_y ?? 460;
  const hx = hospital?.city_x ?? 530;
  const hy = hospital?.city_y ?? 520;
  const pos = cityToWorld((lx + hx) * 0.5, (ly + hy) * 0.5, 14);
  return { x: pos.x, y: pos.y, z: pos.z, distance: 350, markerY: 64 };
}

export function getShaclHospitalValveFocus(snapshot: Snapshot | null): VkgTourFocus {
  const hospital =
    snapshot?.facilities.find((f) => f.facility_id === 'FAC-HOSP-01') ??
    snapshot?.facilities.find((f) => f.facility_type === 'hospital');
  const isoValve = snapshot?.valves.find((v) => v.valve_id === 'V-ISO-21A');
  const hx = hospital?.city_x ?? 530;
  const hy = hospital?.city_y ?? 520;
  const vx = isoValve?.city_x ?? 593;
  const vy = isoValve?.city_y ?? 460;
  const pos = cityToWorld((hx + vx) * 0.5, (hy + vy) * 0.5, 16);
  return { x: pos.x, y: pos.y, z: pos.z, distance: 340, markerY: 72 };
}

export function buildWaterTourScenarios(
  hooks: WaterTourHooks,
  locale: Locale = 'zh',
): VkgTourScenario[] {
  const isEn = locale === 'en';
  const currentLoc = (): Locale => hooks.getLocale?.() ?? locale;

  const ensureActiveBurst = async (signal: AbortSignal): Promise<Snapshot | null> => {
    const current = (await hooks.syncSnapshot(signal)) ?? hooks.getSnapshot();
    if (signal.aborted) return null;
    const hasActiveLeak = current?.leaks.some((l) => l.status === 'ACTIVE') ?? false;
    if (hasActiveLeak) return current;
    await hooks.injectBurst(signal);
    if (signal.aborted) return null;
    return hooks.refreshAll(signal);
  };

  return [
    // ── 剧本 1（默认首播 · 推荐）：数据飞轮与爆管应急闭环（6 步）──
    {
      id: 'water-flywheel-loop',
      label: isEn ? 'Data Flywheel Loop' : '数据飞轮闭环',
      tag: isEn ? 'Featured' : '推荐',
      summary: isEn
        ? 'End-to-end 5-stage loop: Sense → Reason → Guard → Act → Evolve with zero ETL'
        : '完整演练“感知触发 → 语义认知 → 红线拦截 → 精准执行 → 追溯反哺”五环闭环',
      steps: [
        {
          id: 'fw-sense',
          badge: isEn ? '1/5 Sense' : '1/5 感知触发',
          flywheelStage: 'sense',
          title: isEn
            ? 'Sudden Pressure Drop Wakes the AI Emergency Desk'
            : '管网压降瞬间唤醒 AI 应急智能体',
          text: isEn
            ? 'A burst hits trunk main P-21. Pressure sensors detect the sharp drop and wake the AI response desk immediately—focusing on the ruptured trunk and the adjacent City General Hospital with zero manual escalation delay.'
            : '中环配水主干 P-21 突发爆管，压力传感器实时捕捉骤降并自动唤醒 AI 应急台；无需人工层层上报，系统第一时间聚焦爆管主干段与紧邻的市中心三甲医院。',
          duration: 9,
          loadingText: isEn
            ? 'Resetting baseline state and injecting live P-21 trunk burst…'
            : '正在复位演练基态并注入中环主干 P-21 实时爆管…',
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setInsets({ right: 24, top: 64, bottom: 24 });
            hooks.setViewNoFly('physical');
            await hooks.demoReset('v1.0', signal);
            if (signal.aborted) return;
            const burst = await hooks.injectBurst(signal);
            if (signal.aborted) return;
            const snap = await hooks.refreshAll(signal);
            if (signal.aborted) return;
            const activeLoc = currentLoc();
            hooks.tourCamera({
              focus: getBurstHospitalFocus(snap),
              marker: getWaterTourCameraMarker('fw-sense', activeLoc),
            });
            const threatenedHospitals =
              snap?.facilities.filter(
                (f) => f.facility_type === 'hospital' && f.pressure_drop_m > 5,
              ).length ?? 1;
            const threatenedCritical =
              snap?.facilities.filter((f) => f.is_critical && f.pressure_drop_m > 5).length ?? 3;
            const project = (
              loc: Locale,
            ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
              const en = loc === 'en';
              return {
                agentBanner: {
                  status: 'triggered',
                  text: en
                    ? `AI Sense Alert: P-21 trunk leak ${burst.leak_flow_lps.toFixed(1)} L/s — pressure drop warning at nearby critical facilities!`
                    : `AI 感知唤醒：P-21 主干实时漏损 ${burst.leak_flow_lps.toFixed(1)} L/s，周边关键保压设施压降预警！`,
                },
                metrics: [
                  {
                    label: en ? 'Live Leak Flow' : '实时漏损流量',
                    value: `${burst.leak_flow_lps.toFixed(1)} L/s`,
                    tone: 'danger',
                  },
                  {
                    label: en ? 'Peak Pressure Drop' : '最大管网压降',
                    value: `-${burst.pressure_drop_m.toFixed(1)} mH₂O`,
                    tone: 'warn',
                  },
                  {
                    label: en ? 'Impacted Hospitals / Critical' : '受压降医院 / 关键设施',
                    value: en
                      ? `${threatenedHospitals} Hospital · ${threatenedCritical} Sites`
                      : `${threatenedHospitals} 医院 · ${threatenedCritical} 处`,
                    tone: 'warn',
                  },
                ],
              };
            };
            return { ...project(activeLoc), projectForLocale: project };
          },
        },
        {
          id: 'fw-reason',
          badge: isEn ? '2/5 Reason' : '2/5 语义认知',
          flywheelStage: 'reason',
          title: isEn
            ? 'Zero Data Copy: Pinpoint Threatened Hospitals Across 3 Systems'
            : '数据不搬家，跨三套市政系统秒级锁定受威胁医院',
          text: isEn
            ? 'Without copying GIS, hydraulic, or crew tables into a data lake, the unified virtual semantic layer joins all three systems in milliseconds to pinpoint every hospital, school, and fire hydrant within 500 m of the burst.'
            : '系统无需把地理、水力与抢修系统的数据搬进数据湖，而是通过统一语义层实时跨库联动，毫秒级锁定爆管点 500 米内全部受压降影响的医院、学校与消防栓。',
          duration: 10,
          loadingText: isEn
            ? 'Executing federated GeoSPARQL spatial join across GIS, hydraulics, and crews…'
            : '正在跨地理 / 水力 / 抢修三系统执行空间联合分析…',
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setInsets({ right: 24, top: 64, bottom: 24 });
            await ensureActiveBurst(signal);
            if (signal.aborted) return;
            hooks.setViewNoFly('layers');
            const res = await hooks.executePresetQuery('leak_affected_facilities', signal);
            if (signal.aborted) return;
            hooks.tourCamera({ layer: 'overview' });
            const criticalCount = res.rows.filter((r) => r.isCritical === true).length;
            const activeLoc = currentLoc();
            const project = (
              loc: Locale,
            ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
              const en = loc === 'en';
              return {
                agentBanner: {
                  status: 'info',
                  text: en
                    ? `Cross-DB Reasoning Complete: 3 legacy schemas ran in place, flagging ${res.row_count} impacted sites in ${res.latency_ms.toFixed(0)} ms`
                    : `跨库语义认知完成：原有 3 套市政库原地运行，${res.latency_ms.toFixed(0)} ms 内锁定 ${res.row_count} 处受波及建筑`,
                },
                metrics: [
                  {
                    label: en ? 'Sites Within 500 m' : '500m 受波及建筑',
                    value: en ? `${res.row_count} sites` : `${res.row_count} 处`,
                    tone: 'warn',
                  },
                  {
                    label: en ? 'Critical Protected Assets' : '关键保压设施',
                    value: en ? `${criticalCount} critical` : `${criticalCount} 处`,
                    tone: 'danger',
                  },
                  {
                    label: en ? 'Federated Latency' : '跨库实测耗时',
                    value: `${res.latency_ms.toFixed(0)} ms`,
                    tone: 'ok',
                  },
                ],
              };
            };
            return { ...project(activeLoc), projectForLocale: project };
          },
        },
        {
          id: 'fw-guard',
          badge: isEn ? '3/5 Guard · Hands-On' : '3/5 红线决策 · 动手体验',
          flywheelStage: 'guard',
          title: isEn
            ? 'Safety Guardrail Blocks Reckless Valve Closure to Protect Hospitals'
            : '安全红线拦截粗暴关阀，死守医院不断水底线',
          text: isEn
            ? 'First test closing the upstream trunk valves (V-TRUNK-111/112) directly: live hydraulic simulation forecasts hospital pressure crashing to 0.66 mH₂O (below the 15 mH₂O red line). Click the highlighted button to verify pre-commit interception!'
            : '先验证“粗暴关闭上游主干总阀（V-TRUNK-111/112）”：水力仿真预演将显示市中心三甲医院水压骤降至 0.66 mH₂O（低于 15 mH₂O 红线），请点击右侧聚光按钮或下方快捷按钮触发硬红线拦截！',
          duration: 0,
          targetSelector: '[data-tour-target="action-reckless-close"]',
          targetHint: isEn
            ? 'Click to test reckless trunk valve closure and trigger the hospital SHACL guardrail'
            : '点这里试探粗暴关总阀，检验医院保压硬红线拦截',
          ctaLabel: isEn ? 'Test Reckless Valve Close (Verify SHACL Block)' : '试执行粗暴关阀（验证红线拦截）',
          autoActionDelayMs: 1800,
          postActionHoldMs: 4400,
          loadingText: isEn
            ? 'Verifying burst state and arming pre-commit SHACL guardrail test…'
            : '正在确认爆管工况并准备红线拦截试探…',
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Awaiting guardrail probe: click the red "Test Reckless Close" button to verify atomic rollback (0 DB mutations)'
              : '等待红线试探：点击右侧红色「试执行粗暴关阀」或下方按钮，检验事务回滚零改库',
          },
          metrics: [
            { label: isEn ? 'Target Trunk Valves' : '试探目标阀门', value: 'V-TRUNK-111/112', tone: 'warn' },
            { label: isEn ? 'Hospital Floor Limit' : '医院保压红线', value: '≥ 15.0 mH₂O', tone: 'warn' },
            {
              label: isEn ? 'Expected Defense' : '预期防线动作',
              value: isEn ? 'SHACL Rollback' : 'SHACL 拦截回滚',
              tone: 'neutral',
            },
          ],
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setDrawerState(true, 'kinetic');
            hooks.setInsets({ right: 410, top: 64, bottom: 24 });
            const snap = await ensureActiveBurst(signal);
            if (signal.aborted) return;
            hooks.setViewNoFly('physical');
            hooks.tourCamera({
              focus: getShaclHospitalValveFocus(snap ?? hooks.getSnapshot()),
              marker: getWaterTourCameraMarker('fw-guard', currentLoc()),
            });
          },
          autoAction: () => hooks.runRecklessCloseAction(),
        },
        {
          id: 'fw-act',
          badge: isEn ? '4/5 Act · Hands-On' : '4/5 受控执行 · 动手体验',
          flywheelStage: 'act',
          title: isEn
            ? 'Click "Run Safe Bundle" for Surgical Isolation & Live Repressurization'
            : '点击「执行安全闭环方案」验证精准止损与 3D 实时复压',
          text: isEn
            ? 'Precision closure of both flanking isolation valves (V-ISO-21A/B) + main pump 1.15x boost + dispatching nearest crew CREW-01: click the highlighted green button to watch the 3D network stop leakage and restore hospital pressure!'
            : '精准关闭爆管两侧隔离阀（V-ISO-21A/B）+ 主泵 1.15x 环网增压 + 派最近抢修车 CREW-01：点击右侧聚光绿色按钮或下方快捷按钮，3D 地下管网与医院保压标签将实时止损复压！',
          duration: 0,
          targetSelector: '[data-tour-target="action-safe-bundle"]',
          targetHint: isEn
            ? 'Click to execute precision isolation + pump boost + crew dispatch in 3D'
            : '点这里执行精准隔离 + 增压 + 派车，3D 管网实时止损复压',
          ctaLabel: isEn ? 'Run Safe Bundle (Isolate + Boost + Dispatch)' : '执行安全闭环方案（止损 + 保压 + 留痕）',
          autoActionDelayMs: 1800,
          postActionHoldMs: 4400,
          loadingText: isEn
            ? 'Confirming P-21 burst state and preparing safe isolation bundle…'
            : '正在确认 P-21 爆管工况并就绪精准闭环方案…',
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Ready for approval: click the green "Run Safe Bundle" button to isolate the leak while keeping the hospital pressurized'
              : '等您现场拍板：点击右侧绿色「执行安全闭环方案」，验证既止损又保医院不断水',
          },
          metrics: [
            { label: isEn ? 'Isolation Valves' : '精准隔离阀', value: 'V-ISO-21A + 21B', tone: 'ok' },
            { label: isEn ? 'Loop Pressure Boost' : '环网增压保压', value: 'PUMP-9 1.15x', tone: 'ok' },
            { label: isEn ? 'Nearest Crew' : '最近抢修车队', value: 'CREW-01', tone: 'neutral' },
          ],
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setDrawerState(true, 'kinetic');
            hooks.setInsets({ right: 410, top: 64, bottom: 24 });
            const snap = await ensureActiveBurst(signal);
            if (signal.aborted) return;
            hooks.setViewNoFly('physical');
            hooks.tourCamera({
              focus: getShaclHospitalValveFocus(snap ?? hooks.getSnapshot()),
              marker: getWaterTourCameraMarker('fw-act', currentLoc()),
            });
          },
          autoAction: () => hooks.runSafeBundleAction(),
        },
        {
          id: 'fw-evolve',
          badge: isEn ? '5/5 Evolve · Hands-On' : '5/5 数据反哺 · 动手体验',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Tamper-Evident Audit Chain + One-Click Reversible Undo'
            : '全链路防篡改留痕 + 一键可逆撤回，反哺业务飞轮',
          text: isEn
            ? 'The right drawer now shows the "Provenance Audit" trail: every write-back carries a SHA-256 hash chain and supports row-versioned rollback. Click "↶ One-Click Undo" to restore the 3D hydraulic state cleanly!'
            : '右侧已切至「操作追溯」面板：每一笔写回均有 SHA-256 防篡改留痕并支持行版本校验回退。请点击聚光「↶ 一键撤回」或下方按钮，实时观察 3D 管网无损还原与撤回留痕入链！',
          duration: 0,
          targetSelector: '[data-tour-target="action-rollback-latest"]',
          targetHint: isEn
            ? 'Click to trigger row-versioned "One-Click Undo" and watch the 3D state restore'
            : '点这里体验防篡改行版本校验「一键撤回」，3D 工况实时还原',
          ctaLabel: isEn ? 'One-Click Undo Latest Action (Verify Rollback)' : '一键撤回最新处置（验证可逆回退）',
          autoActionDelayMs: 1800,
          postActionHoldMs: 4200,
          loadingText: isEn
            ? 'Verifying PROV-O SHA-256 chain and locating latest reversible operation…'
            : '正在校验操作追溯哈希链并定位最新可撤回记录…',
          agentBanner: {
            status: 'executed',
            text: isEn
              ? 'Reversible & auditable: click "↶ Undo" on the right to verify row versions and restore the baseline cleanly'
              : '可控可逆：点击右侧「↶ 一键撤回」校验行版本并无损还原管网工况',
          },
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setDrawerState(true, 'audit');
            hooks.setInsets({ right: 410, top: 64, bottom: 24 });
            hooks.setViewNoFly('physical');
            const snap = await hooks.refreshAll(signal, { awaitSideChannels: true });
            if (signal.aborted) return;
            const activeLoc = currentLoc();
            hooks.tourCamera({
              focus: getBurstHospitalFocus(snap),
              marker: getWaterTourCameraMarker('fw-evolve', activeLoc),
            });
            const chainValid = snap?.kpis.prov_chain_valid ?? false;
            const chainLen = snap?.kpis.prov_chain_length ?? 0;
            const leakFlow = snap?.kpis.total_leak_flow_lps ?? 0;
            const minCrit = snap?.kpis.min_critical_pressure_m ?? 0;
            const critCompliant = snap?.kpis.critical_compliant ?? false;
            const project = (
              loc: Locale,
            ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
              const en = loc === 'en';
              return {
                metrics: [
                  {
                    label: en ? 'Audit Chain Status' : '审计链状态',
                    value: chainValid
                      ? en
                        ? `Valid (${chainLen} entries)`
                        : `完整 (${chainLen} 条)`
                      : en
                        ? 'Verifying'
                        : '校验中',
                    tone: 'ok',
                  },
                  {
                    label: en ? 'Current Leak Flow' : '当前漏损流量',
                    value: `${leakFlow.toFixed(1)} L/s`,
                    tone: leakFlow === 0 ? 'ok' : 'warn',
                  },
                  {
                    label: en ? 'Min Hospital Pressure' : '医院最低保压',
                    value: `${minCrit.toFixed(1)} mH₂O`,
                    tone: critCompliant ? 'ok' : 'danger',
                  },
                ],
              };
            };
            return { ...project(activeLoc), projectForLocale: project };
          },
          autoAction: () => hooks.runRollbackLatestAction(),
        },
        {
          id: 'fw-summary',
          badge: isEn ? 'Loop Closed' : '闭环达成',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Urban Lifeline Data Flywheel Completed 1 Full Cycle!'
            : '城市生命线应急数据飞轮已跑通 1 轮！',
          text: isEn
            ? 'From pressure-drop sensing, zero-ETL diagnosis, and hospital SHACL guardrails to precision isolation and reversible audit—AI now operates inside a trustworthy closed loop. Switch to Scenario 2 above to watch 10s stormwater onboarding!'
            : '从爆管压降感知、跨系统零搬家诊断、医院不断水红线兜底，到精准止损执行与全链路可逆追溯——AI 在规则护栏内形成可信任的业务闭环。您可切换上方「新业务 10 秒热接入」观摩汛期内涝联防热扩展！',
          duration: 0,
          agentBanner: {
            status: 'evolved',
            text: isEn
              ? 'Loop complete: 1 full Data Flywheel cycle verified. Switch to Scenario 2 above for "10s Hot Onboarding".'
              : '闭环完成：数据飞轮已完整运转 1 轮，可切换上方剧本 2 观摩「新业务 10 秒热接入」',
          },
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setInsets({ right: 24, top: 64, bottom: 24 });
            hooks.setDrawerState(false);
            hooks.setViewNoFly('layers');
            const snap = (await hooks.syncSnapshot(signal)) ?? hooks.getSnapshot();
            if (signal.aborted) return;
            hooks.tourCamera({ layer: 'overview' });
            const minCrit = snap?.kpis.min_critical_pressure_m ?? 0;
            const critCompliant = snap?.kpis.critical_compliant ?? false;
            const leakFlow = snap?.kpis.total_leak_flow_lps ?? 0;
            const chainLen = snap?.kpis.prov_chain_length ?? 0;
            const project = (
              loc: Locale,
            ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
              const en = loc === 'en';
              return {
                metrics: [
                  {
                    label: en ? 'Min Hospital Pressure' : '医院最低保压',
                    value: `${minCrit.toFixed(1)} mH₂O`,
                    tone: critCompliant ? 'ok' : 'warn',
                  },
                  {
                    label: en ? 'Live Leak Flow' : '实时漏损',
                    value: `${leakFlow.toFixed(1)} L/s`,
                    tone: leakFlow === 0 ? 'ok' : 'warn',
                  },
                  {
                    label: en ? 'Provenance Chain' : '审计留痕',
                    value: en ? `${chainLen} verified` : `${chainLen} 条完整`,
                    tone: 'ok',
                  },
                ],
              };
            };
            return { ...project(currentLoc()), projectForLocale: project };
          },
        },
      ],
    },

    // ── 剧本 2（动态本体）：新业务 10 秒热接入（暴雨内涝联防，4 步）──
    {
      id: 'water-hot-evolution',
      label: isEn ? '10s Hot Onboarding' : '新业务 10 秒热接入',
      tag: isEn ? 'Dynamic Ontology' : '动态本体',
      summary: isEn
        ? 'Onboard stormwater drain sensors during flood season and hot-swap joint defense with zero code edits'
        : '汛期临时接入暴雨内涝排水井监测，零改代码热切上线联防闭环',
      steps: [
        {
          id: 'evo-sense',
          badge: isEn ? 'Pain Point' : '业务痛点',
          flywheelStage: 'sense',
          title: isEn
            ? 'Flood Season Challenge: Onboard Stormwater Drains into Water Command'
            : '汛期突发需求：把暴雨内涝排水井并入供水应急台',
          text: isEn
            ? 'Integrating drainage telemetry traditionally took 2–4 weeks of cross-team specs, staging tables, ETL pipelines, and API rewrites. With a dynamic ontology, live onboarding takes ~10 seconds.'
            : '过去每逢汛期要打通排水/气象部门的新增积水井监测，往往需要跨部门提需求、建中间表、改接口代码，耗时长达数周；而在动态本体架构下，整个接入只需十余秒。',
          duration: 8,
          loadingText: isEn
            ? 'Preparing v1.0 baseline state for hot-upgrade walkthrough…'
            : '正在准备 v1.0 演练起点工况…',
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Legacy timeline: 2–4 weeks (DDL + ETL + API rewrites) → Dynamic ontology: ~10 s zero-downtime hot swap'
              : '传统改造周期：2–4 周（建表 + ETL + 改接口） → 动态本体目标：~10 秒零停机热接入',
          },
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setInsets({ right: 24, top: 64, bottom: 24 });
            hooks.setViewNoFly('physical');
            const snap = hooks.getSnapshot();
            if (snap?.semantic_version === 'v1.1') {
              await hooks.demoReset('v1.0', signal);
              if (signal.aborted) return;
              await hooks.injectBurst(signal);
              if (signal.aborted) return;
              await hooks.refreshAll(signal);
              if (signal.aborted) return;
            }
            hooks.tourCamera({ layer: 'overview' });
          },
        },
        {
          id: 'evo-reason',
          badge: isEn ? 'Discovery & Validation' : '自动发现与校验',
          flywheelStage: 'reason',
          title: isEn
            ? 'AI Auto-Discovers Stormwater Table & Validates Pre-Flight Safety'
            : 'AI 自动识别新增暴雨内涝空间监测表并通过上线前校验',
          text: isEn
            ? '6 stormwater drain telemetry nodes land in the municipal DB. The dynamic ontology engine auto-discovers spatial geometry & water-level fields, generates the v1.1 mapping, and passes Ontop + 120 cm flood-shape validation with zero app code changes.'
            : '系统在原有市政数据库中接入 6 座暴雨排水井监测点，动态本体引擎立刻自动识别空间坐标与液位警戒字段、生成 v1.1 扩展方案并完成 Ontop + 120cm 内涝红线安全校验，业务代码零改动。',
          duration: 9,
          loadingText: isEn
            ? 'Seeding 6 stormwater drains, auto-discovering spatial schema, and validating v1.1…'
            : '正在写入 6 座暴雨排水井、自动识别空间字段并完成安全审批…',
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setInsets({ right: 24, top: 64, bottom: 24 });
            hooks.setViewNoFly('layers');
            const info = await hooks.prepareV11Candidate(signal);
            if (signal.aborted) return;
            const activeLoc = currentLoc();
            hooks.tourCamera({
              layer: 'data',
              marker: getWaterTourCameraMarker('evo-reason', activeLoc),
            });
            const project = (
              loc: Locale,
            ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
              const en = loc === 'en';
              return {
                agentBanner: {
                  status: 'triggered',
                  text: en
                    ? `Auto-discovered ${info.discoveredColumns} spatial columns and passed pre-flight checks; v1.1 package approved for hot swap`
                    : `自动发现与校验通过：识别 ${info.discoveredColumns} 列空间结构，v1.1 已获批准等待热切上线`,
                },
                metrics: [
                  {
                    label: en ? 'New Drain Sensors' : '新增排水井',
                    value: en ? `${info.rowsSeeded} drains` : `${info.rowsSeeded} 座`,
                    tone: 'ok',
                  },
                  {
                    label: en ? 'Discovered Columns' : '自动识别列',
                    value: en ? `${info.discoveredColumns} cols` : `${info.discoveredColumns} 列`,
                    tone: 'ok',
                  },
                  {
                    label: en ? 'Pre-Flight Validation' : '上线前安全校验',
                    value: info.validatedPassed
                      ? en
                        ? 'v1.1 Approved'
                        : '已批准 v1.1'
                      : en
                        ? 'Pending Review'
                        : '待复核',
                    tone: info.validatedPassed ? 'ok' : 'warn',
                  },
                ],
              };
            };
            return { ...project(activeLoc), projectForLocale: project };
          },
        },
        {
          id: 'evo-apply',
          badge: isEn ? 'Hands-On · Hot Apply' : '动手体验 · 热切上线',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Click "▶ Apply v1.1" to Watch Stormwater Drains Emerge in 3D'
            : '点击「▶ 热切生效 v1.1」见证 3D 舞台长出暴雨排水井',
          text: isEn
            ? 'Discovery and safety sign-off are complete in the right panel: click the highlighted green "▶ Apply v1.1" button while legacy DBs stay online. Immediately, 6 indigo stormwater drains and the 4th hydro pillar appear on stage!'
            : '右侧「动态扩展」已完成前置识别与安全审批：点击聚光绿色按钮「▶ 热切生效 v1.1」或下方快捷按钮，原业务库持续对外服务，切换完成后 3D 舞台立刻浮现 6 座蓝紫色排水井与第 4 根 hydro 数据源柱体！',
          duration: 0,
          targetSelector: '[data-tour-target="action-apply-v11"]',
          targetHint: isEn
            ? 'Click to hot-apply v1.1 with zero downtime and spawn 6 stormwater drains in 3D'
            : '点这里零停机热切 v1.1，3D 舞台立即长出 6 座暴雨排水井',
          ctaLabel: isEn ? 'Apply v1.1 Now (Activate Stormwater Drains)' : '热切生效 v1.1（上线暴雨排水井）',
          autoActionDelayMs: 1800,
          postActionHoldMs: 4500,
          loadingText: isEn
            ? 'Checking v1.1 candidate package and approval readiness…'
            : '正在确认 v1.1 候选扩展包与安全审批状态…',
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Zero-downtime hot swap ready: click "▶ Apply v1.1" on the right (0 service interruption)'
              : '零停机热切就绪：点击右侧「▶ 热切生效 v1.1」或下方按钮（原业务库零中断）',
          },
          metrics: [
            { label: isEn ? 'Candidate Package' : '候选版本', value: isEn ? 'v1.1 (Approved)' : 'v1.1 (已审批)', tone: 'ok' },
            { label: isEn ? 'Assets Ready' : '待上线监测点', value: isEn ? '6 Drains' : '6 座暴雨排水井', tone: 'neutral' },
            { label: isEn ? 'Backend Code Edits' : '业务代码改动', value: isEn ? '0 lines' : '0 行', tone: 'ok' },
          ],
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setDrawerState(true, 'evolution');
            hooks.setInsets({ right: 410, top: 64, bottom: 24 });
            if (!hooks.isV11Approved()) {
              await hooks.prepareV11Candidate(signal);
              if (signal.aborted) return;
            } else {
              await hooks.refreshAll(signal, { awaitSideChannels: true });
              if (signal.aborted) return;
            }
            hooks.setViewNoFly('layers');
            hooks.tourCamera({
              layer: 'data',
              marker: getWaterTourCameraMarker('evo-apply', currentLoc()),
            });
          },
          autoAction: () => hooks.runApplyV11Action(),
        },
        {
          id: 'evo-act',
          badge: isEn ? 'Joint Defense' : '联防闭环',
          flywheelStage: 'act',
          title: isEn
            ? 'Stormwater Sensors Immediately Join Spatial Emergency Analysis'
            : '暴雨内涝监测即刻并入城市生命线 AI 联防',
          text: isEn
            ? 'Drain water levels and pipe burst telemetry now fuse in a single spatial query—flagging flood-alert drains ≥ 120 cm and their exact distance to the trunk burst, while still supporting instant lossless rollback to v1.0.'
            : '新接入的排水井液位与供水爆管点立刻能在同一张空间视图里联合分析，自动标出超 120cm 高液位内涝风险井及其与爆管点的精确距离，随时也可一键无损切回 v1.0。',
          duration: 10,
          loadingText: isEn
            ? 'Running stormwater × pipe-burst spatial joint query…'
            : '正在执行暴雨内涝 × 供水爆管空间联防查询…',
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setDrawerState(false);
            hooks.setInsets({ right: 24, top: 64, bottom: 24 });
            const snap = await hooks.refreshAll(signal);
            if (signal.aborted) return;
            hooks.setViewNoFly('layers');
            const activeLoc = currentLoc();
            hooks.tourCamera({
              layer: 'graph',
              marker: getWaterTourCameraMarker('evo-act', activeLoc),
            });
            if (snap?.semantic_version === 'v1.1') {
              const q5 = await hooks.executePresetQuery('stormwater_v11_coupled', signal);
              if (signal.aborted) return;
              const floodCount = q5.rows.filter(
                (r) => String(r.drainStatus ?? '').toUpperCase() === 'FLOOD_ALERT',
              ).length;
              const project = (
                loc: Locale,
              ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
                const en = loc === 'en';
                return {
                  agentBanner: {
                    status: 'evolved',
                    text: en
                      ? `v1.1 Joint Defense Active: Joined ${q5.row_count} stormwater drains with burst geometry in ${q5.latency_ms.toFixed(0)} ms!`
                      : `v1.1 联防就绪：${q5.latency_ms.toFixed(0)} ms 内完成 ${q5.row_count} 座排水井与爆管点空间联防分析！`,
                  },
                  metrics: [
                    {
                      label: en ? 'Online Drains' : '在线排水井',
                      value: en ? `${q5.row_count} drains` : `${q5.row_count} 座`,
                      tone: 'ok',
                    },
                    {
                      label: en ? 'Flood Alert Drains' : '高液位内涝告警',
                      value: en ? `${floodCount} drains (≥120cm)` : `${floodCount} 座 (≥120cm)`,
                      tone: 'danger',
                    },
                    {
                      label: en ? 'Joint Query Latency' : '空间联防耗时',
                      value: `${q5.latency_ms.toFixed(0)} ms`,
                      tone: 'ok',
                    },
                  ],
                };
              };
              return { ...project(activeLoc), projectForLocale: project };
            }
            const semVer = snap?.semantic_version ?? 'v1.0';
            const project = (
              loc: Locale,
            ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
              const en = loc === 'en';
              return {
                agentBanner: {
                  status: 'info',
                  text: en
                    ? 'Still on v1.0 — go back one step and click "▶ Apply v1.1" to run the joint stormwater query live'
                    : '当前仍处于 v1.0，点击「上一步」完成热切 v1.1 即可现场运行暴雨联防查询',
                },
                metrics: [
                  { label: en ? 'Active Ontology' : '当前本体版本', value: semVer, tone: 'warn' },
                  {
                    label: en ? 'Drains Staged' : '已就绪排水井',
                    value: en ? '6 drains waiting' : '6 座待热切',
                    tone: 'neutral',
                  },
                ],
              };
            };
            return { ...project(activeLoc), projectForLocale: project };
          },
        },
      ],
    },

    // ── 剧本 3（安全兜底）：为什么敢让 AI 操控市政阀门（红线专题，4 步）──
    {
      id: 'water-safety-guardrail',
      label: isEn ? 'Why Trust AI on Valves' : 'AI 为何敢控阀门',
      tag: isEn ? 'Safety Guardrail' : '安全兜底',
      summary: isEn
        ? 'Answering the #1 operational question: SHACL pre-commit brake + hydraulic preflight + reversible undo'
        : '聚焦市政调度核心安全关切：硬红线拦截 + 仿真预演 + 全链路可逆撤回',
      steps: [
        {
          id: 'safe-sense',
          badge: isEn ? 'Scenario Setup' : '场景设定',
          flywheelStage: 'sense',
          title: isEn
            ? 'Core Question: What If AI Issues a Dangerous Valve Command?'
            : '核心关切：AI 参与市政阀门调度，出错怎么办？',
          text: isEn
            ? 'Municipal water supplies serve millions of residents and hospital lifelines—any reckless closure threatens outages. Let us inject a trunk P-21 burst and verify three hardened lines of defense.'
            : '供水管网关系百万市民与三甲医院生命线，任何一条误关阀指令都可能引发大面积停水。我们先把管网置入 P-21 主干爆管险情，现场检验三道硬安全防线。',
          duration: 8,
          loadingText: isEn
            ? 'Preparing P-21 trunk burst crisis scenario…'
            : '正在准备中环主干 P-21 爆管险情工况…',
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setInsets({ right: 24, top: 64, bottom: 24 });
            hooks.setViewNoFly('physical');
            await hooks.demoReset('v1.0', signal);
            if (signal.aborted) return;
            const burst = await hooks.injectBurst(signal);
            if (signal.aborted) return;
            const snap = await hooks.refreshAll(signal);
            if (signal.aborted) return;
            const activeLoc = currentLoc();
            hooks.tourCamera({
              focus: getShaclHospitalValveFocus(snap),
              marker: getWaterTourCameraMarker('safe-sense', activeLoc),
            });
            const project = (
              loc: Locale,
            ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
              const en = loc === 'en';
              return {
                agentBanner: {
                  status: 'triggered',
                  text: en
                    ? `Drill Armed: P-21 leak ${burst.leak_flow_lps.toFixed(1)} L/s — ready to test the 1st SHACL guardrail`
                    : `演练就绪：P-21 爆管漏损 ${burst.leak_flow_lps.toFixed(1)} L/s，准备校验第一道红线防线`,
                },
                metrics: [
                  { label: en ? 'Hospital Guardrail' : '医院保压红线', value: '≥ 15.0 mH₂O', tone: 'warn' },
                  {
                    label: en ? 'Active Burst Leak' : '当前爆管漏损',
                    value: `${burst.leak_flow_lps.toFixed(1)} L/s`,
                    tone: 'danger',
                  },
                ],
              };
            };
            return { ...project(activeLoc), projectForLocale: project };
          },
        },
        {
          id: 'safe-block',
          badge: isEn ? 'Defense 1 · Pre-Commit Brake' : '第一道防线 · 事前拦截',
          flywheelStage: 'guard',
          title: isEn
            ? 'Simulate Before Commit: Unsafe Actions Vetoed Pre-Write'
            : '先算后做：危险指令在入库前被红线一票否决',
          text: isEn
            ? 'Before committing any DB write, the engine runs hydraulic preflight and validates every hospital & hydrant via SHACL. Click the red button to watch an unsafe trunk close get blocked with 0 persisted mutations!'
            : '系统在数据库事务提交前先调用真实水力仿真预演，再由规则护栏逐一校验医院与消防栓水压。请点击右侧聚光「✕ 试执行粗暴关阀」或下方按钮，检验危险指令被当场拦下且生产库零改动！',
          duration: 0,
          targetSelector: '[data-tour-target="action-reckless-close"]',
          targetHint: isEn
            ? 'Click to probe reckless closure and watch Defense 1 block the transaction'
            : '点这里试探危险关总阀，检验第一道防线红线拦截',
          ctaLabel: isEn ? 'Test Reckless Valve Close (Defense 1)' : '试执行粗暴关阀（验证第一道红线）',
          autoActionDelayMs: 1800,
          postActionHoldMs: 4400,
          loadingText: isEn
            ? 'Confirming burst state and arming pre-commit hydraulic probe…'
            : '正在确认爆管工况并就绪危险关阀预演…',
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Defense 1 probe: click the red button to observe the 0.66 mH₂O hospital SHACL violation & rollback'
              : '检验第一道防线：点击试探粗暴关总阀，观察医院 0.66 mH₂O 违例拦截与事务回滚',
          },
          metrics: [
            { label: isEn ? 'Hospital Floor Limit' : '医院保压红线', value: '≥ 15.0 mH₂O', tone: 'warn' },
            {
              label: isEn ? 'Validation Engine' : '校验机制',
              value: IS_STATIC_MODE
                ? 'EPANET WASM + W3C SHACL'
                : isEn
                  ? 'Transactional Preflight + pySHACL'
                  : '事务内仿真 + pySHACL',
              tone: 'neutral',
            },
          ],
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setDrawerState(true, 'kinetic');
            hooks.setInsets({ right: 410, top: 64, bottom: 24 });
            const snap = await ensureActiveBurst(signal);
            if (signal.aborted) return;
            hooks.setViewNoFly('physical');
            hooks.tourCamera({
              focus: getShaclHospitalValveFocus(snap ?? hooks.getSnapshot()),
              marker: getWaterTourCameraMarker('safe-block', currentLoc()),
            });
          },
          autoAction: () => hooks.runRecklessCloseAction(),
        },
        {
          id: 'safe-act',
          badge: isEn ? 'Defense 2 · Compliant Act' : '第二道防线 · 精准执行',
          flywheelStage: 'act',
          title: isEn
            ? 'Compliant Precision Plan Passes SHACL & Restores Pressure'
            : '精准保压方案通过红线放行：点击绿色按钮实时复压',
          text: isEn
            ? 'Isolating only the flanking valves plus a 1.15x pump boost restores every hospital and fire hydrant above 78 mH₂O in preflight simulation—earning a green SHACL pass! Click the green button to commit.'
            : '只隔离爆管两侧阀门并同步微调主泵 1.15x 增压，水力预演确认全部医院与消防栓水压恢复至 78 mH₂O 以上，红线绿灯放行！请点击右侧聚光绿色按钮或下方快捷按钮验证。',
          duration: 0,
          targetSelector: '[data-tour-target="action-safe-bundle"]',
          targetHint: isEn
            ? 'Click to execute the compliant isolation bundle and repressurize in 3D'
            : '点这里执行合规精准隔离方案，检验 3D 管网实时复压',
          ctaLabel: isEn ? 'Run Safe Bundle (Defense 2)' : '执行安全闭环方案（验证第二道防线）',
          autoActionDelayMs: 1800,
          postActionHoldMs: 4400,
          loadingText: isEn
            ? 'Confirming burst state and arming compliant precision bundle…'
            : '正在确认爆管工况并就绪合规精准方案…',
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Click the green "Run Safe Bundle" button to verify SHACL pass & zero leak flow'
              : '请点击右侧绿色「执行安全闭环方案」，验证合规放行与漏损归零',
          },
          metrics: [
            { label: isEn ? 'Isolation Valves' : '精准隔离阀', value: 'V-ISO-21A + 21B', tone: 'ok' },
            { label: isEn ? 'Main Pump Boost' : '主泵环网增压', value: 'PUMP-9 1.15x', tone: 'ok' },
          ],
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setDrawerState(true, 'kinetic');
            hooks.setInsets({ right: 410, top: 64, bottom: 24 });
            const snap = await ensureActiveBurst(signal);
            if (signal.aborted) return;
            hooks.setViewNoFly('physical');
            hooks.tourCamera({
              focus: getShaclHospitalValveFocus(snap ?? hooks.getSnapshot()),
              marker: getWaterTourCameraMarker('safe-act', currentLoc()),
            });
          },
          autoAction: () => hooks.runSafeBundleAction(),
        },
        {
          id: 'safe-undo',
          badge: isEn ? 'Defense 3 · Reversible Undo' : '第三道防线 · 一键可逆',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Full Provenance + One-Click Undo: Auditable & Reversible'
            : '全链路留痕 + 一键撤回：每一步都敢查、都能回退',
          text: isEn
            ? 'The "Provenance Audit" drawer logs tamper-evident SHA-256 hashes and before/after state snapshots for every committed action. Click "↶ Undo" to verify optimistic row-version rollback and live 3D restoration!'
            : '右侧「操作追溯」记录了每一笔生效操作的防篡改哈希与前后工况快照；请点击聚光「↶ 一键撤回」或下方按钮，检验行版本校验无损回退与 3D 管网实时同步还原！',
          duration: 0,
          targetSelector: '[data-tour-target="action-rollback-latest"]',
          targetHint: isEn
            ? 'Click to undo the latest action with row-version checks & 3D restore'
            : '点这里一键撤回最新处置，检验行版本校验与 3D 实时还原',
          ctaLabel: isEn ? 'One-Click Undo Latest (Defense 3)' : '一键撤回最新处置（验证第三道防线）',
          autoActionDelayMs: 1800,
          postActionHoldMs: 4200,
          loadingText: isEn
            ? 'Loading PROV-O audit trail and locating latest reversible operation…'
            : '正在加载操作追溯链并定位最新可撤回操作…',
          agentBanner: {
            status: 'executed',
            text: isEn
              ? 'All 3 defenses active: Pre-commit SHACL veto + Compliant transactional boost + Tamper-evident undo'
              : '三道防线齐备：事前仿真拦截 + 事中事务保压 + 事后防篡改一键撤回',
          },
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setDrawerState(true, 'audit');
            hooks.setInsets({ right: 410, top: 64, bottom: 24 });
            hooks.setViewNoFly('physical');
            const snap = await hooks.refreshAll(signal, { awaitSideChannels: true });
            if (signal.aborted) return;
            hooks.tourCamera({
              focus: getBurstHospitalFocus(snap),
              marker: getWaterTourCameraMarker('safe-undo', currentLoc()),
            });
          },
          autoAction: () => hooks.runRollbackLatestAction(),
        },
      ],
    },

    // ── 剧本 4（商业价值）：零搬家全局指挥（四层直观解构，5 步）──
    {
      id: 'water-zero-etl-value',
      label: isEn ? 'Zero-ETL Command' : '零搬家全局指挥',
      tag: isEn ? 'Business Value' : '商业价值',
      summary: isEn
        ? '5 plain-language steps explaining cross-department command without building a massive data warehouse'
        : '纯大白话 5 步拆解：为什么不用重建数据中台就能跨部门全局指挥',
      steps: [
        {
          id: 'val-overview',
          badge: isEn ? 'Architecture' : '架构全景',
          flywheelStage: 'reason',
          title: isEn
            ? '4-Layer Perspective: Unified Command Without Building a Data Lake'
            : '四层透视：不建大中台，照样全局一网统管',
          text: isEn
            ? 'Traditional cross-agency integration demands months of ETL pipelines and stale batch syncs. A Virtual Knowledge Graph decouples business semantics from storage—delivering unified live command across four layers with zero copying.'
            : '传统跨部门联动必须先花半年建数据仓库、做定时同步，数据永远滞后；虚拟知识图谱把“业务理解”和“底层存储”解耦，四层协同实现零搬家实时指挥。',
          duration: 8,
          loadingText: isEn
            ? 'Expanding 4-layer VKG architecture and executing a live cross-DB query…'
            : '正在展开四层全景并运行一次跨库实时查询…',
          enter: async ({ signal }) => {
            hooks.clearInspector();
            hooks.setInsets({ right: 24, top: 64, bottom: 24 });
            await ensureActiveBurst(signal);
            if (signal.aborted) return;
            hooks.setViewNoFly('layers');
            const res = await hooks.executePresetQuery('leak_affected_facilities', signal);
            if (signal.aborted) return;
            hooks.tourCamera({ layer: 'overview' });
            const project = (
              loc: Locale,
            ): Omit<VkgTourStepRuntimePatch, 'projectForLocale'> => {
              const en = loc === 'en';
              return {
                agentBanner: {
                  status: 'info',
                  text: en
                    ? `Live Federated Proof: 0 redundant data copies, cross-system join finished in ${res.latency_ms.toFixed(0)} ms`
                    : `实时联邦实测：0 份冗余拷贝，${res.latency_ms.toFixed(0)} ms 完成跨三系统联合计算`,
                },
                metrics: [
                  {
                    label: en ? 'Data Migrated' : '数据搬迁量',
                    value: en ? '0 bytes' : '0 字节',
                    tone: 'ok',
                  },
                  {
                    label: en ? 'Query Latency' : '查询延迟',
                    value: `${res.latency_ms.toFixed(0)} ms`,
                    tone: 'ok',
                  },
                ],
              };
            };
            return { ...project(currentLoc()), projectForLocale: project };
          },
        },
        {
          id: 'val-data',
          badge: isEn ? 'Layer 1 · Legacy DBs' : '第 1 层 · 原有系统',
          flywheelStage: 'sense',
          title: isEn
            ? 'Legacy Systems Untouched: Data Stays in Each Department'
            : '原有市政系统不动：数据留在各自部门库里',
          text: isEn
            ? 'The bottom pillars are the existing GIS, hydraulic telemetry, and repair crew databases—each department runs its own stack undisturbed, protecting legacy investments and preventing stale sync lag or data sprawl.'
            : '底部柱体是市政原有的空间地理库、水力传感库和抢修工单库——各业务部门照常运行自己的系统，既保护既有投资，又避免敏感数据外流和同步延迟。',
          duration: 8,
          enter: () => {
            hooks.setInsets({ right: 24, top: 64, bottom: 24 });
            hooks.setViewNoFly('layers');
            hooks.tourCamera({
              layer: 'data',
              marker: getWaterTourCameraMarker('val-data', currentLoc()),
            });
          },
        },
        {
          id: 'val-mapping',
          badge: isEn ? 'Layer 2 · Translation' : '第 2 层 · 语义翻译',
          flywheelStage: 'reason',
          title: isEn
            ? 'Spatial Mapping: Translating Commander Questions to Native SQL'
            : '空间语义翻译：把管理问题自动翻成底层库语言',
          text: isEn
            ? 'When a commander asks which hospitals fall within 500 m of the burst, this R2RML layer compiles the question into native PostGIS spatial predicates pushed directly to the source databases.'
            : '当指挥员问“爆管 500 米内有哪些医院受影响”，这一层自动把问题实时翻译为底层空间数据库原生查询并直接下推计算，只取回最终结果。',
          duration: 8,
          enter: () => {
            hooks.setInsets({ right: 24, top: 64, bottom: 24 });
            hooks.setViewNoFly('layers');
            hooks.tourCamera({
              layer: 'mapping',
              marker: getWaterTourCameraMarker('val-mapping', currentLoc()),
            });
          },
        },
        {
          id: 'val-graph',
          badge: isEn ? 'Layer 3 · Virtual Graph' : '第 3 层 · 业务一张图',
          flywheelStage: 'act',
          title: isEn
            ? 'Virtual Business Graph: Live Cross-Agency Fusion on Demand'
            : '虚拟业务一张图：跨部门信息按需实时融合',
          text: isEn
            ? 'Nodes with outer halos and multi-color dots fuse GIS building footprints, live pressures, and nearest repair teams into one virtual graph—and release memory as soon as the query ends.'
            : '带外环和多色圆点的亮点表明：医院的地理轮廓、实时水压和周边抢修车队已按同一对象自动汇聚成一张活的业务图谱，查询结束即释资源，绝不囤积过期副本。',
          duration: 9,
          enter: () => {
            hooks.setInsets({ right: 24, top: 64, bottom: 24 });
            hooks.setViewNoFly('layers');
            hooks.tourCamera({
              layer: 'graph',
              marker: getWaterTourCameraMarker('val-graph', currentLoc()),
            });
          },
        },
        {
          id: 'val-ontology',
          badge: isEn ? 'Layer 4 · Rules Brain' : '第 4 层 · 规则大脑',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Domain Ontology Brain: Reusable Concepts & Seconds-Fast Expansion'
            : '业务规则与概念大脑：可沉淀、可复用、可秒级扩展',
          text: isEn
            ? 'The top layer captures urban water standards and the hospital pressure-preservation guardrail. New domains such as stormwater monitoring hot-plug right here in seconds without touching core pipelines.'
            : '顶层沉淀了城市供水的统一概念与“医院不断水”安全红线；新业务（如暴雨内涝）只需在此增量挂接规则即可秒级上线，成为越用越聪明的城市生命线数字底座。',
          duration: 9,
          enter: () => {
            hooks.setInsets({ right: 24, top: 64, bottom: 24 });
            hooks.setViewNoFly('layers');
            hooks.tourCamera({
              layer: 'ontology',
              marker: getWaterTourCameraMarker('val-ontology', currentLoc()),
            });
          },
        },
      ],
    },
  ];
}
