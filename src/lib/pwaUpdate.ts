import { registerSW } from 'virtual:pwa-register';

let updateServiceWorkerRef: ((reloadPage?: boolean) => Promise<void>) | null = null;
let swRegistrationRef: ServiceWorkerRegistration | undefined;
let initialized = false;
let needRefreshFlag = false;
const listeners = new Set<(needRefresh: boolean) => void>();

export function initPWA(): void {
  if (initialized || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  initialized = true;
  updateServiceWorkerRef = registerSW({
    immediate: true,
    onNeedRefresh() {
      needRefreshFlag = true;
      listeners.forEach((cb) => cb(true));
    },
    onRegisteredSW(_swUrl, registration) {
      swRegistrationRef = registration;
    },
    onRegisterError() {
      // Ignore registration failure in restricted environments
    },
  });
}

export function subscribeNeedRefresh(cb: (needRefresh: boolean) => void): () => void {
  cb(needRefreshFlag);
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export async function triggerPWAAppUpdate(): Promise<void> {
  if (typeof window === 'undefined') return;
  initPWA();

  // 1. Invalidate all cached assets and API snapshots so fresh bundles load immediately
  try {
    if ('caches' in window) {
      const cacheKeys = await window.caches.keys();
      await Promise.all(cacheKeys.map((key) => window.caches.delete(key)));
    }
  } catch {
    // Ignore Cache Storage errors in restricted contexts
  }

  // 2. Check for Service Worker updates and promote any waiting worker
  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map(async (reg) => {
          try {
            await reg.update();
          } catch {
            // Ignore registration update errors
          }
          if (reg.waiting) {
            try {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            } catch {
              // Ignore postMessage errors
            }
          }
        })
      );
      if (swRegistrationRef) {
        await swRegistrationRef.update().catch(() => {});
        if (swRegistrationRef.waiting) {
          try {
            swRegistrationRef.waiting.postMessage({ type: 'SKIP_WAITING' });
          } catch {
            // Ignore postMessage errors
          }
        }
      }
    }
  } catch {
    // Ignore Service Worker lookup errors
  }

  // 3. Call vite-plugin-pwa's updateServiceWorker(true)
  try {
    if (updateServiceWorkerRef) {
      await updateServiceWorkerRef(true);
    }
  } catch {
    // Ignore updateServiceWorker errors
  }

  // 4. Force reload so the browser fetches fresh HTML, JS, CSS, and assets
  window.location.reload();
}
