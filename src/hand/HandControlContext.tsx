import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import {
  formatLiveArCameraError,
  useAROptions,
  type CameraBackdropMode,
} from '../ar/AROptionsContext';
import {
  acquireFrontCameraStream,
  releaseFrontCameraStream,
} from '../ar/cameraStreamPool';
import {
  createGestureProcessorState,
  isOpenPalm,
  processHandGestures,
  type HandGestureDelta,
  type HandGestureMode,
  type HandTrackingSnapshot,
  type LandmarkPoint,
} from './handGestureMath';

export type HandControlStatus = 'off' | 'loading' | 'active' | 'error';

type GestureListener = (delta: HandGestureDelta) => void;
type ResetListener = () => void;

const OPEN_PALM_HOLD_MS = 1000;
const OPEN_PALM_COOLDOWN_MS = 1500;

interface LiveArSnapshot {
  prevCameraBackdrop: CameraBackdropMode;
  prevHandControl: boolean;
  prevFloorReticle: boolean;
}

interface HandControlContextValue {
  status: HandControlStatus;
  errorMessage: string | null;
  gestureMode: HandGestureMode;
  toggle: () => void;
  turnOff: () => void;
  registerGestureListener: (listener: GestureListener) => () => void;
  registerResetListener: (listener: ResetListener) => () => void;
  liveArActive: boolean;
  liveArLoading: boolean;
  liveArError: string | null;
  liveArFacing: 'front' | 'rear';
  toggleLiveAr: () => void;
  exitLiveAr: () => void;
  flipLiveArCamera: () => void;
  clearLiveArError: () => void;
  triggerReset: () => void;
}

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
const HAND_MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task';

const HandControlContext = createContext<HandControlContextValue | null>(null);

// Singleton HandLandmarker so WASM and model weights are loaded at most once
let sharedLandmarker: HandLandmarker | null = null;
let sharedLandmarkerPromise: Promise<HandLandmarker> | null = null;

async function getOrCreateHandLandmarker(): Promise<HandLandmarker> {
  if (sharedLandmarker) return sharedLandmarker;
  if (sharedLandmarkerPromise) return sharedLandmarkerPromise;

  sharedLandmarkerPromise = (async () => {
    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
    let landmarker: HandLandmarker;
    try {
      landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_MODEL_ASSET_URL,
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
      });
    } catch {
      landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: HAND_MODEL_ASSET_URL,
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
      });
    }
    sharedLandmarker = landmarker;
    return landmarker;
  })();

  try {
    return await sharedLandmarkerPromise;
  } catch (err) {
    sharedLandmarkerPromise = null;
    throw err;
  }
}

function isMobileOrTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (/Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent)) {
    return true;
  }
  return (
    navigator.maxTouchPoints > 1 &&
    typeof window !== 'undefined' &&
    window.matchMedia?.('(pointer: coarse)').matches === true
  );
}

function drawSkeletonPreview(
  canvas: HTMLCanvasElement,
  snapshots: HandTrackingSnapshot[],
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (snapshots.length === 0) return;

  const connections = HandLandmarker.HAND_CONNECTIONS;

  for (const hand of snapshots) {
    const pts = hand.mirroredLandmarks;
    if (pts.length < 21) continue;

    ctx.lineWidth = 1.4;
    ctx.strokeStyle = hand.pinched
      ? 'rgba(56, 189, 248, 0.72)'
      : 'rgba(148, 163, 184, 0.55)';
    ctx.beginPath();
    for (const conn of connections) {
      const a = pts[conn.start];
      const b = pts[conn.end];
      if (!a || !b) continue;
      ctx.moveTo(a.x * w, a.y * h);
      ctx.lineTo(b.x * w, b.y * h);
    }
    ctx.stroke();

    if (hand.pinched) {
      const t = pts[4];
      const idx = pts[8];
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(t.x * w, t.y * h);
      ctx.lineTo(idx.x * w, idx.y * h);
      ctx.stroke();
    }

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const isPinchTip = i === 4 || i === 8;
      ctx.beginPath();
      ctx.arc(
        p.x * w,
        p.y * h,
        isPinchTip && hand.pinched ? 3.2 : isPinchTip ? 2.6 : 1.9,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle =
        isPinchTip && hand.pinched
          ? '#facc15'
          : hand.pinched
            ? '#38bdf8'
            : '#e2e8f0';
      ctx.fill();
    }
  }
}

