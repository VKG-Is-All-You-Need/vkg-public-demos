import { escapeHtml } from 'vkg-3d-layers';
import type { Locale } from 'vkg-i18n';
import type { ActionExecutionResult, ActionProposal } from '../engine/cityActions';
import type { PlaybookStepLog } from '../engine/playbooks';
import { tCity, type CityMessageKey } from '../i18n/dict';
import { formatShaclViolation } from '../i18n/domain';

export function renderAgentResult(
  proposal: ActionProposal,
  execution: ActionExecutionResult | null,
  steps: PlaybookStepLog[],
  lang: Locale,
): string {
  const t = (key: CityMessageKey) => escapeHtml(tCity(lang, key));
  const blocked = execution ? !execution.committed : !proposal.conforms;
  const title = lang === 'en' ? proposal.titleEn : proposal.titleZh;
  const delta = lang === 'en' ? proposal.deltaSummaryEn : proposal.deltaSummaryZh;
  const report = execution?.shaclReport ?? proposal.shaclReport;
  const hospital = blocked && proposal.targetEntity === 'edge:14' && proposal.toolId === 'close_road_corridor';
  const verdict = execution
    ? t(blocked ? 'agent.rejected' : 'agent.done')
    : t(blocked ? 'proposal.verdictBlocked' : 'proposal.verdictPass');
  const finalStep = execution
    ? t(blocked ? 'agent.audited' : 'agent.committed')
    : t(blocked ? 'agent.rollback' : 'agent.wait');
  const stages = [
    ...(steps.some(s => s.toolId === 'read_entity_wiki') ? [t('agent.wiki')] : []),
    ...(steps.some(s => s.kind === 'function') ? [t('agent.sim')] : []),
    'W3C SHACL',
    finalStep,
  ];
  const violations = hospital
    ? `<p class="proposal-rule"><b>HospitalLifelineAccessShape</b> ${t('agent.rule')}</p>`
    : report.results.map(r => `<p class="proposal-rule">${escapeHtml(formatShaclViolation(r, lang))}</p>`).join('');
  const actions = execution
    ? `${blocked ? '' : `<button type="button" data-result-wiki>${t('agent.openWiki')}</button>`}
       <button type="button" data-result-audit>${t(blocked ? 'agent.openRejection' : 'agent.openAudit')}</button>`
    : `<button type="button" data-proposal-approve="${escapeHtml(proposal.proposalId)}">
        ${t(blocked ? 'agent.verify' : 'agent.confirm')}
      </button>`;
  return `
    <ol class="agent-stages">${stages.map((label, i) =>
      `<li><span>${i + 1}</span>${label}</li>`).join('')}</ol>
    <div class="proposal-head"><strong>${verdict}</strong>
      ${execution && !blocked ? `<code>PROV-O #${execution.auditRecord.seq}</code>` : ''}
    </div>
    <h4 class="proposal-title">${escapeHtml(title)}</h4>
    ${blocked ? violations : `<p class="proposal-delta">${escapeHtml(delta)}</p>`}
    <div class="proposal-actions">
      ${actions}
      <button type="button" data-proposal-dismiss>${t(execution ? 'agent.clear' : 'agent.dismiss')}</button>
    </div>
    ${proposal.visualEffect.kind === 'pump_active' && proposal.semanticVersion === 'v1.0'
      ? `<button type="button" data-result-evolve>${t('agent.evolve')}</button>` : ''}`;
}
