# BriefReady — Final Architecture (Phase 0, Agent ARCH-PLAN)

## Audit metadata

| Field | Value |
|---|---|
| Date/time | 2026-12-22 16:06–16:30 IST |
| Git commit/hash | BriefReady `b561f4ef0f4bffd157794ed7c491f6457d00aba5` (observed; no commit created). Supplied archive embedded repo: `3f538742534f317eaf704c696a0073c0c2d869c0` (`a-lottes/aSPARK` v0.20.0, remote `https://github.com/a-lottes/aspark.git`) |
| Environment and versions | Windows 11 Home Single Language; Git Bash; Python 3.13.14 (local) / `python:3.12-slim` (backend Dockerfile); Node v22.23.4; npm 10.9.9; git 2.55.0.windows.3. Declared stack: FastAPI >=0.115, SQLAlchemy >=2.0.30, Pydantic >=2.8, Alembic >=1.13, psycopg >=3.2, httpx >=0.27, spaCy >=3.8; Next.js ^15.5.0, React ^19.1.0, TypeScript ^5.7.0, TipTap ^3.35.3, Tailwind ^3.4.17, Playwright ^1.66.1. No `pnpm` or `claude` CLI found (per prior audit pass). |
| Files inspected | `BRIEFREADY_MASTER_INTEGRATION_PLAN.md` (§2.3, 2.4, 3, 4, 6, 9, 10, 11, 13, 14, 21–24); `backend/app/{config,database,main,models}.py`; `backend/app/api/routes.py`; `backend/app/services/{llm_gateway,input_guard,assumption_firewall,usage_tracking,extractor}.py`; `backend/requirements.txt`; `backend/.env.example`; `backend/.env` (non-secret keys only); `backend/Dockerfile`; `backend/alembic/versions/eea9aefef66b_initial_schema.py`; `backend/tests/` (names and test-function count only); `frontend/package.json`; `frontend/lib/{api,types}.ts`; `frontend/components/` (listing); `docker-compose.yml`; `.gitignore`; `docs/THIRD_PARTY_COMPONENTS.md`; archive extracted read-only under `_aspark_audit_arch/prompt to proj/aspark/` (`LICENSE`, `README.md`, `ROADMAP.md`, `agent.yaml`, `.claude-plugin/plugin.json`, `skills/`, `templates/`, `agents/`, `standards/anti-generosity.md`, `lenses/security.md`, `tools/README.md`, `.git/config`); GitHub API for `a-lottes/aSPARK` and `ASparkCoding/ASpark`. |
| Files changed | Only `artifacts/BRIEFREADY_ASPARK_COMPATIBILITY_MATRIX.md`, `artifacts/BRIEFREADY_FINAL_ARCHITECTURE.md`, `artifacts/BRIEFREADY_SECURITY_AND_LICENSE_REVIEW.md`. No source, config, migration or dependency modified. |
| Exact test commands | **None.** No `pytest`, `npm run lint`, `npm run build`, `tsc`, Playwright, provider probe or DB connection was executed. Static count only: `grep -c 'def test_' backend/tests/*.py` → 54 test functions across 10 test modules (not run). |
| Test totals | **NOT TESTED** (0 executed, 0 passed, 0 failed). |
| Actual model/provider used | **NONE.** No LLM call was made. Configured in `backend/.env`: `LLM_PROVIDER=ollama`, `LLM_MODEL=qwen3.5:4b`, `LLM_BASE_URL=http://127.0.0.1:11434`, `MODEL_NAME=deterministic-v1`, `PROMPT_VERSION=v2`; `LLM_API_KEY` is non-empty (value not read/printed). |
| Actual database used | **NONE.** No connection opened. Configured: `DATABASE_URL=sqlite:///./briefready.db`; PostgreSQL 16 via `docker-compose.yml`. |
| Evidence paths | `artifacts/BRIEFREADY_ASPARK_COMPATIBILITY_MATRIX.md`, `artifacts/BRIEFREADY_ASPARK_SOURCE_AUDIT.md`, `artifacts/BRIEFREADY_SECURITY_AND_LICENSE_REVIEW.md`, `_aspark_audit_arch/prompt to proj/aspark/`, `prompt to proj.zip` (SHA-256 `45782a11515fa190dbf6de1ee167632929c932ac44b4e7f40d5d403af097625f`). |
| Failures and fixes | No command failures. Key premise failure found: the supplied ZIP is `a-lottes/aSPARK` (Markdown Claude Code plugin), not `ASparkCoding/ASpark` (Next.js generator); the official repo was inspected read-only to confirm. No fix applied — recorded as a gap. |
| Limitations | Architecture is a design mapping; none of Phases 1–8 is implemented. The official `ASparkCoding/ASpark` source was not read beyond tree/README/package.json and has no verified license, so no code-level reuse analysis of it exists. No runtime behaviour was exercised. |

