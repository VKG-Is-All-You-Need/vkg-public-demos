import { ARCH_COPY, DIAGRAM_HEIGHT, DIAGRAM_WIDTH } from './copy.mjs';

function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function estimateTextWidth(text, fontSize, weight = 500) {
  const str = String(text ?? '');
  const boldFactor = weight >= 700 ? 1.04 : 1.0;
  let units = 0;
  for (const ch of str) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x2e80) {
      units += 1.02;
    } else if (ch === ' ') {
      units += 0.28;
    } else if ('·.:,|!iIlj1()[]'.includes(ch)) {
      units += 0.34;
    } else if ('mwMW@'.includes(ch)) {
      units += 0.84;
    } else if (ch >= 'A' && ch <= 'Z') {
      units += 0.68;
    } else if (ch >= '0' && ch <= '9') {
      units += 0.58;
    } else {
      units += 0.54;
    }
  }
  return units * fontSize * boldFactor;
}

function iconSvg(kind, x, y, size = 17, color = '#1E5FA8') {
  const s = size / 20;
  const wrap = (inner) => `<g transform="translate(${x}, ${y}) scale(${s.toFixed(4)})">${inner}</g>`;
  switch (kind) {
    case 'emblem':
      return `<g transform="translate(${x}, ${y}) scale(${(size / 36).toFixed(4)})">
        <path d="M18 4L31 11L18 18L5 11L18 4Z" fill="#7DD3FC" fill-opacity="0.35" stroke="#E0F2FE" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M5 18L18 25L31 18" fill="none" stroke="#86EFAC" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M5 25L18 32L31 25" fill="none" stroke="#FDE68A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="18" cy="11" r="2.6" fill="#FFFFFF"/>
      </g>`;
    case 'db':
      return `<g transform="translate(${x}, ${y}) scale(${(size / 24).toFixed(4)})">
        <ellipse cx="12" cy="5.5" rx="8" ry="3" fill="#DCEBFA" stroke="${color}" stroke-width="2"/>
        <path d="M4 5.5v6.5c0 1.7 3.6 3 8 3s8-1.3 8-3V5.5M4 12v6.5c0 1.7 3.6 3 8 3s8-1.3 8-3V12" fill="none" stroke="${color}" stroke-width="2"/>
      </g>`;
    case 'graphZone':
      return `<g transform="translate(${x}, ${y}) scale(${(size / 24).toFixed(4)})">
        <circle cx="12" cy="5.5" r="3" fill="#D7F0DF" stroke="${color}" stroke-width="2"/>
        <circle cx="5.5" cy="18" r="3" fill="#D7F0DF" stroke="${color}" stroke-width="2"/>
        <circle cx="18.5" cy="18" r="3" fill="#D7F0DF" stroke="${color}" stroke-width="2"/>
        <path d="M10.4 8.2L7 15.2M13.6 8.2L17 15.2M8.8 18h6.4" fill="none" stroke="${color}" stroke-width="1.9"/>
      </g>`;
    case 'cube':
      return `<g transform="translate(${x}, ${y}) scale(${(size / 24).toFixed(4)})">
        <path d="M12 3L21 8v8l-9 5-9-5V8l9-5z" fill="#E2E8F0" stroke="${color}" stroke-width="1.9" stroke-linejoin="round"/>
        <path d="M12 13L21 8M12 13L3 8M12 13v8" fill="none" stroke="${color}" stroke-width="1.7"/>
      </g>`;
    case 'stacks':
      return wrap(`
        <rect x="2.5" y="3" width="15" height="4.2" rx="1.4" fill="#93C5FD" stroke="#1E5FA8" stroke-width="1.5"/>
        <rect x="2.5" y="8.5" width="15" height="4.2" rx="1.4" fill="#DBEAFE" stroke="#1E5FA8" stroke-width="1.5"/>
        <rect x="2.5" y="14" width="15" height="3.8" rx="1.4" fill="#EFF6FF" stroke="#1E5FA8" stroke-width="1.5"/>
      `);
    case 'table':
      return `<g transform="translate(${x}, ${y}) scale(${(size / 18).toFixed(4)})">
        <rect x="2" y="2.5" width="14" height="13" rx="2" fill="none" stroke="#1E5FA8" stroke-width="1.6"/>
        <path d="M2 7h14M7 7v8.5" fill="none" stroke="#1E5FA8" stroke-width="1.4"/>
      </g>`;
    case 'wave':
      return `<g transform="translate(${x}, ${y}) scale(${(size / 18).toFixed(4)})">
        <path d="M2 12l3.5-4 3 3 4-6 3.5 4.5" fill="none" stroke="#1E5FA8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </g>`;
    case 'pin':
      return `<g transform="translate(${x}, ${y}) scale(${(size / 18).toFixed(4)})">
        <path d="M9 2.5C6.2 2.5 4 4.7 4 7.5c0 3.7 5 8 5 8s5-4.3 5-8c0-2.8-2.2-5-5-5z" fill="none" stroke="#1E5FA8" stroke-width="1.6"/>
        <circle cx="9" cy="7.5" r="1.8" fill="#1E5FA8"/>
      </g>`;
    case 'access':
      return wrap(`
        <path d="M3 6h6l2 4-2 4H3M11 10h6M14 7l3 3-3 3" fill="none" stroke="#1E5FA8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      `);
    case 'triGraph':
      return wrap(`
        <circle cx="10" cy="4.5" r="2.5" fill="none" stroke="#237A3B" stroke-width="1.7"/>
        <circle cx="4.5" cy="14.5" r="2.5" fill="none" stroke="#237A3B" stroke-width="1.7"/>
        <circle cx="15.5" cy="14.5" r="2.5" fill="none" stroke="#237A3B" stroke-width="1.7"/>
        <path d="M8.7 6.8L5.8 12.2M11.3 6.8L14.2 12.2M7.2 14.5h5.6" fill="none" stroke="#237A3B" stroke-width="1.5"/>
      `);
    case 'braces':
      return wrap(`
        <path d="M6.5 3.5c-1.5 0-2 1-2 2.5v2.2c0 1-.8 1.5-1.5 1.8.7.3 1.5.8 1.5 1.8V14c0 1.5.5 2.5 2 2.5M13.5 3.5c1.5 0 2 1 2 2.5v2.2c0 1 .8 1.5 1.5 1.8-.7.3-1.5.8-1.5 1.8V14c0 1.5-.5 2.5-2 2.5" fill="none" stroke="#237A3B" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M8 10h4M10 8v4" fill="none" stroke="#237A3B" stroke-width="1.7" stroke-linecap="round"/>
      `);
    case 'shield':
      return wrap(`
        <path d="M10 2.2L16.5 5v4.6c0 4.2-2.8 7.2-6.5 8.2-3.7-1-6.5-4-6.5-8.2V5L10 2.2z" fill="#FEE2E2" stroke="#C53030" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M7.5 10l1.8 1.8 3.5-3.6" fill="none" stroke="#C53030" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      `);
    case 'sparkle':
      return wrap(`
        <path d="M10 2.5l1.8 4.8L16.5 9l-4.7 1.7L10 15.5l-1.8-4.8L3.5 9l4.7-1.7L10 2.5z" fill="#FDE68A" stroke="#C27803" stroke-width="1.6" stroke-linejoin="round"/>
      `);
    case 'agent':
      return wrap(`
        <rect x="3" y="5.5" width="14" height="10.5" rx="3" fill="#F1F5F9" stroke="#334155" stroke-width="1.6"/>
        <path d="M10 5.5V3M8 3h4" fill="none" stroke="#334155" stroke-width="1.6" stroke-linecap="round"/>
        <circle cx="7.5" cy="10.5" r="1.3" fill="#237A3B"/>
        <circle cx="12.5" cy="10.5" r="1.3" fill="#237A3B"/>
        <path d="M7.5 13.5h5" fill="none" stroke="#334155" stroke-width="1.4" stroke-linecap="round"/>
      `);
    case 'hexCheck':
      return wrap(`
        <path d="M10 2.5L17 6.5v7L10 17.5 3 13.5v-7L10 2.5z" fill="#DCFCE7" stroke="#237A3B" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M7.3 10.2l1.8 1.8 3.6-3.7" fill="none" stroke="#237A3B" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
      `);
    case 'audit':
      return wrap(`
        <circle cx="4.5" cy="10" r="2.5" fill="#E2E8F0" stroke="#334155" stroke-width="1.6"/>
        <circle cx="10" cy="10" r="2.5" fill="#DCFCE7" stroke="#237A3B" stroke-width="1.6"/>
        <circle cx="15.5" cy="10" r="2.5" fill="#FDE8E8" stroke="#C53030" stroke-width="1.6"/>
        <path d="M7 10h.5M12.5 10h.5" fill="none" stroke="#334155" stroke-width="1.8"/>
      `);
    case 'quad':
      return wrap(`
        <rect x="2" y="2" width="7" height="7" rx="1.5" fill="#1E5FA8"/>
        <rect x="11" y="2" width="7" height="7" rx="1.5" fill="#237A3B"/>
        <rect x="2" y="11" width="7" height="7" rx="1.5" fill="#C27803"/>
        <rect x="11" y="11" width="7" height="7" rx="1.5" fill="#334155"/>
      `);
    default:
      return '';
  }
}

