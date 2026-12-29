"""Applications carried out on the candidate's own computer, by the desktop app.

The server stays the one owner of every decision. The desktop asks for work, does the part that
needs a browser the candidate can watch, and reports back; it is never trusted to say what is
allowed:

  claim      the same claim the server's own worker makes (outbox.claim_next), made for the
             "desktop" executor. The application row is locked, the attempt has a unique key and a
             lease, so the desktop and the server can never both send it.
  events     progress while filling in the form. Each one renews the lease and is recorded; the
             answer says whether the candidate pressed skip or stop.
  dispatch   everything is checked again by the server (consent, campaign, quotas, the listing,
             the operator's switches) immediately before the submit button; only then does the
             attempt become 'dispatched' and the desktop may press it.
  result     what the page showed. A success needs the employer's own words as proof, checked here
             against what that system's confirmation looks like.

A desktop that vanishes leaves a lease that runs out, and the ordinary reconciliation then releases
or settles the attempt exactly as it does for a server worker that died."""

import base64
import hashlib
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.autoapply import answers as answers_mod
from app.autoapply import ats, campaign, cvfile, gaps, judge, outbox, runlog, switches
from app.autoapply.adapters import AdapterError, FormReceipt, FormSchema
from app.config import Settings
from app.models import Application, Executor, JobPosting, SubmissionAttempt

# the checkpoints a desktop may report while filling in a form
ALLOWED_EVENTS = {
    "form_discovered",
    "field_completed",
    "document_uploaded",
    "answer_resolved",
    "step_completed",
    "application_validated",
}
MAX_EVENTS = 60  # in one report
AWAY = timedelta(minutes=30)  # nobody was at the computer: how long before it is tried again there
NOT_PRESSED = "The form's submit button could not be pressed."
OUTCOMES = ("confirmed", "failed", "needs_input", "handed_over", "interrupted", "ambiguous")


class DesktopForm:
    """Stands in for the form adapter when the last checks are made for a desktop attempt: what the
    checks need to know is that this one is real and which kill switch covers it."""

    name = "desktop"
    real = True

    def supports(self, application_url: str) -> bool:
        return True

    async def read_form(self, application_url: str) -> FormSchema:
        raise NotImplementedError

    async def submit(self, *args: Any, **kw: Any) -> FormReceipt:
        raise NotImplementedError

    async def find_receipt(
        self, application_url: str, *, idempotency_key: str
    ) -> FormReceipt | None:
        return None


def _adapters(adapters: outbox.Adapters) -> outbox.Adapters:
    return outbox.Adapters(form=DesktopForm(), mailbox=adapters.mailbox, settings=adapters.settings)


# ------------------------------------------------------------------------------- check in


async def register(
    maker: async_sessionmaker[AsyncSession],
    user_id: uuid.UUID,
    *,
    executor_id: str,
    name: str,
    platform: str,
    app_version: str,
    now: datetime,
) -> dict[str, Any]:
    """The desktop says it is open. Returns what it should know: whether to work, and how."""
    async with maker() as db:
        row = (
            await db.execute(
                select(Executor).where(
                    Executor.user_id == user_id, Executor.executor_id == executor_id
                )
            )
        ).scalar_one_or_none()
        if row is None:
            row = Executor(user_id=user_id, executor_id=executor_id)
            db.add(row)
        row.name, row.platform, row.app_version, row.last_seen = (
            name[:80],
            platform[:20],
            app_version[:30],
            now,
        )
        state = await runlog.state_for(db, user_id)
        out = {
            "mode": state.execution_mode,
            "stopped": state.stopped,
            "speed": state.speed,
            "forms_here": runlog.who_runs_forms(state, True) == "desktop",
        }
        await db.commit()
        return out


# ---------------------------------------------------------------------------------- claim


