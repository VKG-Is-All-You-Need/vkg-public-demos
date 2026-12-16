import type { PgRuntime, PgTransaction } from 'vkg-browser-runtime/pgRuntime';
import { ALL_SOURCES, type SourceId } from '../lib/city/sources';
import { at, dayOf, DAY, DAY_COUNT } from '../lib/city/time';
import { ensureDayHydrated } from './cityQueriesPg';
import type { PlaybookId } from './playbooks';
import type { SemanticVersionId } from './semanticBundles';

const text = (zh: string, en: string) => ({ zh, en });
type Label = ReturnType<typeof text>;
export const cases = {
  er_congestion: {
    time: at(0, 18, 15),
    title: text('急救车超时与医院门口拥堵', 'ER delay and hospital gate congestion'),
    short: text('急救拥堵', 'ER delay'),
  },
  culvert_flooding: {
    time: at(1, 17),
    title: text('暴雨下穿涵洞积水', 'Storm underpass flooding'),
    short: text('涵洞积水', 'Flooding'),
  },
  sensor_anomaly: {
    time: at(5, 14),
    title: text('环境传感器读数异常', 'Environmental sensor anomaly'),
    short: text('传感器异常', 'Sensor drift'),
  },
};
export type CaseId = keyof typeof cases;
export interface RcaInput {
  caseId: CaseId;
  simTime?: number;
  enabledSources?: ReadonlySet<SourceId>;
}
type Status = 'confirmed' | 'mitigated' | 'inconclusive' | 'source_missing';
type Branch = Status | 'ruled_out';
type Origin = 'direct_observation' | 'model_inference' | 'counterfactual' | 'missing_source';
export interface RcaNode {
  id: string;
  entityKey: string;
  role: 'root_cause' | 'propagation' | 'symptom' | 'excluded' | 'sensor';
  branchStatus: Branch;
  step: number;
  metric: string;
  label: Label;
  name: Label;
  evidenceIds: string[];
}
export interface RcaEvidence {
  id: string;
  branchId: string;
  sourceId: SourceId;
  label: Label;
  sql: string;
  params: unknown[];
  sampledAt: number;
  valueDisplay: string;
  origin: Origin;
}
export interface RcaResult {
  caseId: CaseId;
  simTime: number;
  windowStart: number;
  windowEnd: number;
  dayIdx: number;
  ontologyVersion: SemanticVersionId;
  stateRevision: number;
  status: Status;
  confidence: { score: number; tier: 'high' | 'medium' | 'low'; maxWeight: number; earnedWeight: number };
  sourceCoverage: { sourceId: SourceId; active: boolean; participates: boolean }[];
  nodes: RcaNode[];
  edges: {
    id: string;
    fromNodeId: string;
    toNodeId: string;
    kind: 'causes' | 'propagates' | 'monitors' | 'ruled_out';
    status: Branch;
    label: Label;
  }[];
  counterfactuals: {
    branchId: string;
    label: Label;
    before: number;
    after: number;
    delta: number;
    evidenceIds: string[];
  }[];
  excludedFactors: RcaNode[];
  evidence: RcaEvidence[];
  recommendedPlaybooks: PlaybookId[];
  recommendedSimTime: number;
}

// Fixed denominators. A road model earns 40% of the depth slot.
// Corroboration, alternative scenarios and duplicated measurements earn no extra points.
const weights = {
  er_congestion: { exits: 22, signal: 17, road: 13, queue: 12, eta: 18, rain: 9, devices: 9 },
  culvert_flooding: { rain: 16, road: 12, pump: 12, depth: 60 },
  sensor_anomaly: { target: 35, station: 25, neighbors: 30, trees: 10 },
};
export function confidenceFor(caseId: CaseId, credits: Map<string, number>): RcaResult['confidence'] {
  const slots = Object.entries(weights[caseId]);
  const maxWeight = slots.reduce((sum, [, w]) => sum + w, 0);
  const earnedWeight = slots.reduce((sum, [id, w]) => sum + w * (credits.get(id) ?? 0), 0);
  const score = Math.round((100 * earnedWeight) / maxWeight);
  return { score, tier: score >= 85 ? 'high' : score >= 60 ? 'medium' : 'low', maxWeight, earnedWeight };
}

