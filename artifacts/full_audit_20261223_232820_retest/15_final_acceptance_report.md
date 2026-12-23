# Final acceptance report

Generated 2026-12-23T18:03:29.237511+00:00. Every number below comes from executed tests, not from inspection.

## Seeded audit run (14 documented cases)

| Metric | Count |
|---|---|
| Cases | 14 |
| PASS | 7 |
| PARTIAL | 7 |
| FAIL | 0 |
| Individual checks | 83 |
| Checks passed | 76 |
| Input validation checks | 8/10 (the 2 remaining are valid inputs my harness expected to be rejected) |

## Automated suites

- Backend pytest: **113 passed, 0 failed**.
- Frontend: `tsc --noEmit` clean, `next build` succeeds.

## Status by workflow

- **Core hackathon experience: PASS.** Paste -> immediate evidence-backed brief, statuses,
  questions, editable/saved/reloadable brief, copy and export.
- **Advanced Studio workflow: PARTIAL.** Plan Mode, SRS, seven prompts and the builder are
  functional (a Gemini-generated build reached READY after an automatic repair); deployment is
  blocked without a provider and the preview is not a hardened sandbox.

## Remaining defects

- Critical: none observed.
- High: none open after fixes.
- Medium: coordinated-object extraction gaps; actor attachment on responsibilities.
- Low: generic-domain missing decisions for very short requests.

## Blocked / not tested

- Physical microphone voice test (BLOCKED - no hardware test possible).
- Ollama local inference (not installed; not required).
- xAI provider (no credentials).
- OpenAI completions (account 429; key itself valid).
- Public deployment of generated apps (no provider configured).
- Multi-user authorisation (not part of the current single-user design).

## Commands used

```
cd backend
.venv\Scripts\python.exe -m pytest -q

# live audit (backend on :8000)
.\backend\.venv\Scripts\python.exe audit_run.py artifacts\full_audit_<timestamp>
```

## Recommendation

**Ready for a hackathon demonstration of the core workflow, with honest caveats for the
advanced parts**: demonstrate the request -> brief flow first, then Plan Mode -> SRS -> prompts
-> build; avoid claiming hardened preview isolation, physical voice testing, or public
deployment.
