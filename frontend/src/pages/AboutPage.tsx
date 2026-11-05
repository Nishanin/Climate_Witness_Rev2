import React from 'react';
import {
  Info,
  Compass,
  CloudRain,
  Users,
  AlertTriangle
} from 'lucide-react';

export const AboutPage: React.FC = () => {
  return (
    <div style={{ maxWidth: '960px', margin: '0 auto', padding: '1.5rem 1rem', display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      {/* Header */}
      <div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', fontWeight: 600, color: '#06B6D4', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.25rem' }}>
          <Info size={14} />
          <span>Platform Mission & Governance</span>
        </div>
        <h2 style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--color-text-primary)', margin: 0 }}>
          About CLIMORA
        </h2>
        <p style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)', marginTop: '0.35rem', margin: 0, lineHeight: 1.5 }}>
          Pune's civic climate-intelligence platform connecting satellite precipitation archives, real-time meteorological models, and community ground reports into an open evidence network.
        </p>
      </div>

      {/* 1. Core Mission */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.25rem' }}>
        <div style={{ padding: '1.25rem', borderRadius: '10px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={{ width: '36px', height: '36px', borderRadius: '8px', backgroundColor: 'rgba(6, 182, 212, 0.12)', color: '#06B6D4', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Compass size={20} />
          </div>
          <h3 style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
            What CLIMORA Does
          </h3>
          <p style={{ fontSize: '0.825rem', color: 'var(--color-text-secondary)', lineHeight: 1.5, margin: 0 }}>
            CLIMORA provides a unified, transparent view of urban environmental conditions for the Pune Municipal Corporation (PMC). It brings together satellite-measured rainfall, live atmospheric conditions, and crowd-sourced citizen reports to foster community resilience during extreme monsoon events.
          </p>
        </div>

        <div style={{ padding: '1.25rem', borderRadius: '10px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={{ width: '36px', height: '36px', borderRadius: '8px', backgroundColor: 'rgba(56, 189, 248, 0.12)', color: '#38BDF8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CloudRain size={20} />
          </div>
          <h3 style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
            Why Combine Multiple Sources?
          </h3>
          <p style={{ fontSize: '0.825rem', color: 'var(--color-text-secondary)', lineHeight: 1.5, margin: 0 }}>
            No single sensor can capture urban flood risk alone. Satellites see regional storm systems from orbit; weather models provide predictive outlooks; and citizens observe street-level water depths and blocked roads that satellites cannot resolve.
          </p>
        </div>

        <div style={{ padding: '1.25rem', borderRadius: '10px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={{ width: '36px', height: '36px', borderRadius: '8px', backgroundColor: 'rgba(16, 185, 129, 0.12)', color: '#10B981', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Users size={20} />
          </div>
          <h3 style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
            Citizen Participation
          </h3>
          <p style={{ fontSize: '0.825rem', color: 'var(--color-text-secondary)', lineHeight: 1.5, margin: 0 }}>
            Any resident in Pune can report standing water or localized road hazards with photos using the Report Incident page. Submissions are checked for structural quality and stripped of private metadata to safeguard reporter privacy.
          </p>
        </div>
      </section>

      {/* 2. Historical vs Live Data */}
      <section style={{ padding: '1.5rem', borderRadius: '10px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <h3 style={{ fontSize: '1.15rem', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
          Understanding Live vs. Historical Information
        </h3>
        <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', lineHeight: 1.5, margin: 0 }}>
          To maintain transparency, CLIMORA strictly distinguishes between real-time meteorological models and retrospective satellite archives:
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem', marginTop: '0.25rem' }}>
          <div style={{ padding: '1rem', borderRadius: '8px', backgroundColor: 'var(--color-surface-elevated)', border: '1px solid var(--color-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#10B981', fontWeight: 600, fontSize: '0.875rem', marginBottom: '0.35rem' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#10B981', display: 'inline-block' }} />
              <span>Live Meteorological Telemetry</span>
            </div>
            <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.45 }}>
              Powered by Open-Meteo numerical weather prediction. Provides current temperature, relative humidity, wind speed, and short-term atmospheric forecasts for Pune coordinates (18.5204°N, 73.8567°E).
            </p>
          </div>

          <div style={{ padding: '1rem', borderRadius: '8px', backgroundColor: 'var(--color-surface-elevated)', border: '1px solid var(--color-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#38BDF8', fontWeight: 600, fontSize: '0.875rem', marginBottom: '0.35rem' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#38BDF8', display: 'inline-block' }} />
              <span>Historical Satellite Archive</span>
            </div>
            <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', margin: 0, lineHeight: 1.45 }}>
              Derived from NASA GPM IMERG Final Run V07B satellite estimates for the historic 22–26 July 2024 monsoon cloudburst. This dataset is strictly historical and serves as a benchmark for spatial rainfall analysis.
            </p>
          </div>
        </div>
      </section>

      {/* 3. Scientific Disclosures & Operational Boundaries */}
      <section style={{ padding: '1.5rem', borderRadius: '10px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        <div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: '#F59E0B', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>
            <AlertTriangle size={15} />
            <span>Scientific Governance & Limitations</span>
          </div>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
            What CLIMORA Can and Cannot Establish
          </h3>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontSize: '0.825rem', color: 'var(--color-text-secondary)', lineHeight: 1.5 }}>
          {/* Disclosure 1 */}
          <div style={{ padding: '0.875rem 1rem', borderRadius: '6px', backgroundColor: 'var(--color-surface-elevated)' }}>
            <strong style={{ color: 'var(--color-text-primary)', display: 'block', fontSize: '0.875rem', marginBottom: '0.25rem' }}>
              1. Study Area Coverage: Provisional Historical Core
            </strong>
            The platform covers the Pune Municipal Corporation (PMC) provisional core of 15 administrative wards (~251.13 km² based on 2017 delimitation). It currently excludes the 34 peripheral villages merged between 2017 and 2021 that expanded the statutory jurisdiction to ~516 km².
          </div>

          {/* Disclosure 2 */}
          <div style={{ padding: '0.875rem 1rem', borderRadius: '6px', backgroundColor: 'var(--color-surface-elevated)' }}>
            <strong style={{ color: 'var(--color-text-primary)', display: 'block', fontSize: '0.875rem', marginBottom: '0.25rem' }}>
              2. Rainfall Provenance: Synthetic Test Fixture
            </strong>
            When live satellite or database services are offline in local development, rainfall data may be populated from a validated test fixture representing the July 2024 monsoon event to permit interface demonstration without unhandled exceptions.
          </div>

          {/* Disclosure 3 */}
          <div style={{ padding: '0.875rem 1rem', borderRadius: '6px', backgroundColor: 'var(--color-surface-elevated)' }}>
            <strong style={{ color: 'var(--color-text-primary)', display: 'block', fontSize: '0.875rem', marginBottom: '0.25rem' }}>
              3. Spatial Resolution & Grid Decoupling
            </strong>
            NASA GPM IMERG operates at a nominal satellite scale of ~10 km (0.1° × 0.1°). The 500m cells displayed on the Risk Map are spatial indexing units for municipal aggregation; they do not represent 500m downscaled rainfall measurements.
          </div>

          {/* Disclosure 4 */}
          <div style={{ padding: '0.875rem 1rem', borderRadius: '6px', backgroundColor: 'var(--color-surface-elevated)' }}>
            <strong style={{ color: 'var(--color-text-primary)', display: 'block', fontSize: '0.875rem', marginBottom: '0.25rem' }}>
              4. Backend Capabilities Scope Boundary
            </strong>
            The current active system delivers live weather, historical IMERG visualization, citizen reporting, and automated structural assessment. Advanced satellite SAR water segmentation (Sentinel-1) and multi-source hazard ranking are research roadmap phases and are not presented as active operational capabilities.
          </div>

          {/* Disclosure 5 */}
          <div style={{ padding: '0.875rem 1rem', borderRadius: '6px', backgroundColor: 'var(--color-surface-elevated)' }}>
            <strong style={{ color: 'var(--color-text-primary)', display: 'block', fontSize: '0.875rem', marginBottom: '0.25rem' }}>
              5. Evidence Quality: Citizen Reports Are Witnesses
            </strong>
            Crowdsourced reports represent citizen witness statements, not verified ground truth. Reports undergo automated structural scoring to detect stale timestamps or low GPS accuracy and require municipal confirmation before emergency dispatch.
          </div>
        </div>
      </section>

      {/* 4. Compact Data Sources Section */}
      <section style={{ padding: '1.5rem', borderRadius: '10px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <h3 style={{ fontSize: '1.15rem', fontWeight: 600, color: 'var(--color-text-primary)', margin: 0 }}>
          Authoritative Data Sources & Licenses
        </h3>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
          <div style={{ padding: '0.875rem', borderRadius: '6px', backgroundColor: 'var(--color-surface-elevated)', fontSize: '0.8rem' }}>
            <div style={{ fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '0.25rem' }}>
              NASA GPM IMERG
            </div>
            <div style={{ color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
              Global Precipitation Measurement Final Run V07B satellite estimates. Open access via NASA Earthdata.
            </div>
          </div>

          <div style={{ padding: '0.875rem', borderRadius: '6px', backgroundColor: 'var(--color-surface-elevated)', fontSize: '0.8rem' }}>
            <div style={{ fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '0.25rem' }}>
              Open-Meteo Weather API
            </div>
            <div style={{ color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
              Numerical weather forecasts and reanalysis. Open-Meteo.com under Creative Commons Attribution 4.0 (CC-BY 4.0).
            </div>
          </div>

          <div style={{ padding: '0.875rem', borderRadius: '6px', backgroundColor: 'var(--color-surface-elevated)', fontSize: '0.8rem' }}>
            <div style={{ fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '0.25rem' }}>
              OpenStreetMap & CARTO
            </div>
            <div style={{ color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
              CartoDB Dark Matter basemap tiles and geographic vector data &copy; OpenStreetMap contributors under ODbL.
            </div>
          </div>

          <div style={{ padding: '0.875rem', borderRadius: '6px', backgroundColor: 'var(--color-surface-elevated)', fontSize: '0.8rem' }}>
            <div style={{ fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '0.25rem' }}>
              DataMeet Pune Spatial Data
            </div>
            <div style={{ color: 'var(--color-text-secondary)', lineHeight: 1.4 }}>
              Pune Municipal Corporation 15 administrative ward boundaries (2017 delimitation). Open Data Commons ODbL.
            </div>
          </div>
        </div>
      </section>

      {/* Emergency Disclaimer */}
      <div style={{ textAlign: 'center', fontSize: '0.8rem', color: 'var(--color-text-muted)', lineHeight: 1.5 }}>
        CLIMORA is an independent academic research and civic technology initiative.<br />
        In case of life-threatening flash flooding or severe weather hazards, immediately dial <strong>112 (National Emergency)</strong> or <strong>101 (Fire / Rescue Services)</strong>.
      </div>
    </div>
  );
};

export default AboutPage;
