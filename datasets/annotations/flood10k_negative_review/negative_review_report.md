# CLIMORA Phase 3I — Negative Dataset Curation and Relevance Audit Report

## 1. Executive Summary & Audit Scope

### 1.1 Objective and Scope
This report documents the execution and findings of **CLIMORA Phase 3I: Negative Dataset Curation and Relevance Audit**. The primary objective of this phase is to conduct a strict read-only audit and establish a rigorous human-review workflow for the $4,394$ candidate negative (`normal`-labelled) images from the Flood10K dataset.

The core motivation arises from the findings in Phase 3H and Phase 3H.1: zero-shot evaluation of the frozen AlleyFloodNet baseline on Flood10K normal images revealed severe domain transfer limitations ($40.8\%$ false positive rate on Flood10K `normal`). To expand CLIMORA's ground-level flood classifier to handle general citizen-uploaded imagery, a curated set of verified, representative negative examples is required.

### 1.2 Core CLIMORA Task Definition
The intended production task of CLIMORA's ground-level vision model is:
> **Binary street flood presence classification:** Identifying whether a citizen-uploaded photograph contains standing or flowing street flood water over urban or suburban infrastructure (roadways, sidewalks, alleys, parking lots, or driveways).

**Out-of-Scope Task Boundaries (Non-Goals):**
- It is **NOT** flood-depth estimation or stage measurement.
- It is **NOT** vehicle submersion or water-level depth estimation.
- It is **NOT** hazard severity scoring or emergency triage routing.
- It is **NOT** general open-world outdoor landscape classification.

### 1.3 Strict Governance Boundaries & Protected Assets
Phase 3I was executed under strict read-only constraints:
- **Zero model training, fine-tuning, or parameter modification:** Baseline weights remain permanently frozen.
- **Zero automatic semantic classification:** No machine learning heuristic, threshold, or model inference was applied to auto-assign relevance categories or confidence scores to candidates. All 4,394 candidate records remain unassigned (`pending`, `relevance_category: null`, `reviewer_confidence: null`) until reviewed by qualified human annotators.
- **Protected asset preservation:** Raw archive files, original split manifests, candidate and exclusion manifests, and baseline checkpoints were verified bit-for-bit before and after execution.

---

## 2. Flood10K Normal Candidates Discovery & Stream Composition

### 2.1 Manifest Source and Population Accounting
The candidate negative population was derived strictly from the authoritative candidate manifest established in Phase 3D and reconciled in Phase 3H.1:
- **Source Manifest:** `datasets/processed/ground_level/flood10k/candidate_manifest.csv`
- **Total Candidate Records:** 9,396
- **Flooded Candidate Records:** 5,002 (excluded from Phase 3I negative audit)
- **Normal Candidate Records:** **4,394** ($100.0\%$ of Phase 3I curation scope)

### 2.2 Source Stream Breakdown
The 4,394 candidate normal images originate from four distinct collection streams within the Flood10K dataset:

| Stream Identifier | Candidate Count | Percentage | Collection Methodology |
|:---|:---:|:---:|:---|
| `google_scrape_lma` | **2,886** | 65.68% | Automated Google Images search queries targeting everyday objects and locations |
| `google_scrape_images` | **816** | 18.57% | Automated Google Image scrapes targeting urban and non-flood outdoor environments |
| `other_normal` | **373** | 8.49% | Miscellaneous non-flood photographic images from heterogeneous sources |
| `twitter_hash_id` | **319** | 7.26% | Scraped social media Twitter posts with numeric status IDs and geographic hashtags |
| **Total Normal Candidates** | **4,394** | **100.00%** | Reconciled normal candidate subset |

### 2.3 Image Integrity and Decodability
Every single candidate image path was verified against the raw archive `dataset/raw/ground_level/Flood10k/Flood10k.zip`:
- **Archive Verification:** All 4,394 relative paths exist inside the ZIP archive.
- **Decoding Test:** $100\%$ ($4,394 / 4,394$) of candidate images were decompressed and decoded into RGB PIL Image objects without corruption, truncation, or I/O failure.
- **Format Distribution:** $100\%$ JPEG encoded images (`.jpg` / `.jpeg`), with resolutions ranging from $180 \times 240$ to $4032 \times 3024$.

---

## 3. Visual Inspection Findings & Contact Sheet Analysis

To assess the visual quality, domain distribution, and negative utility of the candidate streams, representative contact sheets were generated for each source stream under `tools/negative_dataset_review/previews/`.

```
tools/negative_dataset_review/previews/
├── contact_sheet_twitter_hash_id.jpg       (64 samples from 319 records)
├── contact_sheet_other_normal.jpg          (64 samples from 373 records)
├── contact_sheet_google_scrape_images.jpg  (64 samples from 816 records)
└── contact_sheet_google_scrape_lma.jpg     (64 samples from 2,886 records)
```

