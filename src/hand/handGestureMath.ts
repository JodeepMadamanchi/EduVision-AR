import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type HandGestureMode = 'READY' | 'ROTATE' | 'ZOOM';

export interface HandGestureDelta {
  mode: 'ROTATE' | 'ZOOM';
  deltaX: number;
  deltaY: number;
  zoomScale: number;
}

export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export interface HandTrackingSnapshot {
  pinched: boolean;
  pinchRatio: number;
  pinchCenter: { x: number; y: number };
  mirroredLandmarks: LandmarkPoint[];
}

export interface GestureProcessorState {
  mode: 'IDLE' | 'ROTATE' | 'ZOOM';
  handPinched: [boolean, boolean];
  prevAnchor: { x: number; y: number } | null;
  prevZoomDist: number | null;
  emaDx: number;
  emaDy: number;
  emaZoomScale: number;
}

const PINCH_ENGAGE_RATIO = 0.35;
const PINCH_RELEASE_RATIO = 0.5;
const EMA_ALPHA_MOVE = 0.38;
const EMA_ALPHA_ZOOM = 0.35;

const _offset = new THREE.Vector3();
const _spherical = new THREE.Spherical();

export function createGestureProcessorState(): GestureProcessorState {
  return {
    mode: 'IDLE',
    handPinched: [false, false],
    prevAnchor: null,
    prevZoomDist: null,
    emaDx: 0,
    emaDy: 0,
    emaZoomScale: 1,
  };
}