export function classifySensor(target: number, station: number, neighbors: number) {
  const deviation = target - station,
    local = neighbors - station;
  if (![target, station, neighbors].every(Number.isFinite) || Math.abs(deviation) <= 3.5)
    return 'inconclusive';
  if (Math.abs(target - neighbors) > 3.5 && Math.abs(local) <= 2) return 'drift';
  if (Math.abs(local) > 3.5 && local * deviation > 0 && Math.abs(target - neighbors) <= 2) return 'regional';
  return 'inconclusive';
}

const weatherName = text('气象站 WX01', 'WX01');
const roadName = text('医院西路段', 'West access');
const gateName = text('医院路口', 'Junction 7');
const pumpName = text('泵站 PUMP-01', 'PUMP-01');
const rainSql = `SELECT s.id, o.precipitation, o.sim_time FROM weather.stations s
 CROSS JOIN weather.observations o WHERE s.id=$1 AND o.sim_time >= $2 AND o.sim_time < $3
 ORDER BY o.precipitation DESC, o.sim_time LIMIT 1`;
const roadSql = `SELECT node_a,node_b,is_hospital_lifeline,status,flood_depth_cm,depression_m,
 (SELECT count(*)::int FROM gis.roads WHERE is_hospital_lifeline) AS routes
 FROM gis.roads WHERE id=$1`;
const exitSql = `SELECT count(*) FILTER (WHERE a.sim_time >= $2 AND a.sim_time < $3)::int AS exits,
 count(*) FILTER (WHERE a.sim_time >= $2 - 7200 AND a.sim_time < $3 - 7200)::int AS normal
 FROM hr.companies c JOIN hr.access_events a ON c.id=a.company_id
 WHERE c.slug=$1 AND a.kind='out' AND a.day_idx=$4 GROUP BY c.id`;
const signalSql = `SELECT s.ns_green_sec AS green, c.peak_green_sec AS peak, c.exits_per_green_second AS rate
 FROM traffic.signal_phases s JOIN traffic.departure_corridors c ON c.intersection_id=s.intersection_id
 WHERE c.company_slug=$1 AND c.intersection_id=$2 AND c.road_id=$3`;
const loadSql = `SELECT greatest(0, $1::int - floor($2::int * $3::numeric))::int AS overflow`;
const queueSql = `SELECT q.value AS queue,q.threshold,s.value AS speed,q.sim_time
 FROM ops.entity_observations_ts q JOIN ops.entity_observations_ts s USING(sim_time)
 WHERE q.entity_id=$1 AND q.metric='queue_vehicles' AND s.entity_id=$2 AND s.metric='avg_speed_kmh'
 AND q.sim_time=$3`;
const etaSql = `SELECT v.eta_minutes,v.status,d.value AS dispatch,h.value AS hospital,d.threshold,d.sim_time
 FROM ops.emergency_vehicles v JOIN ops.entity_observations_ts d ON d.entity_id='emergency:'||v.id
 JOIN ops.entity_observations_ts h ON h.entity_id='building:'||v.home_building_id AND h.sim_time=d.sim_time
 WHERE v.id=$1 AND d.metric='dispatch_eta_min' AND h.metric='er_ambulance_eta_min'
 AND d.sim_time=$2 AND d.threshold IS NOT NULL`;
const devicesSql = `SELECT count(*)::int AS total, count(*) FILTER (WHERE d.status='online'
 AND r.temp_c IS NOT NULL AND r.fault_kind IS NULL)::int AS healthy
 FROM iot.devices d LEFT JOIN iot.env_readings r ON d.id=r.device_id AND r.sim_time=$1
 WHERE d.kind='env' AND (d.x-$2)^2+(d.y-$3)^2 <= $4^2 HAVING count(*)>0`;
