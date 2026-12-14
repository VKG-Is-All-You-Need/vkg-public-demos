import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { discoverDemos } from './build-site.mjs';
import { startSiteServer } from './serve-site.mjs';

function resolveChromiumExecutable() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  try {
    const defaultPath = chromium.executablePath();
    if (defaultPath && fs.existsSync(defaultPath)) {
      return defaultPath;
    }
  } catch {
    // Fallback to ~/.cache/ms-playwright below
  }
  const cacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cacheDir)) {
    const dirs = fs
      .readdirSync(cacheDir)
      .filter((d) => d.startsWith('chromium-'))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidate = path.join(cacheDir, dir, 'chrome-linux64', 'chrome');
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

function fetchWireHead(targetUrl) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const mod = parsed.protocol === 'https:' ? https : http;
    const req = mod.request(
      parsed,
      {
        method: 'GET',
        headers: {
          'Accept-Encoding': 'gzip, deflate, br',
          Range: 'bytes=0-15',
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            magicHex: buf.subarray(0, 2).toString('hex'),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}
function parseBaseUrlArg() {
  const idx = process.argv.indexOf('--base-url');
  if (idx >= 0 && process.argv[idx + 1]) {
    const raw = process.argv[idx + 1].trim();
    return raw.endsWith('/') ? raw : `${raw}/`;
  }
  return null;
}

function parseScreenshotsDirArg() {
  const idx = process.argv.indexOf('--screenshots-dir');
  if (idx >= 0 && process.argv[idx + 1]) {
    return path.resolve(process.argv[idx + 1].trim());
  }
  return process.env.CITY_SCREENSHOTS_DIR ? path.resolve(process.env.CITY_SCREENSHOTS_DIR) : null;
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB (${bytes} B)`;
}

async function ensureWorkbenchOpen(page) {
  await page.waitForTimeout(300);
  const tabVisible = await page.getByRole('tab', { name: '业务洞察' }).isVisible().catch(() => false);
  if (tabVisible) return;
  const openBtn = page.locator('button', { hasText: /展开工作台/ }).first();
  if (await openBtn.isVisible().catch(() => false)) {
    await openBtn.click();
  }
  await page.getByRole('tab', { name: '业务洞察' }).waitFor({ state: 'visible', timeout: 15_000 });
}

async function runWithNetworkRetry(label, fn) {
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const msg = String(err?.message || err);
      const isTransient =
        msg.includes('ERR_NETWORK_CHANGED') ||
        msg.includes('ERR_CONNECTION_CLOSED') ||
        msg.includes('ERR_CONNECTION_RESET') ||
        msg.includes('ERR_CONNECTION_TIMED_OUT') ||
        msg.includes('ERR_HTTP2_PROTOCOL_ERROR') ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT') ||
        msg.includes('Failed to fetch');
      if (attempt < maxAttempts && isTransient) {
        console.log(`[verify-browser] ${label} hit transient host network error (attempt ${attempt}/${maxAttempts}), retrying in 1.5s...`);
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      throw err;
    }
  }
}

async function verifyPortal(browser, baseUrl) {
  const expectedOrigin = new URL(baseUrl).origin;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const badRequests = [];
  const pageErrors = [];
  const consoleErrors = [];

  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('http://') || url.startsWith('https://')) {
      const parsed = new URL(url);
      if (parsed.origin !== expectedOrigin) {
        badRequests.push(`cross-origin: ${url}`);
      }
      if (/\/api(\/|$|\?)/.test(parsed.pathname)) {
        badRequests.push(`/api request: ${url}`);
      }
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('requestfailed', (req) => {
    badRequests.push(`requestfailed: ${req.url()} (${req.failure()?.errorText || 'unknown'})`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  try {
    const res = await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 30_000 });
    if (!res || res.status() !== 200) {
      throw new Error(`Portal returned HTTP ${res?.status() ?? 'none'}`);
    }
    const demos = discoverDemos();
    for (const demo of demos) {
      const link = page.locator(`a[href="./${demo.slug}/"]`);
      await link.waitFor({ state: 'visible', timeout: 10_000 });
    }
    const cityCard = page.locator('[data-demo-slug="city"]');
    await cityCard.waitFor({ state: 'visible', timeout: 10_000 });
    const cityCardText = (await cityCard.innerText()) || '';
    if (!cityCardText.includes('VKG × 城市数据融合')) {
      throw new Error('Portal City card is missing expected Chinese bilingual copy');
    }
    if (badRequests.length > 0) throw new Error(`Portal network violation: ${badRequests.join('; ')}`);
    if (pageErrors.length > 0) throw new Error(`Portal pageerror: ${pageErrors.join('; ')}`);
    if (consoleErrors.length > 0) throw new Error(`Portal console.error: ${consoleErrors.join('; ')}`);
    console.log(`[verify-browser] portal OK -> ${baseUrl}`);
  } finally {
    await context.close();
  }
}

const DEMO_SPECS = [
  {
    slug: 'grid',
    presetSelector: '[data-tour-target^="vkg-preset-"]',
    rejectBtn: '[data-tour-target="action-tie35"]',
    rejectSelector: '.shacl-result-card.is-reject',
    passBtn: '[data-tour-target="action-tie32"]',
    passSelector: '.shacl-result-card.is-pass',
  },
  {
    slug: 'netops',
    presetSelector: '[data-tour-target^="preset-"]',
    rejectBtn: '[data-tour-target="action-danger-isolate"]',
    rejectSelector: '.shacl-box.violation',
    passBtn: '[data-tour-target="action-heal-all"]',
    passSelector: '.shacl-box.conforms',
  },
  {
    slug: 'water',
    presetSelector: '[data-tour-target^="query-"]',
    rejectBtn: '[data-tour-target="action-reckless-close"]',
    rejectText: '红线拦截 · 已回滚',
    passBtn: '[data-tour-target="action-safe-bundle"]',
    passText: '合规放行 · 已生效',
    checkPostgisArchive: true,
  },
  {
    slug: 'factory',
    presetSelector: '[data-tour-target^="preset-"]',
    preRejectBtn: '[data-tour-target="action-inject-shock"]',
    rejectBtn: '[data-tour-target="action-reckless-stop"]',
    rejectSelector: '.shacl-report-card.is-blocked',
    passBtn: '[data-tour-target="action-compliant-closed-loop"]',
    passSelector: '.shacl-report-card.is-pass',
  },
];

async function verifyDemo(browser, baseUrl, spec) {
  const demoUrl = new URL(`./${spec.slug}/`, baseUrl).toString();
  const expectedOrigin = new URL(baseUrl).origin;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const badRequests = [];
  const failedAssetResponses = [];
  const pageErrors = [];
  const consoleErrors = [];
  let postgisArchiveCheck = null;

  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('http://') || url.startsWith('https://')) {
      const parsed = new URL(url);
      if (parsed.origin !== expectedOrigin) {
        badRequests.push(`cross-origin: ${url}`);
      }
      if (/\/api(\/|$|\?)/.test(parsed.pathname)) {
        badRequests.push(`/api request: ${url}`);
      }
    }
  });

  page.on('response', (res) => {
    const url = res.url();
    if (res.status() >= 400) {
      failedAssetResponses.push(`HTTP ${res.status()} ${url}`);
    }
    if (spec.checkPostgisArchive && /postgis\.tar/.test(url)) {
      const headers = res.headers();
      postgisArchiveCheck = {
        url,
        status: res.status(),
        contentType: headers['content-type'] || '',
        contentEncoding: headers['content-encoding'] || '',
        contentLength: Number(headers['content-length'] || 0),
      };
    }
  });

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('requestfailed', (req) => {
    badRequests.push(`requestfailed: ${req.url()} (${req.failure()?.errorText || 'unknown'})`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  try {
    console.log(`[verify-browser] Loading ${spec.slug} at ${demoUrl}...`);
    const nav = await page.goto(demoUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    if (!nav || nav.status() !== 200) {
      throw new Error(`${spec.slug}: navigation HTTP ${nav?.status() ?? 'none'}`);
    }

    // Wait for cold-start WASM runtime + WebGL 3D stage + guided tour card
    try {
      await page.locator('.tour').waitFor({ state: 'visible', timeout: 90_000 });
    } catch (err) {
      const bannerText = await page.locator('[data-testid="runtime-boot-banner"]').innerText().catch(() => '(none)');
      throw new Error(
        `${spec.slug}: .tour wait failed (${err.message}); banner=${JSON.stringify(bannerText)}; badRequests=${JSON.stringify(badRequests)}; consoleErrors=${JSON.stringify(consoleErrors)}`,
      );
    }
    // Allow step-0 enter() hooks (e.g. Grid peak-fault injection) to finish before skipping tour
    await page.waitForTimeout(300);
    await page
      .locator('.tour-status[data-state="loading"]')
      .waitFor({ state: 'detached', timeout: 45_000 });
    await page.locator('.tour-skip').click({ force: true });
    await page.locator('.tour').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
    await ensureWorkbenchOpen(page);

    // 1. Precompiled SQL query execution
    await page.getByRole('tab', { name: '业务洞察' }).click();
    const presets = page.locator(spec.presetSelector);
    await presets.first().waitFor({ state: 'visible', timeout: 30_000 });
    const presetCount = await presets.count();
    await presets.nth(presetCount > 1 ? 1 : 0).click();
    await page.locator('table.data-table tbody tr').first().waitFor({ state: 'visible', timeout: 20_000 });
    const rowCount = await page.locator('table.data-table tbody tr').count();
    if (rowCount === 0) {
      throw new Error(`${spec.slug}: precompiled query returned 0 rows`);
    }

    // 2. SHACL rejection + compliant action
    await page.getByRole('tab', { name: 'AI 处置与红线' }).click();
    await page.waitForTimeout(350);
    if (spec.preRejectBtn) {
      const preBtn = page.locator(spec.preRejectBtn);
      if (await preBtn.isVisible().catch(() => false) && await preBtn.isEnabled().catch(() => false)) {
        await preBtn.click();
        await page.waitForFunction(
          (sel) => {
            const el = document.querySelector(sel);
            return el && !el.disabled;
          },
          spec.rejectBtn,
          { timeout: 15_000 },
        );
      }
    }

    await page.locator(spec.rejectBtn).waitFor({ state: 'visible', timeout: 15_000 });
    await page.waitForFunction(
      (sel) => {
        const el = document.querySelector(sel);
        return el && !el.disabled;
      },
      spec.rejectBtn,
      { timeout: 15_000 },
    );
    await page.locator(spec.rejectBtn).click();
    if (spec.rejectSelector) {
      await page.locator(spec.rejectSelector).waitFor({ state: 'visible', timeout: 25_000 });
    } else {
      await page.getByText(spec.rejectText).first().waitFor({ state: 'visible', timeout: 25_000 });
    }

    await page.waitForFunction(
      (sel) => {
        const el = document.querySelector(sel);
        return el && !el.disabled;
      },
      spec.passBtn,
      { timeout: 15_000 },
    );
    await page.locator(spec.passBtn).click();
    if (spec.passSelector) {
      await page.locator(spec.passSelector).waitFor({ state: 'visible', timeout: 25_000 });
    } else {
      await page.getByText(spec.passText).first().waitFor({ state: 'visible', timeout: 25_000 });
    }

    // 3. PROV-O Audit Chain verification
    await page.getByRole('tab', { name: '操作追溯' }).click();
    await page
      .locator(
        '[data-tour-target="audit-rollback"], [data-tour-target="action-undo-latest"], [data-tour-target="action-rollback-latest"]',
      )
      .first()
      .waitFor({ state: 'visible', timeout: 15_000 });

    // 4. Scenario navigation verification (reopen tour, switch to 2nd scenario)
    await page.locator('.tour-button').click();
    await page.locator('.tour').waitFor({ state: 'visible', timeout: 15_000 });
    const pills = page.locator('.tour-scenario-pill');
    if ((await pills.count()) > 1) {
      await pills.nth(1).click();
      await page.locator('.tour-status[data-state="loading"]').waitFor({ state: 'detached', timeout: 45_000 });
      const tourErrors = await page.locator('.tour-status[data-state="error"]').count();
      if (tourErrors > 0) {
        const errText = await page.locator('.tour-status[data-state="error"]').first().innerText();
        throw new Error(`${spec.slug}: tour scenario switch error: ${errText}`);
      }
    }

    // 5. Water-specific PostGIS archive check (both wire headers/bytes and browser-received bytes)
    if (spec.checkPostgisArchive) {
      if (!postgisArchiveCheck) {
        throw new Error('water: PostGIS archive request was not observed');
      }
      if (postgisArchiveCheck.status !== 200) {
        throw new Error(`water: PostGIS archive HTTP ${postgisArchiveCheck.status}`);
      }
      if (postgisArchiveCheck.contentEncoding.toLowerCase().includes('gzip')) {
        throw new Error(`water: PostGIS archive unexpectedly has Content-Encoding: ${postgisArchiveCheck.contentEncoding}`);
      }
      const wire = await fetchWireHead(postgisArchiveCheck.url);
      if (wire.magicHex !== '1f8b') {
        throw new Error(`water: PostGIS wire bytes invalid (magic=${wire.magicHex})`);
      }
      const wireEncoding = String(wire.headers['content-encoding'] || '');
      if (wireEncoding.toLowerCase().includes('gzip')) {
        throw new Error(`water: PostGIS wire request has Content-Encoding: ${wireEncoding}`);
      }
      const browserFetch = await page.evaluate(async (assetUrl) => {
        let lastErr = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const r = await fetch(assetUrl, { cache: 'force-cache' });
            const buf = new Uint8Array(await r.arrayBuffer());
            const hex = Array.from(buf.slice(0, 2))
              .map((b) => b.toString(16).padStart(2, '0'))
              .join('');
            return {
              status: r.status,
              encoding: r.headers.get('content-encoding') || '',
              size: buf.length,
              magicHex: hex,
            };
          } catch (err) {
            lastErr = err;
            await new Promise((res) => setTimeout(res, 500));
          }
        }
        throw lastErr;
      }, postgisArchiveCheck.url);
      if (browserFetch.magicHex !== '1f8b' || browserFetch.size < 15_000_000) {
        throw new Error(
          `water: browser PostGIS fetch bytes invalid (magic=${browserFetch.magicHex}, size=${browserFetch.size})`,
        );
      }
      console.log(
        `[verify-browser] water PostGIS archive OK: status=${postgisArchiveCheck.status} type=${postgisArchiveCheck.contentType} encoding=${wireEncoding || '(none)'} magic=${browserFetch.magicHex} size=${browserFetch.size}`,
      );
    }

    if (badRequests.length > 0) throw new Error(`${spec.slug} network violation: ${badRequests.join('; ')}`);
    if (failedAssetResponses.length > 0) throw new Error(`${spec.slug} HTTP >=400 responses: ${failedAssetResponses.join('; ')}`);
    if (pageErrors.length > 0) throw new Error(`${spec.slug} pageerror: ${pageErrors.join('; ')}`);
    if (consoleErrors.length > 0) throw new Error(`${spec.slug} console.error: ${consoleErrors.join('; ')}`);

    console.log(`[verify-browser] ${spec.slug} ALL CHECKS PASSED (queryRows=${rowCount}, SHACL reject+pass, PROV-O, tour)`);
  } finally {
    await context.close();
  }
}

async function saveCityScreenshot(page, screenshotsDir, filename, options = {}) {
  if (!screenshotsDir) return;
  const { settleMs = 700, expectCardVisible = false } = options;
  fs.mkdirSync(screenshotsDir, { recursive: true });
  await page.evaluate(() => {
    document.querySelector('[data-city-stage]')?.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
  if (expectCardVisible) {
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-city-card]');
        if (!el || el.hasAttribute('hidden')) return false;
        const rect = el.getBoundingClientRect();
        return parseFloat(getComputedStyle(el).opacity) > 0.95 && rect.width > 200 && rect.height > 120;
      },
      null,
      { timeout: 10_000 },
    );
  }
  await page.waitForTimeout(settleMs);
  const outPath = path.join(screenshotsDir, filename);
  await page.screenshot({ path: outPath, fullPage: false });
  console.log(`[verify-browser] saved screenshot -> ${outPath}`);
}

async function verifyCityDemo(browser, baseUrl, screenshotsDir) {
  const expectedOrigin = new URL(baseUrl).origin;
  const demoUrl = `${baseUrl}city/`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const badRequests = [];
  const failedAssetResponses = [];
  const pageErrors = [];
  const consoleErrors = [];
  const glbUrls = new Set();
  const seenResBytes = new Map();
  let navStartMs = 0;

  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('http://') || url.startsWith('https://')) {
      const parsed = new URL(url);
      if (parsed.origin !== expectedOrigin) {
        badRequests.push(`cross-origin: ${url}`);
      }
      if (/\/api(\/|$|\?)/.test(parsed.pathname)) {
        badRequests.push(`/api request: ${url}`);
      }
    }
  });
  page.on('response', (res) => {
    const status = res.status();
    const url = res.url();
    if (status >= 400) {
      failedAssetResponses.push(`${status} ${url}`);
    } else if (url.endsWith('.glb')) {
      glbUrls.add(url);
    }
    const cl = Number(res.headers()['content-length'] || 0);
    if (cl > 0 && !seenResBytes.has(url)) seenResBytes.set(url, cl);
  });
  page.on('requestfinished', async (req) => {
    const sizes = await req.sizes().catch(() => null);
    if (sizes && sizes.responseBodySize > 0) {
      seenResBytes.set(req.url(), sizes.responseBodySize);
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('requestfailed', (req) => {
    badRequests.push(`requestfailed: ${req.url()} (${req.failure()?.errorText || 'unknown'})`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  const collectTransferBytes = async () => {
    const resTimingBytes = await page.evaluate(() => {
      let total = 0;
      for (const entry of performance.getEntriesByType('resource')) {
        total += entry.transferSize || entry.encodedBodySize || 0;
      }
      return total;
    });
    const trackedBytes = [...seenResBytes.values()].reduce((acc, b) => acc + b, 0);
    return Math.max(resTimingBytes, trackedBytes);
  };

  try {
    // 1) Default Simplified Chinese entry & staged first-frame vs query-ready metrics
    navStartMs = Date.now();
    const res = await page.goto(demoUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    if (!res || res.status() !== 200) {
      throw new Error(`city returned HTTP ${res?.status() ?? 'none'}`);
    }
    const firstFrameHandle = await page.waitForFunction(
      () => {
        if (window.__CITY_DEBUG__?.ready !== true) return false;
        let bytes = 0;
        for (const entry of performance.getEntriesByType('resource')) {
          if (!/pglite\.wasm|pglite\.data|initdb/i.test(entry.name)) {
            bytes += entry.transferSize || entry.encodedBodySize || 0;
          }
        }
        return { bytes };
      },
      null,
      { timeout: 45_000 },
    );
    const firstFrameMs = Date.now() - navStartMs;
    const firstFrameBytes = (await firstFrameHandle.jsonValue()).bytes;

    await page.waitForFunction(() => window.__CITY_DEBUG__?.dbReady === true, null, { timeout: 60_000 });
    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
    const queryReadyMs = Date.now() - navStartMs;
    const queryReadyBytes = await collectTransferBytes();
    await page.evaluate(() => window.__CITY_DEBUG__.endTour());

    if (glbUrls.size < 25) {
      throw new Error(`city: expected >= 25 HTTP 200 .glb assets, got ${glbUrls.size}`);
    }

    const zhCheck = await page.evaluate(() => {
      const body = document.body.innerText;
      return {
        lang: document.documentElement.lang,
        hasTitle: body.includes('VKG × 城市数据融合'),
        hasSource: body.includes('城市基础数据'),
        hasFooterCredit: body.includes('三维模型资产'),
        dbPill: document.querySelector('[data-city-db-status]')?.textContent?.trim() || '',
      };
    });
    if (
      !zhCheck.lang.startsWith('zh') ||
      !zhCheck.hasTitle ||
      !zhCheck.hasSource ||
      !zhCheck.hasFooterCredit ||
      !zhCheck.dbPill.includes('PGlite')
    ) {
      throw new Error(`city: Chinese bilingual check failed: ${JSON.stringify(zhCheck)}`);
    }

    // Check rendered non-blank WebGL canvas
    const canvas = page.locator('[data-city-viewport] canvas');
    await canvas.waitFor({ state: 'visible', timeout: 10_000 });
    const canvasBox = await canvas.boundingBox();
    if (!canvasBox || canvasBox.width < 300 || canvasBox.height < 300) {
      throw new Error(`city: WebGL canvas too small (${JSON.stringify(canvasBox)})`);
    }
    const canvasShot = await canvas.screenshot();
    if (canvasShot.byteLength < 15_000) {
      throw new Error(`city: WebGL canvas screenshot looks blank (${canvasShot.byteLength} bytes)`);
    }

    // 2) Verify Collapsible Technical Evidence Drawer (collapsed by default -> expandable -> honest SQL provenance)
    const collapsedByDefault = await page.evaluate(
      () => document.querySelector('[data-tech-evidence]')?.hasAttribute('open') === false,
    );
    if (!collapsedByDefault) {
      throw new Error('city: Technical Evidence drawer must be collapsed by default');
    }
    await page.locator('[data-tech-evidence] summary').click();
    await page.waitForFunction(
      () =>
        (document.querySelector('[data-evidence-live-sql]')?.textContent || '').includes(
          'browser-pglite-parameterized-sql',
        ) && (document.querySelector('[data-evidence-schema]')?.textContent || '').includes('gis'),
      null,
      { timeout: 10_000 },
    );
    await page.locator('[data-tech-evidence] summary').click();
    await page.locator('[data-city-stage]').scrollIntoViewIfNeeded();

    // 3) LLM Wiki Entity Dossier: open Hospital, inspect YAML + Sparkline + [[WikiLinks]], scrub Time, fly camera & Back
    await page.evaluate(() => {
      const d = window.__CITY_DEBUG__;
      d.setPlaying(false);
      d.setDay(0);
      d.setTimeOfDay(18 * 3600 + 900);
    });
    await page.locator('[data-wiki-jump="building:10"]').click();
    await page.locator('[data-city-card]:not([hidden]) .card-title').waitFor({ state: 'visible', timeout: 10_000 });
    const wikiCheck = await page.evaluate(() => ({
      title: document.querySelector('[data-city-card] .card-title')?.textContent?.trim() || '',
      yaml: document.querySelector('[data-wiki-frontmatter]')?.textContent || '',
      hasSparkline: Boolean(document.querySelector('[data-city-card] svg.wiki-sparkline polyline')),
      sparkValBefore: document.querySelector('[data-city-card] .wiki-spark-val')?.textContent?.trim() || '',
      hasLinkEdge14: Boolean(document.querySelector('[data-wiki-link="edge:14"]')),
      camBefore: window.__CITY_DEBUG__.getCameraPose(),
    }));
    if (
      !wikiCheck.title.includes('市立医院') ||
      !wikiCheck.yaml.includes('city:Hospital') ||
      !wikiCheck.hasSparkline ||
      !wikiCheck.hasLinkEdge14
    ) {
      throw new Error(`city: Hospital Wiki dossier check failed: ${JSON.stringify(wikiCheck)}`);
    }
    await saveCityScreenshot(page, screenshotsDir, 'city-zh-wiki.png', {
      settleMs: 700,
      expectCardVisible: true,
    });

    // Scrub timeline to morning rush (08:30) and confirm sparkline axis/marker updates cleanly
    await page.evaluate(() => {
      window.__CITY_DEBUG__.setTimeOfDay(8 * 3600 + 1800);
    });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-city-card] .wiki-spark-axis')?.textContent?.includes('08:30'),
      null,
      { timeout: 10_000 },
    );

    // Click bidirectional [[WikiLink]] -> edge:14, confirm title switches and camera flew, then navigate Back
    await page.locator('[data-wiki-link="edge:14"]').click();
    await page.waitForFunction(
      () =>
        !(document.querySelector('[data-city-card] .card-title')?.textContent || '').includes('市立医院'),
      null,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(450);
    const camAfterLink = await page.evaluate(() => window.__CITY_DEBUG__.getCameraPose());
    if (
      wikiCheck.camBefore &&
      camAfterLink &&
      Math.hypot(
        camAfterLink.target[0] - wikiCheck.camBefore.target[0],
        camAfterLink.target[2] - wikiCheck.camBefore.target[2],
      ) < 0.01
    ) {
      throw new Error('city: clicking [[WikiLink]] did not move 3D camera target');
    }
    await page.locator('[data-wiki-back]').click();
    await page.waitForFunction(
      () =>
        (document.querySelector('[data-city-card] .card-title')?.textContent || '').includes('市立医院'),
      null,
      { timeout: 10_000 },
    );

    // 4) Built-in Agent Playbooks: #1 safe Approve commit + #4 SHACL Guardrail Block rollback
    await page.locator('[data-workbench-tab="agent"]').click();
    const revBeforeCommit = await page.evaluate(() => window.__CITY_DEBUG__.getStateRevision());
    await page.locator('[data-playbook-btn="hospital_signal_opt"]').click();
    await page.locator('[data-proposal-card].is-pass [data-proposal-approve]').waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator('[data-proposal-approve]').click();
    await page.locator('[data-proposal-card].is-committed').waitFor({ state: 'visible', timeout: 15_000 });
    const revAfterCommit = await page.evaluate(() => window.__CITY_DEBUG__.getStateRevision());
    if (revAfterCommit <= revBeforeCommit) {
      throw new Error(`city: Playbook #1 commit did not advance stateRevision (${revBeforeCommit} -> ${revAfterCommit})`);
    }

    await page.locator('[data-playbook-btn="guardrail_block_hospital"]').click();
    await page.locator('[data-proposal-card].is-blocked [data-proposal-approve]').waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator('[data-proposal-approve]').click();
    await page.waitForFunction(
      async (expectedRev) => {
        const chain = await window.__CITY_DEBUG__.getAuditChain();
        const revNow = window.__CITY_DEBUG__.getStateRevision();
        return (
          revNow === expectedRev &&
          chain.verification?.valid === true &&
          chain.records?.some((r) => r.status === 'rejected' && r.actionType === 'close_road_corridor')
        );
      },
      revAfterCommit,
      { timeout: 15_000 },
    );
    await saveCityScreenshot(page, screenshotsDir, 'city-agent-guardrail.png', {
      settleMs: 700,
      expectCardVisible: true,
    });

    // 5) Single-transaction v1.0 -> v1.1 Online Ontology Evolution
    await page.locator('[data-workbench-tab="evolution"]').click();
    await page.locator('[data-evolve-v11]').click();
    await page.waitForFunction(
      () => window.__CITY_DEBUG__.getVersion() === 'v1.1',
      null,
      { timeout: 20_000 },
    );
    await page.waitForFunction(
      () =>
        (document.querySelector('[data-wiki-frontmatter]')?.textContent || '').includes('city:FloodSensor') &&
        document.querySelector('[data-wiki-jump="flood_sensor:FS-01"]')?.hasAttribute('hidden') === false,
      null,
      { timeout: 15_000 },
    );
    await saveCityScreenshot(page, screenshotsDir, 'city-v11-evolved.png', {
      settleMs: 700,
      expectCardVisible: true,
    });

    // Return to Queries tab and close Wiki card before layer / canvas picking checks
    await page.locator('[data-workbench-tab="queries"]').click();
    if (await page.locator('[data-card-close]').isVisible().catch(() => false)) {
      await page.locator('[data-card-close]').click();
    }

    // 6) Switch to 4-layer VKG stack view
    await page.locator('[data-city-view="layers"]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-city-viewport]')?.getAttribute('data-view') === 'layers',
      null,
      { timeout: 10_000 },
    );
    await saveCityScreenshot(page, screenshotsDir, 'city-layers.png', { settleMs: 1500 });

    await page.locator('[data-city-view="city"]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-city-viewport]')?.getAttribute('data-view') === 'city',
      null,
      { timeout: 10_000 },
    );

    // 7) Toggle a data source off and back on, test all 3 query groups, then pick 3D building via canvas click
    const trafficSwitch = page.locator('label.source:has(input[data-source="traffic"])');
    await trafficSwitch.click();
    await page.waitForFunction(
      () => (document.querySelector('[data-city-source-count]')?.textContent || '').includes('7 / 8'),
      null,
      { timeout: 10_000 },
    );
    await trafficSwitch.click();
    await page.waitForFunction(
      () => (document.querySelector('[data-city-source-count]')?.textContent || '').includes('8 / 8'),
      null,
      { timeout: 10_000 },
    );

    const groupTabs = page.locator('[data-group-tab]');
    const groupCount = await groupTabs.count();
    if (groupCount !== 3) {
      throw new Error(`city: expected 3 query groups, found ${groupCount}`);
    }
    for (let g = 0; g < groupCount; g++) {
      await groupTabs.nth(g).click();
      const firstQuery = page.locator('[data-city-query]:not([hidden])').first();
      await firstQuery.click();
      await page.waitForFunction(
        () => document.querySelectorAll('[data-city-result] .result').length >= 1,
        null,
        { timeout: 10_000 },
      );
    }

    await page.waitForTimeout(500);
    const pickPt = await page.evaluate(() => {
      const d = window.__CITY_DEBUG__;
      document.querySelector('[data-city-stage]')?.scrollIntoView({ block: 'center', behavior: 'instant' });
      d.setPlaying(false);
      d.setCameraPose([220, 420, 660], [0, 8, 15]);
      for (let id = 1; id <= 60; id++) {
        const pt = d.getPickScreenPoint({ type: 'building', id });
        if (!pt || pt.x < 360 || pt.x > 1080 || pt.y < 260 || pt.y > 720) continue;
        if (document.elementFromPoint(pt.x, pt.y)?.tagName === 'CANVAS') return pt;
      }
      return null;
    });
    if (!pickPt) {
      throw new Error('city: could not locate unobstructed 3D building pick target');
    }
    await page.mouse.click(pickPt.x, pickPt.y);
    await page.locator('[data-city-card]:not([hidden]) .card-title').waitFor({ state: 'visible', timeout: 10_000 });
    const pickedTitle = (await page.locator('[data-city-card]:not([hidden]) .card-title').textContent())?.trim() || '';

    // 8) Switch to English via 中文 · EN toggle
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45_000 }),
      page.locator('header [data-lang-toggle]').click(),
    ]);
    await page.waitForFunction(() => window.__CITY_DEBUG__?.ready === true, null, { timeout: 45_000 });
    await page.waitForFunction(() => window.__CITY_DEBUG__?.dbReady === true, null, { timeout: 60_000 });
    await page.evaluate(() => window.__CITY_DEBUG__.endTour());

    const enCheck = await page.evaluate(() => {
      const body = document.body.innerText;
      return {
        lang: document.documentElement.lang,
        hasTitle: body.includes('VKG × Urban data fusion'),
        hasSource: body.includes('Base city data'),
        hasFooterCredit: body.includes('3D Model Assets'),
      };
    });
    if (enCheck.lang !== 'en' || !enCheck.hasTitle || !enCheck.hasSource || !enCheck.hasFooterCredit) {
      throw new Error(`city: English switch check failed: ${JSON.stringify(enCheck)}`);
    }

    await page.evaluate(() => {
      const d = window.__CITY_DEBUG__;
      d.setPlaying(false);
      d.setDay(2);
      d.setTimeOfDay(15 * 3600);
    });
    await page.waitForTimeout(300);
    const simCheck = await page.evaluate(() => ({
      clock: document.querySelector('[data-city-clock]')?.textContent?.trim(),
      metrics: window.__CITY_DEBUG__.getMetrics(),
    }));
    if (simCheck.clock !== '15:00' || !simCheck.metrics?.modelsLoaded || simCheck.metrics.drawCalls < 50 || simCheck.metrics.activeVehicleCount <= 0) {
      throw new Error(`city: unexpected simulation metrics: ${JSON.stringify(simCheck)}`);
    }

    await page.locator('[data-wiki-jump="building:10"]').click();
    await page.locator('[data-city-card]:not([hidden]) .card-title').waitFor({ state: 'visible', timeout: 10_000 });
    await saveCityScreenshot(page, screenshotsDir, 'city-en.png', {
      settleMs: 700,
      expectCardVisible: true,
    });

    if (badRequests.length > 0) throw new Error(`city network violation: ${badRequests.join('; ')}`);
    if (failedAssetResponses.length > 0) throw new Error(`city HTTP >=400 responses: ${failedAssetResponses.join('; ')}`);
    if (pageErrors.length > 0) throw new Error(`city pageerror: ${pageErrors.join('; ')}`);
    if (consoleErrors.length > 0) throw new Error(`city console.error: ${consoleErrors.join('; ')}`);

    console.log(
      `[verify-browser] city ALL CHECKS PASSED (glbs=${glbUrls.size}, firstFrame=${firstFrameMs}ms/${formatMiB(firstFrameBytes)}, queryReady=${queryReadyMs}ms/${formatMiB(queryReadyBytes)}, drawCalls=${simCheck.metrics.drawCalls}, picked="${pickedTitle}")`,
    );
  } finally {
    await context.close();
  }
}

