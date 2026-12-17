export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __deferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

let capturedPrompt: BeforeInstallPromptEvent | null = null;

export function setCapturedInstallPrompt(
  event: BeforeInstallPromptEvent | null,
): void {
  capturedPrompt = event;
  if (typeof window !== 'undefined') {
    window.__deferredInstallPrompt = event;
  }
}

export function getCapturedInstallPrompt(): BeforeInstallPromptEvent | null {
  if (typeof window !== 'undefined' && window.__deferredInstallPrompt) {
    return window.__deferredInstallPrompt;
  }
  return capturedPrompt;
}

export function clearCapturedInstallPrompt(): void {
  capturedPrompt = null;
  if (typeof window !== 'undefined') {
    window.__deferredInstallPrompt = null;
  }
}
