import { afterEach, describe, expect, it } from 'vitest';
import {
  GENESIS_HASH,
  buildProvEntry,
  createPgRuntime,
  createSemanticCatalog,
  runShaclSelfTest,
  sha256Hex,
  validateShaclTurtle,
  verifyProvChain,
  type PgRuntime,
  type PgTransaction,
  type ProvAuditEntry,
  type SemanticVersionBundle,
} from '../src/index';

const runtimes: PgRuntime[] = [];

afterEach(async () => {
  while (runtimes.length > 0) {
    await runtimes.pop()!.close();
  }
});

const INITIAL_DDL = `
CREATE SCHEMA scada;
CREATE SCHEMA audit;

CREATE TABLE scada.buses (
  bus_id TEXT PRIMARY KEY,
  bus_name TEXT NOT NULL,
  tier INTEGER NOT NULL,
  energized BOOLEAN NOT NULL,
  vm_pu DOUBLE PRECISION NOT NULL
);

CREATE TABLE scada.tie_switches (
  switch_id TEXT PRIMARY KEY,
  from_bus TEXT NOT NULL REFERENCES scada.buses(bus_id),
  to_bus TEXT NOT NULL REFERENCES scada.buses(bus_id),
  state TEXT NOT NULL,
  loading_pct DOUBLE PRECISION NOT NULL
);

CREATE TABLE audit.prov_entries (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  timestamp TEXT NOT NULL,
  action_type TEXT NOT NULL,
  actor TEXT NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL,
  before_state JSONB NOT NULL,
  after_state JSONB NOT NULL,
  shacl_report JSONB,
  semantic_version TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL,
  rolled_back_entry_id TEXT,
  metadata JSONB
);
`;

const INITIAL_SEED = `
INSERT INTO scada.buses (bus_id, bus_name, tier, energized, vm_pu) VALUES
  ('BUS-SRC', 'Main Substation 10kV', 1, TRUE, 1.00),
  ('BUS-HOSP', 'City Central Hospital', 1, FALSE, 0.00),
  ('BUS-PARK', 'Commercial Park', 3, TRUE, 0.98);

INSERT INTO scada.tie_switches (switch_id, from_bus, to_bus, state, loading_pct) VALUES
  ('SW-TIE-1', 'BUS-SRC', 'BUS-HOSP', 'OPEN', 45.0);
`;

const V11_EVOLUTION_DDL_AND_SEED = `
CREATE SCHEMA IF NOT EXISTS v2g;
CREATE TABLE v2g.ev_charging_hubs (
  hub_id TEXT PRIMARY KEY,
  bus_id TEXT NOT NULL REFERENCES scada.buses(bus_id),
  soc_percent DOUBLE PRECISION NOT NULL,
  max_discharge_mw DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL
);

INSERT INTO v2g.ev_charging_hubs (hub_id, bus_id, soc_percent, max_discharge_mw, status) VALUES
  ('V2G-HUB-01', 'BUS-HOSP', 82.0, 2.5, 'ONLINE'),
  ('V2G-HUB-02', 'BUS-PARK', 15.0, 1.8, 'ONLINE');
`;

const V10_SHAPES = `
@prefix sh:   <http://www.w3.org/ns/shacl#> .
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
@prefix grid: <http://vkg.demo/grid#> .

grid:TieSwitchActionShape a sh:NodeShape ;
  sh:targetClass grid:TieSwitchEvaluation ;
  sh:property [
    sh:path grid:simulatedMaxLoadingPercent ;
    sh:maxInclusive 85.0 ;
    sh:severity sh:Violation ;
    sh:message "安全护栏拦截：联络开关合环负载率超过 85.0% 红线。"@zh ;
  ] ;
  sh:property [
    sh:path grid:simulatedMinCriticalBusVmPu ;
    sh:minInclusive 0.93 ;
    sh:severity sh:Violation ;
    sh:message "安全护栏拦截：关键母线电压低于 0.93 p.u. 下限。"@zh ;
  ] .
`;

