import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AROptionsProvider } from './ar/AROptionsContext.tsx';
import { HandControlProvider } from './hand/HandControlContext.tsx';
import {
  setCapturedInstallPrompt,
  type BeforeInstallPromptEvent,
} from './pwa/installPromptStore.ts';
import './index.css';

// Capture beforeinstallprompt synchronously before React mounts
window.addEventListener('beforeinstallprompt', (e: Event) => {
  e.preventDefault();
  setCapturedInstallPrompt(e as BeforeInstallPromptEvent);
});

createRoot(document.getElementById('root')!).render(
  <AROptionsProvider>
    <HandControlProvider>
      <App />
    </HandControlProvider>
  </AROptionsProvider>,
);
