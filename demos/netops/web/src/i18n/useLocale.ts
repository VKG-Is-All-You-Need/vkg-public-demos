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
import { type LocalizedMessage, type NetOpsMessageKey, tNetOps } from './dict';
import { formatRuntimeError } from './domain';

export interface NetOpsLocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: (key: NetOpsMessageKey, params?: TemplateParams) => string;
  toggleMeta: LocaleToggleMeta;
  portalHref: string;
}

export function resolveLocalizedMessage(msg: LocalizedMessage | null, locale: Locale): string | null {
  if (!msg) return null;
  if ('rawError' in msg) {
    return formatRuntimeError(msg.rawError, locale);
  }
  return tNetOps(locale, msg.key, msg.params);
}

export function useLocale(): NetOpsLocaleContextValue {
  const locale = useSyncExternalStore(
    subscribeLocale,
    () => {
      initLocale({ syncDocument: false, syncUrl: false });
      return getLocale();
    },
    getServerLocale,
  );

  useEffect(() => {
    syncDocumentLocale(locale, { title: tNetOps(locale, 'page.title') });
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setGlobalLocale(next, { title: tNetOps(next, 'page.title') });
  }, []);

  const toggleLocale = useCallback(() => {
    const next: Locale = getLocale() === 'zh' ? 'en' : 'zh';
    toggleGlobalLocale({ title: tNetOps(next, 'page.title') });
  }, []);

  const t = useCallback(
    (key: NetOpsMessageKey, params?: TemplateParams) => tNetOps(locale, key, params),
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
