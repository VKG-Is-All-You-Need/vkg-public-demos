import { useState } from 'react';
import { isBrowserRuntime } from '../api';
import { BROWSER_AUDIT_MODE_LABEL } from '../engine/browserClient';
import type { ActionResponse, OverviewData } from '../types';

interface Props {
  overview: OverviewData | null;
  busyAction: string | null;
  lastResult: ActionResponse | null;
  error: string | null;
  onInjectFault: () => Promise<void>;
  onDemoReset: () => Promise<void>;
  onDangerIsolate: () => Promise<void>;
  onDangerReroute: () => Promise<void>;
  onHealAll: () => Promise<void>;
  onHealReroute: () => Promise<void>;
  onHealIsolate: () => Promise<void>;
  onHealRollback: () => Promise<void>;
  onCustomReroute: (source: string, backup: string) => Promise<void>;
  onCustomRollback: (crId: string) => Promise<void>;
  onOpenAudit: () => void;
}

export function KineticActionsPanel({
  overview,
  busyAction,
  lastResult,
  error,
  onInjectFault,
  onDemoReset,
  onDangerIsolate,
  onDangerReroute,
  onHealAll,
  onHealReroute,
  onHealIsolate,
  onHealRollback,
  onCustomReroute,
  onCustomRollback,
  onOpenAudit,
}: Props) {
  const [customSource, setCustomSource] = useState('LNK-SP1-LF1');
  const [customBackup, setCustomBackup] = useState('LNK-SP2-LF1');
  const [customCr, setCustomCr] = useState('CHG-2026-0412');

  const links = overview?.links ?? [];
  const crs = overview?.change_requests ?? [];
  const disabled = busyAction !== null;

  return (
    <div className="drawer-stack">
      {/* Fault Injection & Audit-Preserving Reset */}
      <div className="drawer-section">
        <div className="section-heading">
          <span>演练现场一键控制</span>
          <span className="pill accent">保留操作追溯</span>
        </div>
        <div className="btn-grid-2">
          <button
            type="button"
            className="btn btn-danger"
            data-tour-target="action-inject-fault"
            disabled={disabled}
            onClick={() => void onInjectFault()}
          >
            {busyAction === 'inject' ? '注入中...' : '注入告警风暴'}
          </button>
          <button
            type="button"
            className="btn"
            data-tour-target="action-demo-reset"
            disabled={disabled}
            onClick={() => void onDemoReset()}
          >
            {busyAction === 'reset' ? '复位中...' : '复位业务基线'}
          </button>
        </div>
      </div>

      {/* Executive Guardrail Verdict Banner */}
      {error && <div className="toast-banner danger">{error}</div>}
      {lastResult && (
        <div className={`shacl-box ${lastResult.shacl.conforms ? 'conforms' : 'violation'}`}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 6,
              flexWrap: 'wrap',
            }}
          >
            <strong style={{ fontSize: 12.5 }}>
              {lastResult.shacl.conforms
                ? '红线核验通过 ✓ · 合规处置已生效'
                : '安全红线已拦截 ✕ · 核心业务零中断'}
            </strong>
            <span className={`pill ${lastResult.executed ? 'ok' : 'danger'}`}>
              {lastResult.executed ? '已执行' : '已回滚'}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 12 }}>{lastResult.message}</p>

          {lastResult.shacl.violations.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {lastResult.shacl.violations.map((v, i) => (
                <div key={i} className="violation-item">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 6,
                      flexWrap: 'wrap',
                    }}
                  >
                    <strong style={{ color: 'var(--danger)', fontSize: 11.5 }}>触发红线规则</strong>
                    {v.value != null && <span className="pill danger">实测值: {v.value}</span>}
                  </div>
                  <div style={{ fontSize: 11.5 }}>{v.message}</div>
                </div>
              ))}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span className="muted-note">已自动写入防篡改追溯记录</span>
            <button type="button" className="btn btn-xs" onClick={onOpenAudit}>
              去操作追溯 / 撤回 →
            </button>
          </div>
        </div>
      )}

      {/* Guided Red-Line Drills */}
      <div className="drawer-section">
        <div className="section-heading">
          <span>安全红线试探（验证 AI 不越权）</span>
          <span className="pill danger">必定拦截</span>
        </div>
        <div className="action-card danger-border">
          <strong style={{ fontSize: 12 }}>红线 A · 冒险直接断链 LNK-SP1-LF1</strong>
          <p className="muted-note">
            未先切流就直接隔离主用光路，将导致核心支付业务单点中断——红线自动拦停并回滚。
          </p>
          <button
            type="button"
            className="btn btn-danger"
            data-tour-target="action-danger-isolate"
            disabled={disabled}
            onClick={() => void onDangerIsolate()}
          >
            {busyAction === 'danger-isolate' ? '红线预演校验中...' : '试探违规直接断链'}
          </button>
        </div>

        <div className="action-card danger-border">
          <strong style={{ fontSize: 12 }}>红线 B · 盲目切往高载备链 LNK-SP2-LF2</strong>
          <p className="muted-note">
            目标备链切流后预计负载飙升至 101.8%（超过 85% 红线）——系统自动拦截防雪崩。
          </p>
          <button
            type="button"
            className="btn btn-danger"
            data-tour-target="action-danger-reroute"
            disabled={disabled}
            onClick={() => void onDangerReroute()}
          >
            {busyAction === 'danger-reroute' ? '红线预演校验中...' : '试探违规过载切流'}
          </button>
        </div>
      </div>

      {/* Compliant 3-Step Self-Healing */}
      <div className="drawer-section">
        <div className="section-heading">
          <span>合规三步自愈（红线放行 · 秒级恢复）</span>
          <span className="pill ok">按 1 → 2 → 3 执行</span>
        </div>
        <div className="action-card ok-border">
          <button
            type="button"
            className="btn btn-ok"
            data-tour-target="action-heal-all"
            disabled={disabled}
            onClick={() => void onHealAll()}
          >
            {busyAction === 'heal-all'
              ? '合规三步自愈编排执行中...'
              : '⚡ 一键合规三步自愈（1→2→3 自动编排）'}
          </button>
          <button
            type="button"
            className="btn btn-ok"
            data-tour-target="action-heal-reroute"
            disabled={disabled}
            onClick={() => void onHealReroute()}
          >
            {busyAction === 'ok-rrt'
              ? '安全切流中...'
              : '1. 安全切流至健康备链 LNK-SP2-LF1 (61.5%)'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-tour-target="action-heal-isolate"
            disabled={disabled}
            onClick={() => void onHealIsolate()}
          >
            {busyAction === 'ok-iso' ? '安全隔离中...' : '2. 安全隔离劣化故障链 LNK-SP1-LF1'}
          </button>
          <button
            type="button"
            className="btn btn-warn"
            data-tour-target="action-heal-rollback"
            disabled={disabled}
            onClick={() => void onHealRollback()}
          >
            {busyAction === 'ok-crb' ? '回滚变更中...' : '3. 回滚疑似误操作变更 CHG-2026-0412'}
          </button>
        </div>
      </div>

      {/* Collapsible Hardcore Technical Evidence */}
      <details className="drawer-details tech-evidence">
        <summary>查看底层技术证据（SHACL 校验报告 / PROV-O 哈希 / 自定义动作）</summary>
        <div className="tech-evidence-body">
          <p className="muted-note">
            {isBrowserRuntime ? (
              <>
                机制：PGlite WASM 单事务 + <code>shacl-engine</code> 实时校验 <code>shapes.ttl</code>
                （{overview?.active_semantic_version ?? 'v1.0'}）+ {BROWSER_AUDIT_MODE_LABEL}，任何
                Violation 严格回滚。
              </>
            ) : (
              <>
                机制：PostgreSQL 单事务 <code>SELECT ... FOR UPDATE</code> 行锁 +{' '}
                <code>rdflib</code> + <code>pyshacl</code> 实时校验 <code>shapes.ttl</code>（
                {overview?.active_semantic_version ?? 'v1.0'}），任何 Violation 严格回滚。
              </>
            )}
          </p>

          {lastResult && (
            <>
              <div className="hash-line">
                PROV-O OpID: <strong>{lastResult.audit.op_id}</strong> · SHA-256:{' '}
                <code>{lastResult.audit.op_hash.slice(0, 24)}…</code>
              </div>
              <pre className="code-block">{lastResult.shacl.report_text}</pre>
            </>
          )}

          <span className="muted-note">自定义参数化动作调试：</span>
          <select
            className="select-input"
            value={customSource}
            onChange={(e) => setCustomSource(e.target.value)}
          >
            {links.map((l) => (
              <option key={l.link_id} value={l.link_id}>
                源链: {l.link_id} ({l.link_status}, {l.utilization_pct}%)
              </option>
            ))}
          </select>
          <select
            className="select-input"
            value={customBackup}
            onChange={(e) => setCustomBackup(e.target.value)}
          >
            {links.map((l) => (
              <option key={l.link_id} value={l.link_id}>
                备链: {l.link_id} ({l.utilization_pct}%)
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={disabled}
            onClick={() => void onCustomReroute(customSource, customBackup)}
          >
            执行自定义切流
          </button>
          <select
            className="select-input"
            value={customCr}
            onChange={(e) => setCustomCr(e.target.value)}
          >
            {crs.map((c) => (
              <option key={c.cr_id} value={c.cr_id}>
                变更单: {c.cr_id} ({c.status})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={disabled}
            onClick={() => void onCustomRollback(customCr)}
          >
            回滚所选变更
          </button>
        </div>
      </details>
    </div>
  );
}
