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
      'VKG × 思科双线网络与动态本体 · 双 Agent 实测对比',
      'VKG × Cisco Dual-Link NetOps & Dynamic Ontology · Dual-Agent Benchmark',
    ),
    brand: tr('VKG × 思科网络动态本体', 'VKG × Cisco NetOps Dynamic Ontology'),
    nav: [
      [tr('三维对比', '3D Comparison'), '#stage'],
      [tr('映射与本体', 'Mappings & OWL'), '#mapping-title'],
      [tr('底层数据', 'Source Data'), '#data-title'],
      [tr('核心价值', 'Why Ontology'), '#points-title'],
    ] as [string, string][],
    label: tr('动态本体交互演示', 'Dynamic Ontology Interactive Demo'),
    title: tr('VKG × 思科双线网络与动态本体', 'VKG × Cisco Dual-Link NetOps & Dynamic Ontology'),
    description: tr(
      '在 5 台原生 Cisco IOS 路由器构成的企业双线网络中，外包主链路已设拦截，但平时闲置的备用链路 WAN-BACKUP 漏设拦截。通过 VKG 动态本体与 Batfish 双态仿真，直观对比传统 AI Agent 黑盒盲改（2/3）与动态本体闭环验证（3/3）。',
      'In an enterprise dual-link topology of five native Cisco IOS routers, the active primary link enforces an ACL while idle backup WAN-BACKUP misses one. Contrast a Traditional AI Agent (2/3) against Dynamic Ontology + Batfish (3/3) directly inside the 3D 4-layer VKG workspace.',
    ),
    footnote: tr(
      '场景对应 5 台原生 Cisco IOS 路由器与 Batfish 控制平面/ACL 仿真验证（0 解析警告，60 条原始三元组经 OWL 2 RL 推理扩展至 616 条）。点击「重新开始」可重放 5 步镜头聚焦导览，或随时收起/展开两侧对比栏。',
      'Backed by five native Cisco IOS configs and Batfish verification (0 parse warnings; 60 raw triples expanded to 616 via OWL 2 RL reasoning). Click "Restart tour" to replay the 5-step guided walkthrough or collapse/expand either dock anytime.',
    ),
    steps: [
      tr('任务与隐患', 'Task & Risk'),
      tr('传统 AI Agent', 'Traditional Agent'),
      tr('动态本体 + Batfish', 'Dynamic Ontology'),
      tr('应用到沙箱', 'Apply to Sandbox'),
    ],
    restartBtn: tr('重新开始', 'Restart tour'),
    docksHide: tr('收起两侧', 'Hide panels'),
    docksShow: tr('展开对比', 'Show panels'),
    collapse: tr('收起', 'Hide'),
    expandLeft: tr('传统 Agent', 'Traditional'),
    expandRight: tr('动态本体 Agent', 'Ontology Agent'),
    layers: tr('分层', 'Layers'),
    topology: tr('拓扑', 'Topology'),
    night: tr('夜晚', 'Night'),
    day: tr('白天', 'Day'),
    rotate: tr('自动旋转', 'Auto-rotate'),
    reset: tr('复位视角', 'Reset view'),
    fullscreen: tr('全屏', 'Full screen'),
    planCaption: tr('拓扑图', 'Topology'),
    tradLabel: tr('对照方案 · 无本体', 'Baseline · No ontology'),
    tradPending: tr('待运行', 'Ready'),
    tradRun: tr('运行传统 AI Agent', 'Run Traditional Agent'),
    tradRerun: tr('重新运行传统 Agent', 'Re-run Traditional Agent'),
    tradEmpty: tr(
      '点击上方按钮运行传统 AI Agent，查看其直接读取思科配置后的黑盒输出与 Batfish 验收结果。',
      'Run the traditional AI Agent to inspect its raw CLI black-box output and Batfish dual-state audit.',
    ),
    tradCliLabel: tr('返回给用户的黑盒输出（仅原始 CLI）', 'Black-box output returned to user (raw CLI only)'),
    ontoLabel: tr('动态本体方案 · VKG + Batfish', 'Dynamic Ontology · VKG + Batfish'),
    ontoPending: tr('待运行', 'Ready'),
    ontoRun: tr('运行动态本体 Agent', 'Run Ontology Agent'),
    ontoRerun: tr('重新运行本体 Agent', 'Re-run Ontology Agent'),
    ontoApply: tr('应用方案到沙箱', 'Apply fix to sandbox'),
    ontoApplied: tr('已应用到沙箱（重置）', 'Applied to sandbox (Reset)'),
    ontoEmpty: tr(
      '点击运行动态本体 Agent，观察 OWL 公理如何识别闲置备链并经 Batfish 双态仿真验证（3/3 通过）。',
      'Run the Dynamic Ontology Agent to see OWL boundary reasoning and Batfish dual-state verification (3/3).',
    ),
    ontoActionLabel: tr('OWL 推理、受控 Action 与双态验证', 'OWL inference, constrained Action & verification'),
    ontoCliLabel: tr('自动编译下发的思科配置', 'Compiled Cisco IOS config'),
    checksTitle: tr('Batfish 双态验收（3 项）', 'Batfish dual-state checks (3)'),
    passTag: tr('通过', 'PASS'),
    tourSkip: tr('跳过导览', 'Skip tour'),
    tourPrev: tr('上一步', 'Back'),
    tourNext: tr('下一步', 'Next'),
    tourFinish: tr('完成导览', 'Finish tour'),
    mappingTitle: tr('映射与动态本体', 'Mappings & Dynamic Ontology'),
    mappingDesc: tr(
      'OBDA 映射保留原生思科配置与 Batfish 协议表不迁移；OWL 2 RL 本体定义安全边界角色公理、核心资产类层次与跨跳业务依赖。',
      'OBDA mappings keep native Cisco configs and Batfish tables in place while OWL 2 RL defines boundary axioms, critical asset classes, and business chains.',
    ),
    mappingLabel: tr('OBDA 映射规则（节选）', 'OBDA mapping rules (excerpt)'),
    ontologyLabel: tr('动态本体定义（Turtle）', 'Dynamic ontology (Turtle)'),
    mappingNote: tr(
      '当新增核心资产（如密钥库）声明为 :CriticalDataAsset 子类时，无需修改查询或脚本即可自动纳入安全边界隔离保护。',
      'Any new asset declared as a subclass of :CriticalDataAsset automatically inherits boundary isolation without modifying queries or scripts.',
    ),
    dataTitle: tr('底层源数据（5 台思科路由器与核心资产区）', 'Underlying source data (5 Cisco routers & core assets)'),
    dataDesc: tr(
      '底层物理设备与 CMDB 表中不存在“安全边界”或“跨跳业务影响”字段，这些高层语义由动态本体实时推理补齐。',
      'Raw device configs and CMDB tables contain no "SecurityBoundary" or "multi-hop business impact" columns; they are inferred dynamically by OWL axioms.',
    ),
    routersCap: tr('思科路由器与边界策略', 'Cisco routers & boundary policies'),
    assetsCap: tr('核心资产区与业务依赖', 'Core assets & business dependencies'),
    pointsTitle: tr('为什么需要动态本体？', 'Why Dynamic Ontology?'),
    points: [
      [
        tr('统一业务语义抽象', 'Unified business semantics'),
        tr(
          '消除底层离散 IP、端口与 CLI 的语义鸿沟，对象化建模安全边界、核心资产与业务依赖链，对齐人机认知。',
          'Bridges raw IPs, ports and CLI lines by modeling security boundaries, critical assets and business chains.',
        ),
      ],
      [
        tr('变更影响白盒可解释', 'White-box auditable impact'),
        tr(
          '替代传统 AI 仅吐出原始配置片段的黑盒模式，清晰呈现受控边界变化与业务受影响面，决策全程可审计。',
          'Replaces raw CLI black-box replies with transparent boundary changes and business impact checks.',
        ),
      ],
      [
        tr('公理补盲与事前预验证', 'Axiom discovery & pre-change check'),
        tr(
          '自动识别平时无流量的隐蔽备链与新增核心资产，结合 Batfish 在生效前完成正常态与断链切换态双态仿真验证。',
          'Flags idle unguarded backup links automatically and enforces Batfish Normal + N-1 verification before deployment.',
        ),
      ],
    ] as [string, string][],
    functionsCaption: tr(
      '动态本体行为层（Function / Action）与 Batfish 底层能力对应',
      'Dynamic ontology behavioral layer (Function / Action) mapped to Batfish',
    ),
    colInterface: tr('动态本体接口', 'Ontology interface'),
    colEngine: tr('Batfish 底层能力', 'Batfish engine'),
    colMeaning: tr('语义与运维价值', 'Operational value'),
    functions: [
      [
        'fn:AuditSecurityBoundaries()',
        'bgpSessionStatus + interfaceProperties',
        tr('结合 OWL 角色公理自动揪出漏设拦截的闲置备链', 'Uses OWL axioms to catch idle unguarded backup boundaries'),
      ],
      [
        'fn:VerifyDualStateDiff()',
        'fork_snapshot (N-1) + traceroute',
        tr('改前仿真验证正常态与主链断线切换态，防断链穿透', 'Simulates normal and link-failure states before deployment'),
      ],
      [
        'fn:TraceBusinessImpact()',
        'differentialReachability + dependsOn+',
        tr('跨跳追踪核心业务依赖链，确保门户与线上支付零中断', 'Traces multi-hop business chains to ensure zero downtime'),
      ],
      [
        'act:HardenSecurityBoundary()',
        tr('受控模板编译 → Cisco IOS ACL', 'Constrained compiler -> Cisco IOS ACL'),
        tr('前置本体校验 + 双态验证通过后，自动生成标准思科隔离配置', 'Compiles verified Cisco isolation configs only after checks pass'),
      ],
    ] as [string, string, string][],
    footerNote: tr(
      'VKG 工业数字孪生演示 · 思科双线网络与动态本体对比',
      'VKG Industrial Demos · Cisco Dual-Link NetOps & Dynamic Ontology',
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
      marker: tr('保护目标：核心数据库与风控库', 'Target: Protect Core DB & Risk Cache'),
      title: tr('任务目标：禁止外包访问核心库，保障业务零中断', 'Task: Block partner from Core DB with zero downtime'),
      text: tr(
        '这是一套 5 台原生思科路由器组成的企业双线网络：外包商经由主备双线接入机房网关（DC-GW），右侧是门户网站、核心数据库与支撑线上支付的风控库。本次任务要求彻底阻断外包访问核心库，同时确保门户与线上支付零中断。',
        'Five native Cisco IOS routers connect an external partner over primary and backup WAN links to DC-GW and core assets. The goal: block partner access to core databases while keeping the portal and online payment running.',
      ),
    },
    {
      stageIdx: 0,
      leftOpen: false,
      rightOpen: false,
      focus: 'backup-risk' as const,
      marker: tr('闲置备链 · 漏设拦截', 'Idle backup · Missing ACL'),
      title: tr('隐蔽风险：主链已拦截，闲置备链 WAN-BACKUP 漏设防', 'Hidden risk: Idle WAN-BACKUP is missing ACL'),
      text: tr(
        '镜头聚焦左侧双线边界：主链路 EDGE-PRIMARY 平时走流且已配置拦截；但备用链路 WAN-BACKUP 平时没有流量且漏设了 ACL。一旦主链断线切换，外包流量就会经闲置备链直穿核心数据库。',
        'Zooming into the dual-WAN edge: primary link EDGE-PRIMARY carries live traffic with an ACL, whereas idle backup WAN-BACKUP has no traffic and no ACL. On failover, partner traffic bypasses directly into the core database.',
      ),
    },
    {
      stageIdx: 1,
      leftOpen: true,
      rightOpen: false,
      focus: 'trad-breach' as const,
      marker: tr('断链直穿核心数据库！', 'Failover breaches Core DB!'),
      title: tr('传统 AI Agent：黑盒 CLI 输出 + 漏改备链（2/3）', 'Traditional AI Agent: Black-box CLI & failover breach (2/3)'),
      text: tr(
        '左侧展开传统 AI Agent：它只读取零散文本和活跃路径，看到主链已有拦截就误判达标，只返回几行原始 CLI 片段，用户看不出改了什么、有没有隐患。三维场景中红点实时演示：主链断线后外包直穿核心库！',
        'The Traditional AI Agent opens on the left outside the 3D scene: it reads raw configs, sees the active primary ACL, and stops—returning raw CLI lines operators cannot audit while failover traffic breaches the core DB.',
      ),
    },
    {
      stageIdx: 2,
      leftOpen: false,
      rightOpen: true,
      focus: 'onto-layers' as const,
      marker: tr('OWL 公理自动识别安全边界', 'OWL axiom flags WAN-BACKUP'),
      title: tr('动态本体 + Batfish + Agent：公理补盲 + 双态验证（3/3）', 'Dynamic Ontology + Batfish: Axiom discovery & 3/3 check'),
      text: tr(
        '右侧展开动态本体方案：三维场景自动展开为四层 VKG 结构，顶层 OWL 公理自动揪出闲置备链 WAN-BACKUP，调用受控加固 Action 并经 Batfish 改前验证正常态与断链双态，全部 3/3 通过并输出清晰的白盒结论。',
        'The Dynamic Ontology panel opens on the right while the 3D scene unfolds into four VKG layers: OWL axioms flag idle WAN-BACKUP, invoke a constrained hardening Action, and pass all 3/3 Batfish checks.',
      ),
    },
    {
      stageIdx: 3,
      leftOpen: true,
      rightOpen: true,
      showApply: true,
      focus: 'repaired' as const,
      marker: tr('点击按钮应用方案到沙箱', 'Ready to apply fix to sandbox'),
      title: tr('一键应用到沙箱：实时加固与双 Agent 闭环对比', 'Apply to sandbox: Live hardening & side-by-side audit'),
      text: tr(
        '左右对比栏现已并排展开在三维图外侧。点击「应用到沙箱」即可将编译好的思科隔离配置实时下发到沙箱：观察 WAN-BACKUP 由红转绿。你也可以随时收起任意侧栏，或点击左下角「重新开始」从头再走一遍。',
        'Both comparison panels sit cleanly outside the 3D canvas. Click "Apply to sandbox" to deploy the compiled Cisco ACL and watch WAN-BACKUP turn emerald. Collapse either panel or click "Restart tour" anytime.',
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
              <div class="dock-inner">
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
                  <button type="button" data-netops-mode aria-pressed="true"><span data-label>${escapeHtml(c.night)}</span></button>
                  <button type="button" data-netops-rotate aria-pressed="false">${escapeHtml(c.rotate)}</button>
                  <button type="button" data-netops-reset>${escapeHtml(c.reset)}</button>
                  <button type="button" data-netops-fullscreen aria-pressed="false">${escapeHtml(c.fullscreen)}</button>
                </div>

                <figure class="planbox netops-planbox">
                  <canvas data-netops-plan data-geo-plan role="img"></canvas>
                  <figcaption>${escapeHtml(c.planCaption)} <span>5 IOS</span></figcaption>
                </figure>
              </div>
            </div>

            <!-- Right Dock -->
            <aside class="dock dock-right" data-dock="right">
              <div class="dock-inner">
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
                <thead><tr><th>asset</th><th>endpoint</th><th>inferred_class</th><th>policy</th></tr></thead>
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

// Persistent app state across zero-reload zh <-> en re-renders
let activeScene: NetopsScene | null = null;
let mountAbort: AbortController | null = null;
let savedState = {
  selected: null as string | null,
  tradDone: false,
  ontoDone: false,
  repaired: false,
  leftOpen: false,
  rightOpen: false,
  sceneView: 'topology' as View,
  tourIndex: 0,
  userMode: null as Mode | null,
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

  const restartBtn = root.querySelector<HTMLButtonElement>('[data-netops-restart]')!;
  const viewBtn = root.querySelector<HTMLButtonElement>('[data-netops-view]')!;
  const modeBtn = root.querySelector<HTMLButtonElement>('[data-netops-mode]')!;
  const rotateBtn = root.querySelector<HTMLButtonElement>('[data-netops-rotate]')!;
  const resetBtn = root.querySelector<HTMLButtonElement>('[data-netops-reset]')!;
  const fsBtn = root.querySelector<HTMLButtonElement>('[data-netops-fullscreen]')!;

  const tradBadge = root.querySelector<HTMLElement>('[data-trad-badge]')!;
  const runTradBtn = root.querySelector<HTMLButtonElement>('[data-run-trad]')!;
  const tradEmpty = root.querySelector<HTMLElement>('[data-trad-empty]')!;
  const tradBody = root.querySelector<HTMLElement>('[data-trad-body]')!;

  const ontoPane = root.querySelector<HTMLElement>('[data-onto-pane]')!;
  const ontoBadge = root.querySelector<HTMLElement>('[data-onto-badge]')!;
  const runOntoBtn = root.querySelector<HTMLButtonElement>('[data-run-onto]')!;
  const applySandboxBtn = root.querySelector<HTMLButtonElement>('[data-apply-sandbox]')!;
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
  const currentMode = () => savedState.userMode ?? themeMode();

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
    const scale = Math.min((width - pad * 2) / 860, (height - pad * 2) / 430);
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
      const isBackup = link.kind === 'backup';
      ctx.strokeStyle = isBackup
        ? savedState.repaired
          ? '#2fb67c'
          : '#e24c58'
        : color('--line-strong');
      ctx.lineWidth = isBackup ? 1.8 : 1.1;
      ctx.setLineDash(isBackup ? [3, 2] : []);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    for (const node of NET_NODES) {
      const p = toPlan(node.pos[0], node.pos[1]);
      const isBackup = node.role === 'backup';
      ctx.fillStyle = isBackup
        ? savedState.repaired
          ? '#2fb67c'
          : '#e24c58'
        : node.id === savedState.selected
          ? color('--accent')
          : color('--muted');
      const r = node.id === savedState.selected ? 4.8 : 3.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (view) {
      const p = toPlan(
        Math.max(-430, Math.min(430, view.x)),
        Math.max(-215, Math.min(215, view.z)),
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
    sandboxPill.dataset.state = nextRepaired ? 'ok' : 'risk';
    sandboxText.textContent = nextRepaired
      ? tr(
          '沙箱状态：主备双路已设防 · 外包 0 穿透 · 门户与线上支付零中断',
          'Sandbox: Primary & backup hardened · Zero breach · Zero downtime',
        )
      : tr(
          '沙箱状态：WAN-BACKUP 漏设拦截 · 断链直穿核心库',
          'Sandbox: WAN-BACKUP missing ACL · Failover exposes Core DB',
        );

    applySandboxBtn.disabled = !savedState.ontoDone;
    applySandboxBtn.setAttribute('aria-pressed', String(nextRepaired));
    const applyLbl = applySandboxBtn.querySelector<HTMLElement>('[data-label]');
    if (applyLbl) applyLbl.textContent = nextRepaired ? copy.ontoApplied : copy.ontoApply;

    const tourApplyLbl = tourApplyBtn.querySelector<HTMLElement>('[data-label]');
    if (tourApplyLbl) {
      tourApplyLbl.textContent = nextRepaired
        ? tr('已应用（重置）', 'Applied (Reset)')
        : tr('应用到沙箱', 'Apply to sandbox');
    }

    activeScene?.setRepaired(nextRepaired);
    syncSceneQuery();
    if (flyToRepaired && nextRepaired) {
      setActiveStage(3);
      syncViewUi('layers');
      activeScene?.focusTour('repaired', tr('已加固 · 主备双路 0 穿透', 'Hardened · Zero breach'));
    }
    renderInfo();
    drawPlan();
  };

  const runTraditional = (withFocus = true) => {
    selectNode(null);
    setActiveStage(1);
    savedState.tradDone = true;
    tradBadge.dataset.state = 'risk';
    tradBadge.textContent = 'Batfish 2/3';
    tradEmpty.hidden = true;
    tradBody.hidden = false;
    const lbl = runTradBtn.querySelector<HTMLElement>('[data-label]');
    if (lbl) lbl.textContent = copy.tradRerun;
    if (savedState.repaired) syncSandboxState(false);
    if (withFocus) {
      syncViewUi('topology');
      activeScene?.focusTour('trad-breach', tr('断链直穿核心数据库！', 'Failover breaches Core DB!'));
    }
    drawPlan();
  };

  const runOntology = (withFocus = true) => {
    selectNode(null);
    setActiveStage(2);
    savedState.ontoDone = true;
    ontoBadge.dataset.state = 'ok';
    ontoBadge.textContent = 'Batfish 3/3';
    ontoEmpty.hidden = true;
    ontoBody.hidden = false;
    applySandboxBtn.disabled = false;
    const lbl = runOntoBtn.querySelector<HTMLElement>('[data-label]');
    if (lbl) lbl.textContent = copy.ontoRerun;
    if (withFocus) {
      syncViewUi('layers');
      syncSceneQuery();
      activeScene?.focusTour('onto-layers', tr('OWL 公理自动识别安全边界', 'OWL axiom flags WAN-BACKUP'));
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

    if (savedState.tourIndex <= 1) {
      selectNode(null);
      setActiveStage(0);
      syncViewUi('topology');
      activeScene?.focusTour(step.focus, step.marker);
    } else if (savedState.tourIndex === 2) {
      runTraditional(true);
    } else if (savedState.tourIndex === 3) {
      runOntology(true);
    } else {
      if (!savedState.tradDone) runTraditional(false);
      if (!savedState.ontoDone) runOntology(false);
      setActiveStage(savedState.repaired ? 3 : 2);
      syncViewUi('layers');
      activeScene?.focusTour(
        savedState.repaired ? 'repaired' : 'onto-layers',
        savedState.repaired
          ? tr('已加固 · 主备双路 0 穿透', 'Hardened · Zero breach')
          : step.marker,
      );
    }
  };

  const endTour = () => {
    savedState.tourIndex = -1;
    tourBox.hidden = true;
    activeScene?.focusTour(null);
    activeScene?.resetView();
  };

  const resetAll = (restartTour = true) => {
    savedState.selected = null;
    savedState.tradDone = false;
    savedState.ontoDone = false;
    savedState.repaired = false;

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

    info.hidden = true;
    ontoPane.hidden = false;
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
      if (!savedState.userMode) {
        const m: Mode = next === 'light' ? 'day' : 'night';
        modeBtn.setAttribute('aria-pressed', String(m === 'night'));
        const lbl = modeBtn.querySelector<HTMLElement>('[data-label]');
        if (lbl) lbl.textContent = m === 'night' ? copy.night : copy.day;
        activeScene?.setMode(m);
        drawPlan();
      }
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
    () => (savedState.tourIndex >= 4 ? endTour() : showTourStep(savedState.tourIndex + 1)),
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
        else if (i === 1) showTourStep(2);
        else if (i === 2) showTourStep(3);
        else {
          if (!savedState.tradDone) runTraditional(false);
          if (!savedState.ontoDone) runOntology(false);
          showTourStep(4);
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

  modeBtn.addEventListener(
    'click',
    () => {
      savedState.userMode = currentMode() === 'night' ? 'day' : 'night';
      const isNight = savedState.userMode === 'night';
      modeBtn.setAttribute('aria-pressed', String(isNight));
      const lbl = modeBtn.querySelector<HTMLElement>('[data-label]');
      if (lbl) lbl.textContent = isNight ? copy.night : copy.day;
      activeScene?.setMode(savedState.userMode);
      drawPlan();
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
      const scale = Math.min((rect.width - pad * 2) / 860, (rect.height - pad * 2) / 430);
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

  // Restore saved state & mount 3D scene
  syncViewUi(savedState.sceneView);
  setDocks(savedState.leftOpen, savedState.rightOpen);
  const initMode = currentMode();
  modeBtn.setAttribute('aria-pressed', String(initMode === 'night'));
  const mLbl = modeBtn.querySelector<HTMLElement>('[data-label]');
  if (mLbl) mLbl.textContent = initMode === 'night' ? copy.night : copy.day;

  if (savedState.tradDone) {
    tradBadge.dataset.state = 'risk';
    tradBadge.textContent = 'Batfish 2/3';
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
