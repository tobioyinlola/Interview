import { Building2, Check, Gift, Mail, Rocket, Smartphone } from "lucide-react";
import { useInView } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { ExampleTag } from "./Mockups";
import { BIG, EASE, Rise, useStill } from "./motion";

/** Everything it does. Each of the big ones shows itself working when it comes into view. */
export function Features({
  founderOpen,
  invite,
}: {
  founderOpen: boolean;
  invite?: { friends: number; credits: number };
}) {
  return (
    <section
      id="features"
      aria-labelledby="features-h"
      className="mx-auto max-w-6xl scroll-mt-16 px-4 pb-16 sm:px-6 sm:pb-28"
    >
      <h2 id="features-h" className={BIG}>
        <Rise>From search</Rise> <Rise delay={0.1}>to interview.</Rise>
      </h2>
      <div className="mt-10 grid gap-4 md:grid-cols-6 [&>*]:min-w-0">
        <Tile
          className="bg-ink text-surface md:col-span-4"
          title="See why, and see proof"
          line="Every application shows the rules it met, what was sent and whether it arrived."
          to="/signup"
          action="Start applying for free"
          dark
        >
          <Proof />
        </Tile>
        <Tile
          className="bg-surface md:col-span-2"
          title="Replies, sorted"
          line="Connect your email. Invitations and tests rise to the top."
        >
          <Replies />
        </Tile>
        <Tile
          className="bg-surface md:col-span-3"
          title="Reach a founder"
          line="One free introduction a week to a startup that suits you, written from your CV. You send it."
          tag={founderOpen ? undefined : "Opening soon"}
          to="/founders"
          action="See who fits"
        >
          <Letter />
        </Tile>
        <Tile
          className="bg-surface md:col-span-3"
          title="Interview practice"
          line="Rehearse on a real call with a partner who knows the assistant is on. Get answers from your CV, then a score."
          to="/signup"
          action="Try your first one free"
        >
          <Practice />
        </Tile>
        <Tile
          className="bg-surface md:col-span-4 md:!flex-row md:items-center md:gap-8 [&>*]:md:flex-1"
          title="Technical interviews"
          line="Algorithms, SQL, system design and debugging, pitched from junior to principal."
        >
          <Code />
        </Tile>
        <Tile
          className="bg-surface md:col-span-2"
          title="Know the company"
          line="A short brief before you meet. Every fact links to its source."
        >
          <Brief />
        </Tile>
      </div>
      <ul className="mt-12 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
        <Also icon={<Mail />} title="A daily summary">
          What went out, what was skipped, and why.
        </Also>
        <Also icon={<Rocket />} title="Startup outreach">
          Pitches to startups hiring your role. By invitation.
        </Also>
        <Also icon={<Smartphone />} title="Phone and computer">
          Android, Windows and Mac. One account.
        </Also>
        <Also icon={<Gift />} title="Invite friends">
          {invite
            ? `${invite.friends} friends who start applying earn you ${invite.credits} free credits.`
            : "Bring friends along with your own code."}
        </Also>
      </ul>
    </section>
  );
}

function Also({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="[&>svg]:h-6 [&>svg]:w-6">
      {icon}
      <p className="mt-3 font-semibold">{title}</p>
      <p className="mt-0.5 text-muted">{children}</p>
    </li>
  );
}

function Tile({
  title,
  line,
  tag,
  to,
  action,
  dark = false,
  className,
  children,
}: {
  title: string;
  line: string;
  tag?: string;
  to?: string;
  action?: string;
  dark?: boolean;
  className: string;
  children: ReactNode;
}) {
  return (
    <article
      className={`flex flex-col justify-between gap-8 overflow-hidden rounded-[2rem] p-6 sm:p-8 ${className}`}
    >
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {title}
          </h3>
          {tag && (
            <span className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium">
              {tag}
            </span>
          )}
        </div>
        <p
          className={`mt-2 max-w-md ${dark ? "text-surface/75" : "text-muted"}`}
        >
          {line}
        </p>
        {to && (
          <Link
            to={to}
            className={`mt-5 ${dark ? "btn bg-surface text-ink hover:bg-canvas" : "btn-secondary"}`}
          >
            {action}
          </Link>
        )}
      </div>
      {children}
    </article>
  );
}

/** Starts when the drawing is properly on screen, and only once. */
function useSeen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const still = useStill();
  return { ref, on: seen || still };
}

const Tag = ({ dark = false }: { dark?: boolean }) => (
  <span className="flex justify-end">
    <ExampleTag dark={dark} />
  </span>
);

function Proof() {
  const { ref, on } = useSeen<HTMLDivElement>();
  const rows = [
    "Role: Product Designer",
    "Place: Remote",
    "Pay: in your range",
    "Delivered, 9:42",
  ];
  return (
    <div ref={ref} aria-hidden="true" className="relative">
      <div className="absolute -bottom-40 -right-10 h-64 w-[85%] rounded-[50%] bg-glow opacity-70 blur-[70px]" />
      <Tag dark />
      <ul className="relative mt-3 grid gap-2.5 sm:grid-cols-2">
        {rows.map((r, i) => (
          <m.li
            key={r}
            initial={{ opacity: 0, x: -24 }}
            animate={on ? { opacity: 1, x: 0 } : {}}
            transition={{ delay: i * 0.18, duration: 0.6, ease: EASE }}
            className={`flex items-center gap-3 rounded-2xl px-4 py-3.5 font-medium ${i === 3 ? "bg-surface text-ink" : "bg-surface/10"}`}
          >
            <Check className="h-4 w-4 shrink-0" strokeWidth={3} />
            {r}
          </m.li>
        ))}
      </ul>
    </div>
  );
}

