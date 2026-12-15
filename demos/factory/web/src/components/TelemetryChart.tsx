/**
 * Multi-track HTML5 Canvas telemetry chart inspired by VKG-Is-All-You-Need @ 9b4614b
 * (`src/scripts/turbine/chart.ts`). Plots Spindle Vibration RMS, Stator Winding Temp,
 * and Remaining Useful Life (RUL) with threshold bands, shock markers, hover crosshair,
 * and automatic Dark/Light theme + zh/en locale updates.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from '../i18n/useLocale';
import type { TelemetryPoint } from '../types';

interface Props {
  series: TelemetryPoint[];
  theme: 'dark' | 'light';
}

interface TrackDef {
  label: string;
  unit: string;
  key: 'spindle_vib_rms_mms' | 'stator_temp_c' | 'rul_hours';
  colorVar: string;
  threshold: number;
  thresholdLabel: string;
  belowIsBad?: boolean;
  minVal: number;
  maxVal: number;
}

export function TelemetryChart({ series, theme }: Props) {
  const { locale, t } = useLocale();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const tracks = useMemo<TrackDef[]>(
    () => [
      {
        label: t('chart.trackVibLabel'),
        unit: 'mm/s',
        key: 'spindle_vib_rms_mms',
        colorVar: '--accent',
        threshold: 7.5,
        thresholdLabel: t('chart.trackVibThreshold'),
        minVal: 0,
        maxVal: 11,
      },
      {
        label: t('chart.trackTempLabel'),
        unit: '°C',
        key: 'stator_temp_c',
        colorVar: '--warn',
        threshold: 90,
        thresholdLabel: t('chart.trackTempThreshold'),
        minVal: 30,
        maxVal: 108,
      },
      {
        label: t('chart.trackRulLabel'),
        unit: 'h',
        key: 'rul_hours',
        colorVar: '--ok',
        threshold: 24,
        thresholdLabel: t('chart.trackRulThreshold'),
        belowIsBad: true,
        minVal: 0,
        maxVal: 340,
      },
    ],
    [t],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const draw = () => {
      const rect = wrap.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = rect.width;
      const h = rect.height;
      ctx.clearRect(0, 0, w, h);

      const css = getComputedStyle(document.documentElement);
      const v = (n: string) => css.getPropertyValue(n).trim();
      const ink = v('--ink') || '#eceae4';
      const muted = v('--muted') || '#959ba3';
      const line = v('--line') || 'rgba(255,255,255,0.08)';
      const danger = v('--danger') || '#f05d5e';
      const mono = v('--font-mono') || 'monospace';

      if (series.length === 0) return;

      const pad = { left: 42, right: 12, top: 18, bottom: 18 };
      const gap = 20;
      const trackH = (h - pad.top - pad.bottom - gap * (tracks.length - 1)) / tracks.length;
      const plotW = Math.max(10, w - pad.left - pad.right);
      const xAt = (i: number) =>
        pad.left + (i / Math.max(1, series.length - 1)) * plotW;

      tracks.forEach((tr, ti) => {
        const top = pad.top + ti * (trackH + gap);
        const vals = series.map((pt) => Number(pt[tr.key]));
        const dynMax = Math.max(tr.maxVal, ...vals) * 1.05;
        const dynMin = Math.min(tr.minVal, ...vals);
        const span = Math.max(1, dynMax - dynMin);
        const yAt = (val: number) => top + trackH - ((val - dynMin) / span) * trackH;

        // Track background & grid
        ctx.strokeStyle = line;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad.left, top);
        ctx.lineTo(w - pad.right, top);
        ctx.moveTo(pad.left, top + trackH);
        ctx.lineTo(w - pad.right, top + trackH);
        ctx.stroke();

        // Threshold line
        const thY = yAt(tr.threshold);
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = danger;
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.moveTo(pad.left, thY);
        ctx.lineTo(w - pad.right, thY);
        ctx.stroke();
        ctx.restore();

        // Track title + latest readout
        const latest = vals[vals.length - 1];
        const breached = tr.belowIsBad ? latest <= tr.threshold : latest >= tr.threshold;
        const strokeColor = breached ? danger : v(tr.colorVar) || ink;

        ctx.font = `600 10.5px ${mono}`;
        ctx.fillStyle = muted;
        ctx.textAlign = 'left';
        ctx.fillText(tr.label, pad.left, top - 5);

        ctx.textAlign = 'right';
        ctx.fillStyle = strokeColor;
        ctx.fillText(`${latest.toFixed(1)} ${tr.unit} (${tr.thresholdLabel})`, w - pad.right, top - 5);

        // Y-axis ticks
        ctx.fillStyle = muted;
        ctx.font = `10px ${mono}`;
        ctx.fillText(dynMax.toFixed(0), pad.left - 5, top + 8);
        ctx.fillText(dynMin.toFixed(0), pad.left - 5, top + trackH);

        // Curve path
        ctx.beginPath();
        series.forEach((pt, idx) => {
          const x = xAt(idx);
          const y = yAt(Number(pt[tr.key]));
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.9;
        ctx.stroke();

        // Highlight anomaly points
        series.forEach((pt, idx) => {
          const val = Number(pt[tr.key]);
          const isBad = tr.belowIsBad ? val <= tr.threshold : val >= tr.threshold;
          if (!isBad) return;
          ctx.fillStyle = danger;
          ctx.beginPath();
          ctx.arc(xAt(idx), yAt(val), 2.7, 0, Math.PI * 2);
          ctx.fill();
        });

        // Hover crosshair dot
        if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < series.length) {
          const hx = xAt(hoverIdx);
          const hy = yAt(Number(series[hoverIdx][tr.key]));
          ctx.strokeStyle = muted;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(hx, top);
          ctx.lineTo(hx, top + trackH);
          ctx.stroke();

          ctx.fillStyle = strokeColor;
          ctx.beginPath();
          ctx.arc(hx, hy, 3.6, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [series, theme, hoverIdx, tracks, locale]);

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || series.length === 0) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const relX = (e.clientX - rect.left - 42) / Math.max(1, rect.width - 54);
    const idx = Math.round(Math.max(0, Math.min(1, relX)) * (series.length - 1));
    setHoverIdx(idx);
  };

  const hovered = hoverIdx !== null ? series[hoverIdx] : null;

  return (
    <div className="telemetry-chart-shell">
      <div className="telemetry-chart-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          onPointerMove={handleMove}
          onPointerLeave={() => setHoverIdx(null)}
        />
      </div>
      <div className="telemetry-chart-foot">
        {hovered ? (
          <span>
            {t('chart.hoverReadout', {
              step: hovered.step_index,
              vib: hovered.spindle_vib_rms_mms,
              temp: hovered.stator_temp_c,
              load: hovered.load_pct,
              rul: hovered.rul_hours,
            })}
          </span>
        ) : (
          <span>{t('chart.footDefault', { count: series.length })}</span>
        )}
      </div>
    </div>
  );
}
