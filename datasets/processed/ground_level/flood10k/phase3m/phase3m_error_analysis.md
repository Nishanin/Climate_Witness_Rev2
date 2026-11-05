# CLIMORA Phase 3M — Post-Annotation Error Analysis Report

## 1. Executive Summary

This report documents the rigorous read-only error analysis of the completed human visual annotations for the 50-image Phase 3M manual audit queue. The queue was evaluated by human reviewer `human_01` with $100\%$ completion ($50/50$ records) and high confidence across all samples.

### Key Audit Findings
1. **Pervasive Semantic Noise in Candidate Pool:** Across the 45 audited images from Phase 3K's proposed candidate pool, only **7 of 45 ($15.56\%$)** were verified as actual street or sidewalk environments. Fully **38 of 45 ($84.44\%$)** represent non-street scenes (macro close-ups, indoor rooms, rural fields, graphics, or commercial parking areas).
2. **Complete Failure of Specular Heuristic on Street Images:** Among the 20 images flagged by Phase 3K as `likely_wet_street`, **zero ($0.00\%$)** represent clean wet roadway asphalt without flooding. 18 of 20 ($90.0\%$) are non-street images, and the 2 actual street images (`AUDIT_50_08`, `AUDIT_50_12`) are bone-dry roadways where white lane striping falsely triggered the specular contrast metric.
3. **Machine Uncertain Category is 100% Noise:** All 10 audited images ($100.0\%$) from Phase 3K's `uncertain` group were classified by human review as `not_applicable` (6 irrelevant macros, 2 graphics, 2 indoor rooms). None contain street infrastructure.
4. **Moderate Dry Road Retention with Semantic Bleed:** In `likely_dry_street`, 9 of 15 images ($60.0\%$) were verified as `no_flood`, but only 5 of 15 ($33.33\%$) are actual street/sidewalk corridors; the remaining 4 are non-street outdoor scenes (residential lawns, patios, or parking lots).
5. **Minimal Filtered Roadway Loss:** Among the 5 potential false negative probes (rejected by Stage C despite road grayness $\ge 0.94$), 4 of 5 ($80.0\%$) were correctly rejected graphics or non-photographic images. Only 1 sample (`AUDIT_50_50`, an asphalt parking area) was prematurely filtered.

---

## 2. Quantitative Error Analysis by Category

### Category A: Wet Roads Incorrectly Flagged as Flooding
- **Observation:** Zero images ($0 / 50$) in the audit queue were classified by the human reviewer as `flood`.
- **Water Accumulation vs. Street Flooding:** Three images were annotated with `human_verified_label = water_accumulation` and `flood_evidence = present`:
  - `AUDIT_50_02` (`F10K_NEG_0185`): Outdoor non-street landscape with localized standing water.
  - `AUDIT_50_10` (`F10K_NEG_0243`): Commercial paved parking area with surface water film and localized pooling.
  - `AUDIT_50_32` (`F10K_NEG_0417`): Urban sidewalk containing an ordinary rainwater puddle.
- **Root Cause Analysis:** The human reviewer strictly distinguished between navigable surface water (`water_accumulation`) and true street flooding (`flood`). None of the wet surfaces exhibited substantial street inundation. However, in automated heuristic scoring, high specular reflections on wet surfaces risk activating downstream flood detectors unless accompanied by hard-negative training.

---

### Category B: Ordinary Puddles Incorrectly Treated as Flooding
- **Audited Instance:** `AUDIT_50_32` (`F10K_NEG_0417`, `DFvhr3TUwAA0wJd.jpg`, stream: `other_normal`):
  - **Heuristic Assignment:** `likely_dry_street` (Reason: `ROADWAY_ASPHALT_SIGNATURE`).
  - **Human Annotation:** `scene_type = sidewalk`, `water_presence = ordinary_puddle`, `flood_evidence = present`, `human_verified_label = water_accumulation`, `confidence = high`.
- **Root Cause Analysis:**
  - The heuristic evaluated average road grayness across the lower $40\%$ of the image, which matched typical concrete/asphalt color properties ($a^*, b^* \in [-6, 6]$).
  - Because the localized puddle occupied only a small fraction of the lower frame, global and regional specular metrics did not trigger `SPECULAR_WET_ROADWAY_INDICATOR`.
  - Conversely, a human reviewer immediately recognized localized rainwater accumulation in a curb depression. This case illustrates the danger of treating candidate normal images as uniform dry negatives: without fine-grained puddle annotations, minor puddle accumulation is absorbed into `likely_dry_street`.

