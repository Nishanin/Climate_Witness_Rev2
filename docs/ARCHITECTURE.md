# Climate Witness — System Architecture Specification

**Status:** Authoritative Technical Architecture  
**Scope Authority:** Consistent with [DECISIONS.md](DECISIONS.md)  
**Database Engines:** PostgreSQL 15.4 / PostGIS 3.3.2  
**Application Runtimes:** Node.js 24+ / Express (Backend), React / Vite / Leaflet (Frontend)

---

## 1. System Overview & Core Ingestion Loop

Climate Witness is a confidence-aware, spatio-temporal evidence-fusion platform designed to aggregate ground observations and environmental context to maintain an auditable assessment of localized urban flood hazard states over time.

```
       [ Citizen Reports / Fixtures ]           [ NASA IMERG / Weather Data ]
                     │                                         │
                     ▼                                         ▼
         POST /api/v1/observations                  Adapter Ingestion Run
                     │                                         │
        ┌────────────┴───────────────────────────┐             │
        │ Ingestion & Structural Validation       │             │
        │ - Request schema & enum validation     │             │
        │ - Spatial bounds (PMC containment)     │             │
        │ - Temporal plausibility                │             │
        │ - Idempotency & request hash check     │             │
        └────────────┬───────────────────────────┘             │
                     │                                         │
                     ▼                                         ▼
        ┌──────────────────────────────────────────────────────────────┐
        │ PostgreSQL 15 + PostGIS (Append-Only Relational Storage)     │
        │ - observations (geography, available_at, reporter_ref)       │
        │ - spatial_units (~500m deterministic grid)                   │
        │ - environmental_measurements (rainfall intervals)            │
        │ - evidence_assessments (structural flags, quality scores)    │
        │ - hazard_assessments & hazard_evidence_links                 │
        └──────────────────────────────┬───────────────────────────────┘
                                       │
                     ┌─────────────────┴─────────────────┐
                     ▼                                   ▼
        ┌────────────────────────┐          ┌────────────────────────┐
        │ Query & Replay API     │          │ Historical Replay CLI  │
        │ GET /api/v1/hazards    │          │ - Evaluates cutoff T   │
        │ GET /api/v1/evidence   │          │ - Excludes data > T    │
        └────────────┬───────────┘          └────────────┬───────────┘
                     │                                   │
                     ▼                                   ▼
        ┌──────────────────────────────────────────────────────────────┐
        │ Situation Dashboard & Map (React + Vite + Leaflet)          │
        │ - Visual distinction of live vs synthetic vs historical      │
        │ - Transparent evidence inspection and reasoning codes        │
        └──────────────────────────────────────────────────────────────┘
```

The core operational loop executes synchronously for observation ingestion:
$$\text{Ingest} \longrightarrow \text{Validate} \longrightarrow \text{Assess Evidence} \longrightarrow \text{Update Spatial Unit State} \longrightarrow \text{Replay / Explain}$$

---

## 2. Database Architecture (PostgreSQL 15+ & PostGIS 3.3+)

### 2.1 Table Catalog and Relational Model

The database schema is partitioned across migrations:
- [001_core_revised.sql](../database/001_core_revised.sql): Foundational spatial data model, observations, environmental data, assessment entities, and evaluation tables.
- [002_integrity_and_roles.sql](../database/002_integrity_and_roles.sql): Composite referential integrity hardening, fail-closed spatial containment trigger, and the `cw_app` least-privilege role.

```mermaid
erDiagram
    study_areas ||--o{ spatial_units : contains
    study_areas ||--o{ observations : encompasses
    spatial_units ||--o{ observations : assigned_to
    data_sources ||--o{ observations : originates
    data_sources ||--o{ environmental_measurements : supplies
    observations ||--o{ evidence_assessments : assessed_by
    study_areas ||--o{ hazard_assessments : contextualizes
    spatial_units ||--o{ hazard_assessments : evaluates
    hazard_assessments ||--o{ hazard_evidence_links : links
    observations ||--o{ hazard_evidence_links : contributes
    evidence_assessments ||--o{ hazard_evidence_links : pinned_version
    environmental_measurements ||--o{ hazard_evidence_links : contextualizes
```

