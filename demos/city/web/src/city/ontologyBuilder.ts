import { versionComparison, type VersionChange } from './changeComparison';
import { escapeHtml as esc } from 'vkg-3d-layers/html';
import { tr } from '../i18n/runtime';
import { offlineNote, sourceCatalog, type SourceDescriptor } from '../lib/city/sourceCatalog';
import type { SourceId } from '../lib/city/sources';
import type { CityEngine } from '../engine/cityEngine';
import type { CaseId } from '../engine/rcaCases';
import { semanticKey } from '../engine/graphWiki';
import { readBuilderGraph, renderGraph, stageDelta, stageClasses, type BuilderData } from './builderGraph';
import { addedSources, STEP_MS, stepGuide } from './builderGuide';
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
  visible: () => boolean;
  engine: () => CityEngine | null;
  context: () => { simTime: number; sources: ReadonlySet<SourceId>; detail: boolean };
  evolve: () => Promise<unknown>;
  openEvolution?: () => void;
  versionChange?: () => VersionChange | undefined;
  locate: (key: string) => void;
  rca: (id: CaseId) => void;
}
export const titles = () => [
  tr('空间路网与基础设施', 'Spatial Network & Infrastructure'),
  tr('组织出勤、商业与信控时序', 'Workforce, Commerce & Signal Series'),
  tr('物联网感知与交通运行流', 'IoT Telemetry & Mobility Streams'),
  tr('时空事件、预案文档与受控动作', 'Events, SOP Documents & Action Types'),
  tr('运行期动态本体增量演进', 'Runtime Dynamic Ontology Evolution'),
];
export const subtitles = () => [
  tr('GeoJSON 空间要素与道路拓扑建模', 'GeoJSON spatial features & road topology'),
  tr('关系库与时序库跨源实体关联', 'Cross-database entity & temporal linking'),
  tr('W3C SOSA 传感观测与外部接口融合', 'W3C SOSA observations & REST feed integration'),
  tr('OWL-Time 事件关联、SHACL 约束与 PROV-O 审计', 'OWL-Time causality, SHACL guardrails & PROV-O audit'),
  tr('原位保留物理库表的概念与规则热扩展', 'Zero-migration schema, view & rule extension'),
];
function metrics(step: number) {
  const { sources, classes, links } = stageDelta(step);
  return `<div class="ob-metrics"><span>+${sources} ${tr('个数据源', sources === 1 ? 'source' : 'sources')}</span>
    <span>+${classes} ${tr('个本体类', 'classes')}</span><span>+${links} ${tr('条关系', 'relations')}</span></div>`;
}

function story(step: number, active: boolean, loading: boolean, elapsed?: number) {
  const { why, how, unlocked, action } = stepGuide(step, active);
  const control = action.kind === 'rca' ? `data-case="${action.id}"` : `data-control="${action.kind}"`;
  const beats = [
    [tr('业务需求与建模目标', 'Operational Requirement'), why],
    [tr('本体结构与 R2RML 映射设计', 'Ontology & R2RML Mapping Design'), how],
    [tr('支撑的跨源查询与决策能力', 'Supported Cross-Source Queries & Actions'), unlocked],
  ];
  const title = tr('建模说明', 'Step guide');
  return `<section class="ob-guide" aria-label="${title}">
    <div class="ob-guide-tools">
      <strong>${title}</strong>
      ${
        elapsed === undefined
          ? ''
          : `<span class="ob-status" role="status">${tr(`自动导览中 · 第 ${step} / 5 步`, `Guided tour · Step ${step} of 5`)}</span>
        <div class="ob-progress" aria-hidden="true" style="animation-duration:${STEP_MS}ms;animation-delay:-${elapsed}ms"></div>`
      }
      <button ${control} ${loading || active ? 'disabled' : ''}>${esc(action.label)}${action.kind === 'evolve' ? '' : ' ↗'}</button>
      ${step === 5 ? `<button data-control="evolution">${tr('打开动态演进 ↗', 'Open live evolution ↗')}</button>` : ''}
    </div>
    ${beats.map(([heading, copy]) => `<div class="ob-beat"><strong>${heading}</strong><p>${esc(copy)}</p></div>`).join('')}
  </section>`;
}

