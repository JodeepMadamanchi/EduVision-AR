import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AROptionsProvider } from './ar/AROptionsContext.tsx';
import { HandControlProvider } from './hand/HandControlContext.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <AROptionsProvider>
    <HandControlProvider>
      <App />
    </HandControlProvider>
  </AROptionsProvider>,
);