## 1. Verdict

- **PASS** — BriefReady current state is mapped to concrete files and verified against source.
- **FAIL** — The supplied archive provides **zero** runtime modules to reuse. Every capability in plan §3.2 beyond the existing requirement engine must be built natively in BriefReady (or re-evaluated if the user later supplies `ASparkCoding/ASpark` with a valid license).
- **Design rule applied:** BriefReady stays the host product. No empty folders, no dummy services, no new framework, no database migration is created in Phase 0. New modules listed below are **targets gated by their phase**, not existing code.

## 2. As-is repository map (verified in source)

### 2.1 Backend — `backend/app/` (FastAPI, single router)

| Area | Files | Status |
|---|---|---|
| App bootstrap | `main.py`: FastAPI `1.0.0`, CORS from `CORS_ORIGINS`, in-memory 100 req/min/IP limit on `POST .../analyze` only | PASS (single process only) |
| Config | `config.py`: pydantic-settings; `database_url`, `llm_provider`, `llm_api_key`, `llm_base_url`, `llm_model`, `prompt_version`, `max_input_chars`, `nli_*`, `pricing_file` | PASS |
| Persistence | `database.py`: sync SQLAlchemy `create_engine` + `SessionLocal` + `Base.metadata.create_all` at startup; Alembic revision `eea9aefef66b` | PASS |
| API | `api/routes.py` (1,000+ lines, 40 route decorators under prefix `/api`) | PASS |
| LLM access | `services/llm_gateway.py`: one `call_llm(system, user, schema)`; Ollama `/api/generate` (JSON Schema then JSON mode) and one OpenAI-compatible `/chat/completions`; one retry; `_parse`; deterministic fallback | PARTIAL — no provider adapters, no task routing, no streaming, no async, no tool/vision; xAI Responses and Gemini unverified |
| Requirement intelligence | `services/{pipeline,segmenter,extractor,evidence,semantic_support,status,risk,ambiguity_taxonomy,rules,domains,language,multilingual_rules,equivalence,intent,quality}.py` | PASS per existing audit artifacts (not re-run here) |
| Guard / firewall / questions | `services/{input_guard,assumption_firewall,questions,ask,dependencies,scope_ledger,brief,repair}.py` | PASS / PARTIAL (regex-based guard, see security review) |
| Usage/cost | `services/usage_tracking.py` + `UsageRecord` | PASS (existing) |
| Planning / SRS / prompts / codegen / builds / preview / tests / export-zip / deploy | none | NOT IMPLEMENTED |

### 2.2 Data model — `backend/app/models.py` (13 tables)

`Request`, `Segment`, `Requirement`, `Analysis`, `Finding`, `Question`, `Dependency`, `Brief`, `Comment`, `Feedback`, `ProposedChange`, `UsageRecord`, `Audit`. All string UUID PKs, ISO-8601 string timestamps, JSON stored as `Text`. Child rows cascade from `requests.id`. No `Project`, no auth/user/owner table, no baseline snapshot table, no artifacts/jobs/files/tests tables.

### 2.3 API surface (existing, all under `/api`)

Config/usage: `GET /health`, `/config`, `/usage/summary`, `/requests/{id}/usage`, `/dashboard/summary`.
Analysis: `POST /analyze`, `POST /compare`, `POST /requests`, `GET/PATCH/DELETE /requests[/{id}]`, `POST/GET /requests/{id}/analyze|analysis`, findings, dependencies, questions, requirements, brief (`GET/PUT/PATCH`), `POST /requests/{id}/approve`, `GET /requests/{id}/export?format=md|txt&scope=brief|questions`, `/audit`, `/ask`, `/feedback`, `/proposed-changes`, `/scope-ledger`, `/comments`.
No `/projects/*`, `/ai/*`, `/builds`, `/files`, `/preview`, `/tests`, SSE, or auth dependency exists.

