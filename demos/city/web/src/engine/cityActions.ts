import { alertSql } from './cityEvolutionPacks';
/**
 * Two-phase guardrailed Kinetic Action engine for `demos/city`.
 *
 * Phase 1 (`proposeAction`): Runs candidate SQL mutations inside a real PGlite
 * transaction (`BEGIN ... mutate ... validateShaclTurtle ... ROLLBACK`), producing
 * a canonical one-time Proposal bound to `(proposalId, stateRevision, semanticVersion, simTime)`.
 *
 * Phase 2 (`executeProposal`): Under `pg.runExclusive`, re-verifies proposal freshness
 * (`pending` status, matching `stateRevision`, matching `semanticVersion`), re-executes
 * and validates SHACL inside Transaction 1, commits atomically with PROV-O + Wiki notes on
 * pass, OR rolls back business rows cleanly and opens Transaction 2 (under the same lock)
 * to persist a hash-chained `rejected` PROV-O audit record + Wiki guardrail warning.
 */
import type { PgRuntime, PgTransaction } from 'vkg-browser-runtime/pgRuntime';
import { canonicalizeJson, type ProvChainVerification } from 'vkg-browser-runtime/provChain';
import type { ShaclReport } from 'vkg-browser-runtime/shaclRuntime';
import { formatClosureReason, formatShaclViolation } from '../i18n/domain';
import { DAY, dayOf, formatTime } from '../lib/city/time';
import { appendProvRecordInTx, insertEntityNoteInTx, listProvRecords, nextCityId, type CityProvRecord } from './cityProv';
import { validateActionArgs } from './toolRegistry';
import { describeShapeChecks, validateCityTxShacl, type ShapeCheck } from './cityShacl';
import { CITY_SEMANTIC_BUNDLES, type SemanticVersionId } from './semanticBundles';

export type ActionToolId =
  | 'adjust_signal_timing'
  | 'activate_emergency_corridor'
  | 'dispatch_drainage_pump'
  | 'dispatch_flood_sensor_pump'
  | 'close_road_corridor';

export type ActionVisualEffect =
  | { kind: 'signal_optimized'; nodeId: number }
  | { kind: 'green_wave'; vehicleId: string; roadIds: number[] }
  | { kind: 'pump_active'; pumpId: string; roadId: number; sensorId?: string }
  | { kind: 'guardrail_blocked'; roadId: number; hospitalId: number };

export interface ActionProposal {
  proposalId: string;
  toolId: ActionToolId;
  args: Record<string, unknown>;
  canonicalArgsJson: string;
  simTime: number;
  semanticVersion: SemanticVersionId;
  stateRevision: number;
  status: 'pending' | 'cancelled' | 'committed' | 'rejected';
  conforms: boolean;
  shaclReport: ShaclReport;
  beforeState: Record<string, unknown>;
  afterState: Record<string, unknown>;
  impactedEntities: string[];
  targetEntity: string;
  executedSql: string;
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
  deltaSummaryZh: string;
  deltaSummaryEn: string;
  visualEffect: ActionVisualEffect;
  createdAt: string;
}

export interface ActionExecutionResult {
  proposalId: string;
  committed: boolean;
  rolledBack: boolean;
  status: 'committed' | 'rejected' | 'rolled_back';
  stateRevision: number;
  shaclReport: ShaclReport;
  auditRecord: CityProvRecord;
  chainVerification: ProvChainVerification;
  impactedEntities: string[];
  visualEffect: ActionVisualEffect;
  messageZh: string;
  messageEn: string;
}

interface MutationPlanOutput {
  targetEntity: string;
  impactedEntities: string[];
  candidateCorridorIds: number[];
  beforeState: Record<string, unknown>;
  afterState: Record<string, unknown>;
  executedSql: string;
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
  deltaSummaryZh: string;
  deltaSummaryEn: string;
  visualEffect: ActionVisualEffect;
}

async function readActiveMeta(
  db: Pick<PgRuntime, 'query'> | Pick<PgTransaction, 'query'>,
): Promise<{ activeVersion: SemanticVersionId; stateRevision: number }> {
  const res = await db.query<{ key: string; value: string }>(
    "SELECT key, value FROM audit.runtime_meta WHERE key IN ('active_version', 'state_revision')",
  );
  const map = new Map(res.rows.map((r) => [r.key, r.value]));
  const ver = (map.get('active_version') === 'v1.1' ? 'v1.1' : 'v1.0') as SemanticVersionId;
  const rev = Number(map.get('state_revision') ?? 1);
  return { activeVersion: ver, stateRevision: rev };
}

// Only the latest committed receipt can be undone. Capture exactly the rows
// touched by each statement, including all subsequent half-hour observations.
const primaryKeys = {
  'gis.intersections': ['id'],
  'traffic.signal_phases': ['intersection_id'],
  'gis.roads': ['id'],
  'ops.emergency_vehicles': ['id'],
  'ops.drainage_pumps': ['id'],
  'ops.entity_observations_ts': ['entity_id', 'metric', 'sim_time'],
  'hydro_ext.flood_sensors': ['id'],
  'hydro_ext.flood_readings': ['sensor_id', 'sim_time'],
};
type RestoreBatch = { sql: string; rows: Record<string, unknown>[] };

