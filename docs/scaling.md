# Scaling Auto-Apply and outreach to thousands of people

How the background work stays smooth with hundreds or tens of thousands of people switched on, and
how it stays polite to employers and to the people we write to. Everything here runs in the unified
worker (`BACKGROUND_MODE=worker`, see `worker.md`); the in-API loop (`BACKGROUND_MODE=api`) is only
the small-scale fallback.

## The queue

All work is a row in `bg_tasks` (Postgres): durable across restarts, claimed with
`FOR UPDATE SKIP LOCKED` so any number of worker replicas share it without taking the same task, one
waiting task per key (a person is never queued twice for the same thing), leases and retries, and
slots per kind of resource (`WORKER_MAX_*`). Waiting tasks age up in priority, so nothing starves.

## Who is queued, and how often (`app/workers/schedule.py`)

Each tick (`AUTOAPPLY_TICK_SECONDS`, 60 s):

* **Job search** (`autoapply.prepare`): only for people whose last search finished at least
  `AUTOAPPLY_PREPARE_MINUTES` (30) ago, the longest-waiting first.
* **Sending** (`autoapply.send`): only for people with something due: an application ready to go
  (its `not_before` has passed) or a note to a hiring manager waiting. Nobody with nothing to send
  takes a slot.
* **Startup outreach** (`hunt.user_pass`): at most every `HUNT_PASS_MINUTES` (10) per person.
* **Mailbox reading**: every `MAILBOX_SYNC_MINUTES`, at most `MAILBOX_SYNC_BATCH` mailboxes a pass.
* At most `WORKER_FANOUT_PER_TICK` (1000) people per kind of work each tick; the rest come next,
  longest-waiting first. Tasks are added in batches of 500 rows per statement.

So 10,000 active people means about 330 job searches a minute (10,000 / 30), not 20,000 tasks, and
send passes only for the people who have something ready.

## Polite to employers and to the people we write to

* **One employer site** takes at most `AUTOAPPLY_HOST_PER_MINUTE` (20) applications a minute from
  the whole platform (`aa_attempts.host`); the rest wait their turn.
* **A person's own pace**: browser forms are spaced by their speed (slow 3 min, normal 75 s, fast
  30 s); email applications by at least `AUTOAPPLY_EMAIL_GAP_SECONDS` (60); startup notes by 90 s;
  each has its own daily limit, and startup notes ramp up over three weeks and pause themselves when
  too many bounce or ask to stop.
* **Across everyone** (`app/autoapply/spam.py`): an address that heard from anyone on the platform
  (a startup pitch or a note to a hiring manager) waits `OUTREACH_ADDRESS_COOLDOWN_DAYS` (14) before
  someone else writes to it, and a startup gets at most `OUTREACH_STARTUP_WEEKLY_CAP` (3) first notes
  a week from the platform. Held notes are not dropped; they go when the address is free again. A
  person's own follow-up to their own note is never held.
* **The AI service**: at most `WORKER_MAX_AI_REQUESTS` calls at once per worker, and after a
  refusal for being over its limit every call fails at once for a minute (five when the account is
  out of credit) instead of piling up.

## Growing

1. Raise `WORKER_MAX_*` on one worker while CPU, memory and the database allow (the worker also
   holds heavy work back by itself when memory or load is high).
2. Then add worker replicas (Railway: replicas on the worker service). They share the queue safely.
3. Keep `DB_POOL_SIZE` above the worker's concurrency, and watch `/metrics`
   (`worker_queue_depth`, `oldest_due_seconds`) and Admin → Workers.
4. Browser forms are the heaviest work: with many people on "our servers only", raise
   `WORKER_MAX_BROWSER_SESSIONS` with the memory to match (about 300 MB a session). People with the
   desktop app open fill their forms on their own computer, which costs the platform nothing.

Indexes behind these checks are in migration 0043.
