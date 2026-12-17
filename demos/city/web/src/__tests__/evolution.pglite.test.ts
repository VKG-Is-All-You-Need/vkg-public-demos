import { afterAll, beforeAll, it, expect } from 'vitest';
import { evolutionSnapshot } from '../city/evolutionSnapshot';
import { evolutionGraph } from '../city/evolutionGraph';
import { createCityEngine } from '../engine/cityEngine';
import {
  HYDRO,
  ER,
  TIDAL,
  RED,
  packs,
  packIds,
  resolvePacks,
  effectiveBundle,
} from '../engine/cityEvolutionPacks';
import { ALL_SOURCES } from '../lib/city/sources';
import { at } from '../lib/city/time';
import { SHOP_RADIUS } from '../engine/evolutionData';
import { queryCitySql } from '../engine/reader';
import { sha256Hex } from 'vkg-browser-runtime/provChain';
import { cityPrompt, liveContext } from '../engine/modelContext';
import { toOpenAiTools } from '../engine/toolRegistry';

const db = createCityEngine(),
  pg = db.getPgRuntime(),
  time = at(0, 18, 15);
const opts = { simTime: time, detail: false, sources: new Set(ALL_SOURCES) };
const signal = {
  toolId: 'adjust_signal_timing',
  role: 'Ops',
  simTime: time,
  args: { intersectionId: 7, greenNsSec: 18, greenEwSec: 18, pedestrianClearanceSec: 10 },
} as const;
beforeAll(() => db.init(), 60000);
afterAll(() => db.close());
it('resolves all sixteen combinations independent of order while preserving the model prefix', () => {
  for (let n = 0; n < 16; n++) {
    const ids = packIds.filter((_, i) => n & (1 << i));
    const bundle = effectiveBundle(ids);
    expect(effectiveBundle([...ids].reverse())).toEqual(bundle);
    expect(bundle.allowedToolIds).toHaveLength(ids.includes(HYDRO) ? 29 : 27);
    expect(bundle.allowedQueryIds).toHaveLength(11 + ids.filter((id) => id !== RED).length);
    expect(bundle.shaclTurtle.includes('NorthSouthMinimum')).toBe(ids.includes(RED));
    expect(sha256Hex(cityPrompt())).toBe('3e5c26682449fbd9c253613edb6bd20a010eeb7dbf3b70c000754445ad3b387d');
    const wire = toOpenAiTools(bundle.version);
    expect(wire).toHaveLength(14);
    expect(sha256Hex(JSON.stringify(wire))).toBe(
      '9971a75c37b29078780fb636cbfd21c5bd99f1f310245580c709f1e3182f8170',
    );
  }
  expect(() =>
    resolvePacks(packIds, { ...packs, [ER]: { ...packs[ER], addedClasses: [':TidalHotspot'] } }),
  ).toThrow(/conflict/);
  expect(() =>
    resolvePacks(packIds, { ...packs, [ER]: { ...packs[ER], modifiedRules: packs[RED].modifiedRules } }),
  ).toThrow(/conflict/);
  for (const p of Object.values(packs)) {
    for (const copy of [p.zh, p.en])
      for (const v of Object.values(copy)) {
        expect(v.length).toBeGreaterThan(0);
        expect(v).not.toMatch(
          /不必全是|不再是|传统系统|盲猜|Not just databases|node:|edge:|t=\d|语义投影|谓词/i,
        );
      }
    expect(JSON.stringify(p.en)).not.toMatch(/[一-鿿]/);
  }
});
const legacy = () =>
  pg
    .query(
      `SELECT table_schema,table_name,column_name,data_type FROM information_schema.columns WHERE table_schema IN ('hr','ops','gis','commerce','traffic') ORDER BY 1,2,3`,
    )
    .then((r) => r.rows);
