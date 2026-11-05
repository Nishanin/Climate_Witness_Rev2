# CLIMORA Phase 3G.1 — Read-Only Audit Reconciliation Report

**Document ID:** `PHASE3G-1-RECONCILIATION-REPORT`  
**Workstream:** Nishant — Backend & ML Integration  
**Date:** 4 November 2026  
**Audit Target:** Verification and Reconciliation of Phase 3G Post-Training Generalization Audit  
**Authoritative References:**  
- Phase 3D Manifests & Reports: `datasets/processed/ground_level/alleyfloodnet/splits/`  
- Phase 3F Frozen Baseline: `ml_service/experiments/ground_level_classifier/baseline_v1/`  
- Phase 3G Audit Report: `ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/phase3g_generalization_report.md`  
**Operational Status:** **COMPLETED — STRICTLY READ-ONLY AUDIT**  
**Final Audit Verdict:** **PASS WITH WARNINGS** (Technical and partitioning integrity confirmed; operational warnings issued for event-level coupling and dataset legal tenure).

---

## 1. Executive Summary

Phase 3G.1 performs a strictly read-only mathematical, metadata, and legal verification of the Phase 3G baseline generalization audit. No checkpoints, datasets, annotations, split manifests, backend services, or git trees were modified.

### Key Audit Reconciliation Results
1. **Duplicate-Group Discrepancy Resolved:**  
   The authoritative Phase 3D split establishes **1,074 connected components** (groups), comprising **35 multi-image duplicate clusters** (71 images) and **1,039 singletons** (1,039 images), totaling **1,110 images**. The citation of "923 multi-image duplicate clusters" in Section 3.1 of the Phase 3G report has been identified as an erroneous prose typo/conflation with Flood10K duplicate exclusion figures (~920). The underlying partitioning in the manifests was verified to be 100% group-cohesive with **0.0% duplicate leakage**.
2. **Event-Level and Temporal Coupling Quantified:**  
   The two scraping sessions (`2025-01-28` and `2025-03-05`) were forensically recomputed. Exactly 277 images belong to `2025-01-28` (100% flooded, 0% non-flooded) and 288 images belong to `2025-03-05` (26.39% flooded, 73.61% non-flooded). Images from both scraping sessions cross partition boundaries into train, validation, and test. While perceptual duplicate isolation is established, event-level and geographic independence remain **unverified** due to the near-total absence of EXIF metadata (only 38/1,110 images contain basic software EXIF tags; 0 contain camera/GPS tags).
3. **Error Inventory Partition Membership Verified:**  
   All 10 test misclassifications (6 false positives, 4 false negatives) were cross-referenced against the frozen `final_test_predictions.csv`, authoritative Phase 3D split manifests, and raw files on disk. Every single error sample belongs **exclusively to CLIMORA's custom Phase 3D test partition**. The presence of `flood_train_/` in 9 error file paths reflects the upstream authors' flawed original raw directory structure, which CLIMORA sanitized via group-aware repartitioning while preserving read-only disk paths.
4. **Legal and Licensing Claims Qualified:**  
   Five unqualified legal statements regarding fair use, derivative copyright taint, and automated crawler enforcement were catalogued and replaced with professionally qualified technical risk assessments in a standalone addendum ([`audit_claims_review.md`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/audit_claims_review.md)). The original Phase 3G report is preserved unmodified.

---

## 2. Duplicate-Group Reconciliation

### 2.1 Reconciliation of Phase 3D vs. Phase 3G Figures

The authoritative records from Phase 3D ([`split_manifest.json`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/alleyfloodnet/splits/split_manifest.json) and [`split_report.md`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/alleyfloodnet/splits/split_report.md)) and the post-training audit from Phase 3G ([`phase3g_generalization_report.md`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/phase3g_generalization_report.md)) were audited against the raw split CSV files:

