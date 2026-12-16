import { sourceById, type SourceId } from './sources';
import type { CityEngine } from '../../engine/cityEngine';
import { currentLang, tr } from '../../i18n/runtime';

const formats = {
  GeoJSON: ['GeoJSON File', 'application/geo+json'],
  SQL: ['PostgreSQL', 'application/sql'],
  TSDB: ['TimescaleDB', 'application/sql+tsdb'],
  MQTT: ['MQTT Stream', 'application/json'],
  REST: ['REST API', 'application/json'],
  Event: ['Event Bus JSON', 'application/cloudevents+json'],
  Docs: ['Markdown / Citizen Text', 'text/markdown'],
};
type Connector = SourceId | 'hydro_ext';
export const offlineNote = () =>
  tr(
    '浏览器用 PGlite 在本地模拟异构连接器，离线运行，无需外部服务器。',
    'PGlite adapts these connectors locally in your browser. Works offline without external servers.',
  );
function descriptor(id: Connector, stage: number, badge: keyof typeof formats, classes: string, sql: string) {
  const source = sourceById.get(id === 'hydro_ext' ? 'iot' : id)!;
  const [modality, mime] = formats[badge];
  const relations =
    id === 'hydro_ext'
      ? ['hydro_ext.flood_sensors', 'hydro_ext.flood_readings']
      : source.tables.map((t) => source.catalog + '.' + t);
  if (id === 'community') relations.push('semantic.entities');
  if (id === 'traffic') relations.push('ops.entity_observations_ts');
  return {
    id,
    stage,
    badge,
    classes: classes.split(' '),
    modality,
    mime,
    relations,
    toggle: source.id,
    minVersion: id === 'hydro_ext' ? 'v1.1' : 'v1.0',
    get name() {
      return id === 'hydro_ext'
        ? tr('防汛水位', 'Flood telemetry')
        : id === 'community'
          ? tr('社区文档与工单', 'SOPs & tickets')
          : source.name;
    },
    async readSample(engine: CityEngine, simTime: number, entityKey?: string) {
      if (id === 'hydro_ext' && engine.getActiveVersion() !== 'v1.1')
        return tr('需演进至 v1.1', 'Requires v1.1');
      const pg = engine.getPgRuntime();
      const { ensureDayHydrated } = await import('../../engine/cityQueriesPg');
      await ensureDayHydrated(pg, Math.floor(simTime / 86400));
      const lang = currentLang();
      const params =
        id === 'community' || id === 'gis'
          ? [entityKey ?? '']
          : sql.includes('$2')
            ? [Math.floor(simTime), entityKey ?? '']
            : sql.includes('$1')
              ? [Math.floor(simTime)]
              : [];
      const { rows } = await pg.query<Record<string, unknown>>(sql, params);
      if (!rows.length) return tr('此时刻尚无记录', 'No records yet at this time');
      const row = rows[0];
      let data: unknown = row;
      if (id === 'gis') {
        const { x, y, ...properties } = row;
        data = {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [x, y] },
          properties,
          projection: tr(
            '城市局部平面坐标（米），非经纬度',
            'City-local Cartesian metres, not longitude/latitude',
          ),
        };
      } else if (badge === 'MQTT')
        data = {
          topic: 'city/' + (id === 'iot' ? 'env/' + row.device_id : 'flood/' + row.sensor_id),
          payload: row,
        };
      else if (id === 'ops')
        data = {
          specversion: '1.0',
          source: '/city/ops',
          type: 'city.observation',
          id: [row.entity_id, row.metric, row.sim_time].join('/'),
          data: row,
        };
      else if (id === 'community')
        return rows
          .map((r) => [r['title_' + lang] + ' · v' + r.evidence_ref, r['description_' + lang]].join('\n'))
          .join('\n\n');
      else if (badge === 'SQL' || badge === 'TSDB') data = rows;
      return JSON.stringify(data, null, 2);
    },
  };
}
export const sourceCatalog = {
  gis: descriptor(
    'gis',
    1,
    'GeoJSON',
    ':Building :Road :Intersection :Park :Lake :Tree',
    "SELECT id, floors, x, y FROM gis.buildings ORDER BY ('building:'||id=$1) DESC,(id=10) DESC,id LIMIT 1",
  ),
  hr: descriptor(
    'hr',
    2,
    'SQL',
    ':Company :Person',
    'SELECT id,slug,building_id FROM hr.companies ORDER BY id LIMIT 2',
  ),
  commerce: descriptor(
    'commerce',
    2,
    'SQL',
    ':Shop',
    'SELECT id,slug,building_id,sensor_id FROM commerce.shops ORDER BY id LIMIT 2',
  ),
  traffic: descriptor(
    'traffic',
    2,
    'TSDB',
    ':SignalPhase',
    "SELECT o.sim_time,o.entity_id,o.value AS speed_kmh,p.intersection_id,p.ns_green_sec FROM ops.entity_observations_ts o CROSS JOIN traffic.signal_phases p WHERE p.intersection_id=7 AND o.entity_id='edge:14' AND o.metric='avg_speed_kmh' AND sim_time<=$1 ORDER BY sim_time DESC LIMIT 2",
  ),
  iot: descriptor(
    'iot',
    3,
    'MQTT',
    ':EnvSensor :FootfallSensor',
    "SELECT * FROM iot.env_readings WHERE sim_time<=$1 AND device_id=CASE WHEN $2 LIKE 'sensor:E%' THEN split_part($2,':',2) ELSE 'E05' END ORDER BY sim_time DESC LIMIT 1",
  ),
  weather: descriptor(
    'weather',
    3,
    'REST',
    ':WeatherStation',
    'SELECT * FROM weather.observations WHERE sim_time<=$1 ORDER BY sim_time DESC LIMIT 1',
  ),
  mobility: descriptor(
    'mobility',
    3,
    'REST',
    ':Vehicle :Trip',
    'SELECT vehicle_id,start_time,end_time FROM mobility.trips WHERE start_time<=$1 ORDER BY start_time DESC,id LIMIT 1',
  ),
  community: descriptor(
    'community',
    4,
    'Docs',
    ':Document',
    "SELECT * FROM semantic.entities WHERE class_name=':Document' ORDER BY (entity_key=$1) DESC,entity_key",
  ),
  ops: descriptor(
    'ops',
    4,
    'Event',
    ':TimeWindow :IncidentEvent :RootCauseEvent :ActionType :ActionExecution',
    "SELECT * FROM ops.entity_observations_ts WHERE sim_time<=$1 AND entity_id='edge:14' ORDER BY sim_time DESC,metric LIMIT 1",
  ),
  hydro_ext: descriptor(
    'hydro_ext',
    5,
    'MQTT',
    ':FloodSensor :FloodReading',
    "SELECT * FROM hydro_ext.flood_readings WHERE sensor_id='FS-01' AND sim_time<=$1 ORDER BY sim_time DESC LIMIT 1",
  ),
};
export type SourceDescriptor = typeof sourceCatalog.gis;
