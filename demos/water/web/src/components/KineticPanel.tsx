import React, { useState } from 'react';
import {
  formatActionReceiptMessage,
  formatActionTypeLabel,
  formatCrewName,
  formatEntityNameFromShacl,
  formatFacilityName,
  formatShaclViolationMessage,
  formatStatusLabel,
  formatValveName,
  formatValveRole,
} from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { ActionResponse, Snapshot } from '../types';

interface Props {
  snapshot: Snapshot | null;
  lastAction: ActionResponse | null;
  busy: boolean;
  isStaticMode: boolean;
  onInjectBurst: () => void;
  onResetBaseline: () => void;
  onRunRecklessClose: () => void;
  onRunSafeBundle: () => void;
  onRunCustomValves: (valveIds: string[], status: 'CLOSED' | 'OPEN') => void;
  onRunCustomPump: (speed: number) => void;
  onRunCustomCrew: (crewId: string) => void;
}

export const KineticPanel: React.FC<Props> = ({
  snapshot,
  lastAction,
  busy,
  isStaticMode,
  onInjectBurst,
  onResetBaseline,
  onRunRecklessClose,
  onRunSafeBundle,
  onRunCustomValves,
  onRunCustomPump,
  onRunCustomCrew,
}) => {
  const { locale, t } = useLocale();
  const [selectedValves, setSelectedValves] = useState<string[]>(['V-ISO-21A', 'V-ISO-21B']);
  const [pumpSpeed, setPumpSpeed] = useState<number>(1.15);
  const [crewId, setCrewId] = useState<string>('CREW-01');

  const toggleValve = (vid: string) => {
    setSelectedValves((prev) =>
      prev.includes(vid) ? prev.filter((x) => x !== vid) : [...prev, vid],
    );
  };

  return (
    <div className="panel-grid-kinetic">
      <div className="card">
        <div className="card-head">
          <div>
            <h3>{t('kinetic.headTitle')}</h3>
            <p className="muted-sm">{t('kinetic.headSubtitle')}</p>
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-sm btn-danger"
              data-tour-target="action-inject-burst"
              disabled={busy}
              onClick={onInjectBurst}
            >
              {t('kinetic.injectBurstBtn')}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              data-tour-target="action-reset-baseline"
              disabled={busy}
              onClick={onResetBaseline}
            >
              {t('kinetic.resetBaselineBtn')}
            </button>
          </div>
        </div>

        {/* Executive Comparison: Unsafe vs Safe */}
        <div className="scenario-compare">
          <div className="scenario-box scenario-danger">
            <div className="scenario-title">
              <span className="tag tag-danger">{t('kinetic.recklessTag')}</span>
              <h4>{t('kinetic.recklessTitle')}</h4>
            </div>
            <p className="muted-sm">{t('kinetic.recklessDesc')}</p>
            <button
              type="button"
              className="btn btn-danger"
              data-tour-target="action-reckless-close"
              disabled={busy}
              onClick={onRunRecklessClose}
            >
              {t('kinetic.recklessBtn')}
            </button>
          </div>

          <div className="scenario-box scenario-ok">
            <div className="scenario-title">
              <span className="tag tag-ok">{t('kinetic.safeTag')}</span>
              <h4>{t('kinetic.safeTitle')}</h4>
            </div>
            <p className="muted-sm">{t('kinetic.safeDesc')}</p>
            <button
              type="button"
              className="btn btn-ok"
              data-tour-target="action-safe-bundle"
              disabled={busy}
              onClick={onRunSafeBundle}
            >
              {t('kinetic.safeBtn')}
            </button>
          </div>
        </div>

        {/* Fine-grained manual controls tucked cleanly inside collapsible details */}
        <details className="tech-evidence">
          <summary>{t('kinetic.manualSummary')}</summary>
          <div className="manual-controls">
            <div className="manual-block">
              <label className="field-label">{t('kinetic.customValvesLabel')}</label>
              <div className="valve-chips">
                {(snapshot?.valves ?? []).map((v) => {
                  const picked = selectedValves.includes(v.valve_id);
                  return (
                    <button
                      key={v.valve_id}
                      type="button"
                      className={`chip ${picked ? 'is-picked' : ''} ${v.status === 'CLOSED' ? 'is-closed' : ''}`}
                      onClick={() => toggleValve(v.valve_id)}
                      title={`${formatValveName(v, locale)} (${formatValveRole(v.valve_role, locale)})`}
                    >
                      {v.valve_id}
                      <small>
                        {v.status === 'CLOSED'
                          ? t('kinetic.valveClosed')
                          : v.valve_role === 'trunk_main'
                            ? t('kinetic.valveTrunk')
                            : v.valve_role === 'bypass'
                              ? t('kinetic.valveBypass')
                              : t('kinetic.valveIso')}
                      </small>
                    </button>
                  );
                })}
              </div>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-sm btn-warn"
                  disabled={busy || selectedValves.length === 0}
                  onClick={() => onRunCustomValves(selectedValves, 'CLOSED')}
                >
                  {t('kinetic.closeSelected', { count: selectedValves.length })}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy || selectedValves.length === 0}
                  onClick={() => onRunCustomValves(selectedValves, 'OPEN')}
                >
                  {t('kinetic.openSelected')}
                </button>
              </div>
            </div>

            <div className="manual-block">
              <label className="field-label">
                {t('kinetic.pumpLabel')}
                <strong>{pumpSpeed.toFixed(2)}x</strong>
              </label>
              <input
                type="range"
                aria-label={t('kinetic.pumpSliderAria')}
                min={0.8}
                max={1.6}
                step={0.05}
                value={pumpSpeed}
                onChange={(e) => setPumpSpeed(Number(e.target.value))}
              />
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => onRunCustomPump(pumpSpeed)}
              >
                {t('kinetic.pumpApply', { speed: pumpSpeed.toFixed(2) })}
                {pumpSpeed > 1.35 ? t('kinetic.pumpOverLimitSuffix') : ''}
              </button>
            </div>

            <div className="manual-block">
              <label className="field-label">{t('kinetic.crewLabel')}</label>
              <div className="btn-row">
                <select
                  aria-label={t('kinetic.crewSelectAria')}
                  value={crewId}
                  onChange={(e) => setCrewId(e.target.value)}
                >
                  {(snapshot?.crews ?? []).map((c) => (
                    <option key={c.crew_id} value={c.crew_id}>
                      {c.crew_id} · {formatCrewName(c, locale)} [{formatStatusLabel(c.status, locale)}]
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={busy}
                  onClick={() => onRunCustomCrew(crewId)}
                >
                  {t('kinetic.crewBtn')}
                </button>
              </div>
            </div>
          </div>
        </details>
      </div>

      {/* Live Guardrail Verdict & Hospital Pressure Bars */}
      <div className="card">
        <div className="card-head">
          <div>
            <h3>{t('kinetic.verdictTitle')}</h3>
            <p className="muted-sm">
              {lastAction
                ? t('kinetic.verdictMeta', {
                    action: formatActionTypeLabel(lastAction.action_type, locale),
                    leak: lastAction.simulated_leak_flow_lps.toFixed(1),
                  })
                : t('kinetic.verdictIdle')}
            </p>
          </div>
          {lastAction && (
            <span className={`tag ${lastAction.accepted ? 'tag-ok' : 'tag-danger'}`}>
              {lastAction.accepted ? t('kinetic.tagAccepted') : t('kinetic.tagBlocked')}
            </span>
          )}
        </div>

        {!lastAction ? (
          <div className="empty-state">{t('kinetic.emptyGuide')}</div>
        ) : (
          <div className="shacl-report-body">
            <div className={`alert-box ${lastAction.accepted ? 'alert-ok' : 'alert-danger'}`}>
              <strong>{formatActionReceiptMessage(lastAction, locale, isStaticMode ? 'browser' : 'http')}</strong>
              <div className="meta-strip">
                <span>
                  {t('kinetic.simLeak', { leak: lastAction.simulated_leak_flow_lps.toFixed(1) })}
                </span>
                <span>
                  {t('kinetic.simMinP', {
                    pressure: lastAction.simulated_min_junction_pressure_m.toFixed(1),
                  })}
                </span>
                {lastAction.op_id && (
                  <span>
                    {t('kinetic.opIdLabel')}
                    <code>{lastAction.op_id}</code>
                  </span>
                )}
              </div>
            </div>

            <div className="critical-bars">
              <h4>{t('kinetic.criticalBarsTitle')}</h4>
              {lastAction.critical_facilities.map((cf) => {
                const pct = Math.min(100, Math.max(2, (cf.simulated_pressure_m / 95) * 100));
                const displayName = formatFacilityName(
                  { facility_id: cf.facility_id, name: cf.name },
                  locale,
                );
                return (
                  <div key={cf.facility_id} className="pressure-row">
                    <div className="pressure-label">
                      <span>{displayName}</span>
                      <strong className={cf.compliant ? 'text-ok' : 'text-danger'}>
                        {cf.simulated_pressure_m.toFixed(2)} mH₂O{' '}
                        {cf.compliant ? '✓' : t('kinetic.pressureViolation')}
                      </strong>
                    </div>
                    <div className="pressure-track">
                      <div
                        className={`pressure-fill ${cf.compliant ? 'fill-ok' : 'fill-danger'}`}
                        style={{ width: `${pct}%` }}
                      />
                      <div
                        className="pressure-threshold"
                        style={{ left: `${(15 / 95) * 100}%` }}
                        title={t('kinetic.thresholdTitle')}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Dual-layer technical evidence: SHACL raw violations & shapes */}
            <details className="tech-evidence">
              <summary>
                {isStaticMode
                  ? t('kinetic.evidenceBrowser', {
                      count: lastAction.shacl_report.violations.length,
                    })
                  : t('kinetic.evidenceHttp', {
                      count: lastAction.shacl_report.violations.length,
                    })}
              </summary>
              <div className="tech-evidence-body">
                <p className="muted-sm">
                  {t('kinetic.evidenceBodyMeta', {
                    triples: lastAction.shacl_report.graph_triples,
                  })}
                  <code>{lastAction.shacl_report.shapes_file}</code>
                  {isStaticMode
                    ? t('kinetic.evidenceBodyNoteBrowser')
                    : t('kinetic.evidenceBodyNoteHttp')}
                </p>
                {lastAction.shacl_report.violations.length === 0 ? (
                  <p className="muted-sm text-ok">{t('kinetic.conformsTrue')}</p>
                ) : (
                  <div className="violations-list">
                    {lastAction.shacl_report.violations.map((v, idx) => (
                      <div key={idx} className="violation-item">
                        <div className="violation-top">
                          <strong>
                            {formatEntityNameFromShacl(v, locale, snapshot)} (
                            {v.entity_id})
                          </strong>
                          <span className="tag tag-danger">
                            {v.result_path} = {String(v.value)}
                          </span>
                        </div>
                        <p>{formatShaclViolationMessage(v, locale)}</p>
                        <small className="mono-faint">
                          Shape: water:{v.source_shape} · Focus: {v.focus_node}
                        </small>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>
          </div>
        )}
      </div>
    </div>
  );
};
