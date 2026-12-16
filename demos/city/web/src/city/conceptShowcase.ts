import { escapeHtml as esc } from 'vkg-3d-layers/html';
import { getLocale, subscribeLocale, withLocale, type Locale } from 'vkg-i18n';
import type { CityEngine } from '../engine/cityEngine';
import { CITY_PLAYBOOKS, type PlaybookId } from '../engine/playbooks';
import { CITY_SEMANTIC_BUNDLES } from '../engine/semanticBundles';
import { formatShaclViolation } from '../i18n/domain';
import { sourceCatalog } from '../lib/city/sourceCatalog';
import { actions } from './actionCatalog';
import { actionSpec, candidate, readConceptModel, type ConceptModel, type Sandbox } from './conceptModel';

const translate = (lang: Locale) => (zh: string, en: string) => (lang === 'zh' ? zh : en);
const nav = [
  ['concept-overview', '概念设计', 'Concepts'],
  ['concept-semantics', '元模型与语义', 'Metamodel'],
  ['concept-kinetics', '一等动作与沙箱', 'First-Class Actions'],
  ['concept-three-graphs', '三图与智能体', 'Three-Graph Agent'],
  ['live-runtime', '3D 完整运行态 ↓', 'Live 3D Runtime ↓'],
];
export const renderNavigation = (lang: Locale) =>
  nav
    .map(
      ([id, z, e], index) =>
        `<a href="#${id}"><span class="nav-full">${translate(lang)(z, e)}</span><span class="nav-short">${translate(lang)(['概念', '元模型', '动作沙箱', '三图', '3D 运行态 ↓'][index], ['Concepts', 'Model', 'Actions', 'Graphs', '3D Live ↓'][index])}</span></a>`,
    )
    .join('');
export const wheelHint = (lang: Locale) =>
  translate(lang)('按住 Ctrl 滚轮缩放，或点全屏自由缩放', 'Hold Ctrl + scroll to zoom, or enter fullscreen');
export const runtimeTitle = (lang: Locale) =>
  `<b>02</b> ${translate(lang)('动态本体建成后的完整运行态', 'Live Runtime: Completed Dynamic Ontology in Action')}`;
const start: Sandbox = { book: 'hospital_signal_opt', green: 37, role: 'Ops', rdf: false };
const jump = (lang: Locale, view: string, label: string) =>
  `<a data-jump="${view}" href="${esc(withLocale('?view=' + (view === 'agent' ? 'city' : view) + '#live-runtime', lang))}">${label} ↗</a>`;
const graph = (id: string) => `<i>G<sub>${id}</sub></i>`;

function cityDiagram() {
  // Orthographic blocks flank a single, unbroken ambulance route.
  const block = (x: number, y: number, w: number, d: number, h: number, hospital = false) => `
    <g transform="translate(${x},${y})" class="${hospital ? 'hospital' : ''}">
      <path d="M0 0 l${w} ${w / 2} v-${h} l-${w} -${w / 2}z"/>
      <path d="M${w} ${w / 2} l${d} -${d / 2} v-${h} l-${d} ${d / 2}z" fill="currentColor" fill-opacity=".15"/>
      <path d="M0 -${h} l${d} -${d / 2} ${w} ${w / 2} -${d} ${d / 2}z" fill="var(--surface)"/>
      ${hospital ? '<path d="M24 -38v22m-10-16 20 10" stroke-width="5"/>' : Array.from({ length: Math.floor((h - 5) / 9) }, (_, i) => `<path d="M4 -${i * 9 + 6} l${w - 8} ${(w - 8) / 2}" stroke-dasharray="3 3"/>`).join('')}
    </g>`;
  return `<svg viewBox="0 -12 460 204" aria-hidden="true" class="concept-map">
    <g stroke="currentColor" stroke-width="1" fill="var(--bg-elev)" stroke-linejoin="round">
      <path fill="none" opacity=".45" d="M10 105 213 4M28 132 274 9M95 161 382 18M178 182 435 54M274 185 450 97M45 60 271 173M123 23 395 159M222 11 445 123"/>
      ${block(75, 83, 26, 28, 24)}${block(130, 59, 30, 28, 38)}${block(166, 74, 26, 32, 26)}
      ${block(220, 49, 20, 28, 22)}${block(261, 78, 50, 46, 60, true)}
      ${block(358, 106, 27, 38, 39)}${block(387, 121, 26, 28, 25)}
      ${block(39, 115, 24, 24, 23)}${block(74, 132, 22, 28, 36)}${block(106, 149, 30, 31, 28)}
      ${block(230, 161, 26, 26, 28)}${block(268, 144, 30, 27, 42)}${block(303, 126, 24, 24, 23)}
    </g>
    <g stroke="var(--accent-ink)" stroke-width="3" fill="var(--surface)">
      <path d="M23 92 92 126 161 92 221 122 282 92" fill="none"/>
      <circle cx="23" cy="92" r="5"/><circle cx="161" cy="92" r="6"/><circle cx="282" cy="92" r="5"/>
    </g>
    <g fill="var(--accent-ink)" font-size="11" font-family="var(--font-mono)">
      <text x="3" y="79">AMB-01</text><text x="145" y="119">node:7</text><text x="199" y="96">edge:14</text><text x="363" y="23">building:10</text>
    </g></svg>`;
}

