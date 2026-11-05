"""
CLIMORA Phase 3R — Independent Human Review CLI
Command-line interface for monitoring review progress, managing queues, and launching the blind review server.
"""

import sys
import argparse
from pathlib import Path

INTERFACE_DIR = Path(__file__).resolve().parent
if str(INTERFACE_DIR) not in sys.path:
    sys.path.insert(0, str(INTERFACE_DIR))

from review_manager import Phase3RReviewManager
from server import run_server


def cmd_status(args):
    mgr = Phase3RReviewManager()
    progress = mgr.update_progress()

    print("=" * 68)
    print("  CLIMORA Phase 3R — Independent Human Review Status")
    print("=" * 68)
    print(f"  Last Updated:                  {progress['last_updated']}")
    print(f"  Initial Review Queue Size:     {progress['initial_queue_size']}")
    print(f"  Human-Reviewed Records:        {progress['reviewed_count']}")
    print(f"  Pending Human Review:          {progress['pending_count']}")
    print(f"  Agreed with AI Prediction:     {progress['agreed_count']}")
    print(f"  Disagreed (Corrected):         {progress['disagreed_count']}")
    print(f"  Review Progress:               {progress['progress_percentage']}%")
    if progress['reviewed_count'] > 0:
        print(f"  Agreement Rate (Reviewed):     {progress['agreement_percentage_of_reviewed']}%")
    else:
        print("  Agreement Rate (Reviewed):     N/A (Pending review completion)")
    print("-" * 68)
    print("  Human Label Distribution:")
    for lbl, cnt in progress.get("human_label_distribution", {}).items():
        print(f"    - {lbl}: {cnt}")
    if not progress.get("human_label_distribution"):
        print("    (No human reviews recorded yet)")

    print("-" * 68)
    print("  Preserved Phase 3Q AI Label Reference Distribution:")
    for lbl, cnt in progress.get("ai_provisional_label_distribution", {}).items():
        print(f"    - {lbl}: {cnt}")

    print("-" * 68)
    print("  Stratum Progress:")
    for strat, data in progress.get("stratum_progress", {}).items():
        print(f"    - {strat:32s}: Total {data['total']:2d} | Rev {data['reviewed']:2d} | Pend {data['pending']:2d} | Agr {data['agreed']:2d} | Dis {data['disagreed']:2d}")
    print("=" * 68)


def cmd_serve(args):
    run_server(port=args.port, host=args.host)


def cmd_export(args):
    mgr = Phase3RReviewManager()
    mgr.generate_comparison_artifacts()
    print("[CLIMORA Phase 3R] Successfully generated comparison artifacts:")
    print("  - datasets/processed/ground_level/phase3r/phase3r_category_summary.csv")
    print("  - datasets/processed/ground_level/phase3r/phase3r_corrected_labels.csv")
    print("  - datasets/processed/ground_level/phase3r/phase3r_uncertain_cases.csv")


def main():
    parser = argparse.ArgumentParser(description="CLIMORA Phase 3R Review Interface CLI")
    subparsers = parser.add_subparsers(dest="command", help="Available subcommands")

    # status
    p_status = subparsers.add_parser("status", help="Display current human review progress")
    p_status.set_defaults(func=cmd_status)

    # serve
    p_serve = subparsers.add_parser("serve", help="Launch the local review web server")
    p_serve.add_argument("--port", type=int, default=8086, help="Port to bind server (default: 8086)")
    p_serve.add_argument("--host", type=str, default="127.0.0.1", help="Host interface (default: 127.0.0.1)")
    p_serve.set_defaults(func=cmd_serve)

    # export
    p_export = subparsers.add_parser("export", help="Re-export category summary and comparison CSVs")
    p_export.set_defaults(func=cmd_export)

    args = parser.parse_args()
    if not args.command:
        parser.print_help()
        sys.exit(1)

    args.func(args)


if __name__ == "__main__":
    main()

