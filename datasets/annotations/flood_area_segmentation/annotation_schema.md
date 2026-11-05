# CLIMORA — Flood Area Segmentation Annotation Schema (Phase 2C Final)

**Document Version:** 1.1.0  
**Effective Date:** 3 November 2026  
**Dataset Target:** `datasets/processed/flood_area_segmentation/`  
**Annotation Storage:** `datasets/annotations/flood_area_segmentation/`  
**Workstream:** Nishant — Backend & ML Integration  

---

## 1. Overview & Operational Scope

This document specifies the data model, validation rules, label taxonomy, and storage contracts for the human annotation workflow governing the 278 curated image-mask pairs in the Flood Area Segmentation dataset.

### Core Principles
1. **Human Ground-Truth Establishment:** The raw binary masks indicate only liquid water surface pixels; they do **not** constitute ground truth for flood disasters. A human reviewer must inspect the visual context of each image to assign a defensible semantic label.
2. **Defensible Granularity:** Images are categorized across five distinct labels (four primary evaluation classes + one out-of-scope class). Reviewers must not force ambiguous scenes into definitive flood categories.
3. **Reproducibility & Auditability:** Every annotation record captures cryptographic file hashes (`image_sha256`, `mask_sha256`), reviewer identity, confidence score, full timestamps, and qualitative notes.

---

## 2. Schema Specification & Record Definition

Annotation outputs are persisted synchronously in both JSON (`annotations.json`) and CSV (`annotations.csv`) formats.

### 2.1 Record Attributes

| Field Name | Type | Format / Constraints | Description |
| :--- | :---: | :--- | :--- |
| **`image_id`** | String | `FAS_[0-9]{4}` (e.g. `FAS_0001`) | **Primary Key.** Stable, immutable identifier from curation manifest. |
| **`image_filename`** | String | `[0-9]+\.jpg` (e.g. `0.jpg`) | Curated image filename in `images/`. |
| **`mask_filename`** | String | `[0-9]+\.png` (e.g. `0.png`) | Matching single-channel binary mask filename in `masks/`. |
| **`image_sha256`** | String | 64-char lowercase hex | SHA-256 hash of the curated RGB image. |
| **`mask_sha256`** | String | 64-char lowercase hex | SHA-256 hash of the curated binary mask. |
| **`image_width`** | Integer | Positive integer ($\ge 100$) | Image width in pixels. |
| **`image_height`** | Integer | Positive integer ($\ge 100$) | Image height in pixels. |
| **`water_pixel_percentage`** | Float | `0.00` to `100.00` | Percentage of mask pixels marked 255 (descriptive only). |
| **`semantic_label`** | String | Enum (Nullable while pending; required once reviewed) | Human assigned label (`flood`, `water_accumulation`, `no_flood`, `uncertain`, `not_applicable`). |
| **`reviewer_id`** | String | Alphanumeric (Nullable while pending; required once reviewed) | Reviewer identifier (e.g. `nishant_01`). Null while pending. |
| **`annotation_status`** | String | Enum: `pending`, `reviewed`, `requires_second_review` | Current review workflow state. |
| **`confidence`** | String | Enum: `high`, `medium`, `low` (Nullable while pending; required once reviewed) | Reviewer certainty level in the chosen label. Null while pending; explicit selection required for reviewed samples. |
| **`reviewer_notes`** | String | Free-form UTF-8 text | Reviewer observations (objects submerged, reflections, angles). |
| **`annotated_at`** | String | ISO 8601 UTC timestamp / null | Timestamp when initial annotation was recorded. Null while pending. |
| **`updated_at`** | String | ISO 8601 UTC timestamp | Timestamp when record was last modified. |

> [!IMPORTANT]
> **Pending Record Invariant:**
> Pending records (`annotation_status == "pending"`) carry no review metadata. Specifically:
> `semantic_label = null`, `confidence = null`, `reviewer_id = null`, `annotated_at = null`, and `reviewer_notes = ""`.
> When saving a sample as `reviewed` or `requires_second_review`, the system strictly mandates non-empty values for `semantic_label`, `confidence` (`high`, `medium`, or `low`), and `reviewer_id`.

---

## 3. Semantic Label Taxonomy & Disambiguation Rules

```
                             [Curated Candidate Image]
                                         │
        ┌────────────────────────────────┴────────────────────────────────┐
        ▼                                                                 ▼
[Depicts In-Scope Scene]                                         [Out-of-Scope / Irrelevant]
        │                                                                 │
        ├──────────────────────┬──────────────────────┬─────────────┐     └───────────┐
        ▼                      ▼                      ▼             ▼                 ▼
     `flood`         `water_accumulation`        `no_flood`    `uncertain`    `not_applicable`
(Hazardous Inundation) (Shallow Puddles / Pool) (Dry Asphalt) (Ambiguous / LowQ) (River, Lake, Pool)
```

