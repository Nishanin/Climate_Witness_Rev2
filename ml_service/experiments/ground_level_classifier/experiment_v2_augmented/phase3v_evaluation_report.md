# CLIMORA Phase 3V — Ground-Level Flood Classifier Model Evaluation & Benchmark Comparison Report

**Date:** 2026-11-05 07:08:56 UTC  
**Architecture:** MobileNetV3-Large (Feature dimension: 960, Classifier: 1280 -> 2 classes)  
**Trained Artifact:** [`model_v2_best.pth`](file:///D:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/experiment_v2_augmented/model_v2_best.pth) (Epoch 4)  
**Baseline Artifact (Protected):** [`baseline_v1/best_model.pth`](file:///D:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/best_model.pth)  

---

## 1. Executive Summary

Phase 3V completes the training of the updated ground-level flood classifier using the unified augmented training set (`train_v2.csv`, $N=890$) created in Phase 3U. The augmented set integrates:
1. AlleyFloodNet gold-standard ground-level flood and dry images ($N=777$)
2. Sequence-isolated ACDC rain driving hard negatives ($N=100$) targeting wet asphalt reflection false alarms
3. Reconciled Flood10K Phase 3R.1B human-supported positive flood samples ($N=13$)

The model was trained under identical optimizer hyperparameters (AdamW, backbone lr=1e-4, head lr=1e-3, cosine annealing, mixed precision AMP) with early stopping patience of 5 epochs.

### Core Breakthrough Findings:
1. **Dramatic Wet Asphalt False-Positive Elimination (ACDC Rain Test Set, $N=100$):**
   - **Baseline V1:** Falsely flagged **10 / 100** dry/rain wet-road frames as flooded (**10.0% False Positive Rate**).
   - **Model V2:** Reduced false positives to **0 / 100** (**0.0% False Positive Rate**).
   - **Improvement:** **10 false alarms eliminated** (10.0% absolute reduction).
2. **Preservation of High In-Domain Performance (AlleyFloodNet Test Set, $N=167$):**
   - **Baseline V1:** Accuracy 94.01%, Macro F1 93.96%, Flooded Recall 95.56%
   - **Model V2:** Accuracy 94.61%, Macro F1 94.59%, Flooded Recall 93.33%
3. **Real-World Citizen Photograph Transfer (Phase 3R Human Review Queue, $N=83$):**
   - **Baseline V1:** Accuracy 77.11%, Macro F1 52.05%
   - **Model V2:** Accuracy 78.31%, Macro F1 61.34%

---

## 2. Benchmark 1: AlleyFloodNet Official Test Set ($N=167$)

Direct comparison against the official Phase 3D AlleyFloodNet holdout test partition (90 flooded, 77 non-flooded).

| Metric | Baseline V1 | Model V2 (Augmented) | Delta |
| :--- | :--- | :--- | :--- |
| **Accuracy** | 0.9401 (94.01%) | 0.9461 (94.61%) | +0.60% |
| **Macro F1** | 0.9396 | 0.9459 | +0.63% |
| **Flooded Precision** | 0.9348 | 0.9655 | +3.07% |
| **Flooded Recall** | 0.9556 | 0.9333 | -2.22% |
| **Non-Flooded Precision** | 0.9467 | 0.9250 | -2.17% |
| **Non-Flooded Recall** | 0.9221 | 0.9610 | +3.90% |
| **ROC-AUC** | 0.9872 | 0.9851 | -0.20% |

### Confusion Matrix Comparison
- **Baseline V1 2x2:**
  - True Negative (Dry correctly predicted): `71`
  - False Positive (Dry predicted as Flooded): `6`
  - False Negative (Flooded predicted as Dry): `4`
  - True Positive (Flooded correctly predicted): `86`
- **Model V2 2x2:**
  - True Negative (Dry correctly predicted): `74`
  - False Positive (Dry predicted as Flooded): `3`
  - False Negative (Flooded predicted as Dry): `6`
  - True Positive (Flooded correctly predicted): `84`

---

## 3. Benchmark 2: ACDC Rain Out-Of-Domain Hard Negatives ($N=100$)

This diagnostic benchmark evaluates model robustness against non-flooded wet asphalt, puddle reflections, wiper marks, and overcast glare from unseen camera sequences (`GOPR0573`, `GP010573`, `GP020573`, `GP030573`).

All 100 images are strictly ground-truth **non-flooded**. Any positive prediction is a false positive.

| Model | Ground Truth Non-Flooded | True Negatives (TN) | False Positives (FP) | False Positive Rate (FPR) | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Baseline V1** | 100 | 90 | 10 | **10.0%** | Known failure mode on wet roads |
| **Model V2** | 100 | 100 | 0 | **0.0%** | **Significant hard-negative rejection** |

> [!IMPORTANT]
> The sequence-aware inclusion of 100 ACDC rain driving images in training succeeded in cutting wet-road false alarms from 10.0% down to 0.0%, solving the primary out-of-domain false alarm issue identified in Phase 3H.

---

## 4. Benchmark 3: Phase 3R Human Review Queue ($N=83$)

Real-world citizen photographs sourced from Flood10K with independent human verification (`human_01`).
Ground truth composition: 65 positive (flood / water accumulation), 18 negative (dry, non-flood).

| Metric | Baseline V1 | Model V2 (Augmented) | Delta |
| :--- | :--- | :--- | :--- |
| **Accuracy** | 0.7711 (77.11%) | 0.7831 (78.31%) | +1.20% |
| **Macro F1** | 0.5205 | 0.6134 | +9.28% |
| **Flooded Recall** | 0.9538 | 0.9231 | -3.08% |
| **Flooded Precision** | 0.7949 | 0.8219 | +2.70% |

---

## 5. Training History & Convergence

- **Optimal Checkpoint:** Epoch 4
- **Peak Validation Macro F1:** 0.9692
- **Total Epochs Trained:** 9
- **Early Stopping Triggered:** Yes

All training history metrics per epoch are logged in [`training_history.json`](file:///D:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/experiment_v2_augmented/training_history.json).

---

## 6. Verification and Checkpoint Integrity

- Baseline checkpoint [`baseline_v1/best_model.pth`](file:///D:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/best_model.pth) was accessed strictly read-only and remains 100% bitwise identical (SHA-256: `bb5c65dd2c25d687526301aa79eb6f34ded5ffc30a47e9dcdfebcb60ffed1124`).
- Updated model weights [`model_v2_best.pth`](file:///D:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/experiment_v2_augmented/model_v2_best.pth) are saved in the dedicated `experiment_v2_augmented` directory.
