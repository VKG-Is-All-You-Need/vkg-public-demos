import { city } from '../lib/geo/city';
import { termIn } from '../lib/geo/names';
import { companies } from '../lib/city/people';
import { dayOf, timeOfDay } from '../lib/city/time';
import type { ToolContext } from './toolRegistry';
import { resolveTime, type Args } from './explorationSupport';

export type Referents = {
  person?: string;
  building?: string;
  company?: string;
  roster?: boolean;
  search?: string;
};
export type Lookup = { id: string; args: Args };
const days = [
  '周一|星期一|monday',
  '周二|星期二|tuesday',
  '周三|星期三|wednesday',
  '周四|星期四|thursday',
  '周五|星期五|friday',
  '周六|星期六|saturday',
  '周日|星期日|sunday',
];
export function parseWhen(q: string) {
  const day = days.findIndex((d) => RegExp(d, 'i').test(q));
  const time =
    q.match(/\b\d{1,2}[:：]\d{2}\b/)?.[0].replace('：', ':') ??
    (/晚高峰|evening/i.test(q) ? '18:15' : /早高峰|morning/i.test(q) ? '08:30' : undefined);
  const text = (day < 0 ? q : q.replace(new RegExp(days[day], 'i'), ''))
    .replace(/\b\d{1,2}[:：]\d{2}\b/, '')
    .trim();
  return {
    day,
    time,
    text,
    when: { ...(day >= 0 ? { day_index: day } : {}), ...(time ? { sim_time: time } : {}) },
  };
}

