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
  releaseFrontCameraStream,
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
  setCameraBackdrop: (mode: CameraBackdropMode) => void;
  setFloorReticle: (enabled: boolean) => void;
  setXRay: (enabled: boolean) => void;
  setOpenPalmReset: (enabled: boolean) => void;
  setDropInAnimation: (enabled: boolean) => void;
  clearBackdropError: () => void;
  turnAllOff: () => void;
}

const AROptionsContext = createContext<AROptionsContextValue | null>(null);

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

  const [backdropStream, setBackdropStream] = useState<MediaStream | null>(null);
  const [backdropLoading, setBackdropLoading] = useState<boolean>(false);
  const [backdropError, setBackdropError] = useState<string | null>(null);

  const rearStreamRef = useRef<MediaStream | null>(null);
  const requestSeqRef = useRef<number>(0);

  const releaseAllBackdropStreams = useCallback(() => {
    releaseFrontCameraStream('camera-backdrop');
    if (rearStreamRef.current) {
      for (const track of rearStreamRef.current.getTracks()) {
        track.stop();
      }
      rearStreamRef.current = null;
    }
    setBackdropStream(null);
  }, []);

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
          for (const track of rearStreamRef.current.getTracks()) {
            track.stop();
          }
          rearStreamRef.current = null;
        }
      } else {
        releaseFrontCameraStream('camera-backdrop');
        if (rearStreamRef.current) {
          for (const track of rearStreamRef.current.getTracks()) {
            track.stop();
          }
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
              for (const t of stream.getTracks()) t.stop();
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
