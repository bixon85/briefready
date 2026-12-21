#!/bin/sh
set -e

# Apply database migrations before serving. The app can run on SQLite locally
# or PostgreSQL in production; DATABASE_URL decides.
alembic upgrade head

exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
