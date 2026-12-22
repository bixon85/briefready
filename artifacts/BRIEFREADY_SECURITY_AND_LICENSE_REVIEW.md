# BriefReady — Security and License Review (Phase 0, Agent ARCH-PLAN)

## Audit metadata

| Field | Value |
|---|---|
| Date/time | 2026-12-22 16:06–16:35 IST |
| Git commit/hash | BriefReady `b561f4ef0f4bffd157794ed7c491f6457d00aba5` (observed; no commit created). Supplied archive embedded repo: `3f538742534f317eaf704c696a0073c0c2d869c0` (`a-lottes/aSPARK` v0.20.0). |
| Environment and versions | Windows 11 Home Single Language; Git Bash; Python 3.13.14; Node v22.23.4; npm 10.9.9; git 2.55.0.windows.3. No `pnpm` / `claude` CLI available. |
| Files inspected | Archive: `_aspark_audit_arch/prompt to proj/aspark/{LICENSE,README.md,ROADMAP.md,agent.yaml,.claude-plugin/plugin.json,.git/config,skills/*,templates/*,agents/*,standards/anti-generosity.md,lenses/security.md,tools/README.md}`; ZIP entry census (402 entries). BriefReady: `.gitignore`, `backend/.env.example`, `backend/.env` (key names and non-secret values only), `backend/Dockerfile`, `backend/requirements.txt`, `backend/app/{main,config,database,models}.py`, `backend/app/api/routes.py`, `backend/app/services/{llm_gateway,input_guard,extractor}.py`, `frontend/package.json`, `frontend/lib/api.ts`, `docker-compose.yml`, `docs/THIRD_PARTY_COMPONENTS.md`, root license check (`ls LICENSE* COPYING*`). Remote read-only: GitHub API `repos/a-lottes/aSPARK`, `repos/ASparkCoding/ASpark`, its `/contents`, `/git/trees/main?recursive=1`, `/contents/apps/web/lib`, raw `README.md` and `package.json`. |
| Files changed | Only `artifacts/BRIEFREADY_ASPARK_COMPATIBILITY_MATRIX.md`, `artifacts/BRIEFREADY_FINAL_ARCHITECTURE.md`, `artifacts/BRIEFREADY_SECURITY_AND_LICENSE_REVIEW.md`. No source/config touched. |
| Exact test commands | **None.** No test, scanner (`npm audit`, `pip-audit`, `bandit`, `semgrep`), provider probe, DB connection, or binary was executed. |
| Test totals | **NOT TESTED** (0 executed). |
| Actual model/provider used | **NONE.** Configured only: `LLM_PROVIDER=ollama`, `LLM_MODEL=qwen3.5:4b`, `LLM_BASE_URL=http://127.0.0.1:11434`; `LLM_API_KEY` non-empty (not printed). |
| Actual database used | **NONE.** Configured `DATABASE_URL=sqlite:///./briefready.db`; PostgreSQL 16 in `docker-compose.yml`. |
| Evidence paths | `_aspark_audit_arch/prompt to proj/aspark/LICENSE`, `prompt to proj.zip` (SHA-256 `45782a11515fa190dbf6de1ee167632929c932ac44b4e7f40d5d403af097625f`), `artifacts/BRIEFREADY_ASPARK_COMPATIBILITY_MATRIX.md`, `artifacts/BRIEFREADY_ASPARK_SOURCE_AUDIT.md`, `docs/THIRD_PARTY_COMPONENTS.md`. |
| Failures and fixes | No tool failure. Findings: archive identity mismatch (FAIL); official `ASparkCoding/ASpark` has no LICENSE file despite README MIT claim (FAIL); BriefReady has no root LICENSE file (NOTED). No fixes applied — audit-only. |
| Limitations | Only static inspection. No runtime exploit testing, no dependency CVE scan, no `.docx` handbook parsing, no license scan of official `ASparkCoding/ASpark` dependency lockfile (not supplied), no inspection of companion plugins `aspark-guard` / `aspark-graph`. |

## 1. Bottom line

