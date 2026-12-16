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
  businessBackground: string;
  whatChanged: string;
  impactMetrics: string;
};
export interface EvolutionPack {
  id: PackId;
  code: string;
  category: 'source' | 'requirement';
  dependencies: PackId[];
  zh: Copy;
  en: Copy;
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
      title: '暴雨水位计',
      subtitle: 'MQTT 实时流 · v1.1',
      triggerSummary: '雨季新装水位计',
      businessBackground: '暴雨时，调度员需要确认涵洞的实时水深，决定何时启泵。',
      whatChanged: '把水位计 FS-01 接到涵洞和泵站。积水诊断可直接读取实测值，联动泵站排水。',
      impactMetrics: '泵站功率建议 90% → 92%',
    },
    en: {
      title: 'Flood gauges',
      subtitle: 'MQTT stream · v1.1',
      triggerSummary: 'New gauges for storm season',
      businessBackground:
        'Dispatchers need the water depth at the underpass to decide when to start the pump.',
      whatChanged: 'Link gauge FS-01 to the road and pump. Live readings now guide drainage decisions.',
      impactMetrics: 'Suggested pump power 90% → 92%',
    },
    addedSources: ['hydro_ext'],
    addedClasses: [':FloodSensor', ':FloodReading'],
    addedEdges: ['monitors', 'links'],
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
      title: '医院急诊余床',
      subtitle: 'REST JSON · 本地模拟',
      triggerSummary: '医院开放急诊容量接口',
      businessBackground: '救护车出发前，调度员要同时确认到院时间和急诊还有多少张空床。',
      whatChanged: '把每次上报的余床数关联到市立医院和来院救护车，在同一张看板上核对两项信息。',
      impactMetrics: '到院时间与余床同屏查看',
    },
    en: {
      title: 'Emergency beds',
      subtitle: 'Local REST simulation',
      triggerSummary: 'Hospital capacity feed',
      businessBackground:
        'Before dispatch, crews need to know both the travel time and how many emergency beds are free.',
      whatChanged:
        'Link each capacity report to City Hospital and incoming ambulances. Check bed availability alongside arrival times.',
      impactMetrics: 'Beds and ETA in one view',
    },
    addedSources: ['er_rest'],
    addedClasses: [':ErCapacity'],
    addedEdges: ['belongsTo', 'receivesFrom'],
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
      title: '晚高峰潮汐热区',
      subtitle: '门禁、商户与交通',
      triggerSummary: '调度中心要提前识别路网压力',
      businessBackground: '下班人流和商圈客流叠加时，哪些路口最容易排长队？',
      whatChanged: '按路段每半小时分别统计离场人数、消费笔数和平均排队车辆，再合成一个热区，点亮对应路口。',
      impactMetrics: '3 组记录合成 1 个热区',
    },
    en: {
      title: 'Rush-hour hotspots',
      subtitle: 'Access, sales and traffic',
      triggerSummary: 'Spot pressure on the road network',
      businessBackground: 'Where do queues build up when commuters and shoppers converge?',
      whatChanged:
        'Count departures and purchases and average the queue separately for each half-hour and road. Combine them to highlight the junction.',
      impactMetrics: '3 signals in one hotspot',
    },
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
      title: '应急安全红线',
      subtitle: '信号配时与积水预警',
      triggerSummary: '应急期间提高保障标准',
      businessBackground: '应急车辆需要更长的南北通行时间，排涝人员也需要更早收到积水预警。',
      whatChanged:
        '南北绿灯下限独立生效。积水预警沿用道路估算，接入 1A 后可读取 FS-01 实测值。道路通行上限仍为 35 cm。',
      impactMetrics: '两项规则在线修订',
    },
    en: {
      title: 'Emergency limits',
      subtitle: 'Signals and flood alerts',
      triggerSummary: 'Stricter emergency procedures',
      businessBackground:
        'Ambulances need more time to cross north to south. Drainage crews need earlier flood warnings.',
      whatChanged:
        'The green minimum works independently. Flood alerts use road estimates or FS-01 readings with 1A. The road access limit stays at 35 cm.',
      impactMetrics: 'Two live rule changes',
    },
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
