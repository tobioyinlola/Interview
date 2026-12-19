import { useState } from "react";

import { useSaveTestimonial, useTestimonial } from "./api";
import { Section } from "./ui";

/** Asked once, after a first interview: what did Auto-Apply do for you? Nothing is shown publicly
 * unless the person ticks the box and the team approves it. */
export function TestimonialCard() {
  const { data } = useTestimonial();
  const save = useSaveTestimonial();
  const [quote, setQuote] = useState("");
  const [name, setName] = useState("");
  const [pub, setPub] = useState(false);
  if (!data) return null;
  if (data.mine) {
    return save.isSuccess ? (
      <Section id="thanks-h" title="Thank you">
        <p className="text-sm">Your words help the next person decide.</p>
      </Section>
    ) : null;
  }
  if (!data.ask) return null;
  return (
    <Section
      id="testimonial-h"
      title="You got an interview. How did Auto-Apply do?"
      hint="A sentence or two is plenty."
    >
      <label htmlFor="tq" className="sr-only">
        Your experience
      </label>
      <textarea
        id="tq"
        className="input w-full"
        rows={3}
        maxLength={1000}
        value={quote}
        onChange={(e) => setQuote(e.target.value)}
        placeholder="Auto-Apply found and applied for roles while I…"
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={pub}
          onChange={(e) => setPub(e.target.checked)}
        />
        You may show this on the Interview Meet website
      </label>
      {pub && (
        <div>
          <label htmlFor="tn" className="block text-sm">
            Name to show (first name or initials)
          </label>
          <input
            id="tn"
            className="input mt-1 w-full"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
      )}
      <button
        type="button"
        className="btn btn-primary"
        disabled={quote.trim().length < 10 || save.isPending}
        onClick={() =>
          save.mutate({
            quote: quote.trim(),
            display_name: pub ? name.trim() : "",
            allow_public: pub,
          })
        }
      >
        Send
      </button>
    </Section>
  );
}
