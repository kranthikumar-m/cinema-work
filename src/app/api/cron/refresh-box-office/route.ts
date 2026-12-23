import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron-auth";
import { hasDatabaseConfiguration } from "@/lib/database";
import { syncBoxOffice } from "@/services/box-office-sync";

export const dynamic = "force-dynamic";
// The trackers are read slowly, one page at a time.
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  if (!hasDatabaseConfiguration()) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }
  try {
    return NextResponse.json({ ok: true, ...(await syncBoxOffice()) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The box office check failed.";
    console.error("[box-office]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
