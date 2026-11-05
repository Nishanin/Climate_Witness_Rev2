# CLIMORA Phase 3R.1 — Final Human Annotation Validation, AI Comparison & Reconciliation Report

**Date:** 2026-11-04  
**Audit Scope:** Independent Human Review Reconciliation of Phase 3Q Positive Queue (83 Candidates)  
**Author:** Antigravity (Advanced Agentic Coding Assistant)  
**Workspace:** `D:\Climate_Witness_Rev2`  
**Target Path:** `datasets/processed/ground_level/phase3r/reconciliation/`  
**Overall Verdict:** `PASS WITH WARNINGS`  

---

## Executive Summary

Phase 3R.1 executes an exhaustive, read-only validation, metric reconciliation, and provenance audit of the completed independent human review of the 83 Flood10K positive candidate images from Phase 3R.

During Phase 3R, an independent human reviewer (`human_01`) reviewed all 83 images under strict **blind review conditions** (Phase 3Q AI predictions, categories, confidence ratings, and notes were concealed until after the human decision was submitted). This audit independently calculates all agreement statistics, cross-tabulations, per-class metrics, stratum-level distributions, and disagreement patterns directly from the underlying record-level storage.

### Key Authoritative Metrics Summary
- **Total Diagnostic Queue Size:** 83 images
- **Human Review Completion:** 83 images (100.0% reviewed, 0 pending)
- **Agreed with AI Predictions:** 35 images (42.17%)
- **Disagreed with AI Predictions:** 48 images (57.83%)
- **Human Verified Labels:** `flood`: 42 (50.60%), `water_accumulation`: 23 (27.71%), `not_applicable`: 15 (18.07%), `no_flood`: 2 (2.41%), `uncertain`: 1 (1.20%)
- **AI Provisional Labels (Phase 3Q):** `not_applicable`: 46 (55.42%), `flood`: 20 (24.10%), `water_accumulation`: 12 (14.46%), `uncertain`: 3 (3.61%), `no_flood`: 2 (2.41%)

### Critical Scientific Findings
1. **Pervasive AI Out-of-Domain Over-Filtering:** The most striking empirical discovery is that Phase 3Q's heuristic and visual screening suffered from massive **false-negative out-of-domain rejection**. AI provisionally classified 46 images as `not_applicable` (presuming them to be non-photographic, natural rivers, dams, or graphics). Human verification revealed that **33 of these 46 discarded images (71.74%) were actually legitimate ground-level street flood or water accumulation scenes** (21 true `flood` and 12 `water_accumulation`).
2. **High Urban Street Precision, Low Recall:** In the `ground_level_urban_street_flooding` stratum, AI predictions achieved a **75.00% agreement rate** with the human reviewer. When AI predicted `flood`, human confirmed it in 75.00% of cases (Precision = 0.7500). However, because AI missed 27 true flood images by sorting them into other categories, its flood Recall was only 35.71% (15/42).
3. **Single-Reviewer Exercise:** All 83 human annotations were provided by a single reviewer (`human_01`). While this provides a structured reference subset, it does not constitute multi-annotator consensus or ground truth.

---

## 1. Record Integrity and Completeness Verification

Every annotation record in [phase3r_human_annotations.json](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/phase3r_human_annotations.json) and [phase3r_human_annotations.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/phase3r_human_annotations.csv) was independently verified against source assets:

| Audit Check | Expected Value | Authoritative Audit Result | Status |
| :--- | :---: | :---: | :---: |
| **Total Source Image IDs** | 83 | Exactly 83 unique `sample_id` values | **PASS** |
| **Unique Queue IDs** | 83 | Exactly 83 unique `queue_id` (`P3P_QUEUE_0001` to `0083`) | **PASS** |
| **Phase 3Q Source Mapping** | 83 | 1:1 exact mapping to `phase3q_positive_annotations.json` | **PASS** |
| **Phase 3P Queue Mapping** | 83 | 1:1 exact mapping to `phase3p_positive_review_queue.csv` | **PASS** |
| **Submitted Human Decisions** | 83 | Exactly 83 submitted human decisions | **PASS** |
| **Pending Review Records** | 0 | Exactly 0 records remain pending (`pending_count = 0`) | **PASS** |
| **Orphan or Duplicate Records** | 0 | Zero orphan, missing, or duplicated records | **PASS** |
| **Reviewer Identity** | String | 100% valid (`human_01` for all 83 records) | **PASS** |
| **Confidence Level** | Enum | 100% valid (`high` for all 83 records) | **PASS** |
| **Review Timestamps** | ISO 8601 | 100% valid UTC timestamps present | **PASS** |
| **Label Enum Validity** | 5 classes | All labels strictly belong to `{flood, water_accumulation, no_flood, uncertain, not_applicable}` | **PASS** |
| **AI Label Preservation** | Untouched | All 83 Phase 3Q AI labels remain byte-identical | **PASS** |
| **Dual-Label Separation** | Separated | AI provisional and human verified fields stored distinctly | **PASS** |
| **Phase 3P Strata Integrity** | Intact | All 8 strata identical between Phase 3P, 3Q, and 3R | **PASS** |

