import React, { useState } from 'react';
import {
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  RefreshCw,
  Clock,
  Eye,
  EyeOff,
  UserCheck
} from 'lucide-react';
import { apiClient, ApiClientError } from '../../api/client';
import type { AiInterpretationResponse, NugenReportedCondition } from '../../api/types';

interface AiEvidenceSummaryProps {
  description: string;
  observationId?: string | number;
  initialInterpretation?: AiInterpretationResponse | null;
  autoAnalyze?: boolean;
}

export const AiEvidenceSummary: React.FC<AiEvidenceSummaryProps> = ({
  description,
  observationId,
  initialInterpretation = null,
  autoAnalyze = false
}) => {
  const [data, setData] = useState<AiInterpretationResponse | null>(initialInterpretation);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState<boolean>(false);

  const analyze = async () => {
    if (!description || description.trim().length < 3) {
      setError('Description is too short for AI evidence extraction (minimum 3 characters required).');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await apiClient.interpretReport({
        description: description.trim(),
        observationId
      });
      setData(res.data);
    } catch (err: any) {
      if (err instanceof ApiClientError) {
        if (err.code === 'NUGEN_DISABLED') {
          setError('Nugen AI inference service is currently disabled in configuration.');
        } else if (err.code === 'NUGEN_CONFIG_ERROR') {
          setError('Nugen AI model credentials or model ID are not configured.');
        } else if (err.code === 'NUGEN_TIMEOUT') {
          setError('AI interpretation request timed out. Please try again.');
        } else if (err.code === 'NUGEN_RATE_LIMIT') {
          setError('AI rate limit reached. Please wait a moment before retrying.');
        } else if (err.code === 'VALIDATION_ERROR') {
          const detailStr = Array.isArray(err.details) && err.details.length > 0
            ? err.details.map((d: any) => d.path ? `${d.path}: ${d.message}` : d.message).join(', ')
            : '';
          setError(detailStr ? `Validation error (${detailStr})` : (err.message || 'Invalid request payload or parameters.'));
        } else if (err.code === 'INVALID_CONTENT_TYPE') {
          setError('Request error: Content-Type must be application/json.');
        } else {
          setError(err.message || 'AI evidence extraction failed.');
        }
      } else {
        setError('Network error: Unable to contact AI interpretation service.');
      }
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    if (autoAnalyze && !data && !loading && !error && description && description.trim().length >= 3) {
      analyze();
    }
  }, [autoAnalyze, description]);

  const getConditionBadge = (condition: NugenReportedCondition) => {
    switch (condition) {
      case 'flood':
        return {
          label: 'Reported Condition: Flooding',
          bg: 'rgba(239, 68, 68, 0.18)',
          color: '#f87171',
          border: '1px solid #ef4444',
          icon: <AlertTriangle size={13} color="#f87171" aria-hidden="true" />
        };
      case 'water_accumulation':
        return {
          label: 'Reported Condition: Water Accumulation',
          bg: 'rgba(245, 158, 11, 0.18)',
          color: '#fbbf24',
          border: '1px solid #f59e0b',
          icon: <AlertTriangle size={13} color="#fbbf24" aria-hidden="true" />
        };
      case 'no_flood':
        return {
          label: 'Reported Condition: No Flooding',
          bg: 'rgba(16, 185, 129, 0.18)',
          color: '#34d399',
          border: '1px solid #10b981',
          icon: <CheckCircle2 size={13} color="#34d399" aria-hidden="true" />
        };
      case 'uncertain':
      case 'not_applicable':
      default:
        return {
          label: `Reported Condition: ${condition.replace('_', ' ')}`,
          bg: 'rgba(148, 163, 184, 0.15)',
          color: '#cbd5e1',
          border: '1px solid #64748b',
          icon: <HelpCircle size={13} color="#cbd5e1" aria-hidden="true" />
        };
    }
  };

  return (
    <div
      className="ai-evidence-summary-container"
      style={{
        backgroundColor: 'var(--color-surface-elevated, #1e293b)',
        border: '1px solid var(--color-border, rgba(255, 255, 255, 0.08))',
        borderRadius: 'var(--radius-md, 8px)',
        padding: '0.875rem 1rem',
        marginTop: '0.75rem',
        color: 'var(--color-text-primary, #f8fafc)',
        fontSize: '0.8125rem'
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '0.625rem',
          flexWrap: 'wrap',
          gap: '0.5rem'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <Sparkles size={16} color="var(--color-primary-blue, #38bdf8)" aria-hidden="true" />
          <span style={{ fontWeight: 700, fontSize: '0.875rem', letterSpacing: '0.01em' }}>
            AI Evidence Summary
          </span>
          <span
            style={{
              fontSize: '0.6875rem',
              fontWeight: 600,
              padding: '1px 6px',
              borderRadius: '4px',
              backgroundColor: 'rgba(56, 189, 248, 0.15)',
              color: 'var(--color-primary-blue, #38bdf8)',
              border: '1px solid rgba(56, 189, 248, 0.3)'
            }}
          >
            Nugen Intelligence
          </span>
        </div>

        {!data && !loading && (
          <button
            type="button"
            onClick={analyze}
            className="btn btn-sm"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              backgroundColor: 'rgba(56, 189, 248, 0.15)',
              color: '#38bdf8',
              border: '1px solid #38bdf8',
              borderRadius: '4px',
              padding: '3px 9px',
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            <Sparkles size={12} />
            <span>Analyze with AI</span>
          </button>
        )}
      </div>

      {/* Loading State */}
      {loading && (
        <div
          style={{
            padding: '1rem',
            textAlign: 'center',
            color: 'var(--color-text-muted, #94a3b8)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.5rem'
          }}
        >
          <RefreshCw size={18} className="spin" color="var(--color-primary-blue, #38bdf8)" />
          <span>Interpreting citizen report with Nugen AI model...</span>
        </div>
      )}

      {/* Error State */}
      {error && !loading && (
        <div
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid #ef4444',
            borderRadius: '6px',
            padding: '0.625rem 0.75rem',
            color: '#fca5a5',
            fontSize: '0.78rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.5rem',
            marginBottom: '0.5rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <AlertTriangle size={14} color="#fca5a5" style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={analyze}
            style={{
              background: 'none',
              border: '1px solid #fca5a5',
              borderRadius: '4px',
              color: '#fca5a5',
              padding: '2px 8px',
              cursor: 'pointer',
              fontSize: '0.72rem',
              fontWeight: 600
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* Active Interpretation Display */}
      {data && !loading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {/* Condition Badge & Review Alert */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            {(() => {
              const badge = getConditionBadge(data.interpretation.reported_condition);
              return (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    padding: '2px 8px',
                    borderRadius: '4px',
                    backgroundColor: badge.bg,
                    color: badge.color,
                    border: badge.border,
                    fontWeight: 700,
                    fontSize: '0.72rem',
                    textTransform: 'uppercase'
                  }}
                >
                  {badge.icon}
                  <span>{badge.label}</span>
                </span>
              );
            })()}

            {data.interpretation.requires_human_review && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  padding: '2px 8px',
                  borderRadius: '4px',
                  backgroundColor: 'rgba(245, 158, 11, 0.15)',
                  color: '#fbbf24',
                  border: '1px solid #f59e0b',
                  fontWeight: 600,
                  fontSize: '0.72rem'
                }}
              >
                <UserCheck size={12} color="#fbbf24" />
                <span>Human Review Recommended</span>
              </span>
            )}

            {data.latencyMs > 0 && (
              <span style={{ fontSize: '0.7rem', color: 'var(--color-text-muted, #64748b)', marginLeft: 'auto' }}>
                {data.latencyMs} ms &bull; Model: <code>{data.modelId}</code>
              </span>
            )}
          </div>

          {/* Structured Summary */}
          <div
            style={{
              backgroundColor: 'rgba(0, 0, 0, 0.25)',
              padding: '0.625rem 0.75rem',
              borderRadius: '6px',
              border: '1px solid rgba(255, 255, 255, 0.05)',
              lineHeight: 1.45
            }}
          >
            <div style={{ fontWeight: 600, color: 'var(--color-text-secondary, #94a3b8)', fontSize: '0.72rem', marginBottom: '2px' }}>
              Extracted Observation Fact:
            </div>
            <div style={{ color: 'var(--color-text-primary, #f8fafc)' }}>
              {data.interpretation.summary}
            </div>

            {data.interpretation.reported_impact && (
              <div style={{ marginTop: '0.35rem', paddingTop: '0.35rem', borderTop: '1px solid rgba(255, 255, 255, 0.05)' }}>
                <span style={{ fontWeight: 600, color: 'var(--color-text-secondary, #94a3b8)', fontSize: '0.72rem' }}>
                  Reported Impact:{' '}
                </span>
                <span style={{ color: '#e2e8f0' }}>{data.interpretation.reported_impact}</span>
              </div>
            )}

            {data.interpretation.reported_time && (
              <div style={{ marginTop: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem', color: 'var(--color-text-muted, #94a3b8)' }}>
                <Clock size={11} />
                <span>Timeframe: {data.interpretation.reported_time}</span>
              </div>
            )}
          </div>

          {/* Missing Information Items */}
          {data.interpretation.missing_information && data.interpretation.missing_information.length > 0 && (
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted, #94a3b8)', padding: '0.25rem 0.5rem' }}>
              <span style={{ fontWeight: 600, color: '#fbbf24' }}>Missing / Unspecified Details:</span>
              <ul style={{ margin: '0.25rem 0 0 1.25rem', padding: 0 }}>
                {data.interpretation.missing_information.map((item, idx) => (
                  <li key={idx} style={{ marginBottom: '1px' }}>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Original Text Toggle */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.25rem' }}>
            <button
              type="button"
              onClick={() => setShowOriginal(!showOriginal)}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--color-primary-blue, #38bdf8)',
                cursor: 'pointer',
                fontSize: '0.72rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: 0
              }}
            >
              {showOriginal ? <EyeOff size={12} /> : <Eye size={12} />}
              <span>{showOriginal ? 'Hide original citizen text' : 'View original citizen text'}</span>
            </button>

            <button
              type="button"
              onClick={analyze}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--color-text-muted, #64748b)',
                cursor: 'pointer',
                fontSize: '0.72rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem'
              }}
              title="Re-run AI extraction"
            >
              <RefreshCw size={11} />
              <span>Re-analyze</span>
            </button>
          </div>

          {showOriginal && (
            <div
              style={{
                backgroundColor: 'rgba(0, 0, 0, 0.4)',
                border: '1px dashed var(--color-border, rgba(255, 255, 255, 0.1))',
                borderRadius: '4px',
                padding: '0.5rem 0.75rem',
                fontSize: '0.75rem',
                color: 'var(--color-text-secondary, #cbd5e1)',
                fontStyle: 'italic'
              }}
            >
              "{description}"
            </div>
          )}

          {/* Mandatory Epistemic Safety Disclaimer */}
          <div
            style={{
              fontSize: '0.6875rem',
              color: 'var(--color-text-muted, #64748b)',
              borderTop: '1px solid rgba(255, 255, 255, 0.06)',
              paddingTop: '0.35rem',
              marginTop: '0.2rem',
              lineHeight: 1.35
            }}
          >
            <strong>Epistemic Notice:</strong> {data.disclaimer}
          </div>
        </div>
      )}
    </div>
  );
};

export default AiEvidenceSummary;

