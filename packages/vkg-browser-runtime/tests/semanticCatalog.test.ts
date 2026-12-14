import { afterEach, describe, expect, it } from 'vitest';
import { createPgRuntime, type PgRuntime } from '../src/pgRuntime';
import { sha256Hex } from '../src/provChain';
import {
  SemanticCatalogError,
  createSemanticCatalog,
  type SemanticVersionBundle,
} from '../src/semanticCatalog';

const runtimes: PgRuntime[] = [];

afterEach(async () => {
  while (runtimes.length > 0) {
    await runtimes.pop()!.close();
  }
});

function buildSampleBundles(): SemanticVersionBundle[] {
  const ontV10 = '@prefix grid: <http://vkg.demo/grid#> . grid:Bus a <http://www.w3.org/2002/07/owl#Class> .';
  const mapV10 = 'mappingId bus-map\ntarget grid:bus/{bus_id} a grid:Bus .\nsource SELECT bus_id, bus_name, vm_pu FROM scada.buses';
  const ontV11 = `${ontV10}\ngrid:V2GHub a <http://www.w3.org/2002/07/owl#Class> .`;
  const mapV11 = `${mapV10}\nmappingId v2g-map\ntarget grid:v2g/{hub_id} a grid:V2GHub .`;

  const qBuses = {
    id: 'q_buses',
    title: 'Active Substation Buses',
    description: 'Lists buses and voltages from scada.buses',
    minVersion: 'v1.0',
    sparql: 'SELECT ?busId ?name ?vmPu WHERE { ?b grid:busId ?busId ; grid:name ?name ; grid:vmPu ?vmPu . }',
    ontopSql: 'SELECT bus_id, bus_name, vm_pu FROM scada.buses ORDER BY bus_id',
    executedSql: 'SELECT bus_id, bus_name, vm_pu FROM scada.buses ORDER BY bus_id',
    columns: ['bus_id', 'bus_name', 'vm_pu'],
  };

  const qV2g = {
    id: 'q_v2g_hubs',
    title: 'V2G Charging Hubs (v1.1)',
    description: 'Lists dynamically onboarded V2G hubs with host buses',
    minVersion: 'v1.1',
    sparql: 'SELECT ?hubId ?busName ?socPct WHERE { ?h a grid:V2GHub ; grid:hubId ?hubId ; grid:socPct ?socPct ; grid:connectedBus/grid:name ?busName . }',
    ontopSql:
      'SELECT h.hub_id, b.bus_name, h.soc_percent FROM v2g.ev_charging_hubs h JOIN scada.buses b ON b.bus_id = h.bus_id ORDER BY h.hub_id',
    executedSql:
      'SELECT h.hub_id, b.bus_name, h.soc_percent FROM v2g.ev_charging_hubs h JOIN scada.buses b ON b.bus_id = h.bus_id ORDER BY h.hub_id',
    sqlEquivalenceNote: 'Identical to Ontop 5.2.1 PostgreSQL rewriting',
    columns: ['hub_id', 'bus_name', 'soc_percent'],
    decodeRow: (row: Record<string, unknown>) => ({
      ...row,
      soc_percent: Number(row.soc_percent),
    }),
  };

  return [
    {
      version: 'v1.0',
      label: 'Baseline Grid CIM v1.0',
      ontologyTurtle: ontV10,
      mappingTurtle: mapV10,
      shaclTurtle: '',
      ontologySha256: sha256Hex(ontV10),
      mappingSha256: sha256Hex(mapV10),
      ontopVersion: '5.2.1',
      validatedAt: '2026-12-02T00:00:00Z',
      queries: {
        q_buses: qBuses,
      },
    },
    {
      version: 'v1.1',
      label: 'Evolved Grid + V2G v1.1',
      ontologyTurtle: ontV11,
      mappingTurtle: mapV11,
      shaclTurtle: '',
      ontologySha256: sha256Hex(ontV11),
      mappingSha256: sha256Hex(mapV11),
      ontopVersion: '5.2.1',
      validatedAt: '2026-12-02T00:10:00Z',
      queries: {
        q_buses: qBuses,
        q_v2g_hubs: qV2g,
      },
    },
  ];
}

