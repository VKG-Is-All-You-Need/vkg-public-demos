import { IS_STATIC_BROWSER_MODE, RUNTIME_MODE } from '../api';
import { ROLLBACKABLE_OP_TYPES } from '../engine/browserEngine';
import type { FactoryMessageKey } from '../i18n/dict';
import { formatAuditModeLabel, formatProvSummary } from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { AuditChainStatus, ProvOperation } from '../types';

interface Props {
  operations: ProvOperation[];
  chain: AuditChainStatus | null;
  busy: boolean;
  onRefresh: () => void;
  onRollback: (opId: string) => void;
}

export function AuditDrawer({
  operations,
  chain,
  busy,
  onRefresh,
  onRollback,
}: Props) {
  const { locale, t } = useLocale();
  const auditModeLabel = formatAuditModeLabel(RUNTIME_MODE, locale);
  const latestRollbackableId =
    operations.find((op) => !op.rolled_back && ROLLBACKABLE_OP_TYPES.has(op.op_type))?.op_id ??
    null;

  return (
    <div className="audit-panel">
      <div className="audit-panel-head">
        <div>
          <h4>{t('audit.headTitle')}</h4>
          <p className="panel-sub">
            {IS_STATIC_BROWSER_MODE
              ? t('audit.hintBrowser', { label: auditModeLabel })
              : t('audit.hintHttp')}
          </p>
        </div>
        <button
          type="button"
          className="btn-ghost btn-xs"
          data-tour-target="action-audit-refresh"
          disabled={busy}
          onClick={onRefresh}
        >
          {t('audit.refreshBtn')}
        </button>
      </div>

      {chain && (
        <div className={`chain-banner ${chain.valid ? 'is-valid' : 'is-broken'}`}>
          <div>
            <strong>
              {chain.valid
                ? IS_STATIC_BROWSER_MODE
                  ? t('audit.chainValidBrowser', { label: auditModeLabel })
                  : t('audit.chainValidHttp')
                : t('audit.chainBroken')}
            </strong>
            <span>{t('audit.chainCheckedCount', { count: chain.checked_count })}</span>
          </div>
        </div>
      )}

      <div className="audit-list">
        {operations.length === 0 ? (
          <div className="empty-hint">{t('audit.emptyHint')}</div>
        ) : (
          operations.map((op) => {
            const canRollback = !op.rolled_back && ROLLBACKABLE_OP_TYPES.has(op.op_type);
            const opKey = `audit.op.${op.op_type}` as FactoryMessageKey;
            const translatedOp = t(opKey);
            const opLabel = translatedOp !== opKey ? translatedOp : op.op_type;
            return (
              <div
                key={op.op_id}
                className={`prov-card ${op.op_type === 'ROLLBACK' ? 'is-rbk' : ''} ${op.rolled_back ? 'is-reverted' : ''}`}
              >
                <div className="prov-card-top">
                  <span className="prov-type">{opLabel}</span>
                  <span className="prov-id">{op.target_entity}</span>
                  {op.rolled_back && (
                    <span className="prov-tag-reverted">{t('audit.tagReverted')}</span>
                  )}
                  {op.rollback_of_op_id && (
                    <span className="prov-tag-rbk">
                      {t('audit.tagRollbackOf', { opId: op.rollback_of_op_id })}
                    </span>
                  )}
                  {canRollback && (
                    <button
                      type="button"
                      className="btn-warn btn-xs prov-rbk-btn"
                      data-tour-target={
                        op.op_id === latestRollbackableId ? 'action-rollback-latest' : undefined
                      }
                      disabled={busy}
                      onClick={() => onRollback(op.op_id)}
                    >
                      {t('audit.rollbackBtn')}
                    </button>
                  )}
                </div>
                <p className="prov-summary">{formatProvSummary(op, locale)}</p>
                <div className="prov-meta">
                  <span>
                    {t('audit.actorLabel')}
                    <code>{op.actor}</code>
                  </span>
                  <span>
                    {new Date(op.created_at).toLocaleTimeString(
                      locale === 'en' ? 'en-US' : 'zh-CN',
                    )}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Collapsible PROV-O SHA-256 Cryptographic Fingerprint Evidence */}
      <details className="tech-evidence">
        <summary>
          {IS_STATIC_BROWSER_MODE
            ? t('audit.techEvidenceBrowser', { label: auditModeLabel })
            : t('audit.techEvidenceHttp')}
        </summary>
        <div className="tech-evidence-body">
          {chain && (
            <div className="chain-hash">
              HEAD SHA-256: <code>{chain.head_hash}</code>
            </div>
          )}
          {operations.map((op) => (
            <div key={op.op_id} className="prov-hashes">
              <code>{op.op_id}</code>: <code>{op.prev_hash.slice(0, 10)}…</code> →{' '}
              <code>{op.op_hash.slice(0, 10)}…</code>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
