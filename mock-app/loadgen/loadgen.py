"""Steady background traffic for ShopLab so its metrics look like a live shop.

RPS sets the average request rate; requests are a mix of browsing and buying.
"""

import os
import random
import time

import httpx

BASE = os.environ.get("TARGET", "http://shop-storefront:8000")
RPS = float(os.environ.get("RPS", "4"))

with httpx.Client(base_url=BASE, timeout=10) as c:
    while True:
        try:
            if random.random() < 0.7:
                c.get("/api/products")
            else:
                c.post("/api/checkout", json={"product_id": random.randint(1, 6), "quantity": random.randint(1, 3)})
        except httpx.HTTPError:
            pass
        time.sleep(random.expovariate(RPS))
