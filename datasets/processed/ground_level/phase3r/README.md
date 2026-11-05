# CLIMORA Phase 3R — Independent Human Verification of Flood10K Positive Candidates

## 1. Overview and Critical Provenance Correction

Phase 3R provides the infrastructure, data schema, and review workstation to execute **independent, blind human verification** on the 83 Flood10K positive candidate images originally inspected during Phase 3Q.

### Provenance Declaration
- **Phase 3Q Status:** Provisional AI-assisted classifications (`ai_assisted_provisional`). They were generated through Antigravity visual feature analysis and automated reasoning. **They were not independently reviewed by a human.**
- **Phase 3R Mandate:** All 83 records are loaded into an independent human review queue initialized to `pending_human_review`.
- **Blind Review Protocol:** The Phase 3R review interface strictly conceals Phase 3Q AI predictions from human annotators until an independent human decision is recorded.
- **Model Isolation:** Zero model training or fine-tuning. The baseline checkpoint (`best_model.pth`, SHA-256 `bb5c65dd...` at `ml_service/experiments/ground_level_classifier/baseline_v1/best_model.pth`) and all test evaluation sets remain completely frozen.

---

## 2. Quickstart: Launching the Review Workstation

### Option A — Run the Web Server
Launch the local review interface using Python:

```bash
# From workspace root:
python datasets/processed/ground_level/phase3r/phase3r_review_interface/cli.py serve --port 8086
```

Then open your browser to:  
`http://127.0.0.1:8086/`

### Option B — Check Review Progress via CLI
View current queue statistics, reviewer progress, agreement rates, and category breakdowns:

```bash
python datasets/processed/ground_level/phase3r/phase3r_review_interface/cli.py status
```

### Option C — Export Comparison Datasets
Regenerate the comparison CSVs (`phase3r_category_summary.csv`, `phase3r_corrected_labels.csv`, `phase3r_uncertain_cases.csv`):

```bash
python datasets/processed/ground_level/phase3r/phase3r_review_interface/cli.py export
```

---

## 3. Review Interface Workflow and Guidelines

### 3.1 Blind Review Protocol
When navigating through unreviewed images:
1. The **Full-Resolution Image** is streamed directly from `Flood10k.zip`.
2. AI-generated provisional labels, confidence levels, categories, and notes are **hidden**.
3. The human reviewer inputs their independent judgment.
4. Upon clicking **Save Decision & Compare (Enter)**:
   - The decision is saved to JSON and CSV.
   - The AI comparison card is revealed, displaying side-by-side agreement or disagreement.

### 3.2 Keyboard Shortcuts
- `1` : Select **Flood**
- `2` : Select **Water Accumulation**
- `3` : Select **No Flood**
- `4` : Select **Uncertain**
- `5` : Select **Not Applicable**
- `Enter` : Submit decision and reveal AI comparison
- `Left Arrow` : Previous record
- `Right Arrow` : Next record

### 3.3 Annotation Category Definitions

| Category | Definition | Visual Criteria |
| :--- | :--- | :--- |
| **Flood** | True street/infrastructure inundation | Standing or moving floodwater submerging asphalt roadway, sidewalk, or curbs; vehicles partially submerged; floodwaters threatening buildings. |
| **Water Accumulation** | Localized non-flood surface water | Ordinary rain puddles, gutter/curb pooling, surface dampness, or localized storm runoff where street remains traversable and is not inundated. |
| **No Flood** | Paved street/scene with no standing water | Completely dry pavement, minor rain sheen without standing water, or normal urban scenes. |
| **Uncertain** | Ambiguous ground conditions | Extreme blur, low resolution, ambiguous water boundaries, or indeterminate surface type. Reserved for quarantine. |
| **Not Applicable** | Non-urban, non-street, or non-photographic | Natural rivers/lakes, dams/reservoirs, open ocean, indoor rooms, aerial/satellite views, graphics, screenshots, or news banners. |

### 3.4 Confidence Levels
- **High:** Clear, unobstructed ground-level view; water depth and boundaries are indisputable.
- **Medium:** Moderate resolution or partial distance, but visual indicators are sufficient for reliable classification.
- **Low:** Significant distance, partial occlusion, or poor lighting creating reasonable ambiguity.

---

## 4. File Structure and Deliverables

```
datasets/processed/ground_level/phase3r/
├── README.md                           # Operational guide and workflow documentation
├── phase3r_readme.md                    # Canonical symlink/copy of README
├── phase3r_ai_vs_human_report.md        # Comprehensive audit and provenance report
├── phase3r_category_summary.csv         # Stratum-by-stratum accounting and agreement progress
├── phase3r_corrected_labels.csv         # Running log of human corrections / AI disagreements
├── phase3r_human_annotations.csv        # Master CSV containing both AI and human labels
├── phase3r_human_annotations.json       # Master JSON with full metadata and atomic records
├── phase3r_review_progress.json         # Real-time review metrics and label distributions
├── phase3r_uncertain_cases.csv          # Quarantined ambiguous cases
├── phase3r_validation_report.json       # Preflight and postflight checksum verification
└── phase3r_review_interface/            # Web interface application
    ├── cli.py                           # CLI management tool
    ├── review_manager.py                # Review manager backend logic
    ├── server.py                        # Threaded HTTP server and REST API
    └── web/
        ├── app.js                       # Frontend client logic
        ├── index.html                   # Workstation UI
        └── style.css                    # Styling and theme
```

---

## 5. Current Review State (Baseline Initialized)

- **Initial Review Queue Size:** 83
- **Human-Reviewed Records:** 0
- **Pending Human Review:** 83
- **Agreed with AI Prediction:** 0
- **Disagreed (Corrected):** 0
- **Review Progress:** 0.0%
- **Agreement Rate:** N/A (Pending completion of independent human review)