### 2.4 Frontend — `frontend/` (Next.js App Router, single page)

`app/{layout,page}.tsx`, `lib/api.ts` (typed fetch wrapper on `NEXT_PUBLIC_API_URL`), `lib/types.ts`, 19 components including `Workspace.tsx` (1,146 lines), `VoiceChat.tsx` (707), `BriefEditor.tsx` (TipTap), `AskPanel`, `FindingsPanel`, `RequirementsView`, `ConflictView`, `DependencyView`, `ChecklistPanel`, `Dashboard`, `RequestList`, `Sidebar`, `TopBar`, `IconRail`. Dependencies: Next, React, TipTap, lucide-react, Tailwind; Playwright is dev-only. **No Monaco, no file tree, no SSE client, no three-panel builder.**

### 2.5 Infrastructure

`docker-compose.yml`: Postgres 16 + backend (python:3.12-slim, `INSTALL_NLI=1`, HF cache volume) + frontend; `backend/.env` loaded via `env_file`; `.env` is gitignored and not tracked. No worker, queue, container runner, object store, or reverse proxy. No root `LICENSE` file.

## 3. Logical architecture → repository mapping (plan §3.2)

Legend: **EXISTS** = implemented today; **TARGET** = to be built in the named phase; no placeholder directories are created now.

| Plan block | Current repository location | Target location (created only when the phase starts) | Phase | Status |
|---|---|---|---|---|
| Next.js frontend shell | `frontend/app/page.tsx`, `components/Workspace.tsx`, `lib/api.ts` | extend same shell with new nav panels/views; no new app | 3–6 | EXISTS (current views) |
| Request & project API | `backend/app/api/routes.py` (`/api/requests/*`) | keep `routes.py`; add domain routers as `backend/app/api/routers/{ai,planning,srs,prompts,builds,files,preview,tests,export,deploy}.py` only when their phase begins | 1–8 | PARTIAL |
| Requirement engine | `backend/app/services/{pipeline,extractor,evidence,status,risk,assumption_firewall,...}.py` | unchanged; consume `Requirement` rows linked to baseline | — | EXISTS |
| Planning/session API | none (`Question` + `ProposedChange` partially cover clarification) | `backend/app/services/planning/` + `PlanningSession`/`PlanningMessage` tables | 3 | TARGET |
| SRS engine | none | `backend/app/services/srs/{generator,section_builder,validator,traceability,completeness,exporter}.py` | 4 | TARGET |
| Prompt group engine | none | `backend/app/services/prompt_groups/{generator,context_builder,validator,exporter}.py` | 4 | TARGET |
| AI provider / router | `backend/app/services/llm_gateway.py` | refactor into `backend/app/services/llm/{providers/{ollama,openai,xai,gemini}.py,router.py,registry.py,schemas.py,usage.py}`; keep `llm_gateway.call_llm()` as thin compatibility wrapper until callers migrate | 2 | PARTIAL |
| Code engine | none | `backend/app/services/codegen/{planner,generator,stream_parser,file_merger,validator}.py` | 5 | TARGET |
| Build jobs | none | `backend/app/services/builds/{manager,jobs,events,runner}.py` + `build_jobs`, `build_events` tables | 5 | TARGET |
| Isolated runner | none (compose only runs BriefReady itself) | separate runner image + per-build container managed via Docker API from a worker process; never inside FastAPI request/process | 5–6 | TARGET |
| Preview | none | `backend/app/services/preview/{manager,health,logs}.py` + reverse-proxy route `/preview/{project_id}/...` | 6 | TARGET |
| Testing | existing pytest/eval harness for BriefReady itself only | `backend/app/services/testing/{test_planner,test_runner,requirement_traceability}.py` | 7 | TARGET |
| Repair / auto-fix | `backend/app/services/repair.py` (deterministic extraction repair, unrelated) | `backend/app/services/repair/{diagnostics,autofix}.py` | 7 | TARGET |
| Export | `GET /api/requests/{id}/export` (md/txt brief or questions only) | `backend/app/services/export/zip_exporter.py` + PDF exporter in `srs/exporter.py`, `prompt_groups/exporter.py` | 4, 8 | PARTIAL / TARGET |
| Deployment | none | `backend/app/services/deployment/{manager.py,providers/}` behind explicit approval | 8 | TARGET |
| Persistence | `backend/app/{database,models}.py`, `alembic/versions/` | new Alembic revisions per phase; no new database engine | 1–8 | EXISTS |
| File/object storage | none | local filesystem root from new setting `PROJECT_STORAGE_ROOT` (default outside repo, e.g. `../briefready_data/projects`), abstracted by a small `storage` module; S3-compatible optional later | 5 | TARGET |
| Credential references | none | `provider_credentials` table storing ciphertext + key id; key from env/deployment secret | 2 | TARGET |

