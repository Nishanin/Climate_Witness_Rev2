# Climate Witness — Authoritative Decisions Register

**Status:** Authoritative MVP Design & Architectural Register  
**Reference Document:** Revision 2 Decision Register  
**Scope Authority:** This document supersedes older design documents and review notes where discrepancies arise.

---

## 1. Product Boundary & Core Objective

Climate Witness is an **uncertainty-aware, auditable urban flood evidence-fusion and historical replay prototype**, initially focused exclusively on the **Pune Municipal Corporation (PMC)** municipal boundary in Maharashtra, India. Pimpri-Chinchwad (PCMC) is strictly excluded from the initial MVP.

### In Scope for MVP
- **Ingest:** Ingestion of citizen ground reports and automated/fixture-based environmental measurements.
- **Validate:** Structural schema validation, coordinate bounds checking, timestamp checks, and idempotency deduplication.
- **Assess:** Deterministic rule-based observation validation, quality scoring, and reasoning codes.
- **Fuse:** Spatial aggregation into a fixed ~500 m regular grid, assigning explicit evidence-support states.
- **Replay & Explain:** Deterministic as-of historical replay excluding late-arriving evidence, with complete provenance linking.

### Explicitly Out of Scope
- **Operational Warning System:** Climate Witness is not a certified real-time alert or evacuation dispatch tool.
- **Machine Learning & Forecasting:** Advanced predictive ML, deep learning flood depth inference, and multi-hour forecasts are deferred until baseline data validation is established.
- **Satellite Inundation Detection:** Sentinel-1 SAR and optical satellite processing are excluded from the MVP (6–12 day revisit times and urban canyon shadow occlusion make it unsuitable for 2–6 hour pluvial events).
- **Media Upload Processing:** Image uploads, media analysis, and EXIF extraction are cut from the MVP.
- **Public Unauthenticated Deployment:** Public unauthenticated writes, durable distributed queues, push notifications, and dynamic clustering microservices are cut.

---

## 2. MVP System Components

1. **PostgreSQL 15+ & PostGIS 3.3+ Engine:** Relational schema enforcing spatial consistency, append-only triggers, and role separation.
2. **Node.js + Express API (`/api/v1`):** RESTful endpoints handling validation, idempotency, observation queries, and hazard state reading.
3. **Deterministic Synchronous Assessment:** Evidence validation executed within the same database transaction as observation insertion.
4. **Fixed Spatial Unit Grid (~500 m):** Deterministic study-area tessellation stored in `spatial_units`, clipped to the approved Pune boundary.
5. **Freshness & Provenance Engine:** Tracking provider latencies, nominal intervals, and `available_at` replay timestamps.
6. **CLI Historical Replay Tool:** Command-line runner for deterministic event reconstruction at arbitrary time cutoffs `T`.
7. **Three-View Frontend (React + Leaflet):** (a) Situation Map & Observation Detail, (b) Submit Report, (c) Data Status & Replay.

---

## 3. Canonical API Contract (`/api/v1`)

All application endpoints are versioned under `/api/v1`.

### Endpoint Roster
- `GET /api/v1/health`: Checks Node.js runtime, PostgreSQL connection, and PostGIS extension availability.
- `POST /api/v1/observations`: Submits a ground observation. Resolves study area server-side.
- `GET /api/v1/observations`: Lists observations with `asOf`, `bbox`, `from`, `to`, and cursor pagination `(available_at, id)`.
- `GET /api/v1/observations/:id`: Fetches a single observation with safe metadata.
- `GET /api/v1/observations/:id/assessments`: Fetches versioned evidence assessments for an observation.
- `GET /api/v1/hazards?asOf=&method=`: Retrieves current or historical hazard states across spatial units.
- `GET /api/v1/hazards/:id/evidence`: Retrieves pinned evidence links (observations or measurements) for a hazard assessment.
- `GET /api/v1/environmental/measurements?asOf=&productVersion=`: Queries normalized environmental data (e.g. rainfall).
- `GET /api/v1/system/data-status`: Exposes feed freshness, last successful fetch, and sanitized errors.
- `POST /api/v1/admin/ingestion-runs`: (Protected by bearer token) Triggers bounded provider ingestion.

### Submission Contract (`POST /api/v1/observations`)
- **Headers:** Mandatory `Idempotency-Key` (client-generated UUID/hash scoped to session).
- **Payload:**
  ```json
  {
    "observationType": "flood_report",
    "description": "Water overflowing road junction up to curb level",
    "reportedSeverity": "moderate",
    "observedAt": "2026-10-21T04:30:00Z",
    "location": {
      "latitude": 18.5204,
      "longitude": 73.8567,
      "accuracyM": 12.5,
      "method": "gps"
    }
  }
  ```
