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
import type { EvolutionStatus } from '../types';

interface Props {
  evolution: EvolutionStatus | null;
  runtimeMode?: RuntimeMode;
  busy: boolean;
  switchingTarget: string | null;
  lastSwitchSeconds: number | null;
  message: string | null;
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

  return (
    <div className="drawer-pane">
      <div className="drawer-pane-head">
        <div>
          <span className="strip-label">新业务在线热扩展（V2G 充电站）</span>
          <p className="card-hint">
            自动识别新设备表并在线切换查询层，原有业务库零重启、零改造。
          </p>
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
                ? `正在本地 PGlite 事务内原子切换语义目录至 ${switchingTarget}…`
                : `原业务库继续服务，查询层正在切换至 ${switchingTarget}…`}
            </strong>
            <span>
              {isBrowserMode
                ? `已耗时 ${elapsedSec.toFixed(1)} 秒（预编译改写 + 本地多 Schema 实时查询 · PGlite WASM）`
                : `已耗时 ${elapsedSec.toFixed(1)} 秒（原有数据库容器与数据卷零重启）`}
            </span>
          </div>
        </div>
      )}

      {/* 4 步业务语言流水线 */}
      <div className="evo-steps-stack">
        <div className={`evo-step ${sourceInjected ? 'is-done' : ''}`}>
          <div className="evo-step-head">
            <span className="evo-num">1</span>
            <h4>园区接入 V2G 新设备表</h4>
            {sourceInjected && <CheckCircle2 size={14} className="txt-emerald" />}
          </div>
          <p>在独立业务库写入 3 座光储充 V2G 双向充电站（含 1 座低电量测试站）。</p>
          <button
            type="button"
            className="btn-primary btn-xs full-w"
            data-tour-target="evolve-inject"
            disabled={busy}
            onClick={onInjectSource}
          >
            <Database size={13} />
            <span>{sourceInjected ? '重新同步 V2G 新业务表' : '写入 V2G 新业务数据'}</span>
          </button>
        </div>

        <div className={`evo-step ${v11Generated ? 'is-done' : ''}`}>
          <div className="evo-step-head">
            <span className="evo-num">2</span>
            <h4>AI 自动识别新表结构</h4>
            {v11Generated && <CheckCircle2 size={14} className="txt-emerald" />}
          </div>
          <p>自动扫描新表字段，生成可审阅的 v1.1 扩展规则与安全红线草案。</p>
          <button
            type="button"
            className="btn-primary btn-xs full-w"
            data-tour-target="evolve-discover"
            disabled={busy || !sourceInjected}
            onClick={onDiscover}
          >
            <Search size={13} />
            <span>自动识别字段并生成 v1.1 草案</span>
          </button>
        </div>

        <div className={`evo-step ${v11Validated ? 'is-done' : ''}`}>
          <div className="evo-step-head">
            <span className="evo-num">3</span>
            <h4>自动安全门禁校验</h4>
            {v11Validated && <CheckCircle2 size={14} className="txt-emerald" />}
          </div>
          <p>自动验证语义映射完整性与防过放红线（SOC ≥ 20%），通过才放行上线。</p>
          <button
            type="button"
            className="btn-primary btn-xs full-w"
            data-tour-target="evolve-validate"
            disabled={busy || !v11Generated}
            onClick={onValidate}
          >
            <ShieldCheck size={13} />
            <span>执行自动门禁预检</span>
          </button>
        </div>

        <div className={`evo-step ${isV11Active ? 'is-done' : ''}`}>
          <div className="evo-step-head">
            <span className="evo-num">4</span>
            <h4>批准一键热上线 / 安全回退</h4>
            {isV11Active && <CheckCircle2 size={14} className="txt-emerald" />}
          </div>
          <p>原业务库继续服务不中断，3D 架构层实时长出绿色 V2G 源柱与新概念。</p>
          <div className="btn-row">
            <button
              type="button"
              className="btn-success btn-xs flex-1"
              data-tour-target="evolve-apply-v11"
              disabled={busy || !v11Validated || isV11Active}
              onClick={onApplyV11}
            >
              <RefreshCw size={13} />
              <span>批准热上线 v1.1</span>
            </button>
            <button
              type="button"
              className="btn-warn-outline btn-xs"
              data-tour-target="evolve-rollback-v10"
              disabled={busy || !isV11Active}
              onClick={onRollbackV10}
            >
              <RotateCcw size={13} />
              <span>安全切回 v1.0</span>
            </button>
          </div>
        </div>
      </div>

      {message && (
        <div className="alert-banner alert-success evo-banner">
          <span>
            {message}
            {lastSwitchSeconds !== null && `（本次实测耗时 ${lastSwitchSeconds.toFixed(1)} 秒）`}
          </span>
          {isV11Active && (
            <button type="button" className="btn-ghost btn-xs" onClick={onJumpToV2GQuery}>
              立即盘点 3 座 V2G 站点 →
            </button>
          )}
        </div>
      )}
      {error && <div className="alert-banner alert-danger">{error}</div>}

      {/* 默认收起的技术证据折叠块（metadata / ontop validate / pyshacl / TTL Diff） */}
      <details className="tech-evidence">
        <summary>
          <ChevronRight size={13} className="tech-chevron" />
          <span>查看底层技术证据（元数据实查 / 门禁报告 / 本体 Diff）</span>
        </summary>
        <div className="tech-evidence-body">
          {v11Record?.validation && (
            <div className="evo-card">
              <h5>
                <GitBranch size={13} /> v1.1 门禁校验（
                {v11Record.validation.passed ? 'PASSED' : 'FAILED'}）
              </h5>
              <div className="val-badges">
                <span
                  className={`status-pill ${
                    v11Record.validation.ontop_validate.passed ? 'pill-emerald' : 'pill-red'
                  }`}
                >
                  {isBrowserMode ? 'Ontop 5.5.0 预编译+探针: ' : 'ontop validate: '}
                  {v11Record.validation.ontop_validate.passed ? 'PASS' : 'FAIL'}
                </span>
                <span
                  className={`status-pill ${
                    v11Record.validation.pyshacl_samples.valid_sample_conforms
                      ? 'pill-emerald'
                      : 'pill-red'
                  }`}
                >
                  {isBrowserMode ? 'shacl-engine SOC=78% 通过' : 'SOC=78% 通过'}
                </span>
                <span
                  className={`status-pill ${
                    v11Record.validation.pyshacl_samples.low_soc_sample_rejected
                      ? 'pill-emerald'
                      : 'pill-red'
                  }`}
                >
                  {isBrowserMode ? 'shacl-engine SOC=14% 拦截' : 'SOC=14% 拦截'}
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
                <FileDiff size={13} /> Diff (v1.0 → v1.1)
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
              <p className="muted-note">
                请先执行步骤 2 生成不可变候选目录 <code>semantic/v1.1/</code> 后审阅 Diff。
              </p>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