function Replies() {
  const { ref, on } = useSeen<HTMLDivElement>();
  const start = ["Not moving forward", "Got your CV", "Invited to interview"];
  return (
    <div ref={ref} aria-hidden="true">
      <Tag />
      <div className="relative mt-3 h-[10.5rem]">
        {start.map((r, i) => {
          const top = i === 2;
          return (
            <m.p
              key={r}
              className={`absolute inset-x-0 rounded-2xl px-4 py-3.5 font-medium ${top ? "bg-ink text-surface" : "bg-canvas"}`}
              initial={{ y: i * 58 }}
              animate={on ? { y: top ? 0 : (i + 1) * 58 } : {}}
              transition={{
                type: "spring",
                stiffness: 160,
                damping: 18,
                delay: 0.6,
              }}
              style={{ zIndex: top ? 2 : 1 }}
            >
              {r}
            </m.p>
          );
        })}
      </div>
    </div>
  );
}

const NOTE =
  "Hi Amara, your team makes payments simpler for small shops. I redesigned a checkout for shops like those, and I would love to help.";

function Letter() {
  const { ref, on } = useSeen<HTMLDivElement>();
  const still = useStill();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on || still) return;
    const t = setInterval(() => setN((x) => Math.min(x + 2, NOTE.length)), 36);
    return () => clearInterval(t);
  }, [on, still]);
  const shown = still ? NOTE.length : n;
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="rounded-3xl bg-canvas p-5 leading-relaxed"
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="font-semibold">To Amara, co-founder</span>
        <ExampleTag />
      </div>
      {NOTE.slice(0, shown)}
      {shown < NOTE.length && (
        <span className="ml-0.5 inline-block h-[1.1em] w-0.5 translate-y-[0.2em] bg-accent" />
      )}
      <span className="opacity-0">{NOTE.slice(shown)}</span>
    </div>
  );
}

function Practice() {
  const { ref, on } = useSeen<HTMLDivElement>();
  const still = useStill();
  return (
    <div ref={ref} aria-hidden="true" className="rounded-3xl bg-canvas p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold">Tell me about a hard deadline.</span>
        <ExampleTag />
      </div>
      <div className="mt-4 flex h-12 items-center gap-1">
        {Array.from({ length: 36 }, (_, i) => (
          <span
            key={i}
            className="h-full flex-1 origin-center rounded-full bg-accent motion-safe:animate-wave"
            style={{
              transform: `scaleY(${0.2 + 0.7 * Math.abs(Math.sin(i * 1.7))})`,
              animationDelay: `${-((i * 7) % 13) / 10}s`,
              animationPlayState: on && !still ? "running" : "paused",
            }}
          />
        ))}
      </div>
      <div className="mt-5 space-y-2.5 text-sm">
        {(
          [
            ["Structure", 0.82],
            ["Relevance", 0.88],
            ["Pace", 0.74],
          ] as const
        ).map(([k, v], i) => (
          <div key={k} className="flex items-center gap-3">
            <span className="w-20">{k}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-line-strong/60">
              <m.span
                className="block h-full origin-left rounded-full bg-glow"
                initial={{ scaleX: 0 }}
                animate={on ? { scaleX: v } : {}}
                transition={{
                  duration: 1.1,
                  delay: 0.3 + i * 0.15,
                  ease: EASE,
                }}
              />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

const CODE = [
  "def two_sum(nums, target):",
  "    seen = {}",
  "    for i, n in enumerate(nums):",
  "        if target - n in seen:",
  "            return seen[target - n], i",
  "        seen[n] = i",
  "# O(n) time, O(n) space",
];

function Code() {
  const { ref, on } = useSeen<HTMLDivElement>();
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="rounded-3xl bg-ink p-5 font-mono text-[10.5px] leading-6 text-surface sm:text-[13px]"
    >
      <span className="font-sans">
        <Tag dark />
      </span>
      {CODE.map((l, i) => (
        <m.div
          key={l}
          className="overflow-hidden whitespace-pre"
          initial={{ clipPath: "inset(0 100% 0 0)" }}
          animate={on ? { clipPath: "inset(0 0% 0 0)" } : {}}
          transition={{ duration: 0.45, delay: 0.15 + i * 0.2, ease: "linear" }}
        >
          <span className={l.startsWith("#") ? "text-surface/60" : ""}>
            {l}
          </span>
        </m.div>
      ))}
    </div>
  );
}

function Brief() {
  const { ref, on } = useSeen<HTMLDivElement>();
  return (
    <div ref={ref} aria-hidden="true">
      <Tag />
      <ul className="mt-3 space-y-2">
        {["What they sell", "Who leads it", "Recent news"].map((x, i) => (
          <m.li
            key={x}
            className="flex items-center gap-3 rounded-2xl bg-canvas px-4 py-3 font-medium"
            initial={{ opacity: 0, y: 20 }}
            animate={on ? { opacity: 1, y: 0 } : {}}
            transition={{ delay: i * 0.15, duration: 0.6, ease: EASE }}
          >
            <Building2 className="h-4 w-4 shrink-0" />
            <span className="flex-1">{x}</span>
            <span className="text-xs text-muted">[{i + 1}]</span>
          </m.li>
        ))}
      </ul>
    </div>
  );
}
