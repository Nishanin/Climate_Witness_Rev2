# CLIMORA Phase 3H.1 — Read-Only Diagnostic Reconciliation Audit Report

**Document ID:** `PHASE3H-1-RECONCILIATION-REPORT`  
**Workstream:** Nishant — Backend & ML Integration  
**Date:** 4 November 2026  
**Audit Target:** Reconciliation and Metric Audit of Phase 3H Zero-Shot Cross-Dataset Diagnostic  
**Evaluated Manifests & Artifacts:**  
- `datasets/processed/ground_level/flood10k/candidate_manifest.csv` ($9,396$ records)  
- `datasets/processed/ground_level/flood10k/exclusion_manifest.csv` ($1,023$ records)  
- `ml_service/experiments/ground_level_classifier/phase3h_zero_shot/zero_shot_predictions.csv` ($9,396$ records)  
- `ml_service/experiments/ground_level_classifier/phase3h_zero_shot/metrics.json`  
- `ml_service/experiments/ground_level_classifier/phase3h_zero_shot/source_breakdown.csv`  
**Operational Status:** **COMPLETED — STRICTLY READ-ONLY AUDIT**  
**Final Audit Verdict:** **PASS WITH WARNINGS** (Mathematical parity and manifest integrity fully verified; subgroup metric interpretations corrected; diagnostic conclusions appropriately qualified).

---

## 1. Executive Summary & Protected Asset Integrity

In strict accordance with the audit protocol, Phase 3H.1 was conducted as an immutable, read-only audit. No models were retrained, fine-tuned, calibrated, evaluated, or replaced. No manifests, annotations, or raw dataset files were modified.

### 1.1 Protected Asset Checksum Verification
All protected repository assets were hashed via SHA-256 prior to audit execution and verified post-audit. Every asset remains byte-for-byte identical:

| Protected Asset Path | File Size (Bytes) | SHA-256 Checksum | Integrity Status |
| :--- | :---: | :---: | :---: |
| `ml_service/.../baseline_v1/best_model.pth` | 50,809,216 | `bb5c65dd2c25d687526301aa79eb6f34ded5ffc30a47e9dcdfebcb60ffed1124` | **IMMUTABLE / UNTOUCHED** |
| `ml_service/.../baseline_v1/final_test_metrics.json` | 988 | `09a60e5e514e6096bd2122b4a58aee50fa6f072011e0f1a090e1ad73b3193f01` | **IMMUTABLE / UNTOUCHED** |
| `ml_service/.../baseline_v1/final_test_predictions.csv` | 19,383 | `f57d91ed8e71789bce6ccdd1fbcfb8b364f6887821829ddf1485b2cf55c4836e` | **IMMUTABLE / UNTOUCHED** |
| `ml_service/.../phase3g_audit/phase3g_generalization_report.md` | 22,927 | `c09941dd5e4b729352e850cb05a8f4cfffa8a8927e3d8c1c4f55dbd76378ef8d` | **IMMUTABLE / UNTOUCHED** |
| `ml_service/.../phase3g_audit/phase3g_reconciliation_report.md` | 20,633 | `471b5a88b145b75e1ec91e2b027d14e0ad50e181eead71597a1f592ff92429fa` | **IMMUTABLE / UNTOUCHED** |
| `ml_service/.../phase3h_zero_shot/zero_shot_predictions.csv` | 1,940,942 | `741138e08e015653db3831b1574be07198d0220df6273b060f69a130882e30ec` | **IMMUTABLE / UNTOUCHED** |
| `ml_service/.../phase3h_zero_shot/metrics.json` | 2,199 | `c006486d57172f4e049c6d328906385d5351912a76f2f2e51921f00888df5522` | **IMMUTABLE / UNTOUCHED** |
| `datasets/.../flood10k/candidate_manifest.csv` | 2,108,174 | `cbe1229c5d08359ec78469c8a9f6261f8a846c2ef6cf4826b528646b414d0f77` | **IMMUTABLE / UNTOUCHED** |
| `datasets/.../flood10k/exclusion_manifest.csv` | 385,175 | `567de7d59caff093375cb942d997f394c86aa31bfbc3141cf4dc89f417e23114` | **IMMUTABLE / UNTOUCHED** |
| `datasets/.../alleyfloodnet/splits/train.csv` | 136,282 | `f0b0ee073df8a9fddae818a7985392fe19688755000965d83ae945761a1eb3d1` | **IMMUTABLE / UNTOUCHED** |
| `datasets/.../alleyfloodnet/splits/validation.csv` | 30,302 | `34c6d0ab0036e2467d13028c46014457e84bb6461a52fc932f947ba951052ca8` | **IMMUTABLE / UNTOUCHED** |
| `datasets/.../alleyfloodnet/splits/test.csv` | 29,566 | `93465398e293b172a6a575c3d2e957aa9ae37cf84c5970c9ec6e74fec05030e4` | **IMMUTABLE / UNTOUCHED** |
| `datasets/.../flood_area_segmentation/splits/test.csv` | 9,016 | `1f528de183bbd6f8aa54a1be1d3c01579d46cb9a8964038a8e1df11550974b79` | **IMMUTABLE / UNTOUCHED** |
| `datasets/annotations/flood_area_segmentation/annotations.json`| 180,957 | `b4ac1a828906c5c3272d5ef855324ae151fe53b1b3fb2a91219b2a64c4fe0799` | **IMMUTABLE / UNTOUCHED** |

