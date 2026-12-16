import { escapeHtml as esc } from 'vkg-3d-layers/html';
import { currentLang, tr } from '../i18n/runtime';
import { formatProvActionLabel, formatProvStatusBadge } from '../i18n/domain';
import { sourceCatalog } from '../lib/city/sourceCatalog';
import type { SourceId } from '../lib/city/sources';
import { dayOf, formatTime } from '../lib/city/time';
import type { CityEngine } from '../engine/cityEngine';
import type { PgCityQueryResult } from '../engine/cityQueriesPg';
import { CITY_SEMANTIC_BUNDLES } from '../engine/semanticBundles';
import { toOpenAiTools } from '../engine/toolRegistry';
import { CITY_PLAYBOOKS, type PlaybookId } from '../engine/playbooks';
import type { SoloLayer } from './layerFocus';
import { readBuilderGraph, renderDiagram, type BuilderData } from './builderGraph';
import { fullGraph, renderQueryGraph, wikiKey } from './soloGraph';
import { showSample } from './ontologyBuilder';
import { populateGraphText, renderWikiDossierHtml } from './wikiView';

type Source = keyof typeof sourceCatalog;
export interface InspectorContext {
  engine: CityEngine;
  time: number;
  detail: boolean;
  sources: ReadonlySet<SourceId>;
  participating: SourceId[];
  caseName?: string;
  floodCase?: boolean;
  query: PgCityQueryResult;
  model: string;
}