function drawFullScreenHandOverlay(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  snapshots: HandTrackingSnapshot[],
  uiMode: HandGestureMode,
  palmProgress: number,
): void {
  const viewW = window.innerWidth;
  const viewH = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.max(1, Math.round(viewW * dpr));
  const targetH = Math.max(1, Math.round(viewH * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewW, viewH);

  if (snapshots.length === 0) return;

  // Match CSS object-cover alignment so landmarks overlay the exact finger pixels
  const vW = video.videoWidth || 640;
  const vH = video.videoHeight || 480;
  const videoAspect = vW / Math.max(1, vH);
  const viewAspect = viewW / Math.max(1, viewH);

  let drawW = viewW;
  let drawH = viewH;
  let offsetX = 0;
  let offsetY = 0;
  if (viewAspect > videoAspect) {
    drawW = viewW;
    drawH = viewW / videoAspect;
    offsetY = (viewH - drawH) * 0.5;
  } else {
    drawH = viewH;
    drawW = viewH * videoAspect;
    offsetX = (viewW - drawW) * 0.5;
  }

  const mapPt = (pt: LandmarkPoint) => ({
    x: offsetX + pt.x * drawW,
    y: offsetY + pt.y * drawH,
  });

  const connections = HandLandmarker.HAND_CONNECTIONS;
  const pinchCenters: Array<{ x: number; y: number }> = [];

  for (const hand of snapshots) {
    const pts = hand.mirroredLandmarks;
    if (pts.length < 21) continue;

    // 1. Thin low-opacity hand landmark lines
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.beginPath();
    for (const conn of connections) {
      const a = mapPt(pts[conn.start]);
      const b = mapPt(pts[conn.end]);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    // 2. Subtle landmark dots
    for (let i = 0; i < pts.length; i++) {
      const p = mapPt(pts[i]);
      const isPinchTip = i === 4 || i === 8;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isPinchTip ? 3.2 : 2.1, 0, Math.PI * 2);
      ctx.fillStyle = isPinchTip
        ? hand.pinched
          ? 'rgba(250, 204, 21, 0.92)'
          : 'rgba(125, 211, 252, 0.65)'
        : 'rgba(226, 232, 240, 0.45)';
      ctx.fill();
    }

    // 3. Thumb-to-index pinch indicator directly over fingertips
    const thumbPt = mapPt(pts[4]);
    const indexPt = mapPt(pts[8]);
    const centerPt = mapPt(hand.pinchCenter);

    if (hand.pinched) {
      pinchCenters.push(centerPt);

      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
      ctx.beginPath();
      ctx.moveTo(thumbPt.x, thumbPt.y);
      ctx.lineTo(indexPt.x, indexPt.y);
      ctx.stroke();

      // Pinch grab ring around midpoint
      ctx.beginPath();
      ctx.arc(centerPt.x, centerPt.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.16)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#facc15';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(centerPt.x, centerPt.y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#facc15';
      ctx.fill();
    } else {
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.42)';
      ctx.beginPath();
      ctx.arc(thumbPt.x, thumbPt.y, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(indexPt.x, indexPt.y, 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 4. Optional Open Palm Reset circular progress ring around palm center
    if (palmProgress > 0 && !hand.pinched && isOpenPalm(pts)) {
      const palm = mapPt(pts[9]);
      ctx.beginPath();
      ctx.arc(palm.x, palm.y, 26, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(
        palm.x,
        palm.y,
        26,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * palmProgress,
      );
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  // 5. Dual-hand ZOOM tether between both pinch points
  if (uiMode === 'ZOOM' && pinchCenters.length === 2) {
    const [a, b] = pinchCenters;
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();

    const midX = (a.x + b.x) * 0.5;
    const midY = (a.y + b.y) * 0.5;
    ctx.beginPath();
    ctx.arc(midX, midY, 16, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
    ctx.fill();
    ctx.lineWidth = 1.75;
    ctx.strokeStyle = '#38bdf8';
    ctx.stroke();
  }
}

export function HandControlProvider({ children }: { children: ReactNode }) {
  const {
    cameraBackdrop,
    floorReticle,
    openPalmReset,
    liveArActive,
    backdropVideoEl,
    setLiveArActiveState,
    acquireLiveArBackdrop,
    setCameraBackdrop,
    setFloorReticle,
  } = useAROptions();

  const [status, setStatus] = useState<HandControlStatus>('off');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [gestureMode, setGestureMode] = useState<HandGestureMode>('READY');
  const [holdingOpenPalm, setHoldingOpenPalm] = useState<boolean>(false);

  const [liveArLoading, setLiveArLoading] = useState<boolean>(false);
  const [liveArError, setLiveArError] = useState<string | null>(null);
  const [liveArFacing, setLiveArFacing] = useState<'front' | 'rear'>('front');

  const openPalmResetRef = useRef(openPalmReset);
  openPalmResetRef.current = openPalmReset;

  const liveArActiveRef = useRef(liveArActive);
  liveArActiveRef.current = liveArActive;

  const liveArLoadingRef = useRef(liveArLoading);
  liveArLoadingRef.current = liveArLoading;

  const liveArFacingRef = useRef(liveArFacing);
  liveArFacingRef.current = liveArFacing;

  const backdropVideoElRef = useRef(backdropVideoEl);
  backdropVideoElRef.current = backdropVideoEl;

  const holdingOpenPalmRef = useRef(false);
  const liveArSnapshotRef = useRef<LiveArSnapshot | null>(null);
  const liveArSeqRef = useRef(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullOverlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const palmBarFillRef = useRef<HTMLDivElement | null>(null);
  const listenersRef = useRef<Set<GestureListener>>(new Set());
  const resetListenersRef = useRef<Set<ResetListener>>(new Set());

  const sessionRef = useRef<{
    active: boolean;
    rafId: number;
    landmarker: HandLandmarker | null;
    lastVideoTime: number;
    gestureState: ReturnType<typeof createGestureProcessorState>;
    uiMode: HandGestureMode;
    palmHoldStartMs: number | null;
    palmCooldownUntilMs: number;
  }>({
    active: false,
    rafId: 0,
    landmarker: null,
    lastVideoTime: -1,
    gestureState: createGestureProcessorState(),
    uiMode: 'READY',
    palmHoldStartMs: null,
    palmCooldownUntilMs: 0,
  });

  const cancelPalmHold = useCallback(() => {
    sessionRef.current.palmHoldStartMs = null;
    if (palmBarFillRef.current) {
      palmBarFillRef.current.style.transform = 'scaleX(0)';
    }
    if (holdingOpenPalmRef.current) {
      holdingOpenPalmRef.current = false;
      setHoldingOpenPalm(false);
    }
  }, []);

  useEffect(() => {
    if (!openPalmReset) {
      cancelPalmHold();
    }
  }, [cancelPalmHold, openPalmReset]);

  const clearOverlayCanvases = useCallback(() => {
    const preview = previewCanvasRef.current;
    if (preview) {
      const ctx = preview.getContext('2d');
      ctx?.clearRect(0, 0, preview.width, preview.height);
    }
    const full = fullOverlayCanvasRef.current;
    if (full) {
      const ctx = full.getContext('2d');
      ctx?.clearRect(0, 0, full.width, full.height);
    }
  }, []);

  const stopTrackingLoop = useCallback(
    (releaseFrontConsumer = true) => {
      const s = sessionRef.current;
      s.active = false;
      if (s.rafId) {
        cancelAnimationFrame(s.rafId);
        s.rafId = 0;
      }
      if (releaseFrontConsumer) {
        releaseFrontCameraStream('hand-control');
      }
      const video = videoRef.current;
      if (video) {
        video.pause();
        video.srcObject = null;
      }
      clearOverlayCanvases();
      s.lastVideoTime = -1;
      s.gestureState = createGestureProcessorState();
      s.uiMode = 'READY';
      s.palmHoldStartMs = null;
      s.palmCooldownUntilMs = 0;
      if (palmBarFillRef.current) {
        palmBarFillRef.current.style.transform = 'scaleX(0)';
      }
      holdingOpenPalmRef.current = false;
      setHoldingOpenPalm(false);
      setGestureMode('READY');
    },
    [clearOverlayCanvases],
  );

  const startDetectionLoop = useCallback(
    (landmarker: HandLandmarker) => {
      const s = sessionRef.current;
      if (s.rafId) {
        cancelAnimationFrame(s.rafId);
        s.rafId = 0;
      }
      s.active = true;
      s.landmarker = landmarker;
      s.lastVideoTime = -1;
      s.gestureState = createGestureProcessorState();
      setStatus('active');

      const tick = () => {
        if (!s.active || !s.landmarker) return;

        // During Live AR, read directly from the single visible z-0 backdrop <video>
        const vid = liveArActiveRef.current
          ? backdropVideoElRef.current
          : videoRef.current;

        if (
          vid &&
          vid.readyState >= 2 &&
          vid.videoWidth > 0 &&
          vid.currentTime !== s.lastVideoTime
        ) {
          s.lastVideoTime = vid.currentTime;
          const nowMs = performance.now();
          const mirrorX = liveArActiveRef.current
            ? liveArFacingRef.current === 'front'
            : true;

          const result = s.landmarker.detectForVideo(vid, nowMs);
          const { snapshots, uiMode, delta } = processHandGestures(
            result.landmarks ?? [],
            s.gestureState,
            mirrorX,
          );

          if (uiMode !== s.uiMode) {
            s.uiMode = uiMode;
            setGestureMode(uiMode);
          }

          if (delta) {
            for (const listener of listenersRef.current) {
              listener(delta);
            }
          }

          const canCheckPalm =
            openPalmResetRef.current &&
            uiMode === 'READY' &&
            nowMs >= s.palmCooldownUntilMs &&
            snapshots.some(
              (hand) => !hand.pinched && isOpenPalm(hand.mirroredLandmarks),
            );

          let palmProgress = 0;
          if (canCheckPalm) {
            if (s.palmHoldStartMs === null) {
              s.palmHoldStartMs = nowMs;
            }
            palmProgress = Math.min(
              1,
              (nowMs - s.palmHoldStartMs) / OPEN_PALM_HOLD_MS,
            );
            if (!holdingOpenPalmRef.current) {
              holdingOpenPalmRef.current = true;
              setHoldingOpenPalm(true);
            }
            if (palmBarFillRef.current) {
              palmBarFillRef.current.style.transform = `scaleX(${palmProgress.toFixed(3)})`;
            }

            if (palmProgress >= 1) {
              for (const resetListener of resetListenersRef.current) {
                resetListener();
              }
              s.palmCooldownUntilMs = nowMs + OPEN_PALM_COOLDOWN_MS;
              cancelPalmHold();
              palmProgress = 0;
            }
          } else if (s.palmHoldStartMs !== null || holdingOpenPalmRef.current) {
            cancelPalmHold();
          }

          if (liveArActiveRef.current) {
            if (fullOverlayCanvasRef.current) {
              drawFullScreenHandOverlay(
                fullOverlayCanvasRef.current,
                vid,
                snapshots,
                uiMode,
                palmProgress,
              );
            }
          } else if (previewCanvasRef.current) {
            drawSkeletonPreview(previewCanvasRef.current, snapshots);
          }
        }

        s.rafId = requestAnimationFrame(tick);
      };

      s.rafId = requestAnimationFrame(tick);
    },
    [cancelPalmHold],
  );

  const turnOff = useCallback(() => {
    stopTrackingLoop(true);
    setErrorMessage(null);
    setStatus('off');
  }, [stopTrackingLoop]);

  const startTracking = useCallback(async () => {
    stopTrackingLoop(!liveArActiveRef.current);
    const s = sessionRef.current;
    s.active = true;
    setErrorMessage(null);
    setStatus('loading');

    try {
      if (!liveArActiveRef.current) {
        const stream = await acquireFrontCameraStream('hand-control');

        if (!s.active) {
          releaseFrontCameraStream('hand-control');
          return;
        }

        const video = videoRef.current;
        if (!video) {
          throw new Error('Video element failed to mount.');
        }
        video.srcObject = stream;
        await video.play();

        if (!s.active) {
          stopTrackingLoop(true);
          return;
        }
      }

      const landmarker = await getOrCreateHandLandmarker();

      if (!s.active) {
        stopTrackingLoop(!liveArActiveRef.current);
        return;
      }

      startDetectionLoop(landmarker);
    } catch (err) {
      stopTrackingLoop(!liveArActiveRef.current);
      const raw = err instanceof Error ? err.message : 'Unable to start Hand Control.';
      const friendly = /Permission|NotAllowed|denied/i.test(raw)
        ? 'Camera permission denied.'
        : /NotFound|DevicesNotFound/i.test(raw)
          ? 'No webcam detected.'
          : raw;
      setErrorMessage(friendly);
      setStatus('error');
    }
  }, [startDetectionLoop, stopTrackingLoop]);

  const toggle = useCallback(() => {
    if (status === 'loading' || status === 'active') {
      turnOff();
    } else {
      void startTracking();
    }
  }, [startTracking, status, turnOff]);

  const triggerReset = useCallback(() => {
    for (const resetListener of resetListenersRef.current) {
      resetListener();
    }
  }, []);

  const exitLiveAr = useCallback(() => {
    liveArSeqRef.current += 1;
    const snap = liveArSnapshotRef.current;
    liveArSnapshotRef.current = null;

    liveArActiveRef.current = false;
    liveArLoadingRef.current = false;
    setLiveArActiveState(false);
    setLiveArLoading(false);
    setLiveArError(null);

    stopTrackingLoop(true);

    const prevBackdrop = snap?.prevCameraBackdrop ?? 'off';
    const prevHand = snap?.prevHandControl ?? false;
    const prevReticle = snap?.prevFloorReticle ?? false;

    setFloorReticle(prevReticle);
    setCameraBackdrop(prevBackdrop);

    if (prevHand) {
      void startTracking();
    } else {
      setErrorMessage(null);
      setStatus('off');
    }
  }, [
    setCameraBackdrop,
    setFloorReticle,
    setLiveArActiveState,
    startTracking,
    stopTrackingLoop,
  ]);

  const startLiveAr = useCallback(async () => {
    const seq = ++liveArSeqRef.current;
    const preferRear = isMobileOrTouchDevice();

    liveArSnapshotRef.current = {
      prevCameraBackdrop: cameraBackdrop,
      prevHandControl: status === 'active' || status === 'loading',
      prevFloorReticle: floorReticle,
    };

    setLiveArError(null);
    setErrorMessage(null);
    setLiveArLoading(true);
    liveArLoadingRef.current = true;

    // Pause standalone hidden video & release front consumer before requesting rear if needed
    stopTrackingLoop(preferRear);

    try {
      const requestedMode: 'front' | 'rear' = preferRear ? 'rear' : 'front';
      const [{ mode }, landmarker] = await Promise.all([
        acquireLiveArBackdrop(requestedMode, true),
        getOrCreateHandLandmarker(),
      ]);

      if (liveArSeqRef.current !== seq) {
        return;
      }

      // Standalone hidden video must stay unused during Live AR
      const hiddenVideo = videoRef.current;
      if (hiddenVideo) {
        hiddenVideo.pause();
        hiddenVideo.srcObject = null;
      }
      releaseFrontCameraStream('hand-control');

      setFloorReticle(true);
      liveArFacingRef.current = mode;
      setLiveArFacing(mode);
      liveArActiveRef.current = true;
      setLiveArActiveState(true);
      liveArLoadingRef.current = false;
      setLiveArLoading(false);

      startDetectionLoop(landmarker);
    } catch (err) {
      if (liveArSeqRef.current !== seq) {
        return;
      }
      const message = formatLiveArCameraError(
        err,
        preferRear ? 'rear' : 'front',
      );
      const snap = liveArSnapshotRef.current;
      liveArSnapshotRef.current = null;

      liveArActiveRef.current = false;
      liveArLoadingRef.current = false;
      setLiveArActiveState(false);
      setLiveArLoading(false);
      stopTrackingLoop(true);

      setFloorReticle(snap?.prevFloorReticle ?? false);
      setCameraBackdrop(snap?.prevCameraBackdrop ?? 'off');
      if (snap?.prevHandControl) {
        void startTracking();
      } else {
        setStatus('off');
      }

      setLiveArError(message);
    }
  }, [
    acquireLiveArBackdrop,
    cameraBackdrop,
    floorReticle,
    setCameraBackdrop,
    setFloorReticle,
    setLiveArActiveState,
    startDetectionLoop,
    startTracking,
    status,
    stopTrackingLoop,
  ]);

  const toggleLiveAr = useCallback(() => {
    if (liveArActiveRef.current || liveArLoadingRef.current) {
      exitLiveAr();
    } else {
      void startLiveAr();
    }
  }, [exitLiveAr, startLiveAr]);

  const flipLiveArCamera = useCallback(() => {
    if (!liveArActiveRef.current || liveArLoadingRef.current) return;
    const seq = ++liveArSeqRef.current;
    const currentFacing = liveArFacingRef.current;
    const targetMode: 'front' | 'rear' =
      currentFacing === 'front' ? 'rear' : 'front';

    setLiveArError(null);
    setLiveArLoading(true);
    liveArLoadingRef.current = true;
    clearOverlayCanvases();

    // Release any front consumer so old tracks stop cleanly before switching
    releaseFrontCameraStream('hand-control');

    const runFlip = async () => {
      try {
        const result = await acquireLiveArBackdrop(targetMode, false);
        if (liveArSeqRef.current !== seq) return;
        liveArFacingRef.current = result.mode;
        setLiveArFacing(result.mode);
        sessionRef.current.lastVideoTime = -1;
        sessionRef.current.gestureState = createGestureProcessorState();
        liveArLoadingRef.current = false;
        setLiveArLoading(false);
      } catch (err) {
        if (liveArSeqRef.current !== seq) return;
        const name = err instanceof DOMException ? err.name : '';
        const msg = err instanceof Error ? err.message : '';
        const isPermissionOrInUse =
          name === 'NotAllowedError' ||
          name === 'PermissionDeniedError' ||
          name === 'NotReadableError' ||
          name === 'TrackStartError' ||
          /Permission|NotAllowed|denied|NotReadable|in use/i.test(msg);

        if (targetMode === 'rear' && !isPermissionOrInUse) {
          // Single-camera laptop or rear unavailable: cleanly restore front camera
          try {
            const recovered = await acquireLiveArBackdrop('front', false);
            if (liveArSeqRef.current !== seq) return;
            liveArFacingRef.current = recovered.mode;
            setLiveArFacing(recovered.mode);
            sessionRef.current.lastVideoTime = -1;
            sessionRef.current.gestureState = createGestureProcessorState();
            liveArLoadingRef.current = false;
            setLiveArLoading(false);
            setLiveArError('Rear camera unavailable on this device');
            return;
          } catch (recoverErr) {
            exitLiveAr();
            setLiveArError(formatLiveArCameraError(recoverErr, 'front'));
            return;
          }
        }

        exitLiveAr();
        setLiveArError(formatLiveArCameraError(err, targetMode));
      }
    };

    void runFlip();
  }, [acquireLiveArBackdrop, clearOverlayCanvases, exitLiveAr]);

  const clearLiveArError = useCallback(() => {
    setLiveArError(null);
  }, []);

  // If user clicks "Turn All Off" in AR Options while Live AR is active, exit cleanly
  useEffect(() => {
    if (
      liveArActive &&
      !liveArLoading &&
      cameraBackdrop === 'off'
    ) {
      liveArSeqRef.current += 1;
      liveArSnapshotRef.current = null;
      liveArActiveRef.current = false;
      setLiveArActiveState(false);
      stopTrackingLoop(true);
      setStatus('off');
    }
  }, [
    cameraBackdrop,
    liveArActive,
    liveArLoading,
    setLiveArActiveState,
    stopTrackingLoop,
  ]);

  const registerGestureListener = useCallback((listener: GestureListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const registerResetListener = useCallback((listener: ResetListener) => {
    resetListenersRef.current.add(listener);
    return () => {
      resetListenersRef.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    return () => {
      liveArSeqRef.current += 1;
      stopTrackingLoop(true);
    };
  }, [stopTrackingLoop]);

  return (
    <HandControlContext.Provider
      value={{
        status,
        errorMessage,
        gestureMode,
        toggle,
        turnOff,
        registerGestureListener,
        registerResetListener,
        liveArActive,
        liveArLoading,
        liveArError,
        liveArFacing,
        toggleLiveAr,
        exitLiveAr,
        flipLiveArCamera,
        clearLiveArError,
        triggerReset,
      }}
    >
      {children}

      {/* Single hidden webcam element used only when standalone Hand Control is active without Live AR */}
      <video
        ref={videoRef}
        playsInline
        muted
        width={640}
        height={480}
        className="pointer-events-none fixed -left-[9999px] top-0 h-px w-px opacity-0"
        aria-hidden="true"
      />

      {/* Full-screen z-20 transparent hand pinch overlay while Live AR is active */}
      {liveArActive && status === 'active' && (
        <canvas
          ref={fullOverlayCanvasRef}
          aria-hidden="true"
          data-testid="live-ar-hand-overlay"
          className="pointer-events-none fixed inset-0 z-20 h-full w-full"
        />
      )}

      {/* Minimal 160x120 mirrored hand skeleton card (hidden while Live AR is active) */}
      {status === 'active' && !liveArActive && (
        <div
          aria-label="Hand control skeleton preview"
          style={{
            bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
            right: 'calc(1rem + env(safe-area-inset-right, 0px))',
          }}
          className="pointer-events-none fixed z-20 h-[120px] w-[160px] overflow-hidden rounded-xl border border-white/15 bg-[#0b111c]/80 shadow-xl"
        >
          <canvas
            ref={previewCanvasRef}
            width={160}
            height={120}
            className="block h-full w-full"
          />
          <span
            className={`absolute bottom-1.5 left-2 font-mono text-[10px] font-semibold tracking-wider uppercase ${
              holdingOpenPalm
                ? 'text-sky-300'
                : gestureMode === 'ROTATE'
                  ? 'text-sky-300'
                  : gestureMode === 'ZOOM'
                    ? 'text-amber-300'
                    : 'text-slate-400'
            }`}
          >
            {holdingOpenPalm ? 'HOLD TO RESET' : gestureMode}
          </span>
          {/* Thin progress bar for 1.0s Open Palm Reset hold */}
          <div
            className={`absolute inset-x-0 bottom-0 h-[3px] bg-white/10 transition-opacity duration-100 ${
              holdingOpenPalm ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <div
              ref={palmBarFillRef}
              style={{ transform: 'scaleX(0)' }}
              className="h-full w-full origin-left bg-sky-400"
            />
          </div>
        </div>
      )}
    </HandControlContext.Provider>
  );
}

export function useHandControl(): HandControlContextValue {
  const ctx = useContext(HandControlContext);
  if (!ctx) {
    throw new Error('useHandControl must be used inside HandControlProvider');
  }
  return ctx;
}

export function useHandGestureListener(listener: GestureListener): void {
  const { registerGestureListener } = useHandControl();
  const listenerRef = useRef(listener);
  listenerRef.current = listener;

  useEffect(() => {
    return registerGestureListener((delta) => {
      listenerRef.current(delta);
    });
  }, [registerGestureListener]);
}

export function useHandResetListener(listener: ResetListener): void {
  const { registerResetListener } = useHandControl();
  const listenerRef = useRef(listener);
  listenerRef.current = listener;

  useEffect(() => {
    return registerResetListener(() => {
      listenerRef.current();
    });
  }, [registerResetListener]);
}
