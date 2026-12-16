import { it, expect, vi, afterAll, afterEach, beforeAll } from 'vitest';
import { Parser } from 'n3';
import { createCityEngine } from '../engine/cityEngine';
import { ALL_SOURCES, SOURCES } from '../lib/city/sources';
import { sourceCatalog } from '../lib/city/sourceCatalog';
import { extractDocumentLinks } from '../engine/cityGraphSchema';
import { resolveWikiCitations } from '../engine/cityWiki';
import { cases } from '../engine/cityRca';
import { runByokAgentTurn } from '../engine/byokClient';
import { runBuiltin } from '../engine/builtinAssistant';
import { layerMask } from '../city/layerFocus';
import { shouldRender } from 'vkg-3d-layers/stage';
import { layoutGraph, readBuilderGraph, renderGraph, stageDelta } from '../city/builderGraph';
import { setLang } from '../i18n/runtime';

const engine = createCityEngine();
const pg = engine.getPgRuntime();
const opts = { simTime: cases.er_congestion.time, detail: true, sources: new Set(ALL_SOURCES) };
const wiki = (id: string) => engine.getEntityWiki(id, opts);
const execute = async (id: 'hospital_signal_opt' | 'guardrail_block_hospital' | 'stormwater_pump') => {
  const { proposal } = await engine.runPlaybook(id, opts);
  return engine.executeProposal(proposal!.proposalId);
};
const sql = async (sql: string, detail = false) =>
  (await engine.invokeTool('query_sql', { sql }, { ...opts, detail })).data.rows as Record<string, unknown>[];
beforeAll(async () => {
  setLang('en');
  await engine.init();
}, 45000);
afterAll(() => engine.close());
afterEach(() => vi.unstubAllGlobals());

it('reads all seven local formats and checks every declared carrier against real DDL', async () => {
  expect(ALL_SOURCES).toHaveLength(9);
  const formats = new Set();
  for (const source of SOURCES) {
    const descriptor = sourceCatalog[source.id];
    formats.add(descriptor.mime);
    for (const table of descriptor.relations) await pg.query('SELECT * FROM ' + table + ' LIMIT 0');
    const text = await descriptor.readSample(engine, opts.simTime);
    if (source.id === 'community') {
      expect(text).toContain('Citizen report');
      expect(extractDocumentLinks(text)).toContain('event:er_congestion');
      expect(extractDocumentLinks('PUMP-019')).toEqual([]);
    } else {
      const raw = JSON.parse(text);
      if (source.id === 'gis')
        expect(raw.geometry).toMatchObject({ type: 'Point', coordinates: expect.any(Array) });
      if (source.id === 'iot')
        expect(raw.payload).toEqual(
          (
            await pg.query(
              "SELECT * FROM iot.env_readings WHERE device_id='E05' AND sim_time<=$1 ORDER BY sim_time DESC LIMIT 1",
              [opts.simTime],
            )
          ).rows[0],
        );
      if (source.id === 'ops') expect(raw.data.sim_time).toBeLessThanOrEqual(opts.simTime);
      if (source.id === 'traffic') expect(raw[0].ns_green_sec).toBeGreaterThan(0);
    }
  }
  expect(formats.size).toBe(6);
  const off = { ...opts, sources: new Set(ALL_SOURCES.filter((s) => s !== 'community')) };
  const doc = 'doc:ticket-hospital-queue';
  expect((await wiki(doc)).documentText?.en).toContain('Hospital');
  expect((await engine.getEntityWiki(doc, off)).documentText).toBeUndefined();
  expect((await engine.getEntityWiki('building:10', off)).backlinks.some((l) => l.targetKey === doc)).toBe(
    false,
  );
  const before = await engine.runRootCauseAnalysis({ caseId: 'er_congestion' });
  const after = await engine.runRootCauseAnalysis({ caseId: 'er_congestion', enabledSources: off.sources });
  expect(after.confidence).toEqual(before.confidence);
});

