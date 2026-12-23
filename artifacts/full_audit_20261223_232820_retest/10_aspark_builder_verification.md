# ASpark-inspired builder verification

## What was reused vs reimplemented

- Real source-level reuse of ASpark files: **none** (ASpark has no root LICENSE file; only
  design-level adaptation was performed).
- Adapted designs, independently implemented in Python/TypeScript: code-output parser,
  deterministic validators, file merger with change records, bounded repair loop and the
  preview process-manager concepts.
- BriefReady originals: provider-neutral adapters, durable build jobs/events, plan-before-code
  approval gate, snapshot isolation, startup smoke check, approval-gated deployment record.

## Verified capabilities

| Capability | Status |
|---|---|
| Plan before code (files only after approval) | PASS |
| Build job states + persisted events | PASS |
| LLM scaffold generation (Gemini) | PASS (`READY`) |
| Auto-repair (bounded, re-tested) | PASS (1 cycle applied 1 file, tests then passed) |
| Syntax validation of every JS/JSON file | PASS |
| Startup smoke check (`node server.js` + GET /health) | PASS (unit-tested; blocks broken builds) |
| File versions, restore, diff before restore | PASS |
| Monaco editor + file tree | PASS |
| Live preview start/stop | PASS for healthy builds |
| ZIP export | PASS (verified archive) |
| Deployment | BLOCKED - no provider configured (honest record) |
| Hardened sandbox | NOT IMPLEMENTED - preview is a host subprocess with filtered env |

Generated code is never executed inside the FastAPI process; preview and smoke checks run it as a
separate, contained child process with a filtered environment.
