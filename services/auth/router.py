import logging
import os

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from db.connection import get_db
from db.models import User

from . import schemas, service
from .dependencies import get_current_user
from .rate_limit import SlidingWindowLimiter, rate_limit_dependency

logger = logging.getLogger(__name__)
router = APIRouter()

_limiter = SlidingWindowLimiter(
    limit=int(os.getenv("AUTH_RATE_LIMIT_ATTEMPTS", "10")),
    window_seconds=int(os.getenv("AUTH_RATE_LIMIT_WINDOW_SECONDS", "60")),
)
_rate_limit = rate_limit_dependency(_limiter)


@router.post(
    "/signup",
    response_model=schemas.Token,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(_rate_limit)],
)
async def signup(user_data: schemas.UserSignUp, db: AsyncSession = Depends(get_db)):
    try:
        return await service.register_user(db, user_data)
    except service.EmailAlreadyRegistered as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc


@router.post(
    "/login",
    response_model=schemas.Token,
    dependencies=[Depends(_rate_limit)],
)
async def login(credentials: schemas.UserLogin, db: AsyncSession = Depends(get_db)):
    try:
        return await service.authenticate_user(db, credentials)
    except service.AuthError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


@router.get("/me", response_model=schemas.UserResponse)
async def me(current_user: User = Depends(get_current_user)):
    """Return the authenticated user's profile (lets the UI validate a stored token)."""
    return current_user
