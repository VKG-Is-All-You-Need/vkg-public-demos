import { useState } from 'react';
import { IS_STATIC_BROWSER_MODE, RUNTIME_MODE } from '../api';
import {
  formatPresetMeta,
  formatQueryCellValue,
  formatQueryModeLabel,
  formatRuntimeError,
} from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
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
  const { locale, t } = useLocale();
  const [codeView, setCodeView] = useState<CodeView>('sql');
  const activePreset = presets.find((p) => p.id === selectedPresetId) ?? presets[0] ?? null;
  const activePresetMeta = activePreset ? formatPresetMeta(activePreset, locale) : null;
  const modeLabel = formatQueryModeLabel(RUNTIME_MODE, locale);
  const displayError = formatRuntimeError(error, locale);

  return (
    <div className="vkg-panel">
      {/* Executive Business Question Selector */}
      <div className="vkg-presets-pills" role="group" aria-label={t('query.presetsAria')}>
        {presets.map((p, idx) => {
          const locked = p.requires_version === 'v1.1' && activeVersion !== 'v1.1';
          const meta = formatPresetMeta(p, locale, idx);
          return (
            <button
              key={p.id}
              type="button"
              className={`preset-pill ${selectedPresetId === p.id ? 'is-active' : ''} ${locked ? 'is-locked' : ''}`}
              data-tour-target={`preset-${p.id}`}
              onClick={() => onSelectPreset(p)}
              title={locked ? t('query.presetLockedTitle') : meta.title}
            >
              <span>{meta.shortName}</span>
              {p.requires_version === 'v1.1' && <em className="preset-v11-dot">v1.1</em>}
            </button>
          );
        })}
      </div>

      {activePresetMeta && (
        <div className="preset-summary">
          <div className="preset-summary-head">
            <div className="preset-summary-title">{activePresetMeta.title}</div>
            <button
              type="button"
              className="btn-primary btn-xs"
              data-tour-target="action-vkg-refresh"
              disabled={loading}
              onClick={() => onExecute(sparql)}
            >
              {loading ? t('query.queryingBtn') : t('query.refreshBtn')}
            </button>
          </div>
          <div className="preset-summary-sub">{activePresetMeta.description}</div>
        </div>
      )}

      {result && (
        <div className="exec-metric-strip">
          <span className="exec-chip">
            {t('query.metricHitsPrefix')}
            <b>{result.row_count}</b>
            {t('query.metricHitsSuffix')}
          </span>
          <span className="exec-chip">
            {t('query.metricElapsedPrefix')}
            <b>{Math.round(result.elapsed_ms)}ms</b>
          </span>
          <span className="exec-chip">
            {t('query.metricSchemasPrefix')}
            <b>{result.involved_schemas.length}</b>
            {t('query.metricSchemasSuffix')}
          </span>
        </div>
      )}

      {result && result.hit_assets.length > 0 && (
        <div className="hit-assets-strip">
          <span>{t('query.hitAssetsLabel')}</span>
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

      {displayError && <div className="inline-alert is-danger">{displayError}</div>}

      {/* Executive Live Query Result Table */}
      {result && (
        <div className="result-table-wrap">
          <div className="result-table-head">
            <span>
              {modeLabel} · <code>{result.semantic_version}</code>
            </span>
          </div>
          {result.rows.length === 0 ? (
            <div className="empty-hint">{t('query.emptyHint')}</div>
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
                        <td key={col}>{formatQueryCellValue(col, row[col], locale)}</td>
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
          {IS_STATIC_BROWSER_MODE ? t('query.techEvidenceBrowser') : t('query.techEvidenceHttp')}
        </summary>
        <div className="tech-evidence-body">
          {IS_STATIC_BROWSER_MODE && (
            <div className="static-mode-hint">
              {t('query.staticModeHintPrefix')}
              <strong>{modeLabel}</strong>
              {t('query.staticModeHintBody')}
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
                  {t('query.tabSql')}
                </button>
                <button
                  type="button"
                  className={`btn-xs ${codeView === 'sparql' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setCodeView('sparql')}
                >
                  {t('query.tabSparql')}
                </button>
                {result?.ontop_iq_plan && (
                  <button
                    type="button"
                    className={`btn-xs ${codeView === 'iq' ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => setCodeView('iq')}
                  >
                    {t('query.tabIq')}
                  </button>
                )}
              </div>
              <button
                type="button"
                className="btn-primary btn-xs"
                disabled={loading}
                onClick={() => onExecute(sparql)}
              >
                {IS_STATIC_BROWSER_MODE ? t('query.rerunPresetBtn') : t('query.runCustomBtn')}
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
                title={IS_STATIC_BROWSER_MODE ? t('query.sparqlReadonlyTitle') : undefined}
                spellCheck={false}
                rows={8}
              />
            ) : (
              <pre className="sql-viewer">
                {result
                  ? codeView === 'iq' && result.ontop_iq_plan
                    ? result.ontop_iq_plan
                    : result.rewritten_sql
                  : t('query.sqlPlaceholder')}
              </pre>
            )}

            {result && (
              <div className="schema-foot">
                <span className="metric-chip">
                  {IS_STATIC_BROWSER_MODE
                    ? t('query.chipPrecompiled')
                    : t('query.chipReformulate', { ms: result.reformulate_ms })}
                </span>
                <span className="metric-chip">
                  {IS_STATIC_BROWSER_MODE
                    ? t('query.chipPglite', { ms: result.sparql_ms })
                    : t('query.chipQuery', { ms: result.sparql_ms })}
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