---

### Category C: Actual Flood/Water Evidence Missed by Heuristics in Negative Pool
- **Audited Instances:**
  - `AUDIT_50_02` (`F10K_NEG_0185`, `DF1khNwXkAAn3SX.jpg`, stream: `other_normal`):
    - Ground truth in Flood10K: `normal`.
    - Human audit: `scene_type = outdoor_other`, `water_presence = standing_water`, `flood_evidence = present`, `human_verified_label = water_accumulation`.
  - `AUDIT_50_10` (`F10K_NEG_0243`, `DF_VOjxW0AE6AN2.jpg`, stream: `twitter_hash_id`):
    - Ground truth in Flood10K: `normal`.
    - Human audit: `scene_type = parking_area`, `water_presence = wet_surface`, `flood_evidence = present`, `human_verified_label = water_accumulation`.
  - `AUDIT_50_11` (`F10K_NEG_0232`, `DFRtFzJXoAAT0xM.jpg`, stream: `other_normal`):
    - Ground truth in Flood10K: `normal`.
    - Human audit: `scene_type = outdoor_other`, `water_presence = wet_surface`, `flood_evidence = present`, `human_verified_label = not_applicable`.
- **Root Cause Analysis:**
  - Flood10K web scrapings contain severe label noise: social media images scraped during storm events were tagged as `normal` simply because they did not depict catastrophic vehicle submersion.
  - The Phase 3K heuristics flagged these images as `likely_wet_street` purely on specular intensity, without semantic awareness of standing water.
  - If promoted to Class 0 training data, these samples would introduce **positive-in-negative label contamination**, degrading the classifier's decision boundary.

---

### Category D: Non-Street Images Incorrectly Retained in Candidate Pool
This constitutes the primary systemic failure of the automated Phase 3K pipeline:
- **Rate of Non-Street Retention:** 38 of 45 candidate-pool images ($84.44\%$) are non-street scenes!
  - `irrelevant`: 20 images (macro close-ups, household items, animal photos, product packaging).
  - `outdoor_other`: 8 images (parks, grass fields, mountain landscapes, backyards).
  - `graphic`: 4 images (advertisement banners, web flyers that evaded Stage C).
  - `parking_area`: 3 images (commercial parking facilities).
  - `indoor`: 3 images (carpeted living rooms, retail stores, interior tiled hallways).
- **Stratum-by-Stratum Breakdown:**
  - In `likely_wet_street_stratum` ($N = 20$): 18 non-street ($90.0\%$).
  - In `likely_dry_street_stratum` ($N = 15$): 10 non-street ($66.67\%$).
  - In `uncertain_stratum` ($N = 10$): 10 non-street ($100.0\%$).
- **Root Cause Analysis:**
  1. **Achromatic Neutrality Confound:** Road grayness relies on low chrominance in CIELAB ($|a^*| < 6, |b^*| < 6$). Neutral gray tones are ubiquitous in non-street imagery: indoor gray carpets, office cubicle partitions, stainless steel appliances, neutral animal fur, and gray concrete patios all produce road grayness values $> 0.85$.
  2. **Specular Glare Confound:** The `lower_specular_ratio` heuristic ($L^* > 90$ with high contrast) cannot distinguish between light reflecting off wet asphalt and light reflecting off shiny tiled floors, chrome furniture, white text overlays, or white painted car hoods.
  3. **Lack of Semantic Geometry:** Low-level color histograms and Laplacian edge variance lack spatial and semantic understanding of vanishing points, curblines, sidewalks, lane dividers, and vehicular traffic.

---

### Category E: Relevant Street Images Incorrectly Filtered (False Negatives)
- **Audited Sample:** `AUDIT_50_50` (`F10K_NEG_1691`, `lmag115.jpg`, stream: `google_scrape_lma`):
  - **Machine Filtering:** Filtered out in Stage C as `likely_graphic` with reason `FLAT_COLOR_OR_CHART_SIGNATURE`.
  - **Human Annotation:** `scene_type = parking_area`, `water_presence = none`, `flood_evidence = absent`, `human_verified_label = no_flood`, `confidence = high`.
