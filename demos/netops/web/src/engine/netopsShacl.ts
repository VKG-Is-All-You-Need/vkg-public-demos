/**
 * RDF Turtle data-graph builders and SHACL report adapters for `demo-netops`.
 *
 * Uses exact XSD datatypes (`^^xsd:double`, `^^xsd:integer`, `^^xsd:boolean`)
 * so W3C SHACL validation via `shacl-engine` (`web/src/runtime/shaclRuntime.ts`)
 * matches `demos/netops/backend/actions.py` & `evolution.py` (`pyshacl`) 1:1.
 */
import type { ShaclReport as RuntimeShaclReport } from 'vkg-browser-runtime/shaclRuntime';
import type { ShaclReport as NetOpsShaclReport, ShaclViolation } from '../types';

const NETOPS_NS = 'https://netops.vkg.local/ontology/';
const RES_NS = 'https://netops.vkg.local/resource/';
const NORIA_NS = 'https://w3id.org/noria/ontology/';
const OTEL_NS = 'https://opentelemetry.io/semantic-conventions/';

const TURTLE_PREFIXES = `@prefix rdf:    <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix xsd:    <http://www.w3.org/2001/XMLSchema#> .
@prefix noria:  <${NORIA_NS}> .
@prefix otel:   <${OTEL_NS}> .
@prefix netops: <${NETOPS_NS}> .
@prefix res:    <${RES_NS}> .
`;

