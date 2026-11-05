# CLIMORA Phase 3M — Controlled Human Audit and Post-Annotation Validation Report

## 1. Executive Summary & Verdict

**AUDIT VERDICT: `PASS`**  
**Execution Mode: Strictly Read-Only (Zero retraining, fine-tuning, inference, or modification of protected assets)**  
**Audit Target Queue:** [`manual_audit_queue.csv`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3l/manual_audit_queue.csv) ($N = 50$)  
**Deliverables Directory:** [`datasets/processed/ground_level/flood10k/phase3m/`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/)

### Core Phase 3M Accomplishments & Post-Annotation Findings
1. **Annotation Integrity Verified:** All 50 queue samples were reviewed with $100\%$ completion ($50/50$ reviewed, $0$ pending) by human reviewer `human_01`. All records have valid ISO 8601 UTC timestamps, required schema fields, and $100\%$ `high` confidence ratings. Complete consistency between [`human_annotations.json`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/human_annotations.json) and [`human_annotations.csv`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/human_annotations.csv) was certified in [`phase3m_annotation_validation.json`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/phase3m_annotation_validation.json).
2. **Empirical Evidence of Pervasive Semantic Noise:** Human verification demonstrated that only **7 of 45 audited candidate-pool images ($15.56\%$)** depict actual street or sidewalk infrastructure. Over $84\%$ of candidate images are non-street noise (household macro objects, indoor rooms, graphics, and non-street landscapes).
3. **Specular Wet-Road Heuristic Fully Debunked:** Among the 20 images flagged as `likely_wet_street`, **zero ($0.00\%$)** were verified as clean wet roadway asphalt. The 2 street scenes present (`AUDIT_50_08`, `AUDIT_50_12`) are bone-dry asphalt where white painted pedestrian crosswalks and lane stripes triggered the specular metric.
4. **Machine Uncertain Category is 100% Non-Street Noise:** All 10 audited samples ($100.0\%$) from Phase 3K's `uncertain` group were confirmed as `not_applicable` noise (6 irrelevant macros, 2 graphics, 2 indoor rooms).
5. **No Actual Floods in Normal-Label Queue:** Zero images ($0/50$) contained visible street flooding (`flood`). Three images exhibited localized surface water puddles or drainage accumulation (`water_accumulation`).
6. **Bit-for-Bit Protected Asset Integrity:** Baseline model weights (`baseline_v1/best_model.pth`), AlleyFloodNet splits, Flood10K manifests, and Phase 3J/3K/3L audit artifacts match their SHA-256 pre-flight checksums bit-for-bit.

---

## 2. Annotation Integrity Audit & Accounting

The post-annotation validation verified all 50 records across structural, semantic, and relational dimensions:

| Validation Check | Expected Criterion | Verified Result | Status |
| :--- | :--- | :--- | :---: |
| **Queue Accounting** | Exactly 50 records | 50 records in JSON, CSV, and Queue | **PASS** |
| **Completion Rate** | 0 pending records | 50 reviewed ($100.0\%$), 0 pending ($0.0\%$) | **PASS** |
| **Reviewer Identity** | Non-empty valid identifier | 50 records attributed to `human_01` | **PASS** |
| **Review Timestamps** | Valid ISO 8601 UTC format | 50 valid timestamps matching execution window | **PASS** |
| **Review Confidence** | High / Medium / Low | 50 `high` ($100.0\%$), 0 `medium`, 0 `low` | **PASS** |
| **CSV / JSON Consistency** | Exact field-by-field equality | 0 discrepancies across all 19 columns | **PASS** |
| **Manifest & ZIP Alignment** | Exact matching filename & path | 50 / 50 confirmed valid members of `Flood10k.zip` | **PASS** |
| **Duplicate / Malformed** | Zero duplicates or syntax errors | 0 duplicate records, 0 syntax errors | **PASS** |

### Verified Output Distribution Summary

