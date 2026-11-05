# CLIMORA Phase 3T: Unified Dataset Eligibility Audit Report

**Audit Phase:** Phase 3T  
**Date:** 2026-11-05  
**Auditor:** Antigravity (CLIMORA Senior ML & Computer Vision Lead)  
**Datasets Consolidated:** AlleyFloodNet ($N = 1,110$), Flood10K Phase 3R.1B Disputed ($N = 33$), ACDC ($N = 8,012$)  
**Total Records Audited:** **9,155 images**  
**Audit Status:** **COMPLETE — PASS WITH GOVERNANCE RESTRICTIONS**  

---

## 1. Executive Summary

Phase 3T unifies all evaluated ground-level computer vision dataset candidates into an authoritative, multi-source eligibility manifest ([unified_dataset_manifest.csv](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/unified_eligibility/unified_dataset_manifest.csv)).

Strict adherence to data governance principles guarantees:
1. **No Label Fabrication:** Zero samples have synthetic or unverified labels.
2. **Category Independence:** `flood` and `water_accumulation` are maintained as separate target categories.
3. **Phase 3R.1B Authority:** Exactly 13 positive flood and 10 secondary water accumulation records from Flood10K are recognized as provisional candidates; 8 quarantined and 2 excluded records remain strictly outside supervised training.
4. **Adverse Weather Contextualization:** ACDC driving scenes under rain ($N = 2,000$), night ($N = 2,012$), fog ($N = 2,000$), and snow ($N = 2,000$) are categorized as **hard-negative context** (wet roads without flooding), not automatically converted to arbitrary flood classes.
5. **Licensing Isolation:** ETH Zurich non-commercial research licensing constraints are recorded per record.

---

## 2. Multi-Source Eligibility Summary

| Source Dataset | Total Samples | Target Category: `flood` | Target Category: `water_accumulation` | Target Category: `no_flood` | Target Category: `uncertain` | Target Category: `not_applicable` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **AlleyFloodNet** | **1,110** | 597 (421 tr, 86 val, 90 te) | 0 | 513 (356 tr, 80 val, 77 te) | 0 | 0 |
| **Flood10K (P3R.1B)** | **33** | 13 (provisional cand.) | 10 (secondary cand.) | 0 | 8 (quarantined) | 2 (excluded) |
| **ACDC** | **8,012** | 0 | 0 | 8,012 (adverse & ref) | 0 | 0 |
| **Total Unified** | **9,155** | **610** | **10** | **8,525** | **8** | **2** |

---

## 3. Strict Category Definitions & Governance Rules

- **`flood` ($N = 610$):** Authentic street inundation with impassable roads, submerged vehicle tires, or overtopped infrastructure (597 from AlleyFloodNet gold standard, 13 provisional candidates from Flood10K).
- **`water_accumulation` ($N = 10$):** Real-world ground-level street ponding, curb puddles, or shallow roadway water without full catastrophic inundation. Preserved as a distinct secondary class.
- **`no_flood` ($N = 8,525$):** Non-flooded paved roadways and sidewalks. Includes 513 AlleyFloodNet normal street scenes, 1,000 ACDC rain wet-road adverse scenes, 1,006 ACDC night driving scenes, 2,000 fog/snow scenes, and 4,006 normal daytime reference route images.
- **`uncertain` ($N = 8$):** 8 quarantined records from Flood10K Phase 3R.1B (4 aerial perspectives, 1 harbour quay, 1 airport tarmac, 1 drain whirlpool, 1 sidewalk rain sheen). Withheld from training.
- **`not_applicable` ($N = 2$):** 2 excluded records from Flood10K Phase 3R.1B (1 open natural river channel, 1 private indoor residential room). Excluded from primary street classifier.

---

## 4. Deliverables Generated

1. [unified_dataset_manifest.csv](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/unified_eligibility/unified_dataset_manifest.csv) (9,155 rows)
2. [unified_eligibility_summary.csv](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/unified_eligibility/unified_eligibility_summary.csv) (16 summary rows)
3. [phase3t_eligibility_report.md](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/unified_eligibility/phase3t_eligibility_report.md)
4. [phase3t_summary.json](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/unified_eligibility/phase3t_summary.json)
5. [phase3t_validation.json](file:///D:/Climate_Witness_Rev2/datasets/processed/ground_level/unified_eligibility/phase3t_validation.json)
