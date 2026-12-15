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
        narrativeZh: `梧桐路 × 人民路 · 南北绿灯 ${recNs}s · 东西绿灯 ${recEw}s`,
        narrativeEn: `Parasol × People's · North–south ${recNs}s · East–west ${recEw}s`,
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
        narrativeZh: 'AMB-01 · 备用走廊优先',
        narrativeEn: 'AMB-01 · Priority on alternate route',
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
          narrativeZh: 'FS-01 · PUMP-01 联动排涝',
          narrativeEn: 'FS-01 · PUMP-01 drainage',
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
        narrativeZh: `PUMP-01 · 建议功率 ${power}%`,
        narrativeEn: `PUMP-01 · Proposed power ${power}%`,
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
        narrativeZh: 'SHACL 拦截 · 唯一急救通道',
        narrativeEn: 'SHACL block · Sole ER route',
      };
    }
  }
}
