import { useState } from 'react';
import type { FactoryMessageKey } from '../i18n/dict';
import {
  formatAssetName,
  formatRiskLabel,
  formatSubmodelElementValue,
} from '../i18n/domain';
import { useLocale } from '../i18n/useLocale';
import type { AssetTelemetryResponse, FactoryAsset } from '../types';
import { TelemetryChart } from './TelemetryChart';

interface Props {
  asset: FactoryAsset | null;
  telemetry: AssetTelemetryResponse | null;
  theme: 'dark' | 'light';
  loading: boolean;
  onClose: () => void;
}

export function AssetInspector({ asset, telemetry, theme, loading, onClose }: Props) {
  const { locale, t } = useLocale();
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
    <aside
      className="floating-detail-card"
      data-tour-hide=""
      aria-label={t('inspector.ariaLabel')}
    >
      <div className="detail-card-head">
        <div className="detail-kicker-row">
          <span className="detail-kicker">
            {asset.line_id} · {asset.station_code}
          </span>
          <span className={`risk-badge risk-${riskCls}`}>
            {formatRiskLabel(asset.risk_level, asset.status, locale)}
          </span>
        </div>
        <button
          type="button"
          className="detail-close-btn"
          onClick={onClose}
          aria-label={t('inspector.closeAria')}
        >
          ×
        </button>
      </div>

      <h3 className="detail-title">{formatAssetName(asset, locale)}</h3>
      <div className="inspector-aas-id" title={asset.aas_id}>
        {t('inspector.manufacturerLabel')}
        {asset.manufacturer}
        {t('inspector.archiveLabel')}
        <code>{asset.aas_file_name}</code>
      </div>

      <div className="inspector-metrics">
        <div className="im-box">
          <span>{t('inspector.metricRul')}</span>
          <strong
            className={
              asset.rul_hours < 24 ? 'txt-danger' : asset.rul_hours < 90 ? 'txt-warn' : 'txt-ok'
            }
          >
            {asset.rul_hours.toFixed(1)} h
          </strong>
        </div>
        <div className="im-box">
          <span>{t('inspector.metricVib')}</span>
          <strong className={asset.spindle_vib_rms_mms >= 7.5 ? 'txt-danger' : ''}>
            {asset.spindle_vib_rms_mms.toFixed(2)} mm/s
          </strong>
        </div>
        <div className="im-box">
          <span>{t('inspector.metricTemp')}</span>
          <strong className={asset.stator_temp_c >= 90 ? 'txt-danger' : ''}>
            {asset.stator_temp_c.toFixed(1)} °C
          </strong>
        </div>
        <div className="im-box">
          <span>{t('inspector.metricHealth')}</span>
          <strong>{asset.health_index.toFixed(1)}%</strong>
        </div>
      </div>

      {/* Live Multi-Track Canvas Telemetry Chart */}
      <div className="inspector-section">
        <div className="section-mini-title">
          <span>{t('inspector.trendTitle')}</span>
          {loading && <span className="muted-tiny">{t('inspector.refreshing')}</span>}
        </div>
        <TelemetryChart series={telemetry?.series ?? []} theme={theme} />
      </div>

      {/* Collapsible BaSyx IEC 63278 AAS v3 Submodels */}
      <details className="tech-evidence">
        <summary>{t('inspector.techEvidenceSummary')}</summary>
        <div className="tech-evidence-body aas-section">
          <div className="sm-tabs">
            {submodelKeys.map((k) => {
              const smKey = `inspector.sm.${k}` as FactoryMessageKey;
              const translatedSm = t(smKey);
              return (
                <button
                  key={k}
                  type="button"
                  className={`sm-tab ${currentSmKey === k ? 'is-active' : ''} ${k === 'CarbonFootprintSubmodel' ? 'is-v11' : ''}`}
                  onClick={() => setActiveSm(k)}
                >
                  {translatedSm !== smKey ? translatedSm : k}
                </button>
              );
            })}
          </div>
          <div className="sm-props">
            {elements.map((el) => (
              <div key={el.id_short} className="sm-prop-row">
                <div className="sm-prop-key">
                  <code>{el.id_short}</code>
                  {el.description && <small>{el.description}</small>}
                </div>
                <div className="sm-prop-val">
                  <strong>
                    {formatSubmodelElementValue(
                      asset.asset_id,
                      el.id_short,
                      el.element_value,
                      locale,
                    )}
                  </strong>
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
