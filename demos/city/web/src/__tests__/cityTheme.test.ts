import { afterEach, expect, it, vi } from 'vitest';
import { resolveInitialDemoTheme, VKG_DEMO_THEME_STORAGE_KEY } from 'vkg-3d-layers/themePreference';
import { bindCityTheme, lightingBlend } from '../city/theme';
import { setLang } from '../i18n/runtime';
import { rainAt, stormAt } from '../lib/city/weather';

function button() {
  const attributes = new Map<string, string>();
  const target = Object.assign(new EventTarget(), {
    attributes,
    title: '',
    textContent: '',
    setAttribute: (key: string, value: string) => attributes.set(key, value),
    click: () => target.dispatchEvent(new Event('click')),
  });
  return target;
}

function mount(saved?: string) {
  const values = new Map([['theme', 'dark'], ['city-night-view', 'on']]);
  if (saved) values.set(VKG_DEMO_THEME_STORAGE_KEY, saved);
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k), setItem: values.set.bind(values) });
  const dataset = { theme: resolveInitialDemoTheme() };
  vi.stubGlobal('document', { documentElement: { dataset } });
  const top = button();
  const bottom = button();
  const repaint = vi.fn();
  const theme = bindCityTheme(
    top as unknown as HTMLButtonElement,
    bottom as unknown as HTMLButtonElement,
    repaint,
    new AbortController().signal,
  );
  return { top, bottom, dataset, theme, values, repaint };
}

afterEach(() => {
  vi.unstubAllGlobals();
  setLang('zh');
});

it('starts light despite legacy preferences and synchronizes both controls on explicit changes', () => {
  setLang('zh');
  const { top, bottom, dataset, theme, values, repaint } = mount();
  expect(dataset.theme).toBe('light');
  expect(values.has(VKG_DEMO_THEME_STORAGE_KEY)).toBe(false);
  expect(top.textContent).toBe('浅色主题');
  bottom.click();
  expect(repaint).toHaveBeenCalledWith(true);
  expect(dataset.theme).toBe('dark');
  expect(resolveInitialDemoTheme()).toBe('dark');
  expect(top.textContent).toBe('深色主题');
  for (const control of [top, bottom]) expect(control.attributes.get('aria-pressed')).toBe('true');
  setLang('en');
  theme.sync();
  expect(top.textContent).toBe('Theme: Dark');
  expect(bottom.title).toBe('Switch to day mode');
  top.click();
  expect(repaint).toHaveBeenLastCalledWith(false);
  expect(dataset.theme).toBe('light');
  expect(values.get(VKG_DEMO_THEME_STORAGE_KEY)).toBe('light');
  expect(bottom.title).toBe('Switch to night mode');
  for (const control of [top, bottom]) expect(control.attributes.get('aria-pressed')).toBe('false');
});

it.each(['layers', 'city'] as const)('keeps %s lighting locked through daytime ticks and weather', (view) => {
  const { theme, bottom } = mount('dark');
  const frame = (t: number) => lightingBlend(theme.isNight(), view, rainAt(t), stormAt(t));
  const morning = 8 * 3600 + 38 * 60;
  for (const speed of [10, 60]) {
    for (let tick = 0; tick < 60; tick++) expect(frame(morning + tick * speed / 60)).toBe(1);
  }
  bottom.click();
  expect(frame(morning)).toBe(0);
  for (let t = 0; t < 7 * 86400; t += 3600) expect(frame(t)).toBeLessThan(0.5);
});
