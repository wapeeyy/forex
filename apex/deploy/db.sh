#!/usr/bin/env bash
# APEX database helper for the HOSTED Supabase project. Apply migrations in order, each once, plus owner setup.
# Tracks applied files in supabase_migrations.schema_migrations (same table the Supabase CLI uses).
# The connection string is asked for (hidden) and never stored or printed.
# Supabase → Connect → "Session pooler" URI (port 5432), with your DB password filled in.
#   bash deploy/db.sh migrate                 apply pending migrations
#   bash deploy/db.sh status                  list applied / pending
#   bash deploy/db.sh owner you@example.com   once, after you registered + verified that email
#   bash deploy/db.sh beta on|off             private-beta invite-only sign-up (DB flag beta_invite_only)
#   bash deploy/db.sh invite [uses] [days]    create an invite code (printed once; only its hash is stored)
# This script never touches live-trading or command flags.
set -euo pipefail
cd "$(dirname "$0")/.."
MIG=supabase/migrations
cmd=${1:-}
case "$cmd" in migrate|status|owner|beta|invite) ;; *) sed -n '2,13p' "$0"; exit 1;; esac
if [ -z "${SUPABASE_DB_URL:-}" ]; then read -rsp "Paste Supabase Session pooler connection string: " SUPABASE_DB_URL; echo; fi
case "$SUPABASE_DB_URL" in postgres://*|postgresql://*) ;; *) echo "Not a postgres:// URI"; exit 1;; esac
psql_() { docker run --rm -i --network host -e DBURL="$SUPABASE_DB_URL" postgres:17-alpine sh -c 'psql "$DBURL" -v ON_ERROR_STOP=1 -qAt "$@"' -- "$@"; }

docker image inspect postgres:17-alpine >/dev/null 2>&1 || docker pull -q postgres:17-alpine >/dev/null
psql_ -c "set client_min_messages=warning; create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);" >/dev/null
if [ "$cmd" = owner ]; then
  [ -n "${2:-}" ] || { echo "Usage: db.sh owner you@example.com"; exit 1; }
  printf "select public.bootstrap_owner(:'e');\n" | psql_ -v e="$2" -f - >/dev/null && echo "Owner set. Log in, then enrol TOTP at /mfa."; exit 0
fi
if [ "$cmd" = beta ]; then
  case "${2:-}" in on) b=true;; off) b=false;; *) echo "Usage: db.sh beta on|off"; exit 1;; esac
  psql_ -c "update public.platform_flags set enabled = $b, updated_at = now() where key = 'beta_invite_only' returning key, enabled"
  echo "Keep BETA_INVITE_ONLY in deploy/.env the same ($b) and re-run deploy.sh if you changed it."; exit 0
fi
if [ "$cmd" = invite ]; then
  uses=${2:-1}; days=${3:-14}
  [[ "$uses" =~ ^[0-9]+$ && "$days" =~ ^[0-9]+$ ]] || { echo "Usage: db.sh invite [uses] [days]"; exit 1; }
  code="APEX-$(head -c 9 /dev/urandom | base64 | tr -dc 'A-Z0-9' | head -c 4)-$(od -An -N4 -tu4 /dev/urandom | tr -d ' ' | head -c 6)"
  printf "insert into public.beta_invites (code_hash, label, max_uses, expires_at) values (public._invite_hash(:'c'), 'db.sh', %d, now() + make_interval(days => %d));\n" "$uses" "$days" \
    | psql_ -v c="$code" -f - >/dev/null
  echo "Invite code (shown once): $code   uses=$uses  expires in $days days"; exit 0
fi
applied=$(psql_ -c "select version from supabase_migrations.schema_migrations")
n=0
for f in "$MIG"/*.sql; do
  b=$(basename "$f" .sql); v=${b%%_*}; name=${b#*_}
  if grep -qx "$v" <<<"$applied"; then echo "  ✓ $b"; continue; fi
  if [ "$cmd" = status ]; then echo "  · $b (pending)"; continue; fi
  echo "  → $b"
  # Each migration file manages its own transaction; the row is recorded only after it succeeds.
  { echo "set client_min_messages=warning;"; cat "$f"; } | psql_ -f - >/dev/null
  psql_ -c "insert into supabase_migrations.schema_migrations (version, name) values ('$v', '$name');" >/dev/null
  n=$((n+1))
done
[ "$cmd" = status ] || { psql_ -c "notify pgrst, 'reload schema';" >/dev/null; echo "Applied $n migration(s)."; }
