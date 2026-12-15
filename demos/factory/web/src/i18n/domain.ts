import type { Locale } from 'vkg-i18n';
import type { DemoRuntimeMode } from '../api';
import type {
  FactoryAsset,
  KineticActionResult,
  ProductionLine,
  ProductionOrder,
  ProvOperation,
  ShaclViolation,
  SparePart,
  Technician,
  VkgPreset,
} from '../types';
import { type FactoryMessageKey, tFactory } from './dict';

export const ASSET_NAME_EN: Readonly<Record<string, string>> = {
  'CNC-02': '5-Axis CNC Machining Center CNC-02',
  'PRESS-01': 'High-Speed Servo Stamping Press PRESS-01',
  'TURB-01': 'Centrifugal Air Compressor Turbine TURB-01',
  'WELD-01': '6-Axis Laser Hybrid Welding Cell WELD-01 (Line 2 Backup)',
  'FURN-01': 'Vacuum Heat-Treatment Furnace FURN-01',
  'AGV-01': 'Cross-Line Heavy-Duty AGV Feeder AGV-01',
};

export const LINE_NAME_EN: Readonly<Record<string, string>> = {
  L1: 'Line 1 · Precision 5-Axis & High-Speed Forming',
  L2: 'Line 2 · Flexible Welding, Heat-Treat & Logistics',
};

export const COMPONENT_NAME_EN: Readonly<Record<string, string>> = {
  'CMP-CNC02-SPINDLE-BRG': 'Ceramic Angular-Contact Spindle Bearing Set',
  'CMP-PRESS01-HYD-SEAL': 'Main Hydraulic Cylinder Viton Seal Assembly',
  'CMP-TURB01-IMP-SEAL': 'Stage-2 Titanium Impeller Labyrinth Seal Ring',
  'CMP-WELD01-NOZZLE': 'Coaxial Laser Optics Protection Nozzle',
  'CMP-FURN01-HEATER': 'Vacuum Chamber Molybdenum Strip Heater Module',
  'CMP-AGV01-BATTERY': '48V LFP Quick-Swap Traction Battery Module',
};

export const SPARE_PART_NAME_EN: Readonly<Record<string, string>> = {
  'BRG-7014C-P4': 'P4 Ceramic Angular-Contact Spindle Bearing 7014C',
  'SEAL-VITON-90': 'HP Servo Hydraulic Main Seal Kit VITON-90',
  'IMP-TI-320': 'Centrifugal Turbine Titanium Labyrinth Seal TI-320',
  'NOZ-LASER-4K': '4kW Coaxial Fiber Laser Precision Nozzle',
  'HTR-MOLY-12': 'Vacuum Furnace Molybdenum Heater Element M12',
  'BAT-LFP-48V': 'AGV 48V LFP Quick-Swap Battery Module',
};

export const TECHNICIAN_NAME_EN: Readonly<Record<string, string>> = {
  'TECH-01': 'Mingyuan Chen',
  'TECH-02': 'Sihan Lin',
  'TECH-03': 'Zhiqiang Zhao',
  'TECH-04': 'Yaqi Zhou',
};

export const CUSTOMER_NAME_EN: Readonly<Record<string, string>> = {
  'ORD-2026-8801': 'Aerospace Precision Group',
  'ORD-2026-8802': 'Huaxing New Energy Tech',
  'ORD-2026-8803': 'Zoomlion Hydraulics',
  'ORD-2026-8804': 'Dongfang Aero-Blade Works',
  'ORD-2026-8805': 'Flexible Line Auto-Material Supply',
  'ORD-2026-8806': 'Precision Shop Compressed-Air Baseload',
};

const ZH_ASSET_NAME_TO_ID: Readonly<Record<string, string>> = {
  '五轴联动数控加工中心 CNC-02': 'CNC-02',
  '高速精密伺服冲压机 PRESS-01': 'PRESS-01',
  '离心空压涡轮动力机组 TURB-01': 'TURB-01',
  '六轴激光焊铣复合臂 WELD-01（产线2备用）': 'WELD-01',
  '高温真空热处理炉 FURN-01': 'FURN-01',
  '跨线智能重载 AGV 供料单元 AGV-01': 'AGV-01',
};

