/**
 * Declarative Semantic Version Bundles (v1.0 & v1.1) for `demos/city`.
 *
 * Imports verbatim OWL/Turtle, R2RML, and W3C SHACL files via Vite `?raw`,
 * computes cryptographic SHA-256 digests with `vkg-browser-runtime`, and holds
 * capability gating + ontology class metadata for LLM Wiki YAML Frontmatter
 * and the 4-layer VKG inspector.
 */
import { sha256Hex } from 'vkg-browser-runtime/provChain';

import v10OntologyTurtle from '../../../semantic/v1.0/ontology.ttl?raw';
import v10MappingTurtle from '../../../semantic/v1.0/mapping.r2rml.ttl?raw';
import v10ShaclTurtle from '../../../semantic/v1.0/shapes.ttl?raw';

import v11OntologyTurtle from '../../../semantic/v1.1/ontology.ttl?raw';
import v11MappingTurtle from '../../../semantic/v1.1/mapping.r2rml.ttl?raw';
import v11ShaclTurtle from '../../../semantic/v1.1/shapes.ttl?raw';

export type SemanticVersionId = 'v1.0' | 'v1.1';

export type CityQueryId =
  | 'queues'
  | 'trails'
  | 'sensorAnomaly'
  | 'rainFootfall'
  | 'weatherSpeed'
  | 'heatIsland'
  | 'persona'
  | 'afterwork'
  | 'commuteCars'
  | 'weatherTaxi'
  | 'busShopping'
  | 'erCapacity'
  | 'tidalHotspot'
  | 'floodRiskCorridors';

export const EXPLORATION_TOOLS = [
  'describe_city_ontology_and_schema', 'query_city_sql', 'get_traffic_overview', 'trace_person_day',
  'locate_on_map', 'search_entities', 'get_building_occupancy', 'locate_person', 'trace_company_people_days',
  'search_city_entities', 'query_venue_footfall_or_attendance', 'query_city_environment',
  'focus_3d_entity', 'highlight_3d_entities', 'set_simulation_time', 'set_view_mode', 'run_vkg_query',
] as const;
export type ExplorationTool = typeof EXPLORATION_TOOLS[number];
export type CityToolId =
  | ExplorationTool
  | 'read_entity_wiki'
  | 'run_root_cause_analysis'
  | 'query_timeseries'
  | 'computeCongestionCascade'
  | 'predictBypassETA'
  | 'estimateFloodImpact'
  | 'evaluateFloodSensorGrid'
  | 'adjust_signal_timing'
  | 'activate_emergency_corridor'
  | 'dispatch_drainage_pump'
  | 'dispatch_flood_sensor_pump'
  | 'close_road_corridor';

export interface ClassCatalogEntry {
  iri: string;
  labelZh: string;
  labelEn: string;
  superClasses: string[];
  sourceSchema: string;
  sourceTables: string[];
  r2rmlTemplate: string;
  guardrailRulesZh: string[];
  guardrailRulesEn: string[];
  minVersion: SemanticVersionId;
}

export interface CitySemanticBundle {
  version: SemanticVersionId;
  labelZh: string;
  labelEn: string;
  ontologyTurtle: string;
  mappingTurtle: string;
  shaclTurtle: string;
  ontologySha256: string;
  mappingSha256: string;
  shaclSha256: string;
  allowedQueryIds: readonly CityQueryId[];
  allowedToolIds: readonly CityToolId[];
  classCatalog: Record<string, ClassCatalogEntry>;
}

