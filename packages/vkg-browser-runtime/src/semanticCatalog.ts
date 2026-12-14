import type { PgRuntime } from './pgRuntime';

export type SemanticExecutionMode = 'browser-pglite-precompiled-ontop';

export interface CompiledQuerySpec<
  TRow extends Record<string, unknown> = Record<string, unknown>,
> {
  id: string;
  title: string;
  description: string;
  minVersion: string;
  sparql: string;
  ontopSql: string;
  executedSql: string;
  sqlEquivalenceNote?: string;
  columns: string[];
  decodeRow?: (row: Record<string, unknown>) => TRow;
}

export interface SemanticVersionBundle {
  version: string;
  label: string;
  ontologyTurtle: string;
  mappingTurtle: string;
  shaclTurtle: string;
  ontologySha256: string;
  mappingSha256: string;
  ontopVersion: string;
  validatedAt: string;
  queries: Record<string, CompiledQuerySpec>;
}

export interface SemanticVersionSummary {
  version: string;
  label: string;
  ontopVersion: string;
  ontologySha256: string;
  mappingSha256: string;
  validatedAt: string;
  queryCount: number;
  active: boolean;
}

export interface PresetQueryExecutionResult<
  TRow extends Record<string, unknown> = Record<string, unknown>,
> {
  queryId: string;
  title: string;
  description: string;
  semanticVersion: string;
  semanticLabel: string;
  ontopVersion: string;
  ontologySha256: string;
  mappingSha256: string;
  validatedAt: string;
  executionMode: SemanticExecutionMode;
  sparql: string;
  ontopSql: string;
  executedSql: string;
  sqlEquivalenceNote?: string;
  columns: string[];
  rows: TRow[];
  rowCount: number;
  durationMs: number;
}

export type SemanticCatalogErrorCode =
  | 'EMPTY_CATALOG'
  | 'UNKNOWN_VERSION'
  | 'QUERY_NOT_IN_VERSION';

export class SemanticCatalogError extends Error {
  readonly code: SemanticCatalogErrorCode;
  readonly activeVersion?: string;
  readonly requestedVersion?: string;
  readonly queryId?: string;
  readonly availableInVersions?: string[];

  constructor(
    code: SemanticCatalogErrorCode,
    message: string,
    details: {
      activeVersion?: string;
      requestedVersion?: string;
      queryId?: string;
      availableInVersions?: string[];
    } = {},
  ) {
    super(message);
    this.name = 'SemanticCatalogError';
    this.code = code;
    this.activeVersion = details.activeVersion;
    this.requestedVersion = details.requestedVersion;
    this.queryId = details.queryId;
    this.availableInVersions = details.availableInVersions;
  }
}

export interface SemanticCatalog {
  getActiveVersion(): string;
  getActiveBundle(): SemanticVersionBundle;
  getBundle(version: string): SemanticVersionBundle | undefined;
  listVersions(): SemanticVersionSummary[];
  listQueries(version?: string): CompiledQuerySpec[];
  switchVersion(version: string): SemanticVersionBundle;
  executePresetQuery<
    TRow extends Record<string, unknown> = Record<string, unknown>,
  >(
    pg: PgRuntime,
    queryId: string,
    params?: unknown[],
  ): Promise<PresetQueryExecutionResult<TRow>>;
}

function nowMs(): number {
  if (
    typeof globalThis.performance !== 'undefined' &&
    typeof globalThis.performance.now === 'function'
  ) {
    return globalThis.performance.now();
  }
  return Date.now();
}

function normalizeBundles(
  bundles:
    | readonly SemanticVersionBundle[]
    | Record<string, SemanticVersionBundle>,
): Map<string, SemanticVersionBundle> {
  const map = new Map<string, SemanticVersionBundle>();
  const list = Array.isArray(bundles) ? bundles : Object.values(bundles);
  for (const bundle of list) {
    if (!bundle.version || !bundle.version.trim()) {
      throw new SemanticCatalogError(
        'UNKNOWN_VERSION',
        'SemanticVersionBundle.version must be a non-empty string.',
      );
    }
    map.set(bundle.version, bundle);
  }
  return map;
}

/**
 * Manages versioned precompiled Ontop semantic bundles (e.g. v1.0 / v1.1),
 * supports atomic hot-switching, and executes real SQL against a live PGlite
 * runtime while exposing full SPARQL -> Ontop SQL provenance.
 */
