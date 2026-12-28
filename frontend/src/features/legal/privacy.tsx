import { Link } from "react-router-dom";

import { type Group, Table } from "./parts";

const write = <Link to="/contact">write to us</Link>;

export const PRIVACY: Group[] = [
  [
    "The basics",
    [
      [
        "about",
        "About this policy",
        <>
          <p>
            This policy covers the RoleQuiver website, phone apps and computer
            apps. RoleQuiver (&ldquo;we&rdquo;) decides how and why your
            information is used, which makes us its &ldquo;controller&rdquo; in
            the words of data protection law.
          </p>
          <p>
            It also covers people who do not have an account: visitors to the
            website, people who write to us, founders and startups our users
            write to, and people who take part in a practice interview.
          </p>
          <p>
            Employers, and other websites we link to, have their own privacy
            rules. For anything about your information, {write}.
          </p>
        </>,
      ],
    ],
  ],
  [
    "What we collect",
    [
      [
        "keep",
        "What you give us",
        <ul>
          <li>
            <strong>Your account:</strong> your email address and name, and your
            phone number, location, job title and LinkedIn address if you add
            them. Your password is kept only in a scrambled form we cannot read.
          </li>
          <li>
            <strong>Your CV:</strong> the file you upload, because it is what
            employers receive, and the text we read from it, such as your work
            history, education and skills.
          </li>
          <li>
            <strong>Your job search:</strong> what you are looking for, the
            answers you give for application forms, the jobs you saved or
            passed, and what was sent, when and to whom.
          </li>
          <li>
            <strong>Messages:</strong> the notes written to founders and
            startups, and what you write to our team.
          </li>
          <li>
            <strong>Interviews:</strong> the text of your sessions, the answers
            suggested, your scores, and when you agreed that your partner knows
            the assistant is on.
          </li>
          <li>
            <strong>Companies:</strong> the ones you add, the public pages used
            and the brief.
          </li>
          <li>
            <strong>Credits and payments:</strong> what you bought and used, the
            amount, the date and a reference. Card details go to the payment
            company, never to us.
          </li>
        </ul>,
      ],
      [
        "automatic",
        "What is collected as you use it",
        <ul>
          <li>
            <strong>Usage statistics:</strong> which screens are opened, for how
            long, which buttons are used, what breaks, the kind of device, its
            language, the app version, and the country and city you use it from.
            The network we use names the place; we do not keep your network
            address with it. They never include what you type, say, upload or
            see. On the website they start only if you accept cookies. In our
            apps they may be on until you turn them off in Settings, under
            Privacy, which also deletes what was collected. A browser set to Do
            Not Track or Global Privacy Control sends none.
          </li>
          <li>
            <strong>Sharing links:</strong> if you share RoleQuiver, whether
            your link was seen on each network, and how many times other people
            opened it. We do not see your social accounts or who opened it.
          </li>
          <li>
            <strong>Visit totals:</strong> how many times each page of the
            website is opened, by country and by the site that linked to it.
            These are plain totals with nothing about you in them. A browser set
            to Do Not Track or Global Privacy Control is not counted.
          </li>
          <li>
            <strong>Checks against fake accounts:</strong> when you sign up or
            sign in, codes made from your email, phone number, CV, LinkedIn
            address, device and network address. A device code is made from
            things like screen size, language and time zone. The codes cannot be
            read back. They are used to see whether an invite is real.
          </li>
          <li>
            <strong>Service records:</strong> what happened and when, such as a
            sign-in, an application sent or an error, so we can keep the service
            safe and fix problems.
          </li>
          <li>
            <strong>Where you came from:</strong> the name of the campaign in
            the link you followed, if you accept cookies.
          </li>
        </ul>,
      ],
      [
        "from-others",
        "What we get from others",
        <ul>
          <li>
            <strong>Google</strong>, if you signed up with it before: your name,
            email address and that Google has confirmed it.
          </li>
          <li>
            <strong>Your mailbox</strong>, if you connect it: replies to your
            applications and messages.
          </li>
          <li>
            <strong>Employers and their application systems:</strong>{" "}
            confirmation that an application arrived, and their replies.
          </li>
          <li>
            <strong>Paystack:</strong> whether a payment went through.
          </li>
          <li>
            <strong>Public sources:</strong> job listings, company websites and
            startup directories.
          </li>
        </ul>,
      ],
      [
        "sensitive",
        "Sensitive information",
        <>
          <p>
            Some application forms ask about your right to work, visas, a
            criminal record, health, disability, ethnicity or similar. You do
            not have to tell us any of this. If you do, we use it only to answer
            those questions, with your agreement, and you can remove it at any
            time.
          </p>
          <p>
            We do not guess these things about you. Voluntary diversity
            questions are answered with &ldquo;prefer not to say&rdquo; where
            the form allows it, unless you gave an answer. Please leave details
            like these out of your CV if you do not want employers to see them.
          </p>
        </>,
      ],
      [
        "not-kept",
        "What we do not keep",
        <ul>
          <li>
            <strong>Audio.</strong> It is passed on to be turned into text and
            then discarded.
          </li>
          <li>
            <strong>Your emails.</strong> If you connect your email, we read
            replies to your applications to sort them. We keep who wrote, the
            subject, the time, any interview link, and what kind of reply it
            was. We do not keep the message itself.
          </li>
          <li>
            <strong>Card numbers.</strong> We never receive them.
          </li>
        </ul>,
      ],
    ],
  ],
  [
    "How we use it",
    [
      [
        "why",
        "Why we use it, and our legal reasons",
        <>
          <p>Some laws ask us to have a reason for each use. These are ours:</p>
          <Table
            about="What we use information for and the legal reason"
            head={["What for", "Legal reason"]}
            rows={[
              [
                "Running your account, finding jobs, applying, writing messages and helping you practise",
                "Our agreement with you: it is what you asked for",
              ],
              [
                "Taking payments and keeping track of credits",
                "Our agreement with you, and the law on business records",
              ],
              [
                "Reading and sending from a mailbox you connect",
                "Your agreement, which you can take back by disconnecting it",
              ],
              ["Sensitive answers you choose to give", "Your clear agreement"],
              [
                "Usage statistics and optional cookies on the website",
                "Your agreement",
              ],
              [
                "Usage statistics in our apps",
                "Our fair interest in improving them, with a switch to turn them off",
              ],
              [
                "Keeping accounts safe and stopping fake accounts and misuse",
                "Our fair interest, and yours, in a safe service",
              ],
              [
                "Helping people find and write to startups that publish a contact address",
                "Our users' fair interest in finding work, balanced with the rights of those who receive it",
              ],
              [
                "Answering you",
                "Our agreement with you, or our fair interest in replying",
              ],
              [
                "Following the law, or defending a legal claim",
                "A legal duty, or our fair interest",
              ],
            ]}
          />
          <p>
            We do not sell your information, share it for advertising or show
            you other companies&apos; adverts, and we do not use your content to
            train models.
          </p>
        </>,
      ],
      [
        "ai",
        "Artificial intelligence and automatic decisions",
        <>
          <p>
            Software reads your CV, compares jobs with what you asked for, fills
            in forms, writes drafts, sorts replies and scores practice answers.
            To do this, the parts it needs are sent to OpenAI.
          </p>
          <ul>
            <li>
              It can decide which jobs to show you, skip or apply to, within the
              choices you set. You can see why a job was skipped, change your
              choices, choose jobs yourself or stop it.
            </li>
            <li>
              It never decides whether you get a job. Employers do that, and
              some use automatic systems of their own.
            </li>
            <li>
              If a result looks wrong, {write} and a person will look at it.
            </li>
          </ul>
        </>,
      ],
      [
        "messages",
        "Emails from us",
        <p>
          We email you about your account and what you use: signing in,
          security, results that are ready, credits, rewards and answers to your
          questions. News about RoleQuiver is shown in the app, where you can
          close it. We send tips and news by email only if you say yes, when you
          sign up or in Settings. Each one has a link to stop them, and we count
          whether its button was used.
        </p>,
      ],
    ],
  ],
  [
    "Who receives it",
    [
      [
        "who",
        "Who else receives it",
        <>
          <p>Only those needed for the job, and only what they need:</p>
          <Table
            about="Who receives information and why"
            head={["Who", "Why"]}
            rows={[
              [
                "Employers and their application systems",
                "They receive your CV, contact details and answers when we apply for you.",
              ],
              [
                "Founders and startups",
                "They receive your message, name and email address when you write to them.",
              ],
              [
                "OpenAI",
                "Reads CVs, answers form questions, writes messages and briefs, turns speech into text and scores answers.",
              ],
              ["Deepgram", "May also turn speech into text."],
              [
                "Google",
                "If you connect Gmail, or signed up with Google before.",
              ],
              ["Your own email provider", "If you connect another mailbox."],
              ["Resend", "Delivers our emails."],
              ["Paystack", "Takes payments, if you buy credits."],
              ["Railway", "Where RoleQuiver runs and its data is stored."],
              [
                "Sentry",
                "If we have it switched on, receives technical details of a fault, without your content.",
              ],
              [
                "GitHub",
                "If you download one of our apps. It sees that your device asked for the file.",
              ],
              [
                "The authorities, courts and advisers",
                "If the law requires it, or to protect someone's rights or safety.",
              ],
              [
                "A new owner",
                "If RoleQuiver is sold or merged. This policy would still protect what you gave us, and we would tell you.",
              ],
            ]}
          />
          <p>
            Employers, founders and startups decide for themselves what they do
            with what they receive. Ask them directly if you want them to delete
            it.
          </p>
          <p>
            In our own team, only people who need it to run the service or help
            you can reach your information.
          </p>
        </>,
      ],
      [
        "gmail",
        "If you connect your email",
        <>
          <p>
            We use your mailbox only to send the emails you asked for and to
            find replies to them. The key or app password for it is encrypted.
            Disconnect at any time in the app and it is deleted. For Gmail you
            can also remove our access in your Google account.
          </p>
          <p>
            RoleQuiver&apos;s use of information received from Google APIs
            follows the{" "}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              rel="noopener noreferrer"
            >
              Google API Services User Data Policy
            </a>
            , including its Limited Use requirements. It is never used for
            advertising, sold, or used to train general models. People on our
            team do not read it unless you ask us to, or it is needed for
            security or the law.
          </p>
        </>,
      ],
      [
        "countries",
        "Other countries",
        <p>
          Some of the companies above handle information in other countries,
          such as the United States, where the rules may differ from yours.
          Where the law asks for extra protection, such as standard contract
          clauses, we rely on it. Employers may be anywhere you choose to apply.
        </p>,
      ],
    ],
  ],
  [
    "Keeping and protecting it",
    [
      [
        "how-long",
        "How long we keep it",
        <>
          <Table
            about="How long information is kept"
            head={["What", "How long"]}
            rows={[
              [
                "Your account and what is in it",
                "Until you delete it. Then it leaves the app at once, and our backups within 30 days.",
              ],
              ["One interview, company or CV", "Until you delete it."],
              [
                "Access to your mailbox",
                "Until you disconnect it or delete your account.",
              ],
              ["Usage statistics", "90 days, or until you turn them off."],
              ["The log of what happened in the service", "180 days."],
              [
                "Messages from the contact page, if you have no account",
                "One year after the last one.",
              ],
              [
                "Contact details startups publish",
                "While they are useful for outreach, or until we are asked to remove them.",
              ],
              [
                "Addresses that asked not to be written to",
                "For as long as needed to respect that.",
              ],
            ]}
          />
          <p>
            Paystack keeps its own payment records, as the law requires of it.
            We may keep something longer if the law or a legal claim requires
            it.
          </p>
        </>,
      ],
      [
        "safety",
        "Keeping it safe",
        <>
          <ul>
            <li>Everything travels over an encrypted connection.</li>
            <li>
              Passwords are scrambled and mailbox keys are encrypted before they
              are stored.
            </li>
            <li>
              Our team signs in separately from customers, and only those who
              need access have it.
            </li>
            <li>
              Our phone and computer apps keep their windows out of screen
              recordings and screen sharing.
            </li>
          </ul>
          <p>
            No service can promise perfect safety. If something goes wrong that
            puts you at risk, we will tell you, and the authorities where the
            law requires it, without undue delay.
          </p>
        </>,
      ],
      [
        "cookies",
        "Cookies",
        <p>
          We use a few cookies that the service needs. Optional ones, for usage
          statistics, are used on the website only if you accept them. There are
          no advertising cookies. The <Link to="/cookies">Cookie policy</Link>{" "}
          lists them all and lets you change your answer.
        </p>,
      ],
    ],
  ],
  [
    "Your rights",
    [
      [
        "choices",
        "Your rights and choices",
        <>
          <p>In the app you can, at any time:</p>
          <ul>
            <li>see and correct your details in Settings;</li>
            <li>
              delete an interview, a company, your CV or your whole account;
            </li>
            <li>disconnect your mailbox, and pause or stop Auto-Apply;</li>
            <li>turn usage statistics off.</li>
          </ul>
          <p>Depending on where you live, you can also ask us to:</p>
          <ul>
            <li>
              confirm what we hold and give you a copy, in a form you can take
              elsewhere;
            </li>
            <li>correct or delete it;</li>
            <li>limit how we use it, or stop a use you object to;</li>
            <li>
              have a person look again at something decided by software alone.
            </li>
          </ul>
          <p>
            If we rely on your agreement, you can take it back at any time. That
            does not change what happened before.
          </p>
          <h3>How to ask</h3>
          <p>
            {/* a sentence of its own, so the link reads as an instruction */}
            <Link to="/contact">Write to us</Link> from the email address on
            your account, so we know it is you. It is free, and we answer within
            30 days. If a request needs longer, we will say why. We will never
            treat you worse for asking.
          </p>
        </>,
      ],
      [
        "where",
        "Where you live",
        <>
          <h3>Nigeria</h3>
          <p>
            You have the rights given by the Nigeria Data Protection Act 2023,
            and can complain to the Nigeria Data Protection Commission.
          </p>
          <h3>European Economic Area, United Kingdom and Switzerland</h3>
          <p>
            You have the rights given by the GDPR or your local version of it,
            including the right to object to uses based on our fair interest.
            You can complain to the data protection authority where you live or
            work.
          </p>
          <h3>United States</h3>
          <p>
            Some states, such as California, give you rights to know, correct
            and delete. We do not sell personal information or share it for
            targeted advertising, and we respect Global Privacy Control.
          </p>
          <h3>Elsewhere</h3>
          <p>
            You have the rights your own law gives you, and can complain to the
            data protection authority there.
          </p>
        </>,
      ],
    ],
  ],
  [
    "People without an account",
    [
      [
        "founders",
        "Founders and startups",
        <>
          <p>
            If you run or work at a startup, we may hold your name, role, work
            email address and the page they came from. We take them from your
            company&apos;s own public pages and from startup directories. We do
            not buy or guess addresses. Our users may write to you about work,
            from their own email.
          </p>
          <p>
            To stop messages from one person, reply and say so. To be removed
            for everyone, or to see what we hold, {write}.
          </p>
        </>,
      ],
      [
        "others",
        "People you practise with",
        <p>
          What your partner says is turned into text during the call and kept
          with your session. Tell them first, and delete the session if they ask
          you to. If you were on a call and want to know more, {write}.
        </p>,
      ],
      [
        "age",
        "Children",
        <p>
          RoleQuiver is for people aged 18 and over. We do not knowingly keep
          information about children. If you think a child has given us
          something, {write} and we will delete it.
        </p>,
      ],
    ],
  ],
  [
    "Changes and contact",
    [
      [
        "changes",
        "Changes",
        <p>
          If this policy changes, so does the date at the top. If a change
          matters to you, we will tell you in the app or by email before it
          applies.
        </p>,
      ],
      [
        "contact",
        "Contact",
        <p>
          Questions, requests or complaints about your information?{" "}
          <Link to="/contact">Write to us</Link>. We would like the chance to
          put things right first, but you can go to a data protection authority
          at any time.
        </p>,
      ],
    ],
  ],
];
