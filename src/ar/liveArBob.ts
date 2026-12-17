import type * as THREE from 'three';

export const LIVE_AR_BOB_AMPLITUDE = 0.045;
export const LIVE_AR_BOB_SPEED = 0.0022;

export function stepLiveArBob(
  nowMs: number,
  target: THREE.Object3D,
  active: boolean,
  baseY = 0,
): boolean {
  if (!active) {
    if (Math.abs(target.position.y - baseY) > 1e-5) {
      target.position.y = baseY;
    }
    return false;
  }
  target.position.y =
    baseY + Math.sin(nowMs * LIVE_AR_BOB_SPEED) * LIVE_AR_BOB_AMPLITUDE;
  return true;
}
