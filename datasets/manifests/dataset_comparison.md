# CLIMORA Milestone 3A — Dataset Comparison & Strategic ML Assessment

**Audit Date:** 3 November 2026  
**Auditor:** Senior Backend & ML Integration Engineer (Nishant Workstream)  
**Evaluated Datasets:**
1. `dataset/raw/floodNet/` (FloodNet-Supervised v1.0)
2. `dataset/raw/flood_area_segmentation/` (Kaggle Flood Area Segmentation)  
**Deliverables Directory:** `datasets/manifests/` (mirrored to `dataset/manifests/`)  
**Status:** READ-ONLY PRE-FLIGHT AUDIT COMPLETE  

---

## 1. Executive Summary & Side-by-Side Comparison Matrix

| Property | FloodNet (CVPR 2021) | Flood Area Segmentation (Kaggle) | CLIMORA Production Target |
| :--- | :--- | :--- | :--- |
| **Origin / Provenance** | Academic (UMBC & Texas A&M / CVPR 2021) | Web-scraped collection (uploaded by Faizal Karim) | Citizen photo submissions via mobile web UI |
| **License** | CC BY-NC 4.0 (Non-commercial research) | CC0: Public Domain / Open Database | Proprietary enterprise platform |
| **Total Images** | **2,343 images** | **290 images** (280 unique) | Continuous citizen uploads |
| **Total Size on Disk** | **12,451.37 MB** (~12.16 GB) | **107.71 MB** | Upload limit: ≤ 5 MB per image |
| **Image Resolutions** | 4000×3000 (85%), 4592×3072 (15%) | 201 unique dimensions (330×244 to 2100×1367) | Modern smartphone (12MP–48MP compressed) |
| **Image Channels & Modes** | 100% RGB (3 channels) | 287 RGB, 2 Palette ('P'), 1 RGBA | Standardized 3-channel RGB (stripped EXIF) |
| **Camera Viewpoint** | **UAV / Drone Aerial (Nadir & High Oblique)** | **Ground-level, eye-level & mixed (~65% ground)** | **Ground-level citizen mobile photography** |
| **Camera Elevation** | ~60 meters (~200 feet) altitude | 0.5 to 2.0 meters (handheld / vehicular) | 1.0 to 1.8 meters (handheld phone) |
| **Annotation Format** | 10-class semantic masks (uint8 PNG) | Binary water masks (0 / 255 PNG) | 4-class classification (`flood`, `water_accumulation`, `no_flood`, `uncertain`) |
| **Label Granularity** | Road, building, vehicle, water, pool, etc. | Single binary class (Water vs Background) | Pluvial/fluvial flood vs standing puddle vs dry |
| **Corrupted Files** | 0 | 0 | Robust error handling (ImageInspector) |
| **Dimension Mismatches** | **0** (100% match) | **7 pairs mismatched** (4 swapped, 3 broken crops) | Strict schema validation |
| **Exact Duplicates** | **0** | **8 duplicate sets (16 images)** | Real-time SHA-256 deduplication |
| **Perceptual Duplicates** | **9 sets (21 images)** — flight burst leakage | **10 sets** (8 exact + 2 near duplicates) | Visual deduplication |
| **Negative Class Availability** | Yes (`Road-non-flooded`, `Building-non-flooded`) | **NO (0 negative samples; all images have water)** | Essential for citizen reporting |

---

## 2. Deep Domain Gap Analysis: Aerial vs. Citizen Mobile Photography

The fundamental divergence between the two candidate datasets and the CLIMORA operational requirements centers on **camera perspective, spatial scale, and occluding geometry**.

```
AERIAL UAV (FloodNet)                     CITIZEN SMARTPHONE (CLIMORA)
      [Drone ~60m]                               
           |                                     
           | (Nadir 90° / Oblique 45°)           [Eye Level ~1.5m]
           v                                            \  Horizontal (0° - 30°)
    [Roofs] [Pools] [Road Grids]                         v
    ============================                  [Puddle] [Curb] [Tire] [Building Base]
```

