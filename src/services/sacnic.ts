import "server-only";
import { cacheNonEmpty } from "@/lib/cache-non-empty";

/**
 * Occupancy, shows and India net from Sacnic (sacnic.com). Its terms allow its
 * tables to be reproduced with attribution, so every use must credit and link
 * the film's page. Verdicts there compare against estimated budgets and
 * contradict T2BLive's, so they aren't read.
 */

const BASE_URL = "https://sacnic.com";
const HEADERS = { "user-agent": "TeluguCinemaUpdatesBot/1.0", accept: "text/html" };
const TIMEOUT_MS = 6000;
// Premieres before day 1 are in the total but not always in the table.
const DAILY_TOTAL_TOLERANCE = 0.15;

export interface SacnicFilm {
  slug: string;
  title: string;
  releaseDate: string;
  /** Crore rupees. */
  indiaNet: number | null;
  worldwideGross: number | null;
}

export interface SacnicDay {
  day: number;
  /** As printed, e.g. "Dec 11". */
  date: string;
  /** India net in crore. */
  net: number;
  occupancy: number | null;
  shows: number | null;
}

export interface BreakdownRow {
  name: string;
  /** As printed, e.g. "₹59.20 L". */
  gross: string;
  /** Percent of the day's gross. */
  share: number;
  tickets: string;
  shows: string;
  occupancy: number | null;
}

export type BreakdownKey = "cities" | "states" | "chains" | "languages" | "formats";

/** Everything Sacnic tracked for one day of a film's run. */
export interface TheatreDay {
  day: number;
  /** As printed, e.g. "Dec 22". */
  date: string;
  /** Set while the day is in progress, e.g. "23:21 IST". */
  liveAsOf: string | null;
  occupancy: number | null;
  shows: number | null;
  /** Headline figures as printed, e.g. { label: "Tickets", value: "1.13 L" }. */
  figures: { label: string; value: string }[];
  periods: { name: string; hours: string; occupancy: number; note: string }[];
  breakdowns: Partial<Record<BreakdownKey, BreakdownRow[]>>;
}

export interface SacnicDetails {
  /** Last day counted in the total. */
  lastDay: number;
  days: SacnicDay[];
  /** The last completed day in full. */
  latest: TheatreDay | null;
  /** Today's shows so far, for films still running. */
  live: TheatreDay | null;
}

export function sacnicFilmUrl(slug: string): string {
  return `${BASE_URL}/movie/${slug}-box-office-collection`;
}

// Sacnic answers 429 after a burst, so back off completely when it does.
const RATE_LIMIT_PAUSE_MS = 15 * 60_000;
let pausedUntil = 0;

async function fetchPage(path: string): Promise<string | null> {
  if (Date.now() < pausedUntil) throw new Error("Sacnic is rate limiting; paused");
  const response = await fetch(`${BASE_URL}${path}`, {
    headers: HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 404) return null;
  if (response.status === 429) pausedUntil = Date.now() + RATE_LIMIT_PAUSE_MS;
  if (!response.ok) throw new Error(`Sacnic request failed: ${response.status}`);
  return response.text();
}

function toText(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;|&#x27;|&rsquo;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toNumber(text: string | null | undefined): number | null {
  const match = text?.match(/\d[\d,]*(?:\.\d+)?/);
  return match ? Number(match[0].replace(/,/g, "")) : null;
}

/** "₹40.07Cr" → 40.07; anything not in crore is ignored. */
function toCrore(text: string | undefined): number | null {
  return text && /₹\s*[\d.,]+\s*Cr/i.test(text) ? toNumber(text) : null;
}

export function parseFilmList(html: string, year: number): SacnicFilm[] {
  const films: SacnicFilm[] = [];
  for (const [row] of html.matchAll(/<tr data-cat="[^"]*" class="row-link"[\s\S]*?<\/tr>/g)) {
    const slug = row.match(/\/movie\/([a-z0-9-]+)-box-office-collection/)?.[1];
    const title = toText(row.match(/class="m-name">([\s\S]*?)<\/div>/)?.[1] ?? "");
    const cells = Array.from(row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g), (cell) => toText(cell[1]));
    // Rank, film, release, budget, India net, worldwide, verdict.
    const released = new Date(`${cells[2]}, ${year} UTC`);
    if (!slug || !title || Number.isNaN(released.getTime())) continue;
    films.push({
      slug,
      title,
      releaseDate: released.toISOString().slice(0, 10),
      indiaNet: toCrore(cells[4]),
      worldwideGross: toCrore(cells[5]),
    });
  }
  return films;
}

