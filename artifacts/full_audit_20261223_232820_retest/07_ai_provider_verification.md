# AI provider verification

Recorded during this session against the live services. No key values are included.

| Provider | Configuration | Result |
|---|---|---|
| Gemini | `GEMINI_API_KEY` present | health OK, structured output OK (`gemini-3.5-flash-lite`); full AI build generated code and a successful auto-repair |
| OpenAI | `OPENAI_API_KEY` present | health OK, structured output **FAIL - HTTP 429 Too Many Requests** (account quota/rate limit) |
| xAI / Grok | no key | NOT CONFIGURED |
| Ollama | not installed on this machine | BLOCKED - no local model; not required (deterministic engine works) |
| Deterministic fallback | always available | builds labelled `deterministic-v1`; analysis labelled `engine: deterministic` |

Provider output cannot bypass evidence checks: proposals are schema-validated, quote-grounded and
injection-filtered before they can influence scope.
