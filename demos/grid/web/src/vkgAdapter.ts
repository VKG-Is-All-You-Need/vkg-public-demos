/**
 * 薄业务适配器：将 demo-grid 智能配电网（IEEE 33-Bus / IEC CIM / PostgreSQL 多 Schema）
 * 映射到原生 `vkg-3d-layers` 四层 3D 引擎的三份只读数据契约：
 *   1. VkgLayerConfig（数据源柱体、IEC CIM 本体类、33 母线背景暗点、动态演化 v1.0 ↔ v1.1）
 *   2. VkgQueryOverlay（真实 Ontop 5.2.1 SPARQL 返回行 → 四阶段查询动画 + 跨 Schema 融合）
 *   3. VkgSelectionChain（点选物理变电站/母线/医院/线路/V2G 站点 → 四层对应链）
 *
 * 世界坐标统一缩放对齐至参考站点舒适尺度：
 *   X ∈ [-480, 480], Z ∈ [-340, 340], halfW = 510, halfD = 370,
 *   LAYER = { mapping: 190, graph: 380, ontology: 570 }, PILLAR_TOP = 40。
 */
import type { Locale } from 'vkg-i18n';
import {
  formatCrewName,
  formatCustomerName,
  formatLineName,
  formatScenarioName,
  formatShortCustomerName,
  formatV2GHubName,
} from './i18n/domain';
import type {
  ActionResult,
  AuditResponse,
  BusData,
  CrewData,
  DemoResetResponse,
  EvolutionStatus,
  GridSnapshot,
  LineData,
  SelectedAsset,
  ThemeMode,
  V2GHubData,
  VkgQueryResult,
} from './types';
import { VKG_FLAT_SCALE } from 'vkg-3d-layers/vkgLayers';
import type {
  VkgAmbientAnchor,
  VkgCameraPose,
  VkgClassSpec,
  VkgEntityOverlay,
  VkgInfoTarget,
  VkgLayerConfig,
  VkgMode,
  VkgQueryOverlay,
  VkgRelationOverlay,
  VkgSelectionChain,
  VkgSourceSpec,
  VkgTourCameraStep,
  VkgTourScenario,
  VkgView,
} from 'vkg-3d-layers/vkgTypes';

export const GRID_WORLD_BOUNDS = {
  halfW: 510,
  halfD: 370,
  ontologyHalfW: 500,
  ontologyHalfD: 210,
} as const;

/** 将后端原始沙盘坐标（X ∈ [-340, 350], Z ∈ [-135, 185]）缩放对齐至原生 VKG 工程世界尺度。 */
export function toWorldX(rawX: number): number {
  return (rawX - 5) * 1.32;
}

export function toWorldZ(rawZ: number): number {
  return (rawZ - 25) * 1.75;
}

export function toWorldPos(rawX: number, rawZ: number): { x: number; z: number } {
  return { x: toWorldX(rawX), z: toWorldZ(rawZ) };
}

export function getV2GWorldPos(hub: Pick<V2GHubData, 'x_pos' | 'z_pos'>): { x: number; z: number } {
  const bx = toWorldX(hub.x_pos);
  const bz = toWorldZ(hub.z_pos);
  return {
    x: bx + 36,
    z: bz + (bz > 120 ? -38 : 38),
  };
}

export function themeToVkgMode(theme: ThemeMode): VkgMode {
  return theme === 'dark' ? 'night' : 'day';
}

export function getBusLandmarkHeight(bus: BusData): number {
  if (bus.customer_type === 'substation') return 38;
  if (bus.customer_type === 'hospital') return 48;
  if (bus.customer_type === 'datacenter') return bus.bus_id === 29 ? 64 : 38;
  if (bus.customer_type === 'metro') return 28;
  if (bus.bus_id === 23) return 34;
  if ([3, 14, 19, 24, 30, 31].includes(bus.bus_id)) return 24;
  return bus.load_tier === 0 ? 26 : bus.load_tier === 1 ? 22 : 18;
}

function getGridSources(locale: Locale): readonly VkgSourceSpec[] {
  const isEn = locale === 'en';
  return [
    {
      id: 'pms',
      catalog: 'pms',
      label: isEn ? 'Asset Registry' : '资产台账',
      color: '#4f8df7',
      enabled: true,
      tables: ['pms.substations', 'pms.buses', 'pms.lines'],
    },
    {
      id: 'scada',
      catalog: 'scada',
      label: isEn ? 'Live Power Telemetry' : '实时潮流遥测',
      color: '#49bbdd',
      enabled: true,
      tables: ['scada.bus_telemetry', 'scada.line_telemetry', 'scada.grid_events', 'scada.sim_state'],
    },
    {
      id: 'erp',
      catalog: 'erp',
      label: isEn ? 'Crews & Spares' : '班组备件工单',
      color: '#e6c07b',
      enabled: true,
      tables: ['erp.crews', 'erp.spare_parts', 'erp.work_orders'],
    },
  ];
}

function getDerSourceV11(locale: Locale): VkgSourceSpec {
  return {
    id: 'der',
    catalog: 'der',
    label: locale === 'en' ? 'V2G Solar+Storage' : 'V2G 光储充',
    color: '#34d399',
    enabled: true,
    isNew: true,
    tables: ['der.v2g_charging_hubs'],
  };
}

const BASE_CLASSES: readonly VkgClassSpec[] = [
  { id: ':PowerSystemResource', label: ':PowerSystemResource', isParent: true },
  { id: ':ConductingEquipment', label: ':ConductingEquipment', isParent: true },
  { id: ':Substation', label: ':Substation' },
  { id: ':BusNode', label: ':BusNode' },
  { id: ':CriticalLoad', label: ':CriticalLoad' },
  { id: ':ACLineSegment', label: ':ACLineSegment' },
  { id: ':TieSwitch', label: ':TieSwitch' },
  { id: ':MaintenanceCrew', label: ':MaintenanceCrew' },
];

const V2G_CLASS_V11: VkgClassSpec = {
  id: ':V2GChargingHub',
  label: ':V2GChargingHub',
  isNew: true,
};

const BASE_SUBCLASSES: readonly [string, string][] = [
  [':Substation', ':PowerSystemResource'],
  [':BusNode', ':PowerSystemResource'],
  [':CriticalLoad', ':PowerSystemResource'],
  [':ACLineSegment', ':ConductingEquipment'],
  [':TieSwitch', ':ConductingEquipment'],
  [':MaintenanceCrew', ':PowerSystemResource'],
];

const V2G_SUBCLASS_V11: [string, string] = [':V2GChargingHub', ':ConductingEquipment'];

const PARENT_BY_CLASS: Record<string, string> = {
  ':Substation': ':PowerSystemResource',
  ':BusNode': ':PowerSystemResource',
  ':CriticalLoad': ':PowerSystemResource',
  ':ACLineSegment': ':ConductingEquipment',
  ':TieSwitch': ':ConductingEquipment',
  ':MaintenanceCrew': ':PowerSystemResource',
  ':V2GChargingHub': ':ConductingEquipment',
};

export function isV11Active(snapshot: GridSnapshot | null): boolean {
  return Boolean(snapshot && (snapshot.semantic_version === 'v1.1' || snapshot.v2g_visible_in_vkg));
}

export function buildVkgLayerConfig(
  snapshot: GridSnapshot | null,
  theme: ThemeMode,
  initialView: VkgView = 'physical',
  locale: Locale = 'zh',
): VkgLayerConfig {
  const evolved = isV11Active(snapshot);
  const baseSources = getGridSources(locale);
  const sources: VkgSourceSpec[] = evolved
    ? [...baseSources, getDerSourceV11(locale)]
    : [...baseSources];
  const classes: VkgClassSpec[] = evolved
    ? [...BASE_CLASSES.map((c) => ({ ...c })), { ...V2G_CLASS_V11 }]
    : BASE_CLASSES.map((c) => ({ ...c }));
  const subclasses: [string, string][] = evolved
    ? [...BASE_SUBCLASSES, V2G_SUBCLASS_V11]
    : [...BASE_SUBCLASSES];

  const ambientAnchors: VkgAmbientAnchor[] = [];
  if (snapshot) {
    for (const bus of snapshot.buses) {
      const { x, z } = toWorldPos(bus.x_pos, bus.z_pos);
      ambientAnchors.push({ id: `bus-${bus.bus_id}`, x, z });
    }
    if (evolved) {
      for (const hub of snapshot.v2g_hubs) {
        const { x, z } = getV2GWorldPos(hub);
        ambientAnchors.push({ id: `v2g-${hub.hub_id}`, x, z });
      }
    }
  }

  const isEn = locale === 'en';
  return {
    bounds: {
      halfW: GRID_WORLD_BOUNDS.halfW,
      halfD: GRID_WORLD_BOUNDS.halfD,
      ontologyHalfW: GRID_WORLD_BOUNDS.ontologyHalfW,
      ontologyHalfD: GRID_WORLD_BOUNDS.ontologyHalfD,
    },
    locale,
    layerLabels: isEn
      ? {
          ontology: {
            title: 'Ontology & Rules',
            note: evolved
              ? 'IEC CIM Core Assets & V2G Guardrails (v1.1)'
              : 'IEC CIM Core Assets & Safety Guardrails (v1.0)',
          },
          graph: {
            title: 'Virtual Knowledge Graph',
            note: 'On-Demand Cross-System Fusion · Zero ETL',
          },
          mapping: {
            title: 'R2RML Mapping',
            note: 'Translate SPARQL into Multi-Schema SQL',
          },
          data: {
            title: 'Source DBs · Zero Movement',
            note: evolved ? 'pms / scada / erp / der Federated' : 'pms / scada / erp Federated',
          },
        }
      : {
          ontology: {
            title: '业务规则与概念',
            note: evolved ? '配网核心资产与 V2G 统一业务规则 (v1.1)' : '配网核心资产与安全红线定义 (v1.0)',
          },
          graph: {
            title: '虚拟业务一张图',
            note: '按需跨系统实时融合 · 零数据搬运',
          },
          mapping: {
            title: '跨系统语义翻译',
            note: '将业务提问实时译为多库查询',
          },
          data: {
            title: '原有业务系统 · 数据不搬家',
            note: evolved ? '资产 / 遥测 / 运维 / V2G 四库协同' : '资产 / 遥测 / 运维三库协同',
          },
        },
    sources,
    classes,
    subclasses,
    ambientAnchors,
    mode: themeToVkgMode(theme),
    initialView,
    insets: { left: 20, right: 20, top: 64, bottom: 24 },
  };
}

// ── 辅助匹配器：将 Ontop SPARQL 返回行精确锚定到物理配电网实体 ──

function matchBusFromText(text: string, buses: readonly BusData[]): BusData | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const exact = buses.find(
    (b) => b.name === trimmed || b.customer_name === trimmed || b.cim_mrid === trimmed,
  );
  if (exact) return exact;
  const codeMatch = trimmed.match(/\bB(\d{2})\b/i);
  if (codeMatch) {
    const id = parseInt(codeMatch[1], 10);
    return buses.find((b) => b.bus_id === id);
  }
  return buses.find((b) => trimmed.includes(b.customer_name) || b.name.includes(trimmed));
}

function matchLineFromText(text: string, lines: readonly LineData[]): LineData | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const exact = lines.find((l) => l.name === trimmed || l.cim_mrid === trimmed);
  if (exact) return exact;
  const tieMatch = trimmed.match(/\bTIE[-_]?(\d+)\b/i);
  if (tieMatch) {
    const id = parseInt(tieMatch[1], 10);
    return lines.find((l) => l.line_id === id);
  }
  const lineMatch = trimmed.match(/\bL(\d{2})\b/i);
  if (lineMatch) {
    const id = parseInt(lineMatch[1], 10);
    return lines.find((l) => l.line_id === id);
  }
  return lines.find((l) => l.name.includes(trimmed));
}

function matchHubFromText(text: string, hubs: readonly V2GHubData[]): V2GHubData | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  return hubs.find(
    (h) => h.hub_id === trimmed || h.name === trimmed || trimmed.includes(h.hub_id),
  );
}

function matchCrewFromText(text: string, crews: readonly CrewData[]): CrewData | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  return crews.find(
    (c) => c.crew_id === trimmed || c.name === trimmed || trimmed.includes(c.crew_id),
  );
}

function getCrewAnchor(crew: CrewData, index: number): { x: number; z: number } {
  const zone = crew.station_zone;
  if (zone.includes('主干') || zone.includes('城东')) {
    return { x: -240 + index * 55, z: -175 };
  }
  if (zone.includes('东区') || zone.includes('北')) {
    return { x: 220 + index * 45, z: -210 };
  }
  if (zone.includes('高新')) {
    return { x: -330 + index * 45, z: 220 };
  }
  if (zone.includes('南区')) {
    return { x: 250 + index * 45, z: 245 };
  }
  return { x: -120 + index * 90, z: 255 };
}

function getLineMidpointWorld(
  line: LineData,
  busById: Map<number, BusData>,
): { x: number; z: number } {
  const fb = busById.get(line.from_bus_id);
  const tb = busById.get(line.to_bus_id);
  if (!fb || !tb) return { x: 0, z: 0 };
  const a = toWorldPos(fb.x_pos, fb.z_pos);
  const b = toWorldPos(tb.x_pos, tb.z_pos);
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
}

function shortBusLabel(bus: BusData, locale: Locale = 'zh'): string {
  const tag = `B${String(bus.bus_id).padStart(2, '0')}`;
  if (bus.load_tier === 0) return locale === 'en' ? `${tag} Primary Sub` : `${tag} 主变电站`;
  const cleanName = formatShortCustomerName(bus, locale);
  if (!bus.is_energized) {
    return locale === 'en' ? `${tag} ${cleanName} · OUTAGE` : `${tag} ${cleanName} · 失电`;
  }
  return `${tag} ${cleanName} · ${bus.vm_pu.toFixed(2)}pu`;
}

function shortLineLabel(line: LineData, locale: Locale = 'zh'): string {
  const prefix = line.is_tie_switch ? `TIE-${line.line_id}` : `L${String(line.line_id).padStart(2, '0')}`;
  if (line.line_status === 'FAULT_TRIP') {
    return locale === 'en' ? `${prefix} FAULT TRIP` : `${prefix} 跳闸故障`;
  }
  if (line.is_tie_switch) {
    return line.is_closed
      ? `${prefix} ${locale === 'en' ? 'Closed' : '合环'} ${line.loading_percent.toFixed(0)}%`
      : `${prefix} ${locale === 'en' ? 'Open Tie' : '常开联络'}`;
  }
  return `${prefix} ${locale === 'en' ? 'Load' : '负载'} ${line.loading_percent.toFixed(0)}%`;
}

interface CandidateEntity {
  entity: VkgEntityOverlay;
  priority: number;
}

/**
 * 将真实 Ontop 5.2.1 返回的 `VkgQueryResult` 转换为 `VkgQueryOverlay`，
 * 驱动原生四阶段查询时间轴、跨多源融合外环、拱形关系曲线与 240 粒子回流。
 */