const TONE_PALETTE = {
  blue: { border: '#1E5FA8', text: '#13467D', pillBg: '#DCEBFA', pillText: '#164B85', icoBg: '#E3EFFC', fill: '#FFFFFF', badge: '#1E5FA8', fwBorder: '#2B6CB0', fwText: '#1A497A', fwNum: '#1E5FA8' },
  green: { border: '#237A3B', text: '#165B2A', pillBg: '#D7F0DF', pillText: '#185B2A', icoBg: '#E2F4E8', fill: '#FFFFFF', badge: '#237A3B', fwBorder: '#2F855A', fwText: '#1B5E20', fwNum: '#237A3B' },
  red: { border: '#C53030', text: '#9B2C2C', pillBg: '#FDE8E8', pillText: '#9B2C2C', icoBg: '#FDE7E7', fill: '#FFF5F5', badge: '#C53030', fwBorder: '#C53030', fwText: '#9B2C2C', fwNum: '#C53030' },
  amber: { border: '#C27803', text: '#8A5300', pillBg: '#FFF8E6', pillText: '#8A5300', icoBg: '#FDECC2', fill: '#FFFBF0', badge: '#C27803', fwBorder: '#C27803', fwText: '#7C4A03', fwNum: '#C27803' },
  slate: { border: '#334155', text: '#121A24', pillBg: '#E2E8F0', pillText: '#2D3748', icoBg: '#E8EDF4', fill: '#FFFFFF', badge: '#334155' },
};

