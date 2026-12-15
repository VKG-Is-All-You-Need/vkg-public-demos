import { getLocale, setLocale, subscribeLocale, type Locale } from 'vkg-i18n';
import type { Lang } from '.';

/**
 * Runtime locale accessors backed by the shared `vkg-i18n` reactive store.
 * Programmatic `setLang` updates the in-memory store without mutating browser storage or URL;
 * user-initiated locale switches go through `toggleLocale` / `setLocale` in `main.ts`.
 */
export const setLang = (lang: Lang): void => {
  setLocale(lang, { persist: false, syncUrl: false, syncDocument: false });
};

export const currentLang = (): Lang => getLocale();

export const isEnglish = (): boolean => getLocale() === 'en';

/** 按当前语言取两种写法之一。 */
export const tr = (zh: string, en: string): string => (getLocale() === 'en' ? en : zh);

export { subscribeLocale, type Locale };
