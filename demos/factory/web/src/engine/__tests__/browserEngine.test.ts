import { afterEach, describe, expect, it } from 'vitest';
import { BrowserDemoClient } from '../../api';
import { validateShaclTurtle } from 'vkg-browser-runtime/shaclRuntime';
import { createFactoryBrowserEngine, type FactoryBrowserEngine } from '../browserEngine';
import { EXPECTED_CAPTURED_DIGESTS, FACTORY_PRESETS, SEMANTIC_DIGESTS } from '../compiledQueries';

const enginesToClose: FactoryBrowserEngine[] = [];

async function makeEngine(): Promise<FactoryBrowserEngine> {
  const engine = createFactoryBrowserEngine({ dataDir: 'memory://' });
  enginesToClose.push(engine);
  await engine.init();
  return engine;
}

afterEach(async () => {
  while (enginesToClose.length > 0) {
    const eng = enginesToClose.pop();
    if (eng) {
      await eng.close();
    }
  }
});

describe('demo-factory pure-browser PGlite + Ontop + SHACL + PROV-O engine', () => {
  it('matches captured SHA-256 semantic digests and parses all 6 IEC 63278 AAS v3 JSON files', async () => {
    expect(SEMANTIC_DIGESTS.v10.ontologySha256).toBe(EXPECTED_CAPTURED_DIGESTS.v10.ontologySha256);
    expect(SEMANTIC_DIGESTS.v10.mappingSha256).toBe(EXPECTED_CAPTURED_DIGESTS.v10.mappingSha256);
    expect(SEMANTIC_DIGESTS.v10.shapesSha256).toBe(EXPECTED_CAPTURED_DIGESTS.v10.shapesSha256);
    expect(SEMANTIC_DIGESTS.v11.ontologySha256).toBe(EXPECTED_CAPTURED_DIGESTS.v11.ontologySha256);
    expect(SEMANTIC_DIGESTS.v11.mappingSha256).toBe(EXPECTED_CAPTURED_DIGESTS.v11.mappingSha256);
    expect(SEMANTIC_DIGESTS.v11.shapesSha256).toBe(EXPECTED_CAPTURED_DIGESTS.v11.shapesSha256);

    const engine = await makeEngine();
    const pg = engine.getPgRuntime();

    const shells = await pg.query<{ cnt: number }>('SELECT COUNT(*)::int AS cnt FROM aas.asset_shells');
    const elements = await pg.query<{ cnt: number }>(
      'SELECT COUNT(*)::int AS cnt FROM aas.submodel_elements',
    );
    const readings = await pg.query<{ cnt: number }>(
      'SELECT COUNT(*)::int AS cnt FROM telemetry.sensor_readings',
    );

    expect(shells.rows[0].cnt).toBe(6);
    expect(elements.rows[0].cnt).toBe(102); // 6 assets x 17 AAS submodel properties
    expect(readings.rows[0].cnt).toBe(288); // 6 assets x 48 steps

    const cncTelemetry = await engine.assetTelemetry('CNC-02');
    expect(cncTelemetry.asset.manufacturer).toBe('DMG MORI Precision Systems');
    expect(cncTelemetry.asset.serial_number).toBe('DMG-5X-2022-0418');
    expect(Object.keys(cncTelemetry.submodels).sort()).toEqual([
      'DigitalNameplate',
      'MaintenanceSubmodel',
      'OperationalData',
      'TechnicalData',
    ]);
    expect(cncTelemetry.series).toHaveLength(48);
  });

  it('reproduces live Ontop 5.2.1 / Postgres 19403 benchmark bindings 100% on v1.0 Q1-Q4 and recomputes live on shock', async () => {
    const engine = await makeEngine();
    const byId = new Map(FACTORY_PRESETS.map((p) => [p.id, p.sparql]));

    // Q1 benchmark: 2 rows (CNC-02 + ORD-2026-8801 + BRG-7014C-P4 + TECH-01 & TECH-02)
    // ORDER BY (rulHours, dueInHours) ties across the 2 certified technicians, so sort tie by techId for deterministic comparison
    const q1 = await engine.runVkgQuery(byId.get('q1_closed_loop_risk')!);
    expect(q1.semantic_version).toBe('v1.0');
    expect(q1.row_count).toBe(2);
    expect(q1.involved_schemas).toEqual(['aas', 'telemetry', 'mes', 'erp']);
    const q1Sorted = [...q1.rows].sort((a, b) => (a.techId ?? '').localeCompare(b.techId ?? ''));
    expect(q1Sorted).toEqual([
      {
        assetId: 'CNC-02',
        assetName: '五轴联动数控加工中心 CNC-02',
        rulHours: '61.4',
        vibRms: '4.21',
        orderId: 'ORD-2026-8801',
        customer: '航天精工集团',
        dueInHours: '24',
        partSku: 'BRG-7014C-P4',
        availStock: '4',
        techId: 'TECH-01',
        techName: '陈明远',
      },
      {
        assetId: 'CNC-02',
        assetName: '五轴联动数控加工中心 CNC-02',
        rulHours: '61.4',
        vibRms: '4.21',
        orderId: 'ORD-2026-8801',
        customer: '航天精工集团',
        dueInHours: '24',
        partSku: 'BRG-7014C-P4',
        availStock: '4',
        techId: 'TECH-02',
        techName: '林思涵',
      },
    ]);

    // Q2 benchmark: all 6 assets ordered by RUL ASC
    const q2 = await engine.runVkgQuery(byId.get('q2_bottleneck_ranking')!);
    expect(q2.row_count).toBe(6);
    expect(q2.rows.map((r) => [r.assetId, r.rulHours, r.vibRms, r.statorTemp, r.riskLevel])).toEqual([
      ['CNC-02', '61.4', '4.21', '67.7', 'WARNING'],
      ['PRESS-01', '104.8', '3.12', '59.9', 'HEALTHY'],
      ['FURN-01', '128.2', '1.61', '77.6', 'WARNING'],
      ['TURB-01', '163.2', '2.17', '63.9', 'HEALTHY'],
      ['WELD-01', '283.1', '1.41', '45.8', 'HEALTHY'],
      ['AGV-01', '317.6', '0.9', '38.5', 'HEALTHY'],
    ]);

    // Q3 benchmark: 3 abnormal assets ordered by vibRms DESC, NULL optional maintenance columns
    const q3 = await engine.runVkgQuery(byId.get('q3_aas_nameplate_history')!);
    expect(q3.row_count).toBe(3);
    expect(q3.rows.map((r) => r.assetId)).toEqual(['CNC-02', 'PRESS-01', 'FURN-01']);
    expect(q3.rows[0].aasFile).toBe('CNC-02.aasx');
    expect(q3.rows[0].workOrderId).toBeNull();
    expect(q3.rows[0].techName).toBeNull();

    // Q4 benchmark: 2 zero-stock parts
    const q4 = await engine.runVkgQuery(byId.get('q4_zero_stock_parts')!);
    expect(q4.row_count).toBe(2);
    expect(q4.rows.map((r) => [r.assetId, r.partSku, r.stockQty, r.leadTimeDays])).toEqual([
      ['PRESS-01', 'SEAL-VITON-90', '0', '14'],
      ['FURN-01', 'HTR-MOLY-12', '0', '21'],
    ]);

    // Q5 must be rejected while active version is v1.0
    await expect(engine.runVkgQuery(byId.get('q5_v11_carbon_footprint')!)).rejects.toThrow(/v1\.1/);

    // Custom non-preset SPARQL must honestly notify HTTP-only mode
    await expect(engine.runVkgQuery('SELECT ?s WHERE { ?s ?p ?o } LIMIT 1')).rejects.toThrow(
      /HTTP 后端模式/,
    );

    // Live DB mutation: inject CNC-02 bearing shock -> PGlite re-executes Ontop SQL dynamically
    await engine.injectShock('CNC-02');
    const q1AfterShock = await engine.runVkgQuery(byId.get('q1_closed_loop_risk')!);
    expect(q1AfterShock.rows[0].rulHours).toBe('14.5');
    expect(q1AfterShock.rows[0].vibRms).toBe('9.4');

    const q2AfterShock = await engine.runVkgQuery(byId.get('q2_bottleneck_ranking')!);
    expect(q2AfterShock.rows[0].assetId).toBe('CNC-02');
    expect(q2AfterShock.rows[0].status).toBe('DEGRADED_CRITICAL');
    expect(q2AfterShock.rows[0].riskLevel).toBe('CRITICAL');
    expect(q2AfterShock.rows[0].statorTemp).toBe('96.2');
  });

  it('enforces demo-factory SHACL failOnWarning=false policy and blocks reckless 4-violation stop with tx.rollback()', async () => {
    // 1. Explicitly verify failOnWarning: false allows sh:Warning while blocking sh:Violation
    const warningOnlyShapes = `
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix fact: <https://vkg-demo.industrial/factory#> .

fact:WarnOnlyShape
  a sh:NodeShape ;
  sh:targetClass fact:TestEntity ;
  sh:property [
    sh:path fact:tempC ;
    sh:datatype xsd:double ;
    sh:maxInclusive 75.0 ;
    sh:severity sh:Warning ;
    sh:message "Advisory warning only" ;
  ] .
`;
    const warnData = `
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix fact: <https://vkg-demo.industrial/factory#> .
<https://vkg-demo.industrial/factory/test/1> a fact:TestEntity ; fact:tempC "82.0"^^xsd:double .
`;
    const allowedWarnReport = await validateShaclTurtle({
      shapesTurtle: warningOnlyShapes,
      dataTurtle: warnData,
      failOnWarning: false,
    });
    expect(allowedWarnReport.warningCount).toBe(1);
    expect(allowedWarnReport.violationCount).toBe(0);
    expect(allowedWarnReport.blocked).toBe(false);

    const strictWarnReport = await validateShaclTurtle({
      shapesTurtle: warningOnlyShapes,
      dataTurtle: warnData,
      failOnWarning: true,
    });
    expect(strictWarnReport.blocked).toBe(true);

    // 2. Test 4-violation reckless stop on CNC-02 -> blocked + zero DB mutation
    const engine = await makeEngine();
    await engine.injectShock('CNC-02');
    const ovBefore = await engine.overview();
    const cncBefore = ovBefore.assets.find((a) => a.asset_id === 'CNC-02')!;

    const reckless = await engine.runKineticAction('schedule-maintenance', {
      asset_id: 'CNC-02',
      technician_id: 'TECH-03',
      part_sku: 'SEAL-VITON-90',
      part_qty: 1,
      window_start_h: 1,
      window_duration_h: 6,
      action_type: 'RECKLESS_DIRECT_STOP_TEST',
    });

    expect(reckless.ok).toBe(false);
    expect(reckless.committed).toBe(false);
    expect(reckless.blocked_by_shacl).toBe(true);
    expect(reckless.violations).toHaveLength(4);
    const messages = reckless.violations.map((v) => v.message).join('\n');
    expect(messages).toContain('[ORDER-DEADLINE]');
    expect(messages).toContain('[TECH-CERT]');
    expect(messages).toContain('[SPARE-STOCK]');
    expect(messages).toContain('[PART-COMPAT]');

    // Confirm tx.rollback() left DB completely unchanged
    const ovAfter = await engine.overview();
    const cncAfter = ovAfter.assets.find((a) => a.asset_id === 'CNC-02')!;
    expect(cncAfter.status).toBe(cncBefore.status);
    expect(cncAfter.row_version).toBe(cncBefore.row_version);
    expect(ovAfter.work_orders).toHaveLength(0);
    const auditAfterBlock = await engine.auditOperations();
    expect(auditAfterBlock.operations).toHaveLength(0);

    // Also confirm bad reroute (same asset) & zero-stock reserve are blocked
    const badReroute = await engine.runKineticAction('reroute-order', {
      order_id: 'ORD-2026-8801',
      target_asset_id: 'CNC-02',
    });
    expect(badReroute.ok).toBe(false);
    expect(badReroute.violations.length).toBeGreaterThanOrEqual(2);

    const badReserve = await engine.runKineticAction('reserve-part', {
      part_sku: 'SEAL-VITON-90',
      qty: 1,
    });
    expect(badReserve.ok).toBe(false);
    expect(badReserve.violations[0].message).toContain('[SPARE-STOCK]');
  });

  it('commits compliant reroute + maintenance, verifies SHA-256 PROV-O chain, supports row-version rollback and detects tampering', async () => {
    const engine = await makeEngine();
    const client = new BrowserDemoClient(engine);
    await client.injectShock('CNC-02');

    // Step 1: Compliant reroute ORD-2026-8801 -> WELD-01
    const reroute = await client.runKineticAction('reroute-order', {
      order_id: 'ORD-2026-8801',
      target_asset_id: 'WELD-01',
    });
    expect(reroute.ok).toBe(true);
    expect(reroute.committed).toBe(true);
    expect(reroute.op_id).toMatch(/^OP-/);
    expect(reroute.op_hash).toHaveLength(64);

    // Step 2: Compliant maintenance schedule on CNC-02
    const maint = await client.runKineticAction('schedule-maintenance', {
      asset_id: 'CNC-02',
      technician_id: 'TECH-01',
      part_sku: 'BRG-7014C-P4',
      part_qty: 1,
      window_start_h: 2,
      window_duration_h: 6,
      action_type: 'SPINDLE_BEARING_REPLACEMENT',
    });
    expect(maint.ok).toBe(true);
    expect(maint.committed).toBe(true);
    expect(maint.work_order_id).toMatch(/^MWO-/);

    // Verify live PGlite state & Ontop Q3 reflects new work order
    const ov = await client.overview();
    const cnc = ov.assets.find((a) => a.asset_id === 'CNC-02')!;
    const ord = ov.orders.find((o) => o.order_id === 'ORD-2026-8801')!;
    const brg = ov.spare_parts.find((p) => p.part_sku === 'BRG-7014C-P4')!;
    expect(cnc.status).toBe('MAINTENANCE_SCHEDULED');
    expect(cnc.risk_level).toBe('MITIGATED');
    expect(ord.assigned_asset_id).toBe('WELD-01');
    expect(brg.reserved_qty).toBe(1);
    expect(brg.available_qty).toBe(3);
    expect(ov.kpis.orders_at_risk_count).toBe(0);

    const q3 = await client.runVkgQuery(
      FACTORY_PRESETS.find((p) => p.id === 'q3_aas_nameplate_history')!.sparql,
    );
    expect(q3.rows[0].assetId).toBe('CNC-02');
    expect(q3.rows[0].workOrderId).toBe(maint.work_order_id);
    expect(q3.rows[0].techName).toBe('陈明远');

    // Step 3: Verify SHA-256 PROV-O hash chain
    const auditBeforeRbk = await client.auditOperations();
    expect(auditBeforeRbk.chain.valid).toBe(true);
    expect(auditBeforeRbk.chain.checked_count).toBe(2);
    expect(auditBeforeRbk.operations[0].op_id).toBe(maint.op_id);
    expect(auditBeforeRbk.operations[0].prev_hash).toBe(reroute.op_hash);

    // Step 4: One-click rollback of maintenance op
    const rbk = await client.rollbackOperation(maint.op_id!);
    expect(rbk.ok).toBe(true);
    const ovAfterRbk = await client.overview();
    expect(ovAfterRbk.assets.find((a) => a.asset_id === 'CNC-02')!.status).toBe(
      'DEGRADED_CRITICAL',
    );
    expect(ovAfterRbk.spare_parts.find((p) => p.part_sku === 'BRG-7014C-P4')!.reserved_qty).toBe(0);
    expect(ovAfterRbk.work_orders).toHaveLength(0);

    const auditAfterRbk = await client.auditOperations();
    expect(auditAfterRbk.chain.valid).toBe(true);
    expect(auditAfterRbk.chain.checked_count).toBe(3);

    // Re-rolling back already rolled-back op must fail with 409
    await expect(client.rollbackOperation(maint.op_id!)).rejects.toMatchObject({ status: 409 });

    // Step 5: Verify cryptographic tamper detection
    await engine
      .getPgRuntime()
      .query('UPDATE audit.prov_operations SET summary = $1 WHERE op_id = $2', [
        'TAMPERED SUMMARY',
        reroute.op_id!,
      ]);
    const tamperedChain = await client.verifyAuditChain();
    expect(tamperedChain.valid).toBe(false);
    expect(tamperedChain.broken_at).toBe(reroute.op_id);
  });

  it('executes millisecond dynamic ontology evolution v1.0 -> v1.1 -> v1.0 and audit-preserving demoReset', async () => {
    const engine = await makeEngine();

    // 1. Inject aas_ext.energy_carbon_meters
    const injectRes = await engine.injectCarbonSource();
    expect(injectRes.ok).toBe(true);
    expect(injectRes.rows_upserted).toBe(6);

    // 2. Real introspectSchema('aas_ext') discovers 8 columns + FK to aas.asset_shells
    const disc = await engine.discoverV11();
    expect(disc.ok).toBe(true);
    expect(disc.discovered_columns).toHaveLength(8);
    expect(disc.discovered_foreign_keys).toHaveLength(1);
    expect(disc.discovered_foreign_keys![0]).toMatchObject({
      columnName: 'asset_id',
      referencedSchema: 'aas',
      referencedTable: 'asset_shells',
      referencedColumn: 'asset_id',
    });
    expect(disc.diffs['ontology.ttl']).toContain('+aas:CarbonFootprintSubmodel');
    expect(disc.diffs['mapping.ttl']).toContain('+<#CarbonFootprintSubmodelMap>');
    expect(disc.diffs['shapes.ttl']).toContain('+fact:CarbonFootprintSubmodelShape');

    // 3. Dual validation gate (Ontop v5.5.0 catalog + real shacl-engine positive/negative self-test)
    const val = await engine.validateV11();
    expect(val.ok).toBe(true);
    expect(val.ontop_validate.passed).toBe(true);
    expect(val.pyshacl_validate.passed).toBe(true);
    expect(val.pyshacl_validate.compliant_sample_conforms).toBe(true);
    expect(val.pyshacl_validate.overcap_sample_blocked).toBe(true);
    expect(val.pyshacl_validate.overcap_violations).toHaveLength(2);

    // 4. Atomic hot-switch to v1.1 + audit appended
    const applyRes = await engine.applyEvolution('v1.1');
    expect(applyRes.ok).toBe(true);
    expect(applyRes.active_version).toBe('v1.1');
    expect(applyRes.elapsed_ms!).toBeLessThan(2000);

    // 5. Run Q5 v1.1 query and verify 100% match with native Ontop 5.5.0 benchmark rows
    const q5 = await engine.runVkgQuery(
      FACTORY_PRESETS.find((p) => p.id === 'q5_v11_carbon_footprint')!.sparql,
    );
    expect(q5.semantic_version).toBe('v1.1');
    expect(q5.involved_schemas).toEqual(['aas_ext', 'aas', 'telemetry']);
    expect(q5.row_count).toBe(6);
    expect(q5.rows.map((r) => [r.assetId, r.livePowerKw, r.shiftPeakPowerKw, r.unitCarbonKg])).toEqual([
      ['FURN-01', '94.2', '114.8', '0.78'],
      ['TURB-01', '78.4', '96', '0.64'],
      ['PRESS-01', '63.5', '81.2', '0.58'],
      ['CNC-02', '41.8', '52.4', '0.42'],
      ['WELD-01', '29.6', '38.5', '0.31'],
      ['AGV-01', '8.4', '14.2', '0.12'],
    ]);

    const telV11 = await engine.assetTelemetry('CNC-02');
    expect(telV11.submodels.CarbonFootprintSubmodel).toBeDefined();
    expect(telV11.carbon_meter?.meter_id).toBe('ECM-CNC02');

    // 6. Rollback evolution to v1.0 & re-apply v1.1 to test round-trip
    const rbV10 = await engine.rollbackEvolution('v1.0');
    expect(rbV10.active_version).toBe('v1.0');
    await engine.applyEvolution('v1.1');

    const auditPreReset = await engine.verifyAuditChain();
    expect(auditPreReset.valid).toBe(true);
    expect(auditPreReset.checked_count).toBe(3);

    // 7. Shock CNC-02 + demoReset('v1.0') -> business state back to v1.0 baseline, audit chain preserved & appended!
    await engine.injectShock('CNC-02');
    const resetRes = await engine.demoReset('v1.0');
    expect(resetRes.ok).toBe(true);
    expect(resetRes.switched_version).toBe(true);
    expect(resetRes.active_version).toBe('v1.0');
    expect(resetRes.overview.evolution.source_injected).toBe(false);
    expect(resetRes.overview.evolution.v11_generated).toBe(false);
    expect(resetRes.overview.assets.find((a) => a.asset_id === 'CNC-02')!.rul_hours).toBe(61.4);
    expect(resetRes.overview.assets.find((a) => a.asset_id === 'CNC-02')!.status).toBe('RUNNING');
    expect(resetRes.audit_chain.valid).toBe(true);
    expect(resetRes.audit_chain.checked_count).toBe(4);
  });

  it('runs all 5 v1.1 compiled queries cleanly and serializes concurrent writes via SingleFlightLock', async () => {
    const engine = await makeEngine();
    const client = new BrowserDemoClient(engine);
    const byId = new Map(FACTORY_PRESETS.map((p) => [p.id, p.sparql]));

    await client.injectCarbonSource();
    await client.discoverV11();
    await client.validateV11();
    await client.applyEvolution('v1.1');

    // Run ALL 5 compiled v1.1 Ontop 5.5.0 SQL queries against live PGlite
    for (const preset of FACTORY_PRESETS) {
      const res = await client.runVkgQuery(byId.get(preset.id)!);
      expect(res.semantic_version).toBe('v1.1');
      expect(res.row_count).toBeGreaterThan(0);
    }

    // Concurrent single-flight writes (two spare-part reservations + demoReset) complete safely with valid hash chain
    const [r1, r2, reset] = await Promise.all([
      client.runKineticAction('reserve-part', { part_sku: 'BRG-7014C-P4', qty: 1 }),
      client.runKineticAction('reserve-part', { part_sku: 'BRG-7014C-P4', qty: 1 }),
      client.demoReset('v1.0'),
    ]);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(reset.ok).toBe(true);
    expect(reset.audit_chain.valid).toBe(true);
    expect(reset.audit_chain.checked_count).toBe(4); // evolve + 2 reserves + reset

    // Aborted signal is honored cleanly without mutating DB
    const ac = new AbortController();
    ac.abort();
    await expect(client.overview(ac.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('supports LIFO chained rollback on overlapping spare-part ops and marks post-reset/shock ops superseded', async () => {
    const engine = await makeEngine();
    const client = new BrowserDemoClient(engine);
    await client.injectShock('CNC-02');

    const reroute1 = await client.runKineticAction('reroute-order', {
      order_id: 'ORD-2026-8801',
      target_asset_id: 'WELD-01',
    });
    const op1 = await client.runKineticAction('reserve-part', { part_sku: 'BRG-7014C-P4', qty: 1 });
    const op2 = await client.runKineticAction('schedule-maintenance', {
      asset_id: 'CNC-02',
      technician_id: 'TECH-01',
      part_sku: 'BRG-7014C-P4',
      part_qty: 1,
    });
    expect(reroute1.ok && op1.ok && op2.ok).toBe(true);

    const findOp = (ops: Awaited<ReturnType<typeof client.auditOperations>>['operations'], id: string) =>
      ops.find((o) => o.op_id === id);

    const audit0 = await client.auditOperations();
    expect(findOp(audit0.operations, op1.op_id!)?.can_rollback).toBe(false);
    expect(findOp(audit0.operations, op1.op_id!)?.rollback_state).toBe('blocked_by_newer');
    expect(findOp(audit0.operations, op2.op_id!)?.can_rollback).toBe(true);
    expect(findOp(audit0.operations, op2.op_id!)?.rollback_state).toBe('ready');

    // Out-of-order rollback fails with 409
    await expect(client.rollbackOperation(op1.op_id!)).rejects.toMatchObject({ status: 409 });

    // LIFO rollback of op2 -> unlocks op1 on BRG-7014C-P4
    await client.rollbackOperation(op2.op_id!);
    const audit1 = await client.auditOperations();
    expect(findOp(audit1.operations, op1.op_id!)?.can_rollback).toBe(true);
    expect(findOp(audit1.operations, op1.op_id!)?.rollback_state).toBe('ready');

    await client.rollbackOperation(op1.op_id!);
    const ov = await client.overview();
    expect(ov.spare_parts.find((p) => p.part_sku === 'BRG-7014C-P4')?.reserved_qty).toBe(0);

    // demoReset supersedes prior committed operations
    const op3 = await client.runKineticAction('reserve-part', { part_sku: 'BRG-7014C-P4', qty: 1 });
    await client.demoReset('v1.0');
    const auditReset = await client.auditOperations();
    expect(findOp(auditReset.operations, op3.op_id!)?.can_rollback).toBe(false);
    expect(findOp(auditReset.operations, op3.op_id!)?.rollback_state).toBe('superseded');
    await expect(client.rollbackOperation(op3.op_id!)).rejects.toMatchObject({ status: 409 });

    // injectShock mutates asset & health row_version and supersedes un-rolled-back maintenance op
    await client.injectShock('CNC-02');
    const reroute2 = await client.runKineticAction('reroute-order', {
      order_id: 'ORD-2026-8801',
      target_asset_id: 'WELD-01',
    });
    const op4 = await client.runKineticAction('schedule-maintenance', {
      asset_id: 'CNC-02',
      technician_id: 'TECH-01',
      part_sku: 'BRG-7014C-P4',
      part_qty: 1,
    });
    expect(reroute2.ok && op4.ok).toBe(true);
    await client.injectShock('CNC-02');
    const auditShock = await client.auditOperations();
    expect(findOp(auditShock.operations, op4.op_id!)?.can_rollback).toBe(false);
    expect(findOp(auditShock.operations, op4.op_id!)?.rollback_state).toBe('superseded');
  });
});
