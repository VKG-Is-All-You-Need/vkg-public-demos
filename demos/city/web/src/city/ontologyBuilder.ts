import { escapeHtml as esc } from 'vkg-3d-layers/html';
import { tr } from '../i18n/runtime';
import { offlineNote, sourceCatalog, type SourceDescriptor } from '../lib/city/sourceCatalog';
import type { SourceId } from '../lib/city/sources';
import type { CityEngine } from '../engine/cityEngine';
import type { CaseId } from '../engine/rcaCases';
import { semanticKey } from '../engine/graphWiki';
import { layoutGraph, readBuilderGraph, renderGraph, stageClasses, type BuilderData } from './builderGraph';
import { renderWikiDossierHtml, populateGraphText } from './wikiView';

export async function showSample(
  host: HTMLElement,
  src: SourceDescriptor,
  engine: CityEngine,
  time: number,
  connected: boolean,
  key?: string,
) {
  host.innerHTML = `<header><strong>${src.modality}</strong><code>${src.mime}</code></header>
 <div class="sample-grid"><pre></pre><div>${src.classes.map((c) => `<code>${c}</code>`).join('')}</div></div>
 <footer>${offlineNote()}</footer>`;
  const pre = host.querySelector('pre')!;
  pre.textContent = '…';
  try {
    pre.textContent = connected
      ? await src.readSample(engine, time, key)
      : tr('数据源未接入', 'Source disconnected');
  } catch (e) {
    pre.textContent = String(e);
  }
}
interface Host {
  engine: () => CityEngine | null;
  context: () => { simTime: number; sources: ReadonlySet<SourceId>; detail: boolean };
  evolve: () => Promise<unknown>;
  locate: (key: string) => void;
  rca: (id: CaseId) => void;
}
const titles = () => [
  tr('空间底图', 'Spatial base'),
  tr('业务与交通时序', 'Business & traffic'),
  tr('物联网与接口', 'IoT & APIs'),
  tr('文档、事件与动作', 'Docs, events & actions'),
  tr('运行时演进', 'Live evolution'),
];
const subtitles = () => [
  'GeoJSON',
  'PostgreSQL · TimescaleDB',
  'MQTT · REST API',
  'OWL-Time · PROV-O · SHACL',
  'v1.1 · MQTT · FS-01',
];
const defaults = [
  'building:10',
  'company:starlight',
  'sensor:E05',
  'event:er_congestion',
  'event:culvert_flooding',
];

