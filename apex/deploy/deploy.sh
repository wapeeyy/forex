#!/usr/bin/env bash
# Build and (re)start APEX on this VPS. Safe to run again after every update.  Usage: bash deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
[ -f .env ] || { echo "Missing deploy/.env — cp .env.example .env and fill it"; exit 1; }
chmod 600 .env

# Safety gates (values are never printed)
get() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2- | tr -d '"' | tr -d "'"; }
if grep -qiE '^\s*APEX_LIVE_TRADING_ENABLED\s*=\s*"?true' .env; then echo "REFUSED: live trading must stay OFF"; exit 1; fi
if grep -qE '^NEXT_PUBLIC_[A-Z_]*SERVICE' .env; then echo "REFUSED: service key in a NEXT_PUBLIC_ variable"; exit 1; fi
for k in APEX_DOMAIN ACME_EMAIL SUPABASE_URL SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY; do
  v=$(get "$k"); [ -n "$v" ] || { echo "deploy/.env: $k is empty"; exit 1; }
  case "$v" in *example.com|*YOUR-PROJECT*|your-*) echo "deploy/.env: $k still has the placeholder"; exit 1;; esac
done
d=$(get APEX_DOMAIN); case "$d" in http*|*/*) echo "APEX_DOMAIN must be a bare domain (no https://, no /)"; exit 1;; esac
[ "$(get SUPABASE_ANON_KEY)" != "$(get SUPABASE_SERVICE_ROLE_KEY)" ] || { echo "anon key and service key are identical — wrong key pasted"; exit 1; }

docker compose build --pull
docker compose up -d --remove-orphans
echo "Waiting for services…"
for i in $(seq 1 40); do
  w=$(docker inspect -f '{{.State.Health.Status}}' apex-web-1 2>/dev/null || true)
  a=$(docker inspect -f '{{.State.Health.Status}}' apex-api-1 2>/dev/null || true)
  [ "$w" = healthy ] && [ "$a" = healthy ] && break; sleep 3
done
docker compose ps
echo
echo "Checks (certificate can take ~1 min the first time):"
for u in "https://$d/" "https://$d/api/health" "https://api.$d/health"; do
  printf '  %-40s ' "$u"; curl -sS -o /dev/null -w '%{http_code}\n' --max-time 20 "$u" || echo "not yet"
done
docker image prune -f >/dev/null
