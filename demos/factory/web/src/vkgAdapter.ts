/**
 * Thin domain adapter bridging Smart Factory AAS/SOSA/Brick/MES/ERP live Ontop data
 * to the reusable 3D VKG 4-layer engine (`src/vkg/vkgLayers.ts`).
 *
 * World scale is strictly aligned with the reference engineering coordinate system:
 *   halfW = 510, halfD = 370, LAYER = { mapping: 190, graph: 380, ontology: 570 },
 *   PILLAR_TOP = 40, PILLAR_Z_OFFSET = 70, ONTOLOGY_HALF = { w: 500, d: 210 }.
 */
import { IS_STATIC_BROWSER_MODE, STATIC_QUERY_MODE_LABEL } from './api';
import { ROLLBACKABLE_OP_TYPES } from './engine/browserEngine';
import type {
  AuditChainStatus,
  DemoResetResponse,
  DiscoveryResult,
  FactoryAsset,
  OverviewResponse,
  ProductionOrder,
  ProvOperation,
  SparePart,
  VkgQueryResult,
} from './types';
import type {
  VkgAmbientAnchor,
  VkgCameraPose,
  VkgClassSpec,
  VkgEntityOverlay,
  VkgInfoTarget,
  VkgInsets,
  VkgLayerConfig,
  VkgMode,
  VkgQueryOverlay,
  VkgRelationOverlay,
  VkgSelectionChain,
  VkgSourceSpec,
  VkgTourCameraStep,
  VkgTourScenario,
  VkgTourStepRuntimePatch,
  VkgView,
} from 'vkg-3d-layers/vkgTypes';

export const FACTORY_WORLD_BOUNDS = {
  halfW: 510,
  halfD: 370,
  ontologyHalfW: 500,
  ontologyHalfD: 210,
  layerHeights: {
    mapping: 190,
    graph: 380,
    ontology: 570,
  },
  pillarTop: 40,
  pillarZOffset: 70,
} as const;

export const WAREHOUSE_ASSET_ID = 'WAREHOUSE-ASRS';

/** World X/Z coordinates for the 6 core machines inside X ∈ [-480, 480], Z ∈ [-340, 340]. */
export const ASSET_WORLD_POS: Record<string, { x: number; z: number; lineId: string }> = {
  'CNC-02': { x: -340, z: -185, lineId: 'LINE-1' },
  'PRESS-01': { x: -100, z: -185, lineId: 'LINE-1' },
  'TURB-01': { x: 140, z: -185, lineId: 'LINE-1' },
  'WELD-01': { x: -340, z: 185, lineId: 'LINE-2' },
  'FURN-01': { x: -100, z: 185, lineId: 'LINE-2' },
  'AGV-01': { x: 140, z: 185, lineId: 'LINE-2' },
};

/** ERP Automated Spare Parts AS/RS Storage Rack world position. */
export const WAREHOUSE_WORLD_POS = { x: 395, z: -20 } as const;

/** Certified Maintenance Technician dispatch bay world position. */
export const TECH_BAY_WORLD_POS = { x: 395, z: 255 } as const;

/** Individual spare part bin coordinates within the AS/RS storage rack. */
export const PART_BIN_WORLD_POS: Record<string, { x: number; z: number }> = {
  'BRG-7014C-P4': { x: 395, z: -145 },
  'SEAL-VITON-90': { x: 395, z: -20 },
  'IMP-TI-320': { x: 395, z: 105 },
  'NOZ-LASER-4K': { x: 365, z: -115 },
  'HTR-MOLY-12': { x: 365, z: 10 },
  'BAT-LFP-48V': { x: 365, z: 135 },
};

export const VKG_STEP_LABELS = [
  '规则推理',
  '语义翻译',
  '跨库查数',
  '汇总呈现',
] as const;

const KNOWN_ASSET_IDS = Object.keys(ASSET_WORLD_POS);

const BASE_SOURCES: readonly VkgSourceSpec[] = [
  {
    id: 'aas',
    catalog: 'aas',
    label: 'BaSyx IEC 63278 资产管理壳',
    color: '#49bbdd',
    enabled: true,
    tables: ['aas.asset_shells', 'aas.submodel_elements', 'aas.components_bom'],
  },
  {
    id: 'telemetry',
    catalog: 'telemetry',
    label: '振动 / 温度 / RUL 遥测',
    color: '#f08a5d',
    enabled: true,
    tables: ['telemetry.asset_health_latest', 'telemetry.sensor_readings'],
  },
  {
    id: 'mes',
    catalog: 'mes',
    label: '在制高优订单与排产',
    color: '#e6c07b',
    enabled: true,
    tables: ['mes.production_lines', 'mes.production_orders', 'mes.maintenance_windows'],
  },
  {
    id: 'erp',
    catalog: 'erp',
    label: '备品备件与持证技师',
    color: '#a78bfa',
    enabled: true,
    tables: ['erp.spare_parts', 'erp.technicians'],
  },
];

const V11_CARBON_SOURCE: VkgSourceSpec = {
  id: 'aas_ext',
  catalog: 'aas_ext',
  label: 'energy_carbon_meters (ESG)',
  color: '#34d399',
  enabled: true,
  isNew: true,
  tables: ['aas_ext.energy_carbon_meters'],
};

const BASE_CLASSES: readonly VkgClassSpec[] = [
  { id: 'AssetAdministrationShell', label: ':AssetAdministrationShell', isParent: true },
  { id: 'Submodel', label: ':Submodel', isParent: true },
  { id: 'FactoryResource', label: ':FactoryResource', isParent: true },
  { id: 'ProductionMachine', label: ':ProductionMachine' },
  { id: 'TelemetrySensor', label: ':TelemetrySensor' },
  { id: 'ProductionOrder', label: ':ProductionOrder' },
  { id: 'SparePart', label: ':SparePart' },
  { id: 'CertifiedTechnician', label: ':CertifiedTechnician' },
];

const V11_CARBON_CLASS: VkgClassSpec = {
  id: 'CarbonFootprintSubmodel',
  label: ':CarbonFootprintSubmodel',
  isNew: true,
};

const BASE_SUBCLASSES: readonly [string, string][] = [
  ['ProductionMachine', 'AssetAdministrationShell'],
  ['TelemetrySensor', 'Submodel'],
  ['ProductionOrder', 'FactoryResource'],
  ['SparePart', 'FactoryResource'],
  ['CertifiedTechnician', 'FactoryResource'],
];

const V11_SUBCLASS: [string, string] = ['CarbonFootprintSubmodel', 'Submodel'];

const FACTORY_AMBIENT_ANCHORS: readonly VkgAmbientAnchor[] = [
  // 6 Core Machines
  ...Object.entries(ASSET_WORLD_POS).map(([id, pos]) => ({ id, x: pos.x, z: pos.z })),
  // Production Line 1 & Line 2 station / conveyor nodes
  { id: 'L1-INFEED', x: -435, z: -185 },
  { id: 'L1-BUF-1', x: -220, z: -120 },
  { id: 'L1-BUF-2', x: 20, z: -120 },
  { id: 'L1-OUTFEED', x: 235, z: -185 },
  { id: 'L2-INFEED', x: -435, z: 185 },
  { id: 'L2-BUF-1', x: -220, z: 120 },
  { id: 'L2-BUF-2', x: 20, z: 120 },
  { id: 'L2-OUTFEED', x: 235, z: 185 },
  // Central AGV corridor checkpoints
  { id: 'AGV-WAY-W', x: -340, z: 0 },
  { id: 'AGV-WAY-C', x: -100, z: 0 },
  { id: 'AGV-WAY-E', x: 185, z: 0 },
  // ERP AS/RS Spare Parts Bins & Warehouse center
  { id: WAREHOUSE_ASSET_ID, x: WAREHOUSE_WORLD_POS.x, z: WAREHOUSE_WORLD_POS.z },
  ...Object.entries(PART_BIN_WORLD_POS).map(([sku, pos]) => ({ id: sku, x: pos.x, z: pos.z })),
  // Maintenance Technician Bay
  { id: 'TECH-BAY', x: TECH_BAY_WORLD_POS.x, z: TECH_BAY_WORLD_POS.z },
];

