export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __eduvisionDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

let capturedPrompt: BeforeInstallPromptEvent | null = null;

export function setCapturedInstallPrompt(
  event: BeforeInstallPromptEvent | null,
): void {
  capturedPrompt = event;
  if (typeof window !== 'undefined') {
    window.__eduvisionDeferredInstallPrompt = event;
  }
}

export function getCapturedInstallPrompt(): BeforeInstallPromptEvent | null {
  if (capturedPrompt) return capturedPrompt;
  if (typeof window !== 'undefined' && window.__eduvisionDeferredInstallPrompt) {
    return window.__eduvisionDeferredInstallPrompt;
  }
  return null;
}

export function clearCapturedInstallPrompt(): void {
  capturedPrompt = null;
  if (typeof window !== 'undefined') {
    window.__eduvisionDeferredInstallPrompt = null;
  }
}
