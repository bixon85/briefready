# BriefReady Source Audit (Phase 0)

## 1. Metadata

- **Date/time (UTC):** 2026-12-22T10:36Z–10:39Z
- **Repository:** `C:/Users/darak/Downloads/wecodecoders`
- **Git commit at audit start:** `b561f4ef0f4bffd157794ed7c491f6457d00aba5` (`Fix source-grounded extraction, injection guard, intent and verification fixtures`); working tree was clean for tracked files at 10:36Z except untracked `BRIEFREADY_MASTER_INTEGRATION_PLAN.md`, `_aspark_audit/`, `_aspark_audit_arch/`, `artifacts/BRIEFREADY_ASPARK_*.md`, `prompt to proj.zip`.
- **Concurrent modification notice:** at 10:38Z `git status` showed new uncommitted edits by another process/agent to `.gitignore`, `backend/app/config.py`, `backend/app/models.py` (252 -> 487 lines), `backend/requirements.txt`. The committed (`HEAD`) state is audited below; the uncommitted `models.py` only adds Phase 1 tables (`projects`, `planning_sessions`, `plan_messages`, `plan_answers`, `project_baselines`, `srs_documents`, `prompt_groups`, `build_jobs`, `build_events`, `generated_files`, `file_versions`, `test_runs`, `deployments`, `provider_credentials`, `app_settings`) with **no services, routes, or Alembic migration** for them yet. This audit did not modify any source file.
- **Audit-only:** no source edits, commits, pushes or deletions. Only this report was written.
- **Environment verified:** Windows 11 (win32, Git Bash); Node `v22.23.4`; Python `3.13.14`; installed packages importable: FastAPI `0.168.3`, SQLAlchemy `2.1.10`, Pydantic `2.14.4`, `httpx`, `sentence_transformers`, `spacy 3.8.21`, `psycopg`. Frontend deps present in `frontend/node_modules` (`next ^15.5.0`, `react ^19.1.0`, `@tiptap/* ^3.35.3`, `playwright ^1.66.1`).
- **Actual model/provider (from `backend/.env`):** `LLM_PROVIDER=ollama`, `LLM_BASE_URL=http://127.0.0.1:11434`, `LLM_MODEL=qwen3.5:4b`, `MODEL_NAME=deterministic-v1`, `MODEL_VERSION=1.0.0`, `PROMPT_VERSION=v2`. `LLM_API_KEY` is non-empty (value redacted; unused by the Ollama branch). `backend/.env` is untracked/ignored; `backend/.env.example` is tracked.
- **Actual database:** local SQLite file `backend/briefready.db` (`DATABASE_URL=sqlite:///./briefready.db`), 13 tables, 68 requests, 68 analyses, 735 requirements, 433 findings, 68 briefs, 635 questions, 217 dependencies, 226 usage records (all `03b_llm_proposals` / `ollama` / `qwen3.5:4b`), 2 proposed changes, 147 audits, 1 feedback, 0 comments. `docker-compose.yml` also defines PostgreSQL 16 (`DATABASE_URL=postgresql+psycopg://...`), not exercised in this audit.
- **Files changed by this audit:** `artifacts/BRIEFREADY_SOURCE_AUDIT.md` (new). No others.

## 2. Commands actually executed

```bash
git rev-parse HEAD; git status --short; git log --oneline -5
node --version; python --version; date -u
grep -E "^(DATABASE_URL|LLM_PROVIDER|LLM_BASE_URL|LLM_MODEL|MODEL_NAME|MODEL_VERSION|PROMPT_VERSION|MAX_INPUT_CHARS|CORS_ORIGINS)=" backend/.env
python -c "import fastapi, sqlalchemy, pydantic, httpx ..."
python -c "import sentence_transformers / spacy / psycopg"
cd backend && python -m pytest --collect-only -q          # 75 tests collected, 0 run
cd backend && python -m pytest -q tests/test_input_guard.py tests/test_equivalence.py
cd frontend && npx tsc --noEmit --incremental false
python - <<'EOF'  # sqlite3 table/row counts and usage_records group-by
EOF
git diff --stat; git ls-files backend/.env ...
```