const pumpSql = `SELECT power_pct,status,target_road_id FROM ops.drainage_pumps
 WHERE id=$1 AND target_road_id=$2`;
const modelSql = `SELECT value AS depth,threshold,sim_time FROM ops.entity_observations_ts
 WHERE entity_id=$1 AND metric='flood_depth_cm' AND sim_time=$2 AND threshold IS NOT NULL`;
const gaugeSql = `SELECT s.id,s.road_id,s.linked_pump_id,s.alert_threshold_cm AS threshold,r.depth_cm AS depth,r.sim_time
 FROM hydro_ext.flood_sensors s JOIN hydro_ext.flood_readings r ON s.id=r.sensor_id
 WHERE s.id=$1 AND s.road_id=$2 AND s.linked_pump_id=$3 AND r.sim_time >= $4 AND r.sim_time < $5
 AND s.status IN ('online','alert') AND r.depth_cm>=0 ORDER BY r.sim_time DESC LIMIT 1`;
const sensorSql = `SELECT d.x, d.y, r.temp_c, r.humidity,
       r.fault_kind, r.sim_time
 FROM iot.devices d JOIN iot.env_readings r ON d.id=r.device_id
 WHERE d.id=$1 AND d.kind='env' AND r.sim_time=$2 AND r.temp_c IS NOT NULL`;
const stationSql = `SELECT s.id,o.temperature AS temp_c,o.humidity,o.sim_time
 FROM weather.stations s CROSS JOIN weather.observations o WHERE s.id=$1 AND o.sim_time=$2`;
const neighborsSql = `WITH nearby AS (
 SELECT d.id,r.temp_c,r.humidity,(d.x-t.x)^2+(d.y-t.y)^2 AS distance2
 FROM iot.devices t CROSS JOIN iot.devices d JOIN iot.env_readings r ON d.id=r.device_id
 WHERE t.id=$1 AND d.id<>t.id AND d.kind='env' AND r.sim_time=$2 AND r.temp_c IS NOT NULL)
 SELECT (array_agg(id ORDER BY distance2,id))[1] AS nearest,count(*)::int AS n,
 percentile_cont(0.5) WITHIN GROUP (ORDER BY temp_c) AS temp_c,
 percentile_cont(0.5) WITHIN GROUP (ORDER BY humidity) AS humidity
 FROM nearby WHERE distance2 <= $3^2 HAVING count(*)>=2`;
const treesSql = `SELECT id,road_id,weather_id,count(*) OVER()::int AS n FROM gis.plantings
 WHERE sensor_id=$1 AND weather_id=$2 AND kind='tree' ORDER BY id LIMIT 1`;

type Road = {
  node_a: number;
  node_b: number;
  is_hospital_lifeline: boolean;
  status: string;
  flood_depth_cm: number;
  depression_m: number;
  routes: number;
};
type Reading = { temp_c: number; humidity: number };
type Row = { sim_time?: number };
const unknown = text('未取得有效观测', 'No valid observation');