const ZH_LINE_NAME_TO_ID: Readonly<Record<string, string>> = {
  '产线 1 · 精密五轴与高速成型线': 'L1',
  '产线 2 · 柔性焊铣热处理与物流线': 'L2',
};

const ZH_COMPONENT_NAME_TO_ID: Readonly<Record<string, string>> = {
  电主轴陶瓷角接触轴承组: 'CMP-CNC02-SPINDLE-BRG',
  主液压缸氟橡胶密封组件: 'CMP-PRESS01-HYD-SEAL',
  二级钛合金叶轮迷宫密封环: 'CMP-TURB01-IMP-SEAL',
  同轴激光加工光学保护喷嘴: 'CMP-WELD01-NOZZLE',
  真空腔钼带辐射加热模块: 'CMP-FURN01-HEATER',
  '48V 磷酸铁锂快换动力电池模组': 'CMP-AGV01-BATTERY',
};

const ZH_PART_NAME_TO_SKU: Readonly<Record<string, string>> = {
  'P4级陶瓷角接触主轴轴承 7014C': 'BRG-7014C-P4',
  '高压伺服液压主密封套件 VITON-90': 'SEAL-VITON-90',
  '离心涡轮钛合金迷宫密封环 TI-320': 'IMP-TI-320',
  '4kW 同轴光纤激光精密喷嘴': 'NOZ-LASER-4K',
  '真空热处理炉钼带加热元件 M12': 'HTR-MOLY-12',
  'AGV 48V 磷酸铁锂快换模组': 'BAT-LFP-48V',
};

const ZH_TECH_NAME_TO_ID: Readonly<Record<string, string>> = {
  陈明远: 'TECH-01',
  林思涵: 'TECH-02',
  赵志强: 'TECH-03',
  周雅琪: 'TECH-04',
};

const ZH_CUSTOMER_NAME_TO_ORDER_ID: Readonly<Record<string, string>> = {
  航天精工集团: 'ORD-2026-8801',
  华星新能源科技: 'ORD-2026-8802',
  中联重科液压: 'ORD-2026-8803',
  东方航发叶片厂: 'ORD-2026-8804',
  柔性产线自动物料配送: 'ORD-2026-8805',
  精密车间压缩空气保供: 'ORD-2026-8806',
};

const ZH_ASSET_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(ZH_ASSET_NAME_TO_ID).map(([name, id]) => [id, name]),
);

const ZH_LINE_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(ZH_LINE_NAME_TO_ID).map(([name, id]) => [id, name]),
);

const ZH_TECH_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(ZH_TECH_NAME_TO_ID).map(([name, id]) => [id, name]),
);

const ZH_CUSTOMER_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(ZH_CUSTOMER_NAME_TO_ORDER_ID).map(([name, id]) => [id, name]),
);

const ZH_PART_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(ZH_PART_NAME_TO_SKU).map(([name, sku]) => [sku, name]),
);

export function formatAssetName(
  asset: Pick<FactoryAsset, 'asset_id' | 'asset_name'> | string,
  locale: Locale,
): string {
  const assetId =
    typeof asset === 'string'
      ? (ZH_ASSET_NAME_TO_ID[asset] ?? asset)
      : asset.asset_id;
  if (locale === 'en') {
    return ASSET_NAME_EN[assetId] ?? (typeof asset === 'string' ? asset : asset.asset_name);
  }
  return typeof asset === 'string'
    ? (ZH_ASSET_NAMES[assetId] ?? asset)
    : asset.asset_name;
}

export function formatLineName(
  line: Pick<ProductionLine, 'line_id' | 'line_name'> | string,
  locale: Locale,
): string {
  const lineId =
    typeof line === 'string'
      ? (ZH_LINE_NAME_TO_ID[line] ?? line)
      : line.line_id;
  if (locale === 'en') {
    return LINE_NAME_EN[lineId] ?? (typeof line === 'string' ? line : line.line_name);
  }
  return typeof line === 'string'
    ? (ZH_LINE_NAMES[lineId] ?? line)
    : line.line_name;
}

