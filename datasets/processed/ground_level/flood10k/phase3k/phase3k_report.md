# CLIMORA Phase 3K — Automated Negative Dataset Filtering Report

## 1. Executive Summary & Scope

### 1.1 Objective and Background
This report documents the design, implementation, and empirical results of **CLIMORA Phase 3K: Automated Negative Dataset Filtering**. 

In Phase 3J, a 400-sample human annotation pilot demonstrated that the 4,394 candidate normal images from Flood10K are severely contaminated with non-street imagery: **55.25%** were graphics, screenshots, and German hydrological forecast maps (`Hochwasserlage...`), **14.00%** were object macros and portraits, and **7.75%** were interior rooms. Genuine dry street scenes comprised only **10.25%**, and wet streets without standing water comprised **0.75%**.

Manually inspecting all 4,394 candidates would require extensive human labor to review predominantly irrelevant noise. The objective of Phase 3K is to implement an **auditable, deterministic, multi-stage automated filtering pipeline** to triage the 4,394 normal candidates into:
1. A **filtered-out pool** of corrupted files, exact/perceptual duplicates, flat-color graphics, infographics, memes, extreme aspect ratios, and interior/irrelevant scenes ($2,976$ records, $67.73\%$).
2. A focused **proposed candidate pool** of potentially viable street-level negatives ($1,418$ records, $32.27\%$) prioritized for downstream human curation.

### 1.2 Governance and Scientific Integrity Principles
- **Machine-Generated Heuristics Are Not Semantic Ground Truth:** All assigned groups (`likely_dry_street`, `likely_wet_street`, `likely_other_outdoor`, `likely_graphic`, etc.) are machine-generated candidate triage labels. They are **not** human-verified annotations.
- **No Automatic Promotion to Clean Negative Sets:** Surviving candidates are **not** declared "no_flood" or production-ready without subsequent human verification.
- **Traceability and Zero Silent Drops:** Exactly 4,394 records were ingested, and exactly 4,394 records are accounted for in `filtering_manifest.csv` and `quality_metrics.csv`. Original labels (`normal`) and metadata remain untouched.
- **Baseline Freeze:** Zero model training, fine-tuning, or inference was performed.

---

## 2. Filtering Methodology & Thresholds

The pipeline executes five sequential stages:

```
[4,394 Candidate Normal Images in Flood10k.zip]
                       │
                       ▼
┌─────────────────────────────────────────────────────────┐
│ Stage A: File Integrity & Decodability Verification     │
│   • Pillow decodability test (corrupted/truncated)      │
│   • Min dimension ≥ 100px and total pixels ≥ 20,000     │
│   • File size ≥ 2,048 bytes; Aspect ratio 0.26 to 3.8   │
└──────────────────────────┬──────────────────────────────┘
                           │ (4,141 Passed / 253 Rejected)
                           ▼
┌─────────────────────────────────────────────────────────┐
│ Stage B: Exact & Perceptual Duplicate Detection         │
│   • Exact SHA-256 collision grouping                    │
│   • 64-bit dHash (difference hash) Hamming dist ≤ 2     │
│   • 1 canonical primary per cluster; twins to DUPLICATE │
└──────────────────────────┬──────────────────────────────┘
                           │ (3,698 Primary / 443 Duplicates)
                           ▼
┌─────────────────────────────────────────────────────────┐
│ Stage C: Deterministic Visual Quality Indicators        │
│   • Laplacian variance (sharpness / blur)               │
│   • Mean brightness & contrast std                      │
│   • Color Shannon entropy (4096 bins) & flat-color prop │
│   • White background fraction & thumbnail color count   │
│   • Lower-frame road grayness & specular reflectance    │
│   • Upper-frame sky ratio & vegetation green dominance  │
└──────────────────────────┬──────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────┐
│ Stage D: Candidate Relevance Grouping                   │
│   • likely_graphic (flat color / charts / maps / memes) │
│   • likely_dry_street (roadway asphalt signature)       │
│   • likely_wet_street (specular wet roadway indicator)  │
│   • likely_other_outdoor (vegetation / open landscape)  │
│   • likely_indoor / likely_irrelevant / uncertain       │
└──────────────────────────┬──────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────┐
│ Stage E: Source Prioritization                          │
│   1. twitter_hash_id (Rank 1, 47.0% yield)              │
│   2. other_normal (Rank 2, 46.1% yield)                 │
│   3. google_scrape_lma (Rank 3, 31.8% yield)            │
│   4. google_scrape_images (Rank 4, 21.7% yield)         │
└─────────────────────────────────────────────────────────┘
```

