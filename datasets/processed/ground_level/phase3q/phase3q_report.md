# CLIMORA Phase 3Q — Flood10K Positive Candidate Human Verification Report

**Audit Execution Date:** 2026-11-04  
**Audit Scope:** Human Visual Verification of Flood10K Stratified Positive Review Queue (83 images)  
**Auditor / Reviewer ID:** `human_auditor_primary`  
**Repository State:** Frozen Baseline (Phase 3F), Protected Partitions Intact, Read-Only Mode  
**Deliverables Root:** `datasets/processed/ground_level/phase3q/`  

---

## 1. Executive Summary & Objective

Phase 3Q establishes an empirically validated, human-verified ground-truth reference subset from the 5,002 Flood10K flood-labelled candidates audited in Phase 3P. 

While Phase 3P automated vision pre-screening isolated 2,520 potentially relevant ground-level images (1,260 urban street flood and 1,260 localized inundation candidates), those classifications were strictly provisional machine hypotheses. In this phase, an independent human visual audit was executed across the **83-image stratified review queue** using a dedicated, standalone review interface to provide human ground-truth supervision, evaluate heuristic precision, and isolate unresolved edge cases.

### Key Audit Metrics:
- **Initial Review Queue Size:** 83 images
- **Actual Reviewed Count:** 83 images (100.0% completion)
- **Pending Count:** 0 images
- **Final Human-Verified Label Distribution:**
  - `not_applicable`: **46 images (55.42%)** — Confirmed out-of-domain noise (rivers, lakes, dams, graphics, aerial, indoor).
  - `flood`: **20 images (24.10%)** — Confirmed visible street inundation submerging roadways, sidewalks, or vehicles.
  - `water_accumulation`: **12 images (14.46%)** — Confirmed localized curb/gutter flow or shallow puddle accumulation without hazardous street inundation.
  - `uncertain`: **3 images (3.61%)** — Unresolved ambiguous scenes (thumbnail resolution, severe blur, low-light reflection).
  - `no_flood`: **2 images (2.41%)** — Rain/wet pavement sheen or traffic signal without any standing water.

---

## 2. Infrastructure Inspection & Architecture Reuse

In accordance with Phase 3Q guidelines, existing tool architecture from Phase 3M was adapted and reused rather than creating redundant systems:

1. **Review Manager (`Phase3QReviewManager`):**
   - Implemented in `phase3q_review_interface/review_manager.py`.
   - Directly streams full-resolution image bytes from the primary archive `dataset/raw/ground_level/Flood10k/Flood10k.zip` without disk decompression.
   - Enforces strict validation: mandatory `reviewer_id`, restricted label set (`flood`, `water_accumulation`, `no_flood`, `uncertain`, `not_applicable`), and confidence ratings (`high`, `medium`, `low`).
   - Incremental persistence to `phase3q_positive_annotations.json` and `phase3q_positive_annotations.csv`.
   - Real-time progress tracking to `phase3q_review_progress.json`.
2. **Web Review Server (`server.py`):**
   - Threaded HTTP server on port 8085 serving static assets and REST API endpoints (`/api/records`, `/api/record/<id>`, `/api/image/<id>`, `/api/review`, `/api/reset`, `/api/progress`).
3. **Web Interface (`web/index.html`, `style.css`, `app.js`):**
   - Single-page application featuring full-resolution image inspection, metadata cards (Queue ID, Sample ID, original label, Phase 3P category, source path, cross-dataset duplicate risk indicator), target verification criterion, radio buttons for the 5 labels with hotkey support (1–5), confidence selector, reviewer ID, notes field, and navigation buttons.
4. **Command-Line Interface (`cli.py`):**
   - CLI tool for querying review progress, inspecting stratum breakdowns, or launching the review server.

---

## 3. Human Review Rules & Operational Definitions

Human decisions strictly followed the operational rules defined in Phase 3Q:

1. **`flood` (Visible Street Inundation):**
   - Requires unequivocal photographic evidence of actual street, roadway, sidewalk, or urban corridor inundation.
   - Water must visibly submerge pavement surfaces, curb lines, crosswalks, or vehicle tires.
   - Examples: traffic intersections submerged under water, residential roadways turned into waterways, vehicles stalled in standing water.
2. **`water_accumulation` (Localized Roadway Water):**
   - Localized water accumulation on or adjacent to paved surfaces without clear street-wide inundation.
   - Encompasses curb-edge runoff, storm drain pooling, roadside gutter flow, and isolated road puddles.
   - Distinct from active street flooding requiring civic emergency response.
3. **`no_flood` (Dry or Non-Flooded Pavement):**
   - Paved roadway or urban scene with zero standing water (e.g. wet asphalt sheen from rain, traffic lights in rainfall without ponding).
4. **`not_applicable` (Mandatory Exclusions):**
   - Natural open water bodies (rivers, lakes, mountain streams, oceans, coastal surges).
   - Hydraulic civil infrastructure (concrete reservoir dams, spillways, harbor piers, marina docks).
   - Television news broadcast graphics, split-screen collages, weather maps, text banners, infographics.
   - Interior building flooding (offices, living rooms, basements).
   - Overhead aerial or satellite perspectives lacking eye-level pedestrian horizon.
   - Irrelevant objects (water sports equipment, geysers, animal close-ups).
