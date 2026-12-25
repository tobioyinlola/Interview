import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { SitePage } from "../site/Site";

/** Change this whenever the wording below changes. */
const UPDATED = "25 December 2026";

type Section = [id: string, title: string, body: ReactNode];

/** A long page to read: what matters first, a list to jump around with, then the whole text. */
function Legal({
  title,
  about,
  short,
  sections,
}: {
  title: string;
  about: string;
  short: string[];
  sections: Section[];
}) {
  const jump = (
    <ol className="text-sm text-muted">
      {sections.map(([id, name]) => (
        <li key={id}>
          <a
            href={`#${id}`}
            className="flex min-h-[44px] items-center hover:text-ink lg:min-h-0 lg:py-1.5"
          >
            {name}
          </a>
        </li>
      ))}
    </ol>
  );
  return (
    <SitePage title={title} about={about}>
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pt-16 lg:pb-24">
        <h1 className="max-w-3xl text-[2.6rem] font-semibold leading-none tracking-[-0.045em] sm:text-7xl">
          {title}
        </h1>
        <p className="mt-5 text-muted">Last updated {UPDATED}</p>
        <section aria-labelledby="short-h" className="mt-10 max-w-3xl">
          <h2 id="short-h" className="text-lg font-semibold">
            In short
          </h2>
          <ul className="mt-3 space-y-3 text-xl leading-snug tracking-tight sm:text-2xl">
            {short.map((s) => (
              <li key={s} className="flex gap-4">
                <span
                  aria-hidden="true"
                  className="mt-[0.45em] h-2.5 w-2.5 shrink-0 rounded-[0.2rem] bg-accent"
                />
                {s}
              </li>
            ))}
          </ul>
        </section>
        <div className="mt-14 grid gap-10 border-t border-line-strong pt-10 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-16">
          <nav aria-label="On this page" className="hidden lg:block">
            <div className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto">
              {jump}
            </div>
          </nav>
          <details className="group border-b border-line-strong pb-4 lg:hidden">
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between font-semibold [&::-webkit-details-marker]:hidden">
              On this page
              <span
                aria-hidden="true"
                className="text-2xl font-normal transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <nav aria-label="On this page, short list">{jump}</nav>
          </details>
          <div className="max-w-2xl space-y-12">
            {sections.map(([id, name, body]) => (
              <section
                key={id}
                id={id}
                aria-labelledby={`${id}-h`}
                className="scroll-mt-24"
              >
                <h2
                  id={`${id}-h`}
                  className="text-2xl font-semibold tracking-tight"
                >
                  {name}
                </h2>
                <div className="mt-3 space-y-3 leading-relaxed text-ink/90 [&_a]:text-ink [&_a]:underline [&_li]:pl-1 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
                  {body}
                </div>
              </section>
            ))}
          </div>
        </div>
      </main>
    </SitePage>
  );
}

