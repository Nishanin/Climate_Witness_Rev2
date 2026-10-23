# Climate Witness — Evaluation and Historical Replay Specification

**Status:** Authoritative Evaluation Framework  
**Scope Authority:** Consistent with [DECISIONS.md](DECISIONS.md)  
**Study Area:** Pune Municipal Corporation (PMC), Maharashtra, India

---

## 1. Core Research Question and Evaluation Principles

Climate Witness is structured to answer a fundamental operational question:
> *Can quality-controlled spatio-temporal fusion of heterogeneous ground observations and environmental context provide a demonstrably more reliable localized flood-state assessment than an environmental baseline alone?*

### Critical Evaluation Guardrails
1. **No Unsubstantiated Predictive Claims:** Real-world quantitative accuracy (F1, precision, recall, IoU) **must not be claimed** until curated, independent, spatially and temporally resolved ground-truth reference labels are acquired and verified.
2. **The Positive-Unlabeled (PU) Reality:** In citizen reporting systems, unobserved areas cannot be assumed to be dry. Absence of citizen reports indicates an absence of witnesses or digital connectivity, not absence of floodwaters.
3. **Strict Separation of Inputs and Labels:** Citizen ground reports ingested by the fusion engine must **never** be reused as reference labels for scoring. Circular ground truth is strictly barred.
4. **Synthetic Data Isolation:** Synthetic test fixtures must be explicitly tagged `data_origin = 'synthetic'` and used strictly for pipeline correctness and deterministic regression testing. They must be completely excluded from reported real-world metrics.

---

## 2. Baseline Hierarchy

To measure fusion efficacy without self-deception, Climate Witness compares three structured methods:

### Method B0: Environmental Baseline
- **Description:** A rule-based baseline driven strictly by physical environmental context without citizen observations.
- **Inputs:** Regional rainfall accumulations (NASA GPM IMERG or frozen gauge data) coupled with static topographic susceptibility priors (e.g. elevation, slope, and Height Above Nearest Drainage - HAND derived from Copernicus DEM GLO-30).
- **Behavior:** Highlights cells in low-lying natural drainage corridors during sustained heavy precipitation.

### Method B1: Baseline Plus Raw Reports
- **Description:** Combines Method B0 with raw citizen ground observations subject only to basic structural syntactic checks (valid coordinates, in-study-area, non-future timestamp).
- **Vulnerability:** Highly susceptible to duplicate report bursts, unverified claims, and localized false alarms.

### Method B2: Quality-Controlled Spatio-Temporal Fusion
- **Description:** Full Climate Witness fusion engine incorporating:
  - Temporal freshness decay relative to assessment cutoff `T`.
  - Spatial proximity grouping to collapse near-duplicates (e.g. reports within 150 m and 15 min).
  - Multi-source independence checks (citizen-only reports never produce `corroborated`).
  - Spatial consistency filtering against topographic drainage corridors.
  - Reason-coded operational flags.

### Method B3 (Deferred): Machine Learning Fusion
- **Status:** Explicitly out of scope for the MVP. ML classifiers or neural networks will only be considered after Methods B0–B2 have been benchmarked on verified historical reference data.

---

## 3. Data Feasibility and Reference-Label Reality

A rigorous data feasibility spike was conducted during the project audit to evaluate candidate real-world datasets for Pune:

| Candidate Source | Spatial / Temporal Scale | Ground Truth Usability | Feasibility Finding |
| :--- | :--- | :--- | :--- |
| **IFI-Impacts (Zenodo 11275211)** | District level (>15,600 km²); multi-day | **Unusable as micro-grid ground truth** | Only records that a flood occurred somewhere within Pune District during a multi-day disaster window. Cannot validate ~500 m cells. |
| **NASA GPM IMERG** | 0.1° × 0.1° (~10 km); half-hourly | **Coarse contextual rainfall only** | Pune urban core spans only 2–4 cells. Useful as antecedent rain context for B0, but cannot resolve localized street flooding. |
| **IMD API (`api.imd.gov.in`)** | Station-level; hourly | **Inaccessible for open development** | Access is restricted to government `.gov.in` credentials, static IP whitelisting, and JWT tokens. Automated live ingestion blocked. |
| **Sentinel-1 SAR GRD** | 10 m pixel spacing; 6–12 day repeat | **Unsuitable for urban flash floods** | 6–12 day repeat cycle misses 2–6 hour pluvial events. Severe radar shadow and double-bounce in dense city corridors mask flooded streets. |
| **OpenStreetMap (OSM)** | High-precision vector geometries | **Valuable static spatial prior** | Provides accurate Mula/Mutha river lines and natural stream corridors (Ambil Odha). Does not provide dynamic flood extents. |

