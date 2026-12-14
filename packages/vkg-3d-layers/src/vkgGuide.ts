/**
 * 独立 DOM 聚光高亮与动画引导浮层（框架无关，纯 TypeScript + DOM/SVG）。
 * 严禁与 vkgTour.ts 状态机耦合：仅接收目标选择器、文案、阶段与 reducedMotion，
 * 负责实时跟踪目标元素坐标、自动避边提示气泡、贝塞尔虚线箭头、虚拟点击光标与扩散波纹。
 */
import type {
  VkgGuideTargetOptions,
  VkgTourActionState,
  VkgTourGuideOverlay,
} from './vkgTypes';

export type { VkgGuideTargetOptions, VkgTourGuideOverlay } from './vkgTypes';

const SVG_NS = 'http://www.w3.org/2000/svg';
const RING_PAD = 5;
const TIP_GAP = 14;
const VIEWPORT_EDGE = 12;
const CURSOR_GLIDE_MS = 280;

let overlayInstanceSeq = 0;

interface Point {
  x: number;
  y: number;
}

interface CurveGeom {
  start: Point;
  control: Point;
  end: Point;
  targetCenter: Point;
  hasArrow: boolean;
}

interface OverlayNodes {
  root: HTMLElement;
  svg: SVGSVGElement;
  arrowGlow: SVGPathElement;
  arrowPath: SVGPathElement;
  ring: HTMLElement;
  tip: HTMLElement;
  cursor: HTMLElement;
  ripple: HTMLElement;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

function getViewportSize(): { width: number; height: number } {
  const width =
    typeof window !== 'undefined' && typeof window.innerWidth === 'number' && window.innerWidth > 0
      ? window.innerWidth
      : 1280;
  const height =
    typeof window !== 'undefined' &&
    typeof window.innerHeight === 'number' &&
    window.innerHeight > 0
      ? window.innerHeight
      : 720;
  return { width, height };
}

function safeQuery(root: ParentNode | null, selector: string): Element | null {
  if (!root || !selector) return null;
  try {
    return root.querySelector(selector);
  } catch {
    return null;
  }
}

function isVisibleElement(el: Element | null): el is HTMLElement {
  if (!el) return false;
  if ('isConnected' in el && (el as { isConnected?: boolean }).isConnected === false) {
    return false;
  }
  if (typeof el.getBoundingClientRect !== 'function') return false;
  const rect = el.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return false;

  if (typeof getComputedStyle === 'function') {
    try {
      const style = getComputedStyle(el);
      if (
        style &&
        (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')
      ) {
        return false;
      }
    } catch {
      // 单元测试中的轻量 Mock 元素可能不被原生 getComputedStyle 识别
    }
  }
  return true;
}

function rectEdgePoint(rect: DOMRect, towardX: number, towardY: number, pad: number): Point {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = towardX - cx;
  const dy = towardY - cy;
  const hw = rect.width / 2 + pad;
  const hh = rect.height / 2 + pad;
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
    return { x: cx, y: cy };
  }
  const tx = Math.abs(dx) > 0.001 ? hw / Math.abs(dx) : Number.POSITIVE_INFINITY;
  const ty = Math.abs(dy) > 0.001 ? hh / Math.abs(dy) : Number.POSITIVE_INFINITY;
  const t = Math.min(tx, ty);
  return {
    x: cx + dx * t,
    y: cy + dy * t,
  };
}

function computeCurve(
  sourceRect: DOMRect | null,
  targetRect: DOMRect,
  vw: number,
  vh: number,
): CurveGeom {
  const targetCenter: Point = {
    x: targetRect.left + targetRect.width / 2,
    y: targetRect.top + targetRect.height / 2,
  };

  if (!sourceRect) {
    const start: Point = {
      x: clamp(targetCenter.x - 56, VIEWPORT_EDGE, vw - VIEWPORT_EDGE),
      y: clamp(targetCenter.y + 42, VIEWPORT_EDGE, vh - VIEWPORT_EDGE),
    };
    const control: Point = {
      x: (start.x + targetCenter.x) / 2,
      y: clamp(Math.min(start.y, targetCenter.y) - 18, VIEWPORT_EDGE, vh - VIEWPORT_EDGE),
    };
    return { start, control, end: targetCenter, targetCenter, hasArrow: false };
  }

  const sourceCenter: Point = {
    x: sourceRect.left + sourceRect.width / 2,
    y: sourceRect.top + sourceRect.height / 2,
  };
  const start = rectEdgePoint(sourceRect, targetCenter.x, targetCenter.y, 4);
  const end = rectEdgePoint(targetRect, sourceCenter.x, sourceCenter.y, RING_PAD + 4);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);

