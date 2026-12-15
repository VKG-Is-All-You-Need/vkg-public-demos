import type { Locale } from 'vkg-i18n';
import { normalizeShaclViolation } from '../api';
import type {
  ActionResponse,
  ProvOperation,
  Pump,
  RepairCrew,
  RuntimeMode,
  SensitiveFacility,
  ShaclViolation,
  Snapshot,
  StormwaterDrain,
  Valve,
  WaterNode,
  WaterPipe,
} from '../types';
import { type WaterMessageKey, tWater } from './dict';

export const ZONE_I18N_EN: Readonly<Record<string, string>> = {
  'ZONE-NORTH': 'North Water Plant & Edu Zone',
  'ZONE-CENTER': 'Central Hospital & CBD Zone',
  'ZONE-EAST': 'East Riverside Tech Zone',
  'ZONE-SOUTH': 'South Residential & Fire Zone',
};

export const NODE_I18N_EN: Readonly<Record<string, string>> = {
  'N-9': 'West Raw Water Reservoir',
  'N-2': 'North Hill Elevated Tank',
  'N-10': 'Plant Outlet Junction J10',
  'N-11': 'Northwest Ave Junction J11',
  'N-12': 'North Axis Junction J12',
  'N-13': 'North East-Lake Junction J13',
  'N-21': 'Central Hospital Junction J21',
  'N-22': 'Central Plaza Core Junction J22',
  'N-23': 'East Tech Park Junction J23',
  'N-31': 'South Fire Ave Junction J31',
  'N-32': 'South Bank Junction J32',
};

export const PIPE_I18N_EN: Readonly<Record<string, string>> = {
  'P-10': 'West Transmission Trunk P10',
  'P-110': 'Tank Balancing Connector P110',
  'P-11': 'North Loop West Trunk P11',
  'P-12': 'North Loop East Main P12',
  'P-111': 'West Vertical Trunk P111',
  'P-112': 'Central Axis Trunk P112',
  'P-113': 'East Loop Tie Bypass P113',
  'P-21': 'Central Ring Core Trunk P21',
  'P-22': 'East Ring Distribution Main P22',
  'P-121': 'South West Feeder Pipe P121',
  'P-122': 'South East Feeder Pipe P122',
  'P-31': 'South Loop Tie Pipe P31',
};

export const PIPE_MATERIAL_ZH_TO_EN: Readonly<Record<string, string>> = {
  '球墨铸铁 DN450': 'Ductile Iron DN450',
  '钢管 DN450': 'Steel Pipe DN450',
  '球墨铸铁 DN350': 'Ductile Iron DN350',
  '球墨铸铁 DN250': 'Ductile Iron DN250',
  '球墨铸铁 DN300': 'Ductile Iron DN300',
  '球墨铸铁 DN200': 'Ductile Iron DN200',
  'PE100 DN150': 'PE100 DN150',
};

export const VALVE_I18N_EN: Readonly<Record<string, string>> = {
  'V-TRUNK-10': 'West Trunk Main Valve V10',
  'V-TRUNK-110': 'Tank Outlet Main Valve V110',
  'V-TRUNK-111': 'West Trunk Intake Valve V111',
  'V-TRUNK-112': 'Central Axis Intake Valve V112',
  'V-ISO-21A': 'Central Ring West Isolation Valve V21A',
  'V-ISO-21B': 'Central Ring East Isolation Valve V21B',
  'V-ISO-22': 'East Ring Isolation Valve V22',
  'V-BYP-113': 'East Loop Pressure Bypass Valve V113',
  'V-ISO-121': 'South West Isolation Valve V121',
  'V-ISO-122': 'South East Isolation Valve V122',
};

export const CREW_TEAM_ZH_TO_EN: Readonly<Record<string, string>> = {
  水厂调度一班: 'Water Plant Dispatch Team 1',
  主干管网运维班: 'Trunk Mains O&M Squad',
  城中阀门精控班: 'Central Precision Valve Team',
  城东阀门运维班: 'East Ring Valve Squad',
  城南应急运维班: 'South Emergency Valve Team',
};

export const PUMP_I18N_EN: Readonly<Record<string, string>> = {
  'PUMP-9': 'West Booster Pump Station #1',
};

