# CLIMORA Milestone 3A — Structural Assessment Engine Rules & Specification

**Status:** Frozen Milestone 3A Specification  
**Module:** `backend/src/services/structuralAssessmentEngine.js`  
**Test Suite:** `backend/tests/unit/structuralAssessmentEngine.test.js`  

---

## 1. Overview and Architectural Boundary

The **Structural Assessment Engine** provides a pure, deterministic, side-effect-free evaluation of citizen-submitted ground observations in CLIMORA (Climate Witness Rev 2).

### Architectural Guardrails
1. **Zero External Dependencies:** Completely independent of HTTP transports, database pools, disk I/O, network requests, and environment-dependent system clocks.
2. **Explicit Reference Time for Replay:** Accepts an optional `referenceTime` parameter (`Date`, ISO 8601 string, or epoch milliseconds). **Deterministic temporal results strictly require passing the same explicit `referenceTime`**. The fallback to system time (`new Date()`) is provided strictly for developer convenience during interactive runtime, and does **not** provide a deterministic replay guarantee.
3. **Completeness Index, NOT Hazard Probability:** The computed score ($S \in [0.00, 1.00]$) is an **uncalibrated structural completeness and data quality index**. It does **not** estimate flood depth, meteorological hazard probability, or physical inundation likelihood.
4. **Decoupled from Weather Integrations:** Live weather APIs (such as Open-Meteo) and historical satellite rainfall grids (NASA GPM IMERG) are explicitly isolated from structural scoring. Structural scoring evaluates citizen report completeness, not meteorological conditions.
5. **Backend Request Validation Authority:** While this engine performs structural invariant checks (such as coordinate ranges, timestamp parseability, and allowed observation types), the Node.js Express backend remains authoritative for upstream schema and request validation (HTTP 400 Bad Request, 422 Unprocessable Entity, and spatial PostGIS polygon boundary checks).

---

## 2. Function Signature

```typescript
function evaluateStructuralValidity(
  input: ObservationSubmissionInput,
  referenceTime?: Date | string | number
): StructuralAssessmentResult;
```

### Parameters
- `input` *(object, mandatory)*: Raw observation submission payload.
- `referenceTime` *(Date | string | number, optional, defaults to `new Date()`)*: Injected evaluation timestamp representing platform receipt or replay cutoff time $T_{\text{cutoff}}$. Deterministic replay and tests must supply this explicitly.

---

## 3. Canonical Input & Output Schemas

### 3.1 Input Schema (`ObservationSubmissionInput`)
The engine accepts standard submission properties across both camelCase and database snake_case naming conventions:

| Field | Types Supported | Required? | Description |
| :--- | :--- | :--- | :--- |
| `observationType` / `observation_type` / `type` | `string` | **Yes** (Fatal) | Must be one of the four database-supported types: `'flood_report'`, `'water_level'`, `'road_condition'`, `'other'`. |
| `description` | `string \| null` | No | Text narrative. Whitespace is trimmed before evaluation. |
| `location` | `object` | **Yes** (Fatal) | Nested location object or top-level coordinate fields. |
| `location.latitude` / `latitude` / `lat` | `number` | **Yes** (Fatal) | WGS 84 latitude in decimal degrees: $[-90.0, 90.0]$. |
| `location.longitude` / `longitude` / `lon` | `number` | **Yes** (Fatal) | WGS 84 longitude in decimal degrees: $[-180.0, 180.0]$. |
| `location.coordinates` | `[number, number]` | Optional | Alternative GeoJSON Point array: `[longitude, latitude]`. |
| `location.accuracyM` / `location_accuracy_m` | `number \| null` | Conditional | Estimated radius of uncertainty in meters ($\ge 0$). Mandatory for `'gps'` method to avoid penalty. |
| `location.method` / `location_method` / `method` | `string` | Optional | Acquisition method: `'gps'`, `'pin_drop'`, `'geocoded'`, `'fixture'`. |
| `observedAt` / `observed_at` / `timestamp` | `Date \| string \| number` | **Yes** (Fatal) | Phenomenon occurrence time. Accepts ISO strings, Date objects, or numeric millisecond timestamps (including epoch `0`). Max 5 minutes in future (clock drift tolerance). |
| `reportedSeverity` / `reported_severity` / `severity` | `string` | Optional | Severity rating: `'low'`, `'moderate'`, `'high'`, `'critical'`. |
| `properties` | `object` | Optional | Key-value dictionary of contextual metadata (e.g. `{ waterDepthCm: 30 }`). |

