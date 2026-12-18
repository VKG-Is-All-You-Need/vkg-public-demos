import { tr } from '../i18n/runtime';
import type { ActionExecutionResult, ActionPreview } from '../engine/cityActions';
import { cases, type CaseId, type RcaResult } from '../engine/cityRca';
import { sourceById } from '../lib/city/sources';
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
      chapter: '架构概览',
      title: '基于虚拟知识图谱的城市多源数据语义协同',
      body: '医院急救通道的空间位置、路口配时和救护车行程分属不同业务系统。虚拟知识图谱通过 R2RML 映射为同一设施生成统一标识，调度员从市立医院的档案出发，即可沿路网关联查询同一时段的通行状态。',
      metrics: [],
    },
    en: {
      chapter: 'Architecture',
      title: 'A virtual knowledge graph for city operations',
      body: 'Maps, signal plans and ambulance journeys use different identifiers. R2RML mappings resolve them to shared entities so dispatchers can follow the route from City Hospital and inspect traffic conditions at the same time.',
      metrics: [],
    },
  },
  {
    id: 'diagnosis',
    targets: ['[data-concept-rca]'],
    actions: ['drift', 'access'],
    zh: {
      chapter: '根因诊断',
      title: '基于跨源证据链的根因定位与置信度量化',
      body: '系统沿实体关系横向核对多源观测记录，将首要根因、下游级联影响与对照组已排除假设区分开来，并按可用证据权重排序。切换至 E05 案例可查看传感器硬件漂移的反证排除，断开「企业与门禁」则可观察缺源虚线与置信度同步降级。',
      metrics: ['首要候选 94% → 74%'],
    },
    en: {
      chapter: 'Root cause diagnosis',
      title: 'Cross-source root-cause localization and confidence scoring',
      body: 'The system traverses typed entity links across sources to separate primary root causes, downstream cascading impacts, and ruled-out hypotheses, ranking candidates by evidence weight. Switch to E05 to inspect counter-evidence against environmental heating, or disconnect HR & access to observe dashed missing links and live confidence recalculation.',
      metrics: ['Top candidate 94% → 74%'],
    },
  },
  {
    id: 'sandbox',
    targets: ['#concept-kinetics .sandbox'],
    actions: ['viewer', 'short', 'safe'],
    zh: {
      chapter: '动作治理',
      title: '动作类型提交前的角色权限核验与 SHACL 规则预检',
      body: '医院路口延长南北向绿灯时，仍须满足行人过街时间要求。沙箱先核验调度角色，再将候选配时写入临时事务，由 SHACL 校验绿灯时长与行人清空时间。试算结束后事务自动回滚，现行配时保持不变。',
      metrics: [],
    },
    en: {
      chapter: 'Action governance',
      title: 'Role checks and SHACL validation before submission',
      body: 'Extending the north–south phase must leave time for pedestrians to cross. The sandbox checks the operator’s role, then evaluates green and clearance times against SHACL constraints. Each preview rolls back, preserving the current signal plan.',
      metrics: [],
    },
  },
  {
    id: 'queries',
    targets: ['[data-city-viewport]', '[data-workbench-tab="queries"]'],
    actions: ['hospital'],
    zh: {
      chapter: '数字孪生实况',
      title: '跨源实体统一档案与七日时空状态回放',
      body: '三维路网中的建筑、交叉口和车辆均可按实体标识检索。沿七日时间轴回放晚高峰，市立医院档案会按所选时点汇总建筑位置、相邻路段和急救车辆状态，便于对照不同日期同一时段的通行条件。',
      metrics: [],
    },
    en: {
      chapter: 'Digital twin',
      title: 'Entity records and seven days of playback',
      body: 'Select a building, junction or vehicle to inspect its record at any point on the seven-day timeline. The City Hospital record combines its location with nearby roads and ambulance status, enabling comparisons across evening peaks.',
      metrics: [],
    },
  },
  {
    id: 'rca',
    targets: ['.panel-queries', '[data-source-row="hr"]'],
    actions: ['coverage'],
    zh: {
      chapter: '三维根因追踪',
      title: '沿三维路网追踪急救车延误的传播路径',
      body: '三维场景按空间关联标出星河科技 → 医院路口 → 医院西路段 → 市立医院 → 急救车。断开右侧「企业与门禁」后，离场记录缺失，左侧工作台的首要候选得分从 94% 降至 74%。',
      metrics: ['置信度 100% → 78%'],
    },
    en: {
      chapter: '3D cause tracing',
      title: 'Trace the ambulance delay through the 3D road network',
      body: 'Follow the route from Starlight Tech through Junction 7 and West Access to City Hospital and the ambulance. Disconnect HR & access on the right. Without exit records, the top score on the left drops from 94% to 74%.',
      metrics: ['Confidence 100% → 78%'],
    },
  },
  {
    id: 'agent',
    targets: ['.panel-queries'],
    actions: ['signal'],
    zh: {
      chapter: '受控执行与回退',
      title: '干道信号配时事务提交、效果量化对比与一键逆序回退',
      body: '调度员确认方案后，系统在同一事务中将医院路口南北向绿灯由 25 秒延长至 37 秒，并重算排队长度和预计到院时间。对比卡读取提交前后的状态快照，撤回时按后进先出顺序恢复配时及关联指标。',
      metrics: ['绿灯 25 → 37 秒', '排队 5.4 → 2.3 辆', '到院 6.9 → 4.7 分钟'],
    },
    en: {
      chapter: 'Execution and rollback',
      title: 'Compare signal timing changes and undo in reverse order',
      body: 'On approval, one transaction extends the north–south green from 25 to 37 seconds and updates the queue and ETA estimates. The comparison uses snapshots from that transaction. Undo restores the most recent timing and its associated metrics.',
      metrics: ['Green 25 → 37 s', 'Queue 5.4 → 2.3', 'ETA 6.9 → 4.7 min'],
    },
  },
  {
    id: 'layers',
    targets: ['.solo-bar'],
    actions: ['ontology', 'sources', 'all'],
    zh: {
      chapter: '四层架构检视',
      title: '从底层异构源、R2RML 映射到动态本体与动作审计的逐层穿透',
      body: '以医院路口排队长度为例，数据源层提供原始记录，映射层列出参数化 SQL、查询时点与目标本体类。沿对象关系图可定位受影响的路段和车辆，再到动作层核实配时约束、执行记录与审计链校验结果。',
      metrics: [],
    },
    en: {
      chapter: 'Architecture layers',
      title: 'Trace a measurement from its source to the action log',
      body: 'Follow a queue estimate from the source record through the SQL parameters and R2RML mapping. The ontology identifies affected roads and vehicles. The action layer exposes timing constraints, execution history and audit chain verification.',
      metrics: [],
    },
  },
  {
    id: 'builder',
    targets: ['[data-city-view="builder"]', '.city-topbar [data-copilot-launch]'],
    actions: ['evolution', 'assistant'],
    zh: {
      chapter: '在线演进与智能体',
      title: '零改表动态本体增量扩展与受控自然语言交互',
      body: '调度部门可按需加载潮汐车流、急诊容量和涵洞水位模块，也可单独修订暴雨预警规则，既有源表结构保持不变。城市助手将自然语言请求转换为工具调用，动作提案仍须通过权限核验、规则校验与人工确认。',
      metrics: [],
    },
    en: {
      chapter: 'Evolution and AI agents',
      title: 'Extend the ontology and govern natural language requests',
      body: 'Load traffic, ER or gauge modules independently, or revise storm rules without altering existing tables. The City Assistant translates requests into tool calls. Action proposals require authorization, validation and human approval.',
      metrics: [],
    },
  },
] as const satisfies readonly Stop[];

