import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DEMOS_DIR = path.join(REPO_ROOT, 'demos');
const SITE_DIST_DIR = path.join(REPO_ROOT, 'site-dist');
const GITHUB_REPO_URL = 'https://github.com/VKG-Is-All-You-Need/vkg-public-demos';

const REQUIRED_FIELDS = [
  'slug',
  'title',
  'subtitle',
  'domain',
  'description',
  'tags',
  'engines',
  'highlights',
  'order',
  'hasBackend',
  'defaultMode',
];

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function validateManifest(raw, dirName) {
  for (const field of REQUIRED_FIELDS) {
    if (!(field in raw)) {
      throw new Error(`demos/${dirName}/demo.json is missing required field "${field}"`);
    }
  }
  if (typeof raw.slug !== 'string' || raw.slug !== dirName) {
    throw new Error(`demos/${dirName}/demo.json "slug" must match folder name "${dirName}"`);
  }
  for (const strField of ['title', 'subtitle', 'domain', 'description']) {
    if (typeof raw[strField] !== 'string' || raw[strField].trim().length === 0) {
      throw new Error(`demos/${dirName}/demo.json "${strField}" must be a non-empty string`);
    }
  }
  for (const arrField of ['tags', 'engines', 'highlights']) {
    if (
      !Array.isArray(raw[arrField]) ||
      raw[arrField].length === 0 ||
      raw[arrField].some((item) => typeof item !== 'string' || item.trim().length === 0)
    ) {
      throw new Error(`demos/${dirName}/demo.json "${arrField}" must be a non-empty string array`);
    }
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
    manifests.push(raw);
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

function renderPortalHtml(demos) {
  const cardsHtml = demos
    .map((demo, idx) => {
      const tagsHtml = demo.tags
        .map((t) => `<span class="chip chip-tag">${escapeHtml(t)}</span>`)
        .join('');
      const enginesHtml = demo.engines
        .map((e) => `<span class="chip chip-engine">${escapeHtml(e)}</span>`)
        .join('');
      const highlightsHtml = demo.highlights
        .map((h) => `<li>${escapeHtml(h)}</li>`)
        .join('');
      const num = String(idx + 1).padStart(2, '0');
      const modeText =
        demo.defaultMode === 'static'
          ? demo.hasBackend
            ? 'Browser-Native WASM'
            : 'Browser-Native 3D Sim'
          : 'HTTP Mode';

      return `
        <article class="demo-card" data-demo-slug="${escapeHtml(demo.slug)}">
          <div class="card-top">
            <span class="domain-badge">${num} · ${escapeHtml(demo.domain)}</span>
            <span class="mode-badge">${escapeHtml(modeText)}</span>
          </div>
          <h2 class="card-title">${escapeHtml(demo.title)}</h2>
          <p class="card-subtitle">${escapeHtml(demo.subtitle)}</p>
          <p class="card-desc">${escapeHtml(demo.description)}</p>
          <ul class="card-highlights">${highlightsHtml}</ul>
          <div class="chip-section">
            <span class="chip-label">Standards</span>
            <div class="chip-row">${tagsHtml}</div>
          </div>
          <div class="chip-section">
            <span class="chip-label">Browser Engines</span>
            <div class="chip-row">${enginesHtml}</div>
          </div>
          <div class="card-actions">
            <a class="btn-launch" href="./${escapeHtml(demo.slug)}/">
              Launch Interactive 3D Demo
              <span aria-hidden="true">→</span>
            </a>
            <a class="btn-source" href="${GITHUB_REPO_URL}/tree/main/demos/${escapeHtml(demo.slug)}" target="_blank" rel="noreferrer">
              Docs &amp; Ontology
            </a>
          </div>
        </article>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en" data-theme="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>VKG Industrial Demos · Browser-Native Virtual Knowledge Graph &amp; Dynamic Ontology</title>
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

      .card-actions {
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
        <span>VKG Industrial Demos</span>
      </div>
      <div class="topbar-actions">
        <button id="theme-toggle" class="btn-ghost" type="button" aria-label="Toggle color theme">
          Theme: Dark
        </button>
        <a class="btn-ghost" href="${GITHUB_REPO_URL}" target="_blank" rel="noreferrer">
          GitHub Repository
        </a>
      </div>
    </header>

    <main class="container">
      <section class="hero">
        <span class="eyebrow">100% Browser-Native WASM · Zero Backend Required</span>
        <h1>Virtual Knowledge Graphs &amp; Dynamic Ontology for Industrial Operations</h1>
        <p class="hero-lead">
          Explore ${demos.length} interactive 3D industrial twins running real PostgreSQL (PGlite WASM),
          PostGIS &amp; EPANET physics/spatial engines, precompiled Ontop OBDA SQL rewrites,
          in-transaction W3C SHACL safety guardrails, SHA-256 PROV-O audit chains, and live
          <code>v1.0 → v1.1</code> schema evolution directly in your browser.
        </p>

        <div class="arch-strip">
          <div class="arch-pill">
            <strong>1. Zero-Copy Multi-Schema Sources</strong>
            <span>PGlite 0.6.1 (+ PostGIS 3.7 WASM) models isolated enterprise schemas in browser memory.</span>
          </div>
          <div class="arch-pill">
            <strong>2. Precompiled Ontop OBDA &amp; 3D Layers</strong>
            <span>Interactive Three.js 4-layer stack traces Ontology → R2RML Mapping → VKG → Source SQL.</span>
          </div>
          <div class="arch-pill">
            <strong>3. Transactional SHACL Guardrails</strong>
            <span><code>shacl-engine</code> validates proposed actions inside <code>tx</code>; violations trigger instant rollback.</span>
          </div>
          <div class="arch-pill">
            <strong>4. PROV-O Audit &amp; Live Evolution</strong>
            <span><code>@noble/hashes</code> SHA-256 hash chain with row-version undo and live <code>v1.1</code> onboarding.</span>
          </div>
        </div>
      </section>

      <section>
        <div class="section-head">
          <h2>Interactive Scenarios (${demos.length})</h2>
          <p>Static subpath-safe bundles (<code>base: './'</code>) · Optional <code>VITE_RUNTIME_MODE=http</code> Docker stack</p>
        </div>
        <div class="demo-grid">
          ${cardsHtml}
        </div>
      </section>

      <section class="extend-card">
        <h3>Extensible Monorepo Contract</h3>
        <p>
          All demos share <code>packages/vkg-3d-layers</code> and <code>packages/vkg-browser-runtime</code> via npm workspaces.
          Add a new scenario directory with <code>demo.json</code>, <code>README.md</code>, and <code>web/</code>, then rebuild:
        </p>
        <pre>demos/&lt;new-slug&gt;/
├── demo.json     # manifest discovered dynamically by scripts/build-site.mjs
├── README.md     # static quickstart + optional http mode docs
└── web/          # Vite app using base: './' and workspace packages
npm run build:site</pre>
      </section>
    </main>

    <footer class="container">
      <div>
        Licensed under <a href="./LICENSE">Apache-2.0</a> ·
        <a href="./THIRD_PARTY_NOTICES.md">Third-Party Notices</a> (Water PostGIS WASM bundle under GPL-2.0-or-later)
      </div>
      <div>
        <a href="${GITHUB_REPO_URL}" target="_blank" rel="noreferrer">${GITHUB_REPO_URL}</a>
      </div>
    </footer>

    <script>
      (function () {
        var root = document.documentElement;
        var btn = document.getElementById('theme-toggle');
        var key = 'vkg-portal-theme';
        function apply(theme) {
          root.setAttribute('data-theme', theme);
          if (btn) btn.textContent = theme === 'dark' ? 'Theme: Dark' : 'Theme: Light';
        }
        try {
          var saved = localStorage.getItem(key);
          if (saved === 'light' || saved === 'dark') apply(saved);
        } catch (e) {}
        if (btn) {
          btn.addEventListener('click', function () {
            var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
            apply(next);
            try {
              localStorage.setItem(key, next);
            } catch (e) {}
          });
        }
      })();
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