export const FACILITY_I18N_EN: Readonly<Record<string, string>> = {
  'FAC-HOSP-01': 'Central General Hospital (Tier-1)',
  'FAC-HYD-01': 'Central Plaza Fire Hydrant #01',
  'FAC-SCH-01': 'City Experimental High School #1',
  'FAC-RES-01': 'Emerald Lake Residences',
  'FAC-HYD-02': 'South Ave Fire Hydrant #02',
  'FAC-RES-02': 'South Bank Garden Estate',
  'FAC-SCH-02': 'East Tech Primary School',
  'FAC-HYD-03': 'East Park Fire Hydrant #03',
  'FAC-HOSP-02': 'North Maternal & Child Hospital',
  'FAC-RES-03': 'East Lake Senior Living Community',
  'FAC-RES-04': 'Wenchang Court Apartments',
  'FAC-PLANT-01': 'West Central Water Treatment Plant',
};

export const CREW_I18N_EN: Readonly<Record<string, { name: string; specialty: string }>> = {
  'CREW-01': {
    name: 'Central Rapid Burst Crew #1',
    specialty: 'DN300+ Trunk Burst Repair',
  },
  'CREW-02': {
    name: 'South Lifeline Support Crew #3',
    specialty: 'Hospital & Hydrant Pressure',
  },
  'CREW-03': {
    name: 'North Mains Inspection Crew #2',
    specialty: 'Trunk Valve Electromechanical',
  },
  'CREW-04': {
    name: 'East Composite Repair Crew #4',
    specialty: 'Routine Leak Detection & Patrol',
  },
};

export const DRAIN_I18N_EN: Readonly<Record<string, string>> = {
  'DRAIN-01': 'Hospital North Stormwater Drain #01',
  'DRAIN-02': 'Central Plaza Low-Lying Drain #02',
  'DRAIN-03': 'High School West Gate Drain #03',
  'DRAIN-04': 'South Fire Ave Drain #04',
  'DRAIN-05': 'East Tech Riverside Drain #05',
  'DRAIN-06': 'North Hospital Gate Drain #06',
};

const ZH_ZONE_NAME_TO_ID: Readonly<Record<string, string>> = {
  城北水厂与科教片区: 'ZONE-NORTH',
  城中核心医疗商业片区: 'ZONE-CENTER',
  城东滨河科创片区: 'ZONE-EAST',
  城南安居与消防保障片区: 'ZONE-SOUTH',
};

const ZH_PIPE_NAME_TO_ID: Readonly<Record<string, string>> = {
  '西线输水主干管 P10': 'P-10',
  '水塔调蓄连接管 P110': 'P-110',
  '北环主干西段 P11': 'P-11',
  '北环主干东段 P12': 'P-12',
  '城西纵贯主干管 P111': 'P-111',
  '中轴纵贯主干管 P112': 'P-112',
  '城东环网联络管 P113': 'P-113',
  '中环核心配水主干 P21': 'P-21',
  '东环配水主干 P22': 'P-22',
  '城南西线配水管 P121': 'P-121',
  '城南东线配水管 P122': 'P-122',
  '南环联络配水管 P31': 'P-31',
};

const ZH_VALVE_NAME_TO_ID: Readonly<Record<string, string>> = {
  '西线主干总阀 V10': 'V-TRUNK-10',
  '水塔出流总阀 V110': 'V-TRUNK-110',
  '城西主干进水总阀 V111': 'V-TRUNK-111',
  '中轴主干进水总阀 V112': 'V-TRUNK-112',
  '中环主干西侧隔离阀 V21A': 'V-ISO-21A',
  '中环主干东侧隔离阀 V21B': 'V-ISO-21B',
  '东环联络隔离阀 V22': 'V-ISO-22',
  '城东环网保压旁路阀 V113': 'V-BYP-113',
  '城南西线隔离阀 V121': 'V-ISO-121',
  '城南东线隔离阀 V122': 'V-ISO-122',
};

