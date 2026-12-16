import { sha256Hex } from 'vkg-browser-runtime/provChain';
import type { PgTransaction } from 'vkg-browser-runtime/pgRuntime';
import {
  CITY_SEMANTIC_BUNDLES,
  type CityQueryId,
  type CitySemanticBundle,
  type ClassCatalogEntry,
} from './semanticBundles';

export const packIds = [
  'hydro_flood_v11',
  'er_capacity_api',
  'tidal_hotspot_view',
  'red_alert_guardrails',
] as const;
export type PackId = (typeof packIds)[number];
export const [HYDRO, ER, TIDAL, RED] = packIds;
export const baselinePolicy = { greenMin: 15, floodAlert: 22 };
type Copy = {
  title: string;
  subtitle: string;
  triggerSummary: string;
  /** The decision the pack serves, phrased as the presenter would ask it. */
  question: string;
  /** Why the existing model could not answer the question. */
  businessBackground: string;
  /** The modeling choice and the reason for it. */
  whatChanged: string;
  /** The most obvious alternative, asked as a question, and why it falls short. */
  objection: string;
  answer: string;
  impactMetrics: string;
};
/** One row of the source field → mapping → ontology term table. */
export interface MappingRow {
  source: string;
  zh: string;
  en: string;
  term: string;
}
export interface EvolutionPack {
  id: PackId;
  code: string;
  category: 'source' | 'requirement';
  dependencies: PackId[];
  zh: Copy;
  en: Copy;
  mapping: MappingRow[];
  addedSources: string[];
  addedClasses: string[];
  addedEdges: string[];
  addedMappings: string[];
  modifiedRules: string[];
  addedQueries: CityQueryId[];
  addedCapabilities: string[];
  affectedEntityKeys: string[];
  ingestion?: 'hydro' | 'rest';
  policy?: Partial<typeof baselinePolicy>;
}
export const packs: Record<PackId, EvolutionPack> = {
  [HYDRO]: {
    id: HYDRO,
    code: '1A',
    category: 'source',
    dependencies: [],
    ingestion: 'hydro',
    zh: {
      title: '涵洞水深：估算还是实测',
      subtitle: 'MQTT 读数 · v1.1',
      triggerSummary: '接入水位计 FS-01',
      question: '暴雨里，医院西涵洞还能过车吗？',
      businessBackground:
        '这段路是医院的急救通道，水深超过 35 cm 就要封路。原来的水深按雨量估算，算偏了要么封早，要么封晚。',
      whatChanged:
        '新增「水位计」和「水位读数」两类，设备和每次读数分开记。道路上的估算值保留，两者放在一起，能看出是水真涨了还是设备出了问题。',
      objection: '为什么不直接把道路水深换成实测值？',
      answer: '只有四段低洼路装了水位计，其他路还靠估算；设备离线或维护时也得用估算。',
      impactMetrics: '4 个水位计 · 道路估算保留 · 建议泵站功率 90% → 92%',
    },
    en: {
      title: 'Underpass depth: estimate or gauge',
      subtitle: 'MQTT readings · v1.1',
      triggerSummary: 'Connect gauge FS-01',
      question: 'In heavy rain, can cars still get through the hospital’s west underpass?',
      businessBackground:
        'This is the hospital’s ambulance route, closed above 35 cm. Its depth was estimated from rain, so errors close it too early or too late.',
      whatChanged:
        'Two new classes separate the gauge from its readings. The road keeps its estimate, so rising water and a faulty gauge look different.',
      objection: 'Why not replace the road’s depth with the gauge reading?',
      answer: 'Only four low roads have gauges, and a gauge under maintenance leaves only the estimate.',
      impactMetrics: 'Four gauges · road estimate kept · suggested pump power 90% → 92%',
    },
    mapping: [
      {
        source: 'flood_sensors.road_id · linked_pump_id',
        zh: 'FS-01 连到医院西路段和 1 号泵',
        en: 'FS-01 linked to the hospital’s west road and pump 1',
        term: 'monitorsRoad · linkedPump',
      },
      {
        source: 'flood_readings.depth_cm',
        zh: '每条读数按设备和时间生成一个实例',
        en: 'One observation per gauge and time',
        term: ':FloodReading waterDepthCm',
      },
      {
        source: 'gis.roads.flood_depth_cm',
        zh: '原样保留，用来和实测对照',
        en: 'Kept as is, compared with the gauge',
        term: ':RoadSegment floodDepthCm',
      },
    ],
    addedSources: ['hydro_ext'],
    addedClasses: [':FloodSensor', ':FloodReading'],
    addedEdges: ['monitorsRoad', 'linkedPump', 'madeBySensor'],
    addedMappings: ['hydro_ext.flood_sensors', 'hydro_ext.flood_readings'],
    modifiedRules: [],
    addedQueries: ['floodRiskCorridors'],
    addedCapabilities: ['evaluateFloodSensorGrid', 'dispatch_flood_sensor_pump'],
    affectedEntityKeys: ['flood_sensor:FS-01', 'pump:PUMP-01', 'edge:14', 'building:10'],
  },
  [ER]: {
    id: ER,
    code: '1B',
    category: 'source',
    dependencies: [],
    ingestion: 'rest',
    zh: {
      title: '急诊还能收吗',
      subtitle: '医院接口 · 本地模拟',
      triggerSummary: '接入市立医院余床',
      question: '救护车出发前，市立医院急诊还剩几张床？',
      businessBackground:
        '调度系统算得出救护车多久到院，却不知道急诊有没有空床。床位数只在医院自己的系统里。',
      whatChanged:
        '新增「急诊容量」，每次上报记一条：总床位、空床和上报时间。床位一天变好几次，建筑表一栋楼只有一行，所以不在建筑上加列。',
      objection: '为什么不在医院建筑上加一列空床数？',
      answer: '加一列只能存最新值，看不到 12 点和 18 点的差别，也没法按救护车出发的时刻去取。',
      impactMetrics: '每天 3 次上报 · 空床 = 总床位 − 占用',
    },
    en: {
      title: 'Can the ER take one more',
      subtitle: 'Hospital feed · local simulation',
      triggerSummary: 'Connect City Hospital’s bed count',
      question: 'Before the ambulance leaves, how many ER beds are free?',
      businessBackground:
        'Dispatch knows the ambulance ETA but not whether the ER has a free bed. That count lives in the hospital’s own system.',
      whatChanged:
        'A new ER capacity record keeps each report: total beds, free beds and time. Beds change several times a day, while Building has one row per building.',
      objection: 'Why not add a free-beds column to the hospital?',
      answer: 'A column holds only the latest value, so you can’t read the count as of the moment the ambulance leaves.',
      impactMetrics: 'Three reports a day · free = total − occupied',
    },
    mapping: [
      {
        source: '{facility_code, total_beds, occupied_beds}',
        zh: '医院编号 CH-ER 对到市立医院，空床 = 总床位 − 占用',
        en: 'Code CH-ER resolves to City Hospital; free = total − occupied',
        term: ':ErCapacity belongsTo :Hospital',
      },
      {
        source: 'observed_at (00:00 · 12:00 · 18:00)',
        zh: '查询时取当时之前最近的一次上报',
        en: 'At query time, take the latest report before now',
        term: 'observedAt',
      },
      {
        source: 'ops.entity_observations_ts · dispatch_eta_min',
        zh: '救护车到院时间与床位取同一时刻',
        en: 'Ambulance ETA read at the same instant as the beds',
        term: ':EmergencyVehicle',
      },
    ],
    addedSources: ['er_rest'],
    addedClasses: [':ErCapacity'],
    addedEdges: ['belongsTo'],
    addedMappings: ['evolution.er_capacity'],
    modifiedRules: [],
    addedQueries: ['erCapacity'],
    addedCapabilities: [],
    affectedEntityKeys: ['building:10', 'emergency:AMB-01'],
  },
  [TIDAL]: {
    id: TIDAL,
    code: '2A',
    category: 'requirement',
    dependencies: [],
    zh: {
      title: '晚高峰车从哪来',
      subtitle: '门禁 · 商户 · 交通',
      triggerSummary: '找出排队的来源',
      question: '18:15 梧桐路口排起长队，这些车是从哪来的？',
      businessBackground: '人事、商户和交通各有一份记录，没有一份能说明某个路口某半小时的车从哪来。',
      whatChanged:
        '新增「潮汐热点」：一个路段、一个路口、一个半小时，连上同时段下班的企业和路口附近有消费的商户。它同时连着五样东西，画不成两类之间的一条线，所以单独建类。',
      objection: '为什么不只看路口排队？',
      answer: '排队只说明已经堵了。把离场和消费放进同一个半小时，才知道该给哪个方向多放绿灯。',
      impactMetrics: '0 个新数据源 · 每路段每 30 分钟 1 条',
    },
    en: {
      title: 'Where rush-hour traffic comes from',
      subtitle: 'Access, sales and traffic',
      triggerSummary: 'Trace the queue',
      question: 'At 18:15 Parasol Junction backs up. Where are the cars coming from?',
      businessBackground:
        'HR, shops and traffic each keep records, but none says where a junction’s half-hour queue comes from.',
      whatChanged:
        'A new tidal hotspot joins one road, junction and half-hour with the companies whose staff left and nearby shops with sales. Five things can’t be one link between two classes.',
      objection: 'Why not just watch the queue?',
      answer: 'A queue only shows the jam. Exits and sales in the same half-hour show which direction needs more green.',
      impactMetrics: 'No new sources · one record per road every 30 minutes',
    },
    mapping: [
      {
        source: 'hr.access_events (kind = out)',
        zh: '按交通部门的离场走廊表归到路段，每 30 分钟计数',
        en: 'Mapped to a road by the traffic corridor table, per 30 min',
        term: 'departures → :Company',
      },
      {
        source: 'commerce.member_purchases',
        zh: '只计路口 160 m 内的商户，每 30 分钟计数',
        en: 'Shops within 160 m of the junction, per 30 min',
        term: 'shopVisits → :Shop',
      },
      {
        source: 'ops.entity_observations_ts (queue, speed)',
        zh: '已是每 30 分钟一条，按路口和路段取平均',
        en: 'Already half-hourly; averaged per junction and road',
        term: 'junctionQueue · roadLoad',
      },
    ],
    addedSources: [],
    addedClasses: [':TidalHotspot'],
    addedEdges: ['departures', 'shopVisits', 'roadLoad', 'junctionQueue'],
    addedMappings: ['evolution.tidal_hotspot'],
    modifiedRules: [],
    addedQueries: ['tidalHotspot'],
    addedCapabilities: [],
    affectedEntityKeys: ['edge:14', 'node:7', 'company:starlight'],
  },
  [RED]: {
    id: RED,
    code: '2B',
    category: 'requirement',
    dependencies: [],
    policy: { greenMin: 20, floodAlert: 15 },
    zh: {
      title: '暴雨红色预警',
      subtitle: '1 条规则 · 1 个阈值',
      triggerSummary: '收紧信号与积水预警',
      question: '红色预警发布后，哪些操作要马上收紧？',
      businessBackground:
        '积水会拖慢救护车，南北向绿灯至少留 20 秒；雨大涨水快，积水预警从 22 cm 提前到 15 cm，封路仍按 35 cm。',
      whatChanged:
        '城市里没多出新东西，变的是什么算安全。绿灯下限写进路口规则，人工、预案和助手提交的配时都过这道检查；积水预警只改一个阈值。',
      objection: '为什么不在调度界面里加个判断？',
      answer: '界面里的判断只拦得住界面。写进规则后，从哪里提交都要先过这一条；现有配时若已低于 20 秒，启用会回滚。',
      impactMetrics: '南北绿灯下限 15 → 20 秒 · 积水预警 22 → 15 cm',
    },
    en: {
      title: 'Red rain alert',
      subtitle: 'One rule, one threshold',
      triggerSummary: 'Tighten signals and flood alerts',
      question: 'Once a red alert is issued, what has to tighten right away?',
      businessBackground:
        'Water slows ambulances, so north–south greens last at least 20 s. Heavy rain rises faster, so the flood alert moves from 22 to 15 cm. Roads still close at 35 cm.',
      whatChanged:
        'Nothing new exists in the city; what counts as safe changed. The green minimum joins the junction rule, so timing from people, playbooks and the assistant passes the same check. The flood alert is one threshold.',
      objection: 'Why not add a check to the dispatch screen?',
      answer: 'A screen check guards only that screen. As a rule, every change is checked, and if a junction already runs below 20 s, enabling rolls back.',
      impactMetrics: 'Minimum N–S green 15 → 20 s · Flood alert 22 → 15 cm',
    },
    mapping: [
      {
        source: 'gis.intersections.green_ns_sec',
        zh: '已有字段，新映射成南北绿灯属性',
        en: 'Existing column, now mapped to its own property',
        term: 'greenNsSeconds ≥ 20',
      },
      {
        source: 'hydro_ext.flood_readings · gis.roads.flood_depth_cm',
        zh: '读数不变，换用新阈值判定',
        en: 'Same readings, judged against the new threshold',
        term: 'alertThresholdCm = 15',
      },
    ],
    addedSources: [],
    addedClasses: [],
    addedEdges: [],
    addedMappings: [],
    modifiedRules: ['SignalTimingSafetyShape.greenNsSeconds', 'FloodAlert.depthCm'],
    addedQueries: [],
    addedCapabilities: [],
    affectedEntityKeys: ['node:7', 'edge:14', 'pump:PUMP-01'],
  },
};

