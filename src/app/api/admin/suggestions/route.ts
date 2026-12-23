import { NextResponse } from "next/server";
import { requireAdminApiUser } from "@/lib/admin-api";
import { getPollDrafts, getQuizDrafts } from "@/services/question-drafts";

export const dynamic = "force-dynamic";

const COUNT = 10;

/** Ready-made questions to approve. Query: kind=quiz|polls, seed=<number>. */
export async function GET(request: Request) {
  const auth = await requireAdminApiUser(["admin", "editor"]);
  if (auth.response) return auth.response;

  const params = new URL(request.url).searchParams;
  const seed = Number(params.get("seed")) || 1;
  const kind = params.get("kind");
  if (kind !== "quiz" && kind !== "polls") {
    return NextResponse.json({ error: "Choose quiz or polls." }, { status: 400 });
  }
  try {
    const drafts = kind === "quiz" ? await getQuizDrafts(seed, COUNT) : await getPollDrafts(seed, COUNT);
    return NextResponse.json({ drafts }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[suggestions]", error);
    return NextResponse.json({ error: "Could not prepare suggestions." }, { status: 500 });
  }
}
