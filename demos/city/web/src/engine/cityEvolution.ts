/**
 * Single-transaction online ontology evolution (`v1.0 <-> v1.1`) for `demos/city`.
 *
 * Introduces `hydro_ext.flood_sensors` & `hydro_ext.flood_readings` (`city:FloodSensor`),
 * runs candidate SQL & dual positive/negative W3C SHACL self-tests inside a single
 * PGlite transaction under `pg.runExclusive`, records a SHA-256 PROV-O evolution entry,
 * and switches the active semantic version ONLY after commit succeeds.
 */
import type { PgRuntime, SchemaIntrospection } from 'vkg-browser-runtime/pgRuntime';
import type { ProvChainVerification } from 'vkg-browser-runtime/provChain';
import { runShaclSelfTest, type ShaclSelfTestResult } from 'vkg-browser-runtime/shaclRuntime';
import { appendProvRecordInTx, insertEntityNoteInTx, listProvRecords, type CityProvRecord } from './cityProv';
import { CITY_V11_HYDRO_EXT_DDL_SQL } from './citySchema';
import { buildV11FloodSensorSeedSql } from './citySeeder';
import {
  CITY_SEMANTIC_BUNDLES,
  V11_SHACL_SELF_TEST_GRAPHS,
  type SemanticVersionId,
} from './semanticBundles';

export interface EvolutionStepStatus {
  id: string;
  labelZh: string;
  labelEn: string;
  passed: boolean;
  detail: string;
}

export interface CityEvolutionResult {
  activeVersion: SemanticVersionId;
  stateRevision: number;
  rolledBack: boolean;
  steps: EvolutionStepStatus[];
  introspection: SchemaIntrospection | null;
  shaclSelfTest: ShaclSelfTestResult | null;
  auditRecord: CityProvRecord | null;
  chainVerification: ProvChainVerification;
  messageZh: string;
  messageEn: string;
}

