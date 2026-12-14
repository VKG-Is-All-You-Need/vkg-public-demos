import React, { useState } from 'react';
import type { PresetQuery, QueryExecutionResult } from '../types';

interface Props {
  presets: PresetQuery[];
  activeVersion: string;
  queryModeLabel: string;
  isStaticMode: boolean;
  supportsCustomSparql: boolean;
  result: QueryExecutionResult | null;
  loading: boolean;
  error: string | null;
  onRunPreset: (queryId: string) => void;
  onRunCustom: (sparql: string) => void;
}

const SCHEMA_LABELS: Record<string, string> = {
  gis: '空间地理库',
  hydraulic: '水力遥测库',
  ops: '抢修调度库',
  hydro: '暴雨排水库 (v1.1)',
};

function renderHighlightedSql(sql: string): React.ReactNode {
  const parts = sql.split(/(\bST_[A-Z0-9_]+\b)/gi);
  return parts.map((part, idx) =>
    /^ST_[A-Z0-9_]+$/i.test(part) ? (
      <mark key={idx} className="sql-st-fn">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

export const QueryPanel: React.FC<Props> = ({
  presets,
  activeVersion,
  queryModeLabel,
  isStaticMode,
  supportsCustomSparql,
  result,
  loading,
  error,
  onRunPreset,
  onRunCustom,
}) => {
  const [customSparql, setCustomSparql] = useState(presets[0]?.sparql ?? '');

  return (
    <div className="panel-grid-query">
      <div className="card">
        <div className="card-head">
          <div>
            <h3>跨系统空间业务洞察</h3>
            <p className="muted-sm">数据不搬家 · 一键联动地理、水力与抢修系统</p>
          </div>
          <span className="tag tag-accent">本体 {activeVersion}</span>
        </div>

        <div className="preset-list">
          {presets.map((q, idx) => {
            const isSelected = result?.query_id === q.query_id;
            return (
              <button
                key={q.query_id}
                type="button"
                className={`preset-btn ${isSelected ? 'is-active' : ''} ${!q.available ? 'is-locked' : ''}`}
                data-tour-target={`query-${q.query_id}`}
                disabled={!q.available || loading}
                onClick={() => onRunPreset(q.query_id)}
              >
                <span className="preset-idx">Q{idx + 1}</span>
                <span className="preset-body">
                  <strong>{q.title}</strong>
                  <span className="preset-tags">
                    {q.schemas_touched.map((s) => (
                      <em key={s} className="schema-pill">
                        {SCHEMA_LABELS[s] ?? s}
                      </em>
                    ))}
                    {!q.available && <em className="lock-pill">在「动态扩展」热切 v1.1 解锁</em>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h3>{result ? result.title : '实时跨库研判结果'}</h3>
            <p className="muted-sm">
              {result
                ? `命中 ${result.row_count} 条记录 · 实时跨库耗时 ${result.latency_ms} ms`
                : '选择上方业务问题，立即原地跨系统计算'}
            </p>
          </div>
          {result && (
            <span className="tag tag-ok">零搬迁 · {result.row_count} 命中</span>
          )}
        </div>

        {error && <div className="alert-box alert-danger">{error}</div>}
        {loading && <div className="muted-sm">正在原地跨系统实时计算空间关系…</div>}

        {result && (
          <>
            <div className="result-table-wrap">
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
                      <td colSpan={result.columns.length} className="muted-sm">
                        当前工况下无匹配行（如处于基准无爆管工况，可先触发爆管演练）
                      </td>
                    </tr>
                  ) : (
                    result.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {result.columns.map((col) => (
                          <td key={col}>
                            {row[col] === null || row[col] === undefined ? '—' : String(row[col])}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Dual-layer technical evidence: collapsed by default for executives, one click for CTOs */}
            <details className="tech-evidence">
              <summary>
                查看底层技术证据（
                {isStaticMode
                  ? `预编译改写 + 本地 PostGIS ${result.postgis_functions.join(' / ') || 'SQL'}`
                  : `GeoSPARQL → PostGIS ${result.postgis_functions.join(' / ') || 'SQL'} / 自定义查询`}
                ）
              </summary>
              <div className="tech-evidence-body">
                <p className="muted-sm">
                  {isStaticMode
                    ? '预编译改写 + 本地 PostGIS (PGlite WASM) 实时空间查询'
                    : queryModeLabel}
                </p>
                {result.postgis_functions.length > 0 && (
                  <div className="fn-badges">
                    {result.postgis_functions.map((fn) => (
                      <span key={fn} className="tag tag-ok">
                        {fn}
                      </span>
                    ))}
                    {isStaticMode && (
                      <span className="tag tag-accent">executedSql === ontopSql</span>
                    )}
                  </div>
                )}

                <div className="code-split">
                  <div className="code-pane">
                    <div className="code-pane-head">
                      <span>GeoSPARQL 原文</span>
                      <span className="mono-faint">SAREF4WATR + GeoSPARQL</span>
                    </div>
                    <pre className="code-block">{result.sparql}</pre>
                  </div>
                  <div className="code-pane">
                    <div className="code-pane-head">
                      <span>
                        {isStaticMode
                          ? '预编译 Ontop SQL → 本地 PostGIS (PGlite WASM)'
                          : 'Ontop /ontop/reformulate → PostGIS SQL'}
                      </span>
                      <span className="mono-faint">
                        {isStaticMode ? '浏览器 PostGIS 3.7 WASM 实时执行' : '只读账号 ontop_ro'}
                      </span>
                    </div>
                    <pre className="code-block">{renderHighlightedSql(result.rewritten_sql)}</pre>
                  </div>
                </div>

                <div className="custom-editor">
                  <div className="custom-editor-head">
                    <small className="mono-faint">
                      {supportsCustomSparql
                        ? '自定义 GeoSPARQL 实测（直连 Ontop 5.2.1）'
                        : '自由 SPARQL 编辑区（仅限 HTTP 后端模式）'}
                    </small>
                    {!supportsCustomSparql && (
                      <span className="tag tag-warn">静态版只读 · 仅限 HTTP 后端模式</span>
                    )}
                  </div>
                  {!supportsCustomSparql && (
                    <p className="muted-sm">
                      当前为纯前端静态版（预编译改写 + 本地 PostGIS WASM 实时执行），自由即席 SPARQL
                      改写需切换至 HTTP 后端模式（<code>VITE_RUNTIME_MODE=http</code> 连接 Ontop 服务端）。
                    </p>
                  )}
                  <textarea
                    rows={6}
                    value={customSparql || result.sparql}
                    readOnly={!supportsCustomSparql}
                    disabled={!supportsCustomSparql}
                    onChange={(e) => setCustomSparql(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={loading || !supportsCustomSparql}
                    onClick={() => onRunCustom(customSparql || result.sparql)}
                  >
                    {supportsCustomSparql
                      ? '▶ 执行并透视 PostGIS SQL 改写'
                      : '自由 SPARQL 仅限 HTTP 后端模式'}
                  </button>
                </div>
              </div>
            </details>
          </>
        )}
      </div>
    </div>
  );
};