### 3.2 Canonical Output Schema (`StructuralAssessmentResult`)
The engine returns a single canonical **camelCase** contract. Nishant's backend data layer is responsible for mapping these properties to snake_case columns (`validity_status`, `quality_score`, `reason_codes`) during PostgreSQL persistence:

```json
{
  "validityStatus": "passed_structural_checks",
  "qualityScore": 0.85,
  "flags": [],
  "reasonCodes": [
    "DESCRIPTION_LENGTH_10_TO_49"
  ],
  "checks": {
    "description": {
      "rawLength": 38,
      "trimmedLength": 38,
      "penalty": 0.15,
      "status": "penalized"
    },
    "location": {
      "method": "gps",
      "accuracyM": 20.0,
      "coordinates": { "lat": 18.5204, "lon": 73.8567 },
      "penalty": 0.0,
      "status": "passed"
    },
    "temporal": {
      "observedAt": "2026-10-25T10:00:00.000Z",
      "referenceTime": "2026-10-25T12:00:00.000Z",
      "ageHours": 2.0,
      "penalty": 0.0,
      "status": "passed"
    },
    "severity": {
      "value": "moderate",
      "penalty": 0.0,
      "status": "passed"
    },
    "properties": {
      "keyCount": 2,
      "penalty": 0.0,
      "status": "passed"
    }
  },
  "assessedAt": "2026-10-25T12:00:00.000Z"
}
```

---

## 4. Frozen Scoring Rules

The assessment begins with a base score of **`1.00`**. Specific deductions are applied based on observation completeness across five structural dimensions:

$$\text{RawScore} = 1.00 - P_{\text{desc}} - P_{\text{loc}} - P_{\text{age}} - P_{\text{sev}} - P_{\text{prop}}$$

$$\text{FinalScore} = \text{round}_{2}\left(\text{clamp}(\text{RawScore}, 0.00, 1.00)\right)$$

### 4.1 Description Scoring ($P_{\text{desc}}$)
- **Length $\ge 50$ characters:** No penalty ($P_{\text{desc}} = 0.00$).
- **Length $10 \le L \le 49$ characters:** Deduct **$0.15$** (`DESCRIPTION_LENGTH_10_TO_49`).
- **Length $< 10$ characters or `null`/omitted:** Deduct **$0.30$** (`DESCRIPTION_SHORT_OR_NULL`).

*Note:* Whitespace is trimmed before measuring character length to prevent padding bypasses.

### 4.2 Location Accuracy and Method Scoring ($P_{\text{loc}}$)
- **Accuracy $\le 30$ m OR valid `pin_drop` method:** No penalty ($P_{\text{loc}} = 0.00$).
  - For `pin_drop`, a human observer explicitly located the incident on the cartographic canvas, making GPS sensor accuracy checks non-applicable.
- **Accuracy $> 30$ m through $100$ m ($30 < \text{acc} \le 100$):** Deduct **$0.10$** (`LOCATION_ACCURACY_30M_TO_100M`).
- **Accuracy $> 100$ m through $200$ m ($100 < \text{acc} \le 200$):** Deduct **$0.20$** (`LOCATION_ACCURACY_100M_TO_200M`).
- **Accuracy $> 200$ m:** Deduct **$0.30$** (`LOCATION_ACCURACY_OVER_200M`) and raise review flag `uncertain_location`.
- **Missing required GPS accuracy:** Deduct **$0.30$** (`LOCATION_GPS_ACCURACY_MISSING` / `LOCATION_ACCURACY_MISSING`) and raise review flag `uncertain_location`.

### 4.3 Observation Age Scoring ($P_{\text{age}}$)
Calculated as: $\Delta t = \frac{T_{\text{ref}} - T_{\text{observed}}}{3600 \times 1000} \text{ hours}$.