async def _documents(db: AsyncSession, user_id: uuid.UUID, pkg: dict[str, Any]) -> dict[str, Any]:
    # the CV the candidate uploaded, exactly as it is, under its own name
    cv, name, _ = await cvfile.sent_cv(
        db, user_id, str((pkg.get("cv") or {}).get("submitted_text") or "")
    )
    out: dict[str, Any] = {
        "resume": {
            "name": name,
            "b64": base64.b64encode(cv).decode(),
            "sha256": hashlib.sha256(cv).hexdigest(),
        }
    }
    text = str((pkg.get("cv") or {}).get("submitted_text") or "")
    if text.strip() and not name.lower().endswith(".pdf"):  # for a box that takes only a PDF
        pdf = cvfile.render_pdf(text)
        out["resume_pdf"] = {
            "name": name.rsplit(".", 1)[0] + ".pdf",
            "b64": base64.b64encode(pdf).decode(),
            "sha256": hashlib.sha256(pdf).hexdigest(),
        }
    cover = str(pkg.get("cover_text") or "")
    if cover.strip():
        letter = cvfile.render_letter(cover)
        out["cover_letter"] = {
            "name": "Cover letter.pdf",
            "b64": base64.b64encode(letter).decode(),
            "sha256": hashlib.sha256(letter).hexdigest(),
        }
    return out


async def claim(
    maker: async_sessionmaker[AsyncSession],
    user_id: uuid.UUID,
    executor_id: str,
    adapters: outbox.Adapters,
    now: datetime,
) -> dict[str, Any] | None:
    """Hand the desktop the next browser application it may carry out, or None."""
    held = await outbox.claim_next(
        maker, user_id, _adapters(adapters), now, executor="desktop", executor_id=executor_id
    )
    if held is None:
        return None
    async with maker() as db:
        attempt = await db.get(SubmissionAttempt, held.attempt_id)
        app = await db.get(Application, held.application_id)
        assert attempt is not None and app is not None
        posting = await db.get(JobPosting, app.posting_id)
        assert posting is not None
        pkg = app.package or {}
        values = {k: str(v["value"]) for k, v in (pkg.get("answers") or {}).items()}
        # everything on file now (answers saved after this was prepared too), under every name
        # forms use for it; what this application's package says comes first
        on_file, _ = await answers_mod.on_file(db, app.user_id, now)
        for k, v in on_file.items():
            values.setdefault(k, str(v["value"]))
        if answers_mod.WORK_COUNTRIES in on_file:
            # which country a form means is only known from its words: it asks for these answers
            # (draft_answers) with the question, and is told Yes or No for that country
            for k in answers_mod.LEGAL_FIELDS:
                values.pop(k, None)
        cover = str(pkg.get("cover_text") or "").strip()
        if cover:
            values.setdefault("cover_letter", cover)  # for a cover-letter box that takes text
        return {
            "attempt_id": str(attempt.id),
            "application_id": str(app.id),
            "key": attempt.idempotency_key,
            "url": posting.application_url,
            "company": posting.company,
            "title": posting.title,
            "ats": ats.detect(posting.application_url or "").key,
            "values": values,
            "answers": [
                {"field": k, "source": v.get("source")}
                for k, v in (pkg.get("answers") or {}).items()
            ],
            "documents": await _documents(db, app.user_id, pkg),
            "cv_version": outbox.cv_version(pkg),
            "lease_seconds": int(runlog.LEASE.total_seconds()),
        }


# -------------------------------------------------------------------------------- the rest


async def _mine(
    db: AsyncSession,
    user_id: uuid.UUID,
    attempt_id: uuid.UUID,
    executor_id: str,
    states: tuple[str, ...],
) -> tuple[SubmissionAttempt, Application] | None:
    attempt = await db.get(SubmissionAttempt, attempt_id, with_for_update=True)
    if (
        attempt is None
        or attempt.user_id != user_id
        or attempt.executor != "desktop"
        or attempt.executor_id != executor_id
        or attempt.state not in states
    ):
        return None  # not this desktop's, or it has already ended: never acted on
    app = await db.get(Application, attempt.application_id, with_for_update=True)
    assert app is not None
    return attempt, app


