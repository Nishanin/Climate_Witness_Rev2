# CLIMORA — Negative Dataset Human Review Tool (Phase 3I)

Interactive inspection and curation tool for the 4,394 candidate negative (`normal`) images from the Flood10K dataset. Designed to isolate high-value street negative examples for CLIMORA's ground-level binary flood classification task while excluding non-street outdoor scenes, indoor rooms, graphics, and non-photographic noise.

---

## Architecture Overview

```
tools/negative_dataset_review/
├── README.md                 # User guide and operational documentation
├── review_manager.py         # Core data manager, zip reader, filtering, and export engine
├── server.py                 # Threaded HTTP server streaming images from Flood10k.zip
├── cli.py                    # Command-line interface for headless inspection and batch ops
├── previews/                 # Visual contact sheets for the 4 candidate source streams
│   ├── contact_sheet_google_scrape_lma.jpg
│   ├── contact_sheet_google_scrape_images.jpg
│   ├── contact_sheet_twitter_hash_id.jpg
│   └── contact_sheet_other_normal.jpg
└── web/                      # Standalone web interface (HTML5 / Vanilla JS / CSS)
    ├── index.html            # 3-pane layout: sidebar, preview stage, annotation controls
    ├── style.css             # Dark theme styling, category badges, responsive grid
    └── app.js                # Frontend logic, keyboard shortcuts, and API integration
```

### Key Highlights
- **Zero Disk Expansion:** Reads and streams image bytes directly from `dataset/raw/ground_level/Flood10k/Flood10k.zip` on demand using Python's `zipfile` module.
- **Strict Read-Only Guarantee:** Does not alter raw images, model weights, or existing training splits.
- **Keyboard-Driven Annotation:** Single-key controls for category assignment (1–8), confidence (H/M/L), navigation (Arrows), and submission (Enter).
- **Audit-Ready Provenance:** Every record tracks original dataset provenance, SHA-256 hash, duplicate group ID, CC BY-NC 4.0 license status, and commercial clearance flag (`False`).

---

## Quickstart

### 1. Launch Web Review Interface

Run the server using Python:

```bash
python tools/negative_dataset_review/server.py --port 8088
```

Or via the CLI:

```bash
python tools/negative_dataset_review/cli.py serve --port 8088
```

Open your browser to:
```
http://127.0.0.1:8088/
```

### 2. Command-Line Interface (CLI)

The CLI supports rapid inspection and management without launching a browser:

```bash
# View review progress and category distributions
python tools/negative_dataset_review/cli.py status

# Inspect sample metadata and provenance
python tools/negative_dataset_review/cli.py inspect F10K_NEG_0001

# Record a review via CLI
python tools/negative_dataset_review/cli.py review F10K_NEG_0001 --category dry_street --confidence high --notes "Clear asphalt road"

# Reset a sample back to pending
python tools/negative_dataset_review/cli.py reset F10K_NEG_0001

# Export annotations to CSV
python tools/negative_dataset_review/cli.py export-csv
```

---

## Provisional Relevance Taxonomy (8 Categories)

The curation interface uses 8 mutually exclusive provisional categories defined in `negative_review_schema.md`:

| Key | Category Name | Description & CLIMORA Classification Utility |
|:---:|:---|:---|
| **`1`** | **`dry_street`** | Dry road, highway, alleyway, or sidewalk. Highest value negative for urban street scenes. |
| **`2`** | **`wet_street_no_flood`** | Wet asphalt or sidewalk post-rain without standing flood water. Critical negative to prevent false positives from wet reflections. |
| **`3`** | **`ordinary_puddle`** | Isolated minor puddles in potholes or gutter depressions where street remains navigable. Must be carefully audited. |
| **`4`** | **`other_outdoor_scene`** | Parks, fields, mountains, forests, skies, rural landscapes without roadway or street infrastructure. Lower street relevance. |
| **`5`** | **`indoor_scene`** | Living rooms, bedrooms, kitchens, offices, shopping malls, basements. High-noise scrapings that must be excluded. |
| **`6`** | **`graphic_or_screenshot`** | Vector illustrations, infographics, weather maps, social media screenshots, memes, watermarks. Must be excluded. |
| **`7`** | **`irrelevant_or_non_photographic`** | Close-up object macros, food, pets, portraits, non-photographic digital art. High-noise scrapings to be excluded. |
| **`8`** | **`uncertain`** | Heavily obscured, severely underexposed, blurry, or ambiguous scenes requiring secondary consensus. |

---

## Keyboard Shortcuts

The web interface is optimized for rapid human review:

- **`1` – `8`**: Select Provisional Category 1 through 8
- **`H`**: Set Confidence to **High**
- **`M`**: Set Confidence to **Medium**
- **`L`**: Set Confidence to **Low**
- **`Enter`**: Save Review & Advance to Next Sample
- **`Left Arrow`**: Previous Sample
- **`Right Arrow`**: Next Sample

---

## Data Artifacts & Persistence

Review state is automatically persisted to:

- `datasets/annotations/flood10k_negative_review/negative_review_annotations.json` (authoritative review store)
- `datasets/annotations/flood10k_negative_review/negative_review_manifest.csv` (sample manifest with provenance)
- `datasets/annotations/flood10k_negative_review/review_progress.json` (real-time progress metrics)
- `datasets/annotations/flood10k_negative_review/negative_review_annotations.csv` (exported tabular dataset)

All records retain:
```json
{
  "sample_id": "F10K_NEG_0001",
  "source_relative_path": "Flood10k/normal/00_OPENER-Final.jpg",
  "original_filename": "00_OPENER-Final.jpg",
  "original_dataset_label": "normal",
  "source_stream": "twitter_hash_id",
  "sha256": "e8fe29b7d14843998262df38658c13db7faebd986431ddf788c75e04d9c4c7f5",
  "duplicate_group_id": "F10K_DUP_0397",
  "provenance": {
    "declared_license": "CC BY-NC 4.0 (Mendeley Data V1, DOI: 10.17632/4sgcd7zdsp.1)",
    "rights_verification_status": "UNVERIFIED_THIRD_PARTY_RIGHTS",
    "commercial_cleared": false,
    "source_provenance_url": "https://doi.org/10.17632/4sgcd7zdsp.1"
  },
  "review_status": "pending",
  "relevance_category": null,
  "reviewer_confidence": null,
  "reviewer_notes": "",
  "reviewed_at": null,
  "reviewer_id": null
}
```