#### Core Entities
1. **`study_areas`**: MultiPolygon boundary of the study area (Pune Municipal Corporation). Enforces `ST_Area(boundary::geography) BETWEEN 1e6 AND 2e9` (1 km² to 2000 km²).
2. **`spatial_units`**: Regular ~500 m grid cells tessellating the study area. Carries composite unique key `(study_area_id, id)`.
3. **`data_sources`**: Provenance registry capturing provider, license, attribution terms, and nominal latency.
4. **`observations`**: Ground evidence. Uses `GEOGRAPHY(POINT,4326)` for geodesic metric calculations. Carries `observed_at` (event time), `received_at` (platform ingestion), and `available_at` (as-of replay cutoff). Enforces `spatial_unit_id NOT NULL`.
5. **`environmental_measurements`**: Precipitation accumulations and rates. Requires mandatory accumulation intervals (`valid_start` to `valid_end`) and enforces `available_at >= valid_end`.
6. **`ingestion_runs`**: Operational audit logging for provider adapters with heartbeat tracking.
7. **`evidence_assessments`**: Versioned structural checks, quality flags, and reason codes evaluating a specific observation. Carries composite unique key `(observation_id, id)`.
8. **`hazard_assessments`**: Computed hazard state for a spatial unit at a specific valid window and evidence cutoff. Bound by composite foreign key `(study_area_id, spatial_unit_id) REFERENCES spatial_units(study_area_id, id)`.
9. **`hazard_evidence_links`**: Explicit provenance junction linking a hazard assessment to either an environmental measurement or an observation with its pinned assessment version:
   `FOREIGN KEY (observation_id, evidence_assessment_id) REFERENCES evidence_assessments(observation_id, id)`.

### 2.2 Relational Integrity & Invariant Enforcement
- **Cross-Study-Area Isolation:** A hazard assessment cannot combine Study Area A with a spatial unit from Study Area B. Enforced by composite FK `hazard_assessments(study_area_id, spatial_unit_id)`.
- **Pinned Assessment Integrity:** A hazard evidence link cannot associate Observation 1 with an assessment evaluating Observation 2. Enforced by composite FK `hazard_evidence_links(observation_id, evidence_assessment_id)`.
- **Fail-Closed Spatial Unit Assignment:** The trigger `observations_before_insert()` validates that the point is covered by the study area and assigns the deterministic spatial unit (`ORDER BY u.id LIMIT 1`). If the point falls in a void or uncovered sliver, the trigger aborts with `check_violation`, reinforced by `spatial_unit_id NOT NULL`.

### 2.3 Append-Only Security and Role Isolation (`cw_app`)
- **Trigger Guards:**
  - `observations_guard`: Rejects all `DELETE` operations. Rejects `UPDATE` operations unless modifying only `description`, `properties`, and `redacted_at` (redaction path).
  - `forbid_mutation`: Rejects all `UPDATE` and `DELETE` operations on `evidence_assessments`, `hazard_assessments`, and `hazard_evidence_links`.
- **Database Permissions:** The Express application connects using `cw_app`:
  - `SELECT` on reference tables and views.
  - `SELECT, INSERT` on observations, assessments, measurements, and evidence links.
  - Restricted column-level `UPDATE (description, properties, redacted_at)` on `observations`.
  - **Zero `DELETE` permissions** granted across all tables in the database.

---

## 3. Backend Architecture (Node.js + Express)

