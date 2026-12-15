import { useState } from 'react';
import { isBrowserRuntime } from '../api';
import type { LocalizedMessage } from '../i18n/dict';
import { resolveLocalizedMessage, useLocale } from '../i18n/useLocale';
import type { EvolutionStatus } from '../types';

interface Props {
  status: EvolutionStatus | null;
  busyAction: string | null;
  lastSwitchSec: number | null;
  validationBadges: { ontopValid: boolean; shaclPassed: boolean } | null;
  banner: { kind: 'ok' | 'danger'; message: LocalizedMessage } | null;
  onOnboard: () => Promise<void>;
  onDiscover: () => Promise<void>;
  onApplyV11: () => Promise<void>;
  onRollbackV10: () => Promise<void>;
}

export function EvolutionPanel({
  status,
  busyAction,
  lastSwitchSec,
  validationBadges,
  banner,
  onOnboard,
  onDiscover,
  onApplyV11,
  onRollbackV10,
}: Props) {
  const { locale, t } = useLocale();
  const [activeDiffTab, setActiveDiffTab] = useState<'ontology.ttl' | 'mapping.ttl' | 'shapes.ttl'>(
    'mapping.ttl',
  );

  const diffText = status?.diffs?.[activeDiffTab] ?? '';
  const disabled = busyAction !== null;
  const bannerText = banner ? resolveLocalizedMessage(banner.message, locale) : null;
  const elapsedFormatted =
    lastSwitchSec !== null
      ? lastSwitchSec < 1
        ? `${Math.max(1, Math.round(lastSwitchSec * 1000))} ms`
        : `${lastSwitchSec.toFixed(1)}s`
      : null;

  return (
    <div className="drawer-stack">
      <div className="drawer-section">
        <div className="section-heading">
          <span>{t('evo.heading')}</span>
          <span className={`pill ${status?.active_version === 'v1.1' ? 'rdma' : 'accent'}`}>
            {t('evo.currentPill', { version: status?.active_version ?? 'v1.0' })}
          </span>
        </div>
        <p className="muted-note">{t('evo.intro')}</p>
      </div>

      {/* Honest Hot-Switch Waiting Notice */}
      {(busyAction === 'evolve-apply-v11' || busyAction === 'evolve-rollback-v10') && (
        <div className="toast-banner" style={{ borderColor: 'var(--accent)' }}>
          <span>{t('evo.switchingBanner')}</span>
        </div>
      )}

      {banner && bannerText && <div className={`toast-banner ${banner.kind}`}>{bannerText}</div>}

      <div className="action-card">
        <div
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}
        >
          <strong style={{ fontSize: 12 }}>{t('evo.step1Title')}</strong>
          <span className={`pill ${status?.rdma_table_exists ? 'ok' : ''}`}>
            {status?.rdma_table_exists ? t('evo.step1Done') : t('evo.step1Todo')}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-rdma"
          data-tour-target="action-evolve-onboard"
          disabled={disabled}
          onClick={() => void onOnboard()}
        >
          {busyAction === 'evolve-onboard' ? t('evo.step1Busy') : t('evo.step1Btn')}
        </button>
      </div>

      <div className="action-card">
        <div
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}
        >
          <strong style={{ fontSize: 12 }}>{t('evo.step2Title')}</strong>
          <span className={`pill ${status?.v11_candidate_generated ? 'ok' : ''}`}>
            {status?.v11_candidate_generated ? t('evo.step2Done') : t('evo.step2Todo')}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          data-tour-target="action-evolve-discover"
          disabled={disabled || !status?.rdma_table_exists}
          onClick={() => void onDiscover()}
        >
          {busyAction === 'evolve-discover' ? t('evo.step2Busy') : t('evo.step2Btn')}
        </button>
        {validationBadges && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span className={`pill ${validationBadges.ontopValid ? 'ok' : 'danger'}`}>
              {t('evo.semanticCheckLabel')}
              {validationBadges.ontopValid ? t('evo.passed') : t('evo.failed')}
            </span>
            <span className={`pill ${validationBadges.shaclPassed ? 'ok' : 'danger'}`}>
              {t('evo.zeroDropCheckLabel')}
              {validationBadges.shaclPassed ? t('evo.passed') : t('evo.failed')}
            </span>
          </div>
        )}
      </div>

      <div className="action-card">
        <div
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}
        >
          <strong style={{ fontSize: 12 }}>{t('evo.step3Title')}</strong>
          {elapsedFormatted !== null && (
            <span className="pill ok">
              {t('evo.lastSwitchDuration', { elapsed: elapsedFormatted })}
            </span>
          )}
        </div>
        <div className="btn-grid-2">
          <button
            type="button"
            className="btn btn-ok"
            data-tour-target="action-evolve-apply"
            disabled={
              disabled ||
              !status?.v11_candidate_generated ||
              status?.active_version === 'v1.1'
            }
            onClick={() => void onApplyV11()}
          >
            {busyAction === 'evolve-apply-v11' ? t('evo.applyingBtn') : t('evo.applyBtn')}
          </button>
          <button
            type="button"
            className="btn btn-warn"
            data-tour-target="action-evolve-rollback"
            disabled={disabled || status?.active_version === 'v1.0'}
            onClick={() => void onRollbackV10()}
          >
            {busyAction === 'evolve-rollback-v10'
              ? t('evo.rollingBackBtn')
              : t('evo.rollbackBtn')}
          </button>
        </div>
      </div>

      {/* Collapsible Hardcore Technical Evidence */}
      <details className="drawer-details tech-evidence">
        <summary>{t('evo.evidenceSummary')}</summary>
        <div className="tech-evidence-body">
          {isBrowserRuntime && <p className="muted-note">{t('evo.browserEngineNote')}</p>}
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}
          >
            <span className="muted-note">{t('evo.diffHeading')}</span>
            <div style={{ display: 'flex', gap: 4 }}>
              {(['ontology.ttl', 'mapping.ttl', 'shapes.ttl'] as const).map((fname) => (
                <button
                  key={fname}
                  type="button"
                  className={`btn btn-xs ${activeDiffTab === fname ? 'btn-primary' : ''}`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                  onClick={() => setActiveDiffTab(fname)}
                >
                  {fname.replace('.ttl', '')}
                </button>
              ))}
            </div>
          </div>

          {diffText ? (
            <pre className="diff-view">
              {diffText.split('\n').map((line, i) => {
                const cls =
                  line.startsWith('+') && !line.startsWith('+++')
                    ? 'diff-line diff-add'
                    : line.startsWith('-') && !line.startsWith('---')
                      ? 'diff-line diff-del'
                      : line.startsWith('@@')
                        ? 'diff-line diff-hunk'
                        : 'diff-line';
                return (
                  <span key={i} className={cls}>
                    {line}
                  </span>
                );
              })}
            </pre>
          ) : (
            <div className="muted-note">{t('evo.diffEmpty')}</div>
          )}

          {status?.discovery.rdma_discovered && (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('evo.tableColName')}</th>
                    <th>{t('evo.tableColType')}</th>
                    <th>{t('evo.tableColFk')}</th>
                  </tr>
                </thead>
                <tbody>
                  {status.discovery.columns.map((c) => {
                    const fk = status.discovery.foreign_keys.find(
                      (f) => f.column_name === c.column_name,
                    );
                    return (
                      <tr key={c.column_name}>
                        <td>
                          {c.column_name}
                          {c.column_name === status.discovery.primary_key ? ' [PK]' : ''}
                        </td>
                        <td>{c.data_type}</td>
                        <td>{fk ? `${fk.foreign_schema}.${fk.foreign_table}` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