async def report(
    maker: async_sessionmaker[AsyncSession],
    user_id: uuid.UUID,
    attempt_id: uuid.UUID,
    executor_id: str,
    events: list[dict[str, Any]],
    now: datetime,
) -> dict[str, Any] | None:
    """Progress from the desktop. None when the attempt is not this desktop's any more (its lease
    ran out and the server took it back): the desktop must stop."""
    async with maker() as db:
        held = await _mine(db, user_id, attempt_id, executor_id, ("claimed", "dispatched"))
        if held is None:
            return None
        attempt, app = held
        attempt.lease_until = now + runlog.LEASE
        for e in events[:MAX_EVENTS]:
            kind = str(e.get("kind") or "")
            if kind not in ALLOWED_EVENTS:
                continue
            data: dict[str, Any] = e["data"] if isinstance(e.get("data"), dict) else {}
            await runlog.add(
                db,
                user_id,
                kind,
                application_id=app.id,
                attempt_id=attempt.id,
                executor="desktop",
                now=now,
                **{k: v for k, v in data.items() if isinstance(k, str) and k != "kind"},
            )
        await db.commit()
    command = await runlog.take_command(maker, user_id, attempt_id)
    return {"command": command}


async def dispatch(
    maker: async_sessionmaker[AsyncSession],
    user_id: uuid.UUID,
    attempt_id: uuid.UUID,
    executor_id: str,
    adapters: outbox.Adapters,
    now: datetime,
) -> dict[str, Any] | None:
    """The last checks before the submit button. {"ok": True}, or why not (and the attempt is
    given back). None when it is not this desktop's."""
    from app.models import Campaign

    wrapped = _adapters(adapters)
    async with maker() as db:
        held = await _mine(db, user_id, attempt_id, executor_id, ("claimed",))
        if held is None:
            return None
        attempt, app = held
        posting = await db.get(JobPosting, app.posting_id)
        assert posting is not None
        camp = (
            await db.execute(
                select(Campaign).where(Campaign.user_id == user_id, Campaign.status == "active")
            )
        ).scalar_one_or_none()
        prof = await campaign.get_profile(db, user_id)
        off = await switches.active(db)
        state = await runlog.state_for(db, user_id)
        if state.stopped:
            await outbox._release(
                db, attempt, app, action="wait", reason="you stopped the run", now=now
            )
            await db.commit()
            return {"ok": False, "reason": "stopped"}
        command = state.command if state.command in runlog.COMMANDS else None
        if command:
            error = AdapterError("interrupted", command)
            await outbox.settle(db, attempt, app, "form", None, error, now)
            return {"ok": False, "reason": command}
        blocked = await outbox._precheck(
            db, adapters.settings, app, posting, camp, prof, wrapped, now, off
        )
        if blocked is not None:
            action, reason = blocked
            await outbox._release(db, attempt, app, action=action, reason=reason, now=now)
            await db.commit()
            return {"ok": False, "reason": reason}
        attempt.state, attempt.dispatched_at = "dispatched", now
        attempt.lease_until = now + runlog.LEASE
        await runlog.add(
            db,
            user_id,
            "submission_started",
            application_id=app.id,
            attempt_id=attempt.id,
            executor="desktop",
            now=now,
        )
        await db.commit()
        return {"ok": True}


def _judged(seen: Any) -> judge.Verdict | None:
    """The judge's own view of what the desktop saw, or None when it did not say."""
    if not isinstance(seen, dict):
        return None
    return judge.judge(
        judge.page_from(seen.get("before") or {}),
        judge.page_from(seen.get("after") or {}),
        judge.requests_from(seen.get("requests")),
        final=True,
    )


def _nothing_arrived(outcome: dict[str, Any], verdict: judge.Verdict | None) -> bool:
    """After the go-ahead to press: is it certain that the employer did not get it?"""
    if outcome.get("pressed"):
        return False
    if verdict is not None:
        return verdict.clear and verdict.outcome in (judge.REFUSED, judge.HUMAN_CHECK)
    # never pressed at all. An older desktop app says so in words, and nothing else it says is sure
    return outcome.get("pressed") is False or str(outcome.get("message") or "") == NOT_PRESSED


