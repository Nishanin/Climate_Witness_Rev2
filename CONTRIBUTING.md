# Contributing to Climate Witness (Rev 2)

Welcome to **Climate Witness**. This document defines the engineering standards, ownership boundaries, Git workflows, and integration conventions for the three-contributor collaborative development team.

---

## 1. Contributor Roles & Ownership Boundaries

To eliminate merge conflicts and ensure clear accountability across the stack, the project is structured into three dedicated contributor domains:

| Role | Primary Contributor Domain | Owned Paths & Responsibilities | Key Deliverables & Dependencies |
| :--- | :--- | :--- | :--- |
| **Contributor 1** | **Backend & Database Infrastructure** | `database/`<br>`backend/src/config/`<br>`backend/src/repositories/`<br>`backend/src/middleware/`<br>`backend/src/validators/`<br>`backend/src/server.js`<br>`backend/src/app.js`<br>`backend/tests/unit/` | • PostgreSQL 15 + PostGIS 3.3 migrations & schema assertion tests<br>• Least-privilege DB connection pooling (`cw_app` role)<br>• Express routing, rate limiting, HMAC validation<br>• Error handling and transactional integrity |
| **Contributor 2** | **Spatial Engine, Ingestion & Evaluation** | `backend/src/ingestion/`<br>`backend/src/services/` (Fusion & Spatial)<br>`backend/tests/evaluation/`<br>`fixtures/` | • NASA GPM IMERG parser & spatial context provider<br>• Spatio-temporal evidence fusion algorithm (~500m grid)<br>• Historical replay runner & baseline benchmarks (B0, B1, B2)<br>• Synthetic fixture generation & strict `is_synthetic` isolation |
| **Contributor 3** | **Frontend Application & Geospatial UI** | `frontend/`<br>`docs/` (UI design system updates) | • React + Vite application initialization and build pipeline<br>• Interactive Leaflet map (grid overlay, confidence layers)<br>• Evidence provenance inspector & timeline replay scrubber<br>• Shared design system (dark mode, glassmorphism, accessibility) |

---

## 2. Git & Collaborative Workflow

### 2.1 Branching Convention
All development is conducted via short-lived topic branches branched from `main`. Direct pushes to `main` are strictly prohibited.

```text
feat/<contributor-role>-<feature-description>     # New feature (e.g., feat/backend-cell-repository)
fix/<contributor-role>-<bug-description>         # Bug fix (e.g., fix/spatial-point-in-polygon)
docs/<contributor-role>-<doc-topic>              # Doc update (e.g., docs/eval-add-b2-metrics)
test/<contributor-role>-<test-suite>             # Tests (e.g., test/schema-v3-assertions)
```

### 2.2 Commit Message Standard
Follow Conventional Commits:
- `feat(db): add 003 cell spatial index migration`
- `feat(api): implement GET /api/v1/grid/cells with pagination`
- `fix(ingestion): correct IMERG timestamp UTC parsing`
- `test(eval): add B0 baseline replay verification script`
- `docs(arch): clarify composite foreign key relationship`

### 2.3 Pull Request Protocol
1. **Scope:** Keep PRs atomic (< 400 lines of diff where possible).
2. **Review Requirement:** Minimum of one review from another contributor before merging.
3. **Automated / Local Pre-Merge Checklist:**
   - [ ] All database migrations pass assertions on a clean disposable database (`schema_tests.sql`, `schema_tests_v2.sql`).
   - [ ] Code passes syntax and linting checks (`npm run lint` or `node --check`).
   - [ ] No hardcoded passwords, personal machine paths, or live credentials in diffs.
   - [ ] API endpoints conform exactly to the canonical contract in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
   - [ ] Synthetic fixtures carry explicit `is_synthetic: true` flags.
   - [ ] Core specifications in `docs/` updated if architectural decisions are impacted.

---

## 3. Database Migration & Integrity Rules

The PostgreSQL + PostGIS schema is the foundational anchor of Climate Witness. All contributors must strictly adhere to the following database rules:

1. **Non-Destructive Evolution:** Never modify or delete previously executed migration files (`001_core_revised.sql`, `002_integrity_and_roles.sql`). New changes must be introduced in sequential, numbered migration files (e.g., `003_feature_name.sql`).
2. **Mandatory Companion Tests:** Every new migration file must have a matching companion test file (e.g., `schema_tests_v3.sql`) validating schema constraints, triggers, and rollback compatibility.
3. **Composite Key Integrity:** Always honor composite primary and foreign keys:
   - `grid_cells(cell_id, resolution_m)`
   - `hazard_state(cell_id, valid_time)`
   - `evidence_records(source_id, external_reference)`
