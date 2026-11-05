# CLIMORA Phase 3M — Heuristic vs. Human Audit Evaluation Report

## 1. Audit Status & Protocol Adherence

- **Execution Mode:** Controlled Human Audit Protocol (Strictly Read-Only, Zero Automated Label Promotion)
- **Queue Size:** 50 targeted diagnostic samples
- **Human Reviewed Count:** 0 / 50 (0.0%)
- **Pending Review Count:** 50 / 50 (100.0%)
- **Reviewer Identity:** None recorded (Pending human reviewer assignment)
- **Protocol Status:** **COMPLIANT**

> [!IMPORTANT]
> **Strict Anti-Fabrication Safeguard:**
> In accordance with Section 4 and Section 8 of the Phase 3M specification, no simulated or automated labels have been applied. All 50 records in `human_annotations.csv` and `human_annotations.json` remain explicitly marked as `pending`. No image is claimed or represented as human-verified prior to direct visual review by a human reviewer.

---

## 2. Targeted Diagnostic Sampling Methodology & Statistical Caveats

The 50-image manual audit queue was constructed in Phase 3L using a deterministic, stratified diagnostic design to probe heuristic boundary conditions and quantify specific vulnerability modes.

### Stratum Composition

| Audit Stratum | Count | Candidate Group | Target Heuristic Diagnostic Question |
| :--- | :---: | :--- | :--- |
| **`likely_wet_street_stratum`** | 20 | `likely_wet_street` | Does specular contrast reflect genuine wet road asphalt without flooding, or is it confounded by white painted lane markings, pedestrian crosswalks, or automotive chrome? |
| **`likely_dry_street_stratum`** | 15 | `likely_dry_street` | Is the scene a genuine dry asphalt/concrete roadway or sidewalk, or an unrelated paved surface (commercial parking lot, patio, airport runway)? |
| **`uncertain_stratum`** | 10 | `uncertain` | Can human visual inspection resolve whether ambiguous photographic scenes contain street infrastructure? |
| **`potential_false_negative_stratum`** | 5 | `likely_graphic` | Were these clean roadway images incorrectly rejected by Stage C due to flat overcast skies or uniform asphalt triggering `FLAT_COLOR_OR_CHART_SIGNATURE`? |
| **Total Diagnostic Queue** | **50** | — | — |

### Mandatory Statistical Caveat
This sample is a **targeted, stratified diagnostic queue**, not an unweighted simple random sample:
1. The 20 records selected for `likely_wet_street_stratum` represent the highest specular contrast scores among the 546 machine-flagged candidates. They **must not** be interpreted as an unbiased random estimate of the entire 546-image pool without inverse-propensity reweighting.
2. The 5 potential false negative records were deliberately selected from Stage C rejections having high road grayness ($\ge 0.94$). They do not represent the overall false negative rate across the 2,280 rejected graphics/infographics.
3. Generalization inferences to the broader population of 4,394 Flood10K normal candidates must account for stratum selection probabilities.

---

## 3. Mathematical Evaluation Framework

Once human annotations are recorded via the Phase 3M interface or CLI, the evaluation metrics will be computed using the following formal mathematical definitions:

### 3.1. Street-Scene Relevance of Candidate Pool
The proportion of reviewed candidate images that contain actual street or sidewalk infrastructure:

$$\text{Relevance}_{\text{street}} = \frac{1}{N_{\text{reviewed}}} \sum_{i=1}^{N_{\text{reviewed}}} \mathbb{I}\Big(\text{scene\_type}_i \in \{\text{street}, \text{sidewalk}\}\Big)$$

Where:
- $\mathbb{I}(\cdot)$ is the indicator function.
- $N_{\text{reviewed}}$ is the number of completed human reviews.

### 3.2. Precision of `likely_wet_street`
The proportion of audited images flagged by Phase 3K heuristics as `likely_wet_street` that represent genuine wet roadway asphalt without standing flood water:

$$\text{Precision}_{\text{wet}} = \frac{\sum_{i \in \mathcal{S}_{\text{wet}}} \mathbb{I}\Big(\text{scene\_type}_i \in \{\text{street}, \text{sidewalk}\} \land \text{water\_presence}_i = \text{wet\_surface} \land \text{flood\_evidence}_i = \text{absent}\Big)}{|\mathcal{S}_{\text{wet}}|}$$

Where $\mathcal{S}_{\text{wet}}$ is the set of audited records having $\text{machine\_candidate\_group} = \text{likely\_wet\_street}$.

### 3.3. Precision of `likely_dry_street`
The proportion of audited images flagged as `likely_dry_street` that represent clean, dry roadways or sidewalks without surface water:

$$\text{Precision}_{\text{dry}} = \frac{\sum_{i \in \mathcal{S}_{\text{dry}}} \mathbb{I}\Big(\text{scene\_type}_i \in \{\text{street}, \text{sidewalk}\} \land \text{water\_presence}_i = \text{none}\Big)}{|\mathcal{S}_{\text{dry}}|}$$

Where $\mathcal{S}_{\text{dry}}$ is the set of audited records having $\text{machine\_candidate\_group} = \text{likely\_dry\_street}$.

### 3.4. Human Visual Uncertainty Rate
The proportion of audited images where the human reviewer could not determine scene type or flood status due to severe visual ambiguity, extreme underexposure, or occlusion:

$$\text{Uncertainty}_{\text{human}} = \frac{1}{N_{\text{reviewed}}} \sum_{i=1}^{N_{\text{reviewed}}} \mathbb{I}\Big(\text{human\_verified\_label}_i = \text{uncertain} \lor \text{scene\_type}_i = \text{uncertain}\Big)$$

### 3.5. Agreement Matrix Formulation
Cross-tabulation of machine candidate groups against human verified labels across the 50 diagnostic records:

| Machine Candidate Group | `no_flood` | `water_accumulation` | `flood` | `uncertain` | `not_applicable` | Row Total |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `likely_wet_street` ($n=20$) | $n_{11}$ | $n_{12}$ | $n_{13}$ | $n_{14}$ | $n_{15}$ | 20 |
| `likely_dry_street` ($n=15$) | $n_{21}$ | $n_{22}$ | $n_{23}$ | $n_{24}$ | $n_{25}$ | 15 |
| `uncertain` ($n=10$) | $n_{31}$ | $n_{32}$ | $n_{33}$ | $n_{34}$ | $n_{35}$ | 10 |
| `likely_graphic` (False Negatives, $n=5$) | $n_{41}$ | $n_{42}$ | $n_{43}$ | $n_{44}$ | $n_{45}$ | 5 |
| **Column Total** | $C_{\text{no\_flood}}$ | $C_{\text{water\_accum}}$ | $C_{\text{flood}}$ | $C_{\text{uncertain}}$ | $C_{\text{n/a}}$ | **50** |

---

## 4. Diagnostic Baseline & Heuristic Hypotheses

Based on the preliminary findings of Phase 3L, the human audit is designed to test three core operational hypotheses:

1. **Specular Confounding Hypothesis:**
   The `lower_specular_ratio` metric ($L^* > 90$ with high local contrast in the lower $40\%$ of the image) is predominantly triggered by white painted road stripes, pedestrian zebra crossings, and bright automotive reflections rather than surface water. We hypothesize that true wet-street precision among the 20 audited samples will be $< 10\%$.
2. **Road Grayness Robustness Hypothesis:**
   The `road_grayness_ratio` metric ($a^*, b^* \in [-6, 6]$ in lower image region) reliably identifies asphalt and paved surfaces, but lacks discrimination between street corridors and large commercial parking lots or pedestrian plazas.
3. **Stage C Flat-Color False Negative Boundary:**
   Images with large expanses of uniform overcast sky or featureless wet asphalt risk exceeding the Stage C flat-color threshold ($> 30\%$ identical palette bins), causing premature rejection of valid roadway scenes.

---

## 5. Review Execution & Operational Guide

The review interface is fully configured and ready for human audit execution:

### Option A: Interactive Web Interface (Recommended)
1. Launch the server outside the sandbox:
   ```powershell
   python datasets/processed/ground_level/flood10k/phase3m/review_interface/server.py --port 8089
   ```
2. Open a browser to `http://127.0.0.1:8089/`.
3. Enter your **Reviewer ID** in the top navigation bar.
4. Review each image across the 5 structured criteria (`scene_type`, `water_presence`, `flood_evidence`, `human_verified_label`, `confidence`).
5. Click **Save Annotation & Next** (or press `Enter`) to record the review. Annotations are saved incrementally to disk.

### Option B: Terminal Command-Line Interface (CLI)
1. Inspect review status:
   ```powershell
   python datasets/processed/ground_level/flood10k/phase3m/review_interface/cli.py status
   ```
2. Submit a review for a specific sample:
   ```powershell
   python datasets/processed/ground_level/flood10k/phase3m/review_interface/cli.py review AUDIT_50_01 `
     --reviewer-id "annotator_01" `
     --scene-type street `
     --water-presence none `
     --flood-evidence absent `
     --label no_flood `
     --confidence high `
     --notes "Dry asphalt road; white zebra crossing caused specular trigger."
   ```
3. Re-compute post-review evaluation metrics:
   ```powershell
   python datasets/processed/ground_level/flood10k/phase3m/review_interface/cli.py metrics
   ```