### 3.1 Primary Labels

#### A. `flood`
- **Definition:** Clear visual evidence of active flooding or water inundation affecting land, buildings, or transportation pathways that would ordinarily be dry or traversable.
- **Observable Visual Criteria (Qualitative, No Numerical Thresholds):**
  - Water covering roadways, streets, or highways to an extent that impairs vehicle or pedestrian passage (submerged tire hubs, water level reaching car bumpers/doors, impassable lanes).
  - Water entering buildings, storefronts, garages, porches, driveways, or residential living spaces.
  - Submerged public infrastructure: railway tracks, rail yards, train stations, industrial loading docks, power substations, or municipal roads.
  - People wading through deep, turbid standing or flowing water on roads or pedestrian walkways.
  - Clear evidence of water overtopping normal river/canal banks and encroaching into adjacent residential or commercial plots.
- **Exclusions:** Isolated small puddles with traffic flowing normally; permanent rivers or lakes contained within standard banks; routine agricultural irrigation.

#### B. `water_accumulation`
- **Definition:** Localized standing water, shallow rain pooling, or gutter drainage that does not exhibit evidence of a hazardous or disruptive flood event.
- **Criteria:**
  - Rainwater collected in minor pavement depressions, sidewalk dips, or curbside gutter drains where vehicles and pedestrians can pass safely.
  - Wet pavement with localized reflective patches, splashes, or thin surface sheets where road markings and curbs remain fully visible and dry land borders the pool.
  - Standing water isolated strictly outside residential and commercial structures (e.g. non-disruptive pooling on unpaved shoulders or empty lots without structural threat).
- **Distinction from `flood`:** Puddles do not submerge vehicle wheel rims, do not enter buildings, and do not make roadways impassable. **No arbitrary numerical water-depth thresholds (e.g. `< 5 cm`) are used;** distinction is grounded in the absence of transit or structural hazard.

#### C. `no_flood`
- **Definition:** The scene is sufficiently clear and depicts no visible flooding, significant standing water, or hazard.
- **Criteria:**
  - Dry roadway, sidewalk, or architectural scene.
  - Lightly damp asphalt with no standing puddles or accumulation.
- **Note:** Because the raw dataset had a minimum water coverage of 4.25%, true `no_flood` examples are rare in this dataset and will only appear if an annotator identifies that the mask captured non-water features (e.g. shadow or asphalt glare falsely segmented).

#### D. `uncertain`
- **Definition:** The visual evidence is insufficient to support a defensible label, or conflicting visual features make determination ambiguous. Reviewers must **not** force a classification when evidence is ambiguous.
- **Criteria:**
  - Severe atmospheric haze, heavy cloud cover, dark shadows, extreme night conditions, or heavy motion blur obscuring the water-land interface.
  - Heavy tree canopy or structural occlusion hiding whether water is inundating dry ground or confined to a normal drainage feature.
  - Extreme distance or low resolution making it impossible to determine whether water depth impairs activity.
  - Agricultural terrain where the reviewer cannot distinguish intentional paddy flooding / irrigation from storm flood runoff.
  - Borderline river scenes where high seasonal flow cannot be distinguished from active overbank flooding without temporal baseline comparison.
- **Rule:** When in doubt between `flood` and `water_accumulation`, or between `flood` and permanent water, assign `uncertain` (or assign `requires_second_review` status) with explanatory `reviewer_notes` rather than guessing.

### 3.2 Auxiliary Label

#### E. `not_applicable`
- **Definition:** The photograph depicts a scene outside the operational domain of citizen flood reporting, primarily permanent or intended water bodies.
- **Criteria:**
  - Natural, permanent water bodies: rivers, streams, canals, oceans, sea coastlines, natural lakes, and undisturbed ponds operating within normal banks.
  - Engineered / recreational water bodies: swimming pools, fountains, ornamental canals, or retention basins operating within normal design capacities.
  - Boats docked at normal piers or marine vessels on open water with no surrounding flooded infrastructure.

---

## 4. Key Scientific Disambiguation Rules & Constraints

### 4.1 Flood vs. Ordinary Water Accumulation
- Distinguish based on **structural and transit impairment**, not image scale.
- Flooding of large facilities (railway yards, industrial parks, agricultural valleys, neighborhood streets) constitutes `flood`, even if water appears calm or standing.
- `water_accumulation` is reserved strictly for localized, non-hazardous pooling where normal passage is maintained and private property is not threatened.