export function formatCustomerName(
  order: Pick<ProductionOrder, 'order_id' | 'customer_name'> | string,
  locale: Locale,
): string {
  const orderId =
    typeof order === 'string'
      ? (ZH_CUSTOMER_NAME_TO_ORDER_ID[order] ?? (order in CUSTOMER_NAME_EN ? order : undefined))
      : order.order_id;
  if (locale === 'en') {
    return (
      (orderId ? CUSTOMER_NAME_EN[orderId] : undefined) ??
      (typeof order === 'string' ? order : order.customer_name)
    );
  }
  return typeof order === 'string'
    ? (orderId ? (ZH_CUSTOMER_NAMES[orderId] ?? order) : order)
    : order.customer_name;
}

export function formatPartName(
  part: Pick<SparePart, 'part_sku' | 'part_name'> | string,
  locale: Locale,
): string {
  const sku =
    typeof part === 'string'
      ? (ZH_PART_NAME_TO_SKU[part] ?? part)
      : part.part_sku;
  if (locale === 'en') {
    return SPARE_PART_NAME_EN[sku] ?? (typeof part === 'string' ? part : part.part_name);
  }
  return typeof part === 'string'
    ? (ZH_PART_NAMES[sku] ?? part)
    : part.part_name;
}

export function formatComponentName(nameOrId: string, locale: Locale): string {
  const compId = ZH_COMPONENT_NAME_TO_ID[nameOrId] ?? nameOrId;
  if (locale === 'en') {
    return COMPONENT_NAME_EN[compId] ?? nameOrId;
  }
  return nameOrId;
}

export function formatTechnicianName(
  tech: Pick<Technician, 'technician_id' | 'full_name'> | string,
  locale: Locale,
): string {
  const techId =
    typeof tech === 'string'
      ? (ZH_TECH_NAME_TO_ID[tech] ?? tech)
      : tech.technician_id;
  if (locale === 'en') {
    return (
      TECHNICIAN_NAME_EN[techId] ?? (typeof tech === 'string' ? tech : tech.full_name)
    );
  }
  return typeof tech === 'string'
    ? (ZH_TECH_NAMES[techId] ?? tech)
    : tech.full_name;
}

export function formatSubmodelElementValue(
  assetId: string,
  idShort: string,
  rawValue: string,
  locale: Locale,
): string {
  if (locale === 'en' && idShort === 'AssetName') {
    const resolvedId = ZH_ASSET_NAME_TO_ID[rawValue] ?? assetId;
    return ASSET_NAME_EN[resolvedId] ?? rawValue;
  }
  return rawValue;
}

export function formatRiskLabel(
  riskLevel: string,
  status: string,
  locale: Locale,
): string {
  if (status === 'MAINTENANCE_SCHEDULED') {
    return tFactory(locale, 'inspector.maintScheduledBadge');
  }
  const key = `inspector.risk.${riskLevel}` as FactoryMessageKey;
  const translated = tFactory(locale, key);
  return translated !== key ? translated : riskLevel;
}

export function formatOrderStatus(status: string, locale: Locale): string {
  const key = `kinetic.orderStatus.${status}` as FactoryMessageKey;
  const translated = tFactory(locale, key);
  return translated !== key ? translated : status;
}

export function formatPresetMeta(
  preset: Pick<VkgPreset, 'id' | 'title' | 'subtitle' | 'description'>,
  locale: Locale,
  fallbackIndex = 0,
): { shortName: string; title: string; subtitle: string; description: string } {
  const shortKey = `preset.${preset.id}.short` as FactoryMessageKey;
  const titleKey = `preset.${preset.id}.title` as FactoryMessageKey;
  const subtitleKey = `preset.${preset.id}.subtitle` as FactoryMessageKey;
  const descKey = `preset.${preset.id}.desc` as FactoryMessageKey;

  const shortVal = tFactory(locale, shortKey);
  const titleVal = tFactory(locale, titleKey);
  const subtitleVal = tFactory(locale, subtitleKey);
  const descVal = tFactory(locale, descKey);

  return {
    shortName:
      shortVal !== shortKey
        ? shortVal
        : tFactory(locale, 'query.presetFallback', { index: fallbackIndex + 1 }),
    title: titleVal !== titleKey ? titleVal : preset.title,
    subtitle: subtitleVal !== subtitleKey ? subtitleVal : preset.subtitle,
    description: descVal !== descKey ? descVal : preset.description,
  };
}

