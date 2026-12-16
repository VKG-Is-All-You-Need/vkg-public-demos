import { expect, it } from 'vitest';
import { city } from '../lib/geo/city';
import { people } from '../lib/city/people';
import { dayRoutes, lane, entrance } from '../lib/city/itineraryRoute';

it('keeps each Starlight leg on street axes without clipping buildings or reversing at a join', () => {
  const journeys = people.filter((p) => p.companyId === 1).map((p) => dayRoutes(p.id, 0));
  expect(journeys).toHaveLength(39);
  expect(dayRoutes('P05', 0).length).toBeGreaterThan(0);
  const wu = dayRoutes('R004', 0);
  expect(wu).toHaveLength(4);
  expect(wu[0][0]).toEqual(entrance(26));
  expect(wu[0].at(-1)).toEqual(entrance(16));
  expect(lane(wu[1], 4)[1].x).not.toEqual(lane(wu[2], 4)[1].x);
  for (const routes of journeys) {
    expect(routes.length).toBeGreaterThan(0);
    for (const path of routes)
      for (const offset of [-9, 0, 4, 9]) {
        const pts = lane(path, offset);
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1],
            b = pts[i];
          expect(a.x === b.x || a.y === b.y).toBe(true);
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.1);
          if (i > 1) {
            const p = pts[i - 2];
            expect((a.x - p.x) * (b.x - a.x) + (a.y - p.y) * (b.y - a.y)).toBeCloseTo(0);
          }
          expect(
            city.buildings.some(
              ({ footprint: f }) =>
                Math.min(a.x, b.x) < f.x + f.w &&
                Math.max(a.x, b.x) > f.x &&
                Math.min(a.y, b.y) < f.y + f.h &&
                Math.max(a.y, b.y) > f.y,
            ),
          ).toBe(false);
        }
      }
  }
});
