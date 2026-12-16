import { currentLang } from '../i18n/runtime';
import { vehicleAt } from '../lib/city/traffic';
import { vehicleById } from '../lib/city/vehicles';
import { city } from '../lib/geo/city';
import { termIn } from '../lib/geo/names';
import { itinerary, personAt, type LegMode } from '../lib/city/mobility';
import { dayOf, formatTime, timeOfDay } from '../lib/city/time';
import { ensureDayHydrated } from './cityQueriesPg';
import {
  findEntity,
  jump,
  map,
  resolveTime,
  result,
  str,
  tool,
  when,
  type Args,
  type Chip,
  type Insight,
} from './explorationSupport';
import type { ToolContext } from './toolRegistry';

const simTime = { type: 'number', description: 'Absolute simulation seconds. Omit for now.' };
const building = (id: number): Chip => {
  const zh = city.buildings.find((b) => b.id === id)!.name;
  return { key: 'building:' + id, zh, en: termIn(zh, 'en') };
};
const clock = (t: number) => (timeOfDay(t) === 0 ? '24:00' : formatTime(t));
const stamp = (t: number) => ({ simTime: t, dayIdx: dayOf(t), clock: clock(t) });
async function prepare(args: Args, ctx: ToolContext, source: 'hr' | 'mobility') {
  if (!ctx.sources.has(source)) throw Error(source + ' disconnected');
  const t = resolveTime(args, ctx.simTime);
  await ensureDayHydrated(ctx.pg, dayOf(t));
  ctx.signal?.throwIfAborted();
  jump(ctx, t);
  return t;
}

type Identity = { id: string; name_zh: string; name_en: string };
const person = (p: Identity) => ({
  key: 'person:' + p.id,
  zh: p.name_zh ?? '访客 ' + p.id,
  en: p.name_en ?? 'Guest ' + p.id,
});
const counted = (place: Chip, n: number) => ({
  ...place,
  zh: place.zh + ' · ' + n + ' 人',
  en: place.en + ' · ' + n,
});

const occupancySql = `SELECT b.id AS building_id, b.kind, count(DISTINCT v.person_id)::int AS occupancy,
  (array_agg(DISTINCT p.id ORDER BY p.id) FILTER (WHERE $3 AND p.name_zh IS NOT NULL))[1:3] AS sample
  FROM gis.buildings b LEFT JOIN mobility.visits v ON v.venue_key='building:' || b.id
  AND v.day_idx=$1 AND v.sim_time <= $2 AND v.end_time > $2
  LEFT JOIN community.people p ON p.id = v.person_id
  GROUP BY b.id ORDER BY occupancy DESC, b.id`;

async function occupancy(args: Args, ctx: ToolContext) {
  if (
    args.scope === 'workplaces' ||
    args.company ||
    args.scope === 'latest_checkout' ||
    args.scope === 'latest_on_duty'
  )
    return workplaces(args, ctx);
  if (args.building) return occupants(args, ctx);
  const t = await prepare(args, ctx, 'mobility');
  const { rows } = await ctx.pg.query<{
    building_id: number;
    kind: string;
    occupancy: number;
    sample: string[] | null;
  }>(occupancySql, [dayOf(t), t, ctx.detail]);
  const total = rows.reduce((n, b) => n + b.occupancy, 0);
  const top = rows.slice(0, Number(args.limit ?? 5));
  const chips = top.map((b) => building(b.building_id));
  const ranking = top.map((b, i) => ({
    building_id: b.building_id,
    entity_id: chips[i].key,
    name: chips[i][currentLang()],
    category: termIn(b.kind, currentLang()),
    occupancy: b.occupancy,
    ...(ctx.detail ? { people: (b.sample ?? []).map((id) => 'person:' + id) } : {}),
  }));
  map(
    ctx,
    chips.slice(0, 3).map((c, i) => counted(c, top[i].occupancy)),
    'green',
  );
  return result(
    ctx,
    'get_building_occupancy',
    `${clock(t)}，${chips[0].zh}楼内人数最多，共 ${top[0].occupancy} 人。全区 ${rows.length} 栋建筑内共有 ${total} 人。`,
    `At ${clock(t)}, ${chips[0].en} leads with ${top[0].occupancy} people. There are ${total} people inside ${rows.length} buildings.`,
    { ...stamp(t), total, ranking },
    chips,
    chips.map((c, i) => ({ ...c, value: String(top[i].occupancy) })),
    occupancySql,
  );
}

