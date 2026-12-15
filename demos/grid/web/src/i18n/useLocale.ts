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
import { type GridMessageKey, tGrid } from './dict';

export interface GridLocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: (key: GridMessageKey, params?: TemplateParams) => string;
  toggleMeta: LocaleToggleMeta;
  portalHref: string;
}

export function useLocale(): GridLocaleContextValue {
  const locale = useSyncExternalStore(
    subscribeLocale,
    () => {
      initLocale({ syncDocument: false, syncUrl: false });
      return getLocale();
    },
    getServerLocale,
  );

  useEffect(() => {
    syncDocumentLocale(locale, { title: tGrid(locale, 'page.title') });
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setGlobalLocale(next, { title: tGrid(next, 'page.title') });
  }, []);

  const toggleLocale = useCallback(() => {
    const next: Locale = getLocale() === 'zh' ? 'en' : 'zh';
    toggleGlobalLocale({ title: tGrid(next, 'page.title') });
  }, []);

  const t = useCallback(
    (key: GridMessageKey, params?: TemplateParams) => tGrid(locale, key, params),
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
