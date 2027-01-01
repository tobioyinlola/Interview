import { isNativeApp } from "../../app/native";
import { startNativeGoogle } from "./nativeGoogle";
import { type FormEvent, useId, useRef, useState } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";

import { API_BASE_URL } from "../../api/client";
import { useLogin, useMe, useProviders, useSignUp } from "../../api/hooks";
import { isWaiting } from "../founder/start";
import { savedHunt } from "../site/hunt";
import { Avatar } from "../phone/Avatar";
import { emailOk } from "./emailRule";
import { LiveEmail, LiveField, Progress } from "./signup";
import { savedInvite, savedUtm } from "../referral/invite";
import { PasswordField } from "../../ui/PasswordField";
import { CountrySelect } from "../../ui/Pickers";
import { AuthLayout, AuthTitle } from "../../ui/AuthLayout";
import { PasswordRules, passwordOk } from "./password";
import { forgetPerson, remembered } from "./remembered";

const GOOGLE_ERRORS: Record<string, string> = {
  google_failed:
    "Google sign-in didn't work. Please try again, or use your email instead.",
  google_cancelled: "Google sign-in was cancelled.",
  google_unavailable: "Google sign-in isn't available right now.",
  bad_code:
    "We don't know that referral code. Check it, or leave the box empty.",
  not_registered:
    "You're not registered on RoleQuiver yet. Please sign up first.",
};