async function verifyCityByokIsolated(browser, baseUrl) {
  let mockTurnCount = 0;
  let sawToolRoleMessage = false;
  const mockServer = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET' && req.url?.startsWith('/v1/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'mock-city-model' }] }));
      return;
    }

    if (req.method === 'POST' && req.url?.startsWith('/v1/chat/completions')) {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const msgs = Array.isArray(payload.messages) ? payload.messages : [];
        if (msgs.length <= 2 && String(msgs[msgs.length - 1]?.content ?? '').trim() === 'ping') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              choices: [{ message: { role: 'assistant', content: 'OK' } }],
            }),
          );
          return;
        }
        if (msgs.some((m) => m.role === 'tool')) {
          sawToolRoleMessage = true;
        }
        mockTurnCount += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (mockTurnCount === 1) {
          res.end(
            JSON.stringify({
              choices: [
                {
                  message: {
                    role: 'assistant',
                    content: null,
                    tool_calls: [
                      {
                        id: 'byok_call_1',
                        type: 'function',
                        function: {
                          name: 'computeCongestionCascade',
                          arguments: JSON.stringify({ intersectionId: 7 }),
                        },
                      },
                    ],
                  },
                },
              ],
            }),
          );
          return;
        }
        if (mockTurnCount === 2) {
          res.end(
            JSON.stringify({
              choices: [
                {
                  message: {
                    role: 'assistant',
                    content: null,
                    tool_calls: [
                      {
                        id: 'byok_call_2',
                        type: 'function',
                        function: {
                          name: 'adjust_signal_timing',
                          arguments: JSON.stringify({
                            intersectionId: 7,
                            greenNsSec: 38,
                            greenEwSec: 22,
                            pedestrianClearanceSec: 10,
                          }),
                        },
                      },
                    ],
                  },
                },
              ],
            }),
          );
          return;
        }
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content:
                    '<script>window.__BYOK_XSS=1</script><img src=x onerror="window.__BYOK_XSS=2">BYOK proposal ready',
                },
              },
            ],
          }),
        );
      });
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const addr = mockServer.address();
  const mockLocalBase = `http://127.0.0.1:${addr.port}`;
  const isHttpsTarget = new URL(baseUrl).protocol === 'https:';
  // On remote https:// Pages, chromium blocks http://127.0.0.1 mixed-content requests before fetch,
  // so map https://mock-byok.test to the local Node mock server cleanly while testing localhost TCP directly in local runs.
  const configuredByokBase = isHttpsTarget
    ? 'https://mock-byok.test/v1'
    : `${mockLocalBase}/v1`;
  const allowedOrigins = new Set([new URL(baseUrl).origin, new URL(configuredByokBase).origin]);

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const badRequests = [];
  const pageErrors = [];

  if (isHttpsTarget) {
    await page.route('https://mock-byok.test/**', async (route) => {
      const req = route.request();
      const corsHeaders = {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'Content-Type, Authorization',
      };
      if (req.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: corsHeaders });
        return;
      }
      const parsed = new URL(req.url());
      const reqHeaders = {};
      if (req.headers()['content-type']) reqHeaders['content-type'] = req.headers()['content-type'];
      if (req.headers().authorization) reqHeaders.authorization = req.headers().authorization;
      const bodyStr = req.postData() ?? '';
      const upstream = await new Promise((resolve, reject) => {
        const proxyReq = http.request(
          {
            hostname: '127.0.0.1',
            port: addr.port,
            path: `${parsed.pathname}${parsed.search}`,
            method: req.method(),
            headers: reqHeaders,
          },
          (proxyRes) => {
            const chunks = [];
            proxyRes.on('data', (c) => chunks.push(c));
            proxyRes.on('end', () =>
              resolve({
                status: proxyRes.statusCode ?? 200,
                contentType: String(proxyRes.headers['content-type'] || 'application/json'),
                body: Buffer.concat(chunks).toString('utf8'),
              }),
            );
          },
        );
        proxyReq.on('error', reject);
        if (bodyStr) proxyReq.write(bodyStr);
        proxyReq.end();
      });
      await route.fulfill({
        status: upstream.status,
        headers: {
          ...corsHeaders,
          'content-type': upstream.contentType,
        },
        body: upstream.body,
      });
    });
  }

  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('http://') || url.startsWith('https://')) {
      const origin = new URL(url).origin;
      if (!allowedOrigins.has(origin)) {
        badRequests.push(`unexpected origin in BYOK test: ${url}`);
      }
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    const targetUrl = isHttpsTarget ? `${baseUrl}city/` : `${baseUrl}city/?byokLocalTest=1`;
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForFunction(
      () => window.__CITY_DEBUG__?.ready === true && window.__CITY_DEBUG__?.dbReady === true,
      null,
      { timeout: 60_000 },
    );
    await page.evaluate(() => window.__CITY_DEBUG__.endTour());

    await page.locator('[data-workbench-tab="agent"]').click();
    await page.locator('[data-byok-config-btn]').click();
    await page.locator('[data-byok-baseurl]').fill(configuredByokBase);
    await page.locator('[data-byok-model]').fill('mock-city-model');
    await page.locator('[data-byok-apikey]').fill('sk-mock-ephemeral-only');
    await page.locator('[data-byok-test]').click();
    await page.waitForFunction(
      () => {
        const s = document.querySelector('[data-byok-status]')?.textContent || '';
        return s.includes('Connected') || s.includes('200') || s.includes('成功') || s.toLowerCase().includes('ok');
      },
      null,
      { timeout: 10_000 },
    );
    await page.locator('[data-byok-save]').click();

    // Ensure API key NEVER leaks to localStorage/sessionStorage
    const storageCheck = await page.evaluate(() => ({
      local: JSON.stringify(Object.entries(localStorage)),
      session: JSON.stringify(Object.entries(sessionStorage)),
      revBefore: window.__CITY_DEBUG__.getStateRevision(),
    }));
    if (storageCheck.local.includes('sk-mock') || storageCheck.session.includes('sk-mock')) {
      throw new Error('city BYOK: API key leaked into browser storage!');
    }

    await page.locator('[data-byok-prompt]').fill('Analyze intersection 7 congestion and propose a safe adjustment');
    await page.locator('[data-byok-send]').click();

    await page.locator('[data-proposal-card].is-pass [data-proposal-approve]').waitFor({ state: 'visible', timeout: 20_000 });
    await page.waitForFunction(
      () => (document.querySelector('[data-byok-output]')?.textContent || '').includes('BYOK proposal ready'),
      null,
      { timeout: 20_000 },
    );

    const postByok = await page.evaluate(() => ({
      revAfter: window.__CITY_DEBUG__.getStateRevision(),
      xssVar: window.__BYOK_XSS,
      scriptNodes: document.querySelectorAll('[data-byok-output] script, [data-byok-output] img').length,
      outputText: document.querySelector('[data-byok-output]')?.textContent || '',
    }));

    if (postByok.revAfter !== storageCheck.revBefore) {
      throw new Error('city BYOK: unapproved LLM proposal mutated stateRevision without human click!');
    }
    if (postByok.xssVar !== undefined || postByok.scriptNodes > 0) {
      throw new Error(`city BYOK: unsafe HTML/script injection detected: ${JSON.stringify(postByok)}`);
    }
    if (!sawToolRoleMessage) {
      throw new Error('city BYOK: mock OpenAI server never received tool result messages');
    }
    if (badRequests.length > 0) throw new Error(`city BYOK network violation: ${badRequests.join('; ')}`);
    if (pageErrors.length > 0) throw new Error(`city BYOK pageerror: ${pageErrors.join('; ')}`);

    console.log(
      `[verify-browser] city BYOK ISOLATED TEST PASSED (rounds=${mockTurnCount}, memoryOnlyKey=true, xssSafe=true)`,
    );
  } finally {
    await context.close();
    await new Promise((resolve) => mockServer.close(resolve));
  }
}

