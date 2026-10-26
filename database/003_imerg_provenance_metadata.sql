-- Climate Witness — Migration 003: Reproducible NASA GPM IMERG V07B Provenance Metadata
-- Applies on top of 002_integrity_and_roles.sql.
-- Enforces:
-- 1. Dedicated column-level UPDATE permission on data_sources for cw_app (least privilege).
-- 2. Reproducible seed/upsert of NASA_GPM_IMERG_V07B with verified Final Run product identity,
--    105-day nominal latency (~3.5 months), authentic HDF5 checksum provenance, and scientific caveats.

BEGIN;

-- 1. Grant least-privilege column-level UPDATE on data_sources to cw_app role
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cw_app') THEN
    GRANT UPDATE (license, attribution, terms_url, expected_interval, stale_after, nominal_latency, metadata)
      ON data_sources TO cw_app;
  END IF;
END $$;

-- 2. Seed / Upsert authentic NASA GPM IMERG Final Run data source
INSERT INTO data_sources (
  name,
  source_type,
  data_origin,
  provider,
  license,
  attribution,
  terms_url,
  expected_interval,
  stale_after,
  nominal_latency,
  metadata
) VALUES (
  'NASA_GPM_IMERG_V07B',
  'satellite',
  'historical',
  'NASA Goddard Earth Sciences Data and Information Services Center (GES DISC)',
  'NASA Open Data Policy',
  'NASA Global Precipitation Measurement (GPM) Mission (3B-HHR.MS.MRG.3IMERG.V07B Final Run)',
  'https://gpm.nasa.gov/data/terms',
  INTERVAL '30 minutes',
  INTERVAL '3 hours',
  INTERVAL '105 days',
  '{
    "product": "3B-HHR.MS.MRG.3IMERG",
    "product_version": "3B-HHR.MS.MRG.3IMERG.V07B",
    "run_type": "final",
    "doi": "10.5067/GPM/IMERG/3B-HH/07",
    "algorithm_id": "3IMERGHH",
    "measurement_type": "satellite_estimated_precipitation",
    "spatial_resolution_deg": 0.1,
    "spatial_resolution_km_nominal": 10.0,
    "provenance_status": "authenticated_satellite_granule",
    "data_authenticity": "authenticated_nasa_earthdata_granule",
    "scientific_validation": "unverified_remote_sensing_estimate",
    "independent_validation": false,
    "authenticity_note": "Extracted from local NASA GPM IMERG V07B Final Run HDF5 granules for 25 July 2024. File integrity verified by SHA-256 and internal HDF5 FileHeader metadata; acquisition session logs/direct download URLs were not recorded in repository provenance. Satellite remote sensing estimates are not independently verified ground observations.",
    "scientific_limitation": "NASA GPM IMERG represents regional satellite-estimated precipitation context (~10 km resolution). It is NOT an independently verified ground observation, does not confirm localized street-level flooding, and must not be interpreted as urban runoff ground truth."
  }'::jsonb
)
ON CONFLICT (name, source_type, provider, data_origin)
DO UPDATE SET
  license = EXCLUDED.license,
  attribution = EXCLUDED.attribution,
  terms_url = EXCLUDED.terms_url,
  expected_interval = EXCLUDED.expected_interval,
  stale_after = EXCLUDED.stale_after,
  nominal_latency = EXCLUDED.nominal_latency,
  metadata = EXCLUDED.metadata;

COMMIT;