| Question | Verdict |
|---|---|
| Is the supplied ZIP the ASpark referenced by the master plan? | **FAIL** — it is `a-lottes/aSPARK` v0.20.0, a Markdown-only Claude Code plugin, not `ASparkCoding/ASpark`. |
| Is the supplied archive MIT licensed? | **PASS** — `LICENSE` in archive is MIT, "Copyright (c) 2026 Andreas Lottes"; GitHub API for `a-lottes/aSPARK` reports `MIT`. |
| Was any ASpark code copied into BriefReady? | **NO** — 0 source files reused; nothing to attribute beyond this review. |
| Is the official `ASparkCoding/ASpark` safe to reuse? | **FAIL / HOLD** — no `LICENSE` or `COPYING` file exists at repo root; GitHub API `license` is `null`; root `package.json` has no `license` field; README claims MIT with a link to a missing `LICENSE`. Do not copy until the author provides an explicit license. |
| Is BriefReady currently secure for multi-user or network exposure? | **FAIL / NOT IMPLEMENTED** — no authentication or authorization anywhere; generated-code execution and preview do not exist yet. Treat as single-user local tool. |
| Are provider credentials encrypted at rest? | **NOT IMPLEMENTED** — no encryption code exists in `backend/app` (grep for cryptography/fernet/encrypt/decrypt/kms/vault returns only a requirement-text keyword regex in `extractor.py`). Local `.env` stores `LLM_API_KEY` in plaintext. **Do not claim encryption.** |
| Overall | License review **PASS** for archive (MIT), **FAIL** for official reference repo; security review **PARTIAL** (existing local-only product has known gaps; future features must close them before exposure). |

## 2. Repository identity and license verification

### 2.1 Supplied archive — `a-lottes/aSPARK` v0.20.0

- ZIP: 402 entries, 17,306,114 bytes uncompressed; 0 absolute paths, 0 `..` segments, 0 symlink entries. Top directory `prompt to proj/aspark/` plus empty `prompt to proj/-p/`.
- File census of non-`.git` files (286): 268 `.md`, 5 `.yml`, 5 `.json`, 4 `.png`, 1 `.yaml`, 1 `.gitignore`, 1 `.docx`, 1 `LICENSE`. **No** `.py`, `.ts`, `.tsx`, `.js`, `.sql`, `.sh`, `package.json`, lockfile or `requirements.txt`. Nothing executable was run.
- `.claude-plugin/plugin.json`: `"name": "aspark"`, `"version": "0.20.0"`, author Andreas Lottes.
- Embedded `.git`: HEAD `3f538742534f317eaf704c696a0073c0c2d869c0` (2026-11-18, "Merge pull request #135 from a-lottes/release/v0.20.0"), remote `https://github.com/a-lottes/aspark.git`.
- `LICENSE` verbatim: MIT License, `Copyright (c) 2026 Andreas Lottes`, standard MIT permission/notice/AS-IS text. `README.md:205-207`: "## License — [MIT](LICENSE) © 2026 Andreas Lottes".
- GitHub API `https://api.github.com/repos/a-lottes/aSPARK`: `full_name: a-lottes/aSPARK`, `license.spdx_id: MIT`, `default_branch: main`, `language: null`, 26 stars, last push 2026-11-18. Matches archive.
- **Obligation if anything is later copied from it:** include the MIT copyright notice and permission notice in the copied/modified files or a NOTICE file. The plan's seven prompt groups and SRS structure are authored for BriefReady, not copied from this archive, so no notice is currently required. If any prose from `templates/*.md`, `skills/*`, `lenses/*` or `standards/*` is later copied, add the MIT notice and attribution.
- The `.docx` handbook (`docs/aSPARK_Enterprise_Architecture_Handbook.docx`) is part of the same MIT repository but was not parsed or reused.

### 2.2 Official reference — `ASparkCoding/ASpark`

