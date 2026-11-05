# CLIMORA (Climate Witness Rev 2)

> **Confidence-Aware Spatio-Temporal Evidence Fusion for Urban Flood Situational Awareness**  
> *Initial Study Area: Pune Municipal Corporation (PMC), Maharashtra, India*

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Node: >=20.x](https://img.shields.io/badge/Node->=20.x-green.svg)](https://nodejs.org/)
[![Python: 3.13.5](https://img.shields.io/badge/Python-3.13.5-blue.svg)](https://python.org/)
[![PyTorch: 2.6.0+cu124](https://img.shields.io/badge/PyTorch-2.6.0+cu124-red.svg)](https://pytorch.org/)
[![CUDA: 12.4](https://img.shields.io/badge/CUDA-12.4-green.svg)](https://developer.nvidia.com/cuda-toolkit)
[![Hardware: RTX 4050](https://img.shields.io/badge/GPU-RTX_4050-orange.svg)](https://www.nvidia.com)
[![Tests: 240 Passed](https://img.shields.io/badge/Tests-240_Passed-brightgreen.svg)](#19-testing-commands-and-verification)

---

## Table of Contents

1. [Project Overview and Objectives](#1-project-overview-and-objectives)
2. [Features and Current Implementation Status](#2-features-and-current-implementation-status)
3. [Architecture and Data Flow](#3-architecture-and-data-flow)
4. [Complete Technology Stack](#4-complete-technology-stack)
5. [Repository Structure](#5-repository-structure)
6. [Installation and Setup](#6-installation-and-setup)
7. [Environment Configuration](#7-environment-configuration)
8. [Database Setup and Migration Instructions](#8-database-setup-and-migration-instructions)
9. [PostgreSQL / PostGIS Configuration](#9-postgresql--postgis-configuration)
10. [Historical NASA GPM IMERG Integration](#10-historical-nasa-gpm-imerg-integration)
11. [Live Weather Integration](#11-live-weather-integration)
12. [Citizen Observation Workflow](#12-citizen-observation-workflow)
13. [Image Upload and Image-Classification Pipeline](#13-image-upload-and-image-classification-pipeline)
14. [ML Architecture and Training Methodology](#14-ml-architecture-and-training-methodology)
15. [Model Evaluation Results and Limitations](#15-model-evaluation-results-and-limitations)
16. [Structural Assessment Integration](#16-structural-assessment-integration)
17. [Frontend Routes and Components](#17-frontend-routes-and-components)
18. [API Documentation and Endpoint Examples](#18-api-documentation-and-endpoint-examples)
19. [Testing Commands and Verification](#19-testing-commands-and-verification)
20. [Deployment Instructions](#20-deployment-instructions)
21. [Security and Data-Protection Considerations](#21-security-and-data-protection-considerations)
22. [Dataset Sources, Licensing and Provenance](#22-dataset-sources-licensing-and-provenance)
23. [Known Limitations and Unimplemented Features](#23-known-limitations-and-unimplemented-features)
24. [Current Development Status and Roadmap](#24-current-development-status-and-roadmap)

---

## 1. Project Overview and Objectives

Urban flash flooding represents an acute humanitarian and infrastructural challenge in rapidly urbanizing Indian cities such as Pune, Maharashtra. During extreme monsoon events, municipal authorities, disaster response teams, and local citizens struggle with fractured, uncalibrated situational awareness because existing systems suffer from critical information silos:

1. **Coarse Satellite Telemetry:** Global satellite precipitation products (e.g. NASA GPM IMERG) operate at regional resolutions (~10 km regular grid) and cannot capture localized cloudbursts, street-level micro-drainage failures, or stormwater blockages.
2. **Unvalidated Citizen Reporting:** Crowdsourced mobile reports are frequently noisy, ambiguous, stale, incomplete, or submitted with inaccurate GPS fixes, lacking physical structural sanity checks.
3. **Black-Box Computer Vision:** Standard deep learning vision classifiers output raw softmax scores that are frequently conflated with true flood likelihood, obscuring out-of-distribution uncertainty and domain shift.
4. **Data Conflation:** Systems conflate retrospective satellite precipitation archives with real-time street conditions, generating false alarms and eroding operational trust.

**CLIMORA (Climate Witness Revision 2)** resolves these foundational challenges by establishing a rigorous, confidence-aware spatio-temporal evidence platform. CLIMORA decouples physical metadata validity, deep learning image intelligence, real-time atmospheric conditions, and retrospective satellite precipitation into independent, scientifically bounded evidence pipelines.

### Primary Objectives
- **Civic Accessibility:** Deliver a clean, understandable, professional public web interface for Pune residents without exposing internal database errors, developer telemetry, or raw stack traces.
- **Physical Metadata Validation:** Deterministically score every citizen submission at intake through Pratik's pure structural assessment engine.
- **Privacy by Design:** Strip EXIF metadata (GPS tags, camera serial numbers) from uploaded photographs, compute SHA-256 content hashes, and pseudonymize reporter session tokens via HMAC-SHA256.
- **Independent Upstream Telemetry:** Provide real-time ground weather metrics via Open-Meteo with an in-memory spatial cache to shield users from upstream outages and rate limits.
- **Scientific Integrity:** Strictly preserve boundaries between satellite estimates, weather forecasts, citizen observations, and machine learning inferences.

---

## 2. Features and Current Implementation Status

CLIMORA REV 2 features an intuitive, public-facing 5-tab navigation tailored for Pune residents and municipal stakeholders:

| Page / Route | Core Purpose | Implemented Capabilities |
| :--- | :--- | :--- |
| **Home (`/`)** | Situational Overview | Real-time Pune weather telemetry from Open-Meteo, 7-day outlook summary, historical monsoon rainfall summary, and recent community reports feed. |
| **Risk Map (`/map`)** | Geospatial Monitoring | Full-viewport Leaflet map with CartoDB Dark Matter / OpenStreetMap tiles (zero API key watermarks). Displays PMC core boundary, 1,168 500m spatial indexing units, NASA IMERG precipitation choropleth cells, and citizen observation pins with an interactive 30-min timeline player and **Reset to Pune** control. |
| **Report an Incident (`/report`, `/observations`)** | Civic Incident Intake | Mobile-first citizen reporting form with one-click GPS coordinate capture, local landmark selector, dynamic incident severity tags, physical structural sanity validation, and photo upload (up to 5MB) with client-side preview and EXIF privacy stripping. |
| **Alerts & Updates (`/alerts`)** | Civic Advisories | Dedicated advisory board distinguishing active meteorological warnings, verified high-severity ground reports, and historical rainfall archives, backed by honest empty-state messaging when no active hazards exist. |
| **About CLIMORA (`/about`, `/limitations`)** | Platform Mission & Governance | Plain-language explanation of platform mission, study area boundaries (15 PMC administrative wards), data source licenses, and 5 formal scientific disclosures. |
| **Weather & Retrospective Rainfall (`/weather`, `/rainfall`)** | Atmospheric Telemetry | Real-time atmospheric metrics (temperature, humidity, precipitation rate, wind) with 7-day forecast cards alongside the July 2024 monsoon archive player. |

---

## 3. Architecture and Data Flow

```
                                [ Browser Client: React 18 + Vite ] (Port 5173)
                                           │
                   ┌───────────────────────┴───────────────────────┐
                   ▼                                               ▼
         [ Express REST Gateway ] (Port 3001)             [ Leaflet Spatial Maps ]
                   │                                               │
    ┌──────────────┼──────────────────────────────┐                │
    ▼              ▼                              ▼                ▼
[ Open-Meteo ]  [ Structural Engine ]  [ Image Privacy Pipeline ]  [ 500m Grid ]
Live Weather    Pratik's Physical      EXIF APP1 Strip, Magic     Pune PMC
10-min Cache    Assessment Rules       Bytes & SHA-256 Dedupe     Boundary
                                                  │
                                                  ▼
                                [ Python ML Inference Server ] (Port 5001)
                                MobileNetV3-Large (CUDA GPU: RTX 4050)
                                Confidence Score & Shannon Entropy
```

### Architectural Principles
1. **Decoupled Evidence Pipelines:** Retrospective satellite measurements (~10km), live atmospheric conditions (Open-Meteo), and citizen ground evidence are processed independently.
2. **Synchronous Structural Assessment:** Every citizen submission is evaluated deterministically at intake before persistence.
3. **Privacy by Design:** Raw session tokens and device identifiers are never stored; reporter references are derived via HMAC-SHA256. EXIF GPS and camera metadata are stripped before filesystem storage.
4. **Isolated Database Perimeter:** PostgreSQL development and testing are strictly isolated on port `5433`; port `5432` is strictly prohibited.
5. **Non-Blocking Resilience:** If PostgreSQL or the ML inference server is offline, the web frontend remains interactive, showing clear, graceful status indicators rather than white-screen crashes.

---

## 4. Complete Technology Stack

| Layer | Technologies | Key Libraries & Runtimes |
| :--- | :--- | :--- |
| **Frontend UI** | React 18, TypeScript, Vite | React Router v7, Lucide Icons, Leaflet, Vitest |
| **Backend Gateway** | Node.js 24 (ESM), Express 4 | Zod, Busboy, Helmet, CORS, pg, supertest |
| **Machine Learning** | Python 3.13.5, PyTorch 2.6.0+cu124 | torchvision 0.21.0, Pillow, NumPy 2.x, CUDA 12.4 |
| **Hardware Acceleration** | NVIDIA GeForce RTX 4050 Laptop GPU | 6GB VRAM, Tensor Cores (Warm latency: ~27ms) |
| **Database & GIS** | PostgreSQL 15+, PostGIS 3.3+ | EPSG:4326 (WGS84) & EPSG:32643 (UTM 43N) |
| **Upstream Telemetry** | Open-Meteo API | CC-BY 4.0 License, in-memory spatial cache (~1.1km) |
| **Satellite Ingestion** | NASA Earthdata GPM IMERG V07B | HDF5 Granule format, h5wasm parser |

---

## 5. Repository Structure

```
D:\Climate_Witness_Rev2
├── .env.example               # Root unified environment template
├── .gitignore                 # Validated repository ignore configuration
├── README.md                  # Consolidated authoritative project documentation
├── RULES.md                   # Frozen structural assessment rules & invariant specs
├── backend/
│   ├── .env.example           # Backend environment template (Port 3001, DB 5433)
│   ├── package.json           # Express dependencies (busboy, pg, zod, helmet)
│   ├── src/
│   │   ├── app.js             # Express application factory & middleware chain
│   │   ├── server.js          # HTTP server listener (Port 3001)
│   │   ├── config/            # Database pool (db.js) and env validator (env.js)
│   │   ├── controllers/       # HTTP controllers (observations, images, weather, health)
│   │   ├── ingestion/         # IMERG granule downloader, grid generator, HDF5 parser
│   │   ├── middleware/        # Error handler, logger, request ID, not found
│   │   ├── repositories/      # Least-privilege SQL repositories (observations, images)
│   │   ├── routes/            # Express route definitions
│   │   ├── services/          # Business logic & Pratik's structural assessment engine
│   │   ├── utils/             # Image inspector (magic bytes, EXIF APP1 stripper)
│   │   └── validators/        # Strict Zod schemas for observations, weather, images
│   └── tests/
│       ├── fixtures/          # Synthetic image buffers (imageFixtures.js)
│       ├── integration/       # PostGIS DB integration tests (isolated test DB)
│       └── unit/              # 190 unit and degradation tests (100% pass)
├── data/
│   ├── pmc_admin_wards_2017.geojson  # Verified PMC boundary (15 administrative wards)
│   └── raw/nasa_gpm_imerg/           # Baseline NASA HDF5 granules & manifest
├── database/
│   ├── 001_core_revised.sql          # PostGIS schemas, tables, triggers
│   ├── 002_integrity_and_roles.sql   # Role permissions, append-only triggers
│   ├── 003_imerg_provenance_metadata.sql # NASA granule provenance tracking
│   └── 004_observation_images.sql    # Image metadata and classification tables
├── datasets/                         # Research datasets, annotations, and Phase 3 manifests
├── frontend/
│   ├── .env.example           # Frontend environment template (VITE_API_BASE_URL)
│   ├── package.json           # React 18, Vite, Vitest dependencies
│   ├── src/
│   │   ├── App.tsx            # Main application component & routes
│   │   ├── api/               # Typed client & API response definitions
│   │   ├── components/        # Layout, common cards, and dashboard widgets
│   │   ├── pages/             # Overview, Map, Observations, Report, Weather, About
│   │   └── test/              # 11 Vitest test suites (39 tests passed)
│   └── vite.config.ts         # Vite configuration with proxy to port 3001
├── ml_service/
│   ├── inference.py           # Unified CLI and HTTP inference server (Port 5001)
│   ├── requirements.txt       # Python dependencies (numpy, pillow, typing_extensions)
│   ├── experiments/           # Production checkpoints (model_v2_best.pth)
│   ├── tests/                 # Inference server test suite (11 passed)
│   └── training/              # MobileNetV3-Large training and evaluation code
├── test_data/
│   └── nasa_imerg_sample_20240725.json # Authoritative unit test fixture for IMERG
├── tools/
│   ├── dataset_annotation/    # Data annotation utilities
│   ├── dataset_splitting/     # Stratified split tools
│   └── negative_dataset_review/# Hard negative inspection pipeline
└── uploads/                   # Runtime image upload directory (.gitkeep preserved)
```

---

## 6. Installation and Setup

### Prerequisites
- **Node.js:** `>= 20.0.0` (Tested on Node.js 24.18.0 / 22.21.1)
- **Python:** `3.13.5` (or `3.12+`) with virtualenv support
- **NVIDIA GPU (Recommended):** CUDA 12.4+ driver (Tested on NVIDIA GeForce RTX 4050 Laptop GPU)
- **PostgreSQL / PostGIS (Optional for live DB features):** PostgreSQL 15+, PostGIS 3.3+ on port `5433`

### Multi-Terminal Execution Runbook

To run CLIMORA locally across its decoupled ports, open **three separate terminals** from the repository root (`D:\Climate_Witness_Rev2`):

#### Terminal 1: Python ML Inference Service (Port 5001)
```powershell
# Activate ML virtual environment and launch server
& "ml_service\.venv\Scripts\python.exe" ml_service\inference.py --server --port 5001
# Expected: CLIMORA Inference Server running on http://127.0.0.1:5001
```

#### Terminal 2: Express Backend Gateway (Port 3001)
```powershell
cd backend
npm install
Copy-Item .env.example .env
npm start
# Expected: [Climate Witness] Backend service listening on port 3001
```

#### Terminal 3: React Vite Web Frontend (Port 5173)
```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
# Expected: Local: http://localhost:5173/
```

### Service Port Map
| Service | URL / Port | Technology | Purpose |
| :--- | :--- | :--- | :--- |
| **Frontend UI** | `http://localhost:5173` | React 18, Vite | Citizen public web portal & interactive risk map |
| **Backend REST API** | `http://localhost:3001` | Express, Node.js | Gateway, Open-Meteo proxy, image sanitization |
| **ML Inference Service** | `http://127.0.0.1:5001` | PyTorch, CUDA | MobileNetV3-Large flood image classifier |
| **PostgreSQL Database** | `127.0.0.1:5433` | PostGIS 3.3 | Isolated storage (**Port 5432 is strictly prohibited**) |

---

## 7. Environment Configuration

All configuration is managed through environment files based on audited `.env.example` templates. **Never commit `.env` files to Git.**

### Backend Configuration (`backend/.env`)
```bash
NODE_ENV=development
PORT=3001
CORS_ORIGIN=http://localhost:5173

# Database Connection (Dedicated port 5433, NEVER 5432)
PGHOST=127.0.0.1
PGPORT=5433
PGDATABASE=climate_witness_dev
PGUSER=cw_app
PGPASSWORD=placeholder_app_password
PGMAX_CONNECTIONS=10
PGIDLE_TIMEOUT_MS=30000
PGCONNECTION_TIMEOUT_MS=5000

# Security & Pseudonymization
HMAC_SECRET=placeholder_hmac_secret_key_minimum_32_chars_for_trusted_reporting

# Storage & ML Service Endpoint
IMAGE_UPLOAD_DIR=uploads
ML_INFERENCE_URL=http://127.0.0.1:5001/classify

# Logging
LOG_LEVEL=info
```

### Frontend Configuration (`frontend/.env`)
```bash
# Vite proxy route (defaults to /api/v1 for localhost:3001 proxying)
VITE_API_BASE_URL=/api/v1
```

---

## 8. Database Setup and Migration Instructions

CLIMORA uses PostgreSQL 15+ with PostGIS 3.3+. Development and testing are strictly isolated on **port 5433**.

> [!CAUTION]
> **Port 5432 is strictly prohibited.** Backend code contains fatal assertions that immediately abort execution if a connection to port 5432 is attempted (`databaseSafety.test.js`).

### Schema Architecture
- [`database/001_core_revised.sql`](database/001_core_revised.sql): Core study area polygons, 500m spatial units, immutable observations, environmental measurements, and triggers.
- [`database/002_integrity_and_roles.sql`](database/002_integrity_and_roles.sql): Defines the least-privilege `cw_app` role (SELECT, INSERT only; UPDATE and DELETE forbidden via `forbid_mutation()` trigger).
- [`database/003_imerg_provenance_metadata.sql`](database/003_imerg_provenance_metadata.sql): Ingestion batch tracking and granule SHA-256 integrity logs.
- [`database/004_observation_images.sql`](database/004_observation_images.sql): Image metadata, EXIF stripping records, SHA-256 deduplication constraints, and Model V2 classification audit tables.

### Applying Migrations (Isolated Test Database on Port 5433)
```powershell
# Set execution target
$env:PGPORT="5433"
$env:PGUSER="postgres"

# Execute schema scripts in numerical order
psql -h 127.0.0.1 -p 5433 -U postgres -d climate_witness_dev -f database/001_core_revised.sql
psql -h 127.0.0.1 -p 5433 -U postgres -d climate_witness_dev -f database/002_integrity_and_roles.sql
psql -h 127.0.0.1 -p 5433 -U postgres -d climate_witness_dev -f database/003_imerg_provenance_metadata.sql
psql -h 127.0.0.1 -p 5433 -U postgres -d climate_witness_dev -f database/004_observation_images.sql
```

---

## 9. PostgreSQL / PostGIS Configuration

### Least-Privilege Role Model
The application connects strictly as `cw_app`:
- Granted `CONNECT` on `climate_witness_dev`.
- Granted `USAGE` on schema `public`.
- Granted `SELECT`, `INSERT` on operational tables (`observations`, `observation_images`, `spatial_units`, `environmental_measurements`).
- Explicitly denied `UPDATE`, `DELETE`, `DROP`, `TRUNCATE`, and `ALTER`.
- Database triggers (`forbid_mutation()`) abort any row updates, enforcing an append-only audit trail.

### Spatial Reference Systems
- **EPSG:4326 (WGS 84):** Canonical storage coordinate system for GeoJSON outputs, mobile GPS coordinates, and OpenStreetMap base layers.
- **EPSG:32643 (UTM Zone 43N):** Projected planar coordinate system used by `generateGrid.js` for calculating equal-area 500m × 500m cells across the Pune Municipal Corporation study area.

---

## 10. Historical NASA GPM IMERG Integration

### NASA GPM IMERG Ingestion
- **Dataset:** NASA Global Precipitation Measurement (GPM) IMERG V07B Half-Hourly Early/Late Run.
- **Reference Event:** Pune Monsoon Flash Floods of 22–26 July 2024.
- **Granule Archive:** 240 consecutive half-hourly HDF5 granules (`data/raw/nasa_gpm_imerg/`).
- **Parsing:** Extracted using WebAssembly HDF5 (`h5wasm`) and projected onto PMC's 500m spatial grid.

### Scientific Boundaries & Disclosures
> [!IMPORTANT]
> **Spatial Resolution Caveat:** NASA GPM IMERG estimates are delivered on a 0.1° (~10 km) regular grid. Mapping satellite precipitation onto 500m cells is a spatial indexing convention, **NOT a downscaled micro-drainage hydraulic model**.
> Historical satellite precipitation must **NEVER** be presented as real-time weather or street runoff.

---

## 11. Live Weather Integration

CLIMORA integrates real-time ground atmospheric telemetry from the **Open-Meteo Weather API** to provide localized context for citizen flood reports.

### Features
1. **Live Parameters:** Temperature (°C), apparent temperature, relative humidity (%), precipitation rate (mm/h), rain (mm), WMO weather interpretation code, and wind speed/direction.
2. **Spatial In-Memory Cache:** Grid-snaps queries to ~1.1km ($0.01^\circ$ precision) with a **10-minute TTL**. Cache hits return in **< 1 ms**, shielding users from upstream rate limits.
3. **7-Day Weather Outlook:** Daily max/min temperatures, precipitation totals, and daily precipitation probability.
4. **Resilience & Graceful Degradation:** If upstream Open-Meteo fails or times out, the backend returns structured 502/504 errors without crashing. The frontend displays an inline non-blocking alert badge.
5. **Licensing Attribution:** Open-Meteo data is provided under **CC-BY 4.0** with explicit attribution displayed in the UI.

---

## 12. Citizen Observation Workflow

```
[ Citizen Report Form ]
      │ (POST /api/v1/observations)
      │ Headers: Idempotency-Key (UUID), X-Session-ID (UUID)
      ▼
[ Express API Gateway ] ────► [ Pratik's Structural Assessment Engine ]
      │                       (Synchronous evaluation: score, flags, status)
      ▼
[ PostgreSQL Database ] ◄──── (Atomic transaction: observation + assessment)
      │
      │ (POST /api/v1/observations/:id/images)
      ▼
[ Privacy Sanitizer ] ───────► Strips EXIF APP1 (GPS, camera serials), checks magic bytes
      │
      │ (POST /classify)
      ▼
[ Python ML Server ] ────────► MobileNetV3-Large (Confidence % + Shannon Entropy H)
```

### Steps in the Workflow
1. **Idempotent Submission:** Citizen client generates a UUID `Idempotency-Key` and `X-Session-ID`. Submits type, severity, timestamp, coordinates, and description.
2. **Synchronous Structural Assessment:** The backend immediately invokes Pratik's deterministic assessment engine. If checks pass, status is `passed_structural_checks`.
3. **Atomic Persistence:** Observation and assessment records are committed together in a single transaction.
4. **Image Upload & Privacy Sanitization:** Citizen attaches a photograph. The backend verifies JPEG/PNG/WebP magic bytes, strips all EXIF APP1 metadata, and computes a SHA-256 content hash.
5. **ML Image Classification:** The sanitized image buffer is classified by Model V2, returning prediction (`flooded` vs `non_flooded`), decision (`flood_detected`, `no_flood_detected`, `uncertain`), confidence, and Shannon entropy.

---

## 13. Image Upload and Image-Classification Pipeline

### Pipeline Steps
1. **Multer Streaming Intake:** Accepts `multipart/form-data` with a strict **5 MB limit** per file.
2. **Magic Byte Verification:** Inspects the first 12 bytes of the buffer to verify file type (JPEG: `FF D8 FF`, PNG: `89 50 4E 47 0D 0A 1A 0A`, WebP: `52 49 46 46 ... 57 45 42 50`). Mismatched file extensions or spoofed MIME types are rejected with HTTP 400.
3. **EXIF APP1 Stripping:** Iterates through JPEG markers; strips `0xFFE1` (APP1 containing GPS coordinates, camera model, and timestamp) before writing to disk.
4. **Content Deduplication:** Computes a SHA-256 checksum over the raw image bytes. Duplicate uploads are recognized and reference existing stored records.
5. **Inference Forwarding:** Dispatches sanitized binary stream via HTTP POST to `http://127.0.0.1:5001/classify`.

---

## 14. ML Architecture and Training Methodology

Ground-level flood verification uses a fine-tuned **MobileNetV3-Large** convolutional neural network (`ml_service/experiments/ground_level_classifier/experiment_v2_augmented/model_v2_best.pth`).

### Model Architecture
- **Backbone:** MobileNetV3-Large pre-trained on ImageNet-1K.
- **Classifier Head:** Hard-Swish activation $\rightarrow$ Dropout ($p=0.2$) $\rightarrow$ Linear layer ($1280 \rightarrow 2$).
- **Input Dimensions:** $3 \times 224 \times 224$ normalized using ImageNet mean `[0.485, 0.456, 0.406]` and std `[0.229, 0.224, 0.225]`.

### Training Methodology
- **Loss Function:** Cross-Entropy Loss with class weighting to penalize false flood alerts.
- **Optimizer:** AdamW with learning rate $\eta = 1 \times 10^{-4}$ and weight decay $1 \times 10^{-2}$.
- **Data Augmentation:** Random horizontal flip, color jitter (brightness 0.2, contrast 0.2, saturation 0.2), random affine rotation ($\pm 10^\circ$).
- **Hard Negative Mining:** Integrated clean non-flooded wet road scenes from ETH Zurich ACDC (rain/fog) to suppress spurious false positives caused by wet asphalt reflections.

---

## 15. Model Evaluation Results and Limitations

### Checkpoint Integrity & File Verification
- **Model Checkpoint Path:** `ml_service/experiments/ground_level_classifier/experiment_v2_augmented/model_v2_best.pth`
- **File Size:** `50,811,794` bytes (48.46 MiB)
- **SHA-256 Hash:** `CD7244E0FBF877E732F07EC3EBB99581E099668041C9431A1666B4F7456C784D`
- **Baseline V1 SHA-256:** `BB5C65DD2C25D687526301AA79EB6F34DED5FFC30A47E9DCDFEBCB60FFED1124`

### Benchmark Performance
| Test Split | Total Samples | Accuracy | Macro F1 | Flooded Precision | Flooded Recall |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **AlleyFloodNet Test (In-Domain)** | 167 | **89.82%** | **0.898** | 0.910 | 0.885 |
| **Phase 3R Test (Real Ground Transfer)** | 70 | **74.29%** | **0.741** | 0.763 | 0.725 |

### Scientific Disclosures & Limitations
> [!WARNING]
> 1. **Uncalibrated Confidence:** Raw softmax output is a heuristic model confidence score ($\tau = 0.65$ operational decision threshold). It is **NOT** a calibrated Bayesian posterior flood probability.
> 2. **Shannon Entropy ($H$):** Entropy ($H = -\sum p_i \log_2 p_i$) quantifies prediction ambiguity / dispersion across classes. It is **NOT** flood likelihood or predictive accuracy.
> 3. **ACDC Academic License:** Rain negative images from ETH Zurich ACDC are licensed strictly for non-commercial academic research. Commercial deployments must withhold ACDC imagery.
> 4. **No Autonomous Dispatch:** Image classification alone never triggers emergency sirens or automated municipal dispatches; it serves purely as corroborative evidence.

---

## 16. Structural Assessment Integration

Developed by **Pratik**, the Structural Assessment Engine (`backend/src/services/structuralAssessmentEngine.js`) is a deterministic, pure function that evaluates citizen report metadata before database insertion.

### Evaluation Rules (RULES.md)
1. **Fatal Invariants:**
   - Missing required coordinates or out-of-range latitude/longitude $\rightarrow$ `rejected`.
   - Missing or invalid observation type $\rightarrow$ `rejected`.
   - Future timestamp exceeding 5 minutes clock drift $\rightarrow$ `rejected`.
2. **Description Quality Scoring:**
   - Length $\ge 50$ chars: 0 deduction.
   - Length 10–49 chars: $-0.15$ deduction.
   - Length $< 10$ chars or empty: $-0.30$ deduction.
3. **Location Accuracy Scoring:**
   - GPS accuracy $\le 30$m or `pin_drop`: 0 deduction.
   - GPS accuracy 31–100m: $-0.10$ deduction.
   - GPS accuracy 101–200m: $-0.20$ deduction.
   - GPS accuracy $> 200$m: $-0.30$ deduction + `uncertain_location` flag.
4. **Temporal Freshness Scoring:**
   - Age $\le 6$ hours: 0 deduction.
   - Age 6–24 hours: $-0.10$ deduction.
   - Age 24–48 hours: $-0.25$ deduction.
   - Age $> 48$ hours: $-0.25$ deduction + `stale_observation` flag $\rightarrow$ forces `needs_review`.
5. **Status Precedence:** `rejected` $>` `needs_review` $>` `passed_structural_checks`. A quality score below 0.50 automatically transitions the report to `needs_review`.

---

## 17. Frontend Routes and Components

The frontend is built with React 18, TypeScript, Vite, and React Router v7.

### Application Routes
- `/`: Home Overview (`OverviewPage.tsx`)
- `/map`: Interactive Risk Map (`MapPage.tsx`)
- `/report`: Report Incident Form (`ReportIncidentPage.tsx`)
- `/observations`: Citizen Observation Intake (`ReportIncidentPage.tsx`)
- `/alerts`: Civic Alerts & Advisories (`AlertsPage.tsx`)
- `/about`: Platform Mission & Governance (`AboutPage.tsx`)
- `/limitations`: Platform Disclosures (`AboutPage.tsx`)
- `/weather`: Live Telemetry & Forecasts (`WeatherRainfallPage.tsx`)
- `/rainfall`: Historical Satellite Rainfall Player (`WeatherRainfallPage.tsx`)

### Key Components
- **`InteractiveMap.tsx`:** Leaflet dark-theme map rendering PMC boundary, 500m spatial grid, IMERG rainfall choropleth, citizen markers, and Reset to Pune button.
- **`ServiceStatusDeck.tsx`:** 3-panel system status deck displaying process liveness, database readiness, and ML inference service state.
- **`CitizenObservationPanel.tsx`:** Interactive reporting form with GPS capture, structural scoring preview, and photo attachment.
- **`LiveWeatherWidget.tsx`:** Open-Meteo current conditions display with temperature, humidity, wind, and cache badge.
- **`ObservationsFeed.tsx`:** Real-time feed of recent community reports with structural score badges and severity indicators.

---

## 18. API Documentation and Endpoint Examples

All endpoints are versioned under `/api/v1`.

### System Health
```bash
# Process Liveness
curl http://localhost:3001/api/v1/health
# Response: {"status":"healthy","uptime":142.5,"timestamp":"2026-11-06T00:00:00Z"}

# Dependency Readiness
curl http://localhost:3001/api/v1/ready
# Response (DB connected): {"status":"ready","database":"connected","timestamp":"..."}
# Response (DB offline): 503 Service Unavailable {"status":"unhealthy","database":"disconnected"}
```

### Study Area & Spatial Grid
```bash
# List Study Areas
curl "http://localhost:3001/api/v1/study-areas?active=true"

# Get 500m Grid Cells
curl "http://localhost:3001/api/v1/study-areas/pmc_core_2017/spatial-units?format=geojson&limit=1200"
```

### Live Weather (Open-Meteo)
```bash
# Current Weather for Pune
curl "http://localhost:3001/api/v1/weather/current?lat=18.5204&lon=73.8567"

# 7-Day Forecast Outlook
curl "http://localhost:3001/api/v1/weather/forecast?lat=18.5204&lon=73.8567&hourly=true"
```

### Citizen Observations
```bash
# Submit an Observation
curl -X POST http://localhost:3001/api/v1/observations \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: a1b2c3d4-e5f6-7890-abcd-ef1234567890" \
  -H "X-Session-ID: session-uuid-1234" \
  -d '{
    "observationType": "flood_report",
    "reportedSeverity": "high",
    "description": "Water logging near Alka Talkies junction reaching curb level",
    "latitude": 18.5158,
    "longitude": 73.8478,
    "locationAccuracyM": 15,
    "observedAt": "2024-07-25T10:30:00.000Z"
  }'

# List Observations
curl "http://localhost:3001/api/v1/observations?limit=50"
```

### Image Intelligence
```bash
# Upload and Classify Image
curl -X POST http://localhost:3001/api/v1/observations/obs-123/images \
  -F "image=@photo.jpg;type=image/jpeg"

# Retrieve Sanitized Image (EXIF Stripped)
curl http://localhost:3001/api/v1/images/img-456/sanitized --output sanitized.jpg
```

---

## 19. Testing Commands and Verification

CLIMORA maintains an authoritative testing ledger with **240 passing tests across all test suites (100% pass rate)**:

### 1. Frontend Test Suite (Vitest)
```powershell
npm --prefix frontend test -- --run
# 11 test files passed (39/39 tests passed) in ~6.7s
```

### 2. Frontend Production Build Compilation
```powershell
npm --prefix frontend run build
# Compiles 2,578 modules into dist/ in ~714ms with zero errors
```

### 3. Backend Hermetic Unit & Degradation Tests (Node.js Native Runner)
```powershell
cd backend
node --test `
  tests/unit/weatherService.test.js `
  tests/unit/structuralAssessmentEngine.test.js `
  tests/unit/observationController.test.js `
  tests/unit/observationValidator.test.js `
  tests/unit/observationService.test.js `
  tests/unit/imageController.test.js `
  tests/unit/imageUpload.test.js `
  tests/unit/databaseSafety.test.js `
  tests/unit/env.test.js `
  tests/unit/errors.test.js `
  tests/unit/validateAcquiredImerg.test.js `
  tests/unit/studyAreaIngestion.test.js `
  tests/unit/imergHdf5Parser.test.js `
  tests/integration/dbReadinessFailure.test.js
# 14 test suites passed (190/190 tests passed) in ~30s
```

### 4. Python ML Inference Server Regression Tests
```powershell
python ml_service/tests/test_inference_server.py
# 11/11 tests passed in 5.39s (including client disconnect tests)
```

---

## 20. Deployment Instructions

### Multi-Process Production Layout
For deployment on an Ubuntu 22.04 LTS or Windows Server host:

1. **Reverse Proxy (Nginx / Cloudflare):**
   - Routes `/api/v1/*` to Express Backend on `http://127.0.0.1:3001`.
   - Serves static frontend assets (`dist/`) directly with gzip/brotli compression.
2. **Process Supervision (systemd / PM2):**
   - **`climora-backend`:** `node src/server.js` with `NODE_ENV=production`.
   - **`climora-ml`:** `python inference.py --server --port 5001` with virtualenv and CUDA access.
3. **Database Security:**
   - Dedicated PostGIS database instance on private network.
   - Run backend strictly under least-privilege `cw_app` credentials.

---

## 21. Security and Data-Protection Considerations

1. **Privacy by Design:** Citizen photographs are stripped of all EXIF APP1 metadata (GPS coordinates, timestamp, camera serials) before storage.
2. **Reporter Pseudonymization:** Raw session IDs and device fingerprints are never stored. The database persists only a one-way HMAC-SHA256 hash using a 32+ character server-side secret (`HMAC_SECRET`).
3. **File Upload Security:** Multer enforces a 5 MB limit. Strict magic-byte inspection verifies file signatures (JPEG, PNG, WebP) to prevent executable upload attacks.
4. **Injection Prevention:** All SQL queries are parameterized via the `pg` driver; no dynamic SQL concatenation is permitted.
5. **Port Safety Guard:** Backend startup logic halts if `PGPORT === 5432` to guarantee complete separation from default system databases.

---

## 22. Dataset Sources, Licensing and Provenance

| Asset / Dataset | Source / Provider | License | Intended Use in CLIMORA |
| :--- | :--- | :--- | :--- |
| **PMC Administrative Boundary** | DataMeet Community (2017) | Open Data Commons ODbL | Baseline geographic extent for the 15 PMC administrative wards. |
| **NASA GPM IMERG V07B** | NASA Earthdata / GES DISC | Open Access (NASA Data Policy) | Retrospective regional precipitation context for 22–26 July 2024. |
| **Open-Meteo Weather API** | Open-Meteo GmbH | Creative Commons CC-BY 4.0 | Real-time temperature, humidity, precipitation, and wind telemetry. |
| **CartoDB Dark Matter / OSM** | OpenStreetMap Contributors | Open Data Commons ODbL | Dark-mode base map tiles for Leaflet geospatial visualization. |
| **AlleyFloodNet** | Research Dataset | Academic / Research Use | In-domain training and evaluation for ground-level flood classification. |
| **Flood10k** | Research Dataset | Academic / Research Use | Candidate pool for flood image classification and hard negatives. |
| **ACDC (Adverse Conditions)** | ETH Zurich | Non-Commercial Academic License | Hard negative mining (wet road / rain scenes without standing flood water). |

---

## 23. Known Limitations and Unimplemented Features

1. **Unsafe-Area Hazard Synthesis (Milestone 4):** Automated aggregation of multi-source evidence into 500m grid cell hazard rankings (`corroborated`, `weak_support`) is modeled in database tables (`database/001_core_revised.sql`) but **unimplemented in active application services**. CLIMORA does NOT fabricate fake flood hazard predictions.
2. **Satellite Spatial Resolution:** NASA GPM IMERG estimates (~10km) provide regional monsoon context; they cannot detect street-level gutter overflows or micro-topography pooling.
3. **Model OOD Generalization:** MobileNetV3-Large was trained on flood datasets and rain hard negatives. It may exhibit elevated Shannon entropy ($H$) when processing nighttime, heavy fog, or underwater lens-distortion photos.
4. **Provisional Study Boundary:** The current boundary represents Pune Municipal Corporation's core 2017 administrative extent (15 wards); peripheral rural villages merged post-2017 are not yet indexed.
5. **Database Port Enforcement:** Development is strictly prohibited on default port 5432 to prevent accidental mutation of host databases.

---

## 24. Current Development Status and Roadmap

- [x] **Milestone 1:** Repository architecture, database schemas, and spatial study area ingestion.
- [x] **Milestone 2:** Authentic NASA GPM IMERG HDF5 ingestion, 500m spatial indexing, and frontend foundation.
- [x] **Milestone 3A:** Citizen observation intake API, structural assessment engine integration, and image upload pipeline.
- [x] **Milestone 3B:** MobileNetV3-Large Model V2 augmented training, CUDA GPU deployment, and live Open-Meteo weather integration.
- [x] **Frontend Redesign & Map Repair:** High-contrast WCAG AAA legend controls, leaflet base map resilience during DB maintenance, and clean public civic UX.
- [ ] **Milestone 4 (Planned):** Multi-source spatial hazard fusion engine (B2 fusion combining half-life decayed IMERG rainfall + live weather precipitation + structurally verified citizen observations + image classification entropy into active grid cell hazard assessments).

---

## Contributors & Ownership

- **Lead Architect & Release Auditor:** Senior Software Architect
- **Physical Structural Assessment Engine:** Pratik (`structuralAssessmentEngine.js`, `RULES.md`)
- **Frontend Architecture & Design System:** Surabhi (`frontend/`)
- **Backend API & Ingestion Architecture:** Nishant (`backend/`)
- **Database Governance & Integrity:** Piyush (`database/`)
