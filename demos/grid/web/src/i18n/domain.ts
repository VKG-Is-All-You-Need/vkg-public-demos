import type { Locale } from 'vkg-i18n';
import type { RuntimeMode } from '../api';
import type {
  ActionResult,
  BusData,
  CrewData,
  GridSnapshot,
  LineData,
  ProvRecord,
  ShaclViolation,
  SparePartData,
  V2GHubData,
} from '../types';
import { type GridMessageKey, tGrid } from './dict';

export interface BusI18nMeta {
  name: string;
  customerName: string;
  shortCustomer: string;
  zone: string;
}

export const BUS_I18N_EN: Readonly<Record<number, BusI18nMeta>> = {
  0: { name: 'B00 Primary 10kV Bus', customerName: 'East City 110kV Substation', shortCustomer: 'Primary Sub', zone: 'Main Feeder' },
  1: { name: 'B01 Econ-Zone Head Bus', customerName: 'East Switchgear #1', shortCustomer: 'East Swg #1', zone: 'Main Feeder' },
  2: { name: 'B02 Central Ring Unit', customerName: 'Central Business Dist. A', shortCustomer: 'CBD Dist. A', zone: 'Main Feeder' },
  3: { name: 'B03 Civic Ave Node', customerName: 'Civic Service Center', shortCustomer: 'Civic Center', zone: 'Main Feeder' },
  4: { name: 'B04 Tech Rd Switching', customerName: 'Tech Rd Retail Block', shortCustomer: 'Tech Block', zone: 'Main Feeder' },
  5: { name: 'B05 Central Section', customerName: 'Central Ring Transformer', shortCustomer: 'Central RMU', zone: 'Main Feeder' },
  6: { name: 'B06 Kangning Switch Stn', customerName: 'Kangning Health Clinic', shortCustomer: 'Kangning Clinic', zone: 'Main Feeder' },
  7: { name: 'B07 Hospital Upstream', customerName: 'Medical Complex Annex', shortCustomer: 'Medical Annex', zone: 'Main Feeder' },
  8: { name: 'B08 Hospital Dedicated', customerName: 'City General Hospital (Tier-1)', shortCustomer: 'City Hospital', zone: 'Main Feeder' },
  9: { name: 'B09 Xinglin Residential', customerName: 'Xinglin Garden Community', shortCustomer: 'Xinglin Res.', zone: 'Main Feeder' },
  10: { name: 'B10 East Lake Ring', customerName: 'East Lake Cultural Park', shortCustomer: 'East Lake Park', zone: 'Main Feeder' },
  11: { name: 'B11 Metro Traction Bus', customerName: 'Metro Line 2 Traction Stn', shortCustomer: 'Metro Line 2', zone: 'Main Feeder' },
  12: { name: 'B12 East City Node', customerName: 'East City Court', shortCustomer: 'East Court', zone: 'Main Feeder' },
  13: { name: 'B13 Smart Incubator', customerName: 'Hardware Innovation Hub', shortCustomer: 'Hardware Hub', zone: 'Main Feeder' },
  14: { name: 'B14 Software Park Bus', customerName: 'Hi-Tech Software Park', shortCustomer: 'Software Park', zone: 'Main Feeder' },
  15: { name: 'B15 East Suburb Pad A', customerName: 'East Talent Apartments', shortCustomer: 'Talent Apts', zone: 'Main Feeder' },
  16: { name: 'B16 East Suburb Pad B', customerName: 'East Eco-Park Facility', shortCustomer: 'Eco-Park', zone: 'Main Feeder' },
  17: { name: 'B17 Main Feeder Tail', customerName: 'East Logistics Hub', shortCustomer: 'East Logistics', zone: 'Main Feeder' },
  18: { name: 'B18 North Feeder Head', customerName: 'North Living Quarter', shortCustomer: 'North Living', zone: 'East Branch' },
  19: { name: 'B19 Campus Science Node', customerName: 'University Research Labs', shortCustomer: 'Univ. Labs', zone: 'East Branch' },
  20: { name: 'B20 AI Datacenter Bus', customerName: 'Regional AI Datacenter', shortCustomer: 'AI Datacenter', zone: 'East Branch' },
  21: { name: 'B21 North Ring Tie Bus', customerName: 'North Tech Plaza', shortCustomer: 'North Plaza', zone: 'East Branch' },
  22: { name: 'B22 Hi-Tech Gate Node', customerName: 'Hi-Tech Admin Committee', shortCustomer: 'Hi-Tech Admin', zone: 'Hi-Tech Branch' },
  23: { name: 'B23 Chip Fab Park Bus', customerName: 'Precision Chip Fab Park', shortCustomer: 'Chip Fab Park', zone: 'Hi-Tech Branch' },
  24: { name: 'B24 Cold-Chain Bus', customerName: 'Cold-Chain Logistics Port', shortCustomer: 'Cold-Chain Port', zone: 'Hi-Tech Branch' },
  25: { name: 'B25 South Feeder Head', customerName: 'South General Market', shortCustomer: 'South Market', zone: 'South Branch' },
  26: { name: 'B26 Jinxiu Community', customerName: 'Jinxiu Gardens', shortCustomer: 'Jinxiu Gardens', zone: 'South Branch' },
  27: { name: 'B27 South Ring Unit', customerName: 'South Civic Sports Hall', shortCustomer: 'Sports Hall', zone: 'South Branch' },
  28: { name: 'B28 Riverside Tie Bus', customerName: 'Riverside Mall', shortCustomer: 'Riverside Mall', zone: 'South Branch' },
  29: { name: 'B29 Finance Clearing', customerName: 'Riverside Clearing Center', shortCustomer: 'Finance Center', zone: 'South Branch' },
  30: { name: 'B30 Commercial Complex', customerName: 'South MixC Mall', shortCustomer: 'South MixC', zone: 'South Branch' },
  31: { name: 'B31 Clean-Energy Plant', customerName: 'Clean-Energy Equipment Plant', shortCustomer: 'Clean-Energy', zone: 'South Branch' },
  32: { name: 'B32 South Tail Bus', customerName: 'South Warehouse Park', shortCustomer: 'South Warehouse', zone: 'South Branch' },
};