### 3.1 Directory Layout & Layer Boundaries
The backend is structured into decoupled, modular layers:
```text
backend/
├── package.json
├── .env.example
├── src/
│   ├── app.js               # Express application initialization & middleware pipeline
│   ├── server.js            # HTTP server startup & graceful shutdown
│   ├── config/              # Environment parsing & database connection pool
│   ├── routes/              # Express routers mounting /api/v1 endpoints
│   ├── controllers/         # HTTP request/response handlers & status mapping
│   ├── services/            # Domain logic: validation, assessment, fusion, replay
│   ├── repositories/        # SQL execution & data access layer
│   ├── validators/          # Zod schema definitions (request payload validation)
│   ├── middleware/          # RequestId, correlation logging, rate limiting, error handling
│   └── ingestion/
│       └── providers/       # Adapter plugins: NASA IMERG parser, OSM bounds extractor
└── tests/                   # Integration and unit test suites
```

### 3.2 Synchronous Assessment Pipeline
When an observation is submitted via `POST /api/v1/observations`:
1. **Request Validation:** Zod validator checks coordinate bounds (-90 to +90 lat, -180 to +180 lon), enum values, payload lengths (description <= 2000 chars), and ISO 8601 timestamps.
2. **Idempotency Gate:** Checks `Idempotency-Key` header:
   - If key exists with identical `request_hash`: returns existing record with `200 OK` and `Idempotent-Replay: true`.
   - If key exists with different `request_hash`: returns `409 Conflict` (`IDEMPOTENCY_KEY_REUSED`).
3. **Database Transaction:**
   - Computes pseudonymous `reporter_ref := HMAC_SHA256(session_token, SECRET_KEY)`.
   - Inserts into `observations`. The database trigger enforces study area containment, derives `available_at`, and links `spatial_unit_id`.
   - In the same transaction, executes rule-set policy checks and inserts the initial record into `evidence_assessments`.
4. **Response:** Returns `201 Created` with stable string ID and initial assessment status.

### 3.3 Provider Adapters & Ingestion Architecture
- **NASA GPM IMERG Adapter:** Fetches half-hourly / daily GeoTIFF files via NASA Earthdata HTTP/FTP. Normalizes accumulation intervals (`valid_start` to `valid_end`), computes cell-intersection coverage polygons, and inserts into `environmental_measurements` with `available_at := valid_end + latency`.
- **OpenStreetMap Adapter:** Parses vector waterways, streams (nullahs), and administrative polygons to initialize `study_areas` and baseline water corridors.
- **Fixture Loader:** Imports frozen CSV/JSON test scenarios with explicitly declared `available_at` timestamps for deterministic verification.

---

## 4. Canonical API Specification (`/api/v1`)

### 4.1 Common Conventions & Contributor Rules

All contributors (Nishant, Pratik, Surabhi) must strictly adhere to the following backend integration contracts:

#### 1. Response and Error Formats
- **Standard Success Response:** Single entities return `{ "data": { ... } }`. Collections return `{ "data": [ ... ], "meta": { "pagination": { ... } } }`.
- **Standard Error Response:** All error responses must adhere to the uniform envelope:
  ```json
  {
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "Invalid request payload or parameters",
      "requestId": "c2d67ceb-87ff-4a36-b9f6-2661ffdd1372",
      "details": [
        { "path": "location.latitude", "message": "Expected number, received string" }
      ]
    }
  }
  ```
- **Error Codes:** Use uppercase underscored codes (`VALIDATION_ERROR`, `NOT_FOUND`, `CONFLICT`, `PAYLOAD_TOO_LARGE`, `INTERNAL_SERVER_ERROR`).
- **No Information Leaks:** Never leak database credentials, connection strings, or raw internal SQL stack traces in HTTP responses.

#### 2. Request Validation Conventions
- Every route accepting `req.body`, `req.query`, or `req.params` must define an explicit Zod schema in `src/validators/`.
- Schemas must reject unexpected fields (`.strict()`) where applicable to prevent parameter injection.
- Unhandled validation failures automatically trigger the centralized `errorHandler` and return HTTP 400 with field-level details.

