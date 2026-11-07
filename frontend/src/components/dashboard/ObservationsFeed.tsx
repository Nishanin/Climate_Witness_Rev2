import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '../common/Card';
import { apiClient, isObservationMockActive } from '../../api/client';
import type { ObservationItem } from '../../api/types';
import { List, RefreshCw, AlertCircle, MapPin, Clock } from 'lucide-react';
import { AiEvidenceSummary } from './AiEvidenceSummary';

interface ObservationsFeedProps {
  lastUpdated?: string;
  refreshTrigger?: number;
}

export const ObservationsFeed: React.FC<ObservationsFeedProps> = ({ refreshTrigger = 0 }) => {
  const [observations, setObservations] = useState<ObservationItem[]>([]);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchObservations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listObservations({ limit: 10 });
      setObservations(res.data || []);
      const authoritativeTotal = res.meta?.pagination?.total ?? res.data?.length ?? 0;
      setTotalCount(authoritativeTotal);
    } catch {
      setError('Community reports are temporarily unavailable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchObservations();
  }, [fetchObservations, refreshTrigger]);

  const getHeaderCount = () => {
    if (loading && observations.length === 0) return '(retrieving reports...)';
    if (error && observations.length === 0) return '(unavailable)';
    const count = totalCount !== null ? totalCount : observations.length;
    if (error && count > 0) return `(${count} cached)`;
    if (count === 0) return '(0 submitted)';
    return `(${count} on file)`;
  };

  return (
    <Card
      id="observations-feed-card"
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span>Recent Community Reports</span>
          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
            {getHeaderCount()}
          </span>
          {isObservationMockActive() && (
            <span
              style={{
                fontSize: '0.65rem',
                padding: '1px 5px',
                borderRadius: '4px',
                backgroundColor: 'rgba(245, 158, 11, 0.15)',
                color: '#FCD34D',
                border: '1px solid rgba(245, 158, 11, 0.3)',
                fontWeight: 600
              }}
            >
              Demo Fixture
            </span>
          )}
        </div>
      }
      subtitle="Latest verified observations submitted by citizens across Pune"
      headerAction={
        <button
          onClick={fetchObservations}
          disabled={loading}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            padding: '0.35rem 0.65rem',
            fontSize: '0.8rem',
            border: '1px solid var(--color-border)',
            borderRadius: '4px',
            backgroundColor: 'var(--color-surface-elevated)',
            color: 'var(--color-text-primary)',
            cursor: loading ? 'not-allowed' : 'pointer'
          }}
          title="Refresh community reports"
        >
          <RefreshCw size={13} className={loading ? 'spin' : ''} />
          <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
        </button>
      }
    >
      {/* Partial failure notice when older data is cached */}
      {error && observations.length > 0 && (
        <div style={{ padding: '0.5rem 0.75rem', backgroundColor: 'rgba(245, 158, 11, 0.15)', border: '1px solid #F59E0B', borderRadius: '6px', color: '#FCD34D', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.78rem' }}>
          <span>Displaying previously retrieved reports. Live update temporarily unavailable.</span>
          <button
            type="button"
            onClick={fetchObservations}
            style={{ background: 'none', border: '1px solid #FCD34D', borderRadius: '4px', color: '#FCD34D', padding: '2px 8px', cursor: 'pointer', fontSize: '0.72rem' }}
          >
            Retry
          </button>
        </div>
      )}

      {/* 1. Loading State */}
      {loading && observations.length === 0 ? (
        <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>
          <RefreshCw size={24} className="spin" style={{ margin: '0 auto 0.75rem auto', color: '#06B6D4' }} />
          <div style={{ fontWeight: 600, color: 'var(--color-text-primary)' }}>Retrieving community reports...</div>
          <div style={{ fontSize: '0.8rem', marginTop: '0.25rem' }}>Querying recent citizen observations in Pune</div>
        </div>
      ) : error && observations.length === 0 ? (
        /* 2. API Unavailable State (Never show empty state when API failed) */
        <div style={{ padding: '2rem 1rem', textAlign: 'center', backgroundColor: 'var(--color-surface-elevated)', borderRadius: '8px', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
          <AlertCircle size={28} style={{ margin: '0 auto 0.5rem auto', color: '#EF4444' }} />
          <div style={{ fontWeight: 600, color: '#FCA5A5', fontSize: '0.9rem' }}>
            Community reports are temporarily unavailable. Please retry.
          </div>
          <div style={{ fontSize: '0.8rem', marginTop: '0.35rem', color: 'var(--color-text-secondary)', marginBottom: '1rem' }}>
            The local observation database service could not be reached.
          </div>
          <button
            type="button"
            onClick={fetchObservations}
            style={{
              padding: '0.4rem 1rem',
              borderRadius: '4px',
              backgroundColor: '#0284C7',
              color: '#FFFFFF',
              border: 'none',
              fontWeight: 600,
              fontSize: '0.8rem',
              cursor: 'pointer'
            }}
          >
            Retry Fetch
          </button>
        </div>
      ) : observations.length === 0 ? (
        /* 3. Loaded Empty State (Fetch succeeded, 0 reports on file) */
        <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--color-text-muted)', backgroundColor: 'var(--color-surface-elevated)', borderRadius: '8px' }}>
          <List size={28} style={{ margin: '0 auto 0.5rem auto', color: '#64748B' }} />
          <div style={{ fontWeight: 600, color: 'var(--color-text-primary)', fontSize: '0.9rem' }}>
            No community reports have been submitted yet.
          </div>
          <div style={{ fontSize: '0.8rem', marginTop: '0.35rem', color: 'var(--color-text-secondary)' }}>
            Use the form to submit the first localized observation in your area.
          </div>
        </div>
      ) : (
        /* 4. Loaded with reports */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
          {observations.map((obs) => (
            <div
              key={obs.id}
              style={{
                padding: '0.75rem 0.875rem',
                backgroundColor: 'var(--color-surface-elevated)',
                borderRadius: '6px',
                border: '1px solid var(--color-border)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 600, color: 'var(--color-text-primary)', fontSize: '0.85rem', textTransform: 'uppercase' }}>
                  {obs.observationType.replace('_', ' ')}
                </span>
                <span
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: '4px',
                    backgroundColor: obs.reportedSeverity === 'high' || obs.reportedSeverity === 'critical' ? 'rgba(239, 68, 68, 0.2)' : 'rgba(56, 189, 248, 0.15)',
                    color: obs.reportedSeverity === 'high' || obs.reportedSeverity === 'critical' ? '#FCA5A5' : '#7DD3FC'
                  }}
                >
                  Severity: {obs.reportedSeverity || 'Normal'}
                </span>
              </div>

              <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.4 }}>
                {obs.description || 'Community observation report.'}
              </p>

              {obs.description && obs.description.trim().length >= 3 && (
                <AiEvidenceSummary description={obs.description} observationId={obs.id} />
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', fontSize: '0.72rem', color: 'var(--color-text-muted)', paddingTop: '0.25rem' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                  <MapPin size={11} color="#06B6D4" />
                  <span>{obs.location.latitude.toFixed(3)}°N, {obs.location.longitude.toFixed(3)}°E</span>
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                  <Clock size={11} />
                  <span>{new Date(obs.observedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};

export default ObservationsFeed;
