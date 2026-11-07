# CLIMORA — Nugen Intelligence AI Model Integration
## PCCOE Indradhanu Hackathon 2026 — AI for Greener Tomorrow

**Project Name:** CLIMORA (Climate Witness Rev 2)  
**Track:** AI for Greener Tomorrow  
**Target Milestone:** Citizen Observation Natural-Language Evidence Interpretation  
**Inference Provider:** Nugen Intelligence (`https://api.nugen.in`)  
**Endpoint:** `https://api.nugen.in/api/v3/inference/chat/completions`  

---

## 1. Executive Summary & Hackathon Purpose

CLIMORA empowers citizens in Pune, India to report localized roadway ponding, drainage overflow, and urban flooding. While the deterministic geospatial engine fuses multi-source sensor and satellite data (NASA GPM IMERG) and MobileNetV3 classifies photos, citizen natural-language text often contains critical context (e.g. "curb overflowing", "cars stuck", "water receding").

The **Nugen Intelligence AI Model Integration** introduces an **AI Evidence Summary** feature to automatically interpret unstructured citizen text into validated, structured evidence without altering or compromising deterministic hazard predictions.

---

## 2. Scientific & Domain Safety Architecture

```
+-----------------------------------------------------------------------+
|                           CITIZEN REPORT                              |
|           "Water accumulation near entrance after heavy rain"         |
+-----------------------------------------------------------------------+
                                |
      +-------------------------+-------------------------+
      |                                                   |
      v                                                   v
+-------------------------------+       +-------------------------------+
|     STRUCTURAL QC ENGINE      |       |      NUGEN AI ASSISTANT       |
|    - Bounding box check       |       |  - Summarize observation      |
|    - Timestamp freshness      |       |  - Categorize condition       |
|    - Anti-replay idempotency  |       |  - Extract reported impact    |
|    - Pseudonymous HMAC ref    |       |  - Flag missing details       |
+-------------------------------+       |  - Recommend human review     |
      |                                 +-------------------------------+
      |                                                   |
      +-------------------------+-------------------------+
                                |
                                v
+-----------------------------------------------------------------------+
|                    EVIDENCE SUMMARY / DASHBOARD                       |
|  - Physical Assessment Score: Passed Structural Checks                |
|  - Computer Vision: MobileNetV3-Large Augmented (EXIF stripped)       |
|  - Nugen AI Evidence: Water Accumulation, Vehicles impeded            |
|  - Multi-witness Fusion: 500m deterministic hazard grid               |
+-----------------------------------------------------------------------+
```

### Safety Guardrails (Strict Domain Separation)
1. **Never Confirms Flooding Alone:** Nugen model outputs are classified as *uncalibrated natural language processing heuristics*. Official hazard escalation requires verified multi-witness corroboration.
2. **Never Declares Safe / Unsafe:** The model cannot certify an area "safe" or "hazard-free".
3. **Puddles != Floods:** Simple water accumulation is restricted to `water_accumulation`, not `flood`.
4. **No Hallucination of Evidence:** Missing depths, times, or locations must be recorded in `missing_information`, never invented.
5. **Human Review Requirement:** Ambiguous or severe descriptions trigger `requires_human_review: true`.

---

## 3. Configuration & Environment

| Variable | Default Value | Description |
|---|---|---|
| `NUGEN_ENABLED` | `false` | Master toggle (fail-closed when false) |
| `NUGEN_API_URL` | `https://api.nugen.in/api/v3/inference/chat/completions` | Standard Nugen chat completion endpoint |
| `NUGEN_API_KEY` | *(Set via `.env`)* | Rotated Bearer authentication secret (never committed) |
| `NUGEN_MODEL_ID` | *(Set via `.env`)* | Aligned model identifier created on Nugen platform |
| `NUGEN_TIMEOUT_MS` | `30000` | Request timeout before throwing 504 `NUGEN_TIMEOUT` |
| `NUGEN_MAX_TOKENS` | `500` | Maximum token ceiling for structured JSON response |

---

## 4. API Specification

### Endpoint: `POST /api/v1/ai/interpret-report`

#### Request Payload:
```json
{
  "description": "A lot of water is accumulating near our society entrance after heavy rain. Cars are having difficulty passing through.",
  "observationId": "123"
}
```

