import { escapeHtml } from 'vkg-3d-layers/html';
import type { Locale } from 'vkg-i18n';
import type { ActionExecutionResult, ActionProposal } from '../engine/cityActions';
import { CITY_PLAYBOOKS, type PlaybookId, type PlaybookSpec, type PlaybookStepLog } from '../engine/playbooks';
import { tCity, type CityMessageKey } from '../i18n/dict';
import { formatShaclViolation } from '../i18n/domain';
import { edgeById } from '../lib/city/roads';

type Metric = [label: string, before: string, after: string, delta: string];

function describe(p: ActionProposal, lang: Locale) {
  const tr = (zh: string, en: string) => lang === 'en' ? en : zh;
  const { beforeState: b, afterState: a, visualEffect: effect } = p;
  const field = (s: typeof b, key: string, prop: string) => (s[key] as Record<string, number>)[prop];
  const metrics: Metric[] = [];
  const reduction = (from: number, to: number) => from > to ? '↓' + Math.round((1 - to / from) * 100) + '%' : tr('持平', 'Unchanged');
  const change = (n: number) => (n > 0 ? '+' : '') + n;
  let inspect = tr(p.titleZh, p.titleEn);
  let simulate = tr(p.deltaSummaryZh, p.deltaSummaryEn);
  let safety = tr('校验通过', 'Passed');
  let decision = tr('提交变更', 'Apply change');
  switch (effect.kind) {
    case 'signal_optimized': {
      const from = field(b, 'intersection', 'green_ns_sec');
      const to = field(a, 'intersection', 'green_ns_sec');
      const name = (b.intersection as Record<string, string>)['name_' + lang];
      if (b.queue != null && a.queue != null) {
        inspect = tr(`${name} · 排队 ${b.queue} 辆`, `${name.replaceAll(' Road', '')} · ${b.queue} cars`);
        simulate = tr(`绿灯 ${to} 秒 · 排队 ${a.queue} 辆`, `${to}s green · ${a.queue} cars`);
        metrics.push([tr('路口排队 · 辆', 'Queue · cars'), String(b.queue), String(a.queue), reduction(Number(b.queue), Number(a.queue))]);
      }
      metrics.push([tr('南北绿灯', 'Green light'), from + 's', to + 's', change(to - from) + 's']);
      safety = tr('过街时间与急救通道合规', 'Crossing and ER access pass');
      decision = tr(`南北绿灯 ${to} 秒`, `North–south green · ${to}s`);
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
      inspect = tr(`${effect.vehicleId} · 到院 ${from} 分钟`, `${effect.vehicleId} · ETA ${from} min`);
      simulate = tr(`备用走廊 · 到院 ${to} 分钟`, `Bypass · ETA ${to} min`);
      safety = tr('备用通道畅通', 'Detour clear for priority access');
      decision = tr('开启急救绿波', 'Enable ambulance priority');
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
        inspect = tr(`${effect.sensorId ?? '涵洞'} · 积水 ${before} cm`, `${effect.sensorId ?? 'Underpass'} · ${before} cm`);
        simulate = tr(`功率 ${to}% · 积水 ${after} cm`, `${to}% power · ${after} cm depth`);
        metrics.push([tr('涵洞积水 · cm', 'Depth · cm'), String(before), String(after), reduction(Number(before), Number(after))]);
      }
      metrics.push([tr('泵站功率', 'Pump power'), from + '%', to + '%', change(to - from) + tr(' 个百分点', ' pp')]);
      safety = tr('电网负荷合规', 'Within grid capacity');
      decision = tr(`${effect.pumpId} 调至 ${to}%`, `Set ${effect.pumpId} to ${to}%`);
      break;
    }
    case 'guardrail_blocked':
      if (effect.roadId === 14 && !p.conforms) {
        inspect = tr('梧桐路 · 唯一急救通道', 'Parasol Rd · Sole ER route');
        simulate = tr('封路后可用通道 0 条', 'No ER access after closure');
        safety = tr('至少保留 1 条急救通道', 'One ER route required');
        metrics.push([tr('若封路 · 可用通道', 'Routes if closed'), '1', '0', tr('危险', 'Danger')],
          [tr('系统判定', 'Decision'), '', tr('自动拦截', 'Blocked'), tr('无变更', 'No changes')]);
      }
  }
  if (!p.conforms) {
    decision = tr('仅记录拦截', 'Log block only');
    if (!metrics.length || effect.kind !== 'guardrail_blocked') safety = tr('校验未通过', 'Validation failed');
  }
  return { findings: [inspect, simulate, safety, decision], metrics };
}

export function renderScenarioHeader(lang: Locale, book: PlaybookSpec, version: ActionProposal['semanticVersion'], simTime = book.recommendedSimTime) {
  const context = {
    hospital_signal_opt: 'agent.signalContext',
    emergency_bypass: 'agent.waveContext',
    stormwater_pump: version === 'v1.1' ? 'agent.floodSensorContext' : 'agent.floodContext',
    guardrail_block_hospital: 'agent.blockContext',
  } satisfies Record<PlaybookId, CityMessageKey>;
  const copy = book.id === 'emergency_bypass' && simTime !== book.recommendedSimTime
    ? (lang === 'zh' ? '按诊断时段核对 AMB-01 到院时间与备用绿波通道。' : 'Check AMB-01 arrival time and the bypass for the diagnosed window.')
    : tCity(lang, context[book.id]);
  return `<h4 class="proposal-title">${escapeHtml(lang === 'en' ? book.titleEn : book.titleZh)}</h4>
    <p class="agent-context" data-scenario="${book.id}">${escapeHtml(copy)}</p>`;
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
  const header = book ? renderScenarioHeader(lang, book, proposal.semanticVersion, proposal.simTime)
    : `<h4 class="proposal-title">${escapeHtml(tr(proposal.titleZh, proposal.titleEn))}</h4>`;
  const actions = execution
    ? `${execution.committed ? `<button type="button" data-result-undo>${t('agent.undo')}</button>` : ''}
      ${blocked ? '' : `<button type="button" data-result-wiki>${t('agent.openWiki')}</button>`}
      <button type="button" data-result-audit>${t('agent.openAudit')}</button>`
    : `<button type="button" data-proposal-approve="${escapeHtml(proposal.proposalId)}">${t(blocked ? 'agent.verify' : 'agent.confirm')}</button>`;
  const tx = !audit ? 'BEGIN → ROLLBACK' : blocked ? 'ROLLBACK · AUDIT COMMIT' : 'BEGIN → COMMIT';
  return `
    ${header}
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