- GitHub API `repos/ASparkCoding/ASpark`: `full_name: ASparkCoding/ASpark`, `fork: false`, `language: TypeScript`, `default_branch: main`, `size: 4671`, 3 stars, created 2026-03-17, last push 2026-04-01, `license: null`.
- Root contents listing contains `.claude`, `.gitignore`, `README.md`, `apps`, `aspark-app-icon.svg`, `aspark-logo-horizontal.svg`, `docs`, `package.json`, `packages`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `scripts`, `supabase`, `turbo.json`, `ui-designs`. **No `LICENSE`, no `COPYING`.**
- `README.md` License section: "This project is licensed under the [MIT License](LICENSE)." — the linked file is absent from the tree.
- Root `package.json`: `{"name":"ai-app-platform","private":true,...}` — **no `license` field**.
- Tree confirms the plan's expected structure: `apps/web/lib/{llm,code-gen,preview,build,templates,db,prompts,agents,automations,...}`, `packages/shared-types`, `packages/generated-app-template`, `supabase/migrations/000_seed_user.sql`, `001_init_users.sql`, `002_projects.sql`, `scripts/run-migration.js`, `scripts/run-migrations.mjs`.
- **Legal conclusion:** under default copyright law, absence of a license file means no grant of rights, regardless of the README sentence. Treat `ASparkCoding/ASpark` as **all rights reserved / unlicensed** until the author adds a `LICENSE` file or gives written permission. It was **not** downloaded, executed, or copied. If the user wants this codebase as the source, the action is to ask the maintainers to add the MIT `LICENSE` file (or obtain written confirmation), then re-run a source audit.
- If it is later licensed MIT, note the README's model table lists third-party providers/models (GPT-5.3 Codex, Kimi K2.5, Doubao Flash, DeepSeek) and the stack uses Vercel AI SDK, Supabase, Monaco Editor, shadcn/ui, Radix UI, Zustand, Next.js, Turborepo — each is separately licensed and none is relicensed by ASpark's MIT. Their licenses must be checked from the lockfile at that time.

### 2.3 BriefReady's own licensing state

- No `LICENSE` or `COPYING` at repository root (`ls LICENSE* COPYING*` → not found). If BriefReady will be distributed externally, a product license decision is required; this review does not change it.
- `docs/THIRD_PARTY_COMPONENTS.md` records existing third-party decisions: Ambiguity-Compiler (MIT, taxonomy re-implemented with attribution header in `backend/app/services/ambiguity_taxonomy.py`), req-check (Apache-2.0, design reference only), promptfoo (MIT, external CLI), deepeval (Apache-2.0, optional evaluator), sentence-transformers (Apache-2.0, not integrated), LangGraph (MIT, excluded). `references/` holds shallow clones and is gitignored.
- BriefReady dependencies retain their own licenses: backend `requirements.txt` (FastAPI, uvicorn, SQLAlchemy, Pydantic, pydantic-settings, httpx, python-multipart, pytest, psycopg, Alembic, psutil, spaCy) and frontend `package.json` (Next.js, React, TipTap, lucide-react, Tailwind, Playwright dev). Individual license texts were **NOT audited** in this pass; `docs/THIRD_PARTY_COMPONENTS.md` does not enumerate them. Before distribution, generate an SBOM/license list (`pip-licenses`, `license-checker`) — NOT TESTED.
- New dependencies planned (provider SDKs: OpenAI, xAI, Google Gen AI; PDF renderer; Monaco) must be license-checked when added; no new dependency was installed in Phase 0.

### 2.4 License risk register

| ID | Item | Finding | Severity | Required action |
|---|---|---|---|---|
| LIC-1 | Supplied ZIP identity | `a-lottes/aSPARK` (MIT plugin), not the generator in the plan | High (planning) | Decide: proceed native or obtain correct ZIP |
| LIC-2 | `ASparkCoding/ASpark` license | No LICENSE file; README claims MIT; API `license: null` | High | Do not copy code; request LICENSE from maintainers |
| LIC-3 | Archive MIT notice | Present and valid | Low | If any Markdown prose copied, retain copyright + permission notice |
| LIC-4 | Archive companion plugins (`aspark-guard`, `aspark-graph`) | Referenced in `tools/README.md`; not in archive | Low | Separate installs; not used; check licenses only if adopted |
| LIC-5 | BriefReady root license | No LICENSE file | Medium (business) | Product owner to choose a license before external distribution |
| LIC-6 | Dependency licenses (backend/frontend) | Not enumerated; only research repos documented | Medium | Run license inventory before release; keep `docs/THIRD_PARTY_COMPONENTS.md` current |
| LIC-7 | Generated app templates/dependencies | None exist yet | Medium (future) | Pin template deps and record their licenses; generated projects must not copy BriefReady secrets or proprietary code |

