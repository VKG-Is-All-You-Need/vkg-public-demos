import { readPacks, resolvePacks, effectiveShapes } from './cityEvolutionPacks';
import { Parser } from 'n3';
import {graphTurtle,type GraphEntity} from './graphWiki';
/**
 * W3C SHACL RDF Turtle projection & guardrail evaluator for `demos/city`.
 *
 * Reads live or in-transaction PGlite rows (independent of UI source toggles!),
 * serializes them into RDF Turtle matching `demos/city/semantic/{v1.0,v1.1}/shapes.ttl`,
 * and runs real W3C SHACL validation via `vkg-browser-runtime/shaclRuntime`.
 */
import type { PgTransaction } from 'vkg-browser-runtime/pgRuntime';
import {
  validateShaclTurtle,
  type ShaclReport,
} from 'vkg-browser-runtime/shaclRuntime';
import { CITY_SEMANTIC_BUNDLES, type SemanticVersionId } from './semanticBundles';

export interface CityShaclStateSnapshot {
  hospitals: Array<{
    id: number;
    nameZh: string;
    openAmbulanceRoutes: number;
  }>;
  signals: Array<{
    id: number;
    nameZh: string;
    greenNsSec: number;
    greenEwSec: number;
    pedestrianClearanceSec: number;
  }>;
  corridors: Array<{
    id: number;
    nameZh: string;
    corridorClearanceOk: boolean;
    bypassCapacityPct: number;
  }>;
  pumps: Array<{
    id: string;
    nameZh: string;
    powerPct: number;
    gridHeadroomOk: boolean;
  }>;
  floodSensors: Array<{
    id: string;
    nameZh: string;
    waterDepthCm: number;
    status: string;
    linkedPumpOperational: boolean;
  }>;
}

export interface CityShaclValidationResult {
  shapesTurtle: string;
  report: ShaclReport;
  dataTurtle: string;
  state: CityShaclStateSnapshot;
}

function escTurtle(text: string): string {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r');
}

function xsdInt(n: number): string {
  return `"${Math.round(n)}"^^xsd:integer`;
}

function xsdDouble(n: number): string {
  const s = Number.isFinite(n) ? String(n) : '0.0';
  return `"${s.includes('.') ? s : `${s}.0`}"^^xsd:double`;
}