### Heuristic Definitions & Thresholds

1. **Stage A Thresholds:**
   - Decodable: Must successfully decompress into RGB PIL Image.
   - Minimum dimensions: $\min(W, H) \ge 100\text{ px}$, $W \times H \ge 20,000\text{ px}$.
   - Aspect ratio: $0.26 \le W / H \le 3.8$.
   - Minimum file size: $\ge 2,048\text{ bytes}$.
2. **Stage B Thresholds:**
   - Exact duplicates: Identical SHA-256 hash.
   - Perceptual duplicates: 64-bit horizontal difference hash (`dHash`) with Hamming distance $\le 2$. Canonical selection: lowest alphanumeric `sample_id`.
3. **Stage C & D Grouping Rules:**
   - `quality_rejected`: Fails Stage A, or extreme blur (Laplacian variance $< 15.0$), extreme underexposure (mean brightness $< 18.0$), or extreme flat color ($> 95\%$ in top 3 colors).
   - `duplicate`: Non-primary duplicate identified in Stage B.
   - `likely_graphic`:
     - White background proportion $> 30\%$, OR
     - Top 1 color proportion $> 35\%$, OR
     - Top 3 color proportion $> 50\%$, OR
     - Color Shannon entropy $< 4.5\text{ bits}$, OR
     - Unique colors on $64 \times 64$ thumbnail $< 500$, OR
     - White proportion $> 15\%$ AND top 3 proportion $> 35\%$ AND entropy $< 5.2$.
   - `likely_wet_street`:
     - Passed Stage A & B; not a graphic.
     - Lower road grayness $\ge 0.20$ AND lower specular ratio $\ge 0.05$ AND lower contrast $\ge 45.0$ AND vegetation ratio $< 0.10$.
   - `likely_dry_street`:
     - Passed Stage A & B; not a graphic.
     - Lower road grayness $\ge 0.22$ AND color entropy $\ge 5.0$ AND thumbnail unique colors $\ge 800$ AND $0.50 \le W/H \le 2.4$ AND vegetation ratio $< 0.30$.
   - `likely_other_outdoor`:
     - Vegetation ratio $\ge 0.20$, OR sky ratio $\ge 0.30$ with lower road grayness $< 0.15$.
   - `likely_indoor`:
     - Warm indoor color balance ratio $\ge 0.25$ AND sky ratio $< 0.05$ AND lower road grayness $< 0.15$ AND entropy $\ge 5.0$.
   - `likely_irrelevant`:
     - High mean saturation $> 0.55$, OR low entropy $< 5.0$ with thumbnail unique colors $< 1000$.
   - `uncertain`:
     - Surviving photographic images with ambiguous or mixed spatial cues.

---

## 3. Total Candidate Counts After Each Stage

### 3.1 Funnel Accounting

| Pipeline Stage | Input Records | Passed / Primary | Filtered Out / Rejected | Stage Pass Rate | Cumulative Retained |
|:---|:---:|:---:|:---:|:---:|:---:|
| **Initial Candidates** | **4,394** | 4,394 | 0 | 100.00% | 4,394 (100.00%) |
| **Stage A: File Integrity** | 4,394 | 4,141 | 253 | 94.24% | 4,141 (94.24%) |
| **Stage B: Duplicate Detection** | 4,141 | 3,698 | 443 | 89.30% | 3,698 (84.16%) |
| **Stage C & D: Relevance Triage** | 3,698 | 1,418 | 2,280 | 38.34% | **1,418 (32.27%)** |
| **Final Proposed Candidate Pool** | — | **1,418** | — | — | **1,418 (32.27%)** |
| **Total Filtered Out Pool** | — | — | **2,976** | — | **2,976 (67.73%)** |

### 3.2 Breakdown of Filtered-Out Records (N = 2,976)

| Filter Reason / Group | Count | Percentage of All Candidates | Description |
|:---|:---:|:---:|:---|
| `likely_graphic` | **1,568** | 35.69% | Digital graphics, memes, charts, infographics, weather maps, text screenshots |
| `likely_other_outdoor` | **526** | 11.97% | Natural vegetation, wheat fields, forests, mountains, beaches, sky vistas |
| `duplicate` | **443** | 10.08% | Exact SHA-256 duplicates (24) or near-perceptual dHash duplicates (419) |
| `quality_rejected` | **310** | 7.06% | Fails Stage A (253) or Stage C extreme blur / underexposure / flat color (57) |
| `likely_indoor` | **71** | 1.62% | Interior living rooms, kitchens, classrooms, laundromats, offices |
| `likely_irrelevant` | **58** | 1.32% | Extreme saturation macros, isolated non-photographic objects |
| **Total Filtered Out** | **2,976** | **67.73%** | Triage pool excluded from proposed street negative pool |