5. **`uncertain` (Ambiguous / Unresolved):**
   - Retained unresolved under review rules when image resolution is too low (<150px), blur prevents boundary identification, or extreme low light obscures water vs asphalt.

---

## 4. Stratum-by-Stratum Audit Results & Heuristic Alignment

```
+------------------------------------------+--------+-------+--------------------+----------+-----------+----------------+---------------------+
| Stratum Name                             | Sample | Flood | Water Accumulation | No Flood | Uncertain | Not Applicable | Target Precision    |
+------------------------------------------+--------+-------+--------------------+----------+-----------+----------------+---------------------+
| ground_level_urban_street_flooding       | 20     | 19    | 1                  | 0        | 0         | 0              | 95.0% (Flood)       |
| ground_level_localized_street_inundation | 15     | 1     | 10                 | 1        | 1         | 2              | 73.3% (Water Pres.) |
| natural_rivers_and_lakes                 | 15     | 0     | 0                  | 0        | 0         | 15             | 100.0% (Exclusion)  |
| dams_reservoirs_and_water_bodies         | 10     | 0     | 0                  | 0        | 0         | 10             | 100.0% (Exclusion)  |
| aerial_or_satellite_imagery              | 2      | 0     | 0                  | 0        | 0         | 2              | 100.0% (Exclusion)  |
| indoor_scenes                            | 1      | 0     | 0                  | 0        | 0         | 1              | 100.0% (Exclusion)  |
| graphics_screenshots_news_collages       | 10     | 0     | 0                  | 0        | 0         | 10             | 100.0% (Exclusion)  |
| irrelevant_or_uncertain_images           | 10     | 0     | 1                  | 1        | 2         | 6              | 60.0% (Exclusion)   |
| TOTAL                                    | 83     | 20    | 12                 | 2        | 3         | 46             |                     |
+------------------------------------------+--------+-------+--------------------+----------+-----------+----------------+---------------------+
```

### Detailed Analysis of Strata:

1. **`ground_level_urban_street_flooding` (20 samples audited):**
   - 19 of 20 images (95.0%) were confirmed as true `flood` scenes showing severe street inundation (submerged traffic intersections, rescue boats navigating city streets, cars stalled in standing water).
   - 1 sample (`P3P_QUEUE_0010` / `images561.jpg`) was classified as `water_accumulation` due to shallow curb-edge pooling rather than deep inundation.
   - 0 out-of-domain samples were present.
   - **Conclusion:** Phase 3P's automated pre-screening achieved an exceptional **95.0% precision** for identifying genuine ground-level street flooding.

2. **`ground_level_localized_street_inundation` (15 samples audited):**
   - 10 samples (66.7%) were confirmed as `water_accumulation` (shallow curb puddles, drainage pooling around parked vehicle tires).
   - 1 sample (`P3P_QUEUE_0026` / `images439.jpg`) was escalated to `flood` due to standing water covering the entire roadway width.
   - 1 sample (`P3P_QUEUE_0030` / `Flooding626.jpg`) was classified as `no_flood` (rainy street with wet asphalt reflection, pedestrians with umbrellas, but zero standing water accumulation).
   - 1 sample (`P3P_QUEUE_0022` / `images116.jpg`) was marked `uncertain` due to extreme 100x100 thumbnail resolution.
   - 2 samples were marked `not_applicable` (1 indoor plumbing fixture `DEJxGGNUAAEq3T3.jpg`, 1 natural rural pond `Flooding1758.jpg`).
   - **Conclusion:** Street water presence precision was **73.3% (11/15)**, successfully isolating valuable localized drainage boundary cases.

3. **`natural_rivers_and_lakes` (15 samples audited):**
   - 15 of 15 images (100.0%) were confirmed as out-of-domain natural water bodies (open lakes, mountain valley streams, riverbank surges in forests, coastal beaches).
   - **Conclusion:** 100% filter specificity; successfully prevented non-urban aquatic contamination from entering the street flood corpus.

4. **`dams_reservoirs_and_water_bodies` (10 samples audited):**
   - 10 of 10 images (100.0%) were confirmed as civil hydraulic infrastructure (spillways, concrete reservoir walls, shipping piers, harbor breakwaters).
   - **Conclusion:** 100% exclusion precision.

5. **`aerial_or_satellite_imagery` (2 samples audited):**
   - 2 of 2 images (100.0%) were confirmed as overhead aerial flight views lacking pedestrian eye-level perspective.
   - **Conclusion:** 100% exclusion precision.

6. **`indoor_scenes` (1 sample audited):**
   - 1 of 1 image (100.0%) was confirmed as an interior office building flood.
   - **Conclusion:** 100% exclusion precision.