#### 3. Database Transaction & Repository Boundaries
- **Layer Isolation:** Controllers parse/validate HTTP requests -> Services orchestrate domain logic -> Repositories execute database queries.
- **Repository Pattern:** All database queries must reside in repositories extending `BaseRepository` in `src/repositories/`.
- **Parameterized SQL Only:** Never concatenate or interpolate user variables into SQL strings. Always use parameterized `$1, $2` placeholders.
- **Transactions:** Multi-table mutations must execute within `withTransaction(async (client) => { ... })` at the service layer to ensure atomic rollback.
- **Role Isolation:** The application connection pool must connect strictly under the `cw_app` role.

#### 4. Timestamp and UTC Handling
- All timestamps exchanged via the API must be ISO-8601 strings in UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`).
- Temporal semantics must strictly distinguish:
  - `observed_at`: Time the physical event occurred.
  - `received_at`: Server timestamp when the system received the report.
  - `available_at`: Effective cutoff timestamp for deterministic historical replay.

#### 5. Pagination Conventions
- Collections support cursor-based pagination using query parameters:
  - `limit`: Number of items to return (default: `50`, maximum: `200`).
  - `cursor`: Opaque cursor token encoding `(available_at, id)`.

#### 6. Stable Identifiers & Idempotency
- All IDs returned by the API are string representations of 64-bit integers.
- State-mutating POST endpoints must support an `Idempotency-Key` header. Duplicate submissions with identical keys and payload hashes return the previously created entity with HTTP 200 and an `Idempotent-Replay: true` header.

#### 7. Test & Local Execution Conventions
- **Run Tests:** `npm test` (executes all unit and integration tests using Node's native test runner).
- **Run Dev Server:** `npm run dev` (starts server with `--watch` on `http://localhost:3001`).
- All test suites must be placed in `tests/unit/` or `tests/integration/` and remain hermetic without altering persistent test databases.

---

### 4.2 Implemented Endpoints (Active & Verified)

The following endpoints are implemented, tested, and operational in the backend:

#### `GET /api/v1/health`
Process Liveness Probe. Confirms that the Node.js Express process is active and accepting HTTP connections. Operates independently of database connectivity.
- **Query Parameters:** `full` (optional boolean, if `'true'`, delegates to `/ready` readiness probe).
- **Response (200 OK):**
  ```json
  {
    "status": "ok",
    "service": "climate-witness-backend",
    "version": "0.1.0",
    "uptimeSeconds": 142,
    "timestamp": "2026-10-23T12:00:00.000Z"
  }
  ```

#### `GET /api/v1/ready`
Dependency Readiness Probe. Queries PostgreSQL connectivity under least-privilege `cw_app` role, validates PostGIS extension availability, and inspects study area readiness.
- **Healthy Response (200 OK):**
  ```json
  {
    "status": "ready",
    "service": "climate-witness-backend",
    "dependencies": {
      "database": {
        "status": "connected",
        "database": "climate_witness_dev",
        "user": "cw_app"
      },
      "postgis": {
        "status": "available",
        "version": "3.3 USE_GEOS=1 USE_PROJ=1 USE_STATS=1"
      },
      "studyArea": {
        "configured": true,
        "activeName": "PMC_Pune",
        "note": "PMC study area active"
      }
    },
    "timestamp": "2026-10-23T12:00:00.000Z"
  }
  ```
- **Degraded / Unhealthy Response (503 Service Unavailable):**
  Accurately distinguishes database disconnection from PostGIS unavailability without leaking credentials.
  ```json
  {
    "status": "unhealthy",
    "service": "climate-witness-backend",
    "dependencies": {
      "database": {
        "status": "connected",
        "database": "climate_witness_dev",
        "user": "cw_app"
      },
      "postgis": {
        "status": "unavailable"
      }
    },
    "timestamp": "2026-10-23T12:00:00.000Z"
  }
  ```