const classTables: Record<string, string> = {
  Building: 'gis.buildings',
  Road: 'gis.roads',
  Intersection: 'gis.intersections',
  Park: 'gis.parks',
  Lake: 'gis.water_bodies',
  Tree: "gis.plantings WHERE kind='tree'",
  Company: 'hr.companies',
  Person: 'hr.employment',
  Shop: 'commerce.shops',
  SignalPhase: 'traffic.signal_phases',
  EnvSensor: "iot.devices WHERE kind='env'",
  FootfallSensor: "iot.devices WHERE kind='footfall'",
  WeatherStation: 'weather.stations',
  Vehicle: 'traffic.vehicles',
  Trip: 'mobility.trips',
  IncidentEvent: 'semantic.events WHERE branch_id IS NULL',
  RootCauseEvent: 'semantic.events WHERE branch_id IS NOT NULL',
  Document: 'semantic.documents',
  TimeWindow: 'semantic.time_windows',
  ActionType: 'semantic.capabilities',
  ActionExecution: 'semantic.actions',
  FloodSensor: 'hydro_ext.flood_sensors',
  FloodReading: 'hydro_ext.flood_readings',
};
function catalog(ctx: InspectorContext) {
  return Object.values(sourceCatalog).filter((s) => s.stage < 5 || ctx.engine.getActiveVersion() === 'v1.1');
}
// Only static catalog identifiers enter the SQL. A disconnected adapter contributes no metrics.
export async function liveCounts(ctx: InspectorContext) {
  const fields = catalog(ctx)
    .filter((s) => ctx.sources.has(s.toggle))
    .flatMap((s) =>
      s.classes.map((cls) => {
        const name = cls.slice(1);
        return `(SELECT count(*)::int FROM ${classTables[name]}) AS "${name}"`;
      }),
    );
  if (!fields.length) return {};
  return (await ctx.engine.getPgRuntime().query<Record<string, number>>('SELECT ' + fields.join(',')))
    .rows[0];
}
const modalities = {
  GeoJSON: 'GeoJSON',
  SQL: 'PostgreSQL',
  TSDB: 'TimescaleDB',
  MQTT: 'MQTT Stream',
  REST: 'REST API',
  Docs: 'Markdown / Docs',
  Event: 'Event Bus',
};
const interfaces: Record<Source, string> = {
  gis: 'gis.buildings',
  hr: 'hr.access_events',
  commerce: 'commerce.shops',
  traffic: 'traffic.signal_phases',
  iot: 'city/env/+',
  weather: 'GET /weather/WX01',
  mobility: 'GET /mobility/trips',
  community: 'semantic.documents',
  ops: 'ops.entity_observations_ts',
  hydro_ext: 'city/flood/FS-01',
};
export async function renderSources(ctx: InspectorContext) {
  const c = await liveCounts(ctx);
  const pg = ctx.engine.getPgRuntime();
  const stats: Record<string, string> = {};
  if (ctx.sources.has('hr')) {
    const {
      rows: [r],
    } = await pg.query<{ present: number; swipes: number }>(
      `
      SELECT (SELECT count(*) FROM hr.work_sessions WHERE start_time<=$1 AND end_time>$1) AS present,
      (SELECT count(*) FROM hr.access_events WHERE day_idx=$2 AND sim_time<=$1) AS swipes`,
      [ctx.time, dayOf(ctx.time)],
    );
    stats.hr = r.present + tr(' 人在岗 · ', ' on duty · ') + r.swipes + tr(' 次打卡', ' swipes');
  }
  if (ctx.sources.has('weather')) {
    const {
      rows: [r],
    } = await pg.query<{ temperature: number; condition_en: string; condition_zh: string }>(
      'SELECT * FROM weather.observations WHERE sim_time<=$1 ORDER BY sim_time DESC LIMIT 1',
      [ctx.time],
    );
    stats.weather = r ? Math.round(r.temperature) + '°C · ' + tr(r.condition_zh, r.condition_en) : '—';
  }
  if (ctx.sources.has('community')) {
    const {
      rows: [r],
    } = await pg.query<{ sops: number; tickets: number }>(
      "SELECT count(*) FILTER(WHERE modality='SOP') AS sops, count(*) FILTER(WHERE modality='Citizen report') AS tickets FROM semantic.documents",
    );
    stats.community = r.sops + tr(' 份预案 · ', ' SOPs · ') + r.tickets + tr(' 条工单', ' reports');
  }
  const metrics: Record<string, string> = {
    gis: c.Building + tr(' 栋建筑 · ', ' buildings · ') + c.Tree + tr(' 棵树', ' trees'),
    commerce: c.Shop + tr(' 家商户', ' shops'),
    traffic: c.Vehicle + tr(' 辆车 · ', ' vehicles · ') + c.SignalPhase + tr(' 组配时', ' phases'),
    iot:
      c.EnvSensor + tr(' 台环境传感器 · ', ' ambient · ') + c.FootfallSensor + tr(' 台客流计', ' counters'),
    mobility: c.Trip + tr(' 段行程', ' trips'),
    ops: c.IncidentEvent + tr(' 起事件 · ', ' incidents · ') + c.ActionType + tr(' 项动作', ' actions'),
    hydro_ext: c.FloodSensor + tr(' 个水位计 · ', ' gauges · ') + c.FloodReading + tr(' 条读数', ' readings'),
    ...stats,
  };
  const sources = catalog(ctx);
  const active = sources.filter((s) => ctx.sources.has(s.toggle)).length;
  const involved = ctx.participating.map((id) => sourceCatalog[id].name).join(tr('、', ', '));
  return `<div class="sl-title"><h2>${active}/${sources.length} ${tr('异构数据源已接入', 'sources connected')}</h2>
    <span>${tr('浏览器本地 PGlite · 可离线运行', 'Local PGlite · Works offline')}</span></div>
    <p class="sl-scope">${esc(ctx.caseName ?? tr('当前查询涉及', 'Active query'))} · ${esc(involved)}</p>
    <div class="sl-sources">${sources
      .map((s) => {
        const online = ctx.sources.has(s.toggle);
        const used =
          s.id === 'hydro_ext'
            ? ctx.query.queryId === 'floodRiskCorridors' || ctx.floodCase
            : ctx.participating.includes(s.toggle);
        const id = s.id as Source;
        return `<article data-adapter="${s.id}" class="${s.badge} ${used ? 'sl-used' : ''} ${online ? '' : 'sl-off'}">
        <header><strong>${esc(s.name)}</strong><i title="${tr('连接状态', 'Connection')}">${online ? (used ? tr('当前查询', 'Active') : tr('在线', 'Live')) : tr('已断开', 'Disconnected')}</i></header>
        <span class="sl-format">${modalities[s.badge]}</span>
        <p>${online ? esc(metrics[id]) : tr('暂停读取', 'Reads paused')}</p><code>${interfaces[id]}</code>
        <footer><div>${s.classes
          .slice(0, 2)
          .map((cls) => '<code>' + cls + '</code>')
          .join('')}${s.classes.length > 2 ? ' +' + (s.classes.length - 2) : ''}</div>
        <button data-source-preview="${s.id}" ${online ? '' : 'disabled'}>${tr('查看样本', 'Sample')} ↗</button></footer></article>`;
      })
      .join('')}</div>`;
}