export function createBuilder(el: HTMLElement, host: Host, signal: AbortSignal) {
  let step = 1,
    filter = 0,
    timer = 0,
    started = 0,
    watch = 0,
    seq = 0,
    wikiSeq = 0,
    revision = '',
    selected = stepGuide(1, false).spotlight,
    samples: (keyof typeof sourceCatalog)[] = [],
    focused = '',
    busy = false;
  let data: BuilderData | undefined;
  const get = (selector: string) => el.querySelector<HTMLElement>(selector)!;
  const connected = (s: SourceDescriptor) => host.context().sources.has(s.toggle);
  const version = () => host.engine()?.getActiveVersion();
  const active = () => step === 5 && version() === 'v1.1';
  const stop = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
    get('[data-control="play"]').textContent = tr('播放 ▷', 'Play ▷');
    get('.ob-status').remove();
    get('.ob-progress').remove();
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
      `<div class="ob-bridge"><b>ENTITY WIKI${key === stepGuide(step, active()).spotlight ? `<span class="ob-tag">${tr('本步示例对象', 'Step spotlight')}</span>` : ''}</b>${bridge}</div>` +
        renderWikiDossierHtml(wiki, {
          simTime: host.context().simTime,
          collapsed: false,
          canBack: false,
          canForward: false,
          openLists: new Set(wiki.ledgers.filter((l) => l.rows.length > 100).map((l) => l.type)),
        }),
    );
    populateGraphText(pane, wiki);
    const change = step === 5 && host.versionChange?.();
    if (change && change.after.version === version()) pane.querySelector('.ob-bridge')?.after(versionComparison(change));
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
    panel.hidden = !samples.length;
    const engine = host.engine();
    if (!samples.length || !engine) return;
    panel.innerHTML = `<button data-control="close" aria-label="${tr('关闭', 'Close')}">×</button>`;
    for (const id of samples) {
      const src = sourceCatalog[id];
      const payload = document.createElement('div');
      payload.className = 'source-payload';
      panel.append(payload);
      void showSample(
        payload,
        src,
        engine,
        host.context().simTime,
        connected(src),
        selected.startsWith('class:') ? data?.keys[selected.slice(6)] : selected,
      );
    }
    if (matchMedia('(max-width: 999px)').matches) panel.scrollIntoView({ block: 'nearest' });
  }
  function draw(enter = false) {
    const added = addedSources(step);
    const sources = Object.values(sourceCatalog).filter((s) => s.stage <= step);
    const buttons = [
      tr('全部', 'All'),
      tr('本体骨架', 'Classes'),
      tr('根因与事件', 'Causes & events'),
      tr('时间与动作', 'Time & actions'),
    ];
    const focus = (document.activeElement as HTMLElement)?.dataset;
    const list = el.querySelector('.ob-sources');
    const scroll = list && [list.scrollLeft, list.scrollTop];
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
 ${story(step, active(), busy || !data, timer ? performance.now() - started : undefined)}
 <div class="ob-grid"><aside class="ob-sources"><h2>${tr('异构数据源', 'Data sources')} <small>${String(sources.length).padStart(2, '0')}</small></h2>
 ${sources
   .map(
     (
       s,
     ) => `<button data-preview="${s.id}" class="${added.includes(s) ? 'new' : ''}" aria-pressed="${samples.includes(s.id)}" title="${s.mime}">
 <b>${s.badge}</b><span>${s.name}<small>${connected(s) ? s.modality : tr('未接入', 'Offline')}</small></span>${added.includes(s) ? `<span class="ob-tag">${tr('本步接入', 'Added')}</span>` : '↗'}</button>`,
   )
   .join('')}
 <footer>${offlineNote()}</footer></aside>
 <section class="ob-canvas"><div class="ob-filter">${buttons.map((b, i) => `<button data-filter="${i}" ${i > 1 && step < 4 ? 'disabled' : ''} aria-pressed="${filter === i}">${b}</button>`).join('')}${metrics(step)}</div>
 <div class="ob-map${enter ? ' ob-enter' : ''}">${data ? renderGraph(data, step, filter, focused) : `<p role="status">${tr('正在加载本地图谱…', 'Loading the local graph…')}</p>`}</div>
 <div class="ob-preview" hidden></div><footer>${step < 4 ? tr('点击节点查看示例档案和相邻关系，再次点击恢复全图。', 'Select a class to inspect an example and its neighbors. Select again to clear.') : tr('实线 · 关联　虚线 · 候选根因　点击节点查看档案', 'Solid · Link　Dashed · Candidate cause　Select a node for its Wiki')}</footer>
 </section><aside class="ob-detail" aria-live="polite"></aside></div>`;
    if (focus)
      for (const prop of ['step', 'filter', 'control', 'preview'])
        if (focus[prop])
          el
            .querySelector<HTMLElement>('[data-' + prop + '="' + focus[prop] + '"]')
            ?.focus({ preventScroll: true });
    if (scroll && !enter) {
      get('.ob-sources').scrollLeft = scroll[0];
      get('.ob-sources').scrollTop = scroll[1];
    } else {
      const list = get('.ob-sources');
      const first = get('.ob-sources .new');
      const last = get('.ob-sources button:last-of-type');
      if (list.scrollWidth > list.clientWidth) list.scrollLeft = first.offsetLeft - list.offsetLeft - 6;
      else
        list.scrollTop = Math.max(
          0,
          last.offsetTop + last.offsetHeight - list.offsetTop - list.clientHeight + 10,
        );
    }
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
    const first = !data;
    data = result;
    if (step === 5 && !focused) selected = stepGuide(step, active()).spotlight;
    draw(first || (active() && !focused));
  }
  function show() {
    draw();
    void refresh().catch(error);
    if (!watch)
      watch = window.setInterval(async () => {
        const engine = host.engine();
        if (!host.visible() || !engine || !watch || busy) return;
        try {
          const stamp = await engine.graphRevision();
          if (watch && stamp !== revision && !busy) await refresh();
        } catch (e) {
          if (watch) error(e);
        }
      }, 1200);
  }
  function advance(next: number, playing = !!timer) {
    step = Math.max(1, Math.min(next, 5));
    filter = 0;
    samples = [];
    if (step === 5) stop();
    focused = '';
    selected = stepGuide(step, active()).spotlight;
    if (playing && step < 5) {
      started = performance.now();
      timer = window.setTimeout(() => {
        if (host.visible()) advance(step + 1);
        else stop();
      }, STEP_MS);
    }
    draw(true);
  }
  function choose(key: string) {
    stop();
    focused = focused === key ? '' : key;
    selected = key;
    if (data) {
      const map = get('.ob-map');
      const restoreFocus = map.contains(document.activeElement);
      map.classList.remove('ob-enter');
      map.innerHTML = renderGraph(data, step, filter, focused);
      if (restoreFocus)
        map
          .querySelector<SVGElement>('[data-node="' + CSS.escape(key) + '"]')
          ?.focus({ preventScroll: true });
    }
    if (samples.length) preview();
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
      if (target?.dataset.control !== 'play') stop();
      if (!target) return;
      const d = target.dataset;
      if (d.step) {
        advance(Number(d.step));
        return;
      }
      if (d.filter) {
        filter = Number(d.filter);
        focused = '';
        draw();
        return;
      }
      if (d.preview) {
        const id = d.preview as keyof typeof sourceCatalog;
        samples = samples.length === 1 && samples[0] === id ? [] : [id];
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
        case 'sample': {
          const { action } = stepGuide(step, active());
          if (action.kind === 'sample') samples = action.sources;
          draw();
          break;
        }
        case 'close':
          samples = [];
          draw();
          break;
        case 'reset':
          advance(1);
          break;
        case 'prev':
        case 'next':
          advance(step + (d.control === 'prev' ? -1 : 1));
          break;
        case 'play':
          if (timer) stop();
          else advance(step === 5 ? 1 : step, true);
          break;
        case 'evolution':
          stop();
          host.openEvolution?.();
          break;
        case 'evolve':
          busy = true;
          draw();
          try {
            await host.evolve();
            if (active()) {
              focused = '';
              selected = 'flood_sensor:FS-01';
              samples = [];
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
