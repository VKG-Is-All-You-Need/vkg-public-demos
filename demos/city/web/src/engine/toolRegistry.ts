/**
 * Unified Ontology Tool Registry for `demos/city`.
 *
 * Manual UI buttons, built-in Agent playbooks, and BYOK LLM tool calls ALL execute
 * through this single declarative registry (`toolId`, JSON Schema, applicable ontology
 * classes, minimum semantic version, strict argument validator, and local handler).
 *
 * Commit (`executeProposal`) is intentionally NOT registered here — it remains
 * strictly gated behind the human Approve button in the UI.
 */
import { cases, type CaseId, type RcaInput, type RcaResult } from './cityRca';
import { explorationTools, findEntity, type Chip, type Insight, type SceneCommand } from './exploration';
import type { PgRuntime } from 'vkg-browser-runtime/pgRuntime';
import { formatShaclViolation } from '../i18n/domain';
import type { SourceId } from '../lib/city/sources';
import { rushAt } from '../lib/city/roads';
import { observationAt } from '../lib/city/weather';
import type { ActionProposal, ActionToolId, createCityActionEngine } from './cityActions';
import { queryEntityTimeSeries } from './cityQueriesPg';
import { generateEntityWiki, searchWikiEntities } from './cityWiki';
import {
  CITY_SEMANTIC_BUNDLES,
  type CityToolId,
  type SemanticVersionId,
} from './semanticBundles';

export type ToolKind = 'read' | 'function' | 'action';

export interface ToolContext {
  pg: PgRuntime;
  runRootCauseAnalysis(input: RcaInput): Promise<RcaResult>;
  actionEngine: ReturnType<typeof createCityActionEngine>;
  simTime: number;
  sources: ReadonlySet<SourceId>;
  activeVersion: SemanticVersionId;
  detail: boolean;
  scene?: (command: SceneCommand) => void;
  onResult?: (result: ToolInvocationResult, args: Record<string, unknown>) => void;
  progress?: (id: string) => void;
  signal?: AbortSignal;
}

export interface ToolDescriptor {
  toolId: CityToolId;
  kind: ToolKind;
  minVersion: SemanticVersionId;
  applicableClasses: readonly string[];
  labelZh: string;
  labelEn: string;
  descriptionZh: string;
  descriptionEn: string;
  parametersSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required: readonly string[];
    additionalProperties: false;
  };
}

export interface ToolInvocationResult {
  toolId: CityToolId;
  kind: ToolKind;
  semanticVersion: SemanticVersionId;
  summaryZh: string;
  summaryEn: string;
  data: Record<string, unknown>;
  proposal?: ActionProposal;
  impactedEntities: string[];
  rows?: Insight[];
  chips?: Chip[];
  sql?: string;
  rca?: RcaResult;
}