const insideSql = `SELECT DISTINCT p.id,p.name_zh,p.name_en,v.kind,v.sim_time
 FROM mobility.visits v JOIN community.people p ON p.id=v.person_id
 WHERE venue_key=$1 AND day_idx=$2 AND sim_time<=$3 AND end_time>$3 ORDER BY v.sim_time,p.id`;
async function occupants(args: Args, ctx: ToolContext) {
  const place = await findEntity(ctx, String(args.building), ['building']);
  const t = await prepare(args, ctx, 'mobility');
  const { rows } = await ctx.pg.query<Identity & { kind: string; sim_time: number }>(insideSql, [
    place.key,
    dayOf(t),
    t,
  ]);
  map(ctx, [counted(place, rows.length)], 'green');
  const occupants = ctx.detail
    ? rows.map((p) => ({ person: 'person:' + p.id, mode: p.kind, entry: formatTime(p.sim_time) }))
    : undefined;
  return result(
    ctx,
    'get_building_occupancy',
    `${clock(t)}，${place.zh}内共有 ${rows.length} 人。`,
    `At ${clock(t)}, ${rows.length} people are inside ${place.en}.`,
    { ...stamp(t), building: place.key, total: rows.length, ...(occupants ? { occupants } : {}) },
    [place],
    ctx.detail ? rows.map((p) => ({ ...person(p), value: formatTime(p.sim_time) })) : [],
    insideSql,
  );
}

const staffSql = `SELECT c.slug, c.name_zh AS zh, c.name_en AS en, c.building_id, p.id, p.name_zh, p.name_en, w.start_time, w.end_time
  FROM hr.work_sessions w JOIN hr.companies c ON c.id=w.company_id
  JOIN community.people p ON p.id=w.person_id
  WHERE w.day_idx=$1 AND ($3 OR (w.start_time <= $2 AND w.end_time > $2))
    AND ($4::text IS NULL OR c.slug=$4) AND ($5::int IS NULL OR c.building_id=$5)
  ORDER BY c.id,w.start_time,p.id`;
async function workplaces(args: Args, ctx: ToolContext) {
  const latest = args.scope === 'latest_checkout' || args.scope === 'latest_on_duty';
  if (latest && !ctx.detail) throw Error('Privacy aggregate');
  const org = args.company ? await findEntity(ctx, String(args.company), ['company']) : undefined;
  const site = args.building ? await findEntity(ctx, String(args.building), ['building']) : undefined;
  const t = await prepare(args, ctx, 'hr');
  const { rows } = await ctx.pg.query<
    Identity & {
      slug: string;
      zh: string;
      en: string;
      building_id: number;
      start_time: number;
      end_time: number;
    }
  >(staffSql, [
    dayOf(t),
    t,
    args.scope === 'latest_checkout',
    org?.key.split(':')[1] ?? null,
    site ? Number(site.key.split(':')[1]) : null,
  ]);
  if (latest && rows.length) {
    const last = Math.max(...rows.map((p) => p.end_time));
    const ties = rows.filter((p) => p.end_time === last);
    const staff = ties.map(person);
    const places = [...new Set(ties.map((p) => p.building_id).filter(Boolean))].map(building);
    const checkout = clock(last);
    const full = args.scope === 'latest_checkout';
    map(ctx, places, 'green');
    return result(
      ctx,
      'get_building_occupancy',
      `${full ? '全天排班' : clock(t) + ' 在岗人员'}中，最晚签退时间为 ${checkout}，共 ${ties.length} 人。`,
      `Latest checkout for ${full ? 'the entire day' : 'staff on duty at ' + clock(t)} is ${checkout} (${ties.length} people).`,
      {
        ...stamp(t),
        scope: args.scope,
        checkout,
        total: rows.length,
        latest: ties.map((p) => ({
          person: 'person:' + p.id,
          company: 'company:' + p.slug,
          checkIn: formatTime(p.start_time),
          checkout,
        })),
      },
      [...staff, ...places],
      staff.map((p) => ({ ...p, value: checkout })),
      staffSql,
    );
  }
  const groups = [...new Set(rows.map((r) => r.slug))].map((slug) => {
    const staff = rows.filter((r) => r.slug === slug);
    const { zh, en, building_id } = staff[0];
    const company = { key: 'company:' + slug, zh, en };
    const office = building_id ? building(building_id) : undefined;
    return { company, office, staff };
  });
  const pins: Chip[] = [],
    chips: Chip[] = [],
    list: Insight[] = [];
  const companies = groups.map(({ company, office, staff }) => {
    chips.push(company);
    if (office) {
      chips.push(office);
      pins.push(counted(office, staff.length));
    }
    list.push({ ...company, value: String(staff.length), group: office });
    const members = ctx.detail
      ? staff.map((p) => {
          const who = person(p);
          list.push({ ...who, value: clock(p.start_time) });
          return { person: who.key, checkIn: formatTime(p.start_time), checkout: clock(p.end_time) };
        })
      : undefined;
    return {
      company: company.key,
      building: office?.key,
      count: staff.length,
      ...(members ? { members } : {}),
    };
  });
  map(ctx, pins, 'green');
  return result(
    ctx,
    'get_building_occupancy',
    `${clock(t)}，共 ${rows.length} 人在岗，分布在 ${groups.length} 家单位。${ctx.detail ? '姓名右侧为签到时间。' : '切换至明细可查看名单。'}`,
    `At ${clock(t)}, ${rows.length} people are on duty across ${groups.length} employers. ${ctx.detail ? 'Times show check-in.' : 'Switch to Detail for names.'}`,
    { ...stamp(t), total: rows.length, companies },
    chips,
    list,
    staffSql,
  );
}

