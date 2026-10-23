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

### 4.2 Endpoint Specifications

#### `GET /api/v1/health`
Process Liveness Probe. Returns HTTP 200 if the Node.js process is healthy and serving HTTP requests.
```json
{
  "status": "ok",
  "service": "climate-witness-backend",
  "version": "0.1.0",
  "uptimeSeconds": 142,
  "timestamp": "2026-10-23T12:00:00.000Z"
}
```
*Note: Clients requiring full dependency checks can pass `?full=true` to query readiness.*

#### `GET /api/v1/ready`
Dependency Readiness Probe. Queries PostgreSQL connectivity, validates PostGIS extension availability, and inspects study area readiness under the `cw_app` role.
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
        "configured": false,
        "activeName": null,
        "note": "Initial study area pending fixture loading"
      }
    },
    "timestamp": "2026-10-23T12:00:00.000Z"
  }
  ```
- **Degraded / Disconnected Response (503 Service Unavailable):**
  ```json
  {
    "status": "unhealthy",
    "service": "climate-witness-backend",
    "dependencies": {
      "database": {
        "status": "disconnected",
        "message": "Database connection unavailable"
      },
      "postgis": {
        "status": "unknown"
      }
    },
    "timestamp": "2026-10-23T12:00:00.000Z"
  }
  ```

#### `POST /api/v1/observations`
Creates a ground report. Coordinates outside PMC or outside spatial grid cells return `422`.
- **Request:**
  ```json
  {
    "observationType": "flood_report",
    "description": "Water overflowing road curb onto sidewalk",
    "reportedSeverity": "moderate",
    "observedAt": "2026-10-21T11:45:00Z",
    "location": {
      "latitude": 18.5204,
      "longitude": 73.8567,
      "accuracyM": 8.0,
      "method": "gps"
    }
  }
  ```
- **Response (201 Created):**
  ```json
  {
    "id": "1042",
    "studyAreaId": "1",
    "spatialUnitId": "48",
    "observationType": "flood_report",
    "observedAt": "2026-10-21T11:45:00Z",
    "receivedAt": "2026-10-21T11:46:12Z",
    "availableAt": "2026-10-21T11:46:12Z",
    "dataOrigin": "live",
    "assessment": {
      "seq": 1,
      "policyVersion": "0.1.0",
      "validityStatus": "passed_structural_checks",
      "flags": []
    }
  }
  ```

#### `GET /api/v1/observations`
Query parameters:
- `asOf`: Excludes any observation with `available_at > asOf`.
- `bbox`: Bounding box formatted as `minLon,minLat,maxLon,maxLat`.
- `from`, `to`: Time window filtering on `observed_at`.
- `cursor`: Opaque token encoding `(available_at, id)` for stable pagination.
- `limit`: Default 50, maximum 200.

#### `GET /api/v1/hazards`
Retrieves aggregated spatial unit hazard states.
- Query parameters: `asOf` (mandatory for historical replay), `method` (`B0_env_baseline`, `B1_raw_reports`, `B2_qc_fusion`).
- Response: List of spatial units with cell keys, bounding geometries, active state (`insufficient_evidence`, `no_evidence_of_hazard`, `weak_support`, `corroborated`), evidence support scores, and input manifests.

#### `GET /api/v1/system/data-status`
Exposes the freshness and operational health of all registered data feeds (e.g. NASA IMERG, citizen submissions, fixture feeds), including last fetch attempt, nominal latency, and stale status.

### 4.3 Error Handling Format
All 4xx and 5xx errors return a uniform JSON error body:
```json
{
  "error": {
    "code": "OUTSIDE_STUDY_AREA",
    "message": "Coordinates fall outside the approved Pune Municipal Corporation study area.",
    "details": {
      "latitude": 18.922,
      "longitude": 72.834
    }
  },
  "requestId": "d290f1ee-6c54-4b01-90e6-d701748f0851"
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

### 5.2 Accessibility and UI Principles
- **WCAG 2.1 AA Compliance:** Color is never used as the sole indicator of hazard state or severity; shapes, icons, and text labels accompany all markers.
- **Empty State Honesty:** Empty search results or missing observation markers display: *"No evidence reported for this time window. Absence of reports does not indicate lack of flooding."*
- **No Uncalibrated Probabilities:** Never display bare percentages like "85% flood chance"; display categorical support levels with transparent reasoning codes.

---

## 6. Related Documentation

- [README.md](../README.md) — Project onboarding, prerequisites, and database setup.
- [CONTRIBUTING.md](../CONTRIBUTING.md) — Contributor roles, Git branching, PR checklist, and frontend design system.
- [DECISIONS.md](DECISIONS.md) — Authoritative ADRs, scope boundaries, and open blocker registers.
- [EVALUATION.md](EVALUATION.md) — Baseline definitions, evaluation framework, and historical replay methodology.

