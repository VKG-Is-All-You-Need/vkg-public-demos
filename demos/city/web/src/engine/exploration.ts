import { ER, TIDAL, effectiveBundle, readPacks, resolvePacks } from './cityEvolutionPacks';
import { DAY, dayOf, formatTime } from '../lib/city/time';
import { queuesAt, statesAt } from '../lib/city/traffic';
import { itinerary, personAt } from '../lib/city/mobility';
import { CITY_DOMAIN_SCHEMAS } from './citySchema';
import { CITY_SEMANTIC_BUNDLES, type CityQueryId } from './semanticBundles';
import { ensureAllDaysHydrated, listPgQueries, queryEntityTimeSeries, runPgCityQuery } from './cityQueriesPg';
import { resolveWikiCitations, generateEntityWiki, searchWikiEntities } from './cityWiki';
import { queryCitySql } from './reader';
import type { RegisteredTool, ToolContext, ToolInvocationResult } from './toolRegistry';

import {
  str,
  bool,
  when,
  day,
  tool,
  result,
  jump,
  chip,
  map,
  findEntity,
  resolveTime,
  type Insight,
  type Args,
  type MapFocus,
} from './explorationSupport';
import { catalogTools } from './catalog';
import { presenceTools, traceCompany } from './presence';
export {
  findEntity,
  resolveTime,
  type Chip,
  type Insight,
  type MapFocus,
  type SceneCommand,
} from './explorationSupport';

const trafficSql = `WITH live AS (
  SELECT * FROM json_to_recordset($1::json) AS q(node int, edge int, waiting int)
) SELECT i.id, i.name_zh, i.name_en, i.green_ns_sec, i.signal_mode,
  coalesce(max(q.waiting), 0)::int AS queue, coalesce(sum(q.waiting), 0)::int AS total
FROM gis.intersections i LEFT JOIN live q ON q.node = i.id
WHERE NOT i.is_gate GROUP BY i.id ORDER BY queue DESC, total DESC, i.id`;
const roadSql = `SELECT id, name_zh, name_en, status, emergency_priority, is_hospital_lifeline
  FROM gis.roads ORDER BY id`;

async function traffic(args: Args, ctx: ToolContext) {
  if (!ctx.sources.has('traffic')) throw Error('Traffic disconnected');
  const t = resolveTime(args, ctx.simTime);
  jump(ctx, t);
  const states = statesAt(t);
  const queues = queuesAt(t, states).map((q) => ({ node: q.node, edge: q.edge, waiting: q.vehicles.length }));
  const { rows: nodes } = await ctx.pg.query<{
    id: number;
    name_zh: string;
    name_en: string;
    queue: number;
    total: number;
  }>(trafficSql, [JSON.stringify(queues)]);
  const { rows: roads } = await ctx.pg.query<{ id: number; status: string; is_hospital_lifeline: boolean }>(
    roadSql,
  );
  const segments = roads.map((r) => ({
    ...r,
    key: 'edge:' + r.id,
    waiting: queues.filter((q) => q.edge === r.id).reduce((n, q) => n + q.waiting, 0),
  }));
  const open = roads.some((r) => r.is_hospital_lifeline && r.status === 'open');
  const top = nodes.filter((n) => n.queue).slice(0, 5);
  const chips = top.map((n) => ({ key: 'node:' + n.id, zh: n.name_zh, en: n.name_en }));
  map(ctx, chips, 'traffic');
  const total = nodes.reduce((s, n) => s + n.total, 0);
  const first = top[0];
  return result(
    ctx,
    'get_traffic_overview',
    `${formatTime(t)} · 全区排队 ${total} 辆。${first ? first.name_zh + ' 单向最长 ' + first.queue + ' 辆。' : ''}医院急救通道${open ? '畅通' : '关闭'}。`,
    `${formatTime(t)} · ${total} vehicles waiting. ${first ? first.name_en + ' has the longest queue at ' + first.queue + ' vehicles. ' : ''}ER access is ${open ? 'open' : 'closed'}.`,
    { nodes: nodes.map((n) => ({ ...n, key: 'node:' + n.id })), roads: segments, simTime: t, queues, open },
    [...chips, { key: 'edge:14', zh: '医院急救通道', en: 'Hospital access' }],
    chips.map((c, i) => ({ ...c, value: String(top[i].queue) })),
    trafficSql + ';\n' + roadSql,
  );
}