export type StopId = (typeof stops)[number]['id'];
export type Demo =
  | 'drift'
  | 'access'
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
  incident: CaseId;
  conceptReport?: RcaResult;
  diagnosis: RcaResult | null;
  execution: ActionExecutionResult | null;
  layer: SoloLayer;
  hospital: boolean;
  busy: boolean;
}
export function demoLabel(action: Demo, state: LiveState) {
  return {
    drift:
      state.incident === 'sensor_anomaly'
        ? tr('切回急救通道延误', 'Back to ER delay')
        : tr('切换 E05 漂移案例', 'Switch to E05 drift'),
    access: state.hr
      ? tr('模拟断开「企业与门禁」', 'Disconnect HR & access')
      : state.conceptReport?.sourceCoverage.some((s) => !s.active && s.sourceId !== 'hr')
        ? tr('恢复「企业与门禁」', 'Restore HR & access')
        : tr('恢复全源接入', 'Restore all sources'),
    viewer: tr('切换至普通访客', 'Use viewer role'),
    short: tr('校验 5 秒绿灯', 'Try 5 s green'),
    safe: tr('恢复 37 秒', 'Restore 37 s'),
    hospital: tr('打开市立医院档案', 'Open City Hospital'),
    coverage: state.hr
      ? tr('断开「企业与门禁」', 'Disconnect HR & access')
      : tr('恢复「企业与门禁」', 'Restore HR & access'),
    signal: state.execution?.committed
      ? tr('撤回这次调整', 'Undo change')
      : tr('执行配时方案', 'Apply signal plan'),
    ontology: tr('L3 对象图', 'L3 Graph'),
    sources: tr('L1 数据源', 'L1 Sources'),
    all: tr('全部四层', 'All 4 layers'),
    assistant: tr('打开城市助手', 'Open City Assistant'),
    evolution: tr('查看动态演进', 'Open live evolution'),
  }[action];
}
export const layerActions = { ontology: 3, sources: 1, all: null } as const;
export function liveResult(id: StopId, state: LiveState) {
  const { sandbox, green, diagnosis, execution } = state;
  switch (id) {
    case 'diagnosis': {
      const report = state.conceptReport;
      if (!report) return '';
      const { caseId, confidence, candidates, sourceCoverage } = report;
      const name =
        caseId === 'er_congestion'
          ? tr('急救通道延误', 'ER delay')
          : (caseId === 'sensor_anomaly' ? 'E05 ' : '') + tr(cases[caseId].short.zh, cases[caseId].short.en);
      const top = candidates[0];
      const label = top.id === 'drift' ? tr('硬件漂移', 'Hardware drift') : tr('首要候选', 'Top candidate');
      const missing = sourceCoverage
        .filter((s) => s.participates && !s.active)
        .map((s) =>
          s.sourceId === 'hr' ? tr('企业与门禁', 'HR & access') : sourceById.get(s.sourceId)!.name,
        )
        .join(tr('、', ', '));
      return (
        tr(
          `当前案例：${name} · 综合置信度 ${confidence.score}% · ${label} ${top.confidence}%`,
          `Case: ${name} · Overall confidence ${confidence.score}% · ${label} ${top.confidence}%`,
        ) + (missing ? tr(`（缺少${missing}）`, ` (missing ${missing})`) : '')
      );
    }
    case 'sandbox':
      if (!sandbox) return '';
      if (!sandbox.authorized)
        return tr('试算结果 · 普通访客无权操作，已拦截', 'The viewer role cannot change signal timing.');
      if (sandbox.conforms)
        return tr(
          `试算结果 · ${green} 秒合规，可提交确认`,
          `Preview: ${green} s passes. Ready for approval.`,
        );
      return green > 50
        ? tr(
            `试算结果 · ${green} 秒超过上限，现行配时不变`,
            `Preview: ${green} s exceeds the limit. No changes made.`,
          )
        : tr(
            `试算结果 · ${green} 秒低于下限，现行配时不变`,
            `Preview: ${green} s is below the minimum. No changes made.`,
          );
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
      const top = diagnosis.candidates[0].confidence;
      return tr(
        `当前置信度：${score}% · 首要候选 ${top}%（${note}）`,
        `Current confidence: ${score}% · Top candidate ${top}% (${note})`,
      );
    }
    case 'agent': {
      if (!execution) return '';
      if (execution.status === 'rejected')
        return tr('方案未通过检查，路口配时不变', 'Validation failed and the current timing was retained.');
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