**Test totals actually run:** `pytest` subset `test_input_guard.py` + `test_equivalence.py`: **12 passed, exit 0** (2 + 10 collected). Collection total across `backend/tests`: **75 tests** (test_cases 16, critical_repair 6, equivalence 10, input_guard 2, input_intelligence 8, pipeline 5, proposed_changes 4, quality 7, usage 3, verification_fixes 14). **Full pytest suite, Next.js build, browser E2E, live API, and live Ollama calls were NOT run in this audit** (per "do not run long test suites"). `tsc --noEmit --incremental false`: **exit 0**, no diagnostics.

## 3. Area status summary

| Area | Status | Primary evidence |
|---|---|---|
| Next.js routing / app shell | PARTIAL | `frontend/app/page.tsx:1-5`, `frontend/app/layout.tsx:1-15`, `frontend/components/Workspace.tsx:72-110` |
| Workspace UI (dashboard, lists, tabs, modals) | WORKING | `Workspace.tsx:573-1040`, `Dashboard.tsx`, `Sidebar.tsx`, `RequestList.tsx`, `TopBar.tsx` |
| Chatbot composer + text flow | WORKING | `frontend/components/VoiceChat.tsx:287-346`, `Workspace.tsx:693` |
| VoiceChat (voice input) | PARTIAL | `VoiceChat.tsx:31-72,192-277,602-652` (Web Speech API only, `lang="en-US"` hardcoded at :214; no server STT; live mic not re-verified) |
| Findings / evidence / requirement UI | WORKING | `RequirementsView.tsx:13-190`, `FindingsPanel.tsx:35,130-590`, `SourceView.tsx`, `StatusBadge.tsx`, `ChecklistPanel.tsx` |
| Editable brief + export | PARTIAL | `BriefEditor.tsx:4,44-102`, `Workspace.tsx:298-345`, `routes.py:485-603`; md/txt only, no PDF/DOCX, no version increment |
| SRS / prompt-group generator | NOT IMPLEMENTED | no generator code in `backend/app` or `frontend`; only `llm_gateway.py:77-108` extraction prompt and `docs/prompts/extract_v1.md` |
| FastAPI app / middleware | WORKING | `backend/app/main.py:14-53` (lifespan `init_db`, CORS, in-memory 100/min rate limit on `/analyze`) |
| API routes | WORKING | `backend/app/api/routes.py:123-837` (CRUD, analyze, compare, ask, feedback, proposed changes, scope ledger, comments, export, audit) |
| Pydantic schemas | PARTIAL | `backend/app/schemas.py:1-367`; duplicate field `note` in `CompareOut` at `:303` and `:307` |
| SQLAlchemy models / schema | WORKING (HEAD) | `backend/app/models.py:13-252` (13 tables); concurrent uncommitted tables not migrated |
| Migrations | PARTIAL | `backend/alembic/versions/eea9aefef66b_initial_schema.py:20-220` matches HEAD 13 tables only; no migration for uncommitted Phase 1 tables |
| DB provider / persistence | PARTIAL | SQLite in use (`database.py:7-27`); Postgres config only in `docker-compose.yml`, untested; question answers update JSON only (`routes.py:429-449`) |
| Config / env handling | WORKING | `backend/app/config.py:6-37`, `backend/.env.example`, `frontend/.env.example`; secrets server-side only |
| Requirement extractor | WORKING | `backend/app/services/extractor.py:301-1051` (rules, roles, dates, LLM merge, grounding) |
| Evidence validation | WORKING | `backend/app/services/evidence.py:11-90` |
| Input guard / prompt-injection | WORKING | `backend/app/services/input_guard.py:21-228`; wired in `pipeline.py:165-182` |
| Intent router / proposed changes | WORKING | `backend/app/services/intent.py:12-125`; `pipeline.py:222-226`; `routes.py:720-777` |
| Rules (ambiguity/conflict/acceptance) | WORKING | `backend/app/services/rules.py:11-755` |
| Status / conflict logic | WORKING | `backend/app/services/status.py:14-62`; `pipeline.py:455-472` |
| Risk radar | WORKING | `backend/app/services/risk.py:6-31`; `pipeline.py:476` |
| Semantic support (NLI + fallback) | WORKING | `backend/app/services/semantic_support.py:57-239`; deterministic fallback verified by code/tests; NLI model not loaded in this audit |
| Dependencies | WORKING | `backend/app/services/dependencies.py:16-34`; `pipeline.py:338-452` |
| Clarification questions | WORKING | `backend/app/services/questions.py:32-103`; `pipeline.py:475` |
| Assumption Firewall | WORKING | `backend/app/services/assumption_firewall.py:8-36`; `pipeline.py:472`; `FindingsPanel.tsx:242-295` |
| Scope ledger | WORKING | `backend/app/services/scope_ledger.py:13-121`; `routes.py:780-812`; `FindingsPanel.tsx:517-552` |
| Pipeline orchestration (18 stages) | WORKING | `backend/app/services/pipeline.py:155-669`; stages 05/06 are no-op pass-throughs (`:272-273`) and stage exceptions are swallowed to `None` (`:189-219`) |
| Quality gate + repair | WORKING | `backend/app/services/quality.py:40-218`, `backend/app/services/repair.py:31-208`, `pipeline.py:513-540` |
| Ask BriefReady | WORKING | `backend/app/services/ask.py:44-...`, `routes.py:636-646`, `AskPanel.tsx` |
| Brief composition / markdown | WORKING | `backend/app/services/brief.py:40-105` |
| Equivalence / compare | WORKING | `backend/app/services/equivalence.py:64-205`, `routes.py:184-194`; no frontend caller of `/api/compare` found |
| LLM gateway / Ollama | PARTIAL | `backend/app/services/llm_gateway.py:171-335`; Ollama + OpenAI-compatible only; no xAI/Gemini/Anthropic adapters, no task router, no provider-settings UI (only read-only `/api/config` at `routes.py:140-150`), no fallback UI |
| Usage tracking / cost | WORKING | `backend/app/services/usage_tracking.py:26-190`, `routes.py:128-137` |
| Language / multilingual rules / ambiguity taxonomy / segmenter | WORKING | `language.py:34`, `multilingual_rules.py:30`, `ambiguity_taxonomy.py:78-108`, `segmenter.py:24-84` (spaCy optional) |
| Domain profiles | WORKING | `backend/app/services/domains.py:28-487` (20 profiles, generic fallback) |
| Audit trail / approval / comments / feedback | WORKING | `models.py:242-252`, `routes.py:31-36,531-548,606-717,815-837` |
| Verification scripts / fixtures / reports | PARTIAL | `scripts/*.py`, `backend/tests/*`, `backend/tests/fixtures/*`, `artifacts/*`, `docs/*`; present and mostly consistent, some stale/contradictory artifacts (see §5) |
| Deployment config | PARTIAL | `backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml`, `backend/docker-entrypoint.sh`; not built/run in this audit |

