import { afterEach, describe, expect, it } from 'vitest';
import { setLang } from '../i18n/runtime';
import { CITY, city } from '../lib/geo/city';
import { cityQueries, queryGroups } from '../lib/city/queries';
import { ALL_SOURCES, SOURCES } from '../lib/city/sources';
import { MODEL_CATALOG } from '../render/modelCatalog';

type FsModule = {
  existsSync(path: string): boolean;
  readFileSync(path: string): Uint8Array;
  statSync(path: string): { size: number };
};

afterEach(() => {
  setLang('zh');
});

describe('City demo spatial model, bilingual VKG queries & GLB catalog', () => {
  it('builds a deterministic urban district within 960x720 bounds', () => {
    expect(city.buildings.length).toBeGreaterThanOrEqual(40);
    expect(city.stations).toHaveLength(3);
    expect(city.parks).toHaveLength(1);
    expect(city.blocks).toHaveLength(20);

    for (const building of city.buildings) {
      const { x, y, w, h } = building.footprint;
      expect(w).toBeGreaterThan(0);
      expect(h).toBeGreaterThan(0);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(CITY.width);
      expect(y + h).toBeLessThanOrEqual(CITY.height);
    }
  });

  it('exposes all 8 simulated data sources in both Chinese and English', () => {
    expect(SOURCES).toHaveLength(8);
    expect(ALL_SOURCES).toHaveLength(8);

    setLang('zh');
    expect(SOURCES.map((s) => s.name)).toContain('城市基础数据');
    expect(SOURCES.map((s) => s.name)).toContain('交通时序');
    expect(SOURCES.map((s) => s.name)).toContain('气象观测');

    setLang('en');
    expect(SOURCES.map((s) => s.name)).toContain('Base city data');
    expect(SOURCES.map((s) => s.name)).toContain('Traffic time series');
    expect(SOURCES.map((s) => s.name)).toContain('Weather observations');
  });

  it('runs all 11 queries across 3 groups in zh and en and degrades when sources are dropped', () => {
    const groups = queryGroups();
    expect(groups).toHaveLength(3);

    for (const lang of ['zh', 'en'] as const) {
      setLang(lang);
      const queries = cityQueries();
      expect(queries).toHaveLength(11);

      for (const query of queries) {
        const full = query.run({ t: query.suggest, sources: new Set(ALL_SOURCES), detail: true });
        expect(full.status).toBe('ok');
        expect(full.rows.length).toBeGreaterThanOrEqual(1);
        expect(full.highlights.length).toBeGreaterThanOrEqual(1);
        expect(full.entities.length).toBeGreaterThanOrEqual(1);

        const degraded = query.run({ t: query.suggest, sources: new Set(['gis']), detail: true });
        expect(degraded.status === 'partial' || degraded.status === 'unavailable').toBe(true);
        expect(degraded.missing.length).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('tracks 26 existing CC0 .glb models under the 1 MiB file budget', async () => {
    expect(MODEL_CATALOG).toHaveLength(26);

    const fsMod = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsMod)) as FsModule;
    const publicDir = new URL('../../public/', import.meta.url).pathname;

    let totalBytes = 0;
    for (const entry of MODEL_CATALOG) {
      expect(entry.license).toBe('CC0-1.0');
      const fullPath = `${publicDir}${entry.path}`;
      expect(fs.existsSync(fullPath)).toBe(true);
      const stat = fs.statSync(fullPath);
      expect(stat.size).toBeGreaterThan(0);
      expect(stat.size).toBeLessThan(1_048_576);
      totalBytes += stat.size;

      const bytes = fs.readFileSync(fullPath);
      const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
      expect(magic).toBe('glTF');
    }

    expect(totalBytes).toBeLessThan(1_048_576);
  });
});
