import "server-only";
import { cache } from "react";
import { getWatchProviderList } from "@/services/tmdb";
import { getIndianTodayIsoDate } from "@/lib/date";
import { getTeluguTitleSimilarityScore, normalizeMovieTitle } from "@/lib/title-matching";

/**
 * Scrapes 123telugu's OTT page ("Current & Upcoming OTT Releases" and "Recent
 * Weeks' OTT Releases") to learn which Telugu films are streaming on which
 * Indian OTT platform — data TMDB's IN watch providers often lack. Platform
 * names are resolved to TMDB provider logos. India only. Cached, with graceful
 * empty-list fallbacks.
 */

const OTT_URL = "https://www.123telugu.com/videos/ott";

export interface OttProvider {
  name: string;
  logoPath: string | null;
  /** The film's own page on the platform, when known. */
  watchUrl?: string | null;
  /** ISO date the film lands on the platform, when known. */
  date?: string | null;
}

interface TeluguOttEntry {
  title: string;
  normalizedTitle: string;
  platform: string;
  /** e.g. "Telugu Film", "Hindi Film - Telugu Dub", "Telugu Series". */
  descriptor: string | null;
  /** ISO date the title lands on the platform, when the page lists one. */
  date: string | null;
  url: string | null;
}

export type OttLanguage = "telugu" | "dub" | "other";

export interface OttCalendarEntry {
  title: string;
  descriptor: string | null;
  language: OttLanguage;
  platform: string;
  logoPath: string | null;
  date: string | null;
  url: string | null;
  /** `url`, only when it really opens the film on the named platform. */
  watchUrl: string | null;
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};

// "Sep 2" → ISO date. The page omits the year, so pick the year that keeps the
// date within six months of today (recent releases and near-future ones).
function parseOttDate(raw: string, today = new Date()): string | null {
  const match = raw.trim().match(/^([A-Za-z]{3,4})\.?\s+(\d{1,2})$/);
  if (!match) return null;
  const month = MONTHS[match[1].toLowerCase()];
  const day = Number(match[2]);
  if (month === undefined || !day || day > 31) return null;
  let year = today.getUTCFullYear();
  const diff = month - today.getUTCMonth();
  if (diff > 6) year -= 1;
  else if (diff < -6) year += 1;
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function classifyLanguage(descriptor: string | null): OttLanguage {
  if (!descriptor) return "other";
  if (/dub/i.test(descriptor)) return "dub";
  if (/telugu/i.test(descriptor)) return "telugu";
  return "other";
}

// The page's links are entered by hand: some "Netflix" rows point to Prime Video,
// Instagram, a trailer or "#". Only a link to the named platform is a watch link.
const PLATFORM_HOSTS: [RegExp, string[]][] = [
  [/netflix/i, ["netflix.com"]],
  [/prime/i, ["primevideo.com", "amazon.in", "amazon.com"]],
  [/hotstar|jio/i, ["hotstar.com", "jiohotstar.com"]],
  [/zee/i, ["zee5.com", "zee5.onelink.me"]],
  [/etv/i, ["etvwin.com"]],
  [/sony/i, ["sonyliv.com"]],
  [/aha/i, ["aha.video"]],
  [/sun\s*nxt/i, ["sunnxt.com"]],
];

function parseWebUrl(url: string | null): URL | null {
  if (!url) return null;
  try {
    const parsed = new URL(decodeEntities(url));
    return /^https?:$/.test(parsed.protocol) ? parsed : null;
  } catch {
    return null;
  }
}

function isOnHost(url: URL, hosts: string[]): boolean {
  return hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

function toWatchUrl(platform: string, url: string | null): string | null {
  const parsed = parseWebUrl(url);
  const hosts = PLATFORM_HOSTS.find(([name]) => name.test(platform))?.[1];
  if (!parsed || !hosts) return null;
  if (!isOnHost(parsed, hosts) || parsed.pathname === "/") return null;

  for (const key of Array.from(parsed.searchParams.keys())) {
    if (/^(utm_|ref_?$|trkid$|share|s$)/i.test(key)) parsed.searchParams.delete(key);
  }
  parsed.protocol = "https:";
  return parsed.toString();
}

/** The row's link, unless it opens a different streaming service. */
function toRowUrl(platform: string, url: string | null): string | null {
  const watchUrl = toWatchUrl(platform, url);
  if (watchUrl) return watchUrl;
  const parsed = parseWebUrl(url);
  const opensAnotherService =
    parsed && isOnHost(parsed, PLATFORM_HOSTS.flatMap(([, hosts]) => hosts));
  return parsed && !opensAnotherService ? parsed.toString() : null;
}

function normKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c)))
    .replace(/&#x([0-9a-f]+);/gi, (_, c) => String.fromCharCode(Number.parseInt(c, 16)));
}