## 4. Detailed findings

### 4.1 Frontend (Next.js 15 / React 19 / TypeScript)

- Single route only: `frontend/app/page.tsx:1-5` renders `<Workspace />`; no App Router subroutes, no URL/deep-link routing. View switching is local state (`Workspace.tsx:72` `view`, `:86` `tab` = `source | requirements | brief`; `:87` `showFindings`).
- API client `frontend/lib/api.ts:6-82` covers dashboard, config, usage, requests CRUD/search/rename, analyze/getAnalysis, dependencies, dismiss finding, brief get/save/approve, answer question, update requirement, ask, feedback, proposed changes, scope ledger, comments, export URL. Base URL `NEXT_PUBLIC_API_URL` default `http://localhost:8000`.
- Workspace flow (`Workspace.tsx`): loads dashboard/list/config (`:123-159`), opens a request with parallel fetch of analysis/brief/comments/dependencies/proposed changes/ledger (`:190-198`), analyze (`:242`), create+analyze (`:272-286`), copy/export brief and questions markdown (`:298-345`), rename (`:364`), delete (`:382`), save brief (`:412`), approve (`:426`), answer question (`:438`), comment (`:452`), feedback (`:469`), proposed change add/review (`:484-495`), dismiss finding (`:507`).
- Chatbot `VoiceChat.tsx`: text composer with char limit, Enter-to-send (`:602-653`), creates request then analyzes and reads back persisted analysis (`:287-346`). Voice uses browser `SpeechRecognition`/`webkitSpeechRecognition` (`:66-72`), `continuous`/`interimResults`, `lang="en-US"` (`:211-214`), partial transcript preserved on stop/error (`:172-190,245-266`), unsupported-browser message (`:195-200`). No server-side audio; no non-English voice locale.
- `VoiceChat.tsx:121-707` is fully implemented but was not executed live in this audit; existing artifact `artifacts/voice_chat_verification_2026-12-22T04-58-00-240Z.json` exists (not re-validated).
- Findings/evidence: `RequirementsView.tsx:30-33` groups confirmed/unclear/missing/suggested; shows quote, `quote_found`, offsets, segment, `evidence_status`, confidence (`:106-190`); `FindingsPanel.tsx:35` tabs `radar | conflicts | firewall | dependencies | questions | ask | quality | changes | comments`; evidence quotes rendered at `:204-208,338-341`; firewall view `:242-295`; changes+scope ledger `:445-552`; feedback form `:373-445`. `SourceView.tsx` renders source with highlighted offsets; `StatusBadge.tsx`, `ChecklistPanel.tsx` present.
- Editable brief: `BriefEditor.tsx:4,44-102` uses Tiptap (`useEditor`, `EditorContent`) with Save and Approve; `BriefView.tsx` is a legacy textarea component not imported by `Workspace.tsx` (dead code).
- Export: brief and questions exported as Markdown downloads (`Workspace.tsx:324-345`); backend accepts `format=md|txt`, `scope=brief|questions` (`routes.py:551-603`). No PDF/DOCX/ZIP export in product code. `scripts/generate_pdf_report.mjs` only renders the QA verification report, not user documents.
- No SRS editor/generator, no seven-prompt-group generator, no plan-mode UI, no app builder/IDE/preview anywhere in frontend or backend. Grep for `srs|seven prompt|prompt group` in `backend/app`, `frontend/{app,components,lib}`, `scripts` returned no matches. (Concurrent uncommitted `models.py` adds SRS/prompt/build tables only.)

