/**
 * Lightweight browser-native BYOK (Bring Your Own Key) OpenAI-compatible client
 * for `demos/city`.
 *
 * Security guarantees:
 * 1. API Key lives strictly in page memory only — NEVER written to `localStorage` or
 *    `sessionStorage`, NEVER logged, NEVER hardcoded.
 * 2. Only `{ baseUrl, model }` may be persisted in `localStorage`.
 * 3. Rejects non-HTTPS endpoints (except localhost test harness when `allowLocalhostHttp: true`).
 * 4. Passes `redirect: 'error'` on `fetch` to block open/credentialed redirects.
 * 5. Enforces max rounds (<= 6), request timeout, and strict validation of every tool name
 *    and argument through the unified Ontology Tool Registry (`invokeCityTool`).
 * 6. Action tools ONLY create pending proposals + SHACL dry-runs; commit remains strictly
 *    behind the human Approve button in the UI.
 */
import { formatTime } from '../lib/city/time';
import { observationAt } from '../lib/city/weather';
import type { ActionProposal } from './cityActions';
import { queryOperationalOverlay } from './cityQueriesPg';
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
export const MAX_BYOK_ROUNDS = 6;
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

export function isLocalhostTestAllowed(): boolean {
  if (typeof location === 'undefined') return false;
  const host = location.hostname;
  if (host === '127.0.0.1' || host === 'localhost' || host === '::1') return true;
  try {
    return new URLSearchParams(location.search).get('byokLocalTest') === '1';
  } catch {
    return false;
  }
}

export function validateByokBaseUrl(
  rawUrl: string,
  options: { allowLocalhostHttp?: boolean } = {},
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
  if (parsed.username || parsed.password) {
    throw new Error('Base URL must not contain embedded credentials.');
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  if (parsed.protocol === 'http:') {
    if (!(options.allowLocalhostHttp && isLocal)) {
      throw new Error('Only HTTPS endpoints are permitted for BYOK connections.');
    }
  } else if (parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol "${parsed.protocol}"; HTTPS is required.`);
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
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
      content?: string | null;
      tool_calls?: Array<{
        id: string;
        type?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
}

async function fetchChatCompletion(
  endpoint: string,
  apiKey: string,
  body: Record<string, unknown>,
  timeoutMs = 25_000,
): Promise<OpenAiChatResponse> {
  const controller = new AbortController();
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
      const errText = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${res.statusText}${errText ? `: ${errText.slice(0, 180)}` : ''}`);
    }
    return (await res.json()) as OpenAiChatResponse;
  } finally {
    clearTimeout(timer);
  }
}