const journeySql = `SELECT v.visit_id, v.venue_key, v.kind, v.sim_time, v.end_time, s.slug, s.sensor_id
 FROM mobility.visits v LEFT JOIN commerce.shops s ON v.shop_id = s.id
 WHERE v.person_id = $1 AND v.day_idx = $2 ORDER BY v.sim_time`;
const accessSql = `SELECT event_id, kind, sim_time FROM hr.access_events WHERE person_id = $1 AND day_idx = $2 ORDER BY sim_time`;
const identitySql = `SELECT p.name_zh, p.name_en, r.home_building_id, c.slug, c.name_zh employer_zh, c.name_en employer_en
 FROM community.people p LEFT JOIN community.residents r ON r.id = p.id
 LEFT JOIN hr.employment e ON e.person_id = p.id LEFT JOIN hr.companies c ON c.id = e.company_id WHERE p.id = $1`;

const ownedSql = 'SELECT id FROM traffic.vehicles WHERE owner_id=$1 ORDER BY id';
const weeklySql = `SELECT v.venue_key, count(*)::int AS visits,
 round(sum(v.end_time-v.sim_time))::int AS seconds, b.id=c.building_id AS workplace
 FROM mobility.visits v JOIN gis.buildings b ON v.venue_key='building:'||b.id
 LEFT JOIN hr.employment e ON e.person_id=v.person_id LEFT JOIN hr.companies c ON c.id=e.company_id
 WHERE v.person_id=$1 AND v.day_idx BETWEEN 0 AND 6 AND v.end_time>v.sim_time
 GROUP BY v.venue_key,b.id,c.building_id ORDER BY visits DESC,seconds DESC,v.venue_key`;