### 4.2 Backend (FastAPI)

- `main.py:14-53`: lifespan calls `init_db()` (`create_all`, `database.py:25-27`), CORS from settings, router under `/api`, in-memory per-IP 100/min rate limit on POST paths ending `/analyze` (`:33-48`), root banner (`:51-53`).
- `routes.py` endpoint inventory (all implemented):
  - `GET /api/health`, `/api/usage/summary`, `/api/requests/{id}/usage`, `/api/config`, `/api/dashboard/summary` (`:123-174`)
  - `POST /api/analyze` preview (non-persisting, `:177-181`), `POST /api/compare` (`:184-194`)
  - Requests CRUD: `POST/GET /api/requests`, `GET/PATCH/DELETE /api/requests/{id}` (`:197-267`)
  - `POST /api/requests/{id}/analyze` (`:270-390`): runs pipeline, writes Segment/Requirement/Finding/Question/Dependency/Brief/ProposedChange/Audit, sets `analysis_state=done`, records model/prompt versions.
  - `GET analysis/findings/dependencies/questions` (`:393-426`); `POST findings/{id}/dismiss` only writes an audit event and does not persist dismissal state (`:406-414`).
  - `PATCH questions/{id}` updates only `Analysis.result_json`, not the `questions` row (`:429-449`).
  - `PATCH /api/requirements/{id}` updates both ORM row and `result_json` (`:452-482`); allowed statuses `confirmed|unclear|missing`.
  - Brief: `GET/PUT/PATCH /api/requests/{id}/brief`, `POST /api/requests/{id}/approve`, `GET /api/requests/{id}/export` (`:485-603`). `_save_brief` (`:499-516`) overwrites `sections_json` on the latest brief without creating a new version; approval flag is cleared when `approved` is omitted.
  - `GET audit`, `POST/GET ask`, `POST/GET feedback`, `POST feedback/{id}/review` (can append to `backend/evaluations/datasets/reviewed_examples.jsonl`, `:687-717`), proposed-changes add/list/review (`:720-777`), `GET scope-ledger` (`:780-812`), comments GET/POST (`:815-837`).
  - No authentication/authorization or per-user ownership on any route; all data is global.
