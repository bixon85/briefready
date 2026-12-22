# BriefReady runbook

This document is the operational companion to [`README.md`](../README.md). It
covers exact commands, environment variables, verification suites, demo-data
handling and troubleshooting. Every command was exercised on Windows with Git
Bash; the equivalent macOS/Linux commands are noted where they differ.

---

## 1. One-time setup

### Install prerequisites

- Python 3.12+ (`python --version`)
- Node.js 22+ (`node --version`, `npm --version`)
- Ollama, for real AI extraction (`ollama --version`)
- Google Chrome, only for browser verification scripts
- Docker Desktop, only for the optional PostgreSQL path

### Configure the two apps

From the repository root:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

`backend/.env` and `frontend/.env.local` are intentionally git-ignored. Keep
secrets out of version control. The backend settings object reads `.env`
relative to the **current working directory**, so always start uvicorn from
`backend/`.

### Install dependencies

```bash
cd backend
python -m venv .venv
source .venv/Scripts/activate     # Windows Git Bash
# source .venv/bin/activate       # macOS / Linux
pip install -r requirements.txt
cd ..
```

```bash
cd frontend
npm install
cd ..
```

Optional NLI-based semantic support (not used in the verified run):

```bash
cd backend
pip install -r requirements-nli.txt
python -m spacy download en_core_web_sm
```

Without these packages the deterministic segmenter and deterministic semantic
support are used, and the engine is labelled accordingly.

---

## 2. Running the application

### Terminal A — Ollama (recommended)

```bash
ollama serve
```

### Terminal B — pull the model once

```bash
ollama pull qwen3.5:4b
```

### Terminal C — backend

```bash
cd backend
source .venv/Scripts/activate     # Windows Git Bash
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### Terminal D — frontend

```bash
cd frontend
npm run dev
```

### Health checks

```bash
curl http://127.0.0.1:8000/api/health
curl http://127.0.0.1:8000/
```

Open:

- App: <http://127.0.0.1:3000>
- API docs: <http://127.0.0.1:8000/docs>

If you see `engine: deterministic` in an analysis response, Ollama was not
reachable. Start `ollama serve` and re-run the analysis; no data is lost.

### Production-style frontend

```bash
cd frontend
npm run build
npm run start        # serves the built app on port 3000
```

---

## 3. Environment reference

### `backend/.env`

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | `sqlite:///./briefready.db` | Relative path resolves from `backend/`. PostgreSQL example: `postgresql+psycopg://postgres:password@localhost:5432/briefready`. |
| `LLM_PROVIDER` | `ollama` | Set `openai` for an OpenAI-compatible hosted endpoint. |
| `LLM_BASE_URL` | `http://127.0.0.1:11434` | Ollama default port. |
| `LLM_API_KEY` | `ollama` | Placeholder for local Ollama. |
| `LLM_MODEL` | `qwen3.5:4b` | Must be pulled into Ollama first. |
| `MODEL_NAME` | `deterministic-v1` | Stored with analysis/feedback. |
| `MODEL_VERSION` | `1.0.0` | Stored with analysis/feedback. |
| `PROMPT_VERSION` | `v2` | Stored with analysis/feedback. |
| `MAX_INPUT_CHARS` | `8000` | Intake limit. |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated. |
| `NLI_ENABLED` | `true` | Uses cross-encoder when installed; otherwise labelled deterministic fallback. |
| `NLI_MODEL` | `cross-encoder/nli-deberta-v3-xsmall` | Optional model. |
| `NLI_REVISION` | pinned commit | Keeps NLI results reproducible. |
| `NLI_ENTAILMENT_THRESHOLD` | `0.35` | Support classification threshold. |
| `NLI_CONTRADICTION_THRESHOLD` | `0.8` | Contradiction classification threshold. |
| `PRICING_FILE` | `evaluations/datasets/model_pricing.json` | Used by cost reports. |
| `BRIEFREADY_SECRET_KEY` | local key file | Fernet key for Studio provider credentials; when unset, generated at `backend/.briefready_secret_key` (git-ignored). |
| `GENERATED_PROJECTS_DIR` | `backend/.generated_projects` | Generated app files (git-ignored). |
| `EXPORTS_DIR` | `backend/.exports` | Verified ZIP exports (git-ignored). |
| `OPENAI_BASE_URL` / `OPENAI_API_KEY` | OpenAI default / empty | Optional OpenAI provider. |
| `XAI_BASE_URL` / `XAI_API_KEY` | xAI default / empty | Optional xAI/Grok provider. |
| `GEMINI_BASE_URL` / `GEMINI_API_KEY` | Gemini default / empty | Optional Google Gemini provider. |
| `PREVIEW_TIMEOUT_SECONDS` | `20` | Preview health timeout. |
| `BUILD_TIMEOUT_SECONDS` | `120` | Generated build/test timeout. |
| `AUTO_FIX_MAX_CYCLES` | `3` | Bounded repair loop limit. |
| `DEPLOY_TARGET_URL` | empty | Optional deployment target; unset means deployment returns `BLOCKED`. |

