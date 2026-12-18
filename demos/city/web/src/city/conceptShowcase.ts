import { actionComparison, viewerComparison } from './changeComparison';
import { escapeHtml as esc } from 'vkg-3d-layers/html';
import { getLocale, subscribeLocale, withLocale, type Locale } from 'vkg-i18n';
import type { CityEngine } from '../engine/cityEngine';
import { CITY_PLAYBOOKS, type PlaybookId } from '../engine/playbooks';
import { CITY_SEMANTIC_BUNDLES } from '../engine/semanticBundles';

import { sourceCatalog } from '../lib/city/sourceCatalog';
import { mountDiagnosis, type DiagnosisControls } from './conceptDiagnosis';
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
  ['concept-rca', '根因诊断', 'Root Cause'],
  ['concept-kinetics', '动作与安全', 'Actions & Safety'],
  ['concept-three-graphs', '城市助手', 'Assistant'],
  ['live-runtime', '三维运行态 ↓', '3D Runtime ↓'],
];
export const renderNavigation = (lang: Locale) =>
  nav
    .map(
      ([id, z, e], index) =>
        `<a href="#${id}"><span class="nav-full">${translate(lang)(z, e)}</span><span class="nav-short">${translate(lang)(['概览', '城市建模', '根因诊断', '动作与安全', '城市助手', '三维运行态 ↓'][index], ['Overview', 'Model', 'Root Cause', 'Actions', 'Assistant', '3D ↓'][index])}</span></a>`,
    )
    .join('');
export const wheelHint = (lang: Locale) =>
  translate(lang)('按住 Ctrl 滚轮缩放，或点全屏自由缩放', 'Hold Ctrl + scroll to zoom, or enter fullscreen');
export const runtimeTitle = (lang: Locale) =>
  `<b>02</b> ${translate(lang)('城市实况与调度', 'Live city and dispatch')}`;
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
    [t('关联记录', 'Link records'), t('按路口查配时和排队记录', 'Look up timing and queues')],
    [t('排查原因', 'Trace delays'), t('对照星河科技的下班时间', 'Compare office exit times')],
    [t('确认方案', 'Check the plan'), t('调度员核对绿灯和过街时间', 'Check green and crossing times')],
    [t('调整配时', 'Set the timing'), t('查看到院时间，必要时撤回', 'Check the ETA and undo if needed')],
  ];
  return `<section id="concept-overview">
    <div class="concept-lead"><div><small>${t('城市调度 · 虚拟知识图谱', 'CITY DISPATCH · VIRTUAL KNOWLEDGE GRAPH')}</small>
      <h1>${t('基于虚拟知识图谱（VKG）的城市动态本体操作层', 'Operational Dynamic Ontology over Virtual Knowledge Graphs')}</h1>
      <p>${t('周一 18:15，市立医院附近的救护车预计到院耗时超过 5 分钟目标。调度员可以沿医院、急救通道和交叉口之间的关联，核对同期门禁流水、排队长度和信号配时，再试算延长绿灯对到院时间的影响。', 'At 18:15 on Monday, an ambulance bound for City Hospital exceeds its five-minute target. Dispatchers can trace the approach from hospital to junction, compare office departures with queues and signal timing, and estimate the effect of a longer green phase.')}</p></div>
      ${cityDiagram(lang)}</div>
    <div class="concept-pair pillars">
      <article><small>${t('语义层（Semantics）', 'SEMANTICS')}</small>
        <h3>${t('基于本体的数据访问（OBDA）', 'Ontology-based data access (OBDA)')}</h3>
        <p>${t('各部门保留原有表结构，R2RML 映射定义源字段与本体对象之间的对应关系。查询按统一的设施标识和时间范围读取相关记录。', 'Each department retains its own schema. R2RML mappings associate source fields with ontology terms so a query can retrieve records for the same facility and time interval.')}</p>
        <p>${t('星河科技集中离场期间，医院路口南北向绿灯每周期为 25 秒。结合车速与排队记录，可评估通行能力与离场需求是否匹配。', 'During the shift change at Starlight Tech, the north–south phase allows 25 seconds of green per cycle. Queue length and speed help assess whether the phase can accommodate departing traffic.')}</p></article>
      <article class="plus"><small>${t('动态层（Kinetics）', 'KINETICS')}</small>
        <h3>${t('调度动作的授权与状态变更', 'Authorization and state changes')}</h3>
        <p>${t('信号配时、主干道急救绿波和下穿涵洞排涝联动分别定义为动作类型。每种动作声明适用对象、输入参数、所需角色和提交前必须满足的约束。', 'Signal timing, ambulance priority and underpass drainage are separate action types. Each specifies its targets, parameters, required role and preconditions.')}</p>
        <p>${t('调度员确认后，系统在事务内校验并提交变更，保存执行前后的状态快照，供效果评估和回退使用。', 'Once the dispatcher approves a proposal, the transaction validates and commits the change. Snapshots preserve the previous and resulting states for comparison and rollback.')}</p></article>
    </div>
    <ol class="concept-flow">${steps.map(([title, body], i) => `<li><b>0${i + 1}</b><strong>${title}</strong><span>${body}</span></li>`).join('')}</ol>
    <div class="concept-pair distinctions">
      <article><h3>${t('实例状态变更与效果评估', 'Changes to an individual signal')}</h3>
        <p>${t('梧桐路口南北向绿灯由 25 秒延长至 37 秒后，模拟平均排队长度由 5.4 辆降至 2.3 辆。此次事务更新交叉口实例及关联指标，沿用现有的配时规则。', 'Extending the north–south green from 25 to 37 seconds reduces the simulated mean queue from 5.4 to 2.3 vehicles. The transaction updates one junction and its metrics under the existing rules.')}</p></article>
      <article><h3>${t('本体结构与约束的运行期演进', 'Runtime changes to the ontology and constraints')}</h3>
        <p>${t('潮汐车流分析可复用现有流水，通过新增逻辑视图汇总多源记录。急诊容量和涵洞水位则需分别接入院方报告与设备遥测。暴雨预警期间可独立修订约束，无须改动既有源表。', 'Traffic analysis aggregates existing records in a new view. ER capacity and underpass depth require hospital reports and gauge readings. A storm alert can revise constraints independently of the source schemas.')}</p></article>
    </div></section>`;
}

