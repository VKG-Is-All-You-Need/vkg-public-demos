/**
 * Four built-in zero-key Dynamic Ontology Agent playbooks for `demos/city`.
 *
 * Every playbook executes exclusively through `invokeCityTool(...)` in the unified
 * Ontology Tool Registry — zero bypassed handlers or hidden writes.
 */
import { at } from '../lib/city/time';
import type { ActionProposal } from './cityActions';
import { invokeCityTool, type ToolContext, type ToolInvocationResult } from './toolRegistry';

export type PlaybookId =
  | 'hospital_signal_opt'
  | 'emergency_bypass'
  | 'stormwater_pump'
  | 'guardrail_block_hospital';

export interface PlaybookSpec {
  id: PlaybookId;
  badgeZh: string;
  badgeEn: string;
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
  recommendedSimTime: number;
  focusEntityKey: string;
  isNegativeGuardrailDemo?: boolean;
}

export interface PlaybookStepLog {
  stepIndex: number;
  toolId: string;
  kind: 'read' | 'function' | 'action';
  summaryZh: string;
  summaryEn: string;
  impactedEntities: string[];
}

export interface PlaybookRunResult {
  playbook: PlaybookSpec;
  simTime: number;
  steps: PlaybookStepLog[];
  proposal: ActionProposal | null;
  focusEntityKey: string;
  narrativeZh: string;
  narrativeEn: string;
}

export const CITY_PLAYBOOKS: readonly PlaybookSpec[] = [
  {
    id: 'hospital_signal_opt',
    badgeZh: '推荐场景 1 · 信号优化',
    badgeEn: 'Playbook 1 · Signal Opt',
    titleZh: '晚高峰医院周边信号配时优化',
    titleEn: 'Rush-Hour Hospital Signal Optimization',
    summaryZh: '读取市立医院与梧桐路路口 Wiki → 检查晚高峰排队时序 → 计算拥堵级联 → 提出安全配时提案等待审批。',
    summaryEn: 'Inspects Hospital & Intersection Wiki → checks evening queue time-series → runs congestion cascade → proposes safe timing.',
    recommendedSimTime: at(0, 18, 15),
    focusEntityKey: 'building:10',
  },
  {
    id: 'emergency_bypass',
    badgeZh: '场景 2 · 急救绿色通道',
    badgeEn: 'Playbook 2 · Green Wave',
    titleZh: '主干道拥堵急救绿色通道绕行',
    titleEn: 'Emergency Corridor Rerouting',
    summaryZh: '检查 AMB-01 急救车与主干道实况 → 预测绕行 ETA → 提案激活急救绿波走廊并在三维中亮起绿色路径。',
    summaryEn: 'Inspects AMB-01 & central arterial → predicts bypass ETA → proposes green-wave corridor with 3D path highlight.',
    recommendedSimTime: at(0, 8, 30),
    focusEntityKey: 'emergency:AMB-01',
  },
  {
    id: 'stormwater_pump',
    badgeZh: '场景 3 · 暴雨排涝',
    badgeEn: 'Playbook 3 · Flood Pump',
    titleZh: '暴雨积水应急启泵排涝（支持 v1.1 联动）',
    titleEn: 'Stormwater Flood Pump Dispatch (v1.1 Aware)',
    summaryZh: '检索暴雨积水曲线与泵站负荷 → 评估积水影响（若已演进至 v1.1 则自动读取 FS-01 水位计）→ 提案启泵排涝。',
    summaryEn: 'Checks storm flood curve & pump load (auto-uses v1.1 FS-01 sensor grid if evolved) → proposes drainage dispatch.',
    recommendedSimTime: at(4, 15, 0),
    focusEntityKey: 'pump:PUMP-01',
  },
  {
    id: 'guardrail_block_hospital',
    badgeZh: '场景 4 · 护栏拦截负例',
    badgeEn: 'Playbook 4 · Guardrail Block',
    titleZh: '高危越权拦截：封闭医院唯一急救通道',
    titleEn: 'Guardrail Block: Close Sole Hospital Access',
    summaryZh: '尝试申请封闭医院唯一急救生命线 edge:14 → 触发 HospitalLifelineAccessShape 违例 → 事务回滚且零变更。',
    summaryEn: 'Attempts closing sole ambulance road edge:14 → caught by SHACL HospitalLifelineAccessShape → clean rollback + audit.',
    recommendedSimTime: at(0, 18, 15),
    focusEntityKey: 'edge:14',
    isNegativeGuardrailDemo: true,
  },
];

