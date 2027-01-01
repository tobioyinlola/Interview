import { Link } from "react-router-dom";

import { askAboutCookies, useCookieChoice } from "../../analytics/consent";
import { isNativeApp } from "../../app/native";
import { type Group, Table } from "./parts";

const HEAD = ["Name", "What it does", "How long"];

function YourAnswer() {
  const choice = useCookieChoice();
  if (isNativeApp())
    return (
      <p>
        In the app, use the switch for usage statistics in Settings, under
        Privacy.
      </p>
    );
  return (
    <>
      <p role="status">
        {choice === "all"
          ? "You accepted optional cookies in this browser."
          : choice === "needed"
            ? "You declined optional cookies in this browser."
            : "You have not answered yet, so optional cookies are off."}
      </p>
      <button type="button" className="btn-primary" onClick={askAboutCookies}>
        Change my choice
      </button>
      <p>
        We ask again after 12 months, or if we add something new. Saying no
        removes the optional ones already in this browser.
      </p>
    </>
  );
}

export const COOKIES: Group[] = [
  [
    "Cookies",
    [
      [
        "what",
        "What cookies are",
        <p>
          Cookies are small notes a website leaves in your browser. We also use
          your browser&apos;s own storage, which works in a similar way. This
          page calls both &ldquo;cookies&rdquo;. All of them are ours: no other
          company sets cookies on RoleQuiver.
        </p>,
      ],
      ["choice", "Your choice", <YourAnswer key="choice" />],
      [
        "needed",
        "Cookies we need",
        <>
          <p>
            RoleQuiver cannot work properly or safely without these, so they do
            not depend on your answer.
          </p>
          <Table
            about="Cookies the service needs"
            head={HEAD}
            rows={[
              ["session", "Keeps you signed in.", "Up to 30 days"],
              [
                "device_id",
                "A random number set when you sign up or sign in. It helps us stop fake accounts and invites.",
                "2 years",
              ],
              [
                "oauth_state, aa_mailbox_state, aa_mailbox_back",
                "Protect you while you connect your email.",
                "Up to 30 minutes",
              ],
              ["im-cookie-choice", "Remembers your answer here.", "12 months"],
              [
                "meet-practice-invite",
                "The invite code from a friend's link, for the sign-up form.",
                "Until you clear it",
              ],
              [
                "im-hunt",
                "The job and country you tried on the home page, to fill in sign-up for you.",
                "Until you finish signing up or clear it",
              ],
              [
                "im-last-person, im-last-active",
                "Your name and email on the sign-in page, and signing you out when you are away.",
                "Until you clear it",
              ],
              [
                "Small settings",
                "What you chose, such as a menu you folded, a message you closed or private screens.",
                "Until you clear it",
              ],
            ]}
          />
        </>,
      ],
      [
        "optional",
        "Optional cookies",
        <>
          <p>Used on the website only if you accept.</p>
          <Table
            about="Optional cookies"
            head={HEAD}
            rows={[
              [
                "im-analytics-device",
                "A random number, so a returning browser is counted once. It says nothing about who you are until you sign in.",
                "Until you say no or clear it",
              ],
              [
                "im-analytics-session",
                "A random number for one visit.",
                "Ends after 30 quiet minutes",
              ],
              [
                "im-analytics-queue",
                "Counts waiting to be sent.",
                "Up to 1 day",
              ],
              [
                "meet-practice-utm",
                "Which post or campaign brought you here. It is sent with your sign-up.",
                "Until you say no or clear it",
              ],
            ]}
          />
          <p>
            The counts go to our own servers and are kept for 90 days. They
            never include what you type, say, upload or see.
          </p>
        </>,
      ],
      [
        "never",
        "What we never use",
        <p>
          No advertising cookies, no social media trackers, and nothing that
          follows you to other websites.
        </p>,
      ],
      [
        "browser",
        "Your browser's settings",
        <p>
          You can delete or block cookies in your browser. Without the ones we
          need, you cannot stay signed in. If your browser sends Do Not Track or
          Global Privacy Control, optional cookies stay off and we do not ask.
        </p>,
      ],
      [
        "contact",
        "More",
        <p>
          How we handle your information is in the{" "}
          <Link to="/privacy">Privacy Policy</Link>. Questions?{" "}
          <Link to="/contact">Write to us</Link>.
        </p>,
      ],
    ],
  ],
];
