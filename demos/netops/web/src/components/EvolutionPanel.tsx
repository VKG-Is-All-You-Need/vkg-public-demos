import { useState } from 'react';
import { isBrowserRuntime } from '../api';
import type { EvolutionStatus } from '../types';

interface Props {
  status: EvolutionStatus | null;
  busyAction: string | null;
  lastSwitchSec: number | null;
  validationBadges: { ontopValid: boolean; shaclPassed: boolean } | null;
  banner: { kind: 'ok' | 'danger'; text: string } | null;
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
  const [activeDiffTab, setActiveDiffTab] = useState<'ontology.ttl' | 'mapping.ttl' | 'shapes.ttl'>(
    'mapping.ttl',
  );

  const diffText = status?.diffs?.[activeDiffTab] ?? '';
  const disabled = busyAction !== null;

  return (
    <div className="drawer-stack">
      <div className="drawer-section">
        <div className="section-heading">
          <span>新业务热接入（智算 RDMA 集群）</span>
          <span className={`pill ${status?.active_version === 'v1.1' ? 'rdma' : 'accent'}`}>
            当前 {status?.active_version ?? 'v1.0'}
          </span>
        </div>
        <p className="muted-note">
          面对新上架的 H200 智算训练集群，无需停机、免写 ETL——3 步自动发现表结构、校验规则并热切上线。
        </p>
      </div>

      {/* Honest Hot-Switch Waiting Notice */}
      {(busyAction === 'evolve-apply-v11' || busyAction === 'evolve-rollback-v10') && (
        <div className="toast-banner" style={{ borderColor: 'var(--accent)' }}>
          <span>⏳ 原业务库继续服务，查询层正在切换…</span>
        </div>
      )}

      {banner && <div className={`toast-banner ${banner.kind}`}>{banner.text}</div>}

      <div className="action-card">
        <div
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}
        >
          <strong style={{ fontSize: 12 }}>第 1 步 · 模拟上线新业务库表</strong>
          <span className={`pill ${status?.rdma_table_exists ? 'ok' : ''}`}>
            {status?.rdma_table_exists ? '已接入' : '待接入'}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-rdma"
          data-tour-target="action-evolve-onboard"
          disabled={disabled}
          onClick={() => void onOnboard()}
        >
          {busyAction === 'evolve-onboard' ? '接入中...' : '1. 接入智算 GPU 切片业务表'}
        </button>
      </div>

      <div className="action-card">
        <div
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}
        >
          <strong style={{ fontSize: 12 }}>第 2 步 · AI 自动发现字段并验证规则</strong>
          <span className={`pill ${status?.v11_candidate_generated ? 'ok' : ''}`}>
            {status?.v11_candidate_generated ? 'v1.1 已就绪' : '待发现'}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          data-tour-target="action-evolve-discover"
          disabled={disabled || !status?.rdma_table_exists}
          onClick={() => void onDiscover()}
        >
          {busyAction === 'evolve-discover' ? '自动发现并校验中...' : '2. 自动识别新结构并校验红线'}
        </button>
        {validationBadges && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span className={`pill ${validationBadges.ontopValid ? 'ok' : 'danger'}`}>
              语义校验: {validationBadges.ontopValid ? '通过 ✓' : '失败 ✕'}
            </span>
            <span className={`pill ${validationBadges.shaclPassed ? 'ok' : 'danger'}`}>
              零丢包红线样例: {validationBadges.shaclPassed ? '通过 ✓' : '失败 ✕'}
            </span>
          </div>
        )}
      </div>

      <div className="action-card">
        <div
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}
        >
          <strong style={{ fontSize: 12 }}>第 3 步 · 批准上线 / 一键无损回退</strong>
          {lastSwitchSec !== null && (
            <span className="pill ok">
              上次耗时{' '}
              {lastSwitchSec < 1
                ? `${Math.max(1, Math.round(lastSwitchSec * 1000))} ms`
                : `${lastSwitchSec.toFixed(1)}s`}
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
            {busyAction === 'evolve-apply-v11' ? '查询层切换中...' : '批准上线 v1.1'}
          </button>
          <button
            type="button"
            className="btn btn-warn"
            data-tour-target="action-evolve-rollback"
            disabled={disabled || status?.active_version === 'v1.0'}
            onClick={() => void onRollbackV10()}
          >
            {busyAction === 'evolve-rollback-v10' ? '查询层切回中...' : '无损切回 v1.0'}
          </button>
        </div>
      </div>

      {/* Collapsible Hardcore Technical Evidence */}
      <details className="drawer-details tech-evidence">
        <summary>查看底层技术证据（语义包 Diff / information_schema 发现）</summary>
        <div className="tech-evidence-body">
          {isBrowserRuntime && (
            <p className="muted-note">
              引擎：PGlite WASM 实时 <code>information_schema</code> 探测 + <code>shacl-engine</code>{' '}
              零丢包正反例双重校验 + 预编译语义目录原子热切。
            </p>
          )}
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}
          >
            <span className="muted-note">不可变语义包 Diff (v1.0 → v1.1)：</span>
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
            <div className="muted-note">执行第 1、2 步后展示新增 :RdmaGpuSlice 的完整 Diff。</div>
          )}

          {status?.discovery.rdma_discovered && (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>发现列</th>
                    <th>PostgreSQL 类型</th>
                    <th>外键关联</th>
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
