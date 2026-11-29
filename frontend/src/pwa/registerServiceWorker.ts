/**
 * CLIMORA — Service Worker Registration & Lifecycle Management
 * Handles progressive registration, update detection, and explicit user-driven reloads.
 */

export interface ServiceWorkerConfig {
  onUpdate?: (applyUpdate: () => void) => void;
  onSuccess?: (registration: ServiceWorkerRegistration) => void;
  onError?: (error: Error) => void;
  forceEnable?: boolean;
}

let controllerChangeAttached = false;
let refreshing = false;
let updateAccepted = false;

function ensureControllerChangeListener(): void {
  if (controllerChangeAttached) return;
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  controllerChangeAttached = true;
  // Guard against infinite reload loops on controller change
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
}
let updateCallback: (() => void) | null = null;
const listeners = new Set<(applyUpdate: () => void) => void>();

/**
 * Subscribes to service worker update availability.
 */
export function onServiceWorkerUpdate(callback: (applyUpdate: () => void) => void): () => void {
  listeners.add(callback);
  if (updateCallback) {
    callback(updateCallback);
  }
  return () => {
    listeners.delete(callback);
  };
}

function notifyUpdateAvailable(registration: ServiceWorkerRegistration): void {
  const applyUpdate = () => {
    if (updateAccepted) return;
    updateAccepted = true;

    if (registration.waiting) {
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
  };

  updateCallback = applyUpdate;
  listeners.forEach((listener) => {
    try {
      listener(applyUpdate);
    } catch (err) {
      console.warn('Error in SW update listener:', err);
    }
  });
}

/**
 * Registers the CLIMORA service worker.
 * By default, only registers in production builds to avoid interfering with Vite HMR.
 */
export async function registerServiceWorker(
  config: ServiceWorkerConfig = {}
): Promise<ServiceWorkerRegistration | null> {
  const isProd = import.meta.env.PROD;
  const isUrlEnabled =
    typeof window !== 'undefined' &&
    typeof window.location !== 'undefined' &&
    Boolean(window.location.search && (window.location.search.includes('sw=1') || window.location.search.includes('pwa=1')));
  const isEnabled = config.forceEnable || isProd || isUrlEnabled;

  if (!isEnabled) {
    return null;
  }

  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  try {
    ensureControllerChangeListener();

    const registration = await navigator.serviceWorker.register('/sw.js', {
      scope: '/'
    });

    // Check if an updated worker is already waiting
    if (registration.waiting) {
      notifyUpdateAvailable(registration);
    }

    // Listen for new workers being installed
    registration.addEventListener('updatefound', () => {
      const installingWorker = registration.installing;
      if (!installingWorker) return;

      installingWorker.addEventListener('statechange', () => {
        if (installingWorker.state === 'installed') {
          if (navigator.serviceWorker.controller) {
            // New content is available; notify user without forcing reload
            notifyUpdateAvailable(registration);
            config.onUpdate?.(() => {
              installingWorker.postMessage({ type: 'SKIP_WAITING' });
            });
          } else {
            // Content is cached for the first time
            config.onSuccess?.(registration);
          }
        }
      });
    });

    return registration;
  } catch (err: any) {
    console.warn('CLIMORA service worker registration failed:', err);
    config.onError?.(err instanceof Error ? err : new Error(String(err)));
    return null;
  }
}
