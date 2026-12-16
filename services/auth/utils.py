import hashlib
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict
from zoneinfo import ZoneInfoNotFoundError, available_timezones

import bcrypt
import jwt
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger(__name__)

# Placeholder values that ship in documentation / .env.example. Refusing them
# means a deployment can never silently run with a publicly known signing key.
_INSECURE_SECRETS = {
    "",
    "custom-secret-key-for-chamora-project",
    "changeme",
    "secret",
}
_MIN_SECRET_LENGTH = 32
_ALLOWED_ALGORITHMS = {"HS256", "HS384", "HS512"}


def _load_secret() -> str:
    secret = (os.getenv("JWT_SECRET_KEY") or "").strip().strip('"').strip("'")
    if secret in _INSECURE_SECRETS or len(secret) < _MIN_SECRET_LENGTH:
        raise RuntimeError(
            "JWT_SECRET_KEY is missing, too short (<32 chars) or a known placeholder. "
            'Generate one with: python -c "import secrets; print(secrets.token_urlsafe(48))"'
        )
    return secret


def _load_algorithm() -> str:
    algorithm = (os.getenv("ALGORITHM") or "HS256").strip().strip('"').strip("'")
    if algorithm not in _ALLOWED_ALGORITHMS:
        raise RuntimeError(f"ALGORITHM must be one of {sorted(_ALLOWED_ALGORITHMS)}")
    return algorithm


SECRET_KEY = _load_secret()
ALGORITHM = _load_algorithm()
ACCESS_TOKEN_EXPIRE_MINUTES = int((os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES") or "60").strip().strip('"'))

_VALID_TIMEZONES = None


def normalize_timezone(value: str | None) -> str:
    """Return a valid IANA zone name, falling back to UTC for anything else."""
    global _VALID_TIMEZONES
    if not value:
        return "UTC"
    if _VALID_TIMEZONES is None:
        try:
            _VALID_TIMEZONES = available_timezones()
        except ZoneInfoNotFoundError:  # pragma: no cover - tzdata missing
            _VALID_TIMEZONES = {"UTC"}
    return value if value in _VALID_TIMEZONES else "UTC"


def _prehash(password: str) -> bytes:
    # bcrypt silently truncates at 72 bytes; hashing first (and base64/hex
    # encoding) keeps long passwords fully significant and NUL-byte safe.
    return hashlib.sha256(password.encode("utf-8")).hexdigest().encode("utf-8")


def hash_password(password: str) -> str:
    return bcrypt.hashpw(_prehash(password), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(_prehash(plain_password), hashed_password.encode("utf-8"))
    except ValueError:
        logger.warning("Stored password hash is malformed")
        return False


# Used to equalise login timing when the account does not exist, so response
# time does not reveal which e-mail addresses are registered.
DUMMY_HASH = hash_password("chamora-timing-equaliser")


def create_access_token(data: Dict[str, Any]) -> str:
    now = datetime.now(timezone.utc)
    to_encode = data.copy()
    to_encode.update(
        {
            "iat": now,
            "exp": now + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
        }
    )
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
