# CLIMORA Phase 3R.1A — Annotation Correction, Disagreement Verification & Report Amendment

**Date:** 2026-11-04  
**Workspace:** `D:\Climate_Witness_Rev2`  
**Execution Phase:** Phase 3R.1A (Targeted Disagreement Verification & Report Amendment)  
**Primary Target Path:** `datasets/processed/ground_level/phase3r/reconciliation_correction/`  
**Overall Verdict:** **`PASS WITH WARNINGS`**  

---

## Executive Summary

Phase 3R.1A conducts an authoritative, image-by-image visual verification and provenance audit of the **33 disputed candidate records** from Phase 3R.1 where Phase 3Q AI-assisted provisional annotations classified an image as `not_applicable`, but human reviewer `human_01` classified it as either `flood` ($N = 21$) or `water_accumulation` ($N = 12$).

This targeted audit fulfills three vital governance functions:
1. **Critical Pipeline Decoupling:** Corrects misleading terminology in the previous report by strictly separating **Phase 3Q AI-assisted provisional annotations** (applied to positive candidate images) from **Phase 3K automated filtering** (applied exclusively to negative normal-labelled candidates).
2. **Exhaustive Visual Inspection:** Every one of the 33 disputed images was extracted from `Flood10k.zip` and inspected at full native resolution across scene applicability, water evidence, and flood evidence criteria.
3. **Rigorous Label Support Classification:** Out of 33 disputed decisions:
   - **`human_label_supported`:** **23 images (69.70%)** depict authentic street inundation or public water accumulation.
   - **`human_label_questionable`:** **9 images (27.27%)** represent real floods or water, but present domain ambiguities (aerial perspectives, indoor residential interiors, airport runway tarmac, commercial shipping docks, or damp sidewalk rain sheen).
   - **`human_label_not_supported`:** **1 image (3.03%)** (`P3P_QUEUE_0038`) depicts an open natural river channel lacking street infrastructure, where Phase 3Q's `not_applicable` label was visually correct.
   - **`insufficient_visual_evidence`:** **0 images (0.00%)**.

---

## 1. Mandatory Terminology and Conceptual Corrections

The previous Phase 3R.1 report contained imprecise terminology regarding "automated over-filtering" that conflated separate pipeline stages. Phase 3R.1A establishes the following binding corrections:

### 1.1 Decoupling Phase 3Q Provisional Annotations from Phase 3K Filtering
> [!IMPORTANT]
> **Mandatory Provenance Correction:**  
> **Thirty-three images originally labelled `not_applicable` in the Phase 3Q AI-assisted annotation were assigned `flood` or `water_accumulation` by the Phase 3R human reviewer. This establishes disagreement between the two annotation sources. It does not independently establish that Phase 3K's automated filtering rejected those images.**
>
> - **Phase 3K:** Executed automated negative candidate filtering exclusively on the **4,394 normal-labelled Flood10K candidates** using heuristic, duplicate, and quality thresholds.
> - **Phase 3Q:** Executed provisional visual feature screening on **83 positive candidate images** sampled from Flood10K's **5,002 flooded candidates**.
> - **Audit Finding:** An exhaustive cross-manifest query against [filtering_manifest.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3k/filtering_manifest.csv) confirms that **0 of the 33 disputed images** were ever processed by Phase 3K. Their Phase 3K linkage status is definitively **`not_established`**.

### 1.2 Terminology Standardization Table

| Ambiguous / Deprecated Phrase | Authoritative Corrected Terminology | Justification |
| :--- | :--- | :--- |
| "AI predictions" / "Model predictions" | **Phase 3Q AI-assisted provisional annotations** | The annotations were produced by automated visual feature screening during dataset curation, not by a deployed production classifier. |
| "Model accuracy" / "Classifier precision" | **Annotation agreement / comparison metrics** | Evaluates alignment between provisional annotations and a human reviewer, not generalization error of a machine learning model. |
| Implication of baseline model inference | **Curated candidate pre-screening** | The frozen baseline model (`best_model.pth`, SHA-256 `bb5c65dd...`) was never invoked; weights remain completely untouched. |
| "Independent multi-reviewer validation" | **Single-reviewer exploratory audit** | All 83 decisions were produced by a single annotator (`human_01`). Inter-rater consensus has not been established. |
| "Representative Flood10K error rate" | **Diagnostic stratified sample bounds** | The 83 images were sampled across 8 specific visual strata and cannot be extrapolated to the broader Flood10K dataset. |

