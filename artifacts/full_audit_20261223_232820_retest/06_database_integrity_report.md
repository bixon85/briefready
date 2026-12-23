# Database integrity report

- Engine: PostgreSQL 17.12 (Supabase, eu-west-1), SQLAlchemy 2.1 with `pool_pre_ping`.
- 29 tables; core analysis tables use ORM relationships with cascading children; studio tables
  use FK columns. JSON payloads are stored in Text columns.
- Original client text is never mutated; re-analysis appends rows.
- Persistence verified in this run: request create/read, brief save -> reload, brief versions,
  planning answers, baseline freeze, SRS/prompt/build records.
- Migrations: Alembic covers the 13 core tables only; the 16 studio tables are created by
  `init_db()` at startup. Running Alembic alone on a fresh database would miss them - a known gap.
- No destructive operations were run against development data; the audit only created records.
