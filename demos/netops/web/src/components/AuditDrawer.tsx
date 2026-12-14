import { isBrowserRuntime } from '../api';
import { BROWSER_AUDIT_MODE_LABEL } from '../engine/browserClient';
import type { AuditResponse } from '../types';

const ACTION_LABEL: Record<string, string> = {
  inject_fault: '注入告警风暴',
  reroute_traffic_backup: '安全切流至备链',
  isolate_network_link: '隔离故障光路',
  rollback_change_request: '回滚误操作变更',
  undo_operation: '一键撤回操作',
  onboard_datasource: '接入新业务数据源',
  evolve_apply: '热切上线新本体',
  evolve_rollback: '无损切回基线本体',
  demo_reset: '复位演练基线',
};

const STATUS_LABEL: Record<string, string> = {
  COMMITTED: '已生效',
  REJECTED_SHACL: '红线拦截',
  UNDONE: '已撤回',
};

interface Props {
  audit: AuditResponse | null;
  busyAction: string | null;
  busyUndoOpId: string | null;
  notice: { kind: 'ok' | 'danger'; text: string } | null;
  onUndo: (opId: string) => Promise<void>;
}

export function AuditDrawer({ audit, busyAction, busyUndoOpId, notice, onUndo }: Props) {
  const firstUndoableOpId = audit?.operations.find((op) => op.can_undo)?.op_id ?? null;

  return (
    <div className="drawer-stack">
      <div className="drawer-section">
        <div className="section-heading">
          <span>全程操作留痕与一键撤回</span>
          {audit && (
            <span className={`pill ${audit.chain_verification.valid ? 'ok' : 'danger'}`}>
              {audit.chain_verification.valid
                ? `防篡改校验通过 ✓ (${audit.chain_verification.checked_records})`
                : '完整性异常 ✕'}
            </span>
          )}
        </div>
        <p className="muted-note">
          每一次红线拦截、合规自愈与演练复位均永久留痕、不可篡改；支持随时「一键撤回」无损复原现场。
        </p>
      </div>

      {notice && <div className={`toast-banner ${notice.kind}`}>{notice.text}</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {(audit?.operations ?? []).map((op) => (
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
                <strong style={{ fontSize: 12 }}>
                  {ACTION_LABEL[op.action_type] ?? op.action_type}
                </strong>
                <span
                  className={`pill ${
                    op.status === 'REJECTED_SHACL'
                      ? 'danger'
                      : op.action_type === 'undo_operation'
                        ? 'warn'
                        : 'ok'
                  }`}
                >
                  {STATUS_LABEL[op.status] ?? op.status}
                </span>
                {op.is_undone && <span className="pill warn">已被撤回</span>}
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
                  {busyUndoOpId === op.op_id ? '撤回中...' : '一键撤回'}
                </button>
              )}
            </div>

            <div style={{ fontSize: 11.5, color: 'var(--ink-2)' }}>
              对象：<code>{op.target_entity}</code> · {new Date(op.created_at).toLocaleTimeString()}
              {op.undoes_op_id && (
                <>
                  {' '}
                  · 撤回原记录 <strong>{op.undoes_op_id}</strong>
                </>
              )}
            </div>
          </div>
        ))}

        {audit && audit.operations.length === 0 && (
          <div className="muted-note">暂无操作记录，执行演练或处置动作后自动记录。</div>
        )}
      </div>

      {/* Collapsible Hardcore Technical Evidence */}
      {audit && audit.operations.length > 0 && (
        <details className="drawer-details tech-evidence">
          <summary>查看底层技术证据（PROV-O SHA-256 哈希链详情）</summary>
          <div className="tech-evidence-body">
            {isBrowserRuntime && (
              <div>
                <span className="pill ok">{BROWSER_AUDIT_MODE_LABEL}</span>
              </div>
            )}
            <div className="hash-line">
              链校验状态：{audit.chain_verification.reason}（共{' '}
              {audit.chain_verification.checked_records} 条）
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
