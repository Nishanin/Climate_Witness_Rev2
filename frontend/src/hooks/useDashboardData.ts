import { useState, useEffect, useCallback, useRef } from 'react';
import { apiClient } from '../api/client';
import type {
  HealthResponse,
  ReadinessResponse,
  StudyArea,
  StudyAreaGeoJsonResponse,
  SpatialUnitsGeoJsonResponse,
  RainfallRecord,
  RainfallMeta,
  RainfallGeoJsonResponse,
  ObservationRecord,
  HazardAssessmentGeoJsonResponse
} from '../api/types';

export interface IntervalBounds {
  from: string;
  to: string;
  labelUtc: string;
  labelIst: string;
}

export function getIntervalBounds(dateStr: string, slotIndex: number): IntervalBounds {
  const totalMinutes = Math.max(0, Math.min(47, slotIndex)) * 30;
  const startHours = Math.floor(totalMinutes / 60);
  const startMins = totalMinutes % 60;
  const endHours = Math.floor((totalMinutes + 29) / 60);
  const endMins = (totalMinutes + 29) % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  const from = `${dateStr}T${pad(startHours)}:${pad(startMins)}:00.000Z`;
  const to = `${dateStr}T${pad(endHours)}:${pad(endMins)}:59.999Z`;

  const d = new Date(from);
  // IST is UTC + 5:30
  const istDate = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  const istHours = istDate.getUTCHours();
  const istMins = istDate.getUTCMinutes();
  const istEndHours = Math.floor((istHours * 60 + istMins + 29) / 60) % 24;
  const istEndMins = (istHours * 60 + istMins + 29) % 60;

  return {
    from,
    to,
    labelUtc: `${pad(startHours)}:${pad(startMins)} – ${pad(endHours)}:${pad(endMins)} UTC`,
    labelIst: `${pad(istHours)}:${pad(istMins)} – ${pad(istEndHours)}:${pad(istEndMins)} IST`
  };
}

export interface DashboardDataState {
  health: HealthResponse | null;
  readiness: ReadinessResponse | null;
  studyArea: StudyArea | null;
  boundaryGeoJson: StudyAreaGeoJsonResponse | null;
  spatialUnitsGeoJson: SpatialUnitsGeoJsonResponse | null;
  rainfallRecords: RainfallRecord[];
  rainfallMeta: RainfallMeta | null;
  rainfallGeoJson: RainfallGeoJsonResponse | null;
  loading: boolean;
  rainfallLoading: boolean;
  healthError: string | null;
  readinessError: string | null;
  studyAreaError: string | null;
  rainfallError: string | null;
  refresh: () => Promise<void>;

  // Citizen Ground Observations (Milestone 3A)
  observations: ObservationRecord[];
  totalObservationsCount?: number | null;
  observationsLoading: boolean;
  observationsError: string | null;
  addObservation: (newObs: ObservationRecord) => void;
  removeObservation: (id: string) => void;
  focusedLocation: [number, number] | null;
  setFocusedLocation: (loc: [number, number] | null) => void;
  isReportModalOpen: boolean;
  openReportModal: () => void;
  closeReportModal: () => void;

  // Unsafe-Area Assessments (Milestone 4)
  hazardAssessmentsGeoJson: HazardAssessmentGeoJsonResponse | null;
  hazardLoading: boolean;
  hazardError: string | null;
  fetchHazardAssessments: () => Promise<void>;

  // Time & Origin Navigation Controls
  selectedOrigin: 'historical' | 'synthetic';
  selectedDate: string;
  selectedSlotIndex: number;
  selectedIntervalFrom: string;
  selectedIntervalTo: string;
  selectedIntervalLabelUtc: string;
  selectedIntervalLabelIst: string;
  isPlaying: boolean;
  setSelectedOrigin: (origin: 'historical' | 'synthetic') => void;
  setSelectedDate: (date: string) => void;
  setSelectedSlotIndex: (slot: number) => void;
  nextSlot: () => void;
  prevSlot: () => void;
  togglePlay: () => void;
}

