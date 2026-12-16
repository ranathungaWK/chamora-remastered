import logging
import os

from fastapi import HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from db.models import Application, TestScript
from db.supabase_client import BUCKET_TEST_SCRIPTS, get_supabase
from services.common.security import read_upload_limited, safe_filename, unique_storage_name

logger = logging.getLogger(__name__)

MAX_SCRIPT_BYTES = int(os.getenv("MAX_TEST_SCRIPT_BYTES", str(2 * 1024 * 1024)))
ALLOWED_SCRIPT_EXTENSIONS = (".js",)


async def assert_application_owner(db: AsyncSession, app_id: int, user_id: int) -> None:
    owned = await db.scalar(select(Application.id).where(Application.id == app_id, Application.user_id == user_id))
    if owned is None:
        raise HTTPException(status_code=404, detail="Application not found or does not belong to your account.")


async def store_script(app_id: int, file: UploadFile) -> tuple[str, str]:
    """Validate + upload a k6 script. Returns (storage_path, safe_display_name)."""
    content = await read_upload_limited(file, MAX_SCRIPT_BYTES, ALLOWED_SCRIPT_EXTENSIONS)
    display_name = safe_filename(file.filename, "script.js")
    bucket_path = f"apps/{app_id}/scripts/{unique_storage_name(display_name)}"

    def _upload():
        get_supabase().storage.from_(BUCKET_TEST_SCRIPTS).upload(
            path=bucket_path,
            file=content,
            file_options={"content-type": "application/javascript"},
        )

    try:
        # supabase-py is synchronous; keep it off the event loop.
        await run_in_threadpool(_upload)
    except Exception:
        logger.exception("Script upload to storage failed (app_id=%s)", app_id)
        raise HTTPException(status_code=502, detail="Script upload failed. Please try again.") from None
    return bucket_path, display_name


async def register_script(
    db: AsyncSession, app_id: int, script_name: str, file: UploadFile, user_id: int
) -> TestScript:
    await assert_application_owner(db, app_id, user_id)
    storage_path, display_name = await store_script(app_id, file)

    db_script = TestScript(
        application_id=app_id,
        script_name=safe_filename(script_name, display_name),
        storage_path=storage_path,
    )
    db.add(db_script)
    try:
        await db.commit()
    except Exception:
        await db.rollback()
        # Don't leave an orphaned object in the bucket.
        await run_in_threadpool(_remove_quietly, storage_path)
        raise
    await db.refresh(db_script)
    return db_script


def _remove_quietly(path: str) -> None:
    try:
        get_supabase().storage.from_(BUCKET_TEST_SCRIPTS).remove([path])
    except Exception:
        logger.warning("Could not clean up orphaned object %s", path)