export function createCityEvolutionEngine(
  pg: PgRuntime,
  onVersionCommitted: (nextVersion: SemanticVersionId) => void,
) {
  async function evolveToV11(
    simTime: number,
    options: { simulateFailure?: boolean; actor?: string } = {},
  ): Promise<CityEvolutionResult> {
    const actor = options.actor ?? 'Ontology Steward';
    const steps: EvolutionStepStatus[] = [];

    return pg.runExclusive(async () => {
      try {
        const txResult = await pg.runTransaction<{
          nextRevision: number;
          shaclSelfTest: ShaclSelfTestResult;
          auditRecord: CityProvRecord;
          sensorCount: number;
        }>(
        async (tx) => {
          const revRes = await tx.query<{ value: string }>(
            "SELECT value FROM audit.runtime_meta WHERE key = 'state_revision'",
          );
          const curVerRes = await tx.query<{ value: string }>(
            "SELECT value FROM audit.runtime_meta WHERE key = 'active_version'",
          );
          const prevVersion = curVerRes.rows[0]?.value ?? 'v1.0';
          const prevRevision = Number(revRes.rows[0]?.value ?? 1);

          // 1. Idempotent DDL for hydro_ext
          await tx.exec(CITY_V11_HYDRO_EXT_DDL_SQL);
          steps.push({
            id: 'ddl',
            labelZh: '1. 校验 hydro_ext 表结构',
            labelEn: '1. Verify hydro_ext tables',
            passed: true,
            detail: 'hydro_ext.flood_sensors, hydro_ext.flood_readings',
          });

          // 2. Idempotent seed data insertion
          for (const seedSql of buildV11FloodSensorSeedSql()) {
            await tx.exec(seedSql);
          }
          // FS-01 has the same calibration as the road model. A v1.0 pump
          // commit may already have drained some slots before onboarding.
          await tx.exec(`
            CREATE OR REPLACE VIEW semantic.gauges AS
            SELECT id, id AS title_zh, id AS title_en FROM hydro_ext.flood_sensors WHERE id='FS-01';
            INSERT INTO semantic.entity_links
            SELECT src,predicate,'flood_sensor:'||id,'v1.1' FROM hydro_ext.flood_sensors
            CROSS JOIN (VALUES ('event:culvert_flooding','monitoredBy'),
              ('action-type:dispatch_drainage_pump','usesSensor')) AS links(src,predicate)
            WHERE id='FS-01' ON CONFLICT DO NOTHING;
            UPDATE hydro_ext.flood_readings r SET depth_cm = o.value
            FROM ops.entity_observations_ts o, ops.drainage_pumps p
            WHERE p.id = 'PUMP-01' AND p.status = 'active' AND r.sensor_id = 'FS-01'
              AND o.entity_id = 'edge:' || p.target_road_id AND o.metric = 'flood_depth_cm'
              AND o.sim_time = r.sim_time AND r.depth_cm > o.value;
            UPDATE hydro_ext.flood_sensors s SET latest_depth_cm = r.depth_cm,
              status = CASE WHEN r.depth_cm >= s.alert_threshold_cm THEN 'alert' ELSE 'online' END
            FROM hydro_ext.flood_readings r WHERE s.id = 'FS-01' AND r.sensor_id = s.id
              AND r.sim_time = s.updated_sim_time AND s.latest_depth_cm <> r.depth_cm;
          `);
          const candRes = await tx.query<{ cnt: number; alerts: number }>(
            `SELECT COUNT(*)::INTEGER AS cnt,
                    COUNT(*) FILTER (WHERE latest_depth_cm >= alert_threshold_cm)::INTEGER AS alerts
             FROM hydro_ext.flood_sensors`,
          );
          const sensorCount = Number(candRes.rows[0]?.cnt ?? 0);
          if (sensorCount < 4) {
            throw new Error(`Expected >= 4 flood sensors in hydro_ext, got ${sensorCount}`);
          }
          steps.push({
            id: 'seed_query',
            labelZh: '2. 载入 4 个水位计的 7 天读数',
            labelEn: '2. Load seven days of readings from four sensors',
            passed: true,
            detail: `${sensorCount} sensors (${candRes.rows[0]?.alerts ?? 0} in alert)`,
          });

          // 3. SHACL positive/negative self-test against v1.1 shapes
          const v11Bundle = CITY_SEMANTIC_BUNDLES['v1.1'];
          const shaclSelfTest = await runShaclSelfTest({
            shapesTurtle: v11Bundle.shaclTurtle,
            positiveTurtle: V11_SHACL_SELF_TEST_GRAPHS.positiveTurtle,
            negativeTurtle: V11_SHACL_SELF_TEST_GRAPHS.negativeTurtle,
            failOnWarning: false,
          });
          if (!shaclSelfTest.passed) {
            throw new Error(
              `v1.1 SHACL self-test failed (positive=${shaclSelfTest.positivePassed}, negativeCaught=${shaclSelfTest.negativeCaught}).`,
            );
          }
          steps.push({
            id: 'shacl_selftest',
            labelZh: '3. 校验 SHACL 正反用例',
            labelEn: '3. Test valid and invalid SHACL cases',
            passed: true,
            detail: `pos=PASS, neg=BLOCKED (${shaclSelfTest.durationMs}ms)`,
          });

          // Simulated mid-transaction failure for deterministic rollback testing
          if (options.simulateFailure) {
            throw new Error('Simulated v1.1 evolution fault: transaction rolled back cleanly.');
          }

          // 4. Update active semantic version metadata & state_revision
          const nextRevision = prevRevision + 1;
          const evolvedAt = new Date().toISOString();
          await tx.query(
            'UPDATE audit.semantic_versions SET active = (version = $1), evolved_at = CASE WHEN version = $1 THEN $2 ELSE evolved_at END',
            ['v1.1', evolvedAt],
          );
          await tx.query(
            "UPDATE audit.runtime_meta SET value = 'v1.1' WHERE key = 'active_version'",
          );
          await tx.query(
            "UPDATE audit.runtime_meta SET value = $1 WHERE key = 'state_revision'",
            [String(nextRevision)],
          );

          // 5. Append PROV-O evolution audit entry + Wiki notes
          const auditRecord = await appendProvRecordInTx(tx, {
            actionType: 'evolve_ontology_v1_1',
            actor,
            status: 'evolved',
            summary: `Online evolution ${prevVersion} → v1.1 (hydro_ext.flood_sensors + city:FloodSensor)`,
            simTime,
            semanticVersion: 'v1.1',
            targetEntity: 'schema:hydro_ext',
            requestPayload: { fromVersion: prevVersion, toVersion: 'v1.1', sensorCount },
            beforeState: { activeVersion: prevVersion, stateRevision: prevRevision },
            afterState: {
              activeVersion: 'v1.1',
              stateRevision: nextRevision,
              hydroSensors: sensorCount,
              ontologySha256: v11Bundle.ontologySha256,
              mappingSha256: v11Bundle.mappingSha256,
            },
            shaclReport: shaclSelfTest.positiveReport,
            executedSql: 'CREATE SCHEMA IF NOT EXISTS hydro_ext; CREATE TABLE IF NOT EXISTS hydro_ext.flood_sensors ...',
          });

          for (const target of ['flood_sensor:FS-01', 'pump:PUMP-01', 'building:10']) {
            await insertEntityNoteInTx(tx, {
              entityKey: target,
              authorType: 'evolution',
              authorLabel: actor,
              simTime,
              semanticVersion: 'v1.1',
              auditId: auditRecord.id,
              status: 'evolved',
              titleZh: '本体在线演进 v1.0 → v1.1',
              titleEn: 'Online Ontology Evolution v1.0 → v1.1',
              bodyZh: `已原子上线 hydro_ext 内涝监测传感器（city:FloodSensor）及智能泵站联动动作 dispatch_flood_sensor_pump（审计 ${auditRecord.id}）。`,
              bodyEn: `Atomically onboarded hydro_ext flood sensors (city:FloodSensor) and dispatch_flood_sensor_pump (Audit ${auditRecord.id}).`,
              deltaSummaryZh: 'v1.0 → v1.1 · 新增 4 处水位传感节点',
              deltaSummaryEn: 'v1.0 → v1.1 · +4 flood sensors',
            });
          }

          steps.push({
            id: 'commit',
            labelZh: '4. 提交版本与 PROV-O 记录',
            labelEn: '4. Commit version and PROV-O record',
            passed: true,
            detail: `op=${auditRecord.id} rev=${nextRevision}`,
          });

          return { nextRevision, shaclSelfTest, auditRecord, sensorCount };
        },
        { useLock: false },
      );

      // Post-commit (still inside single-flight lock): introspect & hot-switch in-memory bundle
      const introspection = await pg.introspectSchema('hydro_ext');
      onVersionCommitted('v1.1');
      const { verification } = await listProvRecords(pg, 50);

        return {
          activeVersion: 'v1.1',
          stateRevision: txResult.nextRevision,
          rolledBack: false,
          steps,
          introspection,
          shaclSelfTest: txResult.shaclSelfTest,
          auditRecord: txResult.auditRecord,
          chainVerification: verification,
          messageZh: `v1.1 · 已接入 ${txResult.sensorCount} 个水位计`,
          messageEn: `v1.1 · ${txResult.sensorCount} sensors connected`,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        const metaRes = await pg.query<{ key: string; value: string }>(
          "SELECT key, value FROM audit.runtime_meta WHERE key IN ('active_version', 'state_revision')",
        );
        const metaMap = new Map(metaRes.rows.map((r) => [r.key, r.value]));
        const intactVersion = (metaMap.get('active_version') === 'v1.1' ? 'v1.1' : 'v1.0') as SemanticVersionId;
        const intactRevision = Number(metaMap.get('state_revision') ?? 1);
        onVersionCommitted(intactVersion);
        steps.push({
          id: 'rollback',
          labelZh: '版本更新失败 · 已回滚',
          labelEn: 'Update failed · Rolled back',
          passed: false,
          detail: reason,
        });
        const { verification } = await listProvRecords(pg, 50);
        return {
          activeVersion: intactVersion,
          stateRevision: intactRevision,
          rolledBack: true,
          steps,
          introspection: null,
          shaclSelfTest: null,
          auditRecord: null,
          chainVerification: verification,
          messageZh: `已回滚至 ${intactVersion}（${reason}）`,
          messageEn: `Rolled back to ${intactVersion} (${reason})`,
        };
      }
    });
  }

  async function switchVersion(
    targetVersion: SemanticVersionId,
    simTime: number,
    actor = 'Ontology Steward',
  ): Promise<CityEvolutionResult> {
    if (targetVersion === 'v1.1') {
      return evolveToV11(simTime, { actor });
    }

    // Switch back v1.1 -> v1.0: preserve hydro_ext tables & historical audit entries,
    // while gating out v1.1 views/tools/queries under v1.0.
    return pg.runExclusive(async () => {
      const txResult = await pg.runTransaction<{
        nextRevision: number;
        auditRecord: CityProvRecord;
      }>(
        async (tx) => {
          const revRes = await tx.query<{ value: string }>(
            "SELECT value FROM audit.runtime_meta WHERE key = 'state_revision'",
          );
          const curVerRes = await tx.query<{ value: string }>(
            "SELECT value FROM audit.runtime_meta WHERE key = 'active_version'",
          );
          const prevVersion = curVerRes.rows[0]?.value ?? 'v1.1';
          const prevRevision = Number(revRes.rows[0]?.value ?? 1);
          const nextRevision = prevRevision + 1;

          await tx.query(
            'UPDATE audit.semantic_versions SET active = (version = $1)',
            ['v1.0'],
          );
          await tx.query(
            "UPDATE audit.runtime_meta SET value = 'v1.0' WHERE key = 'active_version'",
          );
          await tx.query(
            "UPDATE audit.runtime_meta SET value = $1 WHERE key = 'state_revision'",
            [String(nextRevision)],
          );

          // Detach the optional schema as part of the same rollback.
          await tx.exec(`CREATE OR REPLACE VIEW semantic.gauges AS
            SELECT null::text AS id,null::text AS title_zh,null::text AS title_en WHERE false`);
          const auditRecord = await appendProvRecordInTx(tx, {
            actionType: 'switch_semantic_version',
            actor,
            status: 'evolved',
            summary: `Switched active semantic version ${prevVersion} → v1.0 (hydro_ext data & audit history preserved)`,
            simTime,
            semanticVersion: 'v1.0',
            targetEntity: 'schema:audit',
            requestPayload: { fromVersion: prevVersion, toVersion: 'v1.0', preservedTables: ['hydro_ext.flood_sensors', 'hydro_ext.flood_readings'] },
            beforeState: { activeVersion: prevVersion, stateRevision: prevRevision },
            afterState: { activeVersion: 'v1.0', stateRevision: nextRevision, hydroExtPreserved: true },
            executedSql: "UPDATE audit.runtime_meta SET value = 'v1.0' WHERE key = 'active_version'",
          });

          return { nextRevision, auditRecord };
        },
        { useLock: false },
      );

      onVersionCommitted('v1.0');
      const { verification } = await listProvRecords(pg, 50);

      return {
        activeVersion: 'v1.0',
        stateRevision: txResult.nextRevision,
        rolledBack: false,
        steps: [
          {
            id: 'switch_v10',
            labelZh: '保留水位数据与审计记录',
            labelEn: 'Sensor data and audit history retained',
            passed: true,
            detail: `op=${txResult.auditRecord.id} rev=${txResult.nextRevision}`,
          },
        ],
        introspection: null,
        shaclSelfTest: null,
        auditRecord: txResult.auditRecord,
        chainVerification: verification,
        messageZh: '已切回 v1.0',
        messageEn: 'Restored v1.0',
      };
    });
  }

  return {
    evolveToV11,
    switchVersion,
  };
}
