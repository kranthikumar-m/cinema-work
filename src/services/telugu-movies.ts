import { cache } from "react";
import { cacheNonEmpty } from "@/lib/cache-non-empty";
import {
  discoverMovies,
  findMovieByImdbId,
  getMovieAlternativeTitles,
  getMovieDetails,
  searchMovies,
} from "@/services/tmdb";
import {
  daysBetweenIsoDates,
  getIndianCurrentYear,
  getIndianTodayIsoDate,
} from "@/lib/date";
import {
  getTitleSimilarityScore,
  getTeluguTitleSimilarityScore,
  normalizeMovieTitle,
} from "@/lib/title-matching";
import {
  getAndhraBoxOfficeUpcoming,
  type AndhraBoxOfficeEntry,
} from "@/services/andhra-box-office";
import {
  getWikipediaTeluguReleases,
  getUpcomingWikipediaTeluguReleases,
} from "@/services/wikipedia";
import { getTeluguOttCalendar, type OttCalendarEntry } from "@/services/telugu-ott";
import { getMovieFallbackAssets } from "@/services/google-images";
import { getManuallyAddedMovies, mergeUnique } from "@/services/manual-movies";
import { attachImdbRatings, resolveImdbIdFromTitle } from "@/services/omdb";
import {
  appendValidatedYearMovies,
  hasDatabaseConfiguration,
  isValidatedYearFrozen,
  listHiddenMovieIds,
  listMovieReleaseOverrideRecords,
  listTrendingSignalRecords,
  listValidatedYearMovieRecords,
  listValidatedYearProgressRecords,
  markValidatedYearQuarter,
  upsertValidatedYearFreeze,
} from "@/lib/database";
import type { DatabaseTrendingSignalRow } from "@/lib/database";
import type {
  Movie,
  MovieDetails,
  MovieValidation,
  PaginatedResponse,
} from "@/types/tmdb";

const TELUGU_LANGUAGE = "te";
const INDIA_REGION = "IN";
const MAX_DISCOVER_PAGES = 5;
const DEFAULT_COLLECTION_LIMIT = 24;
const VALIDATED_RELEASE_LOOKBACK_YEARS = 8;

// Title-based Wikipedia matching thresholds (date is a confidence signal, not a gate).
const WIKI_MATCH_STRONG_SCORE = 0.85;
const WIKI_MATCH_DATED_SCORE = 0.72;
const WIKI_MATCH_DATE_WINDOW_DAYS = 45;
// Per-quarter discover paging. Narrow date windows page deeper than a single
// full-year query and keep each request small (no 429 bursts).
const VALIDATION_DISCOVER_MAX_PAGES = 10;
const VALIDATION_DISCOVER_MIN_RESULTS = 200;
// How many quarter chunks the background backfill processes per cron run
// (4 = one whole year), and the gentle delay between chunks.
const MAX_QUARTERS_PER_RUN = 4;
const EMPTY_QUARTER_RECHECK_DAYS = 7;
const FREEZE_YEAR_DELAY_MS = 750;

// Cache tag for the validated catalog, so the admin refresh can purge it.
export const VALIDATED_CATALOG_CACHE_TAG = "validated-telugu-catalog";

// Quarter date windows [gte, lte] (suffix appended to the year).
const QUARTER_WINDOWS: Record<number, [string, string]> = {
  1: ["01-01", "03-31"],
  2: ["04-01", "06-30"],
  3: ["07-01", "09-30"],
  4: ["10-01", "12-31"],
};

function dedupeMovies(movies: Movie[]) {
  const deduped = new Map<number, Movie>();

  movies.forEach((movie) => {
    deduped.set(movie.id, movie);
  });

  return Array.from(deduped.values());
}

function sortByReleaseDateDescAndPopularity(movies: Movie[]) {
  return [...movies].sort((a, b) => {
    const dateScore = (b.release_date || "").localeCompare(a.release_date || "");

    if (dateScore !== 0) {
      return dateScore;
    }

    return b.popularity - a.popularity;
  });
}

function sortByPopularity(movies: Movie[]) {
  return [...movies].sort((a, b) => b.popularity - a.popularity);
}

function buildValidation(
  status: MovieValidation["status"],
  reason?: string,
  matchedBy?: MovieValidation["matchedBy"],
  wikipediaTitle?: string,
  wikipediaPageTitle?: string,
  wikipediaReleaseDate?: string
): MovieValidation {
  return {
    status,
    reason,
    matchedBy,
    wikipediaTitle,
    wikipediaPageTitle,
    wikipediaReleaseDate,
  };
}

async function withMovieAssets<T extends Movie>(movie: T): Promise<T> {
  const fallbackAssets =
    movie.poster_path && movie.backdrop_path
      ? { posterUrl: null, backdropUrl: null }
      : await getMovieFallbackAssets(movie);

  return {
    ...movie,
    poster_url: movie.poster_url ?? fallbackAssets.posterUrl,
    backdrop_url: movie.backdrop_url ?? fallbackAssets.backdropUrl,
    asset_sources: {
      poster: movie.poster_path
        ? "tmdb"
        : fallbackAssets.posterUrl
          ? "google_fallback"
          : "placeholder",
      backdrop: movie.backdrop_path
        ? "tmdb"
        : fallbackAssets.backdropUrl
          ? "google_fallback"
          : "placeholder",
    },
  } as T;
}

async function withMovieAssetList(movies: Movie[]) {
  const enriched: Movie[] = [];

  for (const movie of movies) {
    enriched.push(await withMovieAssets(movie));
  }

  return enriched;
}

// Admin-hidden movie IDs ("Remove movie"). Memoized per request so the many
// collection functions share one read; applied OUTSIDE the 6h catalog cache so
// a removal takes effect on the next request.
const getHiddenMovieIdSet = cache(async (): Promise<Set<number>> => {
  if (!hasDatabaseConfiguration()) return new Set<number>();
  try {
    return new Set(await listHiddenMovieIds());
  } catch {
    return new Set<number>();
  }
});

interface ReleaseOverride {
  releaseDate: string | null;
  aliases: string[];
}

// Admin ABO-calibration overrides (release date + alternate titles), keyed by
// movie id. Memoized per request; applied outside the catalog cache so an edit
// shows on the next request.
const getReleaseOverrideMap = cache(async (): Promise<Map<number, ReleaseOverride>> => {
  if (!hasDatabaseConfiguration()) return new Map();
  try {
    const rows = await listMovieReleaseOverrideRecords();
    return new Map(
      rows.map((row) => {
        let aliases: string[] = [];
        if (row.aliases) {
          try {
            const parsed = JSON.parse(row.aliases);
            if (Array.isArray(parsed)) aliases = parsed.filter((a) => typeof a === "string");
          } catch {
            /* ignore malformed */
          }
        }
        return [row.movie_id, { releaseDate: row.release_date, aliases }];
      })
    );
  } catch {
    return new Map();
  }
});

