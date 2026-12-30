# Auto-Apply

A candidate uploads a CV, checks the facts read from it, sets what they want, and starts a 30-day
search. Every local day it finds new roles, applies to the ones that clearly fit (through an
employer form or from the candidate's own mailbox), tells the candidate when it needs them, reads
employer replies, and hands interviews to the existing interview-preparation flow.

Everything is **off by default** (`AUTOAPPLY_ENABLED=false`): the routes answer 404, no job runs and
the menu link is hidden.

## What a candidate sees

- **Set up** (`/auto-apply/setup`): confirm the details read from their CV; search rules (each can be
  a must or a preference); which ways to apply are allowed; reusable answers; a plain statement of
  what will be shared; an explicit agreement. Starting records the terms version and exactly what
  was shown.
- **Auto-Apply** (`/auto-apply`): the next interview first, then what needs them, then recent
  applications; today's use of their daily limit; pause, resume, search now, add a job by link.
- **An application**: why it matched (each rule with its evidence), the exact CV and note that was or
  will be sent, answers and where each came from, every attempt, the history, and the hiring-contact
  note.

## Rules the system keeps

- It applies without asking only when **every** criterion marked as a must is clearly met. A fail
  skips the role; an unknown (for example "remote" with no region stated, a salary in another
  currency, no word on sponsorship) goes to the candidate with the exact question. A yes to a title,
  or to pay in one currency, is not asked for again: it covers their other jobs with the same title,
  or with the same pay or more. A title turned round ("Manager, Product Management") is the same
  role, and pay by the month is compared with pay by the year.
- The CV is tailored only from facts the candidate confirmed. Titles, employers and dates are copied
  from those facts; reworded text that brings in a number, rank or qualification the CV never had is
  discarded and the candidate's own wording used.
- A declaration is only ever the candidate's own, given for that application. A saved answer is
  reused only when they ticked "reuse".
- One application per candidate and job, however many boards list it. One discovery run per
  candidate per local day, however many servers run.
- Before every send it checks again: paused, disconnected, search changed, outside active hours,
  campaign over, listing expired, a switch on, destination unchanged. Day 1 is the activation date
  in the candidate's timezone; sending closes at the start of day 31. Pausing does not extend it.
- An attempt is recorded as dispatched **before** the outside call. If the outcome is unknown it
  keeps counting against the daily limit and is settled by looking for evidence, never by sending
  again, and a form is never retried by email.
- Employer email is evidence, never instruction: it can change what is shown, but cannot cause a
  send, change a recipient or call anything. Message bodies are read in memory and not stored.

## Configuration

| Variable | Meaning |
| --- | --- |
| `AUTOAPPLY_ENABLED` | Master flag (default off) |
| `AUTOAPPLY_POLICY_VERSION` | Terms version recorded with each agreement |
| `AUTOAPPLY_DISCOVERY_SOURCES` | Comma list, any mix. No setup: `remotive`, `arbeitnow`, `remoteok`, `jobicy`, `himalayas`, `themuse`, `workingnomads`, `weworkremotely`, `myjobmag` (Nigeria; also on whenever the African boards are). Need employer names (below): `greenhouse`, `lever`, `ashby`, `smartrecruiters`, `recruitee`, `workable`, `personio`. `fixture` is for demo/tests. Only `jobicy` was written from its published docs; the rest were written from descriptions of each feed and have **not** been run against the live services |
| `AUTOAPPLY_GREENHOUSE_BOARDS` / `_LEVER_COMPANIES` / `_ASHBY_BOARDS` / `_SMARTRECRUITERS_COMPANIES` / `_RECRUITEE_COMPANIES` / `_WORKABLE_COMPANIES` / `_PERSONIO_COMPANIES` | Comma lists of the employers' board names for those sources |
| `AUTOAPPLY_SAMPLE_JOBS` | Demo mode: the fixture source offers twelve built-in sample jobs and the app says sending is simulated. Never in production |
| `AUTOAPPLY_MAILBOX_PROVIDER` | `fixture` (default) or `gmail` |
| `AUTOAPPLY_FORM_DISPATCH` / `_EMAIL_DISPATCH` / `_OUTREACH_DISPATCH` | Allow **real** sends on that channel. Fixtures never need them |
| `AUTOAPPLY_ALLOWED_RECIPIENTS` | Outside production, the only addresses a real mailbox may write to |
| `AUTOAPPLY_TICK_SECONDS` | How often the scheduler runs (0 = never) |
| `AUTOAPPLY_RECONCILE_HOURS` | Wait before asking the candidate about an unknown outcome (24) |
| `MAILBOX_ENCRYPTION_KEY` | Fernet key for stored mailbox tokens (required in production for Gmail) |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` | Google OAuth client |

Generate the key with
`python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`.
The API refuses to start in production with a half-configured Auto-Apply (see `hardening.py`).

## Integration choices and what is and is not verified

| Part | Choice | Status |
| --- | --- | --- |
| Mailbox | **Gmail** (OAuth, `gmail.send` + `gmail.readonly`) | Code complete and tested against recorded responses only. **Not run against live Google.** |
| Job discovery | Several at once: **Remotive, Arbeitnow, Remote OK** (public feeds, no setup), **Greenhouse, Lever, Ashby** (employer boards you name), plus a fixture source | Parsing tested against sample responses in each feed's published format. **Not run against the live services from this repository** (no outbound network). Big feeds are thinned to titles that could be a role the candidate wants. The same job found by two sources is one application. These sources only find jobs; a job that needs the employer's own site is kept as "Ready for you to apply" (see below) |
| Employer forms | **Fixture adapter only** | No real employer form adapter exists yet. The interface (`FormAdapter`) is ready; `AUTOAPPLY_FORM_DISPATCH` has nothing real to enable until one is approved |
| Everything else (limits, claims, reconciliation, matching, tailoring, replies, interviews, hand-off) | In-repo | Verified with the fixture adapters and the automated suite |

### Before any real send (provider setup, in order)

1. **Google Cloud**: create a project, enable the Gmail API, configure the OAuth consent screen with
   the `gmail.send` and `gmail.readonly` scopes (both sensitive: Google review is required before
   the app can serve the public). Create an OAuth client; add
   `{API_PUBLIC_URL}/api/autoapply/mailbox/callback` as the redirect URI.
2. Set `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `MAILBOX_ENCRYPTION_KEY`,
   `AUTOAPPLY_MAILBOX_PROVIDER=gmail` in the backend service.
3. **Staging**: `AUTOAPPLY_EMAIL_DISPATCH=true` and `AUTOAPPLY_ALLOWED_RECIPIENTS=<your test inbox>`.
   Connect a test Gmail account, run a campaign against a fixture listing whose apply address is the
   allowlisted inbox, and check: the message and PDF arrive, the Sent folder shows it, a reply
   from the test inbox appears as a recruiting event, and Disconnect revokes access.
4. **Employer forms**: write a `FormAdapter` for one employer system that permits automated
   submission and test it against that employer's sandbox before enabling `AUTOAPPLY_FORM_DISPATCH`.
5. **Production**: opt-in only. Flip `AUTOAPPLY_ENABLED` with `AUTOAPPLY_EMAIL_DISPATCH=true`; keep the
   back-office switches ready (`global`, `provider:gmail`).

### Rollout and rollback

Fixture mode (default) → allowlisted test recipients → opt-in production. To roll back, turn on the
`global` switch (or flip `AUTOAPPLY_ENABLED` off to hide the feature): new sends stop at once,
history stays, and in-flight attempts keep being settled.

## The CV that is sent

Every CV that leaves (email attachment, form upload, startup note, the download button on the
application page) is **the file the candidate uploaded, unchanged** (`cvfile.sent_cv`). Only when no
file was kept (pasted text, or an upload from before files were kept) is a PDF made from the CV text
instead, in one layout, set from a reference CV (`backend/app/autoapply/cvfile.py`):
US Letter, Times, the name in capitals and centred over one contact line (place, phone, email, links),
section headings in bold capitals with a rule under them (Professional Summary, Core Competencies,
Professional Experience, Education and any other section), each job as a bold title with its dates in
italics on the right and the company in italics under it, round bullets with a hanging indent, and
the skills as one line of "•"-separated items. A paragraph under a job becomes one point per sentence.

The text decides what goes in and the layout decides how it looks, so the words in the PDF are the
words the candidate approved. The cover note is a plain letter, not this layout. There is no per
person layout: uploading a CV only supplies its text (migration 0038 dropped the old layout column).
`GET /api/autoapply/applications/{id}/cv.pdf` downloads the prepared CV.

## Data and deletion

Stored: search profile and authorisation, confirmed CV facts, approved answers, postings, each
application with its frozen package, attempts, hiring-contact notes, recruiting events (sender,
subject, kind, times, links: no bodies) and interview records. Mailbox tokens are encrypted;
disconnecting deletes them and asks Google to revoke. Deleting the account deletes all of it
(every table references the user with `ON DELETE CASCADE`).


### Sources we do not use

**LinkedIn** has no public job-search API (its job API is for partners who post jobs), and its terms prohibit scraping, so it is not a source. Indeed and Glassdoor are the same. Keyed aggregators such as Adzuna and Jooble are possible later if you obtain a key. Check each board's own terms before relying on it: Himalayas asks that its jobs not be resubmitted to third-party sites, Jobicy asks for credit and at most one poll an hour, and Remotive delays its feed by 24 hours.


## Jobs with an application link or an email (how they are handled)

A listing is applied for by one of three ways, in this order:

1. **Its form, filled in for you**, when the link is on a site whose form the app has been checked
   against (Greenhouse and Ashby by default; more only through `AUTOAPPLY_FORM_HOSTS`, after they have
   been checked read-only on real forms). Needs the "employers' forms" channel on.
2. **Email**, when the listing itself tells people to apply by email. The addresses are read from the
   listing's own words ("send your CV to ..."): only an address in a sentence about applying counts,
   never a support, no-reply or placeholder address. When the text gives several application
   addresses (up to three) the application goes to **all of them** in one message. The sentence is
   kept as the evidence. Needs the "email"
   channel on and a connected mailbox. Listings stored before this was read are filled in by the
   worker's hourly housekeeping, 500 at a time.
3. **Hand-off: "Ready for you to apply".** A job that fits but whose link is on a site we cannot fill
   in (or whose only route is a channel you switched off) is no longer skipped. The CV and the note
   are prepared as for any application, and the job shows the link, copy buttons for both, and
   "I've applied" and "Skip this role". Nothing is sent by the app, it never counts as sent by
   Auto-Apply, and "Applied by you" is its own status, so the numbers say which was which.

A job with no link and no email still cannot be acted on and is skipped, with the reason.

A job whose own end date has passed is **Expired**, a status of its own, not Skipped (Skipped is for
jobs that do not fit, or that you skipped). It happens when the job is matched, and also when the end
date passes while a prepared application is waiting to go out; such a role leaves "Ready to send"
instead of waiting forever. Applications → Expired lists them. Migration 0037 moved the ones that
were already skipped for this reason.

Why not submit every site's form: most employer sites have their own bot checks (CAPTCHA and the
like) and different forms; the app does not work round those, and it does not submit to a site it has
not been checked against. Adding a site is a decision made after reading its real form.

