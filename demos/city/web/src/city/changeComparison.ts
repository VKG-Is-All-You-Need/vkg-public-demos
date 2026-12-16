import type { ActionExecutionResult, ActionPreview, ActionProposal } from '../engine/cityActions';
import type { CityEngine } from '../engine/cityEngine';
import type { RcaResult } from '../engine/cityRca';
import { currentLang, tr } from '../i18n/runtime';
import { sourceCatalog } from '../lib/city/sourceCatalog';
import { element as el } from './chatMarkdown';

type Candidate = Extract<ActionPreview, { authorized: true }> | ActionProposal;
type Snapshot = {
  intersection?: { green_ns_sec: number };
  queue?: number;
  eta?: number;
  etaTarget?: number;
  emergencyVehicle?: { eta_minutes: number };
  roads?: { emergency_priority: boolean }[];
  pump?: { power_pct: number };
  depth?: number;
  depthAlert?: number;
  sensors?: { id: string; latest_depth_cm: number }[];
  road?: { status: string; is_hospital_lifeline: boolean; name_zh?: string; name_en?: string };
};

function card(kind: string, title: string, badge?: string) {
  const box = el('section', undefined, 'change-card');
  box.dataset.comparison = kind;
  const head = el('header');
  head.append(el('b', title));
  if (badge) head.append(el('span', badge));
  box.append(head);
  return box;
}
function row(box: HTMLElement, label: string, from: string, to: string) {
  const line = el('div', undefined, 'change-row');
  line.append(el('span', label), el('del', from), el('span', '→', 'change-arrow'), el('ins', to));
  box.append(line);
  return line;
}
function signed(value: number) {
  return (value > 0 ? '+' : '') + Number(value.toFixed(1));
}
function metric(
  box: HTMLElement,
  label: string,
  from: number | undefined,
  to: number | undefined,
  unit: string,
  mode: 'relative' | 'points' | 'absolute' = 'relative',
  note?: string,
) {
  if (from == null || to == null || !Number.isFinite(from) || !Number.isFinite(to)) return;
  const diff = to - from;
  const relative = mode === 'relative' && from !== 0;
  const delta = relative
    ? signed(Math.round((diff / from) * 100)) + '%'
    : signed(diff) + (mode === 'points' ? tr(' 个百分点', ' pp') : unit);
  const line = row(box, label, from + unit, to + unit);
  const down = mode === 'relative' && diff < 0;
  const badge = el('b', delta, 'change-delta');
  if (down) badge.classList.add('good');
  line.append(badge);
  const bars = el('div', undefined, 'change-bars');
  bars.setAttribute('aria-hidden', 'true');
  const scale = mode === 'points' ? 100 : Math.max(from, to, 1);
  for (const value of [from, to]) {
    const bar = el('i');
    bar.style.width = (100 * value) / scale + '%';
    bars.append(bar);
  }
  line.append(bars);
  if (note) line.append(el('small', note));
}

function blocked(proposed: string, actual: string, logged: boolean) {
  const box = card('blocked', tr('拟议改动 vs 实际状态 · 已安全拦截', 'Proposed vs Actual · Blocked'));
  const grid = el('div', undefined, 'change-contrast');
  for (const [label, detail] of [
    [tr('拟议改动 · 未生效', 'Proposed · Not applied'), proposed],
    [tr('实际状态 · 零变更', 'Actual · Unchanged'), actual],
  ]) {
    const side = el('div');
    side.append(el('b', label), el('span', detail));
    grid.append(side);
  }
  if (logged)
    grid.lastElementChild!.append(
      el('small', tr('0 条业务数据被修改 · 拦截已留痕', '0 records changed · Block logged')),
    );
  box.append(grid);
  return box;
}

export function viewerComparison(proposed: string) {
  return blocked(
    proposed,
    tr('普通访客只读，原有设置保留。', 'Viewer access is read-only. Current settings stay in place.'),
    false,
  );
}

// Execution receipts contain the actual transaction snapshots, already reversed on undo.
// A rejected receipt has two identical states. Only the proposal describes the attempted change.
const roadStatus = (v: string) => (v === 'closed' ? tr('封闭', 'Closed') : tr('开放', 'Open'));

