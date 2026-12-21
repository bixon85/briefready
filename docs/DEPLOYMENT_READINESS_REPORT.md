# Deployment readiness report

Date: 2026-12-21
Scope: local verification of container and production configuration.

## Readiness status

| Area | Status | Evidence |
|---|---|---|
| Docker Compose configuration | Ready | `docker compose config` exits 0 |
| Container image build | **Not verified** | Docker engine is not running in this environment (`failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine`) |
| Live cloud deployment | **Not performed** | No cloud credentials, no Docker engine, no hosted PostgreSQL instance available |
| PostgreSQL schema | Verified locally | Real PostgreSQL 16.2 + Alembic upgrade/downgrade + full API flow, see `docs/POSTGRESQL_ALEMBIC_VERIFICATION.md` |
| Migrations on startup | Implemented, not container-tested | `backend/docker-entrypoint.sh` runs `alembic upgrade head` before `uvicorn` |
| Secret-safe build context | Implemented | `backend/.dockerignore` and `frontend/.dockerignore` exclude `.env`, `*.db`, `__pycache__`, `.next`, `node_modules`, test artefacts |
| Healthchecks | Implemented, not container-tested | Compose healthchecks for `db`, `backend` (`/api/health`), and frontend depends on backend healthy |
| NLI model persistence | Implemented, not container-tested | `hf_cache` volume mounted at `/models/huggingface` (`HF_HOME`), NLI installed via `requirements-nli.txt` when `INSTALL_NLI=1` |
| Frontend production build | Verified locally | `npm run build` succeeds; Next.js standalone/standard production output generated |
| Local end-to-end app | Verified | Backend `TestClient` + real Ollama run; browser workflow re-run (see final report) |

## What is in place

### Backend image (`backend/Dockerfile`)

- `python:3.12-slim`, installs `requirements.txt`; NLI dependencies
  (`sentence-transformers`, `torch` CPU) are installed only when `INSTALL_NLI=1`.
- Copies application code, makes `docker-entrypoint.sh` executable.
- Entrypoint applies Alembic migrations then starts `uvicorn app.main:app` on `$PORT`.
- `HF_HOME=/models/huggingface` so the NLI model can be cached in a volume.
- `GET /api/health` is used by the Compose healthcheck.

### Frontend image (`frontend/Dockerfile`)

- Multi-stage Node 22 Alpine build.
- `NEXT_PUBLIC_API_URL` is a **build arg** because Next.js inlines `NEXT_PUBLIC_*`
  at build time. It must be set to the public backend URL when deploying.

### Compose (`docker-compose.yml`)

- `db`: `postgres:16` with `pg_isready` healthcheck and `pgdata` volume.
- `backend`: builds with `INSTALL_NLI=1`, reads `backend/.env`, overrides
  `DATABASE_URL` to the Compose `db` service, mounts `hf_cache`, waits for `db` healthy.
- `frontend`: builds with `NEXT_PUBLIC_API_URL=http://localhost:8000`, waits for backend healthy.

## Required changes before a real production deployment

These are **not** done and must be done by the operator:

1. **Replace all default credentials.** `docker-compose.yml` uses
   `POSTGRES_PASSWORD: password` and the URL embeds the same password. Use a secret
   manager or environment injection; do not commit production secrets.
2. **Set a real `CORS_ORIGINS`** to the public frontend origin (currently localhost only).
3. **Set `NEXT_PUBLIC_API_URL`** to the public backend HTTPS URL at build time.
4. **Use a hosted PostgreSQL** with backups; run `alembic upgrade head` as a release step
   (the entrypoint already does this).
5. **Choose an LLM provider.** The Compose file does not include Ollama. Either add an
   Ollama service/GPU host and point `LLM_BASE_URL` at it, or set `LLM_PROVIDER=openai`
   with `LLM_API_KEY` and a hosted model. Without a reachable gateway the app degrades to
   the deterministic engine and reports that honestly.
6. **NLI model download:** first start downloads `cross-encoder/nli-deberta-v3-xsmall`
   (~70M params) into the `hf_cache` volume; provision network access or pre-bake it.
   Set `NLI_ENABLED=false` if you want a smaller image and deterministic-only mode.
7. **Build and push images** in an environment where Docker/BuildKit is available, then
   run `docker compose up --build` and re-run the smoke checks in this report.
8. **TLS/reverse proxy, log aggregation, resource limits** are not configured.

## Commands verified in this environment

```
docker compose config          # exit 0, configuration valid
npm run build                  # frontend production build succeeds
python -m alembic upgrade head # on real PostgreSQL 16.2
python evaluations/verify_postgres.py  # full API flow on PostgreSQL
```

## Honest conclusion

BriefReady is **configuration-ready** for container deployment and verified against a
real PostgreSQL database and a real local LLM. It is **not deployed to any cloud** and
container images have **not been built** here because the Docker engine is unavailable.
The report deliberately does not claim a successful `docker compose up` or cloud rollout.
