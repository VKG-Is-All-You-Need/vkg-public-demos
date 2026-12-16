/**
 * Lightweight browser-native BYOK (Bring Your Own Key) OpenAI-compatible client
 * for `demos/city`.
 *
 * Security guarantees:
 * 1. API Key lives strictly in page memory only — NEVER written to `localStorage` or
 *    `sessionStorage`, NEVER logged, NEVER hardcoded.
 * 2. Only `{ baseUrl, model }` may be persisted in `localStorage`.
 * 3. HTTP pages can use loopback and private IPv4 gateways. HTTPS pages require HTTPS.
 * 4. Passes `redirect: 'error'` on `fetch` to block open/credentialed redirects.
 * 5. Enforces max tool rounds (<= 8), request timeout, and strict validation of every tool name
 *    and argument through the unified Ontology Tool Registry (`invokeCityTool`).
 * 6. Action tools ONLY create pending proposals + SHACL dry-runs; commit remains strictly
 *    behind the human Approve button in the UI.
 */
import { retrievalIntent } from './retrievalIntent';
import { currentLang } from '../i18n/runtime';
import { cityPrompt, liveContext, toolMessage } from './modelContext';
import type { ActionProposal } from './cityActions';
import type { PlaybookStepLog } from './playbooks';
import { invokeCityTool, toOpenAiTools, type ToolContext } from './toolRegistry';

export interface ByokConfig {
  baseUrl: string;
  model: string;
}

export interface ByokTurnResult {
  ok: boolean;
  replyText: string;
  steps: PlaybookStepLog[];
  proposal: ActionProposal | null;
  rounds: number;
  errorMessage?: string;
}

export const BYOK_CONFIG_STORAGE_KEY = 'vkg-city-byok-config';
export const MAX_BYOK_ROUNDS = 8;
const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';

// Memory-only API key store (never persisted to browser storage)
let inMemoryApiKey = '';

export function setByokApiKey(key: string): void {
  inMemoryApiKey = key.trim();
}

export function getByokApiKey(): string {
  return inMemoryApiKey;
}

export function clearByokApiKey(): void {
  inMemoryApiKey = '';
}

export function loadByokConfig(): ByokConfig {
  try {
    const raw = localStorage.getItem(BYOK_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ByokConfig>;
      return {
        baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim() ? parsed.baseUrl.trim() : DEFAULT_BASE_URL,
        model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : DEFAULT_MODEL,
      };
    }
  } catch {
    // Ignore storage errors
  }
  return { baseUrl: DEFAULT_BASE_URL, model: DEFAULT_MODEL };
}

export function saveByokConfig(config: ByokConfig): void {
  try {
    // Strictly save ONLY baseUrl and model — never any API key!
    localStorage.setItem(
      BYOK_CONFIG_STORAGE_KEY,
      JSON.stringify({
        baseUrl: config.baseUrl.trim(),
        model: config.model.trim(),
      }),
    );
  } catch {
    // Ignore storage errors
  }
}

export function forgetByokConfig(): void {
  clearByokApiKey();
  try {
    localStorage.removeItem(BYOK_CONFIG_STORAGE_KEY);
  } catch {
    // Storage may be unavailable. The in-memory secret is still removed.
  }
}

