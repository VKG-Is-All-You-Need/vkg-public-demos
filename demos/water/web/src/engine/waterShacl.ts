/**
 * W3C SHACL guardrail bridge for `demo-water` powered by the shared browser runtime
 * (`src/runtime/shaclRuntime.ts` -> `shacl-engine@0.1.5` + `n3@2.13.12`).
 *
 * Loads verbatim `demos/water/semantic/{v1.0,v1.1}/shapes.ttl` via Vite `?raw` imports
 * (zero rule drift from the canonical Turtle shapes).
 */

import {
  runShaclSelfTest,
  validateShaclTurtle,
  type ShaclReport as RuntimeShaclReport,
  type ShaclSelfTestResult,
} from 'vkg-browser-runtime/shaclRuntime';
import type { ShaclReport as UiShaclReport, ShaclViolation } from '../types';
import type { WaterHydraulicSimResult } from './waterHydraulic';

export interface ShaclFacilityRow {
  facility_id: string;
  name: string;
  facility_type: string;
  is_critical: boolean;
  min_pressure_m: number;
  served_by_node_id: string;
}

export interface ShaclPumpRow {
  pump_id: string;
  name: string;
  speed_multiplier: number;
}

export interface ShaclCrewRow {
  crew_id: string;
  name: string;
  status: string;
}

export interface ShaclDrainRow {
  drain_id: string;
  name: string;
  water_level_cm: number;
}

export interface WaterShaclValidationOutput {
  uiReport: UiShaclReport;
  runtimeReport: RuntimeShaclReport;
  dataTurtle: string;
}

interface EntityMeta {
  entityId: string;
  entityName: string;
  valuesByPath: Record<string, unknown>;
}

function escapeTurtleString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r');
}

function formatDoubleLiteral(value: number): string {
  const num = Number(value);
  return `"${Number.isFinite(num) ? String(num) : '0'}"^^xsd:double`;
}

function localName(iri: string): string {
  if (!iri) return '';
  const hashIdx = iri.lastIndexOf('#');
  if (hashIdx >= 0 && hashIdx < iri.length - 1) {
    return iri.slice(hashIdx + 1);
  }
  const slashIdx = iri.lastIndexOf('/');
  if (slashIdx >= 0 && slashIdx < iri.length - 1) {
    return iri.slice(slashIdx + 1);
  }
  return iri;
}

function roundValueIfNumeric(val: unknown): unknown {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.round(val * 1000) / 1000;
  }
  return val;
}

/**
 * Serialize proposed post-action water network state into RDF Turtle and validate
 * it against the canonical `demos/water/semantic/<version>/shapes.ttl` via `shacl-engine`.
 */