async function trace(args: Args, ctx: ToolContext): Promise<ToolInvocationResult> {
  if (args.company && !args.person_query) return traceCompany(args, ctx);
  if (!args.person_query || args.company) throw Error('Specify one person_query or company');
  if (!ctx.detail) throw Error('Privacy aggregate');
  if (!ctx.sources.has('mobility')) throw Error('Mobility disconnected');
  const who = await findEntity(ctx, String(args.person_query), ['person']);
  const id = who.key.split(':')[1];
  const t = resolveTime(args, ctx.simTime),
    d = dayOf(t);
  jump(ctx, t);
  await ensureAllDaysHydrated(ctx.pg);
  ctx.signal?.throwIfAborted();
  const { rows: owned } = await ctx.pg.query<{ id: string }>(ownedSql, [id]);
  const { rows: weekly } = await ctx.pg.query<{
    venue_key: string;
    visits: number;
    seconds: number;
    workplace: boolean;
  }>(weeklySql, [id]);
  const ownedVehicle = owned.length ? 'vehicle:' + owned[0].id : null;
  const weeklyTopPlaces = weekly.map((p) => ({
    key: p.venue_key,
    visits: p.visits,
    seconds: p.seconds,
    workplace: !!p.workplace,
  }));
  const outside = weeklyTopPlaces.filter((p) => !p.workplace);
  const {
    rows: [profile],
  } = await ctx.pg.query<{
    slug: string;
    employer_zh: string;
    employer_en: string;
    home_building_id: number;
  }>(identitySql, [id]);
  const { rows: visits } = await ctx.pg.query<{
    venue_key: string;
    sim_time: number;
    kind: string;
    slug?: string;
  }>(journeySql, [id, d]);
  const { rows: badges } = await ctx.pg.query<{ kind: string; sim_time: number }>(accessSql, [id, d]);
  const keys = [...new Set(visits.flatMap((v) => [v.venue_key, ...(v.slug ? ['merchant:' + v.slug] : [])]))];
  if (profile.home_building_id) keys.push('building:' + profile.home_building_id);
  const refs = await resolveWikiCitations(ctx.pg, ctx.activeVersion, true, [
    ...keys,
    ...outside.map((p) => p.key),
    ...(ownedVehicle ? [ownedVehicle] : []),
  ]);
  const places = [...new Set(keys)].flatMap((k) => refs.get(k.toLowerCase()) ?? []);
  const chips = [who, ...places];
  const rows: Insight[] = visits.map((v) => {
    const place = places.find((c) => c.key === v.venue_key);
    return { key: place?.key, time: v.sim_time, zh: place?.zh ?? v.venue_key, en: place?.en ?? v.venue_key };
  });
  if (profile.slug) {
    const org = { key: 'company:' + profile.slug, zh: profile.employer_zh, en: profile.employer_en };
    chips.splice(1, 0, org);
    for (const b of badges)
      rows.push({
        key: org.key,
        time: b.sim_time,
        zh: org.zh + (b.kind === 'in' ? ' · 签到' : ' · 签退'),
        en: org.en + (b.kind === 'in' ? ' · In' : ' · Out'),
      });
  }
  const state = personAt(id, t);
  const hhmm = (value: number) => (value === (d + 1) * DAY ? '24:00' : formatTime(value));
  const current = itinerary(id, d).map((leg) => ({
    from: hhmm(leg.start),
    until: hhmm(leg.end),
    start: leg.start,
    end: leg.end,
    mode: leg.mode,
    building: leg.building,
    vehicle: leg.vehicle,
  }));
  const now = state?.leg;
  const here = places.find(
    (p) => p.key === (now?.building ? 'building:' + now.building : 'vehicle:' + now?.vehicle),
  );
  const usedVehicles = [...new Set(current.flatMap((l) => (l.vehicle ? ['vehicle:' + l.vehicle] : [])))];
  const facts = {
    ownedVehicle,
    usedVehicles,
    weeklyTopPlaces,
    access: badges.map((b) => ({ kind: b.kind, clock: hhmm(b.sim_time) })),
  };
  if (args.focus === 'ownership') {
    const car = ownedVehicle ? refs.get(ownedVehicle.toLowerCase()) : undefined;
    return result(
      ctx,
      'trace_person_day',
      car ? who.zh + '名下登记车辆为' + car.zh + '。' : who.zh + '名下没有登记车辆。',
      car ? who.en + ' owns ' + car.en + '.' : who.en + ' has no registered vehicle.',
      { person: who.key, ...facts },
      [who, ...(car ? [car] : [])],
      [],
      ownedSql,
    );
  }
  if (args.focus === 'weekly') {
    const locations = outside.flatMap((p) => refs.get(p.key.toLowerCase()) ?? []);
    const top = outside[0];
    if (locations.length) map(ctx, locations.slice(0, 5), 'green');
    return result(
      ctx,
      'trace_person_day',
      top
        ? `${who.zh}本周除工作地点外，最常去${locations[0].zh}，共 ${top.visits} 次，累计 ${Math.round(top.seconds / 60)} 分钟。`
        : '本周没有其他建筑停留记录。',
      top
        ? `Outside work, ${who.en} visited ${locations[0].en} most often this week (${top.visits} visits, ${Math.round(top.seconds / 60)} minutes).`
        : 'No other building visits this week.',
      { person: who.key, ...facts },
      [who, ...locations],
      locations.map((c, i) => ({ ...c, value: String(outside[i].visits) })),
      weeklySql,
    );
  }
  map(
    ctx,
    places.filter((p) => /^(building|station|park):/.test(p.key)),
    'route',
    id,
  );
  return result(
    ctx,
    'trace_person_day',
    `${who.zh} · ${formatTime(t)} ${here ? '在' + here.zh : state ? '正在途中' : '不在街区'}。全天 ${visits.length} 条停留与通行记录，${badges.length} 次门禁打卡。`,
    `${who.en} · ${formatTime(t)} · ${here?.en ?? (state ? 'In transit' : 'Outside the district')}. ${visits.length} visits and passages, ${badges.length} badge events.`,
    {
      ...facts,
      person: who,
      profile,
      visits,
      badges,
      schedule: current,
      position: state && { x: state.x, y: state.y, mode: now?.mode },
      simTime: t,
    },
    chips,
    rows.sort((a, b) => a.time! - b.time!),
    [identitySql, journeySql, accessSql, ownedSql, weeklySql].join(';\n'),
  );
}

