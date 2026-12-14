import { useState } from 'react';
import { IS_STATIC_BROWSER_MODE } from '../api';
import type { DiscoveryResult, EvolutionStatus, ValidationResult } from '../types';

interface Props {
  status: EvolutionStatus;
  discovery: DiscoveryResult | null;
  validation: ValidationResult | null;
  busy: boolean;
  switching: boolean;
  lastSwitchSeconds: number | null;
  message: string | null;
  onInjectSource: () => void;
  onDiscover: () => void;
  onValidate: () => void;
  onApply: () => void;
  onRollback: () => void;
  onQueryCarbon: () => void;
}

export function EvolutionPanel({
  status,
  discovery,
  validation,
  busy,
  switching,
  lastSwitchSeconds,
  message,
  onInjectSource,
  onDiscover,
  onValidate,
  onApply,
  onRollback,
  onQueryCarbon,
}: Props) {
  const [diffFile, setDiffFile] = useState<'ontology.ttl' | 'mapping.ttl' | 'shapes.ttl'>(
    'ontology.ttl',
  );

  const diffText = discovery?.diffs?.[diffFile] ?? '';

  return (
    <div className="evolution-panel">
      <div className="evo-stepper">
        <div className={`evo-step ${status.source_injected ? 'is-done' : ''}`}>
          <div className="evo-step-num">01</div>
          <div className="evo-step-body">
            <h4>接入产线能耗与碳排新表</h4>
            <p>为 6 台核心装备接入实时功耗 kW、班次峰值与单位碳排因子数据表，原有 MES/ERP 零改动。</p>
            <button
              type="button"
              className="btn-primary btn-sm"
              data-tour-target="action-evo-inject"
              disabled={busy}
              onClick={onInjectSource}
            >
              {status.source_injected ? '重新写入电表数据' : '接入碳排电表新表'}
            </button>
          </div>
        </div>

        <div className={`evo-step ${status.v11_generated ? 'is-done' : ''}`}>
          <div className="evo-step-num">02</div>
          <div className="evo-step-body">
            <h4>AI 自动识别新表字段与扩展方案</h4>
            <p>自动扫描新表结构，零代码生成可审阅的 v1.1 产线碳足迹业务概念与双碳红线规则。</p>
            <button
              type="button"
              className="btn-primary btn-sm"
              data-tour-target="action-evo-discover"
              disabled={busy || !status.source_injected}
              onClick={onDiscover}
            >
              自动识别并生成 v1.1 方案
            </button>
          </div>
        </div>

        <div
          className={`evo-step ${validation?.ok || status.v11_status === 'VALIDATED' || status.active_version === 'v1.1' ? 'is-done' : ''}`}
        >
          <div className="evo-step-num">03</div>
          <div className="evo-step-body">
            <h4>上线前双道安全体检</h4>
            <p>离线核验映射合法性，并实测 120kW 峰值功耗与 0.85 单位碳排双红线拦截有效。</p>
            <button
              type="button"
              className="btn-primary btn-sm"
              data-tour-target="action-evo-validate"
              disabled={busy || !status.v11_generated}
              onClick={onValidate}
            >
              执行上线前安全体检
            </button>
          </div>
        </div>

        <div className={`evo-step ${status.active_version === 'v1.1' ? 'is-done' : ''}`}>
          <div className="evo-step-num">04</div>
          <div className="evo-step-body">
            <h4>一键热切上线 v1.1 / 无损切回 v1.0</h4>
            <p>仅切换语义查询层挂载版本，原生产业务库全程持续服务；3D 舞台同步点亮绿色碳排监测。</p>
            <div className="evo-switch-btns">
              <button
                type="button"
                className="btn-ok btn-sm"
                data-tour-target="action-evo-apply-v11"
                disabled={busy || !status.v11_generated || status.active_version === 'v1.1'}
                onClick={onApply}
              >
                {status.active_version === 'v1.1' ? 'v1.1 已生效' : '一键热切上线 v1.1'}
              </button>
              <button
                type="button"
                className="btn-warn btn-sm"
                data-tour-target="action-evo-rollback-v10"
                disabled={busy || status.active_version === 'v1.0'}
                onClick={onRollback}
              >
                无损切回 v1.0
              </button>
              {status.active_version === 'v1.1' && (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  data-tour-target="action-evo-query-carbon"
                  onClick={onQueryCarbon}
                >
                  查看全厂碳排洞察 →
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Honest Live Switching Status + Measured Elapsed Time */}
      {switching && (
        <div className="inline-alert evo-switching-alert">
          原业务库继续服务，查询层正在切换…
        </div>
      )}

      {!switching && message && (
        <div className="inline-alert">
          {message}
          {lastSwitchSeconds !== null && (
            <span className="evo-elapsed-tag">
              实测耗时{' '}
              {lastSwitchSeconds < 0.1
                ? `${Math.max(1, Math.round(lastSwitchSeconds * 1000))}ms`
                : `${lastSwitchSeconds.toFixed(1)} 秒`}
            </span>
          )}
        </div>
      )}

      {/* Collapsible Technical Evidence: Unified Diffs, Schema Columns, Dual-Gate Validation, SHA Registry */}
      <details className="tech-evidence">
        <summary>查看底层技术证据（本体/映射/SHACL Diff 与双门禁校验日志）</summary>
        <div className="tech-evidence-body evo-details-grid">
          <div className="code-box">
            <div className="code-box-head">
              <span>Unified Diff（v1.0 → v1.1）</span>
              <div className="diff-tabs">
                {(['ontology.ttl', 'mapping.ttl', 'shapes.ttl'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`btn-xs ${diffFile === f ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => setDiffFile(f)}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
            <pre className="diff-viewer">
              {diffText
                ? diffText.split('\n').map((line, i) => {
                    const cls =
                      line.startsWith('+') && !line.startsWith('+++')
                        ? 'diff-add'
                        : line.startsWith('-') && !line.startsWith('---')
                          ? 'diff-del'
                          : line.startsWith('@@')
                            ? 'diff-hunk'
                            : '';
                    return (
                      <div key={i} className={cls}>
                        {line}
                      </div>
                    );
                  })
                : '# 请先点击步骤 01 → 02，从 PostgreSQL information_schema 自动发现新表并生成 Diff'}
            </pre>
          </div>

          {discovery && (
            <div className="mini-table-card">
              <h4>information_schema 实查结果（{discovery.discovered_table}）</h4>
              <table className="data-table compact">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>列名</th>
                    <th>类型</th>
                  </tr>
                </thead>
                <tbody>
                  {discovery.discovered_columns.map((c) => (
                    <tr key={c.column_name}>
                      <td>{c.ordinal_position}</td>
                      <td><code>{c.column_name}</code></td>
                      <td><code>{c.data_type}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {validation && (
            <div className={`mini-table-card ${validation.ok ? 'border-ok' : 'border-danger'}`}>
              <h4>双门禁校验报告（v1.1）</h4>
              <ul className="val-check-list">
                <li>
                  <span>
                    {IS_STATIC_BROWSER_MODE ? (
                      <>
                        Ontop v5.5.0 预编译 <code>validate</code> + PGlite 实查：
                      </>
                    ) : (
                      <>
                        Ontop 原生 <code>ontop validate</code>：
                      </>
                    )}
                  </span>
                  <strong className={validation.ontop_validate.passed ? 'txt-ok' : 'txt-danger'}>
                    {validation.ontop_validate.passed ? 'PASSED (rc=0)' : 'FAILED'}
                  </strong>
                </li>
                <li>
                  <span>
                    {IS_STATIC_BROWSER_MODE ? 'W3C SHACL (shacl-engine) 合规样例：' : 'pySHACL 合规样例：'}
                  </span>
                  <strong
                    className={
                      validation.pyshacl_validate.compliant_sample_conforms
                        ? 'txt-ok'
                        : 'txt-danger'
                    }
                  >
                    {validation.pyshacl_validate.compliant_sample_conforms ? 'CONFORMS' : 'FAILED'}
                  </strong>
                </li>
                <li>
                  <span>
                    {IS_STATIC_BROWSER_MODE
                      ? 'W3C SHACL 超限拦截（142.5kW / 1.12 kgCO2e）：'
                      : 'pySHACL 超限拦截（142.5kW / 1.12 kgCO2e）：'}
                  </span>
                  <strong
                    className={
                      validation.pyshacl_validate.overcap_sample_blocked ? 'txt-ok' : 'txt-danger'
                    }
                  >
                    {validation.pyshacl_validate.overcap_sample_blocked
                      ? `BLOCKED (${validation.pyshacl_validate.overcap_violations.length} 违例)`
                      : 'FAILED'}
                  </strong>
                </li>
              </ul>
            </div>
          )}

          <div className="mini-table-card">
            <h4>语义版本注册表 (`audit.semantic_versions`)</h4>
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>版本</th>
                  <th>状态</th>
                  <th>Ontology / Mapping / Shapes SHA</th>
                </tr>
              </thead>
              <tbody>
                {status.versions.map((v) => (
                  <tr key={v.version_id}>
                    <td><code>{v.version_id}</code></td>
                    <td>
                      <span className={`ver-status-pill st-${v.status.toLowerCase()}`}>
                        {v.status}
                      </span>
                    </td>
                    <td>
                      <code>
                        {v.ontology_hash.slice(0, 7)} / {v.mapping_hash.slice(0, 7)} /{' '}
                        {v.shapes_hash.slice(0, 7)}
                      </code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </div>
  );
}