```
Authoritative AlleyFloodNet Graph Structure (1,110 Images)
└── 1,074 Total Connected Components (AFN_GRP_0001 .. AFN_GRP_1074)
    ├── 1,039 Singletons (Components of size N = 1) -> 1,039 images
    └── 35 Multi-Image Components (Components of size N > 1) -> 71 images
        ├── 34 Pair Components (Size N = 2) -> 68 images (34 duplicate pairs)
        └── 1 Trio Component (Size N = 3) -> 3 images (3 duplicate pairs)
```

### 2.2 Mathematical Quantity Disambiguation

To eliminate terminological confusion, the grouping statistics are defined and computed below:

| Metric Category | Authoritative Phase 3D Value | Phase 3G Prose Claim | Mathematical & Structural Definition | Reconciliation Finding |
| :--- | :---: | :---: | :--- | :--- |
| **Individual Images** | **1,110** | **1,110** | Total image files in AlleyFloodNet dataset. | **PERFECT MATCH** across all phases. |
| **Connected Components** | **1,074** | Omitted | Total equivalence classes formed by transitive closure of exact SHA-256 hashes + dHash $d_H = 0$ edges. | **VERIFIED:** Authoritative partition groups span `AFN_GRP_0001` through `AFN_GRP_1074`. |
| **Singletons** | **1,039** | Omitted | Connected components containing exactly $N = 1$ image. | **VERIFIED:** 1,039 images have no known duplicate in the dataset. |
| **Multi-Image Components** | **35** | **923** | Connected components containing $N > 1$ images. | **PROSE ERROR IN PHASE 3G:** True count is 35. "923" was an erroneous prose claim in Section 3.1. |
| **Component Size $N=2$ (Pairs)** | **34** | Unreported | Components consisting of exactly 2 images (32 exact duplicate pairs + 2 near-duplicate pairs). | **VERIFIED:** 34 pairs ($34 \times 2 = 68$ images). |
| **Component Size $N=3$ (Trios)** | **1** | Unreported | Components consisting of exactly 3 images (`images (22)1.jpg`, `다운로드 (43).jpg`, `images (27).jpg`). | **VERIFIED:** 1 trio ($1 \times 3 = 3$ images). |
| **Pairwise Duplicate Matches** | **37** | Unreported | $\sum \frac{N(N-1)}{2}$ edges in the duplicate graph ($34 \times 1 + 1 \times 3 = 37$). | **VERIFIED:** Exactly 37 pairwise duplicate comparisons exist. |
| **Images in Multi-Image Components** | **71** | Unreported | $\sum N$ for all components with $N > 1$ ($68 + 3 = 71$). | **VERIFIED:** $71 + 1,039 = 1,110$ total images. |
| **Cross-Partition Duplicate Leakage** | **0.0% (0 groups)** | **0.0% (0 groups)** | Groups containing members in $>1$ partition split. | **PERFECT MATCH:** All 35 multi-image groups reside 100% in `train`. |

### 2.3 Root Cause of the "923" Discrepancy
Forensic examination of the codebase reveals that the number `923` does **not** correspond to any AlleyFloodNet grouping metric. It arose from an authoring error in Phase 3G Section 3.1 where:
- In Phase 3C and Phase 3D, the Flood10K candidate filtering excluded **920 redundant raster duplicates** (and 1,023 total entries in `exclusion_manifest.csv`).
- In AlleyFloodNet, the group ID namespace ranges up to `AFN_GRP_1074`, and the training partition contains 741 groups ($741 + 166 \text{ val} = 907$).
- The author erroneously drafted *"All 923 multi-image duplicate clusters were strictly quarantined"* instead of *"All 35 multi-image duplicate clusters were strictly quarantined"*.
- The machine-readable manifests (`train.csv`, `validation.csv`, `test.csv`) and `split_manifest.json` have always contained the correct **35 multi-image clusters** and **1,074 total groups**.