async function applyActionMutationInTx(
  tx: Pick<PgTransaction, 'query'>,
  toolId: ActionToolId,
  args: Record<string, unknown>,
  simTime: number,
  activeVersion: SemanticVersionId,
  restore?: RestoreBatch[],
): Promise<MutationPlanOutput> {
  const statements: string[] = [];
  const update = async (sql: string, params: unknown[]) => {
    statements.push(sql);
    if (!restore) return tx.query(sql, params);
    // Identifiers come exclusively from the fixed SQL below and database schema.
    const table = sql.split(' ')[1] as keyof typeof primaryKeys;
    const keys = primaryKeys[table];
    const { rows } = await tx.query<Record<string, unknown>>(sql + ' RETURNING OLD.*', params);
    if (!rows.length) return;
    const assignments = Object.keys(rows[0]).filter(k => !keys.includes(k)).map(k => `${k} = saved.${k}`);
    const where = keys.map(k => `live.${k} = saved.${k}`).join(' AND ');
    restore.unshift({
      sql: `UPDATE ${table} AS live SET ${assignments.join(', ')} FROM json_populate_recordset(NULL::${table}, $1) AS saved WHERE ${where}`,
      rows,
    });
  };

  const dayStartSlot = Math.floor(simTime / 1800) * 1800;
  const dayEnd = (dayOf(simTime) + 1) * DAY;

  // Read the same half-hour sample the mutation touches, including on repeat runs.
  const observation = async (key: string, metric: string) => {
    const result = await tx.query<{ value: number; threshold: number | null }>(
      `SELECT value, CASE WHEN entity_id='edge:14' AND metric='flood_depth_cm' THEN ${alertSql} ELSE threshold END threshold FROM ops.entity_observations_ts WHERE entity_id = $1 AND metric = $2 AND sim_time = $3`,
      [key, metric, dayStartSlot],
    );
    return result.rows[0];
  };
  const sample = async (key: string, metric: string) => (await observation(key,metric))?.value ?? null;

  switch (toolId) {
    case 'adjust_signal_timing': {
      const intersectionId = Number(args.intersectionId);
      const greenNsSec = Math.round(Number(args.greenNsSec));
      const greenEwSec = Math.round(Number(args.greenEwSec));
      const pedSec = Math.round(Number(args.pedestrianClearanceSec ?? 10));

      const beforeRes = await tx.query<{
        id: number;
        name_zh: string;
        name_en: string;
        green_ns_sec: number;
        green_ew_sec: number;
        pedestrian_clearance_sec: number;
        signal_mode: string;
      }>('SELECT id, name_zh, name_en, green_ns_sec, green_ew_sec, pedestrian_clearance_sec, signal_mode FROM gis.intersections WHERE id = $1 AND is_gate = FALSE', [intersectionId]);
      if (beforeRes.rows.length === 0) {
        throw new Error(`Intersection node:${intersectionId} not found.`);
      }
      const beforeRow = beforeRes.rows[0];
      const eta = intersectionId === 7 ? await observation('emergency:AMB-01', 'dispatch_eta_min') : undefined;
      const queueBefore = await sample(`node:${intersectionId}`, 'queue_vehicles');

      const execSql = `UPDATE gis.intersections SET green_ns_sec = $1, green_ew_sec = $2, pedestrian_clearance_sec = $3, signal_mode = 'optimized' WHERE id = $4`;
      await update(execSql, [greenNsSec, greenEwSec, pedSec, intersectionId]);
      await update(
        `UPDATE traffic.signal_phases SET ns_green_sec = $1, ew_green_sec = $2, signal_mode = 'optimized' WHERE intersection_id = $3`,
        [greenNsSec, greenEwSec, intersectionId],
      );
      await update(
        `UPDATE ops.entity_observations_ts SET value = GREATEST(0.6, ROUND((value * 0.42)::numeric, 1)) WHERE entity_id = $1 AND metric = 'queue_vehicles' AND sim_time >= $2 AND sim_time < $3`,
        [`node:${intersectionId}`, dayStartSlot, dayEnd],
      );
      let etaAfter: number | null = null;
      if (intersectionId === 7) {
        await update(
          `UPDATE ops.entity_observations_ts SET value = GREATEST(2.8, ROUND((value * 0.68)::numeric, 1))
           WHERE (entity_id, metric) IN (('building:10','er_ambulance_eta_min'), ('emergency:AMB-01','dispatch_eta_min'))
           AND sim_time >= $1 AND sim_time < $2`,
          [dayStartSlot, dayEnd],
        );
        etaAfter = await sample('emergency:AMB-01', 'dispatch_eta_min');
        await update(
          `UPDATE ops.emergency_vehicles SET eta_minutes = $1 WHERE id = 'AMB-01'`,
          [etaAfter],
        );
      }

      const queueAfter = await sample(`node:${intersectionId}`, 'queue_vehicles');
      const queue = queueBefore === null ? '' : `${queueBefore} → ${queueAfter}`;
      const afterRes = await tx.query<Record<string, unknown>>(
        'SELECT id, green_ns_sec, green_ew_sec, pedestrian_clearance_sec, signal_mode FROM gis.intersections WHERE id = $1',
        [intersectionId],
      );

      return {
        targetEntity: `node:${intersectionId}`,
        impactedEntities: [`node:${intersectionId}`, 'building:10', 'edge:14'],
        candidateCorridorIds: [],
        beforeState: { intersection: beforeRow, queue: queueBefore, eta: eta?.value, etaTarget: eta?.threshold },
        afterState: { intersection: afterRes.rows[0], queue: queueAfter, eta: etaAfter, etaTarget: eta?.threshold },
        executedSql: statements.join(';\n'),
        titleZh: `优化 ${beforeRow.name_zh} 信号配时`,
        titleEn: `Optimize Signal Timing at ${beforeRow.name_en}`,
        summaryZh: `将南北向绿灯由 ${beforeRow.green_ns_sec}s 调整为 ${greenNsSec}s（东西向 ${greenEwSec}s，行人清道 ${pedSec}s），缓解医院周边晚高峰排队。`,
        summaryEn: `Adjust N-S green from ${beforeRow.green_ns_sec}s to ${greenNsSec}s (E-W ${greenEwSec}s, pedestrian ${pedSec}s) to clear rush-hour queues near City Hospital.`,
        deltaSummaryZh: `绿灯 ${beforeRow.green_ns_sec}s → ${greenNsSec}s${queue ? ' · 排队 ' + queue + ' 辆' : ''}`,
        deltaSummaryEn: `Green ${beforeRow.green_ns_sec}s → ${greenNsSec}s${queue ? ' · Queue ' + queue : ''}`,
        visualEffect: { kind: 'signal_optimized', nodeId: intersectionId },
      };
    }

    case 'activate_emergency_corridor': {
      const vehicleId = String(args.vehicleId);
      const roadIds = (args.roadIds as number[]).map((r) => Math.round(Number(r)));
      if (roadIds.length === 0) {
        throw new Error('roadIds must contain at least one road segment ID.');
      }

      const evRes = await tx.query<{
        id: string;
        callsign: string;
        status: string;
        eta_minutes: number;
        corridor_roads_json: string;
      }>('SELECT id, callsign, status, eta_minutes, corridor_roads_json FROM ops.emergency_vehicles WHERE id = $1', [vehicleId]);
      if (evRes.rows.length === 0) {
        throw new Error(`Emergency vehicle ${vehicleId} not found.`);
      }
      const evBefore = evRes.rows[0];
      // A different scenario may have changed the live vehicle at a later time.
      evBefore.eta_minutes = await sample(`emergency:${vehicleId}`, 'dispatch_eta_min') ?? evBefore.eta_minutes;

      const roadsBeforeRes = await tx.query<{
        id: number;
        name_zh: string;
        status: string;
        emergency_priority: boolean;
        flood_depth_cm: number;
        capacity_factor: number;
      }>(`SELECT id, name_zh, status, emergency_priority, flood_depth_cm, capacity_factor FROM gis.roads WHERE id = ANY($1::int[]) ORDER BY id`, [roadIds]);
      if (roadsBeforeRes.rows.length !== roadIds.length) {
        throw new Error(`One or more roads in [${roadIds.join(', ')}] not found.`);
      }

      const newEta = Math.max(2.9, Math.round((Number(evBefore.eta_minutes) * 0.52) * 10) / 10);
      const execSql = `UPDATE gis.roads SET emergency_priority = TRUE, capacity_factor = GREATEST(capacity_factor, 1.15) WHERE id = ANY($1::int[])`;
      await update(execSql, [roadIds]);
      await update(
        `UPDATE ops.emergency_vehicles SET status = 'en_route', eta_minutes = $1, corridor_roads_json = $2 WHERE id = $3`,
        [newEta, JSON.stringify(roadIds), vehicleId],
      );
      await update(
        `UPDATE ops.entity_observations_ts SET value = $1 WHERE entity_id IN ($2, 'building:10') AND metric IN ('dispatch_eta_min', 'er_ambulance_eta_min') AND sim_time >= $3 AND sim_time < $4`,
        [newEta, `emergency:${vehicleId}`, dayStartSlot, dayEnd],
      );
      for (const rid of roadIds) {
        await update(
          `UPDATE ops.entity_observations_ts SET value = GREATEST(value, 32.5) WHERE entity_id = $1 AND metric = 'avg_speed_kmh' AND sim_time >= $2 AND sim_time < $3`,
          [`edge:${rid}`, dayStartSlot, dayEnd],
        );
      }

      const [evAfter, roadsAfter] = await Promise.all([
        tx.query<Record<string, unknown>>('SELECT id, status, eta_minutes, corridor_roads_json FROM ops.emergency_vehicles WHERE id = $1', [vehicleId]),
        tx.query<Record<string, unknown>>('SELECT id, status, emergency_priority, capacity_factor FROM gis.roads WHERE id = ANY($1::int[]) ORDER BY id', [roadIds]),
      ]);

      return {
        targetEntity: `emergency:${vehicleId}`,
        impactedEntities: [`emergency:${vehicleId}`, 'building:10', ...roadIds.map((r) => `edge:${r}`)],
        candidateCorridorIds: roadIds,
        beforeState: { emergencyVehicle: evBefore, roads: roadsBeforeRes.rows },
        afterState: { emergencyVehicle: evAfter.rows[0], roads: roadsAfter.rows },
        executedSql: statements.join(';\n'),
        titleZh: `激活 ${vehicleId} 急救绿色波走廊`,
        titleEn: `Activate Emergency Green-Wave Corridor for ${vehicleId}`,
        summaryZh: `为 ${vehicleId} 沿路段 [${roadIds.map((id) => `#${id}`).join(', ')}] 开启绿波优先，预计到达时间从 ${evBefore.eta_minutes} 分钟缩短至 ${newEta} 分钟。`,
        summaryEn: `Enable green-wave priority along roads [${roadIds.map((id) => `#${id}`).join(', ')}] for ${vehicleId}, reducing ETA from ${evBefore.eta_minutes}m to ${newEta}m.`,
        deltaSummaryZh: `ETA ${evBefore.eta_minutes}m → ${newEta}m · ${vehicleId}`,
        deltaSummaryEn: `ETA ${evBefore.eta_minutes}m → ${newEta}m · ${vehicleId}`,
        visualEffect: { kind: 'green_wave', vehicleId, roadIds },
      };
    }

    case 'dispatch_drainage_pump':
    case 'dispatch_flood_sensor_pump': {
      let pumpId = args.pumpId ? String(args.pumpId) : '';
      let sensorId: string | undefined;
      const targetPowerPct = Math.round(Number(args.targetPowerPct ?? 88));

      if (toolId === 'dispatch_flood_sensor_pump') {
        if (activeVersion !== 'v1.1') {
          throw new Error('dispatch_flood_sensor_pump requires semantic version v1.1.');
        }
        sensorId = String(args.sensorId);
        const fsRes = await tx.query<{ id: string; linked_pump_id: string; road_id: number; latest_depth_cm: number }>(
          'SELECT id, linked_pump_id, road_id, latest_depth_cm FROM hydro_ext.flood_sensors WHERE id = $1',
          [sensorId],
        );
        if (fsRes.rows.length === 0) {
          throw new Error(`FloodSensor ${sensorId} not found.`);
        }
        pumpId = fsRes.rows[0].linked_pump_id;
      }

      const pumpRes = await tx.query<{
        id: string;
        name_zh: string;
        name_en: string;
        target_road_id: number;
        status: string;
        power_pct: number;
        grid_headroom_ok: boolean;
      }>('SELECT id, name_zh, name_en, target_road_id, status, power_pct, grid_headroom_ok FROM ops.drainage_pumps WHERE id = $1', [pumpId]);
      if (pumpRes.rows.length === 0) {
        throw new Error(`DrainagePump ${pumpId} not found.`);
      }
      const pumpBefore = pumpRes.rows[0];
      const roadId = Number(pumpBefore.target_road_id);
      const water = await observation(`edge:${roadId}`, 'flood_depth_cm');
      const depthBefore = water?.value ?? null;

      const execSql = `UPDATE ops.drainage_pumps SET status = 'active', power_pct = $1 WHERE id = $2`;
      await update(execSql, [targetPowerPct, pumpId]);
      await update(
        `UPDATE gis.roads SET flood_depth_cm = LEAST(flood_depth_cm, 12.0), capacity_factor = GREATEST(capacity_factor, 1.0) WHERE id = $1`,
        [roadId],
      );
      await update(
        `UPDATE ops.entity_observations_ts SET value = LEAST(value, 12.0) WHERE entity_id = $1 AND metric = 'flood_depth_cm' AND sim_time >= $2 AND sim_time < $3`,
        [`edge:${roadId}`, dayStartSlot, dayEnd],
      );
      await update(
        `UPDATE ops.entity_observations_ts SET value = LEAST(value, 32.0) WHERE entity_id = $1 AND metric = 'stormwater_load_pct' AND sim_time >= $2 AND sim_time < $3`,
        [`pump:${pumpId}`, dayStartSlot, dayEnd],
      );

      let sensorBefore: Record<string, unknown> | null = null;
      let sensorAfter: Record<string, unknown> | null = null;
      if (activeVersion === 'v1.1') {
        const linkedSensors = await tx.query<{ id: string; latest_depth_cm: number; status: string }>(
          'SELECT id, latest_depth_cm, status FROM hydro_ext.flood_sensors WHERE linked_pump_id = $1 ORDER BY id',
          [pumpId],
        );
        if (linkedSensors.rows.length > 0) {
          sensorBefore = { sensors: linkedSensors.rows };
          await update(
            `UPDATE hydro_ext.flood_sensors SET latest_depth_cm = LEAST(latest_depth_cm, 12.0), status = 'online' WHERE linked_pump_id = $1`,
            [pumpId],
          );
          await update(
            `UPDATE hydro_ext.flood_readings SET depth_cm = LEAST(depth_cm, 12.0) WHERE sensor_id IN (SELECT id FROM hydro_ext.flood_sensors WHERE linked_pump_id = $1) AND sim_time >= $2 AND sim_time < $3`,
            [pumpId, dayStartSlot, dayEnd],
          );
          const afterSensors = await tx.query<{ id: string; latest_depth_cm: number; status: string }>(
            'SELECT id, latest_depth_cm, status FROM hydro_ext.flood_sensors WHERE linked_pump_id = $1 ORDER BY id',
            [pumpId],
          );
          sensorAfter = { sensors: afterSensors.rows };
        }
      }

      const depthAfter = await sample(`edge:${roadId}`, 'flood_depth_cm');
      const depth = depthBefore === null ? '' : `${depthBefore} → ${depthAfter} cm`;
      const pumpAfter = await tx.query<Record<string, unknown>>(
        'SELECT id, status, power_pct, grid_headroom_ok FROM ops.drainage_pumps WHERE id = $1',
        [pumpId],
      );

      const impacted = [`pump:${pumpId}`, `edge:${roadId}`, 'building:10'];
      if (sensorId) impacted.push(`flood_sensor:${sensorId}`);

      return {
        targetEntity: sensorId ? `flood_sensor:${sensorId}` : `pump:${pumpId}`,
        impactedEntities: impacted,
        candidateCorridorIds: [],
        beforeState: { pump: pumpBefore, depth: depthBefore, depthAlert: water?.threshold, ...(sensorBefore ?? {}) },
        afterState: { pump: pumpAfter.rows[0], depth: depthAfter, depthAlert: water?.threshold, ...(sensorAfter ?? {}) },
        executedSql: statements.join(';\n'),
        titleZh: sensorId
          ? `v1.1 联动 ${sensorId} 启动 ${pumpBefore.name_zh}`
          : `启动 ${pumpBefore.name_zh} 应急排涝`,
        titleEn: sensorId
          ? `v1.1 Sensor-Triggered Pump Dispatch (${sensorId} → ${pumpId})`
          : `Dispatch ${pumpBefore.name_en}`,
        summaryZh: `将 ${pumpId} 功率由 ${pumpBefore.power_pct}% 提升至 ${targetPowerPct}%，排除路段 #${roadId} 积水并恢复涵洞正常通行。`,
        summaryEn: `Ramp ${pumpId} power from ${pumpBefore.power_pct}% to ${targetPowerPct}%, draining floodwater on road #${roadId}.`,
        deltaSummaryZh: `泵站功率 ${pumpBefore.power_pct}% → ${targetPowerPct}%${depth ? ' · 积水 ' + depth : ''}`,
        deltaSummaryEn: `Pump ${pumpBefore.power_pct}% → ${targetPowerPct}%${depth ? ' · Water ' + depth : ''}`,
        visualEffect: { kind: 'pump_active', pumpId, roadId, ...(sensorId ? { sensorId } : {}) },
      };
    }

    case 'close_road_corridor': {
      const roadId = Math.round(Number(args.roadId));
      const reason = String(args.reason ?? 'Temporary traffic restriction');

      const roadRes = await tx.query<{
        id: number;
        name_zh: string;
        name_en: string;
        status: string;
        is_hospital_lifeline: boolean;
      }>('SELECT id, name_zh, name_en, status, is_hospital_lifeline FROM gis.roads WHERE id = $1', [roadId]);
      if (roadRes.rows.length === 0) {
        throw new Error(`Road edge:${roadId} not found.`);
      }
      const roadBefore = roadRes.rows[0];

      const execSql = `UPDATE gis.roads SET status = 'closed', capacity_factor = 0.0 WHERE id = $1`;
      await update(execSql, [roadId]);

      const roadAfterRes = await tx.query<Record<string, unknown>>(
        'SELECT id, name_zh, status, is_hospital_lifeline, capacity_factor FROM gis.roads WHERE id = $1',
        [roadId],
      );

      return {
        targetEntity: `edge:${roadId}`,
        impactedEntities: [`edge:${roadId}`, 'building:10', 'emergency:AMB-01'],
        candidateCorridorIds: [],
        beforeState: { road: roadBefore, reason },
        afterState: { road: roadAfterRes.rows[0], reason },
        executedSql: statements.join(';\n'),
        titleZh: `拟议封闭路段：${roadBefore.name_zh}`,
        titleEn: `Propose Road Closure: ${roadBefore.name_en}`,
        summaryZh: `拟议将 ${roadBefore.name_zh} 设为封闭（${formatClosureReason(reason, 'zh')}），需经 SHACL 医院生命线连通性护栏校验。`,
        summaryEn: `Proposes closing ${roadBefore.name_en} (${reason}), subject to HospitalLifelineAccessShape guardrail.`,
        deltaSummaryZh: `status: ${roadBefore.status} → closed（待 SHACL 校验）`,
        deltaSummaryEn: `status: ${roadBefore.status} → closed (pending SHACL)`,
        visualEffect: { kind: 'guardrail_blocked', roadId, hospitalId: 10 },
      };
    }
  }
}

