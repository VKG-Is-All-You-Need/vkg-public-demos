/**
 * IEC 63278 AAS v3 JSON parser & deterministic C-MAPSS / AI4I degradation simulator.
 *
 * Parses the real repository `.aas.json` files (exported by Eclipse BaSyx SDK
 * under `demos/factory/db/aas_samples/`) into PostgreSQL `aas.asset_shells` and
 * `aas.submodel_elements` rows, and generates deterministic 48-step equipment
 * degradation curves anchored to each shell's real `OperationalData` submodel.
 */

import { RAW_AAS_JSON_SAMPLES } from './rawAssets';

export interface ProductionLineSeed {
  line_id: string;
  line_name: string;
  zone_code: string;
  backup_line_id: string;
  target_oee_pct: number;
}

export interface AssetDegradationSpec {
  asset_id: string;
  critical_part_sku: string;
  component_id: string;
  component_name: string;
  component_criticality: string;
  install_hours: number;
  rated_life_hours: number;
  base_vib: number;
  base_temp: number;
  base_load: number;
  initial_rul: number;
  wear_rate: number;
  /** Latest-step load% matching backend/aas_seed.py SIMULATION_SEED=202604 */
  baseline_latest_load: number;
}

export interface SparePartSeed {
  part_sku: string;
  part_name: string;
  compatible_asset_type: string;
  warehouse_bin: string;
  stock_qty: number;
  reserved_qty: number;
  unit_cost_usd: number;
  lead_time_days: number;
}

export interface TechnicianSeed {
  technician_id: string;
  full_name: string;
  certification_code: string;
  certified_asset_types: string;
  shift_status: string;
  available: boolean;
}

export interface ProductionOrderSeed {
  order_id: string;
  customer_name: string;
  product_sku: string;
  assigned_asset_id: string;
  line_id: string;
  priority: string;
  due_in_hours: number;
  order_value_kusd: number;
  status: string;
}

export interface EnergyCarbonMeterSeed {
  meter_id: string;
  asset_id: string;
  meter_zone: string;
  live_power_kw: number;
  shift_peak_power_kw: number;
  carbon_factor_kg_per_kwh: number;
  unit_carbon_kg_co2e: number;
}

export interface ParsedAasSubmodelElement {
  element_id: string;
  asset_id: string;
  submodel_id_short: string;
  submodel_semantic_id: string;
  id_short: string;
  value_type: string;
  element_value: string;
  unit: string;
  description: string;
}

export interface OperationalAnchor {
  health_index: number;
  rul_hours: number;
  spindle_vib_rms_mms: number;
  stator_temp_c: number;
}

export interface ParsedAasAsset {
  asset_id: string;
  aas_id: string;
  id_short: string;
  global_asset_id: string;
  asset_name: string;
  asset_type: string;
  line_id: string;
  station_code: string;
  manufacturer: string;
  serial_number: string;
  rated_power_kw: number;
  commissioned_year: number;
  backup_capable: boolean;
  aas_file_name: string;
  elements: ParsedAasSubmodelElement[];
  operational: OperationalAnchor;
}

export interface SimulatedReadingRow {
  asset_id: string;
  recorded_at: string;
  step_index: number;
  spindle_vib_rms_mms: number;
  stator_temp_c: number;
  load_pct: number;
  health_index: number;
  rul_hours: number;
  anomaly_flag: boolean;
}

export const SIMULATION_SEED = 202604;

export const PRODUCTION_LINES: readonly ProductionLineSeed[] = [
  {
    line_id: 'L1',
    line_name: '产线 1 · 精密五轴与高速成型线',
    zone_code: 'ZONE-A',
    backup_line_id: 'L2',
    target_oee_pct: 90.0,
  },
  {
    line_id: 'L2',
    line_name: '产线 2 · 柔性焊铣热处理与物流线',
    zone_code: 'ZONE-B',
    backup_line_id: 'L1',
    target_oee_pct: 88.0,
  },
];

