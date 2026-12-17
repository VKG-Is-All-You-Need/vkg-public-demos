import { it, expect, afterEach } from 'vitest';
import { Parser } from 'n3';
import { packIds, effectiveBundle, packs, RED, HYDRO, TIDAL, ER } from '../engine/cityEvolutionPacks';
import { evolutionGraph } from '../city/evolutionGraph';
import { setLang } from '../i18n/runtime';
afterEach(() => setLang('zh'));
const counts = { [TIDAL]: [4, 1], [ER]: [2, 1], [HYDRO]: [3, 0], [RED]: [6, 4] };
it.each(packIds)('limits %s to effective terms until preview or commit', (id) => {
  const base = evolutionGraph(
    id,
    packIds.filter((v) => v !== id),
  );
  const [nodes, links] = counts[id];
  expect(base.nodes).toHaveLength(nodes);
  expect(base.links).toHaveLength(links);
  expect(base.nodes.every((n) => n.tone === 'baseline' && !n.tag)).toBe(true);
  expect(base.links.every((l) => l.diff === 'baseline')).toBe(true);
  const draft = evolutionGraph(id, [], 'draft');
  const live = evolutionGraph(id, [id]);
  const unload = evolutionGraph(id, [id], 'unload');
  const changed = id === RED ? 2 : packs[id].addedClasses.length;
  expect(live.nodes.filter((n) => n.tone === (id === RED ? 'modified' : 'added'))).toHaveLength(changed);
  expect(draft.nodes.filter((n) => n.tag === '待加载草案')).toHaveLength(changed);
  expect(unload.nodes.filter((n) => n.tone === 'removed')).toHaveLength(changed);
  expect(draft.links).toEqual(live.links);
  if (id === RED) {
    expect(base.nodes.map((n) => n.subtitle)).toEqual(
      expect.arrayContaining(['≥ 15 秒（现行基线）', '22 cm（现行基线）']),
    );
    expect(live.nodes.map((n) => n.subtitle)).toEqual(
      expect.arrayContaining(['15 秒 → 20 秒', '22 cm → 15 cm']),
    );
    expect(unload.nodes.map((n) => n.subtitle)).toContain('20 秒 → 15 秒');
  } else {
    expect(
      live.links
        .filter((l) => l.diff === 'added')
        .map((l) => l.label)
        .sort(),
    ).toEqual([...packs[id].addedEdges, ...(id === HYDRO ? ['rdfs:subClassOf'] : [])].sort());
  }
});
it('keeps stable keys, separate ports and planar paths across languages and load directions', () => {
  for (const id of packIds) {
    for (const locale of ['zh', 'en'] as const) {
      setLang(locale);
      for (const [active, preview] of [
        [[], undefined],
        [[], 'draft'],
        [packIds, undefined],
        [packIds, 'unload'],
      ] as const) {
        const g = evolutionGraph(id, active, preview);
        const ports = new Set<string>();
        const previous: number[][] = [];
        expect(g.nodes.some((n) => n.tone === 'removed')).toBe(preview === 'unload');
        if (locale === 'en') expect(JSON.stringify(g)).not.toMatch(/[一-鿿]/);
        for (const l of g.links) {
          for (const point of [l.points[0], l.points.at(-1)!]) {
            const key = point.x + ',' + point.y;
            expect(ports.has(key)).toBe(false);
            ports.add(key);
          }
          const lines = l.points.slice(1).map((b, i) => {
            const a = l.points[i];
            const left = Math.min(a.x, b.x),
              right = Math.max(a.x, b.x),
              top = Math.min(a.y, b.y),
              bottom = Math.max(a.y, b.y);
            for (const n of g.nodes)
              expect(
                right < n.x - g.cardWidth / 2 ||
                  left > n.x + g.cardWidth / 2 ||
                  bottom < n.y - g.cardHeight / 2 ||
                  top > n.y + g.cardHeight / 2,
              ).toBe(true);
            for (const [x1, y1, x2, y2] of previous)
              expect(right < x1 || left > x2 || bottom < y1 || top > y2).toBe(true);
            return [left, top, right, bottom];
          });
          previous.push(...lines);
        }
      }
    }
  }
});
it('serializes parseable class, mapping and validation graphs for the composed ontology', () => {
  for (let mask = 0; mask < 16; mask++) {
    const bundle = effectiveBundle(packIds.filter((_, i) => mask & (1 << i)));
    for (const ttl of [bundle.ontologyTurtle, bundle.mappingTurtle, bundle.shaclTurtle])
      expect(new Parser().parse(ttl).length).toBeGreaterThan(0);
  }
});

it('draws only ontology terms with real class IRIs, never sources or dashboards', async () => {
  const { CITY_SEMANTIC_BUNDLES } = await import('../engine/semanticBundles');
  const catalog = CITY_SEMANTIC_BUNDLES['v1.1'].classCatalog;
  for (const id of packIds) {
    const graph = evolutionGraph(id, [id]);
    const base = evolutionGraph(id, []);
    for (const node of base.nodes) {
      if (node.key.startsWith(':'))
        expect(CITY_SEMANTIC_BUNDLES['v1.0'].classCatalog[node.key]?.iri).toBeTruthy();
      else if (id !== RED) expect(node.key).toBe('sosa:Sensor');
    }
    for (const node of graph.nodes) {
      if (node.key.startsWith(':') && !packs[id].addedClasses.includes(node.key))
        expect(catalog[node.key], node.key).toBeDefined();
      expect(node.key).not.toMatch(/^(hydro_ext|er_rest|evolution\.|er_ext)|Capacity API|Query$/);
      expect(packs[id].addedQueries).not.toContain(node.key);
      expect(packs[id].addedSources).not.toContain(node.key);
    }
    // Every added class appears as a card.
    for (const cls of packs[id].addedClasses) expect(graph.nodes.map((n) => n.key)).toContain(cls);
  }
  // The flood alert is a threshold; only the signal floor is a SHACL shape.
  const rules = evolutionGraph('red_alert_guardrails', []);
  expect(rules.links.find((l) => l.dst === 'alert')?.label).not.toBe('SHACL');
  expect(rules.nodes.find((n) => n.key === 'clearance')?.tone).toBe('baseline');
});
