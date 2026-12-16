import type { PgCityQueryResult, PgQueryCatalogEntry } from './cityQueriesPg';
import { tr } from '../i18n/runtime';
import type { CityContext } from '../lib/city/queries';
import type { SemanticVersionId } from './semanticBundles';

import type { PgTransaction, PgRuntime } from 'vkg-browser-runtime/pgRuntime';
import { ER, TIDAL, packs, readPacks, type PackId } from './cityEvolutionPacks';
import { at } from '../lib/city/time';

// Simulated REST payload, local to the demo. Keep historical observations through unloads.
const simulatedResponse = Array.from({ length: 7 }, (_, day) => [
  { hospital_id: 10, observed_at: at(day, 0), beds: 32, available: 11 },
  { hospital_id: 10, observed_at: at(day, 12), beds: 32, available: 7 },
  { hospital_id: 10, observed_at: at(day, 18), beds: 32, available: 4 },
]).flat();

// Assign each shop to its closest monitored junction once. Each fact stream
// produces at most one row per window and corridor before the final join.
const hotspotSql = `CREATE OR REPLACE VIEW evolution.tidal_hotspot AS
WITH corridors AS (SELECT DISTINCT road_id,intersection_id FROM traffic.departure_corridors),
stores AS (
 SELECT DISTINCT ON (s.id) s.id,s.slug,road_id,intersection_id
 FROM commerce.shops s JOIN gis.buildings b ON b.id=s.building_id
 CROSS JOIN corridors c JOIN gis.intersections i ON i.id=c.intersection_id
 ORDER BY s.id,(i.x-b.x)^2+(i.y-b.y)^2,road_id,intersection_id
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
 window_start,road_id,intersection_id,'edge:'||road_id road_key,'node:'||intersection_id intersection_key,
 coalesce(departures,0) departures,coalesce(purchases,0) purchases,queue,kmh,company_keys,shop_keys,
 ARRAY['hr','commerce','traffic'] AS sources
FROM queues JOIN speeds USING(window_start,road_id,intersection_id) LEFT JOIN exits USING(window_start,road_id,intersection_id)
 LEFT JOIN sales USING(window_start,road_id,intersection_id)`;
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
    links.push(`SELECT capacity_key AS src,'belongsTo'::text AS predicate,'building:'||hospital_id AS dst FROM evolution.er_capacity
      UNION ALL SELECT capacity_key,'receivesFrom','emergency:'||id FROM evolution.er_capacity
      JOIN ops.emergency_vehicles ON home_building_id=hospital_id`);
    await tx.exec(`CREATE SCHEMA IF NOT EXISTS er_ext;
 CREATE TABLE IF NOT EXISTS er_ext.observations(
 hospital_id int,observed_at int,beds int NOT NULL,available int NOT NULL CHECK(available BETWEEN 0 AND beds),
 PRIMARY KEY(hospital_id,observed_at))`);
    await tx.query(
      `INSERT INTO er_ext.observations SELECT * FROM jsonb_to_recordset($1::jsonb)
 AS report(hospital_id int,observed_at int,beds int,available int) ON CONFLICT DO NOTHING`,
      [JSON.stringify(simulatedResponse)],
    );
    await tx.exec(`CREATE OR REPLACE VIEW evolution.er_capacity AS
 SELECT hospital_id,observed_at,beds,available,'capacity:'||hospital_id||':'||observed_at capacity_key FROM er_ext.observations;
 GRANT SELECT ON evolution.er_capacity TO city_public_reader`);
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

export const capacitySql = `SELECT r.*,v.id AS ambulance,v.eta_minutes,b.x,b.y FROM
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
            '按路段汇总半小时的离场、消费与排队记录。',
            'Departures, purchases and queues by road and half-hour.',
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
      intersection_id: number;
      road_key: string;
      intersection_key: string;
      departures: number;
      purchases: number;
      queue: number;
      kmh: number;
    }>(hotspotQuery, result.provenance.params);
    for (const r of rows) {
      const title = tr('医院西路段 · 晚高峰', 'West ER Access · Rush hour');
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
