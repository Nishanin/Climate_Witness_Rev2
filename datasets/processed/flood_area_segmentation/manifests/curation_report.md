# CLIMORA — Dataset Curation Report: Flood Area Segmentation (Phase 1)

**Execution Date:** 3 November 2026  
**Curator:** Senior Backend & ML Integration Engineer (Nishant Workstream)  
**Input Source (Raw):** `dataset/raw/flood_area_segmentation/`  
**Output Target (Curated):** `datasets/processed/flood_area_segmentation/` (mirrored in `dataset/processed/flood_area_segmentation/`)  
**Status:** PHASE 1 CURATION COMPLETE & 100% VERIFIED  

---

## 1. Executive Summary & Curation Metrics

This Phase 1 curation produces a clean, reproducible, deduplicated, and geometrically verified derivative of the Kaggle Flood Area Segmentation dataset for CLIMORA ML service development.

| Metric | Raw Dataset | Curated Output | Transformation / Delta |
| :--- | :---: | :---: | :--- |
| **Total Images** | 290 | **278** | -12 images (3 corrupted masks excluded + 9 duplicates removed) |
| **Total Masks** | 290 | **278** | Exactly 1:1 image-to-mask pairing |
| **Dimension Mismatches** | 7 pairs | **0 pairs** | 4 pairs recovered via swapped correction; 3 broken pairs dropped |
| **Exact SHA-256 Duplicates** | 8 sets (16 images) | **0** | Deduplicated to 8 unique retained representatives |
| **Confirmed Near-Duplicates** | 1 set (2 images) | **0** | `35.jpg` removed (pixel MAE=0.0 to retained `29.jpg`) |
| **Mask Format & Values** | Grayscale with anti-aliasing | **Single-channel binary (`L`)** | Strictly binary `{0, 255}` using threshold 128 |
| **Image Channels & Format** | 287 RGB, 2 Palette, 1 RGBA | **100% Standardized RGB** | 3 channels, 8-bit per channel |
| **Forbidden Auto-Labels** | N/A | **0 assigned** | All 278 kept as `candidate_water_flood` |

---

## 2. Raw Dataset Preservation & Integrity

The original raw dataset remains in its pristine, read-only state:
- **Raw File Count:** Exactly **581 files** (290 in `Image/`, 290 in `Mask/`, 1 `metadata.csv`).
- **Raw Storage Footprint:** Exactly **112,939,191 bytes** (~107.71 MB).
- **Integrity Verification:** Pre-curation and post-curation SHA-256 audits confirmed **zero files were modified, moved, renamed, or deleted**.
- All curated artifacts were generated exclusively into the isolated destination directory: `datasets/processed/flood_area_segmentation/`.

---

## 3. Image-Mask Association Corrections & Visual Verification

Our pre-flight audit detected 7 pairs with mismatched dimensions between images and masks. We conducted an in-depth visual alignment and gradient analysis (`scratch/detailedVisualInspection.py`) to verify the swapped mask hypotheses before committing any pairing corrections.

### 3.1 Visual Verification of Swapped Mask Pairs

| Image | Resolution | Source Mask | Resolution | Scene Description & Visual Evidence | Status |
| :--- | :---: | :--- | :---: | :--- | :---: |
| **`14.jpg`** | 1900 × 1425 | **`15.png`** | 1900 × 1425 | Flooded riverbank road scene with submerged shrubs. The water mask contours in `15.png` align perfectly with the shoreline gradient (edge coincidence score: 33.44) and encompass 32.58% water coverage matching the image. | **CORRECTED & RETAINED** |
| **`15.jpg`** | 1024 × 630 | **`14.png`** | 1024 × 630 | High-water urban road inundation where water covers the lower half of the roadway. Mask `14.png` matches the 1024×630 dimensions exactly, yielding 51.39% water coverage following the road boundaries. | **CORRECTED & RETAINED** |
| **`2052.jpg`**| 1012 × 490 | **`2053.png`** | 1012 × 490 | Horizontal panoramic streetscape with flooded asphalt in the lower foreground. Mask `2053.png` contours match the 1012×490 frame with 20.46% water coverage precisely along the curb line. | **CORRECTED & RETAINED** |
| **`2053.jpg`**| 1200 × 800 | **`2052.png`** | 1200 × 800 | Flooded residential neighborhood with buildings. Mask `2052.png` aligns with high edge coincidence (64.78) covering 46.18% water area matching the water surface reflections. | **CORRECTED & RETAINED** |

