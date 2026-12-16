import { at } from '../lib/city/time';
import { cases, type CaseId } from './rcaCases';

// No references to hydro_ext here. The evolution transaction adds versioned links.
export const graphDDL = `
CREATE SCHEMA semantic;
CREATE TABLE semantic.time_windows (
 id text PRIMARY KEY, title_zh text, title_en text, description_zh text, description_en text,
 start_sim_time int NOT NULL, end_sim_time int NOT NULL,
 CHECK (start_sim_time >= 0 AND start_sim_time < end_sim_time AND end_sim_time <= 604800));
CREATE TABLE semantic.events (
 id text PRIMARY KEY, title_zh text, title_en text, case_id text NOT NULL, branch_id text,
 window_id text REFERENCES semantic.time_windows, participant text, evidence_ref text,
 UNIQUE(case_id,branch_id));
CREATE TABLE semantic.documents (
 id text PRIMARY KEY, title_zh text, title_en text, version text, modality text,
 excerpt_zh text, excerpt_en text);
CREATE TABLE semantic.capabilities (id text PRIMARY KEY, title_zh text, title_en text);
CREATE TABLE semantic.entity_links (
 src text, predicate text, dst text, min_version text DEFAULT 'v1.0',
 PRIMARY KEY(src,predicate,dst));
CREATE TABLE semantic.rca_assessments (
 case_id text, time_bucket int, enabled_sources text, ontology_version text, state_revision int,
 status text, branches jsonb, published bigint GENERATED ALWAYS AS IDENTITY,
 PRIMARY KEY(case_id,time_bucket,enabled_sources,ontology_version,state_revision));
CREATE VIEW semantic.assessments AS
 SELECT case_id,time_bucket,enabled_sources,ontology_version,state_revision,status,branches,published,
   (state_revision<>(SELECT value::int FROM audit.runtime_meta WHERE key='state_revision')
     OR ontology_version<>(SELECT value FROM audit.runtime_meta WHERE key='active_version')) AS needs_refresh
 FROM semantic.rca_assessments;
CREATE VIEW semantic.active_rca AS
 SELECT DISTINCT ON (case_id) * FROM semantic.assessments WHERE NOT needs_refresh ORDER BY case_id,published DESC;

CREATE VIEW semantic.actions AS
 SELECT seq_id,op_id,action_type,CASE status WHEN 'rolled_back' THEN 'undone'
    WHEN 'rejected' THEN 'rejected' ELSE 'committed' END AS status,
    target_entity,sim_time,created_at AS audit_timestamp,semantic_version AS ontology_version,
    entry_hash AS sha256,CASE WHEN action_type='undo_action' THEN request_payload_json::jsonb->>'auditId'
    ELSE op_id END AS audit_id
 FROM audit.prov_operations;

-- Identity-only participant view, restricted to objects linked by the graph.
-- Evolution replaces the empty projection inside its transaction.
CREATE VIEW semantic.gauges AS
 SELECT null::text AS id,null::text AS title_zh,null::text AS title_en WHERE false;
CREATE VIEW semantic.participants AS
 WITH assets(key,cls,zh,en) AS (
   SELECT 'building:'||id,':Building',name_zh,name_en FROM gis.buildings
   UNION ALL SELECT 'node:'||id,':Intersection',name_zh,name_en FROM gis.intersections
   UNION ALL SELECT 'edge:'||id,':RoadSegment',name_zh,name_en FROM gis.roads
   UNION ALL SELECT 'weather:'||id,':WeatherStation',name_zh,name_en FROM weather.stations
   UNION ALL SELECT 'company:'||slug,':Company',name_zh,name_en FROM hr.companies
   UNION ALL SELECT 'merchant:'||slug,':Merchant',name_zh,name_en FROM commerce.shops
   UNION ALL SELECT 'pump:'||id,':DrainagePump',id,id FROM ops.drainage_pumps
   UNION ALL SELECT 'emergency:'||id,':EmergencyVehicle',id,id FROM ops.emergency_vehicles
   UNION ALL SELECT 'sensor:'||id,CASE WHEN kind='env' THEN ':EnvSensor' ELSE ':FootfallSensor' END,id,id FROM iot.devices
 )
 SELECT * FROM assets WHERE key IN (SELECT participant FROM semantic.events UNION SELECT dst FROM semantic.entity_links
   UNION SELECT target_entity FROM semantic.actions)
 UNION ALL SELECT 'flood_sensor:'||id,':FloodSensor',title_zh,title_en FROM semantic.gauges
 WHERE (SELECT value FROM audit.runtime_meta WHERE key='active_version')='v1.1';
CREATE VIEW semantic.entities AS
 SELECT id AS entity_key, ':TimeWindow'::text AS class_name,title_zh,title_en,
 description_zh,description_en,start_sim_time,end_sim_time,NULL::text AS case_id,NULL::text AS branch_id,
 NULL::text AS status,NULL::text AS evidence_ref FROM semantic.time_windows
 UNION ALL SELECT e.id,CASE WHEN e.branch_id IS NULL THEN ':IncidentEvent' ELSE ':RootCauseEvent' END,
 e.title_zh,e.title_en,a.branches->coalesce(e.branch_id,'incident')->>'zh',a.branches->coalesce(e.branch_id,'incident')->>'en',
 w.start_sim_time,w.end_sim_time,e.case_id,e.branch_id,
 CASE WHEN e.branch_id IS NULL THEN a.status ELSE a.branches->e.branch_id->>'status' END,
 concat_ws(' · ', e.evidence_ref, nullif(a.branches->e.branch_id->>'refs',''),a.branches->'incident'->>'bounds')
 FROM semantic.events e JOIN semantic.time_windows w ON w.id=e.window_id LEFT JOIN semantic.active_rca a USING(case_id)
 UNION ALL SELECT id,':Document',title_zh,title_en,excerpt_zh,excerpt_en,NULL,NULL,NULL,NULL,modality,version FROM semantic.documents
 UNION ALL SELECT id,':ActionType',title_zh,title_en,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL FROM semantic.capabilities
 UNION ALL SELECT 'action:'||op_id,':ActionExecution','操作 '||op_id,'Action '||op_id,action_type,action_type,
 sim_time,NULL,NULL,NULL,status,audit_id FROM semantic.actions
 UNION ALL SELECT key,cls,zh,en,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL FROM semantic.participants;

CREATE VIEW semantic.links AS
 SELECT src,predicate,dst,NULL::text AS evidence_status FROM semantic.entity_links
 WHERE min_version <= (SELECT value FROM audit.runtime_meta WHERE key='active_version')
 UNION ALL SELECT id,'during',window_id,NULL FROM semantic.events
 UNION ALL SELECT id,'involves',participant,NULL FROM semantic.events WHERE participant IS NOT NULL
 UNION SELECT window_id,'includesEntity',participant,NULL FROM semantic.events WHERE participant IS NOT NULL
 UNION ALL SELECT e.id,'candidateCause','event:'||e.case_id,a.branches->e.branch_id->>'status'
 FROM semantic.events e LEFT JOIN semantic.active_rca a USING(case_id) WHERE e.branch_id IS NOT NULL
 UNION ALL SELECT 'action:'||op_id,'targets',target_entity,NULL FROM semantic.actions
 WHERE target_entity NOT LIKE 'schema:%' AND (target_entity NOT LIKE 'flood_sensor:%' OR
 (SELECT value FROM audit.runtime_meta WHERE key='active_version')='v1.1')
 UNION ALL SELECT 'action:'||a.op_id,'executes',c.id,NULL FROM semantic.actions a
 JOIN semantic.capabilities c ON c.id='action-type:'||CASE a.action_type
 WHEN 'dispatch_flood_sensor_pump' THEN 'dispatch_drainage_pump' ELSE a.action_type END
 UNION ALL SELECT 'action:'||op_id,'undoes','action:'||audit_id,NULL FROM semantic.actions WHERE status='undone'
 UNION ALL SELECT 'action:'||op_id,'during',w.id,NULL FROM semantic.actions a
 JOIN semantic.time_windows w ON a.sim_time>=w.start_sim_time AND a.sim_time<w.end_sim_time;
GRANT USAGE ON SCHEMA semantic TO city_public_reader, city_detail_reader;
GRANT SELECT ON semantic.entities,semantic.links,semantic.actions,semantic.assessments TO city_public_reader, city_detail_reader;
`;