**Storage layout (target, Phase 5):** `<PROJECT_STORAGE_ROOT>/<project_id>/<build_id>/workspace/` for generated files and `<...>/artifacts/` for logs, screenshots, zips. The BriefReady repository tree is never a write target for generated code.

## 4. Canonical data model (target, single source of truth)

Existing tables remain authoritative. New tables are additive and reference `requests.id` (or new `projects.id`) with FKs and explicit `baseline_id` where applicable. All timestamps ISO-8601 UTC strings to match current convention; PKs `String(36)` UUID hex.

| Canonical entity (plan §6) | Storage decision | Key columns / relations |
|---|---|---|
| Project | **New** `projects` table (Phase 1). Existing `Request` stays as the immutable original request and gets a nullable `project_id` FK; one project may hold one or more requests. | `id`, `name`, `slug`, `description`, `project_type`, `lifecycle_status`, `owner_id` (nullable until auth exists), `created_at`, `updated_at` |
| Original request | **Existing** `requests` (`original_text` never edited after create; PATCH only touches title/client_name) | `id`, `project_id?`, `original_text`, `title`, `client_name`, `status`, `created_at` |
| Requirement | **Existing** `requirements`; add `project_id?`, `baseline_id?`, `approval_state`, `priority`, `actor` via one migration in Phase 1 | existing columns: `statement`, `type`, `quote`, `start_char`, `end_char`, `quote_found`, `semantic_support`, `status`, `conflict_flag`, `evidence_status`, `reason`, `llm_confidence` |
| Evidence | **Existing** embedded evidence columns on `requirements` + `findings.evidence_json`; do **not** split into a separate table (no need to duplicate verified evidence; plan says use existing models where possible) | `quote`, `start_char`, `end_char`, `quote_found`, `semantic_support`, `evidence_status`; validation mode/version recorded in `analyses.result_json` metadata |
| Decisions / TBD | **Existing** `questions` (text, priority, resolved, answer, evidence_json) and `dependencies`; add `decided_by`, `decided_at`, `reopened_at`, `project_id?` in Phase 3 migration. `ProposedChange` remains the change-request mechanism. | `id`, `analysis_id`, `text`, `priority`, `resolved`, `answer`, `evidence_json` |
| Project baseline | **New** `project_baselines`: `id`, `project_id`, `version` (unique per project), `approved_by`, `approved_at`, `snapshot_json` (frozen requirements/decisions/brief sections), `source_request_id`, `source_analysis_id`, `status`. **Append-only**: no UPDATE endpoint; new approval inserts a new version. | FK `project_id`; children reference `baseline_id` |
| Plan session | **New** `planning_sessions` (`id`, `project_id`, `baseline_id?`, `status`, `plan_version`, `created_at`, `updated_at`) + `planning_messages` (`id`, `session_id`, `role`, `content`, `kind` question/answer/note, `related_question_id?`, `created_at`). | FK `project_id`, `session_id` |
| SRS document | **New** `srs_documents`: `id`, `project_id`, `baseline_id`, `version`, `status` draft/approved/archived, `template_ref`, `created_at`, `approved_at`, `approved_by`; `srs_sections`: `id`, `document_id`, `section_key`, `order`, `content_md`, `status` CONFIRMED/PROPOSED/TBD/NOT_APPLICABLE, `edited_by_user` bool, `updated_at`; `srs_requirements`: `id`, `document_id`, `req_code` (`FR-...`), `text`, `status`, `priority`, `acceptance_criteria`, `source_requirement_id?`, `section_id`. Unique `(document_id, req_code)`. | FK `baseline_id`, `project_id`; `source_requirement_id -> requirements.id` |
| Prompt groups | **New** `prompt_groups`: `id`, `project_id`, `baseline_id`, `srs_document_id`, `group_no` 1–7, `title`, `content_md`, `version`, `status`, `edited_by_user`, `updated_at`; `prompt_group_revisions` append-only. Unique `(project_id, baseline_id, group_no, version)`. | FK `srs_document_id` |
| Build session / job | **New** `build_jobs`: `id`, `project_id`, `baseline_id`, `srs_document_id?`, `prompt_group_ids_json`, `status` (state machine §6), `plan_json`, `approved_by`, `approved_at`, `provider`, `model`, `prompt_version`, `parent_job_id?`, `created_at`, `started_at`, `finished_at`, `error_json`; `build_events`: `id`, `job_id`, `seq` (unique per job), `ts`, `phase`, `event_type`, `message`, `file_id?`, `meta_json`. | FK `project_id`, `baseline_id` |
| Generated files / versions | **New** `generated_files`: `id`, `project_id`, `job_id`, `path` (normalized relative), `current_version_id`, `deleted_at?`, unique `(project_id, path)`; `file_versions`: `id`, `file_id`, `version`, `content` (text or blob ref in storage), `sha256`, `size`, `source` (generated/user/autofix/restore), `created_at` (immutable). | FK `project_id`, `job_id` |
| Preview sessions | **New** `preview_sessions`: `id`, `project_id`, `build_id`, `status`, `internal_host`, `internal_port`, `public_path`, `container_id`, `started_at`, `stopped_at`, `expires_at`, `health_status`. | FK `project_id` |
| Test runs | **New** `test_runs`: `id`, `project_id`, `build_id`, `status`, `summary_json`, `created_at`; `test_cases`: `id`, `project_id`, `srs_requirement_id?`, `kind`, `name`, `procedure`; `test_results`: `id`, `run_id`, `test_case_id`, `verdict` PASS/FAIL/NOT_VERIFIED/SKIPPED, `evidence_ref`, `duration_ms`. | traceability chain queryable by joins |
| Provider settings | **New** `ai_provider_settings` (provider, enabled, default_model, routing_json, updated_at) and `provider_credentials` (`provider` unique, `ciphertext`, `key_id`, `last4`, `updated_at`). No plaintext key column. | — |
| Deployment records | **New** `deployment_records`: `id`, `project_id`, `build_id`, `provider`, `status`, `target`, `approved_by`, `approved_at`, `external_id`, `url`, `created_at`, `rolled_back_at`. | FK `project_id`, `build_id` |