function overview(lang: Locale) {
  const t = translate(lang);
  return `<section id="concept-overview">
    <div class="concept-lead"><div><small>01 / 04　 ·　 SEMANTICS × KINETICS</small>
      <h1>${t('从传统 VKG 到动态本体', 'From VKG to dynamic ontology')}</h1>
      <p>${t('救护车正赶往市立医院。系统能查出哪里拥堵，也能判断哪盏绿灯可以延长。', 'An ambulance is heading to City Hospital. Where is the queue, and which green light can we safely extend?')}</p></div>
      ${cityDiagram()}</div>
    <div class="concept-pair">
      <article><small>SEMANTICS　 /　 01</small><h3>${t('传统 OBDA / VKG', 'Traditional OBDA / VKG')}</h3>
        <div class="equation">V = ⟨T, M, D⟩</div>
        <p>${t('本体 T 定义词汇，映射 M 将词汇绑定到异构数据源 D。一次只读语义查询，就能串起医院、路口和道路。', 'Ontology T supplies a vocabulary. Mappings M bind it to sources D. One read-only query connects the hospital, intersection and roads.')}</p></article>
      <article class="plus"><small>+ KINETICS　 /　 02</small><h3>${t('动态本体 · 研究抽象', 'Dynamic ontology · Research model')}</h3>
        <div class="equation">V⁺ = ⟨T, M, D, <em>F, A, R, S</em>⟩</div>
        <p>${t('计算函数 F 推演影响，动作 A 写回状态。业务规则与 SHACL 约束 R 限制变更，权限与审计 S 界定谁能执行并留下记录。', 'Functions F predict impact. Actions A write changes under business and SHACL rules R. Security and audit S govern access and record execution.')}</p></article>
    </div>
    <div class="concept-flow">${['Data', 'Semantics', 'Logic (F)', 'Action (A)', 'Sₜ → Sₜ₊₁', 'Action Log'].map((x) => `<b>${x}</b>`).join('<span>→</span>')}</div>
    <p class="fine">${t('V⁺ 是本演示用于学术与工程对照的形式化抽象，非 Palantir 官方数学定义。Sₜ 表示时刻 t 的世界状态。', 'V⁺ is a research abstraction for this demo, not an official Palantir definition. Sₜ denotes the world state at time t.')}</p>
    <div class="concept-pair distinctions">
      <article><h3>${t('ABox · 动作改变实例', 'ABox · Changing instances')}</h3><div class="math">(T, Aₜ) →ᵃ (T, Aₜ₊₁)</div>
        <p>${t('将 node:7 的绿灯从 25 秒调至 37 秒。路口仍是同一类对象，变化的是信号相位。', 'Extend green at node:7 from 25 to 37 seconds. The intersection keeps its class while its signal phase changes.')}</p>
        <h4>${t('OWL · 开放世界', 'OWL · Open world')}</h4><p>${t('未查到 edge:14 的封路记录，不能推出这条医院生命线可以封闭。', 'No recorded closure on edge:14 does not imply permission to close the ambulance route.')}</p></article>
      <article><h3>${t('TBox · 模式热演进', 'TBox · Evolving the schema')}</h3><div class="math">(Tₜ, Aₜ) → (Tₜ₊₁, Aₜ₊₁)</div>
        <p>${t('从 v1.0 演进至 v1.1，在线挂载 :FloodSensor 类、FS-01 实例、新 R2RML 映射与 SHACL 约束。', 'Moving from v1.0 to v1.1 adds :FloodSensor, instance FS-01, R2RML mappings and SHACL constraints at runtime.')}</p>
        <h4>${t('SHACL · 显式闭世界校验', 'SHACL · Explicit closed-world checks')}</h4><p>${t('候选图须通过 HospitalLifelineAccessShape，确保至少保留一条救护车通道。', 'HospitalLifelineAccessShape requires at least one open ambulance route in the candidate graph.')}</p></article>
    </div></section>`;
}

