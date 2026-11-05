# CLIMORA — Local Human Annotation Tool (Phase 2A)

**Workstream:** Nishant — Backend & ML Integration  
**Target Dataset:** Curated Flood Area Segmentation (`datasets/processed/flood_area_segmentation/`)  
**Scope:** Strictly Local Human Annotation Workflow & Review Interface  

---

## 1. Overview & Purpose

The CLIMORA Local Human Annotation Tool provides an ergonomic, web-based visual review interface for a human reviewer to inspect each curated image alongside its corresponding binary water mask and assign a defensible semantic label.

This tool is designed to support the transition from raw binary water segmentation masks to high-quality, scientifically grounded classification labels suitable for training and evaluating CLIMORA's citizen-photo flood assessment engine.

### Key Features
- **Strictly Local & Self-Contained:** Zero third-party web frameworks, zero NPM packages, zero telemetry, and zero remote requests. Runs entirely on Python's built-in `http.server.ThreadingHTTPServer` and vanilla HTML5 / CSS3 / ES6.
- **Dynamic Mask Overlay:** Real-time client-side Canvas rendering allows smooth alpha blending (0% to 100% opacity) of the binary water mask over the RGB photo, with selectable overlay tint colors (Cyan, Red, Lime, Magenta).
- **Multiple View Modes:**
  - **Overlay View [O]:** Blends binary mask on top of the RGB photograph.
  - **Side-by-Side:** Renders input photo and binary mask side-by-side in synchronized panels.
  - **Image Only:** Displays the original RGB image without overlay.
  - **Mask Only:** Displays the ground-truth binary mask canvas.
- **Fluid Zoom & Pan:** Mouse wheel zoom (20% to 500%), click-and-drag pan, fit-to-screen, and quick-reset hotkey (`R`).
- **Ergonomic Keyboard Shortcuts:** Full single-key labeling (`1` through `5` or mnemonic letters), navigation (`A`/`D` or Arrow keys), and instant saving (`Enter` / `Shift+Enter`).
- **Defensible Label Hierarchy:** 5 standardized classes with explicit criteria to separate active flood hazards from benign puddles and permanent water bodies.
- **Dual Persistent Storage:** Saves each annotation atomically to both `annotations.json` and `annotations.csv` simultaneously, plus automated progress tracking and timestamped backups.
- **Reviewer Tracking:** Configurable reviewer identifier persisted across browser sessions via `localStorage`.

---

## 2. Scientific & Dataset Quality Disclaimer

> [!WARNING]
> **SCIENTIFIC & DATASET QUALITY DISCLAIMER:**
> 
> The binary masks in this dataset represent **liquid water surface reflections only**. They do **NOT** establish that an image depicts a hazardous flood event or impassable disaster zone.
> 
> Several images in this dataset depict permanent water bodies (rivers, lakes, canals, swimming pools, fountains) or benign shallow puddles. Furthermore, the dataset contains heterogeneous camera viewpoints, including drone/aerial perspectives, which differ from citizen mobile photos.
> 
> When visual evidence is ambiguous, low-light, heavily occluded, or inconclusive, reviewers MUST assign **`uncertain`** or **`not_applicable`** rather than guessing.
> 
> *For internal academic/research use only; third-party copyright remains unverified.*

---

## 3. Semantic Label Taxonomy

Every curated sample must be assigned one of the following five standardized labels:

| Label | Key / Shortcut | Semantic Definition | Examples / Guidance |
| :--- | :---: | :--- | :--- |
| `flood` | `1` or `F` | Active hazardous inundation of ordinarily dry surfaces (roads, walkways, residential floors, building foundations). | Submerged roadways, stranded vehicles, water entering structures, flowing runoff threatening infrastructure. |
| `water_accumulation` | `2` or `W` | Localized, shallow standing water or puddles without active structural threat or impassable flood hazard. | Roadway edge puddles, saturated gravel, shallow gutter accumulation, lawn ponding after rain. |
| `no_flood` | `3` or `N` | Completely dry scene, or mask false positive (no visible water present). | Dry streets, dry sidewalks, non-water surface falsely segmented by mask. |
| `uncertain` | `4` or `U` | Inconclusive visual evidence due to occlusion, extreme low-light/blur, distance, or ambiguity. | Night photos with glare, severe motion blur, camera lens raindrops obscuring scene. |
| `not_applicable` | `5` or `X` | Permanent water body or non-flood scene where water presence is normal/intended. | Rivers, lakes, ponds, swimming pools, drainage canals with normal baseflow, boat marinas. |

### Confidence Levels
- **High:** Clear, unequivocal visual evidence supports the chosen label.
- **Medium:** Likely classification, but minor occlusion or borderline water depth is present.
- **Low:** Significant doubt or borderline characteristics; consider marking as *Requires Second Review*.

---

## 4. Quickstart: Running the Annotation Tool