### `frontend/.env.local`

| Variable | Default | Notes |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Must match the backend origin. |

### Docker Compose override

`docker-compose.yml` sets `DATABASE_URL` to PostgreSQL and mounts
`backend/.env` as `env_file`, so that file must exist before running
`docker compose up --build`. This path was not verified in the QA run.

---

## 4. Using the UI end to end

1. **Create a request** — paste a client message into intake and submit. The original text is stored byte-for-byte.
2. **Review requirements** — the Requirements tab shows status badges (Confirmed / Unclear / Missing) and exact source quotes. Click a card to see its evidence and linked findings.
3. **Inspect findings** — the Findings tab groups ambiguity, missing decisions, conflicts, dependencies, acceptance criteria and risk radar. Each finding explains what, why, impact and the question to ask.
4. **Ask BriefReady** — ask a question about the current project; answers cite source quotes and label inferences.
5. **Open Brief Studio** — review the generated brief. Edit sections directly; autosave persists them.
6. **Check the deliverables checklist** — only Confirmed requirements appear.
7. **Approve** — approval is recorded in the audit trail.
8. **Propose a change** — add a modification request; it is stored verbatim without touching the approved brief. Review it from the Changes tab.
9. **Scope Ledger** — the Changes tab timeline shows baseline, brief versions, approvals, proposed changes and review notes. Changes not applied to the brief are labelled as such.
10. **Export** — copy or download Markdown / text. Manual edits survive export.

### Project Studio (`/studio`)

Open <http://127.0.0.1:3000/studio> (also linked in the sidebar as **Project Studio**). Pick a project in the left sidebar; projects are created lazily from analysed requests.

1. **Plan Mode** — create a session, answer the open questions, generate the plan and approve the baseline. Plan items are tagged `CLIENT_CONFIRMED`, `TEAM_PROPOSED` or `TBD`. Approval freezes a new baseline version.
2. **SRS Studio** — generate the 29-section SRS from the approved baseline, check validation and TBDs, edit blocks if needed, approve (approved versions are immutable) and export the PDF.
3. **Prompt Studio** — generate exactly seven versioned master development prompts, review/edit Group 1–7, approve, regenerate (new version) and export PDF.
4. **App Builder** — click **Plan build**, then **Approve plan**, then **Start build**. When status is `READY`, use the three panels:
   - Left: plan/requirement map, persisted build events, **Export ZIP**, deployment approval controls.
   - Middle: **Start preview** / **Stop preview** (iframe), **Run tests** (automated + `NOT_AUTOMATED` manual cases).
   - Right: code tree, editor, **Save file**, version chips to restore.
5. **AI Providers** — configure Ollama / OpenAI / xAI / Gemini, run **Test connection**, **Test structured**, **Test streaming**, list models, save/delete keys (masked) and set routing (`manual`, `automatic`, `local_only`).
6. **Test Reports** — inspect previous test runs, requirement traceability and raw test output.

---

## 5. Verification suites

Run backend checks from `backend/` and browser checks from `frontend/`.

### Backend

```bash
cd backend
pytest -v                                       # 78 passed (incl. Studio integration)
python -m tests.run_cases                        # 16 labelled cases
python -m evaluations.run_evaluation --all
python -m evaluations.deepeval.run_metrics
python -m evaluations.benchmark_models --mode deterministic
```

### Frontend

```bash
cd frontend
npm run lint                                     # tsc --noEmit
npm run build                                    # production build
```

### Browser (both servers must be running)

```bash
cd frontend
node ../frontend_checks/complete_interaction_audit.mjs               # 42/42
node ../frontend_checks/full_screen_visual_and_interaction_audit.mjs # 50/50
node ../frontend_checks/pdf_feature_browser_check.mjs                # 15/15
node scripts/studio_browser_verification.mjs                         # 19/19 Studio flow
```

The Studio script needs both servers running and uses Google Chrome. It writes
`artifacts/studio_browser_verification.json`, screenshots `artifacts/studio_*.png`,
`artifacts/studio_srs_verification.pdf` and `artifacts/studio_generated_project_verification.zip`.
It targets project `2f895559243449d4bc90624ad5a91ced` by default; override with
`STUDIO_PROJECT_ID=… STUDIO_BASE_URL=… STUDIO_API_URL=…`.

Provider probes (Ollama must be running):

