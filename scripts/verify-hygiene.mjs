import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ARCHITECTURE_BASE_NAME,
  ARCHITECTURE_RELEASE_DIR,
  ARCHITECTURE_RELEASE_FILES,
  discoverDemos,
} from './build-site.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITE_DIST_DIR = path.join(REPO_ROOT, 'site-dist');
const MAX_TRACKED_FILE_BYTES = 1_500_000;
const MAX_ARCH_PNG_BYTES = 3 * 1024 * 1024;
const MAX_ARCH_TOTAL_BYTES = 12 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CJK_REGEX = /[\u4e00-\u9fff]/;

const NAMED_FILE_BYTE_CAPS = new Map([
  [`architecture/release/${ARCHITECTURE_BASE_NAME}-zh.png`, MAX_ARCH_PNG_BYTES],
  [`architecture/release/${ARCHITECTURE_BASE_NAME}-en.png`, MAX_ARCH_PNG_BYTES],
]);

const BINARY_EXTS = new Set([
  '.wasm',
  '.data',
  '.gz',
  '.pgext',
  '.woff',
  '.woff2',
  '.aasx',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.glb',
  '.ico',
  '.pdf',
]);

// Build patterns dynamically so this script does not trigger false positives on itself.
const FORBIDDEN_TEXT_RULES = [
  { name: 'internal 10.201.x.x IP', regex: new RegExp('10' + '\\.201\\.\\d+\\.\\d+') },
  { name: 'private 192.168.x.x IP', regex: new RegExp('192' + '\\.168\\.\\d+\\.\\d+') },
  { name: 'private 172.16-31.x.x IP', regex: new RegExp('172' + '\\.(?:1[6-9]|2\\d|3[01])\\.\\d+\\.\\d+') },
  { name: 'local mount path', regex: new RegExp(['/mnt', '/data1'].join('')) },
  { name: 'local home path', regex: new RegExp(['/home', '/renlin'].join('')) },
  { name: 'internal hostname', regex: new RegExp(['xiao', '-cpu'].join(''), 'i') },
  { name: 'internal presentation copy', regex: new RegExp(['面向公司', '领导'].join('')) },
  { name: 'internal report phrasing', regex: new RegExp(['公司领导', '汇报'].join('')) },
  { name: 'GitHub token', regex: new RegExp(['gh', '[po]_[A-Za-z0-9]{20,}'].join('')) },
  { name: 'GitHub PAT', regex: new RegExp(['github_', 'pat_[A-Za-z0-9_]{20,}'].join('')) },
  { name: 'AWS access key', regex: new RegExp(['AK', 'IA[0-9A-Z]{16}'].join('')) },
  { name: 'Private key block', regex: new RegExp(['-----BEGIN ', '(?:RSA |OPENSSH |EC )?PRIVATE KEY-----'].join('')) },
];

const FORBIDDEN_ARCH_RULES = [
  { name: 'old dual-path zh', regex: new RegExp(['双', '路'].join('')) },
  { name: 'old dual-path en', regex: new RegExp(['Dual', '-Path'].join(''), 'i') },
  { name: 'old five-ring zh', regex: new RegExp(['五', '环'].join('')) },
  { name: 'old guardrail zh', regex: new RegExp(['护', '栏'].join('')) },
  { name: 'old guardrail en', regex: new RegExp(['Guard', 'rail'].join(''), 'i') },
  { name: 'old smart-city zh', regex: new RegExp(['智慧', '城市'].join('')) },
  { name: 'old param-sql zh', regex: new RegExp(['参数化', '\\s*SQL'].join(''), 'i') },
  { name: 'old circled numbers', regex: new RegExp('[\u2460-\u2464]') },
];

const FORBIDDEN_PATH_PREFIXES = ['node_modules/', 'site-dist/', '.runtime/'];
const FORBIDDEN_PATH_SUFFIXES = ['.log', '.pid'];
const FORBIDDEN_EXACT_NAMES = new Set(['.env', '.env.local', '.DS_Store']);

function listTrackedFiles() {
  const raw = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  return raw.split('\0').filter(Boolean);
}

