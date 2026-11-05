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
4. **Computer vision image classification** (Model V2 inference: flood vs. non-flood vs. entropy-based visual ambiguity).
5. **Real-time atmospheric telemetry** (Open-Meteo live precipitation and weather codes).
6. **Regional satellite precipitation footprints** (NASA GPM IMERG V07B $\sim 10\text{ km}$ estimates).

The engine aggregates evidence into 500-meter spatial cells, enforces temporal deduplication (30-minute bucket per reporter), and produces explainable hazard states adhering to the PostgreSQL `hazard_assessments` and `hazard_evidence_links` schemas.

---

## 2. Epistemic Principles and Scientific Integrity

1. **Uncalibrated Heuristics, Not Calibrated Probabilities:**  
   In compliance with scientific integrity constraints, assessment scores represent uncalibrated heuristic support scores ($0.0 \dots 1.0$) labeled with `score_kind: 'uncalibrated_heuristic'` or `score_kind: 'none'`. Model inference confidence is never claimed to be a physically calibrated flood probability.
2. **Zero Reports Never Equals Certified Safety:**  
   The absence of citizen reports in a 500m cell indicates an observational void, not the absence of physical water. When zero ground reports exist and environmental sensors indicate dry or trace conditions, cells are categorized as `insufficient_evidence` (`score_kind: 'none'`, score `null`) or `low_concern` (`state: 'no_evidence_of_hazard'`).
3. **Strict Database Protection:**  
   All assessments are dynamically computed in memory and serialized without executing unauthorized writes, migrations, or DDL against the protected `climate_witness_dev` database on port 5433 or port 5432. The database contract is implemented in `hazardRepository.js` for future migration.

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
| `historical_rainfall` | IMERG rain $\ge 15.0\text{ mm/hr}$ | `supporting` | `EXTREME_HISTORICAL_PRECIPITATION_FOOTPRINT` | $+0.30$ |
| `historical_rainfall` | IMERG rain $\ge 7.5\text{ mm/hr}$ | `supporting` | `HEAVY_HISTORICAL_PRECIPITATION_FOOTPRINT` | $+0.20$ |
| `historical_rainfall` | IMERG rain $< 2.5\text{ mm/hr}$ | `contextual` | `COARSE_RAIN_CONTEXT` | $0.0$ |

### 3.3. Spatial Aggregation & Witness Deduplication

1. **Cell Binning:** Normalized items are indexed by `spatial_unit_id` ($500\text{m}$ grid).
2. **30-Minute Deduplication Bucket:**  
   $$\text{bucket} = \left\lfloor \frac{\text{epoch\_ms}}{30 \times 60 \times 1000} \right\rfloor \times 30 \times 60 \times 1000$$
   If the same `reporter_ref` submits multiple reports in the same cell within the same 30-minute bucket, subsequent reports are marked `role: 'excluded'`, `reason_code: 'DUPLICATE_OF_GROUP'`, with zero score contribution.
3. **Multi-Witness Convergence:** Convergence requires reports from distinct `reporter_ref` entities in independent groups.

### 3.4. Decision Logic & Classification Hierarchy

The assessment engine executes deterministic rules in order of priority:

1. **Rule 1: Insufficient Evidence (`insufficient_evidence`)**  
   *Condition:* Zero active citizen observations AND no live weather/sensor data.  
   *Output:* `state: 'insufficient_evidence'`, `category: 'insufficient_evidence'`, `score_kind: 'none'`, score: `null`.
2. **Rule 2: No Evidence of Hazard (`no_evidence_of_hazard`)**  
   *Condition:* Zero citizen observations AND sensor/weather data confirms light/dry ambient conditions ($< 2.5\text{ mm/hr}$).  
   *Output:* `state: 'no_evidence_of_hazard'`, `category: 'low_concern'`, `score_kind: 'uncalibrated_heuristic'`, score: `0.10`.
3. **Rule 3: Multi-Source Corroborated Evidence (`corroborated`)**  
   *Conditions:*  
   - $\ge 2$ independent witnesses with passed QC; OR  
   - $\ge 1$ report passed QC AND live rain $\ge 5.0\text{ mm/hr}$ or IMERG $\ge 15.0\text{ mm/hr}$; OR  
   - $\ge 1$ report with positive ML flood image detection without visual contradiction.  
   *Categories:*  
   - **Urgent Review (`urgent_review`):** Critical/high severity claim + positive ML flood image or multi-witness torrential rain. Heuristic score: `0.90`.  
   - **High Concern (`high_concern`):** Standard multi-source corroboration. Heuristic score: `0.75`.
4. **Rule 4: Weak Support (`weak_support`)**  
   *Conditions:*  
   - Single uncorroborated report passed QC $\implies$ category: `moderate_concern`, score: `0.45`.  
   - Single report needing review $\implies$ category: `moderate_concern`, score: `0.30`.  
   - Regional heavy rain without ground observations $\implies$ category: `moderate_concern`, score: `0.35`.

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

