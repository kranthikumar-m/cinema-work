import "server-only";
import snapshot from "@/data/tollybo-snapshot.json";
import { cacheNonEmpty } from "@/lib/cache-non-empty";
import { env } from "@/lib/env";
import { canonicalizeTeluguRomanization } from "@/lib/title-matching";

/**
 * TollyBO's box office figures and ratings, from its public posts on X through
 * the official API. Its website doesn't allow collecting data, so nothing is
 * read from there. Every figure must link to the post it came from.
 *
 * Reading costs money per post. Whole past days are fetched and cached for
 * good, so each post is paid for once.
 */

const POSTS_URL = "https://api.x.com/2/users/2032546707205140480/tweets";
const HANDLE = "TheTollyBO";
const MAX_LOOKBACK_DAYS = 14;
const MAX_POSTS_PER_DAY = 50;
const MIN_PREFIX_LENGTH = 8;
const MAX_DAYS_AFTER_RELEASE = 100;
const DAY_MS = 86_400_000;

interface Post {
  id: string;
  /** ISO timestamp. */
  createdAt: string;
  text: string;
}

export interface TollyboFigures {
  /** The film's hashtag, e.g. "IdupuKayitham". */
  tag: string;
  postId: string;
  postedOn: string;
  days: number;
  /** Crore rupees. */
  indiaNet: number | null;
  worldwideGross: number;
  business: number | null;
}

export interface TollyboRating {
  tag: string;
  postId: string;
  postedOn: string;
  rating: number;
}

export interface TollyboData {
  figures: TollyboFigures[];
  ratings: TollyboRating[];
}

export function tollyboPostUrl(postId: string): string {
  return `https://x.com/${HANDLE}/status/${postId}`;
}

function readCrore(text: string, label: RegExp): number | null {
  const line = text.split("\n").find((item) => label.test(item));
  const match = line?.match(/₹\s*([\d.,]+)\s*Cr/);
  return match ? Number(match[1].replace(/,/g, "")) : null;
}

export function parsePosts(posts: Post[]): TollyboData {
  const data: TollyboData = { figures: [], ratings: [] };
  for (const { id, createdAt, text } of posts) {
    const postedOn = createdAt.slice(0, 10);
    const heading = text.match(/^\s*#(\w+)\s*-\s*DAY\s*(\d+)\s*Collection/i);
    if (heading) {
      const worldwideGross = readCrore(text, /^\s*Worldwide:/i);
      if (worldwideGross) {
        data.figures.push({
          tag: heading[1],
          postId: id,
          postedOn,
          days: Number(heading[2]),
          indiaNet: readCrore(text, /^\s*Net:/i),
          worldwideGross,
          business: readCrore(text, /^\s*Business/i),
        });
      }
      continue;
    }
    // "👉 #Vrushakarma – 2.75/5"
    for (const match of text.matchAll(/#(\w+)\s*[–-]\s*([0-5](?:\.\d+)?)\s*\/\s*5/g)) {
      data.ratings.push({ tag: match[1], postId: id, postedOn, rating: Number(match[2]) });
    }
  }
  return data;
}

const readDay = cacheNonEmpty(
  async (day: string): Promise<{ loaded: boolean; data: TollyboData }> => {
    const url = new URL(POSTS_URL);
    url.searchParams.set("start_time", `${day}T00:00:00Z`);
    url.searchParams.set("end_time", `${day}T23:59:59Z`);
    url.searchParams.set("max_results", String(MAX_POSTS_PER_DAY));
    url.searchParams.set("exclude", "replies,retweets");
    url.searchParams.set("tweet.fields", "created_at,note_tweet");
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${env.X_BEARER_TOKEN}` },
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error(`X API request failed: ${response.status}`);
    const body = (await response.json()) as {
      data?: { id: string; created_at: string; text: string; note_tweet?: { text: string } }[];
    };
    const posts = (body.data ?? []).map((post) => ({
      id: post.id,
      createdAt: post.created_at,
      text: post.note_tweet?.text ?? post.text,
    }));
    return { loaded: true, data: parsePosts(posts) };
  },
  ["tollybo-day-v1"],
  { revalidate: 365 * 86400 },
  (result) => !result.loaded
);

export const SAVED = snapshot as TollyboData;
const RETRY_AFTER_FAILURE_MS = 30 * 60_000;

// Shared by everything asking at once, so simultaneous readers pay only once.
const daysInMemory = new Map<string, Promise<TollyboData>>();
let pausedUntil = 0;

function getDay(day: string): Promise<TollyboData> {
  const known = daysInMemory.get(day);
  if (known) return known;
  const empty: TollyboData = { figures: [], ratings: [] };
  if (Date.now() < pausedUntil) return Promise.resolve(empty);

  const loading = readDay(day)
    .then((result) => result.data)
    .catch(() => {
      // Out of credit or rate limited: leave X alone for a while.
      pausedUntil = Date.now() + RETRY_AFTER_FAILURE_MS;
      daysInMemory.delete(day);
      return empty;
    });
  daysInMemory.set(day, loading);
  return loading;
}

/** Figures from the last few full days, oldest first, after the shipped copy. */
export async function fetchTollyboData(lookbackDays: number): Promise<TollyboData> {
  if (!env.X_BEARER_TOKEN) return SAVED;
  const count = Math.min(Math.max(lookbackDays, 1), MAX_LOOKBACK_DAYS);
  // Days are UTC and only read once over, so nothing is fetched twice.
  const days = Array.from({ length: count }, (_, index) =>
    new Date(Date.now() - (count - index) * DAY_MS).toISOString().slice(0, 10)
  );
  const results = await Promise.all(days.map(getDay));
  return {
    figures: [...SAVED.figures, ...results.flatMap((result) => result.figures)],
    ratings: [...SAVED.ratings, ...results.flatMap((result) => result.ratings)],
  };
}

/** Whether a hashtag names this film: "AliasRukmini", or the start of a long title. */
export function isFilmTag(
  tag: string,
  postedOn: string,
  film: { title: string; releaseDate: string }
): boolean {
  const days = (Date.parse(postedOn) - Date.parse(film.releaseDate)) / DAY_MS;
  if (!(days >= -3 && days <= MAX_DAYS_AFTER_RELEASE)) return false;
  const name = canonicalizeTeluguRomanization(film.title);
  const tagged = canonicalizeTeluguRomanization(tag);
  if (!name || !tagged) return false;
  return (
    name === tagged ||
    (tagged.length >= MIN_PREFIX_LENGTH && name.startsWith(tagged)) ||
    (name.length >= MIN_PREFIX_LENGTH && tagged.startsWith(name))
  );
}
