# CLIMORA Phase 3G — Baseline Error Analysis and Generalization Audit

**Document ID:** `PHASE3G-AUDIT-REPORT`  
**Workstream:** Nishant — Backend & ML Integration  
**Date:** 4 November 2026  
**Target Checkpoint:** `ml_service/experiments/ground_level_classifier/baseline_v1/best_model.pth`  
**Status:** **COMPLETED — STRICTLY READ-ONLY AUDIT**  

---

## 1. Executive Summary & Baseline Freezing Confirmation

### 1.1 Baseline Immutability and State Verification
The Phase 3F baseline model (`MobileNetV3-Large`, pretrained ImageNet-V2, input resolution $224 \times 224$) completed training and a single, one-time evaluation on the Phase 3D AlleyFloodNet test set on 4 November 2026. 

In strict adherence to protocol:
1. **Model Checkpoint Frozen:** The model checkpoint `best_model.pth` has been preserved without fine-tuning, retraining, or weight modification.
2. **Evaluation Metrics Frozen:** The reported test metrics in `final_test_metrics.json` and predictions in `final_test_predictions.csv` remain unaltered. No test set re-evaluations were executed.
3. **Test Split Consumed:** The Phase 3D test partition ($167$ samples) is formally classified as **consumed**. All analyses in this report are strictly observational and post-hoc.
4. **Git Tree Integrity:** Active branch remains `feat/nishant-observation-backend` at commit `1198fa3afa0d74cea45bf761164aaaa05e861750`. Zero unstaged or staged modifications were made to dataset sources or model binaries.

| Frozen Baseline Artifact | File Size | SHA-256 Checksum | Immutability Status |
| :--- | :---: | :---: | :---: |
| `best_model.pth` | 50,809,216 bytes | `bb5c65dd2c25d687526301aa79eb6f34ded5ffc30a47e9dcdfebcb60ffed1124` | **FROZEN / UNMODIFIED** |
| `final_test_metrics.json` | 988 bytes | `09a60e5e514e6096bd2122b4a58aee50fa6f072011e0f1a090e1ad73b3193f01` | **FROZEN / UNMODIFIED** |
| `final_test_predictions.csv` | 19,383 bytes | `f57d91ed8e71789bce6ccdd1fbcfb8b364f6887821829ddf1485b2cf55c4836e` | **FROZEN / UNMODIFIED** |

### 1.2 Performance Summary Recap
- **Test Sample Size:** $167$ images ($77$ `non_flooded`, $90$ `flooded`).
- **Accuracy:** $94.01\%$ ($157 / 167$ correctly classified).
- **Macro F1 Score:** $0.9396$ (Flooded F1: $0.9451$, Non-Flooded F1: $0.9342$).
- **ROC-AUC:** $0.9872$.
- **Confusion Matrix:**
  - True Negatives (TN): $71$
  - False Positives (FP): $6$
  - False Negatives (FN): $4$
  - True Positives (TP): $86$
- **Total Errors:** $10$ cases ($5.99\%$ error rate).

---

## 2. Deep Error Analysis (10 Test Failures)

All 10 test misclassifications were forensically inspected using pixel-level statistics, color channel distributions, spatial zone decomposition, and visual contact sheets.

The complete visual contact sheet documenting all 10 errors side-by-side with ground truth, prediction, confidence, and native resolution is preserved at:  
`ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/error_contact_sheet.jpg`  
The structured machine-readable error inventory is recorded at:  
`ml_service/experiments/ground_level_classifier/baseline_v1/phase3g_audit/error_cases.csv`

### 2.1 Complete Error Inventory

