import {
  Bell,
  CalendarCheck,
  LifeBuoy,
  type LucideIcon,
  MailOpen,
  MessageCircleQuestion,
  Rocket,
  UserCheck,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { useMe } from "../../api/hooks";
import { useDashboard, useGaps } from "../autoapply/api";
import { useUnread } from "../support/api";
import { FEW, type Notice, noticesOf } from "./notices";

const ICON: Record<Notice["kind"], LucideIcon> = {
  invite: CalendarCheck,
  interview: CalendarCheck,
  check: UserCheck,
  question: MessageCircleQuestion,
  answers: MessageCircleQuestion,
  mail: MailOpen,
  pitches: Rocket,
  support: LifeBuoy,
};
const TO: Record<Notice["kind"], string> = {
  invite: "/auto-apply",
  interview: "/notifications",
  check: "/auto-apply/applications/",
  question: "/auto-apply/applications/",
  answers: "/questions",
  mail: "/auto-apply",
  pitches: "/startups?tab=review",
  support: "/support",
};

export function useNotices(): Notice[] {
  const { data: me } = useMe();
  const d = useDashboard(!!me?.autoapply).data;
  return noticesOf(
    d,
    useUnread(!!me).data?.count,
    useGaps(!!me?.autoapply).data,
  );
}

export function NoticeRow({ n }: { n: Notice }) {
  const Icon = ICON[n.kind];
  return (
    <Link
      to={TO[n.kind] + (n.id ?? "")}
      className="flex min-h-[64px] items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-canvas"
    >
      <span
        aria-hidden="true"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-dark"
      >
        <Icon size={20} strokeWidth={1.7} />
      </span>
      <span className="min-w-0">
        <span className="line-clamp-2 font-medium leading-snug">{n.title}</span>
        <span className="block truncate text-sm text-muted">{n.line}</span>
      </span>
    </Link>
  );
}

/** The bell, and what opens from it: the few most pressing things, and the way to all of them. */
export function NotificationBell({ small = false }: { small?: boolean }) {
  const all = useNotices();
  const { key } = useLocation();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [key]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const n = all.length;
  return (
    <div ref={box} className="relative shrink-0">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={n ? `Notifications, ${n} waiting` : "Notifications"}
        onClick={() => setOpen((o) => !o)}
        className={`relative flex items-center justify-center rounded-full bg-surface transition-colors hover:bg-line ${small ? "h-11 w-11 shadow-card" : "h-[52px] w-[52px]"}`}
      >
        <Bell aria-hidden="true" size={small ? 19 : 21} strokeWidth={1.7} />
        {n > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-0.5 -top-0.5 flex h-[22px] min-w-[22px] items-center justify-center rounded-full border-2 border-canvas bg-accent px-1 text-[11px] font-bold leading-none text-ink"
          >
            {n > 9 ? "9+" : n}
          </span>
        )}
      </button>
      {open && (
        <section
          id={id}
          aria-label="Notifications"
          className="absolute right-0 top-full z-50 mt-2 w-[23rem] max-sm:fixed max-sm:inset-x-4 max-sm:top-auto max-sm:w-auto rounded-[1.75rem] bg-surface p-2 text-left shadow-lift"
        >
          <h2 className="px-3 pb-1 pt-2.5 text-lg font-semibold">
            Notifications
          </h2>
          {n ? (
            <ul>
              {all.slice(0, FEW).map((x) => (
                <li key={x.key}>
                  <NoticeRow n={x} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 pb-4 pt-1 text-sm text-muted">
              You&apos;re all caught up.
            </p>
          )}
          <Link to="/notifications" className="btn-secondary mt-2 w-full">
            {n > FEW ? `View all ${n}` : "View all"}
          </Link>
        </section>
      )}
    </div>
  );
}
