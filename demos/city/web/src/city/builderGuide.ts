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
          '建筑、道路、路口和公园各是一类，因为它们承载的东西不同：医院有急救通道，路口有信号灯。位置读自 GeoJSON 地图，364 棵行道树也按位置连上。',
          'Buildings, roads, junctions and parks are separate classes because each carries different things: the hospital has an ambulance route, a junction has signals. Locations come from the GeoJSON map, including 364 street trees.',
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
          '企业和商户是两类：一个按门禁算离场，一个按小票算消费，都落在建筑上。信号配时挂在路口。原始记录留在各自的库里。',
          'Companies and shops are separate classes: one counts exits from badge logs, the other sales from receipts, and both sit in buildings. Signal timing hangs off junctions. Records stay in their own databases.',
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
          '设备和读数分开建模，设备挂在道路和商户上，这样附近设备和气象站能互相对照。读数来自 MQTT，气象、公交和网约车行程来自接口。',
          'Devices and their readings are modeled separately, and each device hangs off a road or shop, so nearby devices and the weather station can be compared. Readings arrive over MQTT; weather, bus and ride data come from APIs.',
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
          '事件、根因和动作各是一类。动作上写明谁能做、改动哪里、什么时候必须拦住。预案和市民工单按时段连到事件。',
          'Incidents, causes and actions are separate classes. Each action states who may run it, what it changes and when it must be blocked. Playbooks and public reports link to incidents by time.',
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
          '需求会一项项来：车从哪来、急诊还有没有床、涵洞实测水深，还有红色预警下的规则。涵洞原先靠雨量估算，现场新装了水位计 FS-01。',
          'New needs arrive one at a time: where traffic comes from, whether the ER has beds, the measured underpass depth and the rules during a red alert. The underpass depth was estimated from rain until gauge FS-01 was installed.',
        ),
        how: tr(
          '每个需求只加它需要的概念、映射或规则，原有表不改。这里先接入 FS-01：水位计和读数分成两类，连到路段和泵站。四项需求都能在动态演进里逐个启用。',
          'Each need adds only the concept, mapping or rule it requires; existing tables stay unchanged. Connect FS-01 here: the gauge and its readings are two classes linked to the road and pump. All four needs can be switched on in Live evolution.',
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
