import { afterAll, beforeAll, expect, it } from 'vitest';
import { createCityEngine } from '../engine/cityEngine';
import { at } from '../lib/city/time';
import { Parser } from 'n3';
import { actionSpec, readConceptModel } from '../city/conceptModel';
import { renderConcept, renderNavigation } from '../city/conceptShowcase';
import { CITY_PLAYBOOKS } from '../engine/playbooks';
import { actions } from '../city/actionCatalog';

const engine = createCityEngine();
const pg = engine.getPgRuntime();
beforeAll(() => engine.init(), 30000);
afterAll(() => engine.close());

const snapshot = async () =>
  (
    await pg.query(`SELECT
  (SELECT count(*) FROM ops.action_proposals) proposals,
  (SELECT count(*) FROM audit.prov_operations) audit,
  (SELECT entry_hash FROM audit.prov_operations ORDER BY seq_id DESC LIMIT 1) head,
  (SELECT value FROM audit.runtime_meta WHERE key='state_revision') revision,
  (SELECT json_agg(t ORDER BY id) FROM gis.intersections t) nodes,
  (SELECT json_agg(t ORDER BY id) FROM gis.roads t) roads,
  (SELECT json_agg(t ORDER BY intersection_id) FROM traffic.signal_phases t) phases,
  (SELECT json_agg(t ORDER BY id) FROM ops.emergency_vehicles t) vehicles,
  (SELECT json_agg(t ORDER BY entity_id,metric,sim_time) FROM ops.entity_observations_ts t
   WHERE entity_id IN ('node:7','building:10','emergency:AMB-01','edge:14')) observations`)
  ).rows[0];

it.each([
  ['Viewer', 37, null, null],
  ['Ops', 37, 'SignalTimingSafetyShape', 'node/7'],
  ['Ops', 5, 'SignalTimingSafetyShape', 'node/7'],
  ['Ops', 0, 'HospitalLifelineAccessShape', 'building/10'],
] as const)('runs %s preview at %i without writes', async (role, green, shape, focus) => {
  const before = await snapshot();
  expect(before).toMatchObject({ proposals: 0, audit: 0, head: null });
  const result = await engine.previewAction({
    role,
    simTime: at(0, 18, 15),
    toolId: green ? 'adjust_signal_timing' : 'close_road_corridor',
    args: green ? { intersectionId: 7, greenNsSec: green, greenEwSec: 24 } : { roadId: 14 },
  });
  expect(result.stateRevision).toBe(engine.getStateRevision());
  expect(await snapshot()).toEqual(before);
  expect(result.authorized).toBe(role === 'Ops');
  if (!result.authorized) {
    expect(result.shaclReport).toBeNull();
    expect(result.conforms).toBe(false);
    return;
  }
  expect(result.conforms).toBe(green === 37);
  const focusNode = 'https://vkg.city/entity/' + focus;
  expect(result.checks).toContainEqual({
    shape: 'https://vkg.city/ontology#' + shape,
    focusNode,
    status: green === 37 ? 'pass' : 'fail',
  });
  expect(result.checks.some((c) => c.status === 'unevaluated')).toBe(true);
  if (green) {
    expect(result.beforeState.intersection).toMatchObject({ green_ns_sec: 25 });
    expect(result.afterState.intersection).toMatchObject({ green_ns_sec: green });
  }
  if (!result.conforms)
    expect(result.shaclReport.results).toContainEqual(
      expect.objectContaining({
        focusNode,
        sourceShape: expect.stringContaining(
          green ? 'SignalGreenRangeProp' : 'HospitalMinAmbulanceRoutesProp',
        ),
      }),
    );
});

it('renders both locales and the active graph including real ActionType triples', async () => {
  const model = await readConceptModel(engine);
  const zh = renderConcept('zh', undefined, model);
  const en = renderConcept('en', undefined, model);
  expect(en + renderNavigation('en')).not.toMatch(/[\u4e00-\u9fff]/);
  expect(zh).toContain('从传统 VKG 到动态本体');
  expect(en).toContain('𝒯<sub>valid</sub>');
  for (const { id } of CITY_PLAYBOOKS) {
    const spec = actionSpec('en', id, model);
    expect(spec.yaml).toContain(actions[id][3]);
    expect(spec.turtle).toContain('act:ActionType');
    const triples = new Parser().parse(spec.turtle);
    expect(triples.find((q) => q.predicate.value.endsWith('#targets'))?.object.value).toBe(
      'https://vkg.city/entity/' + spec.target.replace(':', '/'),
    );
    expect(spec.turtle).toContain('city:responseOption');
  }
  for (const [lang, html] of [
    ['en', en],
    ['zh', zh],
  ] as const) {
    expect(html).toContain(model.stats.entities + (lang === 'zh' ? ' 实体' : ' entities'));
    expect(html).toContain(model.stats.links + (lang === 'zh' ? ' 关系' : ' links'));
    expect(html).toContain('4 ActionType');
    expect(html).toContain('0 prov:Activity');
  }
  await expect(
    engine.previewAction({ role: 'Ops', toolId: 'close_road_corridor', args: { roadId: 999 }, simTime: 100 }),
  ).rejects.toThrow();
  const { proposal } = await engine.runPlaybook('hospital_signal_opt', {
    sources: new Set(),
    simTime: at(0, 18, 15),
    detail: true,
  });
  await engine.executeProposal(proposal!.proposalId);
  const changed = await readConceptModel(engine);
  expect(changed.stats.executions).toBe(1);
  expect(changed.stats.entities).toBeGreaterThan(model.stats.entities);
  expect(renderConcept('en', undefined, changed)).toContain('1 prov:Activity');
  await engine.evolveToV11(at(0, 18, 15));
  const preview = await engine.previewAction({
    role: 'Ops',
    toolId: 'adjust_signal_timing',
    args: { intersectionId: 7, greenNsSec: 37, greenEwSec: 24 },
    simTime: at(0, 18, 15),
  });
  expect(preview.semanticVersion).toBe('v1.1');
  expect(preview.checks).toContainEqual(
    expect.objectContaining({
      shape: 'https://vkg.city/ontology#FloodSensorTelemetryShape',
      focusNode: 'https://vkg.city/entity/flood_sensor/FS-01',
      status: 'pass',
    }),
  );
});
