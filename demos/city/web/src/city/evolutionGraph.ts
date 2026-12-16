import {
  HYDRO,
  ER,
  TIDAL,
  RED,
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
  removed: tr('− 卸载', '− Removed'),
});

// Compare just the selected neighborhood at one simulation instant. Other packs
// contribute to the policy on both sides, never to the counts of this diff.
export function evolutionGraph(id: PackId, active: readonly PackId[], unload = false): BuilderGraph {
  const graph: BuilderGraph = {
    nodes: [],
    links: [],
    width: 1000,
    height: 348,
    cardWidth: 214,
    cardHeight: 86,
  };
  const prior = active.filter((v) => v !== id);
  const before = resolvePacks(unload ? [...prior, id] : prior);
  const after = resolvePacks(unload ? prior : [...prior, id]);
  const changes = (s: typeof before) =>
    new Set(
      s.selected.flatMap((p) => [
        ...p.addedClasses,
        ...p.addedMappings,
        ...p.addedQueries,
        ...p.addedSources,
        ...p.addedEdges,
      ]),
    );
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
  const y = 84,
    bottom = 268;
  const p = packs[id];
  if (id === RED) {
    const policy = (key: keyof typeof baselinePolicy, unit: string) =>
      before.policy[key] + ' ' + unit + ' → ' + after.policy[key] + ' ' + unit;
    const change = unload ? 'removed' : 'modified';
    node('signal', 130, y, tr('路口信号', 'Junction signal'), ':Intersection');
    node('green', 500, y, tr('南北绿灯下限', 'Minimum N–S green'), policy('greenMin', tr('秒', 's')), change);
    node(
      'timing',
      870,
      y,
      tr('调整信号配时', 'Adjust timing'),
      tr('执行前校验', 'Check before approval'),
      change,
    );
    node(
      'road',
      130,
      bottom,
      tr('涵洞积水', 'Underpass depth'),
      prior.includes(HYDRO) ? tr('FS-01 实测', 'FS-01 reading') : tr('道路估算', 'Road estimate'),
    );
    node('depth', 500, bottom, tr('积水预警', 'Flood alert'), policy('floodAlert', 'cm'), change);
    node(
      'pump',
      870,
      bottom,
      tr('泵站调度', 'Pump dispatch'),
      tr('提前发出预警', 'Alert before dispatch'),
      change,
    );
    for (const [a, b, c] of [
      ['signal', 'green', 'timing'],
      ['road', 'depth', 'pump'],
    ]) {
      wire(a, b, 'SHACL', change);
      wire(b, c, tr('约束动作', 'Action check'), change);
    }
    return graph;
  }
  const main = p.addedClasses[0],
    left = p.addedSources[0] ?? p.addedMappings[0],
    right = p.addedQueries[0];
  const hospital = id === ER,
    tidal = id === TIDAL;
  node(
    left,
    130,
    y,
    hospital
      ? tr('急诊容量接口', 'Capacity API')
      : tidal
        ? tr('分时段汇总', 'Windowed totals')
        : tr('内涝水位计', 'Flood gauges'),
    hospital
      ? tr('模拟 REST JSON', 'Local REST JSON')
      : tidal
        ? tr('每 30 分钟 · 每路段', '30 min per road')
        : 'MQTT · FS-01',
  );
  node(
    main,
    500,
    y,
    hospital
      ? tr('急诊承载', 'Emergency capacity')
      : tidal
        ? tr('潮汐负荷热区', 'Tidal hotspot')
        : tr('水位计', 'Flood gauge'),
    main,
  );
  node(
    right,
    870,
    y,
    hospital
      ? tr('急救联合看板', 'ER dashboard')
      : tidal
        ? tr('热区定位', 'Hotspot map')
        : tr('积水风险查询', 'Flood risk'),
    hospital
      ? tr('余床与预计到达', 'Free beds and ETA')
      : tidal
        ? tr('点亮道路和路口', 'Road and junction')
        : tr('预警 ≥ ', 'Alert ≥ ') + after.policy.floodAlert + ' cm',
  );
  wire(left, main, tr('映射为', 'Mapped to'), tone(left));
  wire(main, right, tr('支持查询', 'Powers'), tone(right));
  const neighbors = tidal
    ? [
        ['Company', tr('企业', 'Company'), tr('离场人数', 'Departures')],
        ['Shop', tr('商户', 'Shop'), tr('消费笔数', 'Purchases')],
        ['Road', tr('道路', 'Road'), tr('所属路段', 'Corridor')],
        ['Intersection', tr('路口', 'Junction'), tr('排队车辆', 'Queue')],
      ]
    : hospital
      ? [
          ['Building', tr('市立医院', 'City Hospital'), 'belongsTo'],
          ['EmergencyVehicle', tr('救护车', 'Ambulance'), 'receivesFrom'],
        ]
      : [
          ['Road', tr('医院西涵洞', 'West underpass'), 'monitors'],
          ['PumpStation', tr('排涝泵站', 'Drainage pump'), 'links'],
        ];
  neighbors.forEach(([key, label, edge], i) => {
    const x = tidal ? 125 + i * 250 : 228 + i * 544;
    node(key, x, bottom, label, ':' + key);
    wire(
      main,
      key,
      edge,
      tone(p.addedEdges[i]),
      tidal ? -81 + i * 54 : i ? 52 : -52,
      tidal ? (i === 0 || i === 3 ? -22 : 22) : 0,
    );
  });
  if (id === HYDRO) graph.nodes.find((n) => n.key === left)!.subtitle = 'MQTT · FS-01 · waterDepthCm';
  return graph;
}