class Snapshot {
  readonly credits = new Map<string, number>();
  readonly disconnected = new Map<string, SourceId[]>();
  constructor(
    readonly tx: PgTransaction,
    readonly result: RcaResult,
  ) {}
  async read<T extends object>(
    id: string,
    sources: SourceId[],
    label: Label,
    sql: string,
    params: unknown[],
    display: (row: T) => string,
    origin: Origin = 'direct_observation',
  ): Promise<T | undefined> {
    const r = this.result;
    const off = sources.filter((id) => {
      const entry = r.sourceCoverage.find((s) => s.sourceId === id)!;
      entry.participates = true;
      return !entry.active;
    });
    const record = (sourceId: SourceId, entry: Partial<RcaEvidence>) =>
      r.evidence.push({
        id: id + '-' + r.evidence.length,
        branchId: id,
        sourceId,
        label,
        sql,
        params,
        sampledAt: r.windowStart,
        valueDisplay: '—',
        origin,
        ...entry,
      });
    if (off.length) {
      this.disconnected.set(id, off);
      for (const source of off) record(source, { sql: '', params: [], origin: 'missing_source' });
      return;
    }
    const row = (await this.tx.query<T & Row>(sql, params)).rows[0];
    record(sources[0], { sampledAt: row?.sim_time ?? r.windowStart, valueDisplay: row ? display(row) : '—' });
    if (row && origin !== 'counterfactual') this.credits.set(id, origin === 'model_inference' ? 0.4 : 1);
    return row;
  }
  node(
    id: string,
    entityKey: string,
    name: Label,
    role: RcaNode['role'],
    status: Branch,
    label: Label,
    metric?: string,
  ) {
    const r = this.result,
      evidence = r.evidence.filter((e) => e.branchId === id);
    const off = this.disconnected.get(id);
    if (off) status = 'source_missing';
    if (status === 'inconclusive') this.credits.delete(id);
    const item: RcaNode = {
      id,
      entityKey,
      name,
      role,
      step: role === 'excluded' ? 0 : r.nodes.length + 1,
      branchStatus: status,
      label: off ? evidence[0].label : status === 'inconclusive' && !metric ? unknown : label,
      metric: off ? off.join(' + ').toUpperCase() : (metric ?? evidence[0]?.valueDisplay ?? '—'),
      evidenceIds: evidence.map((e) => e.id),
    };
    (role === 'excluded' ? r.excludedFactors : r.nodes).push(item);
    return item;
  }
  edge(from: RcaNode, to: RcaNode, kind: RcaResult['edges'][number]['kind']) {
    const pair = [from.branchStatus, to.branchStatus];
    const status = pair.includes('source_missing')
      ? 'source_missing'
      : pair.includes('inconclusive')
        ? 'inconclusive'
        : pair.includes('mitigated')
          ? 'mitigated'
          : from.branchStatus;
    const labels = {
      causes: text('导致', 'Causes'),
      propagates: text('传导', 'Propagates'),
      monitors: text('观测对照', 'Observation check'),
      ruled_out: text('已排除', 'Ruled out'),
    };
    this.result.edges.push({
      id: from.id + '-' + to.id,
      fromNodeId: from.id,
      toNodeId: to.id,
      kind,
      status,
      label: labels[kind],
    });
  }
  async common() {
    const { windowStart: a, windowEnd: b } = this.result;
    const rain = await this.read<{ precipitation: number }>(
      'rain',
      ['weather'],
      text('降水强度', 'Precipitation'),
      rainSql,
      ['WX01', a, b],
      (v) => v.precipitation + ' mm',
    );
    const road = await this.read<Road>(
      'road',
      ['gis'],
      text('通道地形与通行状态', 'Topology and access'),
      roadSql,
      [14],
      (v) => `#${v.node_a}–#${v.node_b} · ${v.status} · −${v.depression_m} m · ${v.flood_depth_cm} cm`,
    );
    return { rain, road };
  }
  exclude(base: RcaNode, id: string, label: Label, ok: boolean, metric: string) {
    this.result.excludedFactors.push({
      ...base,
      id,
      role: 'excluded',
      step: 0,
      label,
      metric,
      branchStatus:
        base.branchStatus === 'source_missing' ? 'source_missing' : ok ? 'ruled_out' : 'inconclusive',
    });
  }
}

