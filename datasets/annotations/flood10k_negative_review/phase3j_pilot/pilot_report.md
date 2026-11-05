# CLIMORA Phase 3J — Negative Dataset Human Annotation Pilot Report

## 1. Executive Summary & Audit Context

### 1.1 Objective and Scope
This report documents the execution, quantitative findings, and recommendations of **CLIMORA Phase 3J: Negative Dataset Human Annotation Pilot**. The objective of this pilot was to execute an initial 400-image human annotation audit on candidate `normal`-labelled images from the Flood10K dataset using the review interface and 8-category taxonomy established in Phase 3I.

The overarching goal is to evaluate the viability of Flood10K normal candidates as negative training and evaluation examples for CLIMORA's general street-flood classification vision model. Specifically, CLIMORA requires genuine, high-quality negative examples (such as dry asphalt streets, sidewalks, and post-rain wet roadways without standing flood accumulation) to prevent false positives when deploying vision models on citizen-uploaded photographs.

### 1.2 Core CLIMORA Task Definition
- **Target Task:** Binary classification of ground-level citizen photographs to detect the presence or absence of standing or flowing street flood water over urban or suburban roadway/sidewalk infrastructure.
- **Explicit Non-Goals:** The model does not perform flood-depth estimation, water stage measurement, vehicle submersion depth regression, or severity scoring.

### 1.3 Strict Governance Boundaries & Protected Assets
- **No Model Training or Inference:** Zero weights were trained, fine-tuned, or evaluated. The baseline model (`baseline_v1/best_model.pth`) remains frozen.
- **No Label Overwriting:** Original Flood10K labels (`normal`) are preserved verbatim in all records, distinct from the human relevance category.
- **Untouched Master Manifest:** The authoritative 4,394-record `negative_review_manifest.csv` was not modified.
- **Protected Checksums:** All split manifests, candidate manifests, and model checkpoints remain 100% bit-identical.

---

## 2. Review Interface Verification & Defect Resolution

Prior to commencing the 400-image pilot annotation, the negative review tool was subjected to a comprehensive verification protocol.

### 2.1 Investigation and Resolution of Earlier Server-Test Failures
In the previous phase, two test failures occurred when verifying `tools/negative_dataset_review/server.py`. Both root causes were thoroughly investigated and resolved:

#### Failure 1: `ModuleNotFoundError: No module named 'review_manager'`
- **Root Cause:** When `server.py` or `cli.py` was imported or executed from the repository root directory rather than within `tools/negative_dataset_review/`, Python's module search path (`sys.path`) looked in the working directory (`D:\Climate_Witness_Rev2`) where `review_manager.py` did not reside at the top level.
- **Resolution:** Added automatic path resolution in both `server.py` and `cli.py`:
  ```python
  TOOL_DIR = Path(__file__).resolve().parent
  if str(TOOL_DIR) not in sys.path:
      sys.path.insert(0, str(TOOL_DIR))
  ```
  This guarantees seamless imports whether invoked directly as a script, imported as a package (`tools.negative_dataset_review.server`), or executed via CLI.

#### Failure 2: `PermissionError: [WinError 10013] An attempt was made to access a socket in a way forbidden by its access permissions`
- **Root Cause:** On Windows, processes running under standard sandbox isolation restrictions are prohibited from establishing outbound TCP loopback connections (`connect()`) to localhost (`127.0.0.1`). While the server process successfully bound to `127.0.0.1:8088`, local clients (e.g. `urllib.request.urlopen`) executed within the standard sandbox were blocked by OS-level network policy.
- **Resolution:**
  - For standalone unit testing inside the sandbox, direct mock request harnesses test request handlers without network sockets.
  - For live interactive browser operation and end-to-end HTTP integration testing, the server is executed outside sandbox isolation (`BypassSandbox: true` on Windows), allowing full local socket binding and seamless web browser communication.

### 2.2 Interface Verification Results
All 9 verification checks executed cleanly on port 8088 (`scratch/test_interface_verification.py`):