- **HTTP Response Codes:**
  - `201 Created`: New observation stored. Includes `Location` header and stable string ID.
  - `200 OK`: Idempotent replay of an identical prior submission. Includes `Idempotent-Replay: true` header.
  - `409 Conflict`: Same `Idempotency-Key` reused with a different request payload hash (`IDEMPOTENCY_KEY_REUSED`).
  - `400 Bad Request`: Malformed JSON or syntax failure.
  - `422 Unprocessable Entity`: Location outside study area (`OUTSIDE_STUDY_AREA`), location inside study area but outside configured spatial units, or time policy violation (future timestamp >5 min or too old).
  - `429 Too Many Requests`: Rate limit exceeded. Returns `Retry-After`.

---

## 4. Evidence and Hazard Semantics

The system strictly decouples the following concepts:

1. **Structural Validity (`validity_status`):** Syntactic correctness and spatio-temporal boundary conformity (`passed_structural_checks`, `needs_review`, `rejected`).
2. **Quality Flags (`flags TEXT[]`):** Specific reason-coded operational flags (e.g. `suspected_duplicate`, `near_duplicate`, `uncertain_location`). Duplication is orthogonal to validity.
3. **Evidence Support (`evidence_support_score`):** Degree to which an observation or measurement supports a hazard hypothesis under a specific evaluation method. Requires an explicit `score_kind` (`none`, `uncalibrated_heuristic`, `calibrated_probability`).
4. **Hazard State (`state`):** Bounded categorical hazard states:
   - `insufficient_evidence`: Inadequate data to make an assessment.
   - `no_evidence_of_hazard`: Available data shows no active hazard (not proof of safety).
   - `weak_support`: Uncorroborated single-source or low-confidence indicators.
   - `corroborated`: Confirmed by independent, distinct evidence streams.
5. **Reference Labels (`reference_labels`):** Ground-truth evaluation labels used only during retrospective scoring, never stored as a live hazard state.

### Invariant Rules
- **Citizen-Only Rule:** Citizen reports alone must **never** yield `corroborated`. Corroboration strictly requires independent evidence (such as an environmental sensor/gauge or distinct authenticated observers).
- **Report Density != Hazard Severity:** High submission volume in a single area may indicate social interest or population density, not flood depth.
- **Absence of Evidence != Evidence of Absence:** A lack of citizen reports must never be interpreted as "no flood" (Positive-Unlabeled problem).
- **Rainfall Independence:** Lack of concurrent rainfall must not automatically reject a flood report (floodwaters may stem from drainage backup, dam releases, or upstream runoff).

---

## 5. Temporal Semantics, Provenance, and Replay

Every evidence item and environmental measurement mandates three timestamps:
1. `observed_at` / `valid_start` to `valid_end`: When the physical phenomenon occurred.
2. `received_at`: When the Climate Witness platform ingested the record.
3. `available_at`: When the information could have legitimately been known to an assessment or replay engine.

### Replay Rules
- Live rows default `available_at := received_at`.
- Historical imports and fixtures **must** specify `available_at` explicitly.
- An historical replay executed at cutoff `T` strictly filters queries using `available_at <= T`. Late-arriving data (`available_at > T`) is completely invisible.
- Environmental data must capture `product_version` (e.g. `IMERG-V07B-Early` vs `IMERG-V07B-Final`) and publish timestamp to prevent retrospective research-grade data from masquerading as real-time observations.

---

## 6. Spatial Boundaries and Grid Decisions

- **Initial Study Area:** Pune Municipal Corporation (PMC) boundary.
- **Spatial Grid:** Regular tessellation of approximately 500 m × 500 m cells (`spatial_units`), clipped to the study area boundary.
- **Distance Metrics:** Geodesic metric distances (`ST_DWithin` on `geography`), never degree thresholds.
- **Deterministic Edge Resolution:** Points falling exactly on a cell border resolve deterministically using `ORDER BY u.id LIMIT 1`.
- **Fail-Closed Policy:** Any point falling inside the study area boundary that is not covered by any configured spatial unit is rejected (`check_violation`).

---

## 7. Data Feasibility and Baseline Hierarchy

