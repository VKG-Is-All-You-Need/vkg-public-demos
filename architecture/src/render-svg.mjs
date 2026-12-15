import { ARCH_COPY, DIAGRAM_HEIGHT, DIAGRAM_WIDTH } from './copy.mjs';

function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function estimateTextWidth(text, fontSize, weight = 700) {
  const str = String(text ?? '');
  const weightFactor = weight >= 800 ? 1.07 : weight >= 700 ? 1.03 : 1.0;
  let units = 0;
  for (const ch of str) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x2e80) {
      units += 1.02;
    } else if (ch === ' ') {
      units += 0.28;
    } else if ('·.:,|!iIlj1()[]✓✕▸'.includes(ch)) {
      units += 0.36;
    } else if ('mwMW@⇄→'.includes(ch)) {
      units += 0.88;
    } else if (ch >= 'A' && ch <= 'Z') {
      units += 0.7;
    } else if (ch >= '0' && ch <= '9') {
      units += 0.58;
    } else {
      units += 0.55;
    }
  }
  return units * fontSize * weightFactor;
}

function renderZoneIcon(kind, x, y, size) {
  const s = (size / 24).toFixed(4);
  if (kind === 'db') {
    return `<g transform="translate(${x}, ${y}) scale(${s})">
      <ellipse cx="12" cy="5.5" rx="8" ry="3" fill="#E2E8F0" stroke="#0F172A" stroke-width="1.9"/>
      <path d="M4 5.5v6.5c0 1.7 3.6 3 8 3s8-1.3 8-3V5.5M4 12v6.5c0 1.7 3.6 3 8 3s8-1.3 8-3V12" fill="none" stroke="#0F172A" stroke-width="1.9"/>
    </g>`;
  }
  if (kind === 'graph') {
    return `<g transform="translate(${x}, ${y}) scale(${s})">
      <circle cx="12" cy="5.5" r="3" fill="#E2E8F0" stroke="#0F172A" stroke-width="1.9"/>
      <circle cx="5.5" cy="18" r="3" fill="#E2E8F0" stroke="#0F172A" stroke-width="1.9"/>
      <circle cx="18.5" cy="18" r="3" fill="#E2E8F0" stroke="#0F172A" stroke-width="1.9"/>
      <path d="M10.4 8.2L7 15.2M13.6 8.2L17 15.2M8.8 18h6.4" fill="none" stroke="#0F172A" stroke-width="1.9"/>
    </g>`;
  }
  return `<g transform="translate(${x}, ${y}) scale(${s})">
    <rect x="4" y="6" width="16" height="12" rx="3" fill="#E2E8F0" stroke="#0F172A" stroke-width="1.9"/>
    <path d="M12 3v3M9 12h.01M15 12h.01M9.5 15h5" fill="none" stroke="#0F172A" stroke-width="2" stroke-linecap="round"/>
  </g>`;
}

function renderCardRect({ x, y, w, h, variant = 'default' }) {
  if (variant === 'shacl') {
    return [
      `<rect x="${x}" y="${y + 2.5}" width="${w}" height="${h}" rx="12" fill="#0F172A" fill-opacity="0.05"/>`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#FFF9F9" stroke="#C53030" stroke-width="2.2"/>`,
    ].join('\n');
  }
  if (variant === 'evolve') {
    return [
      `<rect x="${x}" y="${y + 2.5}" width="${w}" height="${h}" rx="12" fill="#0F172A" fill-opacity="0.05"/>`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#FFFDF5" stroke="#C27803" stroke-width="2.2"/>`,
    ].join('\n');
  }
  if (variant === 'agent') {
    return [
      `<rect x="${x}" y="${y + 3}" width="${w}" height="${h}" rx="12" fill="#0F172A" fill-opacity="0.08"/>`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#FFFFFF" stroke="#0F172A" stroke-width="2.2"/>`,
    ].join('\n');
  }
  return [
    `<rect x="${x}" y="${y + 2.5}" width="${w}" height="${h}" rx="12" fill="#0F172A" fill-opacity="0.05"/>`,
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#FFFFFF" stroke="#334155" stroke-width="1.8"/>`,
  ].join('\n');
}

function renderChip({ x, y, w, h, label, fontSize = 15.2, tone = 'slate' }) {
  const isAmber = tone === 'amber';
  const fill = isAmber ? '#FEF6DC' : '#F1F5F9';
  const stroke = isAmber ? '#D99B26' : '#94A3B8';
  const textFill = isAmber ? '#78350F' : '#0F172A';
  const cy = y + h / 2 + fontSize * 0.35;
  return `<g data-box="1">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="1.4"/>
    <text x="${x + w / 2}" y="${cy.toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="800" fill="${textFill}">${esc(label)}</text>
  </g>`;
}

function renderPillRow({
  x,
  y,
  w,
  h,
  label,
  tag,
  labelFontSize = 16,
  tagFontSize = 13.5,
  rx = 8,
  padX = 12,
  tagPadX = 16,
}) {
  const tagW = Math.max(54, Math.round(estimateTextWidth(tag, tagFontSize, 800) + tagPadX));
  const tagH = Math.round(tagFontSize + 10.5);
  const tagX = x + w - padX - tagW;
  const tagY = y + (h - tagH) / 2;
  const labelY = y + h / 2 + labelFontSize * 0.35;
  const tagTextY = tagY + tagH / 2 + tagFontSize * 0.35;
  return `<g data-box="1">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="#F8FAFC" stroke="#94A3B8" stroke-width="1.4"/>
    <text data-row-left="1" x="${x + padX}" y="${labelY.toFixed(1)}" font-size="${labelFontSize}" font-weight="800" fill="#0F172A">${esc(label)}</text>
    <g data-box="1">
      <rect x="${tagX}" y="${tagY.toFixed(1)}" width="${tagW}" height="${tagH}" rx="5" fill="#E2E8F0"/>
      <text data-row-right="1" x="${(tagX + tagW / 2).toFixed(1)}" y="${tagTextY.toFixed(1)}" text-anchor="middle" font-size="${tagFontSize}" font-weight="800" fill="#1E293B">${esc(tag)}</text>
    </g>
  </g>`;
}

