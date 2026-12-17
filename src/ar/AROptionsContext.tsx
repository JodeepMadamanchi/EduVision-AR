import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  acquireFrontCameraStream,
  acquireRearCameraStream,
  releaseAllFrontCameraStreams,
  releaseFrontCameraStream,
  stopStreamTracks,
} from './cameraStreamPool';

export type CameraBackdropMode = 'off' | 'front' | 'rear';

interface AROptionsContextValue {
  cameraBackdrop: CameraBackdropMode;
  floorReticle: boolean;
  xRay: boolean;
  openPalmReset: boolean;
  dropInAnimation: boolean;
  backdropStream: MediaStream | null;
  backdropLoading: boolean;
  backdropError: string | null;
  hasAnyActive: boolean;
  liveArActive: boolean;
  backdropVideoEl: HTMLVideoElement | null;
  registerBackdropVideo: (el: HTMLVideoElement | null) => void;
  setLiveArActiveState: (active: boolean) => void;
  acquireLiveArBackdrop: (
    requestedMode: 'front' | 'rear',
    allowFrontFallback?: boolean,
  ) => Promise<{
    mode: 'front' | 'rear';
    stream: MediaStream;
    fellBackToFront: boolean;
  }>;
  setCameraBackdrop: (mode: CameraBackdropMode) => void;
  setFloorReticle: (enabled: boolean) => void;
  setXRay: (enabled: boolean) => void;
  setOpenPalmReset: (enabled: boolean) => void;
  setDropInAnimation: (enabled: boolean) => void;
  clearBackdropError: () => void;
  turnAllOff: () => void;
}

const AROptionsContext = createContext<AROptionsContextValue | null>(null);

export function formatLiveArCameraError(
  err: unknown,
  mode: CameraBackdropMode = 'front',
): string {
  const name = err instanceof DOMException ? err.name : '';
  const raw = err instanceof Error ? err.message : '';
  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    /Permission|NotAllowed|denied/i.test(raw)
  ) {
    return 'Camera access blocked — allow camera permission in browser settings';
  }
  if (
    name === 'NotReadableError' ||
    name === 'TrackStartError' ||
    /NotReadable|TrackStart|in use|Could not start/i.test(raw)
  ) {
    return 'Camera is currently in use by another app or tab';
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    /NotFound|DevicesNotFound/i.test(raw)
  ) {
    return 'No camera detected on this device';
  }
  if (mode === 'rear') {
    return 'Rear camera unavailable on this device.';
  }
  return raw || 'Unable to access camera.';
}

function formatCameraError(err: unknown, mode: CameraBackdropMode): string {
  const raw = err instanceof Error ? err.message : '';
  if (/Permission|NotAllowed|denied/i.test(raw)) {
    return 'Camera permission denied.';
  }
  if (mode === 'rear') {
    return 'Rear camera unavailable on this device.';
  }
  if (/NotFound|DevicesNotFound/i.test(raw)) {
    return 'No webcam detected.';
  }
  return raw || 'Unable to access camera.';
}

