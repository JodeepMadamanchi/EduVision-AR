import * as THREE from 'three';

export interface SavedMaterialProps {
  wireframe: boolean;
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
}

export type XRayMaterialMap = WeakMap<THREE.Material, SavedMaterialProps>;

export function createXRayMaterialMap(): XRayMaterialMap {
  return new WeakMap<THREE.Material, SavedMaterialProps>();
}

export function applyXRayToObject(
  root: THREE.Object3D,
  enabled: boolean,
  savedMap: XRayMaterialMap,
): void {
  root.traverse((obj) => {
    if (
      obj instanceof THREE.Line ||
      obj instanceof THREE.LineSegments ||
      obj instanceof THREE.Points ||
      obj instanceof THREE.Sprite ||
      obj.userData?.isFloorReticle ||
      obj.userData?.skipXRay
    ) {
      return;
    }

    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (enabled) {
        if (!savedMap.has(mat)) {
          savedMap.set(mat, {
            wireframe: Boolean((mat as THREE.MeshStandardMaterial).wireframe),
            transparent: mat.transparent,
            opacity: mat.opacity,
            depthWrite: mat.depthWrite,
          });
        }
        if ('wireframe' in mat) {
          (mat as THREE.MeshStandardMaterial).wireframe = true;
        }
        mat.transparent = true;
        mat.opacity = 0.45;
        mat.needsUpdate = true;
      } else {
        const orig = savedMap.get(mat);
        if (orig) {
          if ('wireframe' in mat) {
            (mat as THREE.MeshStandardMaterial).wireframe = orig.wireframe;
          }
          mat.transparent = orig.transparent;
          mat.opacity = orig.opacity;
          mat.depthWrite = orig.depthWrite;
          mat.needsUpdate = true;
          savedMap.delete(mat);
        }
      }
    }
  });
}
