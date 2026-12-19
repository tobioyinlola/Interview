# Auto-Apply v2: autonomous, lean, and provably delivered

Goal: a person sets Auto-Apply up once and never has to touch it again. Roles are found, applied for
and tracked on their behalf, the cost per person stays tiny at 5,000+ people, and every application
can show proof that it arrived. Interviews that result flow into interview preparation, and that
moment is where we ask for the testimonial.

This document is the design and the order of work. Numbers marked *(assumed)* are planning
assumptions to be replaced with measurements from the run log; nothing here has been run against
real employer sites yet.

## 1. What the market does, and where it breaks

Sources are vendor comparison blogs (so treat claims as unverified) plus official documentation where noted.

| Product | How it works (as described) | Weak point |
| --- | --- | --- |
| LazyApply | Chrome extension, high-volume apply on LinkedIn/Indeed, one static CV | Runs in the person's own LinkedIn session; account-restriction risk; no tailoring |
| Sonara / similar queues | Cloud queues applying on the person's behalf, one static CV | Reviews report a large share of applications that never arrive (anecdotal, 25 to 40%); no proof of delivery |
| Simplify | Autofill extension; the person clicks Submit | Not autonomous |
| Jobright | Autofill extension plus an agent that applies to a list the person selects | Described as assisted rather than autopilot |
| LinkedIn Easy Apply / Indeed Apply bots | Drive the platform's own flow | Platform terms prohibit automation; accounts get restricted |

Official facts that shape the design:

* **Greenhouse**: reading jobs is public, but *submitting* an application through the Job Board API needs
  that employer's own Job Board API key. **Lever**: the apply endpoint also needs a key issued by the
  employer's admin or by Lever. So a generic "HTTP form" submitter cannot exist for employers who have not
  granted access. Bypassing the form's own protections is not something we will build.
* **LinkedIn and Indeed** prohibit bots in their terms. We stay on employers' own career sites and email.
* **Browser agents** (Skyvern, Stagehand, Browser Use): the proven way to keep model cost low is to cache what
  worked and replay it without the model, falling back to the model only when a page changes.

## 2. The two rungs that were "not built"

**HTTP form / authorized API.** Not generally buildable without the employer's consent. The honest version
is a partnership path: ATS marketplace partner programs and employers who hand us a key. The code is a small
adapter per ATS; the hard part is business development. Until then this rung stays off and says why.

**AI-driven browsing.** Buildable, and worth building *only as a fallback with replay*:

1. The deterministic engine (today's `browserform.py`) tries first.
2. If it meets a form it cannot map, a small model gets a compact snapshot of the form (labels, types,
   options; not screenshots) and returns the field mapping, once.
3. The mapping is stored against the form's template (ATS + company + question set) and **replayed with no
   model** for every later person who applies there. Structure only is shared across people; answers never are.

Expected effect: the model is paid once per new form template, not once per application.

## 3. Making it autonomous (no permission asked per job)

Today a job goes to "needs your input" when a must-have is unknown or a question has no saved answer. For a
set-and-forget product the question has to be asked **once, at set-up**, and standing consent recorded:

* **Application profile, collected once**: work authorisation per country, sponsorship, notice period, salary
  expectation, relocation, start date, willingness to travel, plus equal-opportunity questions (default
  "prefer not to say"). This is the answer bank for the questions every form repeats.
* **Standing consent**: one explicit agreement that Auto-Apply may submit applications and answer from that
  profile without asking each time, recorded with the exact text shown (the authorisation record already
  exists; this extends its wording).
* **The model answers, with a confidence gate** (decision: the person chose "let the model answer"):
  anything the saved profile cannot answer is put to the model in one batched call, including legal or
  eligibility questions. The person's own saved answer always wins. A legal question gets extra rules: the
  model may answer only when the verified facts clearly decide it (e.g. lives and works in the job's country
  so has the right to work; search preferences say whether sponsorship is needed) and must never assert
  citizenship, clearance, convictions or a disability. Every answer carries `confident`; only confident
  answers are used. Choices must be one of the form's options; free text may not bring in numbers the CV
  does not have. When the model is not confident the job is **skipped, not queued for the person**, and the
  digest names the question. Switch: `AUTOAPPLY_AUTONOMOUS` (default on; off restores ask-the-person).
* **Standing consent**: the set-up disclosure now states that answers are written from the CV when saved
  answers do not cover a question (policy version 2026-12, so everyone re-confirms once).
* **Email without a template** no longer waits: a short plain note from the verified CV facts is sent.
* **Daily digest, not approvals**: one message a day of what was applied, what was skipped and why, and what
  came back.

## 4. Cost design (the model is not where the money goes)

Per-application model use, in order of preference: none, then one small-model call, never a per-job rewrite.

| Step | Today | v2 |
| --- | --- | --- |
| Reading the CV into facts | one call per CV upload | same (once per CV) |
| Tailoring the CV | not done: the uploaded file is what employers receive | keep it that way |
| Cover note | plain template; model only if switched on | template filled from facts; model off |
| Mapping questions to answers | one batched call whenever any question is unknown | rules, then the profile bank, then a **shared question-to-field cache**, then one small-model call only for what is left |
| Unseen form layout | deterministic engine fails and the person is asked | model fallback, result cached per form template |
| Ranking jobs | rules and weighted fit score, no model | same, optionally one embedding per job shared across everybody |

Planning model *(assumed)*: 5,000 people, 15 applications a day each = 75,000 a day; 40% by email.

* **Model**: if about 15% of applications need one small-model call of roughly 1,500 tokens in and 300 out
  *(assumed small-model prices)*, that is single-digit dollars a day. Per-application tailoring with a large
  model would be hundreds of times that.
* **Browser time is the real cost**: 45,000 form applications a day at about 40 s each is roughly 21 browsers
  busy on average, about 60 at peak *(assumed)*. At Railway's memory and CPU rates that is a few hundred
  dollars a month if scaled to demand, and **near zero for the share that runs on the person's own computer**
  (the desktop executor already exists).
* Levers, biggest first: run forms on the person's device when it is open; email-first routing (no browser);
  only prepare a couple of days ahead (already built); scale browser workers to the queue and to zero when idle;
  per-form-template replay so the model is not called twice for the same form.

## 5. What makes it better than the others

1. **Proof of delivery.** After submitting, capture the employer's own confirmation (page text and
   screenshot hash) and match the confirmation email that arrives in the person's mailbox. Each application
   shows a receipt, and the dashboard shows a "confirmed delivered" rate, the number competitors cannot
   show. This is what produces trust and testimonials.
2. **Hybrid executors.** Forms run on the person's computer first (their own IP, no shared-IP reputation,
   free compute), then our workers. Competitors are cloud-only or extension-only.
3. **One system for applying, reaching founders and preparing.** The same company can get an application and
   a direct note to the founder (the startup outreach engine), and an interview reply opens interview
   preparation with that company's research loaded.
4. **Quality gate over volume.** Hard requirements, the fit score, a daily cap and one-per-job de-duplication
   protect the person's name. Fewer, better, verified applications.
5. **Testimonial moment.** When an interview is scheduled from an application, ask for a short testimonial
   and show a share link, at the moment the person is happiest.

## 6. Order of work

| Phase | What | Result |
| --- | --- | --- |
| 1 | Application profile at set-up, standing consent, model answers with a confidence gate, skip instead of asking, daily digest (**built**: backend endpoint and dashboard card) | The person only sets up once |
| 2 | Proof of delivery: confirmation capture and mailbox matching, per-application receipt, delivered rate | Trustworthy numbers |
| 3 | Shared question-to-field cache and answer bank; measure model calls per application | Lowest model spend |
| 4 | Model fallback for unseen forms with per-template replay | Higher success on new forms |
| 5 | Executors: prefer the person's device, queue-driven scaling of cloud browsers | Low infrastructure cost |
| 6 | Partner/authorised-API adapters (Greenhouse, Lever) where an employer grants access | The "HTTP form" rung, legitimately |
| 7 | Testimonial prompt and share link on first interview | Social proof loop |

