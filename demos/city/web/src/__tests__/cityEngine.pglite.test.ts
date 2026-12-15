/**
 * Integration suite backed by REAL in-memory PGlite WASM for `demos/city`.
 *
 * Covers:
 * - All 8 domain schemas + `ops` + `audit` schema introspection & startup SHACL check
 * - All 11 migrated v1.0 queries (zh + en), time-window variance, missing-source degradation,
 *   and honest `browser-pglite-parameterized-sql` provenance
 * - LLM Wiki Entity Dossier generation (YAML frontmatter, sparkline, bidirectional [[WikiLinks]])
 * - Playbook #1 safe commit (state delta + Wiki note + valid PROV-O hash chain)
 * - Playbook #4 / negative guardrail rejection (hospital lifeline isolation blocked,
 *   business table rows identical before/after, rejected PROV-O record persisted & hash-chained)
 * - Online evolution v1.0 <-> v1.1 (rollback on simulated failure, atomic commit, idempotent repeat,
 *   switch back to v1.0 preserving `hydro_ext` rows & audit history)
 */
import { renderWikiDossierHtml } from '../city/wikiView';
import { CITY_SEMANTIC_BUNDLES } from '../engine/semanticBundles';
import { brightnessAt, lampSpots, plantings, urbanPositions } from '../lib/city/urban';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCityEngine, type CityEngine } from '../engine/cityEngine';
import { renderAgentResult, renderStages } from '../city/agentView';
import { CITY_PLAYBOOKS } from '../engine/playbooks';
import { setLang } from '../i18n/runtime';
import { ALL_SOURCES, type SourceId } from '../lib/city/sources';
import { at } from '../lib/city/time';
import { shops } from '../lib/city/commerce';
import { busLoad, footfallCount } from '../lib/city/records';
import { parkHectares } from '../engine/attendanceSeries';

