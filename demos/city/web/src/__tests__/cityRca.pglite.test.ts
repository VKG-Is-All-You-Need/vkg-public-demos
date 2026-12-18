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
    sensor = 'sensor_anomaly',
    cafe = 'footfall_surge';
  const commit = async (id: PlaybookId, caseId: CaseId) => {
    const { proposal } = await engine.runPlaybook(id, { simTime: cases[caseId].time, sources, detail: true });
    expect(proposal?.conforms).toBe(true);
    const result = await engine.executeProposal(proposal!.proposalId);
    expect(result.status).toBe('committed');
    return proposal!.proposalId;
  };
  beforeAll(() => engine.init(), 30000);
  afterAll(() => engine.close());
  it.each([er, flood, sensor, cafe] as const)('ranks three bilingual hypotheses for %s', async (id) => {
    const { candidates, reasoningSteps } = await analyze(id);
    expect(candidates).toHaveLength(3);
    expect(new Set(candidates.map((c) => c.id)).size).toBe(3);
    expect(candidates[0].role).toBe('root');
    expect(candidates.some((c) => c.role === 'ruled_out')).toBe(true);
    expect(reasoningSteps.length).toBeGreaterThanOrEqual(3);
    expect(reasoningSteps.length).toBeLessThanOrEqual(4);
    for (const [index, c] of candidates.entries()) {
      expect(c.confidence).toBeGreaterThanOrEqual(0);
      expect(c.confidence).toBeLessThanOrEqual(candidates[index - 1]?.confidence ?? 100);
      expect(c.labelZh).toMatch(/\p{Script=Han}/u);
      expect(c.basisZh).toMatch(/\p{Script=Han}/u);
      expect(c.labelEn).toMatch(/[a-z]/);
      expect(c.basisEn).toMatch(/[a-z]/);
      expect(c.labelEn + c.basisEn).not.toMatch(/[\p{Script=Han}\u3001-\u303f\uff01-\uff60]/u);
    }
    for (const step of reasoningSteps) {
      expect(step.zh).toMatch(/。$/);
      expect(step.en).toMatch(/\.$/);
      expect(step.en).not.toMatch(/[\p{Script=Han}\u3001-\u303f\uff01-\uff60]/u);
    }
  });
  it.each([
    [er, 'hr', 78],
    [cafe, 'commerce', 70],
  ] as const)('recomputes and restores %s rankings when %s changes', async (caseId, source, expected) => {
    const full = await analyze(caseId);
    const off = await analyze(caseId, source);
    expect(off.confidence.score).toBe(expected);
    expect(off.candidates[0]).toMatchObject({ id: full.candidates[0].id, role: 'degraded' });
    expect(off.candidates[0].confidence).toBeLessThan(full.candidates[0].confidence);
    expect(off.candidates[0].basisEn).toContain('offline');
    if (source === 'hr') {
      expect(off.candidates[0].labelZh).not.toContain('集中离场');
      expect(off.candidates[0].labelEn).toContain('unverified');
    }
    if (source === 'commerce')
      expect(off.candidates.find((c) => c.id === 'miscount')?.role).toBe('unverified');
    expect((await analyze(caseId)).candidates).toEqual(full.candidates);
  });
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
      expect(after.story.zh).toContain(id === 'hospital_signal_opt' ? '4.7 分钟' : '绿色通道');
      expect(after.story.en).not.toContain('6.9 minutes');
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
  it('uses one S01 counter slot and separate POS, arrivals, GIS and weather evidence', async () => {
    const r = await analyze(cafe);
    expect(r).toMatchObject({
      status: 'confirmed',
      dayIdx: 0,
      simTime: 30600,
      windowStart: 27000,
      windowEnd: 30600,
      recommendedPlaybooks: [],
    });
    expect(
      r.sourceCoverage
        .filter((x) => x.participates)
        .map((x) => x.sourceId)
        .sort(),
    ).toEqual(['commerce', 'gis', 'hr', 'iot', 'weather']);
    expect(r.evidence.filter((e) => e.sourceId === 'iot')).toHaveLength(1);
    const sql = r.evidence.map((e) => e.sql).join(' ');
    expect(sql).not.toMatch(/mobility\.visits|footfall_hourly/);
    for (const table of [
      'iot.footfall_events',
      'commerce.member_purchases',
      'commerce.shops',
      'hr.companies',
      'hr.access_events',
      'weather.observations',
      'gis.buildings',
    ])
      expect(sql).toContain(table);
    const values = Object.fromEntries(r.evidence.map((e) => [e.branchId, e.valueDisplay]));
    expect(values.entries).toContain('52 / 9 · 30 min 28 · Σ 61');
    expect(values.arrivals).toBe('1 · 08:00–08:30');
    expect(values.pos).toContain('30 min 2 / 1 · 1 h 3');
    expect(values.weather).toBe('17.6 °C · 0 mm');
    expect(r.story.zh).toContain('真实早高峰');
    expect(r.excludedFactors.every((n) => n.branchStatus === 'ruled_out')).toBe(true);
    for (const off of ['commerce', 'hr', 'iot', 'weather', 'gis'] as const) {
      const less = await analyze(cafe, off);
      expect(less.status).toBe('source_missing');
      expect(less.story.zh).toContain('已断开');
      expect(less.story.en).toContain('offline');
      expect(less.confidence.score).toBeLessThan(r.confidence.score);
      expect(less.evidence.some((e) => e.sql.includes(off + '.'))).toBe(false);
      expect(less.evidence.find((e) => e.sourceId === off)?.origin).toBe('missing_source');
      if (off === 'commerce' || off === 'hr')
        expect(less.nodes.some((n) => n.branchStatus === 'source_missing')).toBe(true);
      if (off === 'commerce') {
        expect(less.story.zh).toContain('无法排除 S01 误报');
        expect(less.story.en).toContain('miscount remains possible');
        expect(less.story.zh).not.toContain('收银印证');
        expect(less.confidence.score).toBe(70);
      }
      if (off === 'hr') expect(less.story.zh).toContain('无法核实通勤');
      if (off === 'iot') expect(less.story.en).not.toContain('52 entries');
    }
    const quiet = await engine.runRootCauseAnalysis({ caseId: cafe, simTime: 43200 });
    expect(quiet.status).toBe('inconclusive');
    expect(quiet.story.zh).not.toContain('真实早高峰');
    expect((await engine.runRootCauseAnalysis({ caseId: cafe, simTime: 30660 })).windowEnd).toBe(30660);
  });
  it('uses live incident facts and names the missing evidence', async () => {
    const r = await analyze(er);
    expect(r.story.zh).toMatch(/18:15.*6\.9.*5 分钟.*7 次.*25 秒/);
    expect((await analyze(er, 'hr')).story.zh).not.toContain('7 次');
    expect((await analyze(er, 'hr')).story.zh).toMatch(/25 秒.*企业与门禁已断开/);
    expect((await analyze(flood)).story.zh).toMatch(/2\.3 mm.*2\.6 m.*25%.*38 cm.*22 cm.*16 cm/);
    expect((await analyze(sensor)).story.zh).toMatch(/27\.6.*39%.*22\.0.*22\.9.*29 棵行道树.*单点硬件漂移/);
    expect((await analyze(sensor, 'iot')).story.en).not.toMatch(/27\.6|22\.9/);
    expect((await analyze(sensor, 'weather')).story.zh).not.toMatch(/22\.0|判定为/);
    expect((await analyze(sensor, 'gis')).story.zh).not.toContain('29 棵');
    for (const caseId of [er, flood, sensor, cafe] as const) {
      const missing = await engine.runRootCauseAnalysis({ caseId, enabledSources: new Set() });
      expect(missing.confidence.score).toBe(0);
      expect(missing.candidates.every((c) => c.confidence === 0 && c.role !== 'root')).toBe(true);
      expect(missing.story.en).not.toMatch(/[一-鿿]/);
      expect(missing.evidence.every((e) => !e.sql)).toBe(true);
    }
  });
  it('keeps both languages available in every tool result', async () => {
    const ctx = engine.createToolContext({ simTime: 36000, sources, detail: true });
    for (const caseId of [er, flood, sensor, cafe] as const) {
      const res = await engine.invokeTool('run_root_cause_analysis', { caseId }, ctx);
      expect(res.summaryZh).toMatch(/[一-鿿]/);
      const r = res.rca!;
      for (const label of [
        r.story,
        ...r.nodes.flatMap((n) => [n.explanation, n.metricLabel, n.roleLabel]),
        ...r.excludedFactors.map((n) => n.explanation),
        ...r.counterfactuals.map((c) => c.explanation),
      ]) {
        expect(label.zh).toBeTruthy();
        expect(label.en).toBeTruthy();
        expect(label.en).not.toMatch(/[一-鿿]/);
      }
      expect(res.summaryZh).toContain(r.story.zh);
      expect(res.summaryEn).toContain(r.story.en);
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
  it.each([
    [er, '为什么医院门口这么堵？', 'node:7'],
    [cafe, '拾光咖啡为什么人这么多？', 'sensor:S01'],
  ] as const)(
    'sends the same %s scene through local and mock BYOK with compact context',
    async (caseId, question, entity) => {
      const revision = engine.getStateRevision();
      const ctx = engine.createToolContext({ simTime: 36000, sources, detail: false });
      const results: RcaResult[] = [];
      ctx.scene = (command) => {
        if (command.type === 'rca') results.push(command.result);
      };
      const local = await runBuiltin(question, ctx);
      expect('chips' in local && local.chips?.some((c) => c.key === entity)).toBe(true);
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
                    function: { name: 'run_root_cause_analysis', arguments: JSON.stringify({ caseId }) },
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
          prompt: question,
          lang: 'en',
        });
        expect(result.ok).toBe(true);
        expect(content).toContain('[[' + entity + ']]');
        expect(JSON.parse(content).story).toEqual(results[0].story.en);
        expect(content).not.toMatch(/sql|params|SELECT|[一-鿿]/i);
        expect(results).toHaveLength(2);
        expect(results[1]).toEqual(results[0]);
        expect(engine.getStateRevision()).toBe(revision);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );
  it('upgrades indirect evidence, gates the gauge and rolls back', async () => {
    const r = await analyze(flood);
    expect(r.status).toBe('confirmed');
    expect(r.confidence.tier).toBe('medium');
    expect(r.evidence.some((e) => e.sql.includes('hydro_ext'))).toBe(false);
    await engine.evolveToV11(r.simTime);
    const direct = await analyze(flood);
    expect(direct.confidence.tier).toBe('high');
    expect(direct.candidates[0].confidence).toBeGreaterThan(r.candidates[0].confidence);
    const dry = await analyze(flood, 'weather');
    expect(dry.candidates[0].confidence).toBeLessThan(direct.candidates[0].confidence);
    expect(dry.candidates.find((c) => c.id === 'false_alarm')?.role).toBe('unverified');
    expect(direct.story.zh).toContain('FS-01 直测水深 38 cm');
    expect(
      engine.listTools().find((t) => t.toolId === 'run_root_cause_analysis')?.parametersSchema.properties
        .caseId,
    ).toMatchObject({ enum: Object.keys(cases) });
    expect((await analyze(cafe)).status).toBe('confirmed');
    expect(direct.nodes.at(-1)?.metric).toContain('38');
    const off = await analyze(flood, 'iot');
    expect(off.status).toBe('source_missing');
    expect(off.candidates[0].confidence).toBeLessThan(direct.candidates[0].confidence);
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
      expect(r.story.zh).toContain('12 cm');
      expect(r.story.zh).not.toContain('38 cm');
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
