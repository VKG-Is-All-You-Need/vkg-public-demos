import { afterAll, beforeAll, expect, it } from 'vitest';
import { createCityEngine } from '../engine/cityEngine';
import { at } from '../lib/city/time';
import { Parser } from 'n3';
import { actionSpec, candidate, readConceptModel, type Sandbox } from '../city/conceptModel';
import { renderConcept, renderNavigation } from '../city/conceptShowcase';
import { CITY_PLAYBOOKS } from '../engine/playbooks';
import { diagnosisCopy } from '../city/conceptDiagnosis';
import { setLang } from '../i18n/runtime';
import { cases, type CaseId } from '../engine/cityRca';
import { actions } from '../city/actionCatalog';

const engine = createCityEngine();
const pg = engine.getPgRuntime();
beforeAll(() => engine.init(), 30000);
afterAll(() => engine.close());

const snapshot = async () =>
  (
    await pg.query(`SELECT
  (SELECT count(*) FROM ops.action_proposals) proposals,
  (SELECT count(*) FROM audit.prov_operations) audit,
  (SELECT entry_hash FROM audit.prov_operations ORDER BY seq_id DESC LIMIT 1) head,
  (SELECT value FROM audit.runtime_meta WHERE key='state_revision') revision,
  (SELECT json_agg(t ORDER BY id) FROM gis.intersections t) nodes,
  (SELECT json_agg(t ORDER BY id) FROM gis.roads t) roads,
  (SELECT json_agg(t ORDER BY intersection_id) FROM traffic.signal_phases t) phases,
  (SELECT json_agg(t ORDER BY id) FROM ops.emergency_vehicles t) vehicles,
  (SELECT json_agg(t ORDER BY entity_id,metric,sim_time) FROM ops.entity_observations_ts t
   WHERE entity_id IN ('node:7','building:10','emergency:AMB-01','edge:14')) observations`)
  ).rows[0];

