import json

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from db.connection import get_db
from db.models import Application, User
from packages.rca_engine.app.api.analysis import router as rca_analysis_router
from packages.rca_engine.app.api.health import router as rca_health_router
from services.auth.dependencies import get_current_user


async def require_record_ownership(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    """Analysis fans out to paid LLM providers with the record's data: only for
    signed-in users, and only for records of applications they own."""
    try:
        body = json.loads(await request.body() or b"{}")
    except ValueError:
        return  # let request validation answer with 422
    records = body.get("records") if isinstance(body, dict) else None
    if records is None and isinstance(body, dict):
        records = [body.get("record")]
    app_ids = set()
    for r in records or []:
        if isinstance(r, dict):
            try:
                app_ids.add(int(r.get("application_id")))
            except (TypeError, ValueError):
                return  # malformed: validation returns 422
    if not app_ids:
        return
    owned = await db.scalar(
        select(func.count()).select_from(Application).where(Application.id.in_(app_ids), Application.user_id == user.id)
    )
    if owned != len(app_ids):
        raise HTTPException(status_code=404, detail="Application not found or does not belong to your account.")


router = APIRouter()

router.include_router(rca_health_router, tags=["Root Cause Analysis"])
router.include_router(rca_analysis_router, tags=["Root Cause Analysis"], dependencies=[Depends(require_record_ownership)])
