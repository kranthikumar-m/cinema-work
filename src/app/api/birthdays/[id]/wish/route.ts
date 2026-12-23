import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { consumeRateLimit, getRequestClientId } from "@/lib/auth-rate-limit";
import { addBirthdayWishRecord, hasDatabaseConfiguration } from "@/lib/database";
import { getIndianTodayIsoDate } from "@/lib/date";
import { resolveVoterIdentity, VOTER_COOKIE, voterCookieOptions } from "@/lib/voter-key";
import { getWishStates } from "@/services/birthday-wishes";
import { findBirthdayOn, shiftIsoDate } from "@/services/telugu-birthdays";

interface RouteContext {
  params: { id: string };
}

/** Sends one birthday wish per visitor per year, on the day or a day late. */
export async function POST(request: Request, { params }: RouteContext) {
  const personId = Number(params.id);
  if (!Number.isInteger(personId) || personId <= 0) {
    return NextResponse.json({ error: "Invalid person id." }, { status: 400 });
  }
  if (!hasDatabaseConfiguration()) {
    return NextResponse.json({ error: "Wishes can't be saved right now." }, { status: 503 });
  }

  const limit = consumeRateLimit("birthday-wish", getRequestClientId(request), {
    limit: 60,
    windowMs: 60 * 60 * 1000,
  });
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many wishes. Please slow down." }, { status: 429 });
  }

  const today = getIndianTodayIsoDate();
  const dates = [today, shiftIsoDate(today, -1)];
  const matches = await Promise.all(dates.map((date) => findBirthdayOn(personId, date)));
  const date = dates.find((_, index) => matches[index]);
  if (!date) {
    return NextResponse.json({ error: "It isn't their birthday today." }, { status: 409 });
  }

  const voter = resolveVoterIdentity(await getCurrentUser());
  const year = Number(date.slice(0, 4));
  try {
    await addBirthdayWishRecord(personId, year, voter.key);
  } catch (error) {
    console.error("[birthdays] could not save a wish.", error);
    return NextResponse.json({ error: "Your wish couldn't be saved. Please try again." }, { status: 503 });
  }

  const state = (await getWishStates(year, [personId], voter.key)).get(personId);
  const response = NextResponse.json({ ok: true, count: state?.count ?? 1 });
  if (voter.fresh) response.cookies.set(VOTER_COOKIE, voter.fresh, voterCookieOptions);
  return response;
}
