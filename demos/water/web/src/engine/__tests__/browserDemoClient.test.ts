import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserDemoClient, BROWSER_QUERY_MODE_LABEL } from '../browserDemoClient';
import { COMPILED_QUERY_BY_ID } from '../compiledQueries';
import type { RuntimeInitProgress } from '../../types';

describe('BrowserDemoClient full zero-backend VKG closed loop', () => {
  let client: BrowserDemoClient;
  const seenStages: string[] = [];

  beforeAll(async () => {
    client = new BrowserDemoClient({ initialBurst: true });
    const unsub = client.onInitProgress((p: RuntimeInitProgress) => {
      if (seenStages[seenStages.length - 1] !== p.stage) {
        seenStages.push(p.stage);
      }
    });
    await client.ensureInitialized();
    unsub();
  }, 60_000);

  afterAll(async () => {
    await client.close();
  });

  it('emits cold-start progress stages and boots PostGIS WASM + EPANET WASM in v1.0 burst state', async () => {
    expect(seenStages).toContain('pglite:creating');
    expect(seenStages).toContain('ready');
    expect(client.getInitProgress().ready).toBe(true);

    const health = await client.health();
    expect(health.ok).toBe(true);
    expect(health.active_version).toBe('v1.0');
    expect(health.db.postgis).toContain('POSTGIS=');

    const snap = await client.snapshot();
    expect(snap.semantic_version).toBe('v1.0');
    expect(snap.query_mode_label).toBe(BROWSER_QUERY_MODE_LABEL);
    expect(snap.nodes).toHaveLength(11);
    expect(snap.pipes).toHaveLength(12);
    expect(snap.valves).toHaveLength(10);
    expect(snap.facilities).toHaveLength(12);
    expect(snap.crews).toHaveLength(4);
    expect(snap.drains).toHaveLength(0);
    expect(snap.kpis.active_leak_count).toBe(1);
    expect(snap.kpis.total_leak_flow_lps).toBeCloseTo(217.22, 1);
    expect(snap.kpis.prov_chain_valid).toBe(true);
    expect(snap.kpis.prov_chain_length).toBe(2); // seed_baseline + initial inject_burst
  });

  it('executes all 4 v1.0 Ontop GeoSPARQL queries verbatim against PostGIS WASM and gates v1.1 + custom SPARQL', async () => {
    const presetList = await client.presets();
    expect(presetList.semantic_version).toBe('v1.0');
    expect(presetList.query_mode).toBe(BROWSER_QUERY_MODE_LABEL);
    expect(presetList.presets).toHaveLength(5);
    expect(presetList.presets.find((p) => p.query_id === 'stormwater_v11_coupled')?.available).toBe(
      false,
    );

    const q1 = await client.executeQuery('leak_affected_facilities');
    expect(q1.rewritten_sql).toBe(COMPILED_QUERY_BY_ID['leak_affected_facilities'].ontopSql);
    expect(q1.postgis_functions).toContain('ST_DISTANCESPHERE');
    expect(q1.row_count).toBe(10);
    expect(q1.rows[0].facilityId).toBe('FAC-HYD-01');

    const q2 = await client.executeQuery('nearby_isolation_valves');
    expect(q2.row_count).toBe(10);
    expect(q2.postgis_functions).toContain('ST_DISTANCESPHERE');

    const q3 = await client.executeQuery('nearest_idle_crew');
    expect(q3.row_count).toBe(3);
    expect(q3.rows[0].crewId).toBe('CREW-01');

    const q4 = await client.executeQuery('low_pressure_zone_overlay');
    expect(q4.row_count).toBe(23);
    expect(q4.postgis_functions).toEqual(['ST_INTERSECTS', 'ST_WITHIN']);

    // v1.1 query is blocked while on v1.0
    await expect(client.executeQuery('stormwater_v11_coupled')).rejects.toThrow(
      /not supported in active semantic version "v1\.0"/,
    );

    // Free custom SPARQL clearly reports HTTP-only boundary
    await expect(
      client.executeQuery(null, 'SELECT ?s WHERE { ?s a <https://vkg.city/water#Hospital> }'),
    ).rejects.toThrow(/仅限 HTTP 后端模式/);
  });

  it('enforces real W3C SHACL guardrails (7 violations on reckless close, pump >1.35x, busy crew) with true tx.rollback()', async () => {
    const beforeSnap = await client.snapshot();
    const beforeAudit = await client.auditOperations();
    const beforeV111 = beforeSnap.valves.find((v) => v.valve_id === 'V-TRUNK-111')!;
    const beforeV112 = beforeSnap.valves.find((v) => v.valve_id === 'V-TRUNK-112')!;

    // 1. Reckless upstream trunk closure -> 7 real SHACL violations & tx.rollback()
    const reckless = await client.closeValves(['V-TRUNK-111', 'V-TRUNK-112'], 'CLOSED');
    expect(reckless.accepted).toBe(false);
    expect(reckless.rolled_back_tx).toBe(true);
    expect(reckless.op_id).toBeNull();
    expect(reckless.shacl_report.conforms).toBe(false);
    expect(reckless.shacl_report.violations).toHaveLength(7);
    expect(reckless.shacl_report.shapes_file).toBe('semantic/v1.0/shapes.ttl');

    const hosp = reckless.critical_facilities.find((f) => f.facility_id === 'FAC-HOSP-01');
    expect(hosp?.compliant).toBe(false);
    expect(hosp?.simulated_pressure_m).toBeCloseTo(0.659, 2);

    // Verify 0 DB mutations (statuses, row_versions, and audit chain untouched!)
    const afterRecklessSnap = await client.snapshot();
    const afterV111 = afterRecklessSnap.valves.find((v) => v.valve_id === 'V-TRUNK-111')!;
    const afterV112 = afterRecklessSnap.valves.find((v) => v.valve_id === 'V-TRUNK-112')!;
    expect(afterV111.status).toBe('OPEN');
    expect(afterV112.status).toBe('OPEN');
    expect(afterV111.row_version).toBe(beforeV111.row_version);
    expect(afterV112.row_version).toBe(beforeV112.row_version);
    const afterRecklessAudit = await client.auditOperations();
    expect(afterRecklessAudit.chain.length).toBe(beforeAudit.chain.length);

    // 2. Pump over-speed (1.45x > 1.35x) -> 1 SHACL violation & rollback
    const overPump = await client.adjustPump('PUMP-9', 1.45);
    expect(overPump.accepted).toBe(false);
    expect(overPump.rolled_back_tx).toBe(true);
    expect(overPump.shacl_report.violations).toHaveLength(1);
    expect(overPump.shacl_report.violations[0].source_shape).toBe('PumpMaxSpeedProp');
    expect((await client.snapshot()).pumps[0].speed_multiplier).toBe(1.0);

    // 3. Non-IDLE crew dispatch (CREW-04 is ON_SITE) -> 1 SHACL violation & rollback
    const busyCrew = await client.dispatchCrew('CREW-04', '尝试派发忙碌车队');
    expect(busyCrew.accepted).toBe(false);
    expect(busyCrew.rolled_back_tx).toBe(true);
    expect(busyCrew.shacl_report.violations).toHaveLength(1);
    expect(busyCrew.shacl_report.violations[0].source_shape).toBe('RepairCrewIdleProp');
  });

  it('commits safe emergency bundle in one transaction with SHA-256 PROV-O audit, then executes version-checked rollback', async () => {
    const beforeAudit = await client.auditOperations();

    // Safe bundle: close V-ISO-21A/B + PUMP-9 1.15x + dispatch CREW-01
    const safe = await client.emergencyBundle({
      valve_ids: ['V-ISO-21A', 'V-ISO-21B'],
      valve_target_status: 'CLOSED',
      pump_id: 'PUMP-9',
      pump_speed_multiplier: 1.15,
      crew_id: 'CREW-01',
      work_order_summary: '精准隔离 P-21 爆管段 + 1.15x 增压 + 派 CREW-01',
    });

    expect(safe.accepted).toBe(true);
    expect(safe.rolled_back_tx).toBe(false);
    expect(safe.op_id).toBeTruthy();
    expect(safe.shacl_report.conforms).toBe(true);
    expect(safe.shacl_report.violations).toHaveLength(0);
    expect(safe.simulated_leak_flow_lps).toBe(0);

    const hospPreview = safe.critical_facilities.find((f) => f.facility_id === 'FAC-HOSP-01');
    expect(hospPreview?.compliant).toBe(true);
    expect(hospPreview?.simulated_pressure_m).toBeCloseTo(89.433, 2);

    const snapAfter = await client.snapshot();
    expect(snapAfter.kpis.total_leak_flow_lps).toBe(0);
    expect(snapAfter.kpis.active_leak_count).toBe(0);
    expect(snapAfter.kpis.closed_valves_count).toBe(2);
    expect(snapAfter.kpis.dispatched_crews_count).toBe(1);
    expect(snapAfter.kpis.pump_speed_multiplier).toBeCloseTo(1.15, 2);
    expect(snapAfter.facilities.find((f) => f.facility_id === 'FAC-HOSP-01')?.pressure_m).toBeCloseTo(
      89.433,
      2,
    );
    expect(snapAfter.kpis.prov_chain_valid).toBe(true);
    expect(snapAfter.kpis.prov_chain_length).toBe(beforeAudit.chain.length + 1);

    // Live PostGIS query reflects isolated leak (0 affected active leak rows)
    const q1After = await client.executeQuery('leak_affected_facilities');
    expect(q1After.row_count).toBe(0);

    // One-click rollback
    const rb = await client.rollbackOp(safe.op_id!);
    expect(rb.rolled_back_of).toBe(safe.op_id);
    expect(rb.rollback_op_id).toBeTruthy();

    const snapRestored = await client.snapshot();
    expect(snapRestored.kpis.total_leak_flow_lps).toBeCloseTo(217.22, 1);
    expect(snapRestored.kpis.active_leak_count).toBe(1);
    expect(snapRestored.kpis.closed_valves_count).toBe(0);
    expect(snapRestored.kpis.dispatched_crews_count).toBe(0);
    expect(snapRestored.kpis.pump_speed_multiplier).toBe(1.0);
    expect(
      snapRestored.facilities.find((f) => f.facility_id === 'FAC-HOSP-01')?.pressure_m,
    ).toBeCloseTo(44.54, 2);

    const auditAfterRb = await client.auditOperations();
    expect(auditAfterRb.chain.valid).toBe(true);
    expect(auditAfterRb.chain.length).toBe(beforeAudit.chain.length + 2);
    const origOp = auditAfterRb.operations.find((op) => op.op_id === safe.op_id);
    expect(origOp?.is_rolled_back).toBe(true);
    expect(origOp?.reversible).toBe(false);
  });

  it('executes millisecond dynamic ontology evolution v1.0 -> v1.1 -> v1.0 with real introspection & SHACL self-test', async () => {
    const tStart = performance.now();

    // Step 1: Provision hydro.stormwater_drain_nodes
    const prov = await client.evolutionProvision();
    expect(prov.rows_seeded).toBe(6);

    // Step 2: Real information_schema discovery via pg.introspectSchema('hydro')
    const disc = await client.evolutionDiscover();
    expect(disc.discovered_columns).toHaveLength(12);
    const geomCol = disc.discovered_columns.find((c) => c.column_name === 'geom');
    expect(geomCol?.postgis_srid).toBe(4326);
    expect(disc.diff_summary.diffs['ontology.ttl']).toContain('+s4watr:StormwaterDrain');
    expect(disc.diff_summary.diffs['mapping.ttl']).toContain('+<#StormwaterDrainMap>');
    expect(disc.diff_summary.diffs['shapes.ttl']).toContain('+water:StormwaterDrainFloodGuardShape');

    // Step 3: Validate & approve (checksum + live SQL probe + runShaclSelfTest)
    const val = await client.evolutionValidateApprove();
    expect(val.passed).toBe(true);
    expect(val.ontop_validate.passed).toBe(true);
    expect(val.pyshacl_samples.passed).toBe(true);
    expect(val.pyshacl_samples.normal_sample_conforms).toBe(true);
    expect(val.pyshacl_samples.flood_sample_rejected).toBe(true);

    // Step 4: Atomic hot-switch to v1.1
    const applied = await client.evolutionApply('v1.1');
    const totalEvoMs = performance.now() - tStart;
    expect(applied.active_version).toBe('v1.1');
    expect(totalEvoMs).toBeLessThan(5000);

    const snapV11 = await client.snapshot();
    expect(snapV11.semantic_version).toBe('v1.1');
    expect(snapV11.drains).toHaveLength(6);
    expect(snapV11.kpis.stormwater_drain_count).toBe(6);

    // Live v1.1 PostGIS spatial query hits newly created hydro.stormwater_drain_nodes!
    const q5 = await client.executeQuery('stormwater_v11_coupled');
    expect(q5.semantic_version).toBe('v1.1');
    expect(q5.rewritten_sql).toBe(COMPILED_QUERY_BY_ID['stormwater_v11_coupled'].ontopSql);
    expect(q5.postgis_functions).toEqual(['ST_DISTANCESPHERE', 'ST_WITHIN']);
    expect(q5.row_count).toBe(6);
    expect(q5.rows[0].drainId).toBe('DRAIN-01');
    expect(q5.rows[0].waterLevelCm).toBe(136.5);

    // Rollback to v1.0 and verify v1.1 query is gated again
    const rb10 = await client.evolutionRollback('v1.0');
    expect(rb10.active_version).toBe('v1.0');
    expect((await client.snapshot()).drains).toHaveLength(0);
    await expect(client.executeQuery('stormwater_v11_coupled')).rejects.toThrow(
      /not supported in active semantic version "v1\.0"/,
    );

    // Re-apply v1.1 so the next test validates resetting FROM v1.1 -> v1.0
    await client.evolutionApply('v1.1');
    expect((await client.snapshot()).semantic_version).toBe('v1.1');
  });

  it('performs idempotent audit-preserving demoReset(v1.0) keeping monotonic SHA-256 PROV-O chain valid', async () => {
    const beforeAudit = await client.auditOperations();
    const lenBefore = beforeAudit.chain.length;
    expect(beforeAudit.chain.valid).toBe(true);

    // First reset: v1.1 -> v1.0 baseline, preserving & appending PROV-O chain
    const reset1 = await client.demoReset('v1.0');
    expect(reset1.ok).toBe(true);
    expect(reset1.previous_version).toBe('v1.1');
    expect(reset1.active_version).toBe('v1.0');
    expect(reset1.switched_version).toBe(true);
    expect(reset1.ontop_probe.ready).toBe(true);
    expect(reset1.audit_chain.valid).toBe(true);
    expect(reset1.audit_chain.length).toBe(lenBefore + 1);
    expect(reset1.snapshot.semantic_version).toBe('v1.0');
    expect(reset1.snapshot.drains).toHaveLength(0);
    expect(reset1.snapshot.kpis.active_leak_count).toBe(0);
    expect(reset1.snapshot.kpis.total_leak_flow_lps).toBe(0);
    expect(reset1.snapshot.kpis.closed_valves_count).toBe(0);

    // Confirm hydro schema was dropped cleanly so evolution can be re-run from Step 1
    const evoStatus = await client.evolutionStatus();
    expect(evoStatus.stormwater_table_exists).toBe(false);
    expect(evoStatus.semantic_state.active_version).toBe('v1.0');
    expect(evoStatus.semantic_state.approved_version).toBeNull();

    // Second consecutive reset: idempotent, chain grows monotonically and remains valid
    const reset2 = await client.demoReset('v1.0');
    expect(reset2.ok).toBe(true);
    expect(reset2.switched_version).toBe(false);
    expect(reset2.audit_chain.valid).toBe(true);
    expect(reset2.audit_chain.length).toBe(lenBefore + 2);

    const finalAudit = await client.auditOperations();
    expect(finalAudit.chain.valid).toBe(true);
    expect(finalAudit.chain.broken_at).toBeNull();
    expect(finalAudit.chain.length).toBe(lenBefore + 2);
  });

  it('supports LIFO chained rollback across overlapping hydraulic ops and enforces burst/reset barriers', async () => {
    const isolated = new BrowserDemoClient({ initialBurst: true });
    await isolated.ensureInitialized();
    try {
      const p1 = await isolated.adjustPump('PUMP-9', 1.15);
      const p2 = await isolated.emergencyBundle({
        valve_ids: ['V-ISO-21A', 'V-ISO-21B'],
        valve_target_status: 'CLOSED',
        pump_id: 'PUMP-9',
        pump_speed_multiplier: 1.25,
        crew_id: 'CREW-01',
        work_order_summary: 'LIFO overlapping bundle',
      });
      expect(p1.accepted && p2.accepted).toBe(true);

      const getOp = (ops: Awaited<ReturnType<typeof isolated.auditOperations>>['operations'], id: string) =>
        ops.find((o) => o.op_id === id);

      const audit0 = await isolated.auditOperations();
      expect(getOp(audit0.operations, p1.op_id!)?.reversible).toBe(false);
      expect(getOp(audit0.operations, p1.op_id!)?.rollback_state).toBe('blocked_by_newer');
      expect(getOp(audit0.operations, p2.op_id!)?.reversible).toBe(true);
      expect(getOp(audit0.operations, p2.op_id!)?.rollback_state).toBe('ready');

      await expect(isolated.rollbackOp(p1.op_id!)).rejects.toThrow(/Row version conflict/);

      // Roll back newer p2 -> unlocks older p1 on PUMP-9
      await isolated.rollbackOp(p2.op_id!);
      const audit1 = await isolated.auditOperations();
      expect(getOp(audit1.operations, p1.op_id!)?.reversible).toBe(true);
      expect(getOp(audit1.operations, p1.op_id!)?.rollback_state).toBe('ready');

      await isolated.rollbackOp(p1.op_id!);
      const snap = await isolated.snapshot();
      expect(snap.kpis.pump_speed_multiplier).toBeCloseTo(1.0, 2);

      // injectBurst and demoReset both mark prior active ops superseded
      const p3 = await isolated.adjustPump('PUMP-9', 1.18);
      await isolated.injectBurst('P-21', 0.04);
      const auditAfterBurst = await isolated.auditOperations();
      expect(getOp(auditAfterBurst.operations, p3.op_id!)?.reversible).toBe(false);
      expect(getOp(auditAfterBurst.operations, p3.op_id!)?.rollback_state).toBe('superseded');

      const p4 = await isolated.adjustPump('PUMP-9', 1.12);
      await isolated.demoReset('v1.0');
      const auditAfterReset = await isolated.auditOperations();
      expect(getOp(auditAfterReset.operations, p4.op_id!)?.reversible).toBe(false);
      expect(getOp(auditAfterReset.operations, p4.op_id!)?.rollback_state).toBe('superseded');
    } finally {
      await isolated.close();
    }
  }, 30_000);
});
