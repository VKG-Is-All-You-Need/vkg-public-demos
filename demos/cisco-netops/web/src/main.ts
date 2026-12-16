import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles/tokens.css';
import './styles/global.css';
import './styles/explorer.css';
import './styles/app.css';

import {
  buildPortalHref,
  getCommonString,
  getLocale,
  getLocaleToggleMeta,
  initLocale,
  subscribeLocale,
  toggleLocale,
  tr,
} from './i18n';
import { highlight } from './highlight';
import {
  NET_LINKS,
  NET_NODES,
  getDualAgentComparison,
  nodeName,
  obdaMappings,
  ontologyTtl,
  runBoundaryQuery,
  type NetNode,
} from './network';
import { createNetopsScene, type Mode, type NetopsScene, type PlanView, type View } from './scene';

const byId = new Map(NET_NODES.map((n) => [n.id, n]));
const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function getPageCopy() {
  const locale = getLocale();
  const toggleMeta = getLocaleToggleMeta(locale);
  const backLabel = getCommonString('portalBackLabel', locale);
  const backTitle = getCommonString('portalBackTitle', locale);
  const arena = getDualAgentComparison();

  return {
    locale,
    toggleMeta,
    backLabel,
    backTitle,
    arena,
    pageTitle: tr(
      'VKG × 思科骨干网络与动态本体 · 双 Agent 输入/输出对比',
      'VKG × Cisco Backbone NetOps & Dynamic Ontology · Dual-Agent Benchmark',
    ),
    brand: tr('VKG × 思科网络动态本体', 'VKG × Cisco NetOps Dynamic Ontology'),
    nav: [
      [tr('三维对比', '3D Comparison'), '#stage'],
      [tr('映射与本体', 'Mappings & OWL'), '#mapping-title'],
      [tr('底层数据', 'Source Data'), '#data-title'],
      [tr('核心价值', 'Why Ontology'), '#points-title'],
    ] as [string, string][],
    label: tr('动态本体交互演示', 'Dynamic Ontology Interactive Demo'),
    title: tr('VKG × 网络运维与动态本体', 'VKG × Network Operations & Dynamic Ontology'),
    description: tr(
      '基于 2021 年 10 月 Facebook 全球断网 6 小时真实事故简化复现：在 11 台原生 Cisco IOS 路由器与 3 大依赖平面构成的 14 节点网络中，完整对比「给传统 Agent 的零散裸配置输入与盲改雪崩（0/3）」与「经 Batfish + 动态本体处理后的结构化语义输入与改前门禁（3/3）」。',
      'A simplified 14-node reproduction of the October 2021 Facebook global outage (11 native Cisco IOS routers + 3 service planes). Compare raw fragmented .cfg input & blind bulk-shutdown cascade (0/3) against Batfish + Dynamic Ontology preprocessed semantic input & pre-change guardrail (3/3).',
    ),
    footnote: tr(
      '场景基于 2021 Facebook 全球 BGP/DNS 级联断网事件简化建模（11 台思科路由器 + 3 大依赖平面，统一风格 Kenney CC0 三维模型）。点击「重新开始」可随时重放 8 步导览。',
      'Simplified reproduction of the 2021 Facebook global BGP/DNS outage (11 Cisco routers + 3 service planes; unified Kenney CC0 3D models). Click "Restart tour" to replay all 8 guided camera steps.',
    ),
    steps: [
      tr('事故与隐患', 'Incident & Risk'),
      tr('传统 Agent 输入/盲改', 'Traditional In/Out'),
      tr('本体+Batfish 输入/推演', 'Ontology+Batfish In/Out'),
      tr('应用安全方案', 'Apply Safe Plan'),
    ],
    restartBtn: tr('重新开始', 'Restart tour'),
    docksHide: tr('收起两侧', 'Hide panels'),
    docksShow: tr('展开对比', 'Show panels'),
    collapse: tr('收起', 'Hide'),
    expandLeft: tr('传统 Agent', 'Traditional'),
    expandRight: tr('动态本体 Agent', 'Ontology Agent'),
    layers: tr('分层', 'Layers'),
    topology: tr('拓扑', 'Topology'),
    rotate: tr('自动旋转', 'Auto-rotate'),
    reset: tr('复位视角', 'Reset view'),
    fullscreen: tr('全屏', 'Full screen'),
    planCaption: tr('拓扑图', 'Topology'),
    tradLabel: tr('对照方案 · 无本体', 'Baseline · No ontology'),
    tradPending: tr('待运行', 'Ready'),
    tradRun: tr('运行传统 AI Agent', 'Run Traditional Agent'),
    tradRerun: tr('重新运行传统 Agent', 'Re-run Traditional Agent'),
    tradInputTitle: tr('输入给传统 Agent（零散原始 .cfg 文本）', 'Input to Traditional Agent (Raw fragmented .cfg)'),
    tradEmpty: tr(
      '点击「下一步」或上方按钮执行传统 AI Agent，观察其仅凭原始文本下发批量断链命令引发的全球断网雪崩。',
      'Click "Next" or Run above to execute the Traditional AI Agent and see how bulk shutdown triggers a global BGP/DNS cascade.',
    ),
    tradCliLabel: tr('传统 Agent 输出（黑盒批量断链 CLI）', 'Traditional Agent output (black-box bulk CLI)'),
    ontoLabel: tr('动态本体方案 · VKG + Batfish', 'Dynamic Ontology · VKG + Batfish'),
    ontoPending: tr('待运行', 'Ready'),
    ontoRun: tr('运行动态本体 Agent', 'Run Ontology Agent'),
    ontoRerun: tr('重新运行本体 Agent', 'Re-run Ontology Agent'),
    ontoApply: tr('应用安全方案到沙箱', 'Apply safe plan to sandbox'),
    ontoApplied: tr('已应用安全方案（重置）', 'Safe plan applied (Reset)'),
    ontoInputTitle: tr('经 Batfish + 动态本体处理后的输入（语义图谱）', 'Preprocessed Input (Batfish + Dynamic Ontology)'),
    ontoEmpty: tr(
      '点击「下一步」或上方按钮执行动态本体 Agent，观察门禁如何拦截批量断链并生成安全单链维护方案（3/3 通过）。',
      'Click "Next" or Run above to watch the guardrail block bulk shutdown and compile a safe staged single-link drain (3/3 PASS).',
    ),
    ontoActionLabel: tr('改前门禁拦截、受控 Action 与 Batfish 差分', 'Guardrail block, constrained Action & Batfish diff'),
    ontoCliLabel: tr('自动编译的安全单链排空配置（仅 BACKBONE-A）', 'Compiled safe graceful-drain CLI (BACKBONE-A only)'),
    checksTitle: tr('Batfish 改前级联验收（3 项）', 'Batfish cascade checks (3)'),
    passTag: tr('通过', 'PASS'),
    tourSkip: tr('跳过导览', 'Skip tour'),
    tourPrev: tr('上一步', 'Back'),
    tourNext: tr('下一步', 'Next'),
    tourFinish: tr('完成导览', 'Finish tour'),
    mappingTitle: tr('映射与动态本体', 'Mappings & Dynamic Ontology'),
    mappingDesc: tr(
      'OBDA 映射保留原生思科配置与 Batfish 协议表不迁移；OWL 2 RL 本体显式建模骨干冗余对、权威 DNS 自动撤路由触发器与远程运维带内传递依赖。',
      'OBDA mappings keep native Cisco configs and Batfish tables in place while OWL 2 RL models redundant backbone pairs, DNS BGP triggers, and transitive in-band ops lockout chains.',
    ),
    mappingLabel: tr('OBDA 映射规则（节选）', 'OBDA mapping rules (excerpt)'),
    ontologyLabel: tr('动态本体定义（Turtle）', 'Dynamic ontology (Turtle)'),
    mappingNote: tr(
      '先由 Batfish 算清协议真相，再经 OWL 公理压缩为高密度语义输入——新增任何依赖核心机房的边缘节点都会自动纳入级联爆炸半径分析。',
      'Batfish resolves control-plane truth first and OWL distills compact semantic input—any new dependent edge node automatically inherits cascade checks.',
    ),
    dataTitle: tr('底层源数据（11 台思科路由器与 3 大依赖平面）', 'Underlying source data (11 Cisco routers & 3 service planes)'),
    dataDesc: tr(
      '原始思科配置文件中只有分散在不同文件里的 BGP neighbor 与 ip sla / track 语句，不存在“不可同时切断的冗余骨干对”或“带内运维反锁链”字段——这些全局语义由 Batfish 与动态本体实时补齐。',
      'Raw Cisco configs only hold scattered BGP neighbor and ip sla / track lines; redundancy pairs and in-band lockout chains are inferred dynamically by Batfish and OWL.',
    ),
    routersCap: tr('思科骨干与权威 DNS 路由器', 'Cisco backbone & authoritative DNS routers'),
    assetsCap: tr('业务入口、核心机房与远程运维平面', 'Public entry, core DC & remote ops planes'),
    pointsTitle: tr('为什么需要动态本体 + Batfish？', 'Why Dynamic Ontology + Batfish?'),
    points: [
      [
        tr('重构给 Agent 的语义输入', 'Semantic input distilled for Agents'),
        tr(
          '把分散在 11 台设备、上千 token 的零散 .cfg 裸文本，经 Batfish 协议解析与 OWL 公理推理压缩为高密度语义图谱，让 Agent 一眼看清冗余约束与禁区。',
          'Replaces ~3,400 tokens of raw .cfg lines with a ~410-token Batfish-parsed & OWL-inferred graph highlighting redundancy rules and lockout hazards.',
        ),
      ],
      [
        tr('跨设备级联爆炸半径推演', 'Cross-device cascade prediction'),
        tr(
          '通过 :AutoBGPWithdrawTrigger 与传递属性 :dependsOn+，改前即可推演出“骨干全断 -> DNS 自动撤路由 -> 远程运维反锁”的多米诺骨牌链。',
          'Models :AutoBGPWithdrawTrigger and transitive :dependsOn+ to expose the exact domino chain before deployment.',
        ),
      ],
      [
        tr('受控 Action 与改前仿真门禁', 'Constrained Action & pre-change gate'),
        tr(
          '彻底告别黑盒批量下发 CLI：在生效前用 Batfish 控制平面差分拦截危险变更，自动转为安全分阶段单链排空并输出白盒可审计结论。',
          'Blocks bulk shutdown pre-change with Batfish BGP/reachability diff and automatically compiles a safe single-link graceful drain.',
        ),
      ],
    ] as [string, string][],
    functionsCaption: tr(
      '动态本体行为层（Function / Action）与 Batfish 底层能力对应',
      'Dynamic ontology behavioral layer (Function / Action) mapped to Batfish',
    ),
    colInterface: tr('动态本体接口', 'Ontology interface'),
    colEngine: tr('Batfish 底层能力', 'Batfish engine'),
    colMeaning: tr('语义与防雪崩价值', 'Cascade-prevention value'),
    functions: [
      [
        'fn:ResolveBackboneRedundancy()',
        'bgpSessionStatus + bgpRib',
        tr('结合 OWL 存在量词公理识别 :CriticalBackboneNode 冗余对，强制 minActive >= 1', 'Infers :CriticalBackboneNode pairs via OWL and enforces minActive >= 1'),
      ],
      [
        'fn:DetectBGPWithdrawCascade()',
        'routePolicies + reachability',
        tr('关联 ip sla / track 探活与 BGP 宣告策略，改前预警双权威 DNS 自动撤路由风险', 'Links ip sla / track probes to BGP export rules to predict DNS withdrawal pre-change'),
      ],
      [
        'fn:TraceManagementLockout()',
        'differentialReachability + dependsOn+',
        tr('跨跳追踪远程运维通道依赖链，防止带内耦合导致工程师被锁在系统门外', 'Traces multi-hop remote ops dependencies so engineers are never locked out'),
      ],
      [
        'act:DrainBackboneLink()',
        tr('受控模板编译 -> Cisco Graceful Drain', 'Constrained compiler -> Cisco Graceful Drain'),
        tr('前置本体校验 + Batfish 3/3 级联门禁通过后，仅对单条链路编译优雅排空配置', 'Compiles single-link graceful BGP drain only after ontology & 3/3 checks pass'),
      ],
    ] as [string, string, string][],
    footerNote: tr(
      'VKG 工业数字孪生演示 · 思科骨干网络与动态本体输入/输出对比',
      'VKG Industrial Demos · Cisco Backbone NetOps & Dynamic Ontology',
    ),
  };
}

