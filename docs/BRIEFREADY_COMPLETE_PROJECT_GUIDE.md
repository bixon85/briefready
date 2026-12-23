# BriefReady - Complete Project Guide

**Product:** BriefReady - AI Requirement Intelligence, Software Specification & Application Development Platform
**Team:** Calfus (CodeWarriors India 2026)
**Repositories:** `bixon85/briefready` (deployment copy) - the integration host is the BriefReady codebase
**Design principle:** *AI proposes. Evidence validates. Humans approve.*

This is the single reference document for the project: what it is, how every part works,
the workflows, what was built and merged, how it was tested, and what is still limited.

---

## 1. What BriefReady is

Clients describe software in informal language ("Build a modern website quickly").
Developers then have to guess pages, features, roles, deadlines, providers and acceptance
criteria - and unsupported guesses cause rework and scope disputes.

BriefReady turns one pasted client request into:

1. an **evidence-backed requirement analysis** (every requirement keeps its exact quote and
   character offsets),
2. an **editable project brief** with a deliverables checklist and prioritised client questions,
3. and, after human approval, a complete delivery chain: **approved baseline → SRS → seven
   development prompt groups → generated application → live preview → requirement tests →
   ZIP export → approval-gated deployment**.

The product never fills a gap with an invented fact. Missing information becomes a question.

---

## 2. Technology stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 3, Tiptap editor, Monaco editor, lucide-react |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2, Pydantic v2, httpx, ReportLab (PDF), cryptography/Fernet, psutil |
| Database | PostgreSQL (Supabase) in deployment; SQLite is the zero-setup default; Alembic migrations |
| AI | Provider-neutral adapters for **Ollama**, **OpenAI**, **xAI/Grok** and **Google Gemini**, with task routing and a labelled deterministic fallback |
| NLP | Rule engine + spaCy segmentation (optional) + optional NLI cross-encoder |
| Deployment | Render blueprint (`render.yaml`) for backend + frontend; Docker/Compose for the PostgreSQL path |

---

## 3. Repository layout

```
wecodecoders/  (BriefReady host project)
  backend/
    app/
      main.py                FastAPI app, CORS, rate limit, lifespan init_db
      config.py              Settings from backend/.env
      database.py            Engine + session (pre-ping for pooled Postgres)
      models.py              29 SQLAlchemy tables
      schemas.py             Analysis API schemas
      studio_schemas.py      Studio request bodies
      api/routes.py          Analysis / brief / requests API (36 endpoints)
      api/studio_routes.py   Studio API (53 endpoints)
      services/
        # requirement intelligence
        pipeline.py segmenter.py extractor.py evidence.py rules.py domains.py
        ambiguity_taxonomy.py multilingual_rules.py language.py intent.py status.py
        risk.py questions.py brief.py assumption_firewall.py dependencies.py
        semantic_support.py quality.py repair.py equivalence.py ask.py scope_ledger.py
        # AI layer
        llm_gateway.py provider_adapters.py provider_service.py secret_store.py usage_tracking.py
        # delivery studio
        project_service.py plan_mode.py srs_generator.py prompt_generator.py app_builder.py
        # merged code-generation engine
        codegen/ (parser, validator, merger, generator, repair, editor)
    alembic/                 Migration for the 13 core tables
    tests/                   13 test modules (113 tests)
    evaluations/             Model benchmarks, Promptfoo, DeepEval-style metrics
  frontend/
    app/                     / (workspace) and /studio
    components/              Workspace, GuidedHome, RequirementsView, BriefEditor,
                             FindingsPanel, BriefVersionCompare, studio/* panels,
                             CodeEditor, FileTree, VersionDiff
    lib/                     api.ts, studio-api.ts, types.ts
  docs/                      Runbook, architecture, audits, UX review, Render guide
  scripts/                   Seeding, cleanup, verification, PDF build
  artifacts/                 QA reports, screenshots, audit evidence
  render.yaml                Render blueprint (two free web services)
  docker-compose.yml         Postgres + backend + frontend
```

---

## 4. Core requirement-intelligence workflow

When a user pastes one request:

