import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException

from ..core.auth import require_app_access
from ..schemas.dashboard import DashboardResponse
from ..services.application_context_service import get_application_context
from ..services.dashboard_service import get_dashboard_data

logger = logging.getLogger(__name__)
router = APIRouter()


@router.get("/{app_id}", response_model=DashboardResponse)
async def dashboard(app_id: str = Depends(require_app_access)):
    try:
        return await asyncio.to_thread(get_dashboard_data, app_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    except Exception:
        logger.exception("Dashboard load failed (app_id=%s)", app_id)
        raise HTTPException(status_code=500, detail="Dashboard load failed") from None


@router.get("/{app_id}/health")
async def dashboard_health(app_id: str = Depends(require_app_access)):
    try:
        data = await asyncio.to_thread(get_dashboard_data, app_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    except Exception:
        logger.exception("Dashboard health check failed (app_id=%s)", app_id)
        raise HTTPException(status_code=500, detail="Health check failed") from None
    return {
        "status": "ok",
        "app_id": app_id,
        "checks": {
            "application": bool(data.get("application")),
            "metrics": bool(data.get("metrics")),
            "containers": bool(data.get("containers")),
            "tech_stack": bool(data.get("tech_stack")),
            "anomaly": bool(data.get("anomaly")),
        },
    }


@router.get("/{app_id}/context-check")
async def context_check(app_id: str = Depends(require_app_access)):
    try:
        context = await asyncio.to_thread(get_application_context, app_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e)) from None
    except Exception:
        logger.exception("Context check failed (app_id=%s)", app_id)
        raise HTTPException(status_code=500, detail="Context check failed") from None
    # The context embeds the owner's e-mail for prompt building; never return it.
    context.pop("user_email", None)
    return context
