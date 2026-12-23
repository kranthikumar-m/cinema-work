import { NextResponse } from "next/server";
import { requestPasswordReset } from "@/lib/auth";
import { consumeRateLimit, getRequestClientId } from "@/lib/auth-rate-limit";
import { env } from "@/lib/env";
import {
  MailError,
  checkMailServer,
  isMailConfigured,
  sendPasswordResetEmail,
} from "@/services/auth-mail";

const HOUR_MS = 60 * 60 * 1000;
const isProduction = process.env.NODE_ENV === "production";

/**
 * The address links in the email start with. During development it is the one
 * the visitor used, so links also work on a phone. A live site must not trust
 * that header, or a forged request could email someone a link to another site.
 */
function getSiteUrl(request: Request): string {
  const host = request.headers.get("host");
  return !isProduction && host ? `http://${host}` : env.NEXT_PUBLIC_SITE_URL;
}

function tooManyRequests(retryAfterMs: number) {
  return NextResponse.json(
    { error: "Too many reset requests. Please wait before trying again." },
    { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } }
  );
}

function unavailable(status: 502 | 503, message: string, reason: string) {
  console.error(`[auth] Password reset email not sent. ${reason}`);
  return NextResponse.json(
    { error: isProduction ? message : `${message} ${reason}` },
    { status }
  );
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  if (!email) {
    return NextResponse.json({ error: "Email is required." }, { status: 400 });
  }

  // By sender, and by address so nobody's inbox can be flooded.
  for (const [scope, key, limit] of [
    ["auth-forgot-password-client", getRequestClientId(request), 20],
    ["auth-forgot-password-email", email.toLowerCase(), 5],
  ] as const) {
    const result = consumeRateLimit(scope, key, { limit, windowMs: HOUR_MS });
    if (!result.allowed) return tooManyRequests(result.retryAfterMs);
  }

  const canSend = isMailConfigured();
  if (!canSend && isProduction) {
    return unavailable(
      503,
      "We can't send password reset emails right now.",
      "SMTP_USER and SMTP_PASSWORD are not set."
    );
  }

  try {
    // Checked for every request, so a broken mail server doesn't show which
    // addresses have an account.
    if (canSend) await checkMailServer();

    const reset = await requestPasswordReset(email, getSiteUrl(request));
    if (reset && canSend) {
      await sendPasswordResetEmail(reset).catch((error: unknown) => {
        const reason = error instanceof MailError ? error.reason : "Unknown error.";
        console.error(`[auth] Password reset email not sent. ${reason}`);
      });
    }

    return NextResponse.json({
      ok: true,
      // Only without a mail server, and never on a live site.
      ...(canSend || isProduction ? {} : { withoutMail: { resetUrl: reset?.resetUrl ?? null } }),
    });
  } catch (error) {
    if (error instanceof MailError) {
      return unavailable(502, "We couldn't send the email. Please try again later.", error.reason);
    }
    console.error("[auth] Password reset failed:", error);
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
