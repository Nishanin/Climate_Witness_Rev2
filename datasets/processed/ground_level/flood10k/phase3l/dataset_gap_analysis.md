# CLIMORA Phase 3L — Ground-Level Dataset Gap Analysis

## 1. Executive Summary & Assessment Scope

This document provides a systematic gap analysis of CLIMORA's ground-level vision training and validation data following the completion of Phase 3K automated filtering and Phase 3J pilot curation. 

The core inquiry is:
> **Can the filtered 1,418-image candidate pool from Flood10K, combined with the existing AlleyFloodNet baseline dataset (1,110 images), support a robust, production-grade binary street-flood classifier for citizen-uploaded imagery?**

### Definitive Finding
**No.** While the filtered Flood10K candidate pool substantially expands the reservoir of dry urban roadways ($~531$ candidates), it **fails to resolve the critical shortage of hard negatives**—specifically wet, rain-slicked asphalt without standing flood water and localized ordinary puddles. Furthermore, both AlleyFloodNet and Flood10K exhibit acute deficits in low-light/nighttime scenes, geographic heterogeneity, and citizen smartphone capture angles. 

Relying solely on Flood10K normal candidates will perpetuate classifier fragility, particularly false-positive triggers during rainy weather when streets are wet but not flooded.

---

## 2. Seven-Dimension Gap Audit

### 2.1 Dry Street Scenes
- **Current Status in CLIMORA:** 
  - AlleyFloodNet contains 555 non-flooded images, but these are restricted to narrow urban alleyways in a single geographic jurisdiction.
  - Phase 3K candidate pool provides **~531 machine-triaged dry street candidates** across highways, suburban roads, and city avenues.
- **Sufficiency Rating:** **Adequate (Tier 1).**
- **Residual Gaps:** High concentration of vehicle hood perspectives in `twitter_hash_id` and wide arterial boulevards in `google_scrape_lma`. Residential driveways, pedestrian footpaths, and commercial loading docks remain under-represented.

### 2.2 Wet Asphalt Without Standing Flood Water (Hard Negatives)
- **Current Status in CLIMORA:**
  - AlleyFloodNet contains virtually zero wet-surface negatives; non-flooded images were captured on dry sunny/overcast days.
  - Phase 3J pilot human inspection revealed that **only 3 out of 400 candidates (0.75%)** represent genuine wet asphalt without flooding.
  - Phase 3K machine heuristics flagged 546 images as `likely_wet_street`, but heuristic auditing (Stage D) confirmed that the majority of these are dry roads with painted white lane lines, zebra crosswalks, or car chrome reflections that mimic specular contrast.
- **Sufficiency Rating:** **Critically Deficient (Critical Vulnerability).**
- **Operational Impact:** Because water detection algorithms rely on specular reflectance and glossiness, wet asphalt without standing accumulation is the primary real-world trigger of false-positive emergency alerts. Without hundreds of diverse wet-pavement negative examples, the classifier cannot be safely deployed during rainstorms.

### 2.3 Ordinary Puddles (Passable Depressions & Gutter Runoff)
- **Current Status in CLIMORA:**
  - AlleyFloodNet explicitly avoids puddle-level boundary cases.
  - Phase 3J pilot identified only **1 puddle in 400 images (0.25%)**.
  - Flood10K search queries targeted either general terms or severe disasters, omitting localized urban drainage features.
- **Sufficiency Rating:** **Severely Deficient.**
- **Operational Impact:** Pothole puddles and shallow curb runoff frequently trigger false alarms if the model equates any ground water reflection with street inundation.

### 2.4 Flooded Street Perspectives & Depth Diversity
- **Current Status in CLIMORA:**
  - AlleyFloodNet provides 555 flooded images, but all are captured in narrow urban alleys.
  - Flood10K contains 5,002 flooded images, but these are predominantly news media photographs of catastrophic riverine floods, submerged vehicles, and broad rural inundations.
- **Sufficiency Rating:** **Moderately Deficient.**
- **Residual Gaps:** Scarcity of early-stage, minor street flooding (e.g. water accumulating to ankle depth or covering half a travel lane).

### 2.5 Night-time, Dawn/Dusk, and Low-Light Scenes
- **Current Status in CLIMORA:**
  - AlleyFloodNet contains zero nighttime images (all daytime).
  - Flood10K normal candidates contain $< 2\%$ nighttime images. Night scenes with wet asphalt and artificial sodium/LED streetlights are almost entirely absent.
- **Sufficiency Rating:** **Severely Deficient.**
- **Operational Impact:** Nighttime flood reporting by citizens is a critical emergency response period. Under low-light conditions, headlights reflecting on wet asphalt create extreme specular highlights that confuse daytime-trained backbones.

