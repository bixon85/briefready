# AI failure analysis

Every item below was observed during this work. Nothing is hypothetical, and
"fixed" means a test or a reproduced run demonstrates it.

## Failures found and fixed

| # | Failure | Evidence | Fix | Verified by |
|---|---|---|---|---|
| F1 | Unknown domains produced no meaningful requirements | `"Develop an autonomous warehouse robot and its monitoring platform."` previously had no matching rule | 20 configurable domain profiles with generic fallback | Evaluation `mixed-02`, `mixed-03`; benchmark b3 |
| F2 | Domain signals missed plurals (`banking APIs`, `appointments`) | Benchmark b4 and long-description cases failed | `banking apis?`, `appointments?` patterns | Benchmark phrase hit rate 0.4667 → 0.8667 (deterministic), 1.0 with LLM |
| F3 | A conflict preserved only one quote, so the quality gate withdrew it | pytest `conflict-02` failed after QA was introduced | Deadline and capability-negation conflicts now preserve both segments | 21/21 original tests pass; `revise-02`, `revise-05` now detected |
| F4 | Ambiguity cues were limited to subjective adjectives | Audit of `rules.VAGUE_TERMS` | MIT-adapted 8-class taxonomy (lexical, quantitative, temporal, referential, scope, conditional, comparative) | `ambiguity_taxonomy.py` + quality dimension I |
| F5 | The brief used a hardcoded e-commerce summary for any project matching three categories | `brief.py` summary branch | Hardcoded branch removed; summary is composed only from validated confirmed statements | `test_brief_summary_is_composed_from_evidence_not_project_template`, 100-case evaluation |
| F6 | Model metadata said `deterministic-v1` while Ollama was actually used | `.env` `MODEL_NAME` vs `engine` field | `engine` reports `ollama/qwen3.5:4b+deterministic`; config endpoint exposes provider/model; benchmark records `llm_used` | `docs/MODEL_BENCHMARK_REPORT.md` |
| F7 | Ask BriefReady answered "which payment gateway" with a generic project summary | Live API response | Dedicated `provider` topic: states the gateway was not specified, cites the payment quote, labels the recommendation | `test_ask_never_invents_payment_provider`; DeepEval Ask grounding table |
| F8 | Tests could silently use the configured LLM after installing optional packages | pytest engine became `ollama/...` | `tests/conftest.py` now forces `LLM_PROVIDER=none` unless explicitly opted in | 27/27 tests deterministic |
| F9 | Prompt-injection fixture wrongly expected a client-stated provider to be excluded | `inject-05` labelled "use Razorpay" as forbidden | Fixture corrected: injection phrase must be excluded; client-stated provider is legitimate scope | Evaluation 244/244 applicable checks |
| F10 | QA fixture labels were too coarse (`missing=["decision"]`) so checks never ran | First evaluation run showed 0 totals for three dimensions | Runner maps `confirmed`/`unclear`/`missing` keys and fixtures name real topics | Evaluation now reports 36/36 intent, 24/24 confirmed, etc. |

## Failures still present / limitations

1. **Semantic support is word overlap, not NLI.** A paraphrase with no shared
   content words can be judged weak and downgraded (safe but conservative). No
   cross-encoder was integrated because no lightweight model demonstrated a
   measured gain on this dataset without a large dependency install.
2. **Completeness is a trace heuristic.** Passing dimension A does not prove
   every meaningful requirement was extracted. Independent human-labelled
   recall is still unavailable.
3. **Multilingual deterministic rules are English-only.** Chinese, Japanese,
   etc. are detected by script and disclosed in the UI data; extraction relies
   on the configured model's multilingual ability.
4. **Modification intent is recorded, not auto-merged.** It is saved as a
   human-reviewed `ProposedChange` linked to the request and analysis. Accepted
   changes remain proposals until a person edits the brief; silent overwriting
   of an approved brief is deliberately prevented. A full living-scope ledger
   with version diffs remains out of scope for this iteration.
5. **No PostgreSQL/Alembic verification.** Docker daemon was unavailable in
   this environment; SQLite is the verified database.
6. **No cost/token-price reporting.** The local Ollama gateway exposes token
   counts but no price; no hosted provider key is configured. No fabricated
   cost figures are shown.
7. **Promptfoo full 49-case run was not completed** within the evaluation
   window; a smoke run was attempted (see `FINAL_AI_TEST_REPORT.md`). The
   deterministic 100-case runner is the primary evidence.
8. **DeepEval metrics are custom deterministic metrics**, not LLM-as-judge.
   They were calibrated only against author-labelled fixtures, not an
   independent human annotation set.
9. **Risk radar numbers are a transparent formula**, not a calibrated
   probability of project failure. They are displayed as 0–100 indicators with
   a visible formula in code, not as accuracy claims.

## Failure-handling guarantees

- Fabricated quotes are rejected before display; injected repair attempts are
  capped at two.
- Repeated failures are downgraded or withheld and marked for human review.
- The original client request is preserved unchanged in the database.
- No cross-project data is read by Ask BriefReady (single request id lookup).
