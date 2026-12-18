import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  actionComparison,
  missingSources,
  sourceComparison,
  versionComparison,
  versionSnapshot,
  viewerComparison,
} from '../city/changeComparison';
import { demoLabel, liveResult, type LiveState } from '../city/briefing';
import { wikiInventory } from '../engine/cityWiki';
import { guideIndex, stops } from '../city/pageGuide';
import { renderCityPage } from '../appTemplate';
import { createCityEngine } from '../engine/cityEngine';
import { CITY_PLAYBOOKS } from '../engine/playbooks';
import { ALL_SOURCES } from '../lib/city/sources';
import { setLang } from '../i18n/runtime';
import { TestElement } from './testElement';

const engine = createCityEngine();
beforeAll(() => engine.init(), 30000);
afterAll(() => engine.close());
const initial: LiveState = {
  hr: true,
  green: 37,
  incident: 'er_congestion',
  diagnosis: null,
  execution: null,
  layer: null,
  hospital: false,
  busy: false,
};
const banned =
  /语义投影|谓词|研究抽象|不必全是|传统系统|盲猜|not just databases|without guessing|(?:node|building|edge):\d+|t=\d+|不再是|不是静态词典|no longer guessing|prov:Activity|ABox|TBox|候选 ΔS|\p{Extended_Pictographic}/iu;
function bilingual(render: () => HTMLElement | undefined, verify: (card: TestElement, zh: boolean) => void) {
  vi.stubGlobal('document', { createElement: (tag: string) => new TestElement(tag) });
  try {
    for (const lang of ['zh', 'en'] as const) {
      setLang(lang);
      const card = render() as unknown as TestElement;
      expect(card.textContent).not.toMatch(banned);
      if (lang === 'en') expect(card.textContent).not.toMatch(/\p{Script=Han}/u);
      else expect(card.textContent).toMatch(/\p{Script=Han}/u);
      verify(card, lang === 'zh');
    }
  } finally {
    vi.unstubAllGlobals();
    setLang('zh');
  }
}

it('opens only on request and steps through eight bilingual, addressable stops', () => {
  let index = guideIndex(-1, 'open');
  expect(stops.map(({ id }) => id)).toEqual([
    'overview',
    'diagnosis',
    'sandbox',
    'queries',
    'rca',
    'agent',
    'layers',
    'builder',
  ]);
  expect(stops[1].actions).toEqual(['drift', 'access']);
  expect(guideIndex(index, 'prev')).toBe(0);
  for (const [i, step] of stops.entries()) {
    expect(index).toBe(i);
    for (const lang of ['zh', 'en'] as const) {
      const html = renderCityPage(lang);
      expect(html).toContain('data-guide-layer hidden');
      const { chapter, title, body, metrics } = step[lang];
      expect(metrics).toHaveLength(
        step.id === 'rca' || step.id === 'diagnosis' ? 1 : step.id === 'agent' ? 3 : 0,
      );
      for (const value of metrics) expect(value).toMatch(/\d%? → \d/);
      expect(step.actions.length > 0).toBe(i > 0);
      setLang(lang);
      const labels = step.actions.flatMap((action) => [
        demoLabel(action, initial),
        demoLabel(action, { ...initial, incident: 'sensor_anomaly', hr: false }),
      ]);
      for (const copy of [chapter, title, body, ...metrics, ...labels]) {
        expect(copy.trim().length).toBeGreaterThanOrEqual(2);
        expect(copy).not.toMatch(banned);
        if (lang === 'en') expect(copy).not.toMatch(/\p{Script=Han}/u);
      }
      for (const selector of step.targets) {
        // The diagnosis grid mounts with the live engine after the initial page renders.
        if (step.id === 'diagnosis') {
          expect(selector).toBe('[data-concept-rca]');
          expect(html).toContain('href="#concept-rca"');
          continue;
        }
        for (const token of selector.split(' ')) {
          const needle = token.startsWith('#')
            ? 'id="' + token.slice(1) + '"'
            : token.startsWith('.')
              ? token.slice(1)
              : token.slice(1, -1);
          expect(html).toContain(needle);
        }
      }
    }
    expect(guideIndex(index, 'close')).toBe(-1);
    if (index) expect(guideIndex(index, 'prev')).toBe(i - 1);
    index = guideIndex(index, 'next');
  }
  expect(index).toBe(-1);
  expect(guideIndex(index, 'next')).toBe(-1);
  setLang('zh');
});