### 4.2 Permanent Rivers/Lakes vs. Overbank Flooding (The Submerged Feature Rule)
- Permanent water bodies are labeled `not_applicable`.
- Look for evidence of **inundation beyond normal permanent water boundaries**.
- **Important Constraint on Objects in Water:** The presence of trees, poles, or other objects in water *alone* does not prove flooding (for example, mangrove wetlands, cypress swamps, or tidal marshes naturally have trees standing in permanent water). However, when terrestrial infrastructure (paved roads, street signs, residential fences, power lines, utility poles, building foundations) or upland terrestrial trees are standing submerged in water, this provides strong evidence of active overbank **`flood`**. If the natural boundary is ambiguous, assign `uncertain` or request second review.

### 4.3 Agricultural Irrigation / Paddy Fields vs. Floodwater
- Flooded agricultural plots require careful discrimination:
  - Intentional paddy fields typically feature uniform water depth, intact retaining bunds/dikes, engineered water channels, and regular planting patterns.
  - Agricultural flood disasters feature breached bunds, turbid sediment-laden water cutting across field boundaries, submerged access roads, and inundated farm machinery/structures.
  - If a reviewer cannot defensibly distinguish intentional irrigation from disaster runoff without historical baseline imagery, the sample **must be marked `uncertain`** (or flagged for second review).

### 4.4 Camera Perspective vs. Semantic Class
- **Constraint 1:** Camera perspective alone **must not** determine the semantic label. Aerial/drone imagery may depict genuine flooding, just as ground-level imagery can depict non-flood scenes.
- **Constraint 2:** Reviewers must record camera perspective in `reviewer_notes` (`aerial`, `elevated`, `ground`), while keeping the `semantic_label` grounded strictly in the physical reality of the scene.
- Distinguish semantic class from reviewer confidence: a clear aerial view of a flooded neighborhood warrants `semantic_label = flood` with `confidence = high`, despite the perspective domain shift.

### 4.5 Binary Mask Role & Mask Percentage
- **Descriptive Metric Only:** The `water_pixel_percentage` represents the geometric ratio of white mask pixels ($255$) to total image pixels ($W \times H$).
- **Constraint 3:** Reviewers **must not** infer flood severity, depth, or flood probability from mask coverage percentage alone.
- **Constraint 4:** The segmentation mask is **not** independent semantic ground truth; it simply indicates where the automated segmentation model identified water surfaces. Human review provides the definitive semantic ground truth.

### 4.6 When Second Review is Appropriate
- Assign `annotation_status = requires_second_review` when:
  1. Borderline evidence exists between high seasonal river flow and active overbank flooding.
  2. Agricultural imagery cannot be definitively separated into irrigation vs. flood disaster.
  3. Extreme distance / oblique angles make structural damage ambiguous.
  4. An annotator feels low confidence in a high-impact classification.
- When selecting `requires_second_review`, the reviewer must provide clear reasoning in `reviewer_notes` explaining the specific ambiguity for the independent second reviewer.

---

## 5. Scientific Disclaimers & Known Dataset Limitations

1. **Descriptive Mask Nature:** The binary mask percentage represents the mathematical ratio of foreground pixels ($255$) to total pixels ($W \times H$). It does **not** correlate directly with flood severity, depth, or hazard level.
2. **Citizen Photo Domain Shift:** Approximately 35% of the images in this dataset were taken from elevated balconies, bridges, or drones rather than ground-level mobile phone perspectives. Reviewers must note camera perspective in `reviewer_notes`.
3. **Licensing Restriction:** The underlying scraped photographs possess unverified third-party copyright. This workflow and its generated labels are authorized strictly for non-commercial research, validation, and internal benchmarking.

---

## 6. Storage Contracts & Backup Architecture

- **`annotations.json`:** Formatted JSON array containing all 278 sample records. Written atomically via temporary file and rename to prevent data corruption.
- **`annotations.csv`:** RFC 4180 compliant CSV mirroring the exact fields of the JSON records.
- **`annotation_progress.json`:** Lightweight summary object tracking current completion metrics:
  ```json
  {
    "total_samples": 278,
    "reviewed_count": 0,
    "pending_count": 278,
    "requires_second_review_count": 0,
    "label_distribution": {
      "flood": 0,
      "water_accumulation": 0,
      "no_flood": 0,
      "uncertain": 0,
      "not_applicable": 0
    },
    "last_updated": "2026-11-03T10:35:00Z"
  }
  ```
- **Automated Backup:** Snapshots are written to `datasets/annotations/flood_area_segmentation/backups/annotations_backup_YYYYMMDD_HHMMSS.json` upon explicit reviewer request or tool startup.

