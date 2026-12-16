import { expect, it } from 'vitest';
import { adjustWindow, fitWindow, limits, WindowLayout, type WindowId } from '../city/floatingWindow';

const bounds = { x: 30, y: 60, width: 1140, height: 676 };
const start = { x: 250, y: 140, width: 390, height: 400 };
it.each([
  ['e', 250, 440, 400],
  ['w', 300, 340, 400],
  ['s', 250, 390, 485],
  ['se', 250, 440, 485],
  ['sw', 300, 340, 485],
] as const)('resizes the %s grip with the opposite anchor fixed', (edge, x, width, height) => {
  expect(adjustWindow('left', start, bounds, edge, 50, 85)).toEqual({ x, y: start.y, width, height });
});
it.each(Object.keys(limits) as WindowId[])('constrains %s to the visible stage above the timeline', (id) => {
  const [minWidth, minHeight, maxWidth, maxHeight = Infinity] = limits[id];
  const tiny = adjustWindow(id, start, bounds, 'se', -999, -999);
  expect(tiny).toMatchObject({ width: minWidth, height: minHeight });
  const west = adjustWindow(id, start, bounds, 'sw', 999, -999);
  expect(west.x + west.width).toBe(start.x + start.width);
  expect(west.width).toBe(minWidth);
  const topLeft = adjustWindow(id, start, bounds, 'move', -999, -999);
  expect(topLeft).toMatchObject({ x: 40, y: 70 });
  const enlarged = adjustWindow(id, topLeft, bounds, 'se', 5000, 5000);
  expect(enlarged.width).toBe(maxWidth);
  expect(enlarged.height).toBe(Math.min(maxHeight, 656));
  const right = adjustWindow(id, start, bounds, 'move', 9999, 9999);
  expect(right.x + right.width).toBe(1160);
  expect(right.y + right.height).toBe(726);
  const smaller = fitWindow(id, right, { x: 0, y: 0, width: 340, height: 250 });
  expect(smaller).toEqual({ x: 10, y: 10, width: 320, height: 230 });
  const compact = fitWindow(id, { ...start, width: 145, height: 38 }, bounds, true);
  expect(compact.height).toBe(38);
});
it('restores the original frame after minimize and clears geometry and pills on reset', () => {
  const layout = new WindowLayout();
  for (const id of Object.keys(limits) as WindowId[]) {
    layout.custom.set(id, start);
    layout.minimize(id, true);
    expect(layout.minimized.has(id)).toBe(true);
    layout.minimize(id, false);
    expect(layout.custom.get(id)).toEqual(start);
    layout.minimize(id, true);
  }
  layout.reset('left');
  expect(layout.custom.size).toBe(4);
  expect(layout.minimized.has('left')).toBe(false);
  layout.reset();
  expect(layout.custom.size + layout.minimized.size).toBe(0);
});