### 3.2 Unrecoverable Defective Samples (Excluded)

The remaining 3 mismatched pairs could not be resolved from any mask in the dataset:
1. **`1061.jpg` (660 × 440):** Mask `1061.png` is (700 × 389). Forensic hash inspection revealed `1061.png` is an exact byte duplicate of `1032.png` (SHA: `1857c955...`). The dataset creator duplicated `1032.png` and assigned it to `1061.jpg`. Furthermore, `1061.jpg` is a cropped duplicate of `24.jpg`. **Excluded.**
2. **`1079.jpg` (1024 × 682):** Mask `1079.png` is (759 × 422). Mismatched aspect ratio and crop. Original mask unrecoverable. **Excluded.**
3. **`3059.jpg` (650 × 400):** Mask `3059.png` is (1920 × 1005). Extreme dimension discrepancy; no 650×400 mask exists in the dataset. **Excluded.**

---

## 4. Deduplication Protocol & Duplicate Groups Mapping

To prevent cross-split data leakage during model training and evaluation, we deduplicated all exact and near-identical image pairs.

### 4.1 Exact SHA-256 Duplicate Groups (8 Groups)

For each group, the lowest integer stem was chosen as the retained representative; the duplicate was excluded and mapped:

| Group ID | Retained Representative | Image SHA-256 (Prefix) | Removed Duplicate | Image SHA-256 (Prefix) | Dimensions | Notes |
| :---: | :--- | :--- | :--- | :--- | :---: | :--- |
| `DUP_EXACT_01` | `18.jpg` | `9b5774c1fe...` | `1026.jpg` | `9b5774c1fe...` | 1000 × 565 | Byte-for-byte duplicate image |
| `DUP_EXACT_02` | `26.jpg` | `5c95bdabe4...` | `3020.jpg` | `5c95bdabe4...` | 693 × 390 | Byte-for-byte duplicate image |
| `DUP_EXACT_03` | `43.jpg` | `45e9ea3cb1...` | `1021.jpg` | `45e9ea3cb1...` | 5184 × 3456 | Byte-for-byte duplicate image |
| `DUP_EXACT_04` | `46.jpg` | `127fa945b0...` | `1044.jpg` | `127fa945b0...` | 1200 × 749 | Byte-for-byte duplicate image |
| `DUP_EXACT_05` | `1012.jpg` | `39b02e31a3...` | `1057.jpg` | `39b02e31a3...` | 604 × 440 | Byte-for-byte duplicate image |
| `DUP_EXACT_06` | `1033.jpg` | `d1f9d6744d...` | `3029.jpg` | `d1f9d6744d...` | 2200 × 1467 | Byte-for-byte duplicate image |
| `DUP_EXACT_07` | `1041.jpg` | `3bd08c78e2...` | `3033.jpg` | `3bd08c78e2...` | 975 × 547 | Byte-for-byte duplicate image |
| `DUP_EXACT_08` | `1049.jpg` | `5f625093cf...` | `3019.jpg` | `5f625093cf...` | 1024 × 682 | Byte-for-byte duplicate image |

### 4.2 Confirmed Near-Duplicate Group (1 Group)