  if (dist < 16) {
    return {
      start,
      control: { x: (start.x + targetCenter.x) / 2, y: (start.y + targetCenter.y) / 2 },
      end,
      targetCenter,
      hasArrow: false,
    };
  }

  const mx = (start.x + end.x) / 2;
  const my = (start.y + end.y) / 2;
  let nx = -dy / dist;
  let ny = dx / dist;
  // 倾向向上方拱起，视觉更轻盈且减少遮挡下方内容
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const offset = clamp(dist * 0.2, 24, 72);
  const control: Point = {
    x: clamp(mx + nx * offset, VIEWPORT_EDGE, vw - VIEWPORT_EDGE),
    y: clamp(my + ny * offset, VIEWPORT_EDGE, vh - VIEWPORT_EDGE),
  };

  return { start, control, end, targetCenter, hasArrow: true };
}

function evalQuadratic(p0: Point, p1: Point, p2: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}

function positionTip(
  tipEl: HTMLElement,
  targetRect: DOMRect,
  vw: number,
  vh: number,
): void {
  const measured =
    typeof tipEl.getBoundingClientRect === 'function' ? tipEl.getBoundingClientRect() : null;
  const tipW = measured && measured.width > 0 ? measured.width : 210;
  const tipH = measured && measured.height > 0 ? measured.height : 36;

  const targetCx = targetRect.left + targetRect.width / 2;
  const targetCy = targetRect.top + targetRect.height / 2;
  const maxLeft = Math.max(VIEWPORT_EDGE, vw - tipW - VIEWPORT_EDGE);
  const maxTop = Math.max(VIEWPORT_EDGE, vh - tipH - VIEWPORT_EDGE);

  let left = clamp(targetCx - tipW / 2, VIEWPORT_EDGE, maxLeft);
  let top = targetRect.top - RING_PAD - TIP_GAP - tipH;
  let placement: 'top' | 'bottom' | 'left' | 'right' = 'top';

  if (top >= VIEWPORT_EDGE) {
    placement = 'top';
  } else if (targetRect.bottom + RING_PAD + TIP_GAP + tipH <= vh - VIEWPORT_EDGE) {
    placement = 'bottom';
    top = targetRect.bottom + RING_PAD + TIP_GAP;
  } else if (targetRect.left - RING_PAD - TIP_GAP - tipW >= VIEWPORT_EDGE) {
    placement = 'left';
    left = targetRect.left - RING_PAD - TIP_GAP - tipW;
    top = clamp(targetCy - tipH / 2, VIEWPORT_EDGE, maxTop);
  } else if (targetRect.right + RING_PAD + TIP_GAP + tipW <= vw - VIEWPORT_EDGE) {
    placement = 'right';
    left = targetRect.right + RING_PAD + TIP_GAP;
    top = clamp(targetCy - tipH / 2, VIEWPORT_EDGE, maxTop);
  } else {
    placement = 'top';
    top = clamp(top, VIEWPORT_EDGE, maxTop);
  }

  tipEl.style.left = `${Math.round(left)}px`;
  tipEl.style.top = `${Math.round(top)}px`;
  tipEl.dataset.placement = placement;
}