*Complete machine-readable checksum registry:* [`artifact_integrity_checksums.json`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h1_reconciliation/artifact_integrity_checksums.json)

---

## 2. Reconcile Flood10K Class Counts

### 2.1 Direct Recalculation from Primary CSV Records

An independent re-audit of the CSV manifests and prediction files established the following exact quantities:

```
Flood10K Raw Archive Inventory: 10,419 Files (5,093 Flooded, 5,326 Normal)
├── Clean Candidate Manifest (candidate_manifest.csv): 9,396 Records (90.18%)
│   ├── Flooded: 5,002 (53.24%)
│   └── Normal:  4,394 (46.76%)
└── Exclusion Manifest (exclusion_manifest.csv): 1,023 Records (9.82%)
    ├── Flooded Excluded: 91 (87 redundant exact duplicates, 4 FAS benchmark overlaps)
    └── Normal Excluded:  932 (833 redundant exact duplicates, 92 SVGs, 7 animated GIFs)
```

- **Manifest vs. Prediction Alignment:**
  - Candidate manifest records: exactly **9,396**.
  - Predictions CSV records: exactly **9,396**.
  - Symmetric path difference: **0**.
  - Ground-truth label disagreements between manifest and predictions: **0**.
- **Candidate Integrity & Deduplication:**
  - Unique relative paths: **9,396 / 9,396** ($100\%$ unique).
  - Unique SHA-256 hashes: **9,396 / 9,396** ($100\%$ unique; zero internal duplicates).
- **Candidate / Exclusion Boundary:**
  - Overlap between `candidate_manifest.csv` and `exclusion_manifest.csv`: **0**.

### 2.2 Resolution of the Phase 3D vs. Phase 3H Class Count Discrepancy

A discrepancy was identified between historical report prose and the actual manifest files:
- **Phase 3D Report Markdown Prose (`phase3d_split_and_candidate_report.md` line 95):**  
  Stated: `4,996 flooded`, `4,426 normal`, `9,396 total`.
- **Phase 3H Report & Prediction Files:**  
  Stated: `5,002 flooded`, `4,394 normal`, `9,396 total`.

#### Investigation Finding & Mathematical Proof of Discrepancy Cause
1. **Internal Inconsistency in Phase 3D Report Prose:**  
   In Phase 3D's report table, the sum of the reported class numbers is:
   $$4,996 + 4,426 = 9,422 \neq 9,396$$
   The prose table in Phase 3D contained an internal arithmetic contradiction: it reported a total of $9,396$ while listing class subtotals summing to $9,422$.
2. **Authoritative Manifest Parity:**  
   The actual CSV manifest [`candidate_manifest.csv`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/candidate_manifest.csv) and its accompanying summary report [`candidate_report.md`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/candidate_report.md) generated during Phase 3D on 4 November 2026 recorded:
   $$\text{Flooded} = 5,093 - 91 = \mathbf{5,002}$$
   $$\text{Normal} = 5,326 - 932 = \mathbf{4,394}$$
   $$5,002 + 4,394 = \mathbf{9,396}$$
3. **Conclusion:**  
   Phase 3H did **not** alter any labels or manifests. Phase 3H ingested the authentic, mathematically consistent manifest which has always contained **5,002 flooded** and **4,394 normal** samples. The discrepancy arose entirely from a manual transcription error in the prose table of Phase 3D's report markdown.

*Full machine-readable ledger:* [`candidate_count_reconciliation.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h1_reconciliation/candidate_count_reconciliation.csv)

---

## 3. Independent Recalculation of Diagnostic Metrics

Using strictly [`zero_shot_predictions.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h_zero_shot/zero_shot_predictions.csv) without re-running model inference, all metrics were independently recalculated from raw targets, predictions, and softmax probabilities:

### 3.1 Verification Matrix: Recalculated vs. Reported Metrics

| Metric | Independently Recalculated Value | Reported in Phase 3H (`metrics.json`) | Absolute Difference | Verification Verdict |
| :--- | :---: | :---: | :---: | :---: |
| **Total Evaluated Samples ($N$)** | **9,396** | 9,396 | $0$ | **VERIFIED EXACT** |
| **True Positives (TP)** | **4,716** | 4,716 | $0$ | **VERIFIED EXACT** |
| **True Negatives (TN)** | **1,055** | 1,055 | $0$ | **VERIFIED EXACT** |
| **False Positives (FP)** | **3,339** | 3,339 | $0$ | **VERIFIED EXACT** |
| **False Negatives (FN)** | **286** | 286 | $0$ | **VERIFIED EXACT** |
| **Overall Accuracy** | **0.614197530864** ($61.42\%$) | 0.614197530864 | $0.0000000000 \times 10^0$ | **VERIFIED EXACT** |
| **Normal Class Precision ($p_0$)** | **0.786726323639** ($78.67\%$) | 0.786726323639 | $0.0000000000 \times 10^0$ | **VERIFIED EXACT** |
| **Normal Class Recall ($r_0$)** | **0.240100136550** ($24.01\%$) | 0.240100136550 | $0.0000000000 \times 10^0$ | **VERIFIED EXACT** |
| **Normal Class F1 ($F_{1,0}$)** | **0.367916303400** | 0.367916303400 | $0.0000000000 \times 10^0$ | **VERIFIED EXACT** |
| **Flooded Class Precision ($p_1$)** | **0.585474860335** ($58.55\%$) | 0.585474860335 | $0.0000000000 \times 10^0$ | **VERIFIED EXACT** |
| **Flooded Class Recall ($r_1$)** | **0.942822870852** ($94.28\%$) | 0.942822870852 | $0.0000000000 \times 10^0$ | **VERIFIED EXACT** |
| **Flooded Class F1 ($F_{1,1}$)** | **0.722371141916** | 0.722371141916 | $0.0000000000 \times 10^0$ | **VERIFIED EXACT** |
| **Macro Precision** | **0.686100591987** | 0.686100591987 | $0.0000000000 \times 10^0$ | **VERIFIED EXACT** |
| **Macro Recall** | **0.591461503701** | 0.591461503701 | $0.0000000000 \times 10^0$ | **VERIFIED EXACT** |
| **Macro F1** | **0.545143722658** | 0.545143722658 | $0.0000000000 \times 10^0$ | **VERIFIED EXACT** |
| **ROC-AUC (Mann-Whitney Rank)** | **0.802844178669** | 0.802844178669 | $0.0000000000 \times 10^0$ | **VERIFIED EXACT** |

*Complete machine-readable verification record:* [`independent_metrics_verification.json`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h1_reconciliation/independent_metrics_verification.json)

---

## 4. Subgroup Metric Audit & Methodological Corrections

