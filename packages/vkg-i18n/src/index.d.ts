export type Locale = 'zh' | 'en';

export type TemplateParams = Readonly<Record<string, string | number | boolean | null | undefined>>;

export type CommonStringKey =
  | 'portalBackLabel'
  | 'portalBackTitle'
  | 'toggleLabel'
  | 'toggleAriaLabel'
  | 'themeDark'
  | 'themeLight';

export interface ResolveLocaleOptions {
  search?: string;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  fallback?: Locale;
}

export interface InitLocaleOptions {
  title?: string;
  syncUrl?: boolean;
  syncDocument?: boolean;
}

export interface SetLocaleOptions {
  persist?: boolean;
  syncUrl?: boolean;
  syncDocument?: boolean;
  title?: string;
}

export interface LocaleToggleMeta {
  label: string;
  ariaLabel: string;
  ariaPressed: boolean;
  nextLocale: Locale;
}

export interface DictionaryParityMismatch {
  key: string;
  zhParams: string[];
  enParams: string[];
}

export interface DictionaryEmptyEntry {
  locale: Locale;
  key: string;
}

export interface DictionaryParityReport {
  ok: boolean;
  missingInEn: string[];
  missingInZh: string[];
  placeholderMismatches: DictionaryParityMismatch[];
  emptyEntries: DictionaryEmptyEntry[];
}

export interface UntranslatedLeak {
  key: string;
  value: string;
}

export declare const DEFAULT_LOCALE: Locale;
export declare const SUPPORTED_LOCALES: readonly Locale[];
export declare const STORAGE_KEY: 'vkg-public-demos-lang';
export declare const LEGACY_CITY_KEY: 'vkg-city-lang';
export declare const LANG_QUERY_PARAM: 'lang';

export declare const COMMON_STRINGS: Readonly<{
  zh: Readonly<Record<CommonStringKey, string>>;
  en: Readonly<Record<CommonStringKey, string>>;
}>;

export declare function isLocale(value: unknown): value is Locale;
export declare function parseLocale(value: unknown): Locale | null;
export declare function toHtmlLang(locale: Locale): 'zh-CN' | 'en';
export declare function resolveInitialLocale(options?: ResolveLocaleOptions): Locale;
export declare function syncDocumentLocale(locale: Locale, options?: { title?: string }): void;
export declare function syncUrlLocale(locale: Locale): void;
export declare function initLocale(options?: InitLocaleOptions): Locale;
export declare function getLocale(): Locale;
export declare function getServerLocale(): Locale;
export declare function setLocale(next: Locale | string, options?: SetLocaleOptions): Locale;
export declare function toggleLocale(options?: SetLocaleOptions): Locale;
export declare function subscribeLocale(listener: (locale: Locale) => void): () => void;
export declare function resetLocaleStoreForTesting(): void;
export declare function withLocale(href: string, locale?: Locale): string;
export declare function buildPortalHref(locale?: Locale): string;
export declare function buildDemoHref(slug: string, locale?: Locale): string;
export declare function interpolate(template: string, params?: TemplateParams): string;
export declare function getLocaleToggleMeta(locale?: Locale): LocaleToggleMeta;
export declare function getCommonString(key: CommonStringKey, locale?: Locale): string;
export declare function createTranslator<K extends string>(
  dict: { zh: Readonly<Record<K, string>>; en: Readonly<Record<K, string>> },
  defaultLocale?: Locale,
): (key: K, params?: TemplateParams, locale?: Locale) => string;
export declare function extractPlaceholders(template: string): string[];
export declare function checkDictionaryParity(dict: {
  zh: Readonly<Record<string, string>>;
  en: Readonly<Record<string, string>>;
}): DictionaryParityReport;
export declare function findUntranslatedCjkInEn(
  enDict: Readonly<Record<string, string>>,
  allowKeys?: Iterable<string>,
): UntranslatedLeak[];