export function useDashboardData(): DashboardDataState {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [readiness, setReadiness] = useState<ReadinessResponse | null>(null);
  const [studyArea, setStudyArea] = useState<StudyArea | null>(null);
  const [boundaryGeoJson, setBoundaryGeoJson] = useState<StudyAreaGeoJsonResponse | null>(null);
  const [spatialUnitsGeoJson, setSpatialUnitsGeoJson] = useState<SpatialUnitsGeoJsonResponse | null>(null);
  const [rainfallRecords, setRainfallRecords] = useState<RainfallRecord[]>([]);
  const [rainfallMeta, setRainfallMeta] = useState<RainfallMeta | null>(null);
  const [rainfallGeoJson, setRainfallGeoJson] = useState<RainfallGeoJsonResponse | null>(null);

  // Citizen observations state (unified items and total count for atomic updates)
  const [obsState, setObsState] = useState<{
    items: ObservationRecord[];
    total: number | null;
  }>({
    items: [],
    total: null
  });
  const [observationsLoading, setObservationsLoading] = useState<boolean>(false);
  const [observationsError, setObservationsError] = useState<string | null>(null);
  const [isReportModalOpen, setIsReportModalOpen] = useState<boolean>(false);
  const [focusedLocation, setFocusedLocation] = useState<[number, number] | null>(null);

  // Milestone 4: Unsafe Area Assessments state
  const [hazardAssessmentsGeoJson, setHazardAssessmentsGeoJson] = useState<HazardAssessmentGeoJsonResponse | null>(null);
  const [hazardLoading, setHazardLoading] = useState<boolean>(false);
  const [hazardError, setHazardError] = useState<string | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [rainfallLoading, setRainfallLoading] = useState<boolean>(false);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [readinessError, setReadinessError] = useState<string | null>(null);
  const [studyAreaError, setStudyAreaError] = useState<string | null>(null);
  const [rainfallError, setRainfallError] = useState<string | null>(null);

  // Time Navigation State
  const [selectedOrigin, setSelectedOrigin] = useState<'historical' | 'synthetic'>('historical');
  const [selectedDate, setSelectedDate] = useState<string>('2024-07-25');
  // Slot 20 corresponds to 10:00–10:30 UTC on July 25 (monsoon peak event)
  const [selectedSlotIndex, setSelectedSlotIndex] = useState<number>(20);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Derived current interval bounds
  const intervalBounds = getIntervalBounds(selectedDate, selectedSlotIndex);

  // Keep a ref to interval timer
  const playTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // 1. Fetch Static / Core Metadata (Health, Readiness, Study Area, Spatial Units)
  const fetchCoreMetadata = useCallback(async () => {
    try {
      const h = await apiClient.getHealth();
      setHealth(h);
      setHealthError(null);
    } catch (err: any) {
      setHealth(null);
      setHealthError(err.message || 'Health probe failed');
    }

    try {
      const r = await apiClient.getReadiness();
      setReadiness(r);
      setReadinessError(null);
    } catch (err: any) {
      if (err.details && (err.details.status === 'unhealthy' || err.details.dependencies)) {
        setReadiness(err.details as ReadinessResponse);
        const dbMsg = err.details.dependencies?.database?.message || 'Database connection unavailable';
        setReadinessError(dbMsg);
      } else {
        setReadiness(null);
        setReadinessError(err.message || 'Readiness probe failed');
      }
    }

    let activeStudyAreaId = 'PMC_Pune';
    try {
      const [areasList, areasGeoJson] = await Promise.all([
        apiClient.getStudyAreas({ active: true }),
        apiClient.getStudyAreasGeoJson({ active: true })
      ]);

      const foundArea = areasList.data.find((sa) => sa.name === 'PMC_Pune') || areasList.data[0] || null;
      setStudyArea(foundArea);
      setBoundaryGeoJson(areasGeoJson);
      setStudyAreaError(null);

      if (foundArea) {
        activeStudyAreaId = foundArea.name || foundArea.id;
      }
    } catch (err: any) {
      setStudyArea(null);
      setBoundaryGeoJson(null);
      setStudyAreaError(err.message || 'Failed to load study area');
    }

    try {
      const unitsGeo = await apiClient.getSpatialUnitsGeoJson(activeStudyAreaId, { limit: 1200 });
      setSpatialUnitsGeoJson(unitsGeo);
    } catch (err: any) {
      setSpatialUnitsGeoJson(null);
      console.warn('Could not load spatial units GeoJSON:', err);
    }
  }, []);

  // 2. Fetch Rainfall Data based on current origin, date, and interval
  const fetchRainfallData = useCallback(async (isInitial = false) => {
    if (!isInitial) {
      setRainfallLoading(true);
    }

    try {
      if (selectedOrigin === 'historical') {
        const bounds = getIntervalBounds(selectedDate, selectedSlotIndex);
        const [rfJson, rfGeo] = await Promise.all([
          apiClient.getRainfall({
            origin: 'historical',
            from: bounds.from,
            to: bounds.to,
            limit: 50
          }),
          apiClient.getRainfallGeoJson({
            origin: 'historical',
            from: bounds.from,
            to: bounds.to,
            limit: 50
          })
        ]);

        setRainfallRecords(rfJson.data || []);
        setRainfallMeta(rfJson.meta || null);
        setRainfallGeoJson(rfGeo);
        setRainfallError(null);
      } else {
        // Synthetic test fixture mode
        const [rfJson, rfGeo] = await Promise.all([
          apiClient.getRainfall({ origin: 'synthetic', limit: 50 }),
          apiClient.getRainfallGeoJson({ origin: 'synthetic', limit: 50 })
        ]);

        setRainfallRecords(rfJson.data || []);
        setRainfallMeta(rfJson.meta || null);
        setRainfallGeoJson(rfGeo);
        setRainfallError(null);
      }
    } catch (err: any) {
      setRainfallRecords([]);
      setRainfallMeta(null);
      setRainfallGeoJson(null);
      setRainfallError(err.message || 'Failed to load rainfall measurements');
    } finally {
      setRainfallLoading(false);
      if (isInitial) {
        setLoading(false);
      }
    }
  }, [selectedOrigin, selectedDate, selectedSlotIndex]);

  // 3. Fetch Citizen Ground Observations (Milestone 3A)
  const fetchObservations = useCallback(async () => {
    setObservationsLoading(true);
    try {
      const res = await apiClient.getObservations({ limit: 50 });
      if ('data' in res && Array.isArray(res.data)) {
        const total = (res as any).meta?.pagination?.total ?? res.data.length;
        setObsState({
          items: res.data,
          total
        });
      }
      setObservationsError(null);
    } catch (err: any) {
      console.warn('Could not fetch observations:', err);
      setObservationsError(err.message || 'Failed to fetch observations');
    } finally {
      setObservationsLoading(false);
    }
  }, []);

  // 4. Fetch Unsafe-Area Assessments (Milestone 4)
  const fetchHazardAssessments = useCallback(async () => {
    setHazardLoading(true);
    try {
      const res = await apiClient.getHazardAssessmentsGeoJson('1');
      setHazardAssessmentsGeoJson(res);
      setHazardError(null);
    } catch (err: any) {
      console.warn('Could not fetch hazard assessments:', err);
      setHazardError(err.message || 'Failed to load unsafe area assessments');
    } finally {
      setHazardLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    let isMounted = true;
    (async () => {
      setLoading(true);
      await fetchCoreMetadata();
      if (isMounted) {
        await Promise.all([
          fetchRainfallData(true),
          fetchObservations(),
          fetchHazardAssessments()
        ]);
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [fetchCoreMetadata, fetchRainfallData, fetchObservations, fetchHazardAssessments]);

  // Re-fetch rainfall when origin, date, or slot index changes
  useEffect(() => {
    // Avoid running on initial mount when loading is already true
    if (!loading) {
      fetchRainfallData(false);
    }
  }, [selectedOrigin, selectedDate, selectedSlotIndex, loading, fetchRainfallData]);

  // Automated timeline playback
  useEffect(() => {
    if (isPlaying) {
      playTimerRef.current = setInterval(() => {
        setSelectedSlotIndex((prev) => (prev >= 47 ? 0 : prev + 1));
      }, 1800);
    } else if (playTimerRef.current) {
      clearInterval(playTimerRef.current);
      playTimerRef.current = null;
    }

    return () => {
      if (playTimerRef.current) {
        clearInterval(playTimerRef.current);
      }
    };
  }, [isPlaying]);

  const nextSlot = useCallback(() => {
    setSelectedSlotIndex((prev) => Math.min(47, prev + 1));
  }, []);

  const prevSlot = useCallback(() => {
    setSelectedSlotIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const togglePlay = useCallback(() => {
    setIsPlaying((prev) => !prev);
  }, []);

  // Append a newly submitted observation immediately to local state and center map on it
  const addObservation = useCallback((newObs: ObservationRecord) => {
    setObsState((prev) => {
      // Avoid duplicate if already present (idempotent submission safety)
      if (prev.items.some((o) => o.id === newObs.id)) {
        return prev;
      }
      return {
        items: [newObs, ...prev.items],
        total: prev.total !== null ? prev.total + 1 : null
      };
    });
    setFocusedLocation([newObs.location.latitude, newObs.location.longitude]);
  }, []);

  const removeObservation = useCallback((id: string) => {
    setObsState((prev) => {
      // Only decrement and filter if ID is actually present
      const exists = prev.items.some((o) => o.id === id);
      if (!exists) {
        return prev;
      }
      return {
        items: prev.items.filter((o) => o.id !== id),
        total: prev.total !== null && prev.total > 0 ? prev.total - 1 : prev.total
      };
    });
  }, []);

  const openReportModal = useCallback(() => {
    setIsReportModalOpen(true);
  }, []);

  const closeReportModal = useCallback(() => {
    setIsReportModalOpen(false);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    await Promise.all([
      fetchCoreMetadata(),
      fetchRainfallData(false),
      fetchObservations(),
      fetchHazardAssessments()
    ]);
    setLoading(false);
  }, [fetchCoreMetadata, fetchRainfallData, fetchObservations, fetchHazardAssessments]);

  return {
    health,
    readiness,
    studyArea,
    boundaryGeoJson,
    spatialUnitsGeoJson,
    rainfallRecords,
    rainfallMeta,
    rainfallGeoJson,
    loading,
    rainfallLoading,
    healthError,
    readinessError,
    studyAreaError,
    rainfallError,
    refresh,

    // Citizen Ground Observations (Milestone 3A)
    observations: obsState.items,
    totalObservationsCount: obsState.total,
    observationsLoading,
    observationsError,
    addObservation,
    removeObservation,
    focusedLocation,
    setFocusedLocation,
    isReportModalOpen,
    openReportModal,
    closeReportModal,

    // Unsafe-Area Assessments (Milestone 4)
    hazardAssessmentsGeoJson,
    hazardLoading,
    hazardError,
    fetchHazardAssessments,

    selectedOrigin,
    selectedDate,
    selectedSlotIndex,
    selectedIntervalFrom: intervalBounds.from,
    selectedIntervalTo: intervalBounds.to,
    selectedIntervalLabelUtc: intervalBounds.labelUtc,
    selectedIntervalLabelIst: intervalBounds.labelIst,
    isPlaying,
    setSelectedOrigin,
    setSelectedDate,
    setSelectedSlotIndex,
    nextSlot,
    prevSlot,
    togglePlay
  };
}
