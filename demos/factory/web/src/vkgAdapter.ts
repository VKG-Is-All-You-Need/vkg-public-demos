/**
 * Thin domain adapter bridging Smart Factory AAS/SOSA/Brick/MES/ERP live Ontop data
 * to the reusable 3D VKG 4-layer engine (`packages/vkg-3d-layers`).
 *
 * World scale is strictly aligned with the reference engineering coordinate system:
 *   halfW = 510, halfD = 370, LAYER = { mapping: 190, graph: 380, ontology: 570 },
 *   PILLAR_TOP = 40, PILLAR_Z_OFFSET = 70, ONTOLOGY_HALF = { w: 500, d: 210 }.
 */
import type { Locale } from 'vkg-i18n';
import { IS_STATIC_BROWSER_MODE, RUNTIME_MODE } from './api';
import { ROLLBACKABLE_OP_TYPES } from './engine/browserEngine';
import { formatQueryModeLabel, formatTechnicianName } from './i18n/domain';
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

function getFactorySources(locale: Locale): readonly VkgSourceSpec[] {
  const isEn = locale === 'en';
  return [
    {
      id: 'aas',
      catalog: 'aas',
      label: isEn ? 'BaSyx IEC 63278 AAS v3' : 'BaSyx IEC 63278 资产管理壳',
      color: '#49bbdd',
      enabled: true,
      tables: ['aas.asset_shells', 'aas.submodel_elements', 'aas.components_bom'],
    },
    {
      id: 'telemetry',
      catalog: 'telemetry',
      label: isEn ? 'Vibration / Temp / RUL' : '振动 / 温度 / RUL 遥测',
      color: '#f08a5d',
      enabled: true,
      tables: ['telemetry.asset_health_latest', 'telemetry.sensor_readings'],
    },
    {
      id: 'mes',
      catalog: 'mes',
      label: isEn ? 'MES Orders & Schedule' : '在制高优订单与排产',
      color: '#e6c07b',
      enabled: true,
      tables: ['mes.production_lines', 'mes.production_orders', 'mes.maintenance_windows'],
    },
    {
      id: 'erp',
      catalog: 'erp',
      label: isEn ? 'Spares & Technicians' : '备品备件与持证技师',
      color: '#a78bfa',
      enabled: true,
      tables: ['erp.spare_parts', 'erp.technicians'],
    },
  ];
}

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
  locale: Locale = 'zh',
): VkgLayerConfig {
  const isV11 = semanticVersion === 'v1.1';
  const isEn = locale === 'en';
  const baseSources = getFactorySources(locale);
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
    locale,
    layerLabels: isEn
      ? {
          ontology: {
            title: 'Ontology & Rules',
            note: isV11
              ? 'Equipment, Orders, Spares & v1.1 Carbon Rules'
              : 'Equipment, Orders, Spares & Safety Rules',
          },
          graph: {
            title: 'Virtual Knowledge Graph',
            note: 'On-Demand Cross-System Entity Fusion',
          },
          mapping: {
            title: 'R2RML Mapping',
            note: 'Translate Questions → Multi-Schema SQL',
          },
          data: {
            title: 'Shopfloor & ERP DBs · Zero ETL',
            note: isV11
              ? 'AAS · Telemetry · MES · ERP · Carbon Meters'
              : 'AAS · Telemetry · MES · ERP (Zero Copy)',
          },
        }
      : {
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
    sources: isV11 ? [...baseSources, V11_CARBON_SOURCE] : [...baseSources],
    classes: isV11
      ? [...BASE_CLASSES.map((c) => ({ ...c })), { ...V11_CARBON_CLASS }]
      : BASE_CLASSES.map((c) => ({ ...c })),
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
 * Map a real Ontop SPARQL query result into a `VkgQueryOverlay` driving the
 * native 4-phase animation, multi-source fusion halos, arched relations, and 240 flow particles.
 */
export function buildQueryOverlay(
  result: VkgQueryResult | null,
  assets: readonly FactoryAsset[],
  orders: readonly ProductionOrder[],
  parts: readonly SparePart[],
  semanticVersion: string,
  locale: Locale = 'zh',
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
        const stockCount =
          availStock !== null
            ? availStock
            : partMeta
              ? String(partMeta.stock_qty - partMeta.reserved_qty)
              : null;
        const stockText =
          stockCount !== null
            ? locale === 'en'
              ? ` (${stockCount} avail)`
              : ` (余${stockCount})`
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
        const formattedName = formatTechnicianName(techId ?? techName!, locale);
        const techLabel = techId && techName ? `${techId} ${formattedName}` : formattedName;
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
 * Build a `VkgSelectionChain` when the user clicks any 3D machine or the ERP AS/RS warehouse.
 */
export function buildSelectionChain(
  targetId: string | null,
  assets: readonly FactoryAsset[],
  orders: readonly ProductionOrder[],
  parts: readonly SparePart[],
  semanticVersion: string,
  livePos?: { x: number; z: number },
  locale: Locale = 'zh',
): VkgSelectionChain | null {
  if (!targetId) return null;

  const isV11 = semanticVersion === 'v1.1';

  if (targetId === WAREHOUSE_ASSET_ID) {
    const zeroCount = parts.filter((p) => p.stock_qty - p.reserved_qty <= 0).length;
    const skuCount = parts.length || 6;
    const label =
      locale === 'en'
        ? `ERP AS/RS Warehouse (${skuCount} SKUs${zeroCount > 0 ? ` · ${zeroCount} out of stock` : ''})`
        : `ERP 备件立库 AS/RS (${skuCount} SKU${zeroCount > 0 ? ` · ${zeroCount} 断供` : ''})`;
    return {
      assetId: WAREHOUSE_ASSET_ID,
      label,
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
  locale: Locale = 'zh',
): VkgInfoPopoverContent {
  const isV11 = semanticVersion === 'v1.1';
  const isEn = locale === 'en';
  const queryModeLabel = formatQueryModeLabel(RUNTIME_MODE, locale);

  if (target.type === 'source') {
    const sourceDetails: Record<string, VkgInfoPopoverContent> = isEn
      ? {
          aas: {
            kicker: 'PostgreSQL Schema · aas',
            title: 'BaSyx IEC 63278 Asset Administration Shell (AAS v3)',
            description:
              'Parsed from .aasx / .aas.json by Eclipse BaSyx Python SDK, hosting 6 assets’ Digital Nameplates, Technical Data, Maintenance Submodels, and critical BOM wear parts.',
            tags: ['aas.asset_shells', 'aas.submodel_elements', 'aas.components_bom'],
          },
          telemetry: {
            kicker: 'PostgreSQL Schema · telemetry',
            title: 'W3C SOSA Vibration / Temp / RUL Telemetry',
            description:
              'C-MAPSS / AI4I deterministic degradation time-series and latest health observations for spindle vibration RMS, stator temp, and predicted RUL.',
            tags: ['telemetry.asset_health_latest', 'telemetry.sensor_readings'],
          },
          mes: {
            kicker: 'PostgreSQL Schema · mes',
            title: 'MES Flexible Lines, Urgent Orders & Maint Windows',
            description:
              'Tracks dual-line routing topology, urgent customer delivery orders (such as ORD-2026-8801), and SHACL-approved preventive maintenance windows.',
            tags: ['mes.production_lines', 'mes.production_orders', 'mes.maintenance_windows'],
          },
          erp: {
            kicker: 'PostgreSQL Schema · erp',
            title: 'ERP AS/RS Spare Inventory & Certified Technicians',
            description:
              'Manages real-time available/reserved spare stock, lead times, and 5-axis CNC technician qualifications.',
            tags: ['erp.spare_parts', 'erp.technicians'],
          },
          aas_ext: {
            kicker: 'PostgreSQL Schema · aas_ext (Added in v1.1 Evolution)',
            title: 'ESG Energy & Carbon Footprint Extension Table',
            description:
              'Injected dynamically during v1.1 evolution and discovered via information_schema to expose live kW power, shift peaks, and carbon intensity.',
            tags: ['aas_ext.energy_carbon_meters', 'semantic/v1.1', 'ontop_ro'],
          },
        }
      : {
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
        description: isEn
          ? 'Read-only federated Ontop source database schema.'
          : 'Ontop 5.2.1 只读联邦映射数据源 Schema。',
        tags: [target.id],
      }
    );
  }

  if (target.type === 'layer') {
    const layerDetails: Record<string, VkgInfoPopoverContent> = isEn
      ? {
          ontology: {
            kicker: 'Layer 4 · Y = 570',
            title: 'Ontology Layer (IEC 63278 AAS / W3C SOSA / Brick)',
            description:
              'Declares the unified industrial TBox and rdfs:subClassOf hierarchy. SPARQL reasoning begins here, hiding underlying multi-schema table differences.',
            tags: isV11
              ? ['semantic/v1.1/ontology.ttl', 'OWL 2 QL', 'CarbonFootprintSubmodel']
              : ['semantic/v1.0/ontology.ttl', 'OWL 2 QL', 'IEC 63278 AAS'],
          },
          graph: {
            kicker: 'Layer 3 · Y = 380',
            title: 'Virtual Knowledge Graph Layer (VKG)',
            description:
              'Zero ETL materialization: at query time, the same machine IRI (e.g. factory/asset/CNC-02) fuses aas / telemetry / mes / erp into a multi-source entity with fusion halos.',
            tags: ['Zero ETL', 'Cross-Source IRI Fusion', 'On-Demand Virtual Graph'],
          },
          mapping: {
            kicker: 'Layer 2 · Y = 190',
            title: 'R2RML Mapping & Ontop Reformulation Layer',
            description: IS_STATIC_BROWSER_MODE
              ? 'Precompiled Ontop SQL + Live PGlite Multi-Schema Query: authentic Ontop cross-schema PostgreSQL SQL executes directly inside the browser.'
              : 'Ontop 5.2.1 rewrites SPARQL + ontology axioms via /ontop/reformulate into one optimized cross-schema PostgreSQL SQL query.',
            tags: IS_STATIC_BROWSER_MODE
              ? ['R2RML TriplesMap', 'Precompiled Ontop SQL', 'PGlite WASM']
              : ['R2RML TriplesMap', 'Ontop 5.2.1', '/ontop/reformulate'],
          },
          data: {
            kicker: 'Layer 1 · Y = 0',
            title: 'Source Schemas & Physical Smart Shopfloor',
            description: IS_STATIC_BROWSER_MODE
              ? 'In-browser PGlite WASM PostgreSQL hosts 4+1 isolated schemas (aas / telemetry / mes / erp + aas_ext) anchored 1:1 to the 3D dual-line shopfloor.'
              : 'Single PostgreSQL 16 instance hosts 4+1 isolated schemas (aas / telemetry / mes / erp + aas_ext) anchored 1:1 to the 3D dual-line shopfloor.',
            tags: IS_STATIC_BROWSER_MODE
              ? ['PGlite WASM', queryModeLabel]
              : ['PostgreSQL 16', 'Federated Virtual Query', 'Read-only ontop_ro'],
          },
        }
      : {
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
              ? ['PGlite WASM', queryModeLabel]
              : ['PostgreSQL 16', '跨 Schema 虚拟查询', '只读账号 ontop_ro'],
          },
        };
    return layerDetails[target.id];
  }

  // Ontology class click
  const classDetails: Record<string, VkgInfoPopoverContent> = isEn
    ? {
        AssetAdministrationShell: {
          kicker: 'OWL Superclass · IEC 63278',
          title: ':AssetAdministrationShell',
          description:
            'Top-level Industry 4.0 AAS concept (mapped to brick:Equipment), serving as the unified digital twin anchor across all shopfloor machines.',
          tags: ['aas:AssetAdministrationShell', 'rdfs:subClassOf brick:Equipment'],
        },
        Submodel: {
          kicker: 'OWL Superclass · IEC 63278',
          title: ':Submodel',
          description:
            'Base class for standardized AAS submodels covering live SOSA telemetry observations and the hot-plugged v1.1 ESG CarbonFootprintSubmodel.',
          tags: ['aas:SubmodelElement', 'sosa:Observation'],
        },
        FactoryResource: {
          kicker: 'OWL Superclass · MES / ERP',
          title: ':FactoryResource',
          description:
            'Base class for factory scheduling and maintenance resources unifying MES customer orders, ERP spare inventory, and certified technicians.',
          tags: ['fact:ProductionOrder', 'fact:SparePart', 'fact:Technician'],
        },
        ProductionMachine: {
          kicker: 'OWL Subclass · aas.asset_shells',
          title: ':ProductionMachine',
          description:
            'The 6 core shopfloor machining & logistics units across Lines 1 & 2 (CNC-02, PRESS-01, TURB-01, WELD-01, FURN-01, AGV-01).',
          tags: ['#AssetShellMap', 'aas.asset_shells'],
        },
        TelemetrySensor: {
          kicker: 'OWL Subclass · W3C SOSA',
          title: ':TelemetrySensor',
          description:
            'Real-time health & degradation observations (sosa:Observation) supplying spindle vibration RMS, stator temp, and predicted RUL.',
          tags: ['#TelemetryLatestMap', 'telemetry.asset_health_latest'],
        },
        ProductionOrder: {
          kicker: 'OWL Subclass · MES',
          title: ':ProductionOrder',
          description:
            'Active customer delivery orders (due hours, contract value, priority) guarded in real time by SHACL deadline-conflict constraints.',
          tags: ['#ProductionOrderMap', 'mes.production_orders'],
        },
        SparePart: {
          kicker: 'OWL Subclass · ERP',
          title: ':SparePart',
          description:
            'AS/RS warehouse spare SKUs linked to critical BOM wear components and live available stock checks.',
          tags: ['#SparePartMap', 'erp.spare_parts'],
        },
        CertifiedTechnician: {
          kicker: 'OWL Subclass · ERP',
          title: ':CertifiedTechnician',
          description:
            'On-shift maintenance engineers holding equipment-type certifications enforced by SHACL guardrails.',
          tags: ['#TechnicianMap', 'erp.technicians'],
        },
        CarbonFootprintSubmodel: {
          kicker: 'OWL Subclass · Added in v1.1 Evolution',
          title: ':CarbonFootprintSubmodel',
          description:
            'Follows IDTA 02023 Carbon Footprint submodel specification; mapped live from aas_ext.energy_carbon_meters once v1.1 is active.',
          tags: ['#CarbonFootprintMap', 'aas_ext.energy_carbon_meters', 'IDTA Carbon'],
        },
      }
    : {
        AssetAdministrationShell: {
          kicker: 'OWL 父类 · IEC 63278',
          title: ':AssetAdministrationShell',
          description:
            '工业 4.0 资产管理壳顶层概念（映射 brick:Equipment），作为全车间装备数字孪生的统一语义锚点。',
          tags: ['aas:AssetAdministrationShell', 'rdfs:subClassOf brick:Equipment'],
        },
        Submodel: {
          kicker: 'OWL 父类 · IEC 63278',
          title: ':Submodel',
          description:
            'AAS 标准子模型基类，涵盖运行遥测观测（SOSA）与 v1.1 动态挂载的 ESG 碳足迹子模型。',
          tags: ['aas:SubmodelElement', 'sosa:Observation'],
        },
        FactoryResource: {
          kicker: 'OWL 父类 · MES / ERP',
          title: ':FactoryResource',
          description:
            '工厂排产与运维资源基类，统一抽象 MES 客户订单、ERP 备件库存与持证维修技师。',
          tags: ['fact:ProductionOrder', 'fact:SparePart', 'fact:Technician'],
        },
        ProductionMachine: {
          kicker: 'OWL 子类 · aas.asset_shells',
          title: ':ProductionMachine',
          description:
            '车间双产线 6 台核心加工与物流装备（CNC-02 / PRESS-01 / TURB-01 / WELD-01 / FURN-01 / AGV-01）。',
          tags: ['#AssetShellMap', 'aas.asset_shells'],
        },
        TelemetrySensor: {
          kicker: 'OWL 子类 · W3C SOSA',
          title: ':TelemetrySensor',
          description:
            '实时健康与退化观测（sosa:Observation），提供主轴振动 RMS、定子温度与预测 RUL。',
          tags: ['#TelemetryLatestMap', 'telemetry.asset_health_latest'],
        },
        ProductionOrder: {
          kicker: 'OWL 子类 · MES',
          title: ':ProductionOrder',
          description:
            '在制客户交付订单（含交期、合同额与优先级），与 SHACL 交期冲突护栏实时联动。',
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
          description:
            '遵循 IDTA 02023 碳足迹子模型规范，在线演化至 v1.1 后由 aas_ext.energy_carbon_meters 实时映射。',
          tags: ['#CarbonFootprintMap', 'aas_ext.energy_carbon_meters', 'IDTA Carbon'],
        },
      };

  return (
    classDetails[target.id] ?? {
      kicker: isEn ? 'OWL Class' : 'OWL 本体类',
      title: target.name,
      description: isEn
        ? 'Smart Factory VKG ontology concept node.'
        : 'Smart Factory VKG 本体概念节点。',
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

const TOUR_MARKERS: Readonly<Record<string, { zh: string; en: string }>> = {
  sense: {
    zh: 'CNC-02 主轴异常 · 唤醒 AI',
    en: 'CNC-02 Spindle Anomaly · AI Alert',
  },
  guard: {
    zh: 'CNC-02 高危预警 · 实测安全红线',
    en: 'CNC-02 Critical · Test SHACL Guard',
  },
  act: {
    zh: '合规转产至 WELD-01 并维保 CNC-02',
    en: 'Reroute to WELD-01 & Maint CNC-02',
  },
  'esg-reason': {
    zh: '自动识别碳排电表 8 个新字段',
    en: 'Introspected 8 Carbon Meter Columns',
  },
  'esg-evolve': {
    zh: '批准热切 v1.1 · 见证翠绿新库柱与碳排光环',
    en: 'Approve v1.1 Switch · Green Pillar & Halos',
  },
  'safe-block': {
    zh: 'CNC-02 高危预警 · 实测安全红线',
    en: 'CNC-02 Critical · Test SHACL Guard',
  },
  'safe-act': {
    zh: '合规转产至 WELD-01 并维保 CNC-02',
    en: 'Reroute to WELD-01 & Maint CNC-02',
  },
  'arch-data': {
    zh: '原有车间与 ERP 四套系统原库不动',
    en: 'Source Shopfloor & ERP DBs · Zero Copy',
  },
  'arch-mapping': {
    zh: '工业语义翻译 · 实时下推查询',
    en: 'R2RML Mapping · Live SQL Pushdown',
  },
  'arch-graph': {
    zh: '设备、订单、备件、技师合成一张图',
    en: 'Assets, Orders, Spares & Techs Fused',
  },
  'arch-ontology': {
    zh: '业务规则大脑 · 随时按需扩展',
    en: 'Ontology Rules Brain · Hot-Extensible',
  },
};

export function getFactoryTourCameraMarker(
  _scenarioId: string | null,
  stepId: string | null,
  locale: Locale,
): string | null {
  if (!stepId) return null;
  const entry = TOUR_MARKERS[stepId];
  return entry ? entry[locale] : null;
}

/**
 * 4 Executive Presentation Tour Scenarios with spotlight guide bindings,
 * single-flight autoDemo actions, real async backend receipts & 5-ring Flywheel sync:
 *   1. `flywheel-closed-loop` (6 steps, default)
 *   2. `dynamic-esg-hotplug`  (4 steps)
 *   3. `guardrail-safety`     (4 steps)
 *   4. `zero-etl-architecture`(5 steps)
 */
export function buildFactoryTourScenarios(
  hooks: FactoryTourHooks,
  locale: Locale = 'zh',
): VkgTourScenario[] {
  const isEn = locale === 'en';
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
      marker: getFactoryTourCameraMarker('flywheel-closed-loop', 'sense', locale) ?? undefined,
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

    const project = (loc: Locale) => ({
      agentBanner: {
        status: 'triggered' as const,
        text:
          loc === 'en'
            ? `AI Agent Awakened: CNC-02 spindle bearing degraded rapidly; urgent order ${riskOrder} at risk`
            : `AI 运维助手已唤醒：监测到 CNC-02 主轴轴承急剧退化，加急订单 ${riskOrder} 交付告急`,
      },
      metrics: [
        {
          label: loc === 'en' ? 'Predicted RUL' : '预测剩余寿命',
          value: `${rul}h`,
          tone: 'danger' as const,
        },
        {
          label: loc === 'en' ? 'Spindle Vib' : '主轴振动',
          value: `${vib} mm/s`,
          tone: 'danger' as const,
        },
        {
          label: loc === 'en' ? 'Orders at Risk' : '受威胁交付单',
          value: loc === 'en' ? `${riskCount}` : `${riskCount} 单`,
          tone: 'warn' as const,
        },
      ],
    });
    return { ...project(locale), projectForLocale: project };
  };

  const runCrossSystemReason = async (
    signal: AbortSignal,
    scenarioId: string,
    stepId: string,
  ): Promise<VkgTourStepRuntimePatch> => {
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
    const rawTechName = first?.techName ?? '陈明远';
    const elapsed = res ? `${Math.round(res.elapsed_ms)}ms` : '< 50ms';
    void scenarioId;
    void stepId;

    const project = (loc: Locale) => ({
      agentBanner: {
        status: 'info' as const,
        text:
          loc === 'en'
            ? `Zero Data Movement: federated query across AAS, Telemetry, MES, and ERP resolved impact in ${elapsed}`
            : `数据不搬家，跨设备档案 / 遥测 / 订单 / 备件四套老系统 ${elapsed} 算清全盘影响`,
      },
      metrics: [
        {
          label: loc === 'en' ? '4-DB Latency' : '跨 4 系统耗时',
          value: elapsed,
          tone: 'ok' as const,
        },
        {
          label: loc === 'en' ? 'Threatened Order' : '受影响大客户单',
          value: orderId,
          tone: 'danger' as const,
        },
        {
          label: loc === 'en' ? 'Available Bearings' : '在库匹配轴承',
          value: loc === 'en' ? `${availStock} sets` : `${availStock} 套`,
          tone: 'ok' as const,
        },
        {
          label: loc === 'en' ? 'Certified Tech' : '在班持证技师',
          value: formatTechnicianName(rawTechName, loc),
          tone: 'ok' as const,
        },
      ],
    });
    return { ...project(locale), projectForLocale: project };
  };

  const prepareGuardStep = (scenarioId: string, stepId: string) => {
    hooks.setFlywheelBlocked(false);
    hooks.closeDetailCard();
    hooks.setDrawer(true, 'kinetic');
    hooks.setInsets(drawerInsets);
    hooks.setViewSilent('physical');
    hooks.selectAssetSilent('CNC-02');
    hooks.flyTour({
      focus: { x: cnc.x, y: 36, z: cnc.z, distance: 390, markerY: 78 },
      marker: getFactoryTourCameraMarker(scenarioId, stepId, locale) ?? undefined,
    });
  };

  const prepareCompliantActStep = (scenarioId: string, stepId: string) => {
    hooks.setFlywheelBlocked(false);
    hooks.closeDetailCard();
    hooks.setDrawer(true, 'kinetic');
    hooks.setInsets(drawerInsets);
    hooks.setViewSilent('physical');
    hooks.selectAssetSilent('CNC-02');
    hooks.flyTour({
      focus: { x: -310, y: 36, z: -20, distance: 520, markerY: 82 },
      marker: getFactoryTourCameraMarker(scenarioId, stepId, locale) ?? undefined,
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
    const chainValid = audit?.chain?.valid !== false;

    const project = (loc: Locale) => ({
      agentBanner: {
        status: 'executed' as const,
        text:
          loc === 'en'
            ? rollbackable
              ? `Operation ${rollbackable.op_id} is sealed in the PROV-O chain; click Rollback on the right or below to restore losslessly`
              : `PROV-O audit chain verified (${count} entries); click below to inspect or roll back`
            : rollbackable
              ? `最新操作 ${rollbackable.op_id} 已入防篡改审计链，可点击右侧或下方按钮一键无损撤回`
              : `审计链完整有效（共 ${count} 笔记录），可点击下方按钮核验或一键撤回`,
      },
      metrics: [
        {
          label: loc === 'en' ? 'Chain Status' : '审计链状态',
          value: chainValid
            ? loc === 'en'
              ? 'Valid'
              : '完整有效'
            : loc === 'en'
              ? 'Broken'
              : '异常',
          tone: 'ok' as const,
        },
        {
          label: loc === 'en' ? 'Sealed Records' : '防篡改记录',
          value: loc === 'en' ? `${count}` : `${count} 笔`,
          tone: 'neutral' as const,
        },
        {
          label: loc === 'en' ? 'Rollback Target' : '待撤回目标',
          value: rollbackable
            ? rollbackable.target_entity
            : loc === 'en'
              ? 'None'
              : '无待撤回',
          tone: (rollbackable ? 'warn' : 'ok') as 'warn' | 'ok',
        },
      ],
    });
    return { ...project(locale), projectForLocale: project };
  };

  return [
    // ── Scenario 1 (Default): Closed-Loop Predictive Maintenance Flywheel (6 steps) ──
    {
      id: 'flywheel-closed-loop',
      label: isEn ? 'Closed Loop' : '闭环飞轮',
      tag: isEn ? 'Featured' : '推荐',
      summary: isEn
        ? 'Full 5-stage Data Flywheel & predictive maintenance closed-loop demo'
        : '数据飞轮与预测性维护完整 5 环闭环演示',
      steps: [
        {
          id: 'sense',
          badge: isEn ? '1 · Sense' : '1 · 感知触发',
          flywheelStage: 'sense',
          title: isEn
            ? 'Spindle Vibration Anomaly Wakes the AI Agent'
            : '主轴振动异常瞬间唤醒 AI Agent',
          text: isEn
            ? 'Line 1 5-axis CNC-02 suffers sudden ceramic spindle bearing pitting: vibration spikes and predicted RUL drops below the 24h redline, waking the AI decision loop automatically.'
            : '1 号产线五轴加工中心 CNC-02 突发主轴陶瓷轴承点蚀，振动飙升、预测剩余寿命跌破 24 小时红线——AI 无需人工巡检，秒级感知工况异常并自动进入决策流程。',
          duration: 8,
          loadingText: isEn
            ? 'Resetting demo baseline and injecting CNC-02 bearing shock...'
            : '正在复位演练基态并模拟 CNC-02 轴承突发退化…',
          enter: ({ signal }) => runSenseAndShock(signal),
        },
        {
          id: 'reason',
          badge: isEn ? '2 · Reason' : '2 · 语义认知',
          flywheelStage: 'reason',
          title: isEn
            ? 'Zero ETL: Federated Impact Analysis Across 4 Systems in <1s'
            : '数据不搬家，跨四系统 1 秒算清全盘影响',
          text: isEn
            ? 'Switching to the 4-layer VKG view: without copying legacy tables into a data lake, AI queries AAS shells, SOSA telemetry, MES orders, and ERP spares live to locate the affected order, bearing stock, and certified tech.'
            : '切换为四层业务架构：无需把老系统搬进数据湖，AI 通过动态本体实时联查设备档案、遥测、MES 订单与 ERP 备件库，一秒锁定受威胁大客户订单、可用轴承与持证技师。',
          duration: 9,
          loadingText: isEn
            ? 'Executing live federated VKG query across 4 schemas...'
            : '正在执行跨 4 系统实时虚拟联查…',
          enter: ({ signal }) => runCrossSystemReason(signal, 'flywheel-closed-loop', 'reason'),
        },
        {
          id: 'guard',
          badge: isEn ? '3 · Guard · Action' : '3 · 红线决策 · 实操',
          flywheelStage: 'guard',
          title: isEn
            ? 'SHACL Guardrails Block Reckless Stop Before Any DB Write'
            : '安全红线拦截贸然停机，守住交付与资质底线',
          text: isEn
            ? 'A naive direct stop on CNC-02 collides with an urgent 24h customer order, an uncertified technician, and a zero-stock seal kit. Click the highlighted probe button to watch W3C SHACL block all 4 violations with zero DB mutation.'
            : '如果 AI 贸然下令“直接停机换件”，会立刻撞上大客户 24 小时交期死线、误派无五轴资质人员或领用零库存备件——请点击聚光标注的违规停机测试按钮，实测安全红线当场拦下违规方案，原生产数据毫发无损。',
          duration: 0,
          targetSelector: '[data-tour-target="action-reckless-stop"]',
          targetHint: isEn
            ? 'Click to probe reckless stop and verify 4 SHACL guardrail violations'
            : '点击试探贸然停机，实测 SHACL 安全红线 4 项硬拦截',
          ctaLabel: isEn
            ? 'Probe Reckless Direct Stop (Trigger SHACL)'
            : '试探违规直接停机（触发红线）',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4200,
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Awaiting verification: click "2. Probe Reckless Direct Stop" or the CTA below'
              : '等待现场验证：点击右侧「② 试探违规直接停机」或下方按钮验证红线硬拦截',
          },
          metrics: [
            {
              label: isEn ? 'Order Deadline' : '保大客户死线',
              value: isEn ? 'No Collisions' : '严禁撞单',
              tone: 'warn',
            },
            {
              label: isEn ? 'Cert & Stock' : '资质与备件',
              value: isEn ? 'Hard Enforced' : '无证/零库禁派',
              tone: 'danger',
            },
          ],
          enter: () => prepareGuardStep('flywheel-closed-loop', 'guard'),
          autoAction: ({ signal }) => hooks.executeRecklessStop(signal),
        },
        {
          id: 'act',
          badge: isEn ? '4 · Act · Action' : '4 · 受控执行 · 实操',
          flywheelStage: 'act',
          title: isEn
            ? 'Reroute Urgent Order Safely, Then Lock Bearings & Schedule Maintenance'
            : '合规转产保交付，再锁定轴承排维保',
          text: isEn
            ? 'Click "3. Safe Loop": the system first reroutes urgent order ORD-2026-8801 to certified Line 2 backup WELD-01, then assigns certified tech Mingyuan Chen with in-stock bearings to CNC-02. Watch the 3D reroute arc appear!'
            : '点击聚光标注的「③ 一键合规处置」：系统自动先将急单 ORD-2026-8801 柔性转产至产线 2 认证备用机台 WELD-01，再指派持证技师陈明远锁定在库轴承排维保。即时观察 3D 跨线转产弧线显现、CNC-02 转绿进入受控维护态！',
          duration: 0,
          targetSelector: '[data-tour-target="action-compliant-closed-loop"]',
          targetHint: isEn
            ? 'Run compliant order reroute + certified bearing lock & CNC-02 maintenance'
            : '一键执行合规转产 + 持证锁轴承排维保 CNC-02',
          ctaLabel: isEn
            ? 'Safe Reroute + Lock Bearing & Maint'
            : '一键合规转产 + 锁轴承排维保',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4500,
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Awaiting approval: click "3. Safe Loop" or the CTA below to commit'
              : '等待现场批准：点击右侧「③ 一键合规处置」或下方按钮完成合规转产与排维保',
          },
          metrics: [
            {
              label: isEn ? 'Reroute Target' : '转产承接',
              value: isEn ? 'Line 2 WELD-01' : '产线2 WELD-01',
              tone: 'ok',
            },
            {
              label: isEn ? 'Compliant Crew' : '合规派工',
              value: isEn
                ? `${formatTechnicianName('TECH-01', 'en')} + Stock`
                : '陈明远 + 轴承库存',
              tone: 'ok',
            },
          ],
          enter: () => prepareCompliantActStep('flywheel-closed-loop', 'act'),
          autoAction: ({ signal }) => hooks.executeCompliantClosedLoop(signal),
        },
        {
          id: 'evolve',
          badge: isEn ? '5 · Evolve · Action' : '5 · 数据反哺 · 实操',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Tamper-Evident PROV-O Lineage & Lossless One-Click Rollback'
            : '全程留痕可一键撤回，处置经验反哺数据飞轮',
          text: isEn
            ? 'The "Audit Trail" tab seals every AI action with SHA-256 hashes and before/after snapshots. Click Rollback to restore the line via optimistic row-version checks and record a new lineage link.'
            : '右侧已切至「操作追溯」：每一笔 AI 转产与维保排单都自带防篡改指纹与变更前后快照。点击聚光标注的「一键无损撤回」，实时观察系统按行版本校验无损恢复产线状态，并追加防篡改溯源记录反哺数据飞轮！',
          duration: 0,
          targetSelector: '[data-tour-target="action-rollback-latest"]',
          targetHint: isEn
            ? 'Click to verify row versions and losslessly roll back the latest AI action'
            : '点击按行版本校验一键无损撤回最新 AI 处置',
          ctaLabel: isEn ? 'Lossless Rollback Latest Op' : '一键无损撤回最新操作',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4200,
          loadingText: isEn
            ? 'Syncing latest tamper-evident PROV-O audit chain...'
            : '正在同步最新 PROV-O 防篡改操作记录…',
          enter: ({ signal }) => prepareAuditUndoStep(signal),
          autoAction: ({ signal }) => hooks.executeRollbackLatest(signal),
        },
        {
          id: 'summary',
          badge: isEn ? 'Loop Complete' : '闭环达成',
          flywheelStage: 'evolve',
          title: isEn
            ? '1st Data Flywheel Loop Complete · Try ESG Hot-Plug Next'
            : '完整跑通 1 轮数据飞轮 · 随时切入 ESG 热接入',
          text: isEn
            ? 'The bottom-left Data Flywheel completed Sense → Reason → Guard → Act → Evolve. Switch to the "Hot Evolution" scenario above for live ESG onboarding or click Finish to explore freely.'
            : '恭喜！左下角数据飞轮已完成「感知触发 → 语义认知 → 红线决策 → 受控执行 → 数据反哺」完整闭环。您可以直接点击上方「动态接入」剧本查看新业务 10 秒热接入，或点「开始探索」自由演示。',
          duration: 0,
          agentBanner: {
            status: 'evolved',
            text: isEn
              ? 'Predictive maintenance flywheel loop completed! Pick another tour scenario above anytime.'
              : '预测性维护数据飞轮已闭环转动！上方可一键切换其余 3 套专题导览剧本',
          },
          metrics: [
            { label: isEn ? 'ETL Migration' : '数据搬迁成本', value: '0 ETL', tone: 'ok' },
            {
              label: isEn ? 'Guardrail' : '红线兜底',
              value: isEn ? 'Reject Bad Ops' : '违规必拒',
              tone: 'ok',
            },
            {
              label: isEn ? 'Reversibility' : '业务可逆性',
              value: isEn ? '1-Click Undo' : '一键撤回',
              tone: 'ok',
            },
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

    // ── Scenario 2 (Dynamic Ontology): 10-Second Live ESG Carbon Extension (4 steps) ──
    {
      id: 'dynamic-esg-hotplug',
      label: isEn ? 'Hot Evolution' : '动态接入',
      tag: isEn ? 'Dynamic Ontology' : '动态本体',
      summary: isEn
        ? 'Onboard new ESG carbon meters live with zero application code edits'
        : '新装 ESG 碳排电表 10 秒热接入，不改一行业务代码',
      steps: [
        {
          id: 'esg-sense',
          badge: isEn ? '1 · ESG Requirement' : '1 · ESG 新需求',
          flywheelStage: 'sense',
          title: isEn
            ? 'New ESG Audit Requirement: Shopfloor Energy & Carbon Meters'
            : '响应 ESG 审计：车间新装产线级能耗与碳排电表',
          text: isEn
            ? 'Export carbon tariffs and ESG audits require live kW and unit carbon intensity for all 6 machines. Instead of weeks of MES/ERP schema rewrites and ETL rebuilds, dynamic ontology onboards it live.'
            : '面对出口碳关税与 ESG 审计新要求，车间刚刚加装了 6 台装备级能耗与碳排电表。传统 MES/ERP 改造加字段、改接口、重跑数仓动辄耗时数周——动态本体只需 10 秒热接入。',
          duration: 7,
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'New Requirement: bring live kW & unit carbon metrics for 6 machines into AI governance'
              : '新增需求：将全厂 6 台装备实时功耗与单位碳排并入 AI 监管闭环',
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
          badge: isEn ? '2 · Auto-Discovery' : '2 · 自动识别',
          flywheelStage: 'reason',
          title: isEn
            ? 'Schema Introspection & Zero-Code v1.1 Extension Drafting'
            : 'AI 自动识别新能耗碳排表结构，零代码生成扩展包',
          text: isEn
            ? 'The engine injects the extension table and inspects information_schema columns automatically, drafting a reviewable v1.1 CarbonFootprint extension with 120kW peak & 0.85 carbon SHACL caps.'
            : '系统刚刚自动接入新表并扫描全部字段结构，无需人工手写对接代码，已自动生成可审阅的 v1.1 碳足迹语义扩展方案及 120kW 峰值功耗 / 0.85 单位碳排双红线。',
          duration: 8,
          loadingText: isEn
            ? 'Injecting carbon meter table and introspecting schema columns...'
            : '正在接入产线能耗碳排新表并自动识别字段结构…',
          enter: async ({ signal }) => {
            hooks.setFlywheelBlocked(false);
            hooks.closeDetailCard();
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({
              layer: 'mapping',
              marker:
                getFactoryTourCameraMarker('dynamic-esg-hotplug', 'esg-reason', locale) ??
                undefined,
            });

            const disc = await hooks.injectAndDiscoverEsg(signal);
            if (signal.aborted) return {};
            await hooks.refreshOverview(signal);
            if (signal.aborted) return {};

            const colCount = disc.discovered_columns.length;
            const tableName = disc.discovered_table;
            const project = (loc: Locale) => ({
              agentBanner: {
                status: 'triggered' as const,
                text:
                  loc === 'en'
                    ? `Introspected ${tableName} (${colCount} columns); v1.1 extension bundle ready for approval`
                    : `AI 已自动识别新表 ${tableName}（${colCount} 列），v1.1 扩展包待批准上线`,
              },
              metrics: [
                {
                  label: loc === 'en' ? 'Discovered Cols' : '自动识别字段',
                  value: loc === 'en' ? `${colCount} cols` : `${colCount} 列`,
                  tone: 'ok' as const,
                },
                {
                  label: loc === 'en' ? 'Machine Coverage' : '覆盖产线装备',
                  value: loc === 'en' ? '6 / 6 Assets' : '6 台全覆盖',
                  tone: 'ok' as const,
                },
                {
                  label: loc === 'en' ? 'App Code Edits' : '原业务代码改动',
                  value: loc === 'en' ? '0 lines' : '0 行',
                  tone: 'ok' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
        {
          id: 'esg-evolve',
          badge: isEn ? '3 · Hot-Switch · Action' : '3 · 批准热切 · 实操',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Run Dual Gate Checks & Hot-Switch v1.1 with Zero Downtime'
            : '双道体检并一键热切 v1.1，原业务库全程不中断',
          text: isEn
            ? 'Click "Hot-Switch v1.1": Ontop + SHACL dual gate checks run automatically and hot-mount v1.1 while operational DBs stay online. Watch the green ESG pillar, new ontology class, and shopfloor carbon halos light up!'
            : '点击聚光标注的「一键热切上线 v1.1」：系统自动完成 Ontop + pySHACL 双门禁体检并热切换语义挂载。原业务库持续服务，完成后前排立即长出翠绿色碳排电表柱体、顶层新增碳足迹规则、3D 车间亮起产线能耗碳排光环！',
          duration: 0,
          targetSelector: '[data-tour-target="action-evo-apply-v11"]',
          targetHint: isEn
            ? 'Click to run dual gates and hot-switch v1.1 (zero DB downtime)'
            : '点击完成双体检并一键热切上线 v1.1（原库零中断）',
          ctaLabel: isEn ? 'Validate & Hot-Switch v1.1' : '双体检并一键热切上线 v1.1',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4500,
          loadingText: isEn
            ? 'Checking readiness of v1.1 CarbonFootprint bundle...'
            : '正在校验 v1.1 碳足迹扩展包就绪状态…',
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Awaiting approval: click "Hot-Switch v1.1" on the right or below (losslessly reversible)'
              : '等待现场批准：点击右侧「一键热切上线 v1.1」或下方按钮热切上线（随时可无损切回 v1.0）',
          },
          enter: async ({ signal }) => {
            hooks.setFlywheelBlocked(false);
            hooks.closeDetailCard();
            hooks.setDrawer(true, 'evolution');
            hooks.setInsets(drawerInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({
              layer: 'data',
              marker:
                getFactoryTourCameraMarker('dynamic-esg-hotplug', 'esg-evolve', locale) ??
                undefined,
            });
            await hooks.ensureV11Generated(signal);
          },
          autoAction: ({ signal }) => hooks.executeValidateAndApplyV11(signal),
        },
        {
          id: 'esg-act',
          badge: isEn ? '4 · ESG in Loop' : '4 · ESG 入闭环',
          flywheelStage: 'act',
          title: isEn
            ? 'ESG Carbon Guardrails Active Across All 6 Machines Immediately'
            : 'ESG 碳排护栏立刻并入智能制造 AI 闭环',
          text: isEn
            ? 'With zero service restart, AI immediately queries live power, shift peaks, and unit carbon intensity across all 6 core machines alongside production and reliability governance.'
            : '热切生效后无需重启生产系统，AI 立即就能将 6 台核心装备的实时功耗、班次峰值与单位产值碳排纳入全局联查与红线护栏，实现生产交付与双碳目标同步治理。',
          duration: 10,
          loadingText: isEn
            ? 'Querying live ESG carbon footprint & power metrics across 6 machines...'
            : '正在实时查询全厂 6 台装备碳足迹与功耗监控状态…',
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
              const rowCount = res?.row_count ?? 6;
              const elapsedMs = Math.round(res?.elapsed_ms ?? 35);

              const project = (loc: Locale) => ({
                agentBanner: {
                  status: 'evolved' as const,
                  text:
                    loc === 'en'
                      ? `v1.1 Live! All ${rowCount} machines’ carbon footprint & power metrics are now inside the AI loop`
                      : `v1.1 实时生效！已将全厂 ${rowCount} 台装备碳足迹与功耗并入 AI 闭环`,
                },
                metrics: [
                  {
                    label: loc === 'en' ? 'ESG Coverage' : '碳排监控覆盖',
                    value: loc === 'en' ? `${rowCount} / 6 Assets` : `${rowCount} / 6 台`,
                    tone: 'ok' as const,
                  },
                  {
                    label: loc === 'en' ? 'Peak Unit Carbon' : '最高单位碳排',
                    value: `${topAsset} · ${maxCarbon}kg`,
                    tone: 'warn' as const,
                  },
                  {
                    label: loc === 'en' ? 'Query Latency' : '实时查询耗时',
                    value: `${elapsedMs}ms`,
                    tone: 'ok' as const,
                  },
                ],
              });
              return { ...project(locale), projectForLocale: project };
            }

            const project = (loc: Locale) => ({
              agentBanner: {
                status: 'info' as const,
                text:
                  loc === 'en'
                    ? 'Still on v1.0; go back one step and hot-switch to v1.1 to run live 6-asset carbon queries'
                    : '当前仍处于 v1.0，可点「上一步」热切上线 v1.1 后立即体验全厂 6 台装备碳排实时查询',
              },
              metrics: [
                {
                  label: loc === 'en' ? 'Active Ontology' : '当前本体版本',
                  value: ov.semantic_version,
                  tone: 'warn' as const,
                },
                {
                  label: loc === 'en' ? 'Pending Extension' : '待上线扩展',
                  value: loc === 'en' ? 'CarbonFootprint v1.1' : '碳足迹子模型 v1.1',
                  tone: 'neutral' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
        },
      ],
    },

    // ── Scenario 3 (Safety Guardrails): Pre-Commit SHACL + Row Lock + Undo (4 steps) ──
    {
      id: 'guardrail-safety',
      label: isEn ? 'Safety Guard' : '安全兜底',
      tag: isEn ? 'SHACL Guard' : '安全红线',
      summary: isEn
        ? 'Why AI can safely schedule & dispatch: pre-check SHACL + row lock + 1-click undo'
        : '为什么敢让 AI 排产派工：事前红线拦截 + 事中锁行 + 事后一键撤回',
      steps: [
        {
          id: 'safe-block',
          badge: isEn ? '1 · Reject Violations · Action' : '1 · 违规必拒 · 实操',
          flywheelStage: 'guard',
          title: isEn
            ? 'Live Test: Unsafe Stop or Uncertified Dispatch Is Blocked on the Spot'
            : '实测：AI 贸然停机或无证派工，安全红线当场拦死',
          text: isEn
            ? 'Before every write commits, deterministic W3C SHACL rules verify deadlines, certifications, and spare stock inside the same transaction. Click the highlighted button to watch all 4 violations roll back cleanly.'
            : '工业现场最关注“AI 误操作导致产线事故”。本系统在每一次写操作前用确定性安全红线逐条硬核校验——点击聚光标注的「② 试探违规直接停机」，实测撞交期、无资质、零库存方案被当场回滚，生产库零写入。',
          duration: 0,
          targetSelector: '[data-tour-target="action-reckless-stop"]',
          targetHint: isEn
            ? 'Click to test reckless direct stop & verify 4 SHACL guardrail blocks'
            : '点击实测高危违规停机，验证安全红线 4 项拦截',
          ctaLabel: isEn
            ? 'Test Reckless Direct Stop (Trigger SHACL)'
            : '实测违规直接停机（触发红线）',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4200,
          loadingText: isEn
            ? 'Resetting baseline and injecting CNC-02 degradation shock...'
            : '正在复位演练基态并注入 CNC-02 突发退化工况…',
          agentBanner: {
            status: 'triggered',
            text: isEn
              ? 'CNC-02 is CRITICAL: click "2. Probe Reckless Direct Stop" on the right to verify hard blocking'
              : 'CNC-02 已进入高危预警：请点击右侧「② 试探违规直接停机」实测红线硬拦截',
          },
          enter: async ({ signal }) => {
            prepareGuardStep('guardrail-safety', 'safe-block');
            await hooks.demoReset('v1.0', signal);
            if (signal.aborted) return {};
            await hooks.injectShock('CNC-02', signal);
            if (signal.aborted) return {};
            const ov = await hooks.refreshOverview(signal);
            if (signal.aborted) return {};
            const minRul = ov.kpis.min_rul_hours.toFixed(1);
            const atRisk = ov.kpis.orders_at_risk_count;

            const project = (loc: Locale) => ({
              metrics: [
                {
                  label: loc === 'en' ? 'CNC-02 RUL' : 'CNC-02 剩余寿命',
                  value: `${minRul}h`,
                  tone: 'danger' as const,
                },
                {
                  label: loc === 'en' ? 'Orders at Risk' : '受威胁订单',
                  value: loc === 'en' ? `${atRisk}` : `${atRisk} 单`,
                  tone: 'warn' as const,
                },
              ],
            });
            return { ...project(locale), projectForLocale: project };
          },
          autoAction: ({ signal }) => hooks.executeRecklessStop(signal),
        },
        {
          id: 'safe-act',
          badge: isEn ? '2 · Compliant Pass · Action' : '2 · 合规放行 · 实操',
          flywheelStage: 'act',
          title: isEn
            ? 'Committed Only When Deadline + Certification + Stock All Pass'
            : '只有同时守住“保交期 + 有资质 + 有备件”才放行',
          text: isEn
            ? 'Click "3. Safe Loop": urgent order ORD-2026-8801 moves to certified backup WELD-01 on Line 2, then 5-axis certified tech Mingyuan Chen reserves the in-stock bearing for CNC-02 in a green 3D state transition.'
            : '点击聚光标注的「③ 一键合规处置」：先把加急订单柔性转产至产线 2 认证备用机台 WELD-01，再指派持五轴资质的陈明远锁定在库轴承排维保——红线全绿后单事务原子生效，3D 车间瞬间转绿！',
          duration: 0,
          targetSelector: '[data-tour-target="action-compliant-closed-loop"]',
          targetHint: isEn
            ? 'Run compliant reroute + bearing reservation & watch SHACL green pass'
            : '点击执行合规转产 + 锁轴承排维保，观察红线绿灯放行',
          ctaLabel: isEn
            ? 'Execute Safe Reroute + Maintenance'
            : '执行合规转产 + 维保放行',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4500,
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Click "3. Safe Loop" on the right or the CTA below to verify green SHACL pass'
              : '点击右侧「③ 一键合规处置」或下方按钮体验红线绿灯放行',
          },
          enter: () => prepareCompliantActStep('guardrail-safety', 'safe-act'),
          autoAction: ({ signal }) => hooks.executeCompliantClosedLoop(signal),
        },
        {
          id: 'safe-undo',
          badge: isEn ? '3 · Reversible · Action' : '3 · 一键可逆 · 实操',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Every AI Write Is Auditable & Losslessly Reversible'
            : '每一笔 AI 操作皆可追责、皆可一键无损撤回',
          text: isEn
            ? 'The "Audit Trail" logs every AI action with actor, timestamp, and immutable before/after snapshots. Click Rollback to restore the exact prior state verified by row_version.'
            : '右侧「操作追溯」以不可篡改链完整记录每一笔 AI 动作的执行人、时间、变更前后快照；点击聚光标注的「一键无损撤回」即可按行版本校验无损恢复原状，真正做到敢放权、兜得住底。',
          duration: 0,
          targetSelector: '[data-tour-target="action-rollback-latest"]',
          targetHint: isEn
            ? 'Click Rollback to restore production state via row_version check'
            : '点击一键无损撤回，按行版本校验恢复产线原状',
          ctaLabel: isEn ? 'Lossless Rollback Latest Op' : '一键无损撤回最新操作',
          autoActionDelayMs: 1600,
          postActionHoldMs: 4200,
          loadingText: isEn
            ? 'Syncing latest PROV-O audit chain...'
            : '正在同步最新 PROV-O 审计链记录…',
          enter: ({ signal }) => prepareAuditUndoStep(signal),
          autoAction: ({ signal }) => hooks.executeRollbackLatest(signal),
        },
        {
          id: 'safe-summary',
          badge: isEn ? '4 · Triple Safeguard' : '4 · 三重兜底',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Pre-Write SHACL · In-TX Row Locks · Post-Write 1-Click Undo'
            : '事前红线拦截 · 事中事务锁行 · 事后一键撤回',
          text: isEn
            ? 'These three deterministic engineering guardrails allow AI Agents to step safely from read-only dashboards into core industrial scheduling and maintenance write-backs.'
            : '正是这三重确定性工程护栏，让大模型与 AI Agent 不仅能“看报告”，更能安全走进智能制造核心生产排程与维保执行闭环。',
          duration: 8,
          agentBanner: {
            status: 'evolved',
            text: isEn
              ? 'Safety Guardrail scenario complete: Reject bad ops · Commit safe ops · Always reversible'
              : '安全红线专题演示完成：违规必拒 · 合规才行 · 全程可逆',
          },
          metrics: [
            {
              label: isEn ? 'Pre-Commit' : '事前拦截',
              value: isEn ? 'Deterministic SHACL' : '确定性规则硬校验',
              tone: 'ok',
            },
            {
              label: isEn ? 'In-Flight' : '事中保护',
              value: isEn ? 'FOR UPDATE Locks' : '单事务锁行防并发',
              tone: 'ok',
            },
            {
              label: isEn ? 'Post-Write' : '事后兜底',
              value: isEn ? 'PROV-O 1-Click Undo' : '不可篡改一键撤回',
              tone: 'ok',
            },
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

    // ── Scenario 4 (Business Value): Zero-ETL 4-Layer Architecture (5 steps) ──
    {
      id: 'zero-etl-architecture',
      label: isEn ? 'Global View' : '全局指挥',
      tag: isEn ? 'Business Value' : '商业价值',
      summary: isEn
        ? 'See how "Zero ETL + Unified Virtual Graph" connects plant silos in 4 layers'
        : '纯大白话逐层看懂“数据不搬家、业务一张图”如何降本增效',
      steps: [
        {
          id: 'arch-overview',
          badge: isEn ? 'Overview' : '总览',
          flywheelStage: 'sense',
          title: isEn
            ? 'Connect Legacy Plant Silos in 4 Layers Without Rebuilding Anything'
            : '不用推倒重建老系统，四层架构一秒打通全厂',
          text: isEn
            ? 'Factories rarely lack data — it lives siloed across AAS asset files, telemetry, MES orders, and ERP spares. Here are 4 layers explaining global plant command with zero data lakes.'
            : '工厂里最难的不是没有数据，而是设备档案、传感遥测、MES 订单与 ERP 备件各自为政。下面自底向上 4 步拆解：为什么不用建昂贵的数据湖或图数据库，也能实现全厂全局指挥。',
          duration: 8,
          loadingText: isEn
            ? 'Opening 4-layer architecture & running live cross-schema query...'
            : '正在展开四层全景并演示实时跨库查询流…',
          enter: ({ signal }) => runCrossSystemReason(signal, 'zero-etl-architecture', 'arch-overview'),
        },
        {
          id: 'arch-data',
          badge: isEn ? 'Layer 1 · Zero Copy' : '第 1 层 · 原库不动',
          flywheelStage: 'sense',
          title: isEn
            ? 'Bottom Layer: Shopfloor & ERP Data Stays in Place (Zero ETL)'
            : '底层：原有车间与 ERP 数据留在原库、零搬迁',
          text: isEn
            ? 'The front pillars represent existing factory databases. Zero bytes are copied to redundant ETL pipelines — cutting integration cost while eliminating stale reports.'
            : '前排四座库柱对应工厂现有四套核心业务系统。数据一字节不搬家、不建冗余副本，既省掉数百万数据搬迁与维护成本，又彻底消除“报表数据落后产线半天”的延迟顽疾。',
          duration: 9,
          agentBanner: {
            status: 'info',
            text: isEn
              ? 'Zero ETL · Zero Duplicate Storage: read-only federated queries on existing DBs'
              : '零搬家 · 零冗余拷贝：直接基于现有业务库只读查询',
          },
          enter: () => {
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({
              layer: 'data',
              marker:
                getFactoryTourCameraMarker('zero-etl-architecture', 'arch-data', locale) ??
                undefined,
            });
          },
        },
        {
          id: 'arch-mapping',
          badge: isEn ? 'Layer 2 · Mapping' : '第 2 层 · 语义翻译',
          flywheelStage: 'reason',
          title: isEn
            ? 'Middle Layer: R2RML Mapping Abstracts Vendor Schema Differences'
            : '中间层：工业语义翻译，屏蔽底层千差万别的表结构',
          text: isEn
            ? 'Cyan mapping gates align heterogeneous equipment, order, and spare tables into one industrial vocabulary. If a vendor DB changes schema later, only this mapping layer adjusts.'
            : '每道青色翻译门把不同厂家的设备表、订单表、库存表自动对齐到统一工业语义。以后底层系统换供应商或改表名，只需改这一层翻译规则，上层 AI 与看板一行代码不用动。',
          duration: 9,
          enter: () => {
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({
              layer: 'mapping',
              marker:
                getFactoryTourCameraMarker('zero-etl-architecture', 'arch-mapping', locale) ??
                undefined,
            });
          },
        },
        {
          id: 'arch-graph',
          badge: isEn ? 'Layer 3 · Virtual KG' : '第 3 层 · 业务一张图',
          flywheelStage: 'reason',
          title: isEn
            ? 'Graph Layer: Trace Full Business Impact Behind One Machine Fault'
            : '图谱层：一秒看清一台故障背后的全链条商业影响',
          text: isEn
            ? 'Nodes with white fusion halos dynamically join equipment, urgent customer orders, scarce spares, and certified technicians into one live graph — exposing cascading business risk instantly.'
            : '带白色外环的节点自动把散落四处的设备、大客户订单、稀缺备件与持证技师拼成同一张实时业务关系图——彩色数据流实时回流，管理层一眼看懂风险传导链条。',
          duration: 9,
          enter: () => {
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({
              layer: 'graph',
              marker:
                getFactoryTourCameraMarker('zero-etl-architecture', 'arch-graph', locale) ??
                undefined,
            });
          },
        },
        {
          id: 'arch-ontology',
          badge: isEn ? 'Layer 4 · Rule Brain' : '第 4 层 · 规则大脑',
          flywheelStage: 'evolve',
          title: isEn
            ? 'Top Layer: Codify Domain Expertise as a Hot-Extensible Rule Brain'
            : '顶层：把老厂长经验沉淀为可随时扩展的业务规则大脑',
          text: isEn
            ? 'The ontology layer encodes equipment relations, delivery priorities, and safety guardrails in open standards — ready to hot-plug ESG carbon or new lines in minutes.'
            : '顶层用统一业务语言固化设备关系、交付优先级与安全红线；遇到双碳审计、新产线扩建等新需求时分钟级热插拔扩展，成为企业越用越聪明、资产可复用的工业 AI 底座。',
          duration: 9,
          agentBanner: {
            status: 'evolved',
            text: isEn
              ? '4-Layer Architecture Complete: Zero legacy rewrites · Instant federated decisions · Hot-extensible'
              : '四层解构完成：老系统零改造、跨库秒级决策、新业务随时扩展',
          },
          enter: () => {
            hooks.setInsets(fullInsets);
            hooks.setViewSilent('layers');
            hooks.flyTour({
              layer: 'ontology',
              marker:
                getFactoryTourCameraMarker('zero-etl-architecture', 'arch-ontology', locale) ??
                undefined,
            });
          },
        },
      ],
    },
  ];
}
