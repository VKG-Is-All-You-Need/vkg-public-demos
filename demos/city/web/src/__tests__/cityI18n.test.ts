/**
 * Bilingual i18n, unified `vkg-i18n` protocol, zero-reload in-place switching,
 * and PGlite / Wiki / Proposal / PROV-O preservation suite for `demos/city`.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LEGACY_CITY_KEY,
  STORAGE_KEY,
  buildPortalHref,
  checkDictionaryParity,
  findUntranslatedCjkInEn,
  getLocale,
  initLocale,
  resetLocaleStoreForTesting,
  resolveInitialLocale,
  setLocale,
  subscribeLocale,
  toggleLocale,
} from 'vkg-i18n';
import { renderCityPage, renderMarkersHtml } from '../appTemplate';
import { infoCard, type ClassUsage } from '../city/info';
import type { InfoTarget } from '../city/scene';
import { renderWikiDossierHtml } from '../city/wikiView';
import { clearByokApiKey, getByokApiKey, setByokApiKey } from '../engine/byokClient';
import { createCityEngine, type CityEngine } from '../engine/cityEngine';
import { CITY_DICT, tCity } from '../i18n/dict';
import { formatProvRecordSummary, formatShaclViolation } from '../i18n/domain';
import { setLang } from '../i18n/runtime';
import { personAt } from '../lib/city/mobility';
import { cityQueries } from '../lib/city/queries';
import { ALL_SOURCES, SOURCES, type SourceId } from '../lib/city/sources';
import { at } from '../lib/city/time';
import { termIn } from '../lib/geo/names';

const CJK_RE = /[\u4e00-\u9fff]/;

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
    removeItem(key: string) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
}

function setupBrowserGlobals(options: {
  href?: string;
  historyState?: unknown;
  storage?: ReturnType<typeof createMemoryStorage>;
}) {
  const href = options.href ?? 'https://example.github.io/vkg-public-demos/city/?day=0#stage';
  const parsed = new URL(href);
  const storage = options.storage ?? createMemoryStorage();
  const listeners = new Map<string, Set<(ev: unknown) => void>>();

  let currentState: unknown = options.historyState ?? { panel: 'agent' };
  const replaceStateCalls: Array<{ state: unknown; title: string; url: string }> = [];

  const mockLocation = {
    href: parsed.href,
    pathname: parsed.pathname,
    search: parsed.search,
    hash: parsed.hash,
  };

  const mockHistory = {
    get state() {
      return currentState;
    },
    replaceState(state: unknown, title: string, url: string) {
      replaceStateCalls.push({ state, title, url });
      currentState = state;
      const updated = new URL(url, parsed.origin);
      mockLocation.href = updated.href;
      mockLocation.pathname = updated.pathname;
      mockLocation.search = updated.search;
      mockLocation.hash = updated.hash;
    },
  };

  const mockWindow = {
    location: mockLocation,
    history: mockHistory,
    addEventListener(type: string, fn: (ev: unknown) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (ev: unknown) => void) {
      listeners.get(type)?.delete(fn);
    },
  };

  const mockDoc = {
    documentElement: { lang: 'zh-CN', dataset: { theme: 'dark' } },
    title: 'Initial',
    baseURI: 'https://example.github.io/vkg-public-demos/city/',
  };

  vi.stubGlobal('window', mockWindow);
  vi.stubGlobal('document', mockDoc);
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('location', mockLocation);

  return { storage, mockLocation, mockHistory, mockDoc, replaceStateCalls };
}

describe('demos/city unified vkg-i18n protocol & one-time legacy migration', () => {
  beforeEach(() => {
    resetLocaleStoreForTesting();
  });

  afterEach(() => {
    resetLocaleStoreForTesting();
    vi.unstubAllGlobals();
  });

  it('follows strict priority and performs one-time migration from legacy vkg-city-lang', () => {
    // 1. Valid URL ?lang= overrides storage and persists to vkg-public-demos-lang
    const s1 = createMemoryStorage({ [STORAGE_KEY]: 'zh', [LEGACY_CITY_KEY]: 'zh' });
    expect(resolveInitialLocale({ search: '?lang=en', storage: s1 })).toBe('en');
    expect(s1.getItem(STORAGE_KEY)).toBe('en');

    // 2. Invalid URL ?lang= falls back to STORAGE_KEY
    const s2 = createMemoryStorage({ [STORAGE_KEY]: 'zh', [LEGACY_CITY_KEY]: 'en' });
    expect(resolveInitialLocale({ search: '?lang=fr', storage: s2 })).toBe('zh');

    // 3. One-time migration from legacy vkg-city-lang when STORAGE_KEY is absent
    const s3 = createMemoryStorage({ [LEGACY_CITY_KEY]: 'en' });
    expect(resolveInitialLocale({ search: '', storage: s3 })).toBe('en');
    expect(s3.getItem(STORAGE_KEY)).toBe('en');

    // 4. Default fallback is 'zh'
    expect(resolveInitialLocale({ search: '', storage: createMemoryStorage() })).toBe('zh');
  });

  it('toggles locale in place via history.replaceState without reloading and syncs document/portal href', () => {
    const env = setupBrowserGlobals({
      href: 'https://example.github.io/vkg-public-demos/city/?foo=bar#panel',
      historyState: { camera: 'overview' },
      storage: createMemoryStorage({ [LEGACY_CITY_KEY]: 'zh' }),
    });

    const initial = initLocale({ title: tCity('zh', 'page.documentTitle') });
    expect(initial).toBe('zh');
    expect(env.mockDoc.documentElement.lang).toBe('zh-CN');
    expect(buildPortalHref(getLocale())).toBe('../?lang=zh');

    const observed: string[] = [];
    const unsub = subscribeLocale((next) => observed.push(next));

    const nextEn = toggleLocale({ title: tCity('en', 'page.documentTitle') });
    expect(nextEn).toBe('en');
    expect(observed).toEqual(['en']);
    expect(env.mockDoc.documentElement.lang).toBe('en');
    expect(env.mockDoc.title).toBe(tCity('en', 'page.documentTitle'));
    expect(env.storage.getItem(STORAGE_KEY)).toBe('en');
    expect(buildPortalHref(getLocale())).toBe('../?lang=en');
    expect(env.replaceStateCalls).toHaveLength(1);
    expect(env.replaceStateCalls[0].state).toEqual({ camera: 'overview' });
    expect(env.replaceStateCalls[0].url).toBe('/vkg-public-demos/city/?foo=bar&lang=en#panel');

    const nextZh = toggleLocale({ title: tCity('zh', 'page.documentTitle') });
    expect(nextZh).toBe('zh');
    expect(observed).toEqual(['en', 'zh']);
    expect(env.mockDoc.documentElement.lang).toBe('zh-CN');
    expect(env.replaceStateCalls).toHaveLength(2);
    expect(env.replaceStateCalls[1].url).toBe('/vkg-public-demos/city/?foo=bar&lang=zh#panel');

    unsub();
  });
});

describe('demos/city dictionary parity, SHACL localization & anti-CJK leak checks', () => {
  beforeEach(() => {
    resetLocaleStoreForTesting();
  });

  afterEach(() => {
    resetLocaleStoreForTesting();
    vi.unstubAllGlobals();
  });

  it('maintains 100% key and placeholder parity between zh and en with zero untranslated CJK in en', () => {
    const parity = checkDictionaryParity(CITY_DICT);
    expect(parity).toEqual({
      ok: true,
      missingInEn: [],
      missingInZh: [],
      placeholderMismatches: [],
      emptyEntries: [],
    });

    const leaks = findUntranslatedCjkInEn(CITY_DICT.en, ['common.toggleLabel']);
    expect(leaks).toEqual([]);
  });

  it('translates compound road/intersection names to English even when active locale is zh', () => {
    setLang('zh');
    const enNode = termIn('梧桐路 × 人民路', 'en');
    const enRoad = termIn('梧桐路（文华街—人民路）', 'en');
    const enGate = termIn('梧桐路（人民路—南口）', 'en');
    expect(enNode).not.toMatch(CJK_RE);
    expect(enRoad).not.toMatch(CJK_RE);
    expect(enGate).not.toMatch(CJK_RE);
    expect(enNode).toContain('Parasol Road');
    expect(enRoad).toContain('Parasol Road');
    expect(enGate).toContain('south end');
  });

  it('localizes all 10 v1.0 + v1.1 SHACL violation rules cleanly in zh and en', () => {
    const samples = [
      { path: 'https://vkg.city/ontology#openAmbulanceRoutes', sourceShape: 'HospitalMinAmbulanceRoutesProp', message: 'Hospital lifeline violation' },
      { path: 'https://vkg.city/ontology#greenSeconds', sourceShape: 'SignalGreenRangeProp', message: 'greenSeconds out of bounds' },
      { path: 'https://vkg.city/ontology#pedestrianClearanceSec', sourceShape: 'SignalPedestrianMinProp', message: 'pedestrianClearanceSec < 8' },
      { path: 'https://vkg.city/ontology#corridorClearanceOk', sourceShape: 'CorridorClearanceProp', message: 'selected bypass segment is blocked or flooded' },
      { path: 'https://vkg.city/ontology#bypassCapacityPct', sourceShape: 'BypassCapacityProp', message: 'bypass corridor effective capacity < 40%' },
      { path: 'https://vkg.city/ontology#pumpPowerPct', sourceShape: 'PumpPowerRangeProp', message: 'pumpPowerPct out of range' },
      { path: 'https://vkg.city/ontology#gridHeadroomOk', sourceShape: 'PumpGridHeadroomProp', message: 'insufficient grid headroom' },
      { path: 'https://vkg.city/ontology#waterDepthCm', sourceShape: 'FloodSensorDepthRangeProp', message: 'waterDepthCm invalid' },
      { path: 'https://vkg.city/ontology#sensorStatus', sourceShape: 'FloodSensorStatusEnumProp', message: 'sensorStatus invalid' },
      { path: 'https://vkg.city/ontology#linkedPumpOperational', sourceShape: 'FloodSensorLinkedPumpProp', message: 'linked drainage pump must remain operational' },
    ];

    for (const sample of samples) {
      const zhMsg = formatShaclViolation(sample, 'zh');
      const enMsg = formatShaclViolation(sample, 'en');
      expect(zhMsg).toMatch(CJK_RE);
      expect(enMsg).not.toMatch(CJK_RE);
      expect(enMsg.length).toBeGreaterThan(10);
    }
  });

  it('renders clean zh and en HTML templates with portal back link, ARIA toggle, and zero CJK leaks in en', () => {
    setLang('zh');
    const htmlZh = renderCityPage('zh');
    expect(htmlZh).toContain('href="../?lang=zh"');
    expect(htmlZh).toContain('← 全部演示');
    expect(htmlZh).toContain('VKG × 城市数据融合');
    expect(htmlZh).toContain('中文 · EN');
    expect(htmlZh).toContain('aria-pressed="false"');

    setLang('en');
    const htmlEn = renderCityPage('en');
    expect(htmlEn).toContain('href="../?lang=en"');
    expect(htmlEn).toContain('← All Demos');
    expect(htmlEn).toContain('VKG × Urban data fusion');
    expect(htmlEn).toContain('EN · 中文');
    expect(htmlEn).toContain('aria-pressed="true"');

    // Strip the intentional bilingual toggle label ("EN · 中文") and the verbatim @zh rdfs:label inside ontology.ttl
    const stripped = htmlEn
      .replaceAll('EN · 中文', 'EN · ZH')
      .replaceAll('VKG 智慧城市动态本体 v1.0', 'VKG Smart City Dynamic Ontology v1.0')
      .replaceAll('VKG 智慧城市动态本体 v1.1（内涝积水监测扩展）', 'VKG Smart City Dynamic Ontology v1.1');
    expect(stripped).not.toMatch(CJK_RE);

    for (let d = 0; d < 7; d++) {
      const markersEn = renderMarkersHtml(d, 'en');
      expect(markersEn).not.toMatch(CJK_RE);
    }
  });
});

describe('demos/city in-place locale switching preserves PGlite DB, Wiki, Proposals, BYOK & PROV-O', () => {
  let engine: CityEngine;
  const fullSources = new Set<SourceId>(ALL_SOURCES);

  beforeAll(async () => {
    resetLocaleStoreForTesting();
    setLang('zh');
    engine = createCityEngine();
    await engine.init();
  }, 30_000);

  afterAll(async () => {
    await engine.close();
    resetLocaleStoreForTesting();
    clearByokApiKey();
    vi.unstubAllGlobals();
  });

  it('preserves live PGlite state, pending proposal, BYOK key, Wiki, and PROV-O chain across zh <-> en switches', async () => {
    const env = setupBrowserGlobals({
      href: 'https://example.github.io/vkg-public-demos/city/?tab=agent#workbench',
      historyState: { keep: 1 },
      storage: createMemoryStorage(),
    });
    initLocale({ title: tCity('zh', 'page.documentTitle') });

    const rush = at(0, 18, 15);
    const storm = at(4, 15, 0);

    // 1. Mutate DB in zh: commit Playbook #1, reject Playbook #4, evolve to v1.1, create pending proposal, set BYOK key
    const pb1 = await engine.runPlaybook('hospital_signal_opt', {
      simTime: rush,
      sources: fullSources,
      detail: true,
    });
    await engine.executeProposal(pb1.proposal!.proposalId, 'Operator Zh');

    const pb4 = await engine.runPlaybook('guardrail_block_hospital', {
      simTime: rush,
      sources: fullSources,
      detail: true,
    });
    const rejRes = await engine.executeProposal(pb4.proposal!.proposalId, 'Auditor Zh');
    expect(rejRes.messageZh).toMatch(CJK_RE);
    expect(rejRes.messageEn).not.toMatch(CJK_RE);

    const evoRes = await engine.evolveToV11(storm);
    expect(evoRes.activeVersion).toBe('v1.1');

    const pendingTurn = await engine.invokeTool(
      'dispatch_flood_sensor_pump',
      { sensorId: 'FS-01', targetPowerPct: 92 },
      { simTime: storm, sources: fullSources, detail: true },
    );
    const pendingProposal = pendingTurn.proposal!;
    expect(pendingProposal.status).toBe('pending');
    const preservedProposalId = pendingProposal.proposalId;
    const preservedStateRev = pendingProposal.stateRevision;
    const revBeforeSwitch = engine.getStateRevision();

    setByokApiKey('sk-preserved-in-memory-key');

    const auditBefore = await engine.listAudit(50);
    expect(auditBefore.verification.valid).toBe(true);
    expect(auditBefore.records.length).toBeGreaterThanOrEqual(3);
    const hashesBefore = auditBefore.records.map((r) => r.entryHash);

    // 2. Switch zh -> en in place via vkg-i18n (zero reload!)
    const nextLocale = toggleLocale({ title: tCity('en', 'page.documentTitle') });
    expect(nextLocale).toBe('en');
    expect(env.replaceStateCalls.at(-1)?.url).toBe(
      '/vkg-public-demos/city/?tab=agent&lang=en#workbench',
    );

    // Verify PGlite DB, v1.1 evolution, pending proposal, and in-memory BYOK key remain 100% intact
    expect(engine.isReady()).toBe(true);
    expect(engine.getActiveVersion()).toBe('v1.1');
    expect(engine.getStateRevision()).toBe(revBeforeSwitch);
    expect(getByokApiKey()).toBe('sk-preserved-in-memory-key');
    const preservedProp = engine.getProposal(preservedProposalId);
    expect(preservedProp?.status).toBe('pending');
    expect(preservedProp?.stateRevision).toBe(preservedStateRev);

    const pg = engine.getPgRuntime();
    const sensorCountRes = await pg.query<{ cnt: number }>(
      'SELECT COUNT(*)::INTEGER AS cnt FROM hydro_ext.flood_sensors',
    );
    expect(sensorCountRes.rows[0].cnt).toBe(4);

    // 3. Re-render Hospital & Flood Sensor Wiki dossiers in 'en' preserving open YAML disclosure
    const hospitalWiki = await engine.getEntityWiki('building:10', {
      simTime: rush,
      sources: fullSources,
      detail: true,
    });
    const hospitalHtmlEn = renderWikiDossierHtml(hospitalWiki, {
      simTime: rush,
      collapsed: false,
      canBack: true,
      canForward: false,
      yamlOpen: true,
    });
    expect(hospitalHtmlEn).toContain('data-wiki-frontmatter open');
    expect(hospitalHtmlEn).toContain('City Hospital');
    expect(hospitalHtmlEn).not.toMatch(CJK_RE);

    const fsWiki = await engine.getEntityWiki('flood_sensor:FS-01', {
      simTime: storm,
      sources: fullSources,
      detail: true,
    });
    const fsHtmlEn = renderWikiDossierHtml(fsWiki, {
      simTime: storm,
      collapsed: false,
      canBack: false,
      canForward: false,
      yamlOpen: true,
    });
    expect(fsHtmlEn).toContain('FS-01');
    expect(fsHtmlEn).not.toMatch(CJK_RE);

    // 4. Verify all infoCard targets render cleanly in 'en' with zero CJK leaks
    const queriesEn = cityQueries();
    const usage: ClassUsage = new Map();
    for (const q of queriesEn) {
      const r = q.run({ t: q.suggest, sources: fullSources, detail: true });
      for (const cls of r.classes) {
        usage.set(cls, [...(usage.get(cls) ?? []), q.id]);
      }
    }
    const infoTargets: InfoTarget[] = [
      ...SOURCES.map((s) => ({ type: 'source', id: s.id }) as InfoTarget),
      { type: 'layer', id: 'data' },
      { type: 'layer', id: 'mapping' },
      { type: 'layer', id: 'graph' },
      { type: 'layer', id: 'ontology' },
      { type: 'class', name: ':Hospital' },
      { type: 'class', name: ':EmergencyVehicle' },
      { type: 'class', name: ':DrainagePump' },
      { type: 'class', name: ':FloodSensor' },
    ];
    for (const target of infoTargets) {
      const cardHtml = infoCard(target, fullSources, queriesEn, null, usage, 'v1.1')
        .replaceAll('VKG 智慧城市动态本体 v1.0', 'VKG Smart City Dynamic Ontology v1.0')
        .replaceAll('VKG 智慧城市动态本体 v1.1（内涝积水监测扩展）', 'VKG Smart City Dynamic Ontology v1.1');
      expect(cardHtml).not.toMatch(CJK_RE);
    }

    // 5. Verify all 12 PGlite queries + cached mobility personAt render in 'en' with zero CJK leaks
    const catalogEn = engine.listQueries();
    expect(catalogEn).toHaveLength(12);
    for (const q of catalogEn) {
      expect(q.title).not.toMatch(CJK_RE);
      expect(q.description).not.toMatch(CJK_RE);
      const qRes = await engine.runQuery(q.id, { t: q.suggest, sources: fullSources, detail: true });
      expect(qRes.summary).not.toMatch(CJK_RE);
      for (const note of qRes.notes) expect(note).not.toMatch(CJK_RE);
      for (const row of qRes.rows) {
        expect(row.title).not.toMatch(CJK_RE);
        expect(row.detail).not.toMatch(CJK_RE);
      }
    }
    const pStateEn = personAt('P01', rush);
    expect(pStateEn?.leg.label).toBeTruthy();
    expect(pStateEn?.leg.label).not.toMatch(CJK_RE);

    // 6. Verify PROV-O records localize read-only without mutating hash chain
    const auditEn = await engine.listAudit(50);
    expect(auditEn.verification.valid).toBe(true);
    expect(auditEn.records.map((r) => r.entryHash)).toEqual(hashesBefore);
    for (const rec of auditEn.records) {
      const frozen = Object.freeze({ ...rec });
      const beforeJson = JSON.stringify(frozen);
      const zhSummary = formatProvRecordSummary(frozen, 'zh');
      const enSummary = formatProvRecordSummary(frozen, 'en');
      expect(zhSummary).toMatch(CJK_RE);
      expect(enSummary).not.toMatch(CJK_RE);
      expect(JSON.stringify(frozen)).toBe(beforeJson);
    }

    // 7. Execute the pre-switch pending proposal AFTER switching to 'en'
    const execAfterSwitch = await engine.executeProposal(preservedProposalId, 'Operator En');
    expect(execAfterSwitch.committed).toBe(true);
    expect(execAfterSwitch.chainVerification.valid).toBe(true);

    // 8. Switch back en -> zh in place and verify Chinese rendering resumes cleanly
    const backZh = toggleLocale({ title: tCity('zh', 'page.documentTitle') });
    expect(backZh).toBe('zh');
    const hospitalHtmlZh = renderWikiDossierHtml(hospitalWiki, {
      simTime: rush,
      collapsed: false,
      canBack: true,
      canForward: false,
      yamlOpen: true,
    });
    expect(hospitalHtmlZh).toContain('市立医院');
    expect(personAt('P01', rush)?.leg.label).toMatch(CJK_RE);
  }, 30_000);
});
