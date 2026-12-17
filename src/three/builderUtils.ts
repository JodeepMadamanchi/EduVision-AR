import * as THREE from 'three';
import type { AssemblyPart } from './types';
import { tagPartMeshes } from './materials';

export class ModelResourceTracker {
  geometries: THREE.BufferGeometry[] = [];
  materials: THREE.Material[] = [];
  textures: THREE.Texture[] = [];

  geo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  mat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  tex<T extends THREE.Texture>(t: T): T {
    this.textures.push(t);
    return t;
  }

  registerPart(
    partId: string,
    group: THREE.Group,
    explodeOffset: [number, number, number],
  ): AssemblyPart {
    const meshes: THREE.Mesh[] = [];
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        meshes.push(obj as THREE.Mesh);
      }
    });
    tagPartMeshes(meshes, partId, (m) => this.mat(m));

    return {
      partId,
      group,
      basePosition: [group.position.x, group.position.y, group.position.z],
      explodeOffset,
      meshes,
    };
  }
}

/**
 * Creates a rounded rectangle THREE.Shape centered at (0, 0).
 */
export function createRoundedRectShape(
  width: number,
  height: number,
  radius: number,
): THREE.Shape {
  const shape = new THREE.Shape();
  const x = -width / 2;
  const y = -height / 2;
  const r = Math.min(radius, width / 2, height / 2);

  shape.moveTo(x + r, y);
  shape.lineTo(x + width - r, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + r);
  shape.lineTo(x + width, y + height - r);
  shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  shape.lineTo(x + r, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

/**
 * Punches circular mounting holes into a 2D shape.
 */
export function addMountingHoles(
  shape: THREE.Shape,
  positions: Array<[number, number]>,
  holeRadius: number,
): void {
  for (const [hx, hy] of positions) {
    const hole = new THREE.Path();
    hole.absarc(hx, hy, holeRadius, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
}

/**
 * Normalizes UVs of an ExtrudeGeometry lying in XY plane to 0..1 across width/height
 * so PCB textures align crisply without stretching.
 */
export function normalizeXYPlanarUVs(
  geometry: THREE.BufferGeometry,
  width: number,
  height: number,
): void {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  if (!pos || !uv) return;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uv.setXY(i, (x + width / 2) / width, (y + height / 2) / height);
  }
  uv.needsUpdate = true;
}
