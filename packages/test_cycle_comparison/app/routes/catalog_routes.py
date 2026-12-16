import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from app.core.auth import assert_app_owner, get_current_user_id, owned_app_ids
from app.services.metric_catalog import catalog

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/metric-catalog", tags=["Metric Catalog"])


@router.get("")
async def get_metric_catalog(
    application_id: int = Query(..., gt=0),
    user_id: int = Depends(get_current_user_id),
):
    """
    Return the discovered metric catalog for an application.

    The list is per-tenant — it reflects what the app's VictoriaMetrics
    actually exposes, decorated with metadata for the comparison flow.
    """
    await assert_app_owner(application_id, user_id)
    try:
        entries = await catalog.get_for_app(application_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception:
        logger.exception("Catalog discovery failed for application %s", application_id)
        raise HTTPException(status_code=500, detail="Catalog discovery failed")

    categories = sorted({m["category"] for m in entries})
    curated_count = sum(1 for m in entries if m["source"] == "curated")

    return {
        "application_id": application_id,
        "total": len(entries),
        "curated_count": curated_count,
        "inferred_count": len(entries) - curated_count,
        "categories": categories,
        "metrics": entries,
    }


@router.delete("/cache", status_code=204)
async def invalidate_catalog_cache(
    application_id: Optional[int] = Query(None, gt=0),
    user_id: int = Depends(get_current_user_id),
):
    """Drop the cached catalog. Pass `application_id` to scope, or omit to clear all of YOUR apps."""
    if application_id is not None:
        await assert_app_owner(application_id, user_id)
        catalog.invalidate(application_id)
    else:
        for app_id in await owned_app_ids(user_id):
            catalog.invalidate(app_id)
