/**
 * Shared PROV-O SHA-256 hash-chain persistence and verification helpers for `demos/city`.
 */
import type { PgRuntime, PgTransaction } from 'vkg-browser-runtime/pgRuntime';
import {
  GENESIS_HASH,
  buildProvEntry,
  sha256Hex,
  verifyProvChain,
  type ProvAuditEntry,
  type ProvAuditStatus,
  type ProvChainVerification,
} from 'vkg-browser-runtime/provChain';
import type { ShaclReport } from 'vkg-browser-runtime/shaclRuntime';

export interface CityProvRecord extends ProvAuditEntry {
  simTime: number;
  targetEntity: string;
  requestPayload: unknown;
  executedSql: string;
}

type SqlExecutor = Pick<PgRuntime, 'query'> | Pick<PgTransaction, 'query'>;

interface RawProvRow {
  seq_id: number | string;
  op_id: string;
  action_type: string;
  actor: string;
  status: string;
  summary: string;
  sim_time: number | string;
  semantic_version: string;
  target_entity: string;
  request_payload_json: string;
  before_state_json: string;
  after_state_json: string;
  shacl_conforms: boolean;
  shacl_report_json: string;
  executed_sql: string;
  prev_hash: string;
  entry_hash: string;
  created_at: string;
}

let opCounter = 0;

export function nextCityId(prefix: string): string {
  opCounter += 1;
  const tag = sha256Hex(`${prefix}:${Date.now()}:${opCounter}:${Math.random()}`)
    .slice(0, 8)
    .toUpperCase();
  return `${prefix}-${tag}`;
}