it('rolls back even a late fault including data, DDL, policy, audit and revision', async () => {
  const revision = db.getStateRevision(),
    history = await db.listAudit(),
    schema = await legacy();
  const failed = await db.applyPacks(packIds, time, { simulateFailure: true });
  expect(failed.steps.at(-1)?.detail).toContain('Simulated');
  expect(failed).toMatchObject({ rolledBack: true, activePacks: [], revision, auditId: null });
  expect((await db.listAudit()).records).toEqual(history.records);
  expect((await pg.introspectSchema('er_ext')).tables).toHaveLength(0);
  expect(await legacy()).toEqual(schema);
}, 30000);
it('applies policy independently and uses the same north-south shape for preview and proposal', async () => {
  expect((await db.previewAction(signal)).conforms).toBe(true);
  const result = await db.applyPacks([RED], time);
  expect(result.rolledBack, result.steps.at(-1)?.detail).toBe(false);
  const after = await db.previewAction(signal);
  expect(after.conforms).toBe(false);
  expect(after.checks.some((c) => c.shape.endsWith('SignalTimingSafetyShape') && c.status === 'fail')).toBe(
    true,
  );
  expect((await db.previewAction({ ...signal, args: { ...signal.args, greenNsSec: 20 } })).conforms).toBe(
    true,
  );
  expect((await db.getTimeSeries('edge:14', time, 'flood_depth_cm')).threshold).toBe(15);
  expect((await db.applyPacks([], time)).rolledBack).toBe(false);
  expect((await db.getTimeSeries('edge:14', time, 'flood_depth_cm')).threshold).toBe(22);
}, 30000);
it('gates public views, preserves observations and joins pre-aggregates at half-hour grain', async () => {
  const before = await legacy();
  const result = await db.applyPacks([TIDAL, ER, RED], time);
  expect(result.rolledBack, result.steps.at(-1)?.detail).toBe(false);
  const wiki = async () => JSON.stringify((await db.getEntityWiki('building:10', opts)).facts);
  expect(await wiki()).toContain('Emergency capacity');
  expect((await db.runQuery('erCapacity', { ...opts, t: time })).summary).toContain('4');
  // The hospital reports its own code and occupied beds; the view resolves and derives.
  const capacity = await pg.query<{
    observed_at: number;
    available: number;
    beds: number;
    facility_code: string;
  }>(
    'SELECT observed_at,available,beds,facility_code FROM evolution.er_capacity WHERE observed_at < $1 ORDER BY observed_at',
    [at(1, 0)],
  );
  expect(capacity.rows.map((r) => [r.available, r.beds, r.facility_code])).toEqual([
    [11, 32, 'CH-ER'],
    [7, 32, 'CH-ER'],
    [4, 32, 'CH-ER'],
  ]);
  // Bed count and ETA come from the same instant, not the static vehicle column.
  const eta = await pg.query<{ value: number }>(
    `SELECT value FROM ops.entity_observations_ts WHERE entity_id='emergency:AMB-01' AND metric='dispatch_eta_min'
     AND sim_time<=$1 ORDER BY sim_time DESC LIMIT 1`,
    [time],
  );
  const wikiCapacity = (await db.getEntityWiki('building:10', opts)).facts.find((f) => f.capacity)?.capacity;
  expect(wikiCapacity).toMatchObject({ available: 4, beds: 32, eta_minutes: eta.rows[0].value });
  expect(await liveContext(db.createToolContext(opts), 'en')).toContain('evolution.er_capacity');
  const sql = (query: string) => queryCitySql(pg, query, db.getActiveVersion(), false);
  expect((await sql('select * from evolution.er_capacity')).rows).toHaveLength(21);
  await expect(
    sql("SELECT * FROM evolution.ontology_links WHERE predicate='receivesFrom'"),
  ).resolves.toMatchObject({
    rows: [],
  });
  const start = at(0, 18);
  const data = await sql('SELECT * FROM evolution.tidal_hotspot WHERE window_start=' + start);
  expect(data.rows).toHaveLength(1);
  const counts = await pg.query(
    `SELECT
 (SELECT count(*)::int FROM hr.access_events a JOIN hr.companies c ON c.id=a.company_id WHERE c.slug='starlight' AND kind='out' AND sim_time >= $1 AND sim_time < $1+1800) departures,
 (SELECT count(*)::int FROM commerce.member_purchases p JOIN commerce.shops s ON s.id=p.shop_id
   JOIN gis.buildings b ON b.id=s.building_id JOIN gis.intersections i ON i.id=7
   WHERE (i.x-(b.x+b.w/2))^2+(i.y-(b.y+b.h/2))^2 <= $2^2 AND purchase_time >= $1 AND purchase_time < $1+1800) purchases,
 (SELECT count(*)::int FROM commerce.member_purchases WHERE purchase_time >= $1 AND purchase_time < $1+1800) citywide`,
    [start, SHOP_RADIUS],
  );
  const { citywide, ...local } = counts.rows[0] as {
    citywide: number;
    purchases: number;
    departures: number;
  };
  // Only shops near the junction load this corridor.
  expect(local.purchases).toBeLessThan(citywide);
  expect(data.rows[0]).toMatchObject({ ...local, road_key: 'edge:14', intersection_key: 'node:7' });
  expect((await db.runQuery('tidalHotspot', { ...opts, t: time })).rows[0].title).toContain('梧桐路');
  expect((await db.runQuery('tidalHotspot', { ...opts, t: time })).highlights.map((h) => h.type)).toEqual([
    'edge',
    'node',
  ]);
  expect((await db.evolveToV11(time)).activePacks).toEqual(packIds);
  expect(
    (await db.getOperationalOverlay()).floodSensors.find((s) => s.id === 'FS-01')?.alertThresholdCm,
  ).toBe(15);
  expect((await db.switchVersion('v1.0', time)).activePacks).toEqual([ER, TIDAL, RED]);
  expect((await db.applyPacks([], time)).activePacks).toEqual([]);
  expect(await wiki()).not.toContain('Emergency capacity');
  for (const v of [
    'evolution.er_capacity',
    'evolution.tidal_hotspot',
    'er_ext.bed_reports',
    'hydro_ext.flood_sensors',
  ])
    await expect(sql('SELECT * FROM ' + v)).rejects.toThrow();
  expect((await pg.query('SELECT * FROM er_ext.bed_reports')).rows).toHaveLength(21);
  expect(await legacy()).toEqual(before);
  expect((await db.listAudit()).verification.valid).toBe(true);
}, 60000);

