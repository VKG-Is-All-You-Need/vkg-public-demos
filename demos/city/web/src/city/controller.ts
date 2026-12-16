import { createInspector } from './soloLayerView';
import {createBuilder,showSample} from './ontologyBuilder';
import {sourceCatalog} from '../lib/city/sourceCatalog';
import type {SoloLayer} from './layerFocus';
import {semanticKey} from '../engine/graphWiki';
/**
 * Interactive City Dynamic Ontology Controller:
 * - Staged async boot: immediate 3D GLB first-paint + background PGlite WASM init
 * - Coalesced async PGlite snapshots (non-blocking 60fps Three.js loop)
 * - LLM Wiki Entity Dossier with forward/back history, sparklines & [[WikiLinks]]
 * - Unified Ontology Tool Registry + 4 Playbooks + Human Approval Gate + BYOK
 * - Single-transaction v1.0 <-> v1.1 online ontology evolution + PROV-O audit chain
 */
import { escapeHtml } from 'vkg-3d-layers/html';
import { renderMarkersHtml } from '../appTemplate';
import { cases, rcaBucket, type CaseId, type RcaResult } from '../engine/cityRca';
import { renderRca } from './rcaView';
import { setupCopilot } from './copilot';
import type { SceneCommand } from '../engine/exploration';
import type { ActionExecutionResult, ActionProposal } from '../engine/cityActions';
import type { CityEngine } from '../engine/cityEngine';
import type { CityEvolutionResult } from '../engine/cityEvolution';
import type { OperationalSnapshotOverlay, PgCityQueryResult } from '../engine/cityQueriesPg';
import type { EntityWikiDossier, WikiSearchItem, WikiSelection } from '../engine/cityWiki';
import { parseEntityKey, selectionToEntityKey } from '../engine/cityWiki';
import { renderAgentResult, renderScenarioHeader, renderStages } from './agentView';
import { CITY_PLAYBOOKS, type PlaybookId, type PlaybookSpec, type PlaybookStepLog } from '../engine/playbooks';
import { CITY_SEMANTIC_BUNDLES, type CityQueryId, type SemanticVersionId } from '../engine/semanticBundles';
import { tCity, type CityMessageKey } from '../i18n/dict';
import {
  formatProvActionLabel,
  formatProvRecordSummary,
  formatProvStatusBadge,
} from '../i18n/domain';
import { currentLang, subscribeLocale, tr } from '../i18n/runtime';
import { shopById } from '../lib/city/commerce';
import { companyById, events } from '../lib/city/people';
import {
  cityQueries,
  type CityResult,
  type QueryGroup,
  type ResultRow,
} from '../lib/city/queries';
import { edgeById, nodeById } from '../lib/city/roads';
import { ALL_SOURCES, SOURCES, type SourceId } from '../lib/city/sources';
import {
  DAY,
  DAY_COUNT,
  DAY_END,
  dayOf,
  endOfDay,
  formatTime,
  startOfDay,
  timeOfDay,
} from '../lib/city/time';
import { tripsOf } from '../lib/city/traffic';
import { vehicleByOwner } from '../lib/city/vehicles';
import { observationAt } from '../lib/city/weather';
import { city } from '../lib/geo/city';
import { term } from '../lib/geo/names';
import { highlight } from '../lib/highlight';
import {
  DEFAULT_TOUR_CARD_MARGIN,
  attachFloatingCardDrag,
  toggleTourCardMinimized,
} from './floatingCardDrag';
import { infoCard, type ClassUsage } from './info';
import { prefersReducedMotion } from './lifecycle';
import type {
  CityScene,
  CityTourStep,
  FocusTarget,
  InfoTarget,
  Insets,
  SceneMetrics,
  Selection,
  SelectionInfo,
  View,
} from './scene';
import { populateGraphText,renderWikiDossierHtml } from './wikiView';

type PageView=View|'builder';
export interface CityDebugApi {
  getSoloLayer():SoloLayer;
  setSoloLayer(id:SoloLayer):void;
  ready: boolean;
  dbReady: boolean;
  endTour(): void;
  setView(view: PageView): void;
  setNightView(night: boolean): void;
  setPlaying(playing: boolean): void;
  setDay(day: number): void;
  setTimeOfDay(seconds: number): void;
  setQuery(id: CityQueryId): void;
  setCameraPose(pos: [number, number, number], target: [number, number, number]): void;
  getCameraPose(): { position: [number, number, number]; target: [number, number, number] } | null;
  getPickScreenPoint(sel: Selection): { x: number; y: number } | null;
  getMetrics(): SceneMetrics | null;
  getFrameCount():number;
  openWiki(entityKey: string): Promise<void>;
  getVersion(): SemanticVersionId;
  getStateRevision(): number;
  getAuditChain(): Promise<unknown>;
  evolveToV11(): Promise<CityEvolutionResult>;
  switchVersion(version: SemanticVersionId): Promise<CityEvolutionResult>;
  getActiveState(): {
    t: number;
    day: number;
    view: PageView;
    nightView: boolean;
    playing: boolean;
    queryId: string;
    sources: SourceId[];
    selection: Selection | null;
    activeVersion: SemanticVersionId;
    stateRevision: number;
  };
}

declare global {
  interface Window {
    __CITY_DEBUG__?: CityDebugApi;
  }
}

const PRESETS: Record<string, SourceId[]> = {
  all: ALL_SOURCES,
  gis: ['gis'],
  mobility: ['gis', 'traffic', 'weather'],
  people: ['gis', 'traffic', 'mobility', 'commerce', 'hr', 'community'],
};

const REFRESH_INTERVAL = 350;
const NIGHT_KEY = 'city-night-view';

function readNightView(): boolean {
  try {
    return localStorage.getItem(NIGHT_KEY) === 'on';
  } catch {
    return false;
  }
}

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function sameSelection(a: Selection | null, b: Selection | null): boolean {
  return a?.type === b?.type && a?.id === b?.id;
}

function selectionFor(focus: FocusTarget): Selection | null {
  switch (focus.type) {
    case 'persona':
      return { type: 'person', id: focus.id };
    case 'point':
      return null;
    default:
      return focus as Selection;
  }
}

function focusFor(queryId: CityQueryId, row: ResultRow): FocusTarget | null {
  const { key } = row;
  const eventFocus = (id: number): FocusTarget | null => {
    const event = events.find((e) => e.id === id);
    if (!event) return null;
    return event.venue.kind === 'park'
      ? { type: 'point', at: city.parks[0].lake.center }
      : { type: 'building', id: event.venue.id };
  };
  switch (queryId) {
    case 'floodRiskCorridors': {
      const id = key.startsWith('fs:') ? key.slice(3) : key;
      return { type: 'flood_sensor', id };
    }
    case 'queues':
      return { type: 'node', id: Number(key.slice(1)) };
    case 'trails':
      return { type: 'vehicle', id: key };
    case 'rainFootfall': {
      const shop = shopById.get(Number(key.slice(4)));
      return shop ? { type: 'building', id: shop.buildingId } : null;
    }
    case 'weatherSpeed':
      return { type: 'edge', id: Number(key.slice(1)) };
    case 'sensorAnomaly':
    case 'heatIsland':
      return { type: 'sensor', id: key };
    case 'persona': {
      if (key.startsWith('l')) return { type: 'persona', id: 'P01' };
      if (key.startsWith('e')) return eventFocus(Number(key.slice(1)));
      const company = companyById.get(Number(key.slice(1)));
      return company?.buildingId ? { type: 'building', id: company.buildingId } : null;
    }
    case 'afterwork': {
      const match = /^e(\d+)/.exec(key);
      return match ? eventFocus(Number(match[1])) : null;
    }
    case 'commuteCars': {
      if (key.startsWith('d')) {
        const vehicle = vehicleByOwner.get(key.slice(1));
        return vehicle ? { type: 'vehicle', id: vehicle.id } : null;
      }
      const company = companyById.get(Number(key.slice(1)));
      return company?.buildingId ? { type: 'building', id: company.buildingId } : null;
    }
    case 'weatherTaxi': {
      if (!key.startsWith('o')) return null;
      const id = key.slice(1);
      for (let day = 0; day < DAY_COUNT; day++) {
        const trip = tripsOf(day).find((t) => t.id === id);
        if (trip) return { type: 'vehicle', id: trip.vehicle };
      }
      return null;
    }
    case 'busShopping': {
      const shop = shopById.get(Number(key.slice(key.startsWith('m') ? 1 : 4).split(':')[0]));
      return shop ? { type: 'building', id: shop.buildingId } : null;
    }
  }
}

