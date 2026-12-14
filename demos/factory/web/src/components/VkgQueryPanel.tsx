import { useState } from 'react';
import { IS_STATIC_BROWSER_MODE, STATIC_QUERY_MODE_LABEL } from '../api';
import type { VkgPreset, VkgQueryResult } from '../types';

interface Props {
  presets: VkgPreset[];
  activeVersion: string;
  sparql: string;
  selectedPresetId: string | null;
  result: VkgQueryResult | null;
  loading: boolean;
  error: string | null;
  onSelectPreset: (preset: VkgPreset) => void;
  onSparqlChange: (val: string) => void;
  onExecute: (queryText?: string) => void;
  onFocusAsset: (assetId: string) => void;
}

type CodeView = 'sql' | 'sparql' | 'iq';

const PRESET_SHORT_NAMES: Record<string, string> = {
  q1_closed_loop_risk: '风险闭环',
  q2_bottleneck_ranking: '健康排行',
  q3_aas_nameplate_history: '异常档案',
  q4_zero_stock_parts: '断供预警',
  q5_v11_carbon_footprint: 'ESG碳排',
};

export function VkgQueryPanel({
  presets,
  activeVersion,
  sparql,
  selectedPresetId,
  result,
  loading,
  error,
  onSelectPreset,
  onSparqlChange,
  onExecute,
  onFocusAsset,
}: Props) {
  const [codeView, setCodeView] = useState<CodeView>('sql');
  const activePreset = presets.find((p) => p.id === selectedPresetId) ?? presets[0] ?? null;

  return (
    <div className="vkg-panel">
      {/* Executive Business Question Selector */}
      <div className="vkg-presets-pills" role="group" aria-label="业务洞察快捷提问">
        {presets.map((p, idx) => {
          const locked = p.requires_version === 'v1.1' && activeVersion !== 'v1.1';
          const shortName = PRESET_SHORT_NAMES[p.id] ?? `问题 ${idx + 1}`;
          return (
            <button
              key={p.id}
              type="button"
              className={`preset-pill ${selectedPresetId === p.id ? 'is-active' : ''} ${locked ? 'is-locked' : ''}`}
              data-tour-target={`preset-${p.id}`}
              onClick={() => onSelectPreset(p)}
              title={locked ? '需先在「动态扩展」热切上线 v1.1 碳排扩展' : p.title}
            >
              <span>{shortName}</span>
              {p.requires_version === 'v1.1' && <em className="preset-v11-dot">v1.1</em>}
            </button>
          );
        })}
      </div>

      {activePreset && (
        <div className="preset-summary">
          <div className="preset-summary-head">
            <div className="preset-summary-title">{activePreset.title}</div>
            <button
              type="button"
              className="btn-primary btn-xs"
              data-tour-target="action-vkg-refresh"
              disabled={loading}
              onClick={() => onExecute(sparql)}
            >
              {loading ? '联查中…' : '立即刷新'}
            </button>
          </div>
          <div className="preset-summary-sub">{activePreset.description}</div>
        </div>
      )}

      {result && (
        <div className="exec-metric-strip">
          <span className="exec-chip">
            命中记录 <b>{result.row_count}</b> 条
          </span>
          <span className="exec-chip">
            跨系统耗时 <b>{Math.round(result.elapsed_ms)}ms</b>
          </span>
          <span className="exec-chip">
            涉及库 <b>{result.involved_schemas.length}</b> 套
          </span>
        </div>
      )}

      {result && result.hit_assets.length > 0 && (
        <div className="hit-assets-strip">
          <span>定位关键设备（点击聚焦 3D）：</span>
          {result.hit_assets.map((aid) => (
            <button
              key={aid}
              type="button"
              className="hit-asset-link"
              onClick={() => onFocusAsset(aid)}
            >
              {aid}
            </button>
          ))}
        </div>
      )}

      {error && <div className="inline-alert is-danger">{error}</div>}

      {/* Executive Live Query Result Table */}
      {result && (
        <div className="result-table-wrap">
          <div className="result-table-head">
            <span>
              {result.query_mode_label || STATIC_QUERY_MODE_LABEL} · <code>{result.semantic_version}</code>
            </span>
          </div>
          {result.rows.length === 0 ? (
            <div className="empty-hint">当前产线工况下无风险命中记录。</div>
          ) : (
            <div className="table-scroll">
              <table className="data-table compact">
                <thead>
                  <tr>
                    {result.columns.map((col) => (
                      <th key={col}>{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {result.columns.map((col) => (
                        <td key={col}>{row[col] ?? '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Collapsible Technical Evidence (SPARQL -> Ontop Reformulated SQL / IQ Plan) */}
      <details className="tech-evidence">
        <summary>
          {IS_STATIC_BROWSER_MODE
            ? '查看底层技术证据（预编译 Ontop 改写 SQL / IQ 计划 · PGlite 实时查库）'
            : '查看底层技术证据（SPARQL → Ontop 改写 SQL / IQ 计划）'}
        </summary>
        <div className="tech-evidence-body">
          {IS_STATIC_BROWSER_MODE && (
            <div className="static-mode-hint">
              当前模式：<strong>{STATIC_QUERY_MODE_LABEL}</strong>。所有 5 条预置 SPARQL 均由真实 Ontop 离线预编译改写并在浏览器 PGlite 多 Schema 库实时执行；自由编辑自定义 SPARQL 仅限 HTTP 后端模式（<code>VITE_RUNTIME_MODE=http</code>）。
            </div>
          )}
          <div className="code-box">
            <div className="code-box-head">
              <div className="code-subtabs">
                <button
                  type="button"
                  className={`btn-xs ${codeView === 'sql' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setCodeView('sql')}
                >
                  Ontop SQL
                </button>
                <button
                  type="button"
                  className={`btn-xs ${codeView === 'sparql' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setCodeView('sparql')}
                >
                  SPARQL 原文
                </button>
                {result?.ontop_iq_plan && (
                  <button
                    type="button"
                    className={`btn-xs ${codeView === 'iq' ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => setCodeView('iq')}
                  >
                    IQ 计划
                  </button>
                )}
              </div>
              <button
                type="button"
                className="btn-primary btn-xs"
                disabled={loading}
                onClick={() => onExecute(sparql)}
              >
                {IS_STATIC_BROWSER_MODE ? '重跑预置查询' : '执行自定义 SPARQL'}
              </button>
            </div>

            {codeView === 'sparql' ? (
              <textarea
                className="sparql-editor"
                value={sparql}
                readOnly={IS_STATIC_BROWSER_MODE}
                onChange={(e) => {
                  if (!IS_STATIC_BROWSER_MODE) onSparqlChange(e.target.value);
                }}
                title={
                  IS_STATIC_BROWSER_MODE
                    ? '静态零后端模式下 SPARQL 原文仅供查阅，自由编辑仅限 HTTP 后端模式'
                    : undefined
                }
                spellCheck={false}
                rows={8}
              />
            ) : (
              <pre className="sql-viewer">
                {result
                  ? codeView === 'iq' && result.ontop_iq_plan
                    ? result.ontop_iq_plan
                    : result.rewritten_sql
                  : '-- 点击上方业务问题或执行查询，实时展示 Ontop 改写的跨 Schema PostgreSQL SQL'}
              </pre>
            )}

            {result && (
              <div className="schema-foot">
                <span className="metric-chip">
                  {IS_STATIC_BROWSER_MODE ? '预编译改写' : `改写 ${result.reformulate_ms}ms`}
                </span>
                <span className="metric-chip">
                  {IS_STATIC_BROWSER_MODE ? `PGlite 实查 ${result.sparql_ms}ms` : `查询 ${result.sparql_ms}ms`}
                </span>
                {result.involved_schemas.map((sc) => (
                  <code key={sc} className={`schema-tag schema-${sc}`}>
                    {sc}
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