function walkDir(dir, prefix = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkDir(full, rel));
    } else if (entry.isFile()) {
      out.push({ rel, full });
    }
  }
  return out;
}

function scanTextFile(relLabel, fullPath, errors) {
  const ext = path.extname(fullPath).toLowerCase();
  if (BINARY_EXTS.has(ext)) return;
  const buf = fs.readFileSync(fullPath);
  if (buf.includes(0)) return;
  const text = buf.toString('utf8');
  for (const rule of FORBIDDEN_TEXT_RULES) {
    const match = text.match(rule.regex);
    if (match) {
      errors.push(`[hygiene] ${relLabel}: matched ${rule.name} (${match[0].slice(0, 40)})`);
    }
  }
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function verifySvgIntegrity(rel, buf, errors) {
  const text = buf.toString('utf8');
  if (text.startsWith('version https://git-lfs.github.com/spec/v1')) {
    errors.push(`[hygiene] ${rel}: Git LFS pointer stub found instead of SVG artifact`);
    return;
  }
  const svgTagMatch = text.match(/<svg\b[^>]*>/i);
  if (!svgTagMatch) {
    errors.push(`[hygiene] ${rel}: missing root <svg> element`);
    return;
  }
  if (!/viewBox=["']0 0 1600 900["']/.test(svgTagMatch[0])) {
    errors.push(`[hygiene] ${rel}: expected viewBox="0 0 1600 900" on <svg>`);
  }
  if (/<script\b/i.test(text)) {
    errors.push(`[hygiene] ${rel}: forbidden <script> element inside SVG`);
  }
  if (/<foreignObject\b/i.test(text)) {
    errors.push(`[hygiene] ${rel}: forbidden <foreignObject> element inside SVG`);
  }
  if (/file:\/\//i.test(text)) {
    errors.push(`[hygiene] ${rel}: forbidden file:// URI inside SVG`);
  }
  const strippedXmlns = text.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '');
  if (/https?:\/\//i.test(strippedXmlns)) {
    errors.push(`[hygiene] ${rel}: forbidden external http(s):// reference inside SVG`);
  }
  for (const m of text.matchAll(/url\(([^)]+)\)/g)) {
    if (!/^#[-A-Za-z0-9_:]+$/.test(m[1].trim())) {
      errors.push(`[hygiene] ${rel}: forbidden non-fragment url(${m[1]}) inside SVG`);
    }
  }
  let inlineImages = 0;
  for (const m of text.matchAll(/\b(?:xlink:)?href="([^"]*)"/g)) {
    const val = m[1];
    if (val.startsWith('#')) continue;
    if (/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(val)) {
      inlineImages += 1;
      continue;
    }
    errors.push(`[hygiene] ${rel}: forbidden href="${val.slice(0, 60)}" inside SVG`);
  }
  if (inlineImages !== 2) {
    errors.push(`[hygiene] ${rel}: expected 2 inline data:image/ assets, found ${inlineImages}`);
  }
  for (const rule of FORBIDDEN_ARCH_RULES) {
    const match = text.match(rule.regex);
    if (match) {
      errors.push(`[hygiene] ${rel}: matched forbidden architecture term (${rule.name}: ${match[0]})`);
    }
  }
  if (rel.endsWith('-en.svg') && CJK_REGEX.test(text)) {
    errors.push(`[hygiene] ${rel}: English SVG contains untranslated CJK characters`);
  }
  if (rel.endsWith('-en.svg') && text.includes('\u2014')) {
    errors.push(`[hygiene] ${rel}: English SVG contains forbidden em-dash`);
  }
}

