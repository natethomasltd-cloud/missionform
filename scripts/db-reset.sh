#!/usr/bin/env bash
# Rebuilds a local database from scratch: Supabase shim, every migration in order, then the fictional seed.
# Usage: scripts/db-reset.sh [database]   (default missionform_dev)
set -euo pipefail
DB="${1:-missionform_dev}"
URL="${PG_ADMIN_URL:-postgresql://studio:studio@localhost:5432}"
cd "$(dirname "$0")/.."
psql "$URL/postgres" -qc "drop database if exists $DB with (force);" -c "create database $DB;"
psql "$URL/$DB" -q -v ON_ERROR_STOP=1 -f supabase/local/000_supabase_shim.sql
for f in supabase/migrations/*.sql; do psql "$URL/$DB" -q -v ON_ERROR_STOP=1 -f "$f"; done
psql "$URL/$DB" -q -v ON_ERROR_STOP=1 -f supabase/seed.sql
for f in supabase/fixtures/*.sql; do psql "$URL/$DB" -q -v ON_ERROR_STOP=1 -f "$f"; done
# Locally the app logs in as mf_app (0024), the least-privileged login, exactly as it does when hosted.
# Local-only password; the hosted one comes from the MF_APP_DB_PASSWORD secret (scripts/deploy-db.mjs).
psql "$URL/postgres" -q -c "alter role mf_app with login password 'mf_app';"
echo "reset $DB"