---

## 2. Comparative Label Distributions

A side-by-side comparison reveals significant shifts between AI-assisted provisional categorization and independent human verification:

| Class Label | Phase 3Q AI Provisional | Phase 3Q % | Phase 3R Human Verified | Phase 3R % | Absolute Net Shift |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **flood** | 20 | 24.10% | 42 | 50.60% | +22 (+110.0%) |
| **water_accumulation** | 12 | 14.46% | 23 | 27.71% | +11 (+91.7%) |
| **not_applicable** | 46 | 55.42% | 15 | 18.07% | -31 (-67.4%) |
| **uncertain** | 3 | 3.61% | 1 | 1.20% | -2 (-66.7%) |
| **no_flood** | 2 | 2.41% | 2 | 2.41% | 0 (0.0%) |
| **Total** | **83** | **100.0%** | **83** | **100.0%** | **0** |

```
Distribution Comparison:
AI Provisional : [==== flood (20) ====][== water (12) ==][= unc (3) =][= nf (2) =][======== not_applicable (46) ========]
Human Verified : [========= flood (42) =========][===== water (23) =====][= na (15) =][nf(2)][u(1)]
```

---

## 3. Authoritative 5 × 5 AI-versus-Human Confusion Matrix

### 3.1 Matrix Orientation and Structure
- **Rows (Horizontal):** Represent the **Phase 3Q AI-assisted provisional predictions**.
- **Columns (Vertical):** Represent the **Phase 3R independent human verified decisions** (reference labels).
- **Diagonal Cells (Bold):** Represent exact agreements where AI prediction matched human verification ($N = 35$).
- **Off-Diagonal Cells:** Represent disagreements where human verification corrected or overrode the AI provisional label ($N = 48$).

### 3.2 Exact Cross-Tabulation

| AI Provisional Prediction \ Human Decision | Flood | Water Accumulation | No Flood | Uncertain | Not Applicable | Row Total (AI Provisional) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Flood** | **15** | 2 | 1 | 0 | 2 | **20** |
| **Water Accumulation** | 5 | **6** | 1 | 0 | 0 | **12** |
| **No Flood** | 0 | 2 | **0** | 0 | 0 | **2** |
| **Uncertain** | 1 | 1 | 0 | **1** | 0 | **3** |
| **Not Applicable** | 21 | 12 | 0 | 0 | **13** | **46** |
| **Column Total (Human Verified)** | **42** | **23** | **2** | **1** | **15** | **Grand Total: 83** |

*Authoritative file saved at:* [datasets/processed/ground_level/phase3r/reconciliation/phase3r_confusion_matrix.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_confusion_matrix.csv)

### 3.3 Matrix Breakdown
- **Agreement Sum (Trace):** $15 + 6 + 0 + 1 + 13 = \mathbf{35}$ (42.17%)
- **Disagreement Sum (Off-Diagonal):** $83 - 35 = \mathbf{48}$ (57.83%)
- **Key Flow 1 (False Out-of-Domain Exclusion):** Row 5 (`not_applicable`) accounts for 33 of the 48 disagreements (68.75%). AI predicted non-street/non-flood scenes, but human detected 21 `flood` and 12 `water_accumulation`.
- **Key Flow 2 (Depth Boundary Confusion):** 7 disagreements occurred across the boundary between `flood` and `water_accumulation` (5 AI `water_accumulation` upgraded to `flood`; 2 AI `flood` downgraded to `water_accumulation`).

---

## 4. Per-Class Agreement and Comparison Metrics