export function dist2D(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function evaluateHandLandmark(
  rawLandmarks: LandmarkPoint[],
  wasPinched: boolean,
  mirrorX = true,
): HandTrackingSnapshot {
  const mirroredLandmarks = rawLandmarks.map((pt) => ({
    x: mirrorX ? 1 - pt.x : pt.x,
    y: pt.y,
    z: pt.z,
  }));

  const wrist = mirroredLandmarks[0];
  const thumbTip = mirroredLandmarks[4];
  const indexTip = mirroredLandmarks[8];
  const middleMcp = mirroredLandmarks[9];

  const handSize = Math.max(0.0001, dist2D(wrist, middleMcp));
  const pinchDist = dist2D(thumbTip, indexTip);
  const pinchRatio = pinchDist / handSize;

  let pinched = wasPinched;
  if (wasPinched) {
    if (pinchRatio > PINCH_RELEASE_RATIO) {
      pinched = false;
    }
  } else if (pinchRatio < PINCH_ENGAGE_RATIO) {
    pinched = true;
  }

  return {
    pinched,
    pinchRatio,
    pinchCenter: {
      x: (thumbTip.x + indexTip.x) * 0.5,
      y: (thumbTip.y + indexTip.y) * 0.5,
    },
    mirroredLandmarks,
  };
}

export function processHandGestures(
  rawHands: LandmarkPoint[][],
  state: GestureProcessorState,
  mirrorX = true,
): {
  snapshots: HandTrackingSnapshot[];
  uiMode: HandGestureMode;
  delta: HandGestureDelta | null;
} {
  const count = Math.min(2, rawHands.length);
  const snapshots: HandTrackingSnapshot[] = [];

  for (let i = 0; i < count; i++) {
    const snap = evaluateHandLandmark(rawHands[i], state.handPinched[i], mirrorX);
    state.handPinched[i] = snap.pinched;
    snapshots.push(snap);
  }
  for (let i = count; i < 2; i++) {
    state.handPinched[i] = false;
  }

  // Determine target gesture mode
  let nextMode: 'IDLE' | 'ROTATE' | 'ZOOM' = 'IDLE';
  if (snapshots.length === 2 && snapshots[0].pinched && snapshots[1].pinched) {
    nextMode = 'ZOOM';
  } else if (snapshots.length === 1 && snapshots[0].pinched) {
    nextMode = 'ROTATE';
  } else if (snapshots.length === 2) {
    // Allow 1-hand rotate even if a second open hand rests in view
    const pinchedOnly = snapshots.filter((s) => s.pinched);
    if (pinchedOnly.length === 1) {
      nextMode = 'ROTATE';
    }
  }

  // Reset anchors whenever mode changes so camera never snaps on first frame
  if (nextMode !== state.mode) {
    state.mode = nextMode;
    state.emaDx = 0;
    state.emaDy = 0;
    state.emaZoomScale = 1;

    if (nextMode === 'ROTATE') {
      const activeHand = snapshots.find((s) => s.pinched) ?? snapshots[0];
      state.prevAnchor = { ...activeHand.pinchCenter };
      state.prevZoomDist = null;
    } else if (nextMode === 'ZOOM') {
      state.prevAnchor = null;
      state.prevZoomDist = dist2D(snapshots[0].pinchCenter, snapshots[1].pinchCenter);
    } else {
      state.prevAnchor = null;
      state.prevZoomDist = null;
    }

    return {
      snapshots,
      uiMode: nextMode === 'IDLE' ? 'READY' : nextMode,
      delta: null,
    };
  }

  if (nextMode === 'ROTATE') {
    const activeHand = snapshots.find((s) => s.pinched) ?? snapshots[0];
    const curr = activeHand.pinchCenter;
    if (!state.prevAnchor) {
      state.prevAnchor = { ...curr };
      return { snapshots, uiMode: 'ROTATE', delta: null };
    }

    const rawDx = curr.x - state.prevAnchor.x;
    const rawDy = curr.y - state.prevAnchor.y;
    state.prevAnchor = { ...curr };

    // Clamp outlier spikes
    const clampedDx = THREE.MathUtils.clamp(rawDx, -0.18, 0.18);
    const clampedDy = THREE.MathUtils.clamp(rawDy, -0.18, 0.18);

    state.emaDx = state.emaDx * (1 - EMA_ALPHA_MOVE) + clampedDx * EMA_ALPHA_MOVE;
    state.emaDy = state.emaDy * (1 - EMA_ALPHA_MOVE) + clampedDy * EMA_ALPHA_MOVE;

    if (Math.hypot(state.emaDx, state.emaDy) < 0.0004) {
      return { snapshots, uiMode: 'ROTATE', delta: null };
    }

    return {
      snapshots,
      uiMode: 'ROTATE',
      delta: {
        mode: 'ROTATE',
        deltaX: state.emaDx,
        deltaY: state.emaDy,
        zoomScale: 1,
      },
    };
  }

  if (nextMode === 'ZOOM') {
    const currDist = Math.max(
      0.02,
      dist2D(snapshots[0].pinchCenter, snapshots[1].pinchCenter),
    );
    if (state.prevZoomDist === null) {
      state.prevZoomDist = currDist;
      return { snapshots, uiMode: 'ZOOM', delta: null };
    }

    const rawRatio = THREE.MathUtils.clamp(
      Math.pow(state.prevZoomDist / currDist, 1.25),
      0.86,
      1.16,
    );
    state.prevZoomDist = currDist;
    state.emaZoomScale =
      state.emaZoomScale * (1 - EMA_ALPHA_ZOOM) + rawRatio * EMA_ALPHA_ZOOM;

    if (Math.abs(state.emaZoomScale - 1) < 0.0015) {
      return { snapshots, uiMode: 'ZOOM', delta: null };
    }

    return {
      snapshots,
      uiMode: 'ZOOM',
      delta: {
        mode: 'ZOOM',
        deltaX: 0,
        deltaY: 0,
        zoomScale: state.emaZoomScale,
      },
    };
  }

  return {
    snapshots,
    uiMode: 'READY',
    delta: null,
  };
}

export function applyThreeOrbitGesture(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  delta: HandGestureDelta,
  rotateSensitivity = 3.2,
): void {
  _offset.copy(camera.position).sub(controls.target);
  _spherical.setFromVector3(_offset);

  if (delta.mode === 'ROTATE') {
    _spherical.theta -= delta.deltaX * rotateSensitivity;
    _spherical.phi = THREE.MathUtils.clamp(
      _spherical.phi - delta.deltaY * rotateSensitivity,
      0.15,
      Math.PI - 0.15,
    );
  }

  if (delta.mode === 'ZOOM' && delta.zoomScale !== 1) {
    const minD = Math.max(0.5, controls.minDistance || 1);
    const maxD = Math.min(100, controls.maxDistance || 50);
    _spherical.radius = THREE.MathUtils.clamp(
      _spherical.radius * delta.zoomScale,
      minD,
      maxD,
    );
  }

  _offset.setFromSpherical(_spherical);
  camera.position.copy(controls.target).add(_offset);
  controls.update();
}

const OPEN_PALM_FINGER_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [8, 6],
  [12, 10],
  [16, 14],
  [20, 18],
];

export function isOpenPalm(landmarks: LandmarkPoint[]): boolean {
  if (landmarks.length < 21) return false;
  const wrist = landmarks[0];
  const thumbTip = landmarks[4];
  const indexMcp = landmarks[5];
  const middleMcp = landmarks[9];

  const palmSize = dist2D(wrist, middleMcp);
  if (palmSize < 0.01) return false;

  for (const [tipIdx, pipIdx] of OPEN_PALM_FINGER_PAIRS) {
    const tipDist = dist2D(wrist, landmarks[tipIdx]);
    const pipDist = dist2D(wrist, landmarks[pipIdx]);
    if (!(tipDist > pipDist * 1.15)) {
      return false;
    }
  }

  const thumbDist = dist2D(thumbTip, indexMcp);
  return thumbDist > palmSize * 0.45;
}

