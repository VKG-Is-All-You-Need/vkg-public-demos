import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverDemos } from './build-site.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SITE_DIST_DIR = path.join(REPO_ROOT, 'site-dist');
const MAX_TRACKED_FILE_BYTES = 1_500_000;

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
    if (size > MAX_TRACKED_FILE_BYTES) {
      errors.push(`[hygiene] File exceeds ${MAX_TRACKED_FILE_BYTES} bytes (${size} bytes): ${rel}`);
    }

    scanTextFile(rel, full, errors);
  }
  console.log(`[verify-hygiene] Scanned ${files.length} repository files.`);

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
