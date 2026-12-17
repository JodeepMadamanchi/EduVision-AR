import type * as THREE from 'three';
import type { FloorReticleHandle } from './floorReticle';

export interface DropInAnimator {
  trigger: (modelRoot: THREE.Object3D, reticle?: FloorReticleHandle | null) => void;
  resetImmediate: (modelRoot: THREE.Object3D, reticle?: FloorReticleHandle | null) => void;
  step: (
    now: number,
    modelRoot: THREE.Object3D,
    reticle?: FloorReticleHandle | null,
  ) => boolean;
  readonly isAnimating: boolean;
}

const DROP_IN_DURATION_MS = 400;
const INITIAL_SCALE = 0.88;

export function createDropInAnimator(): DropInAnimator {
  let active = false;
  let startTime = 0;

  return {
    trigger: (modelRoot, reticle) => {
      active = true;
      startTime = performance.now();
      modelRoot.scale.setScalar(INITIAL_SCALE);
      reticle?.setOpacityScale(0);
    },
    resetImmediate: (modelRoot, reticle) => {
      active = false;
      modelRoot.scale.setScalar(1.0);
      reticle?.setOpacityScale(1.0);
    },
    step: (now, modelRoot, reticle) => {
      if (!active) return false;
      const t = Math.min(1, (now - startTime) / DROP_IN_DURATION_MS);
      const easeOut = 1 - Math.pow(1 - t, 3);
      const scale = INITIAL_SCALE + (1.0 - INITIAL_SCALE) * easeOut;
      modelRoot.scale.setScalar(scale);
      reticle?.setOpacityScale(easeOut);
      if (t >= 1) {
        modelRoot.scale.setScalar(1.0);
        reticle?.setOpacityScale(1.0);
        active = false;
        return false;
      }
      return true;
    },
    get isAnimating() {
      return active;
    },
  };
}
