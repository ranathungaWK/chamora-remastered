import logging
import time

logger = logging.getLogger(__name__)


class FeatureTransformer:
    def __init__(self):
        # State store keyed by config_id — guaranteed unique per endpoint config
        # { config_id: { "mem": X, "ts": Y, "start_time": Z, "streak": S } }
        self.state = {}

    def transform(self, data: dict) -> dict:
        app_id = data.get("application_id")
        endpoint_id = data.get("endpoint_id")
        config_id = data.get("config_id")
        raw = data.get("metrics", {})
        now = data.get("timestamp", time.time())

        logger.debug("Processing raw metrics for config %s", config_id)

        def safe_get(key, default=0.0):
            val = raw.get(key)
            return val if isinstance(val, (int, float)) and not isinstance(val, bool) else default

        def maybe(key):
            """None when the scrape did not return this metric (a gap, not a zero)."""
            val = raw.get(key)
            return val if isinstance(val, (int, float)) and not isinstance(val, bool) else None

        prev = self.state.get(config_id, {})

        # A scrape gap used to be treated as 0, which produced a huge negative memory
        # growth, then a huge positive one (and a false restart flag) on the next
        # good sample. Missing values now carry the previous state forward instead.
        m_obs = maybe("container_memory_usage_bytes")
        st_obs = maybe("container_start_time_seconds")

        # 1. Memory Growth Rate
        m_prev = prev.get("mem")
        if m_obs is not None and m_prev is not None:
            dt = max(0.1, now - prev.get("ts", now - 1))
            mem_growth = (m_obs - m_prev) / dt
        else:
            mem_growth = 0.0
        m_t = m_obs if m_obs is not None else (m_prev if m_prev is not None else 0.0)

        # 2. Restart Flag (container start time moved forward)
        st_prev = prev.get("start_time")
        restart = 1 if (st_obs is not None and st_prev is not None and st_obs > st_prev) else 0
        st_t = st_obs if st_obs is not None else st_prev

        # 3. Memory Pressure
        node_avail = safe_get("node_memory_MemAvailable_bytes")
        mem_pressure = m_t / node_avail if node_avail > 0 else 0.0

        # 4. CPU Ratio
        c_cpu = safe_get("cpu_usage_rate")
        n_cpu = safe_get("node_cpu_total")
        cpu_ratio = c_cpu / n_cpu if n_cpu > 0 else 0.0

        # 5. Failure Streak
        success = safe_get("probe_success", default=1.0)
        prev_streak = prev.get("streak", 0)
        current_streak = prev_streak + 1 if success == 0 else 0

        # ✅ Update state under config_id — never None
        self.state[config_id] = {
            "mem": m_obs if m_obs is not None else m_prev,
            "ts": now if m_obs is not None else prev.get("ts", now),
            "start_time": st_t,
            "streak": current_streak,
        }

        processed_payload = {
            "application_id": app_id,
            "config_id": config_id,
            "endpoint_id": endpoint_id,
            "timestamp": now,
            "features": {
                "latency_p95": safe_get("latency_p95"),
                "latency_std": safe_get("latency_std"),
                "error_rate": safe_get("error_rate"),
                "cpu_usage_rate": c_cpu,
                "memory_usage": safe_get("memory_usage_avg"),
                "net_throughput": safe_get("net_throughput"),
                "disk_io_rate": safe_get("disk_io_rate"),
                "memory_growth_rate": mem_growth,
                "restart_flag": restart,
                "memory_pressure": mem_pressure,
                "cpu_container_vs_node_ratio": cpu_ratio,
                "failure_streak": current_streak,
            },
        }

        logger.debug("12 features built for config %s", config_id)
        return processed_payload