function semantics(lang: Locale, model?: ConceptModel) {
  const t = translate(lang);
  const bundle = model?.bundle ?? CITY_SEMANTIC_BUNDLES['v1.0'];
  const classes = [':Building', ':Intersection', ':DrainagePump'].map((k) =>
    bundle.classCatalog[k].iri.slice(4),
  );
  const instance = (key: string, fallback: string) => {
    const e = model?.entities.find((e) => e.entity_key === key);
    return key + ' · ' + esc(e?.[lang === 'zh' ? 'title_zh' : 'title_en'] ?? fallback);
  };
  const tools = ['hospital_signal_opt', 'stormwater_pump'] as const;
  const relation = model?.links.find((l) => l.src === 'event:er_congestion' && l.dst === 'building:10');
  const eventLink = relation
    ? esc([relation.src, relation.predicate, relation.dst].join(' → '))
    : model
      ? '—'
      : 'event:er_congestion → involves → building:10';
  const rows = [
    [t('元模型层', 'Metamodel'), ['ObjectType', 'LinkType', 'ActionType', 'TimeWindow / Event']],
    [
      t('城市模型层', 'City model'),
      [
        classes.join(' · '),
        ':locatedIn · :mitigates *',
        tools.map((k) => 'action-type:' + actions[k][4]).join('<br>'),
        ':TimeWindow · :IncidentEvent',
      ],
    ],
    [
      t('运行实例与执行层', 'Instances & execution'),
      [
        instance('building:10', t('市立医院', 'City Hospital')) +
          '<br>' +
          instance('node:7', t('梧桐路 × 人民路', 'Wutong Rd × Renmin Rd')),
        eventLink,
        esc(model?.stats.latest ?? 'action:OP-*') + '<br>← audit.prov_operations',
        'event:er_congestion',
      ],
    ],
  ] as const;
  return `<small>02 / 04　 ·　 SEMANTICS</small><h2>${t('三层元模型，如何描述这座城市？', 'Three levels of city semantics')}</h2>
    <div class="tiers">${rows.map(([title, items], i) => `<article><h3><b>M${2 - i}</b>${title}</h3>${items.map((x, j) => `<div><small>${t(['对象', '关系', '动作', '时间与事件'][j], ['Object', 'Link', 'Action', 'Time & event'][j])}</small>${x}</div>`).join('')}</article>`).join('')}</div>
    <p class="fine">* ${t('关系名为建模示例。当前投影使用 involves、responseOption 和 targets 等谓词，动作执行由审计记录生成。', 'Illustrative link names. The projection uses predicates such as involves, responseOption and targets. Executions come from the audit log.')}</p>
    <article class="sources-flow"><h3>${t('异构数据源', 'Heterogeneous sources')} → ${graph('D')} <span>${t('领域图', 'Domain graph')}</span></h3>
    <div>${[...new Set(Object.values(sourceCatalog).map((s) => s.modality))].map((x) => `<b>${esc(x)}</b>`).join('')}</div>
    <footer>${t('浏览器内的 PGlite 模拟各连接器。映射把不同载体中的记录对齐到城市对象。', 'PGlite simulates the connectors locally. Mappings align their records to city objects.')}
    ${jump(lang, 'builder', t('本体构造 · 五步演练', 'Build in five steps'))}</footer></article>`;
}

