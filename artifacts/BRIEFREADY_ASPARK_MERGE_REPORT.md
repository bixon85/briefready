# BriefReady × ASpark — Real Source Audit & Merge Report

**Date:** 2026-12-23
**Host product:** BriefReady (`D:\tmp\New folder\wecodecoders`)
**Donor:** ASpark monorepo (`D:\tmp\New folder\ASpark`)
**Principle:** AI proposes. Evidence validates. Humans approve.

## 1. Correction to the previous audit

The earlier `BRIEFREADY_ASPARK_SOURCE_AUDIT.md` audited a supplied archive named
`prompt to proj.zip`, which contained **`a-lottes/aSPARK` v0.20.0** — a Markdown-only
Claude Code plugin with no runtime code. It concluded that no ASpark engine code could be reused.

That conclusion applied to the archive, not to ASpark. The **real ASpark monorepo**
(Next.js 14 + Turborepo + pnpm + Supabase) was subsequently provided and is audited here
from source for the first time. ASpark has no root `LICENSE` file even though its README
claims MIT, so this merge adapts *designs and algorithms* into independent Python/TypeScript
implementations rather than copying files, and preserves attribution notes in each module.

## 2. What the real ASpark implements (source-verified)

| Area | ASpark implementation | Key files |
|---|---|---|
| LLM routing | Per-task fallback chains, error classifier, smart retry with jitter, context compaction | `apps/web/lib/llm/{router,error-classifier,retry-strategy,context-compactor}.ts` |
| Code output parsing | XML `<file path>` blocks with Markdown-fence fallback, path normalisation, last-wins dedupe | `lib/code-gen/parser.ts` |
| File merge | Create/update/skip with change records | `lib/code-gen/file-merger.ts` |
| Validation | Import resolution, duplicate default exports, hooks, icon whitelist, route consistency, post-gen entity checks | `lib/code-gen/{validator,compile-checker,post-gen-validator,route-checker}.ts` |
| Deterministic pre-fixes | 14 repair rules before preview | `lib/code-gen/{pre-fixer,pre-preview-fixer}.ts` |
| Generation | Streaming text → parse → merge → validate → persist versions | `app/api/generate/route.ts` |
| Multi-agent | Architect → parallel frontend/backend → QA → fix round | `lib/agents/coordinator.ts` |
| Preview | Vite dev-server singleton, port pool 3100–4000, max 20, 10-min idle reaper, zombie checks, readiness scraping | `lib/preview/process-manager.ts` |
| Build tracking | In-memory build jobs | `lib/build/build-manager.ts` |
| IDE | Chat / Preview / Code tabs, Monaco, file tree, version history, plan Q&A | `components/editor/*`, `store/editorStore.ts` |
| Deploy | Vercel SDK inline-file deployment + domains | `app/api/projects/[id]/{deploy,domains}/route.ts` |
| Persistence | Supabase Postgres + RLS migrations | `supabase/migrations/*` |

ASpark's weaknesses are also documented: auth is effectively disabled by default,
preview runs unsandboxed on the host, user JS is executed with `new AsyncFunction`,
and the worktree writer lacks the path containment its file manager has. These are
**not** merged.

## 3. What BriefReady already had (host strengths)

- 18-stage requirement pipeline with exact evidence, status/conflict/risk logic, input guard,
  assumption firewall, quality gate and targeted repair.
- Plan Mode → immutable baselines → 29-section SRS → seven master prompt groups → approval-gated
  builds → files/versions → preview → requirement tests → verified ZIP → gated deployment.
- Persisted jobs, events and SSE replay; encrypted provider credentials; safe path containment.

## 4. Merge decisions

| Capability | Decision | Implementation in BriefReady |
|---|---|---|
| XML/fence code parser | **ADAPT** | `backend/app/services/codegen/parser.py` |
| Path containment as one rule | **ADAPT** | `codegen/validator.py::safe_project_path`, used by `app_builder._safe_rel_path` |
| Deterministic validation | **ADAPT** | `codegen/validator.py` (empty/binary/JSON/duplicate export/unresolved import/required files) |
| File merge with change stats | **ADAPT** | `codegen/merger.py` (real `difflib` line stats) |
| LLM scaffold generation | **ADAPT** | `codegen/generator.py` + `run_build_job` |
| Bounded auto-fix | **ADAPT** | `codegen/repair.py` + `REPAIRING` loop in `run_build_job` |
| Provider/task routing | **ADAPT** | `llm_gateway.call_llm(db=...)` now routes through `provider_service.generate_for_task` |
| Monaco IDE + file tree | **ADAPT** | `frontend/components/studio/{CodeEditor,FileTree,VersionDiff}.tsx` |
| Version inspection before restore | **ADAPT** | `app_builder.get_file_version` + `GET /files/{id}/versions/{version}` |
| Preview process manager | **REFERENCE** | BriefReady already owns a persisted, health-checked preview; ASpark's LRU/idle design noted for future work |
| Vercel deployment | **DEFER** | BriefReady's generated app is a long-lived Node server; Vercel needs a serverless adapter. Deployment remains an honest `BLOCKED` record rather than a fake success. |
| Supabase/RLS/auth bypass | **REJECT** | BriefReady keeps its own persistence and secret handling |
| `new AsyncFunction` execution | **REJECT** | Unsafe; not merged |

## 5. Verification (actually run)

Environment: Windows, Python 3.12.10 (backend venv), Node 26.7.0, npm 12.1.0.

```powershell
# Backend (from backend/)
.\.venv\Scripts\python.exe -m pytest -q        # 99 passed
# Frontend (from frontend/)
npx tsc --noEmit                              # exit 0
npm run build                                # Next.js 15.5.31 build succeeded
```

New tests: `backend/tests/test_codegen_merge.py` (18) and
`backend/tests/test_build_llm_merge.py` (3 integration tests through the real build worker:
LLM generation path, bounded repair path, version-content review path).

## 6. Honest limitations

- Live cloud models and a live Ollama model were **not** available in this environment, so the
  LLM boundary is exercised with stubs; the deterministic template remains the fallback and is
  labelled `deterministic-v1` on every build.
- Monaco loads from its default CDN; the code panel offers a plain-editor toggle for offline use.
- ASpark's Vite/React generated-app template and Supabase stack were not adopted; BriefReady's
  verified zero-dependency Node template remains the supported generated stack.
- No deployment was performed.
