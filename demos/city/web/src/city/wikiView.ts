import {sourceCatalog} from '../lib/city/sourceCatalog';
/**
 * Renders the LLM Wiki Entity Dossier inside `[data-city-card]` for `demos/city`.
 *
 * Security: ALL dynamic strings (entity titles, YAML, notes, LLM text, SQL, hashes)
 * pass through `escapeHtml` before insertion — zero unescaped HTML rendering.
 */
import type { WikiLedger } from '../engine/wikiRecords';
import { urbanMetrics } from '../engine/urbanSeries';
import { escapeHtml } from 'vkg-3d-layers/html';
import type { EntityTimeSeriesResult } from '../engine/cityQueriesPg';
import type { EntityWikiDossier, WikiLinkItem, WikiNoteEntry } from '../engine/cityWiki';
import { getToolDescriptor } from '../engine/toolRegistry';
import { tCity } from '../i18n/dict';
import { currentLang, tr } from '../i18n/runtime';
import { sourceById } from '../lib/city/sources';
import { DAY, DAY_END, dayOf, formatTime } from '../lib/city/time';

const CHEVRON_DOWN =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const CHEVRON_UP =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>';
const CLOSE_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

function sourceColor(source: string): string {
  if (source === 'ops') return '#38bdf8';
  if (source === 'hydro_ext') return '#06b6d4';
  return sourceById.get(source as Parameters<typeof sourceById.get>[0])?.color ?? '#9fb0bd';
}

function sourceLabel(source: string): string {
  if (source === 'gis') return tr('城市基础数据', 'City GIS');
  if (source === 'weather') return tr('气象观测', 'Weather');
  if (source === 'ops') return tr('城市调度 ops', 'City Ops');
  if (source === 'hydro_ext') return tr('内涝扩展 hydro_ext', 'Hydro Ext v1.1');
  return sourceById.get(source as Parameters<typeof sourceById.get>[0])?.name ?? source;
}

function renderSparklineSvg(ts: EntityTimeSeriesResult, simTime: number): string {
  const pts = ts.points;
  const labels = urbanMetrics[ts.metric];
  const metric = labels ? tr(labels[0], labels[1]) : ts.metric;
  const unit = ts.metric === 'visitor_density' ? tr('人/公顷', 'people/ha') : ts.unit;
  const decimals = ts.metric === 'visitor_density' ? 2 : ts.unit === '' ? 0 : 1;
  if (labels && !pts.length) return '<p class="wiki-empty">' + tr('趋势数据源未接入', 'Trend source disconnected') + '</p>';
  if (pts.length === 0) {
    return `<p class="wiki-empty">${escapeHtml(tr('暂无当日时序采样点。', 'No time-series points for this day.'))}</p>`;
  }

  const w = 300;
  const h = 68;
  const padX = 8;
  const padY = 8;
  const dayStart = dayOf(simTime) * DAY;
  const daySpan = DAY_END;

  const vals = pts.map((p) => p.value);
  if (ts.threshold !== null) vals.push(ts.threshold);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const span = Math.max(1, rawMax - rawMin);
  const minVal = rawMin - span * 0.12;
  const maxVal = rawMax + span * 0.12;

  const xOf = (t: number) =>
    padX + Math.max(0, Math.min(1, (t - dayStart) / daySpan)) * (w - padX * 2);
  const yOf = (v: number) =>
    h - padY - ((v - minVal) / (maxVal - minVal)) * (h - padY * 2);

  const coords = pts.map((p) => `${xOf(p.simTime).toFixed(1)},${yOf(p.value).toFixed(1)}`);
  const areaCoords = [
    `${xOf(pts[0].simTime).toFixed(1)},${h - padY}`,
    ...coords,
    `${xOf(pts[pts.length - 1].simTime).toFixed(1)},${h - padY}`,
  ].join(' ');

  const thresholdY = ts.threshold !== null ? yOf(ts.threshold) : null;
  const curX = xOf(simTime);
  const curVal = ts.currentValue ?? pts[pts.length - 1].value;
  const curY = yOf(curVal);
  const exceeds =
    ts.threshold !== null &&
    (ts.metric === 'avg_speed_kmh' ? curVal < ts.threshold : curVal >= ts.threshold);
  const strokeColor = exceeds ? '#f43f5e' : '#49bbdd';

  return `
    <div class="wiki-spark-box">
      <div class="wiki-spark-head">
        <span class="wiki-spark-metric">${escapeHtml(metric)}</span>
        <span class="wiki-spark-val ${exceeds ? 'is-alert' : ''}">
          ${curVal.toFixed(decimals)} ${escapeHtml(unit)}
          ${ts.threshold !== null ? `<em>(${escapeHtml(tr('阈值', 'limit'))} ${ts.threshold})</em>` : ''}
        </span>
      </div>
      <svg class="wiki-sparkline" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHtml(metric)}">
        ${
          thresholdY !== null
            ? `<line x1="${padX}" y1="${thresholdY.toFixed(1)}" x2="${w - padX}" y2="${thresholdY.toFixed(1)}" stroke="#f59e0b" stroke-width="1" stroke-dasharray="4 3" opacity="0.75" />`
            : ''
        }
        <polygon points="${areaCoords}" fill="${strokeColor}" opacity="0.16" />
        <polyline points="${coords.join(' ')}" fill="none" stroke="${strokeColor}" stroke-width="2" stroke-linejoin="round" />
        <line x1="${curX.toFixed(1)}" y1="4" x2="${curX.toFixed(1)}" y2="${h - 4}" stroke="currentColor" stroke-opacity="0.25" stroke-width="1" />
        <circle cx="${curX.toFixed(1)}" cy="${curY.toFixed(1)}" r="3.6" fill="${strokeColor}" stroke="#ffffff" stroke-width="1.3" />
      </svg>
      <div class="wiki-spark-axis">
        <span>00:00</span>
        <span>${escapeHtml(formatTime(simTime))}</span>
        <span>24:00</span>
      </div>
    </div>`;
}