export function buildQueryOverlay(
  result: VkgQueryResult | null,
  snapshot: GridSnapshot | null,
  locale: Locale = 'zh',
): VkgQueryOverlay | null {
  if (!result || !snapshot || result.row_count === 0) return null;

  const evolved = isV11Active(snapshot);
  const activeSourceSet = new Set<string>(evolved ? ['pms', 'scada', 'erp', 'der'] : ['pms', 'scada', 'erp']);
  const touchedSources = result.schemas_touched.filter((s) => activeSourceSet.has(s));

  const busById = new Map<number, BusData>(snapshot.buses.map((b) => [b.bus_id, b]));
  const candidates = new Map<string, CandidateEntity>();
  const relationMap = new Map<string, VkgRelationOverlay>();

  const upsertEntity = (item: VkgEntityOverlay, priority: number) => {
    const existing = candidates.get(item.id);
    if (!existing) {
      const validSources = item.sources.filter((s) => activeSourceSet.has(s));
      candidates.set(item.id, {
        entity: {
          ...item,
          sources: validSources.length > 0 ? validSources : touchedSources.slice(0, 2),
        },
        priority,
      });
      return;
    }
    const mergedSources = Array.from(
      new Set([...existing.entity.sources, ...item.sources].filter((s) => activeSourceSet.has(s))),
    );
    const mergedClasses = Array.from(
      new Set([
        existing.entity.cls,
        ...(existing.entity.classes ?? []),
        item.cls,
        ...(item.classes ?? []),
      ]),
    );
    existing.entity = {
      ...existing.entity,
      sources: mergedSources,
      classes: mergedClasses,
      hit: existing.entity.hit || item.hit,
    };
    existing.priority = Math.max(existing.priority, priority);
  };

  const addRelation = (from: string, to: string, label: string, hit = true) => {
    if (from === to) return;
    const key = `${from}|${to}|${label}`;
    if (!relationMap.has(key)) {
      relationMap.set(key, { from, to, label, hit });
    }
  };

  const hasCol = (name: string) => result.columns.includes(name);
  const crewOrder: string[] = [];

  for (const row of result.rows) {
    let rowLineId: string | null = null;
    let rowBusId: string | null = null;
    let rowHubId: string | null = null;
    let rowCrewId: string | null = null;

    // 1. V2G Charging Hub (v1.1)
    if (evolved && (hasCol('hubId') || hasCol('hubName'))) {
      const hubText = String(row.hubId ?? row.hubName ?? '');
      const hub = matchHubFromText(hubText, snapshot.v2g_hubs);
      if (hub) {
        const pos = getV2GWorldPos(hub);
        rowHubId = `v2g-${hub.hub_id}`;
        const hubSources = touchedSources.includes('pms') ? ['der', 'pms'] : ['der'];
        upsertEntity(
          {
            id: rowHubId,
            label: `${hub.hub_id} · SOC ${hub.soc_percent.toFixed(0)}%`,
            cls: ':V2GChargingHub',
            classes: [':V2GChargingHub', ':ConductingEquipment'],
            sources: hubSources,
            mapping: 'V2GChargingHubMap',
            hit: true,
            anchor: { x: pos.x, z: pos.z, dataY: 28 * VKG_FLAT_SCALE },
          },
          100,
        );
      }
    }

    // 2. Lines / Tie Switches
    const lineColVal = row.lineName ?? row.tieName ?? null;
    if (lineColVal !== null && lineColVal !== undefined) {
      const line = matchLineFromText(String(lineColVal), snapshot.lines);
      if (line) {
        const mid = getLineMidpointWorld(line, busById);
        rowLineId = `line-${line.line_id}`;
        const lineSources: string[] = ['pms'];
        if (touchedSources.includes('scada')) lineSources.push('scada');
        if (hasCol('orderId') && touchedSources.includes('erp')) lineSources.push('erp');

        const isFault = line.line_status === 'FAULT_TRIP';
        const isOverload = line.loading_percent > 85;
        const isWarn = line.loading_percent >= 70;
        const prio = isFault
          ? 98
          : isOverload
            ? 94
            : hasCol('orderId')
              ? 92
              : line.is_tie_switch
                ? line.line_id === 32 || line.line_id === 35
                  ? 90
                  : 76
                : isWarn
                  ? 82
                  : 60;

        upsertEntity(
          {
            id: rowLineId,
            label: shortLineLabel(line, locale),
            cls: line.is_tie_switch ? ':TieSwitch' : ':ACLineSegment',
            classes: line.is_tie_switch
              ? [':TieSwitch', ':ACLineSegment']
              : [':ACLineSegment'],
            sources: lineSources,
            mapping: lineSources.includes('erp')
              ? 'WorkOrder×LineTelemetry'
              : lineSources.includes('scada')
                ? 'LineAsset+Telemetry'
                : 'LineAssetMap',
            hit: true,
            anchor: { x: mid.x, z: mid.z, dataY: 10 * VKG_FLAT_SCALE },
          },
          prio,
        );

        // If Q4 workorder doesn't explicitly project toBus, link downstream critical bus for topology context
        if (hasCol('orderId') && !hasCol('toBusName') && !hasCol('busName')) {
          const toBus = busById.get(line.to_bus_id);
          if (toBus) {
            const bPos = toWorldPos(toBus.x_pos, toBus.z_pos);
            const bId = `bus-${toBus.bus_id}`;
            upsertEntity(
              {
                id: bId,
                label: shortBusLabel(toBus, locale),
                cls: toBus.load_tier === 1 ? ':CriticalLoad' : ':BusNode',
                classes: toBus.load_tier === 1 ? [':CriticalLoad', ':BusNode'] : [':BusNode'],
                sources: ['pms', 'scada'],
                mapping: 'BusAsset+Telemetry',
                hit: true,
                anchor: { x: bPos.x, z: bPos.z, dataY: getBusLandmarkHeight(toBus) * VKG_FLAT_SCALE },
              },
              toBus.load_tier === 1 ? 86 : 64,
            );
            addRelation(rowLineId, bId, ':feeds', true);
          }
        }
      }
    }

    // 3. Buses (toBusName / busName / fromBusName)
    let rowFromBusId: string | null = null;
    if (hasCol('fromBusName') && row.fromBusName !== null && row.fromBusName !== undefined) {
      const fromBus = matchBusFromText(String(row.fromBusName), snapshot.buses);
      if (fromBus) {
        const pos = toWorldPos(fromBus.x_pos, fromBus.z_pos);
        rowFromBusId = `bus-${fromBus.bus_id}`;
        const busSources: string[] = ['pms'];
        if (touchedSources.includes('scada')) busSources.push('scada');
        const isCrit = fromBus.load_tier === 1;
        upsertEntity(
          {
            id: rowFromBusId,
            label: shortBusLabel(fromBus, locale),
            cls: fromBus.load_tier === 0 ? ':Substation' : isCrit ? ':CriticalLoad' : ':BusNode',
            classes: isCrit ? [':CriticalLoad', ':BusNode'] : [':BusNode'],
            sources: busSources,
            mapping: busSources.includes('scada') ? 'BusAsset+Telemetry' : 'BusAssetMap',
            hit: true,
            anchor: { x: pos.x, z: pos.z, dataY: getBusLandmarkHeight(fromBus) * VKG_FLAT_SCALE },
          },
          isCrit ? 88 : 66,
        );
      }
    }

    const primaryBusVal = row.toBusName ?? row.busName ?? null;
    if (primaryBusVal !== null && primaryBusVal !== undefined) {
      const bus = matchBusFromText(String(primaryBusVal), snapshot.buses);
      if (bus) {
        const pos = toWorldPos(bus.x_pos, bus.z_pos);
        rowBusId = `bus-${bus.bus_id}`;
        const busSources: string[] = ['pms'];
        if (touchedSources.includes('scada')) busSources.push('scada');
        const isSub = bus.load_tier === 0;
        const isCrit = bus.load_tier === 1;
        const prio = isSub
          ? 85
          : isCrit && !bus.is_energized
            ? 96
            : isCrit
              ? 88
              : !bus.is_energized
                ? 74
                : bus.curtailable_mw >= 0.2
                  ? 76
                  : 58;

        upsertEntity(
          {
            id: rowBusId,
            label: shortBusLabel(bus, locale),
            cls: isSub ? ':Substation' : isCrit ? ':CriticalLoad' : ':BusNode',
            classes: isSub
              ? [':Substation']
              : isCrit
                ? [':CriticalLoad', ':BusNode']
                : [':BusNode'],
            sources: busSources,
            mapping: busSources.includes('scada') ? 'BusAsset+Telemetry' : 'BusAssetMap',
            hit: true,
            anchor: { x: pos.x, z: pos.z, dataY: getBusLandmarkHeight(bus) * VKG_FLAT_SCALE },
          },
          prio,
        );
      }
    }

    // 4. ERP Maintenance Crews
    if (hasCol('crewName')) {
      const crew = matchCrewFromText(String(row.crewName ?? ''), snapshot.crews);
      if (crew) {
        if (!crewOrder.includes(crew.crew_id)) crewOrder.push(crew.crew_id);
        const cIdx = crewOrder.indexOf(crew.crew_id);
        const pos = getCrewAnchor(crew, cIdx);
        rowCrewId = `crew-${crew.crew_id}`;
        upsertEntity(
          {
            id: rowCrewId,
            label: `${formatCrewName(crew, locale)} (ETA ${crew.eta_minutes}m)`,
            cls: ':MaintenanceCrew',
            classes: [':MaintenanceCrew'],
            sources: ['erp'],
            mapping: hasCol('partName') ? 'Crew+SparePartMap' : 'CrewMap',
            hit: true,
            anchor: { x: pos.x, z: pos.z, dataY: 8 },
          },
          hasCol('orderId') ? 90 : 80,
        );
      }
    }

    // 5. Fallback scan for custom SPARQL queries with arbitrary column names
    if (!rowLineId && !rowBusId && !rowHubId && !rowCrewId) {
      for (const rawVal of Object.values(row)) {
        if (rawVal === null || rawVal === undefined) continue;
        const s = String(rawVal);
        if (snapshot.substation && (s.includes(snapshot.substation.name) || s.includes(snapshot.substation.substation_id))) {
          const b0 = busById.get(0);
          if (b0) {
            const pos = toWorldPos(b0.x_pos, b0.z_pos);
            upsertEntity(
              {
                id: 'bus-0',
                label: formatCustomerName(b0, locale),
                cls: ':Substation',
                classes: [':Substation'],
                sources: touchedSources.length > 0 ? touchedSources : ['pms'],
                mapping: 'SubstationMap',
                hit: true,
                anchor: { x: pos.x, z: pos.z, dataY: 38 * VKG_FLAT_SCALE },
              },
              90,
            );
          }
          continue;
        }
        const hub = evolved ? matchHubFromText(s, snapshot.v2g_hubs) : undefined;
        if (hub) {
          const pos = getV2GWorldPos(hub);
          upsertEntity(
            {
              id: `v2g-${hub.hub_id}`,
              label: `${hub.hub_id} ${formatV2GHubName(hub, locale)}`,
              cls: ':V2GChargingHub',
              classes: [':V2GChargingHub'],
              sources: ['der'],
              mapping: 'V2GChargingHubMap',
              hit: true,
              anchor: { x: pos.x, z: pos.z, dataY: 28 * VKG_FLAT_SCALE },
            },
            90,
          );
          continue;
        }
        const line = matchLineFromText(s, snapshot.lines);
        if (line) {
          const mid = getLineMidpointWorld(line, busById);
          upsertEntity(
            {
              id: `line-${line.line_id}`,
              label: shortLineLabel(line, locale),
              cls: line.is_tie_switch ? ':TieSwitch' : ':ACLineSegment',
              classes: line.is_tie_switch ? [':TieSwitch', ':ACLineSegment'] : [':ACLineSegment'],
              sources: touchedSources.length > 0 ? touchedSources : ['pms'],
              mapping: 'LineAssetMap',
              hit: true,
              anchor: { x: mid.x, z: mid.z, dataY: 10 * VKG_FLAT_SCALE },
            },
            78,
          );
          continue;
        }
        const bus = matchBusFromText(s, snapshot.buses);
        if (bus) {
          const pos = toWorldPos(bus.x_pos, bus.z_pos);
          upsertEntity(
            {
              id: `bus-${bus.bus_id}`,
              label: shortBusLabel(bus, locale),
              cls: bus.load_tier === 0 ? ':Substation' : bus.load_tier === 1 ? ':CriticalLoad' : ':BusNode',
              classes: bus.load_tier === 1 ? [':CriticalLoad', ':BusNode'] : [':BusNode'],
              sources: touchedSources.length > 0 ? touchedSources : ['pms'],
              mapping: 'BusAssetMap',
              hit: true,
              anchor: { x: pos.x, z: pos.z, dataY: getBusLandmarkHeight(bus) * VKG_FLAT_SCALE },
            },
            bus.load_tier <= 1 ? 85 : 65,
          );
          continue;
        }
        const crew = matchCrewFromText(s, snapshot.crews);
        if (crew) {
          if (!crewOrder.includes(crew.crew_id)) crewOrder.push(crew.crew_id);
          const pos = getCrewAnchor(crew, crewOrder.indexOf(crew.crew_id));
          upsertEntity(
            {
              id: `crew-${crew.crew_id}`,
              label: formatCrewName(crew, locale),
              cls: ':MaintenanceCrew',
              classes: [':MaintenanceCrew'],
              sources: ['erp'],
              mapping: 'CrewMap',
              hit: true,
              anchor: { x: pos.x, z: pos.z, dataY: 8 },
            },
            75,
          );
        }
      }
    }

    // 6. Relations from row joins
    if (rowHubId && rowBusId) {
      addRelation(rowHubId, rowBusId, ':connectedBus', true);
    }
    if (rowFromBusId && rowLineId) {
      addRelation(rowFromBusId, rowLineId, ':feeds', true);
    }
    if (rowLineId && rowBusId) {
      const isTie = hasCol('tieName');
      addRelation(rowLineId, rowBusId, isTie ? ':backupFor' : ':feeds', true);
    }
    if (rowCrewId && rowLineId) {
      addRelation(rowCrewId, rowLineId, ':assignedTo', true);
    }
  }

  // If query returned rows (e.g., aggregate / custom query) with no direct asset matches,
  // anchor cleanly on Substation + Hospital so the 4-phase flow still reflects touched schemas.
  if (candidates.size === 0) {
    const fallbackBuses = [busById.get(0), busById.get(8)].filter(Boolean) as BusData[];
    for (const b of fallbackBuses) {
      const pos = toWorldPos(b.x_pos, b.z_pos);
      upsertEntity(
        {
          id: `bus-${b.bus_id}`,
          label: shortBusLabel(b, locale),
          cls: b.load_tier === 0 ? ':Substation' : ':CriticalLoad',
          classes: [b.load_tier === 0 ? ':Substation' : ':CriticalLoad'],
          sources: touchedSources.length > 0 ? touchedSources : ['pms'],
          mapping: 'GridVkgMap',
          hit: true,
          anchor: { x: pos.x, z: pos.z, dataY: getBusLandmarkHeight(b) * VKG_FLAT_SCALE },
        },
        80,
      );
    }
  }

  // Sort by priority: keep top 14 entities on graph layer, top 6 with floating labels (prevents repulsion crowding)
  const ranked = Array.from(candidates.values())
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 14);

  const selectedIds = new Set(ranked.map((r) => r.entity.id));
  const entities: VkgEntityOverlay[] = ranked.map((r, idx) => ({
    ...r.entity,
    labeled: idx < 6,
  }));

  // If no explicit relations yet (e.g. Q3 bus ranking), connect top adjacent buses via actual topology
  if (relationMap.size === 0) {
    for (const ln of snapshot.lines) {
      const a = `bus-${ln.from_bus_id}`;
      const b = `bus-${ln.to_bus_id}`;
      if (selectedIds.has(a) && selectedIds.has(b)) {
        addRelation(a, b, ln.is_tie_switch ? ':backupFor' : ':feeds', true);
      }
      if (relationMap.size >= 4) break;
    }
  }

  // Filter relations to selected entities and cap to 6 clean arches (first 3 labeled)
  const relations: VkgRelationOverlay[] = [];
  for (const rel of relationMap.values()) {
    if (!selectedIds.has(rel.from) || !selectedIds.has(rel.to)) continue;
    relations.push({
      ...rel,
      labeled: relations.length < 3,
    });
    if (relations.length >= 6) break;
  }

  // Derive active ontology classes & subclass reasoning edges strictly from present entities
  const activeClassSet = new Set<string>();
  const subclassPairs: [string, string][] = [];
  const subPairKeys = new Set<string>();

  for (const entity of entities) {
    const clsList = Array.from(new Set([entity.cls, ...(entity.classes ?? [])]));
    for (const c of clsList) {
      if (c === ':V2GChargingHub' && !evolved) continue;
      activeClassSet.add(c);
      const parent = PARENT_BY_CLASS[c];
      if (parent) {
        activeClassSet.add(parent);
        const key = `${c}<${parent}`;
        if (!subPairKeys.has(key)) {
          subPairKeys.add(key);
          subclassPairs.push([c, parent]);
        }
      }
    }
  }

  return {
    classes: Array.from(activeClassSet),
    subclass: subclassPairs,
    entities,
    relations,
  };
}