export interface RegisteredTool extends ToolDescriptor {
  validateArgs: (raw: unknown) => Record<string, unknown>;
  execute: (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolInvocationResult>;
}

function asObject(raw: unknown, toolId: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Tool "${toolId}" expects a JSON object argument payload.`);
  }
  return raw as Record<string, unknown>;
}

function assertAllowedKeys(
  obj: Record<string, unknown>,
  allowed: readonly string[],
  toolId: string,
): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(obj)) {
    if (!allowedSet.has(key)) {
      throw new Error(`Tool "${toolId}" received unexpected parameter "${key}".`);
    }
  }
}

function reqInt(obj: Record<string, unknown>, key: string, min: number, max: number, toolId: string): number {
  const val = Number(obj[key]);
  if (!Number.isInteger(val) || val < min || val > max) {
    throw new Error(`Tool "${toolId}" requires integer "${key}" in [${min}, ${max}].`);
  }
  return val;
}

function optInt(
  obj: Record<string, unknown>,
  key: string,
  fallback: number,
  min: number,
  max: number,
  toolId: string,
): number {
  if (obj[key] === undefined) return fallback;
  return reqInt(obj, key, min, max, toolId);
}

function reqString(obj: Record<string, unknown>, key: string, toolId: string, maxLen = 80): string {
  const val = obj[key];
  if (typeof val !== 'string' || val.trim().length === 0 || val.length > maxLen) {
    throw new Error(`Tool "${toolId}" requires non-empty string "${key}" (<= ${maxLen} chars).`);
  }
  return val.trim();
}

function reqIntArray(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  toolId: string,
): number[] {
  const raw = obj[key];
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 6) {
    throw new Error(`Tool "${toolId}" requires non-empty array "${key}" (1..6 items).`);
  }
  return raw.map((item) => {
    const n = Number(item);
    if (!Number.isInteger(n) || n < min || n > max) {
      throw new Error(`Tool "${toolId}" array "${key}" elements must be integers in [${min}, ${max}].`);
    }
    return n;
  });
}

const urbanClasses = [':UrbanTree', ':UrbanShrub', ':StreetLight', ':WaterBody', ':Park', ':Station', ':BusStop', ':WeatherStation'];

const TOOLS: RegisteredTool[] = [
  ...explorationTools,
  {
    toolId: 'run_root_cause_analysis', kind: 'read', minVersion: 'v1.0', applicableClasses: [],
    labelZh: '根因分析', labelEn: 'Root cause analysis',
    descriptionZh: '分析急救拥堵、涵洞积水、传感器异常或商户客流突增。默认使用事件时段。',
    descriptionEn: 'Diagnose hospital gate congestion, underpass flooding, E05 drift or an S01 café footfall surge. Omit simTime for the case window.',
    parametersSchema: { type: 'object', additionalProperties: false, required: ['caseId'],
      properties: { caseId: { type: 'string', enum: Object.keys(cases) }, simTime: { type: 'number' } } },
    validateArgs(raw) {
      const id = 'run_root_cause_analysis';
      const args = asObject(raw, id);
      assertAllowedKeys(args, ['caseId','simTime'], id);
      if (typeof args.caseId !== 'string' || !Object.hasOwn(cases, args.caseId)) throw Error('Invalid RCA case');
      if (args.simTime !== undefined && typeof args.simTime !== 'number') throw Error('Invalid simulation time');
      return args;
    },
    async execute(args, ctx) {
      const rca = await ctx.runRootCauseAnalysis({
        caseId: args.caseId as CaseId, simTime: args.simTime as number | undefined, enabledSources: ctx.sources,
      });
      const chips = rca.nodes.filter(n => n.entityKey).map(n => ({ key: n.entityKey, ...n.name }));
      const rows = rca.nodes.map(n => ({ key: n.entityKey, ...n.label, value: n.metric }));
      const summary = (lang: 'zh' | 'en') => {
        const zh = lang === 'zh';
        const status = {confirmed: zh?'已确认':'Confirmed', mitigated:zh?'已缓解':'Mitigated',
          inconclusive:zh?'待核实':'Inconclusive', source_missing:zh?'数据源缺失':'Missing sources'}[rca.status];
        const end = rca.nodes.at(-1)!;
        const citation = end.entityKey ? '[[' + end.entityKey + ']] ' : '';
        return '**' + status + ' · ' + rca.confidence.score + '%** · ' + citation + end.label[lang] + '\n\n' + rca.story[lang];
      };
      return {toolId:'run_root_cause_analysis',kind:'read',semanticVersion:rca.ontologyVersion,rca,
        summaryZh:summary('zh'),summaryEn:summary('en'),chips,rows,impactedEntities:chips.map(c=>c.key),
        data: {caseId:rca.caseId, status:rca.status, story:rca.story, confidence:rca.confidence, evidence:rca.evidence}};
    },
  },
  // ── 1. Read / Wiki / Time-Series Tools ──
  {
    toolId: 'read_entity_wiki',
    kind: 'read',
    minVersion: 'v1.0',
    applicableClasses: [':Person', ':Merchant', ':Company', ':FootfallSensor', ':Hospital', ':Building', ':Intersection', ':RoadSegment', ':EmergencyVehicle', ':DrainagePump', ':FloodSensor', ...urbanClasses],
    labelZh: '读取实体 Wiki 档案',
    labelEn: 'Read Entity Wiki',
    descriptionZh: '读取指定实体的本体元数据、PGlite 实时指标、双向 WikiLinks 与历史操作记录。',
    descriptionEn: 'Reads the current entity dossier, telemetry, relations, activity ledger and notes for an entity_id.',
    parametersSchema: {
      type: 'object',
      properties: {
        entity_id: { type: 'string', description: 'Entity key like building:10, node:7, edge:14, emergency:AMB-01, pump:PUMP-01, or flood_sensor:FS-01' },
      },
      required: ['entity_id'],
      additionalProperties: false,
    },
    validateArgs(raw) {
      const obj = asObject(raw, 'read_entity_wiki');
      assertAllowedKeys(obj, ['entityKey', 'entity_id'], 'read_entity_wiki');
      if (obj.entity_id !== undefined) return {entityKey:reqString(obj,'entity_id','read_entity_wiki',50)};
      const entityKey = reqString(obj, 'entityKey', 'read_entity_wiki', 40);
      if (!/^[a-z_]+:[A-Za-z0-9_-]+$/.test(entityKey)) {
        throw new Error('entityKey must match <type>:<id> format.');
      }
      return { entityKey };
    },
    async execute(args, ctx) {
      const entityKey = String(args.entityKey);
      const item = await findEntity(ctx, entityKey);
      const wiki = await generateEntityWiki(ctx.pg, item.key, {
        simTime: ctx.simTime,
        sources: ctx.sources,
        activeVersion: ctx.activeVersion,
        detail: ctx.detail,
      });
      return {
        toolId: 'read_entity_wiki',
        kind: 'read',
        semanticVersion: ctx.activeVersion,
        chips: [item, ...wiki.outgoingLinks.slice(0,8).map(l => ({key:l.targetKey,zh:l.labelZh,en:l.labelEn}))],
        rows: wiki.facts.filter(f => f.connected).map(f => ({
          zh: [f.labelZh,f.labelLink?.labelZh,f.valueZh].filter(Boolean).join(' '),
          en: [f.labelEn,f.labelLink?.labelEn,f.valueEn].filter(Boolean).join(' '),key:f.labelLink?.targetKey,
        })),
        sql: wiki.timeSeries.executedSql,
        summaryZh: `${wiki.titleZh} · ${wiki.facts.length} 项属性 · ${wiki.notes.length} 条记录`,
        summaryEn: `${wiki.titleEn} · ${wiki.facts.length} facts · ${wiki.notes.length} notes`,
        data: {
          entityKey: wiki.entityKey,
          className: wiki.className,
          titleZh: wiki.titleZh,
          titleEn: wiki.titleEn,
          facts: wiki.facts.filter(f => f.connected).map(f => ({
            label: [f.labelEn, f.labelLink?.labelEn].filter(Boolean).join(' '),
            value: f.valueEn,
            entities: [...(f.labelLink ? [f.labelLink] : []), ...(f.links ?? [])]
              .map(l => ({ key: l.targetKey, title: l.labelEn })),
          })),
          currentMetric: wiki.timeSeries.currentValue,
          metricName: wiki.timeSeries.metric,
          links: wiki.outgoingLinks.map((l) => l.targetKey),
          backlinks: wiki.backlinks.slice(0,50).map(l => l.targetKey),
          ledgers: wiki.ledgers.map(l => ({ type:l.type, count:l.rows.length, rows:l.rows.slice(0,50) })),
          iri: wiki.iri, version:wiki.semanticVersion,
          metadata: wiki.yamlFrontmatter,
          observations: wiki.timeSeries.points,
          recentNotes: wiki.notes.slice(0, 3).map((n) => n.titleEn),
        },
        impactedEntities: [entityKey],
      };
    },
  },
  {
    toolId: 'query_timeseries',
    kind: 'read',
    minVersion: 'v1.0',
    applicableClasses: [':Hospital', ':Intersection', ':RoadSegment', ':DrainagePump', ':EmergencyVehicle', ':FloodSensor', ...urbanClasses],
    labelZh: '查询实体时序曲线',
    labelEn: 'Query Entity Time Series',
    descriptionZh: '从 PGlite 索引表检索实体当日 06:00–24:00 时序观测与安全阈值。',
    descriptionEn: 'Queries indexed daily 06:00–24:00 time-series observations and safety threshold from PGlite.',
    parametersSchema: {
      type: 'object',
      properties: {
        entityKey: { type: 'string', description: 'Entity key like node:7, edge:14, pump:PUMP-01, or flood_sensor:FS-01' },
        simTime: { type: 'integer', description: 'Optional simulated time in seconds' },
      },
      required: ['entityKey'],
      additionalProperties: false,
    },
    validateArgs(raw) {
      const obj = asObject(raw, 'query_timeseries');
      assertAllowedKeys(obj, ['entityKey', 'simTime'], 'query_timeseries');
      const entityKey = reqString(obj, 'entityKey', 'query_timeseries', 40);
      const simTime = obj.simTime === undefined ? undefined : reqInt(obj, 'simTime', 0, 7 * 86400, 'query_timeseries');
      return simTime !== undefined ? { entityKey, simTime } : { entityKey };
    },
    async execute(args, ctx) {
      const entityKey = String(args.entityKey);
      const t = args.simTime !== undefined ? Number(args.simTime) : ctx.simTime;
      const ts = await queryEntityTimeSeries(ctx.pg, entityKey, t, ctx.activeVersion);
      const peak = ts.points.length ? Math.max(...ts.points.map(p => p.value)) : 0;
      return {
        toolId: 'query_timeseries',
        kind: 'read',
        semanticVersion: ctx.activeVersion,
        summaryZh: `${entityKey} 指标 ${ts.metric}：当前 ${ts.currentValue ?? '—'} ${ts.unit}（当日峰值 ${peak.toFixed(1)} ${ts.unit}）。`,
        summaryEn: `${entityKey} ${ts.metric}: current ${ts.currentValue ?? '—'} ${ts.unit} (daily peak ${peak.toFixed(1)} ${ts.unit}).`,
        data: {
          entityId: ts.entityId,
          metric: ts.metric,
          unit: ts.unit,
          currentValue: ts.currentValue,
          threshold: ts.threshold,
          peakValue: peak,
          sampleCount: ts.points.length,
        },
        impactedEntities: [entityKey],
      };
    },
  },
  {
    toolId: 'search_entities',
    kind: 'read',
    minVersion: 'v1.0',
    applicableClasses: [':Building', ':Hospital', ':Intersection', ':RoadSegment', ...urbanClasses],
    labelZh: '检索城市实体目录',
    labelEn: 'Search City Entities',
    descriptionZh: '按关键词搜索建筑、路段、传感器或防涝设施，返回可用于 Wiki 的 entityKey。',
    descriptionEn: 'Searches buildings, roads, sensors, or kinetic assets by keyword.',
    parametersSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search keyword (e.g. hospital, PUMP, FS-01)' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    validateArgs(raw) {
      const obj = asObject(raw, 'search_entities');
      assertAllowedKeys(obj, ['query'], 'search_entities');
      return { query: reqString(obj, 'query', 'search_entities', 60) };
    },
    async execute(args, ctx) {
      const matches = await searchWikiEntities(ctx.pg, String(args.query), ctx.activeVersion, ctx.detail);
      return {
        toolId: 'search_entities',
        kind: 'read',
        semanticVersion: ctx.activeVersion,
        summaryZh: `${matches.length} 个匹配对象`,
        summaryEn: `Matches · ${matches.length}`,
        data: { matches },
        impactedEntities: matches.slice(0, 3).map((m) => m.entityKey),
      };
    },
  },

  // ── 2. Deterministic Ontology Functions (Read PGlite + Compute) ──
  {
    toolId: 'computeCongestionCascade',
    kind: 'function',
    minVersion: 'v1.0',
    applicableClasses: [':Intersection', ':Hospital'],
    labelZh: '函数：拥堵级联推演',
    labelEn: 'Fn: Compute Congestion Cascade',
    descriptionZh: '读取路口信号配时与周边路段容量，推演对市立医院救护车通道的延误影响。',
    descriptionEn: 'Computes downstream queue & hospital ER ambulance delay cascade from live intersection state in PGlite.',
    parametersSchema: {
      type: 'object',
      properties: {
        intersectionId: { type: 'integer', description: 'Intersection node ID (1..14), e.g. 7 for Parasol x People Rd' },
        simTime: { type: 'integer', description: 'Optional simulated time in seconds' },
      },
      required: ['intersectionId'],
      additionalProperties: false,
    },
    validateArgs(raw) {
      const obj = asObject(raw, 'computeCongestionCascade');
      assertAllowedKeys(obj, ['intersectionId', 'simTime'], 'computeCongestionCascade');
      const intersectionId = reqInt(obj, 'intersectionId', 1, 14, 'computeCongestionCascade');
      const simTime = obj.simTime === undefined ? undefined : reqInt(obj, 'simTime', 0, 7 * 86400, 'computeCongestionCascade');
      return simTime !== undefined ? { intersectionId, simTime } : { intersectionId };
    },
    async execute(args, ctx) {
      const nodeId = Number(args.intersectionId);
      const t = args.simTime !== undefined ? Number(args.simTime) : ctx.simTime;
      const res = await ctx.pg.query<{
        id: number;
        name_zh: string;
        name_en: string;
        green_ns_sec: number;
        green_ew_sec: number;
        signal_mode: string;
      }>('SELECT id, name_zh, name_en, green_ns_sec, green_ew_sec, signal_mode FROM gis.intersections WHERE id = $1', [nodeId]);
      if (res.rows.length === 0) throw new Error(`Intersection node:${nodeId} not found.`);
      const row = res.rows[0];
      const rush = rushAt(t);
      const weather = observationAt(t);
      const rainPenalty = weather.precipitation > 0 ? 1.25 : 1.0;
      const optimizedFactor = row.signal_mode === 'optimized' ? 0.45 : 1.0;
      const sample = await queryEntityTimeSeries(ctx.pg, `node:${nodeId}`, t, ctx.activeVersion, 'queue_vehicles');
      const observed = sample.metric === 'queue_vehicles' ? sample.currentValue : null;
      const estimatedQueue = observed ?? Math.round((1.5 + rush * 5.2 * rainPenalty * optimizedFactor) * 10) / 10;
      const hospitalDelayMin = Math.round((1.1 + estimatedQueue * 0.65) * 10) / 10;
      const recommendedNsGreen = Math.min(42, Math.max(28, Math.round(25 + rush * 12)));

      return {
        toolId: 'computeCongestionCascade',
        kind: 'function',
        semanticVersion: ctx.activeVersion,
        summaryZh: `${row.name_zh} 预计排队 ${estimatedQueue} 辆，导致医院急诊延误 +${hospitalDelayMin} 分钟（建议南北绿灯 ${recommendedNsGreen}s）。`,
        summaryEn: `${row.name_en}: projected queue ${estimatedQueue} veh, hospital delay +${hospitalDelayMin} min (recommend ${recommendedNsGreen}s N-S green).`,
        data: {
          intersectionId: nodeId,
          signalMode: row.signal_mode,
          currentGreenNsSec: Number(row.green_ns_sec),
          currentGreenEwSec: Number(row.green_ew_sec),
          estimatedQueue,
          hospitalDelayMin,
          recommendedNsGreen,
          recommendedEwGreen: 60 - recommendedNsGreen,
        },
        impactedEntities: [`node:${nodeId}`, 'edge:14', 'building:10'],
      };
    },
  },
  {
    toolId: 'predictBypassETA',
    kind: 'function',
    minVersion: 'v1.0',
    applicableClasses: [':EmergencyVehicle', ':RoadSegment', ':Hospital'],
    labelZh: '函数：急救绕行 ETA 预测',
    labelEn: 'Fn: Predict Bypass ETA',
    descriptionZh: '基于 PGlite 道路状态、积水深度与拥堵系数，对比默认路径与绿波绕行 ETA。',
    descriptionEn: 'Compares baseline vs green-wave bypass ETA across PGlite road segments.',
    parametersSchema: {
      type: 'object',
      properties: {
        roadIds: {
          type: 'array',
          items: { type: 'integer' },
          description: 'Road segment IDs for candidate corridor, e.g. [14, 2]',
        },
        vehicleId: { type: 'string', description: 'Use the current ETA of this ambulance as the baseline' },
        simTime: { type: 'integer', description: 'Optional simulated time in seconds' },
      },
      required: ['roadIds'],
      additionalProperties: false,
    },
    validateArgs(raw) {
      const obj = asObject(raw, 'predictBypassETA');
      assertAllowedKeys(obj, ['roadIds', 'simTime', 'vehicleId'], 'predictBypassETA');
      const roadIds = reqIntArray(obj, 'roadIds', 1, 20, 'predictBypassETA');
      const simTime = obj.simTime === undefined ? undefined : reqInt(obj, 'simTime', 0, 7 * 86400, 'predictBypassETA');
      const vehicleId = obj.vehicleId === undefined ? undefined : reqString(obj, 'vehicleId', 'predictBypassETA', 20);
      return { roadIds, ...(simTime !== undefined ? { simTime } : {}), ...(vehicleId ? { vehicleId } : {}) };
    },
    async execute(args, ctx) {
      const roadIds = args.roadIds as number[];
      const t = args.simTime !== undefined ? Number(args.simTime) : ctx.simTime;
      const res = await ctx.pg.query<{
        id: number;
        name_zh: string;
        name_en: string;
        length_m: number;
        status: string;
        flood_depth_cm: number;
        capacity_factor: number;
        emergency_priority: boolean;
      }>('SELECT id, name_zh, name_en, length_m, status, flood_depth_cm, capacity_factor, emergency_priority FROM gis.roads WHERE id = ANY($1::int[]) ORDER BY id', [roadIds]);

      const blocked = res.rows.filter((r) => r.status === 'closed' || Number(r.flood_depth_cm) >= 35);
      const totalLen = res.rows.reduce((sum, r) => sum + Number(r.length_m), 0);
      const rush = rushAt(t);
      const vehicle = args.vehicleId ? await ctx.pg.query<{ eta_minutes: number }>(
        `SELECT COALESCE(o.value, v.eta_minutes) AS eta_minutes FROM ops.emergency_vehicles v
         LEFT JOIN ops.entity_observations_ts o ON o.entity_id='emergency:'||v.id
         AND o.metric='dispatch_eta_min' AND o.sim_time=$2 WHERE v.id=$1`, [args.vehicleId,Math.floor(t/1800)*1800],
      ) : null;
      if (vehicle && !vehicle.rows.length) throw new Error('Unknown emergency vehicle');
      const baselineEtaMin = vehicle?.rows[0].eta_minutes ?? Math.round(((totalLen / 180) * (1 + rush * 1.45) + 3.2) * 10) / 10;
      const greenWaveEtaMin = blocked.length > 0 ? 99.9 : Math.max(2.9, Math.round(baselineEtaMin * 0.52 * 10) / 10);

      return {
        toolId: 'predictBypassETA',
        kind: 'function',
        semanticVersion: ctx.activeVersion,
        summaryZh: blocked.length
          ? `走廊存在阻断路段（#${blocked.map((b) => b.id).join(', ')}），无法形成有效绕行。`
          : `常规预计到达 ${baselineEtaMin} 分钟；激活急救绿波后缩短至 ${greenWaveEtaMin} 分钟（节省 ${(baselineEtaMin - greenWaveEtaMin).toFixed(1)} 分钟）。`,
        summaryEn: blocked.length
          ? `Blocked segments (#${blocked.map((b) => b.id).join(', ')}) prevent safe bypass.`
          : `Baseline ETA ${baselineEtaMin}m vs. Green-Wave bypass ETA ${greenWaveEtaMin}m (saves ${(baselineEtaMin - greenWaveEtaMin).toFixed(1)}m).`,
        data: {
          roadIds,
          blockedRoadIds: blocked.map((b) => Number(b.id)),
          baselineEtaMin,
          greenWaveEtaMin,
          canActivate: blocked.length === 0,
        },
        impactedEntities: [`emergency:${args.vehicleId ?? 'AMB-01'}`, 'building:10', ...roadIds.map((id) => `edge:${id}`)],
      };
    },
  },
  {
    toolId: 'estimateFloodImpact',
    kind: 'function',
    minVersion: 'v1.0',
    applicableClasses: [':DrainagePump', ':RoadSegment'],
    labelZh: '函数：积水排涝影响评估',
    labelEn: 'Fn: Estimate Flood Impact',
    descriptionZh: '结合 PGlite 降雨观测与泵站负荷，评估积水风险及建议排涝功率。',
    descriptionEn: 'Evaluates stormwater accumulation risk from PGlite weather & pump state and recommends pump power.',
    parametersSchema: {
      type: 'object',
      properties: {
        pumpId: { type: 'string', description: 'Pump ID: PUMP-01, PUMP-02, or PUMP-03' },
        simTime: { type: 'integer', description: 'Optional simulated time in seconds' },
      },
      required: ['pumpId'],
      additionalProperties: false,
    },
    validateArgs(raw) {
      const obj = asObject(raw, 'estimateFloodImpact');
      assertAllowedKeys(obj, ['pumpId', 'simTime'], 'estimateFloodImpact');
      const pumpId = reqString(obj, 'pumpId', 'estimateFloodImpact', 20);
      const simTime = obj.simTime === undefined ? undefined : reqInt(obj, 'simTime', 0, 7 * 86400, 'estimateFloodImpact');
      return simTime !== undefined ? { pumpId, simTime } : { pumpId };
    },
    async execute(args, ctx) {
      const pumpId = String(args.pumpId);
      const t = args.simTime !== undefined ? Number(args.simTime) : ctx.simTime;
      const pRes = await ctx.pg.query<{
        id: string;
        name_zh: string;
        name_en: string;
        target_road_id: number;
        status: string;
        power_pct: number;
      }>('SELECT id, name_zh, name_en, target_road_id, status, power_pct FROM ops.drainage_pumps WHERE id = $1', [pumpId]);
      if (pRes.rows.length === 0) throw new Error(`Pump ${pumpId} not found.`);
      const pump = pRes.rows[0];
      const obs = observationAt(t);
      const roadId = Number(pump.target_road_id);
      const tsRes = await queryEntityTimeSeries(ctx.pg, `edge:${roadId}`, t, ctx.activeVersion, 'flood_depth_cm');
      const floodDepthCm = Math.round((tsRes.currentValue && tsRes.metric === 'flood_depth_cm' ? tsRes.currentValue : 4.5 + obs.precipitation * 6.5) * 10) / 10;
      const recommendedPowerPct = floodDepthCm > 20 || obs.precipitation > 1.5 ? 90 : 78;

      return {
        toolId: 'estimateFloodImpact',
        kind: 'function',
        semanticVersion: ctx.activeVersion,
        summaryZh: `${pump.id} 保护路段 #${roadId} 当前降水 ${obs.precipitation}mm，估算积水 ${floodDepthCm} cm，建议启泵功率 ${recommendedPowerPct}%。`,
        summaryEn: `${pump.id} protects road #${roadId}: precip ${obs.precipitation}mm, est. flood ${floodDepthCm} cm, recommended power ${recommendedPowerPct}%.`,
        data: {
          pumpId: pump.id,
          targetRoadId: roadId,
          precipitationMm: obs.precipitation,
          estimatedFloodDepthCm: floodDepthCm,
          currentPumpPowerPct: Number(pump.power_pct),
          recommendedPowerPct,
        },
        impactedEntities: [`pump:${pump.id}`, `edge:${roadId}`, 'building:10'],
      };
    },
  },
  {
    toolId: 'evaluateFloodSensorGrid',
    kind: 'function',
    minVersion: 'v1.1',
    applicableClasses: [':FloodSensor', ':DrainagePump'],
    labelZh: '函数 (v1.1)：全网水位传感器评估',
    labelEn: 'Fn (v1.1): Evaluate Flood Sensor Grid',
    descriptionZh: '仅 v1.1 可用：扫描 hydro_ext.flood_sensors 实时积水深度，定位超阈值传感节点与联动泵站。',
    descriptionEn: 'v1.1 only: scans hydro_ext.flood_sensors to identify alert-threshold breaches and linked pumps.',
    parametersSchema: {
      type: 'object',
      properties: {
        simTime: { type: 'integer', description: 'Optional simulated time in seconds' },
      },
      required: [],
      additionalProperties: false,
    },
    validateArgs(raw) {
      const obj = raw ? asObject(raw, 'evaluateFloodSensorGrid') : {};
      assertAllowedKeys(obj, ['simTime'], 'evaluateFloodSensorGrid');
      const simTime = obj.simTime === undefined ? undefined : reqInt(obj, 'simTime', 0, 7 * 86400, 'evaluateFloodSensorGrid');
      return simTime !== undefined ? { simTime } : {};
    },
    async execute(args, ctx) {
      const t = args.simTime !== undefined ? Number(args.simTime) : ctx.simTime;
      const slot = Math.floor(t / 1800) * 1800;
      const res = await ctx.pg.query<{
        id: string;
        name_zh: string;
        name_en: string;
        road_id: number;
        linked_pump_id: string;
        alert_threshold_cm: number;
        depth_cm: number;
      }>(
        `SELECT fs.id, fs.name_zh, fs.name_en, fs.road_id, fs.linked_pump_id, fs.alert_threshold_cm,
                COALESCE(fr.depth_cm, fs.latest_depth_cm) AS depth_cm
         FROM hydro_ext.flood_sensors fs
         LEFT JOIN hydro_ext.flood_readings fr ON fr.sensor_id = fs.id AND fr.sim_time = $1
         ORDER BY depth_cm DESC`,
        [slot],
      );
      const alerts = res.rows.filter((r) => Number(r.depth_cm) >= Number(r.alert_threshold_cm));
      const top = res.rows[0];
      return {
        toolId: 'evaluateFloodSensorGrid',
        kind: 'function',
        semanticVersion: ctx.activeVersion,
        summaryZh: alerts.length > 0
          ? `v1.1 水位网检测到 ${alerts.length} 处超阈值预警，最高 ${top.id}（${Number(top.depth_cm).toFixed(1)} cm → 联动 ${top.linked_pump_id}）。`
          : `v1.1 水位网 4 个传感节点均正常，当前最高积水 ${top?.id ?? 'FS-01'}（${Number(top?.depth_cm ?? 0).toFixed(1)} cm）。`,
        summaryEn: alerts.length > 0
          ? `v1.1 grid detected ${alerts.length} alert(s); highest ${top.id} (${Number(top.depth_cm).toFixed(1)} cm → ${top.linked_pump_id}).`
          : `All 4 v1.1 flood sensors safe; max ${top?.id ?? 'FS-01'} (${Number(top?.depth_cm ?? 0).toFixed(1)} cm).`,
        data: {
          alertCount: alerts.length,
          topSensorId: top?.id ?? null,
          topPumpId: top?.linked_pump_id ?? null,
          sensors: res.rows.map((r) => ({
            id: r.id,
            depthCm: Number(r.depth_cm),
            thresholdCm: Number(r.alert_threshold_cm),
            linkedPumpId: r.linked_pump_id,
          })),
        },
        impactedEntities: res.rows.map((r) => `flood_sensor:${r.id}`),
      };
    },
  },

  // ── 3. Two-Phase Guardrailed Action Proposal Tools ──
  {
    toolId: 'adjust_signal_timing',
    kind: 'action',
    minVersion: 'v1.0',
    applicableClasses: [':Intersection', ':Hospital'],
    labelZh: '动作：优化信号绿信比',
    labelEn: 'Action: Adjust Signal Timing',
    descriptionZh: '生成信号配时优化预演提案（需在安全绿灯 15–50s 护栏内并经人工审批提交）。',
    descriptionEn: 'Proposes traffic signal timing adjustment with SHACL dry-run preview (human approval required to commit).',
    parametersSchema: {
      type: 'object',
      properties: {
        intersectionId: { type: 'integer', description: 'Intersection node ID (1..14)' },
        greenNsSec: { type: 'integer', description: 'North-South green duration in seconds (15..50)' },
        greenEwSec: { type: 'integer', description: 'East-West green duration in seconds (15..50)' },
        pedestrianClearanceSec: { type: 'integer', description: 'Pedestrian clearance seconds (>= 8)' },
      },
      required: ['intersectionId', 'greenNsSec', 'greenEwSec'],
      additionalProperties: false,
    },
    validateArgs(raw) {
      const obj = asObject(raw, 'adjust_signal_timing');
      assertAllowedKeys(obj, ['intersectionId', 'greenNsSec', 'greenEwSec', 'pedestrianClearanceSec'], 'adjust_signal_timing');
      return {
        intersectionId: reqInt(obj, 'intersectionId', 1, 14, 'adjust_signal_timing'),
        greenNsSec: reqInt(obj, 'greenNsSec', 5, 55, 'adjust_signal_timing'),
        greenEwSec: reqInt(obj, 'greenEwSec', 5, 55, 'adjust_signal_timing'),
        pedestrianClearanceSec: optInt(obj, 'pedestrianClearanceSec', 10, 1, 30, 'adjust_signal_timing'),
      };
    },
    async execute(args, ctx) {
      const proposal = await ctx.actionEngine.proposeAction({
        toolId: 'adjust_signal_timing',
        args,
        simTime: ctx.simTime,
      });
      return proposalToToolResult('adjust_signal_timing', proposal);
    },
  },
  {
    toolId: 'activate_emergency_corridor',
    kind: 'action',
    minVersion: 'v1.0',
    applicableClasses: [':EmergencyVehicle', ':RoadSegment', ':Hospital'],
    labelZh: '动作：激活急救绿色走廊',
    labelEn: 'Action: Activate Emergency Corridor',
    descriptionZh: '为急救车辆沿指定路段开启绿波通行优先预演提案，提交需经人工确认。',
    descriptionEn: 'Proposes emergency green-wave corridor priority for an ambulance unit (human approval required).',
    parametersSchema: {
      type: 'object',
      properties: {
        vehicleId: { type: 'string', description: 'Emergency vehicle ID (AMB-01 or AMB-02)' },
        roadIds: {
          type: 'array',
          items: { type: 'integer' },
          description: 'Road IDs to prioritize (e.g. [14, 2])',
        },
      },
      required: ['vehicleId', 'roadIds'],
      additionalProperties: false,
    },
    validateArgs(raw) {
      const obj = asObject(raw, 'activate_emergency_corridor');
      assertAllowedKeys(obj, ['vehicleId', 'roadIds'], 'activate_emergency_corridor');
      return {
        vehicleId: reqString(obj, 'vehicleId', 'activate_emergency_corridor', 20),
        roadIds: reqIntArray(obj, 'roadIds', 1, 20, 'activate_emergency_corridor'),
      };
    },
    async execute(args, ctx) {
      const proposal = await ctx.actionEngine.proposeAction({
        toolId: 'activate_emergency_corridor',
        args,
        simTime: ctx.simTime,
      });
      return proposalToToolResult('activate_emergency_corridor', proposal);
    },
  },
  {
    toolId: 'dispatch_drainage_pump',
    kind: 'action',
    minVersion: 'v1.0',
    applicableClasses: [':DrainagePump', ':RoadSegment'],
    labelZh: '动作：应急启泵排涝',
    labelEn: 'Action: Dispatch Drainage Pump',
    descriptionZh: '生成提升市政排涝泵站功率的预演提案，排涝并恢复涵洞道路通行能力。',
    descriptionEn: 'Proposes ramping a stormwater drainage pump (human approval required to commit).',
    parametersSchema: {
      type: 'object',
      properties: {
        pumpId: { type: 'string', description: 'Pump ID: PUMP-01, PUMP-02, or PUMP-03' },
        targetPowerPct: { type: 'integer', description: 'Target pump power percentage (0..100)' },
      },
      required: ['pumpId', 'targetPowerPct'],
      additionalProperties: false,
    },
    validateArgs(raw) {
      const obj = asObject(raw, 'dispatch_drainage_pump');
      assertAllowedKeys(obj, ['pumpId', 'targetPowerPct'], 'dispatch_drainage_pump');
      return {
        pumpId: reqString(obj, 'pumpId', 'dispatch_drainage_pump', 20),
        targetPowerPct: reqInt(obj, 'targetPowerPct', 0, 150, 'dispatch_drainage_pump'),
      };
    },
    async execute(args, ctx) {
      const proposal = await ctx.actionEngine.proposeAction({
        toolId: 'dispatch_drainage_pump',
        args,
        simTime: ctx.simTime,
      });
      return proposalToToolResult('dispatch_drainage_pump', proposal);
    },
  },
  {
    toolId: 'dispatch_flood_sensor_pump',
    kind: 'action',
    minVersion: 'v1.1',
    applicableClasses: [':FloodSensor', ':DrainagePump'],
    labelZh: '动作 (v1.1)：传感器联动智能排涝',
    labelEn: 'Action (v1.1): Sensor-Triggered Pump Dispatch',
    descriptionZh: '仅 v1.1 可用：基于 FloodSensor 联动关联泵站快速排涝，消除积水预警。',
    descriptionEn: 'v1.1 only: proposes sensor-triggered drainage pump dispatch clearing flood alerts.',
    parametersSchema: {
      type: 'object',
      properties: {
        sensorId: { type: 'string', description: 'v1.1 Flood sensor ID: FS-01, FS-02, FS-03, or FS-04' },
        targetPowerPct: { type: 'integer', description: 'Target pump power percentage (0..100)' },
      },
      required: ['sensorId'],
      additionalProperties: false,
    },
    validateArgs(raw) {
      const obj = asObject(raw, 'dispatch_flood_sensor_pump');
      assertAllowedKeys(obj, ['sensorId', 'targetPowerPct'], 'dispatch_flood_sensor_pump');
      return {
        sensorId: reqString(obj, 'sensorId', 'dispatch_flood_sensor_pump', 20),
        targetPowerPct: optInt(obj, 'targetPowerPct', 92, 0, 150, 'dispatch_flood_sensor_pump'),
      };
    },
    async execute(args, ctx) {
      const proposal = await ctx.actionEngine.proposeAction({
        toolId: 'dispatch_flood_sensor_pump',
        args,
        simTime: ctx.simTime,
      });
      return proposalToToolResult('dispatch_flood_sensor_pump', proposal);
    },
  },
  {
    toolId: 'close_road_corridor',
    kind: 'action',
    minVersion: 'v1.0',
    applicableClasses: [':RoadSegment', ':Hospital'],
    labelZh: '动作：申请封闭路段（含生命线护栏）',
    labelEn: 'Action: Propose Road Closure',
    descriptionZh: '申请临时封闭指定路段。若封闭医院唯一急救生命线（如 edge:14），将被 SHACL 护栏拦截。',
    descriptionEn: 'Proposes closing a road segment; blocked by SHACL if it isolates City Hospital ambulance access.',
    parametersSchema: {
      type: 'object',
      properties: {
        roadId: { type: 'integer', description: 'Road segment ID (1..20), e.g. 14 for Hospital lifeline' },
        reason: { type: 'string', description: 'Brief operational reason' },
      },
      required: ['roadId'],
      additionalProperties: false,
    },
    validateArgs(raw) {
      const obj = asObject(raw, 'close_road_corridor');
      assertAllowedKeys(obj, ['roadId', 'reason'], 'close_road_corridor');
      const roadId = reqInt(obj, 'roadId', 1, 20, 'close_road_corridor');
      const reason = obj.reason === undefined ? 'Temporary traffic control' : reqString(obj, 'reason', 'close_road_corridor', 120);
      return { roadId, reason };
    },
    async execute(args, ctx) {
      const proposal = await ctx.actionEngine.proposeAction({
        toolId: 'close_road_corridor',
        args,
        simTime: ctx.simTime,
      });
      return proposalToToolResult('close_road_corridor', proposal);
    },
  },
];