/** Shown when an address or Google account has no account: say so, and take them to sign-up. */
function NotRegistered({ text }: { text: string }) {
  return (
    <p role="alert" className="notice-error mt-4">
      {text}{" "}
      <Link to="/signup" className="font-medium underline">
        Sign up
      </Link>
    </p>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

function Divider() {
  return (
    <div className="my-5 flex items-center gap-3 text-xs text-muted">
      <span className="h-px flex-1 bg-line" /> or
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

/** Log in and sign up on one form component. Signing up needs a name, an email, a password and the
 *  terms accepted; the account only exists once the emailed link is opened. Someone who signed in
 *  here before is asked for the password alone. */
export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const signup = mode === "signup";
  const { data: me } = useMe();
  const providers = useProviders();
  const [params] = useSearchParams();
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [who, setWho] = useState(() => (signup ? null : remembered()));
  const [email, setEmail] = useState(who?.email ?? "");
  const [password, setPassword] = useState("");
  // a code from an older invite link is already filled in
  const [code, setCode] = useState(() => savedInvite() ?? "");
  // where they seem to be, until they choose
  const [chosen, setCountry] = useState<string | null>(null);
  const hunt = useRef(signup ? savedHunt() : null).current; // what they tried on the website
  const country = chosen ?? (hunt?.country || providers.data?.country) ?? "";
  const [agreed, setAgreed] = useState(false);
  const [news, setNews] = useState(false);
  const [asked, setAsked] = useState(false); // they pressed Create account
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const countryRef = useRef<HTMLSelectElement>(null);
  const termsRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const { state } = useLocation();
  const create = useSignUp();
  const login = useLogin();
  if (me) {
    const next = (state as { next?: unknown } | null)?.next;
    return <Navigate to={typeof next === "string" ? next : "/"} replace />;
  }

  const urlError = GOOGLE_ERRORS[params.get("error") ?? ""];
  const longEnough = passwordOk(password);
  const nameOk = fullName.trim().length >= 2;
  const countryOk = !!country;
  const parts = [nameOk, emailOk(email), countryOk, longEnough, agreed];
  const hello = nameOk ? fullName.trim().split(/\s+/)[0] : null;
  const sent = create.isSuccess;
  const failure = signup ? create.error : login.error;
  const unregistered =
    params.get("error") === "not_registered"
      ? GOOGLE_ERRORS.not_registered
      : null;

  const noPassword = !!who && !who.password; // they came in another way and never made one
  const first = who?.name.trim().split(/\s+/)[0];
  const someoneElse = () => {
    forgetPerson();
    setWho(null);
    setEmail("");
    setPassword("");
    login.reset();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (signup) {
      // take them to the first thing still to do, instead of a button that does nothing
      setAsked(true);
      const todo = parts.indexOf(false);
      if (todo >= 0) {
        if (todo === 3)
          document
            .querySelector<HTMLInputElement>(
              'input[autocomplete="new-password"]',
            )
            ?.focus();
        else
          [nameRef, emailRef, countryRef, null, termsRef][
            todo
          ]?.current?.focus();
        return;
      }
      create.mutate({
        email: email.trim(),
        password,
        full_name: fullName.trim(),
        country,
        news,
        ref: code.trim() || undefined,
      });
    } else {
      login.mutate({ email: email.trim(), password });
    }
  };
  const google = () => {
    const query = new URLSearchParams();
    // only the sign-up page may make a new account with Google
    query.set("mode", signup ? "signup" : "signin");
    const ref = signup ? code.trim() : savedInvite();
    if (ref) query.set("ref", ref);
    const utm = savedUtm();
    if (utm?.source) query.set("utm_source", utm.source);
    if (utm?.medium) query.set("utm_medium", utm.medium);
    if (utm?.campaign) query.set("utm_campaign", utm.campaign);
    if (isNativeApp()) {
      // Google will not run inside an app's own window: sign in in the real browser instead
      setGoogleError(null);
      startNativeGoogle(query).catch((e: unknown) =>
        setGoogleError(
          e instanceof Error ? e.message : "Google sign-in could not start.",
        ),
      );
      return;
    }
    const qs = query.toString();
    window.location.assign(
      `${API_BASE_URL}/api/auth/google/start${qs ? `?${qs}` : ""}`,
    );
  };

  return (
    <AuthLayout logo={!who}>
      <div>
        {who ? (
          <div className="flex flex-col items-center text-center">
            <Avatar name={who.name} email={who.email} size="lg" />
            <h1 className="mt-4 max-w-full break-words text-[1.75rem] font-semibold leading-tight tracking-tight">
              {first ? `Welcome back, ${first}` : "Welcome back"}
            </h1>
            <p className="mt-2 max-w-full break-words text-sm text-muted">
              {who.email}
            </p>
          </div>
        ) : (
          <AuthTitle
            line={
              isWaiting()
                ? "Then we write your message to a founder."
                : signup
                  ? hunt?.role
                    ? `Next, we look for ${hunt.role} jobs for you. Free to start.`
                    : "Free to start. No card needed."
                  : null
            }
          >
            {signup
              ? hello
                ? `Welcome, ${hello}`
                : "Create your account"
              : "Sign in"}
          </AuthTitle>
        )}

        {unregistered ? (
          <NotRegistered text={unregistered} />
        ) : (
          urlError && (
            <p role="alert" className="notice-error mt-4">
              {urlError}
            </p>
          )
        )}
        {!signup && params.get("idle") === "1" && (
          <p role="status" className="notice-info mt-4 text-center">
            You were signed out after 20 minutes away.
          </p>
        )}

        {sent ? (
          <p
            role="status"
            className="mt-6 rounded-3xl bg-surface p-5 text-center"
          >
            Check your email for a link to confirm your address and finish
            creating your account. It works once and expires in 15 minutes.
            {isNativeApp() && (
              <>
                {" "}
                Open it on this device: it will bring you back here, signed in.
              </>
            )}
          </p>
        ) : (
          <>
            {providers.data?.google && (
              <div className="mt-7">
                <button
                  type="button"
                  onClick={google}
                  className="btn btn-lg w-full border border-line bg-surface text-ink hover:bg-accent-soft"
                >
                  <GoogleMark /> Continue with Google
                </button>
                {googleError && (
                  <p role="alert" className="notice-error mt-2">
                    {googleError}
                  </p>
                )}
                {signup && (
                  <p className="mt-2.5 text-center text-xs text-muted">
                    By continuing with Google you agree to our{" "}
                    <Link to="/terms" className="underline">
                      Terms
                    </Link>{" "}
                    and{" "}
                    <Link to="/privacy" className="underline">
                      Privacy Policy
                    </Link>
                    , and to practise only with a partner who knows the
                    assistant is on.
                  </p>
                )}
                <Divider />
              </div>
            )}
            <form
              onSubmit={submit}
              noValidate={signup}
              className={`space-y-4 ${providers.data?.google ? "" : "mt-8"}`}
            >
              {signup && (
                <Progress
                  done={parts.filter(Boolean).length}
                  of={parts.length}
                />
              )}
              {signup && (
                <LiveField
                  id="full-name"
                  label="Full name"
                  field={nameRef}
                  required
                  autoComplete="name"
                  autoCapitalize="words"
                  enterKeyHint="next"
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  ok={nameOk}
                  problem={asked && !nameOk ? "Enter your full name." : null}
                />
              )}
              {who ? (
                // for password managers: they fill the password that goes with this address
                <input
                  type="email"
                  autoComplete="username"
                  value={email}
                  readOnly
                  hidden
                />
              ) : signup ? (
                <LiveEmail
                  value={email}
                  onChange={setEmail}
                  field={emailRef}
                  asked={asked}
                />
              ) : (
                <div>
                  <label className="block text-sm font-medium" htmlFor="email">
                    Email address
                  </label>
                  <input
                    id="email"
                    ref={emailRef}
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="input mt-1 w-full"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    inputMode="email"
                    enterKeyHint="next"
                  />
                </div>
              )}

              {signup && (
                <CountrySelect
                  id="country"
                  label="Country"
                  field={countryRef}
                  value={country}
                  onChange={setCountry}
                  problem={asked && !countryOk ? "Choose your country." : null}
                />
              )}
              {noPassword && (
                <p className="notice-info text-sm">
                  You have no password yet.{" "}
                  <Link to="/forgot-password" className="font-medium underline">
                    Make one
                  </Link>{" "}
                  to sign in.
                </p>
              )}
              {!noPassword && (
                <PasswordField
                  label="Password"
                  value={password}
                  onChange={setPassword}
                  autoComplete={signup ? "new-password" : "current-password"}
                  describedBy={signup ? hintId : undefined}
                  invalid={signup && asked && !longEnough}
                />
              )}
              {signup && (
                <>
                  <PasswordRules password={password} id={hintId} />
                  <LiveField
                    id="ref-code"
                    label="Referral code"
                    note="(optional)"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    maxLength={16}
                    autoComplete="off"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    className="uppercase"
                    ok={false}
                  />

                  <label className="flex items-start gap-3 py-1 text-sm leading-relaxed">
                    <input
                      type="checkbox"
                      checked={news}
                      onChange={(e) => setNews(e.target.checked)}
                      className="mt-0.5 h-6 w-6 shrink-0 accent-accent"
                    />
                    <span>Email me tips and news (optional)</span>
                  </label>

                  <label className="flex items-start gap-3 py-1 text-sm leading-relaxed">
                    <input
                      ref={termsRef}
                      type="checkbox"
                      checked={agreed}
                      onChange={(e) => setAgreed(e.target.checked)}
                      className="mt-0.5 h-6 w-6 shrink-0 accent-accent"
                    />
                    <span>
                      I agree to the{" "}
                      <Link to="/terms" className="underline">
                        Terms and Conditions
                      </Link>{" "}
                      and the{" "}
                      <Link to="/privacy" className="underline">
                        Privacy Policy
                      </Link>
                      . I will only practise with a partner who knows the
                      assistant is on.
                      {asked && !agreed && (
                        <span className="mt-1 block text-red-700">
                          Please accept to carry on.
                        </span>
                      )}
                    </span>
                  </label>
                </>
              )}

              <button
                type="submit"
                disabled={
                  signup ? create.isPending : login.isPending || noPassword
                }
                className="btn-primary btn-lg w-full"
              >
                {signup
                  ? create.isPending
                    ? "Creating…"
                    : "Create account"
                  : login.isPending
                    ? "Signing in…"
                    : "Sign in"}
              </button>
              {failure && !unregistered && (
                <p role="alert" className="text-center text-sm text-red-700">
                  {failure.message}
                </p>
              )}
            </form>

            {!signup && !noPassword && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <Link
                  to="/forgot-password"
                  className="inline-flex min-h-[44px] items-center text-muted hover:text-ink"
                >
                  Forgot password?
                </Link>
              </div>
            )}
          </>
        )}

        <p className="mt-6 text-center text-sm text-muted">
          {signup ? (
            <>
              Already have an account?{" "}
              <Link to="/login" className="font-medium text-ink underline">
                Sign in
              </Link>
            </>
          ) : who ? (
            <button
              type="button"
              onClick={someoneElse}
              className="min-h-[44px] font-medium text-ink underline"
            >
              Not you?
            </button>
          ) : (
            <>
              New to RoleQuiver?{" "}
              <Link to="/signup" className="font-medium text-ink underline">
                Get started for free
              </Link>
            </>
          )}
        </p>
        {!signup && (
          <p className="mt-4 text-center text-xs text-muted">
            By signing in you agree to the{" "}
            <Link to="/terms" className="underline">
              terms
            </Link>{" "}
            and accept the{" "}
            <Link to="/privacy" className="underline">
              privacy notice
            </Link>
            . Mock interviews only, with a partner who knows the assistant is
            on.
          </p>
        )}
      </div>
    </AuthLayout>
  );
}