export function createSemanticCatalog(
  bundles:
    | readonly SemanticVersionBundle[]
    | Record<string, SemanticVersionBundle>,
  initialVersion: string,
): SemanticCatalog {
  const bundleMap = normalizeBundles(bundles);

  if (bundleMap.size === 0) {
    throw new SemanticCatalogError(
      'EMPTY_CATALOG',
      'Semantic catalog requires at least one SemanticVersionBundle.',
    );
  }

  const initialBundle = bundleMap.get(initialVersion);
  if (!initialBundle) {
    throw new SemanticCatalogError(
      'UNKNOWN_VERSION',
      `Initial semantic version "${initialVersion}" does not exist. Available versions: ${[...bundleMap.keys()].join(', ')}`,
      { requestedVersion: initialVersion },
    );
  }

  let activeBundle: SemanticVersionBundle = initialBundle;

  function getActiveVersion(): string {
    return activeBundle.version;
  }

  function getActiveBundle(): SemanticVersionBundle {
    return activeBundle;
  }

  function getBundle(version: string): SemanticVersionBundle | undefined {
    return bundleMap.get(version);
  }

  function listVersions(): SemanticVersionSummary[] {
    return [...bundleMap.values()].map((bundle) => ({
      version: bundle.version,
      label: bundle.label,
      ontopVersion: bundle.ontopVersion,
      ontologySha256: bundle.ontologySha256,
      mappingSha256: bundle.mappingSha256,
      validatedAt: bundle.validatedAt,
      queryCount: Object.keys(bundle.queries).length,
      active: bundle.version === activeBundle.version,
    }));
  }

  function listQueries(version?: string): CompiledQuerySpec[] {
    const target = version ? bundleMap.get(version) : activeBundle;
    if (!target) {
      throw new SemanticCatalogError(
        'UNKNOWN_VERSION',
        `Semantic version "${version}" does not exist. Available versions: ${[...bundleMap.keys()].join(', ')}`,
        {
          activeVersion: activeBundle.version,
          requestedVersion: version,
        },
      );
    }
    return Object.values(target.queries);
  }

  function switchVersion(version: string): SemanticVersionBundle {
    const next = bundleMap.get(version);
    if (!next) {
      throw new SemanticCatalogError(
        'UNKNOWN_VERSION',
        `Cannot switch to unknown semantic version "${version}". Available versions: ${[...bundleMap.keys()].join(', ')}`,
        {
          activeVersion: activeBundle.version,
          requestedVersion: version,
        },
      );
    }
    activeBundle = next;
    return activeBundle;
  }

  async function executePresetQuery<
    TRow extends Record<string, unknown> = Record<string, unknown>,
  >(
    pg: PgRuntime,
    queryId: string,
    params?: unknown[],
  ): Promise<PresetQueryExecutionResult<TRow>> {
    const bundleSnapshot = activeBundle;
    const spec = bundleSnapshot.queries[queryId];

    if (!spec) {
      const availableInVersions = [...bundleMap.values()]
        .filter((bundle) => Object.prototype.hasOwnProperty.call(bundle.queries, queryId))
        .map((bundle) => bundle.version);

      const availabilityHint =
        availableInVersions.length > 0
          ? ` (available in version(s): ${availableInVersions.join(', ')})`
          : ' (not registered in any version)';

      throw new SemanticCatalogError(
        'QUERY_NOT_IN_VERSION',
        `Query "${queryId}" is not supported in active semantic version "${bundleSnapshot.version}"${availabilityHint}.`,
        {
          activeVersion: bundleSnapshot.version,
          queryId,
          availableInVersions,
        },
      );
    }

    const startedAt = nowMs();
    const queryResult = await pg.query<Record<string, unknown>>(
      spec.executedSql,
      params,
    );
    const durationMs = Math.max(0, Math.round((nowMs() - startedAt) * 100) / 100);

    const decodedRows = spec.decodeRow
      ? queryResult.rows.map((row) => spec.decodeRow!(row) as TRow)
      : (queryResult.rows as TRow[]);

    const columns =
      spec.columns.length > 0
        ? [...spec.columns]
        : queryResult.fields.map((field) => field.name);

    return {
      queryId: spec.id,
      title: spec.title,
      description: spec.description,
      semanticVersion: bundleSnapshot.version,
      semanticLabel: bundleSnapshot.label,
      ontopVersion: bundleSnapshot.ontopVersion,
      ontologySha256: bundleSnapshot.ontologySha256,
      mappingSha256: bundleSnapshot.mappingSha256,
      validatedAt: bundleSnapshot.validatedAt,
      executionMode: 'browser-pglite-precompiled-ontop',
      sparql: spec.sparql,
      ontopSql: spec.ontopSql,
      executedSql: spec.executedSql,
      ...(spec.sqlEquivalenceNote !== undefined
        ? { sqlEquivalenceNote: spec.sqlEquivalenceNote }
        : {}),
      columns,
      rows: decodedRows,
      rowCount: decodedRows.length,
      durationMs,
    };
  }

  return {
    getActiveVersion,
    getActiveBundle,
    getBundle,
    listVersions,
    listQueries,
    switchVersion,
    executePresetQuery,
  };
}