export const TIE_LINE_I18N_EN: Readonly<Record<number, string>> = {
  32: 'TIE-32 North Ring Primary (B20-B07)',
  33: 'TIE-33 Main Mid-Span (B08-B14)',
  34: 'TIE-34 East Backup Tie (B11-B21)',
  35: 'TIE-35 South Tail Tie (B17-B32)',
  36: 'TIE-36 Hi-Tech South Tie (B24-B28)',
};

export const CREW_I18N_EN: Readonly<Record<string, { name: string; qualification: string; zone: string }>> = {
  'CREW-A1': {
    name: 'East Live-Line Crew A1',
    qualification: '10kV Live-Line Class A',
    zone: 'Main Feeder',
  },
  'CREW-B2': {
    name: 'Hi-Tech Cable Squad B2',
    qualification: 'HV Cable Fault Class A',
    zone: 'Hi-Tech Branch',
  },
  'CREW-C3': {
    name: 'South Switch Team C3',
    qualification: 'DA Switchgear Class B',
    zone: 'South Branch',
  },
  'CREW-D4': {
    name: 'Night Standby Crew D4',
    qualification: '10kV Maintenance Class B',
    zone: 'East Branch',
  },
};

export const PART_I18N_EN: Readonly<Record<string, { name: string; warehouse: string }>> = {
  'PART-CB10': { name: '12kV Vacuum Circuit Breaker', warehouse: 'East Central Depot' },
  'PART-CJ240': { name: '10kV 240mm2 Cold-Shrink Joint', warehouse: 'East Central Depot' },
  'PART-TIE-ACT': { name: 'Smart Tie Motorized Actuator', warehouse: 'Hi-Tech Forward Depot' },
  'PART-BUSH-00': { name: 'Imported GIS Bushing (Out of Stock)', warehouse: 'South Spare Depot' },
};

