import {sourceCatalog} from './lib/city/sourceCatalog';
import { escapeHtml } from 'vkg-3d-layers/html';
import {
  buildPortalHref,
  getLocaleToggleMeta,
  type Locale,
} from 'vkg-i18n';
import { renderIcon, renderWeatherIcon } from './city/icons';
import { HERO_WIKI_SHORTCUTS } from './engine/cityWiki';
import { CITY_PLAYBOOKS } from './engine/playbooks';
import { CITY_SEMANTIC_BUNDLES } from './engine/semanticBundles';
import { tCity, type CityMessageKey } from './i18n/dict';
import { dayMarkers } from './lib/city/calendar';
import { cityQueries, queryGroups } from './lib/city/queries';
import { ALL_SOURCES, SOURCES, sourceById } from './lib/city/sources';
import { DAY_END, DAYS, dayOf, formatTime, hours, timeOfDay } from './lib/city/time';
import { DAY_WEATHER, observationAt } from './lib/city/weather';
import { termIn } from './lib/geo/names';
import { highlight } from './lib/highlight';

const cityToggle = (lang: Locale) => {
  const meta = getLocaleToggleMeta(lang);
  return lang === 'en' ? { ...meta, label: 'EN · ZH' } : meta;
};

const percent = (seconds: number) => (seconds / DAY_END) * 100;

const PRESET_KEY_MAP: Record<string, CityMessageKey> = {
  all: 'ui.presetAll',
  gis: 'ui.presetGis',
  mobility: 'ui.presetMobility',
  people: 'ui.presetPeople',
};

const READING_LINKS: ReadonlyArray<{ title: string; metaKey: CityMessageKey; href: string }> = [
  { title: 'Ontop VKG', metaKey: 'page.reading0Meta', href: 'https://ontop-vkg.org/' },
  { title: 'W3C SHACL', metaKey: 'page.reading1Meta', href: 'https://www.w3.org/TR/shacl/' },
  { title: 'W3C PROV-O', metaKey: 'page.reading2Meta', href: 'https://www.w3.org/TR/prov-o/' },
  { title: 'W3C SOSA/SSN', metaKey: 'page.reading3Meta', href: 'https://www.w3.org/TR/vocab-ssn/' },
];

export function renderMarkersHtml(day: number, lang: Locale): string {
  return dayMarkers(day)
    .map((m) => {
      const rightAligned = m.from >= hours(19) ? ' is-right-aligned' : '';
      return `
      <span
        class="marker marker-${m.kind}${rightAligned}"
        style="left:${percent(m.from)}%;width:${percent(m.to) - percent(m.from)}%"
        title="${escapeHtml(`${termIn(m.label, lang)} ${formatTime(m.from)}–${formatTime(m.to)}`)}"
      ><i>${escapeHtml(termIn(m.label, lang))}</i></span>`;
    })
    .join('');
}

export function renderRewritesHtml(lang: Locale): string {
  const queries = cityQueries();
  const variants = queries.flatMap((query, i) => [
    { query, index: i, variant: 'aggregate' as const, text: query.text },
    ...(query.detailText
      ? [{ query, index: i, variant: 'detail' as const, text: query.detailText }]
      : []),
  ]);

  return variants
    .map(
      ({ query, index, variant, text }) => `
      <article
        class="rewrite"
        data-city-panel="${query.id}"
        data-variant="${variant}"
        ${index !== 0 || variant !== 'aggregate' ? 'hidden' : ''}
      >
        <header class="rewrite-head">
          <span class="rewrite-index">${String(index + 1).padStart(2, '0')}</span>
          <div>
            <h3>
              ${escapeHtml(query.title)}
              ${query.personal ? `<span class="variant">${escapeHtml(tCity(lang, variant === 'detail' ? 'page.detail' : 'page.aggregate'))}</span>` : ''}
            </h3>
            <p>${escapeHtml(query.description)}</p>
          </div>
        </header>
        <div class="rewrite-grid">
          <div class="codebox">
            <p class="codebox-label">SPARQL</p>
            <pre><code>${highlight(text.sparql)}</code></pre>
          </div>
          <span class="rewrite-arrow" aria-hidden="true">${renderIcon('arrow-right', 18)}</span>
          <div class="codebox">
            <p class="codebox-label">${escapeHtml(tCity(lang, 'page.sqlLabel'))}</p>
            <pre><code>${highlight(text.sql)}</code></pre>
          </div>
        </div>
      </article>`,
    )
    .join('');
}

export function renderSourceCardsHtml(lang: Locale): string {
  return SOURCES.map(
    (source) => `
      <li class="source-card spotlight" style="--source:${source.color}">
        <p class="source-system">${escapeHtml(source.system)}</p>
        <h3>${escapeHtml(source.name)}</h3>
        <p class="source-desc">${escapeHtml(source.description)}</p>
        <p class="source-tables">${source.tables.map((table) => `<code>${escapeHtml(`${source.catalog}.${table}`)}</code>`).join('')}</p>
        <p class="source-refresh">${escapeHtml(tCity(lang, 'page.refresh'))}${escapeHtml(source.refresh)}</p>
      </li>`,
  ).join('');
}

export function renderReadingHtml(lang: Locale): string {
  return READING_LINKS.map(
    (item) => `
      <li>
        <a href="${escapeHtml(item.href)}" target="_blank" rel="noopener noreferrer">
          <span class="reading-title">${escapeHtml(item.title)}</span>
          <span class="reading-meta">${escapeHtml(tCity(lang, item.metaKey))}</span>
          ${renderIcon('arrow-up-right', 16)}
        </a>
      </li>`,
  ).join('');
}

function renderPointsHtml(lang: Locale): string {
  const points: ReadonlyArray<[Parameters<typeof renderIcon>[0], CityMessageKey, CityMessageKey]> = [
    ['sparkles', 'page.point1Title', 'page.point1Text'],
    ['rotate', 'page.point2Title', 'page.point2Text'],
    ['layers', 'page.point3Title', 'page.point3Text'],
  ];
  return points
    .map(
      ([icon, titleKey, textKey]) => `
      <li class="point spotlight">
        <span class="point-icon">${renderIcon(icon, 20)}</span>
        <h3>${escapeHtml(tCity(lang, titleKey))}</h3>
        <p>${escapeHtml(tCity(lang, textKey))}</p>
      </li>`,
    )
    .join('');
}

