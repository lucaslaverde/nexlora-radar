#!/usr/bin/env bash
# Crea desde cero la base de pruebas "radar" en un Postgres LOCAL (nunca Supabase)
# y carga stubs + todos los .sql en orden. Uso: PGHOST=/tmp/pgtest PGPORT=5499 bash supabase/tests/load_local.sh
set -euo pipefail
D="$(cd "$(dirname "$0")/.." && pwd)"
H=${PGHOST:-/tmp/pgtest}; PT=${PGPORT:-5499}
psql -X -q -h "$H" -p "$PT" -U postgres -d postgres -c "drop database if exists radar" -c "create database radar" >/dev/null
for r in anon authenticated service_role; do psql -X -q -h "$H" -p "$PT" -U postgres -d postgres -c "do \$\$ begin create role $r nologin; exception when duplicate_object then null; end \$\$" >/dev/null; done
P="psql -X -q -v ON_ERROR_STOP=1 -h $H -p $PT -U postgres -d radar"
sed '/^create role/d' "$D/tests/stubs_local.sql" | $P >/dev/null
for f in schema v2 v3 v4 v5 $(ls "$D" | grep -E '^v[0-9]+\.sql$' | sed 's/\.sql$//' | sort -V | awk '$0!~/^v[2-5]$/'); do
  [ -f "$D/$f.sql" ] || continue
  grep -v '^create extension' "$D/$f.sql" | $P >/dev/null 2>&1 || { echo "FALLO al cargar $f.sql"; grep -v '^create extension' "$D/$f.sql" | $P 2>&1 | tail -5; exit 1; }
  echo "cargado $f.sql"
done