const TERMS: Section[] = [
  [
    "agreement",
    "Your agreement with us",
    <>
      <p>
        These terms are the agreement between you and RoleQuiver
        (&ldquo;we&rdquo;) for the website, the phone apps and the computer
        apps. By creating an account you accept them. If you do not agree,
        please do not use RoleQuiver.
      </p>
      <p>You must be 18 or older.</p>
    </>,
  ],
  [
    "account",
    "Your account",
    <ul>
      <li>One person, one account. Keep your details true and up to date.</li>
      <li>
        Keep your password to yourself. Tell us at once if you think someone
        else has used your account.
      </li>
      <li>You are responsible for what is done from your account.</li>
    </ul>,
  ],
  [
    "applying",
    "Applying to jobs for you",
    <>
      <p>
        When you switch on Auto-Apply, you allow us to look for jobs, fill in
        application forms and send applications in your name, within the choices
        you set. You can pause or stop it at any time. An application that has
        already gone out cannot be called back.
      </p>
      <ul>
        <li>
          Employers receive the CV you uploaded and the answers you gave.
          Everything in them must be true. Check them before you start.
        </li>
        <li>
          Statements about your right to work, visas, security clearance or a
          criminal record come only from you.
        </li>
        <li>
          If a form asks something we cannot answer from what you told us, the
          application waits for you.
        </li>
        <li>
          Jobs come from public listings and employers&apos; own pages. We do
          not check employers, and we do not control what a listing says. Never
          pay anyone for a job.
        </li>
        <li>
          Employers decide. We cannot promise replies, interviews or a job.
        </li>
      </ul>
    </>,
  ],
  [
    "founders",
    "Writing to founders and startups",
    <>
      <p>
        Messages are written from your CV and go out from your own email. Read
        each one and make sure it is true. Messages you set to go out by
        themselves are sent within the limits you choose.
      </p>
      <p>
        Do not use RoleQuiver to send spam, and stop when someone asks you to.
        We may limit or stop sending to protect the people who receive it.
      </p>
    </>,
  ],
  [
    "interviews",
    "Interview help",
    <>
      <p>Interview help is for:</p>
      <ul>
        <li>
          mock interviews with a friend, mentor or peer who knows the assistant
          is on; and
        </li>
        <li>
          an interview where the interviewer or organisation has allowed the
          assistant.
        </li>
      </ul>
      <p>
        In any other interview, live answers must stay off. Do not use them in
        an exam, a test or an interview where help is not allowed.
      </p>
      <p>
        You must tell everyone on the call that the assistant listens and turns
        speech into text, and get their agreement. Rules on recording and
        transcribing calls differ by country and state. You are responsible for
        following the law where you and they are.
      </p>
      <p>
        Our phone and computer apps keep their own windows out of screen
        recordings and screen sharing. The people you talk to may not be able to
        see that the assistant is on, so telling them is up to you.
      </p>
      <p>
        Suggested answers can be wrong or incomplete. Check facts before you
        rely on them, and never claim experience you do not have.
      </p>
    </>,
  ],
  [
    "research",
    "Company research",
    <p>
      Research covers companies, not people. It reads only public pages,
      respects their rules for automated visitors, and never signs in anywhere.
      Do not add links to personal profiles.
    </p>,
  ],
  [
    "paying",
    "Credits and payment",
    <ul>
      <li>
        Auto-Apply is free for up to 3 applications a day. After that each
        application uses 1 credit, up to 20 applications a day in total.
      </li>
      <li>
        Credits are bought in advance, in packs, at the price shown when you
        pay. Nothing renews by itself.
      </li>
      <li>
        A credit is set aside when an application starts and comes back if
        nothing was sent. If we cannot confirm whether one went through, the
        credit stays used unless you tell us it did not.
      </li>
      <li>
        Credits do not expire. They can only be used on Auto-Apply, cannot be
        moved to another person or turned into money, and are lost if you delete
        your account.
      </li>
      <li>
        If a payment went wrong, <Link to="/contact">contact us</Link>. Nothing
        here takes away a right to a refund that the law gives you.
      </li>
    </ul>,
  ],
  [
    "invites",
    "Inviting friends",
    <p>
      When five friends sign up with your code, confirm their email and switch
      on Auto-Apply, you earn 50 free credits. Second accounts of your own, or
      accounts made only to collect rewards, do not count, and we may take back
      credits earned that way.
    </p>,
  ],
  [
    "fair-use",
    "Fair use",
    <>
      <p>Please do not:</p>
      <ul>
        <li>lie about who you are, or apply as someone else;</li>
        <li>break the law or another person&apos;s rights;</li>
        <li>
          try to get into other accounts, overload the service or get around its
          limits;
        </li>
        <li>copy, resell or take apart RoleQuiver.</li>
      </ul>
    </>,
  ],
  [
    "yours",
    "What is yours and what is ours",
    <p>
      Your CV, answers and messages stay yours. You let us use them only to run
      RoleQuiver for you. The name, logo, design and software of RoleQuiver are
      ours.
    </p>,
  ],
  [
    "ending",
    "Stopping",
    <p>
      You can delete your account at any time in Settings. We may pause or close
      an account that breaks these terms or puts others at risk. Unless it is
      urgent or the law stops us, we will tell you why first.
    </p>,
  ],
  [
    "responsibility",
    "Our responsibility to you",
    <>
      <p>
        We work to keep RoleQuiver running and correct, but we cannot promise it
        will always be available or free of mistakes. As far as the law allows,
        we are not responsible for employers&apos; decisions, for what other
        websites and services do, or for losses we could not reasonably have
        expected.
      </p>
      <p>
        Nothing in these terms limits a responsibility that the law does not
        allow us to limit, or your rights as a consumer where you live.
      </p>
    </>,
  ],
  [
    "changes",
    "Changes",
    <p>
      We may update these terms as RoleQuiver changes. The date at the top shows
      when. If a change matters to you, we will tell you in the app or by email
      before it applies.
    </p>,
  ],
  [
    "contact",
    "Contact",
    <p>
      Questions about these terms? <Link to="/contact">Write to us</Link>. How
      we handle your information is in the <Link to="/privacy">Privacy</Link>{" "}
      page.
    </p>,
  ],
];

