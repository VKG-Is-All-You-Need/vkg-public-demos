import { decodePacks, HYDRO, ER, TIDAL, effectiveBundle, type PackId } from './cityEvolutionPacks';
/**
 * Main browser-native PGlite + Dynamic Ontology + LLM Wiki engine facade for `demos/city`.
 *
 * Orchestrates `vkg-browser-runtime` (`createPgRuntime`, `introspectSchema`,
 * `validateShaclTurtle`, `verifyProvChain`) with City-specific schemas, queries,
 * two-phase guardrailed actions, Wiki dossier generation, tool registry,
 * built-in playbooks, BYOK fetch client, and single-transaction `v1.0 <-> v1.1` evolution.
 */
import {
  createPgRuntime,
  type PgRuntime,
  type SchemaIntrospection,
} from 'vkg-browser-runtime/pgRuntime';
import { cases, type CaseId, type RcaInput, createRcaEngine } from './cityRca';
import type { ProvChainVerification } from 'vkg-browser-runtime/provChain';
import type { ShaclReport } from 'vkg-browser-runtime/shaclRuntime';
import type { CityContext } from '../lib/city/queries';
import type { SourceId } from '../lib/city/sources';
import { createCityActionEngine, type ActionExecutionResult, type ActionProposal } from './cityActions';
import { createCityEvolutionEngine, type CityEvolutionResult } from './cityEvolution';
import { insertEntityNoteInTx, listProvRecords, type CityProvRecord } from './cityProv';
import {
  ensureAllDaysHydrated,
  ensureDayHydrated,
  listPgQueries,
  queryEntityTimeSeries,
  queryOperationalOverlay,
  runPgCityQuery,
  type EntityTimeSeriesResult,
  type OperationalSnapshotOverlay,
  type PgCityQueryResult,
  type PgQueryCatalogEntry,
} from './cityQueriesPg';
import { CITY_DOMAIN_SCHEMAS, CITY_V10_DDL_SQL } from './citySchema';
import { buildCityBaseSeedSql } from './citySeeder';
import { validateCityTxShacl } from './cityShacl';
import { generateEntityWiki, searchWikiEntities, type EntityWikiDossier, type WikiSearchItem } from './cityWiki';
import { runBuiltInPlaybook, type PlaybookId, type PlaybookRunResult } from './playbooks';
import {
  type CityQueryId,
  type CitySemanticBundle,
  type SemanticVersionId,
} from './semanticBundles';
import {
  invokeCityTool,
  listToolsForVersion,
  type ToolContext,
  type ToolDescriptor,
  type ToolInvocationResult,
} from './toolRegistry';

export interface CityEngineOptions {
  activeSources?: () => ReadonlySet<SourceId>;
  onProgress?: (stage: string) => void;
}

export interface CityEngine {
  refreshGraph(): Promise<void>;
  graphRevision(): Promise<string>;
  runRootCauseAnalysis: ReturnType<typeof createRcaEngine>;
  readFullCoverage: ReturnType<typeof createRcaEngine>;
  init(): Promise<void>;
  close(): Promise<void>;
  isReady(): boolean;
  getPgRuntime(): PgRuntime;
  getActivePacks(): PackId[];
  applyPacks(ids:readonly PackId[], time:number, opts?:import('./cityEvolution').ApplyOptions):Promise<CityEvolutionResult>;
  getActiveVersion(): SemanticVersionId;
  getStateRevision(): number;
  getActiveBundle(): CitySemanticBundle;
  getInitialShaclReport(): ShaclReport | null;
  listQueries(): PgQueryCatalogEntry[];
  runQuery(queryId: CityQueryId, ctx: CityContext): Promise<PgCityQueryResult>;
  getEntityWiki(
    entityKey: string,
    opts: { simTime: number; sources: ReadonlySet<SourceId>; detail: boolean; previousKey?: string },
  ): Promise<EntityWikiDossier>;
  searchEntities(query: string, detail?: boolean): Promise<WikiSearchItem[]>;
  getTimeSeries(
    entityKey: string,
    simTime: number,
    preferredMetric?: string,
  ): Promise<EntityTimeSeriesResult>;
  getOperationalOverlay(guardrailFlashRoadId?: number | null, simTime?:number): Promise<OperationalSnapshotOverlay>;
  listTools(): ToolDescriptor[];
  invokeTool(
    toolId: string,
    args: unknown,
    opts: { simTime: number; sources: ReadonlySet<SourceId>; detail: boolean },
  ): Promise<ToolInvocationResult>;
  previewAction: ReturnType<typeof createCityActionEngine>['previewAction'];
  executeProposal(proposalId: string, actor?: string): Promise<ActionExecutionResult>;
  undoProposal(id: string): Promise<ActionExecutionResult>;
  cancelProposal(id: string): Promise<void>;
  getProposal(proposalId: string): ActionProposal | null;
  runPlaybook(
    playbookId: PlaybookId,
    opts: { simTime: number; sources: ReadonlySet<SourceId>; detail: boolean },
  ): Promise<PlaybookRunResult>;
  evolveToV11(
    simTime: number,
    opts?: { simulateFailure?: boolean; actor?: string },
  ): Promise<CityEvolutionResult>;
  switchVersion(
    targetVersion: SemanticVersionId,
    simTime: number,
    actor?: string,
  ): Promise<CityEvolutionResult>;
  listAudit(limit?: number): Promise<{ records: CityProvRecord[]; verification: ProvChainVerification }>;
  ensureAllDaysHydrated(): Promise<void>;
  introspectAllSchemas(): Promise<SchemaIntrospection[]>;
  appendAgentNote(input: {
    entityKey: string;
    simTime: number;
    authorLabel: string;
    titleZh: string;
    titleEn: string;
    bodyText: string;
  }): Promise<void>;
  createToolContext(opts: {
    simTime: number;
    sources: ReadonlySet<SourceId>;
    detail: boolean;
  }): ToolContext;
}

