export type SoloLayer = 1 | 2 | 3 | 4 | null;
export function layerMask(solo: SoloLayer) {
  return {
    data: !solo || solo === 1,
    mapping: !solo || solo === 2,
    graph: !solo || solo === 3,
    ontology: !solo || solo === 4,
    connectors: !solo,
  };
}
export function resolveLayer(query: string): SoloLayer | undefined {
  if (/全部.*层|all (?:4 )?layers/i.test(query)) return null;
  if (!/层|layer|\bL[1-4]\b/i.test(query)) return;
  const n = query.match(/(?:第|L|layer)\s*([1-4一二三四])/i)?.[1];
  if (n) return (Number(n) || '一二三四'.indexOf(n) + 1) as SoloLayer;
  if (/本体|图谱|ontology|graph/i.test(query)) return 3;
  if (/映射|mapping/i.test(query)) return 2;
  if (/数据源|source/i.test(query)) return 1;
  if (/智能体|动作|agent|actions?/i.test(query)) return 4;
}
