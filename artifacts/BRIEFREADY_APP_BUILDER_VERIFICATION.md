# BriefReady — App Builder Verification Report

## 1. Metadata

- **Date/time (UTC):** 2026-12-22, browser run 11:01Z–11:02Z; backend suite 11:12Z
- **Repository:** `C:/Users/darak/Downloads/wecodecoders`
- **Git commit at verification:** `b561f4e`; integration work and this report were uncommitted working-tree changes at verification time and were committed together afterwards.
- **Environment:** Windows 11; Python 3.13.14; Node v22.23.4 (used for generated project validation and tests); Next.js 15.5.31; React 19.3.1; Google Chrome via Playwright.
- **Backend:** `http://127.0.0.1:8000`; **Frontend:** `http://127.0.0.1:3000`.
- **Actual database:** SQLite `backend/briefready.db`; generated files on disk under `backend/.generated_projects/` (git-ignored), exports under `backend/.exports/`.
- **Project exercised:** `2f895559243449d4bc90624ad5a91ced` — "Build a website with login and product listings."
- **Actual provider/model for build:** `deterministic` / `deterministic-v1` (clean-room zero-dependency Node.js template; no LLM-generated code was claimed or used).
- **Actual preview process:** local Node subprocess on a dedicated loopback port (`http://127.0.0.1:64002` in the recorded run), filtered environment, health checked. Not hardened container isolation.

## 2. Files inspected / changed

New backend files:

- `backend/app/services/app_builder.py` — build plan, approval gate, background build worker, persisted events, generated template files, safe path validation, file version history/edit/restore, preview start/status/stop, requirement test runner, ZIP export, approval-gated deployment.
- `backend/app/api/studio_routes.py` — build, file, preview, test, export and deployment routes.

New frontend files:

- `frontend/components/studio/BuilderPanel.tsx` — three-panel App Builder: plan/events/deploy, preview/tests, code/files.
- `frontend/components/studio/TestsPanel.tsx` — test and build report view.

Modified backend files:

- `backend/app/models.py` — `BuildJob`, `BuildEvent`, `GeneratedFile`, `FileVersion`, `TestRun`, `Deployment`, `PreviewSession`.

Tests:

- `backend/tests/test_studio_integration.py` — covers plan → approval → start → READY, files and version restore, ZIP export/download, requirement tests, preview start/status/stop, SSE replay, deployment gating, and path traversal rejection.

## 3. Exact commands executed

```bash
cd backend && python -m pytest -q --junitxml=.pytest_count.xml
cd frontend && node scripts/studio_browser_verification.mjs
cd frontend && npm run lint && npx tsc --noEmit
```

Browser verification steps relevant to this report (from `artifacts/studio_browser_verification.json`, 19/19 PASS):

1. Build plan created — plan waits for explicit approval before writing files
2. Build plan approved — job moved to `QUEUED`
3. Build reached READY — persisted events and generated files present (progress 100%)
4. Preview running — iframe loaded "Build a website with login and product listings." with 3 scope items
5. Preview stopped — preview process stopped and state persisted
6. Requirement tests run — automated tests passed; uncovered requirements marked manual/not automated
7. ZIP export downloaded — 8,765 bytes
8. Generated file edited and versioned — `README.md` saved as v2 with manual version history

Live API evidence collected after the run:

```text
GET /api/projects/{id}/builds   → latest build d9c199… status READY, provider deterministic, model deterministic-v1, progress 100
GET /api/projects/{id}/files    → 12 files: .env.example, README.md, data/db.json, lib/app.js,
                                  package.json, project.config.json, public/app.js, public/index.html,
                                  public/styles.css, server.js, srs_traceability.json, tests/app.test.js
GET /api/projects/{id}/tests    → latest run PASSED: total 6, passed 4, failed 0, skipped 2 (manual / not automated)
GET /api/projects/{id}/preview/status → status stopped, running false (after test)
```

## 4. Results