export const ASSET_DEGRADATION_SPECS: readonly AssetDegradationSpec[] = [
  {
    asset_id: 'CNC-02',
    critical_part_sku: 'BRG-7014C-P4',
    component_id: 'CMP-CNC02-SPINDLE-BRG',
    component_name: '电主轴陶瓷角接触轴承组',
    component_criticality: 'CRITICAL',
    install_hours: 3760.0,
    rated_life_hours: 4000.0,
    base_vib: 2.4,
    base_temp: 58.0,
    base_load: 79.0,
    initial_rul: 72.0,
    wear_rate: 0.022,
    baseline_latest_load: 76.7,
  },
  {
    asset_id: 'PRESS-01',
    critical_part_sku: 'SEAL-VITON-90',
    component_id: 'CMP-PRESS01-HYD-SEAL',
    component_name: '主液压缸氟橡胶密封组件',
    component_criticality: 'HIGH',
    install_hours: 3420.0,
    rated_life_hours: 3800.0,
    base_vib: 2.1,
    base_temp: 54.5,
    base_load: 72.0,
    initial_rul: 112.0,
    wear_rate: 0.015,
    baseline_latest_load: 68.8,
  },
  {
    asset_id: 'TURB-01',
    critical_part_sku: 'IMP-TI-320',
    component_id: 'CMP-TURB01-IMP-SEAL',
    component_name: '二级钛合金叶轮迷宫密封环',
    component_criticality: 'CRITICAL',
    install_hours: 2150.0,
    rated_life_hours: 5000.0,
    base_vib: 1.6,
    base_temp: 61.0,
    base_load: 68.0,
    initial_rul: 168.0,
    wear_rate: 0.01,
    baseline_latest_load: 63.8,
  },
  {
    asset_id: 'WELD-01',
    critical_part_sku: 'NOZ-LASER-4K',
    component_id: 'CMP-WELD01-NOZZLE',
    component_name: '同轴激光加工光学保护喷嘴',
    component_criticality: 'MEDIUM',
    install_hours: 920.0,
    rated_life_hours: 3600.0,
    base_vib: 1.1,
    base_temp: 44.0,
    base_load: 55.0,
    initial_rul: 286.0,
    wear_rate: 0.006,
    baseline_latest_load: 52.7,
  },
  {
    asset_id: 'FURN-01',
    critical_part_sku: 'HTR-MOLY-12',
    component_id: 'CMP-FURN01-HEATER',
    component_name: '真空腔钼带辐射加热模块',
    component_criticality: 'HIGH',
    install_hours: 4180.0,
    rated_life_hours: 4600.0,
    base_vib: 0.9,
    base_temp: 74.0,
    base_load: 81.0,
    initial_rul: 134.0,
    wear_rate: 0.012,
    baseline_latest_load: 77.8,
  },
  {
    asset_id: 'AGV-01',
    critical_part_sku: 'BAT-LFP-48V',
    component_id: 'CMP-AGV01-BATTERY',
    component_name: '48V 磷酸铁锂快换动力电池模组',
    component_criticality: 'MEDIUM',
    install_hours: 780.0,
    rated_life_hours: 4500.0,
    base_vib: 0.7,
    base_temp: 36.5,
    base_load: 48.0,
    initial_rul: 320.0,
    wear_rate: 0.005,
    baseline_latest_load: 46.1,
  },
];

