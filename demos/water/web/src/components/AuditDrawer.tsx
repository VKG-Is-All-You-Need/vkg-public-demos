import React from 'react';
import type { AuditResponse } from '../types';

interface Props {
  audit: AuditResponse | null;
  busy: boolean;
  isStaticMode: boolean;
  onRefresh: () => void;
  onRollback: (opId: string) => void;
}

const ACTION_LABELS: Record<string, string> = {
  seed_baseline: '初始化基准工况',
  inject_burst: '爆管险情触发',
  close_valves: '阀门开关调度',
  adjust_pump_boost: '主泵增压调节',
  dispatch_repair_crew: '抢修车队派单',
  emergency_bundle: '精准隔离 + 增压 + 派车闭环',
  rollback: '一键可逆撤回',
  evolve_apply: '本体热切升级',
  evolve_rollback: '本体版本回退',
  demo_reset: '演练基线复位（保留审计链）',
};

export const AuditDrawer: React.FC<Props> = ({
  audit,
  busy,
  isStaticMode,
  onRefresh,
  onRollback,
}) => {
  const latestReversibleOpId =
    audit?.operations.find((op) => op.reversible)?.op_id ?? null;

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>全链路操作追溯与一键撤回</h3>
          <p className="muted-sm">
            {isStaticMode
              ? '本地可校验审计（SHA-256 PROV-O）· 行版本校验安全撤回原工况'
              : '每笔应急写回防篡改留痕，支持行版本校验安全撤回原工况'}
          </p>
        </div>
        <div className="btn-row">
          {audit && (
            <span className={`tag ${audit.chain.valid ? 'tag-ok' : 'tag-danger'}`}>
              {audit.chain.valid
                ? `链路完整 · ${audit.chain.length} 条`
                : `校验异常 @ ${audit.chain.broken_at}`}
            </span>
          )}
          <button
            type="button"
            className="btn btn-sm"
            data-tour-target="action-audit-refresh"
            disabled={busy}
            onClick={onRefresh}
          >
            ↻ 校验刷新
          </button>
        </div>
      </div>

      {!audit || audit.operations.length === 0 ? (
        <div className="empty-state">暂无操作留痕记录</div>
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
                  <strong>{ACTION_LABELS[op.action_type] ?? op.action_type}</strong>
                  {op.is_rolled_back && <span className="tag tag-warn">已撤回</span>}
                  {op.rolled_back_of && (
                    <span className="tag tag-storm">撤回 {op.rolled_back_of}</span>
                  )}
                </div>
                <div className="audit-actions">
                  <span className="mono-faint">{new Date(op.created_at).toLocaleTimeString()}</span>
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
                      ↶ 一键撤回
                    </button>
                  )}
                </div>
              </div>

              <div className="muted-sm">
                编号 <code>{op.op_id}</code> · 执行方 {op.actor}
              </div>

              {/* Dual-layer technical evidence: PROV-O SHA-256 hash chain & raw snapshots */}
              <details className="tech-evidence">
                <summary>
                  查看底层技术证据（
                  {isStaticMode
                    ? '本地可校验审计（SHA-256 PROV-O）& 前后快照 JSON'
                    : 'PROV-O SHA-256 哈希链 & 前后快照 JSON'}
                  ）
                </summary>
                <div className="tech-evidence-body">
                  <div className="hash-row">
                    <span>prev: <code>{op.prev_hash.slice(0, 16)}…</code></span>
                    <span>→</span>
                    <span>hash: <code>{op.op_hash.slice(0, 24)}…</code></span>
                  </div>
                  <div className="audit-json-grid">
                    <div>
                      <small className="mono-faint">Targets / Before</small>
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
                      <small className="mono-faint">After State</small>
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