export const V2G_HUB_I18N_EN: Readonly<Record<string, string>> = {
  'HUB-HOSP-01': 'City Hospital Solar+Storage V2G Hub',
  'HUB-SOFT-02': 'Software Park Supercharge V2G Hub',
  'HUB-SOUTH-03': 'South MixC Low-SOC V2G Hub',
};

const BUS_NAME_TO_ID = new Map<string, number>();
const CUSTOMER_NAME_TO_ID = new Map<string, number>();
const CREW_NAME_TO_ID = new Map<string, string>();
const PART_NAME_TO_ID = new Map<string, string>();
const HUB_NAME_TO_ID = new Map<string, string>();

const ZH_ZONE_TO_EN: Record<string, string> = {
  主干馈线: 'Main Feeder',
  东区支线: 'East Branch',
  高新支线: 'Hi-Tech Branch',
  南区支线: 'South Branch',
};

const ZH_LINE_TO_ID: Record<string, number> = {
  'TIE-32 北环主力联络 (B20-B07)': 32,
  'TIE-33 主干中段联络 (B08-B14)': 33,
  'TIE-34 东区备用联络 (B11-B21)': 34,
  'TIE-35 南环末端联络 (B17-B32)': 35,
  'TIE-36 高新南区联络 (B24-B28)': 36,
};

const ZH_BUS_NAMES: Record<number, { name: string; customer: string }> = {
  0: { name: 'B00 主变10kV母线', customer: '城东110kV主变电站' },
  1: { name: 'B01 经开首端母线', customer: '城东配电房-1' },
  2: { name: 'B02 中心环网柜', customer: '中心商务区A' },
  3: { name: 'B03 政务大道节点', customer: '政务服务中心' },
  4: { name: 'B04 科技路开闭所', customer: '科技路商业街' },
  5: { name: 'B05 中枢分段节点', customer: '中枢环网箱变' },
  6: { name: 'B06 康宁路开关站', customer: '康宁社区卫生中心' },
  7: { name: 'B07 医院前级母线', customer: '医疗配套综合楼' },
  8: { name: 'B08 医院专线母线', customer: '市第一人民医院（三甲）' },
  9: { name: 'B09 杏林住宅节点', customer: '杏林花园社区' },
  10: { name: 'B10 东湖环网节点', customer: '东湖文创园' },
  11: { name: 'B11 轨交牵引母线', customer: '轨道交通2号线牵引站' },
  12: { name: 'B12 东城配电节点', customer: '东城新苑' },
  13: { name: 'B13 智造孵化器', customer: '智能硬件孵化基地' },
  14: { name: 'B14 软件园节点', customer: '高新软件产业园' },
  15: { name: 'B15 东郊箱变A', customer: '东郊人才公寓' },
  16: { name: 'B16 东郊箱变B', customer: '东郊生态公园配套' },
  17: { name: 'B17 主干末端母线', customer: '东区物流分拨站' },
  18: { name: 'B18 北区首端节点', customer: '北苑生活区' },
  19: { name: 'B19 科教园节点', customer: '大学城科研楼群' },
  20: { name: 'B20 智算中心母线', customer: '区域智算数据中心' },
  21: { name: 'B21 北环联络母线', customer: '北环科创广场' },
  22: { name: 'B22 高新入口节点', customer: '高新区管委会' },
  23: { name: 'B23 芯片工业园母线', customer: '精密芯片制造园' },
  24: { name: 'B24 冷链物流母线', customer: '大型冷链物流港' },
  25: { name: 'B25 南区首端节点', customer: '南城综合市场' },
  26: { name: 'B26 锦绣社区节点', customer: '锦绣嘉园' },
  27: { name: 'B27 南区环网柜', customer: '南区文体中心' },
  28: { name: 'B28 滨江联络节点', customer: '滨江商业广场' },
  29: { name: 'B29 金融中心母线', customer: '滨江金融清算中心' },
  30: { name: 'B30 商业综合体', customer: '南区万象商业综合体' },
  31: { name: 'B31 新能源制造基地', customer: '新能源装备制造厂' },
  32: { name: 'B32 南区末端母线', customer: '南区仓储园区' },
};

