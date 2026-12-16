import type { PlaybookId } from '../engine/playbooks';
import type { ActionToolId } from '../engine/cityActions';
// Display the actual shape identifiers checked by the engine, along with readable bounds.
export const constraints: Record<PlaybookId, [string, string]> = {
  hospital_signal_opt: ['绿灯 15–50 秒，行人清空时间至少 8 秒', 'Green 15–50 s · Pedestrian clearance ≥ 8 s'],
  emergency_bypass: ['绕行路段须畅通，有效通行能力至少 40%', 'Clear route · Effective capacity ≥ 40%'],
  stormwater_pump: ['功率 0–100%，变电站须有余量', 'Power 0–100% · Grid headroom required'],
  guardrail_block_hospital: ['至少保留 1 条救护车通道', 'Keep at least one ambulance route open'],
};
export const actions: Record<PlaybookId, [string, string, string, string, ActionToolId]> = {
  hospital_signal_opt: [
    '调整信号配时',
    'Adjust signal timing',
    'node:7',
    'SignalTimingSafetyShape',
    'adjust_signal_timing',
  ],
  emergency_bypass: [
    '急救绿色通道',
    'Emergency corridor',
    'emergency:AMB-01',
    'EmergencyCorridorShape',
    'activate_emergency_corridor',
  ],
  stormwater_pump: [
    '暴雨涵洞排涝',
    'Drain the underpass',
    'pump:PUMP-01',
    'DrainagePumpLoadShape',
    'dispatch_drainage_pump',
  ],
  guardrail_block_hospital: [
    '急救通道封路校验',
    'Hospital closure check',
    'edge:14',
    'HospitalLifelineAccessShape',
    'close_road_corridor',
  ],
};