/** Presentation order: reuse existing data, borrow a partner feed, install a gauge, then tighten the rules. */
export const storyOrder: readonly PackId[] = [TIDAL, ER, HYDRO, RED];
export const stepOf = (id: PackId) => storyOrder.indexOf(id) + 1;

export function resolvePacks(ids: readonly PackId[], registry = packs) {
  for (const id of ids) if (!packIds.includes(id)) throw Error('Unknown evolution pack');
  const activePacks = packIds.filter((id) => ids.includes(id));
  const selected = activePacks.map((id) => registry[id]);
  const base = CITY_SEMANTIC_BUNDLES[ids.includes(HYDRO) ? 'v1.1' : 'v1.0'];
  const iri = (key: string) => key.replace(/^(?:https:\/\/vkg\.city\/ontology#|city:|:)/, '');
  const baseline = CITY_SEMANTIC_BUNDLES['v1.0'];
  const seen = new Set([
    ...Object.keys(baseline.classCatalog).map(iri),
    ...baseline.allowedToolIds,
    ...baseline.allowedQueryIds,
  ]);
  const policy = { ...baselinePolicy };
  for (const p of selected) {
    if (p.dependencies.some((id) => !activePacks.includes(id))) throw Error('Missing dependency for ' + p.id);
    for (const key of [
      ...p.addedClasses,
      ...p.addedEdges,
      ...p.addedMappings,
      ...p.modifiedRules,
      ...Object.keys(p.policy ?? {}),
      ...p.addedQueries,
      ...p.addedSources,
      ...p.addedCapabilities,
    ]) {
      if (seen.has(iri(key))) throw Error('Ontology conflict: ' + key);
      seen.add(iri(key));
    }
    Object.assign(policy, p.policy);
  }
  return { activePacks, selected, policy, base };
}

// Add a north-south property to the named signal shape. The shared range for both axes stays intact.
export function effectiveShapes(base: CitySemanticBundle, minimum: number) {
  return minimum === baselinePolicy.greenMin
    ? base.shaclTurtle
    : base.shaclTurtle +
        `
city:SignalTimingSafetyShape sh:property city:NorthSouthMinimum .
city:NorthSouthMinimum a sh:PropertyShape ; sh:path city:greenNsSeconds ;
 sh:minInclusive ${minimum} ; sh:message "North-south green must last at least ${minimum} seconds"@en .
`;
}
export function effectiveBundle(ids: readonly PackId[]): CitySemanticBundle {
  const { base, selected, policy } = resolvePacks(ids);
  if (!ids.some((id) => id !== HYDRO)) return base;
  const classCatalog = { ...base.classCatalog };
  let { ontologyTurtle, mappingTurtle } = base;
  const shaclTurtle = effectiveShapes(base, policy.greenMin);
  const allowedQueryIds = [...base.allowedQueryIds];
  for (const p of selected.filter((p) => p.id === ER || p.id === TIDAL)) {
    const cls = p.addedClasses[0],
      name = cls.slice(1);
    const key = p.id === ER ? '{capacity_key}' : '{hotspot_key}';
    const entry: ClassCatalogEntry = {
      iri: 'city' + cls,
      labelZh: p.zh.title,
      labelEn: p.en.title,
      superClasses: [],
      sourceSchema: 'evolution',
      sourceTables: p.addedMappings,
      r2rmlTemplate: 'https://vkg.city/entity/' + key,
      guardrailRulesZh: [],
      guardrailRulesEn: [],
      minVersion: 'v1.0',
    };
    classCatalog[cls] = entry;
    ontologyTurtle +=
      '\ncity:' +
      name +
      ' a owl:Class .\n' +
      p.addedEdges.map((edge) => 'city:' + edge + ' a owl:ObjectProperty .').join('\n');
    mappingTurtle += `
<https://vkg.city/map/${name}> rr:logicalTable [ rr:tableName "${p.addedMappings[0]}" ] ;
 rr:subjectMap [ rr:template "${entry.r2rmlTemplate}" ; rr:class city:${name} ] .
`;
    for (const edge of p.addedEdges) {
      mappingTurtle += `
<https://vkg.city/map/${edge}> rr:logicalTable [ rr:sqlQuery "SELECT src, dst FROM evolution.ontology_links WHERE predicate = '${edge}'" ] ;
 rr:subjectMap [ rr:template "https://vkg.city/entity/{src}" ] ;
 rr:predicateObjectMap [ rr:predicate city:${edge} ; rr:objectMap [ rr:template "https://vkg.city/entity/{dst}" ] ] .
`;
    }
    allowedQueryIds.push(...p.addedQueries);
  }
  if (ids.includes(RED)) {
    ontologyTurtle += `
city:greenNsSeconds a owl:DatatypeProperty ; rdfs:domain city:TrafficSignal ; rdfs:range xsd:integer .
city:UnderpassAlert city:alertThresholdCm ${policy.floodAlert} .
`;
    mappingTurtle += `
<https://vkg.city/map/NorthSouth> rr:logicalTable [ rr:tableName "gis.intersections" ] ;
 rr:subjectMap [ rr:template "https://vkg.city/entity/node/{id}" ] ;
 rr:predicateObjectMap [ rr:predicate city:greenNsSeconds ; rr:objectMap [ rr:column "green_ns_sec" ] ] .
`;

    const signal = classCatalog[':Intersection'];
    classCatalog[':Intersection'] = {
      ...signal,
      guardrailRulesZh: [...signal.guardrailRulesZh, `南北绿灯至少 ${policy.greenMin} 秒`],
      guardrailRulesEn: [...signal.guardrailRulesEn, `N-S green ≥ ${policy.greenMin} s`],
    };
  }
  return {
    ...base,
    ontologyTurtle,
    mappingTurtle,
    shaclTurtle,
    classCatalog,
    allowedQueryIds,
    ontologySha256: sha256Hex(ontologyTurtle),
    mappingSha256: sha256Hex(mappingTurtle),
    shaclSha256: sha256Hex(shaclTurtle),
  };
}
export function decodePacks(value?: string, version?: string): PackId[] {
  return resolvePacks(value ? JSON.parse(value) : version === 'v1.1' ? [HYDRO] : []).activePacks;
}
export async function readPacks(db: Pick<PgTransaction, 'query'>) {
  const result = await db.query<{ value: string }>(
    "SELECT value FROM audit.runtime_meta WHERE key='active_packs'",
  );
  return decodePacks(result.rows[0]?.value);
}
// A scalar expression keeps SQL evidence and time-series thresholds tied to the same transaction snapshot.
export const alertSql = `(CASE WHEN EXISTS (SELECT 1 FROM audit.runtime_meta WHERE key='active_packs' AND value::jsonb ? '${RED}') THEN ${packs[RED].policy!.floodAlert} ELSE ${baselinePolicy.floodAlert} END)`;