#### Response Payload (200 OK):
```json
{
  "data": {
    "status": "completed",
    "modelId": "YOUR_ALIGNED_MODEL_ID",
    "interpretation": {
      "summary": "Water accumulation reported near a residential society entrance.",
      "reported_condition": "water_accumulation",
      "reported_impact": "Vehicles experiencing difficulty passing through.",
      "reported_time": "After heavy rain",
      "missing_information": [
        "Exact water depth in centimeters or inches",
        "Whether water is still rising or draining"
      ],
      "requires_human_review": true
    },
    "disclaimer": "AI-assisted interpretation of citizen text. Uncalibrated natural language processing; not an official flood confirmation or physical hazard prediction.",
    "latencyMs": 142,
    "timestamp": "2026-11-06T18:00:00.000Z"
  }
}
```

#### Allowed `reported_condition` Categories:
- `flood`: Reported substantial street/road inundation.
- `water_accumulation`: Localized standing water, curb overflows, or puddles.
- `no_flood`: Citizen explicitly reports roads are clear / dry.
- `uncertain`: Ambiguous, conflicting, or unclear language.
- `not_applicable`: Report describes non-hydrological matters (e.g. power lines, wind).

---

## 5. Implementation Files

| Component | File Path | Responsibility |
|---|---|---|
| **System Instructions** | `backend/src/services/nugen/nugenPromptBuilder.js` | Prompt templates, input sanitization, safety guardrails |
| **Output Validator** | `backend/src/services/nugen/nugenResponseValidator.js` | Zod schema parsing, HTML stripping, fallback structures |
| **Inference Service** | `backend/src/services/nugen/nugenInferenceService.js` | Upstream Nugen HTTP client, timeout aborts, status tracking |
| **Controller & Route** | `backend/src/controllers/aiController.js`, `backend/src/routes/aiRoutes.js` | `/api/v1/ai/interpret-report`, `/api/v1/ai/status` |
| **Environment Schema** | `backend/src/config/env.js`, `backend/.env.example` | Runtime Zod validation for NUGEN_* keys |
| **Live Verification CLI**| `backend/scripts/verifyNugenLive.js` | Standalone script for testing live authentication & model output |
| **Frontend Component** | `frontend/src/components/dashboard/AiEvidenceSummary.tsx` | Dark-mode interactive card, badges, retry, original toggle |
| **Frontend API Client** | `frontend/src/api/client.ts`, `frontend/src/api/types.ts` | Typed `interpretReport()` and `getAiStatus()` client methods |
| **Integration UI** | `frontend/src/components/dashboard/ObservationsFeed.tsx`, `CitizenObservationPanel.tsx` | Renders AI Evidence Summary on citizen reports |

---

## 6. Test Verification Matrix

- **Backend Unit Tests:** `backend/tests/unit/nugenInference.test.js` (26/26 passed)
  - Missing API key (500)
  - Missing model ID (500)
  - Service disabled (503 fail-closed)
  - Upstream 401/403 (502 auth error)
  - Upstream 429 (429 rate limit)
  - Upstream 500 (502 upstream error)
  - Timeout abort (504 timeout)
  - Malformed model output / invalid JSON (502 response invalid)
  - Disallowed condition rejection
  - HTML/Script injection stripping
  - Safe fallback interpretation
  - Express API route integration (`GET /status`, `POST /interpret-report`)
- **Backend Full Unit Suite:** 303/303 passed across 25 suites (0 failures).
- **Frontend Vitest Suite:** `frontend/src/test/AiEvidenceSummary.test.tsx` (5/5 passed).
- **Frontend Full Suite:** 116/116 passed across 17 test files (0 failures).
- **Frontend Production Build:** `npm run build` (`tsc -b && vite build`) transformed 2,585 modules with 0 errors.

---

## 7. Instructions for Live Model Activation

When the newly rotated Nugen API key and aligned model ID are ready:

1. In `backend/.env`, set:
   ```env
   NUGEN_ENABLED=true
   NUGEN_API_KEY=nugen_live_secret_key_here
   NUGEN_MODEL_ID=your_aligned_model_id
   ```
2. Verify live connectivity:
   ```bash
   node backend/scripts/verifyNugenLive.js
   ```
3. Start the application:
   ```bash
   # Terminal 1 (Backend)
   cd backend && npm start

   # Terminal 2 (Frontend)
   cd frontend && npm run dev
   ```
4. Access `http://localhost:5173` and click **"Analyze with AI"** on any community report in the **Recent Community Reports** feed or after submitting a report.

