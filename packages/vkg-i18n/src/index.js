export const DEFAULT_LOCALE = 'zh';
export const SUPPORTED_LOCALES = Object.freeze(['zh', 'en']);
export const STORAGE_KEY = 'vkg-public-demos-lang';
export const LEGACY_CITY_KEY = 'vkg-city-lang';
export const LANG_QUERY_PARAM = 'lang';

export const COMMON_STRINGS = Object.freeze({
  zh: Object.freeze({
    portalBackLabel: '← 全部演示',
    portalBackTitle: '返回全部工业演示门户',
    toggleLabel: '中文 · EN',
    toggleAriaLabel: '切换为英文界面',
    themeDark: '深色主题',
    themeLight: '浅色主题',
  }),
  en: Object.freeze({
    portalBackLabel: '← All Demos',
    portalBackTitle: 'Back to all industrial demos portal',
    toggleLabel: 'EN · 中文',
    toggleAriaLabel: 'Switch interface to Simplified Chinese',
    themeDark: 'Theme: Dark',
    themeLight: 'Theme: Light',
  }),
});

const CJK_REGEX = /[\u4e00-\u9fff]/;

export function isLocale(value) {
  return value === 'zh' || value === 'en';
}

export function parseLocale(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return isLocale(normalized) ? normalized : null;
}

export function toHtmlLang(locale) {
  return parseLocale(locale) === 'en' ? 'en' : 'zh-CN';
}

function safeStorageGet(storage, key) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(storage, key, value) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function getDefaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function getDefaultSearch() {
  try {
    return typeof window !== 'undefined' && window.location ? window.location.search : '';
  } catch {
    return '';
  }
}

/**
 * Resolve initial locale with strict priority:
 * 1. Valid URL ?lang=zh|en (persisted to STORAGE_KEY when available)
 * 2. localStorage[STORAGE_KEY]
 * 3. One-time migration from localStorage[LEGACY_CITY_KEY] -> STORAGE_KEY
 * 4. Fallback / DEFAULT_LOCALE ('zh')
 */
export function resolveInitialLocale(options = {}) {
  const search = options.search !== undefined ? options.search : getDefaultSearch();
  const storage = 'storage' in options ? options.storage : getDefaultStorage();

  if (search) {
    try {
      const urlParam = new URLSearchParams(search).get(LANG_QUERY_PARAM);
      const urlLocale = parseLocale(urlParam);
      if (urlLocale) {
        safeStorageSet(storage, STORAGE_KEY, urlLocale);
        return urlLocale;
      }
    } catch {
      // Ignore malformed search query
    }
  }

  const saved = parseLocale(safeStorageGet(storage, STORAGE_KEY));
  if (saved) {
    return saved;
  }

  const legacy = parseLocale(safeStorageGet(storage, LEGACY_CITY_KEY));
  if (legacy) {
    safeStorageSet(storage, STORAGE_KEY, legacy);
    return legacy;
  }

  const fallback = parseLocale(options.fallback);
  return fallback ?? DEFAULT_LOCALE;
}

export function syncDocumentLocale(locale, options = {}) {
  const normalized = parseLocale(locale) ?? DEFAULT_LOCALE;
  if (typeof document === 'undefined') return;
  if (document.documentElement) {
    document.documentElement.lang = toHtmlLang(normalized);
  }
  if (typeof options.title === 'string') {
    document.title = options.title;
  }
}

export function syncUrlLocale(locale) {
  const normalized = parseLocale(locale) ?? DEFAULT_LOCALE;
  if (
    typeof window === 'undefined' ||
    !window.location ||
    !window.history ||
    typeof window.history.replaceState !== 'function'
  ) {
    return;
  }
  try {
    const loc = window.location;
    const rawHref =
      typeof loc.href === 'string' && loc.href.length > 0
        ? loc.href
        : `${loc.pathname || '/'}${loc.search || ''}${loc.hash || ''}`;
    const url = new URL(rawHref, 'http://localhost');
    url.searchParams.set(LANG_QUERY_PARAM, normalized);
    const nextRelativeUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, '', nextRelativeUrl);
  } catch {
    // Ignore restricted history API contexts
  }
}

