import { cases, type CaseId, type RcaNode, type RcaResult, type RcaEvidence } from '../engine/cityRca';
import { currentLang, tr } from '../i18n/runtime';
import { formatDayTime, formatTime } from '../lib/city/time';
import { sourceById } from '../lib/city/sources';
import { element as el } from './chatMarkdown';

const status = (value: RcaNode['branchStatus']) =>
  ({
    confirmed: tr('已确认', 'Confirmed'),
    mitigated: tr('已缓解', 'Mitigated'),
    inconclusive: tr('待核实', 'Inconclusive'),
    ruled_out: tr('已排除', 'Ruled out'),
    source_missing: tr('数据源缺失', 'Source missing'),
  })[value];

export function observation(r: RcaResult) {
  if (r.caseId !== 'culvert_flooding') return r.ontologyVersion;
  const depth = r.evidence.find((e) => e.branchId === 'depth');
  const label =
    depth?.origin === 'model_inference' && depth.valueDisplay !== '—'
      ? tr('间接推演', 'Indirect estimate')
      : depth?.origin === 'direct_observation' && depth.valueDisplay !== '—'
        ? tr('模拟传感器直读', 'Simulated gauge')
        : tr('无水位读数', 'No reading');
  return r.ontologyVersion + ' · ' + label;
}
export function proofEntry(e: RcaEvidence) {
  const section = el('section', undefined, 'rca-proof');
  const origin = {
    model_inference: tr('间接推演', 'Model inference'),
    direct_observation: tr('直接观测', 'Direct observation'),
    counterfactual: tr('反事实推演', 'Counterfactual'),
    missing_source: tr('数据源未连接', 'Disconnected'),
  }[e.origin];
  section.append(
    el('strong', e.label[currentLang()]),
    el('p', [e.sourceId.toUpperCase(), origin, e.sql && formatTime(e.sampledAt)].filter(Boolean).join(' · ')),
  );
  if (e.sql) section.append(el('code', e.valueDisplay), el('pre', e.sql + '\n' + JSON.stringify(e.params)));
  return section;
}

export function handoff(r: RcaResult) {
  const wrap = el('div', undefined, 'rca-actions');
  for (const id of r.recommendedPlaybooks) {
    const button = el(
      'button',
      id === 'emergency_bypass' ? tr('急救绿色通道', 'Emergency bypass') : tr('转入处置', 'Review action'),
    );
    button.dataset.rcaPlaybook = id;
    button.dataset.simTime = String(r.recommendedSimTime);
    wrap.append(button);
  }
  if (r.caseId === 'footfall_surge') {
    const cafe = el('button', tr('查看拾光咖啡百科 ↗', 'Open café Wiki ↗'));
    cafe.dataset.wikiJump = 'merchant:shiguang_cafe';
    const counter = el('button', tr('查看客流计 S01 ↗', 'Open S01 Wiki ↗'));
    counter.dataset.wikiJump = 'sensor:S01';
    wrap.append(cafe, counter);
  } else if (!r.recommendedPlaybooks.length) {
    const button = el('button', tr('查看 E05 百科 ↗', 'Open E05 Wiki ↗'));
    button.dataset.wikiJump = 'sensor:E05';
    wrap.append(button);
  }
  return wrap;
}
function chip(n: RcaNode) {
  const button = el('button', n.name[currentLang()] + ' ↗', 'rca-chip');
  button.dataset.wikiJump = n.entityKey;
  return button;
}
function drawer(label: string, key: string, open: Set<string>) {
  const details = el('details');
  details.dataset.rcaDrawer = key;
  details.open = open.has(key);
  details.append(el('summary', label));
  return details;
}

export function candidateRanking(r: RcaResult, compact = false) {
  const lang = currentLang();
  const tags = {
    root: tr('首要根因', 'Primary'),
    cascade: tr('级联影响', 'Cascade'),
    ruled_out: tr('已排除', 'Ruled out'),
    degraded: tr('缺源降级', 'Missing data'),
    unverified: tr('待核实', 'Unverified'),
    mitigated: tr('已缓解', 'Mitigated'),
  };
  const card = el('section', undefined, 'rca-ranking');
  const heading = el(
    'h3',
    tr('候选根因置信度排序', compact ? 'Candidate Ranking' : 'Candidate Root-Cause Ranking'),
  );
  heading.title = tr(
    '分数反映各项假设获得的证据支持程度，各项之和无需等于 100%。',
    'Scores reflect evidence for each hypothesis and need not add up to 100%.',
  );
  const list = el('ol');
  for (const [i, c] of r.candidates.entries()) {
    const row = el('li');
    row.dataset.candidate = c.id;
    row.dataset.rankRole = c.role;
    const label = lang === 'zh' ? c.labelZh : c.labelEn;
    const basis = lang === 'zh' ? c.basisZh : c.basisEn;
    const bar = el('div', undefined, 'rank-track');
    const fill = el('div');
    fill.style.width = c.confidence + '%';
    bar.append(fill);
    row.append(
      el('span', '#' + (i + 1)),
      el('strong', label),
      el('span', tags[c.role], 'rank-tag'),
      el('b', c.confidence + '%'),
      bar,
    );
    if (compact) row.title = basis;
    else row.append(el('p', basis));
    list.append(row);
  }
  card.append(heading, list);
  return card;
}

