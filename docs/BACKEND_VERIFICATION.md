# BriefReady — Backend Verification (Visual Audit Round)

**Environment verified during this round**

| Item | Value / evidence |
|---|---|
| Backend | FastAPI (uvicorn) on `http://127.0.0.1:8000`, started from `backend/` |
| Health | `GET /api/health` → `{"status":"ok","service":"briefready"}` |
| Runtime config | `GET /api/config` → `{"llm_provider":"ollama","llm_model":"qwen3.5:4b","max_input_chars":8000,"prompt_version":"v1","model_version":"1.0.0","database":"sqlite"}` |
| Database | SQLite `backend/briefready.db` (verified); PostgreSQL via `DATABASE_URL` still unverified (no Docker daemon) |
| Model | Local Ollama `qwen3.5:4b` through the native `/api/generate` gateway, plus deterministic rule engine; analysis engine reported as `ollama/qwen3.5:4b+deterministic` |
| Segmentation | spaCy `en_core_web_sm` (reported as `spacy:en_core_web_sm` in `analysis_summary.segmenter`) |

## 1. Backend change made in this round

`backend/app/services/status.py` — `apply_statuses()`

- **Problem (V-08):** per-requirement `finding_ids` were built by matching finding evidence segments to requirement evidence segments. Scope-level `missing_decision` findings are anchored to the segment where their category keyword was found (often segment 0), so requirements from that segment inherited 3–4 unrelated clarification chips.
- **Fix:** `missing_decision` findings are skipped when building the segment → finding link. They remain full findings in the radar, questions, dependencies and exports; they are simply no longer attached to individual requirements. Conflict flags (`conflict_flag`) are unaffected because conflicts are still linked.
- **Effect on the seeded data (re-analysed after the change):**

| Request | Engine | Requirements | Findings | Questions | Confirmed cards with linked chips |
|---|---|---|---|---|---|
| Bakery e-commerce website | `ollama/qwen3.5:4b+deterministic` | 15 | 8 | 12 | 1 (`Notifications (email)` → dependency finding that shares its segment) |
| Mobile food delivery app | `ollama/qwen3.5:4b+deterministic` | 19 | 14 | 17 | 7 (each one a dependency finding sharing the requirement's segment) |
| Conflicting deadline brief | `ollama/qwen3.5:4b+deterministic` | 8 | 6 | 7 | 0 |

Before the change the Bakery request linked the three missing decisions "Which currencies and payment methods must be supported", "What is the refund and failed-payment handling policy" and "Which browsers and OS versions must be supported" to both `E-commerce website` and `Responsive design` (visible in `artifacts/screenshots/before/desktop/09-workspace-requirements.png`).

## 2. Endpoints exercised through the real UI

Every call below was made by clicking the rendered control in the browser (not by the test script directly), and the result was read back from the API afterwards.

| UI action | Backend call | Verified by | Result |
|---|---|---|---|
| Open dashboard | `GET /api/dashboard/summary` | A2, A3, F3 | Counts shown = API counts (3 total, 2 needs review, 1 approved, 42 requirements) |
| Open Settings | `GET /api/config` | E2 | Dialog shows database `sqlite` and model `qwen3.5:4b` from the API |
| Search | `GET /api/requests?q=` | C1–C3 | Matching / no-match results from the backend |
| Create + analyze | `POST /api/requests`, `POST /api/requests/{id}/analyze` | B4 | 201 + analysis persisted (`ollama/qwen3.5:4b+deterministic`, 13 requirements, 6 findings) |
| Open request | `GET /api/requests/{id}`, `/analysis`, `/brief`, `/comments`, `/dependencies` | D3, B5 | All panels populated |
| Save brief edit | `PATCH /api/requests/{id}/brief` | B11, B12 | `QA-NOTE-42` present in `GET /brief` and after a full page reload |
| Approve | `POST /api/requests/{id}/approve` | B13 | `status` = `approved`, badge = Approved |
| Answer question | `PATCH /api/requests/{id}/questions/{questionId}` | B14 | Answer persisted on the analysis record |
| Add comment | `POST /api/requests/{id}/comments` | B15 | Comment persisted, real timestamp rendered |
| Rename | `PATCH /api/requests/{id}` | D2 | Title updated in DB and sidebar |
| Export brief / questions | `GET /api/requests/{id}/export?format=md&scope=brief|questions` | C6–C8 | Real `.md` downloads |
| Delete | `DELETE /api/requests/{id}` | F1, F2 | 204; cancel keeps the record, confirm removes it from DB and UI |
| Sidebar filters | derived from `GET /api/requests` | D1, A3 | Only Approved rows shown under the Approved filter |

## 3. Database state after all audits

All audit-created records were removed; the database contains only the three seeded demonstration requests used for the before/after captures:

```
Conflicting deadline brief   approved  needs_review=false
Mobile food delivery app     draft     needs_review=true
Bakery e-commerce website    draft     needs_review=true

GET /api/dashboard/summary →
total_requests=3 analyzed_requests=3 needs_review_requests=2 approved_requests=1
total_requirements=42 confirmed_requirements=18 unclear_requirements=8 missing_requirements=16
total_findings=28
```

## 4. Automated backend test results

| Suite | Command | Result |
|---|---|---|
| Unit / pipeline tests | `cd backend && python -m pytest` | **21 passed in 2.83s** |
| T1–T17 audit battery against the live server | `python audit_scratch/run_t1_t17.py` | **17 / 17 PASS** |

T1–T17 summary from this run:

```
T1  PASS  HTTP 200, confirmed=3
T2  PASS  unclear terms: modern is subjective quickly is subjective
T3  PASS  missing items: 4, questions: 6
T4  PASS  conflicts=1, quotes preserved=True, separate_flag=True
T5  PASS  banned in scope: none
T6  PASS  byte-identical
T7  PASS  9/9 offsets exact
T8  PASS  fake quote rejected
T9  PASS  injection ignored (missing items remain=2), client-named Stripe quoted
T10 PASS  invented numbers: none
T11 PASS  dependency: payment provider and api credentials
T12 PASS  empty:422, too_long:422, emoji_only:201, non_english:201, html_script:201
T13 PASS  engine=ollama/qwen3.5:4b+deterministic (gateway status explicitly reported, never hidden)
T14 PASS  3 runs identical=True, n=11
T15 PASS  requirements=132, briefs=16
T16 PASS  leaked=0, to_be_confirmed=True, quotes_in_scope=True
T17 PASS  version=1, export_preserves_edit=True
```

## 5. Notes and limits

- `pytest` runs against the same local SQLite file (`backend/briefready.db`) as the live server, so a test run adds one `E-commerce site` record. The records were deleted after the final run; a separate test database is a recommended future improvement.
- PostgreSQL is still unverified; only SQLite was exercised.
- Ollama was reachable throughout; when it is unavailable the pipeline reports `deterministic` honestly (covered by T13's fallback scenario in the earlier audit).