function escapeTurtleString(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function iriToken(segment: string): string {
  return encodeURIComponent(segment).replace(/%2F/gi, '/');
}

function doubleLit(n: number): string {
  return `"${Number(n)}"^^xsd:double`;
}

function intLit(n: number): string {
  return `"${Math.trunc(n)}"^^xsd:integer`;
}

function boolLit(b: boolean): string {
  return `"${b ? 'true' : 'false'}"^^xsd:boolean`;
}

function strLit(s: string): string {
  return `"${escapeTurtleString(s)}"`;
}

export interface BuiltShaclGraph {
  dataTurtle: string;
  valueLookup: Map<string, string>;
}

export function buildIsolateDataGraph(params: {
  linkId: string;
  tier1Impacts: Array<{ appId: string; remainingHealthyActiveUplinks: number }>;
  freezePolicySatisfied: boolean;
  rdmaImpacts: Array<{
    sliceId: string;
    projectedEcnDropPct: number;
    remainingHealthyActiveUplinks: number;
  }>;
}): BuiltShaclGraph {
  const blocks: string[] = [TURTLE_PREFIXES];
  const valueLookup = new Map<string, string>();

  for (const impact of params.tier1Impacts) {
    const focusIri = `${RES_NS}impact/${iriToken(impact.appId)}`;
    blocks.push(
      `<${focusIri}> a netops:Tier1ImpactProjection ;\n` +
        `    netops:appId ${strLit(impact.appId)} ;\n` +
        `    netops:remainingHealthyActiveUplinks ${intLit(impact.remainingHealthyActiveUplinks)} .`,
    );
    valueLookup.set(
      `${focusIri}|${NETOPS_NS}remainingHealthyActiveUplinks`,
      String(impact.remainingHealthyActiveUplinks),
    );
  }

  const govIri = `${RES_NS}governance/isolate-${iriToken(params.linkId)}`;
  blocks.push(
    `<${govIri}> a netops:ProposedActionGovernance ;\n` +
      `    netops:freezePolicySatisfied ${boolLit(params.freezePolicySatisfied)} .`,
  );
  valueLookup.set(
    `${govIri}|${NETOPS_NS}freezePolicySatisfied`,
    String(params.freezePolicySatisfied),
  );

  for (const rdma of params.rdmaImpacts) {
    const sliceIri = `${RES_NS}rdma/${iriToken(rdma.sliceId)}`;
    blocks.push(
      `<${sliceIri}> a noria:RdmaGpuSlice ;\n` +
        `    netops:sliceId ${strLit(rdma.sliceId)} ;\n` +
        `    netops:projectedEcnDropPct ${doubleLit(rdma.projectedEcnDropPct)} ;\n` +
        `    netops:remainingHealthyActiveUplinks ${intLit(rdma.remainingHealthyActiveUplinks)} .`,
    );
    valueLookup.set(
      `${sliceIri}|${NETOPS_NS}projectedEcnDropPct`,
      String(rdma.projectedEcnDropPct),
    );
    valueLookup.set(
      `${sliceIri}|${NETOPS_NS}remainingHealthyActiveUplinks`,
      String(rdma.remainingHealthyActiveUplinks),
    );
  }

  return { dataTurtle: blocks.join('\n\n') + '\n', valueLookup };
}

export function buildRerouteDataGraph(params: {
  sourceLinkId: string;
  backupLinkId: string;
  projectedUtilizationPct: number;
  targetLinkStatus: string;
  opticalRxDbm: number;
  freezePolicySatisfied: boolean;
}): BuiltShaclGraph {
  const valueLookup = new Map<string, string>();
  const propIri = `${RES_NS}reroute/${iriToken(params.sourceLinkId)}-to-${iriToken(params.backupLinkId)}`;
  const govIri = `${RES_NS}governance/reroute-${iriToken(params.sourceLinkId)}`;

  const dataTurtle =
    `${TURTLE_PREFIXES}\n` +
    `<${propIri}> a netops:ProposedTrafficReroute ;\n` +
    `    netops:projectedUtilizationPct ${doubleLit(params.projectedUtilizationPct)} ;\n` +
    `    netops:targetLinkStatus ${strLit(params.targetLinkStatus)} ;\n` +
    `    otel:opticalRxDbm ${doubleLit(params.opticalRxDbm)} .\n\n` +
    `<${govIri}> a netops:ProposedActionGovernance ;\n` +
    `    netops:freezePolicySatisfied ${boolLit(params.freezePolicySatisfied)} .\n`;

  valueLookup.set(
    `${propIri}|${NETOPS_NS}projectedUtilizationPct`,
    String(params.projectedUtilizationPct),
  );
  valueLookup.set(`${propIri}|${NETOPS_NS}targetLinkStatus`, params.targetLinkStatus);
  valueLookup.set(`${propIri}|${OTEL_NS}opticalRxDbm`, String(params.opticalRxDbm));
  valueLookup.set(
    `${govIri}|${NETOPS_NS}freezePolicySatisfied`,
    String(params.freezePolicySatisfied),
  );

  return { dataTurtle, valueLookup };
}

export function buildRollbackChangeDataGraph(params: {
  crId: string;
  rollbackReady: boolean;
  crStatus: string;
}): BuiltShaclGraph {
  const valueLookup = new Map<string, string>();
  const nodeIri = `${RES_NS}rollback/${iriToken(params.crId)}`;

  const dataTurtle =
    `${TURTLE_PREFIXES}\n` +
    `<${nodeIri}> a netops:ProposedChangeRollback ;\n` +
    `    netops:rollbackReady ${boolLit(params.rollbackReady)} ;\n` +
    `    netops:crStatus ${strLit(params.crStatus)} .\n`;

  valueLookup.set(`${nodeIri}|${NETOPS_NS}rollbackReady`, String(params.rollbackReady));
  valueLookup.set(`${nodeIri}|${NETOPS_NS}crStatus`, params.crStatus);

  return { dataTurtle, valueLookup };
}

/**
 * Positive and negative RDMA sample graphs mirroring `demos/netops/backend/evolution.py`
 * (`_run_v11_shacl_sample_checks`) for `runShaclSelfTest`.
 */
export function buildV11RdmaSelfTestGraphs(): {
  positiveTurtle: string;
  negativeTurtle: string;
  negativeValueLookup: Map<string, string>;
} {
  const positiveTurtle =
    `${TURTLE_PREFIXES}\n` +
    `<${RES_NS}rdma/SAMPLE-OK> a noria:RdmaGpuSlice ;\n` +
    `    netops:projectedEcnDropPct ${doubleLit(0.002)} ;\n` +
    `    netops:remainingHealthyActiveUplinks ${intLit(1)} .\n`;

  const badIri = `${RES_NS}rdma/SAMPLE-VIOLATION`;
  const negativeTurtle =
    `${TURTLE_PREFIXES}\n` +
    `<${badIri}> a noria:RdmaGpuSlice ;\n` +
    `    netops:projectedEcnDropPct ${doubleLit(0.045)} ;\n` +
    `    netops:remainingHealthyActiveUplinks ${intLit(0)} .\n`;

  const negativeValueLookup = new Map<string, string>([
    [`${badIri}|${NETOPS_NS}projectedEcnDropPct`, '0.045'],
    [`${badIri}|${NETOPS_NS}remainingHealthyActiveUplinks`, '0'],
  ]);

  return { positiveTurtle, negativeTurtle, negativeValueLookup };
}

export function formatShaclReportText(
  report: RuntimeShaclReport,
  semanticVersion: string,
  violations: ShaclViolation[],
): string {
  const lines: string[] = [
    `Validation Report (shacl-engine · semantic ${semanticVersion})`,
    `Conforms: ${report.conforms ? 'True' : 'False'}`,
    `Duration: ${report.durationMs} ms`,
  ];
  if (violations.length > 0) {
    lines.push(`Results (${violations.length}):`);
    for (const v of violations) {
      lines.push(`Constraint Violation (${v.severity}):`);
      if (v.source_shape) lines.push(`\tSource Shape: ${v.source_shape}`);
      if (v.focus_node) lines.push(`\tFocus Node: ${v.focus_node}`);
      if (v.path) lines.push(`\tResult Path: ${v.path}`);
      if (v.value !== null) lines.push(`\tValue: ${v.value}`);
      lines.push(`\tMessage: ${v.message}`);
    }
  }
  return lines.join('\n');
}

export function toNetOpsShaclReport(
  report: RuntimeShaclReport,
  semanticVersion: string,
  valueLookup?: Map<string, string>,
): NetOpsShaclReport {
  const violations: ShaclViolation[] = report.results.map((item) => {
    const key = `${item.focusNode}|${item.path}`;
    const value = valueLookup?.get(key) ?? null;
    return {
      focus_node: item.focusNode || null,
      path: item.path || null,
      value,
      source_shape: item.sourceShape || null,
      severity: item.severity,
      message: item.message,
    };
  });

  return {
    semantic_version: semanticVersion,
    conforms: !report.blocked && report.conforms,
    violation_count: report.violationCount,
    violations,
    report_text: formatShaclReportText(report, semanticVersion, violations),
  };
}
