import { afterAll, beforeAll, afterEach, expect, it, vi } from 'vitest';
import { createCityEngine } from '../engine/cityEngine';
import { invokeCityTool, toOpenAiTools, type ToolInvocationResult } from '../engine/toolRegistry';
import { runBuiltin } from '../engine/builtinAssistant';
import { ALL_SOURCES } from '../lib/city/sources';
import { at, formatTime } from '../lib/city/time';
import { setLang } from '../i18n/runtime';
import { CopilotSession, answerData } from '../city/copilotSession';
import { cityPrompt } from '../engine/modelContext';
import type { SceneCommand } from '../engine/exploration';

const engine = createCityEngine();
const options = { detail: true, simTime: at(0, 8, 30), sources: new Set(ALL_SOURCES) };
const ctx = engine.createToolContext(options);
const commands: SceneCommand[] = [];
ctx.scene = (c) => commands.push(c);
const call = (id: string, args: Record<string, unknown> = {}) => invokeCityTool(id, args, ctx);

beforeAll(async () => {
  setLang('en');
  await engine.init();
}, 30000);
afterAll(() => engine.close());
afterEach(() => {
  ctx.simTime = options.simTime;
  ctx.referents = undefined;
  ctx.sources = new Set(ALL_SOURCES);
  ctx.onResult = undefined;
  ctx.detail = true;
  commands.length = 0;
  vi.unstubAllGlobals();
});

it('searches every public place in the live catalog, with category expansion, exact IDs and both locales', async () => {
  for (const query of [
    '娱乐设施',
    '这座城市有哪些娱乐设施、咖啡厅、公园和博物馆',
    'entertainment',
    'leisure',
    'venue',
    '',
  ]) {
    const r = await call('search_entities', { query });
    expect(r.impactedEntities, query).toEqual(
      expect.arrayContaining([
        'building:12',
        'park:lakeside',
        'lake:lakeside',
        'building:15',
        ...Array.from({ length: 7 }, (_, i) => 'building:' + (i + 1)),
      ]),
    );
    expect(r.summaryEn).not.toMatch(/[一-鿿]/);
    expect(commands.at(-1)).toMatchObject({ type: 'map' });
  }
  for (const [category, n] of [
    ['咖啡厅', 7],
    ['café', 7],
    ['building', 65],
    ['metro', 3],
    ['商店', 12],
    ['museum', 1],
    ['博物馆', 1],
  ] as const)
    expect((await call('search_entities', { category })).data.total, category).toBe(n);
  for (const [query, key] of [
    ['城市博物馆', 'building:12'],
    ['12', 'building:12'],
    ['湖滨公园', 'park:lakeside'],
    ['湖滨湖', 'lake:lakeside'],
    ['星河商场', 'building:15'],
    ['拾光咖啡', 'building:1'],
    ['Central Tower', 'building:16'],
    ['R080', 'person:R080'],
    ['V0008', 'vehicle:V0008'],
    ['pump:PUMP-01', 'pump:PUMP-01'],
    ['S01', 'sensor:S01'],
    ['edge:2', 'edge:2'],
    ['tree:1', 'tree:1'],
    ['node:7', 'node:7'],
    ['company:starlight', 'company:starlight'],
  ]) {
    expect((await call('search_entities', { query })).impactedEntities, query).toContain(key);
  }
  expect((await call('search_entities', { category: 'all' })).impactedEntities).toContain(
    'company:starlight',
  );
  expect((await call('search_entities', { query: 'no such facility abc' })).impactedEntities).toEqual([]);
  const wiki = await engine.getEntityWiki('building:12', options);
  expect(wiki.outgoingLinks.some((l) => l.targetKey.startsWith('tree:'))).toBe(true);
  expect(((await runBuiltin('博物馆呢', ctx)) as ToolInvocationResult).impactedEntities).toContain(
    'building:12',
  );
  expect(((await runBuiltin('有个公园', ctx)) as ToolInvocationResult).impactedEntities).toContain(
    'park:lakeside',
  );
  ctx.detail = false;
  expect((await call('search_entities', { query: 'R080' })).impactedEntities).toEqual([]);
}, 30000);

it('moves to actual map targets and hydrates the requested day, including overnight', async () => {
  await runBuiltin('跳到周六 14:00 定位城市博物馆', ctx);
  expect(ctx.simTime).toBe(at(5, 14));
  expect(commands.slice(-3)).toMatchObject([
    { type: 'time' },
    { type: 'map', focus: { items: [{ key: 'building:12' }] } },
    { type: 'focus', key: 'building:12', wiki: true },
  ]);
  await call('locate_on_map', { entityKeys: ['park:lakeside', 'building:12'], dayIdx: 0, simTime: 3600 });
  expect(ctx.simTime).toBe(3600);
  expect(commands.at(-1)).toMatchObject({
    type: 'map',
    focus: { items: [{ key: 'park:lakeside' }, { key: 'building:12' }] },
  });
  await runBuiltin('带我看看周一 17:52 蒋子墨下班时的位置', ctx);
  expect(ctx.simTime).toBe(at(0, 17, 52));
  expect(commands.at(-1)).toMatchObject({ type: 'focus', key: 'person:R080' });
  expect(
    (await call('locate_on_map', { query: 'coffee shops', simTime: at(4, 16) })).impactedEntities,
  ).toHaveLength(7);
  await expect(call('locate_on_map', { dayIdx: 7 })).rejects.toThrow();
  await expect(call('locate_on_map', { entityKeys: ['person:NOT_REAL'] })).rejects.toThrow();
}, 20000);

