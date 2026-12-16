import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from db.connection import get_db
from db.models import User

from .utils import ALGORITHM, SECRET_KEY, normalize_timezone

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="api/v1/auth/login")

_CREDENTIALS_EXCEPTION = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Could not validate credentials",
    headers={"WWW-Authenticate": "Bearer"},
)


def decode_token(token: str) -> dict:
    """Validate signature + expiry and return the claims, or raise 401."""
    try:
        return jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM],
            options={"require": ["exp", "sub"]},
        )
    except jwt.PyJWTError:
        raise _CREDENTIALS_EXCEPTION from None


async def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    payload = decode_token(token)

    try:
        user_id = int(payload["sub"])
    except (TypeError, ValueError):
        raise _CREDENTIALS_EXCEPTION from None

    user = await db.scalar(select(User).where(User.id == user_id))
    if user is None:
        raise _CREDENTIALS_EXCEPTION

    # Not a mapped column – a per-request convenience read from the JWT.
    user.timezone = normalize_timezone(payload.get("timezone"))
    return user