### 3.1 Stream-by-Stream Visual Audit

#### A. `twitter_hash_id` (319 candidates)
- **Visual Characteristics:** Real-world smartphone and consumer camera captures uploaded to social media.
- **Positive Findings for CLIMORA:** Contains genuine street-level perspectives: parked vehicles on dry asphalt, residential walkways, storefronts, and cloudy/overcast days without rain.
- **Contamination & Out-of-Domain Noise:** Notable presence of social selfies, family gatherings, close-up dog/pet portraits, and indoor dining scenes.
- **Negative Utility:** **High for street negatives**, provided indoor and portrait noise is filtered out.

#### B. `other_normal` (373 candidates)
- **Visual Characteristics:** Moderate-resolution outdoor photography, including rural landscapes, open highways, residential architecture, and parks.
- **Positive Findings for CLIMORA:** Provides useful highway, rural road, and clear pavement examples.
- **Contamination & Out-of-Domain Noise:** Occasional aerial perspectives, dense forest foliage without road surfaces, and close-up building facade textures.
- **Negative Utility:** **Medium-High**, requiring filtering of non-road rural landscapes.

#### C. `google_scrape_images` (816 candidates)
- **Visual Characteristics:** Diverse web-scraped imagery retrieved via general non-flood search keywords.
- **Positive Findings for CLIMORA:** Intermittent urban street scenes, intersections, traffic signals, and pedestrian plazas.
- **Contamination & Out-of-Domain Noise:** Substantial web noise, including vector graphics, stock photo watermarks, computer-rendered architectural concepts, and interior room photography.
- **Negative Utility:** **Moderate**, requires rigorous human filtering.

#### D. `google_scrape_lma` (2,886 candidates)
- **Visual Characteristics:** The largest single stream in Flood10K ($65.68\%$), scraped via automated keyword queries.
- **Positive Findings for CLIMORA:** Contains dry roadways, commercial alleys, and highway overpasses.
- **Contamination & Out-of-Domain Noise:** Extremely high rate of non-street contamination:
  - Interior living rooms, kitchens, bedrooms, and retail aisles.
  - Children's toys, household electronics, tabletop macros, and food photography.
  - Digital graphic illustrations, clip art, infographics, and weather radar maps.
  - Synthetic and heavily filtered marketing stock imagery.
- **Negative Utility:** **Low-to-Medium across the raw stream; High after curation**. Ingesting this stream without human filtering would inject massive out-of-domain noise that undermines classifier precision.

---

## 4. Human-Review Schema & Provisional Taxonomy

To eliminate out-of-domain noise and systematically identify high-value negative examples, an authoritative 8-category schema was specified in `datasets/annotations/flood10k_negative_review/negative_review_schema.md`.

### 4.1 Provisional Taxonomy (8 Mutually Exclusive Categories)

| ID | Category Name | Definition & Inclusion Criteria | Utility for CLIMORA Street-Flood Task |
|:---:|:---|:---|:---|
| **1** | `dry_street` | Ground-level view of a dry paved roadway, asphalt street, alley, highway, or urban sidewalk. | **Tier 1 Negative (Essential):** Establishes primary baseline for normal street features. |
| **2** | `wet_street_no_flood` | Paved street, road, or sidewalk with wet surface, moisture sheen, rain dampness, or glare, but **no standing accumulation** or flowing flood water. | **Tier 1 Negative (Critical Hard Negative):** Inoculates model against false-positive surface reflections. |
| **3** | `ordinary_puddle` | Minor, localized water collection in pothole, shallow curb depression, or gutter where the road surface remains predominantly visible and passable. | **Tier 2 Negative (Audited Boundary):** Requires careful review under the Puddle Rule. |
| **4** | `other_outdoor_scene` | Outdoor natural or landscaped scenes (parks, fields, mountains, forests, beaches) without identifiable street, road, or vehicle infrastructure. | **Tier 3 (Domain Shift):** Low street relevance; candidate for exclusion or secondary evaluation. |
| **5** | `indoor_scene` | Interior rooms (residential living rooms, bedrooms, offices, kitchens, basements, mall interiors). | **Tier 4 (Hard Noise):** Must be excluded from street-flood negative training sets. |
| **6** | `graphic_or_screenshot` | Non-photographic digital art, vector graphics, memes, text screenshots, weather maps, or synthetic renders. | **Tier 4 (Hard Noise):** Must be strictly excluded. |
| **7** | `irrelevant_or_non_photographic` | Macro close-ups of objects, animals, food, portrait faces, or blurry abstract patterns devoid of environmental context. | **Tier 4 (Hard Noise):** Must be strictly excluded. |
| **8** | `uncertain` | Ambiguous, heavily obscured, or underexposed scenes where human annotators cannot reliably determine surface conditions. | **Review Quarantine:** Held for secondary consensus. |