#### `GET /api/v1/study-areas`
Lists registered study areas. Supports standard JSON format and GeoJSON FeatureCollection format for Leaflet layers.
- **Query Parameters:**
  - `active`: `'true' | 'false'` (optional filter).
  - `format`: `'json' | 'geojson'` (default: `'json'`).
- **Response (200 OK - JSON):**
  ```json
  {
    "data": [
      {
        "id": "1",
        "name": "PMC_Pune",
        "timezone": "Asia/Kolkata",
        "active": true,
        "areaSqKm": 251.13,
        "bboxWkt": "POLYGON((73.751560986 18.428828616, ...))",
        "geometry": { "type": "MultiPolygon", "coordinates": [...] },
        "configuration": {
          "source": "DataMeet Pune Municipal Spatial Data",
          "sha256": "8988021aa25b9c2655cb406c2e31d18d5da55725542bc47c29e6cce1c40fcd26",
          "boundaryStatus": "provisional_historical_core",
          "jurisdictionCompleteness": "provisional_partial_coverage",
          "coverageLimitation": "Covers historical 15 administrative wards (2017 delimitation, ~251.13 km²). Excludes 34 peripheral villages merged in late-2017 and June 2021 that expanded statutory PMC jurisdiction to ~516.18 km².",
          "wardCount": 15
        }
      }
    ],
    "meta": { "count": 1 }
  }
  ```

#### `GET /api/v1/study-areas/:studyAreaId`
Retrieves a single study area by string ID (`"1"`) or canonical machine name (`"PMC_Pune"`).
- **Response (200 OK):** Single entity enclosed in `{ "data": { ... } }`.
- **Error (404 Not Found):** Returns `{ "error": { "code": "NOT_FOUND", "message": "Study area \"999\" not found", "requestId": "..." } }`.

#### `GET /api/v1/study-areas/:studyAreaId/spatial-units`
Retrieves spatial units (regular ~500 m grid cells) for map indexing and evidence aggregation.
- **Query Parameters:**
  - `limit`: Number of cells (1..2000, default: `100`).
  - `offset`: Offset index (default: `0`).
  - `format`: `json` or `geojson` (default: `json`).
  - `bbox`: Spatial filter formatted as `minLon,minLat,maxLon,maxLat`.
- **Response (200 OK - GeoJSON for Leaflet):**
  ```json
  {
    "type": "FeatureCollection",
    "features": [
      {
        "type": "Feature",
        "id": "527",
        "geometry": { "type": "Polygon", "coordinates": [...] },
        "properties": {
          "id": "527",
          "studyAreaId": "1",
          "cellKey": "pmc_500m_c758_r4096",
          "cellSizeM": 500
        }
      }
    ],
    "meta": {
      "studyAreaId": "1",
      "studyAreaName": "PMC_Pune",
      "gridPurpose": "spatial_indexing_and_aggregation",
      "scientificLimitation": "The 500m grid provides spatial indexing and citizen evidence aggregation. It does NOT represent environmental rainfall resolution (~10 km) or imply downscaled street-level flood predictions.",
      "pagination": { "total": 1168, "limit": 100, "offset": 0, "count": 100, "hasMore": true },
      "crs": "urn:ogc:def:crs:OGC:1.3:CRS84"
    }
  }
  ```

#### `GET /api/v1/rainfall` & `GET /api/v1/environmental/measurements`
Retrieves environmental rainfall context with explicit scientific metadata, units, and availability cutoffs.
- **Query Parameters:**
  - `variable`: `rain_rate` (default), `rain_accum`, `water_level`.
  - `from`, `to`: ISO-8601 UTC window for measurement valid interval.
  - `asOf`: ISO-8601 UTC historical replay cutoff (filters `available_at <= asOf`).
  - `bbox`: Spatial bounding box `minLon,minLat,maxLon,maxLat`.
  - `limit`: 1..200 (default: `50`).
  - `offset`: Pagination offset (default: `0`).
  - `format`: `json` or `geojson` (default: `json`).
