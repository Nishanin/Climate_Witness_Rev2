# CLIMORA Phase 3N — Risk Register & Mitigation Strategy

## 1. Executive Summary

This risk register identifies, evaluates, and establishes mitigation controls for the negative dataset expansion of CLIMORA's ground-level street flood classifier. Incorporating external benchmarks (ACDC, Mapillary Vistas, BDD100K, Cityscapes) and curating existing Flood10K candidates introduces technical, legal, and statistical risks that must be managed prior to Phase 4 data acquisition.

---

## 2. Risk Matrix

| Risk ID | Risk Title | Category | Likelihood | Impact | Severity Score | Pre-Mitigation Status |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: |
| **RSK-01** | Non-Commercial License Contamination | Legal / Licensing | High | High | **CRITICAL** | Requires Provenance Isolation |
| **RSK-02** | Sensor / Viewpoint Domain Shift | Technical / ML | High | High | **HIGH** | Requires Viewpoint Balancing |
| **RSK-03** | Sequential Video Frame Data Leakage | Statistical / Split | High | Critical | **CRITICAL** | Requires Group-Aware Splitting |
| **RSK-04** | Positive-in-Negative Label Noise | Data Quality | Medium | High | **HIGH** | Requires Multi-Tier Verification |
| **RSK-05** | Premature Pruning of Quarantined Candidates | Methodological | Medium | Medium | **MEDIUM** | Requires Stratified Triage |
| **RSK-06** | Baseline Benchmark Invalidation | Reproducibility | Low | Critical | **HIGH** | Requires Checksum Enforcement |
| **RSK-07** | Geographic & Weather Overfitting | Generalization | High | High | **HIGH** | Requires Multi-Region Sourcing |

*Severity Score: $\text{Severity} = \text{Likelihood} \times \text{Impact}$ (Critical $\ge 15$, High: 10–14, Medium: 5–9, Low: 1–4).*

---

## 3. Detailed Risk Analysis & Actionable Controls

### Risk RSK-01: Non-Commercial License Contamination
- **Description:** Leading adverse-weather benchmarks (ACDC, Cityscapes, Mapillary Vistas research tier, nuScenes) are distributed under `CC BY-NC-SA 4.0` or proprietary academic licenses restricting commercial exploitation. If CLIMORA's training corpus incorporates these images without strict isolation, downstream production weights may become encumbered by non-commercial or copyleft obligations.
- **Specific Threat:** Inability to license or deploy the observation backend in enterprise or municipal commercial environments.
- **Mitigation Controls:**
  1. **Two-Tier Dataset Architecture:**
     - *Research & Diagnostic Corpus (Tier R):* Includes ACDC, Vistas (Research), and nuScenes under `CC BY-NC-SA 4.0` to establish empirical performance bounds and scientific baseline models.
     - *Commercializable Production Corpus (Tier P):* Restricted strictly to commercially cleared imagery (permissively licensed or proprietary citizen contributions).
  2. **Automated Manifest Clearance Flags:** Every record in all manifests must maintain an immutable boolean flag `commercial_cleared: False` unless an explicit commercial agreement or permissive open license exists.
  3. **Isolation in Build Artifacts:** Model checkpoints trained with Tier R data must be explicitly tagged `RESEARCH_ONLY_CC_BY_NC_SA_4.0` in model metadata and artifact manifests.

---

### Risk RSK-02: Sensor and Viewpoint Domain Shift
- **Description:** ACDC, BDD100K, Cityscapes, and nuScenes are collected exclusively via vehicle-mounted forward dashcams or autonomous vehicle sensor rigs ($16:9$ horizontal aspect ratio, fixed height $1.2\text{m} - 1.7\text{m}$ behind windshield glass). Citizen flood reports uploaded to CLIMORA are captured via handheld smartphones ($4:3$ or $9:16$ portrait, variable height $0.8\text{m} - 1.8\text{m}$, tilted angles, pedestrian perspectives).
- **Specific Threat:** The classifier may learn spurious dashcam features (hood reflections, windshield wiper streaks, vehicle wipers) and fail on citizen handheld mobile photos.
- **Mitigation Controls:**
  1. **Anchor with Mapillary Vistas 2.0:** Prioritize Mapillary Vistas, which consists of crowdsourced handheld smartphone, action camera, and pedestrian imagery across 6 continents.
  2. **Viewpoint-Robust Augmentation:** In Phase 4 data preprocessing, apply aggressive viewpoint-invariance augmentations: random cropping, aspect-ratio jittering, random perspective warping, and camera tilt perturbations.
  3. **Holdout Citizen Benchmark:** Maintain an isolated validation split consisting exclusively of handheld mobile camera uploads to detect sensor overfitting early.

---

