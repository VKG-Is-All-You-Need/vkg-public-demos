import { currentLang, tr } from '../i18n/runtime';
import { tCity } from '../i18n/dict';
import { attachFloatingCardDrag } from './floatingCardDrag';

export const stops = [
  {
    id: 'overview',
    targets: ['#concept-overview'],
    zh: [
      '从城市地图到安全调度',
      '虚拟知识图谱（VKG）把地图、业务记录和传感器连起来。看看调度员如何查清拥堵原因，再按规则放行救护车。',
    ],
    en: [
      'From maps to dispatch',
      'A virtual knowledge graph (VKG) connects maps, records and sensors. See how a dispatcher traces a traffic jam and checks that an ambulance can pass safely.',
    ],
  },
  {
    id: 'sandbox',
    targets: ['#concept-kinetics .sandbox'],
    zh: [
      '试试谁能调绿灯',
      '选「普通访客」查看权限限制。换回调度员，把绿灯调到 5 秒，看看哪条安全规则会拦住这次改动。',
    ],
    en: [
      'Who can change a light?',
      'Select Viewer to check access. Switch back to Dispatcher and try a 5-second green to see which safety rule blocks the change.',
    ],
  },
  {
    id: 'queries',
    targets: ['[data-city-viewport]', '[data-workbench-tab="queries"]'],
    zh: [
      '在 3D 城市里查实况',
      '点击楼房、车辆或树木，打开汇集多处记录的对象百科。拖动时间轴查看一周变化，也可以从「查询洞察」选个问题。',
    ],
    en: [
      'Explore the live city',
      'Select a building, vehicle or tree to see its records across sources. Scrub through the week on the timeline or pick a question in Queries.',
    ],
  },
  {
    id: 'rca',
    targets: ['.panel-queries', '[data-source-row="hr"]'],
    zh: [
      '少一份证据，结论会变吗？',
      '沿着急救拥堵的原因链，关掉「企业与门禁」。对比置信度，看看 3D 图里的哪段连线变成虚线。还可以查积水和传感器异常。',
    ],
    en: [
      'What if evidence goes missing?',
      'Follow the ambulance delay, then turn off Companies and access control. Compare confidence and look for a dashed link in 3D. Try flooding or a sensor alert next.',
    ],
  },
  {
    id: 'agent',
    targets: ['.panel-queries'],
    zh: [
      '执行一次，再看前后变化',
      '选择「晚高峰信号配时」，检查方案后点「执行」。比较绿灯时长、排队车辆和救护车到院时间，再试试一键撤回。',
    ],
    en: [
      'Apply a change and compare',
      'Choose rush-hour signal timing, review the plan and apply it. Compare green time, queues and ambulance arrival time, then try Undo.',
    ],
  },
  {
    id: 'layers',
    targets: ['.solo-bar'],
    zh: [
      '逐层看清数据怎么用',
      '从「全部 4 层」切到 L1–L4，依次查看数据源、SQL 如何连接数据、对象之间的关系，以及每次操作的记录。',
    ],
    en: [
      'Explore one layer at a time',
      'Switch from All 4 Layers to L1–L4 to inspect sources, see how SQL connects records, explore object links and review action history.',
    ],
  },
  {
    id: 'builder',
    targets: ['[data-city-view="builder"]', '.city-topbar [data-copilot-launch]'],
    zh: [
      '自己搭建，或直接提问',
      '点「本体构造」看城市模型如何分五步搭成。打开顶栏「城市助手」，用内置示例提问，或连接自己的大模型查询全城数据。',
    ],
    en: [
      'Build the model or ask a question',
      'Open Builder for the five steps behind this city. In City Copilot, try a sample question or connect your own model to query city data.',
    ],
  },
] as const;

export type StopId = (typeof stops)[number]['id'];
type GuideAction = 'open' | 'next' | 'prev' | 'close';
export function guideIndex(index: number, action: GuideAction) {
  if (action === 'open') return 0;
  if (action === 'close' || index < 0) return -1;
  if (action === 'prev') return Math.max(0, index - 1);
  return index + 1 === stops.length ? -1 : index + 1;
}

