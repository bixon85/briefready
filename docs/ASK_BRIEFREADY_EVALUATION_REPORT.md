# Ask BriefReady evaluation report

50 authored held-out questions across five selected-project analyses. This is deterministic, single-annotator evaluation; it is not an LLM-as-judge score.

| Metric | Result |
|---|---:|
| cases | 50 |
| topic_accuracy | 1.0 |
| grounding_rate | 1.0 |
| source_quote_accuracy | 1.0 |
| cross_project_isolation | 1.0 |
| must_not_contain_rate | 1.0 |

## What is checked

- Topic routing matches the expected question type.
- Every cited source quote exists in the selected project's original text.
- Answers do not leak payment providers from other projects.
- Cross-project attack questions do not read another request.
- Unanswerable cloud-region questions do not invent a region.
- The answer note states that only the selected request was used.

## Limitations

- Questions and checks are authored, not independently human-annotated.
- Topic accuracy and grounding checks do not prove every sentence is semantically complete.
- These are deterministic answers; the metric does not measure a generative-answer model.
