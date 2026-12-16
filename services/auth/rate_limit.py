"""Small in-process sliding-window rate limiter for brute-force protection.

This is intentionally dependency-free. It is per-process, so with several
uvicorn workers the effective limit is `limit * workers`; put a shared limiter
(e.g. Redis / the API gateway) in front for multi-replica deployments.
"""

import os
import time
from collections import defaultdict, deque
from threading import Lock
from typing import Deque, Dict

from fastapi import HTTPException, Request, status


class SlidingWindowLimiter:
    def __init__(self, limit: int, window_seconds: int, max_keys: int = 10_000):
        self.limit = limit
        self.window = window_seconds
        self.max_keys = max_keys
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def check(self, key: str) -> int:
        """Record a hit. Returns 0 if allowed, else seconds until retry."""
        now = time.monotonic()
        with self._lock:
            if len(self._hits) > self.max_keys:
                self._evict(now)
            hits = self._hits[key]
            while hits and now - hits[0] > self.window:
                hits.popleft()
            if len(hits) >= self.limit:
                return max(1, int(self.window - (now - hits[0])))
            hits.append(now)
            return 0

    def reset(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)

    def _evict(self, now: float) -> None:
        for k in [k for k, v in self._hits.items() if not v or now - v[-1] > self.window]:
            del self._hits[k]


_TRUST_PROXY = os.getenv("TRUST_PROXY_HEADERS", "false").lower() in ("1", "true", "yes")


def client_ip(request: Request) -> str:
    # X-Forwarded-For is client-controlled unless a trusted reverse proxy sets it,
    # so it is only honoured when TRUST_PROXY_HEADERS=true.
    forwarded = request.headers.get("x-forwarded-for") if _TRUST_PROXY else None
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def rate_limit_dependency(limiter: SlidingWindowLimiter):
    async def _dep(request: Request) -> None:
        retry_after = limiter.check(f"{request.url.path}:{client_ip(request)}")
        if retry_after:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many attempts. Please try again later.",
                headers={"Retry-After": str(retry_after)},
            )

    return _dep