for (const [idStr, meta] of Object.entries(ZH_BUS_NAMES)) {
  const id = Number(idStr);
  BUS_NAME_TO_ID.set(meta.name, id);
  CUSTOMER_NAME_TO_ID.set(meta.customer, id);
}

CREW_NAME_TO_ID.set('城东带电抢修一班', 'CREW-A1');
CREW_NAME_TO_ID.set('高新电缆应急二班', 'CREW-B2');
CREW_NAME_TO_ID.set('南区配电特勤三班', 'CREW-C3');
CREW_NAME_TO_ID.set('夜班轮休待命四班', 'CREW-D4');

PART_NAME_TO_ID.set('12kV真空断路器本体', 'PART-CB10');
PART_NAME_TO_ID.set('10kV 240mm²冷缩电缆中间接头', 'PART-CJ240');
PART_NAME_TO_ID.set('智能联络开关电动操动机构', 'PART-TIE-ACT');
PART_NAME_TO_ID.set('特种进口充气柜套管（缺货）', 'PART-BUSH-00');

HUB_NAME_TO_ID.set('市第一医院光储充 V2G 站', 'HUB-HOSP-01');
HUB_NAME_TO_ID.set('高新软件园超充 V2G 站', 'HUB-SOFT-02');
HUB_NAME_TO_ID.set('南区万象低电量 V2G 站', 'HUB-SOUTH-03');

export function formatBusName(bus: Pick<BusData, 'bus_id' | 'name'>, locale: Locale): string {
  if (locale === 'en') {
    return BUS_I18N_EN[bus.bus_id]?.name ?? bus.name;
  }
  return bus.name;
}

export function formatCustomerName(
  bus: Pick<BusData, 'bus_id' | 'customer_name'>,
  locale: Locale,
): string {
  if (locale === 'en') {
    return BUS_I18N_EN[bus.bus_id]?.customerName ?? bus.customer_name;
  }
  return bus.customer_name;
}

export function formatShortCustomerName(
  bus: Pick<BusData, 'bus_id' | 'customer_name'>,
  locale: Locale,
): string {
  if (locale === 'en') {
    return BUS_I18N_EN[bus.bus_id]?.shortCustomer ?? bus.customer_name;
  }
  return bus.customer_name.replace(/（.*?）/g, '');
}

export function formatLineName(line: Pick<LineData, 'line_id' | 'name'>, locale: Locale): string {
  if (locale === 'en') {
    return TIE_LINE_I18N_EN[line.line_id] ?? line.name;
  }
  return line.name;
}

export function formatCrewName(crew: Pick<CrewData, 'crew_id' | 'name'>, locale: Locale): string {
  if (locale === 'en') {
    return CREW_I18N_EN[crew.crew_id]?.name ?? crew.name;
  }
  return crew.name;
}

export function formatPartName(part: Pick<SparePartData, 'part_id' | 'name'>, locale: Locale): string {
  if (locale === 'en') {
    return PART_I18N_EN[part.part_id]?.name ?? part.name;
  }
  return part.name;
}

export function formatV2GHubName(hub: Pick<V2GHubData, 'hub_id' | 'name'>, locale: Locale): string {
  if (locale === 'en') {
    return V2G_HUB_I18N_EN[hub.hub_id] ?? hub.name;
  }
  return hub.name;
}

export function formatFaultScenarioName(
  scenario: { id: string; name: string },
  locale: Locale,
): string {
  const key = `fault.${scenario.id}` as GridMessageKey;
  if (locale === 'en') {
    const translated = tGrid('en', key);
    if (translated !== key) return translated;
  }
  return scenario.name;
}

