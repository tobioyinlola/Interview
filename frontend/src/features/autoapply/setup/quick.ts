export type Quick = { field: string; question: string; placeholder: string };

/** What nearly every form asks and only the person can say: needed before Auto-Apply starts. The
 *  server decides which are still missing (the CV and the search already answer some). */
export const BASICS: Quick[] = [
  {
    field: "phone",
    question: "What is your phone number?",
    placeholder: "e.g. +234 800 000 0000",
  },
  {
    field: "location",
    question: "Which city and country do you live in?",
    placeholder: "e.g. Lagos, Nigeria",
  },
  {
    field: "linkedin",
    question: "What is your LinkedIn link?",
    placeholder: "Paste the link, or type None",
  },
  {
    field: "work_countries",
    question: "Which countries can you work in without a visa?",
    placeholder: "e.g. Nigeria, Ghana",
  },
  {
    field: "notice_period",
    question: "What is your notice period?",
    placeholder: "e.g. Two weeks",
  },
  {
    field: "salary_expectation",
    question: "What are your salary expectations?",
    placeholder: "e.g. 90,000 USD a year",
  },
];

/** The questions every employer asks, for the website and the phone app. */
export const QUICK: Quick[] = [
  ...BASICS,
  {
    field: "work_authorization",
    question: "Do you have the right to work where you are applying?",
    placeholder: "e.g. Yes, citizen",
  },
  {
    field: "sponsorship",
    question: "Will you now or in the future need visa sponsorship?",
    placeholder: "e.g. No",
  },
  {
    field: "citizenship",
    question: "What is your citizenship (and any permanent residency)?",
    placeholder: "e.g. Nigerian citizen, no US permanent residency",
  },
  {
    field: "security_clearance",
    question: "Do you hold a security clearance?",
    placeholder: "e.g. No",
  },
  {
    field: "criminal_record",
    question: "Have you ever been convicted of a crime?",
    placeholder: "e.g. No",
  },
  {
    field: "years_experience",
    question: "How many years of experience do you have?",
    placeholder: "e.g. 6",
  },
  {
    field: "willing_to_travel",
    question: "Are you willing to travel for work?",
    placeholder: "e.g. Up to 20%",
  },
  {
    field: "relocation",
    question: "Are you willing to relocate?",
    placeholder: "e.g. Within Nigeria only",
  },
];

/** The questions to show: a phone number or a city the CV already gives is not asked for again. */
export const shown = (missing: string[], answered: string[]) =>
  QUICK.filter(
    (q) =>
      !["phone", "location", "linkedin"].includes(q.field) ||
      missing.includes(q.field) ||
      answered.includes(q.field),
  );

/** The basics with no answer yet, neither on file nor typed here. */
export const stillMissing = (
  missing: string[],
  typed: Record<string, string | undefined>,
) => missing.filter((f) => !typed[f]?.trim());

export const BASICS_FIRST =
  "Answer the questions marked Needed. Most forms ask them.";
