# CLIMORA — Ground-Level Binary Flood Classifier Pipeline

This package implements an isolated, reproducible PyTorch training pipeline for CLIMORA's ground-level flood classification experiments, benchmarked on the group-aware AlleyFloodNet split (Phase 3D).

---

## 1. Module Architecture

```
ml_service/training/ground_level_classifier/
├── config.py         # Config dataclass (batch size, learning rates, seed, paths, AMP)
├── dataset.py        # AlleyFloodNet PyTorch Dataset & DataLoader factory
├── model.py          # MobileNetV3-Large with pretrained weights & 2-class head
├── evaluate.py       # Metrics: Accuracy, Precision, Recall, Macro F1, ROC-AUC, Confusion Matrix
├── train.py          # Training loop, differential AdamW optimizer, CosineAnnealingLR, AMP
├── smoke_test.py     # Independent pipeline smoke-test script
├── README.md         # Documentation & CLI reference
└── __init__.py       # Package exports
```

---

## 2. Model Architecture & Preprocessing

- **Backbone:** `torchvision.models.mobilenet_v3_large` initialized with official ImageNet weights (`MobileNet_V3_Large_Weights.DEFAULT` / `IMAGENET1K_V2`).
- **Classifier Head:**
  - `Linear(960, 1280)` $\to$ `Hardswish()` $\to$ `Dropout(p=0.2)` $\to$ `Linear(1280, 2)`
  - Output Class 0: `non_flooded`
  - Output Class 1: `flooded`
- **Resolution:** $224 \times 224$ RGB.
- **Normalization:** ImageNet mean `[0.485, 0.456, 0.406]` and std `[0.229, 0.224, 0.225]`.
- **Training Augmentation:**
  - Random Horizontal Flip ($p=0.5$)
  - Random Rotation ($\pm 10^\circ$)
  - Conservative Color Jitter (brightness $0.1$, contrast $0.1$, saturation $0.1$)
- **Validation/Test Preprocessing:** Deterministic resize to $224 \times 224$ without random augmentation.

---

## 3. Execution Commands

### Running Metric Unit Tests
```powershell
.\ml_service\.venv\Scripts\python.exe -m unittest ml_service.training.ground_level_classifier.test_metrics -v
```

### Running the Smoke Test
```powershell
.\ml_service\.venv\Scripts\python.exe -m ml_service.training.ground_level_classifier.smoke_test
```

### Running Full Training (When Authorized)
```powershell
.\ml_service\.venv\Scripts\python.exe -c "
from ml_service.training.ground_level_classifier.config import TrainingConfig
from ml_service.training.ground_level_classifier.dataset import build_dataloaders
from ml_service.training.ground_level_classifier.train import Trainer
from pathlib import Path

config = TrainingConfig()
loaders = build_dataloaders(config)
trainer = Trainer(config)
out_dir = Path(config.workspace_root) / config.output_dir / 'run_01'
trainer.train(loaders, num_epochs=20, checkpoint_dir=out_dir)
"
```

---

## 4. Hyperparameter Settings

| Hyperparameter | Value | Description |
|---|---|---|
| **Batch Size** | `16` | Optimized for 6 GB RTX 4050 VRAM |
| **Backbone LR** | `1e-4` | Fine-tuning rate for pretrained feature extractor |
| **Classifier LR** | `1e-3` | Higher rate for randomly initialized 2-class head |
| **Weight Decay** | `1e-4` | L2 regularization |
| **Optimizer** | `AdamW` | Decoupled weight decay |
| **Scheduler** | `CosineAnnealingLR` | Anneals from initial LR to `1e-6` over epochs |
| **Mixed Precision** | `AMP (fp16)` | Enabled via `torch.amp.autocast('cuda')` |
| **Loss Function** | `CrossEntropyLoss` | Binary cross-entropy with logits |
| **Reproducibility Seed** | `42` | Deterministic initialization across CPU/CUDA |

---

## 5. Scientific & Safety Constraints

1. **Binary Classification Only:** The model predicts whether an image depicts flood conditions or normal street conditions. It does not perform semantic segmentation, water depth estimation, or risk grading.
2. **Threshold Calibration Required:** Raw output probabilities must undergo independent isotonic or Platt calibration before being interpreted as probabilistic flood risk.
3. **Dataset Isolation:** Flood10K and Curated FAS images are strictly excluded from this training pipeline.
4. **Leakage Protection:** Test partition manifests (`test.csv`) are strictly reserved for post-training benchmark evaluation and are never accessed during training, validation, or hyperparameter selection.