const graphClasses = [
  ['TimeWindow', '时间窗口', 'Time window', 'time:Interval', 'time'],
  ['IncidentEvent', '事件', 'Incident', 'prov:Entity', 'event'],
  ['RootCauseEvent', '根因事件', 'Root cause', 'prov:Entity', 'event'],
  ['Document', '文档', 'Document', 'prov:Entity', 'doc'],
  ['ActionType', '动作能力', 'Action type', 'prov:Plan', 'action-type'],
  ['ActionExecution', '动作执行', 'Action execution', 'prov:Activity', 'action'],
];
const V10_CLASS_CATALOG: Record<string, ClassCatalogEntry> = {
  ...Object.fromEntries(graphClasses.map(([name,labelZh,labelEn,parent,key])=>[':'+name,{
    iri:'city:'+name,labelZh,labelEn,superClasses:[parent],sourceSchema:'semantic',
    sourceTables:['semantic.entities','semantic.links'],
    r2rmlTemplate:'https://vkg.city/entity/'+key+'/{id}',
    guardrailRulesZh:['唯一实体标识'],guardrailRulesEn:['One entity key'],minVersion:'v1.0' as const,
  }])),
  ':UrbanTree': {
    iri: 'city:UrbanTree', labelZh: '城市乔木', labelEn: 'Urban tree',
    superClasses: ['geo:Feature'], sourceSchema: 'gis + iot + weather',
    sourceTables: ['gis.plantings', 'iot.env_readings', 'weather.observations'],
    r2rmlTemplate: 'https://vkg.city/entity/tree/{id}',
    guardrailRulesZh: ['关联道路或公园，并绑定邻近传感器'],
    guardrailRulesEn: ['One road or park and a nearby sensor'],
    minVersion: 'v1.0',
  },
  ':UrbanShrub': {
    iri: 'city:UrbanShrub', labelZh: '绿化灌木', labelEn: 'Urban shrub',
    superClasses: ['geo:Feature'], sourceSchema: 'gis + iot + weather',
    sourceTables: ['gis.plantings', 'iot.env_readings', 'weather.observations'],
    r2rmlTemplate: 'https://vkg.city/entity/shrub/{id}',
    guardrailRulesZh: ['绑定公园及邻近传感器'],
    guardrailRulesEn: ['Linked to a park and a nearby sensor'],
    minVersion: 'v1.0',
  },
  ':StreetLight': {
    iri: 'city:StreetLight', labelZh: '智慧照明', labelEn: 'Smart lighting',
    superClasses: ['geo:Feature'], sourceSchema: 'gis + iot',
    sourceTables: ['gis.street_lights', 'iot.lamp_readings'],
    r2rmlTemplate: 'https://vkg.city/entity/lamp/{id}',
    guardrailRulesZh: ['亮度范围为 0–100%'],
    guardrailRulesEn: ['Brightness must be between 0 and 100%'],
    minVersion: 'v1.0',
  },
  ':Park': {
    iri: 'city:Park', labelZh: '城市公园', labelEn: 'City park',
    superClasses: ['geo:Feature'], sourceSchema: 'gis + mobility',
    sourceTables: ['gis.parks', 'gis.park_context', 'mobility.visits'],
    r2rmlTemplate: 'https://vkg.city/entity/park/{id}',
    guardrailRulesZh: ['关联地铁站、气象站和排涝泵站'],
    guardrailRulesEn: ['Linked to metro, weather and drainage stations'],
    minVersion: 'v1.0',
  },
  ':WaterBody': {
    iri: 'city:WaterBody', labelZh: '人工湖', labelEn: 'Water body',
    superClasses: ['geo:Feature'], sourceSchema: 'gis + weather',
    sourceTables: ['gis.water_bodies', 'gis.park_context', 'weather.observations'],
    r2rmlTemplate: 'https://vkg.city/entity/lake/{id}',
    guardrailRulesZh: ['绑定所属公园'],
    guardrailRulesEn: ['Linked to its park'],
    minVersion: 'v1.0',
  },
  ':Station': {
    iri: 'city:Station', labelZh: '地铁站', labelEn: 'Metro station',
    superClasses: ['geo:Feature'], sourceSchema: 'gis + mobility',
    sourceTables: ['gis.stations', 'mobility.visits'],
    r2rmlTemplate: 'https://vkg.city/entity/station/{id}',
    guardrailRulesZh: ['地铁站编号唯一'],
    guardrailRulesEn: ['Unique metro station ID'],
    minVersion: 'v1.0',
  },
  ':BusStop': {
    iri: 'city:BusStop', labelZh: '公交站台', labelEn: 'Bus platform',
    superClasses: ['geo:Feature'], sourceSchema: 'gis + mobility',
    sourceTables: ['gis.bus_stops', 'mobility.visits'],
    r2rmlTemplate: 'https://vkg.city/entity/stop/{id}',
    guardrailRulesZh: ['关联站点所在路口'],
    guardrailRulesEn: ['Linked to an intersection'],
    minVersion: 'v1.0',
  },
  ':WeatherStation': {
    iri: 'city:WeatherStation', labelZh: '气象站', labelEn: 'Weather station',
    superClasses: ['geo:Feature'], sourceSchema: 'weather',
    sourceTables: ['weather.stations', 'weather.observations'],
    r2rmlTemplate: 'https://vkg.city/entity/weather/{id}',
    guardrailRulesZh: ['每 10 分钟观测一次'],
    guardrailRulesEn: ['Observations every ten minutes'],
    minVersion: 'v1.0',
  },
  ':Hospital': {
    iri: 'city:Hospital',
    labelZh: '市立医院（关键生命线设施）',
    labelEn: 'Hospital (Critical Lifeline Facility)',
    superClasses: ['city:PublicFacility', 'city:Building', 'geo:Feature'],
    sourceSchema: 'gis + ops + hr',
    sourceTables: ['gis.buildings', 'gis.roads', 'ops.emergency_vehicles', 'hr.companies'],
    r2rmlTemplate: 'https://vkg.city/entity/building/{id}',
    guardrailRulesZh: [
      'HospitalLifelineAccessShape: openAmbulanceRoutes >= 1（严禁封闭唯一急救通道）',
    ],
    guardrailRulesEn: [
      'HospitalLifelineAccessShape: openAmbulanceRoutes >= 1 (cannot isolate City Hospital)',
    ],
    minVersion: 'v1.0',
  },
  ':Building': {
    iri: 'city:Building',
    labelZh: '城市建筑',
    labelEn: 'Building',
    superClasses: ['geo:Feature'],
    sourceSchema: 'gis + commerce + community + hr',
    sourceTables: ['gis.buildings', 'commerce.shops', 'community.residents'],
    r2rmlTemplate: 'https://vkg.city/entity/building/{id}',
    guardrailRulesZh: ['空间几何不可重叠，关键设施受生命线约束保护'],
    guardrailRulesEn: ['Non-overlapping geometry; critical facilities protected by lifeline shapes'],
    minVersion: 'v1.0',
  },
  ':Shop': {
    iri: 'city:Shop',
    labelZh: '临街商铺',
    labelEn: 'Shop',
    superClasses: ['city:Building', 'geo:Feature'],
    sourceSchema: 'commerce + iot + gis',
    sourceTables: ['commerce.shops', 'iot.footfall_events', 'gis.buildings'],
    r2rmlTemplate: 'https://vkg.city/entity/shop/{id}',
    guardrailRulesZh: ['营业时段与客流计数器绑定到 building_id'],
    guardrailRulesEn: ['Opening hours and footfall counters fuse on building_id'],
    minVersion: 'v1.0',
  },
  ':Cafe': {
    iri: 'city:Cafe',
    labelZh: '咖啡馆',
    labelEn: 'Cafe',
    superClasses: ['city:Shop', 'city:Building'],
    sourceSchema: 'commerce + iot + gis',
    sourceTables: ['commerce.shops', 'iot.footfall_events'],
    r2rmlTemplate: 'https://vkg.city/entity/shop/{id}',
    guardrailRulesZh: ['继承自 :Shop，受社区活动与天气敏感度关联'],
    guardrailRulesEn: ['SubClass of :Shop, linked with community events and weather sensitivity'],
    minVersion: 'v1.0',
  },
  ':Intersection': {
    iri: 'city:Intersection',
    labelZh: '信控路口',
    labelEn: 'Signalized Intersection',
    superClasses: ['city:TrafficSignal', 'geo:Feature'],
    sourceSchema: 'gis + traffic + mobility',
    sourceTables: ['gis.intersections', 'traffic.signal_phases'],
    r2rmlTemplate: 'https://vkg.city/entity/node/{id}',
    guardrailRulesZh: [
      'SignalTimingSafetyShape: greenSeconds ∈ [15, 50], pedestrianClearanceSec >= 8',
    ],
    guardrailRulesEn: [
      'SignalTimingSafetyShape: greenSeconds in [15, 50], pedestrianClearanceSec >= 8',
    ],
    minVersion: 'v1.0',
  },
  ':RoadSegment': {
    iri: 'city:RoadSegment',
    labelZh: '道路路段',
    labelEn: 'Road Segment',
    superClasses: ['geo:Feature'],
    sourceSchema: 'gis + traffic + ops',
    sourceTables: ['gis.roads', 'ops.drainage_pumps'],
    r2rmlTemplate: 'https://vkg.city/entity/edge/{id}',
    guardrailRulesZh: [
      'EmergencyCorridorShape: 应急通道需保持通畅且有效通行能力 >= 40%',
      '若为医院生命线通道，封闭操作将被 HospitalLifelineAccessShape 阻断',
    ],
    guardrailRulesEn: [
      'EmergencyCorridorShape: bypass clearance ok & effective capacity >= 40%',
      'Hospital lifeline segments cannot be closed if doing so leaves < 1 route open',
    ],
    minVersion: 'v1.0',
  },
  ':Vehicle': {
    iri: 'city:Vehicle',
    labelZh: '城市车辆',
    labelEn: 'Vehicle',
    superClasses: ['owl:Thing'],
    sourceSchema: 'traffic + hr',
    sourceTables: ['traffic.vehicles', 'hr.parking_permits'],
    r2rmlTemplate: 'https://vkg.city/entity/vehicle/{id}',
    guardrailRulesZh: ['车牌同时连接交通 GPS 轨迹与企业停车许可'],
    guardrailRulesEn: ['License plate links traffic GPS traces with HR parking permits'],
    minVersion: 'v1.0',
  },
  ':Bus': {
    iri: 'city:Bus',
    labelZh: '公交车',
    labelEn: 'Bus',
    superClasses: ['city:ServiceVehicle', 'city:Vehicle'],
    sourceSchema: 'traffic + mobility',
    sourceTables: ['traffic.vehicles', 'mobility.transit_taps'],
    r2rmlTemplate: 'https://vkg.city/entity/vehicle/{id}',
    guardrailRulesZh: ['沿环线固定设站运行，刷卡人数与客舱载客一致'],
    guardrailRulesEn: ['Runs fixed loop route; boarding taps match on-board passenger count'],
    minVersion: 'v1.0',
  },
  ':Taxi': {
    iri: 'city:Taxi',
    labelZh: '网约车',
    labelEn: 'Ride-Hailing Car',
    superClasses: ['city:ServiceVehicle', 'city:Vehicle'],
    sourceSchema: 'traffic + mobility',
    sourceTables: ['traffic.vehicles', 'mobility.ride_orders'],
    r2rmlTemplate: 'https://vkg.city/entity/vehicle/{id}',
    guardrailRulesZh: ['服务车辆子类，响应恶劣天气出行需求高峰'],
    guardrailRulesEn: ['ServiceVehicle subclass responding to adverse weather order spikes'],
    minVersion: 'v1.0',
  },
  ':EmergencyVehicle': {
    iri: 'city:EmergencyVehicle',
    labelZh: '应急救护车辆',
    labelEn: 'Emergency Ambulance Unit',
    superClasses: ['city:ServiceVehicle', 'city:Vehicle'],
    sourceSchema: 'ops + gis + traffic',
    sourceTables: ['ops.emergency_vehicles', 'gis.roads', 'gis.buildings'],
    r2rmlTemplate: 'https://vkg.city/entity/emergency/{id}',
    guardrailRulesZh: [
      'EmergencyCorridorShape: 绕行走廊需无积水阻断且容量 >= 40%',
    ],
    guardrailRulesEn: [
      'EmergencyCorridorShape: emergency bypass corridor must remain clear and >= 40% capacity',
    ],
    minVersion: 'v1.0',
  },
  ':DrainagePump': {
    iri: 'city:DrainagePump',
    labelZh: '市政排涝泵站',
    labelEn: 'Stormwater Drainage Pump',
    superClasses: ['sosa:Actuator'],
    sourceSchema: 'ops + gis + weather',
    sourceTables: ['ops.drainage_pumps', 'gis.roads', 'weather.observations'],
    r2rmlTemplate: 'https://vkg.city/entity/pump/{id}',
    guardrailRulesZh: [
      'DrainagePumpLoadShape: pumpPowerPct ∈ [0, 100], gridHeadroomOk = true',
    ],
    guardrailRulesEn: [
      'DrainagePumpLoadShape: pumpPowerPct in [0, 100], gridHeadroomOk = true',
    ],
    minVersion: 'v1.0',
  },
  ':Company': {
    iri: 'city:Company', labelZh: '企业', labelEn: 'Company', superClasses: ['owl:Thing'],
    sourceSchema: 'hr', sourceTables: ['hr.companies', 'hr.employment', 'hr.access_events'],
    r2rmlTemplate: 'https://vkg.city/entity/company/{slug}',
    guardrailRulesZh: ['聚合模式隐藏员工及打卡明细'], guardrailRulesEn: ['Aggregate mode hides staff and badge events'],
    minVersion: 'v1.0',
  },
  ':Merchant': {
    iri: 'city:Merchant', labelZh: '商户', labelEn: 'Merchant', superClasses: ['owl:Thing'],
    sourceSchema: 'commerce + iot', sourceTables: ['commerce.shops', 'commerce.member_purchases', 'iot.footfall_events'],
    r2rmlTemplate: 'https://vkg.city/entity/merchant/{slug}',
    guardrailRulesZh: ['客流计记录进店人次'], guardrailRulesEn: ['One entry per visit'],
    minVersion: 'v1.0',
  },
  ':FootfallSensor': {
    iri: 'city:FootfallSensor', labelZh: '客流计', labelEn: 'Footfall Counter', superClasses: ['sosa:Sensor'],
    sourceSchema: 'iot + mobility', sourceTables: ['iot.devices', 'iot.footfall_events', 'mobility.visits'],
    r2rmlTemplate: 'https://vkg.city/entity/sensor/{id}',
    guardrailRulesZh: ['聚合模式隐藏个人记录'], guardrailRulesEn: ['Aggregate mode hides individual records'],
    minVersion: 'v1.0',
  },
  ':EnvSensor': {
    iri: 'city:EnvSensor',
    labelZh: '环境温湿度传感器',
    labelEn: 'Environment Sensor',
    superClasses: ['sosa:Sensor'],
    sourceSchema: 'iot + gis + weather',
    sourceTables: ['iot.devices', 'iot.env_readings', 'weather.observations'],
    r2rmlTemplate: 'https://vkg.city/entity/sensor/{id}',
    guardrailRulesZh: ['与 340m 邻近传感器及气象站比对离线、卡死与漂移异常'],
    guardrailRulesEn: ['Cross-checked against 340m neighbors & weather station for drift/offline'],
    minVersion: 'v1.0',
  },
  ':Person': {
    iri: 'city:Person',
    labelZh: '人物（虚构）',
    labelEn: 'Person (Fictional)',
    superClasses: ['owl:Thing'],
    sourceSchema: 'community + mobility + commerce',
    sourceTables: ['community.people', 'community.residents', 'mobility.visits', 'mobility.transit_taps', 'commerce.member_purchases'],
    r2rmlTemplate: 'https://vkg.city/entity/person/{id}',
    guardrailRulesZh: ['聚合模式保护隐私，明细模式下按统一居民 IRI 融合 5 源行程'],
    guardrailRulesEn: ['Detail mode fuses 5 sources under :person/{id}'],
    minVersion: 'v1.0',
  },
  ':Employee': {
    iri: 'city:Employee',
    labelZh: '企业员工（虚构）',
    labelEn: 'Employee (Fictional)',
    superClasses: ['city:Person'],
    sourceSchema: 'hr + community + traffic',
    sourceTables: ['hr.employment', 'hr.work_sessions', 'hr.parking_permits'],
    r2rmlTemplate: 'https://vkg.city/entity/person/{id}',
    guardrailRulesZh: ['门禁汇总仅暴露在岗人数，个人明细受隐私开关约束'],
    guardrailRulesEn: ['Access totals aggregated by default; personal traces gated by detail switch'],
    minVersion: 'v1.0',
  },
};