export function renderCityPage(lang: Locale): string {
  const queries = cityQueries();
  const first = queries[0];
  const initial = first.run({ t: first.suggest, sources: new Set(ALL_SOURCES), detail: true });
  const initialDay = dayOf(first.suggest);
  const observation = observationAt(first.suggest);
  const baseHref =
    typeof document !== 'undefined' && document.baseURI ? document.baseURI : 'http://localhost/';
  const heroArtUrl = new URL(`${import.meta.env.BASE_URL}art/hero-city.webp`, baseHref).href;
  const v10Bundle = CITY_SEMANTIC_BUNDLES['v1.0'];
  const toggleMeta = cityToggle(lang);
  const portalHref = buildPortalHref(lang);
  const isDark =
    typeof document === 'undefined' || document.documentElement?.dataset?.theme !== 'light';

  const presets = ['all', 'gis', 'mobility', 'people'].map((id) => ({
    id,
    label: tCity(lang, PRESET_KEY_MAP[id]),
  }));

  const daysHtml = DAYS.map((day) => {
    const weather = DAY_WEATHER[day.index];
    return `
      <button
        type="button"
        class="day day-${weather.kind}"
        data-city-day="${day.index}"
        aria-pressed="${day.index === initialDay ? 'true' : 'false'}"
        title="${escapeHtml(`${termIn(day.label, lang)} · ${termIn(weather.summary, lang)} · ${weather.low}–${weather.high}°C`)}"
      >
        <span class="day-label">${escapeHtml(termIn(day.label, lang))}</span>
        ${renderWeatherIcon(weather.kind)}
        <span class="day-temp">
          ${weather.high}°<i>${weather.low}°</i>
        </span>
      </button>`;
  }).join('');

  const groupTabsHtml = queryGroups()
    .map(
      (group, i) => `
      <button
        type="button"
        role="tab"
        aria-selected="${i === 0 ? 'true' : 'false'}"
        data-group-tab="${group.id}"
      >${escapeHtml(group.label)}</button>`,
    )
    .join('');

  const queriesHtml = queries
    .map(
      (query, i) => `
      <button
        type="button"
        data-city-query="${query.id}"
        data-group="${query.group}"
        aria-pressed="${i === 0 ? 'true' : 'false'}"
        ${query.group !== first.group ? 'hidden' : ''}
      >
        <span class="q-index">${String(i + 1).padStart(2, '0')}</span>
        <span class="q-body">
          <span class="q-title">${escapeHtml(query.title)}</span>
          <span class="q-feature">${escapeHtml(query.sources.map((id) => SOURCES.find((s) => s.id === id)!.name).join(' + '))}</span>
        </span>
      </button>`,
    )
    .join('');

  const playbooksHtml = CITY_PLAYBOOKS.map(
    (pb) => `
      <button
        type="button"
        class="playbook-card${pb.isNegativeGuardrailDemo ? ' is-danger' : ''}"
        data-playbook-btn="${pb.id}" aria-pressed="false"
      >
        <span class="playbook-copy"><span class="playbook-badge">${escapeHtml(lang === 'en' ? pb.badgeEn : pb.badgeZh)}</span>
        <strong class="playbook-title">${escapeHtml(lang === 'en' ? pb.titleEn : pb.titleZh)}</strong>
        <span class="playbook-desc">${escapeHtml(lang === 'en' ? pb.summaryEn : pb.summaryZh)}</span></span>
        <span class="playbook-run">${escapeHtml(tCity(lang, 'agent.run'))}</span>
      </button>`,
  ).join('');

  const wikiShortcutsHtml = HERO_WIKI_SHORTCUTS.map(
    (item) => `
      <button
        type="button"
        class="wiki-chip"
        data-wiki-jump="${escapeHtml(item.entityKey)}"
        data-min-version="${item.minVersion}"
        ${item.minVersion === 'v1.1' ? 'hidden' : ''}
      >${escapeHtml(lang === 'en' ? item.labelEn : item.labelZh)}</button>`,
  ).join('');

  const sourcesHtml = SOURCES.map(
    (source) => `
      <li data-source-row="${source.id}">
        <label class="source" style="--source:${source.color}">
          <input type="checkbox" checked data-source="${source.id}" />
          <span class="source-dot" aria-hidden="true"></span>
          <span class="source-body">
            <span class="source-name">${escapeHtml(source.name)}</span>
            <span class="source-system">${escapeHtml(source.system)}</span>
          </span>
          <span class="source-need" data-source-need="${source.id}" hidden>${escapeHtml(tCity(lang, 'ui.need'))}</span>
          <span class="source-switch" aria-hidden="true"><span></span></span>
        </label>
        <button type="button" disabled class="source-sample" data-sample="${source.id}"><b>${sourceCatalog[source.id].badge}</b><small>${lang==='zh'?'样本':'Sample'}</small></button>
        <button
          type="button"
          class="source-info"
          data-info-source="${source.id}"
          aria-label="${escapeHtml(tCity(lang, 'ui.aboutSource', { name: source.name }))}"
          title="${escapeHtml(tCity(lang, 'ui.about'))}"
        >i</button>
      </li>`,
  ).join('');

  return `
    <header class="city-topbar">
      <div class="container city-topbar-inner">
        <div class="topbar-brand">
          <a class="topbar-back" data-portal-back href="${escapeHtml(portalHref)}" title="${escapeHtml(tCity(lang, 'common.portalBackTitle'))}">${escapeHtml(tCity(lang, 'common.portalBackLabel'))}</a>
          <span class="topbar-title" data-i18n="page.title">${escapeHtml(tCity(lang, 'page.title'))}</span>
        </div>
        <div class="topbar-actions">
          <button type="button" class="cp-launch" data-copilot-launch aria-expanded="false">
            ${renderIcon('sparkles', 18)}<span data-i18n="chat.open">${escapeHtml(tCity(lang,'chat.open'))}</span>
          </button>
          <span class="topbar-pill is-ver" data-topbar-version>v1.0 · PGlite</span>
          <button type="button" class="topbar-pill" data-lang-toggle="${escapeHtml(toggleMeta.nextLocale)}" title="${escapeHtml(toggleMeta.ariaLabel)}" aria-label="${escapeHtml(toggleMeta.ariaLabel)}" aria-pressed="${String(toggleMeta.ariaPressed)}">${escapeHtml(toggleMeta.label)}</button>
          <button type="button" class="topbar-pill" data-theme-toggle>${escapeHtml(tCity(lang, isDark ? 'common.themeDark' : 'common.themeLight'))}</button>
        </div>
      </div>
    </header>

    <main id="main">
      <section class="page-header">
        <div class="backdrop dot-grid" aria-hidden="true"></div>
        <div class="container">
          <span class="art line-art" style="--src:url(${heroArtUrl})" aria-hidden="true"></span>
          <p class="label" data-i18n="page.label">${escapeHtml(tCity(lang, 'page.label'))}</p>
          <h1 data-i18n="page.title">${escapeHtml(tCity(lang, 'page.title'))}</h1>
          <p class="description" data-i18n="page.description">${escapeHtml(tCity(lang, 'page.description'))}</p>
        </div>
      </section>

      <section class="wide" data-i18n-aria="page.scene" aria-label="${escapeHtml(tCity(lang, 'page.scene'))}">
        <div class="city xp" data-city>
          <div class="city-modes">
            <div class="view-switch" role="group" data-i18n-aria="ui.view" aria-label="${escapeHtml(tCity(lang, 'ui.view'))}">
                  <button type="button" data-city-view="city" aria-pressed="true">
                    ${renderIcon('map', 15)}
                    <span data-i18n="ui.city">${escapeHtml(tCity(lang, 'ui.city'))}</span>
                  </button>
                  <button type="button" data-city-view="layers" aria-pressed="false">
                    ${renderIcon('layers', 15)}
                    <span data-i18n="ui.layers">${escapeHtml(tCity(lang, 'ui.layers'))}</span>
                  </button>
                  <button type="button" data-city-view="builder" aria-pressed="false"><span>${lang==='zh'?'本体构造':'Builder'}</span></button>
                </div>
            <nav class="solo-bar"></nav>
          </div>
          <div data-builder class="ob"></div>
          <div class="stage city-stage" data-city-stage>
            <dialog class="sample-dialog"><form method="dialog"><button>×</button></form><div class="source-payload"></div></dialog>
            <section class="solo-inspector" data-inspector hidden></section>
            <div class="viewport" data-city-viewport>
              <div class="pins" data-city-pins aria-hidden="true"></div>
              <p class="status" data-city-status role="status"></p>
              <div class="top">
                <div class="days" role="group" data-i18n-aria="ui.days" aria-label="${escapeHtml(tCity(lang, 'ui.days'))}">${daysHtml}</div>
                <div class="hud" aria-live="polite">
                  <span class="hud-clock" data-city-clock>${escapeHtml(formatTime(first.suggest))}</span>
                  <span class="hud-weather" data-city-weather>${escapeHtml(termIn(observation.condition, lang))} · ${Math.round(observation.temperature)}°C · ${escapeHtml(tCity(lang, 'ui.humidity'))} ${observation.humidity}%</span>
                  <span class="hud-db" data-city-db-status>${escapeHtml(tCity(lang, 'ui.dbBoot'))}</span>
                </div>
              </div>
              <div class="agent-toast" data-agent-toast role="status" hidden></div>
              <div class="detail-card" data-city-card hidden aria-live="polite"></div>
            </div>

            <aside class="panel panel-queries" data-i18n-aria="ui.queries" aria-label="${escapeHtml(tCity(lang, 'ui.queries'))}">
              <div class="workbench-tabs" role="tablist">
                <button type="button" role="tab" aria-selected="true" data-workbench-tab="queries" data-i18n="ui.tabQueries">${escapeHtml(tCity(lang, 'ui.tabQueries'))}</button>
                <button type="button" role="tab" aria-selected="false" data-workbench-tab="rca" data-i18n="ui.tabRca">${escapeHtml(tCity(lang, 'ui.tabRca'))}</button>
                <button type="button" role="tab" aria-selected="false" data-workbench-tab="agent" data-i18n="ui.tabAgent">${escapeHtml(tCity(lang, 'ui.tabAgent'))}</button>
                <button type="button" role="tab" aria-selected="false" data-workbench-tab="evolution" data-i18n="ui.tabEvolution">${escapeHtml(tCity(lang, 'ui.tabEvolution'))}</button>
              </div>

              <div class="workbench-pane panel-body" data-workbench-panel="queries">
                <div class="group-tabs" role="tablist" data-i18n-aria="ui.groups" aria-label="${escapeHtml(tCity(lang, 'ui.groups'))}">${groupTabsHtml}</div>
                <div class="queries" data-queries-list>${queriesHtml}</div>
                <div class="privacy">
                  <span data-i18n="ui.people">${escapeHtml(tCity(lang, 'ui.people'))}</span>
                  <div class="segmented" role="group" data-i18n-aria="ui.peopleView" aria-label="${escapeHtml(tCity(lang, 'ui.peopleView'))}">
                    <button type="button" data-city-detail="false" aria-pressed="false" data-i18n="ui.aggregate">${escapeHtml(tCity(lang, 'ui.aggregate'))}</button>
                    <button type="button" data-city-detail="true" aria-pressed="true" data-i18n="ui.detail">${escapeHtml(tCity(lang, 'ui.detail'))}</button>
                  </div>
                </div>
                <div class="results" data-city-result>
                  <p class="results-head">${escapeHtml(tCity(lang, 'ui.results'))} <span>${escapeHtml(initial.summary)}</span></p>
                  <ul class="notes" role="list">${initial.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>
                  <ul role="list">
                    ${initial.rows.map((row) => `<li><span class="result${row.hit ? '' : ' is-miss'}"><span class="result-name">${escapeHtml(row.title)}</span><span class="result-detail">${escapeHtml(row.detail)}</span></span></li>`).join('')}
                  </ul>
                </div>
              </div>

              <div class="workbench-pane panel-body rca" data-workbench-panel="rca" hidden></div>
              <div class="workbench-pane panel-body" data-workbench-panel="agent" hidden>
                <p class="agent-guide" data-i18n="ui.playbooksHead">${escapeHtml(tCity(lang, 'ui.playbooksHead'))}</p>
                <div class="playbooks-grid">${playbooksHtml}</div>

                <p class="agent-notice" role="status" data-agent-notice hidden></p>
                <div class="proposal-box" data-proposal-card aria-live="polite" hidden></div>
                <div class="agent-trace" data-agent-trace hidden></div>

                <button type="button" data-copilot-launch class="cp-shortcut" aria-controls="city-model-api" aria-expanded="false">
                  <span data-i18n="chat.model">${escapeHtml(tCity(lang,'chat.model'))}</span>
                </button>
                <details class="agent-drawer" data-tool-drawer>
                  <summary><span data-i18n="agent.tools">${escapeHtml(tCity(lang, 'agent.tools'))}</span><span data-tool-count></span></summary>
                  <div class="direct-tools" data-direct-tools></div>
                </details>
              </div>

              <div class="workbench-pane panel-body" data-workbench-panel="evolution" hidden>
                <div class="evo-box">
                  <div class="evo-head">
                    <p class="panel-label" data-i18n="ui.evolutionTitle">${escapeHtml(tCity(lang, 'ui.evolutionTitle'))}</p>
                    <span class="wiki-ver-pill" data-active-version-badge>v1.0</span>
                  </div>
                  <p class="evo-desc" data-i18n="ui.evolutionDesc">${escapeHtml(tCity(lang, 'ui.evolutionDesc'))}</p>
                  <div class="evo-actions">
                    <button type="button" class="evo-btn-primary" data-evolve-v11 data-i18n="ui.evolveBtn">${escapeHtml(tCity(lang, 'ui.evolveBtn'))}</button>
                    <button type="button" class="evo-btn-secondary" data-switch-v10 hidden data-i18n="ui.switchV10Btn">${escapeHtml(tCity(lang, 'ui.switchV10Btn'))}</button>
                  </div>
                  <div class="evo-steps" data-evolution-steps></div>
                </div>

                <div class="audit-box">
                  <div class="evo-head">
                    <p class="panel-label" data-i18n="ui.auditTitle">${escapeHtml(tCity(lang, 'ui.auditTitle'))}</p>
                    <span class="audit-chain-badge" data-audit-chain-badge>${escapeHtml(tCity(lang, 'ui.auditChainPending'))}</span>
                  </div>
                  <div class="audit-list" data-audit-list></div>
                </div>
              </div>
            </aside>

            <aside class="panel panel-sources" data-i18n-aria="ui.sources" aria-label="${escapeHtml(tCity(lang, 'ui.sources'))}">
              <div class="wiki-finder">
                <input type="search" class="wiki-search-input" data-wiki-search data-i18n-placeholder="ui.wikiSearchPh" placeholder="${escapeHtml(tCity(lang, 'ui.wikiSearchPh'))}" />
                <div class="wiki-search-results" data-wiki-search-results hidden></div>
                <p class="panel-label" data-i18n="ui.wikiShortcuts">${escapeHtml(tCity(lang, 'ui.wikiShortcuts'))}</p>
                <div class="wiki-chips-row">${wikiShortcutsHtml}</div>
              </div>

              <div class="sources-head">
                <p class="panel-label" data-i18n="ui.sources">${escapeHtml(tCity(lang, 'ui.sources'))}</p>
                <span class="sources-count" data-city-source-count>${escapeHtml(tCity(lang, 'ui.connected', { count: SOURCES.length, total: SOURCES.length }))}</span>
              </div>
              <ul class="sources" role="list">${sourcesHtml}</ul>
              <div class="presets" role="group" data-i18n-aria="ui.presetsLabel" aria-label="${escapeHtml(tCity(lang, 'ui.presetsLabel'))}">
                ${presets.map((p) => `<button type="button" data-city-preset="${p.id}">${escapeHtml(p.label)}</button>`).join('')}
              </div>
              <p class="sources-hint" data-i18n="ui.sourcesHint">${escapeHtml(tCity(lang, 'ui.sourcesHint'))}</p>
              <button type="button" class="ontology-link" data-info-layer="ontology" data-ontology-link>${escapeHtml(tCity(lang, 'ui.ontologyLink'))}</button>
            </aside>

            <aside class="copilot" data-copilot hidden data-i18n-aria="chat.title" aria-label="${escapeHtml(tCity(lang,'chat.title'))}">
              <div class="cp-head">
                <div class="cp-title">
                  <strong data-i18n="chat.title">${escapeHtml(tCity(lang,'chat.title'))}</strong>
                  <span data-chat-model></span>
                </div>
                <details id="city-model-api" data-byok-dialog>
                  <summary data-byok-config-btn><span data-i18n="chat.model">${escapeHtml(tCity(lang,'chat.model'))}</span></summary>
                    <div class="byok-dialog-form">
                      <p class="byok-dialog-notice" data-i18n="ui.byokModalNotice">${escapeHtml(tCity(lang, 'ui.byokModalNotice'))}</p>
                      <div class="cp-presets">
                        <button type="button" data-preset="openai">OpenAI</button>
                        <button type="button" data-preset="deepseek">DeepSeek</button>
                        <button type="button" data-preset="ollama">Ollama</button>
                        <button type="button" data-preset="gateway" data-i18n="chat.gateway">${escapeHtml(tCity(lang,'chat.gateway'))}</button>
                      </div>
                      <label>
                        <span data-i18n="ui.byokBaseUrl">${escapeHtml(tCity(lang, 'ui.byokBaseUrl'))}</span>
                        <input type="url" data-byok-baseurl required placeholder="https://api.openai.com/v1" />
                      </label>
                      <label>
                        <span data-i18n="ui.byokModel">${escapeHtml(tCity(lang, 'ui.byokModel'))}</span>
                        <input type="text" data-byok-model required placeholder="gpt-4o-mini" />
                      </label>
                      <label>
                        <span data-i18n="ui.byokKey">${escapeHtml(tCity(lang, 'ui.byokKey'))}</span>
                        <input type="password" data-byok-apikey autocomplete="off" placeholder="sk-..." />
                      </label>
                      <p class="byok-dialog-status" data-byok-status></p>
                      <div class="byok-dialog-actions">
                        <button type="button" data-byok-test data-i18n="ui.byokTest">${escapeHtml(tCity(lang, 'ui.byokTest'))}</button>
                        <button type="button" class="is-primary" data-byok-save data-i18n="ui.byokSave">${escapeHtml(tCity(lang, 'ui.byokSave'))}</button>
                        <button type="button" data-byok-close data-i18n="ui.byokClose">${escapeHtml(tCity(lang, 'ui.byokClose'))}</button>
                      </div>
                      <div class="cp-config-options">
                        <button type="button" class="cp-local" data-chat-builtin data-i18n="chat.pause">${escapeHtml(tCity(lang,'chat.pause'))}</button>
                        <button type="button" data-byok-forget data-i18n="chat.forget">${escapeHtml(tCity(lang,'chat.forget'))}</button>
                      </div>
                      <div class="cp-remove" data-byok-confirmation hidden>
                        <p data-i18n="chat.forgetHint">${escapeHtml(tCity(lang,'chat.forgetHint'))}</p>
                        <button type="button" data-byok-cancel data-i18n="chat.cancel">${escapeHtml(tCity(lang,'chat.cancel'))}</button>
                        <button type="button" data-byok-confirm data-i18n="chat.confirmForget">${escapeHtml(tCity(lang,'chat.confirmForget'))}</button>
                      </div>
                    </div>
                </details>
                <button type="button" data-chat-clear data-i18n="chat.clear">${escapeHtml(tCity(lang,'chat.clear'))}</button>
                <button type="button" data-chat-close data-i18n-aria="chat.close" aria-label="${escapeHtml(tCity(lang,'chat.close'))}">×</button>
              </div>
              <div class="cp-controls">
                <div class="cp-modes" role="group" data-i18n-aria="chat.mode" aria-label="${escapeHtml(tCity(lang,'chat.mode'))}">
                  <button type="button" data-chat-mode="builtin" aria-pressed="true" data-i18n="chat.builtin">${escapeHtml(tCity(lang,'chat.builtin'))}</button>
                  <button type="button" data-chat-mode="external" aria-pressed="false" data-i18n="chat.external">${escapeHtml(tCity(lang,'chat.external'))}</button>
                </div>
                <button type="button" data-chat-examples aria-controls="city-examples" aria-expanded="true">
                  <span data-i18n="chat.examples">${escapeHtml(tCity(lang,'chat.examples'))}</span>
                  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
                </button>
              </div>
              <div class="cp-body">
                <div class="cp-thread" data-chat-thread>
                  <div data-chat-output aria-live="polite"></div>
                  <div data-chat-progress role="status" hidden></div>
                </div>
                <div id="city-examples" class="cp-tray" data-chat-tray>
                  <h3 data-chat-intro data-i18n="chat.ask">${escapeHtml(tCity(lang,'chat.ask'))}</h3>
                  <div data-chat-starters></div>
                </div>
              </div>
              <div class="cp-compose">
                <div class="cp-editor">
                  <textarea data-byok-prompt rows="2" maxlength="1000" data-i18n-placeholder="chat.input" data-i18n-aria="chat.input"
                    placeholder="${escapeHtml(tCity(lang,'chat.input'))}" aria-label="${escapeHtml(tCity(lang,'chat.input'))}"></textarea>
                  <button type="button" data-byok-send data-i18n="ui.byokSend">${escapeHtml(tCity(lang,'ui.byokSend'))}</button>
                  <button type="button" data-chat-stop hidden data-i18n="chat.stop">${escapeHtml(tCity(lang,'chat.stop'))}</button>
                </div>
                <div class="cp-hints">
                  <span data-i18n="chat.init" data-chat-loading>${escapeHtml(tCity(lang,'chat.init'))}</span>
                  <span data-i18n="chat.safe" data-chat-safe hidden>${escapeHtml(tCity(lang,'chat.safe'))}</span>
                  <span data-i18n="chat.privacy" data-chat-privacy hidden>${escapeHtml(tCity(lang,'chat.privacy'))}</span>
                </div>
              </div>
            </aside>

            <section class="tour" data-tour hidden data-mode="manual" data-minimized="false" aria-live="polite">
              <div class="tour-progress" data-tour-progress data-mode="manual" aria-hidden="true"><span data-tour-bar></span></div>
              <div class="tour-expanded" data-tour-expanded>
                <div class="tour-head" data-tour-drag-handle="" data-i18n-title="ui.cardDragHint" title="${escapeHtml(tCity(lang, 'ui.cardDragHint'))}">
                  <div class="tour-head-left">
                    <span class="card-drag-grip tour-drag-grip" aria-hidden="true">⋮⋮</span>
                    <p class="tour-step" data-tour-step></p>
                    <span class="tour-mode-pill" data-tour-mode-pill data-mode="manual">${escapeHtml(tCity(lang, 'ui.tourStatusManual'))}</span>
                  </div>
                  <div class="tour-head-controls">
                    <button
                      type="button"
                      class="tour-mode-toggle"
                      data-tour-autoplay-toggle=""
                      aria-pressed="false"
                      title="${escapeHtml(tCity(lang, 'ui.tourModeManualTitle'))}"
                    >${escapeHtml(tCity(lang, 'ui.tourModeManual'))}</button>
                    <button
                      type="button"
                      class="tour-minimize-btn"
                      data-tour-minimize-toggle=""
                      aria-expanded="true"
                      aria-label="${escapeHtml(tCity(lang, 'ui.tourMinimizeAria'))}"
                      title="${escapeHtml(tCity(lang, 'ui.tourMinimizeAria'))}"
                    >${escapeHtml(tCity(lang, 'ui.tourMinimize'))}</button>
                  </div>
                </div>
                <h3 class="tour-title" data-tour-title></h3>
                <p class="tour-text" data-tour-text></p>
                <div class="tour-actions">
                  <button type="button" class="tour-skip" data-tour-skip data-i18n="ui.tourSkip">${escapeHtml(tCity(lang, 'ui.tourSkip'))}</button>
                  <button type="button" class="tour-prev" data-tour-prev data-i18n="ui.tourPrev">${escapeHtml(tCity(lang, 'ui.tourPrev'))}</button>
                  <button type="button" class="tour-next" data-tour-next>${escapeHtml(tCity(lang, 'ui.tourNext'))}</button>
                </div>
              </div>
              <div class="tour-mini-bar" data-tour-mini-bar data-tour-drag-handle="" data-i18n-title="ui.cardDragHint" title="${escapeHtml(tCity(lang, 'ui.cardDragHint'))}" hidden>
                <span class="card-drag-grip tour-drag-grip" aria-hidden="true">⋮⋮</span>
                <span class="tour-mini-step" data-tour-mini-step></span>
                <span class="tour-mini-title" data-tour-mini-title></span>
                <button type="button" class="tour-mini-nav" data-tour-mini-prev aria-label="${escapeHtml(tCity(lang, 'ui.tourPrev'))}" title="${escapeHtml(tCity(lang, 'ui.tourPrev'))}">‹</button>
                <button type="button" class="tour-mini-nav" data-tour-mini-next aria-label="${escapeHtml(tCity(lang, 'ui.tourNext'))}" title="${escapeHtml(tCity(lang, 'ui.tourNext'))}">›</button>
                <button
                  type="button"
                  class="tour-minimize-btn"
                  data-tour-minimize-toggle=""
                  aria-expanded="false"
                  aria-label="${escapeHtml(tCity(lang, 'ui.tourExpandAria'))}"
                  title="${escapeHtml(tCity(lang, 'ui.tourExpandAria'))}"
                >${escapeHtml(tCity(lang, 'ui.tourExpand'))}</button>
              </div>
            </section>

            <div class="timeline" role="group" data-i18n-aria="ui.time" aria-label="${escapeHtml(tCity(lang, 'ui.time'))}">
              <button type="button" class="play" data-city-play aria-pressed="false" aria-label="${escapeHtml(tCity(lang, 'ui.play'))}">
                <svg class="when-paused" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14l12-7z" fill="currentColor"></path></svg>
                <svg class="when-playing" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"></path></svg>
              </button>
              <div class="speeds" role="group" data-i18n-aria="ui.speed" aria-label="${escapeHtml(tCity(lang, 'ui.speed'))}">
                ${[1, 10, 60, 300].map((s) => `<button type="button" data-city-speed="${s}" aria-pressed="${s === 10 ? 'true' : 'false'}">×${s}</button>`).join('')}
              </div>
              <div class="track">
                <div class="markers" aria-hidden="true" data-city-markers>${renderMarkersHtml(initialDay, lang)}</div>
                <input type="range" min="0" max="${DAY_END - 60}" step="60" value="${timeOfDay(first.suggest)}" data-i18n-aria="ui.time" aria-label="${escapeHtml(tCity(lang, 'ui.time'))}" data-city-time />
                <div class="ticks" aria-hidden="true">
                  ${[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => `<span style="left:${percent(hours(h))}%">${h}:00</span>`).join('')}
                </div>
              </div>
              <div class="timeline-tools">
                <button type="button" class="tour-button" data-city-tour>
                  ${renderIcon('sparkles', 15)}
                  <span data-i18n="ui.tour">${escapeHtml(tCity(lang, 'ui.tour'))}</span>
                </button>

                <button type="button" class="lang-switch" data-lang-toggle="${escapeHtml(toggleMeta.nextLocale)}" title="${escapeHtml(toggleMeta.ariaLabel)}" aria-label="${escapeHtml(toggleMeta.ariaLabel)}" aria-pressed="${String(toggleMeta.ariaPressed)}">
                  ${escapeHtml(toggleMeta.label)}
                </button>
                <button type="button" data-city-night aria-pressed="true" data-i18n-aria="ui.night" aria-label="${escapeHtml(tCity(lang, 'ui.night'))}" title="${escapeHtml(tCity(lang, 'ui.nightOn'))}">
                  ${renderIcon('moon', 16)}
                </button>
                <button type="button" data-city-reset data-i18n-aria="ui.reset" aria-label="${escapeHtml(tCity(lang, 'ui.reset'))}">
                  ${renderIcon('home', 16)}
                </button>
                <button type="button" data-city-fullscreen aria-pressed="false" aria-label="${escapeHtml(tCity(lang, 'ui.fullscreen'))}">
                  ${renderIcon('maximize', 16, 'when-normal')}
                  ${renderIcon('minimize', 16, 'when-full')}
                </button>
                <div class="view-hint" data-city-hint role="note" hidden>
                  <p class="view-hint-title" data-i18n="ui.hintTitle">${escapeHtml(tCity(lang, 'ui.hintTitle'))}</p>
                  <p data-i18n="ui.hint">${escapeHtml(tCity(lang, 'ui.hint'))}</p>
                  <div class="view-hint-actions">
                    <button type="button" class="view-hint-go" data-city-hint-go data-i18n="ui.hintGo">${escapeHtml(tCity(lang, 'ui.hintGo'))}</button>
                    <button type="button" class="view-hint-later" data-city-hint-close data-i18n="ui.hintLater">${escapeHtml(tCity(lang, 'ui.hintLater'))}</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <p class="footnote" data-i18n="page.footnote">${escapeHtml(tCity(lang, 'page.footnote'))}</p>
      </section>

      <section class="section" aria-labelledby="points-title">
        <div class="container">
          <header class="section-heading">
            <div><h2 id="points-title" data-i18n="page.pointsTitle">${escapeHtml(tCity(lang, 'page.pointsTitle'))}</h2></div>
          </header>
          <ul class="points" role="list" data-points-list>${renderPointsHtml(lang)}</ul>
        </div>
      </section>

      <section class="section section-rule">
        <div class="container">
          <details class="tech-evidence" data-tech-evidence>
            <summary class="tech-evidence-summary" data-i18n="page.evidenceSummary">${escapeHtml(tCity(lang, 'page.evidenceSummary'))}</summary>
            <div class="tech-evidence-body">
              <header class="section-heading">
                <div>
                  <h2 id="rewrite-title" data-i18n="page.rewriteTitle">${escapeHtml(tCity(lang, 'page.rewriteTitle'))}</h2>
                  <p data-i18n="page.rewriteDescription">${escapeHtml(tCity(lang, 'page.rewriteDescription'))}</p>
                </div>
              </header>
              <div class="codebox" style="margin-bottom:20px">
                <p class="codebox-label" data-i18n="page.liveSqlLabel">${escapeHtml(tCity(lang, 'page.liveSqlLabel'))}</p>
                <pre><code data-evidence-live-sql>${escapeHtml(tCity(lang, 'page.liveSqlWaiting'))}</code></pre>
              </div>
              <div data-rewrites-container>${renderRewritesHtml(lang)}</div>

              <header class="section-heading" style="margin-top:36px">
                <div>
                  <h2 id="mapping-title" data-i18n="page.mappingTitle">${escapeHtml(tCity(lang, 'page.mappingTitle'))}</h2>
                  <p data-i18n="page.mappingDescription">${escapeHtml(tCity(lang, 'page.mappingDescription'))}</p>
                </div>
              </header>
              <div class="mapping-grid">
                <div class="codebox">
                  <p class="codebox-label" data-i18n="page.mappingLabel">${escapeHtml(tCity(lang, 'page.mappingLabel'))}</p>
                  <pre><code data-evidence-mapping>${highlight(v10Bundle.mappingTurtle)}</code></pre>
                </div>
                <div class="codebox">
                  <p class="codebox-label" data-i18n="page.ontologyLabel">${escapeHtml(tCity(lang, 'page.ontologyLabel'))}</p>
                  <pre><code data-evidence-ontology>${highlight(v10Bundle.ontologyTurtle)}</code></pre>
                </div>
              </div>
              <div class="mapping-grid" style="margin-top:16px">
                <div class="codebox">
                  <p class="codebox-label" data-i18n="page.shaclLabel">${escapeHtml(tCity(lang, 'page.shaclLabel'))}</p>
                  <pre><code data-evidence-shacl>${highlight(v10Bundle.shaclTurtle)}</code></pre>
                </div>
                <div class="codebox">
                  <p class="codebox-label" data-i18n="page.schemaLabel">${escapeHtml(tCity(lang, 'page.schemaLabel'))}</p>
                  <pre><code data-evidence-schema>${escapeHtml(tCity(lang, 'page.schemaIntrospecting'))}</code></pre>
                </div>
              </div>
            </div>
          </details>
        </div>
      </section>

      <section class="section section-rule" aria-labelledby="sources-title">
        <div class="container">
          <header class="section-heading">
            <div>
              <h2 id="sources-title" data-i18n="page.sourcesTitle">${escapeHtml(tCity(lang, 'page.sourcesTitle'))}</h2>
              <p data-i18n="page.sourcesDescription">${escapeHtml(tCity(lang, 'page.sourcesDescription'))}</p>
            </div>
          </header>
          <ul class="source-cards" role="list" data-source-cards>${renderSourceCardsHtml(lang)}</ul>
        </div>
      </section>

      <section class="section section-rule" aria-labelledby="reading-title">
        <div class="container">
          <header class="section-heading">
            <div><h2 id="reading-title" data-i18n="page.readingTitle">${escapeHtml(tCity(lang, 'page.readingTitle'))}</h2></div>
          </header>
          <ul class="reading" role="list" data-reading-list>${renderReadingHtml(lang)}</ul>
        </div>
      </section>
    </main>

    <footer class="city-footer">
      <div class="container city-footer-inner">
        <span><span data-i18n="page.assetsCreditPrefix">${escapeHtml(tCity(lang, 'page.assetsCreditPrefix'))}</span><a href="https://kenney.nl" target="_blank" rel="noopener noreferrer">Kenney</a><span data-i18n="page.assetsCreditLicense">${escapeHtml(tCity(lang, 'page.assetsCreditLicense'))}</span></span>
        <span>
          <a href="../LICENSE">Apache-2.0</a> ·
          <a href="../THIRD_PARTY_NOTICES.md" data-i18n="page.notices">${escapeHtml(tCity(lang, 'page.notices'))}</a>
        </span>
      </div>
    </footer>
  `;
}

