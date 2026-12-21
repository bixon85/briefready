# Final AI test report — BriefReady intelligence upgrade

Date: 2026-12-20. All results below were produced by commands run in this workspace; none are estimates.

## 1. What was inspected

Full repository: `backend/app` (config, models, schemas, API routes, 13 services), `backend/tests`, `frontend` (Next.js app, 18 components, API client, types), `docs/`, `README.md`, `.env`, CI config. Findings are in `docs/AI_INTELLIGENCE_AUDIT.md`.

## 2. What was implemented in the existing repository

- **General understanding engine** — `backend/app/services/domains.py`: 20 configurable domain profiles, dynamic missing decisions, directed dependency graph, generic fallback. `intent.py` (5 routes), `language.py` (script detection + limitation disclosure).
- **Multi-stage pipeline** — `pipeline.py` now reports 18 stages with status/timing; each stage has structured output and error handling.
- **Ambiguity taxonomy** — `ambiguity_taxonomy.py` (8 classes + 3 quality-defect cues, longest-match-first char spans), adapted from MIT-licensed reference with attribution.
- **Output Quality Assurance** — `quality.py` (13 dimensions A–M), `repair.py` (≤2 targeted repairs, safe downgrade, human-review flag).
- **Ask BriefReady** — `ask.py` + `POST /api/requests/{id}/ask`; facts with quotes, labelled inferences/recommendations, unanswered items, follow-ups, single-project context only.
- **Feedback loop** — `Feedback` table, `POST /api/requests/{id}/feedback`, `GET ...`, `POST /api/feedback/{id}/review`, human-gated fixture export.
- **Proposed changes** — `ProposedChange` table, automatic recording when an analysis routes to `modification`, `POST/GET /api/requests/{id}/proposed-changes`, `POST /api/proposed-changes/{id}/review`. Accepted changes are human decisions; an approved brief is never overwritten. The generic brief summary is now composed only from validated confirmed statements.
- **Evaluation** — 100-case dataset with dev/eval split, deterministic runner, Promptfoo configs, 6 custom DeepEval-style metrics plus Ask grounding, model benchmark harness.
- **Frontend** — Ask tab, QA tab, feedback form, evidence-verification badge, suggested-idea label, dependency chips with explicit/inferred labels, report-finding button, accurate help text.

## 3. Open-source repositories actually cloned

| Repo | Commit | License | Decision |
|---|---|---|---|
| `references/Ambiguity-Compiler` | `428d0b83f1c656e71b8d3d97fc27cc002abb5980` | MIT | Taxonomy + cue-span algorithm adapted into `ambiguity_taxonomy.py` |
| `references/req-check` | `76b5b094244f79786a5f8cc818a2a4e5f7d5cb90` | Apache-2.0 | Design reference only; Django app not copied |
| `references/promptfoo` | `475fbc6464577f8443862c9d1ddd14d982c6382d` | MIT | Used as external evaluation CLI; configs authored locally |
| `references/deepeval` | `aefa74102d0f865919349aff45f8bc67bf97c98b` | Apache-2.0 | BaseMetric interface studied; custom metrics authored locally |

Full ledger: `docs/THIRD_PARTY_COMPONENTS.md` and `references/THIRD_PARTY_COMPONENTS.md`.

## 4. Libraries and models

- Installed: `deepeval 4.3.7` (optional evaluator, telemetry disabled in runner). Promptfoo executed via `npx --yes promptfoo@latest` (not added as a runtime dependency).
- Integrated model: local Ollama `qwen3.5:4b` through the existing gateway (already configured in `.env`). Benchmark shows it was actually used (`llm_used: true`).
- Evaluated but not integrated: sentence-transformers/NLI (no measured local benefit without large install), LangGraph (unnecessary orchestration framework), req-check's Django/pgvector stack.
- Deterministic fallback remains default for tests and when the gateway is unavailable.

## 5. Test dataset

- `backend/evaluations/datasets/briefready_eval_v1.json`: **100 cases**, 50 dev / 50 eval, 20 categories, 10 explicitly marked synthetic.
- Legacy labelled set: `backend/tests/data/cases.json` — 16 cases.
- Human-reviewed feedback fixtures: `backend/evaluations/datasets/reviewed_examples.jsonl` (created only by explicit review action; empty until used).

## 6. Actual execution results