### Trying any application link (`AUTOAPPLY_FORM_HOSTS=*`)

By default only checked sites (Greenhouse, Ashby, and any named in `AUTOAPPLY_FORM_HOSTS`) are filled
in. Setting `AUTOAPPLY_FORM_HOSTS=*` makes the app try **any public https application link**. It is the
operator's choice, because it submits to sites nobody has checked. What stays the same:

- The form is read first and filled only as far as the app can honestly answer it. A question it has
  no answer for is asked of the person (the usual "needs your input").
- A human check (CAPTCHA), a sign-in wall, "access denied" pages or no form at all are **never worked
  round**. Nothing is sent, and the prepared application goes to the person as "Ready for you to
  apply" (a form that fails this way no longer ends as "failed").
- The person passes those checks on the Quick checks page. When today's applications are used, one
  finished there counts as one of tomorrow's (`outbox.day_with_room`), never further ahead; not
  passed, that place is free again. "Sent today" goes by when it was sent, not the day it counts to.
- A site can turn our server away even after the person passed its check ("flagged as possible
  spam"). When the page also says it did not take the application, nothing was sent: it costs
  nothing and is left to the person's own browser (`outbox.by_hand`). A site that did this twice in
  two weeks is not offered as a quick check until then; its links are never locked. We do not
  disguise the browser to get past it.
- Only public web addresses: never plain http, a private or local network address, a name that
  resolves to one, an unusual port, a link with a login in it, or a social profile. The check is
  repeated on every page the browser navigates to.
- It still needs `AUTOAPPLY_FORM_ADAPTER=browser` (the worker with `WITH_BROWSER=1`),
  `AUTOAPPLY_FORM_DISPATCH=true`, and each person's "employers' forms" channel on.

## Why startup notes can wait (and how to see it)

An approved startup note is only sent when every gate is open: outreach switched on, a name and
postal address, a connected email, not paused, `STARTUP_OUTREACH_DISPATCH`, weekdays 08:00-18:00 in
the candidate's time zone, today's limit, a gap between notes, and (outside production) the recipient
being on `AUTOAPPLY_ALLOWED_RECIPIENTS`. `GET /api/hunt/delivery` lists what is in the way, and the
Startups page shows it with where to fix it. A server that is not `ENVIRONMENT=production` writes only
to its test list; setting `STARTUP_OUTREACH_ANY_RECIPIENT=true` says, on purpose, that it may write to
real startups (startup notes only).


## Reach a founder (one free introduction a week)

`hunt/intro.py`, `/api/intro`, the public page `/founders` and the signed-in page `/founder`. A person
gives a CV and a role; a startup that suits them is picked, a short message is written from their CV
(anything the CV or the startup's own text does not say is rejected, and a plain message is used), and
they edit it and press Send. It goes from their own mailbox. Nothing is sent by itself, and there is no
automatic follow-up.

| Setting | Meaning |
| --- | --- |
| `FOUNDER_INTRO_ENABLED` | Off: only people startup outreach is switched on for. On: everyone |
| `FOUNDER_INTRO_PER_WEEK` (1) | Introductions a person may send in any seven days |
| `FOUNDER_INTRO_DRAFTS_PER_WEEK` (5) | Messages written for one person ("someone else") |
| `FOUNDER_INTRO_DAILY_DRAFTS` (1000) | Messages written for everyone in a day: the cost ceiling |

It needs `STARTUP_OUTREACH_ENABLED`, and real sending needs the same switches as startup notes. The
14-day rest per address and the weekly share per startup are shared with startup outreach, so many
people using both compete for the same founders. A founder who replies "no thanks" to an introduction
is never written to again by anyone.

## Jobs in Africa

African tech companies' own boards are read for everyone (`registry.AFRICA_BOARDS`, on by default
with `AUTOAPPLY_AFRICA_BOARDS`): Moniepoint, Jumia, pawaPay, Luno, Takealot, Ozow (Greenhouse),
M-KOPA (Ashby), PalmPay, Raenest, Vendease, Brimore (SmartRecruiters), Renmoney and FairMoney
(Workable). Each was checked through its system's public API on 2026-11-28 and kept only when most
of its listings are in Africa. More are added by themselves: an African startup the outreach side
researches registers its careers board. Matching knows African cities and the short codes boards use
("Lagos ng", "Nairobi", "Cape Town"), so a Lagos job is a Nigeria job and an Africa-wide one.

Forms on SmartRecruiters and Workable are filled in automatically only when `AUTOAPPLY_ATS_ENABLED`
includes them (or says `all`); otherwise those jobs are prepared and handed to the person to submit.

## Cookie notices and optional fields

* **Cookie notices are accepted first, with the mouse.** Before anything else (and again whenever one
  comes up while a form is being filled, on a later step, or before the submit button is pressed),
  the engine looks for a cookie notice over the page (`banner.js`, shared byte for byte by the
  server's browser and the desktop apps) and presses its **accept** button with a real mouse click,
  as a person would. It knows the common consent tools by their own buttons (OneTrust, Cookiebot,
  Didomi, TrustArc, Osano, Usercentrics, Quantcast...) and finds others as "an accept/allow/agree/OK
  button inside something named for cookies or consent, or a dialog or fixed strip that talks about
  cookies". It never presses reject or settings, never a button that merely sits in a dialog
  inside the application form, and nothing that is not a cookie notice. If a box could not be filled
  because a notice covered it, the notice is accepted and that box is tried again; if one came up
  mid-way, every answer is put in again before the form is checked. A notice drawn inside a
  different-origin frame (a few consent tools do this) cannot be reached from the page and is not
  handled.
* **Every field that can honestly be filled is.** Besides the required questions, the optional text
  and choice questions on the form (website, how soon can you start, and so on) are put to the same
  answer-writer: from the person's saved answers, search preferences and verified CV, a legal
  question only from their own saved answer, an agreement or other box is never ticked for them, and
  the cover-letter box comes from the package. What nothing can honestly answer stays empty rather
  than being invented. Voluntary self-identification questions choose "prefer not to say" as before.
