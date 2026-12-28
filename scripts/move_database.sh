#!/bin/sh
# Copy the whole database to a new, empty one. Nothing is changed in the old one.
#   SOURCE_URL  the old database      TARGET_URL  the new one, still empty
# All or nothing: if anything fails, or the new one already has tables, nothing is written.
set -eu
found=$(psql "$TARGET_URL" -Atc "select count(*) from information_schema.tables where table_schema = 'public'")
if [ "$found" != "0" ]; then
  echo "STOPPED: the new database already has $found tables. Nothing was copied."
  exit 1
fi
dump=$(mktemp)
trap 'rm -f "$dump"' EXIT
pg_dump --format=custom --no-owner --no-privileges "$SOURCE_URL" > "$dump"
pg_restore --no-owner --no-privileges --single-transaction --exit-on-error -d "$TARGET_URL" "$dump"
bad=0
for t in $(psql "$SOURCE_URL" -Atc "select quote_ident(tablename) from pg_tables where schemaname = 'public' order by 1"); do
  a=$(psql "$SOURCE_URL" -Atc "select count(*) from $t")
  b=$(psql "$TARGET_URL" -Atc "select count(*) from $t")
  if [ "$a" = "$b" ]; then echo "ok $t $a"; else echo "DIFFERENT $t: old $a, new $b"; bad=1; fi
done
if [ "$bad" = "0" ]; then echo "DONE: every table matches."; else echo "CHECK: some tables differ."; exit 1; fi
