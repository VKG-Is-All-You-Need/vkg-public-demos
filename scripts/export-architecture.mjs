import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  ART_SLOTS,
  DIAGRAM_HEIGHT,
  DIAGRAM_WIDTH,
  FORBIDDEN_ARCH_PATTERNS,
} from '../architecture/src/copy.mjs';
import { renderArchitectureSvg } from '../architecture/src/render-svg.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const ARCH_DIR = path.join(REPO_ROOT, 'architecture');
const SRC_ART_DIR = path.join(ARCH_DIR, 'src', 'art');
const RELEASE_DIR = path.join(ARCH_DIR, 'release');
const RUNTIME_DIR = path.join(REPO_ROOT, '.runtime', 'arch-export');
const CHECKSUMS_PATH = path.join(ARCH_DIR, 'checksums.json');

const BASE_NAME = 'vkg-dynamic-ontology-architecture';
const LOCALES = ['zh', 'en'];
const CJK_REGEX = /[\u4e00-\u9fff]/;

const MAX_PNG_BYTES = 3 * 1024 * 1024;
const MAX_SVG_BYTES = 1_500_000;
const MAX_PDF_BYTES = 1_500_000;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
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

function prepareCompressedJpegs() {
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });
  const pyScript = `
import json, os, sys
from PIL import Image

src_dir, out_dir, slots_json = sys.argv[1], sys.argv[2], sys.argv[3]
slots = json.loads(slots_json)
for slot in slots:
    src_path = os.path.join(src_dir, slot['id'] + '.png')
    out_path = os.path.join(out_dir, slot['id'] + '.jpg')
    with Image.open(src_path) as im:
        if im.mode != 'RGB':
            im = im.convert('RGB')
        w, h = im.size
        max_w = int(slot['maxWidth'])
        if w > max_w:
            new_h = max(1, round(h * max_w / w))
            im = im.resize((max_w, new_h), Image.Resampling.LANCZOS)
        # Save sRGB JPEG with ICC/EXIF stripped for small deterministic SVG embedding
        im.save(out_path, format='JPEG', quality=85, optimize=True, progressive=False)
        print(f"[export-arch] compressed {slot['id']}: {w}x{h} -> {im.size[0]}x{im.size[1]} ({os.path.getsize(out_path)} B)")
`;
  execFileSync('python3', ['-c', pyScript, SRC_ART_DIR, RUNTIME_DIR, JSON.stringify(ART_SLOTS)], {
    stdio: 'inherit',
  });

  const dataUris = {};
  for (const slot of ART_SLOTS) {
    const jpgPath = path.join(RUNTIME_DIR, `${slot.id}.jpg`);
    const b64 = fs.readFileSync(jpgPath).toString('base64');
    dataUris[slot.id] = `data:image/jpeg;base64,${b64}`;
  }
  return dataUris;
}

function optimizePng(pngPath) {
  const pyScript = `
import os, sys
from PIL import Image
p = sys.argv[1]
before = os.path.getsize(p)
with Image.open(p) as im:
    assert im.size == (${DIAGRAM_WIDTH * 2}, ${DIAGRAM_HEIGHT * 2}), f"Unexpected PNG size: {im.size}"
    if im.mode not in ('RGB', 'RGBA'):
        im = im.convert('RGB')
    im.save(p, format='PNG', optimize=True, compress_level=9)
after = os.path.getsize(p)
print(f"[export-arch] PNG optimized {os.path.basename(p)}: {before} B -> {after} B (${DIAGRAM_WIDTH * 2}x${DIAGRAM_HEIGHT * 2})")
`;
  execFileSync('python3', ['-c', pyScript, pngPath], { stdio: 'inherit' });
}

