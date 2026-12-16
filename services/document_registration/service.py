from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from fastapi import UploadFile, HTTPException
from db.models import Document, Application
from fastapi.concurrency import run_in_threadpool
from db.supabase_client import get_supabase, BUCKET_APPLICATION_DOCUMENTS
from services.common.security import read_upload_limited, safe_filename, unique_storage_name
import logging
import os

logger = logging.getLogger(__name__)

MAX_DOCUMENT_BYTES = int(os.getenv("MAX_DOCUMENT_BYTES", str(10 * 1024 * 1024)))
# Only formats the RAG pipeline can actually index.
ALLOWED_DOCUMENT_EXTENSIONS = (".txt", ".md", ".pdf")


async def verify_application_ownership(db: AsyncSession, app_id: int, user_id: int) -> Application:
    """
    Ensures the application exists and belongs to the requesting user.
    Prevents users from uploading documents to other users' applications.
    """
    result = await db.execute(select(Application).where(Application.id == app_id, Application.user_id == user_id))
    application = result.scalar_one_or_none()

    if not application:
        raise HTTPException(status_code=404, detail="Application not found or does not belong to your account.")
    return application


async def upload_to_bucket(file: UploadFile, app_id: int) -> tuple[str, str]:
    """
    Validates and uploads a document to Supabase storage.
    Path format: applications/{app_id}/{random}_{safe_filename}
    Returns (storage_path, display_name).
    """
    content = await read_upload_limited(file, MAX_DOCUMENT_BYTES, ALLOWED_DOCUMENT_EXTENSIONS)
    display_name = safe_filename(file.filename, "document")
    bucket_path = f"applications/{app_id}/{unique_storage_name(display_name)}"

    def _upload():
        get_supabase().storage.from_(BUCKET_APPLICATION_DOCUMENTS).upload(
            path=bucket_path,
            file=content,
            file_options={"content-type": file.content_type or "application/octet-stream"},
        )

    try:
        await run_in_threadpool(_upload)
    except Exception:
        logger.exception("Document upload failed (app_id=%s)", app_id)
        raise HTTPException(status_code=502, detail="File upload failed. Please try again.") from None

    return bucket_path, display_name


async def register_document(db: AsyncSession, app_id: int, file: UploadFile, user_id: int) -> Document:
    # 1. Verify ownership before doing anything
    await verify_application_ownership(db, app_id, user_id)

    # 2. Upload to Supabase storage
    storage_path, display_name = await upload_to_bucket(file, app_id)

    # 3. Save record to DB
    db_document = Document(application_id=app_id, file_name=display_name, storage_path=storage_path)

    db.add(db_document)
    try:
        await db.commit()
    except Exception:
        await db.rollback()
        await run_in_threadpool(_remove_object, storage_path)  # avoid orphaned files
        raise
    await db.refresh(db_document)
    return db_document


def _remove_object(path: str) -> None:
    try:
        get_supabase().storage.from_(BUCKET_APPLICATION_DOCUMENTS).remove([path])
    except Exception:
        logger.warning("Could not remove storage object %s", path)


async def get_documents_for_application(db: AsyncSession, app_id: int, user_id: int) -> list[Document]:
    """Returns all documents for an application, verifying ownership first."""
    await verify_application_ownership(db, app_id, user_id)

    result = await db.execute(select(Document).where(Document.application_id == app_id))
    return result.scalars().all()


async def delete_document(db: AsyncSession, document_id: int, user_id: int) -> None:
    """Deletes document record from DB and file from Supabase storage."""
    # Ownership is enforced in the query itself: someone else's document id
    # is indistinguishable from a missing one (no existence oracle).
    document = await db.scalar(
        select(Document)
        .join(Application, Document.application_id == Application.id)
        .where(Document.id == document_id, Application.user_id == user_id)
    )
    if not document:
        raise HTTPException(status_code=404, detail="Document not found.")

    try:
        await run_in_threadpool(
            get_supabase().storage.from_(BUCKET_APPLICATION_DOCUMENTS).remove, [document.storage_path]
        )
    except Exception:
        logger.exception("Failed to delete storage object for document %s", document_id)
        raise HTTPException(status_code=502, detail="Failed to delete file from storage.") from None

    await db.delete(document)
    await db.commit()
