import { describe, expect, it } from 'vitest';
import { setLocale } from 'vkg-i18n';
import {
  NET_LINKS,
  NET_NODES,
  getDualAgentComparison,
  nodeName,
  runBoundaryQuery,
} from './network';

const CJK_REGEX = /[\u4e00-\u9fff]/;

describe('cisco-netops model & bilingual integrity', () => {
  it('models 5 Cisco routers and 3 core assets with valid links', () => {
    const routers = NET_NODES.filter((n) => n.role !== 'asset');
    const assets = NET_NODES.filter((n) => n.role === 'asset');
    expect(routers).toHaveLength(5);
    expect(assets).toHaveLength(3);
    const ids = new Set(NET_NODES.map((n) => n.id));
    for (const link of NET_LINKS) {
      expect(ids.has(link.from)).toBe(true);
      expect(ids.has(link.to)).toBe(true);
    }
  });

  it('flags WAN-BACKUP risk before repair and clears risk after repair', () => {
    setLocale('zh', { persist: false, syncDocument: false, syncUrl: false });
    const before = runBoundaryQuery(false);
    expect(before.hits.some((h) => h.id === 'wan' && h.risk)).toBe(true);

    const after = runBoundaryQuery(true);
    expect(after.hits.some((h) => h.risk)).toBe(false);
  });

  it('produces zero CJK characters in English mode across comparison & nodes', () => {
    setLocale('en', { persist: false, syncDocument: false, syncUrl: false });
    const cmp = getDualAgentComparison();
    expect(cmp.traditional.score).toBe('2/3');
    expect(cmp.ontology.score).toBe('3/3');
    expect(CJK_REGEX.test(JSON.stringify(cmp))).toBe(false);
    for (const n of NET_NODES) {
      expect(CJK_REGEX.test(nodeName(n))).toBe(false);
      expect(CJK_REGEX.test(n.triples(false))).toBe(false);
      expect(CJK_REGEX.test(n.triples(true))).toBe(false);
    }
  });
});
