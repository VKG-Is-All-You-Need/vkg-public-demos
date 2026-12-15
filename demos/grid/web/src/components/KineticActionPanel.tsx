import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  ChevronRight,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  Zap,
} from 'lucide-react';
import type { RuntimeMode } from '../api';
import {
  formatActionReceiptMessage,
  formatActionTarget,
  formatCustomerName,
  formatCrewName,
  formatFaultScenarioName,
  formatLineName,
  formatPartName,
  formatShaclViolationMessage,
  formatV2GHubName,
} from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { ActionResult, GridSnapshot } from '../types';

interface Props {
  snapshot: GridSnapshot | null;
  runtimeMode?: RuntimeMode;
  busy: boolean;
  lastResult: ActionResult | null;
  faultScenarios: Array<{ id: string; name: string }>;
  selectedFault: string;
  onSelectedFaultChange: (id: string) => void;
  onInjectFault: () => void;
  onResetBaseline: () => void;
  onSwitchTie: (lineId: number, close: boolean) => void;
  onShedLoad: (busId: number, shedMw: number) => void;
  onDispatchOrder: (payload: {
    target_line_id: number | null;
    target_bus_id: number | null;
    crew_id: string;
    part_id: string | null;
    part_qty: number;
    priority: 'P1' | 'P2' | 'P3';
    summary: string;
  }) => void;
  onV2GDischarge: (hubId: string, mw: number) => void;
}