### 4.2 Disambiguation Rules & The Puddle Principle
1. **The Puddle Rule:**
   - If water is confined to a small depression (e.g. pothole or gutter edge) and normal vehicle or pedestrian transit is completely uninhibited $\rightarrow$ assign `ordinary_puddle`.
   - If standing water covers a continuous lane, reaches curb height, or creates a navigable hazard $\rightarrow$ this represents actual street flooding. In such cases, the candidate label is in error; annotate as `uncertain` with note: `"mislabeled_positive_flood"`.
2. **Wet Sheen vs. Flood Accumulation:**
   - Asphalt that is dark, glossy, or reflective due to recent rain without measurable depth is classified as `wet_street_no_flood`.
3. **Sidewalk and Plaza Footpaths:**
   - Urban pedestrian walkways, sidewalks, and plazas are considered street infrastructure and qualify for `dry_street` or `wet_street_no_flood`.

### 4.3 Reviewer Confidence Criteria
- **High:** Clear lighting, unoccluded ground surface, unambiguous perspective.
- **Medium:** Minor motion blur, distant focal point, or partial obstacle occlusion.
- **Low:** Low lighting, heavy rain haze, or conflicting scene elements.

---

## 5. Review Tool Architecture & Workflow

To support efficient, error-free human review of all 4,394 candidates, a dedicated review system was developed under `tools/negative_dataset_review/`.

### 5.1 Tool Directory Structure
```
tools/negative_dataset_review/
├── README.md                 # Complete user guide and operations manual
├── review_manager.py         # Data persistence, validation, zip streaming, search & export
├── server.py                 # Threaded HTTP server streaming images directly from zip
├── cli.py                    # Command-line inspection, batch ops, and server launcher
├── previews/                 # Visual contact sheets for 4 candidate source streams
└── web/                      # Responsive Web Application
    ├── index.html            # 3-pane layout (sidebar filters, image stage, controls)
    ├── style.css             # Dark theme, status pills, category badge colors
    └── app.js                # Keyboard shortcuts, REST integration, state management
```

### 5.2 Key Capabilities
1. **Direct In-Memory Archive Streaming:** The server extracts image bytes directly from `dataset/raw/ground_level/Flood10k/Flood10k.zip` via Python's `zipfile` module. No temporary images or unzipped archives are written to disk.
2. **Keyboard-Driven Curation:**
   - Keys `1`–`8`: Select category.
   - Keys `H`, `M`, `L`: Select confidence.
   - Key `Enter`: Save and advance to next sample.
   - Keys `Left` / `Right`: Navigate samples.
3. **Comprehensive Filtering & Search:** Filter by review status (`pending` / `reviewed`), source stream, category, or search across filenames, sample IDs, and notes.
4. **Dual Interface:** Web interface for human visual inspection, and CLI (`cli.py status`, `inspect`, `review`, `reset`, `export-csv`) for automated or batch operations.

---

## 6. Licensing, Provenance & Legal Tenure

