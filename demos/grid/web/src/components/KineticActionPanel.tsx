import { useState } from 'react';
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
  const isBrowserMode = runtimeMode === 'browser';
  const [tieId, setTieId] = useState(32);
  const [shedBusId, setShedBusId] = useState(24);
  const [shedMw, setShedMw] = useState(0.35);
  const [crewId, setCrewId] = useState('CREW-A1');
  const [partId, setPartId] = useState('PART-CB10');
  const [partQty, setPartQty] = useState(1);
  const [woSummary, setWoSummary] = useState('主干线 L06 跳闸紧急更换真空断路器');
  const [hubId, setHubId] = useState('HUB-HOSP-01');
  const [v2gMw, setV2gMw] = useState(0.35);

  const tieLines = snapshot?.lines.filter((l) => l.is_tie_switch) ?? [];
  const isV11 = snapshot?.semantic_version === 'v1.1';
  const v2gHubs = snapshot?.v2g_hubs ?? [];

  return (
    <div className="drawer-pane">
      {/* 一键红线对比演练（直观对比交互区） */}
      <section className="quick-demo-card">
        <div className="quick-demo-head">
          <span className="strip-label">AI 安全红线现场演练</span>
          <span className="pill-neutral">红线版本 {snapshot?.semantic_version ?? 'v1.0'}</span>
        </div>
        <p className="card-hint">
          {isBrowserMode
            ? '由浏览器极坐标交流潮流求解器（Newton-Raphson）实算预演，经 shacl-engine 事务内护栏校验：违规当场回滚零写入，合规原子生效并留痕。'
            : '每条指令先做物理潮流预演再过红线校验：违规当场回滚零写入，合规原子生效并留痕。'}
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
            <span>危险试探：合环 TIE-35</span>
          </button>
          <button
            type="button"
            className="btn-success-outline btn-xs"
            data-tour-target="action-tie32"
            disabled={busy}
            onClick={() => onSwitchTie(32, true)}
          >
            <ShieldCheck size={13} />
            <span>合规转供：合环 TIE-32</span>
          </button>
          <button
            type="button"
            className="btn-danger-outline btn-xs"
            data-tour-target="action-shed-b08"
            disabled={busy}
            onClick={() => onShedLoad(8, 0.05)}
          >
            <ShieldAlert size={13} />
            <span>禁止操作：切医院 B08</span>
          </button>
          <button
            type="button"
            className="btn-success-outline btn-xs"
            data-tour-target="action-shed-b24"
            disabled={busy}
            onClick={() => onShedLoad(24, 0.35)}
          >
            <ShieldCheck size={13} />
            <span>合规削峰：切冷链 B24</span>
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
                    ? '安全红线核验通过 · 指令已生效'
                    : '安全红线硬拦截 · 业务库零误改'}
                </div>
                <div className="shacl-status-sub">
                  目标：{lastResult.target}
                  {lastResult.prov && ` · 追溯号 ${lastResult.prov.op_id}`}
                </div>
              </div>
            </div>
            <span className={`status-pill ${lastResult.committed ? 'pill-emerald' : 'pill-red'}`}>
              {lastResult.committed ? '已生效' : '已拦截'}
            </span>
          </div>

          <p className="shacl-msg">{lastResult.message}</p>

          {!lastResult.committed && lastResult.shacl_report.violations.length > 0 && (
            <ul className="violation-list">
              {lastResult.shacl_report.violations.map((v, idx) => (
                <li key={idx}>
                  <span className="viol-msg">{v.message}</span>
                  {v.value !== null && <code className="viol-val">预演实测: {v.value}</code>}
                </li>
              ))}
            </ul>
          )}

          <details className="tech-evidence compact-evidence">
            <summary>
              <ChevronRight size={12} className="tech-chevron" />
              <span>
                {isBrowserMode
                  ? '查看底层技术证据（shacl-engine 校验报告与浏览器极坐标交流潮流求解器）'
                  : '查看底层技术证据（PySHACL 校验报告与潮流指标）'}
              </span>
            </summary>
            <div className="tech-evidence-body">
              <div className="card-hint">
                校验文件：<code>{lastResult.shacl_report.shapes_file}</code> · 违例数：
                <strong>{lastResult.shacl_report.violation_count}</strong>
                {isBrowserMode && ' · 浏览器极坐标交流潮流求解器（Newton-Raphson）'}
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
          <Activity size={14} /> 突发险情模拟与复位
        </h4>
        <div className="form-row">
          <select
            value={selectedFault}
            onChange={(e) => onSelectedFaultChange(e.target.value)}
            aria-label="选择演练险情"
          >
            {faultScenarios.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.name}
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
            <span>注入演练故障</span>
          </button>
          <button
            type="button"
            className="btn-secondary btn-xs"
            data-tour-target="action-reset-baseline"
            disabled={busy}
            onClick={onResetBaseline}
          >
            <RotateCcw size={12} />
            <span>恢复正常稳态</span>
          </button>
        </div>
      </section>

      {/* 精细化受控执行表单 */}
      <div className="actions-stack">
        <section className="action-card">
          <h4>
            <Zap size={14} /> 联络开关转供
          </h4>
          <p className="card-hint">红线：线路最高负载 ≤ 85%、重点单位电压 ≥ 0.93 p.u.。</p>
          <div className="form-row">
            <select value={tieId} onChange={(e) => setTieId(Number(e.target.value))}>
              {tieLines.map((l) => (
                <option key={l.line_id} value={l.line_id}>
                  {l.name} [{l.is_closed ? '合位' : '常开'}]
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
              预演并批准合闸
            </button>
            <button
              type="button"
              className="btn-secondary btn-xs"
              disabled={busy}
              onClick={() => onSwitchTie(tieId, false)}
            >
              断开开关
            </button>
          </div>
        </section>

        <section className="action-card">
          <h4>
            <ShieldCheck size={14} /> 有序削峰减载
          </h4>
          <p className="card-hint">红线：严禁切医院/数据中心等一级保电客户。</p>
          <div className="form-row two-col">
            <label>
              目标节点
              <select value={shedBusId} onChange={(e) => setShedBusId(Number(e.target.value))}>
                {(snapshot?.buses ?? [])
                  .filter((b) => b.load_tier > 0)
                  .map((b) => (
                    <option key={b.bus_id} value={b.bus_id}>
                      B{String(b.bus_id).padStart(2, '0')} {b.customer_name} (T{b.load_tier})
                    </option>
                  ))}
              </select>
            </label>
            <label>
              削减 (MW)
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
            提交红线核验并执行
          </button>
        </section>

        <section className="action-card">
          <h4>
            <Wrench size={14} /> 派发抢修工单
          </h4>
          <p className="card-hint">红线：抢修班组必须在岗空闲，且备件库存充足。</p>
          <div className="form-row two-col">
            <label>
              抢修班组
              <select value={crewId} onChange={(e) => setCrewId(e.target.value)}>
                {(snapshot?.crews ?? []).map((c) => (
                  <option key={c.crew_id} value={c.crew_id}>
                    {c.crew_id} {c.name} ({c.on_duty && c.available ? '空闲' : '不可用'})
                  </option>
                ))}
              </select>
            </label>
            <label>
              领用备品
              <select value={partId} onChange={(e) => setPartId(e.target.value)}>
                {(snapshot?.spare_parts ?? []).map((p) => (
                  <option key={p.part_id} value={p.part_id}>
                    {p.part_id} (余 {p.stock_qty})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="form-row two-col">
            <label>
              工单摘要
              <input value={woSummary} onChange={(e) => setWoSummary(e.target.value)} />
            </label>
            <label>
              数量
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
            核验班组备件并派工
          </button>
        </section>

        <section className={`action-card ${isV11 ? 'card-v11-active' : 'card-v11-locked'}`}>
          <h4>
            <BatteryCharging size={14} /> [v1.1] V2G 反向放电保电
          </h4>
          <p className="card-hint">
            {isV11
              ? '防过放红线已激活：要求电池电量 SOC ≥ 20%（14% 低电量站点将被拦截）。'
              : '请先在「动态扩展」完成 v1.1 热上线以激活此新业务动作。'}
          </p>
          <div className="form-row two-col">
            <label>
              V2G 站点
              <select
                disabled={!isV11 || v2gHubs.length === 0}
                value={hubId}
                onChange={(e) => setHubId(e.target.value)}
              >
                {v2gHubs.map((h) => (
                  <option key={h.hub_id} value={h.hub_id}>
                    {h.hub_id} (SOC {h.soc_percent}%)
                  </option>
                ))}
              </select>
            </label>
            <label>
              放电 (MW)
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
              启动反向放电
            </button>
            {isV11 && (
              <button
                type="button"
                className="btn-danger-outline btn-xs"
                disabled={busy}
                onClick={() => onV2GDischarge('HUB-SOUTH-03', 0.15)}
              >
                测低电量拦截
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
