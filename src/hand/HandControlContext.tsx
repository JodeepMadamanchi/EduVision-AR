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
  createGestureProcessorState,
  processHandGestures,
  type HandGestureDelta,
  type HandGestureMode,
  type HandTrackingSnapshot,
} from './handGestureMath';

export type HandControlStatus = 'off' | 'loading' | 'active' | 'error';

type GestureListener = (delta: HandGestureDelta) => void;

interface HandControlContextValue {
  status: HandControlStatus;
  errorMessage: string | null;
  gestureMode: HandGestureMode;
  toggle: () => void;
  turnOff: () => void;
  registerGestureListener: (listener: GestureListener) => () => void;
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
  const [status, setStatus] = useState<HandControlStatus>('off');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [gestureMode, setGestureMode] = useState<HandGestureMode>('READY');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const listenersRef = useRef<Set<GestureListener>>(new Set());

  const sessionRef = useRef<{
    active: boolean;
    rafId: number;
    stream: MediaStream | null;
    landmarker: HandLandmarker | null;
    lastVideoTime: number;
    gestureState: ReturnType<typeof createGestureProcessorState>;
    uiMode: HandGestureMode;
  }>({
    active: false,
    rafId: 0,
    stream: null,
    landmarker: null,
    lastVideoTime: -1,
    gestureState: createGestureProcessorState(),
    uiMode: 'READY',
  });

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
    if (s.stream) {
      for (const track of s.stream.getTracks()) {
        track.stop();
      }
      s.stream = null;
    }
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
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        throw new Error('Camera access is unavailable in this browser.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });

      if (!s.active) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      s.stream = stream;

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
          const result = s.landmarker.detectForVideo(vid, performance.now());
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
  }, [cleanupTracking]);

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
              gestureMode === 'ROTATE'
                ? 'text-sky-300'
                : gestureMode === 'ZOOM'
                  ? 'text-amber-300'
                  : 'text-slate-400'
            }`}
          >
            {gestureMode}
          </span>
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