### Prerequisites
- Python 3.10+ (or the project virtual environment at `ml_service/.venv`).
- Modern web browser (Chrome, Edge, Firefox).

### Launch the Server
From the repository root (`D:\Climate_Witness_Rev2`):

```bash
# Option A: Direct server script
python tools/dataset_annotation/server.py 8080

# Option B: Via the annotation CLI
python tools/dataset_annotation/cli.py server --port 8080
```

Open your browser and navigate to:
```
http://127.0.0.1:8080/
```

---

## 5. Keyboard Shortcuts Reference

| Key / Shortcut | Action |
| :--- | :--- |
| <kbd>1</kbd> or <kbd>F</kbd> | Select **`flood`** label |
| <kbd>2</kbd> or <kbd>W</kbd> | Select **`water_accumulation`** label |
| <kbd>3</kbd> or <kbd>N</kbd> | Select **`no_flood`** label |
| <kbd>4</kbd> or <kbd>U</kbd> | Select **`uncertain`** label |
| <kbd>5</kbd> or <kbd>X</kbd> | Select **`not_applicable`** label |
| <kbd>←</kbd> or <kbd>A</kbd> | Navigate to **Previous** sample |
| <kbd>→</kbd> or <kbd>D</kbd> | Navigate to **Next** sample |
| <kbd>Enter</kbd> or <kbd>S</kbd> | **Save** current annotation |
| <kbd>Shift</kbd> + <kbd>Enter</kbd> | **Save and Advance** to next sample |
| <kbd>O</kbd> | **Cycle View Modes** (Overlay &rarr; Side-by-Side &rarr; Image Only &rarr; Mask Only) |
| <kbd>R</kbd> | **Reset** Zoom and Pan transform |
| <kbd>+</kbd> or <kbd>=</kbd> | Zoom In (+15%) |
| <kbd>-</kbd> or <kbd>_</kbd> | Zoom Out (-15%) |
| <kbd>Mouse Wheel</kbd> | Fluid zoom centered on viewport |
| <kbd>Click + Drag</kbd> | Pan the image when zoomed in |

*Note: Hotkeys are automatically disabled when typing in the Reviewer Notes textarea or text inputs to prevent accidental triggers.*

---

## 6. Directory Structure & File Storage

All annotations, progress metrics, and backups are stored in canonical paths under `datasets/annotations/flood_area_segmentation/`:

```
datasets/annotations/flood_area_segmentation/
├── annotation_schema.md           # Formal JSON schema & attribute definitions
├── annotations.json               # Canonical master JSON records (278 items)
├── annotations.csv                # Tabular CSV export of annotations
├── annotation_progress.json       # Live progress counts and distributions
└── backups/                       # Timestamped safety backups
    └── annotations_backup_*.json
```

Tool source code:
```
tools/dataset_annotation/
├── annotation_manager.py          # Core data manager, validation, and file I/O
├── server.py                      # Threading HTTP server and REST endpoints
├── cli.py                         # CLI management utility (status, backup, verify)
├── README.md                      # This documentation file
└── web/                           # Client-side web assets
    ├── index.html                 # Annotation workspace markup
    ├── style.css                  # Dark-theme ergonomic UI stylesheet
    └── app.js                     # Vanilla JavaScript controller
```

---

## 7. CLI Management Utility

A dedicated CLI utility is provided for automated checks and terminal-based monitoring:

### 1. Check Live Progress
```bash
python tools/dataset_annotation/cli.py status
```
Outputs total count, reviewed count, completion percentage, and distribution breakdowns for labels, statuses, and reviewer confidence.

### 2. Verify Integrity
```bash
python tools/dataset_annotation/cli.py verify
```
Audits that:
- Exactly 278 samples exist.
- Both `annotations.json` and `annotations.csv` are present and consistent.
- All record fields adhere to schema constraints.
- Every corresponding RGB image and mask file physically exists on disk.

### 3. Create Manual Backup
```bash
python tools/dataset_annotation/cli.py backup
```
Saves an immediate timestamped copy of all annotations to `backups/annotations_backup_YYYYMMDD_HHMMSS.json`.

---

## 8. REST API Endpoints

The internal HTTP server exposes the following JSON endpoints:

- `GET /api/progress`: Returns overall annotation progress and class distributions.
- `GET /api/samples?status=<filter>&label=<filter>`: Returns filtered sample array and progress summary.
- `GET /api/sample/<image_id>`: Returns single sample record.
- `GET /api/image/<filename>`: Streams RGB image from curated dataset (`image/jpeg`).
- `GET /api/mask/<filename>`: Streams binary mask from curated dataset (`image/png`).
- `POST /api/annotate`: Saves or updates sample annotation (body: `{ image_id, semantic_label, reviewer_id, confidence, annotation_status, reviewer_notes }`).
- `POST /api/clear`: Resets sample back to `pending` status.
- `POST /api/backup`: Triggers instant JSON backup in the `backups/` directory.