**Traceability chain (plan §6.2)** becomes a join path, not prose:
`requests.id → requirements.id → project_baselines.id (snapshot) → srs_requirements.id → prompt_groups.id → generated_files.id/file_versions.id → test_results.id → deployment_records.id`. Every downstream row carries `project_id` and `baseline_id` so "generated from stale baseline" is detectable.

**Lifecycle:** hard delete only for draft children; approved baselines, SRS versions, prompt versions, file versions, test runs and deployments are append-only/archived. Deleting a project cascades only through explicit retention routine (Phase 1 design), not an unconditional DB cascade of audit history.

## 5. Provider-neutral LLM interface (Phase 2)

New package `backend/app/services/llm/`. Python 3.12+ `Protocol`/ABC; async methods; SDKs or `httpx.AsyncClient`; no provider calls from frontend. Current `llm_gateway.py` remains the extraction path until migrated, then delegates to the Ollama adapter.

```python
class LLMRequest(BaseModel):
    task: TaskType                  # extraction | evidence | conflict | questions | srs_section | prompt_group | architecture | scaffold | edit | refactor | autofix | summary
    system: str
    messages: list[Message]         # user/assistant turns; client text delimited as data
    model: str | None = None        # explicit override or None -> router
    temperature: float | None = None
    max_output_tokens: int | None = None
    json_schema: dict | None = None # when structured output requested
    stream: bool = False
    timeout_s: float = 120

class LLMCapabilities(BaseModel):
    streaming: bool
    native_json_schema: bool
    json_mode: bool
    max_context_tokens: int | None
    supports_tools: bool
    is_local: bool

class LLMUsage(BaseModel):
    input_tokens: int | None; output_tokens: int | None

class LLMResponse(BaseModel):
    provider: str; model: str; task: TaskType
    text: str | None; structured: dict | None
    finish_reason: str | None
    usage: LLMUsage; latency_ms: float
    provider_request_id: str | None
    structured_output_mode: Literal["json_schema","json_mode","prompt_json","none"]
    streamed: bool
    fallback_from: str | None          # set when router fell back
    raw_error: LLMError | None

class LLMProvider(ABC):
    name: str
    async def generate(self, req: LLMRequest) -> LLMResponse: ...
    async def stream(self, req: LLMRequest) -> AsyncIterator[StreamChunk]: ...
    async def generate_structured(self, req: LLMRequest, schema: type[BaseModel]) -> LLMResponse: ...
    async def health_check(self) -> ProviderHealth: ...
    async def list_models(self) -> list[ModelInfo]: ...
    def capabilities(self, model: str | None = None) -> LLMCapabilities: ...
```

