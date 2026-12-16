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
  starter?: number;
  endpoint?: string;
  model?: string;
  reply?: string;
  citations: Map<string, WikiCitation>;
  error?: string;
  results: ToolInvocationResult[];
  steps: PlaybookStepLog[];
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
    const previous = this.turns.at(-1)?.results.at(-1)?.chips?.[0]?.key;
    const history = external
      ? this.turns
          .slice(this.historyStart)
          .filter((t) => t.reply && t.endpoint === config.baseUrl && t.model === config.model)
          .flatMap((t) => [
            { role: 'user' as const, content: t.question },
            { role: 'assistant' as const, content: t.reply! },
          ])
      : [];
    this.turns.push(turn);
    this.examplesOpen = false;
    return {
      turn,
      run: (ctx: ToolContext) =>
        external
          ? runByokAgentTurn({ prompt: question, config, apiKey, history, ctx, lang })
          : runBuiltin(question, ctx, previous),
    };
  }
}