export function actionComparison(p: Candidate, execution?: ActionExecutionResult) {
  const audit = execution?.auditRecord;
  const before = (audit?.beforeState ?? p.beforeState) as Snapshot;
  const after = (audit?.afterState ?? p.afterState) as Snapshot;
  const proposed = p.afterState as Snapshot;
  const effect = p.visualEffect;
  if (!p.conforms || execution?.status === 'rejected') {
    if (effect.kind === 'guardrail_blocked' && before.road && proposed.road) {
      const road = before.road.is_hospital_lifeline
        ? tr('医院西路段', 'West ER Access')
        : tr(before.road.name_zh ?? '道路', before.road.name_en ?? 'Road');
      const actual = audit ? after : before;
      const why = (execution?.shaclReport ?? p.shaclReport).results.some((r) =>
        r.sourceShape.endsWith('#HospitalMinAmbulanceRoutesProp'),
      )
        ? tr('医院须保留急救通道', 'Ambulance access required')
        : tr('安全校验未通过', 'Safety check failed');
      return blocked(
        `${road} · ${roadStatus(before.road.status)} → ${roadStatus(proposed.road.status)} · × ${why}`,
        road +
          ' · ' +
          (actual.road?.status === 'open' ? tr('保持开放', 'Stays open') : roadStatus(before.road.status)),
        !!audit,
      );
    }
    if (effect.kind === 'signal_optimized' && proposed.intersection && before.intersection) {
      const green = (n: number) => tr('南北绿灯 ' + n + ' 秒', 'North–south green ' + n + ' s');
      return blocked(
        green(proposed.intersection.green_ns_sec),
        green(before.intersection.green_ns_sec),
        !!audit,
      );
    }
    return blocked(tr(p.titleZh, p.titleEn), tr('原有设置保留', 'Settings preserved'), !!audit);
  }
  const undo = execution?.status === 'rolled_back';
  const title = !execution
    ? tr('预计效果 · 改前 → 改后', 'Expected effect · Before → After')
    : undo
      ? tr('改前 vs 改后 · 已无损复原', 'Before vs After · Restored')
      : tr('改前 vs 改后 · 已生效', 'Before vs After · Applied');
  const revision =
    execution && tr('修订 ', 'Rev ') + `v${execution.stateRevision - 1} → v${execution.stateRevision}`;
  const box = card(execution ? (undo ? 'restored' : 'applied') : 'preview', title, revision);
  const minutes = tr(' 分钟', ' min');
  switch (effect.kind) {
    case 'signal_optimized': {
      metric(
        box,
        tr('南北绿灯', 'N–S green'),
        before.intersection?.green_ns_sec,
        after.intersection?.green_ns_sec,
        tr(' 秒', ' s'),
        'absolute',
      );
      metric(box, tr('路口排队', 'Queue'), before.queue, after.queue, tr(' 辆', ' cars'));
      const limit = after.etaTarget;
      metric(
        box,
        tr('救护车预计到达', 'Ambulance ETA'),
        before.eta,
        after.eta,
        minutes,
        'relative',
        limit != null && after.eta != null && after.eta <= limit
          ? tr(`✓ 达到 ${limit} 分钟目标`, `✓ Within the ${limit}-minute target`)
          : undefined,
      );
      break;
    }
    case 'green_wave': {
      metric(
        box,
        tr('救护车到院', 'Ambulance ETA') + ' · ' + effect.vehicleId,
        before.emergencyVehicle?.eta_minutes,
        after.emergencyVehicle?.eta_minutes,
        minutes,
      );
      const priority = (s: Snapshot) =>
        s.roads?.every((r) => r.emergency_priority) ? tr('绿波已启用', 'Priority on') : tr('待命', 'Standby');
      row(box, tr('应急通道', 'ER corridor'), priority(before), priority(after));
      break;
    }
    case 'pump_active': {
      metric(
        box,
        effect.pumpId + tr(' 功率', ' power'),
        before.pump?.power_pct,
        after.pump?.power_pct,
        '%',
        'points',
      );
      const depth = (s: Snapshot) =>
        s.sensors?.find((r) => r.id === effect.sensorId)?.latest_depth_cm ?? s.depth;
      const limit = after.depthAlert;
      const water = depth(after);
      metric(
        box,
        tr('涵洞积水深度', 'Underpass depth'),
        depth(before),
        water,
        ' cm',
        'relative',
        water != null && limit != null && water < limit
          ? tr(`✓ 低于 ${limit} cm 警戒线`, `✓ Below the ${limit} cm alert level`)
          : undefined,
      );
      break;
    }
    case 'guardrail_blocked':
      if (before.road && after.road)
        row(
          box,
          tr('道路状态', 'Road status'),
          roadStatus(before.road.status),
          roadStatus(after.road.status),
        );
  }
  return box;
}

