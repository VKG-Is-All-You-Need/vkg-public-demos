import type { PgRuntime } from 'vkg-browser-runtime/pgRuntime';
import { city } from '../lib/geo/city';
import { DAY, DAY_END, dayOf, startOfDay } from '../lib/city/time';
import { shops } from '../lib/city/commerce';
import { companies } from '../lib/city/people';
import type { EntityTimeSeriesResult } from './cityQueriesPg';

const boundary = city.parks[0].area;
export const parkHectares = Math.abs(boundary.reduce((sum, a, i) => {
  const b = boundary[(i + 1) % boundary.length];
  return sum + a.x * b.y - b.x * a.y;
}, 0)) / 20000;

export function attendanceTarget(key: string) {
  const [type, id] = key.split(':');
  const company = companies.find(c => type === 'company' ? c.slug === id :
    type === 'building' && c.buildingId === Number(id) && c.id !== 3);
  if (company) return { metric: 'attendance', ref: company.id };
  const shop = shops.find(s => type === 'merchant' ? s.slug === id : type === 'sensor' ? s.sensor === id :
    type === 'building' && s.buildingId === Number(id));
  if (shop) return { metric: 'entries', ref: shop.sensor };
  if (type === 'station' || type === 'stop') return { metric: 'passages', ref: key };
  if (type === 'park') return { metric: 'visitor_density', ref: key };
  if (type === 'vehicle') return { metric: 'passengers', ref: key };
  if (type === 'person') return { metric: 'daily_records', ref: id };
  if (type === 'building' && Number(id) !== 10) return { metric: 'occupancy', ref: key };
  return null;
}

export async function attendanceSeries(
  pg: PgRuntime, key: string, time: number, target: NonNullable<ReturnType<typeof attendanceTarget>>,
): Promise<EntityTimeSeriesResult> {
  const begin = performance.now();
  const { metric, ref } = target;
  const d = dayOf(time);
  const cumulative = ['entries', 'passages', 'daily_records'].includes(metric);
  const source = metric === 'attendance'
    ? 'SELECT start_time AS t, end_time FROM hr.work_sessions WHERE company_id = $1 AND day_idx = $2'
    : metric === 'entries'
      ? 'SELECT sim_time AS t, end_time FROM iot.footfall_events WHERE sensor_id = $1 AND day_idx = $2 AND sim_time >= $3::int'
      : metric === 'daily_records'
        ? `SELECT sim_time AS t, end_time FROM mobility.visits WHERE person_id = $1 AND day_idx = $2
           UNION ALL SELECT sim_time, sim_time FROM hr.access_events WHERE person_id = $1 AND day_idx = $2`
        : `SELECT sim_time AS t, end_time FROM mobility.visits WHERE venue_key = $1 AND day_idx = $2
         ${metric === 'passengers' ? "AND kind <> 'drive'" : ''}`;
  // Add the exact cursor instant to the regular samples. No rounding across
  // a badge swipe, departure or check-in, even at high playback speeds.
  const sql = `WITH events AS MATERIALIZED (${source}), samples AS (
    SELECT generate_series($3::int, $4::int, 1800)::float8 AS instant UNION SELECT $5::float8
  ) SELECT instant, count(t)::int AS n FROM samples LEFT JOIN events
    ON t ${metric === 'entries' ? '<' : '<='} instant ${cumulative ? '' : 'AND end_time > instant'}
    GROUP BY instant ORDER BY instant`;
  // The counter's business day starts at 06:00, as in the shop ledger.
  // All overnight readings remain available to raw SQL and presence metrics.
  const from = metric === 'entries' ? startOfDay(d) : d * DAY;
  const params = [ref, d, from, d * DAY + DAY_END - 1, time];
  const { rows } = await pg.query<{ instant: number; n: number }>(sql, params);
  const points = rows.map(r => ({ simTime: r.instant, threshold: null,
    value: metric === 'visitor_density' ? Math.round(r.n / parkHectares * 100) / 100 : r.n }));
  return { entityId: key, metric, points, threshold: null, unit: metric === 'visitor_density' ? '/ha' : '',
    currentValue: points.find(p => p.simTime === time)!.value,
    executedSql: sql, params, sqlDurationMs: performance.now() - begin };
}
