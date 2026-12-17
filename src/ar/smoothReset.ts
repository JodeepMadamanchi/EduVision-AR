import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface SmoothResetController {
  start: (
    camera: THREE.Camera,
    controls: OrbitControls,
    defaultPos: THREE.Vector3,
    defaultTarget: THREE.Vector3,
    instant?: boolean,
  ) => void;
  cancel: () => void;
  step: (
    now: number,
    camera: THREE.Camera,
    controls: OrbitControls,
  ) => boolean;
  readonly isAnimating: boolean;
}

const RESET_DURATION_MS = 450;

export function createSmoothResetController(): SmoothResetController {
  let active = false;
  let startTime = 0;
  const fromPos = new THREE.Vector3();
  const fromTarget = new THREE.Vector3();
  const toPos = new THREE.Vector3();
  const toTarget = new THREE.Vector3();

  return {
    start: (camera, controls, defaultPos, defaultTarget, instant = false) => {
      if (instant) {
        active = false;
        camera.position.copy(defaultPos);
        controls.target.copy(defaultTarget);
        controls.update();
        return;
      }
      fromPos.copy(camera.position);
      fromTarget.copy(controls.target);
      toPos.copy(defaultPos);
      toTarget.copy(defaultTarget);
      startTime = performance.now();
      active = true;
    },
    cancel: () => {
      active = false;
    },
    step: (now, camera, controls) => {
      if (!active) return false;
      const t = Math.min(1, (now - startTime) / RESET_DURATION_MS);
      const easeOut = 1 - Math.pow(1 - t, 3);
      camera.position.lerpVectors(fromPos, toPos, easeOut);
      controls.target.lerpVectors(fromTarget, toTarget, easeOut);
      if (t >= 1) {
        camera.position.copy(toPos);
        controls.target.copy(toTarget);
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
