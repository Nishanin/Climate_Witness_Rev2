import unittest
from .evaluate import compute_evaluation_metrics, format_classification_report

class TestMetricComputation(unittest.TestCase):
    """Deterministic unit tests for binary classification metrics."""

    def test_01_perfect_predictions(self):
        """Test Case 1: Perfect predictions on balanced data."""
        y_true = [0, 0, 1, 1]
        y_probs = [0.1, 0.2, 0.9, 0.8]
        m = compute_evaluation_metrics(y_true, y_probs, threshold=0.5)

        self.assertEqual(m['accuracy'], 1.0)
        self.assertEqual(m['precision'], 1.0)
        self.assertEqual(m['recall'], 1.0)
        self.assertEqual(m['macro_f1'], 1.0)
        self.assertEqual(m['roc_auc'], 1.0)
        self.assertEqual(m['per_class_f1']['non_flooded'], 1.0)
        self.assertEqual(m['per_class_f1']['flooded'], 1.0)
        # Confusion matrix: [[TN, FP], [FN, TP]]
        self.assertEqual(m['confusion_matrix']['matrix_2x2'], [[2, 0], [0, 2]])

    def test_02_all_predictions_class_0(self):
        """Test Case 2: All predictions assigned to class 0 (negative)."""
        y_true = [0, 0, 1, 1]
        y_probs = [0.1, 0.2, 0.3, 0.4]  # All below threshold 0.5
        m = compute_evaluation_metrics(y_true, y_probs, threshold=0.5)

        self.assertEqual(m['accuracy'], 0.5)  # 2 of 4 correct (the zeros)
        # For class 1 (flooded): 0 positive predictions made, so precision is None (undefined)
        self.assertIsNone(m['precision'])
        self.assertEqual(m['recall'], 0.0)
        self.assertEqual(m['per_class_f1']['flooded'], 0.0)
        # For class 0 (non_flooded): TN=2, FN=2, so prec=2/4=0.5, rec=2/2=1.0, f1=2*0.5*1/(1.5)=0.6667
        self.assertAlmostEqual(m['per_class_f1']['non_flooded'], 2/3, places=4)
        # Macro F1 is (2/3 + 0)/2 = 1/3
        self.assertAlmostEqual(m['macro_f1'], 1/3, places=4)
        # Confusion matrix: [[TN=2, FP=0], [FN=2, TP=0]]
        self.assertEqual(m['confusion_matrix']['matrix_2x2'], [[2, 0], [2, 0]])

    def test_03_all_predictions_class_1(self):
        """Test Case 3: All predictions assigned to class 1 (positive)."""
        y_true = [0, 0, 1, 1]
        y_probs = [0.6, 0.7, 0.8, 0.9]  # All above threshold 0.5
        m = compute_evaluation_metrics(y_true, y_probs, threshold=0.5)

        self.assertEqual(m['accuracy'], 0.5)
        # For class 0 (non_flooded): 0 class-0 predictions made, precision is None
        self.assertIsNone(m['per_class_precision']['non_flooded'])
        self.assertEqual(m['per_class_recall']['non_flooded'], 0.0)
        self.assertEqual(m['per_class_f1']['non_flooded'], 0.0)
        # For class 1 (flooded): TP=2, FP=2, so prec=0.5, rec=1.0, f1=0.6667
        self.assertAlmostEqual(m['per_class_f1']['flooded'], 2/3, places=4)
        # Macro F1 is (0 + 2/3)/2 = 1/3
        self.assertAlmostEqual(m['macro_f1'], 1/3, places=4)
        # Confusion matrix: [[TN=0, FP=2], [FN=0, TP=2]]
        self.assertEqual(m['confusion_matrix']['matrix_2x2'], [[0, 2], [0, 2]])

    def test_04_mixed_predictions(self):
        """Test Case 4: Mixed predictions with both target classes."""
        y_true = [0, 0, 1, 1]
        y_probs = [0.2, 0.8, 0.3, 0.9]
        m = compute_evaluation_metrics(y_true, y_probs, threshold=0.5)

        # y_pred = [0, 1, 0, 1]
        # TN=1, FP=1, FN=1, TP=1
        self.assertEqual(m['accuracy'], 0.5)
        self.assertEqual(m['confusion_matrix']['matrix_2x2'], [[1, 1], [1, 1]])
        self.assertEqual(m['per_class_f1']['non_flooded'], 0.5)
        self.assertEqual(m['per_class_f1']['flooded'], 0.5)
        self.assertEqual(m['macro_f1'], 0.5)
        self.assertEqual(m['roc_auc'], 0.75)

    def test_05_single_class_validation_targets(self):
        """Test Case 5: Targets containing only one class (must NOT fabricate metrics)."""
        # All class 1 (flooded)
        y_true_all_1 = [1, 1, 1, 1]
        y_probs_1 = [0.8, 0.9, 0.7, 0.6]
        m1 = compute_evaluation_metrics(y_true_all_1, y_probs_1, threshold=0.5)

        self.assertEqual(m1['accuracy'], 1.0)
        self.assertIsNone(m1['roc_auc'])  # Strictly undefined, NOT 0.5!
        self.assertIsNone(m1['macro_f1'])  # Undefined because class 0 has no support
        self.assertIsNone(m1['per_class_f1']['non_flooded'])
        self.assertEqual(m1['per_class_f1']['flooded'], 1.0)
        self.assertEqual(m1['confusion_matrix']['matrix_2x2'], [[0, 0], [0, 4]])

        # All class 0 (non_flooded)
        y_true_all_0 = [0, 0, 0, 0]
        y_probs_0 = [0.1, 0.2, 0.3, 0.4]
        m0 = compute_evaluation_metrics(y_true_all_0, y_probs_0, threshold=0.5)

        self.assertEqual(m0['accuracy'], 1.0)
        self.assertIsNone(m0['roc_auc'])  # Strictly undefined
        self.assertIsNone(m0['macro_f1'])  # Undefined because class 1 has no support
        self.assertEqual(m0['per_class_f1']['non_flooded'], 1.0)
        self.assertIsNone(m0['per_class_f1']['flooded'])
        self.assertEqual(m0['confusion_matrix']['matrix_2x2'], [[4, 0], [0, 0]])

    def test_06_empty_and_invalid_inputs(self):
        """Test Case 6: Empty or invalid input handling."""
        # Empty input returns empty dict
        self.assertEqual(compute_evaluation_metrics([], []), {})

        # Length mismatch raises ValueError
        with self.assertRaises(ValueError):
            compute_evaluation_metrics([0, 1], [0.5])

        # Invalid target IDs (e.g. class 2) raises ValueError
        with self.assertRaises(ValueError):
            compute_evaluation_metrics([0, 2], [0.1, 0.9])

    def test_07_confusion_matrix_explicit_class_order(self):
        """Test Case 7: Verify confusion matrix explicit class order [0, 1]."""
        # True: 3 non_flooded (0), 2 flooded (1)
        # Pred: 2 non_flooded, 3 flooded
        y_true = [0, 0, 0, 1, 1]
        y_probs = [0.1, 0.2, 0.8, 0.9, 0.3]
        # Preds:   [0,   0,   1,   1,   0]
        # Class 0: actual 0, pred 0 -> 2 (TN)
        # Class 0: actual 0, pred 1 -> 1 (FP)
        # Class 1: actual 1, pred 0 -> 1 (FN)
        # Class 1: actual 1, pred 1 -> 1 (TP)
        m = compute_evaluation_metrics(y_true, y_probs, threshold=0.5)
        cm = m['confusion_matrix']['matrix_2x2']
        self.assertEqual(cm[0][0], 2)  # TN
        self.assertEqual(cm[0][1], 1)  # FP
        self.assertEqual(cm[1][0], 1)  # FN
        self.assertEqual(cm[1][1], 1)  # TP
        self.assertEqual(m['confusion_matrix']['class_order'], ['non_flooded (0)', 'flooded (1)'])

if __name__ == '__main__':
    unittest.main()

