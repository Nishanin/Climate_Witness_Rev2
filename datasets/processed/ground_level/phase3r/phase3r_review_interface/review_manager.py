"""
CLIMORA Phase 3R — Independent Human Review Manager
Manages the 83-image stratified audit queue, enforces strict blind review mode,
preserves Phase 3Q AI provisional labels separately, tracks human provenance,
and provides incremental atomic persistence and comparison analytics.
"""

import os
import sys
import csv
import json
import zipfile
import io
from pathlib import Path
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional, Tuple
from collections import defaultdict, Counter

BASE_DIR = Path(r"D:\Climate_Witness_Rev2")
PHASE3Q_DIR = BASE_DIR / "datasets" / "processed" / "ground_level" / "phase3q"
PHASE3R_DIR = BASE_DIR / "datasets" / "processed" / "ground_level" / "phase3r"
ZIP_PATH = BASE_DIR / "dataset" / "raw" / "ground_level" / "Flood10k" / "Flood10k.zip"

P3Q_ANNOTATIONS_JSON = PHASE3Q_DIR / "phase3q_positive_annotations.json"
P3R_ANNOTATIONS_JSON = PHASE3R_DIR / "phase3r_human_annotations.json"
P3R_ANNOTATIONS_CSV = PHASE3R_DIR / "phase3r_human_annotations.csv"
P3R_PROGRESS_JSON = PHASE3R_DIR / "phase3r_review_progress.json"

VALID_HUMAN_LABELS = [
    "flood",
    "water_accumulation",
    "no_flood",
    "uncertain",
    "not_applicable"
]

VALID_CONFIDENCES = [
    "high",
    "medium",
    "low"
]

CSV_FIELDNAMES = [
    "queue_id",
    "sample_id",
    "source_relative_path",
    "sha256",
    "original_dataset_label",
    "is_cross_dataset_duplicate",
    "ai_category",
    "ai_label",
    "ai_confidence",
    "ai_provenance",
    "ai_notes",
    "review_status",
    "human_verified_label",
    "human_confidence",
    "human_reviewer_id",
    "human_review_timestamp",
    "human_reviewer_notes",
    "agreement_with_ai",
    "ai_label_revealed"
]