| Suite | Command | Result |
|---|---|---|
| Backend tests | `python -m pytest -q` | **31/31 passed** (21 original + 6 quality/ask + 1 generic-brief + 3 proposed-change API tests) |
| Legacy labelled cases | `python -m tests.run_cases` | **16/16 passed** |
| 100-case evaluation | `python -m evaluations.run_evaluation --all` | **244/244 applicable checks passed**, 0 crashes, mean 7.21 ms, p95 13.44 ms, max 179.77 ms (deterministic engine) |
| DeepEval-style metrics | `python -m evaluations.deepeval.run_metrics` | 5 metrics × 50 cases all met threshold; Ask grounding on 6 real answers: 6/6 grounded, payment-gateway answer correctly cites 0 providers |
| Promptfoo smoke | `npx promptfoo eval -c promptfooconfig.smoke.yaml` | 3/6 case-prompt pairs passed (v1 1/3, v2 2/3), 2,101 tokens; full 49-case run not completed in this window |
| Model benchmark | `benchmark_models --mode deterministic / ollama --compare` | Deterministic: phrase hit 0.8667, mean 23.02 ms, LLM not used. Ollama: phrase hit 1.0, mean ~8 s (LLM stage 7,725 ms), max 15,585 ms, LLM used |
| Frontend lint/build | `npm run lint`, `npm run build` | clean, static build generated |
| Browser UI flow | `node ai_quality_ui_check.mjs` | **10/10 PASS**, 0 console errors: create → analyze → Ask grounded answer → recommended label → QA gate → feedback saved → reload persistence |
| API end-to-end | live uvicorn on 127.0.0.1:8000 | `/api/analyze`, `/api/requests/{id}/ask`, `/api/requests/{id}/feedback`, `/api/config` all returned expected shapes |
| Proposed-change API | FastAPI `TestClient` with isolated SQLite | 3/3 passed: approved brief unchanged after accepted change, non-modification rejected, modification analysis auto-recorded |

Detailed reports: `docs/LLM_EVALUATION_REPORT.md`, `docs/MODEL_BENCHMARK_REPORT.md`, `docs/DEEPEVAL_METRICS_REPORT.md`, `docs/PROMPTFOO_SMOKE_REPORT.md`, `docs/test-results.md`, `docs/AI_FAILURE_ANALYSIS.md`.

## 7. Before/after quality

- Unfamiliar domain extraction (8 benchmark cases): phrase coverage **0.8667 → 1.0** when the local model is enabled; no provider leaks, no duplicate quotes, quality gate passed on all 8 in both modes.
- Previously failing scenarios now handled: autonomous warehouse robot, LoRa mesh, blockchain traceability, payment reconciliation, plural forms, login-revision conflicts.
- Quality gate demonstrably rejects a fabricated "Razorpay integration" requirement and repair downgrades it to `unclear`/`needs_confirmation` (`tests/test_quality.py`).

## 8. Failed cases and limitations

- Final evaluation run: zero failing cases. Promptfoo smoke had 3 failures (v1 prompt on 2 cases, v2 on 1) — recorded, not hidden; these are prompt-level extraction misses under LLM-as-judge assertions.
- The improved v2 prompt outperformed v1 in the 3-case smoke (0.67 vs 0.33 pass rate), but the sample is too small to promote it. Production still uses v1; both prompts and their configs are preserved for a full comparison run.
- Remaining limitations: deterministic semantic support (word overlap, not NLI), completeness heuristic not measured recall, English-only deterministic rules, no PostgreSQL/Docker verification, no cost reporting, full Promptfoo run not executed. Proposed changes are now recorded and human-reviewed, but they are not automatically merged into an approved brief. See `docs/AI_FAILURE_ANALYSIS.md`.

## 9. Deployment verification

- Backend: `uvicorn app.main:app --host 127.0.0.1 --port 8000` running and healthy locally.
- Frontend: `next start -p 3000` running locally with the production build; browser flow verified.
- Database: SQLite (`backend/briefready.db`) verified; 21 test requests created during verification were removed, leaving 0 requests.
- No cloud deployment was performed or claimed.
- Both local servers were intentionally stopped at the user's request; verification above was completed before shutdown, and no server was restarted during the proposed-change follow-up work.

## 10. Reproduction

```bash
cd backend
python -m pytest -q
python -m tests.run_cases
python -m evaluations.run_evaluation --all
python -m evaluations.deepeval.run_metrics
python -m evaluations.benchmark_models --mode deterministic
python -m evaluations.benchmark_models --mode ollama
python -m evaluations.benchmark_models --compare
cd ../frontend && npm run lint && npm run build
```