function resultHtml(lang: Locale, state: Sandbox) {
  const t = translate(lang);
  const r = state.preview;
  if (state.role === 'Viewer')
    return `<div data-outcome="viewer"><strong>× Authorized(u) = false</strong>
    <p>${t('访客仅可查询。未执行候选变更，SHACL 未评估。', 'Viewers have read-only access. No mutation attempted. SHACL unevaluated.')}</p></div>`;
  if (state.error) return t('暂时无法预检，请重试。', 'Preview unavailable. Please retry.');
  if (!r?.authorized)
    return `<p>${t('正在准备 PGlite 回滚事务…', 'Preparing a PGlite rollback transaction…')}</p>`;
  const shape = actions[state.book][3];
  const checks = r.checks.filter((c) => c.shape.endsWith('#' + shape));
  const focus = checks.filter(
    (c) => c.focusNode?.endsWith('/' + r.targetEntity.replace(':', '/')) || c.status === 'fail',
  );
  const short = (value: string) =>
    esc(
      value
        .replace('https://vkg.city/entity/', '')
        .replace('https://vkg.city/ontology#', '')
        .replace('/', ':'),
    );
  const rule = focus.length ? focus : checks;
  const violations = r.shaclReport.results;
  const rows = r.checks
    .map(
      (c) =>
        `<li>${short(c.shape)} · ${short(c.focusNode ?? '—')} · ${c.status === 'unevaluated' ? t('未评估', 'Unevaluated') : c.status === 'pass' ? '✓' : '×'}</li>`,
    )
    .join('');
  const delta = lang === 'zh' ? r.deltaSummaryZh : r.deltaSummaryEn;
  return `<div data-outcome="${r.conforms ? 'pass' : 'block'}">
    <strong>${r.conforms ? t('✓ 预检通过', '✓ Checks passed') : t('× 已拦截', '× Blocked')} <small>rev ${r.stateRevision}　·　${r.semanticVersion}</small></strong>
    <p>✓ Authorized(u)　✓ ${t('参数类型', 'Parameter types')}　·　${t('违规', 'Violations')} ${r.shaclReport.violationCount}</p>
    <p class="check-shape">${shape} · ${rule.map((c) => short(c.focusNode ?? t('未评估', 'Unevaluated'))).join(', ')}</p>
    <p><b>${t('候选', 'Candidate')} ΔS</b>　${esc(delta)}</p>
    ${violations.map((v) => `<p>${esc(formatShaclViolation(v, lang))}</p>`).join('')}
    <p class="check-log">${t('日志预览', 'Log preview')} · prov:Activity · ${r.toolId} · ${r.targetEntity} · t=${r.simTime} · ${r.conforms ? 'committed' : 'rejected'}</p>
    <details><summary>${t('逐项校验与候选状态', 'Shape checks & candidate state')}　↘</summary>
      <ul>${rows}</ul>
      <pre>${esc(JSON.stringify({ beforeState: r.beforeState, afterState: r.afterState }, (k, v) => (lang === 'en' && k.endsWith('_zh') ? undefined : v), 2))}</pre>
    </details></div>`;
}

function preset(phase: number, state: Sandbox) {
  const pass = state.role === 'Ops' ? state.presets?.[phase] : undefined;
  return `<button data-green="${phase}" data-safe="${pass ?? ''}">${pass === undefined ? '' : pass ? '✓ ' : '× '}${phase} s</button>`;
}

