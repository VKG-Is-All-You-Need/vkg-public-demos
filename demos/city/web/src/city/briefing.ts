import { tr } from '../i18n/runtime';
import type { ActionExecutionResult, ActionPreview } from '../engine/cityActions';
import type { RcaResult } from '../engine/cityRca';
import type { SoloLayer } from './layerFocus';

interface Copy {
  chapter: string;
  title: string;
  body: string;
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
      chapter: '概览',
      title: '把分散在各部门的数据连成一张城市场景',
      body:
        '城市里的地图、门禁、商户、传感器和调度各自记在不同系统里。这里按对象和关系把 9 类原始数据连起来，不用搬迁原库，就能在同一页面里查现状、查原因、做调度。',
      metrics: [],
    },
    en: {
      chapter: 'Overview',
      title: 'Connect department records into one live city view',
      body:
        'Road maps, access logs, shop records, sensors, and dispatch usually sit in separate systems. This page links nine live sources by shared entities and relations so you can inspect, diagnose, and act in one place without migrating existing databases.',
      metrics: [],
    },
  },
  {
    id: 'sandbox',
    targets: ['#concept-kinetics .sandbox'],
    actions: ['viewer', 'short', 'safe'],
    zh: {
      chapter: '权限与规则',
      title: '改信号灯前，先过权限和规则检查',
      body:
        '晚高峰救护车卡在医院路口，调度员想加长南北向绿灯，同时必须留足行人过街时间。右侧可以先试算：无权账号或过短的配时会被直接拦下，不会改动现场；只有合规方案才会交给调度员确认。',
      metrics: [],
    },
    en: {
      chapter: 'Access & rules',
      title: 'Check access and rules before changing a signal',
      body:
        'During rush hour, dispatchers may lengthen a green light for an ambulance while keeping enough time for pedestrians to cross. The preview on the right checks permissions and rules first: unauthorized or unsafe plans are blocked without changing anything.',
      metrics: [],
    },
  },
  {
    id: 'queries',
    targets: ['[data-city-viewport]', '[data-workbench-tab="queries"]'],
    actions: ['hospital'],
    zh: {
      chapter: '城市实况',
      title: '点开任意建筑或车辆，看跨部门汇总档案',
      body:
        '下方是可旋转缩放的 3D 城市和 7 天时间轴。点任意建筑、路口、传感器或车辆，都会实时汇总它的空间位置、在岗人员、客流和运行状态，不用在多个系统之间来回翻查。',
      metrics: [],
    },
    en: {
      chapter: 'Live city',
      title: 'Click any place or vehicle for one combined record',
      body:
        'Below is an interactive 3D city with a seven-day timeline. Clicking any building, intersection, sensor, or vehicle pulls its location, staff on duty, footfall, and current status into one card.',
      metrics: [],
    },
  },
  {
    id: 'rca',
    targets: ['.panel-queries', '[data-source-row="hr"]'],
    actions: ['coverage'],
    zh: {
      chapter: '原因排查',
      title: '医院门口堵车，从多份记录查原因',
      body:
        '周一 18:15，救护车预计到院 6.9 分钟，超出 5 分钟目标。系统同时核对星河科技下班门禁、路口配时和排队记录来定位原因；断开「企业与门禁」后，缺少佐证的环节会变成虚线，结论可靠度也会下调。',
      metrics: ['可靠度 100% → 78%'],
    },
    en: {
      chapter: 'Root cause',
      title: 'Trace hospital congestion across sources',
      body:
        'At 18:15 on Monday, an ambulance ETA reaches 6.9 minutes, past the 5-minute target. The system cross-checks office exit logs, signal timing, and queues. Turning off HR & access turns the missing link dashed and lowers confidence.',
      metrics: ['Confidence 100% → 78%'],
    },
  },
  {
    id: 'agent',
    targets: ['.panel-queries'],
    actions: ['signal'],
    zh: {
      chapter: '调度与撤回',
      title: '延长绿灯 12 秒，现场看前后变化',
      body:
        '确认原因后，可以直接按预案调整医院路口的南北向绿灯。系统会先算出排队和到院时间变化，再执行并留下记录；如果效果不理想，点一下就能恢复原状。',
      metrics: ['绿灯 25 → 37 秒', '排队 5.4 → 2.3 辆', '到院 6.9 → 4.7 分钟'],
    },
    en: {
      chapter: 'Actions & undo',
      title: 'Add 12 seconds of green and compare results',
      body:
        'Once the cause is clear, apply the timing plan at the hospital intersection. The system estimates queue and arrival changes first, logs the action, and lets you revert it in one click.',
      metrics: ['Green 25 → 37 s', 'Queue 5.4 → 2.3', 'ETA 6.9 → 4.7 min'],
    },
  },
  {
    id: 'layers',
    targets: ['.solo-bar'],
    actions: ['ontology', 'sources', 'all'],
    zh: {
      chapter: '系统分层',
      title: '按四层拆开看，每条结果都能追到源头',
      body:
        '切到分层视图，可以同时看底层原始数据、虚拟映射、对象关系图和动作规则，也可以单独展开某一层细看，方便说明数据从哪来、规则卡在哪。',
      metrics: [],
    },
    en: {
      chapter: 'System layers',
      title: 'Inspect each layer from raw sources to actions',
      body:
        'Switch to Layers to see raw sources, virtual mappings, the entity graph, and action rules together—or open a single layer to trace where each value and rule comes from.',
      metrics: [],
    },
  },
  {
    id: 'builder',
    targets: ['[data-city-view="builder"]', '.city-topbar [data-copilot-launch]'],
    actions: ['evolution', 'assistant'],
    zh: {
      chapter: '扩展与助手',
      title: '有新数据或新要求时，在线扩展并直接提问',
      body:
        '新增水位计、医院余床接口，或者临时收紧安全规则时，不用改造原有业务库，在线增改对象和规则就能生效；也可以打开城市助手，直接用自然语言查交通、查人物或发起调度。',
      metrics: [],
    },
    en: {
      chapter: 'Evolution & assistant',
      title: 'Extend live for new sources or rules, and ask directly',
      body:
        'When new sensors, hospital feeds, or stricter safety limits arrive, add classes and rules live without altering existing tables—or open the City Assistant to ask questions and run actions in plain language.',
      metrics: [],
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
    viewer: tr('切普通访客', 'Try viewer'),
    short: tr('试 5 秒绿灯', 'Try 5 s green'),
    safe: tr('恢复 37 秒', 'Restore 37 s'),
    hospital: tr('打开市立医院档案', 'Open City Hospital'),
    coverage: state.hr
      ? tr('断开「企业与门禁」', 'Disconnect HR & access')
      : tr('恢复「企业与门禁」', 'Restore HR & access'),
    signal: state.execution?.committed
      ? tr('撤回这次调整', 'Undo change')
      : tr('执行调灯方案', 'Apply signal plan'),
    ontology: tr('L3 对象图', 'L3 Graph'),
    sources: tr('L1 数据源', 'L1 Sources'),
    all: tr('全部四层', 'All 4 layers'),
    assistant: tr('打开城市助手', 'Open City Assistant'),
    evolution: tr('看动态演进', 'Open live evolution'),
  }[action];
}
export const layerActions = { ontology: 3, sources: 1, all: null } as const;
export function liveResult(id: StopId, state: LiveState) {
  const { sandbox, green, diagnosis, execution } = state;
  switch (id) {
    case 'sandbox':
      if (!sandbox) return '';
      if (!sandbox.authorized)
        return tr('试算结果：普通访客无权操作，已拦截', 'Preview: viewers cannot change signals. Request blocked.');
      if (sandbox.conforms)
        return tr(`试算结果：${green} 秒合规，可提交确认`, `Preview: ${green} s passes. Ready for approval.`);
      return green > 50
        ? tr(`试算结果：${green} 秒超过上限，未改动现场`, `Preview: ${green} s exceeds the limit. No changes made.`)
        : tr(`试算结果：${green} 秒低于下限，未改动现场`, `Preview: ${green} s is below the minimum. No changes made.`);
    case 'queries':
      return state.hospital ? tr('已打开市立医院档案', 'City Hospital record open') : '';
    case 'rca': {
      if (diagnosis?.caseId !== 'er_congestion') return '';
      const score = diagnosis.confidence.score;
      const missing = diagnosis.sourceCoverage.filter((s) => s.participates && !s.active);
      const note = !missing.length
        ? tr('证据完整', 'all records available')
        : !state.hr
          ? tr('缺少企业与门禁记录', 'HR & access records missing')
          : tr('部分证据缺失', 'some records missing');
      return tr(`当前可靠度：${score}%（${note}）`, `Current confidence: ${score}% (${note})`);
    }
    case 'agent': {
      if (!execution) return '';
      if (execution.status === 'rejected')
        return tr('方案未通过检查，路口配时不变', 'Plan blocked. Signal timing unchanged.');
      const after = execution.auditRecord.afterState as {
        eta?: number;
        queue?: number;
        intersection?: { green_ns_sec: number };
      };
      if (!execution.committed) {
        const seconds = after.intersection?.green_ns_sec;
        return seconds == null
          ? tr('已撤回', 'Undone')
          : tr(`已撤回：路口恢复 ${seconds} 秒绿灯`, `Undone: green restored to ${seconds} s`);
      }
      return after.eta == null || after.queue == null
        ? tr('已执行', 'Applied')
        : tr(
            `已执行：排队 ${after.queue} 辆，预计到院 ${after.eta} 分钟`,
            `Applied: ${after.queue} cars waiting, ETA ${after.eta} min`,
          );
    }
    case 'layers':
      return state.layer
        ? tr(`当前只显示 L${state.layer}`, `Viewing L${state.layer}`)
        : tr('当前显示全部四层', 'All four layers visible');
    default:
      return '';
  }
}
