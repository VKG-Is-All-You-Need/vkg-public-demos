import { escapeHtml } from 'vkg-3d-layers';
import type { Locale } from 'vkg-i18n';
import type { ActionExecutionResult, ActionProposal } from '../engine/cityActions';
import { CITY_PLAYBOOKS, type PlaybookId, type PlaybookStepLog } from '../engine/playbooks';
import { tCity, type CityMessageKey } from '../i18n/dict';
import { formatShaclViolation } from '../i18n/domain';
import { formatTime } from '../lib/city/time';
import { edgeById } from '../lib/city/roads';

type Metric = [label: string, before: string, after: string, delta: string];

function describe(p: ActionProposal, lang: Locale) {
  const tr = (zh: string, en: string) => lang === 'en' ? en : zh;
  const { beforeState: b, afterState: a, visualEffect: effect } = p;
  const field = (s: typeof b, key: string, prop: string) => (s[key] as Record<string, number>)[prop];
  const time = formatTime(p.simTime);
  const metrics: Metric[] = [];
  const reduction = (from: number, to: number) => from > to ? '↓' + Math.round((1 - to / from) * 100) + '%' : tr('持平', 'Unchanged');
  const change = (n: number) => (n > 0 ? '+' : '') + n;
  let inspect = tr(p.titleZh, p.titleEn);
  let simulate = tr(p.deltaSummaryZh, p.deltaSummaryEn);
  let safety = tr('符合安全要求', 'Safety checks passed');
  let decision = tr('按方案执行', 'Apply the plan');
  switch (effect.kind) {
    case 'signal_optimized': {
      const from = field(b, 'intersection', 'green_ns_sec');
      const to = field(a, 'intersection', 'green_ns_sec');
      const name = (b.intersection as Record<string, string>)['name_' + lang];
      if (b.queue != null && a.queue != null) {
        inspect = tr(`${time} ${name}排队 ${b.queue} 辆`, `${time} · ${name}, ${b.queue} cars waiting`);
        simulate = tr(`绿灯调至 ${to} 秒，预计剩 ${a.queue} 辆`, `${to}s of green leaves ${a.queue} cars waiting`);
        metrics.push([tr('路口排队 · 辆', 'Queue · cars'), String(b.queue), String(a.queue), reduction(Number(b.queue), Number(a.queue))]);
      }
      metrics.push([tr('南北绿灯', 'Green light'), from + 's', to + 's', change(to - from) + 's']);
      safety = tr('行人过街时间充足，医院通道畅通', 'Safe crossing time and clear ER access');
      decision = tr(`南北绿灯调至 ${to} 秒`, `Set green to ${to} seconds`);
      break;
    }
    case 'green_wave': {
      const from = field(b, 'emergencyVehicle', 'eta_minutes');
      const to = field(a, 'emergencyVehicle', 'eta_minutes');
      const count = (state: typeof b) => new Set((state.roads as { id: number; emergency_priority: boolean }[])
        .filter(r => r.emergency_priority).flatMap(r => {
          const road = edgeById.get(r.id)!;
          return [road.a, road.b];
        })).size;
      inspect = tr(`${effect.vehicleId} 遇堵，预计 ${from} 分钟到院`, `${effect.vehicleId} delayed · ${from} min to hospital`);
      simulate = tr(`绕行并同步绿灯，预计 ${to} 分钟到院`, `Green lights cut the trip to ${to} min`);
      safety = tr('备用通道畅通，可优先放行', 'Detour clear for priority access');
      decision = tr('开启急救绿波', 'Give the ambulance priority');
      metrics.push([tr('到院时间 · 分钟', 'Arrival · min'), String(from), String(to), reduction(from, to)],
        [tr('绿波路口', 'Green lights'), String(count(b)), String(count(a)), tr('同步放行', 'In sync')]);
      break;
    }
    case 'pump_active': {
      const from = field(b, 'pump', 'power_pct');
      const to = field(a, 'pump', 'power_pct');
      const depth = (state: typeof b) => (state.sensors as {id: string; latest_depth_cm: number}[] | undefined)
        ?.find(s => s.id === effect.sensorId)?.latest_depth_cm ?? state.depth;
      const before = depth(b), after = depth(a);
      if (before != null && after != null) {
        inspect = tr(`${effect.sensorId ? effect.sensorId + ' 测得' : '雨中'}涵洞积水 ${before} cm`, `${effect.sensorId ?? 'Rain'} · ${before} cm at the underpass`);
        simulate = tr(`泵站开到 ${to}%，积水可降至 ${after} cm`, `${to}% power brings water to ${after} cm`);
        metrics.push([tr('涵洞积水 · cm', 'Depth · cm'), String(before), String(after), reduction(Number(before), Number(after))]);
      }
      metrics.push([tr('泵站功率', 'Pump power'), from + '%', to + '%', change(to - from) + tr(' 个百分点', ' pp')]);
      safety = tr('电网余量充足，可安全抽水', 'Enough power available to pump safely');
      decision = tr(`${effect.pumpId} 调至 ${to}%`, `Set ${effect.pumpId} to ${to}%`);
      break;
    }
    case 'guardrail_blocked':
      if (effect.roadId === 14 && !p.conforms) {
        inspect = tr('梧桐路是市立医院唯一急救通道', 'Only one route serves City Hospital');
        simulate = tr('封路后救护车将无法到院', 'Closure would cut off ambulances');
        safety = tr('触碰安全红线，已自动拦截', 'Unsafe closure blocked automatically');
        metrics.push([tr('若封路 · 可用通道', 'Routes if closed'), '1', '0', tr('危险', 'Danger')],
          [tr('系统判定', 'Decision'), '', tr('自动拦截', 'Blocked'), tr('业务零变更', 'No changes')]);
      }
  }
  if (!p.conforms) {
    decision = tr('只记录拦截，不执行操作', 'Log the block only');
    if (!metrics.length || effect.kind !== 'guardrail_blocked') safety = tr('未通过检查，已拦截', 'Blocked by safety checks');
  }
  return { findings: [inspect, simulate, safety, decision], metrics };
}