it.each(CITY_PLAYBOOKS)(
  'uses transaction snapshots in both languages for $id',
  async (book) => {
    const { proposal: p } = await engine.runPlaybook(book.id, {
      simTime: book.recommendedSimTime,
      sources: new Set(ALL_SOURCES),
      detail: true,
    });
    const apply = await engine.executeProposal(p!.proposalId);
    if (book.isNegativeGuardrailDemo) {
      expect(apply.auditRecord.beforeState).toEqual(apply.auditRecord.afterState);
      bilingual(
        () => actionComparison(p!, apply),
        (card, zh) => {
          expect(card.dataset.comparison).toBe('blocked');
          expect(card.textContent).toContain(zh ? '保持开放' : 'Stays open');
          expect(card.textContent).toContain(zh ? '已记录拦截原因' : 'Block logged');
        },
      );
      return;
    }
    const expected = {
      hospital_signal_opt: [
        ['25', '37'],
        ['5.4', '2.3'],
        ['6.9', '4.7'],
      ],
      stormwater_pump: [
        ['25', '90'],
        ['38', '12'],
      ],
      emergency_bypass: [['6.8', '3.5']],
      guardrail_block_hospital: [],
    }[book.id];
    const undo = await engine.undoProposal(p!.proposalId);
    expect(undo.auditRecord.beforeState).toEqual(apply.auditRecord.afterState);
    expect(undo.auditRecord.afterState).toEqual(apply.auditRecord.beforeState);
    for (const result of [apply, undo]) {
      const reverse = result === undo;
      bilingual(
        () => actionComparison(p!, result),
        (card) => {
          expect(card.dataset.comparison).toBe(reverse ? 'restored' : 'applied');
          expect(card.all('i')).toHaveLength(expected.length * 2);
          for (const [i, [from, to]] of expected.entries()) {
            expect(card.all('del')[i].textContent.startsWith(reverse ? to : from)).toBe(true);
            expect(card.all('ins')[i].textContent.startsWith(reverse ? from : to)).toBe(true);
            const widths = card
              .all('i')
              .slice(i * 2, i * 2 + 2)
              .map((e) => parseFloat(e.style.width));
            expect(widths[0] / widths[1]).toBeCloseTo(
              reverse ? Number(to) / Number(from) : Number(from) / Number(to),
            );
          }
          if (!reverse)
            expect(card.textContent).toContain(
              book.id === 'hospital_signal_opt' ? '-57%' : book.id === 'emergency_bypass' ? '-49%' : '-68%',
            );
        },
      );
    }
  },
  30000,
);

it('compares a real rejected sandbox proposal with unchanged live timing and distinguishes read-only access', async () => {
  const preview = await engine.previewAction({
    role: 'Ops',
    toolId: 'adjust_signal_timing',
    args: { intersectionId: 7, greenNsSec: 5, greenEwSec: 24 },
    simTime: CITY_PLAYBOOKS[0].recommendedSimTime,
  });
  if (!preview.authorized || preview.conforms) throw Error('Expected a blocked candidate');
  bilingual(
    () => actionComparison(preview),
    (card) => {
      expect(card.textContent).toMatch(/5 .*25 /);
      expect(card.textContent).not.toMatch(/已留痕|Block logged/);
    },
  );
  bilingual(
    () => viewerComparison('5 s'),
    (card) => expect(card.dataset.comparison).toBe('blocked'),
  );
});

it('compares the same case, time and revision against a full-coverage read', async () => {
  for (const [caseId, off, expected] of [
    ['er_congestion', 'hr', 78],
    ['footfall_surge', 'commerce', 70],
  ] as const) {
    const actual = await engine.runRootCauseAnalysis({
      caseId,
      enabledSources: new Set(ALL_SOURCES.filter((id) => id !== off)),
    });
    const full = await engine.readFullCoverage({ caseId, simTime: actual.simTime });
    expect(missingSources(actual)).toEqual([off]);
    expect(full.confidence.score).toBe(100);
    expect(actual.confidence.score).toBe(expected);
    expect(sourceComparison(full, full)).toBeUndefined();
    expect(sourceComparison({ ...full, stateRevision: full.stateRevision + 1 }, actual)).toBeUndefined();
    bilingual(
      () => sourceComparison(full, actual),
      (card) => {
        expect(card.all('ins')[0].textContent).toBe(expected + '%');
        expect(card.all('button')[0].dataset.restoreSources).toBe('');
      },
    );
  }
});

it('shows live catalog counts and diagnostic evidence in both version directions', async () => {
  const first = await versionSnapshot(engine);
  await engine.evolveToV11(0);
  const next = await versionSnapshot(engine);
  const book = CITY_PLAYBOOKS.find((b) => b.id === 'stormwater_pump')!;
  const { proposal } = await engine.runPlaybook(book.id, {
    simTime: book.recommendedSimTime,
    sources: new Set(ALL_SOURCES),
    detail: true,
  });
  const receipt = await engine.executeProposal(proposal!.proposalId);
  bilingual(
    () => actionComparison(proposal!, receipt),
    (card) => {
      expect(card.all('ins')[0].textContent).toBe('92%');
      expect(card.textContent).toContain('+67');
      expect(card.textContent).toContain('22 cm');
    },
  );
  await engine.undoProposal(proposal!.proposalId);
  await engine.switchVersion('v1.0', 0);
  const last = await versionSnapshot(engine);
  expect(first).toEqual(last);
  expect(first).toMatchObject({ sources: 9, tools: 27, depth: 'model_inference', tier: 'medium' });
  expect(next).toMatchObject({
    sources: 10,
    tools: 29,
    classes: first.classes + 2,
    depth: 'direct_observation',
    tier: 'high',
  });
  for (const [before, after] of [
    [first, next],
    [next, last],
  ])
    bilingual(
      () => versionComparison({ before, after }),
      (card) => {
        expect(card.textContent).toContain(before.version + ' → ' + after.version);
        expect(card.all('del')[2].textContent).toBe(String(before.tools));
        expect(card.all('ins')[2].textContent).toBe(String(after.tools));
      },
    );
}, 30000);

