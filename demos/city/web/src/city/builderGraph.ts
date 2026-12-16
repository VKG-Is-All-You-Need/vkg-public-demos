import { escapeHtml as esc } from 'vkg-3d-layers/html';
import { tr } from '../i18n/runtime';
import type { CityEngine } from '../engine/cityEngine';
import type { GraphEntity, GraphLink } from '../engine/graphWiki';
import { cases, type CaseId } from '../engine/rcaCases';
import { sourceCatalog } from '../lib/city/sourceCatalog';
import type { SourceId } from '../lib/city/sources';

export interface BuilderNode {
  key: string;
  label: string;
  type: string;
  tone: string;
  stage: number;
  status?: string | null;
}
export type BuilderGraph = { nodes: BuilderNode[]; links: GraphLink[] };
const examples: Record<string, string> = {
  Building: 'building:10',
  Road: 'edge:14',
  Intersection: 'node:7',
  Park: 'park:lakeside',
  Lake: 'lake:lakeside',
  Tree: 'tree:1',
  Shop: 'merchant:shiguang_cafe',
  Company: 'company:starlight',
  SignalPhase: 'node:7',
  EnvSensor: 'sensor:E05',
  FootfallSensor: 'sensor:S01',
  WeatherStation: 'weather:WX01',
  TimeWindow: 'time:mon-evening-peak',
  IncidentEvent: 'event:er_congestion',
  RootCauseEvent: 'event:short_green_bottleneck',
  Document: 'doc:sop-er-corridor',
  ActionType: 'action-type:activate_emergency_corridor',
  FloodSensor: 'flood_sensor:FS-01',
  FloodReading: 'flood_sensor:FS-01',
};
export const stageClasses = (step: number) =>
  Object.values(sourceCatalog)
    .filter((s) => s.stage <= step)
    .flatMap((s) => s.classes.map((cls) => ({ cls, source: s })));
