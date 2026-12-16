"""JWT authentication + tenant authorisation for the comparison service.

Validates the HS* JWT issued by the main Chamora API (shared JWT_SECRET_KEY) and
verifies against Supabase that every application / cycle / endpoint a request
names belongs to the caller. Without this the service (which holds the Supabase
service key) would answer for any tenant's ids.
"""

import os
from typing import Iterable, List, Optional

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.supabase_client import get_supabase_client

_bearer = HTTPBearer(auto_error=False)
_ALGORITHM = (os.getenv("ALGORITHM") or "HS256").strip().strip('"').strip("'")


def _secret() -> str:
    secret = (os.getenv("JWT_SECRET_KEY") or "").strip().strip('"').strip("'")
    if len(secret) < 32:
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


def _owned_app_ids(user_id: int) -> set:
    rows = get_supabase_client().table("applications").select("id").eq("user_id", user_id).execute().data or []
    return {r["id"] for r in rows}


def _not_found(what: str) -> HTTPException:
    # Same response for "missing" and "not yours": no existence oracle.
    return HTTPException(status_code=404, detail=f"{what} not found")


def _assert_app_owner_sync(app_id: int, user_id: int) -> None:
    if app_id not in _owned_app_ids(user_id):
        raise _not_found("Application")


def _assert_cycles_owned_sync(cycle_ids: Iterable[int], user_id: int) -> None:
    ids = sorted(set(cycle_ids))
    sb = get_supabase_client()
    runs = sb.table("test_runs").select("id,test_script_id").in_("id", ids).execute().data or []
    if len(runs) != len(ids):
        raise _not_found("Test cycle")
    script_ids = sorted({r["test_script_id"] for r in runs})
    scripts = sb.table("test_scripts").select("id,application_id").in_("id", script_ids).execute().data or []
    owned = _owned_app_ids(user_id)
    if len(scripts) != len(script_ids) or any(s["application_id"] not in owned for s in scripts):
        raise _not_found("Test cycle")


def _assert_endpoints_owned_sync(endpoint_ids: Iterable[int], user_id: int) -> None:
    ids = sorted(set(endpoint_ids))
    rows = get_supabase_client().table("endpoints").select("id,application_id").in_("id", ids).execute().data or []
    owned = _owned_app_ids(user_id)
    if len(rows) != len(ids) or any(r["application_id"] not in owned for r in rows):
        raise _not_found("Endpoint")


async def assert_app_owner(app_id: int, user_id: int) -> None:
    await run_in_threadpool(_assert_app_owner_sync, app_id, user_id)


async def assert_cycles_owned(cycle_ids: List[int], user_id: int) -> None:
    await run_in_threadpool(_assert_cycles_owned_sync, cycle_ids, user_id)


async def assert_endpoints_owned(endpoint_ids: List[int], user_id: int) -> None:
    await run_in_threadpool(_assert_endpoints_owned_sync, endpoint_ids, user_id)


async def owned_app_ids(user_id: int) -> set:
    return await run_in_threadpool(_owned_app_ids, user_id)