export const getSacnicFilms = cacheNonEmpty(
  async (year: number): Promise<SacnicFilm[]> => {
    const html = await fetchPage(`/movie/tollywood-box-office-${year}`);
    return html ? parseFilmList(html, year) : [];
  },
  ["sacnic-films-v1"],
  { revalidate: 3 * 3600 }
);

/** "₹59.20L" → "₹59.20 L", as money is written elsewhere on the site. */
function spaceUnit(text: string): string {
  return text.replace(/(\d)(Cr|L)\b/g, "$1 $2");
}

const FIGURE_LABELS: Record<string, string> = {
  Gross: "Gross",
  Footfalls: "Tickets",
  Shows: "Shows",
  Theatres: "Theatres",
  Cities: "Cities",
  Occupancy: "Occupancy",
  Housefull: "Housefull shows",
};

const BREAKDOWN_KEYS: BreakdownKey[] = ["cities", "states", "chains", "languages", "formats"];

function readBreakdown(section: string): BreakdownRow[] {
  const cell = (row: string, name: string) =>
    toText(row.match(new RegExp(`class="${name}(?: [^"]*)?">([^<]*)`))?.[1] ?? "");
  return Array.from(section.matchAll(/<div class="dd-row(?! dd-head)[^"]*"[^>]*>[\s\S]*?<\/div>/g), ([row]) => ({
    name: cell(row, "dd-name").replace(/\s*\(.*$/, ""),
    gross: spaceUnit(cell(row, "dd-gross")),
    share: toNumber(cell(row, "dd-share")) ?? 0,
    tickets: spaceUnit(cell(row, "dd-tk")),
    shows: cell(row, "dd-sh"),
    occupancy: toNumber(cell(row, "dd-occ")),
  })).filter((row) => row.name && row.gross !== "Gross");
}

