import { IS_STATIC_BROWSER_MODE, STATIC_AUDIT_MODE_LABEL } from '../api';
import { ROLLBACKABLE_OP_TYPES } from '../engine/browserEngine';
import type { AuditChainStatus, ProvOperation } from '../types';

interface Props {
  operations: ProvOperation[];
  chain: AuditChainStatus | null;
  busy: boolean;
  onRefresh: () => void;
  onRollback: (opId: string) => void;
}

const OP_LABELS: Record<string, string> = {
  REROUTE_ORDER: '合规转产',
  REROUTE_PRODUCTION_ORDER: '合规转产',
  SCHEDULE_MAINTENANCE: '维保排单',
  SCHEDULE_PREVENTIVE_MAINTENANCE: '维保排单',
  RESERVE_SPARE_PART: '备件锁定',
  ROLLBACK: '无损撤回',
  EVOLVE_SEMANTIC_VERSION: '本体演化',
  DEMO_RESET: '演练复位',
};

export function AuditDrawer({
  operations,
  chain,
  busy,
  onRefresh,
  onRollback,
}: Props) {
  const latestRollbackableId =
    operations.find((op) => !op.rolled_back && ROLLBACKABLE_OP_TYPES.has(op.op_type))?.op_id ??
    null;

  return (
    <div className="audit-panel">
      <div className="audit-panel-head">
        <div>
          <h4>全流程操作留痕与一键撤回</h4>
          <p className="panel-sub">
            {IS_STATIC_BROWSER_MODE
              ? `${STATIC_AUDIT_MODE_LABEL} · 每笔 AI 处置皆有防篡改存证，复位演练亦保留完整哈希链`
              : '每笔 AI 处置皆有防篡改存证，支持无损还原（演练复位亦保留完整审计链）'}
          </p>
        </div>
        <button
          type="button"
          className="btn-ghost btn-xs"
          data-tour-target="action-audit-refresh"
          disabled={busy}
          onClick={onRefresh}
        >
          重新核验
        </button>
      </div>

      {chain && (
        <div className={`chain-banner ${chain.valid ? 'is-valid' : 'is-broken'}`}>
          <div>
            <strong>
              {chain.valid
                ? IS_STATIC_BROWSER_MODE
                  ? `✓ ${STATIC_AUDIT_MODE_LABEL} 完整有效`
                  : '✓ 审计防篡改链完整有效'
                : '✕ 审计链核验异常'}
            </strong>
            <span> · 共核验 {chain.checked_count} 笔记录</span>
          </div>
        </div>
      )}

      <div className="audit-list">
        {operations.length === 0 ? (
          <div className="empty-hint">
            尚无已提交的 AI 处置记录。请先在「AI 处置与红线」执行合规转产或维保排单。
          </div>
        ) : (
          operations.map((op) => {
            const canRollback = !op.rolled_back && ROLLBACKABLE_OP_TYPES.has(op.op_type);
            return (
              <div
                key={op.op_id}
                className={`prov-card ${op.op_type === 'ROLLBACK' ? 'is-rbk' : ''} ${op.rolled_back ? 'is-reverted' : ''}`}
              >
                <div className="prov-card-top">
                  <span className="prov-type">{OP_LABELS[op.op_type] ?? op.op_type}</span>
                  <span className="prov-id">{op.target_entity}</span>
                  {op.rolled_back && <span className="prov-tag-reverted">已撤回</span>}
                  {op.rollback_of_op_id && (
                    <span className="prov-tag-rbk">撤回 ← {op.rollback_of_op_id}</span>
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
                      一键无损撤回
                    </button>
                  )}
                </div>
                <p className="prov-summary">{op.summary}</p>
                <div className="prov-meta">
                  <span>执行方: <code>{op.actor}</code></span>
                  <span>{new Date(op.created_at).toLocaleTimeString()}</span>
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
            ? `查看底层技术证据（${STATIC_AUDIT_MODE_LABEL} 哈希链指纹）`
            : '查看底层技术证据（PROV-O SHA-256 哈希链指纹）'}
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
