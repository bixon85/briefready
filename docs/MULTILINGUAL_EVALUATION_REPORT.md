# Multilingual evaluation report (v2)

Dataset: `backend/evaluations/datasets/multilingual_cases.json` (20 cases across English, Hindi, Marathi, Hinglish, mixed-language, Spanish, Japanese, and Arabic).

## Overall Precision / Recall / F1

| Metric | TP | FP | FN | Precision | Recall | F1 |
|---|---:|---:|---:|---:|---:|---:|
| Ambiguity cues | 15 | 2 | 0 | 0.8824 | 1.0 | 0.9375 |
| Requirement extraction | 21 | 7 | 7 | 0.75 | 0.75 | 0.75 |

| Language group | Cases | Script accuracy | Cue recall | Req recall | Original-offset accuracy |
|---|---:|---:|---:|---:|---:|
| ar | 1 | 1.0 | 1.0 | 1.0 | 1.0 |
| en | 4 | 1.0 | 1.0 | 0.75 | 1.0 |
| es | 1 | 1.0 | 1.0 | 1.0 | 1.0 |
| hi | 4 | 1.0 | 1.0 | 0.6666 | 1.0 |
| hinglish | 2 | 1.0 | 1.0 | 1.0 | 1.0 |
| ja | 1 | 1.0 | 1.0 | 1.0 | 1.0 |
| mixed_hi_en | 2 | 1.0 | 1.0 | 1.0 | 1.0 |
| mixed_mr_en | 1 | 1.0 | 1.0 | 1.0 | 1.0 |
| mr | 4 | 1.0 | 1.0 | 0.75 | 1.0 |

## Case details

| Case | Detected code | Scripts OK | Cue recall | Req recall | Offsets OK |
|---|---|---|---|---|---|
| ml-en-01 | latin | True | 1.0 | 0.0 | True |
| ml-en-02 | latin | True | 1.0 | 1.0 | True |
| ml-en-03 | latin | True | 1.0 | 1.0 | True |
| ml-en-04 | latin | True | 1.0 | 1.0 | True |
| ml-hi-01 | hi | True | 1.0 | 1.0 | True |
| ml-hi-02 | hi | True | 1.0 | 1.0 | True |
| ml-hi-03 | hi | True | 1.0 | 0.3333 | True |
| ml-hi-04 | hi | True | 1.0 | 0.3333 | True |
| ml-mr-01 | mr | True | 1.0 | 1.0 | True |
| ml-mr-02 | mr | True | 1.0 | 1.0 | True |
| ml-mr-03 | mr | True | 1.0 | 0.5 | True |
| ml-mr-04 | mr | True | 1.0 | 0.5 | True |
| ml-hinglish-01 | hinglish | True | 1.0 | 1.0 | True |
| ml-hinglish-02 | hinglish | True | 1.0 | 1.0 | True |
| ml-mix-01 | hi | True | 1.0 | 1.0 | True |
| ml-mix-02 | devanagari | True | 1.0 | 1.0 | True |
| ml-mix-03 | hi | True | 1.0 | 1.0 | True |
| ml-es-01 | es | True | 1.0 | 1.0 | True |
| ml-unknown-01 | han | True | 1.0 | 1.0 | True |
| ml-unknown-02 | arabic | True | 1.0 | 1.0 | True |