/** Reads the expanded panel of one day; `key` is its data-day, e.g. "d12". */
function readTheatreDay(html: string, key: string, day: number): TheatreDay | null {
  const start = html.indexOf(`data-day="${key}"`);
  if (start < 0) return null;
  const end = html.indexOf('<tr class="', start);
  const panel = html.slice(start, end < 0 ? undefined : end);

  const stats = new Map(
    Array.from(
      panel.matchAll(/dd-stat-val">([^<]*)<\/div>\s*<div class="dd-stat-label">([^<]*)</g),
      (match) => [match[2].trim(), spaceUnit(toText(match[1]))]
    )
  );
  if (!stats.size) return null;

  // The day's own row comes just before its panel and carries the date.
  const rowHtml = html.slice(html.lastIndexOf('<tr class="day-row', start), start);
  const breakdowns: TheatreDay["breakdowns"] = {};
  for (const name of BREAKDOWN_KEYS) {
    const from = panel.indexOf(`data-dim="${name}"`);
    if (from < 0) continue;
    const next = panel.indexOf('data-dim="', from + 10);
    const rows = readBreakdown(panel.slice(from, next < 0 ? undefined : next));
    if (rows.length) breakdowns[name] = rows;
  }

  return {
    day,
    date: toText(rowHtml).match(/\b(?!Day )[A-Z][a-z]{2} \d{1,2}\b/)?.[0] ?? "",
    liveAsOf: panel.match(/In progress · as of (\d{1,2}:\d{2} IST)/)?.[1] ?? null,
    occupancy: toNumber(stats.get("Occupancy")),
    shows: toNumber(stats.get("Shows")),
    figures: Object.entries(FIGURE_LABELS).flatMap(([label, shown]) => {
      const value = stats.get(label);
      return value ? [{ label: shown, value }] : [];
    }),
    periods: Array.from(
      panel.matchAll(
        /dd-period-name">([^<]*)<[\s\S]*?dd-period-time">([^<]*)<[\s\S]*?dd-period-occ">([\d.]+)%<[\s\S]*?dd-period-sub">([^<]*)</g
      ),
      (match) => ({
        name: match[1].trim(),
        hours: match[2].trim(),
        occupancy: Number(match[3]),
        note: spaceUnit(toText(match[4])),
      })
    ),
    breakdowns,
  };
}

/**
 * Small films' tables are in lakh rather than crore. The film's total tells
 * which; when neither fits, the daily amounts are dropped.
 */
function withCroreNets(days: SacnicDay[], indiaNet: number): SacnicDay[] {
  const sum = days.reduce((total, item) => total + item.net, 0);
  const divisor = [1, 100].find(
    (unit) => Math.abs(sum / unit / indiaNet - 1) <= DAILY_TOTAL_TOLERANCE
  );
  return divisor ? days.map((item) => ({ ...item, net: item.net / divisor })) : [];
}

/** A day page lists every day so far, with full detail for its own day. */
export function parseDayPage(html: string, lastDay: number, indiaNet: number): SacnicDetails {
  const days: SacnicDay[] = [];
  for (const [row] of html.matchAll(/<tr class="day-row[\s\S]*?<\/tr>/g)) {
    const cells = Array.from(row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g), (cell) => toText(cell[1]));
    const day = Number(cells[0]?.match(/^Day (\d+)/)?.[1]);
    const net = toNumber(cells[2]);
    if (!day || day > lastDay || net === null) continue;
    days.push({
      day,
      date: cells[1] ?? "",
      net,
      occupancy: toNumber(cells[4]?.match(/[\d.]+% occ/)?.[0]),
      shows: toNumber(cells[4]?.match(/[\d,]+ shows/)?.[0]),
    });
  }

  const latest = readTheatreDay(html, `d${lastDay}`, lastDay);
  const ownDay = days.find((item) => item.day === lastDay);
  if (ownDay && ownDay.occupancy === null && latest) {
    ownDay.occupancy = latest.occupancy;
    ownDay.shows = latest.shows;
  }

  return {
    lastDay,
    days: withCroreNets(days, indiaNet).sort((a, b) => a.day - b.day),
    latest,
    live: null,
  };
}

async function loadDetails(slug: string, indiaNet: number): Promise<SacnicDetails | null> {
  const filmPage = await fetchPage(`/movie/${slug}-box-office-collection`);
  const lastDay = filmPage?.match(/Total India Net \(D\d+–D(\d+)\)/)?.[1];
  if (!lastDay) return null;
  const dayPage = await fetchPage(`/day/${slug}-day-${lastDay}`);
  if (!dayPage) return null;
  const liveDay = Number(lastDay) + 1;
  return {
    ...parseDayPage(dayPage, Number(lastDay), indiaNet),
    live: readTheatreDay(filmPage ?? "", `live${liveDay}`, liveDay),
  };
}

// Short, because films still running have figures for the day in progress.
const getRunningDetails = cacheNonEmpty(
  loadDetails,
  ["sacnic-details-v3"],
  { revalidate: 30 * 60 },
  (details) => details === null
);

const getFinishedDetails = cacheNonEmpty(
  loadDetails,
  ["sacnic-finished-v3"],
  { revalidate: 30 * 86400 },
  (details) => details === null
);

const MAX_RUN_DAYS = 45;

/** Daily occupancy and India net for one film, or null when unavailable. */
export async function getSacnicDetails(
  film: SacnicFilm,
  todayIso: string
): Promise<SacnicDetails | null> {
  if (!film.indiaNet) return null;
  const age = (Date.parse(todayIso) - Date.parse(film.releaseDate)) / 86_400_000;
  const load = age <= MAX_RUN_DAYS ? getRunningDetails : getFinishedDetails;
  return load(film.slug, film.indiaNet).catch(() => null);
}