export function AROptionsProvider({ children }: { children: ReactNode }) {
  const [cameraBackdrop, setCameraBackdropState] =
    useState<CameraBackdropMode>('off');
  const [floorReticle, setFloorReticle] = useState<boolean>(false);
  const [xRay, setXRay] = useState<boolean>(false);
  const [openPalmReset, setOpenPalmReset] = useState<boolean>(false);
  const [dropInAnimation, setDropInAnimation] = useState<boolean>(false);
  const [liveArActive, setLiveArActiveState] = useState<boolean>(false);
  const [backdropVideoEl, setBackdropVideoEl] =
    useState<HTMLVideoElement | null>(null);

  const [backdropStream, setBackdropStream] = useState<MediaStream | null>(null);
  const [backdropLoading, setBackdropLoading] = useState<boolean>(false);
  const [backdropError, setBackdropError] = useState<string | null>(null);

  const rearStreamRef = useRef<MediaStream | null>(null);
  const requestSeqRef = useRef<number>(0);

  const registerBackdropVideo = useCallback((el: HTMLVideoElement | null) => {
    setBackdropVideoEl(el);
  }, []);

  const releaseAllBackdropStreams = useCallback(() => {
    releaseFrontCameraStream('camera-backdrop');
    if (rearStreamRef.current) {
      stopStreamTracks(rearStreamRef.current);
      rearStreamRef.current = null;
    }
    setBackdropStream(null);
  }, []);

  const acquireLiveArBackdrop = useCallback(
    async (
      requestedMode: 'front' | 'rear',
      allowFrontFallback = true,
    ): Promise<{
      mode: 'front' | 'rear';
      stream: MediaStream;
      fellBackToFront: boolean;
    }> => {
      const reqId = ++requestSeqRef.current;
      setBackdropError(null);
      setBackdropLoading(true);
      setBackdropStream(null);

      // Stop any existing camera tracks cleanly before requesting the target mode
      if (rearStreamRef.current) {
        stopStreamTracks(rearStreamRef.current);
        rearStreamRef.current = null;
      }
      if (requestedMode === 'rear') {
        releaseAllFrontCameraStreams();
      }

      if (requestedMode === 'rear') {
        try {
          const stream = await acquireRearCameraStream();
          if (requestSeqRef.current !== reqId) {
            stopStreamTracks(stream);
            throw new DOMException('Camera request cancelled.', 'AbortError');
          }
          rearStreamRef.current = stream;
          setCameraBackdropState('rear');
          setBackdropStream(stream);
          setBackdropLoading(false);
          return { mode: 'rear', stream, fellBackToFront: false };
        } catch (rearErr) {
          if (requestSeqRef.current !== reqId) {
            throw new DOMException('Camera request cancelled.', 'AbortError');
          }
          const name = rearErr instanceof DOMException ? rearErr.name : '';
          const msg = rearErr instanceof Error ? rearErr.message : '';
          const isPermissionOrInUse =
            name === 'NotAllowedError' ||
            name === 'PermissionDeniedError' ||
            name === 'NotReadableError' ||
            name === 'TrackStartError' ||
            /Permission|NotAllowed|denied|NotReadable|in use/i.test(msg);

          if (!allowFrontFallback || isPermissionOrInUse) {
            setBackdropLoading(false);
            throw rearErr;
          }

          // Fallback to front camera cleanly
          try {
            const frontStream = await acquireFrontCameraStream('camera-backdrop');
            if (requestSeqRef.current !== reqId) {
              releaseFrontCameraStream('camera-backdrop');
              throw new DOMException('Camera request cancelled.', 'AbortError');
            }
            setCameraBackdropState('front');
            setBackdropStream(frontStream);
            setBackdropLoading(false);
            return { mode: 'front', stream: frontStream, fellBackToFront: true };
          } catch (frontErr) {
            releaseFrontCameraStream('camera-backdrop');
            setBackdropLoading(false);
            throw frontErr;
          }
        }
      }

      try {
        const frontStream = await acquireFrontCameraStream('camera-backdrop');
        if (requestSeqRef.current !== reqId) {
          releaseFrontCameraStream('camera-backdrop');
          throw new DOMException('Camera request cancelled.', 'AbortError');
        }
        setCameraBackdropState('front');
        setBackdropStream(frontStream);
        setBackdropLoading(false);
        return { mode: 'front', stream: frontStream, fellBackToFront: false };
      } catch (err) {
        releaseFrontCameraStream('camera-backdrop');
        setBackdropLoading(false);
        throw err;
      }
    },
    [],
  );

  const setCameraBackdrop = useCallback(
    (nextMode: CameraBackdropMode) => {
      const reqId = ++requestSeqRef.current;
      setBackdropError(null);

      if (nextMode === 'off') {
        setBackdropLoading(false);
        setCameraBackdropState('off');
        releaseAllBackdropStreams();
        return;
      }

      // Clean up the opposite mode immediately before acquiring the requested one
      if (nextMode === 'front') {
        if (rearStreamRef.current) {
          stopStreamTracks(rearStreamRef.current);
          rearStreamRef.current = null;
        }
      } else {
        releaseFrontCameraStream('camera-backdrop');
        if (rearStreamRef.current) {
          stopStreamTracks(rearStreamRef.current);
          rearStreamRef.current = null;
        }
      }

      setBackdropStream(null);
      setBackdropLoading(true);
      setCameraBackdropState(nextMode);

      const acquire = async () => {
        try {
          const stream =
            nextMode === 'front'
              ? await acquireFrontCameraStream('camera-backdrop')
              : await acquireRearCameraStream();

          if (requestSeqRef.current !== reqId) {
            if (nextMode === 'front') {
              releaseFrontCameraStream('camera-backdrop');
            } else {
              stopStreamTracks(stream);
            }
            return;
          }

          if (nextMode === 'rear') {
            rearStreamRef.current = stream;
          }
          setBackdropStream(stream);
          setBackdropLoading(false);
        } catch (err) {
          if (requestSeqRef.current !== reqId) return;
          if (nextMode === 'front') {
            releaseFrontCameraStream('camera-backdrop');
          }
          setBackdropStream(null);
          setBackdropLoading(false);
          setCameraBackdropState('off');
          setBackdropError(formatCameraError(err, nextMode));
        }
      };

      void acquire();
    },
    [releaseAllBackdropStreams],
  );

  const clearBackdropError = useCallback(() => {
    setBackdropError(null);
  }, []);

  const turnAllOff = useCallback(() => {
    requestSeqRef.current += 1;
    setBackdropLoading(false);
    setBackdropError(null);
    setLiveArActiveState(false);
    setCameraBackdropState('off');
    setFloorReticle(false);
    setXRay(false);
    setOpenPalmReset(false);
    setDropInAnimation(false);
    releaseAllBackdropStreams();
  }, [releaseAllBackdropStreams]);

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
      releaseAllBackdropStreams();
    };
  }, [releaseAllBackdropStreams]);

  const hasAnyActive =
    cameraBackdrop !== 'off' ||
    floorReticle ||
    xRay ||
    openPalmReset ||
    dropInAnimation;

  return (
    <AROptionsContext.Provider
      value={{
        cameraBackdrop,
        floorReticle,
        xRay,
        openPalmReset,
        dropInAnimation,
        backdropStream,
        backdropLoading,
        backdropError,
        hasAnyActive,
        liveArActive,
        backdropVideoEl,
        registerBackdropVideo,
        setLiveArActiveState,
        acquireLiveArBackdrop,
        setCameraBackdrop,
        setFloorReticle,
        setXRay,
        setOpenPalmReset,
        setDropInAnimation,
        clearBackdropError,
        turnAllOff,
      }}
    >
      {children}
    </AROptionsContext.Provider>
  );
}

export function useAROptions(): AROptionsContextValue {
  const ctx = useContext(AROptionsContext);
  if (!ctx) {
    throw new Error('useAROptions must be used inside AROptionsProvider');
  }
  return ctx;
}