/** Build static/evolutionary `VkgLayerConfig` for `v1.0` or `v1.1`. */
export function buildFactoryVkgConfig(
  semanticVersion: string,
  mode: VkgMode,
  initialView: VkgView = 'physical',
): VkgLayerConfig {
  const isV11 = semanticVersion === 'v1.1';
  return {
    bounds: {
      halfW: FACTORY_WORLD_BOUNDS.halfW,
      halfD: FACTORY_WORLD_BOUNDS.halfD,
      ontologyHalfW: FACTORY_WORLD_BOUNDS.ontologyHalfW,
      ontologyHalfD: FACTORY_WORLD_BOUNDS.ontologyHalfD,
      layerHeights: { ...FACTORY_WORLD_BOUNDS.layerHeights },
      pillarTop: FACTORY_WORLD_BOUNDS.pillarTop,
      pillarZOffset: FACTORY_WORLD_BOUNDS.pillarZOffset,
    },
    layerLabels: {
      ontology: {
        title: '业务规则与概念',
        note: isV11
          ? '设备、订单、备件与 v1.1 碳排规则'
          : '设备、订单、备件与安全排班统一规则',
      },
      graph: {
        title: '虚拟业务一张图',
        note: '跨系统按需实时关联融合',
      },
      mapping: {
        title: '工业语义翻译',
        note: '自动翻译业务提问 → 多系统实时查数',
      },
      data: {
        title: '原有车间与 ERP · 数据不搬家',
        note: isV11
          ? '设备档案 · 传感遥测 · 订单排产 · 备件技师 · 碳排电表'
          : '设备档案 · 传感遥测 · 订单排产 · 备件技师（原库不动）',
      },
    },
    sources: isV11 ? [...BASE_SOURCES, V11_CARBON_SOURCE] : [...BASE_SOURCES],
    classes: isV11 ? [...BASE_CLASSES, V11_CARBON_CLASS] : [...BASE_CLASSES],
    subclasses: isV11 ? [...BASE_SUBCLASSES, V11_SUBCLASS] : [...BASE_SUBCLASSES],
    ambientAnchors: FACTORY_AMBIENT_ANCHORS,
    mode,
    initialView,
    insets: { left: 24, right: 24, top: 60, bottom: 56 },
    manageFog: true,
  };
}

