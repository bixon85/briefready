# LLM usage and cost report

Date: 2026-12-21
Service: `backend/app/services/usage_tracking.py`
Model: `UsageRecord` (table `usage_records`, created by Alembic migration `eea9aefef66b`)

## What is recorded

Every LLM attempt — successful, failed, or retried — writes a `UsageRecord` with:

- `request_id`, `analysis_id`, `stage`
- `provider`, `model`, `model_version`
- `input_tokens`, `output_tokens`, `total_tokens`
- `duration_ms`, `retry_count`, `status`, `error_type`
- `cost_estimate`, `currency`, `cost_source`

Request/analysis/stage context is carried through `contextvars` and set by the API
route (`/api/requests/{id}/analyze`) and the pipeline (`03b_llm_proposals` stage).
Client text is never stored in usage records.

### Token sources

- **Ollama**: `prompt_eval_count` and `eval_count` returned by the local Ollama API.
- **OpenAI-compatible**: `usage.prompt_tokens` and `usage.completion_tokens`.
- Missing token fields are stored as `None` rather than fabricated as zero.

### Cost rules

- Local Ollama is reported as local compute: `cost_estimate = None`,
  `cost_source = local_runtime_no_api_charge`.
- Hosted providers use `backend/evaluations/datasets/model_pricing.json`. Pricing is
  only applied when a matching `(provider, model)` record exists with a valid
  `effective_date`. Otherwise `cost_estimate = None`, `cost_source = pricing_unavailable`.
- The pricing file currently contains **no** records, so no hosted cost number is
  claimed anywhere.

## API endpoints

| Endpoint | Purpose |
|---|---|
| `GET /api/usage/summary` | Aggregate calls, analyses, tokens, avg latency, failures, retries, provider/model breakdown, average estimated cost |
| `GET /api/requests/{request_id}/usage` | Same shape filtered to one request |

The frontend Workspace overview now shows an **AI usage** card fed by
`GET /api/usage/summary` (calls, tokens, average latency, estimated cost or "Not
priced", provider/model breakdown).

## Real end-to-end verification

Script: `backend/evaluations/verify_usage_ollama.py`
Command:

```
DATABASE_URL=sqlite:///./usage_verify.db LLM_PROVIDER=ollama NLI_ENABLED=false \
LLM_BASE_URL=http://127.0.0.1:11434 LLM_MODEL=qwen3.5:4b \
python evaluations/verify_usage_ollama.py
```

Observed result (`evaluations/results/usage_ollama_verification.json`):

| Metric | Value |
|---|---:|
| Engine | `ollama/qwen3.5:4b+deterministic` |
| Prompt version | `v2` |
| Requirements extracted | 12 |
| LLM calls | 1 |
| Input tokens | 512 |
| Output tokens | 88 |
| Total tokens | 600 |
| Average latency | 7,886.49 ms |
| Failed calls / retries | 0 / 0 |
| Average estimated cost | `null` (local compute) |

The same numbers were returned by both `GET /api/requests/{id}/usage` and
`GET /api/usage/summary`.

## Automated tests

`backend/tests/test_usage.py` (4 tests, all passing as part of the 35-test suite):

- Cost is `None` for Ollama and for unpriced hosted providers.
- Cost uses a configured pricing record when present (1M input @ $2 + 0.5M output @ $4 = $4.00).
- Usage records round-trip through both endpoints, including failed call and retry counts.
- Context/stage attribution is stored on records.

## Honest limitations

- No hosted provider was called in this environment, so hosted token parsing is
  covered by code paths and tests, not by a live OpenAI/Anthropic call.
- The pricing file has no real provider prices, so per-request dollar cost is
  intentionally unavailable. Add records only from a real provider price sheet.
- Usage rows are never pruned; there is no retention policy or dashboard time filter yet.
- Latency is measured per gateway attempt, not end-to-end request latency.
