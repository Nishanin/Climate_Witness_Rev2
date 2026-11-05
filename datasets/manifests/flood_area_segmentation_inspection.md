# CLIMORA Milestone 3A — Dataset Inspection Report: Flood Area Segmentation

**Report Date:** 3 November 2026  
**Auditor:** Senior Backend & ML Integration Engineer (Nishant Workstream)  
**Target Path:** `dataset/raw/flood_area_segmentation/` (mirrored in `datasets/manifests/`)  
**Status:** READ-ONLY AUDIT COMPLETE  

---

## 1. Executive Summary & Inventory

| Property | Value | Notes |
| :--- | :--- | :--- |
| **Dataset Name** | Flood Area Segmentation | Uploaded to Kaggle by Faizal Karim |
| **Origin / Source** | Web-scraped collection (media, news, search engines) | Ground-truth masks generated via crowd/manual annotation |
| **License / Provenance** | CC0: Public Domain / Open Database | Unencumbered for academic and development usage |
| **Total Files** | 581 files | 290 images + 290 masks + 1 `metadata.csv` |
| **Total Size on Disk** | 107.71 MB (112,946,801 bytes) | Compressed raw images and PNG masks |
| **Total Image Count** | 290 images | Stored in `Image/` as `.jpg` |
| **Total Mask Count** | 290 masks | Stored in `Mask/` as `.png` |
| **Metadata File** | `metadata.csv` (5,300 bytes) | Two-column index mapping `Image` filename to `Mask` filename |
| **Color Modes** | RGB: 287, Palette ('P'): 2 (`0.jpg`, `1077.jpg`), RGBA: 1 (`2019.jpg`) | Requires standardization to 3-channel RGB before training |

---

## 2. Directory Structure & File Organization

```
dataset/raw/flood_area_segmentation/
├── Image/                     # 290 JPEG images (e.g., 0.jpg, 1.jpg, ..., 3098.jpg)
├── Mask/                      # 290 PNG binary segmentation masks (e.g., 0.png, 1.png, ..., 3098.png)
└── metadata.csv               # 291 lines (header + 290 row mappings: Image,Mask)
```

The naming convention uses arbitrary integer stems (`0.jpg`, `1.jpg`, `1000.jpg`, `2000.jpg`, `3000.jpg`). 

---

## 3. Data Integrity & Defect Audit

Our automated pre-flight verification script (`scratch/auditFloodAreaSeg.py`) parsed and verified every single image and mask.

### 3.1 Corrupted or Unreadable Files
- **Corrupted files:** `0` (all 290 images and 290 masks successfully decode).

### 3.2 Severe Mask-to-Image Dimension Mismatches (7 Defective Pairs)
Out of 290 image-mask pairs, **7 pairs have mismatched dimensions**. Analysis reveals critical labeling errors:

| Image File | Image Resolution (W×H) | Mask File | Mask Resolution (W×H) | Defect Diagnosis |
| :--- | :--- | :--- | :--- | :--- |
| `14.jpg` | **1900 × 1425** | `14.png` | **1024 × 630** | **Inverted / Swapped Mask Pair!** `14.png` belongs to `15.jpg`. |
| `15.jpg` | **1024 × 630** | `15.png` | **1900 × 1425** | **Inverted / Swapped Mask Pair!** `15.png` belongs to `14.jpg`. |
| `2052.jpg` | **1012 × 490** | `2052.png` | **1200 × 800** | **Inverted / Swapped Mask Pair!** `2052.png` belongs to `2053.jpg`. |
| `2053.jpg` | **1200 × 800** | `2053.png` | **1012 × 490** | **Inverted / Swapped Mask Pair!** `2053.png` belongs to `2052.jpg`. |
| `1061.jpg` | **660 × 440** | `1061.png` | **700 × 389** | Mismatched crop/aspect ratio. Mask does not correspond to image. |
| `1079.jpg` | **1024 × 682** | `1079.png` | **759 × 422** | Mismatched crop/aspect ratio. Mask does not correspond to image. |
| `3059.jpg` | **650 × 400** | `3059.png` | **1920 × 1005** | Extreme dimension mismatch. Unusable without re-annotation. |

> [!CAUTION]
> Feeding these 7 raw pairs into standard segmentation pipelines without re-mapping will trigger spatial tensor dimension mismatch errors or train the model on inverted spatial ground truth.

### 3.3 Exact SHA-256 Duplicates (8 Duplicate Sets = 16 Files)
The raw dataset contains 8 pairs of exact byte-for-byte identical images:

| Set | SHA-256 (Prefix) | Duplicate Files |
| :---: | :--- | :--- |
| 1 | `39b02e31a3...` | `1012.jpg`, `1057.jpg` |
| 2 | `45e9ea3cb1...` | `1021.jpg`, `43.jpg` |
| 3 | `9b5774c1fe...` | `1026.jpg`, `18.jpg` |
| 4 | `d1f9d6744d...` | `1033.jpg`, `3029.jpg` |
| 5 | `3bd08c78e2...` | `1041.jpg`, `3033.jpg` |
| 6 | `127fa945b0...` | `1044.jpg`, `46.jpg` |
| 7 | `5f625093cf...` | `1049.jpg`, `3019.jpg` |
| 8 | `5c95bdabe4...` | `26.jpg`, `3020.jpg` |

