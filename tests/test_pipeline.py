from types import SimpleNamespace

from feature_builder.transformer import FeatureTransformer
from rule_engine.judge import SlidingWindowJudge


def raw(ts, mem=100e6, start=1000.0, **extra):
    m = {
        "container_memory_usage_bytes": mem,
        "container_start_time_seconds": start,
        "node_memory_MemAvailable_bytes": 1e9,
        "probe_success": 1.0,
    }
    m.update(extra)
    return {
        "application_id": 1,
        "config_id": 1,
        "endpoint_id": 1,
        "timestamp": ts,
        "metrics": {k: v for k, v in m.items() if v is not None},
    }


def test_scrape_gap_does_not_create_false_restart_or_memory_spike():
    t = FeatureTransformer()
    t.transform(raw(0))
    gap = t.transform(raw(5, mem=None, start=None))  # metrics missing this cycle
    after = t.transform(raw(10))  # healthy again
    for f in (gap["features"], after["features"]):
        assert f["restart_flag"] == 0
        assert abs(f["memory_growth_rate"]) < 1.0  # was ±1e8 B/s before the fix


def test_real_restart_still_detected():
    t = FeatureTransformer()
    t.transform(raw(0, start=1000))
    assert t.transform(raw(5, start=1004))["features"]["restart_flag"] == 1


def test_failure_streak_counts_and_resets():
    t = FeatureTransformer()
    s = [t.transform(raw(i * 5, probe_success=v))["features"]["failure_streak"] for i, v in enumerate([0, 0, 1])]
    assert s == [1, 2, 0]


CFG = SimpleNamespace(
    latency_threshold=1.5,
    error_rate_threshold=0.05,
    failure_streak_limit=3,
    cpu_usage_threshold=0.8,
    memory_pressure_threshold=0.9,
    disk_io_threshold=0.7,
    cpu_node_ratio_threshold=0.5,
)


def packet(ts, **f):
    base = dict(
        latency_p95=0.1,
        latency_std=0.01,
        error_rate=0.0,
        cpu_usage_rate=0.1,
        memory_usage=1e8,
        net_throughput=0,
        disk_io_rate=0.0,
        memory_growth_rate=0.0,
        restart_flag=0,
        memory_pressure=0.1,
        cpu_container_vs_node_ratio=0.1,
        failure_streak=0,
    )
    base.update(f)
    return {"application_id": 1, "config_id": 1, "endpoint_id": 1, "timestamp": ts, "features": base}


def test_judge_quiet_then_crash_loop():
    j = SlidingWindowJudge()
    assert all(j.evaluate(1, packet(i), CFG) is None for i in range(3))
    for i in range(3, 5):
        v = j.evaluate(1, packet(i, error_rate=1.0, restart_flag=1, failure_streak=4, latency_p95=3.0), CFG)
    assert (
        v
        and v["severity"] == "CRITICAL"
        and v["root_cause"] in {"CRASH_LOOP_DETECTED", "PERSISTENT_FAILURE_WITH_DEGRADATION"}
    )