export function renderStages(lang: Locale, stage: number, proposal?: ActionProposal, result?: ActionExecutionResult | null) {
  const t = (k: CityMessageKey) => tCity(lang, k);
  const findings = proposal ? describe(proposal, lang).findings : [];
  const undone = result?.status === 'rolled_back';
  const labels = [t('agent.wiki'), t('agent.sim'), t('agent.safety'),
    t(!result ? 'agent.wait' : undone ? 'agent.undone' : result.committed ? 'agent.done' : 'agent.logged')];
  if (result) findings[3] = undone ? t('agent.restored') : !result.committed ? t('agent.record') : findings[3];
  return `<ol class="agent-stages" data-stage="${stage}">${labels.map((label, i) => {
    const complete = i + 1 < stage || stage === 4;
    return `<li class="${complete ? 'complete' : i + 1 === stage ? 'current' : ''}">
      <span>${i + 1}</span><b>${label}</b><div>${complete ? escapeHtml(findings[i]) : i + 1 === stage ? '…' : ''}</div></li>`;
  }).join('')}</ol>`;
}

export function renderAgentResult(
  proposal: ActionProposal,
  execution: ActionExecutionResult | null,
  steps: PlaybookStepLog[],
  lang: Locale,
  bookId?: PlaybookId | null,
): string {
  const t = (key: CityMessageKey) => escapeHtml(tCity(lang, key));
  const tr = (zh: string, en: string) => lang === 'en' ? en : zh;
  const undone = execution?.status === 'rolled_back';
  const blocked = !proposal.conforms || execution?.status === 'rejected';
  const audit = execution?.auditRecord;
  const report = execution?.shaclReport ?? proposal.shaclReport;
  const { metrics } = describe(proposal, lang);
  const shape = {
    signal_optimized: 'SignalTimingSafetyShape', green_wave: 'EmergencyCorridorShape',
    pump_active: proposal.toolId === 'dispatch_flood_sensor_pump'
      ? 'FloodSensorTelemetryShape · DrainagePumpLoadShape' : 'DrainagePumpLoadShape', guardrail_blocked: 'HospitalLifelineAccessShape',
  }[proposal.visualEffect.kind];
  const book = CITY_PLAYBOOKS.find(item => item.id === bookId);
  const title = book ? tr(book.titleZh, book.titleEn) : tr(proposal.titleZh, proposal.titleEn);
  const actions = execution
    ? `${execution.committed ? `<button type="button" data-result-undo>${t('agent.undo')}</button>` : ''}
      ${blocked ? '' : `<button type="button" data-result-wiki>${t('agent.openWiki')}</button>`}
      <button type="button" data-result-audit>${t('agent.openAudit')}</button>`
    : `<button type="button" data-proposal-approve="${escapeHtml(proposal.proposalId)}">${t(blocked ? 'agent.verify' : 'agent.confirm')}</button>`;
  const tx = !audit ? 'BEGIN → ROLLBACK' : blocked ? 'BEGIN → ROLLBACK → AUDIT COMMIT' : 'BEGIN → COMMIT';
  return `
    <h4 class="proposal-title">${escapeHtml(title)}</h4>
    ${renderStages(lang, 4, proposal, execution)}
    ${undone ? '' : `<div class="agent-impact">${metrics.map(([label, before, after, delta]) =>
      `<div><span>${label}</span><strong>${before ? `${before} → ` : ''}<em>${after}</em></strong><b>${delta}</b></div>`
    ).join('')}</div>`}
    <div class="proposal-actions">
      ${actions}
      <button type="button" data-proposal-dismiss>${t(execution ? 'agent.clear' : 'agent.dismiss')}</button>
    </div>
    ${proposal.visualEffect.kind === 'pump_active' && proposal.semanticVersion === 'v1.0'
      ? `<button type="button" data-result-evolve>${t('agent.evolve')}</button>` : ''}
    <details class="agent-trace" data-action-evidence>
      <summary>${t('agent.evidence')}</summary>
      <p>W3C SHACL · ${shape} · ${report.conforms ? 'PASS' : 'FAIL'}</p>
      ${report.results.map(r => `<p>${escapeHtml(formatShaclViolation(r, lang))}</p>`).join('')}
      <p>PGlite · ${tx} · ${proposal.semanticVersion} · rev ${execution?.stateRevision ?? proposal.stateRevision}</p>
      <pre>${escapeHtml(audit?.executedSql ?? proposal.executedSql)}</pre>
      ${audit ? `<p>PROV-O #${audit.seq} · SHA-256</p><code>${audit.entryHash}</code>` : ''}
      <ol class="trace-steps">${steps.map(s => `<li><b class="trace-badge">${escapeHtml(s.toolId)}</b>
        ${escapeHtml(tr(s.summaryZh, s.summaryEn))}<pre>${escapeHtml(JSON.stringify({args: s.args, impactedEntities: s.impactedEntities}, null, 2))}</pre></li>`).join('')}
      </ol>
    </details>`;
}
