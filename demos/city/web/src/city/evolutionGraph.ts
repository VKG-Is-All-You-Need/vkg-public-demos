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

export type Preview = 'draft' | 'unload' | undefined;

export const diffNames = (id: PackId, preview?: Preview) => ({
  baseline: tr('现行基线', 'Baseline'),
  added: preview === 'draft' ? tr('待加载草案', 'Proposed') : tr('+ 已新增', '+ Added'),
  modified: preview === 'draft' ? tr('待加载草案', 'Proposed') : tr('~ 已修订', '~ Revised'),
  removed: id === RED ? tr('− 待回退', '− To revert') : tr('− 待移除', '− To remove'),
});

// A preview changes only the displayed neighborhood. The effective pack list
// always determines which direction is available and which policy is current.
export function evolutionGraph(id: PackId, active: readonly PackId[], preview?: Preview): BuilderGraph {
  const live = active.includes(id);
  const unload = live && preview === 'unload';
  const expanded = live || preview === 'draft';
  const stacked = expanded && (id === TIDAL || id === HYDRO);
  const graph: BuilderGraph = {
    nodes: [],
    links: [],
    width: 1000,
    height: stacked ? 262 : id === RED ? 214 : 134,
    cardWidth: id === TIDAL ? 192 : 214,
    cardHeight: 76,
  };
  const names = diffNames(id, live ? undefined : preview);
  const delta = unload ? 'removed' : id === RED ? 'modified' : 'added';
  const node = (
    key: string,
    x: number,
    y: number,
    label: string,
    subtitle: string,
    tone: DiffTone = 'baseline',
  ) => {
    graph.nodes.push({
      key,
      x,
      y,
      label,
      subtitle,
      stage: 0,
      tone,
      tag: tone === 'baseline' ? undefined : names[tone],
    });
  };
  const wire = (a: string, b: string, text: string, change: DiffTone = 'baseline', port = 0, bend = 0) => {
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
    middle = 67,
    bottom = stacked ? 214 : middle;
  if (id === RED) {
    const prior = active.filter((v) => v !== id);
    const base = resolvePacks(prior).policy;
    const revised = resolvePacks([...prior, id]).policy;
    const policy = (key: keyof typeof baselinePolicy, unit: string) => {
      const from = (unload ? revised : base)[key] + ' ' + unit;
      if (!expanded) return (key === 'greenMin' ? '≥ ' : '') + from + tr('（现行基线）', ' (baseline)');
      return from + ' → ' + (unload ? base : revised)[key] + ' ' + unit;
    };
    const change = expanded ? delta : 'baseline';
    node(':Intersection', 140, top, tr('路口', 'Junction'), ':Intersection');
    node(
      'green',
      500,
      top,
      tr('南北绿灯下限', 'Minimum N–S green'),
      policy('greenMin', tr('秒', 's')),
      change,
    );
    node('shape', 860, top, tr('信号配时规则', 'Signal timing rule'), 'SignalTimingSafetyShape');
    node(
      'clearance',
      140,
      166,
      tr('通行上限 35 cm', 'Road access 35 cm'),
      tr('SHACL · 封路管制线', 'SHACL · closure limit'),
    );
    node(
      'depth',
      500,
      166,
      tr('涵洞积水', 'Underpass depth'),
      active.includes(HYDRO) ? tr('FS-01 实测', 'FS-01 reading') : tr('道路估算', 'Road estimate'),
    );
    node('alert', 860, 166, tr('积水预警阈值', 'Flood alert threshold'), policy('floodAlert', 'cm'), change);
    wire(':Intersection', 'green', 'greenNsSeconds', change);
    wire('green', 'shape', 'sh:property', change);
    wire('depth', 'clearance', 'SHACL');
    wire('depth', 'alert', tr('阈值', 'threshold'), change);
  } else if (id === ER) {
    node(':EmergencyVehicle', expanded ? 140 : 300, middle, tr('救护车', 'Ambulance'), ':EmergencyVehicle');
    node(':Hospital', expanded ? 500 : 700, middle, tr('市立医院', 'City Hospital'), ':Hospital ⊑ :Building');
    wire(':EmergencyVehicle', ':Hospital', 'stationedAt');
    if (expanded) {
      node(':ErCapacity', 860, middle, tr('急诊容量', 'ER capacity'), ':ErCapacity', delta);
      wire(':ErCapacity', ':Hospital', 'belongsTo', delta);
    }
  } else if (id === HYDRO) {
    node(
      'sosa:Sensor',
      expanded ? 860 : 160,
      expanded ? top : middle,
      'sosa:Sensor',
      tr('既有温湿度 / 客流传感器', 'Climate and footfall sensors'),
    );
    node(
      ':RoadSegment',
      expanded ? 330 : 500,
      bottom,
      tr('医院西路段 · :RoadSegment', 'West ER · :RoadSegment'),
      tr('降雨估算 · floodDepthCm', 'Rain estimate · floodDepthCm'),
    );
    node(':DrainagePump', expanded ? 670 : 840, bottom, tr('排涝泵站', 'Drainage pump'), ':DrainagePump');
    if (expanded) {
      node(':FloodReading', 140, top, tr('水位读数', 'Flood reading'), ':FloodReading', delta);
      node(':FloodSensor', 500, top, tr('水位计', 'Flood gauge'), ':FloodSensor · FS-01', delta);
      wire(':FloodReading', ':FloodSensor', 'madeBySensor', delta);
      wire(':FloodSensor', 'sosa:Sensor', 'rdfs:subClassOf', delta);
      wire(':FloodSensor', ':RoadSegment', 'monitorsRoad', delta, -52);
      wire(':FloodSensor', ':DrainagePump', 'linkedPump', delta, 52);
    }
  } else {
    const main = packs[id].addedClasses[0];
    const neighbors = [
      [':Company', tr('企业', 'Company')],
      [':Shop', tr('商户', 'Shop')],
      [':RoadSegment', tr('路段', 'Road')],
      [':Intersection', tr('路口', 'Junction')],
    ];
    neighbors.forEach(([key, label], i) => node(key, [114, 336, 558, 886][i], bottom, label, key));
    wire(':RoadSegment', ':Intersection', 'connectsTo');
    if (expanded) {
      node(
        main,
        447,
        top,
        tr('潮汐热点', 'Tidal hotspot'),
        tr(':TidalHotspot · 30 分钟', ':TidalHotspot · 30 min'),
        delta,
      );
      neighbors.forEach(([key], i) =>
        wire(main, key, packs[id].addedEdges[i], delta, -72 + i * 48, i === 0 || i === 3 ? -22 : 22),
      );
    }
  }
  return graph;
}