function renderEdgePill(cx, cy, label, { tone = 'default', fontSize = 14, minWidth = 0, padX = 20 } = {}) {
  const styles = {
    default: { bg: '#FFFFFF', border: '#334155', text: '#0F172A' },
    amber: { bg: '#FFFBEB', border: '#C27803', text: '#78350F' },
    pass: { bg: '#ECFDF5', border: '#166534', text: '#14532D' },
  };
  const st = styles[tone] || styles.default;
  const w = Math.max(minWidth, Math.round(estimateTextWidth(label, fontSize, 900) + padX));
  const h = 27;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const ty = cy + fontSize * 0.35;
  return `<g data-box="1">
    <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w}" height="${h}" rx="13.5" fill="${st.bg}" stroke="${st.border}" stroke-width="1.8"/>
    <text x="${cx}" y="${ty.toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="900" fill="${st.text}">${esc(label)}</text>
  </g>`;
}

function renderEdgeBoxTwoLine(
  cx,
  cy,
  lines,
  { tone = 'default', fontSize = 14, w = 72, h = 46, bidirName = null } = {},
) {
  const styles = {
    default: { bg: '#FFFFFF', border: '#334155', text: '#0F172A' },
    amber: { bg: '#FFFBEB', border: '#C27803', text: '#78350F' },
  };
  const st = styles[tone] || styles.default;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const line1Y = cy - fontSize * 0.28;
  const line2Y = cy + fontSize * 0.98;
  const bidirAttr = bidirName ? ` data-bidir-label="${bidirName}"` : '';
  return `<g data-box="1"${bidirAttr}>
    <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w}" height="${h}" rx="8" fill="${st.bg}" stroke="${st.border}" stroke-width="1.8"/>
    <text x="${cx}" y="${line1Y.toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="900" fill="${st.text}">${esc(lines[0])}</text>
    <text x="${cx}" y="${line2Y.toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="900" fill="${st.text}">${esc(lines[1])}</text>
  </g>`;
}

