import React from 'react';
import { formatActionTypeLabel, formatProvSummary } from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { AuditResponse, Snapshot } from '../types';

interface Props {
  audit: AuditResponse | null;
  snapshot?: Snapshot | null;
  busy: boolean;
  isStaticMode: boolean;
  onRefresh: () => void;
  onRollback: (opId: string) => void;
}

export const AuditDrawer: React.FC<Props> = ({
  audit,
  snapshot = null,
  busy,
  isStaticMode,
  onRefresh,
  onRollback,
}) => {
  const { locale, t } = useLocale();
  const latestReversibleOpId =
    audit?.operations.find((op) => op.reversible)?.op_id ?? null;
  const timeLocale = locale === 'en' ? 'en-US' : 'zh-CN';

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>{t('audit.headTitle')}</h3>
          <p className="muted-sm">
            {isStaticMode ? t('audit.subtitleBrowser') : t('audit.subtitleHttp')}
          </p>
        </div>
        <div className="btn-row">
          {audit && (
            <span className={`tag ${audit.chain.valid ? 'tag-ok' : 'tag-danger'}`}>
              {audit.chain.valid
                ? t('audit.chainValid', { count: audit.chain.length })
                : t('audit.chainBroken', { brokenAt: audit.chain.broken_at ?? 'unknown' })}
            </span>
          )}
          <button
            type="button"
            className="btn btn-sm"
            data-tour-target="action-audit-refresh"
            disabled={busy}
            onClick={onRefresh}
          >
            {t('audit.refreshBtn')}
          </button>
        </div>
      </div>

      {!audit || audit.operations.length === 0 ? (
        <div className="empty-state">{t('audit.empty')}</div>
      ) : (
        <div className="audit-list">
          {audit.operations.map((op) => (
            <div
              key={op.op_id}
              className={`audit-item ${op.is_rolled_back ? 'is-rolled-back' : ''}`}
            >
              <div className="audit-top">
                <div className="audit-id-group">
                  <span className="seq-badge">#{op.seq_no}</span>
                  <strong>{formatActionTypeLabel(op.action_type, locale)}</strong>
                  {op.is_rolled_back && (
                    <span className="tag tag-warn">{t('audit.rolledBackTag')}</span>
                  )}
                  {!op.reversible && !op.is_rolled_back && op.rollback_state === 'blocked_by_newer' && (
                    <span className="tag">{t('audit.blockedByNewerTag')}</span>
                  )}
                  {!op.reversible && !op.is_rolled_back && op.rollback_state === 'superseded' && (
                    <span className="tag">{t('audit.supersededTag')}</span>
                  )}
                  {op.rolled_back_of && (
                    <span className="tag tag-storm">
                      {t('audit.rollbackOfTag', { opId: op.rolled_back_of })}
                    </span>
                  )}
                </div>
                <div className="audit-actions">
                  <span className="mono-faint">
                    {new Date(op.created_at).toLocaleTimeString(timeLocale)}
                  </span>
                  {op.reversible && (
                    <button
                      type="button"
                      className="btn btn-sm btn-warn"
                      data-tour-target={
                        op.op_id === latestReversibleOpId ? 'action-rollback-latest' : undefined
                      }
                      disabled={busy}
                      onClick={() => onRollback(op.op_id)}
                    >
                      {t('audit.rollbackBtn')}
                    </button>
                  )}
                </div>
              </div>

              <p className="prov-summary">{formatProvSummary(op, locale, snapshot)}</p>

              <div className="muted-sm">
                {t('audit.opIdPrefix')}
                <code>{op.op_id}</code> · {t('audit.metaLine', { actor: op.actor })}
              </div>

              {/* Dual-layer technical evidence: PROV-O SHA-256 hash chain & raw snapshots */}
              <details className="tech-evidence">
                <summary>
                  {isStaticMode ? t('audit.evidenceBrowser') : t('audit.evidenceHttp')}
                </summary>
                <div className="tech-evidence-body">
                  <div className="hash-row">
                    <span>prev: <code>{op.prev_hash.slice(0, 16)}…</code></span>
                    <span>→</span>
                    <span>hash: <code>{op.op_hash.slice(0, 24)}…</code></span>
                  </div>
                  <div className="audit-json-grid">
                    <div>
                      <small className="mono-faint">{t('audit.jsonBeforeLabel')}</small>
                      <pre className="code-block code-mini">
                        {JSON.stringify(
                          Object.keys(op.before_state || {}).length > 0
                            ? op.before_state
                            : op.target_entities,
                          null,
                          2,
                        )}
                      </pre>
                    </div>
                    <div>
                      <small className="mono-faint">{t('audit.jsonAfterLabel')}</small>
                      <pre className="code-block code-mini">
                        {JSON.stringify(op.after_state, null, 2)}
                      </pre>
                    </div>
                  </div>
                </div>
              </details>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
