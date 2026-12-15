/**
 * Four built-in zero-key Dynamic Ontology Agent playbooks for `demos/city`.
 *
 * Every playbook executes exclusively through `invokeCityTool(...)` in the unified
 * Ontology Tool Registry — zero bypassed handlers or hidden writes.
 */
import { CITY_DICT } from '../i18n/dict';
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
  args?: Record<string, unknown>;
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
    badgeZh: CITY_DICT.zh['agent.signal'],
    badgeEn: CITY_DICT.en['agent.signal'],
    titleZh: CITY_DICT.zh['agent.signalTitle'],
    titleEn: CITY_DICT.en['agent.signalTitle'],
    summaryZh: CITY_DICT.zh['agent.signalDesc'],
    summaryEn: CITY_DICT.en['agent.signalDesc'],
    recommendedSimTime: at(0, 18, 15),
    focusEntityKey: 'building:10',
  },
  {
    id: 'emergency_bypass',
    badgeZh: CITY_DICT.zh['agent.wave'],
    badgeEn: CITY_DICT.en['agent.wave'],
    titleZh: CITY_DICT.zh['agent.waveTitle'],
    titleEn: CITY_DICT.en['agent.waveTitle'],
    summaryZh: CITY_DICT.zh['agent.waveDesc'],
    summaryEn: CITY_DICT.en['agent.waveDesc'],
    recommendedSimTime: at(0, 8, 30),
    focusEntityKey: 'emergency:AMB-01',
  },
  {
    id: 'stormwater_pump',
    badgeZh: CITY_DICT.zh['agent.flood'],
    badgeEn: CITY_DICT.en['agent.flood'],
    titleZh: CITY_DICT.zh['agent.floodTitle'],
    titleEn: CITY_DICT.en['agent.floodTitle'],
    summaryZh: CITY_DICT.zh['agent.floodDesc'],
    summaryEn: CITY_DICT.en['agent.floodDesc'],
    recommendedSimTime: at(1, 17, 0),
    focusEntityKey: 'pump:PUMP-01',
  },
  {
    id: 'guardrail_block_hospital',
    badgeZh: CITY_DICT.zh['agent.block'],
    badgeEn: CITY_DICT.en['agent.block'],
    titleZh: CITY_DICT.zh['agent.blockTitle'],
    titleEn: CITY_DICT.en['agent.blockTitle'],
    summaryZh: CITY_DICT.zh['agent.blockDesc'],
    summaryEn: CITY_DICT.en['agent.blockDesc'],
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
      args,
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
        narrativeZh: `智能体已读取市立医院与梧桐路×人民路实时排队时序，并完成 SHACL 安全预演（绿灯 ${recNs}s / ${recEw}s，合规放行）。`,
        narrativeEn: `Agent inspected Hospital & Parasol×People queues and passed SHACL dry-run (${recNs}s/${recEw}s green).`,
      };
    }

    case 'emergency_bypass': {
      await exec('read_entity_wiki', { entityKey: 'emergency:AMB-01' });
      await exec('read_entity_wiki', { entityKey: 'edge:16' });
      await exec('predictBypassETA', { vehicleId: 'AMB-01', roadIds: [14, 2], simTime: ctx.simTime });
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
      await exec('predictBypassETA', { roadIds: [14], simTime: ctx.simTime });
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
        narrativeZh: 'W3C SHACL 约束校验未通过，医院开放急救通道将降至 0 条。',
        narrativeEn: 'SHACL HospitalLifelineAccessShape caught the violation in dry-run (openAmbulanceRoutes = 0 < 1).',
      };
    }
  }
}
