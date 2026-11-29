import { apiClient } from '../api/client';
import type { PushSubscriptionPayload } from '../api/types';

export type PushUiState = 'unsupported' | 'denied' | 'enabled' | 'disabled' | 'unavailable' | 'error';

export function isPushSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  return (
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function serializeSubscription(sub: PushSubscription): PushSubscriptionPayload {
  const json = typeof sub.toJSON === 'function' ? sub.toJSON() : null;
  const endpoint = json?.endpoint || sub.endpoint;
  const p256dh = json?.keys?.p256dh || '';
  const auth = json?.keys?.auth || '';
  if (!endpoint || !p256dh || !auth) {
    throw new Error('Browser push subscription is missing required encryption keys.');
  }
  return {
    endpoint,
    keys: { p256dh, auth }
  };
}

/**
 * Reads current browser permission and active PushManager subscription without prompting.
 */
export async function getPushNotificationState(): Promise<PushUiState> {
  if (!isPushSupported()) {
    return 'unsupported';
  }
  if (Notification.permission === 'denied') {
    return 'denied';
  }
  try {
    const keyResponse = await apiClient.getVapidPublicKey();
    if (!keyResponse?.data?.enabled || !keyResponse?.data?.publicKey) {
      return 'unavailable';
    }
    const registration = await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    return existing ? 'enabled' : 'disabled';
  } catch {
    return 'unavailable';
  }
}

/**
 * Requests permission ONLY after explicit user interaction, subscribes via PushManager,
 * and persists the subscription on the backend. Rolls back browser subscription if backend fails.
 */
export async function enablePushNotifications(): Promise<{
  state: PushUiState;
  message?: string;
}> {
  if (!isPushSupported()) {
    return { state: 'unsupported', message: 'Push notifications are not supported in this browser.' };
  }

  const keyResponse = await apiClient.getVapidPublicKey();
  const publicKey = keyResponse?.data?.publicKey;
  if (!keyResponse?.data?.enabled || !publicKey) {
    return { state: 'error', message: 'Push notifications are not enabled on the server.' };
  }

  const permission = await Notification.requestPermission();
  if (permission === 'denied') {
    return { state: 'denied', message: 'Notification permission was denied in browser settings.' };
  }
  if (permission !== 'granted') {
    return { state: 'disabled', message: 'Notification permission was not granted.' };
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  let newlyCreated = false;

  if (!subscription) {
    const applicationServerKey = urlBase64ToUint8Array(publicKey);
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey as unknown as BufferSource
    });
    newlyCreated = true;
  }

  try {
    const payload = serializeSubscription(subscription);
    const persisted = await apiClient.subscribePush(payload);
    if (!persisted?.data?.subscribed) {
      throw new Error('Backend did not confirm push subscription persistence.');
    }
    return { state: 'enabled' };
  } catch (err) {
    if (newlyCreated) {
      await subscription.unsubscribe().catch(() => {});
    }
    throw err;
  }
}

/**
 * Unsubscribes from PushManager and revokes the subscription on the backend.
 */
export async function disablePushNotifications(): Promise<{ state: PushUiState }> {
  if (!isPushSupported()) {
    return { state: 'unsupported' };
  }

  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    return { state: 'disabled' };
  }

  await apiClient.unsubscribePush(subscription.endpoint);
  await subscription.unsubscribe();
  return { state: 'disabled' };
}
