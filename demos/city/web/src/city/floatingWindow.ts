import { clampFloatingCardPosition, isCityCardInteractiveTarget } from './floatingCardDrag';
import { element as el } from './chatMarkdown';
import { tr } from '../i18n/runtime';

export const limits = {
  left: [260, 240, 560],
  right: [240, 220, 480],
  wiki: [280, 220, 560],
  copilot: [320, 300, 620],
  guide: [360, 240, 600, 620],
} as const;
export type WindowId = keyof typeof limits;
export type Rect = { x: number; y: number; width: number; height: number };
const edges = ['e', 'w', 's', 'se', 'sw'] as const;
type Handle = (typeof edges)[number] | 'move';
const margin = 10;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function fitWindow(id: WindowId, r: Rect, area: Rect, compact = false): Rect {
  const [minW, minH, maxW, maxH = Infinity] = limits[id];
  const width = clamp(r.width, compact ? 0 : minW, Math.min(maxW, Math.max(0, area.width - 2 * margin)));
  const height = clamp(r.height, compact ? 0 : minH, Math.min(maxH, Math.max(0, area.height - 2 * margin)));
  const pos = clampFloatingCardPosition(
    { x: r.x - area.x, y: r.y - area.y },
    { width, height },
    area,
    {},
    margin,
  );
  return { x: pos.x + area.x, y: pos.y + area.y, width, height };
}

// Resize from the original pointer-down rectangle. A west grip keeps the east edge fixed.
export function adjustWindow(
  id: WindowId,
  r: Rect,
  area: Rect,
  edge: Handle,
  dx: number,
  dy: number,
  compact = false,
): Rect {
  if (edge === 'move') return fitWindow(id, { ...r, x: r.x + dx, y: r.y + dy }, area, compact);
  const [minW, minH, maxW, maxH = Infinity] = limits[id];
  const result = { ...r };
  if (edge.includes('w')) {
    result.width = clamp(r.width - dx, minW, Math.min(maxW, r.x + r.width - area.x - margin));
    result.x = r.x + r.width - result.width;
  } else if (edge.includes('e')) {
    result.width = clamp(r.width + dx, minW, Math.min(maxW, area.x + area.width - r.x - margin));
  }
  if (edge.includes('s'))
    result.height = clamp(r.height + dy, minH, Math.min(maxH, area.y + area.height - r.y - margin));
  return fitWindow(id, result, area);
}

export class WindowLayout {
  readonly custom = new Map<WindowId, Rect>();
  readonly minimized = new Set<WindowId>();
  minimize(id: WindowId, mini: boolean) {
    if (mini) this.minimized.add(id);
    else this.minimized.delete(id);
  }
  reset(id?: WindowId) {
    if (id) {
      this.custom.delete(id);
      this.minimized.delete(id);
    } else {
      this.custom.clear();
      this.minimized.clear();
    }
  }
}