- **Root Cause Analysis:**
  - The image featured an expanse of uniform gray asphalt parking surface beneath an overcast, featureless sky.
  - Because over $30\%$ of the 64-bin color histogram fell into two dominant gray bins, the heuristic flagged the image as a digital vector graphic or chart.
  - The remaining 4 audited potential false negatives (`AUDIT_50_46` through `AUDIT_50_49`) were verified as genuine graphics or irrelevant digital collages, indicating that the flat-color filter has an acceptable $80\%$ specificity, but suffers an estimated $20\%$ false-negative rate on featureless overcast paved scenes.

---

## 3. Detailed Case Studies

```
Case Study 1: The False-Positive Specular Glare Confound
--------------------------------------------------------------------------------
Sample ID:            F10K_NEG_0591 (AUDIT_50_08)
Original File:        ia_100000000369.jpg (twitter_hash_id)
Phase 3K Group:       likely_wet_street (SPECULAR_WET_ROADWAY_INDICATOR)
Human Verified:       no_flood | scene_type: street | water_presence: none | flood_evidence: absent
Metrics:              lower_specular_ratio = 0.142, road_grayness = 0.884, white_prop = 0.118
Failure Mode:         Dry asphalt roadway under bright sunlight. Broad painted white zebra
                      crosswalk stripes in the lower third caused specular ratio to exceed
                      the 0.08 threshold, producing a false "wet road" prediction.
```

```
Case Study 2: The Non-Street Carpet Confound
--------------------------------------------------------------------------------
Sample ID:            F10K_NEG_1851 (AUDIT_50_17)
Original File:        lmag260.jpg (google_scrape_lma)
Phase 3K Group:       likely_wet_street (SPECULAR_WET_ROADWAY_INDICATOR)
Human Verified:       not_applicable | scene_type: indoor | water_presence: uncertain | flood_ev: absent
Metrics:              road_grayness = 0.912, lower_specular_ratio = 0.095
Failure Mode:         Photograph of a hotel corridor. Gray carpeting matched road grayness,
                      and reflection from overhead fluorescent lighting on the baseboard
                      triggered specular wet indicators.
```

```
Case Study 3: The True Negative Stage C Chart Rejection
--------------------------------------------------------------------------------
Sample ID:            F10K_NEG_2066 (AUDIT_50_46)
Original File:        lmag455.jpg (google_scrape_lma)
Phase 3K Group:       likely_graphic (FLAT_COLOR_OR_CHART_SIGNATURE)
Human Verified:       not_applicable | scene_type: graphic | water_presence: uncertain | flood_ev: absent
Metrics:              road_grayness = 0.9912, flat_color_fraction = 0.442
Finding:              Despite near-perfect grayness, the image was an infographic with a gray
                      background banner. Stage C correctly rejected it as non-photographic.
```

---

## 4. Error Analysis Summary Matrix

| Failure Mode | Prevalence in Audit Sample | Primary Heuristic Cause | Impact on CLIMORA Pipeline | Severity |
| :--- | :---: | :--- | :--- | :---: |
| **Specular Glare on Dry Stripes** | $100\%$ of wet street candidates ($2/2$) | `lower_specular_ratio > 0.08` triggered by white paint / car chrome | Erroneously classifies dry roads as wet asphalt candidates | **CRITICAL** |
| **Indoor / Macro Scene Retention** | $44.4\%$ of candidate pool ($20/45$) | Low chroma ($a^*, b^* \approx 0$) in carpets, furniture, and macro objects | Pollutes candidate pool with irrelevant non-street negative noise | **CRITICAL** |
| **Machine Uncertain as Pure Noise** | $100\%$ of uncertain group ($10/10$) | Borderline entropy/contrast in scrapings | Wastes reviewer bandwidth on non-photographic junk | **HIGH** |
| **Positive-in-Negative Label Noise** | $6.7\%$ of candidate pool ($3/45$) | Scraped images tagged `normal` containing standing water pools | Introduces conflicting positive signal into negative training set | **CRITICAL** |
| **Stage C Featureless Overcast Rejection** | $20\%$ of high-grayness rejections ($1/5$) | `flat_color_fraction > 0.30` triggered by uniform gray sky + road | Drops valid overcast roadway scenes | **LOW** |