export const SPARE_PARTS: readonly SparePartSeed[] = [
  {
    part_sku: 'BRG-7014C-P4',
    part_name: 'P4级陶瓷角接触主轴轴承 7014C',
    compatible_asset_type: 'cnc_5axis',
    warehouse_bin: 'BIN-A01',
    stock_qty: 4,
    reserved_qty: 0,
    unit_cost_usd: 1850.0,
    lead_time_days: 5,
  },
  {
    part_sku: 'SEAL-VITON-90',
    part_name: '高压伺服液压主密封套件 VITON-90',
    compatible_asset_type: 'stamping_press',
    warehouse_bin: 'BIN-B04',
    stock_qty: 0,
    reserved_qty: 0,
    unit_cost_usd: 920.0,
    lead_time_days: 14,
  },
  {
    part_sku: 'IMP-TI-320',
    part_name: '离心涡轮钛合金迷宫密封环 TI-320',
    compatible_asset_type: 'compressor_turbine',
    warehouse_bin: 'BIN-A08',
    stock_qty: 2,
    reserved_qty: 0,
    unit_cost_usd: 3400.0,
    lead_time_days: 12,
  },
  {
    part_sku: 'NOZ-LASER-4K',
    part_name: '4kW 同轴光纤激光精密喷嘴',
    compatible_asset_type: 'welding_robot',
    warehouse_bin: 'BIN-C02',
    stock_qty: 6,
    reserved_qty: 0,
    unit_cost_usd: 410.0,
    lead_time_days: 3,
  },
  {
    part_sku: 'HTR-MOLY-12',
    part_name: '真空热处理炉钼带加热元件 M12',
    compatible_asset_type: 'heat_furnace',
    warehouse_bin: 'BIN-D01',
    stock_qty: 0,
    reserved_qty: 0,
    unit_cost_usd: 2650.0,
    lead_time_days: 21,
  },
  {
    part_sku: 'BAT-LFP-48V',
    part_name: 'AGV 48V 磷酸铁锂快换模组',
    compatible_asset_type: 'agv_feeder',
    warehouse_bin: 'BIN-C09',
    stock_qty: 3,
    reserved_qty: 0,
    unit_cost_usd: 1480.0,
    lead_time_days: 7,
  },
];

export const TECHNICIANS: readonly TechnicianSeed[] = [
  {
    technician_id: 'TECH-01',
    full_name: '陈明远',
    certification_code: 'CERT-CNC5X-SR',
    certified_asset_types: 'cnc_5axis,compressor_turbine,stamping_press',
    shift_status: 'ON_SHIFT',
    available: true,
  },
  {
    technician_id: 'TECH-02',
    full_name: '林思涵',
    certification_code: 'CERT-CNC5X-HYB',
    certified_asset_types: 'cnc_5axis,welding_robot',
    shift_status: 'ON_SHIFT',
    available: true,
  },
  {
    technician_id: 'TECH-03',
    full_name: '赵志强',
    certification_code: 'CERT-THERM-LOG',
    certified_asset_types: 'heat_furnace,agv_feeder',
    shift_status: 'ON_SHIFT',
    available: true,
  },
  {
    technician_id: 'TECH-04',
    full_name: '周雅琪',
    certification_code: 'CERT-PRESS-TRB',
    certified_asset_types: 'stamping_press,compressor_turbine',
    shift_status: 'OFF_SHIFT',
    available: false,
  },
];

export const PRODUCTION_ORDERS: readonly ProductionOrderSeed[] = [
  {
    order_id: 'ORD-2026-8801',
    customer_name: '航天精工集团',
    product_sku: 'AERO-BLISK-TI64',
    assigned_asset_id: 'CNC-02',
    line_id: 'L1',
    priority: 'URGENT',
    due_in_hours: 24.0,
    order_value_kusd: 420.0,
    status: 'IN_PROGRESS',
  },
  {
    order_id: 'ORD-2026-8802',
    customer_name: '华星新能源科技',
    product_sku: 'EV-CELL-CASE-AL',
    assigned_asset_id: 'PRESS-01',
    line_id: 'L1',
    priority: 'HIGH',
    due_in_hours: 48.0,
    order_value_kusd: 185.0,
    status: 'IN_PROGRESS',
  },
  {
    order_id: 'ORD-2026-8803',
    customer_name: '中联重科液压',
    product_sku: 'VALVE-BODY-316L',
    assigned_asset_id: 'WELD-01',
    line_id: 'L2',
    priority: 'NORMAL',
    due_in_hours: 96.0,
    order_value_kusd: 110.0,
    status: 'SCHEDULED',
  },
  {
    order_id: 'ORD-2026-8804',
    customer_name: '东方航发叶片厂',
    product_sku: 'BLADE-VAC-HT09',
    assigned_asset_id: 'FURN-01',
    line_id: 'L2',
    priority: 'HIGH',
    due_in_hours: 60.0,
    order_value_kusd: 260.0,
    status: 'IN_PROGRESS',
  },
  {
    order_id: 'ORD-2026-8805',
    customer_name: '柔性产线自动物料配送',
    product_sku: 'KIT-PALLET-L1L2',
    assigned_asset_id: 'AGV-01',
    line_id: 'L2',
    priority: 'NORMAL',
    due_in_hours: 72.0,
    order_value_kusd: 45.0,
    status: 'IN_PROGRESS',
  },
  {
    order_id: 'ORD-2026-8806',
    customer_name: '精密车间压缩空气保供',
    product_sku: 'AIR-BASELOAD-8B',
    assigned_asset_id: 'TURB-01',
    line_id: 'L1',
    priority: 'HIGH',
    due_in_hours: 36.0,
    order_value_kusd: 150.0,
    status: 'IN_PROGRESS',
  },
];

