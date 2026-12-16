import pytest

from services.common.security import (
    UnsafeURLError,
    escape_promql_label,
    normalize_http_url,
    safe_filename,
    unique_storage_name,
)


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("victoria:8428", "http://victoria:8428"),
        ("https://vm.example.com/api/v1/query", "https://vm.example.com/api/v1/query"),
        ("  http://10.0.0.5:8428  ", "http://10.0.0.5:8428"),
        ("", None),
        (None, None),
    ],
)
def test_normalize_http_url_ok(raw, expected):
    assert normalize_http_url(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "ftp://x",
        "http://169.254.169.254/",
        "http://[fe80::1]/",
        "http://0.0.0.0/",
        "http://u:p@h/",
        "http://metadata.google.internal",
        "http://a b/",
        "http://h:99999/",
        "http://[::ffff:169.254.169.254]/",
    ],
)
def test_normalize_http_url_rejects(raw):
    with pytest.raises(UnsafeURLError):
        normalize_http_url(raw)


def test_promql_escape():
    assert escape_promql_label('a"b\\c') == 'a\\"b\\\\c'


def test_safe_filename_strips_paths():
    assert safe_filename("../../etc/passwd") == "passwd"
    assert safe_filename("..\\..\\x.js") == "x.js"
    assert safe_filename(".hidden") == "hidden"
    assert safe_filename("") == "file"
    assert unique_storage_name("a.js").endswith("_a.js")


def test_auth_refuses_weak_secret(monkeypatch):
    import importlib

    import services.auth.utils as u

    monkeypatch.setenv("JWT_SECRET_KEY", "custom-secret-key-for-chamora-project")
    with pytest.raises(RuntimeError):
        importlib.reload(u)
    monkeypatch.setenv("JWT_SECRET_KEY", "test-secret-key-that-is-definitely-long-enough-123")
    importlib.reload(u)


def test_password_hash_roundtrip_and_long_passwords():
    from services.auth.utils import hash_password, verify_password

    long_pw = "a" * 100
    h = hash_password(long_pw)
    assert verify_password(long_pw, h)
    # bcrypt alone would treat these as equal (72-byte truncation)
    assert not verify_password("a" * 99 + "b", h)
    assert not verify_password("x", "not-a-bcrypt-hash")


def test_timezone_normalised():
    from services.auth.utils import normalize_timezone

    assert normalize_timezone("Asia/Colombo") == "Asia/Colombo"
    assert normalize_timezone("'; DROP TABLE") == "UTC"
    assert normalize_timezone(None) == "UTC"


def test_dashboard_anomaly_accepts_rule_engine_evidence():
    # Regression: the rule engine stores evidence as a JSON object; the dashboard
    # schema declared a list, so GET /dashboard/{id} returned 500 for every app.
    from packages.recommendation_module.backend.app.schemas.dashboard import AnomalyData

    assert AnomalyData(evidence={"error_rate": 0.17, "has_restart": False}).evidence["error_rate"] == 0.17
    assert AnomalyData().evidence == {}


def test_ssrf_numeric_ip_spellings_are_rejected():
    import pytest

    from services.common.security import UnsafeURLError, normalize_http_url

    for url in [
        "http://2852039166/",
        "http://0xA9FEA9FE/",
        "http://0251.0376.0251.0376/",
        "http://169.254.169.254./",
        "http://metadata.google.internal./",
        "http://0/",
    ]:
        with pytest.raises(UnsafeURLError):
            normalize_http_url(url)
    # Internal service names and canonical private IPs stay allowed.
    assert normalize_http_url("victoria:8428") == "http://victoria:8428"
    assert normalize_http_url("http://10.0.0.5:8428") == "http://10.0.0.5:8428"


def test_safe_url_refuses_names_resolving_to_metadata(monkeypatch):
    import socket

    from services.common import security

    security._RESOLVE_CACHE.clear()
    monkeypatch.setattr(
        socket, "getaddrinfo", lambda host, port: [(None, None, None, "", ("169.254.169.254", 0))]
    )
    assert security.safe_url_or_none("http://169.254.169.254.nip.io/") is None


def test_rca_evidence_accepts_fractional_failure_streak():
    from packages.rca_engine.app.models.schemas import MLRecord

    rec = MLRecord(id="a", application_id=1, config_id=1, window_timestamp="2026-01-01T00:00:00Z",
                   evidence={"failure_streak": 0.333, "memory_pressure": 0.9})
    assert rec.get_evidence_metrics().failure_streak == 0.333


def test_application_rejects_duplicate_endpoints_and_bad_repo():
    import pytest
    from pydantic import ValidationError

    from services.app_registration.schemas import ApplicationCreate

    ep = {"target_name": "api", "container_name": "c1"}
    with pytest.raises(ValidationError):
        ApplicationCreate(name="x", endpoints=[ep, dict(ep)])
    with pytest.raises(ValidationError):
        ApplicationCreate(name="x", github_repo="javascript:alert(1)")
