import * as THREE from 'three';
import type { Selection } from '../city/scene';

export type PickResolver = (instanceId: number | undefined) => Selection | null;

/**
 * Registers non-recursive raycast targets passed to Stage.pick(...) and resolves
 * either plain meshes (via userData) or InstancedMesh hits (via instanceId).
 */
export class PickRegistry {
  readonly pickObjects: THREE.Object3D[] = [];
  private readonly resolvers = new Map<THREE.Object3D, PickResolver>();

  register(object: THREE.Object3D, resolver: PickResolver): void {
    if (!this.resolvers.has(object)) {
      this.pickObjects.push(object);
    }
    this.resolvers.set(object, resolver);
  }

  resolve(hit: THREE.Intersection | null): Selection | null {
    if (!hit) return null;
    const resolver = this.resolvers.get(hit.object);
    if (!resolver) return null;
    return resolver(hit.instanceId);
  }
}