const ZH_FACILITY_NAME_TO_ID: Readonly<Record<string, string>> = {
  市中心三甲医院: 'FAC-HOSP-01',
  '中环广场消防栓 #01': 'FAC-HYD-01',
  市实验第一中学: 'FAC-SCH-01',
  翠湖花园小区: 'FAC-RES-01',
  '城南大道消防栓 #02': 'FAC-HYD-02',
  南岸安居苑: 'FAC-RES-02',
  城东科创小学: 'FAC-SCH-02',
  '东环园区消防栓 #03': 'FAC-HYD-03',
  城北妇幼保健院: 'FAC-HOSP-02',
  东湖康养社区: 'FAC-RES-03',
  文昌雅苑小区: 'FAC-RES-04',
  西郊中心净水厂: 'FAC-PLANT-01',
};

const ZH_CREW_NAME_TO_ID: Readonly<Record<string, string>> = {
  城中突击抢修一队: 'CREW-01',
  城南应急保障三队: 'CREW-02',
  城北管网巡检二队: 'CREW-03',
  城东综合抢修四队: 'CREW-04',
};

const ZH_CREW_SPECIALTY_TO_ID: Readonly<Record<string, string>> = {
  'DN300+主干爆管抢修': 'CREW-01',
  消防与医院保压: 'CREW-02',
  主干阀门机电维护: 'CREW-03',
  常规管网测漏巡检: 'CREW-04',
};

const ZH_DRAIN_NAME_TO_ID: Readonly<Record<string, string>> = {
  '中环医院北侧雨水井 #01': 'DRAIN-01',
  '中环广场低洼排水井 #02': 'DRAIN-02',
  '实验中学西门排水井 #03': 'DRAIN-03',
  '城南消防大道排水井 #04': 'DRAIN-04',
  '城东科创河岸排水井 #05': 'DRAIN-05',
  '城北妇幼院门前排水井 #06': 'DRAIN-06',
};

export function formatZoneName(zoneId: string, rawName: string, locale: Locale): string {
  if (locale === 'en') return ZONE_I18N_EN[zoneId] ?? rawName;
  return rawName;
}

export function formatNodeName(node: Pick<WaterNode, 'node_id' | 'name'>, locale: Locale): string {
  if (locale === 'en') return NODE_I18N_EN[node.node_id] ?? node.name;
  return node.name;
}

export function formatPipeName(pipe: Pick<WaterPipe, 'pipe_id' | 'name'>, locale: Locale): string {
  if (locale === 'en') return PIPE_I18N_EN[pipe.pipe_id] ?? pipe.name;
  return pipe.name;
}

export function formatPipeMaterial(material: string, locale: Locale): string {
  if (locale === 'zh') return material;
  if (PIPE_MATERIAL_ZH_TO_EN[material]) return PIPE_MATERIAL_ZH_TO_EN[material];
  return material
    .replace('球墨铸铁', 'Ductile Iron')
    .replace('钢管', 'Steel Pipe');
}

export function formatValveName(valve: Pick<Valve, 'valve_id' | 'name'>, locale: Locale): string {
  if (locale === 'en') return VALVE_I18N_EN[valve.valve_id] ?? valve.name;
  return valve.name;
}

export function formatValveTeam(team: string, locale: Locale): string {
  if (locale === 'en') return CREW_TEAM_ZH_TO_EN[team] ?? team;
  return team;
}

export function formatPumpName(pump: Pick<Pump, 'pump_id' | 'name'>, locale: Locale): string {
  if (locale === 'en') return PUMP_I18N_EN[pump.pump_id] ?? pump.name;
  return pump.name;
}

export function formatFacilityName(
  fac: Pick<SensitiveFacility, 'facility_id' | 'name'>,
  locale: Locale,
): string {
  if (locale === 'en') return FACILITY_I18N_EN[fac.facility_id] ?? fac.name;
  return fac.name;
}

export function formatCrewName(
  crew: Pick<RepairCrew, 'crew_id' | 'name'>,
  locale: Locale,
): string {
  if (locale === 'en') return CREW_I18N_EN[crew.crew_id]?.name ?? crew.name;
  return crew.name;
}

export function formatCrewSpecialty(
  crew: Pick<RepairCrew, 'crew_id' | 'specialty'>,
  locale: Locale,
): string {
  if (locale === 'en') return CREW_I18N_EN[crew.crew_id]?.specialty ?? crew.specialty;
  return crew.specialty;
}

