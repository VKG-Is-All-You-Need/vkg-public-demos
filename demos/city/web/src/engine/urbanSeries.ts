import type { PgRuntime } from 'vkg-browser-runtime/pgRuntime';
import { DAY, HOUR, dayOf } from '../lib/city/time';
import type { EntityTimeSeriesResult } from './cityQueriesPg';

export const urbanMetrics: Record<string, [string, string, string]> = {
  entries: ['今日累计进店', 'Entries today', ''],
  passages: ['今日累计通行', 'Passages today', ''],
  attendance: ['在岗人数', 'On duty', ''],
  occupancy: ['楼内人数', 'People inside', ''],
  daily_records: ['今日行程记录', 'Activity records today', ''],
  passengers: ['车上乘客', 'Passengers on board', ''],
  canopy_delta_c: ['树冠降温', 'Canopy cooling', '°C'],
  soil_moisture_pct: ['土壤含水率估算', 'Estimated soil moisture', '%'],
  visitor_density: ['游客密度', 'Visitor density', '/ha'],
  water_level_cm: ['湖面水位', 'Lake level', 'cm'],
  water_temp_c: ['表层水温', 'Surface temperature', '°C'],
  brightness_pct: ['照明亮度', 'Brightness', '%'],
  power_w: ['用电功率', 'Power draw', 'W'],
  district_ambient_temp_c: ['街区气温', 'Air temperature', '°C'],
};

// Model the day's curves on the station's ten-minute cadence. A trailing rain
// window lets water levels and soil moisture recede gradually after a storm.
export async function urbanSeries(
  pg: PgRuntime, key: string, t: number, preferredMetric?: string,
): Promise<EntityTimeSeriesResult> {
  const [kind, id] = key.split(':');
  const day = dayOf(t);
  const start = performance.now();
  let sql: string;
  let params: unknown[];
  let metric: string;
  let samples: { sim_time: number; value: number }[];
  if (kind === 'lamp') {
    metric = preferredMetric === 'power_w' ? 'power_w' : 'brightness_pct';
    sql = `SELECT second_of_day + $2::integer AS sim_time, ${metric}::float8 AS value
      FROM iot.lamp_readings WHERE lamp_id = $1 ORDER BY second_of_day`;
    params = [id, day * DAY];
    samples = (await pg.query<{ sim_time: number; value: number }>(sql, params)).rows;
  } else {
    const plant = kind === 'tree' || kind === 'shrub';
    metric = plant ? (preferredMetric === 'soil_moisture_pct' ? preferredMetric : 'canopy_delta_c')
      : preferredMetric === 'water_temp_c' ? preferredMetric : 'water_level_cm';
    sql = `SELECT w.sim_time, w.temperature, w.humidity, w.precipitation,
        SUM(w.precipitation) OVER (ORDER BY w.sim_time ROWS 23 PRECEDING) AS rain,
        AVG(w.temperature) OVER (ORDER BY w.sim_time ROWS 17 PRECEDING) AS air
        ${plant ? ', p.radius_m, p.drip' : ''}
      FROM weather.observations w
      ${plant ? 'JOIN gis.plantings p ON p.kind = $2 AND p.id = $3' : ''}
      WHERE day_idx = $1 ORDER BY w.sim_time`;
    params = plant ? [day, kind, id] : [day];
    const result = await pg.query<{
      sim_time: number; temperature: number; humidity: number; precipitation: number;
      rain: number; air: number; radius_m: number; drip: boolean;
    }>(sql, params);
    samples = result.rows.map((r) => {
      const h = (r.sim_time - day * DAY) / HOUR;
      const sun = Math.max(0, Math.sin((h - 6) * Math.PI / 13));
      let value: number;
      switch (metric) {
        case 'canopy_delta_c':
          value = -Math.min(3.4, (0.25 + 0.54 * r.radius_m + 0.04 * r.temperature) *
            (0.12 + 0.88 * sun) / (1 + r.precipitation));
          break;
        case 'soil_moisture_pct':
          value = Math.min(62, 15 + r.humidity * 0.19 + 0.6 * r.rain + (r.drip ? 4 : 0) - 5 * sun);
          break;
        case 'water_temp_c':
          value = 11 + r.air * 0.42 + sun;
          break;
        default:
          value = 142 + r.rain * 0.42 - sun * 1.8;
      }
      return { sim_time: r.sim_time, value: Math.round(value * 100) / 100 };
    });
  }
  const points = samples.map(({ sim_time, value }) => ({ simTime: sim_time, value, threshold: null }));
  return {
    entityId: key, metric, unit: urbanMetrics[metric][2], points, threshold: null,
    currentValue: points.filter((p) => p.simTime <= t).at(-1)?.value ?? null,
    executedSql: sql, params, sqlDurationMs: performance.now() - start,
  };
}