- **Response (200 OK):**
  ```json
  {
    "data": [
      {
        "id": "25",
        "sourceId": "8",
        "sourceName": "NASA_GPM_IMERG_Late_Sample",
        "provider": "Illustrative Test Fixture (Unverified)",
        "dataOrigin": "synthetic",
        "variable": "rain_rate",
        "value": 18.4,
        "unit": "mm/hr",
        "validStart": "2024-07-25T06:00:00.000Z",
        "validEnd": "2024-07-25T06:30:00.000Z",
        "availableAt": "2024-07-25T20:30:00.000Z",
        "coverageKind": "grid_cell",
        "productVersion": "3B-HHR.MS.MRG.3IMERG.V07B",
        "naturalKey": "3B-HHR.MS.MRG.3IMERG.V07B|rain_rate|imerg_0.1deg_c737_r184|2024-07-25T06:00:00Z/2024-07-25T06:30:00Z",
        "quality": { "random_error": 3.8, "probability_liquid": 100, "calibration_status": "calibrated" },
        "coverage": { "type": "Polygon", "coordinates": [...] }
      }
    ],
    "meta": {
      "dataset": "NASA GPM IMERG Late Precipitation L3 (Illustrative Fixture)",
      "variable": "rain_rate",
      "unit": "mm/hr",
      "nominalResolution": "0.1 degree (~10 km)",
      "provenanceStatus": "unverified_synthetic_fixture",
      "gridDecouplingNote": "Spatial unit grid (500m) is strictly for spatial indexing and citizen evidence aggregation. Environmental rainfall data (~10 km) is decoupled from the 500m grid and must not be interpreted as street-level resolution.",
      "dataOriginCaveat": "SYNTHETIC TEST FIXTURE: Rainfall values are illustrative test data structured according to the NASA GPM IMERG specification for pipeline verification. They are NOT authenticated NASA satellite observations and do NOT confirm localized street-level flooding.",
      "pagination": { "total": 6, "limit": 50, "offset": 0, "count": 6, "hasMore": false }
    }
  }
  ```

---

### 4.3 Proposed Future Endpoints (Planned for Milestones 3 & 4)

The following endpoints represent planned integration boundaries for subsequent development milestones. They are not yet mounted or operational in the backend:

#### `POST /api/v1/observations` [Proposed - Milestone 3 Ground Reporting]
Submits a ground observation. Resolves study area server-side, validates coordinate bounds, derives pseudonymous `reporter_ref`, and executes rule-set validation within the insertion transaction.
- **Status:** Proposed design contract. Requires `Idempotency-Key` header.

#### `GET /api/v1/observations` [Proposed - Milestone 3 Ground Reporting]
Lists ground observations with `asOf`, `bbox`, `from`, `to`, and stable cursor pagination `(available_at, id)`.

#### `GET /api/v1/observations/:id` & `GET /api/v1/observations/:id/assessments` [Proposed - Milestone 3 Ground Reporting]
Retrieves individual observation details and versioned structural assessments (`passed_structural_checks`, `needs_review`, `rejected`).

#### `GET /api/v1/hazards` & `GET /api/v1/hazards/:id/evidence` [Proposed - Milestone 4 Evidence Fusion]
Retrieves computed spatial unit hazard states (`insufficient_evidence`, `no_evidence_of_hazard`, `weak_support`, `corroborated`) and pinned evidence links under baselines B0, B1, or method B2.

#### `GET /api/v1/system/data-status` [Proposed - Milestone 4 Operational Freshness]
Exposes data feed freshness, provider nominal latency, and stale status.

---