export function formatScenarioName(rawName: string | undefined, locale: Locale): string {
  if (!rawName) return locale === 'en' ? 'Normal Steady State' : '正常稳态';
  if (locale === 'zh') return rawName;
  if (rawName.includes('1.45')) return 'Summer Peak 1.45x + L06 Trip';
  if (rawName.includes('1.55')) return 'Extreme Peak 1.55x + L06 Trip';
  if (rawName.includes('1.62')) return 'South Feeder Overload 1.62x';
  if (rawName.includes('合环转供')) return 'Tie-Switch Restoration Active';
  if (rawName.includes('V2G')) return 'V2G Voltage Support Active';
  if (rawName.includes('切负荷')) return 'Load Shedding Applied';
  return 'Normal Steady State (1.00x)';
}

export function formatQueryCellValue(
  col: string,
  val: unknown,
  locale: Locale,
  snapshot?: GridSnapshot | null,
): string {
  if (val === null || val === undefined) return '—';
  const str = String(val);
  if (locale === 'zh') return str;

  if (col === 'lineName' || col === 'tieName') {
    const tieId = ZH_LINE_TO_ID[str];
    if (tieId !== undefined) return TIE_LINE_I18N_EN[tieId] ?? str;
    const match = snapshot?.lines.find((l) => l.name === str);
    if (match) return formatLineName(match, 'en');
  }
  if (col === 'toBusName' || col === 'fromBusName' || col === 'busName') {
    const busId = BUS_NAME_TO_ID.get(str);
    if (busId !== undefined) return BUS_I18N_EN[busId]?.name ?? str;
    const match = snapshot?.buses.find((b) => b.name === str);
    if (match) return formatBusName(match, 'en');
  }
  if (col === 'customer') {
    const busId = CUSTOMER_NAME_TO_ID.get(str);
    if (busId !== undefined) return BUS_I18N_EN[busId]?.customerName ?? str;
    const match = snapshot?.buses.find((b) => b.customer_name === str);
    if (match) return formatCustomerName(match, 'en');
  }
  if (col === 'feederZone') {
    return ZH_ZONE_TO_EN[str] ?? str;
  }
  if (col === 'crewName') {
    const crewId = CREW_NAME_TO_ID.get(str);
    if (crewId) return CREW_I18N_EN[crewId]?.name ?? str;
  }
  if (col === 'qualification') {
    for (const meta of Object.values(CREW_I18N_EN)) {
      if (str.includes('带电') && meta.qualification.includes('Live-Line')) return meta.qualification;
      if (str.includes('电缆') && meta.qualification.includes('Cable')) return meta.qualification;
      if (str.includes('自动化') && meta.qualification.includes('DA Switchgear')) return meta.qualification;
      if (str.includes('乙级') && meta.qualification.includes('Maintenance')) return meta.qualification;
    }
  }
  if (col === 'partName') {
    const partId = PART_NAME_TO_ID.get(str);
    if (partId) return PART_I18N_EN[partId]?.name ?? str;
  }
  if (col === 'hubName') {
    const hubId = HUB_NAME_TO_ID.get(str);
    if (hubId) return V2G_HUB_I18N_EN[hubId] ?? str;
  }
  return str;
}

