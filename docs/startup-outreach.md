# Startup outreach

Finds startups in accelerators' public directories, reads what each one publishes about itself,
and writes to a published contact on a candidate's behalf, from the candidate's own connected
mailbox. It is separate from Auto-Apply (job listings) and works for any role, not only product.

## Where it lives

Startups are the second tab of Auto-Apply (Jobs | Startups), on every device. It shares Auto-Apply's
search roles, name, mailbox and one pause: pausing Auto-Apply pauses startup pitches too. The
Auto-Apply overview shows how many pitches wait for you. A role found on a startup's careers page
can be added to Auto-Apply with one tap, and then goes through the same checks as any pasted job.

## What it does, step by step

1. **Directories.** 11 accelerators' public portfolio pages are built in (Y Combinator, Techstars,
   Seedcamp, Antler, Alchemist, 500 Global, Startupbootcamp, Station F, Wayra UK, Village Global,
   Capital Factory). Each is read a couple at a time and again every two weeks by the scheduler (a page whose text has not changed since a model read it is not read again). The
   back office (Startups page, `/api/admin/startups`) turns each on or off, reads one now, adds
   more, and takes pasted companies for pages that only show in a browser. A model
   copies out name, website, one-liner, country; websites are validated and de-duplicated by
   domain. Region (us / eu / uk) comes from the company's country; a regional directory (e.g. Station F)
   supplies a region only for companies whose page gives no country, and a global directory never
   does, so a company with no known region is left alone rather than guessed. Pages built only in the browser may
   yield nothing to a polite fetcher: use import for those.
2. **Research** (`hunt/research.py`, runs in the scheduler, a few startups per pass). Fetches the
   startup's home, about, team, careers, jobs, contact pages (robots.txt respected, one request a
   second). Keeps only addresses *published on those pages, on the startup's own domain*, with the
   page they came from. Nothing is guessed, patterned from a name, or bought. A person's name is
   kept only if it appears in the page text. It also finds the careers page (the startup's own
   link, including to a job board such as Ashby, Lever or Greenhouse) and records each opening
   with its link, falling back to the careers page when an opening has no link of its own.
   A summary is stored too.
3. **Fit** (`hunt/fit.py`). Deterministic score from the candidate's roles and verified CV
   facts against the startup's published text; every point has a reason shown to the candidate.
4. **Prepare** (`hunt/engine.py`, `hunt/template.py`). Nothing is written for the candidate: a note
   is exactly the first email they saved under Startups → Emails, with the startup's name, the
   contact's first name and their own details filled in. Without a saved first email nothing is
   prepared, and outreach cannot be switched on. The only text taken from the startup is its own
   published one-line description (`{{company_hook}}`: "Acme builds payments for marketplaces."),
   cleaned; no model is involved. The disclosure footer is added by code when the operator turns it on.
5. **Approve.** By default every note waits for the candidate. They can switch on auto-send.
6. **Send** (`hunt/engine.py`). One at a time, weekdays 08:00-18:00 in the candidate's timezone,
   at most `daily_cap` (max 25) a day, at least 90 s apart, from their mailbox. Atomic claim,
   stable Message-ID, unknown outcomes settled by looking in the mailbox, never re-sent.
7. **After.** One follow-up after five quiet days. Replies stop all follow-ups. An opt-out
   suppresses the address and the company's domain for that candidate. A bounce suppresses the
   address for everyone.

## Rules every note follows (`hunt/policy.py`)

Honest sender and a real postal address; a plain "reply no thanks" way out and a line saying
where the address was found; EU/UK notes add a legitimate-interest line; company addresses only
(free-mail rejected), only on the startup's own domain, never `privacy@`, `legal@`, `support@`
and similar; first note plus one follow-up at most; nobody who asked us to stop. This is
engineering policy, not legal advice. Nigerian NDPA treatment is not reviewed.

## Switches

- `STARTUP_OUTREACH_ENABLED` - routes (404 when off) and the scheduler job. Default false.
- `STARTUP_OUTREACH_DISPATCH` - allows a *real* mailbox to send. Default false. Outside
  production a real mailbox may only write to `AUTOAPPLY_ALLOWED_RECIPIENTS`.
