import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HistoricalTimeSelector } from '../components/dashboard/HistoricalTimeSelector';
import { getIntervalBounds } from '../hooks/useDashboardData';
import { mockHistoricalRainfallResponse } from './fixtures/mockApiData';

describe('HistoricalTimeSelector Component & Interval Helpers', () => {
  it('getIntervalBounds computes accurate half-hourly UTC and IST time bounds', () => {
    // Slot 0 (00:00 - 00:30 UTC)
    const slot0 = getIntervalBounds('2024-07-25', 0);
    expect(slot0.from).toBe('2024-07-25T00:00:00.000Z');
    expect(slot0.to).toBe('2024-07-25T00:29:59.999Z');
    expect(slot0.labelUtc).toContain('00:00 – 00:29 UTC');
    expect(slot0.labelIst).toContain('05:30 – 05:59 IST');

    // Slot 20 (10:00 - 10:30 UTC = 15:30 - 16:00 IST)
    const slot20 = getIntervalBounds('2024-07-25', 20);
    expect(slot20.from).toBe('2024-07-25T10:00:00.000Z');
    expect(slot20.to).toBe('2024-07-25T10:29:59.999Z');
    expect(slot20.labelUtc).toContain('10:00 – 10:29 UTC');
    expect(slot20.labelIst).toContain('15:30 – 15:59 IST');

    // Slot 47 (23:30 - 23:59 UTC)
    const slot47 = getIntervalBounds('2024-07-25', 47);
    expect(slot47.from).toBe('2024-07-25T23:30:00.000Z');
    expect(slot47.to).toBe('2024-07-25T23:59:59.999Z');
  });

  it('renders historical date tabs, time navigation buttons, and interval statistics', () => {
    const selectOriginFn = vi.fn();
    const selectDateFn = vi.fn();
    const selectSlotFn = vi.fn();
    const nextSlotFn = vi.fn();
    const prevSlotFn = vi.fn();
    const togglePlayFn = vi.fn();

    render(
      <HistoricalTimeSelector
        selectedOrigin="historical"
        selectedDate="2024-07-25"
        selectedSlotIndex={20}
        selectedIntervalLabelUtc="10:00 – 10:29 UTC"
        selectedIntervalLabelIst="15:30 – 15:59 IST"
        rainfallRecords={mockHistoricalRainfallResponse.data}
        rainfallMeta={mockHistoricalRainfallResponse.meta}
        loading={false}
        isPlaying={false}
        onSelectOrigin={selectOriginFn}
        onSelectDate={selectDateFn}
        onSelectSlotIndex={selectSlotFn}
        onNextSlot={nextSlotFn}
        onPrevSlot={prevSlotFn}
        onTogglePlay={togglePlayFn}
      />
    );

    // Title and timeline badge
    expect(screen.getByText('Historical Precipitation Timeline')).toBeInTheDocument();
    expect(screen.getByText(/Interval 21 \/ 48/i)).toBeInTheDocument();

    // Date tabs (July 22 to 26)
    expect(screen.getByText('22 Jul')).toBeInTheDocument();
    expect(screen.getByText('25 Jul (Peak)')).toBeInTheDocument();
    expect(screen.getByText('26 Jul')).toBeInTheDocument();

    // Click date tab
    fireEvent.click(screen.getByText('22 Jul'));
    expect(selectDateFn).toHaveBeenCalledWith('2024-07-22');

    // Stepper buttons
    const prevBtn = screen.getByLabelText(/Previous 30-min interval/i);
    const nextBtn = screen.getByLabelText(/Next 30-min interval/i);
    const playBtn = screen.getByLabelText(/Play timeline forward/i);

    fireEvent.click(prevBtn);
    expect(prevSlotFn).toHaveBeenCalledTimes(1);

    fireEvent.click(nextBtn);
    expect(nextSlotFn).toHaveBeenCalledTimes(1);

    fireEvent.click(playBtn);
    expect(togglePlayFn).toHaveBeenCalledTimes(1);

    // Stats
    expect(screen.getByText(/Max: 8.68 mm\/hr/i)).toBeInTheDocument();
    expect(screen.getByText(/1 active rain cells/i)).toBeInTheDocument();
  });

  it('switches to synthetic mode and displays synthetic warning notice', () => {
    const selectOriginFn = vi.fn();

    render(
      <HistoricalTimeSelector
        selectedOrigin="synthetic"
        selectedDate="2024-07-25"
        selectedSlotIndex={0}
        selectedIntervalLabelUtc="00:00 – 00:29 UTC"
        selectedIntervalLabelIst="05:30 – 05:59 IST"
        rainfallRecords={[]}
        rainfallMeta={null}
        loading={false}
        isPlaying={false}
        onSelectOrigin={selectOriginFn}
        onSelectDate={vi.fn()}
        onSelectSlotIndex={vi.fn()}
        onNextSlot={vi.fn()}
        onPrevSlot={vi.fn()}
        onTogglePlay={vi.fn()}
      />
    );

    expect(screen.getByText(/Synthetic Test Fixture Mode Active/i)).toBeInTheDocument();

    const histBtn = screen.getByRole('radio', { name: /Historical V07B/i });
    fireEvent.click(histBtn);
    expect(selectOriginFn).toHaveBeenCalledWith('historical');
  });
});
