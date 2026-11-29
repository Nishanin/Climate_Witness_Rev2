import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { registerServiceWorker, onServiceWorkerUpdate } from '../pwa/registerServiceWorker';

describe('PWA Service Worker Registration & Update Lifecycle', () => {
  const originalNavigator = window.navigator;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(window, 'navigator', {
      value: originalNavigator,
      writable: true,
      configurable: true
    });
  });

  it('does not register in non-production environment by default', async () => {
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

  it('registers successfully when forceEnable is set', async () => {
    const mockRegistration = {
      scope: '/',
      waiting: null,
      installing: null,
      addEventListener: vi.fn()
    } as unknown as ServiceWorkerRegistration;

    const mockRegister = vi.fn().mockResolvedValue(mockRegistration);
    const mockAddEventListener = vi.fn();

    Object.defineProperty(window, 'navigator', {
      value: {
        serviceWorker: {
          register: mockRegister,
          addEventListener: mockAddEventListener
        }
      },
      writable: true,
      configurable: true
    });

    const reg = await registerServiceWorker({ forceEnable: true });
    expect(reg).toBe(mockRegistration);
    expect(mockRegister).toHaveBeenCalledWith('/sw.js', { scope: '/' });
  });

  it('notifies update listener when waiting worker is detected', async () => {
    const postMessageMock = vi.fn();
    const mockWaitingWorker = {
      postMessage: postMessageMock
    };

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

    let applyUpdateCaptured: (() => void) | null = null;
    const unsubscribe = onServiceWorkerUpdate((applyUpdate) => {
      applyUpdateCaptured = applyUpdate;
    });

    await registerServiceWorker({ forceEnable: true });
    expect(applyUpdateCaptured).toBeTypeOf('function');

    // Trigger update application
    if (applyUpdateCaptured) {
      (applyUpdateCaptured as () => void)();
      expect(postMessageMock).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    }

    unsubscribe();
  });
});