export async function appendProvRecordInTx(
  tx: Pick<PgTransaction, 'query'>,
  input: {
    actionType: string;
    actor: string;
    status: ProvAuditStatus;
    summary: string;
    simTime: number;
    semanticVersion: string;
    targetEntity: string;
    requestPayload: unknown;
    beforeState: unknown;
    afterState: unknown;
    shaclReport?: ShaclReport;
    executedSql: string;
  },
): Promise<CityProvRecord> {
  const tailRes = await tx.query<{ seq_id: number | string; entry_hash: string }>(
    'SELECT seq_id, entry_hash FROM audit.prov_operations ORDER BY seq_id DESC LIMIT 1',
  );
  const seq = tailRes.rows.length > 0 ? Number(tailRes.rows[0].seq_id) + 1 : 1;
  const prevHash = tailRes.rows.length > 0 ? tailRes.rows[0].entry_hash : GENESIS_HASH;
  const opId = nextCityId('OP');
  const timestamp = new Date().toISOString();

  const beforeNormalized = JSON.parse(JSON.stringify(input.beforeState ?? null)) as unknown;
  const afterNormalized = JSON.parse(JSON.stringify(input.afterState ?? null)) as unknown;
  const payloadNormalized = JSON.parse(JSON.stringify(input.requestPayload ?? null)) as unknown;
  const shaclNormalized = input.shaclReport
    ? (JSON.parse(JSON.stringify(input.shaclReport)) as ShaclReport)
    : undefined;

  const entry = buildProvEntry(prevHash, {
    id: opId,
    seq,
    timestamp,
    actionType: input.actionType,
    actor: input.actor,
    status: input.status,
    summary: input.summary,
    beforeState: beforeNormalized,
    afterState: afterNormalized,
    ...(shaclNormalized ? { shaclReport: shaclNormalized } : {}),
    semanticVersion: input.semanticVersion,
    metadata: {
      simTime: Math.round(input.simTime),
      targetEntity: input.targetEntity,
      requestPayload: payloadNormalized,
      executedSql: input.executedSql,
    },
  });

  await tx.query(
    `INSERT INTO audit.prov_operations (
      seq_id, op_id, action_type, actor, status, summary, sim_time, semantic_version,
      target_entity, request_payload_json, before_state_json, after_state_json,
      shacl_conforms, shacl_report_json, executed_sql, prev_hash, entry_hash, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [
      entry.seq,
      entry.id,
      entry.actionType,
      entry.actor,
      entry.status,
      entry.summary,
      Math.round(input.simTime),
      entry.semanticVersion,
      input.targetEntity,
      JSON.stringify(payloadNormalized),
      JSON.stringify(beforeNormalized),
      JSON.stringify(afterNormalized),
      shaclNormalized ? shaclNormalized.conforms && !shaclNormalized.blocked : true,
      JSON.stringify(shaclNormalized ?? null),
      input.executedSql,
      entry.prevHash,
      entry.entryHash,
      entry.timestamp,
    ],
  );

  return {
    ...entry,
    simTime: Math.round(input.simTime),
    targetEntity: input.targetEntity,
    requestPayload: payloadNormalized,
    executedSql: input.executedSql,
  };
}

function rowToProvRecord(row: RawProvRow): CityProvRecord {
  const parsedShacl = JSON.parse(row.shacl_report_json || 'null') as ShaclReport | null;
  const parsedReq = JSON.parse(row.request_payload_json || 'null') as unknown;
  const parsedBefore = JSON.parse(row.before_state_json || 'null') as unknown;
  const parsedAfter = JSON.parse(row.after_state_json || 'null') as unknown;
  const simTime = Number(row.sim_time);

  return {
    id: row.op_id,
    seq: Number(row.seq_id),
    timestamp: row.created_at,
    actionType: row.action_type,
    actor: row.actor,
    status: row.status as ProvAuditStatus,
    summary: row.summary,
    beforeState: parsedBefore,
    afterState: parsedAfter,
    ...(parsedShacl ? { shaclReport: parsedShacl } : {}),
    semanticVersion: row.semantic_version,
    prevHash: row.prev_hash,
    entryHash: row.entry_hash,
    metadata: {
      simTime,
      targetEntity: row.target_entity,
      requestPayload: parsedReq,
      executedSql: row.executed_sql,
    },
    simTime,
    targetEntity: row.target_entity,
    requestPayload: parsedReq,
    executedSql: row.executed_sql,
  };
}

function toPureProvAuditEntry(record: CityProvRecord): ProvAuditEntry {
  return {
    id: record.id,
    seq: record.seq,
    timestamp: record.timestamp,
    actionType: record.actionType,
    actor: record.actor,
    status: record.status,
    summary: record.summary,
    beforeState: record.beforeState,
    afterState: record.afterState,
    ...(record.shaclReport ? { shaclReport: record.shaclReport } : {}),
    semanticVersion: record.semanticVersion,
    prevHash: record.prevHash,
    entryHash: record.entryHash,
    ...(record.metadata !== undefined ? { metadata: record.metadata } : {}),
  };
}

export async function listProvRecords(
  db: SqlExecutor,
  limit = 50,
): Promise<{ records: CityProvRecord[]; verification: ProvChainVerification }> {
  const allRes = await db.query<RawProvRow>(
    'SELECT * FROM audit.prov_operations ORDER BY seq_id ASC',
  );
  const allRecords = allRes.rows.map(rowToProvRecord);
  const verification = verifyProvChain(allRecords.map(toPureProvAuditEntry));
  const records = allRecords.slice(-limit).reverse();
  return { records, verification };
}

export async function insertEntityNoteInTx(
  tx: Pick<PgTransaction, 'query'>,
  input: {
    entityKey: string;
    authorType: 'system' | 'action' | 'guardrail' | 'playbook' | 'agent' | 'evolution';
    authorLabel: string;
    simTime: number;
    semanticVersion: string;
    auditId: string | null;
    status: 'committed' | 'rejected' | 'evolved' | 'agent_note' | 'rolled_back';
    titleZh: string;
    titleEn: string;
    bodyZh: string;
    bodyEn: string;
    deltaSummaryZh?: string;
    deltaSummaryEn?: string;
  },
): Promise<string> {
  const noteId = nextCityId('NOTE');
  const nowIso = new Date().toISOString();
  await tx.query(
    `INSERT INTO ops.entity_notes (
      note_id, entity_key, author_type, author_label, sim_time, semantic_version,
      audit_id, status, title_zh, title_en, body_zh, body_en,
      delta_summary_zh, delta_summary_en, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      noteId,
      input.entityKey,
      input.authorType,
      input.authorLabel,
      Math.round(input.simTime),
      input.semanticVersion,
      input.auditId,
      input.status,
      input.titleZh,
      input.titleEn,
      input.bodyZh,
      input.bodyEn,
      input.deltaSummaryZh ?? '',
      input.deltaSummaryEn ?? '',
      nowIso,
    ],
  );
  return noteId;
}
