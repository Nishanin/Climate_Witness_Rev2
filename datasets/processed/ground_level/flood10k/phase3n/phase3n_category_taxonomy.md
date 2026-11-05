# CLIMORA Phase 3N — Ground-Level Negative Category Taxonomy

## 1. Executive Purpose & Taxonomy Architecture

In binary street-flood classification for citizen-uploaded imagery, the primary failure mode is **false positive alerts triggered by optical reflections on wet asphalt, localized rainwater drainage puddles, and non-road urban surfaces**. 

To build a classifier that reliably distinguishes actionable street flooding from non-hazardous rain events, the negative space (Class 0) cannot be treated as an undifferentiated catch-all. This document establishes a **formal 6-category negative taxonomy** to govern dataset acquisition, human annotation, and model evaluation in Phase 4.

### Fundamental Classification Boundary: Class 1 (`flood`) vs. Class 0 (Negatives)

```
┌───────────────────────────────────────────────────────────────────────────────────┐
│ CLASS 1: STREET FLOODING (POSITIVE)                                               │
│ Definition: Substantial continuous standing or flowing water inundating a         │
│ navigable street roadway, alleyway, or pedestrian walkway corridor. Water         │
│ depth visibly covers road surface markings, curbs, or vehicle tires, impeding     │
│ normal transit.                                                                   │
└─────────────────────────────────────────┬─────────────────────────────────────────┘
                                          │ Strictly Separated From
                                          ▼
┌───────────────────────────────────────────────────────────────────────────────────┐
│ CLASS 0: NON-FLOODED NEGATIVE TAXONOMY (6 ORTHOGONAL CATEGORIES)                  │
│ Category 1: dry_urban_road                     Category 4: water_accum_no_inundation│
│ Category 2: wet_asphalt_no_flood               Category 5: other_outdoor_urban     │
│ Category 3: ordinary_isolated_puddle           Category 6: irrelevant_non_photo    │
└───────────────────────────────────────────────────────────────────────────────────┘
```

> [!IMPORTANT]
> **Definitional Separation:**
> Wet pavement, surface sheen, rain glare, and isolated curb puddles do **NOT** constitute street flooding. An image belongs to Class 0 unless there is explicit visual evidence of standing water inundating the navigable corridor.

---

## 2. Category Specifications

### Category 1: `dry_urban_road` (Clean Dry Roadway Corridors)
- **Slug:** `dry_urban_road`
- **Definition:** Clear, dry roadway corridors, streets, highways, alleyways, and sidewalks with zero visible surface water.
- **Visual Attributes:** Uniform dry asphalt or concrete texture, clearly visible painted lane stripes, dry sidewalks, dry vehicle tires, daylight or streetlamp illumination without specular water reflections.
- **Negative Classifier Role:** Core baseline negative. Anchors standard urban street feature representations (lane markers, curbs, buildings, vehicles) in the absence of water.
- **Diagnostic Boundary:**
  - Must have $0\%$ wet surface area. If damp tire tracks or dew are visible without puddling, classify under `wet_asphalt_no_flood`.
  - Must depict street infrastructure. Non-road paved plazas or parking lots without street context belong to `other_outdoor_urban_scene`.
- **Target Sources:** Cityscapes (fine annotations), Mapillary Vistas (dry splits), Flood10K audited `likely_dry_street` candidates.

---

### Category 2: `wet_asphalt_no_flood` (Wet Asphalt Without Flooding — Critical Hard Negative)
- **Slug:** `wet_asphalt_no_flood`
- **Definition:** Paved roadway or sidewalk surfaces that are damp or coated with a thin film of water post-rain, displaying specular glare, light reflections, or vehicle tire spray, but with **zero standing water depth or puddle accumulation**.
- **Visual Attributes:** Darkened asphalt color, continuous or patchy surface sheen, mirror-like specular reflections of streetlights, headlights, or sky; tire spray from moving vehicles; wet curbs; rain streaks on camera lens or windshield. Road markings remain fully visible beneath the thin water film.
- **Negative Classifier Role:** **Tier-1 Critical Hard Negative.** Directly prevents false positive flood alerts caused by rain glare, wet reflections, and dark wet asphalt.
- **Diagnostic Boundary:**
  - Distinguished from `dry_urban_road`: Surface is visibly wet, darkened, and reflective.
  - Distinguished from `ordinary_isolated_puddle`: Water is a thin surface film ($< 2\text{ mm}$); no discrete concave puddle boundary or meniscus is visible.
  - Distinguished from `flood`: No standing water depth; road surface texture remains perceptible beneath the sheen; roadway is fully navigable.