const V11_CLASS_CATALOG: Record<string, ClassCatalogEntry> = {
  ...V10_CLASS_CATALOG,
  ':FloodReading': {
    iri: 'city:FloodReading',
    labelZh: '水位读数',
    labelEn: 'Flood reading',
    superClasses: ['city:WaterDepthObservation'],
    sourceSchema: 'hydro_ext',
    sourceTables: ['hydro_ext.flood_readings'],
    r2rmlTemplate: 'https://vkg.city/entity/flood_reading/{sensor_id}/{sim_time}',
    guardrailRulesZh: ['水深为 0 至 250 厘米'],
    guardrailRulesEn: ['Depth between 0 and 250 cm'],
    minVersion: 'v1.1',
  },
  ':FloodSensor': {
    iri: 'city:FloodSensor',
    labelZh: '积水监测传感节点 (v1.1)',
    labelEn: 'Urban Flood Telemetry Sensor (v1.1)',
    superClasses: ['sosa:Sensor'],
    sourceSchema: 'hydro_ext + ops + gis',
    sourceTables: ['hydro_ext.flood_sensors', 'hydro_ext.flood_readings', 'ops.drainage_pumps'],
    r2rmlTemplate: 'https://vkg.city/entity/flood_sensor/{id}',
    guardrailRulesZh: [
      'FloodSensorTelemetryShape (v1.1): waterDepthCm ∈ [0.0, 250.0], sensorStatus ∈ {online, alert, maintenance}, linkedPumpOperational = true',
    ],
    guardrailRulesEn: [
      'FloodSensorTelemetryShape (v1.1): waterDepthCm in [0.0, 250.0], valid status, linkedPumpOperational = true',
    ],
    minVersion: 'v1.1',
  },
};

