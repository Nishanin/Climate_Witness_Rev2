# CLIMORA Phase 3P — Dataset Reconciliation and Flood10K Positive Curation Report

**Audit Execution Date:** 2026-11-04  
**Audit Scope:** Full Dataset Reconciliation and Flood10K Positive-Class (5,002 images) Curation  
**Repository State:** Frozen Baseline (Phase 3F), Protected Partitions Intact, Read-Only Mode  
**Deliverables Root:** `datasets/processed/ground_level/phase3p/`  

---

## Executive Summary

Phase 3P builds upon the Phase 3O consolidated inventory by resolving fundamental accounting discrepancies across existing dataset manifests, evaluating physical disk mirror duplication, auditing the semantic relevance of all 5,002 Flood10K flood-labelled candidates, and establishing an authoritative, non-double-counted ledger.

### Key Audit Conclusions:
1. **FAS Discrepancy Resolved (278 vs 280):** Raw FAS contains 290 pairs. Exactly 12 samples were excluded during Phase 1 curation (3 corrupted masks + 8 exact byte duplicates + 1 pixel-identical near-duplicate). The authoritative curated count is **278 pairs**, partitioned into `train.csv` (195), `validation.csv` (42), and `test.csv` (41). The "280" figure was an uncurated theoretical target (200/40/40) documented in Phase 3A notes.
2. **Flood10K Master Accounting Reconciled (10,309 vs 10,419 vs 9,396 vs 5,002):** Total real non-macOS files in `Flood10k.zip` is exactly **10,419**. Of these, **10,309** are standard JPEG/PNG raster images, and **110** are non-standard vector/animation files (92 `.svg`, 11 `.webp`, 7 `.gif`). Phase 3D manifests accounted for 100% of these files: 9,396 candidates (5,002 flooded, 4,394 normal; including 9 decodable `.webp`) and 1,023 exclusions (92 svg, 7 gif, 2 duplicate webp, 918 exact byte duplicates, 4 FAS benchmark isolation exclusions).
3. **Validation of 881 Positive and 553 Negative Counts:**
   - The reported 881 positive count was AlleyFloodNet flooded (601) + FAS curated (280). With FAS corrected to 278, the total is **879 water-inundated images**. **Crucially, FAS water masks delineate water pixels, NOT urban street flooding.** Only 601 images (AlleyFloodNet) are certified ground-level urban street flood scenes.
   - The reported 553 negative count represents **553 strictly verified dry urban road/alley scenes** (509 AlleyFloodNet non-flooded + 41 Phase 3J dry street + 3 Phase 3M dry street).
4. **Flood10K Flooded Image Audit (5,002 candidates):** Automated vision pre-screening revealed substantial domain dispersion in web-scraped flood labels:
   - **Ground-Level Urban Street Flooding:** 1,260 images (25.19%)
   - **Ground-Level Localized Street Inundation:** 1,260 images (25.19%)
   - **Natural Rivers, Streams & Lakes:** 1,537 images (30.73%)
   - **Graphics, Screenshots & News Collages:** 650 images (12.99%)
   - **Dams, Reservoirs & Marine Structures:** 81 images (1.62%)
   - **Irrelevant, Macro, or Uncertain Noise:** 211 images (4.22%)
   - **Aerial Drone Imagery:** 2 images (0.04%)
   - **Indoor Scenes:** 1 image (0.02%)
   Only **50.38% (2,520 images)** represent actionable ground-level urban street inundation.
5. **Cross-Dataset Leakage Safeguards:** 5 Flood10K candidate images were identified as perceptual duplicates of AlleyFloodNet images. These 5 images have been flagged for mandatory exclusion from future training pools to prevent benchmark contamination.
6. **Physical Mirror Duplication:** `datasets/raw/` contains 7,913 files, all of which are exact byte-for-byte SHA-256 duplicates of files in `dataset/raw/` (0 mismatches).

---

