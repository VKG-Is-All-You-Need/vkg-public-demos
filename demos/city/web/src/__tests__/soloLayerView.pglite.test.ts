import { it, expect, beforeAll, afterAll } from 'vitest';
import { createCityEngine } from '../engine/cityEngine';
import { readBuilderGraph, renderDiagram, type BuilderGraph } from '../city/builderGraph';
import {
  liveCounts,
  renderSources,
  renderActions,
  renderMappings,
  mappingRows,
  type InspectorContext,
} from '../city/soloLayerView';
import { queryGraph, renderQueryGraph, fullGraph } from '../city/soloGraph';
import { setLang } from '../i18n/runtime';
import { ALL_SOURCES } from '../lib/city/sources';
import { resolveLayer } from '../city/layerFocus';
import { at } from '../lib/city/time';
import { CITY_SEMANTIC_BUNDLES } from '../engine/semanticBundles';

const engine = createCityEngine(),
  sources = new Set(ALL_SOURCES);
const time = at(0, 8, 40);
const context = async (): Promise<InspectorContext> => ({
  engine,
  time,
  detail: true,
  sources,
  participating: ['traffic', 'gis'],
  model: 'Local',
  query: await engine.runQuery('trails', { t: time, sources, detail: true }),
});
beforeAll(async () => {
  setLang('en');
  await engine.init();
}, 45000);
afterAll(() => engine.close());

function planar(graph: BuilderGraph) {
  const { nodes, links, cardWidth: w, cardHeight: h } = graph;
  const ports = new Set<string>();
  const paths: number[][] = [];
  for (const [i, a] of nodes.entries())
    for (const b of nodes.slice(i + 1))
      expect(Math.abs(a.x - b.x) >= w || Math.abs(a.y - b.y) >= h).toBe(true);
  for (const edge of links) {
    expect(edge.label.trim()).toBeTruthy();
    for (const p of [edge.points[0], edge.points.at(-1)!]) {
      const k = [p.x, p.y].join(',');
      expect(ports.has(k)).toBe(false);
      ports.add(k);
    }
    const segments = edge.points.slice(1).map((b, i) => {
      const a = edge.points[i],
        x = Math.min(a.x, b.x),
        X = Math.max(a.x, b.x),
        y = Math.min(a.y, b.y),
        Y = Math.max(a.y, b.y);
      expect(x === X || y === Y).toBe(true);
      for (const n of nodes)
        expect(X < n.x - w / 2 || x > n.x + w / 2 || Y < n.y - h / 2 || y > n.y + h / 2).toBe(true);
      for (const [l, r, t, bottom] of paths) expect(X < l || x > r || Y < t || y > bottom).toBe(true);
      return [x, X, y, Y];
    });
    paths.push(...segments);
  }
}

it('reads L1 adapter metrics from PGlite and respects disconnects', async () => {
  const ctx = await context(),
    c = await liveCounts(ctx);
  const actual = await engine
    .getPgRuntime()
    .query<{ n: number }>('SELECT count(*)::int AS n FROM gis.buildings');
  expect(c.Building).toBe(actual.rows[0].n);
  const html = await renderSources(ctx);
  expect(html.match(/data-adapter=/g)).toHaveLength(9);
  expect(html).toContain(c.Building + ' buildings');
  expect(html.match(/sl-used/g)).toHaveLength(2);
  const off = { ...ctx, sources: new Set(ALL_SOURCES.filter((s) => s !== 'gis')) };
  expect(await liveCounts(off)).not.toHaveProperty('Building');
  expect(await renderSources(off)).toMatch(/data-adapter="gis"[^>]+sl-off[^]*?Disconnected/);
});

it('renders L2 executed SQL, parameters and only the active logical tables first', async () => {
  const ctx = await context(),
    data = await readBuilderGraph(engine, sources, true, time);
  const html = renderMappings(ctx, data);
  expect(html).toContain('rr:TriplesMap · Building');
  expect(html.replaceAll(/<\/?b>/g, '')).toContain('FROM gis.stations s');
  expect(html).toContain('$1 = 1');
  expect(html).toContain(ctx.query.summary);
  expect(
    mappingRows(ctx, data)
      .filter((r) => r.active)
      .map((r) => r.table),
  ).toEqual(['gis.stations', 'traffic.vehicles']);
  expect(html).not.toContain('hydro_ext');
});

