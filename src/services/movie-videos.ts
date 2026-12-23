import "server-only";
import { classifyVideoTitle } from "@/lib/video-category";
import type { VideoItem } from "@/components/movie/VideoSection";
import type { MovieMusic } from "@/services/movie-music";
import type { MovieTrailerVideo } from "@/services/movie-trailers";
import type { Video } from "@/types/tmdb";

interface CustomVideoRow {
  id: number;
  youtube_key: string;
  title: string;
  category: string;
  added_by_user_id: number | null;
}

interface MovieVideoSources {
  customRows: CustomVideoRow[];
  trailers: MovieTrailerVideo[];
  music: MovieMusic;
  tmdbVideos: Video[];
  hiddenKeys: Set<string>;
}

/**
 * A film's videos from authoritative sources, deduped by key. The movie page
 * and the home carousel share this, so the carousel's counts match the page:
 *   • Trailers/teasers  → getMovieTrailers (TMDB, else auto-fetched)
 *   • Songs             → getMovieMusic (mirrors the /music page exactly, so
 *                          stale TMDB / service-persisted song rows never show)
 *   • Reviews / misc    → TMDB
 *   • Admin-curated     → movie_videos rows an admin explicitly added/fixed
 *                          (added_by_user_id set); these win and carry a
 *                          recordId so admins can manage them.
 * Hidden keys (admin "Remove") are filtered out everywhere.
 */
export function buildMovieVideos({
  customRows,
  trailers,
  music,
  tmdbVideos,
  hiddenKeys,
}: MovieVideoSources): VideoItem[] {
  const adminItems: VideoItem[] = customRows
    .filter((row) => row.added_by_user_id != null)
    .map((row) => ({
      key: row.youtube_key,
      title: row.title,
      category: row.category,
      source: "custom",
      recordId: row.id,
    }));

  const trailerItems: VideoItem[] = trailers.map((trailer) => ({
    key: trailer.youtubeKey,
    title: trailer.title,
    category: trailer.category,
    source: "tmdb",
  }));

  const songItems: VideoItem[] = music.songs
    .filter((song) => song.youtubeKey)
    .map((song) => ({
      key: song.youtubeKey as string,
      title: song.title,
      category: "song",
      source: "tmdb",
    }));

  const otherItems: VideoItem[] = tmdbVideos
    .filter((video) => video.site === "YouTube" && video.key)
    .map((video): VideoItem => ({
      key: video.key,
      title: video.name,
      category: classifyVideoTitle(video.name, video.type),
      source: "tmdb",
    }))
    // Trailers/teasers come from getMovieTrailers and songs from getMovieMusic,
    // so only the remaining kinds are taken straight from TMDB here.
    .filter((video) => !["trailer", "teaser", "song"].includes(video.category));

  const byKey = new Map<string, VideoItem>();
  for (const item of [...adminItems, ...trailerItems, ...songItems, ...otherItems]) {
    if (!hiddenKeys.has(item.key) && !byKey.has(item.key)) byKey.set(item.key, item);
  }
  return Array.from(byKey.values());
}