let initialized = false;
let currentLocale = DEFAULT_LOCALE;
const listeners = new Set();
let storageListenerAttached = false;

function notifyListeners() {
  for (const listener of [...listeners]) {
    try {
      listener(currentLocale);
    } catch {
      // Isolate listener errors
    }
  }
}

function handleStorageEvent(event) {
  if (!event || event.key !== STORAGE_KEY) return;
  const next = parseLocale(event.newValue);
  if (!next || next === currentLocale) return;
  currentLocale = next;
  syncDocumentLocale(next);
  notifyListeners();
}

function ensureStorageListener() {
  if (
    storageListenerAttached ||
    typeof window === 'undefined' ||
    typeof window.addEventListener !== 'function'
  ) {
    return;
  }
  try {
    window.addEventListener('storage', handleStorageEvent);
    storageListenerAttached = true;
  } catch {
    // Ignore non-standard window environments
  }
}

function ensureInitialized() {
  if (!initialized) {
    currentLocale = resolveInitialLocale();
    initialized = true;
  }
  ensureStorageListener();
}

export function initLocale(options = {}) {
  ensureInitialized();
  if (options.syncDocument !== false) {
    syncDocumentLocale(
      currentLocale,
      options.title !== undefined ? { title: options.title } : undefined,
    );
  }
  if (options.syncUrl === true) {
    syncUrlLocale(currentLocale);
  }
  return currentLocale;
}

export function getLocale() {
  ensureInitialized();
  return currentLocale;
}

export function getServerLocale() {
  return DEFAULT_LOCALE;
}

export function setLocale(next, options = {}) {
  ensureInitialized();
  const parsed = parseLocale(next);
  if (!parsed) return currentLocale;

  const changed = parsed !== currentLocale;
  currentLocale = parsed;

  if (options.persist !== false) {
    safeStorageSet(getDefaultStorage(), STORAGE_KEY, parsed);
  }
  if (options.syncDocument !== false) {
    syncDocumentLocale(
      parsed,
      options.title !== undefined ? { title: options.title } : undefined,
    );
  }
  if (options.syncUrl !== false) {
    syncUrlLocale(parsed);
  }
  if (changed) {
    notifyListeners();
  }
  return currentLocale;
}

export function toggleLocale(options = {}) {
  const next = getLocale() === 'zh' ? 'en' : 'zh';
  return setLocale(next, options);
}

