"""Create the demo account and register ShopLab in Chamora. Idempotent.

Usage: python3 seed_demo.py <api base, e.g. http://127.0.0.1:8000> <email> <password>
Only standard library, so it runs on a fresh VM without installing anything.
"""

import json
import sys
import urllib.error
import urllib.request

base, email, password = sys.argv[1].rstrip("/") + "/api/v1", sys.argv[2], sys.argv[3]


def call(method, path, body=None, token=None):
    req = urllib.request.Request(base + path, method=method,
                                 data=None if body is None else json.dumps(body).encode(),
                                 headers={"content-type": "application/json",
                                          **({"authorization": f"Bearer {token}"} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")


status, data = call("POST", "/auth/signup", {"full_name": "Demo Operator", "email": email, "password": password})
if status == 409:
    status, data = call("POST", "/auth/login", {"email": email, "password": password})
if status >= 300:
    sys.exit(f"login failed: {status} {data}")
token = data["access_token"]

_, apps = call("GET", "/application/me", token=token)
if any(a["name"] == "ShopLab" for a in apps or []):
    print("ShopLab already registered")
    sys.exit(0)

status, app = call("POST", "/application/register", token=token, body={
    "name": "ShopLab",
    "description": "Demo outdoor-gear shop: storefront, catalog, checkout and payments services. "
                   "Use the ShopLab chaos panel to inject faults.",
    "victoria_metrics_url": "http://victoriametrics:8428/api/v1/query",
    "health_endpoint": "http://shop-storefront:8000/health",
    "endpoints": [
        {"target_name": f"shoplab-{s}", "container_name": f"shop-{s}"}
        for s in ("storefront", "catalog", "checkout", "payments")
    ],
})
if status >= 300:
    sys.exit(f"register failed: {status} {app}")
for ep in app["endpoints"]:
    s, cfg = call("POST", "/anomaly-configs/", token=token, body={"endpoint_id": ep["id"]})
    print("config", ep["target_name"], s)
print(f"ShopLab registered as application {app['id']}")
