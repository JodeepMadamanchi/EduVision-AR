import { useCallback, useEffect, useRef } from 'react';
import { useAROptions } from './AROptionsContext';

export function CameraBackdropLayer() {
  const { cameraBackdrop, backdropStream, registerBackdropVideo } = useAROptions();
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const visible = cameraBackdrop !== 'off' && backdropStream !== null;

  const setVideoRef = useCallback(
    (el: HTMLVideoElement | null) => {
      videoRef.current = el;
      registerBackdropVideo(el);
    },
    [registerBackdropVideo],
  );

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (!visible || !backdropStream) {
      video.pause();
      video.srcObject = null;
      return;
    }

    video.srcObject = backdropStream;
    void video.play().catch(() => {
      // Autoplay handled by muted + playsInline attributes
    });

    return () => {
      video.pause();
      video.srcObject = null;
    };
  }, [backdropStream, visible]);

  if (!visible) return null;

  return (
    <>
      <video
        ref={setVideoRef}
        autoPlay
        playsInline
        muted
        aria-hidden="true"
        data-testid="camera-backdrop-layer"
        style={{
          transform: cameraBackdrop === 'front' ? 'scaleX(-1)' : 'scaleX(1)',
        }}
        className="pointer-events-none fixed inset-0 z-0 h-full w-full object-cover"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1]"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.14)' }}
      />
    </>
  );
}
