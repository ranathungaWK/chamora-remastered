import os
import asyncio
from dotenv import load_dotenv
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool
from sqlalchemy import text
from db.base import Base
import db.models  # noqa: F401  (registers every model on Base.metadata)

load_dotenv()


async def init_models():
    """
    Scans the SQLAlchemy models and creates corresponding tables in Supabase.
    """
    raw_url = os.getenv("DATABASE_URL")

    if not raw_url:
        print("Error: DATABASE_URL not found in .env file!")
        return

    from db.connection import normalize_database_url

    db_url = normalize_database_url(raw_url)

    engine = create_async_engine(db_url, poolclass=NullPool, echo=os.getenv("SQL_ECHO", "false").lower() == "true")

    try:
        async with engine.begin() as conn:
            print("Scanning models and creating tables in Supabase...")
            await conn.run_sync(Base.metadata.create_all)
            print("Database schema initialized successfully!")

    except Exception as e:
        print(f"Initialization failed: {e}")

    finally:
        await engine.dispose()


async def ensure_ml_inference_need_column():
    """
    Backfills the `ml_inference_need` column when the database already exists.
    `create_all()` does not alter existing tables, so this keeps older deployments working.
    Reuses the shared engine to avoid creating a disposable connection.
    """
    from db.connection import engine

    async with engine.begin() as conn:
        await conn.execute(
            text(
                "ALTER TABLE anomaly_detection_configs "
                "ADD COLUMN IF NOT EXISTS ml_inference_need BOOLEAN NOT NULL DEFAULT FALSE"
            )
        )


# Idempotent index DDL for databases created before the models declared these
# indexes (`create_all()` never alters existing tables). Every ownership check
# in the API joins on these foreign keys.
_INDEX_STATEMENTS = (
    "CREATE INDEX IF NOT EXISTS ix_applications_user_id ON applications (user_id)",
    "CREATE INDEX IF NOT EXISTS ix_endpoints_application_id ON endpoints (application_id)",
    "CREATE INDEX IF NOT EXISTS ix_documents_application_id ON documents (application_id)",
    "CREATE INDEX IF NOT EXISTS ix_test_scripts_application_id ON test_scripts (application_id)",
    "CREATE INDEX IF NOT EXISTS ix_test_runs_test_script_id ON test_runs (test_script_id)",
    "CREATE INDEX IF NOT EXISTS ix_anomalies_config_id ON anomalies (config_id)",
    "CREATE INDEX IF NOT EXISTS ix_anomalies_app_window ON anomalies (application_id, window_timestamp)",
)


async def ensure_indexes():
    """Create missing indexes. Failures are logged, never fatal at startup."""
    import logging

    from db.connection import engine

    log = logging.getLogger(__name__)
    for stmt in _INDEX_STATEMENTS:
        try:
            async with engine.begin() as conn:
                await conn.execute(text(stmt))
        except Exception as exc:  # table may not exist yet on a fresh DB
            log.warning("Skipping index DDL (%s): %s", stmt.split(" ON ")[0], exc)


if __name__ == "__main__":
    try:
        asyncio.run(init_models())
    except KeyboardInterrupt:
        print("\nProcess interrupted by user.")
