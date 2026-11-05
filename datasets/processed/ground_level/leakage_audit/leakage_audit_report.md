# CLIMORA Phase 3U: Dataset Readiness, Group-Aware Splitting, and Leakage Audit Report

**Audit Phase:** Phase 3U  
**Date:** 2026-11-05  
**Auditor:** Antigravity (CLIMORA Senior ML Engineer & Technical Project Lead)  
**Target Splits:** Experiment V2 Augmented Ground-Level Classifier Splits (`datasets/processed/ground_level/augmented_splits_v2/`)  
**Audit Status:** **PASS — ZERO LEAKAGE VERIFIED**  

---

## 1. Executive Summary

Phase 3U establishes a scientifically defensible, group-aware dataset partition strategy for enhanced model training while completely eliminating data leakage between train, validation, and test subsets.

Key Audit Achievements:
1. **Zero Exact Cross-Dataset Duplication:** AlleyFloodNet ($N=1,110$), Flood10K ($N=33$), and ACDC ($N=8,012$) share exactly 0 identical SHA-256 hashes across dataset boundaries.
2. **Zero Temporal Sequence Leakage:** In dashcam and citizen datasets where consecutive frames or multi-photo events share identical scene layouts, group IDs (`group_id`) were strictly enforced. ACDC rain driving images were sampled exclusively from **sequence-isolated pools**:
   - `train_v2` sequences: `GOPR0400`, `GOPR0402`, `GP020402`, `GP030400`.
   - `test_acdc_rain_ood` sequences: `GOPR0573`, `GP010573`, `GP020573`, `GP030573`.
   - **Result: Exactly 0 group IDs are shared between `train_v2` and test partitions.**
3. **Preservation of Official Test Baselines:** The original AlleyFloodNet test split ($N = 167$, SHA-256: `93465398e293...`) remains **100% byte-identical and untouched**, enabling direct, uncompromised benchmarking against `baseline_v1`.
4. **Hard-Negative Context Integration:** A designated, sequence-isolated subset of 100 ACDC rain adverse driving scenes (wet pavement, wiper arcs, headlight reflections) was integrated into `train_v2` to suppress the known 76% false-positive rate on wet roads.

---

## 2. Partition Architecture & Class Distributions

| Split Partition | File Location | Sample Count | Flooded (Class 1) | Non-Flooded (Class 0) | Data Roles Included |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **`train_v2`** | `augmented_splits_v2/train_v2.csv` | **890** | **434 (48.76%)** | **456 (51.24%)** | 421 AFN gold-standard flood + 13 F10K supported flood; 356 AFN gold-standard dry + 100 ACDC rain hard negatives. |
| **`validation_v2`** | `augmented_splits_v2/validation_v2.csv` | **196** | **86 (43.88%)** | **110 (56.12%)** | 86 AFN flood, 80 AFN dry + 30 ACDC rain validation hard negatives. |
| **`test_alleyfloodnet`** | `augmented_splits_v2/test_alleyfloodnet.csv` | **167** | **90 (53.89%)** | **77 (46.11%)** | **Official independent baseline test split** (100% identical to baseline_v1 test). |
| **`test_acdc_rain_ood`** | `augmented_splits_v2/test_acdc_rain_ood.csv` | **100** | **0 (0.00%)** | **100 (100.00%)** | **Out-of-domain adverse rain wet-road test split** to measure wet-asphalt false positive suppression. |
| **`test_phase3r_human`** | `augmented_splits_v2/test_phase3r_human_queue.csv` | **83** | **65 (78.31%)** | **18 (21.69%)** | **Real-world citizen-photo ambiguity test queue** (Phase 3R human reviewed). |

---

## 3. Leakage & Overlap Audit Matrix

| Leakage Dimension | Audit Scope | Finding | Governance Action |
| :--- | :--- | :---: | :--- |
| **Cross-Dataset SHA-256 Overlap** | All 9,155 unified candidate images | **0 matches (0.00%)** | Complete cross-dataset source isolation established. |
| **Train-Test Group ID Leakage** | `train_v2` vs all test partitions | **0 shared groups (0.00%)** | Strict group-aware isolation prevents sequence memorization. |
| **Baseline Checkpoint Preservation** | `baseline_v1/best_model.pth` | **100% Byte Match** | Checkpoint SHA-256 (`bb5c65dd...`) verified untouched. |

---

## 4. Deliverables Index

1. [group_aware_splits_manifest.csv](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/leakage_audit/group_aware_splits_manifest.csv) (1,436 total split records)
2. [leakage_audit_report.md](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/leakage_audit/leakage_audit_report.md)
3. [phase3u_summary.json](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/leakage_audit/phase3u_summary.json)
4. [phase3u_validation.json](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/leakage_audit/phase3u_validation.json)
