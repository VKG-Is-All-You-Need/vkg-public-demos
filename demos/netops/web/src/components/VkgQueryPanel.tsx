import { useState } from 'react';
import { isBrowserRuntime } from '../api';
import {
  BROWSER_CUSTOM_SPARQL_NOTICE,
  BROWSER_QUERY_MODE_LABEL,
} from '../engine/browserClient';
import type { VkgPreset, VkgQueryResult } from '../types';

const EXEC_PRESET_COPY: Record<string, { title: string; subtitle: string; schemasText: string }> = {
  'alarm-storm-root-cause': {
    title: '24 条告警风暴的唯一根因是什么？',
    subtitle: '跨监控、资产、工单三库实时收敛根因光路与疑似误变更',
    schemasText: '跨 3 库实时联查',
  },
  'tier1-sla-blast-radius': {
    title: '故障光路波及了哪些核心业务？',
    subtitle: '追踪受影响的核心业务切片、时延红线与流量占比',
    schemasText: '业务影响面分析',
  },
  'backup-path-capacity': {
    title: '哪条备用光路容量安全可切流？',
    subtitle: '核查全部备用光路当前负载与 85% 安全红线余量',
    schemasText: '备链容量核查',
  },
  'open-tickets-assets': {
    title: '未关闭 P1 故障单关联哪些资产与值班人？',
    subtitle: '打通故障单、受损业务、故障光路与责任值班团队',
    schemasText: '工单资产穿透',
  },
  'v11-rdma-gpu-slices': {
    title: '[新业务] 智算 RDMA GPU 训练切片保障状态',
    subtitle: '联查新接入的 H200 训练集群与原有光路，监控零丢包红线',
    schemasText: '智算 × 光网联查',
  },
};

interface Props {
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
  const [showIqPlan, setShowIqPlan] = useState(false);

  return (
    <div className="drawer-stack">
      <div className="drawer-section">
        <div className="section-heading">
          <span>跨系统一键业务提问</span>
          <span className={`pill ${activeVersion === 'v1.1' ? 'rdma' : 'accent'}`}>
            本体 {activeVersion}
          </span>
        </div>
        <p className="muted-note">
          原有资产、监控、工单系统数据不搬家——点击下方业务问题，实时跨库查询并在 3D 架构层动态还原关联链路。
        </p>

        <div className="preset-list">
          {presets.map((p) => {
            const copy = EXEC_PRESET_COPY[p.id];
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
                  <strong>{copy?.title ?? p.title}</strong>
                  <span className={`pill ${p.min_version === 'v1.1' ? 'rdma' : ''}`}>
                    {p.available ? (copy?.schemasText ?? p.schemas.join(' × ')) : '需上线 v1.1'}
                  </span>
                </div>
                <span className="muted-note">{copy?.subtitle ?? p.subtitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      {error && <div className="toast-banner danger">{error}</div>}

      <div className="drawer-section">
        <div className="section-heading">
          <span>实时业务查询结论</span>
          {result && (
            <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
              <span className="pill ok">{result.row_count} 条命中</span>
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
                        <td key={v}>{row[v] ?? '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="muted-note">
              当前业务处于健康基态，暂无匹配异常记录（可点击「AI 处置与红线」注入告警风暴演练）。
            </div>
          )
        ) : (
          <div className="muted-note">
            {loading ? '正在跨系统实时查询…' : '点击上方任意业务问题查看跨系统实时分析结论。'}
          </div>
        )}
      </div>

      {/* Collapsible Hardcore Technical Evidence (Default Collapsed for Executive Clarity) */}
      <details className="drawer-details tech-evidence">
        <summary>查看底层技术证据（SPARQL → SQL / Ontop IQ 计划 / 执行口径）</summary>
        <div className="tech-evidence-body">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="pill accent">
              {result?.query_mode ??
                (isBrowserRuntime
                  ? BROWSER_QUERY_MODE_LABEL
                  : '跨 Schema 虚拟查询 (Ontop 5.2.1 VKG)')}
            </span>
          </div>

          {result && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span className="muted-note">
                  {isBrowserRuntime ? (
                    <>Ontop 预编译多 Schema SQL（实时执行于 PGlite WASM）：</>
                  ) : (
                    <>
                      Ontop 5.2.1 <code>POST /ontop/reformulate</code> 原生多 Schema SQL：
                    </>
                  )}
                </span>
                <button
                  type="button"
                  className="btn btn-xs"
                  onClick={() => setShowIqPlan((v) => !v)}
                >
                  {showIqPlan ? '看原生 SQL' : '看 IQ 计划'}
                </button>
              </div>
              <pre className="code-block">
                {showIqPlan ? result.reformulated_iq : result.reformulated_sql}
              </pre>
            </>
          )}

          <span className="muted-note">
            {isBrowserRuntime ? '当前预置 SPARQL 透视（只读）：' : '只读 SELECT SPARQL 编辑器：'}
          </span>
          {isBrowserRuntime && (
            <div className="runtime-info-note">{BROWSER_CUSTOM_SPARQL_NOTICE}</div>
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
              {loading ? 'Ontop 改写执行中...' : '执行自定义 SPARQL'}
            </button>
          )}
        </div>
      </details>
    </div>
  );
}
