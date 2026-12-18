import type { CityEngine } from '../engine/cityEngine';
import type { CaseId, RcaNode, RcaResult } from '../engine/cityRca';
import { cases } from '../engine/rcaCases';
import { currentLang, tr } from '../i18n/runtime';
import { sourceById, type SourceId } from '../lib/city/sources';
import { formatDayTime } from '../lib/city/time';
import { element as el } from './chatMarkdown';
import { candidateRanking } from './rcaView';

export interface DiagnosisControls {
  toggleSource(id: SourceId): void;
  inspect(id: CaseId): void;
}

export function diagnosisCopy() {
  return {
    eyebrow: tr('跨源根因诊断', 'ROOT-CAUSE DIAGNOSIS'),
    title: tr(
      '基于跨源证据链的根因定位与置信度量化',
      'Cross-Source Root-Cause Localization and Confidence Quantification',
    ),
    lead: tr(
      '系统按实体间的关系类型追溯不同来源的观测记录，区分首要根因、级联影响和传感器误报。上游数据源断开时，系统根据剩余证据重新计算置信度。',
      'The system follows typed links between entities to compare observations across sources and distinguish root causes from downstream effects and sensor errors. If a feed goes offline, it recalculates confidence from the remaining evidence.',
    ),
    cases: {
      er_congestion: tr('急救通道延误', 'Ambulance delay'),
      culvert_flooding: tr('下穿涵洞积水', 'Underpass flooding'),
      sensor_anomaly: tr('传感器硬件漂移', 'Sensor drift'),
      footfall_surge: tr('商圈客流高峰', 'Footfall peak'),
    },
    legend: {
      root: tr('根因', 'Root cause'),
      cascade: tr('级联影响', 'Cascade'),
      baseline: tr('对照排除', 'Control'),
      missing: tr('缺源虚线', 'Missing feed'),
    },
    graph: tr('因果依赖传播图', 'Causal dependencies'),
    chain: tr('跨源证据推理链', 'Cross-Source Reasoning Chain'),
    confidence: tr('综合证据置信度', 'Overall confidence'),
    inspect: tr('在三维运行态中追踪 ↗', 'Inspect in 3D runtime ↗'),
  };
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

// The two corridor graphs converge on the road. In the comparison graphs
// three independent observations point to the same monitored entity.
const layouts: Record<CaseId, Record<string, [number, number]>> = {
  er_congestion: { exits: [88, 61], signal: [88, 199], road: [290, 130], queue: [492, 61], eta: [492, 199] },
  culvert_flooding: { rain: [88, 61], pump: [88, 199], road: [290, 130], depth: [492, 130] },
  sensor_anomaly: { station: [147, 44], neighbors: [147, 130], trees: [147, 216], target: [433, 130] },
  footfall_surge: { arrivals: [147, 44], weather: [147, 130], pos: [147, 216], entries: [433, 130] },
};
const metrics: Record<CaseId, string[]> = {
  er_congestion: ['eta', 'signal', 'queue'],
  culvert_flooding: ['rain', 'pump', 'depth'],
  sensor_anomaly: ['target', 'station', 'neighbors'],
  footfall_surge: ['entries', 'pos', 'arrivals'],
};
function tone(n: RcaNode) {
  if (n.branchStatus === 'source_missing') return 'missing';
  if (n.branchStatus !== 'confirmed') return 'baseline';
  if (n.role === 'root_cause') return 'root';
  return n.role === 'baseline' || n.role === 'corroboration' ? 'baseline' : 'cascade';
}

function graph(r: RcaResult, title: string) {
  const lang = currentLang();
  const chart = svg('svg', { viewBox: '0 0 580 260', role: 'img', 'aria-label': title });
  const layout = layouts[r.caseId];
  for (const edge of r.edges) {
    const [x, y] = layout[edge.fromNodeId],
      [u, v] = layout[edge.toNodeId];
    const vertical = x === u;
    const end = vertical ? v - 37 : u - 88;
    const port = v + Math.sign(y - v) * 18;
    const path = vertical
      ? `M${x} ${y + 35}V${end}`
      : `M${x + 86} ${y} C${(x + u) / 2} ${y} ${(x + u) / 2} ${port} ${end} ${port}`;
    const group = svg('g', {
      'data-tone':
        edge.status === 'source_missing' ? 'missing' : tone(r.nodes.find((n) => n.id === edge.fromNodeId)!),
    });
    group.append(
      svg('path', { d: path, fill: 'none', stroke: 'currentColor', 'stroke-width': 2 }),
      svg('path', {
        d: 'M-8 -5L0 0L-8 5Z',
        fill: 'currentColor',
        transform: vertical ? `translate(${x} ${end}) rotate(90)` : `translate(${end} ${port})`,
      }),
    );
    chart.append(group);
  }
  for (const n of r.nodes) {
    const [x, y] = layout[n.id];
    const group = svg('g', { 'data-tone': tone(n), transform: `translate(${x} ${y})` });
    const name = svg('text', { y: -5 });
    name.textContent = n.name[lang];
    const caption = svg('text', { y: 18 });
    caption.textContent =
      n.branchStatus === 'confirmed' && n.id !== 'target' ? n.label[lang] : n.roleLabel[lang];
    group.append(svg('rect', { x: -86, y: -35, width: 172, height: 70, rx: 10 }), name, caption);
    chart.append(group);
  }
  return chart;
}

function resultView(r: RcaResult, controls: DiagnosisControls) {
  const lang = currentLang();
  const copy = diagnosisCopy();
  const left = el('article');
  const title = el('header');
  title.append(el('h3', copy.graph), el('span', formatDayTime(r.simTime) + ' · ' + r.ontologyVersion));
  const legend = el('div', undefined, 'diagnosis-legend');
  for (const [key, value] of Object.entries(copy.legend)) {
    const entry = el('span', value);
    entry.dataset.tone = key;
    legend.append(entry);
  }
  const readings = el('dl');
  for (const key of metrics[r.caseId]) {
    const n = r.nodes.find((n) => n.id === key)!;
    readings.append(el('dt', n.name[lang]), el('dd', n.metricLabel[lang]));
  }
  left.append(title, graph(r, copy.graph), legend, readings);
  const right = el('article');
  const missing = r.sourceCoverage
    .filter((s) => s.participates && !s.active)
    .map((s) => sourceById.get(s.sourceId)!.name)
    .join(tr('、', ', '));
  const pill = el(
    'strong',
    copy.confidence +
      ' ' +
      r.confidence.score +
      '%' +
      (missing ? tr(`（缺少${missing}）`, ` (missing ${missing})`) : ''),
    'diagnosis-confidence',
  );
  pill.dataset.score = String(r.confidence.score);
  const steps = el('ol', undefined, 'diagnosis-steps');
  for (const step of r.reasoningSteps) steps.append(el('li', step[lang]));
  const inspect = el('button', copy.inspect, 'diagnosis-inspect');
  inspect.onclick = () => {
    controls.inspect(r.caseId);
    const url = new URL(location.href);
    url.searchParams.set('view', 'city');
    url.searchParams.delete('mode');
    url.hash = 'live-runtime';
    history.replaceState(history.state, '', url);
    document.getElementById('live-runtime')!.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  };
  right.append(pill, candidateRanking(r), el('h3', copy.chain), steps, inspect);
  return [left, right];
}

export function mountDiagnosis(
  root: HTMLElement,
  signal: AbortSignal,
  boot: () => Promise<CityEngine | null>,
  controls: DiagnosisControls,
  notify: () => void,
) {
  const section = el('section');
  section.id = 'concept-rca';
  const choices = el('div', undefined, 'action-pills');
  const body = el('div', undefined, 'diagnosis-grid');
  body.dataset.conceptRca = '';
  body.setAttribute('aria-live', 'polite');
  const toggle = el('button');
  choices.addEventListener(
    'click',
    (event) => {
      const target = (event.target as Element).closest('button');
      if (target === toggle) {
        controls.toggleSource(source!);
      } else if (target?.dataset.incident) {
        void select(target.dataset.incident as CaseId);
      }
    },
    { signal },
  );
  let selected: CaseId = 'er_congestion';
  let source: SourceId | undefined;
  let report: RcaResult | undefined;
  let seq = 0;
  function select(id: CaseId, sourceToToggle?: SourceId) {
    selected = id;
    report = undefined;
    // Source changes refresh any current report. Clear it first so only the new case runs.
    if (sourceToToggle) controls.toggleSource(sourceToToggle);
    render();
    return refresh();
  }
  function render() {
    notify();
    for (const option of choices.querySelectorAll('[data-incident]'))
      option.setAttribute('aria-pressed', String(option.getAttribute('data-incident') === selected));
    source = selected === 'er_congestion' ? 'hr' : selected === 'footfall_surge' ? 'commerce' : undefined;
    toggle.hidden = !source;
    if (!source) toggle.textContent = '';
    toggle.disabled = !report;
    if (source) {
      const name = sourceById.get(source)!.name;
      const inactive = report?.sourceCoverage.filter((s) => !s.active) ?? [];
      toggle.textContent = inactive.some((s) => s.sourceId === source)
        ? inactive.length === 1
          ? tr('恢复全源接入', 'Reconnect all sources')
          : tr(`恢复「${name}」接入`, `Reconnect ${name}`)
        : tr(`模拟断开「${name}」`, `Disconnect ${name}`);
    }
    if (report) body.replaceChildren(...resultView(report, controls));
    else
      body.replaceChildren(
        el(
          'p',
          cases[selected].title[currentLang()] +
            ' · ' +
            formatDayTime(cases[selected].time) +
            tr('，正在核对跨源观测记录。', ' — Checking observations across sources.'),
        ),
      );
  }
  async function refresh() {
    const request = ++seq;
    try {
      const engine = await boot();
      if (request !== seq || signal.aborted) return;
      if (!engine) throw Error('Database unavailable');
      const result = await engine.runRootCauseAnalysis({ caseId: selected });
      if (request !== seq || signal.aborted) return;
      report = result;
      render();
    } catch {
      if (request !== seq || signal.aborted) return;
      report = undefined;
      notify();
      toggle.disabled = true;
      body.replaceChildren(
        el(
          'p',
          tr('未能读取观测记录，请重新选择案例。', 'Observations unavailable. Select a case to retry.'),
        ),
      );
    }
  }
  const observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) void refresh();
  });
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  function attach() {
    const copy = diagnosisCopy();
    choices.replaceChildren();
    for (const [i, [id, label]] of Object.entries(copy.cases).entries()) {
      const option = el('button', `0${i + 1}  ${label}`);
      option.dataset.incident = id;
      choices.append(option);
    }
    choices.append(toggle);
    section.replaceChildren(
      el('small', copy.eyebrow),
      el('h2', copy.title),
      el('p', copy.lead),
      choices,
      body,
    );
    root.querySelector('#concept-kinetics')!.before(section);
    render();
    observer.observe(section);
  }
  attach();
  return {
    attach,
    select,
    get selected() { return selected; },
    get report() { return report; },
    refresh: () => {
      if (report) void refresh();
    },
  };
}
