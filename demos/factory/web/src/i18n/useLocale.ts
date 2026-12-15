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
import { type FactoryMessageKey, tFactory } from './dict';

export interface FactoryLocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: (key: FactoryMessageKey, params?: TemplateParams) => string;
  toggleMeta: LocaleToggleMeta;
  portalHref: string;
}

export function useLocale(): FactoryLocaleContextValue {
  const locale = useSyncExternalStore(
    subscribeLocale,
    () => {
      initLocale({ syncDocument: false, syncUrl: false });
      return getLocale();
    },
    getServerLocale,
  );

  useEffect(() => {
    syncDocumentLocale(locale, { title: tFactory(locale, 'page.title') });
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setGlobalLocale(next, { title: tFactory(next, 'page.title') });
  }, []);

  const toggleLocale = useCallback(() => {
    const next: Locale = getLocale() === 'zh' ? 'en' : 'zh';
    toggleGlobalLocale({ title: tFactory(next, 'page.title') });
  }, []);

  const t = useCallback(
    (key: FactoryMessageKey, params?: TemplateParams) => tFactory(locale, key, params),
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
