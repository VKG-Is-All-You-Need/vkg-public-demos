import { useEffect, useRef } from 'react';
import { isBrowserRuntime } from '../api';
import type { LocalizedMessage, NetOpsMessageKey } from '../i18n/dict';
import { formatAuditChainReason, formatProvSummary } from '../i18n/domain';
import { resolveLocalizedMessage, useLocale } from '../i18n/useLocale';
import type { AuditResponse, OverviewData } from '../types';

interface Props {
  audit: AuditResponse | null;
  overview?: OverviewData | null;
  busyAction: string | null;
  busyUndoOpId: string | null;
  notice: { kind: 'ok' | 'danger'; message: LocalizedMessage } | null;
  onUndo: (opId: string) => Promise<void>;
}

export function AuditDrawer({
  audit,
  overview = null,
  busyAction,
  busyUndoOpId,
  notice,
  onUndo,
}: Props) {
  const { locale, t } = useLocale();
  const firstUndoableOpId = audit?.operations.find((op) => op.can_undo)?.op_id ?? null;
  const noticeText = notice ? resolveLocalizedMessage(notice.message, locale) : null;
  const noticeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (notice?.kind === 'danger' && noticeText) {
      noticeRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [notice?.kind, noticeText]);

  return (
    <div className="drawer-stack">
      <div className="drawer-section">
        <div className="section-heading">
          <span>{t('audit.heading')}</span>
          {audit && (
            <span className={`pill ${audit.chain_verification.valid ? 'ok' : 'danger'}`}>
              {audit.chain_verification.valid
                ? t('audit.chainValidPill', { count: audit.chain_verification.checked_records })
                : t('audit.chainBrokenPill')}
            </span>
          )}
        </div>
        <p className="muted-note">{t('audit.intro')}</p>
      </div>

      {notice && noticeText && (
        <div ref={noticeRef} className={`toast-banner ${notice.kind}`}>
          {noticeText}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {(audit?.operations ?? []).map((op) => {
          const actionKey = `audit.action.${op.action_type}` as NetOpsMessageKey;
          const trAction = t(actionKey);
          const actionLabel = trAction !== actionKey ? trAction : op.action_type;
          const statusKey = `audit.status.${op.status}` as NetOpsMessageKey;
          const trStatus = t(statusKey);
          const statusLabel = trStatus !== statusKey ? trStatus : op.status;

          return (
            <div key={op.op_id} className="audit-item">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 12 }}>{actionLabel}</strong>
                  <span
                    className={`pill ${
                      op.status === 'REJECTED_SHACL'
                        ? 'danger'
                        : op.action_type === 'undo_operation'
                          ? 'warn'
                          : 'ok'
                    }`}
                  >
                    {statusLabel}
                  </span>
                  {op.is_undone && <span className="pill warn">{t('audit.undoneBadge')}</span>}
                  {!op.can_undo && !op.is_undone && op.undo_state === 'blocked_by_newer' && (
                    <span className="pill">{t('audit.blockedByNewerBadge')}</span>
                  )}
                  {!op.can_undo && !op.is_undone && op.undo_state === 'superseded' && (
                    <span className="pill">{t('audit.supersededBadge')}</span>
                  )}
                </div>

                {op.can_undo && (
                  <button
                    type="button"
                    className="btn btn-warn btn-xs"
                    data-tour-target={
                      op.op_id === firstUndoableOpId ? 'action-undo-latest' : undefined
                    }
                    disabled={busyAction !== null}
                    onClick={() => void onUndo(op.op_id)}
                  >
                    {busyUndoOpId === op.op_id ? t('audit.undoingBtn') : t('audit.undoBtn')}
                  </button>
                )}
              </div>

              <div style={{ fontSize: 11.5, color: 'var(--ink)' }}>
                {formatProvSummary(op, locale, overview)}
              </div>

              <div style={{ fontSize: 11.5, color: 'var(--ink-2)' }}>
                {t('audit.targetLabel')}
                <code>{op.target_entity}</code> ·{' '}
                {new Date(op.created_at).toLocaleTimeString(locale === 'en' ? 'en-US' : 'zh-CN')}
                {op.undoes_op_id && (
                  <>
                    {' '}
                    · {t('audit.undoesLabel')}
                    <strong>{op.undoes_op_id}</strong>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {audit && audit.operations.length === 0 && (
          <div className="muted-note">{t('audit.empty')}</div>
        )}
      </div>

      {/* Collapsible Hardcore Technical Evidence */}
      {audit && audit.operations.length > 0 && (
        <details className="drawer-details tech-evidence">
          <summary>{t('audit.evidenceSummary')}</summary>
          <div className="tech-evidence-body">
            {isBrowserRuntime && (
              <div>
                <span className="pill ok">{t('runtime.auditModeBrowser')}</span>
              </div>
            )}
            <div className="hash-line">
              {t('audit.chainStatusLine', {
                reason: formatAuditChainReason(
                  audit.chain_verification.reason,
                  audit.chain_verification.valid,
                  locale,
                ),
                count: audit.chain_verification.checked_records,
              })}
            </div>
            {audit.operations.slice(0, 12).map((op) => (
              <div key={`hash-${op.op_id}`} className="hash-line">
                <strong>{op.op_id}</strong> [{op.semantic_version}] · prev:{' '}
                {op.prev_hash.slice(0, 12)}… → hash: {op.op_hash.slice(0, 16)}…
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