### 3.4 Perceptual (dHash) Duplicates
Beyond exact byte duplicates, difference-hash perceptual matching detected **2 additional near-identical duplicate pairs**:
- `1061.jpg` and `24.jpg` (dHash: `9cc14549a3386e63`)
- `29.jpg` and `35.jpg` (dHash: `39b87253912673f3`)

Total unique images in dataset: **280 unique images** (290 raw - 8 exact dups - 2 near dups).

### 3.5 Image Dimension Variance & Small Images
- Total unique resolutions: **201 distinct dimensions** across 290 images.
- Minimum dimension: `330 × 244` (`2043.jpg`).
- Maximum dimension: `2100 × 1367` (`1000.jpg`).
- **10 images have height or width below 256 pixels**:
  - `1022.jpg` (408×230)
  - `1042.jpg` (400×240)
  - `1047.jpg` (400×225)
  - `1048.jpg` (450×250)
  - `2006.jpg` (759×219)
  - `2040.jpg` (340×221)
  - `2043.jpg` (330×244)
  - `2044.jpg` (770×230)
  - `3080.jpg` (408×230)
  - `3097.jpg` (450×253)

---

## 4. Mask Analysis & Class Distribution

The masks are single-channel grayscale PNGs intended to encode binary water segmentation:

- **Total Analyzed Pixels:** 398,254,854 pixels
- **Background Pixels (Value 0):** 215,482,991 pixels (**54.11%**)
- **Water Pixels (Value 255):** 180,325,742 pixels (**45.28%**)
- **Intermediate / Anti-aliased Pixels (Values 1–254):** 2,446,121 pixels (**0.61%**)

### Water Coverage Statistics Across 290 Images
- **Minimum Water Coverage:** `4.25%` (Image `3022.jpg`)
- **Maximum Water Coverage:** `87.87%` (Image `1002.jpg`)
- **Mean Water Coverage:** `40.70%`
- **Median Water Coverage:** `37.31%`
- **Images with < 1% Water:** `0` (Zero negative samples)
- **Images with > 80% Water:** `10`

> [!WARNING]
> **Complete Absence of Negative Class (`no_flood`):**
> Every single image in this dataset contains prominent water bodies or active flooding. There are zero non-flooded street scenes, zero dry roads, and zero clean architectural views.

---

## 5. Visual Inspection & Camera Viewpoint Analysis

Visual audit of the representative samples (`datasets/manifests/samples/fas_sample_*.png`) confirms:

1. **Viewpoint Composition:**
   - **Ground-Level / Citizen Eye-Level (~65%):** Pedestrians walking through water, passenger car interiors, vehicles stuck on roads, flooded residential driveways. This perspective matches CLIMORA citizen mobile photo uploads.
   - **Elevated / Balcony / Overpass (~20%):** Bridge shots, first/second-floor window views looking down onto flooded roadways.
   - **Aerial / Drone Shots (~15%):** High-altitude river overflows and inundated village landscapes.
2. **Water Appearance & Context:**
   - Dominated by turbid brown/muddy flood runoff, river overflow, and road inundation.
   - Significant reflection and specular highlights on calm water surfaces.
   - Vehicles, trees, and buildings act as occluding elements with complex boundaries.

---

## 6. Suitability Evaluation for CLIMORA 4-Class Flood Classification

| CLIMORA Target Class | Dataset Representation | Suitability & Gap Analysis |
| :--- | :---: | :--- |
| **`flood`** | **STRONG (Positive)** | Submerged cars, impassable streets, and waist-deep inundation are well represented from ground angles. High utility for the positive flood class. |
| **`water_accumulation`** | **WEAK / AMBIGUOUS** | Masks do not distinguish shallow street puddles (1–3 cm) from hazardous floodwaters (30–100 cm). Any water body is marked simply as `255`. |
| **`no_flood`** | **ABSENT (0 samples)** | Complete lack of negative controls. Training a classifier solely on this dataset would result in catastrophic false-positive rates on normal dry street images. |
| **`uncertain`** | **UNANNOTATED** | Night-time, heavy rain spray, or low-contrast murky scenes are not explicitly flagged or graded for confidence. |

---

## 7. Operational Recommendations for CLIMORA

1. **Status: PARTIALLY USED (WITH CLEANUP)**
   - Reject raw uncurated dataset.
   - Authorize curated usage of ~270 deduplicated, ground-level positive flood samples.
2. **Mandatory Pipeline Sanitization Before Training:**
   - **Remap Swapped Pairs:** Swap masks for `(14.png <-> 15.png)` and `(2052.png <-> 2053.png)`.
   - **Exclude Unrecoverable Pairs:** Drop `1061`, `1079`, and `3059` due to aspect/spatial misalignment.
   - **Deduplicate:** Filter out the 8 exact SHA-256 duplicate images and 2 near-duplicate pairs to avoid data leakage between train/val splits.
   - **Binarize Masks:** Threshold intermediate pixels (`mask >= 128 -> 1, mask < 128 -> 0`).
   - **Standardize Modes:** Convert all inputs to 3-channel RGB.
3. **Mandatory Negative Supplementation:**
   - Pair with an equal or larger collection of dry street, rain-wet asphalt, and normal urban scenes to establish the `no_flood` baseline.