// Logical tables and subject mappings in the checked-in versioned R2RML bundle.
// SQL-only projections are identified separately instead of inventing TriplesMaps.
const rows: [string, string, string, string?][] = [
  ['gis.buildings', 'Building', 'Building'],
  ['gis.stations', 'Station', 'Station', 'station:1'],
  ['gis.intersections', 'Intersection', 'Intersection'],
  ['traffic.signal_phases', 'SQL', 'SignalPhase'],
  ['traffic.vehicles', 'Vehicle', 'Vehicle', 'vehicle:B1'],
  ['gis.roads', 'RoadSegment', 'RoadSegment', 'edge:14'],
  ['iot.env_readings', 'SQL', 'EnvSensor'],
  ['iot.devices', 'EnvSensor', 'EnvSensor'],
  ['iot.footfall_events', 'Visit', 'Visit'],
  ['weather.observations', 'WeatherObs', 'WeatherObservation', 'weather:WX01'],
  ['commerce.shops', 'Shop', 'Shop'],
  ['hr.companies', 'Company', 'Company'],
  ['hr.employment', 'Employment', 'Employee'],
  ['hr.work_sessions', 'SQL', 'Employee'],
  ['hr.parking_permits', 'ParkingPermit', 'ParkingPermit'],
  ['community.events', 'SQL', 'SocialEvent'],
  ['community.event_attendance', 'SQL', 'Person'],
  ['mobility.transit_taps', 'TransitTap', 'TransitTap'],
  ['mobility.ride_orders', 'SQL', 'RideOrder'],
  ['commerce.member_purchases', 'SQL', 'Purchase'],
  ['ops.drainage_pumps', 'DrainagePump', 'DrainagePump', 'pump:PUMP-01'],
  ['semantic.events', 'IncidentEvent', 'IncidentEvent'],
  ['semantic.events', 'RootCauseEvent', 'RootCauseEvent'],
  ['semantic.documents', 'Document', 'Document'],
  ['audit.prov_operations', 'Activity', 'ActionExecution'],
  ['hydro_ext.flood_sensors', 'FloodSensor', 'FloodSensor'],
  ['hydro_ext.flood_readings', 'FloodReading', 'FloodReading'],
];
export function mappingRows(ctx: InspectorContext, data: BuilderData) {
  const { executedSql, semanticVersion } = ctx.query.provenance;
  const bundle = CITY_SEMANTIC_BUNDLES[semanticVersion];
  const active = new Set([...executedSql.matchAll(/\b(?:FROM|JOIN)\s+(\w+\.\w+)/gi)].map((m) => m[1]));
  return rows
    .filter(([table]) => semanticVersion === 'v1.1' || !table.startsWith('hydro_ext.'))
    .map(([table, rule, cls, example]) => {
      const entity = ctx.query.entities.find(
        (e) => (e.cls === ':' + cls || (cls === 'Vehicle' && e.kind === 'vehicle')) && e.hit,
      );
      const key =
        (active.has(table) && entity && wikiKey(entity)) ||
        example ||
        data.keys[cls === 'Employee' ? 'Person' : cls];
      const map = bundle.mappingTurtle.includes('<#Map' + rule + '>')
        ? 'rr:TriplesMap · ' + rule
        : tr('SQL 投影', 'SQL projection');
      return {
        table,
        cls,
        key: key && (!key.startsWith('doc:') || ctx.sources.has('community')) ? key : '',
        map,
        active: active.has(table),
      };
    })
    .sort((a, b) => Number(b.active) - Number(a.active));
}
export function renderMappings(ctx: InspectorContext, data: BuilderData) {
  const { query: q } = ctx;
  const p = q.provenance;
  const sql = esc(p.executedSql).replace(
    /\b(SELECT|FROM|JOIN|WHERE|CROSS|AND|ORDER BY|LIMIT|AS|IN|ON|LEFT|GROUP BY)\b/g,
    '<b>$1</b>',
  );
  return `<div class="sl-query"><strong>${esc(q.title)}</strong><b>${esc(q.summary)}</b></div>
    <div class="sl-sql"><header><strong>${tr('PGlite 参数化 SQL', 'Parameterized SQL')}</strong>
    <span>${esc(p.queriedSchemas.join(' · '))} · ${p.semanticVersion} · ${p.sqlDurationMs} ms</span></header>
    <pre>${sql}</pre><footer><span>${p.params.map((value, i) => '$' + (i + 1) + ' = ' + esc(String(value))).join(' · ')}</span> ${tr('读取', 'Read')} ${p.rowCount} ${tr('行', 'rows')}</footer></div>
    <p class="sl-note">${esc(tr(p.computationNoteZh, p.computationNoteEn))}</p>
    <div class="sl-rows"><header><b>${tr('物理源表或流', 'Physical source')}</b><b>${tr('映射规则', 'Mapping rule')}</b><b>${tr('目标本体类', 'Target class')}</b></header>
    ${mappingRows(ctx, data)
      .map(
        (r) => `<div class="${r.active ? 'sl-used' : ''}"><code>${r.table}</code><span>${r.map}</span>
      <button data-entity-wiki="${esc(r.key)}" data-class="${r.cls}">${r.cls === 'ActionExecution' ? 'prov:Activity · ' : ''}:${r.cls}${r.key ? ' ↗' : ''}</button></div>`,
      )
      .join('')}</div>`;
}