- **Target Sources:** ACDC Rain Split (FHD dashcam), nuScenes Singapore rain sequences, BDD100K rainy weather split.

---

### Category 3: `ordinary_isolated_puddle` (Ordinary Minor Puddles — Hard Negative)
- **Slug:** `ordinary_isolated_puddle`
- **Definition:** Small, isolated rainwater collections in shallow asphalt depressions, potholes, or curb gutters where the vast majority ($>90\%$) of the roadway and sidewalk remains dry or merely damp, and transit is unhindered.
- **Visual Attributes:** Discrete circular or irregular puddle boundaries, visible road surface surrounding the puddle, shallow depth (pebbles or road texture visible through water), sky reflections confined to the puddle polygon.
- **Negative Classifier Role:** **Tier-1 Critical Hard Negative.** Prevents false positive triggers on standard post-rain street drainage features that do not pose flooding hazards.
- **Diagnostic Boundary:**
  - Distinguished from `wet_asphalt_no_flood`: Water has collected into a distinct localized pool with a perceptible perimeter rather than a uniform thin film.
  - Distinguished from `water_accumulation_no_inundation`: Puddle is small, isolated ($< 1\text{ m}^2$), and confined to a minor pothole or depression.
  - Distinguished from `flood`: Puddle does not obstruct the street lane; pedestrians and vehicles traverse the corridor normally without deviation.
- **Target Sources:** Mapillary Vistas 2.0 (explicit `Water` / `Puddle` instance annotations on sidewalks and road margins), crowdsourced mobile uploads.

---

### Category 4: `water_accumulation_no_inundation` (Localized Non-Hazardous Water Pooling)
- **Slug:** `water_accumulation_no_inundation`
- **Definition:** Moderate localized water accumulation in roadside ditches, storm drain catch basins, construction swales, or unpaved shoulders during or after rainfall, where water is contained and does **not** inundate the active street roadway.
- **Visual Attributes:** Water contained within drainage infrastructure (curb gutters, retention basins, roadside swales), standing water on parking lot aprons, saturated grass medians.
- **Negative Classifier Role:** **Boundary Hard Negative.** Teaches the classifier spatial context: water present *adjacent* to the street is not a street flood unless it breaches the curb and covers the travel lanes.
- **Diagnostic Boundary:**
  - Distinguished from `ordinary_isolated_puddle`: Water body is larger than an ordinary pothole puddle ($> 1\text{ m}^2$) or occupies an engineered drainage feature.
  - Distinguished from `flood`: Water is contained within curbs, gutters, or drainage easements; the primary roadway travel lanes remain open and unflooded.
- **Target Sources:** Mapillary Vistas 2.0, nuScenes, carefully vetted Flood10K candidates (`AUDIT_50_10` parking apron pooling).

---

### Category 5: `other_outdoor_urban_scene` (Non-Road Urban Context Negatives)
- **Slug:** `other_outdoor_urban_scene`
- **Definition:** Outdoor urban, suburban, or commercial environments lacking a street roadway corridor: commercial parking plazas, pedestrian mall courtyards, residential patios, building facades, transit platforms, parks, and construction grounds.
- **Visual Attributes:** Pavers, tiles, large parking bays, brick walls, trees, urban park benches, storefronts. May be dry or wet.
- **Negative Classifier Role:** Robustness negative. Prevents the classifier from assuming every outdoor urban scene is a roadway, ensuring the model attends to street infrastructure.
- **Diagnostic Boundary:**
  - Must be photographic and outdoor.
  - If a clear street corridor with vehicle travel lanes is present, reclassify under Categories 1–4.
- **Target Sources:** Cityscapes, Mapillary Vistas, Flood10K audited outdoor images (`AUDIT_50_24`, `AUDIT_50_26`).

