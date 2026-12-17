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
import { useAROptions } from '../ar/AROptionsContext';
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
} from './handGestureMath';

export type HandControlStatus = 'off' | 'loading' | 'active' | 'error';

type GestureListener = (delta: HandGestureDelta) => void;
type ResetListener = () => void;

const OPEN_PALM_HOLD_MS = 1000;
const OPEN_PALM_COOLDOWN_MS = 1500;

interface HandControlContextValue {
  status: HandControlStatus;
  errorMessage: string | null;
  gestureMode: HandGestureMode;
  toggle: () => void;
  turnOff: () => void;
  registerGestureListener: (listener: GestureListener) => () => void;
  registerResetListener: (listener: ResetListener) => () => void;
}

const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
const HAND_MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task';

const HandControlContext = createContext<HandControlContextValue | null>(null);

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

    // Base skeleton connector lines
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

    // Highlight thumb (4) -> index (8) pinch segment when engaged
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

    // Minimal landmark dots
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

export function HandControlProvider({ children }: { children: ReactNode }) {
  const { openPalmReset } = useAROptions();
  const [status, setStatus] = useState<HandControlStatus>('off');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [gestureMode, setGestureMode] = useState<HandGestureMode>('READY');
  const [holdingOpenPalm, setHoldingOpenPalm] = useState<boolean>(false);

  const openPalmResetRef = useRef(openPalmReset);
  openPalmResetRef.current = openPalmReset;

  const holdingOpenPalmRef = useRef(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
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

  const cleanupTracking = useCallback(() => {
    const s = sessionRef.current;
    s.active = false;
    if (s.rafId) {
      cancelAnimationFrame(s.rafId);
      s.rafId = 0;
    }
    if (s.landmarker) {
      try {
        s.landmarker.close();
      } catch {
        // ignore double-close
      }
      s.landmarker = null;
    }
    releaseFrontCameraStream('hand-control');
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    const canvas = previewCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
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
  }, []);

  const turnOff = useCallback(() => {
    cleanupTracking();
    setErrorMessage(null);
    setStatus('off');
  }, [cleanupTracking]);

  const startTracking = useCallback(async () => {
    cleanupTracking();
    const s = sessionRef.current;
    s.active = true;
    setErrorMessage(null);
    setStatus('loading');

    try {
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
        cleanupTracking();
        return;
      }

      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      if (!s.active) {
        cleanupTracking();
        return;
      }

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

      if (!s.active) {
        landmarker.close();
        cleanupTracking();
        return;
      }

      s.landmarker = landmarker;
      s.lastVideoTime = -1;
      s.gestureState = createGestureProcessorState();
      setStatus('active');

      const tick = () => {
        if (!s.active || !s.landmarker || !videoRef.current) return;
        const vid = videoRef.current;

        if (vid.readyState >= 2 && vid.currentTime !== s.lastVideoTime) {
          s.lastVideoTime = vid.currentTime;
          const nowMs = performance.now();
          const result = s.landmarker.detectForVideo(vid, nowMs);
          const { snapshots, uiMode, delta } = processHandGestures(
            result.landmarks ?? [],
            s.gestureState,
          );

          if (uiMode !== s.uiMode) {
            s.uiMode = uiMode;
            setGestureMode(uiMode);
          }

          if (previewCanvasRef.current) {
            drawSkeletonPreview(previewCanvasRef.current, snapshots);
          }

          if (delta) {
            for (const listener of listenersRef.current) {
              listener(delta);
            }
          }

          // Optional Open Palm Reset (1.0s hold + 1.5s cooldown; reuses existing HandLandmarker)
          const canCheckPalm =
            openPalmResetRef.current &&
            uiMode === 'READY' &&
            nowMs >= s.palmCooldownUntilMs &&
            snapshots.some(
              (hand) => !hand.pinched && isOpenPalm(hand.mirroredLandmarks),
            );

          if (canCheckPalm) {
            if (s.palmHoldStartMs === null) {
              s.palmHoldStartMs = nowMs;
            }
            const progress = Math.min(
              1,
              (nowMs - s.palmHoldStartMs) / OPEN_PALM_HOLD_MS,
            );
            if (!holdingOpenPalmRef.current) {
              holdingOpenPalmRef.current = true;
              setHoldingOpenPalm(true);
            }
            if (palmBarFillRef.current) {
              palmBarFillRef.current.style.transform = `scaleX(${progress.toFixed(3)})`;
            }

            if (progress >= 1) {
              for (const resetListener of resetListenersRef.current) {
                resetListener();
              }
              s.palmCooldownUntilMs = nowMs + OPEN_PALM_COOLDOWN_MS;
              cancelPalmHold();
            }
          } else if (s.palmHoldStartMs !== null || holdingOpenPalmRef.current) {
            cancelPalmHold();
          }
        }

        s.rafId = requestAnimationFrame(tick);
      };

      s.rafId = requestAnimationFrame(tick);
    } catch (err) {
      cleanupTracking();
      const raw = err instanceof Error ? err.message : 'Unable to start Hand Control.';
      const friendly = /Permission|NotAllowed|denied/i.test(raw)
        ? 'Camera permission denied.'
        : /NotFound|DevicesNotFound/i.test(raw)
          ? 'No webcam detected.'
          : raw;
      setErrorMessage(friendly);
      setStatus('error');
    }
  }, [cancelPalmHold, cleanupTracking]);

  const toggle = useCallback(() => {
    if (status === 'loading' || status === 'active') {
      turnOff();
    } else {
      void startTracking();
    }
  }, [startTracking, status, turnOff]);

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
      cleanupTracking();
    };
  }, [cleanupTracking]);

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
      }}
    >
      {children}

      {/* Single hidden webcam element kept mounted at app-shell level */}
      <video
        ref={videoRef}
        playsInline
        muted
        width={640}
        height={480}
        className="pointer-events-none fixed -left-[9999px] top-0 h-px w-px opacity-0"
        aria-hidden="true"
      />

      {/* Minimal 160x120 mirrored hand skeleton overlay (only when Hand Control is active) */}
      {status === 'active' && (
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