it('grounds the briefing counts and tracks real loss and recovery of access records', async () => {
  const { rows } = await engine.getPgRuntime().query<{
    n: number;
  }>(`SELECT count(distinct key)::int AS n FROM (${wikiInventory} UNION ALL SELECT key,zh,en,cls FROM gis.urban_index) inventory`, [[], false]);
  expect(rows[0].n).toBeGreaterThanOrEqual(500);
  expect(ALL_SOURCES).toHaveLength(9);
  for (const hr of [true, false, true]) {
    const diagnosis = await engine.runRootCauseAnalysis({
      caseId: 'er_congestion',
      enabledSources: new Set(ALL_SOURCES.filter((id) => hr || id !== 'hr')),
    });
    expect(diagnosis.confidence.score).toBe(hr ? 100 : 78);
    for (const lang of ['zh', 'en'] as const) {
      setLang(lang);
      const live = liveResult('rca', { ...initial, hr, diagnosis });
      const state = { ...initial, hr, conceptReport: diagnosis };
      const readout = liveResult('diagnosis', state);
      expect(demoLabel('access', state)).toBe(
        lang === 'zh'
          ? hr
            ? '模拟断开「企业与门禁」'
            : '恢复全源接入'
          : hr
            ? 'Disconnect HR & access'
            : 'Restore all sources',
      );
      for (const text of [live, readout]) {
        expect(text).toContain(hr ? '100%' : '78%');
        expect(text).toContain(hr ? '94%' : '74%');
        expect(text).not.toMatch(banned);
        if (lang === 'en') expect(text).not.toMatch(/\p{Script=Han}/u);
      }
      expect(readout).toContain(lang === 'zh' ? '急救通道延误' : 'ER delay');
      if (!hr) expect(readout).toMatch(/缺少企业与门禁|missing HR & access/i);
    }
  }
  setLang('zh');
});
it('reads the E05 candidate from the concept case independently of the 3D workbench', async () => {
  const conceptReport = await engine.runRootCauseAnalysis({ caseId: 'sensor_anomaly' });
  const diagnosis = await engine.runRootCauseAnalysis({
    caseId: 'er_congestion',
    enabledSources: new Set(ALL_SOURCES.filter((id) => id !== 'hr')),
  });
  const state = { ...initial, incident: conceptReport.caseId, conceptReport, diagnosis, hr: false };
  expect(conceptReport.candidates[0]).toMatchObject({ id: 'drift', confidence: 94 });
  try {
    for (const lang of ['zh', 'en'] as const) {
      setLang(lang);
      expect(demoLabel('drift', initial)).toBe(lang === 'zh' ? '切换 E05 漂移案例' : 'Switch to E05 drift');
      expect(demoLabel('drift', state)).toBe(lang === 'zh' ? '切回急救通道延误' : 'Back to ER delay');
      const readout = liveResult('diagnosis', state);
      expect(readout).toMatch(/E05 .*100%.*94%/);
      expect(readout).toContain(lang === 'zh' ? '硬件漂移' : 'Hardware drift');
      if (lang === 'en') expect(readout).not.toMatch(/\p{Script=Han}/u);
      expect(liveResult('rca', state)).toMatch(/78%.*74%/);
    }
  } finally {
    setLang('zh');
  }
});

it('changes the live presenter action and timing from the exact applied and restored receipts', async () => {
  const { proposal } = await engine.runPlaybook('hospital_signal_opt', {
    simTime: CITY_PLAYBOOKS[0].recommendedSimTime,
    detail: true,
    sources: new Set(ALL_SOURCES),
  });
  const receipt = await engine.executeProposal(proposal!.proposalId);
  const restored = await engine.undoProposal(proposal!.proposalId);
  expect(receipt.auditRecord.afterState).toMatchObject({ eta: 4.7, queue: 2.3 });
  expect(restored.auditRecord.afterState).toMatchObject({ eta: 6.9, queue: 5.4 });
  for (const lang of ['zh', 'en'] as const) {
    setLang(lang);
    for (const execution of [receipt, restored]) {
      const live = liveResult('agent', { ...initial, execution });
      expect(live).toContain(execution.committed ? '4.7' : '25');
      const label = demoLabel('signal', { ...initial, execution });
      expect(label).toMatch(execution.committed ? /撤回|Undo/ : /执行|Apply/);
      expect(live + label).not.toMatch(banned);
      if (lang === 'en') expect(live + label).not.toMatch(/\p{Script=Han}/u);
    }
  }
  setLang('zh');
});
