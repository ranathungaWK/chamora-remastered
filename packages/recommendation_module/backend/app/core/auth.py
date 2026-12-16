"""JWT authentication + per-application authorisation for the Recommendation API.

This module is mounted both inside the main Chamora API and as a standalone
service, so it validates the same HS* JWT (JWT_SECRET_KEY) the main API issues
and checks application ownership directly against Supabase.
"""

import os
from typing import Optional

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .supabase_client import get_supabase_client

_bearer = HTTPBearer(auto_error=False)
_ALGORITHM = (os.getenv("ALGORITHM") or "HS256").strip().strip('"').strip("'")


def _secret() -> str:
    secret = (os.getenv("JWT_SECRET_KEY") or "").strip().strip('"').strip("'")
    if len(secret) < 32:
        # Fail closed: never accept tokens signed with a missing/weak key.
        raise HTTPException(status_code=503, detail="Authentication is not configured")
    return secret


def get_current_user_id(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
) -> int:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None:
        raise unauthorized
    try:
        payload = jwt.decode(
            credentials.credentials,
            _secret(),
            algorithms=[_ALGORITHM],
            options={"require": ["exp", "sub"]},
        )
        return int(payload["sub"])
    except (jwt.PyJWTError, TypeError, ValueError):
        raise unauthorized from None


def assert_app_owner(app_id, user_id: int) -> None:
    """404 unless the application exists AND belongs to the user (no existence oracle)."""
    try:
        app_id_int = int(app_id)
    except (TypeError, ValueError):
        raise HTTPException(status_code=404, detail="Application not found") from None

    result = (
        get_supabase_client()
        .table("applications")
        .select("id")
        .eq("id", app_id_int)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    if not result.data:
        raise HTTPException(status_code=404, detail="Application not found")


def require_app_access(app_id: str, user_id: int = Depends(get_current_user_id)) -> str:
    """Dependency: authenticated caller must own `app_id` (path parameter)."""
    assert_app_owner(app_id, user_id)
    return app_id