async function venue(args: Args, ctx: ToolContext) {
  const v = await findEntity(ctx, String(args.venue_query), [
    'company',
    'merchant',
    'sensor',
    'building',
    'park',
    'station',
    'stop',
  ]);
  const t = resolveTime(args, ctx.simTime);
  jump(ctx, t);
  const wiki = await generateEntityWiki(ctx.pg, v.key, { ...ctx, simTime: t });
  const facts = wiki.facts.filter((f) => f.connected);
  const refs = facts.flatMap((f) => [...(f.labelLink ? [f.labelLink] : []), ...(f.links ?? [])]);
  const people = new Map(refs.filter((r) => r.targetKey.startsWith('person:')).map((r) => [r.targetKey, r]));
  const chips = [
    v,
    ...[...new Map(refs.map((r) => [r.targetKey, r])).values()]
      .filter((r) => !r.labelEn.startsWith('Guest '))
      .slice(0, 10)
      .map((r) => ({ key: r.targetKey, zh: r.labelZh, en: r.labelEn })),
  ];
  map(ctx, [v], 'green');
  const rows = facts
    .filter((f) => f.valueZh || f.links?.length)
    .map((f) => ({
      zh: [f.labelZh, f.labelLink?.labelZh, f.valueZh].filter(Boolean).join(' '),
      en: [f.labelEn, f.labelLink?.labelEn, f.valueEn].filter(Boolean).join(' '),
      key: f.labelLink?.targetKey,
    }));
  const metric = facts.find((f) => f.source === 'hr' || f.valueZh.includes('近1h')) ?? facts[0];
  return result(
    ctx,
    'query_venue_footfall_or_attendance',
    `${v.zh} · ${formatTime(t)} · ${metric?.valueZh || '暂无读数'}`,
    `${v.en} · ${formatTime(t)} · ${metric?.valueEn || 'No reading'}`,
    {
      simTime: t,
      people: [...people.keys()],
      facts: rows,
      records: wiki.ledgers.flatMap((l) => l.rows).slice(0, 100),
    },
    chips,
    rows,
    wiki.timeSeries.executedSql,
  );
}

const weatherSql = `SELECT temperature, precipitation, humidity, condition_zh, condition_en
 FROM weather.observations WHERE sim_time <= $1 ORDER BY sim_time DESC LIMIT 1`;
const treesSql = `SELECT species_zh, species_en, count(*)::int AS trees, min(id) AS sample
 FROM gis.plantings WHERE kind='tree' AND park_slug='lakeside' GROUP BY species_zh, species_en ORDER BY trees DESC, sample`;
const pumpSql = `SELECT p.id, p.status, p.power_pct, o.value AS water_cm FROM ops.drainage_pumps p
 LEFT JOIN ops.entity_observations_ts o ON o.entity_id = 'edge:' || p.target_road_id
 AND o.metric = 'flood_depth_cm' AND o.sim_time = $1 ORDER BY p.id`;

async function environment(args: Args, ctx: ToolContext) {
  const t = resolveTime(args, ctx.simTime);
  jump(ctx, t);
  const {
    rows: [w],
  } = await ctx.pg.query<{
    temperature: number;
    precipitation: number;
    condition_zh: string;
    condition_en: string;
  }>(weatherSql, [t]);
  const { rows: trees } = await ctx.pg.query<{
    trees: number;
    species_zh: string;
    species_en: string;
    sample: number;
  }>(treesSql);
  const { rows: pumps } = await ctx.pg.query<{ water_cm: number; power_pct: number }>(pumpSql, [
    Math.floor(t / 1800) * 1800,
  ]);
  const lamp = await queryEntityTimeSeries(ctx.pg, 'lamp:1', t, ctx.activeVersion);
  const sample = await queryEntityTimeSeries(ctx.pg, 'tree:' + trees[0].sample, t, ctx.activeVersion);
  const cooling = Math.abs(sample.currentValue ?? 0);
  const floodRisk = pumps[0].water_cm >= resolvePacks(await readPacks(ctx.pg)).policy.floodAlert;
  const total = trees.reduce((s, r) => s + r.trees, 0);
  const chips = trees.map((r) => ({ key: 'tree:' + r.sample, zh: r.species_zh, en: r.species_en }));
  const rows: Insight[] = chips.map((c, i) => ({ ...c, value: String(trees[i].trees) }));
  rows.push(
    {
      zh: floodRisk ? '医院涵洞积水 · 预警' : '医院涵洞积水',
      en: floodRisk ? 'Underpass · flood alert' : 'Underpass depth',
      key: 'pump:PUMP-01',
      value: pumps[0].water_cm + ' cm',
    },
    { zh: '泵站功率', en: 'Pump power', key: 'pump:PUMP-01', value: pumps[0].power_pct + '%' },
    { zh: '路灯亮度', en: 'Street lighting', key: 'lamp:1', value: lamp.currentValue + '%' },
  );
  chips.push(
    { key: 'park:lakeside', zh: '湖滨公园', en: 'Lakeside Park' },
    { key: 'weather:WX01', zh: '气象站', en: 'Weather station' },
  );
  map(ctx, chips, 'green');
  return result(
    ctx,
    'query_city_environment',
    `${formatTime(t)} · ${w.condition_zh} ${w.temperature}°C，降水 ${w.precipitation} mm。湖滨公园有 ${total} 株乔木，${trees[0].species_zh}样本树冠下估算降温 ${cooling}°C。`,
    `${formatTime(t)} · ${w.condition_en}, ${w.temperature}°C, ${w.precipitation} mm of rain. Lakeside Park has ${total} trees. Estimated cooling under the sample ${trees[0].species_en} is ${cooling}°C.`,
    { weather: w, trees, pumps, floodRisk, cooling, brightness: lamp.currentValue, simTime: t },
    chips,
    rows,
    [weatherSql, treesSql, pumpSql, lamp.executedSql, sample.executedSql].join(';\n'),
  );
}