The complete reconciliation matrix is archived in:  
[`duplicate_group_reconciliation.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/duplicate_group_reconciliation.csv)

---

## 3. Event-Level Independence Verification

### 3.1 Recomputed Scraping Session Distributions

AlleyFloodNet filenames record client-side download timestamps for a majority of files. The distribution of these sessions across the Phase 3D partitions is recomputed below:

| Scraping Session | Partition | Total Images | Flooded Count | Flooded % | Non-Flooded Count | Non-Flooded % | Partition Independence Status |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **`2025-01-28`** | **Train** | 191 | 191 | 100.00% | 0 | 0.00% | Crosses into Train ($68.95\%$) |
| **`2025-01-28`** | **Validation** | 40 | 40 | 100.00% | 0 | 0.00% | Crosses into Validation ($14.44\%$) |
| **`2025-01-28`** | **Test** | 46 | 46 | 100.00% | 0 | 0.00% | Crosses into Test ($16.61\%$) |
| **`2025-01-28` Subtotal** | **All Splits** | **277** | **277** | **100.00%** | **0** | **0.00%** | **Distributed across all 3 splits** |
| **`2025-03-05`** | **Train** | 193 | 49 | 25.39% | 144 | 74.61% | Crosses into Train ($67.01\%$) |
| **`2025-03-05`** | **Validation** | 49 | 13 | 26.53% | 36 | 73.47% | Crosses into Validation ($17.01\%$) |
| **`2025-03-05`** | **Test** | 46 | 14 | 30.43% | 32 | 69.57% | Crosses into Test ($15.97\%$) |
| **`2025-03-05` Subtotal** | **All Splits** | **288** | **76** | **26.39%** | **212** | **73.61%** | **Distributed across all 3 splits** |
| **Other / Undated** | **Train** | 393 | 181 | 46.06% | 212 | 53.94% | Train partition |
| **Other / Undated** | **Validation** | 77 | 37 | 48.05% | 40 | 51.95% | Validation partition |
| **Other / Undated** | **Test** | 75 | 30 | 40.00% | 45 | 60.00% | Test partition |
| **Other / Undated Subtotal**| **All Splits** | **545** | **248** | **45.50%** | **297** | **54.50%** | **Distributed across all 3 splits** |
| **Entire Dataset** | **Train** | **777** | **421** | **54.18%** | **356** | **45.82%** | **70.00% of dataset** |
| **Entire Dataset** | **Validation** | **166** | **90** | **54.22%** | **76** | **45.78%** | **14.95% of dataset** |
| **Entire Dataset** | **Test** | **167** | **90** | **53.89%** | **77** | **46.11%** | **15.05% of dataset** |
| **Total** | **All Splits** | **1,110** | **601** | **54.14%** | **509** | **45.86%** | **100.00% parity** |

The granular event distribution table is saved at:  
[`event_distribution_reconciliation.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/event_distribution_reconciliation.csv)

### 3.2 Metadata Audit: What is Verifiable vs. What is Inferred

To adhere strictly to verifiable evidence without speculating on unknown event identities:
1. **EXIF Metadata Findings:**  
   Inspection of all $1,110$ raw AlleyFloodNet image binaries revealed that only **38 images ($3.42\%$) possess any EXIF tags whatsoever**. None of these 38 images contain GPS coordinates, camera serial numbers, or photographer tags (only generic software tags such as `Adobe Photoshop 7.0`).
2. **Filename Timestamps:**  
   The timestamps embedded in filenames (e.g. `images - 2025-01-28T151804.422.jpg` and `화면 캡처 2025-03-05 162352.jpg`) represent **client-side filesystem download/screengrab timestamps created on the scraper's machine**, NOT the wall-clock time the flood event occurred.
3. **Scraping Batch Coupling Confirmed:**  
   Images saved during the exact same scraping hour on January 28, 2025 (e.g. Hour 15: 101 train, 17 val, 24 test; Hour 16: 67 train, 16 val, 16 test) were partitioned across all three splits.

### 3.3 Strict Independence Status Determination

- **Established & Verified Forms of Independence:**
  - **Cryptographic Independence:** 0% identical SHA-256 image hashes cross partitions.
  - **Perceptual Near-Duplicate Independence:** 0% perceptual duplicates ($d_{\text{Hamming}} \le 0$) cross partitions.
  - **Cluster Cohesion:** All 35 multi-image duplicate groups are isolated within the training split.