function proposalToToolResult(toolId: ActionToolId, proposal: ActionProposal): ToolInvocationResult {
  const firstViolation = proposal.shaclReport.results[0];
  const verdictEn = proposal.conforms
    ? 'SHACL PASS (ready for human approval)'
    : `SHACL BLOCKED (${proposal.shaclReport.violationCount} violation: ${formatShaclViolation(firstViolation, 'en')})`;
  const verdictZh = proposal.conforms
    ? 'W3C SHACL 约束校验通过（等待人工确认）'
    : `SHACL 拦截（${proposal.shaclReport.violationCount} 项违例：${formatShaclViolation(firstViolation, 'zh')}）`;

  return {
    toolId,
    kind: 'action',
    semanticVersion: proposal.semanticVersion,
    summaryZh: `已生成提案 ${proposal.proposalId}（${proposal.titleZh}）· ${verdictZh}`,
    summaryEn: `Created proposal ${proposal.proposalId} (${proposal.titleEn}) · ${verdictEn}`,
    data: {
      proposalId: proposal.proposalId,
      conforms: proposal.conforms,
      stateRevision: proposal.stateRevision,
      deltaSummary: proposal.deltaSummaryEn,
      violations: proposal.shaclReport.results.map((r) => r.message),
    },
    proposal,
    impactedEntities: proposal.impactedEntities,
  };
}