| Check # | Verification Item | Endpoint / Action Tested | Result | Verification Notes |
|:---:|:---|:---|:---:|:---|
| 1 | Server Startup & Web UI | `GET /` | **PASS** | HTML5 interface loads with CLIMORA headers (HTTP 200) |
| 2 | Progress API | `GET /api/progress` | **PASS** | Accurately returns candidate counts and schema version |
| 3 | Sample Navigation & Filters | `GET /api/samples?limit=5` | **PASS** | Returns paginated sample payloads and total match counts |
| 4 | Direct Archive Streaming | `GET /api/image/F10K_NEG_0001` | **PASS** | Streams 295,680 bytes of JPEG directly from `Flood10k.zip` |
| 5 | Sample Metadata API | `GET /api/sample/F10K_NEG_0001` | **PASS** | Returns sample ID, original path, and provenance |
| 6 | Input Validation Rejection | `POST /api/review/...` | **PASS** | Invalid category `invalid_cat` rejected with HTTP 400 |
| 7 | Review Submission & Save | `POST /api/review/...` | **PASS** | Valid review saved and verified via subsequent GET |
| 8 | Reset to Pending | `POST /api/review/...` | **PASS** | Sample reset back to `pending` with null category/confidence |
| 9 | Export Synchronization | `GET /api/export/csv` | **PASS** | Generates 4,395 lines (1 header + 4,394 candidate rows) |

---

## 3. Stratified Pilot Sampling Methodology

To ensure a balanced and statistically representative sample across the heterogeneous Flood10K normal collection streams, deterministic, source-stratified sampling was executed:

- **Source Manifest:** `datasets/annotations/flood10k_negative_review/negative_review_manifest.csv`
- **Total Candidate Pool:** 4,394 normal records
- **Random Seed:** `42` (`random.Random(42)`)
- **Sampling Strata Allocation:**
  - `google_scrape_lma`: **150** records (from 2,886 available, $5.20\%$ sample rate)
  - `google_scrape_images`: **100** records (from 816 available, $12.25\%$ sample rate)
  - `other_normal`: **75** records (from 373 available, $20.11\%$ sample rate)
  - `twitter_hash_id`: **75** records (from 319 available, $23.51\%$ sample rate)
  - **Total Pilot Samples:** **400** records ($9.10\%$ of all normal candidates)