- `schemas.py`: `AnalysisOut` etc. fully typed (`:189-218`); `CreateRequest` max 8000 chars (`:19-26`); `CompareOut` declares `note` twice (`:303` and `:307`) — harmless at class creation but a defect.
- `config.py`: pydantic-settings `.env`; `llm_provider="openai"` default but `.env` overrides to `ollama`; `nli_enabled=True`, model `cross-encoder/nli-deberta-v3-xsmall` (`:17-22`); `cors_origins` property (`:31-33`).

### 4.3 Requirement intelligence services

- `extractor.py` (1051 lines): regex rule table, responsibilities, dates/deadlines, vague terms, roles (`extract_requirements:851`, `extract_roles:945`, `extract_with_llm:994`, `merge_requirements:1034`), canonicalisation/grounding (`ground_and_canonicalise:635`). LLM proposals are validated by `llm_gateway.extract` and merged into deterministic set (`pipeline.py:236-243`).
- `evidence.py`: exact → case-insensitive → whitespace-normalised quote matching (`:11-44`), evidence objects with `source="client_brief"` or `client_brief_unverified` (`:47-86`), `verified()` (`:89-90`).
- `input_guard.py`: 12 regex injection/override/fake-approval/exfiltration/role-hijack rules (`:21-82`), sentence-level masking preserving length/newlines/offsets (`:122-198`), attached imperative payload masking (`:139-160`), auditable `security_record` (`:201-228`). Applied before every stage (`pipeline.py:165-182`) and returned in `input_guard`/`security_record` (`pipeline.py:660-665`).
- `intent.py`: deterministic routing new_request/modification/question/recommendation/insufficient (`:68-125`), `proposed_change_from_text` (`:49-65`).
- `rules.py` (755 lines): `VAGUE_TERMS` (`:11`), missing-decision specs (`:377`), conflicts with both quotes (`:540`), acceptance gaps (`:665`), legacy dependency detection (`:689`), `run_all_rules` (`:748`), business-stub detection (`:651`).
- `status.py`: links findings by segment, sets `conflict_flag`, status confirmed/unclear/missing with reasons (`:14-62`).
- `risk.py`: four 0–100 dimensions computed from finding counts and evidence coverage (`:6-31`).
- `semantic_support.py`: deterministic word-overlap (`:41-54`), lazy `CrossEncoder` load (`:57-77`), NLI thresholds/fallback with explicit `method`/`validation_state` metadata (`:113-198`); non-English languages fall back to deterministic (`:151-156`). `pipeline.py:573-581` derives `validation_mode` (`cross_encoder_nli` vs `deterministic_overlap`).
- `dependencies.py`: static category→decision map (`:16-34`), heavily filtered/extended by contextual workflow edges and domain edges in `pipeline.py:338-452`.
- `questions.py`: builds prioritised question queue from findings and dependencies (`:32-95`), `answer_question` helper (`:97-103`, not used by route).
- `assumption_firewall.py`: four tags (`evidence_backed`, `needs_confirmation`, `human_approved`, `suggested_idea`) and `may_enter_scope` (`:8-36`); wired at `pipeline.py:472`.
- `scope_ledger.py`: derives entries from analysis baseline, brief versions, proposed changes and selected audit actions; marks accepted changes `applied_to_brief=False` (`:13-121`).
- `pipeline.py` (669 lines): 18 stages with per-stage `stage_report` timing/error capture (`:189-219`); stage order 00 input_guard → 01 intent → 01b language → 02 domains → 03 segmentation/extraction/LLM/domain/grounding → 04 dedup/roles → 05/06 pass-through → 07 semantic support → 08 ambiguity → 09 rules/domain/rule decisions → 11 dependencies → 14 status/deadline conflict/firewall → 15 questions → 13 radar → 16 brief → 17 quality/repair → 18 human-review metadata. Returns `engine`, `status` (`complete|needs_review|needs_more_information`), provenance metadata, `security_record`, `quality_report`, `repair_report`, `total_ms` (`:622-669`).
- `quality.py` / `repair.py`: 13 deterministic checks (`quality.py:40-...`), bounded repair (deterministic pass + optional LLM completeness pass, `MAX_ATTEMPTS` ≤2, `repair.py:31-208`).
- `llm_gateway.py`: single provider boundary. Ollama path (`:177-239`) uses `/api/generate` with JSON-schema `format`, retries once with `"json"`, 300s timeout, records usage; OpenAI-compatible path (`:241-294`) requires API key + base URL, `/chat/completions` with `json_object`. Strict validation `StructuredRequirement`/`StructuredResponse` (`:27-40`), tolerant `LLMRequirement` aliases (`:111-137`), prompt-injection-hardened system prompt (`:77-108`). No xAI/Gemini/Anthropic-specific branches, no streaming, no task-based router.
- `usage_tracking.py`: context vars (`:26-41`), pricing file `evaluations/datasets/model_pricing.json` (`:45-61`), local Ollama cost reported as null/local compute (`:63-88,186`), `record_call` (`:90`), `summary` (`:139`).
- `equivalence.py`: canonical concept alignment for `/api/compare` (`:64-205`).
- `ask.py`: grounded Q&A over one saved analysis with facts/inferences/recommendations/sources (`:44-...`).
- `segmenter.py`: optional spaCy with regex fallback (`:24-84`); `language.py`: script detection (`:34`); `multilingual_rules.py` (hi/mr/devanagari cues, `:30`); `ambiguity_taxonomy.py` (8-class cue spans, `:78-108`); `domains.py` (20 `DomainProfile` records, `:28-487`).

