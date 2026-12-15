import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TOUR_CARD_MARGIN,
  clampTourCardPosition,
  isInteractiveDragTarget,
  toggleTourCardMinimized,
  updateTourCardPositionForResize,
} from '../src/tourCardLayout';

describe('tourCardLayout helpers', () => {
  const card = { width: 420, height: 240 };
  const stage = { width: 1280, height: 800 };

  it('clamps out-of-bounds positions strictly inside container margins', () => {
    expect(clampTourCardPosition({ x: -120, y: -40 }, card, stage)).toEqual({
      x: DEFAULT_TOUR_CARD_MARGIN,
      y: DEFAULT_TOUR_CARD_MARGIN,
    });

    expect(clampTourCardPosition({ x: 5000, y: 5000 }, card, stage)).toEqual({
      x: 1280 - 420 - DEFAULT_TOUR_CARD_MARGIN,
      y: 800 - 240 - DEFAULT_TOUR_CARD_MARGIN,
    });
  });

  it('preserves interior coordinates rounded cleanly and handles non-finite inputs', () => {
    expect(clampTourCardPosition({ x: 123.6, y: 204.2 }, card, stage)).toEqual({
      x: 124,
      y: 204,
    });
    expect(clampTourCardPosition({ x: Number.NaN, y: Number.POSITIVE_INFINITY }, card, stage)).toEqual({
      x: DEFAULT_TOUR_CARD_MARGIN,
      y: DEFAULT_TOUR_CARD_MARGIN,
    });
  });

  it('handles tiny containers smaller than the card without returning values below margin', () => {
    expect(
      clampTourCardPosition({ x: 200, y: 300 }, { width: 500, height: 400 }, { width: 320, height: 280 }),
    ).toEqual({
      x: DEFAULT_TOUR_CARD_MARGIN,
      y: DEFAULT_TOUR_CARD_MARGIN,
    });
  });

  it('detects interactive controls that must not start a header drag', () => {
    const fakeButton = {
      closest: (selector: string) => (selector.includes('button') ? {} : null),
    };
    const fakeHeaderText = {
      closest: () => null,
    };

    expect(isInteractiveDragTarget(fakeButton as unknown as EventTarget)).toBe(true);
    expect(isInteractiveDragTarget(fakeHeaderText as unknown as EventTarget)).toBe(false);
    expect(isInteractiveDragTarget(null)).toBe(false);
  });

  it('preserves user dragged position when toggling minimize/expand and re-clamps on resize/expand', () => {
    const initial = { minimized: false, position: { x: 900, y: 600 } };
    const minimized = toggleTourCardMinimized(initial);
    expect(minimized).toEqual({ minimized: true, position: { x: 900, y: 600 } });

    const expanded = toggleTourCardMinimized(minimized);
    expect(expanded).toEqual({ minimized: false, position: { x: 900, y: 600 } });

    // When viewport shrinks or card expands back from pill -> full card, clamp keeps it onscreen
    const reclamped = updateTourCardPositionForResize(
      expanded,
      { width: 460, height: 260 },
      { width: 1024, height: 720 },
    );
    expect(reclamped).toEqual({
      minimized: false,
      position: {
        x: 1024 - 460 - DEFAULT_TOUR_CARD_MARGIN,
        y: 720 - 260 - DEFAULT_TOUR_CARD_MARGIN,
      },
    });

    // Un-dragged card (position === null) stays un-dragged on resize
    const unmoved = { minimized: false, position: null };
    expect(updateTourCardPositionForResize(unmoved, card, stage)).toBe(unmoved);
  });
});
