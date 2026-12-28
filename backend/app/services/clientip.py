"""The caller's address when the app sits behind a proxy that adds it to X-Forwarded-For."""

import hmac
import ipaddress
from collections.abc import Callable

from app.config import Settings


def forwarded_client_ip(header: str) -> str | None:
    """The address the proxy saw, from an X-Forwarded-For value.

    Each proxy adds the address it saw to the END of the list, so the first entries can be made up
    by the caller and are not trusted. This takes the last address that is a public one, which is
    the one our own edge added, and skips internal addresses (private, loopback, shared-carrier
    ranges) that a hop inside the platform may have appended after it."""
    for part in reversed([p.strip() for p in header.split(",")]):
        try:
            ip = ipaddress.ip_address(part)
        except ValueError:
            continue
        if ip.is_global:
            return str(ip)
    return None


def caller_ip(header: Callable[[str], str | None], settings: Settings) -> str | None:
    """The visitor's address. When our own web server forwarded the request over the internet and
    proves it with EDGE_KEY, what it was told counts; otherwise X-Forwarded-For as our edge wrote
    it."""
    key = settings.edge_key.get_secret_value()
    if key and hmac.compare_digest((header("x-edge-key") or "").encode(), key.encode()):
        seen = forwarded_client_ip(header("x-edge-forwarded") or "")
        if seen:
            return seen
    return forwarded_client_ip(header("x-forwarded-for") or "")
