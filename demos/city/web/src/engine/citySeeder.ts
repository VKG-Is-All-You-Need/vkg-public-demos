import {graphSeed} from './cityGraphSchema';
/**
 * Deterministic multi-schema seeder for `demos/city` PGlite WASM database.
 *
 * Translates the deterministic 7-day urban simulation (`lib/geo/*`, `lib/city/*`)
 * into batched PostgreSQL INSERT statements across all 8 domain schemas + `ops` + `audit`,
 * plus idempotent `v1.1` `hydro_ext` flood-sensor seeds.
 */
import { identityRows, visitRows } from './visitSeed';
import { city } from '../lib/geo/city';
import { termIn } from '../lib/geo/names';
import { rectCenter } from '../lib/geo/spatial';
import { shops } from '../lib/city/commerce';
import {
  carOwners,
  companies,
  events,
  people,
  shiftsOf,
} from '../lib/city/people';
import {
  purchasesOf,
  sessionsOf,
  tapsOf,
} from '../lib/city/records';
import { platformOf } from '../lib/city/plans';
import { brightnessAt, lampSpots, plantings } from '../lib/city/urban';
import { BUS_LOOP, gates, isGate, nodeById, roads, rushAt, speedAt } from '../lib/city/roads';
import { ENV_SENSORS, STATION, FAULTS, readingAt } from '../lib/city/sensors';
import { DAY, DAY_COUNT, DAY_END, at, hours } from '../lib/city/time';
import { tripsOf } from '../lib/city/traffic';
import { vehicles } from '../lib/city/vehicles';
import { observationAt, rainAt } from '../lib/city/weather';
import { CITY_SEMANTIC_BUNDLES } from './semanticBundles';

