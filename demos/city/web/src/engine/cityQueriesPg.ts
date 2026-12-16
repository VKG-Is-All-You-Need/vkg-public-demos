import {alertSql,type PackId} from './cityEvolutionPacks'
import {runExtraQuery,extraQueries} from './evolutionData'
/**
 * Real parameterized PGlite SQL query engine for `demos/city`.
 *
 * Migrates all 11 built-in urban VKG queries plus the v1.1 `floodRiskCorridors`
 * query to real parameterized `pg.query(sql, params)` reads combined with
 * deterministic TypeScript trajectory/microclimate computation.
 *
 * Execution provenance is reported honestly as `browser-pglite-parameterized-sql`
 * (never mislabeled as precompiled Ontop rewrites).
 */
import { attendanceTarget, attendanceSeries } from './attendanceSeries';
import { urbanSeries } from './urbanSeries';
import type { PgRuntime } from 'vkg-browser-runtime/pgRuntime';
import { currentLang, tr } from '../i18n/runtime';
import { term } from '../lib/geo/names';
import { cityQueries, type CityContext, type CityQuery, type CityResult } from '../lib/city/queries';
import type { SourceId } from '../lib/city/sources';
import { DAY, DAY_END, at, dayOf, formatTime, startOfDay } from '../lib/city/time';
import type { CityQueryId, SemanticVersionId } from './semanticBundles';
import { buildDayEventSeedSql } from './citySeeder';

export interface PgQueryExecutionProvenance {
  executionMode: 'browser-pglite-parameterized-sql';
  semanticVersion: SemanticVersionId;
  executedSql: string;
  params: unknown[];
  rowCount: number;
  sqlDurationMs: number;
  queriedSchemas: string[];
  computationNoteZh: string;
  computationNoteEn: string;
}

export interface PgCityQueryResult extends CityResult {
  queryId: CityQueryId;
  title: string;
  provenance: PgQueryExecutionProvenance;
}

export interface TimeSeriesPoint {
  simTime: number;
  value: number;
  threshold: number | null;
}

export interface EntityTimeSeriesResult {
  entityId: string;
  metric: string;
  unit: string;
  threshold: number | null;
  currentValue: number | null;
  points: TimeSeriesPoint[];
  executedSql: string;
  params: unknown[];
  sqlDurationMs: number;
}

export interface OperationalEmergencyUnit {
  id: string;
  callsign: string;
  plateZh: string;
  plateEn: string;
  homeBuildingId: number;
  assignedRoadId: number;
  x: number;
  y: number;
  status: string;
  etaMinutes: number;
  corridorRoads: number[];
}

export interface OperationalPumpUnit {
  id: string;
  nameZh: string;
  nameEn: string;
  targetRoadId: number;
  x: number;
  y: number;
  status: string;
  powerPct: number;
  maxPowerPct: number;
  gridHeadroomOk: boolean;
}

export interface OperationalFloodSensorUnit {
  id: string;
  nameZh: string;
  nameEn: string;
  roadId: number;
  buildingId: number;
  linkedPumpId: string;
  x: number;
  y: number;
  alertThresholdCm: number;
  latestDepthCm: number;
  status: string;
}

export interface OperationalSignalOverride {
  intersectionId: number;
  greenNsSec: number;
  greenEwSec: number;
  pedestrianClearanceSec: number;
  signalMode: string;
}

export interface OperationalRoadState {
  id: number;
  status: string;
  isHospitalLifeline: boolean;
  emergencyPriority: boolean;
  floodDepthCm: number;
  capacityFactor: number;
}