function auditPdf(pdfPath, locale) {
  const name = path.basename(pdfPath);
  const infoOut = execFileSync('pdfinfo', [pdfPath], { encoding: 'utf8' });
  const pagesMatch = infoOut.match(/^Pages:\s+(\d+)/m);
  if (!pagesMatch || Number(pagesMatch[1]) !== 1) {
    throw new Error(`${name}: expected 1 page in PDF, got:\n${infoOut}`);
  }

  const fontsOut = execFileSync('pdffonts', [pdfPath], { encoding: 'utf8' });
  const fontLines = fontsOut.trim().split('\n').slice(2);
  console.log(`\n[export-arch] pdffonts ${name}: ${fontLines.length} font entries`);
  console.log(fontsOut.trim().split('\n').slice(0, 12).join('\n'));
  if (fontLines.length > 10) {
    console.log(`... (${fontLines.length - 10} more Type 3 vector glyph font entries)`);
  }
  if (fontLines.length === 0) {
    throw new Error(`${name}: no embedded fonts reported by pdffonts`);
  }
  if (locale === 'en') {
    const hasNoto = fontLines.some((line) => /NotoSans/i.test(line) && /TrueType/i.test(line));
    if (!hasNoto) {
      throw new Error(`${name}: expected embedded NotoSans TrueType font subset in EN pdffonts output`);
    }
  }
  for (const line of fontLines) {
    const parts = line.trim().split(/\s+/);
    // Format: name type encoding emb sub uni object ID (last 5 columns: emb sub uni obj gen)
    const emb = parts[parts.length - 5];
    const uni = parts[parts.length - 3];
    if (emb !== 'yes' || uni !== 'yes') {
      throw new Error(`${name}: font missing embedding or ToUnicode CMap in PDF: ${line}`);
    }
  }

  const imagesOut = execFileSync('pdfimages', ['-list', pdfPath], { encoding: 'utf8' });
  console.log(`[export-arch] pdfimages ${name}:\n${imagesOut.trim()}`);
  const imageRows = imagesOut
    .trim()
    .split('\n')
    .slice(2)
    .filter((l) => l.trim().length > 0);
  if (imageRows.length !== ART_SLOTS.length) {
    throw new Error(
      `${name}: expected ${ART_SLOTS.length} embedded images in PDF, got ${imageRows.length}`,
    );
  }

  const textOut = execFileSync('pdftotext', [pdfPath, '-'], { encoding: 'utf8' });
  const expectedPhrase =
    locale === 'zh'
      ? '基于虚拟知识图谱的动态本体系统'
      : 'Dynamic Ontology System over Virtual Knowledge Graphs';
  if (!textOut.includes(expectedPhrase)) {
    throw new Error(`${name}: pdftotext missing expected title "${expectedPhrase}"`);
  }
  for (const pat of FORBIDDEN_ARCH_PATTERNS) {
    if (pat.test(textOut)) {
      throw new Error(`${name}: pdftotext matched forbidden pattern ${pat}`);
    }
  }
  if (locale === 'en' && CJK_REGEX.test(textOut)) {
    throw new Error(`${name}: pdftotext detected unexpected CJK text in EN PDF`);
  }
  if (locale === 'en' && textOut.includes('\u2014')) {
    throw new Error(`${name}: pdftotext contains forbidden em-dash in EN PDF`);
  }
  console.log(`[export-arch] pdftotext ${name}: OK (${textOut.trim().length} chars extracted)`);
}

