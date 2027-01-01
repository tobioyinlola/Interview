# RoleQuiver

**The job hunt, done for you.**

RoleQuiver finds jobs that fit a person, fills in the employer's application form, sends it, and proves that it
arrived. It also writes to startups on a person's behalf, and helps them prepare for and get through interviews.

Website: <https://www.rolequiver.com> · API: `https://api.rolequiver.com`

## Contents

1. [What it does](#what-it-does)
2. [The system at a glance](#the-system-at-a-glance)
3. [What is in this repository](#what-is-in-this-repository)
4. [Screen capture protection (a rule that never changes)](#screen-capture-protection)
5. [Auto-Apply](#auto-apply)
6. [Startup outreach and founder introductions](#startup-outreach-and-founder-introductions)
7. [Interviews and company research](#interviews-and-company-research)
8. [Plans, credits, payments and referrals](#plans-credits-payments-and-referrals)
9. [Accounts and sign-in](#accounts-and-sign-in)
10. [The back office](#the-back-office)
11. [The apps](#the-apps)
12. [Background work](#background-work)
13. [Data model](#data-model)
14. [API](#api)
15. [Security and privacy](#security-and-privacy)
16. [Run it on your computer](#run-it-on-your-computer)
17. [Settings](#settings)
18. [Tests and checks](#tests-and-checks)
19. [Hosting and releases](#hosting-and-releases)
20. [Watching it run](#watching-it-run)
21. [Known limits](#known-limits)
22. [Further reading](#further-reading)

---

## What it does

| Area | For the person |
| --- | --- |
| **Auto-Apply** | Upload a CV, say what you want, and matching jobs are applied to every day. Swipe to choose, or let it choose. Watch an application being filled in, live. |
| **Jobs** | Jobs gathered from public boards and company career pages, including African tech companies. Search, filter, save. |
| **Questions and quick checks** | When an employer asks something only the person can answer, or sends an emailed code, it asks once and remembers the answers it is allowed to reuse. |
| **Startup outreach** | Finds startups, reads what they publish, writes a short note and sends it from the person's own mailbox. |
| **Reach a founder** | One AI-written introduction to a startup a week (off unless `FOUNDER_INTRO_ENABLED=true`). |
| **Interview help** | Live answer outlines during an interview, general or technical, based on the person's CV and a cited company brief. Afterwards: transcript, scores and gaps. |
| **Company research** | A brief where every fact names its source. |
| **Credits** | The first applications each day are free; more cost a credit. Paid in naira or dollars. |
| **Invite and share** | Invite friends for credits. New people share RoleQuiver to unlock the free applications. |
| **Support** | A help page, tickets with replies, and notices inside the app. |

---

## The system at a glance

```mermaid
flowchart TB
  WEB["<b>Website</b><br/>React"] --> VERCEL["<b>Vercel</b><br/>serves the website,<br/>passes /api on"]
  VERCEL --> API
  APPS["<b>Apps</b><br/>Electron, Tauri,<br/>Capacitor, React Native"] --> API
  API["<b>API</b> (Brimble)<br/>FastAPI"] <--> DB[("<b>PostgreSQL</b><br/>data, queue, timetable")]
  DB <--> WORKER["<b>Worker</b> (Brimble)<br/>scheduler, queue, Chromium"]
  API --> SHARED["<b>Used by both</b><br/>OpenAI: reading and writing<br/>Resend: our emails<br/>Bachs: payments"]
  WORKER --> SHARED
  API --> DG["<b>Deepgram</b><br/>speech to text"]
  WORKER --> JOBS["<b>Job search</b><br/>job boards, career pages,<br/>application forms,<br/>the person's mailbox"]
```

Two paths are left out to keep it readable: live interview sound goes straight from the website to the API, not through
Vercel; and the desktop apps can fill in application forms on the person's own computer.

Three things explain most of the design:

- **One database does everything.** It holds the data, the work queue and the timetable. There is no Redis and no
  separate queue service.
- **The API answers people; the worker does the slow work.** They share the same code and the same database.
- **One website, many shells.** The Electron, Tauri and Capacitor apps carry the website's own interface. The React
  Native app is separate, and reuses only the website's logic and types.

| Part | Built with |
| --- | --- |
| API and worker | Python 3.13, FastAPI, SQLAlchemy 2 (async), Alembic, Pydantic 2, Playwright (worker only) |
| Website | React 18, TypeScript, Vite, TanStack Query, Zustand, Tailwind |
| Native phone app | Expo 58, React Native, Expo Router |
| Desktop | Electron 39; Tauri 2 with Rust |
| Older phone app | Capacitor 7 |
| Database | PostgreSQL (16 locally and in tests, 18 in production) |

---

## What is in this repository

```text
backend/            API and worker (Python)
  app/routers/        HTTP and WebSocket endpoints
  app/autoapply/      finding, matching, filling in and sending applications
  app/hunt/           startup outreach and founder introductions
  app/workers/        queue, dispatcher, scheduler and task handlers
  app/services/       sign-in, payments, plans, referrals, emails, interviews, statistics
  app/adapters/       OpenAI, Deepgram, email, and pretend versions for tests
  app/prompts/        what the models are told
  app/models/         database tables
  alembic/            database migrations
  evals/ loadtest/    answer-quality checks and load tests
frontend/           Website; also the interface inside the Electron, Tauri and Capacitor apps
  src/features/       one folder per area (autoapply, session, plans, admin, ...)
  e2e/                tests in a real browser
native/             Native phone app (React Native)
mobile/             Older phone app (Capacitor)
desktop/            Desktop app (Electron)
desktop-tauri/      Desktop app (Tauri, Rust)
docs/               Detailed notes and runbooks
ops/                Alert rules
scripts/            App interface build, browser tests, load test, backup and database copy
.github/workflows/  Checks and app builds
brimble.toml        API, worker and database on Brimble
vercel.json         Website on Vercel
AGENTS.md           Rules every contributor and agent must follow
```

Some older names remain in the code (Interview Meet, Meet Practice) in package names, link addresses such as
`interviewmeet://`, and settings. They are the same product. Installed apps depend on some of them, so do not rename
them casually.

---

## Screen capture protection

> **"App must be hidden from screen sharing, proctoring or monitoring tools at all times."**
>
> This is a non-negotiable architectural invariant. It must never be removed, disabled, bypassed or made optional.
> The full rule is in [AGENTS.md](AGENTS.md).

| App | How | Where |
| --- | --- | --- |
| Electron, Windows and Mac | `setContentProtection(true)` on every window | `desktop/src/main.js` |
| Tauri, Windows | `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)`; hidden from Alt-Tab | `desktop-tauri/src-tauri/src/stealth.rs` |
| Tauri, Mac | `NSWindowSharingNone`; no Dock icon | `desktop-tauri/src-tauri/src/stealth.rs` |
| Capacitor, Android | `FLAG_SECURE` | `mobile/android/.../MainActivity.java` |
| Capacitor, iPhone | A cover while the screen is recorded or the app is in the switcher | `mobile/ios/App/App/AppDelegate.swift` |
| React Native, Android | `FLAG_SECURE`, added at build time; the build fails without it. Dialogs use `Modal`, never `Alert` | `native/plugins/with-screen-protection.js` |
| React Native, iPhone | A cover window above everything, including alerts | `native/modules/screen-shield/` |

Tests in `desktop/test/`, `mobile/test/` and `native/test/` fail if any of these is missing. A website in a browser
cannot hide itself from capture; this protection belongs to the installed apps.

---

## Auto-Apply

Every application ends in one of two ways: **proven to have arrived**, or **handed to the person with one clear step
left**. Nothing is called sent without proof, and nothing is guessed.

```mermaid
flowchart LR
  A["Find jobs"] --> B["Match<br/>against the person's rules"]
  B -->|no| S["Skipped,<br/>with the reason"]
  B -->|yes| C["Read the form<br/>ahead of time"]
  C --> D["Plan every answer"]
  D -->|"something only they know"| Q["Ask once"]
  Q --> D
  D -->|ready| E["Fill in, then<br/>read it back"]
  E --> F["Send"]
  F --> G["Judge the page"]
  G -->|proof| OK["Sent"]
  G -->|unclear| U["Not confirmed.<br/>Never sent again by itself"]
  G -->|"certainly not sent"| L["Learn the cause,<br/>try again later"]
```

### Where jobs come from

- **Public boards:** Remotive, Arbeitnow, Remote OK, Jobicy, Himalayas, The Muse, Working Nomads, We Work Remotely,
  MyJobMag (Nigeria).
- **Company boards:** Greenhouse, Lever, Ashby, SmartRecruiters, Recruitee, Workable, Personio, including a built-in
  list of African tech companies.
- **Links** a person adds, and careers pages found while researching startups.

`AUTOAPPLY_DISCOVERY_SOURCES` chooses which are read. In central mode each board is read once for everyone, more often
when it changes and less often when it does not. LinkedIn and Indeed are never automated.

### How a job is matched

Each rule is judged pass, fail or unclear (`autoapply/matching.py`): role, place, contract, seniority, work
arrangement, industry, pay, sponsorship. A job is skipped only for something it **states**. Each decision keeps its
evidence, and the person can read why a job matched.

### Answering questions

Answers come from, in order: what the person confirmed from their CV, answers they saved, and then a model for open
questions, using only those facts. Work permission, sponsorship, salary, notice, location, criminal record,
clearance and qualifications come only from the person. A model may never supply them. Missing answers are grouped by
meaning, so one reply can unlock several jobs.

### Hiring systems

| System | Forms | Notes |
| --- | --- | --- |
| Greenhouse | On by default | May email a code after sending |
| Ashby | On by default | Often refuses automated applications as spam; works best on the person's own computer |
| Lever | On by default | Usually shows a human check, which goes to the person |
| SmartRecruiters, Workable, Recruitee, BambooHR, companies' own forms | Can be switched on | Less tested |
| Workday | Handed to the person | It needs an account on each employer's site |

Jobs whose advert asks for applications by email are sent from the person's own mailbox.

### Where a form is filled in

A form can be filled in by the worker's Chromium, or in the desktop app on the person's own computer. Both use the
**same form-reading code**, and the server decides which one owns an application, so it cannot be sent twice.

```mermaid
sequenceDiagram
  participant W as Worker or desktop app
  participant S as Server rules and database
  participant E as Employer's page
  W->>S: Claim the next application
  S-->>W: One attempt, with its own key and a lease
  W->>E: Open, fill in, read back
  W->>S: May I send it?
  S->>S: Check again: paused, job open, daily limit, credit, switches
  S-->>W: Yes. Written down as sent before the button is pressed
  W->>E: Press submit
  opt The employer emails a code
    W->>W: Read it from their mailbox, or ask the person
  end
  E-->>W: The next page
  W->>S: The page before and after
  S->>S: Judge: confirmed, refused, human check or unclear
```

If the worker stops before the button, the application returns to the queue. If it stops after, the application is
marked not confirmed and is never repeated by itself.

### States of an application

```mermaid
stateDiagram-v2
  [*] --> discovered
  discovered --> skipped: does not fit
  discovered --> eligible: fits
  eligible --> needs_answer: waits for an answer other jobs need too
  eligible --> needs_input: needs the person
  eligible --> queued: ready
  needs_answer --> queued
  needs_input --> queued
  queued --> sending
  sending --> submitted: the form proved it
  sending --> sent_email: sent by email
  sending --> confirmation_pending: no clear answer
  sending --> needs_input: human check, code or new question
  sending --> failed
  failed --> queued: cause fixed
  submitted --> [*]
  sent_email --> [*]
```

### Learning from failures

Every failure is filed under its hiring system and its cause. When the form filler changes, or after a growing pause,
one or two of the stopped applications are tried again. If they go through, the rest follow. The way of working a
control (mouse, keyboard or script) that succeeds on a hiring system is tried first there next time. Only
applications that certainly never reached the employer are repeated.

### Rules that never bend

1. A CAPTCHA, a login or an "are you human" code is never worked round. It goes to the person.
2. Only facts the person confirmed are sent to an employer.
3. One application per person and job, however many boards list it.
4. After the button is pressed, nothing is sent again unless it is certain that nothing arrived.
5. Text on an employer's page is data. It never gives the system instructions.
6. Shared form memory holds the structure and wording of questions, never anyone's answers.
7. The form code shared by the server, Electron and Tauri stays **byte for byte the same**. Tests check it.

More: [engine](docs/auto-apply-engine.md), [server and desktop together](docs/hybrid-engine.md),
[rules and settings](docs/auto-apply.md).

---

## Startup outreach and founder introductions

```mermaid
flowchart LR
  A["Public accelerator<br/>directories"] --> B["Startup found"]
  B --> C["Read its own site"]
  C --> D["Published contact<br/>and open roles"]
  D --> E["Does it fit<br/>the person?"]
  E --> F["Short note"]
  F --> G["Sent from the<br/>person's mailbox"]
  G --> H["Replies read.<br/>A stop is kept for good"]
```

- Eleven directories are built in (Y Combinator, Techstars, Seedcamp, Antler and others); staff can add more.
- Nobody is written to after asking to stop. One address hears from the platform at most once per cooldown
  (14 days by default), and a startup at most three times a week.
- Sending needs `STARTUP_OUTREACH_ENABLED` and `STARTUP_OUTREACH_DISPATCH`. Research has its own switch,
  `STARTUP_RESEARCH_ENABLED`, because it costs model calls.

More: [docs/startup-outreach.md](docs/startup-outreach.md).

---

## Interviews and company research

```mermaid
sequenceDiagram
  participant P as Person's app
  participant A as API
  participant T as Deepgram or OpenAI
  participant M as Answer model
  P->>A: Ask for a one-use audio token (60 seconds)
  P->>A: Open the WebSocket, token first
  P->>A: Sound from the call
  A->>T: Passed on, never stored
  T-->>A: Words
  A-->>P: Live transcript
  P->>A: Suggest an answer to this question
  A->>M: Question, CV, company brief, earlier answers
  M-->>P: The outline appears as it is written
  A->>A: Flag any name or number not in the CV or brief
```

- **How it listens:** a shared browser tab, the computer's own sound in the desktop apps, or the microphone. If the
  live stream fails twice, it falls back to sending short pieces.
- **Speech to text:** Deepgram first, OpenAI behind it (`STT_PROVIDER`).
- **Technical interviews:** code, data structures, SQL, system design, debugging, front end and back end, from junior
  to principal, with the chosen language and frameworks. Code is written by the model and **not run**.
- **Afterwards:** transcript, outlines beside each question, scores with fixes, and a list of gaps.
- **Access:** interviews are switched on for a person by staff. Each account has one free.
- **Company research** reads the given links and searches the web. Facts without a valid source are dropped. Pages are
  fetched safely: public addresses only, every redirect checked, robots.txt respected, size and time limits.

More: [technical interviews](docs/technical-interviews.md), [speech to text](docs/speech-to-text.md),
[privacy](docs/interview-meet-privacy.md).

---

## Plans, credits, payments and referrals

These are the built-in values; each one is a setting.

| | Free | With credits |
| --- | --- | --- |
| Applications a day | The first 3 | Up to 20; each one that is not free uses 1 credit |
| Interviews | 1, once switched on by staff | Staff can add more; not for sale |

| Pack | Naira | Dollars |
| --- | --- | --- |
| 50 credits | ₦5,000 | $5 |
| 110 credits | ₦10,000 | $10 |
| 250 credits | ₦21,000 | $21 |

Credits do not expire. If nothing was sent, the credit comes back by itself.

```mermaid
sequenceDiagram
  participant P as Person
  participant A as API
  participant B as Bachs
  P->>A: Buy a pack
  A->>B: Create a checkout at our price
  B-->>P: Payment page
  P->>B: Pays by card, transfer or OPay
  B-->>A: Signed notice (only a nudge)
  A->>B: Was this checkout paid, and how much?
  B-->>A: Paid in full
  A->>A: Add the credits once
  Note over A,B: If the notice never comes, the worker keeps asking for 48 hours
```

- **Nothing a browser or a notice says is believed.** Credits are added only after Bachs itself confirms the exact
  price was paid. Each ledger line has a unique reference, so nothing is added twice.
- A full refund or a lost dispute takes the credits back, as far as they are still there.
- **Sharing:** new people share on X, WhatsApp and LinkedIn before their free applications start. It does not apply
  to the iPhone app or to older accounts.
- **Referrals:** five friends who start using Auto-Apply earn 50 credits. Suspicious sign-ups are held for staff.
- **The iPhone app never offers payment**, because of Apple's rules.

More: [docs/plans.md](docs/plans.md). The sharing and plan rules live in `services/shares.py` and `services/plans.py`.

---

## Accounts and sign-in

- **Email and password.** The address is confirmed by an emailed link. Passwords are hashed with scrypt.
- **Google sign-in** and **sign-in by emailed link** are built but off (`GOOGLE_SIGNIN_ENABLED`,
  `EMAIL_LINK_SIGN_IN`).
- **The website** uses a secure cookie. **The apps** use a token sent with each request.
- People are signed out after 20 minutes without activity (`IDLE_LOGOUT_MINUTES`).
- A person can download interview transcripts, turn off usage statistics, and delete their account and its data.

### Connecting a mailbox

Job emails and startup notes go out from the person's own mailbox, so they appear in their Sent folder.

- **Gmail through Google:** set `AUTOAPPLY_MAILBOX_PROVIDER=gmail`; enable the Gmail API; allow `gmail.send` and
  `gmail.readonly`; add `<API_PUBLIC_URL>/api/autoapply/mailbox/callback` as a redirect address.
- **Gmail, Outlook or Yahoo with an app password:** set `SMTP_MAILBOX_ENABLED=true`.

Both need `MAILBOX_ENCRYPTION_KEY`. Access is stored encrypted.

---

## The back office

Staff only, at a long private address that is not in the website's code, with its own sign-in. Staff are listed in
`ADMIN_EMAILS`. Keep the address out of this repository.

| Page | What it shows |
| --- | --- |
| Overview | Applications sent by everyone, sign-ups, activity, cost |
| Users | Everyone, with their applications, credits and access |
| Engagement and Activity | Visits, screens, time spent, places, downloads, and the event log |
| Auto-Apply and Forms | Queue, failures and their causes, hiring systems, job boards, off switches |
| Startups | Directories, startups found, roles |
| Marketing | Email campaigns, groups of people, tags, notices in the app |
| Referrals, Support, Quality, Emails, Usage | Held referrals, tickets, answer ratings, email health, model cost |

Event logs hold who, what and plain facts. They never hold CV text, transcripts or answers.

---

## The apps

| App | Folder | Platforms | Interface | Download |
| --- | --- | --- | --- | --- |
| Website | `frontend/` | Any modern browser | | <https://www.rolequiver.com> |
| Desktop | `desktop/` | Windows, Mac | The website's | [Windows](https://github.com/tobioyinlola/Interview/releases/download/desktop-latest/RoleQuiver-Setup.exe) · [Mac (Apple chip)](https://github.com/tobioyinlola/Interview/releases/download/desktop-latest/RoleQuiver-mac-arm64.dmg) · [Mac (Intel)](https://github.com/tobioyinlola/Interview/releases/download/desktop-latest/RoleQuiver-mac-x64.dmg) |
| Desktop, newer | `desktop-tauri/` | Windows, Mac | The website's | [Windows](https://github.com/tobioyinlola/Interview/releases/download/tauri-latest/RoleQuiver-Tauri-Setup.exe) · [Mac (Apple chip)](https://github.com/tobioyinlola/Interview/releases/download/tauri-latest/RoleQuiver-Tauri-mac-arm64.dmg) |
| Phone | `mobile/` | Android, iPhone | The website's | [Android](https://github.com/tobioyinlola/Interview/releases/download/android-latest/RoleQuiver-android.apk) |
| Native phone | `native/` | Android, iPhone | Its own, fully native | [Android](https://github.com/tobioyinlola/Interview/releases/download/native-latest/RoleQuiver-next.apk) |

- Auto-Apply on the person's own computer works in the Electron app and in the Tauri app on Windows. The Tauri app on
  a Mac uses our servers.
- The iPhone apps are built but are not in the App Store.
- Because older copies of the apps stay installed, **the API may only add fields, never remove or rename them**.

Each app has its own notes: [desktop](desktop/README.md), [Tauri](desktop-tauri/README.md),
[Capacitor](mobile/README.md), [React Native](native/README.md).

---

## Background work

```mermaid
flowchart LR
  T["Timetable<br/>bg_schedules"] --> S["Scheduler"]
  S -->|"one task per person"| Q[("Queue<br/>bg_tasks")]
  API["API"] -->|"new work"| Q
  Q --> D["Dispatcher<br/>most urgent first, within limits"]
  D --> L["Light"]
  D --> H["Web requests"]
  D --> AI["Model calls"]
  D --> EM["Email"]
  D --> BR["Browser"]
```

| Work | Task kinds | Urgency |
| --- | --- | --- |
| Settle unclear sends, close finished searches | `autoapply.reconcile`, `autoapply.campaigns`, `hunt.reconcile` | Critical |
| Send applications, read replies, check payments | `autoapply.send`, `mailbox.sync`, `billing.wallets` | High |
| Find and match jobs, send startup notes | `autoapply.prepare`, `hunt.user_pass` | Normal |
| Read forms ahead, learn, remind | `autoapply.forms`, `autoapply.pages`, `autoapply.improve`, `autoapply.remind` | Low |
| Read job boards and directories | `discovery.registry`, `discovery.sync_source`, `hunt.directories`, `hunt.research` | Low |
| Campaign emails, tags, clean-up | `marketing.emails`, `marketing.tags`, `maintenance.housekeeping` | Low |

- Tasks are claimed with `FOR UPDATE SKIP LOCKED`, and each claim has a lease. If the worker dies, its tasks return
  to the queue.
- Failures retry with a growing wait. A kind of work that fails five times in a row pauses for five minutes.
- Browser and model work waits while memory or processor use is high.
- `BACKGROUND_MODE=worker` is how production runs. `api` does everything inside the API, which suits a small test
  server.

More: [docs/worker.md](docs/worker.md), [docs/scaling.md](docs/scaling.md).

---

## Data model

The main tables. All of them are in `backend/app/models/tables.py`.

**Job hunt**

```mermaid
erDiagram
  users ||--o| aa_candidate_facts : "CV facts"
  users ||--o{ aa_answers : "saved answers"
  users ||--o| aa_profiles : "what they want"
  users ||--o{ aa_mailboxes : connects
  users ||--o{ aa_applications : has
  aa_postings ||--o{ aa_applications : "applied to"
  aa_applications ||--o{ aa_attempts : tries
  aa_applications ||--o{ aa_application_events : history
  aa_applications ||--o{ aa_interviews : "leads to"
```

**Startups and interviews**

```mermaid
erDiagram
  users ||--o{ aa_hunt_targets : "writes to"
  aa_startups ||--o{ aa_hunt_targets : receives
  aa_startups ||--o{ aa_startup_contacts : has
  users ||--o{ companies : researches
  companies ||--o{ company_briefs : has
  users ||--o{ sessions : interviews
  sessions ||--o{ utterances : "what was said"
  sessions ||--o{ suggestions : outlines
```

**Money and growth**

```mermaid
erDiagram
  users ||--o| wallets : has
  users ||--o{ wallet_entries : ledger
  users ||--o{ payments : makes
  users ||--o{ referrals : invites
  users ||--o{ share_links : shares
```

| Group | Tables |
| --- | --- |
| Accounts | `users`, `auth_sessions`, `login_tokens`, `login_failures`, `user_devices`, `person_keys` |
| Auto-Apply | `aa_*` for facts, answers, jobs, forms, applications, attempts, codes, lessons and live views |
| Startup outreach | `aa_startups`, `aa_startup_contacts`, `aa_hunt_*`, `aa_directories`, `aa_suppressions` |
| Interviews | `companies`, `company_*`, `research_jobs`, `sessions`, `utterances`, `suggestions`, `scores` |
| Money | `wallets`, `wallet_entries`, `payments`, `referrals`, `session_credits`, `share_links` |
| Marketing and support | `segments`, `user_tags`, `email_campaigns`, `announcements`, `support_*`, `testimonials` |
| Running the service | `bg_tasks`, `bg_schedules`, `events`, `client_events`, `usage`, `visit_counts` |

---

## API

About 250 operations, all described in [`frontend/openapi.json`](frontend/openapi.json). The website's types are
generated from it.

| Area | Starts with |
| --- | --- |
| Sign-in and account | `/api/auth`, `/api/me`, `/api/account` |
| Auto-Apply | `/api/autoapply`; live run and desktop app under `/api/autoapply/run` and `/api/autoapply/desktop` |
| Founder introductions | `/api/intro` |
| Interviews | `/api/sessions`; live sound at `wss://…/api/sessions/{id}/audio` |
| Company research | `/api/companies` |
| Credits and payments | `/api/plans`, `/api/billing`; notices from Bachs at `/api/billing/bachs/webhook` |
| Sharing | `/api/shares`, and public links `/s/{token}` |
| Back office | `/api/admin` |
| Health | `/healthz` (running), `/readyz` (running with its database), `/metrics` (with a token) |

Live answers and live run updates arrive as server-sent events. Errors have a fixed code and a sentence a person can
read.

After changing an endpoint or a schema, update the contract. The checks fail if it is out of date.

```bash
cd backend && python scripts/export_openapi.py ../frontend/openapi.json && cd ../frontend && npm run gen:api
```

---

## Security and privacy

**Keeping accounts safe**

- Session tokens are random and stored only as keyed hashes. Passwords use scrypt with a salt for each one.
- Cross-site request protection, limits per visitor (stricter for sign-in), body-size limits, and a strict
  Content Security Policy.
- The server refuses to start in staging or production with unsafe settings.
- The back office has its own sign-in, cookie and private address.

**Keeping data safe**

- Mailbox access and waiting codes are encrypted. Email bodies are read in memory and not stored.
- Interview sound is passed on and never stored; the written transcript is.
- The CV's text and the file itself are kept, because employers' forms ask for the file. Both go when the account is
  deleted.
- A picture of the employer's page after each attempt is kept for a month, as proof for the person.
- Usage statistics are ours only, with no third party. They hold names from a fixed list and numbers, never anything
  a person typed.
- Text from web pages and emails is treated as data, never as instructions to a model.

**Keeping other people safe**

- Every real sending channel has its own off switch. Outside production, mailboxes can write only to addresses on an
  allowed list.
- CAPTCHAs, logins and human checks are never bypassed.

Never commit keys or `.env`. They belong in the hosting dashboard.

---

## Run it on your computer

You need Docker, or Python 3.12 or newer, Node 22 and PostgreSQL 16 or newer.

With Docker:

```bash
cp .env.example .env
```

```bash
docker compose up
```

The website opens at <http://localhost:5173> and the API at <http://localhost:8000>.

Without Docker, start the API (create the `meetpractice` database first):

```bash
cd backend && python -m venv .venv && . .venv/bin/activate && pip install -e ".[dev]" && alembic upgrade head && uvicorn app.main:app --reload
```

and, in another window, the website:

```bash
cd frontend && npm ci && npm run dev
```

- **Emails** are not sent locally. Links to confirm an address appear in the API's log.
- **Without an OpenAI key**, set `USE_FAKE_PROVIDERS=true` for scripted transcription and answers.
- **Auto-Apply** is off until `AUTOAPPLY_ENABLED=true`. By default it uses pretend forms and mailboxes that touch
  nobody. `AUTOAPPLY_SAMPLE_JOBS=true` adds sample jobs.
- **The worker**, if you set `BACKGROUND_MODE=worker` on both:

```bash
cd backend && python -m app.workers.main
```

---

## Settings

All settings are environment variables. [`backend/app/config.py`](backend/app/config.py) lists every one with its
default and what it does. These matter most:

| Setting | What it does |
| --- | --- |
| `ENVIRONMENT` | `local`, `staging` or `production`. The last two turn on the safety checks |
| `DATABASE_URL` | The PostgreSQL address |
| `WEB_ORIGIN`, `API_PUBLIC_URL` | The public addresses of the website and the API |
| `COOKIE_SECRET`, `MAILBOX_ENCRYPTION_KEY` | Secrets. Changing them signs people out, or disconnects mailboxes |
| `OPENAI_API_KEY`, `OPENAI_DISABLED` | Model access, and a switch that stops every call |
| `OPENAI_ANSWER_MODEL`, `OPENAI_LIGHT_MODEL`, `OPENAI_CODE_MODEL` | The models for answers, background work and code |
| `DEEPGRAM_API_KEY`, `STT_PROVIDER` | Speech to text |
| `RESEND_API_KEY`, `EMAIL_FROM`, `SUPPORT_EMAIL` | Our own emails |
| `BACHS_SECRET_KEY`, `BACHS_WEBHOOK_SECRET`, `PAY_CURRENCIES` | Payments |
| `ADMIN_EMAILS`, `ADMIN_PATH` | Who can use the back office, and where it is |
| `BACKGROUND_MODE` | `worker` or `api` |
| `AUTOAPPLY_ENABLED` | The main Auto-Apply switch |
| `AUTOAPPLY_FORM_ADAPTER`, `AUTOAPPLY_FORM_HOSTS` | `browser` uses real forms; which sites it may open |
| `AUTOAPPLY_FORM_DISPATCH`, `AUTOAPPLY_EMAIL_DISPATCH`, `STARTUP_OUTREACH_DISPATCH` | Off switches for real sending |
| `AUTOAPPLY_DISCOVERY_SOURCES`, `AUTOAPPLY_DISCOVERY_MODE` | Which job boards, and whether they are read once for everyone |
| `FREE_DAILY_APPLICATIONS`, `MAX_DAILY_APPLICATIONS`, `CREDIT_PACKS_KOBO`, `CREDIT_PACKS_USD_CENTS` | Plans and prices |
| `SHARE_TO_UNLOCK`, `REFERRALS_PER_REWARD`, `REFERRAL_REWARD_CREDITS` | Sharing and referrals |
| `METRICS_TOKEN`, `SENTRY_DSN` | Monitoring |

A new setting the worker needs must also be listed under the worker in [`brimble.toml`](brimble.toml).

---

## Tests and checks

| Part | Command |
| --- | --- |
| Server | `cd backend && ruff check . && ruff format --check . && mypy app && pytest` |
| Website | `cd frontend && npm run lint && npm run format:check && npm run typecheck && npm test && npm run build` |
| Native app | `cd native && npm run typecheck && npm test` |
| Electron | `cd desktop && npm test` |
| Tauri | `cd desktop-tauri && npm test` |
| Capacitor | `cd mobile && npm test` |
| Whole live path in a real browser | `./scripts/e2e-live.sh` |
| Answer quality (needs an OpenAI key) | `cd backend && python -m evals.run grounding` |
| Load | `./scripts/loadtest.sh` |
| Backup restore | `./scripts/restore_drill.sh` |

Server tests need a PostgreSQL database called `meetpractice_test` (or set `TEST_DATABASE_URL`). Tests never apply for
a real job: they use pages served from the test machine.

---

## Hosting and releases

```mermaid
flowchart LR
  DEV["Working branch"] -->|push| BR["Brimble<br/>builds API and worker"]
  DEV -->|"pull request"| CI["GitHub checks"]
  CI --> STG["Staging branch"]
  STG --> V["Vercel<br/>publishes the website"]
  STG --> GA["GitHub Actions<br/>builds changed apps"]
  GA --> REL["GitHub Releases<br/>downloads and updates"]
```

| Part | Where | Set up in |
| --- | --- | --- |
| Website | Vercel, from `Staging` | `vercel.json` |
| API | Brimble | `backend/Dockerfile` |
| Worker, with Chromium | Brimble, **exactly one** | `backend/Dockerfile.browser` |
| Database, with daily backups kept 7 days | Brimble | `brimble.toml` |
| Apps | GitHub Releases | `.github/workflows/` |

**Before you push or merge**

- `Staging` is the live branch for the website and the apps, despite its name.
- Brimble deploys from the branch connected in its dashboard. At the moment that is the working branch, so **a push
  there changes the live API before any pull request is merged**. Run the tests first.
- The API applies database migrations when it starts.
- When a website change needs new API fields, let the API go live first.

| Workflow | Runs for | Publishes |
| --- | --- | --- |
| `ci.yml` | Every pull request | Nothing. Server, website, images and browser tests |
| `desktop.yml` | `desktop/`, `frontend/` | `desktop-latest` |
| `desktop-tauri.yml` | `desktop-tauri/`, `frontend/` | `tauri-latest` |
| `mobile.yml` | `mobile/`, `frontend/` | `android-latest` |
| `native.yml` | `native/`, shared website code | `native-latest` |

Apps are not published while the API is down.

---

## Watching it run

- **Health:** `https://api.rolequiver.com/readyz` should answer 200.
- **Numbers:** Prometheus at `/metrics`, with alert rules in [`ops/alerts.yml`](ops/alerts.yml).
- **Errors:** Sentry, if `SENTRY_DSN` is set, with personal details removed.
- **Queue and failures:** the back office, under Auto-Apply.

When something goes wrong: [Auto-Apply](docs/runbooks/auto-apply.md) ·
[high cost](docs/runbooks/cost-spike.md) · [database connections](docs/runbooks/db-connection-exhaustion.md) ·
[slowness](docs/runbooks/latency-spike.md) · [a provider is down](docs/runbooks/provider-outage.md) ·
[stuck research](docs/runbooks/stuck-research-jobs.md)

---

## Known limits

- **Not every application can be finished alone.** Human checks, logins and some codes need the person. Some hiring
  systems refuse applications sent from a server.
- **Some applications stay "not confirmed"**, because the employer's page never clearly said yes or no.
- **iPhone:** built, not in the App Store. An iPhone never lets an app hear another app's call.
- **Scanned CVs** with no text cannot be read.
- **Google** limits Gmail access and Google sign-in to 100 people until it approves the app.
- **One worker, one API copy** for now. [docs/scaling.md](docs/scaling.md) says what to raise first.

---

## Further reading

| Topic | Document |
| --- | --- |
| Auto-Apply | [Overview](docs/auto-apply.md) · [engine](docs/auto-apply-engine.md) · [version 2](docs/auto-apply-v2.md) · [server and desktop](docs/hybrid-engine.md) · [in Tauri](docs/desktop-tauri-autoapply.md) |
| Outreach | [Startup outreach](docs/startup-outreach.md) |
| Interviews | [Technical interviews](docs/technical-interviews.md) · [speech to text](docs/speech-to-text.md) · [privacy](docs/interview-meet-privacy.md) |
| Money | [Plans and payments](docs/plans.md) · [OpenAI costs](docs/openai-costs.md) |
| Running it | [Operations](docs/operations.md) · [worker](docs/worker.md) · [scaling](docs/scaling.md) · [benchmarks](docs/benchmarks.md) · [Brimble](docs/move-to-brimble.md) |
| Growth | [Marketing](docs/marketing.md) · [statistics](docs/analytics.md) · [support](docs/support.md) |
| Apps | [Moving from Electron to Tauri](docs/desktop-cutover.md) |
| Planning | [Feature research](docs/feature-research.md) · [gap analysis](docs/gap-analysis.md) |

Some of these were written while the service ran on Railway, including [docs/deploy.md](docs/deploy.md). It now runs
on Brimble and Vercel. Where a document and this page disagree about hosting, this page is right.