export async function versionSnapshot(engine: CityEngine) {
  const flood = await engine.readFullCoverage({ caseId: 'culvert_flooding' });
  const bundle = engine.getActiveBundle();
  if (flood.ontologyVersion !== bundle.version || flood.stateRevision !== engine.getStateRevision())
    throw Error('Stale version snapshot');
  return {
    version: bundle.version,
    sources:
      Object.values(sourceCatalog).filter((s) => s.minVersion <= bundle.version).length +
      Number(engine.getActivePacks().includes('er_capacity_api')),
    classes: Object.keys(bundle.classCatalog).length,
    tools: engine.listTools().length,
    depth: flood.evidence.find((e) => e.branchId === 'depth' && e.valueDisplay !== '—')?.origin,
    tier: flood.confidence.tier,
  };
}
type Version = Awaited<ReturnType<typeof versionSnapshot>>;
export type VersionChange = { before: Version; after: Version };
export function versionComparison({ before: a, after: b }: VersionChange) {
  const box = card('version', tr('版本对比', 'Version comparison') + ' · ' + a.version + ' → ' + b.version);
  const delta = b.sources - a.sources;
  const sign = delta > 0 ? '+' : '−';
  row(box, tr('接入数据源', 'Data sources'), String(a.sources), String(b.sources)).append(
    el('small', sign + tr(' MQTT 防汛水位流 FS-01', ' FS-01 MQTT stream')),
  );
  row(box, tr('动态本体类', 'Ontology classes'), String(a.classes), String(b.classes)).append(
    el('small', sign + tr(' 水位计、水位读数', ' Gauge and water reading')),
  );
  row(box, tr('可用本体工具', 'Available tools'), String(a.tools), String(b.tools)).append(
    el('b', signed(b.tools - a.tools), 'change-delta'),
  );
  function diagnosis(s: Version) {
    const value =
      s.depth === 'direct_observation'
        ? tr('FS-01 实测', 'FS-01 gauge')
        : s.depth === 'model_inference'
          ? tr('道路水文估算', 'Road model')
          : tr('暂无读数', 'No reading');
    return (
      value +
      ' · ' +
      { high: tr('高置信度', 'High'), medium: tr('中置信度', 'Medium'), low: tr('低置信度', 'Low') }[s.tier]
    );
  }
  row(box, tr('涵洞积水诊断', 'Flood diagnosis'), diagnosis(a), diagnosis(b)).classList.add('diagnosis');
  return box;
}

export function missingSources(r: RcaResult) {
  return r.sourceCoverage.filter((s) => s.participates && !s.active).map((s) => s.sourceId);
}
export function sourceComparison(base: RcaResult, current: RcaResult) {
  const ids = missingSources(current);
  if (
    !ids.length ||
    base.caseId !== current.caseId ||
    base.simTime !== current.simTime ||
    base.ontologyVersion !== current.ontologyVersion ||
    base.stateRevision !== current.stateRevision
  )
    return;
  const box = card('sources', tr('关源前后对比', 'Source impact'));
  const names = ids.map((id) => sourceCatalog[id].name).join(tr('、', ', '));
  const labels = new Set(
    current.evidence
      .filter((e) => e.origin === 'missing_source')
      .map((e) =>
        e.branchId === 'exits' ? tr('星河科技离场记录', 'Starlight departures') : e.label[currentLang()],
      ),
  );
  metric(box, tr('置信度', 'Confidence'), base.confidence.score, current.confidence.score, '%', 'points');
  box.append(
    el(
      'div',
      tr('完整接入（对照）', 'All sources') +
        ' · ' +
        base.confidence.score +
        '%' +
        (base.confidence.score === 100 ? tr(' · 证据齐全', ' · Complete evidence') : ''),
    ),
    el('div', tr('当前已断开', 'Offline') + ' · ' + names),
    el('div', tr('缺失', 'Missing') + ' · ' + [...labels].join(tr('、', ', '))),
  );
  const restore = el('button', tr('恢复已断开数据源', 'Restore disconnected sources'));
  restore.type = 'button';
  restore.dataset.restoreSources = '';
  box.append(restore);
  return box;
}