export function renderRca(pane: HTMLElement, id: CaseId, r: RcaResult | null, error = false) {
  const lang = currentLang();
  const open = new Set(
    [...pane.querySelectorAll<HTMLDetailsElement>('details[open]')].map((d) => d.dataset.rcaDrawer!),
  );
  const options = el('div', undefined, 'rca-options');
  for (const key of Object.keys(cases) as CaseId[]) {
    const button = el('button');
    button.append(el('strong', cases[key].short[lang]), el('span', cases[key].subtitle[lang]));
    button.dataset.rcaCase = key;
    button.setAttribute('aria-pressed', String(id === key));
    options.append(button);
  }
  pane.replaceChildren(options);
  if (!r) {
    pane.append(
      el(
        'p',
        error
          ? tr('未能读取证据', 'Evidence unavailable')
          : tr('正在核对观测记录…', 'Checking observations…'),
      ),
    );
    return;
  }
  const head = el('header', undefined, 'rca-header');
  head.dataset.rcaStatus = r.status;
  head.append(
    el('h3', cases[id].title[lang]),
    el('p', formatDayTime(r.windowStart) + '–' + formatTime(r.windowEnd) + ' · ' + observation(r)),
  );
  const badges = el('div', undefined, 'rca-badges');
  const tier = { high: tr('高置信度', 'High'), medium: tr('中置信度', 'Medium'), low: tr('证据不足', 'Low') }[
    r.confidence.tier
  ];
  const score = el('strong', tier + ' ' + r.confidence.score + '%');
  score.dataset.rcaConfidence = String(r.confidence.score);
  score.title = r.confidence.earnedWeight + ' / ' + r.confidence.maxWeight;
  badges.append(score, el('span', status(r.status)));
  const coverage = el('div', undefined, 'rca-coverage');
  for (const src of r.sourceCoverage.filter((s) => s.participates)) {
    const pill = el('span', src.sourceId.toUpperCase() + (src.active ? '' : ' ×'));
    pill.title = sourceById.get(src.sourceId)!.name;
    pill.dataset.active = String(src.active);
    coverage.append(pill);
  }
  head.append(badges, coverage);
  const story = el('section', undefined, 'rca-story');
  story.append(el('strong', tr('背景与来龙去脉', 'Incident story')), el('p', r.story[lang]));
  pane.append(head, candidateRanking(r, true), story);
  const chain = el('ol', undefined, 'rca-chain');
  for (const n of r.nodes) {
    const step = el('li');
    step.dataset.role = n.role;
    step.dataset.branch = n.branchStatus;
    const row = el('div');
    row.append(el('b', String(n.step)));
    if (n.entityKey) row.append(chip(n));
    else row.append(el('span', n.name[lang]));
    row.append(el('span', n.roleLabel[lang], 'rca-role'), el('span', n.metricLabel[lang], 'rca-metric'));
    step.append(row, el('p', n.explanation[lang]));
    const cf = r.counterfactuals.find((c) => c.branchId === n.id);
    if (cf) step.append(el('small', cf.explanation[lang]));
    chain.append(step);
  }
  pane.append(chain);
  const excluded = drawer(tr('已排除干扰项', 'Ruled-Out Factors'), 'excluded', open);
  for (const n of r.excludedFactors) {
    const line = el('p');
    line.append(
      el('strong', n.label[lang] + ' · ' + status(n.branchStatus)),
      el('br'),
      n.explanation[lang] + ' ',
    );
    if (n.entityKey) line.append(chip(n));
    excluded.append(line);
  }
  if (!r.excludedFactors.length) excluded.append(el('p', tr('证据不足', 'Insufficient evidence')));
  const proof = drawer(tr('SQL 证据与参数', 'SQL Evidence'), 'sql', open);
  proof.append(...r.evidence.map(proofEntry));
  pane.append(excluded, proof, handoff(r));
  if (id === 'culvert_flooding' && r.ontologyVersion === 'v1.0') {
    const evolve = el('button', tr('演进至 v1.1 接入 FS-01 →', 'Connect FS-01 in v1.1 →'), 'rca-evolve');
    evolve.dataset.rcaEvolve = '';
    pane.append(evolve);
  }
}
