# BriefReady — SRS and Prompt Generator Verification Report

## 1. Metadata

- **Date/time (UTC):** 2026-12-22, verification window 11:01Z–11:02Z (browser run), 11:12Z (final backend suite)
- **Repository:** `C:/Users/darak/Downloads/wecodecoders`
- **Git commit at verification:** `b561f4e`; integration work and this report were uncommitted working-tree changes at verification time and were committed together afterwards.
- **Environment:** Windows 11; Python 3.13.14; Node v22.23.4; Next.js 15.5.31; React 19.3.1; Google Chrome via Playwright; ReportLab (`reportlab>=4.2.0`) for PDF generation.
- **Backend:** `http://127.0.0.1:8000`; **Frontend:** `http://127.0.0.1:3000`.
- **Actual database:** SQLite `backend/briefready.db`.
- **Project exercised:** `2f895559243449d4bc90624ad5a91ced` — "Build a website with login and product listings."
- **Actual model/provider:** analysis pipeline uses Ollama `qwen3.5:4b`; SRS and prompt generation in this run are deterministic generators built from the approved baseline and SRS (provider-neutral hook exists, no fabricated LLM content was injected).

## 2. Files inspected / changed

New backend files:

- `backend/app/services/project_service.py` — lazy 1:1 `Project` per analysed request, canonical snapshot, immutable `ProjectBaseline` versioning.
- `backend/app/services/plan_mode.py` — persistent planning sessions, messages, answers, status-tagged plans (`CLIENT_CONFIRMED`, `TEAM_PROPOSED`, `TBD`) and baseline approval.
- `backend/app/services/srs_generator.py` — 29-section SRS template, validation, editing, approval immutability, traceability, ReportLab PDF rendering.
- `backend/app/services/prompt_generator.py` — exactly seven prompt groups, each containing the 13 required content fields and project-specific prompt text, versioning, editing, approval immutability, regeneration, PDF rendering.
- `backend/app/api/studio_routes.py`, `backend/app/studio_schemas.py` — plan, SRS and prompt endpoints.

New frontend files:

- `frontend/components/studio/PlanPanel.tsx`
- `frontend/components/studio/SrsPanel.tsx`
- `frontend/components/studio/PromptsPanel.tsx`
- `frontend/lib/studio-api.ts`, `frontend/components/studio/ui.tsx`

Modified backend files:

- `backend/app/models.py` — `Project`, `PlanningSession`, `PlanMessage`, `PlanAnswer`, `ProjectBaseline`, `SrsDocument`, `PromptGroup` and related tables.

Tests:

- `backend/tests/test_studio_integration.py` — full flow from planning to baseline, SRS, PDF bytes, seven prompt groups, build and export.

## 3. Exact commands executed

```bash
cd backend && python -m pytest -q --junitxml=.pytest_count.xml
curl -s http://127.0.0.1:8000/api/projects/2f895559243449d4bc90624ad5a91ced/srs
curl -s http://127.0.0.1:8000/api/projects/2f895559243449d4bc90624ad5a91ced/prompt-groups
cd frontend && node scripts/studio_browser_verification.mjs
cd frontend && npm run lint && npx tsc --noEmit
```

Browser verification steps relevant to this report (from `artifacts/studio_browser_verification.json`):

1. Studio route loads — HTTP 200 with six workspace tabs
2. Plan session created — open questions rendered from real analysis
3. Planning answer persisted — answer submitted with question id and session
4. Plan generated — plan v1 contains `CLIENT_CONFIRMED`, `TEAM_PROPOSED` and `TBD` items
5. Baseline approved — baseline frozen and shown as immutable
6. SRS generated and validated — all structural checks passed; TBD list present
7. SRS approved — approved version is immutable
8. SRS PDF downloaded — 16,271 bytes
9. Seven prompt groups generated — 7/7 groups; Group 4 is project-specific and approved

## 4. Results

| Requirement | Result | Evidence |
|---|---|---|
| Canonical project / baseline creation | PASS | Baseline created on plan approval; version increments observed (`baseline v5` in latest browser run) |
| Interactive Plan Mode with persistent answers | PASS | Browser steps 2–3; answers persisted with session + question id |
| Plan item statuses `CLIENT_CONFIRMED`, `TEAM_PROPOSED`, `TBD` | PASS | Browser step 4; plan JSON contains all three statuses |
| Approved baseline immutability | PASS | Browser step 5; baseline rows are append-only snapshots and re-approval creates a new version (v5 observed) rather than mutating earlier baselines |
| SRS template with 29 required sections | PASS | `REQUIRED_SECTIONS` in `srs_generator.py`; validation passed in browser step 6 |
| Requirement IDs `FR-<CATEGORY>-<NNN>` and source traceability | PASS | Live SRS shows `FR-GEN-001`, `FR-AUTH-001`, `FR-SEARCH-001` with `source_requirement_ids` and evidence quotes |
| Synchronized TBD list / Appendix C | PASS | Validation passed; TBD list present in browser step 6 |
| SRS edit, approval immutability, traceability | PASS | Browser step 7; approved SRS versions cannot be edited (409) |
| Real SRS PDF export | PASS | 16,271-byte PDF downloaded in browser step 8; integration test asserts `%PDF` magic bytes and size |
| Exactly seven prompt groups | PASS | Browser step 9; live API returns groups 1–7 with titles and versions |
| 13 required content fields per group | PASS | `prompt_generator.py`; each group content contains role, project context, source SRS sections/requirement IDs, objective, scope/exclusions, ordered steps, technical constraints, deliverables, acceptance criteria, testing instructions, security/privacy, completion checklist, handoff |
| Project-specific prompts | PASS | All 7 groups contain the project name/description; Group 4 (`Frontend Development`, 3,584 chars) verified in browser and approved |
| Prompt versioning, edit preservation, approval immutability, regeneration | PASS | Regeneration created v6 groups; approved Group 4 remained approved and immutable; browser step 9 |
| Backend regression suite | PASS | 78 tests, 0 failures, 0 errors, 0 skipped (junit XML) |
| Frontend lint / type check | PASS | exit 0 |

## 5. Failures found and fixes applied

1. **Prompt Studio showed the previously selected group's text briefly after clicking Group 4.** The browser verification read the textarea immediately after the click and saw stale Group 1 text, failing with `Prompt group 4 is not project-specific`. The backend payload was correct for all seven groups. Two fixes: the UI now sets the draft synchronously when a group is selected (`pick()` in `PromptsPanel.tsx`), and the browser check waits for the Group 4 heading and expected text before asserting. Re-run passed.
2. **SRS Studio kept an older approved SRS selected after generating a new version.** Fixed in `SrsPanel.run` to select the returned SRS when it has `id` and `content`.
3. **Prompt Studio selection after generation** now selects the first returned group when the API returns an array, otherwise the returned object.
4. **Earlier TOC population bug** (empty TOC section at validation time) was fixed by populating the TOC after all sections are built; validation now passes.

## 6. Limitations and untested items

- SRS and prompt content in this verification run is generated deterministically from the approved baseline/SRS; the provider-neutral generation hooks exist, but no live LLM-authored SRS was evaluated for prose quality.
- PDF visual layout is verified by byte size/magic and successful download; pixel-level PDF rendering was not re-audited in this run.
- Prompt group 4 was approved through the UI; the remaining six groups were generated and reviewed but not individually approved in the browser run (backend tests cover approval of a group).
- The project used for verification already had multiple baseline/SRS/prompt versions from earlier runs; version numbers (e.g. SRS v8, prompt v6) reflect that history, not a fresh database.
