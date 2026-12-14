import { PGlite } from '@electric-sql/pglite';
import type {
  PGliteOptions,
  QueryOptions,
  Results,
  Transaction,
} from '@electric-sql/pglite';

export type PgTransaction = Transaction;
export type PgQueryResult<T = Record<string, unknown>> = Results<T>;
export type PgExtensions = NonNullable<PGliteOptions['extensions']>;

export interface SingleFlightLock {
  runExclusive<T>(fn: () => Promise<T> | T): Promise<T>;
  isBusy(): boolean;
  pendingCount(): number;
}

export interface PgRuntimeOptions {
  /** Optional PGlite dataDir; defaults to in-memory `'memory://'`. */
  dataDir?: string;
  /** Optional PGlite extensions (e.g. PostGIS for water demo only). */
  extensions?: PgExtensions;
  /** Optional extra PGlite configuration excluding dataDir and extensions. */
  pgliteOptions?: Omit<PGliteOptions, 'dataDir' | 'extensions'>;
  /** Ordered DDL SQL script(s) executed first during init(). */
  ddlSql?: string | readonly string[];
  /** Ordered seed SQL script(s) executed after ddlSql during init(). */
  seedSql?: string | readonly string[];
  /** Ordered SQL script(s) executed after ddlSql/seedSql during init(). */
  initSql?: string | readonly string[];
  /** Optional cold-start stage callback for frontend loading feedback. */
  onProgress?: (stage: string) => void;
  /** Optional external single-flight lock to share across subsystems. */
  lock?: SingleFlightLock;
}

export interface RunTransactionOptions {
  /**
   * Whether to acquire the runtime single-flight lock before entering the
   * PGlite transaction. Defaults to `true`. Set to `false` only when already
   * executing inside `pgRuntime.runExclusive(...)`.
   */
  useLock?: boolean;
}

export interface IntrospectedColumn {
  name: string;
  dataType: string;
  udtName: string;
  nullable: boolean;
  defaultValue: string | null;
  ordinalPosition: number;
  isPrimaryKey: boolean;
}

export interface IntrospectedForeignKey {
  constraintName: string;
  columnName: string;
  referencedSchema: string;
  referencedTable: string;
  referencedColumn: string;
}

export interface IntrospectedTable {
  schema: string;
  name: string;
  tableType: string;
  columns: IntrospectedColumn[];
  primaryKeyColumns: string[];
  foreignKeys: IntrospectedForeignKey[];
}

export interface SchemaIntrospection {
  schema: string;
  tables: IntrospectedTable[];
}

export interface PgRuntime {
  readonly lock: SingleFlightLock;
  init(): Promise<void>;
  isReady(): boolean;
  isClosed(): boolean;
  getRawDb(): PGlite;
  runExclusive<T>(fn: () => Promise<T> | T): Promise<T>;
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
    options?: QueryOptions,
  ): Promise<PgQueryResult<T>>;
  exec(sql: string, options?: QueryOptions): Promise<Array<PgQueryResult>>;
  runTransaction<T>(
    fn: (tx: PgTransaction) => Promise<T>,
    options?: RunTransactionOptions,
  ): Promise<T>;
  introspectSchema(schemaName: string): Promise<SchemaIntrospection>;
  close(): Promise<void>;
}

/**
 * FIFO async mutex / single-flight queue that strictly serializes operations
 * (actions, rollbacks, schema evolutions, resets) on a single browser PGlite
 * connection without deadlocking when an operation throws.
 */
export function createSingleFlightLock(): SingleFlightLock {
  let tail: Promise<void> = Promise.resolve();
  let active = false;
  let pending = 0;

  return {
    runExclusive<T>(fn: () => Promise<T> | T): Promise<T> {
      pending += 1;
      const previous = tail;
      let release!: () => void;
      tail = new Promise<void>((resolve) => {
        release = resolve;
      });

      return (async () => {
        await previous;
        active = true;
        try {
          return await fn();
        } finally {
          active = false;
          pending -= 1;
          release();
        }
      })();
    },
    isBusy(): boolean {
      return active;
    },
    pendingCount(): number {
      return pending;
    },
  };
}

function normalizeSqlList(sql?: string | readonly string[]): string[] {
  if (!sql) {
    return [];
  }
  const items = typeof sql === 'string' ? [sql] : sql;
  return items.map((chunk) => chunk.trim()).filter((chunk) => chunk.length > 0);
}

interface RawTableRow {
  table_name: string;
  table_type: string;
}