function verifyArchitectureArtifacts(errors) {
  const checksumsPath = path.join(REPO_ROOT, 'architecture', 'checksums.json');
  if (!fs.existsSync(checksumsPath)) {
    errors.push('[hygiene] missing architecture/checksums.json');
    return;
  }

  let checksums;
  try {
    checksums = JSON.parse(fs.readFileSync(checksumsPath, 'utf8'));
  } catch (err) {
    errors.push(`[hygiene] invalid JSON in architecture/checksums.json: ${err.message}`);
    return;
  }

  const svgDims = checksums.dimensions?.svg;
  const pngDims = checksums.dimensions?.png;
  if (!Array.isArray(svgDims) || svgDims[0] !== 1600 || svgDims[1] !== 900) {
    errors.push(`[hygiene] architecture/checksums.json dimensions.svg must be [1600, 900], got ${JSON.stringify(svgDims)}`);
  }
  if (!Array.isArray(pngDims) || pngDims[0] !== 3200 || pngDims[1] !== 1800) {
    errors.push(`[hygiene] architecture/checksums.json dimensions.png must be [3200, 1800], got ${JSON.stringify(pngDims)}`);
  }

  const requiredArtSlots = ['ontology', 'hitl'];
  for (const slot of requiredArtSlots) {
    const rel = `architecture/src/art/${slot}.png`;
    if (!checksums.sourceArt?.[rel]) {
      errors.push(`[hygiene] architecture/checksums.json missing sourceArt entry for ${rel}`);
    }
  }

  const allChecksumSections = [
    ...(Object.entries(checksums.sourceArt || {})),
    ...(Object.entries(checksums.sourceScripts || {})),
    ...(Object.entries(checksums.release || {})),
  ];
  for (const [rel, meta] of allChecksumSections) {
    const full = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(full)) {
      errors.push(`[hygiene] architecture/checksums.json references missing file: ${rel}`);
      continue;
    }
    const buf = fs.readFileSync(full);
    if (buf.length !== meta.bytes) {
      errors.push(`[hygiene] checksum byte mismatch for ${rel}: expected ${meta.bytes}, got ${buf.length}`);
    }
    const digest = sha256Buffer(buf);
    if (digest !== meta.sha256) {
      errors.push(`[hygiene] checksum sha256 mismatch for ${rel}: expected ${meta.sha256}, got ${digest}`);
    }
  }

  let totalReleaseBytes = 0;
  for (const filename of ARCHITECTURE_RELEASE_FILES) {
    const rel = `architecture/release/${filename}`;
    const full = path.join(ARCHITECTURE_RELEASE_DIR, filename);
    if (!checksums.release?.[rel]) {
      errors.push(`[hygiene] architecture/checksums.json missing release entry for ${rel}`);
    }
    if (!fs.existsSync(full)) {
      errors.push(`[hygiene] missing required architecture release artifact: ${rel}`);
      continue;
    }
    const buf = fs.readFileSync(full);
    totalReleaseBytes += buf.length;
    if (buf.subarray(0, 40).toString('utf8').startsWith('version https://git-lfs.github.com/spec/v1')) {
      errors.push(`[hygiene] ${rel}: Git LFS pointer stub found`);
      continue;
    }

    if (filename.endsWith('.png')) {
      if (buf.length > MAX_ARCH_PNG_BYTES) {
        errors.push(`[hygiene] ${rel}: exceeds PNG budget (${buf.length} > ${MAX_ARCH_PNG_BYTES})`);
      }
      if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
        errors.push(`[hygiene] ${rel}: invalid 8-byte PNG signature`);
      } else if (buf.length >= 24) {
        const w = buf.readUInt32BE(16);
        const h = buf.readUInt32BE(20);
        if (w !== 3200 || h !== 1800) {
          errors.push(`[hygiene] ${rel}: expected 3200x1800 PNG, got ${w}x${h}`);
        }
      }
    } else if (filename.endsWith('.pdf')) {
      if (buf.length > MAX_TRACKED_FILE_BYTES) {
        errors.push(`[hygiene] ${rel}: exceeds PDF budget (${buf.length} > ${MAX_TRACKED_FILE_BYTES})`);
      }
      if (buf.subarray(0, 5).toString('ascii') !== '%PDF-') {
        errors.push(`[hygiene] ${rel}: missing %PDF- header`);
      }
    } else if (filename.endsWith('.svg')) {
      if (buf.length > MAX_TRACKED_FILE_BYTES) {
        errors.push(`[hygiene] ${rel}: exceeds SVG budget (${buf.length} > ${MAX_TRACKED_FILE_BYTES})`);
      }
      verifySvgIntegrity(rel, buf, errors);
    }
  }

  if (totalReleaseBytes > MAX_ARCH_TOTAL_BYTES) {
    errors.push(`[hygiene] Combined architecture/release/ size exceeds ${MAX_ARCH_TOTAL_BYTES} B (${totalReleaseBytes} B)`);
  }
  console.log(`[verify-hygiene] Verified ${ARCHITECTURE_RELEASE_FILES.length} architecture release artifacts (${totalReleaseBytes} B).`);
}

