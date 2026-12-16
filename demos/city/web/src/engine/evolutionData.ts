import type { PgCityQueryResult, PgQueryCatalogEntry } from './cityQueriesPg';
import { tr } from '../i18n/runtime';
import type { CityContext } from '../lib/city/queries';
import type { SemanticVersionId } from './semanticBundles';

import type { PgTransaction, PgRuntime } from 'vkg-browser-runtime/pgRuntime';
import { ER, TIDAL, packs, readPacks, type PackId } from './cityEvolutionPacks';
import { at } from '../lib/city/time';

// Simulated hospital REST payload, local to the demo. The hospital reports its own
// facility code and occupied beds; the mapping resolves the code and derives free beds.
// Historical reports survive unloads.
const simulatedResponse = Array.from({ length: 7 }, (_, day) => [
  { facility_code: 'CH-ER', observed_at: at(day, 0), total_beds: 32, occupied_beds: 21 },
  { facility_code: 'CH-ER', observed_at: at(day, 12), total_beds: 32, occupied_beds: 25 },
  { facility_code: 'CH-ER', observed_at: at(day, 18), total_beds: 32, occupied_beds: 28 },
]).flat();

// Count only shops within walking distance of a monitored corridor junction, so
// sales elsewhere in the city never load this corridor. Each fact stream produces
// at most one row per window and corridor before the final join.
export const SHOP_RADIUS = 160;
// Resolve the hospital's own code to the building record and derive free beds.
export const capacityViewSql = `CREATE OR REPLACE VIEW evolution.er_capacity AS
 SELECT f.building_id AS hospital_id,r.observed_at,r.total_beds AS beds,r.total_beds-r.occupied_beds AS available,
 r.facility_code,'capacity:'||f.building_id||':'||r.observed_at capacity_key
 FROM er_ext.bed_reports r JOIN er_ext.facility_codes f USING(facility_code)`;
export const hotspotSql = `CREATE OR REPLACE VIEW evolution.tidal_hotspot AS
WITH corridors AS (SELECT DISTINCT road_id,intersection_id FROM traffic.departure_corridors),
stores AS (
 SELECT DISTINCT ON (s.id) s.id,s.slug,road_id,intersection_id
 FROM commerce.shops s JOIN gis.buildings b ON b.id=s.building_id
 CROSS JOIN corridors c JOIN gis.intersections i ON i.id=c.intersection_id
 WHERE (i.x-(b.x+b.w/2))^2+(i.y-(b.y+b.h/2))^2 <= ${SHOP_RADIUS}^2
 ORDER BY s.id,(i.x-(b.x+b.w/2))^2+(i.y-(b.y+b.h/2))^2,road_id,intersection_id
), exits AS (
 SELECT floor(sim_time/1800)::int*1800 window_start,road_id,intersection_id,count(*)::int departures,
 array_agg(DISTINCT 'company:'||h.slug) company_keys
 FROM hr.access_events a JOIN hr.companies h ON h.id=a.company_id
 JOIN traffic.departure_corridors c ON c.company_slug=h.slug
 WHERE kind='out' GROUP BY 1,2,3
), sales AS (
 SELECT purchase_time/1800*1800 window_start,road_id,intersection_id,count(*)::int purchases,
 array_agg(DISTINCT 'merchant:'||s.slug) shop_keys
 FROM commerce.member_purchases p JOIN stores s ON s.id=p.shop_id GROUP BY 1,2,3
), speeds AS (
 SELECT sim_time/1800*1800 window_start,road_id,intersection_id,avg(value) kmh
 FROM ops.entity_observations_ts JOIN corridors ON entity_id='edge:'||road_id
 WHERE metric='avg_speed_kmh' GROUP BY 1,2,3
), queues AS (
 SELECT sim_time/1800*1800 window_start,road_id,intersection_id,round(avg(value)::numeric,1)::float8 queue
 FROM ops.entity_observations_ts JOIN corridors ON entity_id='node:'||intersection_id
 WHERE metric='queue_vehicles' GROUP BY 1,2,3
)
SELECT 'hotspot:'||road_id||':'||intersection_id||':'||window_start AS hotspot_key,
 window_start,road_id,intersection_id,r.name_zh road_zh,r.name_en road_en,'edge:'||road_id road_key,'node:'||intersection_id intersection_key,
 coalesce(departures,0) departures,coalesce(purchases,0) purchases,queue,kmh,company_keys,shop_keys,
 ARRAY['hr','commerce','traffic'] AS sources
FROM queues JOIN speeds USING(window_start,road_id,intersection_id) LEFT JOIN exits USING(window_start,road_id,intersection_id)
 LEFT JOIN sales USING(window_start,road_id,intersection_id) JOIN gis.roads r ON r.id=road_id`;
