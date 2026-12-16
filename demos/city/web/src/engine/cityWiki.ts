import { ER, TIDAL, RED, readPacks, resolvePacks } from './cityEvolutionPacks';
import { capacitySql, hotspotQuery } from './evolutionData';
import {readGraphWiki,graphTurtle,semanticKey} from './graphWiki';
/**
 * LLM Wiki style "Entity Dossier" generator for `demos/city`.
 *
 * Synthesizes a live Wiki page per `(entityKey, simTime, activeSources, activeVersion)`
 * combining:
 * 1. YAML Frontmatter from the active semantic bundle (`v1.0` / `v1.1`);
 * 2. Live parameterized PGlite data block + indexed time-series sparkline;
 * 3. Bidirectional `[[WikiLinks]]` (forward relations + reverse index);
 * 4. Compounding Operational Notes & PROV-O Audit Trail (`ops.entity_notes` + `audit.prov_operations`).
 */
import { currentLang } from '../i18n/runtime';
import type { UrbanSelection } from '../lib/city/urban';
import { searchUrban, urbanWiki, urbanLinks } from './urbanWiki';
import type { PgRuntime } from 'vkg-browser-runtime/pgRuntime';
import { formatOperationalStatus } from '../i18n/domain';
import { city } from '../lib/geo/city';
import { termIn } from '../lib/geo/names';
import { appendWikiRecords, link, vehicleLink, type WikiLedger } from './wikiRecords';
import { shopByBuilding } from '../lib/city/commerce';
import { edgeById, nodeById, roads } from '../lib/city/roads';
import { ENV_SENSORS, STATION, readingAt, sensorById } from '../lib/city/sensors';
import { dayOf } from '../lib/city/time';
import { vehicleByDriver, vehicleById, vehicleByOwner } from '../lib/city/vehicles';
import { statesAt, vehicleAt } from '../lib/city/traffic';
import { observationAt } from '../lib/city/weather';
import type { SourceId } from '../lib/city/sources';
import {
  ensureDayHydrated,
  queryEntityTimeSeries,
  type EntityTimeSeriesResult,
} from './cityQueriesPg';
import {
  CITY_SEMANTIC_BUNDLES,
  type CityToolId,
  type SemanticVersionId,
} from './semanticBundles';

export type WikiSelection =
  | {type:'time'|'event'|'doc'|'action-type'|'action';id:string}
  | UrbanSelection
  | { type: 'company'; id: string }
  | { type: 'merchant'; id: string }
  | { type: 'building'; id: number }
  | { type: 'node'; id: number }
  | { type: 'edge'; id: number }
  | { type: 'vehicle'; id: string }
  | { type: 'sensor'; id: string }
  | { type: 'person'; id: string }
  | { type: 'pump'; id: string }
  | { type: 'emergency'; id: string }
  | { type: 'flood_sensor'; id: string };

export interface WikiLinkItem {
  targetKey: string;
  labelZh: string;
  labelEn: string;
  relationZh: string;
  relationEn: string;
}

export interface WikiFactRow {
  capacity?: { available: number; beds: number; eta_minutes: number; observed_at: number };
  labelLink?: WikiLinkItem;
  links?: WikiLinkItem[];
  source: SourceId | 'ops' | 'hydro_ext';
  connected: boolean;
  labelZh: string;
  labelEn: string;
  valueZh: string;
  valueEn: string;
}

export interface WikiNoteEntry {
  noteId: string;
  authorType: string;
  authorLabel: string;
  simTime: number;
  semanticVersion: string;
  auditId: string | null;
  status: string;
  titleZh: string;
  titleEn: string;
  bodyZh: string;
  bodyEn: string;
  deltaSummaryZh: string;
  deltaSummaryEn: string;
  createdAt: string;
  entryHash: string | null;
  prevHash: string | null;
  executedSql: string | null;
}

export interface WikiQuickActionRef {
  toolId: CityToolId;
  defaultArgs: Record<string, unknown>;
}

export interface EntityWikiDossier {
  entityKey: string;
  selection: WikiSelection;
  kindZh: string;
  kindEn: string;
  titleZh: string;
  titleEn: string;
  className: string;
  iri: string;
  semanticVersion: SemanticVersionId;
  yamlFrontmatter: string;
  facts: WikiFactRow[];
  ledgers: WikiLedger[];
  detail: boolean;
  timeSeries: EntityTimeSeriesResult;
  secondarySeries?: EntityTimeSeriesResult;
  outgoingLinks: WikiLinkItem[];
  backlinks: WikiLinkItem[];
  notes: WikiNoteEntry[];
  quickTools: WikiQuickActionRef[];
  gatedOut?: boolean;
  turtle?: string;
  caseId?: import('./rcaCases').CaseId;
  documentText?: { zh: string; en: string };
}

export interface WikiSearchItem {
  entityKey: string;
  titleZh: string;
  titleEn: string;
  className: string;
  minVersion: SemanticVersionId;
}

export function selectionToEntityKey(sel: WikiSelection): string {
  return `${sel.type}:${sel.id}`;
}

export function parseEntityKey(entityKey: string): WikiSelection {
  const idx = entityKey.indexOf(':');
  if (idx < 0) {
    throw new Error(`Invalid entityKey "${entityKey}"`);
  }
  const type = entityKey.slice(0, idx) as WikiSelection['type'];
  const rawId = entityKey.slice(idx + 1);
  if (type === 'building' || type === 'node' || type === 'edge' || type === 'tree' || type === 'shrub' || type === 'lamp' || type === 'station' || type === 'stop') {
    const id = Number(rawId);
    if (!Number.isInteger(id)) throw new Error(`Invalid numeric ID in "${entityKey}"`);
    return { type, id };
  }
  return { type, id: rawId } as WikiSelection;
}

function buildYamlFrontmatter(
  entityKey: string,
  iri: string,
  className: string,
  version: SemanticVersionId,
): string {
  const bundle = CITY_SEMANTIC_BUNDLES[version];
  const entry = bundle.classCatalog[className] ?? bundle.classCatalog[':Building'];
  const superList = entry.superClasses.map((s) => `  - ${s}`).join('\n');
  const zh = currentLang() === 'zh';
  const rulesList = (zh ? entry.guardrailRulesZh : entry.guardrailRulesEn).map((g) => `  - "${g.replace(/"/g, '\\"')}"`).join('\n');
  return [
    '---',
    `entityKey: "${entityKey}"`,
    `iri: "${iri}"`,
    `class: "${entry.iri}"`,
    `label: "${zh ? entry.labelZh : entry.labelEn}"`,
    'superClasses:',
    superList,
    `sourceMapping: "${entry.sourceSchema} (${entry.sourceTables.join(', ')})"`,
    `r2rmlTemplate: "${entry.r2rmlTemplate}"`,
    'guardrails:',
    rulesList,
    `semanticVersion: "${version}"`,
    '---',
  ].join('\n');
}

