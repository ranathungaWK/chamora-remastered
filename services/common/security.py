"""Shared input-hardening helpers (URL validation, upload handling, PromQL escaping)."""

import ipaddress
import os
import re
import socket
import time
import uuid
from typing import Iterable, Optional
from urllib.parse import urlsplit

from fastapi import HTTPException, UploadFile

# Hostnames that expose cloud instance credentials. Internal service names
# (e.g. http://victoria:8428) must keep working, so only these are blocked.
_BLOCKED_HOSTNAMES = {
    "metadata.google.internal",
    "metadata",
    "metadata.azure.com",
    "instance-data",
}
_MAX_URL_LENGTH = 500


class UnsafeURLError(ValueError):
    pass


def normalize_http_url(value: Optional[str]) -> Optional[str]:
    """Validate a user-supplied monitoring / health URL and return it with a scheme.

    Rejects non-http(s) schemes, embedded credentials, and link-local / cloud
    metadata targets, which would turn the server into an SSRF proxy.
    Private (RFC1918) and loopback addresses stay allowed because monitored
    stacks commonly live on the same Docker network as Chamora.
    """
    if value is None:
        return None
    value = value.strip()
    if not value:
        return None
    if len(value) > _MAX_URL_LENGTH:
        raise UnsafeURLError(f"URL must be at most {_MAX_URL_LENGTH} characters")
    if re.search(r"[\s\x00-\x1f]", value):
        raise UnsafeURLError("URL must not contain whitespace or control characters")

    if "://" not in value:
        value = f"http://{value}"

    parts = urlsplit(value)
    if parts.scheme not in ("http", "https"):
        raise UnsafeURLError("URL scheme must be http or https")
    if parts.username or parts.password:
        raise UnsafeURLError("URL must not contain credentials")
    host = (parts.hostname or "").lower().rstrip(".")
    if not host:
        raise UnsafeURLError("URL must contain a host")
    try:
        parts.port  # noqa: B018 - raises ValueError on an invalid port
    except ValueError as exc:
        raise UnsafeURLError("URL contains an invalid port") from exc

    if host in _BLOCKED_HOSTNAMES:
        raise UnsafeURLError("URL points to a blocked host")
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        ip = None
    if ip is None and _is_legacy_ipv4(host):
        # 2852039166, 0xA9FEA9FE, 0251.0376.0251.0376 and "0" all reach an IP
        # through inet_aton; only the canonical dotted form is accepted.
        raise UnsafeURLError("Write IP addresses as four numbers, like 10.0.0.5")
    if ip is not None and _blocked_ip(ip):
        raise UnsafeURLError("URL points to a blocked address")
    return value


def _is_legacy_ipv4(host: str) -> bool:
    if not re.fullmatch(r"[0-9a-fx.]+", host):
        return False
    try:
        socket.inet_aton(host)
    except OSError:
        return False
    return True


def _blocked_ip(ip: "ipaddress.IPv4Address | ipaddress.IPv6Address") -> bool:
    ip = getattr(ip, "ipv4_mapped", None) or ip
    return ip.is_link_local or ip.is_unspecified or ip.is_multicast or ip.is_reserved


_RESOLVE_CACHE: dict[str, tuple[float, bool]] = {}
_RESOLVE_TTL = 60.0


def _resolves_to_blocked(host: str) -> bool:
    """True when any address the host resolves to is link-local/metadata etc.

    Catches names such as 169.254.169.254.nip.io that look harmless as text.
    Unresolvable names are allowed through: the request itself will fail.
    """
    now = time.monotonic()
    hit = _RESOLVE_CACHE.get(host)
    if hit and now - hit[0] < _RESOLVE_TTL:
        return hit[1]
    try:
        infos = socket.getaddrinfo(host, None)
        blocked = any(_blocked_ip(ipaddress.ip_address(i[4][0].split("%")[0])) for i in infos)
    except (OSError, ValueError):
        blocked = False
    if len(_RESOLVE_CACHE) > 1024:
        _RESOLVE_CACHE.clear()
    _RESOLVE_CACHE[host] = (now, blocked)
    return blocked


def safe_url_or_none(value: Optional[str]) -> Optional[str]:
    """Validate a URL right before the server requests it.

    Like normalize_http_url, but returns None instead of raising, and also
    resolves the host so a DNS name pointing at a blocked address is refused.
    """
    try:
        url = normalize_http_url(value)
    except UnsafeURLError:
        return None
    if url is None:
        return None
    host = (urlsplit(url).hostname or "").rstrip(".")
    if host and _resolves_to_blocked(host):
        return None
    return url


def escape_promql_label(value: str) -> str:
    """Escape a value for use inside a double-quoted PromQL label matcher."""
    return str(value).replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


_FILENAME_STRIP = re.compile(r"[^A-Za-z0-9._ -]")


def safe_filename(name: Optional[str], default: str = "file") -> str:
    """Return a storage/filesystem-safe base name (no paths, no odd characters)."""
    name = (name or "").replace("\\", "/").split("/")[-1].strip()
    name = _FILENAME_STRIP.sub("_", name).lstrip(".")[:120]
    return name or default


def unique_storage_name(name: str) -> str:
    """Prefix a safe name with a random token so uploads never collide or overwrite."""
    return f"{uuid.uuid4().hex[:12]}_{safe_filename(name)}"


async def read_upload_limited(
    file: UploadFile,
    max_bytes: int,
    allowed_extensions: Optional[Iterable[str]] = None,
) -> bytes:
    """Read an upload while enforcing an extension allow-list and a size cap."""
    if allowed_extensions is not None:
        ext = os.path.splitext(file.filename or "")[1].lower()
        allowed = {e.lower() for e in allowed_extensions}
        if ext not in allowed:
            raise HTTPException(
                status_code=415,
                detail=f"Unsupported file type. Allowed: {', '.join(sorted(allowed))}",
            )

    chunks, total = [], 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"File too large (max {max_bytes // (1024 * 1024)} MB)",
            )
        chunks.append(chunk)
    if total == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    return b"".join(chunks)
