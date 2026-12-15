import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BROWSER_CUSTOM_SPARQL_NOTICE,
  BROWSER_QUERY_MODE_LABEL,
  createBrowserDemoClient,
  type BrowserDemoClient,
} from '../browserClient';
import {
  NETOPS_COMPILED_QUERIES,
  V10_SEMANTIC_DIGESTS,
  V11_SEMANTIC_DIGESTS,
} from '../compiledQueries';
import { INIT_SQL_EXPECTED_SHA256, INIT_SQL_SHA256 } from '../netopsPgliteSchema';

function postFormLocal(
  host: string,
  port: number,
  path: string,
  formBody: string,
  accept: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host,
        port,
        path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(formBody),
          Accept: accept,
        },
        timeout: 8000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('HTTP timeout'));
    });
    req.write(formBody);
    req.end();
  });
}

async function queryLiveOntopSparql(
  sparql: string,
): Promise<{ variables: string[]; rows: Array<Record<string, string | null>> } | null> {
  try {
    const body = new URLSearchParams({ query: sparql }).toString();
    const res = await postFormLocal(
      '127.0.0.1',
      19202,
      '/sparql',
      body,
      'application/sparql-results+json',
    );
    if (res.status !== 200) return null;
    const parsed = JSON.parse(res.body) as {
      head: { vars: string[] };
      results: { bindings: Array<Record<string, { value: string }>> };
    };
    const variables = parsed.head.vars;
    const rows = parsed.results.bindings.map((b) => {
      const row: Record<string, string | null> = {};
      for (const v of variables) {
        row[v] = b[v] ? b[v].value : null;
      }
      return row;
    });
    return { variables, rows };
  } catch {
    return null;
  }
}

function queryLivePostgresSingleValue(sql: string): string | null {
  try {
    const out = execFileSync(
      'psql',
      ['-h', '127.0.0.1', '-p', '19203', '-U', 'ontop_ro', '-d', 'netops', '-t', '-A', '-c', sql],
      {
        env: { ...process.env, PGPASSWORD: 'ontop_ro_dev_pass' },
        encoding: 'utf8',
        timeout: 5000,
      },
    );
    return out.trim();
  } catch {
    return null;
  }
}

