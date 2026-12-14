import { useState } from 'react';
import { ChevronRight, Code2, Database, Play, Sparkles } from 'lucide-react';
import type { RuntimeMode } from '../api';
import type { PresetQuery, VkgQueryResult } from '../types';

const EXEC_PRESET_COPY: Record<string, { title: string; subtitle: string }> = {
  critical_line_impact: {
    title: '受威胁重点单位与跳闸影响面',
    subtitle: '跨资产台账与实时遥测秒级定位停电风险',
  },
  tie_transfer_erp_check: {
    title: '可支援联络开关与抢修班组盘点',
    subtitle: '跨拓扑、遥测与班组备件三库联合核查',
  },
  voltage_risk_ranking: {
    title: '低电压风险区与可安全削峰负荷',
    subtitle: '优先保一级负荷，定位可调节容量',
  },
  workorder_and_grid_status: {
    title: '抢修工单进度与目标线路负载',
    subtitle: '实时对齐运维工单与线路潮流状态',
  },
  v2g_charging_hubs_v11: {
    title: '[v1.1] V2G 充电站反向保电能力',
    subtitle: '新业务热接入后跨 V2G/资产/遥测联合盘点',
  },
};

interface Props {
  presets: PresetQuery[];
  activeVersion: string;
  runtimeMode?: RuntimeMode;
  sparql: string;
  onSparqlChange: (val: string) => void;
  result: VkgQueryResult | null;
  loading: boolean;
  error: string | null;
  onExecute: (queryText?: string) => void;
}

