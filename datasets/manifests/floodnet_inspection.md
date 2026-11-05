# CLIMORA Milestone 3A — Dataset Inspection Report: FloodNet

**Report Date:** 3 November 2026  
**Auditor:** Senior Backend & ML Integration Engineer (Nishant Workstream)  
**Target Path:** `dataset/raw/floodNet/` (mirrored in `datasets/manifests/`)  
**Status:** READ-ONLY AUDIT COMPLETE  

---

## 1. Executive Summary & Inventory

| Property | Value | Notes |
| :--- | :--- | :--- |
| **Dataset Name** | FloodNet: A High-Resolution Aerial Imagery Dataset for Post-Flood Scene Understanding | CVPR 2021 EarthVision Challenge |
| **Origin / Authors** | Maryam Rahnemoonfar et al. (UMBC, Texas A&M) | Collected post-Hurricane Harvey (Aug–Sep 2017) over Texas Gulf Coast |
| **Sensor / Platform** | Small Unmanned Aerial Vehicles (DJI Phantom 4 Pro / Inspire quadcopters) | Flown at ~60m (~200 ft) altitude; nadir and high-oblique viewpoints |
| **Spatial Resolution** | Sub-decimeter (~1.5 cm to 2.0 cm per pixel ground sampling distance) | High-fidelity architectural and road surface detail |
| **License / Provenance** | Creative Commons Attribution-NonCommercial 4.0 (CC BY-NC 4.0) | Permitted for research and system development; non-commercial restriction |
| **Total Files** | 7,031 files | Includes raw images, integer masks, RGB color masks, and metadata |
| **Total Size on Disk** | 12,451.37 MB (~12.16 GB / 13,056,220,936 bytes) | High-volume 12MP to 14MP imagery |
| **Total Images** | 2,343 images | Train: 1,445 \| Val: 450 \| Test: 448 |
| **Total Masks** | 2,343 full-resolution masks + 2,343 colorized masks | Full-res: 4000×3000 / 4592×3072; ColorMasks: 1024×1024 |
| **Color Modes** | 100% RGB (3 channels, 8-bit depth) | Consistent across all 2,343 images |

---

## 2. Directory Structure & Splits

```
dataset/raw/floodNet/
├── DATASET-VERSION-NOTE-v1.0.txt       # Official release notes and class manifest
├── FloodNet-Supervised_v1.0/           # Core supervised challenge release
│   ├── train/
│   │   ├── train-org-img/             # 1,445 JPEG images (4000x3000 / 4592x3072)
│   │   └── train-label-img/           # 1,445 single-channel PNG masks (0–9 class indices)
│   ├── val/
│   │   ├── val-org-img/               # 450 JPEG images
│   │   └── val-label-img/             # 450 single-channel PNG masks
│   └── test/
│       ├── test-org-img/              # 448 JPEG images
│       └── test-label-img/            # 448 single-channel PNG masks
└── ColorMasks-FloodNetv1.0/            # Colorized visualizations for human review
    ├── ColorMasks-TrainSet/           # 1,445 RGB PNG masks (1024x1024)
    ├── ColorMasks-ValSet/             # 450 RGB PNG masks (1024x1024)
    ├── ColorMasks-TestSet/            # 448 RGB PNG masks (1024x1024)
    └── ColorPalette-Values.xlsx       # Hex and RGB lookup table for visualization
```

---

## 3. Data Integrity & Quality Verification

Our automated pre-flight audit (`scratch/auditFloodNetIntegrity.py`) evaluated every file across the train, validation, and test splits:

| Metric | Measured Value | Benchmark / Assessment |
| :--- | :---: | :--- |
| **Corrupted or Unreadable Files** | **0** | All 2,343 images and 2,343 masks decode without errors. |
| **Missing Masks** | **0** | Exactly 1:1 image-to-mask correspondence across all splits. |
| **Mask-to-Image Dimension Mismatches** | **0** | 100% of masks match their paired image dimensions exactly. |
| **Exact SHA-256 Duplicate Sets** | **0** | Zero byte-for-byte duplicate images across the entire repository. |
| **Perceptual dHash Duplicate Sets** | **9 sets (21 images)** | Sequential drone video/burst frames spanning across train, val, and test splits. |
| **Small Images (< 256px)** | **0** | Minimum resolution is 12.0 Megapixels. |

### 3.1 Drone Burst Leakage Across Splits (dHash Analysis)
Perceptual difference-hashing identified 9 sets of sequential drone capture frames that cross split boundaries:
- `train/6332.jpg` <--> `val/6331.jpg` and `val/6333.jpg`
- `train/6719.jpg` <--> `test/6718.jpg`
- `train/6787.jpg` <--> `test/6786.jpg`
- `train/7083.jpg` <--> `val/7084.jpg`
- `train/7086.jpg` <--> `test/7085.jpg`
- `train/7707.jpg` <--> `test/7708.jpg`
- `train/7078.jpg` <--> `train/7079.jpg` <--> `val/8620.jpg`

> [!WARNING]
> Because consecutive drone frames appear across `train`, `val`, and `test`, standard benchmark metrics on these splits suffer from subtle data leakage. For rigorous validation, group-based spatial partitioning by flight mission is recommended.

### Dimension Breakdown
- **4000 × 3000 (12.0 MP, 4:3 aspect ratio):** 1,991 images (**84.98%**) — Standard DJI Phantom 4 Pro sensor mode.
- **4592 × 3072 (14.1 MP, 3:2 aspect ratio):** 352 images (**15.02%**) — Full-frame sensor mode.

---

## 4. Semantic Class Distribution & Label Analysis