### 2.1 The Perspective Mismatch (FloodNet)
- **Nadir / Overhead Geometry:** Drone imagery is dominated by building rooftops, backyard swimming pools, tree canopies, and planar road intersections. 
- **Citizen Experience:** Citizens submit photos taken horizontally or at a downward 30° pitch from eye level or from inside passenger vehicles. Citizens photograph curbs, doorsteps, vehicle tires, standing water against masonry, and submerged sidewalks.
- **Consequence of Direct Inference:** A classifier trained solely on FloodNet will look for rooftop layouts and tree canopies. When presented with a citizen photo of water covering a car tire at a curb, it will produce unpredictable feature activations and high false-uncertainty rates.

### 2.2 The Scale and Context Advantage (Flood Area Segmentation)
- **Ground-Level Alignment:** ~65% of the Flood Area Segmentation dataset consists of eye-level pedestrian, street-level, or car-window photography during flood disasters.
- **Occluding Context:** Features vehicles partially submerged in water, reflection on standing brown water, water splashing near storefronts, and curbside views that closely mirror citizen incident reports.

---

## 3. Label Semantics & Mapping to the 4 CLIMORA Classes

CLIMORA requires classifying every uploaded observation image into one of four mutually exclusive, rigorous operational categories:

1. `flood`: Hazardous inundation, impassable roads, structural water entry, or submerged infrastructure.
2. `water_accumulation`: Localized standing water, ordinary rain puddles, shallow curbside pooling (< 5 cm) that does not constitute a dangerous flood hazard.
3. `no_flood`: Dry pavement, normal urban or natural scenery, wet rain-sheen on asphalt without accumulation.
4. `uncertain`: Obscured, out-of-focus, night/pitch-black, overexposed, or unidentifiable scenes.

### Mapping Matrix

| Candidate Class | FloodNet | Flood Area Segmentation | CLIMORA Target Class | Mapping Rules & Adjustments |
| :--- | :---: | :---: | :---: | :--- |
| **Hazardous Flood** | Class 1 (`Building-flooded`) + Class 3 (`Road-flooded`) | Any image with > 15% water and submerged vehicles/structures | **`flood`** | Valid positive indicator. In FloodNet, pixels marked 1 or 3 define severe structural flooding. In FAS, images showing deep water or submerged tires qualify. |
| **Minor Standing Water** | Small road-flooded patches (< 2% of image) | Images with 4% to 12% water coverage without submerged vehicles | **`water_accumulation`** | **Critical Ambiguity:** Neither dataset natively separates puddles from floods. Requires thresholding water mask area or manual curation. |
| **Negative Control** | Class 2 (`Building-non-flooded`) + Class 4 (`Road-non-flooded`) | **None** (Min water is 4.25%, mean is 40.7%) | **`no_flood`** | FloodNet contains ample negative pixels (1.6B non-flooded road pixels), but only from drone angles. FAS has **zero negative images**. Negative images must be supplemented from an external citizen dataset. |
| **Low Quality / Ambiguous** | Dense tree canopy occlusion (Class 6) | Blurry or low-resolution crops (`2040.jpg`, `2043.jpg`) | **`uncertain`** | Used for training confidence calibrators, rejection heads, or thresholding maximum softmax probability (< 0.65). |

---

## 4. Critical Data Quality Findings & Hazards

### Hazard 1: Severe Label Swapping in Flood Area Segmentation
Pre-flight checks discovered that the dataset creator accidentally inverted mask filenames for two pairs:
- `14.png` corresponds to `15.jpg` (both 1024×630).
- `15.png` corresponds to `14.jpg` (both 1900×1425).
- `2052.png` corresponds to `2053.jpg` (both 1200×800).
- `2053.png` corresponds to `2052.jpg` (both 1012×490).

