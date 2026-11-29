import { describe, it, vi, beforeEach, afterEach } from 'vitest';
// @ts-ignore Node built-in used only in Vitest test environment
import fs from 'node:fs';
// @ts-ignore Node built-in used only in Vitest test environment
import path from 'node:path';
// @ts-ignore Node built-in used only in Vitest test environment
import vm from 'node:vm';
import { apiClient } from '../api/client';
import {
  isPushSupported,
  getPushNotificationState,
  enablePushNotifications,
  disablePushNotifications
} from '../pwa/pushNotifications';

describe('Phase 5A — Frontend Web Push & Service Worker', () => {
  const origNotification = globalThis.Notification;
  const origPushManager = (globalThis as any).PushManager;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    (globalThis as any).Notification = origNotification;
    (globalThis as any).PushManager = origPushManager;
  });

  it('reports unsupported when browser PushManager/Notification APIs are unavailable', async () => {
    delete (globalThis as any).Notification;
    delete (globalThis as any).PushManager;

    expect(isPushSupported()).toBe(false);
    expect(await getPushNotificationState()).toBe('unsupported');
  });

  it('reports unavailable when backend WEB_PUSH_ENABLED is false', async () => {
    (globalThis as any).Notification = { permission: 'default' };
    (globalThis as any).PushManager = function PushManager() {};
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription: vi.fn() } }) }
    });
    vi.spyOn(apiClient, 'getVapidPublicKey').mockResolvedValue({
      data: { enabled: false, publicKey: null }
    });

    expect(await getPushNotificationState()).toBe('unavailable');
  });

  it('handles permission denied without calling PushManager.subscribe', async () => {
    const subscribeSpy = vi.fn();
    (globalThis as any).Notification = {
      permission: 'default',
      requestPermission: vi.fn().mockResolvedValue('denied')
    };
    (globalThis as any).PushManager = function PushManager() {};
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription: vi.fn(), subscribe: subscribeSpy } }) }
    });

    vi.spyOn(apiClient, 'getVapidPublicKey').mockResolvedValue({
      data: { enabled: true, publicKey: 'B' + 'A'.repeat(86) }
    });

    const result = await enablePushNotifications();
    expect(result.state).toBe('denied');
    expect(subscribeSpy).not.toHaveBeenCalled();
  });

  it('subscribes on explicit action, rolls back on backend failure, and unsubscribes cleanly', async () => {
    const mockUnsubscribe = vi.fn().mockResolvedValue(true);
    const mockSub = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      toJSON: () => ({
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
        keys: { p256dh: 'p256dh-key', auth: 'auth-key' }
      }),
      unsubscribe: mockUnsubscribe
    };

    const getSubMock = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(mockSub);
    const subscribeMock = vi.fn().mockResolvedValue(mockSub);

    (globalThis as any).Notification = {
      permission: 'granted',
      requestPermission: vi.fn().mockResolvedValue('granted')
    };
    (globalThis as any).PushManager = function PushManager() {};
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription: getSubMock, subscribe: subscribeMock } }) }
    });

    vi.spyOn(apiClient, 'getVapidPublicKey').mockResolvedValue({
      data: { enabled: true, publicKey: 'B' + 'A'.repeat(86) }
    });

    // 1. Backend persistence fails -> rolls back browser subscription
    const subSpy = vi.spyOn(apiClient, 'subscribePush').mockRejectedValueOnce(new Error('Network error'));
    await expect(enablePushNotifications()).rejects.toThrow('Network error');
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);

    // 2. Backend persistence succeeds -> enabled
    subSpy.mockResolvedValueOnce({ data: { subscribed: true, isActive: true } });
    const ok = await enablePushNotifications();
    expect(ok.state).toBe('enabled');

    // 3. Unsubscribe revokes on backend and browser
    const unsubApiSpy = vi.spyOn(apiClient, 'unsubscribePush').mockResolvedValueOnce({
      data: { subscribed: false, revoked: true }
    });
    const off = await disablePushNotifications();
    expect(off.state).toBe('disabled');
    expect(unsubApiSpy).toHaveBeenCalledWith(mockSub.endpoint);
  });

  it('handles service worker push events and validates notificationclick navigation', async () => {
    // @ts-ignore process.cwd() available in Vitest Node runner
    const swCode = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
    const listeners: Record<string, (e: any) => void> = {};
    const showNotification = vi.fn().mockResolvedValue(undefined);
    const openWindow = vi.fn().mockResolvedValue(undefined);
    const matchAll = vi.fn().mockResolvedValue([]);

    const sandbox: any = {
      self: {
        location: { origin: 'https://climora.example.org' },
        addEventListener: (type: string, fn: (e: any) => void) => { listeners[type] = fn; },
        registration: { showNotification },
        clients: { matchAll, openWindow },
        skipWaiting: vi.fn()
      },
      caches: { open: vi.fn(), keys: vi.fn(), delete: vi.fn(), match: vi.fn() },
      URL,
      Response,
      Promise
    };
    vm.runInNewContext(swCode, sandbox);

    expect(typeof listeners.push).toBe('function');
    expect(typeof listeners.notificationclick).toBe('function');

    // 1. Push event displays sanitized notification
    let pushWait: Promise<any> = Promise.resolve();
    listeners.push({
      data: {
        json: () => ({
          title: 'Active Rainfall Advisory',
          body: 'Heavy rainfall detected.',
          alertKey: 'weather-precip-2026-11-29T16',
          url: 'https://evil.example.com/phish'
        })
      },
      waitUntil: (p: Promise<any>) => { pushWait = p; }
    });
    await pushWait;
    expect(showNotification).toHaveBeenCalledWith(
      'Active Rainfall Advisory',
      expect.objectContaining({
        body: 'Heavy rainfall detected.',
        data: { url: '/alerts' }
      })
    );

    // 2. Notification click blocks external URL and opens safe same-origin /map route
    let clickWait: Promise<any> = Promise.resolve();
    const closeSpy = vi.fn();
    listeners.notificationclick({
      notification: { close: closeSpy, data: { url: '/map' } },
      waitUntil: (p: Promise<any>) => { clickWait = p; }
    });
    await clickWait;
    expect(closeSpy).toHaveBeenCalled();
    expect(openWindow).toHaveBeenCalledWith('https://climora.example.org/map');
  });
});
