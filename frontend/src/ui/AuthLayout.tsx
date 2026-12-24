import { Link } from "react-router-dom";

import { isNativeApp } from "../app/native";
import { LogoMark } from "../features/landing/Logo";
import { PublicShell } from "./PublicShell";

/** The frame for the sign-in, sign-up and password pages: the logo and one narrow column, straight
 *  on the page, with room for the notch and the home bar. `plain` is the wider frame used for
 *  notices that are not about signing in. */
export function AuthLayout({
  children,
  plain = false,
  logo = true,
}: {
  children: React.ReactNode;
  plain?: boolean;
  logo?: boolean; // off when the person's own initials take its place
}) {
  if (plain)
    return (
      <PublicShell>
        <main className="mx-auto w-full max-w-md px-5 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-6 sm:px-6 sm:pt-12">
          {children}
        </main>
      </PublicShell>
    );
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink [min-height:100dvh]">
      <header className="flex min-h-[60px] justify-end px-5 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-8">
        {/* an installed app starts at sign-in; there is no website home to go back to */}
        {!isNativeApp() && (
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center text-sm text-muted hover:text-ink"
          >
            Back to home
          </Link>
        )}
      </header>
      <main className="mx-auto flex w-full max-w-[25rem] flex-1 flex-col justify-center px-5 pb-[max(3.75rem,env(safe-area-inset-bottom))]">
        {logo && <LogoMark className="mx-auto mb-6 h-12 w-12" />}
        {children}
      </main>
    </div>
  );
}

/** The heading of these pages, centred under the logo. */
export const AuthTitle = ({
  children,
  line,
}: {
  children: React.ReactNode;
  line?: React.ReactNode;
}) => (
  <div className="text-center">
    <h1 className="break-words text-[1.75rem] font-semibold leading-tight tracking-tight">
      {children}
    </h1>
    {line && <p className="mt-2 text-sm text-muted">{line}</p>}
  </div>
);