export const ENERGY_CARBON_SEED_ROWS: readonly EnergyCarbonMeterSeed[] = [
  {
    meter_id: 'ECM-CNC02',
    asset_id: 'CNC-02',
    meter_zone: 'L1-POWER-FEED-A',
    live_power_kw: 41.8,
    shift_peak_power_kw: 52.4,
    carbon_factor_kg_per_kwh: 0.542,
    unit_carbon_kg_co2e: 0.42,
  },
  {
    meter_id: 'ECM-PRESS01',
    asset_id: 'PRESS-01',
    meter_zone: 'L1-POWER-FEED-A',
    live_power_kw: 63.5,
    shift_peak_power_kw: 81.2,
    carbon_factor_kg_per_kwh: 0.542,
    unit_carbon_kg_co2e: 0.58,
  },
  {
    meter_id: 'ECM-TURB01',
    asset_id: 'TURB-01',
    meter_zone: 'L1-UTILITY-BUS',
    live_power_kw: 78.4,
    shift_peak_power_kw: 96.0,
    carbon_factor_kg_per_kwh: 0.542,
    unit_carbon_kg_co2e: 0.64,
  },
  {
    meter_id: 'ECM-WELD01',
    asset_id: 'WELD-01',
    meter_zone: 'L2-HYBRID-CELL',
    live_power_kw: 29.6,
    shift_peak_power_kw: 38.5,
    carbon_factor_kg_per_kwh: 0.415,
    unit_carbon_kg_co2e: 0.31,
  },
  {
    meter_id: 'ECM-FURN01',
    asset_id: 'FURN-01',
    meter_zone: 'L2-THERMAL-BUS',
    live_power_kw: 94.2,
    shift_peak_power_kw: 114.8,
    carbon_factor_kg_per_kwh: 0.585,
    unit_carbon_kg_co2e: 0.78,
  },
  {
    meter_id: 'ECM-AGV01',
    asset_id: 'AGV-01',
    meter_zone: 'L2-CHARGE-DOCK',
    live_power_kw: 8.4,
    shift_peak_power_kw: 14.2,
    carbon_factor_kg_per_kwh: 0.38,
    unit_carbon_kg_co2e: 0.12,
  },
];

interface RawAasJsonEnv {
  assetAdministrationShells?: Array<{
    id: string;
    idShort?: string;
    assetInformation?: {
      globalAssetId?: string;
      assetType?: string;
    };
    submodels?: Array<{
      keys?: Array<{ type?: string; value?: string }>;
    }>;
  }>;
  submodels?: Array<{
    id: string;
    idShort?: string;
    semanticId?: {
      keys?: Array<{ type?: string; value?: string }>;
    };
    submodelElements?: Array<{
      idShort?: string;
      modelType?: string;
      value?: unknown;
      valueType?: string;
      description?: Array<{ language?: string; text?: string }>;
    }>;
  }>;
}

