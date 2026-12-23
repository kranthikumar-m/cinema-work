import "server-only";
import { cacheNonEmpty } from "@/lib/cache-non-empty";
import { getMovieVideos } from "@/services/tmdb";
import {
  searchYouTubeTrailerCandidates,
  type SongSearchResult,
} from "@/services/song-sync";
import {
  getTitleSimilarityScore,
  getTeluguTitleSimilarityScore,
} from "@/lib/title-matching";
import {
  hasDatabaseConfiguration,
  listMovieVideoRecords,
  insertMovieVideoRecord,
} from "@/lib/database";

/**
 * On-demand trailer + teaser for a movie. TMDB's own YouTube trailers/teasers
 * are used when present; when a category is missing, a bounded YouTube search
 * fills it (mirroring the song-video flow) and the match is persisted into
 * `movie_videos` so it also surfaces in the admin panel / home hero. Cached
 * 7 days per movie. Degrades gracefully when a key/source is missing.
 */

const TRAILERS_CACHE_SECONDS = 604800; // 7 days

export type TrailerKind = "trailer" | "teaser";

export interface MovieTrailerVideo {
  youtubeKey: string;
  title: string;
  category: TrailerKind;
  source: "tmdb" | "youtube";
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Movie title without parenthetical/bracketed qualifiers like "(2024)".
function coreTitle(value: string): string {
  return normalize(value.replace(/[([][^)\]]*[)\]]/g, " "));
}

