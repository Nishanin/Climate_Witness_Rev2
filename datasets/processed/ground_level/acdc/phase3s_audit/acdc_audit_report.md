# CLIMORA Phase 3S: ACDC Acquisition, Integrity, and Relevance Audit Report

**Audit Phase:** Phase 3S  
**Date:** 2026-11-05  
**Auditor:** Antigravity (CLIMORA Senior Computer Vision & ML Lead)  
**Target Dataset:** Adverse Conditions Dataset with Correspondences (ACDC)  
**Source Organization:** Computer Vision Lab, ETH Zurich (https://acdc.vision.ee.ethz.ch)  
**Audit Status:** **COMPLETE — PASS WITH GOVERNANCE RESTRICTIONS**  

---

## 1. Executive Summary

Phase 3S executes the formal acquisition, integrity, perceptual, and relevance audit of the Adverse Conditions Dataset with Correspondences (ACDC).

The dataset comprises **8,012 high-resolution RGB images** ($1920 \times 1080$) and **10,030 fine pixel-level semantic segmentation annotations**. It captures real-world urban, suburban, and highway driving routes in Switzerland under four challenging adverse weather conditions: **fog**, **nighttime**, **rain**, and **snow**, along with corresponding normal-condition daytime reference imagery for the exact same physical routes.

### Key Audit Metrics
- **Total RGB Images Verified:** **8,012 images** (100.0% readable, zero corrupted files).
- **Native Dimensions:** **1920 x 1080** across all 8,012 images (100.0% resolution uniformity).
- **Color Mode:** **RGB 8-bit** across all 8,012 images (100.0%).
- **Adverse Driving Images:** **4,006 images** (1,000 fog, 1,006 night, 1,000 rain, 1,000 snow).
- **Normal Reference Images:** **4,006 images** (exact spatial route correspondences in daytime clear weather).
- **Internal Exact Duplicates:** **0 images (0.00%)**.
- **Cross-Dataset Duplicates against CLIMORA (Flood10K, AlleyFloodNet, FAS):** **0 images (0.00%)**.
- **Temporal Sequence Correlation:** Consecutive dashcam frames exhibit high perceptual similarity ($Hamming \le 4$), mandating **group-aware sequence splitting** to avoid data leakage.
- **Flood Relevance Finding:** **Zero flood inundation** is depicted in ACDC. ACDC images capture navigable European roads under rain, snow, fog, and night. They are strictly **unsuitable for positive flood training**, but serve as an **invaluable hard-negative benchmark** for wet asphalt, wiper streaks, and headlight glare.

---

## 2. Archive Integrity & Extraction Verification

| Archive Package | Size (Bytes) | SHA-256 Checksum | Extraction Destination | Integrity Status |
| :--- | :---: | :---: | :--- | :---: |
| `rgb_anon_trainvaltest.zip` | 16,742,344,108 (~15.6 GB) | `f1765e65f077b5f33f9b58fe05b802bdecf24c798f8f95e7d217c223e5bb56d3` | `datasets/raw/acdc/extracted/rgb_anon/` | Verified Intact (Extracted) |
| `gt_trainval.zip` | 133,426,176 (~127 MB) | `e4fd19c5516e80cba18d50038f1b8721608ee762be2eb15f26e016a59bc5bbcf` | `datasets/raw/acdc/extracted/gt/` | Verified Intact (Extracted) |

- **Extraction Safety:** The RGB archive was pre-extracted and remained untouched during audit. `gt_trainval.zip` was safely extracted into `extracted/gt/` without overwriting root documentation or RGB files.

---

## 3. Dataset Distribution & Stratification

ACDC is structured into 4 adverse conditions, each split across train, validation, and test subsets, paired with normal-condition correspondences:

| Condition | Adverse Train | Normal Train Ref | Adverse Val | Normal Val Ref | Adverse Test | Normal Test Ref | Total Images |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Fog** | 400 | 400 | 100 | 100 | 500 | 500 | **2,000** |
| **Night** | 400 | 400 | 106 | 106 | 500 | 500 | **2,012** |
| **Rain** | 400 | 400 | 100 | 100 | 500 | 500 | **2,000** |
| **Snow** | 400 | 400 | 100 | 100 | 500 | 500 | **2,000** |
| **Total** | **1,600** | **1,600** | **406** | **406** | **2,000** | **2,000** | **8,012** |

---

## 4. Semantic Segmentation Annotations Analysis

The extracted ground truth under `extracted/gt/` contains **10,030 fine-annotation files**:
- **Format:** Cityscapes-compatible semantic label IDs (`_gt_labelIds.png`), train IDs (`_gt_labelTrainIds.png`), color visualizations (`_gt_labelColor.png`), and invalid content masks (`_gt_invIds.png`, `_gt_invGray.png`).
- **Cityscapes Classes Covered:** 19 standard urban driving classes: road, sidewalk, building, wall, fence, pole, traffic light, traffic sign, vegetation, terrain, sky, person, rider, car, truck, bus, train, motorcycle, bicycle.
- **Critical Water/Flood Mask Finding:**
  > [!IMPORTANT]
  > **Zero Water / Flood Class in ACDC Ground Truth:**  
  > The Cityscapes ontology implemented in ACDC does **not** include a "water" or "flood" class. Rainwater on asphalt, surface sheen, and puddles are labeled as `road` or `sidewalk`. Under strict CLIMORA governance rules, **ACDC semantic masks must NEVER be converted into flood masks**.

---

## 5. Duplicate and Leakage Audit

1. **Exact File Duplicates:**
   - 0 duplicate SHA-256 hashes exist within the 8,012 images. Every frame is a distinct photographic capture.
2. **Temporal Video Sequence Correlation:**
   - Frames are extracted from driving video sequences (e.g. `GOPR0475`, `GOPR0572`, `GP010400`).
   - Perceptual hash ($dHash$) analysis shows that consecutive frames within the same sequence have high visual overlap (Hamming distance $\le 4$).
   - **Governance Mandate:** If ACDC images are used in model training, splits must be **group-aware by sequence ID**. Frames from the same video sequence must never be split across train and validation/test.
3. **Cross-Dataset Isolation:**
   - 0 SHA-256 matches exist against Flood10K, AlleyFloodNet, Flood Area Segmentation, or FloodDET.
   - Complete geographic, temporal, and provenance independence from existing CLIMORA datasets.

---

## 6. Relevance Audit & Suitability for Flood Classification

| Weather / Condition | Scene Relevance to Street Classification | Water Evidence Observed | Flood Evidence Observed | Governance Classification |
| :--- | :--- | :--- | :--- | :--- |
| **Rain (`rgb_anon/rain`)** | Automotive forward-facing dashcam in Swiss urban/rural roads during rain | Active rain, wet road sheen, reflections, wiper arcs, tire spray | **Zero.** Navigable paved roadway with normal traffic | **`hard_negative_candidate_rain_wet_road`** |
| **Normal Ref (`*_ref`)** | Clear, overcast, or sunny daytime driving scene along identical routes | Dry asphalt, normal urban streets, curbs, sidewalks | **Zero.** Dry infrastructure | **`normal_weather_reference`** |
| **Night (`rgb_anon/night`)** | Nighttime driving scenes with streetlight and headlight illumination | Dry or damp road, headlight glare | **Zero.** Ordinary nighttime streets | **`hard_negative_candidate_night`** |
| **Fog (`rgb_anon/fog`)** | Daytime driving scenes in dense fog | Damp road surface from fog moisture | **Zero.** Navigable roadways | **`hard_negative_candidate_fog`** |
| **Snow (`rgb_anon/snow`)** | Winter driving scenes with snow and slush | Slush, packed snow, ice | **Zero.** Normal winter roads | **`hard_negative_candidate_snow`** |

> [!WARNING]
> **Strict Semantic Governance Rule:**  
> ACDC images **must not** be automatically converted to `no_flood` without documented human inspection and governance approval. Rain, wet asphalt, glare, reflections and normal weather do not prove the presence or absence of flooding. ACDC is retained as an independently identifiable dataset source.

---

## 7. Deliverables Generated

The following 8 audit artifacts have been generated in [`datasets/processed/ground_level/acdc/phase3s_audit/`](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/acdc/phase3s_audit/):

1. [acdc_file_inventory.csv](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/acdc/phase3s_audit/acdc_file_inventory.csv) — Complete inventory of archives, docs, and extracted groupings.
2. [acdc_image_manifest.csv](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/acdc/phase3s_audit/acdc_image_manifest.csv) — Exhaustive 8,012-row manifest with dimensions, hashes, and GT linkages.
3. [acdc_duplicate_audit.csv](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/acdc/phase3s_audit/acdc_duplicate_audit.csv) — Exact and perceptual duplicate findings.
4. [acdc_relevance_audit.csv](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/acdc/phase3s_audit/acdc_relevance_audit.csv) — Weather, scene, and flood eligibility classifications.
5. [acdc_license_audit.md](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/acdc/phase3s_audit/acdc_license_audit.md) — Comprehensive legal audit of ETH Zurich EULA.
6. [acdc_audit_report.md](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/acdc/phase3s_audit/acdc_audit_report.md) — This report.
7. [acdc_summary.json](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/acdc/phase3s_audit/acdc_summary.json) — Structured summary metrics.
8. [acdc_validation.json](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/acdc/phase3s_audit/acdc_validation.json) — Automated validation checks.
