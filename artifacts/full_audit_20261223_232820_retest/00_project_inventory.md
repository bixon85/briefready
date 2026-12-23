# Project inventory

Generated 2026-12-23T18:03:29.237511+00:00 from the actual repository and running services.

## Repository (D:\tmp\New folder\wecodecoders)

- `backend/` - FastAPI application (`app/main.py`), routers (`app/api/routes.py` 36 endpoints,
  `app/api/studio_routes.py` 53 endpoints), services (`app/services/*`), SQLAlchemy models
  (`app/models.py`, 29 tables), Alembic (`backend/alembic`), tests (`backend/tests`, 13 modules),
  evaluations (`backend/evaluations`).
- `frontend/` - Next.js 15 App Router (`app/page.tsx`, `app/studio/page.tsx`), React 19,
  Tailwind 3, Tiptap, Monaco; components for the workspace and the Studio panels.
- `docs/`, `scripts/`, `artifacts/` - documentation, seeding/verification scripts, evidence.
- `render.yaml` - Render blueprint (two free web services), `docker-compose.yml` - Postgres path.

## Runtime actually used for this audit

- Backend: `uvicorn app.main:app --host 127.0.0.1 --port 8000` (Python 3.12.10,
  win32).
- Frontend: `npm run dev` on port 3000.
- Database: PostgreSQL (Supabase) per backend/.env.
- Health: HTTP 200 {'status': 'ok', 'service': 'briefready'}.

## Scripts / fixtures found

`scripts/seed_demo_data.py`, `scripts/cleanup_demo_data.py`, `scripts/run_full_verification.py`,
`frontend_checks/*.mjs` (Playwright browser audits), `backend/tests/*` (pytest),
`backend/evaluations/*` (model benchmarks, Promptfoo, DeepEval-style metrics).
