import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DEMOS_DIR = path.join(REPO_ROOT, 'demos');
const SITE_DIST_DIR = path.join(REPO_ROOT, 'site-dist');
const VKG_I18N_BROWSER_ENTRY = path.join(REPO_ROOT, 'packages', 'vkg-i18n', 'src', 'index.js');
const GITHUB_REPO_URL = 'https://github.com/VKG-Is-All-You-Need/vkg-public-demos';

export const ARCHITECTURE_RELEASE_DIR = path.join(REPO_ROOT, 'architecture', 'release');
export const ARCHITECTURE_BASE_NAME = 'vkg-dynamic-ontology-architecture';
export const ARCHITECTURE_RELEASE_FILES = [
  `${ARCHITECTURE_BASE_NAME}-zh.svg`,
  `${ARCHITECTURE_BASE_NAME}-zh.png`,
  `${ARCHITECTURE_BASE_NAME}-zh.pdf`,
  `${ARCHITECTURE_BASE_NAME}-en.svg`,
  `${ARCHITECTURE_BASE_NAME}-en.png`,
  `${ARCHITECTURE_BASE_NAME}-en.pdf`,
];

const REQUIRED_TOP_FIELDS = ['slug', 'order', 'hasBackend', 'defaultMode', 'i18n'];
const REQUIRED_LOCALE_STRING_FIELDS = ['title', 'subtitle', 'domain', 'description'];
const REQUIRED_LOCALE_ARRAY_FIELDS = ['tags', 'engines', 'highlights'];
const CJK_REGEX = /[\u4e00-\u9fff]/;

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeJsonSerialize(value) {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

function renderCodeTicksHtml(text) {
  const parts = String(text).split(/`([^`]+)`/g);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? `<code>${escapeHtml(part)}</code>` : escapeHtml(part)))
    .join('');
}

function validateLocaleManifestBlock(block, locale, dirName) {
  if (!block || typeof block !== 'object' || Array.isArray(block)) {
    throw new Error(`demos/${dirName}/demo.json "i18n.${locale}" must be an object`);
  }
  for (const strField of REQUIRED_LOCALE_STRING_FIELDS) {
    if (typeof block[strField] !== 'string' || block[strField].trim().length === 0) {
      throw new Error(
        `demos/${dirName}/demo.json "i18n.${locale}.${strField}" must be a non-empty string`,
      );
    }
    if (locale === 'en' && CJK_REGEX.test(block[strField])) {
      throw new Error(
        `demos/${dirName}/demo.json "i18n.en.${strField}" contains untranslated CJK characters`,
      );
    }
  }
  for (const arrField of REQUIRED_LOCALE_ARRAY_FIELDS) {
    if (
      !Array.isArray(block[arrField]) ||
      block[arrField].length === 0 ||
      block[arrField].some((item) => typeof item !== 'string' || item.trim().length === 0)
    ) {
      throw new Error(
        `demos/${dirName}/demo.json "i18n.${locale}.${arrField}" must be a non-empty string array`,
      );
    }
    if (locale === 'en' && block[arrField].some((item) => CJK_REGEX.test(item))) {
      throw new Error(
        `demos/${dirName}/demo.json "i18n.en.${arrField}" contains untranslated CJK characters`,
      );
    }
  }
}

function validateManifest(raw, dirName) {
  for (const field of REQUIRED_TOP_FIELDS) {
    if (!(field in raw)) {
      throw new Error(`demos/${dirName}/demo.json is missing required field "${field}"`);
    }
  }
  if (typeof raw.slug !== 'string' || raw.slug !== dirName) {
    throw new Error(`demos/${dirName}/demo.json "slug" must match folder name "${dirName}"`);
  }
  if (typeof raw.order !== 'number' || !Number.isFinite(raw.order)) {
    throw new Error(`demos/${dirName}/demo.json "order" must be a finite number`);
  }
  if (typeof raw.hasBackend !== 'boolean') {
    throw new Error(`demos/${dirName}/demo.json "hasBackend" must be a boolean`);
  }
  if (raw.defaultMode !== 'static' && raw.defaultMode !== 'http') {
    throw new Error(`demos/${dirName}/demo.json "defaultMode" must be "static" or "http"`);
  }
  if (!raw.i18n || typeof raw.i18n !== 'object' || Array.isArray(raw.i18n)) {
    throw new Error(`demos/${dirName}/demo.json "i18n" must be an object with "zh" and "en"`);
  }
  validateLocaleManifestBlock(raw.i18n.zh, 'zh', dirName);
  validateLocaleManifestBlock(raw.i18n.en, 'en', dirName);
}

export function discoverDemos() {
  if (!fs.existsSync(DEMOS_DIR)) {
    throw new Error(`Demos directory not found: ${DEMOS_DIR}`);
  }
  const entries = fs.readdirSync(DEMOS_DIR, { withFileTypes: true });
  const manifests = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const demoDir = path.join(DEMOS_DIR, entry.name);
    const manifestPath = path.join(demoDir, 'demo.json');
    if (!fs.existsSync(manifestPath)) continue;

    const readmePath = path.join(demoDir, 'README.md');
    const webPkgPath = path.join(demoDir, 'web', 'package.json');
    if (!fs.existsSync(readmePath)) {
      throw new Error(`Missing README.md for demo "${entry.name}" at ${readmePath}`);
    }
    if (!fs.existsSync(webPkgPath)) {
      throw new Error(`Missing web/package.json for demo "${entry.name}" at ${webPkgPath}`);
    }

    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    validateManifest(raw, entry.name);

    // Derive legacy top-level English display fields alongside full i18n object for compatibility.
    manifests.push({
      slug: raw.slug,
      order: raw.order,
      hasBackend: raw.hasBackend,
      defaultMode: raw.defaultMode,
      title: raw.i18n.en.title,
      subtitle: raw.i18n.en.subtitle,
      domain: raw.i18n.en.domain,
      description: raw.i18n.en.description,
      tags: [...raw.i18n.en.tags],
      engines: [...raw.i18n.en.engines],
      highlights: [...raw.i18n.en.highlights],
      i18n: {
        zh: {
          title: raw.i18n.zh.title,
          subtitle: raw.i18n.zh.subtitle,
          domain: raw.i18n.zh.domain,
          description: raw.i18n.zh.description,
          tags: [...raw.i18n.zh.tags],
          engines: [...raw.i18n.zh.engines],
          highlights: [...raw.i18n.zh.highlights],
        },
        en: {
          title: raw.i18n.en.title,
          subtitle: raw.i18n.en.subtitle,
          domain: raw.i18n.en.domain,
          description: raw.i18n.en.description,
          tags: [...raw.i18n.en.tags],
          engines: [...raw.i18n.en.engines],
          highlights: [...raw.i18n.en.highlights],
        },
      },
    });
  }

  if (manifests.length === 0) {
    throw new Error('No demos discovered under demos/*/demo.json');
  }

  manifests.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
  return manifests;
}

function buildDemoWorkspace(slug) {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  console.log(`\n[build-site] Building demo "${slug}" via npm run build -w demos/${slug}/web...`);
  execFileSync(npmCmd, ['run', 'build', '-w', `demos/${slug}/web`], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
}

function buildPortalCopy(demoCount) {
  return {
    zh: {
      pageTitle: 'VKG 工业数字孪生演示平台 · 浏览器原生虚拟知识图谱与动态本体',
      brandName: 'VKG 工业数字孪生演示',
      themeDark: '深色主题',
      themeLight: '浅色主题',
      themeAriaLabel: '切换页面深浅色主题',
      githubRepo: 'GitHub 仓库',
      eyebrow: '100% 浏览器原生 WASM · 零后端依赖',
      heroTitle: '面向工业运维的虚拟知识图谱与动态本体',
      heroLead: `${demoCount} 个工业场景在浏览器中运行。PGlite 执行跨源查询，SHACL 校验操作，PROV-O 记录变更。`,
      arch: [
        {
          title: '1. 零拷贝多 Schema 数据源',
          desc: 'PGlite 0.6.1（含 PostGIS 3.7 WASM）在浏览器内存中运行多套隔离的业务 Schema。',
        },
        {
          title: '2. Ontop 预编译 OBDA 与 3D 分层',
          desc: '分层视图展示本体、虚拟知识图谱、R2RML 映射与源 SQL 的关系。',
        },
        {
          title: '3. 事务内 W3C SHACL 安全护栏',
          desc: '`shacl-engine` 在事务 `tx` 内实时校验拟执行动作，违规即刻触发自动回滚。',
        },
        {
          title: '4. PROV-O 审计回滚与在线演进',
          desc: '`@noble/hashes` SHA-256 哈希链支持行版本一键撤回，以及 `v1.1` 新源热接入。',
        },
      ],
      sectionTitle: `交互式工业场景（${demoCount}）`,
      sectionSubtitle:
        "支持任意子路径静态托管（`base: './'`）· 可选 `VITE_RUNTIME_MODE=http` Docker 后端栈",
      archSectionTitle: '统一架构全景',
      archSectionSubtitle:
        'Ontop 虚拟访问（OWL 2 QL + R2RML）· 动态本体层 · W3C SHACL 约束校验 · AI Agent 人机协同 · W3C PROV-O 溯源',
      archPreviewTitle: '在新标签页打开高清矢量架构图（SVG）',
      archPreviewAlt: '基于虚拟知识图谱的动态本体系统架构图（简体中文版）',
      archCaption: '点击架构图可在新标签页全屏缩放查看矢量细节，或一键下载当前语言版本：',
      archDownloadPng: '下载 PNG',
      archDownloadSvg: '下载 SVG',
      archDownloadPdf: '下载 PDF',
      archFormatHint: 'PNG（高清演示）· SVG（矢量可编辑）· PDF（论文与打印）',
      standardsLabel: '语义标准与协议',
      enginesLabel: '浏览器引擎栈',
      modeWasm: '浏览器原生 WASM',
      modeSim: '浏览器原生 3D 仿真',
      modeHttp: 'HTTP 后端模式',
      launchDemo: '启动交互式 3D 演示',
      docsOntology: '文档与本体规范',
      extendTitle: '可扩展 Monorepo 架构契约',
      extendDesc:
        '所有演示均通过 npm workspaces 共享 `packages/vkg-3d-layers`、`packages/vkg-browser-runtime` 与 `packages/vkg-i18n`。新增包含 `demo.json`、`README.md` 与 `web/` 的场景目录后即可自动构建发现：',
      extendSnippet: `demos/<new-slug>/
├── demo.json     # 由 scripts/build-site.mjs 动态发现的双语清单
├── README.md     # 静态快速上手 + 可选 HTTP 模式说明
└── web/          # 采用 base: './' 与共享 workspace 包的 Vite 应用
npm run build:site`,
      footerLicensePrefix: '基于 ',
      footerLicenseLink: 'Apache-2.0',
      footerLicenseMid: ' 开源协议发布 · ',
      footerNoticesLink: '第三方开源声明',
      footerLicenseSuffix: '（水务场景 PostGIS WASM 包采用 GPL-2.0-or-later）',
    },
    en: {
      pageTitle: 'VKG Industrial Demos · Browser-Native Virtual Knowledge Graph & Dynamic Ontology',
      brandName: 'VKG Industrial Demos',
      themeDark: 'Theme: Dark',
      themeLight: 'Theme: Light',
      themeAriaLabel: 'Toggle color theme',
      githubRepo: 'GitHub Repository',
      eyebrow: '100% Browser-Native WASM · Zero Backend Required',
      heroTitle: 'Virtual Knowledge Graphs & Dynamic Ontology for Industrial Operations',
      heroLead: `${demoCount} industrial simulations run in the browser. PGlite queries multiple sources, SHACL validates actions and PROV-O tracks changes.`,
      arch: [
        {
          title: '1. Zero-Copy Multi-Schema Sources',
          desc: 'PGlite 0.6.1 (+ PostGIS 3.7 WASM) models isolated enterprise schemas in browser memory.',
        },
        {
          title: '2. Precompiled Ontop OBDA & 3D Layers',
          desc: 'The 3D view connects the ontology and virtual graph to R2RML mappings and source SQL.',
        },
        {
          title: '3. Transactional SHACL Guardrails',
          desc: '`shacl-engine` validates proposed actions inside `tx`; violations trigger instant rollback.',
        },
        {
          title: '4. PROV-O Audit & Live Evolution',
          desc: '`@noble/hashes` SHA-256 hash chain with row-version undo and live `v1.1` onboarding.',
        },
      ],
      sectionTitle: `Interactive Scenarios (${demoCount})`,
      sectionSubtitle:
        "Static subpath-safe bundles (`base: './'`) · Optional `VITE_RUNTIME_MODE=http` Docker stack",
      archSectionTitle: 'Unified Architecture Overview',
      archSectionSubtitle:
        'Ontop Virtual Access (OWL 2 QL + R2RML) · Dynamic Ontology · W3C SHACL Validation · AI Agent & HITL · W3C PROV-O Provenance',
      archPreviewTitle: 'Open full-resolution vector architecture diagram (SVG) in a new tab',
      archPreviewAlt: 'Dynamic Ontology System over Virtual Knowledge Graphs (English Architecture Diagram)',
      archCaption: 'Click the diagram to zoom full-screen in a new tab, or download the current language edition:',
      archDownloadPng: 'Download PNG',
      archDownloadSvg: 'Download SVG',
      archDownloadPdf: 'Download PDF',
      archFormatHint: 'PNG (Slides) · SVG (Editable Vector) · PDF (Print / LaTeX)',
      standardsLabel: 'Standards',
      enginesLabel: 'Browser Engines',
      modeWasm: 'Browser-Native WASM',
      modeSim: 'Browser-Native 3D Sim',
      modeHttp: 'HTTP Mode',
      launchDemo: 'Launch Interactive 3D Demo',
      docsOntology: 'Docs & Ontology',
      extendTitle: 'Extensible Monorepo Contract',
      extendDesc:
        'All demos share `packages/vkg-3d-layers`, `packages/vkg-browser-runtime`, and `packages/vkg-i18n` via npm workspaces. Add a new scenario directory with `demo.json`, `README.md`, and `web/`, then rebuild:',
      extendSnippet: `demos/<new-slug>/
├── demo.json     # bilingual manifest discovered dynamically by scripts/build-site.mjs
├── README.md     # static quickstart + optional http mode docs
└── web/          # Vite app using base: './' and workspace packages
npm run build:site`,
      footerLicensePrefix: 'Licensed under ',
      footerLicenseLink: 'Apache-2.0',
      footerLicenseMid: ' · ',
      footerNoticesLink: 'Third-Party Notices',
      footerLicenseSuffix: ' (Water PostGIS WASM bundle under GPL-2.0-or-later)',
    },
  };
}

function getDemoModeKey(demo) {
  if (demo.defaultMode === 'static') {
    return demo.hasBackend ? 'modeWasm' : 'modeSim';
  }
  return 'modeHttp';
}

function renderPortalHtml(demos) {
  const portalCopy = buildPortalCopy(demos.length);
  const zhCopy = portalCopy.zh;

  const cardsHtml = demos
    .map((demo, idx) => {
      const zhDemo = demo.i18n.zh;
      const tagsHtml = zhDemo.tags
        .map((t) => `<span class="chip chip-tag">${escapeHtml(t)}</span>`)
        .join('');
      const enginesHtml = zhDemo.engines
        .map((e) => `<span class="chip chip-engine">${escapeHtml(e)}</span>`)
        .join('');
      const highlightsHtml = zhDemo.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('');
      const num = String(idx + 1).padStart(2, '0');
      const modeText = zhCopy[getDemoModeKey(demo)];

      return `
        <article class="demo-card" data-demo-slug="${escapeHtml(demo.slug)}" data-demo-num="${num}">
          <div class="card-top">
            <span class="domain-badge">${num} · ${escapeHtml(zhDemo.domain)}</span>
            <span class="mode-badge">${escapeHtml(modeText)}</span>
          </div>
          <h2 class="card-title">${escapeHtml(zhDemo.title)}</h2>
          <p class="card-subtitle">${escapeHtml(zhDemo.subtitle)}</p>
          <p class="card-desc">${escapeHtml(zhDemo.description)}</p>
          <ul class="card-highlights">${highlightsHtml}</ul>
          <div class="chip-section">
            <span class="chip-label" data-chip-label="standards">${escapeHtml(zhCopy.standardsLabel)}</span>
            <div class="chip-row chip-row-tags">${tagsHtml}</div>
          </div>
          <div class="chip-section">
            <span class="chip-label" data-chip-label="engines">${escapeHtml(zhCopy.enginesLabel)}</span>
            <div class="chip-row chip-row-engines">${enginesHtml}</div>
          </div>
          <div class="card-actions">
            <a class="btn-launch" href="${demo.slug==='city'?'./city/?view=city&amp;lang=zh#live-runtime':'./'+escapeHtml(demo.slug)+'/?lang=zh'}">
              <span class="btn-launch-label">${escapeHtml(zhCopy.launchDemo)}</span>
              <span aria-hidden="true">→</span>
            </a>
            ${demo.slug==='city'?'<a class="btn-builder" href="./city/?view=builder&amp;lang=zh">本体构造视图</a>':''}
            <a class="btn-source" href="${GITHUB_REPO_URL}/tree/main/demos/${escapeHtml(demo.slug)}" target="_blank" rel="noreferrer">
              ${escapeHtml(zhCopy.docsOntology)}
            </a>
          </div>
        </article>`;
    })
    .join('\n');

  const archHtml = zhCopy.arch
    .map(
      (item, idx) => `
          <div class="arch-pill" data-arch-idx="${idx}">
            <strong>${escapeHtml(item.title)}</strong>
            <span>${renderCodeTicksHtml(item.desc)}</span>
          </div>`,
    )
    .join('\n');

  const embeddedPayload = {
    copy: portalCopy,
    demos: demos.map((d, idx) => ({
      slug: d.slug,
      num: String(idx + 1).padStart(2, '0'),
      modeKey: getDemoModeKey(d),
      i18n: d.i18n,
    })),
  };

  return `<!doctype html>
<html lang="zh-CN" data-theme="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(zhCopy.pageTitle)}</title>
    <link
      rel="icon"
      type="image/svg+xml"
      href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%2307080a'/%3E%3Ccircle cx='16' cy='8' r='3' fill='%2349bbdd'/%3E%3Ccircle cx='8' cy='22' r='3' fill='%2349bbdd'/%3E%3Ccircle cx='24' cy='22' r='3' fill='%23e6c07b'/%3E%3Cpath d='M16 11L9.5 19.5M16 11L22.5 19.5M11 22h10' stroke='%2349bbdd' stroke-width='1.8' fill='none'/%3E%3C/svg%3E"
    />
    <style>
      :root {
        --bg: #07080a;
        --bg-elev: #0e1218;
        --bg-card: #121720;
        --ink: #eceff4;
        --ink-muted: #98a4b5;
        --line: rgba(255, 255, 255, 0.1);
        --line-strong: rgba(73, 187, 221, 0.35);
        --accent: #49bbdd;
        --amber: #e6c07b;
        --emerald: #34d399;
        --accent-soft: rgba(73, 187, 221, 0.12);
        --amber-soft: rgba(230, 192, 123, 0.12);
        --shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
      }

      html[data-theme='light'] {
        --bg: #f6f5f1;
        --bg-elev: #ffffff;
        --bg-card: #ffffff;
        --ink: #1a232d;
        --ink-muted: #536171;
        --line: rgba(26, 35, 45, 0.12);
        --line-strong: rgba(22, 118, 149, 0.4);
        --accent: #167695;
        --amber: #9c6b19;
        --emerald: #0f7b55;
        --accent-soft: rgba(22, 118, 149, 0.09);
        --amber-soft: rgba(156, 107, 25, 0.1);
        --shadow: 0 16px 38px rgba(20, 30, 40, 0.08);
      }

      * {
        box-sizing: border-box;
      }

      body {
        margin: 0;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'PingFang SC', 'Microsoft YaHei', sans-serif;
        background:
          radial-gradient(1200px 500px at 15% -10%, var(--accent-soft), transparent 60%),
          radial-gradient(900px 420px at 90% 0%, var(--amber-soft), transparent 55%),
          var(--bg);
        color: var(--ink);
        line-height: 1.55;
        min-height: 100vh;
      }

      .container {
        width: min(1240px, 100% - 2rem);
        margin: 0 auto;
      }

      .topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        padding: 1.1rem 0;
        border-bottom: 1px solid var(--line);
      }

      .brand {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        font-weight: 700;
        letter-spacing: -0.01em;
      }

      .brand-dot {
        width: 11px;
        height: 11px;
        border-radius: 999px;
        background: var(--accent);
        box-shadow: 0 0 14px var(--accent);
      }

      .topbar-actions {
        display: flex;
        align-items: center;
        gap: 0.65rem;
        flex-wrap: wrap;
      }

      .btn-ghost {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.45rem 0.85rem;
        border: 1px solid var(--line);
        border-radius: 999px;
        background: var(--bg-elev);
        color: var(--ink);
        font-size: 0.85rem;
        font-weight: 500;
        text-decoration: none;
        cursor: pointer;
        transition: border-color 0.2s ease, transform 0.15s ease;
      }

      .btn-ghost:hover {
        border-color: var(--line-strong);
        transform: translateY(-1px);
      }

      .btn-lang {
        border-color: var(--line-strong);
        background: var(--accent-soft);
        color: var(--accent);
        font-weight: 600;
      }

      .hero {
        padding: 3.2rem 0 2.2rem;
      }

      .eyebrow {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.3rem 0.75rem;
        border-radius: 999px;
        background: var(--accent-soft);
        border: 1px solid var(--line-strong);
        color: var(--accent);
        font-size: 0.8rem;
        font-weight: 600;
        letter-spacing: 0.02em;
      }

      h1 {
        margin: 1rem 0 0.8rem;
        font-size: clamp(1.9rem, 3.6vw, 3rem);
        line-height: 1.15;
        letter-spacing: -0.025em;
        max-width: 900px;
      }

      .hero-lead {
        margin: 0;
        max-width: 820px;
        color: var(--ink-muted);
        font-size: 1.05rem;
      }

      .arch-strip {
        margin-top: 2rem;
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 0.85rem;
      }

      .arch-pill {
        background: var(--bg-elev);
        border: 1px solid var(--line);
        border-radius: 12px;
        padding: 0.9rem 1rem;
      }

      .arch-pill strong {
        display: block;
        font-size: 0.84rem;
        color: var(--accent);
        margin-bottom: 0.2rem;
      }

      .arch-pill span {
        font-size: 0.82rem;
        color: var(--ink-muted);
      }

      .section-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 1rem;
        margin: 2.4rem 0 1.1rem;
      }

      .section-head h2 {
        margin: 0;
        font-size: 1.35rem;
      }

      .section-head p {
        margin: 0;
        color: var(--ink-muted);
        font-size: 0.9rem;
      }

      .demo-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 1.25rem;
      }

      .demo-card {
        display: flex;
        flex-direction: column;
        background: var(--bg-card);
        border: 1px solid var(--line);
        border-radius: 16px;
        padding: 1.35rem;
        box-shadow: var(--shadow);
        transition: border-color 0.2s ease, transform 0.2s ease;
      }

      .demo-card:hover {
        border-color: var(--line-strong);
        transform: translateY(-2px);
      }

      .card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        margin-bottom: 0.7rem;
      }

      .domain-badge {
        font-size: 0.76rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--accent);
      }

      .mode-badge {
        font-size: 0.72rem;
        font-weight: 600;
        padding: 0.2rem 0.55rem;
        border-radius: 999px;
        background: var(--amber-soft);
        color: var(--amber);
      }

      .card-title {
        margin: 0;
        font-size: 1.22rem;
        line-height: 1.3;
      }

      .card-subtitle {
        margin: 0.25rem 0 0.7rem;
        font-size: 0.92rem;
        color: var(--accent);
        font-weight: 500;
      }

      .card-desc {
        margin: 0 0 0.85rem;
        font-size: 0.9rem;
        color: var(--ink-muted);
      }

      .card-highlights {
        margin: 0 0 1rem;
        padding-left: 1.1rem;
        font-size: 0.85rem;
        color: var(--ink);
      }

      .card-highlights li + li {
        margin-top: 0.25rem;
      }

      .chip-section {
        margin-bottom: 0.65rem;
      }

      .chip-label {
        display: block;
        font-size: 0.72rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--ink-muted);
        margin-bottom: 0.3rem;
      }

      .chip-row {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
      }

      .chip {
        font-size: 0.74rem;
        padding: 0.18rem 0.5rem;
        border-radius: 6px;
        border: 1px solid var(--line);
      }

      .chip-tag {
        background: var(--accent-soft);
        color: var(--accent);
        border-color: transparent;
      }

      .chip-engine {
        background: var(--bg-elev);
        color: var(--ink-muted);
      }

      .btn-builder { border:1px solid currentColor; padding:8px 12px; border-radius:10px; font-size:13px; font-weight:600; color:var(--accent-ink); }
      .btn-builder:hover { text-decoration:underline; }
      .card-actions {
        flex-wrap:wrap;
        margin-top: auto;
        padding-top: 1rem;
        display: flex;
        flex-wrap: wrap;
        gap: 0.65rem;
      }

      .btn-launch {
        display: inline-flex;
        align-items: center;
        gap: 0.45rem;
        padding: 0.6rem 1.05rem;
        border-radius: 10px;
        background: var(--accent);
        color: #071018;
        font-size: 0.88rem;
        font-weight: 700;
        text-decoration: none;
        transition: opacity 0.15s ease, transform 0.15s ease;
      }

      html[data-theme='light'] .btn-launch {
        color: #ffffff;
      }

      .btn-launch:hover {
        opacity: 0.92;
        transform: translateY(-1px);
      }

      .btn-source {
        display: inline-flex;
        align-items: center;
        padding: 0.6rem 0.95rem;
        border-radius: 10px;
        border: 1px solid var(--line);
        color: var(--ink);
        font-size: 0.86rem;
        font-weight: 500;
        text-decoration: none;
      }

      .btn-source:hover {
        border-color: var(--line-strong);
      }

      .extend-card {
        margin: 2.2rem 0;
        padding: 1.35rem;
        border-radius: 14px;
        border: 1px solid var(--line);
        background: var(--bg-elev);
      }

      .arch-showcase {
        margin: 0.4rem 0 2.4rem;
      }

      .arch-card {
        background: var(--bg-card);
        border: 1px solid var(--line);
        border-radius: 18px;
        padding: 1.1rem;
        box-shadow: var(--shadow);
      }

      .arch-figure {
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: 0.95rem;
      }

      .arch-preview-link {
        display: block;
        border-radius: 12px;
        overflow: hidden;
        background: #ffffff;
        border: 1px solid rgba(15, 23, 42, 0.14);
        transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
      }

      .arch-preview-link:hover {
        transform: translateY(-1px);
        border-color: var(--line-strong);
        box-shadow: 0 12px 30px rgba(0, 0, 0, 0.22);
      }

      .arch-preview-img {
        display: block;
        width: 100%;
        height: auto;
        aspect-ratio: 1600 / 900;
      }

      .arch-toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.85rem 1.2rem;
        padding: 0.25rem 0.2rem 0.1rem;
      }

      .arch-caption-group {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
      }

      .arch-caption {
        margin: 0;
        font-size: 0.9rem;
        color: var(--ink);
        font-weight: 500;
      }

      .arch-format-hint {
        font-size: 0.8rem;
        color: var(--ink-muted);
      }

      .arch-downloads {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.6rem;
      }

      .btn-arch {
        display: inline-flex;
        align-items: center;
        gap: 0.42rem;
        padding: 0.55rem 0.95rem;
        border-radius: 10px;
        border: 1px solid var(--line-strong);
        background: var(--bg-elev);
        color: var(--ink);
        font-size: 0.85rem;
        font-weight: 600;
        text-decoration: none;
        transition: border-color 0.15s ease, background 0.15s ease, transform 0.15s ease;
      }

      .btn-arch:hover {
        border-color: var(--accent);
        background: var(--accent-soft);
        transform: translateY(-1px);
      }

      .btn-arch-primary {
        background: var(--accent);
        border-color: var(--accent);
        color: #071018;
        font-weight: 700;
      }

      .btn-arch-primary:hover {
        background: var(--accent);
        opacity: 0.92;
      }

      html[data-theme='light'] .btn-arch-primary {
        color: #ffffff;
      }

      .extend-card h3 {
        margin: 0 0 0.4rem;
        font-size: 1.08rem;
      }

      .extend-card p {
        margin: 0 0 0.75rem;
        color: var(--ink-muted);
        font-size: 0.9rem;
      }

      pre {
        margin: 0;
        padding: 0.85rem 1rem;
        border-radius: 10px;
        border: 1px solid var(--line);
        background: var(--bg);
        overflow-x: auto;
        font-size: 0.82rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      }

      footer {
        border-top: 1px solid var(--line);
        padding: 1.6rem 0 2.5rem;
        color: var(--ink-muted);
        font-size: 0.84rem;
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 0.75rem;
      }

      footer a {
        color: var(--accent);
        text-decoration: none;
      }

      footer a:hover {
        text-decoration: underline;
      }

      @media (max-width: 960px) {
        .arch-strip,
        .demo-grid {
          grid-template-columns: 1fr;
        }
      }
    </style>
  </head>
  <body>
    <header class="container topbar">
      <div class="brand">
        <span class="brand-dot" aria-hidden="true"></span>
        <span id="brand-name">${escapeHtml(zhCopy.brandName)}</span>
      </div>
      <div class="topbar-actions">
        <button
          id="lang-toggle"
          class="btn-ghost btn-lang"
          type="button"
          data-lang-toggle
          aria-pressed="false"
          aria-label="切换为英文界面"
        >
          中文 · EN
        </button>
        <button
          id="theme-toggle"
          class="btn-ghost"
          type="button"
          aria-label="${escapeHtml(zhCopy.themeAriaLabel)}"
        >
          ${escapeHtml(zhCopy.themeDark)}
        </button>
        <a id="github-link" class="btn-ghost" href="${GITHUB_REPO_URL}" target="_blank" rel="noreferrer">
          ${escapeHtml(zhCopy.githubRepo)}
        </a>
      </div>
    </header>

    <main class="container">
      <section class="hero">
        <span id="hero-eyebrow" class="eyebrow">${escapeHtml(zhCopy.eyebrow)}</span>
        <h1 id="hero-title">${escapeHtml(zhCopy.heroTitle)}</h1>
        <p id="hero-lead" class="hero-lead">${renderCodeTicksHtml(zhCopy.heroLead)}</p>

        <div class="arch-strip">
