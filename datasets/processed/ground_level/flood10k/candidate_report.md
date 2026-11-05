# Flood10K Training Candidate and Exclusion Report

**Source Archive:** `dataset/raw/ground_level/Flood10k/Flood10k.zip` (Preserved Unextracted & Intact)  
**Total Images in Archive:** 10,419  
**Clean Training Candidates:** 9,396  
**Total Excluded Images:** 1,023  

---

## 1. Candidate and Exclusion Summary

| Category | Flooded | Normal | Total | Percentage of Archive |
|---|---|---|---|---|
| **Clean Training Candidates** | **5,002** | **4,394** | **9,396** | **90.18%** |
| **Excluded: Redundant Exact Duplicates** | 71 | 849 | 920 | 8.83% |
| **Excluded: FAS Benchmark Overlap** | 4 | 0 | 4 | 0.04% |
| **Excluded: Non-Raster Vector (SVG)** | 1 | 91 | 92 | 0.88% |
| **Excluded: Animated GIF** | 3 | 4 | 7 | 0.07% |
| **Total Archive Inventory** | **5,093** | **5,326** | **10,419** | **100.00%** |

---

## 2. Exclusion Breakdown

1. **Redundant Exact Duplicates (920 raster images):**
   - For every duplicate group among valid raster photos, exactly 1 canonical representative is preserved in `candidate_manifest.csv`.
   - The remaining 920 identical duplicate files are purged into `exclusion_manifest.csv`.
   - (Note: An additional 69 redundant duplicate copies exist among SVGs/GIFs, categorized under format exclusions).
2. **Curated FAS Benchmark Isolation (4 images):**
   - `Flood10k/flooded/images466.jpg` (matches `FAS_0030`, Curated FAS **TEST** split)
   - `Flood10k/flooded/Flooding1634.jpg` (matches `FAS_0211`, Curated FAS **TEST** split)
   - `Flood10k/flooded/Flooding2307.jpg` (matches `FAS_0043`, Curated FAS TRAIN split)
   - `Flood10k/flooded/images652.jpg` (matches `FAS_0163`, Curated FAS TRAIN split)
   - *Impact:* Guarantees zero benchmark contamination. The official FAS test evaluation remains pristine.
3. **Format Integrity Exclusions (99 non-raster / animated files):**
   - Vector SVGs: 92 files (incompatible with raster vision models).
   - Animated GIFs: 7 files (unsuitable for single-frame vision architectures).

---

## 3. Provenance and Licensing Warning

- **Declared License:** Mendeley Data CC BY-NC 4.0.
- **Underlying Rights:** Unresolved third-party copyright (Twitter/X social media crawl and Google Images scrape).
- **Commercial Status:** **NOT CLEARED FOR COMMERCIAL USE.**
- All candidate records carry mandatory research-only flags.