> [!NOTE]
> **Methodology and Interpretation:**  
> These metrics evaluate the degree of agreement between AI-assisted provisional annotations and independent human decisions, using the human annotations as the reference benchmark ($y$) and AI provisional classifications as the compared prediction ($\hat{y}$).  
> - **Precision:** Fraction of AI predictions of class $c$ confirmed by the human ($TP_c / \text{RowTotal}_c$).
> - **Recall:** Fraction of Human-identified samples of class $c$ captured by the AI ($TP_c / \text{ColTotal}_c$).
> - These are **diagnostic comparison metrics**, not generalized model validation metrics.

### 4.1 Detailed Per-Class Metric Table

| Class Name | Human Support ($N_{\text{human}}$) | AI Predicted ($N_{\text{ai}}$) | Agreed ($TP$) | AI Excess ($FP$) | AI Missed ($FN$) | Precision | Recall | F1-Score |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **flood** | 42 | 20 | 15 | 5 | 27 | 0.7500 | 0.3571 | 0.4839 |
| **water_accumulation** | 23 | 12 | 6 | 6 | 17 | 0.5000 | 0.2609 | 0.3429 |
| **no_flood** | 2 | 2 | 0 | 2 | 2 | 0.0000 | 0.0000 | 0.0000 |
| **uncertain** | 1 | 3 | 1 | 2 | 0 | 0.3333 | 1.0000 | 0.5000 |
| **not_applicable** | 15 | 46 | 13 | 33 | 2 | 0.2826 | 0.8667 | 0.4262 |
| **Overall Agreement** | **83** | **83** | **35** | **48** | **48** | **0.4217** | **0.4217** | **0.4217** |
| **Macro Average** | **83** | **83** | **35** | **48** | **48** | **0.3732** | **0.4969** | **0.3506** |
| **Weighted Average** | **83** | **83** | **35** | **48** | **48** | *N/A* | *N/A* | **0.4229** |

*Authoritative file saved at:* [datasets/processed/ground_level/phase3r/reconciliation/phase3r_class_metrics.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_class_metrics.csv)

### 4.2 Class-by-Class Analysis
1. **`flood` (Support = 42):**
   - **Precision (0.7500):** High reliability when AI predicted flood. 15 out of 20 predictions were verified as true street flooding.
   - **Recall (0.3571):** Extremely low sensitivity. AI captured only 15 of 42 true street floods, missing 64.29% of flood scenes.
   - **Primary Failure Mode:** 21 flood scenes were miscategorized by AI as `not_applicable`.
2. **`water_accumulation` (Support = 23):**
   - **Precision (0.5000):** Moderate reliability. 6 of 12 predictions confirmed.
   - **Recall (0.2609):** Severe under-capture. AI missed 17 of 23 localized pooling/puddle scenes.
   - **Primary Failure Mode:** 12 water accumulation scenes miscategorized as `not_applicable`, and 5 miscategorized as `flood`.
3. **`no_flood` (Support = 2):**
   - **Precision (0.0000) & Recall (0.0000):** AI predicted 2 negative scenes, but both were evaluated by human as having water accumulation. The 2 human-verified dry street scenes had been predicted by AI as `flood` (1) and `water_accumulation` (1).
4. **`uncertain` (Support = 1):**
   - Human found only 1 truly indeterminate candidate (`P3P_QUEUE_0078`). AI had flagged 3 candidates as uncertain; 2 were resolvable by human as `flood` and `water_accumulation`.
5. **`not_applicable` (Support = 15):**
   - **Recall (0.8667):** AI successfully captured 13 of 15 non-street/non-photographic images.
   - **Precision (0.2826):** Drastic over-prediction. 33 of the 46 images marked by AI as non-applicable actually depicted urban street inundation.

---

## 5. Disagreement Analysis (48 Records)

All 48 disagreement records have been extracted and compiled in [datasets/processed/ground_level/phase3r/reconciliation/phase3r_disagreements.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_disagreements.csv).

### 5.1 Disagreement Confusion Patterns

