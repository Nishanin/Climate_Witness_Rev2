#!/usr/bin/env python3
"""
CLIMORA — Phase 3A: Dataset Partition and Leakage Verification Suite
Validates all 11 integrity, leakage, and reproducibility checks on generated splits.
"""

import json
import csv
import hashlib
import sys
from pathlib import Path

def get_file_sha256(filepath: Path) -> str:
    h = hashlib.sha256()
    with open(filepath, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()

def verify_all_splits(repo_root: Path) -> dict:
    splits_dir = repo_root / "datasets/processed/flood_area_segmentation/splits"
    annotations_json_path = repo_root / "datasets/annotations/flood_area_segmentation/annotations.json"
    manifest_csv_path = repo_root / "datasets/processed/flood_area_segmentation/manifests/curation_manifest.csv"
    images_dir = repo_root / "datasets/processed/flood_area_segmentation/images"
    masks_dir = repo_root / "datasets/processed/flood_area_segmentation/masks"

    results = {
        "checks_passed": 0,
        "checks_failed": 0,
        "errors": []
    }

    def record_check(name: str, passed: bool, error_msg: str = ""):
        if passed:
            results["checks_passed"] += 1
            print(f"[PASS] Check {results['checks_passed'] + results['checks_failed']}: {name}")
        else:
            results["checks_failed"] += 1
            results["errors"].append(f"{name}: {error_msg}")
            print(f"[FAIL] Check {results['checks_passed'] + results['checks_failed']}: {name} -> {error_msg}")

    # Load source annotations
    with open(annotations_json_path, "r", encoding="utf-8") as f:
        source_annotations = json.load(f)
    source_map = {r["image_id"]: r for r in source_annotations}

    # Load curation manifest
    curation_map = {}
    with open(manifest_csv_path, "r", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            curation_map[r["sample_id"]] = r

    # Load split CSVs
    split_rows = {}
    all_assigned_ids = []
    id_to_partition = {}

    parse_success = True
    for p_name in ["train", "validation", "test"]:
        csv_file = splits_dir / f"{p_name}.csv"
        if not csv_file.exists():
            parse_success = False
            results["errors"].append(f"Missing CSV: {csv_file}")
            continue
        try:
            with open(csv_file, "r", encoding="utf-8") as f:
                reader = list(csv.DictReader(f))
                split_rows[p_name] = reader
                for r in reader:
                    sid = r["sample_id"]
                    all_assigned_ids.append(sid)
                    if sid in id_to_partition:
                        id_to_partition[sid].append(p_name)
                    else:
                        id_to_partition[sid] = [p_name]
        except Exception as e:
            parse_success = False
            results["errors"].append(f"Failed to parse {csv_file}: {e}")

    # Check 10: All three CSV files can be parsed successfully
    record_check("All three CSV files parsed successfully", parse_success)

    # Check 1: Every one of the 278 sample IDs appears exactly once
    c1_passed = len(all_assigned_ids) == 278 and len(set(all_assigned_ids)) == 278
    record_check("Every one of the 278 sample IDs appears exactly once", c1_passed, f"Found {len(all_assigned_ids)} rows, {len(set(all_assigned_ids))} unique")

    # Check 2: No sample is missing
    missing_samples = [sid for sid in source_map if sid not in id_to_partition]
    record_check("No sample is missing", len(missing_samples) == 0, f"Missing: {missing_samples}")

    # Check 3: No sample appears in multiple partitions
    multi_partitions = {sid: parts for sid, parts in id_to_partition.items() if len(parts) > 1}
    record_check("No sample appears in multiple partitions", len(multi_partitions) == 0, f"Multi-partition samples: {multi_partitions}")

    # Check 4: Every image has its corresponding mask on disk and in manifest
    c4_passed = True
    c4_errs = []
    for p_name, rows in split_rows.items():
        for r in rows:
            img_p = images_dir / r["image_filename"]
            mask_p = masks_dir / r["mask_filename"]
            if not img_p.exists() or not mask_p.exists():
                c4_passed = False
                c4_errs.append(f"{r['sample_id']}: img_exists={img_p.exists()}, mask_exists={mask_p.exists()}")
    record_check("Every image has its corresponding mask on disk", c4_passed, f"Mismatches: {c4_errs[:5]}")

    # Check 5: Every image and mask hash matches the source manifest
    c5_passed = True
    c5_errs = []
    for p_name, rows in split_rows.items():
        for r in rows:
            sid = r["sample_id"]
            src = source_map.get(sid, {})
            cur = curation_map.get(sid, {})
            if r["image_sha256"] != src.get("image_sha256") or r["mask_sha256"] != src.get("mask_sha256"):
                c5_passed = False
                c5_errs.append(f"{sid} hash diff vs annotations")
            if r["image_sha256"] != cur.get("image_sha256") or r["mask_sha256"] != cur.get("mask_sha256"):
                c5_passed = False
                c5_errs.append(f"{sid} hash diff vs curation manifest")
    record_check("Every image and mask hash matches source manifests", c5_passed, f"Mismatches: {c5_errs[:5]}")

    # Check 6: Both known near-duplicate pairs remain within the same partition
    dup_pairs = [("FAS_0039", "FAS_0196"), ("FAS_0096", "FAS_0224")]
    c6_passed = True
    c6_errs = []
    for s1, s2 in dup_pairs:
        p1 = id_to_partition.get(s1, [None])[0]
        p2 = id_to_partition.get(s2, [None])[0]
        if p1 != p2:
            c6_passed = False
            c6_errs.append(f"Pair ({s1}, {s2}) separated: {s1}->{p1}, {s2}->{p2}")
    record_check("Both known near-duplicate pairs remain in the same partition", c6_passed, f"Separated pairs: {c6_errs}")

    # Check 7: No exact duplicate images cross partitions
    # We already know all 278 SHA-256 are unique, but we verify here
    sha_to_part = {}
    c7_passed = True
    c7_errs = []
    for p_name, rows in split_rows.items():
        for r in rows:
            h = r["image_sha256"]
            if h in sha_to_part and sha_to_part[h] != p_name:
                c7_passed = False
                c7_errs.append(f"Hash {h} appears in {sha_to_part[h]} and {p_name}")
            sha_to_part[h] = p_name
    record_check("No exact duplicate images cross partitions", c7_passed, f"Diffs: {c7_errs}")

    # Check 8: No duplicate sample IDs exist
    c8_passed = len(all_assigned_ids) == len(set(all_assigned_ids))
    record_check("No duplicate sample IDs exist across partitions", c8_passed)

    # Check 9: All annotation labels and confidence values match the original annotation records
    c9_passed = True
    c9_errs = []
    for p_name, rows in split_rows.items():
        for r in rows:
            sid = r["sample_id"]
            src = source_map[sid]
            if r["semantic_label"] != src["semantic_label"] or r["confidence"] != src["confidence"]:
                c9_passed = False
                c9_errs.append(f"{sid}: split=({r['semantic_label']}, {r['confidence']}) vs src=({src['semantic_label']}, {src['confidence']})")
    record_check("All labels and confidence values match source annotation records", c9_passed, f"Diffs: {c9_errs[:5]}")

    # Check 11: Re-running the split generator produces identical partition assignments
    # We re-run in memory or inspect re-generation
    sys.path.insert(0, str(repo_root))
    from tools.dataset_splitting.partition_dataset import partition_dataset, DEFAULT_SEED
    temp_test_dir = repo_root / "scratch/temp_split_verify"
    partition_dataset(repo_root, seed=DEFAULT_SEED, output_dir=temp_test_dir)

    c11_passed = True
    c11_errs = []
    for p_name in ["train", "validation", "test"]:
        orig_file = splits_dir / f"{p_name}.csv"
        temp_file = temp_test_dir / f"{p_name}.csv"
        h_orig = get_file_sha256(orig_file)
        h_temp = get_file_sha256(temp_file)
        if h_orig != h_temp:
            c11_passed = False
            c11_errs.append(f"{p_name}.csv hash mismatch: {h_orig} vs {h_temp}")

    # Clean up temp test files
    for p in temp_test_dir.glob("*"):
        p.unlink()
    temp_test_dir.rmdir()

    record_check("Re-running split generator produces identical partition assignments (Determinism)", c11_passed, f"Diffs: {c11_errs}")

    return results

def main():
    repo = Path(__file__).resolve().parent.parent.parent
    print("=" * 80)
    print("CLIMORA Phase 3A — Split Integrity and Leakage Verification Suite")
    print("=" * 80)
    res = verify_all_splits(repo)
    print("=" * 80)
    print(f"Results: {res['checks_passed']}/11 checks PASSED ({res['checks_failed']} failed)")
    if res["checks_failed"] > 0:
        print("Failures:")
        for e in res["errors"]:
            print("  *", e)
        exit(1)
    else:
        print("All 11 checks PASSED with zero defects.")
        exit(0)

if __name__ == "__main__":
    main()
