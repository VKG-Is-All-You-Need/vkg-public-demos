import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource/instrument-serif/latin-400-italic.css';
import 'vkg-3d-layers/tokens.css';
import './styles/global.css';
import './styles/explorer.css';
import './styles/city.css';
import './styles/copilot.css';
import './styles/builder.css';
import './styles/evolution.css';
import './styles/soloLayer.css';
import './styles/concept.css';
import './styles/guide.css';
import './styles/comparison.css';
import './styles/floatingWindow.css';
import type { CityEngine } from './engine/cityEngine';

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

  const [{ applyPageChromeLocale, renderCityPage }, { initCity }, { mountConcept }] = await Promise.all([
    import('./appTemplate'),
    import('./city/controller'),
    import('./city/conceptShowcase'),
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

  const view = new URLSearchParams(location.search).get('view');
  const initial = view === 'builder' || view === 'layers' ? view : 'city';
  let boot: Promise<CityEngine | null> | undefined;
  const startDbBoot = (): Promise<CityEngine | null> => (boot ??= runtime.bootDatabase());
  const runtime = initCity(
    app.querySelector<HTMLElement>('[data-city]')!,
    signal,
    initial,
    startDbBoot,
    () => sandbox,
  );
  const sandbox: ReturnType<typeof mountConcept> = mountConcept(
    app,
    signal,
    startDbBoot,
    runtime.navigate,
    runtime.refreshGuide,
  );

  const hash = location.hash.slice(1);
  const target = hash.startsWith('concept-')
    ? hash
    : hash === 'live-runtime' || view === 'city' || view === 'layers' || view === 'builder'
      ? 'live-runtime'
      : '';
  if (target) document.getElementById(target)?.scrollIntoView({ block: 'start' });

  window.addEventListener('pagehide', () => controller.abort(), { once: true });
}

void bootstrap();