| Rank | Confusion Pattern (AI Provisional $\rightarrow$ Human Verified) | Disagreement Count | % of All Disagreements | Key Semantic Characteristics |
| :---: | :--- | :---: | :---: | :--- |
| **1** | `not_applicable` $\rightarrow$ `flood` | **21** | **43.75%** | True street inundation in images heuristic flagged as rivers, dams, or news banners. |
| **2** | `not_applicable` $\rightarrow$ `water_accumulation` | **12** | **25.00%** | Localized street pooling in scenes flagged as graphics, collages, or reservoirs. |
| **3** | `water_accumulation` $\rightarrow$ `flood` | **5** | **10.42%** | Moderate flood depth judged by human as exceeding traversable threshold. |
| **4** | `flood` $\rightarrow$ `water_accumulation` | **2** | **4.17%** | Pavement wetness and curb puddles judged as non-inundating street runoff. |
| **5** | `flood` $\rightarrow$ `not_applicable` | **2** | **4.17%** | Coastal piers or water bodies lacking identifiable asphalt roadways. |
| **6** | `no_flood` $\rightarrow$ `water_accumulation` | **2** | **4.17%** | Rain sheen or gutter puddles originally categorized as dry pavement. |
| **7** | `flood` $\rightarrow$ `no_flood` | **1** | **2.08%** | Damp construction pavement with machinery but no standing water (`Flooding2005.jpg`). |
| **8** | `uncertain` $\rightarrow$ `flood` | **1** | **2.08%** | Low resolution street scene resolvable as flooded under manual inspection. |
| **9** | `water_accumulation` $\rightarrow$ `no_flood` | **1** | **2.08%** | Clean asphalt with wet reflections but zero standing water accumulation. |
| **10** | `uncertain` $\rightarrow$ `water_accumulation` | **1** | **2.08%** | Distant urban street with visible localized curb drainage. |
| **Total** | **All Disagreements** | **48** | **100.0%** | **Underlying records 100% accounted for.** |

### 5.2 Disagreement Root Causes
- **Heuristic Classifier Rigidity (Patterns 1 & 2):** Phase 3P's automated taxonomy placed images into `graphics_screenshots_news_collages`, `natural_rivers_and_lakes`, and `dams_reservoirs_and_water_bodies` based on keywords or ImageNet classes (e.g. `lakeshore`, `breakwater`). In Phase 3Q, these were provisionally mapped to `not_applicable`. However, real-world citizen photos in Flood10K frequently contain news watermarks or rivers *overtopping into streets*. The human reviewer properly identified the urban street flood component that automated heuristics discarded.
- **Inundation Threshold Ambiguity (Patterns 3 & 4):** Differentiating between severe street flooding and localized water accumulation requires judging water depth relative to curbs, vehicle tires, and sidewalks. 7 cases sat on this semantic boundary.

---

## 6. Agreement Analysis (35 Records)

All 35 agreed records have been extracted and compiled in [datasets/processed/ground_level/phase3r/reconciliation/phase3r_agreements.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_agreements.csv).

### 6.1 Distribution of Agreed Records
- `flood`: **15 records** (Clear urban street inundation, submerged vehicles, water covering roadways)
- `water_accumulation`: **6 records** (Clear localized street pooling, curb puddles, drainage backup)
- `not_applicable`: **13 records** (Clear open lakes, natural riverbeds, dam spillways, non-urban scenes)
- `uncertain`: **1 record** (Severe blur and unidentifiable surface, `P3P_QUEUE_0078`)
- `no_flood`: **0 records** (Zero negative agreements)

---

## 7. Phase 3P Stratum-Level Analysis

The 83 images were originally sampled across 8 distinct strata. Re-evaluating stratum performance against human verification reveals stark differences:

| Phase 3P Heuristic Stratum | Total Samples | Human Reviewed | Agreed | Disagreed | Agreement Rate | Human Flood | Human Water Accum. | Human No Flood | Human Uncertain | Human N/A | Dominant Human Label | Dominant AI Label |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- | :--- |
| `ground_level_urban_street_flooding` | 20 | 20 | 15 | 5 | **75.00%** | 14 | 3 | 1 | 0 | 2 | `flood` (14) | `flood` (20) |
| `natural_rivers_and_lakes` | 15 | 15 | 7 | 8 | **46.67%** | 6 | 2 | 0 | 0 | 7 | `not_applicable` (7) | `not_applicable` (15) |
| `irrelevant_or_uncertain_images` | 10 | 10 | 4 | 6 | **40.00%** | 2 | 5 | 0 | 1 | 2 | `water_accumulation` (5) | `not_applicable` (7) |
| `ground_level_localized_street_inundation` | 15 | 15 | 5 | 10 | **33.33%** | 9 | 5 | 1 | 0 | 0 | `flood` (9) | `water_accumulation` (12) |
| `dams_reservoirs_and_water_bodies` | 10 | 10 | 3 | 7 | **30.00%** | 5 | 2 | 0 | 0 | 3 | `flood` (5) | `not_applicable` (10) |
| `graphics_screenshots_news_collages` | 10 | 10 | 1 | 9 | **10.00%** | 3 | 6 | 0 | 0 | 1 | `water_accumulation` (6) | `not_applicable` (10) |
| `aerial_or_satellite_imagery` | 2 | 2 | 0 | 2 | **0.00%** | 2 | 0 | 0 | 0 | 0 | `flood` (2) | `not_applicable` (2) |
| `indoor_scenes` | 1 | 1 | 0 | 1 | **0.00%** | 1 | 0 | 0 | 0 | 0 | `flood` (1) | `not_applicable` (1) |
| **Total Across All Strata** | **83** | **83** | **35** | **48** | **42.17%** | **42** | **23** | **2** | **1** | **15** | `flood` (42) | `not_applicable` (46) |