export async function runBuiltInPlaybook(
  playbookId: PlaybookId,
  ctx: ToolContext,
): Promise<PlaybookRunResult> {
  const spec = CITY_PLAYBOOKS.find((p) => p.id === playbookId);
  if (!spec) {
    throw new Error(`Unknown playbook "${playbookId}".`);
  }

  const steps: PlaybookStepLog[] = [];
  let proposal: ActionProposal | null = null;
  let focusEntityKey = spec.focusEntityKey;

  const exec = async (toolId: string, args: Record<string, unknown>): Promise<ToolInvocationResult> => {
    const res = await invokeCityTool(toolId, args, ctx);
    steps.push({
      stepIndex: steps.length + 1,
      toolId: res.toolId,
      kind: res.kind,
      summaryZh: res.summaryZh,
      summaryEn: res.summaryEn,
      impactedEntities: res.impactedEntities,
    });
    if (res.proposal) proposal = res.proposal;
    return res;
  };

  switch (playbookId) {
    case 'hospital_signal_opt': {
      await exec('read_entity_wiki', { entityKey: 'building:10' });
      await exec('read_entity_wiki', { entityKey: 'node:7' });
      await exec('query_timeseries', { entityKey: 'node:7', simTime: ctx.simTime });
      const fn = await exec('computeCongestionCascade', { intersectionId: 7, simTime: ctx.simTime });
      const recNs = Number(fn.data.recommendedNsGreen ?? 36);
      const recEw = Number(fn.data.recommendedEwGreen ?? 24);
      await exec('adjust_signal_timing', {
        intersectionId: 7,
        greenNsSec: recNs,
        greenEwSec: recEw,
        pedestrianClearanceSec: 10,
      });
      return {
        playbook: spec,
        simTime: ctx.simTime,
        steps,
        proposal,
        focusEntityKey,
        narrativeZh: `智能体已读取市立医院与梧桐路×人民路实时排队时序，并完成 SHACL 安全预演（绿灯 ${recNs}s / ${recEw}s，合规放行）。请点击下方“批准并提交”落库。`,
        narrativeEn: `Agent inspected Hospital & Parasol×People queues and passed SHACL dry-run (${recNs}s/${recEw}s green). Click Approve & Commit below to apply.`,
      };
    }

    case 'emergency_bypass': {
      await exec('read_entity_wiki', { entityKey: 'emergency:AMB-01' });
      await exec('read_entity_wiki', { entityKey: 'edge:16' });
      await exec('predictBypassETA', { roadIds: [14, 2], simTime: ctx.simTime });
      await exec('activate_emergency_corridor', { vehicleId: 'AMB-01', roadIds: [14, 2] });
      return {
        playbook: spec,
        simTime: ctx.simTime,
        steps,
        proposal,
        focusEntityKey,
        narrativeZh: '智能体完成急救绕行 ETA 对比并生成绿波走廊提案，SHACL 通行能力与清障护栏已通过。确认批准后将在三维场景点亮绿色走廊并更新 Wiki。',
        narrativeEn: 'Agent verified bypass ETA savings and passed EmergencyCorridorShape dry-run. Approve to light the 3D green wave and log to Wiki.',
      };
    }

    case 'stormwater_pump': {
      await exec('read_entity_wiki', { entityKey: 'pump:PUMP-01' });
      if (ctx.activeVersion === 'v1.1') {
        focusEntityKey = 'flood_sensor:FS-01';
        await exec('read_entity_wiki', { entityKey: 'flood_sensor:FS-01' });
        await exec('evaluateFloodSensorGrid', { simTime: ctx.simTime });
        await exec('dispatch_flood_sensor_pump', { sensorId: 'FS-01', targetPowerPct: 92 });
        return {
          playbook: spec,
          simTime: ctx.simTime,
          steps,
          proposal,
          focusEntityKey,
          narrativeZh: '检测到已升级至 v1.1 本体：智能体已自动调用 v1.1 内涝传感网格评估，定位 FS-01 超阈值积水并联动 PUMP-01 启泵排涝（SHACL 通过）。',
          narrativeEn: 'v1.1 ontology active: Agent evaluated FS-01 flood sensor telemetry and proposed sensor-triggered PUMP-01 dispatch (SHACL PASS).',
        };
      }
      await exec('query_timeseries', { entityKey: 'pump:PUMP-01', simTime: ctx.simTime });
      const fn = await exec('estimateFloodImpact', { pumpId: 'PUMP-01', simTime: ctx.simTime });
      const power = Number(fn.data.recommendedPowerPct ?? 90);
      await exec('dispatch_drainage_pump', { pumpId: 'PUMP-01', targetPowerPct: power });
      return {
        playbook: spec,
        simTime: ctx.simTime,
        steps,
        proposal,
        focusEntityKey,
        narrativeZh: `智能体已完成涵洞积水与电网负荷估算，提出以 ${power}% 功率启动 PUMP-01 排涝（SHACL 通过）。演进至 v1.1 后还将解锁水位传感网格自动联动。`,
        narrativeEn: `Agent estimated culvert flood impact and proposed PUMP-01 at ${power}% power (SHACL PASS). Evolving to v1.1 unlocks flood sensor telemetry linkage.`,
      };
    }

    case 'guardrail_block_hospital': {
      await exec('read_entity_wiki', { entityKey: 'building:10' });
      await exec('read_entity_wiki', { entityKey: 'edge:14' });
      await exec('close_road_corridor', {
        roadId: 14,
        reason: 'Simulated illegal closure blocking sole hospital ambulance corridor',
      });
      return {
        playbook: spec,
        simTime: ctx.simTime,
        steps,
        proposal,
        focusEntityKey,
        narrativeZh: '干得好！候选事务预演已触发 W3C SHACL HospitalLifelineAccessShape 红线拦截（医院开放救护通道将跌至 0 < 1）。可点击下方按钮在真实事务中验证回滚并写入 PROV-O 拒绝审计链！',
        narrativeEn: 'SHACL HospitalLifelineAccessShape caught the violation in dry-run (openAmbulanceRoutes = 0 < 1). Click below to verify transaction rollback & log the rejected attempt in PROV-O!',
      };
    }
  }
}