const peopleSql = `SELECT id,name_zh,name_en FROM community.people
 WHERE lower(id)=$1 OR strpos(lower(name_zh),$1)>0 OR strpos(lower(name_en),$1)>0
 ORDER BY lower(id)=$1 DESC, (lower(name_zh)=$1 OR lower(name_en)=$1) DESC NULLS LAST,
  EXISTS (SELECT 1 FROM community.residents r WHERE r.id=community.people.id) DESC, id LIMIT 12`;
const modes: Record<LegMode, string> = {
  home: '在家',
  work: '工作',
  walk: '步行',
  drive: '驾车',
  ride: '乘车',
  taxi: '乘网约车',
  bus: '乘公交',
  metro: '乘地铁',
  shop: '购物',
  wait: '等候',
  visit: '到访',
  deliver: '配送',
  run: '跑步',
  stroll: '散步',
  event: '参加活动',
};
async function locate(args: Args, ctx: ToolContext) {
  if (!ctx.detail) throw Error('Privacy aggregate');
  const t = await prepare(args, ctx, 'mobility');
  const q = String(args.person)
    .trim()
    .toLowerCase()
    .replace(/^person:/, '');
  if (!q) throw Error('Unknown entity');
  const { rows } = await ctx.pg.query<Identity>(peopleSql, [q]);
  const exact = rows.filter((p) => [p.id, p.name_zh, p.name_en].some((s) => s?.toLowerCase() === q));
  // Generated visitor passes can share the name of one registered resident.
  const residents = exact.filter((p) => /^[PR]\d+$/.test(p.id));
  const candidates = residents.length ? residents : exact.length ? exact : rows;
  if (!candidates.length) throw Error('Unknown entity');
  if (candidates.length > 1) {
    const choices = candidates.map((p) => ({ ...person(p), value: p.id }));
    return result(
      ctx,
      'locate_person',
      '有多位匹配对象，请用编号指定。',
      'Multiple matches. Please use a person ID.',
      { candidates: choices.map((p) => p.key) },
      choices,
      choices,
      peopleSql,
    );
  }
  const p = candidates[0],
    who = person(p);
  const state = personAt(p.id, t);
  if (!state)
    return result(
      ctx,
      'locate_person',
      who.zh + ' 此刻不在街区。',
      who.en + ' is outside the district.',
      { ...stamp(t), person: who.key, position: null },
      [who],
      [],
      peopleSql,
    );
  const { leg, x, y } = state;
  const legs = itinerary(p.id, dayOf(t));
  const index = legs.indexOf(leg);
  const next = legs[index + 1];
  const here = leg.building ? building(leg.building) : undefined;
  const before = legs
    .slice(0, index)
    .reverse()
    .find((l) => l.building)?.building;
  const after = legs.slice(index + 1).find((l) => l.building)?.building;
  const from = !here && before ? building(before) : undefined,
    to = !here && after ? building(after) : undefined;
  const vehicle = leg.vehicle ? await findEntity(ctx, 'vehicle:' + leg.vehicle) : undefined;
  const road = leg.vehicle ? vehicleAt(vehicleById.get(leg.vehicle)!, t)?.edge : undefined;
  const chips = [who, here, from, to, vehicle].filter((v): v is Chip => !!v);
  const describe = (lang: 'en' | 'zh') => {
    const mode = (m: LegMode) => (lang === 'zh' ? modes[m] : m);
    const location = here ? here[lang] : [from?.[lang], to?.[lang]].filter(Boolean).join(' → ');
    const timing = (leg.start % 86400 === 0 ? '00:00' : clock(leg.start)) + '–' + clock(leg.end);
    const following = next
      ? lang === 'zh'
        ? '，接下来将' + mode(next.mode)
        : ' · Next ' + mode(next.mode)
      : '';
    if (here)
      return lang === 'zh'
        ? `${clock(t)}，${who.zh}在${here.zh}${mode(leg.mode)}（${timing}）${following}。`
        : `At ${clock(t)}, ${who.en} is at ${here.en} (${leg.mode}, ${timing})${following}.`;
    return [clock(t), who[lang], location, mode(leg.mode), vehicle?.[lang], timing + following]
      .filter(Boolean)
      .join(' · ');
  };
  map(
    ctx,
    [here ? { key: here.key, zh: who.zh + ' · ' + here.zh, en: who.en + ' · ' + here.en } : who],
    'green',
  );
  return result(
    ctx,
    'locate_person',
    describe('zh'),
    describe('en'),
    {
      ...stamp(t),
      person: who.key,
      position: { x, y },
      mode: leg.mode,
      building: here?.key,
      buildingName: here?.[currentLang()],
      road: road ? 'edge:' + road : undefined,
      origin: from?.key,
      destination: to?.key,
      vehicle: vehicle?.key,
      entry: formatTime(leg.start),
      exit: clock(leg.end),
      next: next?.mode,
    },
    chips,
    [],
    peopleSql,
  );
}

