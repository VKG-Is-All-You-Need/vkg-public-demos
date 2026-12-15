import { useState } from 'react';
import { isBrowserRuntime } from '../api';
import type { NetOpsMessageKey } from '../i18n/dict';
import {
  formatQueryCellValue,
  formatQueryModeBadge,
  formatRuntimeError,
} from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { OverviewData, VkgPreset, VkgQueryResult } from '../types';

interface Props {
  overview?: OverviewData | null;
  activeVersion: string;
  presets: VkgPreset[];
  selectedPresetId: string | null;
  sparql: string;
  result: VkgQueryResult | null;
  loading: boolean;
  busyAction?: string | null;
  error: string | null;
  onSelectPreset: (preset: VkgPreset) => void;
  onSparqlChange: (sparql: string) => void;
  onRunCustom: () => void;
}

export function VkgQueryPanel({
  overview = null,
  activeVersion,
  presets,
  selectedPresetId,
  sparql,
  result,
  loading,
  busyAction = null,
  error,
  onSelectPreset,
  onSparqlChange,
  onRunCustom,
}: Props) {
  const { locale, t } = useLocale();
  const [showIqPlan, setShowIqPlan] = useState(false);
  const displayError = formatRuntimeError(error, locale);

  return (
    <div className="drawer-stack">
      <div className="drawer-section">
        <div className="section-heading">
          <span>{t('vkg.heading')}</span>
          <span className={`pill ${activeVersion === 'v1.1' ? 'rdma' : 'accent'}`}>
            {t('vkg.ontologyPill', { version: activeVersion })}
          </span>
        </div>
        <p className="muted-note">{t('vkg.intro')}</p>

        <div className="preset-list">
          {presets.map((p) => {
            const titleKey = `vkg.preset.${p.id}.title` as NetOpsMessageKey;
            const subtitleKey = `vkg.preset.${p.id}.subtitle` as NetOpsMessageKey;
            const schemasKey = `vkg.preset.${p.id}.schemasText` as NetOpsMessageKey;
            const trTitle = t(titleKey);
            const trSubtitle = t(subtitleKey);
            const trSchemas = t(schemasKey);
            const title = trTitle !== titleKey ? trTitle : p.title;
            const subtitle = trSubtitle !== subtitleKey ? trSubtitle : p.subtitle;
            const schemasText = trSchemas !== schemasKey ? trSchemas : p.schemas.join(' × ');
            return (
              <button
                key={p.id}
                type="button"
                data-tour-target={`preset-${p.id}`}
                disabled={!p.available || loading || busyAction !== null}
                className={`preset-btn ${selectedPresetId === p.id ? 'selected' : ''}`}
                onClick={() => onSelectPreset(p)}
              >
                <div className="preset-head">
                  <strong>{title}</strong>
                  <span className={`pill ${p.min_version === 'v1.1' ? 'rdma' : ''}`}>
                    {p.available ? schemasText : t('vkg.requiresV11')}
                  </span>
                </div>
                <span className="muted-note">{subtitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      {displayError && <div className="toast-banner danger">{displayError}</div>}

      <div className="drawer-section">
        <div className="section-heading">
          <span>{t('vkg.resultHeading')}</span>
          {result && (
            <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
              <span className="pill ok">{t('vkg.hitsCount', { count: result.row_count })}</span>
              <span className="pill accent">{result.elapsed_ms} ms</span>
            </div>
          )}
        </div>

        {result ? (
          result.rows.length > 0 ? (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    {result.variables.map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {result.variables.map((v) => (
                        <td key={v}>{formatQueryCellValue(v, row[v], locale, overview)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="muted-note">{t('vkg.emptyHealthy')}</div>
          )
        ) : (
          <div className="muted-note">{loading ? t('vkg.loadingQuery') : t('vkg.idleHint')}</div>
        )}
      </div>

      {/* Collapsible Hardcore Technical Evidence (Default Collapsed for Executive Clarity) */}
      <details className="drawer-details tech-evidence">
        <summary>{t('vkg.evidenceSummary')}</summary>
        <div className="tech-evidence-body">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="pill accent">
              {formatQueryModeBadge(result?.query_mode, isBrowserRuntime, locale)}
            </span>
          </div>

          {result && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span className="muted-note">
                  {isBrowserRuntime ? t('vkg.sqlLabelBrowser') : t('vkg.sqlLabelHttp')}
                </span>
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => setShowIqPlan((v) => !v)}
                >
                  {showIqPlan ? t('vkg.showSql') : t('vkg.showIq')}
                </button>
              </div>
              <pre className="code-block">
                {showIqPlan ? result.reformulated_iq : result.reformulated_sql}
              </pre>
            </>
          )}

          <span className="muted-note">
            {isBrowserRuntime ? t('vkg.sparqlReadonly') : t('vkg.sparqlEditable')}
          </span>
          {isBrowserRuntime && (
            <div className="runtime-info-note">{t('vkg.staticSparqlNotice')}</div>
          )}
          <textarea
            className="sparql-editor"
            value={sparql}
            readOnly={isBrowserRuntime}
            onChange={(e) => {
              if (!isBrowserRuntime) onSparqlChange(e.target.value);
            }}
            spellCheck={false}
          />
          {!isBrowserRuntime && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={loading || !sparql.trim()}
              onClick={onRunCustom}
            >
              {loading ? t('vkg.runningCustomBtn') : t('vkg.runCustomBtn')}
            </button>
          )}
        </div>
      </details>
    </div>
  );
}
