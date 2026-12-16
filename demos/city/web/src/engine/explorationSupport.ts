import { DAY, DAY_END, dayOf, timeOfDay } from '../lib/city/time';
import type { CityQueryId, ExplorationTool } from './semanticBundles';
import { searchWikiEntities, type WikiSearchItem } from './cityWiki';
import type { RegisteredTool, ToolContext, ToolInvocationResult } from './toolRegistry';

export type Chip = { key: string; zh: string; en: string };
export type Insight = {
  color?: string;
  group?: Chip;
  zh: string;
  en: string;
  key?: string;
  value?: string;
  time?: number;
};
export type MapFocus = {
  items: Chip[];
  tone: 'traffic' | 'route' | 'water' | 'green';
  person?: string;
  people?: (Chip & { color: string })[];
  time: number;
  label?: string;
};
export type SceneCommand =
  | { type: 'rca'; result: import('./cityRca').RcaResult }
  | { type: 'focus'; key: string; wiki: boolean }
  | { type: 'map'; focus: MapFocus }
  | { type: 'time'; time: number; playing: boolean }
  | {type:'solo';layer:import('../city/layerFocus').SoloLayer}
  | { type: 'view'; view?: 'city' | 'layers'; theme?: 'light' | 'dark' }
  | { type: 'query'; id: CityQueryId };

export type Args = Record<string, unknown>;
export const str = { type: 'string' },
  bool = { type: 'boolean' };
export const day = { type: 'integer', minimum: 0, maximum: 6, description: 'Monday = 0, Sunday = 6' };
export const when = {
  day_index: day,
  sim_time: { type: 'string', description: 'HH:mm' },
};

export function tool(
  id: ExplorationTool,
  zh: string,
  en: string,
  properties: Args,
  required: string[],
  execute: (args: Args, ctx: ToolContext) => Promise<ToolInvocationResult>,
): RegisteredTool {
  return {
    toolId: id,
    labelZh: zh,
    labelEn: en,
    descriptionZh: zh,
    descriptionEn: en,
    applicableClasses: [],
    kind: 'read',
    minVersion: 'v1.0',
    parametersSchema: { type: 'object', properties, required, additionalProperties: false },
    validateArgs(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Expected object');
      const args = raw as Args;
      if (required.some((k) => !Object.hasOwn(args, k))) throw Error('Missing tool argument');
      for (const [key, value] of Object.entries(args)) {
        const schema = properties[key] as { type: string; enum?: string[] };
        if (
          !Object.hasOwn(properties, key) ||
          (schema.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) ||
          (key === 'limit' && (!Number.isInteger(value) || Number(value) < 1 || Number(value) > 100)) ||
          (schema.type === 'string' &&
            !(key === 'sim_time' && typeof value === 'number') &&
            (typeof value !== 'string' ||
              (!value.trim() && !(id === 'search_entities' && key === 'query')) ||
              value.length > (key === 'sql' ? 4000 : 128))) ||
          (schema.type === 'boolean' && typeof value !== 'boolean') ||
          ((key === 'day_index' || key === 'dayIdx') &&
            (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 6)) ||
          (schema.enum && !schema.enum.includes(String(value)))
        )
          throw Error('Invalid tool argument: ' + key);
      }
      return args;
    },
    execute,
  };
}

export function result(
  ctx: ToolContext,
  toolId: ExplorationTool,
  summaryZh: string,
  summaryEn: string,
  data: Args,
  chips: Chip[] = [],
  rows: Insight[] = [],
  sql?: string,
): ToolInvocationResult {
  return {
    toolId,
    kind: 'read',
    semanticVersion: ctx.activeVersion,
    summaryZh,
    summaryEn,
    data,
    impactedEntities: chips.map((c) => c.key),
    chips,
    rows,
    sql,
  };
}

export function resolveTime(args: Args, current: number) {
  const raw = args.time_str ?? args.sim_time ?? args.simTime ?? current;
  const base = typeof raw === 'number' ? dayOf(raw) : dayOf(current);
  const d = Number(args.day_index ?? args.dayIdx ?? base);
  const parts =
    typeof raw === 'string' && /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(raw) ? raw.split(':').map(Number) : null;
  const local = parts
    ? parts[0] * 3600 + parts[1] * 60
    : typeof raw === 'number' && raw >= 0 && raw < 7 * DAY
      ? timeOfDay(raw)
      : NaN;
  if (!Number.isFinite(local) || local < 0 || local >= DAY_END) throw Error('Use 00:00–23:59');
  return d * DAY + local;
}

export function jump(ctx: ToolContext, time: number, playing = false) {
  ctx.simTime = time;
  ctx.scene?.({ type: 'time', time, playing });
}

export const chip = (v: WikiSearchItem): Chip => ({ key: v.entityKey, zh: v.titleZh, en: v.titleEn });
export async function findEntity(ctx: ToolContext, q: string, kinds: string[] = []) {
  const matches = await searchWikiEntities(ctx.pg, q, ctx.activeVersion, ctx.detail);
  const item = matches.find((v) =>
    q.includes(':')
      ? v.entityKey.toLowerCase() === q.toLowerCase()
      : !kinds.length || kinds.includes(v.entityKey.split(':')[0]),
  );
  if (!item || (kinds.length && !kinds.includes(item.entityKey.split(':')[0]))) throw Error('Unknown entity');
  return chip(item);
}

export function map(
  ctx: ToolContext,
  items: Chip[],
  tone: MapFocus['tone'],
  person?: string,
  label?: string,
) {
  ctx.scene?.({ type: 'map', focus: { items, tone, person, time: ctx.simTime, label } });
}
