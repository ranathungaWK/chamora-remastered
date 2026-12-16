"""
Central configuration — reads from environment variables / .env file.
"""

from pydantic_settings import BaseSettings
from pydantic_settings import SettingsConfigDict
from typing import List


class Settings(BaseSettings):
    # Gemini LLM
    GEMINI_API_KEY: str = ""
    # Comma-separated list; keys are rotated round-robin and on 429/5xx so
    # free-tier rate limits on a single key don't take the analyzer down.
    GEMINI_API_KEYS: str = ""
    # Fast, non-preview model; the old default (gemini-2.0-flash) has been retired by Google.
    GEMINI_MODEL: str = "gemini-3.1-flash-lite"
    GEMINI_TIMEOUT: int = 30
    GEMINI_RPM_DELAY: float = 6.0  # seconds between calls on free tier (10 RPM)

    # Groq LLM
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-120b"

    # Ollama / Qwen LLM
    OLLAMA_API_URL: str = "http://host.docker.internal:11434"
    OLLAMA_MODEL: str = "qwen-sre:latest"

    # Analysis behaviour
    LLM_PROVIDER: str = "groq"  # "groq", "gemini", or "ollama"
    USE_LLM: bool = True  # False = synthetic rule-based only
    LLM_CONFIDENCE_FLOOR: float = 0.0  # reject LLM results below this
    GUARDRAILS_ENABLED: bool = False  # SRE guardrails that validate LLM output

    # Metric thresholds (tune per SLA)
    THRESHOLD_LATENCY_P95: float = 0.05  # 50 ms
    THRESHOLD_ERROR_RATE: float = 0.01  # 1 %
    THRESHOLD_CPU_USAGE: float = 0.85  # 85 %
    THRESHOLD_MEMORY_BYTES: float = 67_858_432  # 67,858,432 bytes (~64.7 MB)
    THRESHOLD_MEMORY_PRESSURE: float = 0.80
    THRESHOLD_MEMORY_GROWTH: float = 50_000_000  # 50 MB/s
    THRESHOLD_DISK_IO: float = 0.80
    THRESHOLD_CPU_NODE_RATIO: float = 0.90
    THRESHOLD_FAILURE_STREAK: int = 5

    # API
    # Restrict in production, e.g. CORS_ORIGINS='["https://app.example.com"]'
    CORS_ORIGINS: List[str] = ["http://localhost:5173", "http://localhost:3000"]

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def gemini_keys(self) -> List[str]:
        keys = [k.strip() for k in self.GEMINI_API_KEYS.split(",") if k.strip()]
        if self.GEMINI_API_KEY and self.GEMINI_API_KEY not in keys:
            keys.insert(0, self.GEMINI_API_KEY)
        return keys


settings = Settings()