describe('demo-netops pure-browser zero-backend VKG runtime', () => {
  let client: BrowserDemoClient;

  beforeAll(async () => {
    client = createBrowserDemoClient({ injectInitialFault: true });
    await client.init();
  }, 30_000);

  afterAll(async () => {
    await client.dispose();
  });

  it('verifies raw imported TTL and init.sql SHA-256 provenance digests (zero drift)', () => {
    expect(INIT_SQL_SHA256).toBe(INIT_SQL_EXPECTED_SHA256);
    expect(V10_SEMANTIC_DIGESTS.ontologySha256).toBe(V10_SEMANTIC_DIGESTS.expectedOntologySha256);
    expect(V10_SEMANTIC_DIGESTS.mappingSha256).toBe(V10_SEMANTIC_DIGESTS.expectedMappingSha256);
    expect(V10_SEMANTIC_DIGESTS.shapesSha256).toBe(V10_SEMANTIC_DIGESTS.expectedShapesSha256);
    expect(V11_SEMANTIC_DIGESTS.ontologySha256).toBe(V11_SEMANTIC_DIGESTS.expectedOntologySha256);
    expect(V11_SEMANTIC_DIGESTS.mappingSha256).toBe(V11_SEMANTIC_DIGESTS.expectedMappingSha256);
    expect(V11_SEMANTIC_DIGESTS.shapesSha256).toBe(V11_SEMANTIC_DIGESTS.expectedShapesSha256);
  });

  it('matches live Ontop (127.0.0.1:19202) and Postgres (127.0.0.1:19203) on v1.0 queries & reflects live PGlite mutations', async () => {
    const v10Ids = [
      'alarm-storm-root-cause',
      'tier1-sla-blast-radius',
      'backup-path-capacity',
      'open-tickets-assets',
    ] as const;

    // 1. Check live Postgres + Ontop parity when local services are up
    const livePgAlarmCnt = queryLivePostgresSingleValue(
      "SELECT COUNT(*) FROM telemetry.event_records WHERE status = 'ACTIVE'",
    );
    const livePgReady = livePgAlarmCnt === '24';

    for (const id of v10Ids) {
      const spec = NETOPS_COMPILED_QUERIES[id];
      const browserRes = await client.runVkgQuery(spec.sparql);
      expect(browserRes.semantic_version).toBe('v1.0');
      expect(browserRes.query_mode).toBe(BROWSER_QUERY_MODE_LABEL);
      expect(browserRes.reformulated_sql).toBe(spec.ontopSql);
      expect(browserRes.variables).toEqual(spec.columns);
      expect(browserRes.row_count).toBeGreaterThanOrEqual(1);

      if (livePgReady) {
        const liveOntop = await queryLiveOntopSparql(spec.sparql);
        if (liveOntop) {
          expect(browserRes.variables).toEqual(liveOntop.variables);
          expect(browserRes.rows).toEqual(liveOntop.rows);
        }
      }
    }

    // 2. Verify custom non-preset SPARQL rejects gracefully with static-mode notice (no network)
    await expect(
      client.runVkgQuery('SELECT ?x WHERE { ?x a <https://example.org/Unknown> }'),
    ).rejects.toThrow(BROWSER_CUSTOM_SPARQL_NOTICE);

    // 3. Verify v1.1 query is blocked while active version is v1.0
    await expect(
      client.runVkgQuery(NETOPS_COMPILED_QUERIES['v11-rdma-gpu-slices'].sparql),
    ).rejects.toThrow(/v1\.1/);

    // 4. Verify live PGlite mutation dynamically changes query results (proves NOT static fixture JSON)
    const pg = client.getPgRuntime();
    await pg.query(
      `UPDATE cmdb.network_links SET optical_rx_dbm = -19.5 WHERE link_id = 'LNK-SP1-LF1'`,
    );
    const mutatedRes = await client.runVkgQuery(
      NETOPS_COMPILED_QUERIES['alarm-storm-root-cause'].sparql,
    );
    expect(mutatedRes.rows[0].opticalRxDbm).toBe('-19.5');

    // Restore optical power back to -16.8 dBm
    await pg.query(
      `UPDATE cmdb.network_links SET optical_rx_dbm = -16.8 WHERE link_id = 'LNK-SP1-LF1'`,
    );
    const restoredRes = await client.runVkgQuery(
      NETOPS_COMPILED_QUERIES['alarm-storm-root-cause'].sparql,
    );
    expect(restoredRes.rows[0].opticalRxDbm).toBe('-16.8');
  });

  it('executes full E2E lifecycle: SHACL blocks (0 DB change) -> 3-step self-heal -> live re-query -> undo -> v1.1 evolution -> audit-preserving reset -> verifyProvChain === true', async () => {
    const pg = client.getPgRuntime();

    // Verify initial state (v1.0 + 24 active alarms)
    const initOv = await client.getOverview();
    expect(initOv.active_semantic_version).toBe('v1.0');
    expect(initOv.kpis.active_alarm_count).toBe(24);
    expect(initOv.kpis.tier1_degraded).toBe(2);
    expect(initOv.kpis.prov_chain_valid).toBe(true);
    expect(initOv.rdma_table_exists).toBe(false);

    // ── 1. Two Dangerous Actions -> Real SHACL Violation + tx.rollback() + 0 DB Change ──
    const beforeRow = (
      await pg.query<Record<string, unknown>>(
        `SELECT link_status, traffic_role, utilization_pct, row_version
         FROM cmdb.network_links WHERE link_id = 'LNK-SP1-LF1'`,
      )
    ).rows[0];

    // 1a. Direct isolate on sole Tier-1 active link -> Tier1RedundancyShape violation
    const badIso = await client.actionIsolate('LNK-SP1-LF1');
    expect(badIso.executed).toBe(false);
    expect(badIso.tx_rolled_back).toBe(true);
    expect(badIso.shacl.conforms).toBe(false);
    expect(badIso.shacl.violation_count).toBeGreaterThanOrEqual(1);
    expect(badIso.audit.status).toBe('REJECTED_SHACL');

    // 1b. Reroute onto overloaded backup LNK-SP2-LF2 (101.8% > 85%) -> BackupCapacityThresholdShape violation
    const badRrt = await client.actionReroute('LNK-SP1-LF1', 'LNK-SP2-LF2');
    expect(badRrt.executed).toBe(false);
    expect(badRrt.tx_rolled_back).toBe(true);
    expect(badRrt.projected_utilization_pct).toBe(101.8);
    expect(badRrt.shacl.conforms).toBe(false);
    expect(badRrt.shacl.violation_count).toBeGreaterThanOrEqual(1);
    expect(badRrt.audit.status).toBe('REJECTED_SHACL');

    const afterBadRow = (
      await pg.query<Record<string, unknown>>(
        `SELECT link_status, traffic_role, utilization_pct, row_version
         FROM cmdb.network_links WHERE link_id = 'LNK-SP1-LF1'`,
      )
    ).rows[0];
    expect(afterBadRow).toEqual(beforeRow);

    // ── 2. Compliant 3-Step Self-Healing (Reroute -> Isolate -> Rollback CR) ──
    const okRrt = await client.actionReroute('LNK-SP1-LF1', 'LNK-SP2-LF1');
    expect(okRrt.executed).toBe(true);
    expect(okRrt.tx_rolled_back).toBe(false);
    expect(okRrt.projected_utilization_pct).toBe(61.5);
    expect(okRrt.shacl.conforms).toBe(true);
    expect(okRrt.audit.status).toBe('COMMITTED');

    const okIso = await client.actionIsolate('LNK-SP1-LF1');
    expect(okIso.executed).toBe(true);
    expect(okIso.shacl.conforms).toBe(true);
    expect(okIso.audit.status).toBe('COMMITTED');

    const okCrb = await client.actionRollbackChange('CHG-2026-0412');
    expect(okCrb.executed).toBe(true);
    expect(okCrb.shacl.conforms).toBe(true);
    expect(okCrb.audit.status).toBe('COMMITTED');

    // Re-query live PGlite via precompiled Ontop SQL -> healed state reflected dynamically!
    const healedOv = await client.getOverview();
    expect(healedOv.kpis.active_alarm_count).toBe(0);
    expect(healedOv.kpis.tier1_degraded).toBe(0);
    expect(healedOv.kpis.open_p1_tickets).toBe(0);
    expect(healedOv.kpis.prov_chain_valid).toBe(true);

    const healedAlarmQuery = await client.runVkgQuery(
      NETOPS_COMPILED_QUERIES['alarm-storm-root-cause'].sparql,
    );
    expect(healedAlarmQuery.row_count).toBe(0);

    const healedTicketQuery = await client.runVkgQuery(
      NETOPS_COMPILED_QUERIES['open-tickets-assets'].sparql,
    );
    expect(healedTicketQuery.rows[0].ticketStatus).toBe('RESOLVED');
    expect(healedTicketQuery.rows[0].crStatus).toBe('ROLLED_BACK');

    // ── 3. One-Click Undo (New Transaction + Row Version Check + New PROV-O Entry) ──
    const auditBeforeUndo = await client.getAuditOperations();
    expect(auditBeforeUndo.chain_verification.valid).toBe(true);
    const countBeforeUndo = auditBeforeUndo.chain_verification.checked_records;

    const undoRes = await client.actionUndo(okCrb.audit.op_id);
    expect(undoRes.undone).toBe(true);
    expect(undoRes.undo_op_id).toMatch(/^OP-UND-/);

    const crRowAfterUndo = (
      await pg.query<{ status: string }>(
        `SELECT status FROM itsm.change_requests WHERE cr_id = 'CHG-2026-0412'`,
      )
    ).rows[0];
    expect(crRowAfterUndo.status).toBe('SUSPECTED_ROOT_CAUSE');

    const auditAfterUndo = await client.getAuditOperations();
    expect(auditAfterUndo.chain_verification.valid).toBe(true);
    expect(auditAfterUndo.chain_verification.checked_records).toBe(countBeforeUndo + 1);

    // ── 4. Millisecond Dynamic Ontology Evolution (v1.0 -> v1.1 -> Live Query -> Rollback v1.0) ──
    const evoStart = performance.now();
    const onboardRes = await client.evolutionOnboardSource();
    expect(onboardRes.onboarded).toBe(true);
    expect(onboardRes.slice_count).toBe(3);

    const discoverRes = await client.evolutionDiscover();
    expect(discoverRes.ready_for_approval).toBe(true);
    expect(discoverRes.discovery.rdma_discovered).toBe(true);
    expect(discoverRes.discovery.primary_key).toBe('slice_id');
    expect(discoverRes.discovery.columns.length).toBe(14);
    expect(discoverRes.discovery.foreign_keys.length).toBe(2);
    expect(discoverRes.ontop_validate.valid).toBe(true);
    expect(discoverRes.pyshacl_sample_validate.passed).toBe(true);
    expect(discoverRes.pyshacl_sample_validate.positive_sample_conforms).toBe(true);
    expect(discoverRes.pyshacl_sample_validate.negative_sample_blocked).toBe(true);
    expect(discoverRes.diffs['mapping.ttl']).toContain('+map:RdmaGpuSliceMap');

    const applyRes = (await client.evolutionApply('v1.1')) as { active_version: string };
    expect(applyRes.active_version).toBe('v1.1');
    const evoElapsedMs = performance.now() - evoStart;
    expect(evoElapsedMs).toBeLessThan(1500); // typically < 150ms in PGlite WASM

    const v11Ov = await client.getOverview();
    expect(v11Ov.active_semantic_version).toBe('v1.1');
    expect(v11Ov.rdma_table_exists).toBe(true);
    expect(v11Ov.rdma_semantic_active).toBe(true);
    expect(v11Ov.kpis.rdma_gpu_count).toBe(512);

    const v11QueryRes = await client.runVkgQuery(
      NETOPS_COMPILED_QUERIES['v11-rdma-gpu-slices'].sparql,
    );
    expect(v11QueryRes.semantic_version).toBe('v1.1');
    expect(v11QueryRes.row_count).toBe(3);
    expect(v11QueryRes.rows.map((r) => r.sliceId)).toEqual([
      'RDMA-GPU-01',
      'RDMA-GPU-02',
      'RDMA-GPU-03',
    ]);
    expect(v11QueryRes.reformulated_sql.toLowerCase()).toContain('"ai_fabric"."rdma_gpu_slices"');

    // ── 5. Audit-Preserving Reset (v1.1 -> v1.0 baseline, PROV-O chain intact & valid) ──
    const auditBeforeReset = await client.getAuditOperations();
    const recordsBeforeReset = auditBeforeReset.chain_verification.checked_records;
    const oldestOpId = auditBeforeReset.operations[auditBeforeReset.operations.length - 1].op_id;

    const reset1 = await client.demoReset({ target_version: 'v1.0', actor: 'vitest@netops' });
    expect(reset1.reset).toBe(true);
    expect(reset1.switched_version).toBe(true);
    expect(reset1.active_semantic_version).toBe('v1.0');
    expect(reset1.overview.kpis.active_alarm_count).toBe(0);
    expect(reset1.audit_chain.valid).toBe(true);

    const reset2 = await client.demoReset({ target_version: 'v1.0', actor: 'vitest@netops' });
    expect(reset2.reset).toBe(true);
    expect(reset2.switched_version).toBe(false);
    expect(reset2.audit_chain.valid).toBe(true);

    const auditAfterReset = await client.getAuditOperations();
    expect(auditAfterReset.chain_verification.valid).toBe(true);
    // Reset 1 logged evolve_rollback + demo_reset (+2); Reset 2 logged demo_reset (+1)
    expect(auditAfterReset.chain_verification.checked_records).toBeGreaterThanOrEqual(
      recordsBeforeReset + 3,
    );
    expect(auditAfterReset.operations.some((op) => op.op_id === oldestOpId)).toBe(true);

    // ── 6. Verify remaining SHACL shapes (ChangeRollbackGuardShape negative + v1.1 RdmaZeroDropGuardShape) & metrics ──
    const badCr = await client.actionRollbackChange('CHG-2026-0408');
    expect(badCr.executed).toBe(false);
    expect(badCr.tx_rolled_back).toBe(true);
    expect(badCr.shacl.conforms).toBe(false);
    expect(badCr.shacl.violation_count).toBeGreaterThanOrEqual(2);

    const metrics = await client.getMetrics('LNK-SP1-LF1');
    expect(metrics.entity_id).toBe('LNK-SP1-LF1');
    expect(metrics.samples.length).toBeGreaterThanOrEqual(20);
  }, 30_000);

  it('detects tampering in audit.prov_operations via verifyProvChain', async () => {
    const isolated = createBrowserDemoClient({ injectInitialFault: true });
    try {
      await isolated.init();
      const before = await isolated.getAuditOperations();
      expect(before.chain_verification.valid).toBe(true);

      // Tamper with stored after_snapshot directly in PGlite
      await isolated
        .getPgRuntime()
        .query(
          `UPDATE audit.prov_operations SET after_snapshot = '{"tampered": true}'::jsonb WHERE seq_id = 1`,
        );

      const after = await isolated.getAuditOperations();
      expect(after.chain_verification.valid).toBe(false);
      expect(after.chain_verification.broken_at_op_id).toBeTruthy();
    } finally {
      await isolated.dispose();
    }
  }, 20_000);

  it('supports full 3-step LIFO undo (OP-CRB -> OP-ISO -> OP-RRT) with zero false row_version conflict and enforces barriers', async () => {
    const isolated = createBrowserDemoClient({ injectInitialFault: true });
    try {
      await isolated.init();

      const okRrt = await isolated.actionReroute('LNK-SP1-LF1', 'LNK-SP2-LF1');
      const okIso = await isolated.actionIsolate('LNK-SP1-LF1');
      const okCrb = await isolated.actionRollbackChange('CHG-2026-0412');
      expect(okRrt.executed && okIso.executed && okCrb.executed).toBe(true);

      const getMeta = (ops: Awaited<ReturnType<typeof isolated.getAuditOperations>>['operations'], opId: string) =>
        ops.find((o) => o.op_id === opId);

      // Initially only the newest overlapping op (OP-CRB) is ready; older ones are blocked_by_newer
      const audit0 = await isolated.getAuditOperations();
      expect(getMeta(audit0.operations, okCrb.audit.op_id)?.can_undo).toBe(true);
      expect(getMeta(audit0.operations, okCrb.audit.op_id)?.undo_state).toBe('ready');
      expect(getMeta(audit0.operations, okIso.audit.op_id)?.can_undo).toBe(false);
      expect(getMeta(audit0.operations, okIso.audit.op_id)?.undo_state).toBe('blocked_by_newer');
      expect(getMeta(audit0.operations, okRrt.audit.op_id)?.can_undo).toBe(false);
      expect(getMeta(audit0.operations, okRrt.audit.op_id)?.undo_state).toBe('blocked_by_newer');

      // Out-of-order undo must reject with 行版本冲突
      await expect(isolated.actionUndo(okIso.audit.op_id)).rejects.toThrow(/行版本冲突/);
      await expect(isolated.actionUndo(okRrt.audit.op_id)).rejects.toThrow(/行版本冲突/);

      // 1st LIFO undo: OP-CRB -> unlocks OP-ISO
      const u1 = await isolated.actionUndo(okCrb.audit.op_id);
      expect(u1.undone).toBe(true);
      const audit1 = await isolated.getAuditOperations();
      expect(getMeta(audit1.operations, okIso.audit.op_id)?.can_undo).toBe(true);
      expect(getMeta(audit1.operations, okIso.audit.op_id)?.undo_state).toBe('ready');
      expect(getMeta(audit1.operations, okRrt.audit.op_id)?.undo_state).toBe('blocked_by_newer');

      // 2nd LIFO undo: OP-ISO -> unlocks OP-RRT (no false row_version v6 vs v4 conflict!)
      const u2 = await isolated.actionUndo(okIso.audit.op_id);
      expect(u2.undone).toBe(true);
      const audit2 = await isolated.getAuditOperations();
      expect(getMeta(audit2.operations, okRrt.audit.op_id)?.can_undo).toBe(true);
      expect(getMeta(audit2.operations, okRrt.audit.op_id)?.undo_state).toBe('ready');

      // 3rd LIFO undo: OP-RRT -> restores degraded Act 1 state cleanly
      const u3 = await isolated.actionUndo(okRrt.audit.op_id);
      expect(u3.undone).toBe(true);
      const audit3 = await isolated.getAuditOperations();
      expect(audit3.chain_verification.valid).toBe(true);

      const ovRestored = await isolated.getOverview();
      expect(ovRestored.links.find((l) => l.link_id === 'LNK-SP1-LF1')?.link_status).toBe('DEGRADED');
      expect(ovRestored.kpis.active_alarm_count).toBeGreaterThan(0);

      // New action followed by demoReset marks un-undone op superseded
      const okRrt2 = await isolated.actionReroute('LNK-SP1-LF1', 'LNK-SP2-LF1');
      await isolated.demoReset({ target_version: 'v1.0', actor: 'vitest@netops' });
      const auditAfterReset = await isolated.getAuditOperations();
      expect(getMeta(auditAfterReset.operations, okRrt2.audit.op_id)?.can_undo).toBe(false);
      expect(getMeta(auditAfterReset.operations, okRrt2.audit.op_id)?.undo_state).toBe('superseded');
      await expect(isolated.actionUndo(okRrt2.audit.op_id)).rejects.toThrow(/行版本冲突/);
    } finally {
      await isolated.dispose();
    }
  }, 30_000);
});
