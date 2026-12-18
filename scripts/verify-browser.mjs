import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { ARCHITECTURE_RELEASE_FILES, discoverDemos } from './build-site.mjs';
import { startSiteServer } from './serve-site.mjs';

const CJK_REGEX = /[\u4e00-\u9fff]/;

function assertNoCjk(label, text) {
  if (typeof text !== 'string' || text.trim().length === 0) {
    throw new Error(`${label}: expected non-empty English text, got ${JSON.stringify(text)}`);
  }
  if (CJK_REGEX.test(text)) {
    throw new Error(`${label}: found leaked CJK characters in English UI: ${JSON.stringify(text.slice(0, 240))}`);
  }
}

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
  const envDir = process.env.I18N_SCREENSHOTS_DIR || process.env.CITY_SCREENSHOTS_DIR;
  return envDir ? path.resolve(envDir) : null;
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB (${bytes} B)`;
}

const TRANSIENT_NETWORK_PATTERNS = [
  'ERR_NETWORK_CHANGED',
  'ERR_CONNECTION_CLOSED',
  'ERR_CONNECTION_RESET',
  'ERR_CONNECTION_TIMED_OUT',
  'ERR_HTTP2_PROTOCOL_ERROR',
  'ERR_QUIC_PROTOCOL_ERROR',
  'ERR_SSL_PROTOCOL_ERROR',
  'ERR_INTERNET_DISCONNECTED',
  'ERR_NETWORK_CHANGED',
  'ERR_TIMED_OUT',
  'ERR_FAILED',
  'ECONNRESET',
  'ETIMEDOUT',
  'Failed to fetch',
];

function isTransientNetworkError(msg) {
  return TRANSIENT_NETWORK_PATTERNS.some((pattern) => msg.includes(pattern));
}

function attachPageMonitors(page, expectedOrigin, options = {}) {
  const { failOnAssetError = false, trackPostgis = false } = options;
  const badRequests = [];
  const failedAssetResponses = [];
  const pageErrors = [];
  const consoleErrors = [];
  const glbUrls = new Set();
  const seenResBytes = new Map();
  let trackNavigations = false;
  let navigationCount = 0;
  let postgisArchiveCheck = null;
  let rejectTransient = null;
  let transientErr = null;
  const transientFailure = new Promise((_, reject) => {
    rejectTransient = reject;
  });
  transientFailure.catch(() => {});

  page.on('request', (req) => {
    const url = req.url();
    if (trackNavigations && req.isNavigationRequest() && req.frame() === page.mainFrame()) {
      navigationCount += 1;
    }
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
    if (failOnAssetError && status >= 400) {
      failedAssetResponses.push(`HTTP ${status} ${url}`);
    } else if (url.endsWith('.glb')) {
      glbUrls.add(url);
    }
    if (trackPostgis && /postgis\.tar/.test(url)) {
      const headers = res.headers();
      postgisArchiveCheck = {
        url,
        status,
        contentType: headers['content-type'] || '',
        contentEncoding: headers['content-encoding'] || '',
        contentLength: Number(headers['content-length'] || 0),
      };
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
    const errText = req.failure()?.errorText || 'unknown';
    if (errText === 'net::ERR_ABORTED' && !trackNavigations) return;
    const entry = `requestfailed: ${req.url()} (${errText})`;
    badRequests.push(entry);
    if (!transientErr && isTransientNetworkError(errText)) {
      transientErr = new Error(entry);
      rejectTransient?.(transientErr);
    }
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  return {
    badRequests,
    failedAssetResponses,
    pageErrors,
    consoleErrors,
    glbUrls,
    seenResBytes,
    raceBoot: (promise) => {
      promise.catch(() => {});
      return transientErr ? Promise.reject(transientErr) : Promise.race([promise, transientFailure]);
    },
    getPostgisCheck: () => postgisArchiveCheck,
    resetNavigationCounter: () => {
      trackNavigations = true;
      navigationCount = 0;
    },
    stopNavigationCounter: () => {
      trackNavigations = false;
    },
    getNavigationCount: () => navigationCount,
    assertClean: (label) => {
      if (badRequests.length > 0) throw new Error(`${label} network violation: ${badRequests.join('; ')}`);
      if (failedAssetResponses.length > 0) throw new Error(`${label} HTTP >=400 responses: ${failedAssetResponses.join('; ')}`);
      if (pageErrors.length > 0) throw new Error(`${label} pageerror: ${pageErrors.join('; ')}`);
      if (consoleErrors.length > 0) throw new Error(`${label} console.error: ${consoleErrors.join('; ')}`);
    },
  };
}

async function saveScreenshot(page, screenshotsDir, filename, settleMs = 500) {
  if (!screenshotsDir) return;
  fs.mkdirSync(screenshotsDir, { recursive: true });
  await page.waitForTimeout(settleMs);
  const outPath = path.join(screenshotsDir, filename);
  await page.screenshot({ path: outPath, fullPage: false });
  console.log(`[verify-browser] saved screenshot -> ${outPath}`);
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
  await saveScreenshot(page, screenshotsDir, filename, settleMs);
}

async function ensureWorkbenchOpen(page) {
  await page.waitForTimeout(300);
  const tabVisible = await page.getByRole('tab', { name: /业务洞察|VKG Insights|Insights/ }).isVisible().catch(() => false);
  if (tabVisible) return;
  const openBtn = page.locator('button', { hasText: /展开工作台|工作台|Open Panel/ }).first();
  if (await openBtn.isVisible().catch(() => false)) {
    await openBtn.click();
  }
  await page.getByRole('tab', { name: /业务洞察|VKG Insights|Insights/ }).waitFor({ state: 'visible', timeout: 15_000 });
}

async function runWithNetworkRetry(label, fn) {
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const msg = String(err?.message || err);
      const isTransient = isTransientNetworkError(msg);
      if (attempt < maxAttempts && isTransient) {
        console.log(`[verify-browser] ${label} hit transient host network error (attempt ${attempt}/${maxAttempts}), retrying in 1.5s...`);
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      throw err;
    }
  }
}

async function verifyPortal(browser, baseUrl, screenshotsDir) {
  const expectedOrigin = new URL(baseUrl).origin;
  const demos = discoverDemos();

  // Context 1: Default Simplified Chinese -> live in-place switch zh -> en -> reload persistence
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const mon = attachPageMonitors(page, expectedOrigin, { failOnAssetError: true });

  try {
    const res = await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 30_000 });
    if (!res || res.status() !== 200) {
      throw new Error(`Portal returned HTTP ${res?.status() ?? 'none'}`);
    }

    for (const demo of demos) {
      await page.locator(demo.slug === 'city' ? 'a[href="./city/?view=city&lang=zh#live-runtime"]' : `a[href="./${demo.slug}/?lang=zh"]`).waitFor({ state: 'visible', timeout: 10_000 });
    }
    const zhState = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      toggleText: document.querySelector('[data-lang-toggle]')?.textContent?.trim() || '',
      heroTitle: document.getElementById('hero-title')?.textContent?.trim() || '',
      cityCard: document.querySelector('[data-demo-slug="city"]')?.textContent || '',
    }));
    if (
      zhState.lang !== 'zh-CN' ||
      zhState.toggleText !== '中文 · EN' ||
      !zhState.heroTitle.includes('虚拟知识图谱') ||
      !zhState.cityCard.includes('VKG × 城市数据融合')
    ) {
      throw new Error(`Portal default zh check failed: ${JSON.stringify(zhState)}`);
    }
    await saveScreenshot(page, screenshotsDir, 'portal-zh.png', 300);

    // Verify default zh Architecture section preview & download links
    await page.locator('#architecture-overview').scrollIntoViewIfNeeded();
    await page.waitForFunction(
      () => {
        const img = document.getElementById('arch-preview-img');
        return (
          img &&
          img.getAttribute('src')?.endsWith('vkg-dynamic-ontology-architecture-zh.svg') &&
          img.complete &&
          img.naturalWidth === 1600 &&
          img.naturalHeight === 900
        );
      },
      null,
      { timeout: 15_000 },
    );
    const zhArch = await page.evaluate(() => {
      const img = document.getElementById('arch-preview-img');
      return {
        sectionText: document.getElementById('architecture-overview')?.textContent || '',
        title: document.getElementById('arch-section-title')?.textContent?.trim() || '',
        subtitle: document.getElementById('arch-section-subtitle')?.textContent?.trim() || '',
        previewAlt: img?.getAttribute('alt') || '',
        naturalWidth: img?.naturalWidth || 0,
        naturalHeight: img?.naturalHeight || 0,
        previewHref: document.getElementById('arch-preview-link')?.getAttribute('href') || '',
        pngHref: document.getElementById('arch-dl-png')?.getAttribute('href') || '',
        pngDownload: document.getElementById('arch-dl-png')?.getAttribute('download') || '',
        svgHref: document.getElementById('arch-dl-svg')?.getAttribute('href') || '',
        svgDownload: document.getElementById('arch-dl-svg')?.getAttribute('download') || '',
        pdfHref: document.getElementById('arch-dl-pdf')?.getAttribute('href') || '',
        pdfDownload: document.getElementById('arch-dl-pdf')?.getAttribute('download') || '',
      };
    });
    if (
      !zhArch.title.includes('统一架构全景') ||
      !zhArch.subtitle.includes('Ontop 虚拟访问') ||
      !zhArch.subtitle.includes('W3C SHACL 约束校验') ||
      zhArch.naturalWidth !== 1600 ||
      zhArch.naturalHeight !== 900 ||
      /(?:双路|护栏|五环|智慧城市|五大领域|参数化\s*SQL)/.test(`${zhArch.sectionText}\n${zhArch.previewAlt}`) ||
      zhArch.previewHref !== './architecture/vkg-dynamic-ontology-architecture-zh.svg' ||
      zhArch.pngHref !== './architecture/vkg-dynamic-ontology-architecture-zh.png' ||
      zhArch.pngDownload !== 'vkg-dynamic-ontology-architecture-zh.png' ||
      zhArch.svgHref !== './architecture/vkg-dynamic-ontology-architecture-zh.svg' ||
      zhArch.svgDownload !== 'vkg-dynamic-ontology-architecture-zh.svg' ||
      zhArch.pdfHref !== './architecture/vkg-dynamic-ontology-architecture-zh.pdf' ||
      zhArch.pdfDownload !== 'vkg-dynamic-ontology-architecture-zh.pdf'
    ) {
      throw new Error(`Portal zh architecture check failed: ${JSON.stringify(zhArch)}`);
    }
    if (screenshotsDir) {
      fs.mkdirSync(screenshotsDir, { recursive: true });
      await page.waitForTimeout(300);
      const archZhShot = path.join(screenshotsDir, 'portal-arch-zh.png');
      await page.locator('#architecture-overview').screenshot({ path: archZhShot });
      console.log(`[verify-browser] saved screenshot -> ${archZhShot}`);
    }
    const [zhDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 15_000 }),
      page.locator('#arch-dl-png').click(),
    ]);
    if (zhDl.suggestedFilename() !== 'vkg-dynamic-ontology-architecture-zh.png') {
      throw new Error(`Unexpected zh PNG download filename: ${zhDl.suggestedFilename()}`);
    }
    await zhDl.path().catch(() => {});

    // Live in-place switch zh -> en (zero page reload)
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      window.__I18N_INPLACE_MARKER__ = 'portal-alive';
    });
    mon.resetNavigationCounter();
    await page.locator('[data-lang-toggle]').click();
    await page.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 10_000 });

    if (mon.getNavigationCount() !== 0) {
      throw new Error(`Portal zh->en triggered ${mon.getNavigationCount()} page navigation(s)`);
    }
    mon.stopNavigationCounter();
    for (const demo of demos) {
      await page.locator(demo.slug === 'city' ? 'a[href="./city/?view=city&lang=en#live-runtime"]' : `a[href="./${demo.slug}/?lang=en"]`).waitFor({ state: 'visible', timeout: 10_000 });
    }
    const enState = await page.evaluate(() => ({
      marker: window.__I18N_INPLACE_MARKER__,
      search: window.location.search,
      storage: localStorage.getItem('vkg-public-demos-lang'),
      toggleText: document.querySelector('[data-lang-toggle]')?.textContent?.trim() || '',
      heroTitle: document.getElementById('hero-title')?.textContent?.trim() || '',
      heroLead: document.getElementById('hero-lead')?.textContent?.trim() || '',
      sectionTitle: document.getElementById('section-title')?.textContent?.trim() || '',
      cityCard: document.querySelector('[data-demo-slug="city"]')?.textContent || '',
    }));
    if (
      enState.marker !== 'portal-alive' ||
      !enState.search.includes('lang=en') ||
      enState.storage !== 'en' ||
      enState.toggleText !== 'EN · 中文' ||
      !enState.heroTitle.includes('Virtual Knowledge Graphs') ||
      !enState.cityCard.includes('Urban data fusion')
    ) {
      throw new Error(`Portal in-place en check failed: ${JSON.stringify(enState)}`);
    }
    assertNoCjk('Portal EN heroTitle', enState.heroTitle);
    assertNoCjk('Portal EN heroLead', enState.heroLead);
    assertNoCjk('Portal EN sectionTitle', enState.sectionTitle);
    assertNoCjk('Portal EN cityCard', enState.cityCard);

    await saveScreenshot(page, screenshotsDir, 'portal-en.png', 300);

    // Verify in-place EN switch updated Architecture diagram & download links
    await page.locator('#architecture-overview').scrollIntoViewIfNeeded();
    await page.waitForFunction(
      () => {
        const img = document.getElementById('arch-preview-img');
        return (
          img &&
          img.getAttribute('src')?.endsWith('vkg-dynamic-ontology-architecture-en.svg') &&
          img.complete &&
          img.naturalWidth === 1600 &&
          img.naturalHeight === 900
        );
      },
      null,
      { timeout: 15_000 },
    );
    const enArch = await page.evaluate(() => {
      const img = document.getElementById('arch-preview-img');
      return {
        sectionText: document.getElementById('architecture-overview')?.textContent || '',
        title: document.getElementById('arch-section-title')?.textContent?.trim() || '',
        subtitle: document.getElementById('arch-section-subtitle')?.textContent?.trim() || '',
        previewHref: document.getElementById('arch-preview-link')?.getAttribute('href') || '',
        previewAlt: img?.getAttribute('alt') || '',
        naturalWidth: img?.naturalWidth || 0,
        naturalHeight: img?.naturalHeight || 0,
        pngHref: document.getElementById('arch-dl-png')?.getAttribute('href') || '',
        pngDownload: document.getElementById('arch-dl-png')?.getAttribute('download') || '',
        svgHref: document.getElementById('arch-dl-svg')?.getAttribute('href') || '',
        svgDownload: document.getElementById('arch-dl-svg')?.getAttribute('download') || '',
        pdfHref: document.getElementById('arch-dl-pdf')?.getAttribute('href') || '',
        pdfDownload: document.getElementById('arch-dl-pdf')?.getAttribute('download') || '',
      };
    });
    if (
      !enArch.title.includes('Unified Architecture Overview') ||
      !enArch.subtitle.includes('Ontop Virtual Access') ||
      !enArch.subtitle.includes('W3C SHACL Validation') ||
      enArch.naturalWidth !== 1600 ||
      enArch.naturalHeight !== 900 ||
      /(?:Dual-Path|Guardrail|5 domain|\u2014)/i.test(`${enArch.sectionText}\n${enArch.previewAlt}`) ||
      enArch.previewHref !== './architecture/vkg-dynamic-ontology-architecture-en.svg' ||
      enArch.pngHref !== './architecture/vkg-dynamic-ontology-architecture-en.png' ||
      enArch.pngDownload !== 'vkg-dynamic-ontology-architecture-en.png' ||
      enArch.svgHref !== './architecture/vkg-dynamic-ontology-architecture-en.svg' ||
      enArch.svgDownload !== 'vkg-dynamic-ontology-architecture-en.svg' ||
      enArch.pdfHref !== './architecture/vkg-dynamic-ontology-architecture-en.pdf' ||
      enArch.pdfDownload !== 'vkg-dynamic-ontology-architecture-en.pdf'
    ) {
      throw new Error(`Portal en architecture check failed: ${JSON.stringify(enArch)}`);
    }
    assertNoCjk('Portal EN architecture section', enArch.sectionText);
    assertNoCjk('Portal EN architecture preview alt', enArch.previewAlt);
    if (screenshotsDir) {
      fs.mkdirSync(screenshotsDir, { recursive: true });
      await page.waitForTimeout(300);
      const archEnShot = path.join(screenshotsDir, 'portal-arch-en.png');
      await page.locator('#architecture-overview').screenshot({ path: archEnShot });
      console.log(`[verify-browser] saved screenshot -> ${archEnShot}`);
    }
    const [enDl] = await Promise.all([
      page.waitForEvent('download', { timeout: 15_000 }),
      page.locator('#arch-dl-pdf').click(),
    ]);
    if (enDl.suggestedFilename() !== 'vkg-dynamic-ontology-architecture-en.pdf') {
      throw new Error(`Unexpected en PDF download filename: ${enDl.suggestedFilename()}`);
    }
    await enDl.path().catch(() => {});

    // Verify all 6 architecture download URLs return HTTP 200 with valid MIME & magic bytes
    const archChecks = await page.evaluate(async (files) => {
      const results = [];
      for (const file of files) {
        const res = await fetch(`./architecture/${file}`, { cache: 'no-store' });
        const ct = res.headers.get('content-type') || '';
        const buf = new Uint8Array(await res.arrayBuffer());
        const headHex = Array.from(buf.slice(0, 8))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        let svgOk = null;
        let svgViewBox = null;
        let pngWidth = null;
        let pngHeight = null;
        if (file.endsWith('.png') && buf.length >= 24) {
          const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
          pngWidth = dv.getUint32(16);
          pngHeight = dv.getUint32(20);
        } else if (file.endsWith('.svg')) {
          const text = new TextDecoder().decode(buf);
          const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
          svgOk = !doc.querySelector('parsererror') && doc.documentElement?.localName === 'svg';
          svgViewBox = doc.documentElement?.getAttribute('viewBox') || '';
        }
        results.push({
          file,
          status: res.status,
          ct,
          bytes: buf.length,
          headHex,
          pngWidth,
          pngHeight,
          svgOk,
          svgViewBox,
        });
      }
      return results;
    }, ARCHITECTURE_RELEASE_FILES);

    for (const item of archChecks) {
      if (item.status !== 200) {
        throw new Error(`Architecture GET ${item.file} returned HTTP ${item.status}`);
      }
      if (item.file.endsWith('.png')) {
        if (
          !item.ct.includes('image/png') ||
          item.headHex !== '89504e470d0a1a0a' ||
          item.pngWidth !== 3200 ||
          item.pngHeight !== 1800
        ) {
          throw new Error(`Invalid PNG response for ${item.file}: ${JSON.stringify(item)}`);
        }
      } else if (item.file.endsWith('.svg')) {
        if (!item.ct.includes('image/svg+xml') || !item.svgOk || item.svgViewBox !== '0 0 1600 900') {
          throw new Error(`Invalid SVG response for ${item.file}: ${JSON.stringify(item)}`);
        }
      } else if (item.file.endsWith('.pdf')) {
        if (!item.ct.includes('application/pdf') || !item.headHex.startsWith('255044462d')) {
          throw new Error(`Invalid PDF response for ${item.file}: ${JSON.stringify(item)}`);
        }
      }
    }
    console.log(
      `[verify-browser] verified ${archChecks.length} architecture downloads (HTTP 200, MIME & magic OK)`,
    );

    // Reload clean URL without ?lang= and verify localStorage persistence
    await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 30_000 });
    const reloadedLang = await page.evaluate(() => document.documentElement.lang);
    if (reloadedLang !== 'en') {
      throw new Error(`Portal reload persistence failed: expected en, got ${reloadedLang}`);
    }
    await page.locator('a[href="./grid/?lang=en"]').waitFor({ state: 'visible', timeout: 10_000 });

    mon.assertClean('Portal');
    console.log(`[verify-browser] portal default zh + live in-place en + reload persistence OK -> ${baseUrl}`);
  } finally {
    await context.close();
  }

  // Context 2: Fresh context ?lang=en deep link + Portal <-> Grid round-trip preserving locale
  const rtContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const rtPage = await rtContext.newPage();
  const rtMon = attachPageMonitors(rtPage, expectedOrigin, { failOnAssetError: true });

  try {
    await rtPage.goto(`${baseUrl}?lang=en`, { waitUntil: 'networkidle', timeout: 30_000 });
    const deepState = await rtPage.evaluate(() => ({
      lang: document.documentElement.lang,
      storage: localStorage.getItem('vkg-public-demos-lang'),
    }));
    if (deepState.lang !== 'en' || deepState.storage !== 'en') {
      throw new Error(`Portal ?lang=en deep-link failed: ${JSON.stringify(deepState)}`);
    }

    await rtPage.goto(baseUrl, { waitUntil: 'networkidle', timeout: 30_000 });
    if ((await rtPage.evaluate(() => document.documentElement.lang)) !== 'en') {
      throw new Error('Portal ?lang=en did not persist across clean URL reload');
    }

    // Portal -> Grid via ./grid/?lang=en
    await Promise.all([
      rtPage.waitForURL(/\/grid\/\?lang=en/, { timeout: 30_000 }),
      rtPage.locator('a[href="./grid/?lang=en"]').click(),
    ]);
    await rtPage.locator('.tour, [data-tour-target^="vkg-preset-"]').first().waitFor({ state: 'visible', timeout: 90_000 });
    await rtPage.waitForTimeout(300);
    await rtPage.locator('.tour-status[data-state="loading"]').waitFor({ state: 'detached', timeout: 45_000 });

    const gridEn = await rtPage.evaluate(() => ({
      lang: document.documentElement.lang,
      heading: document.querySelector('h1')?.textContent || '',
      backHref: document.querySelector('a.portal-back-link, a[data-portal-back]')?.getAttribute('href') || '',
      backText: document.querySelector('a.portal-back-link, a[data-portal-back]')?.textContent?.trim() || '',
    }));
    if (
      gridEn.lang !== 'en' ||
      !gridEn.heading.includes('Smart Grid') ||
      gridEn.backHref !== '../?lang=en' ||
      !gridEn.backText.includes('All Demos')
    ) {
      throw new Error(`Portal -> Grid round-trip EN failed: ${JSON.stringify(gridEn)}`);
    }

    // Toggle in-place inside Grid en -> zh, then follow back link ../ ?lang=zh -> Portal
    await rtPage.evaluate(() => {
      window.__GRID_RT_MARKER__ = 'alive';
    });
    rtMon.resetNavigationCounter();
    await rtPage.locator('[data-lang-toggle]').click();
    await rtPage.waitForFunction(() => document.documentElement.lang === 'zh-CN', null, { timeout: 10_000 });
    if (rtMon.getNavigationCount() !== 0) {
      throw new Error(`Grid round-trip en->zh triggered ${rtMon.getNavigationCount()} reload(s)`);
    }
    const gridZh = await rtPage.evaluate(() => ({
      marker: window.__GRID_RT_MARKER__,
      backHref: document.querySelector('a.portal-back-link, a[data-portal-back]')?.getAttribute('href') || '',
      backText: document.querySelector('a.portal-back-link, a[data-portal-back]')?.textContent?.trim() || '',
    }));
    if (gridZh.marker !== 'alive' || gridZh.backHref !== '../?lang=zh' || !gridZh.backText.includes('全部演示')) {
      throw new Error(`Grid round-trip zh back-link failed: ${JSON.stringify(gridZh)}`);
    }

    rtMon.stopNavigationCounter();
    await Promise.all([
      rtPage.waitForURL(/\?lang=zh/, { timeout: 30_000 }),
      rtPage.locator('a.portal-back-link, a[data-portal-back]').click(),
    ]);
    await rtPage.locator('#hero-title').waitFor({ state: 'visible', timeout: 15_000 });
    await rtPage.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});

    const portalBack = await rtPage.evaluate(() => ({
      lang: document.documentElement.lang,
      storage: localStorage.getItem('vkg-public-demos-lang'),
      heroTitle: document.getElementById('hero-title')?.textContent?.trim() || '',
    }));
    if (
      portalBack.lang !== 'zh-CN' ||
      portalBack.storage !== 'zh' ||
      !portalBack.heroTitle.includes('虚拟知识图谱')
    ) {
      throw new Error(`Grid -> Portal round-trip zh failed: ${JSON.stringify(portalBack)}`);
    }

    rtMon.assertClean('Portal <-> Grid round-trip');
    console.log('[verify-browser] portal <-> grid bilingual round-trip OK');
  } finally {
    await rtContext.close();
  }
}

const DEMO_SPECS = [
  {
    slug: 'grid',
    zhHeading: '智能配电网',
    enHeading: 'Smart Grid',
    presetSelector: '[data-tour-target^="vkg-preset-"]',
    rejectBtn: '[data-tour-target="action-tie35"]',
    rejectSelector: '.shacl-result-card.is-reject',
    passBtn: '[data-tour-target="action-tie32"]',
    passSelector: '.shacl-result-card.is-pass',
    enTabs: {
      query: 'Insights',
      actions: 'AI & SHACL',
      audit: 'Audit',
      evolution: 'Evolution',
    },
    screenshotName: 'grid-en.png',
  },
  {
    slug: 'netops',
    zhHeading: '智算与通信网络',
    enHeading: 'NetOps',
    presetSelector: '[data-tour-target^="preset-"]',
    rejectBtn: '[data-tour-target="action-danger-isolate"]',
    rejectSelector: '.shacl-box.violation',
    passBtn: '[data-tour-target="action-heal-all"]',
    passSelector: '.shacl-box.conforms',
    enTabs: {
      query: 'Insights',
      actions: 'AI & SHACL',
      audit: 'Audit',
      evolution: 'Evolution',
    },
    screenshotName: 'netops-en.png',
  },
  {
    slug: 'water',
    zhHeading: '城市供水生命线',
    enHeading: 'Urban Water',
    presetSelector: '[data-tour-target^="query-"]',
    rejectBtn: '[data-tour-target="action-reckless-close"]',
    rejectText: '红线拦截 · 已回滚',
    passBtn: '[data-tour-target="action-safe-bundle"]',
    passText: '合规放行 · 已生效',
    enPassText: 'SHACL Passed · Committed',
    enTabs: {
      query: 'Insights',
      actions: 'AI & Guardrails',
      audit: 'Audit Trail',
      evolution: 'Evolution',
    },
    checkPostgisArchive: true,
    screenshotName: 'water-en.png',
  },
  {
    slug: 'factory',
    zhHeading: '智能制造产线',
    enHeading: 'Smart Factory',
    presetSelector: '[data-tour-target^="preset-"]',
    preRejectBtn: '[data-tour-target="action-inject-shock"]',
    rejectBtn: '[data-tour-target="action-reckless-stop"]',
    rejectSelector: '.shacl-report-card.is-blocked',
    passBtn: '[data-tour-target="action-compliant-closed-loop"]',
    passSelector: '.shacl-report-card.is-pass',
    enTabs: {
      query: 'Insights',
      actions: 'AI Guardrails',
      audit: 'Audit Trail',
      evolution: 'Evolution',
    },
    screenshotName: 'factory-en.png',
  },
];

async function verifyDemo(browser, baseUrl, spec, screenshotsDir) {
  const demoUrl = new URL(`./${spec.slug}/`, baseUrl).toString();
  const expectedOrigin = new URL(baseUrl).origin;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const mon = attachPageMonitors(page, expectedOrigin, {
    failOnAssetError: true,
    trackPostgis: Boolean(spec.checkPostgisArchive),
  });

  try {
    console.log(`[verify-browser] Loading ${spec.slug} at ${demoUrl}...`);
    const nav = await page.goto(demoUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    if (!nav || nav.status() !== 200) {
      throw new Error(`${spec.slug}: navigation HTTP ${nav?.status() ?? 'none'}`);
    }

    try {
      await mon.raceBoot(page.locator('.tour').waitFor({ state: 'visible', timeout: 90_000 }));
    } catch (err) {
      const bannerText = await page.locator('[data-testid="runtime-boot-banner"]').innerText().catch(() => '(none)');
      throw new Error(
        `${spec.slug}: .tour wait failed (${err.message}); banner=${JSON.stringify(bannerText)}; badRequests=${JSON.stringify(mon.badRequests)}; consoleErrors=${JSON.stringify(mon.consoleErrors)}`,
      );
    }
    await page.waitForTimeout(300);
    await page.locator('.tour-status[data-state="loading"]').waitFor({ state: 'detached', timeout: 45_000 });

    // 1. Default Simplified Chinese verification & Daytime Light Theme Default
    const initZh = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      theme: document.documentElement.dataset.theme || '',
      themeStorageV2: localStorage.getItem('vkg-demo-theme-v2'),
      heading: document.querySelector('h1')?.textContent || '',
      toggleText: document.querySelector('[data-lang-toggle]')?.textContent?.trim() || '',
      backHref: document.querySelector('a.portal-back-link, a[data-portal-back]')?.getAttribute('href') || '',
      backText: document.querySelector('a.portal-back-link, a[data-portal-back]')?.textContent?.trim() || '',
      tourStep: document.querySelector('.tour-step')?.textContent?.trim() || '',
      tourTitle: document.querySelector('.tour-title')?.textContent?.trim() || '',
      tourMode: document.querySelector('section.tour')?.getAttribute('data-mode') || '',
    }));
    if (
      initZh.lang !== 'zh-CN' ||
      initZh.theme !== 'light' ||
      initZh.themeStorageV2 !== null ||
      initZh.tourMode !== 'manual' ||
      !initZh.heading.includes(spec.zhHeading) ||
      initZh.toggleText !== '中文 · EN' ||
      initZh.backHref !== '../?lang=zh' ||
      !initZh.backText.includes('全部演示')
    ) {
      throw new Error(`${spec.slug}: default zh/light/manual verification failed: ${JSON.stringify(initZh)}`);
    }

    // Legacy localStorage 'theme'='dark' must NOT override the new daytime default on refresh
    await page.evaluate(() => {
      localStorage.removeItem('vkg-demo-theme-v2');
      localStorage.setItem('theme', 'dark');
    });
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
    await mon.raceBoot(page.locator('.tour').waitFor({ state: 'visible', timeout: 90_000 }));
    await page.waitForTimeout(250);
    await page.locator('.tour-status[data-state="loading"]').waitFor({ state: 'detached', timeout: 45_000 });
    const legacyIgnored = await page.evaluate(() => {
      const state = {
        theme: document.documentElement.dataset.theme || '',
        themeStorageV2: localStorage.getItem('vkg-demo-theme-v2'),
        tourMode: document.querySelector('section.tour')?.getAttribute('data-mode') || '',
      };
      localStorage.removeItem('theme');
      return state;
    });
    if (
      legacyIgnored.theme !== 'light' ||
      legacyIgnored.themeStorageV2 !== null ||
      legacyIgnored.tourMode !== 'manual'
    ) {
      throw new Error(`${spec.slug}: legacy dark storage override check failed: ${JSON.stringify(legacyIgnored)}`);
    }

    if (spec.slug === 'grid') {
      await saveScreenshot(page, screenshotsDir, 'grid-day.png', 700);
    } else if (spec.slug === 'factory') {
      await saveScreenshot(page, screenshotsDir, 'factory-day.png', 700);
    }

    // 1b. Manual tour default: wait 2.6s -> must NOT auto-advance; Next/Prev + Auto Play toggle work
    await page.waitForTimeout(2600);
    const stepAfterWait = await page.locator('.tour-step').first().innerText();
    if (!stepAfterWait.trim().startsWith('1 /')) {
      throw new Error(`${spec.slug}: tour auto-advanced in default Manual mode: ${JSON.stringify(stepAfterWait)}`);
    }
    await page.locator('.tour-next').first().click();
    await page.waitForFunction(
      () => (document.querySelector('.tour-step')?.textContent?.trim() || '').startsWith('2 /'),
      null,
      { timeout: 5_000 },
    );
    await page.locator('.tour-prev').first().click();
    await page.waitForFunction(
      () => (document.querySelector('.tour-step')?.textContent?.trim() || '').startsWith('1 /'),
      null,
      { timeout: 5_000 },
    );
    await page.locator('.tour-status[data-state="loading"]').waitFor({ state: 'detached', timeout: 45_000 });
    await page.locator('[data-tour-autoplay-toggle]').click();
    const autoModeAttr = await page.locator('section.tour').getAttribute('data-mode');
    if (autoModeAttr !== 'auto') {
      throw new Error(`${spec.slug}: autoplay toggle did not switch to auto (got ${autoModeAttr})`);
    }
    await page.locator('[data-tour-autoplay-toggle]').click();
    const backManualAttr = await page.locator('section.tour').getAttribute('data-mode');
    if (backManualAttr !== 'manual') {
      throw new Error(`${spec.slug}: autoplay toggle did not switch back to manual (got ${backManualAttr})`);
    }

    // 1c. Draggable header + strict stage bounds clamping
    const dragResult = await (async () => {
      const tourBoxBefore = await page.locator('section.tour').boundingBox();
      const stageBox = await page.locator('.stage').boundingBox();
      const gripBox = await page.locator('[data-tour-drag-handle]').boundingBox();
      if (!tourBoxBefore || !stageBox || !gripBox) {
        throw new Error(`${spec.slug}: missing bounding boxes for drag test`);
      }
      const startX = gripBox.x + gripBox.width * 0.45;
      const startY = gripBox.y + gripBox.height * 0.5;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX - 110, startY - 240, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(150);
      const tourBoxDragged = await page.locator('section.tour').boundingBox();
      if (!tourBoxDragged) {
        throw new Error(`${spec.slug}: .tour lost bounding box after drag`);
      }
      const movedDist = Math.hypot(
        tourBoxDragged.x - tourBoxBefore.x,
        tourBoxDragged.y - tourBoxBefore.y,
      );
      if (movedDist < 20) {
        throw new Error(`${spec.slug}: .tour did not move significantly when dragged (dist=${movedDist})`);
      }
      const withinStage =
        tourBoxDragged.x >= stageBox.x - 1 &&
        tourBoxDragged.y >= stageBox.y - 1 &&
        tourBoxDragged.x + tourBoxDragged.width <= stageBox.x + stageBox.width + 1 &&
        tourBoxDragged.y + tourBoxDragged.height <= stageBox.y + stageBox.height + 1;
      if (!withinStage) {
        throw new Error(
          `${spec.slug}: dragged .tour escaped .stage bounds: tour=${JSON.stringify(tourBoxDragged)}, stage=${JSON.stringify(stageBox)}`,
        );
      }

      if (spec.slug === 'netops') {
        await saveScreenshot(page, screenshotsDir, 'netops-day-dragged.png', 500);
      }

      // Extreme out-of-bounds drag attempt must still clamp cleanly inside .stage
      const grip2 = await page.locator('[data-tour-drag-handle]').boundingBox();
      if (grip2) {
        const s2x = grip2.x + grip2.width * 0.45;
        const s2y = grip2.y + grip2.height * 0.5;
        await page.mouse.move(s2x, s2y);
        await page.mouse.down();
        await page.mouse.move(s2x - 900, s2y - 900, { steps: 8 });
        await page.mouse.up();
        await page.waitForTimeout(100);
        const clampedBox = await page.locator('section.tour').boundingBox();
        if (
          !clampedBox ||
          clampedBox.x < stageBox.x - 1 ||
          clampedBox.y < stageBox.y - 1 ||
          clampedBox.x + clampedBox.width > stageBox.x + stageBox.width + 1 ||
          clampedBox.y + clampedBox.height > stageBox.y + stageBox.height + 1
        ) {
          throw new Error(
            `${spec.slug}: extreme drag escaped bounds: clamped=${JSON.stringify(clampedBox)}, stage=${JSON.stringify(stageBox)}`,
          );
        }
      }
      return { movedDist };
    })();
    void dragResult;

    // 1d. Minimize -> compact pill (height <= 64px) -> Expand
    await page.locator('[data-tour-minimize-toggle]').click();
    await page.locator('.tour-mini-bar').waitFor({ state: 'visible', timeout: 5_000 });
    const miniBox = await page.locator('section.tour').boundingBox();
    const miniAttr = await page.locator('section.tour').getAttribute('data-minimized');
    if (miniAttr !== 'true' || !miniBox || miniBox.height > 64) {
      throw new Error(`${spec.slug}: minimized tour pill check failed: attr=${miniAttr}, box=${JSON.stringify(miniBox)}`);
    }
    if (spec.slug === 'water') {
      await saveScreenshot(page, screenshotsDir, 'water-day-minimized.png', 500);
    }
    await page.locator('[data-tour-minimize-toggle]').click();
    await page.locator('.tour-title').waitFor({ state: 'visible', timeout: 5_000 });
    const expandedBox = await page.locator('section.tour').boundingBox();
    const expandedAttr = await page.locator('section.tour').getAttribute('data-minimized');
    if (expandedAttr !== 'false' || !expandedBox || expandedBox.height <= 100) {
      throw new Error(`${spec.slug}: expanded tour restore failed: attr=${expandedAttr}, box=${JSON.stringify(expandedBox)}`);
    }

    // 1e. Day/Night toggle & explicit-only v2 persistence, restoring light cleanly
    await page.locator('[data-theme-toggle]').click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 5_000 });
    const darkPersisted = await page.evaluate(() => localStorage.getItem('vkg-demo-theme-v2'));
    if (darkPersisted !== 'dark') {
      throw new Error(`${spec.slug}: theme toggle did not persist dark in v2 storage (got ${darkPersisted})`);
    }
    await page.locator('[data-theme-toggle]').click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light', null, { timeout: 5_000 });
    const lightPersisted = await page.evaluate(() => {
      const val = localStorage.getItem('vkg-demo-theme-v2');
      localStorage.removeItem('vkg-demo-theme-v2');
      return val;
    });
    if (lightPersisted !== 'light') {
      throw new Error(`${spec.slug}: theme toggle back to light did not persist in v2 storage (got ${lightPersisted})`);
    }

    // 2. Live in-place switch WHILE guided tour is active (zh -> en -> zh, ZERO page reload)
    await page.evaluate((slug) => {
      window.__I18N_INPLACE_MARKER__ = slug;
    }, spec.slug);
    mon.resetNavigationCounter();
    await page.locator('[data-lang-toggle]').click();
    await page.waitForFunction(
      (prevTitle) => {
        const title = document.querySelector('.tour-title')?.textContent?.trim() || '';
        const flywheel = document.querySelector('.vkg-flywheel')?.textContent || '';
        return (
          document.documentElement.lang === 'en' &&
          title.length > 0 &&
          title !== prevTitle &&
          !/[\u4e00-\u9fff]/.test(title) &&
          !/[\u4e00-\u9fff]/.test(flywheel)
        );
      },
      initZh.tourTitle,
      { timeout: 5_000 },
    );

    if (mon.getNavigationCount() !== 0) {
      throw new Error(`${spec.slug}: mid-tour zh->en triggered ${mon.getNavigationCount()} reload(s)`);
    }
    const tourEn = await page.evaluate(() => ({
      marker: window.__I18N_INPLACE_MARKER__,
      search: window.location.search,
      storage: localStorage.getItem('vkg-public-demos-lang'),
      tourVisible: Boolean(document.querySelector('.tour')),
      tourStep: document.querySelector('.tour-step')?.textContent?.trim() || '',
      tourTitle: document.querySelector('.tour-title')?.textContent?.trim() || '',
      flywheelText: document.querySelector('.vkg-flywheel')?.textContent || '',
    }));
    if (
      tourEn.marker !== spec.slug ||
      !tourEn.search.includes('lang=en') ||
      tourEn.storage !== 'en' ||
      !tourEn.tourVisible ||
      !tourEn.tourStep.startsWith('1 /')
    ) {
      throw new Error(`${spec.slug}: mid-tour en state check failed: ${JSON.stringify(tourEn)}`);
    }
    assertNoCjk(`${spec.slug} mid-tour .tour-title`, tourEn.tourTitle);
    assertNoCjk(`${spec.slug} mid-tour .vkg-flywheel`, tourEn.flywheelText);

    await page.locator('[data-lang-toggle]').click();
    await page.waitForFunction(
      (expectedTitle) => {
        const title = document.querySelector('.tour-title')?.textContent?.trim() || '';
        return document.documentElement.lang === 'zh-CN' && title === expectedTitle;
      },
      initZh.tourTitle,
      { timeout: 5_000 },
    );
    if (mon.getNavigationCount() !== 0) {
      throw new Error(`${spec.slug}: mid-tour en->zh triggered reload`);
    }
    const tourBackZh = await page.evaluate(() => ({
      marker: window.__I18N_INPLACE_MARKER__,
      tourTitle: document.querySelector('.tour-title')?.textContent?.trim() || '',
    }));
    if (tourBackZh.marker !== spec.slug || tourBackZh.tourTitle !== initZh.tourTitle) {
      throw new Error(`${spec.slug}: mid-tour en->zh title mismatch: ${JSON.stringify(tourBackZh)} vs ${initZh.tourTitle}`);
    }

    // 3. Skip tour & run Query + SHACL Reject + SHACL Pass + Audit in zh
    await page.locator('.tour-skip').click({ force: true });
    await page.locator('.tour').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
    await ensureWorkbenchOpen(page);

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

    await page.getByRole('tab', { name: '操作追溯' }).click();
    await page
      .locator(
        '[data-tour-target="audit-rollback"], [data-tour-target="action-undo-latest"], [data-tour-target="action-rollback-latest"]',
      )
      .first()
      .waitFor({ state: 'visible', timeout: 15_000 });

    // 4. Switch to 4-layer VKG stack, toggle zh -> en in-place across layers/flywheel/audit/SHACL/query/evolution
    await page.locator('button', { hasText: /架构分层/ }).first().click();
    await page.waitForFunction(() => Boolean(document.querySelector('[data-view="layers"]')), null, { timeout: 10_000 });

    mon.resetNavigationCounter();
    await page.locator('[data-lang-toggle]').click();
    await page.waitForFunction(
      () => {
        const layerPins = Array.from(document.querySelectorAll('[data-layer]'));
        const flywheel = document.querySelector('.vkg-flywheel')?.textContent || '';
        return (
          document.documentElement.lang === 'en' &&
          layerPins.length >= 4 &&
          layerPins.every((el) => !/[\u4e00-\u9fff]/.test(el.textContent || '')) &&
          !/[\u4e00-\u9fff]/.test(flywheel)
        );
      },
      null,
      { timeout: 5_000 },
    );
    await page.waitForTimeout(200);

    if (mon.getNavigationCount() !== 0) {
      throw new Error(`${spec.slug}: workbench/layers zh->en triggered ${mon.getNavigationCount()} reload(s)`);
    }

    const enLayerAuditCheck = await page.evaluate((expectedTabs) => {
      const marker = window.__I18N_INPLACE_MARKER__;
      const heading = document.querySelector('h1')?.textContent || '';
      const toggleText = document.querySelector('[data-lang-toggle]')?.textContent?.trim() || '';
      const backHref = document.querySelector('a.portal-back-link, a[data-portal-back]')?.getAttribute('href') || '';
      const backText = document.querySelector('a.portal-back-link, a[data-portal-back]')?.textContent?.trim() || '';
      const tabTexts = Array.from(document.querySelectorAll('.drawer-tabs [role="tab"]')).map(
        (el) => el.textContent?.trim() || '',
      );
      const layerPinTexts = Array.from(document.querySelectorAll('[data-layer]')).map(
        (el) => el.textContent?.trim() || '',
      );
      const stepsText = document.querySelector('.steps')?.textContent?.trim() || '';
      const flywheelText = document.querySelector('.vkg-flywheel')?.textContent?.trim() || '';
      const firstAuditEl = document.querySelector('.prov-card, .audit-item');
      const firstAuditText = firstAuditEl
        ? (firstAuditEl.innerText || firstAuditEl.textContent || '').trim()
        : '';
      return {
        marker,
        heading,
        toggleText,
        backHref,
        backText,
        tabTexts,
        expectedTabs: Object.values(expectedTabs),
        layerPinTexts,
        stepsText,
        flywheelText,
        firstAuditText,
      };
    }, spec.enTabs);

    if (
      enLayerAuditCheck.marker !== spec.slug ||
      !enLayerAuditCheck.heading.includes(spec.enHeading) ||
      enLayerAuditCheck.toggleText !== 'EN · 中文' ||
      enLayerAuditCheck.backHref !== '../?lang=en' ||
      !enLayerAuditCheck.backText.includes('All Demos')
    ) {
      throw new Error(`${spec.slug}: EN topbar in-place check failed: ${JSON.stringify(enLayerAuditCheck)}`);
    }
    assertNoCjk(`${spec.slug} EN h1`, enLayerAuditCheck.heading);
    assertNoCjk(`${spec.slug} EN back link`, enLayerAuditCheck.backText);
    for (const tabName of enLayerAuditCheck.expectedTabs) {
      if (!enLayerAuditCheck.tabTexts.some((t) => t.includes(tabName))) {
        throw new Error(`${spec.slug}: missing EN tab "${tabName}" in ${JSON.stringify(enLayerAuditCheck.tabTexts)}`);
      }
    }
    if (enLayerAuditCheck.layerPinTexts.length < 4) {
      throw new Error(`${spec.slug}: expected >= 4 [data-layer] pins in 4-layer view, got ${enLayerAuditCheck.layerPinTexts.length}`);
    }
    for (const layerTxt of enLayerAuditCheck.layerPinTexts) {
      assertNoCjk(`${spec.slug} EN 4-layer label`, layerTxt);
    }
    assertNoCjk(`${spec.slug} EN .steps`, enLayerAuditCheck.stepsText);
    assertNoCjk(`${spec.slug} EN .vkg-flywheel`, enLayerAuditCheck.flywheelText);
    assertNoCjk(`${spec.slug} EN first PROV-O audit card`, enLayerAuditCheck.firstAuditText);

    // Check preserved SHACL pass verdict in EN
    await page.getByRole('tab', { name: new RegExp(spec.enTabs.actions) }).click();
    await page.waitForTimeout(200);
    if (spec.passSelector) {
      await page.locator(spec.passSelector).waitFor({ state: 'visible', timeout: 10_000 });
      const shaclText = await page.locator(spec.passSelector).innerText();
      assertNoCjk(`${spec.slug} EN SHACL pass card`, shaclText);
    } else {
      await page.getByText(spec.enPassText).first().waitFor({ state: 'visible', timeout: 10_000 });
    }

    // Check Evolution tab in EN
    await page.getByRole('tab', { name: new RegExp(spec.enTabs.evolution) }).click();
    await page.waitForTimeout(200);
    const evoHead = await page
      .locator('.drawer-scroll, .drawer-body')
      .first()
      .innerText()
      .catch(() => '');
    assertNoCjk(`${spec.slug} EN evolution panel`, evoHead);

    // Check preserved query result table rows & EN labels, then capture EN screenshot
    await page.getByRole('tab', { name: new RegExp(spec.enTabs.query) }).click();
    await page.waitForTimeout(250);
    const preservedRows = await page.locator('table.data-table tbody tr').count();
    if (preservedRows < rowCount) {
      throw new Error(`${spec.slug}: query rows lost after locale toggle (${preservedRows} < ${rowCount})`);
    }
    const queryIntro = await page
      .locator('.drawer-pane-intro, .card-head, .preset-summary, .drawer-section .section-heading, .table-card-head')
      .first()
      .innerText()
      .catch(() => 'Query Results');
    assertNoCjk(`${spec.slug} EN query panel`, queryIntro);

    await saveScreenshot(page, screenshotsDir, spec.screenshotName, 900);

    // 5. Scenario navigation verification (in EN after toggle, verify 2nd scenario runs cleanly)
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
      const pillEnTitle = await page.locator('.tour-title').innerText();
      assertNoCjk(`${spec.slug} EN scenario-2 .tour-title`, pillEnTitle);
    }

    // 6. Water-specific PostGIS archive check
    if (spec.checkPostgisArchive) {
      const postgisArchiveCheck = mon.getPostgisCheck();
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

    mon.stopNavigationCounter();
    mon.assertClean(spec.slug);
    console.log(
      `[verify-browser] ${spec.slug} ALL CHECKS PASSED (defaultZh, midTourInPlace, 4Layer+Audit+SHACL+QueryInPlace rows=${preservedRows}, tourScenario2)`,
    );
  } finally {
    await context.close();
  }

  // Fresh-context ?lang=en deep-link + clean URL reload persistence check
  const deepContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const deepPage = await deepContext.newPage();
  const deepMon = attachPageMonitors(deepPage, expectedOrigin, { failOnAssetError: true });
  try {
    await deepPage.goto(`${demoUrl}?lang=en`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await deepMon.raceBoot(deepPage.locator('.tour').waitFor({ state: 'visible', timeout: 90_000 }));
    await deepPage.waitForTimeout(300);
    await deepPage.locator('.tour-status[data-state="loading"]').waitFor({ state: 'detached', timeout: 45_000 });

    const deepState = await deepPage.evaluate(() => ({
      lang: document.documentElement.lang,
      storage: localStorage.getItem('vkg-public-demos-lang'),
      heading: document.querySelector('h1')?.textContent || '',
    }));
    if (deepState.lang !== 'en' || deepState.storage !== 'en' || !deepState.heading.includes(spec.enHeading)) {
      throw new Error(`${spec.slug}: ?lang=en deep-link failed: ${JSON.stringify(deepState)}`);
    }

    await deepPage.goto(demoUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await deepMon.raceBoot(deepPage.locator('.tour').waitFor({ state: 'visible', timeout: 90_000 }));
    await deepPage.waitForTimeout(300);
    await deepPage.locator('.tour-status[data-state="loading"]').waitFor({ state: 'detached', timeout: 45_000 });

    const reloadState = await deepPage.evaluate(() => ({
      lang: document.documentElement.lang,
      heading: document.querySelector('h1')?.textContent || '',
    }));
    if (reloadState.lang !== 'en' || !reloadState.heading.includes(spec.enHeading)) {
      throw new Error(`${spec.slug}: clean reload did not preserve en: ${JSON.stringify(reloadState)}`);
    }
    deepMon.assertClean(`${spec.slug} ?lang=en deep-link`);
  } finally {
    await deepContext.close();
  }
}

async function verifyCityEntityLinks(browser, baseUrl, screenshotsDir) {
  const page = await browser.newPage({ viewport: { width: 1680, height: 954 } });
  const mon = attachPageMonitors(page, new URL(baseUrl).origin, { failOnAssetError: true });
  const card = page.locator('[data-city-card]');
  const facts = card.locator('.card-rows');
  const nav = async (button, key) => {
    await button.click({ timeout: 15_000 });
    await page.locator(`[data-active-entity-key="${key}"]:visible .card-title`).waitFor({ timeout: 15_000 });
  };
  const inline = key => facts.locator(`.wiki-inline[data-wiki-link="${key}"]`).first();
  const open = async (query, key) => {
    await page.locator('[data-wiki-search]').fill(query);
    await nav(page.locator(`[data-wiki-search-results] [data-wiki-jump="${key}"]`), key);
  };
  const shot = async name => {
    if (await card.evaluate(el => el.scrollWidth > el.clientWidth + 1)) throw new Error('Wiki overflow ' + name);
    if (!screenshotsDir) return;
    await page.mouse.move(2, 2);
    for (let i = 0; ; i++) {
      try {
        await page.locator('[data-city-stage]').evaluate(el => window.scrollTo({
          top: scrollY + el.getBoundingClientRect().top - 85, behavior: 'instant',
        }));
        await saveScreenshot(page, screenshotsDir, name, 1550);
        return;
      } catch (error) {
        if (i >= 2 || !String(error).includes('Unable to capture screenshot')) throw error;
      }
    }
  };
  try {
    await page.goto(baseUrl + 'city/?view=city&lang=zh', { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.locator('[data-city-stage]').scrollIntoViewIfNeeded();
    await mon.raceBoot(page.waitForFunction(() => window.__CITY_DEBUG__?.dbReady && window.__CITY_DEBUG__?.ready,
      null, { timeout: 90_000 }));
    await page.evaluate(() => {
      const d = window.__CITY_DEBUG__;
      d.endTour();
      d.setPlaying(false);
      d.setDay(0);
      d.setTimeOfDay(8 * 3600 + 1800);
      window.__wikiMarker = d;
    });
    if (await page.locator('html').getAttribute('data-theme') !== 'light') await page.click('[data-theme-toggle]');
    await open('中央大厦', 'building:16');
    await inline('person:P01').filter({ hasText: '林晓' }).waitFor();
    await inline('company:starlight').filter({ hasText: '星河科技' }).waitFor();
    if (!(await facts.innerText()).includes('此刻在岗 1 人')) throw new Error('Wrong on-duty count');
    await shot('01-office-company-person-links-zh.png');
    await nav(inline('company:starlight'), 'company:starlight');
    await card.locator('[data-wiki-list="access"] [data-record-id]').first().waitFor();
    await shot('02-company-wiki-zh.png');
    await nav(inline('person:P01'), 'person:P01');
    await inline('company:starlight').waitFor();
    await inline('building:16').waitFor();
    await nav(card.locator('[data-wiki-back]'), 'company:starlight');
    await nav(card.locator('[data-wiki-back]'), 'building:16');
    await nav(card.locator('[data-wiki-forward]'), 'company:starlight');
    await page.click('[data-city-detail="false"]');
    await card.locator('[data-wiki-detail]').waitFor();
    if (await card.locator('[data-wiki-link^="person:"]').count() || (await card.innerText()).includes('林晓')) {
      throw new Error('Aggregate view exposed personal records');
    }
    await card.locator('[data-wiki-detail]').click();
    await inline('person:P01').waitFor();
    await open('拾光咖啡', 'building:1');
    await inline('person:P06').filter({ hasText: '赵敏' }).waitFor();
    await inline('sensor:S01').waitFor();
    await shot('03-cafe-s01-links-zh.png');
    await nav(inline('merchant:shiguang_cafe'), 'merchant:shiguang_cafe');
    await nav(inline('person:P06'), 'person:P06');
    await nav(card.locator('[data-wiki-back]'), 'merchant:shiguang_cafe');
    await nav(card.locator('[data-wiki-back]'), 'building:1');
    await nav(inline('sensor:S01'), 'sensor:S01');
    console.log('[verify-browser] City opened S01');
    const ledger = card.locator('[data-wiki-list="visits"]');
    await ledger.locator('summary').click();
    const records = ledger.locator('tbody tr');
    await records.first().waitFor();
    const ids = await records.evaluateAll(rows => rows.map(row => row.dataset.recordId));
    const [recent, total] = await facts.innerText().then(s => s.match(/近1h (\d+) 人次 · 今日累计 (\d+) 人次/)?.slice(1).map(Number) ?? []);
    const entriesLastHour = await records.evaluateAll(rows => rows.filter(r => r.cells[0].textContent >= '07:30:00').length);
    if (!total || ids.length !== total || new Set(ids).size !== total || recent !== entriesLastHour) {
      throw new Error('Footfall mismatch ' + JSON.stringify({ recent, total, entriesLastHour, rows: ids.length }));
    }
    console.log('[verify-browser] Checked individual S01 visits', { recent, total });
    await page.click('[data-theme-toggle]');
    await page.click('header [data-lang-toggle]');
    await card.locator('.card-title').filter({ hasText: 'Footfall Counter S01' }).waitFor();
    await records.first().waitFor();
    assertNoCjk('English counter Wiki', await card.textContent());
    if (await records.count() !== total) throw new Error('Record count changed after locale switch');
    const visitor = ledger.locator('tbody .wiki-inline').filter({ hasNotText: 'Guest ' }).first();
    await visitor.scrollIntoViewIfNeeded();
    await shot('04-s01-sensor-wiki-visits-en.png');
    await nav(visitor, await visitor.getAttribute('data-wiki-link'));
    await inline('sensor:S01').waitFor();
    assertNoCjk('English visitor Wiki', await card.textContent());
    await nav(card.locator('[data-wiki-back]'), 'sensor:S01');
    await page.click('header [data-lang-toggle]');
    await card.locator('.card-title').filter({ hasText: '客流计 S01' }).waitFor();
    if (!await page.evaluate(() => window.__wikiMarker === window.__CITY_DEBUG__)) throw new Error('City reloaded');
    await open('E10', 'sensor:E10');
    await nav(inline('weather:WX01'), 'weather:WX01');
    await open('B1', 'vehicle:B1');
    mon.assertClean('City Wiki links');
    console.log('[verify-browser] City Wiki links, badge events, anonymous mode and locale round trip passed', { recent, total });
  } finally {
    await page.close();
  }
}

async function verifyCityNature(browser, baseUrl, screenshotsDir) {
  const page = await browser.newPage({ viewport: { width: 1680, height: 910 } });
  const mon = attachPageMonitors(page, new URL(baseUrl).origin, { failOnAssetError: true });
  const card = page.locator('[data-city-card]');
  const search = page.locator('[data-wiki-search]');
  const stage = () => page.locator('[data-city-stage]').evaluate(el =>
    el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const expectCard = async key => {
    await page.locator(`[data-active-entity-key="${key}"]:visible .wiki-sparkline`).first().waitFor({ timeout: 12_000 });
    await stage();
  };
  const select = async (query, key) => {
    await search.fill(query);
    await page.locator(`[data-wiki-search-results] [data-wiki-jump="${key}"]`).click({ timeout: 10_000 });
    await expectCard(key);
  };
  const pick = async (type, id) => {
    await page.waitForTimeout(1550);
    await card.locator('[data-card-close]').click();
    await stage();
    const point = await page.evaluate(sel => window.__CITY_DEBUG__.getPickScreenPoint(sel), { type, id });
    if (!point || !await page.evaluate(p => document.elementFromPoint(p.x, p.y)?.matches('[data-city-viewport] canvas'), point)) {
      throw new Error('Projected ' + type + ' is outside the canvas or occluded by UI ' + JSON.stringify(point));
    }
    await page.mouse.move(point.x, point.y);
    await page.mouse.click(point.x, point.y);
    await expectCard(type + ':' + id);
    console.log('[verify-browser] City canvas picked', type, id);
  };
  const screenshot = async filename => {
    await page.mouse.move(4, 4);
    for (let attempt = 1; ; attempt++) {
      try {
        await saveCityScreenshot(page, screenshotsDir, filename, { settleMs: 1300, expectCardVisible: true });
        return;
      } catch (error) {
        if (attempt >= 3 || !String(error).includes('Unable to capture screenshot')) throw error;
      }
    }
  };
  try {
    await page.goto(baseUrl + 'city/?view=city&lang=zh', { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await stage();
    await mon.raceBoot(page.waitForFunction(() => window.__CITY_DEBUG__?.dbReady && window.__CITY_DEBUG__?.ready,
      null, { timeout: 90_000 }));
    await page.evaluate(() => {
      const d = window.__CITY_DEBUG__;
      d.endTour();
      d.setPlaying(false);
      d.setDay(0);
      d.setTimeOfDay(12 * 3600);
      window.__natureMarker = d;
    });
    if (await page.locator('html').getAttribute('data-theme') !== 'light') await page.click('[data-theme-toggle]');
    await select('树', 'tree:1');
    await pick('tree', 1);
    await screenshot('01-tree-wiki-zh-light.png');
    await card.locator('[data-wiki-frontmatter] summary').click();
    await search.fill('tree');
    await page.locator('[data-wiki-search-results] [data-wiki-jump="tree:1"]:visible').waitFor();
    await page.click('header [data-lang-toggle]');
    await card.locator('.wiki-spark-metric', { hasText: 'Canopy cooling' }).waitFor();
    assertNoCjk('City tree EN Wiki', await card.textContent());
    assertNoCjk('City EN search', await page.locator('[data-wiki-search-results]').innerText());
    if (!await page.evaluate(() => window.__natureMarker === window.__CITY_DEBUG__)) throw new Error('City reloaded');
    await card.locator('[data-wiki-frontmatter] summary').click();
    await stage();
    await screenshot('04-tree-wiki-en-inplace.png');
    await page.click('header [data-lang-toggle]');
    await search.fill('');
    await card.locator('.wiki-link-pill[data-wiki-link="park:lakeside"]').click();
    await expectCard('park:lakeside');
    await pick('park', 'lakeside');
    await card.locator('.wiki-link-pill[data-wiki-link="station:2"]').waitFor();
    await card.locator('.wiki-link-pill[data-wiki-link="tree:1"]').waitFor();
    await screenshot('02-park-lake-wiki-zh.png');
    await card.locator('.wiki-link-pill[data-wiki-link="station:2"]').click();
    await expectCard('station:2');
    await page.waitForFunction(() => {
      const target = window.__CITY_DEBUG__.getCameraPose()?.target;
      return target && Math.abs(target[0] - 160) < 1 && Math.abs(target[2] + 180) < 1;
    }, null, { timeout: 12_000 });
    await select('湖', 'lake:lakeside');
    await pick('lake', 'lakeside');
    if (await card.locator('.wiki-sparkline').count() !== 2) throw new Error('Missing lake curves');
    await select('lamp', 'lamp:1');
    await pick('lamp', 1);
    await card.locator('.wiki-spark-val', { hasText: /^\s*0\.0/ }).waitFor();
    await page.click('[data-theme-toggle]');
    await page.evaluate(() => window.__CITY_DEBUG__.setTimeOfDay(20 * 3600));
    await select('tree', 'tree:1');
    await pick('tree', 1);
    await select('park', 'park:lakeside');
    await pick('park', 'lakeside');
    await select('lake', 'lake:lakeside');
    await pick('lake', 'lakeside');
    await select('路灯', 'lamp:1');
    await pick('lamp', 1);
    await card.locator('.wiki-spark-val', { hasText: '100.0' }).waitFor();
    await screenshot('03-streetlight-wiki-dark.png');
    await card.locator('.wiki-link-pill[data-wiki-link="edge:1"]').click();
    await expectCard('edge:1');
    await card.locator('.wiki-link-pill[data-wiki-link="lamp:1"]').waitFor();
    mon.assertClean('City nature');
    console.log('[verify-browser] City nature passed in both themes and locales');
  } finally {
    await page.close();
  }
}

async function verifyCityAgent(browser, baseUrl, screenshotsDir) {
  const page = await browser.newPage({ viewport: { width: 1540, height: 960 } });
  const mon = attachPageMonitors(page, new URL(baseUrl).origin, { failOnAssetError: true });
  const click = selector => page.locator(selector).click({ timeout: 15_000 });
  const agent = '[data-workbench-tab="agent"]';
  const lang = 'header [data-lang-toggle]';
  const stage = () => page.locator('[data-city-stage]').evaluate(el =>
    el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  const shot = async name => {
    if (!screenshotsDir) return;
    await page.mouse.move(4, 4);
    await page.locator('[data-city-stage]').evaluate(el => {
      const top = el.getBoundingClientRect().top + scrollY - (innerHeight - el.offsetHeight) / 2;
      window.scrollTo({ top, behavior: 'instant' });
    });
    try {
      await saveScreenshot(page, screenshotsDir, name, 1300);
    } catch (error) {
      // SwiftShader can drop a frame during a weather transition.
      if (!String(error).includes('Unable to capture screenshot')) throw error;
      await saveScreenshot(page, screenshotsDir, name, 500);
    }
  };
  const panel = page.locator('[data-workbench-panel="agent"]');
  const metrics = () => page.evaluate(() => window.__CITY_DEBUG__.getMetrics());
  const cards = async () => {
    const compact = await panel.locator('[aria-pressed="true"]').count() > 0;
    const state = await page.locator('[data-playbook-btn]').evaluateAll(items => items.map(el => {
      const css = getComputedStyle(el);
      return {
        height: el.offsetHeight, border: parseFloat(css.borderLeftWidth), bg: css.backgroundColor,
        align: css.textAlign, cursor: css.cursor, overflow: el.scrollWidth > el.clientWidth,
        run: el.querySelector('.playbook-run')?.textContent.trim(),
      };
    }));
    if (state.length !== 4 || state.some(c => c.height < (compact ? 36 : 54) || c.height > (compact ? 60 : 120) || !c.border ||
      c.bg === 'rgba(0, 0, 0, 0)' || c.align !== 'left' || c.cursor !== 'pointer' || c.overflow || !c.run)) {
      throw new Error('city playbook cards ' + JSON.stringify(state));
    }
  };
  const visibleButton = async selector => {
    await page.waitForFunction(sel => {
      const el = document.querySelector(sel);
      if (!el || el.disabled) return false;
      const r = el.getBoundingClientRect();
      return r.top > 0 && r.bottom < innerHeight &&
        el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }, selector, { timeout: 15_000 });
  };
  const audit = () => page.evaluate(async () => {
    const debug = window.__CITY_DEBUG__;
    const { records, verification } = await debug.getAuditChain();
    return { revision: debug.getStateRevision(), count: verification.length, valid: verification.valid,
      status: records[0]?.status, hash: records[0]?.entryHash };
  });
  try {
    await page.goto(baseUrl + 'city/?view=city&lang=zh', { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await stage();
    await mon.raceBoot(page.waitForFunction(() => window.__CITY_DEBUG__?.dbReady && window.__CITY_DEBUG__?.ready,
      null, { timeout: 60_000 }));
    await page.evaluate(() => {
      window.__CITY_DEBUG__.endTour();
      window.__agentMarker = window.__CITY_DEBUG__;
      window.__agentStages = [];
      const card = document.querySelector('[data-proposal-card]');
      new MutationObserver(() => {
        const stage = card.querySelector('[data-stage]')?.dataset.stage;
        if (stage) window.__agentStages.push(stage);
      }).observe(card, { childList: true });
    });
    if (await page.locator('html').getAttribute('data-theme') !== 'light') await click('[data-theme-toggle]');
    await click(agent);
    await cards();
    if (await panel.locator('details[open]').count() || /PGlite|PROV-O|API Key/.test(await panel.innerText()) ||
      await panel.locator('.agent-guide').innerText() !== '预置场景' ||
      !(await panel.innerText()).includes('施工申请封闭医院唯一急救通道，触发 SHACL 拦截')) {
      throw new Error('City first visit should show only plain-language scenarios');
    }
    await shot('01-agent-clean-initial-zh.png');
    await click('[data-playbook-btn="emergency_bypass"]');
    await page.locator('.is-working .agent-stages').waitFor();
    await click('[data-playbook-btn="hospital_signal_opt"]');
    await page.locator('[data-action="signal_optimized"] .pin-action.is-danger').waitFor();
    await click('[data-proposal-dismiss]');
    await page.locator('[data-proposal-card]').waitFor({ state: 'hidden' });
    const books = ['hospital_signal_opt', 'emergency_bypass', 'stormwater_pump', 'guardrail_block_hospital'];
    const actions = ['signal_optimized', 'green_wave', 'pump_active', 'guardrail_blocked'];
    for (const [index, id] of books.entries()) {
      const before = await audit();
      const rejected = index === 3;
      await page.evaluate(() => { window.__agentStages = []; });
      await click(`[data-playbook-btn="${id}"]`);
      await visibleButton('[data-proposal-approve]');
      await page.locator(`[data-city-viewport][data-action="${actions[index]}"] .pin-action`).first().waitFor();
      const stages = await page.evaluate(() => window.__agentStages.join(''));
      if (stages !== '1234' || await panel.locator('.agent-stages li.complete').count() !== 4) {
        throw new Error('Unexpected stages for ' + id + ' ' + stages);
      }
      const kpis = await panel.locator('.agent-impact > div').allInnerTexts();
      if (kpis.length !== 2 || !kpis[0].includes(['↓57%', '↓49%', '↓68%', '危险'][index])) {
        throw new Error('Unexpected comparison ' + JSON.stringify(kpis));
      }
      if (await panel.locator('[data-action-evidence]').evaluate(el => el.open)) throw new Error('Evidence opened early');
      if (index === 2) {
        const m = await metrics();
        if (!m.rainVisible || m.poolScale !== 1) throw new Error('Missing rain or flood pool');
      }
      if (rejected) {
        await click('[data-theme-toggle]');
        await click(lang);
        await stage();
        await click('[data-action-evidence] summary');
        await panel.locator('[data-action-evidence] p').filter({ hasText: 'HospitalLifelineAccessShape' }).waitFor();
        assertNoCjk('City EN evidence', await panel.innerText());
        await click('[data-action-evidence] summary');
        await click(agent);
        await shot('06-scenario4-shacl-block-en.png');
      }
      if (!rejected) {
        if (index === 0) await shot('02-scenario1-before-after-kpi.png');
        await click(lang);
        await cards();
        assertNoCjk('City EN proposal', await panel.innerText());
        assertNoCjk('City EN callouts', (await page.locator('.pin-action').allTextContents()).join(' '));
        await click(lang);
      }
      await click('[data-proposal-approve]');
      await visibleButton('[data-result-audit]');
      const after = await audit();
      if (!after.valid || after.count !== before.count + 1 || after.revision !== before.revision + Number(!rejected)
        || after.status !== (rejected ? 'rejected' : 'committed')) {
        throw new Error('city audit mismatch ' + JSON.stringify({ id, before, after }));
      }
      if (index === 0) {
        await shot('03-scenario1-committed-undo.png');
        await click('[data-result-wiki]');
        await page.locator('[data-city-card][data-active-entity-key="node:7"]:visible').waitFor();
        await click('[data-card-close]');
      }
      if (index === 1) {
        await page.locator('.pin-action.is-success').filter({ hasText: 'AMB-01' }).waitFor();
        const start = (await metrics()).ambulancePosition;
        await page.waitForFunction(pos => {
          const end = window.__CITY_DEBUG__.getMetrics().ambulancePosition;
          return end && Math.hypot(end[0] - pos[0], end[2] - pos[2]) > 8;
        }, start, { timeout: 8000 });
        await shot('04-scenario2-ambulance-greenwave.png');
      }
      if (index === 2) {
        await page.waitForFunction(() => window.__CITY_DEBUG__.getMetrics().poolScale < 0.94);
        await shot('05-scenario3-storm-pump-drain.png');
        await page.waitForFunction(() => window.__CITY_DEBUG__.getMetrics().poolScale < 0.4);
      }
      if (rejected) {
        await page.locator('.pin-action.is-success').filter({ hasText: 'ER route open' }).waitFor();
        if (await panel.locator('[data-result-undo]').count()) throw new Error('Cannot undo a rejected operation');
      }
      if (!(await panel.locator('[data-action-evidence]').textContent()).includes(after.hash)) throw new Error('Missing audit hash');
      await click('[data-result-audit]');
      await page.locator('.audit-item.is-linked:visible').filter({ hasText: after.hash }).waitFor({ timeout: 5000 });
      await click(agent);
      if (!rejected) {
        await click('[data-result-undo]');
        await panel.locator('.is-undone').waitFor();
        const undo = await audit();
        if (!undo.valid || undo.count !== after.count + 1 || undo.revision !== after.revision + 1 || undo.status !== 'rolled_back') {
          throw new Error('Unexpected undo ' + JSON.stringify(undo));
        }
        if (index === 0) await page.locator('.pin-action.is-danger').filter({ hasText: '5.4' }).waitFor();
        if (index === 1 && (await metrics()).ambulancePosition) throw new Error('Ambulance still moving after undo');
        if (index === 2 && (await metrics()).poolScale !== 1) throw new Error('Flood pool did not reset');
      }
      console.log('[verify-browser] city agent', id, after.status, after.count);
    }
    await cards();
    assertNoCjk('city EN receipt', await page.locator('[data-workbench-panel="agent"]').innerText());
    if (!await page.evaluate(() => window.__agentMarker === window.__CITY_DEBUG__ && document.documentElement.dataset.theme === 'dark')) {
      throw new Error('city lost in-place agent state');
    }
    await click('[data-proposal-dismiss]');
    await page.locator('[data-proposal-card]').waitFor({ state: 'hidden' });
    await click('[data-workbench-panel="agent"] [data-copilot-launch]');
    await page.locator('[data-copilot]:visible [data-byok-baseurl]').waitFor();
    await click('[data-chat-close]');
    await click('[data-playbook-btn="stormwater_pump"]');
    await click('[data-result-evolve]');
    await click('[data-evolve-v11]');
    await page.locator('[data-switch-v10]:visible').waitFor();
    await click(agent);
    await click('[data-playbook-btn="stormwater_pump"]');
    await page.locator('.agent-stages').filter({ hasText: 'FS-01' }).waitFor();
    await click('[data-proposal-approve]');
    await click('[data-result-audit]');
    await click(agent);
    await click('[data-tool-drawer] summary');
    const tools = await page.locator('[data-direct-tool]').evaluateAll(items => items.map(el => el.dataset.directTool));
    if (tools.length !== 9) throw new Error('city v1.1 registry incomplete');
    for (const tool of tools) {
      await click(`[data-direct-tool="${tool}"]`);
      await page.locator('.trace-badge').filter({ hasText: tool }).first().waitFor({ state: 'attached' });
      if (await page.locator('[data-action-evidence]').count()) await click('[data-action-evidence] summary');
      await page.locator('.trace-badge:visible').filter({ hasText: tool }).waitFor({ timeout: 10_000 });
      if (await page.locator('[data-proposal-card]').isVisible()) await click('[data-proposal-dismiss]');
    }
    await click('[data-workbench-tab="evolution"]');
    await click('[data-switch-v10]');
    await page.locator('[data-evolve-v11]:visible').waitFor();
    if (!await page.evaluate(() => window.__CITY_DEBUG__.getVersion() === 'v1.0')) throw new Error('city switch back');
    await click(agent);
    await page.setViewportSize({ width: 390, height: 844 });
    await cards();
    await click('[data-playbook-btn="guardrail_block_hospital"]');
    await visibleButton('[data-proposal-approve]');
    await click('[data-proposal-dismiss]');
    mon.assertClean('city agent');
    console.log('[verify-browser] city agent passed desktop, mobile, v1.1 tools and v1.0 switch back');
  } finally {
    await page.close();
  }
}

async function verifyCityShowcase(browser, baseUrl, screenshotsDir) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true });
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  const mon = attachPageMonitors(page, new URL(baseUrl).origin, { failOnAssetError: true });
  const url = baseUrl + 'city/';
  const click = (selector) => page.locator(selector).first().click();
  const wait = (selector) => page.locator(selector).first().waitFor();
  const check = (ok, what) => {
    if (!ok) throw Error('City showcase: ' + what);
  };
  const checkCopy = async (lang) => {
    const text = await page.locator('#concept-design').innerText();
    check(
      !/从传统\s*VKG|语义投影|研究抽象|谓词|回滚事务内预检|ΔS|t=\d+|(?:node|edge|building):\d+|prov:Activity|audit\.prov_operations|ABox|TBox|ActionType|ObjectType|LinkType|\w+Shape|V⁺|𝒯/.test(
        text,
      ),
      'technical copy leaked',
    );
    check((await page.locator('[data-spec=plain][aria-pressed=true]').count()) === 1, 'plain spec default');
    check((await page.locator('.spec dt').count()) === 5, 'five action fields');
    check(
      (await page.locator('#concept-design details[open], .spec pre').count()) === 0,
      'technical defaults',
    );
    if (lang === 'en') assertNoCjk('City English concept', text);
    return text;
  };
  const shot = async (name) => {
    if (!screenshotsDir) return;
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await saveScreenshot(page, screenshotsDir, name + '.png');
  };
  const fit = async () =>
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page overflow');
  const go = async (id) => {
    await page.locator('#' + id).evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await page.waitForTimeout(350);
    await fit();
  };
  const frames = () => page.evaluate(() => window.__CITY_DEBUG__.getFrameCount());
  const resume = async () =>
    page.waitForFunction((n) => window.__CITY_DEBUG__.getFrameCount() > n, await frames());
  const audit = () => page.evaluate(async () => (await window.__CITY_DEBUG__.getAuditChain()).records.length);
  const freeze = async () => {
    await page.waitForTimeout(450);
    const read = () =>
      page.evaluate(() => {
        const api = window.__CITY_DEBUG__;
        return JSON.stringify([
          api.getFrameCount(),
          api.getActiveState().t,
          api.getCameraPose(),
          api.getSoloLayer(),
        ]);
      });
    const prev = await read();
    await page.waitForTimeout(750);
    check((await read()) === prev, 'frames, clock or camera changed while hidden');
  };
  const checkRoute = async (view) => {
    await page.waitForFunction((v) => window.__CITY_DEBUG__?.getActiveState().view === v, view);
    await page.evaluate(() => document.fonts.ready);
    const offset = await page.evaluate(
      () =>
        document.querySelector('#live-runtime').getBoundingClientRect().top -
        document.querySelector('.city-topbar').getBoundingClientRect().bottom,
    );
    check(Math.abs(offset) <= 2, view + ' route offset ' + offset);
    await fit();
  };
  const camera = () =>
    page.evaluate(() => {
      const { position, target } = window.__CITY_DEBUG__.getCameraPose();
      return Math.hypot(...position.map((x, i) => x - target[i]));
    });
  const canvasPoint = () =>
    page.evaluate(() => {
      const canvas = document.querySelector('[data-city-viewport] canvas');
      const r = canvas.getBoundingClientRect();
      for (const y of [0.58, 0.7, 0.45, 0.35])
        for (const x of [0.5, 0.4, 0.6]) {
          const point = { x: r.left + r.width * x, y: r.top + r.height * y };
          if (document.elementFromPoint(point.x, point.y) === canvas) return point;
        }
      throw Error('No uncovered canvas point');
    });
  const wheel = async (mode) => {
    const { x, y } = await canvasPoint();
    await page.mouse.move(x, y);
    const start = await page.evaluate(() => scrollY);
    const before = await camera();
    if (mode === 'Alt') await page.keyboard.down('Alt');
    await page.mouse.wheel(0, mode === 'scroll' ? -260 : -80);
    if (mode === 'Alt') await page.keyboard.up('Alt');
    if (mode === 'scroll') {
      await page.waitForFunction((y) => scrollY < y, start);
      check(Math.abs((await camera()) - before) < 0.1, 'plain wheel zoomed');
    } else {
      await page.waitForFunction((b) => {
        const { position, target } = window.__CITY_DEBUG__.getCameraPose();
        return Math.abs(Math.hypot(...position.map((x, i) => x - target[i])) - b) > 1;
      }, before);
      check((await page.evaluate(() => scrollY)) === start, mode + ' wheel scrolled');
    }
  };
  const bounds = async (selector) => {
    const ok = await page.locator(selector).evaluate((card) => {
      const box = card.getBoundingClientRect(),
        stage = card.closest('.city-stage, [data-guide-layer]').getBoundingClientRect();
      return (
        box.left >= stage.left &&
        box.right <= stage.right &&
        box.top >= stage.top &&
        box.bottom <= stage.bottom
      );
    });
    check(ok, selector + ' escaped stage');
  };
  const drag = async (selector, handle) => {
    const r = await page
      .locator(selector + ' ' + handle)
      .first()
      .boundingBox();
    check(r, selector + ' drag grip');
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(2, 2, { steps: 3 });
    await page.mouse.up();
    await page.locator(selector + '.is-dragged').waitFor({ timeout: 5000 });
    await bounds(selector);
  };
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await wait('#concept-overview h1');
    await page.waitForTimeout(2700);
    check(
      await page.evaluate(
        () =>
          scrollY === 0 &&
          document.documentElement.dataset.theme === 'light' &&
          !window.__CITY_DEBUG__.dbReady &&
          !document.querySelector('canvas'),
      ),
      'lazy landing',
    );
    await fit();
    check((await checkCopy('zh')).includes('基于虚拟知识图谱（VKG）的城市动态本体操作层'), 'Chinese headline');
    await shot('01-hero-vkg-dynamic-1440-zh');
    await page.setViewportSize({ width: 1280, height: 800 });
    await go('concept-semantics');
    await shot('02-city-model-layers-1280-zh');
    await page.setViewportSize({ width: 1440, height: 900 });
    await go('concept-kinetics');
    await wait('[data-outcome=pass]');
    check((await checkCopy('zh')).includes('周一 18:15 · 调整信号配时 · 梧桐路 × 人民路'), 'readable log');
    await shot('03-action-plain-spec-and-sandbox-1440-zh');
    await click('[data-role=Viewer]');
    await wait('[data-outcome=viewer]');
    check((await checkCopy('zh')).includes('普通访客只能查看'), 'authorization reason');
    await click('[data-role=Ops]');
    await click('[data-green="5"]');
    await wait('[data-outcome=block]');
    check((await checkCopy('zh')).includes('5 秒低于下限 15 秒'), 'green minimum');
    await click('[data-result] summary');
    check(
      (await page.locator('[data-result] details').innerText()).includes('SignalTimingSafetyShape · node:7'),
      'signal constraint',
    );
    for (const id of ['emergency_bypass', 'stormwater_pump']) {
      await click('[data-book=' + id + ']');
      await wait('[data-outcome=pass]');
      await checkCopy('zh');
    }
    await click('[data-book=guardrail_block_hospital]');
    await wait('[data-outcome=block]');
    check((await checkCopy('zh')).includes('唯一的急救通道'), 'hospital reason');
    await click('[data-result] summary');
    check(
      (await page.locator('[data-result]').innerText()).includes('HospitalLifelineAccessShape · building:10'),
      'hospital constraint',
    );
    await click('[data-spec=technical]');
    const technical = await page.locator('.spec').innerText();
    check(technical.includes('act:ActionType') && technical.includes('Parameters:'), 'YAML and RDF');
    await click('[data-spec=plain]');
    await click('[data-book=hospital_signal_opt]');
    await click('[data-green="37"]');
    await wait('[data-outcome=pass]');
    await go('concept-three-graphs');
    check(
      (await audit()) === 0 && (await page.locator('canvas').count()) === 0,
      'preview wrote audit or created scene',
    );
    check((await checkCopy('zh')).includes('已记录 0 次操作'), 'preview count');
    await shot('04-ai-agents-and-cta-1440-zh');
    await click('.academic summary');
    const note = await page.locator('.academic').innerText();
    check(
      ['V⁺', 'ABox', 'TBox', 'M2 / M1 / M0', '𝒯'].every((x) => note.includes(x)),
      'academic reference',
    );
    await click('.academic summary');
    await go('concept-kinetics');
    await click('[data-theme-toggle]');
    await click('.city-topbar [data-lang-toggle]');
    await wait('[data-outcome=pass]');
    check((await checkCopy('en')).includes('Mon 18:15'), 'English log');
    await shot('05-concept-dark-en-1440');
    await page.setViewportSize({ width: 390, height: 844 });
    await go('concept-overview');
    for (const lang of ['en', 'zh']) {
      if (lang === 'zh') await click('.city-topbar [data-lang-toggle]');
      await checkCopy(lang);
      check(
        await page.locator('.concept-nav').evaluate((n) => n.scrollWidth <= n.clientWidth),
        'compact navigation',
      );
      await fit();
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    console.log('[verify-browser] City concept and previews passed');
    await page.goto(url + '?view=builder&lang=zh#concept-overview');
    await wait('#concept-design');
    check(
      await page.evaluate(() => scrollY === 0 && document.documentElement.dataset.theme === 'dark'),
      'hash priority or theme memory',
    );
    await click('[data-theme-toggle]');
    await page.goto(url + '?view=builder');
    await checkRoute('builder');
    await wait('.ob-detail[data-entity="building:10"]');
    check((await page.locator('canvas').count()) === 0, '3D in Builder');
    await page.goto(url + '?view=layers');
    await checkRoute('layers');
    // Let the cold route finish its scene and database fetches before navigating away.
    await page.waitForFunction(
      () => window.__CITY_DEBUG__.dbReady && window.__CITY_DEBUG__.getFrameCount() > 0,
    );
    await page.goto(url + '?view=city#live-runtime');
    await checkRoute('city');
    await page.waitForFunction(
      () => window.__CITY_DEBUG__.dbReady && window.__CITY_DEBUG__.getFrameCount() > 4,
    );
    await page.evaluate(() => {
      window.__demoApi = window.__CITY_DEBUG__;
    });
    await click('.city-topbar [data-lang-toggle]');
    check(
      await page.evaluate(
        () =>
          location.hash === '#live-runtime' &&
          location.search.includes('view=city') &&
          location.search.includes('lang=en') &&
          window.__CITY_DEBUG__ === window.__demoApi,
      ),
      'locale URL or reload',
    );
    await click('.city-topbar [data-lang-toggle]');
    await go('live-runtime');
    check(!(await page.locator('[data-tour]').isVisible()), 'guide opened without a request');
    await click('.city-topbar [data-guide-start]');
    await wait('[data-tour]:visible');
    await drag('[data-tour]', '.tour-drag-grip');
    check((await page.locator('[data-tour-bar] i').count()) === 8, 'guide segment count');
    const checkDiagnosis = async (incident, score, top) => {
      const section = page.locator('#concept-rca');
      await section.locator('[data-incident="' + incident + '"][aria-pressed="true"]').waitFor();
      await section.locator('[data-score="' + score + '"]').waitFor();
      await page.waitForFunction(([confidence, candidate]) => {
        const text = document.querySelector('[data-guide-status]').textContent;
        return text.includes(confidence + '%') && text.includes(candidate + '%');
      }, [score, top]);
      const sensor = incident === 'sensor_anomaly';
      const status = await page.locator('[data-guide-status]').innerText();
      check(status.includes(sensor ? 'E05' : '急救通道延误'), 'guide incident');
      check((await section.locator('svg rect').count()) === (sensor ? 4 : 5), 'guide graph');
      check((await section.locator('.rca-ranking li b').first().innerText()) === top + '%', 'guide rank');
      const dashed = await section.locator('svg [data-tone=missing] path').evaluateAll(
        paths => paths.some(path => getComputedStyle(path).strokeDasharray !== 'none'),
      );
      check(dashed === (score === 78) && dashed === status.includes('缺少企业与门禁'), 'guide source coverage');
    };
    for (let step = 1; step <= 8; step++) {
      if (step > 1) await page.keyboard.press('ArrowRight');
      await page.waitForFunction((n) => document.querySelector('[data-tour-step]').textContent === '0' + n + ' / 08', step);
      await page.waitForFunction(() => {
        const rings = [...document.querySelectorAll('[data-spotlight]')];
        return rings.length && rings.every(ring => {
          const target = document.querySelector(ring.dataset.spotlight)?.getBoundingClientRect();
          const box = ring.getBoundingClientRect();
          return target?.width && ['x', 'y', 'width', 'height'].every(k => Math.abs(target[k] - box[k]) <= 2);
        });
      });
      if (step === 2) {
        await wait('[data-spotlight="[data-concept-rca]"]');
        await checkDiagnosis('er_congestion', 100, 94);
        await click('[data-demo=drift]');
        await checkDiagnosis('sensor_anomaly', 100, 94);
        await click('[data-demo=access]');
        await checkDiagnosis('er_congestion', 78, 74);
        await click('[data-demo=access]');
        await checkDiagnosis('er_congestion', 100, 94);
      }
      await bounds('[data-tour]');
      check(
        await page.locator('.brief-scroll').evaluate((body) => body.scrollHeight <= body.clientHeight + 1),
        'guide step ' + step + ' clipped after moving the window',
      );
      await fit();
    }
    await page.keyboard.press('Escape');
    check(!(await page.locator('[data-spotlight]').count()), 'guide left a spotlight behind');
    await go('live-runtime');
    await page.evaluate(() => window.__CITY_DEBUG__.setPlaying(true));
    await go('concept-overview');
    await freeze();
    await go('live-runtime');
    await resume();
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await freeze();
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await resume();
    console.log('[verify-browser] City routes and visibility passed');
    for (const [width, height] of [
      [1440, 900],
      [1280, 800],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await go('live-runtime');
      await wheel('scroll');
      await go('live-runtime');
      await wheel('Alt');
      if (width === 390) {
        check(
          (await page
            .locator('[data-city-viewport] canvas')
            .evaluate((c) => getComputedStyle(c).touchAction)) === 'pan-y',
          'touch-action',
        );
        const cdp = await context.newCDPSession(page);
        const { x, y } = await canvasPoint();
        const start = await page.evaluate(() => scrollY);
        for (const [type, dy] of [
          ['touchStart', 0],
          ['touchMove', -42],
          ['touchMove', -102],
          ['touchEnd', 0],
        ])
          await cdp.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }],
          });
        await page.waitForFunction((y) => scrollY > y, start);
        await cdp.detach();
      }
      console.log('[verify-browser] canvas wheel/touch passed', width);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await go('live-runtime');
    await click('.city-topbar [data-copilot-launch]');
    await drag('[data-copilot]', '.cp-title');
    await page.setViewportSize({ width: 1280, height: 800 });
    await go('live-runtime');
    await bounds('[data-copilot]');
    console.log('[verify-browser] Copilot drag and resize passed');
    await click('[data-chat-close]');
    await click('[data-city-fullscreen]');
    await wait('.city-stage.is-fullscreen');
    await page.waitForTimeout(800);
    await wheel('fullscreen');
    await click('[data-city-fullscreen]');
    await wait('.city-stage:not(.is-fullscreen)');
    console.log('[verify-browser] fullscreen zoom passed');
    await go('live-runtime');
    await page.evaluate(() => window.__CITY_DEBUG__.openWiki('building:10'));
    await wait('[data-city-card]:visible');
    await drag('[data-city-card]', '.card-drag-grip');
    console.log('[verify-browser] Wiki drag passed');
    await click('[data-card-close]');
    await click('[data-workbench-tab=rca]');
    await click('.rca [data-rca-playbook=hospital_signal_opt]');
    await click('[data-proposal-approve]');
    await wait('[data-result-undo]');
    check((await audit()) === 1, 'audit after commit');
    console.log('[verify-browser] RCA and commit passed');
    await go('concept-three-graphs');
    await page.waitForFunction(() =>
      document.querySelector('[data-count=E]').textContent.includes('已记录 1 次操作'),
    );
    await go('live-runtime');
    await page.evaluate(() => window.__CITY_DEBUG__.evolveToV11());
    await click('[data-city-view=layers]');
    for (const n of [1, 2, 3, 4]) {
      await click('[data-solo-layer="' + n + '"]');
      await wait(['', '[data-adapter]', '.sl-sql', '.sl-body .ob-map svg', '.sl-actions'][n]);
      const frame = await frames();
      await page.waitForTimeout(400);
      check(frame === (await frames()), 'L' + n + ' not paused');
      if (n === 3) {
        await click('[data-scope=all]');
        await wait('[data-node="class:FloodSensor"]');
      }
    }
    await click('[data-city-view=builder]');
    await click('[data-step="5"]');
    await wait('.ob-detail[data-entity="flood_sensor:FS-01"]');
    await freeze();
    await click('[data-city-view=city]');
    await resume();
    mon.assertClean('city showcase');
    console.log(
      '[verify-browser] City drag, fullscreen, RCA, audit refresh, v1.1, layers and Builder passed',
    );
  } finally {
    await context.close();
  }
}

async function verifyCityDemo(browser, baseUrl, screenshotsDir) {
  const expectedOrigin = new URL(baseUrl).origin;
  const demoUrl = `${baseUrl}city/?view=city`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const mon = attachPageMonitors(page, expectedOrigin, { failOnAssetError: true });
  let navStartMs = 0;

  const collectTransferBytes = async () => {
    const resTimingBytes = await page.evaluate(() => {
      let total = 0;
      for (const entry of performance.getEntriesByType('resource')) {
        total += entry.transferSize || entry.encodedBodySize || 0;
      }
      return total;
    });
    const trackedBytes = [...mon.seenResBytes.values()].reduce((acc, b) => acc + b, 0);
    return Math.max(resTimingBytes, trackedBytes);
  };

  try {
    // 1) Default Simplified Chinese entry & staged first-frame vs query-ready metrics
    navStartMs = Date.now();
    const res = await page.goto(demoUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    if (!res || res.status() !== 200) {
      throw new Error(`city returned HTTP ${res?.status() ?? 'none'}`);
    }
    const firstFrameHandle = await mon.raceBoot(
      page.waitForFunction(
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
      ),
    );
    const firstFrameMs = Date.now() - navStartMs;
    const firstFrameBytes = (await firstFrameHandle.jsonValue()).bytes;

    await mon.raceBoot(page.waitForFunction(() => window.__CITY_DEBUG__?.dbReady === true, null, { timeout: 60_000 }));
    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
    const queryReadyMs = Date.now() - navStartMs;
    const queryReadyBytes = await collectTransferBytes();

    // 1b) The manual page guide opens on request and stays within the viewport below the header.
    await page.evaluate(() => {
      document.querySelector('[data-city-stage]')?.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    await page.waitForTimeout(150);
    if (await page.locator('[data-tour]').isVisible()) throw Error('city: guide opened on load');
    await page.locator('[data-city-tour]').click();
    await page.locator('[data-tour]:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 });
    const cityTourInit = await page.evaluate(() => ({
      mode: document.querySelector('[data-tour]')?.getAttribute('data-mode') || '',
      minimized: document.querySelector('[data-tour]')?.getAttribute('data-minimized') || '',
      step: document.querySelector('[data-tour-step]')?.textContent?.trim() || '',
    }));
    if (cityTourInit.mode !== 'manual' || cityTourInit.minimized !== 'false' || cityTourInit.step !== '01 / 08') {
      throw new Error(`city: tour card did not initialize in manual expanded mode: ${JSON.stringify(cityTourInit)}`);
    }
    const tourStageBox = await page.locator('[data-guide-layer]').boundingBox();
    const tourBefore = await page.locator('[data-tour]').boundingBox();
    const tourHandle = await page.locator('[data-tour] .tour-head').boundingBox();
    if (!tourStageBox || !tourBefore || !tourHandle) {
      throw new Error('city: missing bounding boxes for tour card drag check');
    }
    const tStartX = tourHandle.x + 36;
    const tStartY = tourHandle.y + tourHandle.height / 2;
    await page.mouse.move(tStartX, tStartY);
    await page.mouse.down();
    await page.mouse.move(tStartX + 160, tStartY - 120, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    const tourAfter = await page.locator('[data-tour]').boundingBox();
    if (
      !tourAfter ||
      Math.hypot(tourAfter.x - tourBefore.x, tourAfter.y - tourBefore.y) < 30 ||
      tourAfter.x < tourStageBox.x + 7 ||
      tourAfter.y < tourStageBox.y + 7 ||
      tourAfter.x + tourAfter.width > tourStageBox.x + tourStageBox.width - 7 ||
      tourAfter.y + tourAfter.height > tourStageBox.y + tourStageBox.height - 7
    ) {
      throw new Error(
        `city: dragged tour card invalid bounds: before=${JSON.stringify(tourBefore)} after=${JSON.stringify(tourAfter)} stage=${JSON.stringify(tourStageBox)}`,
      );
    }
    // Minimize -> compact pill -> Expand
    await page.locator('[data-tour] .tour-expanded [data-tour-minimize-toggle]').click();
    await page.locator('[data-tour-mini-bar]:not([hidden])').waitFor({ state: 'visible', timeout: 5_000 });
    const tourMiniBox = await page.locator('[data-tour]').boundingBox();
    if (!tourMiniBox || tourMiniBox.height > 64) {
      throw new Error(`city: minimized tour pill too tall: ${JSON.stringify(tourMiniBox)}`);
    }
    await page.locator('[data-tour] [data-tour-mini-bar] [data-tour-minimize-toggle]').click();
    await page.locator('[data-tour] .tour-expanded:not([hidden])').waitFor({ state: 'visible', timeout: 5_000 });
    const tourReExpanded = await page.locator('[data-tour]').boundingBox();
    if (
      !tourReExpanded ||
      tourReExpanded.y + tourReExpanded.height > tourStageBox.y + tourStageBox.height - 7 ||
      tourReExpanded.y < tourStageBox.y + 7
    ) {
      throw new Error(`city: expanded tour card escaped bounds: ${JSON.stringify(tourReExpanded)}`);
    }
    await page.evaluate(() => {
      window.__CITY_DEBUG__.endTour();
      document.querySelector('#live-runtime').scrollIntoView({behavior:'instant'});
    });

    if (mon.glbUrls.size < 25) {
      throw new Error(`city: expected >= 25 HTTP 200 .glb assets, got ${mon.glbUrls.size}`);
    }

    const zhCheck = await page.evaluate(() => {
      const body = document.body.innerText;
      return {
        lang: document.documentElement.lang,
        hasTitle: body.includes('VKG × 城市数据融合'),
        hasSource: body.includes('城市基础数据'),
        hasFooterCredit: body.includes('三维模型资产'),
        backHref: document.querySelector('[data-portal-back]')?.getAttribute('href') || '',
        backText: document.querySelector('[data-portal-back]')?.textContent?.trim() || '',
        dbPill: document.querySelector('[data-city-db-status]')?.textContent?.trim() || '',
      };
    });
    if (
      zhCheck.lang !== 'zh-CN' ||
      !zhCheck.hasTitle ||
      !zhCheck.hasSource ||
      !zhCheck.hasFooterCredit ||
      zhCheck.backHref !== '../?lang=zh' ||
      !zhCheck.backText.includes('全部演示') ||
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

    // 2) Verify Collapsible Technical Evidence Drawer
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

    await page.evaluate(() => {
      window.__CITY_DEBUG__.setTimeOfDay(8 * 3600 + 1800);
    });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-city-card] .wiki-spark-axis')?.textContent?.includes('08:30'),
      null,
      { timeout: 10_000 },
    );

    await page.locator('.card-rows [data-wiki-link="edge:14"]').first().click();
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

    // 3b) Floating Entity Wiki Card: drag-to-move, strict stage/timeline clamping, collapse -> drag -> expand re-clamp
    await page.evaluate(() => {
      document.querySelector('[data-city-stage]')?.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
    await page.waitForTimeout(150);
    const stageRect = await page.locator('[data-city-stage]').boundingBox();
    const timelineRect = await page.locator('.timeline').boundingBox();
    const cardBefore = await page.locator('[data-city-card]').boundingBox();
    const cardGrip = await page.locator('[data-city-card] .card-drag-grip').first().boundingBox();
    if (!stageRect || !timelineRect || !cardBefore || !cardGrip) {
      throw new Error('city: missing bounding boxes for floating detail card drag check');
    }
    const cStartX = cardGrip.x + cardGrip.width / 2;
    const cStartY = cardGrip.y + cardGrip.height / 2;
    await page.mouse.move(cStartX, cStartY);
    await page.mouse.down();
    await page.mouse.move(cStartX + 160, cStartY - 120, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    const cardAfterDrag = await page.locator('[data-city-card]').boundingBox();
    if (
      !cardAfterDrag ||
      Math.hypot(cardAfterDrag.x - cardBefore.x, cardAfterDrag.y - cardBefore.y) < 30 ||
      cardAfterDrag.x < stageRect.x + 7 ||
      cardAfterDrag.y < stageRect.y + 7 ||
      cardAfterDrag.x + cardAfterDrag.width > stageRect.x + stageRect.width - 7 ||
      cardAfterDrag.y + cardAfterDrag.height > timelineRect.y - 7
    ) {
      throw new Error(
        `city: dragged detail card invalid bounds: before=${JSON.stringify(cardBefore)} after=${JSON.stringify(cardAfterDrag)} stage=${JSON.stringify(stageRect)} timeline=${JSON.stringify(timelineRect)}`,
      );
    }

    // Collapse -> drag down to bottom near timeline -> expand -> assert zero clipping / zero timeline overlap
    await page.locator('[data-city-card] [data-card-collapse]').click();
    await page.locator('[data-city-card].is-collapsed').waitFor({ state: 'visible', timeout: 5_000 });
    const collapsedGrip = await page.locator('[data-city-card] .card-drag-grip').first().boundingBox();
    if (!collapsedGrip) throw new Error('city: missing grip on collapsed detail card');
    await page.mouse.move(collapsedGrip.x + collapsedGrip.width / 2, collapsedGrip.y + collapsedGrip.height / 2);
    await page.mouse.down();
    await page.mouse.move(collapsedGrip.x + 80, Math.min(890, timelineRect.y + 60), { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    const collapsedBottom = await page.locator('[data-city-card]').boundingBox();
    if (!collapsedBottom || collapsedBottom.y + collapsedBottom.height > timelineRect.y - 7) {
      throw new Error(`city: collapsed card overlapped timeline: ${JSON.stringify(collapsedBottom)} vs timeline=${JSON.stringify(timelineRect)}`);
    }
    await page.locator('[data-city-card] [data-card-collapse]').click();
    await page.waitForFunction(
      () => !document.querySelector('[data-city-card]')?.classList.contains('is-collapsed'),
      null,
      { timeout: 5_000 },
    );
    await page.waitForTimeout(120);
    const expandedReclamped = await page.locator('[data-city-card]').boundingBox();
    if (
      !expandedReclamped ||
      expandedReclamped.x < stageRect.x + 7 ||
      expandedReclamped.y < stageRect.y + 7 ||
      expandedReclamped.x + expandedReclamped.width > stageRect.x + stageRect.width - 7 ||
      expandedReclamped.y + expandedReclamped.height > timelineRect.y - 7
    ) {
      throw new Error(
        `city: expanded card clipped or overlapped timeline after re-clamp: card=${JSON.stringify(expandedReclamped)} stage=${JSON.stringify(stageRect)} timeline=${JSON.stringify(timelineRect)}`,
      );
    }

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

    await page.locator('[data-workbench-tab="queries"]').click();
    if (await page.locator('[data-card-close]').isVisible().catch(() => false)) {
      await page.locator('[data-card-close]').click();
    }

    // 6) Switch to 4-layer VKG stack view and back
    await page.locator('[data-city-view="layers"]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-city-viewport]')?.getAttribute('data-view') === 'layers',
      null,
      { timeout: 10_000 },
    );
    await page.locator('[data-city-view="city"]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-city-viewport]')?.getAttribute('data-view') === 'city',
      null,
      { timeout: 10_000 },
    );

    // 7) Toggle data source, test all 3 query groups, then pick 3D building via canvas click
    const trafficSwitch = page.locator('label.source:has(input[data-source="traffic"])');
    await trafficSwitch.click();
    await page.waitForFunction(
      () => (document.querySelector('[data-city-source-count]')?.textContent || '').includes('8 / 9'),
      null,
      { timeout: 10_000 },
    );
    await trafficSwitch.click();
    await page.waitForFunction(
      () => (document.querySelector('[data-city-source-count]')?.textContent || '').includes('9 / 9'),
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

    // 8) LIVE ZERO-RELOAD in-place switch zh -> en -> zh with Wiki open & state preserved
    await page.locator('[data-wiki-jump="building:10"]').click();
    await page.waitForFunction(
      () => (document.querySelector('[data-city-card]:not([hidden]) .card-title')?.textContent || '').includes('市立医院'),
      null,
      { timeout: 10_000 },
    );

    const beforeSwitch = await page.evaluate(() => {
      window.__I18N_INPLACE_MARKER__ = 'city-alive';
      return {
        rev: window.__CITY_DEBUG__.getStateRevision(),
        ver: window.__CITY_DEBUG__.getVersion(),
      };
    });
    mon.resetNavigationCounter();
    await page.locator('header [data-lang-toggle]').click();
    await page.waitForFunction(
      () =>
        document.documentElement.lang === 'en' &&
        (document.querySelector('[data-city-card]:not([hidden]) .card-title')?.textContent || '').includes(
          'City Hospital',
        ),
      null,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(200);

    if (mon.getNavigationCount() !== 0) {
      throw new Error(`city: zh->en switch triggered ${mon.getNavigationCount()} reload(s) instead of in-place update`);
    }
    const enCheck = await page.evaluate(() => {
      const body = document.body.innerText;
      return {
        marker: window.__I18N_INPLACE_MARKER__,
        lang: document.documentElement.lang,
        search: window.location.search,
        storage: localStorage.getItem('vkg-public-demos-lang'),
        rev: window.__CITY_DEBUG__.getStateRevision(),
        ver: window.__CITY_DEBUG__.getVersion(),
        hasTitle: body.includes('VKG × Urban data fusion'),
        hasSource: body.includes('Base city data'),
        hasFooterCredit: body.includes('3D Model Assets'),
        backHref: document.querySelector('[data-portal-back]')?.getAttribute('href') || '',
        backText: document.querySelector('[data-portal-back]')?.textContent?.trim() || '',
        wikiTitle: document.querySelector('[data-city-card]:not([hidden]) .card-title')?.textContent?.trim() || '',
      };
    });
    if (
      enCheck.marker !== 'city-alive' ||
      enCheck.lang !== 'en' ||
      !enCheck.search.includes('lang=en') ||
      enCheck.storage !== 'en' ||
      enCheck.rev !== beforeSwitch.rev ||
      enCheck.ver !== beforeSwitch.ver ||
      !enCheck.hasTitle ||
      !enCheck.hasSource ||
      !enCheck.hasFooterCredit ||
      enCheck.backHref !== '../?lang=en' ||
      !enCheck.backText.includes('All Demos') ||
      !enCheck.wikiTitle.includes('City Hospital')
    ) {
      throw new Error(`city: live in-place EN check failed: ${JSON.stringify(enCheck)}`);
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

    // Toggle back en -> zh in-place and confirm zero reload + Wiki stays open in zh
    await page.locator('header [data-lang-toggle]').click();
    await page.waitForFunction(
      () =>
        document.documentElement.lang === 'zh-CN' &&
        (document.querySelector('[data-city-card]:not([hidden]) .card-title')?.textContent || '').includes(
          '市立医院',
        ),
      null,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(200);

    if (mon.getNavigationCount() !== 0) {
      throw new Error(`city: en->zh switch triggered ${mon.getNavigationCount()} reload(s)`);
    }
    const zhInplaceCheck = await page.evaluate(() => {
      const body = document.body.innerText;
      return {
        marker: window.__I18N_INPLACE_MARKER__,
        lang: document.documentElement.lang,
        search: window.location.search,
        storage: localStorage.getItem('vkg-public-demos-lang'),
        rev: window.__CITY_DEBUG__.getStateRevision(),
        ver: window.__CITY_DEBUG__.getVersion(),
        hasTitle: body.includes('VKG × 城市数据融合'),
        backHref: document.querySelector('[data-portal-back]')?.getAttribute('href') || '',
        wikiTitle: document.querySelector('[data-city-card]:not([hidden]) .card-title')?.textContent?.trim() || '',
      };
    });
    if (
      zhInplaceCheck.marker !== 'city-alive' ||
      zhInplaceCheck.lang !== 'zh-CN' ||
      !zhInplaceCheck.search.includes('lang=zh') ||
      zhInplaceCheck.storage !== 'zh' ||
      zhInplaceCheck.rev !== beforeSwitch.rev ||
      zhInplaceCheck.ver !== beforeSwitch.ver ||
      !zhInplaceCheck.hasTitle ||
      zhInplaceCheck.backHref !== '../?lang=zh' ||
      !zhInplaceCheck.wikiTitle.includes('市立医院')
    ) {
      throw new Error(`city: live in-place zh->en->zh check failed: ${JSON.stringify(zhInplaceCheck)}`);
    }

    await saveCityScreenshot(page, screenshotsDir, 'city-zh-inplace.png', {
      settleMs: 700,
      expectCardVisible: true,
    });

    mon.stopNavigationCounter();
    mon.assertClean('city');
    console.log(
      `[verify-browser] city ALL CHECKS PASSED (glbs=${mon.glbUrls.size}, firstFrame=${firstFrameMs}ms/${formatMiB(firstFrameBytes)}, queryReady=${queryReadyMs}ms/${formatMiB(queryReadyBytes)}, drawCalls=${simCheck.metrics.drawCalls}, picked="${pickedTitle}", zeroReloadInPlace=zh->en->zh)`,
    );
  } finally {
    await context.close();
  }

  // Fresh-context ?lang=en deep-link + clean URL reload persistence check for City
  const deepCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const deepPage = await deepCtx.newPage();
  const deepMon = attachPageMonitors(deepPage, expectedOrigin, { failOnAssetError: true });
  try {
    await deepPage.goto(`${demoUrl}&lang=en`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await deepPage.waitForFunction(
      () => window.__CITY_DEBUG__?.ready === true && window.__CITY_DEBUG__?.dbReady === true,
      null,
      { timeout: 60_000 },
    );
    await deepPage.evaluate(() => window.__CITY_DEBUG__.endTour());

    const cityDeepEn = await deepPage.evaluate(() => ({
      lang: document.documentElement.lang,
      storage: localStorage.getItem('vkg-public-demos-lang'),
      hasTitle: document.body.innerText.includes('VKG × Urban data fusion'),
    }));
    if (cityDeepEn.lang !== 'en' || cityDeepEn.storage !== 'en' || !cityDeepEn.hasTitle) {
      throw new Error(`city ?lang=en deep-link failed: ${JSON.stringify(cityDeepEn)}`);
    }

    await deepPage.goto(demoUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await deepPage.waitForFunction(
      () => window.__CITY_DEBUG__?.ready === true && window.__CITY_DEBUG__?.dbReady === true,
      null,
      { timeout: 60_000 },
    );
    await deepPage.evaluate(() => window.__CITY_DEBUG__.endTour());

    const cityReloadEn = await deepPage.evaluate(() => ({
      lang: document.documentElement.lang,
      hasTitle: document.body.innerText.includes('VKG × Urban data fusion'),
    }));
    if (cityReloadEn.lang !== 'en' || !cityReloadEn.hasTitle) {
      throw new Error(`city reload persistence failed: ${JSON.stringify(cityReloadEn)}`);
    }
    deepMon.assertClean('city ?lang=en deep-link');
  } finally {
    await deepCtx.close();
  }
}

async function verifyCityMarkdown(browser, baseUrl, screenshotsDir) {
  const page = await browser.newPage({viewport:{width:1600,height:954}});
  const panel = page.locator('[data-copilot]');
  const model = 'deepseek-v4.1-flash-1214';
  const mock = 'https://mock-markdown.test/v1';
  const errors = [];
  const prompts = [];
  page.on('pageerror', error => errors.push(error.message));
  const replies = [
    [
      '## 一、实时态势概览（18:15）',
      '- **天气**：中雨，气温 15.9°C，降水 1.9 mm。',
      '- **医院**：[[building:10]] 有 1 条开放的急救通道，途经 [[edge:14]]。',
      '- **排水泵**：[[pump:PUMP-01]] 待命 25%，[[pump:PUMP-02]] 待命 30%，[[pump:PUMP-03]] 待命 20%。',
      '- **应急车辆**：[[emergency:AMB-01]] 待命，预计 6.8 分钟到达；[[emergency:AMB-02]] 待命，预计 7.4 分钟到达。',
      '## 二、接下来可以查看',
      '1. [[林晓]] 在 [[星河科技]] 的出勤记录。',
      '2. [[拾光咖啡]] 的客流与 [[sensor:S01]] 的打卡明细。',
      '3. [[park:lakeside]] 的树木和路灯。',
    ],
    [
      '## Evening operations · 18:15',
      '**Hospital access** is open. Ambulances can reach [[building:10]] via [[edge:14]].',
      '### Available ambulances',
      '| Vehicle | Status | ETA |','| --- | --- | ---: |',
      '| [[emergency:AMB-01]] | Standby | 6.8 min |',
      '| [[emergency:AMB-02]] | Standby | 7.4 min |',
      '### Drainage',
      '• [[pump:PUMP-01]] is on standby at **25%**.',
      '* Check the water level before *increasing power*.',
      '### Places to explore',
      '1. [[building:10|Hospital]] and [[park:lakeside]].',
      '2. [[tree:1]] and [[lamp:1]].',
    ],
  ];
  // No tool calls on purpose. The model can cite any authorized registry object.
  await page.route(mock+'/**', async route => {
    const request = route.request();
    const headers = { 'access-control-allow-origin':'*', 'access-control-allow-methods':'POST, OPTIONS',
      'access-control-allow-headers':'Authorization, Content-Type' };
    if (request.method() === 'OPTIONS') return route.fulfill({status:204,headers});
    const system = request.postDataJSON().messages.at(-1).content;
    const copy = replies[prompts.length];
    prompts.push(system);
    const content = [...copy,'',prompts.length === 1 ? '### 查询示例' : '### Example query',
      '```sql','SELECT name_en FROM gis.buildings','```',
      '[[unknown]] <img src=x onerror=alert(1)> <script>window.__MD_XSS=1</script> [click](javascript:alert(1))'].join('\n');
    await route.fulfill({status:200,headers,json:{choices:[{message:{role:'assistant',content}}]}});
  });
  const click = selector => page.locator(selector).click({timeout:15000});
  const ask = async (text, i) => {
    await panel.locator('[data-byok-prompt]').fill(text);
    await click('[data-byok-send]');
    const answer = panel.locator('.cp-answer').nth(i);
    const body = answer.locator('.cp-markdown');
    await body.locator('h2').first().waitFor({timeout:20000});
    const content = await body.textContent();
    if (/##|\*\*|\[\[/.test(content) || !content.includes('unknown') || !content.includes('javascript:alert(1)') ||
        await body.locator('script,img,a,[onclick],[onerror]').count() || await page.evaluate(() => window.__MD_XSS)) {
      throw new Error('Markdown text or unsafe HTML in City reply');
    }
    if (!await body.locator('strong').count() || !await body.locator('ul,ol').count() ||
        await body.locator('pre code').textContent() !== 'SELECT name_en FROM gis.buildings') throw new Error('Missing Markdown structure');
    const top = await answer.evaluate(el => el.querySelector('.cp-author').getBoundingClientRect().top -
      el.closest('[data-chat-thread]').getBoundingClientRect().top);
    if (top < 10 || top > 28) throw new Error('Clipped or misplaced reply header '+top);
    if (!prompts[i]?.includes(i ? 'City Hospital' : '市立医院') || !prompts[i].includes('day_idx=1 | sim_time=152100') || /stateRevision|PII/.test(prompts[i])) {
      throw new Error('Unlocalized snapshot or internal debug metadata');
    }
    return body;
  };
  const shot = async name => {
    if (!screenshotsDir) return;
    await page.mouse.move(2,2);
    await page.locator('[data-city-stage]').evaluate(el => window.scrollTo({
      top: scrollY + el.getBoundingClientRect().top - 85, behavior:'instant',
    }));
    await saveScreenshot(page,screenshotsDir,name,1200);
  };
  try {
    await page.goto(baseUrl+'city/?view=city&lang=zh',{waitUntil:'domcontentloaded',timeout:60000});
    await page.locator('[data-city-stage]').scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>window.__CITY_DEBUG__?.dbReady && window.__CITY_DEBUG__.ready,null,{timeout:90000});
    await page.evaluate(()=>{
      const d = window.__CITY_DEBUG__;
      d.endTour();
      d.setPlaying(false);
      d.setDay(1);
      d.setTimeOfDay(18*3600+900);
      window.__markdownMarker = d;
    });
    if (await page.locator('html').getAttribute('data-theme') !== 'light') await click('[data-theme-toggle]');
    await click('header [data-copilot-launch]');
    await click('[data-byok-config-btn]');
    await panel.locator('[data-byok-baseurl]').fill(mock);
    await panel.locator('[data-byok-model]').fill(model);
    await panel.locator('[data-byok-apikey]').fill('mock-ephemeral');
    await click('[data-byok-close]');
    const zh = await ask('我能看到哪些城市实况？',0);
    for (const [key,name] of Object.entries({'building:10':'市立医院','edge:14':'梧桐路急救通道',
      'pump:PUMP-01':'涵洞泵站 PUMP-01','emergency:AMB-01':'急救车 AMB-01','person:P01':'林晓','company:starlight':'星河科技'})) {
      const label = await zh.locator('[data-chat-entity="'+key+'"]').first().textContent({timeout:5000});
      if (label !== name+' ↗') throw new Error('Wrong inline citation '+key+' '+label);
    }
    await shot('01-copilot-markdown-zh-light.png');
    await zh.locator('[data-chat-entity="building:10"]').click();
    await page.locator('[data-active-entity-key="building:10"] .card-title').filter({hasText:'市立医院'}).waitFor();
    await page.waitForFunction(()=>{
      const target = window.__CITY_DEBUG__.getCameraPose()?.target;
      return target && Math.abs(target[0]+105)<1 && Math.abs(target[2]-120)<1;
    },null,{timeout:12000});
    await page.locator('.pin-selected').filter({hasText:'市立医院'}).waitFor({timeout:10000});
    await click('[data-theme-toggle]');
    await click('header [data-lang-toggle]');
    await zh.locator('[data-chat-entity="building:10"]').filter({hasText:'City Hospital'}).waitFor();
    await page.locator('[data-active-entity-key="building:10"] .card-title').filter({hasText:'City Hospital'}).waitFor();
    const en = await ask('Summarize the evening situation.',1);
    if (await en.locator('tbody tr').count() !== 2 || await en.locator('em').count() !== 1 ||
        !await page.evaluate(()=>window.__markdownMarker === window.__CITY_DEBUG__)) throw new Error('Markdown table or in-place switch failed');
    await shot('02-copilot-markdown-en-dark.png');
    await click('header [data-lang-toggle]');
    await en.locator('[data-chat-entity="building:10"]').first().filter({hasText:'市立医院'}).waitFor();
    if (errors.length) throw new Error(errors.join('\n'));
    console.log('[verify-browser] City external Markdown, citations, camera, XSS and locale round trip passed');
  } finally {
    await page.close();
  }
}


async function verifyCityByokIsolated(browser, baseUrl, screenshotsDir) {
  let sawHistory = false;
  let sawSql = false;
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
        if (msgs.some(m => m.role === 'assistant' && String(m.content).includes('Hospital checked'))) sawHistory = true;
        if (msgs.some(m => m.role === 'tool' && m.tool_call_id === 'sql' && m.content.includes('City Hospital'))) sawSql = true;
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
                      { id:'sql', type:'function', function:{ name:'query_city_sql', arguments:JSON.stringify({
                        sql:'SELECT id, name_en FROM gis.buildings WHERE id=10',
                      }) } },
                      { id:'focus', type:'function', function:{ name:'focus_3d_entity', arguments:JSON.stringify({
                        entity_id:'building:10', open_wiki:true,
                      }) } },
                      {
                        id: 'byok_call_1',
                        type: 'function',
                        function: {
                          name: 'compute_congestion_cascade',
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
          res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'Hospital checked<script>window.__BYOK_XSS=1</script><img src=x onerror="window.__BYOK_XSS=2">'}}]}));
          return;
        }
        if (mockTurnCount === 3) {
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
                          name: 'propose_signal_plan',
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
                    'BYOK proposal ready',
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
  const configuredByokBase = isHttpsTarget
    ? 'https://mock-byok.test/v1'
    : `${mockLocalBase}/v1`;
  const allowedOrigins = new Set([new URL(baseUrl).origin, new URL(configuredByokBase).origin]);

  const context = await browser.newContext({ viewport: { width: 1680, height: 954 } });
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
  let rejectByokTransient = null;
  let byokTransientErr = null;
  const byokTransientFailure = new Promise((_, reject) => {
    rejectByokTransient = reject;
  });
  byokTransientFailure.catch(() => {});

  page.on('requestfailed', (req) => {
    const errText = req.failure()?.errorText || 'unknown';
    if (errText === 'net::ERR_ABORTED') return;
    const entry = `requestfailed: ${req.url()} (${errText})`;
    badRequests.push(entry);
    if (!byokTransientErr && isTransientNetworkError(errText)) {
      byokTransientErr = new Error(entry);
      rejectByokTransient?.(byokTransientErr);
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    const targetUrl = `${baseUrl}city/?view=city&lang=zh`;
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    if (byokTransientErr) throw byokTransientErr;
    await Promise.race([
      page.waitForFunction(
        () => window.__CITY_DEBUG__?.ready === true && window.__CITY_DEBUG__?.dbReady === true,
        null,
        { timeout: isHttpsTarget ? 90_000 : 60_000 },
      ),
      byokTransientFailure,
    ]);
    await page.evaluate(() => {
      const d = window.__CITY_DEBUG__;
      d.endTour();
      d.setPlaying(false);
      d.setDay(0);
      d.setTimeOfDay(8 * 3600 + 1800);
      window.__chatMarker = d;
    });
    const click = selector => page.locator(selector).click({ timeout: 18_000 });
    const panel = page.locator('[data-copilot]');
    const ask = async text => {
      const before = await page.locator('.cp-answer').count();
      await page.locator('[data-byok-prompt]').fill(text);
      await click('[data-byok-send]');
      await page.waitForFunction(n => document.querySelectorAll('.cp-answer').length > n &&
        document.querySelector('[data-chat-progress]').hidden, before, { timeout:30_000 });
      const error = page.locator('.cp-answer').last().locator('.is-error');
      if (await error.count()) throw new Error('City chat failed ' + await error.textContent());
    };
    const shot = async name => {
      const layout = await page.evaluate(() => {
        const box = document.querySelector('[data-copilot]');
        const t = document.querySelector('.timeline').getBoundingClientRect();
        const r = box.getBoundingClientRect();
        return { bottom: r.bottom, top: t.top, overflow: box.scrollWidth - box.clientWidth };
      });
      if (layout.bottom > layout.top || layout.overflow > 2) throw new Error('Chat panel occludes timeline ' + JSON.stringify(layout));
      if (!screenshotsDir) return;
      await page.mouse.move(4,4);
      await page.locator('[data-city-stage]').evaluate(el => window.scrollTo({
        top: scrollY + el.getBoundingClientRect().top - 85, behavior:'instant',
      }));
      for (let i=0; ;i++) {
        try { await saveScreenshot(page,screenshotsDir,name,1250); return; }
        catch (err) { if (i >= 2 || !String(err).includes('Unable to capture screenshot')) throw err; }
      }
    };
    if (await page.locator('html').getAttribute('data-theme') !== 'light') await click('[data-theme-toggle]');
    await click('header [data-copilot-launch]');
    await panel.waitFor();
    if (await panel.locator('[data-prompt-chip]').count() < 5 || await page.locator('[data-byok-baseurl]').isVisible()) {
      throw new Error('Starter questions or settings visibility');
    }
    await shot('01-city-copilot-zh.png');
    await ask('交通拥堵情况');
    await page.locator('[data-highlight="traffic"] .pin-copilot').first().waitFor();
    await panel.locator('.cp-traffic [data-chat-entity^="node:"]').first().waitFor();
    if (!(await panel.locator('[data-chat-evidence]').first().textContent()).includes('gis.intersections')) throw new Error('Missing traffic SQL');
    await shot('02-city-traffic-zh.png');
    await ask('林晓的一天');
    await page.locator('[data-highlight="route"] .pin-copilot').first().waitFor({timeout:6000});
    await panel.locator('.cp-day [data-chat-time]').first().waitFor();
    await shot('03-lin-xiao-day-zh.png');
    await panel.locator('[data-chat-entity="person:P01"]').first().click();
    await page.locator('[data-active-entity-key="person:P01"] .card-title').waitFor();
    await click('[data-theme-toggle]');
    await click('header [data-lang-toggle]');
    await page.locator('.card-title').filter({hasText:'Lin Xiao'}).waitFor();
    assertNoCjk('City Copilot EN generated responses',(await panel.locator('.cp-answer').allInnerTexts()).join(' '));
    if (!(await page.evaluate(() => window.__chatMarker === window.__CITY_DEBUG__))) throw new Error('Chat reload');
    await shot('04-person-wiki-dark-en.png');
    const header = await page.locator('[data-city-card] .card-drag-grip').first().boundingBox();
    const dock = await panel.boundingBox();
    const clock = await page.locator('.city-stage .hud').boundingBox();
    if (!header || !dock || !clock || clock.x + clock.width > dock.x) throw new Error('Clock or Wiki occluded');
    await page.mouse.move(header.x + 4, header.y + 4);
    await page.mouse.down();
    await page.mouse.move(header.x + 110, header.y + 20, {steps:5});
    await page.mouse.up();
    await page.locator('[data-city-card].is-dragged').waitFor();
    await click('[data-card-close]');
    await click('[data-chat-clear]');
    await ask('Tuesday 17:00');
    if (!await page.evaluate(() => window.__CITY_DEBUG__.getActiveState().t === 86400 + 17 * 3600)) throw new Error('Chat time control');
    await click('[data-chat-clear]');
    await click('[data-prompt-chip="4"]');
    await panel.locator('[data-proposal-approve]').waitFor();
    await click('[data-proposal-dismiss]');
    await click('[data-chat-clear]');
    await click('[data-byok-config-btn]');
    await click('[data-byok-test]');
    await panel.locator('[data-byok-status].is-error').waitFor();
    await page.locator('[data-byok-baseurl]').fill(configuredByokBase);
    await page.locator('[data-byok-model]').fill('mock-city-model');
    await page.locator('[data-byok-apikey]').fill('sk-mock-ephemeral-only');
    await click('[data-byok-test]');
    await page.locator('[data-byok-status]').filter({hasText:'Connected'}).waitFor({timeout:15_000});
    await click('[data-byok-close]');
    await ask('Check the hospital and focus its entrance');
    await page.locator('[data-active-entity-key="building:10"] .card-title').waitFor();
    if (!(await panel.locator('[data-chat-evidence]').first().textContent()).includes('query_city_sql')) throw new Error('Missing SQL tool evidence');
    await click('[data-byok-config-btn]');
    await click('[data-byok-save]');
    await click('[data-byok-close]');
    const storageCheck = await page.evaluate(() => ({
      local: JSON.stringify(Object.entries(localStorage)),
      session: JSON.stringify(Object.entries(sessionStorage)),
      revBefore: window.__CITY_DEBUG__.getStateRevision(),
    }));
    if (storageCheck.local.includes('sk-mock') || storageCheck.session.includes('sk-mock')) {
      throw new Error('city BYOK: API key leaked into browser storage!');
    }
    await ask('Propose safer signal timing there');
    await panel.locator('.is-pass [data-proposal-approve]').waitFor({ timeout:20_000 });
    await panel.locator('.cp-copy').filter({hasText:'BYOK proposal ready'}).waitFor();
    await shot('05-approval-dark-en.png');


    const postByok = await page.evaluate(() => ({
      revAfter: window.__CITY_DEBUG__.getStateRevision(),
      xssVar: window.__BYOK_XSS,
      scriptNodes: document.querySelectorAll('[data-byok-output] script, [data-byok-output] img').length,
    }));

    if (postByok.revAfter !== storageCheck.revBefore) {
      throw new Error('city BYOK: unapproved LLM proposal mutated stateRevision without human click!');
    }
    if (postByok.xssVar !== undefined || postByok.scriptNodes > 0) {
      throw new Error(`city BYOK: unsafe HTML/script injection detected: ${JSON.stringify(postByok)}`);
    }
    if (!sawHistory || !sawSql) throw new Error('Missing multi-turn context or live SQL result');
    await click('[data-proposal-approve]');
    await panel.locator('[data-result-undo]').waitFor();
    await click('[data-result-undo]');
    await panel.locator('.is-undone').waitFor();
    const receipt = await page.evaluate(async () => (await window.__CITY_DEBUG__.getAuditChain()).records.slice(0,2).map(r => r.status));
    if (receipt.join() !== 'rolled_back,committed') throw new Error('Chat receipt did not roll back');
    if (!sawToolRoleMessage) {
      throw new Error('city BYOK: mock OpenAI server never received tool result messages');
    }
    await click('[data-chat-clear]');
    await page.setViewportSize({width:390,height:844});
    await click('[data-byok-config-btn]');
    const mobile = await panel.evaluate(el=>{
      const box = el.getBoundingClientRect(), bar = document.querySelector('.timeline').getBoundingClientRect();
      const form = el.querySelector('.byok-dialog-form');
      return { overlap:box.top < bar.bottom, overflow:el.scrollWidth > el.clientWidth || form.scrollWidth > form.clientWidth };
    });
    if (mobile.overlap || mobile.overflow) throw new Error('Mobile console layout ' + JSON.stringify(mobile));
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

async function verifyCityCopilotModes(browser, baseUrl, screenshotsDir) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 930 } });
  const endpoint = 'https://mock-byok.test/v1';
  const model = 'city-demo-mini';
  const secret = 'ephemeral-city-test';
  const calls = [],
    errors = [];
  const check = (ok, message) => {
    if (!ok) throw Error('Copilot: ' + message);
  };
  const panel = page.locator('[data-copilot]');
  const click = (s) => page.locator(s).first().click({ timeout: 18000 });
  const toggle = '[data-chat-examples]';
  const config = '[data-byok-config-btn]';
  const local = '[data-chat-mode=builtin]';
  const external = '[data-chat-mode=external]';
  const inspectConfig = async () => {
    check((await panel.locator('[data-byok-baseurl]').inputValue()) === endpoint, 'provider URL changed');
    check((await panel.locator('[data-byok-model]').inputValue()) === model, 'model changed');
    check((await panel.locator('[data-byok-apikey]').inputValue()) === secret, 'key changed');
    check(
      await page.evaluate(
        (key) =>
          ![localStorage, sessionStorage].some((storage) =>
            JSON.stringify(Object.entries(storage)).includes(key),
          ),
        secret,
      ),
      'secret in browser storage',
    );
  };
  const ask = async (input) => {
    const before = await panel.locator('.cp-answer').count();
    if (typeof input === 'number') await click('[data-prompt-chip="' + input + '"]');
    else {
      await panel.locator('[data-byok-prompt]').fill(input);
      await click('[data-byok-send]');
    }
    await page.waitForFunction(
      (n) =>
        document.querySelectorAll('.cp-answer').length === n + 1 &&
        document.querySelector('[data-chat-progress]').hidden,
      before,
    );
    check(!(await panel.locator('.cp-answer .is-error').count()), 'turn failed');
    check(!(await panel.locator('[data-chat-tray]').isVisible()), 'examples stayed open on submission');
  };
  const layout = async () => {
    const overflow = await panel.evaluate((el) => {
      const nodes = el.querySelectorAll(
        '.cp-controls, .cp-title, [data-chat-tray], [data-prompt-chip], details[open] .byok-dialog-form, .cp-editor',
      );
      return [el, ...nodes]
        .filter((box) => box.scrollWidth > box.clientWidth + 1)
        .map((box) => [box.className || box.dataset.promptChip, box.scrollWidth, box.clientWidth]);
    });
    check(
      !overflow.length,
      'panel overflow at ' + page.viewportSize().width + ' ' + JSON.stringify(overflow),
    );
  };
  const shot = async (id) => {
    await layout();
    const tray = panel.locator('[data-chat-tray]');
    if (await tray.isVisible())
      check(
        await tray.evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
        'examples clipped on desktop',
      );
    if (!screenshotsDir) return;
    await page.mouse.move(4, 4);
    await page
      .locator('[data-city-stage]')
      .evaluate((el) =>
        window.scrollTo({ top: scrollY + el.getBoundingClientRect().top - 82, behavior: 'instant' }),
      );
    await page.evaluate(async () => {
      await document.fonts.ready;
      for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
    });
    fs.mkdirSync(screenshotsDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotsDir, id + '.png') });
  };
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(endpoint + '/**', async (route) => {
    const req = route.request();
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'Content-Type, Authorization',
      'access-control-allow-methods': 'POST, OPTIONS',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const body = req.postDataJSON();
    if (body.model !== model || req.headers().authorization !== 'Bearer ' + secret)
      errors.push('provider authentication mismatch');
    const question = body.messages.at(-1).content;
    calls.push(body.messages);
    const content =
      question === 'ping'
        ? 'OK'
        : CJK_REGEX.test(question)
          ? '**市立医院西侧通道开放。**\n\n[[emergency:AMB-01]] 目前待命，[[pump:PUMP-01]] 的运行功率为 25%。'
          : '**Hospital access is open.**\n\n[[emergency:AMB-01]] is on standby. The west underpass pump [[pump:PUMP-01]] is at 25% power.';
    await route.fulfill({ headers, json: { choices: [{ message: { content } }] } });
  });
  try {
    await page.goto(baseUrl + 'city/?view=city&lang=zh', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page
      .locator('[data-city-stage]')
      .evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.waitForFunction(() => window.__CITY_DEBUG__?.dbReady && window.__CITY_DEBUG__.ready, null, {
      timeout: 90000,
    });
    await page.evaluate(() => {
      window.__CITY_DEBUG__.endTour();
      window.__CITY_DEBUG__.setPlaying(false);
    });
    await click('header [data-copilot-launch]');
    check(
      (await page.locator(toggle).isVisible()) && (await panel.locator('[data-chat-tray]').isVisible()),
      'examples missing from empty chat',
    );
    await click(toggle);
    await click(config);
    await panel.locator('[data-byok-baseurl]').fill(endpoint);
    await panel.locator('[data-byok-model]').fill(model);
    await panel.locator('[data-byok-apikey]').fill(secret);
    await click('[data-byok-test]');
    await panel.locator('[data-byok-status]').filter({ hasText: '连接成功' }).waitFor();
    await click('[data-byok-save]');
    await click('[data-byok-close]');
    await ask('医院西侧急救通道现在可以通行吗？');
    check(calls.length === 2, 'first external question was not sent');
    const history = await panel.locator('[data-chat-output]').innerText();
    await click(toggle);
    check(
      (await panel.locator('[data-chat-tray]').isVisible()) &&
        (await panel.locator('[data-chat-output]').innerText()) === history,
      'opening examples changed the thread',
    );
    await shot('01-copilot-examples-with-history-zh');
    const input = panel.locator('[data-byok-prompt]');
    await input.fill('稍后再问');
    await click(local);
    check(
      (await panel.locator('[data-chat-model]').innerText()).includes(model),
      'saved model is not indicated',
    );
    await ask(5);
    await panel.locator('.cp-answer').last().locator('[data-rca-playbook]').first().waitFor();
    check(calls.length === 2, 'built-in question made a model request');
    check((await panel.locator('.cp-answer').count()) === 2, 'built-in mode removed earlier answer');
    check((await input.inputValue()) === '稍后再问', 'example overwrote a draft');
    await input.fill('');
    await shot('02-copilot-builtin-mode-saved-byok-zh');
    await click(config);
    await inspectConfig();
    await click('[data-byok-close]');
    await click('[data-chat-clear]');
    check((await panel.locator('.cp-answer').count()) === 0, 'chat not cleared');
    check((await page.locator(local).getAttribute('aria-pressed')) === 'true', 'clear changed mode');
    await click(config);
    await inspectConfig();
    await click('[data-preset=deepseek]');
    check(!(await panel.locator('[data-byok-apikey]').inputValue()), 'preset inherited another provider key');
    await click('[data-byok-close]');
    await click('[data-chat-close]');
    await click('label.source:has([data-source=hr])');
    await click('label.source:has([data-source=hr])');
    await click('[data-workbench-tab=agent]');
    await click('[data-workbench-panel=agent] [data-copilot-launch]');
    await inspectConfig();
    await click('[data-chat-builtin]');
    await click('[data-workbench-tab=queries]');
    await click('header [data-lang-toggle]');
    await click('[data-theme-toggle]');
    await click(external);
    await ask('Is the hospital entrance open?');
    check(calls.length === 3 && calls.at(-1).length === 2, 'one-click return or history isolation failed');
    await click(toggle);
    assertNoCjk('Copilot mode switch', await panel.innerText());
    await shot('03-copilot-switcher-dark-en');
    await ask(0);
    check(
      calls.length === 4 && calls.at(-1).at(-1).content.includes('Evening traffic'),
      'external example was not sent',
    );
    await click('[data-chat-clear]');
    await page.waitForFunction(() => document.querySelectorAll('.cp-answer').length === 0);
    check(
      (await page.locator(external).getAttribute('aria-pressed')) === 'true',
      'clear disconnected external model',
    );
    await inspectConfig();
    await click(local);
    await ask(8);
    check(
      (await panel.locator('.cp-table tbody tr').count()) === 3 && calls.length === 4,
      'read-only example',
    );
    await click(toggle);
    await page.setViewportSize({ width: 360, height: 820 });
    await layout();
    await click(config);
    await inspectConfig();
    await layout();
    await click('[data-byok-forget]');
    await click('[data-byok-cancel]');
    await inspectConfig();
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await click('header [data-copilot-launch]');
    await click(config);
    check(!(await panel.locator('[data-byok-apikey]').inputValue()), 'key survived reload');
    check((await panel.locator('[data-byok-model]').inputValue()) === model, 'model lost on reload');
    await click('[data-byok-forget]');
    await click('[data-byok-confirm]');
    check(
      await page.evaluate(() => !localStorage.getItem('vkg-city-byok-config')),
      'explicit removal failed',
    );
    check(!errors.length, errors.join(', '));
    console.log('[verify-browser] Copilot modes, examples, credential retention, reset and reload passed');
  } finally {
    await page.close();
  }
}

async function verifyCityRca(browser, baseUrl, screenshotsDir) {
  const desktop = { width: 1600, height: 1080 };
  const page = await browser.newPage({ viewport: desktop });
  const failures = [];
  page.on('pageerror', (err) => failures.push(err.message));
  const check = (ok, label) => {
    if (!ok) throw Error('City RCA ' + label);
  };
  const click = (selector) => page.locator(selector).first().click({ timeout: 15000 });
  const tab = (id) => click('[data-workbench-tab="' + id + '"]');
  const choose = (id) => click('[data-rca-case="' + id + '"]');
  const pane = page.locator('.rca');
  const confidence = async () =>
    Number(await pane.locator('[data-rca-confidence]').getAttribute('data-rca-confidence'));
  const stage = page.locator('[data-city-stage]');
  const center = () => stage.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const waitOverlay = async (count) => {
    await page.waitForFunction((n) => document.querySelectorAll('.pin-rca').length === n, count);
    const metrics = await page.evaluate(() => window.__CITY_DEBUG__.getMetrics());
    check(
      count ? metrics.rcaObjects > count : !(metrics.rcaObjects || metrics.rcaPulses),
      'overlay lifetime',
    );
  };
  const shot = async (name) => {
    await center();
    await page.mouse.move(4, 4);
    await pane.evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.waitForTimeout(1250);
    const layout = await page.evaluate(() => {
      const pins = [...document.querySelectorAll('.pin-rca button')];
      const cards = [...document.querySelectorAll('.rca-chain li')];
      return (
        pins.length === cards.length &&
        pins.every((p) => {
          const r = p.getBoundingClientRect();
          return r.width > 0 && p.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }) &&
        cards.every(
          (c) =>
            c.querySelector('.rca-role')?.textContent &&
            c.querySelector('.rca-metric')?.textContent &&
            c.querySelector('p')?.textContent,
        )
      );
    });
    check(layout, name + ' pin placement and step descriptions');
    if (!screenshotsDir) return;
    fs.mkdirSync(screenshotsDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotsDir, name + '.png') });
  };
  const ask = async (text) => {
    const before = await page.locator('.cp-answer').count();
    await page.locator('[data-byok-prompt]').fill(text);
    await click('[data-byok-send]');
    await page.waitForFunction(
      (n) =>
        document.querySelectorAll('.cp-answer').length > n &&
        document.querySelector('[data-chat-progress]').hidden,
      before,
    );
  };
  try {
    await page.goto(baseUrl + 'city/?view=city&lang=zh', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await center();
    await page.waitForFunction(() => window.__CITY_DEBUG__?.dbReady && window.__CITY_DEBUG__.ready, null, {
      timeout: 90000,
    });
    await page.evaluate(() => {
      window.__rcaDebug = window.__CITY_DEBUG__;
      window.__rcaDebug.endTour();
      window.__rcaDebug.setPlaying(false);
    });
    await tab('rca');
    await waitOverlay(5);
    const baseline = await confidence();
    check((await pane.locator('.rca-story').innerText()).includes('6.9 分钟'), 'live ETA');
    await shot('01-rca-er-story-zh');
    for (const selector of [
      '.pin-rca [data-wiki-jump="node:7"]',
      '.rca-chain [data-wiki-jump="company:starlight"]',
    ]) {
      await click(selector);
      await page.locator('[data-active-entity-key="' + selector.split('"')[1] + '"] .card-title').waitFor();
      if (selector.startsWith('.pin-rca')) {
        const grip = await page.locator('[data-city-card] .card-drag-grip').first().boundingBox();
        check(grip, 'Wiki drag handle');
        const x = grip.x + grip.width / 2,
          y = grip.y + grip.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 60, y - 60, { steps: 4 });
        await page.mouse.up();
        await page.locator('[data-city-card].is-dragged').waitFor();
      }
      await waitOverlay(5);
      await click('[data-card-close]');
    }
    await click('label.source:has([data-source="hr"])');
    await pane.locator('[data-branch="source_missing"]').waitFor();
    check((await confidence()) < baseline && !(await pane.innerText()).includes('集中离场'), 'HR gating');
    check((await pane.locator('.rca-story').innerText()).includes('企业与门禁已断开'), 'HR story');
    await click('label.source:has([data-source="hr"])');
    await pane.locator('[data-rca-status=confirmed]').waitFor();
    await click('[data-city-view=layers]');
    await waitOverlay(0);
    await click('[data-city-view=city]');
    await waitOverlay(5);
    await tab('queries');
    await waitOverlay(0);
    await tab('rca');
    await click('.rca [data-rca-playbook="hospital_signal_opt"]');
    await click('[data-proposal-approve]');
    await page.locator('[data-result-undo]').waitFor();
    await tab('rca');
    await pane.locator('[data-rca-status=mitigated]').waitFor();
    await tab('agent');
    await click('[data-result-undo]');
    await page.locator('[data-proposal-card].is-undone').waitFor();
    await tab('rca');
    await pane.locator('[data-rca-status=confirmed]').waitFor();
    await page.evaluate(() => window.__CITY_DEBUG__.setTimeOfDay(36000));
    await pane.locator('[data-rca-status=inconclusive]').waitFor();
    // The first request needs a cold day. Only the latest case may render.
    await page.evaluate(() => {
      for (const key of ['sensor_anomaly', 'er_congestion', 'culvert_flooding'])
        document.querySelector('[data-rca-case="' + key + '"]').click();
    });
    await pane
      .getByText(/间接推演/)
      .first()
      .waitFor();
    const indirect = await confidence();
    await page.evaluate(() => window.__CITY_DEBUG__.evolveToV11());
    await pane.locator('[data-wiki-jump="flood_sensor:FS-01"]').waitFor();
    await waitOverlay(4);
    check((await confidence()) > indirect, 'gauge confidence');
    check((await pane.locator('.rca-story').innerText()).includes('FS-01 直测水深 38 cm'), 'gauge story');
    await click('.rca [data-rca-playbook="stormwater_pump"]');
    await page.locator('[data-workbench-panel=agent] [data-proposal-approve]').waitFor();
    await waitOverlay(0);
    await click('[data-proposal-dismiss]');
    await tab('rca');
    await choose('sensor_anomaly');
    await pane
      .getByText(/单点硬件漂移/)
      .first()
      .waitFor();
    await shot('02-rca-sensor-e05-story-zh');
    await choose('footfall_surge');
    await pane.locator('[data-rca-status=confirmed]').waitFor();
    await waitOverlay(4);
    const story = pane.locator('.rca-story');
    check((await story.innerText()).includes('52 人次'), 'S01 count');
    check((await pane.locator('.rca-chain').innerText()).includes('61 人次'), 'S01 daily count');
    const footConfidence = await confidence();
    await shot('03-rca-footfall-s01-zh');
    for (const id of ['iot', 'commerce', 'hr', 'weather', 'gis']) {
      check(await page.locator('[data-source-need="' + id + '"]').isVisible(), id + ' participation');
    }
    for (const id of ['commerce', 'hr']) {
      const toggle = 'label.source:has([data-source="' + id + '"])';
      await click(toggle);
      await pane.locator('[data-branch=source_missing]').waitFor();
      check(
        (await confidence()) < footConfidence &&
          (await story.innerText()).includes(id === 'commerce' ? '无法排除 S01 误报' : '无法核实通勤'),
        id + ' degradation',
      );
      await click(toggle);
      await pane.locator('[data-rca-status=confirmed]').waitFor();
    }
    for (const key of ['sensor:S01', 'merchant:shiguang_cafe']) {
      await click('.pin-rca [data-wiki-jump="' + key + '"]');
      await page.locator('[data-active-entity-key="' + key + '"] .card-title').waitFor();
      await waitOverlay(4);
      await click('[data-card-close]');
      await choose('footfall_surge');
      await waitOverlay(4);
    }
    check((await pane.locator('[data-rca-playbook]').count()) === 0, 'non-mutating café handoff');
    for (const lang of ['zh', 'en']) {
      if (lang === 'en') {
        await click('header [data-lang-toggle]');
        await click('[data-theme-toggle]');
        await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
        await shot('04-rca-footfall-dark-en');
        await click('[data-theme-toggle]');
      }
      for (const width of [1440, 1080, 400, 360]) {
        await page.setViewportSize({ width, height: width === 1080 ? 720 : 900 });
        const layout = await pane.evaluate((body) => {
          const parent = body.parentElement,
            bar = parent.querySelector('.workbench-tabs');
          const tabs = [...bar.querySelectorAll('button')];
          const before = bar.getBoundingClientRect().bottom;
          body.querySelector('details[data-rca-drawer=sql]').open = true;
          body.scrollTop = 240;
          const after = bar.getBoundingClientRect().bottom;
          const grid = [...body.querySelectorAll('[data-rca-case]')].map((b) => b.getBoundingClientRect());
          const fit = [
            ...body.querySelectorAll('button, .rca-story, .rca-chain p, .rca-metric, .rca-role'),
          ].every((el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1);
          const ok =
            fit &&
            grid.length === 4 &&
            grid[0].top === grid[1].top &&
            grid[0].left === grid[2].left &&
            grid[2].top === grid[3].top &&
            grid[2].top > grid[0].top &&
            tabs.length === 4 &&
            tabs.every((t) => t.scrollWidth <= t.clientWidth + 1) &&
            parent.scrollWidth <= parent.clientWidth + 1 &&
            body.scrollWidth <= body.clientWidth + 1 &&
            before === after &&
            after <= body.getBoundingClientRect().top;
          body.scrollTop = 0;
          body.querySelector('details[data-rca-drawer=sql]').open = false;
          return {
            ok,
            tabs: tabs.map((t) => [t.clientWidth, t.scrollWidth]),
            widths: [body.clientWidth, body.scrollWidth],
          };
        });
        check(layout.ok, lang + ' width ' + width + ' ' + JSON.stringify(layout));
      }
      await page.setViewportSize(desktop);
      await center();
    }
    for (const id of ['footfall_surge', 'sensor_anomaly', 'culvert_flooding', 'er_congestion']) {
      await choose(id);
      await pane.locator('[data-rca-confidence]').waitFor();
      assertNoCjk('RCA ' + id, await pane.textContent());
      assertNoCjk('RCA pins', (await page.locator('.pin-rca').allTextContents()).join(' '));
    }
    await tab('queries');
    await click('header [data-copilot-launch]');
    const revision = await page.evaluate(() => window.__CITY_DEBUG__.getStateRevision());
    await ask('Why is Shiguang Cafe so busy?');
    await waitOverlay(4);
    await page.locator('.cp-markdown [data-chat-entity="sensor:S01"]').waitFor();
    check(
      (await page.locator('.cp-markdown').innerText()).includes('52 entries'),
      'Copilot footfall narrative',
    );
    await click('[data-chat-clear]');
    await ask('Why is the hospital gate congested?');
    await waitOverlay(5);
    await page.locator('.cp-markdown [data-chat-entity="emergency:AMB-01"]').waitFor();
    await ask('Lin Xiao’s day');
    await waitOverlay(0);
    await click('[data-chat-clear]');
    await tab('rca');
    await waitOverlay(5);
    await click('[data-theme-toggle]');
    await page.route('https://mock-byok.test/**', async (route) => {
      const req = route.request();
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'Content-Type, Authorization',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const last = req.postDataJSON().messages.at(-1);
      if (last.role === 'tool' && /SELECT|params|sql/i.test(last.content))
        failures.push('raw evidence in model context');
      const message =
        last.role === 'tool'
          ? {
              content:
                '**Gate congestion**\n\nDepartures from [[company:starlight]] coincide with a short green at [[node:7]]. [[emergency:AMB-01]] exceeds the five-minute target.',
            }
          : {
              tool_calls: [
                {
                  id: 'rca',
                  type: 'function',
                  function: { name: 'run_root_cause_analysis', arguments: '{"caseId":"er_congestion"}' },
                },
              ],
            };
      await route.fulfill({ headers, json: { choices: [{ message }] } });
    });
    await click('[data-byok-config-btn]');
    await page.locator('[data-byok-baseurl]').fill('https://mock-byok.test/v1');
    await page.locator('[data-byok-model]').fill('mock-city-model');
    await page.locator('[data-byok-apikey]').fill('mock');
    await click('[data-byok-close]');
    await ask('Why is the hospital gate congested?');
    await page.locator('.cp-markdown [data-chat-entity="node:7"]').waitFor();
    await waitOverlay(5);
    assertNoCjk('City RCA Copilot', await page.locator('.cp-answer').innerText());
    check(
      (await page.locator('.cp-answer .rca-story').innerText()).includes('6.9 minutes'),
      'BYOK incident story',
    );
    await click('.cp-answer [data-rca-playbook=emergency_bypass]');
    await page.locator('[data-workbench-panel=agent] [data-proposal-approve]').waitFor();
    await waitOverlay(0);
    check(
      await page.evaluate(
        (rev) =>
          window.__rcaDebug === window.__CITY_DEBUG__ &&
          window.__rcaDebug.getActiveState().t === 65700 &&
          window.__rcaDebug.getStateRevision() === rev,
        revision,
      ),
      'handoff time or premature write',
    );
    check(!failures.length, failures.join(', '));
    console.log(
      '[verify-browser] City RCA cases, responsive tabs, Wiki, source gating, evolution and Copilot passed',
    );
  } finally {
    await page.close();
  }
}

async function verifyCityBuilder(browser, baseUrl, screenshotsDir) {
  const page = await browser.newPage({ viewport: { width: 1680, height: 1060 } });
  const monitor = attachPageMonitors(page, new URL(baseUrl).origin, { failOnAssetError: true });
  const click = (selector) => page.locator(selector).first().click();
  const shot = (name) => saveScreenshot(page, screenshotsDir, name + '.png');
  try {
    await page.goto(baseUrl + '?lang=zh');
    await page.locator('[data-demo-slug=city]').evaluate((card) => card.scrollIntoView({ block: 'center' }));
    await shot('01-portal-builder-entry-zh');
    await click('#lang-toggle');
    await page.locator('.btn-builder[href*="view=builder&lang=en"]').waitFor();
    await click('#lang-toggle');
    await click('.btn-builder[href*="view=builder&lang=zh"]');
    await page.locator('.ob-detail[data-entity="building:10"]').waitFor({ timeout: 90000 });
    if (await page.evaluate(() => window.__THREE__ || document.querySelector('canvas') !== null))
      throw Error('Builder initialized a 3D scene');
    await page.locator('[data-node="class:Park"]').press('Enter');
    await page.locator('.ob-detail[data-entity="park:lakeside"]').waitFor();
    await click('[data-step="4"]');
    await page.locator('[data-entity="event:er_congestion"] [data-rdf] button').first().waitFor();
    await shot('02-builder-stage1-vs-stage4-zh');
    await click('[data-preview=iot]');
    await page.waitForFunction(() => document.querySelector('.ob-preview pre')?.textContent.includes('topic'));
    await shot('03-builder-source-sample-and-event-wiki-zh');
    await click('[data-control=close]');
    await click('.city-topbar [data-lang-toggle]');
    await click('[data-theme-toggle]');
    await click('[data-step="5"]');
    await click('[data-control=evolve]');
    await page.locator('.ob-detail[data-entity="flood_sensor:FS-01"]').waitFor();
    await page.locator('[data-node="flood_sensor:FS-01"]').waitFor();
    assertNoCjk('English Builder', await page.locator('body').innerText());
    if (!page.url().includes('view=builder')) throw Error('Lost Builder deep link');
    await shot('04-builder-v11-evolved-dark-en');
    await click('[data-theme-toggle]');
    await click('.city-topbar [data-lang-toggle]');
    await click('[data-city-view=layers]');
    await page.waitForFunction(() => window.__CITY_DEBUG__?.ready, null, { timeout: 90000 });
    await page.evaluate(() => window.__CITY_DEBUG__.setQuery('trails'));
    const content = ['', '[data-adapter="hydro_ext"]', '.sl-sql pre', '.sl-instances', '.sl-audit'];
    for (const layer of [1, 2, 4, 3]) {
      const frame = await page.evaluate((id) => {
        window.__CITY_DEBUG__.setSoloLayer(id);
        document.dispatchEvent(new Event('visibilitychange'));
        return window.__CITY_DEBUG__.getFrameCount();
      }, layer);
      await page.locator('[data-inspector] ' + content[layer]).first().waitFor();
      await page.waitForTimeout(250);
      const ready = await page.evaluate(({ layer, frame }) => {
        const api = window.__CITY_DEBUG__;
        const bounds = (sel) => document.querySelector(sel).getBoundingClientRect();
        const panel = bounds('[data-inspector]');
        return api.getSoloLayer() === layer && api.getFrameCount() === frame &&
          !document.querySelector('[data-city-viewport] canvas').offsetWidth &&
          panel.top >= bounds('.viewport .top').bottom && panel.bottom <= bounds('.timeline').top &&
          panel.left >= bounds('.panel-queries').right && panel.right <= bounds('.panel-sources').left &&
          document.documentElement.scrollWidth <= innerWidth;
      }, { layer, frame });
      if (!ready) throw Error('Inspector layout or pause failed at L' + layer);
    }
    await page.locator('.sl-instances [data-entity-wiki^="vehicle:"]').first().waitFor();
    const paused = await page.evaluate(() => window.__CITY_DEBUG__.getFrameCount());
    await shot('05-layers-solo-l3-ontology-zh');
    await click('[data-solo-layer="3"]');
    if (await page.evaluate(() => window.__CITY_DEBUG__.getSoloLayer() !== null))
      throw Error('Solo toggle did not restore all layers');
    await page.waitForFunction((f) => window.__CITY_DEBUG__.getFrameCount() > f, paused);
    await click('[data-city-view=city]');
    await page.waitForTimeout(3500);
    await shot('06-city-3d-restored-hetero-sources-zh');
    await click('[data-city-view=builder]');
    const frame = await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      return window.__CITY_DEBUG__.getFrameCount();
    });
    await page.waitForTimeout(500);
    if (await page.evaluate((f) => window.__CITY_DEBUG__.getFrameCount() !== f ||
        window.__CITY_DEBUG__.getActiveState().playing, frame)) throw Error('Builder failed to pause City');
    await click('[data-control=reset]');
    if (await page.evaluate(() => window.__CITY_DEBUG__.getVersion() !== 'v1.1')) throw Error('Reset lost evolution');
    await click('[data-city-view=city]');
    await page.waitForFunction((f) => window.__CITY_DEBUG__.getFrameCount() > f, frame);
    monitor.assertClean('City Builder');
    console.log('[verify-browser] City Builder, evolution, layer isolation and pause/resume passed');
  } finally {
    await page.close();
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
    if (process.argv.includes('--city-showcase-only') || process.argv.includes('--city-baseline-only')) {
      const browser = await launchBrowser();
      try {
        const verify = process.argv.includes('--city-showcase-only') ? verifyCityShowcase : verifyCityDemo;
        await verify(browser, baseUrl, screenshotsDir);
      } finally {
        await browser.close();
      }
      return;
    }
    if (process.argv.includes('--city-builder-only')) {
      const browser = await launchBrowser();
      try {
        await verifyCityBuilder(browser, baseUrl, screenshotsDir);
      } finally {
        await browser.close();
      }
      return;
    }
    if (process.argv.includes('--city-modes-only')) {
      const browser = await launchBrowser();
      try {
        await verifyCityCopilotModes(browser, baseUrl, screenshotsDir);
      } finally {
        await browser.close();
      }
      return;
    }
    if (process.argv.includes('--city-rca-only')) {
      const browser = await launchBrowser();
      try {
        await verifyCityRca(browser, baseUrl, screenshotsDir);
      } finally {
        await browser.close();
      }
      return;
    }
    if (process.argv.includes('--city-markdown-only')) {
      const browser = await launchBrowser();
      try {
        await verifyCityMarkdown(browser, baseUrl, screenshotsDir);
      } finally {
        await browser.close();
      }
      return;
    }
    if (process.argv.includes('--city-copilot-only')) {
      const browser = await launchBrowser();
      try {
        await verifyCityByokIsolated(browser, baseUrl, screenshotsDir);
        await verifyCityMarkdown(browser, baseUrl, screenshotsDir);
        await verifyCityCopilotModes(browser, baseUrl, screenshotsDir);
      } finally {
        await browser.close();
      }
      return;
    }
    if (process.argv.includes('--city-links-only')) {
      const browser = await launchBrowser();
      try {
        await verifyCityEntityLinks(browser, baseUrl, screenshotsDir);
      } finally {
        await browser.close();
      }
      return;
    }
    if (process.argv.includes('--city-nature-only')) {
      const browser = await launchBrowser();
      try {
        await verifyCityNature(browser, baseUrl, screenshotsDir);
      } finally {
        await browser.close();
      }
      return;
    }
    if (process.argv.includes('--city-agent-only')) {
      const browser = await launchBrowser();
      try {
        await verifyCityAgent(browser, baseUrl, screenshotsDir);
        await verifyCityByokIsolated(browser, baseUrl);
      } finally {
        await browser.close();
      }
      return;
    }
    await runWithNetworkRetry('portal', async () => {
      const browser = await launchBrowser();
      try {
        await verifyPortal(browser, baseUrl, screenshotsDir);
      } finally {
        await browser.close();
      }
    });
    for (const spec of DEMO_SPECS) {
      await runWithNetworkRetry(spec.slug, async () => {
        const browser = await launchBrowser();
        try {
          await verifyDemo(browser, baseUrl, spec, screenshotsDir);
        } finally {
          await browser.close();
        }
      });
    }
    await runWithNetworkRetry('city', async () => {
      const browser = await launchBrowser();
      try {
        await verifyCityShowcase(browser, baseUrl, screenshotsDir);
        await verifyCityDemo(browser, baseUrl, screenshotsDir);
        await verifyCityRca(browser, baseUrl, screenshotsDir);
        await verifyCityEntityLinks(browser, baseUrl, screenshotsDir);
        await verifyCityNature(browser, baseUrl, screenshotsDir);
        await verifyCityAgent(browser, baseUrl, screenshotsDir);
      } finally {
        await browser.close();
      }
    });
    await runWithNetworkRetry('city-byok', async () => {
      const browser = await launchBrowser();
      try {
        await verifyCityMarkdown(browser, baseUrl, screenshotsDir);
        await verifyCityCopilotModes(browser, baseUrl, screenshotsDir);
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