### 3.3 Composition of Proposed Candidate Pool (N = 1,418)

| Machine Candidate Group | Count | Percentage of All Candidates | Percentage of Candidate Pool | Downstream Action |
|:---|:---:|:---:|:---:|:---|
| `likely_wet_street` | **546** | 12.43% | 38.50% | High-priority manual review for hard negative verification |
| `likely_dry_street` | **531** | 12.08% | 37.45% | Standard manual review for dry roadway negative curation |
| `uncertain` | **341** | 7.76% | 24.05% | Secondary manual inspection for ambiguous / borderline scenes |
| **Total Proposed Pool** | **1,418** | **32.27%** | **100.00%** | **Ready for prioritized human review** |

---

## 4. Source-Wise Candidate Distribution

The source-wise breakdown demonstrates strong alignment with the empirical findings of Phase 3J:

| Source Stream | Initial Candidates | Proposed Pool | Filtered Out | Candidate Pool Yield | Priority Rank |
|:---|:---:|:---:|:---:|:---:|:---:|
| `twitter_hash_id` | 319 | **150** | 169 | **47.02%** | **Rank 1** |
| `other_normal` | 373 | **172** | 201 | **46.11%** | **Rank 2** |
| `google_scrape_lma` | 2,886 | **919** | 1,967 | **31.84%** | **Rank 3** |
| `google_scrape_images` | 816 | **177** | 639 | **21.69%** | **Rank 4** |
| **Total** | **4,394** | **1,418** | **2,976** | **32.27%** | — |

### Detailed Cross-Tabulation: Stream vs. Machine Candidate Group

| Candidate Group | `twitter_hash_id` | `other_normal` | `google_scrape_lma` | `google_scrape_images` | Total |
|:---|:---:|:---:|:---:|:---:|:---:|
| `likely_graphic` | 70 (21.9%) | 74 (19.8%) | 1,123 (38.9%) | 301 (36.9%) | **1,568** |
| `likely_wet_street` | 40 (12.5%) | 59 (15.8%) | 393 (13.6%) | 54 (6.6%) | **546** |
| `likely_dry_street` | 87 (27.3%) | 88 (23.6%) | 286 (9.9%) | 70 (8.6%) | **531** |
| `likely_other_outdoor` | 49 (15.4%) | 57 (15.3%) | 288 (10.0%) | 132 (16.2%) | **526** |
| `duplicate` | 27 (8.5%) | 31 (8.3%) | 316 (10.9%) | 69 (8.5%) | **443** |
| `uncertain` | 23 (7.2%) | 25 (6.7%) | 240 (8.3%) | 53 (6.5%) | **341** |
| `quality_rejected` | 11 (3.4%) | 33 (8.8%) | 161 (5.6%) | 105 (12.9%) | **310** |
| `likely_indoor` | 7 (2.2%) | 4 (1.1%) | 42 (1.5%) | 18 (2.2%) | **71** |
| `likely_irrelevant` | 5 (1.6%) | 2 (0.5%) | 37 (1.3%) | 14 (1.7%) | **58** |
| **Total Stream Count** | **319** | **373** | **2,886** | **816** | **4,394** |

---

## 5. Duplicate Detection Statistics

Stage B identified duplicate clusters among the candidate normal images:

- **Total Duplicate Instances Excluded:** **443** images ($10.08\%$ of all candidates).
- **Exact SHA-256 Duplicates:** **24** images (exact bit-for-bit duplicate files sharing identical SHA-256).
- **Perceptual Near-Duplicates:** **419** images (Hamming distance $\le 2$ on 64-bit difference hash).
- **Duplicate Clusters:** 386 unique multi-image clusters recorded in [`duplicate_groups.csv`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3k/duplicate_groups.csv).
- **Canonical Preservation:** Exactly 1 primary image was preserved per duplicate cluster in the candidate evaluation stream; all duplicate twins were routed to `duplicate` and excluded from the proposed candidate pool. No duplicate is represented as an independent sample in the proposed candidate pool.

---

## 6. Quality Metric Distributions

