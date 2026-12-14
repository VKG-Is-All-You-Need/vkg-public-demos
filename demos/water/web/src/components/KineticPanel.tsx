import React, { useState } from 'react';
import type { ActionResponse, Snapshot } from '../types';

interface Props {
  snapshot: Snapshot | null;
  lastAction: ActionResponse | null;
  busy: boolean;
  isStaticMode: boolean;
  onInjectBurst: () => void;
  onResetBaseline: () => void;
  onRunRecklessClose: () => void;
  onRunSafeBundle: () => void;
  onRunCustomValves: (valveIds: string[], status: 'CLOSED' | 'OPEN') => void;
  onRunCustomPump: (speed: number) => void;
  onRunCustomCrew: (crewId: string) => void;
}

export const KineticPanel: React.FC<Props> = ({
  snapshot,
  lastAction,
  busy,
  isStaticMode,
  onInjectBurst,
  onResetBaseline,
  onRunRecklessClose,
  onRunSafeBundle,
  onRunCustomValves,
  onRunCustomPump,
  onRunCustomCrew,
}) => {
  const [selectedValves, setSelectedValves] = useState<string[]>(['V-ISO-21A', 'V-ISO-21B']);
  const [pumpSpeed, setPumpSpeed] = useState<number>(1.15);
  const [crewId, setCrewId] = useState<string>('CREW-01');

  const toggleValve = (vid: string) => {
    setSelectedValves((prev) =>
      prev.includes(vid) ? prev.filter((x) => x !== vid) : [...prev, vid],
    );
  };

  return (
    <div className="panel-grid-kinetic">
      <div className="card">
        <div className="card-head">
          <div>
            <h3>AI 应急处置与医院保压红线</h3>
            <p className="muted-sm">先水力预演、再红线校验：违规自动拦停回滚，合规精准执行</p>
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-sm btn-danger"
              data-tour-target="action-inject-burst"
              disabled={busy}
              onClick={onInjectBurst}
            >
              ⚡ 注入爆管
            </button>
            <button
              type="button"
              className="btn btn-sm"
              data-tour-target="action-reset-baseline"
              disabled={busy}
              onClick={onResetBaseline}
            >
              ⟳ 基准工况
            </button>
          </div>
        </div>

        {/* Executive Comparison: Unsafe vs Safe */}
        <div className="scenario-compare">
          <div className="scenario-box scenario-danger">
            <div className="scenario-title">
              <span className="tag tag-danger">反例 · 安全红线硬拦截</span>
              <h4>粗暴关闭上游主干总阀 (V-TRUNK-111/112)</h4>
            </div>
            <p className="muted-sm">
              水力预演显示市中心三甲医院水压将骤降至 0.66 mH₂O（低于 15m 生命线红线），系统立即拦截并回滚，业务库零改动。
            </p>
            <button
              type="button"
              className="btn btn-danger"
              data-tour-target="action-reckless-close"
              disabled={busy}
              onClick={onRunRecklessClose}
            >
              ✕ 试执行粗暴关阀（验证红线拦截）
            </button>
          </div>

          <div className="scenario-box scenario-ok">
            <div className="scenario-title">
              <span className="tag tag-ok">正例 · 合规放行执行</span>
              <h4>精准隔离漏段 + 环网增压 + 派最近车队</h4>
            </div>
            <p className="muted-sm">
              只关爆管两侧隔离阀（V-ISO-21A/B）+ 主泵 1.15x 增压 + 派最近车队 CREW-01；漏损归零，所有医院与消防栓保压 &gt; 78 mH₂O。
            </p>
            <button
              type="button"
              className="btn btn-ok"
              data-tour-target="action-safe-bundle"
              disabled={busy}
              onClick={onRunSafeBundle}
            >
              ✓ 执行安全闭环方案（止损 + 保压 + 留痕）
            </button>
          </div>
        </div>

        {/* Fine-grained manual controls tucked cleanly inside collapsible details */}
        <details className="tech-evidence">
          <summary>高级手动调度（单阀开关 / 水泵倍率 / 指定派车）</summary>
          <div className="manual-controls">
            <div className="manual-block">
              <label className="field-label">自定义阀门组合</label>
              <div className="valve-chips">
                {(snapshot?.valves ?? []).map((v) => {
                  const picked = selectedValves.includes(v.valve_id);
                  return (
                    <button
                      key={v.valve_id}
                      type="button"
                      className={`chip ${picked ? 'is-picked' : ''} ${v.status === 'CLOSED' ? 'is-closed' : ''}`}
                      onClick={() => toggleValve(v.valve_id)}
                      title={`${v.name} (${v.valve_role})`}
                    >
                      {v.valve_id}
                      <small>{v.status === 'CLOSED' ? '已关' : v.valve_role === 'trunk_main' ? '总阀' : '隔离'}</small>
                    </button>
                  );
                })}
              </div>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-sm btn-warn"
                  disabled={busy || selectedValves.length === 0}
                  onClick={() => onRunCustomValves(selectedValves, 'CLOSED')}
                >
                  关闭所选 ({selectedValves.length})
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy || selectedValves.length === 0}
                  onClick={() => onRunCustomValves(selectedValves, 'OPEN')}
                >
                  开启所选
                </button>
              </div>
            </div>

            <div className="manual-block">
              <label className="field-label">
                主泵增压倍率（安全上限 1.35x）：<strong>{pumpSpeed.toFixed(2)}x</strong>
              </label>
              <input
                type="range"
                min={0.8}
                max={1.6}
                step={0.05}
                value={pumpSpeed}
                onChange={(e) => setPumpSpeed(Number(e.target.value))}
              />
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => onRunCustomPump(pumpSpeed)}
              >
                应用泵速 {pumpSpeed.toFixed(2)}x {pumpSpeed > 1.35 ? '(超限将触发红线拦截)' : ''}
              </button>
            </div>

            <div className="manual-block">
              <label className="field-label">单独派发抢修车队</label>
              <div className="btn-row">
                <select value={crewId} onChange={(e) => setCrewId(e.target.value)}>
                  {(snapshot?.crews ?? []).map((c) => (
                    <option key={c.crew_id} value={c.crew_id}>
                      {c.crew_id} · {c.name} [{c.status}]
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={busy}
                  onClick={() => onRunCustomCrew(crewId)}
                >
                  派发车队
                </button>
              </div>
            </div>
          </div>
        </details>
      </div>

      {/* Live Guardrail Verdict & Hospital Pressure Bars */}
      <div className="card">
        <div className="card-head">
          <div>
            <h3>红线校验与医院保压预演</h3>
            <p className="muted-sm">
              {lastAction
                ? `本次动作：${lastAction.action_type} · 漏损 ${lastAction.simulated_leak_flow_lps.toFixed(1)} L/s`
                : '执行上方任意方案后，此处展示医院与消防栓保压结果'}
            </p>
          </div>
          {lastAction && (
            <span className={`tag ${lastAction.accepted ? 'tag-ok' : 'tag-danger'}`}>
              {lastAction.accepted ? '合规放行 · 已生效' : '红线拦截 · 已回滚'}
            </span>
          )}
        </div>

        {!lastAction ? (
          <div className="empty-state">
            建议先点「✕ 试执行粗暴关阀」看医院跌破 15m 红线被拦截，再点「✓ 执行安全闭环方案」验证精准止损。
          </div>
        ) : (
          <div className="shacl-report-body">
            <div className={`alert-box ${lastAction.accepted ? 'alert-ok' : 'alert-danger'}`}>
              <strong>{lastAction.message}</strong>
              <div className="meta-strip">
                <span>仿真漏损：{lastAction.simulated_leak_flow_lps.toFixed(1)} L/s</span>
                <span>全网最低水压：{lastAction.simulated_min_junction_pressure_m.toFixed(1)} mH₂O</span>
                {lastAction.op_id && <span>留痕编号：<code>{lastAction.op_id}</code></span>}
              </div>
            </div>

            <div className="critical-bars">
              <h4>关键保压设施水压（不断水红线 ≥ 15.0 mH₂O）</h4>
              {lastAction.critical_facilities.map((cf) => {
                const pct = Math.min(100, Math.max(2, (cf.simulated_pressure_m / 95) * 100));
                return (
                  <div key={cf.facility_id} className="pressure-row">
                    <div className="pressure-label">
                      <span>{cf.name}</span>
                      <strong className={cf.compliant ? 'text-ok' : 'text-danger'}>
                        {cf.simulated_pressure_m.toFixed(2)} mH₂O {cf.compliant ? '✓' : '✕ 失压'}
                      </strong>
                    </div>
                    <div className="pressure-track">
                      <div
                        className={`pressure-fill ${cf.compliant ? 'fill-ok' : 'fill-danger'}`}
                        style={{ width: `${pct}%` }}
                      />
                      <div
                        className="pressure-threshold"
                        style={{ left: `${(15 / 95) * 100}%` }}
                        title="15.0 mH2O 生命线红线"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Dual-layer technical evidence: SHACL raw violations & shapes */}
            <details className="tech-evidence">
              <summary>
                查看底层技术证据（
                {isStaticMode
                  ? `EPANET 2.2 WASM 实时水力仿真 + W3C SHACL 报告 · ${lastAction.shacl_report.violations.length} 条 sh:Violation`
                  : `PySHACL 校验原始报告 · ${lastAction.shacl_report.violations.length} 条 sh:Violation`}
                ）
              </summary>
              <div className="tech-evidence-body">
                <p className="muted-sm">
                  临时校验图 {lastAction.shacl_report.graph_triples} 三元组 · 规则集{' '}
                  <code>{lastAction.shacl_report.shapes_file}</code>
                  {isStaticMode
                    ? '（EPANET 2.2 WASM 实时水力仿真 + 本地 shacl-engine W3C SHACL，PGlite 事务内原子判定，违例即 tx.rollback()）'
                    : '（本地 rdflib + pyshacl，事务内原子判定）'}
                </p>
                {lastAction.shacl_report.violations.length === 0 ? (
                  <p className="muted-sm text-ok">sh:conforms = true（零违例，事务安全提交）。</p>
                ) : (
                  <div className="violations-list">
                    {lastAction.shacl_report.violations.map((v, idx) => (
                      <div key={idx} className="violation-item">
                        <div className="violation-top">
                          <strong>{v.entity_name} ({v.entity_id})</strong>
                          <span className="tag tag-danger">
                            {v.result_path} = {String(v.value)}
                          </span>
                        </div>
                        <p>{v.message}</p>
                        <small className="mono-faint">
                          Shape: water:{v.source_shape} · Focus: {v.focus_node}
                        </small>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>
          </div>
        )}
      </div>
    </div>
  );
};