Adapters: `OllamaProvider` (`/api/chat` or `/api/generate`, JSON Schema `format`, native NDJSON stream), `OpenAIProvider` (`/v1/responses` or `/v1/chat/completions` per verified docs; JSON schema if supported), `XAIProvider` (`https://api.x.ai/v1/responses` — endpoint/model support must be verified live before implementation is claimed), `GeminiProvider` (official Google Gen AI SDK). Endpoint/model specifics are **NOT TESTED** here; adapters must expose `capabilities()` and fail honestly when a feature is unsupported.

Router (`router.py`): modes `manual | automatic | local_only`; inputs = task, enabled+healthy providers, capability match, estimated input size vs context, configured task preference, budget/privacy policy; output = `(provider, model)` + reason. Policy stored in `ai_provider_settings.routing_json`. Fallback only if configured and policy allows crossing local/cloud; response records `fallback_from`; no silent relabeling. Errors classified retryable (timeouts, 429, 5xx, connection) vs non-retryable (401/403/400); bounded exponential backoff; never retry invalid keys. `usage.py` writes to existing `UsageRecord` with provider/model/task/latency/tokens/cost. Secret handling: keys encrypted at rest with a key from environment/deployment secret; API returns only `configured: bool` and `last4`; encryption is **NOT IMPLEMENTED** today and must not be claimed until Phase 2 ships it.

## 6. Build job state machine and events (Phase 5)

States (persisted in `build_jobs.status`): `QUEUED → PLANNING → WAITING_FOR_APPROVAL → GENERATING → VALIDATING → BUILDING → TESTING → READY`, with `REPAIRING` reachable from `BUILDING`/`TESTING` and looping back to `VALIDATING`/`BUILDING`/`TESTING` (bounded by `repair_rounds`, default 3); terminal `FAILED` (from any active state) and `CANCELLED` (from any non-terminal state). `WAITING_FOR_APPROVAL` only advances via `POST .../builds/approve-plan`. Every transition is validated in `builds/jobs.py` and written in the same transaction as its event.

| From | Event | To | Guard |
|---|---|---|---|
| — | `POST /builds` | QUEUED | baseline approved, SRS approved, prompt groups exist |
| QUEUED | worker claims | PLANNING | — |
| PLANNING | plan ready | WAITING_FOR_APPROVAL | implementation plan mapped to SRS IDs |
| WAITING_FOR_APPROVAL | approve-plan | GENERATING | explicit user approval recorded |
| GENERATING | tasks done | VALIDATING | — |
| VALIDATING | pass | BUILDING | lint/type/parse/dep checks pass |
| VALIDATING | syntax/type errors | REPAIRING or FAILED | repair budget |
| BUILDING | build ok | TESTING | sandbox build exit 0 |
| BUILDING | failure | REPAIRING or FAILED | repair budget |
| TESTING | all required pass | READY | traceability matrix complete; no FAIL/untested-required |
| TESTING | failures | REPAIRING or FAILED | repair budget |
| REPAIRING | patch validated | VALIDATING | patch paths safe, tests re-run |
| any active | cancel | CANCELLED | runner stopped |
| any active | unhandled error | FAILED | error persisted |

Event schema (`build_events` row and SSE payload): `{job_id, seq, ts, phase, type, message, file_id?, meta}` where `type` ∈ `state_changed | phase_progress | file_created | file_updated | file_deleted | command_started | command_output | validation_result | test_result | error | log`. `seq` is monotonic per job. `GET /api/projects/{project_id}/builds/{build_id}/events` is SSE with `Last-Event-ID` (or `?after_seq=`) replay from the DB; heartbeat comments keep proxies open; a terminal state closes the stream after final event. Persistence is in the existing DB, so restarting the process does not lose state or events.