export const explorationTools: RegisteredTool[] = [
  ...presenceTools,
  ...catalogTools,
  tool(
    'describe_city_ontology_and_schema',
    '查看城市数据目录',
    'List current ontology classes, schemas, tables, columns and VKG query IDs',
    {},
    [],
    async (_, ctx) => {
      const ids = await readPacks(ctx.pg);
      const schemas = [
        ...(ids.includes(ER)||ids.includes(TIDAL)?['evolution']:[]),
        ...CITY_DOMAIN_SCHEMAS,
        'ops',
        'audit','semantic',
        ...(ctx.activeVersion === 'v1.1' ? ['hydro_ext'] : []),
      ];
      const tables = await Promise.all(
        schemas.map(async (schema) => {
          const scan = await ctx.pg.introspectSchema(schema);
          return {
            schema,
            tables: scan.tables.filter(t=>schema!=='semantic'||['entities','links','actions','assessments'].includes(t.name)).map((t) => ({ name: t.name, columns: t.columns.map((c) => c.name) })),
          };
        }),
      );
      const bundle = effectiveBundle(
        ids.length ? ids : ctx.activeVersion === 'v1.1' ? ['hydro_flood_v11'] : [],
      );
      const classes = Object.keys(bundle.classCatalog);
      return result(
        ctx,
        'describe_city_ontology_and_schema',
        `${ctx.activeVersion} · ${schemas.length} 个数据分区，${classes.length} 类对象。`,
        `${ctx.activeVersion} · ${schemas.length} schemas, ${classes.length} entity classes.`,
        { version: ctx.activeVersion, tables, classes, queries: bundle.allowedQueryIds },
        [],
        tables.map((t) => ({ zh: t.schema, en: t.schema, value: String(t.tables.length) })),
      );
    },
  ),
  tool(
    'query_city_sql',
    '只读 SQL',
    'One read-only SELECT or WITH ... SELECT over schema-qualified city tables. Max 50 rows. No comments or side effects.',
    { sql: str },
    ['sql'],
    async (a, ctx) => {
      const data = await queryCitySql(ctx.pg, String(a.sql), ctx.activeVersion, ctx.detail);
      return result(
        ctx,
        'query_city_sql',
        `${data.rows.length} 行 · 上限 50 行`,
        `${data.rows.length} rows · Limit 50`,
        data,
        [],
        [],
        data.sql,
      );
    },
  ),
  tool(
    'get_traffic_overview',
    '查看路口拥堵',
    'Rank real simulated traffic queues and roads, check hospital access, highlight on map',
    when,
    [],
    traffic,
  ),
  tool(
    'trace_person_day',
    '追踪一天',
    'Pass exactly one person_query or company. Full day including later trips, checkouts, owned vehicle and weekly visits. Company maps all employees in one call.',
    { ...when, person_query: str, company: str, focus: { ...str, enum: ['day', 'ownership', 'weekly'] } },
    [],
    trace,
  ),
  tool(
    'query_venue_footfall_or_attendance',
    '查询客流与出勤',
    'Live company attendance, venue entries, visitors or transit counts and links',
    { ...when, venue_query: str },
    ['venue_query'],
    venue,
  ),
  tool(
    'query_city_environment',
    '查询环境',
    'Weather, underpass flood level, pumps, trees, cooling and streetlights',
    when,
    [],
    environment,
  ),
  tool(
    'search_city_entities',
    '搜索对象',
    'Find entity keys by name or ID. Optional kind such as person, building or sensor',
    { query: str, kind: str },
    ['query'],
    async (a, ctx) => {
      const kind = String(a.kind ?? '')
        .replace(/^:/, '')
        .toLowerCase();
      const matches = (
        await searchWikiEntities(ctx.pg, String(a.query), ctx.activeVersion, ctx.detail)
      ).filter(
        (v) => !kind || v.entityKey.startsWith(kind + ':') || v.className.toLowerCase() === ':' + kind,
      );
      return result(
        ctx,
        'search_city_entities',
        `找到 ${matches.length} 个匹配对象。`,
        `Found ${matches.length} matches.`,
        { matches },
        matches.map(chip),
      );
    },
  ),
  tool(
    'focus_3d_entity',
    '定位城市对象',
    'Fly to an existing entity key. Set open_wiki to open its dossier',
    { entity_id: str, open_wiki: bool },
    ['entity_id'],
    async (a, ctx) => {
      const item = await findEntity(ctx, String(a.entity_id));
      ctx.scene?.({ type: 'focus', key: item.key, wiki: a.open_wiki === true });
      return result(ctx, 'focus_3d_entity', '已定位 ' + item.zh, 'Focused on ' + item.en, { entity: item }, [
        item,
      ]);
    },
  ),
  tool(
    'highlight_3d_entities',
    '标出多个对象',
    'Highlight up to 16 existing entities or roads on the city map',
    {
      entity_ids: { type: 'array', items: str, maxItems: 16 },
      tone: { ...str, enum: ['traffic', 'route', 'green', 'water'] },
      label: str,
    },
    ['entity_ids'],
    async (a, ctx) => {
      if (
        !Array.isArray(a.entity_ids) ||
        !a.entity_ids.length ||
        a.entity_ids.length > 16 ||
        a.entity_ids.some((id) => typeof id !== 'string' || !id || id.length > 80)
      )
        throw Error('Invalid entity_ids');
      const items = await Promise.all(a.entity_ids.map((id) => findEntity(ctx, id)));
      map(ctx, items, (a.tone ?? 'green') as MapFocus['tone'], undefined, a.label as string | undefined);
      return result(
        ctx,
        'highlight_3d_entities',
        `已标出 ${items.length} 个对象。`,
        `Highlighted ${items.length} objects.`,
        { items },
        items,
      );
    },
  ),
  tool(
    'set_simulation_time',
    '调整城市时间',
    'Set the clock (00:00–23:59) or change playback',
    { time_str: str, day_index: day, playing: bool },
    ['time_str'],
    async (a, ctx) => {
      const t = resolveTime(a, ctx.simTime);
      jump(ctx, t, a.playing === true);
      return result(
        ctx,
        'set_simulation_time',
        `周${'一二三四五六日'[dayOf(t)]} ${formatTime(t)} · ${a.playing ? '播放中' : '已暂停'}`,
        `${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][dayOf(t)]} ${formatTime(t)} · ${a.playing ? 'Playing' : 'Paused'}`,
        { simTime: t, playing: !!a.playing },
      );
    },
  ),
  tool(
    'set_view_mode',
    '切换城市视图',
    'Switch between city and layers view, or change light/dark theme',
    { view: { ...str, enum: ['city', 'layers'] }, theme: { ...str, enum: ['light', 'dark'] } },
    [],
    async (a, ctx) => {
      if (!a.view && !a.theme) throw Error('Missing view or theme');
      ctx.scene?.({
        type: 'view',
        view: a.view as 'city' | 'layers' | undefined,
        theme: a.theme as 'light' | 'dark' | undefined,
      });
      return result(ctx, 'set_view_mode', '已调整视图。', 'View updated.', a);
    },
  ),
  tool(
    'run_vkg_query',
    '运行融合查询',
    'Run a built-in VKG query and display its results',
    { query_id: { ...str, enum: CITY_SEMANTIC_BUNDLES['v1.1'].allowedQueryIds } },
    ['query_id'],
    async (a, ctx) => {
      const id = a.query_id as CityQueryId;
      if (!listPgQueries(ctx.activeVersion, await readPacks(ctx.pg)).some((q) => q.id === id))
        throw Error('Query unavailable');
      const data = await runPgCityQuery(
        ctx.pg,
        id,
        { t: ctx.simTime, detail: ctx.detail, sources: new Set(ctx.sources) },
        ctx.activeVersion,
      );
      ctx.scene?.({ type: 'query', id });
      return result(
        ctx,
        'run_vkg_query',
        `已运行融合查询，返回 ${data.rows.length} 行。`,
        `VKG query returned ${data.rows.length} rows.`,
        { title: data.title, summary: data.summary, rows: data.rows.slice(0, 50) },
        [],
        [],
        data.provenance.executedSql,
      );
    },
  ),
];
