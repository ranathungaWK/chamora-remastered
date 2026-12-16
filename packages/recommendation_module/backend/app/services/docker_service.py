import logging
from typing import Iterable, Optional

try:
    import docker
except ImportError:  # optional dependency in environments without Docker SDK
    docker = None

from ..core.config import settings

logger = logging.getLogger(__name__)

_COMPOSE_SERVICE_LABEL = "com.docker.compose.service"


def get_running_containers(app_id: str, container_names: Optional[Iterable[str]] = None) -> list:
    """
    Reads running containers from the local Docker daemon.

    Only containers belonging to the application (matched by the registered
    container/compose-service names) are returned, so one tenant never sees
    another tenant's containers. Environment variables are intentionally NOT
    returned: they routinely hold database passwords and API keys, and this
    data is sent to an LLM and over the API.

    Returns [] (never invented demo data) when Docker is unavailable.
    """
    wanted = {n.strip().lower() for n in (container_names or []) if n and n.strip()}
    if not wanted:
        return []

    if docker is None:
        logger.debug("Docker SDK not installed; no container info for app %s", app_id)
        return []

    try:
        client = docker.from_env(timeout=settings.DOCKER_TIMEOUT)
        results = []
        for c in client.containers.list():
            config = c.attrs.get("Config", {}) or {}
            labels = config.get("Labels", {}) or {}
            service = (labels.get(_COMPOSE_SERVICE_LABEL) or "").lower()
            if c.name.lower() not in wanted and service not in wanted:
                continue
            results.append(
                {
                    "name": c.name,
                    "image": config.get("Image", "unknown"),
                    "status": c.status,
                    "labels": {},
                    "environment": {},
                }
            )
        return results
    except Exception as exc:
        logger.warning("Docker query failed for app %s: %s", app_id, type(exc).__name__)
        return []