function main() {
  const errors = [];

  // 1. Validate demo manifests (bilingual i18n.zh & i18n.en + legacy derived checks)
  const demos = discoverDemos();
  for (const demo of demos) {
    for (const loc of ['zh', 'en']) {
      const block = demo.i18n?.[loc];
      if (!block) {
        errors.push(`[hygiene] demos/${demo.slug}/demo.json missing i18n.${loc}`);
        continue;
      }
      for (const field of ['title', 'subtitle', 'domain', 'description']) {
        if (typeof block[field] !== 'string' || block[field].trim().length === 0) {
          errors.push(`[hygiene] demos/${demo.slug}/demo.json i18n.${loc}.${field} is empty`);
        }
      }
      for (const arrField of ['tags', 'engines', 'highlights']) {
        if (
          !Array.isArray(block[arrField]) ||
          block[arrField].length === 0 ||
          block[arrField].some((item) => typeof item !== 'string' || item.trim().length === 0)
        ) {
          errors.push(`[hygiene] demos/${demo.slug}/demo.json i18n.${loc}.${arrField} invalid`);
        }
      }
    }
  }
  console.log(`[verify-hygiene] Validated ${demos.length} bilingual demo.json manifests.`);

  // 2. Scan git-tracked & unignored workspace files
  const files = listTrackedFiles();
  for (const rel of files) {
    const full = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) continue;

    if (
      FORBIDDEN_PATH_PREFIXES.some((p) => rel.startsWith(p) || rel.includes(`/${p}`)) ||
      FORBIDDEN_PATH_SUFFIXES.some((s) => rel.endsWith(s)) ||
      rel.includes('/dist/') ||
      rel.startsWith('dist/') ||
      FORBIDDEN_EXACT_NAMES.has(path.basename(rel))
    ) {
      errors.push(`[hygiene] Forbidden tracked/unignored artifact path: ${rel}`);
      continue;
    }

    const size = fs.statSync(full).size;
    const sizeCap = NAMED_FILE_BYTE_CAPS.get(rel) ?? MAX_TRACKED_FILE_BYTES;
    if (size > sizeCap) {
      errors.push(`[hygiene] File exceeds ${sizeCap} bytes (${size} bytes): ${rel}`);
    }

    scanTextFile(rel, full, errors);
  }
  console.log(`[verify-hygiene] Scanned ${files.length} repository files.`);

  verifyArchitectureArtifacts(errors);

  // 3. Scan site-dist/ if built
  if (fs.existsSync(SITE_DIST_DIR)) {
    const nojekyll = path.join(SITE_DIST_DIR, '.nojekyll');
    const portalIndex = path.join(SITE_DIST_DIR, 'index.html');
    const portalI18n = path.join(SITE_DIST_DIR, 'vkg-i18n.js');
    if (!fs.existsSync(nojekyll)) {
      errors.push('[hygiene] site-dist/.nojekyll is missing');
    }
    if (!fs.existsSync(portalIndex)) {
      errors.push('[hygiene] site-dist/index.html is missing');
    } else {
      const portalHtml = fs.readFileSync(portalIndex, 'utf8');
      if (/(?:src|href)=["']\/(?!\/)/.test(portalHtml)) {
        errors.push('[hygiene] site-dist/index.html contains root-absolute src/href path');
      }
      if (/<(?:script|link)[^>]+(?:src|href)=["']https?:\/\//i.test(portalHtml)) {
        errors.push('[hygiene] site-dist/index.html contains external CDN script/link');
      }
      const archSectionMatch = portalHtml.match(/<section[^>]+id=["']architecture-overview["'][\s\S]*?<\/section>/);
      if (!archSectionMatch) {
        errors.push('[hygiene] site-dist/index.html missing #architecture-overview section');
      } else {
        for (const rule of FORBIDDEN_ARCH_RULES) {
          const m = archSectionMatch[0].match(rule.regex);
          if (m) {
            errors.push(`[hygiene] site-dist/index.html #architecture-overview matched ${rule.name} (${m[0]})`);
          }
        }
      }
      const portalDataMatch = portalHtml.match(/<script id="vkg-portal-data" type="application\/json">([\s\S]*?)<\/script>/);
      if (portalDataMatch) {
        try {
          const portalData = JSON.parse(portalDataMatch[1]);
          for (const loc of ['zh', 'en']) {
            const locCopy = portalData.copy?.[loc] || {};
            const archFields = [
              locCopy.archSectionTitle,
              locCopy.archSectionSubtitle,
              locCopy.archPreviewTitle,
              locCopy.archPreviewAlt,
              locCopy.archCaption,
              locCopy.archFormatHint,
            ]
              .filter(Boolean)
              .join('\n');
            for (const rule of FORBIDDEN_ARCH_RULES) {
              const m = archFields.match(rule.regex);
              if (m) {
                errors.push(`[hygiene] site-dist/index.html ${loc} arch copy matched ${rule.name} (${m[0]})`);
              }
            }
            if (loc === 'en' && archFields.includes('\u2014')) {
              errors.push('[hygiene] site-dist/index.html en arch copy contains forbidden em-dash');
            }
          }
        } catch (err) {
          errors.push(`[hygiene] site-dist/index.html invalid #vkg-portal-data JSON: ${err.message}`);
        }
      }
    }
    if (!fs.existsSync(portalI18n)) {
      errors.push('[hygiene] site-dist/vkg-i18n.js is missing');
    }

    for (const demo of demos) {
      const demoHtmlPath = path.join(SITE_DIST_DIR, demo.slug, 'index.html');
      if (!fs.existsSync(demoHtmlPath)) {
        errors.push(`[hygiene] site-dist/${demo.slug}/index.html is missing`);
        continue;
      }
      const html = fs.readFileSync(demoHtmlPath, 'utf8');
      if (/(?:src|href)=["']\/(?!\/)/.test(html)) {
        errors.push(`[hygiene] site-dist/${demo.slug}/index.html contains root-absolute src/href path`);
      }
      if (/<(?:script|link)[^>]+(?:src|href)=["']https?:\/\//i.test(html)) {
        errors.push(`[hygiene] site-dist/${demo.slug}/index.html contains external CDN script/link`);
      }
    }

    for (const filename of ARCHITECTURE_RELEASE_FILES) {
      const relFile = path.join(ARCHITECTURE_RELEASE_DIR, filename);
      const distFile = path.join(SITE_DIST_DIR, 'architecture', filename);
      if (!fs.existsSync(distFile)) {
        errors.push(`[hygiene] site-dist/architecture/${filename} is missing`);
        continue;
      }
      if (fs.existsSync(relFile)) {
        const relBuf = fs.readFileSync(relFile);
        const distBuf = fs.readFileSync(distFile);
        if (Buffer.compare(relBuf, distBuf) !== 0) {
          errors.push(`[hygiene] site-dist/architecture/${filename} differs from architecture/release/${filename}`);
        }
      }
    }

    const siteFiles = walkDir(SITE_DIST_DIR);
    for (const { rel, full } of siteFiles) {
      scanTextFile(`site-dist/${rel}`, full, errors);
    }
    console.log(`[verify-hygiene] Scanned ${siteFiles.length} built site-dist files.`);
  }

  if (errors.length > 0) {
    for (const err of errors) {
      console.error(err);
    }
    process.exit(1);
  }

  console.log('[verify-hygiene] ALL CHECKS PASSED.');
}

main();
