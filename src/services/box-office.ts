import "server-only";
import { cache } from "react";
import snapshot from "@/data/box-office-snapshot.json";
import sacnicSnapshot from "@/data/sacnic-snapshot.json";
import t2bSnapshot from "@/data/t2blive-snapshot.json";
import { cacheNonEmpty } from "@/lib/cache-non-empty";
import { getIndianCurrentYear, getIndianTodayIsoDate } from "@/lib/date";
import { getTeluguTitleSimilarityScore } from "@/lib/title-matching";
import { getBoxOfficeViews, type BoxOfficeView } from "@/services/community";
import {
  getSacnicDetails,
  getSacnicFilms,
  type SacnicDetails,
  type SacnicFilm,
  sacnicFilmUrl,
} from "@/services/sacnic";
import { getTollyboData, isFilmTag, tollyboPostUrl } from "@/services/tollybo";
import { combineReports, getT2bReports, type T2bReport } from "@/services/t2blive";
import { getValidatedTeluguCatalog } from "@/services/telugu-movies";
import { searchMovies } from "@/services/tmdb";
import { fetchWikipediaPageHtml } from "@/services/wikipedia";
import type { Movie } from "@/types/tmdb";

/**
 * Box office tables. In order of trust: editor entries, T2BLive's reports, then
 * Wikipedia's sourced lists, which also cover older films, then Sacnic, which
 * adds small films. TMDB's revenue field isn't used: it covers few Telugu films
 * and some values are far off. Dated copies of the sources ship with the app, so the pages still work when a
 * source can't be reached.
 */

export type BoxOfficeSource = "editor" | "t2blive" | "wikipedia" | "sacnic";

export interface BoxOfficeEntry {
  title: string;
  /** Display figure, e.g. "₹330–337 Cr". */
  gross: string;
  /** Lower bound in the table's own unit, for ordering and the bars. */
  amount: number;
  year: number | null;
  movieId: number | null;
  posterPath: string | null;
  releaseDate: string | null;
  /** Wikipedia when absent. */
  source?: BoxOfficeSource;
  editorNote?: string | null;
  /** From T2BLive: the distributors' share, e.g. "₹95.3 Cr". */
  share?: string;
  /** Share as a percentage of the break-even target. */
  recovery?: number | null;
  verdict?: string | null;
  /** Days covered while the film is still running. */
  days?: number | null;
}

interface BoxOfficeList {
  /** ISO date the figures were read. */
  asOf: string;
  entries: BoxOfficeEntry[];
}

type RegionKey = "allTime" | "openings" | "india" | "teluguStates" | "northAmerica";

interface BoxOfficeData {
  complete: boolean;
  years: Record<string, BoxOfficeList>;
  regions: Partial<Record<RegionKey, BoxOfficeList>>;
}

const ALL_TIME_PAGE = "List of highest-grossing Telugu films";
const REGION_HEADINGS: Record<RegionKey, RegExp> = {
  allTime: /^highest-grossing films$/i,
  openings: /^highest-grossing films by opening day$/i,
  india: /^india$/i,
  teluguStates: /^andhra pradesh and telangana$/i,
  northAmerica: /^north america$/i,
};
const YEAR_HEADING = /box office/i;
const TITLE_MIN_SCORE = 0.85;
const SEARCH_BATCH = 10;
// Rough on purpose: only used to spot figures that are several times too high.
const APPROX_CRORE_PER_MILLION_USD = 8;