it('publishes actual assessments with explicit uncertainty and invalidates by revision', async () => {
  const flood = await wiki('event:culvert_flooding');
  expect(flood.turtle).toContain('model_inference');
  expect(flood.turtle).toContain('ruled_out');
  const missing = await engine.runRootCauseAnalysis({
    caseId: 'er_congestion',
    enabledSources: new Set(ALL_SOURCES.filter((v) => v !== 'hr')),
  });
  expect(missing.status).toBe('source_missing');
  expect((await wiki('event:starlight_exit_surge')).turtle).toContain('source_missing');
  await engine.runRootCauseAnalysis({ caseId: 'er_congestion' });
  const commit = await execute('hospital_signal_opt');
  const id = 'action:' + commit.auditRecord.id;
  expect((await wiki(id)).turtle).toContain('committed');
  expect((await wiki('event:er_congestion')).turtle).toContain('mitigated');
  expect(
    (await pg.query('SELECT * FROM semantic.assessments WHERE needs_refresh')).rows.length,
  ).toBeGreaterThan(0);
  const undo = await engine.undoProposal(commit.proposalId);
  const inverse = 'action:' + undo.auditRecord.id;
  expect((await wiki(inverse)).outgoingLinks.map((l) => l.targetKey)).toContain(id);
  expect((await wiki(id)).backlinks.map((l) => l.targetKey)).toContain(inverse);
  expect((await wiki(inverse)).turtle).toContain('undone');
  expect((await wiki('event:er_congestion')).turtle).toContain('confirmed');
  const stamp = await engine.graphRevision();
  const blocked = await execute('guardrail_block_hospital');
  expect(blocked.stateRevision).toBe(undo.stateRevision);
  expect(await engine.graphRevision()).not.toBe(stamp);
  const activity = await wiki('action:' + blocked.auditRecord.id);
  for (const text of [
    'rejected',
    'prov:Activity',
    'prov:endedAtTime',
    'city:simTime',
    blocked.auditRecord.entryHash,
  ])
    expect(activity.turtle).toContain(text);
  expect((await engine.listAudit()).verification.valid).toBe(true);
}, 15000);

it('resolves the same five families in SQL, graph, citations, Wiki, Turtle and a mock BYOK turn', async () => {
  const op = (await execute('hospital_signal_opt')).auditRecord.id;
  const keys = [
    'time:mon-evening-peak',
    'event:er_congestion',
    'doc:sop-er-corridor',
    'action-type:adjust_signal_timing',
    'action:' + op,
  ];
  const citations = await resolveWikiCitations(pg, 'v1.0', false, keys);
  const rows = await sql('SELECT entity_key FROM semantic.entities');
  for (const key of keys) {
    expect(rows).toContainEqual({ entity_key: key });
    expect(citations.get(key.toLowerCase())?.key).toBe(key);
    expect((await engine.invokeTool('search_entities', { query: key }, opts)).impactedEntities).toContain(
      key,
    );
    const item = await engine.invokeTool('get_entity_wiki', { entity_id: key }, opts);
    expect(item.data.entityKey).toBe(key);
    const dossier = await wiki(key);
    expect(new Parser().parse(dossier.turtle!).length).toBeGreaterThan(1);
    expect(dossier.turtle).toContain(key);
    for (const link of dossier.outgoingLinks)
      expect((await wiki(link.targetKey)).backlinks.map((l) => l.targetKey)).toContain(key);
  }
  for (const q of [
    '事件',
    '根因',
    '时间窗口',
    '预案',
    '工单',
    '动作',
    'timeline',
    'event',
    'sop',
    'action',
  ]) {
    expect(
      (await engine.invokeTool('search_entities', { query: q }, opts)).impactedEntities.length,
      q,
    ).toBeGreaterThan(0);
  }
  const payloads: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      payloads.push(init.body);
      const message =
        payloads.length === 1
          ? {
              tool_calls: keys.map((key, i) => ({
                id: 'id' + i,
                type: 'function',
                function: { name: 'get_entity_wiki', arguments: JSON.stringify({ entity_id: key }) },
              })),
            }
          : { content: 'Verified' };
      expect(body.tools).toHaveLength(14);
      return Response.json({ choices: [{ message }] });
    }),
  );
  const res = await runByokAgentTurn({
    prompt: 'Inspect graph',
    config: { baseUrl: 'https://example.org', model: 'test' },
    apiKey: 'test',
    ctx: engine.createToolContext(opts),
  });
  expect(res.ok).toBe(true);
  expect(res.steps).toHaveLength(5);
  const messages = JSON.parse(payloads[1]).messages.filter((m: { role: string }) => m.role === 'tool');
  for (const [i, key] of keys.entries()) {
    expect(messages[i].content).toContain(key);
    expect(JSON.parse(messages[i].content).ok).toBe(true);
  }
}, 30000);