export function formatQueryModeLabel(
  runtimeMode: DemoRuntimeMode,
  locale: Locale,
): string {
  return tFactory(
    locale,
    runtimeMode === 'browser' ? 'runtime.queryModeBrowser' : 'runtime.queryModeHttp',
  );
}

export function formatAuditModeLabel(
  runtimeMode: DemoRuntimeMode,
  locale: Locale,
): string {
  return tFactory(
    locale,
    runtimeMode === 'browser' ? 'runtime.auditModeBrowser' : 'runtime.auditModeHttp',
  );
}

export function formatQueryCellValue(
  col: string,
  val: string | null | undefined,
  locale: Locale,
): string {
  if (val === null || val === undefined) return '—';
  const str = String(val);
  if (locale === 'zh') return str;

  if (col === 'assetName') {
    const id = ZH_ASSET_NAME_TO_ID[str];
    return id ? (ASSET_NAME_EN[id] ?? str) : str;
  }
  if (col === 'lineName') {
    const id = ZH_LINE_NAME_TO_ID[str];
    return id ? (LINE_NAME_EN[id] ?? str) : str;
  }
  if (col === 'customer') {
    const orderId = ZH_CUSTOMER_NAME_TO_ORDER_ID[str];
    return orderId ? (CUSTOMER_NAME_EN[orderId] ?? str) : str;
  }
  if (col === 'techName') {
    const techId = ZH_TECH_NAME_TO_ID[str];
    return techId ? (TECHNICIAN_NAME_EN[techId] ?? str) : str;
  }
  if (col === 'componentName') {
    const compId = ZH_COMPONENT_NAME_TO_ID[str];
    return compId ? (COMPONENT_NAME_EN[compId] ?? str) : str;
  }
  if (col === 'partName') {
    const sku = ZH_PART_NAME_TO_SKU[str];
    return sku ? (SPARE_PART_NAME_EN[sku] ?? str) : str;
  }
  return str;
}

export function formatShaclViolationMessage(
  violation: ShaclViolation,
  locale: Locale,
): string {
  if (locale === 'zh' && violation.message) {
    return violation.message;
  }
  if (violation.rule_code) {
    const key = `rule.${violation.rule_code}` as FactoryMessageKey;
    const translated = tFactory(locale, key);
    if (translated !== key) {
      return translated;
    }
  }
  const tagMatch = violation.message.match(/\[([A-Z0-9-]+)\]/);
  if (tagMatch) {
    const key = `rule.${tagMatch[1]}` as FactoryMessageKey;
    const translated = tFactory(locale, key);
    if (translated !== key) {
      return translated;
    }
  }
  return violation.message || `${violation.path} (${violation.constraint})`;
}

export function formatKineticSummary(
  result: KineticActionResult,
  locale: Locale,
): string | null {
  const params = result.receipt_params ?? {};
  const facts = result.evaluated_facts ?? {};

  if (result.action === 'schedule_preventive_maintenance') {
    const assetId = String(params.asset_id ?? facts.asset_id ?? 'CNC-02');
    const workOrderId = String(params.work_order_id ?? result.work_order_id ?? 'MWO');
    const techId = String(params.technician_id ?? facts.technician_id ?? '');
    const techName = formatTechnicianName(techId || String(params.tech_name ?? ''), locale);
    const partSku = String(params.part_sku ?? facts.part_sku ?? '');
    const qty = Number(params.part_qty ?? 1);
    return tFactory(locale, 'kinetic.summaryMaint', {
      assetId,
      workOrderId,
      techId,
      techName,
      partSku,
      qty: Number.isFinite(qty) ? qty : 1,
    });
  }

  if (result.action === 'reroute_production_order') {
    const orderId = String(params.order_id ?? facts.order_id ?? '');
    const fromAsset = String(params.source_asset_id ?? facts.source_asset_id ?? '');
    const toAsset = String(params.target_asset_id ?? facts.target_asset_id ?? '');
    const lineId = String(params.target_line_id ?? facts.target_line_id ?? '');
    const customer = formatCustomerName(
      orderId || String(params.customer_name ?? ''),
      locale,
    );
    return tFactory(locale, 'kinetic.summaryReroute', {
      orderId,
      customer,
      fromAsset,
      lineId,
      toAsset,
    });
  }

  if (result.action === 'reserve_spare_part') {
    const partSku = String(params.part_sku ?? facts.part_sku ?? '');
    const qty = Number(params.qty ?? facts.requested_qty ?? 1);
    const partName = formatPartName(partSku || String(params.part_name ?? ''), locale);
    return tFactory(locale, 'kinetic.summaryReserve', {
      partName,
      partSku,
      qty: Number.isFinite(qty) ? qty : 1,
    });
  }

  return result.summary ?? null;
}