An audit of [`source_breakdown.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h_zero_shot/source_breakdown.csv) identified that six of the seven source streams in Flood10K contain **only a single ground-truth class**. Presenting two-class classification metrics on single-class streams violates statistical validity.

### 4.1 Single-Class Subgroup Audit and Corrections

| Source Stream | Ground Truth Composition | Reported Accuracy | Methodological Correction & Valid Meaning | Reported Macro F1 | Audited Macro F1 Status | Reported ROC-AUC | Audited ROC-AUC Status |
| :--- | :---: | :---: | :--- | :---: | :--- | :---: | :--- |
| **`Flooding_index`** | 2,870 Flooded, 0 Normal | $94.18\%$ | **Flooded Recall Only:** $\frac{2,703}{2,870} = 94.18\%$. Does not reflect balanced performance. | $0.4850$ | **INVALID:** Arithmetic artifact ($\frac{\text{F1}_{\text{flood}} + 0}{2}$). Normal F1 is undefined. | Empty | **UNDEFINED:** Requires both positive and negative examples. |
| **`images_index`** | 652 Flooded, 0 Normal | $96.32\%$ | **Flooded Recall Only:** $\frac{628}{652} = 96.32\%$. Does not reflect balanced performance. | $0.4906$ | **INVALID:** Arithmetic artifact. Normal F1 undefined. | Empty | **UNDEFINED:** Single-class subset. |
| **`other_flooded`** | 1,181 Flooded, 0 Normal | $93.73\%$ | **Flooded Recall Only:** $\frac{1,107}{1,181} = 93.73\%$. Does not reflect balanced performance. | $0.4838$ | **INVALID:** Arithmetic artifact. Normal F1 undefined. | Empty | **UNDEFINED:** Single-class subset. |
| **`google_scrape_lma`** | 0 Flooded, 2,886 Normal | $21.48\%$ | **Normal Recall Only:** $\frac{620}{2,886} = 21.48\%$. False alarm rate is $78.52\%$ ($2,266 / 2,886$). | $0.1768$ | **INVALID:** Arithmetic artifact ($\frac{0 + \text{F1}_{\text{normal}}}{2}$). Flooded F1 is undefined. | Empty | **UNDEFINED:** Single-class subset. |
| **`google_scrape_images`**| 0 Flooded, 816 Normal | $17.89\%$ | **Normal Recall Only:** $\frac{146}{816} = 17.89\%$. False alarm rate is $82.11\%$ ($670 / 816$). | $0.1518$ | **INVALID:** Arithmetic artifact. Flooded F1 undefined. | Empty | **UNDEFINED:** Single-class subset. |
| **`other_normal`** | 0 Flooded, 373 Normal | $41.02\%$ | **Normal Recall Only:** $\frac{153}{373} = 41.02\%$. False alarm rate is $58.98\%$ ($220 / 373$). | $0.2909$ | **INVALID:** Arithmetic artifact. Flooded F1 undefined. | Empty | **UNDEFINED:** Single-class subset. |
| **`twitter_hash_id`** | **299 Flooded, 319 Normal** | **66.99%** | **VALID BALANCED STREAM:** Accuracy $\frac{278 + 136}{618} = 66.99\%$. | **0.6515** | **STATISTICALLY VALID:** Both classes present (Flooded F1: $0.7316$, Normal F1: $0.5714$). | **0.8295** | **STATISTICALLY VALID:** Proper ranking discrimination on mixed social media stream. |

### 4.2 Mathematical Parity of Subgroup Sums

Every subgroup slice was verified to sum exactly to the candidate manifest inventory ($9,396$):
- **Source Streams:** $2,870 + 652 + 1,181 + 2,886 + 816 + 373 + 618 = \mathbf{9,396}$.
- **Resolution Slices:** $1,383 \text{ (Large)} + 3,727 \text{ (Medium)} + 4,286 \text{ (Small)} = \mathbf{9,396}$.
- **Format Slices:** $8,897 \text{ (JPEG)} + 483 \text{ (PNG)} + 16 \text{ (WEBP)} = \mathbf{9,396}$.
- **Aspect Ratio Slices:** $6,504 \text{ (Landscape)} + 741 \text{ (Portrait)} + 2,151 \text{ (Square)} = \mathbf{9,396}$.

*Full machine-readable ledger:* [`subgroup_metric_audit.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h1_reconciliation/subgroup_metric_audit.csv)

---

## 5. Review and Correction of Diagnostic Conclusions

To ensure scientific integrity, the conclusions and narratives from Phase 3H are rigorously audited below, separating measured facts from unverified claims:

### 5.1 Measured Empirical Facts (Verified)
1. **High Flooded Sensitivity on Disaster Images:** The model detected $4,716$ out of $5,002$ flooded images ($94.28\%$ recall), including $92.98\%$ on Twitter disaster photos (`twitter_hash_id`) and $94.18\%$ on FloodIMG.
2. **High False Positive Rate on Web Scrapes:** The model misclassified $3,339$ out of $4,394$ normal images as flooded ($75.99\%$ false alarm rate on uncurated negatives).
3. **Discriminative Capacity on Balanced Social Media:** On the only multi-class stream (`twitter_hash_id`, $N=618$), the model achieved an ROC-AUC of **$0.8295$** and an accuracy of **$66.99\%$**.
4. **Overall Dataset ROC-AUC:** Across all $9,396$ samples, the rank-order correlation yielded an ROC-AUC of **$0.8028$**.

### 5.2 Plausible Explanations (Grounded Context)
1. **Negative Domain Asymmetry:** AlleyFloodNet's negative training data consisted exclusively of dry urban Korean alleys. When presented with out-of-domain everyday scenes (living rooms, parks, cars, digital graphics), the model lacks representations for non-alley dry environments.
2. **Texture Loss in Downsampled Low-Resolution Images:** For images $<300\text{ px}$, downscaling and bicubic interpolation smooth out granular pavement and gravel textures, creating planar surfaces that resemble standing water.