it('hydrates every day on unrestricted SQL once, at a Monday clock, preserving read-only scope', async () => {
  const start = performance.now();
  const sql = async (sql: string) => (await call('query_sql', { sql })).data.rows;
  const total = await sql('SELECT count(*)::int AS n FROM mobility.visits');
  const cold = performance.now() - start;
  const cached = performance.now();
  expect(engine.ensureAllDaysHydrated()).toBe(engine.ensureAllDaysHydrated());
  expect(await sql('SELECT count(*)::int AS n FROM mobility.visits')).toEqual(total);
  console.log('week hydration + count ms', cold, 'cached count ms', performance.now() - cached);
  const counts = (await sql(
    'SELECT day_idx, count(*)::int AS n FROM mobility.visits GROUP BY day_idx ORDER BY day_idx',
  )) as { day_idx: number; n: number }[];
  expect(counts.map((c) => c.day_idx)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(counts.reduce((sum, r) => sum + r.n, 0)).toEqual((total as { n: number }[])[0].n);
  expect(
    await sql(
      "SELECT person_id FROM mobility.visits WHERE day_idx=4 AND sim_time<=399360 AND end_time>399360 AND person_id='R080'",
    ),
  ).toHaveLength(1);
  const out = (await sql(
    "SELECT sim_time FROM hr.access_events WHERE kind='out' AND day_idx=0 AND person_id='R080'",
  )) as { sim_time: number }[];
  expect(formatTime(out[0].sim_time)).toBe('17:52');
  expect(
    await sql('SELECT count(*)::int AS n FROM weather.observations WHERE sim_time%86400 < 21600'),
  ).toEqual([{ n: 7 * 36 }]);
  for (const table of ['mobility.people', 'mobility.vehicles', 'mobility.trips'])
    expect(await sql('SELECT id FROM ' + table + ' LIMIT 1')).toHaveLength(1);
  await expect(sql('UPDATE gis.buildings SET floors=0')).rejects.toThrow();
  ctx.detail = false;
  await expect(sql('SELECT * FROM mobility.trips')).rejects.toThrow();
}, 30000);

it('separates everyone inside, current employees and latest full-day checkout, then tracks visits and ownership', async () => {
  const all = await call('get_building_occupancy', { building: '市立医院' });
  expect(all.data.total).toBe(56);
  const staff = await call('get_building_occupancy', { company: 'company:hospital' });
  expect(staff.data.total).toBe(39);
  expect(JSON.stringify(staff.data)).not.toMatch(/starlight|smoothride/);
  expect(staff.data.companies).toHaveLength(1);
  const latest = await call('get_building_occupancy', { scope: 'latest_checkout', building: 'building:10' });
  expect(latest.data.checkout).toBe('24:00');
  expect(latest.rows).toHaveLength(10);
  const current = await call('get_building_occupancy', { scope: 'latest_on_duty', building: 'building:10' });
  expect(current.data.checkout).toBe('18:10');
  expect(current.chips?.[0].zh).toBe('高思远');
  const trace = await call('trace_person_day', { person_query: '蒋子墨' });
  expect(trace.data.access).toContainEqual({ kind: 'out', clock: '17:52' });
  expect(trace.data.ownedVehicle).toBeNull();
  expect(trace.data.schedule).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ from: '00:00' }),
      expect.objectContaining({ until: '24:00' }),
      expect.objectContaining({ mode: 'walk' }),
    ]),
  );
  expect(trace.data.weeklyTopPlaces).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ key: 'building:23', workplace: false }),
      expect.objectContaining({ key: 'building:10', workplace: true }),
    ]),
  );
  expect((await call('trace_person_day', { person_query: 'R004' })).data.ownedVehicle).toBe('vehicle:V0008');
  expect((await call('trace_person_day', { company: 'Starlight Tech' })).rows).toHaveLength(39);
}, 15000);

