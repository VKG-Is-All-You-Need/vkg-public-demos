import { city, CITY, GRID } from '../geo/city';
import { pointInPolygon, type Point } from '../geo/spatial';
import { tripsOf, vehicleAt } from './traffic';
import { vehicleById } from './vehicles';
import { itinerary } from './mobility';
import { edgeById, nodeById } from './roads';
import { doorOf, walkRoute } from './walk';

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const streets = [...edgeById.values()].map((e) => ({
  a: nodeById.get(e.a)! as Point,
  b: nodeById.get(e.b)! as Point,
}));
// Outer-facing entrances open onto the perimeter footways between street gates.
for (const block of city.blocks) {
  const x = block.x - GRID.street / 2,
    y = block.y - GRID.street / 2;
  for (const side of [x, x + GRID.width])
    if (side === 0 || side === CITY.width)
      streets.push({ a: { x: side, y }, b: { x: side, y: y + GRID.height } });
  for (const side of [y, y + GRID.height])
    if (side === 0 || side === CITY.height)
      streets.push({ a: { x, y: side }, b: { x: x + GRID.width, y: side } });
}

function access(p: Point) {
  const clamp = (n: number, a: number, b: number) => Math.min(Math.max(a, b), Math.max(Math.min(a, b), n));
  const candidates = streets.map(({ a, b }, index) => ({
    index,
    foot: { x: clamp(p.x, a.x, b.x), y: clamp(p.y, a.y, b.y) },
  }));
  const best = candidates.reduce((a, b) => (distance(p, a.foot) <= distance(p, b.foot) ? a : b));
  const stub = pointInPolygon(p, city.parks[0].area) ? walkRoute(p, best.foot).points : [p, best.foot];
  return { ...best, stub };
}

function compact(path: Point[]) {
  const points: Point[] = [];
  for (const p of path) {
    while (points.length >= 2) {
      const a = points.at(-2)!,
        b = points.at(-1)!;
      if (Math.abs((p.x - b.x) * (b.y - a.y) - (p.y - b.y) * (b.x - a.x)) > 0.01) break;
      points.pop();
    }
    if (!points.length || distance(p, points.at(-1)!) > 0.1) points.push(p);
  }
  return points;
}

// Split the two streets at the projected entrances. Routing via a nearest
// intersection alone would introduce a U-turn on same-street trips.
export function roadPath(start: Point, end: Point) {
  const from = access(start),
    to = access(end);
  const graph = new Map<string, Point[]>();
  const key = (p: Point) => p.x + ',' + p.y;
  const add = (p: Point, q: Point) => graph.set(key(p), [...(graph.get(key(p)) ?? []), q]);
  streets.forEach(({ a, b }, index) => {
    const stops = [a, b, ...[from, to].filter((s) => s.index === index).map((s) => s.foot)].sort(
      (p, q) => distance(a, p) - distance(a, q),
    );
    for (let i = 1; i < stops.length; i++) {
      add(stops[i - 1], stops[i]);
      add(stops[i], stops[i - 1]);
    }
  });
  const pending = [from.foot];
  const costs = new Map([[key(from.foot), 0]]);
  const previous = new Map<string, Point>();
  while (pending.length) {
    pending.sort((p, q) => costs.get(key(q))! - costs.get(key(p))!);
    const here = pending.pop()!;
    if (key(here) === key(to.foot)) break;
    for (const next of graph.get(key(here)) ?? []) {
      const cost = costs.get(key(here))! + distance(here, next);
      if (cost >= (costs.get(key(next)) ?? Infinity)) continue;
      costs.set(key(next), cost);
      previous.set(key(next), here);
      pending.push(next);
    }
  }
  if (!costs.has(key(to.foot))) return [];
  const path: Point[] = [];
  for (let p: Point | undefined = to.foot; p; p = previous.get(key(p))) path.unshift(p);
  return compact([...from.stub, ...path, ...to.stub.slice().reverse()]);
}

export function entrance(id: number) {
  return doorOf(city.buildings.find((b) => b.id === id)!);
}

// A vehicle leg stores only the two endpoints. Boarding curbs, waits and
// indoor centers are simulation samples, not successive stops on the map.
export function dayRoutes(id: string, day: number) {
  const legs = itinerary(id, day);
  const stops: Point[] = [];
  const add = (p?: Point) => {
    if (p && (!stops.length || distance(p, stops.at(-1)!) > 0.1)) stops.push(p);
  };
  const through = legs.filter((l) => l.building).length < 2;
  for (const leg of legs) {
    if (leg.building) add(entrance(leg.building));
    else if (leg.mode === 'metro') leg.path.forEach(add);
    else if (leg.mode === 'event' || leg.mode === 'run' || leg.mode === 'stroll') add(leg.path[0]);
    else if (leg.vehicle && !leg.path.length) {
      // A driver's duty interval refers to a vehicle instead of storing a polyline.
      const vehicle = vehicleById.get(leg.vehicle)!;
      const stopAt = (time: number) => {
        const p = vehicleAt(vehicle, time);
        if (p) add(access(p).foot);
      };
      stopAt(leg.start + 0.1);
      for (const trip of tripsOf(day)) {
        if (trip.vehicle === leg.vehicle && trip.pickup >= leg.start && trip.arrive <= leg.end) {
          stopAt(trip.pickup + 0.1);
          stopAt(trip.arrive - 0.1);
        }
      }
      stopAt(leg.end - 0.1);
    } else if (through && leg.vehicle) {
      add(access(leg.path[0]).foot);
      add(access(leg.path.at(-1)!).foot);
    }
  }
  return stops
    .slice(1)
    .map((stop, i) => roadPath(stops[i], stop))
    .filter((p) => p.length > 1);
}

// Offset adjacent right-angle segments by at most one lane. Short links
// shrink the offset so the inside of a corner can never fold back.
export function lane(path: Point[], offset: number) {
  const normal = path.slice(1).map((b, i) => {
    const a = path[i],
      length = distance(a, b);
    const k = Math.sign(offset) * Math.min(Math.abs(offset) / length, 0.3);
    return { x: (b.y - a.y) * k, y: (a.x - b.x) * k };
  });
  return path.map((p, i) => ({
    x: p.x + (normal[i - 1]?.x ?? 0) + (normal[i]?.x ?? 0),
    y: p.y + (normal[i - 1]?.y ?? 0) + (normal[i]?.y ?? 0),
  }));
}
