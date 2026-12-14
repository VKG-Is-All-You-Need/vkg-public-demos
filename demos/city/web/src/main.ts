import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource/instrument-serif/latin-400-italic.css';
import 'vkg-3d-layers/tokens.css';
import './styles/global.css';
import './styles/explorer.css';
import './styles/city.css';

import type { Lang } from './i18n';
import { setLang } from './i18n/runtime';

function resolveLang(): Lang {
  const params = new URLSearchParams(location.search);
  const urlLang = params.get('lang');
  if (urlLang === 'en' || urlLang === 'zh') {
    try {
      localStorage.setItem('vkg-city-lang', urlLang);
    } catch {
      // Ignore storage errors
    }
    return urlLang;
  }
  try {
    const saved = localStorage.getItem('vkg-city-lang');
    if (saved === 'en' || saved === 'zh') return saved;
  } catch {
    // Ignore storage errors
  }
  return document.documentElement.lang === 'en' ? 'en' : 'zh';
}

async function bootstrap(): Promise<void> {
  const lang = resolveLang();
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
  setLang(lang);

  const [{ renderCityPage }, { initCity }] = await Promise.all([
    import('./appTemplate'),
    import('./city/controller'),
  ]);

  const app = document.getElementById('app')!;
  app.innerHTML = renderCityPage(lang);

  const controller = new AbortController();
  const { signal } = controller;

  const themeButton = app.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  const syncThemeButton = () => {
    if (!themeButton) return;
    const isDark = document.documentElement.dataset.theme !== 'light';
    themeButton.textContent =
      lang === 'en'
        ? isDark
          ? 'Theme: Dark'
          : 'Theme: Light'
        : isDark
          ? '深色主题'
          : '浅色主题';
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
        const next = langButton.dataset.langToggle === 'en' ? 'en' : 'zh';
        try {
          localStorage.setItem('vkg-city-lang', next);
        } catch {
          // Ignore storage errors
        }
        const url = new URL(location.href);
        url.searchParams.set('lang', next);
        location.href = url.toString();
      },
      { signal },
    );
  }

  const cityRoot = app.querySelector<HTMLElement>('[data-city]');
  if (cityRoot) {
    initCity(cityRoot, signal);
  }

  window.addEventListener('pagehide', () => controller.abort(), { once: true });
}

void bootstrap();