export function createCityEngine(options: CityEngineOptions = {}): CityEngine {
  const pg = createPgRuntime({
    dataDir: 'memory://',
    ddlSql: CITY_V10_DDL_SQL,
    seedSql: buildCityBaseSeedSql(),
    onProgress: options.onProgress,
  });

  let activePacks: PackId[] = [];
  let activeVersion: SemanticVersionId = 'v1.0';
  let stateRevision = 1;
  let initialShaclReport: ShaclReport | null = null;
  let initPromise: Promise<void> | null = null;

  const analyze = createRcaEngine(pg, options.activeSources);
  let activeWindow: RcaInput | undefined;
  const runRootCauseAnalysis = async (input: RcaInput) => {
    activeWindow = input;
    return analyze(input);
  };
  async function refreshGraph() {
    const active = activeWindow;
    for (const caseId of Object.keys(cases) as CaseId[]) await analyze({ caseId });
    if (active && active === activeWindow)
      await analyze({ ...active, enabledSources: options.activeSources?.() ?? active.enabledSources });
  }
  async function graphRevision() {
    const {
      rows: [row],
    } = await pg.query<{
      stamp: string;
    }>(`SELECT value||':'||coalesce((SELECT max(seq_id) FROM audit.prov_operations),0) stamp
      FROM audit.runtime_meta WHERE key='state_revision'`);
    return row.stamp;
  }
  async function afterMutation<T extends { stateRevision: number }>(result: T): Promise<T> {
    if (stateRevision !== result.stateRevision) {
      stateRevision = result.stateRevision;
      await refreshGraph();
    }
    return result;
  }
  const actionEngine = createCityActionEngine(pg);
  const evolutionEngine = createCityEvolutionEngine(pg, (ids) => {
    activePacks = [...ids];
    activeVersion = ids.includes(HYDRO) ? 'v1.1' : 'v1.0';
  });

  async function syncMetaCache(): Promise<void> {
    const res = await pg.query<{ key: string; value: string }>(
      "SELECT key, value FROM audit.runtime_meta WHERE key IN ('active_version', 'state_revision','active_packs')",
    );
    const map = new Map(res.rows.map((r) => [r.key, r.value]));
    activeVersion = map.get('active_version') === 'v1.1' ? 'v1.1' : 'v1.0';
    activePacks = decodePacks(map.get('active_packs'), activeVersion);
    stateRevision = Number(map.get('state_revision') ?? 1);
  }

  async function init(): Promise<void> {
    if (pg.isReady() && initialShaclReport) return;
    if (initPromise) return initPromise;

    initPromise = (async () => {
      await pg.init();
      options.onProgress?.('city:hydrating-day0');
      await ensureDayHydrated(pg, 0);
      await syncMetaCache();
      await refreshGraph();
      options.onProgress?.('city:shacl-selftest');
      const check = await validateCityTxShacl(pg.getRawDb(), activeVersion, []);
      initialShaclReport = check.report;
      options.onProgress?.('city:ready');
    })().finally(() => {
      initPromise = null;
    });

    return initPromise;
  }

  function createToolContext(opts: {
    simTime: number;
    sources: ReadonlySet<SourceId>;
    detail: boolean;
  }): ToolContext {
    return {
      pg,
      actionEngine,
      runRootCauseAnalysis,
      simTime: opts.simTime,
      sources: opts.sources,
      activeVersion,
      detail: opts.detail,
    };
  }

  return {
    init,refreshGraph,graphRevision,
    ensureAllDaysHydrated: () => ensureAllDaysHydrated(pg),
    runRootCauseAnalysis,
    // The all-source comparison must not overwrite the active, filtered Wiki or RCA window.
    readFullCoverage: createRcaEngine(pg, undefined, false),
    close: () => pg.close(),
    isReady: () => pg.isReady() && initialShaclReport !== null,
    getPgRuntime: () => pg,
    getActivePacks:()=>[...activePacks],
    applyPacks:async(ids,time,opts)=>afterMutation(await evolutionEngine.applyPacks(ids,time,opts)),
    getActiveVersion: () => activeVersion,
    getStateRevision: () => stateRevision,
    getActiveBundle: () => effectiveBundle(activePacks),
    getInitialShaclReport: () => initialShaclReport,
    listQueries: () => listPgQueries(activeVersion,activePacks),
    runQuery: (queryId, ctx) => runPgCityQuery(pg, queryId, ctx, activeVersion),
    getEntityWiki: (entityKey, opts) =>
      generateEntityWiki(pg, entityKey, {
        previousKey: opts.previousKey,
        simTime: opts.simTime,
        sources: opts.sources,
        activeVersion,
        detail: opts.detail,
      }),
    searchEntities: (query, detail) => searchWikiEntities(pg, query, activeVersion, detail),
    getTimeSeries: (entityKey, simTime, preferredMetric) =>
      queryEntityTimeSeries(pg, entityKey, simTime, activeVersion, preferredMetric),
    getOperationalOverlay: (guardrailFlashRoadId = null, simTime) =>
      queryOperationalOverlay(pg, activeVersion, guardrailFlashRoadId, simTime),
    listTools: () => listToolsForVersion(activeVersion),
    invokeTool: (toolId, args, opts) =>
      invokeCityTool(toolId, args, createToolContext(opts)),
    previewAction: actionEngine.previewAction,
    async executeProposal(proposalId, actor) {
      return afterMutation(await actionEngine.executeProposal(proposalId, actor));
    },
    async undoProposal(id) {
      return afterMutation(await actionEngine.undoProposal(id));
    },
    cancelProposal: (id) => actionEngine.cancelProposal(id),
    getProposal: (id) => actionEngine.getProposal(id),
    runPlaybook: (playbookId, opts) =>
      runBuiltInPlaybook(playbookId, createToolContext(opts)),
    async evolveToV11(simTime, opts) {
      return afterMutation(await evolutionEngine.evolveToV11(simTime, opts));
    },
    async switchVersion(targetVersion, simTime, actor) {
      return afterMutation(await evolutionEngine.switchVersion(targetVersion, simTime, actor));
    },
    listAudit: (limit = 50) => listProvRecords(pg, limit),
    async introspectAllSchemas() {
      const schemas: string[] = [...CITY_DOMAIN_SCHEMAS, 'ops', 'audit','semantic'];
      if (activePacks.includes(ER) || activePacks.includes(TIDAL)) schemas.push('evolution');
      if (activeVersion === 'v1.1') schemas.push('hydro_ext');
      return Promise.all(schemas.map((s) => pg.introspectSchema(s)));
    },
    async appendAgentNote(input) {
      await pg.runTransaction(async (tx) => {
        await insertEntityNoteInTx(tx, {
          entityKey: input.entityKey,
          authorType: 'agent',
          authorLabel: input.authorLabel,
          simTime: input.simTime,
          semanticVersion: activeVersion,
          auditId: null,
          status: 'agent_note',
          titleZh: input.titleZh,
          titleEn: input.titleEn,
          bodyZh: input.bodyText,
          bodyEn: input.bodyText,
        });
      });
    },
    createToolContext,
  };
}
