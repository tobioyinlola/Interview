# Moving from Railway to Brimble

`brimble.toml` (repository root) describes the database, the server and the website, and the worker with
`#` in front of it. Brimble reads it on every push to the connected branch and asks before it creates
anything. Nothing on Railway changes until the switch, and Railway stays as the way back.

What it costs (their docs and price page disagree, so the dashboard's own estimate decides): plan $3
(Hacker), about 1.5 vCPU and 3.5 GB in all, a 10 GB disk. Roughly $9 to $15 a month. The Free plan will not
do: it deletes its database after 15 days.

## 1. Set up (Railway keeps running)

1. Make a Brimble account, choose **Hacker**, set a spending limit, and check that Postgres **18** is offered
   in Germany (`eu-central`). A copy of our database cannot go into an older version.
2. New project from this GitHub repository, name `rolequiver-api`, root directory `backend`. Approve the plan
   it shows (a database and two services).
3. Type the variables of the Railway `backend` service into `rolequiver-api` (Railway → backend → Variables).
   Leave out `DATABASE_URL`, `PORT` and anything starting `RAILWAY_`. These must be **exactly** the same, or
   connected mailboxes and sign-ins stop working: `MAILBOX_ENCRYPTION_KEY`, `COOKIE_SECRET`.
   Change these to the new address: `WEB_ORIGIN`, `APP_ORIGINS` (keep its app entries), `API_PUBLIC_URL`.
4. Add the new address in Google Cloud (the sign-in redirect and the Gmail one: `<address>/api/auth/google/callback`,
   and the Gmail callback in `docs/auto-apply.md`), and in Paystack's webhook when payments are on.
5. Open the new address. It has its own empty database: make a test account, upload a CV, try an interview.

A request may be 5 MB at most on Brimble, so a CV right at our 5 MB limit is refused there.

## 2. Copy the data and switch (about half an hour, with the site closed)

The copy goes into an **empty** database, so use a second one made for it (`rolequiver-db2`), or delete and
make `rolequiver-db` again after testing and copy before the server is started.

1. Stop the Railway `worker`, then the Railway `backend`, so nothing is written or sent any more.
2. Railway → Postgres → Settings → turn on public networking (TCP proxy).
3. On Brimble add a worker from the image `postgres:18` with the file `scripts/move_database.sh` mounted at
   `/move.sh`, `SOURCE_URL` (Railway's public address), `TARGET_URL` (the private address of the new database)
   and the start command `sh /move.sh; sleep infinity`. Its log ends with `DONE: every table matches.` or says
   what is wrong. It never changes the old database and refuses one that already has tables.
4. Start `rolequiver-api`, sign in with a real account and check the jobs and the connected mailbox.
5. Take the `#`s off the worker in `brimble.toml`, push, approve, and type the Railway worker's variables in.
6. Point the domain at Brimble. Delete the copying worker and turn Railway's TCP proxy off again.

**Never have both workers on.** They do not know about each other, and each would send the same applications.

## 3. The apps

The installed apps have the Railway address inside. Once the new one is final (a domain of our own, so this
never happens again) it changes in `desktop/src/config.js`, `desktop-tauri/src-tauri/src/policy.rs`,
`scripts/build-app-ui.js` and `native/app.config.js`, and the apps are built again. Until everyone has updated,
the Railway website must stay up and pass `/api` on to the new server (a small change to make then:
`nginx.conf.template` only speaks plain `http` to the server behind it today).

## Going back

Before step 2.4 nothing has moved: start the Railway backend and worker. After it, copy the other way with the
same script into a new Railway database first. Keep Railway for two weeks.

## The website on Vercel

`vercel.json` (and the same in `frontend/`, for a project pointed at that folder) builds the website and
forwards `/api` to the server on Brimble. Live audio goes straight to Brimble, because Vercel does not
forward sockets. The site's address must be the server's `WEB_ORIGIN` or be listed in `APP_ORIGINS`, or live
audio is refused.

Until there is a domain, every visitor reaches the server through Vercel's own addresses and shares its limits
on requests per minute, which is fine for trying it and not for real traffic. With a domain: the website at
`rolequiver.com`, the server at `api.rolequiver.com`, and `VITE_API_BASE_URL=https://api.rolequiver.com` in the
build (and in the page's security header), so the browser talks to the server directly. Vercel's free plan is
for non-commercial use only.

## Google sign-in

Off (`GOOGLE_SIGNIN_ENABLED`). People who signed up with it use "Email me a sign-in link" or set a password with
"Forgot password". Connecting Gmail is separate and still there, with the same limit of 100 people until Google
approves the app; connecting with an app password has no such limit.
