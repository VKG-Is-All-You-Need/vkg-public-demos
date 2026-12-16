import { tr } from '../i18n/runtime';
import type { CaseId } from '../engine/rcaCases';
import { sourceCatalog } from '../lib/city/sourceCatalog';

type Source = keyof typeof sourceCatalog;
type Action = { label: string } & (
  | { kind: 'sample'; sources: Source[] }
  | { kind: 'rca'; id: CaseId }
  | { kind: 'evolve' }
);

interface Guide {
  why: string;
  how: string;
  unlocked: string;
  spotlight: string;
  action: Action;
}

export const STEP_MS = 6500;

export function addedSources(step: number) {
  return Object.values(sourceCatalog).filter((s) => s.stage === step);
}

export function stepGuide(step: number, active: boolean): Guide {
  switch (step) {
    case 1:
      return {
        why: tr(
          '静态地图标出了楼和路。要追踪人、车和信号灯的变化，先得知道它们在哪里。',
          'A map shows buildings and roads. To track people, cars and traffic lights, we need to link them to places.',
        ),
        how: tr(
          '读取 GeoJSON 地图文件，把建筑、道路、路口、公园、湖泊和 364 棵行道树按位置连起来。',
          'Read the GeoJSON map to link buildings, roads, junctions, parks, lakes and 364 street trees by location.',
        ),
        unlocked: tr(
          '定位市立医院、梧桐路和湖滨公园，查出急救通道和沿路绿化的位置。',
          'Find City Hospital, Parasol Road and Lakeside Park. Trace the ambulance route and see where trees line the road.',
        ),
        spotlight: 'building:10',
        action: { kind: 'sample', sources: ['gis'], label: tr('看看 GeoJSON 样本', 'View GeoJSON sample') },
      };
    case 2:
      return {
        why: tr(
          '晚高峰医院门口为什么堵？要把路口的红灯时长和附近企业的下班时间放在一起看。',
          'Why does traffic back up outside the hospital at rush hour? Compare red lights with office departure times.',
        ),
        how: tr(
          '数据留在原库。用门禁和商户记录把员工、企业与店铺连到建筑，把信号配时记录连到路口。',
          'Link access logs and shop records to people and businesses in each building, and signal timings to junctions. Data stays in place.',
        ),
        unlocked: tr(
          '哪些路口有至少 3 辆车在等红灯？星河科技现在谁在岗？这些问题都能跨库查询。',
          'Which junctions have at least three cars waiting at a red light? Who’s at work at Starlight Tech right now?',
        ),
        spotlight: 'company:starlight',
        action: {
          kind: 'sample',
          sources: ['hr', 'traffic'],
          label: tr('看 PostgreSQL / 时序样本', 'View SQL & time series'),
        },
      };
    case 3:
      return {
        why: tr(
          '气温突然升到 27.6 °C，或咖啡馆客流激增，是真实变化，还是设备读数偏了？',
          'The temperature jumps to 27.6 °C or café visits surge. Did conditions change, or is a sensor off?',
        ),
        how: tr(
          '把 MQTT 温湿度和客流读数连到道路与商户，再通过 API 接入气象站观测、公交和网约车行程。',
          'Link MQTT temperature and footfall data to streets and shops. APIs add weather station readings, bus trips and ride bookings.',
        ),
        unlocked: tr(
          '对照气象站、附近设备和周边树木，判断 E05 是否出现读数漂移。此时可查证原因，调度在下一步。',
          'Compare E05 with nearby sensors, tree cover and weather data to spot drift. Dispatch comes next.',
        ),
        spotlight: 'sensor:E05',
        action: { kind: 'sample', sources: ['iot'], label: tr('看看 MQTT 实时报文', 'View live MQTT data') },
      };
    case 4:
      return {
        why: tr(
          '查清拥堵或积水原因后，调度员和 AI 还要查预案，确认能调哪些参数、要守哪些安全红线。',
          'Once the cause is clear, dispatchers and AI need the right playbook, the settings they can change and the safety limits.',
        ),
        how: tr(
          '按时段把预案和市民工单连到事件、可能的根因和处置动作。每个动作都要检查权限和安全规则。',
          'Link playbooks and public reports to incidents, time windows, likely causes and actions. Each action has permission and safety checks.',
        ),
        unlocked: tr(
          '动态本体可追溯四类事件的根因。调绿灯、开急救通道、启泵排涝都先校验、由人确认，最近一次可一键撤回。',
          'Trace four incidents. Check signal changes, ambulance priority and pump starts before human approval. Undo the last change in one click.',
        ),
        spotlight: 'event:er_congestion',
        action: { kind: 'rca', id: 'er_congestion', label: tr('去根因分析看实况', 'Explore root causes') },
      };
    case 5:
      return {
        why: tr(
          '雨季要随时掌握涵洞积水深度。原先靠雨量和泵站状态估算，现在现场新装了水位计 FS-01。',
          'During storms, crews estimate underpass flooding from rain and pump data. A new gauge, FS-01, can measure the depth directly.',
        ),
        how: tr(
          '在线启用 v1.1，接入 FS-01 的 MQTT 读数，把水位计连到排涝泵站，加入水深安全校验规则。',
          'Activate v1.1 to register FS-01, connect its MQTT readings to the drainage pump and add safety checks for water depth.',
        ),
        unlocked: tr(
          '原有查询照常运行。接入后，「暴雨涵洞积水」诊断直接读取 FS-01 实时水位，结果标为「高置信度」。',
          'Existing queries keep running. With FS-01 online, the flood diagnosis uses live depth readings and reports high confidence.',
        ),
        spotlight: active ? 'flood_sensor:FS-01' : 'event:culvert_flooding',
        action: {
          kind: 'evolve',
          label: active
            ? tr('✓ 已挂载 v1.1 · FS-01', '✓ FS-01 live · v1.1')
            : tr('立即在线挂载 FS-01', 'Connect FS-01 now'),
        },
      };
    default:
      throw new RangeError('Unknown builder step');
  }
}
