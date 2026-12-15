import { useState } from 'react';
import { IS_STATIC_BROWSER_MODE } from '../api';
import type { LocalizedMessage } from '../i18n/dict';
import { formatDuration, formatRuntimeError } from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { DiscoveryResult, EvolutionStatus, ValidationResult } from '../types';

interface Props {
  status: EvolutionStatus;
  discovery: DiscoveryResult | null;
  validation: ValidationResult | null;
  busy: boolean;
  switching: boolean;
  lastSwitchSeconds: number | null;
  message: LocalizedMessage | null;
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
  const { locale, t } = useLocale();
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
            <h4>{t('evo.step1Title')}</h4>
            <p>{t('evo.step1Desc')}</p>
            <button
              type="button"
              className="btn-primary btn-sm"
              data-tour-target="action-evo-inject"
              disabled={busy}
              onClick={onInjectSource}
            >
              {status.source_injected ? t('evo.step1BtnReinject') : t('evo.step1BtnInject')}
            </button>
          </div>
        </div>

        <div className={`evo-step ${status.v11_generated ? 'is-done' : ''}`}>
          <div className="evo-step-num">02</div>
          <div className="evo-step-body">
            <h4>{t('evo.step2Title')}</h4>
            <p>{t('evo.step2Desc')}</p>
            <button
              type="button"
              className="btn-primary btn-sm"
              data-tour-target="action-evo-discover"
              disabled={busy || !status.source_injected}
              onClick={onDiscover}
            >
              {t('evo.step2Btn')}
            </button>
          </div>
        </div>

        <div
          className={`evo-step ${validation?.ok || status.v11_status === 'VALIDATED' || status.active_version === 'v1.1' ? 'is-done' : ''}`}
        >
          <div className="evo-step-num">03</div>
          <div className="evo-step-body">
            <h4>{t('evo.step3Title')}</h4>
            <p>{t('evo.step3Desc')}</p>
            <button
              type="button"
              className="btn-primary btn-sm"
              data-tour-target="action-evo-validate"
              disabled={busy || !status.v11_generated}
              onClick={onValidate}
            >
              {t('evo.step3Btn')}
            </button>
          </div>
        </div>

        <div className={`evo-step ${status.active_version === 'v1.1' ? 'is-done' : ''}`}>
          <div className="evo-step-num">04</div>
          <div className="evo-step-body">
            <h4>{t('evo.step4Title')}</h4>
            <p>{t('evo.step4Desc')}</p>
            <div className="evo-switch-btns">
              <button
                type="button"
                className="btn-ok btn-sm"
                data-tour-target="action-evo-apply-v11"
                disabled={busy || !status.v11_generated || status.active_version === 'v1.1'}
                onClick={onApply}
              >
                {status.active_version === 'v1.1'
                  ? t('evo.step4BtnActive')
                  : t('evo.step4BtnApply')}
              </button>
              <button
                type="button"
                className="btn-warn btn-sm"
                data-tour-target="action-evo-rollback-v10"
                disabled={busy || status.active_version === 'v1.0'}
                onClick={onRollback}
              >
                {t('evo.step4BtnRollback')}
              </button>
              {status.active_version === 'v1.1' && (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  data-tour-target="action-evo-query-carbon"
                  onClick={onQueryCarbon}
                >
                  {t('evo.step4BtnQueryCarbon')}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Honest Live Switching Status + Measured Elapsed Time */}
      {switching && (
        <div className="inline-alert evo-switching-alert">{t('evo.switchingAlert')}</div>
      )}

      {!switching && message && (
        <div className="inline-alert">
          {t(message.key, {
            ...message.params,
            ...(message.rawError ? { error: formatRuntimeError(message.rawError, locale) } : {}),
          })}
          {lastSwitchSeconds !== null && (
            <span className="evo-elapsed-tag">
              {t('evo.elapsedLabel', { elapsed: formatDuration(lastSwitchSeconds, locale) })}
            </span>
          )}
        </div>
      )}

      {/* Collapsible Technical Evidence: Unified Diffs, Schema Columns, Dual-Gate Validation, SHA Registry */}
      <details className="tech-evidence">
        <summary>{t('evo.techEvidenceSummary')}</summary>
        <div className="tech-evidence-body evo-details-grid">
          <div className="code-box">
            <div className="code-box-head">
              <span>{t('evo.diffHeader')}</span>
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
                : t('evo.diffPlaceholder')}
            </pre>
          </div>

          {discovery && (
            <div className="mini-table-card">
              <h4>{t('evo.schemaTitle', { table: discovery.discovered_table })}</h4>
              <table className="data-table compact">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{t('evo.colColName')}</th>
                    <th>{t('evo.colDataType')}</th>
                  </tr>
                </thead>
                <tbody>
                  {discovery.discovered_columns.map((c) => (
                    <tr key={c.column_name}>
                      <td>{c.ordinal_position}</td>
                      <td>
                        <code>{c.column_name}</code>
                      </td>
                      <td>
                        <code>{c.data_type}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {validation && (
            <div className={`mini-table-card ${validation.ok ? 'border-ok' : 'border-danger'}`}>
              <h4>{t('evo.valTitle')}</h4>
              <ul className="val-check-list">
                <li>
                  <span>
                    {IS_STATIC_BROWSER_MODE
                      ? t('evo.valOntopBrowser')
                      : t('evo.valOntopHttp')}
                  </span>
                  <strong className={validation.ontop_validate.passed ? 'txt-ok' : 'txt-danger'}>
                    {validation.ontop_validate.passed ? t('evo.valPassed') : t('evo.valFailed')}
                  </strong>
                </li>
                <li>
                  <span>
                    {IS_STATIC_BROWSER_MODE
                      ? t('evo.valShaclOkBrowser')
                      : t('evo.valShaclOkHttp')}
                  </span>
                  <strong
                    className={
                      validation.pyshacl_validate.compliant_sample_conforms
                        ? 'txt-ok'
                        : 'txt-danger'
                    }
                  >
                    {validation.pyshacl_validate.compliant_sample_conforms
                      ? t('evo.valConforms')
                      : t('evo.valFailed')}
                  </strong>
                </li>
                <li>
                  <span>
                    {IS_STATIC_BROWSER_MODE
                      ? t('evo.valShaclBlockBrowser')
                      : t('evo.valShaclBlockHttp')}
                  </span>
                  <strong
                    className={
                      validation.pyshacl_validate.overcap_sample_blocked
                        ? 'txt-ok'
                        : 'txt-danger'
                    }
                  >
                    {validation.pyshacl_validate.overcap_sample_blocked
                      ? t('evo.valBlockedCount', {
                          count: validation.pyshacl_validate.overcap_violations.length,
                        })
                      : t('evo.valFailed')}
                  </strong>
                </li>
              </ul>
            </div>
          )}

          <div className="mini-table-card">
            <h4>{t('evo.regTitle')}</h4>
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>{t('evo.regColVer')}</th>
                  <th>{t('evo.regColStatus')}</th>
                  <th>{t('evo.regColSha')}</th>
                </tr>
              </thead>
              <tbody>
                {status.versions.map((v) => (
                  <tr key={v.version_id}>
                    <td>
                      <code>{v.version_id}</code>
                    </td>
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
