export type ModelCategory =
  | 'buildings'
  | 'vehicles'
  | 'nature'
  | 'street'
  | 'characters';

export interface ModelEntry {
  id: string;
  category: ModelCategory;
  /** Relative path under public/models/ (resolved via import.meta.env.BASE_URL). */
  path: string;
  rotationY: number;
  centerXZ: boolean;
  bakeVertexColors: boolean;
  poseArms: boolean;
  generateWindowEmissive: boolean;
  license: 'CC0-1.0';
  author: 'Kenney';
  sourcePack: string;
  sourceUrl: string;
}

export function resolveModelUrl(relPath: string): string {
  const clean = relPath.replace(/^\/+/, '');
  const base = import.meta.env.BASE_URL || './';
  const joined = `${base.endsWith('/') ? base : `${base}/`}${clean}`;
  if (typeof document !== 'undefined' && document.baseURI) {
    return new URL(joined, document.baseURI).href;
  }
  return joined;
}

const COMMERCIAL_PACK = 'City Kit (Commercial)';
const COMMERCIAL_URL = 'https://kenney.nl/assets/city-kit-commercial';
const SUBURBAN_PACK = 'City Kit (Suburban)';
const SUBURBAN_URL = 'https://kenney.nl/assets/city-kit-suburban';
const INDUSTRIAL_PACK = 'City Kit (Industrial)';
const INDUSTRIAL_URL = 'https://kenney.nl/assets/city-kit-industrial';
const ROADS_PACK = 'City Kit (Roads)';
const ROADS_URL = 'https://kenney.nl/assets/city-kit-roads';
const CAR_PACK = 'Car Kit';
const CAR_URL = 'https://kenney.nl/assets/car-kit';
const TRAIN_PACK = 'Train Kit';
const TRAIN_URL = 'https://kenney.nl/assets/train-kit';
const NATURE_PACK = 'Nature Kit';
const NATURE_URL = 'https://kenney.nl/assets/nature-kit';
const CHARACTERS_PACK = 'Mini Characters';
const CHARACTERS_URL = 'https://kenney.nl/assets/mini-characters';

function building(
  id: string,
  file: string,
  sourcePack = COMMERCIAL_PACK,
  sourceUrl = COMMERCIAL_URL,
): ModelEntry {
  return {
    id,
    category: 'buildings',
    path: `models/buildings/${file}`,
    rotationY: 0,
    centerXZ: true,
    bakeVertexColors: false,
    poseArms: false,
    generateWindowEmissive: true,
    license: 'CC0-1.0',
    author: 'Kenney',
    sourcePack,
    sourceUrl,
  };
}

function vehicle(
  id: string,
  file: string,
  sourcePack = CAR_PACK,
  sourceUrl = CAR_URL,
): ModelEntry {
  return {
    id,
    category: 'vehicles',
    path: `models/vehicles/${file}`,
    // Vehicles in Kenney car-kit and train-kit face +Z; city heading=0 faces +X.
    rotationY: Math.PI / 2,
    centerXZ: true,
    bakeVertexColors: false,
    poseArms: false,
    generateWindowEmissive: false,
    license: 'CC0-1.0',
    author: 'Kenney',
    sourcePack,
    sourceUrl,
  };
}

function character(id: string, file: string): ModelEntry {
  return {
    id,
    category: 'characters',
    path: `models/characters/${file}`,
    // Characters in Kenney mini-characters face +Z; pedestrian heading=0 faces +X.
    rotationY: Math.PI / 2,
    centerXZ: true,
    bakeVertexColors: false,
    poseArms: true,
    generateWindowEmissive: false,
    license: 'CC0-1.0',
    author: 'Kenney',
    sourcePack: CHARACTERS_PACK,
    sourceUrl: CHARACTERS_URL,
  };
}

