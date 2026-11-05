"""
CLIMORA Phase 3I — Negative Dataset Review CLI
Command-line interface for human review inspection, progress tracking, and batch workflows.
"""

import sys
import json
import argparse
from pathlib import Path

# Ensure UTF-8 output on Windows
if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8")

TOOL_DIR = Path(__file__).resolve().parent
if str(TOOL_DIR) not in sys.path:
    sys.path.insert(0, str(TOOL_DIR))

from review_manager import NegativeReviewManager, VALID_CATEGORIES, VALID_CONFIDENCES
from server import run_server

def cmd_status(args, mgr: NegativeReviewManager):
    """Displays review progress and statistics."""
    p = mgr.update_progress()
    print("=" * 64)
    print("  CLIMORA Flood10K Negative Dataset Human Review Status")
    print("=" * 64)
    print(f"Total Candidates:     {p['total_candidates']:,}")
    print(f"Reviewed:             {p['reviewed_count']:,} ({p['progress_percentage']}%)")
    print(f"Pending:              {p['pending_count']:,}")
    print(f"Last Updated:         {p['last_updated']}")
    print("-" * 64)
    print("Category Breakdown:")
    for cat, count in p["category_counts"].items():
        bar = "#" * int(count / max(1, p['total_candidates']) * 30)
        print(f"  {cat:<32} {count:>5}  {bar}")
    print("-" * 64)
    print("Confidence Breakdown:")
    for conf, count in p["confidence_counts"].items():
        print(f"  {conf:<15} {count:>5}")
    print("-" * 64)
    print("Source Stream Breakdown:")
    for stream, count in p["source_stream_counts"].items():
        print(f"  {stream:<25} {count:>5}")
    print("=" * 64)

def cmd_inspect(args, mgr: NegativeReviewManager):
    """Inspects a single sample by ID."""
    sample = mgr.get_sample(args.sample_id)
    if not sample:
        print(f"Error: Sample ID '{args.sample_id}' not found.")
        sys.exit(1)

    print("=" * 64)
    print(f"  Sample Details: {sample['sample_id']}")
    print("=" * 64)
    print(f"Source Relative Path:   {sample['source_relative_path']}")
    print(f"Original Filename:      {sample['original_filename']}")
    print(f"Source Stream:          {sample['source_stream']}")
    print(f"Original Label:         {sample['original_dataset_label']}")
    print(f"SHA-256:                {sample['sha256']}")
    print(f"Duplicate Group ID:     {sample.get('duplicate_group_id', 'None')}")
    print("-" * 64)
    print("Provenance & Legal Tenure:")
    prov = sample.get("provenance", {})
    print(f"  Declared License:     {prov.get('declared_license')}")
    print(f"  Rights Status:        {prov.get('rights_verification_status')}")
    print(f"  Commercial Cleared:   {prov.get('commercial_cleared')}")
    print(f"  Provenance URL:       {prov.get('source_provenance_url')}")
    print("-" * 64)
    print("Human Review Status:")
    print(f"  Review Status:        {sample.get('review_status')}")
    print(f"  Relevance Category:   {sample.get('relevance_category')}")
    print(f"  Reviewer Confidence:  {sample.get('reviewer_confidence')}")
    print(f"  Reviewer Notes:       {sample.get('reviewer_notes')}")
    print(f"  Reviewed At:          {sample.get('reviewed_at')}")
    print(f"  Reviewer ID:          {sample.get('reviewer_id')}")
    print("=" * 64)

def cmd_review(args, mgr: NegativeReviewManager):
    """Updates a sample review directly via CLI."""
    try:
        updated = mgr.update_review(
            sample_id=args.sample_id,
            category=args.category,
            confidence=args.confidence,
            notes=args.notes or "",
            reviewer_id=args.reviewer or "cli_reviewer",
            status="reviewed"
        )
        print(f"Successfully recorded review for {args.sample_id}:")
        print(f"  Category:   {updated['relevance_category']}")
        print(f"  Confidence: {updated['reviewer_confidence']}")
        print(f"  Notes:      {updated['reviewer_notes']}")
    except Exception as e:
        print(f"Error updating review: {e}")
        sys.exit(1)

def cmd_reset(args, mgr: NegativeReviewManager):
    """Resets a sample back to pending."""
    try:
        updated = mgr.update_review(
            sample_id=args.sample_id,
            category=None,
            confidence=None,
            notes="",
            reviewer_id=None,
            status="pending"
        )
        print(f"Successfully reset {args.sample_id} to pending status.")
    except Exception as e:
        print(f"Error resetting review: {e}")
        sys.exit(1)

def cmd_export(args, mgr: NegativeReviewManager):
    """Exports reviews to CSV."""
    out_path = Path(args.output) if args.output else None
    exported = mgr.export_csv(out_path)
    print(f"Successfully exported reviews to: {exported}")

def cmd_serve(args, mgr: NegativeReviewManager):
    """Starts the web review server."""
    run_server(host=args.host, port=args.port)

def main():
    parser = argparse.ArgumentParser(description="CLIMORA Negative Dataset Human Review CLI")
    subparsers = parser.add_subparsers(dest="command", required=True)

    # status
    sub_status = subparsers.add_parser("status", help="Show review progress and category distributions")

    # inspect
    sub_inspect = subparsers.add_parser("inspect", help="Inspect a single sample by ID")
    sub_inspect.add_argument("sample_id", help="Sample ID (e.g. F10K_NEG_0001)")

    # review
    sub_review = subparsers.add_parser("review", help="Review a sample directly")
    sub_review.add_argument("sample_id", help="Sample ID")
    sub_review.add_argument("--category", required=True, choices=VALID_CATEGORIES, help="Relevance category")
    sub_review.add_argument("--confidence", required=True, choices=VALID_CONFIDENCES, help="Reviewer confidence")
    sub_review.add_argument("--notes", default="", help="Optional notes")
    sub_review.add_argument("--reviewer", default="cli_reviewer", help="Reviewer identifier")

    # reset
    sub_reset = subparsers.add_parser("reset", help="Reset a sample back to pending")
    sub_reset.add_argument("sample_id", help="Sample ID")

    # export-csv
    sub_export = subparsers.add_parser("export-csv", help="Export reviews to CSV")
    sub_export.add_argument("--output", "-o", default=None, help="Output CSV path")

    # serve
    sub_serve = subparsers.add_parser("serve", help="Launch the web review application")
    sub_serve.add_argument("--host", default="127.0.0.1", help="Host interface (default: 127.0.0.1)")
    sub_serve.add_argument("--port", type=int, default=8088, help="Port (default: 8088)")

    args = parser.parse_args()

    mgr = NegativeReviewManager()

    if args.command == "status":
        cmd_status(args, mgr)
    elif args.command == "inspect":
        cmd_inspect(args, mgr)
    elif args.command == "review":
        cmd_review(args, mgr)
    elif args.command == "reset":
        cmd_reset(args, mgr)
    elif args.command == "export-csv":
        cmd_export(args, mgr)
    elif args.command == "serve":
        cmd_serve(args, mgr)

if __name__ == "__main__":
    main()
