# CLIMORA Flood10K Negative Dataset Human-Review Schema

**Version:** 1.0.0  
**Domain:** Citizen Street-Flood Classification  
**Target Dataset:** Flood10K Normal Candidates ($4,394$ entries)  
**Schema Identifier:** `SCHEMA-F10K-NEG-REV-V1`  
**Status:** **AUTHORITATIVE HUMAN-REVIEW GUIDELINE**  

---

## 1. Objective and Task Scope

The primary objective of this review workflow is to identify, audit, and categorize high-quality **negative examples** for CLIMORA's citizen street-flood classification system.

### 1.1 Target Operational Task
The operational target for CLIMORA is strictly **binary / multi-class classification of citizen-uploaded ground-level photographs**:
- **Core Task:** Determine whether a smartphone photograph taken at ground or eye level depicts **street flooding** (water inundation over streets, roads, alleys, sidewalks, or building entrances).
- **Out of Scope:**
  - This task is **NOT** flood-depth estimation (e.g. measuring water depth in centimeters or inches).
  - This task is **NOT** vehicle submersion depth estimation.
  - This task is **NOT** structural flood damage severity scoring.

### 1.2 The Problem with Raw Negative Data
The Flood10K dataset contains $4,394$ candidate images bearing the raw publisher label `normal`. However, as proven in Phase 3H, over $75\%$ of these "normal" images were scraped via broad Google Search queries for "visual noise". Many depict indoor living rooms, product advertisements, close-up portraits, digital graphics, or broad natural landscapes having zero resemblance to urban street corridors.

> [!IMPORTANT]
> **Provisional Categories, Not Final Model Labels:**
> The eight categories defined in this schema are **human-review diagnostic categories**, designed to audit relevance and isolate street negatives. They do **not** represent automated model labels or deployment classes.

---

## 2. Provisional Review Categories

Reviewers must assign every inspected image to exactly one of the following eight provisional categories:

```
Flood10K Normal Candidate Images (4,394)
├── Street-Relevant Negatives (High Training Value)
│   ├── 1. dry_street                 (Dry paved/unpaved road, alley, or sidewalk)
│   ├── 2. wet_street_no_flood        (Damp/wet asphalt with glint, but no standing water)
│   └── 3. ordinary_puddle            (Minor, localized rainwater puddle in gutter/curb)
├── Out-of-Domain Non-Street Media (Filter Out)
│   ├── 4. other_outdoor_scene        (Parks, forests, mountains, beaches, sky)
│   ├── 5. indoor_scene               (Living rooms, offices, factories, classrooms)
│   ├── 6. graphic_or_screenshot      (Infographics, vector clip-art, memes, screenshots)
│   └── 7. irrelevant_or_non_photographic (Close-up objects, food, faces, animals, logos)
└── Ambiguous & Borderline Media
    └── 8. uncertain                  (Heavy blur, extreme underexposure, ambiguous view)
```

### Category 1: `dry_street`
- **Definition:** Outdoor ground-level view of a street, avenue, alley, parking lot, residential lane, or sidewalk with a completely dry surface.
- **Visual Cues:** Visible pavement texture, dry asphalt aggregate, clear lane markings, dry cobblestones, dust, pedestrians walking on dry pavement, vehicles on dry roadway.
- **Relevance:** **Tier-1 Prime Negative.** Crucial for teaching the model normal baseline street appearance.

### Category 2: `wet_street_no_flood`
- **Definition:** Outdoor street or sidewalk surface that is damp or wet from recent rainfall, exhibiting dark surface coloration and specular reflection, but **without standing water depth or continuous liquid accumulation**.
- **Visual Cues:** Mirror-like sheen on asphalt reflecting streetlights, sky, or car taillights; rain streaks on pavement; tire tracks without displacement waves; curbs clearly visible above road plane.
- **Relevance:** **Tier-1 Critical Negative.** Directly mitigates the high false-alarm rate identified in Phase 3G and Phase 3H on wet pavement.

### Category 3: `ordinary_puddle`
- **Definition:** Minor, localized rainwater accumulation restricted to small pavement depressions, curb gutters, or potholes, where the vast majority of the street remains passable and unobstructed.
- **Visual Cues:** Small pool ($< 1\text{ m}^2$) confined to a gutter drain or shallow pothole; water depth clearly below curb height; dry asphalt surrounding the puddle.
- **Strict Rule:**
  > [!WARNING]
  > **No Automated Mapping:**
  > Reviewers must **never automatically map `ordinary_puddle` to `no_flood` or `water_accumulation`**. Puddle samples must be flagged for secondary hydrologic audit because the boundary between an oversized puddle and localized street accumulation requires explicit municipal depth thresholds.

