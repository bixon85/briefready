# PostgreSQL and Alembic verification

Date: 2026-12-20
Backend: `backend/`
Migration revision: `eea9aefef66b` (`initial schema`)

## What was verified

1. Alembic is now configured in the repository:
   - `backend/alembic.ini`
   - `backend/alembic/env.py` (reads `DATABASE_URL` from application settings)
   - `backend/alembic/versions/eea9aefef66b_initial_schema.py` (13 application tables)
2. The initial migration was generated from the ORM metadata and reviewed.
3. `alembic upgrade head` and `alembic downgrade base` were executed on:
   - SQLite (`sqlite:///./alembic_tmp.db`)
   - a real PostgreSQL 16.2 server
4. A full API workflow was executed against PostgreSQL through FastAPI `TestClient`:
   create request -> analyze -> findings -> brief -> export -> approve -> usage endpoints.

## Environment

- PostgreSQL server: `PostgreSQL 16.2 on x86_64-pc-mingw64`, started locally with the
  `pgserver` package (a real PostgreSQL server binary) on `127.0.0.1:54411`.
- Docker was **not** available in this environment: the Docker CLI exists, but the
  Docker Desktop engine is not running. No Docker/Compose verification was performed.
- No hosted/cloud PostgreSQL instance was available, so this is local real-PostgreSQL
  verification only.

## Commands and observed results

```bash
# SQLite
DATABASE_URL=sqlite:///./alembic_tmp.db python -m alembic upgrade head
DATABASE_URL=sqlite:///./alembic_tmp.db python -m alembic downgrade base

# PostgreSQL
export DATABASE_URL="postgresql+psycopg://postgres:@127.0.0.1:54411/postgres"
python -m alembic upgrade head
python -m alembic current
python -m alembic downgrade base
python -m alembic upgrade head
LLM_PROVIDER=none NLI_ENABLED=false python evaluations/verify_postgres.py
```

Observed output:

- SQLite: `Running upgrade -> eea9aefef66b, initial schema`, `current` = `eea9aefef66b (head)`, downgrade succeeded.
- PostgreSQL: `Context impl PostgresqlImpl`, `Will assume transactional DDL`,
  `Running upgrade -> eea9aefef66b, initial schema`, `current` = `eea9aefef66b (head)`.
- Tables after migration (14 including `alembic_version`):
  `analyses, audits, briefs, comments, dependencies, feedback, findings,
  proposed_changes, questions, requests, requirements, segments, usage_records`.
- API verification (`evaluations/results/postgres_verification.json`):
  - dialect `postgresql`
  - `GET /api/health` -> 200
  - `POST /api/requests` -> 201
  - `POST /api/requests/{id}/analyze` -> 200, 17 requirements, 13 findings,
    engine `deterministic`, prompt version `v2`
  - findings/brief/export/approve -> 200, `approved: true`
  - `GET /api/requests/{id}/usage` -> 200
  - `GET /api/usage/summary` -> 200
  - rows persisted: requests 1, requirements 17, findings 13, briefs 1

## Real bug found by PostgreSQL verification

The first PostgreSQL run failed with:

```text
sqlalchemy.exc.DataError: (psycopg.errors.StringDataRightTruncation)
value too long for type character varying(36)
```

Cause: generated IDs for missing decisions were
`missing_<8 hex>_<30-char slug>` = up to 47 characters, while every `id` column is
`VARCHAR(36)`. SQLite does not enforce `VARCHAR` length, so this bug was invisible in
SQLite tests and would have failed on PostgreSQL in production.

Fix in `app/services/pipeline.py`: the slug is now capped at 18 characters, keeping the
full ID at most 35 characters. After the fix, the same PostgreSQL workflow completed
successfully.

## Limitations and remaining work

- `init_db()` still calls `Base.metadata.create_all()` on application startup. This keeps
  local/SQLite startup convenient, but in production the migration path
  (`alembic upgrade head`) should be the source of truth and `create_all` should be
  disabled or made opt-in so schema drift is not hidden.
- No PostgreSQL-specific load, concurrency or failover testing was performed.
- The pytest suite still runs against an isolated SQLite file (`tests/conftest.py`);
  the PostgreSQL check is a separate verification script (`evaluations/verify_postgres.py`).
- No cloud-managed PostgreSQL (RDS/Cloud SQL/Supabase/etc.) was provisioned or verified.
