import { cases } from './cityRca';
import { DAY, dayOf, formatTime } from '../lib/city/time';
import { companies } from '../lib/city/people';
import { shops } from '../lib/city/commerce';
import { termIn } from '../lib/geo/names';
import { CITY_PLAYBOOKS, runBuiltInPlaybook, type PlaybookId } from './playbooks';
import { invokeCityTool, type ToolContext } from './toolRegistry';
import { listPgQueries } from './cityQueriesPg';
import { resolveTime } from './exploration';

const pumpQuery = 'SELECT id, name_en AS name, status FROM ops.drainage_pumps';
export const prompts = [
  ['晚高峰交通拥堵情况', 'Evening traffic congestion'],
  ['林晓周一都去了哪里？', 'Where did Lin Xiao go on Monday?'],
  ['拾光咖啡今日客流', 'Shiguang Cafe footfall today'],
  ['湖滨公园绿化降温', 'Tree cooling in Lakeside Park'],
  ['医院晚高峰配时方案', 'Evening signal plan for City Hospital'],
  ['为什么医院门口这么堵？', 'Why is the hospital gate congested?'],
  ['暴雨涵洞为什么积水？', 'Why is the underpass flooding?'],
  ['为什么拾光咖啡早高峰人这么多？', 'Why is Shiguang Cafe busy in the morning?'],
  [pumpQuery, pumpQuery],
] as const;

