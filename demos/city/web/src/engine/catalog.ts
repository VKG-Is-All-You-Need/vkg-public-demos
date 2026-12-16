import {resolveLayer} from '../city/layerFocus';
import { vehicleFix } from '../lib/city/traffic';
import { vehicleById } from '../lib/city/vehicles';
import { currentLang } from '../i18n/runtime';
import { termIn } from '../lib/geo/names';
import { dayOf, formatTime } from '../lib/city/time';
import { ensureDayHydrated } from './cityQueriesPg';
import { wikiInventory, resolveWikiCitations } from './cityWiki';
import {
  bool,
  day,
  jump,
  map,
  resolveTime,
  result,
  str,
  tool,
  type Args,
  type Chip,
} from './explorationSupport';
import type { ToolContext } from './toolRegistry';

const leisure = ['博物馆', 'park', 'lake', '商场', '咖啡馆', '茶室', '商店', '图书馆', '游客中心'];
const publicPlaces = [...leisure, '医院', 'station', 'company', '学校'];
const categories: [RegExp, string[]][] = [
  [/事件|根因|\bevents?\b|root cause/i, ['event']],
  [/时间窗口|timeline|time window/i, ['time']],
  [/预案|工单|\bsop\b|document|ticket/i, ['doc']],
  [/动作|\bactions?\b/i, ['action', 'action-type']],
  [/娱乐|休闲|文化|消费|逛街|leisure|entertainment|venues?/i, leisure],
  [/博物馆|museums?/i, ['博物馆']],
  [/公园|绿地|\bparks?\b/i, ['park', 'lake']],
  [/^湖$|湖滨湖|湖泊|\blakes?\b/i, ['lake']],
  [/咖啡|caf[eé]s?|coffee/i, ['咖啡馆']],
  [/商场|购物|\bmall|shopping/i, ['商场']],
  [/医院|hospitals?/i, ['医院']],
  [/办公|公司|企业|office|compan(?:y|ies)/i, ['company', '办公']],
  [/住宅|小区|residential|residences?/i, ['住宅']],
  [/地铁|站点|metro|stations?/i, ['station']],
  [/建筑|楼宇|buildings?/i, ['building']],
  [/商店|店铺|商户|shops?|merchants?/i, ['merchant']],
  [/图书馆|library/i, ['图书馆']],
  [/树木|乔木|^树$|\btrees?\b/i, ['tree']],
  [/灌木|shrubs?/i, ['shrub']],
  [/路灯|lamps?/i, ['lamp']],
  [/道路|路段|roads?/i, ['edge']],
  [/路口|intersections?/i, ['node']],
  [/传感器|sensors?/i, ['sensor', 'flood_sensor']],
  [/车辆|vehicles?/i, ['vehicle']],
  [/居民|人员|people|persons?/i, ['person']],
  [/泵站|pumps?/i, ['pump']],
  [/救护车|ambulances?/i, ['emergency']],
];
function kinds(text: string) {
  if (/^coffee shops?$/i.test(text)) return ['咖啡馆'];
  const groups = categories.filter(([re]) => re.test(text)).flatMap(([, keys]) => keys);
  return [...new Set(groups)];
}