function inlineLink(ref: WikiLinkItem): string {
  return `<button type="button" class="wiki-inline" data-wiki-link="${escapeHtml(ref.targetKey)}"
    title="${escapeHtml(tr(ref.relationZh, ref.relationEn))}">${escapeHtml(tr(ref.labelZh, ref.labelEn))}</button>`;
}

function renderLedger(log: WikiLedger, open: boolean) {
  const count = log.rows.length;
  const summary = {
    visits: tr(`查看今日累计 ${count} 条客流明细`, `View all ${count} visits today`),
    access: tr(`今日门禁记录 · ${count} 条`, `Today's badge events · ${count}`),
    journey: tr(`今日行程与打卡 · ${count} 条`, `Today's journey and check-ins · ${count}`),
    passages: tr(`今日通行记录 · ${count} 条`, `Today's passages · ${count}`),
  }[log.type];
  if (!open && count > 100) {
    return `<details class="wiki-ledger" data-wiki-list="${log.type}" data-total="${count}" data-deferred>
      <summary>${escapeHtml(summary)} <small>${tr('PGlite', 'PGlite')}</small></summary></details>`;
  }
  const kinds: Record<string, string> = {
    in: tr('签到', 'In'), out: tr('签退', 'Out'), board: tr('上车', 'Board'), alight: tr('下车', 'Alight'),
    transfer: tr('换乘', 'Transfer'), shop: tr('进店', 'Entry'), home: tr('居家', 'Home'),
    work: tr('到岗', 'Work'), visit: tr('到访', 'Visit'), event: tr('活动', 'Event'),
    run: tr('跑步', 'Run'), stroll: tr('散步', 'Walk'), drive: tr('驾驶', 'Drive'),
    bus: tr('乘车', 'Bus'), taxi: tr('打车', 'Taxi'), ride: tr('乘车', 'Ride'),
  };
  return `<details class="wiki-ledger" data-wiki-list="${log.type}" data-total="${count}" ${open ? 'open' : ''}>
    <summary>${escapeHtml(summary)} <small>${tr('PGlite', 'PGlite')}</small></summary>
    <div class="wiki-ledger-scroll">
      <table>
        <thead><tr><th>${tr('时间', 'Time')}</th><th>${tr('记录编号', 'Record ID')}</th><th>${tr('类型', 'Type')}</th>
        <th>${log.type === 'journey' ? tr('对象', 'Place') : tr('人员', 'Person')}</th></tr></thead>
        <tbody>${log.rows.map(r => `<tr data-record-id="${escapeHtml(r.id)}">
          <td>${formatTime(r.time)}:${String(Math.floor(r.time % 60)).padStart(2, '0')}</td>
          <td>${escapeHtml(r.id)}</td><td>${escapeHtml(kinds[r.kind] ?? tr('到访', 'Visit'))}</td>
          <td>${inlineLink(r.link)}</td></tr>`).join('')}</tbody>
      </table>
      ${!count ? `<p class="wiki-empty">${tr('截至此刻暂无记录', 'No records yet')}</p>` : ''}
    </div>
  </details>`;
}

