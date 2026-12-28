import { Link } from "react-router-dom";

import type { Group } from "./parts";

const contact = <Link to="/contact">contact us</Link>;

export const TERMS: Group[] = [
  [
    "The basics",
    [
      [
        "agreement",
        "Your agreement with us",
        <>
          <p>
            These terms are the agreement between you and RoleQuiver
            (&ldquo;RoleQuiver&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;). They
            cover the website, the phone apps, the computer apps and everything
            you do with them (together, &ldquo;the service&rdquo;).
          </p>
          <p>
            By creating an account or using the service you accept these terms.
            If you do not agree, please do not use it.
          </p>
          <p>
            Our <Link to="/privacy">Privacy Policy</Link> explains how we handle
            your information, and our <Link to="/cookies">Cookie policy</Link>{" "}
            what is stored in your browser.
          </p>
        </>,
      ],
      [
        "words",
        "What some words mean",
        <ul>
          <li>
            <strong>Auto-Apply:</strong> the part of the service that looks for
            jobs and sends applications for you.
          </li>
          <li>
            <strong>Application:</strong> your CV, answers and any cover note,
            sent to an employer through a form or by email.
          </li>
          <li>
            <strong>Outreach:</strong> messages to founders and startups, sent
            from your own email.
          </li>
          <li>
            <strong>Credit:</strong> what pays for one application beyond the
            free ones.
          </li>
          <li>
            <strong>Your content:</strong> what you upload, type, say or
            connect, such as your CV, answers and messages.
          </li>
          <li>
            <strong>Suggestions:</strong> anything our software writes or works
            out for you, such as answers, cover notes, messages, briefs and
            scores.
          </li>
        </ul>,
      ],
      [
        "who-can",
        "Who can use RoleQuiver",
        <ul>
          <li>You must be 18 or older.</li>
          <li>
            You must be able to enter into an agreement where you live, and not
            be barred from the service by law.
          </li>
          <li>
            RoleQuiver is for your own job search. Using it for other people, or
            as part of a recruiting business, needs our written agreement first.
          </li>
        </ul>,
      ],
      [
        "account",
        "Your account",
        <ul>
          <li>
            One person, one account. Keep your details true and up to date.
          </li>
          <li>
            Keep your password and emailed links to yourself, and use an email
            address only you can open.
          </li>
          <li>
            Tell us at once if you think someone else has used your account.
          </li>
          <li>
            You are responsible for what is done from your account, unless it
            happened because we failed to protect it.
          </li>
          <li>You may not sell, lend or hand over your account.</li>
        </ul>,
      ],
      [
        "not-an-agency",
        "What RoleQuiver is not",
        <p>
          We are a tool you use for your own job search. We are not an employer,
          a recruiter or an employment agency, and we do not act for employers.
          We do not give legal, immigration, tax or career advice.
        </p>,
      ],
    ],
  ],
  [
    "Using the service",
    [
      [
        "applying",
        "Applying to jobs for you",
        <>
          <p>
            When you switch on Auto-Apply, you allow us to look for jobs, fill
            in application forms and send applications in your name, within the
            choices you set. This includes accepting, for you, the ordinary
            statements a form needs in order to be sent, such as consent to
            process the application.
          </p>
          <p>
            You can pause or stop at any time. An application that has already
            gone out cannot be called back.
          </p>
          <ul>
            <li>
              Employers receive the CV you uploaded and the answers you gave.
              Everything in them must be true. Check them before you start.
            </li>
            <li>
              Statements about your right to work, visas, security clearance or
              a criminal record come only from you.
            </li>
            <li>
              Voluntary questions about things like gender, ethnicity,
              disability or veteran status are answered with &ldquo;prefer not
              to say&rdquo; where the form allows it, unless you gave an answer.
            </li>
            <li>
              If a form asks something we cannot answer from what you told us,
              we skip that job and tell you why.
            </li>
            <li>
              Some sites do not allow applications to be filled in by software.
              We do not get around their checks. Those jobs are left for you to
              apply to yourself.
            </li>
          </ul>
        </>,
      ],
      [
        "jobs",
        "Jobs and employers",
        <>
          <p>
            Jobs come from public listings and employers&apos; own pages. We do
            not write them, we do not check employers, and a listing can be
            wrong, out of date or already filled.
          </p>
          <ul>
            <li>
              Never pay anyone for a job, and be careful with requests for bank
              details or identity documents.
            </li>
            <li>
              If a listing looks false or unsafe, {contact} so we can look at
              it.
            </li>
            <li>
              Employers decide. We cannot promise replies, interviews or a job.
            </li>
            <li>
              Anything you agree with an employer is between you and them.
            </li>
          </ul>
        </>,
      ],
      [
        "founders",
        "Writing to founders and startups",
        <>
          <p>
            Outreach is written from your CV and goes out from your own email,
            in your name. You are the sender. Read each message and make sure it
            is true. Messages you set to go out by themselves are sent within
            the limits you choose.
          </p>
          <ul>
            <li>
              Follow the rules on unasked-for email where you and the other
              person are.
            </li>
            <li>
              Do not send spam, and do not write again to someone who asked you
              to stop. When a reply asks to stop, we block that address for you.
            </li>
            <li>
              Do not use contact details from RoleQuiver for anything except
              your own job search, and do not copy or pass on lists of them.
            </li>
            <li>
              We may limit, slow or stop sending to protect the people who
              receive it and your own email account.
            </li>
            <li>Access may be by request, and we may say no.</li>
          </ul>
        </>,
      ],
      [
        "connected",
        "Connecting your email",
        <>
          <p>
            You can connect Gmail or another mailbox so applications and
            outreach go out from your address and replies are sorted. Connect
            only a mailbox that is yours, or that you are allowed to use this
            way.
          </p>
          <p>
            Your email provider has its own rules and sending limits. If it
            limits or closes your mailbox, that is between you and them. You can
            disconnect at any time.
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
              mock interviews with a friend, mentor or peer who knows the
              assistant is on; and
            </li>
            <li>
              an interview where the interviewer or organisation has allowed the
              assistant.
            </li>
          </ul>
          <p>
            In any other interview, live answers must stay off. Do not use them
            in an exam, a test or an interview where help is not allowed.
          </p>
          <p>
            You must tell everyone on the call that the assistant listens and
            turns speech into text, and get their agreement. Rules on recording
            and transcribing calls differ by country and state. You are
            responsible for following the law where you and they are.
          </p>
          <p>
            Our phone and computer apps keep their own windows out of screen
            recordings and screen sharing. The people you talk to may not be
            able to see that the assistant is on, so telling them is up to you.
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
          respects their rules for automated visitors, and never signs in
          anywhere. Do not add links to personal profiles.
        </p>,
      ],
      [
        "suggestions",
        "What our software writes",
        <>
          <p>
            Suggestions are made by artificial intelligence. They can be wrong,
            incomplete or out of date, and other people may get similar ones.
          </p>
          <ul>
            <li>
              Read them before you rely on them. What goes out in your name is
              yours to stand behind.
            </li>
            <li>
              Fit scores and interview scores are estimates to help you. They
              are not a judgement of you, and employers do not see them.
            </li>
            <li>
              As between you and us, you may use the suggestions made for you
              freely in your own job search.
            </li>
          </ul>
        </>,
      ],
      [
        "apps",
        "Our apps",
        <>
          <p>
            We give you a personal, non-transferable permission to install and
            use our apps for your own job search, for as long as you follow
            these terms.
          </p>
          <ul>
            <li>
              Download them only from RoleQuiver or an app store we link to.
            </li>
            <li>
              Apps may update themselves. An old version may stop working.
            </li>
            <li>
              You need your own device and internet connection, and your network
              may charge you for data.
            </li>
            <li>
              If you got an app from an app store, that store&apos;s terms apply
              too. The store is not responsible for the app or for supporting
              it.
            </li>
          </ul>
        </>,
      ],
      [
        "fair-use",
        "Fair use",
        <>
          <p>Please do not:</p>
          <ul>
            <li>lie about who you are, or apply as someone else;</li>
            <li>
              break the law or another person&apos;s rights, or upload something
              you have no right to use;
            </li>
            <li>
              harass, threaten or mislead anyone, or send harmful software;
            </li>
            <li>
              try to get into other accounts, overload the service, test its
              security without our permission or get around its limits;
            </li>
            <li>
              use bots or scripts to take data out of the service, or build a
              competing product from it;
            </li>
            <li>
              copy, resell or take apart RoleQuiver, except where the law says
              you may.
            </li>
          </ul>
          <p>
            Daily limits are there to keep applications useful and the service
            fair. We may change them, and we may slow down use that harms
            others.
          </p>
        </>,
      ],
    ],
  ],
  [
    "Money",
    [
      [
        "paying",
        "Free use and credits",
        <ul>
          <li>
            Auto-Apply is free for up to 3 applications a day. Any other
            application uses 1 credit, up to 20 applications a day in total.
            Questions a form asks for the first time may wait until the next
            day.
          </li>
          <li>
            Interviews are switched on for your account when you ask and we
            agree. Each one can last up to 45 minutes.
          </li>
          <li>
            Your first interview with live answers is free. An interview in
            which nothing was heard or answered does not count.
          </li>
          <li>
            A credit is set aside when an application starts and comes back if
            nothing was sent. If we cannot confirm whether one went through, the
            credit stays used unless you tell us it did not.
          </li>
          <li>
            Credits do not expire. They can only be used on Auto-Apply, cannot
            be moved to another person or turned into money, and are lost if you
            delete your account.
          </li>
          <li>
            A credit pays for sending an application, not for a reply, an
            interview or a job.
          </li>
        </ul>,
      ],
      [
        "payment",
        "Prices and payment",
        <ul>
          <li>
            Credits are bought in advance, in packs, at the price and in the
            currency shown when you pay. Nothing renews by itself.
          </li>
          <li>
            Payments are handled by Paystack under its own terms. Credits are
            added once it confirms the payment.
          </li>
          <li>
            Your bank may add its own charges, for example for another currency.
          </li>
          <li>
            We may change prices or packs. Credits you already have are not
            affected.
          </li>
          <li>
            Use only a payment method you are allowed to use. If a payment is
            reversed or was fraudulent, we may take back the credits it bought.
          </li>
        </ul>,
      ],
      [
        "refunds",
        "Refunds",
        <>
          <p>
            If you were charged twice, charged the wrong amount or did not get
            your credits, {contact} with the date and amount and we will put it
            right.
          </p>
          <p>
            In other cases, credits you have bought are not refunded unless the
            law gives you that right. In some countries you can change your mind
            within a set time after buying online. Nothing here takes that, or
            any other right to a refund, away from you.
          </p>
        </>,
      ],
      [
        "invites",
        "Inviting friends",
        <p>
          When five friends sign up with your code, confirm their email and
          switch on Auto-Apply, you earn 50 free credits. Invite only people you
          know. Second accounts of your own, or accounts made only to collect
          rewards, do not count, and we may take back credits earned that way.
          We may change or end this offer, but not rewards you have already
          earned fairly.
        </p>,
      ],
    ],
  ],
  [
    "Rights and responsibility",
    [
      [
        "yours",
        "Your content",
        <>
          <p>
            Your CV, answers and messages stay yours. You allow us to store,
            copy, change the format of and send them only as needed to run the
            service for you, for as long as you keep them in it.
          </p>
          <p>
            You confirm that you have the right to use what you upload, and that
            it is true. We may remove content that breaks these terms or the
            law.
          </p>
          <p>
            If you send us an idea or a suggestion, we may use it without owing
            you anything. We publish a review from you only if you agree to it.
          </p>
        </>,
      ],
      [
        "ours",
        "What is ours",
        <p>
          The name, logo, design, text and software of RoleQuiver belong to us
          or to those who let us use them. These terms do not give you any right
          to them beyond using the service. Other names and logos belong to
          their owners, and showing them does not mean they work with us.
        </p>,
      ],
      [
        "others",
        "Other companies' services",
        <p>
          The service works with others, such as job boards, employers&apos;
          application systems, email providers and Paystack. They have their own
          terms and privacy rules. We do not control them, and a feature may
          change or stop if they do.
        </p>,
      ],
      [
        "changes-service",
        "Keeping the service running",
        <p>
          We work to keep RoleQuiver running and correct, but we cannot promise
          it will always be available, free of mistakes or right for every
          purpose. We may add, change or remove features, and pause the service
          for repairs. If we remove something you paid for that still has value,
          we will offer a fair way to put that right.
        </p>,
      ],
      [
        "responsibility",
        "Our responsibility to you",
        <>
          <p>As far as the law allows, we are not responsible for:</p>
          <ul>
            <li>employers&apos; decisions, or a job you did not get;</li>
            <li>
              mistakes in your content, or in suggestions you did not check;
            </li>
            <li>what other websites, services and people do;</li>
            <li>
              losses that neither of us could reasonably have expected, or lost
              income, profit or opportunity;
            </li>
            <li>events beyond our reasonable control.</li>
          </ul>
          <p>
            Where we are responsible, the most we will pay in total is the
            amount you paid us in the 12 months before the problem, or 50 US
            dollars, whichever is higher.
          </p>
          <p>
            Nothing in these terms limits a responsibility that the law does not
            allow us to limit, such as for fraud, or for death or injury caused
            by carelessness. Nor does it limit your rights as a consumer where
            you live.
          </p>
        </>,
      ],
      [
        "your-responsibility",
        "Your responsibility to us",
        <p>
          If someone makes a claim against us because you broke these terms, the
          law or their rights, for example by sending false information, sending
          spam or transcribing a call without agreement, you will cover the
          reasonable costs that follow, as far as the law allows. We will tell
          you about the claim and give you a fair chance to respond.
        </p>,
      ],
    ],
  ],
  [
    "Ending and the rest",
    [
      [
        "ending",
        "Stopping",
        <>
          <p>
            You can delete your account at any time in Settings, for any reason.
            This stops Auto-Apply and removes your content as described in the{" "}
            <Link to="/privacy#how-long">Privacy Policy</Link>. Applications and
            messages already sent stay with those who received them.
          </p>
          <p>
            We may limit, pause or close an account that breaks these terms, is
            used for fraud or puts others at risk. Unless it is urgent or the
            law stops us, we will tell you why first and give you a chance to
            answer. If you think we got it wrong, {contact}.
          </p>
          <p>
            If we ever close the whole service, we will give you reasonable
            notice and tell you what happens to unused credits.
          </p>
          <p>
            Parts that need to last after the end do so, including what is ours,
            responsibility and disagreements.
          </p>
        </>,
      ],
      [
        "disagreements",
        "If we disagree",
        <>
          <p>
            Please {contact} first. Most problems can be solved by talking, and
            we will try to reach an answer with you within 30 days.
          </p>
          <p>
            If that does not work, either of us can go to a court that has
            authority over the matter. As a consumer you keep the protection of
            the laws of the country where you live, and you may use its courts
            and any consumer complaints body there.
          </p>
        </>,
      ],
      [
        "messages",
        "How we contact each other",
        <p>
          We send messages about your account, payments and these terms by email
          or in the app, and you agree to receive them that way. Keep your email
          address up to date. You can reach us through the{" "}
          <Link to="/contact">contact page</Link>.
        </p>,
      ],
      [
        "changes",
        "Changes to these terms",
        <p>
          We may update these terms as RoleQuiver or the law changes. The date
          at the top shows when. If a change matters to you, we will tell you in
          the app or by email before it applies. If you do not agree, you can
          stop using the service and delete your account. Using it after the
          change applies means you accept it.
        </p>,
      ],
      [
        "general",
        "General",
        <ul>
          <li>
            These terms, with the pages they link to, are the whole agreement
            between us about the service.
          </li>
          <li>
            If a court finds that one part does not apply, the rest still does.
          </li>
          <li>
            If we do not act on something at once, we can still act on it later.
          </li>
          <li>
            You may not pass this agreement to someone else. We may pass ours to
            a company that takes over the service, if your rights stay the same.
          </li>
          <li>
            No one other than you and us can enforce these terms, unless the law
            says so.
          </li>
          <li>
            If these terms are translated, the English version decides, unless
            the law where you live says otherwise.
          </li>
        </ul>,
      ],
      [
        "contact",
        "Contact",
        <p>
          Questions about these terms? <Link to="/contact">Write to us</Link>.
        </p>,
      ],
    ],
  ],
];
