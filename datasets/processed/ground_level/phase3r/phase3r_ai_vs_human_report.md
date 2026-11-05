# CLIMORA Phase 3R — Independent Human Verification and Provenance Audit Report

**Date:** 2026-11-04  
**Workspace:** `D:\Climate_Witness_Rev2`  
**Execution Context:** CLIMORA Ground-Level Flood Classifier Pipeline  
**Phase:** 3R (Independent Human Verification of Phase 3Q Positive Candidates)  
**Status:** Verification Framework & Interface Established — Queue Loaded (83 Candidates Pending Human Review)  

---

## Executive Summary

Phase 3R executes an authoritative **provenance correction** and establishes an **independent, blind human review interface** for the 83 Flood10K positive candidate images originally inspected during Phase 3Q.

### Critical Provenance Correction
In Phase 3Q, provisional annotations and category classifications were generated directly by Antigravity through automated visual feature extraction and heuristic reasoning. **These were not independently reviewed or validated by an external human annotator.** 

To prevent downstream scientific corruption, Phase 3R establishes the following binding constraints:
1. **Preservation of Phase 3Q Data:** All 83 records from Phase 3Q are preserved verbatim, with their provenance explicitly recorded as `ai_assisted_provisional`.
2. **Prohibition of Premature Ground Truth Claims:** Phase 3Q annotations are strictly forbidden from being treated as confirmed human ground truth or utilized as training labels.
3. **Strict Blind Review Protocol:** To ensure uncorrupted human judgment, the Phase 3R review system completely conceals AI provisional labels, heuristic categories, AI confidence ratings, and AI notes from the human reviewer until after the human has submitted an independent label and confidence rating.
4. **Honest Accounting of Review Status:** Phase 3R tracks review completion state atomically. Unreviewed records remain strictly designated as `pending_human_review`. As of initialization, **0 out of 83 records have been human-reviewed**, and **83 remain pending human review**.

---

## 1. Provenance Audit and Ledger

### 1.1 Source Asset Provenance
The 83 images under audit originate from the stratified review queue created in Phase 3P (`datasets/processed/ground_level/flood10k/phase3p/positive_review_queue.csv`) and annotated provisionally in Phase 3Q (`datasets/processed/ground_level/phase3q/phase3q_positive_annotations.json`).

| Property | Value | Integrity Verification |
| :--- | :--- | :--- |
| **Source Queue** | Phase 3P Positive Review Queue | 83 records stratified across 8 visual strata |
| **Phase 3Q JSON Source** | `phase3q_positive_annotations.json` | SHA-256: `72ec20add1caf7ceff29ed86c7bc93bfe8c6e9743bba970c6ca3459588b12e67` |
| **Phase 3Q CSV Source** | `phase3q_positive_annotations.csv` | SHA-256: `530d0e4540b87c00b20edb869b9d07d20ee5544c67c9ec2440b494023b6b4843` |
| **Image Archive** | `dataset/raw/ground_level/Flood10k/Flood10k.zip` | 10,309 images (Read-Only Streamed) |
| **Assigned Provenance** | `ai_assisted_provisional` | Retained across all Phase 3R records |
| **Initial Human Status** | `pending_human_review` | Enforced for all 83 records |

### 1.2 Baseline and Split Protection
The Phase 3F baseline model weights (`bb5c65dd2c25d687526301aa79eb6f34ded5ffc30a47e9dcdfebcb60ffed1124`) and all associated evaluation splits (AlleyFloodNet, FAS, Phase 3J, Phase 3K, Phase 3L, Phase 3M) remain 100% untouched and byte-identical. Zero model training, fine-tuning, or parameter modification was performed.

---

## 2. Phase 3R Independent Review Interface Architecture

To enable reproducible, tamper-evident human verification, a dedicated review application was designed and implemented at `datasets/processed/ground_level/phase3r/phase3r_review_interface/`.