*Authoritative file saved at:* [datasets/processed/ground_level/phase3r/reconciliation/phase3r_stratum_metrics.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_stratum_metrics.csv)

### Stratum Insights:
- **`ground_level_urban_street_flooding` (75% agreement):** Highly effective heuristic stratum. 14 of 20 images confirmed as genuine street flood.
- **`graphics_screenshots_news_collages` (10% agreement):** Ineffective rejection stratum. 9 of 10 images contained legitimate photographic flood or street water accumulation embedded within news banners.
- **`natural_rivers_and_lakes` & `dams_reservoirs_and_water_bodies`:** Over-rejected; over half contained overflowing rivers actively submerging adjacent roadways.

---

## 8. Uncertain and Excluded Image Analysis (16 Records)

All 16 quarantined or excluded records have been compiled into [datasets/processed/ground_level/phase3r/reconciliation/phase3r_uncertain_and_excluded.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_uncertain_and_excluded.csv).

### 8.1 Human Uncertain Case ($N = 1$)
- **Queue ID:** `P3P_QUEUE_0078` (`F10K_POS_03784`, `cR1K_N01z__BQyck.jpg`)
- **Phase 3P Stratum:** `irrelevant_or_uncertain_images`
- **AI Provisional Label:** `uncertain`
- **Human Verified Label:** `uncertain`
- **Visual Rationale:** Severe blur, extreme pixelation, indeterminate ground surface. Cannot be verified as street or open field.
- **Recommended Action:** **Quarantine from supervised training.** Do not inject into either positive or negative training pools.

### 8.2 Human Not Applicable Cases ($N = 15$)
- **Distribution:** `natural_rivers_and_lakes`: 7, `dams_reservoirs_and_water_bodies`: 3, `irrelevant_or_uncertain_images`: 2, `ground_level_urban_street_flooding`: 2, `graphics_screenshots_news_collages`: 1.
- **Visual Rationale:** Natural river channels without roadways, open sea coastal barriers, dam concrete spillways without urban traffic infrastructure, or non-photographic diagrams.
- **Recommended Action:** **Exclude from primary street-flood classifier.** Retain in the audit archive; do not include in citizen flood-classifier training.

---

## 9. Provenance Audit and Proposed Training Eligibility

Every record in the Phase 3R subset has been assigned clear provenance tracking in [datasets/processed/ground_level/phase3r/reconciliation/phase3r_provenance_audit.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_provenance_audit.csv):

```
Provenance Flow:
[Raw Flood10K Archive] 
       │ (original_dataset_label: "flooded")
       ▼
[Phase 3Q AI Inspection] ──► ai_assisted_provisional (preserved)
       │
       ▼ (Blind Review Workstation)
[Phase 3R Human Decision] ──► human_verified
       │
       ├── Matches AI:  human_agreed (35 records)
       └── Differs AI:  human_corrected (48 records)
```

### Proposed Training Eligibility Recommendations (Non-Binding)

| Eligibility Category | Human Label | Count | Pipeline Recommendation |
| :--- | :---: | :---: | :--- |
| **`candidate_positive_flood`** | `flood` | **42** | Candidate positive for street-flood training, pending copyright and image resolution audits. |
| **`candidate_secondary_water_accumulation`** | `water_accumulation` | **23** | **Retain as distinct class.** Do NOT merge automatically into flood; useful for multi-class warning models. |
| **`candidate_negative_no_flood`** | `no_flood` | **2** | Candidate negative street scenes, subject to source licensing and resolution verification. |
| **`quarantined_uncertain`** | `uncertain` | **1** | Strictly quarantined from all supervised training manifests. |
| **`excluded_non_urban_or_non_photo`** | `not_applicable` | **15** | Excluded from ground-level street flood training; preserved in permanent audit archive. |
| **Total** | | **83** | **100% of diagnostic subset accounted for.** |

