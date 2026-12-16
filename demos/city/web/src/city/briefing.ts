import { tr } from '../i18n/runtime';
import type { ActionExecutionResult, ActionPreview } from '../engine/cityActions';
import type { RcaResult } from '../engine/cityRca';
import type { SoloLayer } from './layerFocus';

interface Copy {
  chapter: string;
  title: string;
  background: string;
  takeaway: string;
  metrics: string[];
}
interface Stop {
  id: string;
  targets: string[];
  zh: Copy;
  en: Copy;
  actions: Demo[];
}
export const stops = [
  {
    id: 'overview',
    targets: ['#concept-overview'],
    actions: [],
    zh: {
      chapter: '整体定位',
      title: '一辆救护车，串起全城调度',
      background: '晚高峰，救护车堵在市立医院门口。路况、企业下班记录和信号灯配时分别由不同部门掌握。',
      takeaway:
        '虚拟知识图谱（VKG）按需关联各部门的原始记录。动态本体把道路、车辆和可执行的动作放在一起，让调度员从查明原因走到安全处置。',
      metrics: ['9 类数据源原位接入', '查询、分析与调度', '在线扩展'],
    },
    en: {
      chapter: 'Overview',
      title: 'One ambulance, a citywide response',
      background:
        'An ambulance is stuck outside City Hospital at rush hour. Traffic, staff departures and signal timings belong to different departments.',
      takeaway:
        'A virtual knowledge graph links records where they live. The dynamic ontology connects roads and vehicles to permitted actions, so dispatchers can investigate a delay and act safely.',
      metrics: ['9 sources in place', 'Investigate and act', 'Extend live'],
    },
  },
  {
    id: 'sandbox',
    targets: ['#concept-kinetics .sandbox'],
    actions: ['viewer', 'short', 'safe'],
    zh: {
      chapter: '安全底线',
      title: '调灯之前，先守住行人安全',
      background: '为了让救护车尽快通过，调度员可以调整绿灯时长。每次改动都要兼顾行人过街和其他方向的车流。',
      takeaway:
        '试算先核对操作权限，再检查安全规则。普通访客的申请和过短的绿灯都会被拦截，合规方案交给调度员确认。',
      metrics: ['权限实时核验', '绿灯时长校验', '试算零写入'],
    },
    en: {
      chapter: 'Safety',
      title: 'Protect pedestrians before changing a light',
      background:
        'An ambulance needs a clear route. Dispatchers must also allow pedestrians to cross and traffic to move in other directions.',
      takeaway:
        'The preview checks permissions and safety limits. It blocks a viewer’s request or a dangerously short green. A dispatcher can review a safe plan before applying it.',
      metrics: ['Access checks', 'Green time checks', 'Preview only'],
    },
  },
  {
    id: 'queries',
    targets: ['[data-city-viewport]', '[data-workbench-tab="queries"]'],
    actions: ['hospital'],
    zh: {
      chapter: '全局实况',
      title: '点开一家医院，看清周边实况',
      background: '接到急救任务时，值班员需要同时了解医院位置、周边路况和救护车预计到达时间。',
      takeaway:
        '地图上的对象都有自己的档案。打开市立医院，关联数据和历史趋势就在同一处，拖动时间轴还能回看一周变化。',
      metrics: ['500+ 对象档案', '跨源联动', '7 天回放'],
    },
    en: {
      chapter: 'Live city',
      title: 'See the hospital in its surroundings',
      background:
        'When an emergency call comes in, dispatchers need the hospital location, traffic conditions and the ambulance arrival estimate.',
      takeaway:
        'Select City Hospital to explore linked records and trends in one place. Move the timeline to replay a week of activity.',
      metrics: ['500+ profiles', 'Linked records', '7 days of replay'],
    },
  },
  {
    id: 'rca',
    targets: ['.panel-queries', '[data-source-row="hr"]'],
    actions: ['coverage'],
    zh: {
      chapter: '跨源根因',
      title: '医院门口为什么会堵？',
      background: '周一傍晚，星河科技员工集中离场，车流汇入医院路口。绿灯时间偏短，排队车辆挡住了急救通道。',
      takeaway:
        '对照门禁、信号配时和排队记录，就能追溯延误。断开门禁后，证据缺口用虚线标出，置信度随之下降。',
      metrics: ['3 组关键证据', '置信度 100% → 78%', '虚线标出证据缺口'],
    },
    en: {
      chapter: 'Root causes',
      title: 'Why is the hospital entrance blocked?',
      background:
        'On Monday evening, staff leave Starlight Tech together. A short green light leaves a queue across the ambulance route.',
      takeaway:
        'Compare departures, signal timings and queues to trace the delay. Disconnect access records and the affected links turn dashed as confidence drops.',
      metrics: ['3 evidence groups', '100% → 78% confidence', 'Dashed links show gaps'],
    },
  },
  {
    id: 'agent',
    targets: ['.panel-queries'],
    actions: ['signal'],
    zh: {
      chapter: '闭环执行',
      title: '多给 12 秒绿灯，急救能否达标？',
      background:
        '救护车预计 6.9 分钟到院，超出 5 分钟目标。调度员需要尽快清空路口排队，同时保留行人过街时间。',
      takeaway:
        '系统先推演排队和到院时间，再校验安全规则。点击执行即可确认调灯，现场同步更新，改动有记录、可撤回。',
      metrics: ['绿灯 25 → 37 秒', '排队 −57%', '到院 6.9 → 4.7 分钟'],
    },
    en: {
      chapter: 'Action',
      title: 'Can 12 more seconds of green meet the target?',
      background:
        'The ambulance needs 6.9 minutes to reach the hospital. The target is five. The junction needs to clear while pedestrians still have time to cross.',
      takeaway:
        'Review the forecast. Applying the plan checks safety rules, updates the scene and records the change. Undo restores the previous settings.',
      metrics: ['Green 25 → 37 s', 'Queue −57%', 'ETA 6.9 → 4.7 min'],
    },
  },
  {
    id: 'layers',
    targets: ['.solo-bar'],
    actions: ['ontology', 'sources', 'all'],
    zh: {
      chapter: '架构透视',
      title: '每项调度决定，都能追溯到原始记录',
      background: '复盘一次急救调度，管理者关心依据来自哪里、规则如何生效、谁做了改动。',
      takeaway:
        '从底层数据源向上看，系统先按规则关联记录，再连成城市对象图，最后展示动作和审计记录。切到单层可逐项核对。',
      metrics: ['L1 数据源', 'L2 记录映射', 'L3 动态本体', 'L4 动作与审计'],
    },
    en: {
      chapter: 'Architecture',
      title: 'Trace a decision back to its evidence',
      background:
        'After an emergency, managers need to know which records informed the decision, which rules applied and who made the change.',
      takeaway:
        'Four layers trace the path from source records to linked city objects and audited actions. Isolate any layer to inspect it.',
      metrics: ['L1 Sources', 'L2 Mapping', 'L3 Ontology', 'L4 Actions & audit'],
    },
  },
  {
    id: 'builder',
    targets: ['[data-city-view="builder"]', '.city-topbar [data-copilot-launch]'],
    actions: ['assistant', 'builder', 'evolution'],
    zh: {
      chapter: '在线扩展与 AI',
      title: '接入新设备，城市服务照常运行',
      background: '雨季来了，涵洞新装水位计。调度员希望直接看到实测水深，并随时询问如何排涝。',
      takeaway:
        '五步构造展示如何在线接入 FS-01 和对应工具。城市助手可以用日常语言查水位、提出处置方案，执行仍由人确认。',
      metrics: ['v1.1 接入 FS-01', '在线扩展工具', '自然语言查询与调度'],
    },
    en: {
      chapter: 'Expansion & AI',
      title: 'Add a gauge while the city stays online',
      background:
        'A new gauge at the underpass can give dispatchers measured water depth during storms. They also need to know when to start the pump.',
      takeaway:
        'Builder shows how FS-01 and its tools come online in five steps. Ask City Copilot about flooding in plain language. A person approves any proposed action.',
      metrics: ['FS-01 in v1.1', 'Live upgrades', 'Ask in plain language'],
    },
  },
] as const satisfies readonly Stop[];