function renderLinkPills(links: readonly WikiLinkItem[], emptyMsg: string): string {
  if (links.length === 0) {
    return `<p class="wiki-empty">${escapeHtml(emptyMsg)}</p>`;
  }
  return `<div class="wiki-links">${links
    .map(
      (link) => `
      <button type="button" class="wiki-link-pill" data-wiki-link="${escapeHtml(link.targetKey)}">
        <span class="wiki-link-rel">${escapeHtml(tr(link.relationZh, link.relationEn))}</span>
        <span class="wiki-link-name">[[${escapeHtml(tr(link.labelZh, link.labelEn))}]]</span>
      </button>`,
    )
    .join('')}</div>`;
}

function renderNoteItem(note: WikiNoteEntry, openNoteIds?: ReadonlySet<string>): string {
  const statusBadge =
    note.status === 'rolled_back'
      ? `<span class="wiki-badge">${escapeHtml(tr('已撤回', 'UNDONE'))}</span>`
      : note.status === 'rejected'
      ? `<span class="wiki-badge is-rejected">${escapeHtml(tr('护栏拦截', 'BLOCKED'))}</span>`
      : note.status === 'evolved'
        ? `<span class="wiki-badge is-evolved">${escapeHtml(tr('本体演进', 'EVOLVED'))}</span>`
        : note.status === 'agent_note'
          ? `<span class="wiki-badge is-agent">${escapeHtml(tr('智能体笔记', 'AGENT'))}</span>`
          : `<span class="wiki-badge is-committed">${escapeHtml(tr('已提交', 'COMMITTED'))}</span>`;
  const delta = tr(note.deltaSummaryZh, note.deltaSummaryEn);
  const isOpen = openNoteIds?.has(note.noteId) ? ' open' : '';

  return `
    <li class="wiki-note is-${escapeHtml(note.status)}">
      <div class="wiki-note-head">
        ${statusBadge}
        <strong>${escapeHtml(tr(note.titleZh, note.titleEn))}</strong>
        <span class="wiki-note-time">${escapeHtml(formatTime(note.simTime))} · ${escapeHtml(note.semanticVersion)}</span>
      </div>
      <p class="wiki-note-body">${escapeHtml(tr(note.bodyZh, note.bodyEn))}</p>
      ${delta ? `<p class="wiki-note-delta">${escapeHtml(delta)}</p>` : ''}
      ${
        note.entryHash
          ? `<details class="wiki-note-proof" data-note-proof-id="${escapeHtml(note.noteId)}"${isOpen}>
              <summary>${escapeHtml(tr(`PROV-O 证据 (${note.auditId ?? ''})`, `PROV-O Proof (${note.auditId ?? ''})`))}</summary>
              <div class="wiki-proof-code">
                <div><span>${escapeHtml(tr('执行者：', 'author: '))}</span> ${escapeHtml(note.authorLabel)}</div>
                <div><span>${escapeHtml(tr('哈希：', 'hash: '))}</span> <code>${escapeHtml(note.entryHash.slice(0, 20))}…</code></div>
                ${note.executedSql ? `<div><span>SQL:</span> <code>${escapeHtml(note.executedSql)}</code></div>` : ''}
              </div>
            </details>`
          : ''
      }
    </li>`;
}