## 7. Limits to be honest about

* Nothing here has been proven against real employer sites. A first real submission needs the person's
  explicit go-ahead, and success rates must be measured per ATS before promising any.
* CAPTCHAs, sign-in walls and bot checks are never worked around; those roles are handed to the person.
* Applications go out under the person's name: they accept that at set-up, and the system never states a
  fact that is not in their profile or verified CV.
* Cost figures above are assumptions until measured; phase 3 adds the counters (model calls and browser
  seconds per application) that make them real.


## Built: phases 2 and 3 (first cut)

* **Proof of delivery** (`autoapply/delivery.py`): each sent application shows one of three levels: the
  employer's own confirmation words and reference (`employer_page`), a copy in the person's Sent folder
  (`your_mailbox`) or the person's own confirmation (`you_confirmed`). A click with no evidence is not
  proof. Shown on the application page and counted in the daily digest ("2 of 3 have proof").
* **Shared question wording** (`answers.WORDING`): "When can you start?", "Expected compensation",
  "Are you willing to relocate?" and similar resolve to the person's profile with no model call; voluntary
  diversity questions (gender, race, veteran, disability...) choose the form's own "prefer not to say".
  This is the same for everyone and holds no answers.
* **Cost counters** (Prometheus): `autoapply_answers_total{source}` (profile/wording/decline/model/
  skipped), `autoapply_model_calls_total{purpose}`, `autoapply_browser_seconds_total{executor}`. Cost per
  application = these divided by `autoapply_dispatch_total{outcome="confirmed"}`.

## Built: AI-assisted answering of live forms, and the answer bank

* The browser path already read each live form and had a model write answers for questions the person
  had not answered; it now uses the same confidence gate as set-up (`AUTOAPPLY_AUTONOMOUS`), and a live
  question nothing can answer with confidence **skips the role** (named in the digest) instead of
  parking it as "needs your input".
* **Answer bank** (`answers.remember`, `bank_key`): a model answer that stays true from job to job (a
  choice or a short fact; never legal, diversity or free text written for one employer) is kept for that
  person, so the same question on the next form needs no model call (`autoapply_answers_total{source=
  "remembered"}`). It is the person's own data, hidden from the quick-answers list, never shared.
* Checked for real: the browser form tests run against Chromium and a local employer-shaped site
  (Ashby-shaped, cookie notices, CAPTCHA hand-off): 19 pass. Not done: submissions to real employers,
  and a model that drives an unknown form step by step (a form the scripts cannot read still goes to the
  person to apply by hand).

## Built: testimonials, set-up copy, cost lines

* **Testimonials**: after a first interview (an application reaching `invited` or `interview_scheduled`)
  the dashboard asks once for a sentence or two and whether it may be shown publicly. Stored in
  `testimonials` (migration 0050). Admin endpoints list and approve them; an answer the person kept
  private cannot be approved for display. There is deliberately **no public endpoint** yet (the public
  route list is curated); the website can read approved quotes through a route we add when it has a place
  to show them.
* The quick-answers step now says what really happens (answered from the CV when clearly supported,
  otherwise the role is skipped and listed in the daily summary).
* The back-office Auto-Apply page shows the server's browser seconds per confirmed form and the share
  done on the person's own computer.

## Not built (and why)

* A model that drives an unreadable form step by step: needs failures from real submissions first.
* Employer-granted API adapters (Greenhouse/Lever): only possible with keys from employers or a partnership.
* Queue-driven browser scaling: infrastructure; the desktop-first rule (a desktop that checked in within
  90 s does the form, else the cloud worker) already exists.
* Phone app stages after the tab bar, and iOS `DualAudioCapturePlugin.swift` (not in the Xcode project, so
  never compiled): need a device or Xcode to check.