// Drops admin-hidden movies and applies admin overrides (ABO-calibrated release
// date + alias tags). Call this BEFORE sorting so calibrated dates order right.
async function adjustMovies<T extends Movie>(movies: T[]): Promise<T[]> {
  const [hidden, overrides] = await Promise.all([
    getHiddenMovieIdSet(),
    getReleaseOverrideMap(),
  ]);
  if (!hidden.size && !overrides.size) return movies;

  const out: T[] = [];
  for (const movie of movies) {
    if (hidden.has(movie.id)) continue;
    const override = overrides.get(movie.id);
    if (override) {
      out.push({
        ...movie,
        release_date: override.releaseDate ?? movie.release_date,
        aliases: override.aliases.length ? override.aliases : movie.aliases,
      });
    } else {
      out.push(movie);
    }
  }
  return out;
}

type WikipediaReleaseEntry =
  Awaited<ReturnType<typeof getWikipediaTeluguReleases>>["releases"][number];

type WikipediaMatchResult =
  | {
      status: "validated";
      matchedBy: MovieValidation["matchedBy"];
      entry: WikipediaReleaseEntry;
      score: number;
    }
  | {
      status: "not_found";
    };

/**
 * Validates a movie against a year's Wikipedia release list by TITLE similarity.
 * The release date is only a confidence signal (postponements routinely make
 * TMDB and Wikipedia dates disagree), never a hard gate: a strong title match
 * validates on its own, and a moderate title match validates when the dates are
 * close.
 */
function findWikipediaMatch(
  movie: Movie,
  entries: WikipediaReleaseEntry[]
): WikipediaMatchResult {
  const normalizedTitle = normalizeMovieTitle(movie.title);

  let best: { entry: WikipediaReleaseEntry; score: number } | null = null;
  for (const entry of entries) {
    const score = getTitleSimilarityScore(movie.title, entry.title);
    if (!best || score > best.score) {
      best = { entry, score };
    }
  }

  if (!best) {
    return { status: "not_found" };
  }

  const dateDiff = daysBetweenIsoDates(movie.release_date, best.entry.releaseDate);
  const datesClose = dateDiff !== null && dateDiff <= WIKI_MATCH_DATE_WINDOW_DAYS;

  if (
    best.score >= WIKI_MATCH_STRONG_SCORE ||
    (best.score >= WIKI_MATCH_DATED_SCORE && datesClose)
  ) {
    return {
      status: "validated",
      entry: best.entry,
      matchedBy: normalizedTitle === best.entry.normalizedTitle ? "exact" : "fuzzy",
      score: best.score,
    };
  }

  return { status: "not_found" };
}

async function collectDiscoveredTeluguMovies(
  params: Record<string, string>,
  {
    minResults = DEFAULT_COLLECTION_LIMIT,
    maxPages = MAX_DISCOVER_PAGES,
  }: {
    minResults?: number;
    maxPages?: number;
  } = {}
) {
  const collected: Movie[] = [];

  for (let page = 1; page <= maxPages && collected.length < minResults; page += 1) {
    const response = await discoverMovies(
      {
        include_adult: "false",
        include_video: "false",
        region: INDIA_REGION,
        with_original_language: TELUGU_LANGUAGE,
        ...params,
      },
      page
    );

    collected.push(...response.results);

    if (page >= response.total_pages) {
      break;
    }
  }

  return dedupeMovies(collected);
}

type WikipediaReleaseList =
  Awaited<ReturnType<typeof getWikipediaTeluguReleases>>["releases"];

/**
 * Validates TMDB discover candidates against a year's Wikipedia release list by
 * title (see {@link findWikipediaMatch}). discover already filters to
 * original_language=te, so language is trusted. Wikipedia titles with no TMDB
 * discover hit are intentionally NOT searched per-title — Telugu lists run to
 * hundreds of obscure entries per year and a search sweep bursts the APIs.
 */
async function validateCandidatesAgainstWikipedia(
  candidates: Movie[],
  wikipediaReleases: WikipediaReleaseList
): Promise<Movie[]> {
  const confirmed: Movie[] = [];

  for (const candidate of candidates) {
    if (!candidate.release_date) continue;

    const match = findWikipediaMatch(candidate, wikipediaReleases);
    if (match.status !== "validated") continue;

    confirmed.push(
      await withMovieAssets({
        ...candidate,
        validation: buildValidation(
          "validated",
          undefined,
          match.matchedBy,
          match.entry.title,
          match.entry.pageTitle,
          match.entry.releaseDate
        ),
      })
    );
  }

  return confirmed;
}

/**
 * Validates the in-progress (current) year as a single whole-year query. Cheap
 * enough to run live on a cache miss; cached 6h by the catalog. Past years go
 * through {@link validateTeluguQuarter} in the background instead.
 */
export const getValidatedTeluguReleasesThisYear = cache(
  async (year = getIndianCurrentYear()): Promise<Movie[]> => {
    const today = getIndianTodayIsoDate();
    const upperBound = year >= getIndianCurrentYear() ? today : `${year}-12-31`;

    const wikipediaDataset = await getWikipediaTeluguReleases(year);
    const tmdbCandidates = await collectDiscoveredTeluguMovies(
      {
        sort_by: "primary_release_date.desc",
        "primary_release_date.gte": `${year}-01-01`,
        "primary_release_date.lte": upperBound,
      },
      {
        minResults: VALIDATION_DISCOVER_MIN_RESULTS,
        maxPages: VALIDATION_DISCOVER_MAX_PAGES,
      }
    );

    const confirmed = await validateCandidatesAgainstWikipedia(
      tmdbCandidates,
      wikipediaDataset.releases
    );

    return sortByReleaseDateDescAndPopularity(dedupeMovies(confirmed));
  }
);

class WikipediaUnavailableError extends Error {
  constructor(year: number) {
    super(`Wikipedia's ${year} release list is unavailable.`);
    this.name = "WikipediaUnavailableError";
  }
}

/**
 * Validates one quarter of a (completed) year. Narrow date windows let discover
 * page deeper than a single full-year query, improving coverage of busy years.
 */
async function validateTeluguQuarter(year: number, quarter: number): Promise<Movie[]> {
  const window = QUARTER_WINDOWS[quarter];
  if (!window) return [];

  const today = getIndianTodayIsoDate();
  const gte = `${year}-${window[0]}`;
  let lte = `${year}-${window[1]}`;
  if (lte > today) lte = today; // never reach into the future

  const wikipediaDataset = await getWikipediaTeluguReleases(year);
  if (!wikipediaDataset.releases.length) {
    // Saving this quarter now would record it as checked with no films.
    throw new WikipediaUnavailableError(year);
  }
  const tmdbCandidates = await collectDiscoveredTeluguMovies(
    {
      sort_by: "primary_release_date.desc",
      "primary_release_date.gte": gte,
      "primary_release_date.lte": lte,
    },
    {
      minResults: VALIDATION_DISCOVER_MIN_RESULTS,
      maxPages: VALIDATION_DISCOVER_MAX_PAGES,
    }
  );

  return validateCandidatesAgainstWikipedia(tmdbCandidates, wikipediaDataset.releases);
}

