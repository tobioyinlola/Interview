# InterviewMeet, the native phone app

React Native (Expo), one codebase for Android and iPhone. Every screen is made of the phone's own parts:
its sheets, headers, switches, keyboard handling, file picker and share sheet. There is no web page inside.

The look lives in `src/ui`: `theme.ts` (colours, the bundled Plus Jakarta Sans), `kit.tsx` (buttons, pills,
cards, segments), `TabBar.tsx` (the floating bar, drawn by us) and `JobCard.tsx`. Companies get a coloured
letter, not a logo: we have no logos and do not guess.

It installs **beside** the current app (`mobile/`) as "InterviewMeet Next" until it can do everything that
one does. Both answer `interviewmeet://` links, so with both installed Android asks which one to open.

## What it does

Sign in (password, emailed link, Google), sign up with a referral code, CV upload and confirming what we
read, the Auto-Apply setup, the campaign (pause, resume, search now, add a job), jobs with search, filters and bookmarks, applications with proof,
questions that need an answer, plan and wallet, referral code and free days, account details, changing the password, support messages, deleting the account.

Under Profile, Account: interviews (upcoming, live and past, with scores and transcript), company
research, startup outreach, and the email address everything is sent from.

Live interviews run the website's own engine (`frontend/src/features/session/controller.ts`), so a fix
there reaches the app. `metro.config.js` points that code at this app's connection
(`src/lib/web-client.ts`). Only the listening is the phone's own (`src/lib/listen.ts`): the microphone
on both phones, and on Android 10 or newer also the sound the phone is playing
(`modules/call-audio`), which some call apps block. An iPhone never lets an app hear another app's call.

The website's Help page is not here: it explains the browser, not the app.

Paying is not offered on iPhone: Apple requires its own payment system for that.

## Screen protection

> App must be hidden from screen sharing, proctoring or monitoring tools at all times.

- Android: `plugins/with-screen-protection.js` sets `FLAG_SECURE` in the generated `MainActivity` before
  anything is drawn. The build fails if it cannot.
- iPhone: `modules/screen-shield` covers the app while the screen is recorded or mirrored, and in the app
  switcher. Apple gives no way to block a single screenshot.
- Dialogs on Android must be a React Native `Modal` (it copies the protection), never `Alert`, which is a
  separate unprotected window. Use `useConfirm`. The job sheet uses the standard stack's `formSheet`, which
  is drawn inside the app's window; the experimental stack's opens its own window, so do not use it.
- `test/screen-protection.test.ts` holds all of this in place.

## Working on it

```bash
npm install
```

```bash
npm run typecheck && npm test
```

`ios/` and `android/` are generated (`npx expo prebuild`) and not committed: change `app.config.js`, the
plugin or the module instead. `INTERVIEWMEET_URL` picks the server. Types and lists are shared with the
website from `frontend/src` as `@web/*`.

GitHub builds an installable Android file and an iPhone simulator build on every push
(`.github/workflows/native.yml`). What lands on `Staging` is also published, signed with our key, at
https://github.com/tobioyinlola/Interview/releases/download/native-latest/InterviewMeet-next.apk (to do it from
another branch, start the workflow by hand with `release` ticked). A build for real iPhones needs an Apple Developer account.