1. **Intake** - the original text is stored unchanged (`requests.original_text`).
2. **Input guard** - instruction-like sentences are masked with same-length placeholders
   before any model sees them; offsets stay aligned with the original.
3. **Understanding** - intent, language and project domain are detected.
4. **Segmentation** - sentences split with source positions.
5. **Extraction** - deterministic rules (~100 feature/constraint/date/responsibility
   patterns) plus optional LLM proposals that must be quote-grounded.
6. **Evidence validation** - exact quote match at offsets, then a separate meaning-support
   check (NLI if installed, otherwise deterministic overlap - always advisory).
7. **Ambiguity and rules** - vague terms, missing decisions, contradictory statements,
   acceptance gaps, dependencies.
8. **Classification** - Confirmed / Unclear / Missing, with contradictions as a *separate*
   flag that never replaces the status.
9. **Assumption firewall** - tags what may enter scope.
10. **Questions and risk radar** - prioritised questions and four health dimensions.
11. **Brief composition** - confirmed-only scope sections, checklist and questions.
12. **Quality gate + repair** - 13 deterministic checks, up to two repair attempts.
13. **Human review** - everything is editable; nothing is approved automatically.

The pipeline has ~18 orchestrated stages (`backend/app/services/pipeline.py`), each recorded
with timing and status in the analysis metadata.

### Trust rules enforced in code

1. Original client text is never modified.
2. No requirement is Confirmed without an exact quote **and** semantic support.
3. Missing information becomes a question, never a commitment.
4. Only confirmed items enter the deliverables checklist.
5. Contradictions keep both quotes and stay unresolved.
6. "Online payment" never becomes a named provider.
7. A model's confidence value is never treated as proof.
8. Every finding has a four-part explanation (what, why, impact, question).

---

## 5. The Analysis workspace (frontend `/`)

- **Guided home** - one intake box, sample requests, a seven-step journey card that deep-links
  into the right Studio tab, live character counter.
- **Requests** - all saved requests with folders (All / Needs review / Approved), search and the
  advanced dashboard overview.
- **Analysis view** - three tabs:
  - *Client Brief*: original text with clickable, keyboard-accessible evidence highlights.
  - *Requirements*: status cards that explain each status in plain language (Confirmed = stated
    and quote-backed, Unclear = vague, Missing = a decision to ask about), with evidence and
    details.
  - *Scope Brief*: Tiptap editor for the eight brief sections, approval, checklist.
- **Findings panel** - Risk Radar, Conflicts, Firewall, Dependencies, Questions, Ask BriefReady,
  QA, Changes (with brief-version comparison), Comments.
- **Bottom actions** - Re-analyze, View brief, Project Studio, Copy brief.

---

## 6. Project Studio (frontend `/studio`)

Six tabs, all backed by real endpoints:

| Tab | What it does |
|---|---|
| **Plan Mode** | Question/answer sessions with selectable answer options and conditional follow-ups; generates a status-tagged plan (CLIENT_CONFIRMED / TEAM_PROPOSED / TBD) across 18 sections; approval freezes an immutable baseline |
| **SRS Studio** | Generates a 29-section IEEE-style SRS from the approved baseline, validates it (9 checks), edits section blocks, approves (immutable afterwards), exports a template-faithful PDF and shows traceability |
| **Prompt Studio** | Exactly seven versioned, project-specific master development prompts with role, context, steps, deliverables, acceptance, testing, security and handoff; approve/regenerate preserves history |
| **App Builder** | Plan-before-code, explicit approval, persisted build jobs and events, generated files with Monaco editor + file tree, chat edits, version diff/restore, preview, requirement tests, verified ZIP export, approval-gated deployment |
| **AI Providers** | Configure Ollama/OpenAI/xAI/Gemini, test health/structured/streaming, list models, store keys encrypted (masked suffixes only), routing modes manual/automatic/local-only with task routing and fallback policy |
| **Test Reports** | Test runs, automated vs `NOT_AUTOMATED` requirement traceability, raw output |

### Plan Mode

- Questions come from the analysis (missing decisions and findings), with clickable suggested
  answers.
