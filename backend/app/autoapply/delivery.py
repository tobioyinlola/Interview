"""Proof of delivery: what we can show the person for an application that went out.

Four honest levels, and the person is told which one they have:
* `employer_page`: the employer's own site showed its confirmation after we submitted (the words it
  showed are kept, with the reference when it gave one);
* `employer_email`: the page said nothing clear, and the employer then wrote about the application;
* `your_mailbox`: it was sent from the person's own mailbox, so a copy is in their Sent folder (the
  message id is kept);
* `you_confirmed`: the person told us it went through.
Nothing else counts as proof: "we pressed submit" is not delivered."""

from typing import Any

from app.models import Application, SubmissionAttempt


def proof(app: Application, attempts: list[SubmissionAttempt]) -> dict[str, Any] | None:
    done = [a for a in attempts if a.state == "confirmed"]
    if not done or app.status not in ("submitted", "sent_email"):
        return None
    a = done[-1]
    when = a.finished_at
    receipt = a.receipt or {}
    if receipt.get("found_later") and receipt.get("evidence"):
        return {
            "level": "employer_email",
            "summary": "The employer wrote back about it",
            "evidence": str(receipt.get("evidence"))[:300],
            "reference": a.provider_ref,
            "at": when,
            "carried_out_by": a.executor,
        }
    if a.channel == "form" and receipt.get("evidence"):
        return {
            "level": "employer_page",
            "summary": "The employer's site confirmed it",
            "evidence": str(receipt.get("evidence"))[:300],
            "reference": a.provider_ref,
            "at": when,
            "carried_out_by": receipt.get("executor") or a.executor,
        }
    if a.channel == "email" and a.provider_ref:
        return {
            "level": "your_mailbox",
            "summary": "Sent from your own email; a copy is in your Sent folder",
            "evidence": "",
            "reference": a.provider_ref,
            "at": when,
            "carried_out_by": a.executor,
        }
    return {
        "level": "you_confirmed",
        "summary": "You confirmed it went through",
        "evidence": "",
        "reference": a.provider_ref,
        "at": when,
        "carried_out_by": a.executor,
    }