- **Violated Forms of Independence:**
  - **Scraping-Batch Independence:** Violated. Images scraped in the same download bursts (`2025-01-28` and `2025-03-05`) appear in all three partitions.
- **Unverified Forms of Independence:**
  - **Event-Level Independence:** **UNVERIFIED.** Because EXIF metadata is stripped and images originate from keyword searches, it is mathematically unprovable whether an image in `train` and an image in `test` depict the same flood event or different flood events.
  - **Geographic Independence:** **UNVERIFIED.** Specific municipal locations cannot be verified from metadata alone.
  - **Photographer Independence:** **UNVERIFIED.** Authorship attribution is absent from raw image metadata.

---

## 4. Error Inventory Split Membership Verification

### 4.1 Verification Against Frozen Predictions, Manifests, and Disk Paths

All 10 test misclassifications recorded in Phase 3F and audited in Phase 3G were cross-checked across the system:

| Sample ID | True Label | Pred Label | Prob(Flood) | Assigned Partition | In `test.csv`? | In `train.csv`? | In `val.csv`? | File Exists on Disk? | Relative Source Path |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **AFN_0216** | `non_flooded` | `flooded` | $0.5915$ | `test` | **True** | False | False | **True** | `flood_test_/non_flooded/다운로드.jpg` |
| **AFN_0305** | `flooded` | `non_flooded` | $0.0008$ | `test` | **True** | False | False | **True** | `flood_train_/flooded/images (11).jpg` |
| **AFN_0416** | `flooded` | `non_flooded` | $0.1472$ | `test` | **True** | False | False | **True** | `flood_train_/flooded/images - 2025-01-28T151804.422.jpg` |
| **AFN_0535** | `flooded` | `non_flooded` | $0.2338$ | `test` | **True** | False | False | **True** | `flood_train_/flooded/images - 2025-01-28T163935.282.jpg` |
| **AFN_0693** | `flooded` | `non_flooded` | $0.0525$ | `test` | **True** | False | False | **True** | `flood_train_/flooded/화면 캡처 2025-03-05 162352.jpg` |
| **AFN_0784** | `non_flooded` | `flooded` | $0.6282$ | `test` | **True** | False | False | **True** | `flood_train_/non_flooded/images (13).jpg` |
| **AFN_0791** | `non_flooded` | `flooded` | $0.8245$ | `test` | **True** | False | False | **True** | `flood_train_/non_flooded/images (21).jpg` |
| **AFN_0799** | `non_flooded` | `flooded` | $0.8954$ | `test` | **True** | False | False | **True** | `flood_train_/non_flooded/images (3).jpg` |
| **AFN_0803** | `non_flooded` | `flooded` | $0.9992$ | `test` | **True** | False | False | **True** | `flood_train_/non_flooded/images (34).jpg` |
| **AFN_0917** | `non_flooded` | `flooded` | $0.9999$ | `test` | **True** | False | False | **True** | `flood_train_/non_flooded/다운로드 (46) 3.jpg` |