it('expires pending approvals and enforces the new rule again at commit', async () => {
  const proposal = () => db.invokeTool(signal.toolId, signal.args, opts).then((r) => r.proposal!);
  const old = await proposal();
  expect(old.conforms).toBe(true);
  const changed = await db.applyPacks([RED], time);
  expect(changed.auditId).toBeTruthy();
  await expect(db.executeProposal(old.proposalId)).rejects.toThrow(/Stale stateRevision/);
  const blocked = await proposal();
  expect(blocked.conforms).toBe(false);
  expect((await db.executeProposal(blocked.proposalId)).committed).toBe(false);
  expect((await pg.query('SELECT green_ns_sec FROM gis.intersections WHERE id=7')).rows[0]).toMatchObject({
    green_ns_sec: 25,
  });
  await db.applyPacks([], time);
}, 30000);

it.each(packIds)(
  'reads %s from the committed pack and restores its baseline on unload',
  async (id) => {
    const base = evolutionGraph(id, db.getActivePacks());
    expect(base.nodes.every((node) => node.tone === 'baseline')).toBe(true);
    const initial = await evolutionSnapshot(db, id);
    if (id === RED) expect(initial?.proof).toMatchObject({ current: true, greenMin: 15 });
    else expect(initial).toBeUndefined();
    const result = await db.applyPacks([id], time);
    expect(result.auditId).toBeTruthy();
    expect(db.getStateRevision()).toBe(result.revision);
    const live = evolutionGraph(id, db.getActivePacks());
    expect(live.nodes.filter((n) => n.tone !== 'baseline')).toHaveLength(
      id === RED ? 2 : packs[id].addedClasses.length,
    );
    const snapshot = await evolutionSnapshot(db, id);
    if (id === RED) expect(snapshot?.proof).toEqual({ before: true, current: false, greenMin: 20 });
    if (id === TIDAL) expect(snapshot?.text).toMatch(/7 人次.*1 笔.*5.4 辆/);
    if (id === ER) expect(snapshot?.text).toMatch(/4 \/ 32 张.*18:00.*6.9/);
    if (id === HYDRO) {
      expect(snapshot?.text).toMatch(/FS-01.*18:15.*2[.]4 cm.*15:00.*39[.]9 cm.*22 cm.*PUMP-01.*90% → 92%/);
      await db.applyPacks([HYDRO, RED], time);
      expect((await evolutionSnapshot(db, id))?.text).toContain('预警线 15 cm');
    }
    expect((await db.applyPacks([], time)).rolledBack).toBe(false);
    expect(evolutionGraph(id, db.getActivePacks())).toEqual(base);
  },
  30000,
);

