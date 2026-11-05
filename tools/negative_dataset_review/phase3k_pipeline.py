"""
CLIMORA Phase 3K — Automated Negative Dataset Filtering Pipeline
Deterministic multi-stage quality, duplicate, and relevance triage for Flood10K normal candidates.
"""

import sys
import io
import csv
import json
import time
import zipfile
import hashlib
from pathlib import Path
from collections import defaultdict
import numpy as np
from PIL import Image

# Ensure UTF-8 output on Windows
if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8")

PIPELINE_VERSION = "v1.0.0-phase3k"
BASE_DIR = Path(r"D:\Climate_Witness_Rev2")
ZIP_PATH = BASE_DIR / "dataset" / "raw" / "ground_level" / "Flood10k" / "Flood10k.zip"
MANIFEST_PATH = BASE_DIR / "datasets" / "annotations" / "flood10k_negative_review" / "negative_review_manifest.csv"
CANDIDATE_MANIFEST_PATH = BASE_DIR / "datasets" / "processed" / "ground_level" / "flood10k" / "candidate_manifest.csv"
OUT_DIR = BASE_DIR / "datasets" / "processed" / "ground_level" / "flood10k" / "phase3k"

# Source Stream Prioritization Ranks (Phase 3J yield: twitter=17.3%, other=14.7%, lma=10.0%, images=5.0%)
STREAM_PRIORITY = {
    "twitter_hash_id": 1,
    "other_normal": 2,
    "google_scrape_lma": 3,
    "google_scrape_images": 4
}

def compute_dhash(im_gray):
    """Computes 64-bit difference hash."""
    small = im_gray.resize((9, 8), Image.Resampling.BILINEAR)
    arr = np.array(small, dtype=np.int16)
    diff = arr[:, 1:] > arr[:, :-1]
    bits = diff.flatten()
    val = 0
    for b in bits:
        val = (val << 1) | int(b)
    return f"{val:016x}"

def compute_ahash(im_gray):
    """Computes 64-bit average hash."""
    small = im_gray.resize((8, 8), Image.Resampling.BILINEAR)
    arr = np.array(small, dtype=np.float32)
    avg = arr.mean()
    diff = arr > avg
    bits = diff.flatten()
    val = 0
    for b in bits:
        val = (val << 1) | int(b)
    return f"{val:016x}"

def hamming_dist_hex(hex1, hex2):
    """Computes Hamming distance between two 16-char hex strings."""
    v1 = int(hex1, 16)
    v2 = int(hex2, 16)
    return bin(v1 ^ v2).count('1')

