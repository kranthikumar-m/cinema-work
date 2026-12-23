import "server-only";
import { env } from "@/lib/env";

/** Whether a request may run a scheduled job; open when no secret is set. */
export function isCronAuthorized(request: Request): boolean {
  const secret = env.CRON_SECRET;
  // No secret configured (e.g. local dev) — allow.
  if (!secret) return true;

  const fromQuery = new URL(request.url).searchParams.get("secret");
  const authHeader = request.headers.get("authorization");
  const fromHeader = authHeader?.startsWith("Bearer ") ? authHeader.slice("Bearer ".length) : null;
  return fromQuery === secret || fromHeader === secret;
}
