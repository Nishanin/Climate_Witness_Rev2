# CLIMORA — Research Datasets, Manifests & Provenance

This directory contains research datasets, manifests, annotation audit ledgers, and split partitions utilized by the CLIMORA computer vision and spatial flood pipeline.

> [!IMPORTANT]
> **Data Storage & GitHub Policy:**  
> Large raw image binaries, video sequences, and heavy archives are excluded from Git via `.gitignore`. Lightweight CSV manifests, JSON summaries, and documentation are tracked in version control for full scientific reproducibility.

---

## 1. Dataset Inventory & Provenance

| Dataset Name | Source / Institution | Role in Pipeline | Sample Count | Licensing Terms |
| :--- | :--- | :--- | :--- | :--- |
| **AlleyFloodNet (AFN)** | Academic Research Benchmark | In-domain ground-level urban flood positive/negative | 1,110 images (841 train, 242 val, 167 test) | Research / Academic |
| **ACDC (Adverse Conditions)** | ETH Zurich Computer Vision Lab | Adverse weather hard negatives (wet roads without flooding) | 8,012 images (1,000 rain wet road utilized for training) | Non-commercial Academic Research only |
| **Flood10K (Curated)** | Curated Social Media / Web | Ground-level flood positive candidate subset | 5,002 initial candidates; 13 provisional positive approved | Research / Fair Use |
| **Flood Area Segmentation (FAS)** | Kaggle / Academic Dataset | Open water segmentation baseline | 278 image-mask pairs | Open Research |
| **NASA GPM IMERG (V07B)** | NASA Earthdata / GSFC | Regional satellite precipitation context (~10km resolution) | 240 half-hourly granules (July 22–26, 2024) | NASA Open Data Policy |

---

## 2. Directory Layout

```
datasets/
├── annotations/            # Human review logs, rubrics, and annotation schemas
│   ├── flood10k_negative_review/
│   └── flood_area_segmentation/
├── manifests/              # Cross-dataset comparison and inspection reports
├── processed/              # Processed manifests, unified eligibility, and split files
│   └── ground_level/
│       ├── acdc/phase3s_audit/       # 8,012 image ACDC audit and integrity records
│       ├── alleyfloodnet/splits/     # AlleyFloodNet train/val/test splits
│       ├── augmented_splits_v2/      # Model V2 augmented training & holdout splits
│       ├── flood10k/                 # Phase 3K-3N candidate curation ledgers
│       ├── phase3r/                  # 83-image human review queue & reconciliation
│       └── unified_eligibility/      # Authoritative Phase 3T unified dataset manifest
└── raw/                    # Raw archive directory (archives excluded from Git)
    └── acdc/archives/      # rgb_anon_trainvaltest.zip, gt_trainval.zip
```

---

## 3. Scientific Disclosures & Limitations

1. **ACDC Academic Non-Commercial License:**  
   Images from ACDC are subject to ETH Zurich's non-commercial research terms. Any commercial deployment of CLIMORA must retrain models using commercially licensed open data.
2. **FAS Open Water Masks vs. Urban Flooding:**  
   Open water masks from the Flood Area Segmentation dataset depict lakes, rivers, and ponds. Water accumulation masks in FAS do **NOT** prove urban flash flooding.
3. **NASA GPM IMERG Spatial Resolution (~10km):**  
   Retrospective satellite precipitation context represents regional ~10km grid units and must not be used to verify street-level flooding.
4. **Benchmark 3 Contamination & Holdout Reality:**  
   The Phase 3R 83-image human review queue contained 13 leaked samples in `train_v2.csv`. The true unseen transfer accuracy is **74.29%** on 70 unseen images.