// Only high-confidence read intents are handled locally. No model-generated
// action or write is substituted when the provider skips retrieval.
export function retrievalIntent(prompt: string, ctx: ToolContext): Lookup | undefined {
  const q = prompt.trim().replace(/[?？。!！]+$/, '');
  if (/^(?:select|with)\b/i.test(q)) return { id: 'query_city_sql', args: { sql: q } };
  const { day, time, text, when } = parseWhen(q);
  const prior = ctx.referents ?? {};
  const whenAsked = day >= 0 || !!time;
  const now = whenAsked ? { simTime: resolveTime(when, ctx.simTime) } : {};
  const match = (name: string) =>
    q.includes(name) || q.toLowerCase().includes(termIn(name, 'en').toLowerCase());
  const b = city.buildings.find((b) => match(b.name));
  const c = companies.find((c) => match(c.name));
  const place = /全市|所有公司|全城|citywide|all companies/i.test(q)
    ? undefined
    : b
      ? 'building:' + b.id
      : c
        ? 'company:' + c.slug
        : (ctx.selectedEntity ?? prior.building ?? prior.company);
  const filter = place?.startsWith('building:')
    ? { building: place }
    : place?.startsWith('company:')
      ? { company: place }
      : {};
  const person = ctx.selectedEntity?.startsWith('person:') ? ctx.selectedEntity : prior.person;
  if (
    /最晚.*(?:下班|签退)|(?:下班|签退).*最晚|latest (?:check.?out|departure)|(?:leaves?|check(?:s|ed)? out|finish(?:es|ed)?).*last/i.test(
      q,
    )
  ) {
    const current =
      /在岗|这批|这些|currently|on duty/i.test(q) ||
      (prior.roster && !/全天|全部|全日|whole day|all shifts/i.test(q));
    return {
      id: 'get_building_occupancy',
      args: { ...now, ...filter, scope: current ? 'latest_on_duty' : 'latest_checkout' },
    };
  }
  if (
    /(?:建筑|楼).*?(?:人.*最多|人数排行)|(?:最多人|人最多).*?(?:楼|建筑)|building.*(?:most people|busiest|occupancy)|busiest building/i.test(
      q,
    )
  )
    return { id: 'get_building_occupancy', args: now };
  if (
    /里面.*(?:员工|职工|人员|谁|人)|(?:哪些|那些|有谁).*?(?:员工|在岗)|谁.*(?:在岗|上班)|(?:在公司|在岗|上班|在办公室).*?(?:谁|[哪那]些人)|who.*(?:at work|in the office|on duty|works there|inside)|staff.*(?:there|inside)|which employees/i.test(
      q,
    )
  ) {
    const scoped = b || c || /里面|那里|该|此|there|inside|these/i.test(q);
    const staff = /员工|职工|在岗|公司|上班|办公室|work|staff|office|on duty|employees/i.test(q);
    return {
      id: 'get_building_occupancy',
      args: { ...now, ...(scoped ? filter : {}), scope: staff ? 'workplaces' : 'all' },
    };
  }
  if (
    /^(?:请|帮我|带我看看|跳到|跳转到|定位|打开|地图|locate|jump to|take me to|show on map)|下班时的位置/i.test(
      text,
    ) &&
    /定位|带我看看|下班时的位置|跳到|跳转到|locate|jump to|take me to|show on map/i.test(q)
  ) {
    const query = text
      .replace(
        /\band\b|跳到|跳转到|带我看看|定位|请|帮我|下班时的位置|的位置|打开|在地图上|jump to|locate|take me to|show on map|\bat\b/gi,
        ' ',
      )
      .trim();
    const target = /^(他|她|这人|him|her)$/i.test(query) ? person : query;
    return {
      id: 'locate_on_map',
      args: {
        ...(target ? { query: target } : {}),
        ...(whenAsked ? { dayIdx: dayOf(now.simTime!), simTime: timeOfDay(now.simTime!) } : {}),
        openWiki: !/所有|全部|各个|^咖啡[馆厅]?$|\ball\b|caf[eé]s|coffee shops/i.test(query),
      },
    };
  }
  const namedCheckout =
    text.match(/^(.+?)(?:今天|今日)?(?:几点|什么时候|何时)(?:下班|签退)$/) ??
    text.match(/^what time (?:does|did|will) (.+?) (?:leave|get off work|check out)/i);
  if (namedCheckout) {
    const who = /^(他|她|这人|he|she)$/i.test(namedCheckout[1]) ? person : namedCheckout[1];
    if (!who) throw Error('Unknown entity');
    return { id: 'trace_person_day', args: { person_query: who, ...when } };
  }
  if (
    /有车|拥有.*车|名下.*车|最常去|常去哪里|own.*(?:vehicle|car)|have a car|most (?:often|frequent)|frequent.*visit/i.test(
      q,
    )
  ) {
    const raw = text
      .replace(/(?:除了|除|最常去|常去哪里|有车|拥有|名下).*$/, '')
      .replace(/^(?:does|where does|what does)\s+/i, '')
      .replace(/\s+(?:own|have|visit|go|frequent)\b.*/i, '')
      .trim();
    const who = /^(他|她|这人|这个人|he|she|they|him|her|their)?$/i.test(raw) ? person : raw;
    if (!who) throw Error('Unknown entity');
    return {
      id: 'trace_person_day',
      args: { ...when, person_query: who, focus: /有车|车|vehicle|car/i.test(q) ? 'ownership' : 'weekly' },
    };
  }
  if (
    /(?:这人|这个人|他|她|\b(?:his|her|their|this person)\b).*(?:行程|一天|轨迹|day|itinerary|schedule)/i.test(
      q,
    )
  ) {
    if (!person) throw Error('Unknown entity');
    return { id: 'trace_person_day', args: { ...when, person_query: person } };
  }
  if (
    !c &&
    /(?:的一天|一天的行程|的行程|的轨迹|['’]s (?:day|itinerary|schedule))$/i.test(text) &&
    !/全体|所有人|公司|员工/.test(q)
  ) {
    const name = text
      .replace(/^(?:显示|请|查看|标出|追踪|show|trace)\s*/i, '')
      .replace(/(?:的一天|一天的行程|的行程|的轨迹|['’]s (?:day|itinerary|schedule))$/i, '')
      .trim();
    if (name) return { id: 'trace_person_day', args: { person_query: name, ...when } };
  }
  if (
    /(?:现在|此刻)?在哪|where is/i.test(q) &&
    !b &&
    !c &&
    !/公园|博物馆|博物院|咖啡|商场|park|museum|mall|cafe/i.test(q)
  ) {
    const who = text
      .replace(/^(?:请|帮我|查一下|where is)\s*/gi, '')
      .replace(/现在|此刻|在哪[里儿]?|right now|currently|now/gi, '')
      .trim();
    return {
      id: 'locate_person',
      args: { person: /^(他|她|这人|he|she)$/i.test(who) ? (person ?? who) : who, ...now },
    };
  }
  if (/你看看名字|看看名称|show.*names/i.test(q))
    return { id: 'search_entities', args: { query: prior.search ?? 'leisure' } };
  if (
    !/客流|为什么|拥堵|降温|天气|绿化|打卡|footfall|why|busy|cooling|traffic|itinerar|行程|hospital gate/i.test(
      q,
    ) &&
    /娱乐|休闲|文化|消费|逛街|博物馆|图书馆|公园|绿地|人工湖|湖滨湖|咖啡|商场|购物|住宅|小区|地铁|站点|leisure|entertainment|museum|park\b|lake\b|coffee|caf[eé]|mall\b|shopping|residential|metro|venues?/i.test(
      q,
    )
  ) {
    return { id: 'search_entities', args: { query: b ? 'building:' + b.id : q } };
  }
}
