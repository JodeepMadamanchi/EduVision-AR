import { getModelSpec, type HardwareModelId, type PartMetadata } from './catalog';

export const CLICK_DRAG_THRESHOLD_PX = 5;
export const EXPLODE_SETTLE_EPSILON = 0.001;

/**
 * Exponentially damps a normalized progress value toward `target` (0 = assembled, 1 = exploded)
 * in a frame-rate independent manner, snapping once within epsilon so on-demand rendering settles.
 */
export function stepExplodeProgress(
  current: number,
  target: number,
  deltaSeconds: number,
  lambda = 9,
): number {
  const clampedTarget = Math.min(1, Math.max(0, target));
  const clampedCurrent = Math.min(1, Math.max(0, current));

  if (Math.abs(clampedTarget - clampedCurrent) <= EXPLODE_SETTLE_EPSILON) {
    return clampedTarget;
  }

  const dt = Math.max(0, Math.min(deltaSeconds, 0.1));
  const factor = 1 - Math.exp(-lambda * dt);
  const next = clampedCurrent + (clampedTarget - clampedCurrent) * factor;

  if (Math.abs(clampedTarget - next) <= EXPLODE_SETTLE_EPSILON) {
    return clampedTarget;
  }
  return next;
}

/**
 * Computes a part's interpolated XYZ position between assembled base coordinates
 * and its logical exploded offset.
 */
export function computeExplodedPosition(
  base: readonly [number, number, number],
  offset: readonly [number, number, number],
  progress: number,
): [number, number, number] {
  const t = Math.min(1, Math.max(0, progress));
  return [
    base[0] + offset[0] * t,
    base[1] + offset[1] * t,
    base[2] + offset[2] * t,
  ];
}

/**
 * Distinguishes an intentional click/tap from an OrbitControls drag gesture.
 */
export function isClickGesture(
  downX: number,
  downY: number,
  upX: number,
  upY: number,
  thresholdPx = CLICK_DRAG_THRESHOLD_PX,
): boolean {
  const dx = upX - downX;
  const dy = upY - downY;
  return dx * dx + dy * dy <= thresholdPx * thresholdPx;
}

/**
 * Resolves part metadata for a model & part ID, returning null if invalid.
 */
export function resolvePartMetadata(
  modelId: HardwareModelId,
  partId: string | null,
): PartMetadata | null {
  if (!partId) return null;
  const spec = getModelSpec(modelId);
  return spec.parts[partId] ?? null;
}