async def finish(
    maker: async_sessionmaker[AsyncSession],
    user_id: uuid.UUID,
    attempt_id: uuid.UUID,
    executor_id: str,
    outcome: dict[str, Any],
    now: datetime,
) -> str | None:
    """How it ended, as the desktop saw it. A success without the employer's own words as proof is
    not a success: it is unconfirmed, and settled like any unknown outcome (never sent again).
    Anything else, once the button may have been pressed, needs the same certainty that nothing
    arrived. A confirmation that comes after we stopped waiting is still taken."""
    status = str(outcome.get("status") or "")
    if status not in OUTCOMES:
        return None
    async with maker() as db:
        states = ("claimed", "dispatched") + (("ambiguous",) if status == "confirmed" else ())
        held = await _mine(db, user_id, attempt_id, executor_id, states)
        if held is None:
            return None
        attempt, app = held
        late = attempt.state == "ambiguous"
        posting = await db.get(JobPosting, app.posting_id)
        assert posting is not None
        system = ats.BY_KEY.get(str(outcome.get("provider") or ""), None) or ats.detect(
            posting.application_url or ""
        )
        message = str(outcome.get("message") or "")[:300]
        result: Any = None
        error: AdapterError | None = None
        verdict = _judged(outcome.get("seen"))
        if status not in ("confirmed", "ambiguous") and attempt.state == "dispatched":
            status = status if _nothing_arrived(outcome, verdict) else "ambiguous"
        if status == "confirmed":
            if verdict is not None:
                proof = verdict.evidence if verdict.outcome == judge.CONFIRMED else ""
            else:
                proof = (
                    ats.confirmation(
                        system,
                        str(outcome.get("url") or ""),
                        str(outcome.get("evidence") or ""),
                        str(outcome.get("before_url") or ""),
                    )
                    or ""
                )
            if late and not proof:
                return None  # already being looked into: this says nothing new
            if attempt.state == "claimed" or not proof:
                error = AdapterError(
                    "ambiguous", "The page did not show the employer's confirmation."
                )
            else:
                ref = hashlib.sha256(attempt.idempotency_key.encode()).hexdigest()[:12]
                result = FormReceipt(
                    reference=f"desktop-{ref}",
                    evidence=proof,
                    provider=system.key,
                    steps=int(outcome.get("steps") or 1),
                    documents=[
                        {
                            "name": str(d.get("name"))[:80],
                            "bytes": int(d.get("bytes") or 0),
                            "sha256": str(d.get("sha256") or "")[:64],
                        }
                        for d in (outcome.get("documents") or [])[:5]
                        if isinstance(d, dict)
                    ],
                    sent=[
                        {
                            "field": str(x.get("field") or "")[:120],
                            "label": str(x.get("label") or "")[:300],
                            "value": str(x.get("value") or "")[:4000],
                            "step": x["step"] if isinstance(x.get("step"), int) else 1,
                        }
                        for x in (outcome.get("sent") or [])[:300]
                        if isinstance(x, dict)
                    ],
                )
        elif status == "ambiguous":
            error = AdapterError("ambiguous", message or "The outcome is not known.")
        elif status == "interrupted":
            error = AdapterError(
                "interrupted", "stop" if outcome.get("command") == "stop" else "skip"
            )
        elif status == "needs_input":
            need = [n for n in (outcome.get("need") or []) if isinstance(n, dict)][:20]
            error = AdapterError("needs_input", message or "Needs your answer.", need=need)
        elif status == "handed_over" and outcome.get("away"):
            # nobody was there: it keeps its place, and waits for them at their computer
            state = await runlog.state_for(db, user_id)
            return await outbox._to_desktop(
                db, attempt, app, state.execution_mode, now, not_before=now + AWAY
            )
        elif status == "handed_over":
            if verdict is not None and verdict.outcome == judge.HUMAN_CHECK:
                outbox._your_turn(app, now)
            return await outbox._hand_over(db, attempt, app, message or "Needs you.", now)
        else:  # failed
            error = AdapterError("rejected", message or "The form did not accept it.")
        if late:
            app.needs_input = []  # no need to ask them what happened any more
        return await outbox.settle(db, attempt, app, "form", result, error, now)


