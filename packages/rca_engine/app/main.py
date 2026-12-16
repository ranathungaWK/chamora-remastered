"""
AI Performance Intelligent Engine - Root Cause Analysis API
FastAPI backend that exposes the LLM analysis engine as REST endpoints.
"""

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
import logging
from contextlib import asynccontextmanager

from .api import analysis, health
from .core.auth import get_current_user_id
from .core.config import settings

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info(f"Starting RCA Engine — LLM provider: {'Gemini' if settings.gemini_keys else 'Synthetic fallback'}")
    yield
    logger.info("Shutting down RCA Engine")


app = FastAPI(
    title="AI Performance RCA Engine",
    description="Root Cause Analysis API for ML model anomaly output",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(health.router, prefix="/api/v1", tags=["health"])
# Analysis triggers paid LLM calls, so it requires a valid Chamora JWT.
app.include_router(analysis.router, prefix="/api/v1", tags=["analysis"], dependencies=[Depends(get_current_user_id)])