function sqlStr(value: string | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replace(/'/g, "''")}'`;
}

function sqlNum(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'NULL';
  return String(value);
}

function sqlBool(value: boolean): string {
  return value ? 'TRUE' : 'FALSE';
}

function batchInsert(
  table: string,
  columns: readonly string[],
  rows: readonly string[],
  conflictClause = '',
  chunkSize = 400,
): string[] {
  if (rows.length === 0) return [];
  const chunks: string[] = [];
  const prefix = `INSERT INTO ${table} (${columns.join(', ')}) VALUES\n`;
  const suffix = conflictClause ? `\n${conflictClause};` : ';';
  for (let i = 0; i < rows.length; i += chunkSize) {
    const slice = rows.slice(i, i + chunkSize);
    chunks.push(`${prefix}${slice.join(',\n')}${suffix}`);
  }
  return chunks;
}

// One JSON payload per batch avoids parsing tens of thousands of SQL tuples in WASM.
function insertRecords(table: string, columns: string[], rows: (string | number | null)[][]): string[] {
  const sql: string[] = [];
  for (let i = 0; i < rows.length; i += 2000) {
    const data = rows.slice(i, i + 2000).map(row => Object.fromEntries(columns.map((col, j) => [col, row[j]])));
    sql.push(`INSERT INTO ${table} SELECT * FROM json_populate_recordset(NULL::${table}, ${sqlStr(JSON.stringify(data))}) ON CONFLICT DO NOTHING;`);
  }
  return sql;
}

const HOSPITAL_BUILDING_ID = 10;
const HOSPITAL_LIFELINE_EDGE_ID = 14;

export interface FloodSensorSeedSpec {
  id: string;
  nameZh: string;
  nameEn: string;
  roadId: number;
  buildingId: number;
  linkedPumpId: string;
  x: number;
  y: number;
  alertThresholdCm: number;
  peakBonusCm: number;
}

export const V11_FLOOD_SENSORS: readonly FloodSensorSeedSpec[] = [
  {
    id: 'FS-01',
    nameZh: '医院西涵洞水位计',
    nameEn: 'Hospital West Culvert Flood Sensor',
    roadId: 14,
    buildingId: 10,
    linkedPumpId: 'PUMP-01',
    x: 320,
    y: 265,
    alertThresholdCm: 22.0,
    peakBonusCm: 0,
  },
  {
    id: 'FS-02',
    nameZh: '中心大道下穿水位计',
    nameEn: 'Central Ave Underpass Flood Sensor',
    roadId: 16,
    buildingId: 16,
    linkedPumpId: 'PUMP-02',
    x: 480,
    y: 315,
    alertThresholdCm: 20.0,
    peakBonusCm: 18.5,
  },
  {
    id: 'FS-03',
    nameZh: '星河商场低洼水位计',
    nameEn: 'Galaxy Plaza Basin Flood Sensor',
    roadId: 18,
    buildingId: 15,
    linkedPumpId: 'PUMP-03',
    x: 595,
    y: 295,
    alertThresholdCm: 25.0,
    peakBonusCm: 10.0,
  },
  {
    id: 'FS-04',
    nameZh: '湖滨公园滞洪口水位计',
    nameEn: 'Lakeside Park Spillway Flood Sensor',
    roadId: 19,
    buildingId: 14,
    linkedPumpId: 'PUMP-03',
    x: 652,
    y: 420,
    alertThresholdCm: 25.0,
    peakBonusCm: 7.5,
  },
];

function syntheticFloodDepthAt(edgeId: number, simTime: number, bonus = 0): number {
  const rain = rainAt(simTime);
  const basePuddle =
    edgeId === 14 ? 2.4 : edgeId === 16 ? 3.1 : edgeId === 18 ? 1.8 : edgeId === 19 ? 2.0 : 1.0;
  const rainBoost =
    edgeId === 14
      ? 37.5
      : edgeId === 16
        ? 30.0 + bonus * 0.5
        : edgeId === 18
          ? 21.0 + bonus * 0.3
          : edgeId === 19
            ? 18.0 + bonus * 0.25
            : 12.0;
  return Math.round((basePuddle + rain * rainBoost) * 10) / 10;
}

export function buildCityBaseSeedSql(): string[] {
  const statements: string[] = [];

  // 1. gis.buildings
  const buildingRows = city.buildings.map((b) => {
    const isCritical = b.id === HOSPITAL_BUILDING_ID;
    return `(${b.id}, ${sqlStr(b.name)}, ${sqlStr(termIn(b.name, 'en'))}, ${sqlStr(b.kind)}, ${b.floors}, ${b.footprint.x}, ${b.footprint.y}, ${b.footprint.w}, ${b.footprint.h}, ${sqlBool(isCritical)}, ${isCritical ? 1 : 0})`;
  });
  statements.push(
    ...batchInsert(
      'gis.buildings',
      ['id', 'name_zh', 'name_en', 'kind', 'floors', 'x', 'y', 'w', 'h', 'is_critical', 'min_ambulance_routes'],
      buildingRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );

  // 2. gis.intersections (road nodes + edge gates)
  const allNodes = [...roads.nodes, ...gates.map((g) => g.node)];
  const intersectionRows = allNodes.map((n) => {
    const gate = isGate(n.id);
    return `(${n.id}, ${sqlStr(n.name)}, ${sqlStr(termIn(n.name, 'en'))}, ${n.x}, ${n.y}, ${sqlBool(gate)}, 25, 25, 60, 10, 'normal')`;
  });
  statements.push(
    ...batchInsert(
      'gis.intersections',
      ['id', 'name_zh', 'name_en', 'x', 'y', 'is_gate', 'green_ns_sec', 'green_ew_sec', 'cycle_sec', 'pedestrian_clearance_sec', 'signal_mode'],
      intersectionRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );

  // 3. gis.roads (internal road segments + gate connectors)
  const allEdges = [...roads.edges, ...gates.map((g) => g.edge)];
  const roadRows = allEdges.map((e) => {
    const lifeline = e.id === HOSPITAL_LIFELINE_EDGE_ID;
    return `(${e.id}, ${sqlStr(e.name)}, ${sqlStr(termIn(e.name, 'en'))}, ${e.a}, ${e.b}, ${sqlStr(e.axis)}, ${Math.round(e.length * 10) / 10}, ${Math.round(e.factor * 1000) / 1000}, 1.0, 'open', ${sqlBool(lifeline)}, FALSE, ${syntheticFloodDepthAt(e.id, at(0, 8, 30))})`;
  });
  statements.push(
    ...batchInsert(
      'gis.roads',
      ['id', 'name_zh', 'name_en', 'node_a', 'node_b', 'axis', 'length_m', 'base_factor', 'capacity_factor', 'status', 'is_hospital_lifeline', 'emergency_priority', 'flood_depth_cm'],
      roadRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );

  statements.push(
    'UPDATE gis.roads SET depression_m = 2.6 WHERE id = 14',
    "INSERT INTO traffic.departure_corridors VALUES ('starlight', 14, 7, 0.2, 37) ON CONFLICT DO NOTHING",
  );

  // 4. gis.stations & gis.parks
  const stationRows = city.stations.map(
    (s) => `(${s.id}, ${sqlStr(s.name)}, ${sqlStr(termIn(s.name, 'en'))}, ${sqlStr(s.line)}, ${sqlStr(termIn(s.line, 'en'))}, ${s.location.x}, ${s.location.y})`,
  );
  statements.push(
    ...batchInsert(
      'gis.stations',
      ['id', 'name_zh', 'name_en', 'line_zh', 'line_en', 'x', 'y'],
      stationRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );
  const parkRows = city.parks.map(
    (p) => `(${p.id}, ${sqlStr(p.name)}, ${sqlStr(termIn(p.name, 'en'))}, ${p.lake.center.x}, ${p.lake.center.y})`,
  );
  statements.push(
    ...batchInsert(
      'gis.parks',
      ['id', 'name_zh', 'name_en', 'lake_x', 'lake_y'],
      parkRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );

  // 5. traffic.vehicles & traffic.signal_phases
  const vehicleRows = vehicles.map(
    (v) =>
      `(${sqlStr(v.id)}, ${sqlStr(v.kind)}, ${sqlStr(v.role)}, ${sqlStr(v.plate)}, ${sqlStr(termIn(v.plate, 'en'))}, ${sqlStr(v.driver ?? null)}, ${sqlStr(v.owner ?? null)})`,
  );
  statements.push(
    ...batchInsert(
      'traffic.vehicles',
      ['id', 'kind', 'role', 'plate_zh', 'plate_en', 'driver_id', 'owner_id'],
      vehicleRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );
  const signalRows = roads.nodes.map((n) => {
    const phaseOffset = (n.x / 160) * 13 + (n.y / 180) * 7;
    return `(${n.id}, 60, 25, 25, ${phaseOffset}, 'normal')`;
  });
  statements.push(
    ...batchInsert(
      'traffic.signal_phases',
      ['intersection_id', 'cycle_sec', 'ns_green_sec', 'ew_green_sec', 'phase_offset_sec', 'signal_mode'],
      signalRows,
      'ON CONFLICT (intersection_id) DO NOTHING',
    ),
  );

  // 6. iot.devices & iot.env_readings
  const deviceRows = [
    ...ENV_SENSORS.map(
      (s) =>
        `(${sqlStr(s.id)}, 'env', ${sqlNum(s.buildingId ?? null)}, ${sqlStr(s.mount)}, ${sqlStr(termIn(s.mount, 'en'))}, ${s.at.x}, ${s.at.y})`,
    ),
    ...shops.map((sh) => {
      const b = city.buildings.find((item) => item.id === sh.buildingId)!;
      const c = rectCenter(b.footprint);
      return `(${sqlStr(sh.sensor)}, 'footfall', ${sh.buildingId}, '商店入口', 'Shop entrance', ${c.x}, ${c.y})`;
    }),
  ];
  statements.push(
    ...batchInsert(
      'iot.devices',
      ['id', 'kind', 'building_id', 'mount_zh', 'mount_en', 'x', 'y'],
      deviceRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );

  // Sample env readings every 30 min across 7 days + exact query suggest instants
  const envTimestamps = new Set<number>();
  for (let d = 0; d < DAY_COUNT; d += 1) {
    for (let sec = 0; sec < DAY_END; sec += 1800) {
      envTimestamps.add(d * DAY + sec);
    }
  }
  envTimestamps.add(at(3, 14, 30));
  envTimestamps.add(at(5, 14, 0));
  const envReadingRows: string[] = [];
  for (const simTime of envTimestamps) {
    for (const sensor of ENV_SENSORS) {
      const r = readingAt(sensor, simTime);
      const fault = FAULTS.find((f) => f.sensor === sensor.id && simTime >= f.from && simTime < f.to)?.kind ?? null;
      envReadingRows.push(
        `(${sqlStr(sensor.id)}, ${simTime}, ${sqlNum(r?.temperature ?? null)}, ${sqlNum(r?.humidity ?? null)}, ${sqlStr(fault)})`,
      );
    }
  }
  statements.push(
    ...batchInsert(
      'iot.env_readings',
      ['device_id', 'sim_time', 'temp_c', 'humidity', 'fault_kind'],
      envReadingRows,
      'ON CONFLICT (device_id, sim_time) DO NOTHING',
      500,
    ),
  );

  // 7. weather.observations (7 days × 144 10-min intervals)
  const weatherRows: string[] = [];
  for (let d = 0; d < DAY_COUNT; d += 1) {
    for (let sec = 0; sec < DAY_END; sec += 600) {
      const t = d * DAY + sec;
      const o = observationAt(t);
      weatherRows.push(
        `(${o.ts}, ${d}, ${o.temperature}, ${o.humidity}, ${o.precipitation}, ${o.visibility}, ${o.wind}, ${sqlStr(o.condition)}, ${sqlStr(termIn(o.condition, 'en'))})`,
      );
    }
  }
  statements.push(
    ...batchInsert(
      'weather.observations',
      ['sim_time', 'day_idx', 'temperature', 'humidity', 'precipitation', 'visibility', 'wind', 'condition_zh', 'condition_en'],
      weatherRows,
      'ON CONFLICT (sim_time) DO NOTHING',
    ),
  );

  statements.push(...insertRecords('community.people', ['id','name_zh','name_en','role_zh','role_en'], identityRows()));

  // 8. commerce.shops
  const shopRows = shops.map(
    (s) =>
      `(${sqlStr(s.slug)}, ${sqlStr(s.ownerId)}, ${sqlStr(s.staffId)}, ${s.id}, ${s.buildingId}, ${sqlStr(s.sensor)}, ${sqlStr(s.name)}, ${sqlStr(termIn(s.name, 'en'))}, ${sqlStr(s.category)}, ${sqlStr(termIn(s.category, 'en'))}, ${s.open[0]}, ${s.open[1]})`,
  );
  statements.push(
    ...batchInsert(
      'commerce.shops',
      ['slug', 'owner_id', 'staff_id', 'id', 'building_id', 'sensor_id', 'name_zh', 'name_en', 'category_zh', 'category_en', 'open_sec', 'close_sec'],
      shopRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );

  // 9. hr.companies, hr.employment, hr.parking_permits
  const companyRows = companies.map(
    (c) => `(${sqlStr(c.slug)}, ${c.id}, ${sqlStr(c.name)}, ${sqlStr(termIn(c.name, 'en'))}, ${c.buildingId})`,
  );
  statements.push(
    ...batchInsert(
      'hr.companies',
      ['slug', 'id', 'name_zh', 'name_en', 'building_id'],
      companyRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );
  const empRows = people
    .filter((p) => p.companyId !== undefined)
    .map((p) => `(${sqlStr(p.id)}, ${p.companyId!})`);
  statements.push(
    ...batchInsert(
      'hr.employment',
      ['person_id', 'company_id'],
      empRows,
      'ON CONFLICT (person_id) DO NOTHING',
    ),
  );
  const permitRows = carOwners.map((owner) => {
    const v = vehicles.find((item) => item.owner === owner.person)!;
    return `(${sqlStr(owner.person)}, ${owner.companyId}, ${sqlStr(v.plate)}, ${sqlStr(v.id)})`;
  });
  statements.push(
    ...batchInsert(
      'hr.parking_permits',
      ['person_id', 'company_id', 'plate_zh', 'vehicle_id'],
      permitRows,
      'ON CONFLICT (person_id) DO NOTHING',
    ),
  );

  // 10. community.residents, events, event_attendance
  const residentRows = people.map(
    (p) =>
      `(${sqlStr(p.id)}, ${sqlStr(p.name ?? null)}, ${sqlStr(p.name ? termIn(p.name, 'en') : null)}, ${sqlStr(p.role ?? null)}, ${sqlStr(p.role ? termIn(p.role, 'en') : null)}, ${sqlNum(p.homeId ?? null)}, ${sqlBool(p.persona)}, ${sqlStr(p.card)}, ${sqlStr(p.member ?? null)})`,
  );
  statements.push(
    ...batchInsert(
      'community.residents',
      ['id', 'name_zh', 'name_en', 'role_zh', 'role_en', 'home_building_id', 'is_persona', 'card_id', 'member_id'],
      residentRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );
  statements.push(`UPDATE community.residents r SET name_zh = p.name_zh, name_en = p.name_en,
    role_zh = p.role_zh, role_en = p.role_en FROM community.people p WHERE r.id = p.id;`);
  const eventRows = events.map(
    (e) =>
      `(${e.id}, ${sqlStr(e.title)}, ${sqlStr(termIn(e.title, 'en'))}, ${sqlStr(e.venue.kind)}, ${e.venue.id}, ${e.start}, ${e.end})`,
  );
  statements.push(
    ...batchInsert(
      'community.events',
      ['id', 'title_zh', 'title_en', 'venue_kind', 'venue_id', 'start_time', 'end_time'],
      eventRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );
  const attRows = events.flatMap((e) =>
    e.attendees.map((pid) => `(${e.id}, ${sqlStr(pid)})`),
  );
  statements.push(
    ...batchInsert(
      'community.event_attendance',
      ['event_id', 'person_id'],
      attRows,
      'ON CONFLICT (event_id, person_id) DO NOTHING',
    ),
  );

  // 11. ops.emergency_vehicles & ops.drainage_pumps
  // Begin at the congested Central Ave junction, at the start of the detour.
  const ambulanceStart = nodeById.get(3)!;
  const evRows = [
    `('AMB-01', '急救 01 号', '沪A·12001', 'SH-A 12001', 10, 16, ${ambulanceStart.x}, ${ambulanceStart.y}, 'standby', 6.8, '[]')`,
    `('AMB-02', '应急 02 号', '沪A·12002', 'SH-A 12002', 10, 16, 480, 336, 'standby', 7.4, '[]')`,
  ];
  statements.push(
    ...batchInsert(
      'ops.emergency_vehicles',
      ['id', 'callsign', 'plate_zh', 'plate_en', 'home_building_id', 'assigned_road_id', 'x', 'y', 'status', 'eta_minutes', 'corridor_roads_json'],
      evRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );
  const pumpRows = [
    `('PUMP-01', '医院西涵洞排涝泵站', 'Hospital West Culvert Pump', 14, 328, 290, 'standby', 25, 100, TRUE)`,
    `('PUMP-02', '中心站下穿排涝泵站', 'Central Underpass Pump', 16, 472, 342, 'standby', 30, 100, TRUE)`,
    `('PUMP-03', '星河湖滨强排泵站', 'Lakeside Galaxy Pump', 18, 632, 350, 'standby', 20, 100, TRUE)`,
  ];
  statements.push(
    ...batchInsert(
      'ops.drainage_pumps',
      ['id', 'name_zh', 'name_en', 'target_road_id', 'x', 'y', 'status', 'power_pct', 'max_power_pct', 'grid_headroom_ok'],
      pumpRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );

  // Spatial inventory shares its IDs and coordinates with the instanced GLBs.
  const { lake, id: parkId } = city.parks[0];
  statements.push(
    ...batchInsert('weather.stations', ['id', 'name_zh', 'name_en', 'x', 'y'], [
      `(${sqlStr(STATION.id)}, ${sqlStr(STATION.name)}, ${sqlStr(termIn(STATION.name, 'en'))}, ${STATION.at.x}, ${STATION.at.y})`,
    ], 'ON CONFLICT DO NOTHING'),
    `INSERT INTO gis.park_context VALUES ('lakeside', ${parkId}, 2, ${sqlStr(STATION.id)}, 'PUMP-03') ON CONFLICT DO NOTHING;`,
    `INSERT INTO gis.water_bodies VALUES ('lakeside', 'lakeside', '湖滨人工湖', 'Lakeside Lake', ${Math.round(Math.PI * lake.rx * lake.ry)}) ON CONFLICT DO NOTHING;`,
    ...batchInsert('gis.plantings',
      ['kind', 'id', 'x', 'y', 'species_zh', 'species_en', 'role_zh', 'role_en', 'dbh_cm', 'height_m',
       'radius_m', 'planted', 'healthy', 'drip', 'road_id', 'park_slug', 'weather_id', 'sensor_id'],
      plantings.map((a) => `(${sqlStr(a.type)}, ${a.id}, ${a.p.x}, ${a.p.y},
        ${sqlStr(a.speciesZh)}, ${sqlStr(a.speciesEn)}, ${sqlStr(a.roleZh)}, ${sqlStr(a.roleEn)},
        ${a.dbh}, ${a.height.toFixed(2)}, ${a.radius.toFixed(2)}, ${a.planted}, ${a.id % 17 !== 0},
        ${a.id % 3 !== 0}, ${sqlNum(a.edgeId)}, ${sqlStr(a.edgeId ? null : 'lakeside')},
        ${sqlStr(STATION.id)}, ${sqlStr(a.sensorId)})`),
      'ON CONFLICT DO NOTHING'),
    ...batchInsert('gis.street_lights', ['id', 'x', 'y', 'road_id', 'sensor_id', 'rated_watts'],
      lampSpots.map((a) => `(${a.id}, ${a.p.x}, ${a.p.y}, ${a.edgeId}, ${sqlStr(a.sensorId)}, ${a.ratedWatts})`),
      'ON CONFLICT DO NOTHING'),
    ...batchInsert('iot.lamp_schedule', ['second_of_day', 'brightness_pct'],
      Array.from({ length: DAY_END / 600 }, (_, i) => {
        const t = i * 600;
        return `(${t}, ${brightnessAt(t)})`;
      }), 'ON CONFLICT DO NOTHING'),
    ...batchInsert('gis.bus_stops', ['id', 'x', 'y'], BUS_LOOP.map((id) => {
      const p = platformOf(id);
      return `(${id}, ${p.x}, ${p.y})`;
    }), 'ON CONFLICT DO NOTHING'),
  );

  // 12. ops.entity_observations_ts (30-min cadence across all 7 days for hero Wiki sparklines)
  const tsRows: string[] = [];
  const heroNodes = [2, 3, 7, 8];
  const heroEdges = [2, 6, 14, 16, 18];
  // Use the same culvert alert level before and after gauge onboarding.
  const culvertAlert = V11_FLOOD_SENSORS.find(sensor => sensor.id === 'FS-01')!.alertThresholdCm;
  for (let d = 0; d < DAY_COUNT; d += 1) {
    for (let sec = 0; sec < DAY_END; sec += 1800) {
      const simTime = d * DAY + sec;
      const rush = rushAt(simTime);
      const rain = rainAt(simTime);

      // Hospital ambulance response ETA
      const eta = Math.round((3.4 + rush * 3.8 + rain * 1.9) * 10) / 10;
      tsRows.push(`('building:10', 'er_ambulance_eta_min', 'min', ${simTime}, ${eta}, 5.0)`);
      tsRows.push(`('emergency:AMB-01', 'dispatch_eta_min', 'min', ${simTime}, ${simTime === at(0, 8, 30) ? 6.8 : eta}, 5.0)`);
      tsRows.push(`('emergency:AMB-02', 'dispatch_eta_min', 'min', ${simTime}, ${Math.round((eta + 0.6) * 10) / 10}, 5.0)`);

      // Hero intersection queues
      for (const nid of heroNodes) {
        const nodeFactor = nid === 7 ? 1.15 : nid === 8 ? 1.35 : 0.9;
        const qVal = Math.round((0.8 + rush * 4.4 * nodeFactor + rain * 1.2) * 10) / 10;
        tsRows.push(`(${sqlStr(`node:${nid}`)}, 'queue_vehicles', 'veh', ${simTime}, ${qVal}, 3.0)`);
      }

      // Hero road speed & flood depth
      for (const eid of heroEdges) {
        const edge = roads.edges.find((e) => e.id === eid)!;
        const kmh = Math.round(speedAt(edge, simTime) * 3.6 * 10) / 10;
        const depth = syntheticFloodDepthAt(eid, simTime);
        tsRows.push(`(${sqlStr(`edge:${eid}`)}, 'avg_speed_kmh', 'km/h', ${simTime}, ${kmh}, 20.0)`);
        tsRows.push(`(${sqlStr(`edge:${eid}`)}, 'flood_depth_cm', 'cm', ${simTime}, ${depth}, ${eid === HOSPITAL_LIFELINE_EDGE_ID ? culvertAlert : 15.0})`);
      }

      // Hero drainage pumps stormwater load %
      const load1 = Math.round(18 + rain * 72);
      const load2 = Math.round(22 + rain * 74);
      const load3 = Math.round(15 + rain * 64);
      tsRows.push(`('pump:PUMP-01', 'stormwater_load_pct', '%', ${simTime}, ${load1}, 75.0)`);
      tsRows.push(`('pump:PUMP-02', 'stormwater_load_pct', '%', ${simTime}, ${load2}, 75.0)`);
      tsRows.push(`('pump:PUMP-03', 'stormwater_load_pct', '%', ${simTime}, ${load3}, 75.0)`);
    }
  }
  statements.push(
    ...batchInsert(
      'ops.entity_observations_ts',
      ['entity_id', 'metric', 'unit', 'sim_time', 'value', 'threshold'],
      tsRows,
      'ON CONFLICT (entity_id, metric, sim_time) DO NOTHING',
      500,
    ),
  );

  // 13. Initial operational Wiki notes
  const bootIso = new Date().toISOString();
  const initialNotes = [
    `('NOTE-INIT-01', 'building:10', 'system', 'Ontology Seeder', ${at(0, 8, 30)}, 'v1.0', NULL, 'committed', '市立医院生命线建档', 'City Hospital Lifeline Baseline', '市立医院依赖 [[edge:14]]（梧桐路急救通道）维持 120 急救出车；依据 HospitalLifelineAccessShape 约束，医院至少需保留 1 条开放生命线通道。', 'City Hospital relies on [[edge:14]] for ambulance dispatch; HospitalLifelineAccessShape requires >= 1 open ambulance corridor.', '基线建档 · openAmbulanceRoutes = 1', 'Baseline · openAmbulanceRoutes = 1', ${sqlStr(bootIso)})`,
    `('NOTE-INIT-02', 'edge:14', 'system', 'Ontology Seeder', ${at(0, 8, 30)}, 'v1.0', NULL, 'committed', '医院西侧急救生命线属性', 'Hospital Lifeline Corridor Designation', '本路段直接连接 [[building:10]] 西门与 [[node:7]]，并由 [[pump:PUMP-01]] 负责涵洞积水排涝。', 'Directly connects [[building:10]] west gate to [[node:7]], protected against flooding by [[pump:PUMP-01]].', 'is_hospital_lifeline = true', 'is_hospital_lifeline = true', ${sqlStr(bootIso)})`,
    `('NOTE-INIT-03', 'node:7', 'system', 'Ontology Seeder', ${at(0, 18, 15)}, 'v1.0', NULL, 'committed', '晚高峰信控基线监测', 'Evening Rush Signal Baseline', '梧桐路 × 人民路路口紧邻 [[building:10]]，工作日 18:15 晚高峰期间红灯排队显著上升，可通过 adjust_signal_timing 优化绿信比。', 'Adjacent to [[building:10]]; red-light queues surge around 18:15 weekday rush and can be mitigated via adjust_signal_timing.', 'green_ns_sec = 25s / green_ew_sec = 25s', 'green_ns_sec = 25s / green_ew_sec = 25s', ${sqlStr(bootIso)})`,
  ];
  statements.push(
    ...batchInsert(
      'ops.entity_notes',
      ['note_id', 'entity_key', 'author_type', 'author_label', 'sim_time', 'semantic_version', 'audit_id', 'status', 'title_zh', 'title_en', 'body_zh', 'body_en', 'delta_summary_zh', 'delta_summary_en', 'created_at'],
      initialNotes,
      'ON CONFLICT (note_id) DO NOTHING',
    ),
  );

  // 14. audit.semantic_versions & audit.runtime_meta
  const v10 = CITY_SEMANTIC_BUNDLES['v1.0'];
  const v11 = CITY_SEMANTIC_BUNDLES['v1.1'];
  statements.push(`
INSERT INTO audit.semantic_versions (version, label, active, ontology_sha256, mapping_sha256, evolved_at)
VALUES
  ('v1.0', ${sqlStr(v10.labelZh)}, TRUE, ${sqlStr(v10.ontologySha256)}, ${sqlStr(v10.mappingSha256)}, ${sqlStr(bootIso)}),
  ('v1.1', ${sqlStr(v11.labelZh)}, FALSE, ${sqlStr(v11.ontologySha256)}, ${sqlStr(v11.mappingSha256)}, NULL)
ON CONFLICT (version) DO NOTHING;`);
  statements.push(`
INSERT INTO audit.runtime_meta (key, value)
VALUES ('state_revision', '1'), ('active_version', 'v1.0')
ON CONFLICT (key) DO NOTHING;`);

  statements.push(graphSeed(sqlStr));
  return statements;
}

/**
 * Generates idempotent SQL to hydrate day-level mobility, commerce, IoT footfall,
 * and HR work-session records for a given day (0..6).
 */
export function buildDayEventSeedSql(day: number): string[] {
  const statements: string[] = [];

  // hr.work_sessions
  const sessions = sessionsOf(day);
  const sessionRows = sessions.map(
    (s) => `(${day}, ${sqlStr(s.personId)}, ${s.companyId}, ${s.start}, ${s.end})`,
  );
  statements.push(
    ...batchInsert(
      'hr.work_sessions',
      ['day_idx', 'person_id', 'company_id', 'start_time', 'end_time'],
      sessionRows,
    ),
  );

  statements.push(...insertRecords('mobility.visits',
    ['visit_id', 'day_idx', 'person_id', 'venue_key', 'kind', 'sim_time', 'end_time', 'shop_id'], visitRows(day)));
  // mobility.transit_taps (limit or full batch)
  const taps = tapsOf(day);
  const tapRows = taps.map(
    (t) => `(${day}, ${sqlStr(t.card)}, ${sqlStr(t.bus)}, ${t.node}, ${Math.round(t.time)}, ${sqlStr(t.kind)})`,
  );
  statements.push(
    ...batchInsert(
      'mobility.transit_taps',
      ['day_idx', 'card_id', 'bus_id', 'node_id', 'tap_time', 'kind'],
      tapRows,
      '',
      500,
    ),
  );

  // mobility.ride_orders
  const taxiTrips = tripsOf(day).filter((t) => t.kind === 'taxi');
  const orderRows = taxiTrips.map(
    (o) =>
      `(${sqlStr(o.id)}, ${day}, ${sqlStr(o.person)}, ${sqlStr(o.vehicle)}, ${Math.round(o.request)}, ${Math.round(o.pickup)}, ${Math.round(o.arrive)}, ${o.from.x}, ${o.from.y}, ${o.to.x}, ${o.to.y})`,
  );
  statements.push(
    ...batchInsert(
      'mobility.ride_orders',
      ['id', 'day_idx', 'passenger_id', 'vehicle_id', 'request_time', 'pickup_time', 'arrive_time', 'from_x', 'from_y', 'to_x', 'to_y'],
      orderRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );

  // commerce.member_purchases
  const purchases = purchasesOf(day);
  const purchaseRows = purchases.map((p) => {
    const shop = shops.find((s) => s.id === p.shop)!;
    return `(${day}, ${sqlStr(p.member)}, ${p.shop}, ${shop.buildingId}, ${Math.round(p.time)}, ${Math.round(p.amount)})`;
  });
  statements.push(
    ...batchInsert(
      'commerce.member_purchases',
      ['day_idx', 'member_id', 'shop_id', 'building_id', 'purchase_time', 'amount'],
      purchaseRows,
      '',
      500,
    ),
  );

  void shiftsOf;
  return statements;
}

/**
 * Idempotent v1.1 seed SQL for `hydro_ext.flood_sensors` and `hydro_ext.flood_readings`.
 */
export function buildV11FloodSensorSeedSql(): string[] {
  const statements: string[] = [];
  const samplePeakTime = at(1, 17, 0);

  const sensorRows = V11_FLOOD_SENSORS.map((s) => {
    const depth = syntheticFloodDepthAt(s.roadId, samplePeakTime, s.peakBonusCm);
    const status = depth >= s.alertThresholdCm ? 'alert' : 'online';
    return `(${sqlStr(s.id)}, ${sqlStr(s.nameZh)}, ${sqlStr(s.nameEn)}, ${s.roadId}, ${s.buildingId}, ${sqlStr(s.linkedPumpId)}, ${s.x}, ${s.y}, ${s.alertThresholdCm}, ${depth}, ${sqlStr(status)}, ${samplePeakTime})`;
  });
  statements.push(
    ...batchInsert(
      'hydro_ext.flood_sensors',
      ['id', 'name_zh', 'name_en', 'road_id', 'building_id', 'linked_pump_id', 'x', 'y', 'alert_threshold_cm', 'latest_depth_cm', 'status', 'updated_sim_time'],
      sensorRows,
      'ON CONFLICT (id) DO NOTHING',
    ),
  );

  const readingRows: string[] = [];
  for (let d = 0; d < DAY_COUNT; d += 1) {
    for (let sec = 0; sec < DAY_END; sec += 1800) {
      const simTime = d * DAY + sec;
      for (const s of V11_FLOOD_SENSORS) {
        const depth = syntheticFloodDepthAt(s.roadId, simTime, s.peakBonusCm);
        readingRows.push(`(${sqlStr(s.id)}, ${simTime}, ${depth})`);
      }
    }
  }
  statements.push(
    ...batchInsert(
      'hydro_ext.flood_readings',
      ['sensor_id', 'sim_time', 'depth_cm'],
      readingRows,
      'ON CONFLICT (sensor_id, sim_time) DO NOTHING',
      500,
    ),
  );

  return statements;
}
