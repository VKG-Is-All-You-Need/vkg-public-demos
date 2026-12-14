import { CheckCircle2, ChevronRight, RefreshCw, RotateCcw, ShieldAlert } from 'lucide-react';
import type { RuntimeMode } from '../api';
import type { AuditResponse } from '../types';

const ACTION_LABELS: Record<string, string> = {
  switch_tie_line: '联络开关合环转供',
  shed_noncritical_load: '有序削峰减载',
  dispatch_maintenance_order: '派发抢修工单',
  dispatch_v2g_discharge: 'V2G 反向放电支撑',
  rollback: '一键安全撤回',
  rollback_operation: '一键安全撤回',
  evolve_ontology: '本体版本在线演化',
  demo_reset: '保留审计演练复位',
};

interface Props {
  audit: AuditResponse | null;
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
  runtimeMode = 'browser',
  primaryRollbackOpId = null,
  busy,
  error,
  onRollback,
  onRefresh,
}: Props) {
  const isBrowserMode = runtimeMode === 'browser';
  const chain = audit?.chain;
  const ops = audit?.operations ?? [];
  const fallbackRollbackOpId =
    primaryRollbackOpId ?? ops.find((op) => op.status === 'COMMITTED' && !op.rolled_back)?.op_id ?? null;

  return (
    <div className="drawer-pane">
      <div className="drawer-pane-head">
        <div>
          <span className="strip-label">
            {isBrowserMode ? '本地可校验审计（SHA-256 PROV-O）' : '全链路操作追溯与一键撤回'}
          </span>
          <p className="card-hint">
            {isBrowserMode
              ? '每次受控执行均经 @noble/hashes SHA-256 链式存证于本地 PGlite，支持行版本核对一键撤回。'
              : '每次受控执行均完整留痕且防篡改，任何操作可随时精准回退。'}
          </p>
        </div>
        <button type="button" className="btn-ghost btn-xs" onClick={onRefresh} disabled={busy}>
          <RefreshCw size={12} />
          <span>刷新核验</span>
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
                ? `防篡改追溯链完整可信（共 ${chain.total_records} 条存证）`
                : `追溯链校验异常：${chain.broken_at} (${chain.reason})`}
            </div>
            <span className="card-hint">演练复位仅重置电网工况，所有操作留痕永久保留。</span>
          </div>
        </div>
      )}

      {error && <div className="alert-banner alert-danger">{error}</div>}

      <div className="prov-list">
        {ops.length === 0 ? (
          <div className="empty-state">
            暂无已生效的处置记录。前往「AI 处置与红线」批准合规方案后，此处将实时生成可追溯记录与一键撤回入口。
          </div>
        ) : (
          ops.map((op) => {
            const canRollback = op.status === 'COMMITTED' && !op.rolled_back;
            const actionTitle = ACTION_LABELS[op.action_type] ?? op.action_type;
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
                      ? '撤回记录'
                      : op.status === 'EVOLVED'
                        ? '版本演化'
                        : op.status === 'RESET'
                          ? '演练复位'
                          : op.rolled_back
                            ? '已撤回'
                            : '已生效'}
                  </span>
                </div>

                <div className="prov-tags-row">
                  <span className="prov-action-tag">{op.op_id}</span>
                  <span className="prov-ver-tag">{op.semantic_version}</span>
                </div>

                <div className="prov-card-foot">
                  <span className="prov-time">
                    {new Date(op.created_at).toLocaleString('zh-CN')}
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
                      <span>一键撤回</span>
                    </button>
                  )}
                </div>

                <details className="tech-evidence compact-evidence">
                  <summary>
                    <ChevronRight size={12} className="tech-chevron" />
                    <span>查看底层技术证据（PROV-O 溯源 URI 与 SHA-256 哈希）</span>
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
            <span>查看整链校验摘要（SHA-256 HEAD）</span>
          </summary>
          <div className="tech-evidence-body">
            <code className="chain-hash">HEAD: {chain.head_hash}</code>
            <p className="card-hint">校验结论：{chain.reason}</p>
          </div>
        </details>
      )}
    </div>
  );
}
