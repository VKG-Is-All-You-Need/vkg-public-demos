import type { CityEngine } from '../engine/cityEngine';
import { ER, TIDAL, RED, baselinePolicy, resolvePacks, type PackId } from '../engine/cityEvolutionPacks';
import { capacitySql, hotspotQuery, SHOP_RADIUS } from '../engine/evolutionData';
import { tr } from '../i18n/runtime';
import { ALL_SOURCES } from '../lib/city/sources';
import { at, formatTime } from '../lib/city/time';
import { candidate } from './conceptModel';

// Compare the same simulated instant across modules, independently of playback.
const simTime = at(0, 18, 15);

export async function evolutionSnapshot(db: CityEngine, id: PackId) {
  const active = db.getActivePacks();
  const live = active.includes(id);
  const pg = db.getPgRuntime();
  if (id === RED) {
    const input = {
      ...candidate({ book: 'hospital_signal_opt', role: 'Ops', green: 18, spec: 'plain' }),
      simTime,
    };
    // Only the historical trial overrides the minimum. The current trial
    // always runs against the committed policy in a rollback-only transaction.
    const before = live ? await db.previewAction(input, baselinePolicy.greenMin) : undefined;
    const current = await db.previewAction(input);
    const { greenMin, floodAlert } = resolvePacks(active).policy;
    const trial = current.conforms
      ? tr('18 秒配时试算校验通过', '18 s trial passed')
      : tr('18 秒试算已被 SHACL 拦截', 'SHACL blocked the 18 s trial');
    return {
      text: !live
        ? trial
        : tr(
            `声明式约束已激活：南北向绿灯下限提升至 ${greenMin} 秒（${trial}），涵洞积水预警线收紧至 ${floodAlert} cm`,
            `N–S green minimum ${greenMin} s (${trial}) · Underpass flood alert at ${floodAlert} cm`,
          ),
      proof: { before: before?.conforms, current: current.conforms, greenMin },
    };
  }
  if (!live) return;
  if (id === TIDAL) {
    const { rows } = await pg.query<{
      road_id: number;
      intersection_id: number;
      road_zh: string;
      road_en: string;
      departures: number;
      purchases: number;
      queue: number;
    }>(hotspotQuery, [simTime]);
    const r = rows.find((row) => row.road_id === 14 && row.intersection_id === 7);
    if (!r) return;
    return {
      text: tr(
        `实时视图快照（周一 18:15 ${r.road_zh.split('（')[0]}走廊）：园区离场 ${r.departures} 人次 · ${SHOP_RADIUS} m 内商户消费 ${r.purchases} 笔 · 路口平均排队 ${r.queue} 辆`,
        `Mon 18:15 · ${r.road_en.split(' (')[0]} corridor · ${r.departures} departures · ${r.purchases} purchases within ${SHOP_RADIUS} m · Average queue of ${r.queue} vehicles`,
      ),
    };
  }
  if (id === ER) {
    const {
      rows: [r],
    } = await pg.query<{
      available: number;
      beds: number;
      observed_at: number;
      ambulance: string;
      eta_minutes: number;
    }>(capacitySql, [simTime]);
    if (!r) return;
    return {
      text: tr(
        `时点对齐快照（18:15 查询）：市立医院可用余床 ${r.available} / ${r.beds} 张（${formatTime(r.observed_at)} 上报）· ${r.ambulance} 预计 ${r.eta_minutes} 分钟到院`,
        `18:15 · City Hospital reported ${r.available} of ${r.beds} beds available at ${formatTime(r.observed_at)} · ${r.ambulance} ETA ${r.eta_minutes} min`,
      ),
    };
  }
  // The storm peak is Friday at 15:00, distinct from the Monday commute.
  const commute = await db.getTimeSeries('flood_sensor:FS-01', simTime);
  const opts = { simTime: at(4, 15), sources: new Set(ALL_SOURCES), detail: false };
  const sensor = await db.getEntityWiki('flood_sensor:FS-01', opts);
  const pumpId = sensor.outgoingLinks.find((link) => link.targetKey.startsWith('pump:'))?.targetKey.slice(5);
  const target = sensor.quickTools.find((tool) => tool.toolId === 'dispatch_flood_sensor_pump')?.defaultArgs
    .targetPowerPct;
  const { currentValue, threshold } = sensor.timeSeries;
  if (commute.currentValue == null || !pumpId || !target || currentValue == null || threshold == null) return;
  const estimate = await db.invokeTool('estimateFloodImpact', { pumpId }, opts);
  const power = `${estimate.data.recommendedPowerPct}% → ${target}%`;
  return {
    text: tr(
      `遥测快照 · FS-01 周一 18:15 实测 ${commute.currentValue} cm · 周五 15:00 暴雨水深 ${currentValue} cm（预警线 ${threshold} cm）· 联动泵站 ${pumpId} 建议功率 ${power}`,
      `FS-01 · Mon 18:15 ${commute.currentValue} cm · Fri 15:00 storm depth ${currentValue} cm (alert at ${threshold} cm) · Recommended output for ${pumpId} ${power}`,
    ),
  };
}
