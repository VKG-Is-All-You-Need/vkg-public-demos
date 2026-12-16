import { prompts, runBuiltin } from '../engine/builtinAssistant';
import {
  clearByokApiKey,
  forgetByokConfig,
  getByokApiKey,
  loadByokConfig,
  runByokAgentTurn,
  saveByokConfig,
  setByokApiKey,
  validateByokBaseUrl,
  type ByokConfig,
} from '../engine/byokClient';
import type { WikiCitation } from '../engine/cityWiki';
import type { PlaybookStepLog } from '../engine/playbooks';
import type { ToolContext, ToolInvocationResult } from '../engine/toolRegistry';
import type { Locale } from '../i18n/runtime';

export interface Turn {
  question: string;
  wireQuestion?: string;
  starter?: number;
  endpoint?: string;
  model?: string;
  reply?: string;
  citations: Map<string, WikiCitation>;
  error?: string;
  results: ToolInvocationResult[];
  steps: PlaybookStepLog[];
}

// Intermediate SQL and inventory results belong to the evidence drawer.
// A direct SELECT or a linked semantic list may also appear in the answer.
export function answerData(turn: Turn) {
  if (turn.error) return {};
  let visible = [...turn.results].reverse().find((r) => r.rows?.length);
  if (turn.endpoint && visible && visible.toolId !== 'trace_company_people_days') {
    const linked = !!turn.reply && (turn.citations.size > 0 || /\[\[.+?\]\]/.test(turn.reply));
    if (
      visible.toolId === 'describe_city_ontology_and_schema' ||
      linked ||
      !visible.rows?.every((r) => r.key)
    )
      visible = undefined;
  }
  const sql = /^(select|with)\b/i.test(turn.question)
    ? turn.results.find((r) => r.toolId === 'query_city_sql')
    : undefined;
  return { visible, rows: (sql?.data.rows as Record<string, unknown>[] | undefined)?.slice(0, 6) };
}

export type CopilotMode = 'builtin' | 'external';

// The header and Agent shortcut share one session for the lifetime of the page.
// A mode change affects only subsequent submissions. A turn never stores the key.
export class CopilotSession {
  readonly turns: Turn[] = [];
  examplesOpen = true;
  mode: CopilotMode = 'builtin';
  config = loadByokConfig();
  private historyStart = 0;

  statusFor(turn: Turn) {
    if (
      turn.endpoint !== this.config.baseUrl ||
      turn.model !== this.config.model ||
      turn.error === 'Cancelled' ||
      this.turns.indexOf(turn) < this.historyStart
    )
      return;
    return { failure: turn.error ?? '', connection: turn.error ? null : ('connected' as const) };
  }

  get configured() {
    return !!getByokApiKey();
  }

  // Do not carry a credential into an unrelated gateway draft.
  keyFor(baseUrl: string) {
    return baseUrl.trim() === this.config.baseUrl ? getByokApiKey() : '';
  }

  configure(input: ByokConfig, key: string, persist = false) {
    const baseUrl = input.baseUrl.trim(),
      model = input.model.trim();
    validateByokBaseUrl(baseUrl);
    if (!model || (!key.trim() && this.configured)) throw Error('Missing credentials');
    if (baseUrl !== this.config.baseUrl || model !== this.config.model || key.trim() !== getByokApiKey()) {
      this.historyStart = this.turns.length;
      this.config = { baseUrl, model };
      setByokApiKey(key);
      this.mode = this.configured ? 'external' : 'builtin';
    }
    if (persist) saveByokConfig(this.config);
  }

  select(mode: CopilotMode) {
    if (mode === 'external' && !this.configured) return false;
    this.mode = mode;
    return true;
  }

  clearChat() {
    this.turns.length = this.historyStart = 0;
    this.examplesOpen = true;
  }

  forget() {
    forgetByokConfig();
    this.config = loadByokConfig();
    this.mode = 'builtin';
    this.historyStart = this.turns.length;
  }

  dispose() {
    clearByokApiKey();
  }

  start(input: string, starter: number | undefined, lang: Locale) {
    const question = starter === undefined ? input.trim() : prompts[starter][lang === 'zh' ? 0 : 1];
    const external = this.mode === 'external';
    const config = this.config;
    const apiKey = external ? this.keyFor(config.baseUrl) : '';
    const turn: Turn = {
      question,
      starter,
      citations: new Map(),
      results: [],
      steps: [],
      ...(external ? { model: config.model, endpoint: config.baseUrl } : {}),
    };
    const successful = this.turns.slice(external ? this.historyStart : 0).filter((t) => !t.error);
    const previous = successful.at(-1)?.results.at(-1)?.chips?.[0]?.key;
    const recent = [...successful].reverse().flatMap((t) => [...t.results].reverse());
    const firstOf = (type: string) =>
      recent.flatMap((r) => r.chips ?? []).find((c) => c.key.startsWith(type + ':'))?.key;
    const company = firstOf('company');
    const people = new Set(
      [...(successful.at(-1)?.citations.values() ?? [])]
        .map((c) => c.key)
        .filter((k) => k.startsWith('person:')),
    );
    const referents = {
      company,
      building: firstOf('building'),
      person:
        people.size === 1
          ? [...people][0]
          : recent.find((r) => r.chips?.[0]?.key.startsWith('person:'))?.chips?.[0]?.key,
      roster: !!recent[0]?.data.companies,
      search: [...successful].reverse().find((t) => t.results.some((r) => r.toolId === 'search_entities'))
        ?.question,
    };
    const history = external
      ? this.turns
          .slice(this.historyStart)
          .filter((t) => !t.error && t.reply && t.endpoint === config.baseUrl && t.model === config.model)
          .flatMap((t) => [
            { role: 'user' as const, content: t.wireQuestion ?? t.question },
            { role: 'assistant' as const, content: t.reply! },
          ])
      : [];
    this.turns.push(turn);
    this.examplesOpen = false;
    return {
      turn,
      run: (ctx: ToolContext) => {
        ctx.referents = referents;
        return external
          ? runByokAgentTurn({
              prompt: question,
              config,
              apiKey,
              history,
              ctx,
              lang,
              rememberQuestion: (text) => {
                turn.wireQuestion = text;
              },
            })
          : runBuiltin(question, ctx, previous, company);
      },
    };
  }
}