---

## 2. Exhaustive Visual Inspection of All 33 Disputed Images

All 33 images were inspected at full resolution. Individual findings are preserved in [datasets/processed/ground_level/phase3r/reconciliation_correction/phase3r1_disputed_33_audit.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation_correction/phase3r1_disputed_33_audit.csv).

### 2.1 Complete Visual Inspection Ledger

| # | Queue ID | Sample ID | Filename | Dim (W×H) | Phase 3P Stratum | Phase 3Q AI Note | Human Label | Visual Verification Outcome | Audit Observations & Scene Evidence |
| :-: | :--- | :--- | :--- | :-: | :--- | :--- | :--- | :---: | :--- |
| **1** | `P3P_QUEUE_0028` | `F10K_POS_00052` | `DEJxGGNUAAEq3T3.jpg` | 400×295 | `ground_level_localized_street_inundation` | Interior plumbing / tub structure | `flood` | **`human_label_questionable`** | Highway concrete median barrier and storm drain inlet with whirlpool vortex. Localized drainage rather than widespread road inundation. |
| **2** | `P3P_QUEUE_0033` | `F10K_POS_01742` | `Flooding1758.jpg` | 274×184 | `ground_level_localized_street_inundation` | Natural rural pond / water body | `flood` | **`human_label_supported`** | Suburban public park and playground inundated waist-deep; slide structure in water, two people wading. |
| **3** | `P3P_QUEUE_0036` | `F10K_POS_00558` | `DSwmAe7XUAAQPB2.jpg` | 1200×900 | `natural_rivers_and_lakes` | Natural open water body | `water_accumulation` | **`human_label_supported`** | Paved public road with curb and "P" parking sign; orange maintenance utility truck driving through water overtopping from river. |
| **4** | `P3P_QUEUE_0037` | `F10K_POS_02416` | `Flooding2365.jpg` | 246×160 | `natural_rivers_and_lakes` | Natural riverbank overflow in rural setting | `flood` | **`human_label_questionable`** | Aerial oblique perspective of river overflow around cluster of residential houses and trees. Lacks ground-level street perspective. |
| **5** | `P3P_QUEUE_0038` | `F10K_POS_00578` | `DSxXF82WsAAVh4P.jpg` | 960×720 | `natural_rivers_and_lakes` | Natural river overflow; no urban street | `water_accumulation` | **`human_label_not_supported`** | Wide flowing natural river channel across entire foreground; distant grass bank. Zero visible street or roadway infrastructure. AI label was correct. |
| **6** | `P3P_QUEUE_0039` | `F10K_POS_02276` | `Flooding2238.jpg` | 259×172 | `natural_rivers_and_lakes` | Coastal marine environment | `flood` | **`human_label_questionable`** | High-altitude aerial drone panorama of an entire flooded metropolitan city. Out-of-domain for ground-level camera classifier. |
| **7** | `P3P_QUEUE_0042` | `F10K_POS_01656` | `Flooding1680.jpg` | 275×183 | `natural_rivers_and_lakes` | Natural wetland / river water body | `flood` | **`human_label_supported`** | Ground-level view outside flooded Western Digital factory; utility poles and street submerged, motorboat transporting passengers. |
| **8** | `P3P_QUEUE_0045` | `F10K_POS_02867` | `Flooding2770.jpg` | 222×166 | `natural_rivers_and_lakes` | Natural lake water body | `flood` | **`human_label_questionable`** | Nadir aerial flight view looking straight down at flooded suburban neighborhood with submerged streets and oil sheen. |
| **9** | `P3P_QUEUE_0046` | `F10K_POS_03313` | `Flooding524.jpg` | 640×640 | `natural_rivers_and_lakes` | Natural river course | `flood` | **`human_label_supported`** | Major urban commercial thoroughfare completely inundated; traffic lights submerged halfway up pole; two people riding jet skis down the street. |
| **10** | `P3P_QUEUE_0050` | `F10K_POS_03438` | `Flooding64.jpg` | 640×640 | `natural_rivers_and_lakes` | Coastal water surge | `flood` | **`human_label_supported`** | Interstate highway freeway corridor in Houston completely submerged; guardrails and 'Heights Blvd' sign submerged. View looking toward skyline. |
| **11** | `P3P_QUEUE_0051` | `F10K_POS_00902` | `DUvBSY9X0AEItNy.jpg` | 1200×675 | `dams_reservoirs_and_water_bodies` | Marine harbor pier | `water_accumulation` | **`human_label_supported`** | Seine river flooding lower urban promenade/roadway in Paris at night; street lampposts submerged in water; Eiffel Tower in background. |
| **12** | `P3P_QUEUE_0052` | `F10K_POS_03938` | `image_15.jpg` | 512×384 | `dams_reservoirs_and_water_bodies` | Hydroelectric / civil dam structure | `flood` | **`human_label_supported`** | Highway underpass road flooded during torrential rain; clearance sign ('14 FT 6 IN'); red car submerged up to roof. |
| **13** | `P3P_QUEUE_0054` | `F10K_POS_03691` | `Flooding885.jpg` | 640×640 | `dams_reservoirs_and_water_bodies` | Port dock infrastructure | `flood` | **`human_label_supported`** | Multi-panel collage of flooded depressed highway underpass; submerged passenger car and concrete median barriers. |
| **14** | `P3P_QUEUE_0055` | `F10K_POS_00678` | `DTBO3ogXUAEwxZW.jpg` | 678×1024 | `dams_reservoirs_and_water_bodies` | Marine jetty and breakwater | `water_accumulation` | **`human_label_supported`** | Düsseldorf Rhine promenade flooded; lower cobblestone pedestrian street, cafe terraces, and benches submerged. |
| **15** | `P3P_QUEUE_0056` | `F10K_POS_00317` | `DS3UPuLWAAE7963.jpg` | 960×640 | `dams_reservoirs_and_water_bodies` | Marina boat dock | `flood` | **`human_label_questionable`** | Commercial river shipping quay; floodwater covering paved quay, kiosk, and lampposts next to moored barge. Quayside rather than vehicular street. |
| **16** | `P3P_QUEUE_0058` | `F10K_POS_00741` | `DTHl6J2WkAIb4ct.jpg` | 800×1200 | `dams_reservoirs_and_water_bodies` | Harbor pilings and dock | `flood` | **`human_label_supported`** | Elevated night view of urban riverside promenade; pedestrian crossing signs, hedges, and lampposts submerged in water. |
| **17** | `P3P_QUEUE_0059` | `F10K_POS_04221` | `image_405.jpg` | 512×384 | `dams_reservoirs_and_water_bodies` | Civil reservoir gate | `flood` | **`human_label_supported`** | Two-lane asphalt highway cut in half by turbulent flash flood; utility vehicle and stranded motorists standing on asphalt. |
| **18** | `P3P_QUEUE_0061` | `F10K_POS_02355` | `Flooding231.jpg` | 480×480 | `aerial_or_satellite_imagery` | Overhead aerial perspective | `flood` | **`human_label_questionable`** | Airport tarmac and runway submerged by storm surge (LaGuardia); Delta jet tails and jet bridges in water. Aviation tarmac rather than street. |
| **19** | `P3P_QUEUE_0062` | `F10K_POS_02437` | `Flooding2384.jpg` | 246×160 | `aerial_or_satellite_imagery` | Aerial flight view | `flood` | **`human_label_supported`** | Eye-level citizen view of raging river surge battering residential houses, yards, and front street. Definitely not aerial. |
| **20** | `P3P_QUEUE_0063` | `F10K_POS_01343` | `Flooding1397.jpg` | 640×640 | `indoor_scenes` | Interior building flood | `flood` | **`human_label_questionable`** | Multi-panel collage showing interior residential flooding (living room, front door, basement stairs). Strictly indoor residential scene. |
| **21** | `P3P_QUEUE_0064` | `F10K_POS_02151` | `Flooding2125.jpg` | 275×155 | `graphics_screenshots_news_collages` | Broadcast news graphic overlay | `water_accumulation` | **`human_label_supported`** | Eye-level photo of urban public town park/square; playground equipment and lamppost standing in water. No news banners present. |
| **22** | `P3P_QUEUE_0065` | `F10K_POS_03693` | `Flooding894.jpg` | 1024×1024 | `graphics_screenshots_news_collages` | Weather warning map | `water_accumulation` | **`human_label_supported`** | Authentic citizen photo of flooded residential street; girl in rain boots balancing on yellow center line. No weather map present. |
| **23** | `P3P_QUEUE_0066` | `F10K_POS_03079` | `Flooding302.jpg` | 640×640 | `graphics_screenshots_news_collages` | Television broadcast screen capture | `water_accumulation` | **`human_label_supported`** | Two pedestrians in rain gear wading knee-deep down a flooded rural road/pathway between green hedges. No TV capture borders. |
| **24** | `P3P_QUEUE_0067` | `F10K_POS_01161` | `Flooding123.jpg` | 640×640 | `graphics_screenshots_news_collages` | News graphic with headline banner | `flood` | **`human_label_supported`** | Person holding umbrella standing mid-calf deep in water covering residential driveway/parking apron with parked cars. No headline banner. |
| **25** | `P3P_QUEUE_0069` | `F10K_POS_02962` | `Flooding2856.jpg` | 246×160 | `graphics_screenshots_news_collages` | Online news article screenshot | `water_accumulation` | **`human_label_supported`** | Deep residential neighborhood flooding; motorboat tied to front porch steps; submerged road sign. No news article text. |
| **26** | `P3P_QUEUE_0070` | `F10K_POS_01552` | `Flooding1586.jpg` | 275×155 | `graphics_screenshots_news_collages` | Television news split-screen capture | `water_accumulation` | **`human_label_supported`** | Paved commercial urban street with traffic lanes; red Jeep actively driving through deep standing floodwater. No split screen. |
| **27** | `P3P_QUEUE_0071` | `F10K_POS_02039` | `Flooding2024.jpg` | 177×265 | `graphics_screenshots_news_collages` | Graphic poster with digital typography | `flood` | **`human_label_questionable`** | Aerial helicopter view looking down a long flooded main street in a town. Real flood, but aerial perspective. No poster typography. |
| **28** | `P3P_QUEUE_0072` | `F10K_POS_00617` | `DSyjMEpX0AIuaJc.jpg` | 900×1200 | `graphics_screenshots_news_collages` | Television news screenshot with chyron | `water_accumulation` | **`human_label_supported`** | River swollen onto urban riverside park lawn and pooling against cobblestone street apron and drain. No television chyron. |
| **29** | `P3P_QUEUE_0073` | `F10K_POS_04858` | `images585.jpg` | 275×183 | `graphics_screenshots_news_collages` | Social media screenshot with interface borders | `flood` | **`human_label_supported`** | Road warning sign ('ROAD SUBJECT TO FLOODING INDICATORS SHOW DEPTH') standing in deep water covering highway. No social media borders. |
| **30** | `P3P_QUEUE_0074` | `F10K_POS_04451` | `images215.jpg` | 299×168 | `irrelevant_or_uncertain_images` | Macro close-up of water sports paddle | `flood` | **`human_label_supported`** | Urban street flood rescue; emergency worker pulling inflatable boat with rescued residents past 15 MPH speed limit sign and apartments. |
| **31** | `P3P_QUEUE_0080` | `F10K_POS_03228` | `Flooding445.jpg` | 640×640 | `irrelevant_or_uncertain_images` | Irrelevant sports equipment on water | `water_accumulation` | **`human_label_questionable`** | Woman standing on outdoor concrete sidewalk in rain. Pavement is wet with damp sheen, but lacks standing water accumulation. |
| **32** | `P3P_QUEUE_0082` | `F10K_POS_01319` | `Flooding1372.jpg` | 640×640 | `irrelevant_or_uncertain_images` | Monument in ornamental pond | `water_accumulation` | **`human_label_supported`** | Suburban residential street at night with standing floodwater covering roadway and front lawns reflecting porch lights. Not a pond. |
| **33** | `P3P_QUEUE_0083` | `F10K_POS_04458` | `images221.jpg` | 299×168 | `irrelevant_or_uncertain_images` | Macro animal photography in water | `flood` | **`human_label_supported`** | Inflatable rescue boat carrying ~8 evacuated residents through deep floodwaters past submerged village houses and trees. No animals. |

