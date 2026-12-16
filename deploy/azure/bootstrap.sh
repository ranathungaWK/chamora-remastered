#!/usr/bin/env bash
# Runs on the VM (as root). Installs Docker, unpacks the code in /opt/chamora
# and starts all three parts: monitoring, ShopLab and the Chamora engine.
#
# Inputs (environment):
#   CODE_URL        URL of a .tar.gz of the repository (e.g. a short-lived SAS URL)
#   PUBLIC_IP       the VM's public IP, used for the nip.io host names
#   GEMINI_API_KEYS optional, comma separated
#   GROQ_API_KEY    optional
set -euo pipefail
: "${CODE_URL:?}" "${PUBLIC_IP:?}"
DIR=/opt/chamora
log() { echo "[bootstrap] $*"; }

if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  log "installing Docker"
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
fi

log "fetching code"
mkdir -p "$DIR"
curl -fsSL "$CODE_URL" -o /tmp/chamora.tgz
tar -xzf /tmp/chamora.tgz -C "$DIR"
rm -f /tmp/chamora.tgz
cd "$DIR"

# Secrets are generated once and kept across redeploys.
if [ ! -f .env ]; then
  log "writing .env"
  rnd() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c "$1"; }
  PG=$(rnd 32); SK=$(rnd 48); JWT=$(rnd 64); CT=$(rnd 20)
  cat > .env <<EOF
POSTGRES_PASSWORD=$PG
DATABASE_URL=postgresql://chamora:$PG@postgres:5432/chamora
SUPABASE_URL=http://supabase-lite:8000
SUPABASE_KEY=$SK
SUPABASE_SERVICE_ROLE_KEY=$SK
JWT_SECRET_KEY=$JWT
APP_ENV=production
CHAMORA_HOST=chamora.$PUBLIC_IP.nip.io
SHOPLAB_HOST=shop.$PUBLIC_IP.nip.io
FRONTEND_ORIGINS=https://chamora.$PUBLIC_IP.nip.io
CHAOS_TOKEN=$CT
GEMINI_API_KEYS=${GEMINI_API_KEYS:-}
GEMINI_MODEL=gemini-3.1-flash-lite
GROQ_API_KEY=${GROQ_API_KEY:-}
KAFKA_BOOTSTRAP_SERVERS=kafka:29092
EOF
  chmod 600 .env
fi
touch packages/recommendation_module/backend/.env

docker network inspect chamora-net >/dev/null 2>&1 || docker network create chamora-net

log "starting monitoring"
docker compose -p monitoring -f monitoring/docker-compose.yml up -d
log "starting ShopLab"
docker compose -p shoplab --env-file .env -f mock-app/docker-compose.yml up -d --build
log "starting Chamora"
docker compose -p chamora -f docker-compose.yml -f deploy/azure/compose.demo.yml up -d --build

log "waiting for the API"
for _ in $(seq 1 90); do
  if docker exec chamora_backend python -c "import urllib.request;urllib.request.urlopen('http://localhost:8000/ready',timeout=3)" 2>/dev/null; then
    break
  fi
  sleep 5
done

if [ ! -f demo-credentials.txt ]; then
  printf 'email=demo@chamora.dev\npassword=%s\n' "$(openssl rand -base64 18 | tr -dc 'A-Za-z0-9' | head -c 16)" > demo-credentials.txt
  chmod 600 demo-credentials.txt
fi
. ./demo-credentials.txt
API_IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' chamora_backend)
python3 deploy/azure/seed_demo.py "http://$API_IP:8000" "$email" "$password"

log "done"
docker ps --format '{{.Names}}\t{{.Status}}'