const TOOL_MAP = new Map<CityToolId, RegisteredTool>(TOOLS.map((t) => [t.toolId, t]));
// Use explicit proposal names on the wire. Existing guided scenarios and
// older clients retain their original registry IDs and validation paths.
const modelNames = new Map<CityToolId, string>([
  ['computeCongestionCascade', 'compute_congestion_cascade'],
  ['predictBypassETA', 'predict_emergency_detour_eta'],
  ['estimateFloodImpact', 'assess_storm_drainage_impact'],
  ['adjust_signal_timing', 'propose_signal_plan'],
  ['activate_emergency_corridor', 'propose_emergency_corridor'],
  ['dispatch_drainage_pump', 'propose_pump_boost'],
  ['close_road_corridor', 'propose_close_road_corridor'],
]);
const registryNames = new Map([...modelNames].map(([id, alias]) => [alias, id]));

export function listToolsForVersion(activeVersion: SemanticVersionId): ToolDescriptor[] {
  const allowed = new Set<string>(CITY_SEMANTIC_BUNDLES[activeVersion].allowedToolIds);
  return TOOLS.filter((t) => allowed.has(t.toolId)).map(({ validateArgs: _v, execute: _e, ...desc }) => desc);
}

export function listToolsForEntity(className: string, activeVersion: SemanticVersionId): ToolDescriptor[] {
  return listToolsForVersion(activeVersion).filter((t) =>
    t.applicableClasses.includes(className),
  );
}