function cleanText(value: string): string {
  return decodeEntities(value.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function parseOttPage(html: string): TeluguOttEntry[] {
  const out: TeluguOttEntry[] = [];
  const tableRe = /<table class="t123-table">([\s\S]*?)<\/table>/gi;
  for (const table of html.matchAll(tableRe)) {
    const rowRe = /<tr>([\s\S]*?)<\/tr>/gi;
    for (const row of table[1].matchAll(rowRe)) {
      const body = row[1];
      const platformMatch = body.match(/<span class="t123-platform">([\s\S]*?)<\/span>/i);
      if (!platformMatch) continue;
      const anchorMatch = body.match(/<a[^>]*?href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      const rawTitle = anchorMatch ? anchorMatch[2] : body.match(/<td[^>]*>([\s\S]*?)<\/td>/i)?.[1] ?? "";
      const fullTitle = cleanText(rawTitle);
      // Split off the trailing descriptor, e.g. "(Telugu Film)" / "(Hindi Film - Telugu Dub)".
      const descriptorMatch = fullTitle.match(/\(([^)]*)\)\s*$/);
      const title = fullTitle.replace(/\s*\([^)]*\)\s*$/, "").trim();
      const platform = cleanText(platformMatch[1]);
      if (!title || !platform) continue;
      // Skip "(Overseas)" markers — those aren't Indian OTT availability.
      if (/overseas/i.test(platform)) continue;
      const dateMatch = body.match(/<td class="t123-date">([\s\S]*?)<\/td>/i);
      out.push({
        title,
        normalizedTitle: normalizeMovieTitle(title),
        platform,
        descriptor: descriptorMatch ? descriptorMatch[1].trim() : null,
        date: dateMatch ? parseOttDate(cleanText(dateMatch[1])) : null,
        url: anchorMatch ? anchorMatch[1] : null,
      });
    }
  }
  return out;
}

const getTeluguOttReleases = cache(async (): Promise<TeluguOttEntry[]> => {
  try {
    const res = await fetch(OTT_URL, {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36",
        "accept-language": "en-US,en;q=0.9",
      },
      next: { revalidate: 21600 },
    });
    if (!res.ok) return [];
    return parseOttPage(await res.text());
  } catch {
    return [];
  }
});

// Maps a normalized provider name → its TMDB logo, for IN providers.
const getIndiaProviderLogos = cache(
  async (): Promise<Map<string, { name: string; logoPath: string }>> => {
    try {
      const list = (await getWatchProviderList("IN")).results ?? [];
      const map = new Map<string, { name: string; logoPath: string }>();
      for (const provider of list) {
        if (!provider.provider_name || !provider.logo_path) continue;
        map.set(normKey(provider.provider_name), {
          name: provider.provider_name,
          logoPath: provider.logo_path,
        });
      }
      return map;
    } catch {
      return new Map();
    }
  }
);

// 123telugu platform spelling → TMDB provider key (only where they diverge).
const PLATFORM_ALIASES: Record<string, string> = {
  primevideo: "amazonprimevideo",
  amazonprime: "amazonprimevideo",
  hotstar: "jiohotstar",
  disneyhotstar: "jiohotstar",
  disneyplushotstar: "jiohotstar",
  jiocinema: "jiohotstar",
  appletvplus: "appletv",
  appletv: "appletv",
};

function resolvePlatform(
  platform: string,
  logos: Map<string, { name: string; logoPath: string }>
): OttProvider {
  const key = normKey(platform);
  const aliased = PLATFORM_ALIASES[key] ?? key;
  const hit =
    logos.get(aliased) ??
    logos.get(key) ??
    [...logos.values()].find((v) => {
      const n = normKey(v.name);
      return n === aliased || n.includes(key) || key.includes(n);
    });
  return { name: hit?.name ?? platform, logoPath: hit?.logoPath ?? null };
}

