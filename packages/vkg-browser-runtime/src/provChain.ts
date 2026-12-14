import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { ShaclReport } from './shaclRuntime';

export const GENESIS_HASH = '0'.repeat(64);

export type ProvAuditStatus =
  | 'committed'
  | 'rejected'
  | 'rolled_back'
  | 'evolved'
  | 'reset';

export interface ProvAuditEntry {
  id: string;
  seq: number;
  timestamp: string;
  actionType: string;
  actor: string;
  status: ProvAuditStatus;
  summary: string;
  beforeState: unknown;
  afterState: unknown;
  shaclReport?: ShaclReport;
  semanticVersion: string;
  prevHash: string;
  entryHash: string;
  rolledBackEntryId?: string;
  metadata?: Record<string, unknown>;
}

export type ProvAuditPayload = Omit<ProvAuditEntry, 'prevHash' | 'entryHash'>;

export interface ProvChainVerification {
  valid: boolean;
  length: number;
  brokenAt: number | null;
  headHash: string;
  reason?: string;
}

function compareCodeUnits(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function serializeCanonical(value: unknown, seen: WeakSet<object>): string {
  if (value === null || value === undefined) {
    return 'null';
  }

  const valueType = typeof value;
  if (valueType === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (valueType === 'number') {
    return Number.isFinite(value as number) ? JSON.stringify(value) : 'null';
  }
  if (valueType === 'bigint') {
    return JSON.stringify((value as bigint).toString());
  }
  if (valueType === 'string') {
    return JSON.stringify(value);
  }
  if (valueType === 'function' || valueType === 'symbol') {
    return 'null';
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? 'null'
      : JSON.stringify(value.toISOString());
  }

  const obj = value as Record<string, unknown>;

  if (typeof obj.toJSON === 'function') {
    return serializeCanonical(
      (obj as { toJSON: () => unknown }).toJSON(),
      seen,
    );
  }

  if (seen.has(obj)) {
    throw new TypeError('Cannot canonicalize circular JSON structure.');
  }
  seen.add(obj);

  try {
    if (Array.isArray(value)) {
      const items = value.map((item) => {
        if (
          item === undefined ||
          typeof item === 'function' ||
          typeof item === 'symbol'
        ) {
          return 'null';
        }
        return serializeCanonical(item, seen);
      });
      return `[${items.join(',')}]`;
    }

    const keys = Object.keys(obj).sort(compareCodeUnits);
    const entries: string[] = [];
    for (const key of keys) {
      const prop = obj[key];
      if (
        prop === undefined ||
        typeof prop === 'function' ||
        typeof prop === 'symbol'
      ) {
        continue;
      }
      entries.push(`${JSON.stringify(key)}:${serializeCanonical(prop, seen)}`);
    }
    return `{${entries.join(',')}}`;
  } finally {
    seen.delete(obj);
  }
}

/**
 * Deterministic recursive JSON serializer with UTF-16 code-unit sorted keys.
 * Guarantees byte-identical output across browsers, Node, and Postgres JSONB round-trips.
 */
export function canonicalizeJson(value: unknown): string {
  return serializeCanonical(value, new WeakSet<object>());
}

/**
 * Pure-JS SHA-256 hex digest using `@noble/hashes/sha2.js`.
 * Safe in non-HTTPS LAN HTTP contexts where `window.crypto.subtle` is undefined.
 */
export function sha256Hex(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)));
}

/**
 * Computes the deterministic SHA-256 hash of a PROV-O audit payload bound to `prevHash`.
 */
export function computeProvEntryHash(
  prevHash: string,
  payload: ProvAuditPayload,
): string {
  const { entryHash: _ignored, ...rest } = payload as Record<string, unknown>;
  void _ignored;
  const canonical = canonicalizeJson({
    ...rest,
    prevHash,
  });
  return sha256Hex(canonical);
}

/**
 * Constructs a tamper-evident PROV-O audit chain entry linked to `prevHash`.
 */
export function buildProvEntry(
  prevHash: string,
  payload: ProvAuditPayload,
): ProvAuditEntry {
  const entryHash = computeProvEntryHash(prevHash, payload);
  return {
    ...payload,
    prevHash,
    entryHash,
  };
}

/**
 * Verifies every link and recomputed SHA-256 digest in an ordered PROV-O audit chain.
 */
export function verifyProvChain(
  entries: readonly ProvAuditEntry[],
  genesisHash: string = GENESIS_HASH,
): ProvChainVerification {
  if (entries.length === 0) {
    return {
      valid: true,
      length: 0,
      brokenAt: null,
      headHash: genesisHash,
    };
  }

  let expectedPrevHash = genesisHash;
  const headHash = entries[entries.length - 1].entryHash;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];

    if (entry.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        length: entries.length,
        brokenAt: i,
        headHash,
        reason: `Broken prevHash link at index ${i}: expected ${expectedPrevHash}, got ${entry.prevHash}`,
      };
    }

    const expectedEntryHash = computeProvEntryHash(entry.prevHash, entry);
    if (entry.entryHash !== expectedEntryHash) {
      return {
        valid: false,
        length: entries.length,
        brokenAt: i,
        headHash,
        reason: `Entry hash mismatch at index ${i}: expected ${expectedEntryHash}, got ${entry.entryHash}`,
      };
    }

    expectedPrevHash = entry.entryHash;
  }

  return {
    valid: true,
    length: entries.length,
    brokenAt: null,
    headHash,
  };
}