---

## 3. Label Support and Outcome Distribution

Compiled in [datasets/processed/ground_level/phase3r/reconciliation_correction/phase3r1_label_support_summary.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation_correction/phase3r1_label_support_summary.csv):

### 3.1 Visual Verification Outcomes ($N = 33$)
- **`human_label_supported`:** **23 images (69.70%)**  
  The human classification (`flood` or `water_accumulation`) is confirmed by visible roadway/infrastructure inundation. The Phase 3Q AI provisional annotation (`not_applicable`) was based on hallucinated attributes (e.g. non-existent news chyrons, maps, or animal macros).
- **`human_label_questionable`:** **9 images (27.27%)**  
  The image depicts real floodwaters, but involves domain or boundary ambiguities:
  - Aerial perspectives ($N = 4$: `Flooding2365`, `Flooding2238`, `Flooding2770`, `Flooding2024`).
  - Indoor residential interior ($N = 1$: `Flooding1397`).
  - Aviation tarmac ($N = 1$: `Flooding231`).
  - Commercial shipping dock ($N = 1$: `DS3UPuLWAAE7963`).
  - Highway curb drain whirlpool ($N = 1$: `DEJxGGNUAAEq3T3`).
  - Damp sidewalk rain sheen ($N = 1$: `Flooding445`).
