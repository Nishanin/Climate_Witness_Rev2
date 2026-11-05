import os
import torch
import torch.nn as nn
import torchvision.models as models
from typing import Dict, Any, Tuple, List
from pathlib import Path

from .config import TrainingConfig

class GroundLevelFloodClassifier(nn.Module):
    """
    MobileNetV3-Large binary flood classifier for CLIMORA ground-level imagery.
    Replaces 1,000-class ImageNet head with 2 classes (non_flooded=0, flooded=1).
    """

    def __init__(self, config: TrainingConfig):
        super().__init__()
        self.config = config
        self.pretrained_loaded = False
        self.model_name = config.model_name

        if config.pretrained:
            try:
                # Load official ImageNet pretrained weights (cached locally)
                weights = models.MobileNet_V3_Large_Weights.DEFAULT
                base_model = models.mobilenet_v3_large(weights=weights)
                self.pretrained_loaded = True
                self.weights_source = str(weights)
            except Exception as e:
                raise RuntimeError(
                    f"FATAL: Pretrained weights requested but could not be loaded: {e}. "
                    "Pretrained weights must not silently fall back to random initialization."
                )
        else:
            base_model = models.mobilenet_v3_large(weights=None)
            self.pretrained_loaded = False
            self.weights_source = "random_initialization"

        # Backbone features
        self.features = base_model.features
        self.avgpool = base_model.avgpool

        # Retain original intermediate projection and activation
        # Original: Linear(960, 1280) -> Hardswish() -> Dropout(0.2) -> Linear(1280, 1000)
        in_features = base_model.classifier[0].in_features
        intermediate_dim = base_model.classifier[0].out_features

        self.classifier = nn.Sequential(
            nn.Linear(in_features, intermediate_dim),
            nn.Hardswish(),
            nn.Dropout(p=config.dropout_rate, inplace=True),
            nn.Linear(intermediate_dim, config.num_classes)
        )

        # Initialize the new final classification layer with Xavier uniform
        nn.init.xavier_uniform_(self.classifier[3].weight)
        if self.classifier[3].bias is not None:
            nn.init.zeros_(self.classifier[3].bias)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x = self.features(x)
        x = self.avgpool(x)
        x = torch.flatten(x, 1)
        logits = self.classifier(x)
        return logits

    def get_parameter_groups(self) -> List[Dict[str, Any]]:
        """Returns parameter groups with differential learning rates for backbone vs classifier head."""
        backbone_params = []
        head_params = []

        for name, param in self.named_parameters():
            if not param.requires_grad:
                continue
            if "classifier.3" in name:
                head_params.append(param)
            else:
                backbone_params.append(param)

        return [
            {
                'params': backbone_params,
                'lr': self.config.backbone_lr,
                'name': 'backbone'
            },
            {
                'params': head_params,
                'lr': self.config.classifier_lr,
                'name': 'classifier_head'
            }
        ]

    def get_model_summary(self) -> Dict[str, Any]:
        total_params = sum(p.numel() for p in self.parameters())
        trainable_params = sum(p.numel() for p in self.parameters() if p.requires_grad)
        return {
            'model_name': self.model_name,
            'pretrained_loaded': self.pretrained_loaded,
            'weights_source': self.weights_source,
            'total_parameters': total_params,
            'trainable_parameters': trainable_params,
            'num_classes': self.config.num_classes
        }


def save_checkpoint(
    model: GroundLevelFloodClassifier,
    optimizer: torch.optim.Optimizer,
    scheduler: Any,
    epoch: int,
    metrics: Dict[str, Any],
    save_path: Path,
    is_best: bool = False
):
    save_path = Path(save_path)
    save_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        'epoch': epoch,
        'model_state_dict': model.state_dict(),
        'optimizer_state_dict': optimizer.state_dict(),
        'scheduler_state_dict': scheduler.state_dict() if scheduler else None,
        'metrics': metrics,
        'config': model.config.to_dict(),
        'model_summary': model.get_model_summary(),
        'is_best': is_best
    }
    torch.save(payload, save_path)


def load_checkpoint(
    checkpoint_path: Path,
    config: TrainingConfig,
    device: str = "cpu"
) -> Tuple[GroundLevelFloodClassifier, Dict[str, Any]]:
    checkpoint_path = Path(checkpoint_path)
    if not checkpoint_path.exists():
        raise FileNotFoundError(f"Checkpoint file not found: {checkpoint_path}")

    checkpoint = torch.load(checkpoint_path, map_location=device)
    model = GroundLevelFloodClassifier(config)
    model.load_state_dict(checkpoint['model_state_dict'])
    model.to(device)
    return model, checkpoint