export async function syncExtensionViews(
  tx: PgTransaction,
  before: readonly PackId[],
  active: readonly PackId[],
) {
  if ([ER, TIDAL].every((id) => before.includes(id) === active.includes(id))) return;
  await tx.exec(
    'CREATE SCHEMA IF NOT EXISTS evolution; GRANT USAGE ON SCHEMA evolution TO city_public_reader',
  );
  // Detach dependent public links before retiring a view. No privileges on source tables.
  await tx.exec('DROP VIEW IF EXISTS evolution.ontology_links');
  const links: string[] = [];
  if (active.includes(ER)) {
    links.push(`SELECT capacity_key AS src,'belongsTo'::text AS predicate,'building:'||hospital_id AS dst FROM evolution.er_capacity`);
    await tx.exec(`CREATE SCHEMA IF NOT EXISTS er_ext;
 CREATE TABLE IF NOT EXISTS er_ext.facility_codes(facility_code text PRIMARY KEY,building_id int NOT NULL);
 INSERT INTO er_ext.facility_codes VALUES ('CH-ER',10) ON CONFLICT DO NOTHING;
 CREATE TABLE IF NOT EXISTS er_ext.bed_reports(
 facility_code text,observed_at int,total_beds int NOT NULL,occupied_beds int NOT NULL CHECK(occupied_beds BETWEEN 0 AND total_beds),
 PRIMARY KEY(facility_code,observed_at))`);
    await tx.query(
      `INSERT INTO er_ext.bed_reports SELECT * FROM jsonb_to_recordset($1::jsonb)
 AS report(facility_code text,observed_at int,total_beds int,occupied_beds int) ON CONFLICT DO NOTHING`,
      [JSON.stringify(simulatedResponse)],
    );
    await tx.exec(capacityViewSql + '; GRANT SELECT ON evolution.er_capacity TO city_public_reader');
  } else await tx.exec('DROP VIEW IF EXISTS evolution.er_capacity');
  if (active.includes(TIDAL)) {
    links.push(`SELECT hotspot_key AS src, relation.predicate, relation.dst
      FROM evolution.tidal_hotspot CROSS JOIN LATERAL (
        SELECT 'roadLoad'::text AS predicate,road_key AS dst
        UNION ALL SELECT 'junctionQueue',intersection_key
        UNION ALL SELECT 'departures',unnest(company_keys)
        UNION ALL SELECT 'shopVisits',unnest(shop_keys)
      ) relation`);
    await tx.exec(hotspotSql + '; GRANT SELECT ON evolution.tidal_hotspot TO city_public_reader');
  } else await tx.exec('DROP VIEW IF EXISTS evolution.tidal_hotspot');
  if (links.length)
    await tx.exec(`CREATE VIEW evolution.ontology_links AS ${links.join(' UNION ALL ')};
   GRANT SELECT ON evolution.ontology_links TO city_public_reader`);
}

// Bed count and ambulance ETA are both read as of the same instant: the latest
// hospital report and the half-hour ETA sample at or before $1.
export const capacitySql = `SELECT r.*,v.id AS ambulance,
 coalesce((SELECT value FROM ops.entity_observations_ts WHERE entity_id='emergency:'||v.id
   AND metric='dispatch_eta_min' AND sim_time<=$1 ORDER BY sim_time DESC LIMIT 1),v.eta_minutes) AS eta_minutes,b.x,b.y FROM
 (SELECT * FROM evolution.er_capacity WHERE hospital_id=10 AND observed_at<=$1 ORDER BY observed_at DESC LIMIT 1) r
 JOIN gis.buildings b ON b.id=r.hospital_id
 JOIN ops.emergency_vehicles v ON v.home_building_id=b.id WHERE v.id='AMB-01'`;
export const hotspotQuery = `SELECT * FROM evolution.tidal_hotspot WHERE window_start=$1::int/1800*1800 ORDER BY queue DESC,road_id`;

