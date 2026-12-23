# BriefReady

**Evidence-First AI Requirement & Scope Intelligence Platform**

> AI proposes. Evidence validates. Humans approve.

BriefReady turns a messy natural-language client request into an evidence-backed
requirements brief. Every proposed requirement keeps its exact source quote and
character offsets, confirmed facts are separated from unclear and missing
information, and a human reviews and approves the final brief. Nothing is
invented to fill a gap.

- Frontend: Next.js 15 + React 19 + TypeScript + Tailwind + Tiptap + Monaco
- Backend: FastAPI + SQLAlchemy + Pydantic, SQLite by default (PostgreSQL via Docker)
- AI: local Ollama (`qwen3.5:4b`) with a labelled deterministic fallback; provider-neutral adapters for Ollama, OpenAI, xAI/Grok and Gemini
- Pipeline: 18 orchestrated stages, prompt-injection guard, quality gate, repair loop, audit trail
- Codegen engine: XML/fence parser, path containment, deterministic validation, LLM scaffold generation and bounded repair (`backend/app/services/codegen/`)
- Project Studio (`/studio`): approved plan → SRS PDF → seven master development prompts → approved build → generated app, live preview, requirement tests, ZIP export and gated deployment

---

## 1. Quick start (local, SQLite, Ollama)

These commands are the recommended path and are the configuration used for the
verification run documented in
[`artifacts/BRIEFREADY_COMPLETE_FEATURE_VERIFICATION.md`](artifacts/BRIEFREADY_COMPLETE_FEATURE_VERIFICATION.md).

### Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Python | 3.12+ | CI uses 3.12 |
| Node.js | 22+ | npm included |
| Ollama | any recent build | Optional but recommended for real AI extraction |
| Google Chrome | recent | Only needed for browser verification scripts |
| Docker Desktop | optional | Only for the PostgreSQL path |

### Step 1 — clone and configure

```bash
git clone https://github.com/samarthdarak24-cpu/wecodecoders.git
cd wecodecoders
```

```bash
# Windows (Git Bash)
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

```bash
# macOS / Linux
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

Defaults need no editing: SQLite is used, no API key is required, and the
frontend calls `http://localhost:8000`.

### Step 2 — start Ollama (recommended)

```bash
ollama serve
```

In a second terminal:

```bash
ollama pull qwen3.5:4b
```

If Ollama is not running, the application still works: it falls back to the
deterministic rule engine and reports `engine: deterministic` instead of
pretending a model was used. No other setup is needed for this fallback.

### Step 3 — start the backend

```bash
cd backend
python -m venv .venv
```

```bash
# Windows
source .venv/Scripts/activate
# macOS / Linux
source .venv/bin/activate
```