export type StopId = (typeof stops)[number]['id'];
export type Demo =
  | 'viewer'
  | 'short'
  | 'safe'
  | 'hospital'
  | 'coverage'
  | 'signal'
  | 'ontology'
  | 'sources'
  | 'all'
  | 'assistant'
  | 'builder'
  | 'evolution';
export interface LiveState {
  sandbox?: ActionPreview;
  green: number;
  hr: boolean;
  diagnosis: RcaResult | null;
  execution: ActionExecutionResult | null;
  layer: SoloLayer;
  hospital: boolean;
  busy: boolean;
}
export function demoLabel(action: Demo, state: LiveState) {
  return {
    viewer: tr('试：普通访客越权拦截', 'Try viewer access'),
    short: tr('试：5 秒绿灯红线拦截', 'Try a 5 s green'),
    safe: tr('恢复 37 秒合规', 'Restore 37 s'),
    hospital: tr('打开市立医院对象百科', 'Open City Hospital Wiki'),
    coverage: state.hr
      ? tr('断开「企业与门禁」看降级', 'Disconnect access records')
      : state.diagnosis?.sourceCoverage.some((s) => !s.active && s.sourceId !== 'hr')
        ? tr('恢复门禁看置信度回升', 'Restore access records')
        : tr('恢复全源看置信度回升', 'Restore full coverage'),
    signal: state.execution?.committed
      ? tr('一键撤回恢复现场', 'Undo signal change')
      : tr('执行信号配时优化', 'Apply signal timing'),
    ontology: tr('看 L3 动态本体', 'L3 Ontology'),
    sources: tr('看 L1 异构源', 'L1 Sources'),
    all: tr('看全部 4 层', 'All 4 layers'),
    assistant: tr('打开城市助手', 'Open City Copilot'),
    evolution: tr('看本体动态演进 Diff', 'See live ontology changes'),
    builder: tr('看五步本体构造', 'Open five-step Builder'),
  }[action];
}
export const layerActions = { ontology: 3, sources: 1, all: null } as const;
export function liveResult(id: StopId, state: LiveState) {
  const { sandbox, green, diagnosis, execution } = state;
  switch (id) {
    case 'sandbox':
      if (!sandbox) return '';
      if (!sandbox.authorized) return tr('普通访客权限不足 · 已拦截', 'Viewer request blocked');
      return sandbox.conforms
        ? tr(`${green} 秒绿灯 · 校验通过`, `${green} s green · Checks passed`)
        : tr(`${green} 秒绿灯 · 安全规则已拦截`, `${green} s green · Blocked by safety rules`);
    case 'queries':
      return state.hospital ? tr('市立医院 · 对象档案已打开', 'City Hospital · Profile open') : '';
    case 'rca': {
      if (diagnosis?.caseId !== 'er_congestion') return '';
      const score = diagnosis.confidence.score;
      const missing = diagnosis.sourceCoverage.filter((s) => s.participates && !s.active);
      const note = !missing.length
        ? tr('全源就绪', 'All sources online')
        : !state.hr
          ? tr('缺少企业与门禁', 'Access records missing')
          : tr('部分证据缺失', 'Partial evidence');
      return tr(`实时置信度 ${score}% · ${note}`, `Live confidence ${score}% · ${note}`);
    }
    case 'agent': {
      if (!execution) return '';
      if (execution.status === 'rejected')
        return tr('校验拦截 · 现场状态保留', 'Blocked · Settings unchanged');
      const after = execution.auditRecord.afterState as { eta?: number; queue?: number };
      const status = execution.committed ? tr('已生效', 'Applied') : tr('已撤回', 'Restored');
      return after.eta == null || after.queue == null
        ? status
        : tr(
            `${status} · 排队 ${after.queue} 辆 · 到院 ${after.eta} 分钟`,
            `${status} · ${after.queue} cars · ETA ${after.eta} min`,
          );
    }
    case 'layers':
      return state.layer
        ? tr(`当前单层 L${state.layer}`, `Viewing L${state.layer}`)
        : tr('当前展示全部 4 层', 'All four layers visible');
    default:
      return '';
  }
}
