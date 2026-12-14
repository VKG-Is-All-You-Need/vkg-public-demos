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

async function ensureWorkbenchOpen(page) {
  const tabVisible = await page.getByRole('tab', { name: '业务洞察' }).isVisible().catch(() => false);
  if (tabVisible) return;
  const openBtn = page.locator('button', { hasText: /展开工作台|工作台/ }).first();
  if (await openBtn.isVisible().catch(() => false)) {
    await openBtn.click();
  }
  await page.getByRole('tab', { name: '业务洞察' }).waitFor({ state: 'visible', timeout: 10_000 });
}

async function runWithNetworkRetry(label, fn) {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const msg = String(err?.message || err);
      if (attempt < maxAttempts && msg.includes('ERR_NETWORK_CHANGED')) {
        console.log(`[verify-browser] ${label} hit transient host ERR_NETWORK_CHANGED (attempt ${attempt}/${maxAttempts}), retrying...`);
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
    await page.locator('.tour-skip').click();
    await ensureWorkbenchOpen(page);

    // 1. Precompiled SQL query execution
    await page.getByRole('tab', { name: '业务洞察' }).click();
    const presets = page.locator(spec.presetSelector);
    await presets.first().waitFor({ state: 'visible', timeout: 15_000 });
    const presetCount = await presets.count();
    await presets.nth(presetCount > 1 ? 1 : 0).click();
    await page.locator('table.data-table tbody tr').first().waitFor({ state: 'visible', timeout: 20_000 });
    const rowCount = await page.locator('table.data-table tbody tr').count();
    if (rowCount === 0) {
      throw new Error(`${spec.slug}: precompiled query returned 0 rows`);
    }

    // 2. SHACL rejection + compliant action
    await page.getByRole('tab', { name: 'AI 处置与红线' }).click();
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
        const r = await fetch(assetUrl);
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

async function verifyCityDemo(browser, baseUrl) {
  const expectedOrigin = new URL(baseUrl).origin;
  const demoUrl = `${baseUrl}city/`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const badRequests = [];
  const failedAssetResponses = [];
  const pageErrors = [];
  const consoleErrors = [];
  const glbUrls = new Set();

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
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('requestfailed', (req) => {
    badRequests.push(`requestfailed: ${req.url()} (${req.failure()?.errorText || 'unknown'})`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  try {
    // 1) Default Simplified Chinese entry
    const res = await page.goto(demoUrl, { waitUntil: 'networkidle', timeout: 60_000 });
    if (!res || res.status() !== 200) {
      throw new Error(`city returned HTTP ${res?.status() ?? 'none'}`);
    }
    await page.waitForFunction(() => window.__CITY_DEBUG__?.ready === true, null, { timeout: 45_000 });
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
      };
    });
    if (!zhCheck.lang.startsWith('zh') || !zhCheck.hasTitle || !zhCheck.hasSource || !zhCheck.hasFooterCredit) {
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

    // 2) Switch to English via the 中文 · EN toggle
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle', timeout: 45_000 }),
      page.locator('header [data-lang-toggle]').click(),
    ]);
    await page.waitForFunction(() => window.__CITY_DEBUG__?.ready === true, null, { timeout: 45_000 });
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

    // 3) Check simulation time / day state updates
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

    // 4) Toggle a data source off and back on
    const trafficSwitch = page.locator('label.source:has(input[data-source="traffic"])');
    await trafficSwitch.click();
    const offCountText = await page.locator('[data-city-source-count]').textContent();
    if (!offCountText?.includes('7 / 8')) {
      throw new Error(`city: expected "7 / 8 connected" after toggling traffic off, got "${offCountText}"`);
    }
    await trafficSwitch.click();
    const onCountText = await page.locator('[data-city-source-count]').textContent();
    if (!onCountText?.includes('8 / 8')) {
      throw new Error(`city: expected "8 / 8 connected" after restoring traffic, got "${onCountText}"`);
    }

    // 5) Test each of the 3 query groups and switch to the 4-layer VKG stack view
    const groupTabs = page.locator('[data-group-tab]');
    const groupCount = await groupTabs.count();
    if (groupCount !== 3) {
      throw new Error(`city: expected 3 query groups, found ${groupCount}`);
    }
    for (let g = 0; g < groupCount; g++) {
      await groupTabs.nth(g).click();
      const firstQuery = page.locator('[data-city-query]:not([hidden])').first();
      await firstQuery.click();
      const resultRows = await page.locator('[data-city-result] .result').count();
      if (resultRows < 1) {
        throw new Error(`city: expected >= 1 result row in group ${g}`);
      }
    }

    await page.locator('[data-city-view="layers"]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-city-viewport]')?.getAttribute('data-view') === 'layers',
      null,
      { timeout: 10_000 },
    );

    // 6) Return to city view and pick a 3D entity via canvas click
    await page.locator('[data-city-view="city"]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-city-viewport]')?.getAttribute('data-view') === 'city',
      null,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(700);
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
    const detailTitle = await page.locator('[data-city-card]:not([hidden]) .card-title').textContent();
    if (!detailTitle || detailTitle.trim().length === 0) {
      throw new Error('city: clicking 3D building did not open detail card');
    }

    if (badRequests.length > 0) throw new Error(`city network violation: ${badRequests.join('; ')}`);
    if (failedAssetResponses.length > 0) throw new Error(`city HTTP >=400 responses: ${failedAssetResponses.join('; ')}`);
    if (pageErrors.length > 0) throw new Error(`city pageerror: ${pageErrors.join('; ')}`);
    if (consoleErrors.length > 0) throw new Error(`city console.error: ${consoleErrors.join('; ')}`);

    console.log(
      `[verify-browser] city ALL CHECKS PASSED (glbs=${glbUrls.size}, zh+en, drawCalls=${simCheck.metrics.drawCalls}, picked="${detailTitle.trim()}")`,
    );
  } finally {
    await context.close();
  }
}

async function main() {
  const cliBaseUrl = parseBaseUrlArg();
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
        await verifyCityDemo(browser, baseUrl);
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
