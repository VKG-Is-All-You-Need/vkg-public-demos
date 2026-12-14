import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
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
    for (const slug of ['grid', 'netops', 'water', 'factory']) {
      const link = page.locator(`a[href="./${slug}/"]`);
      await link.waitFor({ state: 'visible', timeout: 10_000 });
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
    console.log(`[verify-browser] ALL PORTAL & 4 DEMOS VERIFIED AT ${baseUrl}`);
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
