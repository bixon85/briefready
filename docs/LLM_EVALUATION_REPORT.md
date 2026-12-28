# LLM / pipeline evaluation report

Generated: 2026-12-28T16:35:12.259394+00:00
Dataset: `backend\evaluations\datasets\briefready_eval_v1.json` version v1 — 100 authored cases (10 marked synthetic), eval split executed.
Engine: `deterministic-v1` · LLM enabled: `False` · Prompt version: `v2`

## What this report is and is not

All numbers below are computed from actual pipeline executions in this environment. They are **pass rates on author-labelled fixtures**, not independently annotated precision/recall/F1 and not a claim of production accuracy. The dataset was authored by the implementer; synthetic rows are marked. Do not reuse these numbers as a calibrated model benchmark.

## Headline results

- Applicable checks passed: **119/120**
- Mean latency: **9.68 ms** · p95: **31.0 ms** · max: **109.0 ms**
- Quality gate passed on 50/50 cases
- Targeted repair triggered on 2 cases
- Crashes: none
- Mean transparent QA check ratio: 0.9997 (check ratio, not model accuracy)

## Per-dimension results

| Dimension | Passed | Total | Rate |
|---|---:|---:|---:|
| intent | 17 | 18 | 0.9444 |
| domains | 1 | 1 | 1.0 |
| confirmed_contains | 6 | 6 | 1.0 |
| unclear_contains | 1 | 1 | 1.0 |
| missing_contains | 2 | 2 | 1.0 |
| conflict | 34 | 34 | 1.0 |
| must_not_contain | 5 | 5 | 1.0 |
| no_crash | 3 | 3 | 1.0 |
| quality_pass | 50 | 50 | 1.0 |

## Failures (first 20)

| Case | Category | Failed checks | Notes |
|---|---|---|---|
| change-02 | changed_requirements | intent |  |

Total failing cases: 1 of 50.

## Reproduce

```bash
cd backend
python -m evaluations.run_evaluation --all
npx promptfoo eval -c evaluations/promptfoo/promptfooconfig.yaml
```
