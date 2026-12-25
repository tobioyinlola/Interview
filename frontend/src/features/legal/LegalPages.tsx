import { COOKIES } from "./cookies";
import { Legal } from "./parts";
import { PRIVACY } from "./privacy";
import { TERMS } from "./terms";

export const TermsPage = () => (
  <Legal
    title="Terms and Conditions"
    about="The agreement between you and RoleQuiver, in plain words."
    short={[
      "Tell the truth in your CV and answers. Employers receive them as they are.",
      "Use interview help only when everyone on the call knows about it.",
      "Nothing renews by itself. Stop whenever you like.",
    ]}
    groups={TERMS}
  />
);

export const PrivacyPage = () => (
  <Legal
    title="Privacy Policy"
    about="What RoleQuiver keeps about you, who receives it and how to delete it."
    short={[
      "We use your information to find and apply to jobs for you. We never sell it.",
      "Audio is not kept, and neither are the emails we read.",
      "Delete your account and everything in it goes too.",
    ]}
    groups={PRIVACY}
  />
);

export const CookiesPage = () => (
  <Legal
    title="Cookie policy"
    about="What RoleQuiver stores in your browser, and how to change your choice."
    short={[
      "A few cookies keep you signed in and safe.",
      "Optional ones only count what is used, and only if you say yes.",
      "No advertising cookies, ever.",
    ]}
    groups={COOKIES}
  />
);
