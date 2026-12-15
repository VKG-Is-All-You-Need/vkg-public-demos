import { useState } from 'react';
import { isBrowserRuntime } from '../api';
import {
  formatActionReceiptMessage,
  formatRuntimeError,
  formatShaclViolationMessage,
} from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { ActionResponse, OverviewData } from '../types';

interface Props {
  overview: OverviewData | null;
  busyAction: string | null;
  lastResult: ActionResponse | null;
  error: string | null;
  onInjectFault: () => Promise<void>;
  onDemoReset: () => Promise<void>;
  onDangerIsolate: () => Promise<void>;
  onDangerReroute: () => Promise<void>;
  onHealAll: () => Promise<void>;
  onHealReroute: () => Promise<void>;
  onHealIsolate: () => Promise<void>;
  onHealRollback: () => Promise<void>;
  onCustomReroute: (source: string, backup: string) => Promise<void>;
  onCustomRollback: (crId: string) => Promise<void>;
  onOpenAudit: () => void;
}

export function KineticActionsPanel({
  overview,
  busyAction,
  lastResult,
  error,
  onInjectFault,
  onDemoReset,
  onDangerIsolate,
  onDangerReroute,
  onHealAll,
  onHealReroute,
  onHealIsolate,
  onHealRollback,
  onCustomReroute,
  onCustomRollback,
  onOpenAudit,
}: Props) {
  const { locale, t } = useLocale();
  const [customSource, setCustomSource] = useState('LNK-SP1-LF1');
  const [customBackup, setCustomBackup] = useState('LNK-SP2-LF1');
  const [customCr, setCustomCr] = useState('CHG-2026-0412');

  const links = overview?.links ?? [];
  const crs = overview?.change_requests ?? [];
  const disabled = busyAction !== null;
  const displayError = formatRuntimeError(error, locale);

  return (
    <div className="drawer-stack">
      {/* Fault Injection & Audit-Preserving Reset */}
      <div className="drawer-section">
        <div className="section-heading">
          <span>{t('kinetic.controlHeading')}</span>
          <span className="pill accent">{t('kinetic.auditPreservedPill')}</span>
        </div>
        <div className="btn-grid-2">
          <button
            type="button"
            className="btn btn-danger"
            data-tour-target="action-inject-fault"
            disabled={disabled}
            onClick={() => void onInjectFault()}
          >
            {busyAction === 'inject' ? t('kinetic.injectingBtn') : t('kinetic.injectFaultBtn')}
          </button>
          <button
            type="button"
            className="btn"
            data-tour-target="action-demo-reset"
            disabled={disabled}
            onClick={() => void onDemoReset()}
          >
            {busyAction === 'reset' ? t('kinetic.resettingBtn') : t('kinetic.resetBtn')}
          </button>
        </div>
      </div>

      {/* Executive Guardrail Verdict Banner */}
      {displayError && <div className="toast-banner danger">{displayError}</div>}
      {lastResult && (
        <div className={`shacl-box ${lastResult.shacl.conforms ? 'conforms' : 'violation'}`}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 6,
              flexWrap: 'wrap',
            }}
          >
            <strong style={{ fontSize: 12.5 }}>
              {lastResult.shacl.conforms ? t('kinetic.passTitle') : t('kinetic.rejectTitle')}
            </strong>
            <span className={`pill ${lastResult.executed ? 'ok' : 'danger'}`}>
              {lastResult.executed ? t('kinetic.executedPill') : t('kinetic.rolledBackPill')}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 12 }}>{formatActionReceiptMessage(lastResult, locale)}</p>

          {lastResult.shacl.violations.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {lastResult.shacl.violations.map((v, i) => (
                <div key={i} className="violation-item">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 6,
                      flexWrap: 'wrap',
                    }}
                  >
                    <strong style={{ color: 'var(--danger)', fontSize: 11.5 }}>
                      {t('kinetic.violationRuleLabel')}
                    </strong>
                    {v.value != null && (
                      <span className="pill danger">
                        {t('kinetic.measuredValue', { value: v.value })}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5 }}>{formatShaclViolationMessage(v, locale)}</div>
                </div>
              ))}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span className="muted-note">{t('kinetic.autoAuditedNote')}</span>
            <button type="button" className="btn btn-xs" onClick={onOpenAudit}>
              {t('kinetic.goToAuditBtn')}
            </button>
          </div>
        </div>
      )}

      {/* Guided Red-Line Drills */}
      <div className="drawer-section">
        <div className="section-heading">
          <span>{t('kinetic.redlinesHeading')}</span>
          <span className="pill danger">{t('kinetic.mustBlockPill')}</span>
        </div>
        <div className="action-card danger-border">
          <strong style={{ fontSize: 12 }}>{t('kinetic.redlineATitle')}</strong>
          <p className="muted-note">{t('kinetic.redlineADesc')}</p>
          <button
            type="button"
            className="btn btn-danger"
            data-tour-target="action-danger-isolate"
            disabled={disabled}
            onClick={() => void onDangerIsolate()}
          >
            {busyAction === 'danger-isolate'
              ? t('kinetic.redlineABusy')
              : t('kinetic.redlineABtn')}
          </button>
        </div>

        <div className="action-card danger-border">
          <strong style={{ fontSize: 12 }}>{t('kinetic.redlineBTitle')}</strong>
          <p className="muted-note">{t('kinetic.redlineBDesc')}</p>
          <button
            type="button"
            className="btn btn-danger"
            data-tour-target="action-danger-reroute"
            disabled={disabled}
            onClick={() => void onDangerReroute()}
          >
            {busyAction === 'danger-reroute'
              ? t('kinetic.redlineBBusy')
              : t('kinetic.redlineBBtn')}
          </button>
        </div>
      </div>

      {/* Compliant 3-Step Self-Healing */}
      <div className="drawer-section">
        <div className="section-heading">
          <span>{t('kinetic.healHeading')}</span>
          <span className="pill ok">{t('kinetic.healStepPill')}</span>
        </div>
        <div className="action-card ok-border">
          <button
            type="button"
            className="btn btn-ok"
            data-tour-target="action-heal-all"
            disabled={disabled}
            onClick={() => void onHealAll()}
          >
            {busyAction === 'heal-all' ? t('kinetic.healAllBusy') : t('kinetic.healAllBtn')}
          </button>
          <button
            type="button"
            className="btn btn-ok"
            data-tour-target="action-heal-reroute"
            disabled={disabled}
            onClick={() => void onHealReroute()}
          >
            {busyAction === 'ok-rrt' ? t('kinetic.healRerouteBusy') : t('kinetic.healRerouteBtn')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-tour-target="action-heal-isolate"
            disabled={disabled}
            onClick={() => void onHealIsolate()}
          >
            {busyAction === 'ok-iso' ? t('kinetic.healIsolateBusy') : t('kinetic.healIsolateBtn')}
          </button>
          <button
            type="button"
            className="btn btn-warn"
            data-tour-target="action-heal-rollback"
            disabled={disabled}
            onClick={() => void onHealRollback()}
          >
            {busyAction === 'ok-crb' ? t('kinetic.healRollbackBusy') : t('kinetic.healRollbackBtn')}
          </button>
        </div>
      </div>

      {/* Collapsible Hardcore Technical Evidence */}
      <details className="drawer-details tech-evidence">
        <summary>{t('kinetic.evidenceSummary')}</summary>
        <div className="tech-evidence-body">
          <p className="muted-note">
            {isBrowserRuntime
              ? t('kinetic.mechanismBrowser', {
                  version: overview?.active_semantic_version ?? 'v1.0',
                  auditLabel: t('runtime.auditModeBrowser'),
                })
              : t('kinetic.mechanismHttp', {
                  version: overview?.active_semantic_version ?? 'v1.0',
                })}
          </p>

          {lastResult && (
            <>
              <div className="hash-line">
                PROV-O OpID: <strong>{lastResult.audit.op_id}</strong> · SHA-256:{' '}
                <code>{lastResult.audit.op_hash.slice(0, 24)}…</code>
              </div>
              <pre className="code-block">{lastResult.shacl.report_text}</pre>
            </>
          )}

          <span className="muted-note">{t('kinetic.customDebugLabel')}</span>
          <select
            className="select-input"
            value={customSource}
            onChange={(e) => setCustomSource(e.target.value)}
          >
            {links.map((l) => (
              <option key={l.link_id} value={l.link_id}>
                {t('kinetic.customSourcePrefix')}
                {l.link_id} ({l.link_status}, {l.utilization_pct}%)
              </option>
            ))}
          </select>
          <select
            className="select-input"
            value={customBackup}
            onChange={(e) => setCustomBackup(e.target.value)}
          >
            {links.map((l) => (
              <option key={l.link_id} value={l.link_id}>
                {t('kinetic.customBackupPrefix')}
                {l.link_id} ({l.utilization_pct}%)
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={disabled}
            onClick={() => void onCustomReroute(customSource, customBackup)}
          >
            {t('kinetic.customRerouteBtn')}
          </button>
          <select
            className="select-input"
            value={customCr}
            onChange={(e) => setCustomCr(e.target.value)}
          >
            {crs.map((c) => (
              <option key={c.cr_id} value={c.cr_id}>
                {t('kinetic.customCrPrefix')}
                {c.cr_id} ({c.status})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={disabled}
            onClick={() => void onCustomRollback(customCr)}
          >
            {t('kinetic.customRollbackBtn')}
          </button>
        </div>
      </details>
    </div>
  );
}