- Answering a question can add a follow-up for a topic you confirmed (e.g. admin panel) or
  retire remaining questions for a topic you declined (e.g. no online payment) - retired items
  are recorded with source `follow_up_rule`, never silently dropped.
- The plan has 18 buckets: problem/objective, users, roles, journeys, features, exclusions,
  functional and nonfunctional requirements, pages, entities, integrations, constraints,
  assumptions, risks, acceptance criteria, TBDs, phases.
- Approval creates `ProjectBaseline` v1, v2… (append-only, never mutated).

### SRS

- 29 required sections matching the IEEE `srs_template`: cover, TOC, revision history,
  1.1-1.5 Purpose / Document Conventions / Intended Audience / Product Scope / References,
  2.1-2.7 through User Documentation and Assumptions, 3.1-3.4 interfaces, 4 System Features
  (4.x.y Description, Stimulus/Response, Functional Requirements), 5.1-5.5, 6, Appendices A-C.
- Every FR has a stable ID (`FR-<CAT>-<NNN>`), source requirement links, evidence and acceptance
  criteria or an explicit TBD.
- The PDF reproduces the template layout: cover, TOC + revision history on page ii, body from
  page 1, running header, roman front matter.

### Seven prompt groups

1. Project Planning & Requirements
2. UI/UX Design & Design System
3. System Architecture & Database
4. Frontend Development
5. Backend Development
6. Integration, Security & Testing
7. Deployment & Production

Generation is refused until the SRS is approved. Groups are versioned per group number:
approving v1 keeps it immutable while regenerate produces v2.

---

## 7. App Builder and AI code generation

### Build lifecycle

`WAITING_FOR_APPROVAL → QUEUED → GENERATING → VALIDATING → TESTING → (REPAIRING) → BUILDING → READY | FAILED | CANCELLED`

- A build plan is created first (pages, requirement map, entities, APIs, blockers, proposals);
  **no file is written until the plan is approved**.
- Every step appends a persisted `BuildEvent` (sequence number, phase, message, file, metadata);
  events replay over SSE.
- Generated files are stored with per-file version history; every write is path-contained.

### Generation

- If an AI provider is routed (`codegen.llm_available`), the backend asks the model for explicit
  `<file path="...">...</file>` blocks using a token-budgeted context of the approved baseline,
  SRS FRs, TBDs, plan and approved prompt groups.
- Output is parsed, paths normalised and validated, merged over a verified template (required
  files always exist), and written with change records.
- Without a provider, the verified zero-dependency Node.js template is used and labelled
  `deterministic-v1`.

### Verification gates before READY

1. Every generated JS file passes `node --check`; every JSON file parses.
2. `npm test` passes.
3. **Startup smoke check** - the server is booted on a free port and must answer `GET /health`.
   This catches runtime crashes that syntax checks and unit tests miss.

Failures feed a bounded repair loop (`AUTO_FIX_MAX_CYCLES`, default 3): the model receives the
real diagnostics plus the relevant files and returns complete replacement files, which are
validated (safe paths, non-empty), persisted as `autofix` versions, and re-tested. A build is
never marked fixed without a passing re-run.

### Chat edits

A finished build can be edited conversationally. The instruction plus relevant files go to the
model, the returned patches are validated against the whole project (JSON, required files,
paths) before being saved as `ai-edit` versions and audited as CHAT events.

### Build snapshots

`generated_files` is one workspace per project, so a newer build would overwrite an older one.
Tests, preview and ZIP reconstruct the exact build snapshot from immutable, timestamped file
versions (`_files_for_build`), and the preview directory is synchronised to it.

### Preview, tests, export, deploy

- Preview: the generated Node server runs as a separate subprocess with a filtered environment
  on a loopback port, health-checked, logged, and stopped on request. **It is not a hardened
  sandbox** and the API says so.
- Tests: template tests plus a requirement traceability map; requirements without automated
  coverage are `NOT_AUTOMATED` with a manual procedure, never PASS.
- ZIP export: verified archive (testzip + exact file list) of the build snapshot.
- Deployment: requires explicit approval and a note, then records `BLOCKED` because no
  deployment provider is configured - it never fakes a deployment.

---

## 8. AI provider layer

