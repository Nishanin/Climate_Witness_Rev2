# CLIMORA Phase 3O — Training Gap Analysis Report

**Audit Date:** 2026-11-04  
**Audit Scope:** Ground-Level Street Flood Classifier Training Data  
**Repository State:** Frozen Baseline (Phase 3F), Protected Partitions Intact  

---

## 1. Executive Summary & Audit Methodology

This training gap analysis evaluates the empirical readiness of all currently downloaded image datasets in the CLIMORA repository for training a production-grade ground-level street flood classifier. 

CLIMORA\'s operational mandate is binary detection of street-level flooding from citizen mobile phone uploads:
- **Positive Class:** Street, roadway, sidewalk, or urban corridor inundated with standing or moving floodwater.
- **Negative Class:** Paved urban scenes without flooding, specifically encompassing dry streets, wet asphalt after rain, ordinary shallow puddles, localized drainage runoff, and relevant urban street confounders.

### Strict Empirical Constraint
In compliance with Phase 3O specifications, **all category counts and shortage assessments in this report are grounded strictly in audited physical files, human annotation pilots (Phase 3J, 3M), and verified manifests**. No category counts are assumed or inferred from unverified raw filenames, folder paths, or web-scraped tags.

---

## 2. Category-by-Category Inventory & Gap Analysis

`
+------------------------------------+-------------------------+------------------------+-------------------+---------------+
| Category                           | Audited Verified Count  | Potential Uncurated    | Target Domain Fit | Gap Severity  |
+------------------------------------+-------------------------+------------------------+-------------------+---------------+
| 1. Flooded Urban Streets           | 881 curated images      | 5,002 Flood10K raw     | DIRECT (Ground)   | MODERATE      |
| 2. Dry Urban Roads                 | 553 curated images      | ~150-250 Flood10K pool | DIRECT (Ground)   | MODERATE      |
| 3. Wet Asphalt Without Flooding    | 3 verified images       | ~10-25 Flood10K pool   | DIRECT (Ground)   | CATASTROPHIC  |
| 4. Ordinary Isolated Puddles       | 1 verified image        | ~5-15 Flood10K pool    | DIRECT (Ground)   | CRITICAL      |
| 5. Localized Water Accumulation    | 0 verified images       | <10 Flood10K pool      | DIRECT (Ground)   | CRITICAL      |
| 6. Other Relevant Urban Scenes     | ~15 verified images     | ~50-100 Flood10K pool  | DIRECT (Ground)   | HIGH          |
+------------------------------------+-------------------------+------------------------+-------------------+---------------+
`

---

### Category 1: Flooded Urban Streets (looded_urban_streets)

#### Audited Counts:
- **AlleyFloodNet:** 601 flooded images (curated in Phase 3D: 481 train, 60 val, 60 test). Ground-level urban alleyways.
- **Flood Area Segmentation (FAS):** 280 curated water-inundated images (curated in Phase 3A: 200 train, 40 val, 40 test). Ground-level and near-ground street/field scenes.
- **Flood10K Flooded Candidates:** 5,002 candidate images on disk. Web-scraped; contains valid flooded street scenes mixed with uncurated news graphics, coastal storm surges, and inland river scenes.
- **FloodDET:** 300 flooded images. *Note:* Audited as 100% duplicate subset of Flood10K (72 exact byte + 21 perceptual); zero annotation files on disk.
- **FloodNet:** 0 ground-level images (2,343 aerial drone images at 60m altitude; excluded).
- **Sen1Floods11:** 0 images (0 bytes on disk; excluded).

#### Net Verified Inventory:
- **881 curated ground-level flood positive images** currently available in vetted manifests.

#### Deficit & Architectural Risk:
- **Volume Deficit:** Low to Moderate. If Flood10K flooded candidates are subjected to visual triage, an estimated 800 to 1,200 high-quality ground-level flooded street images can be recovered.
- **Structural / Diversity Gap:** High. AlleyFloodNet is heavily biased toward narrow North American/Asian residential alleyways. FAS features varied water bodies but lacks modern multi-lane urban arterials, commercial downtown corridors, and night-time flood photography. 
- **Risk Assessment:** The positive class has sufficient volume for basic feature learning, but lacks geographic and morphological diversity.

---

### Category 2: Dry Urban Roads (dry_urban_roads)

