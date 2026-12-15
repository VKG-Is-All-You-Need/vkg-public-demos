/**
 * Pure, framework-agnostic layout helpers for the draggable and minimizable floating tour card.
 */

export interface TourCardPosition {
  x: number;
  y: number;
}

export interface TourCardRectSize {
  width: number;
  height: number;
}

export interface TourCardViewState {
  minimized: boolean;
  position: TourCardPosition | null;
}

export const DEFAULT_TOUR_CARD_MARGIN = 12;

const INTERACTIVE_TARGET_SELECTOR =
  'button, a, input, select, textarea, label, [role="button"], [role="tab"], [data-tour-no-drag]';

/**
 * Clamps a floating card's top-left (x, y) position strictly within its container bounds.
 */
export function clampTourCardPosition(
  pos: TourCardPosition,
  cardSize: TourCardRectSize,
  boundsSize: TourCardRectSize,
  margin: number = DEFAULT_TOUR_CARD_MARGIN,
): TourCardPosition {
  const safeMargin = Number.isFinite(margin) && margin >= 0 ? margin : DEFAULT_TOUR_CARD_MARGIN;
  const safeCardW = Number.isFinite(cardSize.width) && cardSize.width > 0 ? cardSize.width : 0;
  const safeCardH = Number.isFinite(cardSize.height) && cardSize.height > 0 ? cardSize.height : 0;
  const safeBoundsW =
    Number.isFinite(boundsSize.width) && boundsSize.width > 0 ? boundsSize.width : safeCardW;
  const safeBoundsH =
    Number.isFinite(boundsSize.height) && boundsSize.height > 0 ? boundsSize.height : safeCardH;

  const maxX = Math.max(safeMargin, safeBoundsW - safeCardW - safeMargin);
  const maxY = Math.max(safeMargin, safeBoundsH - safeCardH - safeMargin);

  const rawX = Number.isFinite(pos.x) ? pos.x : safeMargin;
  const rawY = Number.isFinite(pos.y) ? pos.y : safeMargin;

  return {
    x: Math.round(Math.min(maxX, Math.max(safeMargin, rawX))),
    y: Math.round(Math.min(maxY, Math.max(safeMargin, rawY))),
  };
}

/**
 * Returns true if the pointer target resides inside an interactive element that should not initiate dragging.
 */
export function isInteractiveDragTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const maybeEl = target as { closest?: unknown };
  if (typeof maybeEl.closest !== 'function') return false;
  return Boolean(
    (maybeEl.closest as (selector: string) => unknown)(INTERACTIVE_TARGET_SELECTOR),
  );
}

/**
 * Toggles the minimized state while preserving the user's dragged position.
 */
export function toggleTourCardMinimized(state: TourCardViewState): TourCardViewState {
  return {
    minimized: !state.minimized,
    position: state.position,
  };
}

/**
 * Re-clamps an existing dragged position after viewport resize or expand/collapse dimension changes.
 */
export function updateTourCardPositionForResize(
  state: TourCardViewState,
  cardSize: TourCardRectSize,
  boundsSize: TourCardRectSize,
  margin: number = DEFAULT_TOUR_CARD_MARGIN,
): TourCardViewState {
  if (state.position === null) return state;
  return {
    ...state,
    position: clampTourCardPosition(state.position, cardSize, boundsSize, margin),
  };
}