const sqlFor = (extended: boolean) => `WITH inventory AS (
  ${wikiInventory}
  UNION ALL SELECT key,zh,en,cls FROM gis.urban_index
  ${extended ? "UNION ALL SELECT 'flood_sensor:'||id,name_zh||' '||id,name_en||' '||id,':FloodSensor' FROM hydro_ext.flood_sensors" : ''}
), places AS (
  SELECT i.*, split_part(key,':',1) AS family,
    coalesce(b.kind,split_part(key,':',1)) AS category,
    lower(concat_ws(' ',key,zh,en,cls,b.kind,
      CASE WHEN key='building:10' AND EXISTS(SELECT 1 FROM audit.runtime_meta WHERE runtime_meta.key='active_packs' AND value::jsonb ? 'er_capacity_api')
        THEN '急诊余床 急诊承载 hospital beds emergency capacity ercapacity'
        WHEN key='edge:14' AND EXISTS(SELECT 1 FROM audit.runtime_meta WHERE runtime_meta.key='active_packs' AND value::jsonb ? 'tidal_hotspot_view')
        THEN '潮汐负荷热区 潮汐热区 rush-hour hotspot tidalhotspot' END,s.category_zh,s.category_en,s.id,c.id,p.role_zh,p.role_en,v.kind,v.role)) AS terms
  FROM inventory i
  LEFT JOIN gis.buildings b ON key='building:'||b.id
  LEFT JOIN commerce.shops s ON key='merchant:'||s.slug
  LEFT JOIN hr.companies c ON key='company:'||c.slug
  LEFT JOIN community.people p ON key='person:'||p.id
  LEFT JOIN traffic.vehicles v ON key='vehicle:'||v.id
), hits AS (
  SELECT *, CASE WHEN lower(key)=$3 OR lower(split_part(key,':',2))=$3 THEN 0
    WHEN lower(zh)=$3 OR lower(en)=$3 THEN CASE WHEN family='person' AND key LIKE 'person:N%' THEN 2 ELSE 1 END
    WHEN $3<>'' AND strpos(terms,$3)>0 THEN 2 ELSE 3 END AS priority
  FROM places WHERE (cardinality($4::text[])=0 OR category=ANY($4) OR family=ANY($4))
), ranked AS (
  SELECT *,min(priority) OVER () AS best FROM hits WHERE priority<=1 OR
    (priority=2 AND cardinality($5::text[])=0 AND strpos($3,':')=0) OR category=ANY($5) OR family=ANY($5)
)
SELECT key,zh,en,category,count(*) OVER ()::int AS total FROM ranked
WHERE priority=best OR (best>1 AND (cardinality($5)>0 OR priority=2))
ORDER BY priority, array_position($5,category), family, length(key), key LIMIT 100`;

export async function searchCatalog(ctx: ToolContext, args: Args) {
  const raw = String(args.query ?? '')
    .trim()
    .toLowerCase();
  const q = /^\d+$/.test(raw) ? 'building:' + raw : raw;
  const cat = String(args.category ?? '')
    .trim()
    .toLowerCase();
  const filter = cat && cat !== 'all' ? kinds(cat) : [];
  if (cat && cat !== 'all' && !filter.length) filter.push(cat);
  const browse = !q || /^(all|全部|所有|目录|城市|catalog|city|places|.*有哪些地方|.*场所)$/.test(q);
  let fallback = browse ? (filter.length ? filter : publicPlaces) : q.includes(':') ? [] : kinds(q);
  if (/^(预案|sop|工单|ticket|根因|root cause)$/i.test(q)) fallback = [];
  const keyword =
    (
      { 预案: 'sop', 工单: 'ticket', 根因: 'rootcauseevent', 'root cause': 'rootcauseevent' } as Record<
        string,
        string
      >
    )[q] ?? q;
  const sql = sqlFor(ctx.activeVersion === 'v1.1');
  const data = await ctx.pg.query<Chip & { category: string; total: number }>(sql, [
    ['person:*'],
    ctx.detail,
    browse ? '' : keyword,
    filter,
    fallback,
  ]);
  const hits = data.rows;
  const total = hits[0]?.total ?? 0;
  const labels: Record<string, [string, string]> = {
    event:['事件','Event'],doc:['文档','Document'],time:['时间窗口','Time window'],action:['动作执行','Action execution'],'action-type':['动作','Action type'],
    park: ['公园', 'Park'],
    lake: ['湖泊', 'Lake'],
    station: ['地铁站', 'Station'],
    company: ['企业', 'Company'],
    merchant: ['商户', 'Shop'],
  };
  const grouped = new Map<string, number>();
  for (const h of hits) grouped.set(h.category, (grouped.get(h.category) ?? 0) + 1);
  const categoryName = (k: string, lang: 'zh' | 'en') =>
    labels[k]?.[lang === 'zh' ? 0 : 1] ?? termIn(k, lang);
  const summary = (lang: 'zh' | 'en') => {
    const zh = lang === 'zh';
    if (!total)
      return zh
        ? '此关键词没有匹配结果，可换用类别或完整名称。'
        : 'No keyword matches. Try a category or full name.';
    const counts = [...grouped]
      .map(([k, n]) => {
        const label = categoryName(k, lang);
        return (zh ? label : label.charAt(0).toUpperCase() + label.slice(1)) + ' ' + n;
      })
      .join(' · ');
    const heading = zh ? `找到 ${total} 个对象` : `${total} ${total === 1 ? 'match' : 'matches'}`;
    return total > hits.length
      ? heading + (zh ? '，展示前 100 个。' : ' · First 100 shown.')
      : heading + ' · ' + counts;
  };
  const matches = hits.map((h) => ({
    entity_id: h.key,
    name: h[currentLang()],
    category: categoryName(h.category, currentLang()),
  }));
  return { hits, total, sql, summary, matches };
}

