# Security report

| Area | Finding |
|---|---|
| Secrets in repository | None. `backend/.env` is gitignored and untracked; provider keys never appear in code or logs |
| Credential storage | Fernet-encrypted at rest, masked suffixes only in API responses |
| Prompt injection | Guard masks instruction-like sentences; audit case I now PASSes (detected and masked) |
| Path traversal | Generated-file paths are rejected before writes (`safe_project_path`); ZIP export re-checks |
| SQL injection | SQLAlchemy parameterised queries throughout |
| XSS | React escaping; generated static file server validates paths |
| Unsafe code execution | No `eval`/`AsyncFunction` in the backend; generated code runs as a contained subprocess |
| Preview isolation | NOT a hardened sandbox - filtered env, loopback port, health check, process cleanup |
| CORS | Configurable allowlist; deployed frontend origin must be added in `CORS_ORIGINS` |
| Rate limiting | In-memory, only on `POST /analyze` |
| AuthN/AuthZ | Not implemented - single-user MVP, documented |
| Input size limits | Enforced (422 above `MAX_INPUT_CHARS`), blank input rejected |
| Error messages | FastAPI validation messages only; no stack traces returned |

Dependency licences were reviewed in `docs/THIRD_PARTY_COMPONENTS.md`; no new packages were added
for this audit.