export function formatDrainName(
  drain: Pick<StormwaterDrain, 'drain_id' | 'name'>,
  locale: Locale,
): string {
  if (locale === 'en') return DRAIN_I18N_EN[drain.drain_id] ?? drain.name;
  return drain.name;
}

const FACILITY_TYPE_LABELS: Readonly<Record<string, { zh: string; en: string }>> = {
  hospital: { zh: '三甲医院', en: 'Hospital' },
  school: { zh: '学校', en: 'School' },
  fire_hydrant: { zh: '消防栓', en: 'Fire Hydrant' },
  residential: { zh: '居民区', en: 'Residential' },
  water_plant: { zh: '净水厂', en: 'Water Plant' },
};

export function formatFacilityType(ftype: string, locale: Locale): string {
  return FACILITY_TYPE_LABELS[ftype]?.[locale] ?? ftype;
}

const VALVE_ROLE_LABELS: Readonly<Record<string, { zh: string; en: string }>> = {
  trunk_main: { zh: '主干总阀', en: 'Trunk Main' },
  isolation: { zh: '精准隔离阀', en: 'Isolation' },
  bypass: { zh: '保压旁路阀', en: 'Bypass' },
};

export function formatValveRole(role: string, locale: Locale): string {
  return VALVE_ROLE_LABELS[role]?.[locale] ?? role;
}

const PIPE_CLASS_LABELS: Readonly<Record<string, { zh: string; en: string }>> = {
  trunk: { zh: '输配主干', en: 'Trunk Main' },
  distribution: { zh: '片区配水管', en: 'Distribution' },
  bypass: { zh: '环网联络管', en: 'Bypass Tie' },
};

export function formatPipeClass(cls: string, locale: Locale): string {
  return PIPE_CLASS_LABELS[cls]?.[locale] ?? cls;
}

const NODE_TYPE_LABELS: Readonly<Record<string, { zh: string; en: string }>> = {
  junction: { zh: '管网节点', en: 'Junction' },
  reservoir: { zh: '原水取水库', en: 'Reservoir' },
  tank: { zh: '调蓄水塔', en: 'Elevated Tank' },
};

export function formatNodeType(nodeType: string, locale: Locale): string {
  return NODE_TYPE_LABELS[nodeType]?.[locale] ?? nodeType;
}

const STATUS_LABELS: Readonly<Record<string, { zh: string; en: string }>> = {
  OPEN: { zh: '开启', en: 'OPEN' },
  CLOSED: { zh: '已关闭', en: 'CLOSED' },
  BURST: { zh: '爆管漏水', en: 'BURST' },
  ACTIVE: { zh: '爆管告警中', en: 'ACTIVE' },
  ISOLATED: { zh: '已关阀隔离', en: 'ISOLATED' },
  RESOLVED: { zh: '已修复', en: 'RESOLVED' },
  IDLE: { zh: '空闲待命', en: 'IDLE' },
  DISPATCHED: { zh: '已派单出动', en: 'DISPATCHED' },
  ON_SITE: { zh: '现场巡检中', en: 'ON_SITE' },
  NORMAL: { zh: '正常', en: 'NORMAL' },
  LOW_PRESSURE: { zh: '低压预警', en: 'LOW_PRESSURE' },
  CRITICAL: { zh: '严重失压', en: 'CRITICAL' },
  WARNING: { zh: '液位预警', en: 'WARNING' },
  FLOOD_ALERT: { zh: '内涝告警', en: 'FLOOD_ALERT' },
  RUNNING: { zh: '正常运转', en: 'RUNNING' },
  BOOSTED: { zh: '增压运行中', en: 'BOOSTED' },
  STOPPED: { zh: '已停机', en: 'STOPPED' },
};

export function formatStatusLabel(status: string, locale: Locale): string {
  return STATUS_LABELS[status]?.[locale] ?? status;
}

export function formatActionTypeLabel(actionType: string, locale: Locale): string {
  const key = `audit.action.${actionType}` as WaterMessageKey;
  const translated = tWater(locale, key);
  return translated !== key ? translated : actionType;
}