// Films reach streaming within roughly a year of release; anything older with
// the same title is a different film.
const MAX_DAYS_AFTER_RELEASE = 400;
const MAX_DAYS_BEFORE_RELEASE = 7;
export const OTT_TITLE_MIN_SCORE = 0.85;
const LANGUAGE_CODES: Record<string, string> = {
  telugu: "te", hindi: "hi", tamil: "ta", malayalam: "ml", kannada: "kn",
  bengali: "bn", marathi: "mr", english: "en", korean: "ko", japanese: "ja",
};

// Only films map to TMDB movies. Series, talk shows and short films on the
// tracker often share a title with an unrelated feature film.
export function isOttFilm(entry: Pick<TeluguOttEntry, "descriptor">): boolean {
  return !/series|show|short/i.test(entry.descriptor ?? "");
}

/** The original language a tracker row names, as a TMDB code. */
export function getOttLanguageCode(descriptor: string | null): string | null {
  const name = descriptor?.match(/[a-z]+/i)?.[0].toLowerCase() ?? "";
  return LANGUAGE_CODES[name] ?? null;
}

export function isPlausibleOttRelease(releaseDate: string, ottDate: string): boolean {
  const days = (Date.parse(ottDate) - Date.parse(releaseDate)) / 86_400_000;
  return days >= -MAX_DAYS_BEFORE_RELEASE && days <= MAX_DAYS_AFTER_RELEASE;
}

export function scoreOttTitle(ottTitle: string, title: string): number {
  // The tracker shortens subtitles ("Ramayana" for "Ramayana: Rise of a Legend").
  const short = normalizeMovieTitle(ottTitle);
  if (short && normalizeMovieTitle(title).startsWith(`${short} `)) return OTT_TITLE_MIN_SCORE;
  return getTeluguTitleSimilarityScore(ottTitle, title);
}

interface OttMovieIdentity {
  /** The title plus any alternative spellings and dubbed titles. */
  titles: string[];
  releaseDate: string | null;
  /** TMDB original-language code. */
  language: string;
}

function isSameFilm(entry: TeluguOttEntry, movie: OttMovieIdentity): boolean {
  if (!isOttFilm(entry)) return false;
  const isExact = movie.titles.some(
    (title) => normalizeMovieTitle(title) === entry.normalizedTitle
  );
  if (!movie.releaseDate) return isExact;

  const ottDate = entry.date ?? getIndianTodayIsoDate();
  if (!isPlausibleOttRelease(movie.releaseDate, ottDate)) return false;
  // TMDB sometimes mislabels the language, so an exact title is enough.
  if (isExact) return true;
  return (
    getOttLanguageCode(entry.descriptor) === movie.language &&
    movie.titles.some((title) => scoreOttTitle(entry.title, title) >= OTT_TITLE_MIN_SCORE)
  );
}

/**
 * India OTT providers for a movie, sourced from 123telugu and given TMDB logos,
 * with a link to the film on the platform when the tracker has a sound one.
 */
export async function getMovieIndiaOttProviders(
  movie: OttMovieIdentity
): Promise<OttProvider[]> {
  const [entries, logos] = await Promise.all([
    getTeluguOttReleases(),
    getIndiaProviderLogos(),
  ]);

  const byPlatform = new Map<string, OttProvider>();
  for (const entry of entries) {
    if (!isSameFilm(entry, movie)) continue;
    const provider = resolvePlatform(entry.platform, logos);
    const key = normKey(provider.name);
    const known = byPlatform.get(key);
    byPlatform.set(key, {
      ...provider,
      watchUrl: known?.watchUrl ?? toWatchUrl(entry.platform, entry.url),
      date: known?.date ?? entry.date,
    });
  }
  return Array.from(byPlatform.values());
}

/**
 * The full OTT calendar (recent weeks + upcoming) with platform logos, for the
 * homepage "OTT Releases" widget. Telugu films first, then Telugu dubs.
 */
export async function getTeluguOttCalendar(): Promise<OttCalendarEntry[]> {
  const [entries, logos] = await Promise.all([getTeluguOttReleases(), getIndiaProviderLogos()]);
  const seen = new Set<string>();
  const out: OttCalendarEntry[] = [];
  for (const entry of entries) {
    const key = `${entry.normalizedTitle}|${normKey(entry.platform)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const provider = resolvePlatform(entry.platform, logos);
    out.push({
      title: entry.title,
      descriptor: entry.descriptor,
      language: classifyLanguage(entry.descriptor),
      platform: provider.name,
      logoPath: provider.logoPath,
      date: entry.date,
      url: toRowUrl(entry.platform, entry.url),
      watchUrl: toWatchUrl(entry.platform, entry.url),
    });
  }
  return out;
}
