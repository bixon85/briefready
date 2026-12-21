# Remaining gaps — baseline reconciliation

Generated 2026-12-20. This document records the **actual current repository state** after rerunning existing commands. Earlier summaries are treated as historical claims, not evidence.

## Environment and repository state

| Fact | Observed value |
|---|---|
| Repository Git commit | Unavailable: `git rev-parse HEAD` failed with `fatal: not a git repository`. No `.git` directory exists. |
| Working tree status | Not applicable: repository is unversioned. No Git status can be reported honestly. |
| Python | `Python 3.13.14` from `python --version`. The pytest warning path references WorkBuddy Python site-packages `3.13.12`. |
| Node | `v22.23.4` |
| npm | `10.9.9` |
| Database | `sqlite:///./briefready.db` |
| Active LLM provider | `ollama` |
| Active model | `qwen3.5:4b` |
| Installed Ollama model | `qwen3.5:4b`, ID `d8b0f5e9760c`, 3.3 GB, modified 2026-12-18 |
| Legacy model label | `deterministic-v1` (stored model metadata; engine field reports real provider when used) |
| Model version | `1.0.0` |
| Prompt version | `v1` |
| NLI packages | `sentence_transformers=False`, `transformers=False`, `torch=False` |
| Eval packages | `deepeval=True`; Promptfoo invoked through `npx --yes promptfoo@latest`, not a Python package |
| DB/migration packages | `sqlalchemy=True`, `psycopg=True`, `alembic=False`, `testcontainers=False`, `psycopg2=False` |

Because the workspace is not a Git repository, no commit SHA can be attached to this baseline. Reference-repository SHAs remain recorded in `docs/THIRD_PARTY_COMPONENTS.md`.

## Reconciled test-count discrepancy

| Previous claim | Current observed result |
|---|---|
| 27/27 backend tests | Historical count before the latest generic-brief and proposed-change tests were added. |
| 31/31 backend tests | Correct for the current repository: `python -m pytest -q` → 31 passed. |
| Browser 10/10 | Historical result before the latest changes. A fresh browser regression is still required. |

## Fresh command results

| Command | Result |
|---|---|
| `python -m pytest -q` | **31 passed**, 0 failed. Only a pytest-asyncio configuration warning. |
| `python -m tests.run_cases` | **16/16 PASS**, report written to `docs/test-results.md`. |
| `python -m evaluations.run_evaluation --all` | **244/244 applicable checks passed**, 0 crashes. Mean 14.61 ms, median 9.98 ms, p95 31.97 ms, max 348.68 ms. |
| `python -m evaluations.deepeval.run_metrics` | 5 custom metrics × 50 cases = 250/250 passed. Ask grounding is not yet expanded to 50 cases. |
| `npm run lint && npm run build` | TypeScript check clean; Next.js production build successful (5 static pages). |
| Backend startup | `uvicorn app.main:app --host 127.0.0.1 --port 8000` started; `/api/health` returned `{"status":"ok","service":"briefready"}`. `/api/config` returned provider `ollama`, model `qwen3.5:4b`, database `sqlite`, prompt `v1`. Three initial curl connection retries failed before startup completed, then both endpoints succeeded. Server was stopped after the check. |
| Deterministic benchmark | 8 cases; mean 77.87 ms, median 16.31 ms, max 511.25 ms, phrase hit 0.8667, unsupported semantic findings 4, quality passes 8/8. |
| Ollama benchmark | Running in background; result will be appended when complete. |
| Full Promptfoo v1/v2 evaluation | Running in background; smoke-only result (3/6) remains the last completed evidence until it finishes. |

## Current gaps confirmed by files and runtime

1. `semantic_support.py` still uses deterministic overlap. `transformers`, `torch` and `sentence_transformers` are absent.
2. No independent human-reviewed gold dataset beyond the author-authored 100-case dataset exists.
3. Deterministic language rules are English-first; no Hindi/Marathi cue resources exist.
4. Promptfoo full comparison had not completed before this baseline; only a 3/6 smoke result was recorded.
5. Ask BriefReady had only 6 grounding answers evaluated, not 50.
6. No usage/cost service or pricing metadata table exists.
7. No Alembic migration setup exists; PostgreSQL has not been exercised.
8. Model benchmark records latency and LLM usage but not memory or full token/cost accounting.
9. No Living Scope Ledger version diff exists; the current `ProposedChange` table only stores proposals.
10. Deployment documentation exists only as readiness notes; no live deployment is claimed.

## Baseline conclusion

The current code is healthier than the oldest summaries suggested: the real backend test count is 31/31, deterministic evaluation is 244/244, and the frontend builds cleanly. Those results still do **not** establish genuine semantic entailment, real extraction recall, multilingual quality, complete prompt comparison, PostgreSQL reliability, or deployment. Those gaps are being addressed in the phases after this baseline.