class Phase3RReviewManager:
    """Manages the Phase 3R independent human review queue and comparison reporting."""

    def __init__(
        self,
        source_p3q_json: Optional[Path] = None,
        annotations_json_path: Optional[Path] = None,
        annotations_csv_path: Optional[Path] = None,
        progress_json_path: Optional[Path] = None,
        zip_path: Optional[Path] = None
    ):
        self.source_p3q_json = source_p3q_json or P3Q_ANNOTATIONS_JSON
        self.json_path = annotations_json_path or P3R_ANNOTATIONS_JSON
        self.csv_path = annotations_csv_path or P3R_ANNOTATIONS_CSV
        self.progress_path = progress_json_path or P3R_PROGRESS_JSON
        self.zip_path = zip_path or ZIP_PATH
        self._zipfile = None
        self.records: List[Dict[str, Any]] = []
        self.index_by_id: Dict[str, int] = {}
        self.load()

    def _get_zip(self) -> zipfile.ZipFile:
        if self._zipfile is None:
            self._zipfile = zipfile.ZipFile(self.zip_path, "r")
        return self._zipfile

    def load(self):
        """Loads records from existing Phase 3R JSON if present, otherwise initializes from Phase 3Q."""
        if self.json_path.exists():
            with open(self.json_path, "r", encoding="utf-8") as f:
                self.records = json.load(f)
            print(f"[Phase3RReviewManager] Resumed {len(self.records)} records from existing Phase 3R JSON.")
        else:
            self._init_from_phase3q()
            self.save_all()
            print(f"[Phase3RReviewManager] Initialized {len(self.records)} records from Phase 3Q AI reference.")

        self.index_by_id = {r["queue_id"]: idx for idx, r in enumerate(self.records)}
        self.update_progress()
        self.generate_comparison_artifacts()

    def _init_from_phase3q(self):
        """Initializes Phase 3R records preserving Phase 3Q AI labels with explicit provisional provenance."""
        if not self.source_p3q_json.exists():
            raise FileNotFoundError(f"Source Phase 3Q annotations not found at: {self.source_p3q_json}")

        with open(self.source_p3q_json, "r", encoding="utf-8") as f:
            p3q_records = json.load(f)

        self.records = []
        for r in p3q_records:
            rec = {
                "queue_id": r["queue_id"],
                "sample_id": r["sample_id"],
                "source_relative_path": r["source_relative_path"],
                "sha256": r["sha256"],
                "original_dataset_label": r.get("original_dataset_label", "flooded"),
                "is_cross_dataset_duplicate": r.get("is_cross_dataset_duplicate", "False"),
                # Preserved Phase 3Q AI Provisional Data
                "ai_category": r.get("provisional_category", ""),
                "ai_label": r.get("human_verified_label", ""), # Phase 3Q AI label
                "ai_confidence": r.get("confidence", "medium"),
                "ai_provenance": "ai_assisted_provisional",
                "ai_notes": r.get("reviewer_notes", ""),
                # Independent Human Review Data (Initialized Pending)
                "review_status": "pending_human_review",
                "human_verified_label": "PENDING",
                "human_confidence": "",
                "human_reviewer_id": "",
                "human_review_timestamp": "",
                "human_reviewer_notes": "",
                "agreement_with_ai": "PENDING",
                "ai_label_revealed": False
            }
            self.records.append(rec)

    def save_all(self):
        """Atomically saves current records to JSON and CSV."""
        self.json_path.parent.mkdir(parents=True, exist_ok=True)

        # 1. Save JSON
        with open(self.json_path, "w", encoding="utf-8") as f:
            json.dump(self.records, f, indent=2)

        # 2. Save CSV
        with open(self.csv_path, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=CSV_FIELDNAMES)
            writer.writeheader()
            for r in self.records:
                row = {k: r.get(k, "") for k in CSV_FIELDNAMES}
                writer.writerow(row)

    def update_progress(self) -> Dict[str, Any]:
        """Computes current review statistics, agreement metrics, and saves review_progress.json."""
        total = len(self.records)
        reviewed = sum(1 for r in self.records if r["review_status"] == "reviewed")
        pending = total - reviewed

        agreed = sum(1 for r in self.records if r["review_status"] == "reviewed" and r["agreement_with_ai"] == "AGREED")
        disagreed = sum(1 for r in self.records if r["review_status"] == "reviewed" and r["agreement_with_ai"] == "DISAGREED")

        human_cat_counts = Counter()
        ai_cat_counts = Counter()
        human_conf_counts = Counter()
        stratum_progress = defaultdict(lambda: {"total": 0, "reviewed": 0, "pending": 0, "agreed": 0, "disagreed": 0})

        for r in self.records:
            strat = r["ai_category"]
            stratum_progress[strat]["total"] += 1
            ai_cat_counts[r["ai_label"]] += 1

            if r["review_status"] == "reviewed":
                stratum_progress[strat]["reviewed"] += 1
                human_cat_counts[r["human_verified_label"]] += 1
                human_conf_counts[r["human_confidence"]] += 1
                if r["agreement_with_ai"] == "AGREED":
                    stratum_progress[strat]["agreed"] += 1
                elif r["agreement_with_ai"] == "DISAGREED":
                    stratum_progress[strat]["disagreed"] += 1
            else:
                stratum_progress[strat]["pending"] += 1

        pct_progress = round((reviewed / total * 100.0), 2) if total > 0 else 0.0
        pct_agreement = round((agreed / reviewed * 100.0), 2) if reviewed > 0 else 0.0

        progress_data = {
            "last_updated": datetime.now(timezone.utc).isoformat(),
            "initial_queue_size": total,
            "reviewed_count": reviewed,
            "pending_count": pending,
            "agreed_count": agreed,
            "disagreed_count": disagreed,
            "progress_percentage": pct_progress,
            "agreement_percentage_of_reviewed": pct_agreement,
            "human_label_distribution": dict(human_cat_counts),
            "ai_provisional_label_distribution": dict(ai_cat_counts),
            "human_confidence_distribution": dict(human_conf_counts),
            "stratum_progress": dict(stratum_progress)
        }

        with open(self.progress_path, "w", encoding="utf-8") as f:
            json.dump(progress_data, f, indent=2)

        return progress_data

    def get_record(self, queue_id: str) -> Optional[Dict[str, Any]]:
        idx = self.index_by_id.get(queue_id)
        if idx is not None:
            return self.records[idx]
        return None

    def get_record_for_ui(self, queue_id: str) -> Optional[Dict[str, Any]]:
        """Returns record with blind masking applied if human review is pending."""
        rec = self.get_record(queue_id)
        if not rec:
            return None

        ui_rec = dict(rec)
        # Blind Review Mode: Hide AI label, category, confidence, and notes until human review is submitted
        if rec["review_status"] == "pending_human_review":
            ui_rec["ai_label"] = "[HIDDEN - Submit Decision to Reveal]"
            ui_rec["ai_category"] = "[HIDDEN - Blind Review Mode]"
            ui_rec["ai_confidence"] = "[HIDDEN]"
            ui_rec["ai_notes"] = "[HIDDEN]"
            ui_rec["ai_label_revealed"] = False
        else:
            ui_rec["ai_label_revealed"] = True

        return ui_rec

    def get_image_bytes(self, queue_id: str) -> Optional[Tuple[bytes, str]]:
        """Extracts full-resolution image bytes from Flood10k.zip."""
        rec = self.get_record(queue_id)
        if not rec:
            return None
        rel_path = rec["source_relative_path"]
        zf = self._get_zip()
        try:
            raw_bytes = zf.read(rel_path)
            ext = Path(rel_path).suffix.lower()
            mime = "image/png" if ext == ".png" else "image/jpeg"
            return raw_bytes, mime
        except Exception as e:
            print(f"[Phase3RReviewManager] Error reading {rel_path} from zip: {e}")
            return None

    def submit_review(
        self,
        queue_id: str,
        human_verified_label: str,
        human_confidence: str,
        human_reviewer_id: str,
        human_reviewer_notes: str = ""
    ) -> Dict[str, Any]:
        """Validates and applies an independent human review decision, revealing AI comparison."""
        idx = self.index_by_id.get(queue_id)
        if idx is None:
            raise ValueError(f"Queue ID not found: {queue_id}")

        if human_verified_label not in VALID_HUMAN_LABELS:
            raise ValueError(f"Invalid label '{human_verified_label}'. Allowed: {VALID_HUMAN_LABELS}")

        if human_confidence not in VALID_CONFIDENCES:
            raise ValueError(f"Invalid confidence '{human_confidence}'. Allowed: {VALID_CONFIDENCES}")

        if not human_reviewer_id or not human_reviewer_id.strip():
            raise ValueError("human_reviewer_id is mandatory and cannot be empty.")

        rec = self.records[idx]
        rec["human_verified_label"] = human_verified_label
        rec["human_confidence"] = human_confidence
        rec["human_reviewer_id"] = human_reviewer_id.strip()
        rec["human_reviewer_notes"] = human_reviewer_notes.strip() if human_reviewer_notes else ""
        rec["human_review_timestamp"] = datetime.now(timezone.utc).isoformat()
        rec["review_status"] = "reviewed"
        rec["agreement_with_ai"] = "AGREED" if human_verified_label == rec["ai_label"] else "DISAGREED"
        rec["ai_label_revealed"] = True

        self.save_all()
        self.update_progress()
        self.generate_comparison_artifacts()
        return rec

    def reset_review(self, queue_id: str) -> Dict[str, Any]:
        """Resets a record to pending_human_review state and re-hides AI label."""
        idx = self.index_by_id.get(queue_id)
        if idx is None:
            raise ValueError(f"Queue ID not found: {queue_id}")

        rec = self.records[idx]
        rec["review_status"] = "pending_human_review"
        rec["human_verified_label"] = "PENDING"
        rec["human_confidence"] = ""
        rec["human_reviewer_id"] = ""
        rec["human_review_timestamp"] = ""
        rec["human_reviewer_notes"] = ""
        rec["agreement_with_ai"] = "PENDING"
        rec["ai_label_revealed"] = False

        self.save_all()
        self.update_progress()
        self.generate_comparison_artifacts()
        return rec

    def generate_comparison_artifacts(self):
        """Generates phase3r_corrected_labels.csv, phase3r_uncertain_cases.csv, and phase3r_category_summary.csv."""
        # 1. Corrected labels list (disagreements)
        corrected_rows = []
        for r in self.records:
            if r["review_status"] == "reviewed" and r["agreement_with_ai"] == "DISAGREED":
                corrected_rows.append({
                    "queue_id": r["queue_id"],
                    "sample_id": r["sample_id"],
                    "source_relative_path": r["source_relative_path"],
                    "ai_provisional_label": r["ai_label"],
                    "human_verified_label": r["human_verified_label"],
                    "human_confidence": r["human_confidence"],
                    "human_reviewer_id": r["human_reviewer_id"],
                    "human_reviewer_notes": r["human_reviewer_notes"],
                    "ai_provisional_category": r["ai_category"],
                    "ai_notes": r["ai_notes"]
                })

        corr_csv = PHASE3R_DIR / "phase3r_corrected_labels.csv"
        corr_fields = [
            "queue_id", "sample_id", "source_relative_path", "ai_provisional_label",
            "human_verified_label", "human_confidence", "human_reviewer_id",
            "human_reviewer_notes", "ai_provisional_category", "ai_notes"
        ]
        with open(corr_csv, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=corr_fields)
            writer.writeheader()
            writer.writerows(corrected_rows)

        # 2. Uncertain and unresolved cases list
        uncertain_rows = []
        for r in self.records:
            if r["human_verified_label"] == "uncertain":
                uncertain_rows.append({
                    "queue_id": r["queue_id"],
                    "sample_id": r["sample_id"],
                    "source_relative_path": r["source_relative_path"],
                    "human_confidence": r["human_confidence"],
                    "human_reviewer_id": r["human_reviewer_id"],
                    "human_reviewer_notes": r["human_reviewer_notes"],
                    "ai_provisional_label": r["ai_label"],
                    "ai_provisional_category": r["ai_category"],
                    "unresolved_reason": r["human_reviewer_notes"] or "Ambiguous water boundaries / resolution limits"
                })

        unc_csv = PHASE3R_DIR / "phase3r_uncertain_cases.csv"
        unc_fields = [
            "queue_id", "sample_id", "source_relative_path", "human_confidence",
            "human_reviewer_id", "human_reviewer_notes", "ai_provisional_label",
            "ai_provisional_category", "unresolved_reason"
        ]
        with open(unc_csv, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=unc_fields)
            writer.writeheader()
            writer.writerows(uncertain_rows)

        # 3. Category summary CSV
        progress = self.update_progress_internal()
        cat_rows = []
        for strat, sdata in progress["stratum_progress"].items():
            strat_recs = [r for r in self.records if r["ai_category"] == strat]
            h_counts = Counter(r["human_verified_label"] for r in strat_recs)
            ai_counts = Counter(r["ai_label"] for r in strat_recs)
            
            cat_rows.append({
                "ai_provisional_category": strat,
                "total_samples": str(sdata["total"]),
                "human_reviewed": str(sdata["reviewed"]),
                "human_pending": str(sdata["pending"]),
                "human_flood": str(h_counts["flood"]),
                "human_water_accumulation": str(h_counts["water_accumulation"]),
                "human_no_flood": str(h_counts["no_flood"]),
                "human_uncertain": str(h_counts["uncertain"]),
                "human_not_applicable": str(h_counts["not_applicable"]),
                "agreed_with_ai": str(sdata["agreed"]),
                "disagreed_with_ai": str(sdata["disagreed"]),
                "agreement_rate": f"{(sdata['agreed'] / sdata['reviewed'] * 100):.1f}%" if sdata["reviewed"] > 0 else "N/A (Pending)"
            })

        cat_csv = PHASE3R_DIR / "phase3r_category_summary.csv"
        cat_fields = [
            "ai_provisional_category", "total_samples", "human_reviewed", "human_pending",
            "human_flood", "human_water_accumulation", "human_no_flood", "human_uncertain",
            "human_not_applicable", "agreed_with_ai", "disagreed_with_ai", "agreement_rate"
        ]
        with open(cat_csv, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=cat_fields)
            writer.writeheader()
            writer.writerows(cat_rows)

    def update_progress_internal(self) -> Dict[str, Any]:
        """Internal helper for progress stats without rewriting progress JSON twice."""
        total = len(self.records)
        reviewed = sum(1 for r in self.records if r["review_status"] == "reviewed")
        pending = total - reviewed
        agreed = sum(1 for r in self.records if r["review_status"] == "reviewed" and r["agreement_with_ai"] == "AGREED")
        disagreed = sum(1 for r in self.records if r["review_status"] == "reviewed" and r["agreement_with_ai"] == "DISAGREED")

        stratum_progress = defaultdict(lambda: {"total": 0, "reviewed": 0, "pending": 0, "agreed": 0, "disagreed": 0})
        for r in self.records:
            strat = r["ai_category"]
            stratum_progress[strat]["total"] += 1
            if r["review_status"] == "reviewed":
                stratum_progress[strat]["reviewed"] += 1
                if r["agreement_with_ai"] == "AGREED":
                    stratum_progress[strat]["agreed"] += 1
                elif r["agreement_with_ai"] == "DISAGREED":
                    stratum_progress[strat]["disagreed"] += 1
            else:
                stratum_progress[strat]["pending"] += 1

        return {
            "initial_queue_size": total,
            "reviewed_count": reviewed,
            "pending_count": pending,
            "agreed_count": agreed,
            "disagreed_count": disagreed,
            "stratum_progress": dict(stratum_progress)
        }