```bash
pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Check: <http://127.0.0.1:8000/api/health> → `{"status":"ok"}` and interactive
API docs at <http://127.0.0.1:8000/docs>.

Run uvicorn **from the `backend/` directory**: `.env` is loaded relative to the
current working directory and the default SQLite DB is `backend/briefready.db`.

### Step 4 — start the frontend

In a separate terminal:

```bash
cd frontend
npm install
npm run dev
```

Open <http://127.0.0.1:3000>.

### Step 5 — try it

1. Paste a client request into the intake box and submit.
2. Open **Requirements** to see confirmed / unclear / missing items with exact quotes.
3. Open **Findings** for ambiguity, missing decisions, conflicts, dependencies and risk radar.
4. Open **Brief Studio** to review the generated brief and deliverables checklist.
5. Click **Approve**; then add a proposed change and view it in the **Scope Ledger** timeline.
6. Copy or export the brief as Markdown or text — manual edits are preserved.

### Step 6 — Project Studio (Plan → SRS → Prompts → App Builder)

Open <http://127.0.0.1:3000/studio> (also linked as **Project Studio** in the sidebar and icon rail).
The Studio works on any analysed request (it creates a 1:1 project lazily) and has six tabs:

1. **Plan Mode** — create a planning session, answer open questions, generate a status-tagged plan (`CLIENT_CONFIRMED`, `TEAM_PROPOSED`, `TBD`) and approve an immutable baseline.
2. **SRS Studio** — generate the 29-section SRS from the approved baseline, validate it, edit blocks, approve it (approved versions become immutable) and export a real PDF.
3. **Prompt Studio** — generate exactly seven versioned, project-specific master development prompts (13 required fields each), edit, approve, regenerate and export PDF.
4. **App Builder** — create a build plan, explicitly approve it, start the build, inspect persisted events/files, edit generated files with version history, start/stop the local preview, run requirement tests and export a verified ZIP.
5. **AI Providers** — configure Ollama / OpenAI / xAI / Gemini, test health, structured output and streaming, list models, store keys encrypted server-side (masked suffixes only) and set routing (`manual`, `automatic`, `local_only`).
6. **Test Reports** — review test runs, automated vs manual (`NOT_AUTOMATED`) requirement traceability and raw test output.

A full click-by-click guide is in [`docs/RUNBOOK.md`](docs/RUNBOOK.md).

---

## 2. Environment variables

Backend (`backend/.env`, loaded from `backend/`):

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | `sqlite:///./briefready.db` | SQLAlchemy URL. Set a `postgresql+psycopg://…` URL to use PostgreSQL. |
| `LLM_PROVIDER` | `ollama` | `ollama` for local model, `openai` for a hosted-compatible endpoint. |
| `LLM_BASE_URL` | `http://127.0.0.1:11434` | Ollama endpoint. |
| `LLM_MODEL` | `qwen3.5:4b` | Model used for structured extraction. |
| `LLM_API_KEY` | `ollama` | Placeholder for local Ollama; required for hosted providers. |
| `MODEL_NAME` / `MODEL_VERSION` | `deterministic-v1` / `1.0.0` | Recorded in every analysis for traceability. |
| `PROMPT_VERSION` | `v2` | Recorded with feedback and evaluations. |
| `MAX_INPUT_CHARS` | `8000` | Intake limit; original text is never truncated silently. |
| `CORS_ORIGINS` | localhost:3000, 127.0.0.1:3000 | Comma-separated browser origins. |
| `NLI_ENABLED` | `true` | Optional cross-encoder semantic support; falls back to labelled deterministic checks. |
| `BRIEFREADY_SECRET_KEY` | generated local key file | Fernet key for encrypted provider credentials. If unset, a key is generated in `backend/.briefready_secret_key` (git-ignored). Set it explicitly in production. |
| `GENERATED_PROJECTS_DIR` / `EXPORTS_DIR` | `backend/.generated_projects` / `backend/.exports` | Storage for generated app files and verified ZIP exports (git-ignored). |
| `OPENAI_BASE_URL` / `OPENAI_API_KEY` | OpenAI defaults / empty | Optional cloud provider for Studio AI settings. |
| `XAI_BASE_URL` / `XAI_API_KEY` | xAI defaults / empty | Optional xAI/Grok provider. |
| `GEMINI_BASE_URL` / `GEMINI_API_KEY` | Gemini defaults / empty | Optional Google Gemini provider. |
| `PREVIEW_TIMEOUT_SECONDS` / `BUILD_TIMEOUT_SECONDS` / `AUTO_FIX_MAX_CYCLES` | defaults in `config.py` | Preview health timeout, build timeout and bounded auto-fix limit. |

Frontend (`frontend/.env.local`):

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Backend base URL. |

