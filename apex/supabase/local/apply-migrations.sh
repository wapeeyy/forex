#!/usr/bin/env bash
# Apply every migration in supabase/migrations to the LOCAL stack, in order,
# as the `postgres` role (same role the hosted Supabase SQL editor / CLI uses).
set -euo pipefail
cd "$(dirname "$0")"
source .env
for f in ../migrations/*.sql; do
  echo "→ $(basename "$f")"
  docker compose exec -T -e PGPASSWORD="$POSTGRES_PASSWORD" db \
    psql -v ON_ERROR_STOP=1 -q -c "set client_min_messages=warning" -f - -h localhost -U postgres -d postgres < "$f"
done
docker compose exec -T -e PGPASSWORD="$POSTGRES_PASSWORD" db psql -q -h localhost -U postgres -d postgres -c "notify pgrst, 'reload schema';" >/dev/null
echo "migrations applied"
