import type { AADashboard } from "../../api/types";

export type Notice = {
  key: string;
  kind:
    | "interview"
    | "invite"
    | "check"
    | "question"
    | "answers"
    | "mail"
    | "pitches"
    | "support";
  title: string;
  line: string;
  id?: string; // the application a question or a check is about
};

/** What the bell counts and lists, most pressing first. The phone app reads this too
 *  (native/src/ui/Bell.tsx), so both always say the same. */
export function noticesOf(
  d: AADashboard | undefined,
  replies = 0, // answers from our own team that have not been read
  gaps?: { questions: unknown[]; unlocks: number; waiting: number },
): Notice[] {
  const out: Notice[] = [];
  for (const i of d?.open_invites ?? [])
    out.push({
      key: `invite-${i.id}`,
      kind: "invite",
      title: `${i.company} wants to interview you`,
      line: "Book a time",
    });
  const next = d?.next_interview;
  if (next)
    out.push({
      key: `interview-${next.id}`,
      kind: "interview",
      title: `Interview with ${next.company}`,
      line: next.title ?? "",
    });
  for (const a of d?.checks ?? [])
    out.push({
      key: `check-${a.id}`,
      kind: "check",
      id: a.id,
      title: "An application needs you for a moment",
      line: `${a.posting.title} at ${a.posting.company}`,
    });
  const asked = gaps?.questions.length ?? 0;
  const jobs = gaps ? gaps.unlocks || gaps.waiting : 0;
  if (asked)
    out.push({
      key: "answers",
      kind: "answers",
      title: `Answer ${asked} ${asked === 1 ? "question" : "questions"}, unlock ${jobs} ${jobs === 1 ? "job" : "jobs"}`,
      line: "Answer once. We carry on applying.",
    });
  for (const a of d?.needs_input ?? [])
    out.push({
      key: `question-${a.id}`,
      kind: "question",
      id: a.id,
      title: String(a.needs_input[0]?.question ?? "A question for you"),
      line: `${a.posting.title} at ${a.posting.company}`,
    });
  if (d?.review_count)
    out.push({
      key: "mail",
      kind: "mail",
      title: "Employer messages to check",
      line: `${d.review_count} could be about more than one job`,
    });
  const pitches = d?.startups?.waiting ?? 0;
  if (pitches)
    out.push({
      key: "pitches",
      kind: "pitches",
      title:
        pitches === 1 ? "1 startup to review" : `${pitches} startups to review`,
      line: "Read the email, then send it",
    });
  if (replies)
    out.push({
      key: "support",
      kind: "support",
      title:
        replies === 1
          ? "New reply from our team"
          : `${replies} new replies from our team`,
      line: "Support",
    });
  return out;
}

/** How many the popup shows before "View all". */
export const FEW = 4;
