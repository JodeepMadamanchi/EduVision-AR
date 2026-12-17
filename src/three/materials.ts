import * as THREE from 'three';

/**
 * Shared studio PBR material presets.
 * Roughness varies >= 0.25 between matte PCBs (0.68), satin IC epoxy (0.44),
 * brushed metals (0.28), and polished gold pins (0.14).
 */
export function createGoldPinMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: 0xe6b84c,
    metalness: 0.96,
    roughness: 0.14,
    clearcoat: 0.25,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.35,
  });
}

export function createSteelShieldMaterial(
  map?: THREE.Texture,
  bumpMap?: THREE.Texture,
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: map ? 0xffffff : 0x9aa3b0,
    map: map ?? null,
    bumpMap: bumpMap ?? null,
    bumpScale: 0.008,
    metalness: 0.9,
    roughness: 0.28,
    anisotropy: 0.7,
    envMapIntensity: 1.05,
  });
}

export function createBrushedDarkMetalMaterial(
  map?: THREE.Texture,
  bumpMap?: THREE.Texture,
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: map ? 0xffffff : 0x3b424d,
    map: map ?? null,
    bumpMap: bumpMap ?? null,
    bumpScale: 0.01,
    metalness: 0.88,
    roughness: 0.3,
    anisotropy: 0.75,
    envMapIntensity: 1.15,
  });
}

export function createEpoxyIcMaterial(map?: THREE.Texture): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: map ? 0xffffff : 0x1a1d22,
    map: map ?? null,
    metalness: 0.08,
    roughness: 0.44,
    envMapIntensity: 0.9,
  });
}

export function createMattePlasticMaterial(colorHex: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    metalness: 0.04,
    roughness: 0.62,
  });
}

export function createPcbMaterial(
  map: THREE.Texture,
  roughness = 0.66,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map,
    metalness: 0.12,
    roughness,
    envMapIntensity: 0.85,
  });
}

/**
 * Registers a mesh into a clickable part group and ensures its material
 * can be highlighted independently on selection without mutating unrelated parts.
 */
export function tagPartMeshes(
  meshes: THREE.Mesh[],
  partId: string,
  trackMaterial: (mat: THREE.Material) => void,
): void {
  const clonedMaterials = new Map<THREE.Material, THREE.Material>();

  for (const mesh of meshes) {
    mesh.userData.partId = partId;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((mat) => {
        let copy = clonedMaterials.get(mat);
        if (!copy) {
          copy = mat.clone();
          clonedMaterials.set(mat, copy);
          trackMaterial(copy);
        }
        return copy;
      });
    } else if (mesh.material) {
      let copy = clonedMaterials.get(mesh.material);
      if (!copy) {
        copy = mesh.material.clone();
        clonedMaterials.set(mesh.material, copy);
        trackMaterial(copy);
      }
      mesh.material = copy;
    }
  }
}

const HIGHLIGHT_EMISSIVE = new THREE.Color(0x38bdf8);
const ZERO_EMISSIVE = new THREE.Color(0x000000);

/**
 * Applies or clears a subtle sky-blue emissive glow across all meshes belonging to a part.
 */
export function setPartHighlight(meshes: THREE.Mesh[], highlighted: boolean): void {
  for (const mesh of meshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat && 'emissive' in mat) {
        const stdMat = mat as THREE.MeshStandardMaterial;
        stdMat.emissive.copy(highlighted ? HIGHLIGHT_EMISSIVE : ZERO_EMISSIVE);
        stdMat.emissiveIntensity = highlighted ? 0.22 : 0;
      }
    }
  }
}