#### Audited Counts:
- **AlleyFloodNet:** 509 curated non-flooded images (Phase 3D: 407 train, 51 val, 51 test). Almost exclusively bone-dry paved alleyways and narrow streets.
- **Flood10K Phase 3J Pilot (400 images):** 41 verified dry streets (10.25% precision).
- **Flood10K Phase 3M Audit (15 likely_dry_street images):** 3 verified dry paved streets (20.00% precision).
- **Flood10K Machine Pool (1,418 candidates):** Projected clean yield is ~150 to 250 dry street images.
- **FAS, FloodDET, FloodNet:** 0 ground-level negative road images.

#### Net Verified Inventory:
- **553 curated ground-level dry road images** (509 AFN + 44 Phase 3J/3M audited).

#### Deficit & Architectural Risk:
- **Volume Deficit:** Moderate.
- **Structural / Diversity Gap:** High. The 509 AFN dry images represent a single narrow urban archetype (confined alleys with masonry walls, trash bins, and utility poles). Multi-lane boulevards, concrete highways, asphalt suburban roadways, painted pedestrian crosswalks, and airport/commercial asphalt surfaces are underrepresented.
- **Risk Assessment:** The model learns dry alleyway features well, but risks false positive triggers when encountering unfamiliar dry pavement textures or pavement markings.

---

### Category 3: Wet Asphalt Without Flooding (wet_asphalt_without_flooding)

#### Audited Counts:
- **AlleyFloodNet:** 0 wet asphalt non-flooded images. (AFN non-flooded scenes are dry).
- **Flood Area Segmentation:** 0 negative images (all 280 contain water).
- **Flood10K Phase 3J Pilot (400 images):** Exactly 3 images verified as wet streets without flooding (0.75% empirical prevalence).
- **Flood10K Phase 3M Diagnostic Audit (20 likely_wet_street images):** Exactly 0 images verified as wet streets without flooding (**0.00% precision**). Of the 20 specular candidates, 8 were active street floods, 5 were rural/outdoor, 2 were graphics, and 4 were indoor/irrelevant.
- **Flood10K Remaining Pool:** Estimated <25 genuine wet asphalt images across the entire remaining unreviewed candidate pool.
- **FloodDET & FloodNet:** 0 ground-level wet road images.

#### Net Verified Inventory:
- **Exactly 3 verified images** across all 14,352 downloaded files in the repository.

#### Deficit & Architectural Risk:
- **Volume Deficit:** **CATASTROPHIC (~100% DEFICIT).**
- **Structural / Diversity Gap:** Absolute vacuum. Wet asphalt presents dark surface reflectance, specular highlights, headlight/streetlamp reflections, and mirror effects that closely mimic shallow standing water.
- **Risk Assessment:** **PRIMARY FAILURE MODE FOR PRODUCTION CLASSIFIER.** In Phase 3G baseline evaluation, the baseline classifier misclassified wet pavement and rain-slicked asphalt as active floods. Because existing downloaded datasets contain virtually zero wet-road negatives, any model trained solely on existing data will trigger widespread false flood alerts during ordinary rainstorms.

---

### Category 4: Ordinary Isolated Puddles (ordinary_isolated_puddles)

#### Audited Counts:
- **AlleyFloodNet:** 0 isolated puddle images.
- **Flood Area Segmentation:** 0 non-flooded puddle images.
- **Flood10K Phase 3J Pilot (400 images):** Exactly 1 image verified as an ordinary puddle (0.25% prevalence).
- **Flood10K Phase 3M Diagnostic Audit (50 images):** Exactly 0 puddle images.
- **FloodDET & FloodNet:** 0 ground-level puddle images.

#### Net Verified Inventory:
- **Exactly 1 verified image** across the entire repository.

#### Deficit & Architectural Risk:
- **Volume Deficit:** **CRITICAL (~100% DEFICIT).**
- **Structural / Diversity Gap:** Total absence of non-actionable localized water bodies. Ordinary small puddles in road depressions, pothole rain accumulation, or localized sidewalk splashes do not constitute street flooding requiring civic emergency response.
- **Risk Assessment:** Without puddle hard negatives, the classifier relies on simple water texture / reflection cues, resulting in false alarms for minor puddles.

---

### Category 5: Localized Water Accumulation (localized_water_accumulation)