it.each(['zh', 'en'] as const)('links the %s diagnosis to each live case', async (lang) => {
  setLang(lang);
  try {
    const navigation = renderNavigation(lang);
    expect(navigation).toMatch(/#concept-semantics.*#concept-rca.*#concept-kinetics/);
    const copy = diagnosisCopy();
    expect(Object.keys(copy.cases)).toEqual(Object.keys(cases));
    for (const caseId of Object.keys(copy.cases) as CaseId[]) {
      const result = await engine.runRootCauseAnalysis({ caseId });
      const labels = [
        copy.cases[caseId],
        ...result.reasoningSteps.map((s) => s[lang]),
        ...result.candidates.flatMap((c) =>
          lang === 'zh' ? [c.labelZh, c.basisZh] : [c.labelEn, c.basisEn],
        ),
      ];
      expect(labels.join(' ')).not.toMatch(/[?？]|为什么不|赋能|打通|核心价值|底层逻辑/);
      if (lang === 'en') expect(labels.join(' ')).not.toMatch(/\p{Script=Han}/u);
    }
  } finally {
    setLang('zh');
  }
});

it.each([
  ['Viewer', 37, null, null],
  ['Ops', 37, 'SignalTimingSafetyShape', 'node/7'],
  ['Ops', 5, 'SignalTimingSafetyShape', 'node/7'],
  ['Ops', 0, 'HospitalLifelineAccessShape', 'building/10'],
] as const)('runs %s preview at %i without writes', async (role, green, shape, focus) => {
  const before = await snapshot();
  expect(before).toMatchObject({ proposals: 0, audit: 0, head: null });
  const result = await engine.previewAction({
    role,
    simTime: at(0, 18, 15),
    toolId: green ? 'adjust_signal_timing' : 'close_road_corridor',
    args: green ? { intersectionId: 7, greenNsSec: green, greenEwSec: 24 } : { roadId: 14 },
  });
  expect(result.stateRevision).toBe(engine.getStateRevision());
  expect(await snapshot()).toEqual(before);
  expect(result.authorized).toBe(role === 'Ops');
  if (!result.authorized) {
    expect(result.shaclReport).toBeNull();
    expect(result.conforms).toBe(false);
    return;
  }
  expect(result.conforms).toBe(green === 37);
  const focusNode = 'https://vkg.city/entity/' + focus;
  expect(result.checks).toContainEqual({
    shape: 'https://vkg.city/ontology#' + shape,
    focusNode,
    status: green === 37 ? 'pass' : 'fail',
  });
  expect(result.checks.some((c) => c.status === 'unevaluated')).toBe(true);
  if (green) {
    expect(result.beforeState.intersection).toMatchObject({ green_ns_sec: 25 });
    expect(result.afterState.intersection).toMatchObject({ green_ns_sec: green });
  }
  if (!result.conforms)
    expect(result.shaclReport.results).toContainEqual(
      expect.objectContaining({
        focusNode,
        sourceShape: expect.stringContaining(
          green ? 'SignalGreenRangeProp' : 'HospitalMinAmbulanceRoutesProp',
        ),
      }),
    );
});

// Keep summaries, including their technical opt-in labels, but skip closed details bodies.
const visibleText = (html: string) =>
  html
    .replace(/<details[^>]*>\s*(<summary>.*?<\/summary>)[\s\S]*?<\/details>/g, '$1')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ');
const banned =
  /研究抽象|语义投影|谓词|载体|回滚事务内预检|显式闭世界|开放世界|本地演示角色策略|从传统\s*VKG|ABox|TBox|\bM[012]\b|ΔS|V⁺|𝒯|G_[DAE]|ObjectType|LinkType|ActionType|t=\d+|(?:node|edge|building):\d+|action:OP-|prov:Activity|audit\.prov_operations|\w+Shape|\w+_\w+|Authorized\(u\)/;

it.each(['zh', 'en'] as const)(
  'keeps the %s walkthrough and all four plain action specs readable',
  async (lang) => {
    const model = await readConceptModel(engine);
    const checkCopy = (html: string) => {
      const text = visibleText(html);
      expect(text).not.toMatch(banned);
      expect(html).not.toMatch(
        /不必全是|Not just databases|盲猜|传统系统|不必|不再是|不止|without guessing/i,
      );
      expect(text).toContain(
        lang === 'zh'
          ? '地图、门禁和传感器记录保留原格式'
          : 'Maps, access logs and sensor data keep their original formats',
      );
      expect(text).toContain(
        lang === 'zh'
          ? '助手会核对当时的路况、调度规则和操作记录'
          : 'The assistant checks traffic conditions, dispatch rules and the action log',
      );
      if (lang === 'en') expect(text).not.toMatch(/[\u4e00-\u9fff]/);
      expect(text).toContain(lang === 'zh' ? '动作说明' : 'Action details');
      expect(text).toContain(lang === 'zh' ? '学术参考' : 'Academic note');
      expect(text).toContain(lang === 'zh' ? '市立医院' : 'City Hospital');
      expect(text).toContain(lang === 'zh' ? '医院路口' : 'Hospital Junction');
      expect(html).toContain('V⁺ = ⟨T, M, D, F, A, R, S⟩');
      expect(html).toContain('M2 / M1 / M0');
      expect(html).not.toContain('<details open');
      expect(html).not.toContain('<div class="definitions">');
      return text;
    };
    checkCopy(renderNavigation(lang) + renderConcept(lang));
    const before = await snapshot();
    for (const { id: book } of CITY_PLAYBOOKS) {
      const state: Sandbox = { book, role: 'Ops', green: 37, spec: 'plain' };
      state.preview = await engine.previewAction(candidate(state));
      const html = renderConcept(lang, state, model);
      const copy = checkCopy(html);
      expect(html).toContain(actions[book][3]);
      expect(html.match(/<dt>/g) ?? []).toHaveLength(5);
      const tech = renderConcept(lang, { ...state, spec: 'technical' }, model);
      expect(visibleText(tech)).toContain('act:ActionType');
      expect(visibleText(tech)).toContain('Parameters:');
      if (lang === 'en') expect(tech).not.toMatch(/[\u4e00-\u9fff]/);
      switch (book) {
        case 'hospital_signal_opt':
          expect(copy).toContain(lang === 'zh' ? '周一 18:15' : 'Mon 18:15');
          expect(copy).toContain(lang === 'zh' ? '25 秒 → 37 秒' : '25 s → 37 s');
          expect(copy).toContain(lang === 'zh' ? '5.4 辆 → 2.3 辆' : '5.4 → 2.3');
          break;
        case 'emergency_bypass':
          expect(copy).toContain(lang === 'zh' ? '6.8 分钟 → 3.5 分钟' : '6.8 min → 3.5 min');
          break;
        case 'stormwater_pump':
          expect(copy).toContain('25% → 92%');
          break;
        case 'guardrail_block_hospital':
          expect(copy).toContain(lang === 'zh' ? '唯一的急救通道' : 'only ambulance route');
          break;
      }
    }
    for (const [role, green, zh, en] of [
      ['Viewer', 37, '普通访客只能查看', 'Viewers can inspect'],
      ['Ops', 5, '5 秒低于下限 15 秒', 'minimum is 15 seconds'],
      ['Ops', 55, '55 秒超过上限 50 秒', 'maximum is 50 seconds'],
    ] as const) {
      const state: Sandbox = { book: 'hospital_signal_opt', role, green, spec: 'plain' };
      state.preview = await engine.previewAction(candidate(state));
      const copy = checkCopy(renderConcept(lang, state, model));
      expect(copy).toContain(lang === 'zh' ? zh : en);
      expect(copy).toContain(lang === 'zh' ? '现场设置不变' : 'Current settings stay in place');
    }
    expect(await snapshot()).toEqual(before);
  },
);
it('renders both locales and the active graph including real ActionType triples', async () => {
  const model = await readConceptModel(engine);
  const zh = renderConcept('zh', undefined, model);
  const en = renderConcept('en', undefined, model);
  expect(en + renderNavigation('en')).not.toMatch(/[\u4e00-\u9fff]/);
  expect(zh).toContain('基于虚拟知识图谱（VKG）的城市动态本体操作层');
  expect(en).toContain('Operational Dynamic Ontology over Virtual Knowledge Graphs');
  expect(en).toContain('𝒯<sub>valid</sub>');
  for (const { id } of CITY_PLAYBOOKS) {
    const spec = actionSpec('en', id, model);
    expect(spec.yaml).toContain(actions[id][3]);
    expect(spec.turtle).toContain('act:ActionType');
    const triples = new Parser().parse(spec.turtle);
    expect(triples.find((q) => q.predicate.value.endsWith('#targets'))?.object.value).toBe(
      'https://vkg.city/entity/' + spec.target.replace(':', '/'),
    );
    expect(spec.turtle).toContain('city:responseOption');
  }
  for (const [lang, html] of [
    ['en', en],
    ['zh', zh],
  ] as const) {
    expect(html).toContain(model.stats.entities + (lang === 'zh' ? ' 个核心对象' : ' core objects'));
    expect(html).toContain(model.stats.links + (lang === 'zh' ? ' 条关联' : ' links'));
    expect(html).toContain(lang === 'zh' ? '4 项调度操作' : '4 dispatch actions');
    expect(html).toContain(lang === 'zh' ? '已记录 0 次操作' : '0 logged actions');
  }
  await expect(
    engine.previewAction({ role: 'Ops', toolId: 'close_road_corridor', args: { roadId: 999 }, simTime: 100 }),
  ).rejects.toThrow();
  const { proposal } = await engine.runPlaybook('hospital_signal_opt', {
    sources: new Set(),
    simTime: at(0, 18, 15),
    detail: true,
  });
  await engine.executeProposal(proposal!.proposalId);
  const changed = await readConceptModel(engine);
  expect(changed.stats.executions).toBe(1);
  expect(changed.stats.entities).toBeGreaterThan(model.stats.entities);
  expect(renderConcept('en', undefined, changed)).toContain('1 logged action');
  await engine.evolveToV11(at(0, 18, 15));
  const preview = await engine.previewAction({
    role: 'Ops',
    toolId: 'adjust_signal_timing',
    args: { intersectionId: 7, greenNsSec: 37, greenEwSec: 24 },
    simTime: at(0, 18, 15),
  });
  expect(preview.semanticVersion).toBe('v1.1');
  expect(preview.checks).toContainEqual(
    expect.objectContaining({
      shape: 'https://vkg.city/ontology#FloodSensorTelemetryShape',
      focusNode: 'https://vkg.city/entity/flood_sensor/FS-01',
      status: 'pass',
    }),
  );
});