function inferUnit(idShort: string): string {
  if (idShort.includes('KW')) return 'kW';
  if (idShort.includes('Hours')) return 'h';
  if (idShort.includes('Vibration')) return 'mm/s';
  if (idShort.includes('TempC')) return '°C';
  if (idShort.includes('HealthIndex')) return '%';
  return '';
}

function normalizeXsdTypeLabel(rawType?: string): string {
  switch ((rawType ?? '').toLowerCase()) {
    case 'xs:string':
      return 'String';
    case 'xs:int':
    case 'xs:integer':
      return 'Int';
    case 'xs:double':
    case 'xs:float':
    case 'xs:decimal':
      return 'Double';
    case 'xs:boolean':
      return 'Boolean';
    default:
      return rawType ? rawType.replace(/^xs:/i, '') : 'String';
  }
}

function parseBooleanValue(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  return String(raw ?? '').trim().toLowerCase() === 'true';
}

/**
 * Parse a single IEC 63278 AAS v3 JSON document (BaSyx SDK output).
 */
export function parseAasJsonDocument(
  assetId: string,
  fileName: string,
  jsonText: string,
): ParsedAasAsset {
  const env = JSON.parse(jsonText) as RawAasJsonEnv;
  const shell = env.assetAdministrationShells?.[0];
  if (!shell) {
    throw new Error(`No AssetAdministrationShell found in ${assetId}.aas.json`);
  }

  const submodelById = new Map((env.submodels ?? []).map((sm) => [sm.id, sm]));
  const orderedSubmodels = (shell.submodels ?? [])
    .map((ref) => ref.keys?.[0]?.value)
    .filter((id): id is string => Boolean(id))
    .map((id) => submodelById.get(id))
    .filter((sm): sm is NonNullable<typeof sm> => Boolean(sm));

  const submodelsToInspect =
    orderedSubmodels.length > 0 ? orderedSubmodels : (env.submodels ?? []);

  const propsBySubmodel: Record<string, Record<string, string>> = {};
  const elements: ParsedAasSubmodelElement[] = [];

  for (const sm of submodelsToInspect) {
    const smShort = sm.idShort || 'Submodel';
    const semId = sm.semanticId?.keys?.[0]?.value ?? '';
    propsBySubmodel[smShort] = {};

    for (const elem of sm.submodelElements ?? []) {
      if (elem.modelType && elem.modelType !== 'Property') continue;
      const eShort = elem.idShort || 'Prop';
      const valStr = elem.value === null || elem.value === undefined ? '' : String(elem.value);
      propsBySubmodel[smShort][eShort] = valStr;

      const enDesc =
        elem.description?.find((d) => d.language === 'en')?.text ??
        elem.description?.[0]?.text ??
        '';

      elements.push({
        element_id: `${assetId}-${smShort}-${eShort}`,
        asset_id: assetId,
        submodel_id_short: smShort,
        submodel_semantic_id: semId,
        id_short: eShort,
        value_type: normalizeXsdTypeLabel(elem.valueType),
        element_value: valStr,
        unit: inferUnit(eShort),
        description: enDesc,
      });
    }
  }

  const np = propsBySubmodel.DigitalNameplate ?? {};
  const td = propsBySubmodel.TechnicalData ?? {};
  const ms = propsBySubmodel.MaintenanceSubmodel ?? {};
  const op = propsBySubmodel.OperationalData ?? {};

  return {
    asset_id: assetId,
    aas_id: shell.id,
    id_short: shell.idShort || assetId,
    global_asset_id: shell.assetInformation?.globalAssetId || '',
    asset_name: np.AssetName || assetId,
    asset_type: np.AssetType || shell.assetInformation?.assetType || '',
    line_id: td.ProductionLine || 'L1',
    station_code: td.StationCode || '',
    manufacturer: np.ManufacturerName || '',
    serial_number: np.SerialNumber || '',
    rated_power_kw: Number(td.RatedPowerKW ?? 0),
    commissioned_year: Number.parseInt(np.YearOfConstruction ?? '2022', 10),
    backup_capable: parseBooleanValue(ms.BackupCapable),
    aas_file_name: fileName,
    elements,
    operational: {
      health_index: Number(op.CurrentHealthIndex ?? 80),
      rul_hours: Number(op.EstimatedRULHours ?? 100),
      spindle_vib_rms_mms: Number(op.VibrationRMS_mms ?? 1.5),
      stator_temp_c: Number(op.StatorTempC ?? 55),
    },
  };
}