---

### Category 6: `irrelevant_and_non_photographic` (Noise & Non-Target Imagery)
- **Slug:** `irrelevant_and_non_photographic`
- **Definition:** Non-street imagery including indoor domestic rooms, close-up macro photography (food, animals, gadgets), digital graphics, memes, infographics, weather maps, social media screenshots, and corrupted/blurry files.
- **Visual Attributes:** Indoor furniture, wallpaper, text overlays, digital vector art, German weather radar maps, extreme lens blur.
- **Negative Classifier Role:** **Out-of-Distribution / Rejection Benchmark.** These images should be systematically rejected by automated pre-filtering and must **NOT** be included in standard model training data. A holdout split is maintained solely to test the input validation pipeline.
- **Diagnostic Boundary:**
  - Any non-photographic or indoor image automatically belongs to Category 6.
- **Target Sources:** Filtered Stage C Flood10K rejections, Phase 3M audited `not_applicable` images.

---

## 3. Human Annotation Decision Flowchart

For human annotators and secondary verification workflows, the following decision logic must be applied:

```mermaid
flowchart TD
    Start["New Image for Review"] --> Q1{"Is image photographic & outdoor?"}
    Q1 -- No --> Cat6["Category 6: irrelevant_and_non_photographic<br/>(Exclude from training)"]
    Q1 -- Yes --> Q2{"Does scene contain street, roadway,<br/>alley, or sidewalk infrastructure?"}
    Q2 -- No --> Cat5["Category 5: other_outdoor_urban_scene<br/>(Parking plazas, parks, patios)"]
    Q2 -- Yes --> Q3{"Is standing water inundating the<br/>navigable roadway or walkway corridor?"}
    Q3 -- "Yes (Substantial depth / lane flooded)" --> Flood["CLASS 1: FLOOD<br/>(Positive Training Sample)"]
    Q3 -- No --> Q4{"Is any water present on surface?"}
    Q4 -- No --> Cat1["Category 1: dry_urban_road<br/>(Clean Dry Street Negative)"]
    Q4 -- Yes --> Q5{"What is the form of water?"}
    Q5 -- "Thin surface film, rain glare, sheen, spray" --> Cat2["Category 2: wet_asphalt_no_flood<br/>(Tier-1 Wet Road Hard Negative)"]
    Q5 -- "Small isolated puddle (< 1m²) in pothole/gutter" --> Cat3["Category 3: ordinary_isolated_puddle<br/>(Puddle Hard Negative)"]
    Q5 -- "Contained pool in curb/gutter/basin without inundating street" --> Cat4["Category 4: water_accumulation_no_inundation<br/>(Drainage Hard Negative)"]
```

---

## 4. Class Balance and Target Distribution Plan

To guarantee robust model performance across diverse real-world citizen uploads, the Phase 4 training corpus will be structured as follows:

| Category Slug | Semantic Role | Target Image Count | % of Negative Class | Primary Sourcing |
| :--- | :--- | :---: | :---: | :--- |
| **`wet_asphalt_no_flood`** | Tier-1 Hard Negative | 1,000 | 28.6% | ACDC (Rain), nuScenes (Rain), BDD100K |
| **`dry_urban_road`** | Baseline Road Negative | 1,000 | 28.6% | Cityscapes, Mapillary Vistas, Flood10K Audited |
| **`other_outdoor_urban_scene`**| Context Robustness | 500 | 14.3% | Mapillary Vistas, Cityscapes |
| **`ordinary_isolated_puddle`** | Hard Negative | 500 | 14.3% | Mapillary Vistas (Puddle Class), Mobile Uploads |
| **`water_accumulation_no_inundation`**| Boundary Hard Negative| 500 | 14.3% | Mapillary Vistas, nuScenes, Audited Scrapes |
| **Total Class 0 (Negative Pool)** | — | **3,500** | **100.0%** | Diverse multi-source composition |
| **Class 1 (`flood`)** | Positive Ground-Level | **2,500** | — | AlleyFloodNet Flooded + Verified Flood10K |
| **Total Training Corpus** | Balanced Binary Split | **6,000** | — | **Ratio: 1.4 Negatives : 1 Positive** |