const V10_QUERIES: readonly CityQueryId[] = [
  'queues',
  'trails',
  'sensorAnomaly',
  'rainFootfall',
  'weatherSpeed',
  'heatIsland',
  'persona',
  'afterwork',
  'commuteCars',
  'weatherTaxi',
  'busShopping',
];

const V11_QUERIES: readonly CityQueryId[] = [...V10_QUERIES, 'floodRiskCorridors'];

const V10_TOOLS: readonly CityToolId[] = [
  ...EXPLORATION_TOOLS,
  'read_entity_wiki',
  'run_root_cause_analysis',
  'query_timeseries',
  'computeCongestionCascade',
  'predictBypassETA',
  'estimateFloodImpact',
  'adjust_signal_timing',
  'activate_emergency_corridor',
  'dispatch_drainage_pump',
  'close_road_corridor',
];

const V11_TOOLS: readonly CityToolId[] = [
  ...V10_TOOLS,
  'evaluateFloodSensorGrid',
  'dispatch_flood_sensor_pump',
];

export const CITY_SEMANTIC_BUNDLES: Record<SemanticVersionId, CitySemanticBundle> = {
  'v1.0': {
    version: 'v1.0',
    labelZh: 'v1.0 基线城市本体（8 源融合 + 交通/排涝/医院生命线护栏）',
    labelEn: 'v1.0 Baseline City Ontology (8-Source Fusion + Lifeline Guardrails)',
    ontologyTurtle: v10OntologyTurtle,
    mappingTurtle: v10MappingTurtle,
    shaclTurtle: v10ShaclTurtle,
    ontologySha256: sha256Hex(v10OntologyTurtle),
    mappingSha256: sha256Hex(v10MappingTurtle),
    shaclSha256: sha256Hex(v10ShaclTurtle),
    allowedQueryIds: V10_QUERIES,
    allowedToolIds: V10_TOOLS,
    classCatalog: V10_CLASS_CATALOG,
  },
  'v1.1': {
    version: 'v1.1',
    labelZh: 'v1.1 在线演进本体（新增 hydro_ext 内涝监测传感器 + 泵站联防动作）',
    labelEn: 'v1.1 Evolved Ontology (+ hydro_ext Urban Flood Sensors & Smart Pump Dispatch)',
    ontologyTurtle: v11OntologyTurtle,
    mappingTurtle: v11MappingTurtle,
    shaclTurtle: v11ShaclTurtle,
    ontologySha256: sha256Hex(v11OntologyTurtle),
    mappingSha256: sha256Hex(v11MappingTurtle),
    shaclSha256: sha256Hex(v11ShaclTurtle),
    allowedQueryIds: V11_QUERIES,
    allowedToolIds: V11_TOOLS,
    classCatalog: V11_CLASS_CATALOG,
  },
};

/**
 * Positive and negative RDF Turtle fixtures executed by `runShaclSelfTest`
 * inside the single atomic `v1.0 -> v1.1` evolution transaction before commit.
 */
export const V11_SHACL_SELF_TEST_GRAPHS = {
  positiveTurtle: `
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
@prefix city: <https://vkg.city/ontology#> .

<https://vkg.city/entity/building/10> a city:Hospital ;
    city:openAmbulanceRoutes "1"^^xsd:integer .

<https://vkg.city/entity/flood_sensor/FS-01> a city:FloodSensor ;
    city:waterDepthCm "38.5"^^xsd:double ;
    city:sensorStatus "alert"^^xsd:string ;
    city:linkedPumpOperational true .
`,
  negativeTurtle: `
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
@prefix city: <https://vkg.city/ontology#> .

<https://vkg.city/entity/building/10> a city:Hospital ;
    city:openAmbulanceRoutes "1"^^xsd:integer .

<https://vkg.city/entity/flood_sensor/FS-INVALID> a city:FloodSensor ;
    city:waterDepthCm "340.0"^^xsd:double ;
    city:sensorStatus "offline_fault"^^xsd:string ;
    city:linkedPumpOperational false .
`,
};