function getTourSteps() {
  return [
    {
      stageIdx: 0,
      leftOpen: false,
      rightOpen: false,
      focus: 'overview' as const,
      marker: tr('例行维护任务：评估骨干网容量', 'Routine task: Backbone capacity maintenance'),
      title: tr('真实事件背景：2021 Facebook 全球断网 6 小时简化复现', 'Real Incident: 2021 Facebook 6-Hour Global Outage (Simplified)'),
      text: tr(
        '2021 年 10 月 4 日，一次常规的骨干网容量评估维护意外切断了连接核心机房的全部骨干链路，导致 Facebook / Instagram / WhatsApp 从互联网消失 6 小时。本场景用 11 台思科路由器与 3 大平面复现这一经典运维任务：安全下线骨干链路维护，同时确保业务不断、运维不失联。',
        'On Oct 4, 2021, a routine backbone capacity maintenance cut all backbone links to core data centers, erasing Facebook/Instagram/WhatsApp for 6 hours. This 14-node Cisco network reproduces the exact operational challenge: perform backbone maintenance with zero global outage or lockout.',
      ),
    },
    {
      stageIdx: 0,
      leftOpen: false,
      rightOpen: false,
      focus: 'cascade-risk' as const,
      marker: tr('DNS-EDGE：骨干全断即撤销公网 BGP', 'DNS-EDGE: Auto-withdraws BGP on backbone loss'),
      title: tr('隐患 ①：骨干全断 → 双权威 DNS 自动撤销公网 BGP', 'Risk ①: Backbone Cut -> Dual DNS Withdraws Public BGP'),
      text: tr(
        '镜头聚焦骨干与边缘区：双权威 DNS（DNS-EDGE-01 / 02）配置了自动健康探活——一旦主备骨干（BACKBONE-A 与 BACKBONE-B）同时断开、连不到核心机房，它们就会自动撤销公网 BGP 路由宣告，让全球三区用户瞬间“找不到”网站。',
        'Zooming into the backbone & DNS edge: DNS-EDGE-01 and 02 run automated health probes—if both BACKBONE-A and BACKBONE-B lose connectivity to the core data centers, they automatically withdraw public BGP routes, erasing the service globally.',
      ),
    },
    {
      stageIdx: 0,
      leftOpen: false,
      rightOpen: false,
      focus: 'mgmt-lockout' as const,
      marker: tr('远程运维：共用生产骨干，断网即被反锁', 'Remote Ops: Shares backbone -> lockout risk'),
      title: tr('隐患 ②：带内耦合反锁 → 远程运维通道随之失联', 'Risk ②: In-Band Coupling -> Remote Ops Locked Out'),
      text: tr(
        '镜头转向右下角「远程运维通道」：它并非独立带外网络，而是与生产业务共用同一张骨干网与权威 DNS。一旦骨干全断并触发 DNS 撤路由，工程师的远程登录与回滚通道也会同步中断，彻底被锁在系统门外。',
        'Panning to Remote Ops Mgmt on the bottom-right: it is not truly out-of-band—it shares the same backbone and DNS. Once both backbones are severed and BGP is withdrawn, remote recovery is cut off and engineers are locked out.',
      ),
    },
    {
      stageIdx: 1,
      leftOpen: true,
      rightOpen: false,
      focus: 'trad-input' as const,
      marker: tr('传统 Agent 仅见零散 .cfg 裸文本', 'Traditional Agent sees raw .cfg lines only'),
      title: tr('输入 ①：给传统 AI Agent 的原始输入（零散 .cfg 裸文本）', 'Input ①: Raw Input to Traditional AI Agent'),
      text: tr(
        '请看左侧亮框中的「INPUT」：传统 AI Agent 拿到的只是自然语言维护工单 + 分散在 11 份思科文件里的原始配置行（约 3,400 tokens）。这些裸文本里没有任何“主备骨干不可同断”“双 DNS 自动撤路由”或“运维同网耦合”的高层语义关联。',
        'Look at the highlighted INPUT box on the left: the Traditional AI Agent receives only a plain-text ticket plus raw Cisco CLI lines scattered across 11 files (~3,400 tokens), with zero semantic link between redundancy, dual DNS BGP withdrawal, or ops lockout.',
      ),
    },
    {
      stageIdx: 1,
      leftOpen: true,
      rightOpen: false,
      focus: 'trad-outage' as const,
      marker: tr('DNS 自动撤销 BGP · 全球失联 + 运维反锁！', 'DNS withdrew BGP · Blackout & lockout!'),
      title: tr('传统 AI Agent 执行结果：盲改批量断链引发全网雪崩（0/3）', 'Traditional AI Agent Execution: Bulk Shutdown Triggers Outage (0/3)'),
      text: tr(
        '传统 Agent 看到工单要求“下线骨干 BGP”，便直接生成批量 shutdown 脚本同时切断 BACKBONE-A 与 BACKBONE-B！三维场景中的红色脉冲实时重演当年惨剧：骨干全断 -> DNS 自动撤销公网 BGP -> 全球失联且远程运维彻底反锁（Batfish 0/3 全挂）。',
        'Following the literal ticket, the Traditional Agent shuts down both BACKBONE-A and BACKBONE-B together. Crimson pulses replay the 2021 catastrophe in 3D: both backbones severed -> DNS withdraws public BGP -> global blackout & remote ops locked out (0/3).',
      ),
    },
    {
      stageIdx: 2,
      leftOpen: false,
      rightOpen: true,
      focus: 'onto-input' as const,
      marker: tr('Batfish 解析 + OWL 公理生成结构化输入', 'Batfish + OWL distills structured input'),
      title: tr('输入 ②：经 Batfish + 动态本体处理后的输入（结构化语义图谱）', 'Input ②: Batfish + Dynamic Ontology Preprocessed Input'),
      text: tr(
        '现在看右侧亮框中的「VKG + BATFISH」输入，同时三维图展开为四层 VKG 结构：Batfish 先把 11 份思科配置算清全网 BGP 最小割与 SLA 探活规则，再经 OBDA 映射与 OWL 2 RL 公理推导，压缩成约 410 tokens 的强语义输入——明确标出“骨干最小冗余 >= 1”“双 DNS 自动撤路由触发器”和“运维传递反锁链”！',
        'Now look at the highlighted VKG + BATFISH input on the right as the 3D view unfolds into 4 VKG layers: Batfish resolves real BGP cutsets & SLA probes across 11 routers, and OWL 2 RL distills them into ~410 tokens of explicit constraints.',
      ),
    },
    {
      stageIdx: 2,
      leftOpen: false,
      rightOpen: true,
      focus: 'onto-safe' as const,
      marker: tr('门禁拦截全量断链 · 仅排空 BACKBONE-A（3/3）', 'Bulk cut blocked · Drain BACKBONE-A only'),
      title: tr('动态本体 + Batfish + Agent：改前门禁拦截与安全单链排空（3/3）', 'Dynamic Ontology + Batfish Execution: Guardrail & Staged Drain (3/3)'),
      text: tr(
        '基于这份高质量语义输入，Agent 拒绝并发断链，自动调用受约束动作 act:DrainBackboneLink 仅对 BACKBONE-A 做优雅排空并锁定 BACKBONE-B 兜底承载；Batfish 改前级联差分验证 3/3 全部通过，输出白盒可审计结论与标准思科配置。',
        'Armed with this structured input, the Agent rejects bulk shutdown and invokes constrained act:DrainBackboneLink to gracefully drain BACKBONE-A while locking BACKBONE-B active. Batfish pre-change cascade diff passes 3/3 with a white-box audit trail.',
      ),
    },
    {
      stageIdx: 3,
      leftOpen: true,
      rightOpen: true,
      showApply: true,
      focus: 'repaired' as const,
      marker: tr('点击按钮应用安全单链排空方案', 'Click to apply safe staged drain'),
      title: tr('左右完整对比 & 一键应用安全方案到沙箱', 'Full Side-by-Side Comparison & Apply Safe Plan to Sandbox'),
      text: tr(
        '左右两侧现已并排展开在三维图外侧，可直观对比双 Agent 的「输入差异」与「输出/验收差异」。点击「应用安全方案到沙箱」，观察三维网络进入安全分阶段维护态：BACKBONE-A 琥珀色排空、BACKBONE-B 与权威 DNS、远程运维全部绿色畅通！',
        'Both panels now sit side-by-side outside the 3D scene so you can compare both Input and Output directly. Click "Apply safe plan" to watch BACKBONE-A drain in amber while BACKBONE-B, DNS-EDGE and Remote Ops stay green and online.',
      ),
    },
  ];
}