export function renderArchitectureSvg(locale, artDataUris) {
  const c = ARCH_COPY[locale];
  if (!c) {
    throw new Error(`Unsupported locale for SVG render: ${locale}`);
  }
  const isEn = locale === 'en';
  const fontFamily = isEn
    ? "'Noto Sans', 'Noto Sans Symbols', 'Noto Sans Symbols2', 'DejaVu Sans', 'Noto Sans CJK SC', sans-serif"
    : "'Noto Sans CJK SC', 'Noto Sans', 'Noto Sans Symbols', 'DejaVu Sans', 'PingFang SC', 'Microsoft YaHei', sans-serif";

  // Balanced 3-zone grid with fixed 104px inter-zone gaps
  const makeBox = (x, y, w, h) => ({
    x,
    y,
    w,
    h,
    l: x,
    t: y,
    r: x + w,
    b: y + h,
    cx: x + w / 2,
    cy: y + h / 2,
  });

  const zY = 120;
  const zH = 682;
  const zVkg = isEn ? makeBox(32, zY, 334, zH) : makeBox(32, zY, 316, zH);
  const zDyn = isEn ? makeBox(470, zY, 580, zH) : makeBox(452, zY, 616, zH);
  const zApp = isEn ? makeBox(1154, zY, 414, zH) : makeBox(1172, zY, 396, zH);

  // Card bounding boxes
  const acc = makeBox(zVkg.x + 15, 177, zVkg.w - 30, 214);
  const src = makeBox(zVkg.x + 15, 473, zVkg.w - 30, 314);
  const obj = makeBox(zDyn.x + 15, 177, zDyn.w - 30, 218);

  const fnGap = isEn ? 94 : 96;
  const fnW = isEn ? 202 : 238.5;
  const fn = makeBox(zDyn.x + 15, 443, fnW, 190);
  const guard = makeBox(fn.r + fnGap, 443, zDyn.w - 30 - fnW - fnGap, 190);
  const evo = makeBox(zDyn.x + 15, 681, zDyn.w - 30, 106);

  const agent = makeBox(zApp.x + 15, 177, zApp.w - 30, 128);
  const exec = makeBox(zApp.x + 15, 351, zApp.w - 30, 262);
  const audit = makeBox(zApp.x + 15, 659, zApp.w - 30, 128);

  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${DIAGRAM_WIDTH} ${DIAGRAM_HEIGHT}" width="${DIAGRAM_WIDTH}" height="${DIAGRAM_HEIGHT}" font-family="${fontFamily}">`,
  );

  // Defs: crisp vector arrowheads ONLY (no filter / no foreignObject)
  out.push(`<defs>
    <marker id="m-slate" viewBox="0 0 10 10" refX="8.2" refY="5" markerWidth="6.6" markerHeight="6.6" orient="auto">
      <path d="M 1 1.2 L 8.8 5 L 1 8.8 z" fill="#1E293B"/>
    </marker>
    <marker id="m-slate-start" viewBox="0 0 10 10" refX="1.8" refY="5" markerWidth="6.6" markerHeight="6.6" orient="auto">
      <path d="M 9 1.2 L 1.2 5 L 9 8.8 z" fill="#1E293B"/>
    </marker>
    <marker id="m-pass" viewBox="0 0 10 10" refX="8.2" refY="5" markerWidth="6.6" markerHeight="6.6" orient="auto">
      <path d="M 1 1.2 L 8.8 5 L 1 8.8 z" fill="#166534"/>
    </marker>
    <marker id="m-amber" viewBox="0 0 10 10" refX="8.2" refY="5" markerWidth="6.6" markerHeight="6.6" orient="auto">
      <path d="M 1 1.2 L 8.8 5 L 1 8.8 z" fill="#C27803"/>
    </marker>
  </defs>`);

  // Canvas Background
  out.push(`<rect x="0" y="0" width="${DIAGRAM_WIDTH}" height="${DIAGRAM_HEIGHT}" fill="#FFFFFF"/>`);

  // ---------- 1. Single-Row Topbar ----------
  out.push(`<rect x="32" y="39" width="44" height="44" rx="10" fill="#0F172A"/>`);
  out.push(`<g transform="translate(41, 48) scale(0.7222)">
    <path d="M18 4L31 11L18 18L5 11L18 4Z" fill="#CBD5E1" fill-opacity="0.35" stroke="#FFFFFF" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M5 18L18 25L31 18" fill="none" stroke="#FFFFFF" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M5 25L18 32L31 25" fill="none" stroke="#FCD34D" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="18" cy="11" r="2.6" fill="#FFFFFF"/>
  </g>`);

  if (isEn) {
    out.push(
      `<text x="89" y="70.5" font-size="26.5" font-weight="900" letter-spacing="-0.4" fill="#0F172A">${esc(c.title)}</text>`,
    );
  } else {
    out.push(
      `<text x="89" y="73" font-size="34" font-weight="900" letter-spacing="-0.68" fill="#0F172A">${esc(c.title)}</text>`,
    );
  }

  const stdFont = isEn ? 15 : 16;
  const stdW = isEn ? 582 : 604;
  const stdX = 1568 - stdW;
  const stdTspans = c.stdStack
    .map((item, idx) => {
      const part = `<tspan font-weight="800" fill="#0F172A">${esc(item)}</tspan>`;
      if (idx === 0) return part;
      return `<tspan font-weight="900" fill="#64748B">  ·  </tspan>${part}`;
    })
    .join('');
  out.push(`<g data-box="1">
    <rect x="${stdX}" y="40" width="${stdW}" height="42" rx="9" fill="#F8FAFC" stroke="#94A3B8" stroke-width="1.6"/>
    <text x="${stdX + stdW / 2}" y="66.5" text-anchor="middle" font-size="${stdFont}">${stdTspans}</text>
  </g>`);
  out.push(`<line x1="32" y1="100" x2="1568" y2="100" stroke="#CBD5E1" stroke-width="2"/>`);

  // ---------- 2. Uniform Neutral 3-Zone Plates ----------
  const renderZone = (z, zoneCopy, iconKind, key) => {
    out.push(`<rect x="${z.x}" y="${zY}" width="${z.w}" height="${zH}" rx="14" fill="#F6F8FA" stroke="#CBD5E1" stroke-width="1.8"/>`);
    const icoSize = isEn ? 19 : key === 'vkg' ? 19 : 21;
    const icoY = icoSize === 19 ? 140.5 : 139.5;
    out.push(renderZoneIcon(iconKind, z.x + 15, icoY, icoSize));
    const zTitleFont = isEn ? (key === 'dyn' ? 17 : key === 'app' ? 12.5 : 12.2) : key === 'vkg' ? 18.5 : 20;
    const zTitleX = z.x + 15 + icoSize + (icoSize === 19 ? 7 : 8);
    const zTitleY = isEn ? 155 : 156.5;
    out.push(
      `<text data-zone-title="1" x="${zTitleX}" y="${zTitleY}" font-size="${zTitleFont}" font-weight="900" fill="#0F172A">${esc(zoneCopy.title)}</text>`,
    );
    const subFont = isEn ? (key === 'dyn' ? 13 : 10.5) : key === 'vkg' ? 12.5 : 13.5;
    const subW = Math.round(estimateTextWidth(zoneCopy.sub, subFont, 800) + (isEn || key === 'vkg' ? 14 : 18));
    const subX = z.x + z.w - 15 - subW;
    out.push(`<g data-box="1">
      <rect data-zone-badge="1" x="${subX}" y="136.5" width="${subW}" height="27" rx="6" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.3"/>
      <text x="${subX + subW / 2}" y="${(150 + subFont * 0.35).toFixed(1)}" text-anchor="middle" font-size="${subFont}" font-weight="800" fill="#334155">${esc(zoneCopy.sub)}</text>
    </g>`);
  };
  renderZone(zVkg, c.zones.vkg, 'db', 'vkg');
  renderZone(zDyn, c.zones.dyn, 'graph', 'dyn');
  renderZone(zApp, c.zones.app, 'bot', 'app');

  // ---------- 3. Zone 1 Cards ----------
  // Card 1A: Virtual Access (Ontop VKG)
  out.push(renderCardRect({ ...acc }));
  out.push(
    `<text data-card-title="1" x="${acc.x + 16}" y="220" font-size="${isEn ? 17.5 : 19.5}" font-weight="900" fill="#0F172A">${esc(c.cards.access.title)}</text>`,
  );
  const ontopBox = { x: acc.x + 16, y: 242, w: acc.w - 32, h: 127 };
  out.push(`<rect x="${ontopBox.x}" y="${ontopBox.y}" width="${ontopBox.w}" height="${ontopBox.h}" rx="9" fill="#F8FAFC" stroke="#94A3B8" stroke-width="1.4"/>`);
  const ontopInnerW = ontopBox.w - 26;
  const chipGap = 8;
  const c1W = isEn ? Math.round((ontopInnerW - chipGap) * 0.4) : (ontopInnerW - chipGap) / 2;
  const c2W = ontopInnerW - chipGap - c1W;
  out.push(
    renderChip({
      x: ontopBox.x + 13,
      y: 256,
      w: c1W,
      h: 40,
      label: c.cards.access.chips[0],
      fontSize: isEn ? 14 : 15.2,
    }),
  );
  out.push(
    renderChip({
      x: ontopBox.x + 13 + c1W + chipGap,
      y: 256,
      w: c2W,
      h: 40,
      label: c.cards.access.chips[1],
      fontSize: isEn ? 14 : 15.2,
    }),
  );
  const formulaFont = isEn ? 13.8 : 17;
  out.push(`<g data-box="1">
    <rect x="${ontopBox.x + 13}" y="308" width="${ontopInnerW}" height="47" rx="8" fill="#FFFFFF" stroke="#334155" stroke-width="1.6"/>
    <text x="${ontopBox.x + ontopBox.w / 2}" y="${(331.5 + formulaFont * 0.35).toFixed(1)}" text-anchor="middle" font-size="${formulaFont}" font-weight="900" fill="#0F172A">${esc(c.cards.access.formula)}</text>
  </g>`);

  // Card 1B: Heterogeneous Databases
  out.push(renderCardRect({ ...src }));
  out.push(
    `<text data-card-title="1" x="${src.x + 16}" y="516" font-size="${isEn ? 17.5 : 19.5}" font-weight="900" fill="#0F172A">${esc(c.cards.sources.title)}</text>`,
  );
  c.cards.sources.items.forEach((item, idx) => {
    out.push(
      renderPillRow({
        x: src.x + 16,
        y: 538 + idx * 60,
        w: src.w - 32,
        h: 49,
        label: item.label,
        tag: item.tag,
        labelFontSize: isEn ? 15 : 16.5,
        tagFontSize: isEn ? 12.5 : 13.5,
      }),
    );
  });
  out.push(`<g data-box="1">
    <rect x="${src.x + 16}" y="721" width="${src.w - 32}" height="44" rx="8" fill="#0F172A"/>
    <text x="${src.cx}" y="748.5" text-anchor="middle" font-size="16" font-weight="800" fill="#FFFFFF">${esc(c.cards.sources.engine)}</text>
  </g>`);

  // ---------- 4. Zone 2 Cards ----------
  // Card 2A: Semantic View + Ontology Illustration
  out.push(renderCardRect({ ...obj }));
  if (isEn) {
    out.push(
      `<text data-card-title="1" x="${obj.x + 16}" y="211" font-size="18.5" font-weight="900" fill="#0F172A">${esc(c.cards.objects.title)}</text>`,
    );
    const pillW = 258;
    c.cards.objects.items.forEach((item, idx) => {
      out.push(
        renderPillRow({
          x: obj.x + 16,
          y: 232 + idx * 52,
          w: pillW,
          h: 42,
          label: item.label,
          tag: item.tag,
          labelFontSize: 14.8,
          tagFontSize: 13,
        }),
      );
    });
    const artX = obj.x + 16 + pillW + 14;
    const artW = obj.r - 16 - artX;
    out.push(`<rect x="${artX}" y="227" width="${artW}" height="152" rx="10" fill="#F3FAF2" stroke="#CBD5E1" stroke-width="1.4"/>`);
    out.push(
      `<image href="${artDataUris.ontology}" x="${artX + 7}" y="232" width="${artW - 14}" height="142" preserveAspectRatio="xMidYMid meet"/>`,
    );
  } else {
    const leftW = 285;
    out.push(
      `<text data-card-title="1" x="${obj.x + 16}" y="213" font-size="19.5" font-weight="900" fill="#0F172A">${esc(c.cards.objects.title)}</text>`,
    );
    c.cards.objects.items.forEach((item, idx) => {
      out.push(
        renderPillRow({
          x: obj.x + 16,
          y: 234 + idx * 52,
          w: leftW,
          h: 43,
          label: item.label,
          tag: item.tag,
          labelFontSize: 16,
          tagFontSize: 14,
        }),
      );
    });
    const artX = obj.x + 16 + leftW + 14;
    const artW = obj.r - 16 - artX;
    out.push(`<rect x="${artX}" y="193.5" width="${artW}" height="186" rx="10" fill="#F3FAF2" stroke="#CBD5E1" stroke-width="1.4"/>`);
    out.push(
      `<image href="${artDataUris.ontology}" x="${artX + 8}" y="199.5" width="${artW - 16}" height="174" preserveAspectRatio="xMidYMid meet"/>`,
    );
  }

  // Card 2B: Functions
  out.push(renderCardRect({ ...fn }));
  out.push(
    `<text data-card-title="1" x="${fn.x + 16}" y="480" font-size="${isEn ? 17.5 : 19.5}" font-weight="900" fill="#0F172A">${esc(c.cards.functions.title)}</text>`,
  );
  const fnBadgeFont = isEn ? 13 : 13.5;
  const fnBadgeW = Math.round(estimateTextWidth(c.cards.functions.badge, fnBadgeFont, 800) + 18);
  const fnBadgeX = fn.r - 16 - fnBadgeW;
  out.push(`<g data-box="1">
    <rect data-card-badge="1" x="${fnBadgeX}" y="461" width="${fnBadgeW}" height="25" rx="7" fill="#E2E8F0"/>
    <text x="${fnBadgeX + fnBadgeW / 2}" y="478" text-anchor="middle" font-size="${fnBadgeFont}" font-weight="800" fill="#0F172A">${esc(c.cards.functions.badge)}</text>
  </g>`);
  const fnPanel = { x: fn.x + 16, y: 501, w: fn.w - 32, h: 116 };
  out.push(`<rect x="${fnPanel.x}" y="${fnPanel.y}" width="${fnPanel.w}" height="${fnPanel.h}" rx="9" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.3"/>`);
  if (isEn) {
    const rowW = fnPanel.w - 20;
    c.cards.functions.chipRows.forEach((row, idx) => {
      out.push(
        renderChip({
          x: fnPanel.x + 10,
          y: 509 + idx * 35,
          w: rowW,
          h: 30,
          label: row[0],
          fontSize: 13.5,
        }),
      );
    });
  } else {
    const innerW = fnPanel.w - 22;
    const halfW = (innerW - 8) / 2;
    out.push(renderChip({ x: fnPanel.x + 11, y: 514, w: halfW, h: 40, label: c.cards.functions.chipRows[0][0], fontSize: 15.2 }));
    out.push(renderChip({ x: fnPanel.x + 11 + halfW + 8, y: 514, w: halfW, h: 40, label: c.cards.functions.chipRows[0][1], fontSize: 15.2 }));
    out.push(renderChip({ x: fnPanel.x + 11, y: 564, w: innerW, h: 40, label: c.cards.functions.chipRows[1][0], fontSize: 15.2 }));
  }

  // Card 2C: Controlled Actions & W3C SHACL Validation (Red Accent)
  out.push(renderCardRect({ ...guard, variant: 'shacl' }));
  const gBadgeFont = isEn ? 13 : 14;
  const gBadgeW = Math.round(estimateTextWidth(c.cards.guard.badge, gBadgeFont, 800) + 18);
  const gBadgeX = guard.r - 17 - gBadgeW;
  if (isEn) {
    out.push(
      `<text data-card-title="1" x="${guard.x + 16}" y="474" font-size="14.8" font-weight="900" fill="#991B1B">${esc(c.cards.guard.titleLines[0])}</text>`,
    );
    out.push(
      `<text data-card-title="1" x="${guard.x + 16}" y="493" font-size="14.8" font-weight="900" fill="#991B1B">${esc(c.cards.guard.titleLines[1])}</text>`,
    );
    out.push(`<g data-box="1">
      <rect data-card-badge="1" x="${gBadgeX}" y="460" width="${gBadgeW}" height="25" rx="7" fill="#FEE2E2" stroke="#FCA5A5" stroke-width="1.2"/>
      <text x="${gBadgeX + gBadgeW / 2}" y="477" text-anchor="middle" font-size="${gBadgeFont}" font-weight="800" fill="#991B1B">${esc(c.cards.guard.badge)}</text>
    </g>`);
  } else {
    out.push(
      `<text data-card-title="1" x="${guard.x + 17}" y="486" font-size="19" font-weight="900" fill="#991B1B">${esc(c.cards.guard.titleLines[0])}</text>`,
    );
    out.push(`<g data-box="1">
      <rect data-card-badge="1" x="${gBadgeX}" y="466.5" width="${gBadgeW}" height="27" rx="7" fill="#FEE2E2" stroke="#FCA5A5" stroke-width="1.2"/>
      <text x="${gBadgeX + gBadgeW / 2}" y="485" text-anchor="middle" font-size="${gBadgeFont}" font-weight="800" fill="#991B1B">${esc(c.cards.guard.badge)}</text>
    </g>`);
  }
  const keyFont = isEn ? 15 : 16.5;
  const keyY = isEn ? 509 : 507.5;
  const keyH = isEn ? 44 : 46;
  out.push(`<g data-box="1">
    <rect x="${guard.x + 17}" y="${keyY}" width="${guard.w - 34}" height="${keyH}" rx="8" fill="#FFFFFF" stroke="#E5A5A5" stroke-width="1.5"/>
    <text x="${guard.cx}" y="${(keyY + keyH / 2 + keyFont * 0.35).toFixed(1)}" text-anchor="middle" font-size="${keyFont}" font-weight="900" fill="#0F172A">${esc(c.cards.guard.key)}</text>
  </g>`);
  const btnGap = 10;
  const btnW = (guard.w - 34 - btnGap) / 2;
  const btnY = 566.5;
  const btnH = 44;
  const btnFont = isEn ? 13.5 : 15.5;
  const btnTextY = (btnY + btnH / 2 + btnFont * 0.35).toFixed(1);
  out.push(`<g data-box="1">
    <rect x="${guard.x + 17}" y="${btnY}" width="${btnW}" height="${btnH}" rx="8" fill="#FEE2E2" stroke="#C53030" stroke-width="1.8"/>
    <text x="${guard.x + 17 + btnW / 2}" y="${btnTextY}" text-anchor="middle" font-size="${btnFont}" font-weight="900" fill="#991B1B">${esc(c.cards.guard.blockBtn)}</text>
  </g>`);
  out.push(`<g data-box="1">
    <rect x="${guard.x + 17 + btnW + btnGap}" y="${btnY}" width="${btnW}" height="${btnH}" rx="8" fill="#ECFDF5" stroke="#166534" stroke-width="1.8"/>
    <text x="${guard.x + 17 + btnW + btnGap + btnW / 2}" y="${btnTextY}" text-anchor="middle" font-size="${btnFont}" font-weight="900" fill="#14532D">${esc(c.cards.guard.passBtn)}</text>
  </g>`);

  // Card 2D: Ontology & Schema Evolution (Amber Accent)
  out.push(renderCardRect({ ...evo, variant: 'evolve' }));
  out.push(
    `<text data-card-title="1" x="${evo.x + 17}" y="715" font-size="${isEn ? 17.5 : 19}" font-weight="900" fill="#78350F">${esc(c.cards.evolve.title)}</text>`,
  );
  const vNodeW = 54;
  const v11X = evo.r - 17 - vNodeW;
  const arrowCx = v11X - 16;
  const v10X = arrowCx - 16 - vNodeW;
  out.push(`<g data-box="1">
    <rect x="${v10X}" y="693" width="${vNodeW}" height="31" rx="6" fill="#F1F5F9" stroke="#334155" stroke-width="1.6"/>
    <text x="${v10X + vNodeW / 2}" y="714" text-anchor="middle" font-size="15.5" font-weight="900" fill="#0F172A">${esc(c.cards.evolve.v10)}</text>
  </g>`);
  out.push(`<text x="${arrowCx}" y="715" text-anchor="middle" font-size="18" font-weight="900" fill="#C27803">→</text>`);
  out.push(`<g data-box="1">
    <rect x="${v11X}" y="693" width="${vNodeW}" height="31" rx="6" fill="#FEF3C7" stroke="#C27803" stroke-width="1.6"/>
    <text x="${v11X + vNodeW / 2}" y="714" text-anchor="middle" font-size="15.5" font-weight="900" fill="#78350F">${esc(c.cards.evolve.v11)}</text>
  </g>`);
  const evoChipsInnerW = evo.w - 34 - 16;
  const evoChipWidths = isEn
    ? [165, 195, evoChipsInnerW - 165 - 195]
    : [evoChipsInnerW / 3, evoChipsInnerW / 3, evoChipsInnerW / 3];
  let evoCursorX = evo.x + 17;
  c.cards.evolve.chips.forEach((chip, idx) => {
    const cw = evoChipWidths[idx];
    out.push(
      renderChip({
        x: evoCursorX,
        y: 735,
        w: cw,
        h: 40,
        label: chip,
        fontSize: isEn ? 13.5 : 15.2,
        tone: 'amber',
      }),
    );
    evoCursorX += cw + 8;
  });

  // ---------- 5. Zone 3 Cards ----------
  // Card 3A: Agent & Applications (Dark-Ink Emphasis)
  out.push(renderCardRect({ ...agent, variant: 'agent' }));
  out.push(`<g transform="translate(${agent.x + 17}, 203) scale(${(22 / 24).toFixed(4)})">
    <rect x="3.5" y="6.5" width="17" height="12" rx="3" fill="#0F172A"/>
    <path d="M12 3v3.5" stroke="#0F172A" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="9" cy="12" r="1.4" fill="#FFFFFF"/>
    <circle cx="15" cy="12" r="1.4" fill="#FFFFFF"/>
    <path d="M9.5 15.2h5" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round"/>
  </g>`);
  out.push(
    `<text data-card-title="1" x="${agent.x + 47}" y="220.5" font-size="${isEn ? 17.5 : 19.5}" font-weight="900" fill="#0F172A">${esc(c.cards.agent.title)}</text>`,
  );
  const agBadgeW = 84;
  const agBadgeX = agent.r - 17 - agBadgeW;
  out.push(`<g data-box="1">
    <rect data-card-badge="1" x="${agBadgeX}" y="200.5" width="${agBadgeW}" height="27" rx="7" fill="#0F172A"/>
    <text x="${agBadgeX + agBadgeW / 2}" y="219" text-anchor="middle" font-size="14.5" font-weight="800" fill="#FFFFFF">${esc(c.cards.agent.badge)}</text>
  </g>`);
  const agChipsInnerW = agent.w - 34 - 16;
  const agChipWidths = isEn
    ? [111, 102, agChipsInnerW - 213]
    : [110, 103, agChipsInnerW - 213];
  let agCursorX = agent.x + 17;
  c.cards.agent.chips.forEach((chip, idx) => {
    const cw = agChipWidths[idx];
    out.push(
      renderChip({
        x: agCursorX,
        y: 242.5,
        w: cw,
        h: 40,
        label: chip,
        fontSize: isEn ? 13 : 15.2,
      }),
    );
    agCursorX += cw + 8;
  });

  // Card 3B: Human-Agent Confirmation + HITL Illustration
  out.push(renderCardRect({ ...exec }));
  if (isEn) {
    out.push(
      `<text data-card-title="1" x="${exec.x + 16}" y="389" font-size="17.5" font-weight="900" fill="#0F172A">${esc(c.cards.execute.title)}</text>`,
    );
    const bulW = 202;
    c.cards.execute.bullets.forEach((bul, idx) => {
      const by = 421 + idx * 53;
      out.push(`<g data-box="1">
        <rect x="${exec.x + 16}" y="${by}" width="${bulW}" height="42" rx="7" fill="#F8FAFC" stroke="#94A3B8" stroke-width="1.4"/>
        <text x="${exec.x + 25}" y="${by + 25.5}" font-size="13.2" font-weight="800" fill="#0F172A">${esc(bul)}</text>
      </g>`);
    });
    const hArtX = exec.x + 16 + bulW + 12;
    const hArtW = exec.r - 16 - hArtX;
    out.push(`<rect x="${hArtX}" y="418" width="${hArtW}" height="156" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.4"/>`);
    out.push(
      `<image href="${artDataUris.hitl}" x="${hArtX + 6}" y="424" width="${hArtW - 12}" height="144" preserveAspectRatio="xMidYMid meet"/>`,
    );
  } else {
    const bulW = 186;
    out.push(
      `<text data-card-title="1" x="${exec.x + 15}" y="409" font-size="18.5" font-weight="900" fill="#0F172A">${esc(c.cards.execute.title)}</text>`,
    );
    c.cards.execute.bullets.forEach((bul, idx) => {
      const by = 428.5 + idx * 52;
      out.push(`<g data-box="1">
        <rect x="${exec.x + 15}" y="${by}" width="${bulW}" height="42" rx="7" fill="#F8FAFC" stroke="#94A3B8" stroke-width="1.4"/>
        <text x="${exec.x + 24}" y="${by + 26.5}" font-size="15.2" font-weight="800" fill="#0F172A">${esc(bul)}</text>
      </g>`);
    });
    const hArtX = exec.x + 15 + bulW + 12;
    const hArtW = exec.r - 15 - hArtX;
    out.push(`<rect x="${hArtX}" y="404" width="${hArtW}" height="156" rx="10" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.4"/>`);
    out.push(
      `<image href="${artDataUris.hitl}" x="${hArtX + 6}" y="410" width="${hArtW - 12}" height="144" preserveAspectRatio="xMidYMid meet"/>`,
    );
  }

  // Card 3C: Execution Records & Provenance
  out.push(renderCardRect({ ...audit }));
  out.push(
    `<text data-card-title="1" x="${audit.x + 16}" y="702" font-size="${isEn ? 17 : 19.5}" font-weight="900" fill="#0F172A">${esc(c.cards.audit.title)}</text>`,
  );
  const auChipsInnerW = audit.w - 32 - 16;
  const auChipWidths = isEn
    ? [106, 108, auChipsInnerW - 214]
    : [110, 130, auChipsInnerW - 240];
  let auCursorX = audit.x + 16;
  c.cards.audit.chips.forEach((chip, idx) => {
    const cw = auChipWidths[idx];
    out.push(
      renderChip({
        x: auCursorX,
        y: 724.5,
        w: cw,
        h: 40,
        label: chip,
        fontSize: isEn ? 13 : 15.2,
      }),
    );
    auCursorX += cw + 8;
  });

  // ---------- 6. Clean Non-Crossing Connectors & Arrowheads ----------
  const pathSvg = (d, { stroke = '#1E293B', width = 3, end = null, start = null, dashed = false, bidir = null } = {}) => {
    const attrs = [
      `d="${d}"`,
      `stroke="${stroke}"`,
      `stroke-width="${width}"`,
      `fill="none"`,
      `stroke-linecap="round"`,
      `stroke-linejoin="round"`,
    ];
    if (dashed) attrs.push(`stroke-dasharray="7 5"`);
    if (start) attrs.push(`marker-start="url(#${start})"`);
    if (end) attrs.push(`marker-end="url(#${end})"`);
    if (bidir) attrs.push(`data-bidir-arrow="${bidir}"`);
    return `<path ${attrs.join(' ')}/>`;
  };

  // 1. Zone 1 Vertical Parallel SQL Pushdown / Query Results
  const vMidY = (acc.b + src.t) / 2;
  const xDown = acc.cx - (isEn ? 78 : 72);
  const xUp = acc.cx + (isEn ? 78 : 72);
  out.push(pathSvg(`M ${xDown} ${acc.b + 1} L ${xDown} ${src.t - 5}`, { width: 3.2, end: 'm-slate' }));
  out.push(pathSvg(`M ${xUp} ${src.t - 1} L ${xUp} ${acc.b + 5}`, { width: 3.2, end: 'm-slate' }));

  // 2. Zone 1 <-> Zone 2 Bidirectional SPARQL <-> View
  const g1x = (zVkg.r + zDyn.l) / 2;
  const topFlowY = acc.t + 80;
  out.push(
    pathSvg(`M ${acc.r + 5} ${topFlowY} L ${obj.l - 5} ${topFlowY}`, {
      width: 3.6,
      start: 'm-slate-start',
      end: 'm-slate',
      bidir: 'virtual',
    }),
  );

  // 3-4. Zone 2 Functions -> Objects & Actions -> Objects
  out.push(pathSvg(`M ${fn.cx} ${fn.t - 1} L ${fn.cx} ${obj.b + 5}`, { width: 3, end: 'm-slate' }));
  out.push(pathSvg(`M ${guard.cx} ${guard.t - 1} L ${guard.cx} ${obj.b + 5}`, { width: 3, end: 'm-slate' }));

  // 5. Zone 2 Functions -> Actions (label sits cleanly ABOVE arrow)
  const midFnY = (fn.cy + guard.cy) / 2 + 12;
  out.push(pathSvg(`M ${fn.r + 1} ${midFnY} L ${guard.l - 5} ${midFnY}`, { width: 3.2, end: 'm-slate' }));

  // 6A. Evolution -> Functions & Actions (Upward dashed amber)
  out.push(pathSvg(`M ${fn.cx} ${evo.t - 1} L ${fn.cx} ${fn.b + 5}`, { stroke: '#C27803', width: 3, end: 'm-amber', dashed: true }));
  out.push(pathSvg(`M ${guard.cx} ${evo.t - 1} L ${guard.cx} ${guard.b + 5}`, { stroke: '#C27803', width: 3, end: 'm-amber', dashed: true }));

  // 6B. Evolution -> Zone 1 DB + Ontop L-fork ONLY (Leftward dashed amber)
  const evoTopY = acc.b - 26;
  out.push(pathSvg(`M ${evo.l - 1} ${evo.cy} L ${src.r + 5} ${evo.cy}`, { stroke: '#C27803', width: 3, end: 'm-amber', dashed: true }));
  out.push(
    pathSvg(`M ${g1x} ${evo.cy} L ${g1x} ${evoTopY} L ${acc.r + 5} ${evoTopY}`, {
      stroke: '#C27803',
      width: 3,
      end: 'm-amber',
      dashed: true,
    }),
  );

  // 7. Zone 2 <-> Zone 3 Bidirectional Request <-> View
  const g2x = (zDyn.r + zApp.l) / 2;
  const agentY = agent.cy;
  out.push(
    pathSvg(`M ${obj.r + 5} ${agentY} L ${agent.l - 5} ${agentY}`, {
      width: 3.6,
      start: 'm-slate-start',
      end: 'm-slate',
      bidir: 'tool',
    }),
  );

  // 8. Zone 2 Actions -> Zone 3 Confirmation (Pass gate)
  const passY = Math.min(guard.cy, exec.b - 36);
  out.push(pathSvg(`M ${guard.r + 1} ${passY} L ${exec.l - 5} ${passY}`, { stroke: '#166534', width: 3.6, end: 'm-pass' }));

  // 9. Zone 3 Vertical Flow (Agent -> Confirmation -> Provenance)
  out.push(pathSvg(`M ${agent.cx} ${agent.b + 1} L ${exec.cx} ${exec.t - 5}`, { width: 3, end: 'm-slate' }));
  out.push(pathSvg(`M ${exec.cx} ${exec.b + 1} L ${audit.cx} ${audit.t - 5}`, { width: 3, end: 'm-slate' }));

  // 10. Clean Closed-Loop Bottom Writeback Line ONLY from Provenance back into Zone 1 DB (NO fork into Evolution)
  const loopY = 842;
  out.push(
    pathSvg(`M ${audit.cx} ${audit.b + 1} L ${audit.cx} ${loopY} L ${src.cx} ${loopY} L ${src.cx} ${src.b + 5}`, {
      width: 3.8,
      end: 'm-slate',
    }),
  );

  // ---------- 7. High-Contrast Edge Labels ----------
  out.push(renderEdgePill(xDown, vMidY, c.edges.sqlDown, { fontSize: isEn ? 13 : 14.5 }));
  out.push(renderEdgePill(xUp, vMidY, c.edges.sqlUp, { fontSize: isEn ? 13 : 14.5 }));
  out.push(
    renderEdgeBoxTwoLine(g1x, topFlowY, c.edges.virtual, {
      fontSize: isEn ? 13.5 : 14.5,
      w: 72,
      h: 46,
      bidirName: 'virtual',
    }),
  );
  out.push(renderEdgePill(fn.cx, (obj.b + fn.t) / 2, c.edges.read, { fontSize: isEn ? 13 : 14.5 }));
  out.push(renderEdgePill(guard.cx, (obj.b + guard.t) / 2, c.edges.actObj, { fontSize: isEn ? 13 : 14.5 }));
  out.push(
    renderEdgePill((fn.r + guard.l) / 2, midFnY - 24, c.edges.eval, {
      fontSize: isEn ? 12 : 14.5,
      padX: isEn ? 14 : 20,
    }),
  );
  out.push(
    renderEdgePill((fn.cx + guard.cx) / 2, (fn.b + evo.t) / 2, c.edges.evoUp, {
      tone: 'amber',
      fontSize: isEn ? 13 : 14.5,
    }),
  );
  out.push(
    renderEdgeBoxTwoLine(g1x, (evoTopY + evo.cy) / 2, c.edges.evoLeft, {
      tone: 'amber',
      fontSize: isEn ? 13 : 14,
      w: 98,
      h: 46,
    }),
  );
  out.push(
    renderEdgeBoxTwoLine(g2x, agentY, c.edges.tool, {
      fontSize: isEn ? 13 : 14.5,
      w: 72,
      h: 46,
      bidirName: 'tool',
    }),
  );
  out.push(
    renderEdgePill(g2x, passY, c.edges.pass, {
      tone: 'pass',
      fontSize: isEn ? 13.5 : 14.5,
    }),
  );
  out.push(
    renderEdgePill((src.cx + audit.cx) / 2, loopY, c.edges.feedback, {
      fontSize: isEn ? 13.8 : 14.5,
      padX: 24,
    }),
  );

  out.push('</svg>');
  return out.join('\n') + '\n';
}
