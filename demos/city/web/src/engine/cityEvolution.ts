/**
 * Transactional pack changes. The legacy version selector changes only the flood gauge pack.
 *
 * Introduces `hydro_ext.flood_sensors` & `hydro_ext.flood_readings` (`city:FloodSensor`),
 * runs candidate SQL & dual positive/negative W3C SHACL self-tests inside a single
 * PGlite transaction under `pg.runExclusive`, records a SHA-256 PROV-O evolution entry,
 * and switches the active semantic version ONLY after commit succeeds.
 */
import type { PgRuntime, SchemaIntrospection } from 'vkg-browser-runtime/pgRuntime';
import type { ProvChainVerification } from 'vkg-browser-runtime/provChain';
import { runShaclSelfTest, type ShaclSelfTestResult } from 'vkg-browser-runtime/shaclRuntime';
import { appendProvRecordInTx, listProvRecords, type CityProvRecord } from './cityProv';
import { CITY_V11_HYDRO_EXT_DDL_SQL } from './citySchema';
import { buildV11FloodSensorSeedSql } from './citySeeder';
import { V11_SHACL_SELF_TEST_GRAPHS, type SemanticVersionId } from './semanticBundles';

import {
  decodePacks,
  effectiveBundle,
  resolvePacks,
  HYDRO,
  RED,
  packIds,
  packs,
  type PackId,
} from './cityEvolutionPacks';
import { syncExtensionViews } from './evolutionData';
import { validateCityTxShacl } from './cityShacl';

export interface EvolutionStepStatus {
  id: string;
  labelZh: string;
  labelEn: string;
  passed: boolean;
  detail: string;
}

