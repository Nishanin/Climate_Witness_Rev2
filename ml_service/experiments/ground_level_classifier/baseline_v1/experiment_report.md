# CLIMORA Phase 3F — Controlled Baseline Training Report (`baseline_v1`)

**Experiment Name:** `baseline_v1`  
**Date:** 2026-11-03 19:30:21 UTC  
**Architecture:** MobileNetV3-Large (`torchvision.models.mobilenet_v3_large`)  
**Pretrained Weights:** ImageNet V2 (`MobileNet_V3_Large_Weights.IMAGENET1K_V2`)  
**Hardware:** NVIDIA GeForce RTX 4050 Laptop GPU (Peak VRAM: 429.65 MB)  
**Total Runtime:** 119.5s (1.99 min)  

---

## 1. Executive Summary

Phase 3F executed the first controlled baseline training experiment for CLIMORA's ground-level binary flood classifier using the group-aware AlleyFloodNet split (Phase 3D).

### Key Findings
1. **Convergence & Generalization:**
   - Training completed in **20 epochs** (Early stopping triggered: **False** with patience 5).
   - Best validation model achieved at **Epoch 17** with **Validation Macro F1: 0.9757**.
2. **One-Time Unbiased Test Evaluation (167 samples):**
   - **Test Accuracy:** **94.01%** (0.9401)
   - **Test Macro F1:** **0.9396**
   - **Test ROC-AUC:** **0.9872**
   - **Per-Class Metrics:**
     - `non_flooded` (Class 0): Precision = **0.9467** | Recall = **0.9221** | F1 = **0.9342** (Support: 77)
     - `flooded` (Class 1): Precision = **0.9348** | Recall = **0.9556** | F1 = **0.9451** (Support: 90)

---

## 2. Training History

| Epoch | Train Loss | Train Acc | Val Loss | Val Acc | Val Macro F1 | Val ROC-AUC | Time |
|---|---|---|---|---|---|---|---|
| 01 | 0.3731 | 83.27% | 0.1620 | 92.77% | 0.9275 | 0.9887 | 6.4s |
| 02 | 0.1125 | 96.01% | 0.1569 | 94.58% | 0.9455 | 0.9921 | 5.0s |
| 03 | 0.0821 | 96.78% | 0.1604 | 93.98% | 0.9396 | 0.9925 | 5.3s |
| 04 | 0.0425 | 98.58% | 0.2637 | 96.39% | 0.9634 | 0.9871 | 5.7s |
| 05 | 0.0436 | 98.46% | 0.1711 | 95.18% | 0.9515 | 0.9928 | 5.4s |
| 06 | 0.0381 | 98.84% | 0.2120 | 95.18% | 0.9512 | 0.9903 | 5.4s |
| 07 | 0.0406 | 98.97% | 0.1550 | 96.99% | 0.9696 | 0.9915 | 4.9s |
| 08 | 0.0157 | 99.74% | 0.2326 | 94.58% | 0.9451 | 0.9864 | 5.4s |
| 09 | 0.0131 | 99.61% | 0.1930 | 95.78% | 0.9576 | 0.9906 | 5.2s |
| 10 | 0.0251 | 98.97% | 0.1959 | 96.39% | 0.9634 | 0.9880 | 5.3s |
| 11 | 0.0086 | 99.74% | 0.1602 | 95.18% | 0.9515 | 0.9925 | 5.8s |
| 12 | 0.0255 | 99.36% | 0.1457 | 96.99% | 0.9697 | 0.9937 | 5.8s |
| 13 | 0.0141 | 99.49% | 0.1590 | 93.98% | 0.9396 | 0.9946 | 5.9s |
| 14 | 0.0053 | 100.00% | 0.1429 | 95.78% | 0.9576 | 0.9944 | 5.7s |
| 15 | 0.0044 | 99.74% | 0.1468 | 96.39% | 0.9637 | 0.9940 | 5.9s |
| 16 | 0.0047 | 99.87% | 0.1499 | 96.99% | 0.9697 | 0.9939 | 6.7s |
| 17 | 0.0181 | 99.49% | 0.1487 | 97.59% | 0.9757 | 0.9936 | 6.3s |
| 18 | 0.0031 | 100.00% | 0.1502 | 97.59% | 0.9757 | 0.9936 | 6.2s |
| 19 | 0.0042 | 99.87% | 0.1497 | 96.99% | 0.9697 | 0.9936 | 6.2s |
| 20 | 0.0030 | 100.00% | 0.1509 | 97.59% | 0.9757 | 0.9936 | 5.9s |

