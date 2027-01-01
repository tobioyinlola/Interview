"""Pressing the button on forms that behave badly, in a real browser: it is pressed once, and what
is not certain is never called a refusal. The desktop app is tried on the same forms."""

import asyncio
import json
import socket
import threading
import time
from pathlib import Path

import pytest

pytest.importorskip("playwright")
import uvicorn  # noqa: E402
from starlette.applications import Starlette  # noqa: E402
from starlette.requests import Request  # noqa: E402
from starlette.responses import HTMLResponse, Response  # noqa: E402
from starlette.routing import Route  # noqa: E402

from app.autoapply import browserform  # noqa: E402
from app.autoapply.adapters import AdapterError  # noqa: E402

SPEC = json.loads(Path(__file__).with_name("press_cases.json").read_text())
SCRIPTS = {c["name"]: c["script"] for c in SPEC["cases"]}
POSTS: list[str] = []


async def show(request: Request) -> Response:
    script = SCRIPTS[request.path_params["name"]]
    return HTMLResponse(SPEC["page"].replace("SCRIPT", script))


async def post(request: Request) -> Response:
    POSTS.append(request.query_params["s"])
    return Response("{}", status_code=int(request.query_params["s"]))


async def puzzle(request: Request) -> Response:
    return HTMLResponse("<p>Pick the buses</p>")


@pytest.fixture(scope="module")
def site():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    app = Starlette(
        routes=[
            Route("/press/{name}", show),
            Route("/press-post", post, methods=["POST"]),
            Route("/puzzle", puzzle),
        ]
    )
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    thread.join(5)


@pytest.mark.parametrize("case", SPEC["cases"], ids=lambda c: c["name"])
def test_what_a_press_leads_to(case, site, monkeypatch):
    POSTS.clear()
    monkeypatch.setattr(browserform, "SUBMIT_MS", 4000)
    monkeypatch.setattr(browserform, "STATE_S", 1)
    form = browserform.BrowserForm(hosts=("127.0.0.1",))

    async def go():
        return await form.submit(
            f"{site}/press/{case['name']}",
            idempotency_key=case["name"],
            values={"name": "Ada Okoye", "email": "ada@example.com"},
            cv_text="CV",
            cv_filename="cv.pdf",
        )

    if case["want"] == "confirmed":
        assert "submitted" in asyncio.run(go()).evidence
    else:
        with pytest.raises(AdapterError) as e:
            asyncio.run(go())
        want = {"refused": "rejected"}.get(case["want"], case["want"])
        # a form that went away with its "no" cannot be corrected and pressed again
        fixable = case["want"] == "refused" and not case.get("final")
        assert (e.value.code, e.value.refused) == (want, fixable), e.value.message
    assert len(POSTS) == case["posts"], "the button was pressed again"
