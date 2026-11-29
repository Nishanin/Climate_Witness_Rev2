/**
 * CLIMORA — Progressive Web App Service Worker
 * Native Service Worker & Cache Storage Implementation (Phase 3A)
 *
 * Strict Security & Privacy Rules:
 * - NEVER cache API responses (/api/*)
 * - NEVER cache session endpoints, tokens, cookies, or user credentials
 * - NEVER cache non-GET requests (POST, PUT, PATCH, DELETE)
 * - NEVER cache live rainfall, weather, or hazard assessments
 * - NEVER cache map tiles in Phase 3A
 * - ONLY delete obsolete CLIMORA-owned caches on activation (climora-*)
 * - NEVER delete unrelated browser caches
 */

const CACHE_VERSION = 'v2';
const SHELL_CACHE_NAME = `climora-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE_NAME = `climora-runtime-${CACHE_VERSION}`;

// Precached app shell entry assets
const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png'
];

// Supported client-side navigation routes for SPA offline fallback
const SPA_ROUTES = new Set([
  '/',
  '/citizen',
  '/report',
  '/observations',
  '/map',
  '/alerts',
  '/weather',
  '/rainfall',
  '/about',
  '/limitations'
]);

/**
 * Install Event: Precache the application shell
 * Resilient precaching: individual fetch validation prevents broken or failed responses from entering the cache
 */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE_NAME).then(async (cache) => {
      const promises = PRECACHE_ASSETS.map(async (asset) => {
        try {
          const response = await fetch(asset);
          if (response && response.status === 200) {
            await cache.put(asset, response);
          }
        } catch (err) {
          console.warn(`[SW] Precache asset failed for ${asset}:`, err);
        }
      });
      await Promise.all(promises);
    })
  );
  // Do NOT call self.skipWaiting() here automatically.
  // Wait for explicit user acceptance via postMessage({ type: 'SKIP_WAITING' }).
});

/**
 * Activate Event: Clean up outdated CLIMORA caches and claim clients
 * Strict rule: ONLY delete obsolete CLIMORA caches (climora-*). Never touch unrelated caches.
 */
self.addEventListener('activate', (event) => {
  const allowedCaches = new Set([SHELL_CACHE_NAME, RUNTIME_CACHE_NAME]);
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name.startsWith('climora-') && !allowedCaches.has(name))
          .map((name) => caches.delete(name))
      );
    }).then(() => self.clients.claim())
  );
});

/**
 * Helper: Identify whether request is strictly exempt from caching
 */
function isExemptFromCache(url, request) {
  // 1. Non-GET requests are strictly never cached
  if (request.method !== 'GET') {
    return true;
  }

  // 2. Any API endpoint (including sessions, observations, weather, rainfall, hazards, AI)
  if (url.pathname.startsWith('/api/') || url.pathname.includes('/api/v1/')) {
    return true;
  }

  // 3. WebSockets, browser extensions, non-http/https protocols
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return true;
  }

  // 4. External map tiles (CartoDB, OpenStreetMap, Mapbox, Stadia, etc.) - Excluded in Phase 3A
  if (
    url.hostname.includes('tile.openstreetmap.org') ||
    url.hostname.includes('basemaps.cartocdn.com') ||
    url.hostname.includes('tiles.stadiamaps.com') ||
    url.hostname.includes('mapbox.com') ||
    url.hostname.includes('maptiler.com')
  ) {
    return true;
  }

  // 5. Explicit authorization headers or range requests
  if (request.headers.has('authorization')) {
    return true;
  }

  return false;
}

/**
 * Helper: Validate that a response is successful and safe to cache.
 * Excludes opaque error responses, redirects, 4xx, and 5xx.
 */
function isCacheableStaticResponse(response) {
  if (!response) return false;
  // Strictly require HTTP 200 OK
  if (response.status !== 200) return false;
  // Ensure response is basic (same-origin) or explicit CORS (e.g. Google Fonts)
  // Rejects opaque error/redirect responses
  if (response.type === 'error' || response.type === 'opaque') return false;
  return true;
}

/**
 * Helper: Identify whether URL is a supported SPA navigation route
 */
function isSpaNavigation(url, request) {
  if (request.mode !== 'navigate') {
    return false;
  }
  // Same origin check
  if (url.origin !== self.location.origin) {
    return false;
  }
  // Never intercept API routes as SPA navigation
  if (url.pathname.startsWith('/api/') || url.pathname.includes('/api/v1/')) {
    return false;
  }
  const cleanPath = url.pathname.replace(/\/+$/, '') || '/';
  if (SPA_ROUTES.has(cleanPath)) {
    return true;
  }
  // Also match subpaths of supported routes (e.g. /observations/:id)
  if (cleanPath.startsWith('/observations/')) {
    return true;
  }
  return false;
}

/**
 * Fetch Event: Smart routing & caching
 */
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // 1. Strict Exclusions: Pass directly to network without cache touch
  if (isExemptFromCache(url, request)) {
    return;
  }

  // 2. Navigation Requests: Network-First with cached SPA fallback for declared routes
  if (isSpaNavigation(url, request)) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          // If valid response received, update cached /index.html
          if (networkResponse && networkResponse.status === 200) {
            const responseToCache = networkResponse.clone();
            caches.open(SHELL_CACHE_NAME).then((cache) => {
              cache.put('/index.html', responseToCache);
            });
          }
          return networkResponse;
        })
        .catch(async () => {
          // Offline navigation fallback: serve cached index.html or root
          const shellCache = await caches.open(SHELL_CACHE_NAME);
          const cachedIndex = (await shellCache.match('/index.html')) || (await shellCache.match('/'));
          if (cachedIndex) {
            return cachedIndex;
          }
          return new Response(
            '<!DOCTYPE html><html><head><title>CLIMORA Offline</title><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="font-family:system-ui,-apple-system,sans-serif;background:#0b132b;color:#f8fafc;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;padding:1rem;text-align:center;"><div><h2 style="font-size:1.5rem;margin-bottom:0.5rem;">CLIMORA is Offline</h2><p style="color:#94a3b8;font-size:0.95rem;max-width:380px;">The application shell has not yet been cached on this device. Please reconnect to the internet to load the application.</p></div></body></html>',
            {
              status: 503,
              statusText: 'Service Unavailable',
              headers: { 'Content-Type': 'text/html; charset=utf-8' }
            }
          );
        })
    );
    return;
  }

  // 3. Same-origin Static Assets (JS bundles, CSS, fonts, SVG icons) & Google Fonts
  const isSameOrigin = url.origin === self.location.origin;
  const isGoogleFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';

  if (isSameOrigin || isGoogleFont) {
    const isViteHashedAsset = url.pathname.startsWith('/assets/');
    const isStaticAsset =
      isViteHashedAsset ||
      url.pathname.startsWith('/icons/') ||
      url.pathname === '/manifest.webmanifest' ||
      url.pathname === '/favicon.svg' ||
      /\.(?:js|css|svg|png|jpg|jpeg|webp|ico|woff2?|ttf|eot)$/i.test(url.pathname) ||
      isGoogleFont;

    if (isStaticAsset) {
      if (isViteHashedAsset) {
        // Cache-First strategy for immutable Vite-hashed assets (/assets/*)
        event.respondWith(
          caches.open(RUNTIME_CACHE_NAME).then(async (cache) => {
            const cachedResponse = await cache.match(request);
            if (cachedResponse) {
              return cachedResponse;
            }
            const networkResponse = await fetch(request);
            if (isCacheableStaticResponse(networkResponse)) {
              cache.put(request, networkResponse.clone());
            }
            return networkResponse;
          })
        );
        return;
      }

      // Stale-While-Revalidate strategy for other static assets (icons, manifest, fonts)
      event.respondWith(
        caches.match(request).then((cachedResponse) => {
          const fetchPromise = fetch(request)
            .then((networkResponse) => {
              if (isCacheableStaticResponse(networkResponse)) {
                const responseToCache = networkResponse.clone();
                caches.open(RUNTIME_CACHE_NAME).then((cache) => {
                  cache.put(request, responseToCache);
                });
              }
              return networkResponse;
            })
            .catch(() => null);

          return cachedResponse || fetchPromise.then((res) => res || new Response('', { status: 404 }));
        })
      );
      return;
    }
  }

  // Default: Network fetch without interception
});

/**
 * Message Event: Listen for SKIP_WAITING from update notification UI
 */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

/**
 * Validates notification navigation targets to prevent open redirects / external URLs.
 */
function resolveNotificationTargetUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return '/alerts';
  }
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return SPA_ROUTES.has(trimmed) ? trimmed : '/alerts';
  }
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin === self.location.origin && SPA_ROUTES.has(parsed.pathname)) {
      return parsed.pathname + parsed.search;
    }
  } catch {
    // Fall back to /alerts
  }
  return '/alerts';
}

/**
 * Push Event: Display verified environmental/hazard advisories via Notification API
 */
self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      try {
        payload = { body: event.data.text() };
      } catch {
        payload = {};
      }
    }
  }

  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'CLIMORA Advisory';
  const body = typeof payload.body === 'string' && payload.body
    ? payload.body
    : 'A new environmental advisory is active for Pune Municipal Area.';
  const targetUrl = resolveNotificationTargetUrl(payload.url);

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: typeof payload.alertKey === 'string' ? payload.alertKey : 'climora-advisory',
      data: { url: targetUrl }
    })
  );
});

/**
 * Notification Click Event: Focus existing CLIMORA tab or open validated route
 */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath = resolveNotificationTargetUrl(event.notification?.data?.url);
  const fullTargetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url && client.url.startsWith(self.location.origin) && 'focus' in client) {
          if ('navigate' in client && typeof client.navigate === 'function') {
            return client.navigate(fullTargetUrl).then((navClient) => (navClient || client).focus());
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(fullTargetUrl);
      }
      return undefined;
    })
  );
});