export async function readShaclStateFromTx(
  tx: Pick<PgTransaction, 'query'>,
  activeVersion: SemanticVersionId,
  candidateCorridorIds: readonly number[] = [],
): Promise<CityShaclStateSnapshot> {
  const [hospRes, roadRes, sigRes, pumpRes] = await Promise.all([
    tx.query<{ id: number; name_zh: string }>(
      'SELECT id, name_zh FROM gis.buildings WHERE is_critical = TRUE ORDER BY id',
    ),
    tx.query<{
      id: number;
      name_zh: string;
      status: string;
      is_hospital_lifeline: boolean;
      emergency_priority: boolean;
      flood_depth_cm: number;
      capacity_factor: number;
    }>(
      'SELECT id, name_zh, status, is_hospital_lifeline, emergency_priority, flood_depth_cm, capacity_factor FROM gis.roads WHERE id <= 20 ORDER BY id',
    ),
    tx.query<{
      id: number;
      name_zh: string;
      green_ns_sec: number;
      green_ew_sec: number;
      pedestrian_clearance_sec: number;
    }>(
      'SELECT id, name_zh, green_ns_sec, green_ew_sec, pedestrian_clearance_sec FROM gis.intersections WHERE is_gate = FALSE ORDER BY id',
    ),
    tx.query<{
      id: string;
      name_zh: string;
      power_pct: number;
      grid_headroom_ok: boolean;
    }>('SELECT id, name_zh, power_pct, grid_headroom_ok FROM ops.drainage_pumps ORDER BY id'),
  ]);

  const openLifelines = roadRes.rows.filter(
    (r) => Boolean(r.is_hospital_lifeline) && r.status === 'open',
  ).length;

  const candidateSet = new Set(candidateCorridorIds);
  const corridors = roadRes.rows
    .filter((r) => Boolean(r.emergency_priority) || candidateSet.has(Number(r.id)))
    .map((r) => ({
      id: Number(r.id),
      nameZh: r.name_zh,
      corridorClearanceOk: r.status === 'open' && Number(r.flood_depth_cm) < 35.0,
      bypassCapacityPct:
        r.status === 'closed'
          ? 0
          : Math.round(Number(r.capacity_factor) * (Number(r.flood_depth_cm) > 25 ? 50 : 100)),
    }));

  let floodSensors: CityShaclStateSnapshot['floodSensors'] = [];
  if (activeVersion === 'v1.1') {
    const existsRes = await tx.query<{ exists: boolean }>(
      "SELECT to_regclass('hydro_ext.flood_sensors') IS NOT NULL AS exists",
    );
    if (existsRes.rows[0]?.exists) {
      const fsRes = await tx.query<{
        id: string;
        name_zh: string;
        latest_depth_cm: number;
        status: string;
        pump_status: string;
      }>(`SELECT fs.id, fs.name_zh, fs.latest_depth_cm, fs.status,
       COALESCE(p.status, 'fault') AS pump_status
FROM hydro_ext.flood_sensors fs
LEFT JOIN ops.drainage_pumps p ON p.id = fs.linked_pump_id
ORDER BY fs.id`);
      floodSensors = fsRes.rows.map((r) => ({
        id: r.id,
        nameZh: r.name_zh,
        waterDepthCm: Number(r.latest_depth_cm),
        status: r.status,
        linkedPumpOperational: r.pump_status !== 'fault',
      }));
    }
  }

  return {
    hospitals: hospRes.rows.map((h) => ({
      id: Number(h.id),
      nameZh: h.name_zh,
      openAmbulanceRoutes: openLifelines,
    })),
    signals: sigRes.rows.map((s) => ({
      id: Number(s.id),
      nameZh: s.name_zh,
      greenNsSec: Number(s.green_ns_sec),
      greenEwSec: Number(s.green_ew_sec),
      pedestrianClearanceSec: Number(s.pedestrian_clearance_sec),
    })),
    corridors,
    pumps: pumpRes.rows.map((p) => ({
      id: p.id,
      nameZh: p.name_zh,
      powerPct: Number(p.power_pct),
      gridHeadroomOk: Boolean(p.grid_headroom_ok),
    })),
    floodSensors,
  };
}

export function buildCityCandidateTurtle(state: CityShaclStateSnapshot): string {
  const lines: string[] = [
    '@prefix rdf:  <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .',
    '@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .',
    '@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .',
    '@prefix city: <https://vkg.city/ontology#> .',
    '',
  ];

  for (const h of state.hospitals) {
    lines.push(`<https://vkg.city/entity/building/${h.id}> a city:Hospital ;`);
    lines.push(`    rdfs:label "${escTurtle(h.nameZh)}"@zh ;`);
    lines.push(`    city:openAmbulanceRoutes ${xsdInt(h.openAmbulanceRoutes)} .`);
    lines.push('');
  }

  for (const sig of state.signals) {
    lines.push(`<https://vkg.city/entity/node/${sig.id}> a city:TrafficSignal ;`);
    lines.push(`    rdfs:label "${escTurtle(sig.nameZh)}"@zh ;`);
    lines.push(`    city:greenNsSeconds ${xsdInt(sig.greenNsSec)} ;`);
    lines.push(`    city:greenSeconds ${xsdInt(sig.greenNsSec)} , ${xsdInt(sig.greenEwSec)} ;`);
    lines.push(`    city:pedestrianClearanceSec ${xsdInt(sig.pedestrianClearanceSec)} .`);
    lines.push('');
  }

  for (const cor of state.corridors) {
    lines.push(`<https://vkg.city/entity/edge/${cor.id}> a city:EmergencyCorridor ;`);
    lines.push(`    rdfs:label "${escTurtle(cor.nameZh)}"@zh ;`);
    lines.push(`    city:corridorClearanceOk ${cor.corridorClearanceOk ? 'true' : 'false'} ;`);
    lines.push(`    city:bypassCapacityPct ${xsdInt(cor.bypassCapacityPct)} .`);
    lines.push('');
  }

  for (const pump of state.pumps) {
    lines.push(`<https://vkg.city/entity/pump/${pump.id}> a city:DrainagePump ;`);
    lines.push(`    rdfs:label "${escTurtle(pump.nameZh)}"@zh ;`);
    lines.push(`    city:pumpPowerPct ${xsdInt(pump.powerPct)} ;`);
    lines.push(`    city:gridHeadroomOk ${pump.gridHeadroomOk ? 'true' : 'false'} .`);
    lines.push('');
  }

  for (const fs of state.floodSensors) {
    lines.push(`<https://vkg.city/entity/flood_sensor/${fs.id}> a city:FloodSensor ;`);
    lines.push(`    rdfs:label "${escTurtle(fs.nameZh)}"@zh ;`);
    lines.push(`    city:waterDepthCm ${xsdDouble(fs.waterDepthCm)} ;`);
    lines.push(`    city:sensorStatus "${escTurtle(fs.status)}"^^xsd:string ;`);
    lines.push(`    city:linkedPumpOperational ${fs.linkedPumpOperational ? 'true' : 'false'} .`);
    lines.push('');
  }

  return lines.join('\n');
}