function renderCardShell({ x, y, w, h, tone = 'slate', title, icon, badge, badgeTone, titleSize = 18, badgeFontSize = 13.5 }) {
  const pal = TONE_PALETTE[tone] || TONE_PALETTE.slate;
  const bPal = badgeTone ? TONE_PALETTE[badgeTone] : pal;
  const out = [];
  out.push(`<rect x="${x}" y="${y + 2.5}" width="${w}" height="${h}" rx="12" fill="#0F172A" fill-opacity="0.06"/>`);
  out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${pal.fill}" stroke="${pal.border}" stroke-width="2"/>`);
  out.push(`<rect x="${x + 15}" y="${y + 13}" width="28" height="28" rx="7" fill="${pal.icoBg}"/>`);
  out.push(iconSvg(icon, x + 20.5, y + 18.5, 17));
  out.push(
    `<text data-card-title="1" x="${x + 50}" y="${y + 33}" font-size="${titleSize}" font-weight="800" fill="${pal.text}">${esc(title)}</text>`,
  );
  if (badge) {
    const bw = Math.max(62, Math.round(estimateTextWidth(badge, badgeFontSize, 800) + 18));
    const bx = x + w - 14 - bw;
    out.push(`<rect data-card-badge="1" x="${bx}" y="${y + 15}" width="${bw}" height="24" rx="12" fill="${bPal.badge}"/>`);
    out.push(
      `<text x="${bx + bw / 2}" y="${y + 31.5}" text-anchor="middle" font-size="${badgeFontSize}" font-weight="800" fill="#FFFFFF">${esc(badge)}</text>`,
    );
  }
  return out.join('\n');
}

function renderEdgePill(cx, cy, label, tone = 'slate', fontSize = 13.5) {
  const styles = {
    slate: { bg: '#FAF8F2', border: '#475569', text: '#1E293B' },
    blue: { bg: '#EDF4FC', border: '#1E5FA8', text: '#13467D' },
    green: { bg: '#EEF9F1', border: '#237A3B', text: '#165B2A' },
    amber: { bg: '#FFF8E6', border: '#C27803', text: '#8A5300' },
  };
  const st = styles[tone] || styles.slate;
  const pw = Math.round(estimateTextWidth(label, fontSize, 800) + 22);
  const ph = 26;
  const x = cx - pw / 2;
  const y = cy - ph / 2;
  return `<g>
    <rect x="${x}" y="${y}" width="${pw}" height="${ph}" rx="13" fill="${st.bg}" stroke="${st.border}" stroke-width="1.6"/>
    <text x="${cx}" y="${cy + fontSize * 0.36}" text-anchor="middle" font-size="${fontSize}" font-weight="800" fill="${st.text}">${esc(label)}</text>
  </g>`;
}