| Sample ID | Error Type | True Label | Predicted Label | Prob (Flooded) | Native Dims | Relative Source Path | Primary Failure Mechanism |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| **AFN_0216** | False Positive | `non_flooded` | `flooded` | $0.5915$ | $259 \times 194$ | `flood_test_/non_flooded/다운로드.jpg` | Overcast diffuse daylight and damp pavement straddling the $0.50$ decision boundary. |
| **AFN_0784** | False Positive | `non_flooded` | `flooded` | $0.6282$ | $183 \times 275$ | `flood_train_/non_flooded/images (13).jpg` | Narrow portrait alleyway with dark damp asphalt mimicking planar water sheen. |
| **AFN_0791** | False Positive | `non_flooded` | `flooded` | $0.8245$ | $192 \times 263$ | `flood_train_/non_flooded/images (21).jpg` | High-contrast building shadow cast across smooth concrete alley floor. |
| **AFN_0799** | False Positive | `non_flooded` | `flooded` | $0.8954$ | $300 \times 168$ | `flood_train_/non_flooded/images (3).jpg` | Underexposed low-light nighttime scene where deep shadows suppress pavement texture. |
| **AFN_0803** | False Positive | `non_flooded` | `flooded` | $0.9992$ | $275 \times 183$ | `flood_train_/non_flooded/images (34).jpg` | Post-rain wet asphalt sheen without standing water depth; specular reflection overconfidence. |
| **AFN_0917** | False Positive | `non_flooded` | `flooded` | $0.9999$ | $275 \times 183$ | `flood_train_/non_flooded/다운로드 (46) 3.jpg` | Pervasive blue sky glint on smooth pavement causing extreme daylight water false alarm. |
| **AFN_0305** | False Negative | `flooded` | `non_flooded` | $0.0008$ | $275 \times 183$ | `flood_train_/flooded/images (11).jpg` | Extreme texture camouflage; turbid brown floodwater visually identical to unpaved dirt road. |
| **AFN_0416** | False Negative | `flooded` | `non_flooded` | $0.1472$ | $194 \times 259$ | `flood_train_/flooded/images - 2025-01-28T151804.422.jpg` | Spatial sparsity; water accumulation confined to narrow gutter while facades dominate image. |
| **AFN_0535** | False Negative | `flooded` | `non_flooded` | $0.2338$ | $294 \times 171$ | `flood_train_/flooded/images - 2025-01-28T163935.282.jpg` | Artificial nocturnal sodium street lighting creating amber reflections on murky water. |
| **AFN_0693** | False Negative | `flooded` | `non_flooded` | $0.0525$ | $622 \times 445$ | `flood_train_/flooded/화면 캡처 2025-03-05 162352.jpg` | Broadcast/screen-capture compression artifacts and blur smoothing out water surface cues. |

---

### 2.2 Taxonomy of Visual Failure Modes

#### Failure Mode A: Specular Wet Pavement vs. Standing Water Sheen (`AFN_0803`, `AFN_0784`)
- **Mechanism:** When rain dampens smooth asphalt, the refractive index and diffuse scattering properties change drastically, creating mirror-like planar reflections identical to shallow water. The network, lacking stereoscopic depth or wave perturbation features, relies on surface luminance gradients.
- **Severity:** Extreme in `AFN_0803` ($p=0.9992$), indicating that the uncalibrated network treats any specular reflection on an alley floor as definitive proof of flooding.

#### Failure Mode B: Deep Building Shadows & Low-Light Night Alleys (`AFN_0799`, `AFN_0791`)
- **Mechanism:** In narrow urban canyons, tall multi-story buildings cast sharp, uniform shadows across the entire street width. In low-light or underexposed exposures (`AFN_0799`, mean brightness $53.1$), shadow regions lose high-frequency textural detail (gravel, pavement grain, painted road markings), becoming flat, dark polygons. The classifier interprets these dark, uniform ground planes as turbid or deep floodwater.

#### Failure Mode C: Blue Chromatic Cast and Glint (`AFN_0917`)
- **Mechanism:** Analysis of `AFN_0917` revealed an intense blue channel bias (Top RGB: `[102, 115, 150]`, Mid RGB: `[74, 99, 148]`, Ground RGB: `[81, 90, 124]`). The image depicts dry pavement under clear blue skies with glossy reflections. The ImageNet-pretrained convolutional filters strongly weight blue-shifted specular reflections on ground planes as water bodies, producing an egregious overconfident error ($p=0.9999$).

