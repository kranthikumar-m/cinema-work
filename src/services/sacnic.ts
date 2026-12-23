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
const MAX_CITIES = 10;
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

export interface SacnicDetails {
  /** Last day counted in the total. */
  lastDay: number;
  days: SacnicDay[];
  latest: { occupancy: number; shows: number | null; tickets: string | null } | null;
  cities: { name: string; share: number; occupancy: number | null }[];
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

function toNumber(text: string | undefined): number | null {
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

function readStat(html: string, label: string): string | null {
  const pattern = new RegExp(
    String.raw`dd-stat-val">([^<]*)</div>\s*<div class="dd-stat-label">${label}<`
  );
  return html.match(pattern)?.[1].trim() || null;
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

  const occupancy = toNumber(readStat(html, "Occupancy") ?? undefined);
  const shows = toNumber(readStat(html, "Shows") ?? undefined);
  const ownDay = days.find((item) => item.day === lastDay);
  if (ownDay && ownDay.occupancy === null) {
    ownDay.occupancy = occupancy;
    ownDay.shows = shows;
  }

  const cityList = html.match(/data-dim="cities"[\s\S]*?(?=data-dim="|<\/table>)/)?.[0] ?? "";
  const cities = Array.from(
    cityList.matchAll(/dd-rank">\d+<\/span><span class="dd-name">([^<]+)[\s\S]*?dd-share">([\d.]+)%(?:(?!dd-rank)[\s\S])*?dd-occ[^>]*>([\d.]+)?/g),
    (match) => ({
      name: match[1].replace(/\s*\(.*$/, "").trim(),
      share: Number(match[2]),
      occupancy: match[3] ? Number(match[3]) : null,
    })
  );

  return {
    lastDay,
    days: withCroreNets(days, indiaNet).sort((a, b) => a.day - b.day),
    latest: occupancy === null ? null : { occupancy, shows, tickets: readStat(html, "Footfalls") },
    cities: cities.slice(0, MAX_CITIES),
  };
}

async function loadDetails(slug: string, indiaNet: number): Promise<SacnicDetails | null> {
  const filmPage = await fetchPage(`/movie/${slug}-box-office-collection`);
  const lastDay = filmPage?.match(/Total India Net \(D\d+–D(\d+)\)/)?.[1];
  if (!lastDay) return null;
  const dayPage = await fetchPage(`/day/${slug}-day-${lastDay}`);
  return dayPage ? parseDayPage(dayPage, Number(lastDay), indiaNet) : null;
}

const getRunningDetails = cacheNonEmpty(
  loadDetails,
  ["sacnic-details-v2"],
  { revalidate: 6 * 3600 },
  (details) => details === null
);

const getFinishedDetails = cacheNonEmpty(
  loadDetails,
  ["sacnic-finished-v2"],
  { revalidate: 30 * 86400 },
  (details) => details === null
);

const MAX_RUN_DAYS = 75;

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
