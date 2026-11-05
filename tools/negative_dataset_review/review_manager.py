import os
import sys
import csv
import json
import time
import zipfile
import io
from pathlib import Path
from typing import Dict, Any, List, Optional

BASE_DIR = Path(r"D:\Climate_Witness_Rev2")
ANNOTATIONS_DIR = BASE_DIR / "datasets" / "annotations" / "flood10k_negative_review"
ZIP_PATH = BASE_DIR / "dataset" / "raw" / "ground_level" / "Flood10k" / "Flood10k.zip"

MANIFEST_PATH = ANNOTATIONS_DIR / "negative_review_manifest.csv"
ANNOTATIONS_PATH = ANNOTATIONS_DIR / "negative_review_annotations.json"
PROGRESS_PATH = ANNOTATIONS_DIR / "review_progress.json"

VALID_CATEGORIES = [
    "dry_street",
    "wet_street_no_flood",
    "ordinary_puddle",
    "other_outdoor_scene",
    "indoor_scene",
    "graphic_or_screenshot",
    "irrelevant_or_non_photographic",
    "uncertain"
]

VALID_CONFIDENCES = ["high", "medium", "low"]
VALID_STATUSES = ["pending", "reviewed"]

class NegativeReviewManager:
    """Manages Flood10K normal candidate human reviews, persistence, and exports."""

    def __init__(self, annotations_path: Optional[Path] = None, zip_path: Optional[Path] = None):
        self.annotations_path = annotations_path or ANNOTATIONS_PATH
        self.manifest_path = MANIFEST_PATH
        self.progress_path = PROGRESS_PATH
        self.zip_path = zip_path or ZIP_PATH
        self._zipfile = None
        self.records: List[Dict[str, Any]] = []
        self.index_by_id: Dict[str, int] = {}
        self.load()

    def _get_zip(self):
        if self._zipfile is None:
            self._zipfile = zipfile.ZipFile(self.zip_path, 'r')
        return self._zipfile

    def load(self):
        """Loads records from annotations JSON."""
        if not self.annotations_path.exists():
            raise FileNotFoundError(f"Annotations file not found: {self.annotations_path}")
        with open(self.annotations_path, 'r', encoding='utf-8') as f:
            self.records = json.load(f)
        self.index_by_id = {r['sample_id']: i for i, r in enumerate(self.records)}

    def save(self):
        """Saves records to JSON and updates progress JSON."""
        with open(self.annotations_path, 'w', encoding='utf-8') as f:
            json.dump(self.records, f, indent=2)
        self.update_progress()

    def update_progress(self) -> Dict[str, Any]:
        """Calculates and saves progress statistics."""
        total = len(self.records)
        reviewed = sum(1 for r in self.records if r['review_status'] == 'reviewed')
        pending = total - reviewed
        pct = round(reviewed / total * 100, 2) if total > 0 else 0.0

        cat_counts = {c: 0 for c in VALID_CATEGORIES}
        cat_counts['unassigned'] = 0
        for r in self.records:
            cat = r.get('relevance_category')
            if cat in cat_counts:
                cat_counts[cat] += 1
            else:
                cat_counts['unassigned'] += 1

        conf_counts = {c: 0 for c in VALID_CONFIDENCES}
        conf_counts['unassigned'] = 0
        for r in self.records:
            conf = r.get('reviewer_confidence')
            if conf in conf_counts:
                conf_counts[conf] += 1
            else:
                conf_counts['unassigned'] += 1

        stream_counts = {}
        for r in self.records:
            s = r.get('source_stream', 'unknown')
            stream_counts[s] = stream_counts.get(s, 0) + 1

        payload = {
            'dataset_name': 'Flood10K Normal Negative Candidates',
            'schema_version': '1.0.0',
            'total_candidates': total,
            'reviewed_count': reviewed,
            'pending_count': pending,
            'progress_percentage': pct,
            'category_counts': cat_counts,
            'confidence_counts': conf_counts,
            'source_stream_counts': stream_counts,
            'last_updated': time.strftime('%Y-%m-%dT%H:%M:%SZ')
        }

        with open(self.progress_path, 'w', encoding='utf-8') as f:
            json.dump(payload, f, indent=2)
        return payload

    def get_sample(self, sample_id: str) -> Optional[Dict[str, Any]]:
        idx = self.index_by_id.get(sample_id)
        if idx is not None:
            return self.records[idx]
        return None

    def get_image_bytes(self, sample_id: str) -> Optional[bytes]:
        sample = self.get_sample(sample_id)
        if not sample:
            return None
        rel_p = sample['source_relative_path']
        zf = self._get_zip()
        try:
            return zf.read(rel_p)
        except Exception:
            return None

    def update_review(
        self,
        sample_id: str,
        category: Optional[str],
        confidence: Optional[str],
        notes: str = "",
        reviewer_id: Optional[str] = "human_reviewer",
        status: str = "reviewed"
    ) -> Dict[str, Any]:
        """Updates a single sample review with validation."""
        idx = self.index_by_id.get(sample_id)
        if idx is None:
            raise KeyError(f"Sample not found: {sample_id}")

        if status not in VALID_STATUSES:
            raise ValueError(f"Invalid status: {status}")

        if status == "reviewed":
            if category not in VALID_CATEGORIES:
                raise ValueError(f"Invalid category '{category}'. Must be one of {VALID_CATEGORIES}")
            if confidence not in VALID_CONFIDENCES:
                raise ValueError(f"Invalid confidence '{confidence}'. Must be one of {VALID_CONFIDENCES}")
        elif status == "pending":
            category = None
            confidence = None

        record = self.records[idx]
        record['review_status'] = status
        record['relevance_category'] = category
        record['reviewer_confidence'] = confidence
        record['reviewer_notes'] = notes
        record['reviewer_id'] = reviewer_id if status == "reviewed" else None
        record['reviewed_at'] = time.strftime('%Y-%m-%dT%H:%M:%SZ') if status == "reviewed" else None

        self.save()
        return record

    def export_csv(self, output_path: Optional[Path] = None) -> Path:
        """Exports current reviews to CSV."""
        out_p = output_path or (ANNOTATIONS_DIR / "negative_review_annotations.csv")
        fieldnames = [
            'sample_id',
            'source_relative_path',
            'original_filename',
            'original_dataset_label',
            'source_stream',
            'sha256',
            'duplicate_group_id',
            'declared_license',
            'source_provenance_url',
            'rights_verification_status',
            'commercial_cleared',
            'review_status',
            'relevance_category',
            'reviewer_confidence',
            'reviewer_notes',
            'reviewed_at',
            'reviewer_id'
        ]

        with open(out_p, 'w', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            for r in self.records:
                prov = r.get('provenance', {})
                row = {
                    'sample_id': r['sample_id'],
                    'source_relative_path': r['source_relative_path'],
                    'original_filename': r['original_filename'],
                    'original_dataset_label': r['original_dataset_label'],
                    'source_stream': r['source_stream'],
                    'sha256': r['sha256'],
                    'duplicate_group_id': r.get('duplicate_group_id', ''),
                    'declared_license': prov.get('declared_license', ''),
                    'source_provenance_url': prov.get('source_provenance_url', ''),
                    'rights_verification_status': prov.get('rights_verification_status', ''),
                    'commercial_cleared': str(prov.get('commercial_cleared', False)),
                    'review_status': r.get('review_status', 'pending'),
                    'relevance_category': r.get('relevance_category') or '',
                    'reviewer_confidence': r.get('reviewer_confidence') or '',
                    'reviewer_notes': r.get('reviewer_notes', ''),
                    'reviewed_at': r.get('reviewed_at') or '',
                    'reviewer_id': r.get('reviewer_id') or ''
                }
                writer.writerow(row)
        return out_p

    def filter_samples(
        self,
        status: Optional[str] = None,
        category: Optional[str] = None,
        stream: Optional[str] = None,
        query: Optional[str] = None,
        limit: int = 50,
        offset: int = 0
    ) -> Dict[str, Any]:
        """Filters samples for UI display and navigation."""
        res = []
        for r in self.records:
            if status and r.get('review_status') != status:
                continue
            if category and r.get('relevance_category') != category:
                continue
            if stream and r.get('source_stream') != stream:
                continue
            if query:
                q = query.lower()
                matches = (
                    q in r['sample_id'].lower() or
                    q in r['original_filename'].lower() or
                    q in (r.get('reviewer_notes') or '').lower() or
                    q in r.get('source_stream', '').lower()
                )
                if not matches:
                    continue
            res.append(r)

        total_matching = len(res)
        paginated = res[offset: offset + limit]
        return {
            'total_matching': total_matching,
            'offset': offset,
            'limit': limit,
            'samples': paginated
        }

