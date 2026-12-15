import { describe, expect, it } from 'vitest';
import {
  VKG_DEMO_THEME_STORAGE_KEY,
  persistExplicitDemoTheme,
  resolveInitialDemoTheme,
} from '../src/themePreference';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  const writes: Array<[string, string]> = [];
  return {
    writes,
    getItem(key: string): string | null {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      writes.push([key, value]);
      map.set(key, value);
    },
  };
}

describe('themePreference helpers', () => {
  it('defaults to light on empty storage without writing anything', () => {
    const storage = createMemoryStorage();
    expect(resolveInitialDemoTheme(storage)).toBe('light');
    expect(storage.writes).toHaveLength(0);
  });

  it('ignores legacy theme="dark" key so returning visitors start in daytime mode', () => {
    const storage = createMemoryStorage({ theme: 'dark' });
    expect(resolveInitialDemoTheme(storage)).toBe('light');
    expect(storage.writes).toHaveLength(0);
  });

  it('ignores invalid v2 values and defaults cleanly to light', () => {
    const storage = createMemoryStorage({ [VKG_DEMO_THEME_STORAGE_KEY]: 'sepia' });
    expect(resolveInitialDemoTheme(storage)).toBe('light');
  });

  it('persists and resolves dark/light only when explicitly toggled via persistExplicitDemoTheme', () => {
    const storage = createMemoryStorage();
    persistExplicitDemoTheme('dark', storage);
    expect(storage.writes).toEqual([[VKG_DEMO_THEME_STORAGE_KEY, 'dark']]);
    expect(resolveInitialDemoTheme(storage)).toBe('dark');

    persistExplicitDemoTheme('light', storage);
    expect(resolveInitialDemoTheme(storage)).toBe('light');
  });

  it('handles null or throwing storage gracefully without failing', () => {
    expect(resolveInitialDemoTheme(null)).toBe('light');
    const brokenStorage = {
      getItem() {
        throw new Error('storage blocked');
      },
      setItem() {
        throw new Error('quota exceeded');
      },
    };
    expect(resolveInitialDemoTheme(brokenStorage)).toBe('light');
    expect(() => persistExplicitDemoTheme('dark', brokenStorage)).not.toThrow();
    expect(() => persistExplicitDemoTheme('dark', null)).not.toThrow();
  });
});
