import "server-only";
import nodemailer from "nodemailer";
import { PASSWORD_RESET_TTL_MS } from "@/lib/auth-config";
import { env } from "@/lib/env";
import { SITE_NAME } from "@/lib/seo";

const GMAIL_HOST = "smtp.gmail.com";
const TIMEOUT_MS = 10_000;

/** Email couldn't be sent. `reason` is for the site's owner, not visitors. */
export class MailError extends Error {
  constructor(readonly reason: string) {
    super("Email could not be sent.");
    this.name = "MailError";
  }
}

export function isMailConfigured(): boolean {
  return Boolean(env.SMTP_USER && env.SMTP_PASSWORD);
}

function createTransport() {
  const isGmail = env.SMTP_HOST === GMAIL_HOST;
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    // Port 465 is encrypted from the start; others must upgrade before signing in.
    secure: env.SMTP_PORT === 465,
    requireTLS: env.SMTP_PORT !== 465,
    auth: {
      user: env.SMTP_USER,
      // Google shows app passwords in groups of four; the spaces aren't part of it.
      pass: isGmail ? env.SMTP_PASSWORD?.replace(/\s/g, "") : env.SMTP_PASSWORD,
    },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  });
}

function toMailError(error: unknown): MailError {
  const code = (error as { code?: string } | null)?.code ?? "unknown error";
  if (code === "EAUTH") {
    return new MailError(
      env.SMTP_HOST === GMAIL_HOST
        ? "Gmail refused the sign-in. Check SMTP_USER, and that SMTP_PASSWORD is a 16-letter app password, not the normal Gmail password."
        : "The mail server refused the sign-in. Check SMTP_USER and SMTP_PASSWORD."
    );
  }
  return new MailError(`The mail server at ${env.SMTP_HOST}:${env.SMTP_PORT} failed (${code}).`);
}

/** Signs in to the mail server without sending, and throws if that fails. */
export async function checkMailServer(): Promise<void> {
  await createTransport()
    .verify()
    .catch((error: unknown) => {
      throw toMailError(error);
    });
}

export async function sendPasswordResetEmail(input: {
  email: string;
  resetUrl: string;
}): Promise<void> {
  const minutes = PASSWORD_RESET_TTL_MS / 60_000;
  const ignore =
    "If you didn't ask for this, ignore this email. Your password stays the same.";
  // The account's name is left out: anyone can sign up with someone else's
  // address and put a message in the name.
  await createTransport()
    .sendMail({
      from: { name: SITE_NAME, address: env.MAIL_FROM ?? env.SMTP_USER ?? "" },
      to: { name: "", address: input.email },
      replyTo: env.CONTACT_EMAIL,
      subject: "Reset your password",
      text: [
        `Choose a new password for your ${SITE_NAME} account:`,
        input.resetUrl,
        `The link works once, for ${minutes} minutes.`,
        ignore,
      ].join("\n\n"),
      html: `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 16px;background:#f4f2ee;font-family:Arial,Helvetica,sans-serif;color:#1c2030">
    <div style="max-width:480px;margin:0 auto;padding:32px;background:#ffffff;border-radius:12px">
      <p style="margin:0 0 24px;font-size:14px;font-weight:bold;color:#8a6530">${SITE_NAME}</p>
      <h1 style="margin:0 0 12px;font-size:22px">Reset your password</h1>
      <p style="margin:0 0 24px;font-size:16px;line-height:1.6">Use this button to choose a new password.</p>
      <p style="margin:0 0 24px"><a href="${input.resetUrl}" style="display:inline-block;padding:14px 24px;background:#c29a62;border-radius:8px;color:#1c1408;font-size:16px;font-weight:bold;text-decoration:none">Choose a new password</a></p>
      <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#555b6e">The link works once, for ${minutes} minutes. ${ignore}</p>
      <p style="margin:0;font-size:12px;line-height:1.6;color:#555b6e;word-break:break-all">Button not working? Open this address: ${input.resetUrl}</p>
    </div>
  </body>
</html>`,
    })
    .catch((error: unknown) => {
      throw toMailError(error);
    });
}