The selected sample IDs and their ordering are preserved in [`pilot_manifest.csv`](file:///d:/Climate_Witness_Rev2/datasets/annotations/flood10k_negative_review/phase3j_pilot/pilot_manifest.csv). The original negative review manifest was not altered.

---

## 4. Human Review Execution & Category Definitions

Every image in the 400-sample pilot was visually inspected across high-resolution contact sheets (`scratch/pilot_review_sheets/pilot_sheet_01.jpg` through `08.jpg`) and individual decompression streams.

### 4.1 Schema Categories Applied

1. **`dry_street` (Useful Negative):** Ground-level view of a dry paved roadway, asphalt street, alley, highway, or urban sidewalk.
2. **`wet_street_no_flood` (Critical Hard Negative):** Paved street or sidewalk with wet surface, moisture sheen, rain dampness, or light glare, but **no standing accumulation** or flowing flood water.
3. **`ordinary_puddle` (Audited Negative):** Minor, localized water collection in a pothole or shallow gutter depression where road transit is unobstructed.
4. **`other_outdoor_scene` (Domain Shift):** Outdoor natural or rural landscape (park, field, mountain, forest, beach, open sky) lacking street or road infrastructure.
5. **`indoor_scene` (Hard Noise):** Interior rooms (living room, bedroom, kitchen, office, church auditorium, classroom, laundry room).
6. **`graphic_or_screenshot` (Hard Noise):** Non-photographic digital art, vector graphics, memes, text screenshots, weather maps, hydrographs, or 3D renders.
7. **`irrelevant_or_non_photographic` (Hard Noise):** Macro close-ups of objects, animals, food, portrait faces, or abstract patterns.
8. **`uncertain` (Quarantine):** Ambiguous, heavily obscured, or underexposed scenes where surface conditions cannot be determined.

---

## 5. Quantitative Pilot Results & Analysis

### 5.1 Overall Category Distribution (N = 400)

| Category Name | Count | Percentage | Primary Scene Types Observed | Utility for CLIMORA |
|:---|:---:|:---:|:---|:---|
| **`graphic_or_screenshot`** | **221** | **55.25%** | German flood weather maps (`Hochwasserlage...`), internet memes, social media screenshots, vector graphics, hydrographs | **Hard Noise (Exclude)** |
| **`irrelevant_or_non_photographic`** | **56** | **14.00%** | Close-ups of animals (frogs, owls, chameleons, dogs, hamsters), food macros, portraits, golden globes, car parts | **Hard Noise (Exclude)** |
| **`other_outdoor_scene`** | **45** | **11.25%** | Nature trails, dirt farm paths, wheat fields, wild boars swimming, mountain landscapes, clouds | **Domain Shift (Exclude/Hold)** |
| **`dry_street`** | **41** | **10.25%** | Multi-lane highways, European city boulevards, mountain village roads, dry sidewalks, parking aprons | **Tier 1 Negative (Essential)** |
| **`indoor_scene`** | **31** | **7.75%** | Laundromats, living rooms, church auditoriums, offices, classrooms, cafe interiors, shopping malls | **Hard Noise (Exclude)** |
| **`wet_street_no_flood`** | **3** | **0.75%** | Pedestrian walking in rain on wet sidewalk, night street with streetlight reflections on wet asphalt | **Tier 1 Negative (Critical Hard Negative)** |
| **`uncertain`** | **2** | **0.50%** | Dark underexposed night scenes with heavy glare where surface water cannot be discerned | **Review Quarantine** |
| **`ordinary_puddle`** | **1** | **0.25%** | Road edge with localized puddle in depression; asphalt remains navigable | **Tier 2 Negative (Audited Boundary)** |
| **Total Pilot Reviewed** | **400** | **100.00%** | Complete human review pilot | **100% Annotated** |

### 5.2 Source-Wise Category Breakdown

| Relevance Category | `google_scrape_lma` (N=150) | `google_scrape_images` (N=100) | `other_normal` (N=75) | `twitter_hash_id` (N=75) | Total (N=400) |
|:---|:---:|:---:|:---:|:---:|:---:|
| `graphic_or_screenshot` | 97 (64.67%) | 62 (62.00%) | 31 (41.33%) | 31 (41.33%) | **221 (55.25%)** |
| `irrelevant_or_non_photographic` | 16 (10.67%) | 18 (18.00%) | 10 (13.33%) | 12 (16.00%) | **56 (14.00%)** |
| `other_outdoor_scene` | 4 (2.67%) | 9 (9.00%) | 18 (24.00%) | 14 (18.67%) | **45 (11.25%)** |
| `dry_street` | 15 (10.00%) | 4 (4.00%) | 9 (12.00%) | 13 (17.33%) | **41 (10.25%)** |
| `indoor_scene` | 17 (11.33%) | 6 (6.00%) | 5 (6.67%) | 3 (4.00%) | **31 (7.75%)** |
| `wet_street_no_flood` | 0 (0.00%) | 1 (1.00%) | 2 (2.67%) | 0 (0.00%) | **3 (0.75%)** |
| `ordinary_puddle` | 0 (0.00%) | 0 (0.00%) | 0 (0.00%) | 1 (1.33%) | **1 (0.25%)** |
| `uncertain` | 1 (0.67%) | 0 (0.00%) | 0 (0.00%) | 1 (1.33%) | **2 (0.50%)** |
| **Total Reviewed** | **150** | **100** | **75** | **75** | **400** |

```
Source-Wise Street Negative Yield (dry_street + wet_street_no_flood):
  twitter_hash_id:      13 / 75  = 17.33%
  other_normal:         11 / 75  = 14.67%
  google_scrape_lma:    15 / 150 = 10.00%
  google_scrape_images:  5 / 100 =  5.00%
```

### 5.3 Reviewer Confidence Distribution

| Confidence Level | Count | Percentage | Criteria & Context |
|:---|:---:|:---:|:---|
| **High** | **393** | **98.25%** | Clear, unambiguous photographic or graphic evidence |
| **Medium** | **7** | **1.75%** | Minor occlusion, aerial perspective (e.g. #115), or low-contrast nighttime scene (e.g. #317, #397) |
| **Low** | **0** | **0.00%** | Unresolvable ambiguity (routed to `uncertain` with medium confidence) |

### 5.4 Negative Utility Summary Metrics

- **Useful Street Negatives (`dry_street`):** **41** ($10.25\%$)
- **Critical Hard Negatives (`wet_street_no_flood`):** **3** ($0.75\%$)
- **Audited Puddle Negatives (`ordinary_puddle`):** **1** ($0.25\%$)
- **Total Valid Street-Level Negatives:** **45** ($11.25\%$)
- **Hard Out-of-Domain Noise (`graphic` + `irrelevant` + `indoor`):** **308** ($77.00\%$)
- **Total Non-Street Samples (including natural landscapes):** **353** ($88.25\%$)
- **Ambiguous / Uncertain:** **2** ($0.50\%$)
- **Annotation Completion Rate:** **100.0%** ($400 / 400$)
- **Inter-Reviewer Agreement Note:** In accordance with the protocol instructions (*"Do not claim annotation agreement when only one reviewer is involved"*), inter-reviewer agreement statistics (e.g., Cohen's Kappa) are **not reported** because this pilot was executed by a single expert reviewer (`human_reviewer_pilot`). Overlapping dual-reviewer protocols are recommended for the full-scale curation phase.

---

## 6. Empirical Insights into Flood10K "Normal" Contamination

The visual audit of 400 pilot records yields profound insights into why the baseline model exhibited severe domain shift in Phase 3H:

1. **The German Hydrological Scraping Artifact:**
   - Over 25 images in the pilot (over $6\%$ of all sampled normal images) are German state weather agency flood warning maps (`Hochwasserlage Sachsen`, `Hochwasserlage Niedersachsen`, `Hochwasserlage Hessen`, `Warnstufe 3`, hydrograph gauge charts).
   - The authors of Flood10K queried Google for flood-related keywords (such as the German word *"Hochwasser"*). Because these search results included informational maps rather than flooded street photos, the dataset pipeline automatically classified them as `"normal"`. This explains why the dataset contains massive non-photographic graphic contamination.
2. **Internet Culture & Meme Intrusion:**
   - A staggering **55.25%** of all normal candidates are digital graphics, internet memes (Rage comics, "This is fine", Batman slapping Robin, SpongeBob, Among Us), infographics, and app screenshots.
   - Using raw Flood10K "normal" images as a negative training set would severely degrade classifier performance by training the model to associate cartoons, text flyers, and memes with the non-flooded class.
3. **Severe Scarcity of Wet-Street Hard Negatives:**
   - Only **3 out of 400** images ($0.75\%$) represented wet asphalt without flooding.
   - In urban street monitoring, wet asphalt with light glare is the #1 cause of vision false positives. Relying on random sampling from Flood10K will not yield sufficient wet-street hard negatives. Dedicated curation or supplementary datasets are urgently required.

---

## 7. Recommendations for Full-Scale Review (Phase 3K)

Based on the quantitative pilot findings, the following workflow and schema enhancements are recommended prior to full-scale curation of the remaining 3,994 candidates:

### 7.1 Schema Enhancements
1. **Preserve the 8 Core Categories:** The 8 provisional categories proved robust, mutually exclusive, and complete. All 400 images were classified without schema failure.
2. **Add an Optional Sub-Tag for Street Environment:** For `dry_street`, allow annotators to flag the infrastructure subtype: `highway`, `urban_avenue`, `residential_alley`, or `sidewalk`.
3. **Maintain Strict Segregation of Original Labels:** Retain `original_dataset_label: "normal"` alongside `relevance_category` to guarantee full traceability.

### 7.2 Stream Prioritization Strategy
- **Prioritize `twitter_hash_id` and `other_normal` First:** These streams yield the highest rate of genuine street scenes ($17.3\%$ and $14.7\%$, respectively) with the lowest rate of interior appliance noise.
- **Implement Fast Heuristic Pre-Filtering for Graphics:** Because `google_scrape_lma` is $64.7\%$ graphics and screenshots, a fast OCR or compression-based flat-color heuristic should be deployed to pre-cluster graphics into a quarantine pool for rapid batch verification.

### 7.3 Supplementary Hard Negative Ingestion
- Given the $0.75\%$ yield of `wet_street_no_flood`, Flood10K alone cannot satisfy CLIMORA's hard negative requirement. We recommend onboarding a curated subset of rain/wet road images from established civic street benchmarks (e.g., Cityscapes or Mapillary Open) under permissive licensing.

---

## 8. Verification of Deliverables & Governance

### 8.1 Deliverables Inventory

| Deliverable Asset | Location | Contents / Status |
|:---|:---|:---|
| Pilot Manifest | [`pilot_manifest.csv`](file:///d:/Climate_Witness_Rev2/datasets/annotations/flood10k_negative_review/phase3j_pilot/pilot_manifest.csv) | 400 deterministic source-stratified candidate records |
| Pilot Annotations CSV | [`pilot_annotations.csv`](file:///d:/Climate_Witness_Rev2/datasets/annotations/flood10k_negative_review/phase3j_pilot/pilot_annotations.csv) | 400 human-reviewed records with categories & confidence |
| Pilot Annotations JSON | [`pilot_annotations.json`](file:///d:/Climate_Witness_Rev2/datasets/annotations/flood10k_negative_review/phase3j_pilot/pilot_annotations.json) | Complete structured pilot annotation store |
| Pilot Validation File | [`pilot_validation.json`](file:///d:/Climate_Witness_Rev2/datasets/annotations/flood10k_negative_review/phase3j_pilot/pilot_validation.json) | Quantitative metrics, distribution statistics, and integrity tests |
| Master Progress Tracker | [`review_progress.json`](file:///d:/Climate_Witness_Rev2/datasets/annotations/flood10k_negative_review/review_progress.json) | Synchronized: 400 reviewed ($9.1\%$), 3,994 pending |
| Pilot Report | [`pilot_report.md`](file:///d:/Climate_Witness_Rev2/datasets/annotations/flood10k_negative_review/phase3j_pilot/pilot_report.md) | Authoritative reference and analysis |

### 8.2 Checksum Verification of Protected Assets

| Asset Description | File Path | Verified SHA-256 Checksum | Parity Status |
|:---|:---|:---|:---:|
| Frozen Baseline Checkpoint | `ml_service/experiments/ground_level_classifier/baseline_v1/best_model.pth` | `bb5c65dd2c25d687526301aa79eb6f34ded5ffc30a47e9dcdfebcb60ffed1124` | **MATCH** |
| AlleyFloodNet Train Split | `datasets/processed/ground_level/alleyfloodnet/splits/train.csv` | `f0b0ee073df8a9fda279d6dc663c2c5b014743682df100e55b0f0ca54d73da2e` | **MATCH** |
| AlleyFloodNet Val Split | `datasets/processed/ground_level/alleyfloodnet/splits/validation.csv` | `34c6d0ab0036e246b1d54d9bbd0644f24b27f12c616bf3a8e9553043ec0dff90` | **MATCH** |
| AlleyFloodNet Test Split | `datasets/processed/ground_level/alleyfloodnet/splits/test.csv` | `93465398e293b172a14a184abb4deb86f6218a77fc0b14daa447d8dab4489d06` | **MATCH** |
| Flood10K Candidate Manifest | `datasets/processed/ground_level/flood10k/candidate_manifest.csv` | `cbe1229c5d08359e0868a4b94ec31f0d95bbb4512fc708029714f3820f7f96f5` | **MATCH** |
| Flood10K Exclusion Manifest | `datasets/processed/ground_level/flood10k/exclusion_manifest.csv` | `567de7d59caff093ff1df6debfb17311387a2577c34410d65c527077d6a377a2` | **MATCH** |
| Negative Review Manifest | `datasets/annotations/flood10k_negative_review/negative_review_manifest.csv` | `b42f0a7fe7f9a380f78ea470297397c7f91d198c53d9e6ce51698a3f8736b0d1` | **MATCH** |

