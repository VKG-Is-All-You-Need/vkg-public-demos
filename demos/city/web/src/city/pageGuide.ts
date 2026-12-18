import { currentLang, tr } from '../i18n/runtime';
import { tCity } from '../i18n/dict';
import { element as el } from './chatMarkdown';
import {
  demoLabel,
  liveResult,
  layerActions,
  stops,
  type Demo,
  type LiveState,
  type StopId,
} from './briefing';
import type { Windows } from './floatingWindow';

export { stops };

interface Presenter {
  enter: (id: StopId) => void;
  state: () => LiveState;
  run: (action: Demo, signal: AbortSignal) => Promise<void>;
  windows: Windows;
}

type GuideAction = 'open' | 'next' | 'prev' | 'close';
export function guideIndex(index: number, action: GuideAction) {
  if (action === 'open') return 0;
  if (action === 'close' || index < 0) return -1;
  if (action === 'prev') return Math.max(0, index - 1);
  return index + 1 === stops.length ? -1 : index + 1;
}

export function mountGuide({ enter, state, run, windows }: Presenter, signal: AbortSignal) {
  const layer = document.querySelector<HTMLElement>('[data-guide-layer]')!;
  const box = layer.querySelector<HTMLElement>('[data-tour]')!;
  const sourcesPanel = document.querySelector<HTMLElement>('.panel-sources')!;
  const get = (name: string) => box.querySelector<HTMLElement>(`[data-tour-${name}]`)!;
  const chapter = el('span', undefined, 'brief-chapter');
  get('step').after(chapter);
  const closeButton = el('button', '×', 'brief-close');
  closeButton.dataset.guideClose = '';
  get('autoplay-toggle').parentElement!.append(closeButton);
  const scroll = el('div', undefined, 'brief-scroll');
  const headline = get('title');
  headline.before(scroll);
  const explanation = get('text');
  const metrics = el('div', undefined, 'brief-metrics');
  const live = el('div', undefined, 'brief-live');
  const actions = el('div', undefined, 'brief-actions');
  const status = el('output');
  status.dataset.guideStatus = '';
  live.append(actions, status);
  scroll.append(headline, explanation, metrics, live, get('jump'));
  let working = false;
  let failed = false;
  function update() {
    const stop = stops[index];
    if (!stop || !stop.actions.length) return;
    const current = state();
    for (const button of actions.querySelectorAll('button')) {
      const id = button.dataset.demo as Demo;
      const label = demoLabel(id, current);
      if (button.textContent !== label) button.textContent = label;
      button.disabled = working || (id === 'signal' && current.busy);
      if (id === 'drift') button.setAttribute('aria-pressed', String(current.incident === 'sensor_anomaly'));
      if (id === 'coverage' || id === 'access') button.setAttribute('aria-pressed', String(!current.hr));
      if (id in layerActions)
        button.setAttribute(
          'aria-pressed',
          String(current.layer === layerActions[id as keyof typeof layerActions]),
        );
    }
    const text = working
      ? tr('正在处理…', 'Working…')
      : failed
        ? tr('操作未完成，请重试', 'Could not complete the action. Try again.')
        : liveResult(stop.id, current);
    status.hidden = !text;
    if (status.textContent !== text) {
      status.textContent = text;
      queue();
    }
    status.classList.toggle(
      'caution',
      failed ||
        (stop.id === 'diagnosis' &&
          !!current.conceptReport?.sourceCoverage.some((s) => s.participates && !s.active)) ||
        (stop.id === 'rca' && !current.hr) ||
        (stop.id === 'sandbox' && !current.sandbox?.conforms),
    );
  }
  actions.addEventListener(
    'click',
    async (ev) => {
      const action = (ev.target as HTMLElement).closest('button')?.dataset.demo as Demo | undefined;
      if (!action || working || !session) return;
      pause();
      const ticket = session.signal;
      failed = false;
      working = true;
      update();
      try {
        await run(action, ticket);
      } catch {
        if (!ticket.aborted) failed = true;
      } finally {
        if (!ticket.aborted) {
          working = false;
          update();
        }
      }
    },
    { signal },
  );
  const segments = stops.map(() => document.createElement('i'));
  get('bar').append(...segments);
  let index = -1;
  let autoplay = false;
  let timer = 0;
  let frame = 0;
  let session: AbortController | undefined;
  const rings: HTMLElement[] = [];
  const jump = get('jump');
  const mobile = matchMedia('(max-width:900px)');
  const behavior = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');
  const launchers = document.querySelectorAll<HTMLButtonElement>('[data-guide-start],[data-city-tour]');
  function position() {
    frame = 0;
    if (index < 0) return;
    const origin = layer.getBoundingClientRect();
    const targets = stops[index].targets;
    rings.forEach((ring, i) => {
      const target = document.querySelector<HTMLElement>(targets[i]);
      const rect = target?.closest('.is-minimized') ? undefined : target?.getBoundingClientRect();
      ring.hidden = !rect?.width || !rect.height;
      if (!rect || ring.hidden) return;
      Object.assign(ring.style, {
        left: rect.left - origin.left + 'px',
        top: rect.top - origin.top + 'px',
        width: rect.width + 'px',
        height: rect.height + 'px',
      });
    });
    if (mobile.matches && (stops[index].id === 'rca' || stops[index].id === 'queries')) {
      const secondary = rings[1].getBoundingClientRect();
      const back = secondary.top > origin.top && secondary.bottom < box.getBoundingClientRect().top;
      const diagnosis = stops[index].id === 'rca';
      jump.hidden = false;
      jump.dataset.target = back ? targets[0] : targets[1];
      jump.textContent = diagnosis
        ? back
          ? tr('查看根因对比 ↑', 'See comparison ↑')
          : tr('查看门禁数据源 ↓', 'View access source ↓')
        : back
          ? tr('查看城市 ↑', 'See city ↑')
          : tr('查看查询 ↓', 'See queries ↓');
    } else jump.hidden = true;
    windows.reclamp('guide');
  }
  const queue = () => {
    if (!frame && index >= 0) frame = requestAnimationFrame(position);
  };
  function sync() {
    if (index < 0) return;
    const lang = currentLang();
    const stop = stops[index];
    const { chapter: part, title, body, metrics: proof } = stop[lang];
    const mini = windows.mini('guide');
    chapter.textContent = part;
    closeButton.title = tr('关闭导览', 'Close guide');
    closeButton.setAttribute('aria-label', closeButton.title);
    explanation.textContent = body;
    metrics.hidden = !proof.length;
    metrics.replaceChildren(...proof.map((value) => el('b', value)));
    live.hidden = !stop.actions.length;
    actions.replaceChildren(
      ...stop.actions.map((id) => {
        const btn = el('button');
        btn.dataset.demo = id;
        return btn;
      }),
    );
    update();
    const last = index === stops.length - 1;
    const mode = autoplay ? 'auto' : 'manual';
    box.dataset.mode = get('progress').dataset.mode = mode;
    box.dataset.minimized = String(mini);
    box.classList.toggle('is-minimized', mini);
    get('expanded').hidden = mini;
    get('mini-bar').hidden = !mini;
    get('title').textContent = get('mini-title').textContent = title;

    get('step').textContent = get('mini-step').textContent = [index + 1, stops.length]
      .map((n) => String(n).padStart(2, '0'))
      .join(' / ');
    segments.forEach((segment, i) => segment.classList.toggle('lit', i <= index));
    get('mode-pill').dataset.mode = mode;
    get('mode-pill').textContent = tCity(lang, autoplay ? 'ui.tourStatusAuto' : 'ui.tourStatusManual');
    const toggle = get('autoplay-toggle');
    toggle.setAttribute('aria-pressed', String(autoplay));
    toggle.textContent = tCity(lang, autoplay ? 'ui.tourModeAuto' : 'ui.tourModeManual');
    toggle.title = tCity(lang, autoplay ? 'ui.tourModeAutoTitle' : 'ui.tourModeManualTitle');
    toggle.hidden = last;
    for (const button of box.querySelectorAll<HTMLElement>('[data-tour-minimize-toggle]')) {
      const expand = !!button.closest('[data-tour-mini-bar]');
      button.textContent = tCity(lang, expand ? 'ui.tourExpand' : 'ui.tourMinimize');
      button.title = tCity(lang, expand ? 'ui.tourExpandAria' : 'ui.tourMinimizeAria');
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-expanded', String(!expand));
    }
    for (const name of ['prev', 'mini-prev']) get(name).toggleAttribute('disabled', !index);
    get('next').textContent = last ? tr('完成导览', 'Finish guide') : tCity(lang, 'ui.tourNext');
    for (const dir of ['prev', 'next']) {
      const b = get('mini-' + dir);
      b.title = get(dir).textContent!;
      b.setAttribute('aria-label', b.title);
    }
    queue();
  }
  function schedule() {
    window.clearTimeout(timer);
    if (autoplay) timer = window.setTimeout(() => move('next'), 12000);
  }
  function pause() {
    if (!autoplay) return;
    autoplay = false;
    schedule();
    sync();
  }
  function keys(ev: KeyboardEvent) {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      move('close');
      return;
    }
    if (
      ev.altKey ||
      ev.ctrlKey ||
      ev.metaKey ||
      (ev.target as HTMLElement).closest?.('input,textarea,select,[contenteditable="true"]')
    )
      return;
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
      ev.preventDefault();
      move(ev.key === 'ArrowLeft' ? 'prev' : 'next');
    }
  }
  function move(action: GuideAction) {
    if (action === 'close' && index < 0) return;
    window.clearTimeout(timer);
    session?.abort();
    cancelAnimationFrame(frame);
    frame = 0;
    rings.splice(0).forEach((r) => r.remove());
    index = guideIndex(index, action);
    const stop = stops[index];
    layer.hidden = box.hidden = !stop;
    sourcesPanel.classList.toggle('guide-coverage', stop?.id === 'rca');
    for (const btn of launchers) btn.setAttribute('aria-expanded', String(!!stop));
    failed = working = false;
    scroll.scrollTop = 0;
    if (action === 'open' || !stop) {
      autoplay = false;
      windows.resetWindow('guide');
    }
    if (!stop) {
      session = undefined;
      delete layer.dataset.stop;
      return;
    }
    if (index === stops.length - 1) autoplay = false;
    layer.dataset.stop = stop.id;
    enter(stop.id);
    sync();
    const local = new AbortController();
    session = local;
    const opts = { signal: local.signal };
    const observer = new ResizeObserver(queue);
    for (const selector of stop.targets) {
      const ring = document.createElement('div');
      ring.className = 'guide-ring';
      ring.dataset.spotlight = selector;
      ring.setAttribute('aria-hidden', 'true');
      layer.insertBefore(ring, box);
      rings.push(ring);
      const target = document.querySelector(selector);
      if (target) observer.observe(target);
    }
    const concept = document.querySelector('#concept-design')!;
    observer.observe(concept);
    for (const el of document.querySelectorAll('#live-runtime, .city-modes, .panel-sources, .wiki-finder'))
      observer.observe(el);
    const mutations = new MutationObserver(queue);
    mutations.observe(concept, { childList: true, subtree: true });
    local.signal.addEventListener(
      'abort',
      () => {
        observer.disconnect();
        mutations.disconnect();
      },
      { once: true },
    );
    document.querySelector('[data-city]')!.addEventListener('city-layout', queue, opts);
    window.addEventListener('resize', queue, opts);
    window.addEventListener('scroll', queue, { ...opts, capture: true, passive: true });
    document.addEventListener('keydown', keys, opts);
    document.addEventListener(
      'pointerdown',
      (ev) => {
        if (!layer.contains(ev.target as Node)) pause();
      },
      opts,
    );
    let anchor = '#live-runtime';
    if (stop.id === 'overview') anchor = '#concept-overview';
    else if (stop.id === 'diagnosis') anchor = mobile.matches ? '#concept-rca .action-pills' : '#concept-rca';
    else if (stop.id === 'sandbox') anchor = mobile.matches ? '.sandbox' : '#concept-kinetics';
    else if (mobile.matches && (stop.id === 'agent' || stop.id === 'rca')) anchor = '.panel-queries';
    document.querySelector(anchor)?.scrollIntoView({ block: 'start', behavior: behavior() });
    schedule();
  }
  jump.addEventListener(
    'click',
    () => {
      pause();
      const target = document.querySelector<HTMLElement>(jump.dataset.target!);
      const panel = target?.closest<HTMLElement>('.is-minimized')?.dataset.window;
      if (panel === 'left' || panel === 'right') windows.minimize(panel, false);
      target?.scrollIntoView({ block: 'center', behavior: behavior() });
    },
    { signal },
  );
  for (const btn of launchers) btn.addEventListener('click', () => move('open'), { signal });
  for (const dir of ['next', 'prev'] as const)
    for (const key of [dir, 'mini-' + dir]) get(key).addEventListener('click', () => move(dir), { signal });
  for (const b of box.querySelectorAll('[data-tour-minimize-toggle]'))
    b.addEventListener(
      'click',
      () => {
        const mini = !windows.mini('guide');
        windows.minimize('guide', mini);
        get(mini ? 'mini-bar' : 'expanded')
          .querySelector<HTMLButtonElement>('[data-tour-minimize-toggle]')
          ?.focus({ preventScroll: true });
      },
      { signal },
    );
  get('mini-bar').addEventListener(
    'click',
    (ev) => {
      if (!(ev.target as Element).closest('button')) windows.minimize('guide', false);
    },
    { signal },
  );
  box.addEventListener('guide-mini', sync, { signal });
  closeButton.addEventListener('click', () => move('close'), { signal });
  get('skip').addEventListener('click', () => move('close'), { signal });
  get('autoplay-toggle').addEventListener(
    'click',
    () => {
      autoplay = !autoplay;
      sync();
      schedule();
    },
    { signal },
  );
  const close = () => move('close');
  signal.addEventListener('abort', close, { once: true });
  return { close, sync, update, isOpen: () => index >= 0 };
}