/**
 * Parse all 6 canonical IEC 63278 AAS v3 JSON files bundled from `demos/factory/db/aas_samples/`.
 */
export function parseAllAasSamples(): ParsedAasAsset[] {
  return RAW_AAS_JSON_SAMPLES.map((sample) =>
    parseAasJsonDocument(sample.assetId, sample.fileName, sample.jsonText),
  );
}

export function classifyRisk(rulHours: number, vibRms: number, tempC: number): string {
  if (rulHours < 24.0 || vibRms >= 7.5 || tempC >= 90.0) {
    return 'CRITICAL';
  }
  if (rulHours < 90.0 || vibRms >= 4.5 || tempC >= 75.0) {
    return 'WARNING';
  }
  return 'HEALTHY';
}

function createMulberry32(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i += 1) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  let state = h >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

/**
 * Deterministic C-MAPSS / AI4I exponential degradation curve (48 hourly steps).
 * Anchors the final step (`idx === steps - 1`) to the exact values parsed from
 * each equipment's real IEC 63278 `.aas.json` `OperationalData` submodel so
 * baseline telemetry & Ontop VKG queries match the live PostgreSQL seed 100%.
 */
export function simulateDegradationSeries(
  spec: AssetDegradationSpec,
  operationalAnchor: OperationalAnchor,
  steps = 48,
): SimulatedReadingRow[] {
  const nextRand = createMulberry32(`${SIMULATION_SEED}:${spec.asset_id}`);
  const uniform = (min: number, max: number) => min + (max - min) * nextRand();

  const now = new Date();
  now.setUTCMinutes(0, 0, 0);
  const nowMs = now.getTime();

  const rows: SimulatedReadingRow[] = [];
  for (let idx = 0; idx < steps; idx += 1) {
    const isLast = idx === steps - 1;
    const progress = idx / Math.max(1, steps - 1);
    const expWear = (Math.exp(1.15 * spec.wear_rate * idx) - 1.0) * 0.92;

    const vib = isLast
      ? operationalAnchor.spindle_vib_rms_mms
      : roundTo(spec.base_vib + expWear * 0.85 + uniform(-0.08, 0.09), 2);
    const temp = isLast
      ? operationalAnchor.stator_temp_c
      : roundTo(spec.base_temp + expWear * 4.8 + uniform(-0.6, 0.7), 1);
    const load = isLast
      ? spec.baseline_latest_load
      : roundTo(
          Math.max(
            20.0,
            Math.min(98.0, spec.base_load + Math.sin(idx * 0.35) * 4.5 + uniform(-1.2, 1.2)),
          ),
          1,
        );
    const rul = isLast
      ? operationalAnchor.rul_hours
      : roundTo(Math.max(6.0, spec.initial_rul - progress * (spec.wear_rate * 480.0)), 1);
    const health = isLast
      ? operationalAnchor.health_index
      : roundTo(
          Math.max(12.0, Math.min(99.5, 100.0 * (1.0 - Math.exp(-rul / 95.0)) * 1.08)),
          1,
        );
    const anomaly = vib >= 5.2 || temp >= 82.0 || rul < 36.0;
    const recordedAt = new Date(nowMs - (steps - 1 - idx) * 3600 * 1000).toISOString();

    rows.push({
      asset_id: spec.asset_id,
      recorded_at: recordedAt,
      step_index: idx,
      spindle_vib_rms_mms: vib,
      stator_temp_c: temp,
      load_pct: load,
      health_index: health,
      rul_hours: rul,
      anomaly_flag: anomaly,
    });
  }

  return rows;
}
