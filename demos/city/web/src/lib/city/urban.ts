/** One deterministic inventory for GIS, GLB batches and camera targets. */
import { city } from '../geo/city';
import { pointInPolygon, seededRandom, type Point } from '../geo/spatial';
import { platformOf } from './plans';
import { BUS_LOOP, edgeById, nodeById, roads } from './roads';
import { ENV_SENSORS, STATION } from './sensors';
import { HOUR, timeOfDay } from './time';

export type UrbanSelection =
  | { type: 'tree' | 'shrub' | 'lamp' | 'station' | 'stop'; id: number }
  | { type: 'park' | 'lake' | 'weather'; id: string };

const park = city.parks[0];
const treeRandom = seededRandom(42);
const treeSpots: { p: Point; height: number; modelId: string; rot: number; tint: number }[] = [];
const nearBuilding = (p: Point, gap: number) =>
  city.buildings.some(
    ({ footprint: f }) =>
      p.x > f.x - gap && p.x < f.x + f.w + gap && p.y > f.y - gap && p.y < f.y + f.h + gap,
  );

const parkTreeIds = ['tree-oak', 'tree-pine'];
let parkCount = 0;
while (parkCount < 90) {
  const p = { x: 652 + treeRandom() * 296, y: 372 + treeRandom() * 336 };
  const lakeDistance =
    ((p.x - park.lake.center.x) / (park.lake.rx + 10)) ** 2 +
    ((p.y - park.lake.center.y) / (park.lake.ry + 10)) ** 2;
  if (!pointInPolygon(p, park.area) || lakeDistance < 1 || nearBuilding(p, 8)) continue;
  const s = 4 + treeRandom() * 3;
  treeSpots.push({
    p,
    height: s * 2.1,
    modelId: parkTreeIds[parkCount % parkTreeIds.length],
    rot: treeRandom() * Math.PI * 2,
    tint: 0.9 + treeRandom() * 0.14,
  });
  parkCount++;
}

// Lakeside ornamental shrubs
for (let i = 0; i < 28; i++) {
  const a = (i / 28) * Math.PI * 2 + treeRandom() * 0.15;
  const rFactor = 1.07 + treeRandom() * 0.09;
  const p = {
    x: park.lake.center.x + Math.cos(a) * park.lake.rx * rFactor,
    y: park.lake.center.y + Math.sin(a) * park.lake.ry * rFactor,
  };
  if (!pointInPolygon(p, park.area) || nearBuilding(p, 6)) continue;
  treeSpots.push({
    p,
    height: 2.2 + treeRandom() * 1.1,
    modelId: 'bush-large',
    rot: treeRandom() * Math.PI * 2,
    tint: 0.92 + treeRandom() * 0.12,
  });
}

// Street trees along city blocks
let streetIdx = 0;
for (const block of city.blocks) {
  for (let x = block.x + 10; x < block.x + block.w - 6; x += 22) {
    for (const y of [block.y + 3, block.y + block.h - 3]) {
      if (!nearBuilding({ x, y }, 3)) {
        const s = 2.6 + treeRandom() * 1.2;
        treeSpots.push({
          p: { x, y },
          height: s * 2.15,
          modelId: streetIdx % 3 === 0 ? 'tree-pine' : 'tree-oak',
          rot: treeRandom() * Math.PI * 2,
          tint: 0.92 + treeRandom() * 0.12,
        });
        streetIdx++;
      }
    }
  }
}