it('derives L3 nodes, edges and Wiki targets from just the active query', async () => {
  const ctx = await context(),
    { graph } = queryGraph(ctx.query);
  planar(graph);
  expect(graph.nodes.map((n) => n.label).sort()).toEqual([...ctx.query.classes].sort());
  expect(graph.links.map((l) => l.label).sort()).toEqual(['passes', 'passes', 'subclass', 'subclass']);
  const { html } = renderQueryGraph(ctx.query, '');
  expect(html).not.toContain('IncidentEvent');
  for (const row of ctx.query.rows) {
    expect(html).toContain(row.title);
    expect(html).toContain('vehicle:' + row.key);
  }
  for (const q of engine.listQueries()) {
    const result = await engine.runQuery(q.id, { t: q.suggest, detail: true, sources });
    planar(queryGraph(result).graph);
    expect(renderQueryGraph(result, '').html).not.toMatch(/[\u4e00-\u9fff]/);
  }
}, 20000);

it('shows real L4 constraints and verified committed, undone and rejected activities', async () => {
  const ctx = await context();
  const empty = await renderActions(ctx);
  expect(empty.match(/<article/g)).toHaveLength(4);
  expect(empty).toContain('No operations yet');
  for (const shape of [
    'SignalTimingSafetyShape',
    'DrainagePumpLoadShape',
    'HospitalLifelineAccessShape',
    'EmergencyCorridorShape',
  ]) {
    expect(empty).toContain(shape);
    expect(CITY_SEMANTIC_BUNDLES['v1.0'].shaclTurtle).toContain('city:' + shape);
  }
  const execute = async (id: 'hospital_signal_opt' | 'guardrail_block_hospital') => {
    const { proposal } = await engine.runPlaybook(id, { sources, detail: true, simTime: time });
    return engine.executeProposal(proposal!.proposalId);
  };
  const result = await execute('hospital_signal_opt');
  expect(await renderActions(ctx)).toContain('Applied');
  await engine.undoProposal(result.proposalId);
  await execute('guardrail_block_hospital');
  const live = await renderActions(ctx);
  expect(live).not.toContain('Applied');
  expect(live).toContain('Chain verified');
  for (const record of (await engine.listAudit()).records) expect(live).toContain('action:' + record.id);
  for (const status of ['committed', 'rolled_back', 'rejected'])
    expect(live).toContain('data-status="' + status + '"');
}, 20000);

it('keeps English free of CJK and localizes all L3 captions with and without v1.1', async () => {
  for (const version of ['v1.0', 'v1.1'] as const) {
    if (version === 'v1.1') await engine.evolveToV11(time);
    for (const lang of ['zh', 'en'] as const) {
      setLang(lang);
      const ctx = await context(),
        data = await readBuilderGraph(engine, sources, true, time);
      const counts = await liveCounts(ctx);
      const schema = fullGraph(data, counts, version === 'v1.1');
      planar(schema);
      for (const l of [...schema.links, ...queryGraph(ctx.query).graph.links])
        expect(l.label).toMatch(lang === 'en' ? /^[a-z ]+$/i : /[\u4e00-\u9fff]/);
      const cards = await renderSources(ctx);
      expect(cards.match(/data-adapter=/g)).toHaveLength(version === 'v1.1' ? 10 : 9);
      expect(renderMappings(ctx, data).includes('hydro_ext.flood_readings')).toBe(version === 'v1.1');
      const graph = renderDiagram(schema, -1, 'class:Company');
      expect(graph).toContain('wire linked');
      expect(graph.includes('FS-01')).toBe(version === 'v1.1');
      for (const html of [
        cards,
        renderMappings(ctx, data),
        renderQueryGraph(ctx.query, '').html,
        graph,
        await renderActions(ctx),
      ])
        expect(/[\u4e00-\u9fff]/.test(html)).toBe(lang === 'zh');
    }
  }
  expect(['只看数据源层', '只看映射层', '只看第 3 层', '只看动作层', 'all layers'].map(resolveLayer)).toEqual(
    [1, 2, 3, 4, null],
  );
}, 30000);
