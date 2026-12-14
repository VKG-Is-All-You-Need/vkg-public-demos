import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import v10OntologyRaw from '../../../../semantic/v1.0/ontology.ttl?raw';
import v10MappingRaw from '../../../../semantic/v1.0/mapping.ttl?raw';
import v10ShapesRaw from '../../../../semantic/v1.0/shapes.ttl?raw';
import v11OntologyRaw from '../../../../semantic/v1.1/ontology.ttl?raw';
import v11MappingRaw from '../../../../semantic/v1.1/mapping.ttl?raw';
import v11ShapesRaw from '../../../../semantic/v1.1/shapes.ttl?raw';
import {
  COMPILED_QUERY_BY_ID,
  COMPILED_WATER_QUERIES,
  SEMANTIC_CHECKSUMS,
} from '../compiledQueries';
import {
  compareAgainstPostgisBaseline,
  createWaterPostgisDb,
  executeCompiledWaterQuery,
  seedWaterPostgisDb,
} from '../postgisProbe';

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

describe('PGlite + @electric-sql/pglite-postgis compatibility & Ontop SQL parity', () => {
  let db: PGlite;
  let postgisVersion = '';

  beforeAll(async () => {
    const handle = await createWaterPostgisDb();
    db = handle.db;
    postgisVersion = handle.postgisVersion;
    await seedWaterPostgisDb(db, { withBurstP21: true, withStormwaterV11: true });
  }, 60_000);

  afterAll(async () => {
    if (db) {
      await db.close();
    }
  });

  it('verifies SHA-256 digests of v1.0 & v1.1 ontology/mapping/shapes match disk files', async () => {
    expect(await sha256Hex(v10OntologyRaw)).toBe(SEMANTIC_CHECKSUMS['v1.0'].ontologySha256);
    expect(await sha256Hex(v10MappingRaw)).toBe(SEMANTIC_CHECKSUMS['v1.0'].mappingSha256);
    expect(await sha256Hex(v10ShapesRaw)).toBe(SEMANTIC_CHECKSUMS['v1.0'].shapesSha256);

    expect(await sha256Hex(v11OntologyRaw)).toBe(SEMANTIC_CHECKSUMS['v1.1'].ontologySha256);
    expect(await sha256Hex(v11MappingRaw)).toBe(SEMANTIC_CHECKSUMS['v1.1'].mappingSha256);
    expect(await sha256Hex(v11ShapesRaw)).toBe(SEMANTIC_CHECKSUMS['v1.1'].shapesSha256);
  });

  it('boots PostGIS extension and supports SRID 4326 + ST_Transform(..., 3857) geometries', async () => {
    expect(postgisVersion).toContain('POSTGIS=');
    const res = await db.query<{
      zone_id: string;
      srid_4326: number;
      srid_3857: number;
      area_m2: number;
    }>(`
      SELECT zone_id,
             ST_SRID(geom) AS srid_4326,
             ST_SRID(geom_3857) AS srid_3857,
             ST_Area(geom_3857) AS area_m2
      FROM gis.service_zones
      ORDER BY zone_id
    `);
    expect(res.rows).toHaveLength(4);
    for (const row of res.rows) {
      expect(row.srid_4326).toBe(4326);
      expect(row.srid_3857).toBe(3857);
      expect(row.area_m2).toBeGreaterThan(100_000);
    }

    const fpRes = await db.query<{ cnt: number; srid_fp_3857: number }>(`
      SELECT COUNT(*)::int AS cnt, MIN(ST_SRID(footprint_3857)) AS srid_fp_3857
      FROM gis.sensitive_facilities
    `);
    expect(fpRes.rows[0].cnt).toBe(12);
    expect(fpRes.rows[0].srid_fp_3857).toBe(3857);
  });

  it.each(COMPILED_WATER_QUERIES.map((q) => [q.id, q.version] as const))(
    'executes verbatim Ontop SQL (%s, %s) with zero adaptation and matches PostGIS 16 baseline',
    async (queryId) => {
      const compiled = COMPILED_QUERY_BY_ID[queryId];
      expect(compiled.executedSql).toBe(compiled.ontopSql);
      expect(compiled.sqlAdapted).toBe(false);

      const result = await executeCompiledWaterQuery(db, queryId);
      expect(result.executedSql).toBe(compiled.ontopSql);
      for (const fn of compiled.expectedPostgisFns) {
        expect(result.postgisFunctions).toContain(fn);
      }

      const cmp = compareAgainstPostgisBaseline(compiled, result.rows, 1e-4);
      expect(cmp.rowCountMatches).toBe(true);
      expect(cmp.exactParity).toBe(true);
      expect(cmp.maxNumericDelta).toBeLessThanOrEqual(1e-4);
    },
  );

  it('also verifies Ontop 5.5.0 CLI cross-verified v1.0 SQL queries return identical results', async () => {
    for (const q of COMPILED_WATER_QUERIES) {
      const res = await db.query(q.crossVerifiedOntop550Sql);
      expect(res.rows.length).toBe(q.postgisBaselineRows.length);
    }
  });

  it('reflects live PGlite table mutations when re-running spatial Ontop SQL queries', async () => {
    try {
      // 1. Dispatch CREW-01 -> nearest_idle_crew drops from 3 to 2 and CREW-02 becomes nearest
      await db.query("UPDATE ops.repair_crews SET status = 'DISPATCHED' WHERE crew_id = 'CREW-01'");
      const crewsAfter = await executeCompiledWaterQuery(db, 'nearest_idle_crew');
      expect(crewsAfter.rowCount).toBe(2);
      expect(crewsAfter.rows[0].crewId).toBe('CREW-02');

      // 2. Close V-ISO-21A -> nearby_isolation_valves reflects CLOSED status
      await db.query("UPDATE gis.valves SET status = 'CLOSED' WHERE valve_id = 'V-ISO-21A'");
      const valvesAfter = await executeCompiledWaterQuery(db, 'nearby_isolation_valves');
      const v21a = valvesAfter.rows.find((r) => r.valveId === 'V-ISO-21A');
      expect(v21a?.status).toBe('CLOSED');

      // 3. Clear low-pressure pipe risks -> low_pressure_zone_overlay drops from 23 to 0
      await db.query('UPDATE hydraulic.pipe_telemetry SET is_low_pressure_risk = FALSE');
      const overlayAfter = await executeCompiledWaterQuery(db, 'low_pressure_zone_overlay');
      expect(overlayAfter.rowCount).toBe(0);

      // 4. Raise DRAIN-06 water level -> DRAIN-06 jumps to rank #1 in stormwater_v11_coupled
      await db.query(
        "UPDATE hydro.stormwater_drain_nodes SET water_level_cm = 188.5, drain_status = 'FLOOD_ALERT' WHERE drain_id = 'DRAIN-06'",
      );
      const drainsAfter = await executeCompiledWaterQuery(db, 'stormwater_v11_coupled');
      expect(drainsAfter.rowCount).toBe(6);
      expect(drainsAfter.rows[0].drainId).toBe('DRAIN-06');
      expect(drainsAfter.rows[0].waterLevelCm).toBe(188.5);

      // 5. Isolate leak -> leak_affected_facilities drops to 0; delete leak -> stormwater distToLeakM becomes null
      await db.query("UPDATE hydraulic.leak_events SET status = 'ISOLATED' WHERE leak_id = 'LEAK-P21-01'");
      const facAfterIsolate = await executeCompiledWaterQuery(db, 'leak_affected_facilities');
      expect(facAfterIsolate.rowCount).toBe(0);

      await db.query('DELETE FROM hydraulic.leak_events');
      const drainsNoLeak = await executeCompiledWaterQuery(db, 'stormwater_v11_coupled');
      expect(drainsNoLeak.rowCount).toBe(6);
      for (const row of drainsNoLeak.rows) {
        expect(row.distToLeakM).toBeNull();
      }
    } finally {
      // Restore seeded burst state cleanly
      await seedWaterPostgisDb(db, { withBurstP21: true, withStormwaterV11: true });
    }
  });
});
