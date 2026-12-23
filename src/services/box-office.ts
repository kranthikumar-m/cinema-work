import "server-only";
import snapshot from "@/data/box-office-snapshot.json";
import { cacheNonEmpty } from "@/lib/cache-non-empty";
import { getIndianCurrentYear, getIndianTodayIsoDate } from "@/lib/date";
import { getTeluguTitleSimilarityScore } from "@/lib/title-matching";
import { getBoxOfficeViews, type BoxOfficeView } from "@/services/community";
import { searchMovies } from "@/services/tmdb";
import { fetchWikipediaPageHtml } from "@/services/wikipedia";
import type { Movie } from "@/types/tmdb";

/**
 * Box office tables. Figures come from Wikipedia's sourced lists, with editor
 * entries taking priority. TMDB's revenue field isn't used: it covers few Telugu
 * films and some values are far off. A dated copy of the lists ships with the
 * app, so the page still works when Wikipedia refuses the server.
 */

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
  /** Set on figures entered in the admin tools. */
  editorNote?: string | null;
  isEditorEntry?: boolean;
}

interface BoxOfficeList {
  /** ISO date the figures were read. */
  asOf: string;
  entries: BoxOfficeEntry[];
}

type RegionKey = "allTime" | "india" | "teluguStates" | "northAmerica";

interface BoxOfficeData {
  complete: boolean;
  years: Record<string, BoxOfficeList>;
  regions: Partial<Record<RegionKey, BoxOfficeList>>;
}

const ALL_TIME_PAGE = "List of highest-grossing Telugu films";
const REGION_HEADINGS: Record<RegionKey, RegExp> = {
  allTime: /^highest-grossing films$/i,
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
  ["box-office-v1"],
  { revalidate: 86400 },
  (data) => !data.complete
);

const SAVED = snapshot as unknown as BoxOfficeData;

async function getBoxOfficeData(): Promise<BoxOfficeData> {
  const live = await getCachedBoxOfficeData(getIndianCurrentYear()).catch(() => null);
  return {
    complete: true,
    years: { ...SAVED.years, ...live?.years },
    regions: { ...SAVED.regions, ...live?.regions },
  };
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
    isEditorEntry: true,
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
}

const REGION_TABLES: { key: RegionKey; view: string; label: string; title: string; measure: string }[] = [
  { key: "allTime", view: "all-time", label: "All Time", title: "Highest-grossing Telugu movies of all time", measure: "Worldwide gross" },
  { key: "india", view: "india", label: "India", title: "Highest-grossing Telugu movies in India", measure: "Gross in India" },
  { key: "teluguStates", view: "telugu-states", label: "AP & Telangana", title: "Highest-grossing movies in Andhra Pradesh and Telangana", measure: "Gross in AP and Telangana" },
  { key: "northAmerica", view: "north-america", label: "North America", title: "Highest-grossing Telugu movies in North America", measure: "Gross in the US and Canada" },
];

/** Every table that has figures: this year, last year, then the regions. */
export async function getBoxOfficeTables(): Promise<BoxOfficeTable[]> {
  const currentYear = getIndianCurrentYear();
  const [data, editorViews] = await Promise.all([getBoxOfficeData(), getBoxOfficeViews(500)]);
  const editorEntries = editorViews.map(toEditorEntry);
  const today = getIndianTodayIsoDate();

  const years = [currentYear, currentYear - 1].map((year) => ({
    view: String(year),
    label: String(year),
    title: `Highest-grossing Telugu movies of ${year}`,
    measure: "Worldwide gross",
    asOf: data.years[year]?.asOf ?? today,
    entries: mergeEditorEntries(
      data.years[year]?.entries ?? [],
      editorEntries,
      (entry) => entry.year === year
    ),
  }));
  const regions = REGION_TABLES.map(({ key, ...table }) => {
    const list = data.regions[key];
    const entries = list?.entries ?? [];
    const lowest = entries.at(-1)?.amount ?? Infinity;
    return {
      ...table,
      asOf: list?.asOf ?? today,
      // Editor figures are worldwide totals, so they only fit the worldwide list.
      entries:
        key === "allTime"
          ? mergeEditorEntries(entries, editorEntries, (entry) => entry.amount >= lowest)
          : entries,
    };
  });

  return [...years, ...regions].filter((table) => table.entries.length > 0);
}

export interface MovieGross {
  gross: string;
  asOf: string;
}

/**
 * A film's worldwide gross from the tables, and whether TMDB's revenue figure is
 * believable: a film that earned enough for the all-time list would be on it.
 */
export async function getMovieGross(
  movieId: number,
  tmdbRevenueUsd: number
): Promise<{ listed: MovieGross | null; isTmdbRevenueCredible: boolean }> {
  const data = await getBoxOfficeData();
  const lists = [...Object.values(data.years), ...(data.regions.allTime ? [data.regions.allTime] : [])];
  for (const list of lists) {
    const entry = list.entries.find((item) => item.movieId === movieId);
    if (entry) {
      return { listed: { gross: entry.gross, asOf: list.asOf }, isTmdbRevenueCredible: false };
    }
  }

  const lowestAllTimeCrore = data.regions.allTime?.entries.at(-1)?.amount ?? Infinity;
  const revenueCrore = (tmdbRevenueUsd / 1_000_000) * APPROX_CRORE_PER_MILLION_USD;
  return { listed: null, isTmdbRevenueCredible: revenueCrore <= lowestAllTimeCrore };
}