interface CandidateInput {
  toolId: ActionToolId;
  args: Record<string, unknown>;
  simTime: number;
}

export type ActionPreview = {
  stateRevision: number;
  semanticVersion: SemanticVersionId;
  checks: ShapeCheck[];
} & (
  | { authorized: false; conforms: false; shaclReport: null }
  | ({ authorized: true } & Omit<ActionProposal, 'proposalId' | 'createdAt' | 'status'>)
);

export function createCityActionEngine(pg: PgRuntime) {
  const proposalsById = new Map<string, ActionProposal>();
  let undo: { id: string; revision: number; version: SemanticVersionId; restore: RestoreBatch[];
    auditId: string; simTime: number; mutation: MutationPlanOutput } | null = null;

  // Caller owns the exclusive lock through dry run and (only for real proposals) persistence.
  async function dryRun(input: CandidateInput, role: 'Ops' | 'Viewer',previewMinimum?:number): Promise<ActionPreview> {
    const { activeVersion: semanticVersion, stateRevision } = await readActiveMeta(pg);
    const meta = { semanticVersion, stateRevision };
    if (role !== 'Ops') {
      return { ...meta, authorized: false, conforms: false, shaclReport: null, checks: [] };
    }
    const { toolId } = input;
    if (!CITY_SEMANTIC_BUNDLES[semanticVersion].allowedToolIds.includes(toolId))
      throw Error(`Tool "${toolId}" is gated out under active semantic version ${semanticVersion}.`);
    const args = validateActionArgs(toolId, input.args);
    const simTime = Math.round(input.simTime);
    return pg.runTransaction<ActionPreview>(async (tx) => {
      const { candidateCorridorIds, ...mutation } =
        await applyActionMutationInTx(tx, toolId, args, simTime, semanticVersion);
      const { report, dataTurtle, shapesTurtle } = await validateCityTxShacl(
        tx,
        semanticVersion,
        candidateCorridorIds,
        previewMinimum,
      );
      await tx.rollback();
      return {
        ...meta, ...mutation, authorized: true, toolId, args, simTime,
        canonicalArgsJson: canonicalizeJson(args),
        conforms: report.conforms && !report.blocked,
        shaclReport: report,
        checks: describeShapeChecks(semanticVersion, dataTurtle, report,shapesTurtle),
      };
    }, { useLock: false });
  }

  function previewAction(input: CandidateInput & { role: 'Ops' | 'Viewer' }, previewMinimum?: number) {
    return pg.runExclusive(() => dryRun(input, input.role, previewMinimum));
  }

  async function proposeAction(input: CandidateInput): Promise<ActionProposal> {
    return pg.runExclusive(async () => {
      const result = await dryRun(input, 'Ops');
      if (!result.authorized) throw Error('Unauthorized');
      const { authorized, checks, ...candidate } = result;
      const proposalId = nextCityId('PROP');
      const createdAt = new Date().toISOString();
      const proposal: ActionProposal = { ...candidate, proposalId, createdAt, status: 'pending' };

      await pg.query(
        `INSERT INTO ops.action_proposals (
          proposal_id, tool_id, canonical_args_json, sim_time, semantic_version,
          state_revision, status, dry_run_json, created_at, consumed_at
        ) VALUES ($1,$2,$3,$4,$5,$6,'pending',$7,$8,NULL)`,
        [
          proposal.proposalId,
          proposal.toolId,
          proposal.canonicalArgsJson,
          proposal.simTime,
          proposal.semanticVersion,
          proposal.stateRevision,
          JSON.stringify({
            conforms: proposal.conforms,
            violationCount: proposal.shaclReport.violationCount,
            titleZh: proposal.titleZh,
            titleEn: proposal.titleEn,
          }),
          createdAt,
        ],
      );

      proposalsById.set(proposalId, proposal);
      return proposal;
    });
  }

  async function executeProposal(
    proposalId: string,
    actor = 'Operator (Human-in-the-Loop)',
  ): Promise<ActionExecutionResult> {
    return pg.runExclusive(async () => {
      const propRowRes = await pg.query<{
        proposal_id: string;
        tool_id: ActionToolId;
        canonical_args_json: string;
        sim_time: number;
        semantic_version: SemanticVersionId;
        state_revision: number;
        status: string;
      }>('SELECT * FROM ops.action_proposals WHERE proposal_id = $1', [proposalId]);

      if (propRowRes.rows.length === 0) {
        throw new Error(`Proposal "${proposalId}" does not exist.`);
      }
      const propRow = propRowRes.rows[0];
      if (propRow.status !== 'pending') {
        throw new Error(
          `Proposal "${proposalId}" was already consumed (status=${propRow.status}); duplicate execution blocked.`,
        );
      }

      const { activeVersion, stateRevision } = await readActiveMeta(pg);
      if (propRow.semantic_version !== activeVersion) {
        throw new Error(
          `Proposal "${proposalId}" bound to ${propRow.semantic_version}, but active version is ${activeVersion}.`,
        );
      }
      if (Number(propRow.state_revision) !== stateRevision) {
        throw new Error(
          `Stale stateRevision: proposal bound to rev=${propRow.state_revision}, live state is rev=${stateRevision}.`,
        );
      }

      const args = JSON.parse(propRow.canonical_args_json) as Record<string, unknown>;
      const simTime = Number(propRow.sim_time);
      const cached = proposalsById.get(proposalId);

      const restore: RestoreBatch[] = [];
      // Transaction 1: Apply live mutation + re-validate SHACL inside transaction
      const tx1Result = await pg.runTransaction<{
        committed: boolean;
        mutation: MutationPlanOutput;
        shaclReport: ShaclReport;
        nextRevision: number;
        auditRecord?: CityProvRecord;
      }>(
        async (tx) => {
          const mutation = await applyActionMutationInTx(
            tx,
            propRow.tool_id,
            args,
            simTime,
            activeVersion,
            restore,
          );
          const shaclRes = await validateCityTxShacl(
            tx,
            activeVersion,
            mutation.candidateCorridorIds,
          );
          const shaclReport = shaclRes.report;

          if (shaclReport.blocked || !shaclReport.conforms) {
            await tx.rollback();
            return {
              committed: false,
              mutation,
              shaclReport,
              nextRevision: stateRevision,
            };
          }

          const nextRevision = stateRevision + 1;
          const nowIso = new Date().toISOString();
          await tx.query(
            "UPDATE audit.runtime_meta SET value = $1 WHERE key = 'state_revision'",
            [String(nextRevision)],
          );
          await tx.query(
            "UPDATE ops.action_proposals SET status = 'committed', consumed_at = $1 WHERE proposal_id = $2",
            [nowIso, proposalId],
          );

          const auditRecord = await appendProvRecordInTx(tx, {
            actionType: propRow.tool_id,
            actor,
            status: 'committed',
            summary: `${mutation.titleZh} (${mutation.deltaSummaryZh})`,
            simTime,
            semanticVersion: activeVersion,
            targetEntity: mutation.targetEntity,
            requestPayload: { proposalId, args },
            beforeState: mutation.beforeState,
            afterState: mutation.afterState,
            shaclReport,
            executedSql: mutation.executedSql,
          });

          for (const entityKey of mutation.impactedEntities) {
            await insertEntityNoteInTx(tx, {
              entityKey,
              authorType: 'action',
              authorLabel: actor,
              simTime,
              semanticVersion: activeVersion,
              auditId: auditRecord.id,
              status: 'committed',
              titleZh: mutation.titleZh,
              titleEn: mutation.titleEn,
              bodyZh: `${mutation.summaryZh}（模拟时间 ${formatTime(simTime)} · 审计 ${auditRecord.id}）`,
              bodyEn: `${mutation.summaryEn} (sim_time ${formatTime(simTime)} · Audit ${auditRecord.id})`,
              deltaSummaryZh: mutation.deltaSummaryZh,
              deltaSummaryEn: mutation.deltaSummaryEn,
            });
          }

          return {
            committed: true,
            mutation,
            shaclReport,
            nextRevision,
            auditRecord,
          };
        },
        { useLock: false },
      );

      if (tx1Result.committed && tx1Result.auditRecord) {
        undo = { id: proposalId, revision: tx1Result.nextRevision, version: activeVersion, restore,
          auditId: tx1Result.auditRecord.id, simTime, mutation: tx1Result.mutation };
        if (cached) cached.status = 'committed';
        const { verification } = await listProvRecords(pg, 50);
        return {
          proposalId,
          committed: true,
          rolledBack: false,
          status: 'committed',
          stateRevision: tx1Result.nextRevision,
          shaclReport: tx1Result.shaclReport,
          auditRecord: tx1Result.auditRecord,
          chainVerification: verification,
          impactedEntities: tx1Result.mutation.impactedEntities,
          visualEffect: tx1Result.mutation.visualEffect,
          messageZh: `已通过 W3C SHACL 护栏校验并原子提交：${tx1Result.mutation.titleZh}（${tx1Result.mutation.deltaSummaryZh}）。`,
          messageEn: `Passed W3C SHACL validation and committed atomically: ${tx1Result.mutation.titleEn} (${tx1Result.mutation.deltaSummaryEn}).`,
        };
      }

      // Transaction 2 (under SAME single-flight lock): record permanent rejected PROV-O entry + Wiki warning
      const primaryViolation = tx1Result.shaclReport.results[0];
      const rejectionMsg = formatShaclViolation(primaryViolation, 'en');
      const rejectionMsgZh = formatShaclViolation(primaryViolation, 'zh');
      const rejectedAudit = await pg.runTransaction<CityProvRecord>(
        async (tx) => {
          const nowIso = new Date().toISOString();
          await tx.query(
            "UPDATE ops.action_proposals SET status = 'rejected', consumed_at = $1 WHERE proposal_id = $2",
            [nowIso, proposalId],
          );

          const auditRecord = await appendProvRecordInTx(tx, {
            actionType: propRow.tool_id,
            actor,
            status: 'rejected',
            summary: `GUARDRAIL BLOCKED: ${tx1Result.mutation.titleZh} — ${rejectionMsg}`,
            simTime,
            semanticVersion: activeVersion,
            targetEntity: tx1Result.mutation.targetEntity,
            requestPayload: { proposalId, args },
            // Business rows were rolled back cleanly, so beforeState === afterState
            beforeState: tx1Result.mutation.beforeState,
            afterState: tx1Result.mutation.beforeState,
            shaclReport: tx1Result.shaclReport,
            executedSql: `-- ROLLED BACK: ${tx1Result.mutation.executedSql}`,
          });

          for (const entityKey of tx1Result.mutation.impactedEntities) {
            await insertEntityNoteInTx(tx, {
              entityKey,
              authorType: 'guardrail',
              authorLabel: 'W3C SHACL Guardrail',
              simTime,
              semanticVersion: activeVersion,
              auditId: auditRecord.id,
              status: 'rejected',
              titleZh: `护栏拦截：${tx1Result.mutation.titleZh}`,
              titleEn: `Guardrail Blocked: ${tx1Result.mutation.titleEn}`,
              bodyZh: `系统拦截高危越权操作并已回滚业务表：${rejectionMsgZh}（业务数据保持零变更 · 拒绝记录 ${auditRecord.id}）。`,
              bodyEn: `Blocked unsafe action and rolled back business tables: ${rejectionMsg} (zero business change · Audit ${auditRecord.id}).`,
              deltaSummaryZh: '已回滚 · 业务数据未变更',
              deltaSummaryEn: 'Rolled back · Business state untouched',
            });
          }

          return auditRecord;
        },
        { useLock: false },
      );

      if (cached) cached.status = 'rejected';
      const { verification } = await listProvRecords(pg, 50);
      return {
        proposalId,
        committed: false,
        rolledBack: true,
        status: 'rejected',
        stateRevision,
        shaclReport: tx1Result.shaclReport,
        auditRecord: rejectedAudit,
        chainVerification: verification,
        impactedEntities: tx1Result.mutation.impactedEntities,
        visualEffect: tx1Result.mutation.visualEffect,
        messageZh: `SHACL 护栏拦截并已回滚：${rejectionMsgZh}（拒绝事件已写入 PROV-O 审计链 ${rejectedAudit.id}）。`,
        messageEn: `Blocked by W3C SHACL guardrail & rolled back: ${rejectionMsg} (rejection logged to PROV-O ${rejectedAudit.id}).`,
      };
    });
  }

  return {
    previewAction,
    proposeAction,
    executeProposal,
    async undoProposal(proposalId: string): Promise<ActionExecutionResult> {
      return pg.runExclusive(async () => {
        const receipt = undo;
        const { activeVersion, stateRevision } = await readActiveMeta(pg);
        if (!receipt || proposalId !== receipt.id || receipt.revision !== stateRevision || receipt.version !== activeVersion) {
          throw new Error('Only the latest unchanged commit can be undone.');
        }
        const { mutation, restore, simTime, auditId } = receipt;
        const next = stateRevision + 1;
        const actor = 'Operator (Human-in-the-Loop)';
        const messageZh = `已撤回「${mutation.titleZh}」，恢复操作前状态。`;
        const messageEn = `Undid “${mutation.titleEn}” and restored the previous state.`;
        const { auditRecord, shaclReport } = await pg.runTransaction(async tx => {
          for (const batch of restore) {
            const result = await tx.query(batch.sql, [JSON.stringify(batch.rows)]);
            if (result.affectedRows !== batch.rows.length) throw new Error('Incomplete restore');
          }
          const { report } = await validateCityTxShacl(tx, activeVersion, []);
          if (report.blocked || !report.conforms) throw new Error('Unsafe restore');
          await tx.query("UPDATE audit.runtime_meta SET value = $1 WHERE key = 'state_revision'", [String(next)]);
          const auditRecord = await appendProvRecordInTx(tx, {
            actionType: 'undo_action', actor, status: 'rolled_back', simTime, semanticVersion: activeVersion,
            targetEntity: mutation.targetEntity, summary: messageZh, requestPayload: { proposalId, auditId },
            beforeState: mutation.afterState, afterState: mutation.beforeState, shaclReport: report,
            executedSql: restore.map(batch => batch.sql).join(';\n'),
          });
          for (const entityKey of mutation.impactedEntities) {
            await insertEntityNoteInTx(tx, {
              entityKey, authorType: 'action', authorLabel: actor, simTime, semanticVersion: activeVersion,
              auditId: auditRecord.id, status: 'rolled_back', titleZh: '已撤回', titleEn: 'Action undone',
              bodyZh: messageZh, bodyEn: messageEn,
            });
          }
          return { auditRecord, shaclReport: report };
        }, { useLock: false });
        undo = null;
        const { verification } = await listProvRecords(pg);
        return {
          proposalId, committed: false, rolledBack: true, status: 'rolled_back' as const, stateRevision: next,
          shaclReport, auditRecord, chainVerification: verification, impactedEntities: mutation.impactedEntities,
          visualEffect: mutation.visualEffect, messageZh, messageEn,
        };
      });
    },
    async cancelProposal(id: string) {
      await pg.runExclusive(async () => {
        const proposal = proposalsById.get(id);
        if (proposal?.status !== 'pending') return;
        await pg.query(
          "UPDATE ops.action_proposals SET status = 'cancelled', consumed_at = $1 WHERE proposal_id = $2 AND status = 'pending'",
          [new Date().toISOString(), id],
        );
        proposal.status = 'cancelled';
        proposalsById.delete(id);
      });
    },
    getProposal: (id: string) => proposalsById.get(id) ?? null,
    listProposals: () => [...proposalsById.values()].reverse(),
  };
}
