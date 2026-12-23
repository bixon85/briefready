# Deploying BriefReady on Render

BriefReady is two services:

| Service | Directory | Runtime | Start command |
|---|---|---|---|
| `briefready-api` | `backend/` | Python 3.12 | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
| `briefready-web` | `frontend/` | Node 22 | `npx next start -p $PORT` |

The repository includes a `render.yaml` Blueprint, so Render can create both
services automatically.

## 1. Prerequisites

- A Render account (https://render.com).
- A PostgreSQL database. You already use Supabase:
  `postgresql+psycopg://postgres:<url-encoded-password>@db.<ref>.supabase.co:5432/postgres?sslmode=require`
  - URL-encode the password: `@` → `%40`, `#` → `%23`, `$` → `%24`.
- At least one AI provider key for AI features (OpenAI, xAI or Gemini). Without a
  key, BriefReady still runs with the deterministic requirement engine.

## 2. One-click blueprint (recommended)

1. Push this repository to GitHub (already done for `bixon85/briefready`).
2. In Render: **New → Blueprint**, connect the repo, apply `render.yaml`.
3. Render asks for the `sync: false` values:
   - `DATABASE_URL` - the Postgres URL above.
   - `CORS_ORIGINS` - `https://<your-frontend>.onrender.com` (you can add it after the frontend service gets its URL).
   - `OPENAI_API_KEY` / `XAI_API_KEY` / `GEMINI_API_KEY` - optional.
   - `BRIEFREADY_SECRET_KEY` - generate with:
     `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`
   - `NEXT_PUBLIC_API_URL` - `https://<your-backend>.onrender.com`.
4. Deploy. The backend creates its tables on first start (`init_db`).

## 3. Manual setup (without the blueprint)

### Backend

- **New → Web Service**, language **Python**, root directory `backend`.
- Build: `pip install -r requirements.txt`
- Start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Health check path: `/api/health`
- Environment: `DATABASE_URL`, `CORS_ORIGINS`, `BRIEFREADY_SECRET_KEY`,
  optional provider keys, `PYTHON_VERSION=3.12.10`, `LLM_PROVIDER=none`.

### Frontend

- **New → Web Service**, language **Node**, root directory `frontend`.
- Build: `npm install && npm run build`
- Start: `npx next start -p $PORT`
- Environment: `NEXT_PUBLIC_API_URL=https://<your-backend>.onrender.com`
  (`NEXT_PUBLIC_*` is inlined at build time - redeploy after changing it).

## 4. Points that matter

- **Do not commit secrets.** They live only in Render's environment settings.
- **Filesystem is ephemeral** on Render unless you attach a disk. Generated
  projects, preview logs and ZIP exports are written under `GENERATED_PROJECTS_DIR`
  and `EXPORTS_DIR`; attach a disk (paid) at `/var/data` to keep them.
- **Preview**: the preview runner spawns a Node process inside the backend
  service. It works on Render, but it is a prototype runner, not a sandbox, and
  it competes with the web service's memory - use at least the 2 GB instance.
- **Ollama is not available** on Render. Use OpenAI/xAI/Gemini keys or the
  deterministic engine.
- **Free plan sleeps** after inactivity, which interrupts previews and builds.
  Starter plan or above is recommended for the Studio.
- **CORS**: if the frontend shows `Failed to fetch`, the backend's
  `CORS_ORIGINS` is missing the frontend origin.

## 5. After deploy

1. Open `https://<frontend>.onrender.com` and the Studio.
2. Check `https://<backend>.onrender.com/api/health` → `{"status":"ok"}`.
3. In **AI Providers**, test the configured provider and set routing.