```
Human Verified Label:
  - not_applicable:     35 (70.0%)
  - no_flood:           12 (24.0%)
  - water_accumulation:  3  (6.0%)
  - flood:               0  (0.0%)
  - uncertain:           0  (0.0%)

Scene Type:
  - irrelevant:         21 (42.0%)
  - outdoor_other:       8 (16.0%)
  - graphic:             7 (14.0%)
  - street:              6 (12.0%)
  - parking_area:        4  (8.0%)
  - indoor:              3  (6.0%)
  - sidewalk:            1  (2.0%)
  - uncertain:           0  (0.0%)

Water Presence:
  - uncertain (non-road):30 (60.0%)
  - none (dry surface): 15 (30.0%)
  - wet_surface:         3  (6.0%)
  - ordinary_puddle:     1  (2.0%)
  - standing_water:      1  (2.0%)

Flood Evidence:
  - absent:             46 (92.0%)
  - present:             4  (8.0%)
  - uncertain:           0  (0.0%)
```

---

## 3. Human vs. Heuristic Comparison & Confusion Matrices

Detailed cross-tabulations between Phase 3K machine candidate groups and human-verified fields reveal the exact failure modes of the automated heuristics:

### 3.1. Machine Candidate Group vs. Human Verified Label

| Machine Candidate Group | `no_flood` | `water_accumulation` | `flood` | `uncertain` | `not_applicable` | Group Total |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`likely_wet_street`** | 2 | 2 | 0 | 0 | 16 | **20** |
| **`likely_dry_street`** | 9 | 1 | 0 | 0 | 5 | **15** |
| **`uncertain`** | 0 | 0 | 0 | 0 | 10 | **10** |
| **`likely_graphic`** (Potential FN) | 1 | 0 | 0 | 0 | 4 | **5** |
| **Total** | **12** | **3** | **0** | **0** | **35** | **50** |

### 3.2. Machine Candidate Group vs. Verified Scene Type

| Machine Candidate Group | `street` | `sidewalk` | `parking` | `outdoor_other` | `indoor` | `graphic` | `irrelevant` | Group Total |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`likely_wet_street`** | 2 | 0 | 2 | 3 | 1 | 0 | 12 | **20** |
| **`likely_dry_street`** | 4 | 1 | 1 | 5 | 0 | 2 | 2 | **15** |
| **`uncertain`** | 0 | 0 | 0 | 0 | 2 | 2 | 6 | **10** |
| **`likely_graphic`** (Potential FN) | 0 | 0 | 1 | 0 | 0 | 3 | 1 | **5** |
| **Total** | **6** | **1** | **4** | **8** | **3** | **7** | **21** | **50** |

### 3.3. Key Category-Level Diagnostic Metrics
1. **Candidate Pool Street Relevance:**
   $$\text{Relevance}_{\text{cand}} = \frac{7}{45} = 15.56\%$$
   *(Only 7 of the 45 audited candidate-pool images depict actual street or sidewalk environments).*
2. **Precision of `likely_wet_street` (Clean Wet Road without Flooding):**
   $$\text{Precision}_{\text{wet}} = \frac{0}{20} = 0.00\%$$
   *(0 of 20 top specular candidates represent non-flooded wet roadway asphalt).*
3. **Precision of `likely_dry_street` (Clean Dry Road without Surface Water):**
   $$\text{Precision}_{\text{dry}} = \frac{3}{15} = 20.00\%$$
   *(Or 4 of 15 / $26.67\%$ if including dry street `AUDIT_50_30` which had minor surface dampness; 9 of 15 / $60.0\%$ confirmed `no_flood`, but 4 were non-street parks/patios).*
4. **Noise Rate in Machine `uncertain` Group:**
   $$\text{Noise}_{\text{unc}} = \frac{10}{10} = 100.00\%$$
   *(10 of 10 machine uncertain samples are non-photographic, indoor, or macro junk).*
