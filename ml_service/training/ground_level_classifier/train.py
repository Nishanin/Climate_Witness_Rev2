import os
import sys
import json
import time
import random
import numpy as np
from pathlib import Path
from typing import Dict, Any, Optional, List

import torch
import torch.nn as nn
from torch.optim import AdamW
from torch.optim.lr_scheduler import CosineAnnealingLR, StepLR

from .config import TrainingConfig
from .dataset import build_dataloaders
from .model import GroundLevelFloodClassifier, save_checkpoint
from .evaluate import evaluate_model, format_classification_report

def set_seed(seed: int = 42):
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)
        torch.backends.cudnn.deterministic = True
        torch.backends.cudnn.benchmark = False

class Trainer:
    """CLIMORA Ground-Level Flood Classifier Training Engine."""

    def __init__(self, config: TrainingConfig):
        self.config = config
        set_seed(config.random_seed)

        # Device configuration
        if config.device == "cuda" and torch.cuda.is_available():
            self.device = torch.device("cuda")
        else:
            self.device = torch.device("cpu")

        # Initialize model
        self.model = GroundLevelFloodClassifier(config).to(self.device)

        # Loss function
        self.criterion = nn.CrossEntropyLoss()

        # Optimizer with differential learning rates
        param_groups = self.model.get_parameter_groups()
        self.optimizer = AdamW(
            param_groups,
            weight_decay=config.weight_decay
        )

        # Learning rate scheduler
        if config.scheduler_type == "cosine":
            self.scheduler = CosineAnnealingLR(
                self.optimizer,
                T_max=config.max_epochs,
                eta_min=config.min_lr
            )
        else:
            self.scheduler = StepLR(
                self.optimizer,
                step_size=config.step_size,
                gamma=config.gamma
            )

        # Mixed precision GradScaler (PyTorch 2.0+ syntax)
        self.use_amp = config.use_amp and self.device.type == "cuda"
        self.scaler = torch.amp.GradScaler('cuda', enabled=self.use_amp)

        self.history: List[Dict[str, Any]] = []

    def train_epoch(self, train_loader: torch.utils.data.DataLoader, epoch: int) -> Dict[str, float]:
        self.model.train()
        total_loss = 0.0
        correct = 0
        total = 0

        for batch_idx, (images, targets, _) in enumerate(train_loader):
            images = images.to(self.device, non_blocking=True)
            targets = targets.to(self.device, non_blocking=True)

            self.optimizer.zero_grad()

            with torch.amp.autocast('cuda', enabled=self.use_amp):
                logits = self.model(images)
                loss = self.criterion(logits, targets)

            self.scaler.scale(loss).backward()
            self.scaler.step(self.optimizer)
            self.scaler.update()

            total_loss += loss.item() * images.size(0)
            preds = torch.argmax(logits, dim=1)
            correct += (preds == targets).sum().item()
            total += targets.size(0)

        epoch_loss = total_loss / total if total > 0 else 0.0
        epoch_acc = correct / total if total > 0 else 0.0
        return {
            'train_loss': epoch_loss,
            'train_accuracy': epoch_acc
        }

    def train(
        self,
        dataloaders: Dict[str, torch.utils.data.DataLoader],
        num_epochs: int,
        checkpoint_dir: Path,
        patience: Optional[int] = None
    ) -> Dict[str, Any]:
        checkpoint_dir = Path(checkpoint_dir)
        checkpoint_dir.mkdir(parents=True, exist_ok=True)

        patience_limit = patience if patience is not None else getattr(self.config, 'patience', 5)
        best_val_f1 = -1.0
        best_epoch = 0
        best_val_metrics: Dict[str, Any] = {}
        patience_counter = 0
        early_stopped = False

        # Save experiment config and reproducibility metadata upfront
        with open(checkpoint_dir / "experiment_config.json", 'w', encoding='utf-8') as f:
            json.dump(self.config.to_dict(), f, indent=2)

        reproducibility_metadata = {
            'random_seed': self.config.random_seed,
            'pytorch_version': torch.__version__,
            'cuda_available': torch.cuda.is_available(),
            'cuda_device_name': torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'cpu',
            'cuda_runtime': torch.version.cuda if torch.cuda.is_available() else 'none',
            'cudnn_deterministic': True,
            'mixed_precision_amp': self.use_amp,
            'model_name': self.config.model_name,
            'pretrained_loaded': self.model.pretrained_loaded,
            'weights_source': self.model.weights_source,
            'timestamp': time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        }
        with open(checkpoint_dir / "reproducibility_metadata.json", 'w', encoding='utf-8') as f:
            json.dump(reproducibility_metadata, f, indent=2)

        print(f"Starting training for up to {num_epochs} epochs on {self.device} (AMP={self.use_amp}, Patience={patience_limit})...")
        for epoch in range(1, num_epochs + 1):
            t0 = time.time()
            train_metrics = self.train_epoch(dataloaders['train'], epoch)
            val_metrics, _ = evaluate_model(
                self.model,
                dataloaders['validation'],
                device=str(self.device),
                criterion=self.criterion
            )

            if self.scheduler:
                self.scheduler.step()

            elapsed = time.time() - t0
            val_f1 = val_metrics.get('macro_f1')
            val_auc = val_metrics.get('roc_auc')

            epoch_record = {
                'epoch': epoch,
                'elapsed_sec': round(elapsed, 2),
                'train_loss': round(train_metrics['train_loss'], 4),
                'train_accuracy': round(train_metrics['train_accuracy'], 4),
                'val_loss': round(val_metrics.get('loss', 0.0), 4),
                'val_accuracy': round(val_metrics.get('accuracy', 0.0), 4),
                'val_precision': round(val_metrics.get('precision', 0.0), 4) if val_metrics.get('precision') is not None else None,
                'val_recall': round(val_metrics.get('recall', 0.0), 4) if val_metrics.get('recall') is not None else None,
                'val_macro_f1': round(val_f1, 4) if val_f1 is not None else None,
                'val_roc_auc': round(val_auc, 4) if val_auc is not None else None,
                'val_per_class_f1': val_metrics.get('per_class_f1'),
                'val_confusion_matrix': val_metrics.get('confusion_matrix', {}).get('matrix_2x2')
            }
            self.history.append(epoch_record)

            val_score = val_f1 if val_f1 is not None else -1.0
            is_best = val_score > best_val_f1
            if is_best:
                best_val_f1 = val_score
                best_epoch = epoch
                best_val_metrics = dict(val_metrics)
                patience_counter = 0
                save_checkpoint(
                    self.model,
                    self.optimizer,
                    self.scheduler,
                    epoch,
                    val_metrics,
                    checkpoint_dir / "best_model.pth",
                    is_best=True
                )
            else:
                patience_counter += 1

            # Save latest checkpoint
            save_checkpoint(
                self.model,
                self.optimizer,
                self.scheduler,
                epoch,
                val_metrics,
                checkpoint_dir / "latest_checkpoint.pth",
                is_best=False
            )

            f1_str = f"{val_f1:.4f}" if val_f1 is not None else "undefined"
            auc_str = f"{val_auc:.4f}" if val_auc is not None else "undefined"

            print(
                f"Epoch [{epoch:02d}/{num_epochs:02d}] "
                f"Train Loss: {train_metrics['train_loss']:.4f} Acc: {train_metrics['train_accuracy']:.4f} | "
                f"Val Loss: {val_metrics.get('loss', 0.0):.4f} Acc: {val_metrics.get('accuracy', 0.0):.4f} "
                f"F1: {f1_str} AUC: {auc_str} ({elapsed:.1f}s) "
                f"{'*Best*' if is_best else f'(Patience: {patience_counter}/{patience_limit})'}"
            )

            # Check early stopping condition
            if patience_limit > 0 and patience_counter >= patience_limit:
                print(f"\n[Early Stopping] No improvement in validation macro F1 for {patience_limit} consecutive epochs.")
                print(f"Stopping training early at epoch {epoch}. Best epoch was {best_epoch} with Val Macro F1: {best_val_f1:.4f}.")
                early_stopped = True
                break

        summary = {
            'best_epoch': best_epoch,
            'best_val_macro_f1': best_val_f1,
            'best_val_metrics': best_val_metrics,
            'total_epochs_trained': len(self.history),
            'early_stopped': early_stopped,
            'patience_limit': patience_limit,
            'history': self.history
        }

        with open(checkpoint_dir / "training_history.json", 'w', encoding='utf-8') as f:
            json.dump(summary, f, indent=2)

        with open(checkpoint_dir / "validation_results.json", 'w', encoding='utf-8') as f:
            json.dump(best_val_metrics, f, indent=2)

        return summary

