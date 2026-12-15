import React, { useEffect, useRef } from 'react';
import { useLocale } from '../i18n/useLocale';
import type { PlanView, QueryExecutionResult, Snapshot } from '../types';

interface Props {
  snapshot: Snapshot | null;
  planView: PlanView | null;
  activeQuery: QueryExecutionResult | null;
  theme: 'dark' | 'light';
  onFocusPoint: (cityX: number, cityY: number) => void;
}

export const Minimap: React.FC<Props> = ({
  snapshot,
  planView,
  activeQuery,
  theme,
  onFocusPoint,
}) => {
  const { t } = useLocale();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !snapshot) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cw = snapshot.world.width_m;
    const ch = snapshot.world.height_m;
    const sx = (x: number) => (x / cw) * w;
    const sy = (y: number) => h - (y / ch) * h;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = theme === 'dark' ? '#090c11' : '#f3f2ed';
    ctx.fillRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(18,20,23,0.07)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo((w * i) / 6, 0);
      ctx.lineTo((w * i) / 6, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, (h * i) / 6);
      ctx.lineTo(w, (h * i) / 6);
      ctx.stroke();
    }

    const isLight = theme === 'light';
    const cAccent = isLight ? '#0e7490' : '#49bbdd';
    const cAmber = isLight ? '#b45309' : '#e3bd73';
    const cDanger = isLight ? '#c82333' : '#f05252';
    const cOk = isLight ? '#15803d' : '#38c985';
    const cStorm = isLight ? '#6d28d9' : '#8b7cf6';
    const cFlood = isLight ? '#7e22ce' : '#a855f7';

    // Search radius ring if query has one
    const leak = snapshot.leaks[0];
    const radius = activeQuery?.spatial_focus?.radius_m;
    if (leak && radius) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(sx(leak.city_x), sy(leak.city_y), (radius / cw) * w, 0, Math.PI * 2);
      ctx.fillStyle =
        activeQuery.spatial_focus?.type === 'stormwater_overlay'
          ? isLight
            ? 'rgba(109,40,217,0.14)'
            : 'rgba(139,124,246,0.14)'
          : isLight
            ? 'rgba(14,116,144,0.14)'
            : 'rgba(73,187,221,0.13)';
      ctx.fill();
      ctx.strokeStyle =
        activeQuery.spatial_focus?.type === 'stormwater_overlay' ? cStorm : cAccent;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    // Pipes
    for (const p of snapshot.pipes) {
      ctx.beginPath();
      ctx.moveTo(sx(p.from_x), sy(p.from_y));
      ctx.lineTo(sx(p.to_x), sy(p.to_y));
      ctx.strokeStyle =
        p.status === 'BURST'
          ? cDanger
          : p.status === 'CLOSED'
            ? '#64748b'
            : p.is_low_pressure_risk
              ? cAmber
              : cAccent;
      ctx.lineWidth = p.pipe_class === 'trunk' ? 2.4 : 1.5;
      ctx.stroke();
    }

    // Facilities
    for (const f of snapshot.facilities) {
      const fx = sx(f.city_x);
      const fy = sy(f.city_y);
      ctx.fillStyle =
        f.facility_type === 'hospital'
          ? isLight
            ? '#0284c7'
            : '#38bdf8'
          : f.facility_type === 'fire_hydrant'
            ? isLight
              ? '#c2410c'
              : '#fb923c'
            : f.facility_type === 'water_plant'
              ? cAmber
              : f.facility_type === 'school'
                ? cOk
                : isLight
                  ? '#94a3b8'
                  : '#475569';
      ctx.fillRect(fx - 3.5, fy - 3.5, 7, 7);
    }

    // Evolved v1.1 stormwater drains
    for (const d of snapshot.drains) {
      ctx.beginPath();
      ctx.arc(sx(d.city_x), sy(d.city_y), 3.4, 0, Math.PI * 2);
      ctx.fillStyle = d.water_level_cm >= d.flood_risk_threshold_cm ? cFlood : cStorm;
      ctx.fill();
    }

    // Repair crews
    for (const c of snapshot.crews) {
      ctx.beginPath();
      ctx.arc(sx(c.city_x), sy(c.city_y), 3, 0, Math.PI * 2);
      ctx.fillStyle = c.status === 'DISPATCHED' ? cAmber : cOk;
      ctx.fill();
    }

    // Active burst marker
    if (leak) {
      ctx.beginPath();
      ctx.arc(sx(leak.city_x), sy(leak.city_y), 5.2, 0, Math.PI * 2);
      ctx.fillStyle = leak.status === 'ACTIVE' ? cDanger : cOk;
      ctx.fill();
    }

    // Camera frustum indicator
    if (planView) {
      const cx = Math.min(w - 8, Math.max(8, sx(planView.x)));
      const cy = Math.min(h - 8, Math.max(8, sy(planView.y)));
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(planView.angle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-10, -20);
      ctx.lineTo(10, -20);
      ctx.closePath();
      ctx.fillStyle = isLight ? 'rgba(14, 116, 144, 0.24)' : 'rgba(73, 187, 221, 0.28)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = cAccent;
      ctx.fill();
      ctx.restore();
    }
  }, [snapshot, planView, activeQuery, theme]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !snapshot) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = 1 - (e.clientY - rect.top) / rect.height;
    onFocusPoint(nx * snapshot.world.width_m, ny * snapshot.world.height_m);
  };

  return (
    <figure className="planbox" aria-label={t('minimap.aria')}>
      <canvas
        ref={canvasRef}
        data-geo-plan=""
        width={260}
        height={196}
        onClick={handleClick}
        title={t('minimap.title')}
      />
      <figcaption>
        <span>{t('minimap.captionLeft')}</span>
        <span>{t('minimap.captionRight')}</span>
      </figcaption>
    </figure>
  );
};