### 4.4 Database, migrations, persistence

- HEAD models (`models.py:13-252`): `requests`, `segments`, `requirements`, `analyses`, `findings`, `questions`, `dependencies`, `briefs`, `comments`, `feedback`, `proposed_changes`, `usage_records`, `audits`; IDs are UUID hex strings (`String(36)`), timestamps ISO-8601 strings, cascade deletes via ORM relationships and FK `ondelete`.
- Persistence convention: full analysis payload stored as JSON in `analyses.result_json`; key entities are also normalized into rows. Routes read from `result_json` for findings/questions/dependencies, from ORM rows for requirements/briefs/changes/audits. This dual-write is only partly synchronised (question answers and finding dismissals do not update rows).
- Alembic: one revision `eea9aefef66b` (`backend/alembic/versions/eea9aefef66b_initial_schema.py:20-220`) creating exactly the 13 HEAD tables; `alembic/env.py:16-18` takes URL from app settings. `docker-entrypoint.sh` runs `alembic upgrade head` before uvicorn. No migration exists for the concurrent uncommitted Phase 1 tables.
- SQLite connect args `check_same_thread=False` (`database.py:7-9`). Postgres driver `psycopg[binary]` in `requirements.txt`; `backend/evaluations/verify_postgres.py` and `docs/POSTGRESQL_ALEMBIC_VERIFICATION.md` exist but were not run/verified here.

### 4.5 Verification scripts, fixtures, reports

