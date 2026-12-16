"""ShopLab: a small four-service shop that Chamora monitors.

One image, four roles (ROLE env): storefront, catalog, checkout, payments.
Every service exposes /health and a /chaos control so faults can be injected
on demand: memory leak, CPU burn, added latency and an error rate. The
storefront also serves the shop page and a chaos panel for the demo.
"""

from __future__ import annotations

import asyncio
import hmac
import os
import random
import threading
import time
import uuid
from pathlib import Path
from typing import Optional

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

ROLE = os.environ.get("ROLE", "storefront")
CHAOS_TOKEN = os.environ.get("CHAOS_TOKEN", "")
LEAK_CAP_MB = int(os.environ.get("LEAK_CAP_MB", "900"))
SERVICES = {
    "storefront": os.environ.get("STOREFRONT_URL", "http://shop-storefront:8000"),
    "catalog": os.environ.get("CATALOG_URL", "http://shop-catalog:8000"),
    "checkout": os.environ.get("CHECKOUT_URL", "http://shop-checkout:8000"),
    "payments": os.environ.get("PAYMENTS_URL", "http://shop-payments:8000"),
}
STATIC = Path(__file__).parent / "static"

app = FastAPI(title=f"ShopLab {ROLE}", docs_url=None, redoc_url=None)
client = httpx.AsyncClient(timeout=10)


# ---------------------------------------------------------------- chaos state
class Chaos(BaseModel):
    memory_leak_mb_per_s: float = Field(0, ge=0, le=50)
    cpu_burn: float = Field(0, ge=0, le=1, description="Share of one core to burn")
    latency_ms: int = Field(0, ge=0, le=10_000)
    error_rate: float = Field(0, ge=0, le=1)


state = Chaos()
_leak: list[bytearray] = []
_lock = threading.Lock()


def leaked_mb() -> int:
    return len(_leak)


def _leak_loop() -> None:
    while True:
        rate = state.memory_leak_mb_per_s
        if rate > 0 and leaked_mb() < LEAK_CAP_MB:
            with _lock:
                for _ in range(max(1, int(rate))):
                    if leaked_mb() >= LEAK_CAP_MB:
                        break
                    # Touch every page so the memory is really resident.
                    _leak.append(bytearray(os.urandom(16)) * (1024 * 1024 // 16))
        time.sleep(1)


def _cpu_loop() -> None:
    while True:
        share = state.cpu_burn
        if share <= 0:
            time.sleep(0.5)
            continue
        end = time.perf_counter() + 0.1 * share
        x = 0
        while time.perf_counter() < end:
            x += 1
        time.sleep(0.1 * (1 - share))


threading.Thread(target=_leak_loop, daemon=True).start()
threading.Thread(target=_cpu_loop, daemon=True).start()


async def apply_faults() -> None:
    if state.latency_ms:
        await asyncio.sleep(state.latency_ms * random.uniform(0.8, 1.2) / 1000)
    if state.error_rate and random.random() < state.error_rate:
        raise HTTPException(503, f"{ROLE} injected failure")


def require_token(x_chaos_token: Optional[str] = Header(default=None)) -> None:
    if CHAOS_TOKEN and not hmac.compare_digest(x_chaos_token or "", CHAOS_TOKEN):
        raise HTTPException(401, "chaos token required")


# ---------------------------------------------------------------- common API
@app.get("/health")
async def health():
    await apply_faults()
    return {"service": ROLE, "status": "ok", "leaked_mb": leaked_mb()}


@app.get("/chaos")
async def get_chaos():
    return {"service": ROLE, **state.model_dump(), "leaked_mb": leaked_mb()}


@app.put("/chaos", dependencies=[Depends(require_token)])
async def set_chaos(body: Chaos):
    global state
    state = body
    return await get_chaos()


@app.post("/chaos/reset", dependencies=[Depends(require_token)])
async def reset_chaos():
    global state
    state = Chaos()
    with _lock:
        _leak.clear()
    return await get_chaos()


# ---------------------------------------------------------------- roles
PRODUCTS = [
    {"id": i, "name": n, "price": p}
    for i, (n, p) in enumerate(
        [
            ("Trail running shoes", 89.0),
            ("Merino base layer", 54.0),
            ("Insulated bottle", 24.5),
            ("Headlamp 400 lm", 32.0),
            ("Packable rain shell", 119.0),
            ("Wool hiking socks", 16.0),
        ],
        start=1,
    )
]

if ROLE == "catalog":

    @app.get("/products")
    async def products():
        await apply_faults()
        return PRODUCTS

if ROLE == "payments":

    class Charge(BaseModel):
        amount: float = Field(gt=0, le=100_000)

    @app.post("/charge")
    async def charge(body: Charge):
        await apply_faults()
        return {"payment_id": str(uuid.uuid4()), "amount": body.amount, "status": "captured"}

if ROLE == "checkout":

    class Order(BaseModel):
        product_id: int
        quantity: int = Field(1, ge=1, le=20)

    @app.post("/checkout")
    async def checkout(order: Order):
        await apply_faults()
        product = next((p for p in PRODUCTS if p["id"] == order.product_id), None)
        if not product:
            raise HTTPException(404, "unknown product")
        r = await client.post(
            f"{SERVICES['payments']}/charge", json={"amount": product["price"] * order.quantity}
        )
        if r.status_code >= 400:
            raise HTTPException(502, "payment failed")
        return {"order_id": str(uuid.uuid4()), "payment": r.json()}

if ROLE == "storefront":

    @app.get("/")
    async def index():
        return FileResponse(STATIC / "index.html")

    @app.get("/chaos-panel")
    async def panel():
        return FileResponse(STATIC / "chaos.html")

    @app.get("/api/products")
    async def api_products():
        await apply_faults()
        r = await client.get(f"{SERVICES['catalog']}/products")
        return JSONResponse(r.json(), status_code=r.status_code)

    @app.post("/api/checkout")
    async def api_checkout(order: dict):
        await apply_faults()
        r = await client.post(f"{SERVICES['checkout']}/checkout", json=order)
        return JSONResponse(r.json(), status_code=r.status_code)

    @app.get("/api/chaos")
    async def all_chaos():
        async def one(name: str, url: str):
            try:
                return (await client.get(f"{url}/chaos", timeout=3)).json()
            except httpx.HTTPError:
                return {"service": name, "unreachable": True}

        return await asyncio.gather(*(one(n, u) for n, u in SERVICES.items()))

    @app.api_route("/api/chaos/{service}", methods=["PUT", "POST"])
    async def proxy_chaos(service: str, body: dict, x_chaos_token: Optional[str] = Header(default=None)):
        if service not in SERVICES:
            raise HTTPException(404, "unknown service")
        headers = {"x-chaos-token": x_chaos_token or ""}
        url = SERVICES[service] + ("/chaos/reset" if body.get("reset") else "/chaos")
        method = "POST" if body.get("reset") else "PUT"
        r = await client.request(method, url, json=None if body.get("reset") else body, headers=headers)
        return JSONResponse(r.json(), status_code=r.status_code)