### 5.3 Correction of Unsupported Hypotheses (Formal Retractions)
1. **Retraction on ROC-AUC Generalization Claim:**  
   *Original Report Statement:* *"An overall ROC-AUC of 0.8028 confirms that the learned feature representations generalize well above random chance / proves robust generalization."*  
   *Audit Correction:* **RETRACTED.** An ROC-AUC of $0.8028$ on an uncurated keyword-scraped dataset with high label noise does **not** prove robust generalization. It indicates that the model assigns higher relative scores to flooded images than normal images within this specific evaluation corpus, but substantial domain fragility remains.
2. **Correction on Decision Threshold Attribution:**  
   *Original Report Statement:* *"The poor accuracy stems from an uncalibrated decision threshold (0.50)."*  
   *Audit Correction:* **QUALIFIED.** Threshold miscalibration contributes to the high positive count, but it is **not the sole or primary cause**. Fundamental domain shift, lack of diverse training negatives, and non-photographic scraping noise are primary drivers. Threshold adjustment alone cannot resolve semantic confusion on non-street graphics.
3. **Rejection of the 300-Pixel Rule Proposal:**  
   *Original Report Statement:* *"Reject or flag smartphone uploads with resolution < 300 px before automated flood classification."*  
   *Audit Correction:* **UNVALIDATED HYPOTHESIS.** Filtering by resolution is an unverified heuristic that could arbitrarily discard valid low-bandwidth citizen uploads without addressing the core semantic failure modes. It must **not** be implemented as an operational rule without empirical validation.
4. **Model Readiness for Citizen Uploads:**  
   *Audit Confirmation:* The baseline model is **NOT ready** for deployment on citizen-uploaded images. Its $75.99\%$ false alarm rate on normal scenes would flood emergency dispatch systems with false flood reports.

---

## 6. Generated Reconciliation Deliverables

All required Phase 3H.1 deliverables have been generated in [`ml_service/experiments/ground_level_classifier/phase3h1_reconciliation/`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h1_reconciliation/):
- **Reconciliation Audit Report:** [`phase3h1_reconciliation_report.md`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h1_reconciliation/phase3h1_reconciliation_report.md)
- **Candidate Count Reconciliation Ledger:** [`candidate_count_reconciliation.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h1_reconciliation/candidate_count_reconciliation.csv)
- **Independent Metrics Verification JSON:** [`independent_metrics_verification.json`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h1_reconciliation/independent_metrics_verification.json)
- **Subgroup Metric Audit Ledger:** [`subgroup_metric_audit.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h1_reconciliation/subgroup_metric_audit.csv)
- **Artifact Integrity Checksums:** [`artifact_integrity_checksums.json`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h1_reconciliation/artifact_integrity_checksums.json)

---

## 7. Audit Verdict & Inconsistency Ledger

### Final Verdict: **PASS WITH WARNINGS**

#### Resolved Inconsistencies:
1. **Resolved (Class Count Discrepancy):** The apparent contradiction between Phase 3D's prose ($4,996 / 4,426$) and Phase 3H's evaluation ($5,002 / 4,394$) is proven to be a prose transcription/arithmetic error in Phase 3D's report markdown table ($4,996 + 4,426 = 9,422 \neq 9,396$). The actual CSV manifest `candidate_manifest.csv` generated on 4 November 2026 has always contained **5,002 flooded** and **4,394 normal** samples.
2. **Resolved (Mathematical Parity):** All 16 evaluation metrics reported in Phase 3H `metrics.json` were independently recalculated from raw prediction records and verified to agree with $0.0000000000 \times 10^0$ variance.
3. **Resolved (Subgroup Metric Validity):** Inappropriate two-class metrics (Accuracy as balanced metric, Macro F1, ROC-AUC) reported on single-class streams in `source_breakdown.csv` have been methodologically corrected in [`subgroup_metric_audit.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/phase3h1_reconciliation/subgroup_metric_audit.csv).
4. **Resolved (Unsupported Claims Qualified):** Unsupported claims regarding ROC-AUC proving robust generalization and the 300-pixel rejection proposal have been formally qualified or retracted.

#### Remaining Operational Warnings (Inherent to Dataset and Model):
1. **Warning 1 (Severe False Positive Bias):** The model cannot be deployed in citizen-facing pipelines in its current state due to a $75.99\%$ false alarm rate on non-flooded web imagery.
2. **Warning 2 (Negative Training Gap):** Future model iterations require negative data diversification (paved roads, vehicles, parks, wet streets) beyond the narrow dry Korean alleys present in AlleyFloodNet.

