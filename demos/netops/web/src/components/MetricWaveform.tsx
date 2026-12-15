import { useEffect, useRef } from 'react';
import { useLocale } from '../i18n/useLocale';
import type { MetricSample } from '../types';

interface Props {
  samples: MetricSample[];
  title: string;
  theme?: 'dark' | 'light';
}

export function MetricWaveform({ samples, title, theme = 'light' }: Props) {
  const { t } = useLocale();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const emptyText = t('stage.waveformEmpty');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth || 280;
    const height = canvas.clientHeight || 118;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.scale(dpr, dpr);

    const isLight = theme === 'light';
    const bgColor = isLight ? '#f4f7fa' : '#0a0d12';
    const gridColor = isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255,255,255,0.07)';
    const mutedColor = isLight ? '#5b6675' : '#8b949e';
    const titleColor = isLight ? '#1e293b' : '#c8ccd1';
    const cyanColor = isLight ? '#0e7490' : '#49bbdd';
    const amberColor = isLight ? '#b45309' : '#e3bd73';
    const redColor = isLight ? '#c82333' : '#f05a5b';

    // Clear telemetry plot background
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);

    // Grid lines
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const y = (height / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    if (samples.length < 2) {
      ctx.fillStyle = mutedColor;
      ctx.font = '11px monospace';
      ctx.fillText(emptyText, 12, height / 2);
      return;
    }

    const padX = 8;
    const padTop = 20;
    const padBot = 16;
    const plotW = width - padX * 2;
    const plotH = height - padTop - padBot;

    const drawSeries = (values: number[], minVal: number, maxVal: number, color: string) => {
      const range = Math.max(0.001, maxVal - minVal);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      values.forEach((v, i) => {
        const x = padX + (i / (values.length - 1)) * plotW;
        const norm = Math.max(0, Math.min(1, (v - minVal) / range));
        const y = padTop + (1 - norm) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    };

    const latencies = samples.map((s) => Number(s.p99_latency_ms));
    const opticals = samples.map((s) => Number(s.optical_rx_dbm));
    const utils = samples.map((s) => Number(s.utilization_pct));

    const maxLat = Math.max(25, ...latencies);
    drawSeries(utils, 0, 100, cyanColor); // Utilization % (cyan)
    drawSeries(opticals, -20, 0, amberColor); // Optical Rx dBm (amber)
    drawSeries(latencies, 0, maxLat, redColor); // P99 Latency ms (red)

    const latest = samples[samples.length - 1];
    ctx.font = '10px monospace';
    ctx.fillStyle = titleColor;
    ctx.fillText(title.slice(0, 26), 8, 13);

    ctx.fillStyle = cyanColor;
    ctx.fillText(`Util ${latest.utilization_pct.toFixed(1)}%`, 8, height - 4);
    ctx.fillStyle = amberColor;
    ctx.fillText(`Rx ${latest.optical_rx_dbm.toFixed(1)}dBm`, 96, height - 4);
    ctx.fillStyle = redColor;
    ctx.fillText(`P99 ${latest.p99_latency_ms.toFixed(1)}ms`, 192, height - 4);
  }, [samples, title, emptyText, theme]);

  return <canvas ref={canvasRef} className="waveform-canvas" />;
}