function renderStaticHtml(): string {
  const c = getPageCopy();
  const routers = NET_NODES.filter((n) => n.role !== 'asset');
  const assets = NET_NODES.filter((n) => n.role === 'asset');
  const themeLabel =
    document.documentElement.dataset.theme === 'light'
      ? getCommonString('themeLight', c.locale)
      : getCommonString('themeDark', c.locale);

  return `
    <header class="site-header">
      <div class="container header-inner">
        <a class="back-portal" data-portal-link href="${escapeHtml(buildPortalHref(c.locale))}" title="${escapeHtml(c.backTitle)}">
          ${escapeHtml(c.backLabel)}
        </a>
        <span class="brand">${escapeHtml(c.brand)}</span>
        <nav class="nav" aria-label="Main">
          ${c.nav.map(([lbl, href]) => `<a href="${href}">${escapeHtml(lbl)}</a>`).join('')}
        </nav>
        <div class="header-actions">
          <button type="button" class="hdr-btn hdr-btn-lang" data-lang-toggle aria-label="${escapeHtml(c.toggleMeta.ariaLabel)}" aria-pressed="${String(c.toggleMeta.ariaPressed)}">
            ${escapeHtml(c.toggleMeta.label)}
          </button>
          <button type="button" class="hdr-btn" data-theme-toggle>${escapeHtml(themeLabel)}</button>
        </div>
      </div>
    </header>

    <main id="main">
      <section class="hero-header">
        <div class="container">
          <p class="hero-label">${escapeHtml(c.label)}</p>
          <h1>${escapeHtml(c.title)}</h1>
          <p class="hero-desc">${escapeHtml(c.description)}</p>
        </div>
      </section>

      <section id="stage" class="explorer-wide">
        <div class="geo xp netops-xp" data-netops data-view="topology" data-left-open="false" data-right-open="false">
          <div class="netops-workspace" data-netops-workspace>
            <!-- Left Dock -->
            <aside class="dock dock-left" data-dock="left">
              <div class="dock-inner" data-left-scroll>
                <div class="dock-topbar">
                  <p class="panel-label">${escapeHtml(c.tradLabel)}</p>
                  <button type="button" class="dock-collapse" data-toggle-left>‹ ${escapeHtml(c.collapse)}</button>
                </div>
                <div class="agent-head">
                  <h3 class="agent-title title-risk">${escapeHtml(c.arena.traditional.title)}</h3>
                  <span class="score-badge" data-trad-badge data-state="idle">${escapeHtml(c.tradPending)}</span>
                </div>
                <div class="agent-cta-row">
                  <button type="button" class="agent-btn agent-btn-risk" data-run-trad>
                    <span data-label>${escapeHtml(c.tradRun)}</span>
                  </button>
                </div>
                <section class="io-card io-card-raw" data-trad-input-card>
                  <div class="io-head">
                    <span class="io-step-tag tag-raw">INPUT</span>
                    <p class="io-title">${escapeHtml(c.tradInputTitle)}</p>
                  </div>
                  <p class="io-meta">${escapeHtml(c.arena.traditional.inputMeta)}</p>
                  <pre><code>${escapeHtml(c.arena.traditional.rawInput)}</code></pre>
                  <p class="io-note io-note-risk">${escapeHtml(c.arena.traditional.inputFlaw)}</p>
                </section>
                <p class="agent-empty" data-trad-empty>${escapeHtml(c.tradEmpty)}</p>
                <div class="agent-body" data-trad-body hidden>
                  <div class="verdict verdict-risk">
                    ${c.arena.traditional.problems
                      .map(
                        (p) =>
                          `<p><b>${escapeHtml(p.label)}: </b>${escapeHtml(p.prefix)}<strong>${escapeHtml(p.accent)}</strong></p>`,
                      )
                      .join('')}
                  </div>
                  <div class="mini-code">
                    <p class="mini-code-label">${escapeHtml(c.tradCliLabel)}</p>
                    <pre><code>${escapeHtml(c.arena.traditional.blackboxCli)}</code></pre>
                  </div>
                  <div class="mini-checks">
                    <p class="mini-checks-label">${escapeHtml(c.checksTitle)}</p>
                    <ul role="list">
                      ${c.arena.traditional.checks
                        .map(
                          (chk) =>
                            `<li class="${chk.ok ? 'chk-ok' : 'chk-fail'}"><span>${escapeHtml(chk.label)}</span><b>${escapeHtml(chk.ok ? c.passTag : (chk.failTag ?? 'FAIL'))}</b></li>`,
                        )
                        .join('')}
                    </ul>
                  </div>
                </div>
              </div>
            </aside>

            <!-- Center 3D Stage -->
            <div class="stage netops-stage" data-netops-stage>
              <div class="viewport" data-netops-viewport>
                <div class="pins" data-netops-pins aria-hidden="true"></div>
                <p class="status" data-netops-status role="status"></p>

                <button type="button" class="edge-tab edge-tab-left" data-expand-left>${escapeHtml(c.expandLeft)} ›</button>
                <button type="button" class="edge-tab edge-tab-right" data-expand-right>‹ ${escapeHtml(c.expandRight)}</button>

                <ol class="steps netops-steps">
                  ${c.steps
                    .map(
                      (st, i) =>
                        `<li><button type="button" data-netops-step="${i}" aria-pressed="${i === 0 ? 'true' : 'false'}"><span>${i + 1}</span>${escapeHtml(st)}</button></li>`,
                    )
                    .join('')}
                </ol>

                <p class="sandbox-pill" data-sandbox-pill data-state="risk" aria-live="polite">
                  <i aria-hidden="true"></i>
                  <span data-sandbox-text></span>
                </p>

                <section class="tour" data-tour hidden aria-live="polite">
                  <div class="tour-progress" aria-hidden="true"><span data-tour-bar></span></div>
                  <p class="tour-step" data-tour-step></p>
                  <h3 class="tour-title" data-tour-title></h3>
                  <p class="tour-text" data-tour-text></p>
                  <div class="tour-actions">
                    <button type="button" class="tour-skip" data-tour-skip>${escapeHtml(c.tourSkip)}</button>
                    <button type="button" class="tour-prev" data-tour-prev>${escapeHtml(c.tourPrev)}</button>
                    <button type="button" class="tour-apply" data-tour-apply hidden><span data-label>${escapeHtml(c.ontoApply)}</span></button>
                    <button type="button" class="tour-next" data-tour-next>${escapeHtml(c.tourNext)}</button>
                  </div>
                </section>

                <div class="toolbar" role="group">
                  <button type="button" class="tour-trigger" data-netops-restart>${escapeHtml(c.restartBtn)}</button>
                  <button type="button" data-toggle-both aria-pressed="false"><span data-label>${escapeHtml(c.docksShow)}</span></button>
                  <button type="button" data-netops-view aria-pressed="false"><span data-label>${escapeHtml(c.topology)}</span></button>
                  <button type="button" data-netops-rotate aria-pressed="false">${escapeHtml(c.rotate)}</button>
                  <button type="button" data-netops-reset>${escapeHtml(c.reset)}</button>
                  <button type="button" data-netops-fullscreen aria-pressed="false">${escapeHtml(c.fullscreen)}</button>
                </div>

                <figure class="planbox netops-planbox">
                  <canvas data-netops-plan data-geo-plan role="img"></canvas>
                  <figcaption>${escapeHtml(c.planCaption)} <span>11 IOS</span></figcaption>
                </figure>
              </div>
            </div>

            <!-- Right Dock -->
            <aside class="dock dock-right" data-dock="right">
              <div class="dock-inner" data-right-scroll>
                <div class="dock-topbar">
                  <p class="panel-label">${escapeHtml(c.ontoLabel)}</p>
                  <button type="button" class="dock-collapse" data-toggle-right>${escapeHtml(c.collapse)} ›</button>
                </div>
                <div class="agent-pane" data-onto-pane>
                  <div class="agent-head">
                    <h3 class="agent-title title-ok">${escapeHtml(c.arena.ontology.title)}</h3>
                    <span class="score-badge" data-onto-badge data-state="idle">${escapeHtml(c.ontoPending)}</span>
                  </div>
                  <div class="agent-cta-row">
                    <button type="button" class="agent-btn agent-btn-primary" data-run-onto><span data-label>${escapeHtml(c.ontoRun)}</span></button>
                    <button type="button" class="agent-btn agent-btn-ok" data-apply-sandbox disabled><span data-label>${escapeHtml(c.ontoApply)}</span></button>
                  </div>
                  <section class="io-card io-card-onto" data-onto-input-card>
                    <div class="io-head">
                      <span class="io-step-tag tag-onto">VKG + BATFISH</span>
                      <p class="io-title">${escapeHtml(c.ontoInputTitle)}</p>
                    </div>
                    <p class="io-meta">${escapeHtml(c.arena.ontology.inputMeta)}</p>
                    <pre><code>${escapeHtml(c.arena.ontology.processedInput)}</code></pre>
                    <p class="io-note io-note-ok">${escapeHtml(c.arena.ontology.inputStrength)}</p>
                  </section>
                  <p class="agent-empty" data-onto-empty>${escapeHtml(c.ontoEmpty)}</p>
                  <div class="agent-body" data-onto-body hidden>
                    <div class="verdict verdict-ok">
                      ${c.arena.ontology.advantages
                        .map(
                          (a) =>
                            `<p><b>${escapeHtml(a.label)}: </b>${escapeHtml(a.prefix)}<strong>${escapeHtml(a.accent)}</strong></p>`,
                        )
                        .join('')}
                    </div>
                    <div class="mini-code">
                      <p class="mini-code-label">${escapeHtml(c.ontoActionLabel)}</p>
                      <pre><code>${escapeHtml(c.arena.ontology.actionLog)}</code></pre>
                    </div>
                    <details class="cli-details">
                      <summary>${escapeHtml(c.ontoCliLabel)}</summary>
                      <pre><code>${escapeHtml(c.arena.ontology.compiledCli)}</code></pre>
                    </details>
                    <div class="mini-checks">
                      <p class="mini-checks-label">${escapeHtml(c.checksTitle)}</p>
                      <ul role="list">
                        ${c.arena.ontology.checks
                          .map(
                            (chk) =>
                              `<li class="chk-ok"><span>${escapeHtml(chk.label)}</span><b>${escapeHtml(c.passTag)}</b></li>`,
                          )
                          .join('')}
                      </ul>
                    </div>
                  </div>
                </div>
                <div class="node-inspector" data-netops-info hidden aria-live="polite"></div>
              </div>
            </aside>
          </div>
        </div>
        <p class="footnote">${escapeHtml(c.footnote)}</p>
      </section>

      <section class="section section-rule" aria-labelledby="mapping-title">
        <div class="container">
          <header class="section-head-block">
            <h2 id="mapping-title">${escapeHtml(c.mappingTitle)}</h2>
            <p>${escapeHtml(c.mappingDesc)}</p>
          </header>
          <div class="mapping-grid">
            <div class="codebox">
              <p class="codebox-label">${escapeHtml(c.mappingLabel)}</p>
              <pre><code>${highlight(obdaMappings())}</code></pre>
            </div>
            <div class="mapping-side">
              <div class="codebox">
                <p class="codebox-label">${escapeHtml(c.ontologyLabel)}</p>
                <pre><code>${highlight(ontologyTtl())}</code></pre>
              </div>
              <p class="note">${escapeHtml(c.mappingNote)}</p>
            </div>
          </div>
        </div>
      </section>

      <section class="section section-rule" aria-labelledby="data-title">
        <div class="container">
          <header class="section-head-block">
            <h2 id="data-title">${escapeHtml(c.dataTitle)}</h2>
            <p>${escapeHtml(c.dataDesc)}</p>
          </header>
          <div class="tables">
            <figure class="table-card">
              <figcaption>${escapeHtml(c.routersCap)} <span>${routers.length}</span></figcaption>
              <table>
                <thead><tr><th>hostname</th><th>raw_class</th><th>inferred_class</th><th>status</th></tr></thead>
                <tbody>
                  ${routers
                    .map(
                      (r) =>
                        `<tr><td><b>${escapeHtml(nodeName(r))}</b></td><td class="mono">${escapeHtml(r.rawClass)}</td><td class="mono">${escapeHtml(r.inferredClass ?? '-')}</td><td>${escapeHtml(tr(r.detailZh, r.detailEn))}</td></tr>`,
                    )
                    .join('')}
                </tbody>
              </table>
            </figure>
            <figure class="table-card">
              <figcaption>${escapeHtml(c.assetsCap)} <span>${assets.length}</span></figcaption>
              <table>
                <thead><tr><th>plane</th><th>endpoint</th><th>inferred_class</th><th>risk / policy</th></tr></thead>
                <tbody>
                  ${assets
                    .map(
                      (a) =>
                        `<tr><td><b>${escapeHtml(nodeName(a))}</b></td><td class="mono">${escapeHtml(a.ip)}</td><td class="mono">${escapeHtml(a.inferredClass ?? a.rawClass)}</td><td>${escapeHtml(tr(a.detailZh, a.detailEn))}</td></tr>`,
                    )
                    .join('')}
                </tbody>
              </table>
            </figure>
          </div>
        </div>
      </section>

      <section class="section section-rule" aria-labelledby="points-title">
        <div class="container">
          <header class="section-head-block">
            <h2 id="points-title">${escapeHtml(c.pointsTitle)}</h2>
          </header>
          <ul class="points" role="list">
            ${c.points
              .map(([title, text]) => `<li class="point"><h3>${escapeHtml(title)}</h3><p>${escapeHtml(text)}</p></li>`)
              .join('')}
          </ul>
          <figure class="functions">
            <figcaption>${escapeHtml(c.functionsCaption)}</figcaption>
            <table>
              <thead><tr><th>${escapeHtml(c.colInterface)}</th><th>${escapeHtml(c.colEngine)}</th><th>${escapeHtml(c.colMeaning)}</th></tr></thead>
              <tbody>
                ${c.functions
                  .map(
                    ([iface, eng, mean]) =>
                      `<tr><td><code>${escapeHtml(iface)}</code></td><td><code>${escapeHtml(eng)}</code></td><td>${escapeHtml(mean)}</td></tr>`,
                  )
                  .join('')}
              </tbody>
            </table>
          </figure>
        </div>
      </section>
    </main>

    <footer class="site-footer">
      <div class="container footer-inner">
        <span>${escapeHtml(c.footerNote)}</span>
        <a href="${escapeHtml(buildPortalHref(c.locale))}">${escapeHtml(c.backLabel)}</a>
      </div>
    </footer>
  `;
}