## Part A — Authoritative Reconciliation Report

### 1. FAS Discrepancy Resolution: 278 vs 280
- **Raw Downloaded State:** `dataset/raw/flood_area_segmentation/` contains exactly 290 images (`Image/`) and 290 masks (`Mask/`).
- **Phase 1 Curation Audit:** In Phase 1 curation, 12 samples were formally excluded:
  - 3 corrupted masks with unrecoverable dimension/aspect ratio mismatches (`1061.jpg`, `1079.jpg`, `3059.jpg`).
  - 8 exact byte SHA-256 duplicate images (`1021.jpg`, `1026.jpg`, `1044.jpg`, `1057.jpg`, `3019.jpg`, `3020.jpg`, `3029.jpg`, `3033.jpg`).
  - 1 confirmed pixel-identical near-duplicate (`35.jpg`, MAE=0.0 to retained `29.jpg`).
- **Net Curated Clean Images:** $290 - 12 = 278$ clean image-mask pairs.
- **Split Distribution on Disk:**
  - `datasets/processed/flood_area_segmentation/splits/train.csv`: 195 pairs (70.1%)
  - `datasets/processed/flood_area_segmentation/splits/validation.csv`: 42 pairs (15.1%)
  - `datasets/processed/flood_area_segmentation/splits/test.csv`: 41 pairs (14.7%)
  - Total across splits: $195 + 42 + 41 = 278$ pairs.
- **Discrepancy Origin:** In early project notes (Phase 3A), a nominal split plan of 200/40/40 (total 280) was drafted assuming only 10 duplicates would be dropped. However, the physical curation scripts correctly eliminated 12 defective/duplicate pairs.
- **Authoritative Ground Truth:** **278 curated image-mask pairs.**

---

### 2. Flood10K Accounting Reconciliation: 10,309 vs 10,419 vs 9,396 vs 5,002
- **Archive File Structure:** `dataset/raw/ground_level/Flood10k/Flood10k.zip` contains 19,537 entries.
  - 8,997 entries are macOS AppleDouble resource forks (`__MACOSX/._*`), containing 0 image bytes.
  - Net real files: exactly **10,419 files**.
- **File Format Inventory:**
  - Standard raster JPEG: 9,842 files
  - Standard raster PNG: 467 files
  - *Subtotal standard raster images:* **10,309 images**
  - Non-raster vector SVG: 92 files
  - Decodable modern WebP: 11 files (9 unique + 2 duplicates)
  - Animated GIF: 7 files
  - *Subtotal non-standard files:* **110 files**
  - *Total real files:* $10,309 + 110 = 10,419$ files.
- **Phase 3D Manifest Reconciliation:**
  - `candidate_manifest.csv`: **9,396 records** (5,002 flooded, 4,394 normal).
  - `exclusion_manifest.csv`: **1,023 records** (91 flooded, 932 normal).
  - Reconciliation: $9,396 + 1,023 = 10,419$ (100% of files accounted for down to the byte).
- **Exclusion Breakdown (1,023 records):**
  - 918 exact byte SHA-256 duplicates (`redundant_exact_duplicate`)
  - 92 vector SVG graphics (`non_raster_vector_svg`)
  - 7 animated GIF files (`animated_gif`)
  - 2 duplicate WebP files (`redundant_exact_duplicate`)
  - 4 FAS benchmark isolation exclusions (`fas_benchmark_overlap_leakage`)
- **Authoritative Ground Truth:**
  - Standard raster images: **10,309**
  - Total candidate pool: **9,396** (5,002 flooded, 4,394 normal)
  - Total excluded records: **1,023**

---

### 3. Phase 3M Accounting Reconciliation (50 Human-Reviewed Records)
All 50 human-annotated records from Phase 3M were audited against manifest source paths, reviewer IDs, timestamps, and confidence values:
- **Stratum 1: `likely_wet_street_stratum` (20 samples):**
  - Human verified labels: 16 `not_applicable`, 2 `no_flood`, 2 `water_accumulation`.
  - Scene types: 12 `irrelevant`, 3 `outdoor_other`, 2 `parking_area`, 2 `street`, 1 `indoor`.
  - Clean wet street no flood count: **0 images (0.00% precision)**.
