"""Handing a result from the phone's or computer's own browser back to the installed app.

The app makes a secret (the verifier) before the browser opens and sends only its hash (the
challenge). What comes back is worthless without the secret, so another program that catches the
interviewmeet:// address gets nothing."""

import base64
import hashlib
import re
from html import escape
from urllib.parse import urlencode

from fastapi.responses import HTMLResponse

APP_SCHEME = "interviewmeet"  # the address the system browser hands the result to
CHALLENGE = re.compile(r"^[A-Za-z0-9_-]{43}$")  # base64url of a SHA-256 hash


def challenge_of(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def app_handoff(params: dict[str, str], done: str = "You are signed in") -> HTMLResponse:
    """The page the system browser shows after Google. It opens the app by itself, and has a button
    for browsers that want a tap first. Plain markup only: no script, no stylesheet."""
    link = escape(f"{APP_SCHEME}://auth?{urlencode(params)}", quote=True)
    ok = "error" not in params
    body = (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        "<title>RoleQuiver</title>"
        f'<meta http-equiv="refresh" content="0;url={link}"></head>'
        "<body style=\"font-family:'Plus Jakarta Sans',system-ui,sans-serif;background:#f4f4f5;"
        "color:#1a1a1c;margin:0;"
        'min-height:100vh;display:grid;place-items:center;text-align:center">'
        '<main style="max-width:24rem;padding:1.5rem">'
        f"<h1>{done if ok else 'That did not finish'}</h1>"
        f"<p>{'Return to the app to continue.' if ok else 'Go back to the app to try again.'}</p>"
        f'<p><a href="{link}" style="display:inline-block;background:#ff4d1f;color:#1a1a1c;'
        'font-weight:600;text-decoration:none;padding:.9rem 1.6rem;border-radius:999px">'
        "Open RoleQuiver</a></p>"
        "</main></body></html>"
    )
    r = HTMLResponse(body)
    r.headers["Cache-Control"] = "no-store"
    r.headers["Referrer-Policy"] = "no-referrer"
    return r