export function formatEntityNameFromShacl(
  v: Pick<ShaclViolation, 'entity_id' | 'entity_name'>,
  locale: Locale,
  snapshot?: Snapshot | null,
): string {
  if (locale === 'zh') return v.entity_name;
  const id = v.entity_id;
  if (FACILITY_I18N_EN[id]) return FACILITY_I18N_EN[id];
  if (NODE_I18N_EN[id]) return NODE_I18N_EN[id];
  if (PUMP_I18N_EN[id]) return PUMP_I18N_EN[id];
  if (CREW_I18N_EN[id]) return CREW_I18N_EN[id].name;
  if (DRAIN_I18N_EN[id]) return DRAIN_I18N_EN[id];
  if (VALVE_I18N_EN[id]) return VALVE_I18N_EN[id];
  if (PIPE_I18N_EN[id]) return PIPE_I18N_EN[id];
  const fac = snapshot?.facilities.find((f) => f.facility_id === id);
  if (fac) return formatFacilityName(fac, 'en');
  if (/^N-\d+/i.test(id)) return `Junction ${id}`;
  const facId = ZH_FACILITY_NAME_TO_ID[v.entity_name];
  if (facId && FACILITY_I18N_EN[facId]) return FACILITY_I18N_EN[facId];
  const crewId = ZH_CREW_NAME_TO_ID[v.entity_name];
  if (crewId && CREW_I18N_EN[crewId]) return CREW_I18N_EN[crewId].name;
  return id || v.entity_name;
}

export function formatPresetTitle(queryId: string, fallbackTitle: string, locale: Locale): string {
  const key = `query.preset.${queryId}.title` as WaterMessageKey;
  const translated = tWater(locale, key);
  return translated !== key ? translated : fallbackTitle;
}

export function formatPresetSubtitle(
  queryId: string,
  fallbackSubtitle: string,
  locale: Locale,
): string {
  const key = `query.preset.${queryId}.subtitle` as WaterMessageKey;
  const translated = tWater(locale, key);
  return translated !== key ? translated : fallbackSubtitle;
}

export function formatQueryCellValue(
  col: string,
  val: unknown,
  locale: Locale,
  snapshot?: Snapshot | null,
): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'boolean') {
    if (locale === 'en') return val ? 'true' : 'false';
    return val ? '是' : '否';
  }
  const str = String(val);
  if (locale === 'zh') return str;

  if (col === 'facilityName') {
    const fid = ZH_FACILITY_NAME_TO_ID[str];
    if (fid && FACILITY_I18N_EN[fid]) return FACILITY_I18N_EN[fid];
    const m = snapshot?.facilities.find((f) => f.name === str);
    if (m) return formatFacilityName(m, 'en');
  }
  if (col === 'facilityType') {
    return formatFacilityType(str, 'en');
  }
  if (col === 'valveName') {
    const vid = ZH_VALVE_NAME_TO_ID[str];
    if (vid && VALVE_I18N_EN[vid]) return VALVE_I18N_EN[vid];
    const m = snapshot?.valves.find((v) => v.name === str);
    if (m) return formatValveName(m, 'en');
  }
  if (col === 'valveRole') {
    return formatValveRole(str, 'en');
  }
  if (col === 'crewTeam') {
    return CREW_TEAM_ZH_TO_EN[str] ?? str;
  }
  if (col === 'crewName') {
    const cid = ZH_CREW_NAME_TO_ID[str];
    if (cid && CREW_I18N_EN[cid]) return CREW_I18N_EN[cid].name;
    const m = snapshot?.crews.find((c) => c.name === str);
    if (m) return formatCrewName(m, 'en');
  }
  if (col === 'specialty') {
    const cid = ZH_CREW_SPECIALTY_TO_ID[str];
    if (cid && CREW_I18N_EN[cid]) return CREW_I18N_EN[cid].specialty;
  }
  if (col === 'zoneName') {
    const zid = ZH_ZONE_NAME_TO_ID[str];
    if (zid && ZONE_I18N_EN[zid]) return ZONE_I18N_EN[zid];
  }
  if (col === 'pipeName') {
    const pid = ZH_PIPE_NAME_TO_ID[str];
    if (pid && PIPE_I18N_EN[pid]) return PIPE_I18N_EN[pid];
    const m = snapshot?.pipes.find((p) => p.name === str);
    if (m) return formatPipeName(m, 'en');
  }
  if (col === 'drainName') {
    const did = ZH_DRAIN_NAME_TO_ID[str];
    if (did && DRAIN_I18N_EN[did]) return DRAIN_I18N_EN[did];
    const m = snapshot?.drains.find((d) => d.name === str);
    if (m) return formatDrainName(m, 'en');
  }
  if (col === 'status' || col === 'drainStatus') {
    return STATUS_LABELS[str]?.en ?? str;
  }
  return str;
}