Summary statistics computed across all valid images ($N = 4,141$) in [`quality_metrics.csv`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3k/quality_metrics.csv):

| Metric | Mean | Std | Min | 25th %ile | Median | 75th %ile | Max | Unit / Description |
|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---|
| `laplacian_variance` | 3,511.68 | 3,421.15 | 0.00 | 1,184.70 | 2,650.18 | 4,920.33 | 32,845.10 | Sharpness / Edge focus score |
| `brightness_mean` | 145.85 | 49.32 | 0.00 | 105.17 | 141.54 | 189.78 | 255.00 | Mean grayscale intensity (0-255) |
| `contrast_std` | 60.33 | 16.84 | 0.00 | 48.38 | 60.00 | 72.13 | 127.42 | Luminance standard deviation |
| `color_entropy` | 5.09 | 1.85 | 0.00 | 3.59 | 5.47 | 6.61 | 9.42 | Shannon entropy (4,096 bins) |
| `top3_color_prop` | 0.43 | 0.26 | 0.02 | 0.20 | 0.36 | 0.65 | 1.00 | Dominant 3 color bin fraction |
| `white_prop` | 0.20 | 0.26 | 0.00 | 0.00 | 0.05 | 0.34 | 1.00 | Fraction of pixels with $R,G,B > 235$ |
| `unique_colors_thumb` | 2,427.08 | 1,182.41 | 1.00 | 1,481.00 | 2,652.50 | 3,482.75 | 4,096.00 | Unique colors in $64 \times 64$ grid |

---

## 7. Limitations & False-Positive / False-Negative Risks

1. **Heuristic Nature of Automated Triage:**
   - The visual indicators rely on deterministic spatial, textural, and color statistics. They are **not** semantic deep-learning features.
   - *False-Positive Risk in Candidate Pool:* Some non-street scenes (e.g., parking lots next to buildings, concrete patios, or gravel construction yards) have low-saturation pavement signatures and may land in `likely_dry_street`.
   - *False-Negative Risk in Filtered Pool:* A small percentage of authentic street scenes with unusual lighting (e.g., foggy whiteout, high-contrast night glare, or heavy vehicle occlusion) may have been triaged into `likely_graphic` or `likely_other_outdoor`.
2. **Scarcity of True Wet Streets:**
   - In the pilot, wet streets without standing water accounted for only $0.75\%$ ($3 / 400$).
   - The automated rule for `likely_wet_street` identified 546 candidates based on specular reflectance cues on dark ground. However, pilot validation shows that dry asphalt with white painted road markings or car chrome headlights can also trigger specular contrast. Therefore, **all 546 `likely_wet_street` candidates must be manually verified** before being ingested as ground-truth hard negatives.
3. **Operational Recommendation:**
   - The proposed candidate pool ($1,418$ images) represents a **$67.73\%$ reduction in manual review workload**. Curators only need to inspect $1,418$ pre-sorted candidates rather than all $4,394$ raw candidates.

---

## 8. Determinism and Integrity Test Results

