import { it, expect } from 'vitest';
import { Parser } from 'n3';
import { packIds, effectiveBundle } from '../engine/cityEvolutionPacks';
import { evolutionGraph } from '../city/evolutionGraph';
import { setLang } from '../i18n/runtime';
it('keeps stable keys, separate ports and planar paths across languages and load directions', () => {
  for (const id of packIds) {
    const graph = evolutionGraph(id, []);
    for (const locale of ['zh', 'en'] as const) {
      setLang(locale);
      for (const unload of [false, true]) {
        const g = evolutionGraph(id, packIds, unload);
        const ports = new Set<string>();
        const previous: number[][] = [];
        expect(g.nodes.map((n) => n.key)).toEqual(graph.nodes.map((n) => n.key));
        expect(g.nodes.some((n) => n.tone === 'removed')).toBe(unload);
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
  setLang('zh');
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
  const { packs } = await import('../engine/cityEvolutionPacks');
  const catalog = CITY_SEMANTIC_BUNDLES['v1.1'].classCatalog;
  for (const id of packIds) {
    const graph = evolutionGraph(id, []);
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
