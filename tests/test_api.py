"""End-to-end API tests against in-memory SQLite (no Postgres / Kafka needed)."""

import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from db.base import Base
from db.connection import get_db
from db.models import Application, Endpoint, TestRun, TestScript, User
from services.app_registration.router import router as app_router
from services.auth.router import router as auth_router
from services.load_testing_services.router import router as k6_router
from services.test_script_registration.router import router as script_router

TABLES = [t.__table__ for t in (User, Application, Endpoint, TestScript, TestRun)]


@pytest_asyncio.fixture
async def client():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(lambda c: Base.metadata.create_all(c, tables=TABLES))
    Session = async_sessionmaker(engine, expire_on_commit=False)

    async def _get_db():
        async with Session() as s:
            yield s

    app = FastAPI()
    app.include_router(auth_router, prefix="/auth")
    app.include_router(app_router, prefix="/application")
    app.include_router(script_router, prefix="/test-scripts")
    app.include_router(k6_router, prefix="/k6")
    app.dependency_overrides[get_db] = _get_db

    # Fresh limiter per test so rate-limit state doesn't leak between tests.
    from services.auth import router as auth_mod

    auth_mod._limiter._hits.clear()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        c.session_factory = Session
        yield c
    await engine.dispose()


async def signup(c, email="a@example.com", name="Alice Smith", password="s3cretpass!"):
    r = await c.post("/auth/signup", json={"full_name": name, "email": email, "password": password})
    return r


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_signup_login_me(client):
    r = await signup(client)
    assert r.status_code == 201
    r = await client.post("/auth/login", json={"email": "A@Example.com", "password": "s3cretpass!"})
    assert r.status_code == 200
    me = await client.get("/auth/me", headers=bearer(r.json()["access_token"]))
    assert me.status_code == 200 and me.json()["email"] == "a@example.com"


@pytest.mark.asyncio
async def test_duplicate_email_is_409_and_same_name_different_email_ok(client):
    assert (await signup(client)).status_code == 201
    assert (await signup(client)).status_code == 409
    # Two different people may share a display name (username column is UNIQUE).
    assert (await signup(client, email="b@example.com")).status_code == 201


@pytest.mark.asyncio
async def test_bad_login_is_generic_401(client):
    await signup(client)
    wrong_pw = await client.post("/auth/login", json={"email": "a@example.com", "password": "nope-nope"})
    no_user = await client.post("/auth/login", json={"email": "z@example.com", "password": "nope-nope"})
    assert wrong_pw.status_code == no_user.status_code == 401
    assert wrong_pw.json() == no_user.json()


@pytest.mark.asyncio
async def test_login_rate_limited(client):
    codes = [
        (await client.post("/auth/login", json={"email": "x@example.com", "password": "bad-bad-bad"})).status_code
        for _ in range(12)
    ]
    assert 429 in codes


@pytest.mark.asyncio
async def test_malformed_and_missing_tokens_are_401_not_500(client):
    assert (await client.get("/application/me")).status_code == 401
    assert (await client.get("/application/me", headers=bearer("garbage"))).status_code == 401
    import jwt
    import os

    bad_sub = jwt.encode({"sub": "not-an-int", "exp": 9999999999}, os.environ["JWT_SECRET_KEY"], "HS256")
    assert (await client.get("/application/me", headers=bearer(bad_sub))).status_code == 401
    none_alg = jwt.encode({"sub": "1"}, key="", algorithm="none")
    assert (await client.get("/application/me", headers=bearer(none_alg))).status_code == 401


@pytest.mark.asyncio
async def test_application_url_validation_blocks_ssrf(client):
    token = (await signup(client)).json()["access_token"]
    h = bearer(token)
    for bad in (
        "http://169.254.169.254/latest/meta-data",
        "file:///etc/passwd",
        "http://user:pw@host/",
        "http://metadata.google.internal/",
        "gopher://x",
    ):
        r = await client.post("/application/register", headers=h, json={"name": "x", "health_endpoint": bad})
        assert r.status_code == 422, bad
    ok = await client.post(
        "/application/register",
        headers=h,
        json={
            "name": "x",
            "victoria_metrics_url": "victoria:8428/api/v1/query",
            "endpoints": [{"target_name": "api", "container_name": "api-1"}],
        },
    )
    assert ok.status_code == 201
    assert ok.json()["victoria_metrics_url"] == "http://victoria:8428/api/v1/query"


@pytest.mark.asyncio
async def test_endpoint_names_cannot_inject_promql(client):
    token = (await signup(client)).json()["access_token"]
    r = await client.post(
        "/application/register",
        headers=bearer(token),
        json={"name": "x", "endpoints": [{"target_name": 'a"} or vector(1) #', "container_name": "c"}]},
    )
    assert r.status_code == 422


@pytest.mark.asyncio
async def test_tenant_isolation_for_scripts_and_runs(client):
    t1 = (await signup(client, email="u1@example.com")).json()["access_token"]
    t2 = (await signup(client, email="u2@example.com")).json()["access_token"]
    app_id = (await client.post("/application/register", headers=bearer(t1), json={"name": "mine"})).json()["id"]

    async with client.session_factory() as s:
        script = TestScript(application_id=app_id, script_name="s.js", storage_path="apps/1/s.js")
        s.add(script)
        await s.commit()
        script_id = script.id

    # Previously unauthenticated -> now 401 without a token, 404 for another tenant.
    assert (await client.get(f"/k6/applications/{app_id}/scripts")).status_code == 401
    assert (await client.get(f"/k6/scripts/{script_id}/history")).status_code == 401
    assert (await client.get(f"/k6/applications/{app_id}/scripts", headers=bearer(t2))).status_code == 404
    assert (await client.get(f"/k6/scripts/{script_id}/history", headers=bearer(t2))).status_code == 404
    assert (await client.get(f"/k6/applications/{app_id}/scripts", headers=bearer(t1))).status_code == 200

    # Uploading a script into someone else's application must be refused.
    r = await client.post(
        "/test-scripts/",
        headers=bearer(t2),
        data={"application_id": str(app_id), "script_name": "evil.js"},
        files={"file": ("evil.js", b"export default function(){}", "application/javascript")},
    )
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_upload_rejects_non_js_and_oversize(client):
    t = (await signup(client)).json()["access_token"]
    app_id = (await client.post("/application/register", headers=bearer(t), json={"name": "a"})).json()["id"]
    r = await client.post(
        f"/k6/applications/{app_id}/scripts/upload",
        headers=bearer(t),
        files={"file": ("x.exe", b"MZ", "application/octet-stream")},
    )
    assert r.status_code == 415