export function initCity(root: HTMLElement, signal: AbortSignal, initial: PageView,
  startDbBoot: () => Promise<CityEngine | null>) {
  let intersecting = false;
  let stageInViewport = false;
  const visible = () => intersecting && !document.hidden;

  const stage = root.querySelector<HTMLElement>('[data-city-stage]')!;
  const viewport = root.querySelector<HTMLElement>('[data-city-viewport]')!;
  const pinLayer = root.querySelector<HTMLElement>('[data-city-pins]')!;
  const status = root.querySelector<HTMLElement>('[data-city-status]')!;
  const clock = root.querySelector<HTMLElement>('[data-city-clock]')!;
  const weather = root.querySelector<HTMLElement>('[data-city-weather]')!;
  const dbStatusPill = root.querySelector<HTMLElement>('[data-city-db-status]')!;
  const topbarVerPill = document.querySelector<HTMLElement>('[data-topbar-version]');
  const dayButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-city-day]')];
  const markerBox = root.querySelector<HTMLElement>('[data-city-markers]')!;
  const workbenchTabs = [...root.querySelectorAll<HTMLButtonElement>('[data-workbench-tab]')];
  const workbenchPanes = [...root.querySelectorAll<HTMLElement>('[data-workbench-panel]')];
  const groupTabs = [...root.querySelectorAll<HTMLButtonElement>('[data-group-tab]')];
  const queriesListEl = root.querySelector<HTMLElement>('[data-queries-list]')!;
  const detailButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-city-detail]')];
  const resultBox = root.querySelector<HTMLElement>('[data-city-result]')!;
  const card = root.querySelector<HTMLElement>('[data-city-card]')!;
  const sourceInputs = [...root.querySelectorAll<HTMLInputElement>('[data-source]')];
  const needBadges = [...root.querySelectorAll<HTMLElement>('[data-source-need]')];
  const presetButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-city-preset]')];
  const sourceCount = root.querySelector<HTMLElement>('[data-city-source-count]')!;
  const playButton = root.querySelector<HTMLButtonElement>('[data-city-play]')!;
  const speedButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-city-speed]')];
  const timeInput = root.querySelector<HTMLInputElement>('[data-city-time]')!;
  const viewButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-city-view]')];
  const layersButton = viewButtons.find((button) => button.dataset.cityView === 'layers')!;
  const hint = root.querySelector<HTMLElement>('[data-city-hint]')!;
  const resetButton = root.querySelector<HTMLButtonElement>('[data-city-reset]')!;
  const nightButton = root.querySelector<HTMLButtonElement>('[data-city-night]')!;
  const fullscreenButton = root.querySelector<HTMLButtonElement>('[data-city-fullscreen]')!;
  const queriesPanel = root.querySelector<HTMLElement>('.panel-queries')!;
  const sourcesPanel = root.querySelector<HTMLElement>('.panel-sources')!;
  const timeline = root.querySelector<HTMLElement>('.timeline')!;

  const cardDrag = attachFloatingCardDrag({
    card,
    getContainer: () => viewport,
    getBottomObstacle: () => timeline,
    handleSelector: '[data-card-drag-handle]',
    allowBodyMouseDrag: true,
    margin: DEFAULT_TOUR_CARD_MARGIN,
    signal,
  });

  const copilotDrag = attachFloatingCardDrag({
    card: root.querySelector<HTMLElement>('[data-copilot]')!,
    getContainer: () => stage,
    getBottomObstacle: () => timeline,
    handleSelector: '.cp-title',
    signal,
  });

  // Agent, Evolution, Wiki Search, and Technical Evidence elements
  const wikiSearchInput = root.querySelector<HTMLInputElement>('[data-wiki-search]')!;
  const wikiSearchResults = root.querySelector<HTMLElement>('[data-wiki-search-results]')!;
  const wikiShortcutButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-wiki-jump]')];
  const playbookButtons = [...root.querySelectorAll<HTMLButtonElement>('[data-playbook-btn]')];
  const proposalCard = root.querySelector<HTMLElement>('[data-proposal-card]')!;
  const agentTraceEl = root.querySelector<HTMLElement>('[data-agent-trace]')!;
  const directToolsEl = root.querySelector<HTMLElement>('[data-direct-tools]')!;
  const inChat = () => !!proposalCard.closest('[data-copilot]');
  const actionVisible = () => inChat() ? stage.classList.contains('copilot-on') : showAgentScene;
  const activeVerBadge = root.querySelector<HTMLElement>('[data-active-version-badge]')!;
  const evolveV11Btn = root.querySelector<HTMLButtonElement>('[data-evolve-v11]')!;
  const switchV10Btn = root.querySelector<HTMLButtonElement>('[data-switch-v10]')!;
  const evoStepsEl = root.querySelector<HTMLElement>('[data-evolution-steps]')!;
  const auditChainBadge = root.querySelector<HTMLElement>('[data-audit-chain-badge]')!;
  const auditListEl = root.querySelector<HTMLElement>('[data-audit-list]')!;

  const liveSqlEl = document.querySelector<HTMLElement>('[data-evidence-live-sql]');
  const evMappingEl = document.querySelector<HTMLElement>('[data-evidence-mapping]');
  const evOntologyEl = document.querySelector<HTMLElement>('[data-evidence-ontology]');
  const evShaclEl = document.querySelector<HTMLElement>('[data-evidence-shacl]');
  const evSchemaEl = document.querySelector<HTMLElement>('[data-evidence-schema]');

  const reduced = prefersReducedMotion();
  const getClassicQueries = () => cityQueries();
  const initialQueries = getClassicQueries();

  let activeQueryId: CityQueryId = initialQueries[0].id;
  let activeGroup: QueryGroup = initialQueries[0].group;
  let activeSourcesSet = new Set<SourceId>(ALL_SOURCES);
  let t = initialQueries[0].suggest;
  let detail = true;
  let playing = false;
  let speed = Number(
    speedButtons.find((b) => b.getAttribute('aria-pressed') === 'true')?.dataset.citySpeed ?? 10,
  );
  let view: PageView = initial;
  let solo: SoloLayer = null;
  let sceneLoading = false;
  let resumePlaying = false;
  let suspendedLayer: SoloLayer = null;
  let hasBuilt = initial === 'builder';
  let selection: Selection | null = null;
  let wikiBackStack: Selection[] = [];
  let wikiForwardStack: Selection[] = [];
  let cardCollapsed = false;
  let nightView = readNightView();
  let scene: CityScene | null = null;
  let engine: CityEngine | null = null;
  let activeVersion: SemanticVersionId = 'v1.0';
  let stateRevision = 1;
  let guardrailFlashRoadId: number | null = null;
  let activeProposal: ActionProposal | null = null;
  let activeProposalExecution: ActionExecutionResult | null = null;
  let lastOverlay: OperationalSnapshotOverlay | null = null;
  let rowTargets: (FocusTarget | null)[] = [];
  let lastResultHtml = '';
  let lastCardHtml = '';
  let lastSelectionKey = '';
  let infoTarget: InfoTarget | null = null;
  let inspectorQuery: PgCityQueryResult | null = null;
  let lastResult: CityResult | null = null;
  let lastWikiDossier: EntityWikiDossier | null = null;
  let lastPgProvenance: PgCityQueryResult['provenance'] | null = null;
  let lastAgentTrace: {
    titleZh: string;
    titleEn: string;
    steps: PlaybookStepLog[];
    narrativeZh: string;
    narrativeEn: string;
  } | null = null;
  let lastEvolutionResult: CityEvolutionResult | null = null;
  let lastWikiSearchItems: WikiSearchItem[] = [];
  let lastDbBootStage: string | null = null;
  let dbBootFailed = false;
  let sceneStatusKind: 'none' | 'loading' | 'no-webgl' | 'error' = 'none';
  let classUsage: ClassUsage | null = null;

  // Coalescing async snapshot controller
  let snapshotSeq = 0;
  let snapshotInFlight = false;
  let snapshotPending = false;
  let snapshotPendingFresh = false;

  const DB_STAGE_KEYS: Record<string, CityMessageKey> = {
    'pglite:creating': 'db.stageCreating',
    'pglite:ready': 'db.stageReady',
    'pglite:executing-ddl': 'db.stageDdl',
    'pglite:executing-seed': 'db.stageSeed',
    'city:hydrating-day0': 'db.stageHydrating',
    'city:shacl-selftest': 'db.stageShacl',
    'city:ready': 'db.stageCityReady',
  };

  const syncDbStatusPill = () => {
    const lang = currentLang();
    if (engine && engine.isReady()) {
      dbStatusPill.textContent = tCity(lang, activeVersion === 'v1.1' ? 'db.readyV11' : 'db.readyV10');
      dbStatusPill.classList.add('is-ready');
      return;
    }
    if (dbBootFailed) {
      dbStatusPill.textContent = tCity(lang, 'db.errorFallback');
      return;
    }
    if (lastDbBootStage && DB_STAGE_KEYS[lastDbBootStage]) {
      dbStatusPill.textContent = tCity(lang, DB_STAGE_KEYS[lastDbBootStage]);
      return;
    }
    dbStatusPill.textContent = tCity(lang, 'ui.dbBoot');
  };

  const syncSceneStatus = () => {
    const lang = currentLang();
    switch (sceneStatusKind) {
      case 'loading':
        status.textContent = tCity(lang, 'scene.loading');
        break;
      case 'no-webgl':
        status.textContent = tCity(lang, 'scene.noWebgl');
        break;
      case 'error':
        status.textContent = tCity(lang, 'scene.errorFallback');
        break;
      default:
        status.textContent = '';
        break;
    }
  };

  const getQueryMeta = (id: CityQueryId) => {
    const pgList = engine?.listQueries();
    if (pgList) {
      const found = pgList.find((q) => q.id === id);
      if (found) return found;
    }
    const classicList = getClassicQueries();
    const classic = classicList.find((q) => q.id === id) ?? classicList[0];
    return {
      id: classic.id,
      group: classic.group,
      title: classic.title,
      description: classic.description,
      sources: classic.sources,
      personal: classic.personal,
      minVersion: 'v1.0' as SemanticVersionId,
      suggest: classic.suggest,
    };
  };

  const usage = (): ClassUsage => {
    if (!classUsage) {
      classUsage = new Map();
      for (const query of getClassicQueries()) {
        const result = query.run({ t: query.suggest, sources: new Set(ALL_SOURCES), detail: true });
        for (const cls of result.classes) {
          classUsage.set(cls, [...(classUsage.get(cls) ?? []), query.id]);
        }
      }
    }
    return classUsage;
  };

  const renderQueryButtonsList = () => {
    const list = engine
      ? engine.listQueries()
      : getClassicQueries().map((q) => ({
          id: q.id,
          group: q.group,
          title: q.title,
          sources: q.sources,
          minVersion: 'v1.0' as SemanticVersionId,
        }));
    queriesListEl.innerHTML = list
      .map(
        (query, i) => `
      <button
        type="button"
        data-city-query="${query.id}"
        data-group="${query.group}"
        aria-pressed="${query.id === activeQueryId ? 'true' : 'false'}"
        ${query.group !== activeGroup ? 'hidden' : ''}
      >
        <span class="q-index">${String(i + 1).padStart(2, '0')}</span>
        <span class="q-body">
          <span class="q-title">${escapeHtml(query.title)}</span>
          <span class="q-feature">${escapeHtml(query.sources.map((id) => SOURCES.find((s) => s.id === id)!.name).join(' + '))}</span>
        </span>
      </button>`,
      )
      .join('');
  };

  const renderLiveSqlEvidence = () => {
    if (!liveSqlEl) return;
    if (!lastPgProvenance) {
      liveSqlEl.textContent = tCity(currentLang(), 'page.liveSqlWaiting');
      return;
    }
    liveSqlEl.textContent = [
      `-- executionMode: ${lastPgProvenance.executionMode}`,
      `-- semanticVersion: ${lastPgProvenance.semanticVersion} | schemas: [${lastPgProvenance.queriedSchemas.join(', ')}] | rows: ${lastPgProvenance.rowCount} | ${lastPgProvenance.sqlDurationMs} ms`,
      `-- note: ${tr(lastPgProvenance.computationNoteZh, lastPgProvenance.computationNoteEn)}`,
      `-- params: ${JSON.stringify(lastPgProvenance.params)}`,
      lastPgProvenance.executedSql,
    ].join('\n');
  };

  const renderResult = (result: CityResult, pgMeta?: PgCityQueryResult['provenance']) => {
    rowTargets = result.rows.map((row) => focusFor(activeQueryId, row));
    const notes = result.notes
      .map(
        (note) =>
          `<li${note.includes(tr('未接入', 'not connected')) ? ' class="is-missing"' : ''}>${escapeHtml(note)}</li>`,
      )
      .join('');
    const rows = result.rows
      .map((row, i) => {
        const body = `<span class="result-name">${escapeHtml(row.title)}</span><span class="result-detail">${escapeHtml(row.detail)}</span>`;
        const cls = `result${row.hit ? '' : ' is-miss'}`;
        return rowTargets[i]
          ? `<li><button type="button" class="${cls}" data-focus="${i}">${body}</button></li>`
          : `<li><span class="${cls}">${body}</span></li>`;
      })
      .join('');
    const toLayers = result.entities.length
      ? `<button type="button" class="to-layers" data-city-to-layers>${tr('在分层视图中查看', 'View in the layered view')}</button>`
      : '';
    const sqlBadge = pgMeta
      ? `<span class="sql-mode-badge">${escapeHtml(tr(`PGlite 参数化 SQL · ${pgMeta.sqlDurationMs}ms`, `PGlite SQL · ${pgMeta.sqlDurationMs}ms`))}</span>`
      : '';
    const html = `
      <p class="results-head${result.status === 'unavailable' ? ' is-unavailable' : ''}">${tr('结果', 'Results')} <span>${escapeHtml(result.summary)}</span>${sqlBadge}${toLayers}</p>
      ${notes ? `<ul class="notes" role="list">${notes}</ul>` : ''}
      ${rows ? `<ul role="list">${rows}</ul>` : ''}`;
    if (html !== lastResultHtml) {
      lastResultHtml = html;
      resultBox.innerHTML = html;
    }

    lastPgProvenance = pgMeta ?? null;
    if (pgMeta) {
      renderLiveSqlEvidence();
    }
  };

  const renderWikiCard = (wiki: EntityWikiDossier) => {
    lastWikiDossier = wiki;
    const sameEntity = card.dataset.activeEntityKey === wiki.entityKey;
    const prevScrollTop = sameEntity ? card.scrollTop : 0;
    const prevYamlOpen = sameEntity
      ? Boolean(card.querySelector<HTMLDetailsElement>('[data-wiki-frontmatter]')?.open)
      : false;
    const prevOpenNoteIds = new Set<string>();
    if (sameEntity) {
      for (const det of card.querySelectorAll<HTMLDetailsElement>('[data-note-proof-id]')) {
        if (det.open && det.dataset.noteProofId) {
          prevOpenNoteIds.add(det.dataset.noteProofId);
        }
      }
    }

    const html = renderWikiDossierHtml(wiki, {
      simTime: t,
      collapsed: cardCollapsed,
      canBack: wikiBackStack.length > 0,
      canForward: wikiForwardStack.length > 0,
      yamlOpen: prevYamlOpen,
      openLists: sameEntity ? new Set([...card.querySelectorAll<HTMLDetailsElement>('[data-wiki-list][open]')]
        .map(el => el.dataset.wikiList!)) : undefined,
      openNoteIds: prevOpenNoteIds,
    });
    if (html !== lastCardHtml) {
      lastCardHtml = html;
      const logScroll = sameEntity ? card.querySelector('.wiki-ledger-scroll')?.scrollTop : 0;
      const opened=sameEntity&&card.querySelector<HTMLDetailsElement>('[data-rdf]')?.open;
      card.innerHTML = html;
      populateGraphText(card, wiki);
      if (opened) card.querySelector('[data-rdf]')?.setAttribute('open', '');
      const log = card.querySelector('.wiki-ledger-scroll');
      if (log && logScroll) log.scrollTop = logScroll;
      card.scrollTop = prevScrollTop;
    }
    card.dataset.activeEntityKey = wiki.entityKey;
    card.classList.toggle('is-linked-wiki', /^(company|merchant|person|sensor|vehicle):/.test(wiki.entityKey) ||
      wiki.selection.type === 'building' && wiki.selection.id !== 10);
    card.classList.toggle('is-urban', /^(tree|shrub|park|lake|lamp|station|stop|weather):/.test(wiki.entityKey));
    card.classList.remove('is-info');
    card.classList.toggle('is-collapsed', cardCollapsed);
    card.hidden = false;
    cardDrag.reclamp();

    const info: SelectionInfo = {
      selection: wiki.selection as Selection,
      label: tr(wiki.titleZh, wiki.titleEn),
      cls: wiki.className,
      sources: [...new Set(wiki.facts.map(f => f.source).filter((source): source is SourceId =>
        source !== 'ops' && source !== 'hydro_ext' && activeSourcesSet.has(source)))],
    };
    const key = JSON.stringify(info);
    if (key !== lastSelectionKey) {
      lastSelectionKey = key;
      scene?.select(semanticKey.test(wiki.entityKey)||!detail && info.selection.type === 'person' ? null : info);
    }
  };

  const renderFallbackCard = () => {
    if (infoTarget) {
      lastWikiDossier = null;
      delete card.dataset.activeEntityKey;
      const html = infoCard(
        infoTarget,
        activeSourcesSet,
        getClassicQueries(),
        lastResult,
        usage(),
        activeVersion,
      );
      if (html !== lastCardHtml) {
        lastCardHtml = html;
        card.innerHTML = html;
        card.scrollTop = 0;
      }
      card.classList.remove('is-collapsed');
      card.classList.remove('is-urban', 'is-linked-wiki');
      card.classList.add('is-info');
      card.hidden = false;
      cardDrag.reclamp();
      if (lastSelectionKey) {
        lastSelectionKey = '';
        scene?.select(null);
      }
      return;
    }
    card.classList.remove('is-info');
    if (!selection) {
      lastWikiDossier = null;
      delete card.dataset.activeEntityKey;
      card.hidden = true;
      cardDrag.reset();
      lastCardHtml = '';
      if (lastSelectionKey) {
        lastSelectionKey = '';
        scene?.select(null);
      }
      return;
    }

    // Minimal placeholder while PGlite finishes cold boot
    const entityKey = selectionToEntityKey(selection as WikiSelection);
    const dragHint = tCity(currentLang(), 'ui.cardDragHint');
    const closeLabel = tr('关闭', 'Close');
    lastWikiDossier = null;
    delete card.dataset.activeEntityKey;
    const html = `
      <div class="card-head card-head-draggable" data-card-drag-handle="" title="${escapeHtml(dragHint)}">
        <div class="card-head-main">
          <span class="card-drag-grip" aria-hidden="true">⋮⋮</span>
          <div>
            <p class="card-kind">${escapeHtml(tr('实体档案加载中', 'Loading Entity Wiki'))}</p>
            <h3 class="card-title">${escapeHtml(entityKey)}</h3>
          </div>
        </div>
        <div class="card-actions">
          <button type="button" class="card-close" data-card-close aria-label="${escapeHtml(closeLabel)}" title="${escapeHtml(closeLabel)}">×</button>
        </div>
      </div>
      <p class="card-desc">${escapeHtml(tr('正在加载数据…', 'Loading data…'))}</p>`;
    if (html !== lastCardHtml) {
      lastCardHtml = html;
      card.innerHTML = html;
    }
    card.hidden = false;
    cardDrag.reclamp();
  };

  const rcaPane = root.querySelector<HTMLElement>('[data-workbench-panel="rca"]')!;
  let rcaCase: CaseId = 'er_congestion';
  let rcaReqSeq = 0;
  let rcaOwner: 'panel' | 'chat' | null = null;
  let rcaResult: RcaResult | null = null;
  let rcaKey = '';
  const presentRca = (result: RcaResult | null) => {
    rcaResult = result;
    if (solo === 1) inspector.update(solo);
    syncNeedBadges();
    if (result) scene?.setInsets(insets());
    if (view === 'city' || !result) scene?.showRca(result);
    if (!rcaPane.hidden && rcaOwner) renderRca(rcaPane, rcaCase, result);
  };
  const clearRca = () => {
    ++rcaReqSeq;
    rcaOwner = null;
    rcaKey = '';
    presentRca(null);
  };
  const diagnosisKey = () => [rcaCase, rcaBucket(rcaCase,t), [...activeSourcesSet].sort().join(),
    engine?.getActiveVersion(), engine?.getStateRevision()].join('/');
  const refreshRca = async () => {
    if (!rcaOwner || !engine?.isReady() || rcaKey === diagnosisKey()) return;
    const seq = ++rcaReqSeq;
    rcaKey = diagnosisKey();
    presentRca(null);
    try {
      const result = await engine.runRootCauseAnalysis({caseId:rcaCase, simTime:t});
      if (seq !== rcaReqSeq || signal.aborted) return;
      if (rcaKey !== diagnosisKey()) return void refreshRca();
      presentRca(result);
    } catch (err) {
      if (seq !== rcaReqSeq || signal.aborted) return;
      rcaKey = '';
      renderRca(rcaPane,rcaCase,null,true);
      console.error('[city] RCA',err);
    }
  };
  const syncVersionUi = async () => {
    if (!engine) return;
    activeVersion = engine.getActiveVersion();
    stateRevision = engine.getStateRevision();
    void refreshRca();
    syncDbStatusPill();
    if (topbarVerPill) topbarVerPill.textContent = tCity(currentLang(), 'db.topbarVersion', { version: activeVersion });
    activeVerBadge.textContent = `${activeVersion} (rev ${stateRevision})`;
    evolveV11Btn.hidden = activeVersion === 'v1.1';
    switchV10Btn.hidden = activeVersion === 'v1.0';

    for (const chip of wikiShortcutButtons) {
      chip.hidden = chip.dataset.minVersion === 'v1.1' && activeVersion !== 'v1.1';
    }
    renderQueryButtonsList();

    // Update Technical Evidence semantic artifacts
    const bundle = CITY_SEMANTIC_BUNDLES[activeVersion];
    if (evMappingEl) evMappingEl.innerHTML = highlight(bundle.mappingTurtle);
    if (evOntologyEl) evOntologyEl.innerHTML = highlight(bundle.ontologyTurtle);
    if (evShaclEl) evShaclEl.innerHTML = highlight(bundle.shaclTurtle);
    if (evSchemaEl) {
      const schemas = await engine.introspectAllSchemas();
      evSchemaEl.textContent = schemas
        .map(
          (s) =>
            `schema ${s.schema}: ${s.tables.map((tb) => `${tb.name}(${tb.columns.length} cols)`).join(', ')}`,
        )
        .join('\n');
    }

    renderDirectTools();
    await renderAuditPanel();
  };

  const renderDirectTools = () => {
    if (!engine) return;
    const registered = engine.listTools();
    const tools = registered.filter((tool) => tool.kind !== 'read');
    const defaultsByTool: Record<string, Record<string, unknown>> = {
      computeCongestionCascade: { intersectionId: 7 },
      predictBypassETA: { roadIds: [14, 2] },
      estimateFloodImpact: { pumpId: 'PUMP-01' },
      evaluateFloodSensorGrid: {},
      adjust_signal_timing: { intersectionId: 7, greenNsSec: 36, greenEwSec: 24, pedestrianClearanceSec: 10 },
      activate_emergency_corridor: { vehicleId: 'AMB-01', roadIds: [14, 2] },
      dispatch_drainage_pump: { pumpId: 'PUMP-01', targetPowerPct: 88 },
      dispatch_flood_sensor_pump: { sensorId: 'FS-01', targetPowerPct: 92 },
      close_road_corridor: { roadId: 14, reason: 'Guardrail test: block hospital access' },
    };

    root.querySelector<HTMLElement>('[data-tool-count]')!.textContent = tr(`（${registered.length}）`, ` (${registered.length})`);
    const reads = registered.length - tools.length;
    directToolsEl.innerHTML = `
      <p>${tr(`城市助手可调用 ${reads} 个只读工具，以下 ${tools.length} 个函数与动作可直接运行。`,
        `${reads} read tools are available in Copilot. Run these ${tools.length} functions and actions directly.`)}</p>
      <div class="direct-tools-grid">
        ${tools
          .map(
            (tool) => `
          <button
            type="button"
            class="direct-tool-btn${tool.toolId === 'close_road_corridor' ? ' is-danger' : ''}"
            data-direct-tool="${escapeHtml(tool.toolId)}"
            data-direct-args="${escapeHtml(JSON.stringify(defaultsByTool[tool.toolId] ?? {}))}"
          >
            <span class="dt-kind">${escapeHtml(tool.kind === 'function' ? tr('函数', 'FN') : tr('动作', 'ACTION'))}</span>
            <span>${escapeHtml(tr(tool.labelZh, tool.labelEn).replace(/^(函数|动作|Fn|Action)[:：]\s*/, ''))}</span>
          </button>`,
          )
          .join('')}
      </div>`;
  };

  const notice = root.querySelector<HTMLElement>('[data-agent-notice]')!;
  const toast = root.querySelector<HTMLElement>('[data-agent-toast]')!;
  let toastTimer = 0;
  let activePlaybook: PlaybookId | null = null;
  let agentBusy = false;
  let demo: { playbook: PlaybookSpec; stage: number; proposal?: ActionProposal } | null = null;
  const showProgress = () => {
    if (!demo) return;
    proposalCard.hidden = false;
    proposalCard.className = 'proposal-box is-working';
    proposalCard.innerHTML = renderScenarioHeader(currentLang(), demo.playbook, activeVersion, t)
      + renderStages(currentLang(), demo.stage, demo.proposal);
  };
  let showAgentScene = false;
  let agentError = false;

  const syncAgentControls = () => {
    const ready = Boolean(engine?.isReady());
    const key = dbBootFailed ? 'db.errorFallback' : !ready ? 'agent.loading'
      : agentError ? 'agent.error' : agentBusy && !activeProposal ? 'agent.busy' : null;
    notice.hidden = !key;
    notice.textContent = key ? tCity(currentLang(), key) : '';
    for (const btn of playbookButtons) {
      const active = btn.dataset.playbookBtn === activePlaybook;
      btn.disabled = agentBusy || !ready;
      btn.setAttribute('aria-pressed', String(active));
      const status = !active ? 'agent.run' : agentBusy || demo ? 'agent.busy'
        : activeProposalExecution?.status === 'rolled_back' ? 'agent.undone'
        : !activeProposal?.conforms ? 'agent.blocked' : activeProposalExecution ? 'agent.done' : 'agent.pending';
      btn.querySelector('.playbook-run')!.textContent = tCity(currentLang(), status);
    }
    root.querySelector<HTMLElement>('[data-chat-loading]')!.hidden = ready;
    root.querySelector<HTMLElement>('[data-chat-safe]')!.hidden = !ready || !detail;
    root.querySelector<HTMLElement>('[data-chat-privacy]')!.hidden = detail;
    for (const btn of [evolveV11Btn, switchV10Btn, ...root.querySelectorAll<HTMLButtonElement>(
      '[data-direct-tool], [data-proposal-card] button, [data-wiki-tool], [data-prompt-chip], [data-byok-send]',
    )]) btn.disabled = agentBusy || !!demo || !ready;
    if (!toast.hidden) {
      const status = activeProposalExecution?.status;
      toast.textContent = tCity(currentLang(), status === 'rolled_back' ? 'agent.undone'
        : status === 'committed' ? 'agent.saved' : 'agent.record');
    }
  };

  const reveal = (el: HTMLElement) => {
    if (el.offsetHeight) el.scrollIntoView({ block: 'nearest', behavior: reduced ? 'instant' : 'smooth' });
  };

  const renderProposalCard = (proposal: ActionProposal | null, execution?: ActionExecutionResult) => {
    const evidenceOpen = proposal === activeProposal && proposalCard.querySelector<HTMLDetailsElement>('[data-action-evidence]')?.open;
    activeProposal = proposal;
    activeProposalExecution = execution ?? null;
    proposalCard.hidden = !proposal;
    if (proposal) agentTraceEl.hidden = true;
    proposalCard.className = 'proposal-box ' + (!proposal?.conforms ? 'is-blocked' : execution?.status === 'rolled_back' ? 'is-undone' : execution ? 'is-committed' : 'is-pass');
    proposalCard.innerHTML = proposal
      ? renderAgentResult(proposal, execution ?? null, inChat() ? [] : lastAgentTrace?.steps ?? [], currentLang(), activePlaybook) : '';
    if (evidenceOpen) proposalCard.querySelector<HTMLDetailsElement>('[data-action-evidence]')!.open = true;
    syncAgentControls();
  };

  const resetAgent = async () => {
    const previous = activeProposal;
    if (inChat()) agentTraceEl.before(proposalCard);
    scene?.showCopilot(null);
    activePlaybook = null;
    agentError = false;
    guardrailFlashRoadId = null;
    toast.hidden = true;
    scene?.showAction(null);
    renderProposalCard(null);
    renderAgentTrace('', '', [], '', '');
    if (previous?.status === 'pending') await engine?.cancelProposal(previous.proposalId);
  };

  const withAgentLock = async (work: () => Promise<void>) => {
    if (!engine?.isReady() || agentBusy || demo) return;
    agentBusy = true;
    agentError = false;
    syncAgentControls();
    try {
      await work();
    } catch (err) {
      console.error('[city] agent operation failed', err);
      agentError = true;
      if (!activeProposal) activePlaybook = null;
      reveal(notice);
    } finally {
      agentBusy = false;
      syncAgentControls();
    }
  };

  const presentAction = (proposal: ActionProposal, execution?: ActionExecutionResult) => {
    setView('city');
    infoTarget = null;
    select(null);
    const effect = proposal.visualEffect;
    guardrailFlashRoadId = !execution && !proposal.conforms && effect.kind === 'guardrail_blocked' ? effect.roadId : null;
    renderProposalCard(proposal, execution);
    if (actionVisible()) clearRca();
    if (actionVisible()) scene?.showAction(proposal, execution?.status, !!execution || !activePlaybook);
    requestSnapshot(false);
    if (inChat()) {
      const thread = proposalCard.closest<HTMLElement>('[data-chat-thread]')!;
      thread.scrollTop = thread.scrollHeight;
    } else reveal(proposalCard);
  };

  const renderAgentTrace = (
    titleZh: string,
    titleEn: string,
    steps: PlaybookStepLog[],
    narrativeZh: string,
    narrativeEn: string,
  ) => {
    if (steps.length === 0 && !narrativeZh && !narrativeEn) {
      agentTraceEl.innerHTML = '';
      lastAgentTrace = null;
      agentTraceEl.hidden = true;
      return;
    }
    lastAgentTrace = { titleZh, titleEn, steps, narrativeZh, narrativeEn };
    const open = agentTraceEl.querySelector('details')?.open ?? false;
    agentTraceEl.innerHTML = `
      <details ${open || steps.length <= 1 ? 'open' : ''}>
      <summary>${tCity(currentLang(), 'agent.trace')} · ${steps.length}</summary>
      <p class="panel-label">${escapeHtml(tr(titleZh, titleEn))}</p>
      <p class="trace-narrative">${escapeHtml(tr(narrativeZh, narrativeEn))}</p>
      <ol class="trace-steps">
        ${steps
          .map(
            (s) => `
          <li>
            <span class="trace-badge is-${escapeHtml(s.kind)}">${escapeHtml(s.toolId)}</span>
            <span>${escapeHtml(tr(s.summaryZh, s.summaryEn))}</span>
          </li>`,
          )
          .join('')}
      </ol>
      <pre>${escapeHtml(JSON.stringify(steps.map(({toolId, args, impactedEntities}) => ({toolId, args, impactedEntities})), null, 2))}</pre>
      </details>`;
    agentTraceEl.hidden = false;
  };

  const renderAuditPanel = async () => {
    if (!engine) return;
    const { records, verification } = await engine.listAudit(15);
    const locale = currentLang();
    auditChainBadge.textContent = verification.valid
      ? tCity(locale, 'audit.chainValid', { count: verification.length })
      : tCity(locale, 'audit.chainBroken');
    auditChainBadge.classList.toggle('is-valid', verification.valid);
    auditChainBadge.classList.toggle('is-invalid', !verification.valid);

    if (records.length === 0) {
      auditListEl.innerHTML = `<p class="wiki-empty">${escapeHtml(tr('暂无审计记录', 'No audit entries'))}</p>`;
      return;
    }

    auditListEl.innerHTML = records
      .map(
        (rec) => `
      <article data-audit-seq="${rec.seq}" class="audit-item is-${escapeHtml(rec.status)}">
        <div class="audit-item-head">
          <span class="wiki-badge is-${escapeHtml(rec.status)}">${escapeHtml(formatProvStatusBadge(rec.status, locale))}</span>
          <strong>#${rec.seq} · ${escapeHtml(formatProvActionLabel(rec.actionType, locale))}</strong>
          <span>${escapeHtml(rec.semanticVersion)}</span>
        </div>
        <p class="audit-summary">${escapeHtml(formatProvRecordSummary(rec, locale))}</p>
        <p class="audit-hash"><code>SHA-256 · ${escapeHtml(rec.entryHash)}</code> · <code>prev: ${escapeHtml(rec.prevHash.slice(0, 12))}…</code></p>
      </article>`,
      )
      .join('');
  };

  const runSnapshotCycle = async (fresh: boolean) => {
    const mySeq = ++snapshotSeq;
    if (engine && engine.isReady()) {
      const [pgRes, overlay, wiki] = await Promise.all([
        engine.runQuery(activeQueryId, { t, sources: activeSourcesSet, detail }),
        engine.getOperationalOverlay(actionVisible() ? guardrailFlashRoadId : null),
        !infoTarget && selection
          ? engine.getEntityWiki(selectionToEntityKey(selection as WikiSelection), {
              simTime: t,
              previousKey: wikiBackStack.length ? selectionToEntityKey(wikiBackStack.at(-1)!) : undefined,
              sources: activeSourcesSet,
              detail,
            })
          : Promise.resolve(null),
      ]);

      if (mySeq !== snapshotSeq || signal.aborted) return;

      lastResult = pgRes;
      inspectorQuery = pgRes;
      if (solo) inspector.update(solo);
      lastOverlay = overlay;
      stateRevision = overlay.stateRevision;
      activeVersion = overlay.activeVersion;

      renderResult(pgRes, pgRes.provenance);
      scene?.setOperationalOverlay(overlay);
      scene?.showResult(pgRes, fresh);
      if (wiki && wiki.detail !== detail) return;
      if (wiki && selection && wiki.entityKey === selectionToEntityKey(selection as WikiSelection)) renderWikiCard(wiki);
      else renderFallbackCard();
    } else {
      // Pre-DB first-paint path using deterministic TS baseline
      const classicList = getClassicQueries();
      const classic = classicList.find((q) => q.id === activeQueryId) ?? classicList[0];
      const result = classic.run({ t, sources: activeSourcesSet, detail });
      if (mySeq !== snapshotSeq || signal.aborted) return;
      lastResult = result;
      renderResult(result);
      scene?.showResult(result, fresh);
      renderFallbackCard();
    }
  };

  const requestSnapshot = (fresh = false) => {
    if (!engine || !engine.isReady()) {
      void runSnapshotCycle(fresh);
      return;
    }
    if (snapshotInFlight) {
      snapshotPending = true;
      snapshotPendingFresh = snapshotPendingFresh || fresh;
      return;
    }
    snapshotInFlight = true;
    void (async () => {
      try {
        await runSnapshotCycle(fresh);
      } catch (err) {
        console.error('[city] snapshot error:', err);
      } finally {
        snapshotInFlight = false;
        if (snapshotPending && !signal.aborted) {
          const nextFresh = snapshotPendingFresh;
          snapshotPending = false;
          snapshotPendingFresh = false;
          requestSnapshot(nextFresh);
        }
      }
    })();
  };

  const syncHud = () => {
    clock.textContent = formatTime(t);
    if (activeSourcesSet.has('weather')) {
      const o = observationAt(t);
      const parts = [
        term(o.condition),
        `${Math.round(o.temperature)}°C`,
        `${tr('湿度', 'humidity')} ${o.humidity}%`,
      ];
      if (o.precipitation > 0) parts.push(`${tr('降水', 'precipitation')} ${o.precipitation} mm`);
      if (o.visibility < 2000) parts.push(`${tr('能见度', 'visibility')} ${o.visibility} m`);
      if (o.wind >= 6) parts.push(`${tr('风', 'wind')} ${Math.round(o.wind)} m/s`);
      weather.textContent = parts.join(' · ');
      weather.classList.remove('is-off');
    } else {
      weather.textContent = tr('气象未接入', 'Weather not connected');
      weather.classList.add('is-off');
    }
  };

  let shownDay = -1;
  const syncDay = (force = false) => {
    const day = dayOf(t);
    if (day === shownDay && !force) return;
    shownDay = day;
    dayButtons.forEach((button) =>
      button.setAttribute('aria-pressed', String(Number(button.dataset.cityDay) === day)),
    );
    markerBox.innerHTML = renderMarkersHtml(day, currentLang());
  };

  const syncTime = () => {
    timeInput.value = String(Math.round(timeOfDay(t)));
    syncDay();
    syncHud();
    scene?.setTime(t, playing, speed);
    if (rcaOwner && (!rcaResult || rcaBucket(rcaCase,t) !== rcaBucket(rcaCase,rcaResult.simTime))) void refreshRca();
    else if (rcaResult && !playing && t !== rcaResult.simTime) {
      rcaKey = '';
      void refreshRca();
    }
  };

  let frame = 0;
  let lastFrame = 0;
  let lastRefresh = 0;
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0;
    lastFrame = now;
    t += dt * speed;
    const day = dayOf(t - dt * speed);
    const finished = t > endOfDay(day) && day === DAY_COUNT - 1;
    if (t > endOfDay(day)) t = finished ? endOfDay(day) : startOfDay(day + 1);
    syncTime();
    if (now - lastRefresh > REFRESH_INTERVAL) {
      lastRefresh = now;
      requestSnapshot(false);
    }
    if (finished) setPlaying(false);
  };

  const syncPlayButtonLabel = () => {
    playButton.setAttribute('aria-label', playing ? tr('暂停', 'Pause') : tr('播放', 'Play'));
  };

  const syncPlayback = () => {
    cancelAnimationFrame(frame);
    lastFrame = 0;
    if (playing && visible()) frame = requestAnimationFrame(tick);
  };
  const setPlaying = (value: boolean) => {
    if (value && t >= endOfDay(DAY_COUNT - 1)) t = startOfDay(0);
    playing = value && view!=='builder';
    playButton.setAttribute('aria-pressed', String(playing));
    syncPlayButtonLabel();
    syncPlayback();
    if (!playing) requestSnapshot(false);
    syncTime();
  };

  const setTimeOfDay = (seconds: number) => {
    t = dayOf(t) * DAY + Math.min(DAY_END - 1, Math.max(0, seconds));
    syncTime();
    requestSnapshot(false);
  };

  const setDay = (day: number) => {
    t = day * DAY + timeOfDay(t);
    syncTime();
    requestSnapshot(false);
  };

  const syncPanels = () => {
    const meta = getQueryMeta(activeQueryId);
    const variant = meta.personal && detail ? 'detail' : 'aggregate';
    for (const panel of document.querySelectorAll<HTMLElement>('[data-city-panel]')) {
      panel.hidden = panel.dataset.cityPanel !== activeQueryId || panel.dataset.variant !== variant;
    }
  };

  let sourceStamp = '';
  const syncSources = () => {
    const nextSources = [...activeSourcesSet].sort().join(',');
    if (engine && sourceStamp !== nextSources) {
      void engine
        .refreshGraph()
        .then(() => {
          if (view === 'builder') return builder.refresh();
        })
        .catch((err) => console.error('[city] graph', err));
    }
    sourceStamp = nextSources;
    sourceInputs.forEach(
      (input) => (input.checked = activeSourcesSet.has(input.dataset.source as SourceId)),
    );
    syncNeedBadges();
    sourceCount.textContent = tr(
      `${activeSourcesSet.size} / ${SOURCES.length} 已接入`,
      `${activeSourcesSet.size} / ${SOURCES.length} connected`,
    );
    syncHud();
    scene?.setSources(activeSourcesSet);
    void refreshRca();
  };

  function syncNeedBadges() {
    const meta = getQueryMeta(activeQueryId);
    needBadges.forEach((badge) => {
      const id = badge.dataset.sourceNeed as SourceId;
      badge.hidden = rcaResult ? !rcaResult.sourceCoverage.some(s => s.sourceId === id && s.participates) : !meta.sources.includes(id);
      badge.classList.toggle('is-missing', !activeSourcesSet.has(id));
      badge.textContent = activeSourcesSet.has(id) ? tr('需要', 'Needed') : tr('缺少', 'Missing');
    });
  }

  const showGroup = (group: QueryGroup) => {
    activeGroup = group;
    groupTabs.forEach((tab) =>
      tab.setAttribute('aria-selected', String(tab.dataset.groupTab === group)),
    );
    for (const btn of queriesListEl.querySelectorAll<HTMLButtonElement>('[data-city-query]')) {
      btn.hidden = btn.dataset.group !== group;
    }
  };

  const showQuery = (queryId: CityQueryId, jumpToSuggest = true) => {
    const meta = getQueryMeta(queryId);
    activeQueryId = meta.id;
    showGroup(meta.group);
    for (const btn of queriesListEl.querySelectorAll<HTMLButtonElement>('[data-city-query]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.cityQuery === activeQueryId));
    }
    if (jumpToSuggest) t = meta.suggest;
    syncPanels();
    syncSources();
    syncTime();
    lastResultHtml = '';
    requestSnapshot(true);
  };

  const setDetail = (value: boolean) => {
    if (detail !== value) void copilot.clear(true);
    detail = value;
    syncAgentControls();
    lastWikiSearchItems = [];
    renderWikiSearchResults();
    if (!value) wikiSearchInput.value = '';
    if (!value && selection) {
      lastSelectionKey = '';
      lastWikiDossier = null;
      card.hidden = true;
      scene?.select(null);
    }
    detailButtons.forEach((button) =>
      button.setAttribute('aria-pressed', String(button.dataset.cityDetail === String(value))),
    );
    scene?.setDetail(detail);
    syncPanels();
    requestSnapshot(false);
  };

  const select = (next: Selection | null, via: 'scene' | 'link' | 'back' | 'forward' = 'scene') => {
    if (via === 'link' && selection) {
      wikiBackStack.push(selection);
      wikiForwardStack = [];
    } else if (via === 'scene') {
      wikiBackStack = [];
      wikiForwardStack = [];
    }
    if (!sameSelection(next, selection)) cardCollapsed = false;
    selection = next;
    if (next) infoTarget = null;
    if (!next) {
      lastSelectionKey = '';
      lastWikiDossier = null;
      lastCardHtml = '';
      delete card.dataset.activeEntityKey;
      scene?.select(null);
      card.hidden = true;
      cardDrag.reset();
      return;
    }
    if ((detail || next.type !== 'person') && (via === 'link' || via === 'back' || via === 'forward')) {
      scene?.focus(next);
    }
    requestSnapshot(false);
  };

  const openInfo = (next: InfoTarget) => {
    selection = null;
    wikiBackStack = [];
    wikiForwardStack = [];
    infoTarget = next;
    lastCardHtml = '';
    renderFallbackCard();
  };

  const toggleSource = (id: SourceId) => {
    if (activeSourcesSet.has(id)) activeSourcesSet.delete(id);
    else activeSourcesSet.add(id);
    syncSources();
    requestSnapshot(false);
  };

  const switchWorkbenchTab = (tabId: string) => {
    queriesPanel.scrollTop = 0;
    if (tabId === 'agent' || tabId === 'rca') endTour();
    if (rcaOwner === 'panel' || tabId === 'agent' || tabId === 'rca') clearRca();
    if (tabId !== 'evolution' && showAgentScene !== (tabId === 'agent')) {
      showAgentScene = tabId === 'agent';
      if (!inChat() && (activeProposal || demo?.proposal)) {
        scene?.showAction(showAgentScene ? activeProposal ?? demo?.proposal ?? null : null, activeProposalExecution?.status);
        requestSnapshot(false);
      }
    }
    for (const btn of workbenchTabs) {
      btn.setAttribute('aria-selected', String(btn.dataset.workbenchTab === tabId));
    }
    for (const pane of workbenchPanes) {
      pane.hidden = pane.dataset.workbenchPanel !== tabId;
      if (!pane.hidden) pane.scrollTop = 0;
    }
    const active = workbenchTabs.find(b => b.dataset.workbenchTab === tabId)!;
    const bar = active.parentElement!;
    if (bar.scrollWidth > bar.clientWidth) bar.scrollLeft = active.offsetLeft - bar.clientWidth / 2;
    if (tabId === 'rca') {
      if (solo !== 1) setView('city');
      select(null);
      scene?.showAction(null);
      scene?.showCopilot(null);
      rcaOwner = 'panel';
      renderRca(rcaPane,rcaCase,null);
      moveClock(cases[rcaCase].time);
    }
  };

  workbenchTabs.forEach((btn) =>
    btn.addEventListener('click', () => switchWorkbenchTab(btn.dataset.workbenchTab!), { signal }),
  );

  groupTabs.forEach((tab) =>
    tab.addEventListener(
      'click',
      () => {
        const g = tab.dataset.groupTab as QueryGroup;
        const firstInGroup = (engine?.listQueries() ?? getClassicQueries()).find((q) => q.group === g);
        if (firstInGroup) showQuery(firstInGroup.id);
      },
      { signal },
    ),
  );

  queriesListEl.addEventListener(
    'click',
    (event) => {
      const btn = (event.target as Element).closest<HTMLButtonElement>('[data-city-query]');
      if (btn?.dataset.cityQuery) {
        showQuery(btn.dataset.cityQuery as CityQueryId);
      }
    },
    { signal },
  );

  detailButtons.forEach((button) =>
    button.addEventListener('click', () => setDetail(button.dataset.cityDetail === 'true'), {
      signal,
    }),
  );

  sourceInputs.forEach((input) =>
    input.addEventListener(
      'change',
      () => {
        const id = input.dataset.source as SourceId;
        if (input.checked) activeSourcesSet.add(id);
        else activeSourcesSet.delete(id);
        syncSources();
        requestSnapshot(false);
      },
      { signal },
    ),
  );

  presetButtons.forEach((button) =>
    button.addEventListener(
      'click',
      () => {
        activeSourcesSet = new Set(PRESETS[button.dataset.cityPreset!]);
        syncSources();
        requestSnapshot(false);
      },
      { signal },
    ),
  );

  resultBox.addEventListener(
    'click',
    (event) => {
      const target = (event.target as Element).closest<HTMLElement>('[data-focus]');
      const focus = target ? rowTargets[Number(target.dataset.focus)] : null;
      if (!focus) return;
      scene?.focus(focus);
      const next = selectionFor(focus);
      if (next) select(next);
    },
    { signal },
  );

  const openEntityByKey = async (entityKey: string, via: 'scene' | 'link' = 'scene') => {
    const sel = parseEntityKey(entityKey) as Selection;
    setView('city');
    select(sel, via);
    if (detail || sel.type !== 'person') scene?.focus(sel);
  };

  const handleActionToolInvocation = async (toolId: string, args: Record<string, unknown>) => {
    if (!engine || !engine.isReady()) return;
    await withAgentLock(async () => {
      await resetAgent();
      const res = await engine!.invokeTool(toolId, args, {
        simTime: t,
        sources: activeSourcesSet,
        detail,
      });
      switchWorkbenchTab('agent');
      renderAgentTrace(
        `工具执行：${toolId}`,
        `Tool Call: ${toolId}`,
        [
          {
            stepIndex: 1,
            args,
            toolId: res.toolId,
            kind: res.kind,
            summaryZh: res.summaryZh,
            summaryEn: res.summaryEn,
            impactedEntities: res.impactedEntities,
          },
        ],
        res.summaryZh,
        res.summaryEn,
      );
      if (res.proposal) presentAction(res.proposal);
      else {
        requestSnapshot(false);
        reveal(agentTraceEl);
      }
    });
  };

  // Large venues only materialize full tables when opened. The disclosure
  // state is retained as live snapshots or in-place translations arrive.
  card.addEventListener('toggle', event => {
    const list = event.target;
    if (list instanceof HTMLDetailsElement && list.open && list.hasAttribute('data-deferred')
        && lastWikiDossier && lastWikiDossier.detail === detail) renderWikiCard(lastWikiDossier);
  }, { capture: true, signal });

  card.addEventListener(
    'click',
    (event) => {
      const target = event.target as Element;
      const wikiLink = target.closest<HTMLElement>('[data-wiki-link]');
      const wikiTool = target.closest<HTMLElement>('[data-wiki-tool]');
      const infoSource = target.closest<HTMLElement>('[data-info-source]');
      const infoClass = target.closest<HTMLElement>('[data-info-class]');
      const infoLayer = target.closest<HTMLElement>('[data-info-layer]');
      const toggle = target.closest<HTMLElement>('[data-toggle-source]');
      const queryLink = target.closest<HTMLElement>('[data-query]');

      if (target.closest('[data-card-close]')) {
        infoTarget = null;
        select(null);
      } else if (target.closest('[data-wiki-back]')) {
        const prev = wikiBackStack.pop();
        if (prev) {
          if (selection) wikiForwardStack.push(selection);
          select(prev, 'back');
        }
      } else if (target.closest('[data-wiki-forward]')) {
        const next = wikiForwardStack.pop();
        if (next) {
          if (selection) wikiBackStack.push(selection);
          select(next, 'forward');
        }
      } else if (target.closest('[data-wiki-fly]')) {
        if (selection && (detail || selection.type !== 'person')) {
          setView('city');
          scene?.focus(selection as FocusTarget);
        }
      } else if (target.closest('[data-wiki-detail]')) {
        setDetail(true);
      } else if (wikiLink?.dataset.wikiLink) {
        setView('city');
        const next = parseEntityKey(wikiLink.dataset.wikiLink) as Selection;
        select(next, 'link');
      } else if (wikiTool?.dataset.wikiTool) {
        const rawArgs = wikiTool.dataset.wikiToolArgs
          ? (JSON.parse(wikiTool.dataset.wikiToolArgs) as Record<string, unknown>)
          : {};
        void handleActionToolInvocation(wikiTool.dataset.wikiTool, rawArgs);
      } else if (toggle) {
        toggleSource(toggle.dataset.toggleSource as SourceId);
      } else if (queryLink?.dataset.query) {
        showQuery(queryLink.dataset.query as CityQueryId);
      } else if (infoSource?.dataset.infoSource) {
        openInfo({ type: 'source', id: infoSource.dataset.infoSource as SourceId });
      } else if (infoClass?.dataset.infoClass) {
        openInfo({ type: 'class', name: infoClass.dataset.infoClass });
      } else if (infoLayer?.dataset.infoLayer) {
        openInfo({ type: 'layer', id: infoLayer.dataset.infoLayer as 'data' });
      } else if (target.closest('[data-card-collapse]')) {
        cardCollapsed = !cardCollapsed;
        card.classList.toggle('is-collapsed', cardCollapsed);
        if (lastWikiDossier) {
          renderWikiCard(lastWikiDossier);
        }
        cardDrag.reclamp();
      }
    },
    { signal },
  );

  // Wiki Search & Quick Jump
  const renderWikiSearchResults = () => {
    const q = wikiSearchInput.value.trim();
    if (!q || lastWikiSearchItems.length === 0) {
      wikiSearchResults.hidden = true;
      wikiSearchResults.innerHTML = '';
      return;
    }
    wikiSearchResults.innerHTML = lastWikiSearchItems
      .map(
        (item) => `
          <button type="button" class="wiki-search-item" data-wiki-jump="${escapeHtml(item.entityKey)}">
            <span>${escapeHtml(tr(item.titleZh, item.titleEn))}</span>
            <code>${escapeHtml(item.className)}</code>
          </button>`,
      )
      .join('');
    wikiSearchResults.hidden = false;
  };

  let searchTimer = 0;
  wikiSearchInput.addEventListener(
    'input',
    () => {
      window.clearTimeout(searchTimer);
      const q = wikiSearchInput.value.trim();
      if (!q || !engine || !engine.isReady()) {
        lastWikiSearchItems = [];
        renderWikiSearchResults();
        return;
      }
      searchTimer = window.setTimeout(async () => {
        if (!engine) return;
        const allowPeople = detail;
        const matches = await engine.searchEntities(q, allowPeople);
        if (allowPeople !== detail || wikiSearchInput.value.trim() !== q) return;
        lastWikiSearchItems = matches;
        renderWikiSearchResults();
      }, 120);
    },
    { signal },
  );

  root.addEventListener(
    'click',
    (event) => {
      const jump = (event.target as Element).closest<HTMLElement>('[data-wiki-jump]');
      if (jump?.dataset.wikiJump) {
        wikiSearchInput.value = '';
        lastWikiSearchItems = [];
        renderWikiSearchResults();
        void openEntityByKey(jump.dataset.wikiJump);
      }
    },
    { signal },
  );

  // Playbooks, Proposals, Direct Tools, Evolution
  // Scene selection is interruptible. Only a human commit/undo holds the UI lock.
  root.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!button) return;
    const data = button.dataset;
    if (data.rcaCase) {
      rcaCase = data.rcaCase as CaseId;
      switchWorkbenchTab('rca');
    } else if (data.rcaEvolve !== undefined) {
      switchWorkbenchTab('evolution');
      reveal(evolveV11Btn);
    } else if (data.rcaPlaybook && !agentBusy) {
      if (copilot.visible()) copilot.open(false);
      switchWorkbenchTab('agent');
      void runDemo(data.rcaPlaybook as PlaybookId, Number(data.simTime));
    }
  }, { signal });
  const runDemo = async (id: PlaybookId, diagnosedTime?: number) => {
    if (!engine?.isReady() || agentBusy) return;
    const playbook = CITY_PLAYBOOKS.find(p => p.id === id)!;
    const current: NonNullable<typeof demo> = { playbook, stage: 1 };
    demo = current;
    const cleared = resetAgent();
    activePlaybook = id;
    endTour();
    setView('city');
    infoTarget = null;
    select(null);
    clearRca();
    t = diagnosedTime ?? playbook.recommendedSimTime;
    setPlaying(false);
    showProgress();
    syncAgentControls();
    reveal(proposalCard);
    const pause = () => new Promise<void>(resolve => window.setTimeout(resolve, reduced ? 0 : 320));
    const stale = () => signal.aborted || demo !== current;
    try {
      await cleared;
      if (stale()) return;
      const [run] = await Promise.all([
        engine.runPlaybook(id, { simTime: t, sources: activeSourcesSet, detail }), pause(),
      ]);
      if (!run.proposal) throw new Error('Missing playbook proposal');
      current.proposal = run.proposal;
      if (!stale() && showAgentScene) scene?.showAction(run.proposal);
      for (const step of [2, 3]) {
        if (stale()) break;
        current.stage = step;
        showProgress();
        await pause();
      }
      if (stale()) {
        if (!signal.aborted) await engine.cancelProposal(run.proposal.proposalId);
        return;
      }
      demo = null;
      lastAgentTrace = { titleZh: playbook.titleZh, titleEn: playbook.titleEn,
        steps: run.steps, narrativeZh: run.narrativeZh, narrativeEn: run.narrativeEn };
      presentAction(run.proposal);
    } catch (err) {
      if (stale()) return;
      console.error('[city] demo failed', err);
      demo = null;
      await resetAgent();
      agentError = true;
      syncAgentControls();
    }
  };
  playbookButtons.forEach(btn => btn.addEventListener('click',
    () => void runDemo(btn.dataset.playbookBtn as PlaybookId), { signal }));

  proposalCard.addEventListener('click', (event) => {
    const target = event.target as Element;
    const proposal = activeProposal;
    if (!proposal || agentBusy) return;
    const undo = target.closest('[data-result-undo]');
    if (undo || target.closest('[data-proposal-approve]')) {
      void withAgentLock(async () => {
        const result = await (undo ? engine!.undoProposal(proposal.proposalId) : engine!.executeProposal(proposal.proposalId));
        stateRevision = result.stateRevision;
        presentAction(proposal, result);
        window.clearTimeout(toastTimer);
        toast.hidden = false;
        syncAgentControls();
        toastTimer = window.setTimeout(() => { toast.hidden = true; }, 3600);
        await syncVersionUi();
      });
    } else if (target.closest('[data-proposal-dismiss]')) {
      void withAgentLock(async () => {
        const chat = inChat();
        await resetAgent();
        requestSnapshot(false);
        if (!chat) reveal(queriesPanel.querySelector('.workbench-tabs')!);
      });
    } else if (target.closest('[data-result-wiki]')) {
      cardCollapsed = false;
      void openEntityByKey(proposal.targetEntity);
    } else if (target.closest('[data-result-audit]')) {
      switchWorkbenchTab('evolution');
      const item = auditListEl.querySelector<HTMLElement>(`[data-audit-seq="${activeProposalExecution?.auditRecord.seq}"]`);
      if (item) {
        item.classList.add('is-linked');
        reveal(item);
      }
    } else if (target.closest('[data-result-evolve]')) {
      switchWorkbenchTab('evolution');
      reveal(evolveV11Btn);
      evolveV11Btn.focus({ preventScroll: true });
    }
  }, { signal });

  directToolsEl.addEventListener(
    'click',
    (event) => {
      const btn = (event.target as Element).closest<HTMLButtonElement>('[data-direct-tool]');
      if (!btn?.dataset.directTool) return;
      const args = btn.dataset.directArgs
        ? (JSON.parse(btn.dataset.directArgs) as Record<string, unknown>)
        : {};
      void handleActionToolInvocation(btn.dataset.directTool, args);
    },
    { signal },
  );

  const renderEvolutionSteps = (res: CityEvolutionResult) => {
    lastEvolutionResult = res;
    evoStepsEl.innerHTML = `
      <p class="evo-msg">${escapeHtml(tr(res.messageZh, res.messageEn))}</p>
      <ul class="evo-step-list">
        ${res.steps
          .map(
            (s) => `
          <li class="${s.passed ? 'is-pass' : 'is-fail'}">
            <span>${s.passed ? '✓' : '✕'}</span>
            <div>
              <strong>${escapeHtml(tr(s.labelZh, s.labelEn))}</strong>
              <code>${escapeHtml(s.detail)}</code>
            </div>
          </li>`,
          )
          .join('')}
      </ul>`;
  };

  evolveV11Btn.addEventListener(
    'click',
    async () => {
      if (!engine || !engine.isReady()) return;
      await withAgentLock(async () => {
        await resetAgent();
        const res = await engine!.evolveToV11(t);
        renderEvolutionSteps(res);
        await syncVersionUi();
        await openEntityByKey('flood_sensor:FS-01');
      });
    },
    { signal },
  );

  switchV10Btn.addEventListener(
    'click',
    async () => {
      if (!engine || !engine.isReady()) return;
      await withAgentLock(async () => {
        await resetAgent();
        const res = await engine!.switchVersion('v1.0', t);
        renderEvolutionSteps(res);
        if (activeQueryId === 'floodRiskCorridors') {
          activeQueryId = 'queues';
        }
        if (selection?.type === 'flood_sensor') {
          select(null);
        }
        await syncVersionUi();
        requestSnapshot(false);
      });
    },
    { signal },
  );

  // Playback & Time Axis
  playButton.addEventListener('click', () => setPlaying(!playing), { signal });
  speedButtons.forEach((button) =>
    button.addEventListener(
      'click',
      () => {
        speed = Number(button.dataset.citySpeed);
        speedButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
        syncTime();
      },
      { signal },
    ),
  );
  timeInput.addEventListener('input', () => setTimeOfDay(Number(timeInput.value)), { signal });
  dayButtons.forEach((button) =>
    button.addEventListener('click', () => setDay(Number(button.dataset.cityDay)), { signal }),
  );
  resetButton.addEventListener('click', () => scene?.resetView(), { signal });

  const syncNightButton = () => {
    nightButton.setAttribute('aria-pressed', String(nightView));
    nightButton.title = nightView
      ? tr('夜景显示：已开启', 'Night view: on')
      : tr('夜景显示：光照跟随模拟时间', 'Night view: off, lighting follows the simulated time');
  };
  nightButton.addEventListener(
    'click',
    () => {
      nightView = !nightView;
      scene?.setNightView(nightView);
      syncNightButton();
      try {
        localStorage.setItem(NIGHT_KEY, nightView ? 'on' : 'off');
      } catch {
        // Ignore storage errors
      }
    },
    { signal },
  );
  syncNightButton();

  const syncViewButton = () => {
    root.dataset.view = view;
    viewButtons.find(b => b.dataset.cityView === 'builder')!.querySelector('span')!.textContent =
      tr('本体构造', 'Builder');
    const labels = [
      tr('全部 4 层', 'All 4 Layers'), tr('L1 异构数据源', 'L1 Sources'),
      tr('L2 虚拟映射', 'L2 Mapping'), tr('L3 动态本体图谱', 'L3 Ontology'),
      tr('L4 智能体与动作', 'L4 Actions'),
    ];
    root.querySelector('.solo-bar')!.innerHTML = labels.map((text, i) =>
      `<button data-solo-layer="${i}" aria-pressed="${i === (solo ?? 0)}">${text}</button>`,
    ).join('');
    for (const button of viewButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.cityView === view));
    }
  };

  const HINT_KEY = 'city-layers-seen';
  const hintSeen = () => {
    try {
      return localStorage.getItem(HINT_KEY) === '1';
    } catch {
      return false;
    }
  };
  const dismissHint = () => {
    hint.hidden = true;
    layersButton.classList.remove('is-new');
    try {
      localStorage.setItem(HINT_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };
  const showHint = () => {
    if (hintSeen() || view !== 'city' || signal.aborted) return;
    hint.hidden = false;
    const tools = hint.parentElement!.getBoundingClientRect();
    const button = layersButton.getBoundingClientRect();
    hint.style.setProperty('--arrow', `${tools.right - (button.left + button.width / 2)}px`);
  };
  if (!hintSeen()&&initial==='city') layersButton.classList.add('is-new');

  const builder = createBuilder(
    root.querySelector('[data-builder]')!,
    {
      visible,
      engine: () => engine,
      context: () => ({ simTime: t, sources: activeSourcesSet, detail }),
      async evolve() {
        const result = await engine!.evolveToV11(t);
        renderEvolutionSteps(result);
        await syncVersionUi();
        if (result.rolledBack) throw Error(tr(result.messageZh, result.messageEn));
      },
      locate: (key) => {
        if (rcaOwner) {
          clearRca();
          switchWorkbenchTab('queries');
        }
        void openEntityByKey(key);
      },
      rca: (id) => {
        rcaCase = id;
        switchWorkbenchTab('rca');
        void refreshRca();
      },
    },
    signal,
  );
  const inspector = createInspector(root.querySelector<HTMLElement>('[data-inspector]')!, {
    context() {
      if (!engine || !inspectorQuery || inspectorQuery.queryId !== activeQueryId) return null;
      const name = rcaResult && cases[rcaResult.caseId].short;
      return {
        engine, query: inspectorQuery, detail, time: t, sources: new Set(activeSourcesSet),
        model: copilot.modelName(),
        participating: rcaResult
          ? rcaResult.sourceCoverage.filter(s => s.participates).map(s => s.sourceId)
          : getQueryMeta(activeQueryId).sources,
        caseName: name ? tr(name.zh, name.en) : undefined,
        floodCase: rcaResult?.caseId === 'culvert_flooding',
      };
    },
    rehearse(book) {
      if (copilot.visible()) copilot.open(false);
      switchWorkbenchTab('agent');
      void runDemo(book);
    },
    assist: () => copilot.open(true),
  }, signal);
  const modelObserver = new MutationObserver(() => {
    if (solo === 4) inspector.update(solo);
  });
  modelObserver.observe(root.querySelector('[data-chat-model]')!, { childList: true });
  signal.addEventListener('abort', () => modelObserver.disconnect(), { once: true });

  const syncInspector = () => {
    stage.dataset.solo = String(solo ?? '');
    scene?.setPaused(!visible() || view === 'builder' || !!solo);
    inspector.update(solo);
  };
  const setView = (next: PageView) => {
    if (next === view) return;
    const previous = view;
    view = next;
    const url = new URL(location.href);
    url.searchParams.set('view', view);
    history.replaceState(history.state, '', url);
    if (next === 'builder') suspendedLayer = solo;
    if (view !== 'layers') solo = null;
    else if (previous === 'builder') solo = suspendedLayer;
    syncViewButton();
    syncInspector();
    if (view === 'builder') {
      hasBuilt = true;
      if (nativeFullscreen() || pseudoFullscreen) void toggleFullscreen();
      resumePlaying = playing;
      endTour();
      setPlaying(false);
      startDbBoot();
      builder.show();
      root.scrollIntoView({ block: 'start' });
      return;
    }
    if (previous === 'builder') {
      builder.hide();
      scene?.setInsets(insets());
      root.scrollIntoView({ block: 'start' });
      setPlaying(resumePlaying);
      requestSnapshot(false);
    }
    if (!scene) void loadScene();
    scene?.setView(view);
    if (view === 'layers') {
      dismissHint();
      if (!nativeFullscreen() && !pseudoFullscreen) root.scrollIntoView({block: 'start', behavior: 'instant'});
      scene?.showRca(null);
    } else if (rcaResult) scene?.showRca(rcaResult, previous !== 'builder');
  };
  const setSoloLayer = (id: SoloLayer) => {
    if (id !== null && ![1, 2, 3, 4].includes(id)) throw Error('Invalid layer');
    setView('layers');
    solo = id;
    syncInspector();
    if (!id) {
      if (scene) scene.resetView();
      else void loadScene();
    }
    else startDbBoot();
    syncViewButton();
  };
  root.querySelector('.solo-bar')!.addEventListener(
    'click',
    (ev) => {
      const target = (ev.target as Element).closest<HTMLElement>('[data-solo-layer]');
      if (!target) return;
      const id = Number(target.dataset.soloLayer) as SoloLayer;
      setSoloLayer(!id || id === solo ? null : id);
      root.querySelector<HTMLElement>('[data-solo-layer="' + id + '"]')?.focus({ preventScroll: true });
    },
    { signal },
  );
  sourcesPanel.addEventListener(
    'click',
    (ev) => {
      const btn = (ev.target as Element).closest<HTMLElement>('[data-sample]');
      if (!btn || !engine) return;
      const id = btn.dataset.sample as SourceId;
      const dialog = root.querySelector<HTMLDialogElement>('.sample-dialog')!;
      dialog.showModal();
      void showSample(
        dialog.querySelector('.source-payload')!,
        sourceCatalog[id],
        engine,
        t,
        activeSourcesSet.has(id),
        selection ? selectionToEntityKey(selection) : undefined,
      );
    },
    { signal },
  );
  for (const button of viewButtons) {
    button.addEventListener('click', () => setView(button.dataset.cityView as PageView), { signal });
  }
  root.addEventListener(
    'click',
    (event) => {
      if ((event.target as Element).closest('[data-city-to-layers]')) setView('layers');
    },
    { signal },
  );
  root
    .querySelector('[data-city-hint-go]')!
    .addEventListener('click', () => setView('layers'), { signal });
  root.querySelector('[data-city-hint-close]')!.addEventListener('click', dismissHint, { signal });

  // Guided Tour
  interface TourStep extends CityTourStep {
    titleZh: string;
    titleEn: string;
    textZh: string;
    textEn: string;
    markerZh?: string;
    markerEn?: string;
    duration: number;
    enter(): void;
  }
  const byId = (id: CityQueryId) => id;
  const firstTarget = (): FocusTarget | undefined => {
    const classic = getClassicQueries().find((q) => q.id === activeQueryId);
    if (!classic) return undefined;
    const result = classic.run({ t, sources: activeSourcesSet, detail });
    const i = result.rows.findIndex((row) => row.hit && focusFor(activeQueryId, row));
    return i >= 0 ? (focusFor(activeQueryId, result.rows[i]) ?? undefined) : undefined;
  };
  const setAllSources = () => {
    activeSourcesSet = new Set(ALL_SOURCES);
    syncSources();
  };
  const TOUR: TourStep[] = [
    {
      titleZh: '街区概览',
      titleEn: 'District overview',
      textZh: '九个数据源记录街区一周的变化。地图上的对象关联当日读数和历史趋势。',
      textEn: 'Nine sources track a week in the district. Map objects link to daily readings and trends.',
      duration: 9,
      enter() {
        setView('city');
        setAllSources();
        showQuery(byId('queues'));
        if (activeProposal) return;
      if (!reduced) setPlaying(true);
        scene?.tour({ layer: 'overview' });
      },
    },
    {
      markerZh: '红灯前排队',
      markerEn: 'Queue at a red light',
      titleZh: '信号灯与排队',
      titleEn: 'Signals and queues',
      textZh: '路口排队数随信号配时变化，查询结果同步更新。',
      textEn: 'Queue lengths update as signal timing changes.',
      duration: 10,
      enter() {
        showQuery(byId('queues'));
        scene?.tour({
          focus: firstTarget(),
          marker: this.markerZh && this.markerEn ? tr(this.markerZh, this.markerEn) : undefined,
        });
      },
    },
    {
      titleZh: '图谱分层',
      titleEn: 'Graph layers',
      textZh: '九个数据源通过映射汇入虚拟知识图谱。顶层本体定义对象关系。',
      textEn: 'Mappings connect nine sources to the graph. The ontology defines their relationships.',
      duration: 9,
      enter() {
        showQuery(byId('commuteCars'));
        setView('layers');
        scene?.tour({ layer: 'overview' });
      },
    },
    {
      titleZh: '医院急救通道',
      titleEn: 'Hospital access',
      textZh: '梧桐路是市立医院唯一的急救通道。SHACL 会拦截该路段的封路提案。',
      textEn: 'Parasol Road is the only ER route to City Hospital. SHACL blocks proposals to close it.',
      duration: 0,
      enter() {
        setAllSources();
        setView('city');
        requestSnapshot(false);
        scene?.tour({ layer: 'overview' });
      },
    },
  ];

  const tourBox = root.querySelector<HTMLElement>('[data-tour]')!;
  const tourProgress = root.querySelector<HTMLElement>('[data-tour-progress]')!;
  const tourBar = root.querySelector<HTMLElement>('[data-tour-bar]')!;
  const tourExpandedEl = root.querySelector<HTMLElement>('[data-tour-expanded]')!;
  const tourMiniBarEl = root.querySelector<HTMLElement>('[data-tour-mini-bar]')!;
  const tourModePill = root.querySelector<HTMLElement>('[data-tour-mode-pill]')!;
  const tourAutoplayToggle = root.querySelector<HTMLButtonElement>('[data-tour-autoplay-toggle]')!;
  const tourMinimizeToggles = [...root.querySelectorAll<HTMLButtonElement>('[data-tour-minimize-toggle]')];
  const tourNext = root.querySelector<HTMLButtonElement>('[data-tour-next]')!;
  const tourPrev = root.querySelector<HTMLButtonElement>('[data-tour-prev]')!;
  const tourMiniStep = root.querySelector<HTMLElement>('[data-tour-mini-step]')!;
  const tourMiniTitle = root.querySelector<HTMLElement>('[data-tour-mini-title]')!;
  const tourMiniPrev = root.querySelector<HTMLButtonElement>('[data-tour-mini-prev]')!;
  const tourMiniNext = root.querySelector<HTMLButtonElement>('[data-tour-mini-next]')!;

  const tourDrag = attachFloatingCardDrag({
    card: tourBox,
    getContainer: () => stage,
    getBottomObstacle: () => timeline,
    handleSelector: '[data-tour-drag-handle]',
    allowBodyMouseDrag: true,
    margin: DEFAULT_TOUR_CARD_MARGIN,
    signal,
  });

  let touring = -1;
  let tourTimer = 0;
  let tourAutoPlay = false;
  let tourMinimized = false;
  const TOUR_KEY = 'city-tour-seen';
  const tourSeen = () => {
    try {
      return localStorage.getItem(TOUR_KEY) === '1';
    } catch {
      return false;
    }
  };

  const syncTourChrome = () => {
    const lang = currentLang();
    const mode = tourAutoPlay ? 'auto' : 'manual';
    tourBox.dataset.mode = mode;
    tourProgress.dataset.mode = mode;
    tourBox.dataset.minimized = String(tourMinimized);
    tourBox.classList.toggle('is-minimized', tourMinimized);
    tourExpandedEl.hidden = tourMinimized;
    tourMiniBarEl.hidden = !tourMinimized;

    tourModePill.dataset.mode = mode;
    tourModePill.textContent = tCity(lang, tourAutoPlay ? 'ui.tourStatusAuto' : 'ui.tourStatusManual');
    tourAutoplayToggle.setAttribute('aria-pressed', String(tourAutoPlay));
    tourAutoplayToggle.textContent = tCity(lang, tourAutoPlay ? 'ui.tourModeAuto' : 'ui.tourModeManual');
    tourAutoplayToggle.title = tCity(
      lang,
      tourAutoPlay ? 'ui.tourModeAutoTitle' : 'ui.tourModeManualTitle',
    );

    const dragHint = tCity(lang, 'ui.cardDragHint');
    for (const handle of tourBox.querySelectorAll<HTMLElement>('[data-tour-drag-handle]')) {
      handle.title = dragHint;
    }

    for (const btn of tourMinimizeToggles) {
      const inMini = Boolean(btn.closest('[data-tour-mini-bar]'));
      btn.setAttribute('aria-expanded', String(!inMini));
      const text = tCity(lang, inMini ? 'ui.tourExpand' : 'ui.tourMinimize');
      const aria = tCity(lang, inMini ? 'ui.tourExpandAria' : 'ui.tourMinimizeAria');
      btn.textContent = text;
      btn.setAttribute('aria-label', aria);
      btn.title = aria;
    }

    const last = touring === TOUR.length - 1;
    const prevLabel = tCity(lang, 'ui.tourPrev');
    const nextLabel = tCity(lang, last ? 'ui.tourDone' : 'ui.tourNext');
    tourMiniPrev.setAttribute('aria-label', prevLabel);
    tourMiniPrev.title = prevLabel;
    tourMiniNext.setAttribute('aria-label', nextLabel);
    tourMiniNext.title = nextLabel;
    tourPrev.disabled = touring <= 0;
    tourMiniPrev.disabled = touring <= 0;
  };

  const syncTourProgress = () => {
    window.clearTimeout(tourTimer);
    if (touring < 0) return;
    const step = TOUR[touring];
    if (!step) return;
    const last = touring === TOUR.length - 1;
    tourBar.style.transition = 'none';
    if (!tourAutoPlay) {
      tourBar.style.width = `${((touring + 1) / Math.max(1, TOUR.length)) * 100}%`;
      return;
    }
    tourBar.style.width = last ? '100%' : '0';
    if (!last && step.duration) {
      void tourBar.offsetWidth;
      tourBar.style.transition = `width ${step.duration}s linear`;
      tourBar.style.width = '100%';
      tourTimer = window.setTimeout(() => showTourStep(touring + 1), step.duration * 1000);
    }
  };

  const syncTourLocale = () => {
    syncTourChrome();
    if (touring < 0) return;
    const step = TOUR[touring];
    if (!step) return;
    const last = touring === TOUR.length - 1;
    const title = tr(step.titleZh, step.titleEn);
    root.querySelector<HTMLElement>('[data-tour-title]')!.textContent = title;
    root.querySelector<HTMLElement>('[data-tour-text]')!.textContent = tr(step.textZh, step.textEn);
    tourMiniTitle.textContent = title;
    tourMiniTitle.title = title;
    tourNext.textContent = last ? tCity(currentLang(), 'ui.tourDone') : tr('下一步', 'Next');
    if (step.markerZh && step.markerEn) {
      scene?.updateTourMarker(tr(step.markerZh, step.markerEn));
    }
    tourDrag.reclamp();
  };

  const showTourStep = (index: number) => {
    window.clearTimeout(tourTimer);
    touring = index;
    const step = TOUR[index];
    stage.classList.add('is-touring');
    tourBox.hidden = false;
    hint.hidden = true;
    infoTarget = null;
    select(null);
    scene?.setInsets(insets());
    const stepLabel = `${index + 1} / ${TOUR.length}`;
    const title = tr(step.titleZh, step.titleEn);
    root.querySelector<HTMLElement>('[data-tour-step]')!.textContent = stepLabel;
    root.querySelector<HTMLElement>('[data-tour-title]')!.textContent = title;
    root.querySelector<HTMLElement>('[data-tour-text]')!.textContent = tr(step.textZh, step.textEn);
    tourMiniStep.textContent = stepLabel;
    tourMiniTitle.textContent = title;
    tourMiniTitle.title = title;
    const last = index === TOUR.length - 1;
    tourNext.textContent = last ? tCity(currentLang(), 'ui.tourDone') : tr('下一步', 'Next');
    syncTourChrome();
    step.enter();
    syncTourProgress();
    tourDrag.reclamp();
  };

  const endTour = () => {
    window.clearTimeout(tourTimer);
    try {
      localStorage.setItem(TOUR_KEY, '1');
      localStorage.setItem(HINT_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    layersButton.classList.remove('is-new');
    hint.hidden = true;
    if (touring < 0) return;
    touring = -1;
    tourAutoPlay = false;
    tourMinimized = false;
    syncTourChrome();
    stage.classList.remove('is-touring');
    tourBox.hidden = true;
    scene?.tour(null);
    setAllSources();
    requestSnapshot(false);
    scene?.setInsets(insets());
    scene?.resetView();
  };

  const advanceTourNext = () => (touring >= TOUR.length - 1 ? endTour() : showTourStep(touring + 1));
  const advanceTourPrev = () => {
    if (touring > 0) showTourStep(touring - 1);
  };

  tourNext.addEventListener('click', advanceTourNext, { signal });
  tourPrev.addEventListener('click', advanceTourPrev, { signal });
  tourMiniNext.addEventListener('click', advanceTourNext, { signal });
  tourMiniPrev.addEventListener('click', advanceTourPrev, { signal });
  tourAutoplayToggle.addEventListener(
    'click',
    () => {
      tourAutoPlay = !tourAutoPlay;
      syncTourChrome();
      syncTourProgress();
    },
    { signal },
  );
  for (const btn of tourMinimizeToggles) {
    btn.addEventListener(
      'click',
      () => {
        const nextView = toggleTourCardMinimized({
          minimized: tourMinimized,
          position: tourDrag.getPosition(),
        });
        tourMinimized = nextView.minimized;
        syncTourChrome();
        tourDrag.reclamp();
      },
      { signal },
    );
  }
  root.querySelector('[data-tour-skip]')!.addEventListener('click', endTour, { signal });
  root.querySelector('[data-city-tour]')!.addEventListener(
    'click',
    () => {
      tourMinimized = false;
      tourAutoPlay = false;
      showTourStep(0);
    },
    { signal },
  );
  syncTourChrome();
  signal.addEventListener('abort', () => window.clearTimeout(tourTimer));

  sourcesPanel.addEventListener(
    'click',
    (event) => {
      const target = event.target as HTMLElement;
      const button = target.closest<HTMLElement>('[data-info-source], [data-info-layer]');
      if (!button) return;
      event.preventDefault();
      if (button.dataset.infoSource) {
        openInfo({ type: 'source', id: button.dataset.infoSource as SourceId });
      } else openInfo({ type: 'layer', id: button.dataset.infoLayer as 'ontology' });
    },
    { signal },
  );

  // Fullscreen
  type FullscreenTarget = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
  type FullscreenDocument = Document & {
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => Promise<void> | void;
  };
  const doc = document as FullscreenDocument;
  let pseudoFullscreen = false;
  const nativeFullscreen = () => (doc.fullscreenElement ?? doc.webkitFullscreenElement) === stage;

  const syncFullscreenLabel = () => {
    const full = nativeFullscreen() || pseudoFullscreen;
    fullscreenButton.setAttribute(
      'aria-label',
      full ? tr('退出全屏', 'Exit full screen') : tr('全屏', 'Full screen'),
    );
  };

  const syncFullscreen = () => {
    const full = nativeFullscreen() || pseudoFullscreen;
    stage.classList.toggle('is-fullscreen', full);
    stage.classList.toggle('is-pseudo-fullscreen', pseudoFullscreen);
    document.documentElement.classList.toggle('geo-locked', pseudoFullscreen);
    fullscreenButton.setAttribute('aria-pressed', String(full));
    syncFullscreenLabel();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        scene?.resetView();
        cardDrag.reclamp();
        tourDrag.reclamp();
        copilotDrag.reclamp();
      }),
    );
  };

  const setPseudoFullscreen = (value: boolean) => {
    pseudoFullscreen = value;
    syncFullscreen();
  };

  const toggleFullscreen = async () => {
    if (nativeFullscreen()) {
      await (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.());
      return;
    }
    if (pseudoFullscreen) {
      setPseudoFullscreen(false);
      return;
    }
    const target = stage as FullscreenTarget;
    try {
      if (target.requestFullscreen) await target.requestFullscreen({ navigationUI: 'hide' });
      else if (target.webkitRequestFullscreen) await target.webkitRequestFullscreen();
      else setPseudoFullscreen(true);
    } catch {
      setPseudoFullscreen(true);
    }
  };

  const isTyping = (target: EventTarget | null) =>
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ['TEXTAREA', 'SELECT'].includes(target.tagName) ||
      (target.tagName === 'INPUT' &&
        (target as HTMLInputElement).type !== 'range' &&
        (target as HTMLInputElement).type !== 'checkbox'));
  const stageInView = () => {
    const rect = stage.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight;
  };

  fullscreenButton.addEventListener('click', () => void toggleFullscreen(), { signal });
  document.addEventListener('fullscreenchange', syncFullscreen, { signal });
  document.addEventListener('webkitfullscreenchange', syncFullscreen, { signal });
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') {
        if (pseudoFullscreen) setPseudoFullscreen(false);
        else if (touring >= 0 && !nativeFullscreen()) endTour();
        else if ((selection || infoTarget) && !nativeFullscreen()) {
          infoTarget = null;
          select(null);
        }
        return;
      }
      if (
        event.key.toLowerCase() === 'f' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !isTyping(event.target) &&
        !document.querySelector('dialog[open]') &&
        stageInView()
      ) {
        event.preventDefault();
        void toggleFullscreen();
      }
    },
    { signal },
  );

  const insets = (): Insets => {
    if (touring >= 0 || getComputedStyle(queriesPanel).position !== 'absolute') {
      return { left: 0, right: 0, top: 0, bottom: 0 };
    }
    const area = viewport.getBoundingClientRect();
    return {
      left: Math.max(0, queriesPanel.getBoundingClientRect().right - area.left),
      right: Math.max(0, area.right - (stage.querySelector<HTMLElement>('[data-copilot]:not([hidden])') ?? sourcesPanel).getBoundingClientRect().left),
      top: 0,
      bottom: Math.max(0, area.bottom - timeline.getBoundingClientRect().top),
    };
  };
  const resizeObserver = new ResizeObserver(() => scene?.setInsets(insets()));
  resizeObserver.observe(stage);

  window.__CITY_DEBUG__ = {
    ready: false,
    dbReady: false,
    endTour,
    setView,setSoloLayer,getSoloLayer:()=>solo,
    setNightView(value) {
      nightView = value;
      scene?.setNightView(value);
      syncNightButton();
    },
    setPlaying,
    setDay,
    setTimeOfDay,
    setQuery(id) {
      showQuery(id);
    },
    setCameraPose(pos, target) {
      scene?.setCameraPose(pos, target);
    },
    getCameraPose() {
      return scene ? scene.getCameraPose() : null;
    },
    getPickScreenPoint(sel) {
      return scene ? scene.getPickScreenPoint(sel) : null;
    },
    getFrameCount:()=>scene?.getFrameCount()??0,
    getMetrics() {
      return scene ? scene.getMetrics() : null;
    },
    async openWiki(entityKey) {
      await openEntityByKey(entityKey);
    },
    getVersion() {
      return activeVersion;
    },
    getStateRevision() {
      return stateRevision;
    },
    async getAuditChain() {
      if (!engine || !engine.isReady()) return { records: [], verification: { valid: true, length: 0 } };
      return engine.listAudit(50);
    },
    async evolveToV11() {
      if (!engine) throw new Error('CityEngine not initialized');
      const res = await engine.evolveToV11(t);
      renderEvolutionSteps(res);
      await syncVersionUi();
      requestSnapshot(false);
      return res;
    },
    async switchVersion(v) {
      if (!engine) throw new Error('CityEngine not initialized');
      const res = await engine.switchVersion(v, t);
      renderEvolutionSteps(res);
      await syncVersionUi();
      requestSnapshot(false);
      return res;
    },
    getActiveState() {
      return {
        t,
        day: dayOf(t),
        view,
        nightView,
        playing,
        queryId: activeQueryId,
        sources: [...activeSourcesSet],
        selection,
        activeVersion,
        stateRevision,
      };
    },
  };

  const bootDatabase = async () => {
    try {
      const { createCityEngine } = await import('../engine/cityEngine');
      if (signal.aborted) return null;
      const created = createCityEngine({
        activeSources: () => activeSourcesSet,
        onProgress: (st) => {
          lastDbBootStage = st;
          syncDbStatusPill();
        },
      });
      await created.init();
      if (signal.aborted) {
        await created.close();
        return null;
      }
      engine = created;
      if (view === 'builder') builder.show();
      for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-sample]')) btn.disabled = false;
      syncAgentControls();
      if (window.__CITY_DEBUG__) window.__CITY_DEBUG__.dbReady = true;
      await syncVersionUi();
      if (visible()) requestSnapshot(false);
      return engine;
    } catch (err) {
      console.error('[city] PGlite boot failed:', err);
      dbBootFailed = true;
      syncAgentControls();
      syncDbStatusPill();
      return null;
    }
  };

  // Lazy load 3D scene immediately on stage intersection
  const loadScene = async () => {
    if (!visible() || !stageInViewport || sceneLoading || scene || view === 'builder' || solo) return;
    sceneLoading = true;
    if (!webglAvailable()) {
      stage.classList.add('is-fallback');
      sceneStatusKind = 'no-webgl';
      syncSceneStatus();
      startDbBoot();
      return;
    }
    sceneStatusKind = 'loading';
    syncSceneStatus();
    try {
      const { createCityScene } = await import('./scene');
      if (signal.aborted || !visible() || !stageInViewport || (view as PageView) === 'builder' || solo) {
        sceneLoading = false;
        return;
      }
      scene = await createCityScene(
        viewport,
        pinLayer,
        { onSelect: select, onInfo: openInfo },
        { view, reducedMotion: reduced, t, sources: activeSourcesSet, detail, nightView },
      );
      if(signal.aborted){scene.dispose();scene=null;return;}
      stage.classList.add('is-ready');
      sceneStatusKind = 'none';
      syncSceneStatus();
      scene.setInsets(insets());
      const current = view as PageView;
      if (current === 'builder') scene.setPaused(true);
      else scene.setView(current);
      scene.resetView();
      if (!visible() || solo) scene.setPaused(true);
      scene.setTime(t, playing, speed);
      if (lastOverlay) scene.setOperationalOverlay(lastOverlay);
      if (rcaResult && view === 'city') scene.showRca(rcaResult);
      lastSelectionKey = '';
      if (actionVisible() && activeProposal) scene.showAction(activeProposal, activeProposalExecution?.status);
      requestSnapshot(!activeProposal);
      if (window.__CITY_DEBUG__) window.__CITY_DEBUG__.ready = true;
      if (hasBuilt || initial === 'layers') {
        if (selection && !semanticKey.test(selectionToEntityKey(selection))) scene.focus(selection);
        return;
      }
      if (!reduced && !copilot.visible() && !rcaOwner) setPlaying(true);
      if (rcaOwner) return;
      if (tourSeen()) tourTimer = window.setTimeout(showHint, 1500);
      else tourTimer = window.setTimeout(() => !signal.aborted && touring < 0 && showTourStep(0), 600);
    } catch (error) {
      console.error(error);
      stage.classList.add('is-fallback');
      sceneStatusKind = 'error';
      syncSceneStatus();
      startDbBoot();
    }
  };

  const moveClock = (time: number, playing = false) => {
    t = Math.max(0, Math.min(DAY_COUNT * DAY - 1, time));
    setPlaying(playing);
  };
  const chatScene = (command: SceneCommand) => {
    if (!copilot.visible()) return;
    switch (command.type) {
      case 'time': moveClock(command.time, command.playing); break;
      case 'solo':setSoloLayer(command.layer); break;
      case 'view':
        if (command.view) setView(command.view);
        if (command.theme && document.documentElement.dataset.theme !== command.theme)
          document.querySelector<HTMLButtonElement>('[data-theme-toggle]')?.click();
        break;
      case 'focus':
        setView('city');
        if (command.wiki) void openEntityByKey(command.key);
        else {
          const target = parseEntityKey(command.key);
          scene?.focus(target);
          scene?.showCopilot({items:[{key:command.key,zh:command.key,en:command.key}],tone:'green',time:t},false);
        }
        break;
      case 'rca':
        if (command.result.stateRevision !== engine?.getStateRevision() ||
            command.result.sourceCoverage.some(s => s.active !== activeSourcesSet.has(s.sourceId))) break;
        clearRca();
        setView('city');
        select(null);
        moveClock(command.result.simTime);
        rcaCase = command.result.caseId;
        rcaOwner = 'chat';
        rcaKey = diagnosisKey();
        presentRca(command.result);
        break;
      case 'map':
        if (!rcaPane.hidden) switchWorkbenchTab('queries');
        clearRca();
        setView('city');
        select(null);
        scene?.showCopilot(command.focus);
        break;
      case 'query':
        clearRca();
        switchWorkbenchTab('queries');
        showQuery(command.id,false);
        break;
    }
  };
  const openPin = (event: Event) => {
    const pin = (event.target as HTMLElement).closest<HTMLElement>('.pin-copilot[data-entity]');
    if (!pin?.dataset.entity) return;
    if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    void openEntityByKey(pin.dataset.entity);
  };
  pinLayer.addEventListener('click', openPin, { signal });
  pinLayer.addEventListener('keydown', openPin, { signal });
  const copilot = setupCopilot(root, {
    context() {
      // A slow provider must not replace a newer case, time window or action.
      const seq = rcaReqSeq;
      const submittedAt = Math.floor(t / 60);
      return {
        ...engine!.createToolContext({ simTime: t, sources: new Set(activeSourcesSet), detail }),
        selectedEntity: card.hidden ? undefined : card.dataset.activeEntityKey,
        scene(command) {
          if (command.type === 'rca' && (seq !== rcaReqSeq || submittedAt !== Math.floor(t / 60))) return;
          chatScene(command);
        },
      };
    },
    lock: withAgentLock,
    open() {
      endTour();
      dismissHint();
      setPlaying(false);
      if (inChat() && activeProposal) scene?.showAction(activeProposal,activeProposalExecution?.status);
      syncAgentControls();
    },
    close() {
      if (rcaOwner === 'chat') {
        if (!rcaPane.hidden) rcaOwner = 'panel';
        else clearRca();
      }
      scene?.showCopilot(null);
      if (inChat()) scene?.showAction(null);
    },
    startTurn() {
      scene?.showAction(null);
      scene?.showCopilot(null);
    },
    async clear() {
      if (rcaOwner === 'chat') {
        if (rcaPane.hidden) clearRca();
        else rcaOwner = 'panel';
      }
      if (inChat()) await resetAgent();
      scene?.showCopilot(null);
      requestSnapshot(false);
    },
    async present(proposal,steps,slot) {
      await resetAgent();
      slot.append(proposalCard);
      lastAgentTrace = {titleZh:proposal.titleZh,titleEn:proposal.titleEn,steps,narrativeZh:'',narrativeEn:''};
      moveClock(proposal.simTime);
      presentAction(proposal);
    },
    focus: key => { scene?.showCopilot(null); void openEntityByKey(key); },
    time: time => moveClock(time),
  }, signal);
  syncAgentControls();
  const unsubscribeLocale = subscribeLocale((nextLocale) => {
    syncDbStatusPill();
    if (topbarVerPill) {
      topbarVerPill.textContent = tCity(nextLocale, 'db.topbarVersion', { version: activeVersion });
    }
    syncSceneStatus();
    syncDay(true);
    syncViewButton();
    if (view === 'builder') builder.show();
    syncPlayButtonLabel();
    syncNightButton();
    syncFullscreenLabel();
    renderQueryButtonsList();
    syncPanels();
    syncSources();
    syncTourLocale();
    renderDirectTools();
    syncAgentControls();
    showProgress();
    if (showAgentScene && demo?.proposal) scene?.showAction(demo.proposal, undefined, false);
    if (lastAgentTrace && !activeProposal) {
      renderAgentTrace(
        lastAgentTrace.titleZh,
        lastAgentTrace.titleEn,
        lastAgentTrace.steps,
        lastAgentTrace.narrativeZh,
        lastAgentTrace.narrativeEn,
      );
    }
    if (activeProposal) {
      renderProposalCard(activeProposal, activeProposalExecution ?? undefined);
      if (actionVisible()) scene?.showAction(activeProposal, activeProposalExecution?.status, false);
    }
    if (lastEvolutionResult) {
      renderEvolutionSteps(lastEvolutionResult);
    }
    if (!wikiSearchResults.hidden) renderWikiSearchResults();
    copilot.refresh();
    syncAgentControls();
    renderLiveSqlEvidence();
    void renderAuditPanel();
    scene?.refreshLocale();
    if (rcaResult && !rcaPane.hidden) renderRca(rcaPane,rcaCase,rcaResult);
    lastResultHtml = '';
    lastCardHtml = '';
    if (!infoTarget && lastWikiDossier) {
      renderWikiCard(lastWikiDossier);
    } else if (infoTarget) {
      renderFallbackCard();
    }
    requestSnapshot(false);
  });
  signal.addEventListener('abort', unsubscribeLocale, { once: true });

  // Stage.shouldRender still gates the GPU on canvas intersection and visibility.
  // The larger runtime boundary also stops simulation time and periodic SQL work.
  const syncVisibility = () => {
    syncPlayback();
    scene?.setPaused(!visible() || view === 'builder' || !!solo);
    if (!visible()) return;
    void startDbBoot();
    if (view === 'builder') builder.show();
    else {
      void loadScene();
      if (engine) requestSnapshot(false);
    }
    cardDrag.reclamp();
    tourDrag.reclamp();
    copilotDrag.reclamp();
  };
  document.addEventListener('visibilitychange', syncVisibility, { signal });
  const loader = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === stage) stageInViewport = entry.isIntersecting;
      else intersecting = entry.isIntersecting;
    }
    syncVisibility();
  });
  loader.observe(stage);
  if (initial === 'builder') builder.show();
  loader.observe(root.closest('#live-runtime')!);

  const zoomHint = viewport.querySelector<HTMLElement>('[data-wheel-hint]')!;
  let hintTimer = 0;
  viewport.addEventListener('wheel', (event) => {
    if (!(event.target instanceof HTMLCanvasElement)) return;
    if (nativeFullscreen() || pseudoFullscreen || event.ctrlKey || event.metaKey || event.altKey) {
      zoomHint.hidden = true;
      return;
    }
    // OrbitControls calls preventDefault. Bypass its handler but preserve page scrolling.
    event.stopPropagation();
    zoomHint.hidden = false;
    window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => { zoomHint.hidden = true; }, 1500);
  }, { capture: true, passive: true, signal });

  signal.addEventListener('abort', () => {
    cancelAnimationFrame(frame);
    window.clearTimeout(hintTimer);
    if (nativeFullscreen()) void (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen?.());
    document.documentElement.classList.remove('geo-locked');
    loader.disconnect();
    resizeObserver.disconnect();
    scene?.dispose();
    scene = null;
    void engine?.close();
    engine = null;
    if (window.__CITY_DEBUG__) delete window.__CITY_DEBUG__;
  });

  root.setAttribute('data-ready', '');
  syncViewButton();
  showQuery(activeQueryId);
  return {
    bootDatabase,
    navigate(next: PageView | 'agent') {
      setView(next === 'agent' ? 'city' : next);
      if (next === 'agent') switchWorkbenchTab('agent');
    },
  };
}
