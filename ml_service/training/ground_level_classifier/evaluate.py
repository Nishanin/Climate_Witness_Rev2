import os
import json
import numpy as np
import torch
import torch.nn as nn
from typing import Dict, Any, List, Tuple, Optional
from pathlib import Path

def compute_evaluation_metrics(
    y_true: List[int],
    y_probs: List[float],
    threshold: float = 0.5
) -> Dict[str, Any]:
    """
    Computes binary classification metrics using NumPy:
    Accuracy, Precision, Recall, Macro F1, Per-Class F1, Confusion Matrix, and ROC-AUC.

    Class Order: [0, 1]
      Class 0: non_flooded (negative)
      Class 1: flooded (positive)

    Confusion Matrix Structure:
      Row 0 (Actual Class 0 / non_flooded): [TN, FP]
      Row 1 (Actual Class 1 / flooded):     [FN, TP]

    Safety / Non-Fabrication Rules:
      - When either class is absent in y_true, ROC-AUC is undefined (None).
      - When no predictions are made for a class, its precision is undefined (None).
      - When a class has no ground-truth support, its recall is undefined (None).
      - When either precision or recall is undefined, F1 is undefined (None).
      - When any per-class F1 is undefined, Macro F1 is undefined (None).
      - No fallback metric values (e.g. 0.5 or 0.0) are fabricated for undefined metrics.
    """
    if len(y_true) != len(y_probs):
        raise ValueError(
            f"Length mismatch: len(y_true)={len(y_true)} vs len(y_probs)={len(y_probs)}"
        )

    total = len(y_true)
    if total == 0:
        return {}

    y_true_arr = np.asarray(y_true, dtype=np.int32)
    y_probs_arr = np.asarray(y_probs, dtype=np.float32)

    unique_targets = set(np.unique(y_true_arr))
    if not unique_targets.issubset({0, 1}):
        raise ValueError(f"Invalid target values in y_true: {unique_targets}. Must be subset of {{0, 1}}.")

    y_pred_arr = (y_probs_arr >= threshold).astype(np.int32)

    # Confusion matrix with explicit class order [0, 1]
    # Row 0 (actual 0): [Col 0 (pred 0), Col 1 (pred 1)] -> [TN, FP]
    # Row 1 (actual 1): [Col 0 (pred 0), Col 1 (pred 1)] -> [FN, TP]
    tn = int(np.sum((y_true_arr == 0) & (y_pred_arr == 0)))
    fp = int(np.sum((y_true_arr == 0) & (y_pred_arr == 1)))
    fn = int(np.sum((y_true_arr == 1) & (y_pred_arr == 0)))
    tp = int(np.sum((y_true_arr == 1) & (y_pred_arr == 1)))

    cm_matrix = [[tn, fp], [fn, tp]]

    # Ground truth support per class
    support_0 = tn + fp  # Actual class 0 (non_flooded)
    support_1 = fn + tp  # Actual class 1 (flooded)

    # Prediction counts per class
    pred_0 = tn + fn     # Predicted class 0
    pred_1 = fp + tp     # Predicted class 1

    # Overall accuracy
    accuracy = float((tp + tn) / total)

    # Class 0 (non_flooded) metrics
    prec_0 = float(tn / pred_0) if pred_0 > 0 else None
    rec_0 = float(tn / support_0) if support_0 > 0 else None
    if prec_0 is not None and rec_0 is not None:
        f1_0 = float(2 * prec_0 * rec_0 / (prec_0 + rec_0)) if (prec_0 + rec_0) > 0 else 0.0
    elif prec_0 == 0.0 or rec_0 == 0.0:
        f1_0 = 0.0
    else:
        f1_0 = None

    # Class 1 (flooded) metrics
    prec_1 = float(tp / pred_1) if pred_1 > 0 else None
    rec_1 = float(tp / support_1) if support_1 > 0 else None
    if prec_1 is not None and rec_1 is not None:
        f1_1 = float(2 * prec_1 * rec_1 / (prec_1 + rec_1)) if (prec_1 + rec_1) > 0 else 0.0
    elif prec_1 == 0.0 or rec_1 == 0.0:
        f1_1 = 0.0
    else:
        f1_1 = None

    # Macro F1 (unweighted mean of both classes)
    if f1_0 is not None and f1_1 is not None:
        macro_f1 = float((f1_0 + f1_1) / 2.0)
    else:
        macro_f1 = None  # Undefined if either class F1 is undefined

    # ROC-AUC via Mann-Whitney U rank-sum
    pos_probs = y_probs_arr[y_true_arr == 1]
    neg_probs = y_probs_arr[y_true_arr == 0]

    if len(pos_probs) == 0 or len(neg_probs) == 0:
        roc_auc = None  # Strictly undefined when either class is absent
    else:
        wins = np.sum(pos_probs[:, None] > neg_probs[None, :])
        ties = np.sum(pos_probs[:, None] == neg_probs[None, :])
        roc_auc = float((wins + 0.5 * ties) / (len(pos_probs) * len(neg_probs)))

    return {
        'total_samples': total,
        'threshold': float(threshold),
        'support': {
            'non_flooded': support_0,
            'flooded': support_1
        },
        'prediction_counts': {
            'non_flooded': pred_0,
            'flooded': pred_1
        },
        'accuracy': accuracy,
        'precision': prec_1,
        'recall': rec_1,
        'macro_f1': macro_f1,
        'per_class_f1': {
            'non_flooded': f1_0,
            'flooded': f1_1
        },
        'per_class_precision': {
            'non_flooded': prec_0,
            'flooded': prec_1
        },
        'per_class_recall': {
            'non_flooded': rec_0,
            'flooded': rec_1
        },
        'confusion_matrix': {
            'tn': tn, 'fp': fp,
            'fn': fn, 'tp': tp,
            'class_order': ['non_flooded (0)', 'flooded (1)'],
            'matrix_2x2': cm_matrix
        },
        'roc_auc': roc_auc
    }