4. **Least-Privilege Enforcement:** Application code must connect exclusively as the restricted database role `cw_app`. Do not grant `cw_app` DDL, superuser, or table-drop permissions.
5. **Spatial Trigger Respect:** The fail-closed trigger `check_hazard_spatial_match` prevents hazard state insertion if spatial boundaries mismatch grid cells. Never disable this trigger in production code.

---

## 4. Shared Frontend Design System

Contributor 3 leads the frontend design, adhering to these visual, UX, and accessibility standards:

### 4.1 Theme & Aesthetics
- **Theme:** Rich dark mode default (`#0B0F19` slate background with `#1E293B` card surfaces).
- **Glassmorphism:** Subtle background blurs (`backdrop-filter: blur(12px)`) for map floating control decks, legend overlays, and timeline scrubbers.
- **Typography:** Modern sans-serif via Google Fonts (`Inter` or `Outfit`). Monospace (`JetBrains Mono` or `Fira Code`) for geospatial coordinates, timestamps, and confidence percentages.

### 4.2 Semantic Hazard Palette
Hazard states must be visually distinct and accessible:
- **Normal / Low (`p < 0.35`):** Emerald green (`#10B981` border, `rgba(16, 185, 129, 0.2)` fill).
- **Advisory (`0.35 <= p < 0.65`):** Amber / Gold (`#F59E0B` border, `rgba(245, 158, 11, 0.25)` fill).
- **Warning (`0.65 <= p < 0.85`):** Deep orange (`#F97316` border, `rgba(249, 115, 22, 0.35)` fill).
- **Critical (`p >= 0.85`):** Crimson red (`#EF4444` border, `rgba(239, 68, 68, 0.45)` fill).

### 4.3 Uncertainty & Confidence Visualization
- High epistemic uncertainty (`p_std > 0.20` or evidence count < 2) must be visually indicated using diagonal hatch stripes or dotted cell borders.
- A cell must **never** display high hazard severity without visibly rendering its corresponding uncertainty rating.

### 4.4 Geospatial UI (Leaflet) Rules
- Render ~500m Pune PMC grid as an interactive GeoJSON vector layer.
- Clicking any cell opens the **Evidence Provenance Drawer**, detailing:
  - Posterior probability ($p$) and standard error ($\sigma$).
  - Underlying evidence points (time received, source authority weight, sensor reading vs crowd report).
  - Explicit warning badge if any backing evidence is synthetic (`is_synthetic = true`).
- Timeline scrubber at bottom screen allows replaying historical flood sequences minute-by-minute or hour-by-hour.

### 4.5 Accessibility
- All color indicators must be accompanied by textual status labels or distinctive icons (WCAG 2.1 AA compliant).
- Map keyboard navigation must allow selecting cells via Tab / Arrow keys.

---

## 5. Ingestion, Provenance & Data Reality Rules

1. **Synthetic Data Labeling:** Any test observation, mock sensor data, or synthetic crowd report must have `is_synthetic = true` in the database, API payload, and UI badge.
2. **IMD Data Ban:** Do not write direct scrapers or unauthenticated requests to `api.imd.gov.in`. IMD API access is restricted to `.gov.in` domain credentials and IP whitelisting. Use NASA GPM IMERG staging with deterministic mock fallbacks.
3. **NASA GPM IMERG Framing:** Clearly document IMERG as a coarse (~10 km) regional rainfall indicator, not localized street-level storm drain monitoring.
4. **Sentinel-1 Framing:** Document SAR flood water masks as future research exploration only; do not include Sentinel-1 in MVP sprint deliverables.
5. **No Operational Claims:** Do not label the system as a real-time municipal warning system or emergency dispatch tool. It is an engineering research prototype for confidence-aware spatio-temporal fusion.

---

## 6. Canonical Documentation Cross-References

Before creating or altering architecture, consult the authoritative documentation suite:
- [README.md](README.md) — Quickstart, environment prerequisites, and database setup.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — System architecture, database schema, composite keys, `/api/v1` routes, and component specs.
- [docs/DECISIONS.md](docs/DECISIONS.md) — Authoritative decision log, PMC boundary limits, and architectural constraints.
- [docs/EVALUATION.md](docs/EVALUATION.md) — Evaluation framework, B0/B1/B2 baselines, historical replay, and label limitations.
