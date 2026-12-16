import logging
import os
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

load_dotenv()

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logging.getLogger("httpx").setLevel(logging.WARNING)
logger = logging.getLogger("CHAMORA")

# These imports validate required configuration (e.g. JWT_SECRET_KEY, DATABASE_URL)
# at import time, so a misconfigured deployment fails fast and loudly.
from api.v1.api_router import v1_router  # noqa: E402
from db.connection import dispose_engine, engine, warm_pool  # noqa: E402
from db.init_db import ensure_indexes, ensure_ml_inference_need_column, init_models  # noqa: E402
from metrics_retriever.router import manager as retriever_manager  # noqa: E402
from metrics_retriever.router import router as retriever_router  # noqa: E402

IS_PRODUCTION = os.getenv("APP_ENV", "development").lower() == "production"


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Initializing Chamora...")
    # Create any missing tables first (a fresh database has none), then apply
    # the idempotent column and index updates for older databases.
    await init_models()
    await ensure_ml_inference_need_column()
    await ensure_indexes()
    # Pre-warm the DB connection pool so first login is fast
    await warm_pool()
    logger.info("DB connection pool warmed.")
    await retriever_manager.start()
    logger.info("Retriever Manager is active and monitoring.")

    yield

    logger.info("Shutting down Chamora Metrics Platform...")
    await retriever_manager.stop()
    await dispose_engine()


app = FastAPI(
    title="Chamora",
    version="1.0.0",
    lifespan=lifespan,
    # Interactive docs enumerate every route; keep them off in production.
    docs_url=None if IS_PRODUCTION else "/docs",
    redoc_url=None if IS_PRODUCTION else "/redoc",
    openapi_url=None if IS_PRODUCTION else "/openapi.json",
)

_DEFAULT_DEV_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5174",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]
frontend_origins_env = os.getenv("FRONTEND_ORIGINS", "").strip()
frontend_origins = (
    [o.strip() for o in frontend_origins_env.split(",") if o.strip()] if frontend_origins_env else _DEFAULT_DEV_ORIGINS
)
# The localhost regex is a development convenience only. In production the
# allow-list in FRONTEND_ORIGINS is authoritative (credentials are allowed).
frontend_origin_regex = (
    os.getenv(
        "FRONTEND_ORIGIN_REGEX",
        "" if IS_PRODUCTION else r"https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    )
    or None
)

app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=frontend_origins,
    allow_origin_regex=frontend_origin_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Cache-Control", "no-store")
    if IS_PRODUCTION:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    """Never leak stack traces / driver messages (SQL, hostnames) to clients."""
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


app.include_router(v1_router, prefix="/api/v1")
app.include_router(retriever_router)


@app.get("/", include_in_schema=False)
async def root():
    return {"status": "Chamora Platform is running", "version": app.version}


@app.get("/health", tags=["Health"])
async def health():
    """Liveness probe: the process is up. Cheap, never touches dependencies."""
    return {"status": "ok"}


@app.get("/ready", tags=["Health"])
async def ready():
    """Readiness probe: the database answers and the retriever loop is running."""
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
    except Exception:
        logger.exception("Readiness check failed")
        return JSONResponse(status_code=503, content={"status": "unavailable", "database": "down"})
    return {
        "status": "ready",
        "database": "up",
        "retriever": "running" if retriever_manager.is_running else "stopped",
    }


if __name__ == "__main__":
    import uvicorn

    # 0.0.0.0 so it's reachable from outside the container
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8000")))
