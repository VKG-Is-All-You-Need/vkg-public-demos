import { escapeHtml as esc } from 'vkg-3d-layers/html';
import { tr } from '../i18n/runtime';
import type { FusionEntity } from '../lib/city/queries';
import { companyById } from '../lib/city/people';
import { shopById } from '../lib/city/commerce';
import type { PgCityQueryResult } from '../engine/cityQueriesPg';
import { connect, layoutGraph, renderDiagram, type BuilderData, type BuilderGraph } from './builderGraph';

const captions: Record<string, [string, string]> = {
  subclass: ['子类', 'subclass'],
  passedNear: ['途经', 'passes'],
  waitingAt: ['排队于', 'waits at'],
  comparedTo: ['对照', 'compared to'],
  during: ['同期观测', 'during'],
  worksFor: ['就职于', 'works at'],
  livesIn: ['居住于', 'lives in'],
  attended: ['参与', 'attends'],
  heldAt: ['举办于', 'held at'],
  drives: ['驾驶', 'drives'],
  rode: ['乘坐', 'rides'],
  boughtAt: ['消费于', 'shops at'],
  permitFor: ['停车许可', 'permit for'],
  requested: ['叫车', 'requests'],
  nearby: ['邻近', 'near'],
  linkedPump: ['联动泵站', 'linked pump'],
};
const relation = (key: string) => (captions[key] ? tr(...captions[key]) : key);

export function wikiKey(e: FusionEntity) {
  switch (e.kind) {
    case 'company':
      return 'company:' + companyById.get(Number(e.ref))!.slug;
    case 'shop':
      return 'merchant:' + shopById.get(Number(e.ref))!.slug;
    case 'weather':
      return 'weather:WX01';
    case 'road':
      return 'edge:' + e.ref;
    case 'intersection':
      return 'node:' + e.ref;
    // Community meetups and ride orders have no individual Wiki dossier.
    case 'event':
    case 'order':
      return '';
    default:
      return e.kind + ':' + e.ref;
  }
}

export function queryGraph(query: PgCityQueryResult) {
  const byKey = new Map(query.entities.map((e) => [e.key, e]));
  const classes = new Set([...query.classes, ...query.entities.map((e) => e.cls)]);
  const edges = new Map<string, [string, string, string]>();
  const add = (a: string, b: string, p: string) => edges.set([a, b, p].join('/'), [a, b, p]);
  for (const [a, b] of query.subclass) add(a, b, 'subclass');
  for (const r of query.relations) {
    const a = byKey.get(r.from),
      b = byKey.get(r.to);
    if (a && b) add(a.cls, b.cls, r.label);
  }
  const graph: BuilderGraph = { width: 700, height: 0, cardWidth: 224, cardHeight: 68, nodes: [], links: [] };
  const members = new Map<string, FusionEntity[]>();
  const node = (label: string, x: number, y: number) => {
    const key = label + '/' + graph.nodes.length;
    const children = query.subclass.filter(([, parent]) => parent === label).map(([child]) => child);
    const entities = [...byKey.values()].filter((e) => e.cls === label || children.includes(e.cls));
    members.set(key, entities);
    const count = entities.length;
    graph.nodes.push({
      key,
      x,
      y,
      label,
      stage: 0,
      tone: label === ':Station' ? 'GeoJSON' : count ? 'TSDB' : 'SQL',
      subtitle:
        count === 1
          ? entities[0].label
          : count
            ? tr(count + ' 个对象', count + ' entities')
            : tr('本体类', 'Ontology class'),
    });
    graph.height = Math.max(graph.height, y + 54);
    return key;
  };
  if (query.queryId === 'trails' && classes.has(':ServiceVehicle')) {
    // Opposite corners hold the shared superclass and station. Each edge has its own side.
    graph.width = 660;
    const slots = new Map([
      [':Bus', node(':Bus', 153, 64)],
      [':ServiceVehicle', node(':ServiceVehicle', 507, 64)],
      [':Station', node(':Station', 153, 202)],
      [':Taxi', node(':Taxi', 507, 202)],
    ]);
    for (const [a, b, p] of edges.values()) connect(graph, slots.get(a)!, slots.get(b)!, relation(p));
  } else {
    // Reuse a class in each applicable row so arbitrary result topologies stay planar.
    const isolated = new Set(classes);
    let y = 56;
    for (const [a, b, p] of edges.values()) {
      connect(graph, node(a, 147, y), node(b, 553, y), relation(p));
      isolated.delete(a);
      isolated.delete(b);
      y += 86;
    }
    [...isolated].forEach((cls, i) => node(cls, i % 2 ? 553 : 147, y + 86 * Math.floor(i / 2)));
  }
  return { graph, members, classes };
}

export function renderQueryGraph(query: PgCityQueryResult, selected: string) {
  const { graph, classes, members } = queryGraph(query);
  const entities = [...new Map(query.entities.map((e) => [e.key, e])).values()];
  const groups = [...classes]
    .map((cls) => {
      const items = entities.filter((e) => e.cls === cls);
      if (!items.length) return '';
      return `<div class="sl-instances"><code>${esc(cls)}</code><div>${items
        .map((e) => {
          const key = wikiKey(e);
          return key
            ? `<button data-entity-wiki="${esc(key)}">${esc(e.label)} ↗</button>`
            : `<span>${esc(e.label)}</span>`;
        })
        .join('')}</div></div>`;
    })
    .join('');
  return {
    members,
    html: `<div class="sl-query"><strong>${esc(query.title)}</strong><b>${esc(query.summary)}</b></div>
    ${graph.height ? `<div class="ob-map">${renderDiagram(graph, -1, selected)}</div>` : ''}
    <p class="sl-note">${esc(query.notes[0] ?? '')}</p>${groups}`,
  };
}

export function fullGraph(data: BuilderData, counts: Record<string, number>, v11: boolean) {
  const graph = layoutGraph(data, v11 ? 5 : 4, 1);
  for (const node of graph.nodes) {
    const cls = node.key.slice(6);
    const count = counts[cls];
    node.subtitle =
      count == null
        ? tr('未接入', 'Offline')
        : tr(count + ' 个实例', count + (count === 1 ? ' instance' : ' instances'));
    if (cls === 'FloodSensor' && count) node.subtitle += ' · FS-01';
  }
  return graph;
}