- **Clock Drift Tolerance ($\Delta t \in [-0.0833, 0.00]$):** Timestamps up to 5 minutes into the future are tolerated as client clock skew. Treated as age $0.0$, no penalty. Aligns with DB constraint `CHECK (observed_at <= received_at + INTERVAL '5 minutes')`.
- **Up to 6 hours ($0.0 \le \Delta t \le 6.0$):** No penalty ($P_{\text{age}} = 0.00$).
- **Over 6 hours through 24 hours ($6.0 < \Delta t \le 24.0$):** Deduct **$0.10$** (`OBSERVATION_AGE_6H_TO_24H`).
- **Over 24 hours through 48 hours ($24.0 < \Delta t \le 48.0$):** Deduct **$0.25$** (`OBSERVATION_AGE_24H_TO_48H`).
- **Over 48 hours ($\Delta t > 48.0$):** Deduct **$0.25$** (`OBSERVATION_AGE_OVER_48H`) and raise review flag `stale_observation`. **Observations older than 48 hours remain in `needs_review`, not `rejected`**, preserving late-arriving disaster cell logs and historical incident records.

### 4.4 Severity Scoring ($P_{\text{sev}}$)
- **Known value (`'low'`, `'moderate'`, `'high'`, `'critical'`):** No penalty ($P_{\text{sev}} = 0.00$). Case-insensitive.
- **Unknown, invalid string, or missing:** Deduct **$0.15$** (`SEVERITY_UNKNOWN_OR_INVALID`).
- *Note:* Critical severity does **not** trigger automatic review triage. Completeness alone dictates scoring.

### 4.5 Properties Scoring ($P_{\text{prop}}$)
- **Non-empty object (`Object.keys(properties).length > 0`):** No penalty ($P_{\text{prop}} = 0.00$).
- **Empty object (`{}`), `null`, or missing:** Deduct **$0.05$** (`PROPERTIES_EMPTY`).

---

## 5. Status Precedence and Review Criteria

The engine assigns one of three authoritative statuses strictly following this precedence hierarchy:

```mermaid
flowchart TD
    Start["Input Observation Payload"] --> CheckFatal{"Fatal Invariant Violation?"}
    CheckFatal -- Yes --> StatusRejected["rejected (Score: 0.0)"]
    CheckFatal -- No --> CalcScore["Compute Penalties & Quality Score"]
    CalcScore --> CheckReview{"Score < 0.50 OR Flags Active?"}
    CheckReview -- Yes --> StatusReview["needs_review"]
    CheckReview -- No --> StatusPassed["passed_structural_checks"]
```

### 1. `rejected` (Fatal Invariant Violations)
If any foundational invariant is violated, evaluation aborts immediately with `validityStatus = 'rejected'`, `qualityScore = 0.0`, and empty flags.

**Fatal Violations:**
1. `FATAL_INVALID_INPUT_PAYLOAD`: Input is `null`, `undefined`, or not a non-array object.
2. `FATAL_INVALID_OBSERVATION_TYPE`: Missing or not one of the four allowed types: `['flood_report', 'water_level', 'road_condition', 'other']`.
3. `FATAL_INVALID_COORDINATES`: Latitude or longitude missing, non-numeric, or outside valid ranges ($\text{lat} \notin [-90, 90]$ or $\text{lon} \notin [-180, 180]$).
4. `FATAL_INVALID_TIMESTAMP`: `observedAt` missing, unparseable, or empty string. (Numeric timestamp `0` is accepted).
5. `FATAL_FUTURE_TIMESTAMP`: `observedAt` is more than 5 minutes ahead of `referenceTime` ($T_{\text{observed}} > T_{\text{ref}} + 5\text{min}$).

### 2. `needs_review`
Assigned when the observation violates operational review thresholds but satisfies fatal invariants:
- **Condition A (Score Threshold):** Clamped and rounded `qualityScore < 0.50`. Automatically raises `low_completeness_score` flag and `SCORE_BELOW_THRESHOLD` reason code.
- **Condition B (Operational Review Flags):** Any review flag is active (e.g. `uncertain_location` due to accuracy $> 200$ m or missing GPS accuracy; `stale_observation` due to age $> 48$ h).
- *Precedence:* Even if `qualityScore >= 0.50`, an active review flag forces `needs_review`.

### 3. `passed_structural_checks`
Assigned when the observation has no fatal invariant violations, achieves `qualityScore >= 0.50`, and raises zero review flags.

---

## 6. Stable Reason Codes & Review Flags Catalog

