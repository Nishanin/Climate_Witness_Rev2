import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { PwaUpdateNotification } from '../components/common/PwaUpdateNotification';
import * as registerSw from '../pwa/registerServiceWorker';

describe('PwaUpdateNotification Component', () => {
  let updateSubscriber: ((applyUpdate: () => void) => void) | null = null;

  beforeEach(() => {
    vi.restoreAllMocks();
    updateSubscriber = null;

    vi.spyOn(registerSw, 'onServiceWorkerUpdate').mockImplementation((cb) => {
      updateSubscriber = cb;
      return () => {
        updateSubscriber = null;
      };
    });
  });

  it('renders nothing when no update is available', () => {
    const { container } = render(<PwaUpdateNotification />);
    expect(container.firstChild).toBeNull();
  });

  it('renders banner when service worker update is notified', () => {
    render(<PwaUpdateNotification />);

    act(() => {
      if (updateSubscriber) {
        updateSubscriber(vi.fn());
      }
    });

    expect(screen.getByText('New Version Available')).toBeDefined();
    expect(screen.getByText(/An update to CLIMORA is ready/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /Apply application update/i })).toBeDefined();
  });

  it('calls applyUpdate when user clicks Update button', () => {
    const mockApplyUpdate = vi.fn();
    render(<PwaUpdateNotification />);

    act(() => {
      if (updateSubscriber) {
        updateSubscriber(mockApplyUpdate);
      }
    });

    const updateBtn = screen.getByRole('button', { name: /Apply application update/i });
    fireEvent.click(updateBtn);

    expect(mockApplyUpdate).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Updating...')).toBeDefined();
  });

  it('dismisses banner when user clicks dismiss button without reloading', () => {
    render(<PwaUpdateNotification />);

    act(() => {
      if (updateSubscriber) {
        updateSubscriber(vi.fn());
      }
    });

    const dismissBtn = screen.getByRole('button', { name: /Dismiss update notification/i });
    fireEvent.click(dismissBtn);

    expect(screen.queryByText('New Version Available')).toBeNull();
  });
});