```bash
curl -s -X POST http://127.0.0.1:8000/api/ai/providers/ollama/test \
  -H "Content-Type: application/json" -d '{"mode":"health"}'
curl -s -X POST http://127.0.0.1:8000/api/ai/providers/ollama/test \
  -H "Content-Type: application/json" -d '{"mode":"structured"}'
curl -s -X POST http://127.0.0.1:8000/api/ai/providers/ollama/test \
  -H "Content-Type: application/json" -d '{"mode":"stream"}'
```

### Live backend feature checks

```bash
cd ..
python artifacts/verify_pdf_features.py                              # 27/27
```

### Seeded 10-case verification

```bash
# From the repo root, backend running with Ollama available
python scripts/seed_demo_data.py --run-id MYRUN
python scripts/run_full_verification.py --run-id MYRUN
cd frontend
node ../frontend_checks/verification_browser_capture.mjs MYRUN        # 58/58
cd ..
python scripts/cleanup_demo_data.py --run-id MYRUN
```

Expected results for this suite are human-authored in
`backend/tests/fixtures/expected_results.json`, separate from application data.
The seed script writes `artifacts/seed_manifest_<run-id>.json`; cleanup deletes
only records in that manifest with the `BR-VERIFY-<run-id>` prefix.

The recorded verification run `20261221T195059` is deliberately retained in the
local DB. To remove only that run:

```bash
python scripts/cleanup_demo_data.py --run-id 20261221T195059
```

### Final report

```bash
# From frontend/ so Playwright resolves
cd frontend
cp ../scripts/generate_pdf_report.mjs _pdfgen.mjs
node _pdfgen.mjs
rm -f _pdfgen.mjs
```

Output: `artifacts/BriefReady_Complete_Feature_Verification.pdf`.

---

## 6. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `analysis.engine` is `deterministic` | Ollama not reachable or model not pulled | Run `ollama serve`, then `ollama pull qwen3.5:4b`; re-run analysis. |
| Backend cannot find `.env` values | uvicorn started from repo root | Start from `backend/` (`cd backend && python -m uvicorn app.main:app …`). |
| Frontend shows network errors | `NEXT_PUBLIC_API_URL` mismatch or backend down | Check `frontend/.env.local`, restart `npm run dev`, confirm `/api/health`. |
| CORS error in browser | Origin not allow-listed | Add the origin to `CORS_ORIGINS` in `backend/.env` and restart backend. |
| `npm run lint` fails on a fresh checkout | Dependencies not installed | Run `npm install` in `frontend/`. |
| Browser script cannot find Playwright | Script run from wrong directory | Run browser scripts from `frontend/` using `../frontend_checks/…`. |
| Browser script cannot launch Chrome | Chrome not installed | Install Google Chrome; scripts use the `chrome` channel. |
| `429 Analysis rate limit exceeded` | More than 100 analyses/minute from one IP | Wait a minute or reduce parallel verification runs. |
| SQLite DB looks empty | Wrong working directory | Default DB is `backend/briefready.db`; confirm `DATABASE_URL`. |
| Docker path fails | Docker daemon not running or `backend/.env` missing | Start Docker Desktop and create `backend/.env`. Docker path is unverified; use SQLite instead. |
| NLI model download fails | Optional dependency/model unavailable | Continue with deterministic support; install `requirements-nli.txt` only when needed. |
| Studio build cannot start | Baseline or approved SRS missing | Approve a baseline in Plan Mode and an SRS in SRS Studio; then **Plan build** → **Approve plan** → **Start build**. |
| Studio build fails with `EPERM` on `.next/trace` | Default `.next` locked by a running Next server | Build to an alternate dir: `NEXT_DIST_DIR=.next-studio2 npm run build`, then start with the same variable. |
| Provider test returns `rate limited` | Too many probe calls in a short window | Wait briefly and retry; probes are rate-limited. |
| Provider structured/stream test is empty on a reasoning model | Token budget consumed by model thinking | Probe budgets are 400 (structured) / 256 (stream) tokens; avoid lowering them for `qwen3.5:4b`. |
| Preview iframe is blank | Preview not healthy or wrong build | Check `GET /api/projects/{id}/preview/status`, restart preview, confirm the build is `READY`. |
| Studio shows "Provider is not configured" | No key saved for that provider | Add a key in AI Providers or set the provider env variable; Ollama needs no key. |
| Studio PDF/ZIP downloads fail | Exports directory not writable | Check `EXPORTS_DIR` / `backend/.exports` permissions. |

---

## 7. Safety notes

- Never commit `backend/.env`, `frontend/.env.local`, `.venv/`, `node_modules/`, `*.db` or generated screenshots caches. They are git-ignored.
- Third-party research clones under `references/` are git-ignored; only attribution notes are tracked.
- Cleanup scripts require an explicit run ID or manifest and refuse records without the seed prefix.
- Verification seeds call the real analysis API with real Ollama output. They are not mocked.
