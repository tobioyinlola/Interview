"""What both ends of the copy count and compare."""

SQL = "select table_name, array_agg(column_name::text order by column_name) from information_schema.columns where table_schema='public' and is_generated='NEVER' and table_name in (select tablename from pg_tables where schemaname='public') group by 1 order by 1"


def q(n):
    return '"' + n.replace('"', '""') + '"'


async def tables(c):
    await c.execute("set timezone='UTC'")
    out = {}
    for t, cols in await c.fetch(SQL):
        r = await c.fetchrow(
            f"select count(*) n, md5(coalesce(string_agg(h, '' order by h), '')) h from (select md5(row({','.join(map(q, cols))})::text) h from {q(t)}) x"
        )
        out[t] = {"cols": cols, "n": r["n"], "h": r["h"]}
    return out