**Selected Checkpoint:** `best_model.pth` (Epoch 17)  
**Selection Metric:** Validation Macro F1 (0.9757)  

---

## 3. Final Test Performance & Confusion Matrix

Evaluated on `test.csv` ($167$ samples: $77$ `non_flooded`, $90$ `flooded`) strictly **once** after all training was finished.

### Confusion Matrix (Explicit Class Order `[0: non_flooded, 1: flooded]`)

| Ground Truth \ Prediction | Predicted: `non_flooded` (0) | Predicted: `flooded` (1) | Total Actual |
|---|---|---|---|
| **Actual: `non_flooded` (0)** | **TN = 71** | **FP = 6** | **77** |
| **Actual: `flooded` (1)** | **FN = 4** | **TP = 86** | **90** |
| **Total Predicted** | **75** | **92** | **167** |

```
============================================================
CLIMORA Ground-Level Flood Classifier Metric Evaluation
============================================================
Note: Smoke test metrics verify pipeline plumbing and metric
calculation only; they do not reflect trained model performance.
------------------------------------------------------------
Total Samples Evaluated: 167
Ground Truth Support:    non_flooded=77, flooded=90
Decision Threshold:      0.50
------------------------------------------------------------
Overall Accuracy:        0.9401 (94.01%)
Macro F1 Score:          0.9396
ROC-AUC:                 0.9872
------------------------------------------------------------
Per-Class Breakdown (Class Order [0: non_flooded, 1: flooded]):
  Class 0 (non_flooded): Precision=0.9467 | Recall=0.9221 | F1=0.9342
  Class 1 (flooded):     Precision=0.9348 | Recall=0.9556 | F1=0.9451
------------------------------------------------------------
Confusion Matrix (Actual Rows x Predicted Cols | Order [0, 1]):
  Row 0 [Actual 0 non_flooded]: [TN=71     FP=6    ] (Total: 77)
  Row 1 [Actual 1 flooded]:     [FN=4      TP=86   ] (Total: 90)
============================================================
```

---

## 4. Hyperparameter & Reproducibility Metadata

| Parameter | Value | Parameter | Value |
|---|---|---|---|
| Random Seed | `42` | Batch Size | `16` |
| Image Resolution | `224 x 224` | Input Channels | `3 (RGB)` |
| Backbone Optimizer | `AdamW` | Backbone LR | `1e-4` |
| Head Optimizer | `AdamW` | Head LR | `1e-3` |
| Weight Decay | `1e-4` | LR Scheduler | `CosineAnnealingLR` (T_max=20, min_lr=1e-6) |
| Mixed Precision | `AMP (fp16)` | Max Epochs | `20` |
| Early Stopping | `Patience = 5` | Model Parameters | `4,204,594` |

---

## 5. Artifact Ledger

All artifacts stored in [`ml_service/experiments/ground_level_classifier/baseline_v1/`](file:///d:/Climate_Witness_Rev2/ml_service/experiments/ground_level_classifier/baseline_v1/):
- `experiment_config.json` — Exact hyperparameter configuration
- `reproducibility_metadata.json` — Hardware and environment metadata
- `training_history.json` — Epoch-by-epoch loss and metrics
- `validation_results.json` — Detailed validation metrics for best epoch
- `best_model.pth` — Best model checkpoint weights ($50.8\text{ MB}$)
- `latest_checkpoint.pth` — Final epoch checkpoint
- `final_test_metrics.json` — One-time test evaluation metrics
- `final_test_predictions.csv` — Per-sample test predictions ($167$ rows)
- `confusion_matrix.json` — Confusion matrix with explicit class order
- `experiment_report.md` — Complete markdown report

---

## 6. Scientific Scope & Limitations

1. **Binary Classification Only:** The baseline classifier detects the presence or absence of flood conditions in ground-level photos. It does not perform flood depth estimation, semantic segmentation, or structural damage scoring.
2. **Threshold Calibration:** Raw outputs are uncalibrated probabilities. Independent Platt scaling / isotonic calibration is required before assigning operational citizen-alert risk.
3. **Dataset Scope:** Trained exclusively on AlleyFloodNet street-level imagery. Generalization across aerial perspectives, night photos, and dense rain remains to be established in subsequent ablation phases.