async function main() {
  const cliBaseUrl = parseBaseUrlArg();
  const screenshotsDir = parseScreenshotsDirArg();
  let localServer = null;
  const baseUrl = cliBaseUrl || (localServer = await startSiteServer({ port: 0 })).baseUrl;

  const executablePath = resolveChromiumExecutable();
  const targetHost = new URL(baseUrl).hostname;
  const isLocalHost = targetHost === '127.0.0.1' || targetHost === 'localhost' || targetHost === '::1';
  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    '';
  const args = [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-background-networking',
  ];
  if (!isLocalHost && envProxy) {
    args.push(`--proxy-server=${envProxy}`, '--proxy-bypass-list=localhost,127.0.0.1,::1');
  }
  const launchBrowser = () =>
    chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      headless: true,
      args,
    });

  try {
    await runWithNetworkRetry('portal', async () => {
      const browser = await launchBrowser();
      try {
        await verifyPortal(browser, baseUrl);
      } finally {
        await browser.close();
      }
    });
    for (const spec of DEMO_SPECS) {
      await runWithNetworkRetry(spec.slug, async () => {
        const browser = await launchBrowser();
        try {
          await verifyDemo(browser, baseUrl, spec);
        } finally {
          await browser.close();
        }
      });
    }
    await runWithNetworkRetry('city', async () => {
      const browser = await launchBrowser();
      try {
        await verifyCityDemo(browser, baseUrl, screenshotsDir);
      } finally {
        await browser.close();
      }
    });
    await runWithNetworkRetry('city-byok', async () => {
      const browser = await launchBrowser();
      try {
        await verifyCityByokIsolated(browser, baseUrl);
      } finally {
        await browser.close();
      }
    });
    console.log(`[verify-browser] ALL PORTAL & ${DEMO_SPECS.length + 1} DEMOS VERIFIED AT ${baseUrl}`);
  } finally {
    if (localServer) {
      await localServer.close();
    }
  }
}

main().catch((err) => {
  console.error('[verify-browser] FAILED:', err);
  process.exit(1);
});
