import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const PRELOAD_RELOAD_KEY = 'projectos_preload_reload_once';

// Recover once if an already-open tab tries to lazy-load an old chunk after a deploy
window.addEventListener('vite:preloadError', () => {
  try {
    if (!sessionStorage.getItem(PRELOAD_RELOAD_KEY)) {
      sessionStorage.setItem(PRELOAD_RELOAD_KEY, '1');
      window.location.reload();
    }
  } catch {
    window.location.reload();
  }
});

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    window.__projectosApplyPwaUpdate = () => {
      void updateSW(true);
    };
    window.dispatchEvent(new CustomEvent('projectos:pwa-update'));
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    window.setInterval(() => {
      void registration.update();
    }, 60 * 60 * 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void registration.update();
      }
    });
  },
});

createRoot(document.getElementById('root')!).render(<App />);