- Kill switches `global` and `channel:hunt` (back office) stop dispatch immediately.

## What was and was not verified

Tested with fakes: policy, directory parsing, research, fit, drafting rules, planning, sending
rules, caps, windows, suppression, replies, opt-outs, bounces, follow-up, ambiguous sends, API
and UI. **Not** verified live from the build environment (no outbound network): real directory
pages, real startup sites, Gmail sending and the restricted `gmail.readonly` scope needed to
read replies. Test on a staging mailbox with `STARTUP_OUTREACH_DISPATCH` and a recipient
allowlist before opening it to anyone.

## Your own emails (templates)

Under Startups → **Emails** a candidate writes the first email and the follow-up once, and decides
when they go. These are the only emails there are: nothing is ever written for them, and pitches
only start once the first email is saved.

* **Variables.** `{{company}}` is always the startup being written to, and `{{first_name}}` the
  person (or "there" for a team address). Also built in: `{{company_hook}}` (one plain sentence
  about what the startup does, taken from what it published; not written by a model),
  `{{role}}` and `{{sender_name}}`. The candidate adds their own details, such as `{{portfolio_link}}`,
  `{{phone}}` or `{{linkedin}}`. Names are forgiving: `{{Portfolio link}}` is `portfolio_link`.
* **Safety.** Substitution happens once, so a value is never read again as template text. Text that
  came from a startup's page is cleaned (no braces, one line, short). A subject is always one line.
  A note that still has a `{{variable}}` with no value is **held for the candidate and never sent**,
  even on auto-send, and cannot be approved until it is filled in. The CV is attached.
* **Timing.** "Do not send before" (a date and time), sending hours on weekdays in the candidate's
  time zone (08:00 to 18:00 by default), a daily cap (Set up), and a follow-up after 1 to 30 days
  (default 5) with no reply, which can be switched off. At most one follow-up, never to anyone who
  replied or asked to stop. All of the earlier rules (suppression, regions, role and general
  addresses) still apply.
* **Preview.** The editor renders either email for a real researched startup, with nothing sent.
* **Who.** Startup outreach is by invitation (an admin switches it on per account), so for now it is
  only on for the people the operator chose. The endpoints are `GET/PUT /api/hunt/template` and
  `POST /api/hunt/template/preview`.

### The disclosure block

By default an email is exactly what the candidate wrote: nothing is added under it (no name and
address line, no "reply no thanks" line, no EU/UK notice). A reply that asks to stop is still read
and honoured, and nobody who asked to stop, bounced or declined is written to again. An operator who
wants the block back for everyone sets `STARTUP_OUTREACH_FOOTER=true`; the postal address is then
required before anything is sent. Commercial-email rules (CAN-SPAM, GDPR and PECR) can require an
opt-out and an address, so that choice, and who bears it, is the operator's.

## Reaching more startups without hurting the sender's mailbox

Every note goes from the person's own address, so a bad run hurts their ordinary email too. The
rules live in `backend/app/hunt/health.py`.

* **How far to reach** (Set up → Sending): *Best matches* (fit 50+ or a matching opening), *Most*
  (fit 25+ or a matching opening, the default) or *Everyone* (any startup with an address). It
  ranks rather than cuts: the best fits are always written first, and lower fits follow as the
  daily limit and the 30-note review backlog allow. A note to a startup with no matching opening is
  written as an introduction, not as an answer to an opening.
* **The ramp.** The daily limit is the person's own limit, held down to 10 a day in the first week,
  15 in the second, 20 in the third and 25 after that (measured from the first note sent). If more
  than 1.5 in 100 of the last 30 days' notes bounced, it drops back to 10.
* **Stops by itself.** With at least 10 sent in the window (30 days, or since the person last turned
  sending back on), sending stops if more than 3 in 100 bounced or more than 1 in 10 got a reply
  asking us to stop. The reason is shown with a *Turn sending back on* button; from then on only
  what happens after that counts. Spam complaints are not visible to us, so "asked to stop" stands
  in for them.
