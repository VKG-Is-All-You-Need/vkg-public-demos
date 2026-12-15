import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Database,
  FileDiff,
  GitBranch,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { RuntimeMode } from '../api';
import type { LocalizedMessage } from '../i18n/dict';
import { formatRuntimeError } from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { EvolutionStatus } from '../types';

interface Props {
  evolution: EvolutionStatus | null;
  runtimeMode?: RuntimeMode;
  busy: boolean;
  switchingTarget: string | null;
  lastSwitchSeconds: number | null;
  message: LocalizedMessage | null;
  error: string | null;
  onInjectSource: () => void;
  onDiscover: () => void;
  onValidate: () => void;
  onApplyV11: () => void;
  onRollbackV10: () => void;
  onJumpToV2GQuery: () => void;
}

export function EvolutionPanel({
  evolution,
  runtimeMode = 'browser',
  busy,
  switchingTarget,
  lastSwitchSeconds,
  message,
  error,
  onInjectSource,
  onDiscover,
  onValidate,
  onApplyV11,
  onRollbackV10,
  onJumpToV2GQuery,
}: Props) {
  const { locale, t } = useLocale();
  const isBrowserMode = runtimeMode === 'browser';
  const [diffTab, setDiffTab] = useState<'ontology.ttl' | 'mapping.ttl' | 'shapes.ttl'>(
    'mapping.ttl',
  );
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!switchingTarget) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedSec((Date.now() - start) / 1000);
    }, 100);
    return () => clearInterval(timer);
  }, [switchingTarget]);

  const v11Record = evolution?.versions.find((v) => v.version_id === 'v1.1');
  const v11Validated = v11Record?.validation?.passed === true;
  const isV11Active = evolution?.active_version === 'v1.1';
  const sourceInjected = evolution?.source_injected ?? false;
  const v11Generated = evolution?.candidate_v11_generated ?? false;
  const activeDiffText = evolution?.diffs?.[diffTab] ?? '';
  const displayMessage = message ? t(message.key, message.params) : null;
  const displayError = formatRuntimeError(error, locale);

  return (
    <div className="drawer-pane">
      <div className="drawer-pane-head">
        <div>
          <span className="strip-label">{t('evo.headTitle')}</span>
          <p className="card-hint">{t('evo.headHint')}</p>
        </div>
        <span className={`version-badge ${isV11Active ? 'is-v11' : ''}`}>
          {evolution?.active_version ?? 'v1.0'}
        </span>
      </div>

      {/* 诚实展示版本热切进度与实测耗时 */}
      {switchingTarget && (
        <div className="switch-progress-banner" role="status" aria-live="polite">
          <Loader2 size={15} className="spin-icon" />
          <div>
            <strong>
              {isBrowserMode
                ? t('evo.switchBrowser', { target: switchingTarget })
                : t('evo.switchHttp', { target: switchingTarget })}
            </strong>
            <span>
              {isBrowserMode
                ? t('evo.elapsedBrowser', { sec: elapsedSec.toFixed(1) })
                : t('evo.elapsedHttp', { sec: elapsedSec.toFixed(1) })}
            </span>
          </div>
        </div>
      )}

      {/* 4 步业务语言流水线 */}
      <div className="evo-steps-stack">
        <div className={`evo-step ${sourceInjected ? 'is-done' : ''}`}>
          <div className="evo-step-head">
            <span className="evo-num">1</span>
            <h4>{t('evo.step1Title')}</h4>
            {sourceInjected && <CheckCircle2 size={14} className="txt-emerald" />}
          </div>
          <p>{t('evo.step1Desc')}</p>
          <button
            type="button"
            className="btn-primary btn-xs full-w"
            data-tour-target="evolve-inject"
            disabled={busy}
            onClick={onInjectSource}
          >
            <Database size={13} />
            <span>{sourceInjected ? t('evo.step1BtnUpdate') : t('evo.step1BtnInject')}</span>
          </button>
        </div>

        <div className={`evo-step ${v11Generated ? 'is-done' : ''}`}>
          <div className="evo-step-head">
            <span className="evo-num">2</span>
            <h4>{t('evo.step2Title')}</h4>
            {v11Generated && <CheckCircle2 size={14} className="txt-emerald" />}
          </div>
          <p>{t('evo.step2Desc')}</p>
          <button
            type="button"
            className="btn-primary btn-xs full-w"
            data-tour-target="evolve-discover"
            disabled={busy || !sourceInjected}
            onClick={onDiscover}
          >
            <Search size={13} />
            <span>{t('evo.step2Btn')}</span>
          </button>
        </div>

        <div className={`evo-step ${v11Validated ? 'is-done' : ''}`}>
          <div className="evo-step-head">
            <span className="evo-num">3</span>
            <h4>{t('evo.step3Title')}</h4>
            {v11Validated && <CheckCircle2 size={14} className="txt-emerald" />}
          </div>
          <p>{t('evo.step3Desc')}</p>
          <button
            type="button"
            className="btn-primary btn-xs full-w"
            data-tour-target="evolve-validate"
            disabled={busy || !v11Generated}
            onClick={onValidate}
          >
            <ShieldCheck size={13} />
            <span>{t('evo.step3Btn')}</span>
          </button>
        </div>

        <div className={`evo-step ${isV11Active ? 'is-done' : ''}`}>
          <div className="evo-step-head">
            <span className="evo-num">4</span>
            <h4>{t('evo.step4Title')}</h4>
            {isV11Active && <CheckCircle2 size={14} className="txt-emerald" />}
          </div>
          <p>{t('evo.step4Desc')}</p>
          <div className="btn-row">
            <button
              type="button"
              className="btn-success btn-xs flex-1"
              data-tour-target="evolve-apply-v11"
              disabled={busy || !v11Validated || isV11Active}
              onClick={onApplyV11}
            >
              <RefreshCw size={13} />
              <span>{t('evo.step4ApplyBtn')}</span>
            </button>
            <button
              type="button"
              className="btn-warn-outline btn-xs"
              data-tour-target="evolve-rollback-v10"
              disabled={busy || !isV11Active}
              onClick={onRollbackV10}
            >
              <RotateCcw size={13} />
              <span>{t('evo.step4RollbackBtn')}</span>
            </button>
          </div>
        </div>
      </div>

      {displayMessage && (
        <div className="alert-banner alert-success evo-banner">
          <span>
            {displayMessage}
            {lastSwitchSeconds !== null &&
              t('evo.elapsedSuffix', { sec: lastSwitchSeconds.toFixed(1) })}
          </span>
          {isV11Active && (
            <button type="button" className="btn-ghost btn-xs" onClick={onJumpToV2GQuery}>
              {t('evo.jumpToV2gBtn')}
            </button>
          )}
        </div>
      )}
      {displayError && <div className="alert-banner alert-danger">{displayError}</div>}

      {/* 默认收起的技术证据折叠块（metadata / ontop validate / pyshacl / TTL Diff） */}
      <details className="tech-evidence">
        <summary>
          <ChevronRight size={13} className="tech-chevron" />
          <span>{t('evo.evidenceSummary')}</span>
        </summary>
        <div className="tech-evidence-body">
          {v11Record?.validation && (
            <div className="evo-card">
              <h5>
                <GitBranch size={13} />{' '}
                {t('evo.gateTitle', {
                  status: v11Record.validation.passed ? t('evo.gatePassed') : t('evo.gateFailed'),
                })}
              </h5>
              <div className="val-badges">
                <span
                  className={`status-pill ${
                    v11Record.validation.ontop_validate.passed ? 'pill-emerald' : 'pill-red'
                  }`}
                >
                  {isBrowserMode ? t('evo.ontopBrowser') : t('evo.ontopHttp')}
                  {v11Record.validation.ontop_validate.passed ? 'PASS' : 'FAIL'}
                </span>
                <span
                  className={`status-pill ${
                    v11Record.validation.pyshacl_samples.valid_sample_conforms
                      ? 'pill-emerald'
                      : 'pill-red'
                  }`}
                >
                  {isBrowserMode ? t('evo.socValidBrowser') : t('evo.socValidHttp')}
                </span>
                <span
                  className={`status-pill ${
                    v11Record.validation.pyshacl_samples.low_soc_sample_rejected
                      ? 'pill-emerald'
                      : 'pill-red'
                  }`}
                >
                  {isBrowserMode ? t('evo.socLowBrowser') : t('evo.socLowHttp')}
                </span>
              </div>
            </div>
          )}

          {evolution?.discovered.discovered && (
            <div className="evo-card">
              <h4>
                <Database size={13} /> information_schema.columns (
                {evolution.discovered.columns.length})
              </h4>
              <div className="table-scroll compact">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>column_name</th>
                      <th>data_type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {evolution.discovered.columns.map((c) => (
                      <tr key={c.column_name}>
                        <td>{c.ordinal_position}</td>
                        <td>
                          <code>{c.column_name}</code>
                        </td>
                        <td>{c.data_type}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="evo-card">
            <div className="diff-head">
              <h4>
                <FileDiff size={13} /> {t('evo.diffTitle')}
              </h4>
              <div className="diff-tabs">
                {(['ontology.ttl', 'mapping.ttl', 'shapes.ttl'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    className={`diff-tab ${diffTab === tab ? 'is-active' : ''}`}
                    onClick={() => setDiffTab(tab)}
                  >
                    {tab.replace('.ttl', '')}
                  </button>
                ))}
              </div>
            </div>

            {activeDiffText ? (
              <pre className="diff-pre">
                {activeDiffText.split('\n').map((line, i) => {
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
                      {line || ' '}
                    </div>
                  );
                })}
              </pre>
            ) : (
              <p className="muted-note">{t('evo.diffEmpty')}</p>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
