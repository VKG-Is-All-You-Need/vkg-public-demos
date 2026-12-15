import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  type Locale,
  type LocaleToggleMeta,
  type TemplateParams,
  buildPortalHref,
  getLocale,
  getLocaleToggleMeta,
  getServerLocale,
  initLocale,
  setLocale as setGlobalLocale,
  subscribeLocale,
  syncDocumentLocale,
  toggleLocale as toggleGlobalLocale,
} from 'vkg-i18n';
import { type WaterMessageKey, tWater } from './dict';

export interface WaterLocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: (key: WaterMessageKey, params?: TemplateParams) => string;
  toggleMeta: LocaleToggleMeta;
  portalHref: string;
}

export function useLocale(): WaterLocaleContextValue {
  const locale = useSyncExternalStore(
    subscribeLocale,
    () => {
      initLocale({ syncDocument: false, syncUrl: false });
      return getLocale();
    },
    getServerLocale,
  );

  useEffect(() => {
    syncDocumentLocale(locale, { title: tWater(locale, 'page.title') });
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setGlobalLocale(next, { title: tWater(next, 'page.title') });
  }, []);

  const toggleLocale = useCallback(() => {
    const next: Locale = getLocale() === 'zh' ? 'en' : 'zh';
    toggleGlobalLocale({ title: tWater(next, 'page.title') });
  }, []);

  const t = useCallback(
    (key: WaterMessageKey, params?: TemplateParams) => tWater(locale, key, params),
    [locale],
  );

  return {
    locale,
    setLocale,
    toggleLocale,
    t,
    toggleMeta: getLocaleToggleMeta(locale),
    portalHref: buildPortalHref(locale),
  };
}
