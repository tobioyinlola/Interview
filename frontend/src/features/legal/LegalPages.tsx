import { Link } from "react-router-dom";

import { PublicShell } from "../../ui/PublicShell";

function Shell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <PublicShell>
      <main className="page-reading">
        <p role="note" className="notice-warn">
          Draft. This wording needs review by a lawyer before the app is opened
          to the public.
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <div className="space-y-3 leading-relaxed text-ink/90 [&_h2]:pt-4 [&_h2]:text-ink">
          {children}
        </div>
        <p className="text-sm">
          <Link to="/" className="text-accent-dark underline">
            Back to the app
          </Link>
        </p>
      </main>
    </PublicShell>
  );
}

export function TermsPage() {
  return (
    <Shell title="Terms of use">
      <h2 className="text-lg font-semibold">Mock interviews only</h2>
      <p>
        InterviewMeet is for mock interviews with a friend, mentor or peer who
        knows the assistant is on. It is not for real interviews, and it has no
        feature to hide the assistant from another person or to avoid
        screen-share, proctoring or detection tools. None will be added.
      </p>
      <h2 className="text-lg font-semibold">Consent</h2>
      <p>
        You must tell your interview partner that the assistant listens to the
        call and transcribes it, and get their agreement. You agree to this
        once, with the box you tick when you sign up, and the app records when.
        It does not ask again.
      </p>
      <h2 className="text-lg font-semibold">Plans, payment and invites</h2>
      <p>
        Auto-Apply is free for up to 3 applications a day. After that each
        application uses 1 credit from your wallet, up to 20 applications a day
        in total. Credits are bought in advance, in packs at the prices shown
        when you pay, and nothing renews by itself. A credit is set aside when
        an application starts and is returned if nothing was sent. If we cannot
        confirm whether one went through, the credit stays used unless you tell
        us it did not. Credits do not expire, can only be used on Auto-Apply,
        and are lost if you delete your account, so use them or ask us for help
        first.
      </p>
      <p>
        When five friends sign up with your referral code, confirm their email
        and switch on Auto-Apply, you earn 50 free credits. One person may hold
        one account: second accounts of your own, or accounts made only to
        collect rewards, do not count, and we may take back rewards earned that
        way.
      </p>
      <h2 className="text-lg font-semibold">The law</h2>
      <p>
        Rules on recording and transcribing calls differ by country and state.
        You are responsible for following the law where you and your partner
        are.
      </p>
      <h2 className="text-lg font-semibold">Accuracy</h2>
      <p>
        Answers are suggestions. Your own experience in them comes only from
        your CV, company facts only from your company brief, each labelled with
        its source; the rest is general interview advice, and any example marked
        as a sample is illustrative, not your history. They can still be wrong
        or incomplete. Check company facts before you rely on them, and never
        claim experience you do not have.
      </p>
      <h2 className="text-lg font-semibold">Company research</h2>
      <p>
        Research covers companies, not people. It reads only public pages,
        respects robots.txt, and never signs in anywhere. Do not add links to
        personal profiles.
      </p>
    </Shell>
  );
}

export function PrivacyPage() {
  return (
    <Shell title="Privacy">
      <h2 className="text-lg font-semibold">What is stored</h2>
      <ul className="list-disc pl-5">
        <li>
          Your email address, target role and the text of your CV. The CV file
          you upload is read and then discarded: only the text we read from it
          is saved.
        </li>
        <li>
          Companies you add, the pages and search results used, and the brief.
        </li>
        <li>
          Text transcripts of your sessions, the outlines shown, scores and
          ratings.
        </li>
        <li>
          The time you agreed that your partner knows the assistant is on, and
          the start time of each session.
        </li>
        <li>
          Counts of audio seconds and tokens used (for limits and cost), never
          content.
        </li>
        <li>
          To stop one person holding several accounts, codes made from your
          email address, phone number, CV and LinkedIn address (the codes cannot
          be turned back into them), a random device id in a cookie and a coarse
          description of your device (screen size, time zone, language and
          processor count) and your network address, each kept only as a
          scrambled value, not readable back. They are used only to see whether
          an invite came from the inviter&apos;s own device, and are deleted
          with your account.
        </li>
        <li>
          Usage statistics, on the website and in the Windows, Mac and phone
          apps: which screens are opened, how long the app is in use, which
          buttons are used, when something breaks and how long it takes to open.
          They use a random id kept on your device, never anything about who you
          are, and they never include what you type, say, upload or see. You can
          turn them off in Settings, under Privacy: that stops them on every
          device and deletes what was collected. A browser set to Do Not Track
          or Global Privacy Control sends none. Kept for 90 days.
        </li>
      </ul>
      <h2 className="text-lg font-semibold">What is not stored</h2>
      <p>
        Audio. It is relayed for transcription and discarded. Logs hold ids and
        timings only.
      </p>
      <h2 className="text-lg font-semibold">Who else sees it</h2>
      <p>
        Audio and text are sent to OpenAI to transcribe speech, search the web,
        write briefs and outlines, and score answers. Your content is not used
        by this app to train models.
      </p>
      <h2 className="text-lg font-semibold">Deleting your data</h2>
      <p>
        You can delete a session, a company, or your whole account from the app.
        It leaves the app at once and storage within 30 days, as backups age
        out.
      </p>
      <h2 className="text-lg font-semibold">Your partner</h2>
      <p>
        Your partner&apos;s speech is transcribed during the call. Tell them, as
        you agreed to, and delete the session if they ask you to.
      </p>
    </Shell>
  );
}
