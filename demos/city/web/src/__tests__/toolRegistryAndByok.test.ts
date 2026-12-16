/**
 * Tool Registry, Proposal Replay/Stale-Revision Gate, and BYOK Security Suite for `demos/city`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { escapeHtml } from 'vkg-3d-layers';
import {
  BYOK_CONFIG_STORAGE_KEY,
  clearByokApiKey,
  getByokApiKey,
  loadByokConfig,
  MAX_BYOK_ROUNDS,
  runByokAgentTurn,
  saveByokConfig,
  setByokApiKey,
  validateByokBaseUrl,
} from '../engine/byokClient';
import { resolveWikiCitations } from '../engine/cityWiki';
import { cityPrompt, liveContext, toolMessage } from '../engine/modelContext';
import { createCityEngine, type CityEngine } from '../engine/cityEngine';
import { renderWikiDossierHtml } from '../city/wikiView';
import { answerData, CopilotSession } from '../city/copilotSession';
import { renderCityPage } from '../appTemplate';
import { runBuiltin, prompts } from '../engine/builtinAssistant';
import { formatByokError } from '../i18n/domain';
import type { SceneCommand } from '../engine/exploration';
import { invokeCityTool, type ToolInvocationResult, toOpenAiTools } from '../engine/toolRegistry';
import { setLang } from '../i18n/runtime';
import { ALL_SOURCES, type SourceId } from '../lib/city/sources';
import { peopleInside, personAt, itinerary } from '../lib/city/mobility';
import { CITY_SEMANTIC_BUNDLES } from '../engine/semanticBundles';
import { at } from '../lib/city/time';

function installMemoryStorage(): { local: Map<string, string>; session: Map<string, string> } {
  const local = new Map<string, string>();
  const session = new Map<string, string>();
  const makeStore = (map: Map<string, string>) => ({
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: makeStore(local),
    configurable: true,
  });
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: makeStore(session),
    configurable: true,
  });
  return { local, session };
}

describe('Unified Ontology Tool Registry & BYOK security gates', () => {
  let engine: CityEngine;
  const fullSources = new Set<SourceId>(ALL_SOURCES);

  beforeAll(async () => {
    setLang('en');
    engine = createCityEngine();
    await engine.init();
  }, 30_000);

  afterAll(async () => {
    await engine.close();
  });

  beforeEach(() => {
    clearByokApiKey();
    vi.restoreAllMocks();
  });

  it('exports flat, closed schemas with typed arrays and versioned tools', () => {
    for (const v of ['v1.0', 'v1.1'] as const) {
      const wire = toOpenAiTools(v);
      expect(wire).toHaveLength(14);
      expect(CITY_SEMANTIC_BUNDLES[v].allowedToolIds.length).toBeGreaterThan(wire.length);
      expect(wire.map((t) => t.function.name)).toEqual(
        expect.arrayContaining(['get_building_occupancy', 'locate_person', 'trace_person_day', 'locate_on_map']),
      );
      for (const { function: fn } of wire) {
        expect(fn.name).toMatch(/^[\w-]{1,64}$/);
        const schema = fn.parameters;
        expect(schema).toMatchObject({ type: 'object', additionalProperties: false });
        for (const k of schema.required) expect(Object.hasOwn(schema.properties, k)).toBe(true);
        for (const field of Object.values(schema.properties) as {
          type: string;
          items?: { type: string };
          enum?: string[];
        }[]) {
          expect(['string', 'number', 'integer', 'array', 'boolean']).toContain(field.type);
          if (field.type === 'array') expect(['string', 'integer']).toContain(field.items?.type);
          if (field.enum) {
            expect(new Set(field.enum).size).toBe(field.enum.length);
            expect(field.enum.every((v) => typeof v === 'string' && !!v.trim())).toBe(true);
          }
        }
      }
    }
  });

  it('hydrates the current and explicitly requested days and agrees with Friday visits, Wiki and simulation', async () => {
    const opts = { simTime: at(4, 14, 56), sources: fullSources, detail: true };
    const ctx = engine.createToolContext(opts);
    const sql = await invokeCityTool(
      'query_city_sql',
      { sql: 'SELECT count(*) AS n FROM mobility.visits WHERE day_idx=3' },
      ctx,
    );
    expect(Number((sql.data.rows as { n: number }[])[0].n)).toBeGreaterThan(0);
    expect((await ctx.pg.query('SELECT 1 FROM mobility.visits WHERE day_idx=4 LIMIT 1')).rows).toHaveLength(
      1,
    );
    const commands: SceneCommand[] = [];
    ctx.scene = (c) => commands.push(c);
    for (const q of [
      '哪个建筑现在人最多',
      '现在哪栋楼人最多',
      'Which building has the most people right now?',
    ]) {
      const ranking = (await runBuiltin(q, ctx)) as ToolInvocationResult;
      expect(ranking.toolId).toBe('get_building_occupancy');
      const top = (
        ranking.data.ranking as { building_id: number; occupancy: number; entity_id: string }[]
      )[0];
      expect(top.occupancy).toBeGreaterThan(0);
      expect(peopleInside(top.building_id, opts.simTime)).toHaveLength(top.occupancy);
      expect(commands.at(-1)).toMatchObject({
        type: 'map',
        focus: { items: expect.arrayContaining([expect.objectContaining({ key: top.entity_id })]) },
      });
      const wiki = await engine.getEntityWiki(top.entity_id, opts);
      expect(wiki.facts.find((f) => f.labelEn === 'Inside now')?.valueEn).toBe(String(top.occupancy));
    }
    for (const q of ['现在在公司的有那些人', '现在在公司的有哪些人', 'Who is at work right now?']) {
      const roster = (await runBuiltin(q, ctx)) as ToolInvocationResult;
      expect(roster.toolId).toBe('get_building_occupancy');
      expect(roster.rows?.find((r) => r.key === 'person:R004')?.value).toMatch(/^\d\d:\d\d$/);
      expect(roster.rows?.find((r) => r.key === 'company:starlight')?.group?.key).toBe('building:16');
      expect(roster.rows?.every((r) => !!r.key && !/[一-鿿]/.test(r.en))).toBe(true);
    }
    for (const [q, id] of [
      ['林晓现在在哪', 'P01'],
      ['吴航现在在哪里', 'R004'],
      ['Where is Lin Xiao right now?', 'P01'],
    ]) {
      const where = (await runBuiltin(q, ctx)) as ToolInvocationResult;
      expect(where.data).toMatchObject({ person: 'person:' + id, building: 'building:16', mode: 'work' });
      const trace = await invokeCityTool('trace_person_day', { person_query: id }, ctx);
      expect(where.data.position).toMatchObject({
        x: (trace.data.position as { x: number }).x,
        y: (trace.data.position as { y: number }).y,
      });
      expect(where.summaryEn).not.toMatch(/[一-鿿]/);
      const leg = itinerary(id, 4).find((l) => l.mode === (id === 'P01' ? 'walk' : 'drive'))!;
      const simTime = (leg.start + leg.end) / 2;
      const moving = await invokeCityTool('locate_person', { person: id, simTime }, ctx);
      const state = personAt(id, simTime)!;
      expect(moving.data).toMatchObject({
        mode: leg.mode,
        position: { x: state.x, y: state.y },
        destination: 'building:16',
      });
      if (leg.vehicle) expect(moving.data.vehicle).toBe('vehicle:' + leg.vehicle);
      ctx.simTime = opts.simTime;
    }
    ctx.detail = false;
    await expect(invokeCityTool('locate_person', { person: 'P01' }, ctx)).rejects.toThrow(/Privacy/);
    for (const scope of ['all', 'workplaces'])
      expect(JSON.stringify(await invokeCityTool('get_building_occupancy', { scope }, ctx))).not.toContain(
        'person:',
      );
  }, 30000);

  it('plots all 39 Starlight employees together in one invocation, including a follow-up', async () => {
    const ctx = engine.createToolContext({ simTime: at(0, 8, 30), sources: fullSources, detail: true });
    const commands: SceneCommand[] = [];
    ctx.scene = (c) => commands.push(c);
    const calls = vi.fn();
    ctx.onResult = calls;
    for (const q of [
      '标出星河科技所有人的行程',
      'plot everyone in Starlight Tech',
      '能不能标出这个公司所有人的行程',
    ]) {
      calls.mockClear();
      const all = (await runBuiltin(q, ctx, 'company:starlight')) as ToolInvocationResult;
      expect(calls).toHaveBeenCalledTimes(1);
      expect(all.toolId).toBe('trace_company_people_days');
      expect(all.rows).toHaveLength(39);
      expect(new Set(all.rows?.map((r) => r.color)).size).toBe(39);
      expect(all.summaryEn).not.toMatch(/[一-鿿]/);
      expect(commands.at(-1)).toMatchObject({
        type: 'map',
        focus: { people: expect.arrayContaining([expect.objectContaining({ key: 'person:R004' })]) },
      });
    }
    ctx.detail = false;
    await expect(runBuiltin('plot everyone in Starlight Tech', ctx)).rejects.toThrow(/Privacy/);
  });

  it('keeps ten parallel replies and reasoning paired, then recovers from a sanitized 400 with clean history', async () => {
    installMemoryStorage();
    const ctx = engine.createToolContext({ simTime: at(0, 8, 30), sources: fullSources, detail: true });
    const session = new CopilotSession();
    const config = { baseUrl: 'https://example.org/v1', model: 'mock' };
    session.configure(config, 'exact-credential');
    for (let i = 0; i < 10; i++) session.start('q' + i, undefined, 'en').turn.reply =
      i < 4 ? 'long reply '.repeat(3000) : 'a' + i;
    const calls = Array.from({ length: 10 }, (_, i) => ({
      id: 'id-' + i,
      type: 'function',
      function: {
        name: i === 9 ? 'unknown' : 'query_city_sql',
        arguments: '{"sql":"SELECT id FROM gis.buildings"}',
      },
    }));
    const requests: { messages: { role: string; content: string; tool_call_id?: string }[] }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init) => {
        requests.push(JSON.parse(init.body));
        if (requests.length === 1)
          return Response.json({
            choices: [{ message: { content: null, reasoning_content: 'think', tool_calls: calls } }],
          });
        if (requests.length === 2)
          return Response.json(
            {
              error: {
                message:
                  'reasoning_content required. exact-credential sk-secret-987 token=secret-value Bearer private ' +
                  'x '.repeat(100),
              },
            },
            { status: 400 },
          );
        return Response.json({ choices: [{ message: { content: 'OK', tool_calls: [] } }] });
      }),
    );
    const first = session.start('failed', undefined, 'en');
    const error = await first.run(ctx);
    if (!('ok' in error)) throw Error();
    const messages = requests[1].messages;
    expect(messages.at(-11)).toMatchObject({
      role: 'assistant',
      reasoning_content: 'think',
      tool_calls: calls,
    });
    expect(messages.slice(-10).map((m) => m.tool_call_id)).toEqual(calls.map((c) => c.id));
    expect(
      messages.slice(-10).every((m) => m.role === 'tool' && m.content.length > 0 && m.content.length <= 2400),
    ).toBe(true);
    first.turn.error = error.errorMessage;
    expect(error.errorMessage).not.toMatch(/credential|secret|private/);
    expect(error.errorMessage!.length).toBeLessThanOrEqual(169);
    expect(formatByokError(error.errorMessage!, 'zh')).toContain('HTTP 400（reasoning_content required');
    expect(session.statusFor(first.turn)).toMatchObject({ connection: null, failure: error.errorMessage });
    const next = session.start('retry', undefined, 'en');
    expect(await next.run(ctx)).toMatchObject({ ok: true, replyText: 'OK' });
    expect(session.statusFor(next.turn)).toEqual({ connection: 'connected', failure: '' });
    expect(requests[2].messages.slice(1).map((m) => m.content)).toEqual([
      ...Array.from({ length: 6 }, (_, i) => ['q' + (i + 4), 'a' + (i + 4)]).flat(),
      expect.stringMatching(/^retry\n/),
    ]);
    expect(JSON.stringify(requests[2].messages.slice(1))).not.toMatch(/tool|think|failed/);
    vi.unstubAllGlobals();
  });

  it('keeps exploratory schema and SQL in evidence while exposing a linked workplace list', async () => {
    const session = new CopilotSession();
    const ctx = engine.createToolContext({ simTime: at(4, 14, 56), sources: fullSources, detail: true });
    session.configure({ baseUrl: 'https://example.org/v1', model: 'mock' }, 'fake');
    const { turn, run } = session.start('Who is at work right now?', undefined, 'en');
    ctx.onResult = (r) => turn.results.push(r);
    const calls = ['describe_city_ontology_and_schema', 'query_city_sql', 'get_building_occupancy'].map(
      (name, i) => ({
        id: String(i),
        function: {
          name,
          arguments: JSON.stringify(
            [{}, { sql: 'SELECT id FROM gis.buildings' }, { scope: 'workplaces' }][i],
          ),
        },
      }),
    );
    const reply = '[[person:P01]] is at [[company:starlight]] in Central Tower.';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init) =>
        Response.json({
          choices: [
            {
              message:
                JSON.parse(init.body).messages.at(-1).role === 'user'
                  ? { tool_calls: calls }
                  : { content: reply },
            },
          ],
        }),
      ),
    );
    expect(await run(ctx)).toMatchObject({ ok: true, replyText: reply });
    expect(turn.results).toHaveLength(3);
    turn.reply=reply;
    const { visible, rows } = answerData(turn);
    expect(rows).toBeUndefined();
    expect(visible).toBeUndefined();
    expect(answerData({ ...turn, results: turn.results.slice(0, 2) }).visible).toBeUndefined();
    expect(answerData({ ...turn, question: 'SELECT id FROM gis.buildings' }).rows).toHaveLength(6);
    const refs = await resolveWikiCitations(
      ctx.pg,
      ctx.activeVersion,
      true,
      ['person:P01', 'company:starlight'],
      reply,
    );
    expect(refs.get('central tower')?.key).toBe('building:16');
    vi.unstubAllGlobals();
  });

  it.each([1, 2])(
    'uses a final tools-disabled synthesis for a cap or empty reply (%i rounds)',
    async (maxRounds) => {
      const ctx = engine.createToolContext({ simTime: at(4, 14, 56), sources: fullSources, detail: true });
      const fetch = vi.fn(async (_url, init) => {
        const body = JSON.parse(init.body);
        const message = !body.tools
          ? { content: 'See [[building:15]].' }
          : body.messages.at(-1).role === 'tool'
            ? { content: '' }
            : {
                tool_calls: [
                  { id: 'schema', function: { name: 'describe_city_ontology_and_schema', arguments: '{}' } },
                ],
              };
        return Response.json({ choices: [{ message }] });
      });
      vi.stubGlobal('fetch', fetch);
      const res = await runByokAgentTurn({
        prompt: 'Which building?',
        config: { baseUrl: 'https://example.org/v1', model: 'mock' },
        apiKey: 'fake',
        ctx,
        maxRounds,
      });
      expect(res.replyText).toBe('See [[building:15]].');
      expect(fetch).toHaveBeenCalledTimes(maxRounds + 1);
      const last = JSON.parse(fetch.mock.calls.at(-1)![1].body);
      expect(last.tools).toBeUndefined();
      expect(last.messages[0].content).toBe(cityPrompt());
      expect(last.messages.at(-1).content).toContain('Answer the original question');
      vi.unstubAllGlobals();
    },
  );

  it('rejects unknown tools, unknown/invalid arguments, and version-gated v1.1 tools while on v1.0', async () => {
    const rush = at(0, 18, 15);
    const v10Tools = toOpenAiTools('v1.0');
    const toolNames = v10Tools.map((t) => t.function.name);

    // Commit tool MUST never be exposed to model tool schema
    expect(toolNames).not.toContain('executeProposal');
    expect(toolNames).toContain('propose_signal_timing');
    expect(toolNames).toContain('query_sql');
    expect(toolNames).not.toContain('evaluateFloodSensorGrid');
    expect(toolNames).not.toContain('dispatch_flood_sensor_pump');

    await expect(
      engine.invokeTool('non_existent_tool', {}, { simTime: rush, sources: fullSources, detail: true }),
    ).rejects.toThrow(/Unknown ontology tool/i);

    await expect(
      engine.invokeTool(
        'computeCongestionCascade',
        { intersectionId: 7, unexpectedInjectedField: 'drop tables' },
        { simTime: rush, sources: fullSources, detail: true },
      ),
    ).rejects.toThrow(/unexpected parameter/i);

    await expect(
      engine.invokeTool(
        'adjust_signal_timing',
        { intersectionId: 7, greenNsSec: 999, greenEwSec: 25 },
        { simTime: rush, sources: fullSources, detail: true },
      ),
    ).rejects.toThrow(/greenNsSec/i);

    await expect(
      engine.invokeTool(
        'evaluateFloodSensorGrid',
        {},
        { simTime: rush, sources: fullSources, detail: true },
      ),
    ).rejects.toThrow(/requires semantic version v1\.1/i);
  });

  it('limits single-statement SQL in read-only transactions and hides personal tables in aggregate mode', async () => {
    const opts = { simTime: at(0,8,30), sources:fullSources, detail:true };
    const sql = (sql: string, detail = true) => engine.invokeTool('query_city_sql',{sql},{...opts,detail});
    const cte = await sql('WITH towers AS (SELECT id FROM gis.buildings) SELECT * FROM towers;');
    expect((cte.data.rows as unknown[]).length).toBe(50);
    expect((await sql('SELECT count(*) AS n FROM iot.footfall_events')).data.rows).toHaveLength(1);
    expect((await sql("SELECT 'DELETE' AS text")).data.rows).toEqual([{text:'DELETE'}]);
    for (const statement of ['DROP TABLE gis.buildings','UPDATE gis.buildings SET floors = 1',
      'INSERT INTO gis.buildings DEFAULT VALUES','DELETE FROM gis.buildings','SELECT 1; SELECT 2',
      'WITH test AS (DELETE FROM gis.buildings RETURNING id) SELECT * FROM test',
      'SELECT * INTO test FROM gis.buildings',"SELECT set_config('work_mem','100MB',false)", 'SELECT pg_sleep(1)']) {
      await expect(sql(statement)).rejects.toThrow();
    }
    await expect(sql('SELECT * FROM community.people',false)).rejects.toThrow();
    expect((await sql('SELECT id FROM gis.roads',false)).data.rows).toBeTruthy();
    expect((await engine.getPgRuntime().query('SHOW transaction_read_only')).rows[0]).toMatchObject({transaction_read_only:'off'});
  });

  it('routes bilingual starter questions to real tools, draws a full route and preserves human approval', async () => {
    const ctx = engine.createToolContext({simTime:at(0,8,30), sources:fullSources, detail:true});
    const commands: SceneCommand[] = [];
    ctx.scene = c => commands.push(c);
    const call = (id:string,args:Record<string,unknown>={}) => invokeCityTool(id,args,ctx);
    const schema = await call('describe_city_ontology_and_schema');
    expect((await call('read_entity_wiki',{entity_id:'building:10'})).data.className).toBe(':Hospital');
    const rejected = await call('propose_close_road_corridor',{roadId:14});
    expect(rejected.proposal?.conforms).toBe(false);
    expect(schema.data.classes).toContain(':FootfallSensor');
    const traffic = await call('get_traffic_overview',{sim_time:'18:15'});
    expect(traffic.chips![0].key).toMatch(/^node:/);
    expect(traffic.data.open).toBe(true);
    expect(traffic.sql).toContain('gis.intersections');
    expect((await call('search_city_entities',{query:'Lin Xiao',kind:'person'})).chips?.[0].key).toBe('person:P01');
    const trace = await call('trace_person_day',{person_query:'林晓'});
    expect(trace.data.badges).toHaveLength(2);
    expect(trace.chips?.some(c => c.key === 'company:starlight')).toBe(true);
    expect(commands.at(-1)).toMatchObject({type:'map',focus:{person:'P01'}});
    const visits = await call('query_venue_footfall_or_attendance',{venue_query:'拾光咖啡',sim_time:'08:30'});
    expect(visits.data.records).toHaveLength(61);
    expect((await call('query_venue_footfall_or_attendance',{venue_query:'星河科技'})).chips?.some(c=>c.key==='person:P01')).toBe(true);
    await call('set_simulation_time',{time_str:'17:00',day_index:1});
    expect(ctx.simTime).toBe(at(1,17));
    expect((await call('query_city_environment')).data.pumps).toMatchObject([{water_cm:38},{},{}]);
    await call('focus_3d_entity',{entity_id:'building:10',open_wiki:true});
    expect(commands.at(-1)).toEqual({type:'focus',key:'building:10',wiki:true});
    await expect(call('focus_3d_entity',{entity_id:'building:99999'})).rejects.toThrow();
    await call('highlight_3d_entities',{entity_ids:['edge:14','sensor:S01']});
    await call('set_view_mode',{theme:'dark',view:'layers'});
    await call('run_vkg_query',{query_id:'queues'});
    expect(commands.at(-1)).toEqual({type:'query',id:'queues'});
    ctx.detail = false;
    await expect(call('trace_person_day',{person_query:'林晓'})).rejects.toThrow();
    expect(JSON.stringify(await call('query_venue_footfall_or_attendance',{venue_query:'星河科技'}))).not.toContain('person:');
    ctx.detail = true;
    const rev = engine.getStateRevision();
    const outputs: ToolInvocationResult[] = [];
    ctx.onResult = r => outputs.push(r);
    const starterTools = ['get_traffic_overview', 'trace_person_day', 'query_venue_footfall_or_attendance',
      'query_city_environment', 'adjust_signal_timing', 'run_root_cause_analysis', 'run_root_cause_analysis', 'run_root_cause_analysis', 'query_city_sql'];
    for (const [index, pair] of prompts.entries()) for (const q of pair) {
      await runBuiltin(q, ctx);
      expect(outputs.at(-1)?.toolId).toBe(starterTools[index]);
    }
    await runBuiltin('林晓的一天',ctx);
    expect(outputs.at(-1)?.toolId).toBe('trace_person_day');
    for (const q of ['交通拥堵情况','周二 17:00','救护车绕行','暴雨排涝','封闭医院唯一通道']) await runBuiltin(q,ctx);
    expect(outputs.filter(r=>r.proposal)).toHaveLength(5);
    expect(outputs.at(-1)?.proposal?.conforms).toBe(false);
    expect(engine.getStateRevision()).toBe(rev);
  },30_000);

  it('keeps the provider in memory while browsing examples, switching modes and clearing turns', async () => {
    const storage = installMemoryStorage();
    const session = new CopilotSession();
    const ctx = engine.createToolContext({ simTime: at(0, 8, 30), sources: fullSources, detail: true });
    const config = { baseUrl: 'https://example.org/v1', model: 'mock-city' };
    const key = 'ephemeral-test-key';
    const requests: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        expect(url).toBe(config.baseUrl + '/chat/completions');
        expect(init.headers.Authorization).toBe('Bearer ' + key);
        const { model, messages } = JSON.parse(init.body);
        expect(model).toBe(config.model);
        requests.push(messages.at(-1).content.split('\n')[0]);
        return Response.json({ choices: [{ message: { content: 'From external model' } }] });
      }),
    );
    try {
      expect(session.select('external')).toBe(false);
      session.configure(config, key, true);
      expect(session.mode).toBe('external');
      const first = session.start('First question', undefined, 'en');
      const response = await first.run(ctx);
      expect(response).toMatchObject({ ok: true, replyText: 'From external model' });
      if ('replyText' in response) first.turn.reply = response.replyText;
      session.examplesOpen = true;
      expect(session.turns).toEqual([first.turn]);
      session.select('builtin');
      const example = session.start('', 5, 'zh');
      expect(session.examplesOpen).toBe(false);
      expect(session.turns[0]).toBe(first.turn);
      expect(await example.run(ctx)).toMatchObject({ toolId: 'run_root_cause_analysis' });
      const sql = session.start('', prompts.length - 1, 'en');
      const result = await sql.run(ctx);
      expect(result).toMatchObject({ toolId: 'query_city_sql' });
      if ('data' in result) {
        expect(result.data.columns).toEqual(['id', 'name', 'status']);
        expect(result.data.rows).toHaveLength(3);
      }
      expect(requests).toEqual(['First question']);
      expect(session.keyFor('https://other.example.org/v1')).toBe('');
      expect(session.keyFor(config.baseUrl)).toBe(key);
      session.clearChat();
      expect(session.turns).toHaveLength(0);
      expect(session.mode).toBe('builtin');
      expect(session.config).toEqual(config);
      expect(session.keyFor(config.baseUrl)).toBe(key);
      expect(session.select('external')).toBe(true);
      const next = session.start('', 0, 'en');
      expect(await next.run(ctx)).toMatchObject({ ok: true });
      expect(requests).toEqual(['First question', prompts[0][1]]);
      expect(JSON.stringify(session.turns)).not.toContain(key);
      expect([...storage.local.entries()]).toEqual([[BYOK_CONFIG_STORAGE_KEY, JSON.stringify(config)]]);
      expect(storage.session.size).toBe(0);
      session.clearChat();
      expect(session.mode).toBe('external');
      expect(session.keyFor(config.baseUrl)).toBe(key);
      session.dispose();
      const fresh = new CopilotSession();
      expect(fresh.config).toEqual(config);
      expect(fresh.configured).toBe(false);
      fresh.configure(config, key);
      fresh.forget();
      expect(storage.local.size).toBe(0);
      expect(fresh.configured).toBe(false);
      expect(fresh.mode).toBe('builtin');
    } finally {
      session.dispose();
      vi.unstubAllGlobals();
    }
  }, 20000);

  it('renders bilingual mode, example and removal controls and routes the Monday trace', async () => {
    for (const lang of ['zh', 'en'] as const) {
      setLang(lang);
      const html = renderCityPage(lang).split('<aside class="copilot"')[1].split('</aside>')[0];
      expect(html).toContain(lang === 'en' ? 'Clear chat' : '清空对话');
      expect(html).toContain(lang === 'en' ? 'External API' : '外接模型');
      expect(html).toContain(lang === 'en' ? 'Built-in' : '内置示例');
      expect(html).toContain(lang === 'en' ? 'Examples' : '示例问题');
      expect(html).toContain(lang === 'en' ? 'Clear saved config' : '清除密钥与配置');
      if (lang === 'en') expect(html + prompts.map((p) => p[1]).join(' ')).not.toMatch(/[一-鿿]/);
      const ctx = engine.createToolContext({ simTime: at(3, 12), sources: fullSources, detail: true });
      const trace = await runBuiltin(prompts[1][lang === 'zh' ? 0 : 1], ctx);
      expect(trace).toMatchObject({ toolId: 'trace_person_day' });
      if ('rows' in trace) expect(trace.rows?.[0].time).toBeLessThan(86400);
    }
  });

  it('validates private gateways, gives actionable diagnostics, and sends multi-turn context', async () => {
    for (const host of ['localhost','127.0.0.1',[10,1,2,3].join('.'),[192,168,1,4].join('.'),[172,31,8,2].join('.')]) {
      const url = 'http://' + host + ':8080/v1';
      expect(validateByokBaseUrl(url,{pageProtocol:'http:'})).toBe(url+'/chat/completions');
      expect(() => validateByokBaseUrl(url,{pageProtocol:'https:'})).toThrow(/mixed/);
    }
    expect(() => validateByokBaseUrl('http://example.com',{pageProtocol:'http:'})).toThrow();
    for (const error of ['Network or CORS','HTTP 401','HTTP 403','HTTP 404','HTTPS mixed content','BYOK request timed out']) {
      expect(formatByokError(error,'zh')).toMatch(/[一-鿿]/);
      expect(formatByokError(error,'en')).not.toMatch(/[一-鿿]/);
    }
    const ctx = engine.createToolContext({simTime:at(0,8,30),sources:fullSources,detail:true});
    const invocations: string[] = [];
    ctx.onResult = r => invocations.push(r.toolId);
    let n = 0;
    vi.stubGlobal('fetch',vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      expect(body.messages[1]).toMatchObject({role:'user',content:'Earlier question'});
      const historyBytes = new TextEncoder().encode(JSON.stringify(body.messages.slice(1, 3)));
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', historyBytes));
      expect(Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')).toBe(
        '5e4f9ed036f7115d95150c155dc2cae2f7f38d7217e5bf608ca13733e30bac37',
      );
      const message = ++n === 1 ? {tool_calls:[{id:'a',function:{name:'query_city_sql', arguments:'{"sql":"SELECT id FROM gis.roads"}'}}]}
        : {content:'Done'};
      return Response.json({choices:[{message}]});
    }));
    const request = {ctx, config:{baseUrl:'https://example.org/v1',model:'mock'},apiKey:'mock',
      history:[{role:'user' as const,content:'Earlier question'},{role:'assistant' as const,content:'Earlier answer'}], prompt:'And the roads?'};
    expect((await runByokAgentTurn(request)).ok).toBe(true);
    expect(invocations).toEqual(['query_city_sql']);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect((await runByokAgentTurn(request)).errorMessage).toBe('Network or CORS');
    const stop = new AbortController();
    ctx.signal = stop.signal;
    stop.abort();
    expect((await runByokAgentTurn(request)).errorMessage).toBe('Cancelled');
  });

  it('resolves exact bilingual citations using the live version and privacy mode', async () => {
    const aliases = ['市立医院', '林晓', '星河科技', '拾光咖啡'];
    const keys = ['building:10', 'edge:14', 'pump:PUMP-01', 'emergency:AMB-01', 'person:P01',
      'company:starlight', 'sensor:S01', 'tree:1', 'lamp:1', 'park:lakeside'];
    const refs = await resolveWikiCitations(engine.getPgRuntime(), 'v1.0', true, [...keys,...aliases,'foo','building:999','flood_sensor:FS-01']);
    for (const k of keys) expect(refs.get(k.toLowerCase())?.key).toBe(k);
    expect(aliases.map(a=>refs.get(a)?.key)).toEqual(['building:10','person:P01','company:starlight','building:1']);
    expect(refs.get('edge:14')?.zh).toBe('梧桐路急救通道');
    expect(refs.get('pump:pump-01')?.zh).toBe('涵洞泵站 PUMP-01');
    expect(refs.get('emergency:amb-01')?.zh).toBe('急救车 AMB-01');
    for (const key of ['foo','building:999','flood_sensor:fs-01']) expect(refs.has(key)).toBe(false);
    const masked = await resolveWikiCitations(engine.getPgRuntime(),'v1.0',false,['林晓','person:P01']);
    expect(masked.size).toBe(0);
  });

  it('projects named business entities and local time without sending revision bookkeeping', async () => {
    const ctx = engine.createToolContext({simTime:at(1,18,15), sources:fullSources, detail:true});
    for (const lang of ['zh','en'] as const) {
      const prompt = cityPrompt() + await liveContext(ctx,lang);
      expect(prompt).toContain(lang==='zh'?'周二 18:15':'Tuesday 18:15');
      expect(prompt).toContain(lang==='zh'?'市立医院':'City Hospital');
      expect(prompt).toContain(lang==='zh'?'梧桐路急救通道':'Hospital Lifeline Rd');
      expect(prompt).toContain('[[entity_id]]');
      expect(prompt).not.toMatch(/stateRevision|PII|state_rev/i);
      expect(prompt).toContain('day_idx=1 | sim_time=152100');
      expect(prompt).toContain('get_building_occupancy');
      const tool = await invokeCityTool('estimateFloodImpact',{pumpId:'PUMP-01'},ctx);
      const msg = JSON.parse(await toolMessage(ctx,tool,lang));
      expect(msg.data.targetRoadId).toEqual({entity_id:'edge:14',name:lang==='zh'?'梧桐路急救通道':'Hospital Lifeline Rd'});
      expect(msg.summary).not.toMatch(/road #14|路段 #14/);
    }
    const proposal = await invokeCityTool('propose_close_road_corridor',{roadId:14},ctx);
    expect(await toolMessage(ctx,proposal,'zh')).not.toMatch(/stateRevision|proposalId|PROP-/);
    expect(proposal.proposal?.stateRevision).toBe(engine.getStateRevision());
    await engine.cancelProposal(proposal.proposal!.proposalId);
  });

  it('prevents duplicate proposal execution and blocks stale stateRevision proposals', async () => {
    const rush = at(0, 18, 15);

    // Create two pending proposals anchored to the same stateRevision
    const propA = (
      await engine.invokeTool(
        'adjust_signal_timing',
        { intersectionId: 7, greenNsSec: 34, greenEwSec: 26, pedestrianClearanceSec: 10 },
        { simTime: rush, sources: fullSources, detail: true },
      )
    ).proposal!;
    const propB = (
      await engine.invokeTool(
        'dispatch_drainage_pump',
        { pumpId: 'PUMP-01', targetPowerPct: 86 },
        { simTime: rush, sources: fullSources, detail: true },
      )
    ).proposal!;

    expect(propA.stateRevision).toBe(propB.stateRevision);

    // Commit A
    const execA = await engine.executeProposal(propA.proposalId, 'Reviewer A');
    expect(execA.committed).toBe(true);

    // Duplicate replay of A MUST fail
    await expect(engine.executeProposal(propA.proposalId, 'Replay Attacker')).rejects.toThrow(
      /already consumed/i,
    );

    // Stale B anchored to older revision MUST fail
    await expect(engine.executeProposal(propB.proposalId, 'Stale Operator')).rejects.toThrow(
      /Stale stateRevision/i,
    );
  });

  it('keeps BYOK API keys strictly in memory, rejects non-HTTPS URLs, and handles redirects/HTTP errors', () => {
    const { local, session } = installMemoryStorage();

    saveByokConfig({ baseUrl: 'https://api.example.com/v1', model: 'gpt-4o-mini' });
    setByokApiKey('sk-super-secret-ephemeral-token');

    expect(getByokApiKey()).toBe('sk-super-secret-ephemeral-token');
    expect(loadByokConfig()).toEqual({ baseUrl: 'https://api.example.com/v1', model: 'gpt-4o-mini' });

    const serializedLocal = JSON.stringify([...local.entries()]);
    const serializedSession = JSON.stringify([...session.entries()]);
    expect(serializedLocal).not.toContain('sk-super-secret');
    expect(serializedSession).not.toContain('sk-super-secret');
    expect(local.has(BYOK_CONFIG_STORAGE_KEY)).toBe(true);

    expect(() =>
      validateByokBaseUrl('http://api.example.com/v1', { allowLocalhostHttp: false }),
    ).toThrow(/HTTPS/i);
    expect(() =>
      validateByokBaseUrl('http://api.example.com/v1', { allowLocalhostHttp: true }),
    ).toThrow(/HTTPS/i);
    expect(validateByokBaseUrl('http://127.0.0.1:41234/v1', { allowLocalhostHttp: true })).toBe(
      'http://127.0.0.1:41234/v1/chat/completions',
    );
  });

  it('uses redirect:error, caps rounds at MAX_BYOK_ROUNDS, never auto-commits, and handles model XSS text safely', async () => {
    const rush = at(0, 18, 15);
    const pg = engine.getPgRuntime();
    const beforeNotes = await pg.query<{ cnt: number }>(
      'SELECT COUNT(*)::INTEGER AS cnt FROM ops.entity_notes',
    );

    // 1. Verify fetch enforces redirect:'error' and catches HTTP errors cleanly
    const errorFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect(init?.redirect).toBe('error');
      return new Response('Unauthorized', { status: 401 });
    });
    vi.stubGlobal('fetch', errorFetch);

    const errTurn = await runByokAgentTurn({
      prompt: 'Inspect hospital intersection queue',
      config: { baseUrl: 'https://api.example.com/v1', model: 'test-model' },
      apiKey: 'sk-test-123',
      ctx: engine.createToolContext({ simTime: rush, sources: fullSources, detail: true }),
    });
    expect(errTurn.ok).toBe(false);
    expect(errTurn.errorMessage).toContain('401');

    // 2. Model proposes action + returns malicious HTML/script payload, never commits without human click
    let callNum = 0;
    const xssPayload = '<script>window.__XSS=1</script><img src=x onerror="window.__XSS=2">Optimize signal!';
    const toolLoopFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect(init?.redirect).toBe('error');
      callNum += 1;
      if (callNum === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'tc_1',
                      type: 'function',
                      function: {
                        name: 'computeCongestionCascade',
                        arguments: JSON.stringify({ intersectionId: 7 }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (callNum === 2) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'tc_2',
                      type: 'function',
                      function: {
                        name: 'adjust_signal_timing',
                        arguments: JSON.stringify({
                          intersectionId: 7,
                          greenNsSec: 38,
                          greenEwSec: 22,
                          pedestrianClearanceSec: 10,
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: xssPayload,
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', toolLoopFetch);

    const revBefore = engine.getStateRevision();
    const okTurn = await runByokAgentTurn({
      prompt: 'Check node 7 congestion and propose green boost',
      config: { baseUrl: 'https://api.example.com/v1', model: 'test-model' },
      apiKey: 'sk-test-123',
      ctx: engine.createToolContext({ simTime: rush, sources: fullSources, detail: true }),
    });

    expect(okTurn.ok).toBe(true);
    expect(okTurn.rounds).toBeLessThanOrEqual(MAX_BYOK_ROUNDS);
    expect(okTurn.proposal).not.toBeNull();
    expect(okTurn.proposal?.status).toBe('pending');
    // Unapproved BYOK turn MUST NOT mutate stateRevision or entity notes
    expect(engine.getStateRevision()).toBe(revBefore);
    const afterNotes = await pg.query<{ cnt: number }>(
      'SELECT COUNT(*)::INTEGER AS cnt FROM ops.entity_notes',
    );
    expect(afterNotes.rows[0].cnt).toBe(beforeNotes.rows[0].cnt);

    // 3. Even if model text reaches Entity Wiki or HTML escaping, <script>/<img> are neutralized
    expect(escapeHtml(okTurn.replyText)).not.toContain('<script>');
    expect(escapeHtml(okTurn.replyText)).not.toContain('<img ');
    const wiki = await engine.getEntityWiki('node:7', {
      simTime: rush,
      sources: fullSources,
      detail: true,
    });
    wiki.notes.unshift({
      noteId: 'NOTE-XSS-CHECK',
      authorType: 'agent_note',
      authorLabel: xssPayload,
      simTime: rush,
      semanticVersion: 'v1.0',
      auditId: null,
      status: 'agent_note',
      titleZh: xssPayload,
      titleEn: xssPayload,
      bodyZh: xssPayload,
      bodyEn: xssPayload,
      deltaSummaryZh: '',
      deltaSummaryEn: '',
      createdAt: new Date().toISOString(),
      entryHash: null,
      prevHash: null,
      executedSql: null,
    });
    const renderedWiki = renderWikiDossierHtml(wiki, {
      simTime: rush,
      collapsed: false,
      canBack: false,
      canForward: false,
    });
    expect(renderedWiki).not.toContain('<script>');
    expect(renderedWiki).not.toContain('<img ');
    expect(renderedWiki).toContain('&#60;script&#62;');

    // 4. Max rounds cap holds even if model continuously requests tools forever
    const infiniteToolFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'loop_tc',
                    type: 'function',
                    function: {
                      name: 'computeCongestionCascade',
                      arguments: JSON.stringify({ intersectionId: 7 }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', infiniteToolFetch);

    const cappedTurn = await runByokAgentTurn({
      prompt: 'Loop test',
      config: { baseUrl: 'https://api.example.com/v1', model: 'test-model' },
      apiKey: 'sk-test-123',
      ctx: engine.createToolContext({ simTime: rush, sources: fullSources, detail: true }),
    });
    expect(cappedTurn.ok).toBe(true);
    expect(cappedTurn.rounds).toBe(MAX_BYOK_ROUNDS);
  }, 20_000);
});
