# Monitoring environment

Collects the metrics Chamora analyses and serves them through VictoriaMetrics.

| Service | Provides |
|---|---|
| `cadvisor` | `container_cpu_usage_seconds_total`, `container_memory_usage_bytes`, `container_network_*`, `container_start_time_seconds`, labelled with `container_label_com_docker_compose_service` |
| `node-exporter` | `node_cpu_seconds_total`, `node_memory_MemAvailable_bytes`, `node_disk_io_time_seconds_total` |
| `blackbox` | `probe_success`, `probe_duration_seconds`, one scrape job per target |
| `victoriametrics` | Scrapes all of the above every 5 s; PromQL at `http://victoriametrics:8428/api/v1/query` |

## Run

```bash
docker network create chamora-net        # once
docker compose -p monitoring -f monitoring/docker-compose.yml up -d
```

VictoriaMetrics is published on `127.0.0.1:8428` only (set `VM_PORT` to change it).
In Chamora, set the application's VictoriaMetrics URL to
`http://victoriametrics:8428/api/v1/query`.

## Monitoring another app

1. Put its containers on `chamora-net`.
2. Add a blackbox job to [`scrape.yml`](scrape.yml) for each endpoint you want probed.
   The job name is the endpoint's target name in Chamora.
3. Restart VictoriaMetrics: `docker compose -p monitoring -f monitoring/docker-compose.yml restart victoriametrics`.

cAdvisor picks up new containers on its own; use the compose service name as
the container name in Chamora.