const RECENT_RELEASE_WINDOW_DAYS = 30;
const MENTION_TRENDING_THRESHOLD = 10;

function isoDaysAgo(todayIso: string, days: number): string {
  const date = new Date(`${todayIso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/**
 * Places admin-pinned, still-unreleased movies at their saved positions, filling
 * the remaining slots with the natural (recent-releases + mention-sorted) order.
 * Pinned movies that have since released are ignored and revert to natural order.
 */
function applyAdminPins(
  naturalOrder: Movie[],
  signals: DatabaseTrendingSignalRow[],
  candidateById: Map<number, Movie>,
  todayIso: string
): Movie[] {
  const pins = signals
    .filter((signal) => signal.admin_pinned && signal.admin_order !== null)
    .map((signal) => ({
      order: signal.admin_order as number,
      movie: candidateById.get(signal.movie_id),
    }))
    .filter(
      (pin): pin is { order: number; movie: Movie } =>
        Boolean(pin.movie) &&
        Boolean(pin.movie!.release_date) &&
        (pin.movie!.release_date as string) > todayIso
    )
    .sort((a, b) => a.order - b.order);

  if (!pins.length) return naturalOrder;

  const pinnedIds = new Set(pins.map((pin) => pin.movie.id));
  const fillers = naturalOrder.filter((movie) => !pinnedIds.has(movie.id));

  const result: Movie[] = [];
  let pinPtr = 0;
  let index = 0;

  while (fillers.length || pinPtr < pins.length) {
    if (pinPtr < pins.length && pins[pinPtr].order === index) {
      result.push(pins[pinPtr].movie);
      pinPtr += 1;
    } else if (fillers.length) {
      result.push(fillers.shift() as Movie);
    } else {
      // No fillers left — flush remaining pins regardless of their saved index.
      result.push(pins[pinPtr].movie);
      pinPtr += 1;
    }
    index += 1;
  }

  return result;
}

export async function getTeluguTrendingMovies(limit = DEFAULT_COLLECTION_LIMIT) {
  const today = getIndianTodayIsoDate();

  const [released, upcoming, signals] = await Promise.all([
    getLatestTeluguReleases(limit * 2),
    getUpcomingTeluguMovies(limit * 2),
    listTrendingSignalRecords().catch(() => [] as DatabaseTrendingSignalRow[]),
  ]);

  const candidates = dedupeMovies([...released, ...upcoming]);
  const candidateById = new Map(candidates.map((movie) => [movie.id, movie]));
  const mentionByMovieId = new Map(
    signals.map((signal) => [signal.movie_id, signal.mention_count])
  );

  // Band 1 — recent releases (within the window), newest first.
  const windowStart = isoDaysAgo(today, RECENT_RELEASE_WINDOW_DAYS);
  const recentReleases = released
    .filter(
      (movie) =>
        movie.release_date &&
        movie.release_date <= today &&
        movie.release_date >= windowStart
    )
    .sort((a, b) => (b.release_date || "").localeCompare(a.release_date || ""));

  // Band 2 — anything with >10 mentions in the last 48h, by mention count desc.
  const recentIds = new Set(recentReleases.map((movie) => movie.id));
  const mentionTrending = candidates
    .filter((movie) => !recentIds.has(movie.id))
    .map((movie) => ({ movie, count: mentionByMovieId.get(movie.id) ?? 0 }))
    .filter((entry) => entry.count > MENTION_TRENDING_THRESHOLD)
    .sort((a, b) => b.count - a.count)
    .map((entry) => entry.movie);

  const naturalOrder = mergeUnique(recentReleases, mentionTrending);

  // Band 3 — admin-pinned unreleased movies hold their positions.
  const finalOrder = applyAdminPins(naturalOrder, signals, candidateById, today);

  return withMovieAssetList(finalOrder.slice(0, limit));
}

export async function getPopularTeluguMovies(limit = DEFAULT_COLLECTION_LIMIT) {
  const movies = await collectDiscoveredTeluguMovies(
    {
      sort_by: "popularity.desc",
      "primary_release_date.lte": getIndianTodayIsoDate(),
      "vote_count.gte": "15",
    },
    { minResults: limit * 2 }
  );

  const visible = await adjustMovies(sortByPopularity(movies));
  return withMovieAssetList(visible.slice(0, limit));
}

export async function getTopRatedTeluguMovies(limit = DEFAULT_COLLECTION_LIMIT) {
  const movies = await collectDiscoveredTeluguMovies(
    {
      sort_by: "vote_average.desc",
      "primary_release_date.lte": getIndianTodayIsoDate(),
      "vote_count.gte": "50",
    },
    { minResults: limit * 2 }
  );

  const visible = await adjustMovies(movies);
  return withMovieAssetList(visible.slice(0, limit));
}

// Placeholder TMDB entries (no poster, "#Untitled …", bare codenames like
// "MEGA 158") aren't real, identifiable films — they're dropped from Upcoming.
function isRealUpcomingFilm(movie: Movie): boolean {
  const title = movie.title?.trim() ?? "";
  if (!title || title.length < 2) return false;
  if (!movie.poster_path) return false;
  if (title.startsWith("#")) return false;
  if (/\buntitled\b/i.test(title)) return false;
  return true;
}

// True when a candidate appears in AndhraBoxOffice's Telugu release calendar.
function matchesAndhraBoxOffice(
  movie: Movie,
  entries: AndhraBoxOfficeEntry[]
): boolean {
  let best = 0;
  for (const entry of entries) {
    const score = getTeluguTitleSimilarityScore(movie.title, entry.title);
    if (score > best) best = score;
  }
  return best >= WIKI_MATCH_STRONG_SCORE;
}

// Best Telugu, upcoming TMDB record for an AndhraBoxOffice title. Released
// same-title films are skipped (ABO entries here are unreleased).
function pickAboTmdbMatch(
  entry: AndhraBoxOfficeEntry,
  movies: Movie[],
  today: string
): Movie | null {
  let best: { movie: Movie; score: number } | null = null;
  for (const movie of movies) {
    if (movie.original_language !== TELUGU_LANGUAGE) continue;
    if (movie.release_date && movie.release_date <= today) continue;
    const score = getTeluguTitleSimilarityScore(entry.title, movie.title);
    if (!best || score > best.score) best = { movie, score };
  }
  return best && best.score >= WIKI_MATCH_STRONG_SCORE ? best.movie : null;
}

// Resolves one ABO title to a real TMDB record: first by TMDB title search,
// then by bridging through IMDb's id (suggestion API → TMDB /find). Returns
// null when neither source has a matching Telugu upcoming film.
async function resolveAndhraBoxOfficeMovie(
  entry: AndhraBoxOfficeEntry,
  today: string
): Promise<Movie | null> {
  const year = entry.releaseDate ? Number(entry.releaseDate.slice(0, 4)) : null;

  let searchResults: Movie[] = [];
  try {
    searchResults = (await searchMovies(entry.title)).results ?? [];
  } catch {
    /* ignore */
  }
  const direct = pickAboTmdbMatch(entry, searchResults, today);
  if (direct) return direct;

  // Not found by TMDB title search → resolve via IMDb, then map back to TMDB.
  try {
    const imdbId = await resolveImdbIdFromTitle(entry.title, year);
    if (imdbId) {
      const found = (await findMovieByImdbId(imdbId)).movie_results ?? [];
      const viaImdb = pickAboTmdbMatch(entry, found, today);
      if (viaImdb) return viaImdb;
    }
  } catch {
    /* ignore */
  }

  return null;
}

// AndhraBoxOffice-listed upcoming Telugu films, resolved to TMDB records so
// they're real, linkable movies — covering titles TMDB discover missed. Cached
// 24h (heavy: a search, sometimes an IMDb lookup, per title).
const getAndhraBoxOfficeSourcedUpcoming = cacheNonEmpty(
  async (): Promise<Movie[]> => {
    const today = getIndianTodayIsoDate();
    const entries = await getAndhraBoxOfficeUpcoming().catch(
      () => [] as AndhraBoxOfficeEntry[]
    );

    // Unreleased entries only, deduped by normalized title.
    const seen = new Set<string>();
    const upcomingEntries = entries.filter((entry) => {
      if (entry.releaseDate && entry.releaseDate <= today) return false;
      if (seen.has(entry.normalizedTitle)) return false;
      seen.add(entry.normalizedTitle);
      return true;
    });

    const resolved = await Promise.all(
      upcomingEntries.map((entry) =>
        resolveAndhraBoxOfficeMovie(entry, today).catch(() => null)
      )
    );

    const movies = dedupeMovies(resolved.filter((m): m is Movie => m !== null));
    return withMovieAssetList(movies);
  },
  ["abo-sourced-upcoming-v2"],
  { revalidate: 86400, tags: [VALIDATED_CATALOG_CACHE_TAG] }
);

export async function getUpcomingTeluguMovies(limit = DEFAULT_COLLECTION_LIMIT) {
  const today = getIndianTodayIsoDate();
  const currentYear = getIndianCurrentYear();

  const discovered = await collectDiscoveredTeluguMovies(
    {
      sort_by: "primary_release_date.asc",
      "primary_release_date.gte": today,
    },
    { minResults: limit * 2 }
  );

  // Two confirmation sources (the upcoming window spans the current + next year
  // for Wikipedia): Wikipedia's scheduled-release lists, then AndhraBoxOffice's
  // Telugu release calendar. Both are cached and degrade to empty on failure.
  const [wikipediaUpcoming, andhraBoxOffice] = await Promise.all([
    Promise.all(
      [currentYear, currentYear + 1].map((year) =>
        getUpcomingWikipediaTeluguReleases(year)
          .then((dataset) => dataset.releases)
          .catch(() => [] as WikipediaReleaseList)
      )
    ).then((lists) => lists.flat()),
    getAndhraBoxOfficeUpcoming().catch(() => [] as AndhraBoxOfficeEntry[]),
  ]);

  // Tiered validation per candidate:
  //   1. Wikipedia-confirmed       → keep with its release date.
  //   2. AndhraBoxOffice-confirmed → keep with its release date.
  //   3. Real film, unconfirmed    → keep, but blank the date → "Coming soon".
  //   4. Placeholder / junk        → drop.
  const kept: Movie[] = [];
  for (const candidate of discovered) {
    if (!candidate.release_date) continue;

    const wikiMatch = wikipediaUpcoming.length
      ? findWikipediaMatch(candidate, wikipediaUpcoming)
      : ({ status: "not_found" } as const);

    if (wikiMatch.status === "validated") {
      kept.push(
        await withMovieAssets({
          ...candidate,
          validation: buildValidation(
            "validated",
            undefined,
            wikiMatch.matchedBy,
            wikiMatch.entry.title,
            wikiMatch.entry.pageTitle,
            wikiMatch.entry.releaseDate
          ),
        })
      );
      continue;
    }

    if (matchesAndhraBoxOffice(candidate, andhraBoxOffice)) {
      kept.push(await withMovieAssets(candidate));
      continue;
    }

    if (isRealUpcomingFilm(candidate)) {
      // Unconfirmed but clearly a real film — show it without an unverified date.
      kept.push(await withMovieAssets({ ...candidate, release_date: "" }));
      continue;
    }
    // Otherwise: drop placeholder/junk entries.
  }

  // AndhraBoxOffice-listed films TMDB discover missed, resolved to TMDB records
  // (then via IMDb). They're ABO-confirmed; keep an upcoming date, else blank it
  // so the card reads "Coming soon".
  const aboSourced = (await getAndhraBoxOfficeSourcedUpcoming().catch(() => [] as Movie[])).map(
    (movie) =>
      movie.release_date && movie.release_date > today
        ? movie
        : { ...movie, release_date: "" }
  );

  // Fold in admin-added movies whose release date is in the future (or unknown).
  const manual = await getManuallyAddedMovies().catch(() => [] as Movie[]);
  const manualUpcoming = manual.filter(
    (movie) => !movie.release_date || movie.release_date > today
  );

  // Discover-validated entries win over ABO-sourced and manual ones on overlap.
  // Apply admin adjustments (hidden + ABO-calibrated dates) BEFORE sorting so a
  // calibrated date orders correctly; undated ("Coming soon") titles sink last.
  const combined = dedupeMovies(
    mergeUnique(mergeUnique(kept, aboSourced), manualUpcoming)
  );
  const adjusted = await adjustMovies(combined);
  const sorted = adjusted.sort((a, b) =>
    (a.release_date || "9999-12-31").localeCompare(b.release_date || "9999-12-31")
  );

  return sorted.slice(0, limit);
}

export async function getLatestTeluguReleases(limit = DEFAULT_COLLECTION_LIMIT) {
  const today = getIndianTodayIsoDate();

  // Same validated catalog that powers /movies, so the two stay consistent.
  const [validated, manual] = await Promise.all([
    getValidatedTeluguCatalog(),
    getManuallyAddedMovies().catch(() => [] as Movie[]),
  ]);

  // Fold in admin-added movies that have already released.
  const manualReleased = manual.filter(
    (movie) => movie.release_date && movie.release_date <= today
  );

  const adjusted = await adjustMovies(
    dedupeMovies(mergeUnique(validated, manualReleased))
  );
  const merged = sortByReleaseDateDescAndPopularity(adjusted);
  return merged.slice(0, limit);
}

function prioritizeTeluguSearchResults(movies: Movie[]) {
  return [...movies].sort((a, b) => {
    const teluguPriority =
      Number(b.original_language === TELUGU_LANGUAGE) -
      Number(a.original_language === TELUGU_LANGUAGE);

    if (teluguPriority !== 0) {
      return teluguPriority;
    }

    return b.popularity - a.popularity;
  });
}

export async function searchTeluguMovies(
  query: string,
  page = 1
): Promise<PaginatedResponse<Movie>> {
  const response = await searchMovies(query, page);
  const teluguMatches = response.results.filter(
    (movie) => movie.original_language === TELUGU_LANGUAGE
  );
  const ranked = await adjustMovies(
    prioritizeTeluguSearchResults(
      teluguMatches.length ? teluguMatches : response.results
    )
  );

  return {
    ...response,
    results: await attachImdbRatings(await withMovieAssetList(ranked)),
    total_results: teluguMatches.length ? ranked.length : response.total_results,
  };
}

// The category tabs on the Movies page. "latest" is the default.
export type TeluguBrowseView = "latest" | "popular" | "upcoming" | "online" | "az";

// Internal ordering keys chosen per tab (not exposed to callers).
type BrowseSortKey =
  | "popularity"
  | "newest"
  | "oldest"
  | "rating"
  | "az"
  | "soonest"
  | "streaming";

export interface TeluguBrowseParams {
  view?: TeluguBrowseView;
  genreId?: string;
  /** Inclusive vote-average range (0–10). */
  minRating?: number;
  maxRating?: number;
  /** Inclusive release-year range. */
  minYear?: number;
  maxYear?: number;
  page?: number;
}

export interface TeluguBrowseResult {
  results: Movie[];
  page: number;
  totalPages: number;
  totalResults: number;
  /** Oldest→newest release year across the catalog, for the year filter slider. */
  yearBounds: { min: number; max: number };
}

export const TELUGU_BROWSE_PAGE_SIZE = 30;
const UPCOMING_BROWSE_LIMIT = 100;
// "Movies online" = Telugu titles with an Indian streaming/OTT provider.
const ONLINE_BROWSE_LIMIT = 120;
const ONLINE_DISCOVER_MAX_PAGES = 6;
const ONLINE_WATCH_REGION = "IN";
const ONLINE_MONETIZATION_TYPES = "flatrate|free|ads";
// Films reach streaming within roughly a year of release; anything older with
// the same title is a different film.
const OTT_MAX_DAYS_AFTER_RELEASE = 400;
const OTT_MAX_DAYS_BEFORE_RELEASE = 7;
const OTT_TITLE_MIN_SCORE = 0.85;
const OTT_RECENT_RELEASE_DAYS = 120;
const TMDB_RELEASES_LOOKBACK_DAYS = 365;
const TMDB_RELEASES_MAX_PAGES = 15;
const FEATURE_MIN_RUNTIME_MINUTES = 75;
const OTT_LANGUAGE_CODES: Record<string, string> = {
  telugu: "te", hindi: "hi", tamil: "ta", malayalam: "ml", kannada: "kn",
  bengali: "bn", marathi: "mr", english: "en", korean: "ko", japanese: "ja",
};

/**
 * Loads whatever validated movies are stored for a past year — whether the year
 * is fully frozen or only partially validated — so the catalog grows as the
 * background backfill completes each quarter. Returns [] when nothing is stored
 * yet (or no DB). Never triggers live validation on a user request.
 */
async function loadStoredValidatedYear(year: number): Promise<Movie[]> {
  if (!hasDatabaseConfiguration()) return [];

  try {
    const rows = await listValidatedYearMovieRecords(year);
    return rows
      .map((row) => {
        try {
          return JSON.parse(row.payload) as Movie;
        } catch {
          return null;
        }
      })
      .filter((movie): movie is Movie => Boolean(movie));
  } catch (error) {
    console.warn(
      `[telugu-validation] could not load stored year ${year}.`,
      error instanceof Error ? error.message : error
    );
    return [];
  }
}

export interface ValidationBackfillResult {
  processedQuarters: { year: number; quarter: number; count: number }[];
  frozenYears: number[];
}

/**
 * Resumable background backfill of past years, one quarter at a time. The ONLY
 * place the multi-year validation runs — invoked by the cron, sequential and
 * bounded (`MAX_QUARTERS_PER_RUN` quarters/run) so it never bursts the APIs.
 * Walks newest→oldest, validating each missing quarter, persisting it, and
 * freezing a year once all four quarters are done.
 */
export async function runValidationBackfill(): Promise<ValidationBackfillResult> {
  const processedQuarters: ValidationBackfillResult["processedQuarters"] = [];
  const frozenYears: number[] = [];

  if (!hasDatabaseConfiguration()) return { processedQuarters, frozenYears };

  const currentYear = getIndianCurrentYear();
  let budget = MAX_QUARTERS_PER_RUN;

  for (
    let year = currentYear - 1;
    year >= currentYear - VALIDATED_RELEASE_LOOKBACK_YEARS && budget > 0;
    year -= 1
  ) {
    try {
      const [frozen, progress] = await Promise.all([
        isValidatedYearFrozen(year),
        listValidatedYearProgressRecords(year),
      ]);
      // A quarter with no films usually means Wikipedia was unreachable when it
      // ran, so check those again from time to time.
      const recheckBefore = isoDaysAgo(getIndianTodayIsoDate(), EMPTY_QUARTER_RECHECK_DAYS);
      const needsRecheck = progress.filter(
        (row) => row.movie_count === 0 && row.completed_at.slice(0, 10) < recheckBefore
      );
      if (frozen && !needsRecheck.length) continue;

      const done = new Set(
        progress.filter((row) => !needsRecheck.includes(row)).map((row) => row.quarter)
      );

      for (let quarter = 1; quarter <= 4 && budget > 0; quarter += 1) {
        if (done.has(quarter)) continue;

        const movies = await validateTeluguQuarter(year, quarter);
        await appendValidatedYearMovies(
          year,
          movies.map((movie) => ({ movieId: movie.id, payload: JSON.stringify(movie) })),
          new Date().toISOString()
        );
        await markValidatedYearQuarter(
          year,
          quarter,
          movies.length,
          new Date().toISOString()
        );
        done.add(quarter);
        processedQuarters.push({ year, quarter, count: movies.length });
        budget -= 1;

        await new Promise((resolve) => setTimeout(resolve, FREEZE_YEAR_DELAY_MS));
      }

      // Freeze the year once every quarter is validated.
      if ([1, 2, 3, 4].every((quarter) => done.has(quarter))) {
        const stored = await listValidatedYearMovieRecords(year);
        await upsertValidatedYearFreeze(year, new Date().toISOString(), stored.length);
        frozenYears.push(year);
      }
    } catch (error) {
      console.warn(
        `[telugu-validation] backfill failed for ${year}; will retry next run.`,
        error instanceof Error ? error.message : error
      );
      // The remaining years would be refused too.
      if (error instanceof WikipediaUnavailableError) break;
    }
  }

  return { processedQuarters, frozenYears };
}

/**
 * Full Wikipedia-validated released-movie catalog across the lookback window.
 * Same validation gate as the curated "Recent Releases" feed (a movie appears
 * only if its title is in that year's "List of Telugu films of <year>"), so
 * Movies and Recent Releases stay consistent.
 *
 * Only the CURRENT year is validated live here (cheap: one Wikipedia list + a
 * few discover pages). Past years are read from the DB as the background
 * backfill fills them in quarter by quarter — so no single request ever does
 * the multi-year burst that previously rate-limited (429) the APIs. Cached 6h;
 * the current year is part of the cache key.
 */
const getCachedValidatedTeluguCatalog = cacheNonEmpty(
  async (currentYear: number): Promise<Movie[]> => {
    const releases: Movie[] = [];

    releases.push(...(await getValidatedTeluguReleasesThisYear(currentYear)));

    for (
      let year = currentYear - 1;
      year >= currentYear - VALIDATED_RELEASE_LOOKBACK_YEARS;
      year -= 1
    ) {
      releases.push(...(await loadStoredValidatedYear(year)));
    }

    return sortByReleaseDateDescAndPopularity(dedupeMovies(releases));
  },
  // v5: wiki parser fixed (abbreviated month cells + wrong-year page pollution).
  ["validated-telugu-catalog-v5"],
  { revalidate: 21600, tags: [VALIDATED_CATALOG_CACHE_TAG] },
  (movies) => !hasReleaseFromYear(movies, getIndianCurrentYear())
);

function hasReleaseFromYear(movies: Movie[], year: number): boolean {
  return movies.some((movie) => extractReleaseYear(movie.release_date) === year);
}

/**
 * The past year's Telugu releases according to TMDB alone: films with an Indian
 * cinema release, plus feature-length streaming premieres. Those release types
 * keep out the short films and student projects TMDB also lists.
 */
const getTmdbTeluguReleases = cacheNonEmpty(
  async (today: string): Promise<Movie[]> => {
    const since = isoDaysAgo(today, TMDB_RELEASES_LOOKBACK_DAYS);
    const window = {
      sort_by: "primary_release_date.desc",
      // The film itself must be new, not just newly streaming or re-released.
      "primary_release_date.gte": since,
      "release_date.gte": since,
      "release_date.lte": today,
    };
    const limits = {
      minResults: Number.POSITIVE_INFINITY,
      maxPages: TMDB_RELEASES_MAX_PAGES,
    };
    const [cinema, streaming] = await Promise.all([
      collectDiscoveredTeluguMovies({ ...window, with_release_type: "2|3" }, limits),
      collectDiscoveredTeluguMovies(
        {
          ...window,
          with_release_type: "4",
          "with_runtime.gte": String(FEATURE_MIN_RUNTIME_MINUTES),
        },
        limits
      ),
    ]);

    // TMDB reports the date of the release type asked for, and the last duplicate
    // wins, so cinema goes last to keep its date over the later streaming one.
    return dedupeMovies([...streaming, ...cinema])
      .filter(
        (movie) =>
          movie.poster_path &&
          movie.release_date >= since &&
          movie.release_date <= today &&
          !/\buntitled\b/i.test(movie.title)
      )
      .map((movie) => ({
        ...movie,
        validation: buildValidation("tmdb_only", "Not checked against Wikipedia"),
      }));
  },
  ["tmdb-telugu-releases-v1"],
  { revalidate: 21600, tags: [VALIDATED_CATALOG_CACHE_TAG] }
);

/**
 * Released Telugu films, checked against Wikipedia. Wikipedia often refuses
 * servers, and early in January its new list is still empty, so when this year
 * or the last one has no checked films, TMDB's own releases fill that gap.
 */
export async function getValidatedTeluguCatalog(): Promise<Movie[]> {
  const currentYear = getIndianCurrentYear();
  const validated = await getCachedValidatedTeluguCatalog(currentYear);
  const missingYears = [currentYear, currentYear - 1].filter(
    (year) => !hasReleaseFromYear(validated, year)
  );
  if (!missingYears.length) return validated;

  const fallback = await getTmdbTeluguReleases(getIndianTodayIsoDate()).catch((error) => {
    console.warn(
      "[telugu-movies] TMDB release fallback failed.",
      error instanceof Error ? error.message : error
    );
    return [] as Movie[];
  });

  return sortByReleaseDateDescAndPopularity(
    dedupeMovies([
      ...validated,
      ...fallback.filter((movie) =>
        missingYears.includes(extractReleaseYear(movie.release_date) ?? 0)
      ),
    ])
  );
}

function movieGenreIds(movie: Movie): number[] {
  if (Array.isArray(movie.genre_ids) && movie.genre_ids.length) {
    return movie.genre_ids;
  }
  // Admin-added movies come from TMDB movie details, which expose `genres`.
  const details = movie as unknown as { genres?: { id: number }[] };
  if (Array.isArray(details.genres)) {
    return details.genres.map((genre) => genre.id);
  }
  return [];
}

function sortBrowseMovies(movies: Movie[], sort: BrowseSortKey): Movie[] {
  const copy = [...movies];

  switch (sort) {
    case "newest":
      return copy.sort((a, b) =>
        (b.release_date || "").localeCompare(a.release_date || "")
      );
    case "oldest":
      return copy.sort((a, b) =>
        (a.release_date || "").localeCompare(b.release_date || "")
      );
    case "soonest":
      // Upcoming tab: nearest release first; undated (TBA) titles sink to the end.
      return copy.sort((a, b) =>
        (a.release_date || "9999-12-31").localeCompare(b.release_date || "9999-12-31")
      );
    case "streaming":
      return copy.sort((a, b) => {
        const byDate = (b.streaming?.date ?? b.release_date ?? "").localeCompare(
          a.streaming?.date ?? a.release_date ?? ""
        );
        return byDate || Number(Boolean(b.streaming)) - Number(Boolean(a.streaming));
      });
    case "rating":
      return copy.sort(
        (a, b) => b.vote_average - a.vote_average || b.vote_count - a.vote_count
      );
    case "az":
      return copy.sort((a, b) =>
        a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
      );
    case "popularity":
    default:
      return copy.sort((a, b) => b.popularity - a.popularity);
  }
}

function extractReleaseYear(dateString: string): number | null {
  if (!dateString) return null;
  const year = Number(dateString.slice(0, 4));
  return Number.isFinite(year) && year > 1900 ? year : null;
}

function computeYearBounds(movies: Movie[]): { min: number; max: number } {
  const years = movies
    .map((movie) => extractReleaseYear(movie.release_date))
    .filter((year): year is number => year !== null);

  if (!years.length) {
    const current = getIndianCurrentYear();
    return { min: current, max: current };
  }

  return { min: Math.min(...years), max: Math.max(...years) };
}

async function collectOnlineTeluguMovies(sortBy: string, limit: number): Promise<Movie[]> {
  const collected: Movie[] = [];

  for (let page = 1; page <= ONLINE_DISCOVER_MAX_PAGES; page += 1) {
    let response: PaginatedResponse<Movie>;
    try {
      response = await discoverMovies(
        {
          with_original_language: TELUGU_LANGUAGE,
          watch_region: ONLINE_WATCH_REGION,
          with_watch_monetization_types: ONLINE_MONETIZATION_TYPES,
          "primary_release_date.lte": getIndianTodayIsoDate(),
          sort_by: sortBy,
          include_adult: "false",
        },
        page
      );
    } catch {
      break;
    }

    collected.push(
      ...response.results.filter((movie) => movie.original_language === TELUGU_LANGUAGE)
    );

    if (collected.length >= limit) break;
    if (page >= (response.total_pages || page)) break;
  }

  return collected.slice(0, limit);
}

// Only films map to TMDB movies. Series, talk shows and short films on the
// tracker often share a title with an unrelated feature film.
function isOttFilm(entry: OttCalendarEntry): boolean {
  if (entry.language === "other" || !entry.date) return false;
  return !/series|show|short/i.test(entry.descriptor ?? "");
}

function isPlausibleOttRelease(releaseDate: string, ottDate: string): boolean {
  const days = (Date.parse(ottDate) - Date.parse(releaseDate)) / 86_400_000;
  return days >= -OTT_MAX_DAYS_BEFORE_RELEASE && days <= OTT_MAX_DAYS_AFTER_RELEASE;
}

function scoreOttTitle(ottTitle: string, title: string): number {
  // The tracker shortens subtitles ("Ramayana" for "Ramayana: Rise of a Legend").
  const short = normalizeMovieTitle(ottTitle);
  if (short && normalizeMovieTitle(title).startsWith(`${short} `)) return OTT_TITLE_MIN_SCORE;
  return getTeluguTitleSimilarityScore(ottTitle, title);
}

/** Finds the TMDB film behind an OTT tracker row, or null when unsure. */
async function resolveOttMovie(
  entry: OttCalendarEntry,
  known: Movie[]
): Promise<Movie | null> {
  const ottDate = entry.date as string;
  const title = entry.title.replace(/\s+movie$/i, "");
  const languageName = entry.descriptor?.match(/[a-z]+/i)?.[0].toLowerCase() ?? "";
  const language = OTT_LANGUAGE_CODES[languageName];
  if (!language) return null;

  const found = await searchMovies(title)
    .then((response) => response.results ?? [])
    .catch(() => [] as Movie[]);

  const isCandidate = (movie: Movie) => {
    const sameTitle = normalizeMovieTitle(movie.title) === normalizeMovieTitle(title);
    if (!movie.release_date) return sameTitle;
    if (!isPlausibleOttRelease(movie.release_date, ottDate)) return false;
    // TMDB sometimes mislabels a film's language; trust an exact, unique hit.
    return movie.original_language === language || (sameTitle && found.length === 1);
  };

  const ranked = dedupeMovies([...known, ...found])
    .filter(isCandidate)
    .map((movie) => ({ movie, score: scoreOttTitle(title, movie.title) }))
    .sort((a, b) => b.score - a.score || b.movie.popularity - a.movie.popularity);

  if (ranked[0]?.score >= OTT_TITLE_MIN_SCORE) return ranked[0].movie;

  // Dubs are listed under their Telugu title, and some films under another
  // spelling ("Killer" for "KillR"); TMDB keeps both as alternative titles.
  const closest = dedupeMovies([
    ...found.filter(isCandidate).slice(0, 3),
    ...ranked.slice(0, 3).map(({ movie }) => movie),
  ]);
  for (const movie of closest) {
    const { titles } = await getMovieAlternativeTitles(movie.id).catch(() => ({ titles: [] }));
    if (titles.some((alt) => scoreOttTitle(title, alt.title) >= OTT_TITLE_MIN_SCORE)) {
      return { ...movie, title };
    }
  }

  return null;
}

/**
 * Films currently available to watch online in India, most recent streaming
 * arrival first. Arrival dates come from the same OTT tracker as the homepage
 * "Streaming Now" widget, so both lists agree (Telugu dubs included). The
 * tracker only covers recent weeks, so TMDB's watch-provider catalogue fills in
 * the rest: up to `limit` each of the newest and the most popular titles,
 * placed by release date.
 */
export async function getTeluguMoviesOnline(limit = ONLINE_BROWSE_LIMIT): Promise<Movie[]> {
  const today = getIndianTodayIsoDate();
  const [newest, popular, recent, calendar] = await Promise.all([
    collectOnlineTeluguMovies("primary_release_date.desc", limit),
    collectOnlineTeluguMovies("popularity.desc", limit),
    // Films the tracker lists but TMDB has no streaming provider for yet.
    collectDiscoveredTeluguMovies(
      {
        sort_by: "primary_release_date.desc",
        "primary_release_date.gte": isoDaysAgo(today, OTT_RECENT_RELEASE_DAYS),
        "primary_release_date.lte": today,
      },
      { minResults: limit }
    ).catch(() => [] as Movie[]),
    getTeluguOttCalendar().catch(() => [] as OttCalendarEntry[]),
  ]);
  const matchPool = dedupeMovies([...newest, ...popular, ...recent]);
  const catalogue = dedupeMovies([...newest, ...popular]);

  const resolved = await Promise.all(
    calendar.filter(isOttFilm).map(async (entry) => ({
      date: entry.date as string,
      platform: entry.platform,
      movie: await resolveOttMovie(entry, matchPool),
    }))
  );

  const tracked = new Map<number, Movie>();
  const notYetStreaming = new Set<number>();
  for (const { date, platform, movie } of resolved) {
    if (!movie) continue;
    if (date > today) {
      notYetStreaming.add(movie.id);
      continue;
    }
    const current = tracked.get(movie.id)?.streaming;
    if (!current || date > current.date) {
      tracked.set(movie.id, { ...movie, streaming: { date, platform } });
    }
  }

  const untracked = catalogue.filter(
    (movie) => !tracked.has(movie.id) && !notYetStreaming.has(movie.id)
  );
  const visible = await adjustMovies([...tracked.values(), ...untracked]);
  return withMovieAssetList(sortBrowseMovies(visible, "streaming"));
}

/**
 * Paginated, tab-driven "browse Telugu movies" feed backing the Movies page.
 *
 * Released movies come exclusively from the Wikipedia-validated catalog (plus
 * admin-added movies, which always appear regardless of validation); upcoming
 * movies come from TMDB discover since unreleased films can't be validated; the
 * "online" tab pulls the Indian streaming catalogue. The active tab (`view`)
 * picks both the pool and its default ordering. Genre, rating, and year filters
 * plus pagination are then applied in memory. `yearBounds` reflects the whole
 * catalogue (released + upcoming) so the year slider stays stable across tabs.
 */
export async function browseTeluguMovies({
  view = "latest",
  genreId,
  minRating,
  maxRating,
  minYear,
  maxYear,
  page = 1,
}: TeluguBrowseParams = {}): Promise<TeluguBrowseResult> {
  const safePage = Math.max(1, Math.floor(page) || 1);
  const today = getIndianTodayIsoDate();

  // Building blocks (validated catalog + upcoming are cached upstream).
  const [validated, manual, upcoming] = await Promise.all([
    getValidatedTeluguCatalog(),
    getManuallyAddedMovies().catch(() => [] as Movie[]),
    getUpcomingTeluguMovies(UPCOMING_BROWSE_LIMIT),
  ]);

  const manualReleased = manual.filter(
    (movie) => movie.release_date && movie.release_date <= today
  );
  const released = mergeUnique(validated, manualReleased);
  const everything = mergeUnique(released, upcoming);

  // Year-slider bounds derive from the whole catalogue, independent of the
  // active tab/filters, so the control doesn't jump around as you switch tabs.
  const yearBounds = computeYearBounds(everything);

  // Choose the pool + default ordering for the active tab.
  let pool: Movie[];
  let sort: BrowseSortKey;
  switch (view) {
    case "popular":
      pool = everything;
      sort = "popularity";
      break;
    case "upcoming":
      pool = upcoming;
      sort = "soonest";
      break;
    case "online":
      pool = await getTeluguMoviesOnline(ONLINE_BROWSE_LIMIT);
      sort = "streaming";
      break;
    case "az":
      pool = everything;
      sort = "az";
      break;
    case "latest":
    default:
      pool = released;
      sort = "newest";
      break;
  }

  if (genreId && /^\d+$/.test(genreId)) {
    const genreIdNum = Number(genreId);
    pool = pool.filter((movie) => movieGenreIds(movie).includes(genreIdNum));
  }

  // Rating filter (only when narrowed from the full 0–10 range).
  const loRating = Math.max(0, Math.min(10, minRating ?? 0));
  const hiRating = Math.max(0, Math.min(10, maxRating ?? 10));
  if (loRating > 0 || hiRating < 10) {
    pool = pool.filter(
      (movie) => movie.vote_average >= loRating && movie.vote_average <= hiRating
    );
  }

  // Year filter (only when narrowed from the catalogue bounds). Undated titles
  // are kept only while the filter spans the full range.
  const loYear = minYear ?? yearBounds.min;
  const hiYear = maxYear ?? yearBounds.max;
  if (loYear > yearBounds.min || hiYear < yearBounds.max) {
    pool = pool.filter((movie) => {
      const year = extractReleaseYear(movie.release_date);
      return year !== null && year >= loYear && year <= hiYear;
    });
  }

  const sorted = sortBrowseMovies(await adjustMovies(pool), sort);

  const totalResults = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalResults / TELUGU_BROWSE_PAGE_SIZE));
  const startIndex = (safePage - 1) * TELUGU_BROWSE_PAGE_SIZE;
  // Only the visible page is enriched with IMDb ratings (one OMDb lookup per
  // released title shown), not the whole pool.
  const results = await attachImdbRatings(
    sorted.slice(startIndex, startIndex + TELUGU_BROWSE_PAGE_SIZE)
  );

  return { results, page: safePage, totalPages, totalResults, yearBounds };
}

export async function enrichMovieAssets<T extends Movie>(movie: T) {
  return withMovieAssets(movie);
}

// A detail record missing its poster or release date is treated as sparse.
const DETAIL_FALLBACK_TITLE_SCORE = 0.6;

/**
 * Fetches full movie details, repairing sparse TMDB detail records. Some titles
 * (often brand-new ones) return a near-empty `/movie/{id}` payload — no poster,
 * no release date, language defaulted to "en" — even though TMDB's search index
 * already has the richer Telugu data that fed the card the user clicked. When
 * the detail record is missing its poster or release date, we search by title
 * and merge the best match's fields back in so the detail page renders like the
 * card that linked to it. Falls back to the raw details on any problem.
 */
export async function getMovieDetailsWithFallback(
  id: number
): Promise<MovieDetails> {
  const details = await getMovieDetails(id);

  const isSparse = !details.poster_path || !details.release_date;
  if (!isSparse || !details.title?.trim()) {
    return details;
  }

  try {
    const search = await searchMovies(details.title);
    const candidates = search.results;
    if (!candidates.length) return details;

    // Prefer the exact same movie id (the search index row for this title);
    // otherwise fall back to the closest title match above a safety threshold.
    let match: Movie | undefined = candidates.find((m) => m.id === id);
    if (!match) {
      const best = candidates
        .map((m) => ({
          movie: m,
          score: getTitleSimilarityScore(details.title, m.title),
        }))
        .sort((a, b) => b.score - a.score)[0];
      if (best && best.score >= DETAIL_FALLBACK_TITLE_SCORE) {
        match = best.movie;
      }
    }
    if (!match) return details;

    return {
      ...details,
      poster_path: details.poster_path ?? match.poster_path,
      backdrop_path: details.backdrop_path ?? match.backdrop_path,
      release_date: details.release_date || match.release_date,
      overview: details.overview || match.overview,
      // The details endpoint often defaults language to "en"; trust the search
      // row's language when ours is empty or that suspicious default.
      original_language:
        details.original_language && details.original_language !== "en"
          ? details.original_language
          : match.original_language || details.original_language,
      vote_average: details.vote_average || match.vote_average,
      vote_count: details.vote_count || match.vote_count,
      popularity: details.popularity || match.popularity,
    };
  } catch (error) {
    console.warn(
      `[telugu-movies] detail fallback search failed for ${id}.`,
      error instanceof Error ? error.message : error
    );
    return details;
  }
}