```
phase3r_review_interface/
├── cli.py               # Command-line interface for status, server launch, and data export
├── review_manager.py    # Core business logic: queue tracking, blind masking, atomic persistence
├── server.py            # Multithreaded HTTP server serving UI and REST API
└── web/
    ├── app.js           # Client application: blind state, hotkeys, post-decision reveal
    ├── index.html       # Responsive review workstation with full-resolution image viewer
    └── style.css        # Clean UI styling with blind mode indicators and visual status badges
```

### 2.1 The Blind Review Workflow
To eliminate confirmation bias where human reviewers simply agree with machine recommendations:
1. **Blind State (Initial):** When an unreviewed record is loaded, the API (`/api/record/<id>` and `/api/records`) masks the AI fields:
   - `ai_label`: `"[HIDDEN - Submit Decision to Reveal]"`
   - `ai_category`: `"[HIDDEN - Blind Review Mode]"`
   - `ai_confidence`: `"[HIDDEN]"`
   - `ai_notes`: `"[HIDDEN]"`
   - `ai_label_revealed`: `False`
2. **Independent Human Input:** The human annotator inspects the uncompressed full-resolution image (streamed directly from `Flood10k.zip`) and inputs:
   - **Verified Label (Mandatory):** One of `flood`, `water_accumulation`, `no_flood`, `uncertain`, `not_applicable`.
   - **Confidence Level (Mandatory):** `high` (clear view), `medium` (moderate view), or `low` (partial occlusion).
   - **Human Reviewer ID (Mandatory):** Unique identifier of the human reviewer (e.g. `reviewer_alex`).
   - **Reviewer Notes (Optional):** Specific visual reasoning regarding pavement boundaries, depth markers, or contamination.
3. **Atomic Commit & Reveal:** Upon submission:
   - The decision is validated and written atomically to `phase3r_human_annotations.json` and `phase3r_human_annotations.csv`.
   - The record status transitions to `reviewed`.
   - Agreement status is computed (`AGREED` if human label matches AI provisional label, else `DISAGREED`).
   - The UI immediately reveals the Phase 3Q AI prediction in a comparison card, highlighting discrepancies and category differences.
4. **Reversible Audit:** Reviewers can reset any record back to `pending_human_review` via the interface or API, restoring the blind mask.

---

## 3. Initial Queue Accounting and Stratification

### 3.1 Overall Queue Summary
- **Total Initial Queue Size:** 83
- **Human-Reviewed Count:** 0
- **Pending Human Review:** 83
- **Agreed with AI Prediction:** 0
- **Disagreed (Corrected):** 0
- **Review Progress:** 0.0%
- **Agreement Rate (Reviewed):** N/A (Pending completion of independent human review)

### 3.2 Stratum Breakdown Ledger

| Stratum (Phase 3P Category) | Total Candidates | Reviewed | Pending | Human Flood | Human Water Accum. | Human No Flood | Human Uncertain | Human N/A | Agreed | Disagreed | Agreement Rate |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `ground_level_urban_street_flooding` | 20 | 0 | 20 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | N/A (Pending) |
| `ground_level_localized_street_inundation` | 15 | 0 | 15 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | N/A (Pending) |
| `natural_rivers_and_lakes` | 15 | 0 | 15 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | N/A (Pending) |
| `dams_reservoirs_and_water_bodies` | 10 | 0 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | N/A (Pending) |
| `aerial_or_satellite_imagery` | 2 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | N/A (Pending) |
| `indoor_scenes` | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | N/A (Pending) |
| `graphics_screenshots_news_collages` | 10 | 0 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | N/A (Pending) |
| `irrelevant_or_uncertain_images` | 10 | 0 | 10 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | N/A (Pending) |
| **Total** | **83** | **0** | **83** | **0** | **0** | **0** | **0** | **0** | **0** | **0** | **N/A (Pending)** |

