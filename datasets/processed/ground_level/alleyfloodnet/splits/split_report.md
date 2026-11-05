# AlleyFloodNet Group-Aware Deterministic Split Report

**Dataset:** AlleyFloodNet (Raw Source: `dataset/raw/ground_level/AlleyFloodNet/`)  
**Partition Strategy:** Stratified Group-Aware Deterministic Split (Seed 42)  
**Total Images:** 1,110  
**Total Cohesive Groups:** 1,074 (35 multi-image clusters, 1,039 singletons)  

---

## 1. Partition Distribution

| Partition | Total Images | Percentage | Flooded Samples | Non-Flooded Samples | Flooded Ratio | Groups Assigned |
|---|---|---|---|---|---|---|
| **Train** | **777** | **70.00%** | 421 | 356 | 54.18% | 741 |
| **Validation** | **166** | **14.95%** | 90 | 76 | 54.22% | 166 |
| **Test** | **167** | **15.05%** | 90 | 77 | 53.89% | 167 |
| **Total** | **1,110** | **100.00%** | **601** | **509** | **54.14%** | **1,074** |

---

## 2. Group Cohesion & Zero Leakage Enforcement

1. **Exact Duplicate Groups (32 groups, 64 images):**
   - Every exact duplicate pair is guaranteed to reside completely within the same partition.
   - The cross-split duplicate `images - 2025-01-28T154225.875.jpg` and `images - 2025-01-28T162830.508.jpg` is co-located in `TRAIN`.
2. **Near-Duplicate Groups (dHash Hamming distance = 0):**
   - Pair 1 (`2181320_617865_910.jpg` & `images - 2025-01-28T164330.238.jpg`) is co-located in `TRAIN`.
   - Trio 2 (`images (22)1.jpg`, `다운로드 (43).jpg`, `images (27).jpg`) is co-located in `TRAIN`.
   - Pair 4 (`a-1697518992.jpg` & `images - 2025-01-28T151858.089.jpg`) is co-located in `TRAIN`.
   - Pair 5 (`images (12) 2.png` & `images - 2025-01-28T151753.297.jpg`) is co-located in `TRAIN`.
3. **Cross-Partition Verification:**
   - Cryptographic SHA-256 duplicate cross-partition rate: **0.0%**.
   - Perceptual dHash Hamming distance = 0 cross-partition rate: **0.0%**.