## 3. Current security posture of BriefReady (static review)

| Control area | Evidence | Status |
|---|---|---|
| Authentication | No login, session, token, user table or auth dependency in `backend/app` or `frontend/` | **NOT IMPLEMENTED** |
| Authorization / ownership | Every `/api/requests/{id}/*` route calls `_get_request()` (404 only); no ownership concept | **NOT IMPLEMENTED** |
| Transport / CORS | `main.py`: `CORSMiddleware` with explicit origins from `CORS_ORIGINS` (`http://localhost:3000,http://127.0.0.1:3000`), `allow_credentials=True`, `allow_methods=["*"]`, `allow_headers=["*"]`. No HTTPS/TLS termination, no HSTS/CSP headers in app | PARTIAL (local dev acceptable) |
| Rate limiting | `main.py`: in-memory 100/min/IP deque, only for paths ending `/analyze` POST; resets on restart; not shared across workers | PARTIAL |
| Secret storage | `backend/.env` is gitignored and untracked (`git ls-files` shows only `.env.example`/frontend `.env.example`). `LLM_API_KEY` stored plaintext in `.env`. No encryption at rest. `GET /api/config` returns only `llm_provider`, `llm_model`, `max_input_chars`, `prompt_version`, `model_version`, `database` | PARTIAL — **encryption NOT IMPLEMENTED, do not claim** |
| Secret logging | `llm_gateway.py` logs metadata via `_log_metadata` (provider/model/outcome/tokens/latency); header built inline from `settings.llm_api_key`; no request header logging found | PASS (static) |
| Prompt injection | `input_guard.py` regex rules + same-length sentence masking; `SYSTEM_PROMPT` wraps client text in `<client_message>` as untrusted data; `assumption_firewall.py` + `evidence.py` verify quotes; `POST /requests/{id}/ask` grounded | PARTIAL — regex masking is not a complete defense; model output is re-validated against source quotes, which is the primary control |
| SQL injection | SQLAlchemy ORM queries with bound parameters; no raw SQL found in `routes.py` | PASS (static) |
| Hard deletes | `DELETE /api/requests/{id}` deletes the request and cascades all children (`ondelete="CASCADE"`, `cascade="all, delete-orphan"`); audit history is lost with it | RISK for future traceability |
| Container hardening | `backend/Dockerfile`: `python:3.12-slim`, no `USER` directive → runs as **root**; installs deps as root; compose `db` publishes 5432 on host and uses literal password `password` (dev-only) | PARTIAL (dev only) |
| Dependency pinning | `requirements.txt` uses lower bounds (`>=`), no hash lock; frontend has `package-lock.json` but `package.json` uses caret ranges; no `npm audit`/`pip-audit` run | NOT TESTED |
| Generated-code execution / preview | Feature does not exist; no sandbox, runner, container manager, or preview proxy in repo | NOT IMPLEMENTED (no current exposure; controls required before Phase 5) |
| File storage / path handling | No project file storage exists | NOT IMPLEMENTED |

## 4. Concrete security risks and required controls

### 4.1 Generated-code execution (Phase 5+)

Generated code and generated dependencies are untrusted input controlled by an LLM and indirectly by client text (prompt injection).