def format_classification_report(metrics: Dict[str, Any]) -> str:
    """Formats metrics as a human-readable text classification report without fallback fabrication."""
    if not metrics:
        return "No evaluation samples to report."

    cm = metrics['confusion_matrix']
    supp = metrics['support']

    def _fmt(val, is_pct=False):
        if val is None:
            return "undefined (null)"
        if is_pct:
            return f"{val*100:.2f}%"
        return f"{val:.4f}"

    lines = [
        "============================================================",
        "CLIMORA Ground-Level Flood Classifier Metric Evaluation",
        "============================================================",
        "Note: Smoke test metrics verify pipeline plumbing and metric",
        "calculation only; they do not reflect trained model performance.",
        "------------------------------------------------------------",
        f"Total Samples Evaluated: {metrics['total_samples']}",
        f"Ground Truth Support:    non_flooded={supp['non_flooded']}, flooded={supp['flooded']}",
        f"Decision Threshold:      {metrics['threshold']:.2f}",
        "------------------------------------------------------------",
        f"Overall Accuracy:        {_fmt(metrics['accuracy'])} ({_fmt(metrics['accuracy'], is_pct=True)})",
        f"Macro F1 Score:          {_fmt(metrics['macro_f1'])}",
        f"ROC-AUC:                 {_fmt(metrics['roc_auc'])}",
        "------------------------------------------------------------",
        "Per-Class Breakdown (Class Order [0: non_flooded, 1: flooded]):",
        f"  Class 0 (non_flooded): Precision={_fmt(metrics['per_class_precision']['non_flooded'])} | Recall={_fmt(metrics['per_class_recall']['non_flooded'])} | F1={_fmt(metrics['per_class_f1']['non_flooded'])}",
        f"  Class 1 (flooded):     Precision={_fmt(metrics['per_class_precision']['flooded'])} | Recall={_fmt(metrics['per_class_recall']['flooded'])} | F1={_fmt(metrics['per_class_f1']['flooded'])}",
        "------------------------------------------------------------",
        "Confusion Matrix (Actual Rows x Predicted Cols | Order [0, 1]):",
        f"  Row 0 [Actual 0 non_flooded]: [TN={cm['tn']:<5}  FP={cm['fp']:<5}] (Total: {supp['non_flooded']})",
        f"  Row 1 [Actual 1 flooded]:     [FN={cm['fn']:<5}  TP={cm['tp']:<5}] (Total: {supp['flooded']})",
        "============================================================"
    ]
    return "\n".join(lines)


@torch.no_grad()
def evaluate_model(
    model: nn.Module,
    dataloader: torch.utils.data.DataLoader,
    device: str = "cuda",
    criterion: Optional[nn.Module] = None
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """
    Evaluates model on dataloader without gradients.
    Returns (metrics_dict, detailed_predictions_list).
    """
    model.eval()
    total_loss = 0.0
    y_true: List[int] = []
    y_probs: List[float] = []
    predictions_log: List[Dict[str, Any]] = []

    for images, targets, metadata in dataloader:
        images = images.to(device)
        targets_gpu = targets.to(device)

        logits = model(images)
        if criterion is not None:
            loss = criterion(logits, targets_gpu)
            total_loss += loss.item() * images.size(0)

        probs = torch.softmax(logits, dim=1)[:, 1].cpu().tolist()
        targets_list = targets.tolist()

        y_true.extend(targets_list)
        y_probs.extend(probs)

        for i in range(len(targets_list)):
            predictions_log.append({
                'sample_id': metadata['sample_id'][i],
                'relative_source_path': metadata['relative_source_path'][i],
                'duplicate_group_id': metadata['duplicate_group_id'][i],
                'true_label': metadata['raw_label'][i],
                'true_class_id': targets_list[i],
                'predicted_prob_flooded': float(probs[i]),
                'predicted_class_id': int(probs[i] >= 0.5),
                'predicted_label': 'flooded' if probs[i] >= 0.5 else 'non_flooded'
            })

    metrics = compute_evaluation_metrics(y_true, y_probs)
    if criterion is not None and len(y_true) > 0:
        metrics['loss'] = total_loss / len(y_true)

    return metrics, predictions_log