${archHtml}
        </div>
      </section>

      <section id="architecture-overview" class="arch-showcase" data-arch-section>
        <div class="section-head">
          <h2 id="arch-section-title">${escapeHtml(zhCopy.archSectionTitle)}</h2>
          <p id="arch-section-subtitle">${escapeHtml(zhCopy.archSectionSubtitle)}</p>
        </div>
        <div class="arch-card">
          <figure class="arch-figure">
            <a
              id="arch-preview-link"
              class="arch-preview-link"
              href="./architecture/${ARCHITECTURE_BASE_NAME}-zh.svg"
              target="_blank"
              rel="noreferrer"
              title="${escapeHtml(zhCopy.archPreviewTitle)}"
            >
              <img
                id="arch-preview-img"
                class="arch-preview-img"
                src="./architecture/${ARCHITECTURE_BASE_NAME}-zh.svg"
                alt="${escapeHtml(zhCopy.archPreviewAlt)}"
                width="1600"
                height="900"
                loading="lazy"
                decoding="async"
              />
            </a>
            <figcaption class="arch-toolbar">
              <div class="arch-caption-group">
                <p id="arch-caption" class="arch-caption">${escapeHtml(zhCopy.archCaption)}</p>
                <span id="arch-format-hint" class="arch-format-hint">${escapeHtml(zhCopy.archFormatHint)}</span>
              </div>
              <div class="arch-downloads">
                <a
                  id="arch-dl-png"
                  class="btn-arch btn-arch-primary"
                  data-arch-download="png"
                  href="./architecture/${ARCHITECTURE_BASE_NAME}-zh.png"
                  download="${ARCHITECTURE_BASE_NAME}-zh.png"
                >
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 2.5v7.5M5 7.5L8 10.5l3-3M3 13h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  <span class="btn-arch-label">${escapeHtml(zhCopy.archDownloadPng)}</span>
                </a>
                <a
                  id="arch-dl-svg"
                  class="btn-arch"
                  data-arch-download="svg"
                  href="./architecture/${ARCHITECTURE_BASE_NAME}-zh.svg"
                  download="${ARCHITECTURE_BASE_NAME}-zh.svg"
                >
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 2.5v7.5M5 7.5L8 10.5l3-3M3 13h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  <span class="btn-arch-label">${escapeHtml(zhCopy.archDownloadSvg)}</span>
                </a>
                <a
                  id="arch-dl-pdf"
                  class="btn-arch"
                  data-arch-download="pdf"
                  href="./architecture/${ARCHITECTURE_BASE_NAME}-zh.pdf"
                  download="${ARCHITECTURE_BASE_NAME}-zh.pdf"
                >
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 2.5v7.5M5 7.5L8 10.5l3-3M3 13h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  <span class="btn-arch-label">${escapeHtml(zhCopy.archDownloadPdf)}</span>
                </a>
              </div>
            </figcaption>
          </figure>
        </div>
      </section>

      <section>
        <div class="section-head">
          <h2 id="section-title">${escapeHtml(zhCopy.sectionTitle)}</h2>
          <p id="section-subtitle">${renderCodeTicksHtml(zhCopy.sectionSubtitle)}</p>
        </div>
        <div class="demo-grid">
          ${cardsHtml}
        </div>
      </section>

      <section class="extend-card">
        <h3 id="extend-title">${escapeHtml(zhCopy.extendTitle)}</h3>
        <p id="extend-desc">${renderCodeTicksHtml(zhCopy.extendDesc)}</p>
        <pre id="extend-snippet">${escapeHtml(zhCopy.extendSnippet)}</pre>
      </section>
    </main>

    <footer class="container">
      <div id="footer-license">
        <span>${escapeHtml(zhCopy.footerLicensePrefix)}</span><a id="footer-license-link" href="./LICENSE">${escapeHtml(zhCopy.footerLicenseLink)}</a><span>${escapeHtml(zhCopy.footerLicenseMid)}</span><a id="footer-notices-link" href="./THIRD_PARTY_NOTICES.md">${escapeHtml(zhCopy.footerNoticesLink)}</a><span>${escapeHtml(zhCopy.footerLicenseSuffix)}</span>
      </div>
      <div>
        <a href="${GITHUB_REPO_URL}" target="_blank" rel="noreferrer">${GITHUB_REPO_URL}</a>
      </div>
    </footer>

    <script id="vkg-portal-data" type="application/json">${safeJsonSerialize(embeddedPayload)}</script>
    <script type="module">
      import {
        buildDemoHref, withLocale,
        getLocale,
        getLocaleToggleMeta,
        initLocale,
        subscribeLocale,
        syncDocumentLocale,
        toggleLocale,
      } from './vkg-i18n.js';

      const dataEl = document.getElementById('vkg-portal-data');
      const payload = JSON.parse(dataEl ? dataEl.textContent || '{}' : '{}');
      const root = document.documentElement;
      const themeBtn = document.getElementById('theme-toggle');
      const langBtn = document.getElementById('lang-toggle');
      const THEME_KEY = 'vkg-portal-theme';

      function setInlineCodeText(el, text) {
        if (!el) return;
        const parts = String(text || '').split(/\`([^\`]+)\`/g);
        el.replaceChildren();
        parts.forEach((part, idx) => {
          if (idx % 2 === 1) {
            const code = document.createElement('code');
            code.textContent = part;
            el.appendChild(code);
          } else if (part.length > 0) {
            el.appendChild(document.createTextNode(part));
          }
        });
      }

      function syncThemeButton(locale) {
        if (!themeBtn) return;
        const copy = payload.copy[locale] || payload.copy.zh;
        const isDark = root.getAttribute('data-theme') !== 'light';
        themeBtn.textContent = isDark ? copy.themeDark : copy.themeLight;
        themeBtn.setAttribute('aria-label', copy.themeAriaLabel);
      }

      function applyTheme(theme) {
        root.setAttribute('data-theme', theme);
        syncThemeButton(getLocale());
      }

      function renderChips(container, items, className) {
        if (!container) return;
        container.replaceChildren();
        for (const item of items) {
          const span = document.createElement('span');
          span.className = className;
          span.textContent = item;
          container.appendChild(span);
        }
      }

      function applyLocale(locale) {
        const copy = payload.copy[locale] || payload.copy.zh;
        const toggleMeta = getLocaleToggleMeta(locale);
        syncDocumentLocale(locale, { title: copy.pageTitle });

        if (langBtn) {
          langBtn.textContent = toggleMeta.label;
          langBtn.setAttribute('aria-label', toggleMeta.ariaLabel);
          langBtn.setAttribute('aria-pressed', String(toggleMeta.ariaPressed));
        }

        const setText = (id, value) => {
          const node = document.getElementById(id);
          if (node) node.textContent = value;
        };

        setText('brand-name', copy.brandName);
        setText('github-link', copy.githubRepo);
        setText('hero-eyebrow', copy.eyebrow);
        setText('hero-title', copy.heroTitle);
        setInlineCodeText(document.getElementById('hero-lead'), copy.heroLead);
        setText('arch-section-title', copy.archSectionTitle);
        setText('arch-section-subtitle', copy.archSectionSubtitle);
        setText('arch-caption', copy.archCaption);
        setText('arch-format-hint', copy.archFormatHint);

        const archLoc = locale === 'en' ? 'en' : 'zh';
        const archStem = '${ARCHITECTURE_BASE_NAME}-' + archLoc;
        const archPreviewLink = document.getElementById('arch-preview-link');
        const archPreviewImg = document.getElementById('arch-preview-img');
        if (archPreviewLink) {
          archPreviewLink.setAttribute('href', './architecture/' + archStem + '.svg');
          archPreviewLink.setAttribute('title', copy.archPreviewTitle);
        }
        if (archPreviewImg) {
          archPreviewImg.setAttribute('src', './architecture/' + archStem + '.svg');
          archPreviewImg.setAttribute('alt', copy.archPreviewAlt);
        }
        const archDownloadMap = [
          ['arch-dl-png', 'png', copy.archDownloadPng],
          ['arch-dl-svg', 'svg', copy.archDownloadSvg],
          ['arch-dl-pdf', 'pdf', copy.archDownloadPdf],
        ];
        for (const [elId, ext, labelText] of archDownloadMap) {
          const dlLink = document.getElementById(elId);
          if (!dlLink) continue;
          const fileName = archStem + '.' + ext;
          dlLink.setAttribute('href', './architecture/' + fileName);
          dlLink.setAttribute('download', fileName);
          const lbl = dlLink.querySelector('.btn-arch-label');
          if (lbl) lbl.textContent = labelText;
        }

        setText('section-title', copy.sectionTitle);
        setInlineCodeText(document.getElementById('section-subtitle'), copy.sectionSubtitle);
        setText('extend-title', copy.extendTitle);
        setInlineCodeText(document.getElementById('extend-desc'), copy.extendDesc);
        setText('extend-snippet', copy.extendSnippet);

        document.querySelectorAll('.arch-pill[data-arch-idx]').forEach((pill) => {
          const idx = Number(pill.getAttribute('data-arch-idx'));
          const item = copy.arch[idx];
          if (!item) return;
          const strong = pill.querySelector('strong');
          const span = pill.querySelector('span');
          if (strong) strong.textContent = item.title;
          setInlineCodeText(span, item.desc);
        });

        const footerLicense = document.getElementById('footer-license');
        if (footerLicense) {
          const spans = footerLicense.querySelectorAll('span');
          if (spans[0]) spans[0].textContent = copy.footerLicensePrefix;
          if (spans[1]) spans[1].textContent = copy.footerLicenseMid;
          if (spans[2]) spans[2].textContent = copy.footerLicenseSuffix;
          setText('footer-license-link', copy.footerLicenseLink);
          setText('footer-notices-link', copy.footerNoticesLink);
        }

        for (const demo of payload.demos || []) {
          const card = document.querySelector(\`.demo-card[data-demo-slug="\${demo.slug}"]\`);
          if (!card) continue;
          const locData = demo.i18n[locale] || demo.i18n.zh;
          const domainBadge = card.querySelector('.domain-badge');
          const modeBadge = card.querySelector('.mode-badge');
          const titleEl = card.querySelector('.card-title');
          const subtitleEl = card.querySelector('.card-subtitle');
          const descEl = card.querySelector('.card-desc');
          const highlightsEl = card.querySelector('.card-highlights');
          const standardsLabel = card.querySelector('[data-chip-label="standards"]');
          const enginesLabel = card.querySelector('[data-chip-label="engines"]');
          const launchLink = card.querySelector('.btn-launch');
          const launchLabel = card.querySelector('.btn-launch-label');
          const builder=card.querySelector('.btn-builder');
          if(builder){
            builder.href=withLocale('./city/?view=builder', locale);
            builder.textContent=locale==='zh'?'本体构造视图':'Ontology Builder';
          }
          const sourceLink = card.querySelector('.btn-source');

          if (domainBadge) domainBadge.textContent = \`\${demo.num} · \${locData.domain}\`;
          if (modeBadge) modeBadge.textContent = copy[demo.modeKey] || '';
          if (titleEl) titleEl.textContent = locData.title;
          if (subtitleEl) subtitleEl.textContent = locData.subtitle;
          if (descEl) descEl.textContent = locData.description;
          if (highlightsEl) {
            highlightsEl.replaceChildren();
            for (const h of locData.highlights) {
              const li = document.createElement('li');
              li.textContent = h;
              highlightsEl.appendChild(li);
            }
          }
          if (standardsLabel) standardsLabel.textContent = copy.standardsLabel;
          if (enginesLabel) enginesLabel.textContent = copy.enginesLabel;
          renderChips(card.querySelector('.chip-row-tags'), locData.tags, 'chip chip-tag');
          renderChips(card.querySelector('.chip-row-engines'), locData.engines, 'chip chip-engine');
          if (launchLabel) launchLabel.textContent = copy.launchDemo;
          if (launchLink) launchLink.setAttribute('href', demo.slug === 'city' ? withLocale('./city/?view=city#live-runtime', locale) : buildDemoHref(demo.slug, locale));
          if (sourceLink) sourceLink.textContent = copy.docsOntology;
        }

        syncThemeButton(locale);
      }

      try {
        const savedTheme = localStorage.getItem(THEME_KEY);
        if (savedTheme === 'light' || savedTheme === 'dark') {
          root.setAttribute('data-theme', savedTheme);
        }
      } catch {}

      const initialLocale = initLocale({ syncDocument: true, syncUrl: false });
      subscribeLocale(applyLocale);
      applyLocale(initialLocale);

      if (themeBtn) {
        themeBtn.addEventListener('click', () => {
          const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
          applyTheme(next);
          try {
            localStorage.setItem(THEME_KEY, next);
          } catch {}
        });
      }

      if (langBtn) {
        langBtn.addEventListener('click', () => {
          const nextLocale = getLocale() === 'zh' ? 'en' : 'zh';
          const nextTitle = (payload.copy[nextLocale] || payload.copy.zh).pageTitle;
          toggleLocale({ title: nextTitle });
        });
      }
    </script>
  </body>
</html>
`;
}

function main() {
  const args = new Set(process.argv.slice(2));
  const demosOnly = args.has('--demos-only');
  const skipDemoBuild = args.has('--skip-demo-build');

  const demos = discoverDemos();
  console.log(`[build-site] Discovered ${demos.length} demos: ${demos.map((d) => d.slug).join(', ')}`);

  if (!skipDemoBuild) {
    for (const demo of demos) {
      buildDemoWorkspace(demo.slug);
    }
  }

  if (demosOnly) {
    console.log('[build-site] --demos-only complete.');
    return;
  }

  if (!fs.existsSync(VKG_I18N_BROWSER_ENTRY)) {
    throw new Error(`Missing vkg-i18n browser entry at ${VKG_I18N_BROWSER_ENTRY}`);
  }

  fs.rmSync(SITE_DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(SITE_DIST_DIR, { recursive: true });

  for (const demo of demos) {
    const srcDist = path.join(DEMOS_DIR, demo.slug, 'web', 'dist');
    if (!fs.existsSync(srcDist)) {
      throw new Error(`Missing built dist directory for "${demo.slug}": ${srcDist}`);
    }
    const destDist = path.join(SITE_DIST_DIR, demo.slug);
    fs.cpSync(srcDist, destDist, { recursive: true });
  }

  fs.copyFileSync(VKG_I18N_BROWSER_ENTRY, path.join(SITE_DIST_DIR, 'vkg-i18n.js'));

  const archOutDir = path.join(SITE_DIST_DIR, 'architecture');
  fs.mkdirSync(archOutDir, { recursive: true });
  for (const filename of ARCHITECTURE_RELEASE_FILES) {
    const src = path.join(ARCHITECTURE_RELEASE_DIR, filename);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing architecture release asset at ${src}`);
    }
    fs.copyFileSync(src, path.join(archOutDir, filename));
  }

  fs.writeFileSync(path.join(SITE_DIST_DIR, '.nojekyll'), '', 'utf8');
  fs.writeFileSync(path.join(SITE_DIST_DIR, 'index.html'), renderPortalHtml(demos), 'utf8');
  fs.writeFileSync(path.join(SITE_DIST_DIR, 'demos.json'), JSON.stringify(demos, null, 2) + '\n', 'utf8');

  for (const noticeFile of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    const src = path.join(REPO_ROOT, noticeFile);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(SITE_DIST_DIR, noticeFile));
    }
  }

  const postgisLicense = path.join(REPO_ROOT, 'node_modules', '@electric-sql', 'pglite-postgis', 'LICENSE');
  const waterSiteDir = path.join(SITE_DIST_DIR, 'water');
  if (fs.existsSync(postgisLicense) && fs.existsSync(waterSiteDir)) {
    fs.copyFileSync(postgisLicense, path.join(waterSiteDir, 'POSTGIS_WASM_LICENSE.txt'));
  }

  console.log(`[build-site] Unified portal ready at ${SITE_DIST_DIR}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main();
}