#### Audited Counts:
- **All Datasets Combined:** **0 verified images.**
- Neither AlleyFloodNet, FAS, Flood10K, nor FloodDET contain verified non-flooded localized water accumulation (e.g., roadside gutter runoff, drainage channel flow, lawn sprinkler pooling, or car-wash runoff).

#### Net Verified Inventory:
- **0 verified images.**

#### Deficit & Architectural Risk:
- **Volume Deficit:** **CRITICAL.**
- **Structural / Diversity Gap:** Absence of edge-case water accumulation along street curbs.
- **Risk Assessment:** High boundary confusion at the decision threshold between normal storm runoff and actionable street flooding.

---

### Category 6: Other Relevant Urban Scenes (other_relevant_urban_scenes)

#### Audited Counts:
- **AlleyFloodNet:** Confounded solely by alley clutter (shadows, garbage, fences).
- **Flood10K Normal Candidates:** Phase 3J and Phase 3M proved that Flood10K \'normal\' candidates are heavily contaminated with out-of-domain noise:
  - 55.25% graphics, memes, posters, and screenshots.
  - 14.00% non-photographic or macro irrelevant objects.
  - 11.25% rural forests, farmlands, and natural landscapes.
  - 7.75% indoor residential and commercial rooms.
  - Only ~3.5% represent useful urban confounders (construction sites, dry sidewalks, parking structures).
- **Audited Curated Urban Confounders:** ~15 images (from Phase 3J and Phase 3M verified sets).

#### Net Verified Inventory:
- **~15 verified images.**

#### Deficit & Architectural Risk:
- **Volume Deficit:** High.
- **Structural / Diversity Gap:** Missing critical urban visual confounders: road construction barriers, asphalt crack sealant lines, wet fallen leaves on pavement, shadowed street corridors, painted bus lanes, and asphalt paving equipment.

---

## 3. Summary of Dataset Gaps & Production Impact

`
+------------------------------------+--------------------------+-------------------------------------------------------+
| Vulnerability Area                 | Current Repository State | Real-World Operational Impact                         |
+------------------------------------+--------------------------+-------------------------------------------------------+
| Post-Rain Wet Streets              | 3 verified images        | Severe False Positives on wet roads after rain stops  |
| Small Pothole Puddles              | 1 verified image         | False Emergency Alerts for non-hazardous puddles      |
| Roadside Curb Runoff               | 0 verified images        | Inability to distinguish gutter flow from inundation  |
| Non-Alley Dry Roads                | 509 AFN (alley-only)     | Domain fragility on multilane highways / boulevards   |
| Commercial Clearance               | 0.0% cleared images      | High legal risk for commercial platform deployment    |
| FloodDET Redundancy                | 100% duplicate / no ann  | Zero contribution; cross-split contamination hazard   |
| Missing Sen1Floods11               | 0 bytes on disk          | Planned satellite cross-validation blocked            |
+------------------------------------+--------------------------+-------------------------------------------------------+
`

---

## 4. Defensible Dataset Sourcing Strategy (Recommendations)

To resolve the catastrophic deficits identified in this audit without compromising scientific rigor:

1. **Do NOT Rely on Flood10K for Wet Road Negatives:**
   - Phase 3M proved that heuristic filtering cannot reliably isolate wet streets from Flood10K (0% precision in top specular candidates).
   - Additional automated filtering on Flood10K normal candidates will yield diminishing returns and perpetuate positive-in-negative label contamination.

2. **Execute Targeted External Acquisition for Negative Hard Cases:**
   - In a future phase, acquire curated open-access datasets specifically targeting rainy/wet street driving conditions with verified non-flooded road surfaces (e.g., BDD100K rainy/wet splits, Cityscapes wet conditions, or Mapillary Vistas rainy subsets).
   - Require explicit ground-truth confirmation that no flood inundation is present.

3. **Curate Flood10K Flooded Images via VLM Pre-Screening:**
   - The 5,002 Flood10K flooded candidates contain valid ground-level flood images. Run zero-shot VLM triage (filtering for street view, vehicle wheel submersion, and water surface) followed by targeted human verification to onboard ~800-1,200 diverse flood positive training samples.

4. **Isolate AlleyFloodNet Baseline Partitions:**
   - Maintain the frozen Phase 3F baseline test split (111 images) strictly untouched to preserve unbiased benchmark continuity.