export interface CityEvolutionResult {
  activePacks: PackId[];
  revision: number;
  auditId: string | null;
  affectedEntityKeys: string[];
  affectedQueryIds: import('./semanticBundles').CityQueryId[];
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

export type ApplyOptions = { simulateFailure?: boolean; actor?: string };
export function createCityEvolutionEngine(pg: PgRuntime, onCommit: (active: PackId[]) => void) {
  async function applyPacks(
    desired: readonly PackId[] | SemanticVersionId,
    simTime: number,
    options: ApplyOptions = {},
  ): Promise<CityEvolutionResult> {
    const actor = options.actor ?? 'Ontology Steward';
    const steps: EvolutionStepStatus[] = [];
    return pg.runExclusive(async () => {
      const meta = await pg.query<{ key: string; value: string }>(
        "SELECT key,value FROM audit.runtime_meta WHERE key IN ('active_packs','state_revision','active_version')",
      );
      const values = new Map(meta.rows.map((r) => [r.key, r.value]));
      const before = decodePacks(values.get('active_packs'), values.get('active_version'));
      const prevVersion = before.includes(HYDRO) ? 'v1.1' : 'v1.0';
      const prevRevision = Number(values.get('state_revision') ?? 1);
      const target =
        typeof desired === 'string'
          ? [...before.filter((id) => id !== HYDRO), ...(desired === 'v1.1' ? [HYDRO] : [])]
          : desired;
      let committed;
      try {
        committed = await pg.runTransaction(
          async (tx) => {
            const { activePacks, policy } = resolvePacks(target);
            const bundle = effectiveBundle(activePacks);
            const activeVersion = bundle.version;
            const changed = packIds.filter((id) => before.includes(id) !== activePacks.includes(id));
            const revision = prevRevision + 1;
            let shaclSelfTest: ShaclSelfTestResult | null = null;
            if (activePacks.includes(HYDRO) && (!before.includes(HYDRO) || desired === 'v1.1')) {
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
            INSERT INTO semantic.entity_links VALUES
             ('flood_sensor:FS-01','monitors','edge:14','v1.1'),
             ('flood_sensor:FS-01','links','pump:PUMP-01','v1.1') ON CONFLICT DO NOTHING;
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

              shaclSelfTest = await runShaclSelfTest({
                shapesTurtle: bundle.shaclTurtle,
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
            } else if (!activePacks.includes(HYDRO) && before.includes(HYDRO)) {
              await tx.exec(`CREATE OR REPLACE VIEW semantic.gauges AS SELECT null::text AS id,null::text AS title_zh,null::text AS title_en WHERE false;
 REVOKE USAGE ON SCHEMA hydro_ext FROM city_public_reader`);
            }
            await syncExtensionViews(tx, before, activePacks);
            if (activePacks.includes(HYDRO))
              await tx.query(
                `UPDATE hydro_ext.flood_sensors SET alert_threshold_cm=$1,
 status=CASE WHEN latest_depth_cm >= $1 THEN 'alert' ELSE 'online' END WHERE id='FS-01'`,
                [policy.floodAlert],
              );
            await tx.query(
              `INSERT INTO audit.runtime_meta(key,value) VALUES ('active_packs',$1) ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
              [JSON.stringify(activePacks)],
            );
            // These legacy fields are projections of 1A used by existing SQL views.
            if (prevVersion !== activeVersion) {
              await tx.query(
                'UPDATE audit.semantic_versions SET active=(version=$1), evolved_at=CASE WHEN version=$1 THEN $2 ELSE evolved_at END',
                [activeVersion, new Date().toISOString()],
              );
              await tx.query("UPDATE audit.runtime_meta SET value=$1 WHERE key='active_version'", [
                activeVersion,
              ]);
            }
            if (changed.includes(RED)) {
              const { report } = await validateCityTxShacl(tx, activeVersion);
              if (!report.conforms || report.blocked)
                throw Error('Current signal timing violates the requested policy');
            }
            await tx.query("UPDATE audit.runtime_meta SET value=$1 WHERE key='state_revision'", [
              String(revision),
            ]);
            const affectedEntityKeys = [...new Set(changed.flatMap((id) => packs[id].affectedEntityKeys))];
            const affectedQueryIds = [...new Set(changed.flatMap((id) => packs[id].addedQueries))];
            if (
              changed.includes(RED) &&
              activePacks.includes(HYDRO) &&
              !affectedQueryIds.includes('floodRiskCorridors')
            )
              affectedQueryIds.push('floodRiskCorridors');
            const auditRecord = await appendProvRecordInTx(tx, {
              actionType:
                changed.length === 1 && changed.includes(HYDRO)
                  ? activeVersion === 'v1.1'
                    ? 'evolve_ontology_v1_1'
                    : 'switch_semantic_version'
                  : 'apply_ontology_packs',
              actor,
              status: 'evolved',
              summary: 'Ontology · ' + (activePacks.map((id) => packs[id].code).join(' + ') || 'v1.0'),
              simTime,
              semanticVersion: activeVersion,
              targetEntity: 'schema:audit',
              requestPayload: {
                fromVersion: prevVersion,
                toVersion: activeVersion,
                changed,
                activeCodes: activePacks.map((id) => packs[id].code),
              },
              beforeState: { activeVersion: prevVersion, stateRevision: prevRevision, activePacks: before },
              afterState: {
                activeVersion,
                stateRevision: revision,
                activePacks,
                ontologySha256: bundle.ontologySha256,
                mappingSha256: bundle.mappingSha256,
                shaclSha256: bundle.shaclSha256,
              },
              shaclReport: shaclSelfTest?.positiveReport,
              executedSql: "UPDATE audit.runtime_meta SET value=$1 WHERE key='active_packs'",
            });
            if (options.simulateFailure) throw Error('Simulated evolution fault');
            steps.push({
              id: 'commit',
              labelZh: '提交版本与 PROV-O 记录',
              labelEn: 'Commit version and PROV-O record',
              passed: true,
              detail: 'rev=' + revision,
            });
            return {
              activePacks,
              activeVersion,
              revision,
              stateRevision: revision,
              auditId: auditRecord.id,
              auditRecord,
              shaclSelfTest,
              affectedQueryIds,
              affectedEntityKeys,
            };
          },
          { useLock: false },
        );
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        steps.push({
          id: 'rollback',
          labelZh: '版本更新失败 · 已回滚',
          labelEn: 'Update failed · Rolled back',
          passed: false,
          detail,
        });
        return {
          activeVersion: prevVersion,
          activePacks: before,
          revision: prevRevision,
          stateRevision: prevRevision,
          affectedQueryIds: [],
          affectedEntityKeys: [],
          auditId: null,
          auditRecord: null,
          rolledBack: true,
          steps,
          introspection: null,
          shaclSelfTest: null,
          chainVerification: (await listProvRecords(pg, 50)).verification,
          messageZh: '已回滚至 ' + prevVersion,
          messageEn: 'Rolled back to ' + prevVersion,
        };
      }
      onCommit(committed.activePacks);
      return {
        ...committed,
        rolledBack: false,
        steps,
        introspection: committed.activePacks.includes(HYDRO) ? await pg.introspectSchema('hydro_ext') : null,
        chainVerification: (await listProvRecords(pg, 50)).verification,
        messageZh: '本体已更新 · ' + committed.activeVersion,
        messageEn: 'Ontology updated · ' + committed.activeVersion,
      };
    });
  }
  return {
    applyPacks,
    evolveToV11: (time: number, opts?: ApplyOptions) => applyPacks('v1.1', time, opts),
    switchVersion: (version: SemanticVersionId, time: number, actor?: string) =>
      applyPacks(version, time, { actor }),
  };
}
