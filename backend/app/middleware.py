import logging
import re
import time
import uuid

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.logging_config import request_id_var
from app.security import CSRF_HEADER, CSRF_VALUE, bearer_token

log = logging.getLogger("app.request")


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Assigns a request id, returns it in a header, and logs route, status and duration only."""

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        rid = request.headers.get("x-request-id") or uuid.uuid4().hex
        token = request_id_var.set(rid)
        start = time.perf_counter()
        try:
            response = await call_next(request)
        finally:
            request_id_var.reset(token)
        response.headers["x-request-id"] = rid
        log.info(
            "request",
            extra={
                "fields": {
                    "route": request.url.path,
                    "method": request.method,
                    "status": response.status_code,
                    "duration_ms": round((time.perf_counter() - start) * 1000, 1),
                }
            },
        )
        return response


_UNSUBSCRIBE = re.compile(r"/api/mail/[0-9a-z-]{1,40}/stop")


class CsrfMiddleware(BaseHTTPMiddleware):
    """State-changing API requests must carry the custom header. A cross-site form or fetch
    without CORS approval cannot add it, so it blocks cross-site request forgery on top of
    SameSite cookies."""

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        if (
            request.method in {"POST", "PUT", "PATCH", "DELETE"}
            and request.url.path.startswith("/api/")
            and request.headers.get(CSRF_HEADER) != CSRF_VALUE
            # sent by the payment company, not a browser: it proves itself with a signature
            and request.url.path != "/api/billing/paystack/webhook"
            # "unsubscribe" in an email: pressed in a mail app, and carries its own secret address
            and not _UNSUBSCRIBE.fullmatch(request.url.path)
            # a bearer token is never sent by the browser on its own, so a forged cross-site request
            # cannot carry one: that is what the header is protecting against
            and not bearer_token(request)
        ):
            return JSONResponse(
                {
                    "error": {
                        "code": "csrf_failed",
                        "message": "Missing request header.",
                        "request_id": request_id_var.get(),
                    }
                },
                status_code=403,
            )
        return await call_next(request)
