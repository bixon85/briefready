# LLM / pipeline evaluation report

Generated: 2026-12-20T17:53:49.051672+00:00
Dataset: `backend\evaluations\datasets\briefready_eval_v1.json` version v1 — 100 authored cases (10 marked synthetic), all split executed.
Engine: `deterministic-v1` · LLM enabled: `False` · Prompt version: `v1`

## What this report is and is not

All numbers below are computed from actual pipeline executions in this environment. They are **pass rates on author-labelled fixtures**, not independently annotated precision/recall/F1 and not a claim of production accuracy. The dataset was authored by the implementer; synthetic rows are marked. Do not reuse these numbers as a calibrated model benchmark.

## Headline results

- Applicable checks passed: **244/244**
- Mean latency: **14.61 ms** · p95: **31.97 ms** · max: **348.68 ms**
- Quality gate passed on 100/100 cases
- Targeted repair triggered on 0 cases
- Crashes: none
- Mean transparent QA check ratio: 1.0 (check ratio, not model accuracy)

## Per-dimension results

| Dimension | Passed | Total | Rate |
|---|---:|---:|---:|
| intent | 36 | 36 | 1.0 |
| domains | 2 | 2 | 1.0 |
| confirmed_contains | 16 | 16 | 1.0 |
| unclear_contains | 1 | 1 | 1.0 |
| missing_contains | 5 | 5 | 1.0 |
| conflict | 69 | 69 | 1.0 |
| must_not_contain | 10 | 10 | 1.0 |
| no_crash | 5 | 5 | 1.0 |
| quality_pass | 100 | 100 | 1.0 |

## Failures (first 20)

| Case | Category | Failed checks | Notes |
|---|---|---|---|

Total failing cases: 0 of 100.

## Reproduce

```bash
cd backend
python -m evaluations.run_evaluation --all
npx promptfoo eval -c evaluations/promptfoo/promptfooconfig.yaml
```
