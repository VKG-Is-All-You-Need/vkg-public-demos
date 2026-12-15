import React, { useState } from 'react';
import {
  formatPresetTitle,
  formatQueryCellValue,
  formatRuntimeError,
} from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { PresetQuery, QueryExecutionResult, Snapshot } from '../types';

interface Props {
  presets: PresetQuery[];
  snapshot?: Snapshot | null;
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
  snapshot = null,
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
  const { locale, t } = useLocale();
  const [customSparql, setCustomSparql] = useState(presets[0]?.sparql ?? '');

  const schemaLabel = (schema: string): string => {
    switch (schema) {
      case 'gis':
        return t('query.schema.gis');
      case 'hydraulic':
        return t('query.schema.hydraulic');
      case 'ops':
        return t('query.schema.ops');
      case 'hydro':
        return t('query.schema.hydro');
      default:
        return schema;
    }
  };

  const fnList = result?.postgis_functions.join(' / ') || 'SQL';

  return (
    <div className="panel-grid-query">
      <div className="card">
        <div className="card-head">
          <div>
            <h3>{t('query.headTitle')}</h3>
            <p className="muted-sm">{t('query.headSubtitle')}</p>
          </div>
          <span className="tag tag-accent">{t('query.ontologyTag', { version: activeVersion })}</span>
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
                  <strong>{formatPresetTitle(q.query_id, q.title, locale)}</strong>
                  <span className="preset-tags">
                    {q.schemas_touched.map((s) => (
                      <em key={s} className="schema-pill">
                        {schemaLabel(s)}
                      </em>
                    ))}
                    {!q.available && <em className="lock-pill">{t('query.v11LockHint')}</em>}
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
            <h3>
              {result
                ? formatPresetTitle(result.query_id, result.title, locale)
                : t('query.resultPlaceholderTitle')}
            </h3>
            <p className="muted-sm">
              {result
                ? t('query.resultMeta', { count: result.row_count, ms: result.latency_ms })
                : t('query.resultEmptyHint')}
            </p>
          </div>
          {result && (
            <span className="tag tag-ok">{t('query.zeroCopyTag', { count: result.row_count })}</span>
          )}
        </div>

        {error && <div className="alert-box alert-danger">{formatRuntimeError(error, locale)}</div>}
        {loading && <div className="muted-sm">{t('query.loading')}</div>}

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
                        {t('query.noRows')}
                      </td>
                    </tr>
                  ) : (
                    result.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {result.columns.map((col) => (
                          <td key={col}>
                            {formatQueryCellValue(col, row[col], locale, snapshot)}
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
                {isStaticMode
                  ? t('query.evidenceSummaryBrowser', { fns: fnList })
                  : t('query.evidenceSummaryHttp', { fns: fnList })}
              </summary>
              <div className="tech-evidence-body">
                <p className="muted-sm">
                  {isStaticMode ? t('query.modeBrowser') : queryModeLabel || t('query.modeHttp')}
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
                      <span>{t('query.sparqlTitle')}</span>
                      <span className="mono-faint">SAREF4WATR + GeoSPARQL</span>
                    </div>
                    <pre className="code-block">{result.sparql}</pre>
                  </div>
                  <div className="code-pane">
                    <div className="code-pane-head">
                      <span>
                        {isStaticMode ? t('query.sqlTitleBrowser') : t('query.sqlTitleHttp')}
                      </span>
                      <span className="mono-faint">
                        {isStaticMode ? t('query.sqlSubBrowser') : t('query.sqlSubHttp')}
                      </span>
                    </div>
                    <pre className="code-block">{renderHighlightedSql(result.rewritten_sql)}</pre>
                  </div>
                </div>

                <div className="custom-editor">
                  <div className="custom-editor-head">
                    <small className="mono-faint">
                      {supportsCustomSparql ? t('query.customHeadHttp') : t('query.customHeadBrowser')}
                    </small>
                    {!supportsCustomSparql && (
                      <span className="tag tag-warn">{t('query.customReadonlyTag')}</span>
                    )}
                  </div>
                  {!supportsCustomSparql && (
                    <p className="muted-sm">{t('query.customReadonlyDesc')}</p>
                  )}
                  <textarea
                    aria-label={t('query.customAria')}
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
                    {supportsCustomSparql ? t('query.customRunBtn') : t('query.customDisabledBtn')}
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
