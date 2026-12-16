import * as THREE from 'three';

export type Mode = 'day' | 'night';

export const ACCENT = new THREE.Color('#49bbdd');
export const AMBER = new THREE.Color('#e6c07b');

export const PALETTE = {
  day: {
    background: 0xe3e8e9,
    hemiSky: 0xdcebf8,
    hemiGround: 0xa9a291,
    hemi: 1.35,
    sun: 0xfff0d8,
    sunIntensity: 3.1,
    exposure: 0.95,
    bloom: 0.1,
  },
  night: {
    background: 0x05070a,
    hemiSky: 0x30476a,
    hemiGround: 0x06080b,
    hemi: 0.7,
    sun: 0xa9bfff,
    sunIntensity: 0.55,
    exposure: 1.1,
    bloom: 0.9,
  },
} as const;
