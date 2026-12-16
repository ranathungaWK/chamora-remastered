import os

from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine


def normalize_database_url(raw: str) -> str:
    """Normalize DATABASE_URL for asyncpg. Single source of truth."""
    raw = (raw or "").strip().strip('"').strip("'")
    for prefix in ("postgresql://", "postgres://"):
        if raw.startswith(prefix):
            return raw.replace(prefix, "postgresql+asyncpg://", 1)
    return raw


def get_database_url() -> str:
    return normalize_database_url(os.getenv("DATABASE_URL", ""))


DB_URL = get_database_url()
if not DB_URL:
    raise RuntimeError("DATABASE_URL is not set. Copy .env.example to .env and fill it in.")

engine = create_async_engine(
    DB_URL,
    pool_pre_ping=True,
    pool_recycle=int(os.getenv("DB_POOL_RECYCLE", "1800")),
    pool_size=int(os.getenv("DB_POOL_SIZE", "5")),
    max_overflow=int(os.getenv("DB_MAX_OVERFLOW", "10")),
    pool_timeout=int(os.getenv("DB_POOL_TIMEOUT", "15")),
    connect_args={
        # Required when going through Supabase's PgBouncer (transaction mode).
        "prepared_statement_cache_size": 0,
        "statement_cache_size": 0,
        "command_timeout": int(os.getenv("DB_COMMAND_TIMEOUT", "30")),
    },
)

SessionLocal = async_sessionmaker(bind=engine, expire_on_commit=False)


async def get_db():
    async with SessionLocal() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise


async def warm_pool():
    """Pre-create a DB connection at startup so the first request is fast."""
    async with engine.begin() as conn:
        await conn.execute(text("SELECT 1"))


async def dispose_engine():
    await engine.dispose()