const V11_SHAPES = `${V10_SHAPES}
grid:V2GDischargeActionShape a sh:NodeShape ;
  sh:targetClass grid:V2GDischargeEvaluation ;
  sh:property [
    sh:path grid:hubSocPercent ;
    sh:minInclusive 20.0 ;
    sh:severity sh:Violation ;
    sh:message "v1.1 护栏拦截：V2G 站点电池 SOC 低于 20.0% 保护下限。"@zh ;
  ] ;
  sh:property [
    sh:path grid:hubStatus ;
    sh:hasValue "ONLINE" ;
    sh:severity sh:Violation ;
    sh:message "v1.1 护栏拦截：V2G 站点未并网在线。"@zh ;
  ] .
`;

interface RawAuditRow {
  seq: number;
  id: string;
  timestamp: string;
  action_type: string;
  actor: string;
  status: ProvAuditEntry['status'];
  summary: string;
  before_state: unknown;
  after_state: unknown;
  shacl_report: ProvAuditEntry['shaclReport'] | null;
  semantic_version: string;
  prev_hash: string;
  entry_hash: string;
  rolled_back_entry_id: string | null;
  metadata: Record<string, unknown> | null;
}

async function insertAuditRow(
  executor: PgTransaction | PgRuntime,
  entry: ProvAuditEntry,
): Promise<void> {
  await executor.query(
    `
      INSERT INTO audit.prov_entries (
        seq, id, timestamp, action_type, actor, status, summary,
        before_state, after_state, shacl_report, semantic_version,
        prev_hash, entry_hash, rolled_back_entry_id, metadata
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8::jsonb, $9::jsonb, $10::jsonb, $11,
        $12, $13, $14, $15::jsonb
      )
    `,
    [
      entry.seq,
      entry.id,
      entry.timestamp,
      entry.actionType,
      entry.actor,
      entry.status,
      entry.summary,
      JSON.stringify(entry.beforeState),
      JSON.stringify(entry.afterState),
      entry.shaclReport ? JSON.stringify(entry.shaclReport) : null,
      entry.semanticVersion,
      entry.prevHash,
      entry.entryHash,
      entry.rolledBackEntryId ?? null,
      entry.metadata ? JSON.stringify(entry.metadata) : null,
    ],
  );
}

async function loadAuditChain(pg: PgRuntime): Promise<ProvAuditEntry[]> {
  const res = await pg.query<RawAuditRow>(
    `SELECT * FROM audit.prov_entries ORDER BY seq ASC`,
  );
  return res.rows.map((row) => ({
    id: row.id,
    seq: Number(row.seq),
    timestamp: row.timestamp,
    actionType: row.action_type,
    actor: row.actor,
    status: row.status,
    summary: row.summary,
    beforeState: row.before_state,
    afterState: row.after_state,
    ...(row.shacl_report ? { shaclReport: row.shacl_report } : {}),
    semanticVersion: row.semantic_version,
    prevHash: row.prev_hash,
    entryHash: row.entry_hash,
    ...(row.rolled_back_entry_id
      ? { rolledBackEntryId: row.rolled_back_entry_id }
      : {}),
    ...(row.metadata ? { metadata: row.metadata } : {}),
  }));
}