export function subscribeLocale(listener) {
  ensureInitialized();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetLocaleStoreForTesting() {
  initialized = false;
  currentLocale = DEFAULT_LOCALE;
  listeners.clear();
  if (
    storageListenerAttached &&
    typeof window !== 'undefined' &&
    typeof window.removeEventListener === 'function'
  ) {
    try {
      window.removeEventListener('storage', handleStorageEvent);
    } catch {
      // Ignore cleanup errors
    }
  }
  storageListenerAttached = false;
}

/**
 * Append or replace ?lang= on a relative or absolute href without converting
 * subpath-safe relative links (./ or ../) into root-absolute URLs.
 */
export function withLocale(href, locale) {
  const targetLocale = parseLocale(locale) ?? getLocale();
  const raw = String(href ?? '');
  const hashIdx = raw.indexOf('#');
  const beforeHash = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
  const hash = hashIdx >= 0 ? raw.slice(hashIdx) : '';
  const qIdx = beforeHash.indexOf('?');
  const base = qIdx >= 0 ? beforeHash.slice(0, qIdx) : beforeHash;
  const searchStr = qIdx >= 0 ? beforeHash.slice(qIdx + 1) : '';
  const params = new URLSearchParams(searchStr);
  params.set(LANG_QUERY_PARAM, targetLocale);
  const qs = params.toString();
  return `${base}${qs ? `?${qs}` : ''}${hash}`;
}

export function buildPortalHref(locale) {
  return withLocale('../', locale);
}

export function buildDemoHref(slug, locale) {
  const cleanSlug = String(slug ?? '').replace(/^\/+|\/+$/g, '');
  return withLocale(`./${cleanSlug}/`, locale);
}

export function interpolate(template, params) {
  const text = String(template ?? '');
  if (!params) return text;
  return text.replace(/\{([A-Za-z0-9_]+)\}/g, (match, key) => {
    if (
      Object.prototype.hasOwnProperty.call(params, key) &&
      params[key] !== undefined &&
      params[key] !== null
    ) {
      return String(params[key]);
    }
    return match;
  });
}

export function getLocaleToggleMeta(locale) {
  const active = parseLocale(locale) ?? getLocale();
  const strings = COMMON_STRINGS[active];
  return {
    label: strings.toggleLabel,
    ariaLabel: strings.toggleAriaLabel,
    ariaPressed: active === 'en',
    nextLocale: active === 'zh' ? 'en' : 'zh',
  };
}

export function getCommonString(key, locale) {
  const active = parseLocale(locale) ?? getLocale();
  return COMMON_STRINGS[active][key];
}

export function createTranslator(dict, defaultLocale) {
  return (key, params, locale) => {
    const active = parseLocale(locale) ?? parseLocale(defaultLocale) ?? getLocale();
    const table = dict[active] ?? dict[DEFAULT_LOCALE];
    const template = table[key] ?? dict[DEFAULT_LOCALE][key] ?? String(key);
    return interpolate(template, params);
  };
}

export function extractPlaceholders(template) {
  const found = new Set();
  const text = String(template ?? '');
  const re = /\{([A-Za-z0-9_]+)\}/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    found.add(match[1]);
  }
  return Array.from(found).sort();
}

export function checkDictionaryParity(dict) {
  const zhKeys = Object.keys(dict?.zh ?? {});
  const enKeys = Object.keys(dict?.en ?? {});
  const zhSet = new Set(zhKeys);
  const enSet = new Set(enKeys);

  const missingInEn = zhKeys.filter((k) => !enSet.has(k));
  const missingInZh = enKeys.filter((k) => !zhSet.has(k));
  const emptyEntries = [];
  const placeholderMismatches = [];

  for (const key of zhKeys) {
    const zhVal = dict.zh[key];
    if (typeof zhVal !== 'string' || zhVal.trim().length === 0) {
      emptyEntries.push({ locale: 'zh', key });
    }
    if (enSet.has(key)) {
      const enVal = dict.en[key];
      if (typeof enVal !== 'string' || enVal.trim().length === 0) {
        emptyEntries.push({ locale: 'en', key });
      } else {
        const zhParams = extractPlaceholders(zhVal);
        const enParams = extractPlaceholders(enVal);
        if (
          zhParams.length !== enParams.length ||
          zhParams.some((p, idx) => p !== enParams[idx])
        ) {
          placeholderMismatches.push({ key, zhParams, enParams });
        }
      }
    }
  }

  for (const key of enKeys) {
    if (!zhSet.has(key)) {
      const enVal = dict.en[key];
      if (typeof enVal !== 'string' || enVal.trim().length === 0) {
        emptyEntries.push({ locale: 'en', key });
      }
    }
  }

  return {
    ok:
      missingInEn.length === 0 &&
      missingInZh.length === 0 &&
      emptyEntries.length === 0 &&
      placeholderMismatches.length === 0,
    missingInEn,
    missingInZh,
    placeholderMismatches,
    emptyEntries,
  };
}

export function findUntranslatedCjkInEn(enDict, allowKeys = []) {
  const allowed = new Set(allowKeys);
  const leaks = [];
  for (const [key, value] of Object.entries(enDict ?? {})) {
    if (allowed.has(key)) continue;
    if (typeof value === 'string' && CJK_REGEX.test(value)) {
      leaks.push({ key, value });
    }
  }
  return leaks;
}