const employeesSql = `SELECT p.id,p.name_zh,p.name_en,c.building_id FROM hr.employment e
  JOIN hr.companies c ON c.id=e.company_id JOIN community.people p ON p.id=e.person_id
  WHERE c.slug=$1 ORDER BY p.id`;
export async function traceCompany(args: Args, ctx: ToolContext) {
  if (!ctx.detail) throw Error('Privacy aggregate');
  if (!ctx.sources.has('hr')) throw Error('HR disconnected');
  const company = await findEntity(ctx, String(args.company), ['company']);
  const t = await prepare(args, ctx, 'mobility');
  const { rows } = await ctx.pg.query<Identity & { building_id: number }>(employeesSql, [
    company.key.split(':')[1],
  ]);
  const office = rows[0]?.building_id ? building(rows[0].building_id) : undefined;
  const people = rows.map((p, i) => ({ ...person(p), color: `hsl(${(190 + i * 137.508) % 360}, 84%, 54%)` }));
  const employees = rows.map((p, i) => ({
    person: people[i].key,
    stops: itinerary(p.id, dayOf(t))
      .filter((l) => l.building)
      .map((l) => 'building:' + l.building),
  }));
  ctx.scene?.({ type: 'map', focus: { tone: 'route', time: t, items: office ? [office] : [], people } });
  const list = people.map((c, i) => ({ ...c, value: String(employees[i].stops.length) }));
  return result(
    ctx,
    'trace_company_people_days',
    `已标出${company.zh}全部 ${people.length} 名员工周${'一二三四五六日'[dayOf(t)]}的行程。颜色对应人员，数字为停留次数。`,
    `Mapped all ${people.length} ${company.en} employees for ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][dayOf(t)]}. Colors identify people. Counts show stops.`,
    { ...stamp(t), company: company.key, employees },
    [company, ...(office ? [office] : []), ...people],
    list,
    employeesSql,
  );
}

export const presenceTools = [
  tool(
    'get_building_occupancy',
    '查询楼内人数与在岗人员',
    'Rank buildings, or filter by building for occupants. For staff select workplaces and filter by building or company. latest_checkout ranks the entire selected day. latest_on_duty ranks only current staff.',
    {
      simTime,
      limit: { type: 'integer', minimum: 1, maximum: 100 },
      building: str,
      company: str,
      dayIdx: { type: 'integer', minimum: 0, maximum: 6 },
      scope: { ...str, enum: ['all', 'workplaces', 'latest_checkout', 'latest_on_duty'] },
    },
    [],
    occupancy,
  ),
  tool(
    'locate_person',
    '定位个人当前位置',
    'Locate a person now by name or ID, including current activity, building or transit and next leg.',
    { person: str, simTime },
    ['person'],
    locate,
  ),
  tool(
    'trace_company_people_days',
    '标出全公司行程',
    'Plot all employees of one company simultaneously on the 3D map. Pass the company name or company:slug.',
    { company: str, ...when },
    ['company'],
    traceCompany,
  ),
];