it('restricts both SQL roles to sanitized graph views', async () => {
  const schema = await engine.invokeTool('introspect_schema', {}, opts);
  const tables = schema.data.tables as { schema: string; tables: { name: string }[] }[];
  expect(tables.find((s) => s.schema === 'semantic')!.tables.map((t) => t.name)).toEqual([
    'actions',
    'assessments',
    'entities',
    'links',
  ]);
  for (const detail of [false, true]) {
    const actions = await sql('SELECT * FROM semantic.actions', detail);
    expect(actions[0]).not.toHaveProperty('request_payload_json');
    expect(actions[0]).not.toHaveProperty('executed_sql');
    for (const name of ['semantic.documents', 'semantic.rca_assessments', 'audit.prov_operations'])
      await expect(sql('SELECT * FROM ' + name, detail)).rejects.toThrow();
  }
}, 20000);

it('gates live FS-01 graph rows, preserves activity and the hydrated week on rollback', async () => {
  const gauges = () => sql("SELECT * FROM semantic.links WHERE dst='flood_sensor:FS-01'");
  const days = () => sql('SELECT count(distinct day_idx)::int AS days FROM mobility.visits', true);
  expect(await days()).toEqual([{ days: 7 }]);
  expect(await gauges()).toEqual([]);
  const result = await engine.evolveToV11(opts.simTime);
  expect(await gauges()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ predicate: 'usesSensor' }),
      expect.objectContaining({ predicate: 'monitoredBy' }),
    ]),
  );
  const data = await readBuilderGraph(engine, opts.sources, true, opts.simTime);
  expect(layoutGraph(data, 1, 0).nodes).toHaveLength(6);
  expect(layoutGraph(data, 5, 0).nodes.some((n) => n.key === 'flood_sensor:FS-01')).toBe(true);
  expect(await sql("SELECT entity_key FROM semantic.entities WHERE class_name=':FloodSensor'")).toEqual([
    { entity_key: 'flood_sensor:FS-01' },
  ]);
  expect(await sourceCatalog.hydro_ext.readSample(engine, opts.simTime)).toContain('FS-01');
  await engine.switchVersion('v1.0', opts.simTime);
  expect(await gauges()).toEqual([]);
  expect(await sql("SELECT entity_key FROM semantic.entities WHERE class_name=':FloodSensor'")).toEqual([]);
  expect((await wiki('action:' + result.auditRecord!.id)).turtle).toContain('prov:Activity');
  expect(await days()).toEqual([{ days: 7 }]);
}, 20000);

it('isolates each layer and routes localized Copilot requests without changing the wire schema', async () => {
  for (const id of [1, 2, 3, 4] as const) {
    const layers = layerMask(id);
    expect(Object.values(layers).filter(Boolean)).toHaveLength(1);
    expect(layers.connectors).toBe(false);
  }
  expect(Object.values(layerMask(null)).every(Boolean)).toBe(true);
  const scene = vi.fn(),
    ctx = { ...engine.createToolContext(opts), scene };
  for (const q of ['只看第3层', '只看本体层', 'show only ontology layer']) {
    await runBuiltin(q, ctx);
    expect(scene).toHaveBeenLastCalledWith({ type: 'solo', layer: 3 });
  }
  expect(shouldRender(true, false, true)).toBe(false);
  expect(shouldRender(true, true, true)).toBe(false);
  expect(shouldRender(false, true, true)).toBe(false);
  expect(shouldRender(false, false, false)).toBe(false);
  expect(shouldRender(false, false, true)).toBe(true);
});

