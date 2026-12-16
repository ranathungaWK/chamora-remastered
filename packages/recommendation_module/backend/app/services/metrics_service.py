import logging
from typing import Optional

import requests

from ..core.config import settings

logger = logging.getLogger(__name__)

_GB = 1024**3


def _escape(value: str) -> str:
    return str(value).replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


def _query_victoria_metrics(base_url: str, query: str):
    response = requests.get(base_url, params={"query": query}, timeout=5, allow_redirects=False)
    response.raise_for_status()
    return response.json()


def _first_value(payload: dict) -> Optional[float]:
    result = payload.get("data", {}).get("result", [])
    return float(result[0]["value"][1]) if result else None


def unavailable_metrics() -> dict:
    """Explicit 'no data' marker. Never fabricate numbers: they are shown to the
    user and fed to the LLM as facts."""
    return {
        "cpu_percent": None,
        "memory_percent": None,
        "memory_used": None,
        "memory_total": None,
        "source": "unavailable",
    }


def get_application_metrics(
    app_id: str,
    container_name: Optional[str] = None,
    victoria_metrics_url: Optional[str] = None,
) -> dict:
    """Live container metrics from the application's own VictoriaMetrics, or an
    explicit 'unavailable' marker when they can't be read."""
    base_url = (victoria_metrics_url or "").strip()
    if not base_url and settings.VICTORIA_METRICS_URL:
        base_url = f"{settings.VICTORIA_METRICS_URL.rstrip('/')}/api/v1/query"
    if not base_url or not container_name:
        return unavailable_metrics()
    if "://" not in base_url:
        base_url = f"http://{base_url}"

    selector = f'{{container_label_com_docker_compose_service="{_escape(container_name)}"}}'
    try:
        cpu = _first_value(
            _query_victoria_metrics(base_url, f"sum(rate(container_cpu_usage_seconds_total{selector}[5m])) * 100")
        )
        used = _first_value(_query_victoria_metrics(base_url, f"sum(container_memory_usage_bytes{selector})"))
        limit = _first_value(_query_victoria_metrics(base_url, f"max(container_spec_memory_limit_bytes{selector})"))
    except (requests.RequestException, ValueError, KeyError, IndexError) as exc:
        logger.warning("Metrics query failed for app %s: %s", app_id, type(exc).__name__)
        return unavailable_metrics()

    if cpu is None and used is None:
        return unavailable_metrics()

    memory_percent = round(used / limit * 100, 2) if used is not None and limit and limit > 0 else None
    return {
        "cpu_percent": round(cpu, 2) if cpu is not None else None,
        "memory_percent": memory_percent,
        "memory_used": f"{used / _GB:.1f} GB" if used is not None else None,
        "memory_total": f"{limit / _GB:.1f} GB" if limit and limit > 0 else None,
        "source": "victoriametrics",
    }
