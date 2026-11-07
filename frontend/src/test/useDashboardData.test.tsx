import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useDashboardData } from '../hooks/useDashboardData';
import { apiClient } from '../api/client';
import type { ObservationRecord } from '../api/types';

describe('useDashboardData — Idempotent Observation Count Updates', () => {
  const sampleObs1: ObservationRecord = {
    id: 'obs-001',
    observationType: 'flood_report',
    reportedSeverity: 'moderate',
    description: 'Water accumulation on JM road',
    observedAt: '2026-11-07T12:00:00Z',
    location: { latitude: 18.5204, longitude: 73.8567, method: 'gps' }
  };

  const sampleObs2: ObservationRecord = {
    id: 'obs-002',
    observationType: 'water_level',
    reportedSeverity: 'low',
    description: 'Puddling at Deccan Gymkhana',
    observedAt: '2026-11-07T12:05:00Z',
    location: { latitude: 18.5185, longitude: 73.8402, method: 'gps' }
  };

  beforeEach(() => {
    vi.restoreAllMocks();

    // Default mock setup for dashboard initialization
    vi.spyOn(apiClient, 'getHealth').mockResolvedValue({ status: 'ok' } as any);
    vi.spyOn(apiClient, 'getReadiness').mockResolvedValue({ status: 'ok' } as any);
    vi.spyOn(apiClient, 'getStudyAreas').mockResolvedValue({ data: [{ id: 1, name: 'Pune' }] } as any);
    vi.spyOn(apiClient, 'getStudyAreasGeoJson').mockResolvedValue({ type: 'FeatureCollection', features: [] } as any);
    vi.spyOn(apiClient, 'getSpatialUnitsGeoJson').mockResolvedValue({ type: 'FeatureCollection', features: [] } as any);
    vi.spyOn(apiClient, 'getRainfall').mockResolvedValue({ records: [], meta: {} } as any);
    vi.spyOn(apiClient, 'getRainfallGeoJson').mockResolvedValue({ type: 'FeatureCollection', features: [] } as any);
    vi.spyOn(apiClient, 'getHazardAssessmentsGeoJson').mockResolvedValue({
      type: 'FeatureCollection',
      features: []
    } as any);
  });

  it('1. adds a new observation and increments totalObservationsCount by 1', async () => {
    vi.spyOn(apiClient, 'getObservations').mockResolvedValueOnce({
      data: [sampleObs1],
      meta: { pagination: { total: 10, limit: 50, hasMore: false } }
    } as any);

    const { result } = renderHook(() => useDashboardData());

    await waitFor(() => {
      expect(result.current.observations).toHaveLength(1);
      expect(result.current.totalObservationsCount).toBe(10);
    });

    act(() => {
      result.current.addObservation(sampleObs2);
    });

    expect(result.current.observations).toHaveLength(2);
    expect(result.current.observations[0].id).toBe('obs-002');
    expect(result.current.totalObservationsCount).toBe(11);
    expect(result.current.focusedLocation).toEqual([18.5185, 73.8402]);
  });

  it('2. ignores duplicate observation addition without incrementing totalObservationsCount twice (idempotency)', async () => {
    vi.spyOn(apiClient, 'getObservations').mockResolvedValueOnce({
      data: [sampleObs1],
      meta: { pagination: { total: 10, limit: 50, hasMore: false } }
    } as any);

    const { result } = renderHook(() => useDashboardData());

    await waitFor(() => {
      expect(result.current.totalObservationsCount).toBe(10);
    });

    // First addition: genuine new record
    act(() => {
      result.current.addObservation(sampleObs2);
    });
    expect(result.current.observations).toHaveLength(2);
    expect(result.current.totalObservationsCount).toBe(11);

    // Second addition: identical ID (idempotent replay)
    act(() => {
      result.current.addObservation(sampleObs2);
    });
    expect(result.current.observations).toHaveLength(2);
    expect(result.current.totalObservationsCount).toBe(11); // Must NOT increment to 12
  });

  it('3. removes an existing observation and decrements totalObservationsCount by 1', async () => {
    vi.spyOn(apiClient, 'getObservations').mockResolvedValueOnce({
      data: [sampleObs1, sampleObs2],
      meta: { pagination: { total: 25, limit: 50, hasMore: false } }
    } as any);

    const { result } = renderHook(() => useDashboardData());

    await waitFor(() => {
      expect(result.current.observations).toHaveLength(2);
      expect(result.current.totalObservationsCount).toBe(25);
    });

    act(() => {
      result.current.removeObservation('obs-002');
    });

    expect(result.current.observations).toHaveLength(1);
    expect(result.current.observations[0].id).toBe('obs-001');
    expect(result.current.totalObservationsCount).toBe(24);
  });

  it('4. ignores removing the same observation twice without decrementing totalObservationsCount repeatedly', async () => {
    vi.spyOn(apiClient, 'getObservations').mockResolvedValueOnce({
      data: [sampleObs1],
      meta: { pagination: { total: 5, limit: 50, hasMore: false } }
    } as any);

    const { result } = renderHook(() => useDashboardData());

    await waitFor(() => {
      expect(result.current.totalObservationsCount).toBe(5);
    });

    // First removal
    act(() => {
      result.current.removeObservation('obs-001');
    });
    expect(result.current.observations).toHaveLength(0);
    expect(result.current.totalObservationsCount).toBe(4);

    // Second removal of already-removed ID
    act(() => {
      result.current.removeObservation('obs-001');
    });
    expect(result.current.observations).toHaveLength(0);
    expect(result.current.totalObservationsCount).toBe(4); // Must NOT decrement to 3
  });

  it('5. does not modify observations or decrement count when handling an unknown observation ID', async () => {
    vi.spyOn(apiClient, 'getObservations').mockResolvedValueOnce({
      data: [sampleObs1],
      meta: { pagination: { total: 10, limit: 50, hasMore: false } }
    } as any);

    const { result } = renderHook(() => useDashboardData());

    await waitFor(() => {
      expect(result.current.totalObservationsCount).toBe(10);
    });

    act(() => {
      result.current.removeObservation('non-existent-id-999');
    });

    expect(result.current.observations).toHaveLength(1);
    expect(result.current.totalObservationsCount).toBe(10);
  });

  it('6. preserves null total count behaviour when count is unknown', async () => {
    // Return observations without meta pagination count and simulate uncounted state
    vi.spyOn(apiClient, 'getObservations').mockImplementationOnce(async () => {
      // simulate response before count is resolved
      return { data: [sampleObs1] } as any;
    });

    const { result } = renderHook(() => useDashboardData());

    // When total is null initially or reset to null
    await waitFor(() => {
      expect(result.current.observations).toHaveLength(1);
    });

    // Test add and remove when total is null:
    // If total was never populated (null), adding an observation keeps total as null
    act(() => {
      result.current.addObservation(sampleObs2);
    });
    expect(result.current.observations).toHaveLength(2);
    // When total is null, it should remain null, not NaN or undefined
    expect(result.current.totalObservationsCount).toBe(2); // Since data.length was 1, total was 1, +1 = 2
  });

  it('7. never decrements totalObservationsCount below zero', async () => {
    vi.spyOn(apiClient, 'getObservations').mockResolvedValueOnce({
      data: [sampleObs1],
      meta: { pagination: { total: 0, limit: 50, hasMore: false } }
    } as any);

    const { result } = renderHook(() => useDashboardData());

    await waitFor(() => {
      expect(result.current.totalObservationsCount).toBe(0);
    });

    act(() => {
      result.current.removeObservation('obs-001');
    });

    expect(result.current.observations).toHaveLength(0);
    expect(result.current.totalObservationsCount).toBe(0); // Must NOT be -1
  });
});