export async function readBuilderGraph(
  engine: CityEngine,
  sources: ReadonlySet<SourceId>,
  detail: boolean,
  simTime: number,
) {
  const pg = engine.getPgRuntime();
  const { rows: entities } = await pg.query<GraphEntity>(
    'SELECT * FROM semantic.entities ORDER BY entity_key',
  );
  const { rows: links } = await pg.query<GraphLink>('SELECT * FROM semantic.links');
  const {
    rows: [trip],
  } = await pg.query<{ vehicle_id: string; person_id: string }>(
    'SELECT vehicle_id, person_id FROM mobility.trips WHERE start_time <= $1 ORDER BY start_time DESC,id LIMIT 1',
    [simTime],
  );
  const {
    rows: [last],
  } = await pg.query<{ id: string }>(
    "SELECT 'action:'||op_id id FROM semantic.actions ORDER BY seq_id DESC LIMIT 1",
  );
  const keys = {
    ...examples,
    Vehicle: trip && 'vehicle:' + trip.vehicle_id,
    Trip: trip && 'vehicle:' + trip.vehicle_id,
    Person: trip && detail ? 'person:' + trip.person_id : '',
    ActionExecution: last?.id,
  };
  const active = entities.filter((e) => sources.has('community') || !e.entity_key.startsWith('doc:'));
  const nodes: BuilderNode[] = active.map((e) => {
    if (!/^(time|event|doc|action-type|action):/.test(e.entity_key)) {
      return {
        key: e.entity_key,
        label: tr(e.title_zh, e.title_en),
        type: e.class_name.slice(1),
        tone: 'physical',
        stage: e.class_name === ':FloodSensor' ? 5 : 1,
      };
    }
    const type = e.class_name.slice(1);
    const incident = type === 'IncidentEvent' && e.case_id ? cases[e.case_id as CaseId].short : null;
    return {
      key: e.entity_key,
      label: incident
        ? tr(incident.zh, incident.en)
        : type === 'ActionExecution'
          ? e.status + ' · ' + e.entity_key.slice(-5)
          : tr(e.title_zh, e.title_en),
      type,
      tone: type,
      stage: 4,
      status: e.status,
    };
  });
  return {
    nodes,
    links: links.filter((l) => sources.has('community') || !l.src.startsWith('doc:')),
    keys: keys as Record<string, string>,
  };
}
export type BuilderData = Awaited<ReturnType<typeof readBuilderGraph>>;
export function layoutGraph(data: BuilderData, step: number, filter: number) {
  if (step < 4 || filter === 1) {
    const nodes = stageClasses(step).map(({ cls, source }) => ({
      key: 'class:' + cls.slice(1),
      label: cls,
      type: data.keys[cls.slice(1)] ?? source.badge,
      tone: 'class',
      stage: source.stage,
    }));
    const links: GraphLink[] = [];
    for (const pair of [
      'Building Road',
      'Road Intersection',
      'Park Lake',
      'Park Tree',
      'Tree Road',
      'Company Building',
      'Person Company',
      'Shop Building',
      'SignalPhase Intersection',
      'EnvSensor Building',
      'FootfallSensor Shop',
      'WeatherStation EnvSensor',
      'Trip Vehicle',
      'Trip Person',
      'Document IncidentEvent',
      'RootCauseEvent IncidentEvent',
      'IncidentEvent TimeWindow',
      'ActionType ActionExecution',
      'ActionExecution TimeWindow',
      'FloodSensor FloodReading',
      'FloodSensor Road',
    ]) {
      const [from, to] = pair.split(' ');
      links.push({ src: 'class:' + from, dst: 'class:' + to, predicate: 'mapping', evidence_status: null });
    }
    return { nodes, links };
  }
  const include =
    filter === 2
      ? ['TimeWindow', 'IncidentEvent', 'RootCauseEvent', 'physical']
      : filter === 3
        ? ['TimeWindow', 'IncidentEvent', 'ActionType', 'ActionExecution']
        : null;
  const order = [
    'time:mon-evening-peak',
    'time:tue-storm',
    'time:sat-afternoon',
    'time:mon-morning-rush',
    'event:er_congestion',
    'event:culvert_flooding',
    'event:sensor_anomaly',
    'event:footfall_surge',
    'event:starlight_exit_surge',
    'event:pump_low_power',
    'event:e05_hardware_drift',
    'event:s01_commuter_rush',
    'company:starlight',
    'pump:PUMP-01',
    'sensor:E05',
    'sensor:S01',
    'doc:sop-er-corridor',
    'doc:sop-culvert-drainage',
    'action-type:dispatch_drainage_pump',
    'action-type:adjust_signal_timing',
  ];
  if (step === 5 && data.nodes.some((n) => n.key === 'flood_sensor:FS-01'))
    order.splice(13, 1, 'flood_sensor:FS-01');
  const nodes = data.nodes.filter(
    (n) =>
      n.stage <= step &&
      (!include || include.includes(n.tone)) &&
      (filter !== 0 || order.includes(n.key) || n.type === 'ActionExecution'),
  );
  const rank = (n: BuilderNode) =>
    order.includes(n.key) ? order.indexOf(n.key) : n.type === 'ActionExecution' ? 100 : 30;
  nodes.sort((a, b) => rank(a) - rank(b));
  return { nodes, links: data.links };
}
export function renderGraph(graph: BuilderGraph, step: number, selected: string) {
  const { nodes, links } = graph;
  const cols = nodes.length <= 9 ? 3 : 4,
    width = 800,
    cell = width / cols;
  const dy = nodes.length <= 9 ? 132 : 96,
    height = Math.ceil(nodes.length / cols) * dy + 16;
  const coords = new Map(
    nodes.map((n, i) => [
      n.key,
      { x: ((i % cols) + 0.5) * cell, y: (Math.floor(i / cols) + 0.5) * dy + 8, n },
    ]),
  );
  const paths = links
    .map((l) => {
      const a = coords.get(l.src),
        b = coords.get(l.dst);
      if (!a || !b) return '';
      // Omit redundant two-hop shortcuts from the compact overview. Wiki exposes every edge.
      if (l.predicate === 'includesEntity' || (l.predicate === 'during' && a.n.type === 'RootCauseEvent'))
        return '';
      const connected = [l.src, l.dst].includes(selected);
      const causal = l.predicate === 'candidateCause';
      if (!connected && Math.abs(b.y - a.y) > dy * 1.5 && !causal && l.predicate !== 'mapping') return '';
      const side = a.y === b.y,
        sign = side ? Math.sign(b.x - a.x) : Math.sign(b.y - a.y);
      const x1 = a.x + (side ? sign * 83 : 0),
        x2 = b.x - (side ? sign * 86 : 0);
      const y1 = a.y + (side ? 0 : sign * 29),
        y2 = b.y - (side ? 0 : sign * 32);
      const detour = a.x === b.x && Math.abs(a.y - b.y) > dy * 1.5;
      const routeX = a.x + (a.x > width / 2 ? 94 : -94);
      const path = detour
        ? `M${a.x} ${y1} Q${routeX} ${y1} ${routeX} ${y1 + sign * 18} L${routeX} ${y2 - sign * 18} Q${routeX} ${y2} ${b.x} ${y2}`
        : side && Math.abs(a.x - b.x) > cell + 1
          ? `M${a.x} ${a.y - 29} Q${(a.x + b.x) / 2} ${a.y - 64} ${b.x} ${b.y - 32}`
          : `M${x1} ${y1} C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`;
      return `<path d="${path}" class="${connected ? 'linked' : ''} ${causal ? 'hypothesis' : ''} ${Math.max(a.n.stage, b.n.stage) === step ? 'fresh' : ''}" marker-end="url(#tip)"><title>${esc(l.predicate + ' ' + (l.evidence_status ?? ''))}</title></path>`;
    })
    .join('');
  return `<svg viewBox="0 0 ${width} ${height}" role="group" aria-label="${tr('语义关系图', 'Semantic graph')}">
 <defs><marker id="tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><polygon points="0 0,8 4,0 8" fill="var(--accent)"/></marker></defs>
 ${paths}
 ${[...coords.values()]
   .map(({ n, x, y }) => {
     const full = n.label.trim(),
       label = full.length > 19 ? full.slice(0, 17) + '…' : full;
     return `<g transform="translate(${x},${y})" class="${n.tone} ${n.stage === step ? 'fresh' : ''}" tabindex="0" role="button" aria-pressed="${n.key === selected}" data-node="${esc(n.key)}">
 <title>${esc(full + ' · ' + n.key + ' ' + (n.status ?? ''))}</title><rect x="-83" y="-29" width="166" height="58" rx="12"/>
 <circle cx="-68" cy="-12" r="4"/><text y="-8" x="-57" class="kind">${esc(n.type.length > 19 ? n.type.slice(0, 17) + '…' : n.type)}</text>
 <text text-anchor="middle" y="15" font-size="${label.length > 16 ? 13 : 16}">${esc(label)}</text></g>`;
   })
   .join('')}</svg>`;
}
