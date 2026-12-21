# Promptfoo smoke evaluation

Generated from an actual `npx promptfoo eval` run against the local Ollama `qwen3.5:4b` gateway.

Assertions per case: JSON shape, every `quote` must be a verbatim substring of the client text, and every `type` must be from the allowed schema.

| Prompt | Passed | Total | Pass rate |
|---|---:|---:|---:|
| extract_v1 | 1 | 3 | 0.33 |
| extract_v2 | 2 | 3 | 0.67 |

Total: 3/6 cases passed. Token usage reported by Promptfoo: 2101.

The full 49-case evaluation config (`promptfooconfig.yaml`) exists but was not executed end-to-end in this session; only the 3-case smoke config was run. The 100-case deterministic runner is the primary evaluation evidence.

## Reproduce

```bash
cd backend/evaluations/promptfoo
npx --yes promptfoo@latest eval -c promptfooconfig.smoke.yaml --no-cache --output ../results/promptfoo-smoke.json
```