async function congestion(s: Snapshot): Promise<Status> {
  const { windowStart: a, windowEnd: b, dayIdx } = s.result;
  const { rain, road } = await s.common();
  const flow = await s.read<{ exits: number; normal: number }>(
    'exits',
    ['hr'],
    text('企业离场记录', 'Company exits'),
    exitSql,
    ['starlight', a, b, dayIdx],
    (v) => `${v.exits} / 30 min · −2 h: ${v.normal}`,
  );
  const phase = await s.read<{ green: number; peak: number; rate: number }>(
    'signal',
    ['traffic'],
    text('南北相位与通道余量', 'N–S phase and spare capacity'),
    signalSql,
    ['starlight', 7, 14],
    (v) => `${v.green} s · ${v.rate}/s`,
  );
  const q = await s.read<{ queue: number; threshold: number; speed: number }>(
    'queue',
    ['ops'],
    text('排队长度与道路速度', 'Queue and road speed'),
    queueSql,
    ['node:7', 'edge:14', a],
    (v) => `${v.queue} / ${v.threshold} · ${v.speed} km/h`,
  );
  const eta = await s.read<{
    dispatch: number;
    hospital: number;
    eta_minutes: number;
    threshold: number;
    status: string;
  }>(
    'eta',
    ['ops'],
    text('调度、急诊与车辆 ETA', 'Dispatch, ER and vehicle ETA'),
    etaSql,
    ['AMB-01', a],
    (v) => `${v.dispatch} / ${v.hospital} / ${v.eta_minutes} min · SLA ${v.threshold} · ${v.status}`,
  );
  const monitor = await s.read<{ healthy: number; total: number }>(
    'devices',
    ['iot'],
    text('路口设备在线与上报状态', 'Junction telemetry health'),
    devicesSql,
    [a, 320, 360, 200],
    (v) => v.healthy + '/' + v.total,
  );
  const surge = flow && flow.exits > flow.normal;
  const short = phase && phase.green < phase.peak;
  const sole = road?.is_hospital_lifeline && road.routes === 1 && [road.node_a, road.node_b].includes(7);
  const delay = eta && eta.dispatch > eta.threshold && eta.hospital > eta.threshold;
  const cleared = eta && eta.dispatch <= eta.threshold && eta.hospital <= eta.threshold;
  const queue = q && q.queue > q.threshold;
  let overflow: number | undefined;
  if (flow && phase && sole && surge && short) {
    const simulate = async (id: string, n: number, green: number, label: Label) =>
      (
        await s.read<{ overflow: number }>(
          id,
          ['traffic', 'hr', 'gis'],
          label,
          loadSql,
          [n, green, phase.rate],
          (v) => String(v.overflow),
          id === 'load' ? 'model_inference' : 'counterfactual',
        )
      )?.overflow;
    overflow = await simulate('load', flow.exits, phase.green, text('模型溢出量', 'Modeled overflow'));
    if (overflow !== undefined && overflow > 0) {
      for (const [branchId, n, green, label] of [
        [
          'exits',
          flow.normal,
          phase.green,
          text(`离场 ${flow.exits} → ${flow.normal}`, `Exits ${flow.exits} → ${flow.normal}`),
        ],
        [
          'signal',
          flow.exits,
          phase.peak,
          text(`绿灯 ${phase.green} → ${phase.peak} s`, `Green ${phase.green} → ${phase.peak} s`),
        ],
      ] as const) {
        const after = await simulate(branchId, n, green, label);
        if (after === undefined) continue;
        s.result.counterfactuals.push({
          branchId,
          label,
          before: overflow,
          after,
          delta: after - overflow,
          evidenceIds: s.result.evidence
            .filter(
              (e) =>
                e.branchId === branchId ||
                (e.origin !== 'counterfactual' && ['load', 'signal', 'exits', 'road'].includes(e.branchId)),
            )
            .map((e) => e.id),
        });
      }
    }
  }
  const exits = s.node(
    'exits',
    'company:starlight',
    text('星河科技', 'Starlight Tech'),
    'root_cause',
    surge ? 'confirmed' : 'inconclusive',
    surge ? text('集中离场', 'Departure surge') : text('未见离场高峰', 'No departure surge'),
    flow && `${flow.exits} / 30 min`,
  );
  const signal = s.node(
    'signal',
    'node:7',
    gateName,
    'root_cause',
    !phase ? 'inconclusive' : short ? 'confirmed' : 'mitigated',
    short ? text('南北绿灯偏短', 'Short N–S green') : text('南北绿灯已延长', 'Extended N–S green'),
    phase && phase.green + ' s',
  );
  const line = s.node(
    'road',
    'edge:14',
    roadName,
    'propagation',
    sole ? 'confirmed' : 'inconclusive',
    sole ? text('唯一急救通道', 'Only ER access') : text('急救通道核验', 'Check ER access'),
    road && `#${road.node_a} – #${road.node_b}`,
  );
  const wait = s.node(
    'queue',
    'building:10',
    text('市立医院', 'City Hospital'),
    'propagation',
    !q ? 'inconclusive' : queue ? 'confirmed' : 'mitigated',
    queue ? text('入口排队超限', 'Gate queue above limit') : text('排队未超限', 'Queue within limit'),
    q && `${q.queue} · ${q.speed} km/h`,
  );
  const vehicle = s.node(
    'eta',
    'emergency:AMB-01',
    text('急救车 AMB-01', 'AMB-01'),
    'symptom',
    delay ? 'confirmed' : cleared ? 'mitigated' : 'inconclusive',
    delay ? text('到达超时', 'Late arrival') : text('到达时限核验', 'Arrival check'),
    eta && `${eta.dispatch} / ${eta.threshold} min`,
  );
  s.edge(exits, line, 'causes');
  s.edge(signal, line, 'causes');
  s.edge(line, wait, 'propagates');
  s.edge(wait, vehicle, 'propagates');
  s.node(
    'rain',
    'weather:WX01',
    weatherName,
    'excluded',
    rain && rain.precipitation < 3 ? 'ruled_out' : 'inconclusive',
    text('强降雨干扰', 'Heavy rainfall'),
  );
  s.node(
    'devices',
    'sensor:E05',
    text('路口设备', 'Gate devices'),
    'excluded',
    monitor && monitor.healthy === monitor.total ? 'ruled_out' : 'inconclusive',
    text('监测中断', 'Telemetry outage'),
  );
  s.exclude(line, 'closure', text('道路封闭', 'Road closure'), road?.status === 'open', road?.status ?? '—');
  if (cleared && (eta.status === 'en_route' || (!short && phase && !queue && q))) return 'mitigated';
  return delay &&
    queue &&
    overflow !== undefined &&
    overflow > 0 &&
    road?.status === 'open' &&
    rain &&
    rain.precipitation < 3 &&
    monitor &&
    monitor.healthy === monitor.total
    ? 'confirmed'
    : 'inconclusive';
}