/**
 * Strictly read-only display projection of an immutable `ProvOperation`.
 * NEVER mutates `op` or any signed fields hashed by `buildProvEntry` / `compute_op_hash`.
 */
export function formatProvSummary(op: ProvOperation, locale: Locale): string {
  if (locale === 'zh' && op.summary) {
    return op.summary;
  }

  const req = op.request_payload ?? {};
  const before = op.before_snapshot ?? {};
  const after = op.after_snapshot ?? {};

  if (
    op.op_type === 'SCHEDULE_PREVENTIVE_MAINTENANCE' ||
    op.op_type === 'SCHEDULE_MAINTENANCE'
  ) {
    const assetId = String(req.asset_id ?? op.target_entity ?? 'CNC-02');
    const woId = String(after.maintenance_window_created ?? 'MWO');
    const techId = String(req.technician_id ?? '');
    const techName = formatTechnicianName(techId, locale);
    const partSku = String(req.part_sku ?? '');
    const qty = Number(req.part_qty ?? 1);
    return tFactory(locale, 'kinetic.summaryMaint', {
      assetId,
      workOrderId: woId,
      techId,
      techName,
      partSku,
      qty: Number.isFinite(qty) ? qty : 1,
    });
  }

  if (
    op.op_type === 'REROUTE_PRODUCTION_ORDER' ||
    op.op_type === 'REROUTE_ORDER'
  ) {
    const orderBefore = (before.order ?? {}) as Record<string, unknown>;
    const orderAfter = (after.order ?? {}) as Record<string, unknown>;
    const orderId = String(req.order_id ?? orderAfter.order_id ?? op.target_entity ?? '');
    const fromAsset = String(orderBefore.assigned_asset_id ?? '');
    const toAsset = String(req.target_asset_id ?? orderAfter.assigned_asset_id ?? '');
    const lineId = String(orderAfter.line_id ?? '');
    const customer = formatCustomerName(orderId, locale);
    return tFactory(locale, 'kinetic.summaryReroute', {
      orderId,
      customer,
      fromAsset,
      lineId,
      toAsset,
    });
  }

  if (op.op_type === 'RESERVE_SPARE_PART') {
    const partSku = String(req.part_sku ?? op.target_entity ?? '');
    const qty = Number(req.qty ?? 1);
    const partName = formatPartName(partSku, locale);
    return tFactory(locale, 'kinetic.summaryReserve', {
      partName,
      partSku,
      qty: Number.isFinite(qty) ? qty : 1,
    });
  }

  if (op.op_type === 'ROLLBACK') {
    const targetOpId = String(req.rollback_of_op_id ?? op.rollback_of_op_id ?? '');
    return locale === 'en'
      ? `Verified row versions & rolled back ${targetOpId} (${op.target_entity}); state restored cleanly`
      : `按行版本校验撤回操作 ${targetOpId}，状态已无损恢复`;
  }

  if (op.op_type === 'EVOLVE_SEMANTIC_VERSION') {
    const fromVer = String(req.from_version ?? 'v1.0');
    const toVer = String(req.to_version ?? op.target_entity.replace(/^semantic:/, ''));
    const action = String(req.action ?? 'evolve-apply');
    if (locale === 'en') {
      return action === 'evolve-rollback'
        ? `Lossless ontology rollback: ${fromVer} -> ${toVer} (zero DB interruption)`
        : `Dynamic ontology hot-switch: ${fromVer} -> ${toVer} (${toVer === 'v1.1' ? 'enabled aas_ext.energy_carbon_meters CarbonFootprintSubmodel' : 'restored v1.0 baseline'})`;
    }
    return op.summary;
  }

  if (op.op_type === 'DEMO_RESET') {
    const targetVer = String(req.target_version ?? op.target_entity.replace(/^semantic:/, ''));
    const prevVer = String(req.previous_version ?? targetVer);
    return locale === 'en'
      ? `Audit-preserving reset to ${targetVer} baseline (from ${prevVer}; PROV-O chain preserved)`
      : op.summary;
  }

  return op.op_type;
}