export function formatShaclViolationMessage(violation: ShaclViolation, locale: Locale): string {
  if (locale === 'zh' && violation.message) {
    return violation.message;
  }
  const cleanShape = violation.source_shape.split(/[#/:]/).pop() ?? violation.source_shape;
  const cleanPath = violation.result_path.split(/[#/:]/).pop() ?? violation.result_path;
  const code = violation.rule_code ?? `${cleanShape}.${cleanPath}`;
  const key = `rule.${code}` as GridMessageKey;
  const translated = tGrid(locale, key);
  if (translated !== key) {
    return translated;
  }
  return violation.message || `${cleanShape} (${cleanPath})`;
}

export function formatActionTarget(
  result: ActionResult,
  locale: Locale,
  snapshot?: GridSnapshot | null,
): string {
  if (locale === 'zh') return result.target;
  const params = result.receipt_params ?? {};

  if (result.action_type === 'switch_tie_line') {
    const lineId = Number(params.line_id ?? NaN);
    if (Number.isFinite(lineId) && TIE_LINE_I18N_EN[lineId]) {
      return TIE_LINE_I18N_EN[lineId];
    }
    const tieId = ZH_LINE_TO_ID[result.target];
    if (tieId !== undefined) return TIE_LINE_I18N_EN[tieId] ?? result.target;
    return result.target;
  }

  if (result.action_type === 'shed_noncritical_load') {
    const busId = Number(params.bus_id ?? NaN);
    if (Number.isFinite(busId) && BUS_I18N_EN[busId]) {
      return `${BUS_I18N_EN[busId].name} (${BUS_I18N_EN[busId].customerName})`;
    }
    const found = snapshot?.buses.find((b) => result.target.includes(b.name));
    if (found && BUS_I18N_EN[found.bus_id]) {
      return `${BUS_I18N_EN[found.bus_id].name} (${BUS_I18N_EN[found.bus_id].customerName})`;
    }
    return result.target;
  }

  if (result.action_type === 'dispatch_maintenance_order') {
    const crewId = String(params.crew_id ?? '');
    const crewLabel = (crewId && CREW_I18N_EN[crewId]?.name) || String(params.crew_name ?? '');
    const orderId = String(params.order_id ?? '');
    if (orderId && crewLabel) return `${orderId} (${crewLabel})`;
    const partId = String(params.part_id ?? '');
    const partLabel = (partId && PART_I18N_EN[partId]?.name) || 'No spare part';
    if (crewLabel) return `${crewLabel} / ${partLabel}`;
    return result.target;
  }

  if (result.action_type === 'dispatch_v2g_discharge') {
    const hubId = String(params.hub_id ?? '');
    const hubLabel = (hubId && V2G_HUB_I18N_EN[hubId]) || result.target;
    const busId = Number(params.bus_id ?? NaN);
    const soc = Number(params.soc_percent ?? NaN);
    if (result.committed && Number.isFinite(busId)) {
      return `${hubLabel} (B${String(busId).padStart(2, '0')})`;
    }
    if (!result.committed && Number.isFinite(soc)) {
      return `${hubLabel} (SOC ${soc.toFixed(1)}%)`;
    }
    return hubLabel;
  }

  return result.target;
}

export function formatActionReceiptMessage(
  result: ActionResult,
  locale: Locale,
  runtimeMode: RuntimeMode,
  snapshot?: GridSnapshot | null,
): string {
  const suffix = runtimeMode === 'browser' ? 'browser' : 'http';
  const params = result.receipt_params ?? {};
  const target = formatActionTarget(result, locale, snapshot);

  if (result.action_type === 'switch_tie_line') {
    if (!result.committed) {
      return tGrid(locale, `receipt.switch_tie_line.REJECTED_SHACL.${suffix}`);
    }
    const isClose = params.close !== false && params.close !== 'false';
    const key: GridMessageKey = isClose
      ? `receipt.switch_tie_line.COMMITTED.close.${suffix}`
      : `receipt.switch_tie_line.COMMITTED.open.${suffix}`;
    return tGrid(locale, key, { target });
  }

  if (result.action_type === 'shed_noncritical_load') {
    if (!result.committed) {
      return tGrid(locale, `receipt.shed_noncritical_load.REJECTED_SHACL.${suffix}`);
    }
    const mwVal = Number(params.shed_mw ?? 0.35);
    return tGrid(locale, `receipt.shed_noncritical_load.COMMITTED.${suffix}`, {
      target,
      mw: Number.isFinite(mwVal) ? mwVal.toFixed(2) : '0.35',
    });
  }

  if (result.action_type === 'dispatch_maintenance_order') {
    if (!result.committed) {
      return tGrid(locale, `receipt.dispatch_maintenance_order.REJECTED_SHACL.${suffix}`);
    }
    const crewId = String(params.crew_id ?? '');
    const crewName =
      locale === 'en'
        ? (crewId && CREW_I18N_EN[crewId]?.name) || String(params.crew_name ?? 'Crew')
        : String(params.crew_name ?? crewId);
    const orderId = String(params.order_id ?? result.prov?.entity_uri.split('/').pop() ?? 'WO');
    return tGrid(locale, `receipt.dispatch_maintenance_order.COMMITTED.${suffix}`, {
      orderId,
      crewName,
    });
  }

  if (result.action_type === 'dispatch_v2g_discharge') {
    if (!result.committed) {
      return tGrid(locale, `receipt.dispatch_v2g_discharge.REJECTED_SHACL.${suffix}`);
    }
    const mwVal = Number(params.discharge_mw ?? result.simulated_metrics.requested_discharge_mw ?? 0.35);
    const vmVal = Number(params.bus_vm_pu_after ?? result.simulated_metrics.bus_vm_pu_after ?? 0.98);
    const hubId = String(params.hub_id ?? result.simulated_metrics.hub_id ?? '');
    const hubName =
      locale === 'en'
        ? (hubId && V2G_HUB_I18N_EN[hubId]) || target
        : String(result.simulated_metrics.hub_name ?? target);
    return tGrid(locale, `receipt.dispatch_v2g_discharge.COMMITTED.${suffix}`, {
      target: hubName,
      mw: mwVal.toFixed(2),
      vmPu: vmVal.toFixed(4),
    });
  }

  return result.message;
}

/**
 * Read-only display projection of an immutable PROV-O operation record.
 * NEVER mutates `op` or any signed payload fields hashed by `computeProvEntryHash`.
 */
export function formatProvSummary(
  op: ProvRecord,
  locale: Locale,
  snapshot?: GridSnapshot | null,
): string {
  const payload = op.payload ?? {};
  const after = op.after_state ?? {};

  if (op.action_type === 'switch_tie_line') {
    const lineId = Number(payload.line_id ?? after.line_id ?? NaN);
    const lineLabel = Number.isFinite(lineId)
      ? locale === 'en'
        ? (TIE_LINE_I18N_EN[lineId] ?? `TIE-${lineId}`)
        : (snapshot?.lines.find((l) => l.line_id === lineId)?.name ?? `TIE-${lineId}`)
      : op.entity_uri.split('/').pop() ?? 'TIE';
    const isClose = payload.close !== false && after.is_closed !== false;
    const simMetrics = after.simulated_metrics as { max_loading_percent?: number } | undefined;
    const maxLoad = simMetrics?.max_loading_percent;
    if (locale === 'en') {
      return isClose
        ? `Closed ${lineLabel}${maxLoad !== undefined ? ` (peak ${Number(maxLoad).toFixed(2)}%)` : ''}`
        : `Opened ${lineLabel}`;
    }
    return isClose
      ? `合环转供 ${lineLabel}${maxLoad !== undefined ? `（最高负载 ${Number(maxLoad).toFixed(2)}%）` : ''}`
      : `断开联络开关 ${lineLabel}`;
  }

  if (op.action_type === 'shed_noncritical_load') {
    const busId = Number(payload.bus_id ?? after.bus_id ?? NaN);
    const shedMw = Number(payload.shed_mw ?? 0);
    const customer = Number.isFinite(busId)
      ? locale === 'en'
        ? (BUS_I18N_EN[busId]?.customerName ?? `Bus B${busId}`)
        : (snapshot?.buses.find((b) => b.bus_id === busId)?.customer_name ?? `B${busId}`)
      : op.entity_uri.split('/').pop() ?? 'Bus';
    return locale === 'en'
      ? `Shed ${shedMw.toFixed(2)} MW at ${customer}`
      : `有序削峰 ${customer} -${shedMw.toFixed(2)} MW`;
  }

  if (op.action_type === 'dispatch_maintenance_order') {
    const orderId = String(after.order_id ?? op.entity_uri.split('/').pop() ?? 'WO');
    const crewId = String(payload.crew_id ?? after.crew_id ?? '');
    const crewName =
      locale === 'en'
        ? (crewId && CREW_I18N_EN[crewId]?.name) || crewId
        : (snapshot?.crews.find((c) => c.crew_id === crewId)?.name ?? crewId);
    return locale === 'en'
      ? `Dispatched ${orderId} to ${crewName}`
      : `派发抢修工单 ${orderId} 至 ${crewName}`;
  }

  if (op.action_type === 'dispatch_v2g_discharge') {
    const hubId = String(payload.hub_id ?? after.hub_id ?? op.entity_uri.split('/').pop() ?? 'V2G');
    const mw = Number(payload.discharge_mw ?? after.current_discharge_mw ?? 0);
    const hubLabel =
      locale === 'en'
        ? (V2G_HUB_I18N_EN[hubId] ?? hubId)
        : (snapshot?.v2g_hubs.find((h) => h.hub_id === hubId)?.name ?? hubId);
    return locale === 'en'
      ? `V2G discharge ${hubLabel} +${mw.toFixed(2)} MW`
      : `V2G 反向放电 ${hubLabel} +${mw.toFixed(2)} MW`;
  }

  if (op.action_type === 'rollback' || op.action_type === 'rollback_operation') {
    const targetId = String(payload.rollback_target_op_id ?? op.parent_op_id ?? '');
    return locale === 'en'
      ? `Verified row versions & rolled back ${targetId}`
      : `核对行版本并撤回操作 ${targetId}`;
  }

  if (op.action_type === 'evolve_ontology') {
    const fromVer = String(payload.from_version ?? 'v1.0');
    const toVer = String(payload.to_version ?? op.semantic_version);
    return locale === 'en'
      ? `Atomic semantic catalog switch: ${fromVer} -> ${toVer}`
      : `语义本体在线原子切换：${fromVer} -> ${toVer}`;
  }

  if (op.action_type === 'demo_reset') {
    const targetVer = payload.target_version ? String(payload.target_version) : null;
    if (locale === 'en') {
      return targetVer
        ? `Reset grid baseline & switched to ${targetVer} (audit chain preserved)`
        : 'Reset grid baseline (audit chain preserved)';
    }
    return targetVer
      ? `演练复位至健康基态并切回 ${targetVer}（保留审计链）`
      : '演练复位至健康基态（保留全部审计链）';
  }

  return op.action_type;
}

export function formatRuntimeError(rawError: string | null, locale: Locale): string | null {
  if (!rawError) return null;
  if (locale === 'zh') return rawError;

  if (rawError.includes('行版本冲突')) return tGrid('en', 'error.rowVersionConflict');
  if (rawError.includes('纯前端静态模式')) return tGrid('en', 'error.staticFreeSparql');
  if (rawError.includes('v1.1') && rawError.includes('反向放电')) return tGrid('en', 'error.v11Required');
  if (rawError.includes('v2g_charging_hubs') && rawError.includes('尚未')) {
    return tGrid('en', 'error.v2gTableMissing');
  }
  if (rawError.includes('尚未通过') && rawError.includes('v1.1')) {
    return tGrid('en', 'error.v11GateRequired');
  }
  if (rawError.includes('已有操作正在执行')) return tGrid('en', 'error.actionInFlight');
  if (rawError.includes('撤回操作正在进行中')) return tGrid('en', 'error.rollbackInFlight');
  if (rawError.includes('版本热切正在进行中')) return tGrid('en', 'error.evolutionInFlight');
  if (rawError.includes('未找到预置查询')) return tGrid('en', 'error.presetNotFound');
  return rawError;
}
