import asyncio
import json
import logging
import sys
import time

from .judge import SlidingWindowJudge
from .db_manager import RuleDBManager
from .config import settings
from .kafka_utils import consumer

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
logger = logging.getLogger("rule-engine")


async def start_engine():
    judge = SlidingWindowJudge()
    db = RuleDBManager()
    last_alert: dict = {}  # (config_id, root_cause, severity) -> monotonic time

    logger.info("Rule Engine Online. Listening for 'processed_features'...")

    try:
        while True:
            # poll() blocks for up to 1s; run it in a thread so the event loop (and the
            # asyncpg pool's housekeeping) is never stalled.
            msg = await asyncio.to_thread(consumer.poll, 1.0)

            if msg is None:
                continue
            if msg.error():
                logger.error(f"Kafka error: {msg.error()}")
                continue

            try:
                data = json.loads(msg.value().decode("utf-8"))

                application_id = data.get("application_id")
                endpoint_id = data.get("endpoint_id")
                config_id = data.get("config_id")

                # ✅ Validate all three required fields
                if not application_id or not endpoint_id or not config_id:
                    logger.warning(
                        f"Packet missing required fields. "
                        f"application_id={application_id}, "
                        f"endpoint_id={endpoint_id}, "
                        f"config_id={config_id}. Skipping."
                    )
                    continue

                # Fetch config by endpoint_id
                cfg = await db.get_config(endpoint_id)
                if not cfg:
                    logger.warning(f"No active config for endpoint_id={endpoint_id}. Skipping.")
                    continue

                if not cfg.is_active:
                    continue

                ml_active = await db.is_ml_inference_enabled(config_id)
                promoted_model = await db.get_latest_promoted_ml_model(config_id)
                if ml_active and promoted_model:
                    logger.debug(
                        f"🤖 ML inference enabled and promoted model available for Config {config_id}. "
                        f"Suppressing rule-based detection using model_version={promoted_model.model_version}."
                    )
                    continue

                if ml_active and not promoted_model:
                    logger.warning(
                        f"⚠️ ML inference is enabled for Config {config_id}, but no promoted model was found. "
                        "Rule-based detection remains active."
                    )

                # ✅ Window buffer keyed by config_id — isolates each endpoint
                verdict = judge.evaluate(config_id, data, cfg)

                if verdict:
                    key = (config_id, verdict["root_cause"], verdict["severity"])
                    now = time.monotonic()
                    if now - last_alert.get(key, -1e9) < settings.ANOMALY_COOLDOWN_SECONDS:
                        continue
                    last_alert[key] = now
                    await db.save_anomaly(verdict)

                    status_icon = "🔴" if verdict["severity"] == "CRITICAL" else "🟡"
                    logger.warning(
                        f"{status_icon} {verdict['severity']} DETECTED | "
                        f"App: {application_id} | "
                        f"Config: {config_id} | "
                        f"Endpoint: {endpoint_id} | "
                        f"Cause: {verdict['root_cause']} | "
                        f"Score: {verdict['score']}"
                    )

            except json.JSONDecodeError:
                logger.error("Failed to decode Kafka message as JSON.")
            except Exception as e:
                logger.exception(f"Unexpected error processing message: {e}")

    except KeyboardInterrupt:
        logger.info("Rule Engine shutting down gracefully...")
    finally:
        consumer.close()
        await db.close()
        logger.info("Kafka consumer closed.")


if __name__ == "__main__":
    try:
        asyncio.run(start_engine())
    except KeyboardInterrupt:
        pass
