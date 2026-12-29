"""The employer site the form benchmark applies to, served from this machine: the pages in forms/, a
place to send them, an upload that can fail, and lists that load from the server. Everything that
arrives is written down, so a test can say exactly what an employer would have received."""

import asyncio
import json
import re
import socket
import threading
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import uvicorn
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from starlette.routing import Route

HERE = Path(__file__).with_name("forms")
CITIES = [
    "Lagos, Lagos, Nigeria",
    "Lagos, Algarve, Portugal",
    "London, England, United Kingdom",
    "Abuja, FCT, Nigeria",
]


class Site:
    def __init__(self) -> None:
        self.received: dict[str, list[dict[str, list[Any]]]] = defaultdict(list)
        self.uploads: dict[str, dict[str, Any]] = {}
        self.origin = ""

    async def page(self, request: Request) -> Response:
        return HTMLResponse((HERE / f"{request.path_params['name']}.html").read_text())

    async def kit(self, request: Request) -> Response:
        return Response((HERE / "kit.js").read_text(), media_type="text/javascript")

    async def done(self, request: Request) -> Response:
        return HTMLResponse("<html><body><h2>Thank you for applying!</h2></body></html>")

    async def _read(self, request: Request) -> dict[str, list[Any]]:
        got: dict[str, list[Any]] = defaultdict(list)
        for k, v in (await request.form()).multi_items():
            if isinstance(v, str):
                got[k].append(v)
            elif v.filename:
                data = await v.read()
                got[k].append(
                    {"file": v.filename, "type": v.content_type, "size": len(data),
                     "head": data[:4].decode("latin1")}
                )  # fmt: skip
        return got

    async def submit(self, request: Request) -> Response:
        q = request.query_params
        got = await self._read(request)
        for k, vals in got.items():  # an upload sent earlier, named by its id
            got[k] = [self.uploads.get(v, v) if isinstance(v, str) else v for v in vals]
        if q.get("refuse"):  # the employer's server says no and keeps nothing
            await asyncio.sleep(float(q.get("wait", 0)))
            return JSONResponse({"error": q["refuse"]}, status_code=422)
        self.received[request.path_params["name"]].append(got)
        await asyncio.sleep(float(q.get("wait", 0)))
        if request.headers.get("x-kit"):
            return JSONResponse({"ok": True})
        return RedirectResponse("/done", status_code=303)

    async def upload(self, request: Request) -> Response:
        await asyncio.sleep(float(request.query_params.get("wait", 0.2)))
        if request.query_params.get("fail"):
            return JSONResponse({}, status_code=500)
        files = [v for vals in (await self._read(request)).values() for v in vals]
        ref = f"up-{len(self.uploads)}-{time.time_ns()}"
        self.uploads[ref] = files[0]
        return JSONResponse({"id": ref})

    async def cities(self, request: Request) -> Response:
        await asyncio.sleep(0.15)
        q = request.query_params["q"].lower()
        return JSONResponse([c for c in CITIES if q and c.lower().startswith(q)])

    def start(self) -> None:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        app = Starlette(
            routes=[
                Route("/kit.js", self.kit),
                Route("/done", self.done),
                Route("/cities", self.cities),
                Route("/forms/{name}", self.page),
                Route("/submit/{name}", self.submit, methods=["POST"]),
                Route("/upload/{name}", self.upload, methods=["POST"]),
            ]
        )
        self.server = uvicorn.Server(
            uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error")
        )
        self.thread = threading.Thread(target=self.server.run, daemon=True)
        self.thread.start()
        while not self.server.started:
            time.sleep(0.02)
        self.origin = f"http://127.0.0.1:{port}"

    def stop(self) -> None:
        self.server.should_exit = True
        self.thread.join(timeout=5)


def names() -> list[str]:
    return sorted(p.stem for p in HERE.glob("*.json"))


def spec(name: str) -> dict[str, Any]:
    out: dict[str, Any] = json.loads((HERE / f"{name}.json").read_text())
    return out


def matches(want: Any, got: list[Any]) -> bool:
    """Is what arrived what should have? `want` is the exact text, a list of them, or a rule."""
    from datetime import date, datetime

    if isinstance(want, list):
        return sorted(want) == sorted(str(g) for g in got)
    if isinstance(want, dict) and "file" in want:
        return (
            len(got) == 1
            and isinstance(got[0], dict)
            and got[0]["file"].lower().endswith("." + want["file"])
            and got[0]["size"] > 0
            and want["file"] in {"docx": got[0]["type"].replace("wordprocessingml.document", "docx"),
                                 "pdf": got[0]["type"]}[want["file"]]
        )  # fmt: skip
    if len(got) != 1 or not isinstance(got[0], str):
        return want in ("", None) and not any(got)
    one = got[0]
    if isinstance(want, dict):
        if "digits" in want:  # a telephone number, however the page writes it
            return re.sub(r"\D", "", one).lstrip("0") in (want["digits"], want["digits"][-10:])
        if "days" in want:  # a date so many days from now, written the page's way
            try:
                d = datetime.strptime(one, want["format"]).date()
            except ValueError:
                return False
            return abs((d - date.today()).days - want["days"]) <= 1
        if "starts" in want:
            return one.startswith(want["starts"]) and len(one) <= want["max"]
        if "same" in want:  # rich text and the like: the words, not the spacing
            return " ".join(one.split()) == want["same"]
    return bool(one == want)
