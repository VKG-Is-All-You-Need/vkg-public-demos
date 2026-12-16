import { actionComparison, viewerComparison } from './changeComparison';
import { escapeHtml as esc } from 'vkg-3d-layers/html';
import { getLocale, subscribeLocale, withLocale, type Locale } from 'vkg-i18n';
import type { CityEngine } from '../engine/cityEngine';
import { CITY_PLAYBOOKS, type PlaybookId } from '../engine/playbooks';
import { CITY_SEMANTIC_BUNDLES } from '../engine/semanticBundles';

import { sourceCatalog } from '../lib/city/sourceCatalog';
import { actions } from './actionCatalog';
import {
  actionSpec,
  candidate,
  plainSpec,
  expectedEffect,
  blockReason,
  logTime,
  readConceptModel,
  type ConceptModel,
  type Sandbox,
} from './conceptModel';

const translate = (lang: Locale) => (zh: string, en: string) => (lang === 'zh' ? zh : en);
const nav = [
  ['concept-overview', '概览', 'Overview'],
  ['concept-semantics', '城市建模', 'City Model'],
  ['concept-kinetics', '动作与安全', 'Actions & Safety'],
  ['concept-three-graphs', '智能体协同', 'AI Agents'],
  ['live-runtime', '体验 3D 城市 ↓', 'Try Live 3D ↓'],
];
export const renderNavigation = (lang: Locale) =>
  nav
    .map(
      ([id, z, e], index) =>
        `<a href="#${id}"><span class="nav-full">${translate(lang)(z, e)}</span><span class="nav-short">${translate(lang)(['概览', '城市建模', '动作与安全', '智能体协同', '体验 3D ↓'][index], ['Overview', 'Model', 'Actions', 'AI Agents', 'Try 3D ↓'][index])}</span></a>`,
    )
    .join('');
export const wheelHint = (lang: Locale) =>
  translate(lang)('按住 Ctrl 滚轮缩放，或点全屏自由缩放', 'Hold Ctrl + scroll to zoom, or enter fullscreen');
export const runtimeTitle = (lang: Locale) =>
  `<b>02</b> ${translate(lang)('动态本体建成后的完整运行态', 'Live Runtime: Completed Dynamic Ontology in Action')}`;
const start: Sandbox = { book: 'hospital_signal_opt', green: 37, role: 'Ops', spec: 'plain' };
const jump = (lang: Locale, view: string, label: string) =>
  `<a data-jump="${view}" href="${esc(withLocale('?view=' + (view === 'agent' ? 'city' : view) + '#live-runtime', lang))}">${label} ↗</a>`;