> [!WARNING]
> These eligibility categories are **recommendations only**. No training manifest, split file, or dataset index has been modified during this phase.

---

## 10. Scope Boundaries, Limitations & Non-Extrapolation Mandate

### 10.1 Single-Reviewer Limitation
All 83 human annotations were produced by a single reviewer (`human_01`). While this establishes an auditable manual baseline, it does **not** provide inter-rater agreement (e.g., Cohen's kappa or Fleiss' kappa). Individual perceptual bias regarding water depth thresholds cannot be statistically ruled out without multi-reviewer consensus.

### 10.2 Strict Non-Extrapolation Bounds
> [!CAUTION]
> **Prohibition Against Extrapolation:**  
> The 83 images analyzed here were selected as an exploratory, stratified diagnostic queue. It is **statistically invalid** to extrapolate the 50.6% flood precision or 42.17% agreement rate to:
> - The 2,520 urban candidates identified in Phase 3P.
> - The 5,002 Flood10K positive candidates.
> - The 10,309 Flood10K total candidate population.
> Extrapolation to unreviewed candidates without individual human inspection is strictly prohibited.

### 10.3 Model and Checkpoint Embargo
- The Phase 3F baseline checkpoint (`resnet50_flood_best.pth`, SHA-256 `bb5c65dd...`) and all evaluation splits (AlleyFloodNet, FAS, FloodNet) remain completely frozen.
- Zero model training, fine-tuning, evaluation, or hyperparameter adjustment was performed.
- No model retraining should be automatically triggered based on Phase 3R.1.

---

## 11. Mandatory Disclaimer

> **Phase 3R.1 evaluates agreement between one human reviewer and AI-assisted provisional annotations. It does not establish objective image-classification accuracy, multi-annotator consensus, model generalization or commercial dataset clearance.**

---

## 12. Deliverables Checklist

The following 10 artifacts have been generated in `datasets/processed/ground_level/phase3r/reconciliation/`:

1. [phase3r_reconciliation_report.md](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_reconciliation_report.md) — This authoritative report.
2. [phase3r_confusion_matrix.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_confusion_matrix.csv) — Exact 5 × 5 cross-tabulation matrix.
3. [phase3r_class_metrics.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_class_metrics.csv) — Precision, recall, F1, support, macro, and weighted averages.
4. [phase3r_disagreements.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_disagreements.csv) — Complete audit of all 48 disagreement records.
5. [phase3r_agreements.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_agreements.csv) — Complete audit of all 35 agreed records.
6. [phase3r_stratum_metrics.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_stratum_metrics.csv) — 8-strata progress and agreement performance.
7. [phase3r_uncertain_and_excluded.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_uncertain_and_excluded.csv) — 16 quarantined and excluded records.
8. [phase3r_provenance_audit.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_provenance_audit.csv) — Complete provenance ledger with dual labels and proposed eligibility.
9. [phase3r_reconciliation_summary.json](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_reconciliation_summary.json) — Full structured JSON summary of metrics and distributions.
10. [phase3r_reconciliation_validation.json](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation/phase3r_reconciliation_validation.json) — Integrity audit and 18-asset checksum verification.

---

## 13. Audit Verdict

### **Verdict: PASS WITH WARNINGS**

- **PASS:**
  - 100% human review completion (83/83 records reviewed, 0 pending).
  - Exact reconciliation of all 48 disagreements and 35 agreements.
  - Complete 5 × 5 confusion matrix and mathematical consistency across row, column, diagonal, and off-diagonal sums ($83 = 35 + 48$).
  - Zero modifications to Phase 3Q AI labels, Phase 3P review queues, baseline checkpoint, or split files.
  - All 18 protected baseline and split assets verified with zero byte modifications.
- **WARNINGS:**
  - **Single Reviewer Constraint:** Annotations reflect a single reviewer (`human_01`) and lack multi-annotator consensus.
  - **Severe AI Over-Filtering:** Automated heuristic screening discarded 33 valid street-flood and water accumulation images as `not_applicable`.
  - **Non-Extrapolation:** Findings are bounded strictly to this 83-image diagnostic sample and cannot be generalized to the broader Flood10K dataset without further human review.

