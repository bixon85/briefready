# Performance benchmark report

Date: 2026-12-21
Script: `python -m evaluations.benchmark_performance` (from `backend/`)
Result file: `backend/evaluations/results/performance_benchmark.json`
Dataset: `backend/evaluations/datasets/briefready_gold_v1.json` (100 cases)
Provider: `LLM_PROVIDER=none` (deterministic path only)

## Results

| Mode | Cases | Mean | Median | P95 | Max | Peak RSS (process) |
|---|---:|---:|---:|---:|---:|---:|
| NLI disabled | 100 | 50.65 ms | 47.89 ms | 64.95 ms | 78.38 ms | 918.3 MB |
| NLI enabled (xsmall) | 20 | 115.58 ms | 109.12 ms | 161.17 ms | 163.11 ms | 1301.3 MB |

NLI model load time (one-time, lazy, per process): 1,979.17 ms. Model error: none.
NLI enabled run performed 15 exact NLI assessments across 20 cases.

## Stage breakdown (NLI disabled, mean ms per case)

| Stage | Mean ms |
|---|---:|
| 03b_llm_proposals | 45.446 |
| 03_segmentation | 3.450 |
| 14_status_classification | 0.295 |
| 08_ambiguity_analysis | 0.227 |
| 09_rules_findings | 0.225 |
| 03_requirement_extraction | 0.212 |
| 01b_language_detection | 0.163 |
| 02_project_classification | 0.103 |
| 17_quality_gate | 0.063 |
| all other stages | < 0.03 each |

The `03b_llm_proposals` stage dominates even with no LLM because it still performs
request validation and the deterministic proposal fallback path.

## Observations and applied improvements

- Deterministic end-to-end analysis stays well under 100 ms per case (mean ~51 ms,
  P95 ~65 ms). No caching or algorithmic shortcuts were added without evidence.
- The NLI model is lazy-loaded once per process and cached; the one-time ~2 s load and
  ~+380 MB process RSS are the real cost of enabling NLI.
- Enabling NLI roughly doubles deterministic latency (50.65 ms -> 115.58 ms mean),
  which is expected from one cross-encoder pass per extracted requirement.
- No speculative performance optimizations were applied. The only safe improvements
  already in place are lazy model loading and per-process model caching.

## Honest limitations

- The NLI-enabled run covers only 20 cases (first 20 of the dataset), not all 100, to
  bound benchmark runtime. Treat its mean/P95 as directional.
- Peak RSS is process-level and includes Python, Torch and model weights; it is not an
  isolated per-component measurement.
- LLM latency (Ollama `qwen3.5:4b`) is measured separately: earlier benchmark mean
  34,014.5 ms, median 33,127.93 ms, max 47,410.75 ms for a full LLM extraction call.
  That is the dominant real-world latency and is not included in the numbers above.
- Benchmarks ran on a single Windows development machine, not in containers or on
  production hardware.
