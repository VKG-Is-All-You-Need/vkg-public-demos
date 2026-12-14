import React, { useState } from 'react';
import type { EvolutionStatus } from '../types';

interface Props {
  evolution: EvolutionStatus | null;
  busy: boolean;
  isStaticMode: boolean;
  statusMsg: string | null;
  switchingText: string | null;
  lastSwitchSeconds: number | null;
  onProvision: () => void;
  onDiscover: () => void;
  onValidateApprove: () => void;
  onApplyV11: () => void;
  onRollbackV10: () => void;
  onJumpToV11Query: () => void;
}

function formatSwitchDuration(seconds: number): string {
  if (seconds < 1) {
    return `${Math.max(1, Math.round(seconds * 1000))} ms`;
  }
  return `${seconds.toFixed(1)} 秒`;
}

export const EvolutionPanel: React.FC<Props> = ({
  evolution,
  busy,
  isStaticMode,
  statusMsg,
  switchingText,
  lastSwitchSeconds,
  onProvision,
  onDiscover,
  onValidateApprove,
  onApplyV11,
  onRollbackV10,
  onJumpToV11Query,
}) => {
  const [diffTab, setDiffTab] = useState<'ontology.ttl' | 'mapping.ttl' | 'shapes.ttl'>('mapping.ttl');

  const activeVer = evolution?.semantic_state.active_version ?? 'v1.0';
  const tableReady = evolution?.stormwater_table_exists ?? false;
  const v11Ready = evolution?.v11_files_ready ?? false;
  const approved = evolution?.semantic_state.approved_version === 'v1.1';
  const proposal = evolution?.latest_proposal ?? null;
  const currentDiff = proposal?.diff_summary.diffs?.[diffTab] ?? '';

  return (
    <div className="panel-grid-evolution">
      <div className="card">
        <div className="card-head">
          <div>
            <h3>{isStaticMode ? '动态扩展 · 暴雨内涝毫秒级热接入' : '动态扩展 · 暴雨内涝 10 秒热接入'}</h3>
            <p className="muted-sm">零改业务代码，按 4 步将新部门监测数据热切并入应急指挥一张图</p>
          </div>
          <span className={`tag ${activeVer === 'v1.1' ? 'tag-storm' : 'tag-accent'}`}>
            当前版本 {activeVer}
          </span>
        </div>

        {/* Honest hot-swap wait banner & measured elapsed seconds */}
        {switchingText && (
          <div className="alert-box alert-switching" role="status">
            <strong>⏳ {switchingText}</strong>
            <span className="muted-sm">原有 PostGIS 业务库零中断持续服务，切换完成后将展示实测耗时。</span>
          </div>
        )}

        {!switchingText && statusMsg && (
          <div className="alert-box alert-ok">
            <strong>{statusMsg}</strong>
            {lastSwitchSeconds !== null && (
              <div className="meta-strip">
                <span>本次热切/回退实测耗时：{formatSwitchDuration(lastSwitchSeconds)}</span>
              </div>
            )}
          </div>
        )}

        <div className="evol-steps">
          <div className={`evol-step ${tableReady ? 'is-done' : ''}`}>
            <div className="evol-step-head">
              <span className="step-num">1</span>
              <div>
                <strong>接入暴雨内涝排水井数据源</strong>
                <p className="muted-sm">在市政库写入 6 座暴雨排水井空间监测点与实时液位（含 2 座超 120cm 告警井）。</p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              data-tour-target="action-evo-provision"
              disabled={busy}
              onClick={onProvision}
            >
              {tableReady ? '✓ 已接入排水井 (重新同步)' : '1. 接入 6 座暴雨排水井数据'}
            </button>
          </div>

          <div className={`evol-step ${v11Ready ? 'is-done' : ''}`}>
            <div className="evol-step-head">
              <span className="step-num">2</span>
              <div>
                <strong>AI 自动识别空间字段并生成扩展方案</strong>
                <p className="muted-sm">自动读取新表结构与地理坐标系，生成可审阅的 v1.1 扩展包，零手写接口代码。</p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              data-tour-target="action-evo-discover"
              disabled={busy || !tableReady}
              onClick={onDiscover}
            >
              {v11Ready ? '✓ 已生成 v1.1 方案 (重新识别)' : '2. 自动识别并生成 v1.1 扩展方案'}
            </button>
          </div>

          <div className={`evol-step ${approved ? 'is-done' : ''}`}>
            <div className="evol-step-head">
              <span className="step-num">3</span>
              <div>
                <strong>上线前安全校验与审批</strong>
                <p className="muted-sm">自动验证语义一致性及 120cm 内涝联防红线规则，通过后批准绑定 v1.1。</p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-warn"
              data-tour-target="action-evo-validate"
              disabled={busy || !v11Ready}
              onClick={onValidateApprove}
            >
              {approved ? '✓ 已通过安全校验并批准 v1.1' : '3. 执行上线前校验并批准 v1.1'}
            </button>
          </div>

          <div className={`evol-step ${activeVer === 'v1.1' ? 'is-done' : ''}`}>
            <div className="evol-step-head">
              <span className="step-num">4</span>
              <div>
                <strong>零停机热切上线 / 无损切回</strong>
                <p className="muted-sm">
                  {isStaticMode
                    ? '原业务库持续对外服务，浏览器 PGlite 事务内毫秒级原子切换语义版本并立刻在 3D 舞台长出新数据源柱体。'
                    : '原业务库持续对外服务，查询层约 8–10 秒完成版本切换并立刻在 3D 舞台长出新数据源柱体。'}
                </p>
              </div>
            </div>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn-sm btn-ok"
                data-tour-target="action-apply-v11"
                disabled={busy || !approved}
                onClick={onApplyV11}
              >
                ▶ 热切生效 v1.1
              </button>
              <button
                type="button"
                className="btn btn-sm"
                data-tour-target="action-rollback-v10"
                disabled={busy || activeVer === 'v1.0'}
                onClick={onRollbackV10}
              >
                ↶ 无损切回 v1.0
              </button>
              {activeVer === 'v1.1' && (
                <button
                  type="button"
                  className="btn btn-sm btn-storm"
                  data-tour-target="action-jump-v11-query"
                  onClick={onJumpToV11Query}
                >
                  ★ 立即查看内涝联防洞察
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Dual-layer technical evidence: information_schema, Ontop validate, SHACL self-test, Unified Diff */}
        <details className="tech-evidence">
          <summary>
            查看底层技术证据（
            {isStaticMode
              ? 'information_schema 实查列 / 预编译包校验 + W3C SHACL 自测 / Unified Diff'
              : 'information_schema 实查列 / Ontop validate + pySHACL / Unified Diff'}
            ）
          </summary>
          <div className="tech-evidence-body">
            {proposal ? (
              <>
                <p className="muted-sm">
                  提案 <code>{proposal.proposal_id}</code> · 状态 {proposal.status} · 源表{' '}
                  <code>{proposal.source_schema}.{proposal.source_table}</code>
                </p>
                <div className="discovered-cols">
                  <small className="mono-faint">
                    information_schema 实查列（{proposal.discovered_columns.length} 列）
                  </small>
                  <div className="col-pills">
                    {proposal.discovered_columns.map((c) => (
                      <span key={c.column_name} className="col-pill">
                        <b>{c.column_name}</b>
                        <em>
                          {c.postgis_geom_type
                            ? `${c.postgis_geom_type}(SRID:${c.postgis_srid})`
                            : c.udt_name}
                        </em>
                      </span>
                    ))}
                  </div>
                </div>

                {proposal.validation_report?.ontop_validate && (
                  <div className="val-summary">
                    <div>
                      <strong>
                        {isStaticMode
                          ? '预编译 Ontop 校验 & PGlite 空间探针：'
                          : 'Ontop 原生 validate：'}
                      </strong>
                      <span
                        className={
                          proposal.validation_report.ontop_validate.passed
                            ? 'text-ok'
                            : 'text-danger'
                        }
                      >
                        {proposal.validation_report.ontop_validate.passed ? '通过 (rc=0)' : '失败'} ·{' '}
                        {proposal.validation_report.ontop_validate.latency_ms} ms
                      </span>
                    </div>
                    {proposal.validation_report.pyshacl_samples && (
                      <div>
                        <strong>
                          {isStaticMode
                            ? 'W3C SHACL (shacl-engine) 正反例自测：'
                            : 'pyshacl 规则样例：'}
                        </strong>
                        <span
                          className={
                            proposal.validation_report.pyshacl_samples.passed
                              ? 'text-ok'
                              : 'text-danger'
                          }
                        >
                          正常液位放行={String(proposal.validation_report.pyshacl_samples.normal_sample_conforms)} ·
                          超限(142cm)拦截={String(proposal.validation_report.pyshacl_samples.flood_sample_rejected)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="diff-tabs">
                  {(['ontology.ttl', 'mapping.ttl', 'shapes.ttl'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={diffTab === tab ? 'is-active' : ''}
                      onClick={() => setDiffTab(tab)}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                <pre className="code-block diff-block">
                  {currentDiff.split('\n').map((line, i) => {
                    const cls =
                      line.startsWith('+') && !line.startsWith('+++')
                        ? 'diff-add'
                        : line.startsWith('-') && !line.startsWith('---')
                          ? 'diff-del'
                          : line.startsWith('@@')
                            ? 'diff-hunk'
                            : '';
                    return (
                      <span key={i} className={cls}>
                        {line}
                        {'\n'}
                      </span>
                    );
                  })}
                </pre>
              </>
            ) : (
              <p className="muted-sm">完成步骤 2 后此处将展示真实 PostGIS 列结构与 v1.0 → v1.1 Unified Diff。</p>
            )}
          </div>
        </details>
      </div>
    </div>
  );
};