### Conclusion on Ground Truth:
Because independent, time-stamped, cell-level (~500 m) reference labels are **not available in public open-access format for Pune**, the Climate Witness MVP is formally scoped to:
1. **Engineering Validation:** Verifying end-to-end data pipelines, API contracts, relational constraints, and append-only auditability.
2. **Deterministic Historical Replay:** Reconstructing past evidence states with zero future-data leakage using frozen historical event manifests.

---

## 4. Candidate Historical Flood Events in Pune

Two prominent historical events illustrate the domain complexity and must be modeled with care:

### Event 1: September 25–26, 2019 (Ambil Odha Flash Flood)
- **Mechanism:** **Pluvial Flash Flood + Urban Drainage Collapse.**
  - Localized cloudburst (~87–110 mm in 4–5 hours) over the southern Pune urban core (Katraj hills catchment).
  - Natural drainage channels (Ambil Odha) were constricted by urban encroachment and culverts, causing catastrophic wall collapses and flash flooding in Sahakar Nagar, Padmavati, and Aranyeshwar.
- **Reference Evidence:** News archives, municipal incident logs, and post-disaster academic watershed studies.
- **Modeling Relevance:** Demonstrates severe localized pluvial flooding where regional rain gauges and satellite imagery failed to capture the localized cloudburst peak. Ideal scenario for evaluating Method B2 fusion against Method B0.

### Event 2: July 24–25, 2024 (Mutha River Dam Release Inundation)
- **Mechanism:** **Fluvial Overflow / Upstream Dam Discharge.**
  - Continuous heavy precipitation in the Western Ghats filled the upstream Khadakwasla Dam.
  - Irrigation authorities discharged >35,000–40,000 cusecs into the Mutha River, overtopping riverbanks and submerging riverside neighborhoods (Sinhagad Road, Ekta Nagar, Pulachi Wadi).
- **Reference Evidence:** Pune Municipal Corporation disaster records, irrigation department blue/red flood lines, and fire brigade boat rescue logs.
- **Modeling Caveat:** A pluvial rainfall baseline (B0) using city rain gauges **would predict zero hazard**, because the rainfall occurred upstream in the catchment, not in the city. Evaluating this event requires dam discharge data, demonstrating why flood mechanism tagging is mandatory in `replay_events`.

---

## 5. Historical Replay Protocol and `available_at` Isolation

The historical replay engine reconstructs the system's exact state at any arbitrary historical cutoff timestamp $T_{\text{cutoff}}$:

```
Timeline: ------------------- T_cutoff ------------------------> Now
                              │
  [Evidence A: available_at <= T_cutoff]  ===> INCLUDED in Replay
  [Evidence B: available_at >  T_cutoff]  ===> EXCLUDED from Replay (Future Leakage Protected)
```

### Protocol Requirements
1. **Strict Replay Query:**
   ```sql
   SELECT * FROM observations
    WHERE study_area_id = :studyAreaId
      AND available_at <= :cutoffTime
      AND observed_at BETWEEN :windowStart AND :cutoffTime;
   ```
2. **Frozen Configuration Hash:** Every replay run freezes the rule-set thresholds (freshness decay rates, duplicate radius) into a stable `config_hash`.
3. **Input Manifest:** `hazard_assessments.input_manifest` records the exact set of observation and measurement IDs considered, ensuring that running replay with identical inputs yields hash-identical results.
4. **Reproducibility Guarantee:** Any test comparing baseline B0 and fusion B2 must execute against the identical frozen dataset snapshot stored in `evaluation_runs.data_snapshot`.

---

## 6. Related Documentation

- [README.md](../README.md) — Project onboarding, prerequisites, and database setup.
- [CONTRIBUTING.md](../CONTRIBUTING.md) — Contributor roles, Git branching, PR checklist, and frontend design system.
- [ARCHITECTURE.md](ARCHITECTURE.md) — System architecture, database schema, composite keys, `/api/v1` routes, and component specs.
- [DECISIONS.md](DECISIONS.md) — Authoritative ADRs, scope boundaries, and open blocker registers.