* **Mail check.** Before a note is written, the address's domain must publish a mail server (or at
  least an address record). A domain that does not exist is skipped (its answer is kept for 30
  days); a lookup that fails or times out is never held against a startup. A named person is chosen
  before a hiring address, and a hiring address before a general one.
* **Results** (Sent tab): companies with an address, written, sent, replied; interested / not
  hiring / asked to stop / bounced; replies by fit band and by email version (written for each
  startup vs the person's own template); today's limit.
* **Replies.** A reply is read from its words only (interested, not hiring, or neither) and nothing
  of it is kept; it shows as a badge with its time on the outreach, and "Practice for the interview"
  links to interview setup when someone is interested. This is a keyword read, not a judgement: a
  mixed reply can be misread.

Endpoints: `GET /api/hunt/funnel`, `POST /api/hunt/resume`; `reach` is part of
`GET/PUT /api/hunt/settings`.

## Africa (Nigeria, Kenya, Ghana, South Africa and the rest)

Africa is a region a person can choose, beside the US, Europe and the UK. A startup whose country is
in Africa (from its directory, or from Y Combinator's own data such as "Lagos, Nigeria") is filed
there; migration 0044 moved the ones already found. The same rules apply as for the EU and UK
(Nigeria's NDPA, Kenya's DPA, South Africa's POPIA and the like are treated the same way): only a
company address on the startup's own domain, never a personal mailbox, a first note and one
follow-up at most, a plain way to say no, and a footer line saying only the address and the reply
are kept and both are deleted on request. The spam limits across everyone apply too.

African accelerators, investors and startup maps (Startup List Africa, Ventures Platform, Future
Africa, TLcom, Microtraction, Ingressive Capital, CcHub, LoftyInc, Launch Africa, Founders Factory
Africa, Kepple, Flat6Labs, Catalyst Fund, Partech Africa, Savannah Fund, Antler East Africa,
Techstars Lagos, Google for Startups Accelerator Africa, MEST, Knife Capital, 4Di) are first in the
list of places tried, ten a day; each is kept only if a trial read finds startups on it. Reading
directory pages and researching startups uses the AI service, so these need it to be working.


## Auto-Apply emails use the same template

The first email written under Startups, Emails is also what Auto-Apply says when it applies for a
job **by email** (the application email, with the CV attached) and in the short note it can send to a
hiring contact. It is the candidate's own text, filled in for the job:

* `{{company}}` is the employer, `{{role}}` and `{{job_title}}` the job, `{{job_link}}` its link and
  `{{job_ref}}` its reference number (both left out when a listing has none), `{{first_name}}` is
  "there" (listings give an address, not a person), `{{sender_name}}` and the candidate's own details
  (`{{portfolio_link}}`...) are theirs. `{{company_hook}}` is a sentence about a startup, so it is
  left out for a job.
* If the listing says what the subject line must be, that wins (employers filter on it); otherwise
  the template's subject; otherwise "Application: <title>".
* A detail the template uses that has no value yet is asked for ("What should {{x}} say in your
  emails?", an ordinary needs-your-input question; the answer can be saved) instead of being sent
  as braces. The hiring-contact note falls back to its plain wording instead of waiting.
* **No first email, no email applications.** Until the person has written their first email, email
  applications wait (status "Needs your input", one question: "Write your first email") and nothing
  is sent; saving the email lets them go on at once. The app asks for it where it matters: the
  setup's "How to apply" step cannot go on while Email applications is on and no email is written,
  the Auto-Apply page shows a "Write your first email" banner, and a waiting application links to
  it. It is written at `/auto-apply/email` (API: `GET/PUT /api/autoapply/email`,
  `POST /api/autoapply/email/preview`) and is the same first email startup outreach uses, so there
  is one place to write it. No invitation to startup outreach is needed to write it.
* The cover note box of a **browser form** is unchanged.

Code: `app/autoapply/package.py` (`email_from_template`), `app/hunt/template.py` (`compose_job`),
`app/autoapply/outbox.py` (subject), `app/autoapply/outreach.py` (the contact note).