### 6.1 Authoritative Provenance
- **Dataset Title:** Flood10K
- **Repository:** Mendeley Data (Version 1)
- **DOI:** [10.17632/4sgcd7zdsp.1](https://doi.org/10.17632/4sgcd7zdsp.1)
- **Authors:** Abdelgawad et al. (2024)
- **Declared License on Repository:** Creative Commons Attribution-NonCommercial 4.0 International (`CC BY-NC 4.0`).

### 6.2 Legal Tenure and Third-Party Rights Analysis
- **Scraped Content Risk:** Although the Mendeley Data repository is marked `CC BY-NC 4.0`, the underlying images were collected via automated scrapers from Google Search and Twitter.
- **Lack of Upstream Indemnification:** The dataset uploaders did not provide copyright releases, photographer indemnification, or explicit model/property releases from the underlying creators of the scraped photographs.
- **CLIMORA Governance Mandate:**
  - All 4,394 candidate records in `negative_review_manifest.csv` and `negative_review_annotations.json` are explicitly tagged:
    - `rights_verification_status`: **`UNVERIFIED_THIRD_PARTY_RIGHTS`**
    - `commercial_cleared`: **`false`**
  - **Operational Restriction:** Images from Flood10K may be utilized strictly for internal non-commercial research, benchmarking, and academic auditing. **Under no circumstances may Flood10K imagery be embedded in commercial client distributions, public software releases, or external proprietary endpoints without individual copyright clearance.**

---

## 7. Audit Verification & Checksum Parity

### 7.1 Authoritative Asset Verification
All protected assets across the CLIMORA repository were audited before and after Phase 3I. All checksums remain identical:

| Asset Description | File Path | Verified SHA-256 Checksum | Parity Status |
|:---|:---|:---|:---:|
| Frozen Baseline Weights | `ml_service/experiments/ground_level_classifier/baseline_v1/best_model.pth` | `bb5c65dd2c25d687526301aa79eb6f34ded5ffc30a47e9dcdfebcb60ffed1124` | **MATCH** |
| AlleyFloodNet Train Split | `datasets/processed/ground_level/alleyfloodnet/splits/train.csv` | `f0b0ee073df8a9fda279d6dc663c2c5b014743682df100e55b0f0ca54d73da2e` | **MATCH** |
| AlleyFloodNet Val Split | `datasets/processed/ground_level/alleyfloodnet/splits/validation.csv` | `34c6d0ab0036e246b1d54d9bbd0644f24b27f12c616bf3a8e9553043ec0dff90` | **MATCH** |
| AlleyFloodNet Test Split | `datasets/processed/ground_level/alleyfloodnet/splits/test.csv` | `93465398e293b172a14a184abb4deb86f6218a77fc0b14daa447d8dab4489d06` | **MATCH** |
| Flood10K Candidate Manifest | `datasets/processed/ground_level/flood10k/candidate_manifest.csv` | `cbe1229c5d08359e0868a4b94ec31f0d95bbb4512fc708029714f3820f7f96f5` | **MATCH** |
| Flood10K Exclusion Manifest | `datasets/processed/ground_level/flood10k/exclusion_manifest.csv` | `567de7d59caff093ff1df6debfb17311387a2577c34410d65c527077d6a377a2` | **MATCH** |

### 7.2 Generated Phase 3I Artifact Inventory

| Asset Name | Relative Path | Record Count / Format | Status |
|:---|:---|:---:|:---:|
| Negative Review Manifest | `datasets/annotations/flood10k_negative_review/negative_review_manifest.csv` | 4,394 records (CSV) | Verified Complete |
| Negative Review Annotations | `datasets/annotations/flood10k_negative_review/negative_review_annotations.json` | 4,394 records (JSON) | All Pending (`null`) |
| Negative Review Schema | `datasets/annotations/flood10k_negative_review/negative_review_schema.md` | Markdown Specification | Verified Complete |
| Review Progress Tracker | `datasets/annotations/flood10k_negative_review/review_progress.json` | JSON Progress Object | 0 Reviewed / 4,394 Pending |
| Exported Tabular Annotations | `datasets/annotations/flood10k_negative_review/negative_review_annotations.csv` | 4,394 records (CSV) | Synchronized |
| Review Manager Engine | `tools/negative_dataset_review/review_manager.py` | Python 3 Module | Verified |
| Streaming Review Server | `tools/negative_dataset_review/server.py` | Python HTTP Server | Verified |
| Review CLI Tool | `tools/negative_dataset_review/cli.py` | Python CLI Script | Verified |
| Tool Documentation | `tools/negative_dataset_review/README.md` | Markdown Documentation | Complete |
| Visual Contact Sheets | `tools/negative_dataset_review/previews/` | 4 JPEG Contact Sheets | Generated |

---

## 8. Audit Verdict & Recommendations for Next Phase

### 8.1 Final Audit Verdict
**VERDICT: PASS**

- All 4,394 candidate normal images from Flood10K have been isolated, catalogued with complete provenance, and verified for decompression integrity directly from the raw archive.
- The human-review taxonomy cleanly isolates urban street negatives (`dry_street`, `wet_street_no_flood`) from non-street outdoor scenes, indoor rooms, and web noise.
- The review system (Web UI, streaming HTTP server, CLI, and real-time progress tracker) is fully operational without introducing disk bloat or external package dependencies.
- Zero models were modified, and all protected assets remain strictly bit-identical.

### 8.2 Recommendations for Subsequent Phases (Phase 3J / Human Curation)
1. **Execute Human Review in Batches:** Prioritize the high-potential streams (`twitter_hash_id` and `other_normal`) first, followed by sampled batches of `google_scrape_images` and `google_scrape_lma`.
2. **Isolate Hard Negative Evaluation Pool:** Samples verified as `wet_street_no_flood` should be partitioned into a designated challenge evaluation set to measure future model resistance to false positive puddle/reflection triggers.
3. **Strict Discard of Noise Categories:** All candidate images reviewed as `indoor_scene`, `graphic_or_screenshot`, or `irrelevant_or_non_photographic` must be routed to a quarantine exclusion manifest and never incorporated into training sets.
4. **Preserve Commercial Cleared Flag:** Maintain `commercial_cleared: False` on all curated subsets until independent, commercially licensed street imagery (e.g., Cityscapes or open-licensed civic camera streams) is onboarded.