async def stale_leases(maker: async_sessionmaker[AsyncSession], now: datetime) -> int:
    """Desktop attempts whose desktop stopped reporting are recovered by the ordinary
    reconciliation (outbox.reconcile); this only says how many are waiting for it."""
    async with maker() as db:
        rows = (
            await db.execute(
                select(SubmissionAttempt.id).where(
                    SubmissionAttempt.executor == "desktop",
                    SubmissionAttempt.state.in_(("claimed", "dispatched")),
                    SubmissionAttempt.lease_until < now - timedelta(seconds=1),
                )
            )
        ).all()
        return len(rows)


def _as_option(questions: list[dict[str, Any]], field: str, value: str) -> str:
    """The answer in the form's own words, or "" when none of its choices says it."""
    from app.autoapply.browserform import pick

    options = next(
        ([str(o) for o in q.get("options") or []] for q in questions if q.get("field") == field), []
    )
    if not options:
        return value
    i = pick(options, value)
    return options[i] if i is not None else ""


async def draft_answers(
    maker: async_sessionmaker[AsyncSession],
    user_id: uuid.UUID,
    attempt_id: uuid.UUID,
    executor_id: str,
    questions: list[dict[str, Any]],
    llm: Any,
    now: datetime,
    settings: Settings,
) -> dict[str, str] | None:
    """Answers for required questions the live form asks that nothing on file answers, written from
    the CV and the job (never a legal statement). None when the attempt is not this desktop's."""
    async with maker() as db:
        held = await _mine(db, user_id, attempt_id, executor_id, ("claimed",))
        if held is None:
            return None
        attempt, app = held
        attempt.lease_until = now + runlog.LEASE
        posting = await db.get(JobPosting, app.posting_id)
        known, facts = await answers_mod.on_file(db, user_id, now)
        cv_text = str(((app.package or {}).get("cv") or {}).get("submitted_text") or "")
        job = (
            {"title": posting.title, "company": posting.company, "description": posting.description}
            if posting is not None
            else {}
        )
        await db.commit()
    allow = answers_mod.allowance(maker, user_id, now, settings)
    try:
        settled = answers_mod.apply_work_right(
            [(str(q.get("field") or ""), str(q.get("question") or "")) for q in questions],
            posting.region if posting is not None else None,
            known,
        )
        done = {k: _as_option(questions, k, v["value"]) for k, v in settled.items()}
        done = {k: v for k, v in done.items() if v}
        rest = [q for q in questions if str(q.get("field") or "") not in done]
        # what they answered since, whatever the form calls the question
        found, _ = gaps.on_file(
            rest, facts=facts, known=known, region=posting.region if posting else None
        )
        done |= {k: v["value"] for k, v in found.items()}
        rest = gaps.for_model([q for q in rest if str(q.get("field") or "") not in done], known)
        out = await answers_mod.draft(
            llm, rest, facts=facts, cv_text=cv_text, saved=known, job=job, allow=allow
        )
    except answers_mod.AnswersPausedError:
        async with maker() as db:
            held = await _mine(db, user_id, attempt_id, executor_id, ("claimed",))
            if held is not None:
                await outbox.hold_for_tomorrow(db, *held, now)
        return None  # no longer this computer's: it moves on to the next one
    out = {**done, **out}
    if out:
        async with maker() as db:
            for field in out:
                await runlog.add(
                    db,
                    user_id,
                    "answer_resolved",
                    application_id=app.id,
                    attempt_id=attempt_id,
                    executor="desktop",
                    now=now,
                    field=field,
                    label=field,
                    source="written from your CV",
                )
            await db.commit()
    return out
