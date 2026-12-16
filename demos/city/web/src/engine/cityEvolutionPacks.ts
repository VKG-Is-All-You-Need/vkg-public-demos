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
      title: '涵洞水位计',
      subtitle: 'MQTT 实时流 · v1.1',
      triggerSummary: '接入 FS-01',
      businessBackground: '暴雨时，调度员要根据涵洞水深决定何时开泵。',
      whatChanged: '接入水位计 FS-01 后，调度员可以查看实测水深，按读数调整泵站功率。',
      impactMetrics: '建议泵站功率 90% → 92%',
    },
    en: {
      title: 'Underpass gauge',
      subtitle: 'MQTT stream · v1.1',
      triggerSummary: 'Connect FS-01',
      businessBackground:
        'Dispatchers need the water depth at the underpass to decide when to start the pump.',
      whatChanged: 'Connect gauge FS-01 to see the measured depth and adjust pump power accordingly.',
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
      title: '急诊余床',
      subtitle: 'REST JSON · 本地模拟',
      triggerSummary: '接入市立医院接口',
      businessBackground: '救护车出发前，调度员需要确认急诊还有多少张空床。',
      whatChanged: '接入市立医院的接口后，打开医院档案就能同时看到余床数和救护车预计到院时间。',
      impactMetrics: '市立医院 · 急诊余床与预计到院时间',
    },
    en: {
      title: 'Emergency beds',
      subtitle: 'Local REST simulation',
      triggerSummary: 'Connect City Hospital’s bed feed',
      businessBackground:
        'Before sending an ambulance, dispatchers check how many emergency beds are free.',
      whatChanged:
        'Connect the feed to see available beds and the ambulance ETA in City Hospital’s record.',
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
      title: '晚高峰拥堵路口',
      subtitle: '门禁、商户与交通',
      triggerSummary: '查找排队路口',
      businessBackground: '下班的人和来逛街的人赶到一起，哪些路口最容易排长队？',
      whatChanged: '按路段对照每半小时的离场人数、消费笔数和平均排队车辆数，在地图上标出拥堵路口。',
      impactMetrics: '每 30 分钟汇总 3 组记录',
    },
    en: {
      title: 'Rush-hour hotspots',
      subtitle: 'Access, sales and traffic',
      triggerSummary: 'Find busy junctions',
      businessBackground: 'Where do queues build up when commuters and shoppers converge?',
      whatChanged:
        'For each road, compare office exits, purchases and average queue lengths every half hour. The map highlights busy junctions.',
      impactMetrics: '3 sources per 30-minute interval',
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
      title: '应急规则调整',
      subtitle: '信号配时与积水预警',
      triggerSummary: '延长绿灯，提前预警',
      businessBackground: '为给急救车辆留出通行时间，南北向绿灯至少要有 20 秒。',
      whatChanged:
        '涵洞积水达到 15 cm 就会预警，通行上限仍为 35 cm。水深取自道路估算，接入 FS-01 后改用实测值。',
      impactMetrics: '南北绿灯下限 15 → 20 秒 · 积水预警 22 → 15 cm',
    },
    en: {
      title: 'Emergency rules',
      subtitle: 'Signals and flood alerts',
      triggerSummary: 'Longer greens and earlier alerts',
      businessBackground:
        'Ambulances need at least 20 seconds of green to cross north to south.',
      whatChanged:
        'Flood alerts start at 15 cm. The road access limit stays at 35 cm. The city estimates water depth until gauge FS-01 is connected.',
      impactMetrics: 'Minimum N–S green 15 → 20 s · Flood alert 22 → 15 cm',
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
