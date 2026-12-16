import {
  HYDRO,
  ER,
  RED,
  TIDAL,
  packs,
  baselinePolicy,
  resolvePacks,
  type PackId,
} from '../engine/cityEvolutionPacks';
import { connect, type BuilderGraph, type DiffTone } from './builderGraph';
import { tr } from '../i18n/runtime';

export const diffNames = () => ({
  baseline: tr('原有', 'Existing'),
  added: tr('+ 新增', '+ Added'),
  modified: tr('~ 修订', '~ Revised'),
  removed: tr('− 停用', '− Removed'),
});

// Compare just the selected neighborhood at one simulation instant. Other packs
// contribute to the policy on both sides, never to the counts of this diff.
// Every card is an ontology term (class, property or shape). Sources and
// mappings are listed in the table under the diagram, not drawn as classes.
export function evolutionGraph(id: PackId, active: readonly PackId[], unload = false): BuilderGraph {
  const graph: BuilderGraph = {
    nodes: [],
    links: [],
    width: 1000,
    height: id === TIDAL || id === HYDRO ? 262 : 214,
    cardWidth: 214,
    cardHeight: 76,
  };
  const prior = active.filter((v) => v !== id);
  const before = resolvePacks(unload ? [...prior, id] : prior);
  const after = resolvePacks(unload ? prior : [...prior, id]);
  const changes = (s: typeof before) =>
    new Set(s.selected.flatMap((p) => [...p.addedClasses, ...p.addedEdges]));
  const old = changes(before),
    next = changes(after);
  const tone = (key: string): DiffTone =>
    old.has(key) === next.has(key) ? 'baseline' : next.has(key) ? 'added' : 'removed';
  const names = diffNames();
  const node = (key: string, x: number, y: number, label: string, subtitle: string, status = tone(key)) => {
    graph.nodes.push({
      key,
      x,
      y,
      label,
      subtitle,
      stage: 0,
      tone: status,
      tag: status === 'baseline' ? undefined : names[status],
    });
  };
  const wire = (a: string, b: string, text: string, change: DiffTone, port = 0, bend = 0) => {
    connect(graph, a, b, text, 0, false, port);
    const l = graph.links.at(-1)!;
    l.diff = change;
    if (bend) {
      l.points[1].y += bend;
      l.points[2].y += bend;
      l.caption.y += bend + 5;
    }
  };
  const top = 54,
    bottom = id === TIDAL || id === HYDRO ? 214 : 166;
  const p = packs[id];
  if (id === RED) {
    const policy = (key: keyof typeof baselinePolicy, unit: string) =>
      before.policy[key] + ' ' + unit + ' → ' + after.policy[key] + ' ' + unit;
    const change = unload ? 'removed' : 'modified';
    node('signal', 150, top, tr('路口', 'Junction'), ':Intersection', 'baseline');
    node('green', 500, top, tr('南北绿灯下限', 'Minimum N–S green'), policy('greenMin', tr('秒', 's')), change);
    node(
      'shape',
      850,
      top,
      tr('信号配时规则', 'Signal timing rule'),
      'SignalTimingSafetyShape',
      'baseline',
    );
    node(
      'clearance',
      150,
      bottom,
      tr('通行上限 35 cm', 'Road access 35 cm'),
      tr('SHACL · 不变', 'SHACL · unchanged'),
      'baseline',
    );
    node(
      'depth',
      500,
      bottom,
      tr('涵洞积水', 'Underpass depth'),
      prior.includes(HYDRO) ? tr('FS-01 实测', 'FS-01 reading') : tr('道路估算', 'Road estimate'),
      'baseline',
    );
    node('alert', 850, bottom, tr('积水预警阈值', 'Flood alert threshold'), policy('floodAlert', 'cm'), change);
    wire('signal', 'green', 'greenNsSeconds', change);
    wire('green', 'shape', 'sh:property', change);
    wire('depth', 'clearance', 'SHACL', 'baseline');
    wire('depth', 'alert', tr('阈值', 'threshold'), change);
    return graph;
  }
  if (id === ER) {
    node(':ErCapacity', 260, top, tr('急诊容量', 'ER capacity'), 'beds · available · observedAt');
    node(':Hospital', 740, top, tr('市立医院', 'City Hospital'), ':Hospital ⊑ :Building', 'baseline');
    node(':EmergencyVehicle', 740, bottom, tr('救护车', 'Ambulance'), ':EmergencyVehicle', 'baseline');
    wire(':ErCapacity', ':Hospital', 'belongsTo', tone('belongsTo'));
    wire(':EmergencyVehicle', ':Hospital', 'stationedAt', 'baseline');
    return graph;
  }
  if (id === HYDRO) {
    node(':FloodReading', 140, top, tr('水位读数', 'Flood reading'), 'waterDepthCm · simTime');
    node(':FloodSensor', 500, top, tr('水位计', 'Flood gauge'), 'sensorStatus · FS-01');
    node('sosa:Sensor', 860, top, 'sosa:Sensor', tr('温湿度计、客流计已在用', 'Shared with other sensors'), 'baseline');
    node(':RoadSegment', 330, bottom, tr('医院西路段', 'West ER road'), tr(':RoadSegment · 估算', ':RoadSegment · estimate'), 'baseline');
    node(':DrainagePump', 670, bottom, tr('排涝泵站', 'Drainage pump'), ':DrainagePump', 'baseline');
    wire(':FloodReading', ':FloodSensor', 'madeBySensor', tone('madeBySensor'));
    wire(':FloodSensor', 'sosa:Sensor', 'rdfs:subClassOf', tone(':FloodSensor'));
    wire(':FloodSensor', ':RoadSegment', 'monitorsRoad', tone('monitorsRoad'), -52);
    wire(':FloodSensor', ':DrainagePump', 'linkedPump', tone('linkedPump'), 52);
    return graph;
  }
  // TIDAL: one derived class joining five participants, so it cannot be a single edge.
  const main = p.addedClasses[0];
  node(main, 500, top, tr('潮汐热点', 'Tidal hotspot'), tr(':TidalHotspot · 30 分钟', ':TidalHotspot · 30 min'));
  const neighbors = [
    [':Company', tr('企业', 'Company')],
    [':Shop', tr('商户', 'Shop')],
    [':RoadSegment', tr('路段', 'Road')],
    [':Intersection', tr('路口', 'Junction')],
  ];
  neighbors.forEach(([key, label], i) => {
    node(key, 125 + i * 250, bottom, label, key, 'baseline');
    wire(main, key, p.addedEdges[i], tone(p.addedEdges[i]), -81 + i * 54, i === 0 || i === 3 ? -22 : 22);
  });
  return graph;
}
