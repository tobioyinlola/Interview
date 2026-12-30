"""Gmail, through Google's OAuth and REST API. Not exercised against the live service in this
repository: it is tested with recorded responses only, and needs a Google Cloud project with the
Gmail API enabled and the sensitive scopes approved before real use (see docs/auto-apply.md)."""

import base64
import hashlib
import hmac
import json
import secrets
import time
from datetime import UTC, datetime
from email.message import EmailMessage as MimeMessage
from email.utils import parsedate_to_datetime
from typing import Any
from urllib.parse import urlencode

import httpx

from app.autoapply import crypto
from app.autoapply.adapters import AdapterError, InboundMessage, MailAttachment, SentMessage
from app.config import Settings

API = "https://gmail.googleapis.com/gmail/v1/users/me"
SCOPES = (
    "https://www.googleapis.com/auth/gmail.send "
    "https://www.googleapis.com/auth/gmail.readonly "
    "openid email"
)
STATE_COOKIE = "aa_mailbox_state"
STATE_TTL = 600
APP_STATE = "app."


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


class GmailOAuth:
    """Connecting a mailbox. The `state` is bound to the person who started it by a signed,
    short-lived cookie that also names their user id, so a callback cannot attach someone else's
    mailbox to this account."""

    def __init__(self, s: Settings, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.s, self._transport = s, transport

    # One Google client can do both jobs: sign-in and sending mail. GMAIL_CLIENT_ID/SECRET override
    # it, otherwise the sign-in client (GOOGLE_CLIENT_ID/SECRET) is used: nothing extra to set up.
    @property
    def client_id(self) -> str:
        return self.s.gmail_client_id or self.s.google_client_id

    @property
    def client_secret(self) -> str:
        return (
            self.s.gmail_client_secret.get_secret_value()
            or self.s.google_client_secret.get_secret_value()
        )

    @property
    def enabled(self) -> bool:
        return bool(self.client_id and self.client_secret)

    @property
    def redirect_uri(self) -> str:
        return f"{self.s.api_public_url.rstrip('/')}/api/autoapply/mailbox/callback"

    def _sign(self, payload: str) -> str:
        key = self.s.cookie_secret.get_secret_value().encode()
        return _b64(hmac.new(key, payload.encode(), hashlib.sha256).digest())

    def begin(self, user_id: str, login_hint: str = "") -> tuple[str, str]:
        """(address to send the browser to, value for the state cookie)."""
        state = secrets.token_urlsafe(32)
        expires = int(time.time()) + STATE_TTL
        body = f"{state}.{user_id}.{expires}"
        return self._address(state, login_hint), f"{body}.{self._sign(body)}"

    def _address(self, state: str, login_hint: str) -> str:
        params = {
            "client_id": self.client_id,
            "redirect_uri": self.redirect_uri,
            "response_type": "code",
            "scope": SCOPES,
            "state": state,
            "access_type": "offline",
            "prompt": "consent",
        }
        if login_hint:  # opens on the account they signed up with, so it is one tap
            params["login_hint"] = login_hint
        return f"{self.s.google_auth_url}?{urlencode(params)}"

    # An installed app has no cookie in the browser Google opens in, so there the state itself says
    # (encrypted) who started and the hash of a secret only their app holds. The callback connects
    # nothing: it hands the app a ticket, which that person's app must bring back with the secret.
    # Someone tricked into approving another person's request therefore gives nothing away.

    def begin_app(self, user_id: str, challenge: str, login_hint: str = "") -> str:
        state = self._seal({"for": "state", "user": user_id, "challenge": challenge})
        return self._address(APP_STATE + state, login_hint)

    def ticket(self, state: str, code: str) -> str | None:
        """What the app is handed after Google, or None if the state is not one of ours."""
        started = self._open(state.removeprefix(APP_STATE), "state")
        return self._seal({**started, "for": "ticket", "code": code}) if started else None

    def redeem(self, ticket: str, user_id: str, challenge: str) -> str | None:
        """Google's code, only for the person and the app that started."""
        t = self._open(ticket, "ticket")
        if not t or t["user"] != user_id or not hmac.compare_digest(t["challenge"], challenge):
            return None
        return str(t["code"])

    def _seal(self, data: dict[str, Any]) -> str:
        return crypto.encrypt(self.s, json.dumps({"until": time.time() + STATE_TTL, **data}))

    def _open(self, sealed: str, purpose: str) -> dict[str, Any] | None:
        try:
            data: dict[str, Any] = json.loads(crypto.decrypt(self.s, sealed))
        except (crypto.CryptoError, ValueError):
            return None
        good = isinstance(data, dict) and data.get("for") == purpose
        return data if good and data["until"] >= time.time() else None

    def check_state(self, cookie: str | None, state: str, user_id: str) -> bool:
        if not cookie:
            return False
        try:
            st, uid, exp, sig = cookie.rsplit(".", 3)
        except ValueError:
            return False
        body = f"{st}.{uid}.{exp}"
        return (
            hmac.compare_digest(sig, self._sign(body))
            and hmac.compare_digest(st, state)
            and uid == user_id
            and int(exp) >= int(time.time())
        )

    async def exchange(self, code: str) -> tuple[str, str]:
        """(email address, credential to store). The credential is the refresh token."""
        try:
            async with httpx.AsyncClient(transport=self._transport, timeout=15) as c:
                r = await c.post(
                    self.s.google_token_url,
                    data={
                        "code": code,
                        "client_id": self.client_id,
                        "client_secret": self.client_secret,
                        "redirect_uri": self.redirect_uri,
                        "grant_type": "authorization_code",
                    },
                )
        except httpx.HTTPError:
            raise AdapterError("network", "Google could not be reached.", transient=True) from None
        if r.status_code != 200:
            raise AdapterError("rejected", "Google did not accept the connection.")
        data = r.json()
        refresh = data.get("refresh_token")
        if not refresh:
            raise AdapterError("rejected", "Google did not give lasting access. Try again.")
        try:
            claims = json.loads(base64.urlsafe_b64decode(data["id_token"].split(".")[1] + "=="))
        except (KeyError, ValueError, IndexError):
            raise AdapterError("rejected", "Google did not say which mailbox this is.") from None
        if not claims.get("email") or not claims.get("email_verified", False):
            raise AdapterError("rejected", "That Google address is not verified.")
        return str(claims["email"]).lower(), refresh


class GmailAdapter:
    name = "gmail"
    real = True

    def __init__(self, s: Settings, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.s, self._transport = s, transport

    async def _call(self, method: str, url: str, token: str | None = None, **kw: Any) -> Any:
        headers = kw.pop("headers", {})
        if token:
            headers["authorization"] = f"Bearer {token}"
        try:
            async with httpx.AsyncClient(transport=self._transport, timeout=20) as c:
                r = await c.request(method, url, headers=headers, **kw)
        except (httpx.ConnectError, httpx.ConnectTimeout):
            raise AdapterError("network", "Gmail could not be reached.", transient=True) from None
        except httpx.TimeoutException:
            # the request may have been accepted: the caller must not assume it was not
            raise AdapterError("ambiguous", "Gmail did not answer in time.") from None
        except httpx.HTTPError:
            raise AdapterError("ambiguous", "The connection to Gmail was lost.") from None
        if r.status_code in (401, 403):
            raise AdapterError("reauth", "The mailbox needs to be reconnected.")
        if r.status_code == 404:
            return None
        if r.status_code == 429 or r.status_code >= 500:
            raise AdapterError("unavailable", "Gmail is busy.", transient=r.status_code == 429)
        if r.status_code >= 400:
            raise AdapterError("rejected", f"Gmail answered {r.status_code}.")
        return r.json() if r.content else {}

    async def _access(self, refresh: str) -> str:
        try:
            async with httpx.AsyncClient(transport=self._transport, timeout=15) as c:
                r = await c.post(
                    self.s.google_token_url,
                    data={
                        "client_id": GmailOAuth(self.s).client_id,
                        "client_secret": GmailOAuth(self.s).client_secret,
                        "refresh_token": refresh,
                        "grant_type": "refresh_token",
                    },
                )
        except httpx.HTTPError:
            raise AdapterError("network", "Google could not be reached.", transient=True) from None
        if r.status_code in (400, 401):
            raise AdapterError("reauth", "The mailbox needs to be reconnected.")
        if r.status_code != 200:
            raise AdapterError("unavailable", "Google is busy.", transient=True)
        return str(r.json()["access_token"])

    async def send(
        self,
        token: str,
        *,
        sender: str,
        to: str,
        subject: str,
        body: str,
        attachments: list[MailAttachment],
        message_id: str,
    ) -> SentMessage:
        access = await self._access(token)
        msg = MimeMessage()
        msg["From"], msg["To"], msg["Subject"] = sender, to, subject
        msg["Message-ID"] = f"<{message_id}>"
        msg.set_content(body)
        for a in attachments:
            main, _, sub = a.mime.partition("/")
            msg.add_attachment(a.content, maintype=main, subtype=sub, filename=a.filename)
        raw = _b64(msg.as_bytes())
        data = await self._call("POST", f"{API}/messages/send", access, json={"raw": raw})
        return SentMessage(message_id, data.get("threadId"), data.get("id"))

    async def find_sent(self, token: str, message_id: str) -> SentMessage | None:
        access = await self._access(token)
        q = urlencode({"q": f"rfc822msgid:{message_id} in:sent", "maxResults": 1})
        data = await self._call("GET", f"{API}/messages?{q}", access)
        found = (data or {}).get("messages") or []
        return SentMessage(message_id, found[0].get("threadId"), found[0]["id"]) if found else None

    @staticmethod
    def _text_of(payload: dict[str, Any]) -> str:
        """The plain-text part of a message, up to 2,000 characters. Read for classification and
        then dropped: it is never stored or logged."""
        stack, found = [payload], ""
        while stack and not found:
            part = stack.pop(0)
            if part.get("mimeType") == "text/plain" and part.get("body", {}).get("data"):
                raw = part["body"]["data"]
                found = base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)).decode(
                    "utf-8", "replace"
                )
            stack.extend(part.get("parts", []))
        return found[:2000]

    async def _inbound(self, access: str, provider_id: str) -> InboundMessage | None:
        m = await self._call("GET", f"{API}/messages/{provider_id}?format=full", access)
        if not m or "SENT" in m.get("labelIds", []) or "DRAFT" in m.get("labelIds", []):
            return None
        h = {x["name"].lower(): x["value"] for x in m.get("payload", {}).get("headers", [])}
        try:
            received = parsedate_to_datetime(h["date"]).astimezone(UTC)
        except (KeyError, TypeError, ValueError):
            received = datetime.fromtimestamp(int(m.get("internalDate", "0")) / 1000, UTC)
        return InboundMessage(
            provider_id=provider_id,
            thread_id=m.get("threadId"),
            message_id=h.get("message-id", "").strip("<>"),
            from_addr=h.get("from", ""),
            subject=h.get("subject", ""),
            snippet=self._text_of(m.get("payload", {})) or m.get("snippet", ""),
            received_at=received,
            in_reply_to=h.get("in-reply-to", "").strip("<>") or None,
            references=[r.strip("<>") for r in h.get("references", "").split() if r],
        )

    async def read_since(self, token: str, cursor: str | None) -> tuple[list[InboundMessage], str]:
        access = await self._access(token)
        ids: list[str] = []
        profile = await self._call("GET", f"{API}/profile", access)
        newest = str((profile or {}).get("historyId", cursor or "0"))
        if cursor:
            page = await self._call(
                "GET",
                f"{API}/history?startHistoryId={cursor}&historyTypes=messageAdded&maxResults=100",
                access,
            )
            if page is not None:  # None: the cursor is too old, so read recent mail instead
                for h in page.get("history", []):
                    ids += [m["message"]["id"] for m in h.get("messagesAdded", [])]
                cursor_ok = True
            else:
                cursor_ok = False
        else:
            cursor_ok = False
        if not cursor_ok:
            q = urlencode({"q": "newer_than:14d in:inbox", "maxResults": 50})
            data = await self._call("GET", f"{API}/messages?{q}", access)
            ids = [m["id"] for m in (data or {}).get("messages", [])]
        out: list[InboundMessage] = []
        for pid in dict.fromkeys(ids):
            msg = await self._inbound(access, pid)
            if msg is not None:
                out.append(msg)
        return out, newest

    async def recent(self, token: str, since: datetime) -> list[InboundMessage]:
        access = await self._access(token)
        q = urlencode({"q": f"after:{int(since.timestamp())}", "maxResults": 10})
        data = await self._call("GET", f"{API}/messages?{q}", access)
        got = [await self._inbound(access, m["id"]) for m in (data or {}).get("messages", [])]
        return [m for m in got if m is not None]

    async def revoke(self, token: str) -> None:
        try:
            async with httpx.AsyncClient(transport=self._transport, timeout=10) as c:
                await c.post("https://oauth2.googleapis.com/revoke", data={"token": token})
        except httpx.HTTPError:
            pass  # revoking is best effort: the stored token is deleted either way