export function mountGuide(enter: (id: StopId) => void, signal: AbortSignal) {
  const layer = document.querySelector<HTMLElement>('[data-guide-layer]')!;
  const box = layer.querySelector<HTMLElement>('[data-tour]')!;
  const get = (name: string) => box.querySelector<HTMLElement>(`[data-tour-${name}]`)!;
  let drag: ReturnType<typeof attachFloatingCardDrag> | undefined;
  let dragSession: AbortController | undefined;
  const segments = stops.map(() => document.createElement('i'));
  get('bar').append(...segments);
  let index = -1;
  let mini = false;
  let autoplay = false;
  let timer = 0;
  let frame = 0;
  let session: AbortController | undefined;
  const rings: HTMLElement[] = [];
  const jump = get('jump');
  const mobile = matchMedia('(max-width:1080px)');
  const behavior = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');
  const launchers = document.querySelectorAll<HTMLButtonElement>('[data-guide-start],[data-city-tour]');
  function position() {
    frame = 0;
    if (index < 0) return;
    const origin = layer.getBoundingClientRect();
    const targets = stops[index].targets;
    rings.forEach((ring, i) => {
      const rect = document.querySelector(targets[i])?.getBoundingClientRect();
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
          : tr('找到门禁开关 ↓', 'Find access switch ↓')
        : back
          ? tr('查看城市 ↑', 'See city ↑')
          : tr('查看查询 ↓', 'See queries ↓');
    } else jump.hidden = true;
    drag?.reclamp();
  }
  const queue = () => {
    if (!frame && index >= 0) frame = requestAnimationFrame(position);
  };
  function sync() {
    if (index < 0) return;
    const lang = currentLang();
    const stop = stops[index];
    const [title, copy] = stop[lang];
    const last = index === stops.length - 1;
    const mode = autoplay ? 'auto' : 'manual';
    box.dataset.mode = get('progress').dataset.mode = mode;
    box.dataset.minimized = String(mini);
    box.classList.toggle('is-minimized', mini);
    get('expanded').hidden = mini;
    get('mini-bar').hidden = !mini;
    get('title').textContent = get('mini-title').textContent = title;
    get('text').textContent = copy;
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
    get('next').textContent = tCity(lang, last ? 'ui.tourDone' : 'ui.tourNext');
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
    for (const btn of launchers) btn.setAttribute('aria-expanded', String(!!stop));
    if (action === 'open' || !stop) {
      mini = false;
      autoplay = false;
      drag?.reset();
      dragSession?.abort();
      dragSession = undefined;
      drag = undefined;
    }
    if (!stop) {
      session = undefined;
      delete layer.dataset.stop;
      return;
    }
    if (!drag) {
      dragSession = new AbortController();
      drag = attachFloatingCardDrag({
        card: box,
        getContainer: () => layer,
        handleSelector: '[data-tour-drag-handle]',
        allowBodyMouseDrag: true,
        signal: dragSession.signal,
      });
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
    const anchor =
      stop.id === 'overview'
        ? '#concept-overview'
        : stop.id === 'sandbox'
          ? mobile.matches
            ? '.sandbox'
            : '#concept-kinetics'
          : mobile.matches && (stop.id === 'agent' || stop.id === 'rca')
            ? '.panel-queries'
            : '#live-runtime';
    document.querySelector(anchor)?.scrollIntoView({ block: 'start', behavior: behavior() });
    schedule();
  }
  jump.addEventListener(
    'click',
    () => {
      pause();
      document.querySelector(jump.dataset.target!)?.scrollIntoView({ block: 'center', behavior: behavior() });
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
        mini = !mini;
        sync();
        get(mini ? 'mini-bar' : 'expanded')
          .querySelector<HTMLButtonElement>('[data-tour-minimize-toggle]')
          ?.focus({ preventScroll: true });
      },
      { signal },
    );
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
  return { close, sync, isOpen: () => index >= 0 };
}