export async function validateProposedWaterActionShacl(input: {
  activeVersion: string;
  shapesTurtle: string;
  simResult: WaterHydraulicSimResult;
  facilities: readonly ShaclFacilityRow[];
  pumps: readonly ShaclPumpRow[];
  candidateCrews?: readonly ShaclCrewRow[];
  stormwaterDrains?: readonly ShaclDrainRow[];
}): Promise<WaterShaclValidationOutput> {
  const lines: string[] = [
    '@prefix rdf:    <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .',
    '@prefix xsd:    <http://www.w3.org/2001/XMLSchema#> .',
    '@prefix s4watr: <https://saref.etsi.org/saref4watr/> .',
    '@prefix water:  <https://vkg.city/water#> .',
    '',
  ];

  const entityMeta = new Map<string, EntityMeta>();
  let tripleCount = 0;

  // 1. Critical facilities (Hospitals, Fire Hydrants, Water Plant)
  for (const fac of input.facilities) {
    if (!fac.is_critical) continue;
    const uri = `https://vkg.city/water/facility/${fac.facility_id}`;
    const nodeState = input.simResult.nodes[fac.served_by_node_id];
    const simP = nodeState ? Number(nodeState.pressure_m) : 0.0;

    const types = ['water:CriticalFacility'];
    if (fac.facility_type === 'hospital') {
      types.push('water:Hospital');
    } else if (fac.facility_type === 'fire_hydrant') {
      types.push('water:FireHydrant');
    }

    lines.push(`<${uri}> a ${types.join(' , ')} ;`);
    lines.push(`    water:entityId "${escapeTurtleString(fac.facility_id)}"^^xsd:string ;`);
    lines.push(`    water:name "${escapeTurtleString(fac.name)}"^^xsd:string ;`);
    lines.push(`    water:simulatedPressureM ${formatDoubleLiteral(simP)} .`);
    lines.push('');

    tripleCount += types.length + 3;
    entityMeta.set(uri, {
      entityId: fac.facility_id,
      entityName: fac.name,
      valuesByPath: { simulatedPressureM: simP },
    });
  }

  // 2. Monitored junctions (skip reservoir N-9 and elevated tank N-2)
  for (const [nodeId, nstate] of Object.entries(input.simResult.nodes)) {
    if (nodeId === 'N-9' || nodeId === 'N-2') continue;
    const uri = `https://vkg.city/water/node/${nodeId}`;
    const simP = Number(nstate.pressure_m);

    lines.push(`<${uri}> a water:MonitoredJunction ;`);
    lines.push(`    water:entityId "${escapeTurtleString(nodeId)}"^^xsd:string ;`);
    lines.push(`    water:simulatedPressureM ${formatDoubleLiteral(simP)} .`);
    lines.push('');

    tripleCount += 3;
    entityMeta.set(uri, {
      entityId: nodeId,
      entityName: `管网节点 ${nodeId}`,
      valuesByPath: { simulatedPressureM: simP },
    });
  }

  // 3. Proposed Pump speeds
  for (const pump of input.pumps) {
    const uri = `https://vkg.city/water/pump/${pump.pump_id}`;
    const speed = Number(pump.speed_multiplier);

    lines.push(`<${uri}> a s4watr:Pump ;`);
    lines.push(`    water:entityId "${escapeTurtleString(pump.pump_id)}"^^xsd:string ;`);
    lines.push(`    water:speedMultiplier ${formatDoubleLiteral(speed)} .`);
    lines.push('');

    tripleCount += 3;
    entityMeta.set(uri, {
      entityId: pump.pump_id,
      entityName: pump.name,
      valuesByPath: { speedMultiplier: speed },
    });
  }

  // 4. Candidate repair crews being dispatched
  for (const crew of input.candidateCrews ?? []) {
    const uri = `https://vkg.city/water/crew/${crew.crew_id}`;

    lines.push(`<${uri}> a water:DispatchCandidateCrew ;`);
    lines.push(`    water:entityId "${escapeTurtleString(crew.crew_id)}"^^xsd:string ;`);
    lines.push(`    water:priorStatus "${escapeTurtleString(String(crew.status))}" .`);
    lines.push('');

    tripleCount += 3;
    entityMeta.set(uri, {
      entityId: crew.crew_id,
      entityName: crew.name,
      valuesByPath: { priorStatus: String(crew.status) },
    });
  }

  // 5. Optional stormwater drains (v1.1 joint flood-risk check if passed)
  for (const drain of input.stormwaterDrains ?? []) {
    const uri = `https://vkg.city/water/drain/${drain.drain_id}`;
    const level = Number(drain.water_level_cm);

    lines.push(`<${uri}> a s4watr:StormwaterDrain ;`);
    lines.push(`    water:entityId "${escapeTurtleString(drain.drain_id)}"^^xsd:string ;`);
    lines.push(`    water:waterLevelCm ${formatDoubleLiteral(level)} .`);
    lines.push('');

    tripleCount += 3;
    entityMeta.set(uri, {
      entityId: drain.drain_id,
      entityName: drain.name,
      valuesByPath: { waterLevelCm: level },
    });
  }

  const dataTurtle = lines.join('\n');
  const runtimeReport = await validateShaclTurtle({
    shapesTurtle: input.shapesTurtle,
    dataTurtle,
    failOnWarning: false,
  });

  const violations: ShaclViolation[] = runtimeReport.results.map((item) => {
    const pathName = localName(item.path);
    const meta = entityMeta.get(item.focusNode);
    const fallbackId = localName(item.focusNode);
    const rawVal = meta?.valuesByPath[pathName] ?? null;

    return {
      focus_node: item.focusNode,
      entity_id: meta?.entityId ?? fallbackId,
      entity_name: meta?.entityName ?? item.focusNode,
      result_path: pathName,
      value: roundValueIfNumeric(rawVal),
      severity: item.severity,
      message: item.message,
      source_shape: localName(item.sourceShape),
    };
  });

  violations.sort((a, b) =>
    a.entity_id === b.entity_id
      ? a.result_path.localeCompare(b.result_path)
      : a.entity_id.localeCompare(b.entity_id),
  );

  const summaryText = runtimeReport.conforms
    ? `Validation Report\nConforms: True (shacl-engine, ${tripleCount} triples, ${runtimeReport.durationMs} ms)`
    : [
        `Validation Report`,
        `Conforms: False`,
        `Results (${violations.length}):`,
        ...violations.map(
          (v) =>
            `Constraint Violation in ${v.source_shape}: focusNode=${v.entity_id} path=${v.result_path} value=${String(v.value)} - ${v.message}`,
        ),
      ].join('\n');

  const uiReport: UiShaclReport = {
    conforms: runtimeReport.conforms && !runtimeReport.blocked,
    violations,
    summary_text: summaryText,
    graph_triples: tripleCount,
    shapes_file: `semantic/${input.activeVersion}/shapes.ttl`,
    active_version: input.activeVersion,
  };

  return {
    uiReport,
    runtimeReport,
    dataTurtle,
  };
}