### 4.4 Centralized Error Handling Format
All 4xx and 5xx errors return a uniform JSON error body with request tracking:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request payload or parameters",
    "requestId": "d290f1ee-6c54-4b01-90e6-d701748f0851",
    "details": [
      {
        "path": "bbox",
        "message": "Invalid bounds: min values must be strictly less than max values"
      }
    ]
  }
}
```

---

## 5. Frontend Specification (React + Vite + Leaflet)

### 5.1 Architecture & Primary Views
The frontend is constructed using React and Leaflet (via React-Leaflet), organized into three primary views:

1. **Situation Dashboard & Map View:**
   - Interactive Leaflet map displaying study area boundary, ~500 m spatial grid polygons, and observation markers.
   - Distinct visual channels:
     - **Observation Markers:** Colored and shaped by `observation_type` and `reported_severity`.
     - **Grid Cells:** Colored by system hazard state (`insufficient_evidence` [gray/dashed], `no_evidence_of_hazard` [neutral blue], `weak_support` [amber], `corroborated` [crimson]).
     - **Mode Badge:** Unambiguous UI banner declaring active mode: `LIVE`, `SYNTHETIC FIXTURE`, or `HISTORICAL REPLAY`.
   - Side panel: Displays record details, structural checks, reason codes, and pinned evidence links for selected cells.
2. **Submit Report View:**
   - Form capturing observation type, description, observed time, and interactive map pin-drop / GPS location.
   - Client-side validation providing immediate feedback on coordinate bounds and study area containment.
3. **Data Status & Historical Replay View:**
   - Feed freshness monitor showing last ingestion time, provider latency, and stale status.
   - Replay control deck: Date/time picker, timeline slider, step controls, and baseline comparison toggles (B0 vs B1 vs B2).

### 5.3 First Map Integration Contract (Milestone 2)

To ensure seamless integration for the React + Vite + TypeScript frontend with Leaflet, the backend exposes explicit map contracts:

1. **Geometry Format & Coordinate Reference System (CRS):**
   - All spatial geometries returned via `?format=geojson` strictly adhere to the GeoJSON standard ([RFC 7946](https://tools.ietf.org/html/rfc7946)), which mandates coordinates in geographic longitude/latitude order (`[lon, lat]`) using the WGS 84 coordinate reference system (EPSG:4326 / CRS84).
   - Single entities (`/study-areas/:id`) return GeoJSON geometries inside `{ "data": { "geometry": { ... } } }`.
   - Collections (`/study-areas?format=geojson`, `/spatial-units?format=geojson`, `/rainfall?format=geojson`) return standard `FeatureCollection` objects ready for direct consumption by Leaflet's `L.geoJSON(data)`.

2. **Entity Identifiers & Study Area Scope:**
   - **Study Areas:** Identified by unique integer string ID (`id: "1"`) or canonical machine name (`name: "PMC_Pune"`).
   - **Provisional Boundary Classification:** The current boundary represents the **provisional historical core PMC area (2017 delimitation, 15 administrative wards, ~251.13 km²)**. It covers ~48.6% of the current ~516.18 km² PMC statutory jurisdiction, excluding 34 peripheral villages merged in late-2017 and June 2021. Complete current PMC coverage must NOT be claimed until official post-merger vector datasets are released by municipal/state authorities.
   - **Spatial Units:** Identified by database string ID (`id: "527"`) and deterministic grid coordinate key (`cellKey: "pmc_500m_c758_r4096"`), where `c758` and `r4096` represent column and row indexes in the projected UTM 43N metric grid.

3. **Decoupling Environmental Observations vs Spatial Display Units:**
   - **Environmental Rainfall:** Regional background context loosely modeled on NASA GPM IMERG Late L3. Coarse nominal resolution (~0.1° / ~10 km). Pune is spanned by only ~6 macro grid cells. Displayed on the map as a semi-transparent macro-precipitation overlay.
   - **Spatial Display Units:** Neighborhood/pedestrian-scale ~500 m cells (1,168 cells covering PMC). Used strictly for:
     1. Map tile boundary rendering.
     2. Spatial indexing and containment for citizen ground observations.
     3. Aggregating multi-source hazard state evidence.
   - **Critical Rule:** Finer display grid cells (~500m) are an aggregation and indexing construct. They must **never** be presented to users as independent, high-resolution downscaled rainfall observations, and the API must never imply that coarse satellite rainfall provides street-level flood detection.

4. **Spatial Boundary vs Grid Cell Integrity (Border Straddling):**
   - **Interior vs Border Cells:** Of the 1,168 generated spatial units, 615 cells are strictly contained within the PMC boundary (`ST_CoveredBy = true`), while 553 cells are border-straddling cells (`ST_Intersects = true`, but `ST_CoveredBy = false`).
   - **Why Regular Polygons are Stored Unclipped:**
     - Geometric clipping (`ST_Intersection(cell, boundary)`) across concave ward boundaries produces `MULTIPOLYGON`s in 20 boundary cells. The schema strictly enforces `geom GEOMETRY(POLYGON,4326)` on `spatial_units`.
     - Preserving regular square polygons guarantees that every cell is a valid single `POLYGON` and ensures 100% geometric coverage over the study area boundary.
   - **Fail-Closed Trigger Protection:** The database trigger `observations_before_insert()` validates that any ground report coordinate falls strictly within `study_areas.boundary::geography` before attempting spatial unit assignment. If an observation falls in the outer portion of a border-straddling cell (outside the PMC boundary line), the trigger aborts with `check_violation: location outside study area`.
   - **Map Layering Rule:** The frontend map MUST render `study_areas.boundary` as the authoritative jurisdictional outline. Spatial unit cells should be styled as an indexing/hazard overlay and must not be presented as defining the municipal boundary.

5. **Rainfall Units and Temporal Semantics:**
   - Units are strictly `mm/hr` for rainfall rate (`rain_rate`) and `mm` for accumulation (`rain_accum`).
   - Every environmental record carries:
     - `valid_start`: Beginning of satellite accumulation interval (UTC).
     - `valid_end`: End of satellite accumulation interval (UTC).
     - `available_at`: Publication timestamp when the platform could have known the data (enforces `available_at >= valid_end`). Replay queries with `?asOf=T` exclude any record with `available_at > T` to eliminate hindsight leakage.

6. **Missing and Unavailable Data Representation:**
   - Missing data (e.g. bad sensor scan, -9999.9 fill value) is **never** silently coerced to zero.
   - Missing records are omitted from `environmental_measurements` and tracked as missing in ingestion logs. Queries returning zero records yield `{ "data": [], "meta": { "pagination": { "total": 0 } } }`.
   - The map layer must show absent or incomplete coverage with a neutral missing-data pattern rather than "0 mm/hr (no rain)".

7. **Source Attribution, Provenance & Labeling:**
   - Current environmental records carry `data_origin = 'synthetic'` and `provenance_status = 'unverified_synthetic_fixture'`.
   - Map legends and info panels displaying rainfall data must include:
     - Source: *"NASA Global Precipitation Measurement (GPM) Mission specification (Illustrative Test Data)"*.
     - Product: *"3B-HHR.MS.MRG.3IMERG.V07B (Sample Fixture)"*.
     - Resolution: *"0.1° (~10 km) nominal spatial resolution; 30-minute accumulation"*.
     - Status Banner: *"SYNTHETIC TEST FIXTURE: Illustrative test data for pipeline verification; not authenticated NASA observations."*

---

## 6. Related Documentation

- [README.md](../README.md) — Project onboarding, prerequisites, and database setup.
- [CONTRIBUTING.md](../CONTRIBUTING.md) — Contributor roles, Git branching, PR checklist, and frontend design system.
- [DECISIONS.md](DECISIONS.md) — Authoritative ADRs, scope boundaries, and open blocker registers.
- [EVALUATION.md](EVALUATION.md) — Baseline definitions, evaluation framework, and historical replay methodology.