| Risk | Why it matters here | Required control |
|---|---|---|
| Running generated code in FastAPI/host | A generated `postinstall`, test, or build script can read `backend/.env`, `briefready.db`, or any host file | Never execute generated code in the API process or on the host. Run only in a per-build container from a pinned image with non-root user, read-only root FS where possible, workspace-only mount, `--cap-drop ALL`, `--security-opt no-new-privileges`, CPU/memory/PID/disk quotas, wall-clock timeout |
| Docker socket / host escape | Mounting `/var/run/docker.sock` into any generated container gives root-equivalent host control | Never mount the Docker socket, host home, repo root, or `.env` into generated containers. If Docker API is used, only the trusted worker talks to it |
| Network exfiltration / lateral movement | Generated server could scan LAN, hit cloud metadata (`169.254.169.254`), or call other projects' previews | Default-deny egress; allowlist package registry during install only; no access to host services, DB, or other project networks; block link-local/metadata IPs |
| Malicious dependency install | Typosquatting / install scripts run during `npm install`/`pip install` | Install inside sandbox only, with `--ignore-scripts` where the ecosystem allows and explicit approval for scripts; record lockfile; never run install in BriefReady image |
| Prompt injection → unsafe code | Client text can instruct the model to add backdoors, exfiltrate env vars, or weaken tests | Approved baseline as fence; system prompt treats client text as data; output validated (paths, manifests, no secrets); tests run from approved SRS; human approval before build; never auto-deploy |
| Unbounded auto-fix | Repeated repair loops can mask failures or burn cost | Default max 3 rounds; stop on repeated identical failure; preserve last good version; never mark READY without passing tests |
| Log/artifact leakage | Build logs can contain secrets or PII from generated code or env | Redact tokens/keys/PII before storing/streaming; never inject provider keys into sandbox; size-cap logs |

### 4.2 Secrets and provider credentials (Phase 2)

| Risk | Current state | Required control |
|---|---|---|
| Plaintext API keys in DB | No DB credential storage exists; local `.env` is plaintext | Encrypt at rest (e.g. AES-GCM/Fernet-class with authenticated encryption) using a key from environment/deployment secret, not in DB; store `key_id` for rotation |
| Key leakage to frontend/logs | Today `/api/config` excludes secrets and frontend never receives keys; `NEXT_PUBLIC_*` not used for secrets | Keep all provider calls server-side; API returns `configured`/`last4` only; never return full key after save; redact headers/SDK objects in logs; no keys in error messages or `usage_records` |
| Key in generated projects or ZIP | Not applicable yet | Export filter must exclude `.env`, keys, credentials; generated `.env.example` placeholders only |
| Unauthenticated credential endpoints | Not implemented | Restrict credential management to authenticated admin/owner; rate-limit `/providers/{p}/test`; validate key with low-cost request, not logging it |
| SSRF via configurable `LLM_BASE_URL` | Env-controlled today (trusted operator) | If base URL becomes user-editable, restrict schemes/hosts and block link-local/metadata/loopback (except explicit Ollama local mode) |
| False encryption claim | No encryption code exists | Do not expose key-entry UI that says "encrypted" until Phase 2 encryption + tests exist |

### 4.3 Path traversal and file handling (Phase 5+)