The verified error split membership ledger is preserved at:  
[`error_split_membership.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/error_split_membership.csv)

### 4.2 Resolution of `flood_train_` vs `flood_test_` Directory Names

A surface inspection of the relative source paths reveals that:
- Sample `AFN_0216` has a path beginning with `flood_test_/`.
- Samples `AFN_0305`, `AFN_0416`, `AFN_0535`, `AFN_0693`, `AFN_0784`, `AFN_0791`, `AFN_0799`, `AFN_0803`, and `AFN_0917` have paths beginning with `flood_train_/`.

**Explanation:**
1. **Upstream Published Structure:** The original dataset publishers distributed AlleyFloodNet pre-divided into two physical directories: `flood_train_/` and `flood_test_/`.
2. **Upstream Leakage Flaw:** As established during Phase 3B and Phase 3C, the publishers' original split contained severe cross-split data contamination, including exact byte duplicates and near-duplicate pairs bridging their `flood_train_` and `flood_test_` folders.
3. **CLIMORA Group-Aware Repartitioning:** In Phase 3D, CLIMORA discarded the upstream split logic and pooled all 1,110 images into a single group-aware, stratified deterministic partitioning (70% train, 15% validation, 15% test).
4. **Preservation of Immutable Source Paths:** To preserve the read-only integrity of the underlying files without mutating directory structures, Phase 3D retained the original relative paths as immutable pointers.
5. **Conclusion:** The prefix `flood_train_/` in an error's path denotes its **historical storage location on disk**, NOT its experimental partition in CLIMORA. Every single one of the 10 errors was evaluated strictly as part of CLIMORA's custom Phase 3D `test` set. None were trained on.

---

## 5. Licensing Language Review Summary

Section 6 of `phase3g_generalization_report.md` was audited for evidentiary rigor and legal qualification:
- Five unqualified legal claims were identified (assertions of definitive fair-use compliance, assertions that model weights carry "derivative copyright taint", statements of absolute commercial prohibition, claims regarding automated crawler bots, and news agency ownership assertions).
- In accordance with audit requirements, the original report was **left untouched**.
- A standalone addendum, [`audit_claims_review.md`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/audit_claims_review.md), was created to provide professionally qualified technical risk assessments.
- **Qualified Operational Position:** AlleyFloodNet remains suitable for non-commercial internal research and feature benchmarking, but commercial production deployments should use models trained on user-consented mobile uploads and cleared CC-0/public domain imagery.

---

## 6. Generated Audit Artifacts

All required Phase 3G.1 deliverables have been generated and validated:

| File Name | Location | Description |
| :--- | :--- | :--- |
| **`phase3g_reconciliation_report.md`** | [`phase3g_reconciliation_report.md`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/phase3g_reconciliation_report.md) | Authoritative post-audit reconciliation report. |
| **`duplicate_group_reconciliation.csv`** | [`duplicate_group_reconciliation.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/duplicate_group_reconciliation.csv) | Full mathematical comparison of Phase 3D vs. Phase 3G grouping metrics. |
| **`event_distribution_reconciliation.csv`** | [`event_distribution_reconciliation.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/event_distribution_reconciliation.csv) | Recomputed class distributions and split allocations for scraping sessions. |
| **`error_split_membership.csv`** | [`error_split_membership.csv`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/error_split_membership.csv) | Cross-checked partition membership and disk path validation for 10 errors. |
| **`audit_claims_review.md`** | [`audit_claims_review.md`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/audit_claims_review.md) | Standalone legal language review and replacement addendum. |

---

## 7. Audit Verdict & Inconsistency Ledger

### Final Verdict: **PASS WITH WARNINGS**

#### Resolved Inconsistencies:
1. **Resolved:** The "923 multi-image duplicate clusters" citation in Phase 3G report prose is reconciled with the authoritative Phase 3D manifests (35 multi-image clusters, 1,039 singletons, 1,074 total groups). Manifests are 100% verified.
2. **Resolved:** The presence of `flood_train_` in 9 of the 10 test errors is verified as an immutable source-path artifact from the authors' raw archive, not a cross-partition evaluation error.
3. **Resolved:** Discrepancies between timestamped scraping sessions and class balances are verified with exact counts ($277$ images in `2025-01-28`, all flooded; $288$ images in `2025-03-05`, 76 flooded / 212 non-flooded).
4. **Resolved:** Unqualified legal claims in Phase 3G have been formally superseded by [`audit_claims_review.md`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/audit_claims_review.md).

#### Remaining Operational Warnings (Inherent to Dataset):
1. **Warning 1 (Scraping Session Coupling):** AlleyFloodNet partitions share client-side download batches (`2025-01-28` and `2025-03-05`). True event-level, geographic, and photographer independence cannot be verified due to the absence of EXIF metadata in $96.6\%$ of images.
2. **Warning 2 (Commercial Tenure):** Raw AlleyFloodNet contains unverified third-party imagery (including commercial stock watermarks). Checkpoints trained on this dataset must remain strictly quarantined for internal research and cannot be deployed in commercial client-facing endpoints.