- **`human_label_not_supported`:** **1 image (3.03%)**  
  `P3P_QUEUE_0038` (`DSxXF82WsAAVh4P.jpg`) shows an open natural river with no street or urban infrastructure. The human label `water_accumulation` is unsupported; Phase 3Q's `not_applicable` was correct.
- **`insufficient_visual_evidence`:** **0 images (0.00%)**.

```
Visual Verification Outcomes:
Supported   : [====================== 23 images (69.70%) ======================]
Questionable: [========= 9 images (27.27%) =========]
Unsupported : [= 1 (3.03%) =]
```

### 3.2 Breakdown by Heuristic Stratum
- `graphics_screenshots_news_collages`: 9 images (8 supported, 1 questionable)
- `natural_rivers_and_lakes`: 8 images (4 supported, 3 questionable, 1 unsupported)
- `dams_reservoirs_and_water_bodies`: 7 images (6 supported, 1 questionable)
- `irrelevant_or_uncertain_images`: 4 images (3 supported, 1 questionable)
- `ground_level_localized_street_inundation`: 2 images (1 supported, 1 questionable)
- `aerial_or_satellite_imagery`: 2 images (1 supported, 1 questionable)
- `indoor_scenes`: 1 image (1 questionable)

---

## 4. Phase 3K Linkage Audit Results

