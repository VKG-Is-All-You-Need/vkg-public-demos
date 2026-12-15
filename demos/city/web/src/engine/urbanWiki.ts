import type { PgRuntime } from 'vkg-browser-runtime/pgRuntime';
import { timeOfDay } from '../lib/city/time';
import type { SourceId } from '../lib/city/sources';
import type { UrbanSelection } from '../lib/city/urban';
import type { WikiFactRow, WikiLinkItem, WikiSearchItem } from './cityWiki';
import type { EntityTimeSeriesResult } from './cityQueriesPg';
import { urbanSeries } from './urbanSeries';

interface UrbanTitle {
  key: string;
  zh: string;
  en: string;
  cls: string;
}

export async function searchUrban(pg: PgRuntime, q: string): Promise<WikiSearchItem[]> {
  const { rows } = await pg.query<UrbanTitle>(`
    WITH by_role AS (
      SELECT *, row_number() OVER (
        PARTITION BY cls, split_part(split_part(zh, ' · ', 2), ' ', 1)
        ORDER BY key = $1 DESC, length(key), key
      ) AS within_role
      FROM gis.urban_index
      WHERE CASE WHEN $1 IN ('tree', '树', '树木') THEN cls = ':UrbanTree'
        ELSE strpos(lower(key || ' ' || zh || ' ' || en || ' ' || cls), $1) > 0 END
    ), matches AS (
      SELECT *, row_number() OVER (PARTITION BY cls ORDER BY key = $1 DESC, within_role, length(key), key) AS rank
      FROM by_role
    )
    SELECT * FROM matches WHERE rank <= 5
    ORDER BY key = $1 DESC, rank, CASE cls WHEN ':Park' THEN 0 WHEN ':WaterBody' THEN 1
      WHEN ':UrbanTree' THEN 2 ELSE 3 END, key LIMIT 8`, [q]);
  return rows.map(({ key, zh, en, cls }) => ({
    entityKey: key, titleZh: zh, titleEn: en, className: cls, minVersion: 'v1.0',
  }));
}

const relation: Record<string, [string, string]> = {
  edge: ['沿线道路', 'Road'], node: ['站点路口', 'Intersection'],
  sensor: ['邻近传感器', 'Nearby sensor'], weather: ['气象参考', 'Weather'],
  tree: ['乔木', 'Tree'], shrub: ['灌木', 'Shrub'], lamp: ['照明', 'Lighting'],
  lake: ['水体', 'Water'], park: ['公园', 'Park'], pump: ['排涝', 'Drainage'],
  station: ['地铁', 'Metro'], stop: ['公交', 'Bus'],
};

export async function urbanLinks(pg: PgRuntime, key: string, previousKey = '') {
  // Keep the asset we just visited within each group’s three-link budget.
  const { rows } = await pg.query<UrbanTitle & { reverse: boolean }>(`
    WITH links AS (
      SELECT CASE WHEN dst = $1 THEN src ELSE dst END AS key, dst = $1 AS reverse
      FROM gis.urban_links WHERE src = $1 OR dst = $1
    ), ranked AS (
      SELECT *, row_number() OVER (PARTITION BY split_part(key, ':', 1)
        ORDER BY key = $2 DESC, length(key), key) AS rank FROM links
    ), titles AS (
      SELECT key, zh, en FROM gis.urban_index
      UNION ALL SELECT 'edge:' || id, name_zh, name_en FROM gis.roads
      UNION ALL SELECT 'node:' || id, name_zh, name_en FROM gis.intersections
      UNION ALL SELECT 'sensor:' || id, id, id FROM iot.devices
      UNION ALL SELECT 'pump:' || id, name_zh, name_en FROM ops.drainage_pumps
    )
    SELECT key, zh, en, reverse FROM ranked JOIN titles USING (key) WHERE rank <= 3
    ORDER BY key = $2 DESC, rank, key`, [key, previousKey]);
  const outgoing: WikiLinkItem[] = [];
  const incoming: WikiLinkItem[] = [];
  for (const row of rows) {
    const [relationZh, relationEn] = relation[row.key.split(':')[0]];
    (row.reverse ? incoming : outgoing).push({
      targetKey: row.key, labelZh: row.zh, labelEn: row.en, relationZh, relationEn,
    });
  }
  return { outgoing, incoming };
}

