import { useState } from 'react';
import type { AssetTelemetryResponse, FactoryAsset } from '../types';
import { TelemetryChart } from './TelemetryChart';

interface Props {
  asset: FactoryAsset | null;
  telemetry: AssetTelemetryResponse | null;
  theme: 'dark' | 'light';
  loading: boolean;
  onClose: () => void;
}

const SUBMODEL_LABELS: Record<string, string> = {
  DigitalNameplate: '数字铭牌',
  TechnicalData: '技术参数',
  MaintenanceSubmodel: '维保模型',
  OperationalData: '运行遥测',
  CarbonFootprintSubmodel: 'ESG碳足迹',
};

export function AssetInspector({ asset, telemetry, theme, loading, onClose }: Props) {
  const [activeSm, setActiveSm] = useState<string>('DigitalNameplate');

  if (!asset) return null;

  const submodelKeys = Object.keys(telemetry?.submodels ?? {});
  const currentSmKey = submodelKeys.includes(activeSm)
    ? activeSm
    : (submodelKeys[0] ?? 'DigitalNameplate');
  const elements = telemetry?.submodels?.[currentSmKey] ?? [];
  const riskCls =
    asset.status === 'MAINTENANCE_SCHEDULED'
      ? 'mitigated'
      : asset.risk_level.toLowerCase();

  return (
    <aside className="floating-detail-card" data-tour-hide="" aria-label="设备实时工况与档案">
      <div className="detail-card-head">
        <div className="detail-kicker-row">
          <span className="detail-kicker">
            {asset.line_id} · {asset.station_code}
          </span>
          <span className={`risk-badge risk-${riskCls}`}>
            {asset.status === 'MAINTENANCE_SCHEDULED' ? '维保已排' : asset.risk_level}
          </span>
        </div>
        <button
          type="button"
          className="detail-close-btn"
          onClick={onClose}
          aria-label="关闭设备详情卡"
        >
          ×
        </button>
      </div>

      <h3 className="detail-title">{asset.asset_name}</h3>
      <div className="inspector-aas-id" title={asset.aas_id}>
        制造商：{asset.manufacturer} · 档案 <code>{asset.aas_file_name}</code>
      </div>

      <div className="inspector-metrics">
        <div className="im-box">
          <span>预测剩余寿命</span>
          <strong
            className={
              asset.rul_hours < 24 ? 'txt-danger' : asset.rul_hours < 90 ? 'txt-warn' : 'txt-ok'
            }
          >
            {asset.rul_hours.toFixed(1)} h
          </strong>
        </div>
        <div className="im-box">
          <span>主轴振动</span>
          <strong className={asset.spindle_vib_rms_mms >= 7.5 ? 'txt-danger' : ''}>
            {asset.spindle_vib_rms_mms.toFixed(2)} mm/s
          </strong>
        </div>
        <div className="im-box">
          <span>绕组温度</span>
          <strong className={asset.stator_temp_c >= 90 ? 'txt-danger' : ''}>
            {asset.stator_temp_c.toFixed(1)} °C
          </strong>
        </div>
        <div className="im-box">
          <span>综合健康度</span>
          <strong>{asset.health_index.toFixed(1)}%</strong>
        </div>
      </div>

      {/* Live Multi-Track Canvas Telemetry Chart */}
      <div className="inspector-section">
        <div className="section-mini-title">
          <span>实时退化趋势（振动 / 温度 / 剩余寿命）</span>
          {loading && <span className="muted-tiny">刷新中…</span>}
        </div>
        <TelemetryChart series={telemetry?.series ?? []} theme={theme} />
      </div>

      {/* Collapsible BaSyx IEC 63278 AAS v3 Submodels */}
      <details className="tech-evidence">
        <summary>查看底层技术证据（BaSyx IEC 63278 AAS 子模型原文）</summary>
        <div className="tech-evidence-body aas-section">
          <div className="sm-tabs">
            {submodelKeys.map((k) => (
              <button
                key={k}
                type="button"
                className={`sm-tab ${currentSmKey === k ? 'is-active' : ''} ${k === 'CarbonFootprintSubmodel' ? 'is-v11' : ''}`}
                onClick={() => setActiveSm(k)}
              >
                {SUBMODEL_LABELS[k] ?? k}
              </button>
            ))}
          </div>
          <div className="sm-props">
            {elements.map((el) => (
              <div key={el.id_short} className="sm-prop-row">
                <div className="sm-prop-key">
                  <code>{el.id_short}</code>
                  {el.description && <small>{el.description}</small>}
                </div>
                <div className="sm-prop-val">
                  <strong>{el.element_value}</strong>
                  {el.unit && <span> {el.unit}</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      </details>
    </aside>
  );
}