export function TermsPage() {
  return (
    <Legal
      title="Terms and Conditions"
      about="The agreement between you and RoleQuiver, in plain words."
      short={[
        "Tell the truth in your CV and answers. Employers receive them as they are.",
        "Use interview help only when everyone on the call knows about it.",
        "Nothing renews by itself. Stop whenever you like.",
      ]}
      sections={TERMS}
    />
  );
}

const PRIVACY: Section[] = [
  [
    "keep",
    "What we keep",
    <ul>
      <li>
        <strong>Your account:</strong> your email address and name, and your
        phone number, location, job title and LinkedIn address if you add them.
        Your password is kept only in a scrambled form we cannot read.
      </li>
      <li>
        <strong>Your CV:</strong> the file you upload, because it is what
        employers receive, and the text we read from it.
      </li>
      <li>
        <strong>Your job search:</strong> what you are looking for, the answers
        you give for application forms, the jobs we found, and what was sent,
        when and to whom. Answers can include your right to work or other
        details an employer asks for, if you give them.
      </li>
      <li>
        <strong>Messages:</strong> the notes written to founders and startups,
        and what you write to our team.
      </li>
      <li>
        <strong>Interviews:</strong> the text of your sessions, the answers
        suggested, your scores, and when you agreed that your partner knows the
        assistant is on.
      </li>
      <li>
        <strong>Companies:</strong> the ones you add, the public pages used and
        the brief.
      </li>
      <li>
        <strong>Credits and payments:</strong> what you bought and used. Card
        details go to the payment company, never to us.
      </li>
      <li>
        <strong>Usage statistics:</strong> which screens are opened, for how
        long, which buttons are used and what breaks. They never include what
        you type, say, upload or see. You can turn them off in Settings, under
        Privacy, which also deletes what was collected. A browser set to Do Not
        Track or Global Privacy Control sends none.
      </li>
      <li>
        <strong>Checks against fake accounts:</strong> codes made from your
        email, phone number, CV, LinkedIn address, device and network address.
        The codes cannot be read back. They are used only to see whether an
        invite is real.
      </li>
    </ul>,
  ],
  [
    "not-kept",
    "What we do not keep",
    <ul>
      <li>
        <strong>Audio.</strong> It is passed on to be turned into text and then
        discarded.
      </li>
      <li>
        <strong>Your emails.</strong> If you connect your email, we read replies
        to your applications to sort them. We keep who wrote, the subject, the
        time, any interview link, and what kind of reply it was. We do not keep
        the message itself.
      </li>
    </ul>,
  ],
  [
    "why",
    "Why we use it",
    <>
      <p>
        To do what you ask: find jobs, apply, write messages and help you
        practise. To keep accounts safe and stop cheating. To answer you. To see
        what works and fix what does not.
      </p>
      <p>
        We do not sell your information or show you other companies&apos;
        adverts, and we do not use your content to train models.
      </p>
    </>,
  ],
  [
    "who",
    "Who else receives it",
    <>
      <p>Only those needed for the job, and only what they need:</p>
      <ul>
        <li>
          <strong>Employers</strong> and the application systems they use, when
          we apply for you. <strong>Founders and startups</strong>, when you
          write to them. What they do with it is up to their own privacy rules.
        </li>
        <li>
          <strong>OpenAI</strong>, to read CVs, answer form questions, write
          messages and briefs, turn speech into text and score answers.
        </li>
        <li>
          <strong>Deepgram</strong>, which may also turn speech into text.
        </li>
        <li>
          <strong>Google</strong>, if you sign in with Google or connect Gmail.
        </li>
        <li>
          <strong>Resend</strong>, to deliver our emails.
        </li>
        <li>
          <strong>Paystack</strong>, if you buy credits.
        </li>
        <li>
          <strong>Railway</strong>, where RoleQuiver runs and its data is
          stored.
        </li>
        <li>
          <strong>GitHub</strong>, if you download one of our apps. It sees that
          your device asked for the file.
        </li>
        <li>The authorities, if the law requires it.</li>
      </ul>
      <p>
        Some of them handle information in other countries, such as the United
        States.
      </p>
    </>,
  ],
  [
    "gmail",
    "If you connect your email",
    <>
      <p>
        We use your mailbox only to send the emails you asked for and to find
        replies to them. The key or app password for it is encrypted. Disconnect
        at any time in the app and it is deleted.
      </p>
      <p>
        RoleQuiver&apos;s use of information received from Google APIs follows
        the{" "}
        <a
          href="https://developers.google.com/terms/api-services-user-data-policy"
          rel="noopener noreferrer"
        >
          Google API Services User Data Policy
        </a>
        , including its Limited Use requirements. It is never used for
        advertising or sold.
      </p>
    </>,
  ],
  [
    "how-long",
    "How long we keep it",
    <ul>
      <li>
        Your account and what is in it: until you delete it. Then it leaves the
        app at once, and our backups within 30 days.
      </li>
      <li>Usage statistics: 90 days.</li>
      <li>The log of what happened in the service: 180 days.</li>
      <li>
        Messages from the contact page, if you have no account: one year after
        the last one.
      </li>
    </ul>,
  ],
  [
    "cookies",
    "Cookies",
    <p>
      We use one cookie to keep you signed in and one with a random number that
      helps us spot fake invites. Your browser also remembers small choices,
      like a menu you closed, and a random number for usage statistics. There
      are no advertising cookies.
    </p>,
  ],
  [
    "choices",
    "Your choices",
    <>
      <ul>
        <li>See and correct your details in Settings.</li>
        <li>
          Delete an interview, a company, your CV or your whole account in the
          app.
        </li>
        <li>Turn usage statistics off in Settings.</li>
        <li>
          Ask us for a copy of your information, or ask us to stop using some of
          it. <Link to="/contact">Write to us</Link>.
        </li>
      </ul>
      <p>
        You can also complain to the data protection authority where you live.
      </p>
    </>,
  ],
  [
    "others",
    "People you practise with",
    <p>
      What your partner says is turned into text during the call. Tell them
      first, and delete the session if they ask you to.
    </p>,
  ],
  [
    "safety",
    "Keeping it safe",
    <p>
      Everything travels over an encrypted connection. Our phone and computer
      apps keep their windows out of screen recordings and screen sharing. No
      service can promise perfect safety. If something goes wrong that affects
      you, we will tell you.
    </p>,
  ],
  ["age", "Age", <p>RoleQuiver is for people aged 18 and over.</p>],
  [
    "changes",
    "Changes",
    <p>
      If this page changes, so does the date at the top. If a change matters to
      you, we will tell you in the app or by email.
    </p>,
  ],
  [
    "contact",
    "Contact",
    <p>
      Questions about your information? <Link to="/contact">Write to us</Link>.
    </p>,
  ],
];

export function PrivacyPage() {
  return (
    <Legal
      title="Privacy"
      about="What RoleQuiver keeps about you, who receives it and how to delete it."
      short={[
        "We use your information to find and apply to jobs for you. We never sell it.",
        "Audio is not kept, and neither are the emails we read.",
        "Delete your account and everything in it goes too.",
      ]}
      sections={PRIVACY}
    />
  );
}