async function search(args: Args, ctx: ToolContext) {
  const { hits, total, sql, summary, matches } = await searchCatalog(ctx, args);
  if (hits.length) map(ctx, hits.slice(0, 24), 'green');
  return result(ctx, 'search_entities', summary('zh'), summary('en'), { total, matches }, hits, hits, sql);
}

async function locate(args: Args, ctx: ToolContext) {
  const layer = resolveLayer(String(args.query ?? ''));
  if (layer !== undefined) {
    ctx.scene?.({ type: 'solo', layer });
    return result(
      ctx,
      'locate_on_map',
      layer ? '只看第' + layer + '层' : '显示全部 4 层',
      layer ? 'Showing only layer ' + layer : 'Showing all four layers',
      { layer },
      [],
      [],
    );
  }
  const keys = args.entityKeys ?? [];
  if (
    !Array.isArray(keys) ||
    keys.length > 32 ||
    keys.some((k) => typeof k !== 'string' || !k.trim() || k.length > 80)
  )
    throw Error('Invalid entityKeys');
  const t = resolveTime(args, ctx.simTime);
  await ensureDayHydrated(ctx.pg, dayOf(t));
  const items = new Map<string, Chip>();
  if (keys.length) {
    const known = await resolveWikiCitations(ctx.pg, ctx.activeVersion, ctx.detail, keys);
    for (const key of keys) {
      const c = known.get(key.trim().toLowerCase());
      if (!c || c.key.toLowerCase() !== key.trim().toLowerCase()) throw Error('Unknown entity');
      items.set(c.key, c);
    }
  }
  if (args.query) {
    const { hits } = await searchCatalog(ctx, args);
    for (const c of hits.slice(0, 32)) items.set(c.key, c);
  }
  const chips = [...items.values()];
  if (!chips.length && args.dayIdx === undefined && args.simTime === undefined && !args.query)
    throw Error('Missing map target or time');
  ctx.signal?.throwIfAborted();
  jump(ctx, t);
  if (chips.length) {
    map(ctx, chips, 'green');
    if (args.openWiki === true) ctx.scene?.({ type: 'focus', key: chips[0].key, wiki: true });
  }
  const fixes = chips
    .filter((c) => c.key.startsWith('vehicle:'))
    .map((c) => {
      const fix = vehicleFix(vehicleById.get(c.key.split(':')[1])!, t);
      return { key: c.key, live: !!fix?.live, observed: fix ? formatTime(fix.time) : null };
    });
  const day = dayOf(t);
  const time = formatTime(t);
  return result(
    ctx,
    'locate_on_map',
    `周${'一二三四五六日'[day]} ${time} · 匹配 ${chips.length} 个对象。`,
    `${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][day]} ${time} · ${chips.length} ${chips.length === 1 ? 'match' : 'matches'}.`,
    { simTime: t, entityKeys: chips.map((c) => c.key), fixes },
    chips,
    chips.length > 1 ? chips : [],
  );
}

export const catalogTools = [
  tool(
    'search_entities',
    '检索城市目录',
    'Search the entire city by ID, name or category. Empty query or all browses venues. Try leisure, museum, cafe, park, mall, company, residential, station, tree or building. Highlights matches.',
    { query: str, category: str },
    [],
    search,
  ),
  tool(
    'locate_on_map',
    '按时间定位',
    'Jump to any day or second and map one or many entities. Use absolute simTime, or seconds since midnight with dayIdx. Optionally open the primary Wiki.',
    {
      entityKeys: { type: 'array', items: str, maxItems: 32 },
      query: str,
      dayIdx: day,
      simTime: { type: 'number' },
      openWiki: bool,
    },
    [],
    locate,
  ),
];
