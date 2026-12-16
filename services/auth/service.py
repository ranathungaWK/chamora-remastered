import asyncio
import secrets

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from db.models import User
from services.auth.schemas import Token, UserLogin, UserSignUp
from services.auth.utils import (
    DUMMY_HASH,
    create_access_token,
    hash_password,
    normalize_timezone,
    verify_password,
)


class AuthError(Exception):
    """Raised for expected authentication / registration failures.

    The message is safe to show to API clients.
    """


class EmailAlreadyRegistered(AuthError):
    pass


class InvalidCredentials(AuthError):
    pass


async def _unique_username(db: AsyncSession, base: str) -> str:
    """`users.username` is UNIQUE, but display names are not (two people can be
    called "John Smith"). Disambiguate with a short random suffix."""
    candidate = base[:50]
    exists = await db.scalar(select(func.count()).select_from(User).where(User.username == candidate))
    if not exists:
        return candidate
    suffix = f"-{secrets.token_hex(2)}"
    return f"{base[: 50 - len(suffix)]}{suffix}"


async def register_user(db: AsyncSession, user_data: UserSignUp) -> Token:
    existing = await db.scalar(select(User.id).where(func.lower(User.email) == user_data.email))
    if existing:
        raise EmailAlreadyRegistered("A user with this email already exists")

    # bcrypt is CPU bound – keep it off the event loop.
    hashed = await asyncio.to_thread(hash_password, user_data.password)
    username = await _unique_username(db, user_data.full_name)

    new_user = User(username=username, email=user_data.email, hashed_password=hashed)
    db.add(new_user)
    try:
        await db.commit()
    except IntegrityError as exc:
        # Lost a race with a concurrent signup for the same e-mail / username.
        await db.rollback()
        raise EmailAlreadyRegistered("A user with this email already exists") from exc
    await db.refresh(new_user)

    access_token = create_access_token(
        data={"sub": str(new_user.id), "timezone": normalize_timezone(user_data.timezone)}
    )
    return Token(access_token=access_token, token_type="bearer")


async def authenticate_user(db: AsyncSession, login_data: UserLogin) -> Token:
    user = await db.scalar(select(User).where(func.lower(User.email) == login_data.email))

    # Always run one bcrypt comparison so unknown e-mails cost the same as bad passwords.
    stored_hash = user.hashed_password if user else DUMMY_HASH
    is_valid = await asyncio.to_thread(verify_password, login_data.password, stored_hash)

    if not user or not is_valid:
        raise InvalidCredentials("Invalid email or password")

    access_token = create_access_token(data={"sub": str(user.id), "timezone": normalize_timezone(login_data.timezone)})
    return Token(access_token=access_token, token_type="bearer")