Worker selection: for the single-node local deployment, one background worker loop in the FastAPI process (or a separate `python -m app.worker` process) that polls `build_jobs` in the DB and heartbeats `started_at`; no Redis/Celery is added in Phase 5 unless multi-instance deployment is required. Long-running work never executes in the HTTP request; `POST /builds` returns the job and the frontend subscribes to SSE. If the worker process dies, jobs in active states are marked `FAILED` with `error.type=worker_lost` on next startup unless resumable checkpoint exists. Checkpoint/resume uses `generated_files`/`file_versions` and a `checkpoint_json` column on `build_jobs`.

## 7. API contracts mapped to repository (plan §14)

Conventions: keep `/api` prefix, JSON, `Depends(get_db)`, FastAPI response models, existing error shape (`HTTPException` detail). New routers are mounted in `main.py` alongside existing `router`. **All project-scoped routes require an authorization dependency that does not exist yet (see §9 and security review).**

| Plan §14 endpoint | Implementation mapping | Exists now | Notes |
|---|---|---|---|
| `GET /api/ai/providers` | new `routers/ai.py` | No | returns enabled/configured/health/last4 only |
| `POST /api/ai/providers/{provider}/test` | same | No | rate-limited; low-cost call; never logs key |
| `GET /api/ai/providers/{provider}/models` | same | No | provider capability or config |
| `PATCH /api/ai/settings` | same | No | default provider, routing mode, per-task mapping, fallback |
| `POST/DELETE /api/ai/providers/{provider}/credentials` | same | No | encrypt at rest; delete removes ciphertext |
| `POST /api/projects` / `GET /api/projects` etc. (implied by §13) | new `routers/projects.py` | No | CRUD + archive; `Request` remains `/api/requests` |
| `POST/GET /api/projects/{project_id}/planning-sessions[/{session_id}]` | new `routers/planning.py` | No | |
| `POST .../planning-sessions/{id}/messages` | same | No | stores user/assistant messages |
| `POST .../planning-sessions/{id}/answers` | same | No | writes `questions.answer` + evidence; creates `ProposedChange` if baseline exists |
| `POST .../planning-sessions/{id}/plan` | same | No | generates/regenerates structured plan with CONFIRMED/PROPOSED/TBD labels |
| `POST .../planning-sessions/{id}/approve` | same | No | inserts new `project_baselines` row; never mutates old |
| `POST /api/projects/{project_id}/srs/generate`, `GET .../srs`, `GET/PATCH .../srs/{srs_id}`, `POST .../approve`, `POST .../export/pdf`, `GET .../traceability` | new `routers/srs.py` + `services/srs/` | No | PATCH edits only draft sections; user-edited sections flagged |
| `POST .../prompt-groups/generate`, `GET ...`, `GET/PATCH .../{group_id}`, `POST .../approve`, `POST .../regenerate`, `POST .../export/pdf` | new `routers/prompts.py` + `services/prompt_groups/` | No | exactly 7 groups; regenerate creates new version |
| `POST .../builds/plan`, `POST .../builds/approve-plan`, `POST .../builds`, `GET .../builds`, `GET .../builds/{build_id}`, `GET .../events` (SSE), `POST .../cancel`, `POST .../retry` | new `routers/builds.py` + `services/builds/` | No | `retry` creates a new job linked by `parent_job_id` or resets failed pre-generation states only |
| `GET .../files`, `GET/PATCH .../files/{file_id}`, `GET .../versions`, `POST .../restore` | new `routers/files.py` + storage module | No | PATCH writes new `file_versions` row |
| `POST .../preview/start`, `GET .../status`, `POST .../stop` | new `routers/preview.py` | No | start/stop manage isolated container only |
| `POST .../tests/run`, `GET .../tests/{run_id}` | new `routers/tests.py` | No | async job inside sandbox; results persisted |
| `POST .../export/zip`, `POST .../deploy` | new `routers/export.py` / `routers/deploy.py` | No | zip verified before returning; deploy requires approval flag + explicit confirmation |
| Existing `GET /api/requests/{id}/export` | keep | Yes | md/txt brief/questions only; do not overload for SRS/zip |