export function buildQueryOverlayLabelMaps(overlay: VkgQueryOverlay | null): {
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

/**
 * 点选 3D 配电网物理资产（变电站/母线/医院/线路/联络开关/V2G 站）时，
 * 构造原生 `VkgSelectionChain` 在四层视图中拉出完整对应链。
 */
export function buildSelectionChain(
  asset: SelectedAsset,
  snapshot: GridSnapshot | null,
  locale: Locale = 'zh',
): VkgSelectionChain | null {
  if (!asset || !snapshot) return null;
  const evolved = isV11Active(snapshot);

  if (asset.kind === 'bus') {
    const bus = asset.data;
    const pos = toWorldPos(bus.x_pos, bus.z_pos);
    const isSub = bus.load_tier === 0;
    const isCrit = bus.load_tier === 1;
    return {
      assetId: `bus-${bus.bus_id}`,
      label: shortBusLabel(bus, locale),
      anchor: { x: pos.x, z: pos.z, dataY: getBusLandmarkHeight(bus) * VKG_FLAT_SCALE },
      classes: isSub
        ? [':Substation', ':PowerSystemResource']
        : isCrit
          ? [':CriticalLoad', ':BusNode']
          : [':BusNode'],
      sources: ['pms', 'scada'],
      mapping: isSub ? 'SubstationMap' : 'BusAsset+Telemetry',
    };
  }

  if (asset.kind === 'line') {
    const line = asset.data;
    const busById = new Map(snapshot.buses.map((b) => [b.bus_id, b]));
    const mid = getLineMidpointWorld(line, busById);
    const hasWorkOrder = snapshot.work_orders.some((wo) => wo.target_line_id === line.line_id);
    const sources = hasWorkOrder ? ['pms', 'scada', 'erp'] : ['pms', 'scada'];
    return {
      assetId: `line-${line.line_id}`,
      label: shortLineLabel(line, locale),
      anchor: { x: mid.x, z: mid.z, dataY: 10 * VKG_FLAT_SCALE },
      classes: line.is_tie_switch ? [':TieSwitch', ':ACLineSegment'] : [':ACLineSegment'],
      sources,
      mapping: hasWorkOrder ? 'WorkOrder×LineTelemetry' : 'LineAsset+Telemetry',
    };
  }

  if (asset.kind === 'v2g') {
    const hub = asset.data;
    const pos = getV2GWorldPos(hub);
    return {
      assetId: `v2g-${hub.hub_id}`,
      label: `${hub.hub_id} ${formatV2GHubName(hub, locale)}`,
      anchor: { x: pos.x, z: pos.z, dataY: 28 * VKG_FLAT_SCALE },
      classes: evolved ? [':V2GChargingHub', ':ConductingEquipment'] : [':BusNode'],
      sources: evolved ? ['der', 'pms'] : ['pms'],
      mapping: evolved ? 'V2GChargingHubMap' : 'Pending v1.1 Evolution',
    };
  }

  return null;
}

// ── 分层视图点击（光源柱 / 层角标 / 本体类）的信息卡元数据 ──

export interface VkgInfoDetails {
  tag: string;
  title: string;
  badge?: string;
  summary: string;
  rows: Array<{ label: string; value: string; mono?: boolean }>;
}

export function describeVkgInfoTarget(
  target: VkgInfoTarget,
  snapshot: GridSnapshot | null,
  vkgResult: VkgQueryResult | null,
  locale: Locale = 'zh',
): VkgInfoDetails {
  const isEn = locale === 'en';
  const evolved = isV11Active(snapshot);
  const touchedSchemas = new Set(vkgResult?.schemas_touched ?? []);

  if (target.type === 'source') {
    const sourceMeta: Record<string, VkgInfoDetails> = isEn
      ? {
          pms: {
            tag: 'PostgreSQL Schema · pms',
            title: 'Asset & Topology Registry (pms)',
            badge: touchedSchemas.has('pms') ? 'Hit in Last Query' : 'v1.0 Core Source',
            summary:
              'Stores IEEE 33-Bus substation, 33 distribution buses with protection tiers, and 37 feeder/tie-switch branches accessed zero-copy by Ontop.',
            rows: [
              { label: 'Core Tables', value: 'pms.substations, pms.buses, pms.lines', mono: true },
              { label: 'Mapped Classes', value: ':Substation, :BusNode, :ACLineSegment, :TieSwitch', mono: true },
              { label: 'Live Scale', value: `${snapshot?.buses.length ?? 33} buses / ${snapshot?.lines.length ?? 37} lines` },
            ],
          },
          scada: {
            tag: 'PostgreSQL Schema · scada',
            title: 'Live AC Power Flow Telemetry (scada)',
            badge: touchedSchemas.has('scada') ? 'Hit in Last Query' : 'AC Solver Live Sync',
            summary:
              'Updated in real time by the Polar AC Newton-Raphson solver (case33bw) and fused with pms under shared entity IRIs.',
            rows: [
              { label: 'Core Tables', value: 'scada.bus_telemetry, scada.line_telemetry, scada.grid_events', mono: true },
              { label: 'Fusion Join', value: 'Shared IRI Virtual JOIN (bus/{id}, line/{id})', mono: true },
              { label: 'Operating State', value: formatScenarioName(snapshot?.sim_state?.scenario_name, 'en') },
            ],
          },
          erp: {
            tag: 'PostgreSQL Schema · erp',
            title: 'Field Crews, Spares & Work Orders (erp)',
            badge: touchedSchemas.has('erp') ? 'Hit in Last Query' : 'v1.0 Operations Source',
            summary:
              'Manages crew qualifications, duty availability, spare-part stock, and dispatch tickets so one SPARQL query spans telemetry and operations.',
            rows: [
              { label: 'Core Tables', value: 'erp.crews, erp.spare_parts, erp.work_orders', mono: true },
              { label: 'Mapped Class', value: ':MaintenanceCrew (cim:Crew / cim:Work)', mono: true },
              { label: 'Live Scale', value: `${snapshot?.crews.length ?? 0} crews / ${snapshot?.spare_parts.length ?? 0} parts / ${snapshot?.work_orders.length ?? 0} orders` },
            ],
          },
          der: {
            tag: 'PostgreSQL Schema · der (v1.1 NEW)',
            title: 'V2G Solar+Storage DER Registry (der)',
            badge: evolved ? 'v1.1 Active' : 'Pending Onboarding',
            summary:
              'Dynamically discovered in Scenario 2 via information_schema introspection and onboarded atomically with semantic/v1.1/.',
            rows: [
              { label: 'Core Table', value: 'der.v2g_charging_hubs', mono: true },
              { label: 'Mapped Class', value: ':V2GChargingHub (cim:V2GChargingHub)', mono: true },
              { label: 'SHACL Guardrail', value: 'SOC >= 20% anti-overdischarge & rated cap' },
              { label: 'Onboarded Hubs', value: `${snapshot?.v2g_hubs.length ?? 0} V2G charging hubs` },
            ],
          },
        }
      : {
          pms: {
            tag: 'PostgreSQL Schema · pms',
            title: '配电资产与拓扑台账库 (pms)',
            badge: touchedSchemas.has('pms') ? '本次查询已命中' : 'v1.0 核心源',
            summary: '存储 IEEE 33-Bus 变电站、33 座配电母线保电等级及 37 条电缆/联络开关拓扑，Ontop 通过只读角色 ontop_ro 零拷贝虚拟访问。',
            rows: [
              { label: '核心源表', value: 'pms.substations, pms.buses, pms.lines', mono: true },
              { label: '映射本体类', value: ':Substation, :BusNode, :ACLineSegment, :TieSwitch', mono: true },
              { label: '实时规模', value: `${snapshot?.buses.length ?? 33} 母线 / ${snapshot?.lines.length ?? 37} 线路` },
            ],
          },
          scada: {
            tag: 'PostgreSQL Schema · scada',
            title: '实时交流潮流遥测库 (scada)',
            badge: touchedSchemas.has('scada') ? '本次查询已命中' : 'pandapower 实时写库',
            summary: '由 pandapower (case33bw) 牛顿-拉夫逊潮流计算实时更新电压、负载率与故障告警，与 pms 共享同一实体 IRI 实现跨 Schema 虚拟融合。',
            rows: [
              { label: '核心源表', value: 'scada.bus_telemetry, scada.line_telemetry, scada.grid_events', mono: true },
              { label: '融合机制', value: '同 IRI 虚拟 JOIN (bus/{id}, line/{id})', mono: true },
              { label: '当前工况', value: formatScenarioName(snapshot?.sim_state?.scenario_name, 'zh') },
            ],
          },
          erp: {
            tag: 'PostgreSQL Schema · erp',
            title: '运维班组、备品与抢修工单库 (erp)',
            badge: touchedSchemas.has('erp') ? '本次查询已命中' : 'v1.0 协同源',
            summary: '管理抢修班组资质/在岗状态、关键备件库存及抢修工单，支持 VKG 一条 SPARQL 同时核查电力潮流与运维资源。',
            rows: [
              { label: '核心源表', value: 'erp.crews, erp.spare_parts, erp.work_orders', mono: true },
              { label: '映射本体类', value: ':MaintenanceCrew (cim:Crew / cim:Work)', mono: true },
              { label: '实时规模', value: `${snapshot?.crews.length ?? 0} 班组 / ${snapshot?.spare_parts.length ?? 0} 备品 / ${snapshot?.work_orders.length ?? 0} 工单` },
            ],
          },
          der: {
            tag: 'PostgreSQL Schema · der (v1.1 NEW)',
            title: 'V2G 光储充分布式能源库 (der)',
            badge: evolved ? 'v1.1 热切已激活' : '未接入本体',
            summary: '第三幕在线本体演化动态发现的新数据源，经 information_schema 实查并生成不可变 semantic/v1.1/ 映射包后零停机并入 VKG。',
            rows: [
              { label: '核心源表', value: 'der.v2g_charging_hubs', mono: true },
              { label: '映射本体类', value: ':V2GChargingHub (cim:V2GChargingHub)', mono: true },
              { label: 'SHACL 护栏', value: 'SOC ≥ 20% 防过放 & 额定功率上限' },
              { label: '已纳管站点', value: `${snapshot?.v2g_hubs.length ?? 0} 座 V2G 光储充站` },
            ],
          },
        };
    return (
      sourceMeta[target.id] ?? {
        tag: `PostgreSQL Schema · ${target.id}`,
        title: target.id,
        summary: isEn
          ? 'PostgreSQL multi-schema virtual knowledge graph data source.'
          : 'PostgreSQL 多 Schema 虚拟知识图谱数据源。',
        rows: [],
      }
    );
  }

  if (target.type === 'class') {
    const bus0 = snapshot?.buses.find((b) => b.bus_id === 0);
    const subName = bus0 ? formatCustomerName(bus0, locale) : isEn ? 'East City 110kV Substation' : '城东110kV主变电站';
    const classMeta: Record<string, VkgInfoDetails> = isEn
      ? {
          ':PowerSystemResource': {
            tag: 'IEC 61970 CIM Superclass',
            title: 'cim:PowerSystemResource',
            badge: 'OWL 2 QL TBox',
            summary: 'Core IEC CIM superclass unifying substations, buses, critical loads, and field crews with query-time OWL 2 QL subclass expansion.',
            rows: [
              { label: 'Subclasses', value: ':Substation, :BusNode, :CriticalLoad, :MaintenanceCrew', mono: true },
              { label: 'Reasoning', value: 'OWL 2 QL query-time expansion (zero materialization)' },
            ],
          },
          ':ConductingEquipment': {
            tag: 'IEC 61970 CIM Superclass',
            title: 'cim:ConductingEquipment',
            badge: evolved ? 'Includes v1.1 V2G' : 'OWL 2 QL TBox',
            summary: 'IEC CIM conducting equipment superclass spanning cables, tie switches, and v1.1 V2G bidirectional charging hubs.',
            rows: [
              { label: 'Subclasses', value: evolved ? ':ACLineSegment, :TieSwitch, :V2GChargingHub' : ':ACLineSegment, :TieSwitch', mono: true },
              { label: 'Physics Solver', value: 'IEEE case33bw polar AC power flow' },
            ],
          },
          ':Substation': {
            tag: 'IEC CIM Class',
            title: 'cim:Substation',
            badge: 'pms.substations',
            summary: '110kV/12.66kV primary slack substation providing system voltage regulation (1.035 p.u.).',
            rows: [
              { label: 'R2RML Mapping', value: 'map:SubstationMap -> pms.substations', mono: true },
              { label: 'Instance', value: subName },
            ],
          },
          ':BusNode': {
            tag: 'IEC CIM Class',
            title: 'cim:ConnectivityNode (:BusNode)',
            badge: 'pms × scada Fused',
            summary: 'IEEE 33-Bus connectivity nodes fusing pms.buses and scada.bus_telemetry under a shared entity IRI.',
            rows: [
              { label: 'R2RML Mapping', value: 'BusAssetMap + BusTelemetryMap', mono: true },
              { label: 'Total Buses', value: `${snapshot?.buses.length ?? 33} buses (${snapshot?.kpis.deenergized_buses ?? 0} de-energized)` },
            ],
          },
          ':CriticalLoad': {
            tag: 'Priority Protection Class',
            title: ':CriticalLoad (Tier-1)',
            badge: 'No-Shed & >=0.93pu',
            summary: 'Marks hospital, metro traction, AI datacenter, chip fab, and finance center loads protected by strict SHACL guardrails.',
            rows: [
              { label: 'Source Filter', value: 'pms.buses (load_tier = 1) ⋈ scada.bus_telemetry', mono: true },
              { label: 'Min Voltage', value: `${snapshot ? snapshot.kpis.min_critical_vm_pu.toFixed(4) : '—'} p.u.` },
            ],
          },
          ':ACLineSegment': {
            tag: 'IEC CIM Class',
            title: 'cim:ACLineSegment',
            badge: 'pms × scada Fused',
            summary: '12.66 kV XLPE feeder branches continuously monitored against the 85% thermal ampacity guardrail.',
            rows: [
              { label: 'R2RML Mapping', value: 'LineAssetMap + LineTelemetryMap', mono: true },
              { label: 'Status Counts', value: `Overload ${snapshot?.kpis.overloaded_lines ?? 0} / Warn ${snapshot?.kpis.warning_lines ?? 0} / Trip ${snapshot?.kpis.tripped_lines ?? 0}` },
            ],
          },
          ':TieSwitch': {
            tag: 'Restoration Switch Class',
            title: ':TieSwitch (Normally Open)',
            badge: '5 Tie Branches',
            summary: '5 normally open tie switches (TIE-32 to TIE-36) enabling SHACL-verified loop restoration after trunk faults.',
            rows: [
              { label: 'Source Filter', value: 'pms.lines (is_tie_switch = true) ⋈ scada.line_telemetry', mono: true },
              { label: 'Closed Now', value: `${snapshot?.lines.filter((l) => l.is_tie_switch && l.is_closed).length ?? 0} / 5 closed` },
            ],
          },
          ':MaintenanceCrew': {
            tag: 'IEC 61968 Operations Class',
            title: 'cim:Crew / cim:Work (:MaintenanceCrew)',
            badge: 'erp Cross-Source',
            summary: 'Mapped from erp.crews, erp.spare_parts, and erp.work_orders to check crew readiness alongside live telemetry.',
            rows: [
              { label: 'R2RML Mapping', value: 'CrewMap + WorkOrderMap + SparePartMap', mono: true },
              { label: 'Ready Crews', value: `${snapshot?.crews.filter((c) => c.on_duty && c.available).length ?? 0} / ${snapshot?.crews.length ?? 0} on duty` },
            ],
          },
          ':V2GChargingHub': {
            tag: 'v1.1 Evolved Class',
            title: 'cim:V2GChargingHub',
            badge: 'NEW · v1.1',
            summary: 'Bidirectional solar+storage V2G stations onboarded in v1.1, supporting hospital buses under SOC >= 20% guardrails.',
            rows: [
              { label: 'R2RML Mapping', value: 'map:V2GChargingHubMap -> der.v2g_charging_hubs', mono: true },
              { label: 'Inference', value: 'rdfs:subClassOf cim:ConductingEquipment', mono: true },
              { label: 'Hubs', value: `${snapshot?.v2g_hubs.length ?? 0} V2G hubs` },
            ],
          },
        }
      : {
          ':PowerSystemResource': {
            tag: 'IEC 61970 CIM 父类',
            title: 'cim:PowerSystemResource',
            badge: 'OWL 2 QL TBox',
            summary: 'IEC CIM 核心父类，统一抽象变电站、配电母线、一级关键负荷与运维资源，支持 Ontop Phase 0 子类推理自动展开。',
            rows: [
              { label: '子类集合', value: ':Substation, :BusNode, :CriticalLoad, :MaintenanceCrew', mono: true },
              { label: '推理方式', value: 'OWL 2 QL 查询改写期自动展开 (无需物化)' },
            ],
          },
          ':ConductingEquipment': {
            tag: 'IEC 61970 CIM 父类',
            title: 'cim:ConductingEquipment',
            badge: evolved ? '含 v1.1 V2G 子类' : 'OWL 2 QL TBox',
            summary: 'IEC CIM 导电设备父类，涵盖配电电缆线段、常开联络开关及 v1.1 动态演化的 V2G 光储充双向站。',
            rows: [
              { label: '子类集合', value: evolved ? ':ACLineSegment, :TieSwitch, :V2GChargingHub' : ':ACLineSegment, :TieSwitch', mono: true },
              { label: '物理引擎', value: 'pandapower case33bw 交流潮流同步' },
            ],
          },
          ':Substation': {
            tag: 'IEC CIM 本体类',
            title: 'cim:Substation',
            badge: 'pms.substations',
            summary: '110kV/12.66kV 主变电站电源节点，提供全网逆调压基准（1.035 p.u.）。',
            rows: [
              { label: 'R2RML 映射', value: 'map:SubstationMap → pms.substations', mono: true },
              { label: '当前实例', value: subName },
            ],
          },
          ':BusNode': {
            tag: 'IEC CIM 本体类',
            title: 'cim:ConnectivityNode (:BusNode)',
            badge: 'pms × scada 融合',
            summary: 'IEEE 33 节点配电母线，由 pms.buses 与 scada.bus_telemetry 在同一 IRI 下虚拟融合为统一语义实体。',
            rows: [
              { label: 'R2RML 映射', value: 'BusAssetMap + BusTelemetryMap', mono: true },
              { label: '实例总数', value: `${snapshot?.buses.length ?? 33} 座母线（失电 ${snapshot?.kpis.deenergized_buses ?? 0} 座）` },
            ],
          },
          ':CriticalLoad': {
            tag: '高保电等级负荷类',
            title: ':CriticalLoad (Tier-1 一级负荷)',
            badge: 'SHACL 禁切 + ≥0.93pu',
            summary: '标记医院、轨交牵引、智算中心、芯片制造园与金融清算中心等一级关键负荷，受 pyshacl 事务级硬护栏保护。',
            rows: [
              { label: '源表筛选', value: 'pms.buses (load_tier = 1) ⋈ scada.bus_telemetry', mono: true },
              { label: '最低电压', value: `${snapshot ? snapshot.kpis.min_critical_vm_pu.toFixed(4) : '—'} p.u.` },
            ],
          },
          ':ACLineSegment': {
            tag: 'IEC CIM 本体类',
            title: 'cim:ACLineSegment',
            badge: 'pms × scada 融合',
            summary: '12.66 kV XLPE 配电电缆线段，实时监测载流负载率（SHACL 护栏上限 85%）与跳闸故障态。',
            rows: [
              { label: 'R2RML 映射', value: 'LineAssetMap + LineTelemetryMap', mono: true },
              { label: '运行态势', value: `过载 ${snapshot?.kpis.overloaded_lines ?? 0} / 预警 ${snapshot?.kpis.warning_lines ?? 0} / 跳闸 ${snapshot?.kpis.tripped_lines ?? 0}` },
            ],
          },
          ':TieSwitch': {
            tag: '配网转供开关类',
            title: ':TieSwitch (常开联络开关)',
            badge: '5 条联络通道',
            summary: 'IEEE 33-Bus 5 条常开联络开关支路（TIE-32 至 TIE-36），用于主干故障后在 SHACL 护栏保护下执行合环自愈转供。',
            rows: [
              { label: '源表筛选', value: 'pms.lines (is_tie_switch = true) ⋈ scada.line_telemetry', mono: true },
              { label: '当前合环', value: `${snapshot?.lines.filter((l) => l.is_tie_switch && l.is_closed).length ?? 0} / 5 条闭合` },
            ],
          },
          ':MaintenanceCrew': {
            tag: 'IEC 61968 运维类',
            title: 'cim:Crew / cim:Work (:MaintenanceCrew)',
            badge: 'erp 跨源联动',
            summary: '映射自 erp.crews、erp.spare_parts 与 erp.work_orders，支持跨 Schema 联合核查在岗资质班组与备件库存。',
            rows: [
              { label: 'R2RML 映射', value: 'CrewMap + WorkOrderMap + SparePartMap', mono: true },
              { label: '空闲在岗', value: `${snapshot?.crews.filter((c) => c.on_duty && c.available).length ?? 0} / ${snapshot?.crews.length ?? 0} 支班组` },
            ],
          },
          ':V2GChargingHub': {
            tag: 'v1.1 在线演化新增类',
            title: 'cim:V2GChargingHub',
            badge: 'NEW · v1.1',
            summary: '第三幕动态本体演化新增的分布式光储充 V2G 站点类，挂接配电母线并在 SOC ≥ 20% 护栏下提供反向放电电压支撑。',
            rows: [
              { label: 'R2RML 映射', value: 'map:V2GChargingHubMap → der.v2g_charging_hubs', mono: true },
              { label: '父类推理', value: 'rdfs:subClassOf cim:ConductingEquipment', mono: true },
              { label: '并网站点', value: `${snapshot?.v2g_hubs.length ?? 0} 座 V2G 站点` },
            ],
          },
        };
    return (
      classMeta[target.id] ?? {
        tag: isEn ? 'IEC CIM Class' : 'IEC CIM 本体类',
        title: target.name,
        summary: isEn ? 'IEC 61970/61968 CIM ontology concept.' : 'IEC 61970/61968 CIM 子集本体概念。',
        rows: [],
      }
    );
  }

  const layerMeta: Record<string, VkgInfoDetails> = isEn
    ? {
        ontology: {
          tag: 'L4 · Ontology Layer (Y=570)',
          title: 'Ontology (IEC CIM · OWL 2 QL)',
          badge: snapshot?.semantic_version ?? 'v1.0',
          summary:
            'Defines domain concepts and subclass hierarchies (TBox); Ontop expands OWL 2 QL reasoning at query time without materialization.',
          rows: [
            { label: 'Standards', value: 'IEC 61970 / 61968 CIM + W3C PROV-O' },
            { label: 'Active Version', value: snapshot?.semantic_version ?? 'v1.0', mono: true },
          ],
        },
        graph: {
          tag: 'L3 · Virtual Knowledge Graph (Y=380)',
          title: 'Virtual Knowledge Graph',
          badge: 'Zero ETL',
          summary:
            '33 bus and 37 line entities materialize on demand under shared IRIs across pms / scada / erp / der; white halos mark fused entities.',
          rows: [
            { label: 'Last Query Hits', value: `${vkgResult?.row_count ?? 0} rows (${vkgResult?.duration_ms.toFixed(1) ?? '0.0'} ms)` },
            { label: 'Schemas Hit', value: vkgResult?.schemas_touched.join(', ') || 'Pending', mono: true },
          ],
        },
        mapping: {
          tag: 'L2 · R2RML Mapping Layer (Y=190)',
          title: 'R2RML Mapping & OBDA Rewriting',
          badge: 'Ontop OBDA',
          summary:
            'Declarative R2RML rules rewrite SPARQL directly into federated PostgreSQL SQL without data replication.',
          rows: [
            { label: 'Engine', value: 'Ontop 5.5.0 Precompiled SQL / PGlite', mono: true },
            { label: 'Tables Hit', value: vkgResult?.tables_touched.join(', ') || 'Pending', mono: true },
          ],
        },
        data: {
          tag: 'L1 · Physical Grid & Source DBs (Y=0)',
          title: 'Source DBs · Multi-Schema + 3D Grid',
          badge: 'PostgreSQL / PGlite',
          summary:
            'Physical IEEE 33-Bus AC sandbox paired with isolated relational schemas; writes pass through SHACL guardrails and SHA-256 PROV-O.',
          rows: [
            { label: 'Source Schemas', value: evolved ? 'pms, scada, erp, der' : 'pms, scada, erp', mono: true },
            { label: 'Read Isolation', value: 'ontop_ro (default_transaction_read_only = on)', mono: true },
          ],
        },
      }
    : {
        ontology: {
          tag: 'L4 · 语义本体层 (Y=570)',
          title: '本体 (IEC CIM · OWL 2 QL)',
          badge: snapshot?.semantic_version ?? 'v1.0',
          summary: '定义配电网领域概念与子类继承关系（TBox），Ontop 5.2.1 在查询阶段零物化执行 OWL 2 QL 推理展开。',
          rows: [
            { label: '语义标准', value: 'IEC 61970 / 61968 CIM + W3C PROV-O' },
            { label: '活跃版本', value: snapshot?.semantic_version ?? 'v1.0', mono: true },
          ],
        },
        graph: {
          tag: 'L3 · 虚拟知识图谱层 (Y=380)',
          title: '虚拟知识图谱 (Virtual KG)',
          badge: '零 ETL 物化',
          summary: '所有 33 座母线与线路实体按需生成，跨 pms / scada / erp / der 共享同一 IRI 融合，外圈白色融合环标记跨多 Schema 实体。',
          rows: [
            { label: '最近查询命中', value: `${vkgResult?.row_count ?? 0} 行 (${vkgResult?.duration_ms.toFixed(1) ?? '0.0'} ms)` },
            { label: '命中 Schema', value: vkgResult?.schemas_touched.join(', ') || '待查询', mono: true },
          ],
        },
        mapping: {
          tag: 'L2 · R2RML 映射层 (Y=190)',
          title: 'R2RML 映射与查询改写门',
          badge: 'Ontop 5.2.1',
          summary: '通过声明式 R2RML 规则将 SPARQL 实时改写为单条跨 Schema PostgreSQL SQL，无需复制同步数据。',
          rows: [
            { label: '改写接口', value: '/ontop/reformulate & /sparql', mono: true },
            { label: '命中源表', value: vkgResult?.tables_touched.join(', ') || '待查询', mono: true },
          ],
        },
        data: {
          tag: 'L1 · 物理配网与多源数据层 (Y=0)',
          title: '数据源 · PostgreSQL 多 Schema + 物理沙盘',
          badge: 'PostgreSQL 16',
          summary: '底层物理 IEEE 33-Bus 交流潮流沙盘与多 Schema 关系库柱体并存，Ontop 以只读角色 ontop_ro 联邦读取，写回经 pyshacl 事务护栏与 PROV-O 哈希链存证。',
          rows: [
            { label: '数据孤岛', value: evolved ? 'pms, scada, erp, der' : 'pms, scada, erp', mono: true },
            { label: '只读隔离', value: 'ontop_ro (default_transaction_read_only = on)', mono: true },
          ],
        },
      };
  return layerMeta[target.id] ?? layerMeta.data;
}

// ── 4 套交互式场景导览剧本（驱动多剧本异步防竞态 Tour + 5 环数据飞轮）──

export const GRID_TOUR_STORAGE_KEY = 'vkg-exec-tour-seen-grid';

export type GridTourDrawerTab = 'vkg' | 'actions' | 'audit' | 'evolution';

export interface GridTieSwitchExecutionResult {
  actionResult: ActionResult;
  snapshot: GridSnapshot;
}

export interface GridRollbackExecutionResult {
  rolledBack: boolean;
  targetOpId: string | null;
  rollbackOpId: string | null;
  snapshot: GridSnapshot;
  audit: AuditResponse | null;
  message: string;
}

export interface GridV11ApplyExecutionResult {
  switched: boolean;
  elapsedSec: number;
  evolution: EvolutionStatus;
  snapshot: GridSnapshot;
  message: string;
}

export interface GridTourScenarioActions {
  /** 切换视图（严禁触发默认相机飞行，留给 engine.tour 接管镜头飞行） */
  setViewNoFly: (view: VkgView) => void;
  /** 控制右侧工作台抽屉开关与当前 Tab */
  setDrawerTab: (open: boolean, tab?: GridTourDrawerTab) => void;
  /** 按自动推进步 / 手动交互步同步舞台 Insets，自动避让左下角飞轮与右侧抽屉 */
  setTourInsets: (interactive: boolean) => void;
  /** 获取物理沙盘默认俯视构图 */
  getPhysicalOverviewPose: () => VkgCameraPose | undefined;
  /** 获取当前最新业务快照与审计状态 */
  getLiveSnapshot: () => GridSnapshot | null;
  getLiveAudit: () => AuditResponse | null;
  /** 调用 engine.tour(...) 执行镜头飞行与 3D 脉动提示点 */
  tourCamera: (step: VkgTourCameraStep | null) => void;
  /** 真实后端演练复位（保留审计链） */
  demoReset: (targetVersion: string | null, signal?: AbortSignal) => Promise<DemoResetResponse>;
  /** 真实注入夏季高峰 + 主干线 L06 跳闸故障 */
  injectPeakFault: (signal?: AbortSignal) => Promise<GridSnapshot>;
  /** 执行预置跨系统查询并返回真实 Ontop 回执 */
  runPresetQueryById: (presetId: string, signal?: AbortSignal) => Promise<VkgQueryResult>;
  /** 真实向后端试探或执行联络开关合环（统一单飞入口，含 SHACL 拦截 422 与合规提交 200 及 3D 快照渲染完成） */
  executeTieSwitch: (
    lineId: number,
    close: boolean,
    signal?: AbortSignal,
  ) => Promise<GridTieSwitchExecutionResult>;
  /** 刷新操作追溯列表 */
  refreshAudit: (signal?: AbortSignal) => Promise<AuditResponse>;
  /** 核对行版本并撤回最新一条可撤回操作（统一单飞入口，含 3D 快照同步渲染） */
  rollbackLatestOp: (signal?: AbortSignal) => Promise<GridRollbackExecutionResult>;
  /** 真实执行 V2G 新表接入 + 自动发现 + 门禁预检 */
  prepareV2GCandidate: (
    signal?: AbortSignal,
  ) => Promise<{ discoveredColumns: number; evolution: EvolutionStatus; snapshot: GridSnapshot }>;
  /** 批准一键热上线 v1.1（统一单飞入口，含 3D 快照与四层源柱同步渲染） */
  applyV11Evolution: (signal?: AbortSignal) => Promise<GridV11ApplyExecutionResult>;
  /** 显式推进 1 轮数据飞轮闭环计数 */
  markLoopCompleted: () => void;
}

const TOUR_MARKERS: Readonly<Record<string, { zh: string; en: string }>> = {
  's1-sense': { zh: '突发故障 · 市第一医院受威胁', en: 'Fault · City Hospital at Risk' },
  's1-guard': { zh: '激进合环 TIE-35 · 红线拦截', en: 'Risky TIE-35 · SHACL Blocked' },
  's1-act': { zh: '请点击「合规转供：合环 TIE-32」', en: 'Click "Safe Restore: Close TIE-32"' },
  's2-reason': { zh: 'Agent 自动发现新业务表', en: 'Agent Introspected New Table' },
  's2-evolve': { zh: 'v1.1 V2G 新源热接入', en: 'v1.1 V2G Live Onboarding' },
  's2-act': { zh: '可返回上一步点击「批准热上线 v1.1」', en: 'Go back & approve Hot-Switch v1.1' },
  's3-setup': { zh: '主干 L06 跳闸 · 医院失电待处置', en: 'L06 Trip · Hospital Outage' },
  's3-block': { zh: '请试探「合环 TIE-35」验证红线拦截', en: 'Probe TIE-35 to Test SHACL Block' },
  's3-commit': { zh: '请执行「合规转供：合环 TIE-32」', en: 'Run Safe Restore: Close TIE-32' },
  's4-data': { zh: '原有业务系统 · 数据不搬家', en: 'Source DBs · Zero Movement' },
  's4-mapping': { zh: '跨系统语义翻译', en: 'R2RML Semantic Mapping' },
  's4-graph': { zh: '虚拟业务一张图 · 实时融合', en: 'Virtual KG · Live Entity Fusion' },
  's4-ontology': { zh: '业务规则与概念大脑', en: 'Ontology & Guardrail Brain' },
};

export function getGridTourCameraMarker(
  _scenarioId: string | null,
  stepId: string | null,
  locale: Locale,
): string | null {
  if (!stepId) return null;
  const entry = TOUR_MARKERS[stepId];
  return entry ? entry[locale] : null;
}

export function buildGridTourScenarios(
  actions: GridTourScenarioActions,
  locale: Locale = 'zh',
): VkgTourScenario[] {
  const isEn = locale === 'en';
  // B08 医院 raw(30, 0) 与 L06 主干线中点 raw(-45, 0) 的世界坐标聚焦点
  const hospitalAndL06Focus = toWorldPos(-7, 0);
  // TIE-32 (B20-B07) 与主干转供通道聚焦点
  const tie32Focus = toWorldPos(-20, -45);
  // TIE-35 (B17-B32) 南环末端弱联络聚焦点
  const tie35Focus = toWorldPos(220, 140);

  return [
    // =========================================================================
    // 剧本 1（默认首播 · 推荐）：数据飞轮与 AI 应急闭环（6 步）
    // =========================================================================
    {
      id: 'flywheel-loop',
      label: isEn ? 'Data Flywheel & AI Loop' : '数据飞轮与 AI 应急闭环',
      tag: isEn ? 'Recommended' : '推荐',
      summary: isEn
        ? 'End-to-end closed loop: fault sensing, zero-ETL cross-DB triage, SHACL blocking, safe restoration, and PROV-O rollback'
        : '从突发故障感知、零搬家跨库排查、红线拦截误操作、合规复电到追溯反哺完整闭环',
      steps: [
        {
          id: 's1-sense',
          badge: isEn ? 'Stage 1 · Sense' : '第 1 环 · 感知触发',
          flywheelStage: 'sense',
          title: isEn
            ? 'Fault Anomaly Triggers AI Emergency Agent'
            : '突发险情自动触发 AI Agent',
          text: isEn
            ? 'Summer peak demand plus main feeder L06 trip threatens City General Hospital and Metro Line 2. Live telemetry catches the anomaly and wakes the AI dispatch agent.'
            : '夏季用电高峰叠加主干线 L06 跳闸，下游市第一人民医院与轨道交通面临失电风险。系统实时感知异常潮流并自动唤醒 AI 应急指挥 Agent。',
          duration: 9,
          loadingText: isEn
            ? 'Resetting to baseline and injecting 1.45x summer peak + feeder L06 fault trip...'
            : '正在复位至演练基态并注入 1.45× 高峰负荷 + 主干 L06 跳闸险情…',
          async enter({ signal }) {
            actions.setTourInsets(false);
            actions.setViewNoFly('physical');
            actions.tourCamera({
              focus: {
                x: hospitalAndL06Focus.x,
                y: 24,
                z: hospitalAndL06Focus.z,
                distance: 360,
                markerY: 66,
              },
              marker: TOUR_MARKERS['s1-sense'][locale],
            });
            await actions.demoReset('v1.0', signal);
            const snap = await actions.injectPeakFault(signal);
            const project = (loc: Locale) => ({
              agentBanner: {
                status: 'triggered' as const,
                text:
                  loc === 'en'
                    ? 'AI Agent captured feeder L06 trip and initiated Tier-1 critical load restoration analysis'
                    : 'AI Agent 已捕获主干线 L06 跳闸险情，自动启动一级负荷应急保电研判',
              },
              metrics: [
                {
                  label: loc === 'en' ? 'Outage Buses' : '失电配电节点',
                  value: loc === 'en' ? `${snap.kpis.deenergized_buses} buses` : `${snap.kpis.deenergized_buses} 处`,
                  tone: 'danger' as const,
                },
                {
                  label: loc === 'en' ? 'Tier-1 at Risk' : '受威胁一级负荷',
                  value:
                    loc === 'en'
                      ? `${snap.kpis.deenergized_critical_buses} (Hospital/Metro)`
                      : `${snap.kpis.deenergized_critical_buses} 处 (医院/轨交)`,
                  tone: 'danger' as const,
                },
                {
                  label: loc === 'en' ? 'Peak Loading' : '南区负载率',
                  value: `${snap.kpis.max_loading_percent.toFixed(1)}%`,
                  tone: (snap.kpis.max_loading_percent >= 70 ? 'warn' : 'ok') as 'warn' | 'ok',
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
        {
          id: 's1-reason',
          badge: isEn ? 'Stage 2 · Reason' : '第 2 环 · 语义认知',
          flywheelStage: 'reason',
          title: isEn
            ? 'Zero Data Movement: Cross-System Impact in Milliseconds'
            : '数据不搬家，跨三套系统秒级摸清影响面',
          text: isEn
            ? 'No warehouse or ETL sync: AI queries the Virtual Knowledge Graph across asset registry, live SCADA telemetry, and ERP operations to pinpoint every affected critical facility.'
            : '无需建数仓、不搬运原始业务数据：AI 向虚拟业务一张图发出一条提问，实时穿透资产台账、实时遥测与运维系统，毫秒级锁定全部受影响重点单位。',
          duration: 9,
          loadingText: isEn
            ? 'Running live federated VKG query across asset registry and SCADA schemas...'
            : '正在跨资产台账与实时遥测库执行实时虚拟联合排查…',
          async enter({ signal }) {
            actions.setTourInsets(false);
            actions.setViewNoFly('layers');
            actions.tourCamera({ layer: 'overview' });
            const qRes = await actions.runPresetQueryById('critical_line_impact', signal);
            const snap = actions.getLiveSnapshot();
            const schemasStr = qRes.schemas_touched.join('/');
            const critCount = snap?.kpis.deenergized_critical_buses ?? 2;
            const project = (loc: Locale) => ({
              measuredMs: qRes.duration_ms,
              agentBanner: {
                status: 'info' as const,
                text:
                  loc === 'en'
                    ? `Zero-copy federated triage across ${qRes.schemas_touched.length} schemas completed (${qRes.duration_ms.toFixed(0)} ms)`
                    : `零搬家实时跨 ${qRes.schemas_touched.length} 套业务库完成影响面排查（实测 ${qRes.duration_ms.toFixed(0)} ms）`,
              },
              metrics: [
                {
                  label: loc === 'en' ? 'Query Latency' : '跨库响应耗时',
                  value: `${qRes.duration_ms.toFixed(0)} ms`,
                  tone: 'ok' as const,
                },
                {
                  label: loc === 'en' ? 'Schemas Joined' : '穿透原有系统',
                  value:
                    loc === 'en'
                      ? `${qRes.schemas_touched.length} (${schemasStr})`
                      : `${qRes.schemas_touched.length} 套 (${schemasStr})`,
                  tone: 'neutral' as const,
                },
                {
                  label: loc === 'en' ? 'Tier-1 Impact' : '受威胁一级负荷',
                  value:
                    loc === 'en'
                      ? `${critCount} sites / ${qRes.row_count} rows`
                      : `${critCount} 处 / ${qRes.row_count} 条记录`,
                  tone: 'warn' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
        {
          id: 's1-guard',
          badge: isEn ? 'Stage 3 · Guard' : '第 3 环 · 红线决策',
          flywheelStage: 'guard',
          title: isEn
            ? 'W3C SHACL Blocks Hazardous AI Tie Closure'
            : '安全红线实时拦截 AI 危险操作',
          text: isEn
            ? 'When the AI probes closing weak south tie TIE-35, AC power flow reveals severe feeder overload and hospital under-voltage. SHACL rejects and rolls back inside the transaction—zero DB writes!'
            : '当 AI 试探通过南环弱联络 TIE-35 激进合环时，安全红线先做真实物理潮流预演：发现支线将严重过载且医院电压暴跌，系统当场否决、业务库零误改！',
          duration: 10,
          loadingText: isEn
            ? 'Probing risky TIE-35 closure with AC power flow + SHACL guardrail...'
            : 'AI 正在试探激进合环 TIE-35，安全红线实时潮流预演校验中…',
          async enter({ signal }) {
            actions.setTourInsets(false);
            actions.setViewNoFly('physical');
            actions.tourCamera({
              focus: {
                x: tie35Focus.x,
                y: 22,
                z: tie35Focus.z,
                distance: 420,
                markerY: 56,
              },
              marker: TOUR_MARKERS['s1-guard'][locale],
            });
            const { actionResult: res } = await actions.executeTieSwitch(35, true, signal);
            const maxLoad = Number(res.simulated_metrics.max_loading_percent ?? 155.4);
            const minVm = Number(res.simulated_metrics.min_critical_vm_pu ?? 0.77);
            const violCount = res.shacl_report.violation_count;
            const project = (loc: Locale) => ({
              agentBanner: {
                status: 'blocked' as const,
                text:
                  loc === 'en'
                    ? 'SHACL blocked hazardous TIE-35 closure! Transaction rolled back with zero DB writes.'
                    : '安全红线硬拦截成功！危险指令已阻断回滚，真实业务数据库零写入',
              },
              metrics: [
                {
                  label: loc === 'en' ? 'Sim Peak Load' : '预演最高负载',
                  value: `${maxLoad.toFixed(1)}% (>85%)`,
                  tone: 'danger' as const,
                },
                {
                  label: loc === 'en' ? 'Sim Hospital V' : '医院预演电压',
                  value: `${minVm.toFixed(3)} pu (<0.93)`,
                  tone: 'danger' as const,
                },
                {
                  label: loc === 'en' ? 'Violations' : '红线违例',
                  value:
                    loc === 'en'
                      ? `${violCount} · 0 DB writes`
                      : `${violCount} 条 · 零误改`,
                  tone: 'ok' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
        {
          id: 's1-act',
          badge: isEn ? 'Stage 4 · Act (Interactive)' : '第 4 环 · 受控执行 (互动引导)',
          flywheelStage: 'act',
          title: isEn
            ? 'Approve Compliant TIE-32 Restoration & Watch 3D Recovery'
            : '批准合规方案，见证 3D 全网瞬间复电',
          text: isEn
            ? 'Click the highlighted "Safe Restore: Close TIE-32" button or quick CTA below: SHACL validates the north ring path, commits atomically, and restores City Hospital in 3D!'
            : '已为您定位右侧「合规转供：合环 TIE-32」按钮：点击高亮按钮或下方快捷按钮，经红线核验的安全方案将原子执行，3D 沙盘 TIE-32 立刻转绿实线、市第一人民医院恢复正常供电！',
          duration: 0,
          targetSelector: '[data-tour-target="action-tie32"]',
          targetHint: isEn
            ? 'Click to approve safe TIE-32 closure and watch 3D hospital turn emerald'
            : '点击这里批准合规合环 TIE-32，观察 3D 医院实时转绿复电',
          ctaLabel: isEn ? 'Safe Restore: Close TIE-32' : '合规转供：合环 TIE-32',
          autoActionDelayMs: 1800,
          clickAnimMs: 450,
          postActionHoldMs: 4200,
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Ready: Click "Safe Restore: Close TIE-32" or the quick button below to restore all 11 outage buses'
              : '引导就绪：点击右侧高亮「合规转供：合环 TIE-32」或下方快捷按钮，见证 3D 失电归零',
          },
          metrics: [
            {
              label: isEn ? 'Safe Path' : '推荐合规通道',
              value: 'TIE-32 (B20-B07)',
              tone: 'ok',
            },
            {
              label: isEn ? 'Guardrail' : '安全门槛',
              value: isEn ? 'Load <=85% · V >=0.93' : '负载 ≤85% · 电压 ≥0.93',
              tone: 'neutral',
            },
          ],
          enter() {
            actions.setDrawerTab(true, 'actions');
            actions.setTourInsets(true);
            actions.setViewNoFly('physical');
            actions.tourCamera({
              focus: {
                x: tie32Focus.x,
                y: 22,
                z: tie32Focus.z,
                distance: 440,
                markerY: 56,
              },
              marker: TOUR_MARKERS['s1-act'][locale],
            });
          },
          async autoAction({ signal }) {
            const { actionResult: res, snapshot: snap } = await actions.executeTieSwitch(
              32,
              true,
              signal,
            );
            const maxLoad = Number(
              res.simulated_metrics.max_loading_percent ?? snap.kpis.max_loading_percent,
            );
            const minVm = Number(
              res.simulated_metrics.min_critical_vm_pu ?? snap.kpis.min_critical_vm_pu,
            );
            const outCount = snap.kpis.deenergized_buses;
            const committed = res.committed;
            const project = (loc: Locale) => {
              if (!committed) {
                return {
                  agentBanner: {
                    status: 'blocked' as const,
                    text:
                      loc === 'en'
                        ? 'Current grid state failed SHACL guardrails and was rolled back.'
                        : '当前工况未通过安全红线校验，已回滚保护',
                  },
                  metrics: [
                    {
                      label: loc === 'en' ? 'Sim Load' : '预演负载',
                      value: `${maxLoad.toFixed(1)}%`,
                      tone: 'danger' as const,
                    },
                    {
                      label: loc === 'en' ? 'Critical V' : '关键母线电压',
                      value: `${minVm.toFixed(3)} pu`,
                      tone: 'danger' as const,
                    },
                    {
                      label: loc === 'en' ? 'Outages' : '当前失电',
                      value: loc === 'en' ? `${outCount} buses` : `${outCount} 处`,
                      tone: (outCount > 0 ? 'danger' : 'ok') as 'danger' | 'ok',
                    },
                  ],
                };
              }
              return {
                agentBanner: {
                  status: 'executed' as const,
                  text:
                    loc === 'en'
                      ? 'All SHACL checks passed! TIE-32 closed and audited; hospital restored to green power in 3D.'
                      : '安全红线全项通过！TIE-32 已合环转供并留痕，3D 沙盘医院已切换绿色正常供电',
                },
                metrics: [
                  {
                    label: loc === 'en' ? 'Peak Load' : '实测最高负载',
                    value: loc === 'en' ? `${maxLoad.toFixed(1)}% (<=85%)` : `${maxLoad.toFixed(1)}% (≤85%)`,
                    tone: 'ok' as const,
                  },
                  {
                    label: loc === 'en' ? 'Hospital V' : '医院实测电压',
                    value: loc === 'en' ? `${minVm.toFixed(3)} pu (>=0.93)` : `${minVm.toFixed(3)} pu (≥0.93)`,
                    tone: 'ok' as const,
                  },
                  {
                    label: loc === 'en' ? 'Outages' : '当前失电',
                    value: loc === 'en' ? `${outCount} buses` : `${outCount} 处`,
                    tone: (outCount === 0 ? 'ok' : 'warn') as 'ok' | 'warn',
                  },
                ],
              };
            };
            return { ...project(locale), projectForLocale: project };
          },
        },
        {
          id: 's1-evolve',
          badge: isEn ? 'Stage 5 · Evolve (Rollback)' : '第 5 环 · 数据反哺 (一键撤回)',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Immutable PROV-O Lineage & Deterministic Row-Version Rollback'
            : '全链路留痕、随时一键撤回与经验反哺',
          text: isEn
            ? 'Every committed action is hashed into an immutable SHA-256 PROV-O chain with before/after snapshots. Click "Rollback" to verify row versions and restore the prior 3D state.'
            : '每一次受控执行都写入不可篡改的防篡改追溯链，并保存操作前后快照。请点击右侧高亮的「一键撤回」或下方快捷按钮，核对行版本精准回退并观察 3D 沙盘同步复原！',
          duration: 0,
          targetSelector: '[data-tour-target="audit-rollback"]',
          targetHint: isEn
            ? 'Click "Rollback" to verify row versions and revert TIE-32 closure in 3D'
            : '点击「一键撤回」核对行版本并回退刚刚的合环操作，观察 3D 同步复原',
          ctaLabel: isEn ? 'Verify Row Version & Rollback' : '核对行版本并一键撤回',
          autoActionDelayMs: 1800,
          clickAnimMs: 450,
          postActionHoldMs: 4200,
          agentBanner: {
            status: 'executed',
            text: isEn
              ? 'PROV-O Audit tab highlights the latest TIE-32 entry; click "Rollback" to verify deterministic undo.'
              : '右侧「操作追溯」已定位刚刚的合环存证，点击「一键撤回」可现场验证精准回滚',
          },
          async enter({ signal }) {
            actions.setDrawerTab(true, 'audit');
            actions.setTourInsets(true);
            actions.setViewNoFly('physical');
            actions.tourCamera({
              layer: 'overview',
              overviewPose: actions.getPhysicalOverviewPose(),
            });
            const aud = await actions.refreshAudit(signal);
            const total = aud.chain.total_records;
            const valid = aud.chain.valid;
            const project = (loc: Locale) => ({
              metrics: [
                {
                  label: loc === 'en' ? 'PROV-O Records' : '追溯存证记录',
                  value: loc === 'en' ? `${total} entries` : `${total} 条`,
                  tone: 'ok' as const,
                },
                {
                  label: loc === 'en' ? 'Hash Chain' : '防篡改链校验',
                  value: loc === 'en' ? (valid ? 'Verified' : 'Check') : valid ? '完整可信' : '需核查',
                  tone: (valid ? 'ok' : 'danger') as 'ok' | 'danger',
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
          async autoAction({ signal }) {
            const rb = await actions.rollbackLatestOp(signal);
            const totalRecords =
              rb.audit?.chain.total_records ?? actions.getLiveAudit()?.chain.total_records ?? 0;
            const chainValid = rb.audit?.chain.valid ?? actions.getLiveAudit()?.chain.valid ?? true;
            const outCount = rb.snapshot.kpis.deenergized_buses;
            const rbRef = rb.rollbackOpId ?? rb.targetOpId ?? '';
            const project = (loc: Locale) => {
              if (!rb.rolledBack) {
                return {
                  agentBanner: {
                    status: 'info' as const,
                    text:
                      loc === 'en'
                        ? 'No matching committed action found for rollback yet; execute TIE-32 closure in Step 4 first.'
                        : '当前暂无与最新工况匹配的已生效操作可撤回，可先返回上一步执行合规合环 TIE-32 后再体验一键撤回。',
                  },
                  metrics: [
                    {
                      label: loc === 'en' ? 'PROV-O Records' : '追溯存证记录',
                      value: loc === 'en' ? `${totalRecords} entries` : `${totalRecords} 条`,
                      tone: 'ok' as const,
                    },
                    {
                      label: loc === 'en' ? 'Outage Buses' : '当前失电节点',
                      value: loc === 'en' ? `${outCount} buses` : `${outCount} 处`,
                      tone: (outCount === 0 ? 'ok' : 'warn') as 'ok' | 'warn',
                    },
                  ],
                };
              }
              return {
                agentBanner: {
                  status: 'evolved' as const,
                  text:
                    loc === 'en'
                      ? `Row-version check passed & rolled back (${rbRef})! 3D grid synced to pre-action state.`
                      : `行版本核验通过并已一键撤回（${rbRef}）！3D 沙盘同步恢复操作前故障态势`,
                },
                metrics: [
                  {
                    label: loc === 'en' ? 'PROV-O Records' : '追溯存证记录',
                    value: loc === 'en' ? `${totalRecords} entries` : `${totalRecords} 条`,
                    tone: 'ok' as const,
                  },
                  {
                    label: loc === 'en' ? 'Post-Undo Outages' : '撤回后失电节点',
                    value: loc === 'en' ? `${outCount} buses` : `${outCount} 处`,
                    tone: (outCount > 0 ? 'warn' : 'ok') as 'warn' | 'ok',
                  },
                  {
                    label: loc === 'en' ? 'Hash Chain' : '防篡改链校验',
                    value: loc === 'en' ? (chainValid ? 'Verified' : 'Check') : chainValid ? '完整可信' : '需核查',
                    tone: (chainValid ? 'ok' : 'danger') as 'ok' | 'danger',
                  },
                ],
              };
            };
            return {
              ...project(locale),
              projectForLocale: project,
              ...(rb.rolledBack ? {} : { keepActionable: true }),
            };
          },
        },
        {
          id: 's1-summary',
          badge: isEn ? 'Loop Complete' : '闭环完成',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Data Flywheel Completed 1 Full Closed Loop'
            : '数据飞轮已跑通 1 轮完整业务闭环',
          text: isEn
            ? 'Sense -> Reason -> Guard -> Act -> Evolve connected end-to-end! Switch to "Live V2G Onboarding" above to watch new DER hubs join with zero downtime.'
            : '感知触发 → 语义认知 → 红线决策 → 受控执行 → 数据反哺 5 环已首尾相接！您现在可以点击上方「新业务 10 秒热接入」，观看新设备如何零停机动态并入指挥台。',
          duration: 0,
          enter() {
            actions.setDrawerTab(false);
            actions.setTourInsets(false);
            actions.setViewNoFly('layers');
            actions.tourCamera({ layer: 'overview' });
            const snap = actions.getLiveSnapshot();
            const aud = actions.getLiveAudit();
            const outCount = snap?.kpis.deenergized_buses ?? 0;
            const total = aud?.chain.total_records ?? 0;
            const ver = snap?.semantic_version ?? 'v1.0';
            const project = (loc: Locale) => ({
              agentBanner: {
                status: 'evolved' as const,
                text:
                  loc === 'en'
                    ? '5-stage flywheel loop complete! Next: try Scenario 2 "Live V2G Onboarding" above.'
                    : '数据飞轮 5 环闭环已跑通！推荐继续体验上方剧本 2「新业务 10 秒热接入」',
              },
              metrics: [
                {
                  label: loc === 'en' ? 'Outage Buses' : '当前失电节点',
                  value: loc === 'en' ? `${outCount} buses` : `${outCount} 处`,
                  tone: (outCount === 0 ? 'ok' : 'warn') as 'ok' | 'warn',
                },
                {
                  label: loc === 'en' ? 'PROV-O Audit' : '追溯存证',
                  value: loc === 'en' ? `${total} verified` : `${total} 条完整`,
                  tone: 'ok' as const,
                },
                {
                  label: loc === 'en' ? 'Ontology Ver' : '本体版本',
                  value: ver,
                  tone: 'neutral' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
      ],
    },

    // =========================================================================
    // 剧本 2（动态本体）：新业务 10 秒热接入（V2G 充电站，4 步）
    // =========================================================================
    {
      id: 'dynamic-v2g',
      label: isEn ? 'Live V2G Onboarding' : '新业务 10 秒热接入',
      tag: isEn ? 'Dynamic Ontology' : '动态本体',
      summary: isEn
        ? 'See V2G charging hubs auto-discovered and onboarded into the live VKG console with zero downtime'
        : '展示 V2G 光储充新业务零代码、零停机自动识别字段并热接入 AI 指挥台',
      steps: [
        {
          id: 's2-sense',
          badge: isEn ? 'Pain Point' : '业务痛点',
          flywheelStage: 'sense',
          title: isEn
            ? 'New V2G Hubs Online: Legacy ETL Takes ~2 Weeks'
            : '园区新并网 V2G 光储充站：传统 IT 要停机 2 周',
          text: isEn
            ? 'Three bidirectional solar+storage V2G hubs just went live to support peak hospital loads. Instead of weeks of ETL and API rewrites, dynamic ontology onboards them live.'
            : '园区新投运 3 座光储充 V2G 双向充电站，可在高峰反向向医院放电保电。传统做法要改数仓、写 ETL、改接口代码，动辄停机改造两周；动态本体支持在线热接入。',
          duration: 8,
          loadingText: isEn
            ? 'Verifying baseline v1.0 state before demonstrating v1.1 hot-switch...'
            : '正在核验演练基线版本（若当前为 v1.1 将自动切回 v1.0 以便完整演示热切）…',
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Legacy warehouse rewrite (~2 weeks downtime) vs. Dynamic Ontology live schema onboarding'
              : '新业务上线对比：传统数仓改造 ~2 周停机 vs 动态本体在线自动识别热接入',
          },
          metrics: [
            {
              label: isEn ? 'New Assets' : '新增设施',
              value: isEn ? '3 V2G Hubs' : '3 座 V2G 充电站',
              tone: 'neutral',
            },
            {
              label: isEn ? 'Legacy Effort' : '传统改造周期',
              value: isEn ? '~2 weeks' : '约 2 周',
              tone: 'warn',
            },
            {
              label: isEn ? 'VKG Target' : '动态本体目标',
              value: isEn ? 'Zero-Downtime Switch' : '原库零重启热上线',
              tone: 'ok',
            },
          ],
          async enter({ signal }) {
            actions.setTourInsets(false);
            actions.setViewNoFly('physical');
            actions.tourCamera({
              layer: 'overview',
              overviewPose: actions.getPhysicalOverviewPose(),
            });
            const live = actions.getLiveSnapshot();
            if (live && (live.semantic_version === 'v1.1' || live.v2g_visible_in_vkg)) {
              await actions.demoReset('v1.0', signal);
            }
          },
        },
        {
          id: 's2-reason',
          badge: isEn ? 'Auto Discovery' : '自动发现',
          flywheelStage: 'reason',
          title: isEn
            ? 'Agent Introspects New Table & Passes Gate Pre-Flight'
            : 'Agent 自动识别新业务表结构并通过门禁预检',
          text: isEn
            ? 'Once `der.v2g_charging_hubs` is created, schema introspection discovers capacity, SOC, and discharge columns, drafts v1.1 R2RML/SHACL rules, and passes dual validation.'
            : '新数据表接入后，系统自动扫描数据库元数据，识别出站点容量、实时电量 SOC 与反向放电功率等字段，自动生成 v1.1 扩展规则并通过全部安全门禁校验。',
          duration: 9,
          loadingText: isEn
            ? 'Seeding `der.v2g_charging_hubs`, introspecting columns, and running SHACL self-tests...'
            : '正在写入园区 V2G 新表并自动识别字段结构与安全门禁预检…',
          async enter({ signal }) {
            actions.setTourInsets(false);
            actions.setViewNoFly('layers');
            actions.tourCamera({
              layer: 'data',
              marker: TOUR_MARKERS['s2-reason'][locale],
            });
            const prep = await actions.prepareV2GCandidate(signal);
            const colCount = prep.discoveredColumns;
            const hubCount = prep.snapshot.v2g_hubs.length;
            const project = (loc: Locale) => ({
              agentBanner: {
                status: 'triggered' as const,
                text:
                  loc === 'en'
                    ? `Introspected der.v2g_charging_hubs (${colCount} cols); v1.1 candidate bundle passed dual gate checks`
                    : `自动识别 der.v2g_charging_hubs（${colCount} 个字段），v1.1 扩展包已通过双门禁预检`,
              },
              metrics: [
                {
                  label: loc === 'en' ? 'Columns Found' : '自动识别字段',
                  value: loc === 'en' ? `${colCount} cols` : `${colCount} 个`,
                  tone: 'ok' as const,
                },
                {
                  label: loc === 'en' ? 'Hubs Discovered' : '发现新站',
                  value: loc === 'en' ? `${hubCount} V2G hubs` : `${hubCount} 座 V2G`,
                  tone: 'ok' as const,
                },
                {
                  label: loc === 'en' ? 'Gate Check' : '门禁预检',
                  value: loc === 'en' ? 'All Passed' : '全项通过',
                  tone: 'ok' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
        {
          id: 's2-evolve',
          badge: isEn ? 'Hot Switch (Interactive)' : '一键热上线 (互动引导)',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Approve Hot-Switch v1.1 (Zero DB Downtime)'
            : '审批一键热上线 v1.1（原业务库零中断）',
          text: isEn
            ? 'Click the highlighted "Approve Hot-Switch v1.1" button or quick CTA below: existing DBs stay online while the 3D scene immediately grows the green `der` source pillar & V2G class!'
            : '已为您高亮右侧「批准热上线 v1.1」按钮：点击该按钮或下方快捷按钮，切换期间原业务数据库持续服务不重启，仅查询层在线切换；完成后 3D 右侧即刻长出绿色 V2G 柱体与新业务概念！',
          duration: 0,
          targetSelector: '[data-tour-target="evolve-apply-v11"]',
          targetHint: isEn
            ? 'Click "Approve Hot-Switch v1.1" to grow the green V2G pillar in 3D'
            : '点击「批准热上线 v1.1」，原业务库零重启，3D 实时长出绿色 V2G 源柱',
          ctaLabel: isEn ? 'Approve Hot-Switch v1.1' : '批准热上线 v1.1',
          autoActionDelayMs: 1800,
          clickAnimMs: 450,
          postActionHoldMs: 4500,
          agentBanner: {
            status: 'evolved',
            text: isEn
              ? 'Click "Approve Hot-Switch v1.1" to hot-swap the semantic layer without restarting DBs.'
              : '请点击右侧高亮「批准热上线 v1.1」或下方快捷按钮：原业务库继续服务，观察 3D 长出绿色 V2G 源柱',
          },
          metrics: [
            {
              label: isEn ? 'Source DBs' : '原有业务库',
              value: isEn ? 'Online · 0 Restarts' : '持续服务 · 零重启',
              tone: 'ok',
            },
            {
              label: isEn ? '3D Addition' : '预期新增',
              value: isEn ? 'Green der Pillar + V2G' : '绿色 der 源柱 + V2G 概念',
              tone: 'neutral',
            },
          ],
          enter() {
            actions.setDrawerTab(true, 'evolution');
            actions.setTourInsets(true);
            actions.setViewNoFly('layers');
            actions.tourCamera({
              layer: 'data',
              marker: TOUR_MARKERS['s2-evolve'][locale],
            });
          },
          async autoAction({ signal }) {
            const res = await actions.applyV11Evolution(signal);
            const secStr = res.elapsedSec.toFixed(1);
            const switched = res.switched;
            const activeVer = res.snapshot.semantic_version;
            const project = (loc: Locale) => ({
              measuredMs: res.elapsedSec * 1000,
              agentBanner: {
                status: 'evolved' as const,
                text: switched
                  ? loc === 'en'
                    ? `v1.1 hot-switched in ${secStr}s (zero DB restarts)! Green V2G pillar & class are live in 3D.`
                    : `v1.1 热上线成功（实测 ${secStr} 秒，原业务库零重启），3D 架构已实时点亮绿色 V2G 源柱与新概念！`
                  : loc === 'en'
                    ? 'Ontology v1.1 is already active; green V2G pillar & class are live in 3D!'
                    : '当前本体版本已是 v1.1 生效中，3D 架构已呈现绿色 V2G 源柱与新概念！',
              },
              metrics: [
                {
                  label: loc === 'en' ? 'Switch Time' : '热切实测耗时',
                  value: switched
                    ? `${secStr}s`
                    : loc === 'en'
                      ? 'Ready'
                      : '已就绪',
                  tone: 'ok' as const,
                },
                {
                  label: loc === 'en' ? 'Active Ver' : '当前本体版本',
                  value: activeVer,
                  tone: 'ok' as const,
                },
                {
                  label: loc === 'en' ? 'Source DBs' : '原有业务库',
                  value: loc === 'en' ? '0 Restarts' : '0 次重启',
                  tone: 'ok' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
        {
          id: 's2-act',
          badge: isEn ? 'Live Immediately' : '即刻生效',
          flywheelStage: 'act',
          title: isEn
            ? 'New V2G Hubs Immediately Governed by AI & SHACL'
            : '新设施立刻纳入 AI 协同保电闭环',
          text: isEn
            ? 'Without changing legacy application code, AI immediately queries all 3 V2G hubs across schemas and enforces the new SOC >= 20% anti-overdischarge guardrail.'
            : '热切生效后无需修改一行原有系统代码，AI 即可直接跨库查询 3 座 V2G 站实时电量并纳入防过放红线（SOC < 20% 自动拦截），真正实现“新业务秒级融通”。',
          duration: 9,
          loadingText: isEn
            ? 'Executing live cross-schema V2G + bus telemetry query...'
            : '正在实跑 V2G 光储充与并网母线联合查询…',
          async enter({ signal }) {
            actions.setTourInsets(false);
            actions.setViewNoFly('layers');
            const snap = actions.getLiveSnapshot();
            if (snap && (snap.semantic_version === 'v1.1' || snap.v2g_visible_in_vkg)) {
              actions.tourCamera({ layer: 'overview' });
              const qRes = await actions.runPresetQueryById('v2g_charging_hubs_v11', signal);
              const project = (loc: Locale) => ({
                measuredMs: qRes.duration_ms,
                agentBanner: {
                  status: 'executed' as const,
                  text:
                    loc === 'en'
                      ? `V2G live! Cross-schema query returned ${qRes.row_count} charging hubs in ${qRes.duration_ms.toFixed(0)} ms.`
                      : `新业务已上线！实测 ${qRes.duration_ms.toFixed(0)} ms 跨 V2G/资产/遥测库查出全部 ${qRes.row_count} 座充电站`,
                },
                metrics: [
                  {
                    label: loc === 'en' ? 'V2G Hubs' : '已纳管 V2G 站',
                    value: loc === 'en' ? `${qRes.row_count} hubs` : `${qRes.row_count} 座`,
                    tone: 'ok' as const,
                  },
                  {
                    label: loc === 'en' ? 'Query Latency' : '跨库响应',
                    value: `${qRes.duration_ms.toFixed(0)} ms`,
                    tone: 'ok' as const,
                  },
                  {
                    label: loc === 'en' ? 'Ontology Ver' : '当前本体版本',
                    value: loc === 'en' ? 'v1.1 Active' : 'v1.1 生效中',
                    tone: 'ok' as const,
                  },
                ],
              });
              return { ...project(locale), projectForLocale: project };
            }
            actions.tourCamera({ layer: 'data', marker: TOUR_MARKERS['s2-act'][locale] });
            const ver = snap?.semantic_version ?? 'v1.0';
            const project = (loc: Locale) => ({
              agentBanner: {
                status: 'info' as const,
                text:
                  loc === 'en'
                    ? 'Still on v1.0: go Back and click "Approve Hot-Switch v1.1" to query all 3 V2G hubs live.'
                    : '当前仍为 v1.0：点击「上一步」并在右侧点击「批准热上线 v1.1」，即可实查 3 座 V2G 站',
              },
              metrics: [
                { label: loc === 'en' ? 'Current Ver' : '当前版本', value: ver, tone: 'warn' as const },
                {
                  label: loc === 'en' ? 'Candidate' : '候选包状态',
                  value: loc === 'en' ? 'v1.1 Validated' : 'v1.1 已通过门禁待激活',
                  tone: 'ok' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
      ],
    },

    // =========================================================================
    // 剧本 3（安全兜底）：为什么敢把控制权交给 AI（红线专题，4 步）
    // =========================================================================
    {
      id: 'ai-safety-guardrail',
      label: isEn ? 'Why Trust AI Control' : '为什么敢交给 AI',
      tag: isEn ? 'Safety Guardrails' : '安全兜底',
      summary: isEn
        ? 'Guardrail deep-dive: block dangerous actions pre-commit, allow compliant restoration, and support one-click undo'
        : '红线专题：真实预演高危误操作被零容忍拦截，合规方案原子复电，且事后随时可一键撤回',
      steps: [
        {
          id: 's3-setup',
          badge: isEn ? 'Guardrail 1/4' : '红线专题 1/4',
          flywheelStage: 'sense',
          title: isEn
            ? 'High-Risk Outage: AI Must Never Guess Blindly'
            : '高危故障现场：AI 不能“盲目拍板”',
          text: isEn
            ? 'Operators rightly ask whether letting AI trigger grid switches is safe. We inject a peak L06 fault to show how physics pre-simulation + SHACL acts as a hard brake.'
            : '企业最关心的问题是“把调度控制权交给 AI 会不会闯祸”。我们现场注入高峰主干跳闸险情，演示系统如何通过“先物理预演、再审安全红线”为 AI 装上硬刹车。',
          duration: 8,
          loadingText: isEn
            ? 'Setting up peak trunk L06 fault scenario...'
            : '正在构造高峰主干跳闸演练现场…',
          async enter({ signal }) {
            actions.setTourInsets(false);
            actions.setViewNoFly('physical');
            actions.tourCamera({
              focus: {
                x: hospitalAndL06Focus.x,
                y: 24,
                z: hospitalAndL06Focus.z,
                distance: 380,
                markerY: 66,
              },
              marker: TOUR_MARKERS['s3-setup'][locale],
            });
            await actions.demoReset(null, signal);
            const snap = await actions.injectPeakFault(signal);
            const outTotal = snap.kpis.deenergized_buses;
            const outCrit = snap.kpis.deenergized_critical_buses;
            const project = (loc: Locale) => ({
              agentBanner: {
                status: 'triggered' as const,
                text:
                  loc === 'en'
                    ? `Critical fault ready: ${outTotal} buses de-energized; probing hazardous vs. safe plans next.`
                    : '高危工况已就绪：11 处母线失电，AI 即将先尝试危险方案、再切合规方案',
              },
              metrics: [
                {
                  label: loc === 'en' ? 'Outage Buses' : '当前失电',
                  value: loc === 'en' ? `${outTotal} buses` : `${outTotal} 处`,
                  tone: 'danger' as const,
                },
                {
                  label: loc === 'en' ? 'Tier-1 Outages' : '一级负荷失电',
                  value: loc === 'en' ? `${outCrit} sites` : `${outCrit} 处`,
                  tone: 'danger' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
        {
          id: 's3-block',
          badge: isEn ? 'Guardrail 2/4 · Pre-Commit Brake' : '红线专题 2/4 · 事前硬刹车',
          flywheelStage: 'guard',
          title: isEn
            ? 'Real Block: Risky TIE-35 Closure Rejected Pre-Commit'
            : '真实拦截：激进合环 TIE-35 被红线当场否决',
          text: isEn
            ? 'Click "Risky Probe: Close TIE-35" to watch AC simulation catch 155.4% overload and hospital under-voltage, triggering instant transactional rollback with zero DB writes.'
            : '系统拒绝把未经核验的指令直接发往现场：请点击右侧高亮「危险试探：合环 TIE-35」或下方快捷按钮，亲眼验证潮流预演发现 155.4% 严重过载与医院欠压后如何当场回滚、零写入！',
          duration: 0,
          targetSelector: '[data-tour-target="action-tie35"]',
          targetHint: isEn
            ? 'Click "Risky Probe: Close TIE-35" to watch SHACL block & rollback'
            : '点击「危险试探：合环 TIE-35」，验证安全红线如何零容忍拦停并回滚',
          ctaLabel: isEn ? 'Risky Probe: Close TIE-35' : '危险试探：合环 TIE-35',
          autoActionDelayMs: 1800,
          clickAnimMs: 450,
          postActionHoldMs: 4200,
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Ready: click "Risky Probe: Close TIE-35" to verify transactional SHACL rollback'
              : '红线试探就绪：点击右侧高亮「危险试探：合环 TIE-35」，观察事务内拦截与零写入保护',
          },
          metrics: [
            {
              label: isEn ? 'Probe Switch' : '试探通道',
              value: isEn ? 'TIE-35 (Weak Tie)' : 'TIE-35 (弱联络)',
              tone: 'warn',
            },
            {
              label: isEn ? 'Threshold' : '红线标准',
              value: isEn ? 'Load <=85% · V >=0.93' : '负载 ≤85% · 电压 ≥0.93',
              tone: 'neutral',
            },
          ],
          enter() {
            actions.setDrawerTab(true, 'actions');
            actions.setTourInsets(true);
            actions.setViewNoFly('physical');
            actions.tourCamera({
              focus: {
                x: tie35Focus.x,
                y: 22,
                z: tie35Focus.z,
                distance: 420,
                markerY: 56,
              },
              marker: TOUR_MARKERS['s3-block'][locale],
            });
          },
          async autoAction({ signal }) {
            const { actionResult: res } = await actions.executeTieSwitch(35, true, signal);
            const maxLoad = Number(res.simulated_metrics.max_loading_percent ?? 155.4);
            const minVm = Number(res.simulated_metrics.min_critical_vm_pu ?? 0.77);
            const project = (loc: Locale) => ({
              agentBanner: {
                status: 'blocked' as const,
                text:
                  loc === 'en'
                    ? 'Zero-tolerance SHACL block! Hazardous switch rolled back before DB commit.'
                    : '红线零容忍拦截！危险方案在落库前即被回滚，现场设备与数据毫发无损',
              },
              metrics: [
                {
                  label: loc === 'en' ? 'Sim Load' : '预演负载',
                  value: `${maxLoad.toFixed(1)}% (${loc === 'en' ? 'Over' : '超标'})`,
                  tone: 'danger' as const,
                },
                {
                  label: loc === 'en' ? 'Hospital V' : '医院电压',
                  value: `${minVm.toFixed(3)} pu (${loc === 'en' ? 'Low' : '越限'})`,
                  tone: 'danger' as const,
                },
                {
                  label: loc === 'en' ? 'DB Writes' : '实际写入',
                  value: loc === 'en' ? '0 rows (Rolled back)' : '0 条 (事务回滚)',
                  tone: 'ok' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
        {
          id: 's3-commit',
          badge: isEn ? 'Guardrail 3/4 · Compliant Commit' : '红线专题 3/4 · 事中合规执行',
          flywheelStage: 'act',
          title: isEn
            ? 'Safe Execution: Close TIE-32 & Restore Power'
            : '合规执行：改用 TIE-32 安全合环，全网瞬间复电',
          text: isEn
            ? 'Now click "Safe Restore: Close TIE-32": north-ring power flow stays at ~82.5% loading and hospital voltage recovers to 0.965 p.u., passing every SHACL rule.'
            : '现在点击右侧高亮「合规转供：合环 TIE-32」或下方快捷按钮：北环主力通道预演最高负载 82.5% 达标、医院电压回升至 0.965 pu，全部红线一次通过，3D 沙盘瞬间转绿复电！',
          duration: 0,
          targetSelector: '[data-tour-target="action-tie32"]',
          targetHint: isEn
            ? 'Click "Safe Restore: Close TIE-32" to verify SHACL pass & 3D restoration'
            : '点击「合规转供：合环 TIE-32」，见证红线放行与 3D 医院实时复电',
          ctaLabel: isEn ? 'Safe Restore: Close TIE-32' : '合规转供：合环 TIE-32',
          autoActionDelayMs: 1800,
          clickAnimMs: 450,
          postActionHoldMs: 4200,
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Compliant plan ready: click "Safe Restore: Close TIE-32" to restore the entire feeder.'
              : '合规转供就绪：点击右侧高亮「合规转供：合环 TIE-32」，验证全网瞬间恢复供电',
          },
          metrics: [
            {
              label: isEn ? 'Safe Tie' : '推荐通道',
              value: isEn ? 'TIE-32 (North Ring)' : 'TIE-32 (北环主力)',
              tone: 'ok',
            },
            {
              label: isEn ? 'Expected' : '安全预期',
              value: isEn ? 'Load ~82.5% · V ~0.965pu' : '负载 ~82.5% · 医院 ~0.965pu',
              tone: 'neutral',
            },
          ],
          enter() {
            actions.setDrawerTab(true, 'actions');
            actions.setTourInsets(true);
            actions.setViewNoFly('physical');
            actions.tourCamera({
              focus: {
                x: tie32Focus.x,
                y: 22,
                z: tie32Focus.z,
                distance: 430,
                markerY: 56,
              },
              marker: TOUR_MARKERS['s3-commit'][locale],
            });
          },
          async autoAction({ signal }) {
            const { actionResult: res, snapshot: snap } = await actions.executeTieSwitch(
              32,
              true,
              signal,
            );
            const maxLoad = Number(
              res.simulated_metrics.max_loading_percent ?? snap.kpis.max_loading_percent,
            );
            const minVm = Number(
              res.simulated_metrics.min_critical_vm_pu ?? snap.kpis.min_critical_vm_pu,
            );
            const outCount = snap.kpis.deenergized_buses;
            const committed = res.committed;
            const project = (loc: Locale) => ({
              agentBanner: {
                status: (committed ? 'executed' : 'blocked') as 'executed' | 'blocked',
                text: committed
                  ? loc === 'en'
                    ? 'All SHACL rules passed! Safe plan committed & audited; critical loads energized.'
                    : '全部红线核验通过！合规方案已原子执行并记入追溯链，受威胁医院全面恢复供电'
                  : loc === 'en'
                    ? 'Current grid state failed SHACL guardrails and was rolled back.'
                    : '当前工况未通过安全红线校验，已回滚保护',
              },
              metrics: [
                {
                  label: loc === 'en' ? 'Peak Load' : '实测最高负载',
                  value: loc === 'en' ? `${maxLoad.toFixed(1)}% (<=85%)` : `${maxLoad.toFixed(1)}% (≤85%)`,
                  tone: (committed ? 'ok' : 'danger') as 'ok' | 'danger',
                },
                {
                  label: loc === 'en' ? 'Hospital V' : '医院实测电压',
                  value: loc === 'en' ? `${minVm.toFixed(3)} pu (>=0.93)` : `${minVm.toFixed(3)} pu (≥0.93)`,
                  tone: (committed ? 'ok' : 'danger') as 'ok' | 'danger',
                },
                {
                  label: loc === 'en' ? 'Outages' : '当前失电',
                  value: loc === 'en' ? `${outCount} buses` : `${outCount} 处`,
                  tone: (outCount === 0 ? 'ok' : 'warn') as 'ok' | 'warn',
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
        {
          id: 's3-rollback',
          badge: isEn ? 'Guardrail 4/4 · Reversible Undo' : '红线专题 4/4 · 事后可撤回',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Post-Action Safety Net: One-Click Undo Anytime'
            : '事后兜底：任何已执行操作随时可一键撤回',
          text: isEn
            ? 'The PROV-O Audit tab lists the TIE-32 record with before/after row versions. Click "Rollback" to revert both PostgreSQL state and 3D grid topology atomically.'
            : '右侧「操作追溯」已列出刚刚提交的 TIE-32 处置记录。点击高亮的「一键撤回」或下方快捷按钮，核对行版本即可精确恢复操作前状态，彻底打消“不敢授权 AI”的顾虑！',
          duration: 0,
          targetSelector: '[data-tour-target="audit-rollback"]',
          targetHint: isEn
            ? 'Click "Rollback" to verify row-version undo and 3D state restoration'
            : '点击「一键撤回」验证行版本核对与 3D 状态同步回退',
          ctaLabel: isEn ? 'Verify Row Version & Rollback' : '核对行版本并一键撤回',
          autoActionDelayMs: 1800,
          clickAnimMs: 450,
          postActionHoldMs: 4200,
          agentBanner: {
            status: 'evolved',
            text: isEn
              ? 'Pre-commit block + compliant commit + one-click undo: click "Rollback" to verify.'
              : '事前预演拦截 + 事中合规执行 + 事后一键撤回：点击高亮「一键撤回」现场检验',
          },
          async enter({ signal }) {
            actions.setDrawerTab(true, 'audit');
            actions.setTourInsets(true);
            actions.setViewNoFly('physical');
            actions.tourCamera({
              layer: 'overview',
              overviewPose: actions.getPhysicalOverviewPose(),
            });
            const aud = await actions.refreshAudit(signal);
            const total = aud.chain.total_records;
            const project = (loc: Locale) => ({
              metrics: [
                {
                  label: loc === 'en' ? 'Audit Chain' : '完整追溯链',
                  value: loc === 'en' ? `${total} records` : `${total} 条存证`,
                  tone: 'ok' as const,
                },
                {
                  label: loc === 'en' ? 'Undo Mode' : '回滚机制',
                  value: loc === 'en' ? 'Row-Version Snapshot' : '行版本快照一键恢复',
                  tone: 'ok' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
          async autoAction({ signal }) {
            const rb = await actions.rollbackLatestOp(signal);
            const totalRecords =
              rb.audit?.chain.total_records ?? actions.getLiveAudit()?.chain.total_records ?? 0;
            const outCount = rb.snapshot.kpis.deenergized_buses;
            const rbRef = rb.rollbackOpId ?? rb.targetOpId ?? '';
            const project = (loc: Locale) => {
              if (!rb.rolledBack) {
                return {
                  agentBanner: {
                    status: 'info' as const,
                    text:
                      loc === 'en'
                        ? 'No matching committed action found for rollback yet; execute TIE-32 closure in Step 3 first.'
                        : '当前暂无与最新工况匹配的已生效操作可撤回，可先返回上一步执行合规合环 TIE-32 后再体验一键撤回。',
                  },
                  metrics: [
                    {
                      label: loc === 'en' ? 'Audit Chain' : '完整追溯链',
                      value: loc === 'en' ? `${totalRecords} records` : `${totalRecords} 条存证`,
                      tone: 'ok' as const,
                    },
                    {
                      label: loc === 'en' ? 'Outages' : '当前失电',
                      value: loc === 'en' ? `${outCount} buses` : `${outCount} 处`,
                      tone: (outCount === 0 ? 'ok' : 'warn') as 'ok' | 'warn',
                    },
                  ],
                };
              }
              return {
                agentBanner: {
                  status: 'evolved' as const,
                  text:
                    loc === 'en'
                      ? `Undo verified (${rbRef})! 3D alerts restored and rollback entry appended to PROV-O chain.`
                      : `事后撤回验证成功（${rbRef}）！3D 沙盘同步恢复故障红警，撤回记录写入追溯链`,
                },
                metrics: [
                  {
                    label: loc === 'en' ? 'Audit Chain' : '完整追溯链',
                    value: loc === 'en' ? `${totalRecords} records` : `${totalRecords} 条存证`,
                    tone: 'ok' as const,
                  },
                  {
                    label: loc === 'en' ? 'Post-Undo Outages' : '撤回后失电',
                    value: loc === 'en' ? `${outCount} buses` : `${outCount} 处`,
                    tone: (outCount > 0 ? 'warn' : 'ok') as 'warn' | 'ok',
                  },
                  {
                    label: loc === 'en' ? 'Sync State' : '回滚状态',
                    value: loc === 'en' ? '3D & DB Restored' : '3D 与 DB 同步复原',
                    tone: 'ok' as const,
                  },
                ],
              };
            };
            return {
              ...project(locale),
              projectForLocale: project,
              ...(rb.rolledBack ? {} : { keepActionable: true }),
            };
          },
        },
      ],
    },

    // =========================================================================
    // 剧本 4（商业价值）：零搬家全局指挥（四层直观解构，5 步）
    // =========================================================================
    {
      id: 'zero-etl-layers',
      label: isEn ? 'Zero-ETL 4-Layer Architecture' : '零搬家全局指挥',
      tag: isEn ? 'Architecture' : '商业价值',
      summary: isEn
        ? '4-layer visual tour showing zero-copy federation, semantic mapping, entity fusion, and ontology governance'
        : '纯大白话逐层看懂“数据不搬家、实时一张图、业务规则大脑”如何降本增效',
      steps: [
        {
          id: 's4-overview',
          badge: isEn ? 'Overview 1/5' : '全景价值 1/5',
          flywheelStage: 'sense',
          title: isEn
            ? 'One Live Panorama Without Data Silos or ETL Pipelines'
            : '一张动态全景图，告别“数据孤岛”与“数仓搬家”',
          text: isEn
            ? 'Traditional analytics spends months copying tables into warehouses. Virtual Knowledge Graphs sit lightly atop existing systems—zero bytes moved, live cross-system answers in milliseconds.'
            : '传统数字化总要先花大半年把各部门数据抽到数仓里，数据既滞后又难维护。动态本体在原有系统之上架起轻量化四层架构，原数据不动、全局指挥秒级贯通。',
          duration: 8,
          loadingText: isEn
            ? 'Expanding 4-layer VKG stack and running live federated query...'
            : '正在展开四层全景架构并触发实时跨系统联合查询…',
          async enter({ signal }) {
            actions.setTourInsets(false);
            actions.setViewNoFly('layers');
            actions.tourCamera({ layer: 'overview' });
            const qRes = await actions.runPresetQueryById('critical_line_impact', signal);
            const project = (loc: Locale) => ({
              measuredMs: qRes.duration_ms,
              agentBanner: {
                status: 'info' as const,
                text:
                  loc === 'en'
                    ? `Zero ETL sync: queried ${qRes.schemas_touched.length} operational schemas live in ${qRes.duration_ms.toFixed(0)} ms`
                    : `无需 ETL 同步，实时穿透 ${qRes.schemas_touched.length} 套业务库（实测 ${qRes.duration_ms.toFixed(0)} ms）`,
              },
              metrics: [
                {
                  label: loc === 'en' ? 'Data Copied' : '数据拷贝量',
                  value: loc === 'en' ? '0 bytes' : '0 字节搬运',
                  tone: 'ok' as const,
                },
                {
                  label: loc === 'en' ? 'Query Latency' : '实时跨库耗时',
                  value: `${qRes.duration_ms.toFixed(0)} ms`,
                  tone: 'ok' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
        {
          id: 's4-data',
          badge: isEn ? 'Layer 1 · Zero Rewrite' : '第 1 层 · 零改造成本',
          flywheelStage: 'sense',
          title: isEn
            ? 'Source Databases: Data Stays in Place & Online'
            : '原有业务系统：数据留在原位、照常运行',
          text: isEn
            ? 'The front source pillars represent asset registry, SCADA telemetry, and ERP work orders. The VKG reads them via read-only federation with zero migration or duplicate storage.'
            : '前排彩色叠盘分别代表资产台账、实时遥测与运维工单等原有业务库。查询层仅以只读方式实时访问，不需要推翻旧系统、不需要重复买存储，保护既有 IT 投资。',
          duration: 9,
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Value: zero DB migration, read-only isolation, and zero warehouse sync lag.'
              : '核心收益：原业务库零迁移、只读安全隔离，彻底消除数仓同步延迟',
          },
          enter() {
            actions.setTourInsets(false);
            actions.setViewNoFly('layers');
            actions.tourCamera({
              layer: 'data',
              marker: TOUR_MARKERS['s4-data'][locale],
            });
          },
        },
        {
          id: 's4-mapping',
          badge: isEn ? 'Layer 2 · OBDA Translation' : '第 2 层 · 自动翻译',
          flywheelStage: 'reason',
          title: isEn
            ? 'R2RML Mapping: Business Questions Rewritten to SQL'
            : '跨系统语义翻译：一句管理提问秒变多库指令',
          text: isEn
            ? 'Operators and AI ask in terms of "Critical Loads" and "Tie Switches"; declarative R2RML rules rewrite those questions on the fly into optimized multi-schema SQL.'
            : '管理层和 AI 只需用“重点医院”“备用开关”等业务语言提问，这一层自动把问题实时翻译成各业务库听得懂的精准查询语句，彻底摆脱手工写复杂联表脚本。',
          duration: 9,
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Value: decouples domain semantics from table schemas for self-service queries.'
              : '核心收益：业务语言与底层表结构解耦，跨部门取数从“按天排期”缩至“秒级自助”',
          },
          enter() {
            actions.setTourInsets(false);
            actions.setViewNoFly('layers');
            actions.tourCamera({
              layer: 'mapping',
              marker: TOUR_MARKERS['s4-mapping'][locale],
            });
          },
        },
        {
          id: 's4-graph',
          badge: isEn ? 'Layer 3 · Virtual KG' : '第 3 层 · 全局一张图',
          flywheelStage: 'act',
          title: isEn
            ? 'Virtual Knowledge Graph: Real-Time Cross-Source Entity Fusion'
            : '虚拟业务一张图：同一设备跨库实时融合',
          text: isEn
            ? 'Nodes ringed with white halos fuse records from multiple databases under one shared IRI; flowing particles trace live telemetry and ERP attributes converging on demand.'
            : '带白色外环的节点表示同一台设备同时汇集了多套系统的数据，彩色粒子持续展示数据从底库实时回流的过程——故障影响、备件班组、供电路径在一张图上全看清。',
          duration: 9,
          agentBanner: {
            status: 'executed',
            text: isEn
              ? 'Value: automatic cross-system entity identity alignment across power and ops.'
              : '核心收益：跨系统设备身份自动对齐，全局关联风险一眼洞悉',
          },
          enter() {
            actions.setTourInsets(false);
            actions.setViewNoFly('layers');
            actions.tourCamera({
              layer: 'graph',
              marker: TOUR_MARKERS['s4-graph'][locale],
            });
          },
        },
        {
          id: 's4-ontology',
          badge: isEn ? 'Layer 4 · Ontology Brain' : '第 4 层 · 规则大脑',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Domain Ontology & Guardrails: Compounding Enterprise Knowledge'
            : '业务规则与概念大脑：越用越聪明的企业资产',
          text: isEn
            ? 'The top layer captures standardized IEC CIM classes and SHACL guardrails. Any new system—like V2G hubs or PV storage—plugs right into this reusable knowledge brain.'
            : '顶层沉淀了行业标准的业务概念体系与安全红线规则。未来接入 V2G 充电站、光伏储能等任何新业务，都能直接复用这套大脑，让 AI 能力像复利一样持续滚雪球。',
          duration: 9,
          agentBanner: {
            status: 'evolved',
            text: isEn
              ? 'Value: reusable domain semantics & safety rules that scale across new assets.'
              : '核心收益：行业知识资产化沉淀，新业务热接入可复用、AI 能力持续复利',
          },
          enter() {
            actions.setTourInsets(false);
            actions.setViewNoFly('layers');
            actions.tourCamera({
              layer: 'ontology',
              marker: TOUR_MARKERS['s4-ontology'][locale],
            });
          },
        },
      ],
    },
  ];
}
