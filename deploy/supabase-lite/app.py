"""supabase-lite: the two Supabase APIs Chamora uses, for self-hosted demos.

  /rest/v1/*     -> proxied to PostgREST (same Postgres database as the API)
  /storage/v1/*  -> object storage on a local volume

It is meant to run on a private Docker network only. Every request must carry
the service key (SUPABASE_KEY) as `apikey` or `Authorization: Bearer`.
"""

import hashlib
import hmac
import json
import os
import pathlib

import httpx
from fastapi import FastAPI, HTTPException, Request, Response

ROOT = pathlib.Path(os.environ.get("STORAGE_DIR", "/data")).resolve()
ROOT.mkdir(parents=True, exist_ok=True)
SERVICE_KEY = os.environ.get("SUPABASE_KEY", "")
POSTGREST = os.environ.get("POSTGREST_URL", "http://postgrest:3000")

app = FastAPI(docs_url=None, redoc_url=None)
pg = httpx.AsyncClient(base_url=POSTGREST, timeout=30)


@app.middleware("http")
async def require_key(request: Request, call_next):
    path = request.url.path
    if path == "/health":
        return await call_next(request)
    if request.method == "GET" and path.startswith("/storage/v1/object/sign/"):
        # Signed URLs carry their own token instead of the service key.
        key = path.removeprefix("/storage/v1/object/sign/")
        if hmac.compare_digest(request.query_params.get("token", ""), _token(key)):
            return await call_next(request)
        return Response('{"message":"invalid signature"}', 400, media_type="application/json")
    given = request.headers.get("apikey") or request.headers.get("authorization", "").removeprefix("Bearer ")
    if not SERVICE_KEY or not hmac.compare_digest(given, SERVICE_KEY):
        return Response('{"message":"invalid api key"}', 401, media_type="application/json")
    return await call_next(request)


def _token(key: str) -> str:
    return hmac.new(SERVICE_KEY.encode(), key.encode(), hashlib.sha256).hexdigest()


def _path(bucket: str, key: str) -> pathlib.Path:
    p = (ROOT / bucket / key).resolve()
    if not p.is_relative_to(ROOT) or p == ROOT:
        raise HTTPException(400, "invalid object path")
    return p


def _not_found() -> Response:
    # Same shape as Supabase storage: HTTP 400 with statusCode "404" in the body.
    return Response(json.dumps({"statusCode": "404", "error": "not_found", "message": "Object not found"}), 400,
                    media_type="application/json")


@app.get("/health")
async def health():
    return {"ok": True}


@app.api_route("/rest/v1/{rest:path}", methods=["GET", "HEAD", "POST", "PATCH", "DELETE", "PUT"])
async def rest(rest: str, request: Request):
    drop = {"authorization", "apikey", "host", "content-length"}
    headers = {k: v for k, v in request.headers.items() if k.lower() not in drop}
    r = await pg.request(request.method, "/" + rest, params=request.query_params,
                         content=await request.body(), headers=headers)
    keep = {"content-type", "content-range", "preference-applied"}
    return Response(r.content, r.status_code, headers={k: v for k, v in r.headers.items() if k.lower() in keep})


@app.post("/storage/v1/object/sign/{bucket}/{key:path}")
async def sign(bucket: str, key: str):
    _path(bucket, key)
    return {"signedURL": f"/object/sign/{bucket}/{key}?token={_token(f'{bucket}/{key}')}"}


@app.get("/storage/v1/object/sign/{bucket}/{key:path}")
async def download_signed(bucket: str, key: str):
    return await download(bucket, key)


@app.api_route("/storage/v1/object/{bucket}/{key:path}", methods=["POST", "PUT"])
async def upload(bucket: str, key: str, request: Request):
    body = await request.body()
    if request.headers.get("content-type", "").startswith("multipart/form-data"):
        form = await request.form()
        f = next((v for v in form.values() if hasattr(v, "read")), None)
        if f is None:
            raise HTTPException(400, "no file in form")
        body = await f.read()
    p = _path(bucket, key)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(body)
    return {"Key": f"{bucket}/{key}", "Id": key}


@app.get("/storage/v1/object/{kind}/{bucket}/{key:path}")
async def download_kind(kind: str, bucket: str, key: str):
    if kind not in ("public", "authenticated"):
        key, bucket = f"{bucket}/{key}", kind
    return await download(bucket, key)


@app.get("/storage/v1/object/{bucket}/{key:path}")
async def download(bucket: str, key: str):
    p = _path(bucket, key)
    if not p.is_file():
        return _not_found()
    return Response(p.read_bytes(), media_type="application/octet-stream")


@app.delete("/storage/v1/object/{bucket}")
async def remove(bucket: str, request: Request):
    removed = []
    for key in (await request.json()).get("prefixes", []):
        p = _path(bucket, key)
        if p.is_file():
            p.unlink()
            removed.append({"name": key})
    return removed
