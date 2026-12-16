import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
for p in (
    ROOT,
    ROOT / "packages" / "feature_builder",
    ROOT / "packages" / "rule_engine",
    ROOT / "packages" / "metrics_retriever",
):
    sys.path.insert(0, str(p))

# Must be set before any `db` / `services.auth` import (they validate config eagerly).
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key-that-is-definitely-long-enough-123")
os.environ.setdefault("DATABASE_URL", "postgresql://u:p@localhost:5432/test")
os.environ.setdefault("SUPABASE_URL", "http://localhost:54321")
os.environ.setdefault("SUPABASE_KEY", "test")
os.environ.setdefault("KAFKA_BOOTSTRAP_SERVERS", "localhost:9092")
