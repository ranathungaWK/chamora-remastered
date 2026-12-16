"""LLM access for the recommendation module.

Primary provider is Groq; Gemini (multi-key, rotated) is the fallback. The
public function name is kept for backwards compatibility with callers.
"""

import itertools
import logging
import threading
import time

import requests

try:
    from groq import Groq
except ImportError:  # optional dependency in environments that use synthetic fallback
    Groq = None

from ..core.config import settings

logger = logging.getLogger(__name__)

_gemini_lock = threading.Lock()
_gemini_cycle = itertools.cycle(settings.GEMINI_API_KEYS) if settings.GEMINI_API_KEYS else None


def get_groq_client():
    if Groq is None:
        raise ValueError("Groq client is not available in this environment")

    if not settings.GROQ_API_KEY:
        raise ValueError("GROQ_API_KEY is not configured in .env")
    return Groq(api_key=settings.GROQ_API_KEY, timeout=settings.LLM_TIMEOUT, max_retries=1)


def _call_groq(system_prompt: str, user_prompt: str) -> str:
    client = get_groq_client()
    response = client.chat.completions.create(
        model=settings.GROQ_MODEL,
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        temperature=0.4,
        max_tokens=700,
        reasoning_effort="medium",
    )

    message = response.choices[0].message
    content = (message.content or "").strip()

    if not content:
        reasoning = getattr(message, "reasoning", None)
        if reasoning:
            content = reasoning.strip()
    return content


def _call_gemini(system_prompt: str, user_prompt: str) -> str:
    if not _gemini_cycle:
        raise ValueError("No GEMINI_API_KEYS configured")

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent"
    payload = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {"temperature": 0.4, "maxOutputTokens": 2048},
    }
    attempts = max(2, len(settings.GEMINI_API_KEYS) * 2)
    last_error = None
    for attempt in range(attempts):
        with _gemini_lock:
            key = next(_gemini_cycle)
        try:
            # Key in a header, never in the URL, so it can't leak via access logs.
            resp = requests.post(url, json=payload, headers={"x-goog-api-key": key}, timeout=settings.LLM_TIMEOUT)
            if resp.status_code in (429, 500, 502, 503, 504):
                last_error = f"HTTP {resp.status_code}"
                time.sleep(min(0.5 * 2**attempt, 4))
                continue
            resp.raise_for_status()
            parts = resp.json()["candidates"][0]["content"]["parts"]
            return "".join(p.get("text", "") for p in parts).strip()
        except requests.RequestException as exc:
            last_error = type(exc).__name__
            time.sleep(min(0.5 * 2**attempt, 4))
    raise RuntimeError(f"Gemini request failed after {attempts} attempts ({last_error})")


def generate_llm_response(system_prompt: str, user_prompt: str) -> str:
    """Return the model's answer, trying Groq first and Gemini second.

    Raises only if every configured provider fails; callers already have
    deterministic fallbacks for that case. Prompts are never logged (they
    contain application data).
    """
    errors = []
    if settings.GROQ_API_KEY:
        try:
            content = _call_groq(system_prompt, user_prompt)
            if content:
                return content
        except Exception as exc:
            errors.append(f"groq: {type(exc).__name__}")
            logger.warning("Groq call failed (%s); trying fallback provider", type(exc).__name__)

    if settings.GEMINI_API_KEYS:
        try:
            content = _call_gemini(system_prompt, user_prompt)
            if content:
                return content
        except Exception as exc:
            errors.append(f"gemini: {exc}")
            logger.warning("Gemini call failed: %s", exc)

    if not errors:
        raise ValueError("No LLM provider is configured (set GROQ_API_KEY or GEMINI_API_KEYS)")
    return ""
