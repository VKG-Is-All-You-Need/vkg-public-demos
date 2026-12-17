import { persistExplicitDemoTheme, type VkgDemoTheme } from 'vkg-3d-layers/themePreference';
import { tCity } from '../i18n/dict';
import { currentLang } from '../i18n/runtime';

// The pre-paint script resolves the explicit preference. Both controls and
// the async scene loader use that same value, including in restricted storage.
export function bindCityTheme(
  navbar: HTMLButtonElement,
  timeline: HTMLButtonElement,
  onChange: (night: boolean) => void,
  signal: AbortSignal,
) {
  const root = document.documentElement;
  const isNight = () => root.dataset.theme === 'dark';
  const sync = () => {
    const dark = isNight();
    const lang = currentLang();
    navbar.textContent = tCity(lang, dark ? 'common.themeDark' : 'common.themeLight');
    timeline.title = tCity(lang, dark ? 'ui.nightOn' : 'ui.nightOff');
    timeline.setAttribute('aria-label', tCity(lang, 'ui.night'));
    for (const button of [navbar, timeline]) {
      button.setAttribute('aria-pressed', String(dark));
    }
  };
  const set = (theme: VkgDemoTheme) => {
    root.dataset.theme = theme;
    persistExplicitDemoTheme(theme);
    sync();
    onChange(isNight());
  };
  const toggle = () => set(isNight() ? 'light' : 'dark');
  navbar.addEventListener('click', toggle, { signal });
  timeline.addEventListener('click', toggle, { signal });
  sync();
  return { isNight, set, sync };
}

// Weather can dim the daytime city, but never selects the day/night mode.
export function lightingBlend(night: boolean, view: 'city' | 'layers', rain: number, storm: number) {
  if (night) return 1;
  return view === 'layers' ? 0 : 0.3 * rain + 0.15 * storm;
}
