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
            labelZh: '1. 创建/校验 hydro_ext 扩展 Schema 与表结构',
            labelEn: '1. Create/verify hydro_ext schema & flood sensor tables',
            passed: true,
            detail: 'hydro_ext.flood_sensors, hydro_ext.flood_readings',
          });

          // 2. Idempotent seed data insertion
          for (const seedSql of buildV11FloodSensorSeedSql()) {
            await tx.exec(seedSql);
          }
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
            labelZh: '2. 注入 4 个内涝监测节点与 7 天积水时序并运行候选查询',
            labelEn: '2. Seed 4 flood sensors + 7-day readings & run candidate SQL',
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
            labelZh: '3. 执行 v1.1 SHACL 正/反双例自检',
            labelEn: '3. Run v1.1 SHACL positive/negative self-test',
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
            labelZh: '4. 原子更新版本元数据与 PROV-O 哈希链并热切换本体',
            labelEn: '4. Commit version metadata + PROV-O hash chain & hot-switch bundle',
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
          messageZh: `在线演进成功：已原子提交 hydro_ext（${txResult.sensorCount} 个内涝传感器）并热切换至 v1.1 本体。`,
          messageEn: `Online evolution succeeded: committed hydro_ext (${txResult.sensorCount} flood sensors) and hot-switched to v1.1.`,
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
          labelZh: '演进失败已执行完整事务回滚，保持当前本体不受污染',
          labelEn: 'Evolution failed — full transaction rollback completed; active ontology intact',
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
          messageZh: `在线演进异常并已回滚，仍保持在 ${intactVersion}（原因：${reason}）。`,
          messageEn: `Online evolution failed and rolled back cleanly; stayed on ${intactVersion} (${reason}).`,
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
            labelZh: '切换回 v1.0 基线（保留 hydro_ext 数据与历史审计）',
            labelEn: 'Switch to v1.0 baseline (preserving hydro_ext rows & audit chain)',
            passed: true,
            detail: `op=${txResult.auditRecord.id} rev=${txResult.nextRevision}`,
          },
        ],
        introspection: null,
        shaclSelfTest: null,
        auditRecord: txResult.auditRecord,
        chainVerification: verification,
        messageZh: '已切换回 v1.0 基线本体（已隐藏 v1.1 专属传感器与动作，历史数据与审计链完整保留）。',
        messageEn: 'Switched back to v1.0 baseline (v1.1 tools/views gated out; hydro_ext data & audit chain preserved).',
      };
    });
  }

  return {
    evolveToV11,
    switchVersion,
  };
}
