import { escapeHtml as esc } from 'vkg-3d-layers/html';
import { tr } from '../i18n/runtime';
import type { CityEngine } from '../engine/cityEngine';
import type { GraphEntity, GraphLink } from '../engine/graphWiki';
import { cases } from '../engine/rcaCases';
import { sourceCatalog } from '../lib/city/sourceCatalog';
import type { SourceId } from '../lib/city/sources';

type Pair = [string, string];
type Point = { x: number; y: number };
export interface BuilderNode extends Point {
  key: string;
  label: string;
  subtitle: string;
  tag?: string;
  tone: string;
  stage: number;
}
export type DiffTone = 'baseline' | 'added' | 'modified' | 'removed';
interface Edge {
  diff?: DiffTone;
  src: string;
  dst: string;
  label: string;
  points: Point[];
  caption: Point;
  hypothesis: boolean;
}
export interface BuilderGraph {
  nodes: BuilderNode[];
  links: Edge[];
  width: number;
  height: number;
  cardWidth: number;
  cardHeight: number;
}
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
  RootCauseEvent: 'event:starlight_exit_surge',
  Document: 'doc:sop-er-corridor',
  ActionType: 'action-type:adjust_signal_timing',
  FloodSensor: 'flood_sensor:FS-01',
  FloodReading: 'flood_sensor:FS-01',
};
export const stageClasses = (step: number) =>
  Object.values(sourceCatalog)
    .filter((s) => s.stage <= step)
    .flatMap((source) => source.classes.map((cls) => ({ cls, source })));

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
  const { rows: names } = await pg.query<{ key: string; zh: string; en: string }>(
    `
    SELECT key,zh,en FROM gis.urban_index WHERE key IN ('park:lakeside','lake:lakeside')
    UNION ALL SELECT 'tree:'||id,species_zh,species_en FROM gis.plantings WHERE kind='tree' AND id=1
    UNION ALL SELECT 'person:'||p.id,p.name_zh,p.name_en FROM community.people p
      JOIN hr.employment h ON h.person_id=p.id WHERE $1 AND p.id='P01'
    UNION ALL SELECT 'sensor:'||id,id||' · '||mount_zh,id||' · '||mount_en FROM iot.devices WHERE id IN ('E05','S01')
    UNION ALL SELECT 'weather:'||id,name_zh,name_en FROM weather.stations WHERE id='WX01'
  `,
    [detail && sources.has('hr')],
  );
  const {
    rows: [trip],
  } = await pg.query<{ key: string; zh: string; en: string; start_time: number; end_time: number }>(
    `
    SELECT 'vehicle:'||v.id AS key, plate_zh AS zh, plate_en AS en, start_time, end_time
    FROM mobility.trips t JOIN traffic.vehicles v ON v.id=t.vehicle_id
    WHERE start_time <= $1 ORDER BY start_time DESC,t.id LIMIT 1`,
    [simTime],
  );
  const { rows: actions } = await pg.query<{
    key: string;
    action_type: string;
    status: string;
    audit_id: string;
  }>("SELECT 'action:'||op_id AS key,action_type,status,audit_id FROM semantic.actions ORDER BY seq_id DESC");
  const keys: Record<string, string> = {
    ...examples,
    Vehicle: trip?.key,
    Trip: trip?.key,
    Person: names.find((n) => n.key.startsWith('person:'))?.key ?? '',
    ActionExecution: actions[0]?.key,
  };
  const active = entities.filter((e) => sources.has('community') || !e.entity_key.startsWith('doc:'));
  const titles = new Map<string, Pair>();
  for (const e of active) {
    const short = e.class_name === ':IncidentEvent' && e.case_id && cases[e.case_id].short;
    titles.set(e.entity_key, short ? [short.zh, short.en] : [e.title_zh, e.title_en]);
  }
  for (const n of names) titles.set(n.key, [n.zh, n.en]);
  if (trip) titles.set(trip.key, [trip.zh, trip.en]);
  return {
    keys,
    titles,
    trip,
    actions,
    links: links.filter((l) => sources.has('community') || !l.src.startsWith('doc:')),
  };
}
export type BuilderData = Awaited<ReturnType<typeof readBuilderGraph>>;

