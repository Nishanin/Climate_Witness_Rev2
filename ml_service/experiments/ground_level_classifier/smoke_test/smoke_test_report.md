# CLIMORA Ground-Level Flood Classifier — Phase 3E.1 Smoke Test Report

**Execution Timestamp:** 2026-11-03T19:22:44Z  
**Hardware Device:** cuda (NVIDIA GeForce RTX 4050 Laptop GPU)  
**VRAM:** 6.00 GB (Peak Allocated: 383.21 MB)  
**Status:** **PASSED (ALL 8 CHECKS SUCCESSFUL)**  

> [!NOTE]
> This smoke test validates **software pipeline plumbing, tensor flow, metric handling, and checkpoint persistence only**. It does **not** evaluate trained model accuracy or flood classification capability. Full model training has not been executed.

---

## 1. Test Verification Summary

| Check ID | Verification Component | Result | Details |
|---|---|---|---|
| **CHK-01** | **Environment & Hardware** | **PASSED** | PyTorch 2.6.0+cu124, CUDA 12.4, RTX 4050 (6.00 GB) |
| **CHK-02** | **Stratified Partition Subsets** | **PASSED** | Train=8 ({'flooded': 4, 'non_flooded': 4}), Val=4 ({'flooded': 2, 'non_flooded': 2}), Test=4 ({'flooded': 2, 'non_flooded': 2}) |
| **CHK-03** | **Zero Leakage & Class Presence** | **PASSED** | Both classes confirmed present; zero cross-partition leakage |
| **CHK-04** | **Pretrained Weights** | **PASSED** | Official ImageNet MobileNetV3-Large weights loaded (4,204,594 params) |
| **CHK-05** | **Forward Pass** | **PASSED** | Tensor shape $(8, 2)$, zero NaN values |
| **CHK-06** | **Training Step** | **PASSED** | Forward, CrossEntropyLoss, backprop, and AdamW step updated weights (norm delta = 0.050596) |
| **CHK-07** | **Two-Class Validation Metrics** | **PASSED** | Evaluated on balanced validation subset with explicit class order `[0, 1]`; single-class undefined check verified |
| **CHK-08** | **Checkpoint Save/Reload** | **PASSED** | Checkpoint saved (50,818,178 bytes) and reloaded with 100% state-dict parity |
| **CHK-09** | **GPU Memory** | **PASSED** | Peak VRAM allocation 383.21 MB (~6% of 6 GB capacity) |

---

## 2. Validation Metrics on Smoke-Test Batch

- **Accuracy:** 0.2500
- **Macro F1:** 0.2
- **ROC-AUC:** 0.5
- **Confusion Matrix (Order [0: non_flooded, 1: flooded]):** [[1, 1], [2, 0]]

```
============================================================
CLIMORA Ground-Level Flood Classifier Metric Evaluation
============================================================
Note: Smoke test metrics verify pipeline plumbing and metric
calculation only; they do not reflect trained model performance.
------------------------------------------------------------
Total Samples Evaluated: 4
Ground Truth Support:    non_flooded=2, flooded=2
Decision Threshold:      0.50
------------------------------------------------------------
Overall Accuracy:        0.2500 (25.00%)
Macro F1 Score:          0.2000
ROC-AUC:                 0.5000
------------------------------------------------------------
Per-Class Breakdown (Class Order [0: non_flooded, 1: flooded]):
  Class 0 (non_flooded): Precision=0.3333 | Recall=0.5000 | F1=0.4000
  Class 1 (flooded):     Precision=0.0000 | Recall=0.0000 | F1=0.0000
------------------------------------------------------------
Confusion Matrix (Actual Rows x Predicted Cols | Order [0, 1]):
  Row 0 [Actual 0 non_flooded]: [TN=1      FP=1    ] (Total: 2)
  Row 1 [Actual 1 flooded]:     [FN=2      TP=0    ] (Total: 2)
============================================================
```