export function mountWindows(root: HTMLElement, signal: AbortSignal) {
  const stage = root.querySelector<HTMLElement>('[data-city-stage]')!;
  const timeline = stage.querySelector<HTMLElement>('.timeline')!;
  const layer = document.querySelector<HTMLElement>('[data-guide-layer]')!;
  const boxes = {
    left: stage.querySelector<HTMLElement>('.panel-queries')!,
    right: stage.querySelector<HTMLElement>('.panel-sources')!,
    wiki: stage.querySelector<HTMLElement>('[data-city-card]')!,
    copilot: stage.querySelector<HTMLElement>('[data-copilot]')!,
    guide: layer.querySelector<HTMLElement>('[data-tour]')!,
  };
  const ids = Object.keys(boxes) as WindowId[];
  const desktop = matchMedia('(min-width:901px)');
  const layout = new WindowLayout();
  let guideHeightSet = false;
  const mini = (id: WindowId) => layout.minimized.has(id);
  const stack: WindowId[] = [];
  const handles = new Map<WindowId, HTMLElement[]>();
  const buttons = new Map<WindowId, HTMLButtonElement>();
  const pills = new Map<WindowId, HTMLButtonElement>();
  let frame = 0;
  let count = '';
  const controls = timeline.querySelector('.timeline-tools')!;
  const both = el('button'),
    reset = el('button');
  both.dataset.togglePanels = '';
  reset.dataset.resetLayout = '';
  controls.prepend(both, reset);
  const rightScroll = el('div', undefined, 'window-scroll');
  rightScroll.append(...boxes.right.childNodes);
  boxes.right.append(rightScroll);
  const names = () => ({
    left: tr('工作台', 'Workbench'),
    right: tr('数据与对象', 'Sources & Entities'),
    wiki: boxes.wiki.querySelector('.card-title')?.textContent || tr('对象百科', 'Entity Wiki'),
    copilot: tr('城市助手', 'City Assistant'),
    guide: tr('导览', 'Guide'),
  });
  function front(id: WindowId) {
    const old = stack.indexOf(id);
    if (old >= 0) stack.splice(old, 1);
    stack.push(id);
    stack.forEach((key, i) => (boxes[key].style.zIndex = String(7 + i)));
  }
  function bounds(id: WindowId): Rect {
    const host = id === 'guide' ? layer : stage;
    const frame = host.getBoundingClientRect();
    const base = { x: 0, y: 0, width: host.clientWidth, height: host.clientHeight };
    const time = timeline.getBoundingClientRect();
    if (id !== 'guide') {
      if (time.height) base.height = Math.min(base.height, time.top - frame.top - host.clientTop);
      return base;
    }
    // The first chapters live over the essay. Runtime chapters track the visible stage.
    if (['overview', 'diagnosis', 'sandbox'].includes(layer.dataset.stop ?? '') || !time.height) return base;
    const city = stage.getBoundingClientRect();
    const top = Math.max(0, city.top - frame.top);
    const bottom = Math.min(frame.height, time.top - frame.top);
    if (bottom - top < 260) return base;
    return { x: city.left - frame.left, y: top, width: city.width, height: bottom - top };
  }
  function read(id: WindowId): Rect {
    const parent = id === 'guide' ? layer : stage;
    const r = boxes[id].getBoundingClientRect(),
      p = parent.getBoundingClientRect();
    return {
      x: r.left - p.left - parent.clientLeft,
      y: r.top - p.top - parent.clientTop,
      width: r.width,
      height: r.height,
    };
  }
  function clear(box: HTMLElement) {
    for (const prop of ['left', 'top', 'right', 'bottom', 'width', 'height', 'translate'])
      box.style.removeProperty(prop);
    box.classList.remove('is-dragged');
  }
  function paint(box: HTMLElement, r: Rect) {
    box.classList.add('is-dragged');
    // Keep the CSS frame safe even before a busy WebGL frame delivers its resize event.
    // The guide lives in a fixed layer, so its available rectangle is measured separately.
    const inStage = box !== boxes.guide;
    const reserve = stage.clientHeight - bounds('left').height + margin;
    const width = inStage ? `min(${r.width}px, 100% - ${2 * margin}px)` : r.width + 'px';
    const height = inStage ? `min(${r.height}px, 100% - ${reserve + margin}px)` : r.height + 'px';
    Object.assign(box.style, {
      left: inStage ? `clamp(${margin}px, ${r.x}px, 100% - ${width} - ${margin}px)` : r.x + 'px',
      top: inStage ? `clamp(${margin}px, ${r.y}px, 100% - ${height} - ${reserve}px)` : r.y + 'px',
      width,
      height: !inStage && !guideHeightSet ? 'auto' : height,
      bottom: 'auto',
      right: 'auto',
      translate: 'none',
    });
  }
  function reclamp(id: WindowId) {
    const box = boxes[id];
    if (!desktop.matches || mini(id)) {
      if (box.classList.contains('is-dragged')) clear(box);
      if (id === 'guide' && !desktop.matches) {
        box.style.removeProperty('--guide-floor');
        box.style.removeProperty('--guide-space');
      }
      return;
    }
    if (!box.offsetWidth) return;
    const desired = layout.custom.get(id);
    if (id === 'guide') {
      const area = bounds(id);
      box.style.setProperty('--guide-space', area.height - 20 + 'px');
      box.style.setProperty(
        '--guide-floor',
        Math.max(12, layer.clientHeight - area.y - area.height + 12) + 'px',
      );
    }
    if (!desired) return;
    const collapsed = id === 'wiki' && box.classList.contains('is-collapsed');
    const autoHeight = id === 'guide' && !guideHeightSet;
    const r = fitWindow(
      id,
      collapsed || autoHeight ? { ...desired, height: box.offsetHeight } : desired,
      bounds(id),
      collapsed || autoHeight,
    );
    paint(box, r);
  }
  function reflow() {
    cancelAnimationFrame(frame);
    frame = 0;
    for (const id of ids) reclamp(id);
    root.dispatchEvent(new Event('city-layout'));
  }
  function schedule() {
    if (!frame && !signal.aborted) frame = requestAnimationFrame(reflow);
  }
  function labels() {
    const titles = names();
    for (const id of ids) {
      const box = boxes[id];
      const title = box.querySelector<HTMLElement>('.window-title');
      if (title) title.textContent = titles[id];
      const bar = box.querySelector<HTMLElement>('.window-bar');
      if (bar) bar.title = tr('拖动移动，双击复位', 'Drag to move. Double-click to reset.');
      const btn = buttons.get(id);
      if (btn) {
        btn.title = tr('收起', 'Minimize ') + titles[id];
        btn.setAttribute('aria-label', btn.title);
      }
      const pill = pills.get(id);
      if (pill) {
        const label = id === 'right' ? tr('数据与对象 ', 'Sources ') + count : titles[id];
        pill.textContent = id === 'right' || id === 'copilot' ? '◂ ' + label : label + ' ▸';
        pill.title = tr('展开', 'Restore ') + titles[id];
        pill.setAttribute('aria-label', pill.title);
      }
    }
    both.textContent =
      mini('left') && mini('right') ? tr('展开两侧', 'Show panels') : tr('收起两侧', 'Hide panels');
    reset.textContent = tr('重置窗口', 'Reset layout');
  }
  function minimize(id: WindowId, value: boolean) {
    layout.minimize(id, value);
    const box = boxes[id];
    box.classList.toggle('is-minimized', value);
    box.dataset.minimized = String(value);
    if (!value && !box.hidden) front(id);
    if (id === 'guide') box.dispatchEvent(new Event('guide-mini'));
    labels();
    reclamp(id);
    schedule();
  }
  function resetWindow(id: WindowId) {
    layout.reset(id);
    if (id === 'guide') guideHeightSet = false;
    clear(boxes[id]);
    minimize(id, false);
    boxes[id].style.removeProperty('z-index');
  }
  function bind(id: WindowId) {
    const box = boxes[id];
    box.dataset.window = id;
    if (id === 'wiki') box.classList.add('entity-card');
    else
      box.id = {
        left: 'panel-left',
        right: 'panel-right',
        copilot: 'city-copilot',
        guide: 'page-guide-card',
      }[id];
    if (id === 'left' || id === 'right') {
      const bar = el('div', undefined, 'window-bar');
      bar.append(el('span', '⋮⋮', 'window-grip'), el('b', undefined, 'window-title'));
      box.prepend(bar);
    }
    if (id !== 'guide') {
      const btn = el('button', '−', 'window-min');
      btn.type = 'button';
      btn.dataset.minimize = id;
      buttons.set(id, btn);
      if (id === 'copilot') {
        box.querySelector('.cp-head')!.prepend(el('span', '⋮⋮', 'window-grip'));
        box.querySelector('[data-chat-close]')!.before(btn);
      } else box.querySelector('.window-bar')?.append(btn);
      const pill = el('button', undefined, 'window-pill');
      pill.type = 'button';
      pill.dataset.restore = id;
      pills.set(id, pill);
      box.append(pill);
      btn.addEventListener('click', () => minimize(id, true), { signal });
      pill.addEventListener('click', () => minimize(id, false), { signal });
    }
    const grips = edges.map((edge) => {
      const grip = el('span', undefined, 'window-grip-edge');
      grip.dataset.resize = edge;
      grip.setAttribute('aria-hidden', 'true');
      return grip;
    });
    handles.set(id, grips);
    box.append(...grips);
    const header = '.window-bar,.cp-head,[data-card-drag-handle],[data-tour-drag-handle]';
    box.addEventListener(
      'dblclick',
      (ev) => {
        // Pointer capture can retarget a double click to the window instead of its grip.
        const hit = document.elementFromPoint(ev.clientX, ev.clientY);
        if (hit && box.contains(hit) && hit.closest(header) && !isCityCardInteractiveTarget(hit))
          resetWindow(id);
      },
      { signal },
    );
    box.addEventListener(
      'pointerdown',
      (ev) => {
        front(id);
        if (!desktop.matches || ev.button !== 0 || mini(id) || isCityCardInteractiveTarget(ev.target)) return;
        const target = ev.target as HTMLElement;
        const edge = target.dataset.resize as Handle | undefined;
        if (!edge && !target.closest(header)) return;
        ev.preventDefault();
        ev.stopPropagation();
        const start = read(id),
          area = bounds(id);
        box.setPointerCapture(ev.pointerId);
        box.classList.add('is-dragging');
        const move = (event: PointerEvent) => {
          if (event.pointerId !== ev.pointerId) return;
          event.stopPropagation();
          const r = adjustWindow(
            id,
            start,
            area,
            edge ?? 'move',
            event.clientX - ev.clientX,
            event.clientY - ev.clientY,
            box.classList.contains('is-collapsed'),
          );
          if (id === 'guide' && edge?.includes('s')) guideHeightSet = true;
          const prev = layout.custom.get(id);
          layout.custom.set(
            id,
            box.classList.contains('is-collapsed') ? { ...r, height: prev?.height ?? limits[id][1] } : r,
          );
          paint(box, r);
          schedule();
        };
        const end = (event?: PointerEvent) => {
          if (event && event.pointerId !== ev.pointerId) return;
          box.removeEventListener('pointermove', move);
          box.removeEventListener('pointerup', end);
          box.removeEventListener('lostpointercapture', end);
          box.removeEventListener('pointercancel', end);
          signal.removeEventListener('abort', abort);
          box.classList.remove('is-dragging');
          if (box.hasPointerCapture(ev.pointerId)) box.releasePointerCapture(ev.pointerId);
        };
        const abort = () => end();
        signal.addEventListener('abort', abort, { once: true });
        box.addEventListener('pointermove', move);
        box.addEventListener('pointerup', end);
        box.addEventListener('lostpointercapture', end);
        box.addEventListener('pointercancel', end);
      },
      { signal },
    );
  }
  for (const id of ids) bind(id);
  function wiki() {
    const box = boxes.wiki;
    if (box.hidden) return;
    if (!box.contains(pills.get('wiki')!)) {
      box.querySelector('[data-card-close]')?.before(buttons.get('wiki')!);
      box.append(pills.get('wiki')!, ...handles.get('wiki')!);
      labels();
    }
    reclamp('wiki');
  }
  both.addEventListener(
    'click',
    () => {
      const hide = !(mini('left') && mini('right'));
      minimize('left', hide);
      minimize('right', hide);
    },
    { signal },
  );
  reset.addEventListener(
    'click',
    () => {
      ids.forEach(resetWindow);
      stack.length = 0;
      ids.forEach((id) => boxes[id].style.removeProperty('z-index'));
    },
    { signal },
  );
  const observer = new ResizeObserver(schedule);
  for (const el of [stage, timeline, layer, ...Object.values(boxes)]) observer.observe(el);
  window.addEventListener('resize', reflow, { signal });
  document.addEventListener('fullscreenchange', reflow, { signal });
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    },
    { once: true },
  );
  labels();
  return {
    minimize,
    mini,
    resetWindow,
    front,
    reclamp,
    schedule,
    wiki,
    labels,
    rightScroll,
    updateCount(connected: number, total: number) {
      count = connected + '/' + total;
      labels();
    },
  };
}

export type Windows = ReturnType<typeof mountWindows>;