### 2.6 Roadway Surface Materials & Weather Diversity
- **Current Status in CLIMORA:**
  - Heavy bias toward standard blacktop asphalt and concrete.
  - Cobblestone streets, brick paving, gravel rural roads, and degraded cracked surfaces are sparsely represented.
  - Weather diversity is restricted to clear or overcast daytime; fog, falling rain, and snow-melt conditions are absent.
- **Sufficiency Rating:** **Moderately Deficient.**

### 2.7 Camera Perspectives & Geographic Distribution
- **Current Status in CLIMORA:**
  - AlleyFloodNet: Stationary surveillance-style and consistent tripod-height views.
  - Flood10K: Uncalibrated web scrape dominated by European/German sources (as evidenced by German weather agency maps) and US highway photos.
  - Lack of global south urban environments (e.g., South Asian monsoon streets, Latin American urban topography) where citizen flood reporting is most frequent.
- **Sufficiency Rating:** **Moderately Deficient.**

---

## 3. Evaluation of Candidate Supplementary Dataset Sources

To remediate these identified deficits without downloading data prematurely, six external candidate benchmarks were evaluated across licensing, perspective, annotations, and CLIMORA suitability:

| Dataset Name | Official Source / Consortium | Image Volume | Camera Perspective | Annotation Availability | Licensing & Underlying Rights | Suitability for CLIMORA |
|:---|:---|:---:|:---|:---|:---|:---|
| **Mapillary Vistas (v2.0)** | Mapillary / Meta (`mapillary.com/dataset/vistas`) | 25,000 high-res images across 6 continents | Highly heterogeneous: pedestrian smartphone, bicycle, vehicle dashcam | 124 semantic classes, including `road`, `curb`, `sidewalk`, `water`, `puddle` | Research Edition: **CC BY-NC-SA 4.0**. Commercial use requires commercial license. | **Very High:** Contains explicit `puddle` and `water` masks on non-flooded street infrastructure across diverse global cities. |
| **Cityscapes Dataset** | Daimler AG, TU Darmstadt (`cityscapes-dataset.com`) | 5,000 fine, 20,000 coarse annotated | Forward-facing vehicle dashcam (uniform 1.5m height) across 50 German cities | Fine pixel-level semantic segmentation (`road`, `sidewalk`, `vehicle`) | **Custom Academic License (Strict Non-Commercial)**. Distribution outside research prohibited. | **Moderate-High (for dry streets):** Clean dry asphalt and sidewalk negatives, but dashcam angle lacks smartphone variance; zero flooded scenes. |
| **ACDC (Adverse Conditions Dataset)** | ETH Zurich (Sakaridis et al., ICCV 2021) | 4,006 high-res images | Vehicle windshield dashcam | 19 semantic classes corresponding to Cityscapes | **CC BY-NC-SA 4.0** | **High (for hard negatives):** Exactly 1,006 images in falling rain and 1,006 in nighttime conditions, providing rain-slicked asphalt and streetlight glare. |
| **nuScenes** | Motional (`nuscenes.org`) | 1,000 multimodal 20s scenes (Boston, Singapore) | 6-camera surround vehicle array | 3D bounding boxes, weather tags (`rain`, `night`) | **CC BY-NC-SA 4.0** | **Moderate:** Excellent rainy night pavement, but fixed vehicle bumper/roof perspective differs from citizen hand-held photos. |
| **BDD100K** | UC Berkeley (Yu et al., 2020) | 100,000 40s driving video clips | Windshield dashcam | Frame-level weather attributes (`rainy`, `overcast`, `night`) | **BSD 3-Clause / Academic** | **Moderate:** Abundant wet road surfaces, but dashcam perspective is uniform; lacks smartphone hand jitter and tilted angles. |
| **OpenStreetCam / KartaView** | Grab / KartaView open community | Millions of crowd-sourced street-level photos | Crowd-sourced mobile smartphones and dashcams | Geotags, road vectors, variable weather | **CC BY-SA 4.0 (Copyleft restriction)** | **Moderate-Low:** High smartphone perspective match, but requires custom filtering and CC BY-SA copyleft constraints apply. |

---

## 4. Key Recommendations

1. **Do Not Rely Exclusively on Flood10K for Negative Curation:**
   - Flood10K normal candidates are valuable for dry roadway variety, but cannot provide sufficient wet-street hard negatives or ordinary puddles.
2. **Prioritize Targeted Hard-Negative Acquisition in Phase 4:**
   - Curate a dedicated hard-negative cohort from **ACDC (rain split)** and **Mapillary Vistas (puddle/rain subset)** under non-commercial academic research terms to evaluate baseline false-alarm rates under adverse weather.
3. **Establish a Smartphone Citizen-Perspective Challenge Set:**
   - Because dashcam datasets possess distinct focal lengths and mounting heights, a small targeted set of hand-held citizen smartphone photos (dry, wet, puddle) must be curated to serve as the benchmark validation set.