function createOverlayDom(markerId: string): OverlayNodes | null {
  if (typeof document === 'undefined') return null;

  const root = document.createElement('div');
  root.className = 'vkg-guide-overlay';
  root.setAttribute('aria-hidden', 'true');
  root.style.position = 'fixed';
  root.style.inset = '0';
  root.style.pointerEvents = 'none';
  root.style.zIndex = '90';

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'vkg-guide-svg');
  svg.setAttribute('aria-hidden', 'true');

  const defs = document.createElementNS(SVG_NS, 'defs');
  const marker = document.createElementNS(SVG_NS, 'marker');
  marker.setAttribute('id', markerId);
  marker.setAttribute('viewBox', '0 0 10 10');
  marker.setAttribute('refX', '8');
  marker.setAttribute('refY', '5');
  marker.setAttribute('markerWidth', '7');
  marker.setAttribute('markerHeight', '7');
  marker.setAttribute('orient', 'auto-start-reverse');

  const markerPath = document.createElementNS(SVG_NS, 'path');
  markerPath.setAttribute('class', 'vkg-guide-arrowhead');
  markerPath.setAttribute('d', 'M 1 1.5 L 9 5 L 1 8.5 z');
  marker.appendChild(markerPath);
  defs.appendChild(marker);

  const arrowGlow = document.createElementNS(SVG_NS, 'path');
  arrowGlow.setAttribute('class', 'vkg-guide-arrow-glow');
  const arrowPath = document.createElementNS(SVG_NS, 'path');
  arrowPath.setAttribute('class', 'vkg-guide-arrow');
  arrowPath.setAttribute('marker-end', `url(#${markerId})`);

  svg.appendChild(defs);
  svg.appendChild(arrowGlow);
  svg.appendChild(arrowPath);

  const ring = document.createElement('div');
  ring.className = 'vkg-guide-ring';

  const tip = document.createElement('div');
  tip.className = 'vkg-guide-tip';

  const cursor = document.createElement('div');
  cursor.className = 'vkg-guide-cursor';
  cursor.style.display = 'none';
  const cursorSvg = document.createElementNS(SVG_NS, 'svg');
  cursorSvg.setAttribute('viewBox', '0 0 24 24');
  cursorSvg.setAttribute('width', '22');
  cursorSvg.setAttribute('height', '22');
  const cursorPoly = document.createElementNS(SVG_NS, 'path');
  cursorPoly.setAttribute('class', 'vkg-guide-cursor-shape');
  cursorPoly.setAttribute('d', 'M4 2.5 L20 11.2 L12.8 13.1 L9.6 20.5 Z');
  cursorSvg.appendChild(cursorPoly);
  cursor.appendChild(cursorSvg);

  const ripple = document.createElement('div');
  ripple.className = 'vkg-guide-ripple';
  ripple.style.display = 'none';

  root.appendChild(svg);
  root.appendChild(ring);
  root.appendChild(tip);
  root.appendChild(ripple);
  root.appendChild(cursor);

  return { root, svg, arrowGlow, arrowPath, ring, tip, cursor, ripple };
}