- `provider_adapters.py` defines a provider-neutral interface (`generate`, `stream`,
  `generate_structured`, `health_check`, `list_models`, `capabilities`) and normalises every
  result into `ProviderResult` (provider, model, tokens, latency, retryable error, capability).
- `provider_service.py` stores settings in `app_settings`, credentials Fernet-encrypted in
  `provider_credentials`, and resolves providers per task (`requirement_extraction`,
  `initial_scaffold`, `incremental_edit`, `auto_fix`, `srs_sections`, `master_prompts`, …).
- Routing modes: `manual`, `automatic`, `local_only`, with an explicit fallback provider and a
  cross-privacy fallback flag.
- `llm_gateway.call_llm(db=...)` routes through the provider layer when a database session is
  available; with `LLM_PROVIDER=none`, a cloud route (e.g. Gemini) is still honoured while a
  local Ollama route is skipped. Without any provider, the deterministic engine runs and says so.
- Secrets never reach the browser, logs or git: only masked suffixes are returned.

---

## 9. Data model (29 tables)

- **Core analysis (13):** `requests`, `segments`, `requirements`, `analyses`, `findings`,
  `questions`, `dependencies`, `briefs`, `comments`, `feedback`, `proposed_changes`,
  `usage_records`, `audits`.
- **Studio (16):** `projects`, `planning_sessions`, `plan_messages`, `plan_answers`,
  `project_baselines`, `srs_documents`, `prompt_groups`, `build_jobs`, `build_events`,
  `generated_files`, `file_versions`, `test_runs`, `deployments`, `provider_credentials`,
  `app_settings`, `preview_sessions`.

Notes: IDs are UUID strings, timestamps ISO-8601 strings, JSON payloads stored as Text.
Core child rows cascade from `requests`. Briefs and baselines are append-only.
Alembic currently migrates only the 13 core tables; the studio tables are created by
`init_db()` at startup - a documented gap.

---

## 10. API surface

- Analysis API (`/api`): health, config, usage, dashboard, analyze/compare, request CRUD,
  analyze, analysis/findings/dependencies/questions, requirement edit, brief read/save/approve/
  export/versions, audit, ask, feedback, proposed changes, scope ledger, comments.
- Studio API: projects and summary, AI providers/settings/credentials, planning sessions,
  SRS (generate/read/edit/approve/PDF/traceability), prompt groups (generate/list/edit/approve/
  regenerate/PDF), builds (plan/approve/start/list/get/events/cancel/retry/chat), files and
  versions (read/edit/restore/diff content), preview (start/status/stop), tests (run/list),
  ZIP export/download, deployments.

Interactive reference: `http://127.0.0.1:8000/docs`.

---

## 11. What was merged from ASpark

The initial ASpark audit was based on a wrong archive (a Markdown-only Claude Code plugin).
The real ASpark monorepo was later audited from source. ASpark has **no root LICENSE file**, so
no ASpark file was copied; its designs and algorithms were reimplemented independently in
Python/TypeScript, and attribution notes are kept in each merged module.

Merged (adapted): code-output parser (XML + attributed fences), deterministic validators,
path-containment rule, file merger with change records, LLM scaffold generation, bounded
repair, startup smoke check, provider/task routing wiring, Monaco editor + file tree + version
diff, chat edits, brief version comparison, startup/shutdown process-management concepts.

Rejected: ASpark's auth bypass, `new AsyncFunction` execution, Supabase service-role access,
unsandboxed Vite preview as-is. Deferred: Vercel deployment (the generated app is a long-lived
Node server and needs a serverless adapter).

Evidence: `artifacts/BRIEFREADY_ASPARK_MERGE_REPORT.md`,
`artifacts/BRIEFREADY_ASPARK_COMPATIBILITY_MATRIX.md`.

---

## 12. Security and privacy

- No secrets in the repository; `backend/.env` is gitignored (provider keys, database URL).
- Credentials encrypted at rest with Fernet; masked in every response.
- Prompt-injection guard masks instruction-like spans; client text is always delimited as
  untrusted data.
