# Marketing: emails, segments, in-app notifications and tags

Back office → Marketing has five tabs: **Acquisition** (where people come from), **Email campaigns**,
**Segments**,
**In-app notifications** and **Tags**.

## Email campaigns

Marketing emails, sent through Resend like the account ones. Two kinds:

* **One-time**: written once, sent to everyone or a segment, now or at a set time.
* **Automatic, by stage**: each person gets it once, when they reach the stage (new, no CV, set up but
  not started, applying, time to invite, gone quiet, long gone). Ready-made words can be changed.

Write it beside a live preview (computer and phone), send yourself a test, then start it. It can be
paused, stopped, copied, and followed: sent, clicked, unsubscribed, failed, and who got it. Nothing
goes out until a person presses the button.

Rules the server keeps: only people who said yes (a box at sign-up, or Settings) get them; nobody
gets the same one twice; no two stage emails within two days; at most `MARKETING_DAILY_CAP` a day
(default 80, because Resend's free plan sends 100 in all; raise it with the plan). Every email has an
unsubscribe link and the one-click header mail apps use.

Code: `app/services/marketing_mail.py`, `app/routers/marketing_mail.py`, worker task
`marketing.emails` (every minute), `features/admin/marketing/Campaign*.tsx`, migration `0065`.

## Segments

A segment is a group of people described by rules, never a saved list, so it is always current.
Rules are "all of" or "any of" a few conditions (up to 8), each one a question about a person:

| Group | Questions |
| --- | --- |
| Journey | joined (days ago), last seen (days ago), finished the welcome questions, has a CV, signed up with (password / email link / Google), came from an invite, campaign source and name |
| Activity | practice interviews, interview credits left, Auto-Apply running, applications prepared, startup outreach (never asked / waiting / on), friends who joined from their invite, asked support for help, has / does not have a tag |
| Platform | uses (website, Windows, Mac, Linux, Android, iPhone/iPad; seen on it in the last 30 days), place on their profile |

The builder shows who a set of rules picks as you type (count, share of everyone, a few examples)
and has one-tap starting points ("Joined this week", "Not practised yet", "Gone quiet", …).
From a segment you can tag everyone in it, or start a notification aimed at it. Deleting a segment
pauses the notifications that used it (they are never silently shown to everyone).

The same engine (`app/services/segments.py`) serves saved segments, notification audiences and the
automatic tags.

## In-app notifications

A message at the top of the app whenever a signed-in person opens it: website, Windows, Mac, Linux,
Android and iPhone/iPad apps (the website's layout and the phone layout both show it). It follows
the *account*, so closing it on one device closes it on all of them.

Each notification has:

* **What it says**: headline, optional message, a style (information, good news, heads up, offer),
  an optional button (a page in the app like `/settings`, or an `https://` link) and whether people
  can close it.
* **Who**: everyone or a segment, and which devices (all, or any of the six).
* **When and how long**: a start (now or a date), an end (never or a date), and optionally "stop
  showing it to each person N days after they first see it".

The composer previews exactly what people will see and writes the schedule out as a sentence. Status
is *scheduled*, *on now*, *paused* or *ended*. Each notification shows how many it was meant for,
how many saw it, used the button and closed it, and on which devices.

The app asks `GET /api/announcements/active?platform=…` when it opens, when it comes back to the
front and every five minutes, and reports `seen` (once per app opening), `click` and `dismiss`
(`POST /api/announcements/{id}/…`). A missed report never gets in the person's way.

## Tags

Short labels on people across their whole time here.

* **Automatic tags** (about 22, in *Experience*, *Interaction* and *Platform*): "New this week",
  "No CV yet", "Never practised", "Power user", "At risk", "Dormant", "Auto-Apply running", "Could
  use Auto-Apply", "On Android", … Each is a rule written with the same engine as segments
  (`app/services/tags.py`). The worker refreshes them every 15 minutes (`marketing.tags`), and
  **Refresh now** does it immediately. They come and go as people change.
* **Your own tags**: add one on a person's page, or to everyone in a segment; they stay until
  removed (per person, or from everyone on the Tags tab).

Tags show on every row of Users and on a person's page, and can be used as a condition in segments.

## Privacy

Everything is counts and yes/no facts about accounts; nothing reads CVs, transcripts or answers.
Platform comes from the app's own usage statistics, so people who turned those off simply have no
platform tag; they still receive notifications (the app tells the server what device it is).
Every change made in the back office is written to the activity log (`admin.segment_*`,
`admin.announcement_*`, `admin.tag*`).

## Where it lives

`backend/app/services/{segments,tags,announcements}.py`, `backend/app/routers/marketing.py`
(`/api/admin/marketing/*` for staff, `/api/announcements/*` for the app), migration `0045`;
`frontend/src/features/admin/marketing/`, `frontend/src/app/Announcements.tsx`.