function sandbox(lang: Locale, state: Sandbox, model?: ConceptModel) {
  const t = translate(lang);
  const { book, role, green, rdf } = state;
  const spec = actionSpec(lang, book, model);
  const signal = book === 'hospital_signal_opt';
  return `<div class="action-pills">${CITY_PLAYBOOKS.map(({ id }, i) => `<button data-book="${id}" aria-pressed="${book === id}"><small>0${i + 1}</small> ${actions[id][lang === 'zh' ? 0 : 1]}</button>`).join('')}</div>
    <div class="concept-pair">
      <article class="spec">
        <div class="choices"><button data-spec="yaml" aria-pressed="${!rdf}">${t('声明式元模型', 'Metamodel')} YAML</button>
          <button data-spec="rdf" aria-pressed="${rdf}">act:ActionType RDF/Turtle</button></div>
        <pre>${esc(rdf ? spec.turtle : spec.yaml)}</pre>
        ${rdf ? `<p class="fine">${t('act: 是城市动作本体 IRI 的展示别名。', 'act: is a display alias for city ontology IRIs.')}</p>` : ''}
        <div class="math">Sₜ₊₁ = (Sₜ ∖ Del(a)) ∪ Add(a)</div>
      </article>
      <article class="sandbox">
        <small>SHACL　 /　 ${t('动作预检沙箱', 'Action sandbox')}</small>
        <h3>${esc(spec.title)}　<code>${esc(spec.target)}</code></h3>
        <div class="choices"><button data-role="Ops" aria-pressed="${role === 'Ops'}">${t('交通 / 应急调度员', 'Dispatcher')} · Ops</button>
        <button data-role="Viewer" aria-pressed="${role === 'Viewer'}">${t('只读访客', 'Read only')} · Viewer</button></div>
        <p class="fine">${t('本地演示角色策略', 'Local demo roles')}　·　${esc(spec.constraint)}</p>
        ${
          signal
            ? `<div class="green-input"><label for="green-phase">${t('南北绿灯', 'N–S green')} <output>${green} s</output></label>
          <input id="green-phase" type="range" min="5" max="55" value="${green}" />
          ${preset(37, state)}${preset(5, state)}</div>`
            : `<p class="check-shape">${esc(JSON.stringify(candidate(state).args))}</p>`
        }
        <div data-result aria-live="polite">${resultHtml(lang, state)}</div>
      </article>
    </div>`;
}

function kinetics(lang: Locale, state: Sandbox, model?: ConceptModel) {
  const t = translate(lang);
  return `<small>03 / 04　 ·　 KINETICS</small>
  <h2>${t('把动作做成一等本体元素', 'Actions as first-class ontology elements')}</h2>
  <div data-sandbox>${sandbox(lang, state, model)}</div>
  <footer>${t('这里只在回滚事务内预检，状态与审计链保持不变。下方可人工批准提交并写入 SHA-256 审计链。', 'Previews roll back without changing state or audit history. Approve a proposal below to write to the SHA-256 chain.')}
  ${jump(lang, 'agent', t('智能体与动作', 'Agent & actions'))}</footer>
  <div class="concept-trio">
    <article><h3>F　${t('只读计算', 'Function')}</h3><p>run_root_cause_analysis ${t('跨源诊断拥堵，推演排队、到达时间与积水深度。', 'diagnoses congestion across sources. Functions project queues, ETA and water depth.')}</p></article>
    <article><h3>A　${t('受控写回', 'Action')}</h3><p>${t('权限与 SHACL 校验通过后，由人批准。PGlite 原子更新状态并记录 prov:Activity。', 'After authorization, SHACL checks and approval, PGlite updates state and records a prov:Activity atomically.')}</p></article>
    <article><h3>ECA　${t('事件驱动，人工拍板', 'Human approval')}</h3><p>${t('涵洞积水 38 cm → 超过 22 cm 警戒线，泵功率仅 25% → 提案调到 92% → 人工批准 → 更新水深。', '38 cm of water → above 22 cm with pump at 25% → propose 92% → operator approval → updated depth.')}</p></article>
  </div>`;
}