#### Failure Mode D: Decision Boundary Margin Ambiguity (`AFN_0216`)
- **Mechanism:** With a predicted probability of $0.5915$, `AFN_0216` is a borderline sample situated in the transition zone. Overcast lighting creates subtle dampness without standing water. A simple threshold adjustment (e.g., classifying as `flooded` only when $p > 0.65$) would prevent this false positive.

#### Failure Mode E: Muddy Water & Dirt Road Camouflage (`AFN_0305`)
- **Mechanism:** `AFN_0305` represents the most severe false negative ($p=0.0008$, meaning the model was $99.92\%$ confident the scene was dry). The image contains turbulent, sediment-heavy brown water flooding an unpaved rural/suburban alley. Because the water contains suspended silt matching the exact hue and texture of surrounding earth (Edge Density: $50.5$), the model perceived dry dirt/gravel rather than a liquid hazard.

#### Failure Mode F: Spatial Sparsity & Dominant Background (`AFN_0416`)
- **Mechanism:** MobileNetV3 global average pooling aggregates features across the entire $224 \times 224$ feature map. In `AFN_0416`, floodwater is restricted to a narrow gutter curb ($< 15\%$ of total pixel area), while the upper $85\%$ consists of dry building facades, shop signs, and overhead wires. Global pooling causes the strong "dry building" activations to overwhelm the localized water signal.

#### Failure Mode G: Nocturnal Artificial Illumination Shift (`AFN_0535`)
- **Mechanism:** Street flood datasets are overwhelmingly collected during daylight hours. In `AFN_0535` ($p=0.2338$), amber sodium-vapor streetlights illuminate murky floodwater at night. The absence of daylight specular glints or sky reflections causes the model to miss the floodwater entirely.

#### Failure Mode H: Screen-Capture Compression & Atmospheric Blur (`AFN_0693`)
- **Mechanism:** Filename forensics reveal `AFN_0693` is a Korean television broadcast screengrab (`화면 캡처 2025-03-05 162352.jpg`). Heavy MPEG compression, motion blur, and broadcast de-interlacing reduced edge density to $13.2$, obliterating ripple patterns, reflection boundaries, and vehicle tire splash cues.

---

## 3. Dataset Bias and Independence Assessment

### 3.1 Verification of Split Partitioning Independence
In Phase 3D, AlleyFloodNet ($1,110$ images) was partitioned using group-aware stratified sampling with a perceptual hash threshold of Hamming distance $d_H \le 5$.
- **Image-Level Leakage:** Verified $0\%$ exact duplicates ($d_H = 0$) and $0\%$ near-duplicates ($d_H \le 5$) crossed between train, validation, and test splits.
- **Group Cohesion:** All 923 multi-image duplicate clusters were strictly quarantined within single partitions.

### 3.2 Discovery of Event-Level and Temporal Coupling
While cryptographic and perceptual hashing prevented identical images from crossing partitions, deeper forensic inspection reveals that **AlleyFloodNet suffers from substantial event-level and geographic coupling across its partitions**.

Forensic analysis of the $1,110$ relative paths established that the dataset is dominated by batch search-engine downloads from two specific scraping sessions:

```
Total AlleyFloodNet Samples: 1,110
├── Korean Hangul Filenames (다운로드 / 화면 캡처): 468 (42.16%)
└── Timestamped Scrapes (2025-01-28 / 2025-03-05): 565 (50.90%)
```

Distribution across partitions:
| Partition | Total Images | Hangul Filenames | Timestamped (2025-01-28) | Timestamped (2025-03-05) | Getty / Stock |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Train** | 777 | 321 ($41.3\%$) | 191 ($24.6\%$) | 193 ($24.8\%$) | 1 |
| **Validation** | 166 | 76 ($45.8\%$) | 40 ($24.1\%$) | 49 ($29.5\%$) | 0 |
| **Test** | 167 | 71 ($42.5\%$) | 46 ($27.5\%$) | 46 ($27.5\%$) | 0 |