function semantics(lang: Locale, model?: ConceptModel) {
  const t = translate(lang);
  const hospital = model?.entities.find((e) => e.entity_key === 'building:10');
  const name = hospital?.[lang === 'zh' ? 'title_zh' : 'title_en'] ?? t('市立医院', 'City Hospital');
  const labels = [
    t('对象类型', 'Object Types'),
    t('链接类型', 'Link Types'),
    t('动作类型', 'Action Types'),
    t('时间与事件', 'Time & events'),
  ];
  const tiers = [
    {
      title: t('本体定义', 'Ontology definitions'),
      note: t('类型与约束', 'Types and constraints'),
      items: [
        t('对象的业务标识、属性及所属类型', 'Object identifiers, properties and types'),
        t('链接两端的对象类型及关联方向', 'Source and target types for each directed link'),
        t('动作参数、角色权限与前置约束', 'Parameters, permissions and action preconditions'),
        t('事件起止时刻及候选因果关系', 'Event intervals and candidate causes'),
      ],
    },
    {
      title: t('城市模型', 'City model'),
      note: t('道路、设施与调度', 'Roads, facilities and dispatch'),
      items: [
        t(
          '建筑、路口、路段、排水泵、传感器、企业与人员',
          'Buildings, junctions, roads, pumps, sensors, companies and people',
        ),
        t('设施管理归属、道路拓扑、事件与应急预案的适用关系', 'Asset ownership, road connectivity and the plans applicable to each incident'),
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
      title: t('城市实况', 'Live operations'),
      note: t('现场记录', 'Current records'),
      items: [
        t(
          `${name}、梧桐路 × 人民路、涵洞泵站 PUMP-01`,
          `${name}, Parasol × People and underpass pump PUMP-01`,
        ),
        t('星河科技离场走廊与医院急救通道共用梧桐路口', 'The Starlight departure corridor shares a junction with the ambulance route.'),
        t('周一 18:15 的信号配时调整及对应的校验与执行记录', 'Signal timing proposal at Mon 18:15 with validation and execution records'),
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
  return `<small>${t('城市建模', 'CITY MODEL')}</small><h2>${t('多源异构数据的原位虚拟映射与统一领域建模', 'In-Place Virtual Mapping and Unified Domain Modeling')}</h2>
  <p>${t('本体通过对象类型、链接类型和动作类型描述城市设施及其运行规则。R2RML 将源表或 SQL 逻辑视图映射到领域模型，IRI 模板用主键标识对象，并将外键解析为相邻对象的引用。', 'Object types, link types and action types describe facilities and their operating rules. R2RML maps source tables and SQL views to this domain model. IRI templates turn primary keys into object identifiers and foreign keys into references.')}</p>
  <div class="tiers">${tiers.map(({ title, note, items }, i) => `<article><h3><b>0${i + 1}</b>${title}<span>${note}</span></h3>${items.map((item, j) => `<div><strong>${labels[j]}</strong><p>${esc(item)}</p></div>`).join('')}</article>`).join('')}</div>
  <article class="sources-flow"><h3>${t('地图、门禁和传感器记录保留原格式', 'Maps, access logs and sensor data keep their original formats')}</h3>
    <div>${badges.map((k) => `<b>${sources[k]}</b>`).join('')}</div>
    <footer>${t('浏览器中的 PGlite 以独立模式模拟部门数据源。查询通过参数化 SQL 执行，可在映射层核对输入参数与返回记录。', 'PGlite simulates departmental sources in separate browser-local schemas. The mapping layer shows the parameterized SQL, bound values and result count.')}
    ${jump(lang, 'builder', t('查看搭建步骤', 'View the five steps'))}</footer></article>`;
}

function validationDetails(lang: Locale, r: Sandbox['preview']) {
  const t = translate(lang);
  const summary = t(
    '查看规则和试算数据（SHACL）',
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
    <strong>${t('申请已拦截', 'Request blocked')}</strong>
    <p>${esc(reason)}</p><p>${t('现场设置不变。', 'Current settings stay in place.')}</p>
    ${validationDetails(lang, kind === 'viewer' ? undefined : r)}</div>`;
  if (state.role === 'Viewer')
    return blocked(
      'viewer',
      t(
        '普通访客只能查看，修改设置需要调度权限。',
        'Viewers can inspect the city. Changes require dispatcher access.',
      ),
    );
  if (state.error) return t('暂时无法试算，请再试一次。', 'Unable to check this change. Please try again.');
  if (!r?.authorized)
    return `<p>${t('正在校验候选状态…', 'Checking whether this change is safe…')}</p>`;
  if (!r.conforms) return blocked('block', blockReason(lang, r));
  const { title, target } = plainSpec(lang, state.book);
  return `<div data-outcome="pass">
    <strong>${t('试算通过，可提交确认', 'Ready for approval')}</strong>
    <p>${t('调度员有权操作，方案符合安全规则。', 'The dispatcher has permission and the plan meets the safety rules.')}</p>
    <p data-effect><b>${t('预计效果', 'Expected effect')}</b>　${esc(expectedEffect(lang, r))}</p>
    <p><b>${t('记录预览', 'Log preview')}</b>　${logTime(lang, r.simTime)} · ${title} · ${target}</p>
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
    [t('输入参数', 'Inputs'), plain.inputs],
    [t('安全前提', 'Safety'), plain.safety],
    [t('改动效果', 'Effect'), plain.effect],
    [t('溯源审计', 'Audit trail'), plain.history],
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
          <button data-spec="plain" aria-pressed="${!technical}">${t('动作说明', 'Action details')}</button>
          <button data-spec="technical" aria-pressed="${technical}">${t('技术定义（YAML / RDF）', 'Technical YAML / RDF')}</button>
        </div>
        ${technical ? definition() : `<dl>${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`}
      </article>
      <article class="sandbox">
        <h3>${t('动作试算', 'Action preview')}
          <button class="sandbox-tip" data-try>${
            book === 'hospital_signal_opt' && role === 'Ops' && green !== 5
              ? t('校验 5 秒绿灯 →', 'Try a 5-second green →')
              : role === 'Ops'
                ? t('切换到普通访客 →', 'Try Viewer access →')
                : t('切回调度员 →', 'Switch to Dispatcher →')
          }</button>
        </h3>
        <div class="choices"><button data-role="Ops" aria-pressed="${role === 'Ops'}">${t('交通调度员', 'Dispatcher')}</button>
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
  <h2>${t('受控动作类型、SHACL 前置规则校验与事务回退沙箱', 'Action Types, SHACL Pre-condition Validation, and Transactional Sandbox')}</h2>
  <p>${t('沙箱通过基于角色的访问控制（RBAC）核验操作权限。获准后，previewAction 在事务内应用候选参数，对变更后的状态执行 SHACL 前置校验。无论校验结果如何，试算均回滚，不写入正式提案或审计记录。', 'The sandbox checks role-based access control (RBAC) before running previewAction. For authorized requests, it applies the proposed parameters in a transaction and validates the resulting state against SHACL shapes. Every preview rolls back without persisting a proposal or audit entry.')}</p>
  <div data-sandbox>${sandbox(lang, state, model)}</div>
  <footer>${t('在下方「智能体与动作」里可以执行方案或撤回上次调整。', 'Open the Agent tab below to apply a change or undo the last one.')}
  ${jump(lang, 'agent', t('打开调度面板', 'Open dispatch'))}</footer>
  <div class="concept-trio">
    <article><h3>${t('候选状态计算', 'Candidate state')}</h3><p>${t('试算读取目标路口的当前配时和排队记录。调整南北向绿灯时长后，可对照候选状态下的预计排队长度与到院时间。', 'The preview reads the current phase and queue. A proposed green duration yields new estimates for queue length and ambulance travel time.')}</p></article>
    <article><h3>${t('人工确认与逆序回退', 'Approval and rollback')}</h3><p>${t('调度员确认后，系统重新核验提案并提交事务。回退按后进先出（LIFO）顺序恢复最近一次变更前的状态，同时保留原执行记录。', 'The system revalidates the proposal on approval. Undo restores the previous state in last-in, first-out (LIFO) order and retains the original execution record.')}</p></article>
    <article><h3>${t('预警分级与动作准入', 'Alerts and action preconditions')}</h3><p>${t('涵洞积水达到预警阈值时，调度员可评估泵站增功方案。提交前还需核验功率范围和电网供电余量。', 'A depth alert prompts a review of pump output. The proposed setting must satisfy the pump’s power limits and available grid capacity before it can be applied.')}</p></article>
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
    <summary>${t('学术参考 · 模型定义与三种图', 'Academic note: formal notation & three-graph view')}</summary>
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
      t('领域对象与证据关联', 'Domain objects and evidence'),
      t(
        `${s?.entities ?? '—'} 个核心对象 · ${s?.links ?? '—'} 条关联`,
        `${s?.entities ?? '—'} core objects · ${s?.links ?? '—'} links`,
      ),
      t('助手沿医院与路网的关联定位交叉口。门禁、车流和配时记录按事件时段查询，证据缺失时可核对数据源状态。', 'The assistant follows road links from the hospital to the junction. It retrieves access, traffic and timing records for the incident interval and identifies gaps in source coverage.'),
    ],
    [
      'A',
      t('动作类型与安全约束', 'Action types and constraints'),
      t(`${s?.capabilities ?? '—'} 项调度操作`, `${s?.capabilities ?? '—'} dispatch actions`),
      t('动作提案由确定性规则校验。即使申请人具有调度权限，封闭医院唯一急救通道的请求仍会因违反通达性约束而被拒绝。', 'The action engine validates each proposal. Even an authorized dispatcher cannot close the hospital’s only ambulance route because the access rule requires an open route.'),
    ],
    [
      'E',
      t('PROV-O 溯源审计', 'PROV-O audit trail'),
      t(`已记录 ${n ?? '—'} 次操作`, `${n ?? '—'} logged ${n === 1 ? 'action' : 'actions'}`),
      t('提交、拦截与撤回记录保留操作人、时间和处理结果。审计条目通过 SHA-256 哈希链相连，便于验证记录的完整性。', 'Each submission, rejection and reversal records the operator, time and outcome. A SHA-256 hash chain lets reviewers verify the integrity of the audit trail.'),
    ],
  ];
  return `<small>${t('城市助手', 'CITY ASSISTANT')}</small><h2>${t('基于确定性本体边界的大模型智能体协同', 'AI Agents Grounded in Deterministic Ontology Boundaries')}</h2>
    <p>${t('复核急救延误时，助手会核对当时的路况、调度规则和操作记录。自带密钥（BYOK）模式固定系统提示与 14 项工具定义的序列化前缀，将变化的场景信息置于其后，便于支持前缀缓存的模型服务复用 KV 缓存。模型可提出动作建议，执行仍需调度员确认。', 'The assistant checks traffic conditions, dispatch rules and the action log for the incident. In bring-your-own-key (BYOK) mode, a stable prefix contains the system prompt and 14 tool definitions. Dynamic context follows the prefix so compatible providers can reuse the KV cache. Dispatchers retain approval authority.')}</p>
    <div class="concept-trio">${cards.map(([id, title, count, body]) => `<article><h3>${title}</h3><strong data-count="${id}">${count}</strong><p>${body}</p></article>`).join('')}</div>
    ${academicNote(lang, model)}
    <div class="transition"><small>${t('交互演示', 'INTERACTIVE DEMO')}</small>
      <a href="#live-runtime">↓ ${t('打开 3D 城市', 'Open the 3D city')}</a>
      <p>${t('在三维运行态中选择市立医院，可按时间轴核对急救通道状态和救护车到院时间。城市助手可基于同一时点的记录检索相关证据。', 'Select City Hospital on the timeline to inspect ambulance access and ETA. The City Assistant can retrieve supporting records for the same point in time.')}</p>
      <div>${jump(lang, 'city', t('三维运行态', 'Open 3D runtime'))}${jump(lang, 'layers', t('查看四层结构', 'Explore the four layers'))}${jump(lang, 'builder', t('查看五步搭建', 'See the five steps'))}</div>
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
  diagnosis: DiagnosisControls,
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
    link.textContent = translate(getLocale())('查看动态演进 ↗', 'Open live evolution ↗');
    get('.concept-lead > div').append(link);
  }
  addEvolutionLink();
  const rca = mountDiagnosis(root, signal, boot, diagnosis);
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
    rca.attach();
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
    refreshDiagnosis: rca.refresh,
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