export function renderArchitectureSvg(locale, artDataUris) {
  const c = ARCH_COPY[locale];
  if (!c) {
    throw new Error(`Unsupported locale for SVG render: ${locale}`);
  }
  const isEn = locale === 'en';
  const bodySize = isEn ? 14.5 : 15.5;
  const cardTitleSize = isEn ? 15.5 : 18;
  const midCardTitleSize = isEn ? 14.5 : 18;
  const midBadgeSize = isEn ? 12 : 13.5;
  const wideCardTitleSize = isEn ? 17.5 : 18.5;

  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  const fontFamily = isEn
    ? "'Noto Sans', 'Noto Sans CJK SC', sans-serif"
    : "'Noto Sans CJK SC', 'Noto Sans', 'PingFang SC', 'Microsoft YaHei', sans-serif";
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${DIAGRAM_WIDTH} ${DIAGRAM_HEIGHT}" width="${DIAGRAM_WIDTH}" height="${DIAGRAM_HEIGHT}" font-family="${fontFamily}">`,
  );

  const demoCardW = 295.2;
  const demoGap = 14;
  const demoY = 994;
  const demoCardH = 304;
  const demoArtH = 158;

  out.push(`<defs>
    <radialGradient id="bg-mint" cx="90%" cy="8%" r="32%">
      <stop offset="0%" stop-color="#D7F0DF" stop-opacity="0.42"/>
      <stop offset="100%" stop-color="#D7F0DF" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="bg-blue" cx="8%" cy="58%" r="30%">
      <stop offset="0%" stop-color="#DCEBFA" stop-opacity="0.36"/>
      <stop offset="100%" stop-color="#DCEBFA" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="emblem-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#164B85"/>
      <stop offset="100%" stop-color="#1F7A4C"/>
    </linearGradient>
    <marker id="m-slate" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 1 1.2 L 8.8 5 L 1 8.8 z" fill="#334155"/>
    </marker>
    <marker id="m-slate-start" viewBox="0 0 10 10" refX="2" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 9 1.2 L 1.2 5 L 9 8.8 z" fill="#334155"/>
    </marker>
    <marker id="m-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 1 1.2 L 8.8 5 L 1 8.8 z" fill="#1E5FA8"/>
    </marker>
    <marker id="m-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 1 1.2 L 8.8 5 L 1 8.8 z" fill="#237A3B"/>
    </marker>
    <marker id="m-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 1 1.2 L 8.8 5 L 1 8.8 z" fill="#C27803"/>
    </marker>
    ${c.demosSection.cards
      .map((_, idx) => {
        const cx = 34 + idx * (demoCardW + demoGap);
        return `<clipPath id="clip-demo-${idx}">
      <path d="M ${(cx + 12).toFixed(1)} ${demoY} h ${(demoCardW - 24).toFixed(1)} a 12 12 0 0 1 12 12 v ${demoArtH - 12} h -${demoCardW.toFixed(1)} v -${demoArtH - 12} a 12 12 0 0 1 12 -12 z"/>
    </clipPath>`;
      })
      .join('\n    ')}
  </defs>`);

  // Background
  out.push(`<rect x="0" y="0" width="${DIAGRAM_WIDTH}" height="${DIAGRAM_HEIGHT}" fill="#FAF8F2"/>`);
  out.push(`<rect x="0" y="0" width="${DIAGRAM_WIDTH}" height="${DIAGRAM_HEIGHT}" fill="url(#bg-mint)"/>`);
  out.push(`<rect x="0" y="0" width="${DIAGRAM_WIDTH}" height="${DIAGRAM_HEIGHT}" fill="url(#bg-blue)"/>`);

  // ---------- 1. Header ----------
  out.push(`<rect x="34" y="30" width="56" height="56" rx="14" fill="#164B85" fill-opacity="0.20"/>`);
  out.push(`<rect x="34" y="26" width="56" height="56" rx="14" fill="url(#emblem-grad)"/>`);
  out.push(iconSvg('emblem', 45, 37, 34));
  out.push(
    `<text x="104" y="62" font-size="${c.titleSize}" font-weight="900" letter-spacing="${c.titleLetterSpacing}" fill="#121820">${esc(c.title)}</text>`,
  );
  out.push(
    `<text x="104" y="92" font-size="${c.subtitleSize}" font-weight="500" fill="#3D4A5C">${esc(c.subtitle)}</text>`,
  );

  const tagW = Math.round(estimateTextWidth(c.headerTag, 15, 700) + 32);
  const tagX = 1566 - tagW;
  out.push(`<rect x="${tagX}" y="48" width="${tagW}" height="36" rx="8" fill="#EFEBE0" stroke="#D8D1C0" stroke-width="1.5"/>`);
  out.push(
    `<text x="${tagX + tagW / 2}" y="71.5" text-anchor="middle" font-size="15" font-weight="700" fill="#4A5568">${esc(c.headerTag)}</text>`,
  );

  // ---------- 2. Five-Ring Operational Flywheel ----------
  out.push(`<rect x="34" y="114" width="1532" height="58" rx="12" fill="#F2EFE6" stroke="#D9D2C1" stroke-width="1.5"/>`);
  const fwFontSize = isEn ? 16.5 : 17.5;
  const fwWidths = c.flywheelRings.map((r) => Math.round(estimateTextWidth(r.label, fwFontSize, 800) + 58));
  const scopeW = Math.round(estimateTextWidth(c.flywheelScope, 15, 600));
  const fwTotalPillsW = fwWidths.reduce((a, b) => a + b, 0);
  const fwArrowSlot = isEn ? 58 : 34;
  const scopeLeft = 1566 - 18 - scopeW - 14;
  const availForRings = scopeLeft - (34 + 18);
  const totalArrowsWidth = fwArrowSlot * 5;
  const extraGap = Math.max(8, (availForRings - fwTotalPillsW - totalArrowsWidth) / 5);

  let cursorX = 34 + 18;
  c.flywheelRings.forEach((ring, idx) => {
    const pal = TONE_PALETTE[ring.tone];
    const pw = fwWidths[idx];
    const py = 124;
    const ph = 38;
    out.push(`<rect x="${cursorX.toFixed(1)}" y="${py}" width="${pw}" height="${ph}" rx="19" fill="#FFFFFF" stroke="${pal.fwBorder}" stroke-width="2"/>`);
    out.push(`<circle cx="${(cursorX + 24).toFixed(1)}" cy="${py + 19}" r="12" fill="${pal.fwNum}"/>`);
    out.push(`<text x="${(cursorX + 24).toFixed(1)}" y="${py + 24}" text-anchor="middle" font-size="14.5" font-weight="800" fill="#FFFFFF">${esc(ring.num)}</text>`);
    out.push(`<text x="${(cursorX + 43).toFixed(1)}" y="${py + 25}" font-size="${fwFontSize}" font-weight="800" fill="${pal.fwText}">${esc(ring.label)}</text>`);

    cursorX += pw + extraGap / 2;
    const ax = cursorX + fwArrowSlot / 2;
    if (idx < c.flywheelRings.length - 1) {
      out.push(`<path d="M ${(ax - 9).toFixed(1)} 143 H ${(ax + 7).toFixed(1)} M ${(ax + 2).toFixed(1)} 137.5 L ${(ax + 8.5).toFixed(1)} 143 L ${(ax + 2).toFixed(1)} 148.5" fill="none" stroke="#64748B" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`);
    } else {
      out.push(`<path d="M ${(ax + 4).toFixed(1)} 136 A 8 8 0 1 0 ${(ax + 8).toFixed(1)} 143" fill="none" stroke="#64748B" stroke-width="2.3" stroke-linecap="round"/>`);
      out.push(`<path d="M ${(ax + 0.5).toFixed(1)} 132.5 L ${(ax + 5.5).toFixed(1)} 136 L ${(ax + 1).toFixed(1)} 140" fill="none" stroke="#64748B" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    cursorX += fwArrowSlot + extraGap / 2;
  });

  const sepX = 1566 - 18 - scopeW - 14;
  out.push(`<line x1="${sepX}" y1="130" x2="${sepX}" y2="156" stroke="#CFC7B4" stroke-width="1.5"/>`);
  out.push(`<text x="${1566 - 18}" y="148.5" text-anchor="end" font-size="15" font-weight="600" fill="#526071">${esc(c.flywheelScope)}</text>`);

  // ---------- 3. Main 3-Zone Stage ----------
  const zY = 186;
  const zH = 706;
  const zVkg = { x: 34, w: 328, cx: 198 };
  const zDyn = { x: 450, w: 678, cx: 789 };
  const zApp = { x: 1214, w: 352, cx: 1390 };

  out.push(`<rect x="${zVkg.x}" y="${zY}" width="${zVkg.w}" height="${zH}" rx="14" fill="#F1F6FC" stroke="#B4CCE8" stroke-width="1.6"/>`);
  out.push(`<rect x="${zDyn.x}" y="${zY}" width="${zDyn.w}" height="${zH}" rx="14" fill="#F1F8F3" stroke="#B2D9BD" stroke-width="1.6"/>`);
  out.push(`<rect x="${zApp.x}" y="${zY}" width="${zApp.w}" height="${zH}" rx="14" fill="#F4F6F9" stroke="#CBD5E1" stroke-width="1.6"/>`);

  const renderZoneHeader = (z, title, pill, icon, pillTone) => {
    const pal = TONE_PALETTE[pillTone];
    const zoneTitleSize = isEn ? 18 : 20.5;
    out.push(iconSvg(icon, z.x + 16, zY + 13, 22, pal.border));
    out.push(`<text x="${z.x + 46}" y="${zY + 31}" font-size="${zoneTitleSize}" font-weight="900" fill="#141C26">${esc(title)}</text>`);
    const pw = Math.round(estimateTextWidth(pill, 14, 800) + 18);
    const px = z.x + z.w - 16 - pw;
    out.push(`<rect x="${px}" y="${zY + 12}" width="${pw}" height="26" rx="6" fill="${pal.pillBg}"/>`);
    out.push(`<text x="${px + pw / 2}" y="${zY + 29.5}" text-anchor="middle" font-size="14" font-weight="800" fill="${pal.pillText}">${esc(pill)}</text>`);
  };
  renderZoneHeader(zVkg, c.zones.vkg.title, c.zones.vkg.pill, 'db', 'blue');
  renderZoneHeader(zDyn, c.zones.dyn.title, c.zones.dyn.pill, 'graphZone', 'green');
  renderZoneHeader(zApp, c.zones.app.title, c.zones.app.pill, 'cube', 'slate');

  // --- Zone 1 Cards ---
  const cSrc = { x: 50, y: 244, w: 296, h: 290 };
  out.push(renderCardShell({ ...cSrc, tone: 'blue', title: c.cards.sources.title, icon: 'stacks', titleSize: cardTitleSize }));
  c.cards.sources.bodyLines.forEach((line, i) => {
    out.push(`<text x="${cSrc.x + 15}" y="${cSrc.y + 65 + i * 22}" font-size="${bodySize}" font-weight="500" fill="#2D3748">${esc(line)}</text>`);
  });
  c.cards.sources.chips.forEach((chip, i) => {
    const cy = cSrc.y + 114 + i * 56;
    out.push(`<rect x="${cSrc.x + 15}" y="${cy}" width="266" height="44" rx="8" fill="#F4F8FD" stroke="#BCD4EE" stroke-width="1.5"/>`);
    out.push(iconSvg(chip.icon, cSrc.x + 25, cy + 14, 16));
    out.push(`<text x="${cSrc.x + 48}" y="${cy + 27.5}" font-size="${isEn ? 14 : 15.5}" font-weight="700" fill="#1A365D">${esc(chip.label)}</text>`);
    out.push(`<text x="${cSrc.x + 271}" y="${cy + 27}" text-anchor="end" font-size="13.5" font-weight="600" fill="#475569">${esc(chip.sub)}</text>`);
  });

  const cAcc = { x: 50, y: 639, w: 296, h: 236 };
  out.push(renderCardShell({ ...cAcc, tone: 'blue', title: c.cards.access.title, icon: 'access', titleSize: cardTitleSize }));
  c.cards.access.paths.forEach((p, i) => {
    const py = cAcc.y + 56 + i * 86;
    const fill = p.city ? '#FAFBFD' : '#F8FAFC';
    const stroke = p.city ? '#64748B' : '#94B4D8';
    const dash = p.city ? ' stroke-dasharray="5 4"' : '';
    const titleFill = p.city ? '#334155' : '#154B87';
    out.push(`<rect x="${cAcc.x + 15}" y="${py}" width="266" height="74" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.5"${dash}/>`);
    out.push(`<text x="${cAcc.x + 26}" y="${py + 29}" font-size="${isEn ? 14.5 : 16}" font-weight="800" fill="${titleFill}">${esc(p.name)}</text>`);
    out.push(`<text x="${cAcc.x + 26}" y="${py + 54}" font-size="${isEn ? 13 : 14.5}" font-weight="500" fill="#475569">${esc(p.desc)}</text>`);
  });

  // --- Zone 2 Cards ---
  const cObj = { x: 466, y: 244, w: 646, h: 196 };
  out.push(
    renderCardShell({
      ...cObj,
      tone: 'green',
      title: c.cards.objects.title,
      icon: 'triGraph',
      badge: c.cards.objects.badge,
      titleSize: wideCardTitleSize,
    }),
  );
  c.cards.objects.bodyLines.forEach((line, i) => {
    out.push(`<text x="${cObj.x + 16}" y="${cObj.y + 78 + i * 24}" font-size="${bodySize}" font-weight="500" fill="#2D3748">${esc(line)}</text>`);
  });
  out.push(`<rect x="840" y="292" width="256" height="132" rx="10" fill="#F3FAF2" stroke="#C2E2C7" stroke-width="1.4"/>`);
  out.push(
    `<image href="${artDataUris.ontology}" x="848" y="298" width="240" height="120" preserveAspectRatio="xMidYMid meet"/>`,
  );

  const cFn = { x: 466, y: 502, w: 284, h: 172 };
  out.push(
    renderCardShell({
      ...cFn,
      tone: 'green',
      title: c.cards.functions.title,
      icon: 'braces',
      badge: c.cards.functions.badge,
      titleSize: midCardTitleSize,
      badgeFontSize: midBadgeSize,
    }),
  );
  c.cards.functions.bodyLines.forEach((line, i) => {
    out.push(`<text x="${cFn.x + 15}" y="${cFn.y + 72 + i * 23}" font-size="${bodySize}" font-weight="500" fill="#2D3748">${esc(line)}</text>`);
  });

  const cGuard = { x: 828, y: 502, w: 284, h: 172 };
  out.push(
    renderCardShell({
      ...cGuard,
      tone: 'red',
      title: c.cards.guard.title,
      icon: 'shield',
      badge: c.cards.guard.badge,
      titleSize: midCardTitleSize,
      badgeFontSize: midBadgeSize,
    }),
  );
  c.cards.guard.bodyLines.forEach((segments, i) => {
    const tspans = segments
      .map((seg) => `<tspan font-weight="${seg.bold ? '800' : '500'}" fill="${seg.bold ? '#121A24' : '#2D3748'}">${esc(seg.text)}</tspan>`)
      .join('');
    out.push(`<text x="${cGuard.x + 15}" y="${cGuard.y + 70 + i * 22}" font-size="${bodySize}">${tspans}</text>`);
  });
  const pillY = cGuard.y + 124;
  out.push(`<rect x="${cGuard.x + 15}" y="${pillY}" width="122" height="32" rx="7" fill="#FDE8E8" stroke="#C53030" stroke-width="1.5"/>`);
  out.push(`<path d="M ${cGuard.x + 25} ${pillY + 11.5} l 8.5 8.5 M ${cGuard.x + 33.5} ${pillY + 11.5} l -8.5 8.5" fill="none" stroke="#9B2C2C" stroke-width="2.1" stroke-linecap="round"/>`);
  out.push(`<text x="${cGuard.x + 83.5}" y="${pillY + 21}" text-anchor="middle" font-size="${isEn ? 13.5 : 14.5}" font-weight="800" fill="#9B2C2C">${esc(c.cards.guard.rejectLabel)}</text>`);

  out.push(`<rect x="${cGuard.x + 147}" y="${pillY}" width="122" height="32" rx="7" fill="#E6F6EC" stroke="#237A3B" stroke-width="1.5"/>`);
  out.push(`<path d="M ${cGuard.x + 156} ${pillY + 16} l 3.5 3.8 6.5-7.2" fill="none" stroke="#165B2A" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`);
  out.push(`<text x="${cGuard.x + 215.5}" y="${pillY + 21}" text-anchor="middle" font-size="${isEn ? 13.5 : 14.5}" font-weight="800" fill="#165B2A">${esc(c.cards.guard.passLabel)}</text>`);

  const cEvo = { x: 466, y: 736, w: 646, h: 139 };
  out.push(
    renderCardShell({
      ...cEvo,
      tone: 'amber',
      title: c.cards.evolve.title,
      icon: 'sparkle',
      badge: c.cards.evolve.badge,
      titleSize: wideCardTitleSize,
    }),
  );
  c.cards.evolve.bodyLines.forEach((line, i) => {
    out.push(`<text x="${cEvo.x + 16}" y="${cEvo.y + 68 + i * 22}" font-size="${bodySize}" font-weight="500" fill="#2D3748">${esc(line)}</text>`);
  });
  out.push(`<rect x="826" y="786" width="270" height="72" rx="10" fill="#FFF6DD" stroke="#EBC878" stroke-width="1.4"/>`);
  out.push(`<rect x="834" y="804" width="74" height="36" rx="8" fill="#E6F6EC" stroke="#237A3B" stroke-width="1.7"/>`);
  out.push(`<text x="871" y="827" text-anchor="middle" font-size="13" font-weight="800" fill="#165B2A">${esc(c.cards.evolve.v10Label)}</text>`);
  out.push(`<path d="M 913 822 H 937" fill="none" stroke="#C27803" stroke-width="2.4" stroke-dasharray="5 3"/>`);
  out.push(`<path d="M 931 816 L 938 822 L 931 828" fill="none" stroke="#C27803" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`);
  out.push(`<rect x="942" y="798" width="146" height="48" rx="8" fill="#FFFFFF" stroke="#C27803" stroke-width="2"/>`);
  out.push(`<circle cx="958" cy="822" r="8" fill="#FEF3C7" stroke="#C27803" stroke-width="1.6"/>`);
  out.push(`<path d="M 958 818.5 v 7 M 954.5 822 h 7" fill="none" stroke="#C27803" stroke-width="1.8" stroke-linecap="round"/>`);
  out.push(`<text x="1026" y="817.5" text-anchor="middle" font-size="12.5" font-weight="800" fill="#8A5300">${esc(c.cards.evolve.v11Title)}</text>`);
  out.push(`<text x="1026" y="835" text-anchor="middle" font-size="10.2" font-weight="600" fill="#9A6B16">${esc(c.cards.evolve.v11Sub)}</text>`);

  // --- Zone 3 Cards ---
  const cAgent = { x: 1230, y: 244, w: 320, h: 188 };
  out.push(renderCardShell({ ...cAgent, tone: 'slate', title: c.cards.agent.title, icon: 'agent', titleSize: isEn ? 16.5 : 18.5 }));
  c.cards.agent.bodyLines.forEach((line, i) => {
    out.push(`<text x="${cAgent.x + 15}" y="${cAgent.y + 66 + i * 22}" font-size="${bodySize}" font-weight="500" fill="#2D3748">${esc(line)}</text>`);
  });
  let tagCursorX = cAgent.x + 15;
  c.cards.agent.tags.forEach((tag) => {
    const tw = Math.round(estimateTextWidth(tag, 13.5, 700) + 18);
    out.push(`<rect x="${tagCursorX}" y="${cAgent.y + 138}" width="${tw}" height="28" rx="6" fill="#E6F6EC" stroke="#8FCAA0" stroke-width="1.2"/>`);
    out.push(`<text x="${tagCursorX + tw / 2}" y="${cAgent.y + 157}" text-anchor="middle" font-size="13.5" font-weight="700" fill="#185B2A">${esc(tag)}</text>`);
    tagCursorX += tw + 8;
  });

  const cExec = { x: 1230, y: 481, w: 320, h: 242 };
  out.push(renderCardShell({ ...cExec, tone: 'green', title: c.cards.execute.title, icon: 'hexCheck', titleSize: isEn ? 16.5 : 18.5 }));
  c.cards.execute.bodyLines.forEach((line, i) => {
    out.push(`<text x="${cExec.x + 15}" y="${cExec.y + 66 + i * 22}" font-size="${bodySize}" font-weight="500" fill="#2D3748">${esc(line)}</text>`);
  });
  out.push(`<rect x="${cExec.x + 15}" y="598" width="290" height="110" rx="9" fill="#FFFFFF" stroke="#D5E8DA" stroke-width="1.2"/>`);
  out.push(
    `<image href="${artDataUris.hitl}" x="${cExec.x + 21}" y="603" width="278" height="100" preserveAspectRatio="xMidYMid meet"/>`,
  );

  const cAudit = { x: 1230, y: 757, w: 320, h: 118 };
  out.push(renderCardShell({ ...cAudit, tone: 'slate', title: c.cards.audit.title, icon: 'audit', titleSize: isEn ? 16.5 : 18.5 }));
  c.cards.audit.bodyLines.forEach((line, i) => {
    out.push(`<text x="${cAudit.x + 15}" y="${cAudit.y + 66 + i * 22}" font-size="${bodySize}" font-weight="500" fill="#2D3748">${esc(line)}</text>`);
  });

  // --- Stage Arrows ---
  out.push(`<path d="M 198 535 L 198 634" fill="none" stroke="#1E5FA8" stroke-width="3.2" stroke-linecap="round" marker-end="url(#m-blue)"/>`);
  out.push(`<path d="M 347 757 L 406 757 L 406 342 L 461 342" fill="none" stroke="#1E5FA8" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#m-blue)"/>`);
  out.push(`<path d="M 609 501 L 609 445" fill="none" stroke="#237A3B" stroke-width="3" stroke-linecap="round" marker-end="url(#m-green)"/>`);
  out.push(`<path d="M 969 501 L 969 445" fill="none" stroke="#237A3B" stroke-width="3" stroke-linecap="round" marker-end="url(#m-green)"/>`);
  out.push(`<path d="M 751 588 L 823 588" fill="none" stroke="#237A3B" stroke-width="3" stroke-linecap="round" marker-end="url(#m-green)"/>`);
  out.push(`<path d="M 609 735 L 609 679" fill="none" stroke="#C27803" stroke-width="3" stroke-dasharray="7 5" stroke-linecap="round" marker-end="url(#m-amber)"/>`);
  out.push(`<path d="M 969 735 L 969 679" fill="none" stroke="#C27803" stroke-width="3" stroke-dasharray="7 5" stroke-linecap="round" marker-end="url(#m-amber)"/>`);
  out.push(`<path d="M 1117 338 L 1225 338" fill="none" stroke="#334155" stroke-width="3.2" stroke-linecap="round" marker-start="url(#m-slate-start)" marker-end="url(#m-slate)"/>`);
  out.push(`<path d="M 1113 588 L 1171 588 L 1171 602 L 1225 602" fill="none" stroke="#237A3B" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#m-green)"/>`);
  out.push(`<path d="M 1390 433 L 1390 476" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round" marker-end="url(#m-slate)"/>`);
  out.push(`<path d="M 1390 724 L 1390 752" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round" marker-end="url(#m-slate)"/>`);

  const loopY = 922;
  out.push(`<path d="M 1390 893 L 1390 ${loopY} L 198 ${loopY} L 198 897" fill="none" stroke="#334155" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" marker-end="url(#m-slate)"/>`);
  out.push(`<path d="M 598 ${loopY} L 598 897" fill="none" stroke="#C27803" stroke-width="3.2" stroke-dasharray="7 5" stroke-linecap="round" marker-end="url(#m-amber)"/>`);

  // --- Edge Label Pills ---
  const edgeFont = isEn ? 13 : 14;
  out.push(renderEdgePill(406, 549, c.edges.virtual, 'blue', edgeFont));
  out.push(renderEdgePill(609, 471, c.edges.read, 'green', edgeFont));
  out.push(renderEdgePill(969, 471, c.edges.actObj, 'green', edgeFont));
  out.push(renderEdgePill(789, 588, c.edges.eval, 'green', isEn ? 12 : 14));
  out.push(renderEdgePill(1171, 338, c.edges.tool, 'slate', edgeFont));
  out.push(renderEdgePill(1171, 595, c.edges.pass, 'green', edgeFont));
  out.push(renderEdgePill(789, 705, c.edges.evo, 'amber', edgeFont));
  out.push(renderEdgePill(1005, loopY, c.edges.feedback, 'slate', isEn ? 13.5 : 14.5));

  // ---------- 4. Bottom Unified 5-Demo Showcase Matrix ----------
  out.push(iconSvg('quad', 34, 959, 20));
  out.push(
    `<text x="62" y="976" font-size="${isEn ? 19 : 20}" font-weight="900" fill="#141C26">${esc(c.demosSection.title)}</text>`,
  );

  const legFontSize = isEn ? 14 : 14.5;
  const legItems = c.demosSection.legend;
  const legWidths = legItems.map((it) => Math.round(24 + estimateTextWidth(it.label, legFontSize, 700) + 6));
  const legGap = 18;
  const totalLegW = legWidths.reduce((a, b) => a + b, 0) + legGap * (legItems.length - 1);
  let legX = 1566 - totalLegW;
  const swatchColors = {
    blue: { bg: '#DCEBFA', border: '#1E5FA8' },
    green: { bg: '#D7F0DF', border: '#237A3B' },
    amber: { bg: '#FEF3C7', border: '#C27803' },
    red: { bg: '#FDE8E8', border: '#C53030' },
  };
  legItems.forEach((it, idx) => {
    const sw = swatchColors[it.tone];
    out.push(`<rect x="${legX}" y="964" width="14" height="14" rx="4" fill="${sw.bg}" stroke="${sw.border}" stroke-width="2"/>`);
    out.push(`<text x="${legX + 20}" y="976" font-size="${legFontSize}" font-weight="600" fill="#334155">${esc(it.label)}</text>`);
    legX += legWidths[idx] + legGap;
  });

  const artBgs = {
    grid: '#F1F4F9',
    netops: '#F0F3F8',
    water: '#F8F4E8',
    factory: '#F2F5FA',
    city: '#F1F8F1',
  };

  c.demosSection.cards.forEach((card, idx) => {
    const cx = Number((34 + idx * (demoCardW + demoGap)).toFixed(1));
    const cy = demoY;
    const cw = demoCardW;
    const ch = demoCardH;

    out.push(`<rect x="${cx}" y="${cy + 3}" width="${cw}" height="${ch}" rx="12" fill="#0F172A" fill-opacity="0.06"/>`);
    out.push(`<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.8"/>`);

    out.push(`<g clip-path="url(#clip-demo-${idx})">`);
    out.push(`<rect x="${cx}" y="${cy}" width="${cw}" height="${demoArtH}" fill="${artBgs[card.id]}"/>`);
    out.push(
      `<image href="${artDataUris[card.id]}" x="${cx + 10}" y="${cy + 8}" width="${(cw - 20).toFixed(1)}" height="${demoArtH - 14}" preserveAspectRatio="xMidYMid meet"/>`,
    );
    out.push(`</g>`);
    out.push(`<line x1="${cx + 1}" y1="${cy + demoArtH}" x2="${cx + cw - 1}" y2="${cy + demoArtH}" stroke="${card.city ? '#237A3B' : '#1E5FA8'}" stroke-width="3"/>`);
    out.push(`<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="12" fill="none" stroke="#CBD5E1" stroke-width="1.8"/>`);

    const bW = Math.round(estimateTextWidth(card.badge, 12.5, 800) + 18);
    const bX = cx + cw - 9 - bW;
    const bBorder = card.city ? '#8FCAA0' : '#93BBE8';
    const bText = card.city ? '#185B2A' : '#164B85';
    out.push(`<rect x="${bX.toFixed(1)}" y="${cy + 8}" width="${bW}" height="24" rx="6" fill="#FFFFFF" fill-opacity="0.93" stroke="${bBorder}" stroke-width="1.2"/>`);
    out.push(`<text x="${(bX + bW / 2).toFixed(1)}" y="${cy + 24.5}" text-anchor="middle" font-size="12.5" font-weight="800" fill="${bText}">${esc(card.badge)}</text>`);

    const tx = cx + 13;
    out.push(`<text x="${tx}" y="${cy + 186}" font-size="${isEn ? 17.5 : 18}" font-weight="900" fill="#121A24">${esc(card.name)}</text>`);
    const metaSize = isEn ? 13 : 14;
    out.push(
      `<text x="${tx}" y="${cy + 211}" font-size="${metaSize}" fill="#334155"><tspan font-weight="800" fill="#121A24">${esc(card.line1.key)}</tspan>${esc(card.line1.val)}</text>`,
    );
    out.push(
      `<text x="${tx}" y="${cy + 233}" font-size="${metaSize}" fill="#334155"><tspan font-weight="800" fill="#121A24">${esc(card.line2.key)}</tspan>${esc(card.line2.val)}</text>`,
    );

    out.push(`<rect x="${tx}" y="${cy + 255}" width="${(cw - 26).toFixed(1)}" height="32" rx="6" fill="#FFF7E0" stroke="#EBC676" stroke-width="1.1"/>`);
    out.push(`<text x="${tx + 10}" y="${cy + 276}" font-size="${isEn ? 13.5 : 14.5}" font-weight="800" fill="#8A5300">${esc(card.evo)}</text>`);
  });

  out.push('</svg>');
  return out.join('\n') + '\n';
}