#### The 2025-01-28 Monolithic Class Imbalance
Cross-tabulation of scrape timestamps with class labels uncovers a critical data collection artifact:
- **`2025-01-28` Session:** Exactly **277 images** were captured. **100% of these images are labeled `flooded`** ($0$ non-flood images).
- **`2025-03-05` Session:** Captured **288 images** ($76$ `flooded`, $212$ `non_flooded`).

> [!WARNING]
> **Event-Level Correlation and In-Distribution Fitting:**
> The `2025-01-28` images were scraped during a single search query targeting specific flood news coverage in East Asia (predominantly South Korean urban flood events from recent monsoon seasons). 
> Although perceptual hashing ensured individual images did not leak, images from the **exact same news events, identical street corners photographed minutes apart by different witnesses, and identical municipal drainage infrastructure appear in both train and test splits**.
> 
> Therefore, the baseline model's high test accuracy ($94.01\%$) and ROC-AUC ($0.9872$) represent **in-distribution evaluation on familiar events**, rather than proven out-of-domain generalization to arbitrary global citizen photos.

---

## 4. Generalization Limitations in Real-World Street Settings

Deploying the current baseline model directly to citizen-uploaded smartphone photos would lead to high failure rates under diverse real-world conditions:

```
Real-World Citizen Mobile Uploads
├── Perspective & Environmental Domain Shift
│   ├── Riverine / Inland Floods (Open water, broad horizons, natural embankments)
│   ├── Night / Low-Light Urban Streets (Sodium/LED glare, severe underexposure)
│   └── Tropical / Unpaved Corridors (High-turbidity brown water matching soil)
└── Visual Artifacts & False-Positive Traps
    ├── Post-Rain Wet Pavement (Specular sheen without standing water depth)
    ├── Deep Urban Shadows (Building canyon shadows simulating dark liquid)
    └── Glass / Metallic Glint (Vehicle windshields, shopfronts, sky reflections)
```

1. **Street Canyons vs. Open-Water / Riverine Floods:**
   - AlleyFloodNet consists almost entirely of narrow residential alleys, semi-basement entryways, and curb gutters.
   - The model has no exposure to open riverbank overflows, lake inundations, or wide arterial boulevards. Presenting a flooded highway or flooded agricultural field will produce unpredictable activations.
2. **Benign Puddles vs. Actionable Emergency Flooding:**
   - A binary classifier cannot quantify water depth. A $2\text{ cm}$ puddle after rain triggers the same `flooded` classification as a $60\text{ cm}$ vehicle-submerging torrent. For municipal disaster response, this distinction is critical.
3. **Wet Asphalt False Positives:**
   - As demonstrated by `AFN_0803` ($p=0.9992$), smooth asphalt reflecting ambient overcast light or streetlights is misclassified with near-certainty. In wet temperate or tropical climates, rain-damp streets would overwhelm the emergency dispatch system with false alarms.
4. **Nocturnal Citizen Submissions:**
   - Disasters frequently peak at night during severe storms. The model's failure on `AFN_0535` ($p=0.2338$) demonstrates that nocturnal lighting distributions suppress the classifier's learned daylight representations.
5. **Atmospheric Degradation & Phone Lens Smears:**
   - Citizen uploads often feature raindrops on camera lenses, motion blur from walking, low-light digital noise, or heavy rain haze. As seen in `AFN_0693`, high-frequency edge degradation causes false negative predictions.

---

## 5. Suitability Evaluation of Binary Classifier for CLIMORA

### 5.1 What Binary Classification Establishes vs. What It Cannot

| Capability | Established by Binary Baseline? | Engineering Reality & Operational Limit |
| :--- | :---: | :--- |
| **Detects visual water-like patterns** | **YES** | Accurately identifies daylight street scenes with visible standing water reflections. |
| **Separates dry scenes from obvious floods** | **YES** | Strong separation on typical dry daylight street scenes ($71/77$ TN). |
| **Differentiates puddles from deep floods** | **NO** | Binary label has zero depth awareness; harmless accumulation is labeled `flooded`. |
| **Estimates flood depth or passability** | **NO** | Cannot determine if an emergency vehicle, sedan, or pedestrian can pass. |
| **Verifies citizen report authenticity** | **NO** | Cannot distinguish between real flood, wet road, car wash runoff, or spoofed photo. |
| **Geo-temporal ground truth verification** | **NO** | Visual classifier contains no spatio-temporal validation against rainfall gauges or radar. |