- Scripts: `scripts/seed_demo_data.py` (seeds `BR-VERIFY-<run-id>` requests via API, manifest in `artifacts/`), `scripts/cleanup_demo_data.py` (manifest-scoped delete), `scripts/run_full_verification.py` (API + SQLite comparison against `backend/tests/fixtures/expected_results.json`), `scripts/run_scenario_verification.py` (T01–T10 via `/api/analyze`), `scripts/run_critical_repair_verification.py` (A–J fixtures), `scripts/generate_pdf_report.mjs` (QA report PDF via Playwright/Chrome).
- Fixtures: `backend/tests/data/cases.json`, `backend/tests/fixtures/{briefready_test_cases,critical_repair_cases,equivalence_reference,expected_results}.json` all present.
- Existing reports/artifacts (not re-run by me): `artifacts/final_full_pytest.txt` shows ~75 tests passed; `artifacts/final_pytest.txt` shows an older "51 passed in 4.31s"; `docs/FINAL_TEST_REPORT.md` is stale ("21 passed", 2026-12-20). `artifacts/final_build.txt` records a Next.js build failure from a sandbox `safe-delete` guard on `.next`, while `artifacts/final_frontend_build.txt` shows a successful build route table (one route `/`). `artifacts/audit_full_stdout.txt` ends "TOTAL 50 | PASS 50 | FAIL 0". Treat these as historical evidence only.
- Extra verification scripts exist in `frontend/` (`audit_input_intelligence_e2e.mjs`, `ai_quality_ui_check.mjs`, `probe_firewall.mjs`) and `audit_scratch/`, `frontend_checks/`.

### 4.6 Environment / deployment

- `backend/.env.example` and `frontend/.env.example` tracked; real `.env` ignored by `.gitignore`. No secrets in tracked files found. `.env` currently sets a non-empty `LLM_API_KEY` even for Ollama (unused).
- `docker-compose.yml`: postgres:16 + backend (builds with `INSTALL_NLI=1`, healthcheck `/api/health`) + frontend (build arg `NEXT_PUBLIC_API_URL=http://localhost:8000`). `backend/Dockerfile` python:3.12-slim, optional NLI deps, `HF_HOME=/models/huggingface`; `frontend/Dockerfile` node:22-alpine multi-stage `npm ci && npm run build`.
- `frontend/package.json`: scripts `dev`, `build`, `start`, `lint` (= `tsc --noEmit`); no unit test script.

## 5. Failures, defects and observations

1. `CompareOut.note` declared twice (`schemas.py:303,307`) — should be cleaned up.
2. Dual persistence drift: `PATCH /questions/{id}` (`routes.py:429-449`) and `POST /findings/{id}/dismiss` (`routes.py:406-414`) do not update normalized DB rows; dismiss is audit-only.
3. Brief edits never increment `Brief.version` (`routes.py:499-516`), so "version history" is effectively single-row overwrite.
4. No authentication/ownership on any endpoint; global multi-tenant exposure if deployed publicly.
5. LLM gateway lacks xAI/Gemini/Anthropic adapters, task-based routing, streaming, and provider-settings write API/UI; `/api/config` is read-only.
6. Product has no SRS generator, no seven-prompt-group generator, no plan mode, no app builder/IDE/preview, no ZIP/PDF export — all planned Phase 3–8 scope.
7. Stale/contradictory artifacts: `docs/FINAL_TEST_REPORT.md` (21 passed) vs current 75 collected; `artifacts/final_build.txt` (build error) vs `artifacts/final_frontend_build.txt` (success).
8. Pipeline stages 05/06 are pass-throughs and stage errors are swallowed into `None`, relying on fallbacks (`pipeline.py:189-219,272-273`).
9. Uncommitted concurrent edits added 16 ORM tables without migration or code wiring — must not be treated as implemented.
10. Frontend dead components: `BriefView.tsx`, and `ConflictView.tsx`/`DependencyView.tsx`/`Avatar.tsx` are not imported by `Workspace.tsx`.

## 6. Limitations / untested in this audit

- Full pytest suite (75 tests), Next.js production build, browser E2E/Playwright, and live backend/frontend servers were NOT run.
- Live Ollama call and NLI model inference were NOT exercised (only DB history of 226 Ollama usage records and importability of `sentence_transformers` were observed).
- PostgreSQL/Docker path, Alembic upgrade on Postgres, and deployment were NOT run.
- Voice input requires a supported browser and microphone; not tested live.
- Existing artifacts under `artifacts/`, `docs/`, `audit_scratch/` were only read selectively, not re-generated.