// The original block rows face east–west. Fill the north–south verges too,
// between lamp poles and clear of building footprints.
for (const edge of roads.edges) {
  if (edge.axis !== 'ns') continue;
  const a = nodeById.get(edge.a)!;
  for (const x of [a.x - 15, a.x + 15]) {
    for (const y of [a.y + 54, a.y + 126]) {
      if (nearBuilding({ x, y }, 3) || pointInPolygon({ x, y }, park.area)) continue;
      treeSpots.push({
        p: { x, y }, height: 7 + treeRandom() * 2, modelId: 'tree-oak',
        rot: treeRandom() * Math.PI * 2, tint: 0.92 + treeRandom() * 0.12,
      });
    }
  }
}
interface LampSpot {
  p: Point;
  edgeId: number;
  inX: number;
  inZ: number;
}
const lampLocations: LampSpot[] = [];
for (const edge of roads.edges) {
  const a = nodeById.get(edge.a)!;
  const b = nodeById.get(edge.b)!;
  const steps = Math.round(edge.length / 40);
  for (let i = 1; i < steps; i++) {
    const x = a.x + ((b.x - a.x) * i) / steps;
    const y = a.y + ((b.y - a.y) * i) / steps;
    for (const side of [-1, 1]) {
      if (edge.axis === 'ew') {
        lampLocations.push({
          p: { x, y: y + side * 13.5 },
          edgeId: edge.id,
          inX: 0,
          inZ: side,
        });
      } else {
        lampLocations.push({
          p: { x: x + side * 13.5, y },
          edgeId: edge.id,
          inX: -side,
          inZ: 0,
        });
      }
    }
  }
}
function closestRoad(p: Point) {
  let best = Infinity;
  let id = 0;
  for (const edge of edgeById.values()) {
    const a = nodeById.get(edge.a)!;
    const b = nodeById.get(edge.b)!;
    const dx = Math.max(0, Math.min(a.x, b.x) - p.x, p.x - Math.max(a.x, b.x));
    const dy = Math.max(0, Math.min(a.y, b.y) - p.y, p.y - Math.max(a.y, b.y));
    if (dx * dx + dy * dy < best) {
      best = dx * dx + dy * dy;
      id = edge.id;
    }
  }
  return id;
}

function closestSensor(p: Point) {
  const distance = ({ at }: typeof ENV_SENSORS[number]) => Math.hypot(at.x - p.x, at.y - p.y);
  return ENV_SENSORS.reduce((a, b) => distance(a) <= distance(b) ? a : b).id;
}

const species = [
  ['法国梧桐', 'London plane'],
  ['银杏', 'Ginkgo'],
  ['香樟', 'Camphor'],
  ['垂柳', 'Weeping willow'],
];
let treeId = 0;
let shrubId = 0;
export const plantings = treeSpots.map((spot) => {
  const shrub = spot.modelId === 'bush-large';
  const type: 'tree' | 'shrub' = shrub ? 'shrub' : 'tree';
  const id = shrub ? ++shrubId : ++treeId;
  const inPark = pointInPolygon(spot.p, park.area);
  const edgeId = inPark ? null : closestRoad(spot.p);
  const protectedTree = !shrub && inPark && id % 29 === 0;
  const [speciesZh, speciesEn] = shrub ? ['海桐', 'Japanese mock orange']
    : species[edgeId === 14 ? 0 : (id - 1) % (inPark ? 4 : 3)];
  const [roleZh, roleEn] = shrub ? ['湖畔灌木', 'Lakeside shrub']
    : protectedTree ? ['古树保护', 'Protected tree']
    : inPark ? ['公园乔木', 'Park tree'] : ['行道树', 'Street tree'];
  const dbh = protectedTree ? 86 : Math.round(spot.height * 2.6 + id % 7);
  return {
    ...spot, type, id, edgeId, sensorId: closestSensor(spot.p),
    speciesZh, speciesEn, roleZh, roleEn, dbh,
    planted: protectedTree ? 1900 + id % 20 : 2024 - Math.round(dbh * 0.76),
    radius: spot.height * (spot.modelId === 'tree-pine' ? 0.24 : 0.34),
  };
});

export const lampSpots = lampLocations.map((spot, index) => ({
  ...spot, id: index + 1, sensorId: closestSensor(spot.p), ratedWatts: 60 + (index % 3) * 15,
}));

/** Shared 10-minute controller schedule for the luminaires and iot.lamp_readings. */
export function brightnessAt(t: number) {
  const h = Math.floor(timeOfDay(t) / 600) * 600 / HOUR;
  if (h < 17.5) return 0;
  if (h < 18.5) return Math.round((h - 17.5) * 100);
  return Math.round(Math.max(45, 100 - Math.max(0, h - 22) * 45));
}

export const urbanPositions = new Map<string, { p: Point; height: number }>([
  ['park:lakeside', { p: { x: 761, y: 493 }, height: 0 }],
  ['lake:lakeside', { p: park.lake.center, height: 0.08 }],
  ['weather:' + STATION.id, { p: STATION.at, height: 9 }],
]);
for (const spot of plantings) urbanPositions.set(spot.type + ':' + spot.id, spot);
for (const lamp of lampSpots) urbanPositions.set('lamp:' + lamp.id, { p: lamp.p, height: 8.4 });
for (const station of city.stations) urbanPositions.set('station:' + station.id, { p: station.location, height: 25 });
for (const id of BUS_LOOP) urbanPositions.set('stop:' + id, { p: platformOf(id), height: 5 });
