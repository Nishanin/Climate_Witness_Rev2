import React from 'react';
import { X, ShieldAlert, CloudRain, MapPin, Radio, AlertTriangle } from 'lucide-react';

interface AboutDataModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AboutDataModal: React.FC<AboutDataModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(11, 19, 43, 0.85)',
        backdropFilter: 'blur(6px)',
        zIndex: 2000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem'
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-data-title"
    >
      <div
        style={{
          backgroundColor: '#1C2541',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          borderRadius: '12px',
          maxWidth: '680px',
          width: '100%',
          maxHeight: '90vh',
          overflowY: 'auto',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)',
          color: '#F8FAFC'
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '1.25rem 1.5rem',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                backgroundColor: 'rgba(6, 182, 212, 0.15)',
                color: '#06B6D4',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <ShieldAlert size={18} />
            </div>
            <div>
              <h2 id="about-data-title" style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0, color: '#F8FAFC' }}>
                About CLIMORA Data & Scientific Boundaries
              </h2>
              <div style={{ fontSize: '0.75rem', color: '#94A3B8' }}>
                Understanding data sources, measurement scale, and system limitations
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: '#94A3B8',
              cursor: 'pointer',
              padding: '0.25rem',
              borderRadius: '4px'
            }}
            aria-label="Close dialog"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content Body */}
        <div style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Item 1: Study Area */}
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
            <MapPin size={18} color="#06B6D4" style={{ marginTop: '2px', flexShrink: 0 }} />
            <div>
              <strong style={{ display: 'block', fontSize: '0.9rem', color: '#F8FAFC', marginBottom: '2px' }}>
                1. Study Area Coverage: Pune Municipal Corporation (PMC)
              </strong>
              <p style={{ fontSize: '0.8125rem', color: '#94A3B8', lineHeight: 1.5 }}>
                Current spatial mapping focuses on the established 15-ward municipal core (~251 km²).
                Outer peripheral areas and recent statutory expansions are being integrated as updated administrative cadastral boundaries become available.
              </p>
            </div>
          </div>

          {/* Item 2: Satellite Rainfall vs Street Flooding */}
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
            <CloudRain size={18} color="#38BDF8" style={{ marginTop: '2px', flexShrink: 0 }} />
            <div>
              <strong style={{ display: 'block', fontSize: '0.9rem', color: '#F8FAFC', marginBottom: '2px' }}>
                2. Satellite Rainfall Scale vs Street-Level Flood Depth
              </strong>
              <p style={{ fontSize: '0.8125rem', color: '#94A3B8', lineHeight: 1.5 }}>
                NASA GPM IMERG satellite precipitation estimates regional rainfall rates at approximately 10 km × 10 km resolution.
                While 500m spatial cells are used to index municipal data, satellite rain is a regional volumetric estimate and does NOT measure street-level water depth, drainage capacity, or localized puddles.
              </p>
            </div>
          </div>

          {/* Item 3: Live Weather Telemetry */}
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
            <Radio size={18} color="#10B981" style={{ marginTop: '2px', flexShrink: 0 }} />
            <div>
              <strong style={{ display: 'block', fontSize: '0.9rem', color: '#F8FAFC', marginBottom: '2px' }}>
                3. Live Weather & 7-Day Forecasts
              </strong>
              <p style={{ fontSize: '0.8125rem', color: '#94A3B8', lineHeight: 1.5 }}>
                Current weather conditions, temperature, humidity, and forecasts are supplied by Open-Meteo under the open CC-BY 4.0 license, using verified numerical weather prediction models updated at 15-minute intervals.
              </p>
            </div>
          </div>

          {/* Item 4: Citizen Ground Reports */}
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
            <AlertTriangle size={18} color="#F59E0B" style={{ marginTop: '2px', flexShrink: 0 }} />
            <div>
              <strong style={{ display: 'block', fontSize: '0.9rem', color: '#F8FAFC', marginBottom: '2px' }}>
                4. Citizen Ground Reports Are Evidence Signals
              </strong>
              <p style={{ fontSize: '0.8125rem', color: '#94A3B8', lineHeight: 1.5 }}>
                Crowdsourced reports submitted by citizens provide valuable localized ground truth, but remain observational signals until corroborated by physical sensor networks or municipal inspection.
              </p>
            </div>
          </div>

          {/* Item 5: Emergency Notice */}
          <div
            style={{
              padding: '0.875rem 1rem',
              backgroundColor: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              borderRadius: '8px',
              color: '#FCA5A5',
              fontSize: '0.8125rem',
              lineHeight: 1.5
            }}
          >
            <strong>Emergency Advisory:</strong> CLIMORA is an informational and research climate-intelligence prototype.
            In case of active flooding, civic hazard, or life-safety emergency, always contact the Pune Municipal Corporation Disaster Management Control Room at <strong>020-25501269</strong> or emergency line <strong>1077</strong>.
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '1rem 1.5rem',
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            justifyContent: 'flex-end'
          }}
        >
          <button
            onClick={onClose}
            style={{
              padding: '0.5rem 1.25rem',
              backgroundColor: 'rgba(255, 255, 255, 0.1)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              borderRadius: '6px',
              color: '#F8FAFC',
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            Understood
          </button>
        </div>
      </div>
    </div>
  );
};