// Display the actual shape identifiers checked by the engine, along with readable bounds.
const constraints: Record<PlaybookId, [string, string]> = {
  hospital_signal_opt: ['绿灯 15–50 秒，行人清空时间至少 8 秒', 'Green 15–50 s · Pedestrian clearance ≥ 8 s'],
  emergency_bypass: ['绕行路段须畅通，有效通行能力至少 40%', 'Clear route · Effective capacity ≥ 40%'],
  stormwater_pump: ['功率 0–100%，变电站须有余量', 'Power 0–100% · Grid headroom required'],
  guardrail_block_hospital: ['至少保留 1 条救护车通道', 'Keep at least one ambulance route open'],
};
const actions: Record<PlaybookId, [string, string, string, string, string]> = {
  hospital_signal_opt: [
    '调整信号配时',
    'Adjust signal timing',
    'node:7',
    'SignalTimingSafetyShape',
    'adjust_signal_timing',
  ],
  emergency_bypass: [
    '急救绿色通道',
    'Emergency corridor',
    'emergency:AMB-01',
    'EmergencyCorridorShape',
    'activate_emergency_corridor',
  ],
  stormwater_pump: [
    '暴雨涵洞排涝',
    'Drain the underpass',
    'pump:PUMP-01',
    'DrainagePumpLoadShape',
    'dispatch_drainage_pump',
  ],
  guardrail_block_hospital: [
    '急救通道封路校验',
    'Hospital closure check',
    'edge:14',
    'HospitalLifelineAccessShape',
    'close_road_corridor',
  ],
};
export async function renderActions(ctx: InspectorContext) {
  const { engine } = ctx,
    version = engine.getActiveVersion();
  const { records, verification } = await engine.listAudit(Infinity);
  const undone = new Set(
    records
      .filter((r) => r.status === 'rolled_back')
      .map((r) => (r.requestPayload as { auditId: string }).auditId),
  );
  return `<div class="sl-title"><h2>${tr('动作能力与约束', 'Actions and constraints')}</h2><span>SHACL · ${version}</span></div>
   <div class="sl-actions">${CITY_PLAYBOOKS.map((book) => {
     const [zh, en, baseTarget, shape, tool] = actions[book.id];
     const target = book.id === 'stormwater_pump' && version === 'v1.1' ? 'flood_sensor:FS-01' : baseTarget;
     const applied = records.some(
       (r) =>
         r.status === 'committed' &&
         !undone.has(r.id) &&
         [baseTarget, target].includes(r.targetEntity) &&
         (r.actionType === tool ||
           (book.id === 'stormwater_pump' && r.actionType === 'dispatch_flood_sensor_pump')),
     );
     return `<article class="${book.isNegativeGuardrailDemo ? 'sl-stop' : ''}"><header><strong>${tr(zh, en)}</strong><i>${book.isNegativeGuardrailDemo ? tr('拦截校验', 'Guardrail') : applied ? tr('已应用', 'Applied') : tr('待命', 'Ready')}</i></header>
       <p>${tr(...constraints[book.id])}</p><code>${shape}</code><footer><button data-entity-wiki="${target}">${target} ↗</button>
       <button data-rehearse="${book.id}">${tr('前往演练', 'Open in Agent')} →</button></footer></article>`;
   }).join('')}</div>
   <div class="sl-tools"><span><strong>${esc(ctx.model)}</strong> · ${toOpenAiTools(version).length} ${tr('个模型工具', 'model tools')} · ${engine.listTools().length} ${tr('个本体工具', 'ontology tools')}</span>
    <button data-assist>${tr('打开城市助手', 'Open Copilot')} ↗</button></div>
   <div class="sl-title"><h2>PROV-O · ${tr('操作审计', 'Audit trail')} (${verification.length})</h2>
    <span class="${verification.valid ? 'sl-valid' : 'sl-stop'}">SHA-256 · ${verification.valid ? tr('防篡改链通过', 'Chain verified') : tr('校验失败', 'Check failed')}</span></div>
    ${
      records.length
        ? records
            .map(
              (
                r,
              ) => `<button class="sl-audit" data-entity-wiki="action:${esc(r.id)}"><time>${formatTime(r.simTime)}</time>
      <b>${esc(formatProvActionLabel(r.actionType, currentLang()))}</b><i data-status="${r.status}">${esc(formatProvStatusBadge(r.status, currentLang()))}</i><code>action:${esc(r.id)} ↗</code></button>`,
            )
            .join('')
        : `<button class="sl-empty" data-rehearse="hospital_signal_opt">${tr('暂无操作记录，前往演练', 'No operations yet. Open an exercise')} →</button>`
    }`;
}