const HEADING_OR_TABLE =
  /<h([2-4])[^>]*>([\s\S]*?)<\/h\1>|<table class="[^"]*wikitable[^"]*"[^>]*>([\s\S]*?)<\/table>/g;

function toText(html: string): string {
  return html
    .replace(/<(style|sup)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/\[\s*edit[^\]]*\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseAmount(text: string): number | null {
  const match = text.match(/(\d[\d,]*(?:\.\d+)?)/);
  return match ? Number(match[1].replace(/,/g, "")) : null;
}

/** "₹330–336.85 crore" → "₹330–337 Cr", "$18.573 million" → "$18.6M". */
export function formatGross(text: string): string {
  const rounded = text.replace(/\d[\d,]*(?:\.\d+)?/g, (raw) => {
    const value = Number(raw.replace(/,/g, ""));
    return value.toLocaleString("en-IN", { maximumFractionDigits: value >= 100 ? 0 : 1 });
  });
  return rounded
    .replace(/\s*crores?/i, " Cr")
    .replace(/\s*million/i, "M")
    .replace(/[#†‡*]/g, "")
    .trim();
}

function parseTable(tableHtml: string, defaultYear: number | null): BoxOfficeEntry[] {
  const entries: BoxOfficeEntry[] = [];
  // Tied films share one tall gross cell, which only the first row contains.
  let sharedGross = { text: "", rowsLeft: 0 };
  for (const row of tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cellMatches = Array.from(row[1].matchAll(/<t[hd]([^>]*)>([\s\S]*?)<\/t[hd]>/g));
    const cells = cellMatches.map((match) => match[2]);
    // Merged cells shift the columns, so find each value by its content.
    const title = toText(cells.find((cell) => /<i>/i.test(cell)) ?? "");
    const grossCell = cellMatches.find((match) => /^(₹|\$).*\d/.test(toText(match[2])));
    if (grossCell) {
      const rowspan = Number(grossCell[1].match(/rowspan="?(\d+)/i)?.[1] ?? 1);
      sharedGross = { text: toText(grossCell[2]), rowsLeft: rowspan };
    }
    const gross = sharedGross.rowsLeft > 0 ? sharedGross.text : null;
    sharedGross.rowsLeft -= 1;
    const amount = gross ? parseAmount(gross) : null;
    if (!title || !gross || !amount) continue;

    const year = cells.map(toText).find((text) => /^(19|20)\d{2}$/.test(text));
    entries.push({
      title,
      gross: formatGross(gross),
      amount,
      year: year ? Number(year) : defaultYear,
      movieId: null,
      posterPath: null,
      releaseDate: null,
    });
  }
  return entries;
}

function findTable(html: string, heading: RegExp, defaultYear: number | null = null) {
  let currentHeading = "";
  for (const match of html.matchAll(HEADING_OR_TABLE)) {
    if (match[1]) {
      currentHeading = toText(match[2]);
    } else if (heading.test(currentHeading)) {
      const entries = parseTable(match[3], defaultYear);
      if (entries.length) return entries;
    }
  }
  return [];
}

function pickMovie(entry: BoxOfficeEntry, candidates: Movie[]): Movie | null {
  const sameYear = candidates.filter((movie) => {
    const year = Number(movie.release_date?.slice(0, 4));
    return entry.year === null || Math.abs(year - entry.year) <= 1;
  });
  const matches = sameYear
    .map((movie) => ({
      movie,
      score: getTeluguTitleSimilarityScore(entry.title, movie.title),
      isTelugu: movie.original_language === "te",
    }))
    .filter(({ score }) => score >= TITLE_MIN_SCORE)
    .sort(
      (a, b) =>
        Number(b.isTelugu) - Number(a.isTelugu) ||
        b.score - a.score ||
        b.movie.popularity - a.movie.popularity
    );
  if (matches.length) return matches[0].movie;

  // TMDB's search also knows alternative spellings ("Atharintiki Daaredi"), so a
  // lone Telugu result from the right year is the film.
  const telugu = sameYear.filter((movie) => movie.original_language === "te");
  return telugu.length === 1 ? telugu[0] : null;
}

/** Links rows to our movie pages; each distinct film is looked up once. */
async function attachMovies(lists: BoxOfficeEntry[][]): Promise<void> {
  const byFilm = new Map<string, BoxOfficeEntry[]>();
  for (const entry of lists.flat()) {
    const key = `${entry.title}|${entry.year}`;
    byFilm.set(key, [...(byFilm.get(key) ?? []), entry]);
  }

  const films = Array.from(byFilm.values());
  for (let i = 0; i < films.length; i += SEARCH_BATCH) {
    await Promise.all(
      films.slice(i, i + SEARCH_BATCH).map(async (entries) => {
        const found = await searchMovies(entries[0].title).catch(() => null);
        const movie = pickMovie(entries[0], found?.results ?? []);
        if (!movie) return;
        for (const entry of entries) {
          entry.movieId = movie.id;
          entry.posterPath = movie.poster_path;
          entry.releaseDate = movie.release_date || null;
        }
      })
    );
  }
}

export async function buildBoxOfficeData(
  currentYear: number,
  asOf: string
): Promise<BoxOfficeData> {
  const [allTimePage, ...yearPages] = await Promise.all([
    fetchWikipediaPageHtml(ALL_TIME_PAGE).catch(() => null),
    ...[currentYear, currentYear - 1].map((year) =>
      fetchWikipediaPageHtml(`List of Telugu films of ${year}`).catch(() => null)
    ),
  ]);

  const regions: BoxOfficeData["regions"] = {};
  if (allTimePage) {
    for (const [key, heading] of Object.entries(REGION_HEADINGS) as [RegionKey, RegExp][]) {
      const entries = findTable(allTimePage.text, heading);
      if (entries.length) regions[key] = { asOf, entries };
    }
  }
  const years: BoxOfficeData["years"] = {};
  [currentYear, currentYear - 1].forEach((year, index) => {
    const page = yearPages[index];
    const entries = page ? findTable(page.text, YEAR_HEADING, year) : [];
    if (entries.length) years[year] = { asOf, entries };
  });

  await attachMovies(
    [...Object.values(regions), ...Object.values(years)].map((list) => list.entries)
  );

  return {
    // This year's table only appears once the year's first films have earned.
    complete: Boolean(regions.allTime && years[currentYear - 1]),
    years,
    regions,
  };
}

const getCachedBoxOfficeData = cacheNonEmpty(
  (currentYear: number) => buildBoxOfficeData(currentYear, getIndianTodayIsoDate()),
  ["box-office-v2"],
  { revalidate: 86400 },
  (data) => !data.complete
);

const SAVED = snapshot as unknown as BoxOfficeData;

const getBoxOfficeData = cache(async (): Promise<BoxOfficeData> => {
  const live = await getCachedBoxOfficeData(getIndianCurrentYear()).catch(() => null);
  return {
    complete: true,
    years: { ...SAVED.years, ...live?.years },
    regions: { ...SAVED.regions, ...live?.regions },
  };
});

// --- T2BLive figures --------------------------------------------------------

/** A report with what's needed to list the film. */
export interface FilmReport extends T2bReport {
  title: string;
  posterPath: string | null;
  releaseDate: string;
}

const SAVED_REPORTS = t2bSnapshot as unknown as { savedOn: string; reports: FilmReport[] };

/** Amounts in crore; very small ones read better in lakh (a hundredth). */
export function formatCrore(amount: number): string {
  if (amount > 0 && amount < 0.1) return `₹${Math.max(1, Math.round(amount * 100))} L`;
  return formatGross(`₹${amount} crore`);
}

/** To two decimals, as reported; for the full report's tables. */
export function formatCroreExact(amount: number): string {
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })} Cr`;
}

/** The newest report for each film, by movie id. */
const getFilmReports = cache(async (): Promise<Map<number, FilmReport>> => {
  const [catalog, data] = await Promise.all([
    getValidatedTeluguCatalog().catch(() => [] as Movie[]),
    getBoxOfficeData(),
  ]);
  const films = new Map<number, { id: number; title: string; release_date: string; poster_path: string | null }>();
  // The yearly tables add films TMDB files under another language.
  for (const entry of Object.values(data.years).flatMap((list) => list.entries)) {
    if (entry.movieId && entry.releaseDate) {
      films.set(entry.movieId, {
        id: entry.movieId,
        title: entry.title,
        release_date: entry.releaseDate,
        poster_path: entry.posterPath,
      });
    }
  }
  for (const movie of catalog) if (movie.release_date) films.set(movie.id, movie);

  const live = await getT2bReports(Array.from(films.values()), SAVED_REPORTS.savedOn);
  const reports = new Map(SAVED_REPORTS.reports.map((report) => [report.movieId, report]));
  for (const report of live) {
    const film = films.get(report.movieId);
    const known = reports.get(report.movieId);
    if (!film) continue;
    const current: FilmReport = {
      ...report,
      title: film.title,
      posterPath: film.poster_path,
      releaseDate: film.release_date,
    };
    reports.set(report.movieId, known ? combineReports([known, current]) : current);
  }
  // One spelling everywhere: the lists' titles over TMDB's.
  for (const entry of Object.values(data.years).flatMap((list) => list.entries)) {
    const report = entry.movieId ? reports.get(entry.movieId) : undefined;
    if (report) reports.set(report.movieId, { ...report, title: entry.title });
  }
  return reports;
});

// --- Sacnic figures ---------------------------------------------------------

/** A Sacnic film matched to its TMDB entry. */
export interface MatchedSacnicFilm extends SacnicFilm {
  movieId: number;
  posterPath: string | null;
}

const SAVED_SACNIC = sacnicSnapshot as unknown as MatchedSacnicFilm[];
const SACNIC_DATE_TOLERANCE_DAYS = 10;

function matchSacnicFilms(films: SacnicFilm[], catalog: Movie[]): MatchedSacnicFilm[] {
  const matched: MatchedSacnicFilm[] = [];
  for (const film of films) {
    const best = catalog
      .filter((movie) => {
        const days = (Date.parse(movie.release_date) - Date.parse(film.releaseDate)) / 86_400_000;
        return Math.abs(days) <= SACNIC_DATE_TOLERANCE_DAYS;
      })
      .map((movie) => ({ movie, score: getTeluguTitleSimilarityScore(film.title, movie.title) }))
      .sort((a, b) => b.score - a.score)[0];
    if (best && best.score >= TITLE_MIN_SCORE) {
      matched.push({ ...film, movieId: best.movie.id, posterPath: best.movie.poster_path });
    }
  }
  return matched;
}

/** This year's Sacnic films, by movie id. */
const getMatchedSacnicFilms = cache(async (): Promise<Map<number, MatchedSacnicFilm>> => {
  const [films, catalog] = await Promise.all([
    getSacnicFilms(getIndianCurrentYear()).catch(() => [] as SacnicFilm[]),
    getValidatedTeluguCatalog().catch(() => [] as Movie[]),
  ]);
  const byMovie = new Map(SAVED_SACNIC.map((film) => [film.movieId, film]));
  for (const film of matchSacnicFilms(films, catalog)) byMovie.set(film.movieId, film);
  return byMovie;
});

/** Adds films that no other source lists. */
function addSacnicFilms(
  entries: BoxOfficeEntry[],
  films: MatchedSacnicFilm[],
  limit: number
): BoxOfficeEntry[] {
  const listed = new Set(entries.map((entry) => entry.movieId));
  const added = films.flatMap((film): BoxOfficeEntry[] =>
    film.worldwideGross && !listed.has(film.movieId)
      ? [
          {
            title: film.title,
            gross: formatCrore(film.worldwideGross),
            amount: film.worldwideGross,
            year: Number(film.releaseDate.slice(0, 4)),
            movieId: film.movieId,
            posterPath: film.posterPath,
            releaseDate: film.releaseDate,
            source: "sacnic",
          },
        ]
      : []
  );
  return [...entries, ...added].sort((a, b) => b.amount - a.amount).slice(0, limit);
}

function toReportEntry(
  report: FilmReport,
  amount: number,
  listed?: BoxOfficeEntry
): BoxOfficeEntry {
  return {
    title: listed?.title ?? report.title,
    gross: formatCrore(amount),
    amount,
    year: Number(report.releaseDate.slice(0, 4)),
    movieId: report.movieId,
    posterPath: listed?.posterPath ?? report.posterPath,
    releaseDate: report.releaseDate,
    source: "t2blive",
    share: formatCrore(report.worldwideShare),
    recovery: report.recovery,
    verdict: report.verdict,
    days: report.days,
  };
}

/** Puts T2BLive's figures over the listed ones and adds the films it covers. */
function mergeReports(
  entries: BoxOfficeEntry[],
  reports: FilmReport[],
  readAmount: (report: FilmReport) => number | null,
  limit: number
): BoxOfficeEntry[] {
  const byMovie = new Map(entries.map((entry) => [entry.movieId, entry]));
  const merged = [...entries];
  for (const report of reports) {
    const amount = readAmount(report);
    if (!amount) continue;
    const listed = byMovie.get(report.movieId);
    const entry = toReportEntry(report, amount, listed);
    if (listed) merged[merged.indexOf(listed)] = entry;
    else merged.push(entry);
  }
  return merged.sort((a, b) => b.amount - a.amount).slice(0, limit);
}

function toEditorEntry(view: BoxOfficeView): BoxOfficeEntry {
  const isCrore = /\bcr/i.test(view.worldwideGross);
  return {
    title: view.movieTitle,
    gross: view.worldwideGross,
    amount: isCrore ? parseAmount(view.worldwideGross) ?? 0 : 0,
    year: view.releaseDate ? Number(view.releaseDate.slice(0, 4)) : null,
    movieId: view.movieId,
    posterPath: view.posterPath,
    releaseDate: view.releaseDate,
    editorNote: view.note,
    source: "editor",
  };
}

/** Replaces matching rows with editor figures, and adds the editors' own films. */
function mergeEditorEntries(
  entries: BoxOfficeEntry[],
  editorEntries: BoxOfficeEntry[],
  canAdd: (entry: BoxOfficeEntry) => boolean
): BoxOfficeEntry[] {
  const byMovie = new Map(editorEntries.map((entry) => [entry.movieId, entry]));
  const merged = entries.map((entry) => {
    const edited = entry.movieId ? byMovie.get(entry.movieId) : undefined;
    if (!edited) return entry;
    return {
      ...entry,
      ...edited,
      amount: edited.amount || entry.amount,
      posterPath: edited.posterPath ?? entry.posterPath,
      releaseDate: edited.releaseDate ?? entry.releaseDate,
    };
  });
  const listed = new Set(merged.map((entry) => entry.movieId));
  const added = editorEntries.filter((entry) => !listed.has(entry.movieId) && canAdd(entry));
  if (!byMovie.size) return merged;
  return [...merged, ...added].sort((a, b) => b.amount - a.amount);
}

export interface BoxOfficeTable extends BoxOfficeList {
  /** URL value, e.g. "2026" or "india". */
  view: string;
  label: string;
  title: string;
  /** What the figures measure. */
  measure: string;
  /** Column heading for the figures. */
  unit: string;
  /** A line under the title. */
  summary?: string;
}

/** Distributors' profit or loss for each film of the past year, best first. */
function buildHitsAndFlops(reports: FilmReport[], today: string): BoxOfficeTable {
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const entries: BoxOfficeEntry[] = [];
  for (const report of reports) {
    if (report.releaseDate < yearAgo || !report.breakEven || report.recovery === null) continue;
    // A film still running can recover, so its loss isn't settled yet.
    if (report.days !== null && report.recovery < 100) continue;
    const profit = report.worldwideShare - report.breakEven;
    const sign = profit < 0 ? "−" : "+";
    entries.push({
      ...toReportEntry(report, profit),
      gross: `${sign}${formatCrore(Math.abs(profit))}`,
    });
  }
  entries.sort((a, b) => b.amount - a.amount);
  const profitable = entries.filter((entry) => entry.amount >= 0).length;
  return {
    view: "hits-flops",
    label: "Hits & Flops",
    title: "Hits and flops of the past year",
    measure: "Share minus break-even target",
    unit: "Profit or loss",
    summary: `${profitable} made money for their distributors, ${entries.length - profitable} did not. Films still running join once they break even.`,
    asOf: reports.map((report) => report.reportedOn).sort().pop() ?? today,
    entries,
  };
}

export interface RunningFilm {
  report: FilmReport;
  /** The latest day's worldwide gross in crore. */
  latestDay: number | null;
  /** Change from the day before, in percent. */
  change: number | null;
}

const RUNNING_REPORT_DAYS = 10;

/** Films with a daily report in the last few days, highest total first. */
export async function getRunningFilms(): Promise<RunningFilm[]> {
  const oldest = Date.parse(getIndianTodayIsoDate()) - RUNNING_REPORT_DAYS * 86_400_000;
  return Array.from((await getFilmReports()).values())
    .filter((report) => report.days !== null && Date.parse(report.reportedOn) >= oldest)
    .sort((a, b) => b.worldwideGross - a.worldwideGross)
    .map((report) => {
      const latestDay = report.dailyGross.at(-1) ?? null;
      const dayBefore = report.dailyGross.at(-2);
      const isCurrent = report.dailyGross.length === report.days;
      return {
        report,
        latestDay: isCurrent ? latestDay : null,
        change:
          isCurrent && latestDay && dayBefore
            ? Math.round((latestDay / dayBefore - 1) * 100)
            : null,
      };
    });
}

const REGION_TABLES: { key: RegionKey; view: string; label: string; title: string; measure: string }[] = [
  { key: "allTime", view: "all-time", label: "All Time", title: "Highest-grossing Telugu movies of all time", measure: "Worldwide gross" },
  { key: "openings", view: "openings", label: "Openings", title: "Biggest opening days for Telugu movies", measure: "Worldwide gross on day one" },
  { key: "india", view: "india", label: "India", title: "Highest-grossing Telugu movies in India", measure: "Gross in India" },
  { key: "teluguStates", view: "telugu-states", label: "AP & Telangana", title: "Highest-grossing movies in Andhra Pradesh and Telangana", measure: "Gross in AP and Telangana" },
  { key: "northAmerica", view: "north-america", label: "North America", title: "Highest-grossing Telugu movies in North America", measure: "Gross in the US and Canada" },
];

const YEAR_LIST_LIMIT = 25;

/** Every table that has figures, this year first. */
export async function getBoxOfficeTables(): Promise<BoxOfficeTable[]> {
  const currentYear = getIndianCurrentYear();
  const [data, reportsByFilm, sacnicFilms, editorViews] = await Promise.all([
    getBoxOfficeData(),
    getFilmReports(),
    getMatchedSacnicFilms(),
    getBoxOfficeViews(500),
  ]);
  const reports = Array.from(reportsByFilm.values());
  const editorEntries = editorViews.map(toEditorEntry);
  const today = getIndianTodayIsoDate();

  const years = [currentYear, currentYear - 1].map((year) => {
    const yearReports = reports.filter((report) => report.releaseDate.startsWith(String(year)));
    const latestReport = yearReports.map((report) => report.reportedOn).sort().pop();
    return {
      view: String(year),
      label: String(year),
      title: `Highest-grossing Telugu movies of ${year}`,
      measure: "Worldwide gross",
      unit: "Gross",
      asOf: latestReport ?? data.years[year]?.asOf ?? today,
      entries: mergeEditorEntries(
        addSacnicFilms(
          mergeReports(
            data.years[year]?.entries ?? [],
            yearReports,
            (report) => report.worldwideGross,
            YEAR_LIST_LIMIT
          ),
          Array.from(sacnicFilms.values()).filter((film) =>
            film.releaseDate.startsWith(String(year))
          ),
          YEAR_LIST_LIMIT
        ),
        editorEntries,
        (entry) => entry.year === year
      ),
    };
  });
  const regions = REGION_TABLES.map(({ key, ...table }) => {
    const list = data.regions[key];
    const listed = list?.entries ?? [];
    const lowest = listed.at(-1)?.amount ?? Infinity;
    let entries = listed;
    if (key === "allTime" && listed.length) {
      entries = mergeEditorEntries(
        mergeReports(listed, reports, (report) => report.worldwideGross, listed.length),
        // Editor figures are worldwide totals, so they only fit this list.
        editorEntries,
        (entry) => entry.amount >= lowest
      );
    } else if (key === "teluguStates" && listed.length) {
      entries = mergeReports(
        listed,
        reports,
        (report) => report.teluguStatesGross,
        listed.length
      );
    } else if (key === "openings" && listed.length) {
      entries = mergeReports(
        listed,
        reports,
        (report) => report.dailyGross[0] ?? null,
        listed.length
      );
    }
    if (key !== "allTime") {
      // Shares are worldwide totals, which would mislead beside these figures.
      entries = entries.map((entry) => ({ ...entry, share: undefined, recovery: undefined }));
    }
    return { ...table, unit: key === "openings" ? "Day one" : "Gross", asOf: list?.asOf ?? today, entries };
  });

  return [...years, buildHitsAndFlops(reports, today), ...regions].filter((table) => table.entries.length > 0);
}

export interface TheatreFigures {
  film: MatchedSacnicFilm;
  details: SacnicDetails | null;
  /** Whether the last day counted is recent, so "latest" figures mean something. */
  isRunning: boolean;
}

const RUNNING_GAP_DAYS = 4;
const RUNNING_MIN_SHOWS = 50;

async function getTheatreFigures(movieId: number): Promise<TheatreFigures | null> {
  const film = (await getMatchedSacnicFilms()).get(movieId);
  if (!film?.indiaNet) return null;
  const today = getIndianTodayIsoDate();
  const details = await getSacnicDetails(film, today);
  const age = (Date.parse(today) - Date.parse(film.releaseDate)) / 86_400_000;
  return {
    film,
    details,
    isRunning:
      details !== null &&
      age - details.lastDay <= RUNNING_GAP_DAYS &&
      (details.live?.shows ?? details.latest?.shows ?? 0) >= RUNNING_MIN_SHOWS,
  };
}

/** One tracker's totals for a film, for comparing sources side by side. */
export interface TrackerFigures {
  source: string;
  url: string;
  worldwide: string;
  indiaNet: string | null;
  business: string | null;
  /** What the totals cover: "Final", "Day 12", or null when not stated. */
  covers: string | null;
}

async function getTrackerFigures(
  movieId: number,
  data: BoxOfficeData,
  report: FilmReport | null,
  theatres: TheatreFigures | null
): Promise<TrackerFigures[]> {
  const trackers: TrackerFigures[] = [];
  if (report) {
    trackers.push({
      source: "T2BLive",
      url: report.url,
      worldwide: formatCroreExact(report.worldwideGross),
      indiaNet: null,
      business: report.business ? formatCroreExact(report.business) : null,
      covers: report.days ? `Day ${report.days}` : "Final",
    });
  }
  if (theatres?.film.worldwideGross) {
    const { film, details } = theatres;
    trackers.push({
      source: "Sacnic",
      url: sacnicFilmUrl(film.slug),
      worldwide: formatCroreExact(film.worldwideGross ?? 0),
      indiaNet: film.indiaNet ? formatCroreExact(film.indiaNet) : null,
      business: null,
      covers: details ? `Day ${details.lastDay}` : null,
    });
  }

  const title = report?.title ?? theatres?.film.title;
  const releaseDate = report?.releaseDate ?? theatres?.film.releaseDate;
  if (title && releaseDate) {
    const { figures } = await getTollyboData();
    const latest = figures
      .filter((item) => isFilmTag(item.tag, item.postedOn, { title, releaseDate }))
      .sort((a, b) => b.days - a.days)[0];
    if (latest) {
      trackers.push({
        source: "TollyBO",
        url: tollyboPostUrl(latest.postId),
        worldwide: formatCroreExact(latest.worldwideGross),
        indiaNet: latest.indiaNet ? formatCroreExact(latest.indiaNet) : null,
        business: latest.business ? formatCroreExact(latest.business) : null,
        covers: `Day ${latest.days}`,
      });
    }
  }

  const listed = Object.entries(data.years).flatMap(([year, list]) =>
    list.entries.filter((entry) => entry.movieId === movieId).map((entry) => ({ year, entry }))
  )[0];
  if (listed) {
    trackers.push({
      source: "Wikipedia",
      url: `https://en.wikipedia.org/wiki/List_of_Telugu_films_of_${listed.year}`,
      worldwide: listed.entry.gross,
      indiaNet: null,
      business: null,
      covers: null,
    });
  }
  return trackers;
}

export interface MovieBoxOffice {
  /** T2BLive's report, when there is one. */
  report: FilmReport | null;
  /** Sacnic's India net, with daily occupancy when it could be read. */
  theatres: TheatreFigures | null;
  trackers: TrackerFigures[];
  /** The best worldwide gross to display, with where it came from. */
  worldwide: { gross: string; asOf: string; source: BoxOfficeSource } | null;
  /**
   * Whether TMDB's revenue is believable for a film with no listed figure: one
   * that earned enough for the all-time list would be on it.
   */
  isTmdbRevenueCredible: boolean;
}

export async function getMovieBoxOffice(
  movieId: number,
  tmdbRevenueUsd: number
): Promise<MovieBoxOffice> {
  const [data, reports, theatres] = await Promise.all([
    getBoxOfficeData(),
    getFilmReports(),
    getTheatreFigures(movieId).catch(() => null),
  ]);
  const report = reports.get(movieId) ?? null;
  const trackers = await getTrackerFigures(movieId, data, report, theatres).catch(() => []);
  if (report) {
    return {
      report,
      theatres,
      trackers,
      worldwide: {
        gross: formatCrore(report.worldwideGross),
        asOf: report.reportedOn,
        source: "t2blive",
      },
      isTmdbRevenueCredible: false,
    };
  }

  const lists = [
    ...Object.values(data.years),
    ...(data.regions.allTime ? [data.regions.allTime] : []),
  ];
  for (const list of lists) {
    const entry = list.entries.find((item) => item.movieId === movieId);
    if (entry) {
      return {
        report: null,
        theatres,
      trackers,
        worldwide: { gross: entry.gross, asOf: list.asOf, source: "wikipedia" },
        isTmdbRevenueCredible: false,
      };
    }
  }

  if (theatres?.film.worldwideGross) {
    return {
      report: null,
      theatres,
      trackers,
      worldwide: {
        gross: formatCrore(theatres.film.worldwideGross),
        asOf: getIndianTodayIsoDate(),
        source: "sacnic",
      },
      isTmdbRevenueCredible: false,
    };
  }

  const lowestAllTimeCrore = data.regions.allTime?.entries.at(-1)?.amount ?? Infinity;
  const revenueCrore = (tmdbRevenueUsd / 1_000_000) * APPROX_CRORE_PER_MILLION_USD;
  return {
    report: null,
    theatres,
    trackers,
    worldwide: null,
    isTmdbRevenueCredible: revenueCrore <= lowestAllTimeCrore,
  };
}