### Risk RSK-03: Sequential Video Frame Data Leakage
- **Description:** Driving datasets (ACDC, BDD100K, nuScenes) are extracted from video logs. Temporally adjacent video frames recorded seconds apart depict identical street segments, buildings, and lighting conditions.
- **Specific Threat:** If consecutive frames from the same driving video are randomly scattered across train, validation, and test splits, the model will achieve artificially high validation metrics through background memorization, while failing on unseen streets.
- **Mitigation Controls:**
  1. **Sequence-Aware Partitioning:** Driving video logs and ride sessions must be partitioned as **indivisible atomic groups**. All frames from a given video sequence, route, or GPS track must reside in the same split.
  2. **Multi-Scale Perceptual Deduplication:** Execute perceptual dHash/pHash checks with Hamming distance threshold $\le 2$ across splits; any cross-split match must trigger automatic split reassignment.
  3. **Frame Decimation:** Extract keyframes at maximum intervals (minimum 10 seconds / 50 meters separation) to minimize intra-sequence correlation.

---

### Risk RSK-04: Positive-in-Negative Label Noise
- **Description:** As revealed in Phase 3M (`AUDIT_50_02`, `AUDIT_50_10`), raw web scrapes labeled "normal" in Flood10K frequently contain uncurated standing water pools and storm runoff. Ingesting external adverse-weather datasets without verification risks introducing flooded scenes into the negative training pool.
- **Specific Threat:** Positive-in-negative label contamination dilutes the classification boundary, causing the model to learn that standing water is an allowable negative feature.
- **Mitigation Controls:**
  1. **Zero-Shot VLM Semantic Triage:** Apply open-vocabulary zero-shot models (e.g. CLIP / Florence-2) to compute water accumulation probabilities before human review.
  2. **Dual-Review on Borderline Puddles:** Any negative candidate depicting surface water must undergo human visual inspection under the strict Phase 3N Category Taxonomy (Categories 2, 3, and 4).
  3. **Zero Automatic Promotion:** Forbid automated promotion of machine-generated candidate tags to training labels.

---

### Risk RSK-05: Premature Pruning of Quarantined Candidates
- **Description:** In Phase 3M, all 10 audited samples from the machine `uncertain` group were confirmed as non-street noise. Generalizing from this 10-sample probe to discard all 341 images without statistical power risks discarding viable candidates.
- **Specific Threat:** Methodological bias and potential loss of valuable edge-case training examples.
- **Mitigation Controls:**
  1. **Maintain Quarantine Status:** Do not delete or purge the 341 `uncertain` images. Maintain them in a distinct `QUARANTINE_TRIAGE` state.
  2. **Statistical Power Expansion:** If resources permit secondary curation, evaluate a statistically powered stratified sample ($N \ge 80$, providing a margin of error $\pm 5\%$ at $95\%$ confidence) before permanent disposal.
  3. **Zero-Shot Semantic Pre-Filter:** Screen the 341 images through an open-vocabulary outdoor street detector to isolate valid roadway corridors automatically.

---

### Risk RSK-06: Baseline Benchmark Invalidation & Leakage
- **Description:** The Phase 3F MobileNetV3-Large baseline model and its test split (`datasets/processed/ground_level/alleyfloodnet/splits/test.csv`) represent the frozen reference benchmark.
- **Specific Threat:** Inadvertently modifying baseline weights or re-evaluating the test set invalidates project history and violates scientific audit protocols.
- **Mitigation Controls:**
  1. **Strict Read-Only Enforcement:** No model training, fine-tuning, or evaluation during Phase 3N.
  2. **Automated Checksum Ledgers:** Verify SHA-256 hashes of `baseline_v1/best_model.pth` and all Phase 3D/3J/3K/3L/3M manifests before and after every phase.
  3. **Separate Benchmark Split:** Design new Phase 4 multi-condition evaluation splits without overwriting or polluting the Phase 3F test set.

---

### Risk RSK-07: Geographic and Weather Overfitting
- **Description:** Existing datasets skew heavily toward European and North American cities in good weather (Cityscapes, BDD100K). Street flooding in CLIMORA primarily targets vulnerable global urban environments (South Asia, Southeast Asia, East Asia, Latin America).
- **Specific Threat:** The classifier overfits to European architectural styles and clean asphalt, failing on dense, unpaved, or narrow alleyways with complex urban clutter.
- **Mitigation Controls:**
  1. **Geographic Quota Enforcement:** Mandate that at least $25\%$ of newly ingested images originate from Asian or tropical urban contexts (incorporating nuScenes Singapore rain sequences and Mapillary Asian street imagery).
  2. **Multi-Condition Weather Diversity:** Balance dry, wet, overcast, twilight, and artificial streetlamp night conditions in training and validation splits.