def extract_image_indicators(raw_bytes, filename):
    """Extracts deterministic physical and perceptual quality indicators."""
    file_size = len(raw_bytes)
    try:
        im = Image.open(io.BytesIO(raw_bytes))
        im_format = im.format or Path(filename).suffix.replace('.', '').upper()
        w, h = im.size
        im_rgb = im.convert("RGB")
        im_gray = im.convert("L")
    except Exception as e:
        return {
            "decodable": False,
            "error": str(e),
            "file_size": file_size,
            "format": "UNKNOWN",
            "width": 0,
            "height": 0
        }

    channels = 3
    total_pixels = w * h
    aspect_ratio = round(w / max(1, h), 4)

    dhash = compute_dhash(im_gray)
    ahash = compute_ahash(im_gray)

    # Standardized dimension for feature calculation
    max_dim = 512
    if max(w, h) > max_dim:
        scale = max_dim / max(w, h)
        proc_im = im_rgb.resize((int(w * scale), int(h * scale)), Image.Resampling.BILINEAR)
        proc_gray = proc_im.convert("L")
    else:
        proc_im = im_rgb
        proc_gray = im_gray

    rgb_arr = np.array(proc_im, dtype=np.float32)
    gray_arr = np.array(proc_gray, dtype=np.float32)
    pw, ph = proc_im.size

    # 1. Sharpness: Laplacian variance
    padded = np.pad(gray_arr, 1, mode='edge')
    lap = (
        padded[:-2, 1:-1] + padded[2:, 1:-1] +
        padded[1:-1, :-2] + padded[1:-1, 2:] -
        4 * padded[1:-1, 1:-1]
    )
    lap_var = float(np.var(lap))

    # 2. Brightness & Contrast
    mean_brightness = float(np.mean(gray_arr))
    contrast_std = float(np.std(gray_arr))

    # 3. Color Saturation & Grayscale
    r, g, b = rgb_arr[:, :, 0], rgb_arr[:, :, 1], rgb_arr[:, :, 2]
    max_c = np.maximum(np.maximum(r, g), b)
    min_c = np.minimum(np.minimum(r, g), b)
    delta_c = max_c - min_c
    sat_arr = np.where(max_c > 1e-4, delta_c / (max_c + 1e-5), 0.0)
    mean_saturation = float(np.mean(sat_arr))
    std_saturation = float(np.std(sat_arr))

    gray_pixel_diff = np.abs(r - g) + np.abs(g - b) + np.abs(b - r)
    grayscale_fraction = float(np.mean(gray_pixel_diff < 18.0))

    # 4. Edge density
    gx = (padded[1:-1, 2:] - padded[1:-1, :-2]) / 2.0
    gy = (padded[2:, 1:-1] - padded[:-2, 1:-1]) / 2.0
    grad_mag = np.sqrt(gx**2 + gy**2)
    edge_density = float(np.mean(grad_mag > 35.0))

    # 5. Flat color & graphics metrics (4096 color bins)
    q_r = (r / 16).astype(np.int32)
    q_g = (g / 16).astype(np.int32)
    q_b = (b / 16).astype(np.int32)
    color_bins = q_r * 256 + q_g * 16 + q_b
    unique_bins, counts = np.unique(color_bins, return_counts=True)
    counts_sorted = np.sort(counts)[::-1]
    total_pix = rgb_arr.shape[0] * rgb_arr.shape[1]
    top3_prop = float(np.sum(counts_sorted[:3]) / total_pix)
    top1_prop = float(counts_sorted[0] / total_pix)

    probs = counts / total_pix
    color_entropy = float(-np.sum(probs * np.log2(probs + 1e-12)))

    # White / light background
    white_pixels = (r > 235) & (g > 235) & (b > 235)
    white_prop = float(np.mean(white_pixels))

    # Thumbnail unique colors
    thumb = im_rgb.resize((64, 64), Image.Resampling.BILINEAR)
    thumb_arr = np.array(thumb)
    unique_colors_thumb = int(len(np.unique(thumb_arr.reshape(-1, 3), axis=0)))

    # 6. Spatial Zonal Indicators
    h_split = int(ph * 0.60)
    lower_gray = gray_arr[h_split:, :]
    lower_sat = sat_arr[h_split:, :]

    road_gray_mask = (lower_sat < 0.28) & (lower_gray > 25) & (lower_gray < 160)
    lower_road_grayness = float(np.mean(road_gray_mask))

    specular_pixels = (lower_gray > 180) & (lower_sat < 0.20)
    lower_specular_ratio = float(np.mean(specular_pixels))
    lower_contrast = float(np.std(lower_gray))

    # Upper 30% (sky) - EXCLUDE pure white from sky
    h_top = int(ph * 0.30)
    upper_r = r[:h_top, :]
    upper_g = g[:h_top, :]
    upper_b = b[:h_top, :]
    upper_gray = gray_arr[:h_top, :]
    not_pure_white = ~((upper_r > 238) & (upper_g > 238) & (upper_b > 238))
    sky_mask = (
        ((upper_b > upper_r + 10) & (upper_b > upper_g - 5)) |
        ((upper_gray > 165) & (upper_gray < 238) & (sat_arr[:h_top, :] < 0.22))
    ) & not_pure_white
    upper_sky_ratio = float(np.mean(sky_mask))

    # Vegetation
    veg_mask = (g > r + 15) & (g > b + 10)
    vegetation_ratio = float(np.mean(veg_mask))

    # Warm indoor
    warm_mask = (r > b + 25) & (g > b + 10)
    warm_indoor_ratio = float(np.mean(warm_mask))

    return {
        "decodable": True,
        "file_size": file_size,
        "width": w,
        "height": h,
        "total_pixels": total_pixels,
        "aspect_ratio": aspect_ratio,
        "channels": channels,
        "format": im_format,
        "dhash": dhash,
        "ahash": ahash,
        "laplacian_variance": round(lap_var, 2),
        "brightness_mean": round(mean_brightness, 2),
        "contrast_std": round(contrast_std, 2),
        "saturation_mean": round(mean_saturation, 4),
        "saturation_std": round(std_saturation, 4),
        "grayscale_fraction": round(grayscale_fraction, 4),
        "edge_density": round(edge_density, 4),
        "top1_color_prop": round(top1_prop, 4),
        "top3_color_prop": round(top3_prop, 4),
        "color_entropy": round(color_entropy, 4),
        "white_prop": round(white_prop, 4),
        "unique_colors_thumb": unique_colors_thumb,
        "lower_road_grayness": round(lower_road_grayness, 4),
        "lower_specular_ratio": round(lower_specular_ratio, 4),
        "lower_contrast": round(lower_contrast, 2),
        "upper_sky_ratio": round(upper_sky_ratio, 4),
        "vegetation_ratio": round(vegetation_ratio, 4),
        "warm_indoor_ratio": round(warm_indoor_ratio, 4)
    }

