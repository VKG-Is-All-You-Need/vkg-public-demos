import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { createCityEngine } from '../engine/cityEngine';
import { cases, classifySensor, type CaseId, type RcaResult } from '../engine/cityRca';
import { ALL_SOURCES, type SourceId } from '../lib/city/sources';
import { toolMessage } from '../engine/modelContext';
import { runBuiltin } from '../engine/builtinAssistant';
import { runByokAgentTurn } from '../engine/byokClient';
import type { PlaybookId } from '../engine/playbooks';

describe('PGlite root cause analysis', () => {
  const sources = new Set(ALL_SOURCES);
  const engine = createCityEngine({ activeSources: () => sources });
  const analyze = (caseId: CaseId, off?: SourceId) =>
    engine.runRootCauseAnalysis({ caseId, enabledSources: new Set(ALL_SOURCES.filter((id) => id !== off)) });
  const er = 'er_congestion',
    flood = 'culvert_flooding',
    sensor = 'sensor_anomaly';
  const commit = async (id: PlaybookId, caseId: CaseId) => {
    const { proposal } = await engine.runPlaybook(id, { simTime: cases[caseId].time, sources, detail: true });
    expect(proposal?.conforms).toBe(true);
    const result = await engine.executeProposal(proposal!.proposalId);
    expect(result.status).toBe('committed');
    return proposal!.proposalId;
  };
  beforeAll(() => engine.init(), 30000);
  afterAll(() => engine.close());
  it('uses peak data and does not query disconnected branches', async () => {
    const r = await analyze(er);
    expect(r.status).toBe('confirmed');
    expect(r.windowStart).toBe(64800);
    expect(r.counterfactuals.map((c) => c.delta)).toEqual([-2, -2]);
    expect(r.evidence.every((e) => e.sql.includes('$1') && e.params.length)).toBe(true);
    for (const off of ['hr', 'weather', 'iot', 'ops', 'gis', 'traffic'] as const) {
      const less = await analyze(er, off);
      expect(less.status).toBe('source_missing');
      expect(less.confidence.score).toBeLessThan(r.confidence.score);
      expect(less.evidence.some((e) => e.origin === 'missing_source' && e.sourceId === off)).toBe(true);
      expect(less.evidence.some((e) => e.sql.includes(off + '.'))).toBe(false);
      if (off === 'hr') expect(less.counterfactuals).toHaveLength(0);
    }
    expect((await engine.runRootCauseAnalysis({ caseId: er, simTime: 36000 })).status).toBe('inconclusive');
  });
  it.each(['hospital_signal_opt', 'emergency_bypass'] as const)(
    'reads commit and undo for %s',
    async (id) => {
      const before = await analyze(er);
      const proposal = await commit(id, er);
      const after = await analyze(er);
      expect(after.stateRevision).toBeGreaterThan(before.stateRevision);
      expect(after.status).toBe('mitigated');
      expect(after.nodes.at(-1)?.branchStatus).toBe('mitigated');
      await engine.undoProposal(proposal);
      const restored = await analyze(er);
      expect(restored.status).toBe('confirmed');
      expect(restored.stateRevision).toBeGreaterThan(after.stateRevision);
    },
  );
  it('separates hardware drift from a regional spike', async () => {
    const r = await analyze(sensor);
    expect(r.nodes.at(-1)?.label.en).toContain('drift');
    expect(r.nodes.some((n) => n.entityKey.startsWith('tree:'))).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/footfall_events|mobility.visits/);
    expect(classifySensor(28, 22, 27)).toBe('regional');
    expect(classifySensor(28, 22, 25)).toBe('inconclusive');
    expect((await analyze(sensor, 'weather')).nodes.at(-1)?.label.en).not.toContain('drift');
  });
  it('copies UI sources before awaiting a snapshot and isolates cached results', async () => {
    sources.delete('hr');
    const pending = engine.runRootCauseAnalysis({ caseId: er });
    sources.add('hr');
    const r = await pending;
    expect(r.status).toBe('source_missing');
    r.nodes.length = 0;
    expect((await analyze(er, 'hr')).nodes).toHaveLength(5);
    expect((await engine.runRootCauseAnalysis({ caseId: er })).status).toBe('confirmed');
  });
  it('keeps both languages available in every tool result', async () => {
    const ctx = engine.createToolContext({ simTime: 36000, sources, detail: true });
    for (const caseId of [er, flood, sensor] as const) {
      const res = await engine.invokeTool('run_root_cause_analysis', { caseId }, ctx);
      expect(res.summaryZh).toMatch(/[一-鿿]/);
      const r = res.rca!;
      const labels = [...r.nodes, ...r.evidence, ...r.edges, ...r.excludedFactors, ...r.counterfactuals].map(
        (x) => x.label.en,
      );
      expect(
        [
          res.summaryEn,
          ...labels,
          ...res.rows!.map((x) => x.en),
          ...res.chips!.map((x) => x.en),
          await toolMessage(ctx, res, 'en'),
        ].join(' '),
      ).not.toMatch(/[一-鿿]/);
    }
    await expect(
      engine.invokeTool('run_root_cause_analysis', { caseId: er, sql: 'SELECT 1' }, ctx),
    ).rejects.toThrow();
  });
  it('sends the same typed scene through local and mock BYOK with compact model context', async () => {
    const revision = engine.getStateRevision();
    const ctx = engine.createToolContext({ simTime: 36000, sources, detail: false });
    const results: RcaResult[] = [];
    ctx.scene = (command) => {
      if (command.type === 'rca') results.push(command.result);
    };
    const local = await runBuiltin('为什么医院门口这么堵？', ctx);
    expect('chips' in local && local.chips?.some((c) => c.key === 'node:7')).toBe(true);
    let content = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init) => {
        const last = JSON.parse(init.body).messages.at(-1);
        if (last.role === 'tool') content = last.content;
        const message = content
          ? { content: 'Check [[node:7]]' }
          : {
              tool_calls: [
                {
                  id: 'a',
                  function: { name: 'run_root_cause_analysis', arguments: JSON.stringify({ caseId: er }) },
                },
              ],
            };
        return Response.json({ choices: [{ message }] });
      }),
    );
    try {
      const result = await runByokAgentTurn({
        ctx,
        config: { baseUrl: 'https://example.org/v1', model: 'mock' },
        apiKey: 'mock',
        prompt: 'Why is the gate congested?',
        lang: 'en',
      });
      expect(result.ok).toBe(true);
      expect(content).toContain('[[node:7]]');
      expect(content).not.toMatch(/sql|params|SELECT|[一-鿿]/i);
      expect(results).toHaveLength(2);
      expect(results[1]).toEqual(results[0]);
      expect(engine.getStateRevision()).toBe(revision);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('upgrades indirect evidence, gates the gauge and rolls back', async () => {
    const r = await analyze(flood);
    expect(r.status).toBe('confirmed');
    expect(r.confidence.tier).toBe('medium');
    expect(r.evidence.some((e) => e.sql.includes('hydro_ext'))).toBe(false);
    await engine.evolveToV11(r.simTime);
    const direct = await analyze(flood);
    expect(direct.confidence.tier).toBe('high');
    expect(direct.nodes.at(-1)?.metric).toContain('38');
    const off = await analyze(flood, 'iot');
    expect(off.status).toBe('source_missing');
    expect(off.evidence.some((e) => e.sql.includes('hydro_ext'))).toBe(false);
    await engine.switchVersion('v1.0', r.simTime);
    expect((await analyze(flood)).confidence).toEqual(r.confidence);
  });
  it('starts with a v1.0 pump commit before hydro_ext exists', async () => {
    const fresh = createCityEngine();
    try {
      await fresh.init();
      const simTime = cases[flood].time;
      const { proposal } = await fresh.runPlaybook('stormwater_pump', { simTime, sources, detail: true });
      await fresh.executeProposal(proposal!.proposalId);
      await fresh.evolveToV11(simTime);
      const r = await fresh.runRootCauseAnalysis({ caseId: flood });
      expect(r.status).toBe('mitigated');
      expect(r.evidence.find((e) => e.branchId === 'depth')).toMatchObject({
        origin: 'direct_observation',
        valueDisplay: '12 / 22 cm',
      });
      expect(
        (await fresh.getOperationalOverlay()).floodSensors.find((f) => f.id === 'FS-01')?.latestDepthCm,
      ).toBe(12);
    } finally {
      await fresh.close();
    }
  }, 30000);
  it('keeps pump mitigation through evolution and rollback', async () => {
    const t = cases[flood].time;
    await commit('stormwater_pump', flood);
    expect((await analyze(flood)).status).toBe('mitigated');
    await engine.evolveToV11(t);
    const upgraded = await analyze(flood);
    expect(upgraded.status).toBe('mitigated');
    expect(upgraded.nodes.at(-1)?.metric).toContain('12');
    await engine.switchVersion('v1.0', t);
    expect((await analyze(flood)).status).toBe('mitigated');
  });
});