async function flooding(s: Snapshot): Promise<Status> {
  const { windowStart: a, windowEnd: b, ontologyVersion } = s.result;
  const direct = ontologyVersion === 'v1.1';
  const { rain, road } = await s.common();
  const pump = await s.read<{ power_pct: number; status: string }>(
    'pump',
    ['ops', 'gis'],
    text('泵站功率与状态', 'Pump power and status'),
    pumpSql,
    ['PUMP-01', 14],
    (v) => v.power_pct + '% · ' + v.status,
  );
  type Depth = { depth: number; threshold: number };
  const model = await s.read<Depth>(
    direct ? 'model' : 'depth',
    ['ops', 'gis'],
    text('道路模拟水深', 'Modeled road depth'),
    modelSql,
    ['edge:14', a],
    (v) => v.depth + ' cm',
    'model_inference',
  );
  const depth = direct
    ? await s.read<Depth>(
        'depth',
        ['iot', 'gis'],
        text('FS-01 水位直读', 'FS-01 gauge reading'),
        gaugeSql,
        ['FS-01', 14, 'PUMP-01', a, b],
        (v) => `${v.depth} / ${v.threshold} cm`,
      )
    : model;
  const wet = rain && rain.precipitation > 0;
  const low = road && road.depression_m > 0;
  const healthy = pump && ['active', 'standby', 'operational'].includes(pump.status);
  const boosted = healthy && pump.status === 'active' && pump.power_pct > 25;
  const high = depth && depth.depth >= depth.threshold;
  const drained = depth && !high && boosted;
  const storm = s.node(
    'rain',
    'weather:WX01',
    weatherName,
    'root_cause',
    wet ? 'confirmed' : 'inconclusive',
    wet ? text('降雨汇流', 'Rainfall') : text('未见降雨', 'No rainfall'),
  );
  const power = s.node(
    'pump',
    'pump:PUMP-01',
    pumpName,
    'root_cause',
    !healthy ? 'inconclusive' : boosted ? 'mitigated' : 'confirmed',
    boosted ? text('已增功排涝', 'Pump boosted') : text('低功率待机', 'Low standby power'),
    pump && pump.power_pct + '%',
  );
  const underpass = s.node(
    'road',
    'edge:14',
    roadName,
    'propagation',
    low ? 'confirmed' : 'inconclusive',
    low ? text('低洼涵洞汇水', 'Low-lying underpass') : text('涵洞地形核验', 'Check elevation'),
    road && '−' + road.depression_m + ' m',
  );
  const water = s.node(
    'depth',
    direct ? 'flood_sensor:FS-01' : 'edge:14',
    direct ? text('水位计 FS-01', 'FS-01') : roadName,
    'symptom',
    high ? 'confirmed' : drained ? 'mitigated' : 'inconclusive',
    high ? text('水深超过预警线', 'Depth above alert') : text('水深低于预警线', 'Below alert'),
    depth && `${depth.depth} / ${depth.threshold} cm`,
  );
  s.edge(storm, underpass, 'causes');
  s.edge(power, underpass, 'causes');
  s.edge(underpass, water, direct ? 'monitors' : 'propagates');
  s.exclude(power, 'hardware', text('泵站硬件故障', 'Pump failure'), !!healthy, pump?.status ?? '—');
  s.exclude(
    underpass,
    'closure',
    text('道路封闭', 'Road closure'),
    road?.status === 'open',
    road?.status ?? '—',
  );
  if (model && direct)
    water.evidenceIds.push(...s.result.evidence.filter((e) => e.branchId === 'model').map((e) => e.id));
  if (drained) return 'mitigated';
  return high && wet && low && healthy && !boosted && road?.status === 'open' ? 'confirmed' : 'inconclusive';
}