const windows: Record<CaseId, [string, string, string, number, number, string, string]> = {
  footfall_surge: [
    'mon-morning-rush',
    '周一早高峰',
    'Monday rush',
    at(0, 7, 30),
    at(0, 8, 30),
    '客流回看一小时',
    'One hour of café entries',
  ],
  er_congestion: [
    'mon-evening-peak',
    '周一晚高峰',
    'Monday peak',
    at(0, 18),
    at(0, 18, 30),
    '医院急救通道',
    'Hospital approach',
  ],
  culvert_flooding: [
    'tue-storm',
    '周二暴雨',
    'Tuesday storm',
    at(1, 17),
    at(1, 17, 30),
    '下穿涵洞排涝',
    'Underpass drainage',
  ],
  sensor_anomaly: [
    'sat-afternoon',
    '周六午后',
    'Saturday PM',
    at(5, 14),
    at(5, 14, 30),
    '传感器交叉校验',
    'Cross-check sensor readings',
  ],
};
const branches: Record<CaseId, string[][]> = {
  er_congestion: [
    [
      'exits',
      'starlight_exit_surge',
      '星河集中离场',
      'Starlight exits',
      'company:starlight',
      'hr.access_events',
    ],
    ['signal', 'short_green_bottleneck', '短绿灯瓶颈', 'Short green', 'node:7', 'traffic.signal_phases'],
    ['closure', 'road_closure', '道路封闭', 'Road closure', 'edge:14', 'gis.roads'],
  ],
  culvert_flooding: [
    ['rain', 'tue_heavy_rain', '暴雨汇流', 'Storm runoff', 'weather:WX01', 'weather.observations'],
    ['pump', 'pump_low_power', '泵站低功率', 'Low pump power', 'pump:PUMP-01', 'ops.drainage_pumps'],
    ['depth', 'culvert_depth', '涵洞水深', 'Culvert depth', 'edge:14', 'ops.entity_observations_ts'],
    ['hardware', 'pump_failure', '泵站故障', 'Pump failure', 'pump:PUMP-01', 'ops.drainage_pumps'],
  ],
  sensor_anomaly: [
    ['target', 'e05_hardware_drift', 'E05 硬件漂移', 'E05 drift', 'sensor:E05', 'iot.env_readings'],
    ['alternative', 'local_heat', '区域高温', 'Local heat', 'weather:WX01', 'weather.observations'],
  ],
  footfall_surge: [
    [
      'arrivals',
      's01_commuter_rush',
      '通勤到达高峰',
      'Commuter rush',
      'company:starlight',
      'hr.access_events',
    ],
    [
      'entries',
      's01_entries',
      'S01 到店客流',
      'S01 entries',
      'merchant:shiguang_cafe',
      'iot.footfall_events',
    ],
    ['miscount', 's01_miscount', '计数误差', 'Counter error', 'sensor:S01', 'commerce.member_purchases'],
  ],
};
const dictionary: Record<string, RegExp> = {
  'building:10': /市医院|city hospital/i,
  'edge:14': /下穿涵洞|underpass/i,
  'node:7': /路口 7|intersection 7/i,
  'pump:PUMP-01': /\bPUMP-01\b/i,
  'event:er_congestion': /医院门口排队|hospital queue/i,
  'event:culvert_flooding': /涵洞积水|underpass flooding/i,
  'action-type:dispatch_drainage_pump': /启动排涝|dispatch the pump/i,
  'action-type:activate_emergency_corridor': /开通急救通道|activate the emergency corridor/i,
};
export function extractDocumentLinks(text: string) {
  return Object.keys(dictionary).filter((key) => dictionary[key].test(text));
}
const documents = [
  [
    'sop-er-corridor',
    '急救通道预案',
    'ER corridor SOP',
    '2.1',
    'SOP',
    '# 市医院 · 急救通道\n1. 核实医院门口排队情况，确认路口 7 行人已清空。\n2. 经调度员批准，开通急救通道。记录通行时间。',
    '# City Hospital · ER corridor\n1. Check the hospital queue and pedestrian clearance at intersection 7.\n2. With dispatch approval, activate the emergency corridor. Log transit time.',
  ],
  [
    'sop-culvert-drainage',
    '涵洞排涝预案',
    'Drainage SOP',
    '1.3',
    'SOP',
    '# 下穿涵洞积水\n1. 核对 PUMP-01 供电余量与现场水位。\n2. 经审批启动排涝，每十分钟复核水位。',
    '# Underpass flooding\n1. Verify PUMP-01 grid headroom and depth on site.\n2. On approval, dispatch the pump. Recheck every ten minutes.',
  ],
  [
    'ticket-underpass-water',
    '市民报告 · 涵洞积水',
    'Citizen report · Underpass flooding',
    '1',
    'Citizen report',
    '周二傍晚，下穿涵洞积水漫到路缘，行人都在绕行，麻烦来看看。',
    'Tuesday evening the underpass flooding reached the curb. Everyone is walking around it. Please check.',
  ],
  [
    'ticket-hospital-queue',
    '市民报告 · 医院门口排队',
    'Citizen report · Hospital queue',
    '1',
    'Citizen report',
    '在市医院门口排队等了两轮信号灯，后面有救护车，能帮忙疏导一下吗？',
    'The City Hospital queue has barely moved in two light cycles. An ambulance is behind us. Could someone direct traffic?',
  ],
];
export function graphSeed(quote: (v: string | null) => string) {
  const sql: string[] = [];
  function insert(table: string, ...values: (string | null | number)[]) {
    sql.push(
      `INSERT INTO semantic.${table} VALUES (${values.map((v) => (typeof v === 'number' ? v : quote(v))).join(',')});`,
    );
  }
  for (const id of Object.keys(cases) as CaseId[]) {
    const [slug, zh, en, start, end, dz, de] = windows[id],
      w = 'time:' + slug;
    insert('time_windows', w, zh, en, dz, de, start, end);
    const participant = {
      er_congestion: 'emergency:AMB-01',
      culvert_flooding: 'edge:14',
      sensor_anomaly: 'sensor:E05',
      footfall_surge: 'sensor:S01',
    }[id];
    insert('events', 'event:' + id, cases[id].title.zh, cases[id].title.en, id, null, w, participant, null);
    for (const [branch, key, z, e, p, ref] of branches[id])
      insert('events', 'event:' + key, z, e, id, branch, w, p, ref);
  }
  for (const [key, z, e, p, c] of [
    ['adjust_signal_timing', '调整信号配时', 'Adjust signal', 'node:7', 'er_congestion'],
    ['activate_emergency_corridor', '开通急救通道', 'Open ER route', 'emergency:AMB-01', 'er_congestion'],
    ['dispatch_drainage_pump', '启动排涝', 'Dispatch pump', 'pump:PUMP-01', 'culvert_flooding'],
    ['close_road_corridor', '封闭道路', 'Close road', 'edge:14', 'culvert_flooding'],
  ]) {
    const type = 'action-type:' + key;
    insert('capabilities', type, z, e);
    insert('entity_links', type, 'targets', p);
    insert('entity_links', 'event:' + c, 'responseOption', type);
  }
  insert('entity_links', 'event:er_congestion', 'involves', 'building:10');
  insert('entity_links', 'time:mon-evening-peak', 'includesEntity', 'building:10');
  for (const [key, z, e, version, kind, zh, en] of documents) {
    insert('documents', 'doc:' + key, z, e, version, kind, zh, en);
    for (const link of extractDocumentLinks(zh + ' ' + en))
      insert('entity_links', 'doc:' + key, kind === 'SOP' ? 'references' : 'reports', link);
  }
  return sql.join('\n');
}