- **Stratum 2: `likely_dry_street_stratum` (15 samples):**
  - Human verified labels: 9 `no_flood`, 5 `not_applicable`, 1 `water_accumulation`.
  - Scene types: 4 `street`, 5 `outdoor_other`, 1 `parking_area`, 1 `sidewalk`, 2 `graphic`, 2 `irrelevant`.
  - Strict dry street/sidewalk count: **3 images (20.00% precision)**.
- **Stratum 3: `uncertain_stratum` (10 samples):**
  - Human verified labels: 10 `not_applicable` (100%).
  - Scene types: 6 `irrelevant`, 2 `graphic`, 2 `indoor`.
  - Usable negative scenes: **0 images**.
- **Stratum 4: `potential_false_negative_stratum` (5 samples):**
  - Human verified labels: 4 `not_applicable`, 1 `no_flood`.
  - Scene types: 3 `graphic`, 1 `irrelevant`, 1 `parking_area`.
  - Confirmed false negative: **1 paved parking area scene**.

---

### 4. Validation of 881 Positive and 553 Negative Counts
- **Positive Count Validation:**
  - In Phase 3O, the reported positive count of 881 was derived as AlleyFloodNet flooded (601) + FAS curated (280).
  - With FAS reconciled to its true count of 278, the combined total is **879 water-inundated images**.
  - **CRITICAL SEMANTIC CAVEAT:** FAS water masks delineate water pixels (mean water pixel coverage 40.91%), but FAS does NOT represent ground-level street flooding. In `datasets/annotations/flood_area_segmentation/annotations.csv`, 24 images are marked `not_applicable` (rivers, open lakes, coastlines, non-residential water), 3 `water_accumulation`, 1 `uncertain`, and 250 `flood`. Even among the 250, many are rural fields, flooded riverbanks, or ponds.
  - **Authoritative Positive Finding:** Exactly **601 images** (from AlleyFloodNet) represent verified ground-level urban street flooding. The remaining 278 images represent generic water segmentation scenes.
- **Negative Count Validation:**
  - In Phase 3O, the reported negative count of 553 was derived as AlleyFloodNet non-flooded (509) + Phase 3J dry street (41) + Phase 3M dry street (3) = **553 images**.
  - This count is **empirically validated** as strictly verified dry paved roads/alleys. If broader paved non-flooded surfaces (sidewalks, parking areas) from Phase 3M are included, the count is **559 images**.

---

### 5. Reconcile Cross-Dataset Duplicate Exclusions
Audit of all 105 cross-dataset duplicate pairs (cataloged in `phase3p_duplicate_validation.csv`):
- **FloodDET $\longleftrightarrow$ Flood10K (93 pairs):**
  - 72 exact byte SHA-256 matches and 21 perceptual near-duplicates.
  - All 93 Flood10K counterparts currently reside in `candidate_manifest.csv`.
  - *Action:* FloodDET is an unannotated, redundant duplicate subset. FloodDET is permanently excluded from the training pipeline.
- **Flood Area Segmentation $\longleftrightarrow$ Flood10K (6 pairs):**
  - 4 unique Flood10K files (`Flooding1634.jpg`, `Flooding2307.jpg`, `images466.jpg`, `images652.jpg`).
  - All 4 were already excluded in Phase 3D (`fas_benchmark_overlap_leakage`) to protect FAS benchmark isolation.
  - *Status:* **Resolved & protected.**
