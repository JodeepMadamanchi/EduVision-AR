export type FrontCameraConsumer = 'hand-control' | 'camera-backdrop';

const frontConsumers = new Set<FrontCameraConsumer>();
let frontStream: MediaStream | null = null;
let frontAcquirePromise: Promise<MediaStream> | null = null;

function isStreamLive(stream: MediaStream | null): stream is MediaStream {
  if (!stream) return false;
  return stream.getVideoTracks().some((t) => t.readyState === 'live');
}

export function stopStreamTracks(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

export async function acquireFrontCameraStream(
  consumer: FrontCameraConsumer,
): Promise<MediaStream> {
  frontConsumers.add(consumer);

  if (isStreamLive(frontStream)) {
    return frontStream;
  }

  if (frontAcquirePromise) {
    const stream = await frontAcquirePromise;
    if (!frontConsumers.has(consumer)) {
      if (frontConsumers.size === 0 && frontStream === stream) {
        stopStreamTracks(frontStream);
        frontStream = null;
      }
      throw new DOMException('Camera request cancelled.', 'AbortError');
    }
    return stream;
  }

  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    frontConsumers.delete(consumer);
    throw new Error('Camera access is unavailable in this browser.');
  }

  frontAcquirePromise = navigator.mediaDevices.getUserMedia({
    video: {
      width: { ideal: 640 },
      height: { ideal: 480 },
      facingMode: 'user',
    },
    audio: false,
  });

  try {
    const stream = await frontAcquirePromise;
    if (!frontConsumers.has(consumer)) {
      if (frontConsumers.size === 0) {
        stopStreamTracks(stream);
      } else {
        frontStream = stream;
      }
      throw new DOMException('Camera request cancelled.', 'AbortError');
    }
    frontStream = stream;
    return stream;
  } catch (err) {
    frontConsumers.delete(consumer);
    throw err;
  } finally {
    frontAcquirePromise = null;
  }
}

export function releaseFrontCameraStream(consumer: FrontCameraConsumer): void {
  frontConsumers.delete(consumer);
  if (frontConsumers.size === 0 && frontStream) {
    stopStreamTracks(frontStream);
    frontStream = null;
  }
}

export function releaseAllFrontCameraStreams(): void {
  frontConsumers.clear();
  if (frontStream) {
    stopStreamTracks(frontStream);
    frontStream = null;
  }
}

export function hasFrontCameraConsumer(consumer: FrontCameraConsumer): boolean {
  return frontConsumers.has(consumer);
}

export async function acquireRearCameraStream(): Promise<MediaStream> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    throw new Error('Camera access is unavailable in this browser.');
  }

  // Avoid conflicting with an already-open front camera on single-camera laptops
  if (frontConsumers.size > 0 && navigator.mediaDevices.enumerateDevices) {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');
      if (videoInputs.length <= 1) {
        throw new Error('Rear camera unavailable on this device.');
      }
    } catch (err) {
      if (err instanceof Error && /Rear camera unavailable/i.test(err.message)) {
        throw err;
      }
    }
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      width: { ideal: 640 },
      height: { ideal: 480 },
      facingMode: { ideal: 'environment' },
    },
    audio: false,
  });

  const videoTrack = stream.getVideoTracks()[0];
  const facing = videoTrack?.getSettings?.()?.facingMode;
  if (facing === 'user') {
    stopStreamTracks(stream);
    throw new Error('Rear camera unavailable on this device.');
  }

  return stream;
}
