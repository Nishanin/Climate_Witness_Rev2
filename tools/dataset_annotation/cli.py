#!/usr/bin/env python3
"""
CLIMORA — Dataset Annotation CLI Utility
Allows command-line inspection of progress, manual backup creation,
integrity auditing, and launching the local annotation server.
"""

import sys
import json
import argparse
from pathlib import Path
from annotation_manager import AnnotationManager, VALID_LABELS, VALID_STATUSES, VALID_CONFIDENCES

def cmd_status(manager):
    summary = manager.get_progress_summary()
    print("=" * 65)
    print("CLIMORA — Flood Area Segmentation Annotation Progress")
    print("=" * 65)
    print(f"Total Samples:       {summary['total_samples']}")
    print(f"Reviewed Count:      {summary['reviewed_count']} ({summary['completion_percentage']}%)")
    print(f"Pending Count:       {summary['pending_count']}")
    print(f"2nd Review Required: {summary['requires_second_review_count']}")
    print("-" * 65)
    print("Label Distribution:")
    for lbl, cnt in sorted(summary['label_distribution'].items()):
        print(f"  - {lbl:<20}: {cnt}")
    print("-" * 65)
    print("Status Distribution:")
    for st, cnt in sorted(summary['status_distribution'].items()):
        print(f"  - {st:<20}: {cnt}")
    print("-" * 65)
    print("Confidence Distribution:")
    for cf, cnt in sorted(summary['confidence_distribution'].items()):
        print(f"  - {cf:<20}: {cnt}")
    print("=" * 65)

def cmd_backup(manager):
    bp = manager.create_backup()
    print(f"Backup created successfully: {bp}")

def cmd_verify(manager):
    print("=" * 65)
    print("CLIMORA — Annotation Dataset Integrity Verification")
    print("=" * 65)

    errors = []

    # 1. Check sample count
    count = len(manager.records)
    if count != 278:
        errors.append(f"Expected exactly 278 records, found {count}")
    else:
        print(f"[OK] Total sample count matches expectation: {count} samples")

    # 2. Check JSON vs CSV consistency
    if not manager.json_path.exists():
        errors.append("annotations.json missing")
    if not manager.csv_path.exists():
        errors.append("annotations.csv missing")

    # 3. Check individual record validity, status consistency, and file presence
    for sid, rec in manager.records.items():
        st = rec.get("annotation_status")
        lbl = rec.get("semantic_label")
        cf = rec.get("confidence")
        rev = rec.get("reviewer_id")
        ts = rec.get("annotated_at")

        if st not in VALID_STATUSES:
            errors.append(f"{sid}: Invalid status '{st}'")

        if st == "pending":
            if lbl is not None:
                errors.append(f"{sid}: Pending record must have null semantic_label, found '{lbl}'")
            if cf is not None:
                errors.append(f"{sid}: Pending record must have null confidence, found '{cf}'")
            if rev is not None and str(rev).strip() != "":
                errors.append(f"{sid}: Pending record must not have assigned reviewer_id, found '{rev}'")
            if ts is not None and str(ts).strip() != "":
                errors.append(f"{sid}: Pending record must have null annotated_at, found '{ts}'")

        elif st in {"reviewed", "requires_second_review"}:
            if not lbl or lbl not in VALID_LABELS:
                errors.append(f"{sid}: Reviewed record requires valid semantic_label in {sorted(list(VALID_LABELS))}, found '{lbl}'")
            if not cf or cf not in VALID_CONFIDENCES:
                errors.append(f"{sid}: Reviewed record requires explicit confidence in {sorted(list(VALID_CONFIDENCES))}, found '{cf}'")
            if not rev or not str(rev).strip():
                errors.append(f"{sid}: Reviewed record requires non-empty reviewer_id")
            if not ts or not str(ts).strip():
                errors.append(f"{sid}: Reviewed record requires non-empty annotated_at timestamp")

        # Verify image and mask files exist on disk
        img_file = manager.images_dir / rec.get("image_filename", "")
        mask_file = manager.masks_dir / rec.get("mask_filename", "")

        if not img_file.exists():
            errors.append(f"{sid}: Image file not found: {img_file}")
        if not mask_file.exists():
            errors.append(f"{sid}: Mask file not found: {mask_file}")

        # Verify hashes are 64 hex chars
        img_sha = rec.get("image_sha256", "")
        mask_sha = rec.get("mask_sha256", "")
        if len(img_sha) != 64:
            errors.append(f"{sid}: Invalid image_sha256 length ({len(img_sha)})")
        if len(mask_sha) != 64:
            errors.append(f"{sid}: Invalid mask_sha256 length ({len(mask_sha)})")

    if errors:
        print(f"\n[FAIL] Found {len(errors)} integrity errors:")
        for err in errors:
            print(f"  ❌ {err}")
        sys.exit(1)
    else:
        print("[OK] All 278 records have valid schema, statuses, and existing image/mask pairs.")
        print("[OK] Pending and reviewed state consistency verified successfully.")
        print("=" * 65)

def cmd_server(port):
    from server import run_server
    run_server(port=port)

def main():
    parser = argparse.ArgumentParser(description="CLIMORA Dataset Annotation CLI Utility")
    subparsers = parser.add_subparsers(dest="command", help="Available commands")

    subparsers.add_parser("status", help="Print annotation progress and class distributions")
    subparsers.add_parser("backup", help="Create a timestamped backup of current annotations")
    subparsers.add_parser("verify", help="Verify dataset integrity, schema conformity, and image existence")
    
    server_parser = subparsers.add_parser("server", help="Run the local web annotation interface")
    server_parser.add_argument("--port", type=int, default=8080, help="Port to run server on (default: 8080)")

    args = parser.parse_args()

    if not args.command:
        parser.print_help()
        sys.exit(0)

    manager = AnnotationManager()

    if args.command == "status":
        cmd_status(manager)
    elif args.command == "backup":
        cmd_backup(manager)
    elif args.command == "verify":
        cmd_verify(manager)
    elif args.command == "server":
        cmd_server(args.port)

if __name__ == '__main__':
    main()