export const MODEL_CATALOG: readonly ModelEntry[] = [
  // Buildings (11)
  building('shop-a', 'shop-a.glb'),
  building('cafe-c', 'cafe-c.glb'),
  building('clinic-e', 'clinic-e.glb'),
  building('market-k', 'market-k.glb'),
  building('apt-l', 'apt-l.glb'),
  building('tower-m', 'tower-m.glb'),
  building('hospital-n', 'hospital-n.glb'),
  building('skyscraper-a', 'skyscraper-a.glb'),
  building('skyscraper-b', 'skyscraper-b.glb'),
  building('villa-b', 'villa-b.glb', SUBURBAN_PACK, SUBURBAN_URL),
  building('pavilion-m', 'pavilion-m.glb', SUBURBAN_PACK, SUBURBAN_URL),

  // Vehicles (5)
  vehicle('sedan', 'sedan.glb'),
  vehicle('suv', 'suv.glb'),
  vehicle('taxi', 'taxi.glb'),
  vehicle('van', 'van.glb'),
  vehicle('bus', 'bus.glb', TRAIN_PACK, TRAIN_URL),

  // Nature (3)
  {
    id: 'tree-oak',
    category: 'nature',
    path: 'models/nature/tree-oak.glb',
    rotationY: 0,
    centerXZ: true,
    bakeVertexColors: true,
    poseArms: false,
    generateWindowEmissive: false,
    license: 'CC0-1.0',
    author: 'Kenney',
    sourcePack: NATURE_PACK,
    sourceUrl: NATURE_URL,
  },
  {
    id: 'tree-pine',
    category: 'nature',
    path: 'models/nature/tree-pine.glb',
    rotationY: 0,
    centerXZ: true,
    bakeVertexColors: true,
    poseArms: false,
    generateWindowEmissive: false,
    license: 'CC0-1.0',
    author: 'Kenney',
    sourcePack: NATURE_PACK,
    sourceUrl: NATURE_URL,
  },
  {
    id: 'bush-large',
    category: 'nature',
    path: 'models/nature/bush-large.glb',
    rotationY: 0,
    centerXZ: true,
    bakeVertexColors: true,
    poseArms: false,
    generateWindowEmissive: false,
    license: 'CC0-1.0',
    author: 'Kenney',
    sourcePack: NATURE_PACK,
    sourceUrl: NATURE_URL,
  },

  // Street furniture & sensors (4)
  {
    id: 'street-lamp',
    category: 'street',
    path: 'models/street/street-lamp.glb',
    rotationY: 0,
    // Keep pole base anchored at local (0, 0) while the curved arm extends toward -Z.
    centerXZ: false,
    bakeVertexColors: false,
    poseArms: false,
    generateWindowEmissive: false,
    license: 'CC0-1.0',
    author: 'Kenney',
    sourcePack: ROADS_PACK,
    sourceUrl: ROADS_URL,
  },
  {
    id: 'traffic-light',
    category: 'street',
    path: 'models/street/traffic-light.glb',
    rotationY: 0,
    centerXZ: true,
    bakeVertexColors: false,
    poseArms: false,
    generateWindowEmissive: false,
    license: 'CC0-1.0',
    author: 'Kenney',
    sourcePack: ROADS_PACK,
    sourceUrl: ROADS_URL,
  },
  {
    id: 'transit-shelter',
    category: 'street',
    path: 'models/street/transit-shelter.glb',
    rotationY: 0,
    centerXZ: true,
    bakeVertexColors: false,
    poseArms: false,
    generateWindowEmissive: false,
    license: 'CC0-1.0',
    author: 'Kenney',
    sourcePack: COMMERCIAL_PACK,
    sourceUrl: COMMERCIAL_URL,
  },
  {
    id: 'solar-panel',
    category: 'street',
    path: 'models/street/solar-panel.glb',
    rotationY: 0,
    centerXZ: true,
    bakeVertexColors: false,
    poseArms: false,
    generateWindowEmissive: false,
    license: 'CC0-1.0',
    author: 'Kenney',
    sourcePack: INDUSTRIAL_PACK,
    sourceUrl: INDUSTRIAL_URL,
  },

  // Pedestrians (3)
  character('pedestrian-a', 'pedestrian-a.glb'),
  character('pedestrian-b', 'pedestrian-b.glb'),
  character('pedestrian-c', 'pedestrian-c.glb'),
];
