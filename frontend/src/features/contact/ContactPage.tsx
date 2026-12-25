import { useMutation } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { useMe } from "../../api/hooks";
import type { ContactInput } from "../../api/types";
import { SitePage } from "../site/Site";
import { CATEGORIES } from "../support/options";

/** Anyone can write to the team here, with or without an account. The answer comes by email. */
export function ContactPage() {
  const { data: me } = useMe();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState("question");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  useEffect(() => {
    if (!me) return;
    setName((n) => n || me.full_name || "");
    setEmail((e) => e || me.email);
  }, [me]);
  const send = useMutation({
    mutationFn: (v: ContactInput) =>
      apiFetch("/api/support/contact", {
        method: "POST",
        body: JSON.stringify(v),
      }),
  });
  const done = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (send.isSuccess) done.current?.focus();
  }, [send.isSuccess]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (send.isPending) return;
    send.mutate({
      name: name.trim(),
      email: email.trim(),
      category: category as ContactInput["category"],
      message: message.trim(),
      website,
    });
  };

  return (
    <SitePage
      title="Contact us"
      about="Ask RoleQuiver a question, report a problem or share an idea. We answer by email."
    >
      <main className="mx-auto grid max-w-6xl gap-10 px-4 pb-16 pt-10 sm:px-6 sm:pt-16 lg:grid-cols-[1fr_1.15fr] lg:gap-16 lg:pb-24">
        <div>
          <h1 className="text-5xl font-semibold leading-none tracking-[-0.045em] sm:text-7xl">
            Talk to us.
          </h1>
          <p className="mt-5 max-w-sm text-lg text-muted">
            A question, a problem or an idea. We answer by email.
          </p>
          <ul className="mt-8 divide-y divide-line-strong border-y border-line-strong lg:mt-14">
            {!me && (
              <li>
                <Link
                  to="/#questions"
                  className="block py-4 hover:text-accent-dark"
                >
                  <span className="block font-semibold">Quick answers</span>
                  <span className="text-sm text-muted">
                    What people ask most.
                  </span>
                </Link>
              </li>
            )}
            <li>
              <Link to="/support" className="block py-4 hover:text-accent-dark">
                <span className="block font-semibold">
                  Already have an account?
                </span>
                <span className="text-sm text-muted">
                  Write from Support and keep the whole conversation.
                </span>
              </Link>
            </li>
          </ul>
        </div>

        <section
          aria-label="Your message"
          className="rounded-[2rem] bg-surface p-5 sm:p-10"
        >
          {send.isSuccess ? (
            <div className="flex min-h-[22rem] flex-col items-start justify-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-accent">
                <Check aria-hidden="true" strokeWidth={2.6} />
              </span>
              <h2
                ref={done}
                tabIndex={-1}
                className="mt-6 scroll-mt-44 text-3xl font-semibold tracking-tight outline-none"
              >
                Message sent.
              </h2>
              <p className="mt-2 break-words text-muted">
                We will answer at {email.trim()}.
              </p>
              <button
                type="button"
                className="btn-secondary mt-6"
                onClick={() => {
                  setMessage("");
                  send.reset();
                }}
              >
                Write another
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="c-name" className="text-sm font-medium">
                    Name
                  </label>
                  <input
                    id="c-name"
                    className="input mt-1.5 w-full"
                    autoComplete="name"
                    required
                    minLength={2}
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="c-email" className="text-sm font-medium">
                    Email address
                  </label>
                  <input
                    id="c-email"
                    type="email"
                    inputMode="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="input mt-1.5 w-full"
                    autoComplete="email"
                    required
                    maxLength={320}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="c-about" className="text-sm font-medium">
                  What is it about?
                </label>
                <select
                  id="c-about"
                  className="input mt-1.5 w-full"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {CATEGORIES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="c-message" className="text-sm font-medium">
                  Message
                </label>
                <textarea
                  id="c-message"
                  className="input mt-1.5 min-h-[10rem] w-full"
                  required
                  minLength={10}
                  maxLength={4000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  aria-describedby="c-note"
                />
                <p id="c-note" className="mt-1.5 text-sm text-muted">
                  Please leave out passwords.
                </p>
              </div>
              {/* out of sight and out of the tab order: only a robot fills it in */}
              <div className="hidden" aria-hidden="true">
                <label htmlFor="c-website">Leave this empty</label>
                <input
                  id="c-website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>
              {send.isError && (
                <p role="alert" className="notice-error">
                  {send.error.message}
                </p>
              )}
              <button
                type="submit"
                className="btn-primary btn-lg w-full"
                disabled={send.isPending}
              >
                {send.isPending ? "Sending…" : "Send message"}
              </button>
              <p className="text-center text-sm text-muted">
                We use this only to answer you.{" "}
                <Link to="/privacy" className="text-ink underline">
                  Privacy
                </Link>
              </p>
            </form>
          )}
        </section>
      </main>
    </SitePage>
  );
}