function createBundles(): SemanticVersionBundle[] {
  const ont10 = '@prefix grid: <http://vkg.demo/grid#> .';
  const map10 = '# Ontop v1.0 mapping';
  const ont11 = '@prefix grid: <http://vkg.demo/grid#> . grid:V2GHub a <http://www.w3.org/2002/07/owl#Class> .';
  const map11 = '# Ontop v1.1 mapping (+ v2g.ev_charging_hubs)';

  const qTieSwitchStatus = {
    id: 'q_tie_switch_status',
    title: 'Tie Switch & Hospital Bus Status',
    description: 'Live SCADA view of tie switch and hospital energization',
    minVersion: 'v1.0',
    sparql:
      'SELECT ?switchId ?state ?loadingPct ?hospEnergized ?hospVmPu WHERE { ?s grid:switchId ?switchId ; grid:state ?state ; grid:loadingPct ?loadingPct ; grid:toBus ?b . ?b grid:energized ?hospEnergized ; grid:vmPu ?hospVmPu . }',
    ontopSql: `
      SELECT s.switch_id, s.state, s.loading_pct, b.energized AS hosp_energized, b.vm_pu AS hosp_vm_pu
      FROM scada.tie_switches s
      JOIN scada.buses b ON b.bus_id = s.to_bus
      ORDER BY s.switch_id
    `.trim(),
    executedSql: `
      SELECT s.switch_id, s.state, s.loading_pct, b.energized AS hosp_energized, b.vm_pu AS hosp_vm_pu
      FROM scada.tie_switches s
      JOIN scada.buses b ON b.bus_id = s.to_bus
      ORDER BY s.switch_id
    `.trim(),
    columns: [
      'switch_id',
      'state',
      'loading_pct',
      'hosp_energized',
      'hosp_vm_pu',
    ],
  };

  const qV2gHubs = {
    id: 'q_v2g_hubs',
    title: 'Online V2G Hubs (v1.1)',
    description: 'Queries evolved v2g.ev_charging_hubs joined with scada.buses',
    minVersion: 'v1.1',
    sparql:
      'SELECT ?hubId ?busName ?socPct ?status WHERE { ?h a grid:V2GHub ; grid:hubId ?hubId ; grid:socPct ?socPct ; grid:status ?status ; grid:connectedBus/grid:name ?busName . }',
    ontopSql: `
      SELECT h.hub_id, b.bus_name, h.soc_percent, h.status
      FROM v2g.ev_charging_hubs h
      JOIN scada.buses b ON b.bus_id = h.bus_id
      ORDER BY h.hub_id
    `.trim(),
    executedSql: `
      SELECT h.hub_id, b.bus_name, h.soc_percent, h.status
      FROM v2g.ev_charging_hubs h
      JOIN scada.buses b ON b.bus_id = h.bus_id
      ORDER BY h.hub_id
    `.trim(),
    columns: ['hub_id', 'bus_name', 'soc_percent', 'status'],
  };

  return [
    {
      version: 'v1.0',
      label: 'Grid CIM v1.0',
      ontologyTurtle: ont10,
      mappingTurtle: map10,
      shaclTurtle: V10_SHAPES,
      ontologySha256: sha256Hex(ont10),
      mappingSha256: sha256Hex(map10),
      ontopVersion: '5.2.1',
      validatedAt: '2026-12-02T00:00:00Z',
      queries: {
        q_tie_switch_status: qTieSwitchStatus,
      },
    },
    {
      version: 'v1.1',
      label: 'Grid CIM + V2G v1.1',
      ontologyTurtle: ont11,
      mappingTurtle: map11,
      shaclTurtle: V11_SHAPES,
      ontologySha256: sha256Hex(ont11),
      mappingSha256: sha256Hex(map11),
      ontopVersion: '5.2.1',
      validatedAt: '2026-12-02T00:15:00Z',
      queries: {
        q_tie_switch_status: qTieSwitchStatus,
        q_v2g_hubs: qV2gHubs,
      },
    },
  ];
}