export function formatDuration(seconds: number, locale: Locale): string {
  if (seconds < 0.1) {
    return `${Math.max(1, Math.round(seconds * 1000))}ms`;
  }
  return locale === 'en' ? `${seconds.toFixed(1)}s` : `${seconds.toFixed(1)} 秒`;
}

export function formatRuntimeError(
  rawError: string | null | undefined,
  locale: Locale,
): string | null {
  if (!rawError) return null;
  if (locale === 'zh') return rawError;

  if (rawError.includes('纯前端零后端静态模式') || rawError.includes('自由编辑自定义 SPARQL')) {
    return tFactory('en', 'error.staticFreeSparql');
  }
  if (rawError.includes('动态扩展') && rawError.includes('v1.1')) {
    return tFactory('en', 'error.v11Required');
  }
  if (rawError.includes('行版本冲突')) {
    return tFactory('en', 'error.rowVersionConflict');
  }
  if (rawError.includes('已被撤回')) {
    return tFactory('en', 'error.alreadyRolledBack');
  }
  if (rawError.includes('不可逆') || rawError.includes('再次执行撤回')) {
    return tFactory('en', 'error.nonRollbackableOp');
  }
  if (rawError.includes('未找到审计操作记录')) {
    return tFactory('en', 'error.opNotFound');
  }
  if (rawError.includes('energy_carbon_meters') && (rawError.includes('未在') || rawError.includes('请先接入'))) {
    return tFactory('en', 'error.missingCarbonTable');
  }
  if (rawError.includes('缺少必需字段')) {
    return tFactory('en', 'error.missingCarbonCols');
  }
  if (rawError.includes('非法目标语义版本') || rawError.includes('非法语义版本')) {
    return tFactory('en', 'error.invalidVersion');
  }
  if (rawError.includes('SPARQL 查询不能为空')) {
    return tFactory('en', 'error.emptySparql');
  }
  if (rawError.includes('只读 SELECT SPARQL')) {
    return tFactory('en', 'error.readonlySparql');
  }
  if (rawError.includes('非只读 SPARQL 关键字')) {
    return tFactory('en', 'error.forbiddenSparql');
  }
  if (rawError.includes('双门禁安全体检未通过')) {
    return tFactory('en', 'error.v11ValidationFailed');
  }
  if (rawError.includes('合规转产未通过')) {
    return tFactory('en', 'error.rerouteValidationFailed');
  }
  if (rawError.includes('合规排单未通过')) {
    return tFactory('en', 'error.maintValidationFailed');
  }
  if (rawError.includes('未找到设备') || rawError.includes('未找到目标机台')) {
    return tFactory('en', 'error.assetNotFound');
  }
  if (rawError.includes('未找到备件')) {
    return tFactory('en', 'error.partNotFound');
  }
  if (rawError.includes('未找到维修技师')) {
    return tFactory('en', 'error.techNotFound');
  }
  if (rawError.includes('未找到生产订单')) {
    return tFactory('en', 'error.orderNotFound');
  }
  if (rawError.includes('SHACL 门禁拦截')) {
    const tagMatch = rawError.match(/\[([A-Z0-9-]+)\]/);
    if (tagMatch) {
      const key = `rule.${tagMatch[1]}` as FactoryMessageKey;
      const translated = tFactory('en', key);
      if (translated !== key) return translated;
    }
  }
  return rawError;
}