export async function testByokConnection(input: {
  baseUrl: string;
  model: string;
  apiKey: string;
  allowLocalhostHttp?: boolean;
}): Promise<{ ok: boolean; message: string }> {
  try {
    const endpoint = validateByokBaseUrl(input.baseUrl, {
      allowLocalhostHttp: input.allowLocalhostHttp ?? isLocalhostTestAllowed(),
    });
    const model = input.model.trim() || DEFAULT_MODEL;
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
      12_000,
    );
    const content = json.choices?.[0]?.message?.content ?? 'OK';
    return {
      ok: true,
      message: `Connected (${model}): ${String(content).slice(0, 80)}`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

async function buildCompactCitySummary(ctx: ToolContext): Promise<string> {
  const overlay = await queryOperationalOverlay(ctx.pg, ctx.activeVersion);
  const weather = observationAt(ctx.simTime);
  return JSON.stringify({
    note: 'Simulated fictional urban digital twin summary (no personal PII).',
    simTime: ctx.simTime,
    clock: formatTime(ctx.simTime),
    activeVersion: overlay.activeVersion,
    stateRevision: overlay.stateRevision,
    weather: {
      condition: weather.condition,
      tempC: weather.temperature,
      precipMm: weather.precipitation,
    },
    hospital: {
      entityKey: 'building:10',
      openAmbulanceRoutes: overlay.openAmbulanceRoutes,
      lifelineRoad: 'edge:14',
    },
    pumps: overlay.drainagePumps.map((p) => ({
      id: p.id,
      status: p.status,
      powerPct: p.powerPct,
      roadId: p.targetRoadId,
    })),
    emergencyUnits: overlay.emergencyVehicles.map((e) => ({
      id: e.id,
      status: e.status,
      etaMin: e.etaMinutes,
    })),
    floodSensorsV11: overlay.floodSensors.map((s) => ({
      id: s.id,
      depthCm: s.latestDepthCm,
      thresholdCm: s.alertThresholdCm,
      status: s.status,
      pumpId: s.linkedPumpId,
    })),
  });
}

export async function runByokAgentTurn(input: {
  prompt: string;
  config: ByokConfig;
  apiKey: string;
  ctx: ToolContext;
  allowLocalhostHttp?: boolean;
  maxRounds?: number;
}): Promise<ByokTurnResult> {
  const steps: PlaybookStepLog[] = [];
  let latestProposal: ActionProposal | null = null;
  let rounds = 0;

  try {
    const endpoint = validateByokBaseUrl(input.config.baseUrl, {
      allowLocalhostHttp: input.allowLocalhostHttp ?? isLocalhostTestAllowed(),
    });
    const model = input.config.model.trim() || DEFAULT_MODEL;
    const maxRounds = Math.min(MAX_BYOK_ROUNDS, Math.max(1, input.maxRounds ?? MAX_BYOK_ROUNDS));
    const tools = toOpenAiTools(input.ctx.activeVersion);
    const citySummary = await buildCompactCitySummary(input.ctx);

    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: [
          'You are a Dynamic Ontology Urban Operations Assistant for a simulated digital twin.',
          'Always call ontology tools from the provided tool schema instead of guessing state.',
          'You can read entity Wikis, query time-series, run analytical functions, and PROPOSE guardrailed actions.',
          'You CANNOT directly commit state mutations; any action tool returns a dry-run proposal that requires human approval in the UI.',
          `Current simulated city summary: ${citySummary}`,
        ].join('\n'),
      },
      { role: 'user', content: input.prompt.trim().slice(0, 1000) },
    ];

    let finalReply = '';
    while (rounds < maxRounds) {
      rounds += 1;
      const resp = await fetchChatCompletion(endpoint, input.apiKey.trim(), {
        model,
        messages,
        tools,
        tool_choice: 'auto',
      });
      const msg = resp.choices?.[0]?.message;
      if (!msg) {
        throw new Error('Model returned an empty response payload.');
      }

      const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
      if (toolCalls.length === 0) {
        finalReply = String(msg.content ?? '').trim();
        break;
      }

      messages.push({
        role: 'assistant',
        content: msg.content ?? null,
        tool_calls: toolCalls.map((tc) => ({
          id: String(tc.id || `call_${rounds}`),
          type: 'function',
          function: {
            name: String(tc.function?.name ?? ''),
            arguments: String(tc.function?.arguments ?? '{}'),
          },
        })),
      });

      for (const tc of toolCalls) {
        const callId = String(tc.id || `call_${rounds}`);
        const toolName = String(tc.function?.name ?? '');
        let toolOutput: string;
        try {
          const parsedArgs = tc.function?.arguments
            ? (JSON.parse(tc.function.arguments) as unknown)
            : {};
          const inv = await invokeCityTool(toolName, parsedArgs, input.ctx);
          steps.push({
            stepIndex: steps.length + 1,
            toolId: inv.toolId,
            kind: inv.kind,
            summaryZh: inv.summaryZh,
            summaryEn: inv.summaryEn,
            impactedEntities: inv.impactedEntities,
          });
          if (inv.proposal) {
            latestProposal = inv.proposal;
          }
          toolOutput = JSON.stringify({
            ok: true,
            toolId: inv.toolId,
            summary: inv.summaryEn,
            data: inv.data,
          });
        } catch (toolErr) {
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
          tool_call_id: callId,
          content: toolOutput,
        });
      }
    }

    if (!finalReply) {
      finalReply =
        latestProposal
          ? `Prepared proposal ${latestProposal.proposalId} (${latestProposal.titleEn}) after ${rounds} tool round(s). Review SHACL verdict and approve in UI.`
          : `Completed ${rounds} round(s) over ${steps.length} tool call(s).`;
    }

    return {
      ok: true,
      replyText: finalReply,
      steps,
      proposal: latestProposal,
      rounds,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      replyText: '',
      steps,
      proposal: latestProposal,
      rounds,
      errorMessage: reason,
    };
  }
}