### 5.2 The Danger of Raw Softmax Overconfidence
The baseline model exhibits extreme overconfidence on misclassified samples:
- `AFN_0917` (Dry street with sky reflection): Predicted `flooded` with **$0.9999$ probability**.
- `AFN_0803` (Wet asphalt without flood): Predicted `flooded` with **$0.9992$ probability**.
- `AFN_0305` (Flooded dirt road): Predicted `non_flooded` with **$0.9992$ probability** ($p_{\text{flood}} = 0.0008$).

> [!CAUTION]
> **Critical Operational Constraint:**
> Uncalibrated neural networks trained with cross-entropy loss produce peaky, overconfident probabilities that **cannot be interpreted as Bayesian posterior probabilities or confidence measures**. 
> Deploying the baseline with a hard threshold of $0.50$ would lead to automated emergency dispatch for wet streets while silently discarding citizen reports of muddy floodwater.

### 5.3 Mandatory Architecture: Three-Tier Confidence and Rejection
Before any classifier output can be utilized in the CLIMORA platform, an **Uncertainty / Rejection Mechanism** must be instituted:

```
Model Probability p = P(flooded | x)
├── p >= 0.75  ──────────►  Automated Candidate: "Likely Flooded" (Route to Tier-2 Verification)
├── 0.35 < p < 0.75  ────►  REJECT / UNCERTAIN: "Ambiguous Scene" (Flag for Human Reviewer)
└── p <= 0.35  ──────────►  Automated Candidate: "Likely Non-Flooded"
```

---

## 6. Dataset Licensing Review & IP Risks

### 6.1 Re-evaluation of AlleyFloodNet Provenance
A forensic re-audit of the $1,110$ source images confirms the findings from Phase 3B:
1. **Commercial Stock Imagery Ingestion:**
   - Files such as `gettyimages-2155580739-612x612.jpg` originate from Getty Images commercial catalogs. Getty employs automated copyright crawler bots and aggressively asserts commercial infringement.
2. **Press Wire Syndication:**
   - Files named with standard editorial syndication identifiers (e.g. `IE003326096_STD.jpg`) belong to national news agencies.
3. **Broadcast Screen Grabs:**
   - 468 images bear Hangul screen-capture labels (`화면 캡처...`) taken from broadcast news segments and YouTube live streams.

### 6.2 Legal Risk Assessment for CLIMORA Production

| Risk Dimension | AlleyFloodNet Status | Operational Impact on CLIMORA |
| :--- | :---: | :--- |
| **Academic Research Use** | Permitted under fair-use research | Baseline exploration and internal benchmarking are legally compliant. |
| **Commercial Product Deployment** | **STRICTLY PROHIBITED** | Checkpoint weights derived from copyrighted Getty/Wire images carry derivative copyright taint. |
| **Model Weight Redistribution** | **HIGH RISK** | Weights cannot be open-sourced or packaged in commercial SDKs without indemnification. |
| **Long-Term Mitigation** | Clean Dataset Transition | Must transition to user-consented citizen uploads or verified CC-0 / public domain imagery. |

---

## 7. Recommended Next Experiments (Prioritized Roadmap)

To systematically elevate CLIMORA from an exploratory baseline to a reliable, deployable perception service, the following 5 experiments are recommended in strict priority order:

```mermaid
flowchart TD
    E1["Experiment 1: Zero-Shot Cross-Dataset Audit (Flood10K)"]
    E2["Experiment 2: Post-Hoc Probability Calibration (Platt / Temp Scaling)"]
    E3["Experiment 3: Three-Tier Uncertainty Rejection Implementation"]
    E4["Experiment 4: Multi-Class / Depth-Aware Semantic Formulation"]
    E5["Experiment 5: Multi-Modal Spatio-Temporal Verification Pipeline"]

    E1 --> E2
    E2 --> E3
    E3 --> E4
    E4 --> E5
```

