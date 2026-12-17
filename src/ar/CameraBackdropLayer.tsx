import { useEffect, useRef } from 'react';
import { useAROptions } from './AROptionsContext';

export function CameraBackdropLayer() {
  const { cameraBackdrop, backdropStream } = useAROptions();
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const visible = cameraBackdrop !== 'off' && backdropStream !== null;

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
    <div
      aria-hidden="true"
      data-testid="camera-backdrop-layer"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#070b11]"
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        style={{
          transform: cameraBackdrop === 'front' ? 'scaleX(-1)' : 'scaleX(1)',
        }}
        className="h-full w-full object-cover"
      />
      <div
        className="absolute inset-0"
        style={{ backgroundColor: 'rgba(7, 11, 17, 0.22)' }}
      />
    </div>
  );
}