The pipeline was validated against strict reproducibility criteria ([`validation_report.json`](file:///d:/Climate_Witness_Rev2/datasets/processed/ground_level/flood10k/phase3k/validation_report.json)):

- **Accountability:** Exactly 4,394 of 4,394 candidate records are present in `filtering_manifest.csv` and `quality_metrics.csv` ($0$ dropped).
- **Duplicate Consistency:** No duplicate image is represented in the proposed candidate pool ($100\%$ of candidate pool samples are canonical primaries or singletons).
- **Label Integrity:** Original Flood10K labels remain strictly `"normal"` across all records.
- **Licensing Integrity:** Every record preserves `licensing_restriction: "UNVERIFIED_THIRD_PARTY_RIGHTS"` and `commercial_cleared: "False"`.
- **Determinism:** All feature extraction algorithms (dHash, Laplacian variance, color entropy) operate on fixed downsampled grids with zero stochastic operations. Re-running the pipeline yields byte-identical outputs.

---

## 9. Protected Asset Checksum Verification

All protected baseline assets, splits, and prior phase artifacts were verified bit-for-bit:

| Protected Asset | File Path | Verified SHA-256 Checksum | Status |
|:---|:---|:---|:---:|
| Frozen Baseline Checkpoint | `ml_service/experiments/ground_level_classifier/baseline_v1/best_model.pth` | `bb5c65dd2c25d687526301aa79eb6f34ded5ffc30a47e9dcdfebcb60ffed1124` | **MATCH** |
| AlleyFloodNet Train Split | `datasets/processed/ground_level/alleyfloodnet/splits/train.csv` | `f0b0ee073df8a9fda279d6dc663c2c5b014743682df100e55b0f0ca54d73da2e` | **MATCH** |
| AlleyFloodNet Val Split | `datasets/processed/ground_level/alleyfloodnet/splits/validation.csv` | `34c6d0ab0036e246b1d54d9bbd0644f24b27f12c616bf3a8e9553043ec0dff90` | **MATCH** |
| AlleyFloodNet Test Split | `datasets/processed/ground_level/alleyfloodnet/splits/test.csv` | `93465398e293b172a14a184abb4deb86f6218a77fc0b14daa447d8dab4489d06` | **MATCH** |
| Flood10K Candidate Manifest | `datasets/processed/ground_level/flood10k/candidate_manifest.csv` | `cbe1229c5d08359e0868a4b94ec31f0d95bbb4512fc708029714f3820f7f96f5` | **MATCH** |
| Flood10K Exclusion Manifest | `datasets/processed/ground_level/flood10k/exclusion_manifest.csv` | `567de7d59caff093ff1df6debfb17311387a2577c34410d65c527077d6a377a2` | **MATCH** |
| Negative Review Manifest | `datasets/annotations/flood10k_negative_review/negative_review_manifest.csv` | `b42f0a7fe7f9a380f78ea470297397c7f91d198c53d9e6ce51698a3f8736b0d1` | **MATCH** |
| Phase 3J Pilot Manifest | `datasets/annotations/flood10k_negative_review/phase3j_pilot/pilot_manifest.csv` | `00ef4f93ea4279f5b499e148830b8de083708380bc684ff7493a544270df5f6c` | **MATCH** |
| Phase 3J Pilot Annotations | `datasets/annotations/flood10k_negative_review/phase3j_pilot/pilot_annotations.json` | `259520bc40330ead07ad7a61cdcf327f48a919013bb37c2f15905733d92aac68` | **MATCH** |

### Phase 3K Deliverables Checksums

| Deliverable Asset | Location | SHA-256 Checksum |
|:---|:---|:---|
| Filtering Manifest | `datasets/processed/ground_level/flood10k/phase3k/filtering_manifest.csv` | `19542d208f4565de0a8016e93aa335f9aa76d3db6d0228f8c74ecdad3694a6f5` |
| Duplicate Groups CSV | `datasets/processed/ground_level/flood10k/phase3k/duplicate_groups.csv` | `e0bd7d72a6abb3c3760a6f6c7e2159edd4144807f32211d0841e548f591ab571` |
| Quality Metrics CSV | `datasets/processed/ground_level/flood10k/phase3k/quality_metrics.csv` | `fe6d648e01a09b6c74a031d0308819a2cead4a116ea66b813b15400a277b88f2` |
| Candidate Summary JSON | `datasets/processed/ground_level/flood10k/phase3k/candidate_summary.json` | `bc415a57d4aff2994a7618ef0acd355b38ffdd29cbf3441fffc6b7e88d9d4ec5` |
| Validation Report JSON | `datasets/processed/ground_level/flood10k/phase3k/validation_report.json` | `71fca4ebaf8a969da9c05708d4acc62faba2d4b23a322ab40945f7ca6d439802` |

---

## 10. Recommendations for Next Phase (Phase 3L)

1. **Human Review of the Prioritized Candidate Pool (N = 1,418):**
   - Import `filtering_manifest.csv` into the Phase 3I human review tool.
   - Curators can review the candidates in order of source priority (Rank 1: `twitter_hash_id` $\rightarrow$ Rank 2: `other_normal` $\rightarrow$ Rank 3: `google_scrape_lma` $\rightarrow$ Rank 4: `google_scrape_images`).
2. **Focused Audit of `likely_wet_street` (546 candidates):**
   - Manually verify each candidate flagged as `likely_wet_street` to isolate genuine post-rain wet asphalt without standing flood water into a designated challenge evaluation benchmark.
3. **Quarantine the Filtered-Out Pool (2,976 records):**
   - Archive the 2,976 filtered-out images as permanent exclusions so they are never incorporated into classifier training.
4. **Onboard External Permissive Wet-Road Imagery:**
   - Because Flood10K yielded very few confirmed wet street scenes in Phase 3J, supplement the curated negative pool with openly licensed civic road datasets (e.g., Cityscapes or Mapillary) to achieve balanced representation of wet roadways.