**JSON Response Schema:**
```json
{
  "data": [
    {
      "studyAreaId": "1",
      "spatialUnitId": "unit-101",
      "cellKey": "cell_500m_101",
      "hazardType": "urban_flooding",
      "validAt": "2026-11-06T12:00:00.000Z",
      "windowStart": "2026-11-05T12:00:00.000Z",
      "evidenceCutoffAt": "2026-11-06T12:00:00.000Z",
      "computedAt": "2026-11-06T12:00:00.000Z",
      "method": "B2_qc_fusion",
      "methodVersion": "1.0.0",
      "configHash": "1bc45eb7b905470b",
      "state": "corroborated",
      "assessmentCategory": "urgent_review",
      "evidenceSupportScore": 0.9,
      "scoreKind": "uncalibrated_heuristic",
      "explanation": "Urgent Review: Multi-source evidence convergence in 500m unit. 2 independent witness(es) reported severe flooding, verified by 1 positive flood image classification(s).",
      "evidenceSummary": {
        "totalEvidenceItems": 3,
        "excludedEvidenceItems": 1,
        "uniqueWitnesses": 2,
        "passedQcCount": 2,
        "floodImageCount": 1,
        "hasLiveWeather": true,
        "hasHistoricalRain": true
      },
      "evidenceLinks": [
        {
          "evidenceId": "obs:obs-101",
          "sourceType": "citizen_observation",
          "observationId": "obs-101",
          "evidenceAssessmentId": "qc-101",
          "measurementId": null,
          "role": "supporting",
          "reasonCode": "VALID_CITIZEN_REPORT",
          "independenceGroup": "grp:w1:2026-11-06T11:30",
          "contribution": 0.82
        }
      ],
      "limitations": [
        "Assessment scores are uncalibrated deterministic heuristics, NOT scientifically validated flood probabilities.",
        "Atmospheric rainfall reflects coarse regional satellite/station telemetry and does NOT measure localized street gutter depths.",
        "Absence of citizen observations must never be interpreted as certified safety from flood hazard."
      ]
    }
  ],
  "meta": {
    "studyAreaId": "1",
    "algorithmVersion": "1.0.0",
    "method": "B2_qc_fusion",
    "referenceTime": "2026-11-06T12:00:00.000Z",
    "pagination": { "total": 1, "limit": 100, "offset": 0, "returned": 1 },
    "scientificDisclaimers": [
      "Assessment scores are uncalibrated deterministic heuristics, NOT calibrated flood probabilities.",
      "Absence of citizen reports does not guarantee safety from localized flooding."
    ]
  }
}
```

### 4.2. `GET /api/v1/hazards/areas/:areaId/spatial-units/:unitId`

Returns the detailed assessment and evidence provenance graph for a single 500m cell.

---

## 5. Frontend Choropleth and User Experience

In `frontend/src/components/dashboard/InteractiveMap.tsx`:
- **Choropleth Layer:** Renders 500m computational cells with category-based cartographic styling:
  - `insufficient_evidence`: `#94A3B8` dashed outline, fill transparent
  - `low_concern`: `#10B981` (25% opacity green)
  - `moderate_concern`: `#F59E0B` (40% opacity amber)
  - `high_concern`: `#EA580C` (55% opacity orange)
  - `urgent_review`: `#DC2626` (70% opacity crimson)
- **Interactive Popup:** Displays cell key, category badge, uncalibrated score, unique witness count, QC passed count, flood image detections, plain-language explanation, and epistemic limitations.
- **Layer Controls:** Toggleable via checkbox `Unsafe Assessment Areas (500m)` with default enabled.
- **Accessible Legend:** Integrated in the map control header with WCAG-compliant high-contrast labels.

---

## 6. Verification and Regression Summary

| Component | Test File | Test Count | Result |
| :--- | :--- | :--- | :--- |
| Temporal Decay | `backend/tests/unit/temporalDecay.test.js` | 4 tests | PASSED |
| Evidence Normalization | `backend/tests/unit/evidenceNormalizer.test.js` | 17 tests | PASSED |
| Spatial Aggregation | `backend/tests/unit/spatialAggregator.test.js` | 6 tests | PASSED |
| Assessment Engine | `backend/tests/unit/hazardAssessmentEngine.test.js` | 8 tests | PASSED |
| Controller & HTTP API | `backend/tests/unit/hazardController.test.js` | 6 tests | PASSED |
| Map Layer & API Client | `frontend/src/test/HazardAssessmentMap.test.tsx` | 4 tests | PASSED |
| Frontend Production Build | `npm run build` (`tsc -b && vite build`) | Full bundle | PASSED (0 errors) |
