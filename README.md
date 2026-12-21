# BriefReady

**Evidence-First AI Requirement & Scope Intelligence Platform**

> AI proposes. Evidence validates. Humans approve.

BriefReady turns a messy natural-language client request into an evidence-backed
requirements brief. Every proposed requirement keeps its exact source quote and
character offsets, confirmed facts are separated from unclear and missing
information, and a human reviews and approves the final brief. Nothing is
invented to fill a gap.

- Frontend: Next.js 15 + React 19 + TypeScript + Tailwind + Tiptap
- Backend: FastAPI + SQLAlchemy + Pydantic, SQLite by default (PostgreSQL via Docker)
- AI: local Ollama (`qwen3.5:4b`) with a labelled deterministic fallback
- Pipeline: 18 orchestrated stages, prompt-injection guard, quality gate, repair loop, audit trail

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
```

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
| **Total** | **337 passed, 0 failed** |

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
                       comments, audits, feedback, proposed changes
    api/routes.py      All API endpoints
    services/          segmentation, extraction, evidence, rules, status,
                       risk, questions, brief, pipeline, input guard,
                       LLM gateway, quality gate, repair
  tests/               pytest suite, fixtures, 16 labelled cases
  evaluations/         deterministic eval runner, Promptfoo, DeepEval-style metrics
frontend/
  app/                 Next.js app router
  components/          Workspace UI, Tiptap editor, panels, dialogs
  lib/                 Typed API client and shared types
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
