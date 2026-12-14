import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { resolveModelUrl, type ModelEntry } from './modelCatalog';

export interface LoadedGlbAsset {
  entry: ModelEntry;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  size: THREE.Vector3;
  dispose(): void;
}

const sharedLoader = new GLTFLoader();
let decoderReadyPromise: Promise<void> | null = null;

function ensureDecoder(): Promise<void> {
  if (!decoderReadyPromise) {
    const decoder = MeshoptDecoder as typeof MeshoptDecoder & {
      ready?: Promise<void>;
    };
    sharedLoader.setMeshoptDecoder(decoder);
    decoderReadyPromise = decoder.ready ? decoder.ready : Promise.resolve();
  }
  return decoderReadyPromise;
}

function createWindowEmissiveMap(sourceTexture: THREE.Texture): THREE.CanvasTexture | null {
  const image = sourceTexture.image as
    | CanvasImageSource
    | { width?: number; height?: number }
    | undefined;
  if (!image || typeof document === 'undefined') return null;

  const width =
    (image as { naturalWidth?: number; width?: number }).naturalWidth ??
    (image as { width?: number }).width ??
    0;
  const height =
    (image as { naturalHeight?: number; height?: number }).naturalHeight ??
    (image as { height?: number }).height ??
    0;
  if (width <= 0 || height <= 0) return null;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(image as CanvasImageSource, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  const pixels = imgData.data;

  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const a = pixels[i + 3];
    // Discriminate Kenney glass-blue swatches from neutral slate walls/roofs and green/amber trim.
    const isWindowGlass = a > 120 && b - r >= 40 && b - g >= 20 && g > r;
    if (isWindowGlass) {
      pixels[i] = 255;
      pixels[i + 1] = 206;
      pixels[i + 2] = 128;
      pixels[i + 3] = 255;
    } else {
      pixels[i] = 0;
      pixels[i + 1] = 0;
      pixels[i + 2] = 0;
      pixels[i + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const emissive = new THREE.CanvasTexture(canvas);
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.flipY = sourceTexture.flipY;
  emissive.wrapS = sourceTexture.wrapS;
  emissive.wrapT = sourceTexture.wrapT;
  emissive.magFilter = THREE.LinearFilter;
  emissive.minFilter = THREE.LinearMipmapLinearFilter;
  emissive.needsUpdate = true;
  return emissive;
}

function measureArmMeanY(
  mesh: THREE.SkinnedMesh,
  armBoneIndex: number,
  sampleIndices: number[],
): number {
  const posAttr = mesh.geometry.getAttribute('position');
  const v = new THREE.Vector3();
  let sumY = 0;
  let count = 0;
  for (const idx of sampleIndices) {
    if (idx >= posAttr.count) continue;
    v.fromBufferAttribute(posAttr, idx);
    mesh.applyBoneTransform(idx, v);
    sumY += v.y;
    count++;
  }
  return count > 0 ? sumY / count : 0;
}

function findBoneVertices(
  geom: THREE.BufferGeometry,
  boneIndex: number,
): number[] {
  const skinIdx = geom.getAttribute('skinIndex');
  const skinW = geom.getAttribute('skinWeight');
  if (!skinIdx || !skinW || boneIndex < 0) return [];
  const hits: number[] = [];
  for (let i = 0; i < skinIdx.count; i++) {
    for (let k = 0; k < 4; k++) {
      const idx = skinIdx.getComponent(i, k);
      const w = skinW.getComponent(i, k);
      if (idx === boneIndex && w > 0.45) {
        hits.push(i);
        break;
      }
    }
  }
  return hits;
}

function poseCharacterArmsDown(meshes: THREE.SkinnedMesh[]): void {
  for (const mesh of meshes) {
    const bones = mesh.skeleton.bones;
    for (const boneName of ['arm-left', 'arm-right']) {
      const boneIdx = bones.findIndex((b) => b.name === boneName);
      if (boneIdx < 0) continue;
      const bone = bones[boneIdx];
      const verts = findBoneVertices(mesh.geometry, boneIdx);
      if (verts.length === 0) continue;

      const baseZ = bone.rotation.z;
      bone.rotation.z = baseZ - 1.02;
      bone.updateMatrixWorld(true);
      mesh.skeleton.update();
      const yNeg = measureArmMeanY(mesh, boneIdx, verts);

      bone.rotation.z = baseZ + 1.02;
      bone.updateMatrixWorld(true);
      mesh.skeleton.update();
      const yPos = measureArmMeanY(mesh, boneIdx, verts);

      // Pick whichever rotation sign lowers the arm along -Y.
      bone.rotation.z = yNeg <= yPos ? baseZ - 1.02 : baseZ + 1.02;
      bone.updateMatrixWorld(true);
      mesh.skeleton.update();
    }
  }
}

function toFloat32Attribute(
  attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): THREE.BufferAttribute {
  const count = attr.count;
  const itemSize = attr.itemSize;
  const out = new Float32Array(count * itemSize);
  for (let i = 0; i < count; i++) {
    out[i * itemSize] = attr.getX(i);
    if (itemSize >= 2) out[i * itemSize + 1] = attr.getY(i);
    if (itemSize >= 3) out[i * itemSize + 2] = attr.getZ(i);
    if (itemSize >= 4) out[i * itemSize + 3] = attr.getW(i);
  }
  return new THREE.BufferAttribute(out, itemSize, false);
}

function shiftFoliageColor(color: THREE.Color, dest: THREE.Color): THREE.Color {
  dest.copy(color);
  // Harmonize Kenney nature-kit swatches (teal foliage -> natural leaf green, peach bark -> warm bark brown).
  if (dest.g > dest.r * 1.25 && dest.b > 0.2) {
    dest.setRGB(
      Math.min(1, dest.r * 0.95 + 0.04),
      Math.min(1, dest.g * 0.78),
      dest.b * 0.34,
    );
  } else if (dest.r > dest.g * 1.3 && dest.g > 0.35 && dest.b < 0.45) {
    dest.setRGB(dest.r * 0.46, dest.g * 0.42, dest.b * 0.38);
  }
  return dest;
}

function extractNormalizedGeometry(
  gltf: GLTF,
  entry: ModelEntry,
): {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  size: THREE.Vector3;
} {
  gltf.scene.updateMatrixWorld(true);

  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  const allMeshes: THREE.Mesh[] = [];
  gltf.scene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      skinnedMeshes.push(obj as THREE.SkinnedMesh);
      allMeshes.push(obj as THREE.Mesh);
    } else if ((obj as THREE.Mesh).isMesh) {
      allMeshes.push(obj as THREE.Mesh);
    }
  });

  if (entry.poseArms && skinnedMeshes.length > 0) {
    poseCharacterArmsDown(skinnedMeshes);
    gltf.scene.updateMatrixWorld(true);
  }

  let baseMap: THREE.Texture | null = null;
  for (const mesh of allMeshes) {
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const std = mat as THREE.MeshStandardMaterial | undefined;
    if (std?.map) {
      baseMap = std.map;
      break;
    }
  }

  const parts: THREE.BufferGeometry[] = [];
  const tempVec = new THREE.Vector3();
  const tempColor = new THREE.Color();

  for (const mesh of allMeshes) {
    const rawGeom = mesh.geometry;
    let geom = rawGeom.clone();

    // Ensure quantized/normalized int16/uint16 attributes (e.g. EXT_meshopt_compression) are
    // expanded to unnormalized Float32 before any matrix or bone transforms to prevent overflow.
    for (const attrName of Object.keys(geom.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        if (!(entry.poseArms && (attrName === 'skinIndex' || attrName === 'skinWeight'))) {
          geom.deleteAttribute(attrName);
        }
        continue;
      }
      const attr = geom.getAttribute(attrName);
      if (
        attr &&
        (attr instanceof THREE.InterleavedBufferAttribute ||
          attr.normalized ||
          !(attr.array instanceof Float32Array))
      ) {
        geom.setAttribute(attrName, toFloat32Attribute(attr));
      }
    }

    if (entry.poseArms && (mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = mesh as THREE.SkinnedMesh;
      sm.skeleton.update();
      const pos = geom.getAttribute('position');
      if (pos) {
        for (let i = 0; i < pos.count; i++) {
          tempVec.fromBufferAttribute(pos, i);
          sm.applyBoneTransform(i, tempVec);
          tempVec.applyMatrix4(sm.matrixWorld);
          pos.setXYZ(i, tempVec.x, tempVec.y, tempVec.z);
        }
        pos.needsUpdate = true;
      }
      geom.deleteAttribute('skinIndex');
      geom.deleteAttribute('skinWeight');
      geom.computeVertexNormals();
    } else {
      geom.applyMatrix4(mesh.matrixWorld);
    }

    // Ensure consistent indexed/non-indexed format across merged sub-primitives.
    if (geom.index) {
      const nonIndexed = geom.toNonIndexed();
      geom.dispose();
      geom = nonIndexed;
    }

    if (!geom.getAttribute('normal')) {
      geom.computeVertexNormals();
    }
    if (!baseMap && geom.getAttribute('uv')) {
      geom.deleteAttribute('uv');
    }

    if (entry.bakeVertexColors || !baseMap) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const count = geom.getAttribute('position').count;
      const colors = new Float32Array(count * 3);
      if (geom.groups.length > 0 && mats.length > 1) {
        for (const group of geom.groups) {
          const mat = mats[group.materialIndex ?? 0] as THREE.MeshStandardMaterial | undefined;
          shiftFoliageColor(mat?.color ?? new THREE.Color(0xffffff), tempColor);
          const end = Math.min(count, group.start + group.count);
          for (let i = group.start; i < end; i++) {
            colors[i * 3] = tempColor.r;
            colors[i * 3 + 1] = tempColor.g;
            colors[i * 3 + 2] = tempColor.b;
          }
        }
      } else {
        const mat = mats[0] as THREE.MeshStandardMaterial | undefined;
        shiftFoliageColor(mat?.color ?? new THREE.Color(0xffffff), tempColor);
        for (let i = 0; i < count; i++) {
          colors[i * 3] = tempColor.r;
          colors[i * 3 + 1] = tempColor.g;
          colors[i * 3 + 2] = tempColor.b;
        }
      }
      geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }

    parts.push(geom);
  }

  const merged =
    parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (parts.length > 1) {
    for (const p of parts) p.dispose();
  }
  if (!merged) {
    throw new Error(`Failed to merge GLB geometry for ${entry.id}`);
  }

  if (entry.rotationY !== 0) {
    merged.applyMatrix4(new THREE.Matrix4().makeRotationY(entry.rotationY));
  }

  merged.computeBoundingBox();
  const box = merged.boundingBox ?? new THREE.Box3();
  const center = box.getCenter(new THREE.Vector3());
  const tx = entry.centerXZ ? -center.x : 0;
  const tz = entry.centerXZ ? -center.z : 0;
  const ty = -box.min.y;
  merged.translate(tx, ty, tz);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();

  const size = merged.boundingBox
    ? merged.boundingBox.getSize(new THREE.Vector3())
    : new THREE.Vector3(1, 1, 1);

  if (baseMap) {
    baseMap.colorSpace = THREE.SRGBColorSpace;
  }

  const useVertexColors = entry.bakeVertexColors || !baseMap;
  const emissiveMap =
    entry.generateWindowEmissive && baseMap
      ? createWindowEmissiveMap(baseMap)
      : null;

  const isVehicle = entry.category === 'vehicles';
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: baseMap ?? null,
    vertexColors: useVertexColors,
    roughness: isVehicle ? 0.45 : entry.category === 'nature' ? 0.85 : 0.72,
    metalness: isVehicle ? 0.18 : 0.06,
    emissive: emissiveMap ? new THREE.Color(0xffca7a) : new THREE.Color(0x000000),
    emissiveMap: emissiveMap ?? null,
    emissiveIntensity: 0,
  });

  // Dispose unused materials from parsed scene while preserving reused baseMap texture.
  gltf.scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (m) m.dispose();
    }
  });

  return { geometry: merged, material, size };
}

export async function loadCatalogModels(
  entries: readonly ModelEntry[],
): Promise<Map<string, LoadedGlbAsset>> {
  await ensureDecoder();

  const assets = new Map<string, LoadedGlbAsset>();
  const loaded = await Promise.all(
    entries.map(async (entry) => {
      const url = resolveModelUrl(entry.path);
      const gltf = await sharedLoader.loadAsync(url);
      const { geometry, material, size } = extractNormalizedGeometry(gltf, entry);
      const asset: LoadedGlbAsset = {
        entry,
        geometry,
        material,
        size,
        dispose() {
          geometry.dispose();
          if (material.map) material.map.dispose();
          if (material.emissiveMap) material.emissiveMap.dispose();
          material.dispose();
        },
      };
      return [entry.id, asset] as const;
    }),
  );

  for (const [id, asset] of loaded) {
    assets.set(id, asset);
  }
  return assets;
}
