import { afterEach, describe, expect, it } from 'vitest';
import {
  createPgRuntime,
  createSingleFlightLock,
  type PgExtensions,
  type PgRuntime,
} from '../src/pgRuntime';

const activeRuntimes: PgRuntime[] = [];

function trackRuntime(runtime: PgRuntime): PgRuntime {
  activeRuntimes.push(runtime);
  return runtime;
}

afterEach(async () => {
  while (activeRuntimes.length > 0) {
    const runtime = activeRuntimes.pop()!;
    await runtime.close();
  }
});

describe('createSingleFlightLock', () => {
  it('serializes concurrent tasks in strict FIFO order and recovers after errors', async () => {
    const lock = createSingleFlightLock();
    const events: string[] = [];

    const p1 = lock.runExclusive(async () => {
      events.push('start-1');
      expect(lock.isBusy()).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 25));
      events.push('end-1');
      return 'ok-1';
    });

    const p2 = lock.runExclusive(async () => {
      events.push('start-2');
      await new Promise((resolve) => setTimeout(resolve, 10));
      events.push('error-2');
      throw new Error('intentional failure');
    });

    const p3 = lock.runExclusive(async () => {
      events.push('start-3');
      events.push('end-3');
      return 'ok-3';
    });

    expect(lock.pendingCount()).toBe(3);

    await expect(p1).resolves.toBe('ok-1');
    await expect(p2).rejects.toThrow('intentional failure');
    await expect(p3).resolves.toBe('ok-3');

    expect(events).toEqual([
      'start-1',
      'end-1',
      'start-2',
      'error-2',
      'start-3',
      'end-3',
    ]);
    expect(lock.isBusy()).toBe(false);
    expect(lock.pendingCount()).toBe(0);
  });
});