export function extraQueries(ids: readonly PackId[]) {
  const entries: PgQueryCatalogEntry[] = [];
  for (const id of [ER, TIDAL]) {
    if (!ids.includes(id)) continue;
    const p = packs[id],
      hospital = id === ER;
    entries.push({
      id: p.addedQueries[0],
      group: 'dynamic',
      minVersion: 'v1.0',
      suggest: at(0, 18, 15),
      title: hospital
        ? tr('急救通达与急诊余床', 'Hospital ETA and emergency beds')
        : tr('晚高峰潮汐负荷热区', 'Rush-hour hotspots'),
      description: tr(p.zh.whatChanged, p.en.whatChanged),
      sources: hospital ? ['gis', 'ops'] : ['hr', 'commerce', 'traffic'],
      federatedSql: hospital ? capacitySql : hotspotQuery,
      sparql: hospital
        ? 'SELECT ?r ?hospital WHERE { ?r a :ErCapacity ; :belongsTo ?hospital }'
        : 'SELECT ?h ?road WHERE { ?h a :TidalHotspot ; :roadLoad ?road }',
    });
  }
  return entries;
}
export async function runExtraQuery(
  pg: PgRuntime,
  id: 'erCapacity' | 'tidalHotspot',
  ctx: CityContext,
  semanticVersion: SemanticVersionId,
): Promise<PgCityQueryResult> {
  const query = extraQueries(await readPacks(pg)).find((q) => q.id === id);
  if (!query) throw Error('Query unavailable');
  const missing = query.sources.filter((source) => !ctx.sources.has(source));
  const start = performance.now();
  const hospital = id === 'erCapacity';
  const result: PgCityQueryResult = {
    queryId: id,
    title: query.title,
    missing,
    status: missing.length ? 'unavailable' : 'ok',
    notes: [
      hospital
        ? tr('急诊余床来自本地模拟 REST 接口。', 'Bed counts come from a simulated local REST feed.')
        : tr(
            '按路段汇总半小时的离场、路口附近商户的消费与排队记录。',
            'Departures, nearby shop sales and queues by road and half-hour.',
          ),
    ],
    summary: missing.length
      ? tr('请接通所需数据源', 'Connect the required sources')
      : tr('该时段暂无记录', 'No observations in this window'),
    rows: [],
    entities: [],
    highlights: [],
    relations: [],
    classes: hospital
      ? [':ErCapacity', ':Building', ':EmergencyVehicle']
      : [':TidalHotspot', ':Company', ':Shop', ':RoadSegment', ':Intersection'],
    subclass: [],
    provenance: {
      semanticVersion,
      executionMode: 'browser-pglite-parameterized-sql',
      executedSql: missing.length ? '' : query.federatedSql,
      params: [Math.floor(ctx.t)],
      rowCount: 0,
      sqlDurationMs: 0,
      queriedSchemas: missing.length ? [] : ['evolution', ...query.sources],
      computationNoteZh: query.description,
      computationNoteEn: query.description,
    },
  };
  if (missing.length) return result;
  if (hospital) {
    const { rows } = await pg.query<{
      available: number;
      beds: number;
      eta_minutes: number;
      x: number;
      y: number;
      ambulance: string;
    }>(capacitySql, result.provenance.params);
    for (const r of rows) {
      const title = tr('市立医院', 'City Hospital');
      result.summary = tr(
        `急诊余床 ${r.available} / ${r.beds} · 到院 ${r.eta_minutes} 分钟`,
        `${r.available} of ${r.beds} beds free · ETA ${r.eta_minutes} min`,
      );
      result.rows.push({ key: 'building:10', title, detail: result.summary, hit: true });
      result.highlights.push({ type: 'place', at: { x: r.x, y: r.y }, label: result.summary });
      result.entities.push({
        key: 'building:10',
        ref: 10,
        kind: 'building',
        cls: ':Building',
        label: title,
        sources: query.sources,
        hit: true,
      });
    }
  } else {
    const { rows } = await pg.query<{
      hotspot_key: string;
      road_id: number;
      road_zh: string;
      road_en: string;
      intersection_id: number;
      road_key: string;
      intersection_key: string;
      departures: number;
      purchases: number;
      queue: number;
      kmh: number;
    }>(hotspotQuery, result.provenance.params);
    for (const r of rows) {
      const title = tr(r.road_zh + ' · 晚高峰', r.road_en + ' · Rush hour');
      result.summary = tr(
        `离场 ${r.departures} 人 · 消费 ${r.purchases} 笔 · 平均排队 ${r.queue} 辆`,
        `${r.departures} departures · ${r.purchases} sales · ${r.queue} vehicles queued on average`,
      );
      result.rows.push({ key: r.hotspot_key, title, detail: result.summary, hit: true });
      result.highlights.push(
        { type: 'edge', id: r.road_id, label: title, hit: true, kmh: r.kmh },
        { type: 'node', id: r.intersection_id, label: result.summary },
      );
      result.entities.push(
        {
          key: r.road_key,
          ref: r.road_id,
          kind: 'road',
          cls: ':RoadSegment',
          label: title,
          sources: query.sources,
          hit: true,
        },
        {
          key: r.intersection_key,
          ref: r.intersection_id,
          kind: 'intersection',
          cls: ':Intersection',
          label: result.summary,
          sources: query.sources,
          hit: true,
        },
      );
    }
  }
  result.provenance.rowCount = result.rows.length;
  result.provenance.sqlDurationMs = Math.max(0.1, Math.round((performance.now() - start) * 100) / 100);
  return result;
}