interface Host {
  context: () => InspectorContext | null;
  rehearse: (book: PlaybookId) => void;
  assist: () => void;
}

export function createInspector(el: HTMLElement, host: Host, signal: AbortSignal) {
  el.innerHTML = '<section class="sl-body"></section><section class="sl-drawer" hidden></section>';
  const body = el.querySelector<HTMLElement>('.sl-body')!,
    drawer = el.querySelector<HTMLElement>('.sl-drawer')!;
  let layer: SoloLayer = null,
    full = false,
    selected = '',
    stamp = '',
    ticket = 0,
    drawerTicket = 0;
  let keys = new Map<string, string>();
  function close() {
    drawerTicket++;
    drawer.hidden = true;
    drawer.replaceChildren();
  }
  function update(id: SoloLayer) {
    if (layer !== id) {
      layer = id;
      stamp = '';
      full = false;
      selected = '';
      close();
      body.replaceChildren();
      el.hidden = !id;
    }
    const seq = ++ticket;
    void refresh(seq).catch((err) => {
      if (!signal.aborted && seq === ticket) body.textContent = String(err);
    });
  }
  async function refresh(seq: number) {
    if (!layer) return;
    const ctx = host.context();
    if (!ctx) {
      body.textContent = tr('正在读取本地图谱…', 'Reading the local graph…');
      return;
    }
    const { engine, query, sources, detail, time } = ctx;
    const next = [
      layer,
      full,
      query.queryId,
      detail,
      engine.getActiveVersion(),
      currentLang(),
      ...sources,
    ].join('/');
    if (next !== stamp) {
      stamp = next;
      selected = '';
      close();
      body.scrollTop = 0;
    }
    const links = new Map<string, string>();
    let html = '';
    if (layer === 1) html = await renderSources(ctx);
    else if (layer === 4) html = await renderActions(ctx);
    else {
      let content = '';
      if (layer === 3 && !full) {
        const { html, members } = renderQueryGraph(query, selected);
        content = html;
        for (const [node, entities] of members) {
          const first = entities.find((e) => e.hit) ?? entities[0];
          if (first) links.set(node, wikiKey(first));
        }
      } else {
        const data = await readBuilderGraph(engine, sources, detail, time);
        if (layer === 2) html = renderMappings(ctx, data);
        else {
          const v11 = engine.getActiveVersion() === 'v1.1';
          const counts = await liveCounts(ctx);
          const graph = fullGraph(data, counts, v11);
          for (const n of graph.nodes) {
            const cls = n.key.slice(6);
            if (counts[cls]) links.set(n.key, data.keys[cls]);
          }
          content = `<div class="ob-map">${renderDiagram(graph, v11 ? 5 : -1, selected)}</div>`;
        }
      }
      if (layer === 3)
        html = `<div class="sl-title"><nav><button data-scope="query" aria-pressed="${!full}">${tr('当前查询子图', 'Active query')}</button>
        <button data-scope="all" aria-pressed="${full}">${tr('全量动态本体', 'Full ontology')}</button></nav>
        <span>${engine.getActiveVersion()}${engine.getActiveVersion() === 'v1.1' ? ' · FS-01' : ''}</span></div>${content}`;
    }
    if (signal.aborted || seq !== ticket) return;
    keys = links;
    const top = body.scrollTop,
      sqlScroll = body.querySelector('pre')?.scrollTop ?? 0;
    const focus = (document.activeElement as HTMLElement)?.dataset?.node;
    body.innerHTML = html;
    body.scrollTop = top;
    const sql = body.querySelector('pre');
    if (sql) sql.scrollTop = sqlScroll;
    if (focus)
      body
        .querySelector<SVGElement>('[data-node="' + CSS.escape(focus) + '"]')
        ?.focus({ preventScroll: true });
  }

  async function show(ctx: InspectorContext, key: string, sample?: Source, cls?: string) {
    const seq = ++drawerTicket;
    drawer.hidden = false;
    drawer.scrollTop = 0;
    drawer.innerHTML = `<button data-dismiss aria-label="${tr('关闭', 'Close')}">×</button><div class="${sample ? 'source-payload' : 'ob-detail'}"></div>`;
    const slot = drawer.querySelector<HTMLElement>('div')!;
    if (sample) {
      const src = sourceCatalog[sample];
      await showSample(slot, src, ctx.engine, ctx.time, ctx.sources.has(src.toggle));
    } else if (key) {
      const wiki = await ctx.engine.getEntityWiki(key, {
        simTime: ctx.time,
        detail: ctx.detail,
        sources: ctx.sources,
      });
      if (seq !== drawerTicket || signal.aborted) return;
      slot.dataset.entity = key;
      slot.innerHTML =
        '<b>ENTITY WIKI</b>' +
        renderWikiDossierHtml(wiki, {
          simTime: ctx.time,
          collapsed: false,
          canBack: false,
          canForward: false,
          openLists: new Set(wiki.ledgers.filter((l) => l.rows.length > 100).map((l) => l.type)),
        });
      populateGraphText(slot, wiki);
    } else {
      // Orders, visits and events have no stand-alone Wiki key. Use a class dossier
      // with the real table cardinality rather than linking to an unrelated asset.
      const name = (cls ?? '').replace(/^class:|^:/, '');
      const table = rows.find(([, , target]) => target === name)?.[0];
      const source = table?.split('.')[0];
      const enabled =
        source === 'hydro_ext'
          ? ctx.sources.has('iot')
          : source === 'semantic'
            ? ctx.sources.has(name === 'Document' ? 'community' : 'ops')
            : source === 'audit' || ctx.sources.has(source as SourceId);
      const count =
        table && enabled
          ? (await ctx.engine.getPgRuntime().query<{ n: number }>('SELECT count(*)::int AS n FROM ' + table))
              .rows[0].n
          : undefined;
      if (seq !== drawerTicket || signal.aborted) return;
      slot.innerHTML =
        '<b>ENTITY WIKI</b><h3>:' +
        esc(name) +
        '</h3>' +
        (count === undefined
          ? tr('当前没有可查看的实例', 'No example available for this class')
          : '<code>' + esc(table!) + '</code> · ' + count + tr(' 条源记录', ' source records'));
    }
  }
  function handle(event: Event) {
    const target = (event.target as Element).closest<HTMLElement>('button,[data-node]');
    if (!target) return;
    const d = target.dataset;
    if (event instanceof KeyboardEvent) {
      if (!d.node || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
    }
    event.stopPropagation();
    if (d.dismiss !== undefined) {
      selected = '';
      close();
      update(layer);
      return;
    }
    if (d.scope) {
      full = d.scope === 'all';
      update(layer);
      return;
    }
    if (d.rehearse) {
      host.rehearse(d.rehearse as PlaybookId);
      return;
    }
    if (d.assist !== undefined) {
      host.assist();
      return;
    }
    const ctx = host.context();
    if (!ctx) return;
    if (d.node) {
      selected = selected === d.node ? '' : d.node;
      update(layer);
      if (!selected) {
        close();
        return;
      }
    }
    const key = d.node ? keys.get(d.node) : (d.entityWiki ?? d.wikiLink);
    if (key || d.sourcePreview || d.node || d.class) {
      const pending = show(
        ctx,
        key ?? '',
        d.sourcePreview as Source | undefined,
        d.class ?? d.node?.split('/')[0],
      );
      const seq = drawerTicket;
      void pending.catch((err) => {
        if (seq === drawerTicket) drawer.querySelector('div')!.textContent = String(err);
      });
    }
  }
  el.addEventListener('click', handle, { signal });
  el.addEventListener('keydown', handle, { signal });
  return { update };
}
