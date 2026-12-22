# BriefReady — AI Provider Verification Report

## 1. Metadata

- **Date/time (UTC):** 2026-12-22, verification window 11:01Z–11:12Z
- **Repository:** `C:/Users/darak/Downloads/wecodecoders`
- **Git commit at verification:** `b561f4e` (`Fix source-grounded extraction, injection guard, intent and verification fixtures`). The master-plan integration work and this report were uncommitted working-tree changes at verification time and were committed together afterwards.
- **Environment:** Windows 11 (win32, Git Bash); Python 3.13.14; Node v22.23.4; npm 10.9.9; Next.js 15.5.31; React 19.3.1; Google Chrome (installed) driven by Playwright.
- **Backend:** FastAPI on `http://127.0.0.1:8000` (`python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`).
- **Frontend:** Next.js production build on `http://127.0.0.1:3000`.
- **Actual database:** local SQLite `backend/briefready.db` (`DATABASE_URL=sqlite:///./briefready.db`), 13 legacy tables plus 16 integration tables added by the master-plan work.
- **Actual model/provider used for probes:** Ollama `qwen3.5:4b` at `http://127.0.0.1:11434`.
- **Routing settings observed at verification:** `default_provider=ollama`, `routing_mode=local_only`, `allow_cross_privacy_fallback=false`.

## 2. Files inspected / changed

New backend files:

- `backend/app/services/secret_store.py` — Fernet encryption for stored provider keys; key from `BRIEFREADY_SECRET_KEY` or local `backend/.briefready_secret_key`; `mask_secret()` returns only `••••` + last 4 characters.
- `backend/app/services/provider_adapters.py` — provider-neutral `LLMProvider` interface (`generate`, `stream`, `generate_structured`, `health_check`, `list_models`) and adapters `OllamaProvider`, `OpenAICompatibleProvider`, `OpenAIProvider`, `XAIProvider`, `GeminiProvider`.
- `backend/app/services/provider_service.py` — provider settings persisted in `app_settings`, encrypted credentials in `provider_credentials`, masked status responses, test probes (`health`, `structured`, `stream`), model listing, task routing (`manual`, `automatic`, `local_only`) and explicit fallback rules.
- `backend/app/studio_schemas.py`, `backend/app/api/studio_routes.py` — provider endpoints under `/api/ai/*`.

Modified backend files:

- `backend/app/models.py` — `ProviderCredential`, `AppSetting` and the other integration tables.
- `backend/app/config.py` — provider base URLs/keys, secret key file, generated projects/exports dirs, timeouts, auto-fix limit.
- `backend/app/main.py` — registers `studio_router`.
- `backend/requirements.txt` — added `cryptography>=43.0.0`, `reportlab>=4.2.0`.

New frontend files:

- `frontend/components/studio/ProvidersPanel.tsx` — provider cards, health/structured/streaming test buttons, model listing, credential save/delete, routing settings, task routing table.
- `frontend/lib/studio-api.ts` — typed API client including provider calls.

Tests:

- `backend/tests/test_studio_integration.py` — `test_provider_settings_credentials_and_masking` verifies that a stored key is encrypted at rest, never returned in plaintext, only the masked suffix is exposed, settings patches persist, the credential can be deleted, and an unconfigured provider test fails truthfully.

## 3. Exact commands executed

```bash
cd backend && python -m pytest -q --junitxml=.pytest_count.xml
curl -s http://127.0.0.1:8000/api/ai/providers
curl -s -X POST http://127.0.0.1:8000/api/ai/providers/ollama/test \
  -H "Content-Type: application/json" -d '{"mode":"health"}'
curl -s -X POST http://127.0.0.1:8000/api/ai/providers/ollama/test \
  -H "Content-Type: application/json" -d '{"mode":"structured"}'
curl -s -X POST http://127.0.0.1:8000/api/ai/providers/ollama/test \
  -H "Content-Type: application/json" -d '{"mode":"stream"}'
curl -s http://127.0.0.1:8000/api/ai/providers/ollama/models
curl -s -m 90 http://127.0.0.1:11434/api/generate -d \
  '{"model":"qwen3.5:4b","system":"Reply briefly.","prompt":"Say: stream works","stream":true,"options":{"num_predict":256}}'
cd frontend && node scripts/studio_browser_verification.mjs
cd frontend && npm run lint && npx tsc --noEmit
```

## 4. Results

| Check | Result | Evidence |
|---|---|---|
| Provider list endpoint | PASS | 4 providers returned: Ollama (configured), OpenAI, xAI Grok, Google Gemini (not configured) |
| Ollama health probe | PASS | `ok=true`, model `qwen3.5:4b`, `latency_ms=48.29`, models `["qwen3.5:4b"]` |
| Ollama structured-output probe | PASS | `ok=true`, output `{"ok": true, "message": "structured output works"}`, 283 output tokens, 21.4 s |
| Ollama streaming probe | PASS | `ok=true`, streamed text `stream works`, 17.0 s |
| Ollama model listing | PASS | `["qwen3.5:4b"]` |
| Provider health test from Studio UI | PASS | Browser verification step "Provider health test — Ollama health check returned OK from the settings UI" |
| Credential encryption and masking | PASS | `backend/tests/test_studio_integration.py` passed; plaintext key never returned; masked suffix only |
| Unconfigured provider behaviour | PASS | OpenAI/xAI/Gemini report `configured=false`; test endpoint returns an explicit "not configured" error rather than faking success |
| Browser console / page errors during provider UI flow | PASS | 0 console errors, 0 page errors in `artifacts/studio_browser_verification.json` |
| Backend regression suite | PASS | 78 tests, 0 failures, 0 errors, 0 skipped (junit XML, exit 0) |
| Frontend lint / type check | PASS | `npm run lint` (= `tsc --noEmit`) exit 0 |

## 5. Failures found and fixes applied

1. **Structured-output probe returned no JSON on the first attempt.** The probe asked `qwen3.5:4b` for JSON with `max_tokens=80`. Because this model is a reasoning model, the token budget was consumed by internal thinking before any answer was emitted. Fix: raised the structured probe budget to 400 tokens (`provider_service.py`). Re-run returned valid JSON and passed schema validation.
2. **Streaming probe reported `No streamed content received` on the first attempt.** The probe used `max_tokens=40`, again consumed entirely by reasoning. A raw Ollama stream probe showed 117 chunks, 527 thinking characters and 12 visible response characters, proving the stream itself works. Fix: raised the stream probe budget to 256 tokens. Re-run streamed `stream works` and passed.
3. **Provider test rate limiting observed.** Rapidly calling health, structured and stream probes back-to-back returned `Provider tests are rate limited; try again shortly` (HTTP 429). This is the intended abuse protection, not a defect; spaced calls succeeded.

## 6. Limitations and untested items

- **OpenAI, xAI/Grok and Google Gemini adapters are implemented but NOT TESTED against live endpoints** because no API keys were configured in this environment. Their health/structured/stream paths are exercised only by code review and the generic provider abstraction; no claim of live verification is made.
- Streaming for cloud providers (SSE parsing) is implemented but not exercised live.
- The browser verification only exercises the Ollama health path through the UI; structured and streaming were verified through the API endpoints directly.
- The provider layer is server-side only; the frontend never calls provider APIs directly and never receives full keys.
- Local key storage uses a local key file (`backend/.briefready_secret_key`, git-ignored) when `BRIEFREADY_SECRET_KEY` is not set; production deployments should set `BRIEFREADY_SECRET_KEY` externally.