`GET /api/config` keeps returning non-secret values; extend only with non-secret flags (e.g. `auth_enabled`, `preview_enabled`).

## 8. Security boundaries (architecture view; full register in security review)

```
[Browser: BriefReady UI]  --HTTPS/JSON+SSE-->  [FastAPI process: authz, planning, documents, job control]
        |                                                 |
        | sandboxed iframe (separate origin)              | DB (SQLite/Postgres) + PROJECT_STORAGE_ROOT
        v                                                 v
[Preview reverse proxy /preview/<id>]  <--health/logs--  [Build worker] --Docker API--> [Per-build container]
                                                           (non-root, limits, no host .env, no docker.sock,
                                                            restricted egress; generated code runs ONLY here)
[LLM providers: Ollama local | OpenAI | xAI | Gemini]  <--server-side only--  [AI router; encrypted credentials]
```

Invariants:
1. Generated code executes only in the isolated runner; never in the FastAPI process, never on the host with repo cwd, never in `docker-compose` `backend`/`frontend` containers.
2. The runner mounts only `<PROJECT_STORAGE_ROOT>/<project_id>/<build_id>/workspace`; it receives no BriefReady `.env`, no provider keys, no Docker socket, no DB URL.
3. Preview is served on a separate origin/host from BriefReady's UI; BriefReady UI embeds it in a sandboxed iframe with `allow-scripts` only as required; generated app cannot read BriefReady cookies/localStorage (BriefReady currently has none, but origin separation is still required).
4. All provider calls and keys are server-side; no `NEXT_PUBLIC_*` secrets.
5. Every project-scoped route enforces ownership; until authentication exists the product must be treated as single-user local-only and not exposed to a network.
6. Generated file paths are normalized and confined to the build workspace; symlinks are rejected; deletes limited to workspace.
7. Provider credentials encrypted at rest with a key outside the DB; not implemented yet — do not claim.

## 9. Gaps between current state and target

| Gap | Current state | Impact | Phase | Exit criterion |
|---|---|---|---|---|
| No project entity / baseline versioning | `Request` only; `Brief` has `approved` flag + version int but mutable | Cannot anchor SRS/prompts/builds to an immutable baseline | 1, 3 | baseline rows append-only, tested |
| Single LLM gateway, sync, two paths | `llm_gateway.call_llm` | No OpenAI/xAI/Gemini adapters, no routing, no streaming, blocks worker threads | 2 | 4 adapters pass health/structured/stream tests where supported |
| No credential storage | env only, plaintext local `.env` | UI key setup cannot be safe | 2 | encrypted at rest, masked API, rotation/delete tested |
| No auth/authz | all `/api` open; no users table | Cannot safely expose builds/files/secrets | 1 (design), before 5 | ownership tests fail closed |
| No planning persistence | `Question` only | Plan Mode cannot resume or approve baseline | 3 | reload/restart persistence test |
| No SRS/prompt generators or PDF | md/txt brief export only | Pillar B missing | 4 | seeded projects produce complete docs with traceable TBDs |
| No codegen/jobs/SSE | synchronous endpoints only | Pillar C missing | 5 | one template builds from approved snapshot with persisted events |
| No sandbox/preview | none | Running generated code is unsafe until built | 5–6 | isolation controls verified; preview start/stop tested |
| No tests/auto-fix traceability | none | Cannot prove requirement compliance | 7 | failing fixture detected, repaired or truthfully FAILED |
| No zip/deploy | none | No delivery | 8 | zip inspected; deploy approval-gated |
| Supplied ASpark ZIP mismatch | Markdown plugin only | No reusable runtime code | 0 | user decision: proceed native or supply licensed `ASparkCoding/ASpark` |
| Official `ASparkCoding/ASpark` license | no LICENSE file, README claims MIT | Cannot legally reuse | 0 | written license clarification before any code copy |

## 10. Phase 0 exit status

- Architecture mapped to existing repository: **PASS** (this document).
- Compatibility matrix: **PASS** (`artifacts/BRIEFREADY_ASPARK_COMPATIBILITY_MATRIX.md`).
- Security and license review: **PASS** (`artifacts/BRIEFREADY_SECURITY_AND_LICENSE_REVIEW.md`).
- Runtime verification: **NOT TESTED** (audit-only; no code changed).
- Source reuse from supplied archive: **NOT IMPLEMENTED** (nothing reusable exists).
