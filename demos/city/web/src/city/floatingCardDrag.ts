/**
 * Drag-to-move layout math & Pointer Events binding for floating cards in `demos/city`
 * (Entity Wiki / Info `.detail-card` and Guided `.tour` overlay).
 *
 * Reuses `vkg-3d-layers/tourCardLayout` clamping and interactive-target detection,
 * adding inset-aware stage bounds so dragged cards stay strictly inside the 3D stage
 * and strictly above the bottom timeline bar (with >= 8px margin, default 12px).
 */
import {
  DEFAULT_TOUR_CARD_MARGIN,
  clampTourCardPosition,
  isInteractiveDragTarget,
  toggleTourCardMinimized,
  type TourCardPosition,
  type TourCardRectSize,
  type TourCardViewState,
} from 'vkg-3d-layers/tourCardLayout';

export { DEFAULT_TOUR_CARD_MARGIN, toggleTourCardMinimized };
export type { TourCardPosition, TourCardRectSize, TourCardViewState };

export interface StageInsets {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface DragOrigin {
  cardX: number;
  cardY: number;
  pointerX: number;
  pointerY: number;
}

const CITY_INTERACTIVE_SELECTOR =
  'summary, .wiki-link, .wiki-link-pill, .card-link, .card-chip, [data-wiki-link], [data-wiki-tool], [data-card-no-drag]';

const BODY_NO_DRAG_SELECTOR = 'pre, code, .wiki-notes';

function safeNonNegative(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Clamps a floating card's top-left (x, y) position strictly within the usable stage rect
 * (excluding top/right/bottom/left insets such as the bottom timeline bar) with at least `margin` px clearance.
 */
export function clampFloatingCardPosition(
  pos: TourCardPosition,
  cardSize: TourCardRectSize,
  stageSize: TourCardRectSize,
  insets: StageInsets = {},
  margin: number = DEFAULT_TOUR_CARD_MARGIN,
): TourCardPosition {
  const safeMargin = Number.isFinite(margin) && margin >= 0 ? margin : DEFAULT_TOUR_CARD_MARGIN;
  const top = safeNonNegative(insets.top);
  const right = safeNonNegative(insets.right);
  const bottom = safeNonNegative(insets.bottom);
  const left = safeNonNegative(insets.left);

  const safeStageW = Number.isFinite(stageSize.width) && stageSize.width > 0 ? stageSize.width : 0;
  const safeStageH = Number.isFinite(stageSize.height) && stageSize.height > 0 ? stageSize.height : 0;
  const usableW = Math.max(0, safeStageW - left - right);
  const usableH = Math.max(0, safeStageH - top - bottom);

  const clampedLocal = clampTourCardPosition(
    {
      x: (Number.isFinite(pos.x) ? pos.x : left + safeMargin) - left,
      y: (Number.isFinite(pos.y) ? pos.y : top + safeMargin) - top,
    },
    cardSize,
    { width: usableW, height: usableH },
    safeMargin,
  );

  return {
    x: Math.round(left + clampedLocal.x),
    y: Math.round(top + clampedLocal.y),
  };
}

/**
 * Computes the next clamped top-left position for a drag delta from `origin` to `pointer`.
 */
export function computeDraggedCardPosition(
  origin: DragOrigin,
  pointer: { x: number; y: number },
  cardSize: TourCardRectSize,
  stageSize: TourCardRectSize,
  insets: StageInsets = {},
  margin: number = DEFAULT_TOUR_CARD_MARGIN,
): TourCardPosition {
  return clampFloatingCardPosition(
    {
      x: origin.cardX + (pointer.x - origin.pointerX),
      y: origin.cardY + (pointer.y - origin.pointerY),
    },
    cardSize,
    stageSize,
    insets,
    margin,
  );
}

/**
 * Re-clamps an existing dragged card view state after viewport resize or collapse/expand height changes.
 * Leaves un-dragged cards (`position === null`) untouched.
 */
export function reclampFloatingCardState(
  state: TourCardViewState,
  cardSize: TourCardRectSize,
  stageSize: TourCardRectSize,
  insets: StageInsets = {},
  margin: number = DEFAULT_TOUR_CARD_MARGIN,
): TourCardViewState {
  if (state.position === null) return state;
  return {
    ...state,
    position: clampFloatingCardPosition(state.position, cardSize, stageSize, insets, margin),
  };
}

/**
 * Returns true if the pointer target resides inside an interactive element
 * (buttons, links, inputs, disclosures, wiki links, etc.) that must never initiate dragging.
 */
export function isCityCardInteractiveTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const maybeNode = target as {
    closest?: (selector: string) => unknown;
    parentElement?: Element | null;
  };
  const elementTarget: EventTarget | null =
    typeof maybeNode.closest === 'function' ? target : (maybeNode.parentElement ?? null);
  if (!elementTarget) return false;
  if (isInteractiveDragTarget(elementTarget)) return true;
  const el = elementTarget as { closest?: (selector: string) => unknown };
  if (typeof el.closest !== 'function') return false;
  return Boolean(el.closest(CITY_INTERACTIVE_SELECTOR));
}

export interface FloatingCardDragOptions {
  card: HTMLElement;
  /** Containing stage/viewport element for measuring bounds. */
  getContainer: () => HTMLElement | null;
  /** Optional bottom obstacle (e.g. `.timeline`) to remain strictly above. */
  getBottomObstacle?: () => HTMLElement | null;
  /** CSS selector matching dedicated drag handle regions inside `card`. */
  handleSelector: string;
  /** Allow mouse/pen dragging from non-interactive card surface outside handle (never hijacks touch scroll or scrollbars). */
  allowBodyMouseDrag?: boolean;
  /** Minimum clearance in px from stage edges and bottom obstacle (default 12px). */
  margin?: number;
  signal: AbortSignal;
}

export interface FloatingCardDragController {
  getPosition(): TourCardPosition | null;
  reclamp(): void;
  reset(): void;
  isDragging(): boolean;
}

/**
 * Attaches Pointer Events drag-to-move with strict stage clamping and ResizeObserver re-clamping
 * to a floating card element in `demos/city`.
 *
 * Captures pointers directly on `card` (never on replaceable inner child elements) so live
 * innerHTML refreshes during simulation playback never drop an active drag gesture.
 */
export function attachFloatingCardDrag(
  options: FloatingCardDragOptions,
): FloatingCardDragController {
  const {
    card,
    getContainer,
    getBottomObstacle,
    handleSelector,
    allowBodyMouseDrag = false,
    margin = DEFAULT_TOUR_CARD_MARGIN,
    signal,
  } = options;

  let position: TourCardPosition | null = null;
  let dragging = false;
  let activeCleanup: (() => void) | null = null;

  const clearInlinePosition = () => {
    card.classList.remove('is-dragged');
    card.style.left = '';
    card.style.top = '';
    card.style.bottom = '';
    card.style.right = '';
    card.style.translate = '';
  };

  const applyPosition = (pos: TourCardPosition | null) => {
    if (!pos) {
      clearInlinePosition();
      return;
    }
    card.classList.add('is-dragged');
    card.style.left = `${pos.x}px`;
    card.style.top = `${pos.y}px`;
    card.style.bottom = 'auto';
    card.style.right = 'auto';
    card.style.translate = 'none';
  };

  const measureBounds = () => {
    if (card.hidden) return null;
    if (getComputedStyle(card).position !== 'absolute') {
      return null;
    }
    const container =
      (card.offsetParent as HTMLElement | null) ?? getContainer() ?? card.parentElement;
    if (!container) return null;

    const containerRect = container.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const innerWidth = container.clientWidth > 0 ? container.clientWidth : containerRect.width;
    const innerHeight = container.clientHeight > 0 ? container.clientHeight : containerRect.height;
    if (innerWidth <= 0 || innerHeight <= 0 || cardRect.width <= 0 || cardRect.height <= 0) {
      return null;
    }

    const originLeft = containerRect.left + container.clientLeft;
    const originTop = containerRect.top + container.clientTop;
    const innerBottom = originTop + innerHeight;

    let bottomInset = 0;
    const obstacle = getBottomObstacle?.();
    if (obstacle && !obstacle.hidden) {
      const obsStyle = getComputedStyle(obstacle);
      if (obsStyle.position === 'absolute' || obsStyle.position === 'fixed') {
        const obsRect = obstacle.getBoundingClientRect();
        if (obsRect.height > 0 && obsRect.top < innerBottom) {
          bottomInset = Math.max(0, innerBottom - obsRect.top);
        }
      }
    }

    return {
      originLeft,
      originTop,
      stageSize: { width: innerWidth, height: innerHeight },
      cardSize: { width: cardRect.width, height: cardRect.height },
      cardRect,
      insets: { top: 0, right: 0, bottom: bottomInset, left: 0 } satisfies StageInsets,
    };
  };

  const reclamp = () => {
    if (position === null) return;
    if (card.hidden) return;
    if (getComputedStyle(card).position !== 'absolute') {
      clearInlinePosition();
      return;
    }
    const bounds = measureBounds();
    if (!bounds) return;
    const next = clampFloatingCardPosition(
      position,
      bounds.cardSize,
      bounds.stageSize,
      bounds.insets,
      margin,
    );
    if (next.x !== position.x || next.y !== position.y || !card.classList.contains('is-dragged')) {
      position = next;
      applyPosition(next);
    }
  };

  const reset = () => {
    activeCleanup?.();
    position = null;
    applyPosition(null);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || card.hidden) return;
    if (getComputedStyle(card).position !== 'absolute') return;
    if (isCityCardInteractiveTarget(e.target)) return;

    const targetEl =
      e.target instanceof Element ? e.target : ((e.target as Node | null)?.parentElement ?? null);
    const inHandle = Boolean(targetEl?.closest(handleSelector));

    if (!inHandle) {
      if (!allowBodyMouseDrag || e.pointerType === 'touch') return;
      if (targetEl?.closest(BODY_NO_DRAG_SELECTOR)) return;
      const cRect = card.getBoundingClientRect();
      if (
        e.clientX >= cRect.left + card.clientLeft + card.clientWidth ||
        e.clientY >= cRect.top + card.clientTop + card.clientHeight
      ) {
        return;
      }
    }

    const bounds = measureBounds();
    if (!bounds) return;

    activeCleanup?.();

    const origin: DragOrigin = {
      cardX: bounds.cardRect.left - bounds.originLeft,
      cardY: bounds.cardRect.top - bounds.originTop,
      pointerX: e.clientX,
      pointerY: e.clientY,
    };
    const pointerId = e.pointerId;

    e.preventDefault();
    e.stopPropagation();

    try {
      card.setPointerCapture?.(pointerId);
    } catch {
      // Ignore synthetic events without active pointer
    }

    dragging = true;
    card.classList.add('is-dragging');

    const onPointerMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const liveRect = card.getBoundingClientRect();
      const currentCardSize: TourCardRectSize =
        liveRect.width > 0 && liveRect.height > 0
          ? { width: liveRect.width, height: liveRect.height }
          : bounds.cardSize;
      const clamped = computeDraggedCardPosition(
        origin,
        { x: ev.clientX, y: ev.clientY },
        currentCardSize,
        bounds.stageSize,
        bounds.insets,
        margin,
      );
      if (!position || position.x !== clamped.x || position.y !== clamped.y) {
        position = clamped;
        applyPosition(clamped);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      try {
        if (card.hasPointerCapture?.(pointerId)) {
          card.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore release errors
      }
      dragging = false;
      card.classList.remove('is-dragging');
      if (activeCleanup === cleanup) {
        activeCleanup = null;
      }
    };

    const onPointerEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
    };

    activeCleanup = cleanup;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
  };

  card.addEventListener('pointerdown', onPointerDown, { signal });
  window.addEventListener('resize', reclamp, { signal });

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => reclamp());
    ro.observe(card);
    const container = getContainer();
    if (container && container !== card) ro.observe(container);
    const obstacle = getBottomObstacle?.();
    if (obstacle) ro.observe(obstacle);
  }

  signal.addEventListener(
    'abort',
    () => {
      activeCleanup?.();
      ro?.disconnect();
    },
    { once: true },
  );

  return {
    getPosition: () => (position ? { ...position } : null),
    reclamp,
    reset,
    isDragging: () => dragging,
  };
}