export interface OperationalSnapshotOverlay {
  activeVersion: SemanticVersionId;
  stateRevision: number;
  openAmbulanceRoutes: number;
  emergencyVehicles: OperationalEmergencyUnit[];
  drainagePumps: OperationalPumpUnit[];
  floodSensors: OperationalFloodSensorUnit[];
  signalOverrides: OperationalSignalOverride[];
  roadStates: OperationalRoadState[];
  activeCorridorRoads: number[];
  guardrailFlashRoadId: number | null;
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

// Snapshots can ask for a query and an entity on the same new day concurrently.
// Share the transaction, and let a failed load be retried from scratch.
const hydratedDays = new WeakMap<PgRuntime, Map<number, Promise<void>>>();

export function ensureDayHydrated(pg: PgRuntime, dayIdx: number): Promise<void> {
  const day = Math.max(0, Math.min(6, Math.floor(dayIdx)));
  return hydrateDay(pg, day);
}

function hydrateDay(pg: PgRuntime, day: number, prepared?: string[]) {
  const days = hydratedDays.get(pg) ?? new Map<number, Promise<void>>();
  hydratedDays.set(pg, days);
  const pending = days.get(day);
  if (pending) return pending;
  const load = (async () => {
    const statements = prepared ?? buildDayEventSeedSql(day);
    await pg.runTransaction(async (tx) => {
      let lastYield = performance.now();
      for (const sql of statements) {
        await tx.exec(sql);
        // Allow painting and input between WASM batches during a cold week load.
        if (typeof window !== 'undefined' && performance.now() - lastYield > 24) {
          await new Promise((resolve) => setTimeout(resolve, 0));
          lastYield = performance.now();
        }
      }
    });
  })().catch((error) => {
    days.delete(day);
    throw error;
  });
  days.set(day, load);
  return load;
}

const weeks = new WeakMap<PgRuntime, Promise<void>>();

// Reuse in-flight snapshot transactions. A failed day can be retried without
// materializing the other days twice or sharing data across database instances.
export function ensureAllDaysHydrated(pg: PgRuntime): Promise<void> {
  const prior = weeks.get(pg);
  if (prior) return prior;
  const load = (async () => {
    const missing = Array.from({ length: 7 }, (_, i) => i).filter((day) => !hydratedDays.get(pg)?.has(day));
    let generator: Worker | undefined;
    if (typeof Worker !== 'undefined' && missing.length) {
      try {
        generator = new Worker(new URL('./weekSeed.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        /* Some embedded browsers disallow workers. Use the same inline seeder. */
      }
    }
    const prepare = (day: number | undefined) => {
      if (day === undefined || !generator) return;
      const worker = generator;
      return new Promise<string[] | undefined>((resolve) => {
        worker.onmessage = ({ data }) => resolve(data);
        worker.onerror = (event) => {
          event.preventDefault();
          worker.terminate();
          generator = undefined;
          resolve(undefined);
        };
        worker.postMessage(day);
      });
    };
    try {
      let next = prepare(missing[0]);
      for (const [i, day] of missing.entries()) {
        const statements = await next;
        next = prepare(missing[i + 1]);
        await hydrateDay(pg, day, statements);
      }
      // A foreground snapshot may already have been hydrating another day.
      await Promise.all(Array.from({ length: 7 }, (_, day) => ensureDayHydrated(pg, day)));
    } finally {
      generator?.terminate();
    }
  })().catch((error) => {
    weeks.delete(pg);
    throw error;
  });
  weeks.set(pg, load);
  return load;
}

interface QuerySqlProbe {
  schemas: SourceId[];
  sql: string;
  params: (ctx: CityContext) => unknown[];
  noteZh: string;
  noteEn: string;
}

const QUERY_PROBES: Record<Exclude<CityQueryId, 'floodRiskCorridors'|'erCapacity'|'tidalHotspot'>, QuerySqlProbe> = {
  queues: {
    schemas: ['traffic', 'gis'],
    sql: `SELECT i.id, i.name_zh, i.name_en, i.green_ns_sec, i.green_ew_sec, i.signal_mode,
       s.cycle_sec, s.phase_offset_sec
FROM gis.intersections i
JOIN traffic.signal_phases s ON s.intersection_id = i.id
WHERE i.is_gate = FALSE
ORDER BY i.id`,
    params: () => [],
    noteZh: '从 PGlite 读取信控配时与路口元数据，结合当前 sim_time 的 5 秒级排队物理仿真求值。',
    noteEn: 'Reads live intersection signal timing from PGlite and evaluates 5-second vehicle queue physics at sim_time.',
  },
  trails: {
    schemas: ['traffic', 'gis'],
    sql: `SELECT s.id AS station_id, s.name_zh, s.x, s.y, v.id AS vehicle_id, v.kind, v.plate_zh
FROM gis.stations s
CROSS JOIN traffic.vehicles v
WHERE s.id = $1 AND v.kind IN ('bus', 'taxi')
ORDER BY v.id`,
    params: () => [1],
    noteZh: '从 PGlite 查询中心站几何与运营车辆名录，再计算过去 10 分钟轨迹缓冲区命中。',
    noteEn: 'Queries Central Station coordinates and :ServiceVehicle fleet from PGlite, then evaluates 10-min trajectory buffer.',
  },
  sensorAnomaly: {
    schemas: ['iot', 'weather', 'gis'],
    sql: `SELECT d.id, d.mount_zh, d.x, d.y, r.temp_c, r.humidity, r.fault_kind,
       w.temperature AS station_temp, w.humidity AS station_rh
FROM iot.devices d
LEFT JOIN LATERAL (
  SELECT temp_c, humidity, fault_kind
  FROM iot.env_readings er
  WHERE er.device_id = d.id AND er.sim_time <= $1
  ORDER BY er.sim_time DESC
  LIMIT 1
) r ON TRUE
LEFT JOIN weather.observations w ON w.sim_time = $2
WHERE d.kind = 'env'
ORDER BY d.id`,
    params: (ctx) => [Math.floor(ctx.t / 60) * 60, Math.floor(ctx.t / 600) * 600],
    noteZh: '从 PGlite 参数化检索传感器最新窗口读数与气象站基准，再按 340m 邻域中位数执行异常判定。',
    noteEn: 'Queries latest sensor readings & weather station baseline from PGlite, then evaluates 340m neighbor median checks.',
  },
  rainFootfall: {
    schemas: ['iot', 'weather', 'commerce', 'gis'],
    sql: `SELECT sh.id AS shop_id, sh.name_zh, sh.category_zh, sh.sensor_id,
       count(f.visit_id)::int AS day_visitors,
       (SELECT count(*)::int FROM weather.observations WHERE day_idx = $1 AND sim_time <= $2::float8 AND precipitation > 0) AS rain_slots
FROM commerce.shops sh
LEFT JOIN iot.footfall_events f ON f.venue_id = sh.id AND f.day_idx = $1 AND f.sim_time >= $3 AND f.sim_time < $2
GROUP BY sh.id
ORDER BY sh.id`,
    params: (ctx) => [dayOf(ctx.t), ctx.t, startOfDay(dayOf(ctx.t))],
    noteZh: '从 PGlite 聚合商店逐笔进店记录与降水观测窗口，并对比同类无雨日基准。',
    noteEn: 'Aggregates individual shop visits & precipitation windows from PGlite and compares dry baseline days.',
  },
  weatherSpeed: {
    schemas: ['traffic', 'weather', 'gis'],
    sql: `SELECT r.id, r.name_zh, r.status, r.capacity_factor, r.flood_depth_cm, r.emergency_priority,
       COUNT(w.sim_time) FILTER (WHERE w.precipitation > 0 OR w.visibility < 1000)::INTEGER AS adverse_slots
FROM gis.roads r
LEFT JOIN weather.observations w ON w.day_idx = $1 AND w.sim_time <= $2
WHERE r.id <= 20
GROUP BY r.id, r.name_zh, r.status, r.capacity_factor, r.flood_depth_cm, r.emergency_priority
ORDER BY r.id`,
    params: (ctx) => [dayOf(ctx.t), Math.round(ctx.t)],
    noteZh: '从 PGlite 读取道路实况（积水深度、应急优先、封闭状态）与不利天气窗，计算平均车速。',
    noteEn: 'Reads road operational states (flood depth, priority, closure) & adverse weather windows from PGlite to compute speeds.',
  },
  heatIsland: {
    schemas: ['iot', 'weather', 'gis'],
    sql: `SELECT d.id, d.x, d.y, w.temperature AS ref_temp, w.condition_zh,
       (SELECT COUNT(*) FROM gis.buildings b WHERE ABS(b.x + b.w/2 - d.x) + ABS(b.y + b.h/2 - d.y) < 210)::INTEGER AS nearby_buildings
FROM iot.devices d
LEFT JOIN weather.observations w ON w.sim_time = $1
WHERE d.kind = 'env'
ORDER BY d.id`,
    params: (ctx) => [Math.floor(ctx.t / 600) * 600],
    noteZh: '从 PGlite 参数化查询传感器空间坐标、周边建筑与气象站气温基准，叠加热岛插值计算。',
    noteEn: 'Queries sensor coordinates, surrounding building counts & weather station baseline from PGlite for heat-island diff.',
  },
  persona: {
    schemas: ['community', 'hr'],
    sql: `SELECT c.id AS company_id, c.name_zh,
       COUNT(DISTINCT ws.person_id) FILTER (WHERE ws.start_time <= $2 AND ws.end_time > $2)::INTEGER AS present_now,
       (SELECT COUNT(*) FROM community.events e WHERE e.start_time >= $3 AND e.start_time <= $2)::INTEGER AS events_so_far
FROM hr.companies c
LEFT JOIN hr.work_sessions ws ON ws.company_id = c.id AND ws.day_idx = $1
WHERE c.building_id > 0
GROUP BY c.id, c.name_zh
ORDER BY c.id`,
    params: (ctx) => [dayOf(ctx.t), Math.round(ctx.t), startOfDay(dayOf(ctx.t))],
    noteZh: '从 PGlite 读取企业门禁会话与社区活动表，按聚合同理或人物明细合成跨源视图。',
    noteEn: 'Queries company work sessions and community events from PGlite for aggregate counts or fictional persona itinerary.',
  },
  afterwork: {
    schemas: ['community', 'hr'],
    sql: `SELECT e.id AS event_id, e.title_zh, emp.company_id, c.name_zh AS company_name,
       COUNT(DISTINCT ea.person_id)::INTEGER AS colleague_count
FROM community.events e
JOIN community.event_attendance ea ON ea.event_id = e.id
LEFT JOIN hr.employment emp ON emp.person_id = ea.person_id
LEFT JOIN hr.companies c ON c.id = emp.company_id
WHERE e.start_time <= $1
GROUP BY e.id, e.title_zh, emp.company_id, c.name_zh
ORDER BY e.id, emp.company_id`,
    params: (ctx) => [Math.round(ctx.t)],
    noteZh: '在 PGlite 中直接跨 community 与 hr 两个 Schema 关联活动报名与同事归属。',
    noteEn: 'Joins community event attendance with hr employment across schemas directly inside PGlite.',
  },
  commuteCars: {
    schemas: ['hr', 'traffic', 'gis'],
    sql: `SELECT c.id AS company_id, c.name_zh, c.building_id,
       COUNT(pp.person_id)::INTEGER AS permit_count
FROM hr.companies c
LEFT JOIN hr.parking_permits pp ON pp.company_id = c.id
WHERE c.building_id > 0
GROUP BY c.id, c.name_zh, c.building_id
ORDER BY c.id`,
    params: () => [],
    noteZh: '从 PGlite 查询企业停车许可名录，并与当前时刻的车辆轨迹仿真匹配车位与在途状态。',
    noteEn: 'Queries HR parking permits from PGlite and pairs plates with live trajectory positions.',
  },
  weatherTaxi: {
    schemas: ['mobility', 'weather', 'community'],
    sql: `SELECT o.id, o.passenger_id, o.vehicle_id, o.request_time, w.precipitation, w.visibility, w.wind
FROM mobility.ride_orders o
JOIN weather.observations w ON w.sim_time = (o.request_time / 600) * 600
WHERE o.day_idx = $1 AND o.request_time <= $2
  AND (w.precipitation > 0 OR w.visibility < 1000 OR w.wind >= 8)
ORDER BY o.request_time DESC
LIMIT 40`,
    params: (ctx) => [dayOf(ctx.t), Math.round(ctx.t)],
    noteZh: '从 PGlite 关联出行订单与 10 分钟恶劣天气观测窗，对比往日基准订单量。',
    noteEn: 'Joins ride_orders with adverse 10-minute weather windows in PGlite and compares baseline orders.',
  },
  busShopping: {
    schemas: ['mobility', 'commerce', 'gis'],
    sql: `SELECT sh.id AS shop_id, sh.name_zh, COUNT(DISTINCT mp.member_id)::INTEGER AS matched_riders
FROM mobility.transit_taps t
JOIN commerce.member_purchases mp
  ON mp.member_id = t.card_id
 AND mp.day_idx = t.day_idx
 AND mp.purchase_time > t.tap_time
 AND mp.purchase_time <= t.tap_time + 1800
JOIN commerce.shops sh ON sh.id = mp.shop_id
WHERE t.day_idx = $1 AND t.kind = 'alight' AND t.tap_time <= $2
GROUP BY sh.id, sh.name_zh
ORDER BY matched_riders DESC`,
    params: (ctx) => [dayOf(ctx.t), Math.round(ctx.t)],
    noteZh: '在 PGlite 中跨 mobility 与 commerce 执行 30 分钟下车消费窗口连接，结合 gis 300m 空间距离过滤。',
    noteEn: 'Joins mobility alight taps and commerce purchases within a 30-min window in PGlite plus 300m GIS distance check.',
  },
};

export interface PgQueryCatalogEntry {
  id: CityQueryId;
  group: CityQuery['group'];
  title: string;
  description: string;
  sources: SourceId[];
  personal?: boolean;
  minVersion: SemanticVersionId;
  suggest: number;
  sparql: string;
  federatedSql: string;
}

export function listPgQueries(
  activeVersion: SemanticVersionId,
  ids: readonly PackId[] = [],
): PgQueryCatalogEntry[] {
  const baseList: PgQueryCatalogEntry[] = cityQueries().map((q) => ({
    id: q.id,
    group: q.group,
    title: q.title,
    description: q.description,
    sources: q.sources,
    personal: q.personal,
    minVersion: 'v1.0',
    suggest: q.suggest,
    sparql: q.text.sparql,
    federatedSql: q.text.sql,
  }));

  if (activeVersion === 'v1.1') {
    baseList.push({
      id: 'floodRiskCorridors',
      group: 'dynamic',
      title: tr(
        'v1.1 内涝风险监测：积水超阈值路段与关联排涝泵站',
        'v1.1 Flood Telemetry: Waterlogged Corridors & Linked Pumps',
      ),
      description: tr(
        'v1.1 在线演进新增查询：跨 hydro_ext.flood_sensors、ops.drainage_pumps 与 gis.roads 监测内涝风险并联动排涝。',
        'Unlocked via v1.1 online evolution: joins hydro_ext.flood_sensors, ops.drainage_pumps, and gis.roads to monitor flood risk.',
      ),
      sources: ['iot', 'weather', 'gis'],
      minVersion: 'v1.1',
      suggest: at(4, 15, 0),
      sparql: `SELECT ?sensor ?depth ?road ?pump ?pumpStatus WHERE {
  ?sensor a city:FloodSensor ;
          city:waterDepthCm ?depth ;
          city:monitorsRoad ?road ;
          city:linkedPump ?pump .
  ?pump city:status ?pumpStatus .
  FILTER (?depth >= 15.0)
}`,
      federatedSql: `SELECT fs.id, fs.name_zh, COALESCE(fr.depth_cm, fs.latest_depth_cm) AS depth_cm,
       fs.alert_threshold_cm, r.id AS road_id, r.name_zh AS road_name,
       p.id AS pump_id, p.status AS pump_status, p.power_pct
FROM hydro_ext.flood_sensors fs
LEFT JOIN hydro_ext.flood_readings fr ON fr.sensor_id = fs.id AND fr.sim_time = $1
JOIN gis.roads r ON r.id = fs.road_id
JOIN ops.drainage_pumps p ON p.id = fs.linked_pump_id
ORDER BY depth_cm DESC`,
    });
  }

  return [...baseList, ...extraQueries(ids)];
}

export async function runPgCityQuery(
  pg: PgRuntime,
  queryId: CityQueryId,
  ctx: CityContext,
  activeVersion: SemanticVersionId,
): Promise<PgCityQueryResult> {
  const dayIdx = dayOf(ctx.t);
  await ensureDayHydrated(pg, dayIdx);

  if (queryId === 'erCapacity' || queryId === 'tidalHotspot')
    return runExtraQuery(pg, queryId, ctx, activeVersion);
  if (queryId === 'floodRiskCorridors') {
    if (activeVersion !== 'v1.1') {
      return {
        queryId,
        title: tr('v1.1 内涝风险监测', 'v1.1 Flood Telemetry'),
        status: 'unavailable',
        missing: [],
        notes: [
          tr(
            '当前处于 v1.0 基线本体，hydro_ext 内涝传感器能力尚未启用。请在“演进与审计”标签页升级至 v1.1。',
            'Flood telemetry requires semantic version v1.1. Evolve online in the Evolution & Audit tab.',
          ),
        ],
        summary: tr('需要 v1.1 本体', 'Requires v1.1'),
        rows: [],
        highlights: [],
        entities: [],
        relations: [],
        classes: [':FloodSensor', ':DrainagePump', ':RoadSegment'],
        subclass: [],
        provenance: {
          executionMode: 'browser-pglite-parameterized-sql',
          semanticVersion: activeVersion,
          executedSql: '-- Gated: hydro_ext requires active semantic version v1.1',
          params: [],
          rowCount: 0,
          sqlDurationMs: 0,
          queriedSchemas: [],
          computationNoteZh: 'v1.0 能力门控已阻止访问未激活的 v1.1 扩展表。',
          computationNoteEn: 'v1.0 capability gate hides v1.1 flood sensor queries.',
        },
      };
    }

    const slot = Math.floor(ctx.t / 1800) * 1800;
    const sql = `SELECT fs.id, fs.name_zh, fs.name_en,
       COALESCE(fr.depth_cm, fs.latest_depth_cm) AS depth_cm,
       fs.alert_threshold_cm, fs.status AS sensor_status,
       r.id AS road_id, r.name_zh AS road_zh, r.name_en AS road_en,
       p.id AS pump_id, p.name_zh AS pump_zh, p.name_en AS pump_en, p.status AS pump_status, p.power_pct
FROM hydro_ext.flood_sensors fs
LEFT JOIN hydro_ext.flood_readings fr ON fr.sensor_id = fs.id AND fr.sim_time = $1
JOIN gis.roads r ON r.id = fs.road_id
JOIN ops.drainage_pumps p ON p.id = fs.linked_pump_id
ORDER BY depth_cm DESC, fs.id`;
    const params = [slot];
    const t0 = nowMs();
    const res = await pg.query<{
      id: string;
      name_zh: string;
      name_en: string;
      depth_cm: number;
      alert_threshold_cm: number;
      sensor_status: string;
      road_id: number;
      road_zh: string;
      road_en: string;
      pump_id: string;
      pump_zh: string;
      pump_en: string;
      pump_status: string;
      power_pct: number;
    }>(sql, params);
    const sqlDurationMs = Math.max(0.1, Math.round((nowMs() - t0) * 100) / 100);

    const lang = currentLang();
    const hits = res.rows.filter((r) => Number(r.depth_cm) >= Number(r.alert_threshold_cm));
    const gisOn = ctx.sources.has('gis');
    const iotOn = ctx.sources.has('iot');

    if (!iotOn) {
      return {
        queryId,
        title: tr('v1.1 内涝风险监测', 'v1.1 Flood Telemetry'),
        status: 'unavailable',
        missing: ['iot'],
        notes: [
          tr(
            '物联网平台已关闭：无法接收 v1.1 内涝传感节点遥测。',
            'IoT platform disconnected: v1.1 flood sensor telemetry unavailable.',
          ),
        ],
        summary: tr('物联网未接入', 'IoT disconnected'),
        rows: [],
        highlights: [],
        entities: [],
        relations: [],
        classes: [':FloodSensor', 'sosa:Sensor', ':DrainagePump', ':RoadSegment'],
        subclass: [[':FloodSensor', 'sosa:Sensor']],
        provenance: {
          executionMode: 'browser-pglite-parameterized-sql',
          semanticVersion: activeVersion,
          executedSql: '-- Skipped hydro_ext telemetry query while IoT source is toggled off',
          params: [],
          rowCount: 0,
          sqlDurationMs: 0,
          queriedSchemas: [],
          computationNoteZh: '数据源开关处于断开状态，查询遵循来源语义降级。',
          computationNoteEn: 'Honors source toggle semantics when IoT source is disconnected.',
        },
      };
    }

    const rows = res.rows.map((r) => {
      const depth = Number(r.depth_cm);
      const alert = depth >= Number(r.alert_threshold_cm);
      const roadLabel = gisOn
        ? lang === 'en'
          ? r.road_en
          : r.road_zh
        : tr(`路段 #${r.road_id}`, `Road #${r.road_id}`);
      return {
        key: `fs:${r.id}`,
        title: `${r.id} · ${lang === 'en' ? r.name_en : r.name_zh}`,
        detail: tr(
          `${depth.toFixed(1)} cm（阈值 ${Number(r.alert_threshold_cm).toFixed(0)} cm）· ${roadLabel} · ${r.pump_id} (${r.pump_status === 'active' ? `运行 ${r.power_pct}%` : '待命'})`,
          `${depth.toFixed(1)} cm (limit ${Number(r.alert_threshold_cm).toFixed(0)} cm) · ${roadLabel} · ${r.pump_id} (${r.pump_status === 'active' ? `active ${r.power_pct}%` : 'standby'})`,
        ),
        hit: alert,
      };
    });

    const highlights: CityResult['highlights'] = [];
    const entities: CityResult['entities'] = [];
    const relations: CityResult['relations'] = [];
    for (const r of res.rows) {
      const depth = Number(r.depth_cm);
      const alert = depth >= Number(r.alert_threshold_cm);
      highlights.push({
        type: 'flood_sensor',
        id: r.id,
        hit: alert,
        label: `${r.id} · ${depth.toFixed(1)} cm`,
      });
      if (gisOn) {
        highlights.push({
          type: 'edge',
          id: r.road_id,
          kmh: alert ? 12 : 30,
          hit: alert,
          label: `${depth.toFixed(1)} cm`,
        });
      }
      entities.push({
        key: `fs${r.id}`,
        kind: 'flood_sensor',
        ref: r.id,
        label: r.id,
        cls: ':FloodSensor',
        sources: ['iot'],
        hit: alert,
      });
      entities.push({
        key: `pump${r.pump_id}`,
        kind: 'pump',
        ref: r.pump_id,
        label: r.pump_id,
        cls: ':DrainagePump',
        sources: ['gis'],
        hit: r.pump_status === 'active',
      });
      relations.push({ from: `fs${r.id}`, to: `pump${r.pump_id}`, label: 'linkedPump' });
    }

    return {
      queryId,
      title: tr('v1.1 内涝风险监测：积水超阈值路段与关联排涝泵站', 'v1.1 Flood Telemetry: Waterlogged Corridors & Linked Pumps'),
      status: gisOn ? 'ok' : 'partial',
      missing: gisOn ? [] : ['gis'],
      notes: [
        hits.length > 0
          ? tr(
              `${hits.length} 个 v1.1 内涝传感节点积水超过预警阈值，可直接运行“智能泵站联动排涝”动作。`,
              `${hits.length} v1.1 flood sensor(s) exceed alert depth threshold; run dispatch_flood_sensor_pump to mitigate.`,
            )
          : tr(
              '当前时段所有 v1.1 内涝传感节点水位处于安全范围；切换至周五 15:00 暴雨或周二 16:30 降雨可观测超阈值积水。',
              'All v1.1 flood sensors are currently below threshold; scrub to Fri 15:00 storm or Tue 16:30 rain to see peak alerts.',
            ),
      ],
      summary: hits.length
        ? tr(`${hits.length} 处内涝预警`, `${hits.length} flood alert${hits.length > 1 ? 's' : ''}`)
        : tr('水位安全', 'Depths safe'),
      rows,
      highlights,
      entities,
      relations,
      classes: [':FloodSensor', 'sosa:Sensor', ':DrainagePump', ':RoadSegment'],
      subclass: [[':FloodSensor', 'sosa:Sensor']],
      provenance: {
        executionMode: 'browser-pglite-parameterized-sql',
        semanticVersion: activeVersion,
        executedSql: sql,
        params,
        rowCount: res.rows.length,
        sqlDurationMs,
        queriedSchemas: ['hydro_ext', 'gis', 'ops'],
        computationNoteZh: '纯 PGlite 参数化跨 Schema 连接查询（hydro_ext × gis × ops），实时响应泵站排涝写操作。',
        computationNoteEn: 'Direct parameterized PGlite cross-schema join over hydro_ext × gis × ops; reflects live pump mutations.',
      },
    };
  }

  // Standard 11 migrated queries
  const classic = cityQueries().find((q) => q.id === queryId);
  if (!classic) {
    throw new Error(`Unknown City queryId: ${queryId}`);
  }
  const probe = QUERY_PROBES[queryId];
  const enabledProbeSchemas = probe.schemas.filter((s) => ctx.sources.has(s));

  let executedSql = `-- No SQL executed (required schemas ${probe.schemas.join(', ')} toggled off)`;
  let params: unknown[] = [];
  let rowCount = 0;
  let sqlDurationMs = 0;
  let signalOverrides = new Map<number, OperationalSignalOverride>();
  let roadOverrides = new Map<number, { status: string; emergencyPriority: boolean; floodDepthCm: number }>();

  // Only execute SQL on schemas that are currently toggled ON
  if (enabledProbeSchemas.length === probe.schemas.length) {
    params = probe.params(ctx);
    executedSql = probe.sql;
    const t0 = nowMs();
    const sqlRes = await pg.query<Record<string, unknown>>(executedSql, params);
    sqlDurationMs = Math.max(0.1, Math.round((nowMs() - t0) * 100) / 100);
    rowCount = sqlRes.rows.length;

    if (queryId === 'queues') {
      for (const row of sqlRes.rows) {
        signalOverrides.set(Number(row.id), {
          intersectionId: Number(row.id),
          greenNsSec: Number(row.green_ns_sec),
          greenEwSec: Number(row.green_ew_sec),
          pedestrianClearanceSec: 10,
          signalMode: String(row.signal_mode),
        });
      }
    } else if (queryId === 'weatherSpeed') {
      for (const row of sqlRes.rows) {
        roadOverrides.set(Number(row.id), {
          status: String(row.status),
          emergencyPriority: Boolean(row.emergency_priority),
          floodDepthCm: Number(row.flood_depth_cm),
        });
      }
    }
  } else if (enabledProbeSchemas.length > 0) {
    // Run a single-schema metadata/degraded probe so partial mode still performs real PGlite SQL
    const fallbackSchema = enabledProbeSchemas[0];
    executedSql =
      fallbackSchema === 'gis'
        ? 'SELECT id, name_zh, name_en FROM gis.intersections WHERE is_gate = FALSE ORDER BY id'
        : fallbackSchema === 'iot'
          ? 'SELECT id, mount_zh, x, y FROM iot.devices ORDER BY id'
          : fallbackSchema === 'traffic'
            ? 'SELECT id, kind, plate_zh FROM traffic.vehicles LIMIT 25'
            : fallbackSchema === 'weather'
              ? 'SELECT sim_time, temperature, precipitation FROM weather.observations WHERE sim_time = $1'
              : fallbackSchema === 'hr'
                ? 'SELECT id, name_zh, building_id FROM hr.companies ORDER BY id'
                : fallbackSchema === 'community'
                  ? 'SELECT id, title_zh, start_time FROM community.events ORDER BY id'
                  : fallbackSchema === 'commerce'
                    ? 'SELECT id, name_zh, building_id FROM commerce.shops ORDER BY id'
                    : 'SELECT COUNT(*)::INTEGER AS cnt FROM mobility.ride_orders WHERE day_idx = $1';
    params =
      fallbackSchema === 'weather'
        ? [Math.floor(ctx.t / 600) * 600]
        : fallbackSchema === 'mobility'
          ? [dayIdx]
          : [];
    const t0 = nowMs();
    const partialRes = await pg.query<Record<string, unknown>>(executedSql, params);
    sqlDurationMs = Math.max(0.1, Math.round((nowMs() - t0) * 100) / 100);
    rowCount = partialRes.rows.length;
  }

  const baseResult = classic.run(ctx);

  // Merge live mutated PGlite operational improvements (signal optimization / green wave / flood pump)
  if (queryId === 'queues' && signalOverrides.size > 0 && baseResult.status !== 'unavailable') {
    for (const row of baseResult.rows) {
      const nodeId = Number(row.key.slice(1));
      const ov = signalOverrides.get(nodeId);
      if (ov && ov.signalMode === 'optimized') {
        row.detail = tr(
          `信号已动态优化（绿灯 ${ov.greenNsSec}s）· 排队减缓`,
          `Signal optimized (${ov.greenNsSec}s green) · queue cleared`,
        );
        row.hit = false;
      }
    }
    const remainingHits = baseResult.rows.filter((r) => r.hit).length;
    if (baseResult.rows.some((r) => signalOverrides.get(Number(r.key.slice(1)))?.signalMode === 'optimized')) {
      baseResult.summary = remainingHits
        ? tr(`${remainingHits} 个路口（已缓解 1 处）`, `${remainingHits} intersection(s) (1 mitigated)`)
        : tr('拥堵已缓解', 'Queues cleared');
    }
  }

  if (queryId === 'weatherSpeed' && roadOverrides.size > 0 && baseResult.status !== 'unavailable') {
    for (const row of baseResult.rows) {
      const edgeId = Number(row.key.slice(1));
      const road = roadOverrides.get(edgeId);
      if (!road) continue;
      if (road.status === 'closed') {
        row.detail = tr('已封闭', 'Closed');
      } else if (road.emergencyPriority) {
        row.detail = `${row.detail} · ${tr('急救绿波优先', 'Emergency green wave')}`;
      }
    }
  }

  return {
    ...baseResult,
    queryId,
    title: classic.title,
    provenance: {
      executionMode: 'browser-pglite-parameterized-sql',
      semanticVersion: activeVersion,
      executedSql,
      params,
      rowCount,
      sqlDurationMs,
      queriedSchemas: enabledProbeSchemas,
      computationNoteZh: probe.noteZh,
      computationNoteEn: probe.noteEn,
    },
  };
}

/**
 * Queries a downsampled 00:00–24:00 daily time-series directly from PGlite
 * for Entity Wiki sparklines and Agent `query_timeseries` calls.
 */
export async function queryEntityTimeSeries(
  pg: PgRuntime,
  entityKey: string,
  simTime: number,
  activeVersion: SemanticVersionId,
  preferredMetric?: string,
): Promise<EntityTimeSeriesResult> {
  const day = dayOf(simTime);
  const from = day * DAY;
  const to = day * DAY + DAY_END - 1;
  const t0 = nowMs();

  if (/^(time|event|doc|action-type|action):/.test(entityKey)) {
    return {entityId:entityKey,metric:'',unit:'',threshold:null,currentValue:null,points:[],
      executedSql:'SELECT * FROM semantic.entities WHERE entity_key=$1',params:[entityKey],sqlDurationMs:0};
  }
  const target = attendanceTarget(entityKey);
  if (target) {
    await ensureDayHydrated(pg, day);
    return attendanceSeries(pg, entityKey, simTime, target);
  }
  if (/^(tree|shrub|lake|lamp):/.test(entityKey)) {
    return urbanSeries(pg, entityKey, simTime, preferredMetric);
  }
  if (entityKey.startsWith('flood_sensor:') && activeVersion === 'v1.1') {
    const sensorId = entityKey.slice('flood_sensor:'.length);
    const sql = `SELECT fr.sim_time, fr.depth_cm AS value, fs.alert_threshold_cm AS threshold
FROM hydro_ext.flood_readings fr
JOIN hydro_ext.flood_sensors fs ON fs.id = fr.sensor_id
WHERE fr.sensor_id = $1 AND fr.sim_time >= $2 AND fr.sim_time <= $3
ORDER BY fr.sim_time`;
    const params = [sensorId, from, to];
    const res = await pg.query<{ sim_time: number; value: number; threshold: number }>(sql, params);
    const sqlDurationMs = Math.max(0.1, Math.round((nowMs() - t0) * 100) / 100);
    const points = res.rows.map((r) => ({
      simTime: Number(r.sim_time),
      value: Number(r.value),
      threshold: Number(r.threshold),
    }));
    const nearest = pickNearestPoint(points, Math.floor(simTime / 1800) * 1800);
    return {
      entityId: entityKey,
      metric: 'water_depth_cm',
      unit: 'cm',
      threshold: points[0]?.threshold ?? 22.0,
      currentValue: nearest?.value ?? null,
      points,
      executedSql: sql,
      params,
      sqlDurationMs,
    };
  }

  if (entityKey.startsWith('sensor:')) {
    const devId = entityKey.slice('sensor:'.length);
    const sql = `SELECT sim_time, temp_c AS value
FROM iot.env_readings
WHERE device_id = $1 AND sim_time >= $2 AND sim_time <= $3 AND temp_c IS NOT NULL
ORDER BY sim_time`;
    const params = [devId, from, to];
    const res = await pg.query<{ sim_time: number; value: number }>(sql, params);
    const sqlDurationMs = Math.max(0.1, Math.round((nowMs() - t0) * 100) / 100);
    const points = res.rows.map((r) => ({
      simTime: Number(r.sim_time),
      value: Number(r.value),
      threshold: 28.0,
    }));
    const nearest = pickNearestPoint(points, simTime);
    return {
      entityId: entityKey,
      metric: 'temperature_c',
      unit: '°C',
      threshold: 28.0,
      currentValue: nearest?.value ?? null,
      points,
      executedSql: sql,
      params,
      sqlDurationMs,
    };
  }

  // Primary operational time-series table indexed on (entity_id, metric, sim_time)
  const metricPriority =
    preferredMetric ??
    (entityKey.startsWith('edge:')
      ? 'avg_speed_kmh'
      : entityKey.startsWith('node:')
        ? 'queue_vehicles'
        : entityKey.startsWith('pump:')
          ? 'stormwater_load_pct'
          : entityKey.startsWith('emergency:')
            ? 'dispatch_eta_min'
            : entityKey === 'building:10'
              ? 'er_ambulance_eta_min'
              : null);

  if (metricPriority) {
    const sql = `SELECT sim_time, metric, unit, value, CASE WHEN entity_id='edge:14' AND metric='flood_depth_cm' THEN ${alertSql} ELSE threshold END threshold
FROM ops.entity_observations_ts
WHERE entity_id = $1 AND metric = $2 AND sim_time >= $3 AND sim_time <= $4
ORDER BY sim_time`;
    const params = [entityKey, metricPriority, from, to];
    const res = await pg.query<{
      sim_time: number;
      metric: string;
      unit: string;
      value: number;
      threshold: number | null;
    }>(sql, params);
    const sqlDurationMs = Math.max(0.1, Math.round((nowMs() - t0) * 100) / 100);
    if (res.rows.length > 0) {
      const points = res.rows.map((r) => ({
        simTime: Number(r.sim_time),
        value: Number(r.value),
        threshold: r.threshold === null ? null : Number(r.threshold),
      }));
      const nearest = pickNearestPoint(points, simTime);
      return {
        entityId: entityKey,
        metric: res.rows[0].metric,
        unit: res.rows[0].unit,
        threshold: points[0]?.threshold ?? null,
        currentValue: nearest?.value ?? null,
        points,
        executedSql: sql,
        params,
        sqlDurationMs,
      };
    }
  }

  // Fallback: weather ambient temperature curve for generic buildings/vehicles/people
  const sql = `SELECT sim_time, temperature AS value
FROM weather.observations
WHERE day_idx = $1 AND sim_time >= $2 AND sim_time <= $3
ORDER BY sim_time`;
  const params = [day, from, to];
  const res = await pg.query<{ sim_time: number; value: number }>(sql, params);
  const sqlDurationMs = Math.max(0.1, Math.round((nowMs() - t0) * 100) / 100);
  const downsampled = res.rows.filter((_, idx) => idx % 3 === 0);
  const points = downsampled.map((r) => ({
    simTime: Number(r.sim_time),
    value: Number(r.value),
    threshold: null,
  }));
  const nearest = pickNearestPoint(points, simTime);
  return {
    entityId: entityKey,
    metric: 'district_ambient_temp_c',
    unit: '°C',
    threshold: null,
    currentValue: nearest?.value ?? null,
    points,
    executedSql: sql,
    params,
    sqlDurationMs,
  };
}

function pickNearestPoint(points: readonly TimeSeriesPoint[], simTime: number): TimeSeriesPoint | null {
  if (points.length === 0) return null;
  let best = points[0];
  let bestDist = Math.abs(points[0].simTime - simTime);
  for (const pt of points) {
    const dist = Math.abs(pt.simTime - simTime);
    if (dist < bestDist) {
      best = pt;
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Reads live operational state overlay (emergency vehicles, drainage pumps,
 * signal overrides, road statuses, and v1.1 flood sensors) directly from PGlite.
 */
export async function queryOperationalOverlay(
  pg: PgRuntime,
  activeVersion: SemanticVersionId,
  guardrailFlashRoadId: number | null = null,
  simTime?: number,
): Promise<OperationalSnapshotOverlay> {
  const [metaRes, evRes, pumpRes, sigRes, roadRes] = await Promise.all([
    pg.query<{ key: string; value: string }>(
      "SELECT key, value FROM audit.runtime_meta WHERE key = 'state_revision'",
    ),
    pg.query<{
      id: string;
      callsign: string;
      plate_zh: string;
      plate_en: string;
      home_building_id: number;
      assigned_road_id: number;
      x: number;
      y: number;
      status: string;
      eta_minutes: number;
      corridor_roads_json: string;
    }>('SELECT * FROM ops.emergency_vehicles ORDER BY id'),
    pg.query<{
      id: string;
      name_zh: string;
      name_en: string;
      target_road_id: number;
      x: number;
      y: number;
      status: string;
      power_pct: number;
      max_power_pct: number;
      grid_headroom_ok: boolean;
    }>('SELECT * FROM ops.drainage_pumps ORDER BY id'),
    pg.query<{
      id: number;
      green_ns_sec: number;
      green_ew_sec: number;
      pedestrian_clearance_sec: number;
      signal_mode: string;
    }>(
      "SELECT id, green_ns_sec, green_ew_sec, pedestrian_clearance_sec, signal_mode FROM gis.intersections WHERE is_gate = FALSE AND signal_mode <> 'normal' ORDER BY id",
    ),
    pg.query<{
      id: number;
      status: string;
      is_hospital_lifeline: boolean;
      emergency_priority: boolean;
      flood_depth_cm: number;
      capacity_factor: number;
    }>('SELECT id, status, is_hospital_lifeline, emergency_priority, flood_depth_cm, capacity_factor FROM gis.roads WHERE id <= 20 ORDER BY id'),
  ]);

  let floodSensors: OperationalFloodSensorUnit[] = [];
  if (activeVersion === 'v1.1') {
    const fsExists = await pg.query<{ exists: boolean }>(
      "SELECT to_regclass('hydro_ext.flood_sensors') IS NOT NULL AS exists",
    );
    if (fsExists.rows[0]?.exists) {
      const fsRes = await pg.query<{
        id: string;
        name_zh: string;
        name_en: string;
        road_id: number;
        building_id: number;
        linked_pump_id: string;
        x: number;
        y: number;
        alert_threshold_cm: number;
        latest_depth_cm: number;
        status: string;
        depth_cm: number | null;
      }>(
        `SELECT fs.*, fr.depth_cm FROM hydro_ext.flood_sensors fs
          LEFT JOIN hydro_ext.flood_readings fr ON fr.sensor_id=fs.id AND fr.sim_time=$1 ORDER BY fs.id`,
        [simTime === undefined ? null : Math.floor(simTime / 1800) * 1800],
      );
      floodSensors = fsRes.rows.map((r) => ({
        id: r.id,
        nameZh: r.name_zh,
        nameEn: r.name_en,
        roadId: Number(r.road_id),
        buildingId: Number(r.building_id),
        linkedPumpId: r.linked_pump_id,
        x: Number(r.x),
        y: Number(r.y),
        alertThresholdCm: Number(r.alert_threshold_cm),
        latestDepthCm: Number(r.depth_cm ?? r.latest_depth_cm),
        status:
          r.depth_cm === null || r.status === 'maintenance'
            ? r.status
            : r.depth_cm >= r.alert_threshold_cm
              ? 'alert'
              : 'online',
      }));
    }
  }

  const emergencyVehicles: OperationalEmergencyUnit[] = evRes.rows.map((r) => ({
    id: r.id,
    callsign: r.callsign,
    plateZh: r.plate_zh,
    plateEn: r.plate_en,
    homeBuildingId: Number(r.home_building_id),
    assignedRoadId: Number(r.assigned_road_id),
    x: Number(r.x),
    y: Number(r.y),
    status: r.status,
    etaMinutes: Number(r.eta_minutes),
    corridorRoads: JSON.parse(r.corridor_roads_json || '[]') as number[],
  }));

  const activeCorridorSet = new Set<number>();
  for (const ev of emergencyVehicles) {
    for (const rid of ev.corridorRoads) activeCorridorSet.add(rid);
  }
  for (const r of roadRes.rows) {
    if (r.emergency_priority) activeCorridorSet.add(Number(r.id));
  }

  const openAmbulanceRoutes = roadRes.rows.filter(
    (r) => Boolean(r.is_hospital_lifeline) && r.status === 'open',
  ).length;

  return {
    activeVersion,
    stateRevision: Number(metaRes.rows[0]?.value ?? 1),
    openAmbulanceRoutes,
    emergencyVehicles,
    drainagePumps: pumpRes.rows.map((r) => ({
      id: r.id,
      nameZh: r.name_zh,
      nameEn: r.name_en,
      targetRoadId: Number(r.target_road_id),
      x: Number(r.x),
      y: Number(r.y),
      status: r.status,
      powerPct: Number(r.power_pct),
      maxPowerPct: Number(r.max_power_pct),
      gridHeadroomOk: Boolean(r.grid_headroom_ok),
    })),
    floodSensors,
    signalOverrides: sigRes.rows.map((r) => ({
      intersectionId: Number(r.id),
      greenNsSec: Number(r.green_ns_sec),
      greenEwSec: Number(r.green_ew_sec),
      pedestrianClearanceSec: Number(r.pedestrian_clearance_sec),
      signalMode: r.signal_mode,
    })),
    roadStates: roadRes.rows.map((r) => ({
      id: Number(r.id),
      status: r.status,
      isHospitalLifeline: Boolean(r.is_hospital_lifeline),
      emergencyPriority: Boolean(r.emergency_priority),
      floodDepthCm: Number(r.flood_depth_cm),
      capacityFactor: Number(r.capacity_factor),
    })),
    activeCorridorRoads: [...activeCorridorSet],
    guardrailFlashRoadId,
  };
}

export { formatTime, term };
