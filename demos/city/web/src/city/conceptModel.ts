import { resolvePacks } from '../engine/cityEvolutionPacks';
import type { Locale } from 'vkg-i18n';
import { DAYS, dayOf, formatTime } from '../lib/city/time';
import { termIn } from '../lib/geo/names';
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
  return {
    stats,
    entities,
    links,
    minimum: resolvePacks(engine.getActivePacks()).policy.greenMin,
    bundle: engine.getActiveBundle(),
  };
}

export type ConceptModel = Awaited<ReturnType<typeof readConceptModel>>;
export type Sandbox = {
  book: PlaybookId;
  role: 'Ops' | 'Viewer';
  green: number;
  spec: 'plain' | 'technical';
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
    ? book === 'hospital_signal_opt' && model?.minimum === 20
      ? lang === 'zh'
        ? '南北绿灯 20–50 秒，东西 15–50 秒，行人至少 8 秒'
        : 'N–S 20–50 s · E–W 15–50 s · Pedestrians ≥ 8 s'
      : constraints[book][lang === 'zh' ? 0 : 1]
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

// Human descriptions share the same playbook keys as the executable candidates.
export function plainSpec(lang: Locale, book: PlaybookId,minimum=15) {
  const t = (zh: string, en: string) => (lang === 'zh' ? zh : en);
  const history = t(
    '审计记录保留操作人、提交时间和变更前后的状态，可按逆序回退。',
    'The audit trail records the operator, timestamp and state snapshots for rollback.',
  );
  const title = actions[book][lang === 'zh' ? 0 : 1];
  switch (book) {
    case 'hospital_signal_opt':
      return {
        title,
        target: t('梧桐路 × 人民路', 'Parasol × People'),
        inputs: t(
          '南北、东西方向的绿灯时长和行人过街时间，单位为秒。',
          'Green time in both directions and pedestrian crossing time.',
        ),
        safety: minimum===20?t('调度员可设南北绿灯 20–50 秒，东西绿灯 15–50 秒，行人过街至少 8 秒。','Dispatchers can set 20–50 seconds north to south and 15–50 east to west. Allow at least 8 seconds for pedestrians.'):t(
          '调度员可将各方向绿灯设为 15–50 秒，行人清空时间不得少于 8 秒。',
          'A dispatcher must allow 15–50 seconds for green and at least 8 seconds for pedestrians to cross.',
        ),
        effect: t(
          '系统根据候选配时重算平均排队长度与救护车预计到院时间。',
          'The proposed timing determines the updated queue and ambulance ETA estimates.',
        ),
        history,
      };
    case 'emergency_bypass':
      return {
        title,
        target: t('救护车 AMB-01 及沿途两个路段', 'Ambulance AMB-01 and two roads on its route'),
        inputs: t(
          '选择救护车和需要优先通行的路段。',
          'Choose an ambulance and the roads where it needs priority.',
        ),
        safety: t(
          '调度员启用绿波前，沿线各路段须保持开放，积水低于 35 cm，有效通行能力不低于 40%。',
          'A dispatcher must choose open roads with less than 35 cm of water and at least 40% of normal capacity.',
        ),
        effect: t(
          '系统为指定路段设置急救优先通行标志，并重算救护车到院耗时。',
          'Give the ambulance priority and update its expected arrival time.',
        ),
        history,
        trial: t('让救护车 AMB-01 在沿途两个路段优先通行', 'Give AMB-01 priority on both roads'),
      };
    case 'stormwater_pump':
      return {
        title,
        target: t('涵洞泵站 PUMP-01', 'Underpass pump PUMP-01'),
        inputs: t('选择泵站，设置目标功率。', 'Choose a pump and set its power level.'),
        safety: t(
          '调度员设定的目标功率须在 0–100% 范围内，新增负荷不得超过变电站供电余量。',
          'Only dispatchers can start the pump. Power must stay within 0–100%, and the grid must have spare capacity.',
        ),
        effect: t(
          '调整水泵功率，更新涵洞积水深度和道路通行能力。',
          'Adjust pump power, then update water depth and road capacity.',
        ),
        history,
        trial: t('把涵洞泵站功率调至 92%', 'Set the underpass pump to 92% power'),
      };
    case 'guardrail_block_hospital':
      return {
        title: t('急救通道封路核验', 'Validate a road closure'),
        target: t('医院西路段（唯一急救通道）', 'West ER Access, the only ambulance route'),
        inputs: t('选择要封闭的路段，填写封路原因。', 'Choose a road and give a reason for closing it.'),
        safety: t(
          '调度员必须为市立医院保留至少一条急救通道。',
          'Dispatchers must leave at least one ambulance route open to City Hospital.',
        ),
        effect: t(
          '封闭该路段将使医院可用急救通道数降至零，违反 SHACL 通达性约束。',
          'The proposed closure would leave no open ambulance route and violate the SHACL access constraint.',
        ),
        history: t(
          '正式提交时，系统记录申请人、时间和拦截原因，路段保持开放。',
          'If submitted, the log records who tried to close the road, when, and why it was blocked. The road stays open.',
        ),
        trial: t('模拟封闭医院唯一急救通道', 'Try closing the only ambulance route to City Hospital'),
      };
  }
}

export const logTime = (lang: Locale, simTime: number) =>
  termIn(DAYS[dayOf(simTime)].label, lang) + ' ' + formatTime(simTime);

type CheckedPreview = Extract<ActionPreview, { authorized: true }>;

// Read the two states returned by the transaction. Some time slots have no observation.
export function expectedEffect(lang: Locale, r: CheckedPreview) {
  const t = (zh: string, en: string) => (lang === 'zh' ? zh : en);
  const change = (label: string, key: string, unit: string, field?: string) => {
    const value = (state: Record<string, unknown>) =>
      field ? (state[key] as Record<string, unknown>)[field] : state[key];
    const before = value(r.beforeState),
      after = value(r.afterState);
    return before == null || after == null ? '' : `${label} ${before}${unit} → ${after}${unit}`;
  };
  switch (r.toolId) {
    case 'adjust_signal_timing':
      return [
        change(t('南北绿灯', 'Green light'), 'intersection', t(' 秒', ' s'), 'green_ns_sec'),
        change(t('路口排队', 'Cars waiting'), 'queue', t(' 辆', '')),
      ]
        .filter(Boolean)
        .join(' · ');
    case 'activate_emergency_corridor':
      return change(
        t('预计到院时间', 'Time to hospital'),
        'emergencyVehicle',
        t(' 分钟', ' min'),
        'eta_minutes',
      );
    case 'dispatch_drainage_pump':
    case 'dispatch_flood_sensor_pump':
      return [
        change(t('水泵功率', 'Pump power'), 'pump', '%', 'power_pct'),
        change(t('涵洞积水', 'Water depth'), 'depth', t(' 厘米', ' cm')),
      ]
        .filter(Boolean)
        .join(' · ');
    case 'close_road_corridor':
      return t('路段由开放改为封闭。', 'The road would close to traffic.');
  }
}

export function blockReason(lang: Locale, r: CheckedPreview) {
  const t = (zh: string, en: string) => (lang === 'zh' ? zh : en);
  const failed = (name: string) => r.shaclReport.results.some((v) => v.sourceShape.endsWith('#' + name));
  if (failed('HospitalMinAmbulanceRoutesProp'))
    return t(
      '医院西路段是市立医院唯一的急救通道，必须保持开放。',
      'West ER Access is the only ambulance route to City Hospital. At least one route must stay open.',
    );
  if (failed('NorthSouthMinimum'))
    return t(
      `南北绿灯 ${r.args.greenNsSec} 秒低于应急下限 20 秒。`,
      `The ${r.args.greenNsSec}-second green falls below the emergency minimum of 20 seconds.`,
    );
  if (failed('SignalGreenRangeProp')) {
    const green = Number(r.args.greenNsSec);
    return green < 15
      ? t(
          `南北绿灯 ${green} 秒低于下限 15 秒。`,
          `A ${green}-second green is too short. The minimum is 15 seconds.`,
        )
      : t(
          `南北绿灯 ${green} 秒超过上限 50 秒。`,
          `A ${green}-second green is too long. The maximum is 50 seconds.`,
        );
  }
  if (failed('CorridorClearanceProp'))
    return t('沿途有路段已封闭或积水过深。', 'A road on the route is closed or flooded.');
  if (failed('BypassCapacityProp'))
    return t(
      '沿途有路段的通行能力低于正常水平的 40%。',
      'A road on the route has less than 40% of its usual capacity.',
    );
  if (failed('PumpGridHeadroomProp'))
    return t(
      '变电站供电余量不足，无法安全启泵。',
      'The grid has too little spare capacity to start this pump safely.',
    );
  return t(
    '这次改动未通过安全检查。请展开下方详情查看原因。',
    'The proposed change failed a safety check. Open the details below to see why.',
  );
}