it('keeps all five stages planar and localized in every Builder filter', async () => {
  await engine.evolveToV11(opts.simTime);
  try {
    const data = await readBuilderGraph(engine, opts.sources, true, opts.simTime);
    const activity = renderGraph(data, 5, 0, '');
    expect(activity).toContain('class="ob-actions"');
    for (const op of data.actions) expect(activity).toContain('data-node="' + op.key + '"');
    const masked = await readBuilderGraph(engine, opts.sources, false, opts.simTime);
    expect(masked.keys.Person).toBe('');
    for (const lang of ['zh', 'en'] as const) {
      setLang(lang);
      for (const step of [1, 2, 3, 4, 5])
        for (const filter of [0, 1, 2, 3]) {
          const {
            nodes,
            links,
            cardWidth: w,
            cardHeight: h,
            width,
            height,
          } = layoutGraph(data, step, filter);
          const where = lang + ' stage ' + step + ' filter ' + filter;
          expect(links.length, where).toBeGreaterThan(0);
          if (filter === 1) {
            const prev = step === 1 ? 0 : layoutGraph(data, step - 1, 1).links.length;
            expect(stageDelta(step).links).toBe(links.length - prev);
            const diagram = renderGraph(data, step, filter, '');
            expect(diagram.match(/class="wire [^"]*fresh"/g) ?? []).toHaveLength(stageDelta(step).links);
            expect(stageDelta(step).classes).toBe(nodes.filter((n) => n.stage === step).length);
          }
          const ports = new Set<string>();
          const segments: { left: number; right: number; top: number; bottom: number }[] = [];
          for (const [i, n] of nodes.entries()) {
            expect(n.label + ' ' + n.subtitle, where).not.toMatch(/building:|person:|merchant:/);
            expect(n.x >= w / 2 && n.x <= width - w / 2 && n.y >= h / 2 && n.y <= height - h / 2, where).toBe(
              true,
            );
            for (const m of nodes.slice(i + 1))
              expect(
                Math.abs(n.x - m.x) >= w || Math.abs(n.y - m.y) >= h,
                where + ' ' + n.key + ' ' + m.key,
              ).toBe(true);
          }
          for (const { src, dst, label, points } of links) {
            const edge = where + ' ' + src + ' → ' + dst;
            expect(label, edge).toMatch(lang === 'zh' ? /[\u4e00-\u9fff]/ : /^[a-z ]+$/i);
            const first = points[0],
              last = points.at(-1)!;
            if (step >= 4 && filter !== 1) expect(first.x, edge).toBe(last.x);
            for (const [key, port] of [
              [src, first],
              [dst, last],
            ] as const) {
              const center = nodes.find((n) => n.key === key)!;
              const side =
                port.y === center.y
                  ? port.x < center.x
                    ? 'left'
                    : 'right'
                  : port.y < center.y
                    ? 'top'
                    : 'bottom';
              const anchor = [key, side, port.y === center.y ? port.y : port.x].join('/');
              expect(ports.has(anchor), edge + ' ' + anchor).toBe(false);
              ports.add(anchor);
            }
            // Rounded elbows stay inside the 7-unit clearance around these orthogonal segments.
            const route = points.slice(1).map((b, i) => {
              const a = points[i];
              const left = Math.min(a.x, b.x),
                right = Math.max(a.x, b.x),
                top = Math.min(a.y, b.y),
                bottom = Math.max(a.y, b.y);
              return { left, right, top, bottom };
            });
            for (const { left, right, top, bottom } of route) {
              expect(left === right || top === bottom, edge).toBe(true);
              for (const n of nodes)
                if (n.key !== src && n.key !== dst) {
                  expect(
                    right + 7 < n.x - w / 2 ||
                      left - 7 > n.x + w / 2 ||
                      bottom + 7 < n.y - h / 2 ||
                      top - 7 > n.y + h / 2,
                    edge + ' through ' + n.key,
                  ).toBe(true);
                }
              for (const s of segments)
                expect(
                  right < s.left || left > s.right || bottom < s.top || top > s.bottom,
                  edge + ' crosses a wire',
                ).toBe(true);
            }
            segments.push(...route);
          }
        }
    }
  } finally {
    setLang('en');
    await engine.switchVersion('v1.0', opts.simTime);
  }
}, 30000);
