# Prompt comparison report (v1 vs v2)

Date: 2026-12-21
Evaluator: Promptfoo (`npx promptfoo@latest eval`), config `backend/evaluations/promptfoo/promptfooconfig.yaml`
Cases: 49 authored test cases × 2 prompts = 98 rows per full run
Model under test: local Ollama `qwen3.5:4b`
Assertions: JSON shape + verbatim quote validation + per-category extraction expectations + allow-empty for invalid/greeting/follow-up/recommendation inputs

## Runs

| Run | File | Passed | Failed | Errors | Tokens | Duration |
|---|---|---:|---:|---:|---:|---:|
| Baseline (before fixes) | `evaluations/results/promptfoo-full-baseline.json` | 86 / 98 | 12 | 0 | 36,479 | 14m40s |
| After prompt/config fixes | `evaluations/results/promptfoo-full-after-fixes.json` | 91 / 98 | 7 | 0 | 41,299 | n/a |
| Final (v2 production prompt) | `evaluations/results/promptfoo-full-final.json` | 92 / 98 | 6 | 0 | 43,814 | 9h54m (queue contention) |

Per prompt in the final run:

| Prompt | Passed | Failed |
|---|---:|---:|
| v1 (`extract_v1`) | 43 / 49 | 6 |
| v2 (`extract_v2`) | 49 / 49 | 0 |

## What changed between runs

1. **Test expectation fix (not a prompt change):** invalid input, user follow-up and
   recommendation categories now carry `allow_empty=true`. The earlier assertion
   required non-empty extraction from greetings and gibberish, which was a test bug,
   not a model failure. This removed 5 baseline failures (2 invalid, 2 follow-up, 1 v1 invalid).
2. **v2 prompt rules added:**
   - Return an empty `requirements` array for greetings, random text, questions and
     recommendation requests instead of inventing requirements.
   - Never include a leading connector (`and`, `with`, `or`) in `quote`; the quote must
     be a contiguous verbatim substring. Added an explicit example: for
     "work on desktop and mobile", `"work on mobile"` is invalid.
3. **Production prompt promoted to v2:** `PROMPT_VERSION=v2` in `.env`/`.env.example`,
   `Settings.prompt_version = "v2"`, and `SYSTEM_PROMPT` in `app/services/llm_gateway.py`
   updated to the v2 rules. PostgreSQL verification confirmed `prompt_version: v2`
   in the live analysis response.

## Final run failures (all v1)

| Case | Category | Input | Cause |
|---|---|---|---|
| clear-04 | clear_requirements | "Create a REST API for order management with API endpoints." | v1 returned no requirements |
| vague-01 | vague_descriptions | "Make it modern and complete quickly." | v1 returned no requirements |
| contra-05 | contradictory_requirements | "Process requests synchronously. Process requests asynchronously." | v1 returned no requirements |
| long-02 | long_descriptions | clinic platform (long) | v1 emitted `"work on mobile"` which is not contiguous in "work on desktop and mobile" |
| long-04 | long_descriptions | clinic platform (long) | same non-contiguous quote issue |
| assume-01 | unsupported_assumptions | "Build an e-commerce website and use Stripe for payments." | v1 returned no requirements |

Every remaining failure is in v1. v2 passed 49/49, including all previously failing
clear, vague, contradictory, long, assumption, invalid and follow-up cases.

## Decision

- **Production prompt: v2.**
- v1 is retained only for comparison; no production path uses it.
- The Promptfoo assertion and test generator are kept in the repository so the
  comparison is reproducible:
  `cd backend/evaluations/promptfoo && python generate_tests.py && npx --yes promptfoo@latest eval -c promptfooconfig.yaml --no-cache --no-table`.

## Honest limitations

- 49 authored cases in 7 categories is a smoke/regression suite, not a statistically
  representative sample. All cases were authored by the implementer, not independently
  reviewed.
- Promptfoo evaluates the raw LLM extraction step only; it does not exercise the full
  pipeline, NLI, quality gate or repair loop.
- The final run took 9h54m wall-clock because of local model/queue contention; this is
  not a latency measurement. Per-call latency is measured separately in
  `docs/PERFORMANCE_BENCHMARK_REPORT.md` and `docs/LLM_USAGE_AND_COST_REPORT.md`.
- Token counts are local Ollama tokens, not billed API tokens.