export function validateByokBaseUrl(
  rawUrl: string,
  options: { allowLocalhostHttp?: boolean; pageProtocol?: string } = {},
): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Base URL is required.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid Base URL format.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Base URL must not contain embedded credentials.');
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  if (parsed.protocol === 'http:') {
    const protocol = options.pageProtocol ?? (typeof location === 'undefined'
      ? (options.allowLocalhostHttp ? 'http:' : 'https:') : location.protocol);
    if (protocol !== 'http:') throw Error('HTTPS mixed content');
    const octets = host.split('.').map(Number);
    const [a,b] = octets;
    const lan = octets.length === 4 && octets.every(n => Number.isInteger(n) && n >= 0 && n <= 255)
      && (a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31));
    if (!isLocal && !lan) {
      throw new Error('Only HTTPS endpoints are permitted for BYOK connections.');
    }
  } else if (parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol "${parsed.protocol}"; HTTPS is required.`);
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '').replace(/\/models$/, '');
  const finalPath = cleanPath.endsWith('/chat/completions')
    ? cleanPath
    : `${cleanPath}/chat/completions`;
  parsed.pathname = finalPath;
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  reasoning_content?: string;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
}

interface OpenAiChatResponse {
  choices?: Array<{
    message?: {
      role?: string;
      reasoning_content?: string;
      content?: string | null;
      tool_calls?: Array<{
        id: string;
        type?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
}

function boundedOutput(output: string, budget: number) {
  if (!output.trim()) return '{"ok":false}';
  if (output.length <= budget) return output;
  let length = budget - 48;
  // Count JSON escaping in the limit, including a split Unicode pair.
  for (;;) {
    const preview = JSON.stringify({ truncated: true, preview: output.slice(0, length) });
    if (preview.length <= budget) return preview;
    length = Math.floor((length * (budget - 48)) / preview.length);
  }
}

function providerReason(message: unknown, apiKey: string) {
  if (typeof message !== 'string') return '';
  return message
    .replaceAll(apiKey, '[redacted]')
    .replace(/\b(?:bearer|basic)\s+\S+|\b(?:sk|rk|pk)-[\w.*-]+/gi, '[redacted]')
    .replace(
      /(?:api[ _-]?key|authorization|password|secret|token|key)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|\S+)/gi,
      '[redacted]',
    )
    .replace(/[\w+/=-]{32,}/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

// Only complete text exchanges may survive the turn. Never replay tool state or reasoning.
function textHistory(history: ChatMessage[]) {
  const pairs: ChatMessage[] = [];
  let question = '';
  for (const m of history) {
    if (m.role === 'user') question = m.content ?? '';
    if (question && m.role === 'assistant' && !m.tool_calls?.length && m.content?.trim()) {
      pairs.push({ role: 'user', content: question }, { role: 'assistant', content: m.content });
      question = '';
    }
  }
  // Keep long conversations append-only until the history budget is reached.
  // Drop whole exchanges without ever rewriting either side of a retained pair.
  let size = 0;
  for (let i = pairs.length - 2; i >= 0; i -= 2) {
    size += pairs[i].content!.length + pairs[i + 1].content!.length;
    if (size > 32000) return pairs.slice(i + 2);
  }
  return pairs;
}

async function fetchChatCompletion(
  endpoint: string,
  apiKey: string,
  body: Record<string, unknown>,
  timeoutMs = 25_000,
  signal?: AbortSignal,
): Promise<OpenAiChatResponse> {
  const controller = new AbortController();
  signal?.throwIfAborted();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, {once:true});
  const timer = setTimeout(() => controller.abort(new Error('BYOK request timed out')), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => null);
      const reason = providerReason(payload?.error?.message ?? payload?.message, apiKey);
      throw Error('HTTP ' + res.status + (reason ? ' ' + reason : ''));
    }
    const json = await res.json() as OpenAiChatResponse;
    if (!json?.choices?.[0]?.message) throw Error('Model returned an empty response payload.');
    return json;
  } catch (err) {
    if (signal?.aborted) throw Error('Cancelled');
    if (controller.signal.aborted) throw Error('BYOK request timed out');
    if (err instanceof TypeError) throw Error('Network or CORS');
    throw err;
  } finally {
    signal?.removeEventListener('abort', cancel);
    clearTimeout(timer);
  }
}

export async function testByokConnection(input: {
  baseUrl: string;
  model: string;
  apiKey: string;
  allowLocalhostHttp?: boolean;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; message: string }> {
  try {
    const endpoint = validateByokBaseUrl(input.baseUrl, {
      allowLocalhostHttp: input.allowLocalhostHttp,
    });
    const model = input.model.trim();
    if (!model || !input.apiKey.trim()) throw Error('Missing credentials');
    const json = await fetchChatCompletion(
      endpoint,
      input.apiKey.trim(),
      {
        model,
        messages: [
          { role: 'system', content: 'Respond concisely with "OK".' },
          { role: 'user', content: 'ping' },
        ],
        max_tokens: 16,
      },
      12_000, input.signal,
    );
    if (!json.choices?.[0]?.message) throw Error('Model returned an empty response payload.');
    return {
      ok: true,
      message: `Connected (${model})`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function runByokAgentTurn(input: {
  prompt: string;
  config: ByokConfig;
  apiKey: string;
  ctx: ToolContext;
  allowLocalhostHttp?: boolean;
  maxRounds?: number;
  history?: ChatMessage[];
  rememberQuestion?: (text: string) => void;
  lang?: 'zh' | 'en';
}): Promise<ByokTurnResult> {
  const steps: PlaybookStepLog[] = [];
  let latestProposal: ActionProposal | null = null;
  let rounds = 0;

  try {
    const endpoint = validateByokBaseUrl(input.config.baseUrl, {
      allowLocalhostHttp: input.allowLocalhostHttp,
    });
    const model = input.config.model.trim();
    if (!model || !input.apiKey.trim()) throw Error('Missing credentials');
    const maxRounds = Math.min(MAX_BYOK_ROUNDS, Math.max(1, input.maxRounds ?? MAX_BYOK_ROUNDS));
    const tools = toOpenAiTools(input.ctx.activeVersion);
    const lang = input.lang ?? currentLang();
    const question = input.prompt.trim().slice(0, 4000) + '\n\n' + (await liveContext(input.ctx, lang));
    input.rememberQuestion?.(question);
    const messages: ChatMessage[] = [
      { role: 'system', content: cityPrompt() },
      ...textHistory(input.history ?? []),
      { role: 'user', content: question },
    ];

    const plan = retrievalIntent(input.prompt, input.ctx);
    let finalReply = '';
    while (rounds < maxRounds) {
      rounds += 1;
      const resp = await fetchChatCompletion(
        endpoint,
        input.apiKey.trim(),
        {
          model,
          messages,
          tools,
          tool_choice: 'auto',
        },
        25_000,
        input.ctx.signal,
      );
      input.ctx.signal?.throwIfAborted();
      const msg = resp.choices?.[0]?.message;
      if (!msg) {
        throw new Error('Model returned an empty response payload.');
      }

      const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
      if (toolCalls.length === 0) {
        finalReply = String(msg.content ?? '').trim();
        // The provider can answer without using a tool even on a factual follow-up.
        // Never accept such guesses on recognized city lookups. Render the verified
        // result itself and record the same audit step as a provider-requested read.
        if (plan && !steps.length && finalReply) {
          const inv = await invokeCityTool(plan.id, plan.args, input.ctx);
          steps.push({
            stepIndex: 1,
            toolId: inv.toolId,
            kind: inv.kind,
            args: plan.args,
            summaryZh: inv.summaryZh,
            summaryEn: inv.summaryEn,
            impactedEntities: inv.impactedEntities,
          });
          finalReply = lang === 'zh' ? inv.summaryZh : inv.summaryEn;
          for (const chip of inv.chips ?? []) {
            if (finalReply.includes(chip[lang]))
              finalReply = finalReply.replace(chip[lang], '[[' + chip.key + ']]');
          }
          if (inv.data.latest) finalReply += ' ' + inv.rows!.map((r) => '[[' + r.key + ']]').join(' ');
          if (inv.toolId === 'trace_person_day' && inv.data.access && inv.data.schedule) {
            const badges = inv.data.access as { kind: string; clock: string }[];
            finalReply +=
              ' ' +
              badges
                .map((b) => b.clock + ' ' + (lang === 'zh' ? (b.kind === 'in' ? '签到' : '签退') : b.kind))
                .join(' · ');
          }
        }
        break;
      }

      const calls = toolCalls.map((tc, index) => ({
        id: String(tc.id || `call_${rounds}_${index}`),
        type: 'function' as const,
        function: {
          name: String(tc.function?.name ?? ''),
          arguments: String(tc.function?.arguments ?? '{}'),
        },
      }));
      messages.push({
        role: 'assistant',
        content: typeof msg.content === 'string' ? msg.content : '',
        ...(typeof msg.reasoning_content === 'string' ? { reasoning_content: msg.reasoning_content } : {}),
        tool_calls: calls,
      });

      // Keep every response, including validation failures, within a shared context budget.
      const budget = Math.max(256, Math.min(12000, Math.floor(24000 / calls.length)));
      for (const tc of calls) {
        const toolName = tc.function.name;
        let toolOutput: string;
        try {
          const parsedArgs = tc.function?.arguments ? (JSON.parse(tc.function.arguments) as unknown) : {};
          // Keep "inside there" scoped to the selected building, even when
          // the gateway supplied an unfiltered workplaces request.
          if (
            plan?.id === 'get_building_occupancy' &&
            toolName === plan.id &&
            parsedArgs &&
            typeof parsedArgs === 'object' &&
            !Array.isArray(parsedArgs)
          ) {
            if (plan.args.building || plan.args.company || String(plan.args.scope).startsWith('latest'))
              Object.assign(parsedArgs, plan.args);
          }
          const inv = await invokeCityTool(toolName, parsedArgs, input.ctx);
          steps.push({
            stepIndex: steps.length + 1,
            args: parsedArgs as Record<string, unknown>,
            toolId: inv.toolId,
            kind: inv.kind,
            summaryZh: inv.summaryZh,
            summaryEn: inv.summaryEn,
            impactedEntities: inv.impactedEntities,
          });
          if (inv.proposal) {
            if (latestProposal) await input.ctx.actionEngine.cancelProposal(latestProposal.proposalId);
            latestProposal = inv.proposal;
          }
          toolOutput = await toolMessage(input.ctx, inv, lang);
        } catch (toolErr) {
          input.ctx.signal?.throwIfAborted();
          const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr);
          steps.push({
            stepIndex: steps.length + 1,
            toolId: toolName || 'unknown',
            kind: 'read',
            summaryZh: `工具校验拒绝：${errMsg}`,
            summaryEn: `Tool validation rejected: ${errMsg}`,
            impactedEntities: [],
          });
          toolOutput = JSON.stringify({ ok: false, error: errMsg });
        }

        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: boundedOutput(toolOutput, budget),
        });
      }
    }

    if (!finalReply) {
      messages.push({role:'user',content:lang==='zh'
        ? '根据已有结果直接用简短中文回答原问题，缺少证据请说明。用 [[entity_id]] 引用每个对象，时间写成 HH:MM。不要列出数据目录、SQL 或原始表格。'
        : 'Answer the original question in concise English from the available evidence. Explain any gaps. Cite every entity with [[entity_id]] and use HH:MM. Omit schema, SQL and raw tables.'});
      const response = await fetchChatCompletion(
        endpoint,
        input.apiKey.trim(),
        { model, messages },
        25_000,
        input.ctx.signal,
      );
      input.ctx.signal?.throwIfAborted();
      finalReply = response.choices?.[0]?.message?.content?.trim() ?? '';
      if (!finalReply) {
        const last = [...steps]
          .reverse()
          .find((s) => !['describe_city_ontology_and_schema', 'query_city_sql'].includes(s.toolId));
        finalReply =
          lang === 'zh'
            ? (last?.summaryZh ?? '模型没有给出结论，请展开工具与 SQL 查看证据。')
            : (last?.summaryEn ?? 'The model gave no conclusion. Open Tools and SQL to review the evidence.');
      }
    }

    return {
      ok: true,
      replyText: finalReply,
      steps,
      proposal: latestProposal,
      rounds,
    };
  } catch (err) {
    if (latestProposal) await input.ctx.actionEngine.cancelProposal(latestProposal.proposalId);
    const reason = input.ctx.signal?.aborted ? 'Cancelled' : err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      replyText: '',
      steps,
      proposal: null,
      rounds,
      errorMessage: reason,
    };
  }
}