### Category 4: `other_outdoor_scene`
- **Definition:** Natural or landscaped outdoor environments that do **not** depict municipal street corridors, vehicular roads, or pedestrian alleys.
- **Visual Cues:** Forest trails, open agricultural fields, golf courses, manicured lawns, mountain peaks, sand beaches, open skies, desert dunes, or natural lakes/oceans without street infrastructure.
- **Relevance:** Low street training value; useful only for background non-street negative mining.

### Category 5: `indoor_scene`
- **Definition:** Interior views inside architectural structures.
- **Visual Cues:** Rooms with ceiling lights, furniture, carpets, tile flooring, interior doors, home appliances, retail shelves, office desks, indoor workshops.
- **Relevance:** **Zero Street Value.** Must be purged from street classifier training pools.

### Category 6: `graphic_or_screenshot`
- **Definition:** Non-photographic digital media, synthetic graphics, vector illustrations, or computer/phone screen captures.
- **Visual Cues:** Diagrams, weather charts, social media screenshots, text overlays, digital memes, clip-art, UI mockups, logos, vector drawings (PNG format).
- **Relevance:** **Corruptive Visual Noise.** Exclude completely from vision training.

### Category 7: `irrelevant_or_non_photographic`
- **Definition:** Photographic images where the primary subject is completely detached from street environments.
- **Visual Cues:** Extreme macro close-ups (e.g. insect, flower), plate of food, studio product photograph, close-up human portrait, clothing, isolated vehicle parts (e.g. steering wheel, dashboard).
- **Relevance:** **Irrelevant Noise.** Purge from training manifests.

### Category 8: `uncertain`
- **Definition:** Images where visual degradation, extreme lighting, heavy occlusion, or perspective ambiguity prevents a definitive human classification.
- **Visual Cues:** Pitch-black nighttime scene with severe underexposure, heavy lens smudge/rain blur obscuring the ground, or perspective shot through tinted frosted glass.
- **Relevance:** Flagged for senior reviewer consultation or permanent exclusion.

---

## 3. Reviewer Confidence Guidelines

Every reviewed image must be assigned an explicit confidence score:

| Confidence Level | Definition & Criteria |
| :---: | :--- |
| **`high`** | Image content is unmistakable. Surface conditions (dry, wet, puddle) or non-street environments (indoor, graphic) are clearly identifiable without ambiguity. |
| **`medium`** | Scene category is reasonably clear, but minor factors introduce uncertainty (e.g. distance from camera, slight glare, mixed ground surface of grass and asphalt). |
| **`low`** | Visual cues are contradictory or obscured (e.g. heavy shadows across a dark road, low thumbnail resolution $<200\text{ px}$, ambiguous dampness). |

---

## 4. Review Workflow and Data Contract

### 4.1 Immutability of Raw and Candidate Data
1. Reviewers must never modify original file names, paths, or directory locations.
2. The original dataset label (`normal`) is immutable and preserved in all exported ledgers.

### 4.2 Status Transitions
```
[Unreviewed Sample]
      │
      ▼
Status: "pending"
Relevance Category: null
Reviewer Confidence: null
Reviewer Notes: ""
      │
      ▼ (Human Reviewer Decision via Review Tool)
Status: "reviewed"
Relevance Category: Exactly 1 of 8 provisional categories
Reviewer Confidence: "high" | "medium" | "low"
Reviewer Notes: Optional text string
Reviewed At: ISO-8601 Timestamp
```

---

## 5. Licensing and Provenance Standards

For every candidate image, the review record maintains complete provenance:
- **Original Dataset Path:** e.g., `Flood10k/normal/lma1.jpg`
- **Source Stream:** `google_scrape_lma`, `google_scrape_images`, `twitter_hash_id`, `other_normal`
- **Cryptographic Hash:** Verified SHA-256 string
- **Declared Dataset License:** `CC BY-NC 4.0 (Mendeley Data V1, DOI: 10.17632/4sgcd7zdsp.1)`
- **Rights Verification Status:** **`UNVERIFIED_THIRD_PARTY_RIGHTS`**
- **Commercial Clearance Flag:** **`False`**

> [!CAUTION]
> **Legal Tenure Warning:**
> The publisher's declared CC BY-NC 4.0 license applies to the compilation and metadata; it does **not** guarantee title or commercial clearance over underlying images scraped from Twitter/X or Google Search. All records must retain the `commercial_cleared: False` and `UNVERIFIED_THIRD_PARTY_RIGHTS` designations.