- **`DUP_NEAR_01`:** `29.jpg` (retained) vs `35.jpg` (removed).
  - Both images have dimensions 1200 × 641.
  - Pixel-level array subtraction yields **Mean Absolute Error (MAE) = 0.00 and Max Absolute Error = 0.00**.
  - The RGB pixel arrays are 100% identical; their file SHA-256 differed solely due to different JFIF metadata headers.
  - `35.jpg` was removed to prevent leakage; `29.jpg` is retained.

---

## 5. Format Standardization Protocol

1. **Images (`datasets/processed/flood_area_segmentation/images/`):**
   - All 278 curated images are converted to 3-channel RGB.
   - Preserves original filenames (`0.jpg`, `1.jpg`, etc.) and spatial dimensions without resizing.
   - Saved as high-quality JPEG (quality 95) with EXIF stripped.
2. **Masks (`datasets/processed/flood_area_segmentation/masks/`):**
   - All 278 curated masks are converted to single-channel mode `L` (`<stem>.png`).
   - Binary thresholding applied at 128:
     $$\text{mask}_{\text{binary}}(x, y) = \begin{cases} 255 & \text{if } \text{mask}_{\text{raw}}(x, y) \ge 128 \\ 0 & \text{if } \text{mask}_{\text{raw}}(x, y) < 128 \end{cases}$$
   - Removes edge anti-aliasing artifacts (which accounted for 0.61% of raw pixels).
   - Saved as lossless single-channel PNGs.

---

## 6. Strict Adherence to Classification Policy

In strict compliance with project guidelines:
- **Zero automated mapping** of water coverage percentages to CLIMORA's four operational classes was performed.
- No samples were labeled as `flood`, `water_accumulation`, `no_flood`, or `uncertain`.
- Every entry in `curation_manifest.csv` is provisionally designated as:
  $$\text{provisional\_label} = \text{"candidate\_water\_flood"}$$
- These samples serve as positive candidate water imagery pending human semantic review and validation.

---

## 7. Deliverables & Manifest Architecture

The curated output directory is organized as follows:

```
datasets/processed/flood_area_segmentation/
├── images/                             # 278 standardized RGB JPEG images
├── masks/                              # 278 matching single-channel binary PNG masks
└── manifests/
    ├── curation_manifest.csv           # 278 rows: comprehensive per-sample metadata
    ├── excluded_samples.csv            # 12 rows: documented exclusion audit trail
    ├── duplicate_groups.csv            # 9 rows: duplicate-to-representative mappings
    └── curation_report.md              # Complete curation and validation documentation
```

### Manifest Columns Specification
1. **`curation_manifest.csv`:**
   `sample_id`, `curated_image_filename`, `curated_mask_filename`, `original_image_filename`, `source_mask_filename`, `width`, `height`, `channels`, `image_sha256`, `mask_sha256`, `water_pixel_count`, `total_pixel_count`, `water_percentage`, `association_status`, `curation_status`, `provisional_label`, `curation_notes`
2. **`excluded_samples.csv`:**
   `original_image_filename`, `original_mask_filename`, `reason_category`, `reason_details`, `image_width`, `image_height`, `mask_width`, `mask_height`, `image_sha256`, `mask_sha256`
3. **`duplicate_groups.csv`:**
   `group_id`, `group_type`, `retained_representative`, `retained_image_sha256`, `removed_duplicate`, `removed_image_sha256`, `hamming_distance`, `pixel_mae`, `notes`

---

## 8. Verification & Sign-Off

The automated curation test suite (`scratch/verifyCuration.py`) verified:
- [x] Raw dataset untouched: exactly 581 files, 112,939,191 bytes.
- [x] Exactly 278 curated images and 278 curated masks.
- [x] 100% 1:1 image-to-mask correspondence and exact dimension match.
- [x] 100% of images decode successfully with 3-channel RGB.
- [x] 100% of masks decode as single-channel `L` with strictly `{0, 255}` values.
- [x] Zero exact SHA-256 duplicates remain.
- [x] Zero perceptual dHash duplicates remain.
- [x] Exactly 12 excluded samples with documented reasons.
- [x] No forbidden classification labels assigned.

