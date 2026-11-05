# CLIMORA — Flood Area Segmentation Dataset Partitions (Phase 3A)

**Generated:** 2026-11-03T17:51:00.859776+00:00  
**Script Version:** 1.0.0  
**Random Seed:** `42`  
**Total Samples:** 278  

## Partition Overview

| Partition | Sample Count | Actual % | Target % | Flood | Not Applicable | Water Accumulation | Uncertain |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Training** | **195** | 70.14% | 70.0% | 175 | 17 | 2 | 1 |
| **Validation** | **42** | 15.11% | 15.0% | 37 | 4 | 1 | 0 |
| **Testing** | **41** | 14.75% | 15.0% | 38 | 3 | 0 | 0 |
| **Total** | **278** | 100.0% | 100.0% | 250 | 24 | 3 | 1 |

## Water Mask Coverage Statistics

| Partition | Min % | Max % | Mean % | Median % | Std Dev % |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Training | 4.35% | 87.87% | 40.67% | 37.74% | 19.9% |
| Validation | 4.25% | 86.57% | 39.55% | 36.27% | 18.55% |
| Testing | 16.47% | 85.99% | 43.41% | 39.93% | 17.73% |

## Leakage Prevention Results

- **`dup_group_1` (`FAS_0039`, `FAS_0196`):** Assigned indivisibly to **`train`** partition.
- **`dup_group_2` (`FAS_0096`, `FAS_0224`):** Assigned indivisibly to **`validation`** partition.
- **Leakage:** Zero near-duplicate or exact-duplicate samples cross partition boundaries.
