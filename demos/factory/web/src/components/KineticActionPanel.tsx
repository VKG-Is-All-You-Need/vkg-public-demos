import { useState } from 'react';
import { IS_STATIC_BROWSER_MODE } from '../api';
import {
  formatCustomerName,
  formatKineticSummary,
  formatOrderStatus,
  formatPartName,
  formatShaclViolationMessage,
  formatTechnicianName,
} from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type {
  FactoryAsset,
  KineticActionResult,
  MaintenanceWorkOrder,
  ProductionOrder,
  SparePart,
  Technician,
} from '../types';

interface Props {
  assets: FactoryAsset[];
  orders: ProductionOrder[];
  parts: SparePart[];
  technicians: Technician[];
  workOrders: MaintenanceWorkOrder[];
  busy: boolean;
  lastResult: KineticActionResult | null;
  onInjectShock: () => void;
  onRecklessStop: () => void;
  onCompliantClosedLoop: () => void;
  onRunAction: (
    endpoint: 'schedule-maintenance' | 'reroute-order' | 'reserve-part',
    payload: Record<string, unknown>,
  ) => void;
  onOpenAudit: () => void;
}

export function KineticActionPanel({
  assets,
  orders,
  parts,
  technicians,
  workOrders,
  busy,
  lastResult,
  onInjectShock,
  onRecklessStop,
  onCompliantClosedLoop,
  onRunAction,
  onOpenAudit,
}: Props) {
  const { locale, t } = useLocale();

  const [maintAsset, setMaintAsset] = useState('CNC-02');
  const [maintTech, setMaintTech] = useState('TECH-01');
  const [maintPart, setMaintPart] = useState('BRG-7014C-P4');
  const [maintQty, setMaintQty] = useState(1);
  const [maintDur, setMaintDur] = useState(6);

  const [rerouteOrder, setRerouteOrder] = useState('ORD-2026-8801');
  const [rerouteTarget, setRerouteTarget] = useState('WELD-01');

  const [resPart, setResPart] = useState('BRG-7014C-P4');
  const [resQty, setResQty] = useState(1);

  const kineticSummary = lastResult ? formatKineticSummary(lastResult, locale) : null;

  return (
    <div className="kinetic-panel">
      {/* Executive 4-Step Guided Action Strip */}
      <div className="scenario-strip">
        <div className="scenario-strip-label">{t('kinetic.stripTitle')}</div>
        <div className="scenario-strip-btns">
          <button
            type="button"
            className="btn-danger btn-sm"
            data-tour-target="action-inject-shock"
            disabled={busy}
            onClick={onInjectShock}
          >
            {t('kinetic.btnShock')}
          </button>
          <button
            type="button"
            className="btn-warn btn-sm"
            data-tour-target="action-reckless-stop"
            disabled={busy}
            onClick={onRecklessStop}
          >
            {t('kinetic.btnReckless')}
          </button>
          <button
            type="button"
            className="btn-ok btn-sm"
            data-tour-target="action-compliant-closed-loop"
            disabled={busy}
            onClick={onCompliantClosedLoop}
          >
            {t('kinetic.btnCompliant')}
          </button>
          <div className="scenario-sub-row">
            <button
              type="button"
              className="btn-primary btn-xs"
              data-tour-target="action-reroute-order"
              disabled={busy}
              onClick={() =>
                onRunAction('reroute-order', {
                  order_id: 'ORD-2026-8801',
                  target_asset_id: 'WELD-01',
                })
              }
            >
              {t('kinetic.btnStepReroute')}
            </button>
            <button
              type="button"
              className="btn-ghost btn-xs"
              data-tour-target="action-schedule-maintenance"
              disabled={busy}
              onClick={() =>
                onRunAction('schedule-maintenance', {
                  asset_id: 'CNC-02',
                  technician_id: 'TECH-01',
                  part_sku: 'BRG-7014C-P4',
                  part_qty: 1,
                  window_start_h: 2,
                  window_duration_h: 6,
                  action_type: 'SPINDLE_BEARING_REPLACEMENT',
                })
              }
            >
              {t('kinetic.btnStepMaint')}
            </button>
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm"
            data-tour-target="action-open-audit"
            onClick={onOpenAudit}
          >
            {t('kinetic.btnOpenAudit')}
          </button>
        </div>
      </div>

      {/* Plain-Language Guardrail Decision Banner */}
      {lastResult && (
        <div className={`shacl-report-card ${lastResult.ok ? 'is-pass' : 'is-blocked'}`}>
          <div className="shacl-report-head">
            <strong>
              {lastResult.ok
                ? t('kinetic.verdictPass')
                : t('kinetic.verdictBlocked', { count: lastResult.violations.length })}
            </strong>
          </div>

          {kineticSummary && <p className="shacl-summary">{kineticSummary}</p>}

          {!lastResult.ok && lastResult.violations.length > 0 && (
            <ul className="violation-list">
              {lastResult.violations.map((v, idx) => (
                <li key={idx}>
                  <span className="viol-badge">{t('kinetic.violBadge')}</span>
                  <span className="viol-msg">{formatShaclViolationMessage(v, locale)}</span>
                </li>
              ))}
            </ul>
          )}

          <details className="tech-evidence tech-evidence-nested">
            <summary>
              {IS_STATIC_BROWSER_MODE
                ? t('kinetic.techEvidenceBrowser')
                : t('kinetic.techEvidenceHttp')}
            </summary>
            <div className="tech-evidence-body">
              <div className="tech-kv-row">
                <span>
                  {t('kinetic.techRuleVer')} <code>{lastResult.semantic_version}</code>
                </span>
                {lastResult.op_id && (
                  <span>
                    {t('kinetic.techOpId')} <code>{lastResult.op_id}</code>
                  </span>
                )}
                {lastResult.op_hash && (
                  <span>
                    SHA-256: <code>{lastResult.op_hash.slice(0, 14)}…</code>
                  </span>
                )}
              </div>
              {lastResult.violations.length > 0 && (
                <div className="evaluated-facts">
                  {t('kinetic.techConstraintPaths')}
                  <code>{lastResult.violations.map((v) => v.path).join(' | ')}</code>
                </div>
              )}
              <div className="evaluated-facts">
                <span>{t('kinetic.techForUpdateFacts')}</span>
                <code>{JSON.stringify(lastResult.evaluated_facts)}</code>
              </div>
            </div>
          </details>
        </div>
      )}

      {/* Live Business Status Tables */}
      <div className="state-tables-grid">
        <div className="mini-table-card">
          <h4>{t('kinetic.ordersTitle')}</h4>
          <div className="table-scroll">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>{t('kinetic.colOrder')}</th>
                  <th>{t('kinetic.colCustomer')}</th>
                  <th>{t('kinetic.colAsset')}</th>
                  <th>{t('kinetic.colPriority')}</th>
                  <th>{t('kinetic.colDue')}</th>
                  <th>{t('kinetic.colStatus')}</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.order_id}>
                    <td>
                      <code>{o.order_id}</code>
                    </td>
                    <td>{formatCustomerName(o, locale)}</td>
                    <td>
                      <code>{o.assigned_asset_id}</code>
                    </td>
                    <td>
                      <span className={`prio-tag prio-${o.priority.toLowerCase()}`}>
                        {o.priority}
                      </span>
                    </td>
                    <td>{o.due_in_hours}h</td>
                    <td>
                      <code>{formatOrderStatus(o.status, locale)}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mini-table-card">
          <h4>{t('kinetic.partsTitle', { count: workOrders.length })}</h4>
          <div className="table-scroll">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>{t('kinetic.colSku')}</th>
                  <th>{t('kinetic.colPartName')}</th>
                  <th>{t('kinetic.colStock')}</th>
                  <th>{t('kinetic.colBin')}</th>
                </tr>
              </thead>
              <tbody>
                {parts.map((p) => (
                  <tr key={p.part_sku}>
                    <td>
                      <code>{p.part_sku}</code>
                    </td>
                    <td>{formatPartName(p, locale)}</td>
                    <td className={p.available_qty <= 0 ? 'txt-danger' : ''}>
                      {p.stock_qty} / {p.reserved_qty} / <strong>{p.available_qty}</strong>
                    </td>
                    <td>
                      <code>{p.warehouse_bin}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Collapsible Custom Dispatch Forms (keep drawer clean for executives, open on demand) */}
      <details className="tech-evidence">
        <summary>{t('kinetic.formsSummary')}</summary>
        <div className="tech-evidence-body action-forms-grid">
          <form
            className="action-card"
            onSubmit={(e) => {
              e.preventDefault();
              onRunAction('schedule-maintenance', {
                asset_id: maintAsset,
                technician_id: maintTech,
                part_sku: maintPart,
                part_qty: maintQty,
                window_start_h: 2,
                window_duration_h: maintDur,
              });
            }}
          >
            <h4>{t('kinetic.formMaintTitle')}</h4>
            <div className="form-grid">
              <label>
                <span>{t('kinetic.fieldTargetAsset')}</span>
                <select value={maintAsset} onChange={(e) => setMaintAsset(e.target.value)}>
                  {assets.map((a) => (
                    <option key={a.asset_id} value={a.asset_id}>
                      {a.asset_id} ({a.asset_type} · RUL {a.rul_hours}h)
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t('kinetic.fieldTech')}</span>
                <select value={maintTech} onChange={(e) => setMaintTech(e.target.value)}>
                  {technicians.map((tech) => (
                    <option key={tech.technician_id} value={tech.technician_id}>
                      {tech.technician_id} {formatTechnicianName(tech, locale)} [
                      {tech.certified_asset_types}]
                      {tech.available ? '' : t('kinetic.techOffShift')}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t('kinetic.fieldPart')}</span>
                <select value={maintPart} onChange={(e) => setMaintPart(e.target.value)}>
                  {parts.map((p) => (
                    <option key={p.part_sku} value={p.part_sku}>
                      {p.part_sku} (
                      {t('kinetic.partAvail', {
                        avail: p.available_qty,
                        stock: p.stock_qty,
                      })}
                      )
                    </option>
                  ))}
                </select>
              </label>
              <div className="form-row-2">
                <label>
                  <span>{t('kinetic.fieldQty')}</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={maintQty}
                    onChange={(e) => setMaintQty(Number(e.target.value))}
                  />
                </label>
                <label>
                  <span>{t('kinetic.fieldDuration')}</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={maintDur}
                    onChange={(e) => setMaintDur(Number(e.target.value))}
                  />
                </label>
              </div>
            </div>
            <button type="submit" className="btn-primary btn-sm" disabled={busy}>
              {t('kinetic.btnSubmitMaint')}
            </button>
          </form>

          <form
            className="action-card"
            onSubmit={(e) => {
              e.preventDefault();
              onRunAction('reroute-order', {
                order_id: rerouteOrder,
                target_asset_id: rerouteTarget,
              });
            }}
          >
            <h4>{t('kinetic.formRerouteTitle')}</h4>
            <div className="form-grid">
              <label>
                <span>{t('kinetic.fieldOrder')}</span>
                <select value={rerouteOrder} onChange={(e) => setRerouteOrder(e.target.value)}>
                  {orders.map((o) => (
                    <option key={o.order_id} value={o.order_id}>
                      {o.order_id} · {formatCustomerName(o, locale)} (
                      {t('kinetic.currentAsset', { asset: o.assigned_asset_id })})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t('kinetic.fieldTargetHost')}</span>
                <select value={rerouteTarget} onChange={(e) => setRerouteTarget(e.target.value)}>
                  {assets.map((a) => (
                    <option key={a.asset_id} value={a.asset_id}>
                      {a.asset_id} ({a.line_id} · RUL {a.rul_hours}h
                      {a.backup_capable ? t('kinetic.backupCapable') : ''})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button type="submit" className="btn-primary btn-sm" disabled={busy}>
              {t('kinetic.btnSubmitReroute')}
            </button>

            <hr className="card-divider" />

            <h4>{t('kinetic.formReserveTitle')}</h4>
            <div className="form-row-2">
              <label>
                <span>{t('kinetic.fieldPartSku')}</span>
                <select value={resPart} onChange={(e) => setResPart(e.target.value)}>
                  {parts.map((p) => (
                    <option key={p.part_sku} value={p.part_sku}>
                      {p.part_sku} ({t('kinetic.partLeft', { avail: p.available_qty })})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t('kinetic.fieldReserveQty')}</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={resQty}
                  onChange={(e) => setResQty(Number(e.target.value))}
                />
              </label>
            </div>
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={busy}
              onClick={() => onRunAction('reserve-part', { part_sku: resPart, qty: resQty })}
            >
              {t('kinetic.btnSubmitReserve')}
            </button>
          </form>
        </div>
      </details>
    </div>
  );
}
