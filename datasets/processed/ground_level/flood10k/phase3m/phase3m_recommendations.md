# CLIMORA Phase 3M — Dataset Expansion & Heuristic Recommendations

## 1. Executive Recommendations Summary

Based on the empirical evidence gathered from the completed 50-image human audit in Phase 3M, we present four critical strategic recommendations for CLIMORA's ground-level vision classification pipeline:

1. **Heuristic Pipeline Adjustments:**
   - **Deprecate `lower_specular_ratio`** as a standalone wet-road indicator. Specular contrast on web-scraped imagery is dominated by white painted road stripes, pedestrian crosswalks, automotive chrome, and indoor lighting rather than water films.
   - **Prune the 341 `uncertain` Candidate Pool Images:** In the human audit, $100\%$ ($10/10$) of images in the machine `uncertain` group were non-street noise (`not_applicable`). Retaining them in the candidate pool dilutes review throughput.
   - **Refine Stage C Chart Detection:** Add a spatial gradient / edge-density test before rejecting high-road-grayness images to avoid dropping featureless overcast roadways (as observed in `AUDIT_50_50`).
   - *Protocol Note: In compliance with project guidelines, no heuristic thresholds are modified automatically; these recommendations are documented for Phase 4 dataset engineering.*
2. **Human Annotation Strategy:**
   - **Do NOT Promote Machine Categories Automatically:** Under zero circumstances should machine candidate groups (`likely_wet_street`, `likely_dry_street`) be converted into verified training labels without human visual review or pre-screening with a semantic foundation model.
   - **Deploy Semantic Pre-Filtering (Zero-Shot VLM):** Before presenting images to human annotators, run an open-vocabulary semantic filter (e.g. CLIP / Florence-2 / open-set detector) to confirm the scene depicts an outdoor street/roadway corridor, removing the $>80\%$ macro/indoor/graphic noise.
3. **Hard Negative Dataset Acquisition:**
   - **Flood10K Cannot Supply Wet-Road Hard Negatives:** With zero verified wet-asphalt street scenes found across the 20 highest-specular candidates, Flood10K normal candidates **cannot** solve CLIMORA's acute wet-street hard negative deficit.
   - **Ingest External Specialized Benchmarks:** Ingest the rain split of **ACDC** (1,000 adverse condition wet-road images) and the puddle class of **Mapillary Vistas 2.0** under research/non-commercial licensing.
4. **Viability of the Current Flood10K Candidate Pool:**
   - The current 1,418 candidate pool is **unsuitable for direct training in its raw state**.
   - It possesses moderate utility for dry-road curation (if filtered through semantic street detectors), but must undergo a second stage of automated or human semantic triage before any split integration.

---

## 2. Sampling Limitations & Statistical Boundaries

To ensure scientific integrity and prevent invalid generalization across the project, the following methodological boundaries must be strictly observed:

### 2.1. Targeted Diagnostic Sampling vs. Random Sample
The 50-image queue evaluated in Phase 3M was deliberately constructed using a **targeted, stratified diagnostic design**, not an unweighted simple random sample:
- **`likely_wet_street_stratum` ($n = 20$):** These images were selected from the extreme upper tail of the specular contrast distribution among the 546 candidates. While this design succeeded in demonstrating that extreme specular contrast is dominated by road stripes and indoor glare ($0.0\%$ precision for wet streets), this figure **cannot be interpreted as an unbiased estimate of the entire 546-image pool** without inverse-propensity reweighting.
- **`potential_false_negative_stratum` ($n = 5$):** These images were intentionally selected from Stage C rejections having road grayness $\ge 0.94$. The 1-in-5 false negative rate ($20\%$) applies only to this high-grayness boundary probe, not to the broader pool of 2,280 rejected graphics.
- **Non-Generalizability to Full Dataset:** Error rates, relevance proportions, and precision metrics computed on this 50-image queue **must not be extrapolated to the entire 4,394 Flood10K normal dataset**.

---

## 3. Detailed Heuristic Re-Engineering Roadmap

| Component | Current Implementation | Failure Mode Revealed in Phase 3M | Recommended Action for Phase 4 |
| :--- | :--- | :--- | :--- |
| **Wet Road Heuristic** | `lower_specular_ratio > 0.08` | $0.0\%$ precision on street images; triggered by crosswalks and car chrome | **Deprecate as primary classifier.** Replace with semantic puddle segmentation or external wet-road datasets (ACDC). |
| **Uncertain Pool** | Borderline entropy/contrast retained in candidate pool | $100\%$ ($10/10$) confirmed non-street noise (`not_applicable`) | **Prune entirely.** Move all 341 `uncertain` records from Candidate Pool to Filtered-Out pool. |
| **Stage C Chart Filter** | `flat_color_fraction > 0.30` | Dropped featureless overcast asphalt roadway (`AUDIT_50_50`) | Add edge density check: if Laplacian variance $> 200$ and road grayness $> 0.85$, bypass flat-color filter. |
| **Road Grayness** | CIELAB $|a^*| < 6, |b^*| < 6$ in lower $40\%$ of frame | Matched indoor gray carpets, office desks, and macro object backgrounds | Combine with geometric vanishing point or perspective line detection. |

---

## 4. Multi-Source Negative Dataset Expansion Plan

To construct a robust, production-grade ground-level classifier that distinguishes true street flooding from wet asphalt and ordinary puddles, dataset expansion in Phase 4 must transition to dedicated street-level vision datasets:

```
Proposed Negative Class Composition (Class 0 — Target N = 3,000)
┌─────────────────────────────────────────────────────────────────────────────┐
│ 1. Wet Asphalt Hard Negatives (N = 1,000)                                  │
│    - ACDC Rain Split (CC BY-NC-SA 4.0): ~700 images                         │
│    - nuScenes / BDD100K Rainy Weather Splits: ~300 images                   │
│                                                                             │
│ 2. Ordinary Minor Puddles & Curblines (N = 500)                            │
│    - Mapillary Vistas 2.0 (Puddle Class Masked Frames): ~350 images         │
│    - AlleyFloodNet Non-Flooded Puddles: ~150 images                         │
│                                                                             │
│ 3. Dry Urban Street Corridors (N = 1,000)                                   │
│    - Flood10K Audited Dry Streets (likely_dry_street pool): ~400 images     │
│    - Cityscapes / Mapillary Dry Urban Roadways: ~600 images                 │
│                                                                             │
│ 4. Complex Urban Paved Non-Road Environments (N = 500)                      │
│    - Sidewalks, pedestrian plazas, and parking areas: ~500 images           │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 5. Decision Gate for Candidate Pool Curation

Prior to integrating any images from `datasets/processed/ground_level/flood10k/phase3k/` into Phase 4:

1. **Gate 1 (Pruning):** Permanently remove the 341 `uncertain` records from the proposed pool, reducing candidate count from 1,418 to 1,077.
2. **Gate 2 (Automated Semantic Triage):** Run open-source semantic scene labeling on the remaining 1,077 images (`likely_dry_street`: 531; `likely_wet_street`: 546) using an outdoor street scene classifier (e.g. Places365 or open-clip) to discard indoor, macro, and graphic leakages.
3. **Gate 3 (Human Audit Verification):** Human-verify only the semantically validated street images before admitting them to the training or validation splits.
4. **Gate 4 (Preserve Baseline Assets):** Maintain complete separation from the frozen Phase 3F baseline test split.

