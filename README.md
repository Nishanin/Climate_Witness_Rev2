# Climate Witness (Rev 2)

> **Confidence-Aware Spatio-Temporal Evidence Fusion for Urban Flood Situational Awareness**  
> *Initial Study Area: Pune Municipal Corporation (PMC), Maharashtra, India*

---

## 1. Project Overview

Climate Witness is an engineering and research prototype designed to fuse multi-source environmental and human observations into a coherent, confidence-aware spatial hazard map. Rather than relying on uncalibrated heuristic scores or single-sensor telemetry, Climate Witness models:

- **Spatio-Temporal Evidence Fusion:** Aggregates reports and sensor data into ~500m spatial cells across Pune (PMC area), with temporal half-life decay.
- **Uncertainty & Confidence Bounds:** Outputs both posterior flood probability ($p$) and standard deviation / epistemic uncertainty ($\sigma$).
- **Evidence Provenance:** Every hazard state maintains strict auditability back to its original observation records.
- **Historical Replay:** Replays past extreme flood sequences (e.g., Pune September 2019 flash flood event) to evaluate baseline fusion models deterministically.

---

## 2. Core Documentation Suite

The repository documentation has been consolidated into five authoritative documents:

| Document | Description |
| :--- | :--- |
| **[README.md](README.md)** | Project overview, environment prerequisites, database setup, and test commands. |
| **[CONTRIBUTING.md](CONTRIBUTING.md)** | Contributor roles, Git branching, PR checklist, database rules, and frontend design system. |
| **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** | Complete technical blueprint: PostGIS schema, composite keys, `/api/v1` routes, and component specs. |
| **[docs/DECISIONS.md](docs/DECISIONS.md)** | Authoritative architectural decisions (ADRs), scope boundaries, and open blocker registers. |
| **[docs/EVALUATION.md](docs/EVALUATION.md)** | Evaluation methodology, B0/B1/B2 baselines, historical replay runner, and reference data realities. |

---

## 3. Current Project Status

- **Database Layer:** **Hardened & Verified.**
  - Schema migrations `001_core_revised.sql` and `002_integrity_and_roles.sql` are complete.
  - 53 schema and integrity assertion tests (`schema_tests.sql` and `schema_tests_v2.sql`) pass cleanly on a PostGIS-enabled database.
  - Security hardening includes the restricted `cw_app` database role and fail-closed spatial consistency trigger `check_hazard_spatial_match`.
- **Backend Layer:** **Skeleton Established.**
  - Express.js directory layout prepared with configuration, routes, controllers, services, repositories, validators, and middleware skeletons.
- **Frontend Layer:** **Pending React/Vite Initialization.**
  - Directory established with onboarding requirements for Contributor 3.
- **Data Ingestion:** **Design Verified; Implementation Pending.**
  - NASA GPM IMERG staging planned for regional precipitation context.
  - Synthetic test fixtures must explicitly carry `is_synthetic = true`.

---

## 4. Environment Prerequisites

- **Node.js:** `>= 20.x` (LTS recommended; tested with Node.js 24.x)
- **npm:** `>= 10.x`
- **PostgreSQL:** `>= 15.x`
- **PostGIS:** `>= 3.3.x` (Ensure PostGIS extension is installed and available in the target PostgreSQL instance)

> [!IMPORTANT]
> **PostgreSQL PostGIS Port Verification:**  
> Verify which local PostgreSQL port has the PostGIS extension loaded. On Windows environments with multiple installations, the standard port `5432` might lack PostGIS binaries while an alternative instance (e.g., port `5433`) contains PostGIS `3.3.2`. Adjust your `PGPORT` environment variable accordingly.

---

## 5. Database Setup & Migrations

### 5.1 Initialize Development Database
Open your terminal (PowerShell or Bash) and execute the following commands with appropriate port and host options:

```bash
# 1. Create development database
createdb -h 127.0.0.1 -p 5433 -U postgres climate_witness_dev

# 2. Run Migration 001 (Core Schema & PostGIS Setup)
psql -h 127.0.0.1 -p 5433 -U postgres -d climate_witness_dev -f database/001_core_revised.sql

# 3. Run Migration 002 (Integrity Constraints, Triggers & Roles)
psql -h 127.0.0.1 -p 5433 -U postgres -d climate_witness_dev -f database/002_integrity_and_roles.sql
```

### 5.2 Execute Database Assertion Tests
To verify schema integrity, run the companion test suites against a disposable test database:

```bash
# Create disposable test database
createdb -h 127.0.0.1 -p 5433 -U postgres climate_witness_test

# Apply migrations
psql -h 127.0.0.1 -p 5433 -U postgres -d climate_witness_test -f database/001_core_revised.sql
psql -h 127.0.0.1 -p 5433 -U postgres -d climate_witness_test -f database/002_integrity_and_roles.sql

# Run test suite 1 (29 Core Assertions)
psql -h 127.0.0.1 -p 5433 -U postgres -d climate_witness_test -f database/schema_tests.sql

# Run test suite 2 (24 Integrity, Trigger & Role Assertions)
psql -h 127.0.0.1 -p 5433 -U postgres -d climate_witness_test -f database/schema_tests_v2.sql

# Cleanup test database
dropdb -h 127.0.0.1 -p 5433 -U postgres climate_witness_test
```

---

## 6. Application Setup

### 6.1 Backend Setup (`backend/`)
```bash
cd backend

# Copy environment template
cp .env.example .env

# Install backend dependencies
npm install

# Start backend development server
npm run dev
```

### 6.2 Frontend Setup (`frontend/`)
The frontend is awaiting initialization by Contributor 3 using React and Vite:

```bash
cd frontend

# Initialize React application with Vite
npm create vite@latest . -- --template react

# Install core geospatial and icon dependencies
npm install leaflet react-leaflet lucide-react

# Start frontend development server
npm run dev
```

See [CONTRIBUTING.md](CONTRIBUTING.md#4-shared-frontend-design-system) for design tokens, dark mode palette, and uncertainty striping, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#5-frontend-specification-react--vite--leaflet) for view specifications.

---

## 7. Data Reality & Research Disclaimers

1. **NASA GPM IMERG:** Planned source for coarse regional precipitation context (~0.1° / ~10 km spatial resolution). It provides background storm context, not street-level drain telemetry.
2. **Synthetic Data Labeling:** All initial mock sensor fixtures, synthetic user reports, and evaluation sets carry explicit `is_synthetic: true` flags. Synthetic data must never be presented as real-world sensor evidence.
3. **Sentinel-1 SAR:** Earth-observation synthetic aperture radar is a future research consideration, not a confirmed MVP deliverable.
4. **Non-Operational Prototype:** Climate Witness is an academic and engineering research tool for uncertainty-aware fusion. It does **not** provide operational public safety warnings or emergency dispatch capabilities.
