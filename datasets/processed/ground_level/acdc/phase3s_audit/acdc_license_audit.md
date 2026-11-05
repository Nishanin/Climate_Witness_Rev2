# CLIMORA Phase 3S: ACDC Dataset License & Rights Audit

**Audit Target:** Adverse Conditions Dataset with Correspondences (ACDC)  
**Licensor:** ETH Zurich (UID CHE-115.203.630), Switzerland  
**License Document:** `datasets/raw/acdc/extracted/License.pdf`  
**License Form:** End User License Agreement (EULA) for Research Use  
**Audit Date:** 2026-11-05  
**Auditor:** Antigravity (CLIMORA Project Lead)  

---

## 1. Executive Summary & Legal Classification

The ACDC dataset was procured from ETH Zurich's Computer Vision Lab (https://acdc.vision.ee.ethz.ch). It is governed by a legally binding End User License Agreement.

| Parameter | License Status | Impact on CLIMORA Project |
| :--- | :--- | :--- |
| **Commercial Use** | **STRICTLY PROHIBITED** (Section 2.4) | CLIMORA prototype may use ACDC under academic/research exemption; commercial product deployment is strictly barred without a commercial license. |
| **Redistribution** | **STRICTLY PROHIBITED** (Section 2.3) | Source images cannot be committed to Git, shared publicly, or redistributed. Only abstract representations (trained model weights) may be shared. |
| **Research Scope** | **PERMITTED** (Section 1.1) | Non-commercial academic research, teaching, scientific publications, and personal experimentation are explicitly authorized. |
| **Attribution** | **MANDATORY** (Section 2.2) | Mandatory citation of Sakaridis et al., ICCV 2021 on all publications, interfaces, and documentation referencing ACDC. |
| **Privacy / Anonymization** | **COMPLIANT** (Section 2.5 & README) | Only anonymized RGB (`rgb_anon`) images are extracted. Faces and license plates are obscured. Raw non-anonymized imagery is not downloaded. |

---

## 2. Key License Clauses & Analysis

### Section 1: Research Use License Grant
- **Clause 1.1:** *"The Dataset is made freely available to academic and non-academic entities for non-commercial purposes only (such as academic research, teaching, scientific publications, or personal experimentation) (the 'Research Purpose')."*
- **Clause 1.2:** Worldwide, royalty-free, non-sublicensable, non-transferable, and non-exclusive copyright license solely in furtherance of the Research Purpose.

### Section 2: License Permissions & Restrictions
- **Clause 2.2 (Citation Mandate):** Licensee must cite relevant publications as listed on https://acdc.vision.ee.ethz.ch/citation:
  > Christos Sakaridis, Dengxin Dai, and Luc Van Gool. "ACDC: The Adverse Conditions Dataset with Correspondences for Semantic Driving Scene Understanding." In *IEEE/CVF International Conference on Computer Vision (ICCV)*, 2021.
- **Clause 2.3 (Prohibition of Data Redistribution):** *"You agree not to share or distribute the Dataset or modified versions of it. It is permissible to distribute derivative works in as far as they are abstract representations of the Dataset (such as models trained on it or additional annotations that do not directly include any of our data) and they do not allow to recover the dataset or something similar in character."*
- **Clause 2.4 (Commercial Prohibition):** *"You shall not use the Dataset or any derivative work for commercial purposes as, for example, licensing or selling the data, or using the Dataset with a purpose to procure a commercial gain."*
- **Clause 2.5 (Ethical & Civil Use Restriction):** Expressly prohibited from military use, non-civil, or immoral applications.

---

## 3. Compliance Directive for CLIMORA

1. **No Source Image Redistribution:** All ACDC RGB and GT files remain exclusively under `datasets/raw/acdc/` (which is untracked in `.gitignore`). Never stage or push ACDC images to Git.
2. **Derivative Works Compliance:** Model checkpoints trained on adverse weather representations are legally compliant derivative works under Clause 2.3, provided they are abstract mathematical weights and do not allow image reconstruction.
3. **Prototype Research Status:** CLIMORA's prototype submission for 7 November 2026 operates as an academic research and technical prototype. Any future commercial deployment requires replacing ACDC imagery with commercially licensed or open-domain CC-BY/CC0 adverse-weather assets.
