import type { Locale } from 'vkg-i18n';
import type { CityEngine } from '../engine/cityEngine';
import type { ActionPreview } from '../engine/cityActions';
import { graphTurtle, type GraphEntity, type GraphLink } from '../engine/graphWiki';
import { CITY_PLAYBOOKS, type PlaybookId } from '../engine/playbooks';
import { CITY_SEMANTIC_BUNDLES } from '../engine/semanticBundles';
import { getToolDescriptor } from '../engine/toolRegistry';
import { actions, constraints } from './actionCatalog';

export async function readConceptModel(engine: CityEngine) {
  const pg = engine.getPgRuntime();
  const {
    rows: [stats],
  } = await pg.query<{
    entities: number;
    links: number;
    capabilities: number;
    executions: number;
    latest: string | null;
  }>(`SELECT (SELECT count(*)::int FROM semantic.entities) entities,
    (SELECT count(*)::int FROM semantic.links) links,
    (SELECT count(*)::int FROM semantic.capabilities) capabilities,
    (SELECT count(*)::int FROM semantic.actions) executions,
    (SELECT 'action:'||op_id FROM semantic.actions ORDER BY seq_id DESC LIMIT 1) latest`);
  const { rows: entities } = await pg.query<GraphEntity>(`SELECT e.* FROM semantic.entities e
    LEFT JOIN semantic.capabilities c ON c.id=e.entity_key
    WHERE c.id IS NOT NULL OR e.entity_key IN ('building:10','node:7','event:er_congestion')`);
  const { rows: links } = await pg.query<GraphLink>(`SELECT * FROM semantic.links WHERE
    src IN (SELECT id FROM semantic.capabilities) OR (dst IN (SELECT id FROM semantic.capabilities)
    AND predicate='responseOption') OR (src='event:er_congestion' AND dst='building:10') ORDER BY src, dst`);
  return { stats, entities, links, bundle: engine.getActiveBundle() };
}

export type ConceptModel = Awaited<ReturnType<typeof readConceptModel>>;
export type Sandbox = {
  book: PlaybookId;
  role: 'Ops' | 'Viewer';
  green: number;
  rdf: boolean;
  preview?: ActionPreview;
  presets?: Record<number, boolean>;
  error?: boolean;
};

export function candidate({ book, role, green }: Sandbox) {
  const args = {
    hospital_signal_opt: { intersectionId: 7, greenNsSec: green, greenEwSec: 24, pedestrianClearanceSec: 10 },
    emergency_bypass: { vehicleId: 'AMB-01', roadIds: [14, 2] },
    stormwater_pump: { pumpId: 'PUMP-01', targetPowerPct: 92 },
    guardrail_block_hospital: { roadId: 14, reason: 'Guardrail test: block hospital access' },
  };
  return {
    role,
    toolId: actions[book][4],
    args: args[book],
    simTime: CITY_PLAYBOOKS.find((b) => b.id === book)!.recommendedSimTime,
  };
}

// Parameter bindings are presentation annotations over the registry's JSON Schema.
const bindings: Record<string, string> = {
  intersectionId: ':Intersection',
  roadIds: ':RoadSegment',
  roadId: ':RoadSegment',
  vehicleId: ':EmergencyVehicle',
  pumpId: ':DrainagePump',
};
const effects: Record<PlaybookId, [string, string, string]> = {
  hospital_signal_opt: ['AdjustSignalTiming', 'SignalPhase · queue · ETA', 'signal_optimized'],
  emergency_bypass: ['ActivateERCorridor', 'Road priority · ambulance ETA', 'green_wave'],
  stormwater_pump: ['DispatchDrainagePump', 'Pump power · flood depth', 'pump_active'],
  guardrail_block_hospital: ['CloseRoadCorridor', 'Road status → closed', 'guardrail_blocked'],
};

export function actionSpec(lang: Locale, book: PlaybookId, model?: ConceptModel) {
  const bundle = model?.bundle ?? CITY_SEMANTIC_BUNDLES['v1.0'];
  const [, , target, shape, tool] = actions[book];
  const key = 'action-type:' + tool;
  const entity = model?.entities.find((e) => e.entity_key === key);
  const descriptor = getToolDescriptor(tool)!;
  const schema = descriptor.parametersSchema;
  const params = Object.entries(schema.properties).map(([name, value]) => {
    const property = value as { type: string; items?: { type: string } };
    const cls = descriptor.applicableClasses.find((c) => c === bindings[name]);
    const kind = property.items ? property.items.type + '[]' : property.type;
    return `  ${name}: ${kind}${cls ? ' → ' + cls : ''}${schema.required.includes(name) ? '' : '  # optional'}`;
  });
  const [name, delta, sideEffect] = effects[book];
  const active = bundle.shaclTurtle.includes('city:' + shape + ' a sh:NodeShape');
  const constraint = active
    ? constraints[book][lang === 'zh' ? 0 : 1]
    : lang === 'zh'
      ? '未评估'
      : 'Unevaluated';
  const yaml = [
    'ActionType: ' + name,
    'id: ' + key,
    'Parameters:',
    ...params,
    'Preconditions:',
    '  - Authorized(u)',
    '  - ' + (active ? shape : 'unevaluated'),
    'Effects: ' + delta,
    'SideEffects: ' + sideEffect,
    'ActionLog: prov:Activity',
  ].join('\n');
  const links = model?.links.filter((l) => l.src === key || l.dst === key) ?? [];
  // Alias the shipped class IRI and compact repeated subjects without inventing RDF triples.
  const turtle = graphTurtle(key, entity?.class_name ?? ':ActionType', links, entity)
    .replace(
      '@prefix city:',
      '@prefix action: <https://vkg.city/entity/action-type/> .\n@prefix act: <https://vkg.city/ontology#> .\n@prefix city:',
    )
    .replace('city:ActionType', 'act:ActionType')
    .replace(/^@prefix (time|prov|xsd):.*\n/gm, '')
    .replace(/<https:\/\/vkg.city\/entity\/action-type\/(\w+)>/g, 'action:$1')
    .replace(' ; city:entityKey', ' ;\n  city:entityKey');
  return {
    yaml,
    turtle,
    shape,
    constraint,
    target: links.find((l) => l.predicate === 'targets')?.dst ?? target,
    title: entity?.[lang === 'zh' ? 'title_zh' : 'title_en'] ?? actions[book][lang === 'zh' ? 0 : 1],
  };
}
