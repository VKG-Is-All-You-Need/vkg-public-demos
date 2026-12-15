import React, { useState } from 'react';
import type { TemplateParams } from 'vkg-i18n';
import type { WaterMessageKey } from '../i18n/dict';
import { formatSwitchDuration } from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { EvolutionStatus } from '../types';

export interface WaterEvolMessage {
  key: WaterMessageKey;
  params?: TemplateParams;
  durationSec?: number;
}

interface Props {
  evolution: EvolutionStatus | null;
  busy: boolean;
  isStaticMode: boolean;
  statusMsg: WaterEvolMessage | null;
  switchingText: WaterMessageKey | null;
  lastSwitchSeconds: number | null;
  onProvision: () => void;
  onDiscover: () => void;
  onValidateApprove: () => void;
  onApplyV11: () => void;
  onRollbackV10: () => void;
  onJumpToV11Query: () => void;
}

export const EvolutionPanel: React.FC<Props> = ({
  evolution,
  busy,
  isStaticMode,
  statusMsg,
  switchingText,
  lastSwitchSeconds,
  onProvision,
  onDiscover,
  onValidateApprove,
  onApplyV11,
  onRollbackV10,
  onJumpToV11Query,
}) => {
  const { locale, t } = useLocale();
  const [diffTab, setDiffTab] = useState<'ontology.ttl' | 'mapping.ttl' | 'shapes.ttl'>('mapping.ttl');

  const activeVer = evolution?.semantic_state.active_version ?? 'v1.0';
  const tableReady = evolution?.stormwater_table_exists ?? false;
  const v11Ready = evolution?.v11_files_ready ?? false;
  const approved = evolution?.semantic_state.approved_version === 'v1.1';
  const proposal = evolution?.latest_proposal ?? null;
  const currentDiff = proposal?.diff_summary.diffs?.[diffTab] ?? '';

  const renderedStatusMsg = statusMsg
    ? t(statusMsg.key, {
        ...statusMsg.params,
        ...(statusMsg.durationSec !== undefined
          ? { duration: formatSwitchDuration(statusMsg.durationSec, locale) }
          : {}),
      })
    : null;

  return (
    <div className="panel-grid-evolution">
      <div className="card">
        <div className="card-head">
          <div>
            <h3>{isStaticMode ? t('evo.titleBrowser') : t('evo.titleHttp')}</h3>
            <p className="muted-sm">{t('evo.subtitle')}</p>
          </div>
          <span className={`tag ${activeVer === 'v1.1' ? 'tag-storm' : 'tag-accent'}`}>
            {t('evo.versionTag', { version: activeVer })}
          </span>
        </div>

        {/* Honest hot-swap wait banner & measured elapsed seconds */}
        {switchingText && (
          <div className="alert-box alert-switching" role="status">
            <strong>⏳ {t(switchingText)}</strong>
            <span className="muted-sm">{t('evo.switchingNote')}</span>
          </div>
        )}

        {!switchingText && renderedStatusMsg && (
          <div className="alert-box alert-ok">
            <strong>{renderedStatusMsg}</strong>
            {lastSwitchSeconds !== null && (
              <div className="meta-strip">
                <span>
                  {t('evo.measuredElapsed', {
                    duration: formatSwitchDuration(lastSwitchSeconds, locale),
                  })}
                </span>
              </div>
            )}
          </div>
        )}

        <div className="evol-steps">
          <div className={`evol-step ${tableReady ? 'is-done' : ''}`}>
            <div className="evol-step-head">
              <span className="step-num">1</span>
              <div>
                <strong>{t('evo.step1Title')}</strong>
                <p className="muted-sm">{t('evo.step1Desc')}</p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              data-tour-target="action-evo-provision"
              disabled={busy}
              onClick={onProvision}
            >
              {tableReady ? t('evo.step1DoneBtn') : t('evo.step1Btn')}
            </button>
          </div>

          <div className={`evol-step ${v11Ready ? 'is-done' : ''}`}>
            <div className="evol-step-head">
              <span className="step-num">2</span>
              <div>
                <strong>{t('evo.step2Title')}</strong>
                <p className="muted-sm">{t('evo.step2Desc')}</p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              data-tour-target="action-evo-discover"
              disabled={busy || !tableReady}
              onClick={onDiscover}
            >
              {v11Ready ? t('evo.step2DoneBtn') : t('evo.step2Btn')}
            </button>
          </div>

          <div className={`evol-step ${approved ? 'is-done' : ''}`}>
            <div className="evol-step-head">
              <span className="step-num">3</span>
              <div>
                <strong>{t('evo.step3Title')}</strong>
                <p className="muted-sm">{t('evo.step3Desc')}</p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-warn"
              data-tour-target="action-evo-validate"
              disabled={busy || !v11Ready}
              onClick={onValidateApprove}
            >
              {approved ? t('evo.step3DoneBtn') : t('evo.step3Btn')}
            </button>
          </div>

          <div className={`evol-step ${activeVer === 'v1.1' ? 'is-done' : ''}`}>
            <div className="evol-step-head">
              <span className="step-num">4</span>
              <div>
                <strong>{t('evo.step4Title')}</strong>
                <p className="muted-sm">
                  {isStaticMode ? t('evo.step4DescBrowser') : t('evo.step4DescHttp')}
                </p>
              </div>
            </div>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-sm btn-ok"
                data-tour-target="action-apply-v11"
                disabled={busy || !approved}
                onClick={onApplyV11}
              >
                {t('evo.applyV11Btn')}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                data-tour-target="action-rollback-v10"
                disabled={busy || activeVer === 'v1.0'}
                onClick={onRollbackV10}
              >
                {t('evo.rollbackV10Btn')}
              </button>
              {activeVer === 'v1.1' && (
                <button
                  type="button"
                  className="btn btn-sm btn-storm"
                  data-tour-target="action-jump-v11-query"
                  onClick={onJumpToV11Query}
                >
                  {t('evo.jumpV11QueryBtn')}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Dual-layer technical evidence: information_schema, Ontop validate, SHACL self-test, Unified Diff */}
        <details className="tech-evidence">
          <summary>
            {isStaticMode ? t('evo.evidenceBrowser') : t('evo.evidenceHttp')}
          </summary>
          <div className="tech-evidence-body">
            {proposal ? (
              <>
                <p className="muted-sm">
                  {t('evo.proposalLabel')}
                  <code>{proposal.proposal_id}</code>
                  {t('evo.proposalStatus', { status: proposal.status })}
                  <code>
                    {proposal.source_schema}.{proposal.source_table}
                  </code>
                </p>
                <div className="discovered-cols">
                  <small className="mono-faint">
                    {t('evo.discoveredCols', { count: proposal.discovered_columns.length })}
                  </small>
                  <div className="col-pills">
                    {proposal.discovered_columns.map((c) => (
                      <span key={c.column_name} className="col-pill">
                        <b>{c.column_name}</b>
                        <em>
                          {c.postgis_geom_type
                            ? `${c.postgis_geom_type}(SRID:${c.postgis_srid})`
                            : c.udt_name}
                        </em>
                      </span>
                    ))}
                  </div>
                </div>

                {proposal.validation_report?.ontop_validate && (
                  <div className="val-summary">
                    <div>
                      <strong>
                        {isStaticMode ? t('evo.ontopValBrowser') : t('evo.ontopValHttp')}
                      </strong>
                      <span
                        className={
                          proposal.validation_report.ontop_validate.passed
                            ? 'text-ok'
                            : 'text-danger'
                        }
                      >
                        {proposal.validation_report.ontop_validate.passed
                          ? t('evo.passed')
                          : t('evo.failed')}{' '}
                        · {proposal.validation_report.ontop_validate.latency_ms} ms
                      </span>
                    </div>
                    {proposal.validation_report.pyshacl_samples && (
                      <div>
                        <strong>
                          {isStaticMode ? t('evo.shaclValBrowser') : t('evo.shaclValHttp')}
                        </strong>
                        <span
                          className={
                            proposal.validation_report.pyshacl_samples.passed
                              ? 'text-ok'
                              : 'text-danger'
                          }
                        >
                          {t('evo.shaclSampleSummary', {
                            normal: String(
                              proposal.validation_report.pyshacl_samples.normal_sample_conforms,
                            ),
                            flood: String(
                              proposal.validation_report.pyshacl_samples.flood_sample_rejected,
                            ),
                          })}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="diff-tabs">
                  {(['ontology.ttl', 'mapping.ttl', 'shapes.ttl'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={diffTab === tab ? 'is-active' : ''}
                      onClick={() => setDiffTab(tab)}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                <pre className="code-block diff-block">
                  {currentDiff.split('\n').map((line, i) => {
                    const cls =
                      line.startsWith('+') && !line.startsWith('+++')
                        ? 'diff-add'
                        : line.startsWith('-') && !line.startsWith('---')
                          ? 'diff-del'
                          : line.startsWith('@@')
                            ? 'diff-hunk'
                            : '';
                    return (
                      <span key={i} className={cls}>
                        {line}
                        {'\n'}
                      </span>
                    );
                  })}
                </pre>
              </>
            ) : (
              <p className="muted-sm">{t('evo.emptyDiffHint')}</p>
            )}
          </div>
        </details>
      </div>
    </div>
  );
};