export async function validateCityTxShacl(
  tx: Pick<PgTransaction, 'query'>,
  activeVersion: SemanticVersionId,
  candidateCorridorIds: readonly number[] = [],
  previewMinimum?: number,
): Promise<CityShaclValidationResult> {
  const state = await readShaclStateFromTx(tx, activeVersion, candidateCorridorIds);
  const graph = await tx.query<GraphEntity & import('./graphWiki').Activity>(
    "SELECT e.*,a.* FROM semantic.entities e LEFT JOIN semantic.actions a ON e.entity_key='action:'||a.op_id WHERE e.class_name IN (':TimeWindow',':IncidentEvent',':RootCauseEvent',':ActionType',':ActionExecution',':Document')",
  );
  const dataTurtle = [
    buildCityCandidateTurtle(state),
    ...graph.rows.map((e) =>
      graphTurtle(e.entity_key, e.class_name, [], e, e.class_name === ':ActionExecution' ? e : undefined),
    ),
  ].join('\n');
  const minimum = previewMinimum ?? resolvePacks(await readPacks(tx)).policy.greenMin;
  const shapesTurtle = effectiveShapes(CITY_SEMANTIC_BUNDLES[activeVersion], minimum);
  const report = await validateShaclTurtle({
    shapesTurtle,
    dataTurtle,
    failOnWarning: false,
  });
  return { report, dataTurtle, state, shapesTurtle };
}

export interface ShapeCheck {
  shape: string;
  focusNode: string | null;
  status: 'pass' | 'fail' | 'unevaluated';
}

// The shipped node shapes all use sh:targetClass. SHACL reports only violations,
// often on a property shape. Map these back to the parent and keep empty targets explicit.
export function describeShapeChecks(
  version: SemanticVersionId,
  dataTurtle: string,
  report: ShaclReport,
  shapesTurtle = CITY_SEMANTIC_BUNDLES[version].shaclTurtle,
): ShapeCheck[] {
  const sh = 'http://www.w3.org/ns/shacl#';
  const type = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
  const shapes = new Parser().parse(shapesTurtle);
  const types = new Parser().parse(dataTurtle).filter((q) => q.predicate.value === type);
  const checks: ShapeCheck[] = [];
  for (const row of shapes.filter((q) => q.predicate.value === type && q.object.value === sh + 'NodeShape')) {
    const shape = row.subject.value;
    const objects = (predicate: string) =>
      shapes
        .filter((q) => q.subject.value === shape && q.predicate.value === sh + predicate)
        .map((q) => q.object.value);
    const targets = objects('targetClass');
    const sources = [shape, ...objects('property')];
    const nodes = new Set(types.filter((q) => targets.includes(q.object.value)).map((q) => q.subject.value));
    if (!nodes.size) checks.push({ shape, focusNode: null, status: 'unevaluated' });
    for (const focusNode of nodes) {
      const failed = report.results.some((r) => r.focusNode === focusNode && sources.includes(r.sourceShape));
      checks.push({ shape, focusNode, status: failed ? 'fail' : 'pass' });
    }
  }
  return checks;
}