export function VkgQueryPanel({
  presets,
  activeVersion,
  runtimeMode = 'browser',
  sparql,
  onSparqlChange,
  result,
  loading,
  error,
  onExecute,
}: Props) {
  const [showIqPlan, setShowIqPlan] = useState(false);
  const isBrowserMode = runtimeMode === 'browser';

  return (
    <div className="drawer-pane">
      <div className="drawer-pane-intro">
        <p>
          数据留在原有业务库不搬家：直接点选业务问题，系统实时穿透多套业务库返回最新全景结果。
        </p>
      </div>

      {/* 业务问题卡片 */}
      <div className="preset-list">
        {presets.map((p, idx) => {
          const copy = EXEC_PRESET_COPY[p.id] ?? { title: p.title, subtitle: p.subtitle };
          const needsV11 = p.min_version === 'v1.1' && activeVersion !== 'v1.1';
          const isSelected = sparql.trim() === p.sparql.trim();
          return (
            <button
              key={p.id}
              type="button"
              data-tour-target={`vkg-preset-${p.id}`}
              className={`preset-card ${isSelected ? 'is-selected' : ''} ${
                needsV11 ? 'is-locked-hint' : ''
              }`}
              onClick={() => {
                onSparqlChange(p.sparql);
                onExecute(p.sparql);
              }}
            >
              <div className="preset-top">
                <span className="preset-num">Q{idx + 1}</span>
                <span className="preset-title">{copy.title}</span>
                <span className={`preset-ver ${p.min_version === 'v1.1' ? 'ver-v11' : ''}`}>
                  {p.min_version}
                </span>
              </div>
              <div className="preset-desc">{copy.subtitle}</div>
            </button>
          );
        })}
      </div>

      {error && <div className="alert-banner alert-danger">{error}</div>}

      {/* 业务决策视角：业务查询结果摘要与明细表 */}
      {result && (
        <div className="table-card">
          <div className="table-card-head">
            <span>
              实时命中 <strong>{result.row_count}</strong> 条 · 跨{' '}
              <strong>{result.schemas_touched.length}</strong> 套业务库
            </span>
            <span className="pill-accent">{result.duration_ms.toFixed(0)} ms</span>
          </div>
          {result.row_count === 0 &&
            activeVersion === 'v1.0' &&
            sparql.includes('V2GChargingHub') && (
              <div className="empty-hint txt-amber">
                当前为 v1.0 本体，请前往「动态扩展」完成 v1.1 热上线后再查 V2G 站点。
              </div>
            )}
          <div className="table-scroll compact">
            <table className="data-table">
              <thead>
                <tr>
                  {result.columns.map((col) => (
                    <th key={col}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.length === 0 ? (
                  <tr>
                    <td colSpan={Math.max(1, result.columns.length)} className="empty-cell">
                      无匹配记录
                    </td>
                  </tr>
                ) : (
                  result.rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {result.columns.map((col) => {
                        const val = row[col];
                        const str = val === null || val === undefined ? '—' : String(val);
                        const isDanger =
                          str === 'FAULT_TRIP' ||
                          str === 'OVERLOAD' ||
                          str === 'DEENERGIZED' ||
                          str === 'false';
                        const isWarn = str === 'WARNING' || str === 'LOW_WARNING';
                        return (
                          <td
                            key={col}
                            className={isDanger ? 'txt-red' : isWarn ? 'txt-amber' : ''}
                          >
                            {str}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 默认收起的技术证据折叠块（技术总监追问时一键展开） */}
      <details className="tech-evidence">
        <summary>
          <ChevronRight size={13} className="tech-chevron" />
          <span>
            {isBrowserMode
              ? '查看底层技术证据（预编译改写 + 本地多 Schema 实时查询 · PGlite WASM）'
              : '查看底层技术证据（SPARQL → SQL 实时改写）'}
          </span>
        </summary>
        <div className="tech-evidence-body">
          <div className="code-box">
            <div className="code-box-head">
              <span>
                <Sparkles size={12} />{' '}
                {isBrowserMode
                  ? 'SPARQL 预置查询（静态模式只读）'
                  : 'SPARQL 只读查询（支持编辑）'}
              </span>
              <button
                type="button"
                className="btn-primary btn-xs"
                disabled={loading}
                onClick={() => onExecute()}
              >
                <Play size={11} />
                <span>{loading ? '执行中...' : '执行'}</span>
              </button>
            </div>
            {isBrowserMode && (
              <div className="card-hint" style={{ padding: '6px 10px 0' }}>
                预编译改写 + 本地多 Schema 实时查询（PGlite WASM）；自由 SPARQL 编辑与任意实时改写仅限 HTTP 后端模式（<code>VITE_RUNTIME_MODE=http</code>）。
              </div>
            )}
            <textarea
              className="code-editor"
              rows={7}
              value={sparql}
              readOnly={isBrowserMode}
              onChange={(e) => onSparqlChange(e.target.value)}
              spellCheck={false}
            />
          </div>

          <div className="code-box">
            <div className="code-box-head">
              <span>
                <Code2 size={12} />{' '}
                {isBrowserMode
                  ? 'Ontop 5.5.0 预编译改写 SQL（PGlite 实时执行）'
                  : 'Ontop 5.2.1 实时改写 SQL'}
              </span>
              {result && (
                <div className="sql-meta-pills">
                  <span className="pill-neutral">{result.semantic_version}</span>
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    onClick={() => setShowIqPlan((v) => !v)}
                  >
                    {showIqPlan ? 'SQL' : 'IQ 计划'}
                  </button>
                </div>
              )}
            </div>
            <pre className="code-pre">
              {result
                ? showIqPlan
                  ? result.iq_plan
                  : result.sql
                : isBrowserMode
                  ? '-- 点击上方业务问题后展示 Ontop 5.5.0 预编译跨 Schema SQL 并在本地 PGlite WASM 实时执行'
                  : '-- 点击上方业务问题后实时展示 Ontop 5.2.1 改写的跨 Schema PostgreSQL SQL'}
            </pre>
            {result && result.schemas_touched.length > 0 && (
              <div className="schema-badges">
                <Database size={12} />
                {result.schemas_touched.map((s) => (
                  <span key={s} className={`schema-chip schema-${s}`}>
                    {s}
                  </span>
                ))}
                {result.tables_touched.map((t) => (
                  <code key={t} className="table-chip">
                    {t}
                  </code>
                ))}
              </div>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
