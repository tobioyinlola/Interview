"""One-off: hand the tables of SOURCE_URL to db_copy_target.py, only to whoever has COPY_TOKEN. Reads, never
writes. Delete the service that runs it straight after the copy (docs/move-to-brimble.md)."""

import asyncio, hmac, json, os
import asyncpg
from aiohttp import web
from db_copy_shared import SQL, tables

TOKEN = os.environ["COPY_TOKEN"]


@web.middleware
async def auth(req, handler):
    if not hmac.compare_digest(req.headers.get("Authorization", ""), "Bearer " + TOKEN):
        return web.Response(status=404)
    return await handler(req)


async def meta(req):
    c = await asyncpg.connect(os.environ["SOURCE_URL"])
    try:
        seqs = [
            [r[0], r[1]]
            for r in await c.fetch(
                "select sequencename, last_value from pg_sequences where schemaname='public'"
            )
        ]
        return web.json_response(
            {
                "head": await c.fetchval("select version_num from alembic_version"),
                "size": await c.fetchval("select pg_database_size(current_database())"),
                "seqs": seqs,
                "busy": [
                    r[0]
                    for r in await c.fetch(
                        "select distinct coalesce(host(client_addr),'-') from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid()"
                    )
                ],
                "tables": await tables(c),
            }
        )
    finally:
        await c.close()


async def copy(req):
    c = await asyncpg.connect(os.environ["SOURCE_URL"])
    try:
        t = req.match_info["t"]
        cols = dict(await c.fetch(SQL))[t]
        res = web.StreamResponse(headers={"Content-Type": "application/octet-stream"})
        await res.prepare(req)

        async def w(b):
            await res.write(bytes(b))

        await c.copy_from_table(t, schema_name="public", columns=cols, output=w, format="binary")
        await res.write_eof()
        return res
    finally:
        await c.close()


if __name__ == "__main__":
    app = web.Application(middlewares=[auth])
    app.add_routes([web.get("/meta", meta), web.get("/copy/{t}", copy)])
    web.run_app(app, host="0.0.0.0", port=int(os.environ.get("PORT", 8080)))