describe('createPgRuntime', () => {
  it('initializes multi-schema PGlite idempotently with progress stages and runs queries', async () => {
    const stages: string[] = [];
    const pg = trackRuntime(
      createPgRuntime({
        ddlSql: [
          `
            CREATE SCHEMA scada;
            CREATE SCHEMA erp;

            CREATE TABLE scada.buses (
              bus_id TEXT PRIMARY KEY,
              bus_name TEXT NOT NULL,
              voltage_pu DOUBLE PRECISION NOT NULL DEFAULT 1.0
            );

            CREATE TABLE erp.work_orders (
              order_id TEXT PRIMARY KEY,
              bus_id TEXT NOT NULL REFERENCES scada.buses(bus_id),
              status TEXT NOT NULL
            );
          `,
        ],
        seedSql: `
          INSERT INTO scada.buses (bus_id, bus_name, voltage_pu) VALUES
            ('BUS-1', 'Hospital Bus', 0.98),
            ('BUS-2', 'Industrial Park', 1.01);
          INSERT INTO erp.work_orders (order_id, bus_id, status) VALUES
            ('WO-100', 'BUS-1', 'OPEN');
        `,
        onProgress: (stage) => stages.push(stage),
      }),
    );

    // Concurrent init() calls must share a single initialization without duplicating DDL.
    await Promise.all([pg.init(), pg.init()]);
    await pg.init();

    expect(pg.isReady()).toBe(true);
    expect(pg.isClosed()).toBe(false);
    expect(stages).toEqual([
      'pglite:creating',
      'pglite:ready',
      'pglite:executing-ddl',
      'pglite:executing-seed',
      'pglite:initialized',
    ]);

    const res = await pg.query<{
      order_id: string;
      bus_name: string;
      voltage_pu: number;
    }>(
      `
        SELECT w.order_id, b.bus_name, b.voltage_pu
        FROM erp.work_orders w
        JOIN scada.buses b ON b.bus_id = w.bus_id
        WHERE w.order_id = $1
      `,
      ['WO-100'],
    );

    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]).toEqual({
      order_id: 'WO-100',
      bus_name: 'Hospital Bus',
      voltage_pu: 0.98,
    });
  });

  it('commits valid transactions and truly rolls back on tx.rollback() and thrown errors', async () => {
    const pg = trackRuntime(
      createPgRuntime({
        initSql: `
          CREATE SCHEMA ops;
          CREATE TABLE ops.switches (
            switch_id TEXT PRIMARY KEY,
            state TEXT NOT NULL,
            loading_pct DOUBLE PRECISION NOT NULL
          );
          INSERT INTO ops.switches VALUES ('SW-1', 'OPEN', 42.0);
        `,
      }),
    );
    await pg.init();

    // 1. Explicit tx.rollback() must undo writes.
    const rollbackOutcome = await pg.runTransaction(async (tx) => {
      await tx.query(
        `UPDATE ops.switches SET state = 'CLOSED', loading_pct = 96.5 WHERE switch_id = $1`,
        ['SW-1'],
      );
      const inside = await tx.query<{ state: string; loading_pct: number }>(
        `SELECT state, loading_pct FROM ops.switches WHERE switch_id = 'SW-1'`,
      );
      expect(inside.rows[0]).toEqual({ state: 'CLOSED', loading_pct: 96.5 });
      await tx.rollback();
      expect(tx.closed).toBe(true);
      return 'rolled-back';
    });
    expect(rollbackOutcome).toBe('rolled-back');

    const afterExplicitRollback = await pg.query<{
      state: string;
      loading_pct: number;
    }>(`SELECT state, loading_pct FROM ops.switches WHERE switch_id = 'SW-1'`);
    expect(afterExplicitRollback.rows[0]).toEqual({
      state: 'OPEN',
      loading_pct: 42.0,
    });

    // 2. Unhandled exception inside transaction must also roll back.
    await expect(
      pg.runTransaction(async (tx) => {
        await tx.query(
          `UPDATE ops.switches SET state = 'CLOSED', loading_pct = 99.0 WHERE switch_id = 'SW-1'`,
        );
        throw new Error('guardrail abort');
      }),
    ).rejects.toThrow('guardrail abort');

    const afterErrorRollback = await pg.query<{
      state: string;
      loading_pct: number;
    }>(`SELECT state, loading_pct FROM ops.switches WHERE switch_id = 'SW-1'`);
    expect(afterErrorRollback.rows[0]).toEqual({
      state: 'OPEN',
      loading_pct: 42.0,
    });

    // 3. Normal return commits persistently.
    await pg.runTransaction(async (tx) => {
      await tx.query(
        `UPDATE ops.switches SET state = 'CLOSED', loading_pct = 71.5 WHERE switch_id = $1`,
        ['SW-1'],
      );
    });

    const afterCommit = await pg.query<{ state: string; loading_pct: number }>(
      `SELECT state, loading_pct FROM ops.switches WHERE switch_id = 'SW-1'`,
    );
    expect(afterCommit.rows[0]).toEqual({
      state: 'CLOSED',
      loading_pct: 71.5,
    });
  });

  it('introspects newly created tables, columns, nullability, PKs, and cross-schema FKs', async () => {
    const pg = trackRuntime(
      createPgRuntime({
        ddlSql: `
          CREATE SCHEMA scada;
          CREATE TABLE scada.buses (
            bus_id TEXT PRIMARY KEY,
            bus_name TEXT NOT NULL
          );
        `,
      }),
    );
    await pg.init();

    // Schema does not have tables before v1.1 evolution.
    const emptyIntrospection = await pg.introspectSchema('v2g');
    expect(emptyIntrospection).toEqual({ schema: 'v2g', tables: [] });

    // Dynamically create a new schema + table with a cross-schema FK.
    await pg.exec(`
      CREATE SCHEMA v2g;
      CREATE TABLE v2g.ev_charging_hubs (
        hub_id TEXT PRIMARY KEY,
        bus_id TEXT NOT NULL REFERENCES scada.buses(bus_id),
        soc_percent DOUBLE PRECISION NOT NULL,
        max_discharge_mw DOUBLE PRECISION NOT NULL,
        remarks TEXT
      );
    `);

    const discovered = await pg.introspectSchema('v2g');
    expect(discovered.schema).toBe('v2g');
    expect(discovered.tables).toHaveLength(1);

    const table = discovered.tables[0];
    expect(table.name).toBe('ev_charging_hubs');
    expect(table.tableType).toBe('BASE TABLE');
    expect(table.primaryKeyColumns).toEqual(['hub_id']);

    expect(
      table.columns.map((c) => ({
        name: c.name,
        dataType: c.dataType,
        nullable: c.nullable,
        isPrimaryKey: c.isPrimaryKey,
      })),
    ).toEqual([
      { name: 'hub_id', dataType: 'text', nullable: false, isPrimaryKey: true },
      { name: 'bus_id', dataType: 'text', nullable: false, isPrimaryKey: false },
      {
        name: 'soc_percent',
        dataType: 'double precision',
        nullable: false,
        isPrimaryKey: false,
      },
      {
        name: 'max_discharge_mw',
        dataType: 'double precision',
        nullable: false,
        isPrimaryKey: false,
      },
      { name: 'remarks', dataType: 'text', nullable: true, isPrimaryKey: false },
    ]);

    expect(table.foreignKeys).toHaveLength(1);
    expect(table.foreignKeys[0]).toMatchObject({
      columnName: 'bus_id',
      referencedSchema: 'scada',
      referencedTable: 'buses',
      referencedColumn: 'bus_id',
    });
  });

  it('supports optional PGlite extensions and cleans up on close()', async () => {
    let extensionSetupCalled = false;
    const extensions: PgExtensions = {
      demoMarker: {
        name: 'demoMarker',
        setup: async () => {
          extensionSetupCalled = true;
          return {
            namespaceObj: { version: '1.0' },
          };
        },
      },
    };

    const pg = trackRuntime(createPgRuntime({ extensions }));
    await expect(pg.query('SELECT 1')).rejects.toThrow(
      'PgRuntime is not initialized. Call init() first.',
    );

    await pg.init();
    expect(extensionSetupCalled).toBe(true);

    await pg.close();
    expect(pg.isClosed()).toBe(true);
    expect(pg.isReady()).toBe(false);
    await expect(pg.query('SELECT 1')).rejects.toThrow('PgRuntime has been closed.');
  });

  it('serializes concurrent read-modify-write transactions via single-flight lock without lost updates', async () => {
    const pg = trackRuntime(
      createPgRuntime({
        initSql: `
          CREATE TABLE counters (id TEXT PRIMARY KEY, val INTEGER NOT NULL);
          INSERT INTO counters VALUES ('c1', 0);
        `,
      }),
    );
    await pg.init();

    const increment = async (delayMs: number) =>
      pg.runTransaction(async (tx) => {
        const current = await tx.query<{ val: number }>(
          `SELECT val FROM counters WHERE id = 'c1'`,
        );
        const next = Number(current.rows[0].val) + 1;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        await tx.query(`UPDATE counters SET val = $1 WHERE id = 'c1'`, [next]);
        return next;
      });

    const [r1, r2, r3] = await Promise.all([
      increment(25),
      increment(10),
      increment(5),
    ]);

    expect([r1, r2, r3]).toEqual([1, 2, 3]);
    const finalRow = await pg.query<{ val: number }>(
      `SELECT val FROM counters WHERE id = 'c1'`,
    );
    expect(Number(finalRow.rows[0].val)).toBe(3);
  });
});
