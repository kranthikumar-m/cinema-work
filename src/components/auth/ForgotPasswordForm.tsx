"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";

const fieldClassName =
  "h-12 w-full rounded-xl border border-[var(--color-border)] bg-[rgba(15,19,34,0.72)] px-4 text-sm text-[var(--color-text)] outline-none transition focus:border-[rgba(194,154,98,0.46)]";

interface ForgotPasswordFormProps {
  nextPath?: string;
}

/** Sent instead of an email while developing without a mail server. */
interface WithoutMail {
  resetUrl: string | null;
}

export function ForgotPasswordForm({ nextPath }: ForgotPasswordFormProps) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [withoutMail, setWithoutMail] = useState<WithoutMail | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setSentTo(null);
    setWithoutMail(null);

    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const payload = (await response.json()) as {
        error?: string;
        withoutMail?: WithoutMail;
      };

      if (!response.ok) {
        throw new Error(payload.error || "Unable to send reset instructions.");
      }

      setSentTo(email.trim());
      setWithoutMail(payload.withoutMail ?? null);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to send reset instructions."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const loginHref = nextPath ? `/login?next=${encodeURIComponent(nextPath)}` : "/login";

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="space-y-2">
        <label htmlFor="forgot-email" className="text-sm font-medium text-[var(--color-muted-strong)]">
          Email
        </label>
        <input
          id="forgot-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={fieldClassName}
          placeholder="name@example.com"
          required
        />
      </div>

      {error ? (
        <div className="rounded-2xl border border-[rgba(220,95,95,0.28)] bg-[rgba(108,28,28,0.28)] px-4 py-3 text-sm text-[#ffcfcc]">
          {error}
        </div>
      ) : null}

      {sentTo ? (
        <div className="space-y-3 rounded-2xl border border-[rgba(88,144,104,0.28)] bg-[rgba(35,72,46,0.26)] px-4 py-4 text-sm text-[#d5f3dc]">
          {!withoutMail ? (
            <p>
              If <strong className="break-all">{sentTo}</strong> has an account, we&apos;ve sent it
              a link. It can take a few minutes. If you don&apos;t see it, check your spam folder.
            </p>
          ) : withoutMail.resetUrl ? (
            <p>
              Email isn&apos;t set up yet, so nothing was sent. On the live site this link is never
              shown:{" "}
              <a href={withoutMail.resetUrl} className="break-all underline underline-offset-4">
                {withoutMail.resetUrl}
              </a>
            </p>
          ) : (
            <p>Email isn&apos;t set up yet, and no account uses that address.</p>
          )}
        </div>
      ) : null}

      <Button type="submit" size="lg" className="w-full" disabled={submitting}>
        {submitting ? "Sending…" : sentTo ? "Send again" : "Send reset link"}
      </Button>

      <p className="text-sm text-[var(--color-muted-strong)]">
        Remembered it?{" "}
        <Link
          href={loginHref}
          className="text-[var(--color-accent)] transition hover:text-[var(--color-accent-strong)]"
        >
          Return to sign in
        </Link>
      </p>
    </form>
  );
}