describe('End-to-End Browser VKG Closed Loop', () => {
  it('executes full lifecycle: init -> v1.0 query -> SHACL reject+rollback -> SHACL pass+commit+audit -> undo -> v1.1 introspect+selftest+hotswitch -> reset preserving audit chain', async () => {
    const pg = createPgRuntime({
      ddlSql: INITIAL_DDL,
      seedSql: INITIAL_SEED,
    });
    runtimes.push(pg);
    await pg.init();

    const catalog = createSemanticCatalog(createBundles(), 'v1.0');
    let headHash = GENESIS_HASH;
    let seq = 0;

    // -------------------------------------------------------------------------
    // Step 1: Live v1.0 preset query
    // -------------------------------------------------------------------------
    const initialView = await catalog.executePresetQuery<{
      switch_id: string;
      state: string;
      loading_pct: number;
      hosp_energized: boolean;
      hosp_vm_pu: number;
    }>(pg, 'q_tie_switch_status');

    expect(initialView.semanticVersion).toBe('v1.0');
    expect(initialView.rows[0]).toEqual({
      switch_id: 'SW-TIE-1',
      state: 'OPEN',
      loading_pct: 45.0,
      hosp_energized: false,
      hosp_vm_pu: 0.0,
    });

    // v1.1 query is rejected while on v1.0
    await expect(
      catalog.executePresetQuery(pg, 'q_v2g_hubs'),
    ).rejects.toThrow('not supported in active semantic version "v1.0"');

    // -------------------------------------------------------------------------
    // Step 2: Violating action -> SHACL blocks -> PGlite transaction rolls back
    // -------------------------------------------------------------------------
    const rejectedReport = await pg.runTransaction(async (tx) => {
      await tx.query(
        `UPDATE scada.tie_switches SET state = 'CLOSED', loading_pct = 94.5 WHERE switch_id = 'SW-TIE-1'`,
      );
      await tx.query(
        `UPDATE scada.buses SET energized = TRUE, vm_pu = 0.89 WHERE bus_id = 'BUS-HOSP'`,
      );

      const candidateData = `
        @prefix grid: <http://vkg.demo/grid#> .
        @prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
        grid:eval_violate a grid:TieSwitchEvaluation ;
          grid:simulatedMaxLoadingPercent "94.5"^^xsd:double ;
          grid:simulatedMinCriticalBusVmPu "0.89"^^xsd:double .
      `;
      const shaclReport = await validateShaclTurtle({
        shapesTurtle: catalog.getActiveBundle().shaclTurtle,
        dataTurtle: candidateData,
        failOnWarning: true,
      });

      expect(shaclReport.blocked).toBe(true);
      expect(shaclReport.violationCount).toBe(2);

      // True DB rollback before returning.
      await tx.rollback();
      return shaclReport;
    });

    // Confirm zero mutation after rollback.
    const afterRejectView = await catalog.executePresetQuery(
      pg,
      'q_tie_switch_status',
    );
    expect(afterRejectView.rows[0]).toEqual(initialView.rows[0]);

    // Record rejected audit entry in its own transaction so the rejection is tamper-evidently logged.
    const rejectAudit = buildProvEntry(headHash, {
      id: 'prov-reject-1',
      seq: ++seq,
      timestamp: '2026-12-02T01:00:00.000Z',
      actionType: 'close_tie_switch',
      actor: 'dispatcher-01',
      status: 'rejected',
      summary: 'Blocked direct tie-switch close due to 94.5% overload and 0.89 p.u. undervoltage',
      beforeState: initialView.rows[0],
      afterState: initialView.rows[0],
      shaclReport: rejectedReport,
      semanticVersion: catalog.getActiveVersion(),
    });
    await pg.runTransaction(async (tx) => {
      await insertAuditRow(tx, rejectAudit);
    });
    headHash = rejectAudit.entryHash;

    // -------------------------------------------------------------------------
    // Step 3: Compliant action -> SHACL passes -> same-tx business + audit commit
    // -------------------------------------------------------------------------
    const committedBeforeState = initialView.rows[0];
    const committedAfterState = {
      switch_id: 'SW-TIE-1',
      state: 'CLOSED',
      loading_pct: 74.2,
      hosp_energized: true,
      hosp_vm_pu: 0.97,
    };

    const commitAudit = await pg.runTransaction(async (tx) => {
      await tx.query(
        `UPDATE scada.tie_switches SET state = 'CLOSED', loading_pct = 74.2 WHERE switch_id = 'SW-TIE-1'`,
      );
      await tx.query(
        `UPDATE scada.buses SET energized = TRUE, vm_pu = 0.97 WHERE bus_id = 'BUS-HOSP'`,
      );

      const candidateData = `
        @prefix grid: <http://vkg.demo/grid#> .
        @prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
        grid:eval_safe a grid:TieSwitchEvaluation ;
          grid:simulatedMaxLoadingPercent "74.2"^^xsd:double ;
          grid:simulatedMinCriticalBusVmPu "0.97"^^xsd:double .
      `;
      const shaclReport = await validateShaclTurtle({
        shapesTurtle: catalog.getActiveBundle().shaclTurtle,
        dataTurtle: candidateData,
        failOnWarning: true,
      });

      expect(shaclReport.blocked).toBe(false);
      expect(shaclReport.conforms).toBe(true);

      const entry = buildProvEntry(headHash, {
        id: 'prov-commit-2',
        seq: ++seq,
        timestamp: '2026-12-02T01:01:00.000Z',
        actionType: 'close_tie_switch',
        actor: 'dispatcher-01',
        status: 'committed',
        summary: 'Closed SW-TIE-1 safely at 74.2% loading; Hospital Bus energized at 0.97 p.u.',
        beforeState: committedBeforeState,
        afterState: committedAfterState,
        shaclReport,
        semanticVersion: catalog.getActiveVersion(),
      });

      // Same PostgreSQL transaction commits business writes AND PROV-O audit row.
      await insertAuditRow(tx, entry);
      return entry;
    });
    headHash = commitAudit.entryHash;

    // Live query immediately reflects committed DB state.
    const afterCommitView = await catalog.executePresetQuery(
      pg,
      'q_tie_switch_status',
    );
    expect(afterCommitView.rows[0]).toEqual(committedAfterState);

    // -------------------------------------------------------------------------
    // Step 4: One-click undo (new transaction restoring state + new audit entry)
    // -------------------------------------------------------------------------
    const undoAudit = await pg.runTransaction(async (tx) => {
      await tx.query(
        `UPDATE scada.tie_switches SET state = $1, loading_pct = $2 WHERE switch_id = 'SW-TIE-1'`,
        [committedBeforeState.state, committedBeforeState.loading_pct],
      );
      await tx.query(
        `UPDATE scada.buses SET energized = $1, vm_pu = $2 WHERE bus_id = 'BUS-HOSP'`,
        [
          committedBeforeState.hosp_energized,
          committedBeforeState.hosp_vm_pu,
        ],
      );

      const entry = buildProvEntry(headHash, {
        id: 'prov-undo-3',
        seq: ++seq,
        timestamp: '2026-12-02T01:02:00.000Z',
        actionType: 'rollback_action',
        actor: 'dispatcher-01',
        status: 'rolled_back',
        summary: 'Reverted tie-switch close prov-commit-2 back to OPEN',
        beforeState: committedAfterState,
        afterState: committedBeforeState,
        semanticVersion: catalog.getActiveVersion(),
        rolledBackEntryId: commitAudit.id,
      });

      await insertAuditRow(tx, entry);
      return entry;
    });
    headHash = undoAudit.entryHash;

    const afterUndoView = await catalog.executePresetQuery(
      pg,
      'q_tie_switch_status',
    );
    expect(afterUndoView.rows[0]).toEqual(committedBeforeState);

    // -------------------------------------------------------------------------
    // Step 5: Online schema evolution -> introspect v2g -> SHACL self-test -> hot-switch v1.1
    // -------------------------------------------------------------------------
    await pg.runExclusive(async () => {
      await pg.exec(V11_EVOLUTION_DDL_AND_SEED);

      const discovered = await pg.introspectSchema('v2g');
      expect(discovered.tables).toHaveLength(1);
      expect(discovered.tables[0].name).toBe('ev_charging_hubs');
      expect(discovered.tables[0].foreignKeys[0]).toMatchObject({
        columnName: 'bus_id',
        referencedSchema: 'scada',
        referencedTable: 'buses',
        referencedColumn: 'bus_id',
      });

      const v11Bundle = catalog.getBundle('v1.1')!;
      const selfTest = await runShaclSelfTest({
        shapesTurtle: v11Bundle.shaclTurtle,
        positiveTurtle: `
          @prefix grid: <http://vkg.demo/grid#> .
          @prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
          grid:v2g_pos a grid:V2GDischargeEvaluation ;
            grid:hubSocPercent "82.0"^^xsd:double ;
            grid:hubStatus "ONLINE" .
        `,
        negativeTurtle: `
          @prefix grid: <http://vkg.demo/grid#> .
          @prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
          grid:v2g_neg a grid:V2GDischargeEvaluation ;
            grid:hubSocPercent "15.0"^^xsd:double ;
            grid:hubStatus "ONLINE" .
        `,
        failOnWarning: true,
      });
      expect(selfTest.passed).toBe(true);
      expect(selfTest.positivePassed).toBe(true);
      expect(selfTest.negativeCaught).toBe(true);

      catalog.switchVersion('v1.1');

      const evolveAudit = buildProvEntry(headHash, {
        id: 'prov-evolve-4',
        seq: ++seq,
        timestamp: '2026-12-02T01:03:00.000Z',
        actionType: 'evolve_ontology_v1_1',
        actor: 'ontology-architect',
        status: 'evolved',
        summary: 'Discovered v2g.ev_charging_hubs, passed SHACL self-test, hot-switched to v1.1',
        beforeState: { semanticVersion: 'v1.0' },
        afterState: {
          semanticVersion: 'v1.1',
          discoveredTables: discovered.tables.map((t) => `${t.schema}.${t.name}`),
        },
        semanticVersion: 'v1.1',
      });

      await pg.runTransaction(
        async (tx) => {
          await insertAuditRow(tx, evolveAudit);
        },
        { useLock: false },
      );
      headHash = evolveAudit.entryHash;
    });

    // v1.1 exclusive preset query now hits live v2g.ev_charging_hubs!
    const v2gView = await catalog.executePresetQuery<{
      hub_id: string;
      bus_name: string;
      soc_percent: number;
      status: string;
    }>(pg, 'q_v2g_hubs');

    expect(v2gView.semanticVersion).toBe('v1.1');
    expect(v2gView.rows).toEqual([
      {
        hub_id: 'V2G-HUB-01',
        bus_name: 'City Central Hospital',
        soc_percent: 82.0,
        status: 'ONLINE',
      },
      {
        hub_id: 'V2G-HUB-02',
        bus_name: 'Commercial Park',
        soc_percent: 15.0,
        status: 'ONLINE',
      },
    ]);

    // -------------------------------------------------------------------------
    // Step 6: Reset demo state while PRESERVING audit chain & verifying integrity
    // -------------------------------------------------------------------------
    await pg.runTransaction(async (tx) => {
      await tx.exec(`
        DROP SCHEMA IF EXISTS v2g CASCADE;
        TRUNCATE TABLE scada.tie_switches, scada.buses;
      `);
      await tx.exec(INITIAL_SEED);

      catalog.switchVersion('v1.0');

      const resetAudit = buildProvEntry(headHash, {
        id: 'prov-reset-5',
        seq: ++seq,
        timestamp: '2026-12-02T01:04:00.000Z',
        actionType: 'reset_demo_preserve_audit',
        actor: 'dispatcher-01',
        status: 'reset',
        summary: 'Reset SCADA tables & semantic version to v1.0 while preserving PROV-O audit chain',
        beforeState: { semanticVersion: 'v1.1' },
        afterState: { semanticVersion: 'v1.0', busCount: 3 },
        semanticVersion: 'v1.0',
      });

      await insertAuditRow(tx, resetAudit);
      headHash = resetAudit.entryHash;
    });

    // Verify business state is cleanly restored to v1.0 baseline.
    expect(catalog.getActiveVersion()).toBe('v1.0');
    const postResetView = await catalog.executePresetQuery(
      pg,
      'q_tie_switch_status',
    );
    expect(postResetView.rows[0]).toEqual(initialView.rows[0]);
    expect((await pg.introspectSchema('v2g')).tables).toEqual([]);

    // Verify full persisted PROV-O audit chain from PostgreSQL JSONB passes cryptographic verification!
    const persistedChain = await loadAuditChain(pg);
    expect(persistedChain.map((e) => e.status)).toEqual([
      'rejected',
      'committed',
      'rolled_back',
      'evolved',
      'reset',
    ]);

    const verification = verifyProvChain(persistedChain);
    expect(verification).toEqual({
      valid: true,
      length: 5,
      brokenAt: null,
      headHash,
    });
  });
});
