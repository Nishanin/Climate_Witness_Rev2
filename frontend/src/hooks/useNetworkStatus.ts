/**
 * CLIMORA Network Status Hook
 * Phase 2 — Online/Offline Detection & Proactive Reachability
 */

import { useState, useEffect, useCallback } from 'react';
import { API_BASE_URL } from '../api/client';

export interface NetworkStatus {
  isOnline: boolean;
  isReachable: boolean;
  wasOffline: boolean;
  checkReachability: () => Promise<boolean>;
}

export function useNetworkStatus(): NetworkStatus {
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine;
    }
    return true;
  });

  const [isReachable, setIsReachable] = useState<boolean>(isOnline);
  const [wasOffline, setWasOffline] = useState<boolean>(!isOnline);

  const checkReachability = useCallback(async (): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOnline(false);
      setIsReachable(false);
      return false;
    }

    try {
      // 3-second timeout for quick responsiveness
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(`${API_BASE_URL}/health`, {
        method: 'GET',
        signal: controller.signal,
        cache: 'no-store'
      });
      clearTimeout(timer);
      const reachable = res.ok;
      setIsReachable(reachable);
      return reachable;
    } catch {
      setIsReachable(false);
      return false;
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => {
      setIsOnline(true);
      setWasOffline(true);
      // Verify actual reachability on reconnection
      checkReachability().catch(() => {});
    };

    const handleOffline = () => {
      setIsOnline(false);
      setIsReachable(false);
      setWasOffline(true);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [checkReachability]);

  return {
    isOnline,
    isReachable,
    wasOffline,
    checkReachability
  };
}
