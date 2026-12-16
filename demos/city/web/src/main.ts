import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource/instrument-serif/latin-400-italic.css';
import 'vkg-3d-layers/tokens.css';
import './styles/global.css';
import './styles/explorer.css';
import './styles/city.css';
import './styles/copilot.css';
import './styles/builder.css';
import './styles/soloLayer.css';

import {
  getCommonString,
  getLocale,
  initLocale,
  subscribeLocale,
  syncDocumentLocale,
  toggleLocale,
  type Locale,
} from 'vkg-i18n';
import { tCity } from './i18n/dict';

async function bootstrap(): Promise<void> {
  const initialLocale = initLocale();
  syncDocumentLocale(initialLocale, { title: tCity(initialLocale, 'page.documentTitle') });

  const [{ applyPageChromeLocale, renderCityPage }, { initCity }] = await Promise.all([
    import('./appTemplate'),
    import('./city/controller'),
  ]);

  const app = document.getElementById('app')!;
  app.innerHTML = renderCityPage(initialLocale);

  const controller = new AbortController();
  const { signal } = controller;

  const themeButton = app.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  const syncThemeButton = () => {
    if (!themeButton) return;
    const isDark = document.documentElement.dataset.theme !== 'light';
    themeButton.textContent = getCommonString(isDark ? 'themeDark' : 'themeLight', getLocale());
  };
  syncThemeButton();

  themeButton?.addEventListener(
    'click',
    () => {
      const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem('theme', next);
      } catch {
        // Ignore storage errors
      }
      syncThemeButton();
    },
    { signal },
  );

  const langButtons = app.querySelectorAll<HTMLButtonElement>('[data-lang-toggle]');
  for (const langButton of langButtons) {
    langButton.addEventListener(
      'click',
      () => {
        const next: Locale = getLocale() === 'zh' ? 'en' : 'zh';
        toggleLocale({ title: tCity(next, 'page.documentTitle') });
      },
      { signal },
    );
  }

  // Register chrome locale listener before initCity so DOM containers (rewrites, group tabs)
  // are updated in place before controller syncs active query panels and triggers snapshot refresh.
  const unsubscribeLocale = subscribeLocale((nextLocale) => {
    syncDocumentLocale(nextLocale, { title: tCity(nextLocale, 'page.documentTitle') });
    applyPageChromeLocale(app, nextLocale);
  });
  signal.addEventListener('abort', unsubscribeLocale, { once: true });

  const cityRoot = app.querySelector<HTMLElement>('[data-city]');
  if (cityRoot) {
    const view=new URLSearchParams(location.search).get('view');
    initCity(cityRoot, signal,view==='builder'||view==='layers'?view:'city');
  }

  window.addEventListener('pagehide', () => controller.abort(), { once: true });
}

void bootstrap();