| Risk | Required control |
|---|---|
| LLM outputs `../../etc/passwd`, absolute paths, Windows drive letters (`C:\`), UNC (`\\server\share`), or backslash variants | Parse to POSIX relative paths; reject absolute, drive-prefixed, UNC, `..` segments, NUL bytes; normalize with `posixpath.normpath`; resolve against workspace root and require `resolved.is_relative_to(workspace_root)` |
| Symlink escape (generated repo contains symlink pointing outside) | Reject symlinks in workspace; open files with `O_NOFOLLOW` where available; re-check containment on every write/read/delete |
| Overwriting BriefReady source or other projects | Storage root outside repository; per-project/per-build directory; workspace derived from DB IDs only, never from model text |
| File delete abuse | Delete only paths inside current workspace; record deletions as file versions/soft delete; never `rmtree` on user-provided path |
| ZIP export/import zip-slip or zip-bomb | Build ZIP from DB file list, not from filesystem walk; exclude `.env`, `node_modules`, `.git`, secrets; cap file count/size; on any future import validate entry names and decompressed size |
| Case-insensitive / reserved Windows names (`CON`, `NUL`, trailing dots) | Normalize and reject reserved names when host is Windows |
| Concurrent overwrite of user edits | Optimistic version check (`current_version_id`) on PATCH; merge diffs; keep immutable versions for rollback |

### 4.4 Preview isolation (Phase 6)

| Risk | Required control |
|---|---|
| Same-origin XSS reaching BriefReady API | Serve preview on a distinct origin (separate hostname/port) or at minimum a dedicated reverse-proxy origin; never serve generated HTML under BriefReady's origin; embed in `<iframe sandbox="allow-scripts allow-forms allow-same-origin?">` — omit `allow-same-origin` unless required and understood, never combine `allow-scripts` + `allow-same-origin` with BriefReady cookies |
| Cross-project access | Per-project container network, unique preview token/path, proxy checks project ownership before forwarding, no direct host port publication |
| Resource abuse / persistence | Auto-stop on expiry and on cancel; kill container + child processes; cleanup policy for containers/volumes/images |
| HMR/dev server binding | Bind inside container network only; reverse proxy is the only ingress; health-check before showing preview; stream logs with redaction |
| Preview authz | Preview URL/token must be unguessable and scoped to the owner session; never rely on obscurity alone |

### 4.5 API authorization (Phase 1 design; enforced before Phase 5 exposure)

| Risk | Current state | Required control |
|---|---|---|
| Anyone can read/modify/delete any request | All 40 `/api` routes open; no auth | Introduce authentication (session/token) and an `owner_id` on `projects`/`requests`; centralized dependency `require_project_access(project_id)`; default-deny |
| IDOR on new resources | New routes planned for files/builds/previews/tests/deploys | Every route scoped under `/api/projects/{project_id}/...` must verify ownership of `project_id` and that child IDs belong to it; return 404 (not 403) to avoid existence leaks where appropriate |
| Unapproved deploy / build | No deploy exists | Deploy requires explicit approval record (`approved_by`, `approved_at`) and separate confirmation; never auto-deploy |
| Unauthorized baseline mutation | Baselines append-only design | No UPDATE/DELETE route on approved baselines; enforce in service layer and tests |
| Rate limiting / abuse | Only `/analyze` limited, in-memory | Extend to provider tests, generation, builds, preview, export; persistent/shared limiter if multi-worker |
| CORS | Explicit origins, credentials allowed | Keep explicit origins; do not set `*` with credentials; update when preview origin is added |

### 4.6 Other current findings

- **Audit history destruction:** `DELETE /api/requests/{id}` hard-deletes cascaded rows including `audits`. Plan §13 requires soft delete/archive where traceability matters; change in Phase 1/3 for projects that reach baseline.
- **Root container:** backend image runs as root; set non-root `USER` before production deployment (Phase 8 production readiness).
- **Dev credentials in compose:** `POSTGRES_PASSWORD: password` and published `5432:5432` are acceptable only for local dev; production compose/env must not reuse them.
- **Unpinned Python deps:** add constraints/lock and run `pip-audit` before release (NOT TESTED).
- **aSPARK security lens as reference:** `lenses/security.md` (HTTPS/HSTS/CSP, cookie flags, auth lifecycle, object-level authz, supply chain, PII) and `standards/anti-generosity.md` (binary PASS/FAIL, `⚠ not-verified-live` instead of partial pass) are useful checklists. They are prompt instructions only — no code enforces them — so any adoption must be enforced in BriefReady code/tests (e.g. test verdict schema only allows `PASS|FAIL|NOT_VERIFIED|SKIPPED`).

## 5. Status summary

| Area | Status |
|---|---|
| Supplied ZIP identity check | **FAIL** (wrong project vs plan) |
| Supplied ZIP license verification (MIT) | **PASS** |
| Official `ASparkCoding/ASpark` license verification | **FAIL** (no LICENSE file; README claim unverified) |
| Reuse of ASpark code | **NOT IMPLEMENTED / NONE** (nothing copied; nothing executable in archive) |
| BriefReady auth/authz | **NOT IMPLEMENTED** |
| BriefReady secret encryption | **NOT IMPLEMENTED** (must not be claimed) |
| BriefReady prompt-injection controls | **PARTIAL** (regex mask + quote grounding + firewall) |
| Generated-code sandbox | **NOT IMPLEMENTED** (design controls specified above) |
| Preview isolation | **NOT IMPLEMENTED** (design controls specified above) |
| Dependency license/CVE scan | **NOT TESTED** |
| Runtime security testing | **NOT TESTED** |
