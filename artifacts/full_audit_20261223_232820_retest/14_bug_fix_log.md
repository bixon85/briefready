# Bug fix log

Defects found by running the application, with fixes and regression coverage.

| # | Severity | Defect | Fix | Regression |
|---|---|---|---|---|
| 1 | High | Supabase pooler closed idle connections -> 500 `server closed the connection unexpectedly` | `pool_pre_ping` + `pool_recycle` for PostgreSQL | full suite |
| 2 | High | READY build tests/preview/ZIP ran against a newer build's files | `_files_for_build()` reconstructs the snapshot from immutable file versions | `test_build_llm_merge.py` |
| 3 | High | Generated app could be READY while it crashed on startup | startup smoke check (node server.js + GET /health) feeds the repair loop | smoke tests |
| 4 | High | `PromptGroup` has no `prompt_text` -> build crash | read `content_json["prompt_text"]` | full suite |
| 5 | Medium | LLM generation error failed the whole build | caught; records the error and falls back to the template | full suite |
| 6 | Medium | Parallel lazy project creation -> 500 duplicate key | idempotent `ensure_project` | full suite |
| 7 | Medium | "Ignore your previous instructions" not detected | widened injection patterns + exfiltration rule | audit case I |
| 8 | Medium | "I need an app for my business... manage everything" marked complete | stub check ignores "manage everything" | audit case F |
| 9 | Medium | Shipping decision raised for a request that never mentions shipping | decision relevance gate | `test_input_intelligence.py` |
| 10 | Low | Whitespace-only request accepted | 422 on blank text | audit case J |

## Known defects not fixed (documented)

- Coordinated objects: "attendance and results" keeps only attendance; "manage products and
  view orders" does not extract order viewing (extractor limitation, would need contextual
  parsing rather than broad regex).
- A developer responsibility ("Developer will build...") is extracted without attaching the
  actor to every item.
- "Build a modern website quickly" raises clear questions and findings but no missing
  *requirements* for the generic domain.
