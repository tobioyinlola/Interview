"""Every route that is not meant to be public refuses a caller with no sign-in. A new route that
forgets its guard fails here, so it cannot ship open by accident."""

import re
import uuid

PUBLIC = {
    # sign-in and sign-up
    ("POST", "/api/auth/signup"),
    ("POST", "/api/auth/login"),
    ("POST", "/api/auth/password-login"),
    ("POST", "/api/auth/verify"),
    ("POST", "/api/auth/forgot-password"),
    ("POST", "/api/auth/reset-password"),
    ("POST", "/api/auth/app-exchange"),
    ("GET", "/api/auth/providers"),
    ("GET", "/api/plans"),
    # the website's "try it": adverts employers publish themselves, and nothing about any person
    ("GET", "/api/open-jobs"),
    ("GET", "/api/auth/google/start"),
    ("GET", "/api/auth/google/callback"),
    ("POST", "/api/auth/logout"),
    ("POST", "/api/admin/auth/login"),
    ("POST", "/api/admin/auth/verify"),
    ("POST", "/api/admin/auth/logout"),
    ("GET", "/api/admin/auth/me"),  # answers 401 itself
    # the payment company calls this one: it answers 401 without its signature
    ("POST", "/api/billing/bachs/webhook"),
    # health, metrics (token), published releases
    ("GET", "/api/app/releases"),  # the download links on the website
    # links in marketing emails: whoever holds one follows it or unsubscribes, with no sign-in
    ("GET", "/api/mail/{send_id}/open"),
    ("GET", "/api/mail/{send_id}/stop"),
    ("POST", "/api/mail/{send_id}/stop"),
    # a link somebody shared: shows the preview or goes to the website
    ("GET", "/api/s/{token}"),
    ("GET", "/healthz"),
    ("GET", "/readyz"),
    ("GET", "/metrics"),
}


def _fill(path: str) -> str:
    return re.sub(r"\{[^}]+\}", lambda m: str(uuid.uuid4()), path)


async def test_nothing_but_the_sign_in_routes_answers_a_stranger(app, new_client) -> None:
    spec = app.openapi()
    open_routes: list[str] = []
    async with new_client() as stranger:
        for path, ops in spec["paths"].items():
            for method in ops:
                if method.upper() not in {"GET", "POST", "PUT", "PATCH", "DELETE"}:
                    continue
                if (method.upper(), path) in PUBLIC:
                    continue
                r = await stranger.request(
                    method.upper(),
                    _fill(path),
                    json={} if method.upper() != "GET" else None,
                    headers={"x-requested-with": "meet-practice"},
                )
                if r.status_code not in (401, 403, 404, 405, 422, 503):
                    open_routes.append(f"{method.upper()} {path} -> {r.status_code}")
    assert open_routes == []