5. **False Negative Rate in Stage C Chart Filter:**
   $$\text{FalseNegative}_{\text{probe}} = \frac{1}{5} = 20.00\%$$
   *(Only 1 valid asphalt paved parking area was dropped due to flat-color thresholds; 4 of 5 were correctly filtered).*

---

## 4. Error Analysis Synthesis

The detailed case evaluations in [`phase3m_error_analysis.md`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/phase3m_error_analysis.md) identify five primary failure modes:

1. **Specular Glare on Dry Striping:** High specular values ($L^* > 90$) are predominantly produced by painted road lines, pedestrian zebra stripes, and car chrome in bright sunlight rather than surface water.
2. **Achromatic Neutrality Confound in Non-Road Scenes:** The CIELAB road grayness metric ($|a^*| < 6, |b^*| < 6$) falsely matches neutral gray tones in indoor carpets, office partitions, macro objects, and dirt ground.
3. **Positive-in-Negative Contamination in Normal Scrapings:** Flood10K normal candidates contain uncurated storm imagery where standing water pools (`AUDIT_50_02`, `AUDIT_50_10`) exist despite the `normal` label.
4. **Machine Uncertain Category as Dead Weight:** Images failing both clear grayness and clear chart thresholds are universally non-street scrapings.
5. **Overcast Sky + Uniform Asphalt Triggering Chart Filters:** An expanse of featureless gray asphalt under an overcast sky can concentrate $>30\%$ of color bins, falsely triggering Stage C chart rejections (`AUDIT_50_50`).

---

## 5. Sampling Limitations & Scientific Disclaimers

In compliance with Section 4 of the Phase 3M specification:

1. **Deliberate Diagnostic Stratification:** The 50-image queue is a **targeted diagnostic sample**, not an unweighted simple random sample.
2. **Tail-Selection in Likely Wet Stratum:** The 20 samples in `likely_wet_street_stratum` represent the highest specular contrast scores among the 546 machine candidates. The measured $0.00\%$ precision reflects the failure of extreme specular contrast as a wetness proxy, but **must not** be interpreted as an unbiased estimate of the entire 546-image pool without inverse-propensity reweighting.
3. **Non-Generalizability to Full Dataset:** Results from these 50 images **cannot be generalized** to estimate population-level error rates across the entire 4,394 Flood10K normal images.

---

## 6. Strategic Recommendations for Dataset Curation

As detailed in [`phase3m_recommendations.md`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/phase3m_recommendations.md):

1. **Deprecate `lower_specular_ratio`** as a standalone wet-road indicator; do not promote machine-flagged wet images to training data.
2. **Prune all 341 `uncertain` images** from the candidate pool, reducing candidate count to 1,077.
3. **Introduce Semantic Foundation Pre-Filtering** (e.g. CLIP / open-vocabulary detector) to reject non-street environments before running heuristic metrics.
4. **Ingest External Wet-Road Benchmarks:** Ingest the rain split of **ACDC** (1,000 images) and the puddle class of **Mapillary Vistas 2.0** to satisfy CLIMORA's wet-asphalt hard negative requirement.

---

## 7. Verification of Protected Assets

All protected project assets, splits, and frozen baseline weights were re-verified with SHA-256 hashes:

| Asset Path | Verified Pre/Post SHA-256 Checksum | Integrity Status |
| :--- | :--- | :--- |
| `ml_service/.../baseline_v1/best_model.pth` | `bb5c65dd2c25d687526301aa79eb6f34ded5ffc30a47e9dcdfebcb60ffed1124` | **Unmodified** |
| `datasets/.../alleyfloodnet/splits/train.csv` | `f0b0ee073df8a9fda279d6dc663c2c5b014743682df100e55b0f0ca54d73da2e` | **Unmodified** |
| `datasets/.../alleyfloodnet/splits/validation.csv` | `34c6d0ab0036e246b1d54d9bbd0644f24b27f12c616bf3a8e9553043ec0dff90` | **Unmodified** |
| `datasets/.../alleyfloodnet/splits/test.csv` | `93465398e293b172a14a184abb4deb86f6218a77fc0b14daa447d8dab4489d06` | **Unmodified** |
| `datasets/.../flood10k/candidate_manifest.csv` | `cbe1229c5d08359e0868a4b94ec31f0d95bbb4512fc708029714f3820f7f96f5` | **Unmodified** |
| `datasets/.../flood10k/exclusion_manifest.csv` | `567de7d59caff093ff1df6debfb17311387a2577c34410d65c527077d6a377a2` | **Unmodified** |
| `datasets/.../negative_review_manifest.csv` | `b42f0a7fe7f9a380f78ea470297397c7f91d198c53d9e6ce51698a3f8736b0d1` | **Unmodified** |
| `datasets/.../phase3j_pilot/pilot_manifest.csv` | `00ef4f93ea4279f5b499e148830b8de083708380bc684ff7493a544270df5f6c` | **Unmodified** |
| `datasets/.../phase3j_pilot/pilot_annotations.json` | `259520bc40330ead07ad7a61cdcf327f48a919013bb37c2f15905733d92aac68` | **Unmodified** |
| `datasets/.../phase3k/filtering_manifest.csv` | `19542d208f4565de0a8016e93aa335f9aa76d3db6d0228f8c74ecdad3694a6f5` | **Unmodified** |
| `datasets/.../phase3k/duplicate_groups.csv` | `e0bd7d72a6abb3c3760a6f6c7e2159edd4144807f32211d0841e548f591ab571` | **Unmodified** |
| `datasets/.../phase3k/quality_metrics.csv` | `fe6d648e01a09b6c74a031d0308819a2cead4a116ea66b813b15400a277b88f2` | **Unmodified** |
| `datasets/.../phase3k/candidate_summary.json` | `bc415a57d4aff2994a7618ef0acd355b38ffdd29cbf3441fffc6b7e88d9d4ec5` | **Unmodified** |
| `datasets/.../phase3k/validation_report.json` | `71fca4ebaf8a969da9c05708d4acc62faba2d4b23a322ab40945f7ca6d439802` | **Unmodified** |
| `datasets/.../phase3l/manual_audit_queue.csv` | `9ebcc08339675c0e2b5d49744c75d39aaf802b0dda1670bf9b9bd7b9184ab1f4` | **Unmodified** |
| `datasets/.../phase3l/integrity_audit.json` | `27d4c6cc2cdeac12a58198e24d513fe444ab59acd48756af7a0ceededf6e0e46` | **Unmodified** |
| `datasets/.../phase3l/validation_report.json` | `ebe3f1493dc33b026f081b5aed0e09ba2ade72ce503e704c858d7fa1858e488d` | **Unmodified** |
| `datasets/.../phase3l/phase3l_report.md` | `6a7e5431aecad0d7cedbebce80bb3c62a88001a8034916528bd42077f5e50b5c` | **Unmodified** |

---

## 8. Deliverables Index

All Phase 3M post-annotation deliverables have been created and validated in [`datasets/processed/ground_level/flood10k/phase3m/`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/):

1. [`phase3m_annotation_validation.json`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/phase3m_annotation_validation.json): Structural and integrity validation ledger confirming $100\%$ completion ($50/50$ records) and zero errors.
2. [`phase3m_human_vs_heuristic.csv`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/phase3m_human_vs_heuristic.csv): 50-row comparative CSV cross-referencing heuristic predictions against human verified attributes.
3. [`phase3m_error_analysis.md`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/phase3m_error_analysis.md): In-depth error categorization covering specular confounding, semantic bleed, and chart rejections.
4. [`phase3m_recommendations.md`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/phase3m_recommendations.md): Technical guidance on heuristic deprecation, candidate pruning, and external dataset acquisition.
5. [`phase3m_report.md`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/phase3m_report.md): This master post-annotation report.
6. [`review_interface/`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3m/review_interface/): Functional local web server, REST API backend, and CLI.
