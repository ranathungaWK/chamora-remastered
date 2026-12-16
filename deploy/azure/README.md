# Azure demo deployment (single VM)

A low-cost demo of the whole project on one Azure VM. It is not a production
setup: everything runs with Docker Compose on one machine, the database is
self-hosted on that VM, and the VM is meant to be switched off when idle.

| What | Value |
|---|---|
| VM | `Standard_B4ms` (4 vCPU, 16 GB), Ubuntu 24.04, 64 GB disk |
| Open ports | 80, 443 only (Caddy, automatic HTTPS via nip.io) |
| Database | Postgres 16 + PostgREST + [`supabase-lite`](../supabase-lite/) in place of Supabase |
| Chamora | `https://chamora.<public-ip>.nip.io` |
| ShopLab | `https://shop.<public-ip>.nip.io` (chaos panel at `/chaos-panel`) |
| Auto-shutdown | every night at 23:00 local time |

## Files

- `compose.demo.yml` — overlay on the engine's `docker-compose.yml`: adds Postgres,
  PostgREST, supabase-lite and Caddy, hides internal ports, leaves out the
  standalone containers the API already runs in-process.
- `Caddyfile` — HTTPS for the two host names.
- `bootstrap.sh` — runs on the VM: installs Docker, unpacks the code, writes
  `.env` with fresh secrets, starts monitoring, ShopLab and Chamora, then seeds
  the demo account.
- `seed_demo.py` — creates the demo login and registers ShopLab with detection
  configs for all four services.

On the VM, secrets live in `/opt/chamora/.env` and the demo login in
`/opt/chamora/demo-credentials.txt` (both mode 600). The chaos token is
`CHAOS_TOKEN` in `.env`.

## Day-to-day

```bash
# stop paying for compute (disk and IP still cost a little)
az vm deallocate -g rg-chamora -n chamora-demo
# start again; containers come back on their own
az vm start -g rg-chamora -n chamora-demo
# the public IP is static, so the URLs do not change
# remove everything
az group delete -n rg-chamora --yes
```
