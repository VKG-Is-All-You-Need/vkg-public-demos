import { useState } from 'react';
import { IS_STATIC_BROWSER_MODE } from '../api';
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
  const [maintAsset, setMaintAsset] = useState('CNC-02');
  const [maintTech, setMaintTech] = useState('TECH-01');
  const [maintPart, setMaintPart] = useState('BRG-7014C-P4');
  const [maintQty, setMaintQty] = useState(1);
  const [maintDur, setMaintDur] = useState(6);

  const [rerouteOrder, setRerouteOrder] = useState('ORD-2026-8801');
  const [rerouteTarget, setRerouteTarget] = useState('WELD-01');

  const [resPart, setResPart] = useState('BRG-7014C-P4');
  const [resQty, setResQty] = useState(1);

  return (
    <div className="kinetic-panel">
      {/* Executive 4-Step Guided Action Strip */}
      <div className="scenario-strip">
        <div className="scenario-strip-label">一键实测：安全红线拦截与合规处置闭环</div>
        <div className="scenario-strip-btns">
          <button
            type="button"
            className="btn-danger btn-sm"
            data-tour-target="action-inject-shock"
            disabled={busy}
            onClick={onInjectShock}
          >
            ① 模拟 CNC-02 主轴轴承突发退化
          </button>
          <button
            type="button"
            className="btn-warn btn-sm"
            data-tour-target="action-reckless-stop"
            disabled={busy}
            onClick={onRecklessStop}
          >
            ② 试探违规直接停机（撞交期 + 无资质 + 零备件）
          </button>
          <button
            type="button"
            className="btn-ok btn-sm"
            data-tour-target="action-compliant-closed-loop"
            disabled={busy}
            onClick={onCompliantClosedLoop}
          >
            ③ 一键合规处置：急单转产产线 2 + 锁轴承排维保 CNC-02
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
              分步：仅转产急单 → WELD-01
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
              分步：仅锁轴承排维保 CNC-02
            </button>
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm"
            data-tour-target="action-open-audit"
            onClick={onOpenAudit}
          >
            前往「操作追溯」查看留痕与一键撤回 →
          </button>
        </div>
      </div>

      {/* Plain-Language Guardrail Decision Banner */}
      {lastResult && (
        <div className={`shacl-report-card ${lastResult.ok ? 'is-pass' : 'is-blocked'}`}>
          <div className="shacl-report-head">
            <strong>
              {lastResult.ok
                ? '✓ 安全红线全部通过，已原子写入生产系统'
                : `✕ 安全红线强制拦截（发现 ${lastResult.violations.length} 项违规，原业务库零变动）`}
            </strong>
          </div>

          {lastResult.summary && <p className="shacl-summary">{lastResult.summary}</p>}

          {!lastResult.ok && lastResult.violations.length > 0 && (
            <ul className="violation-list">
              {lastResult.violations.map((v, idx) => (
                <li key={idx}>
                  <span className="viol-badge">红线</span>
                  <span className="viol-msg">{v.message}</span>
                </li>
              ))}
            </ul>
          )}

          <details className="tech-evidence tech-evidence-nested">
            <summary>
              {IS_STATIC_BROWSER_MODE
                ? '查看底层技术证据（W3C SHACL shacl-engine 约束报告与 PGlite 事务快照）'
                : '查看底层技术证据（PySHACL 约束报告与事务快照）'}
            </summary>
            <div className="tech-evidence-body">
              <div className="tech-kv-row">
                <span>规则版本: <code>{lastResult.semantic_version}</code></span>
                {lastResult.op_id && <span>操作号: <code>{lastResult.op_id}</code></span>}
                {lastResult.op_hash && (
                  <span>SHA-256: <code>{lastResult.op_hash.slice(0, 14)}…</code></span>
                )}
              </div>
              {lastResult.violations.length > 0 && (
                <div className="evaluated-facts">
                  约束路径：
                  <code>{lastResult.violations.map((v) => v.path).join(' | ')}</code>
                </div>
              )}
              <div className="evaluated-facts">
                <span>事务内 `FOR UPDATE` 实测不变量：</span>
                <code>{JSON.stringify(lastResult.evaluated_facts)}</code>
              </div>
            </div>
          </details>
        </div>
      )}

      {/* Live Business Status Tables */}
      <div className="state-tables-grid">
        <div className="mini-table-card">
          <h4>在制客户交付订单</h4>
          <div className="table-scroll">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>订单</th>
                  <th>客户</th>
                  <th>承接机台</th>
                  <th>优先级</th>
                  <th>死线</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.order_id}>
                    <td><code>{o.order_id}</code></td>
                    <td>{o.customer_name}</td>
                    <td><code>{o.assigned_asset_id}</code></td>
                    <td>
                      <span className={`prio-tag prio-${o.priority.toLowerCase()}`}>
                        {o.priority}
                      </span>
                    </td>
                    <td>{o.due_in_hours}h</td>
                    <td><code>{o.status}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mini-table-card">
          <h4>关键备件实时库存（已排维保 {workOrders.length} 单）</h4>
          <div className="table-scroll">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>备件号</th>
                  <th>名称</th>
                  <th>在库/锁定/可用</th>
                  <th>库位</th>
                </tr>
              </thead>
              <tbody>
                {parts.map((p) => (
                  <tr key={p.part_sku}>
                    <td><code>{p.part_sku}</code></td>
                    <td>{p.part_name}</td>
                    <td className={p.available_qty <= 0 ? 'txt-danger' : ''}>
                      {p.stock_qty} / {p.reserved_qty} / <strong>{p.available_qty}</strong>
                    </td>
                    <td><code>{p.warehouse_bin}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Collapsible Custom Dispatch Forms (keep drawer clean for executives, open on demand) */}
      <details className="tech-evidence">
        <summary>展开手动自定义排产 / 维保 / 锁件表单</summary>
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
            <h4>自定义维保排单与备件锁定</h4>
            <div className="form-grid">
              <label>
                <span>目标设备</span>
                <select value={maintAsset} onChange={(e) => setMaintAsset(e.target.value)}>
                  {assets.map((a) => (
                    <option key={a.asset_id} value={a.asset_id}>
                      {a.asset_id} ({a.asset_type} · RUL {a.rul_hours}h)
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>维修技师</span>
                <select value={maintTech} onChange={(e) => setMaintTech(e.target.value)}>
                  {technicians.map((t) => (
                    <option key={t.technician_id} value={t.technician_id}>
                      {t.technician_id} {t.full_name} [{t.certified_asset_types}]
                      {t.available ? '' : ' (离班)'}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>更换备件</span>
                <select value={maintPart} onChange={(e) => setMaintPart(e.target.value)}>
                  {parts.map((p) => (
                    <option key={p.part_sku} value={p.part_sku}>
                      {p.part_sku} (可用 {p.available_qty}/{p.stock_qty})
                    </option>
                  ))}
                </select>
              </label>
              <div className="form-row-2">
                <label>
                  <span>数量</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={maintQty}
                    onChange={(e) => setMaintQty(Number(e.target.value))}
                  />
                </label>
                <label>
                  <span>窗口时长 (h)</span>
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
              提交安全红线校验并排单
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
            <h4>高优订单柔性改派</h4>
            <div className="form-grid">
              <label>
                <span>交付订单</span>
                <select value={rerouteOrder} onChange={(e) => setRerouteOrder(e.target.value)}>
                  {orders.map((o) => (
                    <option key={o.order_id} value={o.order_id}>
                      {o.order_id} · {o.customer_name} (当前 {o.assigned_asset_id})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>承接机台</span>
                <select value={rerouteTarget} onChange={(e) => setRerouteTarget(e.target.value)}>
                  {assets.map((a) => (
                    <option key={a.asset_id} value={a.asset_id}>
                      {a.asset_id} ({a.line_id} · RUL {a.rul_hours}h
                      {a.backup_capable ? ' · 认证备用' : ''})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button type="submit" className="btn-primary btn-sm" disabled={busy}>
              执行转产校验
            </button>

            <hr className="card-divider" />

            <h4>备件独立预占</h4>
            <div className="form-row-2">
              <label>
                <span>备件号</span>
                <select value={resPart} onChange={(e) => setResPart(e.target.value)}>
                  {parts.map((p) => (
                    <option key={p.part_sku} value={p.part_sku}>
                      {p.part_sku} (余 {p.available_qty})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>锁定数量</span>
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
              仅预占库存备件
            </button>
          </form>
        </div>
      </details>
    </div>
  );
}