function graphs(lang: Locale, model?: ConceptModel) {
  const t = translate(lang);
  const s = model?.stats;
  const cards = [
    [
      'D',
      t('领域图', 'Domain graph'),
      `${s?.entities ?? '—'} ${t('实体', 'entities')} · ${s?.links ?? '—'} ${t('关系', 'links')}`,
      t(
        '建筑、道路、传感器、企业和人物与时间窗口、根因事件关联。计数覆盖整个语义投影。',
        'Buildings, roads, sensors, companies and people connect to time windows and causal events. Counts cover the semantic projection.',
      ),
    ],
    [
      'A',
      t('动作图', 'Action graph'),
      `${s?.capabilities ?? '—'} ActionType`,
      t(
        '动作类型连接目标对象与候选事件，工具声明绑定参数类型，SHACL 约束候选状态。',
        'Actions link events to targets. The tool registry types the inputs and SHACL constrains the candidate state.',
      ),
    ],
    [
      'E',
      t('执行与溯源图', 'Execution graph'),
      `${s?.executions ?? '—'} prov:Activity`,
      t(
        '每次提交、撤回或拦截都投影为 action:OP-* 记录，沿 PROV-O 与 SHA-256 哈希链追溯。',
        'Commits, reversals and rejections project to action:OP-* records with PROV-O and a SHA-256 hash chain.',
      ),
    ],
  ];
  return `<small>04 / 04　 ·　 STATE-AWARE AGENT</small><h2>${t('三图协同与状态感知智能体', 'Three graphs for a state-aware agent')}</h2>
    <p>${t('三图是理解同一城市语义投影的研究抽象。', 'These three graphs are a research abstraction over one city projection.')}</p>
    <div class="concept-trio">${cards.map(([id, title, count, body]) => `<article><h3>${graph(id)} ${title}</h3><strong data-count="${id}">${count}</strong><p>${body}</p></article>`).join('')}</div>
    <article class="retrieval"><small>${t('状态感知工具检索 · 研究模型', 'State-aware tool retrieval · Research model')}</small>
      <div class="equation">𝒯<sub>valid</sub> = { t ∈ 𝒯 | Pre(t, Sₜ, u) = true }</div>
      <p>${t('即使语义匹配，若 u 是 Viewer，或 edge:14 是医院唯一生命线，close_road_corridor 也不在可执行集合中。演示保留被拦截的候选，方便查看原因。', 'Even with a semantic match, close_road_corridor is excluded for a Viewer or when edge:14 is the only ambulance route. The demo keeps blocked candidates visible for inspection.')}</p>
    </article>
    <div class="transition"><small>PART 02　 /　 CITY DIGITAL TWIN</small>
      <a href="#live-runtime">↓ ${t('向下体验建成后的 3D 城市动态本体运行态', 'Explore the Completed Live 3D City Runtime')}</a>
      <div>${jump(lang, 'city', t('3D 城市', '3D City'))}${jump(lang, 'layers', t('分层 L1–L4', 'Layers L1–L4'))}${jump(lang, 'builder', t('2D 本体构造', '2D Builder'))}</div>
    </div>`;
}

export function renderConcept(lang: Locale, state = start, model?: ConceptModel) {
  return `${overview(lang)}
    <section id="concept-semantics">${semantics(lang, model)}</section>
    <section id="concept-kinetics">${kinetics(lang, state, model)}</section>
    <section id="concept-three-graphs">${graphs(lang, model)}</section>`;
}

