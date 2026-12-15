import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  COMMON_STRINGS,
  DEFAULT_LOCALE,
  LEGACY_CITY_KEY,
  STORAGE_KEY,
  buildDemoHref,
  buildPortalHref,
  checkDictionaryParity,
  createTranslator,
  extractPlaceholders,
  findUntranslatedCjkInEn,
  getCommonString,
  getLocale,
  getLocaleToggleMeta,
  getServerLocale,
  initLocale,
  interpolate,
  isLocale,
  parseLocale,
  resetLocaleStoreForTesting,
  resolveInitialLocale,
  setLocale,
  subscribeLocale,
  syncDocumentLocale,
  syncUrlLocale,
  toHtmlLang,
  toggleLocale,
  withLocale,
} from '../src/index.js';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

function setupBrowserEnv(options: {
  href?: string;
  historyState?: unknown;
  storage?: ReturnType<typeof createMemoryStorage> | Storage;
}) {
  const href = options.href ?? 'https://example.github.io/vkg-public-demos/grid/?foo=bar#panel';
  const parsed = new URL(href);
  const listeners = new Map<string, Set<(ev: unknown) => void>>();

  let currentState: unknown = options.historyState ?? { scroll: 42 };
  const replaceStateCalls: Array<{ state: unknown; title: string; url: string }> = [];

  const mockLocation = {
    href: parsed.href,
    pathname: parsed.pathname,
    search: parsed.search,
    hash: parsed.hash,
  };

  const mockHistory = {
    get state() {
      return currentState;
    },
    replaceState(state: unknown, title: string, url: string) {
      replaceStateCalls.push({ state, title, url });
      currentState = state;
      const updated = new URL(url, parsed.origin);
      mockLocation.href = updated.href;
      mockLocation.pathname = updated.pathname;
      mockLocation.search = updated.search;
      mockLocation.hash = updated.hash;
    },
  };

  const mockWindow = {
    location: mockLocation,
    history: mockHistory,
    addEventListener(type: string, fn: (ev: unknown) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (ev: unknown) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatchStorage(key: string, newValue: string | null) {
      for (const fn of listeners.get('storage') ?? []) {
        fn({ key, newValue });
      }
    },
  };

  const mockDoc = {
    documentElement: { lang: 'zh-CN' },
    title: 'Initial Title',
  };

  vi.stubGlobal('window', mockWindow);
  vi.stubGlobal('document', mockDoc);
  if (options.storage) {
    vi.stubGlobal('localStorage', options.storage);
  }

  return { mockWindow, mockLocation, mockHistory, mockDoc, replaceStateCalls };
}

describe('vkg-i18n core', () => {
  beforeEach(() => {
    resetLocaleStoreForTesting();
  });

  afterEach(() => {
    resetLocaleStoreForTesting();
    vi.unstubAllGlobals();
  });

  it('validates and parses locale strings strictly', () => {
    expect(DEFAULT_LOCALE).toBe('zh');
    expect(getServerLocale()).toBe('zh');
    expect(isLocale('zh')).toBe(true);
    expect(isLocale('en')).toBe(true);
    expect(isLocale('fr')).toBe(false);
    expect(parseLocale(' EN ')).toBe('en');
    expect(parseLocale('Zh')).toBe('zh');
    expect(parseLocale('fr')).toBeNull();
    expect(parseLocale(null)).toBeNull();
    expect(toHtmlLang('zh')).toBe('zh-CN');
    expect(toHtmlLang('en')).toBe('en');
  });

  it('follows strict priority: URL ?lang= -> vkg-public-demos-lang -> vkg-city-lang migration -> zh', () => {
    const storage1 = createMemoryStorage({ [STORAGE_KEY]: 'zh', [LEGACY_CITY_KEY]: 'zh' });
    expect(resolveInitialLocale({ search: '?lang=en', storage: storage1 })).toBe('en');
    expect(storage1.getItem(STORAGE_KEY)).toBe('en');

    // Invalid URL ?lang=fr falls back to STORAGE_KEY
    const storage2 = createMemoryStorage({ [STORAGE_KEY]: 'en', [LEGACY_CITY_KEY]: 'zh' });
    expect(resolveInitialLocale({ search: '?lang=fr', storage: storage2 })).toBe('en');

    // One-time migration from vkg-city-lang when STORAGE_KEY is absent
    const storage3 = createMemoryStorage({ [LEGACY_CITY_KEY]: 'en' });
    expect(resolveInitialLocale({ search: '?lang=invalid', storage: storage3 })).toBe('en');
    expect(storage3.getItem(STORAGE_KEY)).toBe('en');

    // Does not overwrite existing primary STORAGE_KEY with legacy value
    const storage4 = createMemoryStorage({ [STORAGE_KEY]: 'zh', [LEGACY_CITY_KEY]: 'en' });
    expect(resolveInitialLocale({ search: '', storage: storage4 })).toBe('zh');

    // Defaults to 'zh' when nothing is set
    expect(resolveInitialLocale({ search: '', storage: createMemoryStorage() })).toBe('zh');
  });

  it('handles throwing or unavailable localStorage gracefully', () => {
    const throwingStorage: Pick<Storage, 'getItem' | 'setItem'> = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
    };

    expect(resolveInitialLocale({ search: '?lang=en', storage: throwingStorage })).toBe('en');
    expect(resolveInitialLocale({ search: '', storage: throwingStorage })).toBe('zh');

    setupBrowserEnv({
      href: 'https://example.github.io/vkg-public-demos/?lang=en',
      storage: throwingStorage as unknown as Storage,
    });
    expect(initLocale()).toBe('en');
    expect(() => toggleLocale()).not.toThrow();
    expect(getLocale()).toBe('zh');
  });

  it('updates history.replaceState preserving other query params, hash, and history.state', () => {
    const storage = createMemoryStorage();
    const env = setupBrowserEnv({
      href: 'https://vkg-is-all-you-need.github.io/vkg-public-demos/grid/?tab=vkg&lang=zh#sec-2',
      historyState: { drawer: 'open', step: 3 },
      storage,
    });

    initLocale({ title: 'Initial' });
    expect(getLocale()).toBe('zh');

    setLocale('en', { title: 'Smart Grid · English' });
    expect(getLocale()).toBe('en');
    expect(env.mockDoc.documentElement.lang).toBe('en');
    expect(env.mockDoc.title).toBe('Smart Grid · English');
    expect(storage.getItem(STORAGE_KEY)).toBe('en');
    expect(env.replaceStateCalls).toHaveLength(1);
    expect(env.replaceStateCalls[0]).toEqual({
      state: { drawer: 'open', step: 3 },
      title: '',
      url: '/vkg-public-demos/grid/?tab=vkg&lang=en#sec-2',
    });
    expect(env.mockHistory.state).toEqual({ drawer: 'open', step: 3 });

    syncUrlLocale('zh');
    expect(env.mockLocation.search).toBe('?tab=vkg&lang=zh');
    expect(env.mockLocation.hash).toBe('#sec-2');

    syncDocumentLocale('zh', { title: '智能配电网' });
    expect(env.mockDoc.documentElement.lang).toBe('zh-CN');
    expect(env.mockDoc.title).toBe('智能配电网');
  });

  it('notifies subscribers reactively on toggleLocale and storage events', () => {
    const storage = createMemoryStorage();
    const env = setupBrowserEnv({
      href: 'https://localhost:4173/',
      storage,
    });

    const events: string[] = [];
    const unsubscribe = subscribeLocale((loc) => events.push(loc));

    expect(getLocale()).toBe('zh');
    toggleLocale();
    expect(getLocale()).toBe('en');
    toggleLocale();
    expect(getLocale()).toBe('zh');

    env.mockWindow.dispatchStorage(STORAGE_KEY, 'en');
    expect(getLocale()).toBe('en');
    expect(events).toEqual(['en', 'zh', 'en']);

    // Unsubscribe stops further notifications
    unsubscribe();
    setLocale('zh');
    expect(events).toEqual(['en', 'zh', 'en']);
  });

  it('builds subpath-safe relative portal and demo links via withLocale', () => {
    setupBrowserEnv({
      href: 'https://vkg-is-all-you-need.github.io/vkg-public-demos/',
      storage: createMemoryStorage(),
    });

    expect(withLocale('../', 'en')).toBe('../?lang=en');
    expect(withLocale('./grid/', 'zh')).toBe('./grid/?lang=zh');
    expect(withLocale('./grid/?foo=1#vkg', 'en')).toBe('./grid/?foo=1&lang=en#vkg');
    expect(buildPortalHref('en')).toBe('../?lang=en');
    expect(buildDemoHref('netops', 'zh')).toBe('./netops/?lang=zh');
    expect(buildDemoHref('/city/', 'en')).toBe('./city/?lang=en');
    expect(buildDemoHref('water', 'en').startsWith('/')).toBe(false);
  });

  it('supports interpolation, toggle metadata, common strings, and translator helpers', () => {
    expect(interpolate('Hit {count} rows across {schemas} schemas', { count: 5, schemas: 3 })).toBe(
      'Hit 5 rows across 3 schemas',
    );
    expect(interpolate('Value {missing}', {})).toBe('Value {missing}');

    expect(getCommonString('portalBackLabel', 'zh')).toBe('← 全部演示');
    expect(getCommonString('portalBackLabel', 'en')).toBe('← All Demos');
    expect(COMMON_STRINGS.zh.toggleLabel).toBe('中文 · EN');
    expect(COMMON_STRINGS.en.toggleLabel).toBe('EN · 中文');

    expect(getLocaleToggleMeta('zh')).toEqual({
      label: '中文 · EN',
      ariaLabel: COMMON_STRINGS.zh.toggleAriaLabel,
      ariaPressed: false,
      nextLocale: 'en',
    });
    expect(getLocaleToggleMeta('en')).toEqual({
      label: 'EN · 中文',
      ariaLabel: COMMON_STRINGS.en.toggleAriaLabel,
      ariaPressed: true,
      nextLocale: 'zh',
    });

    const t = createTranslator({
      zh: { greet: '你好，{name}' },
      en: { greet: 'Hello, {name}' },
    });
    expect(t('greet', { name: 'VKG' }, 'en')).toBe('Hello, VKG');
    expect(t('greet', { name: 'VKG' }, 'zh')).toBe('你好，VKG');
  });

  it('detects dictionary key parity, placeholder parity, and CJK leaks in English dictionaries', () => {
    expect(extractPlaceholders('Hello {name}, {count} items {name}')).toEqual(['count', 'name']);

    const good = checkDictionaryParity({
      zh: { a: '共 {count} 条', b: '完成' },
      en: { a: '{count} items', b: 'Done' },
    });
    expect(good.ok).toBe(true);

    const bad = checkDictionaryParity({
      zh: { a: '共 {count} 条', onlyZh: '仅中文', empty: '   ' },
      en: { a: '{total} items', onlyEn: 'only en', empty: 'ok' },
    });
    expect(bad.ok).toBe(false);
    expect(bad.missingInEn).toEqual(['onlyZh']);
    expect(bad.missingInZh).toEqual(['onlyEn']);
    expect(bad.emptyEntries).toEqual([{ locale: 'zh', key: 'empty' }]);
    expect(bad.placeholderMismatches).toEqual([
      { key: 'a', zhParams: ['count'], enParams: ['total'] },
    ]);

    const leaks = findUntranslatedCjkInEn(
      { ok: 'Hello', toggle: 'EN · 中文', leak: 'Unfinished 中文' },
      ['toggle'],
    );
    expect(leaks).toEqual([{ key: 'leak', value: 'Unfinished 中文' }]);
  });
});
