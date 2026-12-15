import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GENESIS_HASH, validateShaclTurtle } from 'vkg-browser-runtime';
import { BrowserDemoClient, createBrowserDemoClient } from '../browserDemoClient';

describe('BrowserDemoClient Full-Loop E2E (PGlite + AC NR + shacl-engine + PROV-O + v1.1 Evolution)', () => {
  let client: BrowserDemoClient;
  const observedStages: string[] = [];

  beforeAll(async () => {
    client = createBrowserDemoClient({
      onProgress: (p) => {
        observedStages.push(p.stage);
      },
    });
    await client.ensureReady();
  }, 20000);

  afterAll(async () => {
    await client.close();
  });

  it('initializes PGlite WASM cleanly, reports healthy v1.0 baseline, and rejects ad-hoc free SPARQL honestly', async () => {
    expect(observedStages).toContain('pglite:creating');
    expect(observedStages).toContain('grid:ready');

    const health = await client.health();
    expect(health.status).toBe('ok');
    expect(health.postgres).toBe(true);
    expect(health.ontop).toBe(true);
    expect(health.semantic_version).toBe('v1.0');
    expect(health.runtime_mode).toBe('browser');

    const snap = await client.gridState();
    expect(snap.semantic_version).toBe('v1.0');
    expect(snap.buses).toHaveLength(33);
    expect(snap.lines).toHaveLength(37);
    expect(snap.kpis.max_loading_percent).toBeCloseTo(56.23, 2);
    expect(snap.buses[8].vm_pu).toBeCloseTo(0.97259, 4);
    expect(snap.kpis.deenergized_buses).toBe(0);

    const { presets } = await client.vkgPresets();
    expect(presets).toHaveLength(5);

    // Preset Q1 executes verbatim Ontop 5.5.0 SQL on live PGlite
    const q1 = await client.vkgQuery(presets[0].sparql);
    expect(q1.row_count).toBe(5);
    expect(q1.cross_schema).toBe(true);
    expect(q1.schemas_touched).toEqual(['pms', 'scada']);

    // Preset Q5 (v1.1 V2G) returns 0 rows (Ontop EMPTY plan) while on v1.0
    const q5v10 = await client.vkgQuery(presets[4].sparql);
    expect(q5v10.row_count).toBe(0);
    expect(q5v10.iq_plan).toContain('EMPTY');

    // Arbitrary free-form SPARQL produces honest static-mode message
    await expect(client.vkgQuery('SELECT ?s WHERE { ?s ?p ?o } LIMIT 1')).rejects.toThrow(
      /纯前端静态模式|HTTP 后端模式/,
    );
  });

  it('enforces failOnWarning: true policy for demo-grid SHACL validation', async () => {
    const warningShape = `
      @prefix sh: <http://www.w3.org/ns/shacl#> .
      @prefix grid: <http://vkg.demo/grid#> .
      grid:WarningTestShape a sh:NodeShape ;
        sh:targetClass grid:WarningProbe ;
        sh:property [
          sh:path grid:loading ;
          sh:maxInclusive 80.0 ;
          sh:severity sh:Warning ;
          sh:message "Warning-level threshold exceeded" ;
        ] .
    `;
    const data = `
      @prefix grid: <http://vkg.demo/grid#> .
      @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
      <http://vkg.demo/grid/probe/1> a grid:WarningProbe ;
        grid:loading "82.0"^^xsd:double .
    `;
    const strictReport = await validateShaclTurtle({
      shapesTurtle: warningShape,
      dataTurtle: data,
      failOnWarning: true,
    });
    expect(strictReport.warningCount).toBe(1);
    expect(strictReport.blocked).toBe(true);
  });

  it('executes complete L06 fault -> TIE-35 SHACL rollback -> TIE-32 safe commit -> ERP/shed -> PROV-O rollback loop', async () => {
    // 1. Inject L06 fault (1.45x peak)
    const faultRes = await client.injectFault('summer_peak_l6_trip');
    expect(faultRes.state.kpis.deenergized_buses).toBe(11);
    expect(faultRes.state.kpis.deenergized_critical_buses).toBe(2);
    expect(faultRes.state.buses[8].is_energized).toBe(false);
    expect(faultRes.state.lines[6].line_status).toBe('FAULT_TRIP');

    const { presets } = await client.vkgPresets();
    const q1Fault = await client.vkgQuery(presets[0].sparql);
    expect(q1Fault.rows.some((r) => r.lineStatus === 'FAULT_TRIP')).toBe(true);
    expect(q1Fault.rows.some((r) => r.energized === false)).toBe(true);

    const simRvBeforeTie35 = faultRes.state.sim_state!.row_version;
    const auditBeforeTie35 = await client.audit(50);

    // 2. Dangerous TIE-35 closure -> shacl-engine REJECT + tx.rollback() (ZERO DB writes!)
    const tie35 = await client.switchTieLine({ line_id: 35, close: true });
    expect(tie35.committed).toBe(false);
    expect(tie35.status).toBe('REJECTED_SHACL');
    expect(tie35.prov).toBeNull();
    expect(tie35.simulated_metrics.max_loading_percent).toBeCloseTo(155.44, 1);
    expect(tie35.simulated_metrics.min_critical_vm_pu).toBeCloseTo(0.7701, 4);
    expect(tie35.shacl_report.conforms).toBe(false);
    expect(tie35.shacl_report.violations.map((v) => v.result_path).sort()).toEqual([
      'simulatedMaxLoadingPercent',
      'simulatedMinCriticalBusVmPu',
    ]);

    const afterTie35State = await client.gridState();
    expect(afterTie35State.sim_state!.row_version).toBe(simRvBeforeTie35);
    expect(afterTie35State.lines[35].is_closed).toBe(false);
    expect(afterTie35State.buses[8].is_energized).toBe(false);
    const auditAfterTie35 = await client.audit(50);
    expect(auditAfterTie35.chain.total_records).toBe(auditBeforeTie35.chain.total_records);

    // 3. Safe TIE-32 closure -> shacl-engine PASS + atomic commit + PROV-O SHA-256 record
    const tie32 = await client.switchTieLine({ line_id: 32, close: true });
    expect(tie32.committed).toBe(true);
    expect(tie32.status).toBe('COMMITTED');
    expect(tie32.prov).not.toBeNull();
    expect(tie32.prov!.prev_hash).toBe(GENESIS_HASH);
    expect(tie32.shacl_report.conforms).toBe(true);

    const afterTie32State = await client.gridState();
    expect(afterTie32State.lines[32].is_closed).toBe(true);
    expect(afterTie32State.lines[32].loading_percent).toBeCloseTo(47.95, 1);
    expect(afterTie32State.kpis.max_loading_percent).toBeCloseTo(82.45, 1);
    expect(afterTie32State.buses[8].is_energized).toBe(true);
    expect(afterTie32State.buses[8].vm_pu).toBeCloseTo(0.96534, 4);
    expect(afterTie32State.buses[8].voltage_status).toBe('NORMAL');
    expect(afterTie32State.kpis.deenergized_buses).toBe(0);

    // 4. Load shedding: Tier-1 Hospital B08 REJECTED (zero DB write), Tier-3 Cold-chain B24 COMMITTED
    const shedB08 = await client.shedLoad({ bus_id: 8, shed_mw: 0.05 });
    expect(shedB08.committed).toBe(false);
    expect(shedB08.status).toBe('REJECTED_SHACL');
    expect(shedB08.shacl_report.violations.map((v) => v.result_path)).toContain('targetLoadTier');

    const shedB24 = await client.shedLoad({ bus_id: 24, shed_mw: 0.35 });
    expect(shedB24.committed).toBe(true);

    // 5. ERP work order: off-duty crew + 0-stock part REJECTED, valid crew + stock COMMITTED
    const woBad = await client.dispatchWorkOrder({
      target_line_id: 6,
      target_bus_id: 8,
      crew_id: 'CREW-D4',
      part_id: 'PART-BUSH-00',
      part_qty: 1,
      priority: 'P1',
      summary: '违规派单测试',
    });
    expect(woBad.committed).toBe(false);
    expect(woBad.shacl_report.violations.map((v) => v.result_path).sort()).toEqual([
      'crewAvailable',
      'crewOnDuty',
      'sufficientSpareStock',
    ]);

    const woOk = await client.dispatchWorkOrder({
      target_line_id: 6,
      target_bus_id: 8,
      crew_id: 'CREW-A1',
      part_id: 'PART-CB10',
      part_qty: 1,
      priority: 'P1',
      summary: 'L06 紧急更换断路器',
    });
    expect(woOk.committed).toBe(true);
    const snapAfterWo = await client.gridState();
    expect(snapAfterWo.crews.find((c) => c.crew_id === 'CREW-A1')?.available).toBe(false);
    expect(snapAfterWo.spare_parts.find((p) => p.part_id === 'PART-CB10')?.stock_qty).toBe(5);

    // 6. Out-of-order rollback (TIE-32 while shedB24 still active) MUST reject with conflict!
    await expect(client.rollbackOp(tie32.prov!.op_id)).rejects.toThrow(/行版本冲突/);

    // 7. Reverse-order PROV-O rollback (WO -> B24 shed -> TIE-32) restores L06 fault state
    const rbWo = await client.rollbackOp(woOk.prov!.op_id);
    expect(rbWo.state.crews.find((c) => c.crew_id === 'CREW-A1')?.available).toBe(true);
    expect(rbWo.state.spare_parts.find((p) => p.part_id === 'PART-CB10')?.stock_qty).toBe(6);

    await client.rollbackOp(shedB24.prov!.op_id);
    const rbTie32 = await client.rollbackOp(tie32.prov!.op_id);
    expect(rbTie32.state.lines[32].is_closed).toBe(false);
    expect(rbTie32.state.buses[8].is_energized).toBe(false);
    expect(rbTie32.state.kpis.deenergized_buses).toBe(11);

    const auditVerified = await client.audit(50);
    expect(auditVerified.chain.valid).toBe(true);
    expect(auditVerified.chain.total_records).toBe(6); // 3 commits + 3 rollbacks
  });

  it('executes v1.0 -> v1.1 dynamic ontology evolution, V2G SHACL guardrails, live B08 voltage boost, and audit-preserving reset', async () => {
    // Restore TIE-32 under L06 fault so B08 is energized at 0.96534 pu
    const tie32 = await client.switchTieLine({ line_id: 32, close: true });
    expect(tie32.committed).toBe(true);

    // Step 1: Inject der.v2g_charging_hubs
    const inj = await client.evolutionInjectSource();
    expect(inj.evolution.source_injected).toBe(true);
    expect(inj.state.has_v2g_table).toBe(true);
    expect(inj.state.v2g_visible_in_vkg).toBe(false);

    // Step 2: Introspect `der` schema via real information_schema & build v1.1 candidate diffs
    const disc = await client.evolutionDiscover();
    expect(disc.evolution.discovered.discovered).toBe(true);
    expect(disc.evolution.discovered.columns.length).toBeGreaterThanOrEqual(9);
    expect(disc.evolution.diffs['ontology.ttl']).toContain('cim:V2GChargingHub');
    expect(disc.evolution.diffs['mapping.ttl']).toContain('der.v2g_charging_hubs');
    expect(disc.evolution.diffs['shapes.ttl']).toContain('V2GDischargeActionShape');

    // Step 3: Validate v1.1 via SHA-256 + live PGlite probe + shacl-engine dual self-test
    const val = await client.evolutionValidate('v1.1');
    const v11Meta = val.evolution.versions.find((v) => v.version_id === 'v1.1');
    expect(v11Meta?.validation?.passed).toBe(true);
    expect(v11Meta?.validation?.ontop_validate.passed).toBe(true);
    expect(v11Meta?.validation?.pyshacl_samples.valid_sample_conforms).toBe(true);
    expect(v11Meta?.validation?.pyshacl_samples.low_soc_sample_rejected).toBe(true);

    // Step 4: Atomic hot-switch to v1.1 (millisecond + appends EVOLVED audit entry)
    const app = await client.evolutionApply('v1.1');
    expect(app.evolution.active_version).toBe('v1.1');
    expect(app.state.semantic_version).toBe('v1.1');
    expect(app.state.v2g_visible_in_vkg).toBe(true);

    // Query v1.1 V2G hubs via verbatim Ontop 5.5.0 SQL
    const { presets } = await client.vkgPresets();
    const v2gQueryBefore = await client.vkgQuery(presets[4].sparql);
    expect(v2gQueryBefore.row_count).toBe(3);
    expect(v2gQueryBefore.schemas_touched).toEqual(['der', 'pms', 'scada']);
    expect(v2gQueryBefore.rows[0].hubId).toBe('HUB-HOSP-01');
    expect(Number(v2gQueryBefore.rows[0].vmPu)).toBeCloseTo(0.96534, 4);

    // Low-SOC V2G discharge (HUB-SOUTH-03 SOC 14% < 20%) -> REJECTED by v1.1 SHACL
    const v2gReject = await client.dispatchV2G({ hub_id: 'HUB-SOUTH-03', discharge_mw: 0.15 });
    expect(v2gReject.committed).toBe(false);
    expect(v2gReject.status).toBe('REJECTED_SHACL');
    expect(v2gReject.shacl_report.violations.map((v) => v.result_path)).toContain('hubSocPercent');

    // Valid V2G discharge (HUB-HOSP-01 SOC 78%, 0.35 MW) -> COMMITTED & boosts B08 to 0.98011 pu!
    const v2gCommit = await client.dispatchV2G({ hub_id: 'HUB-HOSP-01', discharge_mw: 0.35 });
    expect(v2gCommit.committed).toBe(true);
    expect(Number(v2gCommit.simulated_metrics.bus_vm_pu_after)).toBeCloseTo(0.98011, 4);

    const v2gQueryAfter = await client.vkgQuery(presets[4].sparql);
    expect(v2gQueryAfter.rows[0].hubId).toBe('HUB-HOSP-01');
    expect(v2gQueryAfter.rows[0].currentDischargeMw).toBe(0.35);
    expect(Number(v2gQueryAfter.rows[0].vmPu)).toBeCloseTo(0.98011, 4);

    // Audit-preserving reset under concurrent single-flight calls -> reverts to v1.0 baseline & keeps append-only chain!
    const auditBeforeReset = await client.audit(100);
    const [r1, r2] = await Promise.all([client.demoReset('v1.0'), client.demoReset('v1.0')]);
    expect(r1.status).toBe('ok');
    expect(r2.status).toBe('ok');
    expect(r2.semantic_version).toBe('v1.0');
    expect(r2.state.semantic_version).toBe('v1.0');
    expect(r2.state.v2g_visible_in_vkg).toBe(false);
    expect(r2.state.kpis.max_loading_percent).toBeCloseTo(56.23, 2);
    expect(r2.state.buses[8].vm_pu).toBeCloseTo(0.97259, 4);
    expect(r2.audit.chain.valid).toBe(true);
    expect(r2.audit.chain.total_records).toBe(auditBeforeReset.chain.total_records + 2);
  });

  it('tracks rollback_state (ready/blocked_by_newer/superseded), supports LIFO chained rollback, and invalidates across fault/reset', async () => {
    const isolated = createBrowserDemoClient();
    await isolated.ensureReady();
    try {
      await isolated.injectFault('summer_peak_l6_trip');

      const tie32 = await isolated.switchTieLine({ line_id: 32, close: true });
      const shedB24 = await isolated.shedLoad({ bus_id: 24, shed_mw: 0.35 });
      const wo = await isolated.dispatchWorkOrder({
        target_line_id: 6,
        target_bus_id: 8,
        crew_id: 'CREW-A1',
        part_id: 'PART-CB10',
        part_qty: 1,
        priority: 'P1',
        summary: 'LIFO rollback order check',
      });

      expect(tie32.committed && shedB24.committed && wo.committed).toBe(true);

      const auditInitial = await isolated.audit(50);
      const findOp = (a: typeof auditInitial, id: string) => a.operations.find((o) => o.op_id === id);
      expect(findOp(auditInitial, tie32.prov!.op_id)?.can_rollback).toBe(false);
      expect(findOp(auditInitial, tie32.prov!.op_id)?.rollback_state).toBe('blocked_by_newer');
      expect(findOp(auditInitial, shedB24.prov!.op_id)?.can_rollback).toBe(true);
      expect(findOp(auditInitial, shedB24.prov!.op_id)?.rollback_state).toBe('ready');
      expect(findOp(auditInitial, wo.prov!.op_id)?.can_rollback).toBe(true);
      expect(findOp(auditInitial, wo.prov!.op_id)?.rollback_state).toBe('ready');

      // Rolling back shedB24 immediately promotes tie32 to ready (even though row_version incremented)
      await isolated.rollbackOp(shedB24.prov!.op_id);
      const auditAfterShed = await isolated.audit(50);
      expect(findOp(auditAfterShed, tie32.prov!.op_id)?.can_rollback).toBe(true);
      expect(findOp(auditAfterShed, tie32.prov!.op_id)?.rollback_state).toBe('ready');

      await isolated.rollbackOp(tie32.prov!.op_id);

      // Re-commit tie32, then injectFault -> tie32 becomes superseded because sim_state diverged
      const tie32b = await isolated.switchTieLine({ line_id: 32, close: true });
      await isolated.injectFault('summer_peak_l6_trip');
      const auditAfterFault = await isolated.audit(50);
      expect(findOp(auditAfterFault, tie32b.prov!.op_id)?.can_rollback).toBe(false);
      expect(findOp(auditAfterFault, tie32b.prov!.op_id)?.rollback_state).toBe('superseded');

      // demoReset invalidates remaining active work order
      await isolated.demoReset('v1.0');
      const auditAfterReset = await isolated.audit(50);
      expect(findOp(auditAfterReset, wo.prov!.op_id)?.can_rollback).toBe(false);
      expect(findOp(auditAfterReset, wo.prov!.op_id)?.rollback_state).toBe('superseded');
      await expect(isolated.rollbackOp(wo.prov!.op_id)).rejects.toThrow(/复位基线覆盖/);
    } finally {
      await isolated.close();
    }
  });
});
