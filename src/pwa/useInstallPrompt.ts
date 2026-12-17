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

export function useInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(() => getCapturedInstallPrompt());
  const [isInstalled, setIsInstalled] = useState<boolean>(() => checkStandalone());
  const [isIOS] = useState<boolean>(() => checkIsIOS());
  const [showIOSHint, setShowIOSHint] = useState<boolean>(false);

  useEffect(() => {
    const syncStandalone = () => {
      const standalone = checkStandalone();
      setIsInstalled(standalone);
      if (standalone) {
        setShowIOSHint(false);
      }
    };

    syncStandalone();

    const mql = window.matchMedia?.('(display-mode: standalone)');
    mql?.addEventListener?.('change', syncStandalone);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const bipEvent = e as BeforeInstallPromptEvent;
      setCapturedInstallPrompt(bipEvent);
      setDeferredPrompt(bipEvent);
    };

    const handleAppInstalled = () => {
      clearCapturedInstallPrompt();
      setDeferredPrompt(null);
      setIsInstalled(true);
      setShowIOSHint(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      mql?.removeEventListener?.('change', syncStandalone);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (isInstalled) return false;

    const activePrompt = deferredPrompt ?? getCapturedInstallPrompt();
    if (activePrompt) {
      clearCapturedInstallPrompt();
      setDeferredPrompt(null);
      await activePrompt.prompt();
      const { outcome } = await activePrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        return true;
      }
      return false;
    }

    if (isIOS) {
      setShowIOSHint((prev) => !prev);
    }
    return false;
  }, [deferredPrompt, isIOS, isInstalled]);

  const dismissIOSHint = useCallback(() => {
    setShowIOSHint(false);
  }, []);

  const canInstall = !isInstalled && (deferredPrompt !== null || isIOS);

  return {
    canInstall,
    isInstalled,
    isIOS,
    showIOSHint,
    install,
    dismissIOSHint,
  };
}
