/**
 * Tool Registry, Proposal Replay/Stale-Revision Gate, and BYOK Security Suite for `demos/city`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { escapeHtml } from 'vkg-3d-layers';
import {
  BYOK_CONFIG_STORAGE_KEY,
  clearByokApiKey,
  getByokApiKey,
  loadByokConfig,
  MAX_BYOK_ROUNDS,
  runByokAgentTurn,
  saveByokConfig,
  setByokApiKey,
  validateByokBaseUrl,
} from '../engine/byokClient';
import { createCityEngine, type CityEngine } from '../engine/cityEngine';
import { renderWikiDossierHtml } from '../city/wikiView';
import { toOpenAiTools } from '../engine/toolRegistry';
import { setLang } from '../i18n/runtime';
import { ALL_SOURCES, type SourceId } from '../lib/city/sources';
import { at } from '../lib/city/time';

function installMemoryStorage(): { local: Map<string, string>; session: Map<string, string> } {
  const local = new Map<string, string>();
  const session = new Map<string, string>();
  const makeStore = (map: Map<string, string>) => ({
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: makeStore(local),
    configurable: true,
  });
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: makeStore(session),
    configurable: true,
  });
  return { local, session };
}

describe('Unified Ontology Tool Registry & BYOK security gates', () => {
  let engine: CityEngine;
  const fullSources = new Set<SourceId>(ALL_SOURCES);

  beforeAll(async () => {
    setLang('en');
    engine = createCityEngine();
    await engine.init();
  }, 30_000);

  afterAll(async () => {
    await engine.close();
  });

  beforeEach(() => {
    clearByokApiKey();
    vi.restoreAllMocks();
  });

  it('rejects unknown tools, unknown/invalid arguments, and version-gated v1.1 tools while on v1.0', async () => {
    const rush = at(0, 18, 15);
    const v10Tools = toOpenAiTools('v1.0');
    const toolNames = v10Tools.map((t) => t.function.name);

    // Commit tool MUST never be exposed to model tool schema
    expect(toolNames).not.toContain('executeProposal');
    expect(toolNames).not.toContain('evaluateFloodSensorGrid');
    expect(toolNames).not.toContain('dispatch_flood_sensor_pump');

    await expect(
      engine.invokeTool('non_existent_tool', {}, { simTime: rush, sources: fullSources, detail: true }),
    ).rejects.toThrow(/Unknown ontology tool/i);

    await expect(
      engine.invokeTool(
        'computeCongestionCascade',
        { intersectionId: 7, unexpectedInjectedField: 'drop tables' },
        { simTime: rush, sources: fullSources, detail: true },
      ),
    ).rejects.toThrow(/unexpected parameter/i);

    await expect(
      engine.invokeTool(
        'adjust_signal_timing',
        { intersectionId: 7, greenNsSec: 999, greenEwSec: 25 },
        { simTime: rush, sources: fullSources, detail: true },
      ),
    ).rejects.toThrow(/greenNsSec/i);

    await expect(
      engine.invokeTool(
        'evaluateFloodSensorGrid',
        {},
        { simTime: rush, sources: fullSources, detail: true },
      ),
    ).rejects.toThrow(/requires semantic version v1\.1/i);
  });

  it('prevents duplicate proposal execution and blocks stale stateRevision proposals', async () => {
    const rush = at(0, 18, 15);

    // Create two pending proposals anchored to the same stateRevision
    const propA = (
      await engine.invokeTool(
        'adjust_signal_timing',
        { intersectionId: 7, greenNsSec: 34, greenEwSec: 26, pedestrianClearanceSec: 10 },
        { simTime: rush, sources: fullSources, detail: true },
      )
    ).proposal!;
    const propB = (
      await engine.invokeTool(
        'dispatch_drainage_pump',
        { pumpId: 'PUMP-01', targetPowerPct: 86 },
        { simTime: rush, sources: fullSources, detail: true },
      )
    ).proposal!;

    expect(propA.stateRevision).toBe(propB.stateRevision);

    // Commit A
    const execA = await engine.executeProposal(propA.proposalId, 'Reviewer A');
    expect(execA.committed).toBe(true);

    // Duplicate replay of A MUST fail
    await expect(engine.executeProposal(propA.proposalId, 'Replay Attacker')).rejects.toThrow(
      /already consumed/i,
    );

    // Stale B anchored to older revision MUST fail
    await expect(engine.executeProposal(propB.proposalId, 'Stale Operator')).rejects.toThrow(
      /Stale stateRevision/i,
    );
  });

  it('keeps BYOK API keys strictly in memory, rejects non-HTTPS URLs, and handles redirects/HTTP errors', () => {
    const { local, session } = installMemoryStorage();

    saveByokConfig({ baseUrl: 'https://api.example.com/v1', model: 'gpt-4o-mini' });
    setByokApiKey('sk-super-secret-ephemeral-token');

    expect(getByokApiKey()).toBe('sk-super-secret-ephemeral-token');
    expect(loadByokConfig()).toEqual({ baseUrl: 'https://api.example.com/v1', model: 'gpt-4o-mini' });

    const serializedLocal = JSON.stringify([...local.entries()]);
    const serializedSession = JSON.stringify([...session.entries()]);
    expect(serializedLocal).not.toContain('sk-super-secret');
    expect(serializedSession).not.toContain('sk-super-secret');
    expect(local.has(BYOK_CONFIG_STORAGE_KEY)).toBe(true);

    expect(() =>
      validateByokBaseUrl('http://api.example.com/v1', { allowLocalhostHttp: false }),
    ).toThrow(/HTTPS/i);
    expect(() =>
      validateByokBaseUrl('http://api.example.com/v1', { allowLocalhostHttp: true }),
    ).toThrow(/HTTPS/i);
    expect(validateByokBaseUrl('http://127.0.0.1:41234/v1', { allowLocalhostHttp: true })).toBe(
      'http://127.0.0.1:41234/v1/chat/completions',
    );
  });

  it('uses redirect:error, caps rounds at MAX_BYOK_ROUNDS, never auto-commits, and handles model XSS text safely', async () => {
    const rush = at(0, 18, 15);
    const pg = engine.getPgRuntime();
    const beforeNotes = await pg.query<{ cnt: number }>(
      'SELECT COUNT(*)::INTEGER AS cnt FROM ops.entity_notes',
    );

    // 1. Verify fetch enforces redirect:'error' and catches HTTP errors cleanly
    const errorFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect(init?.redirect).toBe('error');
      return new Response('Unauthorized', { status: 401 });
    });
    vi.stubGlobal('fetch', errorFetch);

    const errTurn = await runByokAgentTurn({
      prompt: 'Inspect hospital intersection queue',
      config: { baseUrl: 'https://api.example.com/v1', model: 'test-model' },
      apiKey: 'sk-test-123',
      ctx: engine.createToolContext({ simTime: rush, sources: fullSources, detail: true }),
    });
    expect(errTurn.ok).toBe(false);
    expect(errTurn.errorMessage).toContain('401');

    // 2. Model proposes action + returns malicious HTML/script payload, never commits without human click
    let callNum = 0;
    const xssPayload = '<script>window.__XSS=1</script><img src=x onerror="window.__XSS=2">Optimize signal!';
    const toolLoopFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect(init?.redirect).toBe('error');
      callNum += 1;
      if (callNum === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'tc_1',
                      type: 'function',
                      function: {
                        name: 'computeCongestionCascade',
                        arguments: JSON.stringify({ intersectionId: 7 }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (callNum === 2) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'tc_2',
                      type: 'function',
                      function: {
                        name: 'adjust_signal_timing',
                        arguments: JSON.stringify({
                          intersectionId: 7,
                          greenNsSec: 38,
                          greenEwSec: 22,
                          pedestrianClearanceSec: 10,
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: xssPayload,
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', toolLoopFetch);

    const revBefore = engine.getStateRevision();
    const okTurn = await runByokAgentTurn({
      prompt: 'Check node 7 congestion and propose green boost',
      config: { baseUrl: 'https://api.example.com/v1', model: 'test-model' },
      apiKey: 'sk-test-123',
      ctx: engine.createToolContext({ simTime: rush, sources: fullSources, detail: true }),
    });

    expect(okTurn.ok).toBe(true);
    expect(okTurn.rounds).toBeLessThanOrEqual(MAX_BYOK_ROUNDS);
    expect(okTurn.proposal).not.toBeNull();
    expect(okTurn.proposal?.status).toBe('pending');
    // Unapproved BYOK turn MUST NOT mutate stateRevision or entity notes
    expect(engine.getStateRevision()).toBe(revBefore);
    const afterNotes = await pg.query<{ cnt: number }>(
      'SELECT COUNT(*)::INTEGER AS cnt FROM ops.entity_notes',
    );
    expect(afterNotes.rows[0].cnt).toBe(beforeNotes.rows[0].cnt);

    // 3. Even if model text reaches Entity Wiki or HTML escaping, <script>/<img> are neutralized
    expect(escapeHtml(okTurn.replyText)).not.toContain('<script>');
    expect(escapeHtml(okTurn.replyText)).not.toContain('<img ');
    const wiki = await engine.getEntityWiki('node:7', {
      simTime: rush,
      sources: fullSources,
      detail: true,
    });
    wiki.notes.unshift({
      noteId: 'NOTE-XSS-CHECK',
      authorType: 'agent_note',
      authorLabel: xssPayload,
      simTime: rush,
      semanticVersion: 'v1.0',
      auditId: null,
      status: 'agent_note',
      titleZh: xssPayload,
      titleEn: xssPayload,
      bodyZh: xssPayload,
      bodyEn: xssPayload,
      deltaSummaryZh: '',
      deltaSummaryEn: '',
      createdAt: new Date().toISOString(),
      entryHash: null,
      prevHash: null,
      executedSql: null,
    });
    const renderedWiki = renderWikiDossierHtml(wiki, {
      simTime: rush,
      collapsed: false,
      canBack: false,
      canForward: false,
    });
    expect(renderedWiki).not.toContain('<script>');
    expect(renderedWiki).not.toContain('<img ');
    expect(renderedWiki).toContain('&#60;script&#62;');

    // 4. Max rounds cap holds even if model continuously requests tools forever
    const infiniteToolFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'loop_tc',
                    type: 'function',
                    function: {
                      name: 'computeCongestionCascade',
                      arguments: JSON.stringify({ intersectionId: 7 }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', infiniteToolFetch);

    const cappedTurn = await runByokAgentTurn({
      prompt: 'Loop test',
      config: { baseUrl: 'https://api.example.com/v1', model: 'test-model' },
      apiKey: 'sk-test-123',
      ctx: engine.createToolContext({ simTime: rush, sources: fullSources, detail: true }),
    });
    expect(cappedTurn.ok).toBe(true);
    expect(cappedTurn.rounds).toBe(MAX_BYOK_ROUNDS);
  }, 20_000);
});
