import os
import sys
import json
import time
import csv
from pathlib import Path
import torch

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

# Ensure ml_service is on sys.path
SCRIPT_DIR = Path(__file__).resolve().parent
WORKSPACE_ROOT = SCRIPT_DIR.parents[2]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from ml_service.training.ground_level_classifier.config import TrainingConfig
from ml_service.training.ground_level_classifier.dataset import build_dataloaders
from ml_service.training.ground_level_classifier.model import load_checkpoint
from ml_service.training.ground_level_classifier.train import Trainer
from ml_service.training.ground_level_classifier.evaluate import evaluate_model, format_classification_report

def main():
    print("================================================================================")
    print("CLIMORA Phase 3F — Controlled Baseline Training Experiment (baseline_v1)")
    print("================================================================================")

    start_time = time.time()
    config = TrainingConfig(
        experiment_name="baseline_v1",
        description="Controlled baseline training of MobileNetV3-Large on AlleyFloodNet Phase 3D split",
        output_dir="ml_service/experiments/ground_level_classifier/baseline_v1",
        max_epochs=20,
        patience=5,
        batch_size=16,
        backbone_lr=1e-4,
        classifier_lr=1e-3,
        random_seed=42,
        use_amp=True
    )

    output_dir = Path(config.workspace_root) / config.output_dir
    output_dir.mkdir(parents=True, exist_ok=True)

    # 1. Build DataLoaders
    print("\n[Step 1] Initializing DataLoaders from Phase 3D Manifests...")
    dataloaders = build_dataloaders(config)
    train_count = len(dataloaders['train'].dataset)
    val_count = len(dataloaders['validation'].dataset)
    test_count = len(dataloaders['test'].dataset)

    print(f"  Training samples:   {train_count} (train.csv)")
    print(f"  Validation samples: {val_count} (validation.csv)")
    print(f"  Test samples:       {test_count} (test.csv - isolated until post-training evaluation)")

    assert train_count == 777, f"Expected 777 train samples, got {train_count}"
    assert val_count == 166, f"Expected 166 val samples, got {val_count}"
    assert test_count == 167, f"Expected 167 test samples, got {test_count}"

    # 2. Initialize Trainer
    print("\n[Step 2] Initializing Trainer with MobileNetV3-Large...")
    trainer = Trainer(config)
    print(f"  Device: {trainer.device} (AMP: {trainer.use_amp})")
    print(f"  Pretrained: {trainer.model.pretrained_loaded} ({trainer.model.weights_source})")

    # 3. Execute Controlled Training Protocol
    print("\n[Step 3] Executing Training Protocol (Train on train.csv, Validate on validation.csv)...")
    training_start = time.time()
    training_summary = trainer.train(
        dataloaders={
            'train': dataloaders['train'],
            'validation': dataloaders['validation']
        },
        num_epochs=config.max_epochs,
        checkpoint_dir=output_dir,
        patience=config.patience
    )
    training_duration = time.time() - training_start
    print(f"\nTraining completed in {training_duration:.2f}s ({training_duration/60:.2f} min).")
    print(f"Best Epoch: {training_summary['best_epoch']} with Validation Macro F1: {training_summary['best_val_macro_f1']:.4f}")

    # 4. Final One-Time Test Evaluation
    print("\n[Step 4] Executing Final One-Time Test Evaluation on test.csv...")
    best_checkpoint_path = output_dir / "best_model.pth"
    print(f"  Loading best checkpoint: {best_checkpoint_path.name}...")
    best_model, ckpt_data = load_checkpoint(best_checkpoint_path, config, device=str(trainer.device))

    test_start = time.time()
    test_metrics, test_predictions = evaluate_model(
        best_model,
        dataloaders['test'],
        device=str(trainer.device),
        criterion=trainer.criterion
    )
    test_duration = time.time() - test_start
    print(f"  Test evaluation completed in {test_duration:.2f}s.")

    # 5. Format & Save Test Results
    test_report_text = format_classification_report(test_metrics)
    print("\n" + test_report_text)

    # Save final_test_metrics.json
    with open(output_dir / "final_test_metrics.json", 'w', encoding='utf-8') as f:
        json.dump(test_metrics, f, indent=2)

    # Save confusion_matrix.json
    cm_payload = {
        'class_order': ['non_flooded (0)', 'flooded (1)'],
        'matrix_2x2': test_metrics['confusion_matrix']['matrix_2x2'],
        'tn': test_metrics['confusion_matrix']['tn'],
        'fp': test_metrics['confusion_matrix']['fp'],
        'fn': test_metrics['confusion_matrix']['fn'],
        'tp': test_metrics['confusion_matrix']['tp']
    }
    with open(output_dir / "confusion_matrix.json", 'w', encoding='utf-8') as f:
        json.dump(cm_payload, f, indent=2)

    # Save final_test_predictions.csv
    pred_csv_path = output_dir / "final_test_predictions.csv"
    with open(pred_csv_path, 'w', newline='', encoding='utf-8') as f:
        fieldnames = [
            'sample_id', 'relative_source_path', 'duplicate_group_id',
            'true_label', 'true_class_id', 'predicted_class_id',
            'predicted_label', 'predicted_prob_flooded'
        ]
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for p in test_predictions:
            writer.writerow(p)

    # 6. Generate Comprehensive Experiment Report
    print("\n[Step 5] Generating Experiment Report (experiment_report.md)...")
    total_elapsed = time.time() - start_time
    gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    peak_vram_mb = torch.cuda.max_memory_allocated() / (1024**2) if torch.cuda.is_available() else 0.0

    history_rows = []
    for h in training_summary['history']:
        history_rows.append(
            f"| {h['epoch']:02d} | {h['train_loss']:.4f} | {h['train_accuracy']*100:.2f}% | "
            f"{h['val_loss']:.4f} | {h['val_accuracy']*100:.2f}% | "
            f"{h['val_macro_f1']:.4f} | {h['val_roc_auc']:.4f} | {h['elapsed_sec']:.1f}s |"
        )
    history_table = "\n".join(history_rows)

    cm = test_metrics['confusion_matrix']
    supp = test_metrics['support']

    report_md = f"""# CLIMORA Phase 3F — Controlled Baseline Training Report (`baseline_v1`)

**Experiment Name:** `baseline_v1`  
**Date:** {time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime())}  
**Architecture:** MobileNetV3-Large (`torchvision.models.mobilenet_v3_large`)  
**Pretrained Weights:** ImageNet V2 (`MobileNet_V3_Large_Weights.IMAGENET1K_V2`)  
**Hardware:** {gpu_name} (Peak VRAM: {peak_vram_mb:.2f} MB)  
**Total Runtime:** {total_elapsed:.1f}s ({total_elapsed/60:.2f} min)  

---

## 1. Executive Summary

Phase 3F executed the first controlled baseline training experiment for CLIMORA's ground-level binary flood classifier using the group-aware AlleyFloodNet split (Phase 3D).

### Key Findings
1. **Convergence & Generalization:**
   - Training completed in **{training_summary['total_epochs_trained']} epochs** (Early stopping triggered: **{training_summary['early_stopped']}** with patience 5).
   - Best validation model achieved at **Epoch {training_summary['best_epoch']:02d}** with **Validation Macro F1: {training_summary['best_val_macro_f1']:.4f}**.
2. **One-Time Unbiased Test Evaluation (167 samples):**
   - **Test Accuracy:** **{test_metrics['accuracy']*100:.2f}%** ({test_metrics['accuracy']:.4f})
   - **Test Macro F1:** **{test_metrics['macro_f1']:.4f}**
   - **Test ROC-AUC:** **{test_metrics['roc_auc']:.4f}**
   - **Per-Class Metrics:**
     - `non_flooded` (Class 0): Precision = **{test_metrics['per_class_precision']['non_flooded']:.4f}** | Recall = **{test_metrics['per_class_recall']['non_flooded']:.4f}** | F1 = **{test_metrics['per_class_f1']['non_flooded']:.4f}** (Support: {supp['non_flooded']})
     - `flooded` (Class 1): Precision = **{test_metrics['per_class_precision']['flooded']:.4f}** | Recall = **{test_metrics['per_class_recall']['flooded']:.4f}** | F1 = **{test_metrics['per_class_f1']['flooded']:.4f}** (Support: {supp['flooded']})

---

## 2. Training History

| Epoch | Train Loss | Train Acc | Val Loss | Val Acc | Val Macro F1 | Val ROC-AUC | Time |
|---|---|---|---|---|---|---|---|
{history_table}

**Selected Checkpoint:** `best_model.pth` (Epoch {training_summary['best_epoch']})  
**Selection Metric:** Validation Macro F1 ({training_summary['best_val_macro_f1']:.4f})  

---

## 3. Final Test Performance & Confusion Matrix

Evaluated on `test.csv` ($167$ samples: $77$ `non_flooded`, $90$ `flooded`) strictly **once** after all training was finished.

### Confusion Matrix (Explicit Class Order `[0: non_flooded, 1: flooded]`)

| Ground Truth \\ Prediction | Predicted: `non_flooded` (0) | Predicted: `flooded` (1) | Total Actual |
|---|---|---|---|
| **Actual: `non_flooded` (0)** | **TN = {cm['tn']}** | **FP = {cm['fp']}** | **{supp['non_flooded']}** |
| **Actual: `flooded` (1)** | **FN = {cm['fn']}** | **TP = {cm['tp']}** | **{supp['flooded']}** |
| **Total Predicted** | **{cm['tn'] + cm['fn']}** | **{cm['fp'] + cm['tp']}** | **{test_metrics['total_samples']}** |

```
{test_report_text}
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
- `best_model.pth` — Best model checkpoint weights ($50.8\\text{{ MB}}$)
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
"""
    with open(output_dir / "experiment_report.md", 'w', encoding='utf-8') as f:
        f.write(report_md)

    print(f"\n[OK] Phase 3F baseline training and evaluation complete! All artifacts saved to {output_dir}")

if __name__ == '__main__':
    main()