async function renderPdfAndPng(browser, svgText, locale) {
  const pngPath = path.join(RELEASE_DIR, `${BASE_NAME}-${locale}.png`);
  const pdfPath = path.join(RELEASE_DIR, `${BASE_NAME}-${locale}.pdf`);
  const htmlPath = path.join(RUNTIME_DIR, `render-${locale}.html`);

  const html = `<!DOCTYPE html>
<html lang="${locale === 'en' ? 'en' : 'zh-CN'}">
<head>
<meta charset="UTF-8" />
<style>
  @page { size: ${DIAGRAM_WIDTH}px ${DIAGRAM_HEIGHT}px; margin: 0; }
  html, body {
    margin: 0;
    padding: 0;
    width: ${DIAGRAM_WIDTH}px;
    height: ${DIAGRAM_HEIGHT}px;
    overflow: hidden;
    background: #FFFFFF;
  }
  svg { display: block; width: ${DIAGRAM_WIDTH}px; height: ${DIAGRAM_HEIGHT}px; }
</style>
</head>
<body>
${svgText.replace(/^<\?xml[^>]*\?>\s*/i, '')}
</body>
</html>`;
  fs.writeFileSync(htmlPath, html, 'utf8');

  const context = await browser.newContext({
    viewport: { width: DIAGRAM_WIDTH, height: DIAGRAM_HEIGHT },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();

  try {
    await page.goto(`file://${htmlPath}`, { waitUntil: 'load', timeout: 30_000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      const imgs = Array.from(document.querySelectorAll('svg image'));
      await Promise.all(
        imgs.map(
          (img) =>
            new Promise((resolve) => {
              if (img.getBoundingClientRect().width > 0) {
                resolve();
                return;
              }
              img.addEventListener('load', resolve, { once: true });
              img.addEventListener('error', resolve, { once: true });
              setTimeout(resolve, 1000);
            }),
        ),
      );
    });

    // Automated SVG text bounding-box containment audit
    const bboxIssues = await page.evaluate(
      ({ w, h }) => {
        const issues = [];
        const texts = Array.from(document.querySelectorAll('svg text'));
        for (const t of texts) {
          const b = t.getBBox();
          const content = (t.textContent || '').trim();
          if (b.x < 0 || b.y < 0 || b.x + b.width > w || b.y + b.height > h) {
            issues.push(`Canvas overflow "${content}": x=${b.x.toFixed(1)}..${(b.x + b.width).toFixed(1)}, y=${b.y.toFixed(1)}..${(b.y + b.height).toFixed(1)}`);
          }
        }
        // Check every <g data-box="1"> contains all its <text> descendants
        for (const box of document.querySelectorAll('svg g[data-box="1"]')) {
          const r = box.querySelector('rect');
          if (!r) continue;
          const rx = Number(r.getAttribute('x'));
          const ry = Number(r.getAttribute('y'));
          const rw = Number(r.getAttribute('width'));
          const rh = Number(r.getAttribute('height'));
          if (![rx, ry, rw, rh].every(Number.isFinite)) continue;
          for (const t of box.querySelectorAll('text')) {
            const b = t.getBBox();
            const content = (t.textContent || '').trim();
            if (b.x < rx + 1 || b.x + b.width > rx + rw - 1 || b.y < ry || b.y + b.height > ry + rh) {
              issues.push(`Box overflow "${content}": text=${b.x.toFixed(1)}..${(b.x + b.width).toFixed(1)}, y=${b.y.toFixed(1)}..${(b.y + b.height).toFixed(1)} vs rect=${rx}..${rx + rw}, ${ry}..${ry + rh}`);
            }
          }
        }
        const checkNonOverlap = (leftEls, rightEls, label) => {
          for (const l of leftEls) {
            const lb = l.getBBox();
            for (const r of rightEls) {
              const rb = r.getBBox();
              const sameRow = Math.min(lb.y + lb.height, rb.y + rb.height) > Math.max(lb.y, rb.y);
              const xCollide = lb.x + lb.width > rb.x - 4 && lb.x < rb.x + rb.width;
              if (sameRow && xCollide) {
                issues.push(`${label} collision "${(l.textContent || '').trim()}" (${(lb.x + lb.width).toFixed(1)}) vs "${(r.textContent || '').trim()}" (${rb.x.toFixed(1)})`);
              }
            }
          }
        };
        checkNonOverlap(
          document.querySelectorAll('svg text[data-card-title]'),
          document.querySelectorAll('svg rect[data-card-badge]'),
          'Card title/badge',
        );
        checkNonOverlap(
          document.querySelectorAll('svg text[data-zone-title]'),
          document.querySelectorAll('svg rect[data-zone-badge]'),
          'Zone title/badge',
        );
        checkNonOverlap(
          document.querySelectorAll('svg text[data-row-left]'),
          document.querySelectorAll('svg text[data-row-right]'),
          'Row left/right',
        );
        for (const name of ['virtual', 'tool']) {
          const arrowEl = document.querySelector(`svg path[data-bidir-arrow="${name}"]`);
          const labelEl = document.querySelector(`svg g[data-bidir-label="${name}"]`);
          if (!arrowEl || !labelEl) {
            issues.push(`Missing bidirectional arrow/label for "${name}"`);
            continue;
          }
          const ab = arrowEl.getBBox();
          const lb = labelEl.getBBox();
          const leftClear = lb.x - ab.x;
          const rightClear = (ab.x + ab.width) - (lb.x + lb.width);
          if (leftClear < 25 || rightClear < 25) {
            issues.push(`Bidirectional arrow "${name}" shaft clearance < 25px: left=${leftClear.toFixed(1)}, right=${rightClear.toFixed(1)}`);
          }
        }
        return { textCount: texts.length, issues };
      },
      { w: DIAGRAM_WIDTH, h: DIAGRAM_HEIGHT },
    );

    if (bboxIssues.issues.length > 0) {
      throw new Error(`SVG bbox issues (${locale}):\n${bboxIssues.issues.join('\n')}`);
    }
    console.log(`[export-arch] ${locale} SVG text bbox audit passed (${bboxIssues.textCount} text elements)`);

    await page.screenshot({ path: pngPath, fullPage: false, type: 'png' });
    optimizePng(pngPath);

    await page.pdf({
      path: pdfPath,
      width: `${DIAGRAM_WIDTH}px`,
      height: `${DIAGRAM_HEIGHT}px`,
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
      pageRanges: '1',
    });
  } finally {
    await context.close();
  }
}

async function main() {
  for (const slot of ART_SLOTS) {
    const src = path.join(SRC_ART_DIR, `${slot.id}.png`);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing source illustration: ${src}`);
    }
  }

  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });

  const artDataUris = prepareCompressedJpegs();
  const executablePath = resolveChromiumExecutable();
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ['--disable-background-networking', '--font-render-hinting=none'],
  });

  try {
    for (const locale of LOCALES) {
      const svgText = renderArchitectureSvg(locale, artDataUris);
      for (const pat of FORBIDDEN_ARCH_PATTERNS) {
        if (pat.test(svgText)) {
          throw new Error(`${locale} architecture SVG matched forbidden pattern ${pat}`);
        }
      }
      if (locale === 'en' && CJK_REGEX.test(svgText)) {
        throw new Error('English architecture SVG contains CJK characters');
      }
      if (locale === 'en' && svgText.includes('\u2014')) {
        throw new Error('English architecture SVG contains forbidden em-dash');
      }
      const svgPath = path.join(RELEASE_DIR, `${BASE_NAME}-${locale}.svg`);
      fs.writeFileSync(svgPath, svgText, 'utf8');
      await renderPdfAndPng(browser, svgText, locale);
      auditPdf(path.join(RELEASE_DIR, `${BASE_NAME}-${locale}.pdf`), locale);
    }
  } finally {
    await browser.close();
  }

  // Enforce file size budgets and write checksums.json
  let totalReleaseBytes = 0;
  const releaseMeta = {};
  for (const locale of LOCALES) {
    const svgRel = `architecture/release/${BASE_NAME}-${locale}.svg`;
    const pngRel = `architecture/release/${BASE_NAME}-${locale}.png`;
    const pdfRel = `architecture/release/${BASE_NAME}-${locale}.pdf`;
    const checks = [
      { rel: svgRel, cap: MAX_SVG_BYTES },
      { rel: pngRel, cap: MAX_PNG_BYTES },
      { rel: pdfRel, cap: MAX_PDF_BYTES },
    ];
    for (const { rel, cap } of checks) {
      const full = path.join(REPO_ROOT, rel);
      const size = fs.statSync(full).size;
      totalReleaseBytes += size;
      if (size > cap) {
        throw new Error(`${rel} exceeds byte budget (${size} > ${cap})`);
      }
      releaseMeta[rel] = { sha256: sha256File(full), bytes: size };
      console.log(`[export-arch] ${rel}: ${size} B (sha256=${releaseMeta[rel].sha256.slice(0, 12)}...)`);
    }
  }
  if (totalReleaseBytes > MAX_TOTAL_BYTES) {
    throw new Error(`Combined release assets exceed ${MAX_TOTAL_BYTES} B (${totalReleaseBytes} B)`);
  }

  const sourceArtMeta = {};
  for (const slot of ART_SLOTS) {
    const rel = `architecture/src/art/${slot.id}.png`;
    const full = path.join(REPO_ROOT, rel);
    sourceArtMeta[rel] = { sha256: sha256File(full), bytes: fs.statSync(full).size };
  }

  const sourceScriptsMeta = {};
  for (const rel of [
    'architecture/src/copy.mjs',
    'architecture/src/render-svg.mjs',
    'scripts/export-architecture.mjs',
  ]) {
    const full = path.join(REPO_ROOT, rel);
    sourceScriptsMeta[rel] = { sha256: sha256File(full), bytes: fs.statSync(full).size };
  }

  const checksums = {
    schemaVersion: 1,
    dimensions: { svg: [DIAGRAM_WIDTH, DIAGRAM_HEIGHT], png: [DIAGRAM_WIDTH * 2, DIAGRAM_HEIGHT * 2] },
    sourceArt: sourceArtMeta,
    sourceScripts: sourceScriptsMeta,
    release: releaseMeta,
  };
  fs.writeFileSync(CHECKSUMS_PATH, JSON.stringify(checksums, null, 2) + '\n', 'utf8');
  console.log(`[export-arch] Updated ${CHECKSUMS_PATH} (total release=${totalReleaseBytes} B)`);

  fs.rmSync(RUNTIME_DIR, { recursive: true, force: true });
}

main().catch((err) => {
  console.error('[export-arch] FAILED:', err);
  process.exit(1);
});
