# Feature coverage matrix

Statuses: implemented and verified / implemented but not verified / partial / mocked /
not implemented / blocked.

| Area | Status | Evidence |
|---|---|---|
| Intake, original text preserved | Implemented and verified | audit case checks; `requests.original_text` immutable |
| Extraction (features, roles, dates, constraints) | Implemented and verified | 113 backend tests + 14 seeded cases |
| Evidence quotes with offsets | Implemented and verified | every confirmed item carries quote + `start_char`/`end_char` |
| Status classification + separate conflicts | Implemented and verified | case D flags both deadlines without choosing one |
| Ambiguity / missing decisions / risk radar | Implemented and verified | cases A, H; radar now penalises missing decisions |
| Editable brief, save, reload, version history | Implemented and verified | `brief_persistence` checks all passed; `/brief/versions` |
| Copy / Markdown / text export | Implemented and verified | export checks in the audit run |
| Clarification questions (optional) | Implemented and verified | questions exist while the brief is already available |
| Option-based questions + conditional follow-ups | Implemented and verified | `tests/test_plan_followups.py` |
| Plan Mode, baselines, approval | Implemented and verified | live API run (baseline v1 frozen) |
| SRS generation, validation, PDF, immutability | Implemented and verified | 29/29 sections, 9/9 checks, PDF text-verified |
| Seven master prompt groups | Implemented and verified | 7 groups, versioning, approval gate |
| App Builder: plan-before-code, jobs, events, files, versions | Implemented and verified | live build + 113 tests |
| LLM scaffold generation + bounded repair | Implemented and verified (stubbed boundary in CI) | Gemini generated code, repair cycle applied 1 file, build READY |
| Startup smoke check of the generated app | Implemented and verified | `tests/test_build_llm_merge.py` |
| ZIP export | Implemented and verified | verified archive, 12 files |
| Preview runner | Partial | host subprocess with filtered env and health check; not a hardened sandbox |
| Live preview with HMR | Not implemented | no dev-server HMR; preview is a static Node server |
| Multi-provider routing | Partial | Gemini verified; OpenAI valid key but 429; xAI not configured; Ollama not installed here |
| Voice input | Partial / not verified physically | Web Speech API only; no microphone test executed |
| Authentication / multi-user isolation | Not implemented | single-user MVP; documented |
| Public deployment of generated apps | Blocked | no deployment provider configured |