All 33 disputed records were audited against Phase 3K manifests in [datasets/processed/ground_level/phase3r/reconciliation_correction/phase3r1_phase3k_linkage_audit.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation_correction/phase3r1_phase3k_linkage_audit.csv):

| Property | Value | Audit Finding |
| :--- | :---: | :--- |
| **Total Records Checked** | **33** | 100% of disputed records |
| **Phase 3K Manifest Matches** | **0** | Zero matches by SHA-256 or file path |
| **Established Phase 3K Links** | **0** | Zero causal linkage to Phase 3K |
| **`not_established` Status** | **33 (100.0%)** | All 33 images confirmed as `not_established` |

### Architectural Explanation:
Phase 3K's filtering pipeline operated exclusively on the **4,394 Flood10K normal-labelled negative candidates** (deriving negative street candidates). The 83 images under audit in Phase 3P, 3Q, and 3R were sampled exclusively from the **5,002 flooded positive candidate images** (`Flood10k/flooded/...`). Therefore, Phase 3K automated filtering never processed these images. The disagreements are strictly between **Phase 3Q AI provisional vision screening** and **Phase 3R human decisions**.

---

## 5. Updated Training Eligibility Recommendations

Applying rigorous data governance to the 33 disputed images produces the following refined provisional recommendations:

| Visual Audit Outcome | Disputed Count | Provisional Dataset Action | Governance Criteria |
| :--- | :---: | :--- | :--- |
| **`human_label_supported`** | **23** | **Candidate Positive / Secondary** | 14 images recommended as `candidate_positive_flood`; 9 images recommended as `candidate_secondary_water_accumulation`. Subject to source licensing and resolution checks. |
| **`human_label_questionable`** | **9** | **Quarantine for Second Review** | Flagged for multi-reviewer adjudication. Includes 4 aerial views, 1 indoor scene, 1 airport tarmac, 1 commercial dock, 1 drain whirlpool, and 1 rain sheen scene. Do not promote into training. |
| **`human_label_not_supported`** | **1** | **Exclude from Training** | `P3P_QUEUE_0038` (open natural river). Exclude from primary street flood classifier; preserve in audit archive. |
| **Total Disputed** | **33** | **100% audited and governed** | Zero unverified disputed records. |

> [!WARNING]
> These eligibility recommendations are **provisional and non-binding**. No training manifests, split files, or dataset indices have been altered during Phase 3R.1A.

---

## 6. Deliverables Index

All Phase 3R.1A deliverables have been generated in [datasets/processed/ground_level/phase3r/reconciliation_correction/](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation_correction/):

1. [phase3r1_correction_report.md](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation_correction/phase3r1_correction_report.md) — This authoritative report.
2. [phase3r1_disputed_33_audit.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation_correction/phase3r1_disputed_33_audit.csv) — Detailed record-by-record visual audit of all 33 images.
3. [phase3r1_label_support_summary.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation_correction/phase3r1_label_support_summary.csv) — Stratum and outcome frequency distributions.
4. [phase3r1_phase3k_linkage_audit.csv](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation_correction/phase3r1_phase3k_linkage_audit.csv) — Formal proof that Phase 3K linkage is `not_established`.
5. [phase3r1_correction_summary.json](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation_correction/phase3r1_correction_summary.json) — Full machine-readable summary.
6. [phase3r1_correction_validation.json](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/phase3r/reconciliation_correction/phase3r1_correction_validation.json) — Checksum and deliverable validation ledger.

---

## 7. Mandatory Disclaimer & Limitations

> **"Phase 3R.1A is a targeted visual and provenance audit of 33 disputed records. It does not establish multi-annotator consensus, objective model accuracy, model generalization or commercial dataset clearance."**

### Constraints & Embargoes:
- **Baseline Checkpoint Protection:** Checkpoint [best_model.pth](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/best_model.pth) (`bb5c65dd...`) and all split files remain frozen.
- **Read-Only Preservation:** All 83 original Phase 3Q and Phase 3R annotations remain byte-identical and unmodified.
- **Git State:** Clean; zero commits, pushes, merges, or branch switching.

---

## 8. Audit Verdict

### **Verdict: PASS WITH WARNINGS**

- **PASS:**
  - Exactly 33 disputed records independently identified, extracted, and visually verified at full native resolution.
  - Phase 3Q annotation errors successfully decoupled from Phase 3K filtering (33 of 33 marked `not_established`).
  - Terminology corrected across all reporting.
  - All 18 protected baseline and split assets verified with zero byte modifications.
- **WARNINGS:**
  - **Questionable Human Annotations:** 9 of the 33 human decisions (27.27%) involve domain or severity boundary ambiguities (especially aerial perspectives and indoor scenes) and require multi-reviewer adjudication before any training set ingestion.
  - **Non-Extrapolation:** The 83-image subset is a stratified diagnostic sample; precision rates cannot be extrapolated across the complete Flood10K repository.