export function createTourGuideOverlay(root?: HTMLElement): VkgTourGuideOverlay {
  overlayInstanceSeq += 1;
  const markerId = `vkg-guide-arrowhead-${overlayInstanceSeq}`;

  let disposed = false;
  let nodes: OverlayNodes | null = null;
  let currentOpts: VkgGuideTargetOptions | null = null;
  let lastScrolledTarget: Element | null = null;
  let currentCurve: CurveGeom | null = null;

  let listenersBound = false;
  let resizeObserver: ResizeObserver | null = null;
  let observedTarget: Element | null = null;
  let observedSource: Element | null = null;

  let syncRafId: number | null = null;
  let cursorRafId: number | null = null;
  let clickAnimRunning = false;
  let clickAnimTarget: Element | null = null;
  let clickAnimRippleShown = false;

  const getQueryRoot = (): ParentNode | null =>
    root ?? (typeof document !== 'undefined' ? document : null);

  const getMountContainer = (): HTMLElement | null =>
    root ?? (typeof document !== 'undefined' ? document.body : null);

  const cancelSyncRaf = () => {
    if (syncRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(syncRafId);
    }
    syncRafId = null;
  };

  const stopCursorAnim = () => {
    if (cursorRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(cursorRafId);
    }
    cursorRafId = null;
    clickAnimRunning = false;
    clickAnimTarget = null;
    clickAnimRippleShown = false;
    if (nodes) {
      nodes.cursor.style.display = 'none';
      nodes.cursor.classList.remove('is-pressing');
      nodes.ripple.style.display = 'none';
      nodes.ripple.classList.remove('is-active');
    }
  };

  const detachObservers = () => {
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    observedTarget = null;
    observedSource = null;

    if (listenersBound && typeof window !== 'undefined') {
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('scroll', scheduleSync, true);
    }
    listenersBound = false;
  };

  const attachObservers = (targetEl: Element, sourceEl: Element | null) => {
    if (!listenersBound && typeof window !== 'undefined') {
      window.addEventListener('resize', scheduleSync, { passive: true });
      window.addEventListener('scroll', scheduleSync, { capture: true, passive: true });
      listenersBound = true;
    }

    if (typeof ResizeObserver !== 'undefined') {
      if (!resizeObserver) {
        resizeObserver = new ResizeObserver(() => {
          scheduleSync();
        });
      }
      if (observedTarget !== targetEl || observedSource !== sourceEl) {
        resizeObserver.disconnect();
        resizeObserver.observe(targetEl);
        if (sourceEl && sourceEl !== targetEl) {
          resizeObserver.observe(sourceEl);
        }
        observedTarget = targetEl;
        observedSource = sourceEl;
      }
    }
  };

  const startCursorAnim = (targetEl: Element) => {
    if (!nodes || !currentCurve) return;
    stopCursorAnim();

    clickAnimRunning = true;
    clickAnimTarget = targetEl;
    clickAnimRippleShown = false;

    const { cursor, ripple } = nodes;
    cursor.style.display = '';
    cursor.classList.remove('is-pressing');
    ripple.style.display = 'none';
    ripple.classList.remove('is-active');

    let animStart: number | null = null;

    const applyAt = (t: number) => {
      if (!nodes || !currentCurve) return;
      const eased = easeInOutCubic(clamp(t, 0, 1));
      const pos = evalQuadratic(
        currentCurve.start,
        currentCurve.control,
        currentCurve.targetCenter,
        eased,
      );
      nodes.cursor.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0)`;

      if (t >= 0.85 && !clickAnimRippleShown) {
        clickAnimRippleShown = true;
        nodes.cursor.classList.add('is-pressing');
        nodes.ripple.style.left = `${currentCurve.targetCenter.x.toFixed(1)}px`;
        nodes.ripple.style.top = `${currentCurve.targetCenter.y.toFixed(1)}px`;
        nodes.ripple.style.display = '';
        nodes.ripple.classList.add('is-active');
      }
    };

    applyAt(0);

    if (typeof requestAnimationFrame !== 'function') {
      applyAt(1);
      return;
    }

    const tick = (now: number) => {
      if (!clickAnimRunning || disposed || !nodes) {
        cursorRafId = null;
        return;
      }
      if (animStart === null) {
        animStart = now;
      }
      const elapsed = Math.max(0, now - animStart);
      const t = clamp(elapsed / CURSOR_GLIDE_MS, 0, 1);
      applyAt(t);
      if (t < 1) {
        cursorRafId = requestAnimationFrame(tick);
      } else {
        cursorRafId = null;
      }
    };

    cursorRafId = requestAnimationFrame(tick);
  };

  const syncLayout = (): boolean => {
    if (disposed || !currentOpts || !nodes) return false;
    const qRoot = getQueryRoot();
    const targetEl = safeQuery(qRoot, currentOpts.targetSelector);
    if (!isVisibleElement(targetEl)) {
      clear();
      return false;
    }

    const sourceSelector = currentOpts.sourceSelector ?? '.tour';
    const rawSource = safeQuery(qRoot, sourceSelector);
    const sourceEl = isVisibleElement(rawSource) ? rawSource : null;
    attachObservers(targetEl, sourceEl);

    const phase: VkgTourActionState = currentOpts.phase ?? 'guiding';
    const reduced = Boolean(currentOpts.reducedMotion);
    nodes.root.dataset.phase = phase;
    nodes.root.dataset.reducedMotion = String(reduced);

    const targetRect = targetEl.getBoundingClientRect();
    const sourceRect = sourceEl ? sourceEl.getBoundingClientRect() : null;
    const { width: vw, height: vh } = getViewportSize();

    // 1. 目标聚光高亮环
    nodes.ring.style.left = `${Math.round(targetRect.left - RING_PAD)}px`;
    nodes.ring.style.top = `${Math.round(targetRect.top - RING_PAD)}px`;
    nodes.ring.style.width = `${Math.round(targetRect.width + RING_PAD * 2)}px`;
    nodes.ring.style.height = `${Math.round(targetRect.height + RING_PAD * 2)}px`;

    // 2. 引导气泡（纯 textContent 防 XSS，自动避边防溢出）
    const showHint =
      Boolean(currentOpts.hint) &&
      (phase === 'guiding' || phase === 'clicking' || phase === 'error');
    if (showHint && currentOpts.hint) {
      nodes.tip.textContent = currentOpts.hint;
      nodes.tip.style.display = '';
      positionTip(nodes.tip, targetRect, vw, vh);
    } else {
      nodes.tip.textContent = '';
      nodes.tip.style.display = 'none';
    }

    // 3. SVG 贝塞尔虚线箭头（从 .tour 边缘连向目标按钮边缘）
    const curve = computeCurve(sourceRect, targetRect, vw, vh);
    currentCurve = curve;
    nodes.svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    const showArrow =
      curve.hasArrow && (phase === 'guiding' || phase === 'clicking' || phase === 'error');
    if (showArrow) {
      const d = `M ${curve.start.x.toFixed(1)} ${curve.start.y.toFixed(1)} Q ${curve.control.x.toFixed(1)} ${curve.control.y.toFixed(1)} ${curve.end.x.toFixed(1)} ${curve.end.y.toFixed(1)}`;
      nodes.arrowGlow.setAttribute('d', d);
      nodes.arrowPath.setAttribute('d', d);
      nodes.svg.style.display = '';
    } else {
      nodes.arrowGlow.setAttribute('d', '');
      nodes.arrowPath.setAttribute('d', '');
      nodes.svg.style.display = 'none';
    }

    // 4. 点击阶段虚拟光标沿曲线滑行并在目标中心打出扩散波纹（reducedMotion 静态降级）
    if (phase === 'clicking' && !reduced) {
      if (!clickAnimRunning || clickAnimTarget !== targetEl) {
        startCursorAnim(targetEl);
      } else if (cursorRafId === null && currentCurve) {
        nodes.cursor.style.transform = `translate3d(${currentCurve.targetCenter.x.toFixed(1)}px, ${currentCurve.targetCenter.y.toFixed(1)}px, 0)`;
        nodes.ripple.style.left = `${currentCurve.targetCenter.x.toFixed(1)}px`;
        nodes.ripple.style.top = `${currentCurve.targetCenter.y.toFixed(1)}px`;
      }
    } else {
      stopCursorAnim();
    }

    return true;
  };

  function scheduleSync() {
    if (disposed || !nodes || syncRafId !== null) return;
    if (typeof requestAnimationFrame !== 'function') {
      syncLayout();
      return;
    }
    syncRafId = requestAnimationFrame(() => {
      syncRafId = null;
      syncLayout();
    });
  }

  const clear = () => {
    cancelSyncRaf();
    stopCursorAnim();
    detachObservers();
    if (nodes) {
      if (typeof nodes.root.remove === 'function') {
        nodes.root.remove();
      } else if (nodes.root.parentNode) {
        nodes.root.parentNode.removeChild(nodes.root);
      }
      nodes = null;
    }
    currentOpts = null;
    lastScrolledTarget = null;
    currentCurve = null;
  };

  const update = (opts: VkgGuideTargetOptions | null): boolean => {
    if (disposed) return false;
    if (!opts || !opts.targetSelector) {
      clear();
      return false;
    }

    const qRoot = getQueryRoot();
    const targetEl = safeQuery(qRoot, opts.targetSelector);
    if (!isVisibleElement(targetEl)) {
      clear();
      return false;
    }

    const mountContainer = getMountContainer();
    if (!mountContainer) {
      clear();
      return false;
    }

    if (!nodes) {
      const created = createOverlayDom(markerId);
      if (!created) return false;
      nodes = created;
      mountContainer.appendChild(nodes.root);
    }

    currentOpts = { ...opts };

    const isNewTarget = targetEl !== lastScrolledTarget;
    if (isNewTarget) {
      lastScrolledTarget = targetEl;
      if (typeof targetEl.scrollIntoView === 'function') {
        targetEl.scrollIntoView({
          block: 'center',
          inline: 'nearest',
          behavior: opts.reducedMotion ? 'auto' : 'smooth',
        });
      }
    }

    const ok = syncLayout();
    if (ok && isNewTarget) {
      scheduleSync();
    }
    return ok;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clear();
  };

  return {
    update,
    clear,
    dispose,
  };
}