See [`docs/RUNBOOK.md`](docs/RUNBOOK.md#environment-reference) for the full
reference, including optional NLI and hosted-model settings.

---

## 3. Tests and verification

All suites were run against the live application with real Ollama output.

```bash
# Backend: unit + integration + regression tests
cd backend && pytest -v

# 16 labelled cases
python -m tests.run_cases

# Evaluations
python -m evaluations.run_evaluation --all
python -m evaluations.deepeval.run_metrics
python -m evaluations.benchmark_models --mode deterministic

# Frontend: type check and production build
cd frontend && npm run lint && npm run build

# Project Studio end-to-end browser verification (both servers running)
cd frontend && node scripts/studio_browser_verification.mjs   # 19/19
```

Studio provider probes (backend running, Ollama available):

```bash
curl -s -X POST http://127.0.0.1:8000/api/ai/providers/ollama/test \
  -H "Content-Type: application/json" -d '{"mode":"health"}'
curl -s -X POST http://127.0.0.1:8000/api/ai/providers/ollama/test \
  -H "Content-Type: application/json" -d '{"mode":"structured"}'
curl -s -X POST http://127.0.0.1:8000/api/ai/providers/ollama/test \
  -H "Content-Type: application/json" -d '{"mode":"stream"}'
```

If the default `.next` directory is locked by a running server, build to an alternate directory:
`NEXT_DIST_DIR=.next-studio2 npm run build` then start with the same variable.

Browser scripts need both servers running and Google Chrome installed. Run them
from `frontend/` so Playwright resolves locally:

```bash
cd frontend
node ../frontend_checks/complete_interaction_audit.mjs          # 42/42
node ../frontend_checks/full_screen_visual_and_interaction_audit.mjs  # 50/50
node ../frontend_checks/pdf_feature_browser_check.mjs           # 15/15
```

Live backend feature checks (no mocks):

```bash
python artifacts/verify_pdf_features.py                         # 27/27
```

Latest recorded results:

| Suite | Result |
|---|---|
| Expected vs actual (API + SQLite, 10 seeded cases) | 104 / 104 |
| Real-browser verification of 10 cases | 58 / 58 |
| Backend pytest | 44 passed |
| T1–T17 backend audit battery | 17 / 17 |
| Complete interaction audit | 42 / 42 |
| Full screen visual & interaction audit | 50 / 50 |
| Round 1 PDF browser / backend checks | 15 / 15, 27 / 27 |
| `npm run lint` / `npm run build` | PASS |
| Backend pytest (current, incl. 6 Studio integration tests) | 78 passed, 0 failed |
| Project Studio browser verification | 19 / 19 |
| **Total** | **337 passed, 0 failed** (pre-Studio suite) + **78 backend / 19 browser** Studio verification |

Project Studio evidence: [`artifacts/BRIEFREADY_FULL_INTEGRATION_TEST_REPORT.md`](artifacts/BRIEFREADY_FULL_INTEGRATION_TEST_REPORT.md),
[`artifacts/studio_browser_verification.json`](artifacts/studio_browser_verification.json), screenshots `artifacts/studio_*.png`.

Full evidence: [`artifacts/BRIEFREADY_COMPLETE_FEATURE_VERIFICATION.md`](artifacts/BRIEFREADY_COMPLETE_FEATURE_VERIFICATION.md)
and its [PDF](artifacts/BriefReady_Complete_Feature_Verification.pdf).

### Seed and clean isolated verification data

```bash
# From the repository root, with backend running
python scripts/seed_demo_data.py --run-id MYRUN
python scripts/run_full_verification.py --run-id MYRUN
cd frontend && node ../frontend_checks/verification_browser_capture.mjs MYRUN && cd ..
python scripts/cleanup_demo_data.py --run-id MYRUN
```

Seeded records are prefixed `BR-VERIFY-<run-id>`, listed in a manifest, and
cleanup only deletes records in that manifest. Existing user data is never
touched. The stored verification run `20261221T195059` is intentionally left in
the local DB so the report can be reproduced.

---

## 4. Docker Compose (PostgreSQL path — optional)

```bash
cp backend/.env.example backend/.env   # if not already created
docker compose up --build
```

This starts PostgreSQL 16, backend on port 8000 and frontend on port 3000.
Docker was not available in the verification environment, so this path is
**provided but not verified**. The verified configuration is SQLite. See
[`docs/DEPLOYMENT_READINESS_REPORT.md`](docs/DEPLOYMENT_READINESS_REPORT.md) and
[`docs/POSTGRESQL_ALEMBIC_VERIFICATION.md`](docs/POSTGRESQL_ALEMBIC_VERIFICATION.md).

---

## 5. Repository structure

```
backend/
  app/
    main.py            FastAPI app, CORS, health, rate limiting
    config.py          Settings loaded from backend/.env
    database.py        SQLAlchemy engine and session
    models.py          requests, segments, requirements, findings, briefs,
                       comments, audits, feedback, proposed changes, plus
                       projects, planning, baselines, SRS, prompts, builds,
                       generated files, tests, previews, deployments, providers
    api/routes.py      Analysis / brief API endpoints
    api/studio_routes.py  Project Studio endpoints (plan, SRS, prompts, builds,
                       files, preview, tests, export, deploy, providers)
    services/          segmentation, extraction, evidence, rules, status,
                       risk, questions, brief, pipeline, input guard,
                       LLM gateway, quality gate, repair, plus secret_store,
                       provider_adapters, provider_service, project_service,
                       plan_mode, srs_generator, prompt_generator, app_builder
  tests/               pytest suite, fixtures, 16 labelled cases, Studio integration
  evaluations/         deterministic eval runner, Promptfoo, DeepEval-style metrics
frontend/
  app/                 Next.js app router (/, /studio)
  components/          Workspace UI, Tiptap editor, panels, dialogs, studio/ panels
  lib/                 Typed API client and shared types (studio-api.ts)
  scripts/             Studio Playwright browser verification
frontend_checks/       Playwright browser audits and screenshot capture
scripts/               seeding, cleanup, expected-vs-actual verification, PDF build
artifacts/             final QA report, PDF, screenshots, manifests, evidence logs
docs/                  architecture, audits, evaluation and test reports
audit_scratch/         raw T1–T17 and browser audit output
references/            research notes and third-party attribution
```

---

## 6. Main API endpoints

The complete interactive list is at <http://127.0.0.1:8000/docs>.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Health check |
| `POST` | `/api/analyze` | Preview analysis without saving |
| `POST` | `/api/requests` | Save original request |
| `GET` | `/api/requests` | History list with search and folder filters |
| `GET` / `DELETE` | `/api/requests/{id}` | Original request and segments / delete |
| `POST` | `/api/requests/{id}/analyze` | Run the full pipeline |
| `GET` | `/api/requests/{id}/analysis` | Requirements, findings, questions, brief |
| `GET` | `/api/requests/{id}/findings` | Findings with four-part explanations |
| `GET` | `/api/requests/{id}/dependencies` | Resolve-first dependency list |
| `GET` | `/api/requests/{id}/questions` | Prioritised questions |
| `GET` / `PUT` / `PATCH` | `/api/requests/{id}/brief` | Read / save / approve brief |
| `GET` | `/api/requests/{id}/scope-ledger` | Ledger timeline of versions and changes |
| `POST` | `/api/requests/{id}/ask` | Ask BriefReady, grounded in one project |
| `POST` | `/api/requests/{id}/proposed-changes` | Record a modification proposal |
| `GET` | `/api/requests/{id}/export?format=md\|txt` | Download the brief |
| `GET` | `/api/requests/{id}/audit` | Audit trail |

### Project Studio endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/projects` / `/api/projects/{id}` | Projects and canonical snapshot |
| `GET` | `/api/studio/summary` | Studio dashboard counts |
| `POST`/`GET` | `/api/projects/{id}/planning-sessions` | Create/list planning sessions |
| `POST` | `/api/projects/{id}/planning-sessions/{sid}/messages` | Add planning message |
| `POST` | `/api/projects/{id}/planning-sessions/{sid}/answers` | Persist answer to open question |
| `POST` | `/api/projects/{id}/planning-sessions/{sid}/plan` | Generate status-tagged plan |
| `POST` | `/api/projects/{id}/planning-sessions/{sid}/approve` | Freeze baseline version |
| `GET`/`POST` | `/api/projects/{id}/srs` | List/generate SRS |
| `GET`/`PATCH` | `/api/projects/{id}/srs/{srs_id}` | Read/edit SRS (approved = immutable) |
| `POST` | `/api/projects/{id}/srs/{srs_id}/approve` | Approve SRS |
| `GET` | `/api/projects/{id}/srs/{srs_id}/export/pdf` | Download SRS PDF |
| `GET` | `/api/projects/{id}/srs/{srs_id}/traceability` | Requirement traceability |
| `GET`/`POST` | `/api/projects/{id}/prompt-groups` | List/generate seven prompt groups |
| `GET`/`PATCH` | `/api/projects/{id}/prompt-groups/{gid}` | Read/edit prompt group |
| `POST` | `/api/projects/{id}/prompt-groups/{gid}/approve` | Approve prompt group |
| `POST` | `/api/projects/{id}/prompt-groups/{gid}/regenerate` | New version |
| `GET` | `/api/projects/{id}/prompt-groups/export/pdf` | Download prompts PDF |
| `POST` | `/api/projects/{id}/builds/plan` | Create build plan (no files written) |
| `POST` | `/api/projects/{id}/builds/{bid}/approve-plan` | Explicit approval gate |
| `POST` | `/api/projects/{id}/builds/{bid}/start` | Start build job |
| `GET` | `/api/projects/{id}/builds` / `.../{bid}` | List/get build jobs |
| `GET` | `/api/projects/{id}/builds/{bid}/events` | Persisted events (SSE replay via `after`) |
| `POST` | `/api/projects/{id}/builds/{bid}/cancel` / `retry` | Cancel/retry build |
| `GET`/`PATCH` | `/api/projects/{id}/files[/{fid}]` | List/read/edit generated files |
| `GET` | `/api/projects/{id}/files/{fid}/versions` | File version history |
| `POST` | `/api/projects/{id}/files/{fid}/restore` | Restore a version |
| `POST` | `/api/projects/{id}/preview/start` / `stop` | Local prototype preview |
| `GET` | `/api/projects/{id}/preview/status` | Preview health/state |
| `POST`/`GET` | `/api/projects/{id}/tests` | Run/list requirement tests |
| `POST` | `/api/projects/{id}/builds/{bid}/export` | Create verified ZIP |
| `GET` | `/api/projects/{id}/builds/{bid}/export/download` | Download ZIP |
| `POST`/`GET` | `/api/projects/{id}/deployments` | Approval-gated deployment |
| `GET`/`PATCH` | `/api/ai/providers` / `/api/ai/settings` | Provider status and routing settings |
| `POST` | `/api/ai/providers/{provider}/test` | `health` / `structured` / `stream` probe |
| `GET` | `/api/ai/providers/{provider}/models` | List models |
| `POST`/`DELETE` | `/api/ai/providers/{provider}/credentials` | Save/delete encrypted key |

---

## 7. Documentation index

**Start here**

- [`docs/RUNBOOK.md`](docs/RUNBOOK.md) — detailed setup, commands, environment reference, verification, troubleshooting
- [`artifacts/BRIEFREADY_COMPLETE_FEATURE_VERIFICATION.md`](artifacts/BRIEFREADY_COMPLETE_FEATURE_VERIFICATION.md) — final QA report (337 checks)
- [`AUDIT_REPORT.md`](AUDIT_REPORT.md) — skeptical project-plan audit and fix trail

**Architecture and behaviour**

- [`docs/AI_PIPELINE_ARCHITECTURE.md`](docs/AI_PIPELINE_ARCHITECTURE.md)
- [`docs/AI_INTELLIGENCE_AUDIT.md`](docs/AI_INTELLIGENCE_AUDIT.md)
- [`docs/OUTPUT_QUALITY_FRAMEWORK.md`](docs/OUTPUT_QUALITY_FRAMEWORK.md)
- [`docs/THIRD_PARTY_COMPONENTS.md`](docs/THIRD_PARTY_COMPONENTS.md) and [`references/THIRD_PARTY_COMPONENTS.md`](references/THIRD_PARTY_COMPONENTS.md)

**Feature verification and UI evidence**

- [`docs/ROUND1_FEATURE_VERIFICATION.md`](docs/ROUND1_FEATURE_VERIFICATION.md)
- [`docs/BACKEND_VERIFICATION.md`](docs/BACKEND_VERIFICATION.md)
- [`docs/MANUAL_VISUAL_AUDIT.md`](docs/MANUAL_VISUAL_AUDIT.md)
- [`docs/SCREEN_INVENTORY.md`](docs/SCREEN_INVENTORY.md)
- [`docs/ICON_INTERACTION_MAPPING.md`](docs/ICON_INTERACTION_MAPPING.md)
- [`docs/SCREENSHOT_BEFORE_AFTER_REPORT.md`](docs/SCREENSHOT_BEFORE_AFTER_REPORT.md)
- [`docs/COMPLETE_UI_INTERACTION_AUDIT.md`](docs/COMPLETE_UI_INTERACTION_AUDIT.md)
- [`docs/FINAL_REGRESSION_REPORT.md`](docs/FINAL_REGRESSION_REPORT.md)

**Evaluation and model quality**

- [`docs/LLM_EVALUATION_REPORT.md`](docs/LLM_EVALUATION_REPORT.md)
- [`docs/MODEL_BENCHMARK_REPORT.md`](docs/MODEL_BENCHMARK_REPORT.md)
- [`docs/ASK_BRIEFREADY_EVALUATION_REPORT.md`](docs/ASK_BRIEFREADY_EVALUATION_REPORT.md)
- [`docs/DEEPEVAL_METRICS_REPORT.md`](docs/DEEPEVAL_METRICS_REPORT.md)
- [`docs/PROMPTFOO_SMOKE_REPORT.md`](docs/PROMPTFOO_SMOKE_REPORT.md)
- [`docs/GROUND_TRUTH_EVALUATION_REPORT.md`](docs/GROUND_TRUTH_EVALUATION_REPORT.md)
- [`docs/test-results.md`](docs/test-results.md)

**Project Studio (master integration plan)**

- [`BRIEFREADY_MASTER_INTEGRATION_PLAN.md`](BRIEFREADY_MASTER_INTEGRATION_PLAN.md) — the integration plan implemented by Project Studio
- [`artifacts/BRIEFREADY_SOURCE_AUDIT.md`](artifacts/BRIEFREADY_SOURCE_AUDIT.md) — Phase 0 BriefReady audit
- [`artifacts/BRIEFREADY_ASPARK_SOURCE_AUDIT.md`](artifacts/BRIEFREADY_ASPARK_SOURCE_AUDIT.md) — supplied ZIP audit (different project; see report)
- [`artifacts/BRIEFREADY_ASPARK_COMPATIBILITY_MATRIX.md`](artifacts/BRIEFREADY_ASPARK_COMPATIBILITY_MATRIX.md)
- [`artifacts/BRIEFREADY_FINAL_ARCHITECTURE.md`](artifacts/BRIEFREADY_FINAL_ARCHITECTURE.md)
- [`artifacts/BRIEFREADY_AI_PROVIDER_VERIFICATION.md`](artifacts/BRIEFREADY_AI_PROVIDER_VERIFICATION.md)
- [`artifacts/BRIEFREADY_SRS_AND_PROMPT_GENERATOR_VERIFICATION.md`](artifacts/BRIEFREADY_SRS_AND_PROMPT_GENERATOR_VERIFICATION.md)
- [`artifacts/BRIEFREADY_APP_BUILDER_VERIFICATION.md`](artifacts/BRIEFREADY_APP_BUILDER_VERIFICATION.md)
- [`artifacts/BRIEFREADY_FULL_INTEGRATION_TEST_REPORT.md`](artifacts/BRIEFREADY_FULL_INTEGRATION_TEST_REPORT.md)
- [`artifacts/BRIEFREADY_SECURITY_AND_LICENSE_REVIEW.md`](artifacts/BRIEFREADY_SECURITY_AND_LICENSE_REVIEW.md)

**Deployment and known gaps**

- [`docs/DEPLOYMENT_READINESS_REPORT.md`](docs/DEPLOYMENT_READINESS_REPORT.md)
- [`docs/REMAINING_GAPS_BASELINE.md`](docs/REMAINING_GAPS_BASELINE.md)
- [`docs/AI_FAILURE_ANALYSIS.md`](docs/AI_FAILURE_ANALYSIS.md)

---

## 8. Known limitations

1. Living Scope Ledger has an API, audit trail, proposed-change flow and timeline UI, but no side-by-side diff of two complete brief versions (reported as PARTIAL).
2. Semantic support uses deterministic checks in the verified run; the optional NLI cross-encoder is not claimed as active.
3. PostgreSQL was not exercised; SQLite is the verified database.
4. No public deployment was performed.
5. No user accounts, access control or retention policy — this is a local MVP, not a multi-user service.
6. Quality-gate pass ratio is a transparent rule check, not model accuracy.
7. **Project Studio generated apps use one clean-room template** (zero-dependency Node.js working-item CRUD app with JSON-file storage). Requirements outside that slice are reported as `NOT_AUTOMATED` manual procedures, not passed.
8. **Preview is a local subprocess** with a filtered environment, dedicated loopback port and health check — not a hardened container sandbox.
9. **Deployment is blocked truthfully** because no deployment provider is configured; approval gating is enforced.
10. **Bounded auto-fix** (`REPAIRING` state and `AUTO_FIX_MAX_CYCLES`) is implemented and integration-tested through the real build worker with a stubbed model boundary; it was not exercised against a live cloud model in this environment.
11. **AI-authored code generation** is implemented (`backend/app/services/codegen/`) and used when a provider is configured; the deterministic template provider (`deterministic-v1`) remains the fallback and is recorded on every build. Live-model code generation was not verified in this environment.
12. **Cloud providers** (OpenAI, xAI/Grok, Gemini) have adapters and settings UI, but were not tested live because no API keys were configured; Ollama `qwen3.5:4b` was verified for health, structured output and streaming.
13. **The supplied `prompt to proj.zip` is not `ASparkCoding/ASpark`** — it is `a-lottes/aSPARK`, a Markdown-only Claude Code plugin, so no ASpark runtime code was reused (see the ASPark audit).

---

## 9. Golden rules enforced in code

1. Original client text is never modified.
2. No requirement is Confirmed without an exact quote and semantic support.
3. Missing information becomes a question, not a commitment.
4. Only Confirmed items enter the deliverables checklist.
5. Contradictions are a separate flag with both quotes retained.
6. The AI never fills gaps — "online payment" never becomes a named provider.
7. Exact quote match is not proof of meaning; a separate support check exists.
8. Client text is masked for instructions before extraction and never treated as an LLM command.
9. Every finding has a four-part explanation (what, why, impact, question).
10. User edits survive export.

---

## 10. Project Studio architecture (master integration)

The Studio is a single connected journey on top of the existing analysis pipeline:

```text
Analysed request
  → Project (1:1, lazy) + canonical snapshot
  → Plan Mode session → answers → status-tagged plan → approved ProjectBaseline (append-only versions)
  → SRS (29 required sections, FR-<CAT>-<NNN> IDs, TBD Appendix C, traceability) → approved SRS PDF
  → Exactly 7 versioned master prompts (13 required fields each) → approved prompt PDF
  → Build plan (no files written) → explicit approval → persisted BuildJob + BuildEvent stream
  → Generated files (safe paths, version history) → local preview → requirement tests
  → Verified ZIP export → optional approval-gated deployment (blocked without provider)
```

Key guarantees enforced in code:

- **Plan before code** — `POST /builds/plan` creates `WAITING_FOR_APPROVAL`; files are only written after `approve-plan`.
- **Approved scope is immutable** — approved SRS versions return `409` on edit; prompt groups are immutable once approved and regenerate to a new version; baselines are append-only snapshots.
- **Honest testing** — requirements without automated coverage are `NOT_AUTOMATED` with a manual procedure; they never become `PASS`.
- **Secrets stay server-side** — provider keys are Fernet-encrypted at rest; the API returns masked suffixes only; the frontend never calls providers directly.
- **Safe generated paths** — absolute paths and `..` traversal are rejected before any write.
- **Verified exports** — ZIP archives are checked with `testzip()` and compared against the persisted file list.
- **Truthful failure states** — unconfigured providers, missing approval and unavailable deployment return explicit errors/`BLOCKED` instead of fake progress.

Design records and full verification evidence are in the eight `artifacts/BRIEFREADY_*.md` reports linked in section 7. The implementation was verified on SQLite with Ollama `qwen3.5:4b`: **78 backend tests passed**, **19/19 browser steps passed**, frontend lint/type/build passed.