interface RawColumnRow {
  table_name: string;
  column_name: string;
  ordinal_position: number;
  data_type: string;
  udt_name: string;
  is_nullable: string;
  column_default: string | null;
}

interface RawPkRow {
  table_name: string;
  column_name: string;
  ordinal_position: number;
}

interface RawFkRow {
  constraint_name: string;
  table_name: string;
  column_name: string;
  foreign_table_schema: string;
  foreign_table_name: string;
  foreign_column_name: string;
}

/**
 * Creates a browser/Node isomorphic PostgreSQL runtime backed by PGlite.
 */
export function createPgRuntime(options: PgRuntimeOptions = {}): PgRuntime {
  const lock = options.lock ?? createSingleFlightLock();
  const ddlScripts = normalizeSqlList(options.ddlSql);
  const seedScripts = normalizeSqlList(options.seedSql);
  const initScripts = normalizeSqlList(options.initSql);
  const onProgress = options.onProgress;

  let db: PGlite | null = null;
  let initPromise: Promise<void> | null = null;
  let initialized = false;
  let closed = false;

  function emit(stage: string): void {
    onProgress?.(stage);
  }

  function requireDb(): PGlite {
    if (closed) {
      throw new Error('PgRuntime has been closed.');
    }
    if (!db || !initialized) {
      throw new Error('PgRuntime is not initialized. Call init() first.');
    }
    return db;
  }

  async function init(): Promise<void> {
    if (initialized && db && !closed) {
      return;
    }
    if (initPromise) {
      return initPromise;
    }

    initPromise = (async () => {
      closed = false;
      emit('pglite:creating');

      const pgliteConfig: PGliteOptions = {
        ...options.pgliteOptions,
        dataDir: options.dataDir ?? 'memory://',
        ...(options.extensions ? { extensions: options.extensions } : {}),
      };

      const instance = await PGlite.create(pgliteConfig);
      try {
        emit('pglite:ready');

        if (ddlScripts.length > 0) {
          emit('pglite:executing-ddl');
          for (const sql of ddlScripts) {
            await instance.exec(sql);
          }
        }

        if (seedScripts.length > 0) {
          emit('pglite:executing-seed');
          for (const sql of seedScripts) {
            await instance.exec(sql);
          }
        }

        if (initScripts.length > 0) {
          emit('pglite:executing-init');
          for (const sql of initScripts) {
            await instance.exec(sql);
          }
        }

        db = instance;
        initialized = true;
        emit('pglite:initialized');
      } catch (error) {
        try {
          await instance.close();
        } catch {
          // Ignore close error during failed initialization cleanup.
        }
        db = null;
        initialized = false;
        throw error;
      } finally {
        initPromise = null;
      }
    })();

    return initPromise;
  }

  async function query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
    queryOptions?: QueryOptions,
  ): Promise<PgQueryResult<T>> {
    const activeDb = requireDb();
    return activeDb.query<T>(sql, params, queryOptions);
  }

  async function exec(
    sql: string,
    queryOptions?: QueryOptions,
  ): Promise<Array<PgQueryResult>> {
    const activeDb = requireDb();
    return activeDb.exec(sql, queryOptions);
  }

  async function runTransaction<T>(
    fn: (tx: PgTransaction) => Promise<T>,
    txOptions: RunTransactionOptions = {},
  ): Promise<T> {
    const useLock = txOptions.useLock ?? true;
    const execute = async (): Promise<T> => {
      const activeDb = requireDb();
      return activeDb.transaction(async (tx) => fn(tx));
    };

    if (useLock) {
      return lock.runExclusive(execute);
    }
    return execute();
  }

  async function introspectSchema(
    schemaName: string,
  ): Promise<SchemaIntrospection> {
    const activeDb = requireDb();

    const tablesResult = await activeDb.query<RawTableRow>(
      `
        SELECT table_name, table_type
        FROM information_schema.tables
        WHERE table_schema = $1
          AND table_type IN ('BASE TABLE', 'VIEW')
        ORDER BY table_name
      `,
      [schemaName],
    );

    const columnsResult = await activeDb.query<RawColumnRow>(
      `
        SELECT
          table_name,
          column_name,
          ordinal_position,
          data_type,
          udt_name,
          is_nullable,
          column_default
        FROM information_schema.columns
        WHERE table_schema = $1
        ORDER BY table_name, ordinal_position
      `,
      [schemaName],
    );

    const pkResult = await activeDb.query<RawPkRow>(
      `
        SELECT
          tc.table_name,
          kcu.column_name,
          kcu.ordinal_position
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name
         AND tc.table_schema = kcu.table_schema
         AND tc.table_name = kcu.table_name
        WHERE tc.table_schema = $1
          AND tc.constraint_type = 'PRIMARY KEY'
        ORDER BY tc.table_name, kcu.ordinal_position
      `,
      [schemaName],
    );

    const fkResult = await activeDb.query<RawFkRow>(
      `
        SELECT
          c.conname AS constraint_name,
          src_rel.relname AS table_name,
          src_att.attname AS column_name,
          tgt_ns.nspname AS foreign_table_schema,
          tgt_rel.relname AS foreign_table_name,
          tgt_att.attname AS foreign_column_name
        FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_class src_rel
          ON src_rel.oid = c.conrelid
        JOIN pg_catalog.pg_namespace src_ns
          ON src_ns.oid = src_rel.relnamespace
        JOIN pg_catalog.pg_class tgt_rel
          ON tgt_rel.oid = c.confrelid
        JOIN pg_catalog.pg_namespace tgt_ns
          ON tgt_ns.oid = tgt_rel.relnamespace
        JOIN LATERAL unnest(c.conkey, c.confkey)
          WITH ORDINALITY AS cols(src_attnum, tgt_attnum, ord)
          ON true
        JOIN pg_catalog.pg_attribute src_att
          ON src_att.attrelid = src_rel.oid
         AND src_att.attnum = cols.src_attnum
        JOIN pg_catalog.pg_attribute tgt_att
          ON tgt_att.attrelid = tgt_rel.oid
         AND tgt_att.attnum = cols.tgt_attnum
        WHERE c.contype = 'f'
          AND src_ns.nspname = $1
        ORDER BY src_rel.relname, c.conname, cols.ord
      `,
      [schemaName],
    );

    const pkByTable = new Map<string, string[]>();
    const pkSetByTable = new Map<string, Set<string>>();
    for (const row of pkResult.rows) {
      const list = pkByTable.get(row.table_name) ?? [];
      list.push(row.column_name);
      pkByTable.set(row.table_name, list);

      const set = pkSetByTable.get(row.table_name) ?? new Set<string>();
      set.add(row.column_name);
      pkSetByTable.set(row.table_name, set);
    }

    const columnsByTable = new Map<string, IntrospectedColumn[]>();
    for (const row of columnsResult.rows) {
      const pkSet = pkSetByTable.get(row.table_name);
      const list = columnsByTable.get(row.table_name) ?? [];
      list.push({
        name: row.column_name,
        dataType: row.data_type,
        udtName: row.udt_name,
        nullable: row.is_nullable === 'YES',
        defaultValue: row.column_default,
        ordinalPosition: Number(row.ordinal_position),
        isPrimaryKey: pkSet?.has(row.column_name) ?? false,
      });
      columnsByTable.set(row.table_name, list);
    }

    const fksByTable = new Map<string, IntrospectedForeignKey[]>();
    for (const row of fkResult.rows) {
      const list = fksByTable.get(row.table_name) ?? [];
      list.push({
        constraintName: row.constraint_name,
        columnName: row.column_name,
        referencedSchema: row.foreign_table_schema,
        referencedTable: row.foreign_table_name,
        referencedColumn: row.foreign_column_name,
      });
      fksByTable.set(row.table_name, list);
    }

    const tables: IntrospectedTable[] = tablesResult.rows.map((row) => ({
      schema: schemaName,
      name: row.table_name,
      tableType: row.table_type,
      columns: columnsByTable.get(row.table_name) ?? [],
      primaryKeyColumns: pkByTable.get(row.table_name) ?? [],
      foreignKeys: fksByTable.get(row.table_name) ?? [],
    }));

    return {
      schema: schemaName,
      tables,
    };
  }

  async function close(): Promise<void> {
    if (initPromise) {
      try {
        await initPromise;
      } catch {
        // Ignore failed init during shutdown.
      }
    }
    const activeDb = db;
    db = null;
    initialized = false;
    closed = true;
    if (activeDb && !activeDb.closed) {
      await activeDb.close();
    }
  }

  return {
    lock,
    init,
    isReady: () => initialized && !closed && db !== null && !db.closed,
    isClosed: () => closed,
    getRawDb: () => requireDb(),
    runExclusive: <T>(fn: () => Promise<T> | T) => lock.runExclusive(fn),
    query,
    exec,
    runTransaction,
    introspectSchema,
    close,
  };
}
