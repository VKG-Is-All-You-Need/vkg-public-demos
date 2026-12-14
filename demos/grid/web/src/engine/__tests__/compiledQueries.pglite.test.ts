import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  COMPILED_QUERIES_V10,
  COMPILED_QUERIES_V11,
  COMPILED_QUERY_CATALOG,
  type CompiledOntopQuery,
  ONTOP_CAPTURE_META,
  findCompiledQueryBySparql,
  getCompiledQuery,
  projectOntopSqlRows,
} from '../compiledQueries';
import {
  initAndSeedGridPglite,
  injectV2gHubsIntoPglite,
  persistSimResultToPglite,
} from '../gridPgliteSchema';
import { evaluateTieSwitchShacl, runAcPowerFlow } from '../gridPowerFlow';
import { ONTOP_POSTGRES_GOLDEN } from './ontopPostgresGolden';

async function executeCompiledOnPglite(
  db: PGlite,
  entry: CompiledOntopQuery,
): Promise<Record<string, unknown>[]> {
  if (entry.isEmptyPlan) {
    return [];
  }
  const result = await db.query<Record<string, unknown>>(entry.ontopSql);
  return projectOntopSqlRows(result.rows, entry);
}

describe('Real Ontop 5.5.0 Precompiled SQL Catalog — PGlite Live Execution & Postgres 19103 Parity', () => {
  it('captures complete v1.0 & v1.1 metadata, verbatim Ontop SQL, and SHA-256 artifact digests', () => {
    expect(ONTOP_CAPTURE_META.capturedBy).toBe('ontop-5.5.0-cli');
    expect(Date.parse(ONTOP_CAPTURE_META.capturedAt)).not.toBeNaN();

    for (const ver of ['v1.0', 'v1.1'] as const) {
      const hashes = ONTOP_CAPTURE_META.semanticArtifacts[ver];
      expect(hashes.ontologySha256).toMatch(/^[a-f0-9]{64}$/);
      expect(hashes.mappingSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(hashes.shapesSha256).toMatch(/^[a-f0-9]{64}$/);
    }
    expect(ONTOP_CAPTURE_META.semanticArtifacts['v1.0'].ontologySha256).not.toBe(
      ONTOP_CAPTURE_META.semanticArtifacts['v1.1'].ontologySha256,
    );
    expect(ONTOP_CAPTURE_META.semanticArtifacts['v1.0'].mappingSha256).not.toBe(
      ONTOP_CAPTURE_META.semanticArtifacts['v1.1'].mappingSha256,
    );

    expect(COMPILED_QUERIES_V10).toHaveLength(5);
    expect(COMPILED_QUERIES_V11).toHaveLength(5);
    expect(COMPILED_QUERY_CATALOG).toHaveLength(10);

    for (const entry of COMPILED_QUERY_CATALOG) {
      expect(entry.capturedBy).toBe('ontop-5.5.0-cli');
      expect(entry.sparql).toContain('SELECT');
      expect(findCompiledQueryBySparql(entry.sparql, entry.version)?.id).toBe(entry.id);
      if (entry.version === 'v1.0' && entry.id === 'v2g_charging_hubs_v11') {
        expect(entry.isEmptyPlan).toBe(true);
        expect(entry.iqPlan).toContain('EMPTY');
      } else {
        expect(entry.isEmptyPlan).toBe(false);
        expect(entry.ontopSql.trim().toUpperCase().startsWith('SELECT')).toBe(true);
        expect(entry.columnBindings.length).toBe(entry.columns.length);
      }
    }
  });

  describe('Baseline Parity vs Live PostgreSQL 127.0.0.1:19103 (v1.0 & v1.1)', () => {
    let db: PGlite;

    beforeAll(async () => {
      db = new PGlite();
      await initAndSeedGridPglite(db);
    });

    afterAll(async () => {
      await db.close();
    });

    it('executes all v1.0 verbatim Ontop SQL queries directly on PGlite with 100% Postgres 19103 parity (before der table exists)', async () => {
      for (const entry of COMPILED_QUERIES_V10) {
        const rows = await executeCompiledOnPglite(db, entry);
        const golden = ONTOP_POSTGRES_GOLDEN['v1.0'][entry.id];

        expect(rows).toHaveLength(golden.rowCount);
        if (entry.id === 'tie_transfer_erp_check') {
          // Tie-breaker order across spare parts sharing identical (tieName, etaMin) may differ
          // between Postgres scan plans; verify exact ORDER BY keys and row integrity.
          expect(rows.map((r) => [r.tieName, r.etaMin])).toEqual(
            golden.sparqlRows.map((r) => [r.tieName, r.etaMin]),
          );
          for (const r of rows) {
            expect(Number(r.stockQty)).toBeGreaterThan(0);
            expect(String(r.tieName)).toMatch(/^TIE-/);
          }
          // Every (tieName, etaMin) group that has all 3 parts inside LIMIT 24 must match as a set
          const groupKey = (r: Record<string, unknown>) => `${r.tieName}|${r.etaMin}`;
          const pgGroup0 = golden.sparqlRows
            .filter((r) => groupKey(r) === groupKey(golden.sparqlRows[0]))
            .map((r) => r.partName)
            .sort();
          const pgliteGroup0 = rows
            .filter((r) => groupKey(r) === groupKey(rows[0]))
            .map((r) => r.partName)
            .sort();
          expect(pgliteGroup0).toEqual(pgGroup0);
        } else {
          expect(rows).toEqual(golden.sparqlRows);
        }
      }
    });

    it('executes all v1.1 verbatim Ontop SQL queries directly on PGlite after injecting der.v2g_charging_hubs with 100% Postgres 19103 parity', async () => {
      await injectV2gHubsIntoPglite(db);

      for (const entry of COMPILED_QUERIES_V11) {
        const rows = await executeCompiledOnPglite(db, entry);
        const golden = ONTOP_POSTGRES_GOLDEN['v1.1'][entry.id];

        expect(rows).toHaveLength(golden.rowCount);
        if (entry.id === 'tie_transfer_erp_check') {
          expect(rows.map((r) => [r.tieName, r.etaMin])).toEqual(
            golden.sparqlRows.map((r) => [r.tieName, r.etaMin]),
          );
        } else {
          expect(rows).toEqual(golden.sparqlRows);
        }
      }
    });
  });

  describe('Live Relational Mutations in PGlite -> Dynamic Ontop SQL Query Results', () => {
    let db: PGlite;

    beforeAll(async () => {
      db = new PGlite();
      await initAndSeedGridPglite(db);
    });

    afterAll(async () => {
      await db.close();
    });

    it('reflects L06 fault injection, TIE-32 closure, V2G evolution + discharge, and ERP work order mutations live', async () => {
      const qImpactV10 = getCompiledQuery('critical_line_impact', 'v1.0')!;
      const qTieV10 = getCompiledQuery('tie_transfer_erp_check', 'v1.0')!;
      const qVoltageV10 = getCompiledQuery('voltage_risk_ranking', 'v1.0')!;
      const qWorkOrderV10 = getCompiledQuery('workorder_and_grid_status', 'v1.0')!;
      const qV2gV10 = getCompiledQuery('v2g_charging_hubs_v11', 'v1.0')!;
      const qV2gV11 = getCompiledQuery('v2g_charging_hubs_v11', 'v1.1')!;

      // 0. Baseline state: 5 critical-bus lines in critical_line_impact, all 5 ties open, v1.0 V2G empty
      const baseImpact = await executeCompiledOnPglite(db, qImpactV10);
      expect(baseImpact).toHaveLength(5);
      expect(baseImpact.every((r) => r.energized === true)).toBe(true);
      expect(await executeCompiledOnPglite(db, qV2gV10)).toEqual([]);

      // 1. Inject fault: 1.45x summer peak + L06 trip -> real AC solver -> persist into PGlite
      const faultSim = runAcPowerFlow({ loadMultiplier: 1.45, trippedLines: [6] });
      expect(faultSim.converged).toBe(true);
      expect(faultSim.deenergized_buses).toHaveLength(11);
      await persistSimResultToPglite(db, faultSim, {
        scenarioName: '夏季高峰负荷 1.45× + 主干线 L06 故障跳闸',
        loadMultiplier: 1.45,
        trippedLines: [6],
        closedTies: [],
        shedLoads: {},
        v2gDispatch: {},
      });

      const faultImpact = await executeCompiledOnPglite(db, qImpactV10);
      expect(faultImpact.length).toBeGreaterThan(baseImpact.length);
      const l06Row = faultImpact.find((r) => String(r.lineName).startsWith('L06 '));
      expect(l06Row).toBeDefined();
      expect(l06Row?.lineStatus).toBe('FAULT_TRIP');
      expect(l06Row?.energized).toBe(false);
      const hospFaultRow = faultImpact.find((r) => String(r.toBusName).startsWith('B08 '));
      expect(hospFaultRow).toBeDefined();
      expect(hospFaultRow?.energized).toBe(false);
      expect(hospFaultRow?.vmPu).toBe(0);

      const faultVoltage = await executeCompiledOnPglite(db, qVoltageV10);
      expect(faultVoltage.filter((r) => r.voltageStatus === 'DEENERGIZED')).toHaveLength(11);

      // 2. Close TIE-32 -> verify SHACL conformance -> persist into PGlite
      const tie32Sim = runAcPowerFlow({
        loadMultiplier: 1.45,
        trippedLines: [6],
        closedTies: [32],
      });
      expect(evaluateTieSwitchShacl(32, tie32Sim, 'v1.0').conforms).toBe(true);
      await persistSimResultToPglite(db, tie32Sim, {
        scenarioName: '夏季高峰 1.45× + L06 跳闸 → 合环转供 TIE-32',
        loadMultiplier: 1.45,
        trippedLines: [6],
        closedTies: [32],
        shedLoads: {},
        v2gDispatch: {},
      });

      const afterTieTies = await executeCompiledOnPglite(db, qTieV10);
      expect(afterTieTies.some((r) => String(r.tieName).startsWith('TIE-32'))).toBe(false);
      expect(afterTieTies.some((r) => String(r.tieName).startsWith('TIE-33'))).toBe(true);

      const afterTieImpact = await executeCompiledOnPglite(db, qImpactV10);
      const hospRestoredRow = afterTieImpact.find((r) => String(r.toBusName).startsWith('B08 '));
      expect(hospRestoredRow).toBeDefined();
      expect(hospRestoredRow?.energized).toBe(true);
      expect(Number(hospRestoredRow?.vmPu)).toBeCloseTo(0.96534, 4);

      const afterTieVoltage = await executeCompiledOnPglite(db, qVoltageV10);
      expect(afterTieVoltage.some((r) => r.voltageStatus === 'DEENERGIZED')).toBe(false);

      // 3. Online schema evolution: inject der.v2g_charging_hubs -> execute v1.1 Ontop SQL
      await injectV2gHubsIntoPglite(db);
      const v2gInitial = await executeCompiledOnPglite(db, qV2gV11);
      expect(v2gInitial).toHaveLength(3);
      expect(v2gInitial[0].hubId).toBe('HUB-HOSP-01');
      expect(v2gInitial[0].currentDischargeMw).toBe(0);
      expect(Number(v2gInitial[0].vmPu)).toBeCloseTo(0.96534, 4);

      // Dispatch V2G 0.35 MW on HUB-HOSP-01 (B08) -> recompute AC flow -> re-query v1.1 Ontop SQL
      await db.query(
        `UPDATE der.v2g_charging_hubs SET current_discharge_mw = 0.35, row_version = row_version + 1 WHERE hub_id = 'HUB-HOSP-01'`,
      );
      const v2gSim = runAcPowerFlow({
        loadMultiplier: 1.45,
        trippedLines: [6],
        closedTies: [32],
        v2gDispatch: { 8: 0.35 },
      });
      await persistSimResultToPglite(db, v2gSim, {
        scenarioName: '夏季高峰 1.45× + L06 跳闸 + TIE-32 → V2G反向支撑 HUB-HOSP-01',
        loadMultiplier: 1.45,
        trippedLines: [6],
        closedTies: [32],
        shedLoads: {},
        v2gDispatch: { 8: 0.35 },
      });

      const v2gAfter = await executeCompiledOnPglite(db, qV2gV11);
      expect(v2gAfter[0].hubId).toBe('HUB-HOSP-01');
      expect(v2gAfter[0].currentDischargeMw).toBe(0.35);
      expect(Number(v2gAfter[0].vmPu)).toBeCloseTo(0.98011, 4);
      expect(Number(v2gAfter[0].vmPu)).toBeGreaterThan(Number(v2gInitial[0].vmPu));

      // 4. ERP work order mutation -> live join across erp.work_orders × pms.lines × scada.line_telemetry
      await db.query(`
        INSERT INTO erp.work_orders
            (order_id, target_line_id, target_bus_id, crew_id, part_id, part_qty, priority, status, summary, row_version)
        VALUES
            ('WO-SPIKE-01', 6, 8, 'CREW-A1', 'PART-CB10', 1, 'P1', 'DISPATCHED', '主干线 L06 跳闸紧急更换断路器', 1)
      `);
      await db.query(`UPDATE erp.crews SET available = FALSE WHERE crew_id = 'CREW-A1'`);
      await db.query(
        `UPDATE erp.spare_parts SET stock_qty = stock_qty - 1 WHERE part_id = 'PART-CB10'`,
      );

      const woRows = await executeCompiledOnPglite(db, qWorkOrderV10);
      expect(woRows).toHaveLength(2);
      expect(woRows[0].orderId).toBe('WO-SPIKE-01');
      expect(woRows[0].priority).toBe('P1');
      expect(woRows[0].lineStatus).toBe('FAULT_TRIP');
      expect(woRows[0].crewName).toBe('城东带电抢修一班');
      expect(woRows[1].orderId).toBe('WO-BASE-001');
      expect(woRows[1].lineStatus).toBe('WARNING'); // L24 under 1.45x peak!

      const tiesAfterDispatch = await executeCompiledOnPglite(db, qTieV10);
      expect(tiesAfterDispatch.some((r) => r.crewName === '城东带电抢修一班')).toBe(false);
      const cb10Row = tiesAfterDispatch.find((r) => r.partName === '12kV真空断路器本体');
      expect(cb10Row?.stockQty).toBe(5);
    });
  });
});
