from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.config import get_settings

settings = get_settings()
is_sqlite = settings.database_url.startswith("sqlite")
connect_args = {"check_same_thread": False} if is_sqlite else {}

# Server-side poolers (Supabase/PgBouncer) close idle connections. Without
# pre-ping, SQLAlchemy reuses a dead socket and the request fails with
# "server closed the connection unexpectedly". Pre-ping validates each
# connection before use; recycle bounds its lifetime.
engine = create_engine(
    settings.database_url,
    connect_args=connect_args,
    future=True,
    **(
        {}
        if is_sqlite
        else {"pool_pre_ping": True, "pool_recycle": 300, "pool_size": 5, "max_overflow": 5}
    ),
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    from app import models  # noqa: F401  (register tables)

    Base.metadata.create_all(bind=engine)
