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
          '城市底图需要为出勤、出行和设备观测提供统一的空间参照。仅凭地名无法区分同名道路上的不同路段，也无法判断救护车的通行路径。',
          'Dispatch records and sensor readings need a common spatial reference. A street name alone cannot identify the segment an ambulance must traverse.',
        ),
        how: tr(
          'GeoJSON 要素按建筑、路段、交叉口和公园分类。R2RML 的 IRI 模板以要素编号生成标识，路段端点引用交叉口，沿线树木按所在路段或公园关联。',
          'GeoJSON features map to buildings, roads, junctions and parks. R2RML templates turn feature IDs into IRIs, linking road endpoints to junctions and trees to roads or parks.',
        ),
        unlocked: tr(
          '从市立医院的建筑档案可定位梧桐路急救通道。沿路网拓扑检索相邻路口，为后续核对信号配时和道路通行条件提供范围。',
          'City Hospital’s record identifies its ambulance access road. Adjacent junctions define the scope for subsequent signal and route checks.',
        ),
        spotlight: 'building:10',
        action: { kind: 'sample', sources: ['gis'], label: tr('查看 GeoJSON 样本', 'View GeoJSON sample') },
      };
    case 2:
      return {
        why: tr(
          '晚高峰期间，医院附近的通勤车流与商圈客流在同一路口汇集。评估相位绿信比时，需要在同一时段核对企业离场人次、商户消费笔数和路口配时。',
          'Commuter and retail traffic converge near City Hospital in the evening. Evaluating the green split requires comparing office exits, purchases and signal timing over the same interval.',
        ),
        how: tr(
          '企业（:Company）和店铺（:Shop）通过建筑外键与 IRI 模板关联 :Building。信号相位（:SignalPhase）按交叉口和时段记录配时，门禁、收银及 TimescaleDB 时序表保留各自主键。',
          ':Company and :Shop represent separate domains. Building keys resolve to :Building IRIs, while :SignalPhase links timing intervals to :Intersection without changing access, sales or traffic tables.',
        ),
        unlocked: tr(
          '调度员可筛选等候车辆达到 3 辆的交叉口，核对相应时段的南北向绿灯时长。再结合星河科技的在岗人数和门禁流水，判断排队高峰是否与集中离场重合。',
          'Filter junctions with three or more waiting vehicles and inspect the north–south phase. Compare the queue with staffing and exit logs at Starlight Tech to identify overlapping peaks.',
        ),
        spotlight: 'company:starlight',
        action: {
          kind: 'sample',
          sources: ['hr', 'traffic'],
          label: tr('查看关系表与时序样本', 'View SQL & time series'),
        },
      };
    case 3:
      return {
        why: tr(
          '环境传感器 E05 上报 27.6 °C 时，运维人员需要区分局地升温与读数漂移。单个测点缺少空间参照，需引入邻近测点和同期气象记录。',
          'When E05 reports 27.6 °C, operators need to distinguish local warming from sensor drift. Nearby sensors and weather reports provide independent reference values.',
        ),
        how: tr(
          'W3C SOSA 将传感器与逐次观测分开建模。映射按设备编号和采样时刻关联 MQTT 读数，并按位置和时间匹配气象、公交及网约车接口记录。',
          'W3C SOSA separates each sensor from its observations. MQTT samples use the sensor ID and timestamp, while weather, bus and ride records supply geographic and temporal context.',
        ),
        unlocked: tr(
          '以 E05 为中心可查阅周边绿化分布，对照同期气象站与邻近测点温度。若偏差集中在单台设备，可将该设备列为现场复核对象。',
          'Compare E05 with weather and sensor observations for the same period, accounting for nearby tree cover. A persistent discrepancy at one device warrants inspection.',
        ),
        spotlight: 'sensor:E05',
        action: { kind: 'sample', sources: ['iot'], label: tr('查看 MQTT 报文', 'View live MQTT data') },
      };
    case 4:
      return {
        why: tr(
          '医院路口拥堵和涵洞积水涉及不同的处置规程。调度员提交方案前，需要核对事件时间、适用预案以及可调整的设备参数。',
          'Hospital congestion and flooding require different procedures. Dispatchers need the incident timeline, applicable plan and permitted settings before submitting a change.',
        ),
        how: tr(
          'OWL-Time 描述事件时段，事件对象关联工单、预案与候选根因。动作类型声明目标和参数，SHACL 校验候选状态，PROV-O 记录执行主体与状态变化。',
          'OWL-Time describes incident intervals linked to reports, plans and possible causes. Action types define parameters, SHACL validates proposed states and PROV-O records who made each change.',
        ),
        unlocked: tr(
          '可从医院拥堵事件追溯信号配时和车流证据，试算主干道急救绿波。调度员确认后可核对执行结果，并按提交顺序逆向回退。',
          'Trace hospital congestion to signal and traffic records, then preview ambulance priority. After approval, dispatchers can inspect the results and undo changes in reverse order.',
        ),
        spotlight: 'event:er_congestion',
        action: { kind: 'rca', id: 'er_congestion', label: tr('查看事件根因分析', 'Explore root causes') },
      };
    case 5:
      return {
        why: tr(
          '基线模型按降雨估算积水，难以及时反映下穿涵洞的局部变化。防汛部门布设 FS-01 后，调度系统需在保留原估算值的同时接收实测水位。',
          'Rainfall estimates can miss local flooding. Adding gauge FS-01 requires a way to compare observed and estimated depths while retaining both records.',
        ),
        how: tr(
          'v1.1 增加水位计与水位观测两个类，通过 R2RML 关联道路和泵站。其他模块可独立扩展潮汐热点、急诊容量或应急约束，既有源表结构保持不变。',
          'Version 1.1 adds gauges and readings linked to roads and pumps through R2RML. Independent modules extend traffic attribution, ER capacity and safety rules without altering existing source tables.',
        ),
        unlocked: tr(
          '接入 FS-01 后，涵洞积水诊断可引用实测值，重新评估证据置信度。调度员可对照加载前后的水深依据与泵站建议功率。',
          'With FS-01 connected, the diagnosis incorporates measured depth and updates its confidence score. Compare the supporting readings and recommended pump output before and after activation.',
        ),
        spotlight: active ? 'flood_sensor:FS-01' : 'event:culvert_flooding',
        action: {
          kind: 'evolve',
          label: active
            ? tr('✓ 已挂载 v1.1 · FS-01', '✓ FS-01 live · v1.1')
            : tr('接入水位计 FS-01', 'Connect gauge FS-01'),
        },
      };
    default:
      throw new RangeError('Unknown builder step');
  }
}