function getRowField(
  row: Record<string, string | null>,
  candidates: readonly string[],
): string | null {
  for (const key of candidates) {
    const val = row[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return null;
}

function extractAssetIdFromRow(row: Record<string, string | null>): string | null {
  const direct = getRowField(row, ['assetId', 'asset_id', 'asset']);
  if (direct) {
    const match = KNOWN_ASSET_IDS.find((id) => direct.includes(id));
    if (match) return match;
  }
  for (const val of Object.values(row)) {
    if (!val) continue;
    const match = KNOWN_ASSET_IDS.find((id) => val.includes(id));
    if (match) return match;
  }
  return null;
}

function formatNum(raw: string | null, digits = 1): string | null {
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return n.toFixed(digits);
}

/**
 * Map a real Ontop 5.2.1 SPARQL query result into a `VkgQueryOverlay` driving the
 * native 4-phase animation, multi-source fusion halos, arched relations, and 240 flow particles.
 */
export function buildQueryOverlay(
  result: VkgQueryResult | null,
  assets: readonly FactoryAsset[],
  orders: readonly ProductionOrder[],
  parts: readonly SparePart[],
  semanticVersion: string,
): VkgQueryOverlay | null {
  if (!result) return null;

  const isV11 = semanticVersion === 'v1.1';
  const validSourceSet = new Set<string>(
    isV11 ? ['aas', 'telemetry', 'mes', 'erp', 'aas_ext'] : ['aas', 'telemetry', 'mes', 'erp'],
  );
  const querySchemas = result.involved_schemas.filter((s) => validSourceSet.has(s));
  const sparqlUpper = result.sparql.toUpperCase();

  const activeClasses = new Set<string>();
  const activeSubclasses = new Map<string, [string, string]>();
  const addSubclass = (child: string, parent: string) => {
    activeClasses.add(child);
    activeClasses.add(parent);
    activeSubclasses.set(`${child}->${parent}`, [child, parent]);
  };

  // Detect ontology branches touched by the actual SPARQL / SQL schemas
  const hasTelemetry =
    querySchemas.includes('telemetry') ||
    sparqlUpper.includes('OBSERVATION') ||
    sparqlUpper.includes('RULHOURS');
  const hasCarbon =
    isV11 &&
    (querySchemas.includes('aas_ext') ||
      sparqlUpper.includes('CARBONFOOTPRINT') ||
      result.columns.includes('unitCarbonKg'));

  addSubclass('ProductionMachine', 'AssetAdministrationShell');
  if (hasTelemetry) {
    addSubclass('TelemetrySensor', 'Submodel');
  }
  if (hasCarbon) {
    addSubclass('CarbonFootprintSubmodel', 'Submodel');
  }

  const assetById = new Map(assets.map((a) => [a.asset_id, a]));
  const orderById = new Map(orders.map((o) => [o.order_id, o]));
  const partBySku = new Map(parts.map((p) => [p.part_sku, p]));

  const entityMap = new Map<string, VkgEntityOverlay>();
  const relationMap = new Map<string, VkgRelationOverlay>();
  const hitAssetIds = new Set<string>();
  const orderIndexPerAsset = new Map<string, number>();
  const techOrder: string[] = [];

  const ensureRelation = (from: string, to: string, label: string, hit = true) => {
    const key = `${from}|${label}|${to}`;
    if (!relationMap.has(key)) {
      relationMap.set(key, {
        from,
        to,
        label,
        hit,
        labeled: relationMap.size < 4,
      });
    }
  };

  for (const row of result.rows) {
    const assetId = extractAssetIdFromRow(row);
    const orderId = getRowField(row, ['orderId', 'order_id']);
    const partSku = getRowField(row, ['partSku', 'part_sku']);
    const techId = getRowField(row, ['techId', 'technicianId', 'technician_id']);
    const techName = getRowField(row, ['techName', 'technicianName']);
    const workOrderId = getRowField(row, ['workOrderId', 'work_order_id']);
    const livePower = formatNum(getRowField(row, ['livePowerKw']), 1);
    const unitCarbon = formatNum(getRowField(row, ['unitCarbonKg']), 2);
    const rulStr = formatNum(getRowField(row, ['rulHours', 'rul_hours']), 1);
    const dueStr = formatNum(getRowField(row, ['dueInHours']), 0);
    const availStock = getRowField(row, ['availStock']);

    let assetEntityId: string | null = null;

    if (assetId && ASSET_WORLD_POS[assetId]) {
      hitAssetIds.add(assetId);
      assetEntityId = `asset:${assetId}`;
      const pos = ASSET_WORLD_POS[assetId];
      const liveAsset = assetById.get(assetId);

      // Build authentic multi-schema list for this machine entity so fusion halo + sourceDots light up
      const entitySources = new Set<string>(['aas']);
      if (hasTelemetry || rulStr !== null) entitySources.add('telemetry');
      if (hasCarbon || livePower !== null) entitySources.add('aas_ext');
      if (querySchemas.includes('mes') && (orderId || workOrderId || row.lineName)) {
        entitySources.add('mes');
      }
      if (querySchemas.includes('erp') && !orderId && !partSku && !techId) {
        entitySources.add('erp');
      }

      const entityClasses = ['ProductionMachine'];
      if (hasTelemetry) entityClasses.push('TelemetrySensor');
      if (hasCarbon) entityClasses.push('CarbonFootprintSubmodel');

      const suffix =
        hasCarbon && livePower
          ? ` · ${livePower}kW${unitCarbon ? ` / ${unitCarbon}kg` : ''}`
          : rulStr
            ? ` · RUL ${rulStr}h`
            : liveAsset
              ? ` · RUL ${liveAsset.rul_hours.toFixed(0)}h`
              : '';

      const mappingName = hasCarbon
        ? '#CarbonFootprintMap'
        : hasTelemetry
          ? '#AssetShellMap + #TelemetryLatestMap'
          : '#AssetShellMap';

      if (!entityMap.has(assetEntityId)) {
        entityMap.set(assetEntityId, {
          id: assetEntityId,
          label: `${assetId}${suffix}`,
          cls: hasCarbon ? 'CarbonFootprintSubmodel' : 'ProductionMachine',
          classes: entityClasses,
          sources: Array.from(entitySources).filter((s) => validSourceSet.has(s)),
          mapping: mappingName,
          hit: true,
          anchor: { x: pos.x, z: pos.z, dataY: 18 },
          labeled: true,
        });
      }
    }

    if (orderId) {
      addSubclass('ProductionOrder', 'FactoryResource');
      const ordEntityId = `order:${orderId}`;
      if (!entityMap.has(ordEntityId)) {
        const orderMeta = orderById.get(orderId);
        const hostAssetId = assetId ?? orderMeta?.assigned_asset_id ?? 'CNC-02';
        const hostPos = ASSET_WORLD_POS[hostAssetId] ?? ASSET_WORLD_POS['CNC-02'];
        const idx = orderIndexPerAsset.get(hostAssetId) ?? 0;
        orderIndexPerAsset.set(hostAssetId, idx + 1);
        const towardCenterZ = hostPos.z < 0 ? hostPos.z + 135 : hostPos.z - 135;
        const xOffset = idx * 140;
        const dueBadge = dueStr ? ` · ${dueStr}h` : orderMeta ? ` · ${orderMeta.due_in_hours}h` : '';
        entityMap.set(ordEntityId, {
          id: ordEntityId,
          label: `${orderId}${dueBadge}`,
          cls: 'ProductionOrder',
          classes: ['ProductionOrder'],
          sources: ['mes', 'aas'],
          mapping: '#ProductionOrderMap',
          hit: true,
          anchor: {
            x: Math.max(-440, Math.min(260, hostPos.x + xOffset)),
            z: towardCenterZ,
            dataY: 14,
          },
          labeled: true,
        });
      }
      if (assetEntityId) {
        ensureRelation(assetEntityId, ordEntityId, ':executesOrder', true);
      }
    }

    if (partSku) {
      addSubclass('SparePart', 'FactoryResource');
      const partEntityId = `part:${partSku}`;
      if (!entityMap.has(partEntityId)) {
        const partMeta = partBySku.get(partSku);
        const binPos = PART_BIN_WORLD_POS[partSku] ?? WAREHOUSE_WORLD_POS;
        const stockText =
          availStock !== null
            ? ` (余${availStock})`
            : partMeta
              ? ` (余${partMeta.stock_qty - partMeta.reserved_qty})`
              : '';
        entityMap.set(partEntityId, {
          id: partEntityId,
          label: `${partSku}${stockText}`,
          cls: 'SparePart',
          classes: ['SparePart'],
          sources: ['erp', 'aas'],
          mapping: '#SparePartMap',
          hit: true,
          anchor: { x: binPos.x, z: binPos.z, dataY: 22 },
          labeled: true,
        });
      }
      if (assetEntityId) {
        ensureRelation(assetEntityId, partEntityId, ':requiresPart', true);
      }
    }

    if (techId || techName) {
      addSubclass('CertifiedTechnician', 'FactoryResource');
      const key = techId ?? techName!;
      const techEntityId = `tech:${key}`;
      if (!entityMap.has(techEntityId) && techOrder.length < 2) {
        techOrder.push(techEntityId);
        const tIdx = techOrder.length - 1;
        const techLabel = techId && techName ? `${techId} ${techName}` : key;
        const techSources = workOrderId ? ['erp', 'mes'] : ['erp'];
        entityMap.set(techEntityId, {
          id: techEntityId,
          label: techLabel,
          cls: 'CertifiedTechnician',
          classes: ['CertifiedTechnician'],
          sources: techSources,
          mapping: '#TechnicianMap',
          hit: true,
          anchor: {
            x: TECH_BAY_WORLD_POS.x - tIdx * 135,
            z: TECH_BAY_WORLD_POS.z,
            dataY: 14,
          },
          labeled: true,
        });
      }
      if (assetEntityId && entityMap.has(techEntityId)) {
        ensureRelation(assetEntityId, techEntityId, ':servicedBy', true);
      }
    }
  }

  // Fallback if custom SPARQL returned hit_assets without standard column names
  if (entityMap.size === 0 && result.hit_assets.length > 0) {
    for (const assetId of result.hit_assets) {
      const pos = ASSET_WORLD_POS[assetId];
      if (!pos) continue;
      hitAssetIds.add(assetId);
      const sources = querySchemas.length > 0 ? querySchemas : ['aas', 'telemetry'];
      entityMap.set(`asset:${assetId}`, {
        id: `asset:${assetId}`,
        label: assetId,
        cls: 'ProductionMachine',
        classes: ['ProductionMachine'],
        sources,
        mapping: '#AssetShellMap',
        hit: true,
        anchor: { x: pos.x, z: pos.z, dataY: 18 },
        labeled: true,
      });
    }
  }

  // Add non-hit shopfloor machines as subtle context nodes (hit=false, labeled=false)
  for (const assetId of KNOWN_ASSET_IDS) {
    if (hitAssetIds.has(assetId)) continue;
    const pos = ASSET_WORLD_POS[assetId];
    entityMap.set(`asset:${assetId}`, {
      id: `asset:${assetId}`,
      label: assetId,
      cls: 'ProductionMachine',
      sources: ['aas'],
      mapping: '#AssetShellMap',
      hit: false,
      anchor: { x: pos.x, z: pos.z, dataY: 14 },
      labeled: false,
    });
  }

  return {
    classes: Array.from(activeClasses),
    subclass: Array.from(activeSubclasses.values()),
    entities: Array.from(entityMap.values()),
    relations: Array.from(relationMap.values()),
  };
}

/**
 * Build a `VkgSelectionChain` when the user clicks any 3D machine or the ERP AS/RS warehouse.
 */
export function buildSelectionChain(
  targetId: string | null,
  assets: readonly FactoryAsset[],
  orders: readonly ProductionOrder[],
  parts: readonly SparePart[],
  semanticVersion: string,
  livePos?: { x: number; z: number },
): VkgSelectionChain | null {
  if (!targetId) return null;

  const isV11 = semanticVersion === 'v1.1';

  if (targetId === WAREHOUSE_ASSET_ID) {
    const zeroCount = parts.filter((p) => p.stock_qty - p.reserved_qty <= 0).length;
    return {
      assetId: WAREHOUSE_ASSET_ID,
      label: `ERP 备件立库 AS/RS (${parts.length || 6} SKU${zeroCount > 0 ? ` · ${zeroCount} 断供` : ''})`,
      anchor: { x: WAREHOUSE_WORLD_POS.x, z: WAREHOUSE_WORLD_POS.z, dataY: 24 },
      classes: ['SparePart', 'FactoryResource'],
      sources: ['erp', 'aas'],
      mapping: '#SparePartMap',
    };
  }

  const pos = livePos ?? ASSET_WORLD_POS[targetId];
  if (!pos) return null;

  const asset = assets.find((a) => a.asset_id === targetId);
  const hasOrder = orders.some((o) => o.assigned_asset_id === targetId);
  const hasPart = Boolean(asset?.critical_part_sku);

  const classes: string[] = ['ProductionMachine', 'TelemetrySensor'];
  if (hasOrder) classes.push('ProductionOrder');
  if (isV11) classes.push('CarbonFootprintSubmodel');

  const sources: string[] = ['aas', 'telemetry'];
  if (hasOrder) sources.push('mes');
  if (hasPart) sources.push('erp');
  if (isV11) sources.push('aas_ext');

  const label = asset
    ? `${asset.asset_id} · RUL ${asset.rul_hours.toFixed(1)}h`
    : targetId;

  return {
    assetId: targetId,
    label,
    anchor: { x: pos.x, z: pos.z, dataY: 20 },
    classes,
    sources,
    mapping: isV11 ? '#AssetShellMap + #CarbonFootprintMap' : '#AssetShellMap + #TelemetryLatestMap',
  };
}

export interface VkgInfoPopoverContent {
  kicker: string;
  title: string;
  description: string;
  tags: string[];
}

/** Resolve human-readable domain details when clicking a VKG pillar, layer badge, or ontology class. */
export function describeVkgInfoTarget(
  target: VkgInfoTarget,
  semanticVersion: string,
): VkgInfoPopoverContent {
  const isV11 = semanticVersion === 'v1.1';

  if (target.type === 'source') {
    const sourceDetails: Record<string, VkgInfoPopoverContent> = {
      aas: {
        kicker: 'PostgreSQL Schema · aas',
        title: 'BaSyx IEC 63278 资产管理壳 (AAS v3)',
        description:
          '由 Eclipse BaSyx Python SDK 解析 .aasx / .aas.json 写入，承载 6 台装备数字铭牌、技术参数、维保子模型与关键磨损 BOM 部件。',
        tags: ['aas.asset_shells', 'aas.submodel_elements', 'aas.components_bom'],
      },
      telemetry: {
        kicker: 'PostgreSQL Schema · telemetry',
        title: 'W3C SOSA 振动 / 温度 / RUL 遥测库',
        description:
          'C-MAPSS / AI4I 风格确定性退化时序与最新健康观测快照，实时计算主轴振动 RMS、定子温度与预测剩余寿命 RUL。',
        tags: ['telemetry.asset_health_latest', 'telemetry.sensor_readings'],
      },
      mes: {
        kicker: 'PostgreSQL Schema · mes',
        title: 'MES 柔性产线、高优订单与维护窗口',
        description:
          '记录双产线排产拓扑、交付死线加急客户订单（如 ORD-2026-8801）以及经 SHACL 护栏审批写入的预防性维护工单。',
        tags: ['mes.production_lines', 'mes.production_orders', 'mes.maintenance_windows'],
      },
      erp: {
        kicker: 'PostgreSQL Schema · erp',
        title: 'ERP 备品备件立库与持证维修技师',
        description:
          '管理 AS/RS 备件实时可用库存 / 预占量、采购交期，以及维修技师五轴 CNC 等机型上岗资质认证。',
        tags: ['erp.spare_parts', 'erp.technicians'],
      },
      aas_ext: {
        kicker: 'PostgreSQL Schema · aas_ext (v1.1 在线演化新增)',
        title: 'ESG 能耗与碳足迹扩展表',
        description:
          '第三幕在线本体演化动态注入并经 information_schema 自动发现，为 Ontop 5.2.1 提供实时功耗 kW、班次峰值与单位产值碳排放因子。',
        tags: ['aas_ext.energy_carbon_meters', 'semantic/v1.1', 'ontop_ro'],
      },
    };
    return (
      sourceDetails[target.id] ?? {
        kicker: `PostgreSQL Schema · ${target.id}`,
        title: target.id,
        description: 'Ontop 5.2.1 只读联邦映射数据源 Schema。',
        tags: [target.id],
      }
    );
  }

  if (target.type === 'layer') {
    const layerDetails: Record<string, VkgInfoPopoverContent> = {
      ontology: {
        kicker: 'Layer 4 · Y = 570',
        title: '本体层 (IEC 63278 AAS / W3C SOSA / Brick)',
        description:
          '声明工业领域统一语义 TBox 与 rdfs:subClassOf 层次。SPARQL 查询从本层启动推理，屏蔽底层多 Schema 表结构差异。',
        tags: isV11
          ? ['semantic/v1.1/ontology.ttl', 'OWL 2 QL', 'CarbonFootprintSubmodel']
          : ['semantic/v1.0/ontology.ttl', 'OWL 2 QL', 'IEC 63278 AAS'],
      },
      graph: {
        kicker: 'Layer 3 · Y = 380',
        title: '虚拟知识图谱层 (VKG)',
        description:
          '数据零复制物化：同一装备 IRI（如 factory/asset/CNC-02）在查询瞬间跨 aas / telemetry / mes / erp 融合为带多色外环的虚拟图谱实体。',
        tags: ['Zero ETL', 'IRI 跨源融合', '按需物化'],
      },
      mapping: {
        kicker: 'Layer 2 · Y = 190',
        title: 'R2RML 映射与 Ontop 改写层',
        description: IS_STATIC_BROWSER_MODE
          ? '预编译改写 + 本地多 Schema 实时查询（PGlite WASM）：由真实 Ontop 离线预编译生成的跨 Schema PostgreSQL SQL 直接在浏览器内实时执行。'
          : 'Ontop 5.2.1 通过 /ontop/reformulate 将 SPARQL + 本体公理实时改写为单条优化后的跨 Schema PostgreSQL SQL。',
        tags: IS_STATIC_BROWSER_MODE
          ? ['R2RML TriplesMap', '预编译 Ontop SQL', 'PGlite WASM']
          : ['R2RML TriplesMap', 'Ontop 5.2.1', '/ontop/reformulate'],
      },
      data: {
        kicker: 'Layer 1 · Y = 0',
        title: '底层数据源与物理智能车间',
        description: IS_STATIC_BROWSER_MODE
          ? '浏览器本地 PGlite WASM PostgreSQL 隔离承载 4+1 业务 Schema（aas / telemetry / mes / erp + aas_ext），并与 3D 双产线智能车间物理坐标一一锚定。'
          : '单实例 PostgreSQL 16 隔离承载 4+1 业务 Schema（aas / telemetry / mes / erp + aas_ext），并与 3D 双产线智能车间物理坐标一一锚定。',
        tags: IS_STATIC_BROWSER_MODE
          ? ['PGlite WASM', STATIC_QUERY_MODE_LABEL]
          : ['PostgreSQL 16', '跨 Schema 虚拟查询', '只读账号 ontop_ro'],
      },
    };
    return layerDetails[target.id];
  }

  // Ontology class click
  const classDetails: Record<string, VkgInfoPopoverContent> = {
    AssetAdministrationShell: {
      kicker: 'OWL 父类 · IEC 63278',
      title: ':AssetAdministrationShell',
      description: '工业 4.0 资产管理壳顶层概念（映射 brick:Equipment），作为全车间装备数字孪生的统一语义锚点。',
      tags: ['aas:AssetAdministrationShell', 'rdfs:subClassOf brick:Equipment'],
    },
    Submodel: {
      kicker: 'OWL 父类 · IEC 63278',
      title: ':Submodel',
      description: 'AAS 标准子模型基类，涵盖运行遥测观测（SOSA）与 v1.1 动态挂载的 ESG 碳足迹子模型。',
      tags: ['aas:SubmodelElement', 'sosa:Observation'],
    },
    FactoryResource: {
      kicker: 'OWL 父类 · MES / ERP',
      title: ':FactoryResource',
      description: '工厂排产与运维资源基类，统一抽象 MES 客户订单、ERP 备件库存与持证维修技师。',
      tags: ['fact:ProductionOrder', 'fact:SparePart', 'fact:Technician'],
    },
    ProductionMachine: {
      kicker: 'OWL 子类 · aas.asset_shells',
      title: ':ProductionMachine',
      description: '车间双产线 6 台核心加工与物流装备（CNC-02 / PRESS-01 / TURB-01 / WELD-01 / FURN-01 / AGV-01）。',
      tags: ['#AssetShellMap', 'aas.asset_shells'],
    },
    TelemetrySensor: {
      kicker: 'OWL 子类 · W3C SOSA',
      title: ':TelemetrySensor',
      description: '实时健康与退化观测（sosa:Observation），提供主轴振动 RMS、定子温度与预测 RUL。',
      tags: ['#TelemetryLatestMap', 'telemetry.asset_health_latest'],
    },
    ProductionOrder: {
      kicker: 'OWL 子类 · MES',
      title: ':ProductionOrder',
      description: '在制客户交付订单（含交期、合同额与优先级），与 SHACL 交期冲突护栏实时联动。',
      tags: ['#ProductionOrderMap', 'mes.production_orders'],
    },
    SparePart: {
      kicker: 'OWL 子类 · ERP',
      title: ':SparePart',
      description: 'AS/RS 备件立库 SKU，关联装备关键磨损 BOM 部件与库存余量检查。',
      tags: ['#SparePartMap', 'erp.spare_parts'],
    },
    CertifiedTechnician: {
      kicker: 'OWL 子类 · ERP',
      title: ':CertifiedTechnician',
      description: '具备特定机型认证资质的在班维修工程师，受 SHACL 资质门禁严格校验。',
      tags: ['#TechnicianMap', 'erp.technicians'],
    },
    CarbonFootprintSubmodel: {
      kicker: 'OWL 子类 · v1.1 动态演化新增',
      title: ':CarbonFootprintSubmodel',
      description: '遵循 IDTA 02023 碳足迹子模型规范，在线演化至 v1.1 后由 aas_ext.energy_carbon_meters 实时映射。',
      tags: ['#CarbonFootprintMap', 'aas_ext.energy_carbon_meters', 'IDTA Carbon'],
    },
  };

  return (
    classDetails[target.id] ?? {
      kicker: 'OWL 本体类',
      title: target.name,
      description: 'Smart Factory VKG 本体概念节点。',
      tags: [target.id],
    }
  );
}

export const FACTORY_TOUR_STORAGE_KEY = 'vkg-exec-tour-seen-factory';

export type DrawerTab = 'query' | 'kinetic' | 'audit' | 'evolution';

export interface FactoryTourHooks {
  setViewSilent: (view: VkgView) => void;
  setInsets: (insets: Partial<VkgInsets>) => void;
  flyTour: (step: VkgTourCameraStep | null) => void;
  getPhysicalOverviewPose: () => VkgCameraPose | undefined;
  selectAssetSilent: (assetId: string) => void;
  closeDetailCard: () => void;
  setDrawer: (open: boolean, tab?: DrawerTab) => void;
  setFlywheelBlocked: (blocked: boolean) => void;
  /** Real async backend hooks (strictly propagating AbortSignal) */
  demoReset: (targetVersion: string | undefined, signal: AbortSignal) => Promise<DemoResetResponse>;
  injectShock: (assetId: string, signal: AbortSignal) => Promise<Record<string, unknown>>;
  refreshOverview: (signal: AbortSignal) => Promise<OverviewResponse>;
  refreshAudit: (
    signal: AbortSignal,
  ) => Promise<{ operations: ProvOperation[]; chain: AuditChainStatus }>;
  runPresetQuery: (presetId: string, signal: AbortSignal) => Promise<VkgQueryResult | null>;
  injectAndDiscoverEsg: (signal: AbortSignal) => Promise<DiscoveryResult>;
  ensureV11Generated: (signal: AbortSignal) => Promise<void>;
  /** Unified single-flight-locked interactive actions (shared by CTA, right drawer & autoDemo) */
  executeRecklessStop: (signal: AbortSignal) => Promise<VkgTourStepRuntimePatch>;
  executeCompliantClosedLoop: (signal: AbortSignal) => Promise<VkgTourStepRuntimePatch>;
  executeRollbackLatest: (signal: AbortSignal) => Promise<VkgTourStepRuntimePatch>;
  executeValidateAndApplyV11: (signal: AbortSignal) => Promise<VkgTourStepRuntimePatch>;
}

/**
 * 4 Executive Presentation Tour Scenarios with spotlight guide bindings,
 * single-flight autoDemo actions, real async backend receipts & 5-ring Flywheel sync:
 *   1. `flywheel-closed-loop` (6 steps, default · 推荐)
 *   2. `dynamic-esg-hotplug`  (4 steps · 动态本体)
 *   3. `guardrail-safety`     (4 steps · 安全红线)
 *   4. `zero-etl-architecture`(5 steps · 商业价值)
 */
export function buildFactoryTourScenarios(hooks: FactoryTourHooks): VkgTourScenario[] {
  const cnc = ASSET_WORLD_POS['CNC-02'];
  const fullInsets: Partial<VkgInsets> = { left: 24, right: 24, top: 64, bottom: 24 };
  const drawerInsets: Partial<VkgInsets> = { left: 24, right: 410, top: 64, bottom: 24 };

  const runSenseAndShock = async (signal: AbortSignal): Promise<VkgTourStepRuntimePatch> => {
    hooks.setFlywheelBlocked(false);
    hooks.closeDetailCard();
    hooks.setInsets(fullInsets);
    hooks.setViewSilent('physical');
    hooks.selectAssetSilent('CNC-02');
    hooks.flyTour({
      focus: { x: cnc.x, y: 36, z: cnc.z, distance: 350, markerY: 78 },
      marker: 'CNC-02 主轴异常 · 唤醒 AI',
    });

    await hooks.demoReset('v1.0', signal);
    if (signal.aborted) return {};
    const shock = await hooks.injectShock('CNC-02', signal);
    if (signal.aborted) return {};
    const ov = await hooks.refreshOverview(signal);
    if (signal.aborted) return {};

    const rul = Number(shock.rul_hours ?? ov.kpis.min_rul_hours).toFixed(1);
    const vib = Number(shock.spindle_vib_rms_mms ?? 9.4).toFixed(1);
    const riskCount = ov.kpis.orders_at_risk_count;
    const riskOrder = ov.kpis.orders_at_risk_ids[0] ?? 'ORD-2026-8801';

    return {
      agentBanner: {
        status: 'triggered',
        text: `AI 运维助手已唤醒：监测到 CNC-02 主轴轴承急剧退化，加急订单 ${riskOrder} 交付告急`,
      },
      metrics: [
        { label: '预测剩余寿命', value: `${rul}h`, tone: 'danger' },
        { label: '主轴振动', value: `${vib} mm/s`, tone: 'danger' },
        { label: '受威胁交付单', value: `${riskCount} 单`, tone: 'warn' },
      ],
    };
  };

  const runCrossSystemReason = async (signal: AbortSignal): Promise<VkgTourStepRuntimePatch> => {
    hooks.setFlywheelBlocked(false);
    hooks.closeDetailCard();
    hooks.setInsets(fullInsets);
    hooks.setViewSilent('layers');
    hooks.flyTour({ layer: 'overview' });

    const res = await hooks.runPresetQuery('q1_closed_loop_risk', signal);
    if (signal.aborted) return {};

    const first = res?.rows?.[0];
    const orderId = first?.orderId ?? 'ORD-2026-8801';
    const availStock = first?.availStock ?? '4';
    const techName = first?.techName ?? '陈明远';
    const elapsed = res ? `${Math.round(res.elapsed_ms)}ms` : '< 50ms';

    return {
      agentBanner: {
        status: 'info',
        text: `数据不搬家，跨设备档案 / 遥测 / 订单 / 备件四套老系统 ${elapsed} 算清全盘影响`,
      },
      metrics: [
        { label: '跨 4 系统耗时', value: elapsed, tone: 'ok' },
        { label: '受影响大客户单', value: orderId, tone: 'danger' },
        { label: '在库匹配轴承', value: `${availStock} 套`, tone: 'ok' },
        { label: '在班持证技师', value: techName, tone: 'ok' },
      ],
    };
  };

  const prepareGuardStep = () => {
    hooks.setFlywheelBlocked(false);
    hooks.closeDetailCard();
    hooks.setDrawer(true, 'kinetic');
    hooks.setInsets(drawerInsets);
    hooks.setViewSilent('physical');
    hooks.selectAssetSilent('CNC-02');
    hooks.flyTour({
      focus: { x: cnc.x, y: 36, z: cnc.z, distance: 390, markerY: 78 },
      marker: 'CNC-02 高危预警 · 实测安全红线',
    });
  };

  const prepareCompliantActStep = () => {
    hooks.setFlywheelBlocked(false);
    hooks.closeDetailCard();
    hooks.setDrawer(true, 'kinetic');
    hooks.setInsets(drawerInsets);
    hooks.setViewSilent('physical');
    hooks.selectAssetSilent('CNC-02');
    // Frame both Line 1 CNC-02 and Line 2 WELD-01 so the teal reroute arc and green mitigation are simultaneously visible
    hooks.flyTour({
      focus: { x: -310, y: 36, z: -20, distance: 520, markerY: 82 },
      marker: '合规转产至 WELD-01 并维保 CNC-02',
    });
  };

  const prepareAuditUndoStep = async (signal: AbortSignal): Promise<VkgTourStepRuntimePatch> => {
    hooks.setFlywheelBlocked(false);
    hooks.closeDetailCard();
    hooks.setDrawer(true, 'audit');
    hooks.setInsets(drawerInsets);
    hooks.setViewSilent('physical');
    hooks.flyTour({
      layer: 'overview',
      overviewPose: hooks.getPhysicalOverviewPose(),
    });

    await hooks.refreshOverview(signal);
    if (signal.aborted) return {};
    const audit = await hooks.refreshAudit(signal).catch(() => null);
    if (signal.aborted) return {};

    const rollbackable = audit?.operations.find(
      (op) => !op.rolled_back && ROLLBACKABLE_OP_TYPES.has(op.op_type),
    );
    const count = audit?.chain?.checked_count ?? 0;
    return {
      agentBanner: {
        status: 'executed',
        text: rollbackable
          ? `最新操作 ${rollbackable.op_id} 已入防篡改审计链，可点击右侧或下方按钮一键无损撤回`
          : `审计链完整有效（共 ${count} 笔记录），可点击下方按钮核验或一键撤回`,
      },
      metrics: [
        { label: '审计链状态', value: audit?.chain?.valid === false ? '异常' : '完整有效', tone: 'ok' },
        { label: '防篡改记录', value: `${count} 笔`, tone: 'neutral' },
        {
          label: '待撤回目标',
          value: rollbackable ? rollbackable.target_entity : '无待撤回',
          tone: rollbackable ? 'warn' : 'ok',
        },
      ],
    };
  };

  return [
    // ── 剧本 1（默认首播 · 推荐）：数据飞轮与预测性维护闭环（6 步）──
    {
      id: 'flywheel-closed-loop',
      label: '闭环飞轮',
      tag: '推荐',
      summary: '数据飞轮与预测性维护完整 5 环闭环演示',
      steps: [
        {
          id: 'sense',
          badge: '1 · 感知触发',
          flywheelStage: 'sense',
          title: '主轴振动异常瞬间唤醒 AI Agent',
          text: '1 号产线五轴加工中心 CNC-02 突发主轴陶瓷轴承点蚀，振动飙升、预测剩余寿命跌破 24 小时红线——AI 无需人工巡检，秒级感知工况异常并自动进入决策流程。',
          duration: 8,
          loadingText: '正在复位演练基态并模拟 CNC-02 轴承突发退化…',
          enter: ({ signal }) => runSenseAndShock(signal),
        },
        {
          id: 'reason',
          badge: '2 · 语义认知',
          flywheelStage: 'reason',
          title: '数据不搬家，跨四系统 1 秒算清全盘影响',
          text: '切换为四层业务架构：无需把老系统搬进数据湖，AI 通过动态本体实时联查设备档案、遥测、MES 订单与 ERP 备件库，一秒锁定受威胁大客户订单、可用轴承与持证技师。',
          duration: 9,
          loadingText: '正在执行跨 4 系统实时虚拟联查…',
          enter: ({ signal }) => runCrossSystemReason(signal),
        },
        {
          id: 'guard',
          badge: '3 · 红线决策 · 实操',
          flywheelStage: 'guard',
          title: '安全红线拦截贸然停机，守住交付与资质底线',
          text: '如果 AI 贸然下令“直接停机换件”，会立刻撞上大客户 24 小时交期死线、误派无五轴资质人员或领用零库存备件——请点击聚光标注的违规停机测试按钮，实测安全红线当场拦下违规方案，原生产数据毫发无损。',
          duration: 0,
          targetSelector: '[data-tour-target="action-reckless-stop"]',
          targetHint: '点击试探贸然停机，实测 SHACL 安全红线 4 项硬拦截',
          ctaLabel: '试探违规直接停机（触发红线）',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4200,
          agentBanner: {
            status: 'info',
            text: '等待现场验证：点击右侧「② 试探违规直接停机」或下方按钮验证红线硬拦截',
          },
          metrics: [
            { label: '保大客户死线', value: '严禁撞单', tone: 'warn' },
            { label: '资质与备件', value: '无证/零库禁派', tone: 'danger' },
          ],
          enter: () => prepareGuardStep(),
          autoAction: ({ signal }) => hooks.executeRecklessStop(signal),
        },
        {
          id: 'act',
          badge: '4 · 受控执行 · 实操',
          flywheelStage: 'act',
          title: '合规转产保交付，再锁定轴承排维保',
          text: '点击聚光标注的「③ 一键合规处置」：系统自动先将急单 ORD-2026-8801 柔性转产至产线 2 认证备用机台 WELD-01，再指派持证技师陈明远锁定在库轴承排维保。即时观察 3D 跨线转产弧线显现、CNC-02 转绿进入受控维护态！',
          duration: 0,
          targetSelector: '[data-tour-target="action-compliant-closed-loop"]',
          targetHint: '一键执行合规转产 + 持证锁轴承排维保 CNC-02',
          ctaLabel: '一键合规转产 + 锁轴承排维保',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4500,
          agentBanner: {
            status: 'info',
            text: '等待现场批准：点击右侧「③ 一键合规处置」或下方按钮完成合规转产与排维保',
          },
          metrics: [
            { label: '转产承接', value: '产线2 WELD-01', tone: 'ok' },
            { label: '合规派工', value: '陈明远 + 轴承库存', tone: 'ok' },
          ],
          enter: () => prepareCompliantActStep(),
          autoAction: ({ signal }) => hooks.executeCompliantClosedLoop(signal),
        },
        {
          id: 'evolve',
          badge: '5 · 数据反哺 · 实操',
          flywheelStage: 'evolve',
          title: '全程留痕可一键撤回，处置经验反哺数据飞轮',
          text: '右侧已切至「操作追溯」：每一笔 AI 转产与维保排单都自带防篡改指纹与变更前后快照。点击聚光标注的「一键无损撤回」，实时观察系统按行版本校验无损恢复产线状态，并追加防篡改溯源记录反哺数据飞轮！',
          duration: 0,
          targetSelector: '[data-tour-target="action-rollback-latest"]',
          targetHint: '点击按行版本校验一键无损撤回最新 AI 处置',
          ctaLabel: '一键无损撤回最新操作',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4200,
          loadingText: '正在同步最新 PROV-O 防篡改操作记录…',
          enter: ({ signal }) => prepareAuditUndoStep(signal),
          autoAction: ({ signal }) => hooks.executeRollbackLatest(signal),
        },
        {
          id: 'summary',
          badge: '闭环达成',
          flywheelStage: 'evolve',
          title: '完整跑通 1 轮数据飞轮 · 随时切入 ESG 热接入',
          text: '恭喜！左下角数据飞轮已完成「感知触发 → 语义认知 → 红线决策 → 受控执行 → 数据反哺」完整闭环。您可以直接点击上方「动态接入」剧本查看新业务 10 秒热接入，或点「开始探索」自由演示。',
          duration: 0,
          agentBanner: {
            status: 'evolved',
            text: '预测性维护数据飞轮已闭环转动！上方可一键切换其余 3 套专题导览剧本',
          },
          metrics: [
            { label: '数据搬迁成本', value: '0 ETL', tone: 'ok' },
            { label: '红线兜底', value: '违规必拒', tone: 'ok' },
            { label: '业务可逆性', value: '一键撤回', tone: 'ok' },
          ],
          enter: () => {
            hooks.setFlywheelBlocked(false);
            hooks.closeDetailCard();
            hooks.setDrawer(false);
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({ layer: 'overview' });
          },
        },
      ],
    },

    // ── 剧本 2（动态本体）：新业务 10 秒热接入（产线碳足迹监测，4 步）──
    {
      id: 'dynamic-esg-hotplug',
      label: '动态接入',
      tag: '动态本体',
      summary: '新装 ESG 碳排电表 10 秒热接入，不改一行业务代码',
      steps: [
        {
          id: 'esg-sense',
          badge: '1 · ESG 新需求',
          flywheelStage: 'sense',
          title: '响应 ESG 审计：车间新装产线级能耗与碳排电表',
          text: '面对出口碳关税与 ESG 审计新要求，车间刚刚加装了 6 台装备级能耗与碳排电表。传统 MES/ERP 改造加字段、改接口、重跑数仓动辄耗时数周——动态本体只需 10 秒热接入。',
          duration: 7,
          agentBanner: {
            status: 'info',
            text: '新增需求：将全厂 6 台装备实时功耗与单位碳排并入 AI 监管闭环',
          },
          enter: () => {
            hooks.setFlywheelBlocked(false);
            hooks.closeDetailCard();
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('physical');
            hooks.flyTour({
              layer: 'overview',
              overviewPose: hooks.getPhysicalOverviewPose(),
            });
          },
        },
        {
          id: 'esg-reason',
          badge: '2 · 自动识别',
          flywheelStage: 'reason',
          title: 'AI 自动识别新能耗碳排表结构，零代码生成扩展包',
          text: '系统刚刚自动接入新表并扫描全部字段结构，无需人工手写对接代码，已自动生成可审阅的 v1.1 碳足迹语义扩展方案及 120kW 峰值功耗 / 0.85 单位碳排双红线。',
          duration: 8,
          loadingText: '正在接入产线能耗碳排新表并自动识别字段结构…',
          enter: async ({ signal }) => {
            hooks.setFlywheelBlocked(false);
            hooks.closeDetailCard();
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({
              layer: 'mapping',
              marker: '自动识别碳排电表 8 个新字段',
            });

            const disc = await hooks.injectAndDiscoverEsg(signal);
            if (signal.aborted) return {};
            await hooks.refreshOverview(signal);
            if (signal.aborted) return {};

            return {
              agentBanner: {
                status: 'triggered',
                text: `AI 已自动识别新表 ${disc.discovered_table}（${disc.discovered_columns.length} 列），v1.1 扩展包待批准上线`,
              },
              metrics: [
                { label: '自动识别字段', value: `${disc.discovered_columns.length} 列`, tone: 'ok' },
                { label: '覆盖产线装备', value: '6 台全覆盖', tone: 'ok' },
                { label: '原业务代码改动', value: '0 行', tone: 'ok' },
              ],
            };
          },
        },
        {
          id: 'esg-evolve',
          badge: '3 · 批准热切 · 实操',
          flywheelStage: 'evolve',
          title: '双道体检并一键热切 v1.1，原业务库全程不中断',
          text: '点击聚光标注的「一键热切上线 v1.1」：系统自动完成 Ontop + pySHACL 双门禁体检并热切换语义挂载。原业务库持续服务，完成后前排立即长出翠绿色碳排电表柱体、顶层新增碳足迹规则、3D 车间亮起产线能耗碳排光环！',
          duration: 0,
          targetSelector: '[data-tour-target="action-evo-apply-v11"]',
          targetHint: '点击完成双体检并一键热切上线 v1.1（原库零中断）',
          ctaLabel: '双体检并一键热切上线 v1.1',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4500,
          loadingText: '正在校验 v1.1 碳足迹扩展包就绪状态…',
          agentBanner: {
            status: 'info',
            text: '等待现场批准：点击右侧「一键热切上线 v1.1」或下方按钮热切上线（随时可无损切回 v1.0）',
          },
          enter: async ({ signal }) => {
            hooks.setFlywheelBlocked(false);
            hooks.closeDetailCard();
            hooks.setDrawer(true, 'evolution');
            hooks.setInsets(drawerInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({
              layer: 'data',
              marker: '批准热切 v1.1 · 见证翠绿新库柱与碳排光环',
            });
            await hooks.ensureV11Generated(signal);
          },
          autoAction: ({ signal }) => hooks.executeValidateAndApplyV11(signal),
        },
        {
          id: 'esg-act',
          badge: '4 · ESG 入闭环',
          flywheelStage: 'act',
          title: 'ESG 碳排护栏立刻并入智能制造 AI 闭环',
          text: '热切生效后无需重启生产系统，AI 立即就能将 6 台核心装备的实时功耗、班次峰值与单位产值碳排纳入全局联查与红线护栏，实现生产交付与双碳目标同步治理。',
          duration: 10,
          loadingText: '正在实时查询全厂 6 台装备碳足迹与功耗监控状态…',
          enter: async ({ signal }) => {
            hooks.setFlywheelBlocked(false);
            hooks.closeDetailCard();
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({ layer: 'overview' });

            const ov = await hooks.refreshOverview(signal);
            if (signal.aborted) return {};
            if (ov.semantic_version === 'v1.1') {
              const res = await hooks.runPresetQuery('q5_v11_carbon_footprint', signal);
              if (signal.aborted) return {};
              const top = res?.rows?.[0];
              const maxCarbon = top?.unitCarbonKg ?? '0.78';
              const topAsset = top?.assetId ?? 'FURN-01';
              return {
                agentBanner: {
                  status: 'evolved',
                  text: `v1.1 实时生效！已将全厂 ${res?.row_count ?? 6} 台装备碳足迹与功耗并入 AI 闭环`,
                },
                metrics: [
                  { label: '碳排监控覆盖', value: `${res?.row_count ?? 6} / 6 台`, tone: 'ok' },
                  { label: '最高单位碳排', value: `${topAsset} · ${maxCarbon}kg`, tone: 'warn' },
                  { label: '实时查询耗时', value: `${Math.round(res?.elapsed_ms ?? 35)}ms`, tone: 'ok' },
                ],
              };
            }
            return {
              agentBanner: {
                status: 'info',
                text: '当前仍处于 v1.0，可点「上一步」热切上线 v1.1 后立即体验全厂 6 台装备碳排实时查询',
              },
              metrics: [
                { label: '当前本体版本', value: ov.semantic_version, tone: 'warn' },
                { label: '待上线扩展', value: '碳足迹子模型 v1.1', tone: 'neutral' },
              ],
            };
          },
        },
      ],
    },

    // ── 剧本 3（安全兜底）：为什么敢让 AI 排产派工（红线专题，4 步）──
    {
      id: 'guardrail-safety',
      label: '安全兜底',
      tag: '安全红线',
      summary: '为什么敢让 AI 排产派工：事前红线拦截 + 事中锁行 + 事后一键撤回',
      steps: [
        {
          id: 'safe-block',
          badge: '1 · 违规必拒 · 实操',
          flywheelStage: 'guard',
          title: '实测：AI 贸然停机或无证派工，安全红线当场拦死',
          text: '工业现场最关注“AI 误操作导致产线事故”。本系统在每一次写操作前用确定性安全红线逐条硬核校验——点击聚光标注的「② 试探违规直接停机」，实测撞交期、无资质、零库存方案被当场回滚，生产库零写入。',
          duration: 0,
          targetSelector: '[data-tour-target="action-reckless-stop"]',
          targetHint: '点击实测高危违规停机，验证安全红线 4 项拦截',
          ctaLabel: '实测违规直接停机（触发红线）',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4200,
          loadingText: '正在复位演练基态并注入 CNC-02 突发退化工况…',
          agentBanner: {
            status: 'triggered',
            text: 'CNC-02 已进入高危预警：请点击右侧「② 试探违规直接停机」实测红线硬拦截',
          },
          enter: async ({ signal }) => {
            prepareGuardStep();
            await hooks.demoReset('v1.0', signal);
            if (signal.aborted) return {};
            await hooks.injectShock('CNC-02', signal);
            if (signal.aborted) return {};
            const ov = await hooks.refreshOverview(signal);
            if (signal.aborted) return {};
            return {
              metrics: [
                { label: 'CNC-02 剩余寿命', value: `${ov.kpis.min_rul_hours.toFixed(1)}h`, tone: 'danger' },
                { label: '受威胁订单', value: `${ov.kpis.orders_at_risk_count} 单`, tone: 'warn' },
              ],
            };
          },
          autoAction: ({ signal }) => hooks.executeRecklessStop(signal),
        },
        {
          id: 'safe-act',
          badge: '2 · 合规放行 · 实操',
          flywheelStage: 'act',
          title: '只有同时守住“保交期 + 有资质 + 有备件”才放行',
          text: '点击聚光标注的「③ 一键合规处置」：先把加急订单柔性转产至产线 2 认证备用机台 WELD-01，再指派持五轴资质的陈明远锁定在库轴承排维保——红线全绿后单事务原子生效，3D 车间瞬间转绿！',
          duration: 0,
          targetSelector: '[data-tour-target="action-compliant-closed-loop"]',
          targetHint: '点击执行合规转产 + 锁轴承排维保，观察红线绿灯放行',
          ctaLabel: '执行合规转产 + 维保放行',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4500,
          agentBanner: {
            status: 'info',
            text: '点击右侧「③ 一键合规处置」或下方按钮体验红线绿灯放行',
          },
          enter: () => prepareCompliantActStep(),
          autoAction: ({ signal }) => hooks.executeCompliantClosedLoop(signal),
        },
        {
          id: 'safe-undo',
          badge: '3 · 一键可逆 · 实操',
          flywheelStage: 'evolve',
          title: '每一笔 AI 操作皆可追责、皆可一键无损撤回',
          text: '右侧「操作追溯」以不可篡改链完整记录每一笔 AI 动作的执行人、时间、变更前后快照；点击聚光标注的「一键无损撤回」即可按行版本校验无损恢复原状，真正做到敢放权、兜得住底。',
          duration: 0,
          targetSelector: '[data-tour-target="action-rollback-latest"]',
          targetHint: '点击一键无损撤回，按行版本校验恢复产线原状',
          ctaLabel: '一键无损撤回最新操作',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4200,
          loadingText: '正在同步最新 PROV-O 审计链记录…',
          enter: ({ signal }) => prepareAuditUndoStep(signal),
          autoAction: ({ signal }) => hooks.executeRollbackLatest(signal),
        },
        {
          id: 'safe-summary',
          badge: '4 · 三重兜底',
          flywheelStage: 'evolve',
          title: '事前红线拦截 · 事中事务锁行 · 事后一键撤回',
          text: '正是这三重确定性工程护栏，让大模型与 AI Agent 不仅能“看报告”，更能安全走进智能制造核心生产排程与维保执行闭环。',
          duration: 8,
          agentBanner: {
            status: 'evolved',
            text: '安全红线专题演示完成：违规必拒 · 合规才行 · 全程可逆',
          },
          metrics: [
            { label: '事前拦截', value: '确定性规则硬校验', tone: 'ok' },
            { label: '事中保护', value: '单事务锁行防并发', tone: 'ok' },
            { label: '事后兜底', value: '不可篡改一键撤回', tone: 'ok' },
          ],
          enter: () => {
            hooks.setFlywheelBlocked(false);
            hooks.closeDetailCard();
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('physical');
            hooks.flyTour({
              layer: 'overview',
              overviewPose: hooks.getPhysicalOverviewPose(),
            });
          },
        },
      ],
    },

    // ── 剧本 4（商业价值）：零搬家全局指挥（四层直观解构，5 步）──
    {
      id: 'zero-etl-architecture',
      label: '全局指挥',
      tag: '商业价值',
      summary: '纯大白话逐层看懂“数据不搬家、业务一张图”如何降本增效',
      steps: [
        {
          id: 'arch-overview',
          badge: '总览',
          flywheelStage: 'sense',
          title: '不用推倒重建老系统，四层架构一秒打通全厂',
          text: '工厂里最难的不是没有数据，而是设备档案、传感遥测、MES 订单与 ERP 备件各自为政。下面自底向上 4 步拆解：为什么不用建昂贵的数据湖或图数据库，也能实现全厂全局指挥。',
          duration: 8,
          loadingText: '正在展开四层全景并演示实时跨库查询流…',
          enter: ({ signal }) => runCrossSystemReason(signal),
        },
        {
          id: 'arch-data',
          badge: '第 1 层 · 原库不动',
          flywheelStage: 'sense',
          title: '底层：原有车间与 ERP 数据留在原库、零搬迁',
          text: '前排四座库柱对应工厂现有四套核心业务系统。数据一字节不搬家、不建冗余副本，既省掉数百万数据搬迁与维护成本，又彻底消除“报表数据落后产线半天”的延迟顽疾。',
          duration: 9,
          agentBanner: {
            status: 'info',
            text: '零搬家 · 零冗余拷贝：直接基于现有业务库只读查询',
          },
          enter: () => {
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({
              layer: 'data',
              marker: '原有车间与 ERP 四套系统原库不动',
            });
          },
        },
        {
          id: 'arch-mapping',
          badge: '第 2 层 · 语义翻译',
          flywheelStage: 'reason',
          title: '中间层：工业语义翻译，屏蔽底层千差万别的表结构',
          text: '每道青色翻译门把不同厂家的设备表、订单表、库存表自动对齐到统一工业语义。以后底层系统换供应商或改表名，只需改这一层翻译规则，上层 AI 与看板一行代码不用动。',
          duration: 9,
          enter: () => {
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({
              layer: 'mapping',
              marker: '工业语义翻译 · 实时下推查询',
            });
          },
        },
        {
          id: 'arch-graph',
          badge: '第 3 层 · 业务一张图',
          flywheelStage: 'reason',
          title: '图谱层：一秒看清一台故障背后的全链条商业影响',
          text: '带白色外环的节点自动把散落四处的设备、大客户订单、稀缺备件与持证技师拼成同一张实时业务关系图——彩色数据流实时回流，管理层一眼看懂风险传导链条。',
          duration: 9,
          enter: () => {
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({
              layer: 'graph',
              marker: '设备、订单、备件、技师合成一张图',
            });
          },
        },
        {
          id: 'arch-ontology',
          badge: '第 4 层 · 规则大脑',
          flywheelStage: 'evolve',
          title: '顶层：把老厂长经验沉淀为可随时扩展的业务规则大脑',
          text: '顶层用统一业务语言固化设备关系、交付优先级与安全红线；遇到双碳审计、新产线扩建等新需求时分钟级热插拔扩展，成为企业越用越聪明、资产可复用的工业 AI 底座。',
          duration: 9,
          agentBanner: {
            status: 'evolved',
            text: '四层解构完成：老系统零改造、跨库秒级决策、新业务随时扩展',
          },
          enter: () => {
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({
              layer: 'ontology',
              marker: '业务规则大脑 · 随时按需扩展',
            });
          },
        },
      ],
    },
  ];
}