let activeScene: NetopsScene | null = null;
let mountAbort: AbortController | null = null;
let savedState = {
  selected: null as string | null,
  tradDone: false,
  ontoDone: false,
  repaired: false,
  outageShown: false,
  leftOpen: false,
  rightOpen: false,
  sceneView: 'topology' as View,
  tourIndex: 0,
};

function mountApp(): void {
  mountAbort?.abort();
  activeScene?.dispose();
  activeScene = null;

  const controller = new AbortController();
  mountAbort = controller;
  const { signal } = controller;

  const app = document.getElementById('app')!;
  const copy = getPageCopy();
  document.title = copy.pageTitle;
  app.innerHTML = renderStaticHtml();

  const root = app.querySelector<HTMLElement>('[data-netops]')!;
  const stage = root.querySelector<HTMLElement>('[data-netops-stage]')!;
  const viewport = root.querySelector<HTMLElement>('[data-netops-viewport]')!;
  const pinLayer = root.querySelector<HTMLElement>('[data-netops-pins]')!;
  const status = root.querySelector<HTMLElement>('[data-netops-status]')!;
  const stepButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-netops-step]')];
  const sandboxPill = root.querySelector<HTMLElement>('[data-sandbox-pill]')!;
  const sandboxText = root.querySelector<HTMLElement>('[data-sandbox-text]')!;
  const plan = root.querySelector<HTMLCanvasElement>('[data-netops-plan]')!;

  const langBtn = app.querySelector<HTMLButtonElement>('[data-lang-toggle]')!;
  const themeBtn = app.querySelector<HTMLButtonElement>('[data-theme-toggle]')!;
  const toggleLeftBtn = root.querySelector<HTMLButtonElement>('[data-toggle-left]')!;
  const toggleRightBtn = root.querySelector<HTMLButtonElement>('[data-toggle-right]')!;
  const expandLeftBtn = root.querySelector<HTMLButtonElement>('[data-expand-left]')!;
  const expandRightBtn = root.querySelector<HTMLButtonElement>('[data-expand-right]')!;
  const toggleBothBtn = root.querySelector<HTMLButtonElement>('[data-toggle-both]')!;
  const leftScroll = root.querySelector<HTMLElement>('[data-left-scroll]')!;
  const rightScroll = root.querySelector<HTMLElement>('[data-right-scroll]')!;

  const restartBtn = root.querySelector<HTMLButtonElement>('[data-netops-restart]')!;
  const viewBtn = root.querySelector<HTMLButtonElement>('[data-netops-view]')!;
  const rotateBtn = root.querySelector<HTMLButtonElement>('[data-netops-rotate]')!;
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-netops-reset]')!;
  const fsBtn = root.querySelector<HTMLButtonElement>('[data-netops-fullscreen]')!;

  const tradBadge = root.querySelector<HTMLElement>('[data-trad-badge]')!;
  const runTradBtn = root.querySelector<HTMLButtonElement>('[data-run-trad]')!;
  const tradInputCard = root.querySelector<HTMLElement>('[data-trad-input-card]')!;
  const tradEmpty = root.querySelector<HTMLElement>('[data-trad-empty]')!;
  const tradBody = root.querySelector<HTMLElement>('[data-trad-body]')!;

  const ontoPane = root.querySelector<HTMLElement>('[data-onto-pane]')!;
  const ontoBadge = root.querySelector<HTMLElement>('[data-onto-badge]')!;
  const runOntoBtn = root.querySelector<HTMLButtonElement>('[data-run-onto]')!;
  const applySandboxBtn = root.querySelector<HTMLButtonElement>('[data-apply-sandbox]')!;
  const ontoInputCard = root.querySelector<HTMLElement>('[data-onto-input-card]')!;
  const ontoEmpty = root.querySelector<HTMLElement>('[data-onto-empty]')!;
  const ontoBody = root.querySelector<HTMLElement>('[data-onto-body]')!;
  const info = root.querySelector<HTMLElement>('[data-netops-info]')!;

  const tourBox = root.querySelector<HTMLElement>('[data-tour]')!;
  const tourBar = root.querySelector<HTMLElement>('[data-tour-bar]')!;
  const tourStepEl = root.querySelector<HTMLElement>('[data-tour-step]')!;
  const tourTitleEl = root.querySelector<HTMLElement>('[data-tour-title]')!;
  const tourTextEl = root.querySelector<HTMLElement>('[data-tour-text]')!;
  const tourSkipBtn = root.querySelector<HTMLButtonElement>('[data-tour-skip]')!;
  const tourPrevBtn = root.querySelector<HTMLButtonElement>('[data-tour-prev]')!;
  const tourApplyBtn = root.querySelector<HTMLButtonElement>('[data-tour-apply]')!;
  const tourNextBtn = root.querySelector<HTMLButtonElement>('[data-tour-next]')!;

  let view: PlanView | null = null;
  let autoRotate = false;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const themeMode = (): Mode =>
    document.documentElement.dataset.theme === 'light' ? 'day' : 'night';

  const setActiveStage = (idx: number) => {
    stepButtons.forEach((btn, i) => {
      btn.setAttribute('aria-pressed', String(i === idx));
      btn.classList.toggle('is-done', i < idx);
    });
  };

  const setDocks = (l: boolean, r: boolean) => {
    savedState.leftOpen = l;
    savedState.rightOpen = r;
    root.dataset.leftOpen = String(l);
    root.dataset.rightOpen = String(r);
    const any = l || r;
    toggleBothBtn.setAttribute('aria-pressed', String(any));
    const lbl = toggleBothBtn.querySelector<HTMLElement>('[data-label]');
    if (lbl) lbl.textContent = any ? copy.docksHide : copy.docksShow;
  };

  const setInputHighlight = (which: 'trad' | 'onto' | null) => {
    tradInputCard.classList.toggle('is-focus-box', which === 'trad');
    ontoInputCard.classList.toggle('is-focus-box', which === 'onto');
    if (which === 'trad') leftScroll.scrollTop = 0;
    if (which === 'onto') rightScroll.scrollTop = 0;
  };

  const syncViewUi = (v: View) => {
    savedState.sceneView = v;
    root.dataset.view = v === 'layers' ? 'layers' : 'city';
    viewBtn.setAttribute('aria-pressed', String(v === 'layers'));
    const lbl = viewBtn.querySelector<HTMLElement>('[data-label]');
    if (lbl) lbl.textContent = v === 'layers' ? copy.layers : copy.topology;
  };

  const drawPlan = () => {
    const ctx = plan.getContext('2d');
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    const width = plan.clientWidth;
    const height = plan.clientHeight;
    if (!width || !height) return;
    plan.width = Math.round(width * ratio);
    plan.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const css = getComputedStyle(root);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const pad = 10;
    const scale = Math.min((width - pad * 2) / 990, (height - pad * 2) / 470);
    const ox = width / 2;
    const oy = height / 2;
    const toPlan = (x: number, z: number) => ({ x: ox + x * scale, y: oy + z * scale });

    for (const link of NET_LINKS) {
      const a = byId.get(link.from)!;
      const b = byId.get(link.to)!;
      const pa = toPlan(a.pos[0], a.pos[1]);
      const pb = toPlan(b.pos[0], b.pos[1]);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo((pa.x + pb.x) / 2, pa.y);
      ctx.lineTo((pa.x + pb.x) / 2, pb.y);
      ctx.lineTo(pb.x, pb.y);
      const isDashed = link.kind === 'healthcheck' || link.kind === 'mgmt';
      if (savedState.repaired) {
        ctx.strokeStyle =
          link.kind === 'backbone-a'
            ? '#f2b35e'
            : link.kind === 'backbone-b' || link.kind === 'public' || isDashed
              ? '#2fb67c'
              : color('--line-strong');
      } else if (savedState.outageShown && link.kind !== 'core') {
        ctx.strokeStyle = '#e24c58';
      } else {
        ctx.strokeStyle =
          link.kind === 'healthcheck'
            ? '#f2b35e'
            : link.kind === 'mgmt'
              ? '#e24c58'
              : color('--line-strong');
      }
      ctx.lineWidth = isDashed ? 1.6 : 1.1;
      ctx.setLineDash(isDashed ? [3, 2] : []);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    for (const node of NET_NODES) {
      const p = toPlan(node.pos[0], node.pos[1]);
      let fill = color('--muted');
      if (savedState.repaired) {
        if (node.id === 'bb-a') fill = '#f2b35e';
        else if (
          node.id === 'bb-b' ||
          node.id === 'dns-01' ||
          node.id === 'dns-02' ||
          node.id === 'opsmgmt'
        ) {
          fill = '#2fb67c';
        }
      } else if (
        savedState.outageShown &&
        (node.id === 'bb-a' ||
          node.id === 'bb-b' ||
          node.id === 'dns-01' ||
          node.id === 'dns-02' ||
          node.id === 'opsmgmt')
      ) {
        fill = '#e24c58';
      } else if (node.id === savedState.selected) {
        fill = color('--accent');
      } else if (node.role === 'dns') {
        fill = '#f2b35e';
      } else if (node.id === 'opsmgmt') {
        fill = '#e24c58';
      }
      ctx.fillStyle = fill;
      const r = node.id === savedState.selected ? 4.8 : 3.3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (view) {
      const p = toPlan(
        Math.max(-495, Math.min(495, view.x)),
        Math.max(-235, Math.min(235, view.z)),
      );
      ctx.save();
      ctx.translate(Math.max(6, Math.min(width - 6, p.x)), Math.max(6, Math.min(height - 6, p.y)));
      ctx.rotate(view.angle);
      ctx.fillStyle = color('--ink');
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(2.8, 3);
      ctx.lineTo(0, 1.5);
      ctx.lineTo(-2.8, 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  };

  const renderInfo = () => {
    if (!savedState.selected) {
      info.hidden = true;
      ontoPane.hidden = false;
      return;
    }
    const node: NetNode | undefined = byId.get(savedState.selected);
    if (!node) {
      info.hidden = true;
      ontoPane.hidden = false;
      return;
    }
    const rows =
      savedState.repaired && node.repairedSourceRowsZh
        ? getLocale() === 'en'
          ? (node.repairedSourceRowsEn ?? node.sourceRowsEn)
          : node.repairedSourceRowsZh
        : getLocale() === 'en'
          ? node.sourceRowsEn
          : node.sourceRowsZh;
    const subtitle =
      savedState.repaired && node.repairedDetailZh
        ? tr(node.repairedDetailZh, node.repairedDetailEn ?? node.repairedDetailZh)
        : tr(node.detailZh, node.detailEn);

    setDocks(savedState.leftOpen, true);
    ontoPane.hidden = true;
    info.hidden = false;
    info.innerHTML = `
      <button type="button" class="info-close" data-info-close>${escapeHtml(tr('← 返回动态本体 Agent', '← Back to Ontology Agent'))}</button>
      <p class="info-kind">${escapeHtml(node.inferredClass ?? node.rawClass)}</p>
      <h3 class="info-title">${escapeHtml(nodeName(node))}</h3>
      <p class="info-text">${escapeHtml(subtitle)}</p>
      <p class="info-label">${escapeHtml(tr('底层数据源', 'Data source'))} · ${escapeHtml(node.sourceTable)}</p>
      <dl class="info-row">
        ${rows.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}
      </dl>
      <p class="info-label">${escapeHtml(tr('虚拟三元组与本体推理', 'Virtual triples & OWL inference'))} · ${escapeHtml(node.mappingId)}</p>
      <pre class="code"><code>${highlight(node.triples(savedState.repaired))}</code></pre>
    `;
    info.querySelector<HTMLButtonElement>('[data-info-close]')?.addEventListener(
      'click',
      () => selectNode(null),
      { signal },
    );
  };

  const syncSceneQuery = () => {
    const run = runBoundaryQuery(savedState.repaired);
    activeScene?.showQuery({
      hits: run.hits.map((h) => ({ id: h.id, label: h.detail, risk: h.risk })),
      plan: run.plan,
      repaired: savedState.repaired,
    });
  };

  const selectNode = (id: string | null) => {
    savedState.selected = id;
    renderInfo();
    drawPlan();
    activeScene?.select(id);
  };

  const syncSandboxState = (nextRepaired: boolean, flyToRepaired = false) => {
    savedState.repaired = nextRepaired;
    if (nextRepaired) savedState.outageShown = false;

    sandboxPill.dataset.state = nextRepaired ? 'ok' : 'risk';
    sandboxText.textContent = nextRepaired
      ? tr(
          '沙箱状态：BACKBONE-A 安全单链排空 · BACKBONE-B 全量承载 · DNS 与运维零中断',
          'Sandbox: BACKBONE-A safely drained · BACKBONE-B active · DNS & Ops online',
        )
      : savedState.outageShown
        ? tr(
            '灾难演示：骨干主备全断 -> DNS 撤销公网 BGP -> 全球失联且运维被反锁！',
            'Outage: Both backbones cut -> DNS withdrew BGP -> Global blackout & ops locked out!',
          )
        : tr(
            '沙箱状态：待执行骨干网容量维护（存在全网级联断网与运维反锁风险）',
            'Sandbox: Pending backbone maintenance (cascading outage & lockout risk)',
          );

    applySandboxBtn.disabled = !savedState.ontoDone;
    applySandboxBtn.setAttribute('aria-pressed', String(nextRepaired));
    const applyLbl = applySandboxBtn.querySelector<HTMLElement>('[data-label]');
    if (applyLbl) applyLbl.textContent = nextRepaired ? copy.ontoApplied : copy.ontoApply;

    const tourApplyLbl = tourApplyBtn.querySelector<HTMLElement>('[data-label]');
    if (tourApplyLbl) {
      tourApplyLbl.textContent = nextRepaired
        ? tr('已应用（重置）', 'Applied (Reset)')
        : tr('应用安全方案到沙箱', 'Apply safe plan');
    }

    activeScene?.setRepaired(nextRepaired);
    syncSceneQuery();
    if (flyToRepaired && nextRepaired) {
      setActiveStage(3);
      syncViewUi('topology');
      activeScene?.focusTour(
        'repaired',
        tr('安全分阶段维护 · BACKBONE-B 稳定承载', 'Staged maintenance · BACKBONE-B active'),
      );
    }
    renderInfo();
    drawPlan();
  };

  const runTraditional = (withFocus = true) => {
    selectNode(null);
    setActiveStage(1);
    savedState.tradDone = true;
    savedState.outageShown = !savedState.repaired;
    tradBadge.dataset.state = 'risk';
    tradBadge.textContent = 'Batfish 0/3';
    tradEmpty.hidden = true;
    tradBody.hidden = false;
    const lbl = runTradBtn.querySelector<HTMLElement>('[data-label]');
    if (lbl) lbl.textContent = copy.tradRerun;
    if (savedState.repaired) syncSandboxState(false, false);
    else {
      sandboxPill.dataset.state = 'risk';
      sandboxText.textContent = tr(
        '灾难演示：骨干主备全断 -> DNS 撤销公网 BGP -> 全球失联且运维被反锁！',
        'Outage: Both backbones cut -> DNS withdrew BGP -> Global blackout & ops locked out!',
      );
    }
    if (withFocus) {
      setInputHighlight(null);
      syncViewUi('topology');
      activeScene?.focusTour(
        'trad-outage',
        tr('DNS 自动撤销 BGP · 全球失联 + 运维反锁！', 'DNS withdrew BGP · Blackout & lockout!'),
      );
      requestAnimationFrame(() => {
        tradBody.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
      });
    }
    drawPlan();
  };

  const runOntology = (withFocus = true) => {
    selectNode(null);
    setActiveStage(2);
    savedState.ontoDone = true;
    savedState.outageShown = false;
    ontoBadge.dataset.state = 'ok';
    ontoBadge.textContent = 'Batfish 3/3';
    ontoEmpty.hidden = true;
    ontoBody.hidden = false;
    applySandboxBtn.disabled = false;
    const lbl = runOntoBtn.querySelector<HTMLElement>('[data-label]');
    if (lbl) lbl.textContent = copy.ontoRerun;
    if (!savedState.repaired) {
      sandboxPill.dataset.state = 'risk';
      sandboxText.textContent = tr(
        'Batfish 改前门禁通过（3/3）：已拦截全量断链，可一键应用安全单链排空方案',
        'Batfish gate passed (3/3): Bulk cut blocked — ready to apply staged drain',
      );
    }
    if (withFocus) {
      setInputHighlight(null);
      syncViewUi('layers');
      syncSceneQuery();
      activeScene?.focusTour(
        'onto-safe',
        tr('门禁拦截全量断链 · 仅排空 BACKBONE-A（3/3）', 'Bulk cut blocked · Drain BACKBONE-A only'),
      );
      requestAnimationFrame(() => {
        ontoBody.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
      });
    }
    drawPlan();
  };

  const showTourStep = (index: number) => {
    const steps = getTourSteps();
    savedState.tourIndex = Math.max(0, Math.min(steps.length - 1, index));
    const step = steps[savedState.tourIndex];
    tourBox.hidden = false;
    setDocks(step.leftOpen, step.rightOpen);
    tourStepEl.textContent = `${savedState.tourIndex + 1} / ${steps.length}`;
    tourTitleEl.textContent = step.title;
    tourTextEl.textContent = step.text;
    tourBar.style.width = `${((savedState.tourIndex + 1) / steps.length) * 100}%`;
    tourPrevBtn.disabled = savedState.tourIndex === 0;
    tourApplyBtn.hidden = !step.showApply;
    const isLast = savedState.tourIndex === steps.length - 1;
    tourNextBtn.textContent = isLast ? copy.tourFinish : copy.tourNext;

    if (savedState.tourIndex <= 2) {
      selectNode(null);
      setInputHighlight(null);
      setActiveStage(0);
      savedState.outageShown = false;
      syncViewUi('topology');
      activeScene?.focusTour(step.focus, step.marker);
      drawPlan();
    } else if (savedState.tourIndex === 3) {
      selectNode(null);
      setActiveStage(1);
      savedState.outageShown = false;
      if (!savedState.tradDone) {
        tradEmpty.hidden = false;
        tradBody.hidden = true;
      }
      setInputHighlight('trad');
      syncViewUi('topology');
      activeScene?.focusTour('trad-input', step.marker);
      drawPlan();
    } else if (savedState.tourIndex === 4) {
      runTraditional(true);
    } else if (savedState.tourIndex === 5) {
      selectNode(null);
      setActiveStage(2);
      savedState.outageShown = false;
      if (!savedState.ontoDone) {
        ontoEmpty.hidden = false;
        ontoBody.hidden = true;
      }
      if (!savedState.repaired) {
        sandboxPill.dataset.state = 'risk';
        sandboxText.textContent = tr(
          'Batfish + OWL 语义解析完成：已识别骨干冗余约束、DNS 撤路由与运维反锁链',
          'Batfish + OWL context ready: Backbone redundancy, DNS trigger & ops lockout exposed',
        );
      }
      setInputHighlight('onto');
      syncViewUi('layers');
      syncSceneQuery();
      activeScene?.focusTour('onto-input', step.marker);
      drawPlan();
    } else if (savedState.tourIndex === 6) {
      runOntology(true);
    } else {
      setInputHighlight(null);
      if (!savedState.tradDone) runTraditional(false);
      if (!savedState.ontoDone) runOntology(false);
      setActiveStage(savedState.repaired ? 3 : 2);
      syncViewUi(savedState.repaired ? 'topology' : 'layers');
      activeScene?.focusTour(
        savedState.repaired ? 'repaired' : 'onto-safe',
        savedState.repaired
          ? tr('安全分阶段维护 · 全网与运维零中断', 'Staged maintenance · Zero outage')
          : step.marker,
      );
      drawPlan();
    }
  };

  const endTour = () => {
    savedState.tourIndex = -1;
    tourBox.hidden = true;
    setInputHighlight(null);
    activeScene?.focusTour(null);
    activeScene?.resetView();
  };

  const resetAll = (restartTour = true) => {
    savedState.selected = null;
    savedState.tradDone = false;
    savedState.ontoDone = false;
    savedState.repaired = false;
    savedState.outageShown = false;

    tradBadge.dataset.state = 'idle';
    tradBadge.textContent = copy.tradPending;
    tradEmpty.hidden = false;
    tradBody.hidden = true;
    const tradLbl = runTradBtn.querySelector<HTMLElement>('[data-label]');
    if (tradLbl) tradLbl.textContent = copy.tradRun;

    ontoBadge.dataset.state = 'idle';
    ontoBadge.textContent = copy.ontoPending;
    ontoEmpty.hidden = false;
    ontoBody.hidden = true;
    applySandboxBtn.disabled = true;
    applySandboxBtn.setAttribute('aria-pressed', 'false');
    const ontoLbl = runOntoBtn.querySelector<HTMLElement>('[data-label]');
    if (ontoLbl) ontoLbl.textContent = copy.ontoRun;

    setInputHighlight(null);
    info.hidden = true;
    ontoPane.hidden = false;
    activeScene?.setOutage(false);
    activeScene?.focusTour(null);
    syncSandboxState(false, false);
    setActiveStage(0);
    syncViewUi('topology');

    if (restartTour) showTourStep(0);
    else {
      savedState.tourIndex = -1;
      tourBox.hidden = true;
      setDocks(false, false);
    }
  };

  // Wire controls
  langBtn.addEventListener('click', () => toggleLocale(), { signal });
  themeBtn.addEventListener(
    'click',
    () => {
      const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem('theme', next);
      } catch {}
      themeBtn.textContent = getCommonString(next === 'light' ? 'themeLight' : 'themeDark', getLocale());
      activeScene?.setMode(next === 'light' ? 'day' : 'night');
      drawPlan();
    },
    { signal },
  );

  restartBtn.addEventListener('click', () => resetAll(true), { signal });
  tourSkipBtn.addEventListener('click', endTour, { signal });
  tourPrevBtn.addEventListener('click', () => savedState.tourIndex > 0 && showTourStep(savedState.tourIndex - 1), {
    signal,
  });
  tourNextBtn.addEventListener(
    'click',
    () => (savedState.tourIndex >= getTourSteps().length - 1 ? endTour() : showTourStep(savedState.tourIndex + 1)),
    { signal },
  );
  tourApplyBtn.addEventListener(
    'click',
    () => {
      if (!savedState.ontoDone) runOntology(false);
      syncSandboxState(!savedState.repaired, !savedState.repaired);
    },
    { signal },
  );

  toggleLeftBtn.addEventListener('click', () => setDocks(false, savedState.rightOpen), { signal });
  toggleRightBtn.addEventListener('click', () => setDocks(savedState.leftOpen, false), { signal });
  expandLeftBtn.addEventListener('click', () => setDocks(true, savedState.rightOpen), { signal });
  expandRightBtn.addEventListener('click', () => setDocks(savedState.leftOpen, true), { signal });
  toggleBothBtn.addEventListener(
    'click',
    () => {
      const any = savedState.leftOpen || savedState.rightOpen;
      setDocks(!any, !any);
    },
    { signal },
  );

  runTradBtn.addEventListener(
    'click',
    () => {
      if (savedState.tourIndex >= 0) {
        tourBox.hidden = true;
        savedState.tourIndex = -1;
      }
      setDocks(true, savedState.rightOpen);
      runTraditional(true);
    },
    { signal },
  );

  runOntoBtn.addEventListener(
    'click',
    () => {
      if (savedState.tourIndex >= 0) {
        tourBox.hidden = true;
        savedState.tourIndex = -1;
      }
      setDocks(savedState.leftOpen, true);
      runOntology(true);
    },
    { signal },
  );

  applySandboxBtn.addEventListener(
    'click',
    () => {
      if (!savedState.ontoDone) runOntology(false);
      syncSandboxState(!savedState.repaired, !savedState.repaired);
    },
    { signal },
  );

  stepButtons.forEach((btn, i) => {
    btn.addEventListener(
      'click',
      () => {
        if (i === 0) resetAll(true);
        else if (i === 1) showTourStep(3);
        else if (i === 2) showTourStep(5);
        else {
          if (!savedState.tradDone) runTraditional(false);
          if (!savedState.ontoDone) runOntology(false);
          showTourStep(7);
          syncSandboxState(true, true);
        }
      },
      { signal },
    );
  });

  viewBtn.addEventListener(
    'click',
    () => {
      const next: View = savedState.sceneView === 'layers' ? 'topology' : 'layers';
      syncViewUi(next);
      activeScene?.setView(next);
    },
    { signal },
  );

  rotateBtn.addEventListener(
    'click',
    () => {
      autoRotate = !autoRotate;
      rotateBtn.setAttribute('aria-pressed', String(autoRotate));
      activeScene?.setAutoRotate(autoRotate);
    },
    { signal },
  );

  resetBtn.addEventListener(
    'click',
    () => {
      selectNode(null);
      activeScene?.resetView();
    },
    { signal },
  );

  fsBtn.addEventListener(
    'click',
    () => {
      if (document.fullscreenElement === stage) void document.exitFullscreen();
      else void stage.requestFullscreen?.();
    },
    { signal },
  );

  plan.addEventListener(
    'click',
    (e) => {
      const rect = plan.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const pad = 10;
      const scale = Math.min((rect.width - pad * 2) / 990, (rect.height - pad * 2) / 470);
      const ox = rect.width / 2;
      const oy = rect.height / 2;
      let best: string | null = null;
      let bestDist = 18;
      for (const n of NET_NODES) {
        const d = Math.hypot(px - (ox + n.pos[0] * scale), py - (oy + n.pos[1] * scale));
        if (d < bestDist) {
          bestDist = d;
          best = n.id;
        }
      }
      if (best) selectNode(best === savedState.selected ? null : best);
    },
    { signal },
  );

  syncViewUi(savedState.sceneView);
  setDocks(savedState.leftOpen, savedState.rightOpen);
  const initMode = themeMode();

  if (savedState.tradDone) {
    tradBadge.dataset.state = 'risk';
    tradBadge.textContent = 'Batfish 0/3';
    tradEmpty.hidden = true;
    tradBody.hidden = false;
  }
  if (savedState.ontoDone) {
    ontoBadge.dataset.state = 'ok';
    ontoBadge.textContent = 'Batfish 3/3';
    ontoEmpty.hidden = true;
    ontoBody.hidden = false;
    applySandboxBtn.disabled = false;
  }
  syncSandboxState(savedState.repaired, false);

  if (!webglAvailable()) {
    status.textContent = tr('当前环境不支持 WebGL，可使用两侧双 Agent 面板交互。', 'WebGL unavailable.');
    setDocks(true, true);
    return;
  }

  activeScene = createNetopsScene(
    viewport,
    pinLayer,
    {
      onSelect: (id) => {
        savedState.selected = id;
        renderInfo();
        drawPlan();
      },
      onView: (v) => {
        view = v;
        drawPlan();
      },
      onPhase: () => {},
    },
    { mode: initMode, view: savedState.sceneView, repaired: savedState.repaired, reducedMotion: reduced },
  );
  stage.classList.add('is-ready');
  syncSceneQuery();
  if (savedState.tourIndex >= 0) {
    showTourStep(savedState.tourIndex);
  }
}

initLocale({ syncDocument: true });
mountApp();
subscribeLocale(() => {
  mountApp();
});