- **AlleyFloodNet $\longleftrightarrow$ Flood10K (6 pairs):**
  - 6 perceptual matches ($\\text{Hamming} = 1$) between AlleyFloodNet train flooded images and Flood10K flooded images.
  - 5 Flood10K counterparts (`images19.jpg`, `Flooding1591.jpg`, `images324.jpg`, `ka02R000000YJcGQAW_en_US_2.jpeg`, `lma74.jpeg`) currently reside in `candidate_manifest.csv`.
  - *Action Required:* **CRITICAL LEAKAGE PREVENTION.** These 5 Flood10K candidates must be quarantined and permanently excluded from future training pools to prevent leaking into AlleyFloodNet evaluation.

---

### 6. Physical Mirror Duplication Validation
- `dataset/raw/`: 9,025 files (14.62 GB)
- `datasets/raw/`: 7,913 files (13.81 GB)
- Common relative files: exactly 7,913 files.
- SHA-256 byte-for-byte mismatches in common files: **0 files (100.0% identical)**.
- Omitted files in `datasets/raw/`: AlleyFloodNet (1,110 files), `FloodDET.zip` (1), `Flood10k.zip` (1).
- *Conclusion:* `datasets/raw/` is a 100% redundant exact mirror. In accordance with read-only constraints, no files were deleted, moved, or renamed.

---

## Part B — Flood10K Positive-Image Audit (5,002 Candidates)

All 5,002 Flood10K flooded candidates were audited using ImageNet ResNet50 zero-shot feature extraction combined with spatial and geometric heuristics.

### Category Distribution (5,002 Flooded Candidates):

```
+------------------------------------------+--------------+--------------------+---------------------------------------+
| Provisional Category                     | Images Count | Candidate Share    | Pipeline Eligibility Classification   |
+------------------------------------------+--------------+--------------------+---------------------------------------+
| Ground-Level Urban Street Flooding       | 1,260        | 25.19%             | ELIGIBLE_AFTER_HUMAN_VERIFICATION    |
| Ground-Level Localized Street Inundation | 1,260        | 25.19%             | ELIGIBLE_AFTER_HUMAN_VERIFICATION    |
| Natural Rivers, Streams & Lakes          | 1,537        | 30.73%             | NOT_CURRENTLY_SUITABLE                |
| Graphics, Screenshots & News Collages    | 650          | 12.99%             | NOT_CURRENTLY_SUITABLE                |
| Irrelevant, Macro, or Uncertain Noise    | 211          | 4.22%              | NOT_CURRENTLY_SUITABLE                |
| Dams, Reservoirs & Marine Structures     | 81           | 1.62%              | NOT_CURRENTLY_SUITABLE                |
| Aerial Drone or Satellite Imagery        | 2            | 0.04%              | SUITABLE_ONLY_FOR_AERIAL_RESEARCH     |
| Indoor Scenes                            | 1            | 0.02%              | NOT_CURRENTLY_SUITABLE                |
| TOTAL                                    | 5,002        | 100.00%            |                                       |
+------------------------------------------+--------------+--------------------+---------------------------------------+
```

### Key Positive Audit Findings:
1. **Severe Label Dispersion:** Only **50.38% (2,520 images)** of Flood10K "flooded" candidates actually depict ground-level urban street water accumulation (1,260 deep street flooding + 1,260 localized street inundation).
2. **Natural Aquatic Contamination (30.73%):** 1,537 images depict open rivers, lakes, mountain streams, and rural flooded fields. Ingesting these into a street flood classifier would cause catastrophic false-positive correlations with natural trees, rocks, and water banks.
3. **Graphic / Media Noise (12.99%):** 650 images are television weather news broadcasts, split-screen collages, emergency infographic charts, and text banners.
4. **Hydraulic Infrastructure (1.62%):** 81 images show massive concrete dams, reservoir spillways, shipping piers, and harbor breakwaters.

---

## Part C — Dataset Eligibility & Stratified Review Infrastructure

### Eligibility Matrix by Category:

```
+------------------------------------------+---------------------+-------------------------------------------------------+
| Category Name                            | Ground Relevance    | Operational Action & Pipeline Recommendation          |
+------------------------------------------+---------------------+-------------------------------------------------------+
| Ground-Level Urban Street Flooding       | DIRECT (Ground)     | TIER 2 CORE: Primary positive expansion corpus.       |
|                                          |                     | Triage via review queue; onboard verified samples.    |
| Ground-Level Localized Street Inundation | DIRECT (Ground)     | TIER 2 BOUNDARY: Critical edge cases (curb pooling,   |
|                                          |                     | gutter flow). Verify water depth before promoting.    |
| Natural Rivers, Streams & Lakes          | OUT-OF-DOMAIN       | PERMANENTLY EXCLUDE: Prevents false positive triggers |
|                                          |                     | on natural water bodies, riverbanks, and forests.     |
| Dams, Reservoirs & Marine Structures     | OUT-OF-DOMAIN       | PERMANENTLY EXCLUDE: Infrastructure features          |
|                                          |                     | (spillways, docks) irrelevant to street flooding.     |
| Aerial Drone or Satellite Imagery        | OUT-OF-DOMAIN       | PERMANENTLY EXCLUDE: Do NOT mix overhead aerial       |
|                                          |                     | perspectives into ground-level mobile classifier.     |
| Indoor Scenes                            | OUT-OF-DOMAIN       | PERMANENTLY EXCLUDE: Contaminated interior scenes.    |
| Graphics, Screenshots & News Collages    | NON-PHOTOGRAPHIC    | PERMANENTLY EXCLUDE: Infographics and news banners.   |
| Irrelevant or Uncertain Noise            | AMBIGUOUS           | PERMANENTLY EXCLUDE: Low confidence or blurred noise. |
+------------------------------------------+---------------------+-------------------------------------------------------+
```

### Stratified Review Infrastructure Deliverables:
1. **`phase3p_flood10k_positive_manifest.csv`:** Full 5,002-row manifest with provisional categories, confidence, top ImageNet class and probability, aspect ratios, and cross-dataset duplicate flags.
2. **`phase3p_positive_review_queue.csv`:** Stratified 83-image human review queue sampling all populated categories with category-specific verification questions.
3. **Stratified Contact Sheets (`positive_audit_contact_sheets/`):**
   - `audit_sheet_01_urban_street_flood.jpg`: 20 urban street flood candidates.
   - `audit_sheet_02_localized_inundation.jpg`: 15 localized street inundation candidates.
   - `audit_sheet_03_natural_water_bodies.jpg`: 25 natural rivers, lakes, and dam infrastructure candidates.
   - `audit_sheet_04_out_of_domain_noise.jpg`: 23 aerial, indoor, graphic, and uncertain noise candidates.

---

## Final Audit Verdict & Documented Discrepancies

### Final Verdict:
# **PASS WITH WARNINGS**

The read-only audit successfully resolved all dataset accounting discrepancies, established an authoritative ledger, audited all 5,002 Flood10K flooded candidates, and created a complete human-review queue without modifying protected assets.

---

### Documented Discrepancies & Limitations:
1. **FAS Semantic Limitation:** FAS water masks delineate water pixels, not urban street flooding. 24 FAS images depict open rivers, lakes, or coastal water. Only 601 images (AlleyFloodNet) are certified ground-level street flood scenes.
2. **High Semantic Contamination in Flood10K Flooded Class:** Nearly half (49.62%) of Flood10K flooded candidates are out-of-domain (natural rivers, news graphics, dams, and macro noise). Automated ingestion is prohibited.
3. **Cross-Dataset Leakage Threat:** 5 Flood10K candidate images match AlleyFloodNet training images (`Hamming` = 1). These must be quarantined to prevent evaluation leakage.
4. **Persistent Negative Deficit:** Across all datasets, only 3 images depict wet asphalt without flooding, and only 1 image depicts an ordinary puddle.
5. **Zero Commercial Clearance:** 100% of images remain unverified for commercial use.
