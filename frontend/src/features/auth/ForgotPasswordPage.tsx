import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";

import { useRequestReset } from "../../api/hooks";
import { AuthLayout, AuthTitle } from "../../ui/AuthLayout";
import { remembered } from "./remembered";

export function ForgotPasswordPage() {
  const [email, setEmail] = useState(() => remembered()?.email ?? "");
  const reset = useRequestReset();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    reset.mutate(email.trim());
  };
  return (
    <AuthLayout>
      <div>
        <AuthTitle
          line={
            <>
              Enter your email and we&apos;ll send you a link to choose a new
              password.
            </>
          }
        >
          Reset your password
        </AuthTitle>
        {reset.isSuccess ? (
          <p
            role="status"
            className="mt-6 rounded-3xl bg-surface p-5 text-center"
          >
            If that address has an account, a reset link is on its way. It works
            once and expires in 15 minutes.
          </p>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div>
              <label className="block text-sm font-medium" htmlFor="email">
                Email address
              </label>
              <input
                id="email"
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
              />
            </div>
            <button
              type="submit"
              disabled={reset.isPending}
              className="btn-primary btn-lg w-full"
            >
              {reset.isPending ? "Sending…" : "Send reset link"}
            </button>
            {reset.isError && (
              <p role="alert" className="text-sm text-red-700">
                {reset.error.message}
              </p>
            )}
          </form>
        )}
        <p className="mt-6 text-center text-sm text-muted">
          <Link to="/login" className="font-medium text-accent-dark underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
