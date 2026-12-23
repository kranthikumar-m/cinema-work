import { env, requireEnvVar } from "@/lib/env";
import type {
  Movie,
  MovieDetails,
  Credits,
  Video,
  MovieImage,
  WatchProvider,
  WatchProviderResult,
  Review,
  PaginatedResponse,
  Genre,
  Person,
  PersonDetails,
} from "@/types/tmdb";

async function tmdbFetch<T>(
  endpoint: string,
  params: Record<string, string> = {}
): Promise<T> {
  const url = new URL(`${env.TMDB_BASE_URL}${endpoint}`);
  url.searchParams.set("api_key", requireEnvVar("TMDB_API_KEY"));
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));

  const res = await fetch(url.toString(), {
    next: { revalidate: 3600 },
  });

  if (!res.ok) {
    throw new Error(`TMDB API error: ${res.status} ${res.statusText} for ${endpoint}`);
  }

  return res.json();
}

// Movies
export async function getTrending(
  timeWindow: "day" | "week" = "week",
  page = 1
): Promise<PaginatedResponse<Movie>> {
  return tmdbFetch(`/trending/movie/${timeWindow}`, { page: String(page) });
}

export async function getPopular(page = 1): Promise<PaginatedResponse<Movie>> {
  return tmdbFetch("/movie/popular", { page: String(page) });
}

export async function getTopRated(page = 1): Promise<PaginatedResponse<Movie>> {
  return tmdbFetch("/movie/top_rated", { page: String(page) });
}

export async function getUpcoming(page = 1): Promise<PaginatedResponse<Movie>> {
  return tmdbFetch("/movie/upcoming", { page: String(page) });
}

export async function getNowPlaying(page = 1): Promise<PaginatedResponse<Movie>> {
  return tmdbFetch("/movie/now_playing", { page: String(page) });
}

export async function getMovieDetails(id: number): Promise<MovieDetails> {
  return tmdbFetch(`/movie/${id}`);
}

export async function getMovieExternalIds(
  id: number
): Promise<{ imdb_id: string | null }> {
  return tmdbFetch(`/movie/${id}/external_ids`);
}

export async function getMovieCredits(id: number): Promise<Credits> {
  return tmdbFetch(`/movie/${id}/credits`);
}

export async function getMovieVideos(id: number): Promise<{ results: Video[] }> {
  return tmdbFetch(`/movie/${id}/videos`);
}

export async function getMovieImages(
  id: number
): Promise<{ backdrops: MovieImage[]; posters: MovieImage[] }> {
  return tmdbFetch(`/movie/${id}/images`);
}

export async function getMovieReviews(
  id: number,
  page = 1
): Promise<PaginatedResponse<Review>> {
  return tmdbFetch(`/movie/${id}/reviews`, { page: String(page) });
}

export async function getMovieRecommendations(
  id: number,
  page = 1
): Promise<PaginatedResponse<Movie>> {
  return tmdbFetch(`/movie/${id}/recommendations`, { page: String(page) });
}

export async function getSimilarMovies(
  id: number,
  page = 1
): Promise<PaginatedResponse<Movie>> {
  return tmdbFetch(`/movie/${id}/similar`, { page: String(page) });
}

export async function getRecommendedMovies(
  id: number,
  page = 1
): Promise<PaginatedResponse<Movie>> {
  return tmdbFetch(`/movie/${id}/recommendations`, { page: String(page) });
}

export async function getWatchProviders(
  id: number
): Promise<{ results: Record<string, WatchProviderResult> }> {
  return tmdbFetch(`/movie/${id}/watch/providers`);
}

// All movie watch providers available in a region (with logos), e.g. to resolve
// an OTT platform name from another source to its TMDB logo.
export async function getWatchProviderList(
  watchRegion = "IN"
): Promise<{ results: WatchProvider[] }> {
  return tmdbFetch("/watch/providers/movie", { watch_region: watchRegion });
}

// Search
export async function searchMovies(
  query: string,
  page = 1
): Promise<PaginatedResponse<Movie>> {
  return tmdbFetch("/search/movie", { query, page: String(page) });
}

export async function getMovieAlternativeTitles(
  id: number
): Promise<{ titles: { title: string }[] }> {
  return tmdbFetch(`/movie/${id}/alternative_titles`);
}

// Resolves a TMDB movie from an external IMDb id (e.g. "tt1234567").
export async function findMovieByImdbId(
  imdbId: string
): Promise<{ movie_results: Movie[] }> {
  return tmdbFetch(`/find/${imdbId}`, { external_source: "imdb_id" });
}

// Genres
export async function getGenres(): Promise<{ genres: Genre[] }> {
  return tmdbFetch("/genre/movie/list");
}

// Keywords (plot tags), shown alongside genres on the detail page.
export async function getMovieKeywords(
  id: number
): Promise<{ keywords: { id: number; name: string }[] }> {
  return tmdbFetch(`/movie/${id}/keywords`);
}

// Discover
export async function discoverMovies(
  params: Record<string, string> = {},
  page = 1
): Promise<PaginatedResponse<Movie>> {
  return tmdbFetch("/discover/movie", { ...params, page: String(page) });
}

// People
export async function getTrendingPeople(
  page = 1
): Promise<PaginatedResponse<Person>> {
  return tmdbFetch("/trending/person/week", { page: String(page) });
}

// Full person profile in one call: bio + movie filmography + external ids + photos.
export async function getPersonDetails(id: number): Promise<PersonDetails> {
  return tmdbFetch(`/person/${id}`, {
    append_to_response: "movie_credits,external_ids,images",
  });
}
