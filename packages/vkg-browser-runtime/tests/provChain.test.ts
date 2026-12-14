import { describe, expect, it } from 'vitest';
import {
  GENESIS_HASH,
  buildProvEntry,
  canonicalizeJson,
  sha256Hex,
  verifyProvChain,
  type ProvAuditEntry,
} from '../src/provChain';

describe('canonicalizeJson & sha256Hex', () => {
  it('produces identical canonical JSON regardless of key order and omits undefined object keys', () => {
    const a = {
      z: 1,
      a: { y: true, x: [3, 2, { b: 'hi', a: null }] },
      dropped: undefined,
      ts: new Date('2026-12-02T00:00:00.000Z'),
    };
    const b = {
      ts: '2026-12-02T00:00:00.000Z',
      a: { x: [3, 2, { a: null, b: 'hi', skip: undefined }], y: true },
      z: 1,
    };

    expect(canonicalizeJson(a)).toBe(canonicalizeJson(b));
    expect(canonicalizeJson(a)).toBe(
      '{"a":{"x":[3,2,{"a":null,"b":"hi"}],"y":true},"ts":"2026-12-02T00:00:00.000Z","z":1}',
    );
    expect(canonicalizeJson(-0)).toBe('0');
    expect(canonicalizeJson(Number.NaN)).toBe('null');
    expect(canonicalizeJson([1, undefined, 2])).toBe('[1,null,2]');
    expect(canonicalizeJson(42n)).toBe('"42"');
  });

  it('rejects circular structures cleanly', () => {
    const cyclic: Record<string, unknown> = { name: 'loop' };
    cyclic.self = cyclic;
    expect(() => canonicalizeJson(cyclic)).toThrow(TypeError);
  });

  it('computes RFC 4634 SHA-256 vectors purely via @noble/hashes without crypto.subtle', () => {
    const originalCrypto = globalThis.crypto;
    try {
      // Simulate non-HTTPS LAN HTTP context where window.crypto.subtle is undefined.
      Object.defineProperty(globalThis, 'crypto', {
        value: { subtle: undefined },
        configurable: true,
      });

      expect(sha256Hex('')).toBe(
        'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      );
      expect(sha256Hex('abc')).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
      expect(sha256Hex('电网合规审计')).toHaveLength(64);
      expect(sha256Hex('电网合规审计')).toBe(sha256Hex('电网合规审计'));
    } finally {
      Object.defineProperty(globalThis, 'crypto', {
        value: originalCrypto,
        configurable: true,
      });
    }
  });
});

describe('PROV-O audit hash chain', () => {
  it('validates an empty chain against GENESIS_HASH', () => {
    expect(GENESIS_HASH).toBe('0'.repeat(64));
    expect(verifyProvChain([])).toEqual({
      valid: true,
      length: 0,
      brokenAt: null,
      headHash: GENESIS_HASH,
    });
  });

  it('builds and verifies a multi-step audit chain even after JSONB key reordering', () => {
    const e1 = buildProvEntry(GENESIS_HASH, {
      id: 'prov-001',
      seq: 1,
      timestamp: '2026-12-02T01:00:00.000Z',
      actionType: 'close_tie_switch',
      actor: 'dispatcher-01',
      status: 'rejected',
      summary: 'SHACL blocked overload at 94.5%',
      beforeState: { switchState: 'OPEN', loadingPct: 45.0 },
      afterState: { switchState: 'OPEN', loadingPct: 45.0 },
      shaclReport: {
        conforms: false,
        blocked: true,
        violationCount: 1,
        warningCount: 0,
        infoCount: 0,
        results: [
          {
            severity: 'Violation',
            focusNode: 'http://vkg.demo/grid#eval_1',
            path: 'http://vkg.demo/grid#simulatedMaxLoadingPercent',
            message: 'Loading exceeds 85%',
            sourceConstraintComponent:
              'http://www.w3.org/ns/shacl#MaxInclusiveConstraintComponent',
            sourceShape: '_:b1',
          },
        ],
        durationMs: 2.5,
      },
      semanticVersion: 'v1.0',
    });

    const e2 = buildProvEntry(e1.entryHash, {
      id: 'prov-002',
      seq: 2,
      timestamp: '2026-12-02T01:01:00.000Z',
      actionType: 'close_tie_switch',
      actor: 'dispatcher-01',
      status: 'committed',
      summary: 'Closed SW-TIE-1 after load shedding (74.2%)',
      beforeState: { switchState: 'OPEN', loadingPct: 45.0 },
      afterState: { switchState: 'CLOSED', loadingPct: 74.2 },
      semanticVersion: 'v1.0',
      metadata: { txMode: 'single-transaction' },
    });

    const e3 = buildProvEntry(e2.entryHash, {
      id: 'prov-003',
      seq: 3,
      timestamp: '2026-12-02T01:02:00.000Z',
      actionType: 'rollback_action',
      actor: 'dispatcher-01',
      status: 'rolled_back',
      summary: 'Reverted prov-002',
      beforeState: { switchState: 'CLOSED', loadingPct: 74.2 },
      afterState: { switchState: 'OPEN', loadingPct: 45.0 },
      semanticVersion: 'v1.0',
      rolledBackEntryId: 'prov-002',
    });

    const chain: ProvAuditEntry[] = [e1, e2, e3];
    const check = verifyProvChain(chain);
    expect(check).toEqual({
      valid: true,
      length: 3,
      brokenAt: null,
      headHash: e3.entryHash,
    });

    // Simulate PostgreSQL JSONB reordering keys on round-trip.
    const reorderedE2: ProvAuditEntry = {
      ...e2,
      beforeState: { loadingPct: 45.0, switchState: 'OPEN' },
      afterState: { loadingPct: 74.2, switchState: 'CLOSED' },
    };
    expect(verifyProvChain([e1, reorderedE2, e3]).valid).toBe(true);
  });

  it('immediately detects any tampered field or broken prevHash link with exact brokenAt index', () => {
    const e1 = buildProvEntry(GENESIS_HASH, {
      id: 'prov-1',
      seq: 1,
      timestamp: '2026-12-02T01:00:00.000Z',
      actionType: 'shed_load',
      actor: 'operator',
      status: 'committed',
      summary: 'Shed 1.5 MW',
      beforeState: { loadMw: 5.0 },
      afterState: { loadMw: 3.5 },
      semanticVersion: 'v1.0',
    });

    const e2 = buildProvEntry(e1.entryHash, {
      id: 'prov-2',
      seq: 2,
      timestamp: '2026-12-02T01:01:00.000Z',
      actionType: 'evolve_v1_1',
      actor: 'architect',
      status: 'evolved',
      summary: 'Switched to v1.1',
      beforeState: { version: 'v1.0' },
      afterState: { version: 'v1.1' },
      semanticVersion: 'v1.1',
    });

    const e3 = buildProvEntry(e2.entryHash, {
      id: 'prov-3',
      seq: 3,
      timestamp: '2026-12-02T01:02:00.000Z',
      actionType: 'reset_demo',
      actor: 'operator',
      status: 'reset',
      summary: 'Reset business tables preserving audit',
      beforeState: { version: 'v1.1' },
      afterState: { version: 'v1.0' },
      semanticVersion: 'v1.0',
    });

    // Case 1: Tamper with payload field on index 1.
    const tamperedPayload = [e1, { ...e2, summary: 'Tampered summary' }, e3];
    const r1 = verifyProvChain(tamperedPayload);
    expect(r1.valid).toBe(false);
    expect(r1.brokenAt).toBe(1);

    // Case 2: Tamper with nested state on index 0.
    const tamperedNested = [
      { ...e1, afterState: { loadMw: 3.6 } },
      e2,
      e3,
    ];
    const r2 = verifyProvChain(tamperedNested);
    expect(r2.valid).toBe(false);
    expect(r2.brokenAt).toBe(0);

    // Case 3: Re-hash tampered index 1 without updating index 2 -> link breaks at index 2.
    const forgedE2 = buildProvEntry(e1.entryHash, {
      ...e2,
      summary: 'Forged summary',
    });
    const r3 = verifyProvChain([e1, forgedE2, e3]);
    expect(r3.valid).toBe(false);
    expect(r3.brokenAt).toBe(2);

    // Case 4: Wrong genesis hash breaks at index 0.
    const r4 = verifyProvChain([e1, e2, e3], 'f'.repeat(64));
    expect(r4.valid).toBe(false);
    expect(r4.brokenAt).toBe(0);
  });
});