export function KineticActionPanel({
  snapshot,
  runtimeMode = 'browser',
  busy,
  lastResult,
  faultScenarios,
  selectedFault,
  onSelectedFaultChange,
  onInjectFault,
  onResetBaseline,
  onSwitchTie,
  onShedLoad,
  onDispatchOrder,
  onV2GDischarge,
}: Props) {
  const { locale, t } = useLocale();
  const isBrowserMode = runtimeMode === 'browser';
  const [tieId, setTieId] = useState(32);
  const [shedBusId, setShedBusId] = useState(24);
  const [shedMw, setShedMw] = useState(0.35);
  const [crewId, setCrewId] = useState('CREW-A1');
  const [partId, setPartId] = useState('PART-CB10');
  const [partQty, setPartQty] = useState(1);
  const [woSummary, setWoSummary] = useState(() => t('actions.woDefaultSummary'));
  const [woSummaryDirty, setWoSummaryDirty] = useState(false);
  const [hubId, setHubId] = useState('HUB-HOSP-01');
  const [v2gMw, setV2gMw] = useState(0.35);

  useEffect(() => {
    if (!woSummaryDirty) {
      setWoSummary(t('actions.woDefaultSummary'));
    }
  }, [locale, t, woSummaryDirty]);

  const tieLines = snapshot?.lines.filter((l) => l.is_tie_switch) ?? [];
  const isV11 = snapshot?.semantic_version === 'v1.1';
  const v2gHubs = snapshot?.v2g_hubs ?? [];

  return (
    <div className="drawer-pane">
      {/* 一键红线对比演练（直观对比交互区） */}
      <section className="quick-demo-card">
        <div className="quick-demo-head">
          <span className="strip-label">{t('actions.quickTitle')}</span>
          <span className="pill-neutral">
            {t('actions.versionPill', { version: snapshot?.semantic_version ?? 'v1.0' })}
          </span>
        </div>
        <p className="card-hint">
          {isBrowserMode ? t('actions.quickHintBrowser') : t('actions.quickHintHttp')}
        </p>
        <div className="quick-demo-grid">
          <button
            type="button"
            className="btn-danger-outline btn-xs"
            data-tour-target="action-tie35"
            disabled={busy}
            onClick={() => onSwitchTie(35, true)}
          >
            <ShieldAlert size={13} />
            <span>{t('actions.btnTie35')}</span>
          </button>
          <button
            type="button"
            className="btn-success-outline btn-xs"
            data-tour-target="action-tie32"
            disabled={busy}
            onClick={() => onSwitchTie(32, true)}
          >
            <ShieldCheck size={13} />
            <span>{t('actions.btnTie32')}</span>
          </button>
          <button
            type="button"
            className="btn-danger-outline btn-xs"
            data-tour-target="action-shed-b08"
            disabled={busy}
            onClick={() => onShedLoad(8, 0.05)}
          >
            <ShieldAlert size={13} />
            <span>{t('actions.btnShedB08')}</span>
          </button>
          <button
            type="button"
            className="btn-success-outline btn-xs"
            data-tour-target="action-shed-b24"
            disabled={busy}
            onClick={() => onShedLoad(24, 0.35)}
          >
            <ShieldCheck size={13} />
            <span>{t('actions.btnShedB24')}</span>
          </button>
        </div>
      </section>

      {/* 安全红线执行结论卡（大白话结论 + 折叠 PySHACL 原始报告） */}
      {lastResult && (
        <div className={`shacl-result-card ${lastResult.committed ? 'is-pass' : 'is-reject'}`}>
          <div className="shacl-result-head">
            <div className="shacl-title-group">
              {lastResult.committed ? (
                <CheckCircle2 size={17} className="txt-emerald" />
              ) : (
                <AlertTriangle size={17} className="txt-red" />
              )}
              <div>
                <div className="shacl-status-title">
                  {lastResult.committed
                    ? t('actions.verdictPassTitle')
                    : t('actions.verdictRejectTitle')}
                </div>
                <div className="shacl-status-sub">
                  {t('actions.verdictTarget', {
                    target: formatActionTarget(lastResult, locale, snapshot),
                  })}
                  {lastResult.prov &&
                    ` · ${t('actions.verdictOpId', { opId: lastResult.prov.op_id })}`}
                </div>
              </div>
            </div>
            <span className={`status-pill ${lastResult.committed ? 'pill-emerald' : 'pill-red'}`}>
              {lastResult.committed ? t('actions.pillCommitted') : t('actions.pillRejected')}
            </span>
          </div>

          <p className="shacl-msg">
            {formatActionReceiptMessage(lastResult, locale, runtimeMode, snapshot)}
          </p>

          {!lastResult.committed && lastResult.shacl_report.violations.length > 0 && (
            <ul className="violation-list">
              {lastResult.shacl_report.violations.map((v, idx) => (
                <li key={idx}>
                  <span className="viol-msg">{formatShaclViolationMessage(v, locale)}</span>
                  {v.value !== null && (
                    <code className="viol-val">
                      {t('actions.simValuePrefix', { value: v.value })}
                    </code>
                  )}
                </li>
              ))}
            </ul>
          )}

          <details className="tech-evidence compact-evidence">
            <summary>
              <ChevronRight size={12} className="tech-chevron" />
              <span>
                {isBrowserMode ? t('actions.evidenceBrowser') : t('actions.evidenceHttp')}
              </span>
            </summary>
            <div className="tech-evidence-body">
              <div className="card-hint">
                {t('actions.shapesFile')}
                <code>{lastResult.shacl_report.shapes_file}</code> · {t('actions.violationCount')}
                <strong>{lastResult.shacl_report.violation_count}</strong>
                {isBrowserMode && ` · ${t('actions.solverNote')}`}
              </div>
              <div className="metrics-chip-row">
                {Object.entries(lastResult.simulated_metrics).map(([k, v]) => (
                  <span key={k} className="metric-chip">
                    <em>{k}</em>: <strong>{Array.isArray(v) ? v.length : String(v)}</strong>
                  </span>
                ))}
              </div>
              {lastResult.shacl_report.violations.length > 0 && (
                <ul className="violation-list">
                  {lastResult.shacl_report.violations.map((v, idx) => (
                    <li key={idx}>
                      <span className="viol-path">grid:{v.result_path}</span>
                      <span className="viol-msg">{v.source_shape}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        </div>
      )}

      {/* 突发险情模拟卡 */}
      <section className="action-card fault-card">
        <h4>
          <Activity size={14} /> {t('actions.faultTitle')}
        </h4>
        <div className="form-row">
          <select
            value={selectedFault}
            onChange={(e) => onSelectedFaultChange(e.target.value)}
            aria-label={t('actions.faultSelectAria')}
          >
            {faultScenarios.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {formatFaultScenarioName(sc, locale)}
              </option>
            ))}
          </select>
        </div>
        <div className="btn-row">
          <button
            type="button"
            className="btn-danger btn-xs flex-1"
            data-tour-target="action-inject-fault"
            disabled={busy}
            onClick={onInjectFault}
          >
            <Activity size={12} />
            <span>{t('actions.injectFaultBtn')}</span>
          </button>
          <button
            type="button"
            className="btn-secondary btn-xs"
            data-tour-target="action-reset-baseline"
            disabled={busy}
            onClick={onResetBaseline}
          >
            <RotateCcw size={12} />
            <span>{t('actions.resetBaselineBtn')}</span>
          </button>
        </div>
      </section>

      {/* 精细化受控执行表单 */}
      <div className="actions-stack">
        <section className="action-card">
          <h4>
            <Zap size={14} /> {t('actions.tieTitle')}
          </h4>
          <p className="card-hint">{t('actions.tieHint')}</p>
          <div className="form-row">
            <select value={tieId} onChange={(e) => setTieId(Number(e.target.value))}>
              {tieLines.map((l) => (
                <option key={l.line_id} value={l.line_id}>
                  {formatLineName(l, locale)} [
                  {l.is_closed ? t('actions.tieClosedTag') : t('actions.tieOpenTag')}]
                </option>
              ))}
            </select>
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn-primary btn-xs flex-1"
              disabled={busy}
              onClick={() => onSwitchTie(tieId, true)}
            >
              {t('actions.tieApproveBtn')}
            </button>
            <button
              type="button"
              className="btn-secondary btn-xs"
              disabled={busy}
              onClick={() => onSwitchTie(tieId, false)}
            >
              {t('actions.tieDisconnectBtn')}
            </button>
          </div>
        </section>

        <section className="action-card">
          <h4>
            <ShieldCheck size={14} /> {t('actions.shedTitle')}
          </h4>
          <p className="card-hint">{t('actions.shedHint')}</p>
          <div className="form-row two-col">
            <label>
              {t('actions.shedBusLabel')}
              <select value={shedBusId} onChange={(e) => setShedBusId(Number(e.target.value))}>
                {(snapshot?.buses ?? [])
                  .filter((b) => b.load_tier > 0)
                  .map((b) => (
                    <option key={b.bus_id} value={b.bus_id}>
                      B{String(b.bus_id).padStart(2, '0')} {formatCustomerName(b, locale)} (T
                      {b.load_tier})
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {t('actions.shedMwLabel')}
              <input
                type="number"
                step={0.05}
                min={0.01}
                max={1.0}
                value={shedMw}
                onChange={(e) => setShedMw(parseFloat(e.target.value) || 0.05)}
              />
            </label>
          </div>
          <button
            type="button"
            className="btn-primary btn-xs full-w"
            disabled={busy}
            onClick={() => onShedLoad(shedBusId, shedMw)}
          >
            {t('actions.shedSubmitBtn')}
          </button>
        </section>

        <section className="action-card">
          <h4>
            <Wrench size={14} /> {t('actions.woTitle')}
          </h4>
          <p className="card-hint">{t('actions.woHint')}</p>
          <div className="form-row two-col">
            <label>
              {t('actions.woCrewLabel')}
              <select value={crewId} onChange={(e) => setCrewId(e.target.value)}>
                {(snapshot?.crews ?? []).map((c) => (
                  <option key={c.crew_id} value={c.crew_id}>
                    {c.crew_id} {formatCrewName(c, locale)} (
                    {c.on_duty && c.available
                      ? t('actions.crewAvailable')
                      : t('actions.crewUnavailable')}
                    )
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('actions.woPartLabel')}
              <select value={partId} onChange={(e) => setPartId(e.target.value)}>
                {(snapshot?.spare_parts ?? []).map((p) => (
                  <option key={p.part_id} value={p.part_id}>
                    {p.part_id} · {formatPartName(p, locale)} (
                    {t('actions.stockLeft', { qty: p.stock_qty })})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="form-row two-col">
            <label>
              {t('actions.woSummaryLabel')}
              <input
                value={woSummary}
                onChange={(e) => {
                  setWoSummaryDirty(true);
                  setWoSummary(e.target.value);
                }}
              />
            </label>
            <label>
              {t('actions.woQtyLabel')}
              <input
                type="number"
                min={0}
                max={10}
                value={partQty}
                onChange={(e) => setPartQty(parseInt(e.target.value, 10) || 0)}
              />
            </label>
          </div>
          <button
            type="button"
            className="btn-primary btn-xs full-w"
            disabled={busy}
            onClick={() =>
              onDispatchOrder({
                target_line_id: 6,
                target_bus_id: 8,
                crew_id: crewId,
                part_id: partId,
                part_qty: partQty,
                priority: 'P1',
                summary: woSummary,
              })
            }
          >
            {t('actions.woSubmitBtn')}
          </button>
        </section>

        <section className={`action-card ${isV11 ? 'card-v11-active' : 'card-v11-locked'}`}>
          <h4>
            <BatteryCharging size={14} /> {t('actions.v2gTitle')}
          </h4>
          <p className="card-hint">
            {isV11 ? t('actions.v2gHintActive') : t('actions.v2gHintLocked')}
          </p>
          <div className="form-row two-col">
            <label>
              {t('actions.v2gHubLabel')}
              <select
                disabled={!isV11 || v2gHubs.length === 0}
                value={hubId}
                onChange={(e) => setHubId(e.target.value)}
              >
                {v2gHubs.map((h) => (
                  <option key={h.hub_id} value={h.hub_id}>
                    {h.hub_id} · {formatV2GHubName(h, locale)} (SOC {h.soc_percent}%)
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('actions.v2gMwLabel')}
              <input
                type="number"
                step={0.05}
                min={0.05}
                max={0.5}
                disabled={!isV11}
                value={v2gMw}
                onChange={(e) => setV2gMw(parseFloat(e.target.value) || 0.15)}
              />
            </label>
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn-primary btn-xs flex-1"
              disabled={busy || !isV11 || v2gHubs.length === 0}
              onClick={() => onV2GDischarge(hubId, v2gMw)}
            >
              {t('actions.v2gDispatchBtn')}
            </button>
            {isV11 && (
              <button
                type="button"
                className="btn-danger-outline btn-xs"
                disabled={busy}
                onClick={() => onV2GDischarge('HUB-SOUTH-03', 0.15)}
              >
                {t('actions.v2gLowSocBtn')}
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
