import os
import csv
from pathlib import Path
from typing import Optional, Callable, Dict, Any, List, Tuple
from PIL import Image

import torch
from torch.utils.data import Dataset, DataLoader
from torchvision import transforms

from .config import TrainingConfig

class AlleyFloodNetDataset(Dataset):
    """PyTorch Dataset for AlleyFloodNet Ground-Level Flood Classifier."""

    def __init__(
        self,
        manifest_path: Path,
        raw_base_dir: Path,
        transform: Optional[Callable] = None,
        label_to_id: Optional[Dict[str, int]] = None,
        max_samples: Optional[int] = None,
        stratified_subset: bool = False
    ):
        self.manifest_path = Path(manifest_path)
        self.raw_base_dir = Path(raw_base_dir)
        self.transform = transform
        self.label_to_id = label_to_id or {"non_flooded": 0, "flooded": 1}

        self.samples: List[Dict[str, Any]] = []
        self._load_manifest(max_samples=max_samples, stratified=stratified_subset)

    def _load_manifest(self, max_samples: Optional[int] = None, stratified: bool = False):
        if not self.manifest_path.exists():
            raise FileNotFoundError(f"Manifest not found: {self.manifest_path}")

        all_records = []
        with open(self.manifest_path, 'r', encoding='utf-8') as f:
            reader = csv.DictReader(f)
            for row in reader:
                rel_path = row['relative_source_path']
                full_path = self.raw_base_dir / rel_path
                raw_label = row['label']

                if raw_label not in self.label_to_id:
                    raise ValueError(f"Unknown label '{raw_label}' in {self.manifest_path}")

                target = self.label_to_id[raw_label]
                all_records.append({
                    'sample_id': row['sample_id'],
                    'relative_source_path': rel_path,
                    'full_path': full_path,
                    'raw_label': raw_label,
                    'target': target,
                    'sha256': row.get('sha256', ''),
                    'duplicate_group_id': row.get('duplicate_group_id', ''),
                    'assigned_partition': row.get('assigned_partition', '')
                })

        if max_samples is not None:
            if stratified:
                # Group by label to select balanced subsets
                by_label: Dict[str, List[Dict[str, Any]]] = {}
                for r in all_records:
                    by_label.setdefault(r['raw_label'], []).append(r)

                num_classes = len(self.label_to_id)
                per_class = max_samples // num_classes
                selected = []
                for lbl in sorted(self.label_to_id.keys()):
                    selected.extend(by_label.get(lbl, [])[:per_class])
                self.samples = selected
            else:
                self.samples = all_records[:max_samples]
        else:
            self.samples = all_records

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, idx: int) -> Tuple[torch.Tensor, int, Dict[str, Any]]:
        record = self.samples[idx]
        image_path = record['full_path']

        if not image_path.exists():
            raise FileNotFoundError(f"Image file does not exist: {image_path}")

        try:
            image = Image.open(image_path).convert('RGB')
        except Exception as e:
            raise IOError(f"Failed to decode image {image_path}: {e}")

        if self.transform is not None:
            image_tensor = self.transform(image)
        else:
            image_tensor = transforms.ToTensor()(image)

        target = record['target']
        return image_tensor, target, {
            'sample_id': record['sample_id'],
            'relative_source_path': record['relative_source_path'],
            'duplicate_group_id': record['duplicate_group_id'],
            'raw_label': record['raw_label']
        }


def get_transforms(config: TrainingConfig, is_train: bool = True) -> transforms.Compose:
    """Builds standard ImageNet normalization transforms for train or eval."""
    # Standard ImageNet normalization parameters
    mean = [0.485, 0.456, 0.406]
    std = [0.229, 0.224, 0.225]

    if is_train:
        return transforms.Compose([
            transforms.Resize((config.image_size, config.image_size)),
            transforms.RandomHorizontalFlip(p=config.horizontal_flip_prob),
            transforms.RandomRotation(degrees=config.rotation_degrees),
            transforms.ColorJitter(
                brightness=config.jitter_brightness,
                contrast=config.jitter_contrast,
                saturation=config.jitter_saturation
            ),
            transforms.ToTensor(),
            transforms.Normalize(mean=mean, std=std)
        ])
    else:
        return transforms.Compose([
            transforms.Resize((config.image_size, config.image_size)),
            transforms.ToTensor(),
            transforms.Normalize(mean=mean, std=std)
        ])


def build_dataloaders(
    config: TrainingConfig,
    max_train_samples: Optional[int] = None,
    max_val_samples: Optional[int] = None,
    max_test_samples: Optional[int] = None,
    stratified_subsets: bool = False
) -> Dict[str, DataLoader]:
    """Factory creating train, validation, and test DataLoaders from split manifests."""
    splits_dir = config.get_full_path(config.splits_dir)
    raw_dir = config.get_full_path(config.afn_raw_dir)

    train_tf = get_transforms(config, is_train=True)
    eval_tf = get_transforms(config, is_train=False)

    train_ds = AlleyFloodNetDataset(
        manifest_path=splits_dir / config.train_manifest,
        raw_base_dir=raw_dir,
        transform=train_tf,
        label_to_id=config.label_to_id,
        max_samples=max_train_samples,
        stratified_subset=stratified_subsets
    )

    val_ds = AlleyFloodNetDataset(
        manifest_path=splits_dir / config.val_manifest,
        raw_base_dir=raw_dir,
        transform=eval_tf,
        label_to_id=config.label_to_id,
        max_samples=max_val_samples,
        stratified_subset=stratified_subsets
    )

    test_ds = AlleyFloodNetDataset(
        manifest_path=splits_dir / config.test_manifest,
        raw_base_dir=raw_dir,
        transform=eval_tf,
        label_to_id=config.label_to_id,
        max_samples=max_test_samples,
        stratified_subset=stratified_subsets
    )

    train_loader = DataLoader(
        train_ds,
        batch_size=config.batch_size,
        shuffle=True,
        num_workers=config.num_workers,
        pin_memory=config.pin_memory and torch.cuda.is_available()
    )

    val_loader = DataLoader(
        val_ds,
        batch_size=config.batch_size,
        shuffle=False,
        num_workers=config.num_workers,
        pin_memory=config.pin_memory and torch.cuda.is_available()
    )

    test_loader = DataLoader(
        test_ds,
        batch_size=config.batch_size,
        shuffle=False,
        num_workers=config.num_workers,
        pin_memory=config.pin_memory and torch.cuda.is_available()
    )

    return {
        'train': train_loader,
        'validation': val_loader,
        'test': test_loader
    }