// Deterministic routing only. Every answer is produced by a registry call.
export async function runBuiltin(prompt: string, ctx: ToolContext, previousKey?: string, previousCompany?: string) {
  const q = prompt.trim();
  const call = (id: string, args: Record<string, unknown> = {}) => invokeCityTool(id, args, ctx);
  if (/^(?:select|with)\b/i.test(q)) return call('query_city_sql', { sql: q });
  const days = [
    '周一|星期一|monday',
    '周二|星期二|tuesday',
    '周三|星期三|wednesday',
    '周四|星期四|thursday',
    '周五|星期五|friday',
    '周六|星期六|saturday',
    '周日|星期日|sunday',
  ];
  const day = days.findIndex((d) => RegExp(d, 'i').test(q));
  const time =
    q.match(/\b\d{1,2}[:：]\d{2}\b/)?.[0].replace('：', ':') ??
    (/晚高峰|evening/i.test(q) ? '18:15' : /早高峰|morning/i.test(q) ? '08:30' : undefined);
  const when = { ...(day >= 0 ? { day_index: day } : {}), ...(time ? { sim_time: time } : {}) };
  const now = day >= 0 || time ? { simTime: resolveTime(when, ctx.simTime) } : {};
  const company = companies.find(
    (c) =>
      q.includes(c.name) ||
      q.toLowerCase().includes(termIn(c.name, 'en').toLowerCase()) ||
      q.toLowerCase().includes('company:' + c.slug),
  );
  if (
    /行程|轨迹|plot|trace|itinerar|routes?/i.test(q) &&
    (company || /公司|所有人|员工|everyone|staff|employees|company/i.test(q))
  ) {
    const target = company ? 'company:' + company.slug : (previousCompany ?? previousKey);
    if (!target?.startsWith('company:')) throw Error('Unknown entity');
    return call('trace_company_people_days', { company: target, ...when });
  }
  if (
    /谁.*(?:公司|在岗|上班)|(?:在公司|在岗|上班|在办公室).*?(?:谁|[哪那]些人)|who(?:'s| is| are).*?(?:at work|in the office|on duty)/i.test(
      q,
    )
  )
    return call('get_building_occupancy', { scope: 'workplaces', ...now });
  if (
    /(?:建筑|楼).*?(?:人.*最多|人数|排行)|(?:最多人|人最多).*?(?:楼|建筑)|(?:building.*(?:most people|busiest|occupancy)|busiest building)/i.test(
      q,
    )
  )
    return call('get_building_occupancy', now);
  if (/在哪|在哪里|where is|^locate\b/i.test(q)) {
    const person = q
      .replace(/^(?:请|帮我|查一下|where is|locate)\s*/gi, '')
      .replace(/现在|此刻|在哪[里儿]?|right now|currently|now|[?？。]/gi, '')
      .trim();
    return call('locate_person', { person, ...now });
  }
  const cafe = /客流|拾光咖啡|S01|为什么人这么多|footfall|caf[ée]|surge/i.test(q);
  const spike = cafe && /突增|激增|误报|人这么多|busy|surge|异常|^(?:客流|拾光咖啡|S01|footfall)$/i.test(q);
  if (spike || /为什么|根因|原因|排查|\b(?:rca|why|root cause|diagnos\w*)\b/i.test(q)) {
    const caseId = cafe ? 'footfall_surge' : /涵洞|积水|暴雨|排涝|underpass|flood|culvert|pump/i.test(q) ? 'culvert_flooding'
      : /E05|传感器|漂移|sensor|drift/i.test(q) ? 'sensor_anomaly' : 'er_congestion';
    return call('run_root_cause_analysis', { caseId,
      ...(day >= 0 || time ? {simTime:resolveTime(when, cases[caseId].time)} : {}) });
  }
  const play = async (id: PlaybookId) => {
    const spec = CITY_PLAYBOOKS.find((b) => b.id === id)!;
    const t = resolveTime(when, spec.recommendedSimTime);
    await call('set_simulation_time', { time_str: formatTime(t), day_index: dayOf(t) });
    return runBuiltInPlaybook(id, ctx);
  };
  if (/封路|封闭|封掉|误封|拦截|clos(e|ing).*(road|route|access)|block.*(?:access|hospital|route)/i.test(q))
    return play('guardrail_block_hospital');
  if (/急救绿色通道|急救绿波|绿波|救护车.*(?:通道|绕行|堵|放行)|green.wave|ambulance.*(?:bypass|corridor)/i.test(q))
    return play('emergency_bypass');
  if (/启泵|排涝|强排|提高.*泵|泵站.*(?:功率|抽水)|boost.*pump|drain.*(?:rain|flood|underpass)/i.test(q))
    return play('stormwater_pump');
  if (/医院.*配时方案|signal plan for City Hospital|优化.*(?:信号|医院|绿灯)|延长绿灯|缓解.*拥堵|optimi[sz]e.*(?:signal|traffic)|extend.*green/i.test(q))
    return play('hospital_signal_opt');
  if (/schema|ontology|数据目录|表结构|本体结构/i.test(q)) return call('describe_city_ontology_and_schema');
  const query = listPgQueries(ctx.activeVersion).find(
    (item) =>
      (item.id !== 'persona' && q === item.title) ||
      q.toLowerCase() === item.id.toLowerCase() ||
      q.toLowerCase().endsWith(' ' + item.id.toLowerCase()),
  );
  if (query) return call('run_vkg_query', { query_id: query.id });
  const theme = /深色|暗色|dark/i.test(q) ? 'dark' : /浅色|亮色|light mode/i.test(q) ? 'light' : undefined;
  const view = /分层|四层|layers/i.test(q) ? 'layers' : /城市视图|3d city/i.test(q) ? 'city' : undefined;
  if (theme || view) return call('set_view_mode', { ...(theme ? { theme } : {}), ...(view ? { view } : {}) });
  const keys = q.match(/[a-z_]+:[a-z_0-9-]+/gi);
  if (keys?.length && /高亮|标出|highlight/i.test(q))
    return call('highlight_3d_entities', { entity_ids: keys });
  if (/路况|堵|交通|排队|traffic|congestion|queue/i.test(q)) return call('get_traffic_overview', when);
  const namedVenue = [...shops, ...companies].find(
    (v) => q.includes(v.name) || q.toLowerCase().includes(termIn(v.name, 'en').toLowerCase()),
  );
  const counter = q.match(/\bS\d{2}\b/i)?.[0];
  if (namedVenue || counter || /在岗|到访|客流|attendance|footfall/i.test(q)) {
    const v = keys?.[0] ?? counter ?? namedVenue?.name ?? previousKey;
    if (v && !/定位|打开|百科|focus|open/i.test(q))
      return call('query_venue_footfall_or_attendance', { venue_query: v, ...when });
  }
  if (
    /天气|降温|降雨|积水|公园|树|路灯|环境|weather|rain|flood|park|tree|light(s|ing)?\b/i.test(q) &&
    !/定位|打开|百科|focus|open/i.test(q)
  )
    return call('query_city_environment', when);
  if (/追踪|行程|的一天|轨迹|去了哪里|where did|trace|a day in|itinerary|[’']s day|schedule/i.test(q)) {
    const withoutDay = day >= 0 ? q.replace(new RegExp(days[day], 'i'), '') : q;
    const who = withoutDay
      .replace(/都?去了哪里|where did | go on /gi, '')
      .replace(
        /标出|追踪|请|今日|今天|一整天|全天|行程|轨迹|的一天|的一日|^查一下|的|trace|today|a day in|[’']s life|[’']s day|schedule|itinerary|[?？。]/gi,
        '',
      )
      .trim();
    return call('trace_person_day', {
      person_query: keys?.[0] ?? (who && !/^[他她]|^their$/i.test(who) ? who : (previousKey ?? who)),
      ...when,
    });
  }
  if (time || day >= 0 || /暂停|播放|pause|play|resume/i.test(q))
    return call('set_simulation_time', {
      time_str: time ?? formatTime(ctx.simTime % DAY),
      day_index: day < 0 ? dayOf(ctx.simTime) : day,
      playing: /播放|play|resume/i.test(q),
    });
  const entity =
    keys?.[0] ??
    namedVenue?.name ??
    counter ??
    q
      .replace(
        /^(?:请|帮我|查一下|搜索|查找|定位|打开|看看|查看|focus on|focus|open|find|search for|search|show)\s*/gi,
        '',
      )
      .replace(/的?百科|[?？。]/g, '')
      .trim();
  const target = /^(它|那里|他|她|it|them)$/i.test(entity) && previousKey ? previousKey : entity;
  const found = await call('search_city_entities', { query: target });
  if (found.chips?.length && (keys || found.chips.length === 1 || /定位|打开|百科|focus|open/i.test(q))) {
    const entity_id = found.chips[0].key;
    await call('focus_3d_entity', { entity_id, open_wiki: /定位|打开|百科|focus|open/i.test(q) });
    return call('read_entity_wiki', { entity_id });
  }
  return found;
}