### 3.3 Preserved Phase 3Q AI Provisional Distribution
For reference and downstream comparison, the preserved AI provisional labels across the 83 candidates are:
- `not_applicable`: 46 (55.42%)
- `flood`: 20 (24.10%)
- `water_accumulation`: 12 (14.46%)
- `uncertain`: 3 (3.61%)
- `no_flood`: 2 (2.41%)

---

## 4. Analytical Framework for AI vs Human Comparison

When human reviews are submitted via the Phase 3R interface, the system continuously compiles three key analytical deliverables:

### 4.1 Confusion Matrix Structure (AI vs Human)
A full 5×5 cross-tabulation matrix will be compiled once human reviews are populated:

| AI Provisional Label \ Human Verified Label | Flood | Water Accumulation | No Flood | Uncertain | Not Applicable | Total AI Provisional |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Flood** | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | **20** |
| **Water Accumulation** | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | **12** |
| **No Flood** | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | **2** |
| **Uncertain** | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | **3** |
| **Not Applicable** | *TBD* | *TBD* | *TBD* | *TBD* | *TBD* | **46** |
| **Total Human Verified** | *0* | *0* | *0* | *0* | *0* | **83** |

### 4.2 Disagreement and Correction Tracking (`phase3r_corrected_labels.csv`)
Any record where `human_verified_label != ai_label` is automatically routed to `phase3r_corrected_labels.csv`. This log preserves:
- Sample ID and archive path.
- Initial AI provisional classification and reasoning notes.
- Human verified label, reviewer ID, confidence level, and rationale.
- Root cause category (e.g. over-estimation of shallow puddle depth, failure to identify aerial perspective, misclassification of riverbank as street).

### 4.3 Ambiguity and Uncertain Case Tracking (`phase3r_uncertain_cases.csv`)
Images marked as `uncertain` by the human reviewer are recorded in `phase3r_uncertain_cases.csv`. These represent candidates that cannot be definitively classified due to severe resolution degradation, ambiguous ground boundaries, or mixed infrastructure (e.g. unpaved dirt trails). These will be quarantined from both positive and negative training pools.

---

## 5. Non-Extrapolation Bounds and Scientific Constraints

### 5.1 Strict Non-Extrapolation Mandate
The 83 images under audit constitute an exploratory diagnostic sample. 
> [!WARNING]
> **No Population-Wide Extrapolation:** It is statistically invalid and scientifically improper to extrapolate accuracy rates or label proportions from this 83-image sample to:
> - The 2,520 Flood10K positive urban candidates.
> - The 5,002 Flood10K positive candidates.
> - The 10,309 Flood10K total candidate population.
> Extrapolation is strictly prohibited until a statistically powered, random or multi-stage stratified sample is fully human-verified.

### 5.2 Model Retraining Embargo
Under no circumstances may the Phase 3F baseline classifier (`best_model.pth`, located at `ml_service/experiments/ground_level_classifier/baseline_v1/best_model.pth`) be fine-tuned, re-evaluated, or modified based on provisional or partially reviewed Phase 3R data. The baseline model must remain frozen until human annotation of the verified subset is 100% complete and validated.

---

## 6. Audit Verdict and Next Steps

### Verdict: PASS WITH WARNINGS
- **PASS:** The independent human review interface, strict blind masking protocol, REST endpoints, atomic persistence engine, and initial 83-image review queue are fully verified and operational.
- **WARNING:** 83 out of 83 candidate records remain in `pending_human_review`. No claims of human-verified training labels may be made until human annotators inspect and submit reviews via `python phase3r_review_interface/cli.py serve`.

### Recommended Next Steps
1. Deploy human reviewer(s) to execute blind reviews using the web workstation at `http://127.0.0.1:8086`.
2. Monitor real-time verification progress using `python cli.py status`.
3. Upon review completion, run `python cli.py export` to finalize comparison metrics and update the final confusion matrix.
