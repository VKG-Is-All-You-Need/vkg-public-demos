import { CheckCircle2, ChevronRight, RefreshCw, RotateCcw, ShieldAlert } from 'lucide-react';
import type { RuntimeMode } from '../api';
import type { GridMessageKey } from '../i18n/dict';
import { formatProvSummary, formatRuntimeError } from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { AuditResponse, GridSnapshot } from '../types';

interface Props {
  audit: AuditResponse | null;
  snapshot?: GridSnapshot | null;
  runtimeMode?: RuntimeMode;
  primaryRollbackOpId?: string | null;
  busy: boolean;
  error: string | null;
  onRollback: (opId: string) => void;
  onRefresh: () => void;
}

/**
 * 收敛于右侧工作台「操作追溯」Tab：默认以业务视角呈现清晰的操作留痕与一键撤回，
 * 底部折叠块完整保留 PROV-O 溯源 URI 与 SHA-256 哈希链证据。
 */
export function AuditDrawer({
  audit,
  snapshot = null,
  runtimeMode = 'browser',
  primaryRollbackOpId = null,
  busy,
  error,
  onRollback,
  onRefresh,
}: Props) {
  const { locale, t } = useLocale();
  const isBrowserMode = runtimeMode === 'browser';
  const chain = audit?.chain;
  const ops = audit?.operations ?? [];
  const fallbackRollbackOpId =
    primaryRollbackOpId ?? ops.find((op) => op.status === 'COMMITTED' && !op.rolled_back)?.op_id ?? null;
  const displayError = formatRuntimeError(error, locale);

  return (
    <div className="drawer-pane">
      <div className="drawer-pane-head">
        <div>
          <span className="strip-label">
            {isBrowserMode ? t('audit.headBrowser') : t('audit.headHttp')}
          </span>
          <p className="card-hint">
            {isBrowserMode ? t('audit.hintBrowser') : t('audit.hintHttp')}
          </p>
        </div>
        <button type="button" className="btn-ghost btn-xs" onClick={onRefresh} disabled={busy}>
          <RefreshCw size={12} />
          <span>{t('audit.refreshBtn')}</span>
        </button>
      </div>

      {chain && (
        <div className={`chain-banner inline ${chain.valid ? 'is-valid' : 'is-broken'}`}>
          {chain.valid ? (
            <CheckCircle2 size={16} className="txt-emerald" />
          ) : (
            <ShieldAlert size={16} className="txt-red" />
          )}
          <div className="chain-info">
            <div className="chain-title">
              {chain.valid
                ? t('audit.chainValid', { count: chain.total_records })
                : t('audit.chainBroken', {
                    brokenAt: chain.broken_at ?? 'unknown',
                    reason: chain.reason,
                  })}
            </div>
            <span className="card-hint">{t('audit.chainResetNote')}</span>
          </div>
        </div>
      )}

      {displayError && <div className="alert-banner alert-danger">{displayError}</div>}

      <div className="prov-list">
        {ops.length === 0 ? (
          <div className="empty-state">{t('audit.empty')}</div>
        ) : (
          ops.map((op) => {
            const canRollback = op.status === 'COMMITTED' && !op.rolled_back;
            const actionKey = `audit.action.${op.action_type}` as GridMessageKey;
            const translatedAction = t(actionKey);
            const actionTitle = translatedAction !== actionKey ? translatedAction : op.action_type;
            return (
              <article
                key={op.op_id}
                className={`prov-card ${
                  op.status === 'ROLLED_BACK'
                    ? 'is-rollback'
                    : op.rolled_back
                      ? 'is-reverted'
                      : ''
                }`}
              >
                <div className="prov-card-top">
                  <div>
                    <span className="prov-seq">#{op.seq_id}</span>
                    <strong className="prov-op-id">{actionTitle}</strong>
                  </div>
                  <span
                    className={`status-pill ${
                      op.status === 'ROLLED_BACK'
                        ? 'pill-amber'
                        : op.status === 'RESET' || op.rolled_back
                          ? 'pill-neutral'
                          : 'pill-emerald'
                    }`}
                  >
                    {op.status === 'ROLLED_BACK'
                      ? t('audit.statusRolledBack')
                      : op.status === 'EVOLVED'
                        ? t('audit.statusEvolved')
                        : op.status === 'RESET'
                          ? t('audit.statusReset')
                          : op.rolled_back
                            ? t('audit.statusReverted')
                            : t('audit.statusCommitted')}
                  </span>
                </div>

                <div className="prov-tags-row">
                  <span className="prov-action-tag">{op.op_id}</span>
                  <span className="prov-ver-tag">{op.semantic_version}</span>
                </div>

                <p className="prov-summary">{formatProvSummary(op, locale, snapshot)}</p>

                <div className="prov-card-foot">
                  <span className="prov-time">
                    {new Date(op.created_at).toLocaleString(locale === 'en' ? 'en-US' : 'zh-CN')}
                  </span>
                  {canRollback && (
                    <button
                      type="button"
                      className="btn-warn-outline btn-xs"
                      data-tour-target={
                        op.op_id === fallbackRollbackOpId ? 'audit-rollback' : undefined
                      }
                      disabled={busy}
                      onClick={() => onRollback(op.op_id)}
                    >
                      <RotateCcw size={12} />
                      <span>{t('audit.rollbackBtn')}</span>
                    </button>
                  )}
                </div>

                <details className="tech-evidence compact-evidence">
                  <summary>
                    <ChevronRight size={12} className="tech-chevron" />
                    <span>{t('audit.evidenceSummary')}</span>
                  </summary>
                  <div className="tech-evidence-body">
                    <dl className="prov-uris">
                      <div>
                        <dt>Activity</dt>
                        <dd>{op.activity_uri}</dd>
                      </div>
                      <div>
                        <dt>Agent</dt>
                        <dd>{op.agent_uri}</dd>
                      </div>
                      <div>
                        <dt>Entity</dt>
                        <dd>{op.entity_uri}</dd>
                      </div>
                      {op.parent_op_id && (
                        <div>
                          <dt>Derived</dt>
                          <dd>{op.parent_op_id}</dd>
                        </div>
                      )}
                    </dl>
                    <div className="prov-hashes">
                      <span>
                        <em>prev</em> {op.prev_hash.slice(0, 12)}…
                      </span>
                      <span>→</span>
                      <span>
                        <em>hash</em> {op.op_hash.slice(0, 16)}…
                      </span>
                    </div>
                  </div>
                </details>
              </article>
            );
          })
        )}
      </div>

      {chain && (
        <details className="tech-evidence">
          <summary>
            <ChevronRight size={13} className="tech-chevron" />
            <span>{t('audit.chainHeadSummary')}</span>
          </summary>
          <div className="tech-evidence-body">
            <code className="chain-hash">HEAD: {chain.head_hash}</code>
            <p className="card-hint">
              {t('audit.chainReason', {
                reason: chain.valid ? t('audit.chainOkReason') : chain.reason,
              })}
            </p>
          </div>
        </details>
      )}
    </div>
  );
}