async function sensor(s: Snapshot): Promise<Status> {
  const a = s.result.windowStart;
  const value = (v: Reading) => `${v.temp_c} °C · ${v.humidity}%`;
  const target = await s.read<Reading & { fault_kind: string | null }>(
    'target',
    ['iot'],
    text('温湿度与故障标记', 'Temperature, humidity and fault code'),
    sensorSql,
    ['E05', a],
    (v) => value(v) + ' · ' + (v.fault_kind ?? '—'),
  );
  const station = await s.read<Reading>(
    'station',
    ['weather'],
    text('气象基准', 'Station baseline'),
    stationSql,
    ['WX01', a],
    value,
  );
  const near = await s.read<Reading & { nearest: string; n: number }>(
    'neighbors',
    ['iot'],
    text('340 m 邻域中位数', '340 m neighborhood median'),
    neighborsSql,
    ['E05', a, 340],
    (v) => value(v) + ' · n=' + v.n,
  );
  const trees = await s.read<{ id: number; n: number; road_id: number; weather_id: string }>(
    'trees',
    ['gis'],
    text('周边树木与气象关联', 'Trees and station link'),
    treesSql,
    ['E05', 'WX01'],
    (v) => `n=${v.n} · #${v.road_id} · ${v.weather_id}`,
  );
  const verdict =
    target && station && near ? classifySensor(target.temp_c, station.temp_c, near.temp_c) : 'inconclusive';
  // fault_kind corroborates the comparison but cannot override conflicting neighbors.
  const drift = verdict === 'drift',
    regional = verdict === 'regional';
  const ref = s.node(
    'station',
    'weather:WX01',
    weatherName,
    'sensor',
    station ? 'confirmed' : 'inconclusive',
    text('气象基准', 'Station baseline'),
  );
  const peers = s.node(
    'neighbors',
    near ? 'sensor:' + near.nearest : '',
    text(near?.nearest ?? '邻站', near?.nearest ?? 'Peers'),
    'sensor',
    near ? 'confirmed' : 'inconclusive',
    text('340 m 邻域中位数', '340 m median'),
    near && value(near),
  );
  const green = s.node(
    'trees',
    trees ? 'tree:' + trees.id : '',
    text('附近树木', 'Nearby tree'),
    'sensor',
    trees ? 'confirmed' : 'inconclusive',
    text('微气候背景', 'Local canopy'),
    trees && '× ' + trees.n,
  );
  const result = s.node(
    'target',
    'sensor:E05',
    text('传感器 E05', 'E05'),
    'root_cause',
    drift || regional ? 'confirmed' : 'inconclusive',
    drift
      ? text('单点硬件漂移，建议检修', 'Single-point drift, inspect hardware')
      : regional
        ? text('区域或微气候真实变化', 'Regional or microclimate event')
        : text('异常原因待核实', 'Cause unresolved'),
    target && value(target),
  );
  for (const check of [ref, peers, green]) s.edge(check, result, 'monitors');
  if (drift && target?.fault_kind !== 'drift') s.credits.set('target', 0.4);
  if (drift || regional)
    s.exclude(
      peers,
      'alternative',
      drift ? text('区域同步升温', 'Regional warming') : text('单点硬件漂移', 'Isolated drift'),
      true,
      near ? value(near) : '—',
    );
  return drift || regional ? 'confirmed' : 'inconclusive';
}

