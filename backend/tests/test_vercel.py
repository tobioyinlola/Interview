"""The website on Vercel: same rules as our own web server, whichever folder Vercel is pointed at."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).parents[2]
FROM_ROOT = json.loads((ROOT / "vercel.json").read_text())
FROM_FRONTEND = json.loads((ROOT / "frontend/vercel.json").read_text())


def test_both_files_say_the_same() -> None:
    for key in ("rewrites", "headers", "framework"):
        assert FROM_ROOT[key] == FROM_FRONTEND[key]
    for key in ("installCommand", "buildCommand"):
        assert FROM_ROOT[key] == "cd frontend && " + FROM_FRONTEND[key]


def test_pages_carry_the_security_headers_nginx_sends() -> None:
    nginx = (ROOT / "frontend/nginx.conf.template").read_text()
    page = nginx.split("location / {")[1]
    sent = {h["key"]: h["value"] for h in FROM_ROOT["headers"][0]["headers"]}
    socket = re.search(r"wss://\S+(?=;)", sent["Content-Security-Policy"])
    assert socket and f"VITE_WS_BASE_URL={socket[0]} " in FROM_ROOT["buildCommand"]
    for name, value in re.findall(r'add_header (\S+) "(.*?)" always;', page):
        if name == "Cache-Control":
            continue
        want = value.replace("wss://$host ${API_ORIGIN} ${API_WS_ORIGIN}", socket[0])
        assert sent[name] == want, name