export async function urbanWiki(
  pg: PgRuntime, sel: UrbanSelection, ts: EntityTimeSeriesResult, t: number, sources: ReadonlySet<SourceId>,
) {
  const title = (await pg.query<UrbanTitle>('SELECT * FROM gis.urban_index WHERE key = $1', [ts.entityId])).rows[0];
  if (!title) throw new Error('Unknown urban asset ' + ts.entityId);
  const facts: WikiFactRow[] = [];
  const fact = (source: SourceId, labelZh: string, labelEn: string, valueZh: string, valueEn = valueZh) =>
    facts.push({ source, connected: sources.has(source), labelZh, labelEn, valueZh, valueEn });
  let secondary: EntityTimeSeriesResult | undefined;
  let trendSource: SourceId = 'weather';
  if (sel.type === 'tree' || sel.type === 'shrub') {
    const { rows: [a] } = await pg.query<{
      dbh_cm: number; height_m: number; radius_m: number; planted: number;
      healthy: boolean; drip: boolean; sensor_id: string; humidity: number | null;
    }>(`SELECT p.*, r.humidity FROM gis.plantings p LEFT JOIN iot.env_readings r
      ON p.sensor_id = r.device_id AND r.sim_time = $3
      WHERE p.kind = $1 AND p.id = $2`, [sel.type, sel.id, Math.floor(t / 1800) * 1800]);
    const moisture = await urbanSeries(pg, ts.entityId, t, 'soil_moisture_pct');
    fact('weather', '估算土壤含水率', 'Est. soil moisture', moisture.currentValue?.toFixed(1) + '%');
    fact('gis', '树高 · 冠幅半径', 'Height · radius', a.height_m + ' m · ' + a.radius_m + ' m');
    fact('gis', '胸径 · 栽植年份', 'DBH · planted', a.dbh_cm + ' cm · ' + a.planted);
    fact('gis', '健康 · 灌溉', 'Health · irrigation',
      (a.healthy ? '健康' : '需巡检') + (a.drip ? ' · 滴灌' : ' · 人工浇灌'),
      (a.healthy ? 'Healthy' : 'Inspect') + (a.drip ? ' · Drip' : ' · Manual'));
    const kg = (a.dbh_cm * a.radius_m * (a.healthy ? 0.32 : 0.23)).toFixed(1);
    fact('gis', '估算年固碳量', 'Est. annual uptake', kg + ' kg CO₂/年', kg + ' kg CO₂/yr');
    fact('iot', '空气湿度', 'Humidity',
      a.humidity === null ? '离线' : a.humidity + '%', a.humidity === null ? 'Offline' : a.humidity + '%');
    facts.at(-1)!.labelLink = { targetKey: 'sensor:' + a.sensor_id, labelZh: a.sensor_id,
      labelEn: a.sensor_id, relationZh: '邻近传感器', relationEn: 'Nearby sensor' };
  } else if (sel.type === 'lamp') {
    trendSource = 'iot';
    const { rows: [a] } = await pg.query<{ rated_watts: number; power_w: number }>(
      `SELECT rated_watts, power_w::float8 FROM gis.street_lights l JOIN iot.lamp_readings r ON l.id = r.lamp_id
       WHERE l.id = $1 AND second_of_day = $2`, [sel.id, Math.floor(timeOfDay(t) / 600) * 600]);
    fact('iot', '实时功率', 'Power draw', a.power_w.toFixed(1) + ' W');
    fact('gis', '额定功率', 'Rated power', a.rated_watts + ' W');
    fact('iot', '照明策略', 'Schedule', '17:30 渐亮 · 22:00 调暗', 'Ramp up 17:30 · dim 22:00');
  } else if (sel.type === 'park') {
    const { rows: [a] } = await pg.query<{ trees: number; shrubs: number }>(
      `SELECT count(*) FILTER (WHERE kind = 'tree')::int trees, count(*) FILTER (WHERE kind = 'shrub')::int shrubs
       FROM gis.plantings WHERE park_slug = $1`, [sel.id]);
    fact('gis', '绿化清单', 'Plantings', a.trees + ' 株乔木 · ' + a.shrubs + ' 处灌木', a.trees + ' trees · ' + a.shrubs + ' shrubs');
    trendSource = 'mobility';
    fact('mobility', '在园密度', 'Visitor density', ts.currentValue + ' 人/公顷', ts.currentValue + ' people/ha');
  } else if (sel.type === 'lake') {
    secondary = await urbanSeries(pg, ts.entityId, t, 'water_temp_c');
    const { rows: [a] } = await pg.query<{ area_m2: number }>('SELECT area_m2 FROM gis.water_bodies WHERE id = $1', [sel.id]);
    fact('gis', '水域面积', 'Surface area', a.area_m2 + ' m²');
    fact('weather', '估算水位', 'Est. level', ts.currentValue + ' cm');
  } else if (sel.type === 'station') {
    const { rows: [a] } = await pg.query<{ line_zh: string; line_en: string }>('SELECT * FROM gis.stations WHERE id = $1', [sel.id]);
    trendSource = 'mobility';
    fact('gis', '线路', 'Lines', a.line_zh, a.line_en);
  } else if (sel.type === 'stop') {
    const { rows: [a] } = await pg.query<{ x: number; y: number }>('SELECT * FROM gis.bus_stops WHERE id = $1', [sel.id]);
    trendSource = 'mobility';
    fact('gis', '站台坐标', 'Platform', Math.round(a.x) + ', ' + Math.round(a.y));
  } else {
    const { rows: [a] } = await pg.query<{ humidity: number; precipitation: number }>(
      'SELECT * FROM weather.observations WHERE sim_time <= $1 ORDER BY sim_time DESC LIMIT 1', [Math.floor(t)]);
    fact('weather', '湿度 · 10 分钟降雨', 'Humidity · 10 min rain', a.humidity + '% · ' + a.precipitation + ' mm');
  }
  if (!sources.has(trendSource) || (sel.type !== 'weather' && !sources.has('gis'))) {
    ts.points = [];
    ts.currentValue = null;
    secondary = undefined;
    for (const row of facts) if (row.source === trendSource) row.connected = false;
  }
  return { title, facts, secondary };
}