export function createBuilder(el: HTMLElement, host: Host, signal: AbortSignal) {
  let step = 1,
    filter = 0,
    timer = 0,
    watch = 0,
    seq = 0,
    wikiSeq = 0,
    revision = '',
    selected = defaults[0],
    sample = '',
    busy = false;
  let data: BuilderData | undefined;
  const get = (selector: string) => el.querySelector<HTMLElement>(selector)!;
  const connected = (s: SourceDescriptor) => host.context().sources.has(s.toggle);
  const version = () => host.engine()?.getActiveVersion();
  const active = () => step === 5 && version() === 'v1.1';
  const stop = () => {
    clearInterval(timer);
    timer = 0;
  };
  const hide = () => {
    stop();
    clearInterval(watch);
    watch = 0;
    seq++;
    wikiSeq++;
  };
  signal.addEventListener('abort', hide, { once: true });
  async function details() {
    const engine = host.engine(),
      ticket = ++wikiSeq;
    if (!engine || !data) return;
    const pane = get('.ob-detail');
    delete pane.dataset.entity;
    const cls = selected.startsWith('class:') ? selected.slice(6) : '';
    const key = cls ? data.keys[cls] : selected;
    const spec = stageClasses(step).find((c) => c.cls === ':' + cls);
    pane.innerHTML = spec
      ? `<h3>${spec.cls}</h3><p>${spec.source.modality} · ${spec.source.minVersion}</p><code>${spec.source.relations.join(' · ')}</code>`
      : '';
    if (!key || (!active() && key.startsWith('flood_sensor:') && version() !== 'v1.1')) {
      pane.insertAdjacentHTML(
        'beforeend',
        `<p>${tr('等待可用实例', 'Awaiting an available instance')}</p>
 <details class="wiki-yaml" open><summary>RDF / Turtle</summary><pre class="wiki-yaml-pre">${esc('<https://vkg.city/ontology#' + cls + '> a <http://www.w3.org/2002/07/owl#Class> .')}</pre></details>`,
      );
      return;
    }
    const wiki = await engine.getEntityWiki(key, host.context());
    if (ticket !== wikiSeq) return;
    pane.dataset.entity = key;
    const bridge = wiki.caseId
      ? `<button data-case="${wiki.caseId}">${tr('打开根因分析', 'Open RCA')} ↗</button>`
      : !semanticKey.test(key)
        ? `<button data-locate="${esc(key)}">${tr('在 3D 中定位', 'Locate in 3D')} ↗</button>`
        : '';
    pane.insertAdjacentHTML(
      'beforeend',
      `<div class="ob-bridge"><b>ENTITY WIKI</b>${bridge}</div>` +
        renderWikiDossierHtml(wiki, {
          simTime: host.context().simTime,
          collapsed: false,
          canBack: false,
          canForward: false,
          openLists: new Set(wiki.ledgers.filter((l) => l.rows.length > 100).map((l) => l.type)),
        }),
    );
    populateGraphText(pane, wiki);
    const rdf = pane.querySelector<HTMLDetailsElement>('[data-rdf]');
    if (rdf) {
      rdf.open = semanticKey.test(key);
      pane.querySelector('.wiki-section')?.after(rdf);
    }
    pane.scrollTop = 0;
    if (
      matchMedia('(max-width:800px)').matches &&
      el.contains(document.activeElement) &&
      document.activeElement?.hasAttribute('data-node')
    )
      pane.scrollIntoView({ block: 'nearest' });
  }
  function preview() {
    const panel = get('.ob-preview');
    panel.hidden = !sample;
    if (!sample || !host.engine()) return;
    const src = sourceCatalog[sample as keyof typeof sourceCatalog];
    panel.innerHTML = `<button data-control="close" aria-label="${tr('关闭', 'Close')}">×</button><div class="source-payload"></div>`;
    void showSample(
      get('.source-payload'),
      src,
      host.engine()!,
      host.context().simTime,
      connected(src),
      selected,
    );
  }
  function draw() {
    const sources = Object.values(sourceCatalog).filter((s) => s.stage <= step);
    const graph = data ? layoutGraph(data, step, filter) : null;
    const buttons = [
      tr('全部', 'All'),
      tr('本体骨架', 'Classes'),
      tr('根因与事件', 'Causes & events'),
      tr('时间与动作', 'Time & actions'),
    ];
    const rule =
      step === 4
        ? tr(
            'SHACL · 时间区间起点早于终点，动作须有审计哈希',
            'SHACL · Ordered intervals and audited actions',
          )
        : step === 5
          ? tr('SHACL · 水深非负，关联泵站可用', 'SHACL · Nonnegative depth and an operational pump')
          : subtitles()[step - 1];
    const focus = (document.activeElement as HTMLElement)?.dataset;
    el.innerHTML = `<div class="ob-heading"><div><small>VKG / 0${step} — 05</small><h1>${tr('本体构造与图谱', 'Ontology Builder')}</h1></div>
 <div class="ob-controls"><button data-control="reset">↺ ${tr('重置演示', 'Reset')}</button>
 <button data-control="play">${timer ? tr('暂停', 'Pause') : tr('播放', 'Play')} ${timer ? 'Ⅱ' : '▷'}</button>
 <button data-control="prev" ${step === 1 ? 'disabled' : ''}>← ${tr('上一步', 'Prev')}</button>
 <button data-control="next" ${step === 5 ? 'disabled' : ''}>${tr('下一步', 'Next')} →</button></div></div>
 <nav class="ob-steps">${titles()
   .map(
     (t, i) =>
       `<button data-step="${i + 1}" aria-current="${step === i + 1 ? 'step' : 'false'}"><i>${step > i + 1 ? '✓' : '0' + (i + 1)}</i><span>${t}<small>${subtitles()[i]}</small></span></button>`,
   )
   .join('')}</nav>
 <div class="ob-grid"><aside class="ob-sources"><h2>${tr('异构数据源', 'Data sources')} <small>${String(sources.length).padStart(2, '0')}</small></h2>
 ${sources
   .map(
     (
       s,
     ) => `<button data-preview="${s.id}" class="${s.stage === step ? 'new' : ''}" aria-pressed="${sample === s.id}" title="${s.mime}">
 <b>${s.badge}</b><span>${s.name}<small>${connected(s) ? s.modality : tr('未接入', 'Offline')}</small></span>↗</button>`,
   )
   .join('')}
 <footer>${offlineNote()}</footer></aside>
 <section class="ob-canvas"><div class="ob-filter">${buttons.map((b, i) => `<button data-filter="${i}" ${i > 1 && step < 4 ? 'disabled' : ''} aria-pressed="${filter === i}">${b}</button>`).join('')}</div>
 <div class="ob-rule">${rule} ${step === 5 ? `<button data-control="evolve" ${active() || busy || !data ? 'disabled' : ''}>${active() ? '✓ v1.1 · FS-01' : busy ? '…' : tr('演进至 v1.1', 'Evolve to v1.1')}</button>` : ''}</div>
 <div class="ob-map">${graph ? renderGraph(graph, step, selected) : `<p role="status">${tr('正在加载本地图谱…', 'Loading the local graph…')}</p>`}</div>
 <div class="ob-preview" hidden></div><footer>${tr('实线 · 关联　虚线 · 候选根因　点击节点查看档案', 'Solid · Link　Dashed · Candidate cause　Select a node for its Wiki')}</footer>
 </section><aside class="ob-detail" aria-live="polite"></aside></div>`;
    if (focus)
      for (const prop of ['step', 'filter', 'control', 'preview'])
        if (focus[prop])
          el
            .querySelector<HTMLElement>('[data-' + prop + '="' + focus[prop] + '"]')
            ?.focus({ preventScroll: true });
    preview();
    void details().catch(error);
  }
  function error(e: unknown) {
    get('.ob-detail').textContent = String(e);
  }
  async function refresh() {
    const ticket = ++seq,
      engine = host.engine();
    if (!engine) {
      draw();
      return;
    }
    const { sources, detail, simTime } = host.context();
    const stamp = await engine.graphRevision();
    const result = await readBuilderGraph(engine, sources, detail, simTime);
    if (ticket !== seq) return;
    revision = stamp;
    data = result;
    if (selected.startsWith('flood_sensor:') && !active()) selected = defaults[step - 1];
    draw();
  }
  function show() {
    draw();
    void refresh().catch(error);
    if (!watch)
      watch = window.setInterval(async () => {
        const engine = host.engine();
        if (!engine || !watch || busy) return;
        try {
          const stamp = await engine.graphRevision();
          if (watch && stamp !== revision && !busy) await refresh();
        } catch (e) {
          if (watch) error(e);
        }
      }, 1200);
  }
  function advance(next: number) {
    if (next !== step) get('.ob-map')?.scrollTo(0, 0);
    step = Math.max(1, Math.min(next, 5));
    filter = 0;
    sample = '';
    if (step === 5) stop();
    selected = active() ? 'flood_sensor:FS-01' : defaults[step - 1];
    draw();
  }
  function choose(key: string) {
    selected = key;
    if (data) {
      const map = get('.ob-map');
      const restoreFocus = map.contains(document.activeElement);
      map.innerHTML = renderGraph(layoutGraph(data, step, filter), step, selected);
      if (restoreFocus) map.querySelector<SVGElement>('[aria-pressed=true]')?.focus({preventScroll:true});
    }
    void details().catch(error);
  }
  el.addEventListener(
    'keydown',
    (ev) => {
      const node = (ev.target as Element).closest<HTMLElement>('[data-node]');
      if (node && (ev.key === 'Enter' || ev.key === ' ')) {
        ev.preventDefault();
        choose(node.dataset.node!);
      }
    },
    { signal },
  );
  el.addEventListener(
    'click',
    async (ev) => {
      ev.stopPropagation();
      const target = (ev.target as Element).closest<HTMLElement>('button,[data-node]');
      if (!target) return;
      const d = target.dataset;
      if (d.step) {
        stop();
        advance(Number(d.step));
        return;
      }
      if (d.filter) {
        filter = Number(d.filter);
        draw();
        return;
      }
      if (d.preview) {
        sample = sample === d.preview ? '' : d.preview;
        draw();
        return;
      }
      if (d.node || d.wikiLink) {
        choose((d.node ?? d.wikiLink)!);
        return;
      }
      if (d.locate) {
        host.locate(d.locate);
        return;
      }
      if (d.case) {
        host.rca(d.case as CaseId);
        return;
      }
      switch (d.control) {
        case 'close':
          sample = '';
          draw();
          break;
        case 'reset':
          stop();
          advance(1);
          break;
        case 'prev':
        case 'next':
          stop();
          advance(step + (d.control === 'prev' ? -1 : 1));
          break;
        case 'play':
          if (timer) stop();
          else {
            if (step === 5) advance(1);
            timer = window.setInterval(() => advance(step + 1), 3800);
          }
          draw();
          break;
        case 'evolve':
          busy = true;
          draw();
          try {
            await host.evolve();
            if (active()) {
              selected = 'flood_sensor:FS-01';
              sample = '';
            }
            busy = false;
            if (watch) await refresh();
          } catch (e) {
            busy = false;
            draw();
            error(e);
          }
      }
    },
    { signal },
  );
  return { show, hide, refresh, choose };
}