function uniqueLinks(items: WikiLinkItem[]): WikiLinkItem[] {
  const seen = new Set<string>();
  const out: WikiLinkItem[] = [];
  for (const item of items) {
    const k = item.targetKey;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

export async function generateEntityWiki(
  pg: PgRuntime,
  entityKey: string,
  options: {
    simTime: number;
    sources: ReadonlySet<SourceId>;
    activeVersion: SemanticVersionId;
    detail: boolean;
    previousKey?: string;
  },
): Promise<EntityWikiDossier> {
  const { simTime, sources, activeVersion, detail } = options;
  const sel = parseEntityKey(entityKey);
  await ensureDayHydrated(pg, dayOf(simTime));

  const timeSeries = await queryEntityTimeSeries(pg, entityKey, simTime, activeVersion);

  const notesRes = await pg.query<{
    note_id: string;
    author_type: string;
    author_label: string;
    sim_time: number;
    semantic_version: string;
    audit_id: string | null;
    status: string;
    title_zh: string;
    title_en: string;
    body_zh: string;
    body_en: string;
    delta_summary_zh: string;
    delta_summary_en: string;
    created_at: string;
    entry_hash: string | null;
    prev_hash: string | null;
    executed_sql: string | null;
  }>(
    `SELECT n.*, p.entry_hash, p.prev_hash, p.executed_sql
     FROM ops.entity_notes n
     LEFT JOIN audit.prov_operations p ON p.op_id = n.audit_id
     WHERE n.entity_key = $1
     ORDER BY n.created_at DESC, n.note_id DESC
     LIMIT 25`,
    [entityKey],
  );

  const notes: WikiNoteEntry[] = notesRes.rows.map((r) => ({
    noteId: r.note_id,
    authorType: r.author_type,
    authorLabel: r.author_label,
    simTime: Number(r.sim_time),
    semanticVersion: r.semantic_version,
    auditId: r.audit_id,
    status: r.status,
    titleZh: r.title_zh,
    titleEn: r.title_en,
    bodyZh: r.body_zh,
    bodyEn: r.body_en,
    deltaSummaryZh: r.delta_summary_zh,
    deltaSummaryEn: r.delta_summary_en,
    createdAt: r.created_at,
    entryHash: r.entry_hash,
    prevHash: r.prev_hash,
    executedSql: r.executed_sql,
  }));

  const facts: WikiFactRow[] = [];
  const outgoingLinks: WikiLinkItem[] = [];
  const backlinks: WikiLinkItem[] = [];
  const quickTools: WikiQuickActionRef[] = [];

  let kindZh = '城市实体';
  let kindEn = 'Urban Entity';
  let titleZh = entityKey;
  let titleEn = entityKey;
  let className = ':Building';
  let iri = `https://vkg.city/entity/${entityKey.replace(':', '/')}`;
  let gatedOut = false;

  let secondarySeries: EntityTimeSeriesResult | undefined;
  const ledgers: WikiLedger[] = [];
  const graph=await readGraphWiki(pg,entityKey,sources);
  const profile = graph.entity ? undefined : await appendWikiRecords(pg, sel, simTime, sources, detail, facts, ledgers);
  if(graph.entity){
    const e=graph.entity;
    titleZh=e.title_zh;titleEn=e.title_en;className=e.class_name;
    const catalog=CITY_SEMANTIC_BUNDLES[activeVersion].classCatalog[className];
    kindZh=catalog.labelZh;kindEn=catalog.labelEn;
    facts.push(...graph.facts);
  }else if (profile) {
    ({ titleZh, titleEn, className } = profile);
    const entry = CITY_SEMANTIC_BUNDLES[activeVersion].classCatalog[className];
    kindZh = entry.labelZh;
    kindEn = entry.labelEn;
    if (sel.type === 'person' && detail) {
      const vehicle = vehicleByOwner.get(sel.id) ?? vehicleByDriver.get(sel.id);
      if (vehicle) facts.push({ source: 'traffic', connected: sources.has('traffic'), labelZh: '关联车辆',
        labelEn: 'Vehicle', valueZh: '', valueEn: '', links: [vehicleLink(vehicle.id)] });
    }
  } else if (sel.type === 'building') {
    const bRes = await pg.query<{
      id: number;
      name_zh: string;
      name_en: string;
      kind: string;
      floors: number;
      is_critical: boolean;
      min_ambulance_routes: number;
    }>('SELECT * FROM gis.buildings WHERE id = $1', [sel.id]);
    const bRow = bRes.rows[0];
    const bMem = city.buildings.find((b) => b.id === sel.id);
    titleZh = bRow ? bRow.name_zh : `建筑 #${sel.id}`;
    titleEn = bRow ? bRow.name_en : `Building #${sel.id}`;
    const isHospital = bRow?.kind === '医院' || sel.id === 10;
    const shop = shopByBuilding.get(sel.id);


    className = isHospital
      ? ':Hospital'
      : shop
        ? shop.category === '咖啡'
          ? ':Cafe'
          : ':Shop'
        : ':Building';
    kindZh = isHospital ? '医院 · 生命线设施' : bRow?.kind ?? '建筑';
    kindEn = isHospital ? 'Hospital · Lifeline Facility' : termIn(bRow?.kind ?? '建筑', 'en');

    facts.push({
      source: 'gis',
      connected: sources.has('gis'),
      labelZh: '建筑结构',
      labelEn: 'Structure',
      valueZh: `${bRow?.kind ?? '建筑'} · ${bRow?.floors ?? bMem?.floors ?? 1} 层`,
      valueEn: `${termIn(bRow?.kind ?? '建筑', 'en')} · ${bRow?.floors ?? bMem?.floors ?? 1} floors`,
    });

    if (bRow?.kind === '博物馆' && sources.has('gis')) {
      // Distances are measured from the museum footprint to surveyed plantings.
      const { rows } = await pg.query<{ key: string; zh: string; en: string; meters: number }>(
        `
        SELECT u.key,u.zh,u.en, round(sqrt(greatest(b.x-p.x,0,p.x-b.x-b.w)^2+
          greatest(b.y-p.y,0,p.y-b.y-b.h)^2))::int AS meters
        FROM gis.buildings b CROSS JOIN gis.plantings p JOIN gis.urban_index u ON u.key=p.kind||':'||p.id
        WHERE b.id=$1 AND p.kind='tree' ORDER BY meters,u.key LIMIT 3`,
        [sel.id],
      );
      if (rows.length)
        facts.push({
          source: 'gis',
          connected: true,
          labelZh: '最近的树木',
          labelEn: 'Nearest trees',
          valueZh: '',
          valueEn: '',
          links: rows.map((p) =>
            link(p.key, p.zh + ' · ' + p.meters + ' m', p.en + ' · ' + p.meters + ' m', '邻近', 'Nearby'),
          ),
        });
    }

    if (isHospital) {
      if (sel.id === 10 && (await readPacks(pg)).includes(ER)) {
        const {
          rows: [r],
        } = await pg.query<{ available: number; beds: number; eta_minutes: number; observed_at: number }>(
          capacitySql,
          [Math.floor(simTime)],
        );
        if (r)
          facts.unshift({
            capacity: r,
            source: 'ops',
            connected: true,
            labelZh: '急诊承载与余床',
            labelEn: 'Emergency capacity',
            valueZh: `急诊余床 ${r.available} / ${r.beds} 张 · 到院 ${r.eta_minutes} 分钟 · 本地模拟 REST 接口`,
            valueEn: `${r.available} of ${r.beds} beds free · ETA ${r.eta_minutes} min · Simulated local REST feed`,
          });
      }
      const lifeRes = await pg.query<{ id: number; name_zh: string; name_en: string; status: string }>(
        'SELECT id, name_zh, name_en, status FROM gis.roads WHERE is_hospital_lifeline = TRUE ORDER BY id',
      );
      const openCount = lifeRes.rows.filter((r) => r.status === 'open').length;
      facts.push({
        source: 'ops',
        connected: true,
        links: lifeRes.rows.map(r => link('edge:' + r.id, r.name_zh, r.name_en, '急救通道', 'ER route')),
        labelZh: '急救生命线通道',
        labelEn: 'Ambulance Lifelines',
        valueZh: `开放 ${openCount} / ${lifeRes.rows.length} 条（SHACL 要求 >= 1）`,
        valueEn: `${openCount} / ${lifeRes.rows.length} open (SHACL requires >= 1)`,
      });

      const ambRes = await pg.query<{ id: string; plate_zh: string; plate_en: string; status: string; eta_minutes: number }>(
        'SELECT id, plate_zh, plate_en, status, eta_minutes FROM ops.emergency_vehicles WHERE home_building_id = $1',
        [sel.id],
      );
      for (const amb of ambRes.rows) {
        facts.push({
          source: 'ops',
          connected: true,
          labelZh: '急救车', labelEn: 'Ambulance',
          labelLink: link('emergency:' + amb.id, amb.id, amb.id, '驻防', 'Stationed here'),
          valueZh: `${amb.plate_zh} · 状态 ${formatOperationalStatus(amb.status, 'zh')} · ETA ${amb.eta_minutes} min`,
          valueEn: `${amb.plate_en} · status ${formatOperationalStatus(amb.status, 'en')} · ETA ${amb.eta_minutes} min`,
        });
        backlinks.push({
          targetKey: `emergency:${amb.id}`,
          labelZh: `急救车 ${amb.id}（${amb.plate_zh}）`,
          labelEn: `Ambulance ${amb.id}`,
          relationZh: '驻防于本院',
          relationEn: 'stationedAt',
        });
      }

      outgoingLinks.push(
        {
          targetKey: 'edge:14',
          labelZh: '梧桐路（文华街—人民路）',
          labelEn: 'Parasol Road (Culture–People)',
          relationZh: '唯一急救生命线',
          relationEn: 'lifelineCorridor',
        },
        {
          targetKey: 'node:7',
          labelZh: '梧桐路 × 人民路路口',
          labelEn: 'Parasol Rd × People Rd',
          relationZh: '南侧咽喉信控路口',
          relationEn: 'feederIntersection',
        },
        {
          targetKey: 'pump:PUMP-01',
          labelZh: '医院西涵洞排涝泵站 (PUMP-01)',
          labelEn: 'Hospital West Culvert Pump (PUMP-01)',
          relationZh: '防涝保护设施',
          relationEn: 'protectedByPump',
        },
      );

      if (activeVersion === 'v1.1') {
        backlinks.push({
          targetKey: 'flood_sensor:FS-01',
          labelZh: 'FS-01 医院西涵洞水位计 (v1.1)',
          labelEn: 'FS-01 Hospital Culvert Sensor (v1.1)',
          relationZh: '守望医院积水',
          relationEn: 'monitorsFloodFor',
        });
      }

      quickTools.push(
        { toolId: 'computeCongestionCascade', defaultArgs: { intersectionId: 7, simTime } },
        { toolId: 'adjust_signal_timing', defaultArgs: { intersectionId: 7, greenNsSec: 36, greenEwSec: 24, pedestrianClearanceSec: 10 } },
        { toolId: 'close_road_corridor', defaultArgs: { roadId: 14, reason: 'Unplanned construction closure test' } },
      );
    }

    for (const s of ENV_SENSORS.filter((item) => item.buildingId === sel.id)) {
      const reading = readingAt(s, simTime);
      facts.push({
        source: 'iot',
        connected: sources.has('iot'),
        labelZh: '传感器', labelEn: 'Sensor',
        labelLink: link('sensor:' + s.id, s.id, s.id, '楼顶', 'Rooftop'),
        valueZh: reading ? `${reading.temperature.toFixed(1)}°C · 湿度 ${reading.humidity}%` : '离线',
        valueEn: reading ? `${reading.temperature.toFixed(1)}°C · RH ${reading.humidity}%` : 'Offline',
      });
      backlinks.push({
        targetKey: `sensor:${s.id}`,
        labelZh: `传感器 ${s.id}（屋顶）`,
        labelEn: `Rooftop Sensor ${s.id}`,
        relationZh: '部署于本楼',
        relationEn: 'mountedOn',
      });
    }

  } else if (sel.type === 'node') {
    const nRes = await pg.query<{
      id: number;
      name_zh: string;
      name_en: string;
      x: number;
      y: number;
      is_gate: boolean;
      green_ns_sec: number;
      green_ew_sec: number;
      pedestrian_clearance_sec: number;
      signal_mode: string;
    }>('SELECT * FROM gis.intersections WHERE id = $1', [sel.id]);
    const row = nRes.rows[0];
    const node = nodeById.get(sel.id);
    className = ':Intersection';
    kindZh = row?.is_gate ? '街区出入口' : '信控路口';
    kindEn = row?.is_gate ? 'District Gate' : 'Signalized Intersection';
    titleZh = row?.name_zh ?? node?.name ?? `路口 #${sel.id}`;
    titleEn = row?.name_en ?? (node ? termIn(node.name, 'en') : `Intersection #${sel.id}`);

    const states = statesAt(simTime);
    const waiting = [...states.entries()].filter(([, s]) => s.waiting && s.node === sel.id);
    const queue = timeSeries.metric === 'queue_vehicles' ? timeSeries.currentValue : null;
    facts.push({
      source: 'gis',
      connected: sources.has('gis'),
      labelZh: '位置坐标',
      labelEn: 'Coordinates',
      valueZh: `(${row?.x ?? node?.x ?? 0}, ${row?.y ?? node?.y ?? 0})`,
      valueEn: `(${row?.x ?? node?.x ?? 0}, ${row?.y ?? node?.y ?? 0})`,
    });
    facts.push({
      source: 'traffic',
      connected: sources.has('traffic'),
      links: waiting.map(([id]) => vehicleLink(id)),
      labelZh: '信号配时与排队',
      labelEn: 'Signal & Queue',
      valueZh: row?.is_gate
        ? '无信号灯出入口'
        : `NS ${row?.green_ns_sec ?? 25}s / EW ${row?.green_ew_sec ?? 25}s（${formatOperationalStatus(row?.signal_mode ?? 'normal', 'zh')}）· ${queue === null ? '等灯' : '平均排队'} ${queue ?? waiting.length} 辆`,
      valueEn: row?.is_gate
        ? 'Unsignalized gate'
        : `NS ${row?.green_ns_sec ?? 25}s / EW ${row?.green_ew_sec ?? 25}s (${formatOperationalStatus(row?.signal_mode ?? 'normal', 'en')}) · ${queue ?? waiting.length} ${queue === null ? 'queued' : 'queued on average'}`,
    });

    for (const { edge } of roads.adjacency.get(sel.id) ?? []) {
      outgoingLinks.push({
        targetKey: `edge:${edge.id}`,
        labelZh: edge.name,
        labelEn: termIn(edge.name, 'en'),
        relationZh: '连接路段',
        relationEn: 'connectsRoad',
      });
    }
    if (sel.id === 7) {
      backlinks.push({
        targetKey: 'building:10',
        labelZh: '市立医院',
        labelEn: 'City Hospital',
        relationZh: '服务医院门前交通',
        relationEn: 'servesHospital',
      });
    }
    if (!row?.is_gate) {
      quickTools.push(
        { toolId: 'computeCongestionCascade', defaultArgs: { intersectionId: sel.id, simTime } },
        { toolId: 'adjust_signal_timing', defaultArgs: { intersectionId: sel.id, greenNsSec: 36, greenEwSec: 24, pedestrianClearanceSec: 10 } },
      );
    }
  } else if (sel.type === 'edge') {
    const rRes = await pg.query<{
      id: number;
      name_zh: string;
      name_en: string;
      node_a: number;
      node_b: number;
      length_m: number;
      status: string;
      is_hospital_lifeline: boolean;
      emergency_priority: boolean;
      flood_depth_cm: number;
      capacity_factor: number;
    }>('SELECT * FROM gis.roads WHERE id = $1', [sel.id]);
    const row = rRes.rows[0];
    const edge = edgeById.get(sel.id);
    className = ':RoadSegment';
    kindZh = row?.is_hospital_lifeline ? '路段 · 医院生命线' : '城市路段';
    kindEn = row?.is_hospital_lifeline ? 'Road · Hospital Lifeline' : 'Road Segment';
    titleZh = row?.name_zh ?? edge?.name ?? `路段 #${sel.id}`;
    titleEn = row?.name_en ?? (edge ? termIn(edge.name, 'en') : `Road #${sel.id}`);

    const states = statesAt(simTime);
    const onRoad = [...states.entries()].filter(([, s]) => s.edge === sel.id);
    facts.push({
      source: 'gis',
      connected: sources.has('gis'),
      labelZh: '道路状态与几何',
      labelEn: 'Road Status & Length',
      valueZh: `长 ${Math.round(row?.length_m ?? edge?.length ?? 160)}m · 状态 ${formatOperationalStatus(row?.status ?? 'open', 'zh')}${row?.emergency_priority ? ' · 急救绿波优先' : ''}`,
      valueEn: `${Math.round(row?.length_m ?? edge?.length ?? 160)}m · status ${formatOperationalStatus(row?.status ?? 'open', 'en')}${row?.emergency_priority ? ' · Green-Wave' : ''}`,
    });
    facts.push({
      source: 'traffic',
      connected: sources.has('traffic'),
      links: onRoad.map(([id]) => vehicleLink(id)),
      labelZh: '实时交通与积水',
      labelEn: 'Live Traffic & Flood',
      valueZh: `在途 ${onRoad.length} 辆 · 通行系数 ${Number(row?.capacity_factor ?? 1).toFixed(2)} · 积水 ${Number(row?.flood_depth_cm ?? 0).toFixed(1)} cm`,
      valueEn: `${onRoad.length} vehicles · capacity ${Number(row?.capacity_factor ?? 1).toFixed(2)} · flood ${Number(row?.flood_depth_cm ?? 0).toFixed(1)} cm`,
    });

    if (row) {
      const aNode = nodeById.get(row.node_a);
      const bNode = nodeById.get(row.node_b);
      if (aNode) {
        outgoingLinks.push({
          targetKey: `node:${aNode.id}`,
          labelZh: aNode.name,
          labelEn: termIn(aNode.name, 'en'),
          relationZh: '起点路口',
          relationEn: 'fromIntersection',
        });
      }
      if (bNode) {
        outgoingLinks.push({
          targetKey: `node:${bNode.id}`,
          labelZh: bNode.name,
          labelEn: termIn(bNode.name, 'en'),
          relationZh: '终点路口',
          relationEn: 'toIntersection',
        });
      }
    }
    const units = await pg.query<{id: string}>('SELECT id FROM ops.emergency_vehicles WHERE assigned_road_id = $1', [sel.id]);
    for (const u of units.rows) backlinks.push(link('emergency:' + u.id, u.id, u.id, '出动路线', 'Assigned vehicle'));
    const pumps = await pg.query<{id: string}>('SELECT id FROM ops.drainage_pumps WHERE target_road_id = $1', [sel.id]);
    for (const pump of pumps.rows) backlinks.push(link('pump:' + pump.id, pump.id, pump.id, '排涝', 'Drained by'));
    if (sel.id === 14) {
      outgoingLinks.push({
        targetKey: 'building:10',
        labelZh: '市立医院',
        labelEn: 'City Hospital',
        relationZh: '唯一急救通道',
        relationEn: 'lifelineFor',
      });
      backlinks.push({
        targetKey: 'pump:PUMP-01',
        labelZh: '医院西涵洞排涝泵站 (PUMP-01)',
        labelEn: 'Hospital West Culvert Pump',
        relationZh: '排涝保护',
        relationEn: 'drainedBy',
      });
      if (activeVersion === 'v1.1') {
        backlinks.push({
          targetKey: 'flood_sensor:FS-01',
          labelZh: 'FS-01 医院西涵洞水位计',
          labelEn: 'FS-01 Hospital Culvert Sensor',
          relationZh: '实时积水监测',
          relationEn: 'monitoredBy',
        });
      }
      quickTools.push({
        toolId: 'close_road_corridor',
        defaultArgs: { roadId: 14, reason: 'Guardrail test: block hospital access' },
      });
    }
    quickTools.push({
      toolId: 'predictBypassETA',
      defaultArgs: { roadIds: [sel.id, sel.id === 14 ? 2 : 14], simTime },
    });
  } else if (sel.type === 'emergency') {
    const evRes = await pg.query<{
      id: string;
      callsign: string;
      plate_zh: string;
      plate_en: string;
      home_building_id: number;
      assigned_road_id: number;
      status: string;
      eta_minutes: number;
      corridor_roads_json: string;
    }>('SELECT * FROM ops.emergency_vehicles WHERE id = $1', [sel.id]);
    const row = evRes.rows[0];
    className = ':EmergencyVehicle';
    kindZh = '应急急救车辆';
    kindEn = 'Emergency Ambulance';
    titleZh = row ? `${row.callsign} (${row.plate_zh})` : sel.id;
    titleEn = row ? `${row.id} (${row.plate_en})` : sel.id;

    if (row) {
      facts.push({
        source: 'ops',
        connected: true,
        labelZh: '调度与到达估计',
        labelEn: 'Dispatch & ETA',
        valueZh: `状态 ${formatOperationalStatus(row.status, 'zh')} · 预计 ETA ${Number(row.eta_minutes).toFixed(1)} min`,
        valueEn: `status ${formatOperationalStatus(row.status, 'en')} · ETA ${Number(row.eta_minutes).toFixed(1)} min`,
      });
      const assignedEdgeName = edgeById.get(row.assigned_road_id)?.name;
      outgoingLinks.push(
        {
          targetKey: `building:${row.home_building_id}`,
          labelZh: '市立医院',
          labelEn: 'City Hospital',
          relationZh: '归属医院',
          relationEn: 'stationedAt',
        },
        {
          targetKey: `edge:${row.assigned_road_id}`,
          labelZh: assignedEdgeName ?? `路段 #${row.assigned_road_id}`,
          labelEn: assignedEdgeName ? termIn(assignedEdgeName, 'en') : `Road #${row.assigned_road_id}`,
          relationZh: '主出动走廊',
          relationEn: 'assignedCorridor',
        },
      );
      quickTools.push(
        { toolId: 'predictBypassETA', defaultArgs: { roadIds: [14, 2], simTime } },
        { toolId: 'activate_emergency_corridor', defaultArgs: { vehicleId: row.id, roadIds: [14, 2] } },
      );
    }
  } else if (sel.type === 'pump') {
    const pRes = await pg.query<{
      id: string;
      name_zh: string;
      name_en: string;
      target_road_id: number;
      status: string;
      power_pct: number;
      max_power_pct: number;
      grid_headroom_ok: boolean;
    }>('SELECT * FROM ops.drainage_pumps WHERE id = $1', [sel.id]);
    const row = pRes.rows[0];
    className = ':DrainagePump';
    kindZh = '市政排涝泵站';
    kindEn = 'Drainage Pump';
    titleZh = row ? `${row.id} · ${row.name_zh}` : sel.id;
    titleEn = row ? `${row.id} · ${row.name_en}` : sel.id;

    if (row) {
      facts.push({
        source: 'ops',
        connected: true,
        labelZh: '运行负荷',
        labelEn: 'Pump Telemetry',
        valueZh: `状态 ${formatOperationalStatus(row.status, 'zh')} · 功率 ${row.power_pct}% / ${row.max_power_pct}% · 电网余量 ${row.grid_headroom_ok ? '充裕' : '紧张'}`,
        valueEn: `status ${formatOperationalStatus(row.status, 'en')} · power ${row.power_pct}% / ${row.max_power_pct}% · grid ${row.grid_headroom_ok ? 'OK' : 'Tight'}`,
      });
      const targetEdge = edgeById.get(Number(row.target_road_id));
      outgoingLinks.push({
        targetKey: `edge:${row.target_road_id}`,
        labelZh: targetEdge?.name ?? `路段 #${row.target_road_id}`,
        labelEn: targetEdge ? termIn(targetEdge.name, 'en') : `Road #${row.target_road_id}`,
        relationZh: '排涝保护路段',
        relationEn: 'protectsRoad',
      });
      if (Number(row.target_road_id) === 14) {
        outgoingLinks.push({
          targetKey: 'building:10',
          labelZh: '市立医院',
          labelEn: 'City Hospital',
          relationZh: '保障医院排水畅通',
          relationEn: 'protectsHospital',
        });
      }
      if (activeVersion === 'v1.1') {
        const linkedFs = await pg.query<{ id: string; name_zh: string; name_en: string }>(
          'SELECT id, name_zh, name_en FROM hydro_ext.flood_sensors WHERE linked_pump_id = $1 ORDER BY id',
          [sel.id],
        );
        for (const fs of linkedFs.rows) {
          backlinks.push({
            targetKey: `flood_sensor:${fs.id}`,
            labelZh: `${fs.id} · ${fs.name_zh}`,
            labelEn: `${fs.id} · ${fs.name_en}`,
            relationZh: 'v1.1 水位联动触发',
            relationEn: 'triggersPump',
          });
        }
      }
      quickTools.push(
        { toolId: 'estimateFloodImpact', defaultArgs: { pumpId: row.id, simTime } },
        { toolId: 'dispatch_drainage_pump', defaultArgs: { pumpId: row.id, targetPowerPct: 88 } },
      );
    }
  } else if (sel.type === 'flood_sensor') {
    className = ':FloodSensor';
    kindZh = 'v1.1 内涝水位传感节点';
    kindEn = 'v1.1 Urban Flood Sensor';
    iri = `https://vkg.city/entity/flood_sensor/${sel.id}`;

    if (activeVersion !== 'v1.1') {
      gatedOut = true;
      titleZh = `${sel.id}（需要 v1.1 本体）`;
      titleEn = `${sel.id} (Requires v1.1)`;
      facts.push({
        source: 'hydro_ext',
        connected: false,
        labelZh: '版本门控',
        labelEn: 'Version Gate',
        valueZh: '当前处于 v1.0 基线本体，需演进至 v1.1 后方可读取 hydro_ext 传感遥测。',
        valueEn: 'Currently on v1.0 baseline; evolve to v1.1 to activate hydro_ext flood sensor telemetry.',
      });
    } else {
      const fsRes = await pg.query<{
        id: string;
        name_zh: string;
        name_en: string;
        road_id: number;
        building_id: number;
        linked_pump_id: string;
        alert_threshold_cm: number;
        latest_depth_cm: number;
        status: string;
      }>('SELECT * FROM hydro_ext.flood_sensors WHERE id = $1', [sel.id]);
      const row = fsRes.rows[0];
      titleZh = row ? `${row.id} · ${row.name_zh}` : sel.id;
      titleEn = row ? `${row.id} · ${row.name_en}` : sel.id;

      if (row) {
        const curVal = timeSeries.currentValue ?? Number(row.latest_depth_cm);
        const status =
          row.status === 'maintenance' ? row.status : curVal >= row.alert_threshold_cm ? 'alert' : 'online';
        facts.push({
          source: 'hydro_ext',
          connected: sources.has('iot'),
          labelZh: '积水深度遥测',
          labelEn: 'Water Depth',
          valueZh: `${curVal.toFixed(1)} cm（预警阈值 ${Number(row.alert_threshold_cm).toFixed(0)} cm）· 状态 ${formatOperationalStatus(status, 'zh')}`,
          valueEn: `${curVal.toFixed(1)} cm (alert ${Number(row.alert_threshold_cm).toFixed(0)} cm) · status ${formatOperationalStatus(status, 'en')}`,
        });
        const roadName = edgeById.get(Number(row.road_id))?.name;
        const bName = city.buildings.find((b) => b.id === Number(row.building_id))?.name;
        outgoingLinks.push(
          {
            targetKey: `pump:${row.linked_pump_id}`,
            labelZh: `关联泵站 ${row.linked_pump_id}`,
            labelEn: `Linked Pump ${row.linked_pump_id}`,
            relationZh: '联动排涝泵站',
            relationEn: 'linkedPump',
          },
          {
            targetKey: `edge:${row.road_id}`,
            labelZh: roadName ?? `路段 #${row.road_id}`,
            labelEn: roadName ? termIn(roadName, 'en') : `Road #${row.road_id}`,
            relationZh: '监测路段',
            relationEn: 'monitorsRoad',
          },
          {
            targetKey: `building:${row.building_id}`,
            labelZh: bName ?? `建筑 #${row.building_id}`,
            labelEn: bName ? termIn(bName, 'en') : `Building #${row.building_id}`,
            relationZh: '邻近重点设施',
            relationEn: 'nearBuilding',
          },
        );
        quickTools.push(
          { toolId: 'evaluateFloodSensorGrid', defaultArgs: { simTime } },
          { toolId: 'dispatch_flood_sensor_pump', defaultArgs: { sensorId: row.id, targetPowerPct: 92 } },
        );
      }
    }
  } else if (sel.type === 'sensor') {
    const sensor = sensorById.get(sel.id);
    const reading = sensor ? readingAt(sensor, simTime) : null;
    const station = observationAt(simTime);
    className = ':EnvSensor';
    kindZh = '温湿度传感器';
    kindEn = 'Temperature & Humidity Sensor';
    titleZh = sel.id;
    titleEn = sel.id;
    facts.push({
      source: 'iot',
      connected: sources.has('iot'),
      labelZh: '实时遥测',
      labelEn: 'Live Reading',
      valueZh: reading
        ? `${reading.temperature.toFixed(1)}°C · 湿度 ${reading.humidity}%`
        : '离线（无最新读数）',
      valueEn: reading
        ? `${reading.temperature.toFixed(1)}°C · RH ${reading.humidity}%`
        : 'Offline (no reading)',
    });
    facts.push({
      source: 'weather',
      connected: sources.has('weather'),
      labelZh: '', labelEn: '',
      labelLink: link('weather:' + STATION.id, STATION.name + ' ' + STATION.id,
        termIn(STATION.name, 'en') + ' ' + STATION.id, '气象参考', 'Reference'),
      valueZh: `${station.temperature.toFixed(1)}°C · 湿度 ${station.humidity}%`,
      valueEn: `${station.temperature.toFixed(1)}°C · RH ${station.humidity}%`,
    });
    if (sensor?.buildingId) {
      const b = city.buildings.find((item) => item.id === sensor.buildingId);
      if (b) {
        outgoingLinks.push({
          targetKey: `building:${b.id}`,
          labelZh: b.name,
          labelEn: termIn(b.name, 'en'),
          relationZh: '安装建筑',
          relationEn: 'mountedOn',
        });
      }
    }
  } else if (sel.type === 'vehicle') {
    const v = vehicleById.get(sel.id);
    const state = v ? vehicleAt(v, simTime) : null;
    className = v?.kind === 'bus' ? ':Bus' : v?.kind === 'taxi' ? ':Taxi' : ':Vehicle';
    kindZh = v?.kind === 'bus' ? '公交车' : v?.kind === 'taxi' ? '网约车' : '城市车辆';
    kindEn = v?.kind === 'bus' ? 'Bus' : v?.kind === 'taxi' ? 'Taxi' : 'Vehicle';
    titleZh = v?.plate ?? sel.id;
    titleEn = v ? termIn(v.plate, 'en') : sel.id;
    facts.push({
      source: 'traffic',
      connected: sources.has('traffic'),
      labelZh: '行驶状态', labelEn: 'Traffic State',
      valueZh: state ? (state.waiting ? '等红灯' : Math.round(state.speed * 3.6) + ' km/h') : '此刻未在街区路段上',
      valueEn: state ? (state.waiting ? 'Waiting at light' : Math.round(state.speed * 3.6) + ' km/h') : 'Not on district roads',
    });
    if (state) {
      outgoingLinks.push({
        targetKey: `edge:${state.edge}`,
        labelZh: edgeById.get(state.edge)?.name ?? `路段 #${state.edge}`,
        labelEn: termIn(edgeById.get(state.edge)?.name ?? `Road #${state.edge}`, 'en'),
        relationZh: '当前行驶路段',
        relationEn: 'onRoad',
      });
    }
    if (detail && (v?.owner || v?.driver)) {
      const { rows: [p] } = await pg.query<{id: string; name_zh: string; name_en: string}>(
        'SELECT * FROM community.people WHERE id = $1', [v.owner ?? v.driver]);
      if (p) facts.push({ source: 'traffic', connected: sources.has('traffic'),
        labelZh: v.owner ? '登记车主' : '登记驾驶员', labelEn: v.owner ? 'Owner' : 'Registered driver',
        valueZh: '', valueEn: '', links: [link('person:' + p.id, p.name_zh ?? p.id, p.name_en ?? p.id, '登记', 'Registered')] });
    }
  } else if (sel.type === 'company' || sel.type === 'merchant' || sel.type === 'person') {
    throw new Error('Unknown Wiki entity ' + entityKey);
  } else {
    const asset = await urbanWiki(pg, sel as UrbanSelection, timeSeries, simTime, sources);
    className = asset.title.cls;
    titleZh = asset.title.zh;
    titleEn = asset.title.en;
    const entry = CITY_SEMANTIC_BUNDLES[activeVersion].classCatalog[className];
    kindZh = entry.labelZh;
    kindEn = entry.labelEn;
    facts.push(...asset.facts);
    secondarySeries = asset.secondary;
  }
  if (!graph.entity && !['person', 'building', 'company', 'merchant', 'emergency', 'vehicle', 'flood_sensor'].includes(sel.type)) {
    const links = await urbanLinks(pg, entityKey, options.previousKey);
    outgoingLinks.push(...links.outgoing);
    backlinks.push(...links.incoming);
  }
  if (sel.type === 'weather') {
    for (const sensor of ENV_SENSORS) backlinks.push(link('sensor:' + sensor.id, sensor.id, sensor.id, '参考气象站', 'Uses weather data'));
  }
  if (activeVersion === 'v1.1' && (sel.type === 'building' || sel.type === 'edge')) {
    const column = sel.type === 'edge' ? 'road_id' : 'building_id';
    const sensors = await pg.query<{id: string}>(`SELECT id FROM hydro_ext.flood_sensors WHERE ${column} = $1`, [sel.id]);
    for (const sensor of sensors.rows) backlinks.push(link('flood_sensor:' + sensor.id, sensor.id, sensor.id, '水位计', 'Water gauge'));
  }
  if (entityKey === 'edge:14' || entityKey === 'node:7') {
    const active = await readPacks(pg);
    if (active.includes(TIDAL)) {
      const {
        rows: [r],
      } = await pg.query<{ departures: number; purchases: number; queue: number }>(hotspotQuery, [
        Math.floor(simTime),
      ]);
      if (r)
        facts.unshift({
          source: 'traffic',
          connected: ['traffic', 'commerce', 'hr'].every((id) => sources.has(id as SourceId)),
          labelZh: '潮汐负荷热区 · 半小时',
          labelEn: 'Rush-hour hotspot · 30 min',
          valueZh: `离场 ${r.departures} 人 · 消费 ${r.purchases} 笔 · 平均排队 ${r.queue} 辆`,
          valueEn: `${r.departures} departures · ${r.purchases} purchases · average queue of ${r.queue} vehicles`,
        });
    }
    const policy = resolvePacks(active).policy;
    if (entityKey === 'edge:14')
      facts.unshift({
        source: 'ops',
        connected: true,
        labelZh: '涵洞积水预警',
        labelEn: 'Underpass flood alert',
        valueZh: `水深达到 ${policy.floodAlert} cm 时预警 · 通行上限 35 cm`,
        valueEn: `Alert at ${policy.floodAlert} cm · road access limit 35 cm`,
      });
    else if (active.includes(RED))
      facts.unshift({
        source: 'ops',
        connected: true,
        labelZh: '南北绿灯下限',
        labelEn: 'Minimum north–south green',
        valueZh: policy.greenMin + ' 秒',
        valueEn: policy.greenMin + ' s',
      });
  }
  // Project existing graph neighbors inline, and feed structured facts back
  // into the relationship index. A link is never inferred from translated text.
  const references = uniqueLinks([...outgoingLinks, ...backlinks]).filter(l =>
    !facts.some(f => f.labelLink?.targetKey === l.targetKey || f.links?.some(ref => ref.targetKey === l.targetKey)));
  if (references.length) facts.push({ source: 'gis', connected: sources.has('gis'),
    labelZh: '关联位置与设施', labelEn: 'Sites and assets', valueZh: '', valueEn: '', links: references });
  for (const fact of facts) {
    if (!fact.connected) continue;
    for (const ref of [...(fact.labelLink ? [fact.labelLink] : []), ...(fact.links ?? [])]) {
      if (ref.targetKey === entityKey || references.includes(ref)) continue;
      const reverse = ref.targetKey.startsWith('person:') || ref.targetKey.startsWith('emergency:') ||
        (sel.type === 'building' && ref.targetKey.startsWith('sensor:E'));
      (reverse ? backlinks : outgoingLinks).push(ref);
    }
  }
  for (const log of ledgers) {
    const links = log.type === 'journey' ? outgoingLinks : backlinks;
    for (const record of log.rows) links.push(record.link);
  }
  outgoingLinks.unshift(...graph.outgoing);
  backlinks.unshift(...graph.incoming);
  if (options.previousKey && backlinks.length > 15) {
    const i = backlinks.findIndex(l => l.targetKey === options.previousKey);
    if (i > 0) backlinks.unshift(...backlinks.splice(i, 1));
  }
  if (timeSeries.metric === 'entries' && !sources.has('iot') ||
      timeSeries.metric === 'attendance' && !sources.has('hr') ||
      ['passages', 'passengers', 'daily_records', 'occupancy'].includes(timeSeries.metric) && !sources.has('mobility') ||
      sel.type === 'person' && !detail) {
    timeSeries.points = [];
    timeSeries.currentValue = null;
  }

  return {
    entityKey,
    selection: sel,
    turtle:graphTurtle(entityKey,className,graph.links,graph.entity,graph.action),
    documentText:graph.documentText,caseId:graph.entity?.case_id??undefined,
    kindZh,
    kindEn,
    titleZh,
    titleEn,
    className,
    iri,
    semanticVersion: activeVersion,
    get yamlFrontmatter() { return buildYamlFrontmatter(entityKey, iri, className, activeVersion); },
    secondarySeries,
    detail, ledgers,
    facts,
    timeSeries,
    outgoingLinks: uniqueLinks(outgoingLinks),
    backlinks: uniqueLinks(backlinks),
    notes: detail ? notes : notes.filter(n => n.authorType !== 'agent'),
    quickTools,
    ...(gatedOut ? { gatedOut: true } : {}),
  };
}

export const HERO_WIKI_SHORTCUTS: readonly {
  entityKey: string;
  labelZh: string;
  labelEn: string;
  minVersion: SemanticVersionId;
}[] = [
  { entityKey: 'building:10', labelZh: '市立医院', labelEn: 'City Hospital', minVersion: 'v1.0' },
  { entityKey: 'edge:14', labelZh: '梧桐路急救通道', labelEn: 'Hospital Lifeline Rd', minVersion: 'v1.0' },
  { entityKey: 'node:7', labelZh: '梧桐路×人民路', labelEn: 'Parasol × People', minVersion: 'v1.0' },
  { entityKey: 'emergency:AMB-01', labelZh: '急救车 AMB-01', labelEn: 'Ambulance AMB-01', minVersion: 'v1.0' },
  { entityKey: 'pump:PUMP-01', labelZh: '涵洞泵站 PUMP-01', labelEn: 'Culvert Pump-01', minVersion: 'v1.0' },
  { entityKey: 'flood_sensor:FS-01', labelZh: 'v1.1 水位计 FS-01', labelEn: 'v1.1 Flood FS-01', minVersion: 'v1.1' },
];

// Shared by fuzzy search and exact, permission-aware citation lookup.
export const wikiInventory = `
        SELECT 'company:' || slug AS key, name_zh AS zh, name_en AS en, ':Company' AS cls FROM hr.companies
        UNION ALL SELECT 'merchant:' || slug, name_zh, name_en, ':Merchant' FROM commerce.shops
        UNION ALL SELECT 'building:' || id, name_zh, name_en, CASE WHEN id = 10 THEN ':Hospital' ELSE ':Building' END FROM gis.buildings
        UNION ALL SELECT 'sensor:' || id, '客流计 ' || id, 'Footfall Counter ' || id, ':FootfallSensor' FROM iot.devices WHERE kind = 'footfall'
        UNION ALL SELECT 'sensor:' || id, id || ' · ' || mount_zh, id || ' · ' || mount_en, ':EnvSensor' FROM iot.devices WHERE kind = 'env'
        UNION ALL SELECT 'person:' || id, coalesce(name_zh, '访客 ' || id), coalesce(name_en, 'Guest ' || id), ':Person'
          FROM community.people WHERE $2 AND ('person:*' = ANY($1::text[]) OR name_zh IS NOT NULL OR lower(id) = ANY($1::text[]) OR 'person:' || lower(id) = ANY($1::text[]))
        UNION ALL SELECT 'node:' || id, name_zh, name_en, ':Intersection' FROM gis.intersections
        UNION ALL SELECT 'edge:' || id, name_zh, name_en, ':RoadSegment' FROM gis.roads
        UNION ALL SELECT 'vehicle:' || id, plate_zh, plate_en, ':Vehicle' FROM traffic.vehicles
        UNION ALL SELECT 'pump:' || id, id || ' · ' || name_zh, id || ' · ' || name_en, ':DrainagePump' FROM ops.drainage_pumps
        UNION ALL SELECT 'emergency:' || id, id || ' · ' || plate_zh, id || ' · ' || plate_en, ':EmergencyVehicle' FROM ops.emergency_vehicles
        UNION ALL SELECT entity_key,title_zh,title_en,class_name FROM semantic.entities WHERE class_name IN (':TimeWindow',':IncidentEvent',':RootCauseEvent',':ActionType',':ActionExecution',':Document')`;

export interface WikiCitation {
  aliases?: string[];
  key: string;
  zh: string;
  en: string;
}

/** Resolve one batch of model references. Never turn fuzzy matches into navigation targets. */
export async function resolveWikiCitations(
  pg: PgRuntime, version: SemanticVersionId, detail: boolean, references: Iterable<string>, prose = '',
): Promise<Map<string, WikiCitation>> {
  const wanted = new Set(Array.from(references, ref => ref.trim().toLowerCase()).filter(Boolean));
  const result = new Map<string, WikiCitation>();
  if (!wanted.size && !prose) return result;
  const shortcuts = HERO_WIKI_SHORTCUTS.filter(h => version === 'v1.1' || h.minVersion === 'v1.0');
  for (const h of shortcuts) {
    if (wanted.has(h.labelZh.toLowerCase()) || wanted.has(h.labelEn.toLowerCase())) wanted.add(h.entityKey.toLowerCase());
  }
  const flood = version === 'v1.1' ? `
    UNION ALL SELECT 'flood_sensor:' || id, name_zh || ' ' || id, name_en || ' ' || id, ':FloodSensor'
      FROM hydro_ext.flood_sensors` : '';
  const { rows } = await pg.query<WikiCitation>(`
    WITH inventory AS (${wikiInventory}
      UNION ALL SELECT key, zh, en, cls FROM gis.urban_index
      ${flood}
    )
    SELECT key, zh, en FROM inventory
    WHERE lower(key) = ANY($1::text[]) OR lower(zh) = ANY($1::text[]) OR lower(en) = ANY($1::text[])
       OR ($3 <> '' AND (strpos($3, lower(zh)) > 0 OR strpos($3, lower(en)) > 0))
    ORDER BY key`, [[...wanted], detail, prose.toLowerCase()]);
  for (const row of rows) {
    const shortcut = shortcuts.find(h => h.entityKey === row.key);
    const chip = { ...row, aliases: [row.zh, row.en, ...[row.zh, row.en].flatMap(s => s.split(' · '))] };
    if (shortcut) {
      chip.zh = shortcut.labelZh;
      chip.en = shortcut.labelEn;
    } else if (row.key.startsWith('emergency:')) {
      const id = row.key.split(':')[1];
      chip.zh = '急救车 ' + id;
      chip.en = 'Ambulance ' + id;
    }
    // The building is the default for shared building/merchant or hospital/company names.
    const explicit = [row.key,row.zh,row.en,chip.zh,chip.en].some(s=>wanted.has(s.toLowerCase()));
    for (const label of [row.key, row.zh, row.en, chip.zh, chip.en]) {
      if (!explicit && (label === row.key || !prose.toLowerCase().includes(label.toLowerCase()) ||
          rows.some(other=>other.key !== row.key && (other.zh===label || other.en===label)))) continue;
      const name = label.toLowerCase();
      if (!result.has(name)) result.set(name, chip);
    }
  }
  return result;
}

export async function searchWikiEntities(
  pg: PgRuntime,
  query: string,
  activeVersion: SemanticVersionId,
  detail = true,
): Promise<WikiSearchItem[]> {
  const raw = query.trim().toLowerCase();
  const q =
    (
      {
        事件: 'event:',
        根因: 'rootcauseevent',
        时间窗口: 'time:',
        timeline: 'time:',
        预案: 'doc:sop',
        工单: 'doc:ticket',
        动作: 'action',
      } as Record<string, string>
    )[raw] ?? raw;
  const items: WikiSearchItem[] = [];

  for (const h of HERO_WIKI_SHORTCUTS) {
    if (h.minVersion === 'v1.1' && activeVersion !== 'v1.1') continue;
    items.push({
      entityKey: h.entityKey,
      titleZh: h.labelZh,
      titleEn: h.labelEn,
      className: h.entityKey.startsWith('building:')
        ? ':Hospital'
        : h.entityKey.startsWith('edge:')
          ? ':RoadSegment'
          : h.entityKey.startsWith('node:')
            ? ':Intersection'
            : h.entityKey.startsWith('emergency:')
              ? ':EmergencyVehicle'
              : h.entityKey.startsWith('pump:')
                ? ':DrainagePump'
                : ':FloodSensor',
      minVersion: h.minVersion,
    });
  }

  if (q.length > 0) {
    const active = await readPacks(pg);
    for (const item of items) {
      if (item.entityKey === 'building:10' && active.includes(ER)) {
        item.titleZh += ' · 急诊余床';
        item.titleEn += ' · Emergency beds (ErCapacity)';
      }
      if (item.entityKey === 'edge:14' && active.includes(TIDAL)) {
        item.titleZh += ' · 潮汐负荷热区';
        item.titleEn += ' · Rush-hour hotspot (TidalHotspot)';
      }
    }
    const urban = await searchUrban(pg, q);
    // "tree" is also a substring of every English street name.
    if (['树', '树木', 'tree'].includes(q)) return urban;
    items.unshift(...urban);
    const matches = await pg.query<{key: string; zh: string; en: string; cls: string}>(`
      WITH inventory AS (
        ${wikiInventory}
      ) SELECT * FROM inventory WHERE strpos(lower(key || ' ' || zh || ' ' || en || ' ' || cls), $3) > 0
        ORDER BY lower(key) = $3 DESC, lower(split_part(key, ':', 2)) = $3 DESC,
          (lower(zh) = $3 OR lower(en) = $3) DESC, length(key), key LIMIT 12`, [[q], detail, q]);
    for (const m of matches.rows) items.push({ entityKey: m.key, titleZh: m.zh, titleEn: m.en,
      className: m.cls, minVersion: 'v1.0' });
    if (activeVersion === 'v1.1') {
      const fsRes = await pg.query<{ id: string; name_zh: string; name_en: string }>(
        'SELECT id, name_zh, name_en FROM hydro_ext.flood_sensors ORDER BY id',
      );
      for (const fs of fsRes.rows) {
        items.push({
          entityKey: `flood_sensor:${fs.id}`,
          titleZh: `${fs.id} · ${fs.name_zh}`,
          titleEn: `${fs.id} · ${fs.name_en}`,
          className: ':FloodSensor',
          minVersion: 'v1.1',
        });
      }
    }
  }

  const dedup = new Map<string, WikiSearchItem>();
  for (const item of items) {
    if (!dedup.has(item.entityKey)) dedup.set(item.entityKey, item);
  }
  const list = [...dedup.values()];
  if (!q) return list.slice(0, 10);
  return list
    .filter(
      (i) =>
        i.className.toLowerCase().includes(q) ||
        i.entityKey.toLowerCase().includes(q) ||
        i.titleZh.toLowerCase().includes(q) ||
        i.titleEn.toLowerCase().includes(q),
    )
    .sort((a, b) => Number(b.entityKey.toLowerCase() === q) - Number(a.entityKey.toLowerCase() === q))
    .slice(0, 12);
}