export function createRcaEngine(
  pg: PgRuntime,
  activeSources: () => ReadonlySet<SourceId> = () => new Set(ALL_SOURCES),
) {
  const cache = new Map<string, RcaResult>();
  return async ({
    caseId,
    simTime = cases[caseId]?.time,
    enabledSources = activeSources(),
  }: RcaInput): Promise<RcaResult> => {
    if (
      !Object.hasOwn(cases, caseId) ||
      !Number.isFinite(simTime) ||
      simTime < 0 ||
      simTime >= DAY * DAY_COUNT
    )
      throw Error('Invalid RCA window');
    const sources = new Set(enabledSources);
    const dayIdx = dayOf(simTime),
      windowStart = Math.floor(simTime / 1800) * 1800;
    await ensureDayHydrated(pg, dayIdx);
    return pg.runTransaction(async (tx) => {
      await tx.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const meta = await tx.query<{ ontology: SemanticVersionId; revision: number }>(`SELECT
        max(value) FILTER (WHERE key='active_version') AS ontology,
        max(value) FILTER (WHERE key='state_revision')::int AS revision FROM audit.runtime_meta`);
      const { ontology: ontologyVersion, revision: stateRevision } = meta.rows[0];
      const key = JSON.stringify([caseId, windowStart, [...sources].sort(), ontologyVersion, stateRevision]);
      const hit = cache.get(key);
      if (hit) return { ...structuredClone(hit), simTime, recommendedSimTime: simTime };
      const result: RcaResult = {
        caseId,
        simTime,
        dayIdx,
        windowStart,
        windowEnd: windowStart + 1800,
        ontologyVersion,
        stateRevision,
        status: 'inconclusive',
        confidence: confidenceFor(caseId, new Map()),
        nodes: [],
        edges: [],
        counterfactuals: [],
        excludedFactors: [],
        evidence: [],
        sourceCoverage: ALL_SOURCES.map((sourceId) => ({
          sourceId,
          active: sources.has(sourceId),
          participates: false,
        })),
        recommendedPlaybooks:
          caseId === 'er_congestion'
            ? ['hospital_signal_opt', 'emergency_bypass']
            : caseId === 'culvert_flooding'
              ? ['stormwater_pump']
              : [],
        recommendedSimTime: simTime,
      };
      const s = new Snapshot(tx, result);
      const status = await { er_congestion: congestion, culvert_flooding: flooding, sensor_anomaly: sensor }[
        caseId
      ](s);
      result.status = s.disconnected.size ? 'source_missing' : status;
      result.confidence = confidenceFor(caseId, s.credits);
      if (cache.size >= 32) cache.delete(cache.keys().next().value!);
      cache.set(key, structuredClone(result));
      return result;
    });
  };
}
