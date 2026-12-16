import { expect, it } from 'vitest';
import { renderCityPage } from '../appTemplate';
import { stops } from '../city/briefing';
import { packs, packIds, RED } from '../engine/cityEvolutionPacks';
import { evolutionGraph } from '../city/evolutionGraph';
import { setLang } from '../i18n/runtime';
import guide from '../city/pageGuide.ts?raw';
import briefing from '../city/briefing.ts?raw';
import evolution from '../city/evolutionView.ts?raw';
import comparison from '../city/changeComparison.ts?raw';
import showcase from '../city/conceptShowcase.ts?raw';
import model from '../city/conceptModel.ts?raw';
import builderGuide from '../city/builderGuide.ts?raw';
import builder from '../city/ontologyBuilder.ts?raw';
import { stepGuide } from '../city/builderGuide';

const boilerplate =
  /正在看什么|核心价值|业务背景|安全底线|整体定位|全局实况|跨源根因|闭环执行|架构透视|现场一键演示|实时核验|绿灯时长校验|零写入|零搬库|先守住|一键赋能|洞察与能力|应急安全红线|应用演进|立刻验证效果|卸载此项|预览卸载|已应用的变化|不必全是|不再是|传统系统|盲猜|盲区|卡点|痛点|打通|赋能|设计理由|not just databases|what you’re seeing|verify live effect|preview unload/i;

// Include conditional button labels and readouts that are absent from the initial page.
it('keeps guide, showcase, comparison and evolution controls free of presentation boilerplate', () => {
  for (const source of [guide, briefing, evolution, comparison, showcase, model, builderGuide, builder]) {
    expect(source.match(boilerplate)).toBeNull();
  }
  for (const source of [guide, briefing, comparison, evolution]) expect(source).not.toContain('innerHTML');
});

it.each(['zh', 'en'] as const)('checks the %s page, tour and all four evolution previews', (lang) => {
  setLang(lang);
  try {
    const copy = [
      renderCityPage(lang).replace(/<[^>]+>/g, ''),
      ...stops.map((s) => JSON.stringify(s[lang])),
      ...packIds.flatMap((id) => [
        ...Object.values(packs[id][lang]),
        ...evolutionGraph(id, []).nodes.flatMap((node) => [node.label, node.subtitle]),
        ...packs[id].mapping.flatMap((row) => [row[lang], row.source, row.term]),
      ]),
      ...[1, 2, 3, 4, 5].flatMap((step) => {
        const { why, how, unlocked } = stepGuide(step, false);
        return [why, how, unlocked];
      }),
    ];
    for (const text of copy) {
      expect(text.match(boilerplate)).toBeNull();
      if (lang === 'en') expect(text.match(/.{0,24}\p{Script=Han}.{0,24}/gu)).toBeNull();
    }
    expect(packs[RED][lang].impactMetrics).toMatch(/15 → 20 .*22 → 15 cm/);
    expect(stops.map((s) => s[lang].metrics.length)).toEqual([0, 0, 0, 1, 3, 0, 0]);
  } finally {
    setLang('zh');
  }
});

it('shows only the ontology, mapping, shape and SQL lines each step adds, in plain ASCII', async () => {
  const { bundleDelta } = await import('../city/evolutionView');
  for (const id of packIds) {
    const delta = bundleDelta(id, []);
    expect(delta.map(([label]) => label)).toContain('SQL');
    for (const [, text] of delta) expect(text).not.toMatch(/\p{Script=Han}/u);
  }
  const er = bundleDelta('er_capacity_api', []).map(([, t]) => t).join('\n');
  expect(er).toContain('total_beds-r.occupied_beds');
  expect(er).not.toContain('receivesFrom');
  expect(bundleDelta(RED, []).find(([label]) => label === 'SHACL')?.[1]).toContain('sh:minInclusive 20');
});