function cleanForQuery(value: string): string {
  return value
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Production houses / labels that post official Telugu trailers & teasers.
const OFFICIAL_CHANNEL_HINTS = [
  "mythri movie makers", "geetha arts", "sri venkateswara creations",
  "uv creations", "haarika", "dvv entertainment", "sithara entertainments",
  "vyjayanthi", "t-series", "tseries", "aditya music", "saregama",
  "sony music", "lahari", "mango", "goldmines", "zee", "netflix", "prime video",
  "konidela", "annapurna studios", "people media factory", "vriddhi",
];
const OTHER_LANGUAGE_RE = /\b(tamil|hindi|kannada|malayalam|bengali|marathi)\b/;
// Reject videos that clearly aren't a clean trailer/teaser.
const NON_PROMO_RE =
  /jukebox|\bsong\b|lyric|full\s*movie|movie\s*scene|public\s*talk|review|reaction|making|behind|interview|press\s*meet|deleted|explained/;

function isOfficialChannel(channel: string): boolean {
  const c = channel.toLowerCase();
  return OFFICIAL_CHANNEL_HINTS.some((hint) => c.includes(hint));
}

function referencesMovie(
  movieCore: string,
  candidateTitle: string,
  isTelugu: boolean
): boolean {
  if (movieCore.length >= 3 && normalize(candidateTitle).includes(movieCore)) return true;
  const score = isTelugu
    ? getTeluguTitleSimilarityScore(movieCore, candidateTitle)
    : getTitleSimilarityScore(movieCore, candidateTitle);
  return score >= 0.6;
}

function scoreTrailerCandidate(kind: TrailerKind, candidate: SongSearchResult): number {
  let score = 0;
  const title = candidate.title.toLowerCase();

  if (isOfficialChannel(candidate.channelTitle)) score += 100;
  if (/\bofficial\b/.test(title)) score += 15;
  if (/telugu/.test(title)) score += 10;
  else if (OTHER_LANGUAGE_RE.test(title)) score -= 40;
  // Exact kind keyword in the title is a strong signal.
  if (new RegExp(`\\b${kind}\\b`).test(title)) score += 12;
  score += Math.min(8, Math.log10((candidate.viewCount ?? 0) + 1));

  return score;
}

/**
 * Picks the best YouTube promo for a kind ("trailer" | "teaser"): a candidate
 * that references the movie, names the kind, and isn't a song/clip/review.
 */
function pickTrailerCandidate(
  movieTitle: string,
  kind: TrailerKind,
  candidates: SongSearchResult[],
  isTelugu: boolean
): SongSearchResult | null {
  const core = coreTitle(movieTitle);
  const matches = candidates
    .filter((candidate) => {
      const title = candidate.title.toLowerCase();
      if (NON_PROMO_RE.test(title)) return false;
      if (!new RegExp(`\\b${kind}\\b`).test(title)) return false;
      return referencesMovie(core, candidate.title, isTelugu);
    })
    .map((candidate) => ({ candidate, score: scoreTrailerCandidate(kind, candidate) }))
    .sort((a, b) => b.score - a.score);

  return matches[0]?.candidate ?? null;
}

async function persistTrailer(
  movieId: number,
  youtubeKey: string,
  title: string,
  category: TrailerKind
): Promise<void> {
  if (!hasDatabaseConfiguration()) return;
  try {
    const existing = await listMovieVideoRecords(movieId);
    if (existing.some((row) => row.youtube_key === youtubeKey)) return;
    await insertMovieVideoRecord({
      movieId,
      youtubeKey,
      title,
      category,
      addedByUserId: null,
      createdAt: new Date().toISOString(),
    });
  } catch {
    /* non-critical */
  }
}

async function fillKind(
  movieId: number,
  movieTitle: string,
  cleanTitle: string,
  kind: TrailerKind,
  isTelugu: boolean
): Promise<MovieTrailerVideo | null> {
  const candidates = await searchYouTubeTrailerCandidates(`${cleanTitle} Telugu movie ${kind}`);
  const best = pickTrailerCandidate(movieTitle, kind, candidates, isTelugu);
  if (!best) return null;
  await persistTrailer(movieId, best.videoId, best.title, kind);
  return { youtubeKey: best.videoId, title: best.title, category: kind, source: "youtube" };
}

/** A promo found by an earlier search, for when YouTube can't be searched. */
async function findSavedPromo(
  movieId: number,
  kind: TrailerKind
): Promise<MovieTrailerVideo | null> {
  if (!hasDatabaseConfiguration()) return null;
  const rows = await listMovieVideoRecords(movieId).catch(() => []);
  const saved = rows.find((row) => row.category === kind);
  return saved
    ? { youtubeKey: saved.youtube_key, title: saved.title, category: kind, source: "youtube" }
    : null;
}

/** Results built while YouTube was unavailable; shown, but not cached. */
const incomplete = new WeakSet<MovieTrailerVideo[]>();

async function buildMovieTrailers(
  movieId: number,
  movieTitle: string,
  isTelugu: boolean
): Promise<MovieTrailerVideo[]> {
  let tmdbVideos: { key: string; name: string; site: string; type: string; official: boolean }[] = [];
  try {
    tmdbVideos = (await getMovieVideos(movieId)).results;
  } catch {
    tmdbVideos = [];
  }

  const youtube = tmdbVideos.filter((v) => v.site === "YouTube" && v.key);
  const byOfficial = (a: { official: boolean }, b: { official: boolean }) =>
    Number(b.official) - Number(a.official);
  const tmdbTrailers = youtube.filter((v) => v.type === "Trailer").sort(byOfficial);
  const tmdbTeasers = youtube.filter((v) => v.type === "Teaser").sort(byOfficial);

  // For Telugu, collapse doubled letters in the search term ("Raakaasa" →
  // "Rakasa") so the YouTube promo search uses the more common spelling.
  const searchTitle = isTelugu
    ? movieTitle.replace(/([a-zA-Z])\1+/g, "$1")
    : movieTitle;
  const cleanTitle = cleanForQuery(searchTitle);
  const out: MovieTrailerVideo[] = [];
  let isIncomplete = false;
  const fill = async (kind: TrailerKind) => {
    const found = await fillKind(movieId, movieTitle, cleanTitle, kind, isTelugu).catch(() => {
      isIncomplete = true;
      return findSavedPromo(movieId, kind);
    });
    if (found) out.push(found);
  };

  if (tmdbTrailers.length) {
    for (const v of tmdbTrailers) {
      out.push({ youtubeKey: v.key, title: v.name, category: "trailer", source: "tmdb" });
    }
  } else {
    await fill("trailer");
  }

  if (tmdbTeasers.length) {
    for (const v of tmdbTeasers) {
      out.push({ youtubeKey: v.key, title: v.name, category: "teaser", source: "tmdb" });
    }
  } else {
    await fill("teaser");
  }

  // Dedupe by key in case a single video was tagged under both kinds.
  const seen = new Set<string>();
  const videos = out.filter((v) =>
    seen.has(v.youtubeKey) ? false : (seen.add(v.youtubeKey), true)
  );
  if (isIncomplete) incomplete.add(videos);
  return videos;
}

export function getMovieTrailers(
  movieId: number,
  movieTitle: string,
  isTelugu = false
): Promise<MovieTrailerVideo[]> {
  return cacheNonEmpty(
    () => buildMovieTrailers(movieId, movieTitle, isTelugu),
    // v3: drops "no trailer" results that were cached while YouTube refused.
    ["movie-trailers-v3", String(movieId)],
    { revalidate: TRAILERS_CACHE_SECONDS, tags: [`movie-trailers-${movieId}`] },
    (videos) => incomplete.has(videos)
  )();
}