/**
 * Updates all static/chrome text, aria-labels, placeholders, portal back links,
 * and reference sections in place while preserving DOM identity of interactive
 * controls, open disclosures, modal inputs, checkbox states, and Three.js canvas.
 */
export function applyPageChromeLocale(app: HTMLElement, locale: Locale): void {
  const portalBack = app.querySelector<HTMLAnchorElement>('[data-portal-back]');
  if (portalBack) {
    portalBack.href = buildPortalHref(locale);
    portalBack.textContent = tCity(locale, 'common.portalBackLabel');
    portalBack.title = tCity(locale, 'common.portalBackTitle');
  }

  const toggleMeta = cityToggle(locale);
  for (const btn of app.querySelectorAll<HTMLButtonElement>('[data-lang-toggle]')) {
    btn.textContent = toggleMeta.label;
    btn.dataset.langToggle = toggleMeta.nextLocale;
    btn.setAttribute('title', toggleMeta.ariaLabel);
    btn.setAttribute('aria-label', toggleMeta.ariaLabel);
    btn.setAttribute('aria-pressed', String(toggleMeta.ariaPressed));
  }

  const themeBtn = app.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  if (themeBtn) {
    const isDark =
      typeof document === 'undefined' || document.documentElement?.dataset?.theme !== 'light';
    themeBtn.textContent = tCity(locale, isDark ? 'common.themeDark' : 'common.themeLight');
  }

  for (const el of app.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = el.dataset.i18n as CityMessageKey | undefined;
    if (key) el.textContent = tCity(locale, key);
  }

  for (const el of app.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
    const key = el.dataset.i18nAria as CityMessageKey | undefined;
    if (key) el.setAttribute('aria-label', tCity(locale, key));
  }

  for (const el of app.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    const key = el.dataset.i18nTitle as CityMessageKey | undefined;
    if (key) el.setAttribute('title', tCity(locale, key));
  }

  for (const el of app.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) {
    const key = el.dataset.i18nPlaceholder as CityMessageKey | undefined;
    if (key) el.placeholder = tCity(locale, key);
  }

  for (const btn of app.querySelectorAll<HTMLButtonElement>('[data-city-day]')) {
    const idx = Number(btn.dataset.cityDay);
    const day = DAYS[idx];
    const weather = DAY_WEATHER[idx];
    if (!day || !weather) continue;
    btn.title = `${termIn(day.label, locale)} · ${termIn(weather.summary, locale)} · ${weather.low}–${weather.high}°C`;
    const labelEl = btn.querySelector<HTMLElement>('.day-label');
    if (labelEl) labelEl.textContent = termIn(day.label, locale);
  }

  const groups = queryGroups();
  for (const tab of app.querySelectorAll<HTMLButtonElement>('[data-group-tab]')) {
    const group = groups.find((g) => g.id === tab.dataset.groupTab);
    if (group) tab.textContent = group.label;
  }

  for (const btn of app.querySelectorAll<HTMLButtonElement>('[data-playbook-btn]')) {
    const pb = CITY_PLAYBOOKS.find((p) => p.id === btn.dataset.playbookBtn);
    if (!pb) continue;
    const badge = btn.querySelector<HTMLElement>('.playbook-badge');
    const title = btn.querySelector<HTMLElement>('.playbook-title');
    const desc = btn.querySelector<HTMLElement>('.playbook-desc');
    if (badge) badge.textContent = locale === 'en' ? pb.badgeEn : pb.badgeZh;
    if (title) title.textContent = locale === 'en' ? pb.titleEn : pb.titleZh;
    if (desc) desc.textContent = locale === 'en' ? pb.summaryEn : pb.summaryZh;
  }

  for (const chip of app.querySelectorAll<HTMLButtonElement>('[data-wiki-jump]')) {
    const item = HERO_WIKI_SHORTCUTS.find((s) => s.entityKey === chip.dataset.wikiJump);
    if (item) chip.textContent = locale === 'en' ? item.labelEn : item.labelZh;
  }

  for (const row of app.querySelectorAll<HTMLElement>('[data-source-row]')) {
    const id = row.dataset.sourceRow;
    const source = id ? sourceById.get(id as (typeof SOURCES)[number]['id']) : undefined;
    if (!source) continue;
    const nameEl = row.querySelector<HTMLElement>('.source-name');
    const sysEl = row.querySelector<HTMLElement>('.source-system');
    const infoBtn = row.querySelector<HTMLButtonElement>('[data-info-source]');
    row.querySelector('small')!.textContent=locale==='zh'?'样本':'Sample';
    if (nameEl) nameEl.textContent = source.name;
    if (sysEl) sysEl.textContent = source.system;
    if (infoBtn) {
      infoBtn.setAttribute('aria-label', tCity(locale, 'ui.aboutSource', { name: source.name }));
      infoBtn.title = tCity(locale, 'ui.about');
    }
  }

  for (const btn of app.querySelectorAll<HTMLButtonElement>('[data-city-preset]')) {
    const key = PRESET_KEY_MAP[btn.dataset.cityPreset ?? ''];
    if (key) btn.textContent = tCity(locale, key);
  }

  const ontologyLink = app.querySelector<HTMLButtonElement>('[data-ontology-link]');
  if (ontologyLink) {
    ontologyLink.textContent = `${tCity(locale, 'ui.ontologyLink')}`;
  }

  const pointsList = app.querySelector<HTMLElement>('[data-points-list]');
  if (pointsList) {
    pointsList.innerHTML = renderPointsHtml(locale);
  }

  const rewritesContainer = app.querySelector<HTMLElement>('[data-rewrites-container]');
  if (rewritesContainer) {
    rewritesContainer.innerHTML = renderRewritesHtml(locale);
  }

  const sourceCardsList = app.querySelector<HTMLElement>('[data-source-cards]');
  if (sourceCardsList) {
    sourceCardsList.innerHTML = renderSourceCardsHtml(locale);
  }

  const readingList = app.querySelector<HTMLElement>('[data-reading-list]');
  if (readingList) {
    readingList.innerHTML = renderReadingHtml(locale);
  }

  const liveSqlEl = app.querySelector<HTMLElement>('[data-evidence-live-sql]');
  if (
    liveSqlEl &&
    (liveSqlEl.textContent === tCity('zh', 'page.liveSqlWaiting') ||
      liveSqlEl.textContent === tCity('en', 'page.liveSqlWaiting'))
  ) {
    liveSqlEl.textContent = tCity(locale, 'page.liveSqlWaiting');
  }

  const schemaEl = app.querySelector<HTMLElement>('[data-evidence-schema]');
  if (
    schemaEl &&
    (schemaEl.textContent === tCity('zh', 'page.schemaIntrospecting') ||
      schemaEl.textContent === tCity('en', 'page.schemaIntrospecting'))
  ) {
    schemaEl.textContent = tCity(locale, 'page.schemaIntrospecting');
  }
}
