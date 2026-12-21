# BriefReady — Backend Integration Report

Date: 2026-12-20. Runtime: FastAPI backend at `http://127.0.0.1:8000`, Next.js frontend at `http://127.0.0.1:3000`, SQLite at `backend/briefready.db`, Ollama `qwen3.5:4b` at `http://127.0.0.1:11434`.

All checks below were executed against the running server. No endpoint returns canned data.

## 1. Capability verification

| Capability | Endpoint | Verified behaviour | Evidence |
|---|---|---|---|
| Health | `GET /api/health` | Returns `{"status":"ok","service":"briefready"}` | curl 200 |
| Runtime config | `GET /api/config` | Returns provider, model, max input, versions, database type; no secrets | Settings dialog S14 PASS |
| Dashboard | `GET /api/dashboard/summary` | Counts computed from `requests` and `requirements` tables; recent requests from DB | S2/S3 matched live API counts |
| Create request | `POST /api/requests` | Persists original text byte-for-byte; trims title/client; 422 on empty/too long | T6 byte-identical; T12 empty/too-long 422 |
| List requests | `GET /api/requests` | Returns saved records with `needs_review` and `analysis_summary` | S9 row count matched DB |
| Backend search | `GET /api/requests?q=` | Matches title, client, original text, requirement statement and quote | Verified: title, text, no-match cases |
| Rename | `PATCH /api/requests/{id}` | Updates title/client, timestamps, audit entry; 422 on empty title | T9 persisted; live API 200 |
| Delete | `DELETE /api/requests/{id}` | Cascades analysis, requirements, findings, brief, comments; 204 | T11 removed only selected request |
| Analysis | `POST /api/requests/{id}/analyze` | Runs real pipeline (Ollama + deterministic rules), persists segments/requirements/findings/questions/dependencies/brief | T1–T17 17/17; engine reported |
| Get analysis | `GET /api/requests/{id}/analysis` | Returns latest persisted analysis | Workspace load S10 |
| Findings | `GET /api/requests/{id}/findings`, `POST .../{finding_id}/dismiss` | Persists dismissal audit | F9 PASS |
| Dependencies | `GET /api/requests/{id}/dependencies` | Returns persisted dependency records | W6 PASS |
| Questions | `GET /api/requests/{id}/questions`, `PATCH .../questions/{question_id}` | Saves answers and resolved state | W7 PASS |
| Brief read/save | `GET/PATCH/PUT /api/requests/{id}/brief` | Persists edited sections; survives reload | W10 PASS |
| Approve | `POST /api/requests/{id}/approve` | Sets brief approved and request status approved | T17 PASS |
| Export brief | `GET /api/requests/{id}/export?format=md\|txt&scope=brief` | Returns latest saved brief content | F16, T17 PASS |
| Export questions | `GET /api/requests/{id}/export?format=md\|txt&scope=questions` | Returns prioritised questions from latest analysis | T6 downloaded `audit-alpha-questions.md` |
| Comments | `GET/POST /api/requests/{id}/comments` | Persists comments with real timestamps | W9 PASS |
| Audit trail | `GET /api/requests/{id}/audit` | Returns request events | Source + route present |
| Settings/config | `GET /api/config` | Non-secret runtime values only | S14 PASS |

Not implemented (and therefore not shown in the UI): notifications, secure share tokens, Ask BriefReady contextual Q&A.

## 2. Request/response contract checks

- Pydantic v2 validates all request bodies; empty input returns 422, >8000 chars returns 422.
- `RequestOut` includes `original_text`, `raw_text`, `status`, `analysis_state`, `needs_review`, `analysis_summary`, `segments`, timestamps.
- `AnalysisOut` includes `engine`, `requirements`, `findings`, `dependencies`, `questions`, `summary`, `radar`, `brief`.
- HTTP statuses verified: 200, 201 create, 204 delete, 404 missing, 422 validation, 429 rate limit.
- Error paths: analysis failure sets `analysis_state=failed` and returns 500; original text remains stored.

## 3. Database verification

Verified runtime: SQLite `backend/briefready.db` (Docker daemon unavailable, so PostgreSQL + JSONB remains UNVERIFIED). Tables in use: `requests`, `segments`, `requirements`, `analyses`, `findings`, `questions`, `dependencies`, `briefs`, `comments`, `audits`.

Live checks performed:
- Created requests appear in `GET /api/requests` and in SQLite.
- Dashboard counts matched actual records before and after create/delete.
- Delete cascaded and dashboard returned to 0 when all test records were removed.
- Test records created by audit scripts were cleaned afterwards; no user data was removed.

## 4. Security and reliability

- Client text wrapped in `<client_message>` delimiters; prompt injection filter on model output (T9 PASS).
- Pydantic structured output validation with one retry; honest deterministic fallback when model is unavailable (T13 PASS).
- Analysis endpoint rate limit 100/min/IP.
- CORS restricted to `localhost:3000` / `127.0.0.1:3000`.
- Secrets only in backend `.env`; Settings shows non-secret config only.
- Model metadata logging only (provider, model, version, latency, tokens); no client text logged.
- Original text never modified; evidence offsets computed on original text (T7 9/9 exact).

## 5. Known limitations

- PostgreSQL path and Alembic migrations unverified.
- No public deployment URL; live deployment verification pending.
- Precision/recall/F1 not reported.
- Dismissed findings are audited but reappear after reload (no persisted dismissed flag).
- Ask BriefReady, notifications and secure share links are not implemented.
