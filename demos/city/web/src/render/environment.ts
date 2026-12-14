import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface CityEnvironmentHandle {
  texture: THREE.Texture;
  setIntensity(intensity: number): void;
  dispose(): void;
}

/**
 * Generates a neutral PMREM environment from Three.js RoomEnvironment so PBR
 * materials on loaded GLB models retain crisp metallic and roof highlights
 * without external HDR downloads.
 */
export function installCityEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): CityEnvironmentHandle {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const room = new RoomEnvironment();
  const target = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();

  scene.environment = target.texture;
  scene.environmentIntensity = 0.22;

  return {
    texture: target.texture,
    setIntensity(intensity: number) {
      scene.environmentIntensity = intensity;
    },
    dispose() {
      if (scene.environment === target.texture) {
        scene.environment = null;
      }
      target.dispose();
    },
  };
}