export function formatActionReceiptMessage(
  res: ActionResponse,
  locale: Locale,
  runtimeMode: RuntimeMode = 'browser',
): string {
  const modeSuffix = runtimeMode === 'http' ? 'http' : 'browser';
  const key: WaterMessageKey = res.accepted
    ? (`receipt.accepted.${modeSuffix}` as WaterMessageKey)
    : (`receipt.rejected.${modeSuffix}` as WaterMessageKey);
  return tWater(locale, key);
}

export function formatShaclViolationMessage(v: ShaclViolation, locale: Locale): string {
  const normalized = v.rule_code ? v : normalizeShaclViolation(v);
  const key = `rule.${normalized.rule_code}` as WaterMessageKey;
  const translated = tWater(locale, key);
  if (translated !== key) {
    return translated;
  }
  return v.message || `${normalized.source_shape} (${normalized.result_path})`;
}

export function formatSwitchDuration(seconds: number, locale: Locale): string {
  if (seconds < 1) {
    return tWater(locale, 'duration.ms', { ms: Math.max(1, Math.round(seconds * 1000)) });
  }
  return tWater(locale, 'duration.sec', { sec: seconds.toFixed(1) });
}

/**
 * Pure read-only display projection of an immutable PROV-O operation record.
 * NEVER mutates `op` or any signed payload fields hashed by `computeProvEntryHash`.
 */
