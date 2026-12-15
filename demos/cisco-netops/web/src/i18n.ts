import {
  buildPortalHref,
  getCommonString,
  getLocale,
  getLocaleToggleMeta,
  initLocale,
  setLocale,
  subscribeLocale,
  toggleLocale,
} from 'vkg-i18n';

export type Locale = 'zh' | 'en';

export {
  buildPortalHref,
  getCommonString,
  getLocale,
  getLocaleToggleMeta,
  initLocale,
  setLocale,
  subscribeLocale,
  toggleLocale,
};

export function tr(zh: string, en: string): string {
  return getLocale() === 'en' ? en : zh;
}
