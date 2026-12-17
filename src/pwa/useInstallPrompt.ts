import { useCallback, useEffect, useState } from 'react';
import {
  clearCapturedInstallPrompt,
  getCapturedInstallPrompt,
  setCapturedInstallPrompt,
  type BeforeInstallPromptEvent,
} from './installPromptStore';

function checkStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

function checkIsIOS(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isAppleHandheld = /iphone|ipad|ipod/.test(ua);
  const isIPadOS =
    window.navigator.platform === 'MacIntel' &&
    window.navigator.maxTouchPoints > 1;
  return isAppleHandheld || isIPadOS;
}

function checkIsAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  return /android/i.test(window.navigator.userAgent);
}

function getManualInstallHint(): string {
  if (checkIsIOS()) {
    return 'Tap Share → Add to Home Screen';
  }
  if (checkIsAndroid()) {
    return 'Tap ⋮ menu → Install app (not inside an in-app browser)';
  }
  return 'Click the Install icon in the address bar or menu → Install';
}

function probeImageDimensions(
  src: string,
  expectedSize: number,
): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (
        img.naturalWidth === expectedSize &&
        img.naturalHeight === expectedSize
      ) {
        resolve({ ok: true });
      } else {
        resolve({
          ok: false,
          error: `Icon ${expectedSize} size ${img.naturalWidth}x${img.naturalHeight}`,
        });
      }
    };
    img.onerror = () => {
      resolve({ ok: false, error: `Icon ${expectedSize} failed to load` });
    };
    img.src = src;
  });
}

async function runInstallSelfCheck(): Promise<string> {
  const manifestHref =
    document.querySelector('link[rel="manifest"]')?.getAttribute('href') ||
    '/manifest.webmanifest';

  let manifestStatus = 'Manifest OK';
  try {
    const res = await fetch(manifestHref, { cache: 'no-store' });
    if (!res.ok) {
      return `Manifest HTTP ${res.status}`;
    }
    const text = await res.text();
    if (/^\s*<(?:!doctype|html)\b/i.test(text)) {
      return 'Manifest returned HTML instead of JSON';
    }
    const parsed = JSON.parse(text) as { icons?: unknown };
    if (!parsed || !Array.isArray(parsed.icons) || parsed.icons.length === 0) {
      return 'Manifest missing icons array';
    }
  } catch {
    return 'Manifest invalid JSON or unreachable';
  }

  const [icon192, icon512] = await Promise.all([
    probeImageDimensions('/icons/icon-192.png', 192),
    probeImageDimensions('/icons/icon-512.png', 512),
  ]);

  if (!icon192.ok) {
    return `${manifestStatus} · ${icon192.error}`;
  }
  if (!icon512.ok) {
    return `${manifestStatus} · ${icon512.error}`;
  }

  return `${manifestStatus} · Icons 192/512 OK`;
}

export function useInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(() => getCapturedInstallPrompt());
  const [isInstalled, setIsInstalled] = useState<boolean>(() => checkStandalone());
  const [isIOS] = useState<boolean>(() => checkIsIOS());
  const [showInstallHint, setShowInstallHint] = useState<boolean>(false);
  const [installHintText] = useState<string>(() => getManualInstallHint());
  const [diagnosticText, setDiagnosticText] = useState<string | null>(null);

  useEffect(() => {
    const syncStandalone = () => {
      const standalone = checkStandalone();
      setIsInstalled(standalone);
      if (standalone) {
        setShowInstallHint(false);
      }
    };

    syncStandalone();

    const mql = window.matchMedia?.('(display-mode: standalone)');
    mql?.addEventListener?.('change', syncStandalone);

    const handlePromptReady = () => {
      const promptEvent = getCapturedInstallPrompt();
      if (promptEvent) {
        setDeferredPrompt(promptEvent);
        setShowInstallHint(false);
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const bipEvent = e as BeforeInstallPromptEvent;
      setCapturedInstallPrompt(bipEvent);
      setDeferredPrompt(bipEvent);
      setShowInstallHint(false);
    };

    const handleInstalled = () => {
      clearCapturedInstallPrompt();
      setDeferredPrompt(null);
      setIsInstalled(true);
      setShowInstallHint(false);
    };

    window.addEventListener('pwa-prompt-ready', handlePromptReady);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('pwa-installed', handleInstalled);
    window.addEventListener('appinstalled', handleInstalled);

    return () => {
      mql?.removeEventListener?.('change', syncStandalone);
      window.removeEventListener('pwa-prompt-ready', handlePromptReady);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('pwa-installed', handleInstalled);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  useEffect(() => {
    if (!showInstallHint) return;
    let cancelled = false;
    setDiagnosticText('Checking manifest & icons...');
    void runInstallSelfCheck().then((result) => {
      if (!cancelled) {
        setDiagnosticText(result);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [showInstallHint]);

  const install = useCallback(async () => {
    if (isInstalled) return false;

    const activePrompt = deferredPrompt ?? getCapturedInstallPrompt();
    if (activePrompt) {
      setShowInstallHint(false);
      try {
        await activePrompt.prompt();
        const { outcome } = await activePrompt.userChoice;
        if (outcome === 'accepted') {
          setIsInstalled(true);
          return true;
        }
        return false;
      } finally {
        clearCapturedInstallPrompt();
        setDeferredPrompt(null);
      }
    }

    setShowInstallHint((prev) => !prev);
    return false;
  }, [deferredPrompt, isInstalled]);

  const dismissInstallHint = useCallback(() => {
    setShowInstallHint(false);
  }, []);

  const canInstall = !isInstalled;

  return {
    canInstall,
    isInstalled,
    isIOS,
    showInstallHint,
    installHintText,
    diagnosticText,
    install,
    dismissInstallHint,
  };
}
