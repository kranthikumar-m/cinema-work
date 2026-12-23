import "server-only";
import {
  getCustomImageRecordsByMovieId,
  hasDatabaseConfiguration,
  listHiddenVideoKeys,
  listMovieVideoRecords,
} from "@/lib/database";
import { getIndianTodayIsoDate } from "@/lib/date";
import { formatDate, getBackdropUrl, getMoviePosterUrl } from "@/lib/utils";
import { resolvePreferredBackdrop } from "@/services/movie-backdrops";
import { getMovieMusic, type MovieMusic } from "@/services/movie-music";
import { getMovieTrailers } from "@/services/movie-trailers";
import { buildMovieVideos } from "@/services/movie-videos";
import {
  getMovieCredits,
  getMovieDetails,
  getMovieImages,
  getMovieVideos,
} from "@/services/tmdb";
import type { HeroSlide } from "@/types/hero";
import type { Movie } from "@/types/tmdb";

const SLIDE_COUNT = 5;
const CAST_SHOWN = 3;
const GENRES_SHOWN = 3;
// The first look-up of a film's songs is slow, and the home page can't wait.
const MUSIC_WAIT_MS = 2500;

const NO_MUSIC: MovieMusic = { album: null, songs: [] };

/** The value, or null if it takes too long. The work goes on and is cached. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise.catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

async function buildSlide(movie: Movie): Promise<HeroSlide> {
  const isTelugu = movie.original_language === "te";
  const hasDatabase = hasDatabaseConfiguration();
  const [details, credits, tmdbVideos, images, trailers, music, customImages, customRows, hidden] =
    await Promise.all([
      getMovieDetails(movie.id).catch(() => null),
      getMovieCredits(movie.id).catch(() => null),
      getMovieVideos(movie.id).catch(() => ({ results: [] })),
      getMovieImages(movie.id).catch(() => ({ backdrops: [], posters: [] })),
      getMovieTrailers(movie.id, movie.title, isTelugu).catch(() => []),
      within(
        getMovieMusic(movie.id, movie.title, movie.release_date || null, isTelugu),
        MUSIC_WAIT_MS
      ),
      hasDatabase ? getCustomImageRecordsByMovieId(movie.id).catch(() => []) : [],
      hasDatabase ? listMovieVideoRecords(movie.id).catch(() => []) : [],
      hasDatabase ? listHiddenVideoKeys(movie.id).catch(() => []) : [],
    ]);

  const videos = buildMovieVideos({
    customRows,
    trailers,
    music: music ?? NO_MUSIC,
    tmdbVideos: tmdbVideos.results,
    hiddenKeys: new Set(hidden),
  });
  // The songs section lists the album; without one, songs are among the videos.
  const albumSongs = music?.songs.length ?? 0;
  const songVideos = videos.filter((video) => video.category === "song").length;

  const customBackdrop = customImages.some((image) => image.image_type === "backdrop");
  const customPoster = customImages.some((image) => image.image_type === "poster");
  const backdropUrl =
    customBackdrop && !images.backdrops.length
      ? `/api/images/custom/${movie.id}/backdrop`
      : await findBackdrop(movie, details?.backdrop_path ?? movie.backdrop_path);
  const hasPoster = movie.poster_url || movie.poster_path;

  const director = credits?.crew.find((member) => member.job === "Director");
  const page = `/movie/${movie.id}`;
  return {
    movieId: movie.id,
    title: movie.title,
    isUpcoming: movie.release_date > getIndianTodayIsoDate(),
    releaseLabel: movie.release_date ? formatDate(movie.release_date) : "Coming soon",
    backdropUrl,
    posterUrl: customPoster
      ? `/api/images/custom/${movie.id}/poster`
      : hasPoster
        ? getMoviePosterUrl(movie, "w780")
        : null,
    overview: movie.overview || details?.tagline || null,
    rating: movie.imdb_rating ?? null,
    genres: (details?.genres ?? []).slice(0, GENRES_SHOWN),
    director: director ? { id: director.id, name: director.name } : null,
    cast: (credits?.cast ?? []).slice(0, CAST_SHOWN).map(({ id, name }) => ({ id, name })),
    trailers: ["trailer", "teaser"].flatMap((category) =>
      videos
        .filter((video) => video.category === category)
        .map(({ key, title }) => ({ key, title, category }))
    ),
    songCount: music ? albumSongs || songVideos : songVideos || null,
    songsHref: albumSongs || !songVideos ? `${page}#songs` : `${page}?videos=song#videos`,
    imageCount: images.backdrops.length + images.posters.length + customImages.length,
  };
}

async function findBackdrop(movie: Movie, preferred: string | null): Promise<string | null> {
  const fallback = movie.backdrop_url ?? preferred;
  const chosen = await resolvePreferredBackdrop(movie, preferred).catch(() => null);
  const path = chosen?.imageUrl ?? chosen?.backdropPath ?? fallback;
  return path ? getBackdropUrl(path, "original") : null;
}

/** Slides for the first films that can be shown, with spares for failures. */
export async function getHeroSlides(movies: Movie[]): Promise<HeroSlide[]> {
  const candidates = movies.filter((movie) => movie.id && movie.title?.trim());
  const slides: HeroSlide[] = [];
  for (let i = 0; i < candidates.length && slides.length < SLIDE_COUNT; ) {
    const batch = candidates.slice(i, i + SLIDE_COUNT - slides.length);
    i += batch.length;
    const results = await Promise.all(batch.map((movie) => buildSlide(movie).catch(() => null)));
    // A film with no picture at all makes an empty slide.
    slides.push(
      ...results.filter(
        (slide): slide is HeroSlide => slide !== null && Boolean(slide.backdropUrl || slide.posterUrl)
      )
    );
  }
  return slides;
}