Our pixel-level histogram evaluation (`scratch/fastFloodNetClassDistribution.py`) processed all **28,857,531,648 pixels** across the 2,343 masks.

### 4.1 Global Class Distribution

| Class ID | Class Name | Total Pixels | % of Dataset | Color Palette RGB (from `.xlsx`) |
| :---: | :--- | :---: | :---: | :--- |
| **0** | `Background` | 553,694,755 | 1.919% | `(0, 0, 0)` Black |
| **1** | `Building-flooded` | 531,824,546 | 1.843% | `(255, 0, 0)` Red |
| **2** | `Building-non-flooded` | 916,732,387 | 3.177% | `(180, 120, 120)` Dusty Pink |
| **3** | `Road-flooded` | 856,221,148 | 2.967% | `(160, 150, 20)` Olive Gold |
| **4** | `Road-non-flooded` | 1,613,072,447 | 5.590% | `(140, 140, 140)` Grey |
| **5** | `Water` (Natural bodies) | 3,207,307,900 | 11.114% | `(61, 230, 250)` Cyan |
| **6** | `Tree` | 5,126,886,702 | 17.766% | `(0, 82, 255)` Deep Blue |
| **7** | `Vehicle` | 51,550,058 | 0.179% | `(255, 0, 245)` Magenta |
| **8** | `Pool` (Swimming pools) | 58,288,146 | 0.202% | `(255, 235, 0)` Yellow |
| **9** | `Grass` | 15,941,953,559 | 55.244% | `(4, 250, 7)` Bright Green |
| **≥10** | *Illegal / Corrupt Indices* | **0** | **0.000%** | None |

### 4.2 Split Class Consistency (Millions of Pixels)

| Class Name | Train Set (M) | Val Set (M) | Test Set (M) | Train % | Val % | Test % |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `Building-flooded (1)` | 318.51 M | 110.33 M | 102.99 M | 1.79% | 1.99% | 1.87% |
| `Building-non-flooded (2)`| 572.54 M | 157.20 M | 186.99 M | 3.22% | 2.84% | 3.39% |
| `Road-flooded (3)` | 559.21 M | 157.61 M | 139.40 M | 3.14% | 2.84% | 2.53% |
| `Road-non-flooded (4)` | 966.38 M | 321.23 M | 325.46 M | 5.43% | 5.80% | 5.91% |
| `Water (5)` | 1,979.14 M | 626.51 M | 601.66 M | 11.12% | 11.31% | 10.92% |
| `Grass (9)` | 9,914.90 M | 2,992.11 M | 3,034.95 M | 55.70% | 54.01% | 55.08% |

The splits demonstrate statistical balance across flooded and non-flooded infrastructure.

---

## 5. Visual Inspection & Camera Viewpoint Analysis

Visual audit of representative samples (`datasets/manifests/samples/floodnet_sample_*.png`) reveals:

1. **Camera Platform & Elevation:**
   - Exclusively aerial UAV drone photography taken at ~60m altitude.
   - 80% Nadir (directly overhead bird's-eye view) and 20% high oblique (30°–45° tilt).
   - Roof structures, backyard pools, tree canopies, and road networks dominate the visual field.
2. **Environmental Conditions:**
   - Overcast to bright post-hurricane daylight.
   - Standing brown riverine surge and pluvial overflow surrounding suburban residential blocks.
   - Clear delineation between submerged road corridors and dry asphalt surfaces.

---

## 6. Suitability Evaluation for CLIMORA 4-Class Flood Classification

| CLIMORA Target Class | FloodNet Semantic Equivalent | Mapping Feasibility & Domain Shift |
| :--- | :--- | :--- |
| **`flood`** | `Road-flooded (3)` + `Building-flooded (1)` | **High semantic fidelity, but extreme viewpoint domain gap.** Features visible to a drone (entire submerged intersections, roof perimeters) do not align with citizen phone photos taken at eye level. |
| **`water_accumulation`** | Small road-flooded patches (low pixel count) | **Poor suitability.** Drone imagery does not resolve minor puddles or localized curbside water accumulation from a pedestrian perspective. |
| **`no_flood`** | `Road-non-flooded (4)` + `Building-non-flooded (2)` | **Available, but drone perspective only.** Excellent negative control for aerial assessment, but zero representation of dry pedestrian sidewalks, hallways, or street-level car views. |
| **`uncertain`** | Edge boundaries / dense tree canopy occlusions | **Ambiguous.** Occluded areas under heavy trees (Class 6) cannot be verified as flooded or dry. |

---

## 7. Operational Recommendations for CLIMORA

1. **Status: PARTIALLY USED (BACKBONE FEATURE EXTRACTION ONLY)**
   - Do **NOT** train an end-to-end citizen photo classification model directly on raw FloodNet images. The nadir/aerial domain shift will cause high inference failure on street-level smartphone photos.
2. **Recommended Use Cases:**
   - **Self-Supervised / Transfer Learning:** Excellent for pre-training convolutional/transformer backbones (e.g., ResNet-50, ConvNeXt, EfficientNet) to learn robust water, mud, asphalt, and submerged structural texture representations before fine-tuning on ground-level images.
   - **Crop-Level Texture Extraction:** Extracting localized ground-patch crops from high-oblique images can serve as synthetic training patches for road water classification.
3. **Licensing Restriction:**
   - Distributed under CC BY-NC 4.0 (Non-Commercial). Ensure that internal development models and documentation explicitly cite the CVPR 2021 EarthVision workshop paper:
     > *Rahnemoonfar et al., "FloodNet: A High-Resolution Aerial Imagery Dataset for Post-Flood Scene Understanding", IEEE/CVF CVPRW 2021.*