export function renderWikiDossierHtml(
  wiki: EntityWikiDossier,
  options: {
    simTime: number;
    collapsed: boolean;
    canBack: boolean;
    canForward: boolean;
    yamlOpen?: boolean;
    openLists?: ReadonlySet<string>;
    openNoteIds?: ReadonlySet<string>;
  },
): string {
  const title = tr(wiki.titleZh, wiki.titleEn);
  const kind = tr(wiki.kindZh, wiki.kindEn);
  const outgoingHtml = renderLinkPills(wiki.outgoingLinks, tr('无出向关联', 'No outgoing links'));
  // A visit ledger already provides every visitor link, including repeat
  // visits. Keep long reverse indexes compact while preserving the graph.
  const manyVisits = wiki.ledgers.some(l => l.rows.length > 100);
  const backlinksHtml = renderLinkPills(manyVisits ? wiki.backlinks.slice(0, 15) : wiki.backlinks, tr('无反向引用', 'No backlinks'));

  const privatePerson = !wiki.detail && wiki.selection.type === 'person';
  const factsHtml = wiki.facts.filter(f=>!f.capacity).map((f, i) => {
    const links = f.connected ? f.links ?? [] : [];
    const label = tr(f.labelZh, f.labelEn);
    const value = f.connected ? tr(f.valueZh, f.valueEn) : tr('数据源未接入', 'Source disconnected');
    const extra = links.slice(3);
    return `<li class="${f.connected ? '' : 'is-off'}" style="--source:${sourceColor(f.source)}">
      <span class="card-source">${escapeHtml(sourceLabel(f.source))} · ${sourceCatalog[f.source].badge}</span>
      <div class="card-text"><strong>${escapeHtml(label)}${f.labelLink && f.connected ? ' ' + inlineLink(f.labelLink) : ''}</strong>
        ${escapeHtml(value)} ${links.slice(0, 3).map(inlineLink).join(' ')}
        ${extra.length ? `<details class="wiki-more" data-wiki-list="row-${i}" ${options.openLists?.has('row-' + i) ? 'open' : ''}>
          <summary>${tr('另 ' + extra.length + ' 个', extra.length + ' more')}</summary>
          ${extra.map(inlineLink).join(' ')}</details>` : ''}
      </div></li>`;
  }).join('');
  const ledgers = wiki.ledgers.map(log => renderLedger(log, options.openLists
    ? options.openLists.has(log.type) : log.type === 'access' || log.type === 'journey')).join('');

  const quickToolsHtml = wiki.quickTools
    .map((ref) => {
      const desc = getToolDescriptor(ref.toolId);
      if (!desc) return '';
      const isDanger = ref.toolId === 'close_road_corridor';
      return `<button
        type="button"
        class="wiki-tool-btn${isDanger ? ' is-danger' : ''}"
        data-wiki-tool="${escapeHtml(ref.toolId)}"
        data-wiki-tool-args="${escapeHtml(JSON.stringify(ref.defaultArgs))}"
      >${escapeHtml(tr(desc.labelZh, desc.labelEn))}</button>`;
    })
    .filter(Boolean)
    .join('');

  const notesHtml =
    wiki.notes.length > 0
      ? `<ul class="wiki-notes" role="list">${wiki.notes.map((n) => renderNoteItem(n, options.openNoteIds)).join('')}</ul>`
      : `<p class="wiki-empty">${escapeHtml(tr('暂无审计记录', 'No audit entries'))}</p>`;

  const dragHint = tCity(currentLang(), 'ui.cardDragHint');
  const collapseLabel = options.collapsed
    ? tr('展开档案', 'Expand Wiki')
    : tr('收起档案', 'Collapse Wiki');
  const closeLabel = tr('关闭档案', 'Close Wiki');

  return `
    <div class="wiki-nav-row" data-card-drag-handle="" title="${escapeHtml(dragHint)}">
      <div class="wiki-nav-left">
        <span class="card-drag-grip" aria-hidden="true">⋮⋮</span>
        <div class="wiki-nav-history">
          <button type="button" class="wiki-nav-btn" data-wiki-back ${options.canBack ? '' : 'disabled'} title="${escapeHtml(tr('后退', 'Back'))}">${escapeHtml(tr('后退', 'Back'))}</button>
          <button type="button" class="wiki-nav-btn" data-wiki-forward ${options.canForward ? '' : 'disabled'} title="${escapeHtml(tr('前进', 'Forward'))}">${escapeHtml(tr('前进', 'Forward'))}</button>
        </div>
      </div>
      <div class="card-actions">
        <button ${/^(event|time|action-type|doc|action):/.test(wiki.entityKey)?'hidden':''} type="button" class="card-close" data-wiki-fly title="${escapeHtml(tr('聚焦 3D 视角', 'Fly 3D Camera'))}" aria-label="${escapeHtml(tr('聚焦 3D 视角', 'Fly 3D Camera'))}">◎</button>
        <button type="button" class="card-close" data-card-collapse aria-expanded="${!options.collapsed}" aria-label="${escapeHtml(collapseLabel)}" title="${escapeHtml(collapseLabel)}">${options.collapsed ? CHEVRON_UP : CHEVRON_DOWN}</button>
        <button type="button" class="card-close" data-card-close aria-label="${escapeHtml(closeLabel)}" title="${escapeHtml(closeLabel)}">${CLOSE_ICON}</button>
      </div>
    </div>

    <div class="card-head" data-card-drag-handle="" title="${escapeHtml(dragHint)}">
      <div>
        <p class="card-kind">${escapeHtml(kind)} · <span class="wiki-ver-pill">${escapeHtml(wiki.semanticVersion)}</span></p>
        <h3 class="card-title">${escapeHtml(title)}</h3>
      </div>
    </div>

    ${privatePerson ? `<p class="card-iri">${tr('已脱敏', 'Masked')}</p>` : ''}

    <div class="wiki-body">
      ${wiki.documentText?'<pre data-doc-text></pre>':''}
      ${!privatePerson && wiki.turtle?'<details class="wiki-yaml" data-rdf><summary>RDF / Turtle</summary><pre class="wiki-yaml-pre"></pre></details>':''}
      ${!wiki.detail ? `<button type="button" class="wiki-unmask" data-wiki-detail>
        ${tr('聚合模式 · 显示人员明细', 'Aggregate mode · Show names')}</button>` : ''}
      <details ${privatePerson ? 'hidden' : ''} class="wiki-yaml" data-wiki-frontmatter${options.yamlOpen ? ' open' : ''}>
        <summary>${escapeHtml(tr('本体元数据 · YAML', 'Ontology metadata · YAML'))}</summary>
        <p class="card-iri"><code>${privatePerson ? '' : escapeHtml(wiki.entityKey)}</code><span>${escapeHtml(wiki.className)}</span></p>
        <pre class="wiki-yaml-pre"><code>${privatePerson ? '' : escapeHtml(wiki.yamlFrontmatter)}</code></pre>
      </details>

      <section class="wiki-section">

        <ul class="card-rows" role="list">${factsHtml}</ul>
        ${ledgers}
        ${privatePerson || !wiki.timeSeries.metric ? '' : renderSparklineSvg(wiki.timeSeries, options.simTime)}
        ${wiki.secondarySeries ? renderSparklineSvg(wiki.secondarySeries, options.simTime) : ''}
      </section>

      <section class="wiki-section">
        <p class="wiki-section-title">${escapeHtml(tr('对象关系', 'Entity links'))}</p>
        <div class="wiki-links-group">
          <span class="wiki-links-sub">${escapeHtml(tr('关联对象', 'Linked'))}</span>
          ${outgoingHtml}
        </div>
        <div class="wiki-links-group">
          <span class="wiki-links-sub">${escapeHtml(tr('反向引用', 'Backlinks'))}</span>
          ${backlinksHtml}
          ${manyVisits && wiki.backlinks.length > 15 ? `<p class="wiki-empty">${tr('全部访客链接见上方明细', 'All visitor links are in the ledger above.')}</p>` : ''}
        </div>
      </section>

      ${
        quickToolsHtml
          ? `<section class="wiki-section">
              <p class="wiki-section-title">${escapeHtml(tr('本体工具', 'Tools'))}</p>
              <div class="wiki-tools-row">${quickToolsHtml}</div>
            </section>`
          : ''
      }

      <section class="wiki-section">
        <p class="wiki-section-title">${escapeHtml(tr(`操作与审计 (${wiki.notes.length})`, `Activity and audit (${wiki.notes.length})`))}</p>
        ${notesHtml}
      </section>

      <p class="card-foot">
        <button type="button" class="to-layers" data-city-to-layers>${escapeHtml(tr('分层视图', 'Layered view'))}</button>
      </p>
    </div>
  `;
}

// Document excerpts are untrusted plain text, including Markdown syntax.
export function populateGraphText(root:HTMLElement,wiki:EntityWikiDossier){
 const excerpt=root.querySelector('[data-doc-text]');
 if(excerpt && wiki.documentText) excerpt.textContent=wiki.documentText[currentLang()];
 const pre=root.querySelector('[data-rdf] pre');
 if(!pre||!wiki.turtle)return;
 const parts=wiki.turtle.split(/(<https:\/\/vkg\.city\/entity\/[\w-]+\/[\w-]+>)/);
 for(const part of parts){
 if(!part.startsWith('<https://vkg.city/entity/')){pre.append(part);continue;}
 const key=part.slice('<https://vkg.city/entity/'.length,-1).replace('/',':');
 const button=document.createElement('button');
 button.dataset.wikiLink=key;button.textContent=part;button.title=key;
 pre.append(button);
 }
}