/**
 * Run positive/negative W3C SHACL self-tests on `semantic/v1.1/shapes.ttl`
 * (normal drain 68.5 cm < 120.0 cm MUST conform; flood drain 142.0 cm >= 120.0 cm MUST fail).
 */
export async function runWaterV11StormwaterSelfTest(
  v11ShapesTurtle: string,
): Promise<ShaclSelfTestResult> {
  const positiveTurtle = `
@prefix xsd:    <http://www.w3.org/2001/XMLSchema#> .
@prefix s4watr: <https://saref.etsi.org/saref4watr/> .
@prefix water:  <https://vkg.city/water#> .

<https://vkg.city/water/drain/SAMPLE-OK> a s4watr:StormwaterDrain ;
    water:waterLevelCm "68.5"^^xsd:double .
`;

  const negativeTurtle = `
@prefix xsd:    <http://www.w3.org/2001/XMLSchema#> .
@prefix s4watr: <https://saref.etsi.org/saref4watr/> .
@prefix water:  <https://vkg.city/water#> .

<https://vkg.city/water/drain/SAMPLE-FLOOD> a s4watr:StormwaterDrain ;
    water:waterLevelCm "142.0"^^xsd:double .
`;

  return runShaclSelfTest({
    shapesTurtle: v11ShapesTurtle,
    positiveTurtle,
    negativeTurtle,
    failOnWarning: false,
  });
}

/**
 * Produce a clean unified diff between v1.0 and v1.1 Turtle files (matching
 * `difflib.unified_diff` style for the EvolutionPanel technical evidence drawer).
 */
export function computeUnifiedDiff(
  fromFile: string,
  toFile: string,
  fromText: string,
  toText: string,
  contextLines = 2,
): string {
  const a = fromText.split(/\r?\n/);
  const b = toText.split(/\r?\n/);
  const n = a.length;
  const m = b.length;

  // Compute LCS table (files are < 700 lines, so O(n*m) takes < 3 ms)
  const dp = new Int32Array((n + 1) * (m + 1));
  const stride = m + 1;
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
      } else {
        const down = dp[(i + 1) * stride + j];
        const right = dp[i * stride + (j + 1)];
        dp[i * stride + j] = down >= right ? down : right;
      }
    }
  }

  type Op = { kind: ' ' | '-' | '+'; line: string; oldLine: number; newLine: number };
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ kind: ' ', line: a[i], oldLine: i + 1, newLine: j + 1 });
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
      ops.push({ kind: '-', line: a[i], oldLine: i + 1, newLine: j + 1 });
      i += 1;
    } else {
      ops.push({ kind: '+', line: b[j], oldLine: i + 1, newLine: j + 1 });
      j += 1;
    }
  }
  while (i < n) {
    ops.push({ kind: '-', line: a[i], oldLine: i + 1, newLine: j + 1 });
    i += 1;
  }
  while (j < m) {
    ops.push({ kind: '+', line: b[j], oldLine: i + 1, newLine: j + 1 });
    j += 1;
  }

  // Group change indices into hunks with context
  const changeIndices: number[] = [];
  for (let idx = 0; idx < ops.length; idx += 1) {
    if (ops[idx].kind !== ' ') changeIndices.push(idx);
  }
  if (changeIndices.length === 0) return '';

  const hunks: Array<[number, number]> = [];
  let start = Math.max(0, changeIndices[0] - contextLines);
  let end = Math.min(ops.length - 1, changeIndices[0] + contextLines);
  for (let k = 1; k < changeIndices.length; k += 1) {
    const nextStart = Math.max(0, changeIndices[k] - contextLines);
    const nextEnd = Math.min(ops.length - 1, changeIndices[k] + contextLines);
    if (nextStart <= end + 1) {
      end = nextEnd;
    } else {
      hunks.push([start, end]);
      start = nextStart;
      end = nextEnd;
    }
  }
  hunks.push([start, end]);

  const out: string[] = [`--- ${fromFile}`, `+++ ${toFile}`];
  for (const [hStart, hEnd] of hunks) {
    const slice = ops.slice(hStart, hEnd + 1);
    const oldStart = slice[0].oldLine;
    const newStart = slice[0].newLine;
    const oldCount = slice.filter((o) => o.kind !== '+').length;
    const newCount = slice.filter((o) => o.kind !== '-').length;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const op of slice) {
      out.push(`${op.kind}${op.line}`);
    }
  }
  return out.join('\n') + '\n';
}
