"""One-off: fill the empty database DATABASE_URL from db_copy_source.py at the address given. All or nothing:
every table must end up identical, or it is undone. Add "check" to look without copying."""

import asyncio, json, os, sys
import asyncpg, httpx

B, H = (
    sys.argv[1],
    {"Authorization": "Bearer " + os.environ["COPY_TOKEN"], "Accept-Encoding": "identity"},
)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from db_copy_shared import tables  # noqa: E402


async def main():
    async with httpx.AsyncClient(headers=H, timeout=600) as h:
        m = (await h.get(B + "/meta")).raise_for_status().json()
        print(
            "source",
            m["head"],
            m["size"] // 2**20,
            "MB, others connected:",
            m["busy"],
            "rows",
            sum(x["n"] for x in m["tables"].values()),
            flush=True,
        )
        c = await asyncpg.connect(os.environ["DATABASE_URL"].replace("+asyncpg", ""))
        here = await tables(c)
        assert await c.fetchval("select version_num from alembic_version") == m["head"], (
            "different version"
        )
        for t, x in m["tables"].items():
            assert here.get(t, {}).get("cols") == x["cols"], ("different columns", t)
        assert set(here) == set(m["tables"]), set(here) ^ set(m["tables"])
        full = [t for t in here if here[t]["n"] and t != "alembic_version"]
        print("already has rows:", {t: here[t]["n"] for t in full}, flush=True)
        if any(here[t]["h"] != m["tables"][t]["h"] for t in full):
            print("STOPPED: target not empty")
            return
        if "check" in sys.argv:
            print("CHECK ONLY")
            return
        async with c.transaction():
            await c.execute("set local session_replication_role = replica")
            for t, x in m["tables"].items():
                if t in full or t == "alembic_version" or not x["n"]:
                    continue
                async with h.stream("GET", f"{B}/copy/{t}") as r:
                    r.raise_for_status()
                    await c.copy_to_table(
                        t,
                        schema_name="public",
                        columns=x["cols"],
                        source=r.aiter_bytes(),
                        format="binary",
                    )
                print("copied", t, x["n"], flush=True)
            for s, v in m["seqs"]:
                if v is not None:
                    await c.execute("select setval($1::text::regclass, $2)", 'public."%s"' % s, v)
            now = await tables(c)
            bad = [
                t
                for t in now
                if (now[t]["n"], now[t]["h"]) != (m["tables"][t]["n"], m["tables"][t]["h"])
            ]
            again = (await h.get(B + "/meta")).json()["tables"]
            moved = [t for t in again if again[t] != m["tables"][t]]
            print("DIFFERENT:", bad, "CHANGED MEANWHILE:", moved, flush=True)
            if bad or moved:
                raise SystemExit("ROLLED BACK")
        await c.execute("analyze")
        print(
            "DONE every table identical:",
            len(now),
            "tables,",
            sum(x["n"] for x in now.values()),
            "rows",
            flush=True,
        )


asyncio.run(main())
