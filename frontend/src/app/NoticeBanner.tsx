import type { ReactNode } from "react";

const TONE: Record<string, string> = {
  info: "bg-accent-soft text-accent-dark",
  success: "bg-emerald-50 text-emerald-900",
  warning: "bg-amber-50 text-amber-900",
  promo: "bg-ink text-surface",
};

/** One in-app notification as the person sees it. Also used for the preview in the back office. */
export function NoticeBanner({
  title,
  body,
  kind,
  action,
  onClose,
}: {
  title: string;
  body?: string;
  kind: string;
  action?: ReactNode; // the button, if there is one
  onClose?: () => void;
}) {
  return (
    <div
      role="status"
      aria-label="Announcement"
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 text-sm sm:px-6 ${TONE[kind] ?? TONE.info}`}
    >
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        {body && <p className="opacity-90">{body}</p>}
      </div>
      <div className="flex items-center gap-3">
        {action}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close this announcement"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full text-lg leading-none opacity-80 hover:opacity-100"
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
    </div>
  );
}