it('keeps the tools and system prefix byte-stable while appending fresh user context and rolling back failed calls', async () => {
  const session = new CopilotSession();
  session.configure({ baseUrl: 'https://example.org', model: 'test' }, 'test-key');
  const requests: { messages: { role: string; content: string }[]; tools: unknown[] }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return Response.json({ choices: [{ message: { content: 'OK' } }] });
    }),
  );
  for (const q of ['hello', 'next', 'more']) {
    const { turn, run } = session.start(q, undefined, 'en');
    const res = await run(ctx);
    if (!('replyText' in res)) throw Error();
    turn.reply = res.replyText;
    if (q === 'next') {
      const proposal = await call('adjust_signal_timing', {
        intersectionId: 7,
        greenNsSec: 36,
        greenEwSec: 24,
      });
      await engine.executeProposal(proposal.proposal!.proposalId, 'test');
    }
    ctx.simTime = at(0, 20, 30);
    ctx.sources = new Set(ALL_SOURCES.filter((s) => s !== 'weather'));
  }
  const [a, b, c] = requests;
  expect(JSON.stringify(a.tools)).toEqual(JSON.stringify(b.tools));
  expect(JSON.stringify(b.tools)).toEqual(JSON.stringify(c.tools));
  expect(a.tools).toHaveLength(14);
  expect(a.messages[0].content).toBe(cityPrompt());
  expect(JSON.stringify(b.messages.slice(0, a.messages.length))).toBe(JSON.stringify(a.messages));
  expect(JSON.stringify(c.messages.slice(0, b.messages.length))).toBe(JSON.stringify(b.messages));
  expect(b.messages.slice(0, a.messages.length)).toEqual(a.messages);
  expect(c.messages.slice(0, b.messages.length)).toEqual(b.messages);
  expect(a.messages.at(-1)?.content).toContain('Monday 08:30 | day_idx=0 | sim_time=30600');
  expect(b.messages.at(-1)?.content).toContain('Monday 20:30 | day_idx=0 | sim_time=73800');
  expect(b.messages.at(-1)?.content).not.toContain('"weather",');
  expect(c.messages.at(-1)?.content).toContain('"revision":2');
  expect(b.messages.at(-1)?.content).toContain('"revision":1');
  expect(cityPrompt()).not.toMatch(/08:30|30600|stateRevision|dayIdx=/);
  for (const name of [
    '7 days',
    'gis.buildings',
    'gis.water_bodies',
    'mobility.trips',
    'hr.access_events',
    'NEVER'.toLowerCase(),
  ])
    expect(cityPrompt().toLowerCase()).toContain(name);
  expect(toOpenAiTools('v1.1')).toEqual(toOpenAiTools('v1.0'));
  session.dispose();
});

it('retains version-gated flood sensors and avoids leaking them in v1.0', async () => {
  const args = { query: 'flood_sensor:FS-01' };
  expect((await call('search_entities', args)).impactedEntities).toEqual([]);
  await engine.evolveToV11(options.simTime);
  const evolved = engine.createToolContext(options);
  expect((await invokeCityTool('search_entities', args, evolved)).impactedEntities).toContain(
    'flood_sensor:FS-01',
  );
  expect(
    (await invokeCityTool('locate_on_map', { entityKeys: ['flood_sensor:FS-01'] }, evolved)).impactedEntities,
  ).toContain('flood_sensor:FS-01');
  await engine.switchVersion('v1.0', options.simTime);
}, 15000);

it('grounds the live transcript when a provider tries to skip every tool', async () => {
  const session = new CopilotSession();
  session.configure({ baseUrl: 'https://example.org', model: 'test' }, 'test-key');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({ choices: [{ message: { content: 'No places. Guessed checkout 15:41.' } }] }),
    ),
  );
  const ask = async (question: string) => {
    const { turn, run } = session.start(question, undefined, 'zh');
    ctx.onResult = (r) => turn.results.push(r);
    const r = await run(ctx);
    if (!('replyText' in r)) throw Error();
    turn.reply = r.replyText;
    expect(r.steps.length, question).toBeGreaterThan(0);
    expect(r.replyText).not.toContain('Guessed');
    return turn.results[0];
  };
  expect((await ask('现在哪栋楼人最多')).chips?.[0].key).toBe('building:10');
  const staff = await ask('里面有哪些员工');
  expect(staff.data.total).toBe(39);
  expect(
    answerData({ ...session.turns.at(-1)!, reply: '[[person:P04]] and [[person:R080]]' }).visible,
  ).toBeUndefined();
  expect((await ask('谁下班最晚')).data.checkout).toBe('18:10');
  expect((await ask('显示这人一天的行程')).chips?.[0].key).toBe('person:R096');
  expect((await ask('蒋子墨今天几点下班？')).chips?.[0].key).toBe('person:R080');
  expect((await ask('他有车吗')).data).toHaveProperty('ownedVehicle');
  expect((await ask('他除了医院最常去哪里')).data).toHaveProperty('weeklyTopPlaces');
  for (const q of ['这座城市有哪些娱乐设施', '你看看名字', '应该有咖啡厅之类的吧', '有个公园', '博物馆呢'])
    expect((await ask(q)).chips?.length).toBeGreaterThan(0);
  session.dispose();
}, 20000);