describe('createSemanticCatalog', () => {
  it('executes preset queries against live PGlite, enforces version boundaries, and hot-switches atomically', async () => {
    const pg = createPgRuntime({
      ddlSql: `
        CREATE SCHEMA scada;
        CREATE SCHEMA v2g;
        CREATE TABLE scada.buses (
          bus_id TEXT PRIMARY KEY,
          bus_name TEXT NOT NULL,
          vm_pu DOUBLE PRECISION NOT NULL
        );
        CREATE TABLE v2g.ev_charging_hubs (
          hub_id TEXT PRIMARY KEY,
          bus_id TEXT NOT NULL REFERENCES scada.buses(bus_id),
          soc_percent NUMERIC(5,2) NOT NULL
        );
      `,
      seedSql: `
        INSERT INTO scada.buses VALUES
          ('BUS-1', 'Central Hospital', 0.99),
          ('BUS-2', 'AI Data Center', 0.97);
        INSERT INTO v2g.ev_charging_hubs VALUES
          ('V2G-01', 'BUS-1', 78.50);
      `,
    });
    runtimes.push(pg);
    await pg.init();

    const catalog = createSemanticCatalog(buildSampleBundles(), 'v1.0');
    expect(catalog.getActiveVersion()).toBe('v1.0');
    expect(catalog.listVersions()).toHaveLength(2);
    expect(catalog.listQueries().map((q) => q.id)).toEqual(['q_buses']);
    expect(catalog.listQueries('v1.1').map((q) => q.id)).toEqual([
      'q_buses',
      'q_v2g_hubs',
    ]);

    // Execute v1.0 query against live PGlite.
    const resV10 = await catalog.executePresetQuery(pg, 'q_buses');
    expect(resV10.executionMode).toBe('browser-pglite-precompiled-ontop');
    expect(resV10.semanticVersion).toBe('v1.0');
    expect(resV10.ontopVersion).toBe('5.2.1');
    expect(resV10.rowCount).toBe(2);
    expect(resV10.columns).toEqual(['bus_id', 'bus_name', 'vm_pu']);
    expect(resV10.rows[0]).toEqual({
      bus_id: 'BUS-1',
      bus_name: 'Central Hospital',
      vm_pu: 0.99,
    });

    // Querying v1.1-only query while on v1.0 must throw QUERY_NOT_IN_VERSION.
    let caughtError: unknown;
    try {
      await catalog.executePresetQuery(pg, 'q_v2g_hubs');
    } catch (error) {
      caughtError = error;
    }
    expect(caughtError).toBeInstanceOf(SemanticCatalogError);
    expect((caughtError as SemanticCatalogError).code).toBe(
      'QUERY_NOT_IN_VERSION',
    );
    expect((caughtError as SemanticCatalogError).activeVersion).toBe('v1.0');
    expect((caughtError as SemanticCatalogError).availableInVersions).toEqual([
      'v1.1',
    ]);

    // Unknown version switch fails without mutating active version.
    expect(() => catalog.switchVersion('v9.9')).toThrow(SemanticCatalogError);
    expect(catalog.getActiveVersion()).toBe('v1.0');

    // Atomic hot-switch to v1.1 enables q_v2g_hubs immediately.
    const activeV11 = catalog.switchVersion('v1.1');
    expect(activeV11.version).toBe('v1.1');
    expect(catalog.getActiveVersion()).toBe('v1.1');

    const resV11 = await catalog.executePresetQuery<{
      hub_id: string;
      bus_name: string;
      soc_percent: number;
    }>(pg, 'q_v2g_hubs');
    expect(resV11.semanticVersion).toBe('v1.1');
    expect(resV11.sqlEquivalenceNote).toBe(
      'Identical to Ontop 5.2.1 PostgreSQL rewriting',
    );
    expect(resV11.rows).toEqual([
      {
        hub_id: 'V2G-01',
        bus_name: 'Central Hospital',
        soc_percent: 78.5,
      },
    ]);
  });

  it('supports parameterized preset queries and distinct ontopSql vs executedSql display', async () => {
    const pg = createPgRuntime({
      initSql: `
        CREATE SCHEMA water;
        CREATE TABLE water.pipes (
          pipe_id TEXT PRIMARY KEY,
          dma TEXT NOT NULL,
          dist_m DOUBLE PRECISION NOT NULL
        );
        INSERT INTO water.pipes VALUES
          ('P-1', 'DMA-NORTH', 120.5),
          ('P-2', 'DMA-SOUTH', 480.0);
      `,
    });
    runtimes.push(pg);
    await pg.init();

    const bundle: SemanticVersionBundle = {
      version: 'v1.0',
      label: 'Water GeoSPARQL v1.0',
      ontologyTurtle: '',
      mappingTurtle: '',
      shaclTurtle: '',
      ontologySha256: sha256Hex('water-ont'),
      mappingSha256: sha256Hex('water-map'),
      ontopVersion: '5.2.1',
      validatedAt: '2026-12-02T00:00:00Z',
      queries: {
        q_pipes_by_dma: {
          id: 'q_pipes_by_dma',
          title: 'Pipes by DMA',
          description: 'Parameterized DMA pipe lookup',
          minVersion: 'v1.0',
          sparql: 'SELECT ?pipeId ?distM WHERE { ?p water:dma ?dma ; water:distM ?distM . }',
          ontopSql: 'SELECT pipe_id, ST_Distance(geom, ref_geom) AS dist_m FROM water.pipes WHERE dma = $1',
          executedSql: 'SELECT pipe_id, dist_m FROM water.pipes WHERE dma = $1 ORDER BY pipe_id',
          sqlEquivalenceNote: 'Displayed alongside original Ontop GeoSPARQL SQL for browser PGlite execution',
          columns: ['pipe_id', 'dist_m'],
        },
      },
    };

    const catalog = createSemanticCatalog({ 'v1.0': bundle }, 'v1.0');
    const result = await catalog.executePresetQuery(pg, 'q_pipes_by_dma', [
      'DMA-NORTH',
    ]);

    expect(result.rows).toEqual([{ pipe_id: 'P-1', dist_m: 120.5 }]);
    expect(result.ontopSql).toContain('ST_Distance');
    expect(result.executedSql).toBe(
      'SELECT pipe_id, dist_m FROM water.pipes WHERE dma = $1 ORDER BY pipe_id',
    );
    expect(result.sqlEquivalenceNote).toContain('GeoSPARQL');
  });

  it('rejects empty catalog or invalid initial version', () => {
    expect(() => createSemanticCatalog([], 'v1.0')).toThrow(
      SemanticCatalogError,
    );
    expect(() => createSemanticCatalog(buildSampleBundles(), 'v2.0')).toThrow(
      SemanticCatalogError,
    );
  });
});