7. **`graphics_screenshots_news_collages` (10 samples audited):**
   - 10 of 10 images (100.0%) were confirmed as television news chyrons, weather maps, split-screen collages, or social media screenshots.
   - **Conclusion:** 100% exclusion precision.

8. **`irrelevant_or_uncertain_images` (10 samples audited):**
   - 6 samples confirmed as `not_applicable` (macro water drops, fountain spray, monument in ornamental pond, animal in water).
   - 2 samples marked `uncertain` (blurry fence `P3P_QUEUE_0077`, low-light ambiguous reflection `P3P_QUEUE_0079`).
   - 1 sample (`P3P_QUEUE_0076`) verified as `no_flood` (traffic light in rain with dry pavement).
   - 1 sample (`P3P_QUEUE_0081`) verified as `water_accumulation` (park bench puddle).

---

## 5. Scientific Bound & Non-Extrapolation Mandate

> [!IMPORTANT]
> **Strict Non-Extrapolation Mandate:**  
> The 83 reviewed images represent a deterministic, stratified diagnostic sample designed to evaluate heuristic alignment and calibrate review criteria.  
> **Under no circumstances should the remaining 2,437 unreviewed candidates in the Phase 3P candidate pool be treated as human-verified.**  
> They remain strictly *provisional machine candidates* until individually audited through the review interface.

---

## 6. Unresolved Cases & Contact Sheet

Three images could not be conclusively classified due to inherent image capture limitations and remain formally unresolved as `uncertain`:

1. **`P3P_QUEUE_0022` (`images116.jpg`):**
   - *Dimensions:* 100 x 100 pixels.
   - *Issue:* Severe downsampling and compression artifacts render pavement markings and water boundaries unidentifiable.
2. **`P3P_QUEUE_0077` (`images457.jpg`):**
   - *Dimensions:* 275 x 183 pixels.
   - *Issue:* Motion blur and lens distortion prevent distinguishing standing water from optical distortion.
3. **`P3P_QUEUE_0079` (`DUoAXJFX4AA-n2D.jpg`):**
   - *Dimensions:* 1200 x 675 pixels.
   - *Issue:* Extreme low-light / night conditions obscure whether reflection originates from wet asphalt sheen, a shallow puddle, or an open canal.

These three unresolved cases have been rendered and preserved in a dedicated contact sheet:  
[`datasets/processed/ground_level/phase3q/unresolved_contact_sheets/unresolved_audit_sheet.jpg`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3q/unresolved_contact_sheets/unresolved_audit_sheet.jpg).

---

## 7. Deliverables Verification Table

```
+-----------------------------------+----------------+-------------------------------------------------------+
| Deliverable Artifact              | Physical Size  | Verification Status & Purpose                         |
+-----------------------------------+----------------+-------------------------------------------------------+
| phase3q_review_interface/         | Directory      | Reusable review manager, web server, and responsive UI|
| phase3q_positive_annotations.csv  | 35,207 bytes   | Incremental CSV of all 83 completed annotations       |
| phase3q_positive_annotations.json | 68,006 bytes   | Authoritative JSON master with full provenance data   |
| phase3q_review_progress.json      | 1,327 bytes    | Real-time progress ledger (83 reviewed, 0 pending)    |
| phase3q_category_summary.csv      | 571 bytes      | Precision metrics across all 8 review strata          |
| unresolved_contact_sheets/        | 1 image file   | High-resolution visual sheet of 3 unresolved cases    |
| phase3q_validation_report.json    | ~6,800 bytes   | SHA-256 integrity and schema consistency validation   |
| phase3q_report.md                 | Master Report  | Comprehensive Phase 3Q audit documentation            |
+-----------------------------------+----------------+-------------------------------------------------------+
```

---

## 8. Final Audit Verdict & Documented Discrepancies

### Final Verdict:
# **PASS WITH WARNINGS**

The human verification audit was executed successfully across all 83 queue images without modifying protected baseline assets or violating read-only constraints. All 14 protected assets were verified bit-for-bit via SHA-256 hashes before and after the audit.

---

### Documented Warnings & Limitations:
1. **Sample Scope Limitation:** Only 83 of the 5,002 Flood10K flooded images were human-verified. The remaining 2,437 potentially relevant candidates cannot be promoted to training without individual review.
2. **High Elimination Rate in Flood10K Flooded Class:** 55.42% (46/83) of images in the stratified sample were confirmed as `not_applicable` out-of-domain noise (rivers, lakes, dams, television graphics). Automated ingestion of Flood10K flooded candidates would severely corrupt the street flood classifier with non-urban features.
3. **Severe Deficit of Negative Counterparts:** While 20 true `flood` and 12 `water_accumulation` samples were confirmed, the overall repository still possesses only 3 verified wet-asphalt non-flooded images. Model training on newly curated positives without acquiring wet-road negatives will exacerbate false-positive flood classifications during rainfall.
4. **Permanent Unresolved Cases:** 3.61% (3/83) of audited candidates are permanently unclassifiable due to low resolution or optical blur.
5. **Zero Commercial Clearance:** All 83 audited images carry unresolved third-party web copyrights (0.0% commercial clearance).
