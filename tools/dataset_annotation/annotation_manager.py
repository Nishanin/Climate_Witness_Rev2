import os
import sys
import csv
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path

VALID_LABELS = {"flood", "water_accumulation", "no_flood", "uncertain", "not_applicable"}
VALID_STATUSES = {"pending", "reviewed", "requires_second_review"}
VALID_CONFIDENCES = {"high", "medium", "low"}

class AnnotationManager:
    def __init__(self, repo_root=None):
        if repo_root is None:
            # D:/Climate_Witness_Rev2
            self.repo_root = Path(__file__).resolve().parents[2]
        else:
            self.repo_root = Path(repo_root)

        self.curation_manifest_path = self.repo_root / "datasets/processed/flood_area_segmentation/manifests/curation_manifest.csv"
        self.images_dir = self.repo_root / "datasets/processed/flood_area_segmentation/images"
        self.masks_dir = self.repo_root / "datasets/processed/flood_area_segmentation/masks"
        
        self.annotation_dir = self.repo_root / "datasets/annotations/flood_area_segmentation"
        self.backup_dir = self.annotation_dir / "backups"
        self.json_path = self.annotation_dir / "annotations.json"
        self.csv_path = self.annotation_dir / "annotations.csv"
        self.progress_path = self.annotation_dir / "annotation_progress.json"

        self.records = {} # sample_id -> dict
        self._ensure_initialized()

    def _ensure_initialized(self):
        self.annotation_dir.mkdir(parents=True, exist_ok=True)
        self.backup_dir.mkdir(parents=True, exist_ok=True)

        if not self.curation_manifest_path.exists():
            raise FileNotFoundError(f"Curation manifest not found: {self.curation_manifest_path}")

        # 1. Read base samples from curation manifest
        manifest_samples = {}
        with open(self.curation_manifest_path, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                sid = row["sample_id"]
                manifest_samples[sid] = row

        # 2. Check if annotations.json exists
        existing_annotations = {}
        if self.json_path.exists():
            try:
                with open(self.json_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    for item in data:
                        existing_annotations[item["image_id"]] = item
            except Exception as e:
                print(f"Warning: could not read existing annotations.json: {e}")

        # 3. Merge or initialize
        now_iso = datetime.now(timezone.utc).isoformat()
        merged_records = {}

        for sid, row in manifest_samples.items():
            if sid in existing_annotations:
                # Existing record found
                rec = existing_annotations[sid]
                # Ensure all immutable metadata fields match manifest
                rec["image_filename"] = row["curated_image_filename"]
                rec["mask_filename"] = row["curated_mask_filename"]
                rec["image_sha256"] = row["image_sha256"]
                rec["mask_sha256"] = row["mask_sha256"]
                rec["image_width"] = int(row["width"])
                rec["image_height"] = int(row["height"])
                rec["water_pixel_percentage"] = float(row["water_percentage"])

                # Normalization check: Pending records must NOT have confidence, label, or reviewer
                status = rec.get("annotation_status", "pending")
                if status == "pending":
                    rec["semantic_label"] = None
                    rec["confidence"] = None
                    rec["reviewer_id"] = None
                    rec["reviewer_notes"] = ""
                    rec["annotated_at"] = None
                else:
                    # Preserve every reviewed record and its existing valid annotation
                    pass

                merged_records[sid] = rec
            else:
                # Initialize new pending record: no confidence, no label, no reviewer
                merged_records[sid] = {
                    "image_id": sid,
                    "image_filename": row["curated_image_filename"],
                    "mask_filename": row["curated_mask_filename"],
                    "image_sha256": row["image_sha256"],
                    "mask_sha256": row["mask_sha256"],
                    "image_width": int(row["width"]),
                    "image_height": int(row["height"]),
                    "water_pixel_percentage": float(row["water_percentage"]),
                    "semantic_label": None,
                    "reviewer_id": None,
                    "annotation_status": "pending",
                    "confidence": None,
                    "reviewer_notes": "",
                    "annotated_at": None,
                    "updated_at": now_iso
                }

        self.records = merged_records
        # Save both JSON and CSV
        self._save_files(create_backup_on_first_init=False)

    def _save_files(self, create_backup_on_first_init=False):
        records_list = sorted(self.records.values(), key=lambda r: r["image_id"])

        # 1. Atomic write annotations.json
        tmp_json = self.json_path.with_suffix(".tmp")
        with open(tmp_json, "w", encoding="utf-8") as f:
            json.dump(records_list, f, indent=2)
        os.replace(tmp_json, self.json_path)

        # 2. Atomic write annotations.csv
        fieldnames = [
            "image_id", "image_filename", "mask_filename", "image_sha256", "mask_sha256",
            "image_width", "image_height", "water_pixel_percentage", "semantic_label",
            "reviewer_id", "annotation_status", "confidence", "reviewer_notes",
            "annotated_at", "updated_at"
        ]
        tmp_csv = self.csv_path.with_suffix(".tmp")
        with open(tmp_csv, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            for r in records_list:
                row_copy = dict(r)
                if row_copy.get("semantic_label") is None:
                    row_copy["semantic_label"] = ""
                if row_copy.get("annotated_at") is None:
                    row_copy["annotated_at"] = ""
                if row_copy.get("confidence") is None:
                    row_copy["confidence"] = ""
                if row_copy.get("reviewer_id") is None:
                    row_copy["reviewer_id"] = ""
                writer.writerow(row_copy)
        os.replace(tmp_csv, self.csv_path)

        # 3. Update progress.json
        progress = self.get_progress_summary()
        tmp_prog = self.progress_path.with_suffix(".tmp")
        with open(tmp_prog, "w", encoding="utf-8") as f:
            json.dump(progress, f, indent=2)
        os.replace(tmp_prog, self.progress_path)

    def get_progress_summary(self):
        total = len(self.records)
        label_dist = {lbl: 0 for lbl in VALID_LABELS}
        status_dist = {st: 0 for st in VALID_STATUSES}
        confidence_dist = {cf: 0 for cf in VALID_CONFIDENCES}

        for r in self.records.values():
            lbl = r["semantic_label"]
            st = r["annotation_status"]
            cf = r.get("confidence")

            if lbl in label_dist:
                label_dist[lbl] += 1
            if st in status_dist:
                status_dist[st] += 1

            # Count confidence ONLY for reviewed or requires_second_review records!
            if st in {"reviewed", "requires_second_review"}:
                if cf in confidence_dist:
                    confidence_dist[cf] += 1

        reviewed_total = status_dist["reviewed"] + status_dist["requires_second_review"]

        return {
            "total_samples": total,
            "reviewed_count": reviewed_total,
            "pending_count": status_dist["pending"],
            "requires_second_review_count": status_dist["requires_second_review"],
            "status_distribution": status_dist,
            "label_distribution": label_dist,
            "confidence_distribution": confidence_dist,
            "completion_percentage": round((reviewed_total / total * 100), 2) if total > 0 else 0.0,
            "last_updated": datetime.now(timezone.utc).isoformat()
        }

    def get_sample(self, sample_id):
        return self.records.get(sample_id)

    def get_all_samples(self, filter_status=None, filter_label=None):
        items = sorted(self.records.values(), key=lambda r: r["image_id"])
        if filter_status and filter_status != "all":
            items = [it for it in items if it["annotation_status"] == filter_status]
        if filter_label and filter_label != "all":
            items = [it for it in items if it["semantic_label"] == filter_label]
        return items

    def save_annotation(self, sample_id, label, reviewer_id, confidence, status="reviewed", notes=""):
        if sample_id not in self.records:
            raise KeyError(f"Sample ID {sample_id} not found in dataset!")

        if status not in VALID_STATUSES:
            raise ValueError(f"Invalid status '{status}'. Allowed: {sorted(list(VALID_STATUSES))}")

        if status in {"reviewed", "requires_second_review"}:
            if not label or label not in VALID_LABELS:
                raise ValueError(f"Label is required for reviewed samples. Allowed: {sorted(list(VALID_LABELS))}")

            if not confidence or confidence not in VALID_CONFIDENCES:
                raise ValueError(f"Explicit confidence is required for reviewed samples. Allowed: {sorted(list(VALID_CONFIDENCES))}")

            if not reviewer_id or not str(reviewer_id).strip():
                raise ValueError("reviewer_id is required for reviewed samples.")

        rec = self.records[sample_id]
        now_iso = datetime.now(timezone.utc).isoformat()

        if rec["annotated_at"] is None and label is not None:
            rec["annotated_at"] = now_iso

        rec["semantic_label"] = label
        rec["annotation_status"] = status
        rec["confidence"] = confidence
        rec["reviewer_notes"] = notes or ""
        rec["reviewer_id"] = str(reviewer_id).strip() if reviewer_id else None
        rec["updated_at"] = now_iso

        self._save_files()
        return rec

    def clear_annotation(self, sample_id, reviewer_id=None):
        if sample_id not in self.records:
            raise KeyError(f"Sample ID {sample_id} not found!")

        rec = self.records[sample_id]
        now_iso = datetime.now(timezone.utc).isoformat()

        rec["semantic_label"] = None
        rec["annotation_status"] = "pending"
        rec["confidence"] = None
        rec["reviewer_id"] = None
        rec["reviewer_notes"] = ""
        rec["annotated_at"] = None
        rec["updated_at"] = now_iso

        self._save_files()
        return rec

    def create_backup(self):
        now_str = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        backup_path = self.backup_dir / f"annotations_backup_{now_str}.json"
        with open(backup_path, "w", encoding="utf-8") as f:
            json.dump(list(self.records.values()), f, indent=2)
        return backup_path

if __name__ == '__main__':
    mgr = AnnotationManager()
    summary = mgr.get_progress_summary()
    print("Annotation Manager initialized successfully.")
    print("Summary:", json.dumps(summary, indent=2))