it('applies both inclusive flood thresholds and removes each gated SQL surface independently', async () => {
  const schema = async () =>
    JSON.stringify((await db.invokeTool('describe_city_ontology_and_schema', {}, opts)).data);
  const storm = at(4, 15);
  const change = async (active: boolean) => {
    const result = await db.applyPacks(active ? [ER, TIDAL, RED, HYDRO] : [ER, TIDAL, HYDRO], storm);
    expect(result.rolledBack, result.steps.at(-1)?.detail).toBe(false);
  };
  const sample = async (depth: number) => {
    await pg.query(
      "UPDATE hydro_ext.flood_readings SET depth_cm=$1 WHERE sensor_id='FS-01' AND sim_time=$2",
      [depth, storm],
    );
    const query = await db.runQuery('floodRiskCorridors', { ...opts, t: storm });
    return query.rows.find((r) => r.key.includes('FS-01'))?.hit;
  };
  await change(false);
  expect(await sample(21.9)).toBe(false);
  expect(await sample(22)).toBe(true);
  expect(await sample(15)).toBe(false);
  await change(true);
  expect(await sample(15)).toBe(true);
  expect(
    (await db.getOperationalOverlay(null, storm + 1500)).floodSensors.find((s) => s.id === 'FS-01'),
  ).toMatchObject({ latestDepthCm: 15, alertThresholdCm: 15, status: 'alert' });
  expect(await sample(14.9)).toBe(false);
  expect(
    (await db.getOperationalOverlay(null, storm + 1500)).floodSensors.find((s) => s.id === 'FS-01'),
  ).toMatchObject({ latestDepthCm: 14.9, status: 'online' });
  expect(
    (await db.getEntityWiki('flood_sensor:FS-01', { ...opts, simTime: storm + 1500 })).timeSeries
      .currentValue,
  ).toBe(14.9);

  expect(await schema()).toContain(':ErCapacity');
  expect(await schema()).toContain('tidal_hotspot');
  expect(await db.searchEntities('ErCapacity')).toMatchObject([{ entityKey: 'building:10' }]);
  expect((await db.searchEntities('TidalHotspot'))[0].entityKey).toBe('edge:14');
  expect(
    (await db.getEntityWiki('flood_sensor:FS-01', { ...opts, simTime: storm })).timeSeries.threshold,
  ).toBe(15);
  const links = await pg.query<{ predicate: string }>(
    'SELECT DISTINCT predicate FROM evolution.ontology_links',
  );
  expect(links.rows.map((r) => r.predicate)).toEqual(
    expect.arrayContaining([...packs[ER].addedEdges, ...packs[TIDAL].addedEdges]),
  );
  const failed = await db.applyPacks([], time, { simulateFailure: true });
  expect(failed.rolledBack).toBe(true);
  expect(db.getActivePacks()).toEqual(packIds);
  expect(await schema()).toContain('er_capacity');
  await db.applyPacks([TIDAL], time);
  expect(await schema()).not.toContain('er_capacity');
  expect(await db.searchEntities('ErCapacity')).toHaveLength(0);
  expect(await schema()).toContain('tidal_hotspot');
  await db.applyPacks([], time);
  expect(await schema()).not.toContain('tidal_hotspot');
  await expect(db.runQuery('tidalHotspot', { ...opts, t: time })).rejects.toThrow();
}, 60000);
