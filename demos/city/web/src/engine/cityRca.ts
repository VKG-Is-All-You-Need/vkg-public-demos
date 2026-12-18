import { alertSql } from './cityEvolutionPacks';
import type { PgRuntime, PgTransaction } from 'vkg-browser-runtime/pgRuntime';
import { ALL_SOURCES, type SourceId } from '../lib/city/sources';
import { at, dayOf, DAY, DAY_COUNT, DAYS, formatTime, startOfDay } from '../lib/city/time';
import { termIn } from '../lib/geo/names';
import { ensureDayHydrated } from './cityQueriesPg';
import type { PlaybookId } from './playbooks';
import type { SemanticVersionId } from './semanticBundles';

import { cases, type CaseId } from './rcaCases';

const text = (zh: string, en: string) => ({ zh, en });
type Label = ReturnType<typeof text>;
export { cases, type CaseId } from './rcaCases';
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
  role: 'root_cause' | 'propagation' | 'symptom' | 'excluded' | 'sensor' | 'baseline' | 'corroboration';
  roleLabel: Label;
  metricLabel: Label;
  explanation: Label;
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
export interface RcaCandidate {
  id: string;
  labelZh: string;
  labelEn: string;
  role: 'root' | 'cascade' | 'ruled_out' | 'degraded' | 'unverified' | 'mitigated';
  confidence: number;
  basisZh: string;
  basisEn: string;
}
export interface RcaResult {
  candidates: RcaCandidate[];
  reasoningSteps: Label[];
  caseId: CaseId;
  simTime: number;
  windowStart: number;
  windowEnd: number;
  dayIdx: number;
  ontologyVersion: SemanticVersionId;
  stateRevision: number;
  status: Status;
  story: Label;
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
    explanation: Label;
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
// A derived view, an alternative scenario or a repeated measurement earns no extra points.
const weights = {
  er_congestion: { exits: 22, signal: 17, road: 13, queue: 12, eta: 18, rain: 9, devices: 9 },
  culvert_flooding: { rain: 16, road: 12, pump: 12, depth: 60 },
  sensor_anomaly: { target: 35, station: 25, neighbors: 30, trees: 10 },
  footfall_surge: { entries: 35, pos: 30, arrivals: 20, weather: 10, proximity: 5 },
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
const modelSql = `SELECT value AS depth,${alertSql} AS threshold,sim_time FROM ops.entity_observations_ts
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
 WHERE sensor_id=$1 AND weather_id=$2 AND kind='tree' AND road_id IS NOT NULL ORDER BY id LIMIT 1`;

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

const roles = {
  root_cause: text('根因', 'Root cause'),
  propagation: text('传导', 'Propagation'),
  symptom: text('表象', 'Symptom'),
  sensor: text('监测', 'Sensor'),
  baseline: text('对照', 'Baseline'),
  corroboration: text('印证', 'Corroboration'),
  excluded: text('已排除', 'Ruled out'),
};
const losses: Record<CaseId, Partial<Record<SourceId, Label>>> = {
  er_congestion: {
    hr: text(
      '企业与门禁已断开，无法核实星河科技离场对拥堵的影响。',
      'Access control is offline. Starlight departures cannot be verified.',
    ),
    traffic: text(
      '交通时序已断开，无法判断绿灯时长是否足够。',
      'Traffic data is offline. Green time cannot be checked.',
    ),
    gis: text(
      '城市基础数据已断开，无法核实急救通道数量及通行状态。',
      'GIS is offline. Access routes and closures are unverified.',
    ),
    ops: text(
      '应急调度已断开，排队和到院时间均无法核实。',
      'Dispatch is offline. Queue length and arrival time are unknown.',
    ),
    iot: text('物联网平台已断开，无法排除监测中断。', 'IoT is offline. A telemetry outage remains possible.'),
    weather: text(
      '气象观测已断开，无法排除强降雨干扰。',
      'Weather data is offline. Heavy rain remains possible.',
    ),
  },
  culvert_flooding: {
    weather: text(
      '气象观测已断开，无法核实降雨对积水的影响。',
      'Weather data is offline. Rainfall cannot be verified.',
    ),
    ops: text(
      '应急调度已断开，泵站功率与道路模型水深均不可用。',
      'Dispatch is offline. Pump power and modeled depth are unavailable.',
    ),
    gis: text(
      '城市基础数据已断开，无法核实涵洞地形与排水范围。',
      'GIS is offline. The depression and drainage area are unverified.',
    ),
    iot: text(
      '物联网平台已断开，无法读取 FS-01 的直接水深。',
      'IoT is offline. FS-01 cannot supply a direct reading.',
    ),
  },
  sensor_anomaly: {
    weather: text(
      '气象观测已断开，缺少 WX01 基准，无法核实漂移。',
      'Weather data is offline. Drift cannot be verified without WX01.',
    ),
    iot: text(
      '物联网平台已断开，E05 和邻域读数均不可用。',
      'IoT is offline. E05 and nearby readings are unavailable.',
    ),
    gis: text(
      '城市基础数据已断开，无法评估树木遮荫的影响。',
      'GIS is offline. Local shade cannot be assessed.',
    ),
  },
  footfall_surge: {
    commerce: text(
      '商户系统已断开，缺少独立收银记录，无法排除 S01 误报。',
      'Merchant data is offline. Without independent receipts, an S01 miscount remains possible.',
    ),
    hr: text(
      '企业与门禁已断开，无法核实通勤客流的贡献。',
      'Access control is offline. The commuter explanation is unverified.',
    ),
    gis: text(
      '城市基础数据已断开，无法核实门店与办公楼的距离。',
      'GIS is offline. The distance from the office to the café is unknown.',
    ),
    iot: text(
      '物联网平台已断开，无法核实 S01 进店人次。',
      'IoT is offline. The S01 entry count cannot be checked.',
    ),
    weather: text(
      '气象观测已断开，无法排除进店避雨的可能。',
      'Weather data is offline. Visitors may have sought shelter.',
    ),
  },
};
function combine(parts: (Label | undefined | false)[]): Label {
  const lines = parts.filter((p): p is Label => !!p);
  return text(lines.map((p) => p.zh).join(''), lines.map((p) => p.en).join(' '));
}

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
    const sample = r.caseId === 'footfall_surge' ? r.windowEnd : r.windowStart;
    record(sources[0], { sampledAt: row?.sim_time ?? sample, valueDisplay: row ? display(row) : '—' });
    if (row && origin !== 'counterfactual') this.credits.set(id, origin === 'model_inference' ? 0.4 : 1);
    return row;
  }
  // Candidate scores measure evidence support, not calibrated probabilities.
  // Reserve six weight units for unobserved causes. Downstream effects earn
  // only their own slots. For an excluded alternative, the residual share
  // shrinks as independent counterevidence accumulates.
  candidate(id: string, label: Label, role: RcaCandidate['role'], basis: Label, slots?: string[]) {
    const r = this.result;
    const credits = slots ? new Map(slots.map((key) => [key, this.credits.get(key) ?? 0])) : this.credits;
    const { earnedWeight, maxWeight } = confidenceFor(r.caseId, credits);
    const reserve = 6;
    const score =
      role === 'ruled_out'
        ? reserve / (earnedWeight + reserve)
        : role === 'unverified' || role === 'mitigated'
          ? 0
          : earnedWeight / (maxWeight + reserve);
    r.candidates.push({
      id,
      labelZh: label.zh,
      labelEn: label.en,
      role,
      confidence: earnedWeight ? Math.round(score * 100) : 0,
      basisZh: basis.zh,
      basisEn: basis.en,
    });
  }
  primary(confirmed: boolean | undefined, basis: Label, mitigated = false) {
    const missing = this.disconnected.values().next().value?.[0];
    const role = mitigated ? 'mitigated' : missing ? 'degraded' : confirmed ? 'root' : 'unverified';
    return { role, basis: missing && !mitigated ? this.loss(missing) : basis } as const;
  }
  loss(source: SourceId) {
    return losses[this.result.caseId][source] ?? unknown;
  }
  describe(...facts: (Label | undefined | false)[]) {
    const off = new Set([...this.disconnected.values()].flat());
    this.result.story = combine([
      ...facts,
      ...[...off].map((id) => this.loss(id)),
      off.size > 0 && text('证据减少，置信度下调。', 'Missing evidence lowers confidence.'),
    ]);
  }
  node(
    id: string,
    entityKey: string,
    name: Label,
    role: RcaNode['role'],
    status: Branch,
    label: Label,
    metric?: Label,
    explanation?: Label,
  ) {
    const r = this.result,
      evidence = r.evidence.filter((e) => e.branchId === id);
    const off = this.disconnected.get(id);
    if (off) status = 'source_missing';
    if (status === 'inconclusive') this.credits.delete(id);
    const metricLabel = off ? text('未接入', 'Offline') : (metric ?? text('暂无读数', 'No reading'));
    const item: RcaNode = {
      metricLabel,
      roleLabel:
        status === 'source_missing'
          ? text('缺源', 'Missing')
          : status === 'mitigated'
            ? text('已缓解', 'Mitigated')
            : status === 'inconclusive'
              ? text('待核实', 'Unverified')
              : roles[role],
      explanation: off ? combine(off.map((s) => this.loss(s))) : (explanation ?? unknown),
      id,
      entityKey,
      name,
      role,
      step: role === 'excluded' ? 0 : r.nodes.length + 1,
      branchStatus: status,
      label: off ? evidence[0].label : status === 'inconclusive' && !metric ? unknown : label,
      metric: metricLabel.en,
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
  exclude(base: RcaNode, id: string, label: Label, ok: boolean, explanation: Label) {
    this.result.excludedFactors.push({
      ...base,
      id,
      role: 'excluded',
      step: 0,
      label,
      roleLabel: roles.excluded,
      explanation: base.branchStatus === 'source_missing' ? base.explanation : explanation,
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
          explanation: text(
            `反事实推演 · 若${branchId === 'exits' ? '离场次数回到两小时前的 ' + n + ' 次' : '南北绿灯由 ' + phase.green + ' 秒延至 ' + green + ' 秒'}，预计排队溢出由 ${overflow} 辆降至 ${after} 辆。`,
            `If ${branchId === 'exits' ? 'departures returned to ' + n : 'green time rose from ' + phase.green + ' to ' + green + ' seconds'}, estimated overflow would fall from ${overflow} to ${after} vehicles.`,
          ),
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
  const window = formatTime(a) + '–' + formatTime(b);
  const bypass = eta?.status === 'en_route';
  const mitigated = cleared && (bypass || (phase && !short && q && !queue));
  const confirmed =
    delay &&
    queue &&
    overflow !== undefined &&
    overflow > 0 &&
    road?.status === 'open' &&
    rain &&
    rain.precipitation < 3 &&
    monitor &&
    monitor.healthy === monitor.total;
  const exits = s.node(
    'exits',
    'company:starlight',
    text('星河科技', 'Starlight Tech'),
    'root_cause',
    surge ? 'confirmed' : 'inconclusive',
    surge ? text('集中离场', 'Departure surge') : text('未见离场高峰', 'No departure surge'),
    flow && text(`离场 ${flow.exits} 次`, `${flow.exits} exits`),
    flow &&
      text(
        `${window} 记录到 ${flow.exits} 次离场，两小时前同期为 ${flow.normal} 次${phase && sole ? '，车流汇入医院路口' : ''}。`,
        `${window} saw ${flow.exits} exits versus ${flow.normal} two hours earlier${phase && sole ? ', adding traffic at the hospital junction' : ''}.`,
      ),
  );
  const signal = s.node(
    'signal',
    'node:7',
    gateName,
    'root_cause',
    !phase ? 'inconclusive' : short ? 'confirmed' : 'mitigated',
    short ? text('南北绿灯偏短', 'Short N–S green') : text('南北绿灯已延长', 'Extended N–S green'),
    phase && text(`绿灯 ${phase.green} s`, `${phase.green} s green`),
    phase &&
      text(
        `南北绿灯每轮 ${phase.green} 秒，${overflow ? '不足以放行这批车流' : short ? '短于高峰配时的 ' + phase.peak + ' 秒' : '已达到高峰配时目标'}。`,
        `Each cycle allows ${phase.green} seconds north–south, ${overflow ? 'too little for this surge' : short ? 'below the ' + phase.peak + ' s peak setting' : 'meeting the peak setting'}.`,
      ),
  );
  const line = s.node(
    'road',
    'edge:14',
    roadName,
    'propagation',
    sole ? 'confirmed' : 'inconclusive',
    text('急救通道', 'ER access'),
    road &&
      text(sole ? '唯一急救通道' : `${road.routes} 条通道`, sole ? 'Sole ER route' : `${road.routes} routes`),
    road &&
      text(
        `路段连接 ${road.node_a} 号和 ${road.node_b} 号路口${sole ? '，入口拥堵时救护车也会受阻' : ''}。`,
        `This road links junctions ${road.node_a} and ${road.node_b}${sole ? ', so a queue here also delays ambulances' : ''}.`,
      ),
  );
  const wait = s.node(
    'queue',
    'building:10',
    text('市立医院', 'City Hospital'),
    'propagation',
    !q ? 'inconclusive' : queue ? 'confirmed' : 'mitigated',
    queue ? text('入口排队超限', 'Gate queue above limit') : text('排队未超限', 'Queue within limit'),
    q && text(`排队 ${q.queue} 辆`, `${q.queue} queued`),
    q &&
      text(
        `入口排队 ${q.queue} 辆，${queue ? '超过' : '未超'} ${q.threshold} 辆警戒线，均速 ${q.speed} km/h。`,
        `The queue averages ${q.queue} vehicles, ${queue ? 'above' : 'within'} the ${q.threshold}-vehicle limit. Traffic averages ${q.speed} km/h.`,
      ),
  );
  const vehicle = s.node(
    'eta',
    'emergency:AMB-01',
    text('急救车 AMB-01', 'AMB-01'),
    'symptom',
    delay ? 'confirmed' : cleared ? 'mitigated' : 'inconclusive',
    delay ? text('到达超时', 'Late arrival') : text('到达时限核验', 'Arrival check'),
    eta && text(`预计 ${eta.dispatch} 分钟`, `ETA ${eta.dispatch} min`),
    eta &&
      text(
        `预计 ${eta.dispatch} 分钟到院，${eta.dispatch > eta.threshold ? '超过' : '符合'} ${eta.threshold} 分钟急救响应目标。`,
        `Arrival in ${eta.dispatch} minutes ${eta.dispatch > eta.threshold ? 'exceeds' : 'meets'} the ${eta.threshold}-minute target.`,
      ),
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
    undefined,
    rain &&
      text(
        `同期最大降水量 ${rain.precipitation} mm，${rain.precipitation < 3 ? '低于' : '达到'}大雨标准 3 mm。`,
        `Peak precipitation was ${rain.precipitation} mm, ${rain.precipitation < 3 ? 'below' : 'at or above'} the 3 mm heavy rain threshold.`,
      ),
  );
  s.node(
    'devices',
    'sensor:E05',
    text('路口设备', 'Gate devices'),
    'excluded',
    monitor && monitor.healthy === monitor.total ? 'ruled_out' : 'inconclusive',
    text('监测中断', 'Telemetry outage'),
    undefined,
    monitor &&
      text(
        `路口 200 m 内 ${monitor.total} 台设备中 ${monitor.healthy} 台正常上报，${monitor.total === monitor.healthy ? '未见断报' : '存在缺报'}。`,
        `${monitor.healthy} of ${monitor.total} devices within 200 m reported normally, ${monitor.total === monitor.healthy ? 'ruling out an outage' : 'leaving gaps'}.`,
      ),
  );
  checkClosure(s, line, road);
  // The GIS depth is a static snapshot. Check the incident bucket instead.
  const depth = await s.read<{ depth: number; threshold: number }>(
    'access_depth',
    ['ops', 'gis'],
    text('事发时段道路模拟水深', 'Modeled depth during the incident'),
    modelSql,
    ['edge:14', a],
    (v) => v.depth + ' cm',
    'model_inference',
  );
  const accessOpen =
    road?.status === 'open' && depth && depth.depth < depth.threshold && rain && rain.precipitation < 3;
  const access = accessOpen
    ? text(
        `路网记录显示医院西路段开放，估算水深 ${depth.depth} cm，低于预警线。`,
        `GIS shows West Access open. Modeled depth is ${depth.depth} cm, below the alert level.`,
      )
    : text(
        '现有路况与降雨记录不足以排除通道受阻。',
        'Road and rainfall records do not rule out an obstruction.',
      );
  const capacity =
    confirmed && flow && phase
      ? text(
          `门禁记录显示半小时内有 ${flow.exits} 次离场，南北向每轮仅放行 ${phase.green} 秒。`,
          `Access logs show ${flow.exits} exits in 30 minutes with a ${phase.green}-second green.`,
        )
      : mitigated
        ? vehicle.explanation
        : signal.explanation;
  const lead = s.primary(confirmed, capacity, !!mitigated);
  s.candidate(
    'departure_capacity',
    !flow
      ? text('医院路口南北向配时与待核实的离场车流', 'North–south timing with unverified departure demand')
      : !phase
        ? text('星河科技离场车流与待核实的路口配时', 'Starlight departures with unverified signal timing')
        : short && surge
          ? text(
              '星河科技集中离场叠加医院路口南北绿灯偏短',
              'Short green time during the Starlight departure surge',
            )
          : text('星河科技离场车流与医院路口配时', 'Starlight departures and hospital signal timing'),
    lead.role,
    lead.basis,
  );
  s.candidate(
    'queue_delay',
    text('医院西路段排队延误救护车通行', 'Queues on West Access delay ambulances'),
    queue && delay && sole ? 'cascade' : 'unverified',
    queue && delay && sole
      ? text(
          `入口平均排队 ${q.queue} 辆，影响唯一急救通道。`,
          `An average queue of ${q.queue} vehicles slows the only ER route.`,
        )
      : wait.explanation,
    ['queue', 'eta', 'road'],
  );
  s.candidate(
    'obstruction',
    text('急救通道积水或封闭', 'Flooding or closure on the ER route'),
    accessOpen ? 'ruled_out' : 'unverified',
    access,
    ['road', 'rain', 'queue', 'eta'],
  );
  s.result.reasoningSteps = [
    flow
      ? text(
          `星河科技在 ${window} 有 ${flow.exits} 次离场，两小时前同期有 ${flow.normal} 次。`,
          `Starlight logged ${flow.exits} exits during ${window} versus ${flow.normal} two hours earlier.`,
        )
      : exits.explanation,
    signal.explanation,
    wait.explanation,
    vehicle.explanation,
  ];
  s.describe(
    eta &&
      text(
        `AMB-01 预计 ${eta.dispatch} 分钟抵达市立医院，${cleared ? '已回到' : delay ? '超出' : '需核对'} ${eta.threshold} 分钟响应目标${cleared ? '以内' : ''}。`,
        `AMB-01 needs ${eta.dispatch} minutes to reach City Hospital, ${eta.dispatch > eta.threshold ? 'over' : 'within'} the ${eta.threshold}-minute target.`,
      ),
    mitigated && bypass ? text('急救绿色通道已启用。', 'Ambulance priority is active.') : undefined,
    confirmed && flow && phase
      ? text(
          `星河科技在 ${window} 记录到 ${flow.exits} 次离场。医院路口南北向每周期放行 ${phase.green} 秒，未能消散的排队车辆阻碍了医院西侧唯一急救通道的通行。`,
          `Starlight logged ${flow.exits} exits during ${window}. The ${phase.green}-second green could not clear the queue at West Access, the only ER route.`,
        )
      : combine([phase && signal.explanation, q && wait.explanation]),
    !confirmed &&
      !mitigated &&
      !s.disconnected.size &&
      text('当前证据不足以确认拥堵成因。', 'The cause remains uncertain.'),
  );
  return mitigated ? 'mitigated' : confirmed ? 'confirmed' : 'inconclusive';
}

function checkClosure(s: Snapshot, line: RcaNode, road?: Road) {
  s.exclude(
    line,
    'closure',
    text('道路封闭', 'Road closure'),
    road?.status === 'open',
    road?.status === 'open'
      ? text('医院西路段状态为开放，车辆可通行。', 'West Access is marked open to traffic.')
      : road
        ? text(
            `道路状态为 ${road.status}，需核实通行限制。`,
            `Road status is ${road.status}. Check access restrictions.`,
          )
        : unknown,
  );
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
    wet ? text('降雨汇流', 'Runoff') : text('未见降雨', 'Dry conditions'),
    rain && text(`降水 ${rain.precipitation} mm`, `${rain.precipitation} mm rain`),
    rain &&
      text(
        `同期最大降水量 ${rain.precipitation} mm，${wet ? '地表径流会流向低处' : '未见降雨汇流'}。`,
        `Peak precipitation was ${rain.precipitation} mm${wet ? ', allowing runoff to collect in low areas' : ', with no rain-driven runoff'}.`,
      ),
  );
  const power = s.node(
    'pump',
    'pump:PUMP-01',
    pumpName,
    'root_cause',
    !healthy ? 'inconclusive' : boosted ? 'mitigated' : 'confirmed',
    boosted ? text('已增功排涝', 'Pump boosted') : text('泵站负荷', 'Pump load'),
    pump && text(`功率 ${pump.power_pct}%`, `${pump.power_pct}% power`),
    pump &&
      text(
        `泵站${boosted ? '已增功至' : pump.status === 'standby' ? '以低功率待机，功率为' : '功率为'} ${pump.power_pct}%${high && healthy ? '，涵洞水深仍超限' : drained ? '，水深已回落' : ''}。`,
        `The pump ${boosted ? 'was raised to' : pump.status === 'standby' ? 'is on standby at' : 'is at'} ${pump.power_pct}%${high ? ', with water still above the limit' : drained ? ', bringing water below the limit' : ''}.`,
      ),
  );
  const underpass = s.node(
    'road',
    'edge:14',
    roadName,
    'propagation',
    low ? 'confirmed' : 'inconclusive',
    text('涵洞地形', 'Underpass terrain'),
    road && text(`高程 −${road.depression_m} m`, `Level −${road.depression_m} m`),
    road &&
      text(
        `下穿涵洞比周围路面低 ${road.depression_m} m，雨水容易在此聚集。`,
        `The underpass sits ${road.depression_m} m below the road, where runoff collects.`,
      ),
  );
  const method = direct
    ? text('FS-01 直测', 'FS-01 measured')
    : text('道路模型推演', 'The road model estimates');
  const water = s.node(
    'depth',
    direct ? 'flood_sensor:FS-01' : 'edge:14',
    direct ? text('水位计 FS-01', 'FS-01') : text('涵洞水位推演', 'Depth estimate'),
    direct ? 'sensor' : 'symptom',
    high ? 'confirmed' : drained ? 'mitigated' : 'inconclusive',
    high ? text('水深超过预警线', 'Depth above alert') : text('水深低于预警线', 'Below alert'),
    depth && text(`水深 ${depth.depth} cm`, `${depth.depth} cm deep`),
    depth &&
      text(
        `${method.zh}水深 ${depth.depth} cm，${high ? '超出' : '低于'} ${depth.threshold} cm 预警线 ${Math.abs(depth.depth - depth.threshold)} cm。`,
        `${method.en} ${depth.depth} cm, ${Math.abs(depth.depth - depth.threshold)} cm ${high ? 'above' : 'below'} the ${depth.threshold} cm alert level.`,
      ),
  );
  s.edge(storm, underpass, 'causes');
  s.edge(power, underpass, 'causes');
  s.edge(underpass, water, direct ? 'monitors' : 'propagates');
  s.exclude(
    power,
    'hardware',
    text('泵站硬件故障', 'Pump failure'),
    !!healthy,
    pump
      ? text(
          `PUMP-01 ${pump.status === 'standby' ? '待机' : pump.status === 'active' ? '运行' : pump.status}，功率 ${pump.power_pct}%，${healthy ? '未报告故障' : '设备状态待查'}。`,
          `PUMP-01 is ${pump.status === 'standby' ? 'on standby' : pump.status} at ${pump.power_pct}%${healthy ? ', with no fault reported' : '. Check its condition'}.`,
        )
      : unknown,
  );
  checkClosure(s, underpass, road);
  if (model && direct)
    water.evidenceIds.push(...s.result.evidence.filter((e) => e.branchId === 'model').map((e) => e.id));
  const confirmed = high && wet && low && healthy && !boosted && road?.status === 'open';
  const lead = s.primary(
    confirmed,
    wet && low && pump && high
      ? text(
          `降水量达 ${rain.precipitation} mm，泵站功率为 ${pump.power_pct}%，低洼处水深仍超限。`,
          `Depth exceeded the limit with ${rain.precipitation} mm of rain and ${pump.power_pct}% pump power.`,
        )
      : water.explanation,
    !!drained,
  );
  s.candidate(
    'runoff',
    text('降雨汇入低洼涵洞，泵站排涝能力不足', 'Runoff at the low point exceeds pump capacity'),
    lead.role,
    lead.basis,
  );
  s.candidate(
    'high_water',
    text('医院西下穿路段积水超限，影响通行', 'High water threatens access through the underpass'),
    high && low ? 'cascade' : 'unverified',
    water.explanation,
    ['depth', 'road'],
  );
  const corroborated = wet && healthy && model && model.depth >= model.threshold && high;
  s.candidate(
    'false_alarm',
    text('无降雨时水位计单点误报', 'A false gauge alarm in dry weather'),
    corroborated ? 'ruled_out' : 'unverified',
    corroborated
      ? text(
          `气象站记录到降雨，道路模型估算水深为 ${model.depth} cm。`,
          `WX01 recorded rain and the road model estimated ${model.depth} cm of water.`,
        )
      : text(
          '降雨与水深记录尚不足以交叉核实。',
          'Rainfall and depth records are insufficient for a cross-check.',
        ),
    ['rain', 'depth', 'pump'],
  );
  s.result.reasoningSteps = [storm.explanation, underpass.explanation, power.explanation, water.explanation];
  s.describe(
    wet && low
      ? text(
          `降水量达 ${rain.precipitation} mm，雨水汇入比路面低 ${road.depression_m} m 的医院西路段涵洞。`,
          `${rain.precipitation} mm of rain drained into the West Access underpass, ${road.depression_m} m below road level.`,
        )
      : rain && storm.explanation,
    pump &&
      text(
        `PUMP-01 ${boosted ? '已增功至' : pump.status === 'standby' ? '仍以低功率待机，功率为' : '功率为'} ${pump.power_pct}%。`,
        `PUMP-01 ${boosted ? 'was boosted to' : pump.status === 'standby' ? 'remained on standby at' : 'was at'} ${pump.power_pct}%.`,
      ),
    depth && water.explanation,
    !direct &&
      text(
        '当前诊断依据道路模型估算水深。接入 v1.1 水位计后，可与 FS-01 的同期实测值比对。',
        'v1.0 relies on a road model. v1.1 adds direct readings from FS-01.',
      ),
    direct &&
      depth &&
      !s.disconnected.size &&
      (confirmed || drained) &&
      text(
        '结合 FS-01 的实测水深，本次诊断的置信度为高。',
        'The FS-01 reading supports a high-confidence diagnosis.',
      ),
    !confirmed &&
      !drained &&
      !s.disconnected.size &&
      text('当前证据不足以确认积水原因。', 'The cause remains unverified.'),
  );
  return drained ? 'mitigated' : confirmed ? 'confirmed' : 'inconclusive';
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
  const reading = (v: Reading) => `${v.temp_c.toFixed(1)} °C / ${v.humidity}%`;
  const ref = s.node(
    'station',
    'weather:WX01',
    weatherName,
    'baseline',
    station ? 'confirmed' : 'inconclusive',
    text('气象基准', 'Station baseline'),
    station && text(reading(station), reading(station)),
    station &&
      text(
        `WX01 同期为 ${reading(station)}，用作全市气象基准。`,
        `WX01 recorded ${reading(station)}, the citywide reference for comparison.`,
      ),
  );
  const peers = s.node(
    'neighbors',
    near ? 'sensor:' + near.nearest : '',
    text(near?.nearest ?? '邻站', near?.nearest ?? 'Peers'),
    'baseline',
    near ? 'confirmed' : 'inconclusive',
    text('340 m 邻域中位数', '340 m median'),
    near && text(`邻域 ${near.temp_c} °C`, `Median ${near.temp_c} °C`),
    near &&
      text(
        `340 m 内 ${near.n} 台设备的中位数为 ${reading(near)}${drift ? '，未与 E05 同步变化' : regional ? '，与 E05 同步变化' : ''}。`,
        `The median of ${near.n} sensors within 340 m was ${reading(near)}${drift ? ', without a similar spike' : regional ? ', tracking E05' : ''}.`,
      ),
  );
  const green = s.node(
    'trees',
    trees ? 'tree:' + trees.id : '',
    text('附近树木', 'Nearby tree'),
    'baseline',
    trees ? 'confirmed' : 'inconclusive',
    text('微气候背景', 'Local canopy'),
    trees && text(`${trees.n} 棵行道树`, `${trees.n} trees`),
    trees &&
      text(
        `附近 ${trees.n} 棵行道树可提供遮荫，通常有助于降温，难以解释突然升温。`,
        `The ${trees.n} nearby street trees provide shade that tends to cool the site, making a sudden temperature jump less likely.`,
      ),
  );
  const diff = target && near ? target.temp_c - near.temp_c : undefined;
  const delta = diff === undefined ? '' : ` (${diff > 0 ? '+' : ''}${diff.toFixed(1)} °C)`;
  const verdictLabel = drift
    ? text('单点硬件漂移，建议检修', 'Single-point drift, inspect hardware')
    : regional
      ? text('区域或微气候真实变化', 'Regional or microclimate event')
      : text('异常原因待核实', 'Cause unresolved');
  const result = s.node(
    'target',
    'sensor:E05',
    text('传感器 E05', 'E05'),
    'root_cause',
    drift || regional ? 'confirmed' : 'inconclusive',
    verdictLabel,
    target && text(target.temp_c + ' °C' + delta, target.temp_c + ' °C' + delta),
    target &&
      text(
        `E05 读数为 ${reading(target)}${diff !== undefined ? '，比邻域中位数' + (diff >= 0 ? '高' : '低') + ' ' + Math.abs(diff).toFixed(1) + ' °C' : ''}。${verdictLabel.zh}。`,
        `E05 reads ${reading(target)}${diff !== undefined ? ', ' + Math.abs(diff).toFixed(1) + ' °C ' + (diff >= 0 ? 'above' : 'below') + ' the local median' : ''}. ${verdictLabel.en}.`,
      ),
  );
  for (const check of [ref, peers, green]) s.edge(check, result, 'monitors');
  if (drift && target?.fault_kind !== 'drift') s.credits.set('target', 0.4);
  if ((drift || regional) && near && station && target)
    s.exclude(
      peers,
      'alternative',
      drift ? text('区域同步升温', 'Regional warming') : text('单点硬件漂移', 'Isolated drift'),
      true,
      text(
        `WX01 为 ${station.temp_c.toFixed(1)} °C，邻域中位数 ${near.temp_c} °C，${drift ? '邻域接近气象站，未出现 E05 的异常' : '多台设备与 E05 同步变化'}。`,
        `Local median ${near.temp_c} °C versus WX01 at ${station.temp_c.toFixed(1)} °C. ${drift ? 'Neighbors track the station instead of E05' : 'Several sensors track E05 together'}.`,
      ),
    );
  const difference =
    near && station
      ? text(
          `邻域中位数为 ${near.temp_c} °C，气象站同期为 ${station.temp_c.toFixed(1)} °C。`,
          `The local median was ${near.temp_c} °C and WX01 recorded ${station.temp_c.toFixed(1)} °C.`,
        )
      : !near
        ? peers.explanation
        : ref.explanation;
  const isolated =
    drift && target && near
      ? text(
          `E05 与邻域中位数相差 ${Math.abs(target.temp_c - near.temp_c).toFixed(1)} °C，邻站与气象站读数接近。`,
          `E05 differs by ${Math.abs(target.temp_c - near.temp_c).toFixed(1)} °C from nearby sensors, which agree with WX01.`,
        )
      : difference;
  const lead = s.primary(drift || regional, regional ? difference : isolated);
  const driftLabel = text(
    'E05 温湿度传感器硬件零点漂移',
    'Zero drift in the E05 temperature and humidity sensor',
  );
  const localLabel = text('湖滨公园周边局部升温', 'Local warming near Lakeside Park');
  s.candidate(regional ? 'warming' : 'drift', regional ? localLabel : driftLabel, lead.role, lead.basis);
  s.candidate(
    regional ? 'drift' : 'warming',
    regional ? driftLabel : localLabel,
    drift || regional ? 'ruled_out' : 'unverified',
    difference,
    ['station', 'neighbors'],
  );
  s.candidate(
    'gateway',
    text('网关批量丢包或时钟错位', 'Widespread packet loss or clock skew'),
    near && target ? 'ruled_out' : 'unverified',
    near && target
      ? text(
          `E05 与周边 ${near.n} 台设备在同一时刻均有读数。`,
          `E05 and ${near.n} nearby sensors reported at the same timestamp.`,
        )
      : peers.explanation,
    ['target', 'neighbors'],
  );
  s.result.reasoningSteps = [
    target
      ? text(
          `E05 记录的温度为 ${target.temp_c} °C，相对湿度为 ${target.humidity}%。`,
          `E05 recorded ${target.temp_c} °C and ${target.humidity}% relative humidity.`,
        )
      : result.explanation,
    ref.explanation,
    peers.explanation,
    drift
      ? text(
          '只有 E05 出现明显偏差，建议现场核查传感器校准情况。',
          'The deviation is isolated to E05. Check its calibration on site.',
        )
      : green.explanation,
  ];
  s.describe(
    target &&
      text(
        `E05 报告 ${reading(target)}${near && target.temp_c > near.temp_c && target.humidity < near.humidity ? '，比周围更热、更干' : ''}。`,
        `E05 reported ${reading(target)}${near && target.temp_c > near.temp_c && target.humidity < near.humidity ? ', warmer and drier than nearby sensors' : ''}.`,
      ),
    station && text(`WX01 同期为 ${reading(station)}。`, `WX01 recorded ${reading(station)}.`),
    near &&
      text(`340 m 内的温度中位数为 ${near.temp_c} °C。`, `The median within 340 m was ${near.temp_c} °C.`),
    trees && text(`附近有 ${trees.n} 棵行道树遮荫。`, `${trees.n} nearby street trees provide shade.`),
    drift
      ? text(
          '邻近测点未出现同幅度升温，证据指向 E05 单点硬件漂移，建议现场复核。',
          'The spike is isolated to E05, suggesting hardware drift. Inspect the sensor.',
        )
      : regional
        ? text(
            '邻站同步变化，支持区域或微气候真实变化。',
            'Neighbors changed together, suggesting a regional or microclimate event.',
          )
        : text('暂不能判定异常原因。', 'The cause remains uncertain.'),
  );
  return drift || regional ? 'confirmed' : 'inconclusive';
}

// One counter slot. The view already projects visits, including repeat entries.
// Receipts are a separate ledger of member transactions, never extra visitors.
const entriesSql = `SELECT count(f.visit_id)::int AS total,
 count(*) FILTER (WHERE f.sim_time >= $3-3600)::int AS recent,
 count(*) FILTER (WHERE f.sim_time >= $3-7200 AND f.sim_time < $3-3600)::int AS prior,
 count(*) FILTER (WHERE f.sim_time >= $3-1800)::int AS half,
 d.status
 FROM iot.devices d LEFT JOIN iot.footfall_events f
 ON f.sensor_id=d.id AND f.day_idx=$2 AND f.sim_time < $3
 WHERE d.id=$1 AND d.kind='footfall'
 GROUP BY d.status`;
const receiptsSql = `SELECT s.slug, s.building_id,
 count(*) FILTER (WHERE p.purchase_time >= $3-1800)::int AS recent,
 count(*) FILTER (WHERE p.purchase_time < $3-1800)::int AS prior,
 count(p.id)::int AS hourly
 FROM commerce.shops s LEFT JOIN commerce.member_purchases p
 ON p.shop_id=s.id AND p.day_idx=$2 AND p.purchase_time >= $3-3600 AND p.purchase_time < $3
 WHERE s.sensor_id=$1 GROUP BY s.slug,s.building_id`;
const arrivalsSql = `SELECT c.building_id, count(a.event_id)::int AS n
 FROM hr.companies c LEFT JOIN hr.access_events a ON a.company_id=c.id AND a.kind='in'
 AND a.day_idx=$2 AND a.sim_time >= $3-1800 AND a.sim_time < $3
 WHERE c.slug=$1 GROUP BY c.building_id`;
const proximitySql = `SELECT round(sqrt((a.x+a.w/2-b.x-b.w/2)^2+(a.y+a.h/2-b.y-b.h/2)^2))::int AS meters
 FROM gis.buildings a CROSS JOIN gis.buildings b WHERE a.id=$1 AND b.id=$2`;
const weatherSql = `SELECT o.sim_time,o.temperature,o.condition_zh,o.condition_en,
 max(o.precipitation) OVER () AS rain
 FROM weather.stations s CROSS JOIN weather.observations o
 WHERE s.id=$1 AND o.day_idx=$2 AND o.sim_time BETWEEN $3-3600 AND $3
 ORDER BY o.sim_time DESC LIMIT 1`;

async function footfall(s: Snapshot): Promise<Status> {
  const { dayIdx, windowEnd: end } = s.result;
  const half = formatTime(Math.max(startOfDay(dayIdx), end - 1800)) + '–' + formatTime(end);
  const entries = await s.read<{
    total: number;
    recent: number;
    prior: number;
    half: number;
    status: string;
  }>(
    'entries',
    ['iot'],
    text('S01 近一小时与前一小时进店人次', 'S01 entries this hour and previous hour'),
    entriesSql,
    ['S01', dayIdx, end],
    (v) => `${v.recent} / ${v.prior} · 30 min ${v.half} · Σ ${v.total} · ${v.status}`,
  );
  const pos = await s.read<{
    slug: string;
    building_id: number;
    recent: number;
    prior: number;
    hourly: number;
  }>(
    'pos',
    ['commerce'],
    text('会员收银记录', 'Member receipts'),
    receiptsSql,
    ['S01', dayIdx, end],
    (v) => `${v.slug} · 30 min ${v.recent} / ${v.prior} · 1 h ${v.hourly}`,
  );
  const arrivals = await s.read<{ n: number; building_id: number }>(
    'arrivals',
    ['hr'],
    text('星河科技入园打卡', 'Starlight check-ins'),
    arrivalsSql,
    ['starlight', dayIdx, end],
    (v) => `${v.n} · ${half}`,
  );
  const distance = await s.read<{ meters: number }>(
    'proximity',
    ['gis'],
    text('门店与办公楼直线距离', 'Café to office distance'),
    proximitySql,
    [1, 16],
    (v) => v.meters + ' m',
  );
  const weather = await s.read<{
    temperature: number;
    condition_zh: string;
    condition_en: string;
    rain: number;
  }>(
    'weather',
    ['weather'],
    text('气象站温度与最高降水量', 'Station temperature and peak precipitation'),
    weatherSql,
    ['WX01', dayIdx, end],
    (v) => `${v.temperature} °C · ${v.rain} mm`,
  );
  const nearby = distance && distance.meters <= 340 && arrivals?.building_id === 16 && pos?.building_id === 1;
  const rush = end >= at(dayIdx, 7) && end <= at(dayIdx, 10);
  const spike =
    entries &&
    entries.status === 'online' &&
    entries.recent > 0 &&
    entries.recent >= 2 * Math.max(1, entries.prior);
  const sales = pos && pos.recent > pos.prior;
  const supported = spike && sales && pos.hourly <= entries.recent;
  const commuters = arrivals && arrivals.n > 0 && rush;
  const dry = weather && weather.rain === 0;
  const confirmed = supported && nearby && commuters && dry;
  const office = s.node(
    'arrivals',
    'company:starlight',
    text('星河科技', 'Starlight Tech'),
    'root_cause',
    commuters ? 'confirmed' : 'inconclusive',
    text('通勤打卡', 'Office arrivals'),
    arrivals && text(`入园 ${arrivals.n} 次`, `${arrivals.n} check-in${arrivals.n === 1 ? '' : 's'}`),
    arrivals &&
      text(
        `${half} 有 ${arrivals.n} 次入园打卡${nearby ? '，距门店约 ' + distance.meters + ' 米' : ''}，${commuters ? '通勤客流可能带动门店客流增长' : '尚不能归因于早高峰通勤'}。`,
        `Starlight recorded ${arrivals.n} check-in${arrivals.n === 1 ? '' : 's'} during ${half}${nearby ? ', just ' + distance.meters + ' m from the café' : ''}.`,
      ),
  );
  office.evidenceIds.push(...s.result.evidence.filter((e) => e.branchId === 'proximity').map((e) => e.id));
  const station = s.node(
    'weather',
    'weather:WX01',
    weatherName,
    'baseline',
    weather ? 'confirmed' : 'inconclusive',
    text('天气核查', 'Weather check'),
    weather &&
      text(
        `${weather.condition_zh} ${weather.temperature} °C`,
        `${weather.condition_en} ${weather.temperature} °C`,
      ),
    weather &&
      text(
        `近一小时最高降水量 ${weather.rain} mm，${dry ? '不支持进店避雨的解释' : '不能排除进店避雨'}。`,
        `Peak rainfall was ${weather.rain} mm in the past hour, ${dry ? 'ruling out shelter from rain' : 'so some visitors may have sought shelter'}.`,
      ),
  );
  const till = s.node(
    'pos',
    'merchant:shiguang_cafe',
    text('拾光咖啡收银', 'Café register'),
    'corroboration',
    sales ? 'confirmed' : 'inconclusive',
    text('会员消费', 'Member sales'),
    pos && text(`会员消费 ${pos.recent} 笔`, `${pos.recent} receipts`),
    pos &&
      text(
        `${half} 会员消费 ${pos.recent} 笔，前半小时 ${pos.prior} 笔。仅统计会员结账，不另计入客流。`,
        `Members made ${pos.recent} purchases during ${half} versus ${pos.prior} in the prior half-hour. Only some visitors are members.`,
      ),
  );
  const counter = s.node(
    'entries',
    'sensor:S01',
    text('客流计 S01', 'Counter S01'),
    'symptom',
    spike ? 'confirmed' : 'inconclusive',
    spike ? text('进店人次突增', 'Entry spike') : text('进店人次核查', 'Entry count'),
    entries && text(`近 1 小时 ${entries.recent} 人次`, `${entries.recent} entries/h`),
    entries &&
      text(
        `近一小时进店 ${entries.recent} 人次，其中近半小时 ${entries.half} 人次，当日累计 ${entries.total} 人次。${supported ? '收银记录支持真实客流增长。' : '尚不能独立核实增长。'}`,
        `S01 counted ${entries.total} visits today, ${entries.recent} in the last hour and ${entries.half} in the last half-hour.`,
      ),
  );
  s.edge(office, counter, 'causes');
  s.edge(station, counter, 'monitors');
  s.edge(till, counter, 'monitors');
  if (distance && distance.meters > 340) s.credits.delete('proximity');
  s.exclude(station, 'shelter', text('避雨滞留', 'Sheltering from rain'), !!dry, station.explanation);
  s.exclude(
    till,
    'miscount',
    text('仅由客流计误报引起', 'Counter error alone'),
    !!supported,
    entries && pos
      ? text(
          `S01 记录 ${entries.recent} 人次，会员结账从 ${pos.prior} 笔变为 ${pos.recent} 笔。${supported ? '两者同步上升，单纯误报无法解释收银增长。' : '收银记录不足以排除误报。'}`,
          `S01 recorded ${entries.recent} entries. Member receipts changed from ${pos.prior} to ${pos.recent}. ${supported ? 'A counter fault alone cannot explain both increases.' : 'A miscount remains possible.'}`,
        )
      : unknown,
  );
  const counts = entries
    ? text(
        `S01 近一小时记录 ${entries.recent} 人次，前一小时为 ${entries.prior} 人次。`,
        `S01 counted ${entries.recent} entries this hour versus ${entries.prior} the hour before.`,
      )
    : counter.explanation;
  const receipts = pos
    ? text(
        `半小时内的会员结账笔数从 ${pos.prior} 笔变为 ${pos.recent} 笔。`,
        `Member receipts changed from ${pos.prior} to ${pos.recent} over successive half-hours.`,
      )
    : till.explanation;
  const overlap =
    arrivals && distance
      ? text(
          `距门店 ${distance.meters} 米的园区同期有 ${arrivals.n} 次入园记录，无法确认访客身份。`,
          `The office ${distance.meters} m away logged ${arrivals.n} check-in${arrivals.n === 1 ? '' : 's'}. A link to the café is unproven.`,
        )
      : !arrivals
        ? office.explanation
        : s.loss('gis');
  const lead = s.primary(
    confirmed,
    supported
      ? text(
          `S01 记录从 ${entries.prior} 增至 ${entries.recent} 人次，会员结账笔数也同步上升。`,
          `S01 entries rose from ${entries.prior} to ${entries.recent} as member receipts increased.`,
        )
      : counts,
  );
  s.candidate(
    'rush',
    text('早高峰商圈客流增长', 'A genuine morning rush at the café'),
    lead.role,
    lead.basis,
  );
  s.candidate(
    'miscount',
    text('S01 重复计数或误触发', 'Double counts or false triggers at S01'),
    supported ? 'ruled_out' : 'unverified',
    receipts,
    ['pos', 'entries'],
  );
  s.candidate(
    'commuters',
    text('周边通勤客流带动进店人数增加', 'Office commuters contribute to the rise'),
    commuters && distance && distance.meters <= 340 && spike ? 'cascade' : 'unverified',
    overlap,
    ['arrivals', 'proximity'],
  );
  s.result.reasoningSteps = [counts, receipts, station.explanation, office.explanation];
  s.describe(
    entries &&
      text(
        `拾光咖啡的客流计 S01 近一小时记录 ${entries.recent} 人次，前一小时为 ${entries.prior} 人次。`,
        `Shiguang Cafe’s S01 counted ${entries.recent} entries in the past hour versus ${entries.prior} the hour before.`,
      ),
    pos &&
      text(
        `近半小时会员消费${sales ? '从' : '由'} ${pos.prior} 笔${sales ? '升至' : '变为'} ${pos.recent} 笔。`,
        `Half-hour member sales ${sales ? 'rose' : 'changed'} from ${pos.prior} to ${pos.recent}.`,
      ),
    confirmed
      ? text(
          `天气${weather.condition_zh}，气温 ${weather.temperature} °C，附近星河科技有 ${arrivals.n} 次入园打卡。收银与客流记录相互印证，支持真实早高峰的判断，企业入园记录提示客流增长可能与通勤有关。`,
          `Receipts support a genuine morning rush. It was ${weather.condition_en.toLowerCase()} at ${weather.temperature} °C, and ${arrivals.n} nearby office check-in${arrivals.n === 1 ? ' suggests' : 's suggest'} a possible commuter link.`,
        )
      : supported
        ? text(
            '收银记录印证了真实客流增长，具体原因仍需核实。',
            'Receipts support a genuine rise. The cause remains uncertain.',
          )
        : !s.disconnected.size && text('未能确认真实通勤高峰。', 'A commuter surge is unconfirmed.'),
  );
  return confirmed ? 'confirmed' : 'inconclusive';
}

// Keep the incident timestamp current even when the evidence bucket is cached.
function atTime(r: RcaResult, simTime: number) {
  const day = DAYS[r.dayIdx].label;
  const time = formatTime(simTime);
  return {
    ...r,
    simTime,
    recommendedSimTime: simTime,
    story: text(`${day} ${time}，${r.story.zh}`, `${termIn(day, 'en')} ${time}. ${r.story.en}`),
  };
}
export function rcaBucket(id: CaseId, t: number) {
  const interval = id === 'footfall_surge' ? 60 : 1800;
  return Math.floor(t / interval) * interval;
}
export function createRcaEngine(
  pg: PgRuntime,
  activeSources: () => ReadonlySet<SourceId> = () => new Set(ALL_SOURCES),
  publish = true,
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
    const dayIdx = dayOf(simTime);
    const bucket = rcaBucket(caseId, simTime);
    const rolling = caseId === 'footfall_surge';
    const windowStart = rolling ? Math.max(startOfDay(dayIdx), bucket - 3600) : bucket;
    await ensureDayHydrated(pg, dayIdx);
    const assessment = await pg.runTransaction(async (tx) => {
      await tx.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const meta = await tx.query<{ ontology: SemanticVersionId; revision: number }>(`SELECT
        max(value) FILTER (WHERE key='active_version') AS ontology,
        max(value) FILTER (WHERE key='state_revision')::int AS revision FROM audit.runtime_meta`);
      const { ontology: ontologyVersion, revision: stateRevision } = meta.rows[0];
      const key = JSON.stringify([caseId, bucket, [...sources].sort(), ontologyVersion, stateRevision]);
      const hit = cache.get(key);
      if (hit) return atTime(structuredClone(hit), simTime);
      const result: RcaResult = {
        caseId,
        simTime,
        dayIdx,
        windowStart,
        windowEnd: rolling ? bucket : windowStart + 1800,
        story: unknown,
        ontologyVersion,
        stateRevision,
        status: 'inconclusive',
        confidence: confidenceFor(caseId, new Map()),
        candidates: [],
        reasoningSteps: [],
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
      const status = await {
        er_congestion: congestion,
        culvert_flooding: flooding,
        sensor_anomaly: sensor,
        footfall_surge: footfall,
      }[caseId](s);
      result.candidates.sort((a, b) => b.confidence - a.confidence);
      result.status = s.disconnected.size ? 'source_missing' : status;
      result.confidence = confidenceFor(caseId, s.credits);
      if (cache.size >= 32) cache.delete(cache.keys().next().value!);
      cache.set(key, structuredClone(result));
      return atTime(result, simTime);
    });
    if (!publish) return assessment;
    // Publish only after the repeatable-read snapshot has closed. Never cache SQL
    // payloads or underlying personal records in the public projection.
    const branches = Object.fromEntries(
      [...assessment.nodes, ...assessment.excludedFactors].map((n) => {
        const evidence = assessment.evidence.filter((e) => n.evidenceIds.includes(e.id));
        const model = evidence.some((e) => e.branchId === n.id && e.origin === 'model_inference');
        return [
          n.id,
          {
            ...n.explanation,
            refs: evidence.map((e) => e.id).join(', '),
            status: model && n.branchStatus === 'confirmed' ? 'model_inference' : n.branchStatus,
          },
        ];
      }),
    );
    await pg.query(
      `INSERT INTO semantic.rca_assessments
      (case_id,time_bucket,enabled_sources,ontology_version,state_revision,status,branches)
      SELECT $1,$2,$3,$4,$5,$6,$7::jsonb
      WHERE $5::int=(SELECT value::int FROM audit.runtime_meta WHERE key='state_revision')
      AND $4=(SELECT value FROM audit.runtime_meta WHERE key='active_version')
      ON CONFLICT (case_id,time_bucket,enabled_sources,ontology_version,state_revision)
      DO UPDATE SET published=DEFAULT, status=excluded.status, branches=excluded.branches`,
      [
        caseId,
        bucket,
        [...sources].sort().join(','),
        assessment.ontologyVersion,
        assessment.stateRevision,
        assessment.status,
        JSON.stringify({
          ...branches,
          incident: {
            ...assessment.story,
            bounds: '[' + assessment.windowStart + ', ' + assessment.windowEnd + ')',
          },
        }),
      ],
    );
    return assessment;
  };
}
