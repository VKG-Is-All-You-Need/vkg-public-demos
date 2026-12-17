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
  eyebrow: string;
  headline: string;
  businessBackground: string;
  whatChanged: string;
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
      title: '涵洞水位遥测接入',
      subtitle: '+1 物联网流 · +2 SOSA 观测类',
      eyebrow: '演进模块 03 · 物联网遥测流接入与 W3C SOSA 观测建模',
      headline: '暴雨内涝防汛：下穿涵洞实测水位接入与传感器—观测分离建模',
      businessBackground:
        '市立医院西侧的下穿涵洞位于救护车进出医院的主要通道。按本场景的管制规则，路面积水达到 35 cm 时，调度系统将该路段判为不可通行。基线模型 v1.0 在道路分段（:RoadSegment）上保存依据降雨估算的水深 floodDepthCm。局地强降雨或雨水箅淤堵时，涵洞积水可能迅速上涨，单靠区域雨量很难及时判断是否需要提高 PUMP-01 的排涝功率。值班人员还需核对现场水位和设备状态。',
      whatChanged:
        '全市仅有 4 处低洼路段布设水位计，未布点路段和设备检修期间仍需保留模型估算值。按照 W3C/OGC SOSA 的传感器与观测分离原则，:FloodSensor 记录设备状态 sensorStatus，并通过 monitorsRoad 和 linkedPump 分别关联路段与泵站。每条模拟 MQTT 报文对应一次 :FloodReading 观测。R2RML 以传感器编号和采样时刻构造复合 IRI，将实测水深映射为 waterDepthCm，便于按路段与估算值比对并排查异常。',
      impactMetrics: '4 处监测点 · 保留道路估算值 · 泵站建议功率由 90% 调整为 92%',
    },
    en: {
      title: 'Underpass Flood Telemetry',
      subtitle: '+1 IoT stream · +2 SOSA classes',
      eyebrow: 'Module 03 · IoT Telemetry Onboarding & W3C SOSA Observation Modeling',
      headline: 'Urban Flood Control: Underpass Gauge Telemetry & SOSA Sensor–Observation Split',
      businessBackground:
        'The underpass west of City Hospital is a primary ambulance route. In this scenario, a depth of 35 cm makes the route impassable. The v1.0 model stores a rainfall estimate (floodDepthCm) on :RoadSegment. A blocked drain can cause water to rise faster than the estimate suggests, so operators need a local reading to set the output of pump PUMP-01.',
      whatChanged:
        'Only four sites have gauges. Keeping estimates alongside readings preserves coverage elsewhere and during maintenance. Under W3C/OGC SOSA, :FloodSensor is a sosa:Sensor with a status and links to a road and pump. Each :FloodReading is a sosa:Observation. An R2RML IRI template combines sensor_id with sim_time to identify each simulated MQTT sample. Operators can compare waterDepthCm with the road estimate at the same time.',
      impactMetrics: 'Four gauges · Road estimates retained · Recommended pump output rises from 90% to 92%',
    },
    mapping: [
      {
        source: 'flood_sensors.road_id · linked_pump_id',
        zh: '按外键关联医院西侧路段与泵站 PUMP-01',
        en: 'Resolve road and pump keys for gauge FS-01',
        term: 'monitorsRoad · linkedPump',
      },
      {
        source: 'flood_readings.depth_cm',
        zh: '以 sensor_id 和 sim_time 生成观测 IRI',
        en: 'Generate an IRI per sensor_id and sim_time',
        term: ':FloodReading waterDepthCm',
      },
      {
        source: 'gis.roads.flood_depth_cm',
        zh: '保留原估算水深，按路段与实测值比对',
        en: 'Retain the estimate for comparison with gauge data',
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
      title: '急诊床位状态接入',
      subtitle: '+1 外部接口 · +1 时态记录类',
      eyebrow: '演进模块 02 · 跨机构异构接口接入与时态状态建模',
      headline: '院前急救协同：医院急诊余床接口接入与资产—状态分离建模',
      businessBackground:
        '院前急救调度员在救护车出发前，除了核算预计到院时间（ETA），还需向目标医院核实急诊抢救室的可用床位。若余床紧张，接诊科室可利用车辆在途时间提前调配资源。基线本体将市立医院建模为医院建筑（:Hospital ⊑ :Building），能够定位急救通道。床位占用由院内信息系统（HIS）分时上报，尚未与市政调度系统中的医院对象建立语义关联。本例通过本地模拟 REST 接口接收院方报告。',
      whatChanged:
        '医院建筑在空间库中只有一条记录，反复更新余床字段会覆盖历史状态，无法复核派单时的接诊条件。参照 Palantir Foundry 的对象类型与链接类型设计，模型为每次上报创建独立的 :ErCapacity 实例，通过 belongsTo 关联 :Hospital。R2RML 引用的 SQL 视图将机构编码 CH-ER 解析为 building:10，以总床位数减去占用数计算余床。查询按派单时刻执行时点对齐（As-of Join），分别读取截至该时刻最近的床位报告和 AMB-01 到院耗时样本。',
      impactMetrics: '18:15 调度快照 · 18:00 上报余床 4 / 32 张 · AMB-01 预计 6.9 分钟到院',
    },
    en: {
      title: 'Hospital ER Capacity Integration',
      subtitle: '+1 external API · +1 temporal class',
      eyebrow: 'Module 02 · Inter-Agency Feed Onboarding & Temporal State Modeling',
      headline: 'Pre-Hospital Dispatch Coordination: ER Capacity Feed & Asset–State Separation',
      businessBackground:
        'Before dispatch, operators check both the ambulance ETA and the receiving hospital’s available emergency beds. If capacity is tight, staff can prepare a bed while the ambulance is en route. The baseline represents City Hospital as a building (:Hospital ⊑ :Building). A simulated REST feed supplies occupancy reports from the hospital information system.',
      whatChanged:
        'Updating a single field on the building would erase the bed count available at dispatch. Each report instead becomes an :ErCapacity object linked to :Hospital by belongsTo. The SQL view used by R2RML resolves CH-ER to building:10 and subtracts occupied beds from total capacity. An as-of join retrieves the latest report and the latest AMB-01 travel time sample independently, using dispatch time as the cutoff for both.',
      impactMetrics: 'At 18:15 the 18:00 report shows 4 of 32 beds available · AMB-01 ETA 6.9 min',
    },
    mapping: [
      {
        source: '{facility_code, total_beds, occupied_beds}',
        zh: 'CH-ER → building:10，余床 = total_beds − occupied_beds',
        en: 'CH-ER → building:10, available = total_beds − occupied_beds',
        term: ':ErCapacity belongsTo :Hospital',
      },
      {
        source: 'observed_at (00:00 · 12:00 · 18:00)',
        zh: '取上报时间不晚于查询时点的最新记录',
        en: 'Select the latest report at or before the query time',
        term: 'observedAt',
      },
      {
        source: 'ops.entity_observations_ts',
        zh: '按同一截止时点匹配 AMB-01 的 dispatch_eta_min',
        en: 'Read dispatch_eta_min for AMB-01 at the same cutoff',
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
      title: '潮汐车流多源溯源',
      subtitle: '0 新增数据源 · +1 多元关系类',
      eyebrow: '演进模块 01 · 跨部门既有数据虚拟融合',
      headline: '晚高峰干道潮汐车流溯源与多元关系实体化建模',
      businessBackground:
        '晚高峰 18:15，市立医院西侧的梧桐路与人民路交叉口持续出现车辆排队。信控系统记录的排队长度和路段平均车速能反映拥堵程度，却难以区分园区职工集中离场与沿街商圈晚间客流的影响。交通部门要提前调整上游交叉口相位绿信比，需要把企业门禁、商户收银和道路监测记录归入同一条通行走廊。三套业务库分别按企业、门店和交通设施编号，基线本体中缺少能按路段和时段汇总这些记录的对象类型。',
      whatChanged:
        'OWL 对象属性只能连接两个个体。依照 W3C 多元关系实体化模式，新增 :TidalHotspot 类，用一个实例关联路段、交叉口、30 分钟统计时间窗、离场企业与周边商户。SQL 视图依据离场走廊标定表归集门禁记录，按建筑中心点为商户匹配 160 m 内最近的走廊路口。离场人次、消费笔数、车速和排队数分别预聚合后，按路段、路口和时窗起点连接，避免逐笔关联导致重复计数。R2RML 以该视图为逻辑表，按组合键生成热点 IRI。',
      impactMetrics: '统计粒度为每个路段与路口组合每 30 分钟一条记录',
    },
    en: {
      title: 'Corridor Tidal Traffic Attribution',
      subtitle: '0 new sources · +1 reified class',
      eyebrow: 'Module 01 · Cross-Department Virtual Data Fusion',
      headline: 'Rush-Hour Corridor Traffic Attribution via N-ary Relation Reification',
      businessBackground:
        'At 18:15, queues build at Parasol Road and People’s Road west of City Hospital. Queue length and average speed show the extent of congestion. To adjust the upstream green split, engineers also need to distinguish office departures from evening retail traffic. The baseline model has no shared key for comparing badge logs, sales and road conditions along the same corridor.',
      whatChanged:
        'An OWL object property links two individuals. Following the W3C n-ary relation pattern, each :TidalHotspot links a road, junction, 30-minute window, employers and shops. A SQL view assigns exits by departure corridor and shops to the nearest corridor junction within 160 m of the building centroid. Separate aggregates for exits, sales, speeds and queues prevent duplicate counts. R2RML uses the view as a logical table and builds an IRI from the road, junction and window start.',
      impactMetrics: 'One record per road and junction per 30-minute window',
    },
    mapping: [
      {
        source: 'hr.access_events (kind = out)',
        zh: '按企业匹配离场走廊，每 30 分钟汇总离场人次',
        en: 'Count exits per employer corridor and 30-minute window',
        term: 'departures → :Company',
      },
      {
        source: 'commerce.member_purchases',
        zh: '按 160 m 半径匹配最近路口，分时窗统计消费笔数',
        en: 'Count sales by window at the nearest junction within 160 m',
        term: 'shopVisits → :Shop',
      },
      {
        source: 'ops.entity_observations_ts',
        zh: '按路口计算平均排队车辆数，按路段计算平均车速',
        en: 'Average queue length per junction and speed per road',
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
      title: '暴雨应急约束修订',
      subtitle: '0 新增数据源 · 修订 2 项规则与阈值',
      eyebrow: '演进模块 04 · 声明式动作安全约束与监测阈值在线演进',
      headline: '暴雨红色预警：SHACL 信控前置约束与防汛预警阈值同步收紧',
      businessBackground:
        '暴雨红色预警期间，路面积水使车辆通过交叉口的时间延长。指挥中心将干道南北向最短绿灯时长由 15 秒提高至 20 秒，为救护车和社会车辆留出通行时间。为给低洼涵洞排涝预留处置时间，积水预警水深由 22 cm 下调至 15 cm，道路封闭管制线仍为 35 cm。人工调度、自动化应急预案和外部大模型助手提交的配时方案均须遵守同一规程。',
      whatChanged:
        '仅在调度表单校验绿灯时长，无法约束预案和 BYOK 工具提交的动作。模块在 SHACL 前置约束形状 SignalTimingSafetyShape 中规定 greenNsSeconds ≥ 20，供人工试算、预案执行和 proposeAction 提案共用。加载时，系统在同一事务内核验全城现行配时，任一路口低于下限即回滚本次变更。积水预警参数 alertThresholdCm 独立调整为 15 cm，供遥测告警、查询和根因诊断使用。',
      impactMetrics: '南北向绿灯下限 15 → 20 秒 · 积水预警 22 → 15 cm',
    },
    en: {
      title: 'Storm Safety Constraint Update',
      subtitle: '0 new sources · 2 rule & threshold updates',
      eyebrow: 'Module 04 · Live Evolution of Declarative Action Constraints & Alert Thresholds',
      headline: 'Red Storm Alert: Tightening SHACL Signal Pre-conditions and Flood Alert Thresholds',
      businessBackground:
        'Under a red storm alert, slower crossings require a longer north–south green phase. The minimum rises from 15 to 20 s. To allow more time for drainage crews to respond, the underpass warning threshold drops from 22 to 15 cm. The closure limit remains 35 cm. The same policy applies to dispatchers, automated playbooks and external AI assistants.',
      whatChanged:
        'A form check cannot cover calls from playbooks or BYOK clients. The NorthSouthMinimum property shape in SignalTimingSafetyShape enforces greenNsSeconds ≥ 20 for previews, playbook execution and proposeAction requests. Activation validates every junction in one transaction and rolls back if any existing green is too short. A separate alertThresholdCm parameter sets the 15 cm warning level for telemetry, queries and diagnosis.',
      impactMetrics: 'Minimum N–S green 15 → 20 s · Flood alert 22 → 15 cm',
    },
    mapping: [
      {
        source: 'gis.intersections.green_ns_sec',
        zh: '映射南北向绿灯时长，按 SHACL 下限校验',
        en: 'Validate the mapped green duration against the SHACL minimum',
        term: 'greenNsSeconds ≥ 20',
      },
      {
        source: 'hydro_ext.flood_readings · gis.roads.flood_depth_cm',
        zh: '对原有水深数据应用新的预警阈值',
        en: 'Reclassify existing depths using the updated threshold',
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
