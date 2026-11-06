# CLIMORA — Milestone 4: Unsafe-Area Assessment Technical Documentation

**Target Branch:** `feat/nishant-unsafe-area-assessment`  
**Base Branch:** `main`  
**Evaluation Standard:** Deterministic Multi-Source Hazard Evidence Fusion  
**Spatial Unit:** 500m × 500m EPSG:4326 Indexing Cells  
**Algorithm Identifier:** `B2_qc_fusion` (Version 1.0.0)  

---

## 1. Executive Summary

Milestone 4 implements an explainable, deterministic unsafe-area assessment engine for the Pune Municipal Corporation (PMC) study area. Urban flash flooding during monsoon events is characterized by extreme spatial heterogeneity, rapid temporal evolution, and noisy citizen testimony.

The CLIMORA Milestone 4 engine fuses:
1. **Citizen ground observations** with validated coordinates and timestamps.
2. **Structural QC validation** (Pratik's assessment engine: format validation, quality scores, and syntactic integrity).
3. **Continuous exponential temporal decay** ($3.0\text{h}$ half-life, $24\text{h}$ strict stale cutoff).
4. **Computer vision image classification** (Model V2 inference: flood vs. non-flood vs. water accumulation vs. entropy-based visual ambiguity).
5. **Real-time atmospheric telemetry** (Open-Meteo live precipitation and weather codes).
6. **Regional satellite precipitation footprints** (NASA GPM IMERG V07B $\sim 10\text{ km}$ estimates).

The engine aggregates evidence into 500-meter spatial cells, enforces temporal deduplication (30-minute bucket per reporter), and produces explainable hazard states adhering to the PostgreSQL `hazard_assessments` and `hazard_evidence_links` schemas.

---

## 2. Epistemic Principles and Scientific Integrity

### 2.1. Uncalibrated Heuristics, Not Calibrated Probabilities
In compliance with scientific integrity constraints, assessment scores represent uncalibrated heuristic support scores ($0.0 \dots 1.0$) labeled with `score_kind: 'uncalibrated_heuristic'` or `score_kind: 'none'`. Model inference confidence is never claimed to be a physically calibrated flood probability.

### 2.2. Zero Reports Never Equals Certified Safety
The absence of citizen reports in a 500m cell indicates an observational void, not the absence of physical water. When zero ground reports exist and environmental sensors indicate dry or trace conditions, cells are categorized as `insufficient_evidence` (`score_kind: 'none'`, score `null`) or `low_concern` (`state: 'no_evidence_of_hazard'`).

### 2.3. Guardrails Against False Reassurance (AUD-04)
Cells with no active hazard signal are displayed in neutral slate gray (`#64748B`), never green, with the explicit legend label *"No Active Hazard Signal Detected — Not Certified Safe"*.

### 2.4. Operational Freshness Policy vs. Physical Flood Duration
The 24-hour evaluation window ($t_{\text{stale}} = 24.0\text{ hours}$) is an **operational freshness policy**, NOT an intrinsic physical claim of floodwater persistence. In urban environments, street runoff, gravity drainage, and municipal pumping can evacuate inundation within minutes or hours. The 24-hour window defines the upper temporal bound for operational relevance during an active monsoon monitoring shift. Historical IMERG data (such as the 25 July 2024 Pune cloudburst records) retain their original timestamps and context; when evaluated during current real-time operations, they are explicitly excluded with reason code `EXCLUDED_STALE_AT_VALID_TIME` ($0.0$ contribution) to prevent historical disaster data from corrupting active operational awareness.

### 2.5. Regional Atmospheric Telemetry vs. Cell-Specific Ground Truth (AUD-03)
Coarse atmospheric measurements—Open-Meteo regional point telemetry and NASA GPM IMERG $\sim 10\text{ km}$ area-averaged grids—are propagated across all 500m spatial cells as **regional contextual evidence** (`role: 'contextual'`).
- **No False Downscaling:** The engine makes zero mathematical claim of downscaling $10\text{ km}$ satellite pixels or point meteorological data to 500m street resolution.
- **Contextual Inability to Confirm Inundation:** Atmospheric precipitation indicates meteorological flood *potential*, not street-level ponding, gutter surcharge, or microtopographic water accumulation. Consequently, atmospheric rainfall alone CANNOT independently confirm flooding or escalate a cell to `corroborated` state.

### 2.6. Provisional Engineering Heuristics for Atmospheric Rain Thresholds
The atmospheric precipitation screening values ($7.5\text{ mm/hr}$ and $15.0\text{ mm/hr}$) are **provisional engineering heuristics** implemented as operational software screening parameters:
- **Retraction of False Mathematical Derivation:** An earlier draft incorrectly claimed $7.5\text{ mm/hr}$ was mathematically derived from the IMD 24-hour Heavy Rain category ($64.5\text{ mm} \dots 115.5\text{ mm}$). That claim has been retracted; dividing $64.5\text{ mm}$ across 24 hours yields $\sim 2.69\text{ mm/hr}$, which does not equal $7.5\text{ mm/hr}$.
- **Uncalibrated Heuristics:** These thresholds have not been calibrated against local Pune hydraulic stream gauges or calibrated hydrodynamic overland-flow models. They are provisional software thresholds:
  - $7.5\text{ mm/hr}$: Provisional engineering trigger for notable atmospheric precipitation.
  - $15.0\text{ mm/hr}$: Provisional engineering trigger for high-intensity atmospheric precipitation.
- **Epistemic Limitation:** Regional atmospheric rainfall indicates meteorological potential, not localized street gutter surcharge or microtopographic water accumulation. Consequently, atmospheric rain cannot independently corroborate citizen reports or confirm localized inundation.

### 2.7. Witness Independence & Anti-Collusion Guardrails (AUD-05, AUD-09)
- **Photo-to-Witness Cardinality:** Spatial aggregation bins evidence by reporter identity. Multiple photographs attached to a single report or submitted by the same reporter are grouped together; they count as a single witness submission.
- **Corroboration Strictness:** A single citizen report coinciding with regional rainfall or accompanied by an ML image classification CANNOT be labeled `corroborated`. Multi-source corroboration strictly requires at least $\ge 2$ independent verified witnesses whose reports passed structural QC.
- **Anonymous Report Independence:** Anonymous citizen submissions without authenticated credentials receive distinct IDs (`anon_obs_${id}`) to prevent duplicate collision. However, anonymous submissions have *unverified independence*. Multiple anonymous reports from unverified reporters CANNOT satisfy the multi-witness corroboration requirement alone. If a cell contains $\ge 2$ anonymous reports without verified/identified witnesses, it remains in Rule 4 (`weak_support` / `moderate_concern`, score `0.45`, `RULE_UNVERIFIED_ANONYMOUS_REPORTS`).
- **ML Confidence & Shannon Entropy Semantics:** The computer vision model (Model V2) classifies images into standardized classes (`flood`, `no_flood`, `water_accumulation`, `uncertain`). Image classifications are evaluated with strict entropy gates: predictions with Shannon entropy $> 0.40$ or confidence $< 0.65$ are flagged as `isAmbiguous: true` and cannot contradict citizen reports or trigger positive corroboration. A single report accompanied by a high-confidence ML flood image yields elevated support (`0.55`), but strictly requires secondary verified witness corroboration to reach `corroborated` status.

### 2.8. Strict Database Protection & Fail-Closed Integrity (AUD-06)
All assessments are dynamically computed in memory and serialized without executing unauthorized writes, migrations, or DDL against the protected `climate_witness_dev` database on port 5433 or port 5432. If spatial units cannot be retrieved, a structured 503 `DATABASE_UNAVAILABLE` error is propagated.

---

## 3. Mathematical and Algorithmic Specifications

### 3.1. Exponential Temporal Decay

Ground observations lose epistemic value rapidly as floodwaters recede or are cleared. Let $\Delta t = (t_{\text{ref}} - t_{\text{obs}})$ be the elapsed time in hours between the observation timestamp $t_{\text{obs}}$ and the evaluation cutoff $t_{\text{ref}}$.

$$w(\Delta t) = \begin{cases}
0.0, & \Delta t < 0 \quad (\text{future timestamp guard}) \\
\exp\left(-\frac{\ln(2)}{t_{1/2}} \cdot \Delta t\right), & 0 \le \Delta t \le t_{\text{stale}} \\
0.0, & \Delta t > t_{\text{stale}} \quad (\text{stale cutoff})
\end{cases}$$

- **Half-life ($t_{1/2}$):** $3.0\text{ hours}$ ($\lambda = \frac{\ln(2)}{3.0} \approx 0.23105\text{ h}^{-1}$).
- **Stale Cutoff ($t_{\text{stale}}$):** $24.0\text{ hours}$. Observations older than 24 hours receive weight $0.0$ and reason code `EXCLUDED_STALE_AT_VALID_TIME`.
- **Key milestone weights:**
  - $\Delta t = 0\text{h} \implies w = 1.000$
  - $\Delta t = 1.5\text{h} \implies w \approx 0.707$
  - $\Delta t = 3.0\text{h} \implies w = 0.500$
  - $\Delta t = 6.0\text{h} \implies w = 0.250$
  - $\Delta t = 12.0\text{h} \implies w = 0.0625$
  - $\Delta t > 24.0\text{h} \implies w = 0.0$

### 3.2. Evidence Normalization and Epistemic Roles

Each incoming piece of evidence is mapped to an epistemic role (`supporting`, `contradicting`, `contextual`, `excluded`) and assigned a deterministic reason code:

| Source Type | Trigger Condition | Role | Reason Code | Contribution |
| :--- | :--- | :--- | :--- | :--- |
| `citizen_observation` | Invalid lat/lon coordinates | `excluded` | `EXCLUDED_INVALID_COORDINATES` | $0.0$ |
| `citizen_observation` | Age $> 24\text{h}$ relative to cutoff | `excluded` | `EXCLUDED_STALE_AT_VALID_TIME` | $0.0$ |
| `citizen_observation` | Future timestamp ($\Delta t < 0$) | `excluded` | `EXCLUDED_FUTURE_TIMESTAMP` | $0.0$ |
| `citizen_observation` | Rejected by structural QC | `excluded` | `EXCLUDED_STRUCTURAL_REJECTION` | $0.0$ |
| `citizen_observation` | Passed QC + valid recency | `supporting` | `VALID_CITIZEN_REPORT` | $w \cdot q \cdot s$ |
| `citizen_observation` | QC status `needs_review` | `contextual` | `UNVERIFIED_NEEDS_REVIEW` | $0.5 \cdot w \cdot q \cdot s$ |
| `citizen_observation` | Non-flood image ($\text{entropy} \le 0.40$) | `contradicting` | `IMAGE_CONTRADICTS_FLOOD_REPORT` | $-0.5 \cdot w \cdot q \cdot s$ |
| `live_weather` | Rain $\ge 15.0\text{ mm/hr}$ | `supporting` | `TORRENTIAL_ATMOSPHERIC_RAIN` | $+0.40 \cdot w_{\text{wx}}$ |
| `live_weather` | Rain $\ge 7.5\text{ mm/hr}$ | `supporting` | `HEAVY_ATMOSPHERIC_RAIN` | $+0.25 \cdot w_{\text{wx}}$ |
| `live_weather` | Clear dry weather ($0\text{ mm}$, code 0) | `contradicting` | `DRY_ATMOSPHERIC_CONDITIONS` | $0.0$ |
| `historical_rainfall` | IMERG rain $\ge 15.0\text{ mm/hr}$ (within 24h) | `supporting` | `EXTREME_HISTORICAL_PRECIPITATION_FOOTPRINT` | $+0.30 \cdot w_{\text{imerg}}$ |
| `historical_rainfall` | IMERG rain $\ge 7.5\text{ mm/hr}$ (within 24h) | `supporting` | `HEAVY_HISTORICAL_PRECIPITATION_FOOTPRINT` | $+0.20 \cdot w_{\text{imerg}}$ |
| `historical_rainfall` | IMERG rain $> 24\text{h}$ prior to cutoff | `excluded` | `EXCLUDED_STALE_AT_VALID_TIME` | $0.0$ |

### 3.3. Spatial Aggregation & Deduplication

1. **Cell Binning:** Normalized items are indexed by `spatial_unit_id` ($500\text{m}$ grid).
2. **Anonymous Collision Suppression (AUD-09):** Anonymous submissions without `reporterRef` or `sourceId` use distinct identifiers `anon_obs_${obsId}` (or session identifiers), preventing separate citizen reports from falsely colliding.
3. **30-Minute Deduplication Bucket:**
   $$\text{bucket} = \left\lfloor \frac{\text{epoch\_ms}}{30 \times 60 \times 1000} \right\rfloor \times 30 \times 60 \times 1000$$
   If the same `reporter_ref` submits multiple reports in the same cell within the same 30-minute bucket, subsequent reports are marked `role: 'excluded'`, `reason_code: 'DUPLICATE_OF_GROUP'`, with zero score contribution.
4. **Multi-Witness Convergence:** Convergence requires reports from at least 2 distinct `reporter_ref` entities with verified independence.

### 3.4. Decision Logic & Classification Hierarchy

The assessment engine executes deterministic rules in order of priority:

1. **Rule 1: Insufficient Evidence (`insufficient_evidence`)**
   *Condition:* Zero active citizen observations AND no live weather/sensor data.
   *Output:* `state: 'insufficient_evidence'`, `category: 'insufficient_evidence'`, `score_kind: 'none'`, score: `null`.
2. **Rule 2: No Evidence of Hazard (`no_evidence_of_hazard`)**
   *Condition:* Zero citizen observations AND sensor/weather data confirms light/dry ambient conditions ($< 2.5\text{ mm/hr}$).
   *Output:* `state: 'no_evidence_of_hazard'`, `category: 'low_concern'`, `score_kind: 'uncalibrated_heuristic'`, score: `0.10`.
3. **Rule 3: Multi-Source Corroborated Evidence (`corroborated`)**
   *Condition:* $\ge 2$ independent **verified** witnesses with passed QC.
   *(Regional atmospheric rainfall and ML image classifications CANNOT independently corroborate a single citizen report).*
   *Categories:*
   - **Urgent Review (`urgent_review`):** Critical/high severity claim AND multi-source convergence ($\ge 2$ verified witnesses + flood image, or $\ge 2$ verified witnesses + torrential rain $\ge 15.0\text{ mm/hr}$). Heuristic score: `0.90`.
   - **High Concern (`high_concern`):** Standard multi-source corroboration ($\ge 2$ verified witnesses with passed QC). Heuristic score: `0.75`.
4. **Rule 4: Weak Support (`weak_support`)**
   *Conditions:*
   - Single report + regional heavy rain + ML flood image $\implies$ category: `moderate_concern`, score: `0.60` (`RULE_SINGLE_REPORT_WITH_RAIN_AND_IMAGE`).
   - Single report + regional heavy rain ($\ge 7.5\text{ mm/hr}$ live or $\ge 15.0\text{ mm/hr}$ satellite) $\implies$ category: `moderate_concern`, score: `0.55` (`RULE_SINGLE_REPORT_WITH_REGIONAL_RAIN`).
   - Single report + ML flood image without second witness or heavy rain $\implies$ category: `moderate_concern`, score: `0.55` (`RULE_SINGLE_REPORT_WITH_ML_FLOOD_IMAGE`).
   - Multiple citizen reports with unverified independence (anonymous submissions) without verified witnesses $\implies$ category: `moderate_concern`, score: `0.45` (`RULE_UNVERIFIED_ANONYMOUS_REPORTS`).
   - Single uncorroborated report passed QC $\implies$ category: `moderate_concern`, score: `0.45` (`RULE_SINGLE_UNCORROBORATED_REPORT`).
   - Single report needing review $\implies$ category: `moderate_concern`, score: `0.30` (`RULE_REPORT_NEEDS_QC_REVIEW`).
   - Regional heavy rain without ground observations $\implies$ category: `moderate_concern`, score: `0.35` (`RULE_HEAVY_RAIN_WITHOUT_GROUND_EVIDENCE`).

---

## 4. API Reference

### 4.1. `GET /api/v1/hazards/assessments`

Returns hazard assessments across spatial cells for the PMC study area.

**Query Parameters:**
- `studyAreaId` (string, default: `'1'`): Target study area ID.
- `limit` (integer, default: `100`, max: `200`): Pagination limit.
- `offset` (integer, default: `0`): Pagination offset.
- `bbox` (string, optional): Bounding box filter `minLon,minLat,maxLon,maxLat`.
- `asOf` (string, optional): Evaluation cutoff timestamp (ISO 8601).
- `format` (enum: `'json'` | `'geojson'`, default: `'json'`): Response envelope format.
- `activeOnly` (boolean, default: `false`): Restricts to cells with active concern.

### 4.2. `GET /api/v1/hazards/areas/:areaId/spatial-units/:unitId`

Returns the detailed assessment and evidence provenance graph for a single 500m cell.

---

## 5. Frontend Choropleth and User Experience

In `frontend/src/components/dashboard/InteractiveMap.tsx` and `frontend/src/pages/MapPage.tsx`:
- **Choropleth Layer:** Renders 500m computational cells with category-based cartographic styling:
  - `insufficient_evidence`: `#94A3B8` dashed outline, fill transparent
  - `low_concern`: `#64748B` neutral slate (12% opacity fill) — eliminates green false reassurance (AUD-04)
  - `moderate_concern`: `#F59E0B` (40% opacity amber)
  - `high_concern`: `#EA580C` (55% opacity orange)
  - `urgent_review`: `#DC2626` (70% opacity crimson)
- **Interactive Popup:** Displays cell key, category badge, uncalibrated score, unique witness count, QC passed count, flood image detections, plain-language explanation, and epistemic limitations.
- **Accessible Legend Swatch:** Displays `"No Active Hazard Signal Detected — Not Certified Safe"`.
- **Fault-Tolerant Error Notice (AUD-08):** If the hazard assessment layer encounters an outage, `MapPage.tsx` displays an accessible warning banner while keeping the base map and community reports fully interactive.

---

## 6. Verification and Regression Summary

| Component | Test File | Test Count | Result |
| :--- | :--- | :--- | :--- |
| Temporal Decay | `backend/tests/unit/temporalDecay.test.js` | 4 tests | PASSED |
| Evidence Normalization | `backend/tests/unit/evidenceNormalizer.test.js` | 21 tests | PASSED |
| Spatial Aggregation | `backend/tests/unit/spatialAggregator.test.js` | 9 tests | PASSED |
| Assessment Engine | `backend/tests/unit/hazardAssessmentEngine.test.js` | 16 tests | PASSED |
| Controller & HTTP API | `backend/tests/unit/hazardController.test.js` | 7 tests | PASSED |
| Complete Backend Unit Suite | `backend/tests/unit/*.test.js` (19 suites) | 252 tests | PASSED (0 failures) |
| Map Layer & API Client | `frontend/src/test/HazardAssessmentMap.test.tsx` | 5 tests | PASSED |
| Full Frontend Suite | `frontend/src/test/*.test.tsx` | 111 tests across 16 files | PASSED |
| Frontend Production Build | `npm run build` (`tsc -b && vite build`) | 2584 modules | PASSED (0 errors) |
| ML Inference Server | `ml_service/tests/test_inference_server.py` | 11 tests | PASSED |
