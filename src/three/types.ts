import * as THREE from 'three';
import type { HardwareModelId } from '../hardware/catalog';
import type { TraversalState } from '../hardware/graphTraversal';

export interface AssemblyPart {
  partId: string;
  group: THREE.Group;
  basePosition: [number, number, number];
  explodeOffset: [number, number, number];
  meshes: THREE.Mesh[];
}

export interface BuiltHardwareModel {
  id: HardwareModelId;
  root: THREE.Group;
  parts: AssemblyPart[];
  onProgressUpdate?: (progress: number) => void;
  updateTraversal?: (state: TraversalState) => void;
  onAnimateFrame?: (
    dt: number,
    elapsed: number,
    explodeProgress: number,
    playing: boolean,
  ) => string | undefined;
  disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
    textures: THREE.Texture[];
  };
}

export interface TextureFactory {
  maxAnisotropy: number;
  registerTexture: <T extends THREE.Texture>(tex: T) => T;
}
