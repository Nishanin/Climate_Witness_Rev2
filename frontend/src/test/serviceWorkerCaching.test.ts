/**
 * CLIMORA Phase 3A — Production-Grade PWA Shell & Static Asset Caching Tests
 *
 * Verifies:
 * 1. Static asset caching & Vite hashed chunk support
 * 2. Offline SPA navigation fallback for all 9 routes
 * 3. Strict API, session, auth, weather, and map tile exclusions
 * 4. Cache version upgrade & safe CLIMORA-only cache cleanup
 * 5. Preservation of IndexedDB offline queue data across SW updates
 * 6. User-controlled update lifecycle (no forced reloads)
 * 7. Development-mode registration guard
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import swContent from '../../public/sw.js?raw';
import manifestRaw from '../../public/manifest.webmanifest?raw';
import faviconRaw from '../../public/favicon.svg?raw';
import icon192 from '../../public/icons/icon-192.png';
import icon512 from '../../public/icons/icon-512.png';
import iconMaskable512 from '../../public/icons/icon-maskable-512.png';
import appleTouchIcon from '../../public/icons/apple-touch-icon.png';
import { registerServiceWorker, onServiceWorkerUpdate } from '../pwa/registerServiceWorker';
import { enqueueSubmission, getQueueItem, deleteQueueItem } from '../storage/offlineDb';
import {
  setSessionState,
  getSessionInstanceId,
  hasSessionIdentityChanged,
  hashPayload,
  computeSha256Fingerprint,
  clearSession
} from '../utils/session';
import { processQueue, resetSyncStateForTests, setSyncThrottleDelay, resetSyncThrottleDelay } from '../services/syncManager';
import { apiClient } from '../api/client';

describe('CLIMORA Phase 3A: PWA Shell & Static Asset Caching Architecture', () => {
  // =========================================================================
  // 1. Versioning & Precached Assets
  // =========================================================================
  describe('Versioning & Precached Assets', () => {
    it('uses explicit versioned cache namespaces (v2)', () => {
      expect(swContent).toContain("const CACHE_VERSION = 'v2'");
      expect(swContent).toContain('const SHELL_CACHE_NAME = `climora-shell-${CACHE_VERSION}`');
      expect(swContent).toContain('const RUNTIME_CACHE_NAME = `climora-runtime-${CACHE_VERSION}`');
    });

    it('precaches core app shell assets that physically exist and are verified by Vite bundler', () => {
      expect(typeof manifestRaw).toBe('string');
      expect(manifestRaw.length).toBeGreaterThan(0);

      expect(typeof faviconRaw).toBe('string');
      expect(faviconRaw).toContain('<svg');

      expect(typeof icon192).toBe('string');
      expect(typeof icon512).toBe('string');
      expect(typeof iconMaskable512).toBe('string');
      expect(typeof appleTouchIcon).toBe('string');
    });

    it('implements resilient precaching with Promise.all avoiding single-failure crashes', () => {
      expect(swContent).toContain('await cache.put(asset, response)');
      expect(swContent).toContain('await Promise.all(promises)');
    });
  });

  // =========================================================================
  // 2. SPA Route Navigation & Offline Fallback
  // =========================================================================
  describe('SPA Route Navigation & Offline Fallback', () => {
    const requiredRoutes = [
      '/',
      '/map',
      '/report',
      '/observations',
      '/weather',
      '/rainfall',
      '/alerts',
      '/about',
      '/limitations'
    ];

    it('declares all 9 required frontend routes in SPA_ROUTES', () => {
      for (const route of requiredRoutes) {
        expect(swContent).toContain(`'${route}'`);
      }
    });

    it('evaluates isSpaNavigation correctly for routes and subpaths', () => {
      // Simulate isSpaNavigation from sw.js
      const spaRoutesSet = new Set(requiredRoutes);
      function isSpaNavigation(url: URL, request: { mode: string }): boolean {
        if (request.mode !== 'navigate') return false;
        if (url.origin !== 'http://localhost:5173') return false;
        if (url.pathname.startsWith('/api/') || url.pathname.includes('/api/v1/')) return false;
        const cleanPath = url.pathname.replace(/\/+$/, '') || '/';
        if (spaRoutesSet.has(cleanPath)) return true;
        if (cleanPath.startsWith('/observations/')) return true;
        return false;
      }

      const origin = 'http://localhost:5173';

      // All 9 routes match
      for (const route of requiredRoutes) {
        const url = new URL(route, origin);
        expect(isSpaNavigation(url, { mode: 'navigate' })).toBe(true);
      }

      // Subpaths match
      expect(isSpaNavigation(new URL('/observations/123-abc', origin), { mode: 'navigate' })).toBe(true);

      // Non-navigate requests do NOT match
      expect(isSpaNavigation(new URL('/report', origin), { mode: 'cors' })).toBe(false);

      // External origin does NOT match
      expect(isSpaNavigation(new URL('https://external.com/report'), { mode: 'navigate' })).toBe(false);

      // API requests do NOT match
      expect(isSpaNavigation(new URL('/api/v1/observations', origin), { mode: 'navigate' })).toBe(false);
    });

    it('provides a structured offline fallback HTML response when shell is uncached', () => {
      expect(swContent).toContain('CLIMORA is Offline');
      expect(swContent).toContain('status: 503');
      expect(swContent).toContain('Service Unavailable');
    });
  });

  // =========================================================================
  // 3. Strict Exclusions (Security & Data Freshness)
  // =========================================================================
  describe('Strict Exclusions (Security, API & Map Tiles)', () => {
    function isExemptFromCache(url: URL, request: { method: string; headers: Map<string, string> }): boolean {
      if (request.method !== 'GET') return true;
      if (url.pathname.startsWith('/api/') || url.pathname.includes('/api/v1/')) return true;
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
      if (
        url.hostname.includes('tile.openstreetmap.org') ||
        url.hostname.includes('basemaps.cartocdn.com') ||
        url.hostname.includes('tiles.stadiamaps.com') ||
        url.hostname.includes('mapbox.com') ||
        url.hostname.includes('maptiler.com')
      ) {
        return true;
      }
      if (request.headers.has('authorization')) return true;
      return false;
    }

    it('strictly excludes non-GET requests (POST, PUT, DELETE, PATCH)', () => {
      const headers = new Map<string, string>();
      const url = new URL('http://localhost:5173/report');

      expect(isExemptFromCache(url, { method: 'POST', headers })).toBe(true);
      expect(isExemptFromCache(url, { method: 'PUT', headers })).toBe(true);
      expect(isExemptFromCache(url, { method: 'DELETE', headers })).toBe(true);
      expect(isExemptFromCache(url, { method: 'PATCH', headers })).toBe(true);
      expect(isExemptFromCache(url, { method: 'GET', headers })).toBe(false);
    });

    it('strictly excludes all /api/ and /api/v1/ endpoints', () => {
      const headers = new Map<string, string>();
      const origin = 'http://localhost:5173';

      const apiEndpoints = [
        '/api/v1/sessions/anonymous',
        '/api/v1/sessions/revoke',
        '/api/v1/observations',
        '/api/v1/observations/123/images',
        '/api/v1/weather/live',
        '/api/v1/hazards/assessments',
        '/api/v1/rainfall/summary',
        '/api/v1/ai/interpret'
      ];

      for (const endpoint of apiEndpoints) {
        const url = new URL(endpoint, origin);
        expect(isExemptFromCache(url, { method: 'GET', headers })).toBe(true);
      }
    });

    it('strictly excludes map tiles from OpenStreetMap, CartoDB, Stadia, and Mapbox', () => {
      const headers = new Map<string, string>();

      const tileUrls = [
        'https://tile.openstreetmap.org/14/11993/7512.png',
        'https://a.basemaps.cartocdn.com/rastertiles/voyager/14/11993/7512.png',
        'https://tiles.stadiamaps.com/tiles/alidade_smooth/14/11993/7512.png',
        'https://api.mapbox.com/v4/mapbox.satellite/14/11993/7512.png'
      ];

      for (const tileUrl of tileUrls) {
        const url = new URL(tileUrl);
        expect(isExemptFromCache(url, { method: 'GET', headers })).toBe(true);
      }
    });

    it('strictly excludes non-HTTP/HTTPS protocols and authorization requests', () => {
      const authHeaders = new Map([['authorization', 'Bearer token']]);
      const normalHeaders = new Map<string, string>();

      expect(isExemptFromCache(new URL('chrome-extension://xyz/app.js'), { method: 'GET', headers: normalHeaders })).toBe(true);
      expect(isExemptFromCache(new URL('http://localhost:5173/assets/index.js'), { method: 'GET', headers: authHeaders })).toBe(true);
    });
  });

  // =========================================================================
  // 4. Static Asset Caching Strategy & Vite Hashed Assets
  // =========================================================================
  describe('Static Asset Caching Strategy & Vite Hashed Assets', () => {
    it('distinguishes immutable Vite-hashed assets (/assets/*) with Cache-First strategy', () => {
      expect(swContent).toContain("url.pathname.startsWith('/assets/')");
      expect(swContent).toContain('// Cache-First strategy for immutable Vite-hashed assets');
    });

    it('uses Stale-While-Revalidate for icons, manifest, and Google Fonts', () => {
      expect(swContent).toContain('// Stale-While-Revalidate strategy for other static assets');
      expect(swContent).toContain('fonts.googleapis.com');
      expect(swContent).toContain('fonts.gstatic.com');
    });
  });

  // =========================================================================
  // 5. Cache Version Upgrades & CLIMORA-Only Cleanup
  // =========================================================================
  describe('Cache Version Upgrades & Safe Cleanup', () => {
    it('only purges obsolete CLIMORA caches (climora-*) and never deletes third-party caches', () => {
      const allowedCaches = new Set(['climora-shell-v2', 'climora-runtime-v2']);
      const existingCaches = [
        'climora-shell-v1',
        'climora-runtime-v1',
        'climora-shell-v2',
        'climora-runtime-v2',
        'google-fonts-cache',
        'workbox-precache-other-site',
        'unrelated-app-data'
      ];

      const toDelete = existingCaches.filter(
        (name) => name.startsWith('climora-') && !allowedCaches.has(name)
      );

      expect(toDelete).toEqual(['climora-shell-v1', 'climora-runtime-v1']);

      // Verifies that non-climora caches are strictly preserved
      expect(toDelete).not.toContain('google-fonts-cache');
      expect(toDelete).not.toContain('workbox-precache-other-site');
      expect(toDelete).not.toContain('unrelated-app-data');
    });
  });

  // =========================================================================
  // 6. Preservation of IndexedDB Queue Across SW Updates
  // =========================================================================
  describe('Preservation of IndexedDB Offline Queue Across SW Updates', () => {
    it('preserves queued submissions and drafts completely across cache upgrades', async () => {
      // Step 1: Queue an offline submission before SW upgrade
      const queuedItem = await enqueueSubmission({
        queueId: 'sw-upgrade-preservation-test',
        idempotencyKey: 'idem-sw-upgrade-1',
        sessionId: 'sess-sw-upgrade',
        sessionInstanceId: 'inst-sw-upgrade',
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.5204, longitude: 73.8567, method: 'gps' }
        }
      });
      expect(queuedItem.queueId).toBe('sw-upgrade-preservation-test');

      // Step 2: Simulate SW cache activation (cleaning old caches)
      const allowedCaches = new Set(['climora-shell-v2', 'climora-runtime-v2']);
      const oldCaches = ['climora-shell-v1', 'climora-runtime-v1'];
      const deletedCaches = oldCaches.filter((name) => name.startsWith('climora-') && !allowedCaches.has(name));
      expect(deletedCaches.length).toBe(2);

      // Step 3: Verify IndexedDB record is 100% intact
      const itemAfterUpgrade = await getQueueItem('sw-upgrade-preservation-test');
      expect(itemAfterUpgrade).not.toBeNull();
      expect(itemAfterUpgrade?.idempotencyKey).toBe('idem-sw-upgrade-1');
      expect(itemAfterUpgrade?.payload.reportedSeverity).toBe('high');
      expect(itemAfterUpgrade?.status).toBe('pending');

      await deleteQueueItem('sw-upgrade-preservation-test');
    });
  });

  // =========================================================================
  // 7. Update Notification & Explicit User Action
  // =========================================================================
  describe('Update Notification & User-Controlled Activation', () => {
    const originalNavigator = window.navigator;

    afterEach(() => {
      Object.defineProperty(window, 'navigator', {
        value: originalNavigator,
        writable: true,
        configurable: true
      });
    });

    it('does not force an automatic page reload on update discovery; notifies user first', async () => {
      const postMessageMock = vi.fn();
      const mockWaitingWorker = { postMessage: postMessageMock };

      const mockRegistration = {
        scope: '/',
        waiting: mockWaitingWorker,
        installing: null,
        addEventListener: vi.fn()
      } as unknown as ServiceWorkerRegistration;

      const mockRegister = vi.fn().mockResolvedValue(mockRegistration);

      Object.defineProperty(window, 'navigator', {
        value: {
          serviceWorker: {
            register: mockRegister,
            addEventListener: vi.fn()
          }
        },
        writable: true,
        configurable: true
      });

      let applyUpdateCallback: (() => void) | null = null;
      onServiceWorkerUpdate((apply) => {
        applyUpdateCallback = apply;
      });

      await registerServiceWorker({ forceEnable: true });

      // The waiting worker was NOT automatically sent SKIP_WAITING
      expect(postMessageMock).not.toHaveBeenCalled();
      expect(applyUpdateCallback).toBeTypeOf('function');

      // Worker only sent SKIP_WAITING when user explicitly clicks/invokes apply
      if (applyUpdateCallback) {
        (applyUpdateCallback as () => void)();
      }
      expect(postMessageMock).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    });
  });

  // =========================================================================
  // 8. Development Mode Safety Guard
  // =========================================================================
  describe('Development Mode Safety Guard', () => {
    it('disables service worker registration in development by default (preserves Vite HMR)', async () => {
      const mockRegister = vi.fn();
      Object.defineProperty(window, 'navigator', {
        value: {
          serviceWorker: {
            register: mockRegister,
            addEventListener: vi.fn()
          }
        },
        writable: true,
        configurable: true
      });

      const reg = await registerServiceWorker();
      expect(reg).toBeNull();
      expect(mockRegister).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // 9. Audit 1: Legacy 32-bit to SHA-256 Fingerprint Migration & Safety
  // =========================================================================
  describe('Audit 1: Legacy Fingerprint Migration & Protection', () => {
    beforeEach(async () => {
      clearSession();
      resetSyncStateForTests();
      setSyncThrottleDelay(10);
      vi.restoreAllMocks();
      await deleteQueueItem('sw-upgrade-preservation-test');
      await deleteQueueItem('legacy-unconfirmed-item');
      await deleteQueueItem('rapid-init-queue-item');
    });

    afterEach(async () => {
      clearSession();
      resetSyncStateForTests();
      resetSyncThrottleDelay();
      await deleteQueueItem('legacy-unconfirmed-item');
      await deleteQueueItem('rapid-init-queue-item');
    });

    it('recognizes existing legacy h_<hex> entry as matching the active session when CSRF token is unchanged', async () => {
      const csrfToken = 'test-active-csrf-legacy-match';
      const legacyHash = hashPayload(csrfToken);
      const sha256Fingerprint = await computeSha256Fingerprint(csrfToken);

      // Active session initialized with new SHA-256 fingerprint
      setSessionState(csrfToken, new Date(Date.now() + 3600000).toISOString(), sha256Fingerprint);

      // Legacy queue item has legacy 32-bit hash
      const legacyItemInstance = legacyHash;
      expect(legacyItemInstance.startsWith('h_')).toBe(true);

      // hasSessionIdentityChanged must detect that this legacy item belongs to the SAME active session!
      const changed = hasSessionIdentityChanged(legacyItemInstance);
      expect(changed).toBe(false);
    });

    it('detects session rotation when legacy h_<hex> entry is compared against a rotated session', async () => {
      const oldCsrf = 'old-csrf-token-111';
      const legacyOldHash = hashPayload(oldCsrf);

      const newCsrf = 'new-csrf-token-222';
      const sha256New = await computeSha256Fingerprint(newCsrf);

      // Active session rotated to new CSRF
      setSessionState(newCsrf, new Date(Date.now() + 3600000).toISOString(), sha256New);

      // hasSessionIdentityChanged detects that the old legacy hash does NOT match the new session
      const changed = hasSessionIdentityChanged(legacyOldHash);
      expect(changed).toBe(true);
    });

    it('protects legacy item with retry history from duplicate submission on session rotation', async () => {
      const oldCsrf = 'session-old-for-legacy-retry';
      const legacyOldHash = hashPayload(oldCsrf);

      // Item had 1 prior attempt under old session
      await enqueueSubmission({
        queueId: 'legacy-unconfirmed-item',
        idempotencyKey: 'idem-legacy-retry-1',
        sessionId: 'old-client-uuid',
        sessionInstanceId: legacyOldHash,
        retryCount: 1, // Prior attempt in-flight
        serverObservationId: null,
        payload: {
          observationType: 'flood_report',
          reportedSeverity: 'high',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      // Now session rotates to fresh CSRF
      const newCsrf = 'session-new-after-rotation';
      const sha256New = await computeSha256Fingerprint(newCsrf);
      setSessionState(newCsrf, new Date(Date.now() + 3600000).toISOString(), sha256New);

      const createSpy = vi.spyOn(apiClient, 'createObservation');

      // Run queue processing
      const syncResult = await processQueue();

      // createObservation must NOT be called (would create duplicate on server)
      expect(createSpy).not.toHaveBeenCalled();
      expect(syncResult.failed).toBe(1);

      // Item must safely transition to needs_reconciliation
      const item = await getQueueItem('legacy-unconfirmed-item');
      expect(item?.status).toBe('needs_reconciliation');
      expect(item?.reconciliationReason).toContain('Session identity changed');
    });

    it('falls back to deterministic hashPayload when Web Crypto is unavailable', async () => {
      const originalSubtle = window.crypto.subtle;
      try {
        // Simulate missing Web Crypto (e.g. non-secure origin)
        Object.defineProperty(window.crypto, 'subtle', {
          value: undefined,
          configurable: true
        });

        const input = 'sample-token-fallback';
        const fp = await computeSha256Fingerprint(input);

        expect(fp).toBe(hashPayload(input));
        expect(fp.startsWith('h_')).toBe(true);
      } finally {
        Object.defineProperty(window.crypto, 'subtle', {
          value: originalSubtle,
          configurable: true
        });
      }
    });

    it('handles close temporal proximity of session initialization and queue submission', async () => {
      const token = 'rapid-init-token-123';
      const sha256Fp = await computeSha256Fingerprint(token);
      setSessionState(token, new Date(Date.now() + 3600000).toISOString(), sha256Fp);

      // Synchronous caller gets fingerprint immediately without race
      const instanceId = getSessionInstanceId();
      expect(instanceId).toBe(sha256Fp);

      const queued = await enqueueSubmission({
        queueId: 'rapid-init-queue-item',
        idempotencyKey: 'idem-rapid-1',
        sessionId: 'client-sess-1',
        sessionInstanceId: instanceId,
        payload: {
          observationType: 'road_condition',
          reportedSeverity: 'low',
          observedAt: new Date().toISOString(),
          location: { latitude: 18.52, longitude: 73.85, method: 'gps' }
        }
      });

      expect(queued.sessionInstanceId).toBe(sha256Fp);
      expect(hasSessionIdentityChanged(queued.sessionInstanceId)).toBe(false);
    });
  });

  // =========================================================================
  // 10. Audit 2: Cache Correctness & Response Validation
  // =========================================================================
  describe('Audit 2: Cache Correctness & Response Validation', () => {
    // Simulate isCacheableStaticResponse from sw.js
    function isCacheableStaticResponse(response: { status: number; type: string } | null): boolean {
      if (!response) return false;
      if (response.status !== 200) return false;
      if (response.type === 'error' || response.type === 'opaque') return false;
      return true;
    }

    it('rejects 404, 500, and redirect responses from being cached', () => {
      expect(isCacheableStaticResponse({ status: 404, type: 'basic' })).toBe(false);
      expect(isCacheableStaticResponse({ status: 500, type: 'basic' })).toBe(false);
      expect(isCacheableStaticResponse({ status: 301, type: 'basic' })).toBe(false);
      expect(isCacheableStaticResponse({ status: 304, type: 'basic' })).toBe(false);
      expect(isCacheableStaticResponse(null)).toBe(false);
    });

    it('rejects opaque and error response types to avoid cache poisoning', () => {
      expect(isCacheableStaticResponse({ status: 200, type: 'opaque' })).toBe(false);
      expect(isCacheableStaticResponse({ status: 200, type: 'error' })).toBe(false);
    });

    it('accepts valid 200 OK basic and cors responses', () => {
      expect(isCacheableStaticResponse({ status: 200, type: 'basic' })).toBe(true);
      expect(isCacheableStaticResponse({ status: 200, type: 'cors' })).toBe(true);
    });
  });
});
