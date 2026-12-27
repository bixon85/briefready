from contextlib import asynccontextmanager
from collections import defaultdict, deque
import time

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from starlette.status import HTTP_429_TOO_MANY_REQUESTS

from app.api.routes import router
from app.api.studio_routes import router as studio_router
from app.api.ui_compat_routes import router as ui_compat_router
from app.config import get_settings
from app.database import SessionLocal, init_db
from app.services.access_control import enforce_url_access


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(title="BriefReady API", version="1.0.0", lifespan=lifespan)

settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
app.include_router(studio_router)
app.include_router(ui_compat_router)

# Lightweight in-memory rate limit on analysis endpoints (100 requests/minute/IP).
_hits: dict[str, deque[float]] = defaultdict(deque)


@app.middleware("http")
async def rate_limit_analysis(request: Request, call_next):
    if request.url.path.endswith("/analyze") and request.method == "POST":
        key = request.client.host if request.client else "unknown"
        now = time.monotonic()
        window = _hits[key]
        while window and now - window[0] > 60:
            window.popleft()
        if len(window) >= 100:
            return Response(status_code=HTTP_429_TOO_MANY_REQUESTS, content="Analysis rate limit exceeded")
        window.append(now)
    return await call_next(request)


@app.middleware("http")
async def tenant_isolation(request: Request, call_next):
    """Enforces workspace-level tenant isolation on protected /api routes."""
    if request.url.path.startswith("/api/"):
        auth = request.headers.get("authorization")
        db = SessionLocal()
        try:
            enforce_url_access(db, request.method, request.url.path, auth)
        finally:
            db.close()
    return await call_next(request)


@app.get("/")
def root() -> dict[str, str]:
    return {"name": "BriefReady", "tagline": "AI proposes. Evidence validates. Humans approve."}