export function getToolDescriptor(toolId: string): ToolDescriptor | null {
  const tool = TOOL_MAP.get(registryNames.get(toolId) ?? toolId as CityToolId);
  if (!tool) return null;
  const { validateArgs: _v, execute: _e, ...desc } = tool;
  return desc;
}

export function toOpenAiTools(activeVersion: SemanticVersionId) {
  return listToolsForVersion(activeVersion).map((t) => ({
    type: 'function' as const,
    function: {
      name: modelNames.get(t.toolId) ?? t.toolId,
      description: `${t.descriptionEn} [${t.kind}; minVersion=${t.minVersion}]`,
      parameters: t.toolId === 'run_vkg_query' ? {
        ...t.parametersSchema,
        properties: { query_id: { type: 'string', enum: CITY_SEMANTIC_BUNDLES[activeVersion].allowedQueryIds } },
      } : t.parametersSchema,
    },
  }));
}

export async function invokeCityTool(
  toolId: string,
  rawArgs: unknown,
  ctx: ToolContext,
): Promise<ToolInvocationResult> {
  const tool = TOOL_MAP.get(registryNames.get(toolId) ?? toolId as CityToolId);
  if (!tool) {
    throw new Error(`Unknown ontology tool "${toolId}".`);
  }
  const allowed = new Set<string>(CITY_SEMANTIC_BUNDLES[ctx.activeVersion].allowedToolIds);
  if (!allowed.has(tool.toolId)) {
    throw new Error(
      `Tool "${tool.toolId}" requires semantic version ${tool.minVersion} (active: ${ctx.activeVersion}).`,
    );
  }
  const validated = tool.validateArgs(rawArgs);
  if (!ctx.detail && String(validated.entityKey).startsWith('person:')) throw Error('Privacy aggregate');
  ctx.signal?.throwIfAborted();
  ctx.progress?.(toolId);
  const result = await tool.execute(validated, ctx);
  if (ctx.signal?.aborted && result.proposal) await ctx.actionEngine.cancelProposal(result.proposal.proposalId);
  ctx.signal?.throwIfAborted();
  if (result.rca) ctx.scene?.({ type: 'rca', result: result.rca });
  ctx.onResult?.(result, validated);
  return result;
}