### Reason Codes (`reasonCodes`)
| Code | Category | Meaning | Penalty |
| :--- | :--- | :--- | :--- |
| `FATAL_INVALID_INPUT_PAYLOAD` | Fatal Invariant | Payload is not an object or is null/array | Abort / Reject |
| `FATAL_INVALID_OBSERVATION_TYPE` | Fatal Invariant | Observation type missing or unrecognized | Abort / Reject |
| `FATAL_INVALID_COORDINATES` | Fatal Invariant | Lat/Lon missing, NaN, or out of range | Abort / Reject |
| `FATAL_INVALID_TIMESTAMP` | Fatal Invariant | Timestamp missing, empty, or unparseable | Abort / Reject |
| `FATAL_FUTURE_TIMESTAMP` | Fatal Invariant | Timestamp $> 5$ minutes into the future | Abort / Reject |
| `DESCRIPTION_LENGTH_10_TO_49` | Scoring Deduction | Description length between 10 and 49 chars | $-0.15$ |
| `DESCRIPTION_SHORT_OR_NULL` | Scoring Deduction | Description length $< 10$ chars or missing | $-0.30$ |
| `LOCATION_ACCURACY_30M_TO_100M` | Scoring Deduction | Location accuracy between 30.1m and 100m | $-0.10$ |
| `LOCATION_ACCURACY_100M_TO_200M` | Scoring Deduction | Location accuracy between 100.1m and 200m | $-0.20$ |
| `LOCATION_ACCURACY_OVER_200M` | Scoring Deduction | Location accuracy exceeds 200m | $-0.30$ |
| `LOCATION_GPS_ACCURACY_MISSING` | Scoring Deduction | Method is GPS but accuracy is omitted | $-0.30$ |
| `LOCATION_ACCURACY_MISSING` | Scoring Deduction | Method requires accuracy but none provided | $-0.30$ |
| `OBSERVATION_AGE_6H_TO_24H` | Scoring Deduction | Event occurred 6h to 24h prior to reference | $-0.10$ |
| `OBSERVATION_AGE_24H_TO_48H` | Scoring Deduction | Event occurred 24h to 48h prior to reference | $-0.25$ |
| `OBSERVATION_AGE_OVER_48H` | Scoring Deduction | Event occurred over 48h prior to reference | $-0.25$ |
| `SEVERITY_UNKNOWN_OR_INVALID` | Scoring Deduction | Severity is unknown, invalid, or missing | $-0.15$ |
| `PROPERTIES_EMPTY` | Scoring Deduction | Properties object is empty, null, or omitted | $-0.05$ |
| `SCORE_BELOW_THRESHOLD` | Review Condition | Final quality score is strictly below 0.50 | N/A |

### Review Flags (`flags`)
| Flag | Trigger Condition | Status Impact |
| :--- | :--- | :--- |
| `uncertain_location` | Location accuracy $> 200$ m or missing GPS accuracy | Forces `needs_review` |
| `stale_observation` | Observation age $> 48$ hours relative to reference time | Forces `needs_review` |
| `low_completeness_score` | Final score $< 0.50$ | Forces `needs_review` |

---

## 7. Limitations & Scientific Boundary

1. **Uncalibrated Completeness:** The quality score measures data submission completeness and metadata clarity. It is **not** a calibrated posterior probability of flooding.
2. **Positive-Unlabeled (PU) Data Reality:** Citizen reports are inherently sparse. Areas with zero reports must never be assumed dry; absence of evidence is not evidence of absence.
3. **Spatial Containment Decoupling:** Verification of spatial containment within the municipal boundary (`PMC_Pune`) is handled at the database trigger boundary (`observations_before_insert`) using PostGIS polygon predicates, not within this coordinate-range validator.
4. **Weather Decoupling:** Environmental measurements from NASA GPM IMERG or future weather APIs are processed through separate ingestion pipelines and fused at Milestone 4 (Hazard Assessment B2 Fusion). They have no bearing on an individual observation's structural validity.

---

## 8. Open Contract Questions for Project Owner

1. **Age $> 48$ Hours Retention:** Confirmed: observations $> 48$ hours are routed to `needs_review` via the `stale_observation` flag (with $-0.25$ penalty) rather than being rejected outright. This allows archival ingestion runs to succeed without fatal rejection.
2. **Critical Severity Handling:** Confirmed: `reportedSeverity === 'critical'` does not trigger automatic review triage; scoring evaluates structural completeness only.
3. **Canonical Output Naming:** Confirmed: the engine returns canonical `camelCase` properties (`validityStatus`, `qualityScore`, `reasonCodes`, `flags`, `checks`, `assessedAt`). Nishant's backend maps these to database columns in PostgreSQL.