function cityDiagram(lang: Locale) {
  const t = translate(lang);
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
    <g fill="var(--accent-ink)" font-size="12" font-weight="600" stroke="var(--bg)" stroke-width="4" paint-order="stroke" stroke-linejoin="round">
      <text x="3" y="48">${t('救护车 AMB-01', 'Ambulance AMB-01')}</text>
      <text x="157" y="121" text-anchor="middle">${t('医院路口', 'Hospital Junction')}</text>
      <text x="226" y="95" text-anchor="middle">${t('急救通道', 'ER Lifeline')}</text>
      <text x="361" y="23">${t('市立医院', 'City Hospital')}</text>
    </g>
    <path d="M23 55V83" stroke="var(--accent-ink)" stroke-dasharray="3 3"/></svg>`;
}

function overview(lang: Locale) {
  const t = translate(lang);
  const steps = [
    [t('统一接入', 'Connect in place'), t('数据留在原处，按需连接', 'Keep data at its source')],
    [t('定位根因', 'Find root causes'), t('对照多方数据，查清原因', 'Compare evidence across sources')],
    [t('校验与拍板', 'Check & approve'), t('先查权限与安全，再由人确认', 'Check permissions and safety')],
    [t('生效并留痕', 'Apply & audit'), t('记录变化，可撤回最近一次改动', 'Keep a record and allow undo')],
  ];
  return `<section id="concept-overview">
    <div class="concept-lead"><div><small>${t('基于虚拟知识图谱（VKG）的动态本体', 'VKG-BASED DYNAMIC ONTOLOGY')}</small>
      <h1>${t('基于 VKG 的动态本体', 'VKG-Based Dynamic Ontology')}</h1>
      <p>${t('把分散在地图、数据库、传感器和文档里的城市数据，统一成一套既能看懂现状、又能安全调度的实时模型。', 'Unify maps, databases, sensors, and documents into one live city model you can query, reason over, and safely act on.')}</p></div>
      ${cityDiagram(lang)}</div>
    <div class="concept-pair pillars">
      <article><small>${t('语义层（Semantics）', 'SEMANTICS')}</small>
        <h3>${t('连接原始数据，实时看清城市现状', 'See live conditions across sources')}</h3>
        <p>${t('数据继续留在原来的地图文件、数据库、传感器和接口里。虚拟知识图谱按需把它们连起来，告诉你哪些人、车和路口彼此相关。', 'Data stays in its original maps, databases, sensors, and APIs. A virtual knowledge graph (VKG) connects people, vehicles and roads as you ask questions.')}</p>
        <p>${t('晚高峰，救护车为什么走得慢？把医院附近的红绿灯时长和企业下班打卡记录放在一起看，就能找到拥堵的原因。', 'When an ambulance slows down at rush hour, compare the lights near the hospital with the times people left nearby offices. You can see where the queue formed and why.')}</p></article>
      <article class="plus"><small>${t('动态层（Kinetics）', 'KINETICS')}</small>
        <h3>${t('写清规则，安全改变城市状态', 'Set the rules for safe changes')}</h3>
        <p>${t('延长绿灯、为救护车开绿波、启动水泵排涝，每个动作都写进模型。谁能操作、哪些路段会受影响、什么情况下必须拦住，都有明确的规则。', 'The same model lets you adjust a signal, clear a route for an ambulance or start a pump. Each action states who can run it, which roads it affects and when to block it.')}</p>
        <p>${t('系统先检查，再由调度员确认。每次改动都会自动记录，最近一次可以一键撤回。', 'The system checks each change before a dispatcher approves it. It keeps a record so you can undo the latest change in one click.')}</p></article>
    </div>
    <ol class="concept-flow">${steps.map(([title, body], i) => `<li><b>0${i + 1}</b><strong>${title}</strong><span>${body}</span></li>`).join('')}</ol>
    <div class="concept-pair distinctions">
      <article><h3>${t('日常运行：调整路口的绿灯时长', 'Change the timing at one junction')}</h3>
        <p>${t('把梧桐路口的绿灯从 25 秒延长到 37 秒，系统随即更新配时、估算排队车辆数，并记录本次调整。', 'Extend a green light from 25 to 37 seconds. The model updates the queue estimate and logs the new timing.')}</p></article>
      <article><h3>${t('在线扩展：接入涵洞水位计', 'Add a device while the city keeps running')}</h3>
        <p>${t('雨季在涵洞新装一台水位计 FS-01，接入它的读数和安全规则，原有查询照常运行。积水有多深，现在可以直接看实测值。', 'Add a flood gauge (FS-01) and its safety rules during storm season. Existing queries keep running, and you can now check the measured water depth at the underpass.')}</p></article>
    </div></section>`;
}

function semantics(lang: Locale, model?: ConceptModel) {
  const t = translate(lang);
  const hospital = model?.entities.find((e) => e.entity_key === 'building:10');
  const name = hospital?.[lang === 'zh' ? 'title_zh' : 'title_en'] ?? t('市立医院', 'City Hospital');
  const labels = [
    t('对象', 'Objects'),
    t('关系', 'Links'),
    t('动作', 'Actions'),
    t('时间与事件', 'Time & events'),
  ];
  const tiers = [
    {
      title: t('通用骨架', 'Building blocks'),
      note: t('各行业通用', 'For any industry'),
      items: [
        t('有哪些人、设施和地点', 'Which people, places and facilities are involved?'),
        t('它们之间有什么联系', 'How are they connected?'),
        t('允许执行哪些操作', 'What can we do?'),
        t('何时发生、由什么引发', 'When did it happen and what triggered it?'),
      ],
    },
    {
      title: t('城市定义', 'City model'),
      note: t('为本城定制', 'For this city'),
      items: [
        t(
          '建筑、路口、路段、排水泵、传感器、企业与人员',
          'Buildings, junctions, roads, pumps, sensors, companies and people',
        ),
        t(
          '设施归谁管、道路如何相连、遇到什么事该用哪份预案',
          'Who manages each asset, which roads connect and which emergency plan applies',
        ),
        t(
          '调整信号配时、开启急救通道、启动涵洞排涝、拦截违规封路',
          'Adjust signals, clear ambulance routes, drain the underpass or block unsafe closures',
        ),
        t(
          '早晚高峰、医院急救拥堵、暴雨涵洞积水、传感器异常',
          'Rush hours, hospital traffic, flooding and faulty sensors',
        ),
      ],
    },
    {
      title: t('实时实况', 'Live operations'),
      note: t('此刻正在发生', 'On the ground'),
      items: [
        t(
          `${name}、梧桐路 × 人民路、涵洞泵站 PUMP-01`,
          `${name}, Parasol × People and underpass pump PUMP-01`,
        ),
        t(
          '星河科技员工集中下班，路口绿灯又太短，救护车被堵在路上',
          'Staff at Starlight leave together. A short green light slows the ambulance.',
        ),
        t(
          '从周一 18:15 起，查看每次调灯、启泵、撤回与拦截的记录',
          'Review signal changes, pump starts, reversals and blocked attempts from Mon 18:15',
        ),
        t(
          '晚高峰路口拥堵、暴雨涵洞积水',
          'Evening queues at the hospital and a flooded underpass during a storm',
        ),
      ],
    },
  ];
  const sources = {
    GeoJSON: t('地图文件 (GeoJSON)', 'Map files (GeoJSON)'),
    SQL: t('业务数据库 (SQL)', 'Business data (SQL)'),
    TSDB: t('交通时序', 'Traffic over time'),
    MQTT: t('物联网实时流 (MQTT)', 'Live sensors (MQTT)'),
    REST: t('天气与出行接口 (API)', 'Weather & travel APIs'),
    Docs: t('预案与市民工单 (文档)', 'Plans & citizen reports'),
    Event: t('事件消息', 'Event messages'),
  };
  const badges = [...new Set(Object.values(sourceCatalog).map((s) => s.badge))];
  return `<small>${t('城市建模', 'CITY MODEL')}</small><h2>${t('一座城市，用三层理清', 'One city, organized in three layers')}</h2>
  <p>${t('从通用骨架，到本城定义，再到眼前正在发生的一切，每一层各管一摊。', 'From shared building blocks to city rules to live operations—each layer has one clear job.')}</p>
  <div class="tiers">${tiers.map(({ title, note, items }, i) => `<article><h3><b>0${i + 1}</b>${title}<span>${note}</span></h3>${items.map((item, j) => `<div><strong>${labels[j]}</strong><p>${esc(item)}</p></div>`).join('')}</article>`).join('')}</div>
  <article class="sources-flow"><h3>${t('多源异构数据，按原格式接入', 'Connect diverse data sources in place')}</h3>
    <div>${badges.map((k) => `<b>${sources[k]}</b>`).join('')}</div>
    <footer>${t('本演示在浏览器本地模拟各类数据源接入，离线即可完整运行。', 'Your browser simulates these sources locally. Once loaded, the demo runs offline.')}
    ${jump(lang, 'builder', t('看模型五步搭建过程', 'See 5-step model builder'))}</footer></article>`;
}

function validationDetails(lang: Locale, r: Sandbox['preview']) {
  const t = translate(lang);
  const summary = t(
    '查看底层校验细节（SHACL 与候选状态）',
    'Technical validation details (SHACL & candidate diff)',
  );
  if (!r?.authorized)
    return `<details><summary>${summary}</summary><p>Authorized(u) = false · ${t('权限校验未通过，未执行 SHACL。', 'Authorization failed. SHACL was not run.')}</p></details>`;
  const short = (iri: string) =>
    esc(
      iri.replace('https://vkg.city/entity/', '').replace('https://vkg.city/ontology#', '').replace('/', ':'),
    );
  const rows = r.checks
    .map(
      (c) =>
        `<li>${short(c.shape)} · ${short(c.focusNode ?? '—')} · ${c.status === 'unevaluated' ? t('未评估', 'Unevaluated') : c.status === 'pass' ? '✓' : '×'}</li>`,
    )
    .join('');
  const violations = r.shaclReport.results
    .map((v) => `<p>${short(v.sourceShape)} · ${short(v.focusNode)} · ${short(v.path)}</p>`)
    .join('');
  // Keep the exact database strings when copied and parsed, including untranslated callsigns.
  const raw = JSON.stringify({ beforeState: r.beforeState, afterState: r.afterState }, null, 2);
  const states =
    lang === 'en' ? raw.replace(/[\u3400-\u9fff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16)) : raw;
  return `<details><summary>${summary}</summary>
    <p>${r.semanticVersion} · rev ${r.stateRevision} · ${t('违规', 'Violations')} ${r.shaclReport.violationCount}</p>
    <p>prov:Activity · ${r.toolId} · ${esc(r.targetEntity)} · t=${r.simTime} · ${r.conforms ? 'committed' : 'rejected'} (${t('仅预览', 'preview only')})</p>
    ${violations}<ul>${rows}</ul><pre>${esc(states)}</pre>
  </details>`;
}

function resultHtml(lang: Locale, state: Sandbox) {
  const t = translate(lang);
  const r = state.preview;
  const blocked = (kind: string, reason: string) => `<div data-outcome="${kind}">
    <strong>${t('✕ 已拦截，禁止执行', '✕ Blocked — cannot apply')}</strong>
    <p>${esc(reason)}</p><p>${t('系统状态未发生任何变化。', 'Nothing changed in the city.')}</p>
    ${validationDetails(lang, kind === 'viewer' ? undefined : r)}</div>`;
  if (state.role === 'Viewer')
    return blocked(
      'viewer',
      t(
        '权限不足：普通访客只能查看，修改设施需要调度权限。',
        'Viewers can inspect the city. Changes require dispatcher access.',
      ),
    );
  if (state.error) return t('暂时无法试算，请再试一次。', 'Unable to check this change. Please try again.');
  if (!r?.authorized)
    return `<p>${t('正在检查这次改动是否安全…', 'Checking whether this change is safe…')}</p>`;
  if (!r.conforms) return blocked('block', blockReason(lang, r));
  const { title, target } = plainSpec(lang, state.book);
  return `<div data-outcome="pass">
    <strong>${t('✓ 校验通过，可以提交', '✓ Checks passed — ready to submit')}</strong>
    <p>${t('✓ 身份权限通过（交通调度员） · ✓ 参数合规 · ✓ 安全规则全部通过', '✓ Dispatcher authorized · ✓ Valid inputs · ✓ All safety checks passed')}</p>
    <p data-effect><b>${t('预计效果', 'Expected effect')}</b>　${esc(expectedEffect(lang, r))}</p>
    <p><b>${t('留痕预览', 'Log preview')}</b>　${logTime(lang, r.simTime)} · ${title} · ${target}</p>
    ${validationDetails(lang, r)}</div>`;
}

function presetLabel(lang: Locale, phase: number, pass?: boolean) {
  const t = translate(lang);
  const label = pass === undefined ? '' : pass ? t('合规 · ', 'Safe · ') : t('违规 · ', 'Unsafe · ');
  return label + phase + t(' 秒', ' s');
}

function sandbox(lang: Locale, state: Sandbox, model?: ConceptModel) {
  const t = translate(lang);
  const { book, role, green } = state;
  const plain = plainSpec(lang, book, model?.minimum);
  const technical = state.spec === 'technical';
  const rows = [
    [t('作用对象', 'Target'), plain.target],
    [t('需要参数', 'Inputs'), plain.inputs],
    [t('安全前提', 'Safety'), plain.safety],
    [t('改动效果', 'Effect'), plain.effect],
    [t('自动留痕', 'History'), plain.history],
  ];
  const definition = () => {
    const spec = actionSpec(lang, book, model);
    return `<div class="definitions"><h4>YAML</h4><pre>${esc(spec.yaml)}</pre>
    <p>${esc(spec.constraint)}</p>
    <h4>RDF / Turtle</h4><pre>${esc(spec.turtle)}</pre>
    <p>${t('act: 是城市动作本体 IRI 的展示别名。', 'act: is a display alias for city ontology IRIs.')}</p></div>`;
  };
  const preset = (phase: number) => {
    const pass = role === 'Ops' ? state.presets?.[phase] : undefined;
    return `<button data-green="${phase}" data-safe="${pass ?? ''}">${presetLabel(lang, phase, pass)}</button>`;
  };
  return `<div class="action-pills">${CITY_PLAYBOOKS.map(({ id }, i) => `<button data-book="${id}" aria-pressed="${book === id}"><small>0${i + 1}</small> ${plainSpec(lang, id).title}</button>`).join('')}</div>
    <div class="concept-pair">
      <article class="spec">
        <div class="choices">
          <button data-spec="plain" aria-pressed="${!technical}">${t('动作说明', 'Plain spec')}</button>
          <button data-spec="technical" aria-pressed="${technical}">${t('技术定义（YAML / RDF）', 'Technical YAML / RDF')}</button>
        </div>
        ${technical ? definition() : `<dl>${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`}
      </article>
      <article class="sandbox">
        <h3>${t('动作试算', 'Try a change')}
          <button class="sandbox-tip" data-try>${
            book === 'hospital_signal_opt' && role === 'Ops' && green !== 5
              ? t('试试 5 秒绿灯，看看安全红线 →', 'Try a 5-second green →')
              : role === 'Ops'
                ? t('试试普通访客权限 →', 'Try Viewer access →')
                : t('切回调度员 →', 'Switch to Dispatcher →')
          }</button>
        </h3>
        <div class="choices"><button data-role="Ops" aria-pressed="${role === 'Ops'}">${t('交通调度员（有权限）', 'Dispatcher (Allowed)')}</button>
        <button data-role="Viewer" aria-pressed="${role === 'Viewer'}">${t('普通访客（仅查看）', 'Viewer (Read-only)')}</button></div>
        ${
          book === 'hospital_signal_opt'
            ? `<div class="green-input"><label for="green-phase">${t('南北绿灯', 'North–south green')} <output>${green}${t(' 秒', ' s')}</output></label>
          <input id="green-phase" type="range" min="5" max="55" value="${green}" />
          ${preset(37)}${preset(5)}</div>`
            : `<p class="trial">${plain.trial}</p>`
        }
        <div data-result aria-live="polite">${resultHtml(lang, state)}</div>
      </article>
    </div>`;
}

function kinetics(lang: Locale, state: Sandbox, model?: ConceptModel) {
  const t = translate(lang);
  return `<small>${t('动作与安全', 'ACTIONS & SAFETY')}</small>
  <h2>${t('把可执行的动作和安全红线写进模型', 'Define actions and safety limits')}</h2>
  <p>${t('改哪里、要填什么、什么情况下会被拦住、改完留下什么记录？每个动作都有明确的说明，人和 AI 都能事先看清。', 'Every action declares its target, inputs, safety limits and expected effect. Operators and AI can inspect the rules before making a change.')}</p>
  <div data-sandbox>${sandbox(lang, state, model)}</div>
  <footer>${t('试算结束后，系统自动复原。到下方「智能体与动作」可确认执行或一键撤回。', 'Previews leave the city unchanged. To apply a change or undo it, open the Agent tab below.')}
  ${jump(lang, 'agent', t('前往下方实操', 'Try it in the city'))}</footer>
  <div class="concept-trio">
    <article><h3>${t('分析（只读查询）', 'Analyze the situation')}</h3><p>${t('查找拥堵路段，追溯原因，估算调整后的通行时间。', 'Find where traffic backs up, trace the cause and estimate travel times after a change.')}</p></article>
    <article><h3>${t('动作（校验后改）', 'Check before applying')}</h3><p>${t('通过权限和安全检查后，由人确认生效。系统自动记录改动，方便撤回。', 'Once the checks pass, a dispatcher approves the change. The system records it so you can undo it.')}</p></article>
    <article><h3>${t('联动（遇事提醒）', 'Suggest a response')}</h3><p>${t('发现积水超线或路口拥堵时，系统给出建议，等调度员拍板。', 'When water rises too high or traffic backs up, the system suggests a response and waits for approval.')}</p></article>
  </div>`;
}

function academicNote(lang: Locale, model?: ConceptModel) {
  const t = translate(lang);
  const bundle = model?.bundle ?? CITY_SEMANTIC_BUNDLES['v1.0'];
  const classes = [':Building', ':Intersection', ':DrainagePump'].map((k) =>
    bundle.classCatalog[k].iri.slice(4),
  );
  const link = model?.links.find((l) => l.src === 'event:er_congestion' && l.dst === 'building:10');
  return `<details class="academic">
    <summary>${t('学术参考：形式化表示与三图抽象（供研究者查阅）', 'Academic note: formal notation & three-graph view')}</summary>
    <div class="concept-pair">
      <article><h3>${t('动态本体的形式化表示', 'A formal model of dynamic ontology')}</h3>
        <div class="math">V⁺ = ⟨T, M, D, F, A, R, S⟩</div>
        <p>${t('这是本演示的研究抽象，并非 Palantir 官方数学定义。T、M、D 分别表示本体、映射与数据源。F 表示函数，A 表示动作，R 表示业务与 SHACL 规则，S 表示权限与审计。', 'This research abstraction is specific to the demo. T, M and D denote the ontology, mappings and sources. F denotes functions, A actions, R business and SHACL rules, and S permissions and audit. It is not an official Palantir definition.')}</p>
        <div class="math">Sₜ₊₁ = (Sₜ ∖ Del(a)) ∪ Add(a)</div>
        <p>${t('Sₜ 表示时刻 t 的状态。动作 a 删除旧事实、加入新事实。', 'Sₜ is the state at time t. Action a removes old facts and adds new facts.')}</p>
      </article>
      <article><h3>${t('实例与模式的演进', 'Instance and schema evolution')}</h3>
        <div class="math">ABox　(T, Aₜ) →ᵃ (T, Aₜ₊₁)</div>
        <p>${t('调整 node:7 的绿灯只改变实例事实 Aₜ，类定义 T 不变。', 'Changing green time at node:7 updates instance facts Aₜ and preserves the class definitions T.')}</p>
        <div class="math">TBox　(Tₜ, Aₜ) → (Tₜ₊₁, Aₜ₊₁)</div>
        <p>${t('v1.1 增加 :FloodSensor 类、FS-01 实例、R2RML 映射与 SHACL 约束。', 'Version 1.1 adds :FloodSensor, instance FS-01, R2RML mappings and SHACL constraints.')}</p>
      </article>
      <article><h3>OWL OWA / SHACL</h3>
        <p>${t('在 OWL 的开放世界假设下，没有封路记录不能推出封路许可。SHACL 对候选图显式校验。封闭 edge:14 后，building:10 的开放通道数为零，违反 HospitalLifelineAccessShape。', 'Under the OWL open-world assumption, a missing closure record cannot establish permission to close a road. SHACL validates the candidate graph explicitly. Closing edge:14 leaves building:10 with zero open routes and violates HospitalLifelineAccessShape.')}</p>
        <h4>M2 / M1 / M0</h4>
        <p>M2 · ObjectType, LinkType, ActionType, TimeWindow / Event</p>
        <p>M1 · ${classes.join(', ')} · action-type:${actions.hospital_signal_opt[4]}</p>
        <p>M0 · ${esc(link ? [link.src, link.predicate, link.dst].join(' → ') : 'event:er_congestion → involves → building:10')} · ${esc(model?.stats.latest ?? 'action:OP-*')} ← audit.prov_operations</p>
      </article>
      <article><h3>G<sub>D</sub> / G<sub>A</sub> / G<sub>E</sub></h3>
        <p>${t('领域图、动作图、执行与溯源图是同一城市模型的三种研究视角。对象和关联计数来自 semantic.entities 与 semantic.links，动作类型来自 semantic.capabilities，执行记录来自 semantic.actions。', 'The domain, action and execution graphs are three views of the same model. Object and link counts come from semantic.entities and semantic.links, available actions from semantic.capabilities and execution history from semantic.actions.')}</p>
        <div class="math">𝒯<sub>valid</sub> = { t ∈ 𝒯 | Pre(t, Sₜ, u) = true }</div>
        <p>${t('状态感知工具检索只保留当前状态与用户权限允许的工具。演示保留被拦截的提案来解释原因，沙箱角色只用于本地试算。', 'State-aware retrieval selects tools that satisfy the current state and user permissions. The demo keeps blocked proposals visible to explain the decision. The role selector applies only to the local preview.')}</p>
      </article>
    </div></details>`;
}

function graphs(lang: Locale, model?: ConceptModel) {
  const t = translate(lang);
  const s = model?.stats;
  const n = s?.executions;
  const cards = [
    [
      'D',
      t('看清现状', 'See the situation'),
      t(
        `${s?.entities ?? '—'} 个核心对象 · ${s?.links ?? '—'} 条关联`,
        `${s?.entities ?? '—'} core objects · ${s?.links ?? '—'} links`,
      ),
      t(
        '建筑、道路、传感器、人员、天气与突发事件连成一张网，AI 能顺着关系查清来龙去脉。',
        'Buildings, roads, sensors, people, weather, and incidents form one connected graph. AI can follow those links to trace a delay to its cause.',
      ),
    ],
    [
      'A',
      t('守住边界', 'Respect the limits'),
      t(`${s?.capabilities ?? '—'} 项受控城市动作`, `${s?.capabilities ?? '—'} governed city actions`),
      t(
        '系统先查权限，再看路况。只有调度员能调整信号灯，医院须保留至少一条急救通道。',
        'The system checks permissions and road conditions. Only dispatchers can adjust signals, and at least one ambulance route must stay open.',
      ),
    ],
    [
      'E',
      t('记住历史', 'Trace every change'),
      t(`已记录 ${n ?? '—'} 次操作`, `${n ?? '—'} logged ${n === 1 ? 'action' : 'actions'}`),
      t(
        '每次提交、撤回和拦截都有据可查，人和 AI 都能随时追问“谁在什么时候改了什么”。',
        'Every submission, undo and blocked attempt leaves a record. Operators and AI can check who changed what and when.',
      ),
    ],
  ];
  return `<small>${t('智能体协同', 'AI AGENTS')}</small><h2>${t('AI 如何查询现状、核对规则和追溯操作？', 'How AI checks conditions, rules and past actions')}</h2>
    <p>${t('动态本体把现状、安全边界与历史记录统一交给 AI，让每次查询与调度有据可依。', 'AI reads live state, safety limits and action history from one unified model.')}</p>
    <div class="concept-trio">${cards.map(([id, title, count, body]) => `<article><h3>${title}</h3><strong data-count="${id}">${count}</strong><p>${body}</p></article>`).join('')}</div>
    ${academicNote(lang, model)}
    <div class="transition"><small>${t('真实运行态', 'LIVE RUNTIME')}</small>
      <a href="#live-runtime">↓ ${t('下面就是这套动态本体建成后的样子', 'See the completed dynamic ontology in action')}</a>
      <p>${t('在下方 3D 城市里，你可以亲自查数据、找出拥堵原因、拆看四层结构、走一遍五步搭建，或直接和城市助手对话。', 'Explore the data, trace a delay across sources, inspect the four layers, build the model in five steps or talk to City Copilot.')}</p>
      <div>${jump(lang, 'city', t('体验 3D 城市', 'Try live 3D'))}${jump(lang, 'layers', t('拆看四层架构', 'Explore the four layers'))}${jump(lang, 'builder', t('看五步搭建', 'See the five steps'))}</div>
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
  navigate: (view: 'city' | 'builder' | 'layers' | 'agent' | 'evolution') => void,
  notify: () => void,
) {
  const root = app.querySelector<HTMLElement>('#concept-design')!;
  const get = (q: string) => root.querySelector<HTMLElement>(q)!;
  function addEvolutionLink() {
    const link = document.createElement('a');
    link.className = 'ev-entry';
    link.dataset.jump = 'evolution';
    const url = new URL(location.href);
    url.searchParams.set('view', 'builder');
    url.searchParams.set('mode', 'evolution');
    url.hash = '';
    link.href = url.href;
    link.textContent = translate(getLocale())('看看本体如何动态演进 ↗', 'See how the ontology evolves ↗');
    get('.concept-lead > div').append(link);
  }
  addEvolutionLink();
  const state = { ...start };
  const runtime = app.querySelector<HTMLElement>('#live-runtime')!;
  const version = app.querySelector<HTMLElement>('[data-topbar-version]')!;
  let model: ConceptModel | undefined;
  let seq = 0;
  let timer = 0;
  function compare() {
    notify();
    const result = get('[data-result]');
    const preview = state.preview;
    if (state.role === 'Viewer') {
      const title = plainSpec(getLocale(), state.book).title;
      const label =
        state.book === 'hospital_signal_opt'
          ? title + ' · ' + state.green + translate(getLocale())(' 秒', ' s')
          : title;
      result.querySelector('details')?.before(viewerComparison(label));
    } else if (preview?.authorized) {
      const effect = result.querySelector('[data-effect]');
      if (effect) effect.replaceWith(actionComparison(preview));
      else result.querySelector('details')?.before(actionComparison(preview));
    }
  }
  function redraw() {
    get('[data-sandbox]').innerHTML = sandbox(getLocale(), state, model);
    compare();
  }
  function update() {
    const result = get('[data-result]');
    const expanded = !!result.querySelector('details[open]');
    result.innerHTML = resultHtml(getLocale(), state);
    compare();
    if (expanded) result.querySelector('details')?.setAttribute('open', '');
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
        const academicOpen = get('.academic').hasAttribute('open');
        get('#concept-three-graphs').innerHTML = graphs(getLocale(), model);
        get('.academic').toggleAttribute('open', academicOpen);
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
          button.textContent = presetLabel(getLocale(), green, presets[green]);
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
  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries.find((e) => e.target === runtime);
      if (entry) version.hidden = !entry.isIntersecting;
      if (entries.some((e) => e.target !== runtime && e.isIntersecting)) void preview(true);
    },
    { rootMargin: '0px 0px -12px 0px' },
  );
  const observe = () => {
    observer.disconnect();
    observer.observe(runtime);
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
      if (d.try !== undefined) {
        if (state.book === 'hospital_signal_opt' && state.role === 'Ops' && state.green !== 5)
          state.green = 5;
        else state.role = state.role === 'Ops' ? 'Viewer' : 'Ops';
      } else if (d.spec) state.spec = d.spec === 'technical' ? 'technical' : 'plain';
      else if (d.book) state.book = d.book as PlaybookId;
      else if (d.role) state.role = d.role as Sandbox['role'];
      else if (d.green) state.green = Number(d.green);
      else return;
      if (!d.spec) {
        window.clearTimeout(timer);
        state.preview = undefined;
      }
      redraw();
      const selector = ['book', 'green', 'role', 'spec'].find((k) => d[k]);
      if (d.try !== undefined) get('[data-try]').focus({ preventScroll: true });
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
      get('output').textContent = state.green + translate(getLocale())(' 秒', ' s');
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
    const expanded = !!root.querySelector('.academic[open]');
    root.innerHTML = renderConcept(lang, state, model);
    addEvolutionLink();
    compare();
    get('.academic').toggleAttribute('open', expanded);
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
  return {
    state,
    refresh: () => preview(true),
    async present(action: 'viewer' | 'short' | 'safe' | 'boundary') {
      window.clearTimeout(timer);
      state.book = 'hospital_signal_opt';
      state.role = action === 'viewer' ? 'Viewer' : 'Ops';
      state.green = action === 'short' ? 5 : action === 'boundary' ? 18 : 37;
      state.preview = undefined;
      redraw();
      await preview();
    },
  };
}