| Requirement | Result | Evidence |
|---|---|---|
| Plan-before-code with explicit approval gate | PASS | Build starts in `WAITING_FOR_APPROVAL`; "Approve plan" required before "Start build" appears; browser steps 1–2 |
| Persisted build states and events | PASS | Job progressed `QUEUED → GENERATING → VALIDATING → BUILDING → TESTING → READY`; events with sequence numbers displayed in UI; SSE replay covered by backend tests |
| Clean-room generated app template | PASS | Zero-dependency Node.js full-stack app: static UI, REST API, JSON-file persistence |
| Real generated files | PASS | 12 files persisted and listed in the Code panel |
| Generated app validation and build | PASS | Build reached `READY` at 100%; generated `tests/app.test.js` ran with Node's built-in test runner |
| Safe path validation | PASS | `_safe_rel_path` rejects absolute paths and `..`; covered by `test_generated_file_path_traversal_is_rejected` |
| Web IDE: file view, edit, version history, restore | PASS | `README.md` edited and saved as v2 (`manual`), version chips displayed; restore covered by backend test |
| Live preview with health check | PASS | Iframe loaded generated app title and 3 confirmed scope items; preview stopped cleanly afterwards |
| Requirement-to-test traceability | PASS | 3 template tests + 3 requirement cases; 1 requirement automated (`FR-SEARCH-001` matched the item/list slice), 2 requirements marked `NOT_AUTOMATED` with manual procedure; no false PASS |
| ZIP export verified | PASS | 8,765-byte ZIP downloaded; export verifies archive via `testzip()` and file-name comparison |
| Deployment approval gating | PASS | Backend test confirms deployment without explicit approval/note is rejected; with approval returns truthful `BLOCKED` because no deployment provider is configured |
| Backend regression suite | PASS | 78 tests, 0 failures, 0 errors, 0 skipped |
| Frontend lint / type check | PASS | exit 0 |

## 5. Failures found and fixes applied

1. **Generated app showed an empty "Confirmed scope" list and blank requirement statements.** The App Builder read `fr["statement"]`, but SRS functional requirements store their behaviour in `expected_behavior` (with `title`/`description`). As a result `project.config.json` had `features: []`, the plan's requirement map had empty statements, and every requirement was misclassified as manual. Fix: added `_fr_statement()` in `app_builder.py` (fallback order: `statement` → `expected_behavior` → `description` → `title` → `feature`) and used it for plan pages, requirement map, generated features, traceability and test names. After rebuild, the preview rendered 3 confirmed scope items and traceability classified `FR-SEARCH-001` as automated.
2. **Preview test raced the generated app's async metadata fetch.** The browser check counted `#feature-list li` immediately after the title appeared, before `/api/meta` populated the list. Fixed the verification script to wait for the first scope item; the underlying app behaviour was correct once the data bug above was fixed.
3. **Leftover running preview blocked "Start preview".** After a failed verification run the previous preview process was still running, so the UI correctly showed "Stop preview". Fixed the verification script to stop any existing preview first. This was test-state cleanup, not a product bug.
4. **Preview iframe title/probe timing** — the script now waits for the feature list before asserting scope rendering.

## 6. Limitations and untested items

- **Only one generated app template exists**: a zero-dependency Node.js working-item CRUD app with static UI and JSON-file storage. The generated app does not implement login, product listings, payments or any requirement outside the working-item slice; those requirements are truthfully reported as `NOT_AUTOMATED` manual procedures. This is documented in the generated `README.md`.
- **AI code generation**: builds in this run used the deterministic template provider (`deterministic-v1`), not an LLM. Provider-neutral generation hooks exist, but LLM-authored code generation was not verified.
- **Preview isolation**: the preview runs as a local subprocess with a filtered environment, dedicated loopback port and health check. It is **not** a hardened container/sandbox; this is stated in the API `isolation_note` and UI.
- **Bounded auto-fix**: the job state machine and `auto_fix_max_cycles` setting exist and `REPAIRING` is a persisted state, but no failing build was exercised to trigger a repair cycle in this run; auto-fix is NOT TESTED end-to-end.
- **Deployment**: no deployment provider is configured; the endpoint returns `BLOCKED` truthfully. No real deployment was performed.
- **Version history**: the UI edit created v2 of `README.md`; restore is covered by backend tests, not clicked in the browser run.
- **Generated app data** (`data/db.json`) is prototype file storage and not safe for concurrent production use.