export function mountConcept(
  app: HTMLElement,
  signal: AbortSignal,
  boot: () => Promise<CityEngine | null>,
  navigate: (view: 'city' | 'builder' | 'layers' | 'agent') => void,
) {
  const root = app.querySelector<HTMLElement>('#concept-design')!;
  const get = (q: string) => root.querySelector<HTMLElement>(q)!;
  const state = { ...start };
  let model: ConceptModel | undefined;
  let seq = 0;
  let timer = 0;
  function redraw() {
    get('[data-sandbox]').innerHTML = sandbox(getLocale(), state, model);
  }
  function update() {
    get('[data-result]').innerHTML = resultHtml(getLocale(), state);
  }
  async function preview(refresh = false) {
    const id = ++seq;
    if (!refresh) state.preview = undefined;
    state.error = false;
    if (!refresh) update();
    try {
      const engine = await boot();
      if (id !== seq || signal.aborted) return;
      if (!engine) throw Error('Database unavailable');
      if (refresh || !model) {
        const current = await readConceptModel(engine);
        if (id !== seq || signal.aborted) return;
        model = current;
        state.presets = undefined;
        get('#concept-semantics').innerHTML = semantics(getLocale(), model);
        get('#concept-three-graphs').innerHTML = graphs(getLocale(), model);
        redraw();
      }
      const result = await engine.previewAction(candidate(state));
      if (id !== seq || signal.aborted) return;
      state.preview = result;
      // Compare both shortcuts using the current rules, never inferred thresholds.
      if (state.book === 'hospital_signal_opt' && result.authorized && !state.presets) {
        const presets: Record<number, boolean> = {};
        for (const green of [37, 5]) {
          const sample =
            green === state.green ? result : await engine.previewAction(candidate({ ...state, green }));
          if (id !== seq || signal.aborted) return;
          presets[green] = sample.conforms;
        }
        state.presets = presets;
        for (const button of root.querySelectorAll<HTMLElement>('[data-green]')) {
          const green = Number(button.dataset.green);
          button.dataset.safe = String(presets[green]);
          button.textContent = (presets[green] ? '✓ ' : '× ') + green + ' s';
        }
      }
    } catch {
      if (id !== seq || signal.aborted) return;
      state.error = true;
    }
    update();
  }
  // Refresh once on re-entry from the workbench, including rejected actions
  // which advance the audit chain without advancing the state revision.
  const observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) void preview(true);
  });
  const observe = () => {
    observer.disconnect();
    observer.observe(get('#concept-kinetics'));
    observer.observe(get('#concept-three-graphs'));
  };
  observe();
  root.addEventListener(
    'click',
    (ev) => {
      const el = (ev.target as Element).closest<HTMLElement>('button,a');
      if (!el) return;
      const d = el.dataset;
      if (d.jump) {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
        ev.preventDefault();
        navigate(d.jump as Parameters<typeof navigate>[0]);
        history.replaceState(history.state, '', el.getAttribute('href'));
        document.getElementById('live-runtime')!.scrollIntoView();
        return;
      }
      if (d.spec) state.rdf = d.spec === 'rdf';
      else if (d.book) state.book = d.book as PlaybookId;
      else if (d.role) state.role = d.role as Sandbox['role'];
      else if (d.green) state.green = Number(d.green);
      else return;
      if (!d.spec) window.clearTimeout(timer);
      redraw();
      const selector = ['book', 'green', 'role', 'spec'].find((k) => d[k]);
      if (selector) get(`[data-${selector}="${d[selector]}"]`).focus({ preventScroll: true });
      if (!d.spec) void preview();
    },
    { signal },
  );
  root.addEventListener(
    'input',
    (ev) => {
      const input = ev.target as HTMLInputElement;
      if (input.id !== 'green-phase') return;
      state.green = input.valueAsNumber;
      get('output').textContent = state.green + ' s';
      seq++;
      state.preview = undefined;
      update();
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void preview(), 100);
    },
    { signal },
  );
  const unsubscribe = subscribeLocale((lang) => {
    const section = [...root.children, document.getElementById('live-runtime')!]
      .reverse()
      .find((el) => el.getBoundingClientRect().top <= 110);
    const top = section?.getBoundingClientRect().top;
    root.innerHTML = renderConcept(lang, state, model);
    if (section && top !== undefined)
      window.scrollBy(0, document.getElementById(section.id)!.getBoundingClientRect().top - top);
    observe();
  });
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      unsubscribe();
      window.clearTimeout(timer);
    },
    { once: true },
  );
}
