import os
from dotenv import load_dotenv

load_dotenv()


class Settings:
    # Kafka Connection (Using internal Docker network: kafka:29092)
    KAFKA_BOOTSTRAP_SERVERS: str = os.getenv("KAFKA_BOOTSTRAP_SERVERS", "kafka:29092")
    KAFKA_CONSUMER_GROUP: str = os.getenv("KAFKA_CONSUMER_GROUP", "chamora-rule-engine-v1")

    # We use a specific variable for the Rule Engine's input topic
    KAFKA_TOPIC_FEATURES: str = os.getenv("KAFKA_TOPIC_FEATURES", "processed_features")

    # Supabase Connection String. Normalised for asyncpg: a bare postgresql:// URL
    # makes SQLAlchemy pick the (uninstalled) psycopg2 driver and crash on start.
    DATABASE_URL: str = ""

    # Config / ML flags are cached to avoid hammering the DB; keep the TTLs short
    # so a user toggling a threshold or ML mode sees it take effect promptly.
    CONFIG_CACHE_TTL: int = int(os.getenv("CONFIG_CACHE_TTL", "60"))
    ML_CACHE_TTL: int = int(os.getenv("ML_CACHE_TTL", "300"))

    # A sustained fault re-triggers on every overlapping 3-sample window (every ~5s).
    # Suppress repeats of the same (config, root cause, severity) within this window.
    ANOMALY_COOLDOWN_SECONDS: int = int(os.getenv("ANOMALY_COOLDOWN_SECONDS", "30"))


_raw_db_url = (os.getenv("DATABASE_URL") or "").strip().strip('"').strip("'")
for _prefix in ("postgresql://", "postgres://"):
    if _raw_db_url.startswith(_prefix):
        _raw_db_url = _raw_db_url.replace(_prefix, "postgresql+asyncpg://", 1)
Settings.DATABASE_URL = _raw_db_url

settings = Settings()
