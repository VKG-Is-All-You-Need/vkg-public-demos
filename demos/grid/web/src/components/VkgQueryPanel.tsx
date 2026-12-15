import { useState } from 'react';
import { ChevronRight, Code2, Database, Play, Sparkles } from 'lucide-react';
import type { RuntimeMode } from '../api';
import type { GridMessageKey } from '../i18n/dict';
import { formatQueryCellValue, formatRuntimeError } from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { PresetQuery, VkgQueryResult } from '../types';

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
  const { locale, t } = useLocale();
  const [showIqPlan, setShowIqPlan] = useState(false);
  const isBrowserMode = runtimeMode === 'browser';
  const displayError = formatRuntimeError(error, locale);

  return (
    <div className="drawer-pane">
      <div className="drawer-pane-intro">
        <p>{t('vkg.intro')}</p>
      </div>

      {/* 业务问题卡片 */}
      <div className="preset-list">
        {presets.map((p, idx) => {
          const titleKey = `vkg.preset.${p.id}.title` as GridMessageKey;
          const subtitleKey = `vkg.preset.${p.id}.subtitle` as GridMessageKey;
          const titleTranslated = t(titleKey);
          const subtitleTranslated = t(subtitleKey);
          const title = titleTranslated !== titleKey ? titleTranslated : p.title;
          const subtitle = subtitleTranslated !== subtitleKey ? subtitleTranslated : p.subtitle;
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
                <span className="preset-title">{title}</span>
                <span className={`preset-ver ${p.min_version === 'v1.1' ? 'ver-v11' : ''}`}>
                  {p.min_version}
                </span>
              </div>
              <div className="preset-desc">{subtitle}</div>
            </button>
          );
        })}
      </div>

      {displayError && <div className="alert-banner alert-danger">{displayError}</div>}

      {/* 业务决策视角：业务查询结果摘要与明细表 */}
      {result && (
        <div className="table-card">
          <div className="table-card-head">
            <span>
              {t('vkg.resultSummary', {
                rows: result.row_count,
                schemas: result.schemas_touched.length,
              })}
            </span>
            <span className="pill-accent">{result.duration_ms.toFixed(0)} ms</span>
          </div>
          {result.row_count === 0 &&
            activeVersion === 'v1.0' &&
            sparql.includes('V2GChargingHub') && (
              <div className="empty-hint txt-amber">{t('vkg.v10EmptyHint')}</div>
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
                      {t('vkg.noRows')}
                    </td>
                  </tr>
                ) : (
                  result.rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {result.columns.map((col) => {
                        const val = row[col];
                        const rawStr = val === null || val === undefined ? '—' : String(val);
                        const displayStr = formatQueryCellValue(col, val, locale);
                        const isDanger =
                          rawStr === 'FAULT_TRIP' ||
                          rawStr === 'OVERLOAD' ||
                          rawStr === 'DEENERGIZED' ||
                          rawStr === 'false';
                        const isWarn = rawStr === 'WARNING' || rawStr === 'LOW_WARNING';
                        return (
                          <td
                            key={col}
                            className={isDanger ? 'txt-red' : isWarn ? 'txt-amber' : ''}
                          >
                            {displayStr}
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
          <span>{isBrowserMode ? t('vkg.evidenceBrowser') : t('vkg.evidenceHttp')}</span>
        </summary>
        <div className="tech-evidence-body">
          <div className="code-box">
            <div className="code-box-head">
              <span>
                <Sparkles size={12} />{' '}
                {isBrowserMode ? t('vkg.sparqlReadonly') : t('vkg.sparqlEditable')}
              </span>
              <button
                type="button"
                className="btn-primary btn-xs"
                disabled={loading}
                onClick={() => onExecute()}
              >
                <Play size={11} />
                <span>{loading ? t('vkg.executing') : t('vkg.execute')}</span>
              </button>
            </div>
            {isBrowserMode && (
              <div className="card-hint" style={{ padding: '6px 10px 0' }}>
                {t('vkg.staticModeHint')}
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
                {isBrowserMode ? t('vkg.sqlBrowserHead') : t('vkg.sqlHttpHead')}
              </span>
              {result && (
                <div className="sql-meta-pills">
                  <span className="pill-neutral">{result.semantic_version}</span>
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    onClick={() => setShowIqPlan((v) => !v)}
                  >
                    {showIqPlan ? t('vkg.sqlToggle') : t('vkg.iqPlanToggle')}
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
                  ? t('vkg.sqlPlaceholderBrowser')
                  : t('vkg.sqlPlaceholderHttp')}
            </pre>
            {result && result.schemas_touched.length > 0 && (
              <div className="schema-badges">
                <Database size={12} />
                {result.schemas_touched.map((s) => (
                  <span key={s} className={`schema-chip schema-${s}`}>
                    {s}
                  </span>
                ))}
                {result.tables_touched.map((tbl) => (
                  <code key={tbl} className="table-chip">
                    {tbl}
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
