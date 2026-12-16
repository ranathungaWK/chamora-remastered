# Azure demo deployment (single VM)

A low-cost demo of the whole project on one Azure VM. It is not a production
setup: everything runs with Docker Compose on one machine, the database is
self-hosted on that VM, and the VM is meant to be switched off when idle.

| What | Value |
|---|---|
| Subscription | Azure for Students |
| Resource group | `rg-chamora` |
| Region | `indiasouthcentral` (the only allowed region with B4ms capacity when deployed) |
| VM | `chamora-demo`, `Standard_B4ms` (4 vCPU, 16 GB), Ubuntu 24.04, 64 GB disk |
| Open ports | 80 and 443 only (network security group `chamora-nsg`); no SSH |
| HTTPS | Caddy with Let's Encrypt certificates for `nip.io` host names |
| Database | Postgres 16 + PostgREST + [`supabase-lite`](../supabase-lite/) in place of Supabase |
| Chamora | `https://chamora.<public-ip>.nip.io` |
| ShopLab | `https://shop.<public-ip>.nip.io` (chaos panel at `/chaos-panel`) |
| Code delivery | tarball in a private blob container, fetched with a short-lived SAS link |

Everything runs on one Docker network, `chamora-net`, in three compose projects:
`monitoring`, `shoplab` and `chamora`.

## Files

- `compose.demo.yml`: overlay on the engine's `docker-compose.yml`. Adds Postgres,
  PostgREST, supabase-lite and Caddy, hides internal ports, sets restart policies,
  and leaves out the standalone containers the API already runs in-process.
- `Caddyfile`: HTTPS for the two host names.
- `bootstrap.sh`: runs on the VM. Installs Docker, writes `.env` with freshly
  generated secrets, starts monitoring, ShopLab and Chamora, then seeds the demo account.
- `seed_demo.py`: creates the demo login and registers ShopLab with detection
  configs for all four services.

On the VM, secrets live in `/opt/chamora/.env` and the demo login in
`/opt/chamora/demo-credentials.txt` (both mode 600). The chaos token is
`CHAOS_TOKEN` in `.env`. None of these are in the repository.

## Deploy

```bash
# 1. Sign in (student accounts cannot always create service principals)
az login --use-device-code

# 2. Resource group and VM. Try the regions your subscription allows until one has capacity.
az group create -n rg-chamora -l indiasouthcentral
az vm create -g rg-chamora -n chamora-demo --size Standard_B4ms \
  --image Canonical:ubuntu-24_04-lts:server:latest --os-disk-size-gb 64 \
  --admin-username azureuser --generate-ssh-keys --public-ip-sku Standard --nsg-rule NONE

# 3. Firewall: HTTP and HTTPS only
NIC=$(az vm show -g rg-chamora -n chamora-demo --query "networkProfile.networkInterfaces[0].id" -o tsv | xargs basename)
az network nsg create -g rg-chamora -n chamora-nsg -l indiasouthcentral
az network nic update -g rg-chamora -n "$NIC" --network-security-group chamora-nsg
az network nsg rule create -g rg-chamora --nsg-name chamora-nsg -n allow-http  --priority 1000 --access Allow --protocol Tcp --direction Inbound --destination-port-ranges 80
az network nsg rule create -g rg-chamora --nsg-name chamora-nsg -n allow-https --priority 1010 --access Allow --protocol Tcp --direction Inbound --destination-port-ranges 443

# 4. Ship the code: upload a tarball to a private container and create a read-only SAS link
git archive --format=tar.gz -o chamora-src.tgz HEAD
az storage account create -g rg-chamora -n <unique-name> -l indiasouthcentral --sku Standard_LRS --allow-blob-public-access false
# upload, then: az storage blob generate-sas ... --permissions r --expiry <3 hours>

# 5. Run bootstrap.sh on the VM (no SSH needed) with CODE_URL, PUBLIC_IP and GEMINI_API_KEYS set
az vm run-command invoke -g rg-chamora -n chamora-demo --command-id RunShellScript --scripts @run.sh
```

`run.sh` exports `CODE_URL`, `PUBLIC_IP`, `GEMINI_API_KEYS` (and optionally
`GROQ_API_KEY`), unpacks the tarball into `/opt/chamora` and runs `deploy/azure/bootstrap.sh`.
The first run takes about 15 minutes, mostly image builds.

## Day to day

Use the portal or the CLI. Always **deallocate**; a shutdown from inside the VM
keeps compute billing.

```bash
az vm deallocate -g rg-chamora -n chamora-demo   # stop paying for compute
az vm start      -g rg-chamora -n chamora-demo   # start again
az group delete  -n rg-chamora --yes             # remove everything
```

- The public IP is static, so the URLs do not change.
- Every container has a restart policy, so a plain start brings the stack back
  in about 3 minutes. Tested with a full VM reboot.
- The disk, IP and storage account cost about $13 a month while the VM is off.
- Auto-shutdown is not configured: `indiasouthcentral` does not support Azure's schedule resource.

## Things learned while deploying

- **Capacity:** `Standard_B4ms` had no capacity in centralindia, koreacentral,
  eastasia or indonesiacentral. Check each allowed region.
- **cAdvisor needs v0.55.1 or newer** on Docker 29 (containerd image store).
  v0.49.1 and v0.52.1 only see the host cgroup, so Chamora gets no container metrics.
- **Fresh database:** the API creates any missing tables on startup. Earlier it
  tried to alter tables that did not exist yet and exited.
- **Network:** a private GitHub repository cannot be cloned on the VM without
  credentials; the tarball and SAS link avoid that.
- **Secrets:** Gemini keys are passed to the VM through run-command, so they also
  appear in that command's history. Rotate them after the demo.

## Verified on the deployed VM

- Both HTTPS sites answer 200 with Let's Encrypt certificates.
- Blackbox probes, node metrics and cAdvisor container metrics reach VictoriaMetrics.
- Injecting a memory leak, latency and errors into ShopLab's checkout produced
  real anomalies in Chamora (1 critical, 5 warning in the test run).
- All 21 containers return by themselves after a VM reboot.
