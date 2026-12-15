/**
 * Explicit-only theme preference helpers for the 4 industrial demos.
 * Defaults to daytime ('light') on every fresh visit and ignores any legacy 'theme' key.
 */

export type VkgDemoTheme = 'light' | 'dark';

export const VKG_DEMO_THEME_STORAGE_KEY = 'vkg-demo-theme-v2';

function getDefaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Resolves the initial theme from explicit v2 preference storage only.
 * Never reads legacy `'theme'` and never writes to storage during initial load.
 */
export function resolveInitialDemoTheme(
  storage: Pick<Storage, 'getItem'> | null = getDefaultStorage(),
): VkgDemoTheme {
  if (!storage || typeof storage.getItem !== 'function') {
    return 'light';
  }
  try {
    const saved = storage.getItem(VKG_DEMO_THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
  } catch {
    // Ignore storage errors (e.g. private browsing / restricted iframe)
  }
  return 'light';
}

/**
 * Persists theme preference ONLY when the user explicitly toggles the theme control.
 */
export function persistExplicitDemoTheme(
  theme: VkgDemoTheme,
  storage: Pick<Storage, 'setItem'> | null = getDefaultStorage(),
): void {
  if (!storage || typeof storage.setItem !== 'function') {
    return;
  }
  try {
    storage.setItem(VKG_DEMO_THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore quota / privacy mode storage errors
  }
}