- **Baseline B0:** Regional rainfall context (NASA GPM IMERG / frozen gauge data) combined with a static spatial susceptibility prior (e.g. elevation / Height Above Nearest Drainage - HAND).
- **Baseline B1:** Baseline B0 plus raw citizen ground reports with basic structural validation.
- **Method B2:** Quality-controlled spatio-temporal fusion incorporating freshness decay, duplicate grouping, and independent corroboration.
- **Label Reality:** Due to the absence of curated, ~500 m ground-truth reference labels for historical Pune events (Sept 2019 / July 2024), real-world statistical performance (F1, precision/recall) **must not be claimed**. Initial release is restricted to engineering validation and deterministic replay.
- **Synthetic Data:** Fixtures must be explicitly labeled `data_origin = 'synthetic'` or `'fixture'` and strictly excluded from real-world evaluation metrics.

---

## 8. Security and Role Hardening

- **HMAC Reporter Reference:** Pseudonymous `reporter_ref` derived via server-side HMAC hashing of session/device tokens. No raw personal identifiers (PII) stored.
- **Database Permissions:** Application backend connects as `cw_app` (least-privilege role with zero `DELETE` privileges across all tables and restricted column-level `UPDATE` on observations for redactions only).
- **Defense in Depth:** Append-only triggers (`observations_guard`, `forbid_mutation`) prevent mutations even if an elevated role connects.

---

## 9. Decision Log & Open Items

| Item | Decision / Default | Evidence / Rationale | Status | Consequence if Unresolved |
| **Study Area Boundary** | DataMeet PMC 15 Administrative Wards (2017) dissolved boundary | Covers historical 15 administrative wards (2017 delimitation, ~251.13 km², SHA-256 `8988021aa25b9c2655cb406c2e31d18d5da55725542bc47c29e6cce1c40fcd26`). Excludes 34 peripheral villages merged in late-2017 and 2021 that expanded statutory PMC jurisdiction to ~516.18 km². Official complete ~516 km² vector data is not available from government sources. Strictly provisional for core urban PMC. | **PROVISIONAL (HISTORICAL CORE)** | Spatial containment failures in merged fringe areas |
| **Grid Cell Geometry & Border Straddling** | ~500 m regular UTM 43N grid (1,168 cells: 615 interior, 553 border-straddling) | Unclipped intersecting regular POLYGON cells satisfy `GEOMETRY(POLYGON,4326)` constraint (avoiding MULTIPOLYGON clipping slivers) and guarantee 100% fail-closed trigger coverage. Trigger rejects outer points. | **VERIFIED** | Trigger aborts on border observations |
| **Spatial Decoupling** | Cells are for map indexing & evidence aggregation, NOT rainfall downscaling | NASA GPM IMERG native resolution is ~0.1° (~10 km). 500m cells must never be presented as independent street-level rainfall measurements. | **FROZEN** | False claims of hyper-local flood detection |
| **Rainfall Source & Provenance** | NASA GPM IMERG Late L3 0.1° Illustrative Fixture | Classified as UNVERIFIED SYNTHETIC FIXTURE (`data_origin = 'synthetic'`). Authentic NASA HDF5/GeoTIFF ingestion unverified due to network blocking. Missing values strictly preserved. | **VERIFIED FIXTURE (SYNTHETIC)** | False claims of real NASA observations |
| **Evaluation Scope** | Engineering validation & replay only | Independent ~500m reference labels are unavailable | **FROZEN** | Unsubstantiated accuracy claims |
| **Live Database Port** | Port 5433 (`D:\pgsql`) | Standard port 5432 lacks PostGIS extensions | **FROZEN** | Database migration failure |
| **Reporter ID Mechanism** | HMAC-SHA256 of session ID | Prevents tracking while enabling idempotency | **OPEN** | Session fixation or PII leakage |
| **Freshness Window** | 120 min default for citizen reports | Pluvial flash flood lifespan | **PROVISIONAL** | Stale evidence contaminating hazard states |
| **Duplicate Radius** | 150 m metric distance / 15 min window | Typical cell proximity for duplicate reports | **PROVISIONAL** | Overcounting correlated observations |

---

## 10. Related Documentation

- [README.md](../README.md) — Project onboarding, prerequisites, and database setup.
- [CONTRIBUTING.md](../CONTRIBUTING.md) — Contributor roles, Git branching, PR checklist, and frontend design system.
- [ARCHITECTURE.md](ARCHITECTURE.md) — System architecture, database schema, composite keys, `/api/v1` routes, and component specs.
- [EVALUATION.md](EVALUATION.md) — Baseline definitions, evaluation framework, and historical replay methodology.