export function formatProvSummary(
  op: ProvOperation,
  locale: Locale,
  snapshot?: Snapshot | null,
): string {
  const isEn = locale === 'en';
  const targets = op.target_entities ?? {};
  const after = op.after_state ?? {};

  switch (op.action_type) {
    case 'seed_baseline':
      return isEn
        ? 'Initialized EPANET Net1.inp baseline hydraulics & PostGIS multi-schema spatial base'
        : '初始化 EPANET Net1.inp 基准工况与 PostGIS 多 Schema 空间底座';

    case 'inject_burst': {
      const pipeId = String(targets.pipe_id ?? 'P-21');
      const leakLps = Number(after.leak_flow_lps ?? 0);
      const dropM = Number(after.max_pressure_drop_m ?? 0);
      return isEn
        ? `Injected pipe burst at ${pipeId} (leakage ${leakLps.toFixed(1)} L/s, max drop -${dropM.toFixed(1)} mH₂O)`
        : `注入 ${pipeId} 爆管险情（漏损 ${leakLps.toFixed(1)} L/s，最大压降 -${dropM.toFixed(1)} mH₂O）`;
    }

    case 'close_valves': {
      const valves = Array.isArray(targets.valve_ids)
        ? (targets.valve_ids as string[]).join(', ')
        : '';
      const leakLps = Number(after.leak_flow_lps ?? 0);
      return isEn
        ? `Valve control${valves ? ` [${valves}]` : ''} (leakage ${leakLps.toFixed(1)} L/s)`
        : `阀门调度${valves ? ` [${valves}]` : ''}（漏损 ${leakLps.toFixed(1)} L/s）`;
    }

    case 'adjust_pump_boost': {
      const pumpId = String(targets.pump_id ?? 'PUMP-9');
      const speed = Number(targets.pump_speed_multiplier ?? 1.0);
      return isEn
        ? `Adjusted ${pumpId} speed to ${speed.toFixed(2)}x`
        : `调节主泵 ${pumpId} 倍率至 ${speed.toFixed(2)}x`;
    }

    case 'dispatch_repair_crew': {
      const crewId = String(targets.crew_id ?? 'CREW-01');
      const crewObj = snapshot?.crews.find((c) => c.crew_id === crewId);
      const crewLabel = crewObj
        ? formatCrewName(crewObj, locale)
        : isEn
          ? (CREW_I18N_EN[crewId]?.name ?? crewId)
          : crewId;
      return isEn ? `Dispatched ${crewLabel}` : `应急派单抢修 ${crewLabel}`;
    }

    case 'emergency_bundle': {
      const valves = Array.isArray(targets.valve_ids)
        ? (targets.valve_ids as string[]).join('/')
        : 'V-ISO-21A/B';
      const speed = targets.pump_speed_multiplier ? `${Number(targets.pump_speed_multiplier).toFixed(2)}x` : '';
      const crewId = targets.crew_id ? String(targets.crew_id) : '';
      const leakLps = Number(after.leak_flow_lps ?? 0);
      const minP = Number(after.min_junction_pressure_m ?? 0);
      return isEn
        ? `Targeted isolation [${valves}]${speed ? ` + pump ${speed}` : ''}${crewId ? ` + ${crewId}` : ''} (leak ${leakLps.toFixed(1)} L/s, min ${minP.toFixed(1)} mH₂O)`
        : `精准隔离 [${valves}]${speed ? ` + 主泵 ${speed}` : ''}${crewId ? ` + ${crewId}` : ''}（漏损 ${leakLps.toFixed(1)} L/s，最低水压 ${minP.toFixed(1)} mH₂O）`;
    }

    case 'rollback': {
      const targetId = String(op.rolled_back_of ?? targets.rolled_back_of ?? '');
      return isEn
        ? `Verified row versions & rolled back ${targetId}`
        : `行版本校验通过并一键撤回 ${targetId}，水力工况已恢复`;
    }

    case 'evolve_apply':
    case 'evolve_rollback': {
      const fromVer = String(targets.from_version ?? 'v1.0');
      const toVer = String(targets.to_version ?? after.active_version ?? 'v1.1');
      return isEn
        ? `Atomic semantic version switch: ${fromVer} -> ${toVer}`
        : `动态本体版本原子热切：${fromVer} → ${toVer}`;
    }

    case 'demo_reset': {
      const targetVer = String(targets.target_version ?? after.active_version ?? 'v1.0');
      return isEn
        ? `Reset operational baseline to ${targetVer} (PROV-O SHA-256 chain preserved)`
        : `复位业务工况至 ${targetVer} 基准状态（保留历史 PROV-O SHA-256 哈希链）`;
    }

    default:
      return op.action_type;
  }
}

export function formatRuntimeError(rawError: string | null, locale: Locale): string | null {
  if (!rawError) return null;
  if (locale === 'zh') {
    if (rawError.includes('not supported in active semantic version')) {
      return tWater('zh', 'error.v11NotSupported');
    }
    if (rawError.includes('Row version conflict')) {
      return tWater('zh', 'error.rowVersionConflict');
    }
    if (rawError.includes('has already been rolled back')) {
      return tWater('zh', 'error.alreadyRolledBack');
    }
    if (rawError.includes('Audit operation not found')) {
      return tWater('zh', 'error.opNotFound');
    }
    if (rawError.includes('does not exist yet') || rawError.includes('not provisioned yet')) {
      return tWater('zh', 'error.hydroMissing');
    }
    return rawError;
  }

  if (rawError.includes('纯前端静态模式') || rawError.includes('HTTP 后端模式')) {
    return tWater('en', 'error.staticFreeSparql');
  }
  if (rawError.includes('not supported in active semantic version')) {
    return tWater('en', 'error.v11NotSupported');
  }
  if (rawError.includes('Row version conflict') || rawError.includes('行版本冲突')) {
    return tWater('en', 'error.rowVersionConflict');
  }
  if (rawError.includes('has already been rolled back')) {
    return tWater('en', 'error.alreadyRolledBack');
  }
  if (rawError.includes('Audit operation not found')) {
    return tWater('en', 'error.opNotFound');
  }
  if (rawError.includes('接入新数据源') || rawError.includes('not provisioned yet')) {
    return tWater('en', 'error.hydroMissing');
  }
  if (rawError.includes('正在执行')) {
    return tWater('en', 'error.actionInProgress');
  }
  return rawError;
}
