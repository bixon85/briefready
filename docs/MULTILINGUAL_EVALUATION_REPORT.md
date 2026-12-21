# Multilingual evaluation report

Dataset: `backend/evaluations/datasets/multilingual_cases.json`. Deterministic English/Hindi/Marathi ambiguity cues only; no translation and no multilingual NLI is claimed.

| Language group | Cases | Script accuracy | Cue recall | Original-offset accuracy |
|---|---:|---:|---:|---:|
| ar | 1 | 1.0 | 1.0 | 1.0 |
| en | 2 | 1.0 | 1.0 | 1.0 |
| hi | 2 | 1.0 | 1.0 | 1.0 |
| ja | 1 | 1.0 | 1.0 | 1.0 |
| mixed_hi_en | 1 | 1.0 | 1.0 | 1.0 |
| mixed_mr_en | 1 | 1.0 | 1.0 | 1.0 |
| mr | 2 | 1.0 | 1.0 | 1.0 |

## Honest limitations

- Hindi and Marathi support covers ambiguity cues and script detection, not full deterministic extraction.
- Unknown-language cases are disclosed, not claimed as supported.
- English NLI is not applied to Hindi/Marathi; semantic_support falls back deterministically and records the reason in `semantic_support_detail.note`.
- The proposed `oist/multimodal_nli_model` was not enabled: it requires a source/model audit and no verified multilingual NLI gain has been measured here.

## Case details

| Case | Detected code | Scripts OK | Cues detected | Offsets OK | Note |
|---|---|---|---|---|---|
| ml-en-01 | latin | True | [True] | True |  |
| ml-en-02 | latin | True | [True] | True |  |
| ml-hi-01 | hi | True | [True] | True | Hindi/Marathi ambiguity cues are supported deterministically; extraction still relies on the configured model for full coverage. |
| ml-hi-02 | devanagari | True | [True, True] | True | Hindi/Marathi ambiguity cues are supported deterministically; extraction still relies on the configured model for full coverage. |
| ml-mr-01 | devanagari | True | [True] | True | Hindi/Marathi ambiguity cues are supported deterministically; extraction still relies on the configured model for full coverage. |
| ml-mr-02 | devanagari | True | [True] | True | Hindi/Marathi ambiguity cues are supported deterministically; extraction still relies on the configured model for full coverage. |
| ml-mix-01 | devanagari | True | [True] | True | Hindi/Marathi ambiguity cues are supported deterministically; extraction still relies on the configured model for full coverage. |
| ml-mix-02 | devanagari | True | [True] | True | Hindi/Marathi ambiguity cues are supported deterministically; extraction still relies on the configured model for full coverage. |
| ml-unknown-01 | han | True | [] | True | Deterministic extraction rules do not cover this language. The request will be analysed with the generic path; an LLM with multilingual capability is recommended. |
| ml-unknown-02 | arabic | True | [] | True | Deterministic extraction rules do not cover this language. The request will be analysed with the generic path; an LLM with multilingual capability is recommended. |
