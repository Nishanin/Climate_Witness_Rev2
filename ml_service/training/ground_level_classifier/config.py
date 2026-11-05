import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, Any, Optional

@dataclass
class TrainingConfig:
    """Configuration for CLIMORA Ground-Level Flood Classifier (AlleyFloodNet)."""
    # Experiment metadata
    experiment_name: str = "alleyfloodnet_mobilenet_v3_large"
    description: str = "Binary ground-level flood classification on AlleyFloodNet Phase 3D split"
    random_seed: int = 42

    # Paths (relative to workspace root: D:\Climate_Witness_Rev2)
    workspace_root: str = r"D:\Climate_Witness_Rev2"
    afn_raw_dir: str = "dataset/raw/ground_level/AlleyFloodNet"
    splits_dir: str = "datasets/processed/ground_level/alleyfloodnet/splits"
    output_dir: str = "ml_service/experiments/ground_level_classifier/baseline_v1"

    train_manifest: str = "train.csv"
    val_manifest: str = "validation.csv"
    test_manifest: str = "test.csv"

    # Dataset & Loader settings
    image_size: int = 224
    batch_size: int = 16
    num_workers: int = 0  # 0 recommended on Windows to prevent IPC overhead/issues
    pin_memory: bool = True

    # Class mapping
    label_to_id: Dict[str, int] = field(default_factory=lambda: {
        "non_flooded": 0,
        "flooded": 1
    })
    id_to_label: Dict[int, str] = field(default_factory=lambda: {
        0: "non_flooded",
        1: "flooded"
    })
    num_classes: int = 2

    # Model architecture
    model_name: str = "mobilenet_v3_large"
    pretrained: bool = True
    dropout_rate: float = 0.2

    # Optimization
    backbone_lr: float = 1e-4
    classifier_lr: float = 1e-3
    weight_decay: float = 1e-4
    max_epochs: int = 20
    patience: int = 5
    scheduler_type: str = "cosine"  # "cosine" or "step"
    min_lr: float = 1e-6
    step_size: int = 5
    gamma: float = 0.5

    # Hardware & Performance
    device: str = "cuda"  # Auto-falls back to cpu if unavailable
    use_amp: bool = True  # Mixed precision (torch.cuda.amp) on RTX 4050

    # Augmentation parameters
    rotation_degrees: float = 10.0
    jitter_brightness: float = 0.1
    jitter_contrast: float = 0.1
    jitter_saturation: float = 0.1
    horizontal_flip_prob: float = 0.5

    def get_full_path(self, rel_path: str) -> Path:
        return Path(self.workspace_root) / rel_path

    def to_dict(self) -> Dict[str, Any]:
        return {k: v for k, v in self.__dict__.items() if not k.startswith('_')}