const clock = (t: number) =>
  [Math.floor(t / 3600) % 24, Math.floor(t / 60) % 60].map((n) => String(n).padStart(2, '0')).join(':');
function example(data: BuilderData, cls: string) {
  const name = data.titles.get(data.keys[cls]);
  if (!name) return tr('暂无实例', 'No example yet');
  if (cls === 'Trip') return clock(data.trip.start_time) + ' – ' + clock(data.trip.end_time);
  if (cls === 'ActionExecution') {
    const action = data.actions[0];
    const target = data.links.find((l) => l.src === action.key && l.predicate === 'executes');
    const title = target && data.titles.get(target.dst);
    return title
      ? tr(...title)
      : action.action_type === 'evolve_ontology_v1_1'
        ? tr('演进至 v1.1', 'Upgrade to v1.1')
        : tr('审计记录', 'Audit record');
  }
  if (cls === 'FloodReading' || cls === 'FloodSensor') return 'FS-01';
  const label = tr(...name);
  if (cls === 'Road') return label.split(/\s*[（(]/)[0];
  if (cls === 'Intersection' || cls === 'SignalPhase') return label.replaceAll('Road', 'Rd');
  if (cls === 'WeatherStation') return label.replace(' weather station', ' · WX01');
  return label;
}

// Positions are in lanes, independent of source order. Leave the road's north port
// free for the tree, with separate flanking ports for traffic and telemetry.
const first: Record<string, [number, number]> = {
  Building: [0, 0],
  Road: [1, 0],
  Intersection: [2, 0],
  Tree: [1, 1],
  Park: [2, 1],
  Lake: [3, 1],
};
const schema: Record<string, [string, string, number, number]> = {
  Lake: ['湖泊', 'Lake', 0, 0],
  Park: ['公园', 'Park', 1, 0],
  Tree: ['行道树', 'Tree', 2, 0],
  WeatherStation: ['气象站', 'Weather Station', 3, 0],
  Trip: ['行程', 'Trip', 0, 1],
  Vehicle: ['车辆', 'Vehicle', 1, 1],
  EnvSensor: ['环境传感器', 'Env Sensor', 3, 1],
  Building: ['建筑', 'Building', 0.5, 2],
  Road: ['道路', 'Road', 2, 2],
  Intersection: ['路口', 'Intersection', 3, 2],
  Shop: ['商户', 'Shop', 0, 3],
  Company: ['企业', 'Company', 1, 3],
  Person: ['人员', 'Person', 2, 3],
  SignalPhase: ['信号配时', 'Signal Phase', 3, 3],
  FootfallSensor: ['客流计', 'Footfall Sensor', 0, 4],
  Document: ['文档', 'Document', 1, 4],
  IncidentEvent: ['事故事件', 'Incident Event', 2, 4],
  TimeWindow: ['时间窗口', 'Time Window', 3, 4],
  FloodReading: ['水位读数', 'Flood Reading', 0, 5],
  FloodSensor: ['水位计', 'Flood Sensor', 1, 5],
  RootCauseEvent: ['根因事件', 'Root Cause Event', 2, 5],
  ActionType: ['动作能力', 'Action Type', 3, 5],
  ActionExecution: ['动作执行', 'Action Execution', 3, 6],
};
const relations: [string, string, string, string, number?, number?][] = [
  ['Building', 'Road', '临接', 'borders'],
  ['Road', 'Intersection', '连接', 'connects'],
  ['Park', 'Lake', '包含', 'contains'],
  ['Park', 'Tree', '邻近', 'near'],
  ['Tree', 'Road', '沿路分布', 'along'],
  ['Shop', 'Building', '位于', 'located in', -30],
  ['Company', 'Building', '位于', 'located in', 30],
  ['Person', 'Company', '就职于', 'works at'],
  ['SignalPhase', 'Intersection', '控制', 'controls'],
  ['WeatherStation', 'EnvSensor', '核验', 'checks'],
  ['EnvSensor', 'Road', '监测', 'monitors', 64],
  ['FootfallSensor', 'Shop', '统计客流', 'counts'],
  ['Vehicle', 'Road', '行驶于', 'drives on', -64],
  ['Trip', 'Vehicle', '乘坐', 'uses'],
  ['Document', 'IncidentEvent', '提及', 'cites'],
  ['IncidentEvent', 'TimeWindow', '发生于', 'during'],
  ['RootCauseEvent', 'IncidentEvent', '候选根因', 'may cause'],
  ['IncidentEvent', 'ActionType', '处置', 'response', -56, 56],
  ['ActionExecution', 'ActionType', '执行', 'executes'],
  ['FloodSensor', 'FloodReading', '上报', 'reports'],
  ['FloodSensor', 'RootCauseEvent', '核验', 'checks'],
];
export function stageDelta(step: number) {
  const classes = stageClasses(5);
  const added = classes.filter((c) => c.source.stage === step);
  const stages = new Map(classes.map((c) => [c.cls.slice(1), c.source.stage]));
  return {
    sources: new Set(added.map((c) => c.source.id)).size,
    classes: added.length,
    links: relations.filter(([a, b]) => Math.max(stages.get(a)!, stages.get(b)!) === step).length,
  };
}

export function connect(
  graph: BuilderGraph,
  src: string,
  dst: string,
  label: string,
  port = 0,
  hypothesis = false,
  sourcePort = 0,
) {
  const a = graph.nodes.find((n) => n.key === src),
    b = graph.nodes.find((n) => n.key === dst);
  if (!a || !b) return;
  const side = a.y === b.y;
  const dx = side ? Math.sign(b.x - a.x) : 0,
    dy = Math.sign(b.y - a.y);
  const start = {
    x: a.x + sourcePort + dx * (graph.cardWidth / 2 + 3),
    y: a.y + dy * (graph.cardHeight / 2 + 3),
  };
  const end = { x: b.x - dx * (graph.cardWidth / 2 + 5) + port, y: b.y - dy * (graph.cardHeight / 2 + 5) };
  const x = (start.x + end.x) / 2,
    y = (start.y + end.y) / 2;
  const elbow = !side && a.x !== b.x;
  const points = elbow ? [start, { x: start.x, y }, { x: end.x, y }, end] : [start, end];
  const offset = Math.max(40, Math.ceil(textWidth(label, src.startsWith('class:') ? 16 : 14) / 2) + 10);
  const caption =
    side || elbow ? { x, y: y - 14 } : { x: x + (src === 'class:RootCauseEvent' ? -offset : offset), y };
  graph.links.push({ src, dst, label, points, caption, hypothesis });
}

function classGraph(data: BuilderData, step: number) {
  const pitch = step === 1 ? 170 : step === 2 ? 144 : 120;
  const graph: BuilderGraph = {
    nodes: [],
    links: [],
    width: 1050,
    height: 0,
    cardWidth: 202,
    cardHeight: 64,
  };
  for (const { cls, source } of stageClasses(step)) {
    const type = cls.slice(1);
    const [zh, en, col, row] = schema[type];
    // With only the spatial layer, stagger the two rows so Tree sits directly below Road.
    const [c, r] = step === 1 ? first[type] : [col, step === 2 && row > 0 ? row - 1 : row];
    const y = 58 + pitch * r;
    graph.nodes.push({
      key: 'class:' + type,
      x: 120 + c * 270,
      y,
      label: tr(zh, en),
      tag: tr(cls, ''),
      subtitle: tr('例：', 'e.g. ') + example(data, type),
      stage: source.stage,
      tone: source.stage === 4 ? type : source.badge,
    });
    graph.height = Math.max(graph.height, y + 52);
  }
  for (const [a, b, zh, en, port, sourcePort] of relations)
    connect(graph, 'class:' + a, 'class:' + b, tr(zh, en), port, a === 'RootCauseEvent', sourcePort);
  return graph;
}

const pillars = [
  [
    'event:er_congestion',
    'event:starlight_exit_surge',
    'company:starlight',
    'doc:sop-er-corridor',
    'action-type:adjust_signal_timing',
  ],
  [
    'event:culvert_flooding',
    'event:pump_low_power',
    'pump:PUMP-01',
    'doc:sop-culvert-drainage',
    'action-type:dispatch_drainage_pump',
  ],
  ['event:sensor_anomaly', 'event:e05_hardware_drift', 'sensor:E05', 'weather:WX01'],
  ['event:footfall_surge', 'event:s01_commuter_rush', 'sensor:S01', 'merchant:shiguang_cafe'],
];
export function layoutGraph(data: BuilderData, step: number, filter: number): BuilderGraph {
  if (step < 4 || filter === 1) return classGraph(data, step);
  const graph: BuilderGraph = { nodes: [], links: [], width: 872, height: 0, cardWidth: 196, cardHeight: 56 };
  const events = filter === 2,
    actions = filter === 3;
  const title = (key: string) => tr(...data.titles.get(key)!);
  pillars.forEach(([incident, cause, object, reference, action], col) => {
    const time = data.links.find((l) => l.src === incident && l.predicate === 'during')!.dst;
    const gauge = col === 1 && step === 5 && data.titles.has('flood_sensor:FS-01');
    const asset = gauge ? 'flood_sensor:FS-01' : object;
    let row = 0;
    function add(key: string, tone: string, subtitle: string, label = title(key), stage = 4) {
      const y = 48 + row++ * 98;
      graph.nodes.push({ key, x: 112 + col * 216, y, label, subtitle, tone, stage });
      graph.height = Math.max(graph.height, y + 40);
    }
    add(time, 'TimeWindow', tr('时间窗口', 'Time window'));
    add(incident, 'IncidentEvent', tr('事故事件', 'Incident'));
    connect(graph, incident, time, tr('发生于', 'during'));
    if (!actions) {
      add(cause, 'RootCauseEvent', tr('候选根因', 'Candidate cause'));
      connect(graph, cause, incident, tr('候选根因', 'may cause'), 0, true);
      const [name, description, tone] = [
        [title(object), title('building:10'), 'SQL'],
        [
          gauge ? tr('水位计 FS-01', 'Gauge FS-01') : tr('泵站 PUMP-01', 'Pump PUMP-01'),
          gauge ? 'PUMP-01 · v1.1' : tr('涵洞排涝', 'Drainage'),
          gauge ? 'MQTT' : 'TSDB',
        ],
        [tr('环境传感器 E05', 'Env sensor E05'), tr('监测设备', 'Telemetry'), 'MQTT'],
        [tr('客流计 S01', 'Counter S01'), title('merchant:shiguang_cafe'), 'MQTT'],
      ][col];
      add(asset, tone, description, name, gauge ? 5 : col === 0 ? 2 : 3);
      connect(
        graph,
        cause,
        asset,
        gauge ? tr('水位核验', 'depth check') : col === 3 ? tr('影响', 'affects') : tr('涉及', 'involves'),
      );
    }
    if (!action) {
      if (!actions) {
        add(
          reference,
          col === 2 ? 'REST' : 'SQL',
          col === 2 ? tr('邻域读数', 'Nearby readings') : tr('收银记录', 'Sales records'),
          col === 2 ? tr('气象站 WX01', 'Station WX01') : tr('POS 交叉核验', 'POS check'),
          col === 2 ? 3 : 2,
        );
        connect(graph, asset, reference, tr('交叉核验', 'verify'));
      }
      return;
    }
    if (events) return;
    const doc = !actions && data.titles.has(reference);
    if (doc) {
      add(reference, 'Document', tr('应急预案', 'Playbook'));
      connect(graph, asset, reference, tr('查阅', 'consult'));
    }
    add(action, 'ActionType', tr('动作能力', 'Action type'));
    connect(graph, actions ? incident : doc ? reference : asset, action, tr('处置', 'mitigate'));
  });
  return graph;
}

// Execution history stays in its own pillar even when many operations have been
// performed. Undo records inherit the original operation's response option.
function renderExecutions(data: BuilderData, step: number, filter: number, selected: string, ratio: number) {
  if (step < 4 || filter === 1 || filter === 2 || !data.actions.length) return '';
  const executed = new Map(data.links.filter((l) => l.predicate === 'executes').map((l) => [l.src, l.dst]));
  const groups = [[], []] as string[][];
  for (const a of data.actions) {
    const type = executed.get(a.key) ?? executed.get('action:' + a.audit_id);
    const incident = data.links.find((l) => l.predicate === 'responseOption' && l.dst === type)?.src;
    const evolution = a.action_type === 'evolve_ontology_v1_1' || a.action_type === 'switch_semantic_version';
    if (evolution && step < 5) continue;
    const col = incident === pillars[0][0] ? 0 : incident === pillars[1][0] || evolution ? 1 : -1;
    if (col < 0) continue;
    const name = type
      ? tr(...data.titles.get(type)!)
      : a.action_type === 'switch_semantic_version'
        ? tr('版本切换', 'Version switch')
        : 'v1.1';
    const status =
      a.status === 'undone'
        ? tr('撤销', 'Undone')
        : a.status === 'rejected'
          ? tr('拒绝', 'Rejected')
          : tr('执行', 'Executed');
    groups[col].push(
      `<button data-node="${esc(a.key)}" aria-pressed="${selected === a.key}">${esc(name)} · ${status} <small>${esc(a.key.slice(7))}</small></button>`,
    );
  }
  return groups.some((g) => g.length)
    ? `<div class="ob-actions" style="--ratio:${ratio}">${groups.map((g) => '<div>' + g.join('') + '</div>').join('')}</div>`
    : '';
}

function path(points: Point[]) {
  const [a, b, c, d] = points;
  if (!d) return `M${a.x} ${a.y} L${b.x} ${b.y}`;
  const dy = Math.sign(d.y - a.y) * 7,
    dx = Math.sign(d.x - a.x) * 7;
  return `M${a.x} ${a.y} V${b.y - dy} Q${b.x} ${b.y} ${b.x + dx} ${b.y} H${c.x - dx} Q${c.x} ${c.y} ${c.x} ${c.y + dy} V${d.y}`;
}

// A single line may contain a localized street name or a compound class name.
function textWidth(s: string, size: number) {
  return [...s].reduce(
    (w, ch) => w + (/[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 1 : /[il .:]/.test(ch) ? 0.32 : 0.63) * size,
    0,
  );
}
export function renderGraph(data: BuilderData, step: number, filter: number, selected: string) {
  const graph = layoutGraph(data, step, filter);
  const executions = renderExecutions(data, step, filter, selected, graph.width / graph.height);
  const parent = selected.startsWith('action:')
    ? data.links.find((l) => l.src === selected && l.predicate === 'executes')?.dst
    : undefined;
  return renderDiagram(graph, step, selected, parent, 'ob') + executions;
}

export function renderDiagram(
  graph: BuilderGraph,
  step: number,
  selected: string,
  parent: undefined,
  prefix: 'diff',
): SVGSVGElement;
export function renderDiagram(
  graph: BuilderGraph,
  step: number,
  selected: string,
  parent?: string,
  prefix?: 'solo' | 'ob',
): string;
export function renderDiagram(
  graph: BuilderGraph,
  step: number,
  selected: string,
  parent?: string,
  prefix = 'solo',
) {
  if (prefix === 'diff') return diffSvg(graph);
  const { nodes, links, width, height, cardWidth: w, cardHeight: h } = graph;
  const focus = nodes.some((n) => n.key === selected || n.key === parent);
  const neighbors = new Set([selected, parent]);
  const added = new Set(nodes.filter((n) => n.stage === step).map((n) => n.key));
  const paths = links
    .map((l) => {
      const linked = l.src === selected || l.dst === selected;
      if (linked) {
        neighbors.add(l.src);
        neighbors.add(l.dst);
      }
      const { x, y } = l.caption;
      const horizontal = l.points[0].y === l.points[1].y;
      const size = horizontal
        ? Math.min(16, (Math.abs(l.points[1].x - l.points[0].x) - 4) / textWidth(l.label, 1))
        : l.src.startsWith('class:')
          ? 16
          : 14;
      const lineWidth = Math.ceil(textWidth(l.label, size)) + 8;
      // The incident view introduces all four paths together, including links between existing devices.
      const fresh = (step === 4 && !l.src.startsWith('class:')) || added.has(l.src) || added.has(l.dst);
      return `<g class="wire ${linked ? 'linked' : focus ? 'dim' : ''} ${l.hypothesis ? 'hypothesis' : ''}${prefix === 'ob' && fresh ? ' fresh' : ''}">
      <path d="${path(l.points)}" marker-end="url(#${prefix + (linked ? '-focus-tip' : '-tip')})"/>
      <g transform="translate(${x} ${y})"><rect x="${-lineWidth / 2}" y="-10" width="${lineWidth}" height="20" rx="8"/>
      <text text-anchor="middle" y="5" font-size="${size}">${esc(l.label)}</text></g></g>`;
    })
    .join('');
  const cards = nodes
    .map((n) => {
      const fresh = added.has(n.key);
      const cls = focus ? (neighbors.has(n.key) ? 'linked' : 'dim') : '';
      const tagSize = n.tag ? Math.min(15, (w - 30 - textWidth(n.label, 20)) / (n.tag.length * 0.61)) : 0;
      const fit = (s: string, max: number) => Math.min(max, (w - 24) / textWidth(s, 1));
      return `<g transform="translate(${n.x - w / 2} ${n.y - h / 2})" class="ob-node ${n.tone} ${fresh ? 'fresh' : ''} ${cls}" tabindex="0" role="button" aria-pressed="${n.key === selected}" data-node="${esc(n.key)}">
      <title>${esc(n.label + ' · ' + n.subtitle)}</title>
      <rect class="ob-card" width="${w}" height="${h}" rx="10"/>
      <rect class="stripe" x="1" y="10" width="4" height="${h - 20}" rx="2"/>
      <text x="14" y="${h / 2 - 3}" font-size="${fit(n.label, n.tag ? 20 : 18)}">${esc(n.label)}</text>
      ${n.tag ? `<text class="tag" x="${w - 10}" y="${h / 2 - 4}" text-anchor="end" font-size="${tagSize}">${n.tag}</text>` : ''}
      <text class="example" x="14" y="${h / 2 + 17}" font-size="${fit(n.subtitle, n.tag ? 17 : 15)}">${esc(n.subtitle)}</text>
      ${fresh ? `<g class="badge" transform="translate(${w - 50} -10)"><rect width="42" height="19" rx="7"/><text x="21" y="14" font-size="13" text-anchor="middle">${tr('新增', 'NEW')}</text></g>` : ''}</g>`;
    })
    .join('');
  const marker = (id: string, color: string) =>
    `<marker id="${id}" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><polygon points="0 0,8 4,0 8" fill="${color}"/></marker>`;
  return `<svg viewBox="0 0 ${width} ${height}" role="group" aria-label="${tr('语义关系图', 'Semantic graph')}">
    <defs>${marker(prefix + '-tip', 'var(--wire)')}${marker(prefix + '-focus-tip', 'var(--accent-ink)')}</defs>${paths}${cards}</svg>`;
}

// Non-interactive, DOM-only variant for side-by-side comparisons.
function diffSvg(graph: BuilderGraph) {
  const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string,string|number>, label?: string) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,String(v));
    if (label) node.textContent=label;
    return node;
  };
  const {width,height,cardWidth:w,cardHeight:h}=graph;
  const root=svg('svg',{viewBox:`0 0 ${width} ${height}`,class:'diff-svg','text-anchor':'middle'});
  for(const l of graph.links){
    const group=svg('g',{class:'diff-'+l.diff});
    const end=l.points.at(-1)!,prev=l.points.at(-2)!;
    const angle=Math.atan2(end.y-prev.y,end.x-prev.x)*180/Math.PI;
    group.append(svg('path',{d:path(l.points),fill:'none',stroke:'currentColor','stroke-width':2}),
      svg('path',{d:'M-9 -5 L1 0 L-9 5 Z',fill:'currentColor',transform:`translate(${end.x} ${end.y}) rotate(${angle})`}));
    const {x,y}=l.caption;
    group.append(svg('text',{x,y,fill:'currentColor','font-size':15},l.label));
    root.append(group);
  }
  for(const n of graph.nodes){
    const group=svg('g',{class:'diff-'+n.tone,transform:`translate(${n.x} ${n.y})`,'data-diff-node':n.key});
    group.append(svg('rect',{x:-w/2,y:-h/2,width:w,height:h,rx:13,stroke:'currentColor','stroke-width':1.5}));
    const text=(label:string,y:number,size:number)=>svg('text',{y,'font-size':Math.min(size,(w-18)/textWidth(label,1))},label);
    group.append(text(n.label,-5,20),text(n.subtitle,21,16));
    if(n.tag){
      const tw=Math.ceil(textWidth(n.tag,14))+20;
      group.append(svg('rect',{class:'diff-tag',x:-tw/2,y:-h/2-14,width:tw,height:24,rx:9}),
        svg('text',{class:'diff-tag-text',y:-h/2+3,'font-size':14},n.tag));
    }
    root.append(group);
  }
  return root;
}