- Generated file paths are contained before any write; ZIP contents are verified.
- No `eval`/`AsyncFunction` in the backend; generated code runs as a contained child process.
- Rate limiting is in-memory and only on `POST /analyze`; CORS is an allowlist; there is **no
  authentication** - the app is a single-user MVP.
- Preview isolation is a prototype (filtered env, loopback, health check), not a container
  sandbox.

---

## 13. Testing and verification

- **Backend:** 113 pytest tests across 13 modules - pipeline, extraction, evidence, status,
  conflicts, quality/repair, equivalence, input guard, proposed changes, usage, studio end-to-end,
  codegen/repair/smoke checks, risk radar, plan follow-ups, brief versions.
- **Frontend:** `tsc --noEmit` clean; `next build` succeeds.
- **Live seeded audit** (`artifacts/full_audit_20261223_232820_retest/`): 14 documented cases,
  after fixes **7 PASS · 7 PARTIAL · 0 FAIL · 76/83 checks**; brief persistence and exports PASS.
  Remaining partials are extraction gaps (coordinated objects like "attendance and results",
  actor attachment on responsibilities) and a generic-domain missing-decision nuance.
- **Provider verification:** Gemini health + structured output verified, full AI build READY
  after an automatic repair; OpenAI key valid but the account returns 429; xAI not configured;
  Ollama not installed (not required).
- **SRS:** 29/29 sections, 9/9 validation checks, PDF inspected.
- **Prompt groups:** 7 generated, approval-gated, versioned.
- **Builder:** plan-before-code, events, files/versions, preview start/stop, ZIP verified,
  LLM generation + repair exercised.

---

## 14. Running the project

```powershell
# Backend (http://127.0.0.1:8000)
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env        # defaults work; no AI key required
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# Frontend (http://127.0.0.1:3000)
cd frontend
npm install
npm run dev

# Tests / checks
cd backend; .\.venv\Scripts\python.exe -m pytest -q
cd frontend; npx tsc --noEmit; npm run build
```

Environment variable **names** (values are never committed): `DATABASE_URL`, `LLM_PROVIDER`,
`LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`, `GEMINI_API_KEY`,
`BRIEFREADY_SECRET_KEY`, `CORS_ORIGINS`, `MAX_INPUT_CHARS`, `GENERATED_PROJECTS_DIR`,
`EXPORTS_DIR`, `PREVIEW_TIMEOUT_SECONDS`, `BUILD_TIMEOUT_SECONDS`, `AUTO_FIX_MAX_CYCLES`,
`NEXT_PUBLIC_API_URL`.
Deployment: `render.yaml` (two free web services) and `docs/DEPLOY_RENDER.md`.

---

## 15. Known limitations

1. Living Scope Ledger: timeline and brief version comparison exist; no unified line-level diff of two full brief texts.
2. Semantic support uses deterministic overlap unless the optional NLI model is installed.
3. No authentication / multi-user isolation - single-user MVP.
4. Preview is a contained host subprocess, not a hardened sandbox.
5. Generated applications use one verified zero-dependency Node template; LLM generation targets the same runtime.
6. Deployment of generated apps is blocked without a provider.
7. Alembic covers only the core tables.
8. Coordinated-object extraction can drop part of a sentence ("attendance and results").
9. Voice input uses the Web Speech API and was not verified with a physical microphone.
10. OpenAI account is rate-limited (429); Gemini is the working cloud provider.

---

## 16. Documentation index

- `README.md` - overview, quick start, API summary
- `docs/RUNBOOK.md` - detailed setup and troubleshooting
- `docs/AI_PIPELINE_ARCHITECTURE.md` - pipeline design
- `docs/UX_REVIEW_AND_PLAN.md` - heuristic UX review and plan traceability
- `docs/DEPLOY_RENDER.md` + `render.yaml` - deployment
- `docs/USER_TESTING_KIT.md` - protocol for collecting real user feedback
- `artifacts/BRIEFREADY_ASPARK_MERGE_REPORT.md` - what was merged from ASpark
- `artifacts/full_audit_20261223_232820_retest/` - full audit evidence (16 files)
- `artifacts/BRIEFREADY_COMPLETE_FEATURE_VERIFICATION.md` - feature verification