describe('demos/city real PGlite engine, Wiki, Guardrails & Evolution', () => {
  let engine: CityEngine;
  const fullSources = new Set<SourceId>(ALL_SOURCES);

  beforeAll(async () => {
    setLang('zh');
    engine = createCityEngine();
    await engine.init();
  }, 30_000);

  it('resolves every GLB instance to a seeded asset, with versioned semantic metadata', async () => {
    const pg = engine.getPgRuntime();
    const { rows } = await pg.query<{ key: string; cls: string }>('SELECT key, cls FROM gis.urban_index');
    expect(rows.map(r => r.key).sort()).toEqual([...urbanPositions.keys()].sort());
    expect(plantings.filter(p => p.type === 'tree').length).toBeGreaterThan(100);
    expect(lampSpots.length).toBeGreaterThan(50);
    for (const v of Object.values(CITY_SEMANTIC_BUNDLES)) {
      for (const c of new Set(rows.map(r => r.cls))) {
        const entry = v.classCatalog[c];
        expect(v.ontologyTurtle).toContain(entry.iri + ' a owl:Class');
        expect(v.mappingTurtle).toContain(entry.r2rmlTemplate);
      }
    }
  });

  it('queries time-reactive tree, lake, park and lamp curves, degrading with disconnected sources', async () => {
    const opts = { simTime: at(0, 12), sources: fullSources, detail: false };
    const value = async (key: string, t: number, metric?: string) =>
      (await engine.getTimeSeries(key, t, metric)).currentValue!;
    const tree = await engine.getEntityWiki('tree:1', opts);
    expect(tree.className).toBe(':UrbanTree');
    expect(tree.timeSeries.currentValue).toBeLessThan(await value('tree:1', at(0, 7)));
    expect(await value('tree:1', at(1, 18), 'soil_moisture_pct'))
      .toBeGreaterThan(await value('tree:1', at(0, 18), 'soil_moisture_pct'));
    const lake = await engine.getEntityWiki('lake:lakeside', opts);
    expect(lake.className).toBe(':WaterBody');
    expect(lake.secondarySeries?.metric).toBe('water_temp_c');
    expect(await value('lake:lakeside', at(1, 18))).toBeGreaterThan(lake.timeSeries.currentValue!);
    expect(await value('park:lakeside', at(0, 18))).toBeGreaterThan(await value('park:lakeside', at(0, 23)));
    for (const h of [6, 12, 18, 19, 23]) {
      const t = at(0, h);
      expect(await value('lamp:1', t)).toBe(brightnessAt(t));
    }
    expect(await value('lamp:1', at(0, 19), 'power_w')).toBeGreaterThan(await value('lamp:1', at(0, 23), 'power_w'));
    for (const [source, key] of [['gis', 'park:lakeside'], ['weather', 'tree:1'], ['iot', 'lamp:1']] as const) {
      const sources = new Set(fullSources);
      sources.delete(source);
      const offline = await engine.getEntityWiki(key, { ...opts, sources });
      expect(offline.facts.some(f => f.source === source && !f.connected)).toBe(true);
      expect(offline.timeSeries.points).toHaveLength(0);
    }
  });

  it('indexes bilingual nature queries and navigates bounded reverse links without reloading', async () => {
    for (const [q, prefix] of Object.entries({
      树: 'tree:', tree: 'tree:', 公园: 'park:', park: 'park:', 路灯: 'lamp:', lamp: 'lamp:',
      银杏: 'tree:', 梧桐: 'tree:', 湖: 'lake:', lake: 'lake:',
    })) {
      const results = await engine.searchEntities(q);
      expect(results.some(i => i.entityKey.startsWith(prefix))).toBe(true);
      expect(results.length).toBeLessThanOrEqual(12);
    }
    expect((await engine.searchEntities('tree')).every(i => i.className === ':UrbanTree')).toBe(true);
    expect((await engine.searchEntities('树'))[0].entityKey).toBe('tree:1');
    expect((await engine.searchEntities('')).some(i => i.entityKey.startsWith('tree:'))).toBe(false);
    const opts = { simTime: at(0, 12), sources: fullSources, detail: false };
    const street = plantings.find(a => a.edgeId === 14)!;
    for (const [key, parent] of [['tree:1', 'park:lakeside'], ['tree:' + street.id, 'edge:14'], ['lamp:1', 'edge:1']]) {
      const child = await engine.getEntityWiki(key, opts);
      expect(child.outgoingLinks.some(l => l.targetKey === parent)).toBe(true);
      const wiki = await engine.getEntityWiki(parent, { ...opts, previousKey: key });
      expect(wiki.backlinks.some(l => l.targetKey === key)).toBe(true);
      expect(wiki.backlinks.filter(l => l.targetKey.startsWith('tree:')).length).toBeLessThanOrEqual(3);
    }
    for (const key of ['tree:1', 'park:lakeside', 'lake:lakeside', 'lamp:1', 'weather:WX01', 'station:2']) {
      const wiki = await engine.getEntityWiki(key, opts);
      const render = () => renderWikiDossierHtml(wiki, { simTime: opts.simTime, collapsed: false, canBack: false, canForward: false });
      setLang('en');
      expect(render()).not.toMatch(/[\u4e00-\u9fff]/);
      expect(render()).toContain(wiki.titleEn);
      setLang('zh');
      expect(render()).toContain(wiki.titleZh);
      expect(wiki.yamlFrontmatter).toContain(wiki.kindZh);
    }
  });
  afterAll(async () => {
    await engine.close();
  });

  it('introspects all 8 urban schemas plus ops and audit with valid startup SHACL', async () => {
    expect(engine.isReady()).toBe(true);
    expect(engine.getActiveVersion()).toBe('v1.0');
    expect(engine.getInitialShaclReport()?.conforms).toBe(true);

    const schemas = await engine.introspectAllSchemas();
    const schemaNames = schemas.map((s) => s.schema);
    for (const expected of [
      'gis',
      'traffic',
      'mobility',
      'iot',
      'weather',
      'commerce',
      'hr',
      'community',
      'ops',
      'audit',
    ]) {
      expect(schemaNames).toContain(expected);
    }
    const auditSchema = schemas.find((s) => s.schema === 'audit');
    expect(auditSchema?.tables.map((t) => t.name)).toContain('prov_operations');
  });

  it('runs all 11 v1.0 queries via parameterized PGlite SQL in zh/en and degrades on missing sources', async () => {
    const queries = engine.listQueries();
    expect(queries).toHaveLength(11);

    for (const lang of ['zh', 'en'] as const) {
      setLang(lang);
      for (const q of queries) {
        const res = await engine.runQuery(q.id, {
          t: q.suggest,
          sources: fullSources,
          detail: true,
        });
        expect(res.provenance.executionMode).toBe('browser-pglite-parameterized-sql');
        expect(res.provenance.executedSql.length).toBeGreaterThan(20);
        expect(res.status).not.toBe('unavailable');
      }
    }
    setLang('zh');

    // Time-window comparison: rush hour vs night on queues query
    const rushRes = await engine.runQuery('queues', {
      t: at(0, 8, 30),
      sources: fullSources,
      detail: true,
    });
    const nightRes = await engine.runQuery('queues', {
      t: at(0, 22, 0),
      sources: fullSources,
      detail: true,
    });
    expect(rushRes.summary).not.toBe(nightRes.summary);

    // Missing required source degrades cleanly with explicit missing notice
    const withoutTraffic = new Set<SourceId>(ALL_SOURCES.filter((s) => s !== 'traffic'));
    const degraded = await engine.runQuery('queues', {
      t: at(0, 8, 30),
      sources: withoutTraffic,
      detail: true,
    });
    expect(degraded.status).toBe('unavailable');
    expect(degraded.missing).toContain('traffic');
  }, 20_000);

  it('generates Entity Wiki dossiers with YAML, sparkline, and bidirectional [[WikiLinks]]', async () => {
    const rush = at(0, 18, 15);
    const hospitalWiki = await engine.getEntityWiki('building:10', {
      simTime: rush,
      sources: fullSources,
      detail: true,
    });
    expect(hospitalWiki.yamlFrontmatter).toContain('class: "city:Hospital"');
    expect(hospitalWiki.yamlFrontmatter).toContain('semanticVersion: "v1.0"');
    expect(hospitalWiki.timeSeries.points.length).toBeGreaterThan(4);

    // Bidirectional check: building:10 links to edge:14, and edge:14 links back to building:10
    expect(hospitalWiki.outgoingLinks.some((l) => l.targetKey === 'edge:14')).toBe(true);
    const roadWiki = await engine.getEntityWiki('edge:14', {
      simTime: rush,
      sources: fullSources,
      detail: true,
    });
    expect(
      roadWiki.outgoingLinks.some((l) => l.targetKey === 'building:10') ||
        roadWiki.backlinks.some((l) => l.targetKey === 'building:10'),
    ).toBe(true);

    const hits = await engine.searchEntities('医院');
    expect(hits.some((h) => h.entityKey === 'building:10')).toBe(true);
  });

  const clock = at(0, 8, 30);
  const read = (key: string, detail = true, simTime = clock) =>
    engine.getEntityWiki(key, { detail, simTime, sources: fullSources });
  type Dossier = Awaited<ReturnType<typeof read>>;
  const links = (wiki: Dossier) => [...wiki.outgoingLinks, ...wiki.backlinks].map(l => l.targetKey);
  const render = (wiki: Dossier) => renderWikiDossierHtml(wiki, {
    simTime: clock, collapsed: false, canBack: false, canForward: false,
  });

  it('connects the on-duty roster to access events, employees and the tower', async () => {
    const office = await read('building:16');
    const employer = await read('company:starlight');
    const lin = await read('person:P01');
    expect(office.facts.find(f => f.source === 'hr')?.links?.map(l => l.labelZh)).toEqual(['林晓']);
    expect(office.timeSeries.currentValue).toBe(1);
    expect(links(office)).toEqual(expect.arrayContaining(['company:starlight', 'person:P01']));
    expect(employer.className).toBe(':Company');
    expect(links(employer)).toEqual(expect.arrayContaining(['building:16', 'person:P01', 'person:P02']));
    expect(employer.ledgers[0].rows.map(e => e.link.targetKey)).toEqual(['person:P01']);
    expect(links(lin)).toEqual(expect.arrayContaining(['company:starlight', 'building:16', 'station:3']));
    expect(lin.ledgers[0].rows.some(e => e.kind === 'in')).toBe(true);
    expect(links(await read('building:10'))).toEqual(expect.arrayContaining(['person:P04', 'emergency:AMB-01']));
  });

  it('matches SQL rolling and cumulative footfall with individual records and reverse visitor links', async () => {
    for (const t of [at(0,6), clock, at(1,19,30)]) {
      const day = Math.floor(t / 86400);
      const { rows: [expected] } = await engine.getPgRuntime().query<{ total: number; recent: number }>(`
        SELECT count(*)::int total, count(*) FILTER(WHERE sim_time >= $1::float8 - 3600)::int recent
        FROM mobility.visits WHERE kind IN ('shop','event') AND shop_id=1 AND day_idx=$2 AND sim_time < $1 AND sim_time >= $3`,
        [t, day, at(day,6)]);
      for (const key of ['building:1','merchant:shiguang_cafe','sensor:S01']) {
        const wiki = await read(key, true, t);
        const records = wiki.ledgers[0].rows;
        expect(wiki.facts.find(f => f.source === 'iot')?.valueZh)
          .toBe(`近1h ${expected.recent} 人次 · 今日累计 ${expected.total} 人次`);
        expect(wiki.timeSeries.currentValue).toBe(expected.total);
        expect(new Set(records.map(r => r.id)).size).toBe(expected.total);
        expect(records.filter(r => r.time >= t - 3600)).toHaveLength(expected.recent);
        if (t === clock) {
          expect(links(wiki)).toContain('person:P06');
          const named = records.find(r => !r.link.labelZh.startsWith('访客'))!;
          const visitor = await read(named.link.targetKey);
          expect(links(visitor)).toEqual(expect.arrayContaining(['building:1', 'merchant:shiguang_cafe', 'sensor:S01']));
          expect(visitor.ledgers[0].rows.map(r => r.id)).toContain(named.id);
          expect(links(wiki)).toContain(named.link.targetKey);
        }
      }
    }
    expect(links(await read('person:P06'))).toContain('merchant:shiguang_cafe');
    expect(links(await read('sensor:S01'))).toEqual(expect.arrayContaining(['building:1', 'merchant:shiguang_cafe']));
  }, 20_000);

  it('ties each counter to its own venue and reconciles park, bus and station totals', async () => {
    const pg = engine.getPgRuntime();
    const t = at(0, 18);
    const { rows: counts } = await pg.query<{ sensor_id: string; n: number }>(
      'SELECT sensor_id, count(*)::int n FROM iot.footfall_events WHERE day_idx = 0 AND sim_time >= $1 AND sim_time < $2 GROUP BY sensor_id',
      [at(0, 6), t]);
    for (const shop of shops) {
      expect(counts.find(c => c.sensor_id === shop.sensor)?.n ?? 0).toBe(footfallCount(shop, at(0,6), t));
      const wiki = await read('sensor:' + shop.sensor, false, t);
      expect(wiki.className).toBe(':FootfallSensor');
      expect(links(wiki)).toEqual(expect.arrayContaining(['merchant:' + shop.slug, 'building:' + shop.buildingId]));
      expect(wiki.timeSeries.currentValue).toBe(footfallCount(shop, at(0,6), t));
    }
    const park = await read('park:lakeside', true, t);
    const active = park.facts.find(f => f.labelEn === 'In the park')!.links!;
    expect(park.timeSeries.currentValue).toBe(Math.round(active.length / parkHectares * 100) / 100);
    const station = await read('station:3', true, t);
    expect(station.ledgers[0].rows.length).toBeGreaterThan(0);
    expect(station.timeSeries.currentValue).toBe(station.ledgers[0].rows.length);
    for (const id of ['B1','B2','B3','B4']) {
      const bus = await read('vehicle:' + id, true, t);
      expect(bus.timeSeries.currentValue).toBe(busLoad(id, t));
      expect(bus.facts.find(f => f.labelEn === 'Passengers')?.links).toHaveLength(busLoad(id, t));
    }
  }, 15_000);

  it('keeps aggregate records anonymous while preserving business links', async () => {
    for (const key of ['building:16', 'company:starlight', 'building:1', 'merchant:shiguang_cafe',
      'sensor:S01', 'building:10', 'person:P01', 'vehicle:V0001', 'park:lakeside', 'station:3']) {
      const masked = await read(key, false);
      expect(masked.ledgers).toHaveLength(0);
      expect(links(masked).some(k => k.startsWith('person:'))).toBe(false);
      expect(render(masked)).not.toMatch(/林晓|陈雨|赵敏|王磊|person:P0/);
      expect(render(masked)).toContain('data-wiki-detail');
    }
    expect(links(await read('building:1', false))).toEqual(expect.arrayContaining(['merchant:shiguang_cafe','sensor:S01']));
    expect(await engine.searchEntities('林晓', false)).toEqual([]);
  });

  it('resolves both languages in place across sensors, attendance, transit and visit ledgers', async () => {
    for (const [q, key] of Object.entries({ Starlight: 'company:starlight', 星河科技: 'company:starlight',
      Shiguang: 'merchant:shiguang_cafe', 拾光咖啡: 'merchant:shiguang_cafe', S01: 'sensor:S01',
      林晓: 'person:P01', 赵敏: 'person:P06', E10: 'sensor:E10', WX01: 'weather:WX01' })) {
      expect((await engine.searchEntities(q)).map(r => r.entityKey)).toContain(key);
    }
    for (const key of ['building:1','building:16','company:starlight','merchant:shiguang_cafe','sensor:S01',
      'sensor:E10','person:P01','person:P06','vehicle:B1','station:3','park:lakeside','stop:7','tree:1','edge:14']) {
      const wiki = await read(key);
      for (const f of wiki.facts) {
        if (f.labelLink) expect(links(wiki)).toContain(f.labelLink.targetKey);
        for (const target of f.links ?? []) expect(links(wiki)).toContain(target.targetKey);
      }
      setLang('en');
      expect(render(wiki)).not.toMatch(/[一-鿿]/);
      setLang('zh');
      expect(render(wiki)).toContain(wiki.titleZh);
    }
  });

  it('commits Playbook #1 safe action atomically, updates DB/Wiki, and preserves valid PROV-O hash chain', async () => {
    const rush = at(0, 18, 15);
    const pg = engine.getPgRuntime();
    const beforeSignal = await pg.query<{ ns_green_sec: number }>(
      'SELECT ns_green_sec FROM traffic.signal_phases WHERE intersection_id = 7',
    );
    expect(beforeSignal.rows[0].ns_green_sec).toBeLessThan(36);

    const pb1 = await engine.runPlaybook('hospital_signal_opt', {
      simTime: rush,
      sources: fullSources,
      detail: true,
    });
    expect(pb1.proposal).not.toBeNull();
    expect(pb1.proposal?.conforms).toBe(true);
    expect(pb1.proposal?.status).toBe('pending');

    // Dry-run alone MUST NOT mutate traffic.signal_phases
    const midSignal = await pg.query<{ ns_green_sec: number }>(
      'SELECT ns_green_sec FROM traffic.signal_phases WHERE intersection_id = 7',
    );
    expect(midSignal.rows[0].ns_green_sec).toBe(beforeSignal.rows[0].ns_green_sec);

    const execRes = await engine.executeProposal(pb1.proposal!.proposalId, 'Test Operator');
    expect(execRes.committed).toBe(true);
    expect(execRes.rolledBack).toBe(false);
    expect(execRes.chainVerification.valid).toBe(true);

    const afterSignal = await pg.query<{ ns_green_sec: number }>(
      'SELECT ns_green_sec FROM traffic.signal_phases WHERE intersection_id = 7',
    );
    expect(afterSignal.rows[0].ns_green_sec).toBe(Number(pb1.proposal!.args.greenNsSec));
    expect(afterSignal.rows[0].ns_green_sec).toBeGreaterThan(beforeSignal.rows[0].ns_green_sec);

    const wikiAfter = await engine.getEntityWiki('node:7', {
      simTime: rush,
      sources: fullSources,
      detail: true,
    });
    expect(wikiAfter.timeSeries.currentValue).toBe(pb1.proposal!.afterState.queue);
    expect(wikiAfter.facts.find(f => f.source === 'traffic')?.valueEn).toContain(String(pb1.proposal!.afterState.queue));
    expect(wikiAfter.notes.some((n) => n.status === 'committed')).toBe(true);
    await engine.undoProposal(pb1.proposal!.proposalId);
    expect((await engine.getTimeSeries('node:7', rush)).currentValue).toBe(pb1.proposal!.beforeState.queue);
  });

  it('blocks closing sole hospital ambulance corridor edge:14, leaves business rows identical, and logs rejected PROV-O record', async () => {
    const rush = at(0, 18, 15);
    const pg = engine.getPgRuntime();

    const beforeRoad = await pg.query<{ status: string; is_hospital_lifeline: boolean }>(
      'SELECT status, is_hospital_lifeline FROM gis.roads WHERE id = 14',
    );
    expect(beforeRoad.rows[0].status).toBe('open');
    expect(beforeRoad.rows[0].is_hospital_lifeline).toBe(true);

    const pb4 = await engine.runPlaybook('guardrail_block_hospital', {
      simTime: rush,
      sources: fullSources,
      detail: true,
    });
    expect(pb4.proposal).not.toBeNull();
    expect(pb4.proposal?.conforms).toBe(false);
    expect(pb4.proposal?.shaclReport.blocked).toBe(true);

    const rejectedRes = await engine.executeProposal(pb4.proposal!.proposalId, 'Security Auditor');
    expect(rejectedRes.committed).toBe(false);
    expect(rejectedRes.rolledBack).toBe(true);
    expect(rejectedRes.status).toBe('rejected');
    expect(rejectedRes.chainVerification.valid).toBe(true);

    // Business row in gis.roads MUST remain untouched after rollback
    const afterRoad = await pg.query<{ status: string; is_hospital_lifeline: boolean }>(
      'SELECT status, is_hospital_lifeline FROM gis.roads WHERE id = 14',
    );
    expect(afterRoad.rows[0]).toEqual(beforeRoad.rows[0]);

    const { records, verification } = await engine.listAudit(20);
    expect(verification.valid).toBe(true);
    expect(records.some((r) => r.status === 'rejected' && r.actionType === 'close_road_corridor')).toBe(
      true,
    );
  });

  async function snapshotBusinessRows() {
    const tables = ['gis.roads', 'gis.intersections', 'traffic.signal_phases', 'ops.emergency_vehicles',
      'ops.drainage_pumps', 'ops.entity_observations_ts'];
    if (engine.getActiveVersion() === 'v1.1') tables.push('hydro_ext.flood_sensors', 'hydro_ext.flood_readings');
    return Promise.all(tables.map(async table =>
      (await engine.getPgRuntime().query(`SELECT md5(string_agg(r::text, ',' ORDER BY r::text)) AS hash FROM ${table} r`)).rows));
  }

  async function checkUndo(book: typeof CITY_PLAYBOOKS[number]) {
    const before = await snapshotBusinessRows();
    const { proposal, steps } = await engine.runPlaybook(book.id, {
      simTime: book.recommendedSimTime, sources: fullSources, detail: true,
    });
    const sensor = engine.getActiveVersion() === 'v1.1';
    const expected = {
      hospital_signal_opt: { zh: '排队已达 5.4 辆', en: '5.4-car queue' },
      emergency_bypass: { zh: '超出 5 分钟急救目标', en: 'exceeding the 5-min target' },
      stormwater_pump: sensor
        ? { zh: '水位计 FS-01 测得涵洞积水达 38 cm', en: 'flood sensor FS-01 at 38 cm' }
        : { zh: '医院西侧下穿涵洞积水升至 38 cm', en: 'raised underpass water to 38 cm' },
      guardrail_block_hospital: { zh: '唯一开放的救护车通道', en: 'only open ambulance route' },
    }[book.id];
    for (const lang of ['zh', 'en'] as const) {
      const preview = renderAgentResult(proposal!, null, steps, lang, book.id);
      const context = preview.match(/<\/h4>\s*<p class="agent-context"[^>]*>([^<]+)<\/p>\s*<ol class="agent-stages"/)?.[1];
      expect(context).toContain(expected[lang]);
      if (lang === 'en') expect(context).not.toMatch(/[一-鿿]/);
      if (!sensor) expect(context).not.toContain('FS-01');
    }
    const id = proposal!.proposalId;
    const execution = await engine.executeProposal(id);
    const receipt = renderAgentResult(proposal!, execution, steps, 'zh', book.id);
    if (book.isNegativeGuardrailDemo) {
      expect(receipt).not.toContain('data-result-undo');
      expect(await snapshotBusinessRows()).toEqual(before);
      await expect(engine.undoProposal(id)).rejects.toThrow();
      return;
    }
    expect(receipt).toContain('data-result-undo');
    expect(await snapshotBusinessRows()).not.toEqual(before);
    if (engine.getActiveVersion() === 'v1.1') {
      expect(proposal!.targetEntity).toBe('flood_sensor:FS-01');
      expect(receipt).toContain('FS-01');
      expect((await engine.getOperationalOverlay()).floodSensors.find(s => s.id === 'FS-01')?.latestDepthCm).toBe(12);
    }
    const undo = await engine.undoProposal(id);
    expect(await snapshotBusinessRows()).toEqual(before);
    expect(undo.auditRecord.status).toBe('rolled_back');
    expect(undo.auditRecord.afterState).toEqual(execution.auditRecord.beforeState);
    expect(undo.chainVerification.valid).toBe(true);
    expect(undo.stateRevision).toBe(execution.stateRevision + 1);
    expect(renderAgentResult(proposal!, undo, steps, 'zh')).toContain('已撤回');
    expect(renderAgentResult(proposal!, undo, steps, 'en')).not.toMatch(/[一-鿿]|data-result-undo/);
    await expect(engine.undoProposal(id)).rejects.toThrow();
  }

  it('restores every row from each receipt once and never undoes a rejection', async () => {
    for (const book of CITY_PLAYBOOKS) await checkUndo(book);
  }, 20_000);

  it('runs each playbook in sequence with fresh revisions, localized receipts and a verified rollback', async () => {
    let rev = engine.getStateRevision();
    let count = (await engine.listAudit()).verification.length;
    for (const book of CITY_PLAYBOOKS) {
      const options = { simTime: book.recommendedSimTime, sources: fullSources, detail: true };
      const first = await engine.runPlaybook(book.id, options);
      await engine.cancelProposal(first.proposal!.proposalId);
      await expect(engine.executeProposal(first.proposal!.proposalId)).rejects.toThrow(/cancelled/);
      const { proposal, steps } = await engine.runPlaybook(book.id, options);
      expect(proposal?.stateRevision).toBe(rev);
      expect(proposal?.proposalId).not.toBe(first.proposal!.proposalId);
      expect(steps.map(step => step.kind)).toEqual(expect.arrayContaining(['read', 'function', 'action']));
      const blocked = !!book.isNegativeGuardrailDemo;
      const preview = renderAgentResult(proposal!, null, steps, 'zh', book.id);
      const plain = preview.split('<details')[0];
      expect(plain).toContain('SHACL 校验');
      expect(plain).toContain('状态读取');
      expect(plain).toContain('影响推演');
      expect(plain).toContain('待确认');
      expect(plain).not.toMatch(/PROV-O|PGlite|read_entity_wiki/);
      expect(plain).toContain(book.titleZh);
      expect(plain).toContain({ hospital_signal_opt: '↓57%', emergency_bypass: '↓49%',
        stormwater_pump: '↓68%', guardrail_block_hospital: '无变更' }[book.id]);
      for (const lang of ['zh', 'en'] as const) {
        for (const stage of [1, 2, 3, 4]) {
          const html = renderStages(lang, stage, proposal!);
          expect(html.match(/class="complete"/g)?.length ?? 0).toBe(stage === 4 ? 4 : stage - 1);
          if (lang === 'en') expect(html).not.toMatch(/[一-鿿]/);
        }
      }
      expect(preview).toContain(blocked ? '>记录拦截</button>' : '>执行</button>');
      expect(renderAgentResult(proposal!, null, steps, 'en')).not.toMatch(/[\u4e00-\u9fff]/);
      const result = await engine.executeProposal(proposal!.proposalId);
      expect(result.rolledBack).toBe(blocked);
      expect(renderAgentResult(proposal!, result, steps, 'en')).toContain(result.auditRecord.entryHash);
      expect(result.committed).toBe(!blocked);
      expect(result.auditRecord.status).toBe(blocked ? 'rejected' : 'committed');
      if (blocked) expect(result.auditRecord.beforeState).toEqual(result.auditRecord.afterState);
      else rev++;
      expect(result.stateRevision).toBe(rev);
      expect(result.chainVerification).toMatchObject({ valid: true, length: ++count });
      const en = renderAgentResult(proposal!, result, steps, 'en');
      expect(en).not.toMatch(/[\u4e00-\u9fff]/);
      expect(en).toContain(blocked ? 'HospitalLifelineAccessShape' : '>Wiki</button>');
      expect(renderAgentResult(proposal!, result, steps, 'zh')).toContain(blocked ? '无变更' : '已应用');
      const wiki = await engine.getEntityWiki(proposal!.targetEntity, options);
      expect(wiki.notes.some(n => n.auditId === result.auditRecord.id)).toBe(true);
    }
    const overlay = await engine.getOperationalOverlay(null);
    expect(overlay.activeCorridorRoads).toEqual(expect.arrayContaining([2, 14]));
    expect(overlay.drainagePumps.find(p => p.id === 'PUMP-01')?.status).toBe('active');
    expect(overlay.openAmbulanceRoutes).toBe(1);
  });

  it('handles v1.0 -> v1.1 failure rollback, atomic commit, idempotent repeat, and safe v1.1 -> v1.0 switch back', async () => {
    const storm = at(4, 15, 0);
    const pg = engine.getPgRuntime();

    // 1. Simulated failure rolls back completely and never creates hydro_ext
    const failRes = await engine.evolveToV11(storm, { simulateFailure: true });
    expect(failRes.rolledBack).toBe(true);
    expect(failRes.activeVersion).toBe('v1.0');
    expect(engine.getActiveVersion()).toBe('v1.0');
    const missingHydro = await pg.introspectSchema('hydro_ext');
    expect(missingHydro.tables).toHaveLength(0);

    // 2. Real evolution v1.0 -> v1.1 succeeds atomically
    const okRes = await engine.evolveToV11(storm);
    expect(okRes.rolledBack).toBe(false);
    expect(okRes.activeVersion).toBe('v1.1');
    expect(okRes.shaclSelfTest?.passed).toBe(true);
    expect(okRes.chainVerification.valid).toBe(true);
    expect(engine.getActiveVersion()).toBe('v1.1');

    // v1.1 capabilities are now live: 12 queries, FS-01 Wiki, new Action
    expect(engine.listQueries()).toHaveLength(12);
    const sensorWiki = await engine.getEntityWiki('flood_sensor:FS-01', {
      simTime: storm,
      sources: fullSources,
      detail: true,
    });
    expect(sensorWiki.semanticVersion).toBe('v1.1');
    expect(sensorWiki.yamlFrontmatter).toContain('city:FloodSensor');
    expect(sensorWiki.quickTools.some((t) => t.toolId === 'dispatch_flood_sensor_pump')).toBe(true);

    await checkUndo(CITY_PLAYBOOKS[2]);

    // 3. Idempotent re-enable keeps exactly 4 sensors
    const repeatRes = await engine.evolveToV11(storm);
    expect(repeatRes.rolledBack).toBe(false);
    const sensorCountRes = await pg.query<{ cnt: number }>(
      'SELECT COUNT(*)::INTEGER AS cnt FROM hydro_ext.flood_sensors',
    );
    expect(sensorCountRes.rows[0].cnt).toBe(4);

    // 4. Switch back to v1.0 hides v1.1 views/tools while preserving hydro_ext data & audit history
    const backRes = await engine.switchVersion('v1.0', storm);
    expect(backRes.activeVersion).toBe('v1.0');
    expect(backRes.chainVerification.valid).toBe(true);
    expect(engine.listQueries()).toHaveLength(11);
    expect(engine.listTools().some((t) => t.minVersion === 'v1.1')).toBe(false);

    const preservedSensors = await pg.query<{ cnt: number }>(
      'SELECT COUNT(*)::INTEGER AS cnt FROM hydro_ext.flood_sensors',
    );
    expect(preservedSensors.rows[0].cnt).toBe(4);
    const { records, verification } = await engine.listAudit(30);
    expect(verification.valid).toBe(true);
    expect(records.some((r) => r.actionType === 'evolve_ontology_v1_1')).toBe(true);
    expect(records.some((r) => r.actionType === 'switch_semantic_version')).toBe(true);
  }, 20_000);
});
