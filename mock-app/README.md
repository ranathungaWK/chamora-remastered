# ShopLab — mock application

ShopLab is a small online shop that gives Chamora something real to watch. It
runs as four services built from one image, plus a traffic generator:

| Service (compose name) | Role | Probe job in `monitoring/scrape.yml` |
|---|---|---|
| `shop-storefront` | Shop page, chaos panel, `/api/*` gateway | `shoplab-storefront` |
| `shop-catalog` | Product list | `shoplab-catalog` |
| `shop-checkout` | Places orders, calls payments | `shoplab-checkout` |
| `shop-payments` | Captures payments | `shoplab-payments` |
| `shop-loadgen` | Steady browsing and buying traffic (`SHOPLAB_RPS`, default 4/s) | — |

When you register ShopLab in Chamora, each endpoint is the pair
**target name = probe job** and **container name = compose service name**.

## Run

```bash
docker network create chamora-net        # once, shared with monitoring and the engine
CHAOS_TOKEN=pick-a-secret docker compose -p shoplab -f mock-app/docker-compose.yml up -d --build
```

- Shop: http://localhost:8090
- Chaos panel: http://localhost:8090/chaos-panel

## Fault injection

Every service exposes `GET /chaos`, `PUT /chaos` and `POST /chaos/reset`.
Changing faults needs the `x-chaos-token` header when `CHAOS_TOKEN` is set.

| Field | Effect |
|---|---|
| `memory_leak_mb_per_s` | Retains this many MB per second, up to `LEAK_CAP_MB` (900) |
| `cpu_burn` | Busy-loops this share of one core (0–1) |
| `latency_ms` | Adds this delay (±20%) to every request, health checks included |
| `error_rate` | Answers this share of requests with HTTP 503 |

```bash
curl -X PUT localhost:8090/api/chaos/checkout -H 'x-chaos-token: pick-a-secret' \
     -H 'content-type: application/json' -d '{"memory_leak_mb_per_s": 4, "latency_ms": 300}'
```

The chaos panel has one-click scenarios: memory leak in checkout, slow
payments, catalog errors, CPU spike in storefront, and reset.

## Load test

[`k6/shop-spike.js`](k6/shop-spike.js) ramps to 30 virtual users. Upload it in
Chamora under **Load tests**; the k6 worker runs it inside `chamora-net`.