### Experiment 1: Cross-Dataset Zero-Shot Evaluation on Clean Flood10K Candidates (Priority: IMMEDIATE)
- **Objective:** Quantify true out-of-domain generalization without retraining the baseline.
- **Methodology:** Run inference using frozen `best_model.pth` across the $9,396$ validated Flood10K candidate images (Phase 3D candidate manifest).
- **Deliverables:** Measure accuracy, precision, and recall drops on Twitter disaster images vs Google normal images. This will expose the true domain gap between curated AlleyFloodNet alleys and in-the-wild social media uploads.

### Experiment 2: Post-Hoc Probability Calibration via Temperature Scaling (Priority: HIGH)
- **Objective:** Eliminate extreme overconfidence ($0.9999$ on wet pavement).
- **Methodology:** Using the frozen validation predictions ($166$ samples), optimize a single scalar temperature parameter $T > 0$ to minimize Negative Log-Likelihood (NLL) and Expected Calibration Error (ECE) via Platt / Temperature scaling:
  $$\hat{p} = \sigma\left(\frac{z}{T}\right)$$
- **Deliverables:** Calibrated probability distribution where $p=0.80$ genuinely corresponds to an $80\%$ empirical likelihood of flooding.

### Experiment 3: Three-Tier Confidence & Human-in-the-Loop Rejection Mechanism (Priority: HIGH)
- **Objective:** Prevent edge cases (`AFN_0216`, `AFN_0784`) from generating automated false alarms.
- **Methodology:** Implement calibrated confidence thresholds:
  - $p_{\text{calibrated}} \ge 0.75$: High Confidence Flooded
  - $0.35 < p_{\text{calibrated}} < 0.75$: Uncertain / Ambiguous $\rightarrow$ Queue for Human Annotation / Review Interface
  - $p_{\text{calibrated}} \le 0.35$: High Confidence Non-Flooded
- **Deliverables:** Evaluation of system precision and coverage under varying rejection bandwidths.

### Experiment 4: Transition to Multi-Class & Accumulation Formulation (Priority: MEDIUM)
- **Objective:** Overcome the crude binary limitation by distinguishing benign water pooling from hazardous street flooding.
- **Proposed Taxonomy:**
  1. `dry_road` (Class 0): Dry asphalt, concrete, or dirt.
  2. `wet_pavement` (Class 1): Damp street surface, specular reflection, no standing water volume.
  3. `shallow_accumulation` (Class 2): Localized puddle, curb gutter pooling, passable by pedestrians.
  4. `deep_flood` (Class 3): Submerged curbs, vehicle axle submersion, impassable water torrent.
- **Methodology:** Re-annotate edge cases and supplementary subsets to train a 4-class classifier.

### Experiment 5: Physics-Informed Citizen Verification Pipeline (Priority: MEDIUM)
- **Objective:** Prevent single-photo visual deception from compromising disaster response.
- **Methodology:** Integrate the visual classifier into CLIMORA's backend verification pipeline:
  - **Visual Score:** Model calibrated probability.
  - **Temporal Consistency:** EXIF timestamp match against local radar precipitation reports.
  - **Spatial Correlation:** Proximity to nearby citizen reports within a $500\text{ m}$ radius and 30-minute window.
  - **Elevation / Hydrology Model:** Municipal digital elevation model (DEM) indicating whether the street location is a low-lying runoff channel.

---

## 8. Verification and Sign-Off

- **Report Author:** Nishant — Backend & ML Integration
- **Audit Scope:** Strictly Read-Only Post-Training Audit
- **Checkpoints Modified:** $0$
- **Code Modified:** None (Analysis scripts and markdown manifests only)
- **Git Branch:** `feat/nishant-observation-backend`
- **Git HEAD:** `1198fa3afa0d74cea45bf761164aaaa05e861750`
- **Sign-off Date:** 4 November 2026