Furthermore, images `1061.jpg`, `1079.jpg`, and `3059.jpg` have completely mismatched crops and aspect ratios compared to their masks. 

### Hazard 2: Exact Duplicate Leakage in Flood Area Segmentation
8 sets of exact byte-for-byte SHA-256 duplicate images exist. If random train/test splitting is applied, identical images will appear in both training and test sets, artificially inflating benchmark metrics.

### Hazard 3: Drone Flight Burst Leakage Across Splits in FloodNet
Perceptual hashing uncovered 9 sets of sequential drone burst shots that cross official train/validation/test split lines (e.g., `train/6719.jpg` and `test/6718.jpg` were taken fractions of a second apart along the same flight path).

---

## 5. Strategic Dataset Recommendations for CLIMORA ML Service

Based on these empirical findings, we recommend the following three-tier deployment strategy:

```
[ FloodNet (12.16 GB) ]                      [ Flood Area Segmentation ]       [ External Negative Set ]
         |                                                 |                               |
         v                                                 v                               v
Pre-train Vision Backbone                      Sanitize & Filter Ground Views      Add 300+ Dry Street & Wet Puddle
(ResNet-50 / ConvNeXt / EfficientNet)          (Fix 4 pairs, drop 3, dedup)         Photos (Pedestrian Perspective)
         \                                                 |                               /
          -------------------------------------------------+-------------------------------
                                                           |
                                                           v
                                            [ CLIMORA 4-Class Classifier ]
                                            (flood / water_accumulation /
                                                no_flood / uncertain)
```

### Recommendation 1: FloodNet — PARTIALLY USED (Pre-training Backbone Only)
- **Verdict:** **PARTIALLY USED**.
- **Role:** Feature representation pre-training only.
- **Action:** Train a semantic segmentation or deep convolutional backbone to detect water, mud, asphalt, and submerged building materials from the 2,343 high-resolution images.
- **Restriction:** Do **NOT** use directly for zero-shot inference on citizen mobile uploads. The nadir drone perspective creates an unacceptable domain shift.

### Recommendation 2: Flood Area Segmentation — PARTIALLY USED (With Mandatory Sanitization)
- **Verdict:** **PARTIALLY USED (WITH CLEANUP)**.
- **Role:** Source of ~270 ground-level positive flood training samples.
- **Mandatory Pre-processing:**
  1. Swap masks for `(14.png <-> 15.png)` and `(2052.png <-> 2053.png)`.
  2. Drop defective pairs `1061`, `1079`, and `3059`.
  3. Deduplicate exact SHA-256 duplicate sets (keep only 1 of each pair).
  4. Standardize color channels to RGB.
  5. Binarize anti-aliased mask edges at threshold 128.

### Recommendation 3: Mandatory Negative & Puddle Augmentation
- Neither dataset provides clean, ground-level citizen photos of **dry roads, dry sidewalks, or minor rain puddles** (`water_accumulation`).
- **Required Action:** To build a reliable 4-class service for CLIMORA by the November 8 deadline, we must synthesize or source ~300 ground-level negative samples (`no_flood`: dry streets, sidewalks, cars) and ~150 minor puddle samples (`water_accumulation`) from verified open sources (e.g., Cityscapes dry streets, Mapillary, or curated CC0 street photography).

---

## 6. Audit Sign-Off

- **Git Branch:** `feat/nishant-observation-backend`
- **Integrity:** Strictly read-only audit. Zero source dataset files modified, deleted, or moved.
- **Deliverables Persisted:**
  - `datasets/manifests/floodnet_inspection.md`
  - `datasets/manifests/flood_area_segmentation_inspection.md`
  - `datasets/manifests/dataset_comparison.md`
  - `datasets/manifests/contact_sheet.png`
  - `datasets/manifests/samples/*.png` (11 side-by-side verification pairs)
- All findings are backed by automated execution logs and exact byte/pixel measurements.

