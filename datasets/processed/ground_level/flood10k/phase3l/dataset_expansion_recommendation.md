# CLIMORA Phase 3L — Ground-Level Dataset Expansion Strategy

## 1. Executive Summary & Strategy Context

This document outlines an actionable, phased strategy to expand CLIMORA's ground-level vision training and evaluation assets from the initial alleyway baseline (AlleyFloodNet, 1,110 images) into a robust, generalizable street-flood classification dataset.

### Core Strategic Mandate
The strategy enforces strict separation between:
1. **Verified ground-truth training assets** (human-annotated and audited).
2. **Machine-generated candidate pools** (provisional, unverified triage pools).
3. **Quarantine exclusion pools** (permanently barred from model ingestion).
4. **Planned external acquisition targets** (benchmarks requiring future onboarding).

Under no circumstances should machine-generated candidate labels from Phase 3K be directly ingested into training pipelines without human verification.

---

## 2. Categorical Taxonomy of Data Tiers

To prevent data contamination and leakage across experiments, all current and planned image assets are mapped into five distinct operational tiers:

```
┌────────────────────────────────────────────────────────────────────────┐
│ Tier 1: Verified Ground-Truth Training Assets                          │
│   • AlleyFloodNet Phase 3D Train/Val/Test Splits (1,110 images)        │
│   • Status: FROZEN & CONSUMED. Serves as baseline benchmark.           │
├────────────────────────────────────────────────────────────────────────┤
│ Tier 2: Provisional Human-Reviewed Pilot References                    │
│   • Phase 3J Pilot Cohort (400 images)                                 │
│   • Status: REFERENCE ONLY. Audited by assistant; held for consensus.  │
├────────────────────────────────────────────────────────────────────────┤
│ Tier 3: Machine-Generated Candidate Pools (Unverified)                 │
│   • Phase 3K Proposed Candidate Pool (1,418 images)                    │
│   • Status: PROVISIONAL TRIAGE. Requires human audit before ingestion. │
├────────────────────────────────────────────────────────────────────────┤
│ Tier 4: Permanent Quarantine Exclusion Pool                            │
│   • Phase 3D Flood10K Exclusions (1,023 images: corrupt/watermarks)    │
│   • Phase 3K Filtered-Out Records (2,976 images: memes/graphics/dups)  │
│   • Status: PERMANENTLY EXCLUDED from all training pipelines.          │
├────────────────────────────────────────────────────────────────────────┤
│ Tier 5: Planned External Target Acquisitions                           │
│   • ACDC (Rain/Night Splits), Mapillary Vistas (Puddle/Water Subset)   │
│   • Status: PROPOSED FOR PHASE 4. Subject to licensing clearance.      │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Recommended Planning Targets for Next-Generation Training (v2)

To develop a resilient vision classifier capable of operating on smartphone citizen uploads in diverse weather, the following experimental target counts are recommended for planning purposes. 

> **Important Notice:** These figures represent **experimental planning targets** designed to ensure balanced class distributions and hard-negative representation; they are **not** mathematically or statistically established minimums.

### Planning Distribution Matrix

| Class & Sub-Group | Target Volume | Source Composition | Rationale & Negative Utility |
|:---|:---:|:---|:---|
| **Class 1: Street Flooded** | **2,500** | • AlleyFloodNet Flooded (555)<br>• Curated Flood10K Flooded (1,500)<br>• Civic/Citizen Uploads (445) | Diversifies flood depth, water turbidity, and urban street settings beyond narrow alleyways. |
| **Class 0: Non-Flooded (Total)** | **3,000** | • Sub-groups 0A, 0B, 0C, 0D below | Provides 1.2:1 negative-to-positive ratio to suppress false alarms in non-emergency conditions. |
| ↳ *Sub-group 0A: Dry Street / Sidewalk* | 1,200 | • AlleyFloodNet Non-Flooded (555)<br>• Verified Phase 3K Candidates (~500)<br>• Cityscapes / Civic Cameras (145) | Primary baseline for dry asphalt, concrete paving, road curbs, and pedestrian sidewalks. |
| ↳ *Sub-group 0B: Wet Street (No Flood)* | **1,000** | • Verified Phase 3K Candidates (~100)<br>• ACDC Rain Split (~500)<br>• Mapillary Vistas Rain (~400) | **Critical Hard Negative:** Prevents model from falsely flagging wet asphalt reflections as flood water. |
| ↳ *Sub-group 0C: Ordinary Puddles* | **500** | • Mapillary Vistas Puddle Subset (~350)<br>• Targeted Citizen Photo Collection (~150) | **Boundary Negative:** Inoculates model against localized pothole depressions and gutter runoff. |
| ↳ *Sub-group 0D: Near-Road Outdoor Context* | 300 | • Verified Phase 3K Candidates (~200)<br>• Rural/Park Roadside Views (~100) | Prevents model from overfitting to pure pavement; teaches environmental context. |
| **Total Planned v2 Dataset** | **5,500** | Balanced multi-source composition | Substantially improves real-world deployment robustness. |

---

## 4. Phase-by-Phase Roadmap

### Phase 3M — Human Audit of the 50-Image Priority Queue
- **Action:** Execute manual visual inspection of the 50-image queue prepared in Phase 3L ([`manual_audit_queue.csv`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3l/manual_audit_queue.csv)).
- **Goal:** Verify the precision of `likely_wet_street` and calibrate the heuristic boundary before scaling.

### Phase 4A — Batch Human Verification of Candidate Pool
- **Action:** Load the 1,418 candidates into the Phase 3I review tool. Curators review candidates in priority order (Rank 1: `twitter_hash_id`, Rank 2: `other_normal`, Rank 3: `google_scrape_lma`).
- **Goal:** Yield approximately 400–600 confirmed dry street negatives and identify any authentic wet-street samples.

### Phase 4B — Targeted External Hard-Negative Onboarding
- **Action:** Ingest non-commercial research splits of ACDC (rain/night) and Mapillary Vistas (puddle class) under explicit `CC BY-NC-SA 4.0` provenance tracking.
- **Goal:** Fulfill the 1,000 wet-street and 500 ordinary-puddle negative targets that cannot be sourced from Flood10K.

### Phase 4C — Controlled Multi-Condition Benchmark Split
- **Action:** Establish a multi-source, group-aware benchmark test split featuring dry roads, wet roads, ordinary puddles, and active flood scenes.
- **Rule:** The Phase 3F test set remains consumed and frozen. New benchmarks must be established under strict cross-split leakage prevention.

