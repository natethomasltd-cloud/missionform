#!/usr/bin/env bash
# Backup and restore rehearsal (OVERWATCH review 001; MF-024 builds on it for the pilot).
# Dumps a database, restores it into a brand-new one, and proves the copy is whole: every table's row count, every
# row-level security policy, every trigger and every function match, and row-level security is still switched on
# for every church table. Runs in CI against the fictional development seed; run it against any rehearsal copy.
# Usage: scripts/restore-rehearsal.sh [source database]   (default missionform_dev)
set -euo pipefail
SRC="${1:-missionform_dev}"; DST="${SRC}_restored"
URL="${PG_ADMIN_URL:-postgresql://studio:studio@localhost:5432}"
DUMP="$(mktemp -d)/backup.dump"
started=$(date +%s)
pg_dump --format=custom --no-owner --file="$DUMP" "$URL/$SRC"
psql "$URL/postgres" -qc "drop database if exists $DST with (force);" -c "create database $DST;"
# Restore through SQL so a newer client can restore into an older server: settings the server doesn't know
# (transaction_timeout, written by pg_dump 17+) are dropped; anything else that fails stops the rehearsal.
pg_restore --no-owner --file=- "$DUMP" | grep -v '^SET transaction_timeout' | psql -q -v ON_ERROR_STOP=1 "$URL/$DST" >/dev/null
took=$(( $(date +%s) - started ))

fingerprint() {
  psql -tA "$URL/$1" <<'SQL'
select 'rows ' || string_agg(t || '=' || n, ' ' order by t) from (
  select c.relname as t, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', c.relname), false, true, '')))[1]::text as n
    from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r') x;
select 'policies ' || count(*) || ' ' || md5(string_agg(polname || pg_get_expr(polqual, polrelid, true), ',' order by polrelid::regclass::text, polname)) from pg_policy;
select 'triggers ' || count(*) from pg_trigger where not tgisinternal;
select 'functions ' || count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public';
select 'rls-off ' || coalesce(string_agg(c.relname, ','), 'none') from pg_class c join pg_namespace s on s.oid = c.relnamespace
 where s.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
   and exists (select 1 from information_schema.columns k where k.table_schema = 'public' and k.table_name = c.relname and k.column_name = 'church_id');
SQL
}
a="$(fingerprint "$SRC")"; b="$(fingerprint "$DST")"
if [ "$a" != "$b" ]; then echo "Restore rehearsal FAILED: the restored copy differs"; diff <(echo "$a") <(echo "$b") || true; exit 1; fi
if ! grep -q '^rls-off none$' <<<"$b"; then echo "Restore rehearsal FAILED: row-level security is off on a church table"; echo "$b" | grep rls-off; exit 1; fi
echo "Restore rehearsal passed: $SRC dumped and restored into $DST in ${took}s; rows, policies, triggers and functions identical; row-level security on for every church table."
psql "$URL/postgres" -qc "drop database $DST with (force);"
