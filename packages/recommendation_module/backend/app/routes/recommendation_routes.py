"""
router.py  (recommendations)

Mount under: /api/v1/reports
Exposes:     POST /api/v1/reports/{application_id}/recommendations

The frontend ReportPage POSTs the compact `findings` payload it computed from the
detected anomalies; we return grounded, specific recommendations.
"""

import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from typing import Any, Optional

from ..core.auth import assert_app_owner, get_current_user_id
from ..services.recommendation_service import generate_recommendations

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/reports", tags=["reports"])


# ---- Request / response models -------------------------------------------------


class Totals(BaseModel):
    detections: int = 0
    critical: int = 0
    warning: int = 0


class Signals(BaseModel):
    peak_memory_pressure: Optional[float] = None
    baseline_memory_pressure: Optional[float] = None
    max_error_rate: Optional[float] = None
    timeouts: Optional[int] = None
    restarts: Optional[int] = None
    restarts_new_vs_baseline: Optional[bool] = None
    latency_p95_regression_pct: Optional[float] = None


class Findings(BaseModel):
    app_id: Optional[Any] = None
    totals: Optional[Totals] = None
    signals: Optional[Signals] = None
    top_incidents: Optional[list[dict]] = Field(default=None, max_length=20)


class Recommendation(BaseModel):
    title: str
    priority: str
    observation: str = ""
    likely_cause: str = ""
    actions: list[str] = []
    addresses: str = ""


class RecommendationsResponse(BaseModel):
    recommendations: list[Recommendation]
    source: str  # "llm" | "fallback"


# ---- Endpoint ------------------------------------------------------------------


@router.post("/{application_id}/recommendations", response_model=RecommendationsResponse)
def recommendations(
    application_id: int,
    findings: Findings,
    user_id: int = Depends(get_current_user_id),
):
    assert_app_owner(application_id, user_id)
    try:
        result = generate_recommendations(
            app_id=application_id,
            findings=findings.model_dump(exclude_none=True),
        )
        return result
    except Exception:
        # Never 500 the report over recommendations; surface a clean message.
        logger.exception("Recommendation generation failed (app_id=%s)", application_id)
        raise HTTPException(status_code=502, detail="Recommendation generation failed") from None