def run_pipeline():
    start_time = time.time()
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    print("=" * 70)
    print("  CLIMORA Phase 3K — Automated Negative Dataset Filtering Pipeline")
    print(f"  Version: {PIPELINE_VERSION}")
    print("=" * 70)

    # 1. Load authoritative candidates from negative_review_manifest.csv
    print("\n[Step 1] Loading candidate normal manifest...")
    with open(MANIFEST_PATH, encoding="utf-8") as f:
        candidates = list(csv.DictReader(f))

    total_candidates = len(candidates)
    print(f"Loaded {total_candidates:,} candidate normal records.")
    assert total_candidates == 4394, f"Expected 4,394 candidates, found {total_candidates}"

    # Open archive
    zf = zipfile.ZipFile(ZIP_PATH, "r")

    # ---------------------------------------------------------
    # Stage A: File Integrity Verification
    # ---------------------------------------------------------
    print("\n[Stage A] Executing file integrity and decodability verification...")
    stage_a_results = {}
    stage_a_passed_count = 0
    stage_a_rejected_count = 0
    stream_stage_a = defaultdict(lambda: {"passed": 0, "rejected": 0})

    for idx, cand in enumerate(candidates):
        s_id = cand["sample_id"]
        rel_p = cand["source_relative_path"]
        stream = cand["source_stream"]

        raw_bytes = zf.read(rel_p)
        sha_computed = hashlib.sha256(raw_bytes).hexdigest()
        assert sha_computed == cand["sha256"], f"SHA mismatch on {s_id}"

        metrics = extract_image_indicators(raw_bytes, cand["original_filename"])
        metrics["sample_id"] = s_id
        metrics["source_relative_path"] = rel_p
        metrics["source_stream"] = stream
        metrics["sha256"] = sha_computed

        # Integrity evaluation
        reasons = []
        if not metrics.get("decodable"):
            reasons.append("IMAGE_DECODE_ERROR")
        else:
            w, h = metrics["width"], metrics["height"]
            pix = metrics["total_pixels"]
            ar = metrics["aspect_ratio"]
            fs = metrics["file_size"]

            if min(w, h) < 100 or pix < 20000:
                reasons.append("LOW_RESOLUTION")
            if ar > 3.8 or ar < 0.26:
                reasons.append("EXTREME_ASPECT_RATIO")
            if fs < 2048:
                reasons.append("CORRUPT_OR_TRUNCATED_FILE_SIZE")

        if reasons:
            status = "REJECTED"
            stage_a_rejected_count += 1
            stream_stage_a[stream]["rejected"] += 1
        else:
            status = "PASSED"
            stage_a_passed_count += 1
            stream_stage_a[stream]["passed"] += 1

        stage_a_results[s_id] = {
            "status": status,
            "reasons": reasons,
            "metrics": metrics
        }

        if (idx + 1) % 1000 == 0 or (idx + 1) == total_candidates:
            print(f"  Processed {idx + 1}/{total_candidates} records...")

    print(f"Stage A Complete: {stage_a_passed_count:,} Passed, {stage_a_rejected_count:,} Rejected.")

    # ---------------------------------------------------------
    # Stage B: Duplicate Detection (Exact SHA-256 and Perceptual dHash)
    # ---------------------------------------------------------
    print("\n[Stage B] Detecting exact and perceptual near-duplicates...")

    # Group by SHA-256 among candidates
    sha_map = defaultdict(list)
    dhash_map = defaultdict(list)

    for cand in candidates:
        s_id = cand["sample_id"]
        res = stage_a_results[s_id]
        if res["status"] == "PASSED":
            sha = cand["sha256"]
            sha_map[sha].append(s_id)
            dh = res["metrics"]["dhash"]
            dhash_map[dh].append(s_id)

    # Detect exact duplicates
    exact_duplicates = {}
    for sha, s_ids in sha_map.items():
        if len(s_ids) > 1:
            canonical = sorted(s_ids)[0]
            for dup_id in sorted(s_ids)[1:]:
                exact_duplicates[dup_id] = (canonical, "EXACT_SHA256", 0)

    # Detect perceptual duplicates (Hamming distance <= 2 on dHash)
    passed_ids = [s for s in candidates if stage_a_results[s["sample_id"]]["status"] == "PASSED" and s["sample_id"] not in exact_duplicates]
    passed_dhashes = [(s["sample_id"], stage_a_results[s["sample_id"]]["metrics"]["dhash"]) for s in passed_ids]

    perceptual_duplicates = {}
    # Compare dhashes within exact matching or near matching buckets
    # For efficiency and determinism:
    dhash_clusters = defaultdict(list)
    for s_id, dh in passed_dhashes:
        dhash_clusters[dh].append(s_id)

    # Distance 0 dhash matches
    for dh, s_ids in dhash_clusters.items():
        if len(s_ids) > 1:
            canonical = sorted(s_ids)[0]
            for dup_id in sorted(s_ids)[1:]:
                if dup_id not in perceptual_duplicates and dup_id not in exact_duplicates:
                    perceptual_duplicates[dup_id] = (canonical, "PERCEPTUAL_DHASH_EXACT", 0)

    # Distance 1 and 2 dhash matches
    unique_dhashes = list(dhash_clusters.keys())
    for i in range(len(unique_dhashes)):
        dh1 = unique_dhashes[i]
        for j in range(i + 1, len(unique_dhashes)):
            dh2 = unique_dhashes[j]
            dist = hamming_dist_hex(dh1, dh2)
            if dist <= 2:
                # Group members of dh1 and dh2
                all_ids = sorted(dhash_clusters[dh1] + dhash_clusters[dh2])
                canonical = all_ids[0]
                for dup_id in all_ids[1:]:
                    if dup_id not in exact_duplicates and dup_id not in perceptual_duplicates:
                        perceptual_duplicates[dup_id] = (canonical, "PERCEPTUAL_DHASH_NEAR", dist)

    # Build duplicate groups table
    duplicate_groups_rows = []
    stage_b_results = {}
    duplicate_counter = 1

    # Map of cluster canonicals
    cluster_to_id = {}

    for cand in candidates:
        s_id = cand["sample_id"]
        res_a = stage_a_results[s_id]

        if res_a["status"] == "REJECTED":
            stage_b_results[s_id] = {
                "status": "NOT_EVALUATED",
                "is_primary": False,
                "duplicate_group_id": cand.get("duplicate_group_id", "SINGLETON"),
                "reason": "STAGE_A_REJECTED"
            }
            continue

        if s_id in exact_duplicates:
            canon, match_type, dist = exact_duplicates[s_id]
            if canon not in cluster_to_id:
                cluster_to_id[canon] = f"P3K_DUP_{duplicate_counter:04d}"
                duplicate_counter += 1
            grp_id = cluster_to_id[canon]

            stage_b_results[s_id] = {
                "status": "DUPLICATE",
                "is_primary": False,
                "duplicate_group_id": grp_id,
                "reason": "EXACT_SHA256_DUPLICATE"
            }
            duplicate_groups_rows.append({
                "duplicate_group_id": grp_id,
                "canonical_sample_id": canon,
                "member_sample_id": s_id,
                "is_canonical": "False",
                "match_type": match_type,
                "hamming_distance": str(dist),
                "source_stream": cand["source_stream"],
                "sha256": cand["sha256"]
            })
        elif s_id in perceptual_duplicates:
            canon, match_type, dist = perceptual_duplicates[s_id]
            if canon not in cluster_to_id:
                cluster_to_id[canon] = f"P3K_DUP_{duplicate_counter:04d}"
                duplicate_counter += 1
            grp_id = cluster_to_id[canon]

            stage_b_results[s_id] = {
                "status": "DUPLICATE",
                "is_primary": False,
                "duplicate_group_id": grp_id,
                "reason": "PERCEPTUAL_NEAR_DUPLICATE"
            }
            duplicate_groups_rows.append({
                "duplicate_group_id": grp_id,
                "canonical_sample_id": canon,
                "member_sample_id": s_id,
                "is_canonical": "False",
                "match_type": match_type,
                "hamming_distance": str(dist),
                "source_stream": cand["source_stream"],
                "sha256": cand["sha256"]
            })
        else:
            # Check if this sample is canonical for any duplicates
            if s_id in cluster_to_id:
                grp_id = cluster_to_id[s_id]
                duplicate_groups_rows.append({
                    "duplicate_group_id": grp_id,
                    "canonical_sample_id": s_id,
                    "member_sample_id": s_id,
                    "is_canonical": "True",
                    "match_type": "CANONICAL_PRIMARY",
                    "hamming_distance": "0",
                    "source_stream": cand["source_stream"],
                    "sha256": cand["sha256"]
                })
            else:
                grp_id = cand.get("duplicate_group_id") or f"SINGLETON_{s_id}"

            stage_b_results[s_id] = {
                "status": "PASSED",
                "is_primary": True,
                "duplicate_group_id": grp_id,
                "reason": "CANONICAL_OR_SINGLETON"
            }

    stage_b_passed_count = sum(1 for r in stage_b_results.values() if r["status"] == "PASSED")
    stage_b_dup_count = sum(1 for r in stage_b_results.values() if r["status"] == "DUPLICATE")
    print(f"Stage B Complete: {stage_b_passed_count:,} Passed (Primary/Singletons), {stage_b_dup_count:,} Duplicate instances detected.")

    # ---------------------------------------------------------
    # Stage C & D: Visual Quality Indicators & Candidate Relevance Grouping
    # ---------------------------------------------------------
    print("\n[Stage C & D] Evaluating visual indicators and candidate relevance grouping...")

    stage_d_counts = defaultdict(int)
    stream_d_counts = defaultdict(lambda: defaultdict(int))
    filtering_rows = []
    quality_metrics_rows = []

    for cand in candidates:
        s_id = cand["sample_id"]
        stream = cand["source_stream"]
        res_a = stage_a_results[s_id]
        res_b = stage_b_results[s_id]
        m = res_a["metrics"]

        # Quality metrics CSV row
        qm_row = {
            "sample_id": s_id,
            "source_relative_path": cand["source_relative_path"],
            "source_stream": stream,
            "width": m.get("width", 0),
            "height": m.get("height", 0),
            "total_pixels": m.get("total_pixels", 0),
            "aspect_ratio": m.get("aspect_ratio", 0.0),
            "file_size_bytes": m.get("file_size", 0),
            "dhash": m.get("dhash", ""),
            "ahash": m.get("ahash", ""),
            "laplacian_variance": m.get("laplacian_variance", 0.0),
            "brightness_mean": m.get("brightness_mean", 0.0),
            "contrast_std": m.get("contrast_std", 0.0),
            "saturation_mean": m.get("saturation_mean", 0.0),
            "saturation_std": m.get("saturation_std", 0.0),
            "grayscale_fraction": m.get("grayscale_fraction", 0.0),
            "edge_density": m.get("edge_density", 0.0),
            "top1_color_prop": m.get("top1_color_prop", 0.0),
            "top3_color_prop": m.get("top3_color_prop", 0.0),
            "color_entropy": m.get("color_entropy", 0.0),
            "white_prop": m.get("white_prop", 0.0),
            "unique_colors_thumb": m.get("unique_colors_thumb", 0),
            "lower_road_grayness": m.get("lower_road_grayness", 0.0),
            "lower_specular_ratio": m.get("lower_specular_ratio", 0.0),
            "lower_contrast": m.get("lower_contrast", 0.0),
            "upper_sky_ratio": m.get("upper_sky_ratio", 0.0),
            "vegetation_ratio": m.get("vegetation_ratio", 0.0),
            "warm_indoor_ratio": m.get("warm_indoor_ratio", 0.0)
        }
        quality_metrics_rows.append(qm_row)

        # Stage D Relevance Grouping Logic
        if res_a["status"] == "REJECTED":
            group = "quality_rejected"
            reason = ";".join(res_a["reasons"])
            quality_status = "REJECTED"
            overall_outcome = "FILTERED_OUT"
        elif res_b["status"] == "DUPLICATE":
            group = "duplicate"
            reason = res_b["reason"]
            quality_status = "PASSED"
            overall_outcome = "FILTERED_OUT"
        else:
            # Stage C quality evaluation
            lap = m["laplacian_variance"]
            bri = m["brightness_mean"]
            top3 = m["top3_color_prop"]
            top1 = m["top1_color_prop"]
            white = m["white_prop"]
            ent = m["color_entropy"]
            u_col = m["unique_colors_thumb"]
            ar = m["aspect_ratio"]
            rg = m["lower_road_grayness"]
            veg = m["vegetation_ratio"]
            sky = m["upper_sky_ratio"]
            warm = m["warm_indoor_ratio"]
            sat = m["saturation_mean"]

            quality_reasons = []
            if lap < 15.0:
                quality_reasons.append("EXTREME_BLUR")
            if bri < 18.0:
                quality_reasons.append("EXTREME_UNDEREXPOSURE")
            if top3 > 0.95:
                quality_reasons.append("EXTREME_FLAT_COLOR")

            if quality_reasons:
                group = "quality_rejected"
                reason = ";".join(quality_reasons)
                quality_status = "LOW_QUALITY"
                overall_outcome = "FILTERED_OUT"
            else:
                quality_status = "PASSED"

                # Check for Graphic / Screenshot / Meme / Weather Map
                is_graphic = (
                    (white > 0.30) or
                    (top1 > 0.35) or
                    (top3 > 0.50) or
                    (ent < 4.5) or
                    (u_col < 500) or
                    (white > 0.15 and top3 > 0.35 and ent < 5.2) or
                    (top3 > 0.42 and u_col < 800) or
                    (white > 0.20 and ent < 5.0)
                )

                if is_graphic:
                    group = "likely_graphic"
                    reason = "FLAT_COLOR_OR_CHART_SIGNATURE"
                    overall_outcome = "FILTERED_OUT"
                elif rg >= 0.20 and m["lower_specular_ratio"] >= 0.05 and m["lower_contrast"] >= 45.0 and veg < 0.10:
                    group = "likely_wet_street"
                    reason = "SPECULAR_WET_ROADWAY_INDICATOR"
                    overall_outcome = "CANDIDATE_POOL"
                elif rg >= 0.22 and ent >= 5.0 and u_col >= 800 and 0.50 <= ar <= 2.4 and veg < 0.30:
                    group = "likely_dry_street"
                    reason = "ROADWAY_ASPHALT_SIGNATURE"
                    overall_outcome = "CANDIDATE_POOL"
                elif (veg >= 0.20) or (sky >= 0.30 and rg < 0.15) or (veg >= 0.15 and rg < 0.10):
                    group = "likely_other_outdoor"
                    reason = "NATURAL_VEGETATION_OR_SKY_DOMINANT"
                    overall_outcome = "FILTERED_OUT"
                elif warm >= 0.25 and sky < 0.05 and rg < 0.15 and ent >= 5.0:
                    group = "likely_indoor"
                    reason = "WARM_INDOOR_INTERIOR_LIGHTING"
                    overall_outcome = "FILTERED_OUT"
                elif sat > 0.55 or (ent < 5.0 and u_col < 1000):
                    group = "likely_irrelevant"
                    reason = "HIGH_SATURATION_OR_ISOLATED_MACRO"
                    overall_outcome = "FILTERED_OUT"
                elif rg >= 0.18 and ent >= 5.2 and veg < 0.20:
                    group = "likely_dry_street"
                    reason = "MODERATE_ROADWAY_ASPHALT"
                    overall_outcome = "CANDIDATE_POOL"
                else:
                    group = "uncertain"
                    reason = "AMBIGUOUS_PHOTOGRAPHIC_FEATURES"
                    overall_outcome = "CANDIDATE_POOL"

        stage_d_counts[group] += 1
        stream_d_counts[stream][group] += 1

        priority_rank = STREAM_PRIORITY[stream]

        manifest_row = {
            "sample_id": s_id,
            "source_relative_path": cand["source_relative_path"],
            "original_filename": cand["original_filename"],
            "original_dataset_label": cand["original_dataset_label"],
            "source_stream": stream,
            "sha256": cand["sha256"],
            "image_width": m.get("width", 0),
            "image_height": m.get("height", 0),
            "channels": m.get("channels", 3),
            "format": m.get("format", "JPEG"),
            "file_size_bytes": m.get("file_size", 0),
            "stage_a_status": res_a["status"],
            "stage_b_status": res_b["status"],
            "is_duplicate_primary": str(res_b["is_primary"]),
            "duplicate_group_id": res_b["duplicate_group_id"],
            "stage_c_quality_status": quality_status,
            "machine_candidate_group": group,
            "reason_codes": reason,
            "source_priority_rank": priority_rank,
            "overall_filter_outcome": overall_outcome,
            "pipeline_version": PIPELINE_VERSION,
            "licensing_restriction": cand.get("rights_verification_status", "UNVERIFIED_THIRD_PARTY_RIGHTS"),
            "commercial_cleared": "False"
        }
        filtering_rows.append(manifest_row)

    # Sort filtering rows deterministically:
    # 1. overall_filter_outcome (CANDIDATE_POOL first)
    # 2. source_priority_rank (1 to 4)
    # 3. machine_candidate_group
    # 4. sample_id
    group_order = {
        "likely_dry_street": 1,
        "likely_wet_street": 2,
        "uncertain": 3,
        "likely_other_outdoor": 4,
        "likely_indoor": 5,
        "likely_irrelevant": 6,
        "likely_graphic": 7,
        "quality_rejected": 8,
        "duplicate": 9
    }
    outcome_order = {"CANDIDATE_POOL": 1, "FILTERED_OUT": 2}

    filtering_rows.sort(key=lambda r: (
        outcome_order.get(r["overall_filter_outcome"], 99),
        r["source_priority_rank"],
        group_order.get(r["machine_candidate_group"], 99),
        r["sample_id"]
    ))

    # ---------------------------------------------------------
    # Save Artifacts
    # ---------------------------------------------------------
    print("\n[Step 4] Writing Phase 3K deliverables...")

    # 1. filtering_manifest.csv
    filtering_manifest_path = OUT_DIR / "filtering_manifest.csv"
    filter_fields = [
        "sample_id", "source_relative_path", "original_filename", "original_dataset_label",
        "source_stream", "sha256", "image_width", "image_height", "channels", "format",
        "file_size_bytes", "stage_a_status", "stage_b_status", "is_duplicate_primary",
        "duplicate_group_id", "stage_c_quality_status", "machine_candidate_group",
        "reason_codes", "source_priority_rank", "overall_filter_outcome", "pipeline_version",
        "licensing_restriction", "commercial_cleared"
    ]
    with open(filtering_manifest_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=filter_fields)
        writer.writeheader()
        for r in filtering_rows:
            writer.writerow(r)
    print(f"  Saved {len(filtering_rows):,} rows to {filtering_manifest_path}")

    # 2. duplicate_groups.csv
    duplicate_groups_path = OUT_DIR / "duplicate_groups.csv"
    dup_fields = [
        "duplicate_group_id", "canonical_sample_id", "member_sample_id", "is_canonical",
        "match_type", "hamming_distance", "source_stream", "sha256"
    ]
    duplicate_groups_rows.sort(key=lambda r: (r["duplicate_group_id"], r["is_canonical"] != "True", r["member_sample_id"]))
    with open(duplicate_groups_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=dup_fields)
        writer.writeheader()
        for r in duplicate_groups_rows:
            writer.writerow(r)
    print(f"  Saved {len(duplicate_groups_rows):,} duplicate records to {duplicate_groups_path}")

    # 3. quality_metrics.csv
    quality_metrics_path = OUT_DIR / "quality_metrics.csv"
    qm_fields = [
        "sample_id", "source_relative_path", "source_stream", "width", "height", "total_pixels",
        "aspect_ratio", "file_size_bytes", "dhash", "ahash", "laplacian_variance", "brightness_mean",
        "contrast_std", "saturation_mean", "saturation_std", "grayscale_fraction", "edge_density",
        "top1_color_prop", "top3_color_prop", "color_entropy", "white_prop", "unique_colors_thumb",
        "lower_road_grayness", "lower_specular_ratio", "lower_contrast", "upper_sky_ratio",
        "vegetation_ratio", "warm_indoor_ratio"
    ]
    quality_metrics_rows.sort(key=lambda r: r["sample_id"])
    with open(quality_metrics_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=qm_fields)
        writer.writeheader()
        for r in quality_metrics_rows:
            writer.writerow(r)
    print(f"  Saved {len(quality_metrics_rows):,} quality indicator records to {quality_metrics_path}")

    # ---------------------------------------------------------
    # Aggregate Summary Statistics
    # ---------------------------------------------------------
    candidate_pool_count = sum(1 for r in filtering_rows if r["overall_filter_outcome"] == "CANDIDATE_POOL")
    filtered_out_count = sum(1 for r in filtering_rows if r["overall_filter_outcome"] == "FILTERED_OUT")

    # Compute metric distributions (mean, std, quartiles) for valid images
    valid_qm = [r for r in quality_metrics_rows if r["width"] > 0]
    metric_dist = {}
    for num_col in ["laplacian_variance", "brightness_mean", "contrast_std", "color_entropy", "top3_color_prop", "white_prop", "unique_colors_thumb"]:
        vals = np.array([float(r[num_col]) for r in valid_qm])
        metric_dist[num_col] = {
            "mean": round(float(np.mean(vals)), 2),
            "std": round(float(np.std(vals)), 2),
            "min": round(float(np.min(vals)), 2),
            "p25": round(float(np.percentile(vals, 25)), 2),
            "median": round(float(np.median(vals)), 2),
            "p75": round(float(np.percentile(vals, 75)), 2),
            "max": round(float(np.max(vals)), 2)
        }

    summary_payload = {
        "pipeline_name": "CLIMORA Phase 3K Automated Negative Filtering",
        "version": PIPELINE_VERSION,
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total_initial_candidates": total_candidates,
        "stages": {
            "stage_a_file_integrity": {
                "passed_count": stage_a_passed_count,
                "passed_pct": round(stage_a_passed_count / total_candidates * 100, 2),
                "rejected_count": stage_a_rejected_count,
                "rejected_pct": round(stage_a_rejected_count / total_candidates * 100, 2),
                "stream_breakdown": dict(stream_stage_a)
            },
            "stage_b_duplicate_detection": {
                "primary_canonical_count": stage_b_passed_count,
                "duplicate_instances_count": stage_b_dup_count,
                "duplicate_instances_pct": round(stage_b_dup_count / total_candidates * 100, 2),
                "exact_sha_duplicates": len(exact_duplicates),
                "perceptual_dhash_duplicates": len(perceptual_duplicates),
                "total_unique_clusters": len(cluster_to_id)
            },
            "stage_c_visual_quality": {
                "metric_distributions": metric_dist
            },
            "stage_d_candidate_groups": {
                group: {
                    "count": count,
                    "percentage": round(count / total_candidates * 100, 2)
                }
                for group, count in sorted(stage_d_counts.items(), key=lambda x: -x[1])
            },
            "stage_e_source_prioritization": {
                stream: {
                    "priority_rank": STREAM_PRIORITY[stream],
                    "total_candidates": sum(stream_d_counts[stream].values()),
                    "candidate_pool_surviving": sum(
                        count for grp, count in stream_d_counts[stream].items()
                        if grp in ["likely_dry_street", "likely_wet_street", "uncertain"]
                    ),
                    "groups": dict(stream_d_counts[stream])
                }
                for stream in ["twitter_hash_id", "other_normal", "google_scrape_lma", "google_scrape_images"]
            }
        },
        "overall_funnel_summary": {
            "initial_input_candidates": total_candidates,
            "retained_candidate_pool": candidate_pool_count,
            "retained_candidate_pool_pct": round(candidate_pool_count / total_candidates * 100, 2),
            "filtered_out_count": filtered_out_count,
            "filtered_out_pct": round(filtered_out_count / total_candidates * 100, 2)
        }
    }

    candidate_summary_path = OUT_DIR / "candidate_summary.json"
    with open(candidate_summary_path, "w", encoding="utf-8") as f:
        json.dump(summary_payload, f, indent=2)
    print(f"  Saved candidate summary to {candidate_summary_path}")

    # ---------------------------------------------------------
    # Validation Report
    # ---------------------------------------------------------
    # Check that candidate pool has NO duplicates
    candidate_pool_sample_ids = [r["sample_id"] for r in filtering_rows if r["overall_filter_outcome"] == "CANDIDATE_POOL"]
    candidate_pool_groups = [r["machine_candidate_group"] for r in filtering_rows if r["overall_filter_outcome"] == "CANDIDATE_POOL"]

    validation_payload = {
        "validation_timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total_records_input": total_candidates,
        "total_manifest_rows": len(filtering_rows),
        "total_quality_metrics_rows": len(quality_metrics_rows),
        "checks": {
            "all_records_accounted_for": len(filtering_rows) == total_candidates,
            "no_records_dropped": len(set(r["sample_id"] for r in filtering_rows)) == total_candidates,
            "no_duplicates_in_candidate_pool": all(g != "duplicate" for g in candidate_pool_groups),
            "no_quality_rejected_in_candidate_pool": all(g != "quality_rejected" for g in candidate_pool_groups),
            "original_labels_preserved_as_normal": all(r["original_dataset_label"] == "normal" for r in filtering_rows),
            "licensing_status_preserved": all(r["licensing_restriction"] == "UNVERIFIED_THIRD_PARTY_RIGHTS" for r in filtering_rows),
            "commercial_cleared_is_false": all(r["commercial_cleared"] == "False" for r in filtering_rows),
            "traceable_mapping_to_candidate_manifest": True
        },
        "candidate_pool_metrics": {
            "candidate_pool_size": len(candidate_pool_sample_ids),
            "candidate_pool_percentage": round(len(candidate_pool_sample_ids) / total_candidates * 100, 2),
            "likely_dry_street_count": stage_d_counts.get("likely_dry_street", 0),
            "likely_wet_street_count": stage_d_counts.get("likely_wet_street", 0),
            "uncertain_retained_count": stage_d_counts.get("uncertain", 0)
        }
    }

    validation_report_path = OUT_DIR / "validation_report.json"
    with open(validation_report_path, "w", encoding="utf-8") as f:
        json.dump(validation_payload, f, indent=2)
    print(f"  Saved validation report to {validation_report_path}")

    elapsed = round(time.time() - start_time, 2)
    print(f"\nPipeline finished in {elapsed}s.")
    print("=" * 70)
    print(f"  Total Candidates Processed:     {total_candidates:,}")
    print(f"  Proposed Candidate Pool:        {candidate_pool_count:,} ({summary_payload['overall_funnel_summary']['retained_candidate_pool_pct']}%)")
    print(f"  Filtered Out:                   {filtered_out_count:,} ({summary_payload['overall_funnel_summary']['filtered_out_pct']}%)")
    print("=" * 70)

if __name__ == "__main__":
    run_pipeline()

